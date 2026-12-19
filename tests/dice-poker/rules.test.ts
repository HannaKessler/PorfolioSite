import { describe, expect, it } from "vitest";
import {
  applyAction,
  compareHands,
  evaluateHand,
  legalActions,
  newGame,
  nextHand,
  OPENING_WAGER,
  RuleError,
  STARTING_STACK,
  viewFor,
  type GameState,
} from "../../src/demos/dice-poker/rules";

/** A roller that returns the given faces in order, then repeats the last one. */
function seq(...faces: number[]) {
  let i = 0;
  return () => faces[Math.min(i++, faces.length - 1)];
}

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
  const start = () => newGame(["Ann", "Bo"], seq(6, 6, 2, 3, 4, /* Bo */ 1, 1, 2, 3, 5));

  it("wagers the opening five dice and rolls them in the open", () => {
    const s = start();
    expect(s.stacks).toEqual([STARTING_STACK - OPENING_WAGER, STARTING_STACK - OPENING_WAGER]);
    expect(s.pot).toBe(2 * OPENING_WAGER);
    expect(s.open).toEqual([[6, 6, 2, 3, 4], [1, 1, 2, 3, 5]]);
    expect(s.phase).toBe("bet1");
    expect(s.toAct).toBe(s.opener);
  });

  it("caps raises at what both players can cover", () => {
    const s = start();
    s.stacks = [25, 4];
    const opener = s.opener;
    const other = (1 - opener) as 0 | 1;
    s.stacks[opener] = 25;
    s.stacks[other] = 4;
    expect(legalActions(s, opener).maxRaise).toBe(4);
    expect(() => applyAction(s, opener, { type: "raise", amount: 5 }, seq(1))).toThrow(RuleError);
  });

  it("rejects acting out of turn", () => {
    const s = start();
    expect(() => applyAction(s, (1 - s.opener) as 0 | 1, { type: "check" }, seq(1))).toThrow(RuleError);
  });

  it("rolls the called dice hidden, then the other player opens round 3", () => {
    let s = start();
    const a = s.opener;
    const b = (1 - a) as 0 | 1;
    s = applyAction(s, a, { type: "raise", amount: 3 }, seq(1));
    s = applyAction(s, b, { type: "call" }, seq(6, 6, 6, 1, 1, 1));
    expect(s.hidden[a]).toHaveLength(3);
    expect(s.hidden[b]).toHaveLength(3);
    expect(s.pot).toBe(16);
    expect(s.phase).toBe("bet2");
    expect(s.toAct).toBe(b);
  });

  it("check-check in round 2 rolls no hidden dice and still reaches showdown", () => {
    let s = start();
    const a = s.opener;
    const b = (1 - a) as 0 | 1;
    s = applyAction(s, a, { type: "check" }, seq(1));
    s = applyAction(s, b, { type: "check" }, seq(1));
    expect(s.hidden).toEqual([[], []]);
    expect(s.phase).toBe("bet2");
    s = applyAction(s, b, { type: "check" }, seq(1));
    s = applyAction(s, a, { type: "check" }, seq(1));
    expect(s.phase).toBe("handOver");
    expect(s.result?.reason).toBe("showdown");
    // Ann: pair of 6s beats Bo: pair of 1s
    expect(s.result?.winner).toBe(0);
    expect(s.stacks).toEqual([35, 25]);
  });

  it("round 3 bets are rolled hidden too, before the showdown", () => {
    let s = start();
    const a = s.opener;
    const b = (1 - a) as 0 | 1;
    s = applyAction(s, a, { type: "check" }, seq(1));
    s = applyAction(s, b, { type: "check" }, seq(1));
    s = applyAction(s, b, { type: "raise", amount: 4 }, seq(1));
    // Seat 0 rolls first, then seat 1.
    s = applyAction(s, a, { type: "call" }, seq(2, 2, 2, 2, 4, 4, 4, 4));
    expect(s.hidden).toEqual([[2, 2, 2, 2], [4, 4, 4, 4]]);
    expect(s.result?.pot).toBe(18);
    expect(s.roundBets).toEqual([0, 0]);
    // Ann: 6,6,2,3,4 + 2,2,2,2 → five 2s beats Bo's four 4s.
    expect(s.result?.hands?.[0].name).toBe("Five of a kind");
    expect(s.result?.winner).toBe(0);
  });

  it("adds round 3 dice to the round 2 hidden dice", () => {
    let s = start();
    const a = s.opener;
    const b = (1 - a) as 0 | 1;
    s = applyAction(s, a, { type: "raise", amount: 2 }, seq(1));
    s = applyAction(s, b, { type: "call" }, seq(1));
    s = applyAction(s, b, { type: "raise", amount: 1 }, seq(1));
    s = applyAction(s, a, { type: "call" }, seq(5));
    expect(s.hidden[0]).toHaveLength(3);
    expect(s.hidden[1]).toHaveLength(3);
  });

  it("a fold in round 3 rolls nothing more", () => {
    let s = start();
    const a = s.opener;
    const b = (1 - a) as 0 | 1;
    s = applyAction(s, a, { type: "check" }, seq(1));
    s = applyAction(s, b, { type: "check" }, seq(1));
    s = applyAction(s, b, { type: "raise", amount: 4 }, seq(1));
    s = applyAction(s, a, { type: "fold" }, seq(1));
    expect(s.hidden).toEqual([[], []]);
  });

  it("re-raises require matching first", () => {
    let s = start();
    const a = s.opener;
    const b = (1 - a) as 0 | 1;
    s = applyAction(s, a, { type: "raise", amount: 2 }, seq(1));
    s = applyAction(s, b, { type: "raise", amount: 3 }, seq(1));
    expect(s.stacks[b]).toBe(25 - 5);
    expect(legalActions(s, a).toCall).toBe(3);
    expect(legalActions(s, a).canCheck).toBe(false);
    s = applyAction(s, a, { type: "call" }, seq(2));
    expect(s.hidden[a]).toHaveLength(5);
  });

  it("fold gives the pot to the other player", () => {
    let s = start();
    const a = s.opener;
    const b = (1 - a) as 0 | 1;
    s = applyAction(s, a, { type: "raise", amount: 2 }, seq(1));
    s = applyAction(s, b, { type: "fold" }, seq(1));
    expect(s.phase).toBe("handOver");
    expect(s.result).toMatchObject({ reason: "fold", winner: a, pot: 12 });
    expect(s.stacks[a]).toBe(25 - 2 + 12);
    expect(s.stacks[b]).toBe(25);
    expect(s.roundBets).toEqual([0, 0]);
  });

  it("splits a tied pot evenly", () => {
    let s = newGame(["Ann", "Bo"], seq(1, 2, 3, 4, 6, 6, 4, 3, 2, 1));
    const a = s.opener;
    const b = (1 - a) as 0 | 1;
    s = applyAction(s, a, { type: "check" }, seq(1));
    s = applyAction(s, b, { type: "check" }, seq(1));
    s = applyAction(s, b, { type: "check" }, seq(1));
    s = applyAction(s, a, { type: "check" }, seq(1));
    expect(s.result?.winner).toBeNull();
    expect(s.stacks).toEqual([30, 30]);
  });

  it("allows only check, call or fold when a stack is empty", () => {
    const s = start();
    s.stacks = [0, 0];
    const acts = legalActions(s, s.opener);
    expect(acts.maxRaise).toBe(0);
    expect(acts.canCheck).toBe(true);
  });

  it("next hand needs both players, alternates the opener, and ends the game below five dice", () => {
    let s = start();
    const firstOpener = s.opener;
    s = applyAction(s, s.opener, { type: "fold" }, seq(1));
    s = nextHand(s, 0, seq(1));
    expect(s.phase).toBe("handOver");
    s = nextHand(s, 1, seq(1));
    expect(s.phase).toBe("bet1");
    expect(s.opener).toBe(1 - firstOpener);

    s = applyAction(s, s.opener, { type: "fold" }, seq(1));
    s.stacks = [4, 56];
    s = nextHand(s, 0, seq(1));
    s = nextHand(s, 1, seq(1));
    expect(s.phase).toBe("gameOver");
    expect(s.gameWinner).toBe(1);
  });
});

