import { describe, expect, it } from "vitest";
import { bestLock, chooseAction, finalDist, newMemory, observe, winChance, type BotMemory } from "../../src/demos/dice-poker/bot";
import { applyAction, newGame, nextHand, randomRoll, viewFor, type GameState, type Seat, type SeatView } from "../../src/demos/dice-poker/rules";

/** A seeded random number source, so failures repeat. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function seq(...faces: number[]) {
  let i = 0;
  return () => faces[Math.min(i++, faces.length - 1)];
}

/** A game at betting round 2 with the given final dice, and the opponent's locked dice. */
function roundTwo(bot: number[], opp: number[], oppKeep: boolean[]): GameState {
  let s = newGame(["Bot", "Human"], seq(...bot, ...opp));
  s = applyAction(s, s.toAct, { type: "check" }, seq(1));
  s = applyAction(s, s.toAct, { type: "check" }, seq(1));
  s = applyAction(s, 0, { type: "lock", keep: [true, true, true, true, true] }, seq(1));
  // The opponent's re-rolled dice come back as the same faces, so the hand is known.
  const rerolled = opp.filter((_, i) => !oppKeep[i]);
  return applyAction(s, 1, { type: "lock", keep: oppKeep }, seq(...(rerolled.length ? rerolled : [1])));
}

const ALL = [true, true, true, true, true];

describe("odds", () => {
  it("counts final-hand chances exactly", () => {
    const sum = (d: Float64Array) => d.reduce((a, b) => a + b, 0);
    expect(sum(finalDist([]))).toBeCloseTo(1, 10);
    expect(sum(finalDist([6, 6]))).toBeCloseTo(1, 10);
    // Four 6s plus one die: one in six makes five of a kind.
    const d = finalDist([6, 6, 6, 6]);
    expect(d[d.length - 1]).toBeCloseTo(1 / 6, 10);
  });

  it("a hand against itself is an even chance", () => {
    const d = finalDist([3, 4]);
    expect(winChance(d, d)).toBeCloseTo(0.5, 10);
  });

  it("locks the dice a sensible player would", () => {
    const anyone = finalDist([]);
    expect(bestLock([6, 6, 6, 6, 1], anyone).keep).toEqual([true, true, true, true, false]);
    expect(bestLock([2, 3, 4, 5, 6], anyone).keep).toEqual(ALL);
    expect(bestLock([5, 5, 5, 2, 2], anyone).keep).toEqual(ALL);
    // A lone pair: keep the pair, re-roll the rest.
    expect(bestLock([4, 4, 1, 2, 6], anyone).keep).toEqual([true, true, false, false, false]);
  });
});

describe("decisions", () => {
  const act = (s: GameState, seat: Seat, m: BotMemory = newMemory()) => chooseAction(viewFor(s, seat), m, () => 0.99);

  it("bets five of a kind after the re-roll and calls a bet with it", () => {
    // Bot (seat 0) has five 6s; the opponent shows a pair and re-rolled three.
    let s = roundTwo([6, 6, 6, 6, 6], [2, 2, 1, 3, 4], [true, true, false, false, false]);
    expect(s.toAct).toBe(1);
    s = applyAction(s, 1, { type: "raise", amount: 20 }, seq(1));
    expect(act(s, 0)?.type).toMatch(/call|raise/);
  });

  it("folds a hopeless hand to a big bet", () => {
    // Bot has high die; the opponent shows four 6s.
    let s = roundTwo([1, 2, 3, 4, 6], [6, 6, 6, 6, 2], [true, true, true, true, false]);
    s = applyAction(s, 1, { type: "raise", amount: 40 }, seq(1));
    expect(act(s, 0)).toEqual({ type: "fold" });
  });

  it("checks rather than folds when there is nothing to call", () => {
    const s = roundTwo([1, 2, 3, 4, 6], [6, 6, 6, 6, 2], [true, true, true, true, false]);
    const after = applyAction(s, 1, { type: "check" }, seq(1));
    expect(act(after, 0)).toEqual({ type: "check" });
  });

  it("decides from its own view only", () => {
    const v: SeatView = viewFor(roundTwo([6, 6, 6, 6, 6], [2, 2, 1, 3, 4], [true, true, false, false, false]), 0);
    expect(v.opponent.dice).toEqual([2, 2, null, null, null]);
  });
});

