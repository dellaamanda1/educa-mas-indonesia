import {$, $$, api, bindGroqModel, clock, date, empty, esc, fileLink, groqModelField, icon, icons, labels, modeOptions, number, options,
  pageHead, panel, statusChip, toast} from "./ui.js";

const STOPPED = "Analisis Terhenti";
const nodeId = id => id === "telaah" ? STOPPED : id;
const displayEvents = events => events.map(event => ({
  ...event, node: nodeId(event.node), previous: nodeId(event.previous),
}));
const POSITIONS = {
  __start__: [245, 24], supervisor: [245, 77], pengolahan_data: [245, 133],
  klasterisasi: [245, 189], analisis: [245, 245], rekomendasi: [245, 301],
  validasi: [245, 357], laporan: [245, 413], __end__: [245, 469],
  statistik: [83, 247], [STOPPED]: [454, 247],
};
const agentLabels = {
  supervisor: "Supervisor", pengolahan_data: "Pengolahan Data", klasterisasi: "Klasterisasi",
  analisis: "Analisis & Pelabelan", rekomendasi: "Rekomendasi",
};

function pathFor({source, target}) {
  const [x, y] = POSITIONS[source];
  const [tx, ty] = POSITIONS[target];
  if (source === target) return `M${x-79},${y-8} c-54,-20 -54,35 0,20`;
  if (source === "validasi" && target === "rekomendasi") return `M${x-79},${y} C${x-133},${y} ${x-133},${ty} ${tx-79},${ty}`;
  if (target === STOPPED) return `M${x+79},${y} Q${tx-32},${y} ${tx-68},${ty}`;
  if (target === "statistik") return `M${x-79},${y} Q${tx},${y} ${tx},${ty-17}`;
  if (source === "statistik" || source === STOPPED) return `M${x},${y+17} Q${x},${ty} ${tx + (x < tx ? -67 : 67)},${ty}`;
  return `M${x},${y+17} L${tx},${ty-17}`;
}

function diagram(workflow) {
  return `<svg viewBox="0 0 540 493" aria-label="DAG orkestrasi LangGraph dengan percabangan dan revisi">
    <defs><marker id="edge-tip" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 7 3.5 0 7z" fill="#64748b"/></marker></defs>
    ${workflow.edges.map(edge =>
      `<path class="edge-path" data-edge="${edge.source}:${edge.target}" d="${pathFor(edge)}" fill="none" stroke="#94a3b8" stroke-width="1.4" ${edge.conditional ? 'stroke-dasharray="4 3"' : ""} marker-end="url(#edge-tip)"/>`).join("")}
    ${workflow.nodes.map(node => {
      const [x, y] = POSITIONS[node.id];
      const width = x === 245 ? 158 : 136;
      const name = agentLabels[node.id] || node.label;
      return `<g class="node" data-node="${node.id}" tabindex="0" role="button" aria-label="${esc(name)}">
        <rect x="${x-width/2}" y="${y-16}" rx="8" width="${width}" height="32" fill="${node.id.startsWith("__") ? "#e8f1ff" : "white"}" stroke="#cbd5e1"/>
        <text x="${x}" y="${y+4}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a">${esc(name)}</text></g>`;
    }).join("")}</svg>`;
}

function historyEvents(run) {
  if (run?.events?.length && run.events.at(-1).kind === "finished") return run.events;
  if (run?.events?.length) return [...run.events, {kind: "finished", status: run.status, report_id: run.request_id}];
  if (!run) return [];
  return [...run.trace.map(step => ({
    kind: "node_finished", node: step.node,
    status: step.status === "ok" ? "completed" : step.status === "rejected" ? "retry" : "failed",
    trace: step,
  })), {kind: "finished", status: run.status, report_id: run.request_id}];
}

