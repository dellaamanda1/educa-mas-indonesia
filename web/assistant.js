import {$, $$, api, esc, icon, icons, pageHead} from "./ui.js";

const SUGGESTIONS = [
  "Saya pengguna baru, mulai dari mana?",
  "Bagaimana cara menjalankan analisis?",
  "Apa arti klaster Layak, Cukup, Prioritas?",
  "Jelaskan halaman yang sedang saya buka",
];
const GREETING = "Halo! 👋 Saya asisten AI EDUCA-MAS. Bingung memakai website ini? Tanyakan saja, " +
  "misalnya cara menjalankan analisis, arti menu tertentu, atau arti angka di halaman ini.";
const STORAGE_KEY = "educa-mas-chat";

// Riwayat dipakai bersama oleh halaman Asisten AI dan widget chat melayang,
// dan disimpan di browser agar tidak hilang saat halaman dimuat ulang.
const history = loadHistory();
let busy = false;
let currentPage = "";

function loadHistory() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter(item => item && typeof item.content === "string").slice(-40) : [];
  } catch { return []; }
}

function saveHistory() {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(-40))); }
  catch { /* penyimpanan browser tidak tersedia */ }
}

/** Dipanggil app.js setiap kali pengguna berpindah halaman. */
export function setChatPage(name) {
  currentPage = name;
  const widget = $("#chat-widget");
  const onAssistantPage = name === "Asisten AI";
  if (widget) widget.hidden = onAssistantPage;
  const launcher = $("#chat-launcher");
  if (launcher) launcher.hidden = onAssistantPage;
  const where = $("#chat-widget [data-chat-where]");
  if (where) where.textContent = name ? `Sedang di: ${name}` : "AI pemandu penggunaan website";
}

const inline = text => esc(text)
  .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
  .replace(/(^|[^*])\*(?!\s)([^*]+?)\*(?!\*)/g, "$1<em>$2</em>")
  .replace(/`([^`]+)`/g, "<code>$1</code>");

function markdown(text) {
  const blocks = [];
  let list = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const bullet = line.match(/^[-*•]\s+(.*)/);
    const ordered = line.match(/^\d+[.)]\s+(.*)/);
    if (bullet || ordered) {
      const kind = bullet ? "ul" : "ol";
      if (!list || list.kind !== kind) blocks.push(list = {kind, items: []});
      list.items.push(inline((bullet || ordered)[1]));
      continue;
    }
    list = null;
    if (line) blocks.push(`<p>${inline(line.replace(/^#+\s*/, ""))}</p>`);
  }
  return blocks.map(block => typeof block === "string" ? block :
    `<${block.kind}>${block.items.map(item => `<li>${item}</li>`).join("")}</${block.kind}>`).join("");
}

const messageHtml = ({role, content, error}) => role === "user" ?
  `<div class="chat-msg user"><p>${esc(content)}</p></div>` :
  `<div class="chat-msg bot${error ? " error" : ""}">${error ? `<p>${esc(content)}</p>` : markdown(content)}</div>`;
const TYPING = '<div class="chat-msg bot" data-typing><span class="chat-dots" aria-label="Asisten sedang mengetik"><i></i><i></i><i></i></span></div>';

const chatBody = (placeholder = "Tanyakan cara memakai website…") => `
  <div class="chat-log" data-chat-log aria-live="polite"></div>
  <div class="chat-suggestions" data-chat-suggestions>
    ${SUGGESTIONS.map(text => `<button type="button" class="chat-chip">${esc(text)}</button>`).join("")}
  </div>
  <form class="chat-form" data-chat-form>
    <input data-chat-input type="text" maxlength="1500" autocomplete="off"
      placeholder="${esc(placeholder)}" aria-label="Pertanyaan untuk asisten">
    <button class="button" data-chat-send type="submit" aria-label="Kirim">${icon("send")}<span class="chat-send-text">Kirim</span></button>
  </form>
  <p class="chat-note">Jawaban dibuat AI (Groq, gratis) dan bisa keliru. Periksa kembali langkah penting.</p>`;

function draw() {
  for (const view of $$("[data-chat]")) {
    const log = $("[data-chat-log]", view);
    log.innerHTML = messageHtml({role: "assistant", content: GREETING}) +
      history.map(messageHtml).join("") + (busy ? TYPING : "");
    log.scrollTop = log.scrollHeight;
    $("[data-chat-suggestions]", view).hidden = history.length > 0;
    $("[data-chat-send]", view).disabled = busy;
  }
  const badge = $("#chat-launcher [data-chat-badge]");
  if (badge) badge.hidden = !(history.at(-1)?.role === "assistant" && !$("#chat-widget")?.classList.contains("open"));
}

async function send(text, view) {
  const question = text.trim();
  if (!question || busy) return;
  busy = true;
  $$("[data-chat-input]").forEach(input => { input.value = ""; });
  history.push({role: "user", content: question});
  saveHistory();
  draw();
  try {
    const result = await api("/api/assistant", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({page: currentPage || null,
        messages: history.filter(item => !item.error).slice(-12).map(({role, content}) => ({role, content}))})});
    history.push({role: "assistant", content: result.reply});
  } catch (error) {
    history.push({role: "assistant", content: error.message, error: true});
  } finally {
    busy = false;
    saveHistory();
    draw();
    if (view?.isConnected) $("[data-chat-input]", view)?.focus();
  }
}

