Sim the Rest - an RLC Hub Addon Manager addon
By r1nnit - for RL Career Hub 0.2.0-beta.35 - manager and player careers - MIT license

Don't want to play a career game to the end? Sim the rest of it.

- While a career game is live in Rocket League, the hub's match screen has a "Sim the rest" button.
- It reads the score and the clock from the match itself and shows them. Nothing can be typed in.
- "Sim it" reads them again (the game keeps going meanwhile), then the game's own match model plays out only the
  time left, with both line-ups' real strength. A draw at full time goes to overtime, decided the way the game
  decides its own overtimes. In overtime, the next goal is simmed.
- The result goes through the game's own result path, and the series carries on to its next game (or ends) as if
  the game had been played to the end.
- Everyone keeps the stats they really got before the sim (goals, assists, saves, shots, read from the match's
  scoreboard). As far as the game is concerned everyone played the rest, so each simmed goal goes to someone on
  the side that scored it (you included), usually with an assist from a teammate.
- The hub leaves the game in Rocket League for you. It can't be undone.
- The match screen then shows how it ended, for example "Game 1 simmed: 1-0 with 4:00 left, final 4-2 (+3 / +2)",
  while the series goes on.

How the score is read
- Career games run through RLBot. readlive.py (in this folder) is run with the game's own Python and connects to
  the game's RLBot server the way RLBot's own match manager does: it only watches, reads one game update (each
  team's goals, the clock, overtime, which car is yours and everyone's scoreboard) and disconnects. It sends nothing to the match.

Good to know
- If the game can't be read (Rocket League not running, between goals at full time...), nothing is simmed: try again.
- Watched games (spectating) can't be simmed: they record the bots' own scoreboard.
- Needs BakkesMod and the game's career plugin, like playing career games.
- The game normally blocks the hub's buttons during a match; this addon lets only its own calls through, and every
  other addon is still blocked during a match as before (except the calls an addon asks for the same way, like My
  Car Presets 2.8.0's "Car preset" list on the match screen: both share one gate).

Install
Put the "sim-rest" folder in Documents\RLC Hub Addon Manager\addons, restart RLC Hub Addon Manager, then turn
"Sim the Rest" on when you create a career (or add it to a running career from the Setup tab).
Problems are written to addons\_hubplus.log.

Changes in 1.1.5
- Your own goals, assists, saves and shots are now also handed to the game on their own, so they are kept even
  when the full scoreboard can't be placed (before, the game then gave every stat to your teammates).
- The addon log notes the scoreboard it handed over (your line included), to help with any report.
