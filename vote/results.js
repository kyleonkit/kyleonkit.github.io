// Band-only live results app (add to iPhone home screen).
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const KEY_STORE = "r4c-admin-key";
  const A = R4C.admin;
  let key = null, data = null, unsub = null, busy = false, clockOffset = 0;

  if (R4C.demo) $("demo").classList.remove("hidden");

  let toastT;
  function toast(msg, isErr) {
    const t = $("toast"); t.textContent = msg; t.classList.toggle("err", !!isErr); t.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2400);
  }
  const fmtTime = (t) => t ? new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "–";
  const fmtDayClock = (t) => t ? new Date(t).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : "";
  function ago(t) {
    const s = Math.max(0, Math.round((Date.now() + clockOffset - new Date(t)) / 1000));
    if (s < 60) return s + "s ago"; if (s < 3600) return Math.floor(s / 60) + "m ago";
    return Math.floor(s / 3600) + "h ago";
  }
  function fmtLeft(ms) {
    const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
    const p = (n) => String(n).padStart(2, "0");
    if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
    return h ? `${h}h ${p(m)}m ${p(sec)}s` : `${m}m ${p(sec)}s`;
  }

  // ---------- auth ----------
  function hashKey() { const m = location.hash.match(/key=([^&]+)/); return m ? decodeURIComponent(m[1]) : null; }
  function showLogin(msg) {
    key = null; if (unsub) { unsub(); unsub = null; }
    $("app").classList.add("hidden"); $("login").classList.remove("hidden");
    $("loginErr").textContent = msg || ""; hideSplash();
  }
  async function unlock(k) {
    try { await A.check(k); } catch (e) { try { localStorage.removeItem(KEY_STORE); } catch (x) {} return showLogin(k ? "That key didn't work." : ""); }
    key = k;
    try { localStorage.setItem(KEY_STORE, k); } catch (e) {}
    $("login").classList.add("hidden"); $("app").classList.remove("hidden");
    $("openAdmin").href = "admin.html#key=" + encodeURIComponent(k);
    renderLinks(k);
    await load();
    hideSplash();
    if (!unsub) { unsub = R4C.subscribe(load, { realtime: true, interval: () => 8000 }); setInterval(() => { if (!document.hidden) load(); }, 15000); } // requests are private, so no realtime push for them
  }
  $("loginForm").addEventListener("submit", (e) => { e.preventDefault(); unlock($("keyIn").value.trim()); });

  // ---------- all links ----------
  function renderLinks(k) {
    const base = location.origin + location.pathname.replace(/[^/]*$/, "");
    const kq = "#key=" + encodeURIComponent(k);
    const links = [
      ["Voting page", "Audience votes on the last song — QR code / socials", base],
      ["Big screen", "TV / projector: live results, countdown, QR to vote", base + "?screen"],
      ["Song request page", "Audience requests a song", base + "request.html"],
      ["Admin", "Band only — songs, show, times, voters", base + "admin.html" + kq, true],
      ["Results app", "This app — add to Home Screen", base + "results.html" + kq, true],
      ["Linktree", "All Run For Covers links", "https://linktr.ee/Runforcovers"],
      ["Instagram", "@run4covers", "https://www.instagram.com/run4covers/"],
      ["TV video QR link", "runforcovers.com isn't set up yet", "https://runforcovers.com/song-request"],
    ];
    $("rLinks").innerHTML = links.map(([name, desc, url, priv], i) =>
      `<li><div class="lk-txt"><b>${esc(name)}${priv ? ' <span class="lk-priv">band only</span>' : ""}</b><small>${esc(desc)}</small><code>${esc(url.replace(/^https?:\/\//, ""))}</code></div>
        <div class="lk-btns"><a class="btn small ghost" href="${esc(url)}"${url.startsWith(base) ? "" : ' target="_blank" rel="noopener"'}>Open</a><button class="btn small" type="button" data-copy="${i}">Copy</button></div></li>`).join("");
    $("rLinks").onclick = async (e) => {
      const b = e.target.closest("[data-copy]"); if (!b) return;
      const url = links[+b.dataset.copy][2];
      try { await navigator.clipboard.writeText(url); }
      catch (x) { const t = document.createElement("textarea"); t.value = url; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); }
      toast("Copied " + links[+b.dataset.copy][0] + " link");
    };
  }

  // ---------- data ----------
  async function load() {
    if (!key) return;
    try {
      const [dash, reqs] = await Promise.all([A.dashboard(key), A.requests(key, 15).catch(() => [])]);
      data = dash; data.requests = reqs || [];
      if (data.state && data.state.server_now) clockOffset = new Date(data.state.server_now) - Date.now();
      render(); tick();
      $("rUpdated").textContent = "Updated " + new Date().toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
    } catch (e) {
      if (e.message === "bad_admin_key") showLogin("The admin key was changed — enter the new one.");
      else $("rUpdated").textContent = "Can't reach the server — retrying…";
    }
  }

  function render() {
    const st = data.state || { show: null, songs: [], total: 0 };
    const s = st.show;
    if (!s) { $("rVenue").textContent = "No live show"; return; }
    $("rVenue").textContent = s.venue || s.name;
    $("rLoc").textContent = [s.location, s.show_date && new Date(s.show_date + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })].filter(Boolean).join(" · ");
    const pill = { open: ["Voting open", "on"], not_started: ["Not open yet", ""], closed: ["Closed", ""] }[s.status] || ["", ""];
    $("rPill").textContent = pill[0]; $("rPill").className = "pill " + pill[1];
    $("toggleVoting").textContent = s.voting_open ? "Close voting" : "Reopen voting";
    $("toggleVoting").className = "btn " + (s.voting_open ? "pink" : "green");

    const S = data.stats || {};
    $("sTotal").textContent = S.total || 0; $("sPhones").textContent = S.unique_devices || 0; $("sNamed").textContent = S.named || 0;

    const total = st.total || 0;
    const sorted = st.songs.slice().sort((a, b) => b.votes - a.votes || a.position - b.position);
    const max = sorted.length ? sorted[0].votes : 0;
    const leaders = sorted.filter((x) => max > 0 && x.votes === max);
    $("rLeader").innerHTML = !max ? `<span class="muted">No votes yet</span>`
      : leaders.length > 1 ? `<small>Tie for the lead</small><b>${leaders.map((x) => esc(x.title)).join(" / ")}</b>`
      : `<small>Winning right now</small><b>${esc(leaders[0].title)}</b><span>${max} vote${max === 1 ? "" : "s"} · ${Math.round((max / total) * 100)}%</span>`;
    $("rBars").innerHTML = sorted.map((x, i) => {
      const pct = total ? Math.round((x.votes / total) * 100) : 0;
      return `<li><div class="song ${max && x.votes === max ? "leader" : ""}" style="--pct:${pct}%"><span class="fill"></span><span class="num">${i + 1}</span>
        <span class="txt"><span class="title">${esc(x.title)}</span>${x.artist ? `<span class="artist">${esc(x.artist)}</span>` : ""}</span>
        <span class="count">${pct}%<small>${x.votes} vote${x.votes === 1 ? "" : "s"}</small></span></div></li>`;
    }).join("") || `<li class="hint">No songs on the list yet.</li>`;

    $("rReqs").innerHTML = data.requests.map((q) =>
      `<li><span class="who">🎤</span><span class="what song-req">${esc(q.song)}${q.artist ? ` <small>— ${esc(q.artist)}</small>` : ""}</span><span class="when" data-t="${esc(q.created_at)}">${ago(q.created_at)}</span></li>`
    ).join("") || `<li class="muted">No requests yet. Share kyleonkit.github.io/vote/request.html</li>`;
    $("rFeed").innerHTML = data.votes.slice(0, 12).map((v) =>
      `<li><span class="who">${v.voter_name ? esc(v.voter_name) : "Someone"}</span><span class="what">${esc(v.song_title)}${v.change_count ? " <em>(switched)</em>" : ""}</span><span class="when" data-t="${esc(v.changed_at || v.created_at)}">${ago(v.changed_at || v.created_at)}</span></li>`
    ).join("") || `<li class="muted">Nobody yet.</li>`;
  }

  function tick() {
    const s = data && data.state && data.state.show, el = $("timer");
    document.querySelectorAll(".res-feed .when").forEach((n) => { n.textContent = ago(n.dataset.t); });
    if (!s || !s.vote_starts || !s.voting_open) { el.classList.add("hidden"); return; }
    const now = Date.now() + clockOffset, start = new Date(s.vote_starts).getTime(), end = new Date(s.vote_ends).getTime();
    if (now >= end) { el.classList.add("hidden"); return; }
    el.classList.remove("hidden");
    if (now < start) {
      el.classList.add("waiting"); el.classList.remove("soon");
      $("timerLabel").textContent = "Opens in"; $("timerLeft").textContent = fmtLeft(start - now);
      $("timerFill").style.width = "0%"; $("timerSub").textContent = `${fmtDayClock(s.vote_starts)} → ${fmtDayClock(s.vote_ends)}`;
    } else {
      const left = end - now;
      el.classList.remove("waiting"); el.classList.toggle("soon", left < 15 * 60e3);
      $("timerLabel").textContent = "Voting ends in"; $("timerLeft").textContent = fmtLeft(left);
      $("timerFill").style.width = (Math.max(0, left / (end - start)) * 100).toFixed(2) + "%";
      $("timerSub").textContent = `Closes at ${fmtTime(s.vote_ends)}`;
    }
  }
  setInterval(tick, 1000);

  $("toggleVoting").onclick = async () => {
    const s = data && data.state && data.state.show; if (!s || busy) return;
    const turnOn = !s.voting_open;
    if (!confirm(turnOn ? "Turn voting back on?" : "Close voting now? The audience page will show results / closed.")) return;
    busy = true;
    try { await A.saveShow(key, { ...s, voting_open: turnOn }); toast(turnOn ? "Voting is back on" : "Voting closed"); await load(); }
    catch (e) { toast(e.message, true); }
    busy = false;
  };

  // ---------- splash ----------
  let splashDone = false;
  function hideSplash() {
    if (splashDone) return; splashDone = true;
    const sp = $("splash"); if (!sp) return;
    setTimeout(() => { sp.classList.add("gone"); setTimeout(() => sp.remove(), 600); }, 400);
  }
  setTimeout(hideSplash, 4000);

  // ---------- boot ----------
  // Keep #key=… in the address bar on purpose: iPhone "Add to Home Screen" saves the current URL.
  let k = hashKey();
  if (!k) { try { k = localStorage.getItem(KEY_STORE); } catch (e) {} }
  if (k) unlock(k); else showLogin();
})();
