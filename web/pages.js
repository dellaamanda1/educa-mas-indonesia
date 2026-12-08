import {$, $$, api, bindGroqModel, clusterChip, clusterName, clusterTone, COLORS, dataTable, date, deltaBadge, empty, esc,
  fileLink, groqModelField, icon, icons, labels, metric, modeOptions, number, options, pageHead, panel, statusChip, toast} from "./ui.js";
import {candidateChart, distribution, donut, indicatorsChart, indonesiaMap, scatter} from "./charts.js";

const canvas = (id, style = "") => `<div class="chart-box ${style}"><canvas id="${id}"></canvas></div>`;
const legend = clusters => clusters.map(group => `<span><i style="background:${COLORS[group.label]}"></i>${esc(clusterName(group.label))}</span>`).join("");
const indicatorColumns = indicators => indicators.map(item => ({
  key: item.id, label: item.full, render: value => `${number(value)}${item.unit === "%" ? "%" : ""}`,
}));
const provinceLink = name => `<a href="#provinsi/${encodeURIComponent(name)}">${esc(name)}</a>`;

function hero() {
  return `<section class="hero">
    <svg class="hero-art" viewBox="0 0 430 225" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <g fill="none" stroke="#365682"><circle cx="276" cy="115" r="56"/><circle cx="276" cy="115" r="87"/><circle cx="276" cy="115" r="119"/><circle cx="276" cy="115" r="151"/></g>
      <g fill="none" stroke="#6495d6" stroke-width="1.3"><path d="M276 115 176 70m100 45-99 60m99-60 46-81m-46 81 107 18m-107-18 41 88"/><path d="M176 70 146 37m31 138-42 19m248-61 36 23" stroke-dasharray="3 5"/></g>
      <g fill="#254878" stroke="#78a8e8" stroke-width="1.3"><rect x="164" y="58" width="24" height="24" rx="7"/><rect x="165" y="163" width="24" height="24" rx="7"/><rect x="310" y="22" width="24" height="24" rx="7"/><rect x="371" y="121" width="24" height="24" rx="7"/><rect x="305" y="191" width="24" height="24" rx="7"/></g>
      <rect x="249" y="88" width="54" height="54" rx="15" fill="#1f4e93" stroke="#8abaff" stroke-width="1.7"/>
      <path d="M276 103v9m0 0-12 13m12-13 12 13" fill="none" stroke="#dbeafe" stroke-width="1.8"/>
      <g fill="#dbeafe"><circle cx="276" cy="102" r="3"/><circle cx="264" cy="126" r="3"/><circle cx="288" cy="126" r="3"/></g>
    </svg>
    <div class="hero-content"><span class="hero-kicker">${icon("graduation-cap")} Pendidikan Dasar Indonesia</span>
    <h1>Ringkasan Pendidikan Nasional</h1><p>Pemetaan kondisi pendidikan sekolah dasar antarprovinsi di Indonesia berbasis Multi-Agent System.</p>
    </div></section>`;
}

