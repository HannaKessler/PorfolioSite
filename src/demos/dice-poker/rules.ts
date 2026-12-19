/**
 * Dice Poker rules: pure game logic shared by the server room and the page.
 *
 * Each hand:
 * 1. Both players wager 5 dice and roll them in the open.
 * 2. "roll": each player secretly chooses how many more dice to wager, 0 to
 *    MAX_HIDDEN_ROLL. No matching and no turns. Once both have chosen, those dice are
 *    rolled hidden.
 * 3. "bet": a betting round (check, bet, raise, call, fold). These dice are
 *    only wagered, never rolled.
 * 4. Showdown: the best 5-dice poker hand from each player's open and hidden
 *    dice wins the pot.
 */

export const STARTING_STACK = 30;
export const OPENING_WAGER = 5;
/** Most extra dice a player can choose to roll hidden in round 2. */
export const MAX_HIDDEN_ROLL = 5;
const LOG_LENGTH = 12;

export type Seat = 0 | 1;
export type Pair<T> = [T, T];
export type Phase = "roll" | "bet" | "handOver" | "gameOver";
export type Action =
  | { type: "roll"; count: number }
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
  names: Pair<string>;
  stacks: Pair<number>;
  /** Includes any odd die carried over from a tied hand. */
  pot: number;
  handNo: number;
  /** Opens the betting round this hand; alternates each hand. */
  opener: Seat;
  phase: Phase;
  open: Pair<number[]>;
  hidden: Pair<number[]>;
  /** How many dice each player chose to roll hidden; null until they choose. */
  chosen: Pair<number | null>;
  toAct: Seat;
  /** Dice put in during the betting round. */
  roundBets: Pair<number>;
  acted: Pair<boolean>;
  result: HandResult | null;
  /** Who has asked for the next hand. */
  ready: Pair<boolean>;
  gameWinner: Seat | null;
  log: string[];
}

