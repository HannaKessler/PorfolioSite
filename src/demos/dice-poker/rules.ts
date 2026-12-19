/**
 * Dice Poker rules: pure game logic shared by the server room and the page.
 *
 * Players bet coins. Each hand:
 * 1. Both players pay the ante and roll 5 dice hidden.
 * 2. Betting round 1 (check, bet, raise, call, fold), started by the opener.
 * 3. "lock": each player secretly picks which dice to lock in. Once both have,
 *    the locked dice are revealed and the rest are re-rolled hidden.
 * 4. Betting round 2, started by the other player.
 * 5. Showdown: the better 5-dice poker hand wins the pot.
 */

export const STARTING_COINS = 100;
export const ANTE = 5;
export const DICE = 5;
/** Bump when GameState changes shape, so stored games from older rules are dropped. */
export const RULES_VERSION = 3;
const LOG_LENGTH = 12;

export type Seat = 0 | 1;
export type Pair<T> = [T, T];
export type Phase = "bet" | "lock" | "handOver" | "gameOver";
export type Action =
  | { type: "lock"; keep: boolean[] }
  | { type: "check" }
  | { type: "call" }
  | { type: "raise"; amount: number }
  | { type: "fold" };

export interface HandValue {
  /** 7 = five of a kind … 0 = high die. */
  rank: number;
  name: string;
  /** Compared left to right after rank. */
  tiebreak: number[];
  /** The five dice that make the hand, best first. */
  dice: number[];
}

export interface HandResult {
  reason: "fold" | "showdown";
  /** null = tie. */
  winner: Seat | null;
  pot: number;
  hands?: Pair<HandValue>;
}

export interface GameState {
  version: number;
  names: Pair<string>;
  /** Coins each player holds. */
  stacks: Pair<number>;
  /** Includes any odd coin carried over from a tied hand. */
  pot: number;
  handNo: number;
  /** Opens betting round 1 this hand; alternates each hand. */
  opener: Seat;
  phase: Phase;
  /** Betting round 1 before the re-roll, 2 after. */
  round: 1 | 2;
  dice: Pair<number[]>;
  /** Which dice each player locks in; null until they choose. */
  kept: Pair<boolean[] | null>;
  /** True once both have chosen and the unlocked dice were re-rolled. */
  rerolled: boolean;
  toAct: Seat;
  /** Coins put in during the current betting round. */
  roundBets: Pair<number>;
  acted: Pair<boolean>;
  result: HandResult | null;
  /** Who has asked for the next hand. */
  ready: Pair<boolean>;
  gameWinner: Seat | null;
  log: string[];
}

export interface Legal {
  /** Lock phase: this player still has to choose. */
  canLock: boolean;
  /** Betting phase: it's this player's turn. */
  yourTurn: boolean;
  toCall: number;
  canCheck: boolean;
  canCall: boolean;
  canFold: boolean;
  /** 0 = no raise possible. */
  maxRaise: number;
}

export interface SeatView {
  seat: Seat;
  phase: Phase;
  round: 1 | 2;
  handNo: number;
  pot: number;
  toAct: Seat;
  you: {
    name: string;
    stack: number;
    dice: number[];
    /** Your lock choice; null until you choose. */
    kept: boolean[] | null;
    roundBet: number;
  };
  opponent: {
    name: string;
    stack: number;
    /** null for each die you can't see: all of them before the re-roll, the re-rolled ones after. */
    dice: (number | null)[];
    /** Whether they have chosen their locks; which ones stays secret until both have. */
    hasLocked: boolean;
    roundBet: number;
  };
  legal: Legal;
  result: HandResult | null;
  ready: Pair<boolean>;
  gameWinner: Seat | null;
  log: string[];
}

export class RuleError extends Error {}

export type Roller = () => number;
export const randomRoll: Roller = () => {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0] % 6) + 1;
};

// ---------------------------------------------------------------- hands

const NAMES = ["High die", "Pair", "Two pair", "Three of a kind", "Straight", "Full house", "Four of a kind", "Five of a kind"];

function hand(rank: number, tiebreak: number[], dice: number[]): HandValue {
  return { rank, name: NAMES[rank], tiebreak, dice };
}