export function dashboard(root, ctx) {
  const {national, latest, latest_detail: latestDetail, agents, indicators} = ctx.data;
  const result = national?.output;
  const clusters = result?.clusters || [];
  const rows = result?.rows || [];
  const size = label => clusters.find(item => item.label === label)?.size;
  const plans = rows.filter(row => clusterTone(row.label) === "red");
  const latestOutput = latestDetail?.output;
  const total = latestOutput?.rows?.length;
  const priorityTotal = latestOutput?.clusters?.find(group => group.label === "Prioritas (relatif)")?.size;
  let resultText = "Analisis terakhir belum menghasilkan laporan.";
  let resultLink = "Lihat rincian analisis";
  if (latest?.status === "completed") {
    if (latest.type === "national") {
      resultText = total && priorityTotal != null ?
        `Dari ${total} provinsi yang dianalisis, ${priorityTotal} masuk kelompok yang perlu ditinjau lebih dulu.` :
        "Hasil perbandingan pendidikan SD antarprovinsi sudah tersedia.";
      resultLink = "Lihat hasil pendidikan nasional";
    } else if (latest.type === "profile" || latest.type === "statistics") {
      resultText = latest.type === "profile" ?
        `Laporan ${latest.province} memuat kondisi sekolah dasar dan saran tindak lanjut.` :
        `Angka pendidikan SD untuk ${latest.province} sudah tersedia.`;
      resultLink = `Lihat hasil ${latest.province}`;
    }
  }
  const nationalAverage = result?.national_mean;
  const priority = plans.map(row => {
    const standout = indicators.reduce((best, item) => {
      const average = nationalAverage?.[item.id];
      const difference = average > 0 ? (row[item.id] - average) / average : 0;
      return difference > (best?.difference ?? 0) ? {item, average, difference} : best;
    }, null);
    const value = (item, amount) => item.unit === "%" ? `${number(amount)}%` : `${number(amount)} siswa`;
    return `<article class="priority-item">
      <div>
        <h3>${provinceLink(row.province)}</h3>
        ${standout ? `<p>${esc(standout.item.full.replace(" (%)", ""))}</p>
          <p><strong>${value(standout.item, row[standout.item.id])}</strong> di provinsi ini · ${value(standout.item, standout.average)} rata-rata antarprovinsi</p>` :
          '<p>Buka profil untuk melihat perbandingan indikator pendidikan.</p>'}
      </div>
      <a class="icon-button" href="#provinsi/${encodeURIComponent(row.province)}" aria-label="Buka profil ${esc(row.province)}">${icon("arrow-right")}</a>
    </article>`;
  }).join("");
  root.innerHTML = hero() + `<div class="metrics">
    ${metric(result ? rows.length : "—", "Total Provinsi", "map-pin")}
    ${metric(size("Layak (relatif)") ?? "—", "Layak Relatif", "badge-check", "green")}
    ${metric(size("Cukup (relatif)") ?? "—", "Cukup Relatif", "minus-circle", "amber")}
    ${metric(size("Prioritas (relatif)") ?? "—", "Prioritas Relatif", "octagon-alert", "red")}
    ${metric(agents.length, "AI Agent", "bot", "violet")}
    ${metric(number(national?.evaluation?.baseline?.silhouette, 4), "Silhouette Score", "activity", "", "Mengukur pemisahan klaster, rentang −1 sampai 1")}
  </div>
  <div class="grid-board">
    ${panel("Peta Klaster Pendidikan", "Pilih provinsi untuk membuka profil dan rekomendasi.", result ?
      `<div class="map" id="dashboard-map" aria-label="Peta klaster provinsi Indonesia"></div><div class="map-legend">${legend(clusters)}</div>` :
      empty("Jalankan analisis nasional untuk menampilkan peta klaster.", "map"))}
    ${panel("Distribusi Klaster", "Jumlah provinsi menurut kategori relatif.", result ?
      `<div class="chart-box donut"><canvas id="dashboard-donut"></canvas><div class="chart-center"><strong>${rows.length}</strong><span>Provinsi</span></div></div>
       <div class="donut-legend">${clusters.map(group => `<div><span>${clusterChip(group.label)}</span><strong>${group.size}</strong></div>`).join("")}</div>` :
       empty("Distribusi akan tampil setelah analisis.", "chart-pie"))}
  </div>
  <div class="grid-board grid-equal section">
    ${panel("Perbandingan Indikator", "Centroid klaster dalam satuan indikator asli.", result ? canvas("dashboard-indicators") : empty("Data indikator belum tersedia."))}
    ${panel("Jumlah Anggota Klaster", "Perbandingan ukuran tiga kelompok.", result ? canvas("dashboard-counts") : empty("Data klaster belum tersedia."))}
  </div>
  <div class="grid-board grid-equal section dashboard-summaries">
    ${panel(plans.length ? `${plans.length} Provinsi Perlu Ditinjau` : "Provinsi yang Perlu Ditinjau",
      priority ? "Dari tiga indikator pendidikan SD, lihat indikator yang paling menonjol di atas rata-rata pada setiap provinsi." : "",
      priority ? `<div class="priority-list">${priority}</div>` : empty("Belum ada provinsi prioritas dari hasil analisis."))}
    ${panel("Laporan Terbaru", "Ringkasan eksekusi terakhir dari web atau CLI.", latest ?
      `<div class="latest-result">
        <div class="latest-result-meta">
          ${statusChip(latest.status)}
          <span class="chip">${esc(labels[latest.mode] || latest.mode)}</span>
          <span>${esc(date(latest.date))}</span>
        </div>
        <p>${esc(resultText)}</p>
        <div class="action-row">
          ${latest.id ? `<a class="button secondary small" href="#laporan/${encodeURIComponent(latest.id)}">${icon("file-text")}${esc(resultLink)}</a>` : ""}
          <a class="button secondary small" href="#mas">${icon("network")}Lihat di MAS</a>
        </div>
      </div>` : empty("Jalankan analisis untuk melihat laporan di sini."))}
  </div>`;
  if (!result) return;
  donut("dashboard-donut", clusters);
  distribution("dashboard-counts", clusters);
  indicatorsChart("dashboard-indicators", indicators, clusters.map(group => ({
    name: clusterName(group.label), values: group.centroid, color: COLORS[group.label],
  })));
  void indonesiaMap("dashboard-map", rows, name => ctx.go("provinsi", name));
}

