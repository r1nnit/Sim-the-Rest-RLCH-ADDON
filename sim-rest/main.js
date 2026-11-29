// Sim the Rest - main process part. While you play a career game in Rocket League, the hub can finish it for
// you: you give the score and the time left, the game's own match model plays out the rest, and the result goes
// through the game's own result path - so a series carries on to its next game, or ends, exactly as if the game
// had been played to the end. All data lives in the save (hub.data); nothing of the game's files is changed.
"use strict";

const GAME_SECONDS = 300;

function countOf(v, max) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0;
}

// The rest of the game, played by the game's own model: each side's goals for a full game (the same rates the
// game uses to simulate a whole game), scaled to the time left; a draw at the end goes to overtime, won the way
// the game decides its own overtimes.
function playRest(L, engine, state, fixture, input, rand) {
  const us = countOf(input.us, 30), them = countOf(input.them, 30);
  const overtimeNow = !!input.overtime;
  const left = overtimeNow ? 0 : countOf(input.secondsLeft, GAME_SECONDS);
  if (overtimeNow && us !== them) throw new Error("In overtime the score is level: check the score.");

  const side = engine.userSideId(state, fixture);
  if (side == null) throw new Error("This is not your match.");
  const userIsHome = fixture.homeId === side;
  const oppTeam = engine.teamById(state, userIsHome ? fixture.awayId : fixture.homeId);
  const ours = engine.sideLineup(state, fixture);
  if (!ours.includes(state.userPlayerId) && !fixture.spectating) ours[0] = state.userPlayerId;
  const theirs = engine.lineupFor(state, oppTeam, fixture);
  const home = userIsHome ? ours : theirs, away = userIsHome ? theirs : ours;
  const rates = L.simModel.rates(L.simCars(state, home, fixture), L.simCars(state, away, fixture));
  const ourRate = userIsHome ? rates.home : rates.away;
  const theirRate = userIsHome ? rates.away : rates.home;
  const ourOtChance = userIsHome ? rates.share : 1 - rates.share;

  const part = left / GAME_SECONDS;
  let teamGoals = us + (part > 0 ? L.poisson(ourRate * part, rand) : 0);
  let oppGoals = them + (part > 0 ? L.poisson(theirRate * part, rand) : 0);
  let overtime = overtimeNow;
  if (teamGoals === oppGoals) {
    overtime = true;
    if (rand() < ourOtChance) teamGoals++; else oppGoals++;
  }
  return { teamGoals, oppGoals, overtime, from: { us, them, secondsLeft: left, overtime: overtimeNow } };
}

module.exports = function (hub) {
  const engine = hub.engine;
  const game = (name) => { try { return hub.get("main", name); } catch (e) { return undefined; } };
  const league = (name) => { try { return hub.get("league", name); } catch (e) { return undefined; } };

  // The result handed to the game's own result path, once (see "finish").
  let handOver = null;
  try {
    hub.replace("main", "readMatchResult", (prev) => function () {
      if (handOver) return handOver;
      return prev.apply(this, arguments);
    });
  } catch (e) {
    hub.log("could not hook the result reader: " + (e && e.message));
  }

  // The game refuses every hub call while a match is being played. "Finish" has to run then, so addon calls are
  // let through that check, and the same check is made again here for every other addon's calls: they are
  // refused during a match exactly as before.
  try {
    const safe = game("MATCH_SAFE");
    const hp = global.__hubPlus;
    if (safe && typeof safe.has === "function" && hp && typeof hp.runAction === "function" && !hp.__simRestGate) {
      const realHas = safe.has;
      safe.has = function (channel) {
        return channel === "hubplus-call" || realHas.call(this, channel);
      };
      const run = hp.runAction;
      hp.runAction = function (id, action) {
        const state = game("state");
        if (state && state.pendingMatch != null && !(id === "sim-rest" && action === "finish")) {
          const locked = game("MATCH_LOCKED"), snap = game("snapshot");
          return Object.assign({ ok: false, error: typeof locked === "function" ? locked() : "A match is in progress.", locked: true },
            typeof snap === "function" ? snap() : {});
        }
        return run.apply(this, arguments);
      };
      hp.__simRestGate = true;
    } else if (!hp || !safe) {
      hub.log("the match lock was not found: Sim the rest can't be asked for during a match");
    }
  } catch (e) {
    hub.log("match lock: " + (e && e.message));
  }

  let busy = false;
  hub.action("finish", async (payload, state) => {
    if (busy) throw new Error("Already finishing this game.");
    if (!state || state.pendingMatch == null) throw new Error("No game is being played.");
    if (!state.liveGame) throw new Error("The game has not started in Rocket League yet.");
    const fixture = engine.fixtureById(state, state.pendingMatch);
    if (!fixture || fixture.played) throw new Error("No game is being played.");
    if (fixture.spectating) throw new Error("A watched game can't be simmed: it records the bots' own scoreboard.");

    const L = { simModel: league("simModel"), simCars: league("simCars"), poisson: league("poisson") };
    if (!L.simModel || typeof L.simModel.rates !== "function" || typeof L.simCars !== "function" || typeof L.poisson !== "function") {
      throw new Error("The game's match model was not found.");
    }
    const send = game("rconSend"), apply = game("tryApplyResultFile");
    if (typeof send !== "function" || typeof apply !== "function") throw new Error("This version of the game is not supported.");
    const rand = game("rand") || Math.random;

    const result = playRest(L, engine, state, fixture, payload || {}, typeof rand === "function" ? rand : Math.random);

    busy = true;
    try {
      // Stop the plugin's result capture first, so leaving the game early is not taken as you quitting it,
      // then leave the game: the next game of the series loads from the menu, like a game that has ended.
      try {
        await send(["rcon_refresh_allowed", "rlcareer_disarm"], 2500);
      } catch (e) {
        throw new Error("Rocket League's career plugin did not answer, so the game was left as it is. Try again in a moment.");
      }
      try { await send(["rcon_refresh_allowed", "unreal_command \"disconnect\""], 2500); } catch (e) { /* the next game loads over it */ }

      const after = Math.max(state.matchResultAfter || 0, state.lastResultSeq || 0);
      handOver = {
        seq: Math.max(Math.floor(Date.now() / 1000), after + 1),
        matchId: String(state.pendingMatch),
        teamGoals: result.teamGoals,
        oppGoals: result.oppGoals,
        overtime: result.overtime,
        simulated: true
      };
      let done = false;
      try { done = apply() === true; } finally { handOver = null; }
      if (!done) throw new Error("The game did not take the result.");

      const d = hub.data(state);
      d.count = (d.count || 0) + 1;
      d.last = { fixtureId: fixture.id, from: result.from, final: [result.teamGoals, result.oppGoals], ot: result.overtime };
      hub.log("simmed the rest: " + result.from.us + "-" + result.from.them + " with " + result.from.secondsLeft +
        "s left -> " + result.teamGoals + "-" + result.oppGoals + (result.overtime ? " (OT)" : ""));
      return { done: true, teamGoals: result.teamGoals, oppGoals: result.oppGoals, overtime: result.overtime };
    } finally {
      busy = false;
    }
  });

  hub.log("ready");
};

module.exports.playRest = playRest;
