Sim the Rest - an RLC Hub Addon Manager addon
By r1nnit - for RL Career Hub 0.2.0-beta.35 - manager and player careers - MIT license

Don't want to play a career game to the end? Sim the rest of it.

- While a career game is live in Rocket League, the hub's match screen has a "Sim the rest" button.
- Set the score and the time left as they are in Rocket League (or tick "We are in overtime"), then "Sim it".
- The game's own match model plays out the rest from that score, with both line-ups' real strength, for the
  time left only. A draw at full time goes to overtime, decided the way the game decides its own overtimes.
- The result goes through the game's own result path: the stats are filled in like a simmed game, and the
  series carries on to its next game (or ends) as if the game had been played to the end.
- The hub leaves the game in Rocket League for you. It can't be undone.
- The match screen then shows how it ended, for example "Game 1 simmed: 1-0 with 4:00 left, final 4-2 (+3 / +2)",
  while the series goes on.

Good to know
- The hub can't read the score from Rocket League, so you set it yourself.
- Watched games (spectating) can't be simmed: they record the bots' own scoreboard.
- Needs BakkesMod and the game's career plugin, like playing career games.
- The game normally blocks the hub's buttons during a match; this addon lets only its own "Sim it" through,
  and every other addon is still blocked during a match as before.

Install
Put the "sim-rest" folder in Documents\RLC Hub Addon Manager\addons, restart RLC Hub Addon Manager, then turn
"Sim the Rest" on when you create a career (or add it to a running career from the Setup tab).
Problems are written to addons\_hubplus.log.