export async function dataset(root, ctx) {
  root.innerHTML = pageHead("Dataset & Preprocessing", "Audit kualitas dataset dan pembentukan indikator pendidikan.",
    `<a class="button secondary" href="${esc(ctx.data.source)}" target="_blank" rel="noreferrer">${icon("external-link")}Buka dataset Kaggle</a>`) +
    `<div class="skeleton skeleton-body"></div>`;
  const data = ctx.dataset ||= await api("/api/dataset");
  if (!ctx.current()) return;
  root.innerHTML = pageHead("Dataset & Preprocessing", "Audit kualitas dataset dan pembentukan indikator pendidikan.",
    `<a class="button secondary" href="${esc(data.audit.source)}" target="_blank" rel="noreferrer">${icon("external-link")}Buka dataset Kaggle</a>`) +
    `<div class="metrics dataset-metrics">
      ${metric(data.audit.input_rows, "Baris Asli", "database")}
      ${metric(data.audit.domestic_rows, "Baris Preprocessing", "database-zap", "green")}
      ${metric(data.audit.raw_columns, "Kolom Data Asli", "columns-3")}
      ${metric(data.audit.processed_columns, "Kolom Data Olahan", "columns-3", "green")}
      ${metric(data.audit.missing_raw, "Nilai Kosong pada Data Asli", "circle-dashed", "amber")}
      ${metric(data.audit.missing_used, "Nilai Kosong pada Data yang Dipakai", "circle-dashed", "green")}
      ${metric(data.audit.duplicates, "Baris Duplikat", "copy")}
      ${metric(data.audit.removed_foreign_rows, "Baris Luar Negeri Dihapus", "list-minus", "red")}
    </div>
    ${panel("Tabel Dataset", `Snapshot SD ${data.audit.year} · ${data.audit.file}`,
      `<div class="tabs"><button class="tab" type="button" data-variant="raw" aria-pressed="true">Data Asli</button><button class="tab" type="button" data-variant="processed" aria-pressed="false">Hasil Preprocessing</button></div>
      <div id="dataset-table"></div>`, {action: `<a class="button secondary small" id="dataset-download" download href="/api/dataset/raw.csv">${icon("download")}Unduh CSV</a>`})}
    <div class="section">${panel("Indikator Pendidikan", "Tiga indikator yang masuk ke model K-Means.",
      `<div class="cards-three">${ctx.data.indicators.map(item => `<div class="mini-card"><h3>${esc(item.full)}</h3><p>${esc(item.description)} Satuan ${esc(item.unit)}.</p><div class="formula">${esc(item.formula)}</div></div>`).join("")}</div>
      <div class="info section">${icon("info")}<span>Preprocessing menghapus baris Luar Negeri dan kolom kosong, menormalkan nama provinsi, serta memeriksa nilai dan penyebut indikator.</span></div>`)}</div>`;
  function show(variant) {
    const {columns, rows} = data[variant];
    const isRaw = variant === "raw";
    const formatted = rows.map(values => Object.assign(Object.fromEntries(columns.map((key, index) => [key, values[index]])),
      {scope: String(values[0]).toLowerCase().includes("luar negeri") ? "Luar Negeri" : "Domestik"}));
    $("#dataset-download").href = `/api/dataset/${variant}.csv`;
    $$("[data-variant]", root).forEach(tab => tab.setAttribute("aria-pressed", tab.dataset.variant === variant));
    dataTable($("#dataset-table"), {rows: formatted, columns: isRaw ? columns.map(key => ({key, label: key})) : [
      {key: "province", label: "Provinsi", render: provinceLink}, ...indicatorColumns(ctx.data.indicators),
    ], filter: isRaw ? {label: "Saring cakupan data", all: "Semua baris", key: "scope", values: ["Domestik", "Luar Negeri"]} : null});
    icons();
  }
  $$("[data-variant]", root).forEach(tab => tab.onclick = () => show(tab.dataset.variant));
  show("raw");
}

