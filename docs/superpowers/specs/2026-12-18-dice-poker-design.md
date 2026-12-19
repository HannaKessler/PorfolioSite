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

## Rules (as agreed)
- Each player starts with **30 dice** *(my call: starting stack)*.
- **Round 1:** each player wagers 5 dice from their stack into the pot and rolls them in the open. No separate buy-in.
- **Round 2 — betting:** players alternate: **check** (if nothing to match), **raise** by N dice, **call**, or **fold**.
  A raise can't exceed what either player can still cover. Ends when a bet is called or both check.
  Then each player rolls the dice they wagered this round **hidden** (both roll the same count, since bets were matched).
- **Round 3 — betting:** same actions, but the *other* player acts first. Dice wagered here are also rolled hidden when the round ends (changed after launch; originally not rolled).
- **Showdown:** each player's best 5-dice hand from all their rolled dice (open 5 + hidden).
  Ranks, high to low: five of a kind, four of a kind, full house, straight (1-5 or 2-6), three of a kind, two pair, pair, high die.
  Ties within a rank break on the dice values (e.g., pair of 6s beats pair of 5s, then kickers).
  Winner takes the pot; exact tie splits it evenly (always possible, since contributions are matched).
- **Fold:** the other player takes the pot; the folder's hidden dice stay hidden.
- Who opens round 2 alternates each hand *(my call)*.
- **Game over** when a player has fewer than 5 dice at the start of a hand. Then a "Rematch" button resets stacks.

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
- **Screen:** top has the opponent's stack, open dice, and hidden dice as "?". Middle shows the pot and a log line ("Sam raised 3").
  Bottom has your open + hidden dice (hidden ones marked), your stack, and Check/Call · Raise [n] · Fold buttons, enabled only on your turn.
  The showdown reveals both hands with their rank names highlighted.
- **Local dev:** `wrangler dev` after `astro build` exercises the Worker + DO, since `astro dev` alone has no WebSocket backend.

## Left to the builder
Visual styling to match the site's existing look; exact animation; wording of status messages.
