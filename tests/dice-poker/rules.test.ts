import { describe, expect, it } from "vitest";
import {
  applyAction,
  compareHands,
  evaluateHand,
  legalActions,
  MAX_HIDDEN_ROLL,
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
  // Player 1 (seat 0) opens 6,6,2,3,4; Player 2 opens 1,1,2,3,5.
  const start = () => newGame(["Ann", "Bo"], seq(6, 6, 2, 3, 4, /* Bo */ 1, 1, 2, 3, 5));
  /** Both choose, then the hidden dice come from `hidden`. */
  const choose = (s: GameState, a: number, b: number, ...hidden: number[]) => {
    s = applyAction(s, 0, { type: "roll", count: a }, seq(1));
    return applyAction(s, 1, { type: "roll", count: b }, seq(...(hidden.length ? hidden : [1])));
  };

  it("wagers the opening five dice and rolls them in the open", () => {
    const s = start();
    expect(s.stacks).toEqual([STARTING_STACK - OPENING_WAGER, STARTING_STACK - OPENING_WAGER]);
    expect(s.pot).toBe(2 * OPENING_WAGER);
    expect(s.open).toEqual([[6, 6, 2, 3, 4], [1, 1, 2, 3, 5]]);
    expect(s.phase).toBe("roll");
    expect(legalActions(s, 0)).toMatchObject({ canChoose: true, maxRoll: MAX_HIDDEN_ROLL });
    expect(legalActions(s, 1)).toMatchObject({ canChoose: true, maxRoll: MAX_HIDDEN_ROLL });
  });

  it("each player picks their own number of hidden dice, with no matching", () => {
    let s = start();
    s = applyAction(s, 1, { type: "roll", count: 1 }, seq(1));
    expect(s.phase).toBe("roll");
    expect(legalActions(s, 1).canChoose).toBe(false);
    s = applyAction(s, 0, { type: "roll", count: 3 }, seq(4, 4, 4, 6));
    expect(s.phase).toBe("bet");
    expect(s.hidden).toEqual([[4, 4, 4], [6]]);
    expect(s.stacks).toEqual([22, 24]);
    expect(s.pot).toBe(14);
    expect(s.toAct).toBe(s.opener);
  });

  it("rejects a second choice, out-of-range counts and betting before choosing", () => {
    let s = start();
    expect(() => applyAction(s, 0, { type: "roll", count: 6 }, seq(1))).toThrow(RuleError);
    expect(() => applyAction(s, 0, { type: "roll", count: -1 }, seq(1))).toThrow(RuleError);
    expect(() => applyAction(s, 0, { type: "check" }, seq(1))).toThrow(RuleError);
    s = applyAction(s, 0, { type: "roll", count: 2 }, seq(1));
    expect(() => applyAction(s, 0, { type: "roll", count: 1 }, seq(1))).toThrow(RuleError);
  });

  it("limits the hidden roll to 5 dice, or fewer if that's all a player has", () => {
    const s = start();
    expect(MAX_HIDDEN_ROLL).toBe(5);
    expect(() => applyAction(s, 0, { type: "roll", count: 5 }, seq(1))).not.toThrow();
    s.stacks[1] = 3;
    expect(legalActions(s, 1).maxRoll).toBe(3);
    expect(() => applyAction(s, 1, { type: "roll", count: 4 }, seq(1))).toThrow(RuleError);
  });

  it("allows rolling no hidden dice", () => {
    const s = choose(start(), 0, 0);
    expect(s.hidden).toEqual([[], []]);
    expect(s.phase).toBe("bet");
  });

  it("betting-round dice are wagered but not rolled", () => {
    let s = choose(start(), 1, 1, 2, 2);
    const a = s.opener;
    const b = (1 - a) as 0 | 1;
    s = applyAction(s, a, { type: "raise", amount: 4 }, seq(6));
    s = applyAction(s, b, { type: "call" }, seq(6));
    expect(s.hidden).toEqual([[2], [2]]);
    expect(s.phase).toBe("handOver");
    expect(s.result).toMatchObject({ reason: "showdown", pot: 20, winner: 0 });
    expect(s.stacks).toEqual([24 - 4 + 20, 20]);
    expect(s.roundBets).toEqual([0, 0]);
  });

  it("check-check goes straight to the showdown", () => {
    let s = choose(start(), 0, 0);
    s = applyAction(s, s.toAct, { type: "check" }, seq(1));
    s = applyAction(s, s.toAct, { type: "check" }, seq(1));
    expect(s.result?.reason).toBe("showdown");
    // Ann's pair of 6s beats Bo's pair of 1s.
    expect(s.result?.winner).toBe(0);
    expect(s.stacks).toEqual([35, 25]);
  });

  it("caps raises at what both players can cover", () => {
    const s = choose(start(), 0, 0);
    const a = s.opener;
    s.stacks = [25, 4];
    expect(legalActions(s, a).maxRaise).toBe(4);
    expect(() => applyAction(s, a, { type: "raise", amount: 5 }, seq(1))).toThrow(RuleError);
  });

  it("rejects betting out of turn and re-raises need matching first", () => {
    let s = choose(start(), 0, 0);
    const a = s.opener;
    const b = (1 - a) as 0 | 1;
    expect(() => applyAction(s, b, { type: "check" }, seq(1))).toThrow(RuleError);
    s = applyAction(s, a, { type: "raise", amount: 2 }, seq(1));
    s = applyAction(s, b, { type: "raise", amount: 3 }, seq(1));
    expect(legalActions(s, a)).toMatchObject({ toCall: 3, canCheck: false });
  });

  it("fold gives the pot to the other player", () => {
    let s = choose(start(), 2, 0);
    const a = s.opener;
    const b = (1 - a) as 0 | 1;
    s = applyAction(s, a, { type: "raise", amount: 2 }, seq(1));
    s = applyAction(s, b, { type: "fold" }, seq(1));
    expect(s.result).toMatchObject({ reason: "fold", winner: a, pot: 14 });
    expect(s.stacks[a]).toBe(25 - 2 - 2 + 14);
  });

  it("splits a tie evenly and carries an odd die into the next hand", () => {
    // Ann: 1,2,3,4,6 + hidden 5 = straight to 6; Bo: 2,3,4,5,6 = straight to 6.
    let s = newGame(["Ann", "Bo"], seq(1, 2, 3, 4, 6, 2, 3, 4, 5, 6));
    s = applyAction(s, 0, { type: "roll", count: 1 }, seq(1));
    s = applyAction(s, 1, { type: "roll", count: 0 }, seq(5));
    s = applyAction(s, s.toAct, { type: "check" }, seq(1));
    s = applyAction(s, s.toAct, { type: "check" }, seq(1));
    expect(s.result?.winner).toBeNull();
    expect(s.stacks).toEqual([29, 30]);
    expect(s.pot).toBe(1);
    s = nextHand(s, 0, seq(1));
    s = nextHand(s, 1, seq(1));
    expect(s.pot).toBe(11);
  });

  it("next hand needs both players, alternates the opener, and ends the game below five dice", () => {
    let s = choose(start(), 0, 0);
    const firstOpener = s.opener;
    s = applyAction(s, s.toAct, { type: "fold" }, seq(1));
    s = nextHand(s, 0, seq(1));
    expect(s.phase).toBe("handOver");
    s = nextHand(s, 1, seq(1));
    expect(s.phase).toBe("roll");
    expect(s.opener).toBe(1 - firstOpener);

    s = choose(s, 0, 0);
    s = applyAction(s, s.toAct, { type: "fold" }, seq(1));
    s.stacks = [4, 56];
    s = nextHand(s, 0, seq(1));
    s = nextHand(s, 1, seq(1));
    expect(s.phase).toBe("gameOver");
    expect(s.gameWinner).toBe(1);
  });
});

