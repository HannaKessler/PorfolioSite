/**
 * One Dice Poker table per passcode, as a Cloudflare Durable Object.
 *
 * The room holds the authoritative game, rolls every die, and sends each
 * seat only its own view, so hidden dice never reach the other browser.
 * Uses WebSocket hibernation.
 *
 * Seats free themselves: a player whose connection drops (closed tab, lost
 * network) keeps their seat for a short grace period so a reload doesn't cost
 * them the game, then it is given up. A table with nobody left is deleted, so
 * its passcode can be used again straight away. Clicking Leave closes the
 * table for both players at once.
 */
import { DurableObject } from "cloudflare:workers";
import {
  applyAction,
  newGame,
  nextHand,
  randomRoll,
  RULES_VERSION,
  RuleError,
  viewFor,
  type Action,
  type GameState,
  type Pair,
  type Seat,
} from "./rules";
import type { ClientMessage, ServerMessage } from "./protocol";

const IDLE_MS = 60 * 60 * 1000;
/** How long a disconnected player's seat is held. Override with the DICE_POKER_GRACE_MS var (for testing). */
const GRACE_MS = 2 * 60 * 1000;
/** Players have no names; the log uses these and each page rewrites them as "You" / "Opponent". */
const SEAT_NAMES: Pair<string> = ["Player 1", "Player 2"];

interface SeatInfo {
  token: string;
}
interface Room {
  seats: Pair<SeatInfo | null>;
  game: GameState | null;
  /** When each seat's connection dropped; null while connected or empty. */
  away: Pair<number | null>;
  lastActive: number;
}
interface Attachment {
  seat: Seat | null;
}