export function clustering(root, ctx) {
  const run = ctx.data.national;
  root.innerHTML = pageHead("Klasterisasi", "Eksplorasi hasil K-Means berdasarkan tiga indikator pendidikan.",
    run ? fileLink(run.request_id, "clusters.csv", "Ekspor CSV") : "");
  if (!run) {
    root.innerHTML += `<div class="panel">${empty("Jalankan analisis nasional untuk melihat klasterisasi.")}</div>`;
    return;
  }
  const {rows, clusters, recommendations} = run.output;
  root.innerHTML += `<div class="info">${icon("info")}<span>Kategori relatif berlaku untuk pengelompokan pada dataset penelitian. Standar kelayakan pemerintah memiliki kriteria tersendiri.</span></div>
  <div class="grid-board section">
    ${panel("Proyeksi PCA", "Posisi provinsi pada dua komponen utama.", canvas("cluster-pca", "tall"), {icon: "scatter-chart"})}
    ${panel("Distribusi Anggota", "Jumlah provinsi per klaster.", canvas("cluster-bars", "tall"), {icon: "chart-column"})}
  </div>
  <div class="grid-board grid-equal section">
    ${panel("Centroid Klaster", "Perbandingan indikator pada satuan asli.", canvas("cluster-indicators"))}
    ${panel("Karakteristik & Rekomendasi", "Usulan tindak lanjut hasil analisis nasional.",
    clusters.map(group => `<details><summary>${clusterChip(group.label)} · ${group.size} provinsi</summary>
      <p class="muted">${ctx.data.indicators.map(item => `${esc(item.label)} ${number(group.centroid[item.id])} ${esc(item.unit)}`).join(" · ")}</p>
      <ul>${recommendations.filter(item => item.subject === group.label).map(item =>
        `<li><strong>${esc(item.action)}</strong><br><span class="muted">${esc(item.narrative)}</span></li>`).join("")}</ul></details>`).join(""))}
  </div>
  <div class="section">${panel("Hasil Pengelompokan Provinsi", "Cari, urutkan, atau saring berdasarkan kategori.", '<div id="cluster-table"></div>')}</div>`;
  dataTable($("#cluster-table"), {rows, columns: [{key: "province", label: "Provinsi", render: provinceLink},
    {key: "label", label: "Klaster", render: clusterChip}, ...indicatorColumns(ctx.data.indicators)],
  filter: {key: "label", label: "Kategori klaster", values: clusters.map(group => group.label), all: "Semua kategori", format: clusterName}});
  scatter("cluster-pca", rows, clusters);
  distribution("cluster-bars", clusters);
  indicatorsChart("cluster-indicators", ctx.data.indicators, clusters.map(group => ({
    name: clusterName(group.label), values: group.centroid, color: COLORS[group.label],
  })));
}

