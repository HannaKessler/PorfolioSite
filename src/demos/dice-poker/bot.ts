/**
 * The computer opponent (Stage 1): exact odds plus simple betting rules.
 *
 * It decides from its own SeatView only, the same thing a person in its seat
 * would see, so it can't peek at hidden dice. Dice are independent (no deck),
 * so every chance below is counted exactly rather than estimated:
 * - a player's final hand is their locked dice plus k fresh dice: at most
 *   6^5 = 7,776 outcomes;
 * - before the re-roll, the opponent is modelled as rolling 5 random dice and
 *   locking the dice that give them the best chance of winning.
 * Opponent bets shift that model toward stronger hands, by how often this
 * opponent has been seen bluffing. The bot also bluffs more against players
 * who fold a lot.
 */
import { applyAction, compareHands, evaluateHand, legalActions, viewFor, type Action, type GameState, type Seat, type SeatView } from "./rules";

// ---------------------------------------------------------------- hand tables

/** Every distinct 5-dice hand (as sorted dice), 252 of them. */
const HANDS: number[][] = [];
/** Sorted dice → index into HANDS. */
const HAND_INDEX = new Map<number, number>();
/** Strength of each hand: equal hands share a number, higher wins. */
const STRENGTH: number[] = [];
let LEVELS = 0;

const code = (sorted: number[]) => sorted.reduce((c, d) => c * 7 + d, 0);
const handIndex = (dice: number[]) => HAND_INDEX.get(code([...dice].sort((a, b) => a - b)))!;

for (let a = 1; a <= 6; a++)
  for (let b = a; b <= 6; b++)
    for (let c = b; c <= 6; c++)
      for (let d = c; d <= 6; d++)
        for (let e = d; e <= 6; e++) {
          HAND_INDEX.set(code([a, b, c, d, e]), HANDS.length);
          HANDS.push([a, b, c, d, e]);
        }
{
  const values = HANDS.map(evaluateHand);
  const order = HANDS.map((_, i) => i).sort((i, j) => compareHands(values[i], values[j]));
  let level = -1;
  order.forEach((h, n) => {
    if (n === 0 || compareHands(values[order[n - 1]], values[h]) !== 0) level++;
    STRENGTH[h] = level;
  });
  LEVELS = level + 1;
}

/** A chance for each strength level. */
type Dist = Float64Array;

/** Calls `visit` with every way `k` dice can land (6^k of them). */
function eachRoll(k: number, visit: (faces: number[]) => void) {
  const faces = Array<number>(k).fill(1);
  for (;;) {
    visit(faces);
    let i = 0;
    while (i < k && faces[i] === 6) faces[i++] = 1;
    if (i === k) return;
    faces[i]++;
  }
}

const finalCache = new Map<number, Dist>();
/** Chances of each final strength when `locked` dice are kept and the rest re-rolled. */
export function finalDist(locked: number[]): Dist {
  const sorted = [...locked].sort((a, b) => a - b);
  const key = code([...sorted, 0]);
  let dist = finalCache.get(key);
  if (!dist) {
    dist = new Float64Array(LEVELS);
    const k = 5 - sorted.length;
    const p = 1 / 6 ** k;
    const d = dist;
    eachRoll(k, (faces) => (d[STRENGTH[handIndex([...sorted, ...faces])]] += p));
    finalCache.set(key, dist);
  }
  return dist;
}

/** Chance a hand from `mine` beats one from `theirs`, counting a tie as half. */
export function winChance(mine: Dist, theirs: Dist): number {
  let below = 0;
  let win = 0;
  for (let s = 0; s < LEVELS; s++) {
    win += mine[s] * (below + theirs[s] / 2);
    below += theirs[s];
  }
  return win;
}

function mix(parts: { dist: Dist; weight: number }[]): Dist {
  const out = new Float64Array(LEVELS);
  let total = 0;
  for (const { weight } of parts) total += weight;
  for (const { dist, weight } of parts) for (let s = 0; s < LEVELS; s++) out[s] += (dist[s] * weight) / total;
  return out;
}

export interface LockChoice {
  keep: boolean[];
  chance: number;
}

