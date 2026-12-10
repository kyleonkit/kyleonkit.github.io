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
      $("votebar").classList.add("hidden");
      return;
    }
    document.title = `Pick Our Last Song · ${s.name}`;
    $("kicker").textContent = isToday(s.show_date) ? "Live tonight" : "Live";
    $("venue").textContent = s.venue || "";
    $("showMeta").textContent = fmtDate(s.show_date);

    const hasVote = state.my_vote != null;
    const voted = hasVote || blocked;
    const open = s.voting_open;
    if (!open || !hasVote) changing = false;
    const counts = state.total != null;
    const picking = open && !SCREEN && (!voted || changing);
    const needFollow = !!s.require_follow && !followed && picking && !changing;
    const showBars = counts && (SCREEN || s.show_results === "always" || (!picking && (voted || !open)));
    const ranked = showBars && !picking;

    // headline + status
    if (SCREEN) {
      $("headline").innerHTML = `Pick <span class="hl-pink">our last song</span>`;
      $("sub").classList.add("hidden");
    } else if (!open) {
      $("headline").innerHTML = `Voting is <span class="hl-pink">closed</span>`;
      $("sub").textContent = showBars ? "Here's how the crowd voted." : "Thanks for voting — results coming from the stage!";
    } else if (changing) {
      $("headline").innerHTML = `Change <span class="hl-pink">your vote</span>`;
      $("sub").textContent = "Tap a different song, then confirm the switch.";
    } else if (voted) {
      $("headline").innerHTML = `Vote <span class="hl-pink">locked in!</span>`;
      $("sub").textContent = showBars ? "Watch the results change as more people vote." : "Results will be revealed from the stage.";
    } else {
      $("headline").innerHTML = `You pick <span class="hl-pink">our last song</span>`;
      $("sub").textContent = needFollow ? "Follow us on Instagram to unlock voting, then pick a song."
        : "Tap a song, then lock in your vote. One vote per person.";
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
    $("liveText").textContent = !open ? "Voting closed" + (counts ? ` · ${state.total} votes` : "")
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
    if (!list.length) {
      $("songs").innerHTML = `<li class="notice"><strong>Setlist coming soon</strong>Check back in a minute.</li>`;
    } else {
      const canPick = picking && !needFollow;
      $("songs").classList.toggle("locked", needFollow);
      $("songs").innerHTML = list.map((x, i) => {
        const pct = showBars && state.total ? Math.round((x.votes / state.total) * 100) : 0;
        const leader = showBars && max > 0 && x.votes === max;
        const mine = !SCREEN && state.my_vote === x.id;
        const cls = ["song", leader && "leader", mine && "mine", selected === x.id && canPick && "selected"].filter(Boolean).join(" ");
        return `<li><button class="${cls}" data-id="${x.id}" style="--pct:${showBars ? pct : 0}%" ${canPick ? "" : "disabled"} type="button">
          <span class="fill"></span>
          <span class="num">${ranked ? i + 1 : "♪"}</span>
          <span class="txt"><span class="title">${esc(x.title)}</span>${x.artist ? `<span class="artist">${esc(x.artist)}</span>` : ""}${mine ? `<span class="tag">Your pick</span>` : ""}</span>
          ${showBars ? `<span class="count">${pct}%<small>${x.votes} vote${x.votes === 1 ? "" : "s"}</small></span>` : ""}
        </button></li>`;
      }).join("");
    }

    // vote bar
    $("changeRow").classList.toggle("hidden", !(open && hasVote && !changing && !SCREEN));
    const showBar = picking && selected != null && songs.some((x) => x.id === selected);
    $("votebar").classList.toggle("hidden", !showBar);
    $("name").classList.toggle("hidden", changing);
    $("cancelChange").classList.toggle("hidden", !changing);
    $("name").placeholder = s.require_name ? "Your first name (required)" : "Your first name (optional)";
    const pick = songs.find((x) => x.id === selected);
    $("voteBtn").textContent = busy ? "Sending…" : !pick ? "Lock in my vote"
      : changing ? (selected === state.my_vote ? "Pick a different song" : `Switch to: ${pick.title}`) : `Vote: ${pick.title}`;
    $("voteBtn").disabled = busy || (changing ? selected === state.my_vote : (s.require_name && !$("name").value.trim()));
    $("err").textContent = lastError;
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
    const base = { colors: COLORS, disableForReducedMotion: true, zIndex: 45 };
    // center explosion
    confetti({ ...base, particleCount: big ? 160 : 80, spread: 100, startVelocity: 55, origin: { y: 0.55 }, scalar: 1.1 });
    confetti({ ...base, particleCount: big ? 40 : 20, spread: 120, startVelocity: 40, shapes: ["star"], scalar: 1.6, origin: { y: 0.5 } });
    if (!big) return;
    // side cannons for ~2.5 s
    const end = Date.now() + 2500;
    (function frame() {
      confetti({ ...base, particleCount: 6, angle: 60, spread: 60, startVelocity: 65, origin: { x: 0, y: 0.75 } });
      confetti({ ...base, particleCount: 6, angle: 120, spread: 60, startVelocity: 65, origin: { x: 1, y: 0.75 } });
      if (Date.now() < end) requestAnimationFrame(frame);
    })();
    // finale shower from the top
    setTimeout(() => confetti({ ...base, particleCount: 200, spread: 160, startVelocity: 30, gravity: 0.9, ticks: 300, origin: { y: -0.1 } }), 900);
  }

  async function refresh() {
    try {
      state = await R4C.publicState();
      render();
    } catch (e) {
      console.error(e);
      if (!state) $("songs").innerHTML = `<li class="notice"><strong>Can't connect</strong>Check your signal and refresh.</li>`;
    }
  }

  $("songs").addEventListener("click", (e) => {
    const b = e.target.closest("button.song");
    if (!b || b.disabled) return;
    selected = Number(b.dataset.id);
    lastError = "";
    render();
  });
  $("name").addEventListener("input", render);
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
    changing = true; selected = state.my_vote; lastError = ""; render();
    window.scrollTo({ top: $("headline").offsetTop - 10, behavior: "smooth" });
  });
  $("cancelChange").addEventListener("click", () => { changing = false; selected = null; lastError = ""; render(); });
  $("voteBtn").addEventListener("click", async () => {
    if (busy || selected == null) return;
    busy = true; lastError = ""; render();
    try {
      if (changing) {
        const target = (state.songs.find((x) => x.id === selected) || {}).title;
        const r = await R4C.changeVote(selected);
        if (r.ok) { changing = false; selected = null; celebrate(target, false); }
        else lastError = ERR[r.error] || "Couldn't change your vote — try again.";
        busy = false;
        return void (await refresh());
      }
      const name = $("name").value.trim();
      try { localStorage.setItem("r4c-name", name); } catch (e) {}
      const target = (state.songs.find((x) => x.id === selected) || {}).title;
      const r = await R4C.vote(selected, name, followed);
      if (r.ok) { celebrate(target, true); window.scrollTo({ top: 0, behavior: "smooth" }); }
      if (!r.ok) lastError = ERR[r.error] || "Something went wrong — try again.";
      if (r.ok || r.error === "already_voted" || r.error === "ip_already_voted") selected = null;
      if (r.error === "ip_already_voted") blocked = true;
    } catch (e) {
      console.error(e);
      lastError = "Couldn't send your vote — check your signal and try again.";
    }
    busy = false;
    await refresh();
  });
  try { $("name").value = localStorage.getItem("r4c-name") || ""; } catch (e) {}

  refresh();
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
