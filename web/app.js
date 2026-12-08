import {$, $$, api, empty, esc, icon, icons, toast} from "./ui.js";
import {assistantPage, mountChatWidget, setChatPage} from "./assistant.js";
import {clearVisuals} from "./charts.js";
import {clustering, dashboard, dataset, evaluation, province, reports} from "./pages.js";
import {workflowPage} from "./workflow.js";

const PAGES = {
  dashboard: ["Dashboard", "layout-dashboard", dashboard],
  dataset: ["Dataset & Preprocessing", "database", dataset],
  klaster: ["Klasterisasi", "waypoints", clustering],
  provinsi: ["Analisis Provinsi", "map-pin", province],
  asisten: ["Asisten AI", "bot", assistantPage],
  mas: ["Multi-Agent System", "network", workflowPage],
  evaluasi: ["Evaluasi Model", "chart-no-axes-combined", evaluation],
  laporan: ["Laporan & Dokumentasi", "files", reports],
};
const state = {job: null, live: [], compare: ""};
const content = $("#content");
const mobile = matchMedia("(max-width: 720px)");
let generation = 0;

const NAV_GROUPS = [
  {heading: "Ringkasan", items: ["dashboard", "provinsi", "asisten"]},
  {heading: "Data & Model", items: ["klaster", "dataset", "evaluasi"]},
  {heading: "Sistem & Laporan", items: ["mas", "laporan"]},
];

$("#navigation").innerHTML = NAV_GROUPS.map(group =>
  `<div class="nav-heading">${esc(group.heading)}</div>` +
  group.items.map(key => {
    const [name, symbol] = PAGES[key];
    return `<a class="nav-link" href="#${key}" title="${esc(name)}">${icon(symbol)}<span>${esc(name)}</span></a>`;
  }).join("")
).join("");

function readRoute() {
  const [path, encoded = ""] = location.hash.slice(1).split("/");
  let argument = "";
  try { argument = decodeURIComponent(encoded); } catch { /* malformed link */ }
  return {page: Object.hasOwn(PAGES, path) ? path : "dashboard", argument};
}

function closeMobile() {
  document.body.classList.remove("mobile-nav");
  $("#shade").hidden = true;
  $("#toggle-menu").setAttribute("aria-expanded", mobile.matches ? "false" :
    String(!document.body.classList.contains("rail-small")));
}

$("#toggle-menu").onclick = () => {
  if (mobile.matches) {
    const open = document.body.classList.toggle("mobile-nav");
    $("#shade").hidden = !open;
    $("#toggle-menu").setAttribute("aria-expanded", String(open));
  } else {
    const small = document.body.classList.toggle("rail-small");
    $("#toggle-menu").setAttribute("aria-expanded", String(!small));
  }
};
$("#shade").onclick = closeMobile;
mobile.addEventListener("change", closeMobile);
$("#help").onclick = () => $("#help-dialog").showModal();
$("#close-help").onclick = () => $("#help-dialog").close();
$("#help-dialog").addEventListener("click", event => {
  if (event.target === event.currentTarget) event.currentTarget.close();
});
$("#help-dialog a")?.addEventListener("click", () => $("#help-dialog").close());

function displayHealth() {
  const health = state.health;
  $("#backend-status").innerHTML = `<span class="dot ${health?.backend === "online" ? "" : "red"}"></span>${health?.backend === "online" ? "Backend aktif" : "Backend terputus"}`;
  const check = health?.groq_check?.status;
  const text = check === "online" ? "Groq aktif" : check === "error" ? "Groq gagal" :
    check === "model_unavailable" ? "Pilih model Groq" :
    health?.groq_configured ? "Cek Groq" : "Groq belum siap";
  const dot = check === "online" ? "" : ["error", "model_unavailable"].includes(check) ? "red" : "gray";
  $("#groq-status").innerHTML = `<span class="dot ${dot}"></span>${text}`;
  $("#groq-status").disabled = !health?.groq_configured;
}

