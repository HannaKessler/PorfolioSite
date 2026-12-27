---
title: Dice Poker
description: A two-player online dice game prototype. Roll five dice in secret, bet, lock in the dice you like and re-roll the rest, then bet again before the showdown. Find an opponent with a shared passcode.
pubDate: 2026-12-18
featured: false
listed: false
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

Both players start with 100 coins. Each hand:

1. **Ante and roll.** Both players put 5 coins in the pot and roll 5 dice. Only you see your dice.
2. **Betting round 1.** Check, bet, raise, call or fold. Who opens alternates each hand.
3. **Lock in and re-roll.** Each player secretly picks which dice to lock in, from none to all five. Once both have chosen, locked dice are shown to your opponent and the rest are re-rolled. Re-rolled dice stay hidden.
4. **Betting round 2.** Same as round 1, but the other player opens.

At the showdown, each player's five dice make a poker hand: five of a kind, four of a kind, full house, straight, three of a kind, two pair, pair, high die. The winner takes the pot, and a tie splits it. A player who folds gives up the pot and keeps their hidden dice secret. The game ends when someone can't pay the ante.

No one to play with? Choose **Play vs computer**. The computer only sees what a player in its seat would see.
