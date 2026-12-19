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
2. **Hidden roll.** Each player secretly chooses how many more dice to wager, from none to all they have left. There's no matching: once both have chosen, each rolls their own number of dice, and only they see the result.
3. **Betting.** A poker-style betting round: check, bet, raise, call or fold, with dice as the stakes. These dice are only wagered, not rolled. Who opens alternates each hand.

At the showdown, each player's best five dice, open and hidden, make a poker hand: five of a kind, four of a kind, full house, straight, three of a kind, two pair, pair, high die. The winner takes the pot. A tie splits it, and an odd die carries over to the next hand. A player who folds gives up the pot and keeps their hidden dice secret. The game ends when someone can't cover the 5-dice opening wager.