function reset() {
  if (busy) return;
  history.length = 0;
  saveHistory();
  draw();
}

function bind(view) {
  $("[data-chat-form]", view).onsubmit = event => {
    event.preventDefault();
    void send($("[data-chat-input]", view).value, view);
  };
  $("[data-chat-suggestions]", view).onclick = event => {
    const chip = event.target.closest(".chat-chip");
    if (chip) void send(chip.textContent, view);
  };
  $("[data-chat-reset]", view).onclick = () => {
    reset();
    $("[data-chat-input]", view).focus();
  };
}

export async function assistantPage(root) {
  root.innerHTML = pageHead("Asisten AI", "Bingung memakai website? Tanyakan cara memakai menu dan fitur EDUCA-MAS.") +
    `<section class="panel assistant-box" data-chat>
      <header class="chat-head">
        <span class="chat-avatar">${icon("bot")}</span>
        <div><strong>Asisten EDUCA-MAS</strong><small>AI pemandu penggunaan website · Groq</small></div>
        <button type="button" class="button secondary small" data-chat-reset>${icon("rotate-ccw")}Percakapan baru</button>
      </header>
      ${chatBody()}
    </section>`;
  bind($("[data-chat]", root));
  draw();
  icons();
  $("[data-chat-input]", root).focus();
}

/** Tombol chat melayang di pojok kanan bawah yang tersedia di semua halaman. */
export function mountChatWidget() {
  if ($("#chat-widget")) return;
  document.body.insertAdjacentHTML("beforeend", `
    <button type="button" id="chat-launcher" class="chat-launcher" aria-controls="chat-widget" aria-expanded="false"
      title="Tanya Asisten AI">
      <span data-chat-icon-open>${icon("message-circle-question")}</span>
      <span data-chat-icon-close hidden>${icon("x")}</span>
      <span class="chat-launcher-text">Butuh bantuan?</span>
      <span class="chat-badge" data-chat-badge hidden></span>
    </button>
    <section id="chat-widget" class="chat-widget" data-chat role="dialog" aria-label="Asisten AI EDUCA-MAS">
      <header class="chat-head">
        <span class="chat-avatar">${icon("bot")}</span>
        <div><strong>Asisten EDUCA-MAS</strong><small data-chat-where>AI pemandu penggunaan website</small></div>
        <button type="button" class="icon-button" data-chat-reset title="Percakapan baru" aria-label="Percakapan baru">${icon("rotate-ccw")}</button>
        <a class="icon-button" href="#asisten" data-chat-expand title="Buka layar penuh" aria-label="Buka halaman Asisten AI">${icon("maximize-2")}</a>
        <button type="button" class="icon-button" data-chat-close title="Tutup" aria-label="Tutup chat">${icon("x")}</button>
      </header>
      ${chatBody("Tulis pertanyaan Anda…")}
    </section>`);
  const widget = $("#chat-widget");
  const launcher = $("#chat-launcher");
  const toggle = open => {
    widget.classList.toggle("open", open);
    launcher.classList.toggle("open", open);
    launcher.setAttribute("aria-expanded", String(open));
    $("[data-chat-icon-open]", launcher).hidden = open;
    $("[data-chat-icon-close]", launcher).hidden = !open;
    draw();
    if (open) $("[data-chat-input]", widget).focus();
  };
  launcher.onclick = () => toggle(!widget.classList.contains("open"));
  $("[data-chat-close]", widget).onclick = () => toggle(false);
  $("[data-chat-expand]", widget).onclick = () => toggle(false);
  window.addEventListener("keydown", event => {
    if (event.key === "Escape" && widget.classList.contains("open")) toggle(false);
  });
  bind(widget);
  draw();
  icons();
}
