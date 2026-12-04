// Sim the Rest - main process part. While you play a career game in Rocket League, the hub can finish it for
// you: the score and the time left are read from the match itself (readlive.py, through RLBot, run with the
// game's own Python), the game's own match model plays out the rest, and the result goes
// through the game's own result path - so a series carries on to its next game, or ends, exactly as if the game
// had been played to the end. All data lives in the save (hub.data); nothing of the game's files is changed.
"use strict";

const path = require("path");
const fs = require("fs");
const { execFile } = require("child_process");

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
  const left = overtimeNow ? 0 : countOf(Math.ceil(Number(input.secondsLeft) || 0), GAME_SECONDS);
  if (overtimeNow && us !== them) throw new Error("This game has just been won in overtime: its result is on its way.");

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

// The scoreboard for the game: what was played, as read from the match, plus the simmed goals. As far as the game is
// concerned everyone played the rest, so each simmed goal goes to anyone on the side that scored it (you included),
// with a shot, and most of the time an assist for a teammate.
function scoreboard(live, result, rand) {
  const rows = (live.players || []).map((p) => Object.assign({}, p));
  if (!rows.some((p) => p.me)) return null;                     // can't tell whose stats are whose: let the game model it
  const mine = rows.find((p) => p.me).team;
  const add = (team, goals) => {
    const pool = rows.filter((p) => p.team === team);
    for (let i = 0; i < goals && pool.length; i++) {
      const scorer = pool[Math.floor(rand() * pool.length) % pool.length];
      scorer.goals++; scorer.shots++; scorer.score += 110;
      const others = pool.filter((p) => p !== scorer);
      if (others.length && rand() < 0.65) {
        const helper = others[Math.floor(rand() * others.length) % others.length];
        helper.assists++; helper.score += 50;
      }
    }
  };
  add(mine, Math.max(0, result.teamGoals - countOf(live.us, 99)));
  add(1 - mine, Math.max(0, result.oppGoals - countOf(live.them, 99)));
  return rows;
}

// The live reading, turned into "your goals / their goals / time left". Your side is the team of the one human car.
function fromPacket(r) {
  if (!r || !r.ok) {
    const why = r && r.why;
    throw new Error(why === "connect" || why === "nopacket" || why === "read"
      ? "Could not read the game from Rocket League. Make sure the game is running, then try again."
      : "Could not read the game from Rocket League.");
  }
  if (r.phase === "Ended") throw new Error("This game has just ended: its result is on its way.");
  if (r.phase === "Inactive" || r.phase === "Countdown") throw new Error("The game has not started yet: wait for kickoff.");
  if (r.unlimited) throw new Error("This game has no time limit, so there is nothing to sim.");
  const humans = Array.isArray(r.humans) ? r.humans : [];
  if (humans.length !== 1 || (humans[0].team !== 0 && humans[0].team !== 1)) {
    throw new Error("Could not tell which team is yours in Rocket League.");
  }
  const mine = humans[0].team;
  const players = (Array.isArray(r.players) ? r.players : [])
    .filter((p) => p && (p.team === 0 || p.team === 1))
    .map((p) => ({
      name: String(p.name || ""), team: p.team, bot: !!p.bot, me: !p.bot && p.team === mine,
      goals: countOf(p.goals, 99), assists: countOf(p.assists, 99), saves: countOf(p.saves, 99),
      shots: countOf(p.shots, 199), score: countOf(p.score, 20000), demos: countOf(p.demos, 99)
    }));
  return {
    players,
    us: countOf(mine === 0 ? r.blue : r.orange, 99),
    them: countOf(mine === 0 ? r.orange : r.blue, 99),
    secondsLeft: r.overtime ? 0 : Math.max(0, Math.ceil(Number(r.secondsLeft) || 0)),
    overtime: !!r.overtime,
    phase: r.phase
  };
}

