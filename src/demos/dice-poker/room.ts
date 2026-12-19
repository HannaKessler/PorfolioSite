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
 *
 * A computer table (opened with ?bot=1 under a random private code) seats the
 * bot as player 2. The bot plays from its own view, after a short pause, and
 * the table goes away when the person leaves.
 */
import { DurableObject } from "cloudflare:workers";
import {
  applyAction,
  legalActions,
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
import { chooseAction, newMemory, observe, type BotMemory } from "./bot";

const IDLE_MS = 60 * 60 * 1000;
/** How long a disconnected player's seat is held. Override with the DICE_POKER_GRACE_MS var (for testing). */
const GRACE_MS = 2 * 60 * 1000;
/** Players have no names; the log uses these and each page rewrites them as "You" / "Opponent". */
const SEAT_NAMES: Pair<string> = ["Player 1", "Player 2"];
/** The bot always sits here. */
const BOT_SEAT: Seat = 1;
/** How long the bot "thinks" before each move, in ms. */
const BOT_DELAY: [number, number] = [900, 1800];

interface SeatInfo {
  token: string;
}
interface Room {
  seats: Pair<SeatInfo | null>;
  game: GameState | null;
  /** When each seat's connection dropped; null while connected or empty. */
  away: Pair<number | null>;
  lastActive: number;
  /** Set for a computer table: what the bot has learned about its opponent. */
  bot: BotMemory | null;
}
interface Attachment {
  seat: Seat | null;
  /** This socket asked for a computer table. */
  bot?: boolean;
}

export class DicePokerRoom extends DurableObject {
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket", { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    const bot = new URL(request.url).searchParams.get("bot") === "1";
    server.serializeAttachment({ seat: null, bot } satisfies Attachment);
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
    const { seat, bot } = ws.deserializeAttachment() as Attachment;

    if (msg.t === "join") return this.join(ws, room, msg.token, bot === true);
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
        const before = room.game;
        room.game = applyAction(before, seat, msg.action as Action, randomRoll);
        if (room.bot) observe(room.bot, BOT_SEAT, before, seat, msg.action as Action, room.game);
      } else if (msg.t === "next") {
        if (!room.game) throw new RuleError("Waiting for an opponent.");
        room.game = nextHand(room.game, seat, randomRoll);
      } else if (msg.t === "rematch") {
        if (room.game?.phase !== "gameOver") throw new RuleError("The game isn't over.");
        // The bot keeps what it learned about this player.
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
    this.wakeBot(room);
  }

  private botTimer: ReturnType<typeof setTimeout> | null = null;

  /** If the bot has something to do, do it after a short pause. */
  private wakeBot(room: Room) {
    if (!room.bot || !room.game || this.botTimer) return;
    const g = room.game;
    const legal = legalActions(g, BOT_SEAT);
    const due = g.phase === "handOver" ? !g.ready[BOT_SEAT] : legal.canLock || legal.yourTurn;
    if (!due) return;
    const [lo, hi] = BOT_DELAY;
    this.botTimer = setTimeout(() => {
      this.botTimer = null;
      this.ctx.blockConcurrencyWhile(() => this.botMove()).catch((err) => console.error("bot move failed", err));
    }, lo + Math.random() * (hi - lo));
  }

  private async botMove() {
    const room = await this.load();
    if (!room.bot || !room.game) return;
    const before = room.game;
    if (before.phase === "handOver") {
      if (before.ready[BOT_SEAT]) return;
      room.game = nextHand(before, BOT_SEAT, randomRoll);
    } else {
      const action = chooseAction(viewFor(before, BOT_SEAT), room.bot);
      if (!action) return;
      room.game = applyAction(before, BOT_SEAT, action, randomRoll);
      observe(room.bot, BOT_SEAT, before, BOT_SEAT, action, room.game);
    }
    await this.save(room);
    this.broadcast(room);
    this.wakeBot(room);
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
    const people = room.bot ? [room.seats[0]] : room.seats;
    if (people.some((s) => s)) return false;
    await this.ctx.storage.deleteAll();
    return true;
  }

  private async join(ws: WebSocket, room: Room, token: unknown, wantsBot: boolean) {
    // A new computer table: the bot takes seat 2 before anyone else can.
    if (wantsBot && !room.seats[0] && !room.seats[1]) {
      room.seats[BOT_SEAT] = { token: crypto.randomUUID() };
      room.bot = newMemory();
    }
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
    this.wakeBot(room);
  }

  private connected(room?: Room): Pair<boolean> {
    const c: Pair<boolean> = [false, false];
    if (room?.bot) c[BOT_SEAT] = true;
    for (const ws of this.ctx.getWebSockets()) {
      const { seat } = ws.deserializeAttachment() as Attachment;
      if (seat !== null && ws.readyState === WebSocket.OPEN) c[seat] = true;
    }
    return c;
  }

  private broadcast(room: Room) {
    const connected = this.connected(room);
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
      // Fill in anything a bot saved by an older version doesn't have yet.
      bot: stored?.bot ? { ...newMemory(), ...stored.bot } : null,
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
