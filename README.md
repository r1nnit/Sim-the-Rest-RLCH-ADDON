# Sim the Rest — an RLC Hub Addon Manager addon

By **r1nnit** · for RL Career Hub 0.2.0-beta.35 · manager and player careers · MIT license

Don't want to play a career game to the end? **Sim the rest of it** from the hub.

## How it works

1. While a career game is live in Rocket League, the hub's match screen has a **Sim the rest** button.
2. It reads the score and the clock from the match itself and shows them. Nothing can be typed in.
3. **Sim it** reads them again, then the game's own match model plays out only the time left, from that score, with both line-ups' real strength.
   A draw at full time goes to overtime, decided the way the game decides its own overtimes.
4. The hub leaves the game in Rocket League and records the result through the game's own result path: the series
   carries on to its next game (or ends) as if the game had been played to the end.
5. The match screen shows how it ended, for example *Game 1 simmed: 1-0 with 4:00 left, final 4-2 (+3 / +2)*.

## Good to know

- The score is read through RLBot: `readlive.py` runs with the game's own Python, watches the match like RLBot's own
  match manager, reads one game update and disconnects. It sends nothing to the match.
- If the game can't be read, nothing is simmed: try again.
- Watched games (spectating) can't be simmed.
- It can't be undone.
- Everyone keeps the stats they really got before the sim (goals, assists, saves, shots); each simmed goal goes to
  someone on the side that scored it, usually with an assist from a teammate.
- The game blocks the hub's buttons during a match; this addon lets only its own **Sim it** through (and shares that
  gate with My Car Presets 2.8.0+ for its *Car preset* list). Every other addon is still blocked during a match.

## Needs

- [RLC Hub Addon Manager](https://github.com/Dizuyte/RLC-Hub-Addon-Manager), BakkesMod and the game's career plugin (as for playing career games).

## Install

1. Download this repository (green **Code** button > **Download ZIP**) or the latest release.
2. Put the `sim-rest` folder in `Documents\RLC Hub Addon Manager\addons`.
3. Restart RLC Hub Addon Manager, then turn **Sim the Rest** on when you create a career (or add it from the Setup tab).

## License

MIT — see [LICENSE](LICENSE). Not affiliated with RL Career Hub, Psyonix or Epic Games.