module.exports = function (hub) {
  const engine = hub.engine;
  const game = (name) => { try { return hub.get("main", name); } catch (e) { return undefined; } };
  const league = (name) => { try { return hub.get("league", name); } catch (e) { return undefined; } };

  // The result handed to the game's own result path, once (see "finish").
  let handOver = null;
  // Set directly, not with hub.replace: replace decides "is this save's addon on?" from the function's arguments,
  // and readMatchResult has none, so after a restart it could go by the new-career picker's list instead of the
  // loaded save and skip this. handOver is only ever set by this addon's own "finish", so no check is needed.
  try {
    const prev = game("readMatchResult");
    if (typeof prev !== "function") throw new Error("readMatchResult was not found");
    const mine = function () {
      if (handOver) return handOver;
      return prev.apply(this, arguments);
    };
    mine.__hubPlusAddon = "sim-rest";
    hub.set("main", "readMatchResult", mine);
    if (game("readMatchResult") !== mine) throw new Error("the game kept its own reader");
  } catch (e) {
    hub.log("could not hook the result reader: " + (e && e.message));
  }

  // The game refuses every hub call while a match is being played. "Finish" has to run then, so addon calls are
  // let through that check, and the same check is made again here for every other addon's calls: they are
  // refused during a match exactly as before. The gate is shared with My Car Presets (2.8.0 and later): each addon
  // adds the calls it needs to hp.__matchAllow, and only one gate is put up.
  try {
    const safe = game("MATCH_SAFE");
    const hp = global.__hubPlus;
    if (safe && typeof safe.has === "function" && hp && typeof hp.runAction === "function") {
      hp.__matchAllow = hp.__matchAllow || new Set();
      hp.__matchAllow.add("sim-rest:finish");
      hp.__matchAllow.add("sim-rest:peek");
      if (!hp.__matchGate && !hp.__simRestGate) {
        const realHas = safe.has;
        safe.has = function (channel) {
          return channel === "hubplus-call" || realHas.call(this, channel);
        };
        const run = hp.runAction;
        hp.runAction = function (id, action) {
          const state = game("state");
          if (state && state.pendingMatch != null && !hp.__matchAllow.has(id + ":" + action)) {
            const locked = game("MATCH_LOCKED"), snap = game("snapshot");
            return Object.assign({ ok: false, error: typeof locked === "function" ? locked() : "A match is in progress.", locked: true },
              typeof snap === "function" ? snap() : {});
          }
          return run.apply(this, arguments);
        };
        hp.__matchGate = true;
        hp.__simRestGate = true;
      }
    } else {
      hub.log("the match lock was not found: Sim the rest can't be asked for during a match");
    }
  } catch (e) {
    hub.log("match lock: " + (e && e.message));
  }

  // Run readlive.py with the game's own Python (the one its matches run with) and the game's own environment.
  function readLive() {
    return new Promise((resolve) => {
      let exe = null, env = process.env;
      try { const m = game("machine"); exe = m && m.python && m.python.exe; } catch (e) { exe = null; }
      try { const f = game("rlbotEnv"); if (typeof f === "function") env = f(); } catch (e) { env = process.env; }
      const script = path.join(hub.dir, "readlive.py");
      if (!exe || !fs.existsSync(exe)) return resolve({ ok: false, why: "python" });
      execFile(exe, [script], { env, timeout: 12000, windowsHide: true, maxBuffer: 1 << 20 }, (err, stdout) => {
        const lines = String(stdout || "").split(/\r?\n/).filter((l) => l.trim().startsWith("{"));
        let r = null;
        try { r = lines.length ? JSON.parse(lines[lines.length - 1]) : null; } catch (e) { r = null; }
        if (!r) hub.log("live read failed: " + (err ? err.message : "no answer"));
        else if (!r.ok) hub.log("live read: " + r.why + (r.error ? " (" + r.error + ")" : ""));
        resolve(r || { ok: false, why: "run" });
      });
    });
  }
  function checkPlaying(state) {
    if (!state || state.pendingMatch == null) throw new Error("No game is being played.");
    if (!state.liveGame) throw new Error("The game has not started in Rocket League yet.");
    const fixture = engine.fixtureById(state, state.pendingMatch);
    if (!fixture || fixture.played) throw new Error("No game is being played.");
    if (fixture.spectating) throw new Error("A watched game can't be simmed: it records the bots' own scoreboard.");
    return fixture;
  }

  // What the game stands at right now, to show before you confirm.
  hub.action("peek", async (payload, state) => {
    checkPlaying(state);
    const live = fromPacket(await readLive());
    return { save: false, live };
  });

  let busy = false;
  hub.action("finish", async (payload, state) => {
    if (busy) throw new Error("Already finishing this game.");
    const fixture = checkPlaying(state);

    const L = { simModel: league("simModel"), simCars: league("simCars"), poisson: league("poisson") };
    if (!L.simModel || typeof L.simModel.rates !== "function" || typeof L.simCars !== "function" || typeof L.poisson !== "function") {
      throw new Error("The game's match model was not found.");
    }
    const send = game("rconSend"), apply = game("tryApplyResultFile");
    if (typeof send !== "function" || typeof apply !== "function") throw new Error("This version of the game is not supported.");
    const rand = game("rand") || Math.random;

    busy = true;
    try {
      // The score and the clock are read from the match again here: what is simmed is what is on the pitch.
      const live = fromPacket(await readLive());
      if (state.pendingMatch == null || engine.fixtureById(state, state.pendingMatch) !== fixture) throw new Error("No game is being played.");
      const result = playRest(L, engine, state, fixture, live, typeof rand === "function" ? rand : Math.random);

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
      // Everyone's stats: what was played, plus the simmed goals. Without it the game models every stat from the
      // final score and the goals you really scored are lost.
      const board = scoreboard(live, result, typeof rand === "function" ? rand : Math.random);
      if (board) handOver.players = board;
      // Your own line as well, on its own: the game falls back on it whenever it can't place the scoreboard, so
      // your goals, assists, saves and shots are never left at zero.
      const me = (board || live.players || []).find((p) => p && p.me);
      if (me) {
        handOver.userGoals = me.goals; handOver.userAssists = me.assists;
        handOver.userSaves = me.saves; handOver.userShots = me.shots;
      }
      hub.log("scoreboard: " + (board ? board.length + " players" : "none") +
        (me ? ", you " + me.goals + "G " + me.assists + "A " + me.saves + "Sv " + me.shots + "Sh" : ", you not found in the match"));
      let done = false;
      try { done = apply() === true; } finally { handOver = null; }
      if (!done) throw new Error("The game did not take the result.");

      const d = hub.data(state);
      d.count = (d.count || 0) + 1;
      d.last = { fixtureId: fixture.id, from: result.from, final: [result.teamGoals, result.oppGoals], ot: result.overtime };
      hub.log("simmed the rest: " + result.from.us + "-" + result.from.them + " with " + result.from.secondsLeft +
        "s left -> " + result.teamGoals + "-" + result.oppGoals + (result.overtime ? " (OT)" : ""));
      return { done: true, teamGoals: result.teamGoals, oppGoals: result.oppGoals, overtime: result.overtime, from: result.from };
    } finally {
      busy = false;
    }
  });

  hub.log("ready");
};

module.exports.playRest = playRest;
module.exports.fromPacket = fromPacket;
module.exports.scoreboard = scoreboard;
