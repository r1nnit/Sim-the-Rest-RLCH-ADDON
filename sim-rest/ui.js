// Sim the Rest - game window part. Adds "Sim the rest of this game" to the match screen while a career game is
// being played in Rocket League: give the score and the time left, and the hub plays out the rest.
(function () {
  "use strict";
  var ID = "sim-rest";
  var STEP = 15;          // seconds per click on the clock
  var FULL = 300;         // a 5-minute game

  var open = false;       // the form is shown
  var us = 0, them = 0, secs = 150, ot = false;
  var busy = false;
  var formFor = null;     // which game the form was opened for (fixture id + game number)
  var lastSim = null;     // the last game simmed, shown on the match screen while that series goes on

  function on() { return typeof window.__hubPlusOn !== "function" || window.__hubPlusOn(ID); }
  function career() { return (S && S.career) || null; }
  function liveFixture() {
    var c = career();
    if (!c || c.pendingMatch == null) return null;
    if (!(S.matchStatus && S.matchStatus.phase === "inmatch")) return null;
    var f = (c.fixtures || []).find(function (x) { return x.id === c.pendingMatch; });
    return f && !f.spectating ? f : null;
  }
  function gameKey(f) { return f.id + ":" + ((f.games || []).length + 1); }
  function clock(s) { var m = Math.floor(s / 60), r = s % 60; return m + ":" + (r < 10 ? "0" : "") + r; }
  function names(f) {
    var mine = null, opp = null;
    try {
      var home = f.homeId === sideOf(f);
      mine = mySideTeam(f);
      opp = teamById(home ? f.awayId : f.homeId);
    } catch (e) { /* names are only labels */ }
    return { mine: mine ? mine.name : tl("Your team"), opp: opp ? opp.name : tl("Opponent") };
  }
  function reset() { us = 0; them = 0; secs = 150; ot = false; }

  function stepper(kind, label, value) {
    return '<div class="sr-step"><span class="sr-step-l">' + esc(label) + '</span>' +
      '<button class="btn ghost sm" data-action="sr-dec" data-k="' + kind + '" aria-label="' + esc(tl("Less")) + '">&minus;</button>' +
      '<b class="sr-step-v">' + esc(String(value)) + '</b>' +
      '<button class="btn ghost sm" data-action="sr-inc" data-k="' + kind + '" aria-label="' + esc(tl("More")) + '">+</button></div>';
  }

  function formHtml(f) {
    var n = names(f);
    var level = us === them;
    return '<div class="sr-box">' +
      '<div class="sr-title">' + esc(tl("Sim the rest of this game")) + '</div>' +
      '<div class="sr-note">' + esc(tl("Set the score and the time left as they are in Rocket League right now.")) + '</div>' +
      '<div class="sr-grid">' +
      stepper("us", n.mine, us) + stepper("them", n.opp, them) +
      (ot ? '<div class="sr-step"><span class="sr-step-l">' + esc(tl("Time left")) + '</span><b class="sr-step-v sr-ot">' + esc(tl("Overtime")) + '</b></div>'
        : stepper("secs", tl("Time left"), clock(secs))) +
      '</div>' +
      '<label class="sr-check"><input type="checkbox" data-action="sr-ot"' + (ot ? " checked" : "") + (level ? "" : " disabled") + '> ' +
      esc(tl("We are in overtime")) + '</label>' +
      '<div class="sr-warn">' + esc(tl("This leaves the game in Rocket League and records the result. It can't be undone.")) + '</div>' +
      '<div class="ml-actions">' +
      '<button class="btn primary" data-action="sr-go"' + (busy ? " disabled" : "") + '>' + esc(busy ? tl("Simming...") : tl("Sim it")) + '</button>' +
      '<button class="btn ghost" data-action="sr-close"' + (busy ? " disabled" : "") + '>' + esc(tl("Back")) + '</button>' +
      '</div></div>';
  }

  // "Game 1 simmed: 1-0 with 4:00 left, final 4-2 (+3 / +2)".
  function lastLine(f) {
    if (!lastSim || !f || lastSim.fixtureId !== f.id) return "";
    var x = lastSim, addUs = x.final[0] - x.from.us, addThem = x.final[1] - x.from.them;
    var from = x.from.overtime ? tl("{a}-{b} in overtime", { a: x.from.us, b: x.from.them })
      : tl("{a}-{b} with {t} left", { a: x.from.us, b: x.from.them, t: clock(x.from.secs) });
    return '<div class="sr-last">' + esc(tl("Game {n} simmed: {from}, final {a}-{b}", { n: x.gameNo, from: from, a: x.final[0], b: x.final[1] })) +
      (x.ot ? " " + esc(tl("(OT)")) : "") + ' <span class="sr-add">(+' + addUs + " / +" + addThem + ")</span></div>";
  }

  var origExit = matchExitHtml;
  matchExitHtml = function () {
    var html = origExit.apply(this, arguments);
    try {
      if (!on()) return html;
      var c = career(), pending = c && c.pendingMatch != null ? (c.fixtures || []).find(function (x) { return x.id === c.pendingMatch; }) : null;
      var last = lastLine(pending);
      var f = liveFixture();
      if (!f || matchCancelling || matchExitIntent) { if (!busy) open = false; return last + html; }
      if (formFor !== gameKey(f)) { open = false; formFor = gameKey(f); reset(); }
      if (open) return last + formHtml(f);
      return last + html.replace('<div class="ml-actions">',
        '<div class="ml-actions"><button class="btn sr-open" data-action="sr-open">' + esc(tl("Sim the rest")) + '</button>');
    } catch (e) {
      console.error("[sim-rest]", e);
      return html;
    }
  };

  async function go() {
    if (busy) return;
    busy = true;
    render();
    var f0 = liveFixture(), from = { us: us, them: them, secs: secs, overtime: ot };
    var gameNo = f0 ? (f0.games || []).length + 1 : 1, fid = f0 ? f0.id : null;
    try {
      var res = await hubPlus.call(ID, "finish", { us: us, them: them, secondsLeft: secs, overtime: ot });
      if (res && res.snapshot) S = res.snapshot;
      if (!res || !res.ok) {
        showToast(res && res.error ? tl(String(res.error)) : tl("Could not sim the rest of the game."), "error");
      } else {
        var r = res.result || {};
        lastSim = { fixtureId: fid, gameNo: gameNo, from: from, final: [r.teamGoals, r.oppGoals], ot: !!r.overtime };
        showToast(tl("Game simmed: {a}-{b}", { a: r.teamGoals, b: r.oppGoals }) + (r.overtime ? " " + tl("(OT)") : ""));
        open = false;
        reset();
      }
    } catch (e) {
      showToast(tl("Could not sim the rest of the game."), "error");
    }
    busy = false;
    render();
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-action]");
    if (!el || !on()) return;
    var a = el.dataset.action;
    if (a.indexOf("sr-") !== 0) return;
    if (a !== "sr-ot") ev.preventDefault();
    ev.stopPropagation();
    if (busy) return;
    var k = el.dataset.k;
    if (a === "sr-open") { open = true; }
    else if (a === "sr-close") { open = false; }
    else if (a === "sr-inc" || a === "sr-dec") {
      var d = a === "sr-inc" ? 1 : -1;
      if (k === "us") us = Math.max(0, Math.min(30, us + d));
      if (k === "them") them = Math.max(0, Math.min(30, them + d));
      if (k === "secs") secs = Math.max(0, Math.min(FULL, secs + d * STEP));
      if (us !== them) ot = false;
    } else if (a === "sr-ot") {
      ot = !!el.checked && us === them;
    } else if (a === "sr-go") {
      go();
      return;
    }
    render();
  }, true);

  var css = document.createElement("style");
  css.textContent =
    ".btn.sr-open{background:var(--accent);border-color:var(--accent);color:var(--accent-ink,#fff)}" +
    ".sr-last{margin:4px auto 10px;padding:7px 12px;border-radius:8px;background:color-mix(in srgb, var(--accent) 14%, transparent);font-weight:700;font-size:.92em;max-width:520px}" +
    ".sr-add{opacity:.7;font-weight:600}" +
    ".sr-box{display:flex;flex-direction:column;gap:10px;text-align:left;width:100%;max-width:440px;margin:6px auto 0}" +
    ".sr-title{font-weight:800;font-size:1.05em}" +
    ".sr-note,.sr-warn{font-size:.85em;color:var(--text-dim)}" +
    ".sr-warn{border-left:3px solid #e6a817;padding-left:8px}" +
    ".sr-grid{display:flex;flex-direction:column;gap:6px}" +
    ".sr-step{display:flex;align-items:center;gap:8px}" +
    ".sr-step-l{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}" +
    ".sr-step-v{min-width:54px;text-align:center;font-size:1.15em;font-variant-numeric:tabular-nums}" +
    ".sr-ot{min-width:130px}" +
    ".sr-check{display:flex;gap:8px;align-items:center;font-weight:600;cursor:pointer}" +
    ".sr-check input:disabled+*{opacity:.5}";
  document.head.appendChild(css);
})();
