(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const KEY_STORE = "r4c-admin-key";
  const base = location.origin + location.pathname.replace(/admin\.html$/, "");
  const A = R4C.admin;

  let key = null;
  let viewing = null;     // show id being viewed (null = live show)
  let data = null;
  let showDirty = false;  // don't clobber the show form while someone is typing
  let editingSong = null;
  let unsub = null;

  if (R4C.demo) $("demo").classList.remove("hidden");

  // ---------- helpers ----------
  let toastT;
  function toast(msg, isErr) {
    const t = $("toast"); t.textContent = msg; t.classList.toggle("err", !!isErr); t.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2600);
  }
  async function act(fn, okMsg) {
    try {
      const r = await fn();
      if (r && r.ok === false) { toast(errText(r.error), true); return r; }
      if (okMsg) toast(okMsg);
      await load();
      return r;
    } catch (e) {
      if (e.message === "bad_admin_key") return lock("That admin key no longer works.");
      toast(e.message || "Something went wrong", true);
    }
  }
  const errText = (e) => ({
    cannot_delete_live_show: "You can't delete the live show — make another show live first.",
    title_required: "Song needs a title.", no_such_show: "That show doesn't exist.",
  }[e] || e || "Error");
  const fmtDate = (d) => d ? new Date(d + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : "No date";
  const fmtTime = (t) => t ? new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" }) : "–";
  const fmtWhen = (t) => t ? new Date(t).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "–";
  const fmtDT = (t) => t ? new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "–";
  function shortUA(ua) {
    ua = ua || "";
    const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
    const app = /Instagram/.test(ua) ? "Instagram" : /FBAN|FBAV/.test(ua) ? "Facebook" : /SnapChat|Snapchat/.test(ua) ? "Snapchat" : /CriOS|Chrome/.test(ua) ? "Chrome" : /FxiOS|Firefox/.test(ua) ? "Firefox" : /Safari/.test(ua) ? "Safari" : "";
    return [os, app].filter(Boolean).join(" · ") || "Unknown";
  }

  // ---------- auth ----------
  function readHashKey() {
    const m = location.hash.match(/key=([^&]+)/);
    if (!m) return null;
    const k = decodeURIComponent(m[1]);
    history.replaceState(null, "", location.pathname + location.search); // hide the key from the address bar
    return k;
  }
  async function tryKey(k) {
    try { await A.check(k); return true; } catch (e) { return false; }
  }
  function lock(msg) {
    key = null;
    try { localStorage.removeItem(KEY_STORE); } catch (e) {}
    if (unsub) { unsub(); unsub = null; }
    $("app").classList.add("hidden"); $("login").classList.remove("hidden");
    $("loginErr").textContent = msg || "";
  }
  async function unlock(k) {
    if (!(await tryKey(k))) { lock("Wrong admin key."); return; }
    key = k;
    try { localStorage.setItem(KEY_STORE, k); } catch (e) {}
    $("login").classList.add("hidden"); $("app").classList.remove("hidden");
    await load();
    if (!unsub) unsub = R4C.subscribe(load, { realtime: true, interval: () => 10000 });
  }
  $("loginForm").addEventListener("submit", (e) => { e.preventDefault(); unlock($("keyIn").value.trim()); });
  $("logout").onclick = () => lock("Locked. Use the admin link or key to get back in.");

  // ---------- load + render ----------
  let loading = false, again = false;
  async function load() {
    if (!key) return;
    if (loading) { again = true; return; }
    loading = true;
    try {
      data = await A.dashboard(key, viewing);
      render();
    } catch (e) {
      if (e.message === "bad_admin_key") lock("That admin key no longer works.");
      else console.error(e);
    }
    loading = false;
    if (again) { again = false; load(); }
  }

  function render() {
    const st = data.state || { show: null, songs: [], total: 0 };
    const s = st.show;
    const isLive = s && s.id === data.current_show_id;

    // show picker
    $("showPick").innerHTML = data.shows.map((x) =>
      `<option value="${x.id}" ${s && x.id === s.id ? "selected" : ""}>${x.id === data.current_show_id ? "● LIVE — " : ""}${esc(x.name)} · ${esc(fmtDate(x.show_date))} (${x.vote_count})</option>`).join("");

    $("liveBanner").innerHTML = s && !isLive
      ? `<div class="live-banner"><span>You're looking at a past show. The audience sees the live show.</span><button class="btn small" id="backLive" type="button">Back to live show</button></div>` : "";
    const back = $("backLive"); if (back) back.onclick = () => { viewing = null; showDirty = false; load(); };

    // show form
    const stText = { open: "voting open", not_started: "opens " + fmtWhen(s.vote_starts), closed: "voting closed" }[s.status] || "";
    $("livePill").textContent = isLive ? `Live · ${stText}` : "Not live";
    $("livePill").className = "pill" + (isLive && s.status === "open" ? " on" : "");
    $("windowText").textContent = s.vote_starts
      ? `Voting window: ${fmtWhen(s.vote_starts)} → ${fmtWhen(s.vote_ends)} (Eastern). If the end time is earlier than the start, it ends the next morning.`
      : "No show date set, so there's no time window — the Voting switch alone decides. Times are Eastern.";
    if (s && !showDirty) {
      $("fName").value = s.name || ""; $("fVenue").value = s.venue || ""; $("fDate").value = s.show_date || "";
      $("fLoc").value = s.location || ""; $("fStart").value = s.vote_start_time || "12:00"; $("fEnd").value = s.vote_end_time || "02:00";
      $("fOpen").checked = !!s.voting_open; $("fReq").checked = !!s.require_name; $("fFollow").checked = !!s.require_follow; $("fIp").checked = !!s.one_per_ip;
      $("fResults").value = s.show_results;
    }
    $("makeLive").classList.toggle("hidden", !!isLive);
    $("delShow").classList.toggle("hidden", !!isLive);

    // songs editor
    if (editingSong == null) {
      $("songCount").textContent = `${st.songs.length} song${st.songs.length === 1 ? "" : "s"}`;
      $("songList").innerHTML = st.songs.length ? st.songs.map((x, i) => `
        <li class="aitem" data-id="${x.id}">
          <span class="txt"><span class="t">${esc(x.title)}</span>${x.artist ? `<span class="a">${esc(x.artist)}</span>` : ""}</span>
          <span class="v" title="votes">${x.votes}</span>
          <button class="ib" data-act="up" ${i === 0 ? "disabled" : ""} title="Move up" aria-label="Move up" type="button">↑</button>
          <button class="ib" data-act="down" ${i === st.songs.length - 1 ? "disabled" : ""} title="Move down" aria-label="Move down" type="button">↓</button>
          <button class="ib" data-act="edit" title="Edit" aria-label="Edit" type="button">✎</button>
          <button class="ib del" data-act="del" title="Remove" aria-label="Remove" type="button">✕</button>
        </li>`).join("") : `<li class="hint">No songs yet — add some below.</li>`;
    }

    // stats
    const S = data.stats || {};
    const leader = st.songs.slice().sort((a, b) => b.votes - a.votes)[0];
    const dupIps = S.total - S.unique_ips;
    $("stats").innerHTML = `
      <div class="stat y"><div class="n">${S.total || 0}</div><div class="l">Total votes</div></div>
      <div class="stat g"><div class="n">${S.unique_devices || 0}</div><div class="l">Phones</div></div>
      <div class="stat"><div class="n">${S.unique_ips || 0}</div><div class="l">Unique IPs</div></div>
      <div class="stat p"><div class="n">${S.named || 0}</div><div class="l">Gave a name</div></div>
      <div class="stat"><div class="n">${S.changed || 0}</div><div class="l">Changed vote</div></div>
      <div class="stat p"><div class="n">${S.followed || 0}</div><div class="l">Tapped follow</div></div>
      <div class="stat"><div class="n" style="font-size:18px">${leader && leader.votes ? esc(leader.title) : "–"}</div><div class="l">Leading</div></div>
      <div class="stat"><div class="n" style="font-size:16px">${fmtTime(S.first_vote)}<br>${fmtTime(S.last_vote)}</div><div class="l">First / last vote</div></div>`;

    // result bars
    const total = st.total || 0, max = Math.max(0, ...st.songs.map((x) => x.votes));
    $("resultBars").innerHTML = st.songs.slice().sort((a, b) => b.votes - a.votes || a.position - b.position).map((x, i) => {
      const pct = total ? Math.round((x.votes / total) * 100) : 0;
      return `<li><div class="song ${max && x.votes === max ? "leader" : ""}" style="--pct:${pct}%"><span class="fill"></span><span class="num">${i + 1}</span>
        <span class="txt"><span class="title">${esc(x.title)}</span>${x.artist ? `<span class="artist">${esc(x.artist)}</span>` : ""}</span>
        <span class="count">${pct}%<small>${x.votes} vote${x.votes === 1 ? "" : "s"}</small></span></div></li>`;
    }).join("") || `<li class="hint">No songs.</li>`;

    renderTimeline();
    renderVoters();

    // share
    $("pubUrl").value = base;
    $("openPub").href = base;
    $("openScreen").href = base + "?screen";
    $("adminUrl").value = base + "admin.html#key=" + encodeURIComponent(key);
    $("openResults").href = base + "results.html#key=" + encodeURIComponent(key);
    if (!$("qr").dataset.done) {
      try {
        const qr = qrcode(0, "M"); qr.addData(base); qr.make();
        $("qr").innerHTML = qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true });
        $("qr").dataset.done = "1";
      } catch (e) { $("qr").textContent = "QR library didn't load"; }
    }
  }

  function renderTimeline() {
    const vs = data.votes.map((v) => new Date(v.created_at).getTime()).sort((a, b) => a - b);
    const el = $("timeline");
    if (!vs.length) { el.innerHTML = `<span class="hint" style="align-self:center;margin:auto">No votes yet.</span>`; el.nextElementSibling?.classList?.contains("timeline-l") && el.nextElementSibling.remove(); return; }
    const start = vs[0], end = Math.max(vs[vs.length - 1], start + 60000);
    const span = end - start;
    const step = [60e3, 120e3, 300e3, 600e3, 900e3, 1800e3, 3600e3].find((m) => span / m <= 40) || 3600e3;
    const n = Math.floor(span / step) + 1;
    const bins = new Array(n).fill(0);
    vs.forEach((t) => bins[Math.min(n - 1, Math.floor((t - start) / step))]++);
    const max = Math.max(...bins);
    el.innerHTML = bins.map((b, i) => `<div class="b" style="height:${(b / max) * 100}%" title="${fmtTime(start + i * step)} — ${b} vote${b === 1 ? "" : "s"}"></div>`).join("");
    let lab = el.nextElementSibling;
    if (!lab || !lab.classList.contains("timeline-l")) { lab = document.createElement("div"); lab.className = "timeline-l"; el.after(lab); }
    lab.innerHTML = `<span>${fmtTime(start)}</span><span>${step / 60e3}-min buckets</span><span>${fmtTime(end)}</span>`;
  }

  function renderVoters() {
    const q = $("vSearch").value.trim().toLowerCase();
    const ipCount = {};
    data.votes.forEach((v) => { if (v.ip) ipCount[v.ip] = (ipCount[v.ip] || 0) + 1; });
    const rows = data.votes.filter((v) => !q || [v.voter_name, v.song_title, v.song_artist, v.ip, shortUA(v.user_agent)].join(" ").toLowerCase().includes(q));
    $("voteRows").innerHTML = rows.length ? rows.map((v) => `
      <tr>
        <td class="nw">${fmtDT(v.created_at)}</td>
        <td>${v.voter_name ? esc(v.voter_name) : `<span class="muted">—</span>`}${v.tapped_follow ? `<small class="ig-tag">tapped follow</small>` : ""}</td>
        <td>${esc(v.song_title)}${v.song_artist ? `<small>${esc(v.song_artist)}</small>` : ""}${v.change_count ? `<small class="dup" title="Last changed ${fmtDT(v.changed_at)}">changed ×${v.change_count}</small>` : ""}</td>
        <td class="nw">${esc(v.ip || "?")}${ipCount[v.ip] > 1 ? ` <span class="dup" title="${ipCount[v.ip]} votes from this IP (often just shared Wi-Fi)">×${ipCount[v.ip]}</span>` : ""}</td>
        <td class="nw">${esc(shortUA(v.user_agent))}<small>${esc((v.device_id || "").slice(0, 8))}</small></td>
        <td><button class="ib del" data-vote="${v.id}" title="Remove this vote" aria-label="Remove this vote" type="button">✕</button></td>
      </tr>`).join("") : `<tr><td class="empty" colspan="6">${data.votes.length ? "No matches." : "No votes yet."}</td></tr>`;
  }

  // ---------- show form ----------
  ["fName", "fVenue", "fLoc", "fDate", "fStart", "fEnd", "fOpen", "fReq", "fFollow", "fIp", "fResults"].forEach((id) =>
    $(id).addEventListener("input", () => { showDirty = true; $("savedMsg").textContent = "Unsaved changes"; }));
  $("saveShow").onclick = async () => {
    const s = data.state.show;
    await act(() => A.saveShow(key, {
      id: s.id, name: $("fName").value, venue: $("fVenue").value, show_date: $("fDate").value || null,
      location: $("fLoc").value, vote_start_time: $("fStart").value || "12:00", vote_end_time: $("fEnd").value || "02:00",
      voting_open: $("fOpen").checked, require_name: $("fReq").checked, one_per_ip: $("fIp").checked,
      show_results: $("fResults").value, require_follow: $("fFollow").checked,
    }), "Show saved");
    showDirty = false; $("savedMsg").textContent = ""; load();
  };
  // quick toggle for voting open saves immediately (most-used switch at a gig)
  $("fOpen").addEventListener("change", () => $("saveShow").click());
  $("showPick").onchange = () => { viewing = Number($("showPick").value); showDirty = false; editingSong = null; load(); };
  $("makeLive").onclick = () => {
    const s = data.state.show;
    if (confirm(`Make "${s.name}" the live show? The audience page switches to it right away.`))
      act(() => A.setCurrent(key, s.id), "Now live").then(() => { viewing = null; load(); });
  };
  $("delShow").onclick = () => {
    const s = data.state.show;
    if (confirm(`Delete "${s.name}" and all ${data.stats.total} of its votes? This can't be undone.`))
      act(() => A.deleteShow(key, s.id), "Show deleted").then(() => { viewing = null; load(); });
  };
  $("newShowBtn").onclick = () => {
    $("nName").value = ""; $("nVenue").value = ""; $("nLoc").value = ""; $("nDate").value = new Date().toLocaleDateString("en-CA"); $("nCopy").checked = true;
    const cs = data.state && data.state.show; $("nStart").value = (cs && cs.vote_start_time) || "12:00"; $("nEnd").value = (cs && cs.vote_end_time) || "02:00";
    $("newShowDlg").showModal();
  };
  $("newShowForm").addEventListener("submit", (e) => {
    if (e.submitter && e.submitter.value === "go") {
      act(() => A.newShow(key, { name: $("nName").value, venue: $("nVenue").value, location: $("nLoc").value, show_date: $("nDate").value || null, copy_songs: $("nCopy").checked, vote_start_time: $("nStart").value || "12:00", vote_end_time: $("nEnd").value || "02:00" }), "New show is live!")
        .then(() => { viewing = null; showDirty = false; load(); });
    }
  });

  // ---------- songs ----------
  const showId = () => data.state.show.id;
  $("addForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const t = $("aTitle").value.trim(); if (!t) return;
    await act(() => A.addSong(key, showId(), t, $("aArtist").value.trim()), "Song added");
    $("aTitle").value = ""; $("aArtist").value = ""; $("aTitle").focus();
  });
  $("bulkAdd").onclick = async () => {
    const lines = $("bulk").value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    for (const l of lines) {
      const m = l.split(/\s+[-–—]\s+|\t/);
      try { await A.addSong(key, showId(), m[0].trim(), (m[1] || "").trim()); } catch (e) { toast(e.message, true); break; }
    }
    $("bulk").value = ""; toast(`Added ${lines.length} songs`); load();
  };
  $("songList").addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-act]"); if (!b) return;
    const li = b.closest("li"); const id = Number(li.dataset.id);
    const songs = data.state.songs; const i = songs.findIndex((x) => x.id === id); const song = songs[i];
    const act_ = b.dataset.act;
    if (act_ === "up" || act_ === "down") {
      const ids = songs.map((x) => x.id); const j = act_ === "up" ? i - 1 : i + 1;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      act(() => A.reorder(key, ids));
    } else if (act_ === "del") {
      const msg = song.votes ? `Remove "${song.title}"? Its ${song.votes} vote(s) will be deleted too.` : `Remove "${song.title}"?`;
      if (confirm(msg)) act(() => A.deleteSong(key, id), "Song removed");
    } else if (act_ === "edit") {
      editingSong = id;
      li.innerHTML = `<div class="edit"><input class="input" data-f="t" value="${esc(song.title)}" maxlength="120"><input class="input" data-f="a" value="${esc(song.artist)}" placeholder="Artist" maxlength="120"></div>
        <button class="ib" data-act="save" title="Save" aria-label="Save" type="button">✓</button><button class="ib" data-act="cancel" title="Cancel" aria-label="Cancel" type="button">↩</button>`;
      li.querySelector("input").focus();
    } else if (act_ === "save") {
      const t = li.querySelector('[data-f="t"]').value, a = li.querySelector('[data-f="a"]').value;
      editingSong = null; act(() => A.updateSong(key, id, t, a), "Song updated");
    } else if (act_ === "cancel") {
      editingSong = null; render();
    }
  });
  $("songList").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches(".edit input")) e.target.closest("li").querySelector('[data-act="save"]').click();
    if (e.key === "Escape" && e.target.matches(".edit input")) { editingSong = null; render(); }
  });

  // ---------- voters ----------
  $("vSearch").addEventListener("input", renderVoters);
  $("voteRows").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-vote]"); if (!b) return;
    if (confirm("Remove this vote?")) act(() => A.deleteVote(key, Number(b.dataset.vote)), "Vote removed");
  });
  $("resetVotes").onclick = () => {
    const s = data.state.show;
    if (confirm(`Delete ALL ${data.stats.total} votes for "${s.name}"? Songs stay. This can't be undone.`))
      act(() => A.resetVotes(key, s.id), "Votes reset");
  };
  $("csv").onclick = () => {
    const s = data.state.show;
    const q = (x) => `"${String(x ?? "").replace(/"/g, '""')}"`;
    const lines = [["time", "name", "song", "artist", "times_changed", "last_changed", "tapped_follow", "ip", "device_id", "device", "user_agent"].join(",")]
      .concat(data.votes.slice().reverse().map((v) => [v.created_at, v.voter_name, v.song_title, v.song_artist, v.change_count || 0, v.changed_at || "", v.tapped_follow ? "yes" : "", v.ip, v.device_id, shortUA(v.user_agent), v.user_agent].map(q).join(",")));
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `r4c-votes-${(s.show_date || "show")}-${(s.name || "").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // ---------- share ----------
  document.querySelectorAll("[data-copy]").forEach((b) => b.onclick = async () => {
    const v = $(b.dataset.copy).value;
    try { await navigator.clipboard.writeText(v); toast("Copied"); } catch (e) { $(b.dataset.copy).select(); toast("Press Ctrl+C to copy"); }
  });
  $("dlQr").onclick = () => {
    const svg = $("qr").querySelector("svg"); if (!svg) return;
    const img = new Image();
    const src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
    img.onload = () => {
      const c = document.createElement("canvas"); const size = 1200, pad = 80;
      c.width = c.height = size; const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, size, size); g.drawImage(img, pad, pad, size - pad * 2, size - pad * 2);
      const a = document.createElement("a"); a.download = "r4c-vote-qr.png"; a.href = c.toDataURL("image/png"); a.click();
    };
    img.src = src;
  };
  $("changeKey").onclick = async () => {
    const nk = $("newKey").value.trim();
    if (nk.length < 8) return toast("Key must be at least 8 characters", true);
    if (!confirm("Change the admin key? Old admin links stop working.")) return;
    try {
      const r = await A.changeKey(key, nk);
      if (r && r.ok) { key = nk; localStorage.setItem(KEY_STORE, nk); $("newKey").value = ""; toast("Admin key changed — copy the new admin link"); load(); }
    } catch (e) { toast(e.message, true); }
  };

  // ---------- boot ----------
  const k = readHashKey() || (() => { try { return localStorage.getItem(KEY_STORE); } catch (e) { return null; } })();
  if (k) unlock(k); else lock();
})();
