export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const esc = value => String(value ?? "").replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);
export const icon = name => `<i data-lucide="${name}" aria-hidden="true"></i>`;
export const icons = () => window.lucide?.createIcons();
export const number = (value, digits = 2) => value == null ? "—" : new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: digits, maximumFractionDigits: digits,
}).format(value);
export const date = value => value ? new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta",
}).format(new Date(value)) : "—";
export const clock = value => value ? new Intl.DateTimeFormat("id-ID", {
  timeStyle: "medium", timeZone: "Asia/Jakarta",
}).format(new Date(value)) : "—";
export const clusterName = label => label?.replace(" (relatif)", " Relatif") || "—";
export const COLORS = {"Layak (relatif)": "#16a34a", "Cukup (relatif)": "#d97706", "Prioritas (relatif)": "#dc2626"};
export const clusterTone = label => ({"Layak (relatif)": "green", "Cukup (relatif)": "amber", "Prioritas (relatif)": "red"})[label] || "";
export const labels = {
  completed: "Selesai", ok: "Selesai", running: "Berjalan", pending: "Menunggu", skipped: "Dilewati",
  failed: "Gagal", tool_error: "Kesalahan tool", invalid_input: "Input tidak valid",
  review_required: "Perlu diperiksa", retry: "Revisi", rejected: "Ditolak",
  national: "Nasional", profile: "Provinsi", statistics: "Statistik", review: "Analisis Terhenti",
  demo: "Demo lokal", groq: "Groq",
};
export const statusChip = status => `<span class="chip ${["completed", "running", "retry", "skipped"].includes(status) ? status : ["failed", "tool_error", "invalid_input"].includes(status) ? "failed" : status === "review_required" ? "amber" : status === "ok" ? "completed" : ""}">${esc(labels[status] || status || "—")}</span>`;
export const clusterChip = label => `<span class="chip ${clusterTone(label)}">${esc(clusterName(label))}</span>`;
export const empty = (message, symbol = "inbox") => `<div class="empty">${icon(symbol)}<span>${esc(message)}</span></div>`;
export const fileLink = (id, filename, text, symbol = "download") =>
  `<a class="button secondary small" download href="/api/runs/${encodeURIComponent(id)}/files/${encodeURIComponent(filename)}">${icon(symbol)}${esc(text)}</a>`;
export const modeOptions = (configured, active = "demo") =>
  `<option value="demo">Demo lokal</option><option value="groq" ${configured ? "" : "disabled"} ${active === "groq" ? "selected" : ""}>Groq${configured ? "" : " (belum dikonfigurasi)"}</option>`;

export const groqModelField = () => `<div class="field" data-model-field hidden>
  <label for="groq-model">Model Groq</label>
  <div class="model-picker"><select id="groq-model" name="model"></select>
    <button class="button secondary small" type="button" data-refresh-models>${icon("refresh-cw")}Muat daftar</button></div>
</div>`;

export function bindGroqModel(form, ctx) {
  const mode = form.elements.namedItem("mode");
  const select = form.elements.namedItem("model");
  const refresh = $("[data-refresh-models]", form);
  const field = $("[data-model-field]", form);
  const update = () => {
    const enabled = mode.value === "groq";
    const model = ctx.health?.groq_default_model;
    const catalog = ctx.health?.groq_check?.models;
    const options = catalog?.filter(item => item.selectable);
    const preferred = options?.some(item => item.id === ctx.selectedModel) ? ctx.selectedModel :
      options?.some(item => item.id === model) ? model : "";
    field.hidden = !enabled;
    select.disabled = !enabled;
    select.required = enabled && Boolean(catalog);
    select.innerHTML = catalog ?
      `<option value="">${options.length ? "Pilih model Groq" : "Model untuk analisis tidak tersedia"}</option>${options.map(item =>
        `<option value="${esc(item.id)}">${esc(item.id)}${item.id === model ? " (default)" : ""}</option>`
      ).join("")}` : `<option value="">Default server${model ? ` · ${esc(model)}` : ""}</option>`;
    select.value = preferred;
  };
  mode.addEventListener("change", update);
  select.addEventListener("change", () => { ctx.selectedModel = select.value; });
  refresh.onclick = async () => {
    refresh.disabled = true;
    try { await ctx.loadGroqModels(); }
    finally { refresh.disabled = false; }
  };
  ctx.onGroqCatalog = update;
  update();
}

export async function api(path, options = {}) {
  const response = await fetch(path, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof body.detail === "string" ? body.detail : "Permintaan tidak dapat diproses.";
    throw new Error(detail);
  }
  return body;
}

export function toast(message, bad = false) {
  const item = document.createElement("div");
  item.className = `toast${bad ? " bad" : ""}`;
  item.innerHTML = `${icon(bad ? "alert-circle" : "check-circle-2")}<span>${esc(message)}</span>`;
  $("#toasts").append(item);
  icons();
  setTimeout(() => item.remove(), 5500);
}

export function deltaBadge(value, reference, unit = "") {
  if (value == null || reference == null) return "";
  const diff = value - reference;
  const suffix = unit === "%" ? " poin" : "";
  if (Math.abs(diff) < 0.005) return `<span class="delta neutral">Setara rerata nasional</span>`;
  const arrow = diff > 0 ? "▲ +" : "▼ ";
  const tone = diff > 0 ? "up" : "down";
  return `<span class="delta ${tone}">${arrow}${number(diff)}${suffix} vs nasional</span>`;
}

