// app.js — the pocket JARVIS: ties the voice session, audio, sphere and cards together.
import { LiveSession, DEFAULT_MODEL } from "./session.js";
import { Audio } from "./audio.js";
import { Sphere } from "./sphere.js";
import { TOOL_DECLS, handleTool, buildPrompt } from "./tools.js";

const $ = (id) => document.getElementById(id);

// ── storage (may be unavailable: private mode) ──────────────────────────────
const store = {
  get(k, d) { try { const v = localStorage.getItem("jb_" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("jb_" + k, JSON.stringify(v)); } catch {} },
};
const cfg = {
  key: store.get("key", ""),
  name: store.get("name", ""),
  voice: store.get("voice", "Charon"),
  duplex: store.get("duplex", false),
  model: store.get("model", DEFAULT_MODEL),
};
const memory = {
  list: store.get("memory", []),
  add(f) { f = String(f || "").trim(); if (f && !this.list.includes(f)) { this.list.push(f); this.list = this.list.slice(-60); store.set("memory", this.list); renderMemory(); } },
  remove(i) { this.list.splice(i, 1); store.set("memory", this.list); renderMemory(); },
};
let transcript = store.get("transcript", []);   // [{w:"u"|"j", t}]
let resumeHandle = store.get("handle", null);

// ── state ────────────────────────────────────────────────────────────────────
const audio = new Audio();
const sphere = new Sphere($("sphere"));
let session = null;
let running = false;            // user woke him up and has not stopped
let muted = false;
let suppress = false;           // drop the rest of a reply the user cut off
let userLine = "", jarvisLine = "";
let thinkingSince = 0;
let reconnecting = false;
let pendingTexts = [];          // results waiting for a live session
let wakeLock = null;

function setStatus(t) { $("status").textContent = t; }
function setConn(on, label) { $("conn").classList.toggle("on", on); $("conn").querySelector("span").textContent = label; }

// ── transcript ───────────────────────────────────────────────────────────────
function renderLog() {
  const el = $("log");
  const rows = transcript.slice(-8).map((l) => `<p class="${l.w}"></p>`);
  el.innerHTML = rows.join("");
  [...el.children].forEach((p, i) => { p.textContent = transcript.slice(-8)[i].t; });
  if (userLine) { const p = document.createElement("p"); p.className = "u"; p.textContent = userLine; el.append(p); }
  if (jarvisLine) { const p = document.createElement("p"); p.className = "j"; p.textContent = jarvisLine; el.append(p); }
  el.scrollTop = el.scrollHeight;
}
function commit(w, t) {
  t = t.replace(/\s+/g, " ").trim();
  if (!t) return;
  transcript.push({ w, t });
  transcript = transcript.slice(-40);
  store.set("transcript", transcript);
}
const recentText = () => transcript.slice(-12).map((l) => (l.w === "u" ? "Usuário: " : "Jarvis: ") + l.t).join("\n");

// ── cards ────────────────────────────────────────────────────────────────────
function showCard(c) {
  const el = document.createElement("div");
  el.className = "card";
  el.innerHTML = `<button class="x" aria-label="Fechar">×</button><h3></h3><pre></pre><a class="go"></a>`;
  el.querySelector("h3").textContent = c.title;
  el.querySelector("pre").textContent = c.body || "";
  const go = el.querySelector(".go");
  go.textContent = c.button;
  go.href = c.url;
  if (c.url.startsWith("http")) { go.target = "_blank"; go.rel = "noopener"; }
  el.querySelector(".x").onclick = () => el.remove();
  if (c.read) {
    go.addEventListener("click", () => setTimeout(() => turnIntoPaste(el, c.read), 400));
  } else {
    go.addEventListener("click", () => setTimeout(() => el.remove(), 1500));
  }
  $("cards").prepend(el);
  while ($("cards").children.length > 3) $("cards").lastElementChild.remove();
  if (c.auto) autoRun(el, c.url);
}

const plain = (s) => " " + s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim() + " ";

// The user's latest words, and what Jarvis said just before them.
function lastExchange() {
  let i = transcript.length - 1, user = userLine.trim();
  if (!user) { while (i >= 0 && transcript[i].w !== "u") i--; user = i >= 0 ? transcript[i].t : ""; i--; }
  while (i >= 0 && transcript[i].w !== "j") i--;
  return { user, jarvis: i >= 0 ? transcript[i].t : "" };
}

// A short, clear spoken yes, right after Jarvis asked whether to send.
// The first request ("manda pro meu primo...") never counts as the yes.
function heardYes() {
  const { user, jarvis } = lastExchange();
  const u = plain(user), j = plain(jarvis);
  if (!/ (envi|mand)/.test(j)) return false;                 // Jarvis did not ask about sending
  if (u.trim().split(" ").length > 6) return false;          // a yes is short
  if (/ (nao|espera|cancela|para|pera|muda|troca) /.test(u)) return false;
  return / (sim|pode|manda|envia|enviar|confirmo|confirma|isso|ok|beleza|claro|vai|positivo|bora|certo) /.test(u);
}

// Runs the Shortcut once Jarvis has finished saying "enviando" (at most ~5 s).
function autoRun(el, url) {
  const pre = el.querySelector("pre");
  pre.textContent += "\n\nEnviando pelo atalho…";
  const t0 = performance.now();
  const tick = () => {
    const waited = performance.now() - t0;
    if (waited < 700 || (audio.speaking && waited < 5000)) return setTimeout(tick, 200);
    location.href = url;
    // if iOS did not open Shortcuts, the button is still there to tap
    setTimeout(() => { if (!document.hidden) pre.textContent = pre.textContent.replace("Enviando pelo atalho…", "Se não abriu sozinho, toque em Enviar agora."); else setTimeout(() => el.remove(), 1500); }, 2500);
  };
  setTimeout(tick, 200);
}

function turnIntoPaste(el, kind) {
  const label = kind === "agenda" ? "da agenda" : "das notas";
  el.querySelector("pre").textContent = "Depois que o atalho copiar o resultado, toque abaixo.";
  const go = el.querySelector(".go");
  const btn = document.createElement("button");
  btn.className = "go";
  btn.textContent = "Colar resultado";
  go.replaceWith(btn);
  btn.onclick = async () => {
    let text = "";
    try { text = await navigator.clipboard.readText(); } catch {}
    if (!text) {
      // clipboard refused: let the user paste by hand
      if (!el.querySelector("textarea")) {
        const ta = document.createElement("textarea");
        ta.placeholder = "Toque e segure aqui → Colar";
        btn.before(ta);
        btn.textContent = "Enviar ao Jarvis";
        ta.focus();
        return;
      }
      text = el.querySelector("textarea").value;
    }
    text = text.trim() || "(nada encontrado)";
    sendText(`[Resultado ${label}]: ${text}`, true);
    el.remove();
  };
}

// ── the session ─────────────────────────────────────────────────────────────
async function connect() {
  if (!cfg.key) { openSettings("Cole a sua chave do Gemini para começar."); return false; }
  setConn(false, "conectando…");
  const make = (handle) => new LiveSession({
    key: cfg.key, model: cfg.model, voice: cfg.voice, tools: TOOL_DECLS, resumeHandle: handle,
    system: buildPrompt({ userName: cfg.name, memory: memory.list, recent: handle ? "" : recentText() }),
  });
  let s = make(resumeHandle);
  try {
    await s.connect();
  } catch (e) {
    if (resumeHandle) {                       // old handle expired: start fresh with the recent lines
      resumeHandle = null; store.set("handle", null);
      s = make(null);
      try { await s.connect(); } catch (e2) { return failed(e2); }
    } else return failed(e);
  }
  session = s;
  wire(s);
  setConn(true, "conectado");
  for (const t of pendingTexts.splice(0)) s.sendText(t);
  return true;
}

function failed(e) {
  setConn(false, "sem conexão");
  setStatus(e.message);
  if (/chave|1008|API key|permission/i.test(e.message)) openSettings(e.message);
  return false;
}

function wire(s) {
  s.onHandle = (h) => { resumeHandle = h; store.set("handle", h); };
  s.onAudio = (pcm) => {
    if (suppress || s !== session) return;
    audio.play(pcm);
    thinkingSince = 0;
  };
  s.onUserText = (t) => { userLine += t; thinkingSince = thinkingSince || performance.now(); renderLog(); };
  s.onModelText = (t) => {
    if (userLine) { commit("u", userLine); userLine = ""; }
    if (!suppress) { jarvisLine += t; renderLog(); }
  };
  s.onTurnDone = () => {
    if (userLine) { commit("u", userLine); userLine = ""; }
    if (jarvisLine) { commit("j", jarvisLine); jarvisLine = ""; }
    suppress = false; thinkingSince = 0;
    renderLog();
  };
  s.onInterrupted = () => audio.stopPlayback();
  s.onToolCall = async ({ id, name, args }) => {
    let { result, card } = handleTool(name, args, memory);
    // the transcript of the user's "sim" can arrive just after the call
    if (card?.auto === "voz" && !userLine.trim()) await new Promise((r) => setTimeout(r, 800));
    if (card?.auto === "voz" && !heardYes()) {
      // the model called it without a clear spoken yes: never send on its own
      card = null;
      result = "NÃO ENVIADO: o usuário ainda não disse sim. Leia para quem vai e a mensagem, pergunte \"posso enviar?\" e só chame de novo depois da resposta dele.";
    }
    s.sendToolResult(id, name, result);
    if (card) showCard(card);
  };
  s.onGoAway = () => reconnect();
  s.onClose = () => { if (s === session) { session = null; setConn(false, "desconectado"); if (running && !document.hidden) reconnect(); } };
}

async function reconnect() {
  if (reconnecting || !running) return;
  reconnecting = true;
  try { session?.close(); } catch {}
  session = null;
  for (let i = 0; i < 5 && running; i++) {
    if (await connect()) break;
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  reconnecting = false;
}

function sendText(t, queueIfOffline = false) {
  t = t.trim();
  if (!t) return;
  if (session?.ready) {
    session.sendText(t);
    if (!t.startsWith("[Resultado")) { commit("u", t); renderLog(); }
    thinkingSince = performance.now();
  } else if (queueIfOffline) {
    pendingTexts.push(t);
    if (running) reconnect();
  } else {
    setStatus("ainda não conectado");
  }
}

// ── wake / sleep ─────────────────────────────────────────────────────────────
async function wake() {
  if (running) return;
  if (!cfg.key) { openSettings("Cole a sua chave do Gemini para começar."); return; }
  $("wake").style.display = "none";
  setStatus("ligando o microfone…");
  try {
    await audio.start();
  } catch (e) {
    $("wake").style.display = "";
    setStatus("Sem acesso ao microfone. Permita em Ajustes → Safari → Microfone.");
    return;
  }
  audio.onChunk = (chunk) => {
    if (!session?.ready || muted) return;
    if (!cfg.duplex && audio.speaking) return;      // don't hear his own voice
    session.sendAudio(chunk);
  };
  running = true;
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
  if (!(await connect())) { running = false; await audio.stop(); $("wake").style.display = ""; }
}

// a tap on the sphere: interrupt him if he is talking
function tapSphere() {
  if (!running) return wake();
  if (audio.speaking) {
    audio.stopPlayback();
    suppress = true;
    if (jarvisLine) { commit("j", jarvisLine + " …"); jarvisLine = ""; renderLog(); }
  } else if (audio.ctx?.state !== "running") {
    audio.ctx?.resume();
  }
}

document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !running) return;
  try { await audio.ctx?.resume(); } catch {}
  if (audio.ctx && audio.ctx.state !== "running") setStatus("toque na esfera para continuar");
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
  if (!session?.ready) reconnect();
});

