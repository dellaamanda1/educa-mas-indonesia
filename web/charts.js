import {$, COLORS, clusterName, number} from "./ui.js";

let charts = [];
let map = null;
let geojson;
let mapRevision = 0;

export function clearVisuals() {
  charts.forEach(chart => chart.destroy());
  charts = [];
  map?.remove();
  map = null;
  mapRevision += 1;
}

function chart(id, config, description) {
  const canvas = document.getElementById(id);
  if (!canvas || !window.Chart) return;
  const old = Chart.getChart(canvas);
  if (old) {
    charts = charts.filter(current => current !== old);
    old.destroy();
  }
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", description);
  Chart.defaults.font.family = "Jakarta, sans-serif";
  Chart.defaults.color = "#53647a";
  config.options = {
    maintainAspectRatio: false, responsive: true,
    animation: matchMedia("(prefers-reduced-motion: reduce)").matches ? false : {duration: 300},
    ...config.options,
  };
  charts.push(new Chart(canvas, config));
}

const basicScale = {grid: {color: "#e8eef5"}, border: {display: false}, ticks: {padding: 6}};
const legend = {position: "bottom", labels: {usePointStyle: true, boxWidth: 9, padding: 13}};
const color = label => COLORS[label] || "#9aa9bd";

export function donut(id, clusters) {
  chart(id, {
    type: "doughnut",
    data: {labels: clusters.map(group => clusterName(group.label)), datasets: [{
      data: clusters.map(group => group.size), backgroundColor: clusters.map(group => color(group.label)),
      hoverOffset: 5, borderColor: "white", borderWidth: 5,
    }]},
    options: {cutout: "75%", plugins: {legend: {display: false}}},
  }, "Diagram donat jumlah provinsi menurut klaster");
}

export function distribution(id, clusters) {
  chart(id, {
    type: "bar",
    data: {labels: clusters.map(group => clusterName(group.label)), datasets: [{
      data: clusters.map(group => group.size), backgroundColor: clusters.map(group => color(group.label)),
      borderRadius: 7, maxBarThickness: 64,
    }]},
    options: {scales: {x: {grid: {display: false}}, y: {...basicScale, beginAtZero: true, ticks: {precision: 0}}},
      plugins: {legend: {display: false}}},
  }, "Diagram batang jumlah provinsi per klaster");
}

export function indicatorsChart(id, indicators, series) {
  chart(id, {
    type: "bar",
    data: {labels: indicators.map(item => item.label), datasets: series.map(group => ({
      label: group.name, data: indicators.map(item => group.values[item.id]), backgroundColor: group.color,
      borderRadius: 5, maxBarThickness: 34,
    }))},
    options: {scales: {x: {grid: {display: false}}, y: {...basicScale, beginAtZero: true}},
      plugins: {legend, tooltip: {callbacks: {
        label: item => `${item.dataset.label} · ${number(item.parsed.y)} ${indicators[item.dataIndex].unit}`,
      }}}},
  }, "Perbandingan tiga indikator SD. Satuan masing-masing indikator tersedia pada tooltip.");
}

export function scatter(id, rows, clusters) {
  chart(id, {
    type: "scatter",
    data: {datasets: clusters.map(group => ({
      label: clusterName(group.label), backgroundColor: color(group.label), pointRadius: 5, pointHoverRadius: 8,
      data: rows.filter(row => row.label === group.label).map(row => ({
        x: row.pc1, y: row.pc2, name: row.province,
      })),
    }))},
    options: {scales: {x: {...basicScale, title: {display: true, text: "Komponen utama 1"}},
      y: {...basicScale, title: {display: true, text: "Komponen utama 2"}}},
      plugins: {legend, tooltip: {callbacks: {label: item => item.raw.name}}}},
  }, "Proyeksi PCA hasil K-Means menurut provinsi");
}

export function candidateChart(id, candidates, baseline) {
  chart(id, {
    type: "bar",
    data: {labels: candidates.map(item => `k = ${item.k}`), datasets: [{
      label: "Silhouette", data: candidates.map(item => item.silhouette), maxBarThickness: 65,
      backgroundColor: candidates.map(item => item.k === baseline ? "#2563eb" : "#93c5fd"), borderRadius: 7,
    }]},
    options: {scales: {x: {grid: {display: false}}, y: {...basicScale, suggestedMin: 0}},
      plugins: {legend: {display: false}, tooltip: {callbacks: {label: item => `Silhouette ${number(item.parsed.y, 4)}`}}}},
  }, "Perbandingan silhouette score beberapa jumlah klaster");
}

export async function indonesiaMap(id, rows, selected) {
  const element = document.getElementById(id);
  if (!element || !window.L) return;
  const version = mapRevision;
  try {
    geojson ||= fetch("/web/vendor/indonesia.geojson").then(response => {
      if (!response.ok) throw new Error("GeoJSON tidak tersedia");
      return response.json();
    }).catch(error => { geojson = null; throw error; });
    const data = await geojson;
    if (version !== mapRevision || !element.isConnected) return;
    const byProvince = new Map(rows.map(row => [row.province, row]));
    map = L.map(element, {scrollWheelZoom: false, attributionControl: true, zoomSnap: 0.25});
    map.attributionControl.setPrefix(false);
    map.attributionControl.addAttribution('<a href="https://github.com/denyherianto/indonesia-geojson-topojson-maps-with-38-provinces" target="_blank" rel="noreferrer">Batas provinsi · Deny Herianto</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>');
    const province = feature => {
      const name = feature.properties.PROVINSI;
      return name === "Daerah Istimewa Yogyakarta" ? "DI Yogyakarta" : name;
    };
    const layer = L.geoJSON(data, {
      style: feature => ({color: "#ffffff", weight: 1.1, fillOpacity: .74,
        fillColor: color(byProvince.get(province(feature))?.label), className: "province-shape"}),
      onEachFeature: (feature, path) => {
        const name = province(feature);
        const row = byProvince.get(name);
        const text = document.createElement("span");
        text.textContent = `${name} · ${clusterName(row?.label)}`;
        path.bindTooltip(text, {sticky: true});
        const open = () => selected(name);
        path.on("mouseover", () => path.setStyle({color: "#0f172a", weight: 1.9, fillOpacity: .96}));
        path.on("mouseout", () => layer.resetStyle(path));
        path.on("click", open);
        path.on("add", () => {
          const target = path.getElement();
          target?.setAttribute("tabindex", "0");
          target?.setAttribute("role", "button");
          target?.setAttribute("aria-label", text.textContent);
          target?.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); }
          });
        });
      },
    }).addTo(map);
    const fit = () => map.fitBounds(layer.getBounds(), {padding: [10, 12], animate: false});
    fit();
    map.on("resize", fit);
    $(".leaflet-control-zoom-in", element)?.setAttribute("aria-label", "Perbesar peta");
    $(".leaflet-control-zoom-out", element)?.setAttribute("aria-label", "Perkecil peta");
  } catch {
    if (version === mapRevision) element.textContent = "Peta provinsi tidak dapat dimuat.";
  }
}