/** The lock (which dice to keep) that gives the best chance against `vs`. */
export function bestLock(dice: number[], vs: Dist): LockChoice {
  let best: LockChoice = { keep: dice.map(() => true), chance: -1 };
  for (let mask = 0; mask < 32; mask++) {
    const keep = dice.map((_, i) => ((mask >> i) & 1) === 1);
    const chance = winChance(finalDist(dice.filter((_, i) => keep[i])), vs);
    // On a near tie, keep more dice: it reveals more but it's steadier and less to explain.
    if (chance > best.chance + 1e-9) best = { keep, chance };
  }
  return best;
}

/** Model of a typical opponent: chance of each starting hand, and the final hand it leads to. */
interface Model {
  startChance: number[];
  /** Final-strength chances for each starting hand, if they lock greedily. */
  finalFrom: Dist[];
  /** How good each starting hand is (chance to win), 0..1. */
  startEquity: number[];
  /** How a typical final hand is spread: percentile of each strength level. */
  percentile: number[];
}

let model: Model | null = null;
function getModel(): Model {
  if (model) return model;
  const startChance = new Array<number>(HANDS.length).fill(0);
  eachRoll(5, (faces) => (startChance[handIndex(faces)] += 1 / 7776));
  // A hand left as rolled, as a first guess at what the opponent ends with.
  const asRolled = new Float64Array(LEVELS);
  HANDS.forEach((_, h) => (asRolled[STRENGTH[h]] += startChance[h]));
  const finalFrom = HANDS.map((dice) => {
    const { keep } = bestLock(dice, asRolled);
    return finalDist(dice.filter((_, i) => keep[i]));
  });
  const typical = mix(finalFrom.map((dist, h) => ({ dist, weight: startChance[h] })));
  const startEquity = finalFrom.map((dist) => winChance(dist, typical));
  const percentile: number[] = [];
  let below = 0;
  for (let s = 0; s < LEVELS; s++) {
    percentile.push(below + typical[s] / 2);
    below += typical[s];
  }
  model = { startChance, finalFrom, startEquity, percentile };
  return model;
}

// ---------------------------------------------------------------- memory

/** What the bot remembers about its opponent across hands. */
export interface BotMemory {
  handNo: number;
  /** Opponent bets/raises this hand, per betting round. */
  oppAggression: [number, number];
  /** The bot's own raises this hand, per betting round. */
  botRaises: [number, number];
  /** Times the opponent faced a bet, and folded to one. */
  facedBets: number;
  foldsToBets: number;
  /** Hands where the opponent bet in round 2 and showed down, and how many of those were weak. */
  shownBets: number;
  shownBluffs: number;
}

export function newMemory(): BotMemory {
  return { handNo: 0, oppAggression: [0, 0], botRaises: [0, 0], facedBets: 0, foldsToBets: 0, shownBets: 0, shownBluffs: 0 };
}

/** How often this opponent folds to a bet (starts at about 1 in 3). */
const foldRate = (m: BotMemory) => (m.foldsToBets + 1) / (m.facedBets + 3);
/** How often this opponent's bets turn out weak (starts at about 1 in 5). */
const bluffRate = (m: BotMemory) => (m.shownBluffs + 1) / (m.shownBets + 5);

function syncHand(m: BotMemory, handNo: number) {
  if (m.handNo === handNo) return;
  m.handNo = handNo;
  m.oppAggression = [0, 0];
  m.botRaises = [0, 0];
}

/**
 * Update the memory after `seat` took `action`, turning `before` into `after`.
 * Uses only what both players see: the action, and the hands shown at a showdown.
 */
export function observe(m: BotMemory, botSeat: Seat, before: GameState, seat: Seat, action: Action, after: GameState) {
  syncHand(m, before.handNo);
  const round = before.round - 1;
  if (before.phase === "bet") {
    if (seat === botSeat) {
      if (action.type === "raise") m.botRaises[round]++;
    } else {
      if (action.type === "raise") m.oppAggression[round]++;
      if (legalActions(before, seat).toCall > 0) {
        m.facedBets++;
        if (action.type === "fold") m.foldsToBets++;
      }
    }
  }
  if (after.result?.reason === "showdown" && before.phase === "bet" && m.oppAggression[1] > 0) {
    const opp = (1 - botSeat) as Seat;
    const strength = STRENGTH[handIndex(after.dice[opp])];
    m.shownBets++;
    if (getModel().percentile[strength] < 0.4) m.shownBluffs++;
  }
}

