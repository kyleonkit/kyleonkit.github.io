// "Request a song" page: follow gate → type a song → full-screen card to show the band.
(function () {
  const $ = (id) => document.getElementById(id);
  const IG_URL = "https://www.instagram.com/run4covers/";
  const IG_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r="1.2" fill="currentColor" stroke="none"/></svg>';
  const ERR = {
    song_required: "Type a song name first.",
    too_long: "That's a bit long — just the song name and artist.",
    slow_down: "Whoa, one at a time! Try again in a few seconds.",
    bad_device: "Something went wrong — refresh and try again.",
  };
  let followed = false;
  try { followed = localStorage.getItem("r4c-followed-req") === "1"; } catch (e) {}
  if (R4C.demo) $("demo").classList.remove("hidden");

  // ---------- header: "Are you at <venue> on <date>?" ----------
  function fmtDate(d) {
    if (!d) return "";
    const today = new Date().toLocaleDateString("en-CA");
    if (d === today) return " tonight";
    return " on " + new Date(d + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  }
  async function loadShow() {
    try {
      const st = await R4C.publicState();
      const s = st && st.show;
      if (s && (s.venue || s.name)) { $("qVenue").textContent = s.venue || s.name; $("qDate").textContent = fmtDate(s.show_date); }
      else $("question").innerHTML = 'Request a song from <span class="hl-yellow">Run For Covers</span>';
    } catch (e) {
      $("question").innerHTML = 'Request a song from <span class="hl-yellow">Run For Covers</span>';
    }
  }

  // ---------- follow gate (always on for requests) ----------
  function renderGate() {
    $("followGate").innerHTML = followed ? "" :
      `<div class="follow-card"><div class="follow-step">Step 1</div><strong>Follow us to request a song</strong>
         <a class="btn ig big" id="igBtn" href="${IG_URL}" target="_blank" rel="noopener">${IG_ICON}<span>Follow @run4covers</span></a>
         <small>Opens Instagram — come back here to request.</small></div>`;
    $("reqForm").classList.toggle("locked", !followed);
    $("song").disabled = !followed; $("artist").disabled = !followed; $("reqBtn").disabled = !followed;
  }
  $("followGate").addEventListener("click", (e) => {
    if (!e.target.closest("#igBtn")) return;
    setTimeout(() => {
      followed = true;
      try { localStorage.setItem("r4c-followed-req", "1"); } catch (err) {}
      renderGate(); $("song").focus();
    }, 400);
  });

  // ---------- submit ----------
  let sending = false;
  $("reqForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!followed || sending) return;
    const song = $("song").value.trim();
    if (!song) { $("err").textContent = ERR.song_required; $("song").focus(); return; }
    sending = true; $("err").textContent = ""; $("reqBtn").textContent = "Sending…"; $("reqBtn").disabled = true;
    try {
      const artist = $("artist").value.trim();
      const r = await R4C.requestSong(song, followed, artist);
      if (r && r.ok) { $("song").value = ""; $("artist").value = ""; showCard(r.song || song, r.artist != null ? r.artist : artist); }
      else $("err").textContent = ERR[r && r.error] || "Couldn't send that — try again.";
    } catch (err) {
      $("err").textContent = "No connection — check your signal and try again.";
    }
    sending = false; $("reqBtn").textContent = "Request"; $("reqBtn").disabled = !followed;
  });
  $("song").addEventListener("input", () => { $("err").textContent = ""; });

  // ---------- full-screen card for the band ----------
  function fitText() {
    const box = $("bandInner"), el = $("bandSong");
    const cs = getComputedStyle(box);
    const W = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const H = box.clientHeight * ($("bandArtist").textContent ? 0.5 : 0.62);   // leave room for label, artist + logo
    let lo = 16, hi = 420;
    while (hi - lo > 1) {
      const mid = (lo + hi) / 2; el.style.fontSize = mid + "px";
      if (el.scrollWidth <= W + 1 && el.scrollHeight <= H) lo = mid; else hi = mid;
    }
    el.style.fontSize = Math.floor(lo) + "px";
  }
  async function showCard(song, artist) {
    $("bandSong").textContent = song;
    $("bandArtist").textContent = artist || "";
    $("bandCard").classList.remove("hidden");
    if (!(history.state && history.state.card)) history.pushState({ card: 1 }, "");   // back button closes the card
    document.body.classList.add("no-scroll");
    try { await document.documentElement.requestFullscreen({ navigationUI: "hide" }); } catch (e) {}
    try { await screen.orientation.lock("landscape"); } catch (e) {}  // Android; iPhone rotates the card instead
    requestAnimationFrame(fitText); setTimeout(fitText, 250); setTimeout(fitText, 700);
  }
  function closeCard() {
    $("bandCard").classList.add("hidden");
    document.body.classList.remove("no-scroll");
    try { screen.orientation.unlock(); } catch (e) {}
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  $("bandClose").addEventListener("click", () => { if (history.state && history.state.card) history.back(); else closeCard(); });
  window.addEventListener("popstate", () => { if (!$("bandCard").classList.contains("hidden")) closeCard(); });
  window.addEventListener("resize", () => { if (!$("bandCard").classList.contains("hidden")) fitText(); });

  // ---------- splash ----------
  const shown = Date.now(); let splashDone = false;
  function hideSplash() {
    if (splashDone) return; splashDone = true;
    setTimeout(() => { const sp = $("splash"); sp.classList.add("gone"); setTimeout(() => sp.remove(), 600); }, Math.max(0, 600 - (Date.now() - shown)));
  }
  setTimeout(hideSplash, 4000);

  renderGate();
  const fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  Promise.all([loadShow(), fonts]).then(hideSplash, hideSplash);
})();
