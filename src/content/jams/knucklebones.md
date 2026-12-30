---
title: "Knucklebones"
image: /images/jams/knucklebones.jpg
screenshot: /images/jams/screenshots/knucklebones.jpg
url: https://hannakessler.itch.io/knucklebones
tags: [3 People, 48 hours, Unity]
linkText: Play it here!
date: 2026-12-21
---

A dice game featuring a fully realized NPC opponent.

The theme of this jam was "Bare Bones", and with a 48-hour timeline, I knew the scope had to be small. We wanted to create a dice game to play on the pun of "rolling the bones", and knew we wanted to be playing against a skeleton opponent. I researched dice games to play with 2 players, and didn't find any that I liked, so I came up with my own version of a dice poker game. I wanted to play on the aspect of Texas Hold ’Em of having partial information about your opponent's hand, with more information being revealed each betting round. I prototyped the dice game on my site, and played against my teammates and others to work out kinks in the rules. When happy with the game, I developed an AI opponent to play against. It uses lookup tables to determine the ideal betting strategy based on the information available to it, with some random variation and taking into account some of the human player's behaviors.

I implemented the finished game and enemy NPC into Unity. I staged and lit the cave scene, optimizing for a web build. I wrote scripts to drive IK targets for the skeleton's animations, and created the floor texture.