function recommendationList(result) {
  return result.recommendations?.map(item => {
    const evidence = result.evidence?.[item.evidence_id];
    return `<article class="mini-card"><h3>${esc(item.action)}</h3><p>${esc(item.narrative)}</p>
      <div class="map-legend"><span class="chip blue">${esc(item.priority)}</span><code>${esc(item.evidence_id)}</code>
      ${evidence ? `<span>Rerata klaster ${number(evidence.cluster_mean)}</span>` : ""}</div></article>`;
  }).join("") || empty("Belum ada rekomendasi pada eksekusi ini.");
}

export async function province(root, ctx) {
  const fromNational = ctx.data.national?.output;
  const records = fromNational?.rows || [];
  const names = records.length ? records.map(row => row.province) :
    (ctx.dataset ||= await api("/api/dataset")).processed.rows.map(row => row[0]);
  if (!ctx.current()) return;
  const name = names.includes(ctx.argument) ? ctx.argument : names.includes("Jawa Timur") ? "Jawa Timur" : names[0];
  root.innerHTML = pageHead("Analisis Provinsi", "Bandingkan profil pendidikan dan periksa bukti rekomendasi.") +
    panel("Pilih Provinsi", "Pilih satu provinsi untuk dianalisis, atau tambahkan pembanding.", `<form id="province-form" class="form-grid">
    <label class="field">Provinsi<select id="province-select" name="province">${options(names, name)}</select></label>
    <label class="field">Pembanding<select id="compare-select" name="compare">${options(names.filter(value => value !== name), ctx.compare, "Tanpa pembanding")}</select></label>
    <label class="field">Mode<select name="mode">${modeOptions(ctx.health?.groq_configured)}</select></label>${groqModelField()}
    <button type="submit" class="button" ${ctx.job ? "disabled" : ""}>${icon("play")}Jalankan Analisis Provinsi</button></form>`) +
    '<div class="section" id="province-summary"></div><div class="section" id="province-recommendation"></div>';
  const main = $("#province-summary");
  const recommendation = $("#province-recommendation");
  const row = records.find(item => item.province === name);
  const indicators = ctx.data.indicators;
  const national = fromNational?.national_mean;
  function summary() {
    if (!row) {
      main.innerHTML = panel(name, "Profil mengikuti hasil klasterisasi nasional.", empty("Jalankan analisis nasional untuk membuka indikator pembanding."));
      return;
    }
    const compareRow = records.find(item => item.province === $("#compare-select").value);
    const above = indicators.filter(item => row[item.id] > national[item.id]);
    const details = above.length ? `Di atas rerata 38 provinsi pada ${above.map(item => item.label.toLowerCase()).join(", ")}.` :
      "Ketiga indikator berada pada atau di bawah rerata 38 provinsi.";
    const cluster = fromNational.clusters.find(group => group.label === row.label);
    const points = indicators.filter(item => cluster && row[item.id] > cluster.centroid[item.id]);
    const followup = points.length ? `Indikator yang melampaui centroid klaster: ${points.map(item =>
      `${item.label.toLowerCase()} (${number(row[item.id])} dibanding ${number(cluster.centroid[item.id])} ${item.unit})`).join(", ")}.` :
      "Seluruh indikator berada pada atau di bawah centroid klaster.";
    main.innerHTML = panel(name, details, `<div class="cards-three">${indicators.map(item => `<div class="mini-card">
      <p>${esc(item.full)}</p><strong class="value">${number(row[item.id])}${item.unit === "%" ? "%" : ""}</strong>
      <p>Rerata nasional ${number(national[item.id])}${item.unit === "%" ? "%" : ""}${compareRow ?
        `<br>${esc(compareRow.province)} ${number(compareRow[item.id])}${item.unit === "%" ? "%" : ""}` : ""}</p>
      ${deltaBadge(row[item.id], national[item.id], item.unit)}</div>`).join("")}</div>
      <div class="info section">${icon("info")}<span>${esc(followup)}</span></div><div class="section">${canvas("province-chart")}</div>`, {action: clusterChip(row.label)});
    const series = [{name, values: row, color: "#2563eb"}, {name: "Rerata nasional", values: national, color: "#94a3b8"}];
    if (compareRow) series.push({name: compareRow.province, values: compareRow, color: "#0f766e"});
    indicatorsChart("province-chart", indicators, series);
  }
  $("#province-select").onchange = event => ctx.go("provinsi", event.target.value);
  $("#compare-select").onchange = event => { ctx.compare = event.target.value; summary(); };
  const form = $("#province-form");
  bindGroqModel(form, ctx);
  form.onsubmit = event => {
    event.preventDefault();
    const inputs = new FormData(form);
    ctx.run(`Profil ${name}`, inputs.get("mode"), inputs.get("model"));
  };
  summary();
  recommendation.innerHTML = panel("Rekomendasi Berbasis Bukti", "Mengambil eksekusi profil tersimpan.", '<div class="skeleton" style="height:85px"></div>');
  try {
    const runs = await api("/api/runs");
    const entry = runs.find(item => item.type === "profile" && item.status === "completed" && item.province === name);
    const run = entry && await api(`/api/runs/${entry.id}`);
    if (!ctx.current()) return;
    recommendation.innerHTML = panel("Rekomendasi Berbasis Bukti", run ?
      `${labels[run.mode]} · ${date(run.date)}` : "Jalankan analisis provinsi untuk menghasilkan rekomendasi.",
    run ? `<div class="stack">${recommendationList(run.output)}</div>` : empty("Belum ada laporan profil tersimpan."), {
      action: run ? fileLink(run.request_id, "laporan.pdf", "Unduh Laporan") : "",
    });
    icons();
  } catch (error) {
    if (ctx.current()) recommendation.textContent = error.message;
  }
}