describe("viewFor", () => {
  const start = () => newGame(["Ann", "Bo"], seq(1, 2, 3, 4, 6, 6, 4, 3, 2, 1));

  it("keeps the opponent's choice secret until both have chosen", () => {
    const s = applyAction(start(), 1, { type: "roll", count: 4 }, seq(1));
    const v = viewFor(s, 0);
    expect(v.opponent.hasChosen).toBe(true);
    expect(v.opponent.stack).toBe(25);
    expect(v.pot).toBe(10);
    expect(v.opponent).not.toHaveProperty("chosen");
    expect(viewFor(s, 1).you.chosen).toBe(4);
  });

  it("hides the opponent's hidden dice before showdown", () => {
    let s = start();
    s = applyAction(s, 0, { type: "roll", count: 2 }, seq(1));
    s = applyAction(s, 1, { type: "roll", count: 2 }, seq(5, 5, 6, 6));
    const v = viewFor(s, 0);
    expect(v.you.hidden).toEqual([5, 5]);
    expect(v.opponent.hidden).toBeNull();
    expect(v.opponent.hiddenCount).toBe(2);
    expect(JSON.stringify(v)).not.toContain("[6,6]");
  });

  it("reveals both hands at showdown", () => {
    let s = start();
    s = applyAction(s, 0, { type: "roll", count: 2 }, seq(1));
    s = applyAction(s, 1, { type: "roll", count: 2 }, seq(5, 5, 6, 6));
    s = applyAction(s, s.toAct, { type: "check" }, seq(1));
    s = applyAction(s, s.toAct, { type: "check" }, seq(1));
    const v = viewFor(s, 0);
    expect(v.opponent.hidden).toEqual([6, 6]);
    expect(v.result?.hands?.[1].name).toBeDefined();
  });

  it("keeps hidden dice secret after a fold", () => {
    let s = start();
    s = applyAction(s, 0, { type: "roll", count: 2 }, seq(1));
    s = applyAction(s, 1, { type: "roll", count: 2 }, seq(5, 5, 6, 6));
    s = applyAction(s, s.toAct, { type: "fold" }, seq(1));
    expect(viewFor(s, 0).opponent.hidden).toBeNull();
    expect(viewFor(s, 0).result?.hands).toBeUndefined();
  });
});
