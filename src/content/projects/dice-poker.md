---
title: Dice Poker
description: A two-player online dice game prototype. Roll five dice in the open, bet dice you'll roll in secret, then bet again before the showdown. Find an opponent with a shared passcode.
pubDate: 2026-12-18
featured: false
listed: true
status: Prototype
tags:
  - TypeScript
  - Game Design
  - Multiplayer
  - WebSockets
  - Cloudflare Durable Objects
githubUrl: https://github.com/HannaKessler/PorfolioSite
demoUrl: /projects/dice-poker
---

## How to Play

Both players start with 30 dice. Each hand has three rounds:

1. **Open roll.** Both players wager 5 dice and roll them where everyone can see.
2. **Hidden roll.** A betting round: check, bet, raise, call or fold, with dice as the stakes. When the betting ends, each player rolls the dice they bet, and only they see the result.
3. **Final bets.** A second betting round, opened by the other player. These dice raise the stakes but aren't rolled.

At the showdown, each player's best five dice make a poker hand: five of a kind, four of a kind, full house, straight, three of a kind, two pair, pair, high die. The winner takes the pot, and a tie splits it. A player who folds gives up the pot and keeps their hidden dice secret. The game ends when someone can't cover the 5-dice opening wager.

## Why I Built It

This is a quick test bench for a dice mechanic I wanted to try. Mixing open dice with secret dice you pay for turns a luck game into a bluffing game, and I wanted to feel it with real people before going further.

## Architecture

- **Rules:** one pure TypeScript module for hand ranking, the betting state machine and what each player is allowed to see, covered by unit tests.
- **Server:** each passcode maps to a Cloudflare Durable Object. It rolls every die, enforces the rules and sends each player only their own view over a WebSocket, so the opponent's hidden dice never reach your browser before the showdown.
- **Page:** a static Astro page with a small script that renders the view and sends actions. Reloading the page rejoins the same seat.
