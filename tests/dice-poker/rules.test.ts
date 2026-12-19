import { describe, expect, it } from "vitest";
import {
  ANTE,
  applyAction,
  compareHands,
  evaluateHand,
  legalActions,
  newGame,
  nextHand,
  RuleError,
  STARTING_COINS,
  viewFor,
  type GameState,
  type Seat,
} from "../../src/demos/dice-poker/rules";

/** A roller that returns the given faces in order, then repeats the last one. */
function seq(...faces: number[]) {
  let i = 0;
  return () => faces[Math.min(i++, faces.length - 1)];
}

const ALL = [true, true, true, true, true];
const NONE = [false, false, false, false, false];

describe("evaluateHand", () => {
  const name = (d: number[]) => evaluateHand(d).name;

  it("names every rank", () => {
    expect(name([3, 3, 3, 3, 3])).toBe("Five of a kind");
    expect(name([3, 3, 3, 3, 1])).toBe("Four of a kind");
    expect(name([3, 3, 3, 1, 1])).toBe("Full house");
    expect(name([1, 2, 3, 4, 5])).toBe("Straight");
    expect(name([2, 3, 4, 5, 6])).toBe("Straight");
    expect(name([3, 3, 3, 1, 6])).toBe("Three of a kind");
    expect(name([3, 3, 1, 1, 6])).toBe("Two pair");
    expect(name([3, 3, 1, 2, 6])).toBe("Pair");
    expect(name([1, 2, 3, 4, 6])).toBe("High die");
  });

  it("picks the best five from more dice", () => {
    expect(evaluateHand([6, 6, 6, 6, 2, 2, 6]).name).toBe("Five of a kind");
    expect(evaluateHand([6, 6, 6, 5, 5, 2, 2, 1]).dice).toEqual([6, 6, 6, 5, 5]);
    expect(evaluateHand([1, 2, 3, 4, 5, 6, 1]).dice).toEqual([6, 5, 4, 3, 2]);
    expect(evaluateHand([4, 4, 4, 4, 6, 6, 6, 6]).dice).toEqual([6, 6, 6, 6, 4]);
    expect(evaluateHand([5, 5, 2, 2, 6, 6, 1]).dice).toEqual([6, 6, 5, 5, 2]);
  });

  it("orders ranks and breaks ties on values", () => {
    const cmp = (a: number[], b: number[]) => Math.sign(compareHands(evaluateHand(a), evaluateHand(b)));
    expect(cmp([3, 3, 3, 1, 1], [2, 3, 4, 5, 6])).toBe(1);
    expect(cmp([2, 3, 4, 5, 6], [1, 2, 3, 4, 5])).toBe(1);
    expect(cmp([6, 6, 1, 2, 3], [5, 5, 4, 3, 2])).toBe(1);
    expect(cmp([5, 5, 6, 3, 2], [5, 5, 4, 3, 2])).toBe(1);
    expect(cmp([5, 5, 6, 3, 2], [2, 6, 5, 3, 5])).toBe(0);
  });
});

