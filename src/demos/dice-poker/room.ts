/**
 * One Dice Poker table per passcode, as a Cloudflare Durable Object.
 *
 * The room holds the authoritative game, rolls every die, and sends each
 * seat only its own view, so hidden dice never reach the other browser.
 * Uses WebSocket hibernation; the room is wiped after an hour of no activity.
 */
import { DurableObject } from "cloudflare:workers";
import {
  applyAction,
  newGame,
  nextHand,
  randomRoll,
  RuleError,
  viewFor,
  type Action,
  type GameState,
  type Pair,
  type Seat,
} from "./rules";
import type { ClientMessage, ServerMessage } from "./protocol";

const IDLE_MS = 60 * 60 * 1000;
const MAX_NAME = 20;

interface SeatInfo {
  token: string;
  name: string;
}
interface Room {
  seats: Pair<SeatInfo | null>;
  game: GameState | null;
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

    if (msg.t === "join") return this.join(ws, room, msg.name, msg.token);
    if (seat === null) return send(ws, { t: "error", message: "Join the table first." });

    if (msg.t === "leave") {
      room.seats[seat] = null;
      room.game = null;
      ws.serializeAttachment({ seat: null } satisfies Attachment);
      await this.save(room);
      this.broadcast(room);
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
        room.game = newGame(room.game.names, randomRoll);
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
    this.broadcast(await this.load());
  }

  async webSocketError() {
    this.broadcast(await this.load());
  }

  async alarm() {
    for (const ws of this.ctx.getWebSockets()) ws.close(4001, "Room closed after an hour idle.");
    await this.ctx.storage.deleteAll();
  }

  private async join(ws: WebSocket, room: Room, rawName: unknown, token: unknown) {
    const name = String(rawName ?? "").trim().slice(0, MAX_NAME) || "Player";
    let seat = room.seats.findIndex((s) => s !== null && typeof token === "string" && s.token === token) as Seat | -1;
    if (seat === -1) {
      seat = room.seats.findIndex((s) => s === null) as Seat | -1;
      if (seat === -1) {
        send(ws, { t: "full" });
        ws.close(4002, "Room full");
        return;
      }
      room.seats[seat] = { token: crypto.randomUUID(), name };
    }
    // One socket per seat: a newer tab replaces an older one.
    for (const other of this.ctx.getWebSockets()) {
      if (other !== ws && (other.deserializeAttachment() as Attachment).seat === seat) {
        other.serializeAttachment({ seat: null } satisfies Attachment);
        other.close(4003, "Opened in another tab");
      }
    }
    ws.serializeAttachment({ seat } satisfies Attachment);
    if (!room.game && room.seats[0] && room.seats[1]) {
      room.game = newGame([room.seats[0].name, room.seats[1].name], randomRoll);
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
        names: [room.seats[0]?.name ?? null, room.seats[1]?.name ?? null],
        connected,
        view: room.game ? viewFor(room.game, seat) : null,
      });
    }
  }

  private async load(): Promise<Room> {
    return (await this.ctx.storage.get<Room>("room")) ?? { seats: [null, null], game: null };
  }

  private async save(room: Room) {
    await this.ctx.storage.put("room", room);
    await this.ctx.storage.setAlarm(Date.now() + IDLE_MS);
  }
}

function send(ws: WebSocket, msg: ServerMessage) {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    // Socket already closing; the client will reconnect.
  }
}