// ── settings ─────────────────────────────────────────────────────────────────
function renderMemory() {
  const ul = $("mem");
  ul.innerHTML = "";
  if (!memory.list.length) { const li = document.createElement("li"); li.textContent = "Nada guardado ainda."; li.style.color = "var(--dim)"; ul.append(li); return; }
  memory.list.forEach((m, i) => {
    const li = document.createElement("li");
    const span = document.createElement("span"); span.textContent = m;
    const b = document.createElement("button"); b.textContent = "apagar"; b.onclick = () => memory.remove(i);
    li.append(span, b); ul.append(li);
  });
}
function openSettings(err = "") {
  $("key").value = cfg.key; $("uname").value = cfg.name; $("voice").value = cfg.voice;
  $("duplex").checked = cfg.duplex; $("model").value = cfg.model; $("err").textContent = err;
  renderMemory();
  $("settings").classList.add("open");
}
$("gear").onclick = () => openSettings();
$("close1").onclick = () => $("settings").classList.remove("open");
$("help").onclick = () => { $("settings").classList.remove("open"); $("guide").classList.add("open"); };
$("close2").onclick = () => $("guide").classList.remove("open");
$("clear").onclick = () => { transcript = []; store.set("transcript", []); resumeHandle = null; store.set("handle", null); renderLog(); if (running) reconnect(); };
$("save").onclick = () => {
  const changed = cfg.key !== $("key").value.trim() || cfg.voice !== $("voice").value || cfg.model !== $("model").value.trim();
  cfg.key = $("key").value.trim(); cfg.name = $("uname").value.trim(); cfg.voice = $("voice").value;
  cfg.duplex = $("duplex").checked; cfg.model = $("model").value.trim() || DEFAULT_MODEL;
  for (const k of Object.keys(cfg)) store.set(k, cfg[k]);
  $("settings").classList.remove("open");
  if (changed && running) { resumeHandle = null; store.set("handle", null); reconnect(); }
};