describe("game flow", () => {
  // Ann (seat 0) rolls 6,6,2,3,4; Bo rolls 1,1,2,3,5.
  const start = () => newGame(["Ann", "Bo"], seq(6, 6, 2, 3, 4, /* Bo */ 1, 1, 2, 3, 5));
  const checkBoth = (s: GameState) => {
    s = applyAction(s, s.toAct, { type: "check" }, seq(1));
    return applyAction(s, s.toAct, { type: "check" }, seq(1));
  };
  /** Both lock, then the re-rolled dice come from `faces` (Ann's first). */
  const lock = (s: GameState, a: boolean[], b: boolean[], ...faces: number[]) => {
    s = applyAction(s, 0, { type: "lock", keep: a }, seq(1));
    return applyAction(s, 1, { type: "lock", keep: b }, seq(...(faces.length ? faces : [1])));
  };

  it("antes coins and rolls 5 dice each, then opens betting round 1", () => {
    const s = start();
    expect(s.stacks).toEqual([STARTING_COINS - ANTE, STARTING_COINS - ANTE]);
    expect(s.pot).toBe(2 * ANTE);
    expect(s.dice).toEqual([[6, 6, 2, 3, 4], [1, 1, 2, 3, 5]]);
    expect(s.phase).toBe("bet");
    expect(s.round).toBe(1);
    expect(s.toAct).toBe(s.opener);
  });

  it("goes to the lock phase after betting round 1", () => {
    const s = checkBoth(start());
    expect(s.phase).toBe("lock");
    expect(legalActions(s, 0).canLock).toBe(true);
    expect(legalActions(s, 1).canLock).toBe(true);
  });

  it("re-rolls only the unlocked dice once both have chosen, then betting round 2 starts with the other player", () => {
    let s = checkBoth(start());
    s = applyAction(s, 1, { type: "lock", keep: [true, true, false, false, false] }, seq(1));
    expect(s.phase).toBe("lock");
    expect(legalActions(s, 1).canLock).toBe(false);
    s = applyAction(s, 0, { type: "lock", keep: [true, true, false, false, true] }, seq(6, 5, /* Bo */ 1, 4, 4));
    expect(s.dice).toEqual([[6, 6, 6, 5, 4], [1, 1, 1, 4, 4]]);
    expect(s.phase).toBe("bet");
    expect(s.round).toBe(2);
    expect(s.toAct).toBe(1 - s.opener);
  });

  it("rejects bad lock choices, a second choice and betting during the lock phase", () => {
    let s = checkBoth(start());
    expect(() => applyAction(s, 0, { type: "lock", keep: [true, true] }, seq(1))).toThrow(RuleError);
    expect(() => applyAction(s, 0, { type: "lock", keep: [1, 0, 0, 0, 0] as unknown as boolean[] }, seq(1))).toThrow(RuleError);
    expect(() => applyAction(s, 0, { type: "check" }, seq(1))).toThrow(RuleError);
    s = applyAction(s, 0, { type: "lock", keep: ALL }, seq(1));
    expect(() => applyAction(s, 0, { type: "lock", keep: NONE }, seq(1))).toThrow(RuleError);
  });

  it("rejects locking during a betting round", () => {
    const s = start();
    expect(() => applyAction(s, s.toAct, { type: "lock", keep: ALL }, seq(1))).toThrow(RuleError);
  });

  it("locking all five re-rolls nothing; locking none re-rolls all five", () => {
    const s = lock(checkBoth(start()), ALL, NONE, 2, 2, 2, 2, 2);
    expect(s.dice).toEqual([[6, 6, 2, 3, 4], [2, 2, 2, 2, 2]]);
  });

  it("bets coins across both rounds and pays the winner at showdown", () => {
    let s = start();
    const a = s.opener;
    const b = (1 - a) as Seat;
    s = applyAction(s, a, { type: "raise", amount: 10 }, seq(1));
    s = applyAction(s, b, { type: "call" }, seq(1));
    expect(s.phase).toBe("lock");
    expect(s.roundBets).toEqual([0, 0]);
    s = lock(s, ALL, ALL);
    s = applyAction(s, b, { type: "raise", amount: 20 }, seq(1));
    s = applyAction(s, a, { type: "call" }, seq(1));
    // Ann's pair of 6s beats Bo's pair of 1s.
    expect(s.result).toMatchObject({ reason: "showdown", winner: 0, pot: 70 });
    expect(s.stacks).toEqual([95 - 30 + 70, 95 - 30]);
    expect(s.roundBets).toEqual([0, 0]);
  });

  it("caps raises at what the opponent can call", () => {
    const s = start();
    const a = s.opener;
    s.stacks = [a === 0 ? 50 : 4, a === 0 ? 4 : 50];
    expect(legalActions(s, a).maxRaise).toBe(4);
    expect(() => applyAction(s, a, { type: "raise", amount: 5 }, seq(1))).toThrow(RuleError);
  });

  it("rejects betting out of turn; a re-raise has to be called or raised", () => {
    let s = start();
    const a = s.opener;
    const b = (1 - a) as Seat;
    expect(() => applyAction(s, b, { type: "check" }, seq(1))).toThrow(RuleError);
    s = applyAction(s, a, { type: "raise", amount: 2 }, seq(1));
    s = applyAction(s, b, { type: "raise", amount: 3 }, seq(1));
    expect(legalActions(s, a)).toMatchObject({ toCall: 3, canCheck: false });
    expect(() => applyAction(s, a, { type: "check" }, seq(1))).toThrow(RuleError);
  });

  it("a fold gives the pot to the other player and returns their uncalled bet", () => {
    let s = start();
    const a = s.opener;
    const b = (1 - a) as Seat;
    s = applyAction(s, a, { type: "raise", amount: 4 }, seq(1));
    s = applyAction(s, b, { type: "fold" }, seq(1));
    // The 4 nobody called goes back; the pot won is the two antes.
    expect(s.result).toMatchObject({ reason: "fold", winner: a, pot: 10 });
    expect(s.stacks[a]).toBe(105);
    expect(s.stacks[b]).toBe(95);
    expect(s.log.at(-1)).toContain("takes 10 coins");
  });

  it("only the uncalled part of a re-raise goes back on a fold", () => {
    let s = start();
    const a = s.opener;
    const b = (1 - a) as Seat;
    s = applyAction(s, a, { type: "raise", amount: 10 }, seq(1));
    s = applyAction(s, b, { type: "raise", amount: 30 }, seq(1));
    s = applyAction(s, a, { type: "fold" }, seq(1));
    // b put in 40, a only 10: 30 goes back to b, who wins the antes (10), a's 10 and their own matching 10.
    expect(s.result).toMatchObject({ reason: "fold", winner: b, pot: 30 });
    expect(s.stacks[b]).toBe(95 - 10 + 30);
    expect(s.stacks[a]).toBe(85);
  });

  it("splits a tie evenly and carries an odd coin into the next hand", () => {
    // Both end with a straight to 6.
    let s = newGame(["Ann", "Bo"], seq(2, 3, 4, 5, 6, 6, 5, 4, 3, 2));
    s = applyAction(s, s.opener, { type: "raise", amount: 3 }, seq(1));
    s = applyAction(s, s.toAct, { type: "call" }, seq(1));
    s = lock(s, ALL, ALL);
    s = checkBoth(s);
    expect(s.result?.winner).toBeNull();
    expect(s.stacks).toEqual([100, 100]);
    expect(s.pot).toBe(0);

    // A pot can only be odd if a coin was left over; force one to test the carry.
    s = nextHand(nextHand(s, 0, seq(1)), 1, seq(2, 3, 4, 5, 6, 6, 5, 4, 3, 2));
    s.pot += 1;
    s = checkBoth(lock(checkBoth(s), ALL, ALL));
    expect(s.stacks).toEqual([100, 100]);
    expect(s.pot).toBe(1);
    s = nextHand(nextHand(s, 0, seq(1)), 1, seq(1));
    expect(s.pot).toBe(1 + 2 * ANTE);
  });

  it("next hand needs both players, alternates the opener, and ends the game when a player can't ante", () => {
    let s = start();
    const firstOpener = s.opener;
    s = applyAction(s, s.toAct, { type: "fold" }, seq(1));
    s = nextHand(s, 0, seq(1));
    expect(s.phase).toBe("handOver");
    s = nextHand(s, 1, seq(1));
    expect(s.phase).toBe("bet");
    expect(s.opener).toBe(1 - firstOpener);
    expect(s.toAct).toBe(1 - firstOpener);

    s = applyAction(s, s.toAct, { type: "fold" }, seq(1));
    s.stacks = [4, 196];
    s = nextHand(s, 0, seq(1));
    s = nextHand(s, 1, seq(1));
    expect(s.phase).toBe("gameOver");
    expect(s.gameWinner).toBe(1);
  });
});