// ---------------------------------------------------------------- reading the opponent

/** How much a bet makes a hand of this strength (0..1) more likely: stronger hands bet more often. */
function betWeight(strength01: number, bets: number, m: BotMemory) {
  if (bets === 0) return 1;
  const b = bluffRate(m);
  return b + (1 - b) * strength01 ** (1.5 * bets);
}

/** Opponent's likely final hand before the re-roll, from their round-1 bets. */
function opponentBeforeReroll(m: BotMemory): Dist {
  const md = getModel();
  return mix(
    md.finalFrom.map((dist, h) => ({ dist, weight: md.startChance[h] * betWeight(md.startEquity[h], m.oppAggression[0], m) })),
  );
}

/** Chance the bot wins once all dice are set, given what the opponent shows and how they bet. */
function chanceAfterReroll(mine: number[], oppShown: (number | null)[], m: BotMemory): number {
  const md = getModel();
  const locked = oppShown.filter((d): d is number => d !== null);
  const me = STRENGTH[handIndex(mine)];
  let win = 0;
  let total = 0;
  eachRoll(5 - locked.length, (faces) => {
    const s = STRENGTH[handIndex([...locked, ...faces])];
    const w = betWeight(md.percentile[s], m.oppAggression[1], m);
    total += w;
    win += w * (me > s ? 1 : me === s ? 0.5 : 0);
  });
  return win / total;
}

// ---------------------------------------------------------------- deciding

export type Rand = () => number;

/** The bot's move for this view, or null when it has nothing to do. */
export function chooseAction(v: SeatView, m: BotMemory, rand: Rand = Math.random): Action | null {
  syncHand(m, v.handNo);
  const L = v.legal;
  if (L.canLock) return { type: "lock", keep: bestLock(v.you.dice, opponentBeforeReroll(m)).keep };
  if (!L.yourTurn) return null;

  const round = v.round;
  const chance =
    round === 1 ? bestLock(v.you.dice, opponentBeforeReroll(m)).chance : chanceAfterReroll(v.you.dice, v.opponent.dice, m);
  return bet(chance, v, m, rand);
}

const clampBet = (n: number, max: number) => Math.max(1, Math.min(max, Math.round(n)));

function bet(chance: number, v: SeatView, m: BotMemory, rand: Rand): Action {
  const L = v.legal;
  const pot = v.pot;
  const round = v.round;
  const canRaise = L.maxRaise > 0 && m.botRaises[round - 1] < 2;
  const valueLine = round === 1 ? 0.62 : 0.66;
  // Bluff more against players who fold a lot; less before the re-roll, when hands can still change.
  const bluff = Math.min(0.4, Math.max(0.04, 0.12 + (foldRate(m) - 1 / 3) * 0.8)) * (round === 1 ? 0.5 : 1);

  if (L.toCall === 0) {
    if (canRaise && chance >= valueLine) {
      // Sometimes check a good hand before the re-roll, so a check doesn't always mean weak.
      if (round === 1 && rand() < 0.2) return { type: "check" };
      return { type: "raise", amount: clampBet(chance >= 0.85 ? pot : pot / 2, L.maxRaise) };
    }
    if (canRaise && chance < 0.35 && rand() < bluff) return { type: "raise", amount: clampBet(pot / 2, L.maxRaise) };
    return { type: "check" };
  }

  if (canRaise && chance >= 0.82 && rand() < 0.6) {
    return { type: "raise", amount: clampBet((pot + L.toCall) * 0.75, L.maxRaise) };
  }
  const price = L.toCall / (pot + L.toCall);
  // Call a bit lighter against an opponent who has been caught bluffing.
  const margin = 0.04 - (bluffRate(m) - 0.2) * 0.2;
  if (chance >= price + margin) return { type: "call" };
  return { type: "fold" };
}

/** Plays the bot's move in `game`, if it has one. For tests and self-play. */
export function botStep(game: GameState, seat: Seat, m: BotMemory, roll: () => number, rand: Rand = Math.random): GameState | null {
  const action = chooseAction(viewFor(game, seat), m, rand);
  if (!action) return null;
  const after = applyAction(game, seat, action, roll);
  observe(m, seat, game, seat, action, after);
  return after;
}
