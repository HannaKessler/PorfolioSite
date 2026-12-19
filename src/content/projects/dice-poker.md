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
3. **Second hidden roll.** Another betting round, opened by the other player. When it ends, each player rolls the dice they bet in secret too.

At the showdown, each player's best five dice, open and hidden, make a poker hand: five of a kind, four of a kind, full house, straight, three of a kind, two pair, pair, high die. The winner takes the pot, and a tie splits it. A player who folds gives up the pot and keeps their hidden dice secret. The game ends when someone can't cover the 5-dice opening wager.