describe("viewFor", () => {
  // Ann 1,2,3,4,6; Bo 6,4,3,2,1.
  const start = () => newGame(["Ann", "Bo"], seq(1, 2, 3, 4, 6, 6, 4, 3, 2, 1));
  const toLock = (s: GameState) => {
    s = applyAction(s, s.toAct, { type: "check" }, seq(1));
    return applyAction(s, s.toAct, { type: "check" }, seq(1));
  };

  it("hides all of the opponent's dice in betting round 1", () => {
    const v = viewFor(start(), 0);
    expect(v.you.dice).toEqual([1, 2, 3, 4, 6]);
    expect(v.opponent.dice).toEqual([null, null, null, null, null]);
  });

  it("keeps the opponent's lock choice secret until both have chosen", () => {
    const s = applyAction(toLock(start()), 1, { type: "lock", keep: [true, true, false, false, false] }, seq(1));
    const v = viewFor(s, 0);
    expect(v.opponent.hasLocked).toBe(true);
    expect(v.opponent.dice).toEqual([null, null, null, null, null]);
    expect(JSON.stringify(v)).not.toContain("kept\":[true");
    expect(viewFor(s, 1).you.kept).toEqual([true, true, false, false, false]);
  });

  it("after the re-roll, shows the opponent's locked dice and hides the re-rolled ones", () => {
    let s = toLock(start());
    s = applyAction(s, 0, { type: "lock", keep: NONE }, seq(1));
    s = applyAction(s, 1, { type: "lock", keep: [true, true, false, false, false] }, seq(5, 5, 5, 5, 5, /* Bo */ 2, 2, 2));
    expect(viewFor(s, 0).opponent.dice).toEqual([6, 4, null, null, null]);
    expect(viewFor(s, 1).opponent.dice).toEqual([null, null, null, null, null]);
    expect(viewFor(s, 0).you.dice).toEqual([5, 5, 5, 5, 5]);
  });

  it("reveals both hands at showdown", () => {
    let s = toLock(start());
    s = applyAction(s, 0, { type: "lock", keep: ALL }, seq(1));
    s = applyAction(s, 1, { type: "lock", keep: NONE }, seq(6, 6, 6, 6, 6));
    s = applyAction(s, s.toAct, { type: "check" }, seq(1));
    s = applyAction(s, s.toAct, { type: "check" }, seq(1));
    const v = viewFor(s, 0);
    expect(v.opponent.dice).toEqual([6, 6, 6, 6, 6]);
    expect(v.result?.hands?.[1].name).toBe("Five of a kind");
  });

  it("keeps re-rolled dice secret after a fold", () => {
    let s = toLock(start());
    s = applyAction(s, 0, { type: "lock", keep: ALL }, seq(1));
    s = applyAction(s, 1, { type: "lock", keep: [true, false, false, false, false] }, seq(5));
    s = applyAction(s, s.toAct, { type: "fold" }, seq(1));
    expect(viewFor(s, 0).opponent.dice).toEqual([6, null, null, null, null]);
    expect(viewFor(s, 0).result?.hands).toBeUndefined();
  });
});
