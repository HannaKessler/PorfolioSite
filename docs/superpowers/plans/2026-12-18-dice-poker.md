# Dice Poker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two-player online dice-poker demo at `/projects/dice-poker`, matched by passcode.

**Architecture:** Pure rules module (`src/demos/dice-poker/rules.ts`) holds all game logic and per-seat views. A Durable Object room per passcode runs it server-side over WebSockets, behind a Worker entry that otherwise serves the static Astro build. The Astro page is a thin client that renders the seat's view and sends actions.

**Tech Stack:** Astro 7, TypeScript, Cloudflare Workers + SQLite-backed Durable Objects (WebSocket hibernation), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-dice-poker-design.md`

## Global Constraints
- Worker name stays `hannakesslerportfolio`; static assets keep serving from `./dist` with `404-page` handling.
- Starting stack 30 dice; opening wager 5 dice; game over when a stack < 5 at hand start.
- Opponent's hidden dice never leave the server before showdown; folded hands never reveal them.

## Review Focus
- A raise larger than the opponent can cover → rejected (max raise = min(own stack − toCall, opp stack)).
- Both players check in round 2 → zero hidden dice; the hand still proceeds to round 3 and showdown.
- A stack at 0 after the wager → only check/call/fold are possible, and the game still finishes.
- Page reload mid-hand → same seat and hidden dice come back (seat token).
- A third visitor with the same passcode → "room full", no effect on the game.

---

### Task 1: Rules module
**Files:** Create `src/demos/dice-poker/rules.ts`, `tests/dice-poker/rules.test.ts`; Modify `vitest.config.ts` (add `tests/dice-poker/**/*.test.ts`).

**Produces:**
- `evaluateHand(dice: number[]): HandValue` with `{ rank: 0..7, name: string, tiebreak: number[], dice: number[] }`, ranks high→low: five of a kind, four of a kind, full house, straight, three of a kind, two pair, pair, high die.
- `compareHands(a, b): number` (>0 means a wins).
- `newGame(names: [string,string], roll: () => number): GameState`, `applyAction(s, seat, action, roll): GameState` (throws `RuleError`), `nextHand(s, seat, roll)`, `viewFor(s, seat): SeatView`, `legalActions(s, seat)`.
- `Action = {type:"check"} | {type:"call"} | {type:"raise", amount:number} | {type:"fold"}`.

- [ ] Tests: hand ranks incl. best-5-of-many (e.g. `[6,6,6,6,2,2,6]` → five of a kind), straights `1-5` / `2-6`, tiebreaks; wager of 5 at start; raise cap; check-check → 0 hidden dice; round 3 opener is the other player; fold gives pot; tie split; game over below 5; `viewFor` hides opponent hidden dice until showdown and after fold.
- [ ] Run `npx vitest run tests/dice-poker` → fail; implement; → pass. Commit.

### Task 2: Worker + room
**Files:** Create `src/worker.ts`, `src/demos/dice-poker/room.ts`; Modify `wrangler.jsonc` (`main`, `assets.binding: "ASSETS"`, `run_worker_first: ["/api/*"]`, DO binding `DICE_POKER`, migration `new_sqlite_classes: ["DicePokerRoom"]`), `package.json` (wrangler devDependency).

- Route `GET /api/dice-poker/ws?code=` (1–32 chars, trimmed, case-insensitive) to `idFromName(code)`.
- Protocol: client `{t:"join",name,token?}`, `{t:"act",action}`, `{t:"next"}`, `{t:"rematch"}`; server `{t:"joined",seat,token}`, `{t:"state",view}`, `{t:"error",message}`, `{t:"full"}`.
- Room state in `ctx.storage`; alarm clears the room after 1 h idle.
- [ ] Verify: `npm run build && npx wrangler dev`, connect two clients. Commit.

### Task 3: Page
**Files:** Create `src/components/DicePoker.astro`, `src/styles/dice-poker.css`, `src/content/projects/dice-poker.md`; Modify `src/pages/projects/[id].astro` (wide demo).
- [ ] Verify by playing a full game in two browser tabs against `wrangler dev`. Commit.
