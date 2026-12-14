(() => {
  "use strict";
  const cfg = window.LG_CONFIG || {};
  const EMOJIS = ["🤘", "🔥", "❤️", "👏", "😂", "🎉", "🎮", "⭐", "🍄", "🎸"];   // must match the database's list
  const WORDS = {
    "closed": "The show just closed.",
    "off": "That's switched off right now.",
    "too fast": "Easy! Give it a few seconds.",
    "busy": "Lots of people at once, try again in a moment.",
    "blocked": "This phone can't post to the show.",
    "name": "Pick a name first.",
    "photo": "That picture didn't work, try another.",
  };
  const $ = id => document.getElementById(id);
  const store = {
    get: k => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window: lasts this visit */ } },
  };
  let device = store.get("lgDevice");
  if (!device) {
    device = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
    store.set("lgDevice", device);
  }
  let name = store.get("lgName");
  let show = null, lastId = 0, photo = "", toastTimer = 0, pollTimer = 0;
  const lines = new Map();

  function toast(text) {
    $("toast").textContent = text;
    $("toast").classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $("toast").classList.remove("on"), 2600);
  }

  async function rpc(fn, args) {
    const r = await fetch(cfg.supabaseUrl.replace(/\/$/, "") + "/rest/v1/rpc/" + fn, {
      method: "POST",
      headers: { apikey: cfg.supabaseAnonKey, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    const text = await r.text();
    const data = text ? JSON.parse(text) : null;
    if (!r.ok) throw new Error(data && data.message || "error");
    return data;
  }

  async function send(fn, args) {
    try {
      await rpc(fn, { p_device: device, p_name: name, ...args });
      return true;
    } catch (e) {
      toast(WORDS[e.message] || "Couldn't send, check your signal.");
      if (e.message === "closed" || e.message === "off") poll();
      return false;
    }
  }

  // ── what's on screen ────────────────────────────────────────────────────
  function view() {
    const id = !show || !show.open ? "closed" : !name ? "join" : "live";
    for (const v of ["closed", "join", "live"]) $(v).classList.toggle("on", v === id);
    if (id === "closed") $("closedTitle").textContent = show ? "We're not live right now" : "Checking for the show…";
    if (!show) return;
    $("emojis").classList.toggle("off", !show.emojis_on);
    $("photoRow").classList.toggle("off", !show.photos_on);
    if (!show.photos_on) $("preview").classList.remove("on");
    $("say").classList.toggle("off", !show.chat_on);
    $("chat").classList.toggle("off", !show.chat_on);
    $("myName").textContent = name;
  }

  function chat(data) {
    const box = $("chat");
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    for (const m of data.chat) {
      if (lines.has(m.id)) continue;
      const line = document.createElement("div"), who = document.createElement("b");
      who.textContent = m.name;
      line.append(who, document.createTextNode(m.text));
      box.append(line);
      lines.set(m.id, line);
      lastId = Math.max(lastId, m.id);
    }
    const visible = new Set(data.ids);                       // removed by the band (or scrolled off the server's 30)
    for (const [id, line] of lines) if (!visible.has(id)) { line.remove(); lines.delete(id); }
    if (atEnd) box.scrollTop = box.scrollHeight;
  }

  async function poll() {
    clearTimeout(pollTimer);
    if (document.hidden) return;
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) { show = { open: false }; view(); return; }
    try {
      const data = await rpc("lg_public", { p_after: lastId });
      show = data;
      view();
      chat(data);
    } catch (e) { /* no signal: try again */ }
    pollTimer = setTimeout(poll, show && show.open ? 4000 : 12000);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });

  // ── name ────────────────────────────────────────────────────────────────
  function join() {
    const v = $("name").value.replace(/\s+/g, " ").trim().slice(0, 24);
    if (!v) return toast(WORDS.name);
    name = v;
    store.set("lgName", v);
    view();
  }
  $("joinBtn").onclick = join;
  $("name").addEventListener("keydown", e => { if (e.key === "Enter") join(); });
  $("rename").onclick = () => { $("name").value = name; name = ""; view(); $("name").focus(); };

  // ── emojis: tap as fast as you like, they go out in bunches ─────────────
  const waiting = new Map();
  let flushing = 0;
  async function flush() {
    const next = waiting.entries().next().value;
    if (!next) { flushing = 0; return; }
    const [emoji, n] = next;
    waiting.delete(emoji);
    await send("lg_send_emoji", { p_emoji: emoji, p_n: n });
    flushing = setTimeout(flush, 900);
  }
  for (const emoji of EMOJIS) {
    const b = document.createElement("button");
    b.textContent = emoji;
    b.type = "button";
    b.onclick = () => {
      const r = b.getBoundingClientRect(), pop = document.createElement("span");
      pop.className = "pop";
      pop.textContent = emoji;
      pop.style.left = (r.left + r.width / 2 - 17) + "px";
      pop.style.top = (r.top - 8) + "px";
      document.body.append(pop);
      setTimeout(() => pop.remove(), 950);
      waiting.set(emoji, Math.min(10, (waiting.get(emoji) || 0) + 1));
      if (!flushing) flushing = setTimeout(flush, 250);
    };
    $("emojis").append(b);
  }

  // ── chat ────────────────────────────────────────────────────────────────
  $("say").onsubmit = async e => {
    e.preventDefault();
    const box = $("text"), text = box.value.trim();
    if (!text) return;
    box.value = "";
    if (await send("lg_send_chat", { p_text: text })) poll();
    else box.value = text;
  };

  // ── photos: shrunk on the phone (which also drops location data) ────────
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      let size = 960, quality = .74, data = "";
      for (let i = 0; i < 6; i++) {
        const k = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        data = c.toDataURL("image/jpeg", quality);
        if (data.length < 250000) break;
        size = Math.round(size * .82);
        quality -= .05;
      }
      return data;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  async function picked(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      photo = await shrink(file);
      $("preview").querySelector("img").src = photo;
      $("preview").classList.add("on");
      $("preview").scrollIntoView({ block: "nearest" });
    } catch (err) { toast(WORDS.photo); }
  }
  $("camera").onchange = picked;
  $("library").onchange = picked;
  $("cancelPhoto").onclick = () => { photo = ""; $("preview").classList.remove("on"); };
  $("sendPhoto").onclick = async () => {
    if (!photo) return;
    const button = $("sendPhoto");
    button.disabled = true;
    if (await send("lg_send_photo", { p_photo: photo.slice(photo.indexOf(",") + 1) })) {
      photo = "";
      $("preview").classList.remove("on");
      toast("Your photo is on the way to the screen 🎉");
    }
    button.disabled = false;
  };

  view();
  poll();
})();