/** Best 5-dice hand from any number (≥ 5) of dice. */
export function evaluateHand(all: number[]): HandValue {
  const sorted = [...all].sort((a, b) => b - a);
  const count = (v: number) => sorted.filter((d) => d === v).length;
  const values = [6, 5, 4, 3, 2, 1];
  const withAtLeast = (n: number) => values.filter((v) => count(v) >= n);
  /** Highest remaining dice after taking `n` copies of each value in `used`. */
  const kickers = (used: [number, number][], n: number) => {
    const rest = [...sorted];
    for (const [v, k] of used) for (let i = 0; i < k; i++) rest.splice(rest.indexOf(v), 1);
    return rest.slice(0, n);
  };
  const rep = (v: number, n: number) => Array(n).fill(v);

  const fives = withAtLeast(5);
  if (fives.length) return hand(7, [fives[0]], rep(fives[0], 5));

  const fours = withAtLeast(4);
  if (fours.length) {
    const [k] = kickers([[fours[0], 4]], 1);
    return hand(6, [fours[0], k], [...rep(fours[0], 4), k]);
  }

  const threes = withAtLeast(3);
  if (threes.length) {
    const t = threes[0];
    const p = withAtLeast(2).find((v) => v !== t);
    if (p !== undefined) return hand(5, [t, p], [...rep(t, 3), ...rep(p, 2)]);
  }

  const has = (...vs: number[]) => vs.every((v) => count(v) > 0);
  if (has(2, 3, 4, 5, 6)) return hand(4, [6], [6, 5, 4, 3, 2]);
  if (has(1, 2, 3, 4, 5)) return hand(4, [5], [5, 4, 3, 2, 1]);

  if (threes.length) {
    const t = threes[0];
    const ks = kickers([[t, 3]], 2);
    return hand(3, [t, ...ks], [...rep(t, 3), ...ks]);
  }

  const pairs = withAtLeast(2);
  if (pairs.length >= 2) {
    const [p1, p2] = pairs;
    const ks = kickers([[p1, 2], [p2, 2]], 1);
    return hand(2, [p1, p2, ...ks], [...rep(p1, 2), ...rep(p2, 2), ...ks]);
  }
  if (pairs.length === 1) {
    const p = pairs[0];
    const ks = kickers([[p, 2]], 3);
    return hand(1, [p, ...ks], [...rep(p, 2), ...ks]);
  }
  const top = sorted.slice(0, 5);
  return hand(0, top, top);
}

