import type { Action, Pair, Seat, SeatView } from "./rules";

export const WS_PATH = "/api/dice-poker/ws";
export const MAX_CODE = 32;

export type ClientMessage =
  | { t: "join"; token?: string }
  | { t: "act"; action: Action }
  | { t: "next" }
  | { t: "rematch" }
  /** Give up the seat; the game ends and the table waits for a new player. */
  | { t: "leave" };

export type ServerMessage =
  | { t: "joined"; seat: Seat; token: string }
  | {
      t: "state";
      seat: Seat;
      /** Which seats are taken. */
      seated: Pair<boolean>;
      connected: Pair<boolean>;
      /** null while waiting for the second player. */
      view: SeatView | null;
    }
  | { t: "error"; message: string }
  | { t: "full" };
