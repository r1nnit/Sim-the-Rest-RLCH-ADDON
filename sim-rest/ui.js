// Sim the Rest - game window part. Adds "Sim the rest of this game" to the match screen while a career game is
// being played in Rocket League: the score and the clock are read from the match itself, and the hub plays out
// the rest. Nothing can be typed in: what is simmed is what is on the pitch.
(function () {
  "use strict";
  var ID = "sim-rest";
  var open = false;       // the panel is shown
  var reading = false;    // asking Rocket League for the score
  var live = null;        // what the game stands at: { us, them, secondsLeft, overtime }
  var readError = null;
  var busy = false;
  var formFor = null;     // which game the panel was opened for (fixture id + game number)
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
  function clock(s) { s = Math.max(0, Math.round(s)); var m = Math.floor(s / 60), r = s % 60; return m + ":" + (r < 10 ? "0" : "") + r; }
  function names(f) {
    var mine = null, opp = null;
    try {
      var home = f.homeId === sideOf(f);
      mine = mySideTeam(f);
      opp = teamById(home ? f.awayId : f.homeId);
    } catch (e) { /* names are only labels */ }
    return { mine: mine ? mine.name : tl("Your team"), opp: opp ? opp.name : tl("Opponent") };
  }
  function reset() { open = false; reading = false; live = null; readError = null; }

  function panelHtml(f) {
    var n = names(f), body;
    if (reading) {
      body = '<div class="sr-reading"><span class="pulse"></span> ' + esc(tl("Reading the game from Rocket League...")) + "</div>";
    } else if (readError) {
      body = '<div class="sr-err">' + esc(readError) + "</div>" +
        '<div class="ml-actions"><button class="btn" data-action="sr-open">' + esc(tl("Try again")) + "</button>" +
        '<button class="btn ghost" data-action="sr-close">' + esc(tl("Back")) + "</button></div>";
    } else if (live) {
      body = '<div class="sr-now">' +
        '<span class="sr-team">' + esc(n.mine) + '</span><b class="sr-score">' + live.us + "&ndash;" + live.them + "</b>" +
        '<span class="sr-team">' + esc(n.opp) + "</span></div>" +
        '<div class="sr-clock">' + esc(live.overtime ? tl("Overtime") : tl("{t} left", { t: clock(live.secondsLeft) })) + "</div>" +
        '<div class="sr-note">' + esc(tl("Read from Rocket League. The game keeps going: the score and the clock are read again when you click Sim it.")) + "</div>" +
        '<div class="sr-warn">' + esc(tl("This leaves the game in Rocket League and records the result. It can't be undone.")) + "</div>" +
        '<div class="ml-actions">' +
        '<button class="btn primary" data-action="sr-go"' + (busy ? " disabled" : "") + ">" + esc(busy ? tl("Simming...") : tl("Sim it")) + "</button>" +
        '<button class="btn ghost" data-action="sr-close"' + (busy ? " disabled" : "") + ">" + esc(tl("Back")) + "</button></div>";
    } else {
      body = "";
    }
    return '<div class="sr-box"><div class="sr-title">' + esc(tl("Sim the rest of this game")) + "</div>" + body + "</div>";
  }

  // "Game 1 simmed: 1-0 with 4:00 left, final 4-2 (+3 / +2)".
  function lastLine(f) {
    if (!lastSim || !f || lastSim.fixtureId !== f.id) return "";
    var x = lastSim, addUs = x.final[0] - x.from.us, addThem = x.final[1] - x.from.them;
    var from = x.from.overtime ? tl("{a}-{b} in overtime", { a: x.from.us, b: x.from.them })
      : tl("{a}-{b} with {t} left", { a: x.from.us, b: x.from.them, t: clock(x.from.secondsLeft) });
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
      if (!f || matchCancelling || matchExitIntent) { if (!busy) reset(); return last + html; }
      if (formFor !== gameKey(f)) { formFor = gameKey(f); reset(); }
      if (open) return last + panelHtml(f);
      return last + html.replace('<div class="ml-actions">',
        '<div class="ml-actions"><button class="btn sr-open" data-action="sr-open">' + esc(tl("Sim the rest")) + '</button>');
    } catch (e) {
      console.error("[sim-rest]", e);
      return html;
    }
  };

  async function peek() {
    if (reading || busy) return;
    open = true; reading = true; readError = null; live = null;
    render();
    try {
      var res = await hubPlus.call(ID, "peek", {});
      if (res && res.ok && res.result && res.result.live) live = res.result.live;
      else readError = res && res.error ? tl(String(res.error)) : tl("Could not read the game from Rocket League.");
    } catch (e) {
      readError = tl("Could not read the game from Rocket League.");
    }
    reading = false;
    render();
  }

  async function go() {
    if (busy) return;
    busy = true;
    render();
    var f0 = liveFixture();
    var gameNo = f0 ? (f0.games || []).length + 1 : 1, fid = f0 ? f0.id : null;
    try {
      var res = await hubPlus.call(ID, "finish", {});
      if (res && res.snapshot) S = res.snapshot;
      if (!res || !res.ok) {
        showToast(res && res.error ? tl(String(res.error)) : tl("Could not sim the rest of the game."), "error");
      } else {
        var r = res.result || {};
        lastSim = { fixtureId: fid, gameNo: gameNo, from: r.from || {}, final: [r.teamGoals, r.oppGoals], ot: !!r.overtime };
        showToast(tl("Game simmed: {a}-{b}", { a: r.teamGoals, b: r.oppGoals }) + (r.overtime ? " " + tl("(OT)") : ""));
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
    ev.preventDefault();
    ev.stopPropagation();
    if (busy) return;
    if (a === "sr-open") { peek(); return; }
    if (a === "sr-close") { if (!reading) reset(); }
    else if (a === "sr-go") { go(); return; }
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
    ".sr-now{display:flex;align-items:center;justify-content:center;gap:14px}" +
    ".sr-team{flex:1;min-width:0;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".sr-team:first-child{text-align:right}" +
    ".sr-score{font-size:1.6em;font-variant-numeric:tabular-nums}" +
    ".sr-clock{text-align:center;font-weight:700;font-variant-numeric:tabular-nums}" +
    ".sr-reading{display:flex;gap:8px;align-items:center;justify-content:center;font-weight:600;padding:6px 0}" +
    ".sr-err{font-weight:600;color:var(--red,#d6293f)}";
  document.head.appendChild(css);
})();