/** > 0 when a beats b, < 0 when b wins, 0 for a tie. */
export function compareHands(a: HandValue, b: HandValue): number {
  if (a.rank !== b.rank) return a.rank - b.rank;
  for (let i = 0; i < Math.max(a.tiebreak.length, b.tiebreak.length); i++) {
    const d = (a.tiebreak[i] ?? 0) - (b.tiebreak[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

// ---------------------------------------------------------------- game

const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
const rollN = (n: number, roll: Roller) => Array.from({ length: n }, () => roll());
const coins = (n: number) => `${n} ${n === 1 ? "coin" : "coins"}`;

function addLog(s: GameState, line: string) {
  s.log.push(line);
  if (s.log.length > LOG_LENGTH) s.log.splice(0, s.log.length - LOG_LENGTH);
}

function startBetting(s: GameState, round: 1 | 2) {
  s.phase = "bet";
  s.round = round;
  s.roundBets = [0, 0];
  s.acted = [false, false];
  s.toAct = round === 1 ? s.opener : other(s.opener);
}

function startHand(s: GameState, opener: Seat, roll: Roller) {
  s.result = null;
  s.ready = [false, false];
  s.dice = [[], []];
  s.kept = [null, null];
  s.rerolled = false;
  s.roundBets = [0, 0];
  s.acted = [false, false];
  if (s.stacks[0] < ANTE || s.stacks[1] < ANTE) {
    s.phase = "gameOver";
    s.gameWinner = s.stacks[0] >= s.stacks[1] ? 0 : 1;
    addLog(s, `${s.names[s.gameWinner]} wins the game!`);
    return;
  }
  s.handNo += 1;
  s.opener = opener;
  for (const p of [0, 1] as Seat[]) {
    s.stacks[p] -= ANTE;
    s.pot += ANTE;
  }
  s.dice = [rollN(DICE, roll), rollN(DICE, roll)];
  addLog(s, `Hand ${s.handNo}: both ante ${coins(ANTE)} and roll 5 dice hidden.`);
  startBetting(s, 1);
}

export function newGame(names: Pair<string>, roll: Roller): GameState {
  const s: GameState = {
    version: RULES_VERSION,
    names: [...names],
    stacks: [STARTING_COINS, STARTING_COINS],
    pot: 0,
    handNo: 0,
    opener: 0,
    phase: "bet",
    round: 1,
    dice: [[], []],
    kept: [null, null],
    rerolled: false,
    toAct: 0,
    roundBets: [0, 0],
    acted: [false, false],
    result: null,
    ready: [false, false],
    gameWinner: null,
    log: [],
  };
  startHand(s, 0, roll);
  return s;
}

const NONE: Legal = {
  canLock: false,
  yourTurn: false,
  toCall: 0,
  canCheck: false,
  canCall: false,
  canFold: false,
  maxRaise: 0,
};

export function legalActions(s: GameState, seat: Seat): Legal {
  if (s.phase === "lock") return s.kept[seat] === null ? { ...NONE, canLock: true } : NONE;
  if (s.phase !== "bet" || s.toAct !== seat) return NONE;
  const opp = other(seat);
  const toCall = s.roundBets[opp] - s.roundBets[seat];
  return {
    ...NONE,
    yourTurn: true,
    toCall,
    canCheck: toCall === 0,
    canCall: toCall > 0,
    canFold: true,
    // No side pots: never raise past what the opponent can call.
    maxRaise: Math.max(0, Math.min(s.stacks[seat] - toCall, s.stacks[opp])),
  };
}

function pay(s: GameState, seat: Seat, n: number) {
  s.stacks[seat] -= n;
  s.roundBets[seat] += n;
  s.pot += n;
}

function showdown(s: GameState) {
  const hands: Pair<HandValue> = [evaluateHand(s.dice[0]), evaluateHand(s.dice[1])];
  const c = compareHands(hands[0], hands[1]);
  const winner: Seat | null = c > 0 ? 0 : c < 0 ? 1 : null;
  const pot = s.pot;
  if (winner === null) {
    const half = Math.floor(pot / 2);
    s.stacks[0] += half;
    s.stacks[1] += half;
    s.pot = pot - 2 * half;
    const carry = s.pot ? " The odd coin carries over to the next hand." : "";
    addLog(s, `Showdown: tie with ${hands[0].name}. The ${coins(pot)} pot is split.${carry}`);
  } else {
    s.stacks[winner] += pot;
    s.pot = 0;
    addLog(s, `Showdown: ${s.names[winner]} wins ${coins(pot)} with ${hands[winner].name}.`);
  }
  s.roundBets = [0, 0];
  s.result = { reason: "showdown", winner, pot, hands };
  s.phase = "handOver";
}

/** A betting round is over: move on to the re-roll, or to the showdown. */
function endBetting(s: GameState) {
  if (s.round === 2) return showdown(s);
  s.phase = "lock";
  s.roundBets = [0, 0];
  s.acted = [false, false];
}

function lockIn(s: GameState, seat: Seat, keep: unknown, roll: Roller) {
  if (!Array.isArray(keep) || keep.length !== DICE || keep.some((k) => typeof k !== "boolean")) {
    throw new RuleError("Choose which of your 5 dice to lock in.");
  }
  s.kept[seat] = [...keep];
  const opp = other(seat);
  if (s.kept[opp] === null) {
    addLog(s, `${s.names[seat]} has chosen.`);
    return;
  }
  for (const p of [0, 1] as Seat[]) {
    s.dice[p] = s.dice[p].map((d, i) => (s.kept[p]![i] ? d : roll()));
  }
  s.rerolled = true;
  const rerolls = (p: Seat) => s.kept[p]!.filter((k) => !k).length;
  addLog(s, `${s.names[0]} re-rolls ${rerolls(0)}, ${s.names[1]} re-rolls ${rerolls(1)}. Locked dice are revealed.`);
  startBetting(s, 2);
}

export function applyAction(state: GameState, seat: Seat, action: Action, roll: Roller): GameState {
  const legal = legalActions(state, seat);
  const s = structuredClone(state);
  const opp = other(seat);
  const who = s.names[seat];

  if (s.phase === "lock") {
    if (action.type !== "lock") throw new RuleError("Choose which dice to lock in first.");
    if (!legal.canLock) throw new RuleError("You've already chosen.");
    lockIn(s, seat, action.keep, roll);
    return s;
  }

  if (action.type === "lock") throw new RuleError("It's not time to lock dice.");
  if (!legal.yourTurn) throw new RuleError("It's not your turn.");
  switch (action.type) {
    case "check":
      if (!legal.canCheck) throw new RuleError("You can't check: there's a bet to call.");
      s.acted[seat] = true;
      addLog(s, `${who} checks.`);
      if (s.acted[opp]) endBetting(s);
      else s.toAct = opp;
      break;
    case "call":
      if (!legal.canCall) throw new RuleError("There's nothing to call.");
      pay(s, seat, legal.toCall);
      addLog(s, `${who} calls ${legal.toCall}.`);
      endBetting(s);
      break;
    case "raise": {
      const n = action.amount;
      if (!Number.isInteger(n) || n < 1 || n > legal.maxRaise) {
        throw new RuleError(legal.maxRaise ? `Raise between 1 and ${legal.maxRaise} coins.` : "No raise is possible.");
      }
      pay(s, seat, legal.toCall + n);
      s.acted[seat] = true;
      s.toAct = opp;
      addLog(s, legal.toCall ? `${who} calls ${legal.toCall} and raises ${n}.` : `${who} bets ${n}.`);
      break;
    }
    case "fold": {
      // The part of the other player's bet that nobody called goes back to them; they win the rest.
      const uncalled = s.roundBets[opp] - s.roundBets[seat];
      s.stacks[opp] += uncalled;
      s.pot -= uncalled;
      const pot = s.pot;
      s.stacks[opp] += pot;
      s.pot = 0;
      s.roundBets = [0, 0];
      s.result = { reason: "fold", winner: opp, pot };
      s.phase = "handOver";
      addLog(s, `${who} folds. ${s.names[opp]} takes ${coins(pot)}.`);
      break;
    }
    default:
      throw new RuleError("Unknown action.");
  }
  return s;
}

/** A player asks for the next hand; it starts once both have. */
export function nextHand(state: GameState, seat: Seat, roll: Roller): GameState {
  if (state.phase !== "handOver") throw new RuleError("The hand isn't over yet.");
  const s = structuredClone(state);
  s.ready[seat] = true;
  if (s.ready[0] && s.ready[1]) startHand(s, other(s.opener), roll);
  return s;
}

/** What one seat is allowed to see. */
export function viewFor(s: GameState, seat: Seat): SeatView {
  const opp = other(seat);
  const revealed = s.result?.reason === "showdown";
  const result = s.result ? { ...s.result } : null;
  if (result && !revealed) delete result.hands;
  const oppKept = s.kept[opp];
  return {
    seat,
    phase: s.phase,
    round: s.round,
    handNo: s.handNo,
    pot: s.pot,
    toAct: s.toAct,
    you: {
      name: s.names[seat],
      stack: s.stacks[seat],
      dice: s.dice[seat],
      kept: s.kept[seat],
      roundBet: s.roundBets[seat],
    },
    opponent: {
      name: s.names[opp],
      stack: s.stacks[opp],
      dice: s.dice[opp].map((d, i) => (revealed || (s.rerolled && oppKept?.[i]) ? d : null)),
      hasLocked: oppKept !== null,
      roundBet: s.roundBets[opp],
    },
    legal: legalActions(s, seat),
    result,
    ready: s.ready,
    gameWinner: s.gameWinner,
    log: s.log,
  };
}