export class DicePokerRoom extends DurableObject {
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket", { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ seat: null } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
    } catch {
      return send(ws, { t: "error", message: "Bad message." });
    }
    const room = await this.load();
    const { seat } = ws.deserializeAttachment() as Attachment;

    if (msg.t === "join") return this.join(ws, room, msg.token);
    if (seat === null) return send(ws, { t: "error", message: "Join the table first." });

    // Leave closes the table for both players and frees the passcode.
    if (msg.t === "leave") {
      for (const other of this.ctx.getWebSockets()) {
        other.serializeAttachment({ seat: null } satisfies Attachment);
        other.close(other === ws ? 1000 : 4004, other === ws ? "Left" : "Opponent left");
      }
      await this.ctx.storage.deleteAll();
      await this.ctx.storage.deleteAlarm();
      return;
    }

    try {
      if (msg.t === "act") {
        if (!room.game) throw new RuleError("Waiting for an opponent.");
        room.game = applyAction(room.game, seat, msg.action as Action, randomRoll);
      } else if (msg.t === "next") {
        if (!room.game) throw new RuleError("Waiting for an opponent.");
        room.game = nextHand(room.game, seat, randomRoll);
      } else if (msg.t === "rematch") {
        if (room.game?.phase !== "gameOver") throw new RuleError("The game isn't over.");
        room.game = newGame(SEAT_NAMES, randomRoll);
      } else {
        throw new RuleError("Unknown message.");
      }
    } catch (err) {
      if (err instanceof RuleError) return send(ws, { t: "error", message: err.message });
      throw err;
    }
    await this.save(room);
    this.broadcast(room);
  }

  async webSocketClose(ws: WebSocket) {
    ws.close();
    await this.dropped(ws);
  }

  async webSocketError(ws: WebSocket) {
    await this.dropped(ws);
  }

  /** A socket went away without leaving: hold its seat for the grace period. */
  private async dropped(ws: WebSocket) {
    const { seat } = (ws.deserializeAttachment() as Attachment | null) ?? { seat: null };
    try {
      ws.serializeAttachment({ seat: null } satisfies Attachment);
    } catch {
      // Already gone; connected() skips closed sockets anyway.
    }
    const room = await this.load();
    if (seat !== null && room.seats[seat] && !this.connected()[seat]) {
      room.away[seat] = Date.now();
      await this.persist(room);
    }
    this.broadcast(room);
  }

  /** Frees seats whose grace period ran out, and wipes idle or empty tables. */
  async alarm() {
    const room = await this.load();
    const now = Date.now();
    if (now - room.lastActive >= IDLE_MS) {
      for (const ws of this.ctx.getWebSockets()) ws.close(4001, "Room closed after an hour idle.");
      await this.ctx.storage.deleteAll();
      return;
    }
    const connected = this.connected();
    for (const seat of [0, 1] as Seat[]) {
      const away = room.away[seat];
      if (away !== null && !connected[seat] && now - away >= this.graceMs()) this.freeSeat(room, seat);
    }
    if (await this.wipeIfEmpty(room)) return;
    await this.persist(room);
    this.broadcast(room);
  }

  private graceMs(): number {
    const v = Number((this.env as { DICE_POKER_GRACE_MS?: string } | undefined)?.DICE_POKER_GRACE_MS);
    return Number.isFinite(v) && v > 0 ? v : GRACE_MS;
  }

  /** Giving up a seat ends the game; the other player waits for someone new. */
  private freeSeat(room: Room, seat: Seat) {
    room.seats[seat] = null;
    room.away[seat] = null;
    room.game = null;
  }

  private async wipeIfEmpty(room: Room): Promise<boolean> {
    if (room.seats[0] || room.seats[1]) return false;
    await this.ctx.storage.deleteAll();
    return true;
  }

  private async join(ws: WebSocket, room: Room, token: unknown) {
    let seat = room.seats.findIndex((s) => s !== null && typeof token === "string" && s.token === token) as Seat | -1;
    if (seat === -1) {
      seat = room.seats.findIndex((s) => s === null) as Seat | -1;
      if (seat === -1) {
        send(ws, { t: "full" });
        ws.close(4002, "Room full");
        return;
      }
      room.seats[seat] = { token: crypto.randomUUID() };
    }
    room.away[seat] = null;
    // One socket per seat: a newer tab replaces an older one.
    for (const other of this.ctx.getWebSockets()) {
      if (other !== ws && (other.deserializeAttachment() as Attachment).seat === seat) {
        other.serializeAttachment({ seat: null } satisfies Attachment);
        other.close(4003, "Opened in another tab");
      }
    }
    ws.serializeAttachment({ seat } satisfies Attachment);
    if (!room.game && room.seats[0] && room.seats[1]) {
      room.game = newGame(SEAT_NAMES, randomRoll);
    }
    await this.save(room);
    send(ws, { t: "joined", seat, token: room.seats[seat]!.token });
    this.broadcast(room);
  }

  private connected(): Pair<boolean> {
    const c: Pair<boolean> = [false, false];
    for (const ws of this.ctx.getWebSockets()) {
      const { seat } = ws.deserializeAttachment() as Attachment;
      if (seat !== null && ws.readyState === WebSocket.OPEN) c[seat] = true;
    }
    return c;
  }

  private broadcast(room: Room) {
    const connected = this.connected();
    for (const ws of this.ctx.getWebSockets()) {
      const { seat } = ws.deserializeAttachment() as Attachment;
      if (seat === null) continue;
      send(ws, {
        t: "state",
        seat,
        seated: [room.seats[0] !== null, room.seats[1] !== null],
        connected,
        view: room.game ? viewFor(room.game, seat) : null,
      });
    }
  }

  private async load(): Promise<Room> {
    const stored = await this.ctx.storage.get<Partial<Room>>("room");
    return {
      seats: stored?.seats ?? [null, null],
      // A game saved under older rules is dropped; a new one starts when both players are back.
      game: stored?.game?.version === RULES_VERSION ? stored.game : null,
      away: stored?.away ?? [null, null],
      lastActive: stored?.lastActive ?? Date.now(),
    };
  }

  /** Save after a player did something. */
  private async save(room: Room) {
    room.lastActive = Date.now();
    await this.persist(room);
  }

  /** Save and wake up at the next deadline: a held seat running out, or the idle limit. */
  private async persist(room: Room) {
    await this.ctx.storage.put("room", room);
    const deadlines = [room.lastActive + IDLE_MS];
    for (const away of room.away) if (away !== null) deadlines.push(away + this.graceMs());
    await this.ctx.storage.setAlarm(Math.min(...deadlines));
  }
}

function send(ws: WebSocket, msg: ServerMessage) {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    // Socket already closing; the client will reconnect.
  }
}