// ── controls ─────────────────────────────────────────────────────────────────
$("wake").onclick = wake;
$("sphere").addEventListener("click", tapSphere);
$("mic").onclick = () => { muted = !muted; $("mic").classList.toggle("muted", muted); $("mic").setAttribute("aria-label", muted ? "Ligar microfone" : "Silenciar microfone"); };
$("f").addEventListener("submit", (e) => { e.preventDefault(); const t = $("txt").value; $("txt").value = ""; if (!running) { wake().then(() => sendText(t, true)); } else sendText(t, true); });

// ── drawing ─────────────────────────────────────────────────────────────────
const cv = $("sphere");
function fit() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(cv.clientWidth * dpr);
  cv.height = Math.round(cv.clientHeight * dpr);
}
new ResizeObserver(fit).observe(cv);
let last = performance.now();
function frame(now) {
  const dt = (now - last) / 1000; last = now;
  const lv = audio.levels();
  let st = "off";
  if (running) {
    if (audio.speaking) st = "speaking";
    else if (thinkingSince && now - thinkingSince > 300) st = "thinking";
    else st = "listening";
  }
  sphere.state = st;
  sphere.level = st === "speaking" ? lv.out : st === "listening" && !muted ? lv.mic * 0.6 : 0;
  if (running) setStatus(muted ? "microfone mudo" : { speaking: "falando — toque para interromper", thinking: "pensando…", listening: "ouvindo" }[st]);
  sphere.step(dt);
  const dpr = cv.width / Math.max(1, cv.clientWidth);
  const R = Math.min(cv.width * 0.38, cv.height * 0.33);
  sphere.draw(cv.width / 2, cv.height * 0.44, R, "J.A.R.V.I.S");
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
renderLog();
if (!cfg.key) setStatus("toque na engrenagem e cole a sua chave do Gemini");
