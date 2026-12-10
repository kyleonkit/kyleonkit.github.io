// Run For Covers vote — data layer.
// Real mode: Supabase (Postgres functions in supabase/schema.sql + realtime).
// Demo mode: the same rules, stored in localStorage, synced across tabs.
(function () {
  const cfg = window.R4C_CONFIG || {};
  const DEMO = !cfg.supabaseUrl || !cfg.supabaseAnonKey;

  // ---------- per-device id (one vote per phone) ----------
  const DEV_KEY = "r4c-device";
  function readCookie(n) {
    const m = document.cookie.match(new RegExp("(?:^|; )" + n + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  }
  function newId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }
  function deviceId() {
    let id = null;
    try { id = localStorage.getItem(DEV_KEY); } catch (e) {}
    if (!id) id = readCookie(DEV_KEY);
    if (!id) id = newId();
    try { localStorage.setItem(DEV_KEY, id); } catch (e) {}
    document.cookie = DEV_KEY + "=" + encodeURIComponent(id) + "; max-age=31536000; path=/; SameSite=Lax";
    return id;
  }
  function resetDevice() { // demo helper: "be a different person"
    try { localStorage.removeItem(DEV_KEY); } catch (e) {}
    document.cookie = DEV_KEY + "=; max-age=0; path=/";
    return deviceId();
  }

  // ---------- Supabase backend ----------
  // Free-tier friendly: plain fetch() calls for everything (no 50 KB library on
  // phones), and live websockets only where asked for (big screen + admin).
  // Supabase free plan allows ~200 realtime connections / ~100 msgs/sec, so
  // a packed room of phones polls lightly instead.
  function supabaseBackend() {
    const base = cfg.supabaseUrl.replace(/\/$/, "") + "/rest/v1/rpc/";
    async function rpc(fn, args) {
      const res = await fetch(base + fn, {
        method: "POST",
        headers: { apikey: cfg.supabaseAnonKey, "Content-Type": "application/json" },
        body: JSON.stringify(args || {}),
      });
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) {}
      if (!res.ok) {
        const msg = (data && data.message) || ("HTTP " + res.status);
        throw new Error(/bad_admin_key/.test(msg) ? "bad_admin_key" : msg);
      }
      return data;
    }
    let sb = null;
    function client() {
      if (!sb && window.supabase) sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: false } });
      return sb;
    }
    // opts.realtime: open a websocket (screen/admin only)
    // opts.interval(): ms between polls; called each time so pages can speed up/slow down
    function subscribe(onChange, opts) {
      opts = opts || {};
      let live = false, timer = null, last = 0, pending = null, ch = null, stopped = false;
      const fire = () => { // throttle: at most one refresh per 1.5 s
        const wait = 1500 - (Date.now() - last);
        if (wait <= 0) { last = Date.now(); onChange(); }
        else if (!pending) pending = setTimeout(() => { pending = null; last = Date.now(); onChange(); }, wait);
      };
      const loop = () => {
        if (stopped) return;
        let ms = opts.interval ? opts.interval() : 15000;
        if (live) ms = Math.max(ms, 60000); // websocket is pushing changes; poll is just a safety net
        timer = setTimeout(() => { if (!document.hidden) fire(); loop(); }, ms);
      };
      loop();
      const vis = () => { if (!document.hidden) fire(); };
      document.addEventListener("visibilitychange", vis);
      if (opts.realtime && client()) {
        ch = sb.channel("r4c-" + Math.random().toString(36).slice(2));
        ["tallies", "songs", "shows", "app_state"].forEach((table) =>
          ch.on("postgres_changes", { event: "*", schema: "public", table }, fire));
        ch.subscribe((status) => { live = status === "SUBSCRIBED"; if (live) fire(); });
      }
      return () => { stopped = true; clearTimeout(timer); clearTimeout(pending); document.removeEventListener("visibilitychange", vis); if (ch) sb.removeChannel(ch); };
    }
    return {
      publicState: () => rpc("get_public_state", { p_device: deviceId() }),
      vote: (songId, name, followed) => rpc("cast_vote", { p_song_id: songId, p_device: deviceId(), p_name: name || "", p_followed: !!followed }),
      changeVote: (songId) => rpc("change_vote", { p_song_id: songId, p_device: deviceId() }),
      requestSong: (song, followed, artist) => rpc("request_song", { p_song: song, p_device: deviceId(), p_followed: !!followed, p_artist: artist || "" }),
      subscribe,
      admin: {
        check: (k) => rpc("admin_check", { p_key: k }),
        dashboard: (k, showId) => rpc("admin_dashboard", { p_key: k, p_show_id: showId || null }),
        saveShow: (k, s) => rpc("admin_save_show", {
          p_key: k, p_show_id: s.id, p_name: s.name, p_venue: s.venue, p_show_date: s.show_date || null,
          p_voting_open: s.voting_open, p_one_per_ip: s.one_per_ip, p_require_name: s.require_name,
          p_show_results: s.show_results, p_require_follow: !!s.require_follow,
          p_location: s.location || "", p_vote_start_time: s.vote_start_time || null, p_vote_end_time: s.vote_end_time || null,
        }),
        newShow: (k, s) => rpc("admin_new_show", {
          p_key: k, p_name: s.name, p_venue: s.venue, p_show_date: s.show_date || null, p_copy_songs: !!s.copy_songs,
          p_location: s.location || "", p_vote_start_time: s.vote_start_time || null, p_vote_end_time: s.vote_end_time || null,
        }),
        setCurrent: (k, id) => rpc("admin_set_current_show", { p_key: k, p_show_id: id }),
        deleteShow: (k, id) => rpc("admin_delete_show", { p_key: k, p_show_id: id }),
        addSong: (k, showId, title, artist) => rpc("admin_add_song", { p_key: k, p_show_id: showId, p_title: title, p_artist: artist }),
        updateSong: (k, id, title, artist) => rpc("admin_update_song", { p_key: k, p_song_id: id, p_title: title, p_artist: artist }),
        deleteSong: (k, id) => rpc("admin_delete_song", { p_key: k, p_song_id: id }),
        reorder: (k, ids) => rpc("admin_reorder_songs", { p_key: k, p_ids: ids }),
        deleteVote: (k, id) => rpc("admin_delete_vote", { p_key: k, p_vote_id: id }),
        resetVotes: (k, showId) => rpc("admin_reset_votes", { p_key: k, p_show_id: showId }),
        changeKey: (k, nk) => rpc("admin_change_key", { p_key: k, p_new_key: nk }),
        requests: (k, limit) => rpc("admin_requests", { p_key: k, p_limit: limit || 50 }),
      },
    };
  }

  // ---------- Demo backend (same rules, localStorage) ----------
  function demoBackend() {
    const DB_KEY = "r4c-demo-db";
    const DEMO_ADMIN_KEY = "demo";
    const chan = "BroadcastChannel" in window ? new BroadcastChannel("r4c-demo") : null;
    const listeners = new Set();
    const notify = () => listeners.forEach((f) => setTimeout(f, 0));
    if (chan) chan.onmessage = notify;
    window.addEventListener("storage", (e) => { if (e.key === DB_KEY) notify(); });

    function seed() {
      const today = new Date().toISOString().slice(0, 10);
      const songs = [
        ["Mr. Brightside", "The Killers"], ["Don't Stop Believin'", "Journey"],
        ["Shut Up and Dance", "Walk the Moon"], ["Livin' on a Prayer", "Bon Jovi"],
        ["Wagon Wheel", "Darius Rucker"], ["September", "Earth, Wind & Fire"],
      ].map(([title, artist], i) => ({ id: i + 1, show_id: 1, title, artist, position: i + 1 }));
      return {
        seq: 100, current: 1, key: DEMO_ADMIN_KEY,
        shows: [{ id: 1, name: "Run For Covers Live", venue: "Lansdowne Pub", location: "Boston, MA", show_date: null,
          vote_start_time: "12:00", vote_end_time: "02:00",
          voting_open: true, one_per_ip: false, require_name: false, show_results: "after_vote",
          created_at: new Date().toISOString() }],
        songs, votes: [],
      };
    }
    function load() {
      try { const d = JSON.parse(localStorage.getItem(DB_KEY)); if (d && d.shows) return d; } catch (e) {}
      const d = seed(); save(d, true); return d;
    }
    function save(d, quiet) {
      try { localStorage.setItem(DB_KEY, JSON.stringify(d)); } catch (e) {}
      if (!quiet) { if (chan) chan.postMessage(1); notify(); }
    }
    const DEMO_IP = "127.0.0.1";
    function windowOf(s) {
      if (!s.show_date) return { starts: null, ends: null };
      const at = (t, plusDay) => { const [h, m] = (t || "00:00").split(":").map(Number); const x = new Date(s.show_date + "T00:00:00"); x.setDate(x.getDate() + (plusDay ? 1 : 0)); x.setHours(h, m, 0, 0); return x; };
      const st = s.vote_start_time || "12:00", en = s.vote_end_time || "02:00";
      return { starts: at(st), ends: at(en, en <= st) };
    }
    function statusOf(s) {
      if (!s.voting_open) return "closed";
      const w = windowOf(s); if (!w.starts) return "open";
      const now = new Date(); return now < w.starts ? "not_started" : now >= w.ends ? "closed" : "open";
    }
    const showJson = (d, sid, counts) => {
      const raw = d.shows.find((s) => s.id === sid) || null;
      const w = raw ? windowOf(raw) : {};
      const show = raw ? { ...raw, vote_starts: w.starts && w.starts.toISOString(), vote_ends: w.ends && w.ends.toISOString(), status: statusOf(raw) } : null;
      const songs = d.songs.filter((s) => s.show_id === sid)
        .sort((a, b) => a.position - b.position || a.id - b.id)
        .map((s) => ({ ...s, votes: counts ? d.votes.filter((v) => v.song_id === s.id).length : null }));
      return { server_now: new Date().toISOString(), show, songs, total: counts ? d.votes.filter((v) => v.show_id === sid).length : null };
    };
    const ok = (x) => Promise.resolve(Object.assign({ ok: true }, x));
    const auth = (d, k) => { if (k !== d.key) throw new Error("bad_admin_key"); };
    const wrap = (fn) => (...a) => { try { return Promise.resolve(fn(...a)); } catch (e) { return Promise.reject(e); } };

    return {
      publicState: wrap(() => {
        const d = load(); const sid = d.current;
        const s = d.shows.find((x) => x.id === sid);
        if (!s) return { show: null, songs: [] };
        const mine = d.votes.find((v) => v.show_id === sid && v.device_id === deviceId());
        return Object.assign(showJson(d, sid, s.show_results !== "hidden"), { my_vote: mine ? mine.song_id : null });
      }),
      requestSong: wrap((song, followed, artist) => {
        const d = load(); d.requests = d.requests || [];
        const clean = String(song || "").trim().replace(/\s+/g, " ");
        if (!clean) return { ok: false, error: "song_required" };
        if (clean.length > 120) return { ok: false, error: "too_long" };
        const dev = deviceId(), now = Date.now();
        if (d.requests.some((r) => r.device_id === dev && now - new Date(r.created_at) < 30e3)) return { ok: false, error: "slow_down" };
        const s = d.shows.find((x) => x.id === d.current);
        const cleanArtist = String(artist || "").trim().replace(/\s+/g, " ").slice(0, 80);
        d.requests.push({ id: ++d.seq, show_id: d.current, song: clean, artist: cleanArtist, device_id: dev, tapped_follow: !!followed,
          created_at: new Date().toISOString(), emailed_at: null, venue: s && s.venue, show_date: s && s.show_date });
        save(d); return { ok: true, id: d.seq, song: clean, artist: cleanArtist };
      }),
      vote: wrap((songId, name, followed) => {
        const d = load(); const sid = d.current; const s = d.shows.find((x) => x.id === sid);
        if (!s) return { ok: false, error: "no_show" };
        if (statusOf(s) !== "open") return { ok: false, error: statusOf(s) };
        if (!d.songs.some((x) => x.id === songId && x.show_id === sid)) return { ok: false, error: "bad_song" };
        const nm = (name || "").trim().slice(0, 60);
        if (s.require_name && !nm) return { ok: false, error: "name_required" };
        const dev = deviceId();
        let ex = d.votes.find((v) => v.show_id === sid && v.device_id === dev);
        if (ex) return { ok: false, error: "already_voted", song_id: ex.song_id };
        if (s.one_per_ip) {
          ex = d.votes.find((v) => v.show_id === sid && v.ip === DEMO_IP);
          if (ex) return { ok: false, error: "ip_already_voted", song_id: ex.song_id };
        }
        d.votes.push({ id: ++d.seq, show_id: sid, song_id: songId, device_id: dev, voter_name: nm, ip: DEMO_IP,
          user_agent: navigator.userAgent, created_at: new Date().toISOString(), tapped_follow: !!followed });
        save(d); return { ok: true, song_id: songId };
      }),
      changeVote: wrap((songId) => {
        const d = load(); const sid = d.current; const s = d.shows.find((x) => x.id === sid);
        if (!s) return { ok: false, error: "no_show" };
        if (statusOf(s) !== "open") return { ok: false, error: statusOf(s) };
        if (!d.songs.some((x) => x.id === songId && x.show_id === sid)) return { ok: false, error: "bad_song" };
        const v = d.votes.find((x) => x.show_id === sid && x.device_id === deviceId());
        if (!v) return { ok: false, error: "no_vote" };
        if (v.song_id !== songId) { v.song_id = songId; v.changed_at = new Date().toISOString(); v.change_count = (v.change_count || 0) + 1; save(d); }
        return { ok: true, song_id: songId };
      }),
      subscribe(onChange) {
        listeners.add(onChange);
        return () => listeners.delete(onChange);
      },
      admin: {
        check: wrap((k) => { auth(load(), k); return true; }),
        dashboard: wrap((k, showId) => {
          const d = load(); auth(d, k);
          const sid = showId || d.current;
          const vs = d.votes.filter((v) => v.show_id === sid);
          const songById = Object.fromEntries(d.songs.map((s) => [s.id, s]));
          const times = vs.map((v) => v.created_at).sort();
          return {
            current_show_id: d.current, viewing_show_id: sid,
            state: showJson(d, sid, true),
            shows: d.shows.map((s) => ({ ...s, vote_count: d.votes.filter((v) => v.show_id === s.id).length }))
              .sort((a, b) => (b.show_date || "").localeCompare(a.show_date || "") || b.id - a.id),
            votes: vs.map((v) => ({ ...v, song_title: (songById[v.song_id] || {}).title, song_artist: (songById[v.song_id] || {}).artist }))
              .sort((a, b) => b.created_at.localeCompare(a.created_at)),
            stats: { total: vs.length, unique_ips: new Set(vs.map((v) => v.ip)).size,
              unique_devices: new Set(vs.map((v) => v.device_id)).size,
              named: vs.filter((v) => v.voter_name).length,
              changed: vs.filter((v) => v.change_count > 0).length,
              followed: vs.filter((v) => v.tapped_follow).length,
              first_vote: times[0] || null, last_vote: times[times.length - 1] || null },
          };
        }),
        saveShow: wrap((k, s) => {
          const d = load(); auth(d, k); const sh = d.shows.find((x) => x.id === s.id);
          Object.assign(sh, { name: (s.name || "").trim() || sh.name, venue: (s.venue || "").trim(), show_date: s.show_date || null,
            voting_open: !!s.voting_open, one_per_ip: !!s.one_per_ip, require_name: !!s.require_name, require_follow: !!s.require_follow, show_results: s.show_results,
            location: (s.location || "").trim(), vote_start_time: s.vote_start_time || sh.vote_start_time, vote_end_time: s.vote_end_time || sh.vote_end_time });
          save(d); return { ok: true };
        }),
        newShow: wrap((k, s) => {
          const d = load(); auth(d, k); const old = d.shows.find((x) => x.id === d.current) || {};
          const id = ++d.seq;
          d.shows.push({ id, name: (s.name || "").trim() || "Run For Covers Live", venue: (s.venue || "").trim(),
            location: (s.location || "").trim(), vote_start_time: s.vote_start_time || old.vote_start_time || "12:00",
            vote_end_time: s.vote_end_time || old.vote_end_time || "02:00",
            show_date: s.show_date || null, voting_open: true, one_per_ip: !!old.one_per_ip,
            require_name: !!old.require_name, require_follow: !!old.require_follow, show_results: old.show_results || "after_vote", created_at: new Date().toISOString() });
          if (s.copy_songs) d.songs.filter((x) => x.show_id === d.current).forEach((x) =>
            d.songs.push({ ...x, id: ++d.seq, show_id: id }));
          d.current = id; save(d); return { ok: true, show_id: id };
        }),
        setCurrent: wrap((k, id) => { const d = load(); auth(d, k); d.current = id; save(d); return { ok: true }; }),
        deleteShow: wrap((k, id) => {
          const d = load(); auth(d, k);
          if (id === d.current) return { ok: false, error: "cannot_delete_live_show" };
          d.shows = d.shows.filter((s) => s.id !== id); d.songs = d.songs.filter((s) => s.show_id !== id);
          d.votes = d.votes.filter((v) => v.show_id !== id); save(d); return { ok: true };
        }),
        addSong: wrap((k, showId, title, artist) => {
          const d = load(); auth(d, k);
          if (!(title || "").trim()) return { ok: false, error: "title_required" };
          const pos = Math.max(0, ...d.songs.filter((s) => s.show_id === showId).map((s) => s.position)) + 1;
          const id = ++d.seq;
          d.songs.push({ id, show_id: showId, title: title.trim().slice(0, 120), artist: (artist || "").trim().slice(0, 120), position: pos });
          save(d); return { ok: true, id };
        }),
        updateSong: wrap((k, id, title, artist) => {
          const d = load(); auth(d, k);
          if (!(title || "").trim()) return { ok: false, error: "title_required" };
          Object.assign(d.songs.find((s) => s.id === id), { title: title.trim(), artist: (artist || "").trim() });
          save(d); return { ok: true };
        }),
        deleteSong: wrap((k, id) => {
          const d = load(); auth(d, k);
          d.songs = d.songs.filter((s) => s.id !== id); d.votes = d.votes.filter((v) => v.song_id !== id);
          save(d); return { ok: true };
        }),
        reorder: wrap((k, ids) => {
          const d = load(); auth(d, k);
          ids.forEach((id, i) => { const s = d.songs.find((x) => x.id === id); if (s) s.position = i + 1; });
          save(d); return { ok: true };
        }),
        deleteVote: wrap((k, id) => { const d = load(); auth(d, k); d.votes = d.votes.filter((v) => v.id !== id); save(d); return { ok: true }; }),
        resetVotes: wrap((k, sid) => {
          const d = load(); auth(d, k); const n = d.votes.filter((v) => v.show_id === sid).length;
          d.votes = d.votes.filter((v) => v.show_id !== sid); save(d); return { ok: true, deleted: n };
        }),
        requests: wrap((k, limit) => {
          const d = load(); auth(d, k);
          return (d.requests || []).slice().reverse().slice(0, limit || 50);
        }),
        changeKey: wrap((k, nk) => {
          const d = load(); auth(d, k);
          if (!nk || nk.length < 8) throw new Error("Admin key must be at least 8 characters");
          d.key = nk; save(d); return { ok: true };
        }),
      },
    };
  }

  const backend = DEMO ? demoBackend() : supabaseBackend();
  window.R4C = Object.assign({ demo: DEMO, deviceId, resetDevice }, backend);
})();