function functionalTests(tests) {
  if (!tests?.tests) return empty("Belum ada laporan pengujian yang tersedia.", "clipboard-check");

  const failed = tests.failures + tests.errors;
  const outcomes = [
    {label: "Lulus", count: tests.passed, tone: "pass", symbol: "circle-check"},
    {label: "Gagal", count: failed, tone: "fail", symbol: "circle-x"},
    {label: "Dilewati", count: tests.skipped, tone: "skip", symbol: "skip-forward"},
  ];
  const summary = failed ? "Ada tes yang perlu diperiksa." :
    tests.passed ? "Semua tes yang dijalankan lulus." : "Semua tes dilewati.";
  return `<div class="test-results">
    <div class="test-results-top">
      <p>${summary}</p>
      <span><strong>${number(tests.tests, 0)}</strong> tes tercatat</span>
    </div>
    <div class="test-result-bar" aria-hidden="true">
      ${outcomes.filter(item => item.count > 0).map(item =>
        `<span class="${item.tone}" style="flex-grow:${item.count}"></span>`).join("")}
    </div>
    <dl class="test-result-cards">
      ${outcomes.map(item => `<div class="test-result-card ${item.tone}">
        <dt>${icon(item.symbol)}${item.label}</dt><dd>${number(item.count, 0)}</dd>
      </div>`).join("")}
    </dl>
  </div>`;
}

