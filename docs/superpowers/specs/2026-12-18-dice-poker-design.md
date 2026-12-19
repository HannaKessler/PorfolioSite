# Dice Poker demo — design

## Intent
A playable two-player online prototype of Hanna's dice-poker mechanic, to find out
whether it is fun. It lives on the portfolio site as an on-site demo. It's a test
bench for the mechanic, not a polished product.

## Goals
- Two people on different computers play a full game by typing the same passcode.
- Hidden dice are truly hidden: the opponent's browser never receives them before showdown.
- The rules below are enforced by the server, so neither client can cheat or desync.

## Non-goals
- Accounts, lobbies, ranked play, chat, spectators, more than 2 players, AI opponent.
- Fancy 3D dice (simple 2D dice faces with a short roll animation are enough).

## Anti-goals
- Breaking the existing portfolio deploy (Worker name `hannakesslerportfolio`, GitHub-connected build).
- Hidden dice visible in devtools / network traffic.

## Rules (as agreed, revised 2026-12-19)
Players bet **coins**; dice are only for making hands.
- Each player starts with **100 coins**. Each hand starts with a **5-coin ante** each *(my calls: stack and ante)*.
- **Roll:** each player rolls 5 dice **hidden**. Only the owner sees them.
- **Betting round 1:** check, bet, raise, call or fold. Opened by this hand's opener (alternates each hand).
  No-limit, but a raise can't exceed what the opponent can still call (so there are no side pots) *(my call)*.
- **Lock in and re-roll:** each player secretly picks which dice to lock in (0 to 5). No turns. Once both have chosen,
  locked dice are revealed to the opponent and the rest are re-rolled **hidden**. Re-rolling is free.
- **Betting round 2:** same as round 1, opened by the other player *(my call)*.
- **Showdown:** each player's 5 dice make the hand.
  Ranks, high to low: five of a kind, four of a kind, full house, straight (1-5 or 2-6), three of a kind, two pair, pair, high die.
  Ties within a rank break on the dice values (e.g., pair of 6s beats pair of 5s, then kickers).
  Winner takes the pot; a tie splits it evenly.
- **Fold:** the other player takes the pot; the folder's hidden dice stay hidden.
- **Game over** when a player can't pay the ante at the start of a hand. Then a "Rematch" button resets stacks.

Earlier versions wagered dice instead of coins (30-dice stacks, 5 dice wagered and rolled in the open, then extra dice rolled hidden).
Rooms saved under those rules are dropped when the server loads them.

## Computer opponent (added 2026-12-19, "Stage 1")
A second lobby option, **Play vs computer**, next to the passcode. Hanna chose Stage 1 of the proposed design for now.
- **Where it runs:** on the server, as player 2 of a private table (Worker routes `?bot=1` to a Durable Object named
  `computer\n<random code>`, which no typed passcode can reach). It decides from `viewFor(game, 1)` only, so it can't see hidden dice.
  It waits 0.9–1.8 s before each move and readies for the next hand on its own. The table is deleted when the person leaves or their seat times out.
- **Odds (exact):** dice are independent, so final-hand chances are counted exactly: locked dice + k re-rolled dice is at most 7,776 outcomes.
  Before the re-roll, the opponent is modelled as 5 random dice locked greedily; the opponent's bets weight that model toward stronger hands.
- **Lock choice:** the one of 32 lock options with the best chance of winning against that model.
- **Betting:** bet for value above ~62% (round 1) / 66% (round 2), pot-sized above 85%; sometimes check a good hand in round 1;
  bluff its weakest hands at a rate that rises against players who fold a lot; call when its chance beats the pot odds plus a small margin,
  calling lighter against players caught bluffing; at most two raises per round.
- **Against big bets ("bullying", fixed 2026-12-19):** a bet only counts as a sign of strength in proportion to how rarely this player bets,
  so someone who bets at nearly every chance gets called on pot odds with no safety margin. It also keeps calling with its best
  P/(P+B) share of hands (×0.9) facing a bet B into a pot P ("minimum defence"). Over 16,000 simulated hands against a player who bets 3× the pot
  whenever they'd otherwise check, its fold rate dropped from ~60% to ~37% and its gain from ~5.6 to ~8.5 coins/hand;
  against the previous version of itself it is level (−0.07 coins/hand, within noise).
- **Reading the player:** counts folds to bets, how often they bet when they can, and round-2 bets that turned out weak at showdown. Kept across rematches.
- **Not built (Stage 2, if needed):** difficulty levels, and an offline-trained (CFR) strategy.

## Approaches considered
- **A. Durable Object game room inside the portfolio's existing Cloudflare Worker — chosen.**
  The server rolls dice, enforces rules, and sends each player only their own view. Free tier. Adds a small Worker script
  and a Durable Object binding to `wrangler.jsonc`, while still serving the static site as before.
- B. Browser-to-browser via PeerJS: no server code, but one client rolls the dice (peekable), it depends on a third-party broker, and it fails on some networks.
- C. A separate Worker project: keeps the site config untouched, but means a second deploy and a different origin.

## How it gets built (my calls)
- **Page:** `src/pages/projects/dice-poker.astro`, plus a `src/content/projects/dice-poker.md` card with `demoUrl`, following the existing demo pattern.
  Plain TypeScript client in the page (no React needed).
- **Server:** `src/worker.ts` as the Worker `main`: routes `/api/dice-poker/ws?code=…` to a Durable Object `DicePokerRoom` keyed by
  the passcode (`idFromName`). Everything else goes to static assets via the `ASSETS` binding. Uses WebSocket hibernation, with game state stored in DO storage.
- **Game logic:** a pure module `src/demos/dice-poker/rules.ts` (hand evaluation, betting state machine) shared by server and client,
  with Vitest unit tests (hand ranking, betting legality, payouts, game-over).
- **Matchmaking:** first person with a passcode waits. The second joins. A third gets "room full".
  Reloading or reconnecting with the same passcode reclaims your seat (via a seat token in localStorage). Rooms expire after ~1 h idle.
- **Screen:** top has the opponent's coins and their 5 dice, with any die you can't see shown as "?". Middle shows the pot and status.
  Bottom has your 5 dice (dashed while your opponent can't see them), your coins, and Check/Call · Raise [n] · Fold buttons,
  enabled only on your turn. In the lock phase your dice are buttons: tap to lock in, then "Re-roll N".
  The showdown reveals both hands with their rank names highlighted.
- **Local dev:** `wrangler dev` after `astro build` exercises the Worker + DO, since `astro dev` alone has no WebSocket backend.

## Left to the builder
Visual styling to match the site's existing look; exact animation; wording of status messages.