export function pageHead(title, description, actions = "", eyebrow = "") {
  return `<div class="page-head"><div>${eyebrow ? `<div class="eyebrow">${esc(eyebrow)}</div>` : ""}
    <h1>${esc(title)}</h1><p>${esc(description)}</p></div>${actions ? `<div class="action-row">${actions}</div>` : ""}</div>`;
}

export function panel(title, description, body, options = {}) {
  return `<section class="panel ${options.className || ""}"${options.id ? ` id="${options.id}"` : ""}>
    <header class="section-head"><div><h2>${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ""}</div>
    ${options.action || (options.icon ? `<span class="head-icon">${icon(options.icon)}</span>` : "")}</header>${body}</section>`;
}

export const metric = (value, label, symbol, tone = "", title = "") =>
  `<div class="metric"${title ? ` title="${esc(title)}"` : ""}>
    <span class="metric-icon ${tone}">${icon(symbol)}</span><strong>${esc(value)}</strong><span class="metric-label">${esc(label)}</span></div>`;

export const options = (values, selected, placeholder = "") =>
  (placeholder ? `<option value="">${esc(placeholder)}</option>` : "") + values.map(value =>
    `<option value="${esc(value)}" ${selected === value ? "selected" : ""}>${esc(value)}</option>`).join("");

export function dataTable(root, {rows, columns, filter, search = "Cari provinsi…", pageSize = 10}) {
  let page = 0;
  let sort = null;
  let descending = false;
  let size = pageSize;
  root.innerHTML = `<div class="table-controls">
    <div class="table-controls-left">
      <div class="search-box">${icon("search")}<input type="search" placeholder="${esc(search)}" aria-label="${esc(search)}"></div>
      ${filter ? `<select aria-label="${esc(filter.label)}"><option value="">${esc(filter.all)}</option>
        ${filter.values.map(value => `<option value="${esc(value)}">${esc(filter.format?.(value) || value)}</option>`).join("")}</select>` : ""}
    </div>
  </div>
  <div class="table-wrap" tabindex="0" role="region" aria-label="Tabel hasil"><table><thead></thead><tbody></tbody></table></div>
  <div class="pager">
    <span data-count></span>
    <div class="pager-right">
      <select data-size aria-label="Baris per halaman">
        <option value="10" ${size === 10 ? "selected" : ""}>10 / hal</option>
        <option value="20" ${size === 20 ? "selected" : ""}>20 / hal</option>
        <option value="999">Semua</option>
      </select>
      <div class="action-row">
        <button class="button secondary small" data-prev type="button">Sebelumnya</button>
        <button class="button secondary small" data-next type="button">Berikutnya</button>
      </div>
    </div>
  </div>`;
  const input = $("input", root);
  const selector = $(".table-controls select", root);
  const sizeSelect = $("[data-size]", root);
  const previous = $("[data-prev]", root);
  const next = $("[data-next]", root);
  function display() {
    const searchTerm = input.value.trim().toLocaleLowerCase("id-ID");
    const chosen = selector?.value;
    const visible = rows.filter(row => (!chosen || row[filter.key] === chosen) &&
      columns.some(column => String(row[column.key] ?? "").toLocaleLowerCase("id-ID").includes(searchTerm)));
    if (sort) {
      visible.sort((left, right) => {
        const a = left[sort];
        const b = right[sort];
        const comparison = typeof a === "number" && typeof b === "number" ? a - b :
          String(a ?? "").localeCompare(String(b ?? ""), "id", {numeric: true});
        return descending ? -comparison : comparison;
      });
    }
    const totalPages = Math.max(1, Math.ceil(visible.length / size));
    if (page >= totalPages) page = totalPages - 1;
    const end = Math.min((page + 1) * size, visible.length);
    $("thead", root).innerHTML = `<tr>${columns.map((column, index) =>
      `<th scope="col" aria-sort="${sort !== column.key ? "none" : descending ? "descending" : "ascending"}">
        <button type="button" data-column="${index}">${esc(column.label)}${sort === column.key ? descending ? " ↓" : " ↑" : ""}</button></th>`).join("")}</tr>`;
    $("tbody", root).innerHTML = visible.slice(page * size, end).map(row =>
      `<tr>${columns.map(column => `<td>${column.render ? column.render(row[column.key], row) : esc(row[column.key] ?? "—")}</td>`).join("")}</tr>`
    ).join("") || `<tr><td colspan="${columns.length}">Tidak ada hasil yang cocok.</td></tr>`;
    $("[data-count]", root).textContent = `${visible.length ? page * size + 1 : 0}–${end} dari ${visible.length} baris · Hal. ${page + 1}/${totalPages}`;
    previous.disabled = page === 0;
    next.disabled = end >= visible.length;
  }
  const reset = () => { page = 0; display(); };
  input.addEventListener("input", reset);
  selector?.addEventListener("change", reset);
  sizeSelect.addEventListener("change", () => { size = Number(sizeSelect.value); reset(); });
  root.onclick = event => {
    const button = event.target.closest("[data-column]");
    if (!button) return;
    const key = columns[Number(button.dataset.column)].key;
    descending = sort === key && !descending;
    sort = key;
    reset();
    $(`[data-column="${button.dataset.column}"]`, root)?.focus();
  };
  previous.onclick = () => { page -= 1; display(); };
  next.onclick = () => { page += 1; display(); };
  display();
  icons();
}