export function evaluation(root, ctx) {
  const run = ctx.data.national;
  const baseline = run?.evaluation?.baseline;
  const parameters = ctx.data.parameters;
  const tests = ctx.data.tests;
  root.innerHTML = pageHead("Evaluasi Model", "Periksa kualitas pengelompokan, kestabilan, dan keterbatasan model.",
    run ? fileLink(run.request_id, "evaluation.json", "Unduh Evaluasi") : "") +
    `<div class="metrics">
    ${metric("K-Means", "Algoritma", "waypoints")}
    ${metric(parameters.features.length, "Jumlah Fitur", "sliders-horizontal")}
    ${metric(baseline?.k ?? "—", "Jumlah Klaster", "layers-3", "violet")}
    ${metric(number(baseline?.silhouette, 4), "Silhouette Score", "activity", "", "Semakin tinggi, semakin baik pemisahan antarklaster pada data ini.")}
    ${metric(number(baseline?.ari_median, 4), "ARI Median", "chart-line", "green", "Adjusted Rand Index membandingkan kesamaan hasil klaster antarseed.")}
    ${metric(number(baseline?.ari_min, 4), "ARI Minimum", "scan-line")}
    </div>
    <div class="grid-board grid-equal">
      ${panel("Kandidat Jumlah Klaster", "Batang biru tua menandai baseline yang dipakai.", run ? canvas("evaluation-candidates") : empty("Evaluasi belum tersedia."))}
      ${panel("Proyeksi PCA", "PCA merangkum tiga indikator ke dua sumbu visualisasi.", run ? canvas("evaluation-pca") : empty("Proyeksi belum tersedia."))}
    </div>
    <div class="grid-board grid-equal section">
      ${panel("Parameter & Kestabilan", "Konfigurasi training dan uji sensitivitas seed.", `<div class="list">
      ${[["Penskalaan", parameters.scaler], ["Inisialisasi", parameters.n_init], ["Random state", parameters.random_state],
        ["Ambang silhouette", number(parameters.min_silhouette)], ["Anggota minimal", parameters.min_cluster_size],
        ...Object.entries(baseline?.ari_by_seed || {}).map(([seed, score]) => [`ARI · seed ${seed}`, number(score, 4)])]
        .map(([key, value]) => `<div class="list-row"><span>${esc(key)}</span><strong>${esc(value)}</strong></div>`).join("")}</div>`)}
      <div class="stack">
        ${panel("Interpretasi & Keterbatasan", "", `<p class="muted">StandardScaler menyetarakan skala fitur. Silhouette mengukur kedekatan anggota dalam klaster dan pemisahan antar klaster, dengan rentang −1 hingga 1. Nilai tersebut mengukur struktur kelompok pada data 2023/2024. Hasil dipengaruhi pemilihan tiga indikator dan jumlah klaster.</p>`)}
        ${panel("Pengujian Fungsional", tests?.date ? `Terakhir diverifikasi ${date(tests.date)} WIB` : "",
          functionalTests(tests))}
      </div>
    </div>`;
  if (!run) return;
  candidateChart("evaluation-candidates", run.evaluation.candidates, baseline.k);
  scatter("evaluation-pca", run.output.rows, run.output.clusters);
}