state.loadGroqModels = async () => {
  if (state.loadingModels) return;
  const button = $("#groq-status");
  state.loadingModels = true;
  button.disabled = true;
  button.textContent = "Memeriksa…";
  try {
    const result = await api("/api/health/groq", {method: "POST"});
    state.health.groq_check = result;
    const count = result.models?.filter(item => item.selectable).length ?? 0;
    const message = {
      online: `${count} model Groq tersedia untuk dipilih.`,
      model_unavailable: count ? `Model default tidak tersedia. Pilih salah satu dari ${count} model yang tersedia.` :
        "Groq tidak mengembalikan model yang dapat dipilih untuk analisis.",
      unconfigured: "Isi GROQ_API_KEY di .env pada server.",
    }[result.status] || `Pemeriksaan Groq gagal${result.http_status ? ` (HTTP ${result.http_status})` : ""}.`;
    state.onGroqCatalog?.();
    toast(message, count === 0);
  } catch (error) { toast(error.message, true); }
  finally {
    state.loadingModels = false;
    displayHealth();
  }
};
$("#groq-status").onclick = () => state.loadGroqModels();

state.go = (page, argument) => {
  const hash = `#${page}${argument ? `/${encodeURIComponent(argument)}` : ""}`;
  if (location.hash === hash) void render();
  else location.hash = hash;
};

async function render() {
  const version = ++generation;
  const {page, argument} = readRoute();
  const [name, , open] = PAGES[page];
  document.title = `${name} · EDUCA-MAS Indonesia`;
  setChatPage(name);
  $$("nav .nav-link").forEach(link => {
    if (link.hash === `#${page}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  state.onWorkflow = null;
  state.onGroqCatalog = null;
  content.onclick = null;
  closeMobile();
  clearVisuals();
  content.setAttribute("aria-busy", "true");
  const context = new Proxy(state, {get(target, key) {
    if (key === "argument") return argument;
    if (key === "current") return () => version === generation;
    return target[key];
  }});
  try {
    if (!state.data) {
      content.innerHTML = '<div class="skeleton skeleton-hero"></div><div class="skeleton skeleton-body section"></div>';
      state.data = await api("/api/bootstrap");
    }
    if (version !== generation) return;
    await open(content, context);
  } catch (error) {
    if (version !== generation) return;
    content.innerHTML = `<section class="panel">${empty(error.message, "triangle-alert")}<button id="retry-load" class="button" type="button">Coba lagi</button></section>`;
    $("#retry-load").onclick = render;
  } finally {
    if (version === generation) {
      content.setAttribute("aria-busy", "false");
      icons();
    }
  }
}

state.run = async (query, mode, model = null) => {
  if (state.job) return toast("Analisis sedang berjalan.", true);
  state.job = {starting: true};
  state.live = [];
  $$("main button[type=submit]").forEach(button => button.disabled = true);
  try {
    const job = await api("/api/runs", {method: "POST", body: JSON.stringify({query, mode, model: mode === "groq" ? model || null : null}),
      headers: {"Content-Type": "application/json"}});
    state.job = {...job, query, mode};
    state.go("mas");
    const source = new EventSource(`/api/runs/${job.id}/events`);
    let reconnecting = false;
    source.onmessage = async message => {
      reconnecting = false;
      const event = JSON.parse(message.data);
      state.live.push(event);
      if (event.kind !== "finished") {
        state.onWorkflow?.(state.live);
        return;
      }
      source.close();
      state.job = null;
      state.onWorkflow?.(state.live);
      toast(event.status === "completed" ? "Analisis selesai. Laporan tersedia." :
        event.errors?.[0] || "Eksekusi berhenti. Buka log untuk melihat detail.", event.status !== "completed");
      try { state.data = await api("/api/bootstrap"); }
      catch (error) { toast(error.message, true); }
      if (["dashboard", "laporan"].includes(readRoute().page)) void render();
    };
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) {
        state.job = null;
        state.onWorkflow?.(state.live);
        toast("Pemantauan terputus. Periksa riwayat eksekusi.", true);
      } else if (!reconnecting) {
        reconnecting = true;
        toast("Koneksi log terputus sementara. Mencoba menyambung kembali.", true);
      }
    };
  } catch (error) {
    state.job = null;
    $$("main button[type=submit]").forEach(button => button.disabled = false);
    toast(error.message, true);
  }
};

window.addEventListener("hashchange", () => { window.scrollTo(0, 0); void render(); });
window.addEventListener("keydown", event => { if (event.key === "Escape") closeMobile(); });
closeMobile();
mountChatWidget();
void (async () => {
  try { state.health = await api("/api/health"); }
  catch { state.health = null; }
  displayHealth();
  await render();
})();