describe("self-play", () => {
  /** Two bots play whole games; every move must be legal and every game must end. */
  it("only ever makes legal moves, and games finish", () => {
    const rand = seeded(7);
    const roll = () => 1 + Math.floor(rand() * 6);
    let hands = 0;
    for (let g = 0; g < 6; g++) {
      let s = newGame(["A", "B"], roll);
      const mem: [BotMemory, BotMemory] = [newMemory(), newMemory()];
      for (let step = 0; step < 20000 && s.phase !== "gameOver"; step++) {
        if (s.phase === "handOver") {
          hands++;
          s = nextHand(nextHand(s, 0, roll), 1, roll);
          continue;
        }
        let moved = false;
        for (const seat of [0, 1] as Seat[]) {
          const action = chooseAction(viewFor(s, seat), mem[seat], rand);
          if (!action) continue;
          const after = applyAction(s, seat, action, roll); // throws on an illegal move
          observe(mem[0], 0, s, seat, action, after);
          observe(mem[1], 1, s, seat, action, after);
          s = after;
          moved = true;
          break;
        }
        expect(moved).toBe(true);
      }
      expect(s.phase).toBe("gameOver");
      expect(s.stacks[0] + s.stacks[1] + s.pot).toBe(200);
    }
    expect(hands).toBeGreaterThan(6);
  });

  it("decides quickly", () => {
    const s = newGame(["A", "B"], randomRoll);
    chooseAction(viewFor(s, s.toAct), newMemory()); // warm up the tables
    const t = performance.now();
    for (let i = 0; i < 20; i++) chooseAction(viewFor(newGame(["A", "B"], randomRoll), 0), newMemory());
    expect((performance.now() - t) / 20).toBeLessThan(50);
  });
});

describe("against a bully", () => {
  /**
   * A bully who plays like the bot, except that every check becomes a bet of `size` × the pot.
   * Plays `hands` single hands from fresh 100-coin stacks and reports the bot's average result and
   * how often it folded when facing a bet bigger than the pot.
   */
  function play(size: number, hands: number) {
    const rand = seeded(5);
    const roll = () => 1 + Math.floor(rand() * 6);
    const botMem = newMemory();
    const bullyMem = newMemory();
    const bullyRand = seeded(99);
    let total = 0;
    let faced = 0;
    let folded = 0;
    for (let h = 0; h < hands; h++) {
      let s = newGame(["Bot", "Bully"], roll);
      s.handNo = h + 1;
      s.opener = (h % 2) as Seat;
      s.toAct = s.opener;
      while (s.phase !== "handOver") {
        let seat: Seat = 0;
        let action = chooseAction(viewFor(s, 0), botMem, rand);
        if (action) {
          const v = viewFor(s, 0);
          if (v.legal.toCall > v.pot - v.legal.toCall) {
            faced++;
            if (action.type === "fold") folded++;
          }
        } else {
          seat = 1;
          const v = viewFor(s, 1);
          action = chooseAction(v, bullyMem, bullyRand)!;
          if (action.type === "check" && v.legal.maxRaise > 0) {
            action = { type: "raise", amount: Math.max(1, Math.min(v.legal.maxRaise, Math.round(v.pot * size))) };
          }
        }
        const after = applyAction(s, seat, action, roll);
        observe(botMem, 0, s, seat, action, after);
        observe(bullyMem, 1, s, seat, action, after);
        s = after;
      }
      total += s.stacks[0] - 100;
    }
    return { perHand: total / hands, foldShare: folded / faced };
  }

  // Before the fix the bot folded about 60% of the time to a 3× pot bet; now under 40%.
  it("keeps calling a fair share of big bets, and bullying it doesn't pay", () => {
    const r = play(3, 1500);
    expect(r.foldShare).toBeLessThan(0.5);
    expect(r.perHand).toBeGreaterThan(0);
  });

  it("an all-in every time it checks doesn't pay either", () => {
    expect(play(Infinity, 1500).perHand).toBeGreaterThan(0);
  });
});