export async function reports(root, ctx) {
  root.innerHTML = pageHead("Laporan & Dokumentasi", "Buka hasil eksekusi, unduh artefak, dan lihat metode penelitian.") +
    `<div class="skeleton skeleton-body"></div>`;
  const runs = await api("/api/runs");
  if (!ctx.current()) return;
  root.innerHTML = pageHead("Laporan & Dokumentasi", "Buka hasil eksekusi, unduh artefak, dan lihat metode penelitian.") +
    `<div class="stack">
     ${panel("Riwayat Analisis", "Eksekusi dari website dan CLI tersedia pada riwayat yang sama.", '<div id="report-table"></div>', {icon: "history"})}
     <div id="report-details"></div>
     <div class="grid-board grid-equal">
      ${panel("Sumber & Metodologi", "", `<p class="muted">Dataset Kaggle tahun ajaran ${esc(ctx.data.year)} mencakup indikator sekolah dasar. StandardScaler menyetarakan skala fitur, K-Means mengelompokkan provinsi, dan PCA memproyeksikan hasil untuk visualisasi.</p>
      <a class="button secondary small section" href="${esc(ctx.data.source)}" target="_blank" rel="noreferrer">${icon("external-link")}Sumber Kaggle</a>`)}
      ${panel("Teknologi & Anggota", ctx.data.team.name, `<p class="muted">Python, FastAPI, LangChain, LangGraph, Groq, scikit-learn, Chart.js, Leaflet dan ReportLab.</p>
      ${ctx.data.team.members.length ? `<div class="list section">${ctx.data.team.members.map(member =>
        `<div class="list-row"><strong>${esc(member.name)}</strong><span>${esc(member.nim)}</span></div>`).join("")}</div>` :
        '<p class="info section">Nama anggota kelompok belum dicantumkan pada proyek.</p>'}`)}
     </div></div>`;
  dataTable($("#report-table"), {rows: runs, search: "Cari analisis atau provinsi…", columns: [
    {key: "date", label: "Waktu (WIB)", render: date},
    {key: "query", label: "Permintaan", render: (value, item) =>
      `<a href="#laporan/${esc(item.id)}">${esc(value)}</a>`},
    {key: "type", label: "Jenis", render: value => esc(labels[value] || "—")},
    {key: "mode", label: "Mode", render: value => esc(labels[value] || value)},
    {key: "status", label: "Status", render: statusChip},
  ], filter: {label: "Jenis laporan", key: "type", values: ["national", "profile", "statistics", "review"],
    all: "Semua jenis", format: value => labels[value]}});
  const detail = $("#report-details");
  const selected = ctx.argument || runs[0]?.id;
  if (!selected) {
    detail.innerHTML = panel("Detail Eksekusi", "", empty("Belum ada eksekusi yang tersimpan."));
    return;
  }
  const run = await api(`/api/runs/${encodeURIComponent(selected)}`);
  if (!ctx.current()) return;
  const names = {"clusters.csv": "Klaster CSV", "centroids.csv": "Centroid CSV", "graph.png": "Diagram MAS PNG",
    "cluster_plot.png": "Grafik PCA PNG", "trace.json": "Trace JSON", "evaluation.json": "Evaluasi JSON",
    "run_report.json": "Hasil JSON", "web_events.json": "Event JSON", "summary.md": "Ringkasan Markdown"};
  const output = run.output;
  detail.innerHTML = panel(run.query, `${date(run.date)} · ${labels[run.mode]}${run.model ? ` · ${run.model}` : ""} · ${run.request_id.slice(0, 8)}`,
    `<div class="action-row">${fileLink(run.request_id, "laporan.pdf", "Unduh Laporan PDF")}${run.files.filter(file => names[file]).map(file =>
      fileLink(run.request_id, file, names[file])).join("")}</div>
      ${output.errors?.length ? `<details class="info error section" open><summary>Lihat penyebabnya</summary><p>${esc(output.errors.join(" · "))}</p></details>` : ""}
      ${output.indicators ? `<div class="cards-three section">${ctx.data.indicators.map(item =>
        `<div class="mini-card"><p>${esc(item.full)}</p><strong class="value">${number(output.indicators[item.id])}</strong></div>`).join("")}</div>` : ""}
      ${output.rows ? `<div class="section" id="report-result-table"></div>` : ""}
      ${output.recommendations?.length ? `<div class="stack section">${recommendationList(output)}</div>` : ""}`,
  {action: statusChip(run.status)});
  if (output.rows) dataTable($("#report-result-table"), {rows: output.rows, columns: [
    {key: "province", label: "Provinsi", render: provinceLink}, {key: "label", label: "Klaster", render: clusterChip},
    ...indicatorColumns(ctx.data.indicators),
  ]});
  if (ctx.argument) detail.scrollIntoView({block: "start"});
  icons();
}