export async function workflowPage(root, ctx) {
  root.innerHTML = pageHead("Multi-Agent System", "Pantau eksekusi lima agent, percabangan, dan pemanggilan tool.") +
    '<div class="skeleton skeleton-body"></div>';
  const [workflow, runs, dataset] = await Promise.all([
    api("/api/graph"), api("/api/runs"), ctx.dataset || api("/api/dataset"),
  ]);
  ctx.dataset = dataset;
  if (!ctx.current()) return;
  const flow = {
    ...workflow,
    nodes: workflow.nodes.map(node => ({...node, id: nodeId(node.id), label: node.id === "telaah" ? STOPPED : node.label})),
    edges: workflow.edges.map(edge => ({...edge, source: nodeId(edge.source), target: nodeId(edge.target)})),
  };
  const provinces = dataset.processed.rows.map(row => row[0]);
  root.innerHTML = pageHead("Multi-Agent System", "Pantau eksekusi lima agent, percabangan, dan pemanggilan tool.",
    `<a class="button secondary" href="${esc(flow.studio_url)}" target="_blank" rel="noreferrer">${icon("external-link")}Buka LangGraph Studio</a>
    <a class="button secondary" href="https://smith.langchain.com/" target="_blank" rel="noreferrer">${icon("external-link")}Buka LangSmith</a>`) +
    panel("Jalankan Workflow", "Pilih rute dan mode eksekusi. Anda dapat menyesuaikan permintaan sebelum menjalankan.",
      `<form class="form-row" id="workflow-form">
        <label class="field">Jenis analisis<select id="workflow-route"><option value="national">Nasional</option><option value="profile">Provinsi</option><option value="statistics">Statistik</option></select></label>
        <label class="field" id="workflow-province-field" hidden>Provinsi<select id="workflow-province">${options(provinces, "Jawa Timur")}</select></label>
        <label class="field">Mode<select name="mode">${modeOptions(ctx.health?.groq_configured)}</select></label>${groqModelField()}
        <label class="field" style="flex:2;min-width:220px">Permintaan<input type="text" name="query" value="Analisis seluruh provinsi" maxlength="500" required></label>
        <button class="button" id="workflow-submit" type="submit" ${ctx.job ? "disabled" : ""}>${icon("play")}Jalankan Analisis</button>
      </form>
      <div class="preset-row">
        <span class="preset-label">Contoh cepat:</span>
        <button type="button" class="preset-pill" data-preset="Analisis seluruh provinsi" data-route="national">Analisis nasional</button>
        <button type="button" class="preset-pill" data-preset="Profil Jawa Timur" data-route="profile" data-province="Jawa Timur">Profil Jawa Timur</button>
        <button type="button" class="preset-pill" data-preset="Berapa siswa per rombel di Jawa Barat?" data-route="statistics" data-province="Jawa Barat">Statistik Jawa Barat</button>
      </div>
      <div class="section"><div class="list-row"><strong id="workflow-progress-label">Belum ada eksekusi dipilih</strong>
      <div id="workflow-report"></div></div><progress class="progress" id="workflow-progress" max="5" value="0"></progress></div>`) +
    `<div class="grid-board section">
    ${panel("Workflow LangGraph", "Garis putus-putus menandai rute kondisional. Pilih node untuk melihat detail.",
      `<div class="workflow" id="workflow-diagram">${diagram(flow)}</div>`, {icon: "network"})}
    <div class="stack">
      ${panel("Status Lima Agent", "Status berasal dari event yang dicatat saat workflow berjalan.", '<div id="agent-summary" class="agent-summary"></div>')}
      ${panel("Detail Node", "Input, output, tool, dan percobaan ulang.", '<div id="agent-details"></div>')}
    </div></div>
    <div class="grid-board grid-equal section">
      ${panel("Log Eksekusi", "Urutan event LangGraph dan perpindahan antar-node.", '<div class="log" id="workflow-log" aria-live="polite"></div>', {icon: "list-tree"})}
      ${panel("Riwayat Eksekusi", "Pilih eksekusi untuk meninjau status agent dan tool.", `<label class="field">Eksekusi tersimpan<select id="workflow-history">
      <option value="">Pilih eksekusi</option>${runs.map(run =>
        `<option value="${esc(run.id)}">${esc(date(run.date))} · ${esc(labels[run.mode] || run.mode)} · ${esc(run.query)}</option>`).join("")}</select></label><div id="workflow-history-links" class="action-row section"></div>`)}
    </div>`;

  const route = $("#workflow-route");
  const province = $("#workflow-province");
  const form = $("#workflow-form");
  const history = $("#workflow-history");
  const query = form.elements.query;
  const nodeNames = Object.fromEntries(flow.nodes.map(node => [node.id, agentLabels[node.id] || node.label]));
  let selected = "supervisor";
  let events = [];
  let historyVersion = 0;

  function prepareQuery() {
    $("#workflow-province-field").hidden = route.value === "national";
    query.value = route.value === "national" ? "Analisis seluruh provinsi" :
      route.value === "profile" ? `Profil ${province.value}` : `Statistik ${province.value}`;
  }

  const active = ctx.job?.query ? ctx.job : ctx.live.find(event => event.kind === "started");
  if (active) {
    const supervisor = ctx.live.find(event => event.kind === "node_finished" && event.node === "supervisor");
    const intent = active.intent || supervisor?.output?.intent;
    route.value = intent === "profile" || intent === "statistics" ? intent : "national";
    const selectedProvince = supervisor?.output?.province;
    if (provinces.includes(selectedProvince)) province.value = selectedProvince;
    $("#workflow-province-field").hidden = route.value === "national";
    query.value = active.query;
    form.elements.mode.value = active.mode;
  }
  bindGroqModel(form, ctx);
  route.onchange = province.onchange = prepareQuery;
  $$("[data-preset]", root).forEach(pill => {
    pill.onclick = () => {
      route.value = pill.dataset.route;
      if (pill.dataset.province && provinces.includes(pill.dataset.province)) province.value = pill.dataset.province;
      $("#workflow-province-field").hidden = route.value === "national";
      query.value = pill.dataset.preset;
      query.focus();
    };
  });
  form.onsubmit = event => {
    event.preventDefault();
    const values = new FormData(form);
    ctx.run(query.value, values.get("mode"), values.get("model"));
  };

  function render() {
    const latest = {};
    const starts = {};
    const tools = {};
    const transitions = new Set();
    let final;
    for (const event of events) {
      if (event.kind === "started") transitions.add("__start__:supervisor");
      if (event.kind === "node_started") {
        starts[event.node] = event;
        latest[event.node] = {...event, status: "running"};
        if (event.previous) transitions.add(`${event.previous}:${event.node}`);
      }
      if (event.kind === "node_finished" || event.kind === "node_skipped") {
        latest[event.node] = event;
        if (event.trace?.events?.length) (tools[event.node] ||= []).push(...event.trace.events);
      }
      if (event.kind === "finished") {
        final = event;
        const last = [...events].reverse().find(item => item.kind === "node_finished" &&
          ["laporan", "statistik", STOPPED].includes(item.node));
        if (last) transitions.add(`${last.node}:__end__`);
      }
    }
    const state = node => latest[node]?.status || (latest[node]?.kind === "node_skipped" || final ? "skipped" : "pending");
    const agents = ctx.data.agents;
    const resolved = agents.filter(agent => ["completed", "failed", "skipped"].includes(state(agent.id))).length;
    $("#workflow-progress").value = resolved;
    $("#workflow-progress-label").textContent = final ? `${labels[final.status] || final.status} · ${resolved}/${agents.length} agent diproses` :
      events.length ? `Workflow berjalan · ${resolved}/${agents.length} agent diproses` : "Belum ada eksekusi dipilih";
    $("#workflow-report").innerHTML = final?.report_id ?
      `<a class="button secondary small" href="#laporan/${esc(final.report_id)}">${icon("file-text")}${final.status === "completed" ? "Buka Laporan" : "Lihat penyebabnya"}</a>` : "";
    if (final?.report_id && ![...history.options].some(option => option.value === final.report_id)) {
      const started = events.find(event => event.kind === "started");
      history.add(new Option(`${date(final.at)} · ${labels[started?.mode] || ""} · ${started?.query || "Analisis"}`,
        final.report_id), 1);
      history.value = final.report_id;
    }
    $("#workflow-submit").disabled = Boolean(ctx.job);
    history.disabled = Boolean(ctx.job);
    $$("[data-node]", root).forEach(item => {
      item.setAttribute("class", `node ${state(item.dataset.node)} ${selected === item.dataset.node ? "selected" : ""}`);
    });
    $$("[data-edge]", root).forEach(item => item.classList.toggle("active", transitions.has(item.dataset.edge)));
    $("#agent-summary").innerHTML = agents.map((agent, index) => `<button type="button" data-agent="${agent.id}"
      class="agent-row ${selected === agent.id ? "selected" : ""}">
      <span class="agent-row-left">
        <span class="agent-step">${index + 1}</span>
        <span><strong>${esc(agent.name)}</strong>
        ${latest[agent.id]?.duration_ms != null ? `<small>${number(latest[agent.id].duration_ms, 0)} ms</small>` : ""}</span>
      </span>
      ${statusChip(state(agent.id))}</button>`).join("");
    const current = latest[selected];
    const agent = agents.find(item => item.id === selected);
    const entries = tools[selected] || [];
    const workTools = entries.filter(entry => entry.tool);
    const errors = entries.filter(entry => entry.error || entry.format_attempt);
    const model = [...entries].reverse().find(entry => entry.model)?.model;
    const io = (label, value) => value && Object.keys(value).length ?
      `<details><summary>${label}</summary><pre>${esc(JSON.stringify(value, null, 2))}</pre></details>` : "";
    $("#agent-details").innerHTML = `<h3>${esc(agent?.name || nodeNames[selected])}</h3>
      <p class="muted" style="font-size:.82rem">${esc(agent?.description || "Tahap kontrol atau keluaran pada workflow.")}</p>
      <div class="map-legend">${statusChip(state(selected))}
      ${starts[selected] ? `<span>Mulai ${clock(starts[selected].at)} WIB</span>` : ""}
      ${current?.duration_ms != null ? `<span>${number(current.duration_ms, 0)} ms</span>` : ""}
      ${model ? `<span>${esc(model)}</span>` : ""}</div>
      ${workTools.length ? `<details><summary>Tool history (${workTools.length})</summary><pre>${esc(JSON.stringify(workTools, null, 2))}</pre></details>` : ""}
      ${io("Ringkasan input", starts[selected]?.input)}
      ${io("Ringkasan output", current?.output || entries.findLast(entry => entry.structured_response)?.structured_response)}
      ${errors.length ? io("Error dan percobaan ulang", errors) : ""}`;
    const log = $("#workflow-log");
    log.innerHTML = events.length ? events.map(event => {
      let summary;
      if (event.kind === "node_started") summary = `${nodeNames[event.node]} dimulai${event.previous ? ` setelah ${nodeNames[event.previous]}` : ""}.`;
      if (event.kind === "node_finished") summary = `${nodeNames[event.node]} · ${labels[event.status] || event.status}${event.duration_ms != null ? ` · ${event.duration_ms} ms` : ""}${event.output?.errors?.length ? ` · ${event.output.errors.join(" ")}` : ""}`;
      if (event.kind === "node_skipped") summary = `${nodeNames[event.node]} dilewati oleh rute ini.`;
      if (event.kind === "started") summary = `Eksekusi dimulai · ${labels[event.mode] || event.mode}${event.model ? ` · model utama ${event.model}` : ""}.`;
      if (event.kind === "finished") summary = `Eksekusi ${labels[event.status]?.toLowerCase() || event.status}. ${event.errors?.join(" ") || ""}`;
      return summary ? `<div class="log-row"><time>${clock(event.at)}</time><span>${esc(summary)}</span></div>` : "";
    }).join("") : empty("Event akan muncul setelah eksekusi dimulai.", "activity");
    if (ctx.job) log.scrollTop = log.scrollHeight;
    icons();
  }

  root.onclick = event => {
    const node = event.target.closest("[data-node], [data-agent]");
    if (node) { selected = node.dataset.node || node.dataset.agent; render(); }
  };
  $("#workflow-diagram").onkeydown = event => {
    if ((event.key === "Enter" || event.key === " ") && event.target.dataset.node) {
      event.preventDefault();
      selected = event.target.dataset.node;
      render();
    }
  };
  history.onchange = async () => {
    const version = ++historyVersion;
    try {
      const run = history.value ? await api(`/api/runs/${history.value}`) : null;
      if (version !== historyVersion || !ctx.current() || ctx.job) return;
      events = displayEvents(historyEvents(run));
      $("#workflow-history-links").innerHTML = run ? `<a class="button secondary small" href="#laporan/${esc(run.request_id)}">${icon("file-text")}Detail Eksekusi</a>
        ${fileLink(run.request_id, "trace.json", "Trace JSON")}` : "";
      render();
    } catch (error) { if (ctx.current()) toast(error.message, true); }
  };
  ctx.onWorkflow = latestEvents => {
    events = displayEvents(latestEvents);
    render();
  };
  if (ctx.job || ctx.live.length) ctx.onWorkflow(ctx.live);
  else if (runs.length) {
    history.value = runs[0].id;
    void history.onchange();
    render();
  } else render();
}
