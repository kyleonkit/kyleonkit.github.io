(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const params = new URLSearchParams(location.search);
  const SCREEN = params.has("screen");
  const voteUrl = location.origin + location.pathname.replace(/index\.html$/, "");

  let state = null;
  let selected = null;
  let busy = false;
  let lastError = "";
  let followed = false; // tapped "Follow @run4covers" (honor system — Instagram can't confirm follows)
  try { followed = localStorage.getItem("r4c-followed") === "1"; } catch (e) {}
  const IG_URL = "https://www.instagram.com/run4covers/";
  const IG_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r="1.2" fill="currentColor" stroke="none"/></svg>';
  let changing = false; // "Change my vote" mode
  let blocked = false; // this network already voted (IP limit) — show results instead of the picker

  if (R4C.demo) {
    $("demo").classList.remove("hidden");
    $("newPerson").onclick = () => { R4C.resetDevice(); selected = null; refresh(); };
  }
  if (SCREEN) {
    document.body.classList.add("screen");
    $("qrSide").classList.remove("hidden");
    $("qrUrl").textContent = voteUrl.replace(/^https?:\/\//, "");
    try {
      const qr = qrcode(0, "M"); qr.addData(voteUrl); qr.make();
      $("qr").innerHTML = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true });
    } catch (e) { $("qr").textContent = voteUrl; }
  }

  function fmtDate(d) {
    if (!d) return "";
    const dt = new Date(d + "T12:00:00");
    return dt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  }
  function isToday(d) { return d && d === new Date().toLocaleDateString("en-CA"); }

  const ERR = {
    closed: "Voting is closed.",
    already_voted: "You've already voted from this phone.",
    ip_already_voted: "Someone on this network already voted.",
    name_required: "Please enter your name to vote.",
    bad_song: "That song isn't on tonight's list anymore.",
    no_show: "There's no show set up right now.",
    no_vote: "We couldn't find your vote — pick a song to vote.",
  };

  function render() {
    const s = state && state.show;
    const songs = (state && state.songs) || [];
    if (!s) {
      $("venue").textContent = "";
      $("songs").innerHTML = `<li class="notice"><strong>Stay tuned</strong>No vote is running right now.</li>`;
      return;
    }
    document.title = `Pick Our Last Song · ${s.name}`;
    $("venue").textContent = s.venue || "";
    $("location").textContent = s.location || "";
    $("showMeta").textContent = fmtDate(s.show_date);

    const hasVote = state.my_vote != null;
    const voted = hasVote || blocked;
    const status = s.status || (s.voting_open ? "open" : "closed");
    const open = status === "open";
    const notStarted = status === "not_started";
    if (!open || !hasVote) changing = false;
    const counts = state.total != null;
    const picking = open && !SCREEN && (!voted || changing);
    const needFollow = !!s.require_follow && !followed && picking && !changing;
    const showBars = counts && !(notStarted && !voted) && (SCREEN || s.show_results === "always" || (!picking && (voted || !open)));
    const ranked = showBars && !picking;

    // headline + status
    if (SCREEN) {
      $("headline").innerHTML = `Pick <span class="hl-pink">our last song</span>`;
      $("sub").classList.add("hidden");
    } else if (notStarted) {
      $("headline").innerHTML = `Voting opens <span class="hl-pink">soon</span>`;
      $("sub").textContent = `The song list drops at ${fmtClock(s.vote_starts)} — check back then!`;
    } else if (!open) {
      $("headline").innerHTML = `Voting is <span class="hl-pink">closed</span>`;
      $("sub").textContent = showBars ? "Here's how the crowd voted." : "Thanks for voting — results coming from the stage!";
    } else if (changing) {
      $("headline").innerHTML = `Change <span class="hl-pink">your vote</span>`;
      $("sub").textContent = "Tap a different song to switch your vote.";
    } else if (voted) {
      $("headline").innerHTML = `Vote <span class="hl-pink">locked in!</span>`;
      $("sub").textContent = showBars ? "Watch the results change as more people vote." : "Results will be revealed from the stage.";
    } else {
      $("headline").innerHTML = `You pick <span class="hl-pink">our last song</span>`;
      $("sub").textContent = needFollow ? "Follow us on Instagram to unlock voting, then pick a song."
        : s.require_name ? "Type your first name, then tap a song to vote. One vote per person."
        : "Tap a song to vote — one tap, one vote per person.";
    }
    // follow gate
    $("followGate").innerHTML = needFollow
      ? `<div class="follow-card"><div class="follow-step">Step 1</div><strong>Follow us to unlock voting</strong>
           <a class="btn ig big" id="igBtn" href="${IG_URL}" target="_blank" rel="noopener">${IG_ICON}<span>Follow @run4covers</span></a>
           <small>Opens Instagram — come back here to vote.</small></div>`
      : (s.require_follow && followed && picking && !changing && !voted)
        ? `<div class="follow-done">✓ Thanks for the follow! Now pick a song.</div>` : "";
    const live = $("live");
    live.classList.toggle("closed", !open);
    $("liveText").textContent = notStarted ? "Voting opens soon" : !open ? "Voting closed" + (counts ? ` · ${state.total} votes` : "")
      : counts && showBars ? `Live · ${state.total} vote${state.total === 1 ? "" : "s"}` : "Voting open";
    if (SCREEN) $("bigTotal").innerHTML = `${counts ? state.total : "–"}<small>votes</small>`;

    // notice
    let notice = "";
    if (lastError && selected == null) notice += `<div class="notice pink"><strong>Hold up</strong>${esc(lastError)}</div>`;
    if (s.show_results === "hidden" && (voted || !open) && !SCREEN)
      notice = `<div class="notice yellow"><strong>Secret ballot</strong>The band will reveal the winner from the stage.</div>`;
    $("notice").innerHTML = notice;

    // list
    let list = songs.slice();
    const max = counts ? Math.max(0, ...list.map((x) => x.votes || 0)) : 0;
    if (ranked) list.sort((a, b) => (b.votes || 0) - (a.votes || 0) || a.position - b.position);
    if (notStarted) {
      $("songs").innerHTML = "";   // keep the setlist a surprise until voting opens
    } else if (!list.length) {
      $("songs").innerHTML = `<li class="notice"><strong>Setlist coming soon</strong>Check back in a minute.</li>`;
    } else {
      const canPick = picking && !needFollow && !busy;
      $("songs").classList.toggle("locked", needFollow);
      $("songs").innerHTML = list.map((x, i) => {
        const pct = showBars && state.total ? Math.round((x.votes / state.total) * 100) : 0;
        const leader = showBars && max > 0 && x.votes === max;
        const mine = !SCREEN && state.my_vote === x.id;
        const sending = busy && selected === x.id;
        const cls = ["song", leader && "leader", mine && "mine", sending && "selected sending"].filter(Boolean).join(" ");
        return `<li><button class="${cls}" data-id="${x.id}" style="--pct:${showBars ? pct : 0}%" ${canPick ? "" : "disabled"} type="button">
          <span class="fill"></span>
          <span class="num">${ranked ? i + 1 : "♪"}</span>
          <span class="txt"><span class="title">${esc(x.title)}</span>${x.artist ? `<span class="artist">${esc(x.artist)}</span>` : ""}${mine ? `<span class="tag">Your pick</span>` : ""}</span>
          ${sending ? `<span class="count"><small>Sending…</small></span>` : showBars ? `<span class="count">${pct}%<small>${x.votes} vote${x.votes === 1 ? "" : "s"}</small></span>` : ""}
        </button></li>`;
      }).join("");
    }

    // name field (above the list) + change-vote toggle
    $("nameRow").classList.toggle("hidden", !(picking && !changing && !needFollow));
    $("name").placeholder = s.require_name ? "Your first name (required to vote)" : "Your first name (optional)";
    $("changeRow").classList.toggle("hidden", !(open && hasVote && !SCREEN));
    $("changeBtn").textContent = changing ? "✕ Keep my original vote" : "↺ Change my vote";
  }

  // ---------- countdown bar ----------
  let clockOffset = 0; // server time − this phone's time
  const fmtClock = (iso) => iso ? new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "";
  const fmtDayClock = (iso) => iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : "";
  function fmtLeft(ms) {
    const t = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
    const p = (n) => String(n).padStart(2, "0");
    if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
    return h ? `${h}h ${p(m)}m ${p(sec)}s` : `${m}m ${p(sec)}s`;
  }
  let lastStatus = null;
  function tick() {
    const s = state && state.show;
    const el = $("timer");
    if (!s || !s.vote_starts || !s.vote_ends || !s.voting_open) { el.classList.add("hidden"); return; }
    const now = Date.now() + clockOffset;
    const start = new Date(s.vote_starts).getTime(), end = new Date(s.vote_ends).getTime();
    const status = now < start ? "not_started" : now >= end ? "closed" : "open";
    if (lastStatus && status !== lastStatus) refresh();   // window just opened/closed: re-sync with the server
    lastStatus = status;
    if (status === "closed") { el.classList.add("hidden"); return; }
    el.classList.remove("hidden");
    if (status === "not_started") {
      el.classList.add("waiting"); el.classList.remove("soon");
      $("timerLabel").textContent = "Voting opens in";
      $("timerLeft").textContent = fmtLeft(start - now);
      $("timerFill").style.width = "0%";
      $("timerSub").textContent = `Opens ${fmtDayClock(s.vote_starts)} · closes ${fmtDayClock(s.vote_ends)}`;
    } else {
      const left = end - now, frac = Math.max(0, Math.min(1, left / (end - start)));
      el.classList.remove("waiting");
      el.classList.toggle("soon", left < 15 * 60e3);
      $("timerLabel").textContent = left < 15 * 60e3 ? "Last call! Ends in" : "Voting ends in";
      $("timerLeft").textContent = fmtLeft(left);
      $("timerFill").style.width = (frac * 100).toFixed(2) + "%";
      $("timerSub").textContent = `Voting closes at ${fmtClock(s.vote_ends)}`;
    }
  }
  setInterval(tick, 1000);

  // ---------- splash (hides graphics popping in while things load) ----------
  const splashShown = Date.now();
  let splashDone = false;
  function hideSplash() {
    if (splashDone) return; splashDone = true;
    const wait = Math.max(0, 700 - (Date.now() - splashShown));
    setTimeout(() => { const sp = $("splash"); sp.classList.add("gone"); setTimeout(() => sp.remove(), 600); }, wait);
  }
  setTimeout(hideSplash, 4000); // never hang on a slow network
  function whenReady() {
    const img = document.querySelector(".brand img");
    const imgReady = img && !img.complete ? new Promise((r) => { img.onload = img.onerror = r; }) : Promise.resolve();
    const fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    return Promise.all([imgReady, fonts]);
  }

  // ---------- celebration after a vote ----------
  const COLORS = ["#ffec13", "#ff2fd1", "#3dff6e", "#8a3ffc", "#ffffff"];
  function celebrate(songTitle, big) {
    const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    try { if (navigator.vibrate) navigator.vibrate(big ? [60, 40, 60, 40, 160] : [50, 30, 80]); } catch (e) {}
    const flash = document.createElement("div"); flash.className = "flash"; document.body.appendChild(flash);
    setTimeout(() => flash.remove(), 1000);
    const wrap = document.createElement("div"); wrap.className = "celebrate";
    const lines = big ? ["You're in!", "Rock on!", "Let's go!", "Crowd pick!"] : ["Switched!", "Changed it up!"];
    wrap.innerHTML = `<div class="burst"><b>${lines[Math.floor(Math.random() * lines.length)]}</b><span>${esc(songTitle || "")}</span></div>`;
    document.body.appendChild(wrap);
    setTimeout(() => wrap.remove(), 2500);
    if (!reduce) { document.body.classList.add("shake"); setTimeout(() => document.body.classList.remove("shake"), 500); }
    if (typeof confetti !== "function" || reduce) return;
    const fire = confettiCannon();
    const base = { colors: COLORS, disableForReducedMotion: true, ticks: 420 };   // long enough to fall off the bottom
    // center explosion
    fire({ ...base, particleCount: big ? 160 : 80, spread: 100, startVelocity: 55, origin: { y: 0.55 }, scalar: 1.1 });
    fire({ ...base, particleCount: big ? 40 : 20, spread: 120, startVelocity: 40, shapes: ["star"], scalar: 1.6, origin: { y: 0.5 } });
    if (!big) return;
    // side cannons for ~2.5 s
    const end = Date.now() + 2500;
    (function frame() {
      fire({ ...base, particleCount: 6, angle: 62, spread: 55, startVelocity: 80, origin: { x: 0, y: 1 } });
      fire({ ...base, particleCount: 6, angle: 118, spread: 55, startVelocity: 80, origin: { x: 1, y: 1 } });
      if (Date.now() < end) requestAnimationFrame(frame);
    })();
    // finale shower from the top
    setTimeout(() => fire({ ...base, particleCount: 200, spread: 160, startVelocity: 30, gravity: 0.9, ticks: 520, origin: { y: -0.1 } }), 900);
  }

  // Confetti draws on its own layer pinned to the bottom of the *visible* screen (100dvh),
  // so iPhone toolbars showing/hiding never leave a strip at the bottom where it gets cut off.
  let cannon = null;
  function confettiCannon() {
    if (cannon) return cannon;
    const c = document.createElement("canvas"); c.className = "confetti-layer"; c.setAttribute("aria-hidden", "true");
    document.body.appendChild(c);
    cannon = confetti.create(c, { resize: true, useWorker: true });
    return cannon;
  }

  async function refresh() {
    try {
      state = await R4C.publicState();
      if (state && state.server_now) clockOffset = new Date(state.server_now).getTime() - Date.now();
      render();
      tick();
    } catch (e) {
      console.error(e);
      if (!state) $("songs").innerHTML = `<li class="notice"><strong>Can't connect</strong>Check your signal and refresh.</li>`;
    }
  }

  // One tap on a song = vote (or switch, in change mode). No confirm step.
  $("songs").addEventListener("click", async (e) => {
    const b = e.target.closest("button.song");
    if (!b || b.disabled || busy) return;
    const id = Number(b.dataset.id);
    const target = (state.songs.find((x) => x.id === id) || {}).title;
    lastError = "";
    if (changing) {
      if (id === state.my_vote) { changing = false; render(); return; }
      selected = id; busy = true; render();
      try {
        const r = await R4C.changeVote(id);
        if (r.ok) { changing = false; celebrate(target, false); window.scrollTo({ top: 0, behavior: "smooth" }); }
        else lastError = ERR[r.error] || "Couldn't change your vote — try again.";
      } catch (err) { console.error(err); lastError = "Couldn't change your vote — check your signal and try again."; }
      busy = false; selected = null;
      return void (await refresh());
    }
    const name = $("name").value.trim();
    if (state.show.require_name && !name) {
      lastError = ERR.name_required; render();
      $("name").focus(); $("name").scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    try { localStorage.setItem("r4c-name", name); } catch (err) {}
    selected = id; busy = true; render();
    try {
      const r = await R4C.vote(id, name, followed);
      if (r.ok) { celebrate(target, true); window.scrollTo({ top: 0, behavior: "smooth" }); }
      else lastError = ERR[r.error] || "Something went wrong — try again.";
      if (r.error === "ip_already_voted") blocked = true;
    } catch (err) {
      console.error(err);
      lastError = "Couldn't send your vote — check your signal and try again.";
    }
    busy = false; selected = null;
    await refresh();
  });
  $("name").addEventListener("input", () => { if (lastError === ERR.name_required) { lastError = ""; render(); } });
  $("followGate").addEventListener("click", (e) => {
    if (!e.target.closest("#igBtn")) return;
    // the link opens Instagram in a new tab / the app; unlock voting here
    setTimeout(() => {
      followed = true;
      try { localStorage.setItem("r4c-followed", "1"); } catch (err) {}
      render();
    }, 400);
  });
  $("changeBtn").addEventListener("click", () => {
    changing = !changing; lastError = ""; render();
    if (changing) window.scrollTo({ top: $("headline").offsetTop - 10, behavior: "smooth" });
  });
  try { $("name").value = localStorage.getItem("r4c-name") || ""; } catch (e) {}

  refresh().then(whenReady).then(hideSplash, hideSplash);
  // Phones poll (cheap on the free plan); only the big screen opens a live websocket.
  function pollMs() {
    const s = state && state.show;
    if (!s) return 20000;
    if (SCREEN) return 5000;
    const watchingResults = state.total != null && (state.my_vote != null || blocked || s.show_results === "always");
    return s.voting_open && watchingResults ? 6000 : 15000;
  }
  R4C.subscribe(refresh, { realtime: SCREEN, interval: pollMs });
})();