export interface Legal {
  /** Roll phase: this player still has to choose. */
  canChoose: boolean;
  /** Most dice this player can choose to roll. */
  maxRoll: number;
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
  handNo: number;
  pot: number;
  toAct: Seat;
  you: { name: string; stack: number; open: number[]; hidden: number[]; chosen: number | null; roundBet: number };
  opponent: {
    name: string;
    stack: number;
    open: number[];
    /** null until revealed at showdown. */
    hidden: number[] | null;
    hiddenCount: number;
    /** Whether they have chosen their roll; the number stays secret until both have. */
    hasChosen: boolean;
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
const diceWord = (n: number) => `${n} ${n === 1 ? "die" : "dice"}`;

function addLog(s: GameState, line: string) {
  s.log.push(line);
  if (s.log.length > LOG_LENGTH) s.log.splice(0, s.log.length - LOG_LENGTH);
}

function startHand(s: GameState, opener: Seat, roll: Roller) {
  s.result = null;
  s.ready = [false, false];
  s.open = [[], []];
  s.hidden = [[], []];
  s.chosen = [null, null];
  s.roundBets = [0, 0];
  s.acted = [false, false];
  if (s.stacks[0] < OPENING_WAGER || s.stacks[1] < OPENING_WAGER) {
    s.phase = "gameOver";
    s.gameWinner = s.stacks[0] >= s.stacks[1] ? 0 : 1;
    addLog(s, `${s.names[s.gameWinner]} wins the game!`);
    return;
  }
  s.handNo += 1;
  s.opener = opener;
  s.toAct = opener;
  s.phase = "roll";
  for (const p of [0, 1] as Seat[]) {
    s.stacks[p] -= OPENING_WAGER;
    s.pot += OPENING_WAGER;
  }
  s.open = [rollN(OPENING_WAGER, roll), rollN(OPENING_WAGER, roll)];
  addLog(s, `Hand ${s.handNo}: both wager ${OPENING_WAGER} dice and roll in the open.`);
}

export function newGame(names: Pair<string>, roll: Roller): GameState {
  const s: GameState = {
    names: [...names],
    stacks: [STARTING_STACK, STARTING_STACK],
    pot: 0,
    handNo: 0,
    opener: 0,
    phase: "roll",
    open: [[], []],
    hidden: [[], []],
    chosen: [null, null],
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
  canChoose: false,
  maxRoll: 0,
  yourTurn: false,
  toCall: 0,
  canCheck: false,
  canCall: false,
  canFold: false,
  maxRaise: 0,
};

export function legalActions(s: GameState, seat: Seat): Legal {
  if (s.phase === "roll") {
    return s.chosen[seat] === null ? { ...NONE, canChoose: true, maxRoll: Math.min(MAX_HIDDEN_ROLL, s.stacks[seat]) } : NONE;
  }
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
    maxRaise: Math.max(0, Math.min(s.stacks[seat] - toCall, s.stacks[opp])),
  };
}

function pay(s: GameState, seat: Seat, n: number) {
  s.stacks[seat] -= n;
  s.roundBets[seat] += n;
  s.pot += n;
}

function showdown(s: GameState) {
  const hands: Pair<HandValue> = [
    evaluateHand([...s.open[0], ...s.hidden[0]]),
    evaluateHand([...s.open[1], ...s.hidden[1]]),
  ];
  const c = compareHands(hands[0], hands[1]);
  const winner: Seat | null = c > 0 ? 0 : c < 0 ? 1 : null;
  const pot = s.pot;
  if (winner === null) {
    const half = Math.floor(pot / 2);
    s.stacks[0] += half;
    s.stacks[1] += half;
    s.pot = pot - 2 * half;
    const carry = s.pot ? " The odd die carries over to the next hand." : "";
    addLog(s, `Showdown: tie with ${hands[0].name}. The ${pot}-dice pot is split.${carry}`);
  } else {
    s.stacks[winner] += pot;
    s.pot = 0;
    addLog(s, `Showdown: ${s.names[winner]} wins ${pot} dice with ${hands[winner].name}.`);
  }
  s.roundBets = [0, 0];
  s.result = { reason: "showdown", winner, pot, hands };
  s.phase = "handOver";
}

export function applyAction(state: GameState, seat: Seat, action: Action, roll: Roller): GameState {
  const legal = legalActions(state, seat);
  const s = structuredClone(state);
  const opp = other(seat);
  const who = s.names[seat];

  if (s.phase === "roll") {
    if (action.type !== "roll") throw new RuleError("Choose how many dice to roll first.");
    if (!legal.canChoose) throw new RuleError("You've already chosen.");
    const n = action.count;
    if (!Number.isInteger(n) || n < 0 || n > legal.maxRoll) throw new RuleError(`Choose between 0 and ${legal.maxRoll} dice.`);
    s.chosen[seat] = n;
    s.stacks[seat] -= n;
    s.pot += n;
    if (s.chosen[opp] === null) {
      addLog(s, `${who} has chosen.`);
      return s;
    }
    const [a, b] = s.chosen as Pair<number>;
    s.hidden = [rollN(a, roll), rollN(b, roll)];
    addLog(s, `${s.names[0]} rolls ${diceWord(a)} hidden, ${s.names[1]} rolls ${diceWord(b)}.`);
    s.phase = "bet";
    s.toAct = s.opener;
    return s;
  }

  if (!legal.yourTurn) throw new RuleError("It's not your turn.");
  switch (action.type) {
    case "check":
      if (!legal.canCheck) throw new RuleError("You can't check: there's a bet to call.");
      s.acted[seat] = true;
      addLog(s, `${who} checks.`);
      if (s.acted[opp]) showdown(s);
      else s.toAct = opp;
      break;
    case "call":
      if (!legal.canCall) throw new RuleError("There's nothing to call.");
      pay(s, seat, legal.toCall);
      addLog(s, `${who} calls ${legal.toCall}.`);
      showdown(s);
      break;
    case "raise": {
      const n = action.amount;
      if (!Number.isInteger(n) || n < 1 || n > legal.maxRaise) {
        throw new RuleError(legal.maxRaise ? `Raise between 1 and ${legal.maxRaise} dice.` : "No raise is possible.");
      }
      pay(s, seat, legal.toCall + n);
      s.acted[seat] = true;
      s.toAct = opp;
      addLog(s, legal.toCall ? `${who} calls ${legal.toCall} and raises ${n}.` : `${who} bets ${n}.`);
      break;
    }
    case "fold": {
      const pot = s.pot;
      s.stacks[opp] += pot;
      s.pot = 0;
      s.roundBets = [0, 0];
      s.result = { reason: "fold", winner: opp, pot };
      s.phase = "handOver";
      addLog(s, `${who} folds. ${s.names[opp]} takes ${pot} dice.`);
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
  return {
    seat,
    phase: s.phase,
    handNo: s.handNo,
    toAct: s.toAct,
    you: {
      name: s.names[seat],
      stack: s.stacks[seat],
      open: s.open[seat],
      hidden: s.hidden[seat],
      chosen: s.chosen[seat],
      roundBet: s.roundBets[seat],
    },
    opponent: {
      name: s.names[opp],
      // While choosing, the opponent's stack would give their number away.
      stack: s.phase === "roll" && s.chosen[opp] !== null ? s.stacks[opp] + s.chosen[opp]! : s.stacks[opp],
      open: s.open[opp],
      hidden: revealed ? s.hidden[opp] : null,
      hiddenCount: s.hidden[opp].length,
      hasChosen: s.chosen[opp] !== null,
      roundBet: s.roundBets[opp],
    },
    legal: legalActions(s, seat),
    // Same for the pot.
    pot: s.phase === "roll" && s.chosen[opp] !== null ? s.pot - s.chosen[opp]! : s.pot,
    result,
    ready: s.ready,
    gameWinner: s.gameWinner,
    log: s.log,
  };
}