describe("viewFor", () => {
  function toRound3(): GameState {
    let s = newGame(["Ann", "Bo"], seq(1, 2, 3, 4, 6, 6, 4, 3, 2, 1));
    const a = s.opener;
    const b = (1 - a) as 0 | 1;
    s = applyAction(s, a, { type: "raise", amount: 2 }, seq(1));
    s = applyAction(s, b, { type: "call" }, seq(5, 5, 6, 6));
    return s;
  }

  it("hides the opponent's hidden dice before showdown", () => {
    const s = toRound3();
    const v = viewFor(s, 0);
    expect(v.you.hidden).toHaveLength(2);
    expect(v.opponent.hidden).toBeNull();
    expect(v.opponent.hiddenCount).toBe(2);
    expect(JSON.stringify(v)).not.toContain(JSON.stringify(s.hidden[1]));
  });

  it("reveals both hands at showdown", () => {
    let s = toRound3();
    s = applyAction(s, s.toAct, { type: "check" }, seq(1));
    s = applyAction(s, s.toAct, { type: "check" }, seq(1));
    const v = viewFor(s, 0);
    expect(v.opponent.hidden).toEqual(s.hidden[1]);
    expect(v.result?.hands?.[1].name).toBeDefined();
  });

  it("keeps hidden dice secret after a fold", () => {
    let s = toRound3();
    s = applyAction(s, s.toAct, { type: "fold" }, seq(1));
    expect(viewFor(s, 0).opponent.hidden).toBeNull();
    expect(viewFor(s, 0).result?.hands).toBeUndefined();
  });
});
