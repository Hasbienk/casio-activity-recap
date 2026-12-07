/* Activity Recap: front end tanpa build step (vanilla JS). */
"use strict";

const $view = document.getElementById("view");
const KIND = { training: "Pelatihan", competition: "Kompetisi", program: "Program" };
const KIND_COLOR = { training: "#2f5bd3", competition: "#b97806", program: "#13917f" };
const KIND_TINT = { training: "#eef2fd", competition: "#fbf4e6", program: "#e7f5f2" };
const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const STATIC = !!window.STATIC_MODE;           // true di GitHub Pages (tanpa server)
const ASSETS = window.ASSET_BASE || "/static";
const ICONS = ASSETS + "/img/icons.svg";
const verifyHref = (code) => (STATIC ? "#/verify/" : "/verify/") + encodeURIComponent(code);

const fmt = (n) => (n == null ? "-" : Number(n).toLocaleString("id-ID"));
const fmtDate = (d, opt = { day: "numeric", month: "long", year: "numeric" }) =>
  d ? new Date(d + (d.length === 10 ? "T00:00:00" : "")).toLocaleDateString("id-ID", opt) : "-";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icon = (n, cls = "ic") => `<svg class="${cls}" aria-hidden="true"><use href="${ICONS}#i-${n}"/></svg>`;
const kindTag = (k) => `<span class="kind ${esc(k)}">${esc(KIND[k] || k)}</span>`;
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function token() { try { return localStorage.getItem("adminToken") || ""; } catch { return ""; } }
function setToken(t) { try { localStorage.setItem("adminToken", t); } catch { /* storage tidak tersedia */ } }

function toast(msg, isError = false) {
  const el = document.getElementById("toast");
  el.innerHTML = icon(isError ? "circle-alert" : "check") + `<span>${esc(msg)}</span>`;
  el.className = "show" + (isError ? " error" : "");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.className = isError ? "error" : ""), 3800);
}

async function api(path, opts = {}) {
  if (STATIC) return staticApi(path, opts);
  const headers = { ...(opts.headers || {}) };
  if (opts.json !== undefined) { headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(opts.json); }
  if (token()) headers["X-Admin-Token"] = token();
  const res = await fetch("/api" + path, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = data.detail;
    let msg = typeof d === "string" ? d : d?.message || `Permintaan gagal (kode ${res.status}).`;
    if (res.status === 401 || res.status === 403) msg = "Token admin salah atau belum diisi. Simpan token di halaman Admin.";
    const err = new Error(msg); err.status = res.status; err.data = d; throw err;
  }
  return data;
}

async function waitJob(id, onTick) {
  for (let i = 0; i < 600; i++) {
    const job = await api(`/jobs/${id}`);
    if (onTick) onTick(job);
    if (job.status === "done" || job.status === "failed") return job;
    await sleep(700);
  }
  throw new Error("Tugas belum selesai setelah 7 menit. Cek halaman Admin.");
}

/* Gambar ulang grafik saat lebar wadahnya berubah (HP diputar, jendela diubah ukurannya). */
function responsive(el, draw) {
  draw();
  if (!("ResizeObserver" in window)) return;
  let w = el.clientWidth, t = null;
  const ro = new ResizeObserver(() => {
    if (!document.body.contains(el)) return ro.disconnect();
    if (Math.abs(el.clientWidth - w) < 24) return;
    w = el.clientWidth; clearTimeout(t); t = setTimeout(draw, 150);
  });
  ro.observe(el);
}

/* ---------------------------------------------------------------- tooltip */
const tip = document.getElementById("tip");
function showTip(ev, html) {
  tip.innerHTML = html; tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x, y;
  if (ev.clientX != null && ev.type.startsWith("mouse")) { x = ev.clientX + 14; y = ev.clientY + 14; }
  else { const b = ev.target.getBoundingClientRect(); x = b.right + 8; y = b.top; }
  if (x + r.width > innerWidth - 8) x = innerWidth - r.width - 8;
  if (y + r.height > innerHeight - 8) y = innerHeight - r.height - 8;
  tip.style.left = x + "px"; tip.style.top = y + "px";
}
const hideTip = () => (tip.hidden = true);
function bindTips(root, getHtml) {
  $$("[data-tip]", root).forEach((el) => {
    const h = (e) => showTip(e, getHtml(el));
    el.addEventListener("mousemove", h); el.addEventListener("focus", h);
    el.addEventListener("mouseleave", hideTip); el.addEventListener("blur", hideTip);
  });
}

/* ---------------------------------------------------------------- animasi kecil */
function countUp(el, to, ms = 900) {
  if (REDUCED || !to) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(Math.round(to * e));
    if (p < 1) el._raf = requestAnimationFrame(step);
  };
  cancelAnimationFrame(el._raf);
  el._raf = requestAnimationFrame(step);
}
function onVisible(el, fn) {
  if (!("IntersectionObserver" in window)) return fn();
  const io = new IntersectionObserver((ents) => { if (ents.some((e) => e.isIntersecting)) { io.disconnect(); fn(); } }, { threshold: 0.1 });
  io.observe(el);
}

/* ---------------------------------------------------------------- sampul: grafik fungsi di kertas grafik */
const CURVES = [
  { f: (x) => 1.8 * Math.sin(x), t: "y = 1,8 sin x" },
  { f: (x) => 0.11 * x * x - 1.9, t: "y = 0,11x² − 1,9" },
  { f: (x) => 0.025 * x ** 3 - 0.5 * x, t: "y = 0,025x³ − 0,5x" },
  { f: (x) => 2.4 * Math.exp(-0.18 * (x + 6)) * Math.sin(2 * x), t: "y = 2,4e^(−0,18(x+6)) sin 2x" },
  { f: (x) => Math.abs(x) * 0.55 - 1.8, t: "y = 0,55|x| − 1,8" },
  { f: (x) => 1.6 * Math.cos(x / 1.4) + 0.4, t: "y = 1,6 cos(x/1,4) + 0,4" },
  { f: (x) => 2 * Math.tanh(x / 1.5), t: "y = 2 tanh(x/1,5)" },
  { f: (x) => Math.sin(x) + Math.sin(2.3 * x) * 0.6, t: "y = sin x + 0,6 sin 2,3x" },
];
function cover(e, w = 320, h = 160) {
  if (e.cover_thumb) return `<img src="/files/thumbs/${esc(e.cover_thumb)}" alt="Foto ${esc(e.title)}" loading="lazy">`;
  const c = KIND_COLOR[e.kind] || "#2f5bd3", bg = KIND_TINT[e.kind] || "#eef2fd";
  const cv = CURVES[(e.id * 7 + 3) % CURVES.length];
  const ux = w / 12, uy = h / 6.4, cx = w / 2, cy = h / 2;
  let grid = "";
  for (let x = cx % ux; x < w; x += ux) grid += `M${x.toFixed(1)} 0V${h}`;
  for (let y = cy % uy; y < h; y += uy) grid += `M0 ${y.toFixed(1)}H${w}`;
  let d = "";
  for (let i = 0; i <= 120; i++) {
    const x = -6 + (12 * i) / 120, y = Math.max(-3.4, Math.min(3.4, cv.f(x)));
    d += (i ? "L" : "M") + (cx + x * ux).toFixed(1) + " " + (cy - y * uy).toFixed(1);
  }
  const tx = 2.2 + (e.id % 3), ty = cv.f(tx), px = cx + tx * ux, py = cy - Math.max(-3.4, Math.min(3.4, ty)) * uy;
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Ilustrasi grafik fungsi ${esc(cv.t)}">
    <rect width="${w}" height="${h}" fill="${bg}"/>
    <path d="${grid}" stroke="${c}" stroke-opacity=".12" stroke-width="1" vector-effect="non-scaling-stroke"/>
    <path d="M0 ${cy}H${w}M${cx} 0V${h}" stroke="${c}" stroke-opacity=".35" stroke-width="1.2" vector-effect="non-scaling-stroke"/>
    <path d="M${px} ${py}V${cy}M${px} ${py}H${cx}" stroke="${c}" stroke-opacity=".5" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>
    <path d="${d}" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
    <circle cx="${px}" cy="${py}" r="${(h / 36).toFixed(1)}" fill="#fff" stroke="${c}" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
    <text x="${w - 14}" y="${(h / 13 + 12).toFixed(1)}" text-anchor="end" font-family="Jakarta, sans-serif" font-style="italic" font-size="${(h / 13).toFixed(1)}" fill="${c}" fill-opacity=".85">${esc(cv.t)}</text>
  </svg>`;
}

function eventCard(e) {
  const peserta = e.reported_participants || e.registered || e.scored;
  return `<a class="ev" href="#/kegiatan/${e.id}">
    <span class="cover">${cover(e)}</span>
    <div class="ev-body">
      ${kindTag(e.kind)}
      <h3>${esc(e.title)}</h3>
      <div class="meta"><span>${icon("calendar")}${fmtDate(e.start_date)}</span>${e.province ? `<span>${icon("map-pin")}${esc(e.province)}</span>` : ""}</div>
      <div class="ev-foot">
        ${peserta ? `<span>${icon("users")}${fmt(peserta)} peserta</span>` : ""}
        ${+e.photos ? `<span>${icon("image")}${fmt(e.photos)} foto</span>` : ""}
        <span>${icon("eye")}${fmt(e.views)}</span>
      </div>
    </div>
  </a>`;
}

const lcd = (label, value, cls = "") => `<div class="lcd ${cls}">
  ${label != null ? `<div class="lcd-label"><span class="lcd-ghost" aria-hidden="true">~~~~~~~~~~~~~~</span><span class="lv">${esc(label)}</span></div>` : ""}
  <div class="lcd-value"><span class="lcd-ghost" aria-hidden="true">8888888</span><span class="vv">${value}</span></div>
</div>`;

const emptyState = (ic, text, extra = "") => `<div class="empty">${icon(ic)}<p>${text}</p>${extra}</div>`;

/* ---------------------------------------------------------------- grafik */
function timelineChart(items, W = 1000) {
  const narrow = W < 560;                       // di HP: grafik digambar ulang sesuai lebar layar
  const H = narrow ? 300 : 270, L = narrow ? 74 : 112, R = narrow ? 14 : 30, T = 26, B = 34;
  const lanes = ["training", "competition", "program"];
  const laneY = (k) => T + 30 + lanes.indexOf(k) * ((H - T - B - 50) / 2);
  const ts = items.map((e) => +new Date(e.start_date));
  const pad = 1000 * 60 * 60 * 24 * 75;
  const x0 = Math.min(...ts) - pad, x1 = Math.max(...ts) + pad;
  const sx = (t) => L + ((t - x0) / (x1 - x0)) * (W - L - R);
  const max = Math.max(...items.map((e) => e.reported || 0), 1);
  const rr = (n) => (narrow ? 5 : 6) + (narrow ? 15 : 24) * Math.sqrt((n || 0) / max);
  let years = "";
  for (let y = new Date(x0).getFullYear() + 1; y <= new Date(x1).getFullYear(); y++) {
    const x = sx(+new Date(`${y}-01-01T00:00:00`));
    years += `<line class="grid-line" x1="${x}" x2="${x}" y1="${T - 6}" y2="${H - B}"/><text x="${x + 4}" y="${H - B + 20}">${narrow ? "’" + String(y).slice(2) : y}</text>`;
  }
  const laneLines = lanes.map((k) => `<line class="grid-line" x1="${L - 8}" x2="${W - R}" y1="${laneY(k)}" y2="${laneY(k)}" stroke-dasharray="2 5"/>
    <text class="lane-label" x="0" y="${laneY(k) + 4}">${KIND[k]}</text>`).join("");
  const sorted = [...items].sort((a, b) => (b.reported || 0) - (a.reported || 0));
  const dots = sorted.map((e) => {
    const x = sx(+new Date(e.start_date)), y = laneY(e.kind), r = rr(e.reported);
    return `<circle class="dot" data-tip data-id="${e.id}" tabindex="0" role="link" aria-label="${esc(e.title)}, ${fmtDate(e.start_date)}"
      cx="${x}" cy="${y}" r="${REDUCED ? r : 0}" data-r="${r}" fill="${KIND_COLOR[e.kind]}" fill-opacity=".9"/>`;
  }).join("");
  const labels = sorted.filter((e) => rr(e.reported) > (narrow ? 9 : 12)).map((e) =>
    `<text class="dot-label" x="${sx(+new Date(e.start_date))}" y="${laneY(e.kind) - rr(e.reported) - 7}" text-anchor="middle" style="pointer-events:none">${fmt(e.reported)}</text>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Linimasa kegiatan">${years}${laneLines}${dots}${labels}</svg>`;
}

function mountTimeline(el, items) {
  responsive(el, () => drawTimeline(el, items));
}
function drawTimeline(el, items) {
  el.innerHTML = timelineChart(items, Math.max(320, Math.round(el.clientWidth)));
  const byId = Object.fromEntries(items.map((e) => [e.id, e]));
  bindTips(el, (d) => {
    const e = byId[d.dataset.id];
    return `<strong>${esc(e.title)}</strong>${fmtDate(e.start_date)}<br><span>${e.reported ? fmt(e.reported) + " peserta menurut artikel" : "Jumlah peserta tidak disebut"}</span>`;
  });
  $$(".dot", el).forEach((d) => {
    const go = () => (location.hash = `#/kegiatan/${d.dataset.id}`);
    d.addEventListener("click", go);
    d.addEventListener("keydown", (k) => { if (k.key === "Enter") go(); });
  });
  if (!REDUCED) onVisible(el, () => $$(".dot", el).forEach((d, i) => setTimeout(() => d.setAttribute("r", d.dataset.r), 60 * i)));
}

const PROV_XY = { "DKI Jakarta": [260.4, 268.5], "Jawa Barat": [276.4, 283.5], "Jawa Tengah": [336.1, 285.6], "DI Yogyakarta": [335.4, 302.8], "Jawa Timur": [386.2, 291], "Banten": [245.5, 266.8], "Bali": [438.4, 321.1], "Sumatera Barat": [121.9, 156.3] };
const PROV_LABEL = { "DKI Jakarta": ["end", -1, 0], "Jawa Barat": ["middle", 0, 1], "Jawa Tengah": ["start", 1, -1], "Bali": ["start", 1, 0], "Sumatera Barat": ["start", 1, 0] };
let mapPath = null;
async function mountMap(el, provinces) {
  if (!mapPath) {
    const txt = await fetch(ASSETS + "/img/indonesia.svg").then((r) => r.text());
    mapPath = (txt.match(/ d="([^"]+)"/) || [])[1] || "";
  }
  const list = provinces.filter((p) => PROV_XY[p.province]);
  const max = Math.max(...list.map((p) => +p.reported), 1);
  const rr = (n) => 7 + 30 * Math.sqrt(n / max);
  const items = [...list].sort((a, b) => b.reported - a.reported).map((p, i) => {
    const [x, y] = PROV_XY[p.province], r = rr(+p.reported);
    const [anchor, dx, dy] = PROV_LABEL[p.province] || ["start", 1, 0];
    const lx = x + dx * (r + 6), ly = y + (dy === 0 ? 5 : dy * (r + 8) + (dy > 0 ? 6 : 0));
    return `${i === 0 ? `<circle class="pulse" cx="${x}" cy="${y}" r="${r}"/>` : ""}
      <circle class="bubble" data-tip data-p="${esc(p.province)}" tabindex="0" cx="${x}" cy="${y}" r="${r}" style="animation-delay:${i * 120}ms" aria-label="${esc(p.province)}: ${fmt(p.reported)} peserta"/>
      <text class="map-label" x="${lx}" y="${ly}" text-anchor="${anchor}">${esc(p.province)}</text>`;
  }).join("");
  el.innerHTML = `<svg viewBox="70 110 420 240" role="group" aria-label="Peta sebaran peserta per provinsi"><path class="land" d="${mapPath}"/>${items}</svg>`;
  const by = Object.fromEntries(list.map((p) => [p.province, p]));
  bindTips(el, (d) => { const p = by[d.dataset.p]; return `<strong>${esc(p.province)}</strong>${fmt(p.reported)} peserta<br><span>${p.trainings} pelatihan, ${p.competitions} kompetisi</span>`; });
}

function histogram(buckets, { pass = 60, W = 600, H = 250 } = {}) {
  const narrow = W < 460;
  const L = 44, R = 10, T = 16, B = 34;
  const max = Math.max(...buckets.map((b) => b.n), 1);
  const nice = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / nice) * nice;
  const bw = (W - L - R) / buckets.length;
  const sy = (v) => H - B - (v / top) * (H - T - B);
  let grid = "";
  for (let i = 0; i <= 4; i++) { const v = (top / 4) * i; grid += `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${sy(v)}" y2="${sy(v)}"/><text x="${L - 8}" y="${sy(v) + 4}" text-anchor="end">${fmt(Math.round(v))}</text>`; }
  const bars = buckets.map((b, i) => {
    const x = L + i * bw + 1, y = sy(b.n), h = H - B - y;
    const fill = b.from >= pass ? "#2f5bd3" : "#9fb3ea";
    return `<rect class="bar" data-tip data-i="${i}" tabindex="0" x="${x}" width="${bw - 2}" y="${REDUCED ? y : H - B}" height="${REDUCED ? h : 0}" data-y="${y}" data-h="${h}" rx="4" fill="${fill}"/>
      ${narrow && i % 2 ? "" : `<text x="${x + bw / 2 - 1}" y="${H - B + 18}" text-anchor="middle">${b.from}</text>`}`;
  }).join("");
  const px = L + (pass / 100) * (W - L - R);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Sebaran nilai">${grid}${bars}
    <line x1="${px}" x2="${px}" y1="${T - 6}" y2="${H - B}" stroke="#182033" stroke-width="1.5" stroke-dasharray="4 4"/>
    <text x="${px + 6}" y="${T + 4}" style="fill:#182033;font-weight:700"${px + 120 > W ? ' text-anchor="end" dx="-12"' : ""}>${narrow ? "Lulus ≥ " : "Batas lulus "}${pass}</text></svg>`;
}
function mountHistogram(el, buckets, opt = {}) {
  responsive(el, () => drawHistogram(el, buckets, opt));
}
function drawHistogram(el, buckets, opt) {
  const W = Math.max(300, Math.round(el.clientWidth));
  el.innerHTML = histogram(buckets, { ...opt, W, H: Math.round(Math.min(300, Math.max(220, W * 0.55))) });
  bindTips(el, (d) => { const b = buckets[d.dataset.i]; return `<strong>Nilai ${b.from} sampai ${b.to}</strong>${fmt(b.n)} peserta`; });
  if (!REDUCED) onVisible(el, () => $$(".bar", el).forEach((b, i) => setTimeout(() => { b.setAttribute("y", b.dataset.y); b.setAttribute("height", b.dataset.h); }, 40 * i)));
}

/* ---------------------------------------------------------------- kalkulator di beranda */
function calculator(keys) {
  return `<div class="calc" aria-label="Kalkulator angka kegiatan">
    <div class="calc-top"><span class="calc-name">ACTIVITY RECAP<small>AR-2026</small></span><span class="solar" aria-hidden="true"><i></i><i></i><i></i><i></i></span></div>
    <div class="lcd" aria-live="polite">
      <div class="lcd-flags" aria-hidden="true"><span>S</span><span class="off">A</span><span>Σ</span><span class="off">M</span><span>D</span><span class="off">FIX</span></div>
      <div class="lcd-label"><span class="lcd-ghost" aria-hidden="true">~~~~~~~~~~~~~~</span><span class="lv"></span></div>
      <div class="lcd-value"><span class="lcd-ghost" aria-hidden="true">8888888</span><span class="vv">0</span></div>
    </div>
    <div class="keys">
      ${keys.map((k, i) => `<button class="key" data-k="${i}" aria-pressed="false"><span class="fn">${k.fn}</span>${k.key}</button>`).join("")}
      <button class="key num" data-num="7">7</button><button class="key num" data-num="8">8</button><button class="key num" data-num="9">9</button><button class="key ac" data-ac>AC</button>
    </div>
    <p class="calc-hint">Tekan tombol untuk melihat angka lain</p>
  </div>`;
}
function runCalculator(root, keys) {
  const lv = $(".lcd .lv", root), vv = $(".lcd .vv", root);
  let cur = -1, auto = null, typed = "";
  const show = (i) => {
    cur = i; typed = "";
    $$(".key[data-k]", root).forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.k === i)));
    lv.textContent = keys[i].lcd;
    countUp(vv, keys[i].value, 1100);
  };
  const stopAuto = () => { clearInterval(auto); auto = null; };
  $$(".key[data-k]", root).forEach((b) => (b.onclick = () => { stopAuto(); show(+b.dataset.k); }));
  $$(".key[data-num]", root).forEach((b) => (b.onclick = () => {
    stopAuto(); cancelAnimationFrame(vv._raf);
    typed = (typed + b.dataset.num).slice(-7); lv.textContent = "INPUT"; vv.textContent = typed;
    $$(".key[data-k]", root).forEach((k) => k.setAttribute("aria-pressed", "false"));
  }));
  $("[data-ac]", root).onclick = () => { stopAuto(); cancelAnimationFrame(vv._raf); typed = ""; lv.textContent = ""; vv.textContent = "0"; $$(".key[data-k]", root).forEach((k) => k.setAttribute("aria-pressed", "false")); };
  setTimeout(() => show(0), REDUCED ? 0 : 500);
  if (!REDUCED) auto = setInterval(() => { if (!document.body.contains(root)) return stopAuto(); show((cur + 1) % keys.length); }, 3400);
}

/* ---------------------------------------------------------------- media & story */
const thumbUrl = (f) => `/files/thumbs/${encodeURIComponent(f)}`;
const videoUrl = (f) => `/files/videos/${encodeURIComponent(f)}`;
const fmtDur = (s) => { s = Math.round(s || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

function mediaTile(m) {
  if (m.status !== "ready") {
    const failed = m.status === "failed";
    return `<figure><div class="pending">${icon(failed ? "circle-alert" : m.kind === "video" ? "film" : "clock")}<br>${
      failed ? (m.kind === "video" ? "Video gagal diproses" : "Foto gagal diproses") : m.kind === "video" ? "Video sedang diproses" : "Thumbnail sedang dibuat"}</div></figure>`;
  }
  if (m.kind === "video") {
    return `<figure><button class="vid" data-video="${videoUrl(m.video_file)}" data-poster="${thumbUrl(m.thumb_md)}" aria-label="Putar video ${esc(m.filename)}">
      <img loading="lazy" src="${thumbUrl(m.thumb_sm)}" alt=""><span class="play">${icon("play")}</span><span class="dur">${fmtDur(m.duration_s)}</span></button></figure>`;
  }
  return `<figure><button data-full="${thumbUrl(m.thumb_md)}" aria-label="Perbesar ${esc(m.filename)}"><img loading="lazy" src="${thumbUrl(m.thumb_sm)}" alt="${esc(m.filename)}"></button></figure>`;
}
function bindLightbox(root) {
  const lb = document.getElementById("lightbox"), img = $("img", lb), vid = $("video", lb);
  $$(".gallery button", root).forEach((b) => (b.onclick = () => {
    if (b.dataset.video) { img.hidden = true; vid.hidden = false; vid.poster = b.dataset.poster; vid.src = b.dataset.video; lb.showModal(); vid.play().catch(() => {}); }
    else { vid.hidden = true; vid.removeAttribute("src"); img.hidden = false; img.src = b.dataset.full; img.alt = $("img", b).alt; lb.showModal(); }
  }));
}
/* Selama ada foto/video yang masih diproses worker, cek ulang setiap 4 detik. */
function pollPending(el, items, redraw) {
  if (!items.some((m) => m.status === "queued")) return;
  setTimeout(() => { if (document.body.contains(el)) redraw(); }, 4000);
}

function storyCard(s) {
  const cov = s.cover_thumb
    ? `<img src="${thumbUrl(s.cover_thumb)}" alt="" loading="lazy">${s.cover_kind === "video" ? `<span class="play">${icon("play")}</span>` : ""}`
    : cover({ id: s.event_id || s.id, kind: s.event_kind || "program", title: s.title });
  return `<a class="ev story" href="#/cerita/${s.id}">
    <span class="cover">${cov}</span>
    <div class="ev-body">
      ${s.status === "draft" ? `<span class="badge">Draf</span>` : s.event_kind ? kindTag(s.event_kind) : ""}
      <h3>${esc(s.title)}</h3>
      <p class="excerpt">${esc(s.excerpt || "")}${(s.excerpt || "").length >= 220 ? "…" : ""}</p>
      <div class="ev-foot">
        <span>${icon("calendar")}${fmtDate((s.published_at || s.created_at).slice(0, 10), { day: "numeric", month: "short", year: "numeric" })}</span>
        ${+s.photos ? `<span>${icon("image")}${s.photos}</span>` : ""}${+s.videos ? `<span>${icon("video")}${s.videos}</span>` : ""}
      </div>
    </div>
  </a>`;
}

function storyBody(text) {
  return text.split(/\n{2,}/).map((para) => {
    const t = esc(para).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, "<br>");
    return `<p>${t}</p>`;
  }).join("");
}

/* Unggah banyak file dalam satu permintaan, dengan progres (video bisa besar). */
function uploadFiles(files, eventId, onProgress) {
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    for (const f of files) fd.append("files", f);
    if (eventId) fd.append("event_id", eventId);
    const x = new XMLHttpRequest();
    x.open("POST", "/api/media");
    x.setRequestHeader("X-Admin-Token", token());
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => {
      let d = {}; try { d = JSON.parse(x.responseText); } catch { /* bukan JSON */ }
      if (x.status < 300) return resolve(d);
      reject(new Error(x.status === 401 ? "Token admin salah atau belum diisi. Simpan token di halaman Admin." : (d.detail || `Unggah gagal (kode ${x.status}).`)));
    };
    x.onerror = () => reject(new Error("Koneksi terputus saat mengunggah. Coba lagi."));
    x.send(fd);
  });
}

/* ---------------------------------------------------------------- halaman */
const pages = {
  async home() {
    const [s, ins, events, stories] = await Promise.all([api("/stats"), api("/insights"), api("/events?limit=7"), api("/stories?limit=3").catch(() => [])]);
    const t = ins.totals;
    const keys = [
      { key: "GURU", fn: "Σ", lcd: "GURU DILATIH", value: t.teachers_trained },
      { key: "SISWA", fn: "Σ", lcd: "SISWA LOMBA", value: t.students_competed },
      { key: "SEKOLAH", fn: "n", lcd: "SEKOLAH", value: s.schools },
      { key: "PROV", fn: "n", lcd: "PROVINSI", value: t.provinces },
      { key: "KEGIATAN", fn: "n", lcd: "KEGIATAN", value: s.events },
      { key: "NILAI", fn: "Σ", lcd: "NILAI MASUK", value: s.scores },
      { key: "SERTIF", fn: "Σ", lcd: "SERTIFIKAT", value: s.certificates },
      { key: "FOTO", fn: "n", lcd: "FOTO", value: s.media },
    ];
    const q = s.jobs || {};
    const sinceYear = (t.since || "2022").slice(0, 4);
    $view.innerHTML = `<div class="page">
      <section class="hero">
        <div>
          <h1>Jejak kegiatan CASIO Education, tercatat rapi di satu tempat</h1>
          <p class="lede">Pelatihan guru, kompetisi matematika siswa, dan program poin guru sejak ${sinceYear}. Lengkap dengan foto, nilai, leaderboard, dan sertifikat yang bisa dicek keasliannya.</p>
          <div class="actions">
            <a class="btn" href="#/kegiatan">${icon("calendar")}Jelajahi kegiatan</a>
            <a class="btn ghost" href="#/cek">${icon("shield-check")}Cek sertifikat</a>
          </div>
          <div class="facts">
            <span>${icon("presentation")}${fmt(s.trainings)} pelatihan</span>
            <span>${icon("trophy")}${fmt(s.competitions)} kompetisi</span>
            <span>${icon("map-pin")}${fmt(t.provinces)} provinsi</span>
          </div>
        </div>
        ${calculator(keys)}
      </section>

      <section class="section">
        <div class="section-head"><div><h2>Perjalanan program</h2><p>Setiap lingkaran adalah satu kegiatan. Makin besar, makin banyak pesertanya. Klik untuk membuka.</p></div>
          <div class="legend">${Object.keys(KIND).map((k) => `<span style="--k:${KIND_COLOR[k]}"><i></i>${KIND[k]}</span>`).join("")}</div></div>
        <div class="panel"><div class="chart" id="timeline"></div></div>
      </section>

      <section class="section">
        <div class="section-head"><div><h2>Sebaran peserta</h2><p>Jumlah peserta menurut artikel resmi, dikelompokkan per provinsi tempat kegiatan.</p></div></div>
        <div class="panel map-wrap">
          <div class="chart map" id="map"></div>
          <ul class="rank-list" id="prov-list"></ul>
        </div>
      </section>

      <section class="section cols-2-1">
        <div>
          <div class="section-head"><div><h2>Sebaran nilai penyisihan</h2><p>${esc(ins.histogram.event?.title || "")}. Batang biru tua menandai peserta yang lulus.</p></div></div>
          <div class="panel"><div class="chart" id="hist"></div></div>
        </div>
        <div>
          <div class="section-head"><div><h2>Di balik layar</h2><p>Pekerjaan berat tidak membuat halaman lambat.</p></div></div>
          <div class="panel">
            <ol class="pipeline" style="grid-template-columns:1fr">
              <li><h3>${icon("upload")}Admin mengirim tugas</h3><p>Unggah foto, input nilai, atau terbitkan sertifikat. Server langsung menjawab.</p></li>
              <li style="border-left:0;padding-left:0;border-top:1px dashed var(--line)"><h3>${icon("layers")}Tugas masuk antrean</h3><p>Disimpan di PostgreSQL. Tugas kembar digabung otomatis.</p></li>
              <li style="border-left:0;padding-left:0;border-top:1px dashed var(--line)"><h3>${icon("cpu")}Worker paralel mengambil</h3><p>Setiap worker mengunci tugas yang berbeda, jadi tidak ada yang dikerjakan dua kali.</p></li>
            </ol>
            <div class="queue-live"><span><b>${fmt(q.queued || 0)}</b>menunggu</span><span><b>${fmt(q.running || 0)}</b>berjalan</span><span><b>${fmt(q.done || 0)}</b>selesai</span></div>
          </div>
        </div>
      </section>

      ${stories.length ? `<section class="section">
        <div class="section-head"><div><h2>Cerita terbaru</h2><p>Cerita, foto, dan video langsung dari lapangan.</p></div><a class="btn ghost" href="#/cerita">Semua cerita</a></div>
        <div class="events">${stories.map(storyCard).join("")}</div>
      </section>` : ""}

      <section class="section">
        <div class="section-head"><div><h2>Kegiatan terbaru</h2></div><a class="btn ghost" href="#/kegiatan">Lihat semua kegiatan</a></div>
        <div class="events">${events.filter((e) => e.slug !== "simulasi-nasional").slice(0, 6).map(eventCard).join("")}</div>
      </section>
    </div>`;
    runCalculator($(".calc", $view), keys);
    mountTimeline($("#timeline"), ins.timeline);
    mountHistogram($("#hist"), ins.histogram.buckets);
    const pmax = Math.max(...ins.provinces.map((p) => +p.reported), 1);
    $("#prov-list").innerHTML = ins.provinces.map((p) => `<li><span class="name">${esc(p.province)}</span><span class="val">${fmt(p.reported)}</span>
      <span class="sub">${p.events} kegiatan</span><span class="meter"><i data-w="${(100 * p.reported / pmax).toFixed(1)}"></i></span></li>`).join("");
    onVisible($("#prov-list"), () => $$("#prov-list .meter i").forEach((i) => (i.style.width = i.dataset.w + "%")));
    await mountMap($("#map"), ins.provinces);
  },

  async events(params) {
    const kind = params.get("kind") || "";
    const q = params.get("q") || "";
    const events = await api(`/events?limit=200${kind ? "&kind=" + kind : ""}${q ? "&q=" + encodeURIComponent(q) : ""}`);
    const byYear = {};
    events.forEach((e) => (byYear[e.start_date.slice(0, 4)] ||= []).push(e));
    const years = Object.keys(byYear).sort().reverse();
    const href = (k) => `#/kegiatan?kind=${k}${q ? "&q=" + encodeURIComponent(q) : ""}`;
    $view.innerHTML = `<div class="page">
      <div class="page-intro"><h1>Kegiatan</h1><p>${fmt(events.length)} kegiatan pelatihan, kompetisi, dan program. Data diambil dari artikel resmi CASIO Indonesia.</p></div>
      <div class="filterbar">
        <div class="chips" role="group" aria-label="Saring jenis kegiatan">
          <a class="chip" href="${href("")}" aria-pressed="${!kind}">Semua</a>
          ${Object.entries(KIND).map(([k, v]) => `<a class="chip" href="${href(k)}" aria-pressed="${k === kind}">${v}</a>`).join("")}
        </div>
        <form id="filter" role="search"><input name="q" value="${esc(q)}" placeholder="Kota atau nama kegiatan" aria-label="Kata kunci"><button class="ghost">${icon("search")}Cari</button></form>
      </div>
      ${years.map((y) => `<div class="year-head"><h2>${y}</h2></div><div class="events">${byYear[y].map(eventCard).join("")}</div>`).join("")
        || emptyState("search", "Tidak ada kegiatan yang cocok. Coba kata kunci lain atau pilih Semua.")}
    </div>`;
    $("#filter").onsubmit = (ev) => {
      ev.preventDefault();
      location.hash = `#/kegiatan?kind=${kind}&q=${encodeURIComponent(new FormData(ev.target).get("q"))}`;
    };
  },

  async event(_, id) {
    const e = await api(`/events/${id}`);
    const rounds = (e.rounds || []).filter(Boolean);
    const quota = e.quota == null ? null : e.quota;
    const tabs = [["galeri", "Galeri", "image"], ["cerita", "Cerita", "book-open"], ...(rounds.length ? [["leaderboard", "Leaderboard", "trophy"]] : []),
      ["peserta", "Peserta", "users"], ["sertifikat", "Sertifikat", "award"], ...(quota != null ? [["daftar", "Daftar", "plus"]] : []), ["kelola", "Kelola", "key-round"]];
    $view.innerHTML = `<div class="page">
      <a class="back" href="#/kegiatan">${icon("arrow-left")}Semua kegiatan</a>
      <article class="banner">
        <div class="cover">${cover(e, 960, 220)}</div>
        <div class="banner-body">
          ${kindTag(e.kind)}
          <h1>${esc(e.title)}</h1>
          <div class="meta">
            <span>${icon("calendar")}${fmtDate(e.start_date)}${e.end_date ? " sampai " + fmtDate(e.end_date) : ""}</span>
            ${e.location ? `<span>${icon("building-2")}${esc(e.location)}</span>` : ""}
            ${e.province ? `<span>${icon("map-pin")}${esc(e.province)}</span>` : ""}
            <span>${icon("eye")}Dilihat ${fmt(e.views)} kali</span>
          </div>
          ${e.description ? `<p class="desc">${esc(e.description)}</p>` : ""}
          ${e.source_url ? `<a class="source" href="${esc(e.source_url)}" target="_blank" rel="noopener">${icon("external-link")}Baca artikel resmi CASIO</a>` : ""}
        </div>
      </article>
      <div class="tiles">
        ${[["Peserta menurut artikel", e.reported_participants, "users"], ["Peserta bernilai", e.scored, "chart-column"],
           [quota == null ? "Kuota" : `Sisa kuota dari ${fmt(quota)}`, quota == null ? null : e.seats_left, "list-ordered"], ["Sertifikat terbit", e.certificates, "award"]]
          .map(([l, v, ic]) => `<div class="tile">${lcd(null, v == null ? "-" : fmt(v), "small")}<div class="t-label">${icon(ic)}${l}</div></div>`).join("")}
      </div>
      <div class="tabs" role="tablist">${tabs.map(([k, l, ic], i) => `<button role="tab" data-tab="${k}" aria-selected="${i === 0}">${icon(ic)}${l}</button>`).join("")}</div>
      <div id="tab" role="tabpanel"></div>
    </div>`;
    const handlers = {
      galeri: () => tabGallery(id), cerita: () => tabStories(id), leaderboard: () => tabLeaderboard(id, rounds), peserta: () => tabParticipants(id),
      sertifikat: () => tabCertificates(id), daftar: () => tabRegister(id, e), kelola: () => tabManage(id, rounds),
    };
    $$(".tabs button", $view).forEach((b) => (b.onclick = () => {
      stopLive();
      $$(".tabs button", $view).forEach((x) => x.setAttribute("aria-selected", String(x === b)));
      const t = $("#tab"); t.dataset.tab = b.dataset.tab; t.style.animation = "none"; void t.offsetWidth; t.style.animation = "";
      handlers[b.dataset.tab]().catch((err) => toast(err.message, true));
    }));
    if (rounds.length && location.hash.includes("tab=leaderboard")) $$(".tabs button")[1].click();
    else if (location.hash.includes("tab=cerita")) $$(".tabs button")[1].click();
    else { $("#tab").dataset.tab = "galeri"; await tabGallery(id); }
  },

  async stories() {
    const first = await api(`/stories?limit=12${token() ? "&drafts=1" : ""}`);
    $view.innerHTML = `<div class="page">
      <div class="filterbar" style="align-items:end">
        <div class="page-intro" style="margin:0"><h1>Cerita kegiatan</h1><p>Catatan, foto, dan video dari pelatihan guru dan kompetisi siswa CASIO Education Indonesia.</p></div>
        ${STATIC ? "" : `<a class="btn" href="#/cerita/baru">${icon("square-pen")}Tulis cerita</a>`}
      </div>
      <div class="events" id="feed" style="margin-top:1.5rem"></div>
      <div style="text-align:center;margin-top:1.5rem"><button class="ghost" id="more" hidden>Muat cerita sebelumnya</button></div>
    </div>`;
    const feed = $("#feed"), more = $("#more");
    const add = (list) => {
      feed.insertAdjacentHTML("beforeend", list.map(storyCard).join(""));
      more.hidden = list.length < 12;
      const last = list[list.length - 1];
      if (last) { more.dataset.before = last.published_at || last.created_at; more.dataset.beforeId = last.id; }
    };
    if (!first.length) feed.outerHTML = emptyState("book-open", "Belum ada cerita.", STATIC ? "" : `<a class="btn" href="#/cerita/baru">Tulis cerita pertama</a>`);
    else add(first);
    more.onclick = async () => {
      more.disabled = true;
      try { add(await api(`/stories?limit=12&before=${encodeURIComponent(more.dataset.before)}&before_id=${more.dataset.beforeId}${token() ? "&drafts=1" : ""}`)); }
      catch (e) { toast(e.message, true); }
      more.disabled = false;
    };
  },

  async story(_, id, refresh = false) {
    const st = await api(`/stories/${id}${refresh ? "?track=false" : ""}`);
    const media = st.media || [];
    const lead = media.find((m) => m.kind === "video" && m.status === "ready");
    const rest = media.filter((m) => m !== lead);
    $view.innerHTML = `<div class="page">
      <a class="back" href="#/cerita">${icon("arrow-left")}Semua cerita</a>
      <article class="story-page">
        <header>
          ${st.status === "draft" ? `<span class="badge">Draf, belum terbit</span>` : st.event_kind ? kindTag(st.event_kind) : ""}
          <h1>${esc(st.title)}</h1>
          <div class="meta">
            <span>${icon("user-round")}${esc(st.author)}</span>
            <span>${icon("calendar")}${fmtDate((st.published_at || st.created_at).slice(0, 10))}</span>
            <span>${icon("eye")}Dibaca ${fmt(st.views)} kali</span>
          </div>
          ${st.event_id ? `<a class="source" href="#/kegiatan/${st.event_id}">${icon("calendar")}${esc(st.event_title)}</a>` : ""}
        </header>
        ${lead ? `<video class="lead-video" controls playsinline preload="metadata" poster="${thumbUrl(lead.thumb_md)}" src="${videoUrl(lead.video_file)}"></video>` : ""}
        <div class="story-text">${storyBody(st.body || "")}</div>
        <div id="story-media">${rest.length ? `<div class="gallery">${rest.map(mediaTile).join("")}</div>` : ""}</div>
        ${!STATIC && token() ? `<div class="row" style="margin-top:2rem">
          <a class="btn ghost" href="#/cerita/${st.id}/ubah">${icon("square-pen")}Ubah cerita</a>
          <button class="ghost" id="del">${icon("trash-2")}Hapus cerita</button></div>` : ""}
      </article>
    </div>`;
    bindLightbox($view);
    pollPending($view, media, async () => {   // perbarui hanya bagian media, tanpa menambah hitungan baca
      try { await pages.story(_, id, true); } catch { /* abaikan */ }
    });
    const del = $("#del");
    if (del) del.onclick = async () => {
      if (del.dataset.armed !== "1") { del.dataset.armed = "1"; del.innerHTML = `${icon("trash-2")}Klik sekali lagi untuk menghapus`; return; }
      try { await api(`/stories/${id}`, { method: "DELETE" }); toast("Cerita dihapus."); location.hash = "#/cerita"; }
      catch (e) { toast(e.message, true); }
    };
  },

  async compose(params, id) {
    if (STATIC) {
      $view.innerHTML = `<div class="page">${emptyState("lock", "Menulis cerita butuh server. Di versi demo ini data hanya bisa dibaca.")}</div>`;
      return;
    }
    const [events, existing] = await Promise.all([api("/events?limit=200"), id ? api(`/stories/${id}`) : null]);
    const evId = existing?.event_id ?? (params.get("event") ? +params.get("event") : null);
    let keep = (existing?.media || []).map((m) => m);
    $view.innerHTML = `<div class="page">
      <a class="back" href="${id ? `#/cerita/${id}` : "#/cerita"}">${icon("arrow-left")}${id ? "Kembali ke cerita" : "Semua cerita"}</a>
      <div class="page-intro"><h1>${id ? "Ubah cerita" : "Tulis cerita"}</h1><p>Ceritakan apa yang terjadi di kegiatan, lalu lampirkan foto dan video. Video otomatis diubah ke format yang ringan untuk HP.</p></div>
      ${token() ? "" : `<div class="panel" style="margin-bottom:1rem;border-left:4px solid var(--key-yellow)">${icon("lock")} Menerbitkan cerita butuh token admin. <a href="#/admin">Simpan token di halaman Admin</a>.</div>`}
      <form class="panel form composer" id="compose">
        <label>Judul <input name="title" required minlength="3" maxlength="200" value="${esc(existing?.title || "")}" placeholder="Contoh: 120 guru Bandung mencoba ClassWiz untuk pertama kali"></label>
        <label>Kegiatan <select name="event_id"><option value="">Tidak terkait kegiatan tertentu</option>
          ${events.map((e) => `<option value="${e.id}" ${e.id === evId ? "selected" : ""}>${esc(e.title)} (${e.start_date.slice(0, 4)})</option>`).join("")}</select></label>
        <label>Isi cerita <textarea name="body" rows="9" maxlength="20000" placeholder="Siapa yang datang, apa yang dipelajari, momen yang paling berkesan. Pisahkan paragraf dengan baris kosong.">${esc(existing?.body || "")}</textarea></label>
        <div>
          <span class="field-label">Foto dan video</span>
          <label class="drop" id="drop">${icon("image-plus")}<span><b>Pilih file</b> atau tarik ke sini</span><small>JPG, PNG, WebP sampai 15 MB. MP4, MOV, WebM sampai 300 MB.</small>
            <input type="file" id="files" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" hidden></label>
          <ul class="att" id="att"></ul>
        </div>
        <div class="upload-bar" id="bar" hidden><i></i><span></span></div>
        <div class="row">
          <button type="submit" name="act" value="published">${icon("check")}${existing?.status === "published" ? "Simpan perubahan" : "Terbitkan cerita"}</button>
          ${existing?.status === "published" ? "" : `<button type="submit" name="act" value="draft" class="ghost">Simpan draf</button>`}
        </div>
      </form>
    </div>`;
    const form = $("#compose"), input = $("#files"), att = $("#att"), drop = $("#drop");
    let fresh = [];
    const draw = () => {
      att.innerHTML = [
        ...keep.map((m, i) => `<li>${m.thumb_sm ? `<img src="${thumbUrl(m.thumb_sm)}" alt="">` : icon(m.kind === "video" ? "film" : "image")}
          <span>${esc(m.filename)}<small>${m.kind === "video" ? "Video" : "Foto"}, sudah terunggah</small></span>
          <button type="button" class="ghost icon-only" data-k="${i}" aria-label="Lepas ${esc(m.filename)}">${icon("x")}</button></li>`),
        ...fresh.map((f, i) => `<li>${f.type.startsWith("video") ? icon("film") : `<img src="${URL.createObjectURL(f)}" alt="">`}
          <span>${esc(f.name)}<small>${f.type.startsWith("video") ? "Video" : "Foto"}, ${(f.size / 1048576).toFixed(1)} MB</small></span>
          <button type="button" class="ghost icon-only" data-f="${i}" aria-label="Batalkan ${esc(f.name)}">${icon("x")}</button></li>`),
      ].join("");
      $$("button[data-k]", att).forEach((b) => (b.onclick = () => { keep.splice(+b.dataset.k, 1); draw(); }));
      $$("button[data-f]", att).forEach((b) => (b.onclick = () => { fresh.splice(+b.dataset.f, 1); draw(); }));
    };
    const addFiles = (list) => { fresh = fresh.concat([...list]); draw(); };
    input.onchange = () => { addFiles(input.files); input.value = ""; };
    ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
    drop.addEventListener("drop", (e) => addFiles(e.dataTransfer.files));
    draw();
    form.onsubmit = async (e) => {
      e.preventDefault();
      const status = e.submitter?.value || "published";
      const f = new FormData(form);
      const eventId = f.get("event_id") ? +f.get("event_id") : null;
      const buttons = $$("button", form); buttons.forEach((b) => (b.disabled = true));
      const bar = $("#bar");
      try {
        let ids = keep.map((m) => m.id);
        if (fresh.length) {
          bar.hidden = false;
          const r = await uploadFiles(fresh, eventId, (p) => { $("i", bar).style.width = (p * 100).toFixed(0) + "%"; $("span", bar).textContent = `Mengunggah ${(p * 100).toFixed(0)}%`; });
          if (r.rejected?.length) toast(`${r.rejected.length} file ditolak: ${r.rejected.map((x) => `${x.file} (${x.reason})`).join(", ")}`, true);
          ids = ids.concat(r.accepted.map((a) => a.id));
          $("span", bar).textContent = "Terunggah. Foto dan video diproses di latar.";
        }
        const payload = { title: f.get("title"), body: f.get("body"), event_id: eventId, status, media_ids: ids };
        const res = id
          ? await api(`/stories/${id}`, { method: "PATCH", json: { ...payload, expected_version: existing.version } })
          : await api("/stories", { method: "POST", json: payload });
        toast(status === "draft" ? "Draf disimpan." : id ? "Perubahan disimpan." : "Cerita diterbitkan.");
        location.hash = `#/cerita/${res.id}`;
      } catch (err) {
        toast(err.status === 409 ? "Cerita ini sudah diubah admin lain. Buka ulang halaman lalu ulangi perubahanmu." : err.message, true);
        buttons.forEach((b) => (b.disabled = false));
      }
    };
  },

  async teachers() {
    const rows = await api("/teachers/leaderboard?limit=30");
    const top = rows.slice(0, 3), max = Math.max(...rows.map((r) => r.total_points), 1);
    $view.innerHTML = `<div class="page">
      <div class="page-intro"><h1>Poin guru</h1><p>Mengikuti pola program CASIO Teacher Point: setiap aktivitas guru menambah poin. Total dihitung ulang oleh worker di latar, dan halaman ini tetap bisa dibuka selama penghitungan.</p></div>
      <ul class="how">${[["Mengikuti pelatihan", 100], ["Unggah bahan ajar", 200], ["Posting foto", 100], ["Posting video", 200], ["Video pembelajaran", 500], ["Mengadakan workshop", 1000]]
        .map(([a, p]) => `<li>${a}<b>+${fmt(p)}</b></li>`).join("")}</ul>
      <div class="teacher-top">${top.map((r, i) => `<div class="tcard"><span class="medal">${i + 1}</span><span class="nm">${esc(r.full_name)}</span>
        <span class="pts">${fmt(r.total_points)}</span><span class="sub">${esc(r.school_name)}, ${esc(r.province)}</span></div>`).join("")}</div>
      <div class="panel flush table-wrap"><table>
        <thead><tr><th class="num">#</th><th>Guru</th><th class="hide-sm">Sekolah</th><th class="num hide-sm">Aktivitas</th><th class="num">Poin</th><th class="bar-cell hide-sm"><span class="sr">Perbandingan</span></th></tr></thead>
        <tbody>${rows.slice(3).map((r, i) => `<tr><td class="num rank-cell">${i + 4}</td><td>${esc(r.full_name)}<small class="show-sm"><br>${esc(r.school_name)}</small></td><td class="hide-sm">${esc(r.school_name)}<br><small>${esc(r.province)}</small></td>
          <td class="num hide-sm">${fmt(r.activities)}</td><td class="num"><b>${fmt(r.total_points)}</b></td><td class="bar-cell hide-sm"><div class="hbar"><i style="width:${(100 * r.total_points / max).toFixed(1)}%"></i></div></td></tr>`).join("")}</tbody>
      </table></div>
    </div>`;
  },

  async recap() {
    $view.innerHTML = `<div class="page">
      <div class="page-intro"><h1>Rekap nilai paralel</h1><p>Seluruh nilai lomba direkap per provinsi dan per sekolah. Data dibagi ke beberapa worker, masing-masing menghitung bagiannya sendiri, lalu hasilnya digabung. Hasil akhirnya harus sama persis berapa pun jumlah worker.</p></div>
      <div class="panel">
        <div class="row">
          <label>Jumlah worker <select id="rw"><option>1</option><option selected>2</option><option>4</option><option>8</option></select></label>
          <button id="run1">${icon("zap")}Jalankan rekap</button>
          <button id="runall" class="ghost">${icon("chart-column")}Bandingkan 1, 2, dan 4 worker</button>
        </div>
        <div id="bench">${emptyState("timer", "Belum ada hasil. Jalankan rekap untuk melihat waktu dan percepatannya.")}</div>
        <p class="muted" style="margin:0;font-size:.88rem">${STATIC ? "Di versi demo ini rekap berjalan di browsermu dengan 12 juta nilai sintetis, dibagi ke beberapa Web Worker. Percepatan tergantung jumlah core laptop atau HP-mu." : "Di data kecil, waktu menyiapkan worker bisa lebih besar daripada pekerjaannya, jadi percepatan bisa di bawah 1× (hukum Amdahl). Dengan 1 juta nilai, 2 worker sekitar 2× lebih cepat."}</p>
      </div>
      <div id="recap-out"></div>
    </div>`;
    const runs = [];
    const drawBench = () => {
      const t1 = runs.find((r) => r.workers === 1)?.seconds;
      const max = Math.max(...runs.map((r) => r.seconds));
      const sums = new Set(runs.map((r) => JSON.stringify(r.checksum)));
      $("#bench").innerHTML = `<div class="speed">${runs.map((r) => `<div class="run">
          <h4><span>${r.workers} worker</span><span>${t1 ? (t1 / r.seconds).toFixed(2) + "×" : ""}</span></h4>
          ${lcd(null, r.seconds.toFixed(2), "small")}
          <div class="track"><i style="width:0" data-w="${(100 * r.seconds / max).toFixed(1)}"></i></div>
          <small>${fmt(r.rows)} baris dalam ${r.seconds.toFixed(2)} detik</small></div>`).join("")}</div>
        <p class="check">${sums.size === 1 ? `<span class="badge ok">${icon("check")}Hasil identik di semua percobaan</span>` : `<span class="badge bad">${icon("circle-alert")}Hasil berbeda antar percobaan</span>`}
          <small>checksum ${esc(JSON.stringify(runs[0].checksum))}</small></p>`;
      requestAnimationFrame(() => $$("#bench .track i").forEach((i) => (i.style.width = i.dataset.w + "%")));
    };
    const run = async (w) => {
      const job = STATIC ? { status: "done", result: await localRecap(w) } : await waitJob((await api("/reports/recap", { method: "POST", json: { workers: w } })).job_id);
      if (job.status !== "done") throw new Error("Rekap gagal: " + (job.error || "tanpa keterangan"));
      runs.push(job.result); drawBench(); showRecap(job.result);
    };
    const lock = (on) => ["run1", "runall"].forEach((i) => (document.getElementById(i).disabled = on));
    $("#run1").onclick = async () => { lock(true); try { await run(+$("#rw").value); } catch (e) { toast(e.message, true); } lock(false); };
    $("#runall").onclick = async () => { lock(true); runs.length = 0; try { for (const w of [1, 2, 4]) await run(w); } catch (e) { toast(e.message, true); } lock(false); };
  },

  async lab() {
    $view.innerHTML = `<div class="page">
      <div class="page-intro"><h1>Lab kuota: saat ribuan orang mendaftar bersamaan</h1>
        <p>Penyisihan online CASIO Math Competition Sumatera Barat 2023 diikuti 2.811 siswa sekaligus. Di sini kamu bisa melihat apa yang terjadi pada kuota kalau server tidak siap menerima pendaftaran serentak.${STATIC ? " Di versi demo ini, pendaftaran serentak disimulasikan di browser." : ""}</p></div>
      <div class="panel row" style="margin-bottom:1.25rem">
        <label>Jumlah pendaftar <input id="n" type="number" value="1000" min="10" max="3000"></label>
        <label>Kuota kursi <input id="quota" type="number" value="100" min="1" max="1000"></label>
        <label>Permintaan serentak <input id="cc" type="number" value="16" min="2" max="64"></label>
      </div>
      <div class="compare">
        <div class="panel" id="p-unsafe"><h3>${icon("circle-alert")}Cara yang salah</h3>
          <pre>sisa = SELECT seats_left
if sisa &gt; 0:
    (cek data pendaftar)
    UPDATE seats_left = sisa - 1</pre>
          <p class="muted">Cek dan potong kuota terpisah. Dua pendaftar bisa lolos cek di saat yang sama.</p>
          <button class="warn" data-mode="unsafe">${icon("zap")}Jalankan cara yang salah</button><div class="out"></div></div>
        <div class="panel" id="p-atomic"><h3>${icon("shield-check")}Cara yang benar</h3>
          <pre>UPDATE events
SET seats_left = seats_left - 1
WHERE id = $1 AND seats_left &gt; 0
RETURNING seats_left</pre>
          <p class="muted">Cek dan potong kuota dalam satu perintah atomic. Tidak ada celah di antaranya.</p>
          <button data-mode="atomic">${icon("zap")}Jalankan cara yang benar</button><div class="out"></div></div>
      </div>
    </div>`;
    $$("button[data-mode]", $view).forEach((btn) => (btn.onclick = async () => {
      const mode = btn.dataset.mode, out = $(".out", btn.parentElement);
      btn.disabled = true; out.innerHTML = `<p class="status-line">Mengirim pendaftaran serentak...</p>`;
      try {
        const r = await api("/lab/race", { method: "POST", json: { mode, registrants: +$("#n").value, quota: +$("#quota").value, concurrency: +$("#cc").value } });
        const shownOver = Math.min(r.oversold, 600);
        out.innerHTML = `<div class="seats" aria-hidden="true"></div>
          <div class="verdict"><span><b>${fmt(r.registered)}</b>terdaftar</span><span><b>${fmt(r.quota)}</b>kuota</span><span class="${r.oversold ? "bad" : ""}"><b>${fmt(r.oversold)}</b>kelebihan</span></div>
          <p class="check" style="margin-top:.7rem">${r.correct ? `<span class="badge ok">${icon("check")}Kuota aman</span>` : `<span class="badge bad">${icon("circle-alert")}Kuota jebol</span>`}
          <small>${fmt(r.registrants)} pendaftar, ${r.concurrency} serentak, ${r.seconds} detik${r.oversold > shownOver ? `. Kotak merah dibatasi ${shownOver}` : ""}</small></p>`;
        const seats = $(".seats", out);
        const total = Math.min(r.registered, r.quota) + shownOver;
        const frag = [];
        for (let i = 0; i < Math.max(total, r.quota); i++) frag.push(`<i class="${i < Math.min(r.registered, r.quota) ? "on" : i < total ? "over" : ""}" style="animation-delay:${REDUCED ? 0 : Math.min(i * 4, 1400)}ms"></i>`);
        seats.innerHTML = frag.join("");
      } catch (e) { out.innerHTML = ""; toast(e.message, true); }
      btn.disabled = false;
    }));
  },

  async admin() {
    $view.innerHTML = `<div class="page">
      <div class="page-intro"><h1>Admin</h1><p>Token admin dibutuhkan untuk unggah foto, input nilai, menerbitkan sertifikat, dan membuat kegiatan. Token hanya disimpan di browser ini.</p></div>${STATIC ? `<div class="panel" style="margin-bottom:1.25rem;border-left:4px solid var(--key-yellow)">${icon("lock")} Versi demo ini hanya bisa membaca data. Fitur admin berjalan di versi server.</div>` : ""}
      <div class="cols">
        <form class="panel form" id="tok">
          <h3>${icon("key-round")}Token admin</h3>
          <label>Token <input name="t" type="password" value="${esc(token())}" autocomplete="off" placeholder="Isi dari pengaturan server"></label>
          <button>Simpan token</button>
        </form>
        <form class="panel form" id="new-ev">
          <h3>${icon("plus")}Kegiatan baru</h3>
          <label>Judul <input name="title" required minlength="3" placeholder="Pelatihan ClassWiz guru SMA Bandung"></label>
          <div class="row">
            <label>Jenis <select name="kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
            <label>Tanggal <input name="start_date" type="date" required></label>
            <label>Kuota <input name="quota" type="number" min="0" placeholder="Kosongkan jika tanpa batas"></label>
          </div>
          <div class="row"><label style="flex:1">Lokasi <input name="location"></label><label style="flex:1">Provinsi <input name="province"></label></div>
          <label>Deskripsi <textarea name="description" rows="3"></textarea></label>
          <button>Buat kegiatan</button>
        </form>
      </div>
      <div class="section-head" style="margin-top:2.5rem"><div><h2>Tugas worker terbaru</h2><p>Antrean pekerjaan di latar belakang dan worker yang mengerjakannya.</p></div>
        <button class="ghost" id="reload-jobs">${icon("refresh-cw")}Muat ulang</button></div>
      <div class="panel flush table-wrap" id="jobs"></div>
    </div>`;
    $("#tok").onsubmit = (e) => { e.preventDefault(); setToken(new FormData(e.target).get("t")); toast("Token disimpan di browser ini."); };
    $("#new-ev").onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      f.quota = f.quota === "" ? null : +f.quota;
      for (const k of ["location", "province", "description"]) if (!f[k]) f[k] = null;
      try { const ev = await api("/events", { method: "POST", json: f }); toast("Kegiatan dibuat."); location.hash = `#/kegiatan/${ev.id}`; }
      catch (err) { toast(err.message, true); }
    };
    const loadJobs = async () => {
      const jobs = await api("/jobs?limit=20");
      const label = { queued: "Menunggu", running: "Berjalan", done: "Selesai", failed: "Gagal" };
      $("#jobs").innerHTML = jobs.length ? `<table><thead><tr><th>ID</th><th>Jenis tugas</th><th>Status</th><th class="hide-sm">Worker</th><th class="hide-sm">Dibuat</th></tr></thead><tbody>
        ${jobs.map((j) => `<tr><td>${j.id}</td><td>${esc(j.kind)}</td><td><span class="badge ${j.status === "done" ? "ok" : j.status === "failed" ? "bad" : ""}">${label[j.status] || esc(j.status)}</span></td><td class="hide-sm">${esc(j.worker || "-")}</td><td class="hide-sm">${new Date(j.created_at).toLocaleString("id-ID")}</td></tr>`).join("")}
        </tbody></table>` : emptyState("layers", "Belum ada tugas. Tugas muncul setelah unggah foto, input nilai, atau rekap.");
    };
    $("#reload-jobs").onclick = () => loadJobs().catch((e) => toast(e.message, true));
    await loadJobs();
  },

  async check(params) {
    const code = params.get("kode") || "";
    $view.innerHTML = `<div class="page"><div class="cert">
      <div class="seal">${icon("shield-check")}</div>
      <h1 style="font-size:2rem">Cek keaslian sertifikat</h1>
      <p class="muted">Masukkan kode verifikasi yang tercetak di bagian bawah sertifikat.</p>
      <form id="chk" class="row" style="justify-content:center;margin-top:1rem"><input name="kode" value="${esc(code)}" placeholder="Contoh: 3f9a1c2b7d4e" required minlength="6" aria-label="Kode verifikasi" style="width:260px"><button>${icon("search")}Cek sertifikat</button></form>
    </div></div>`;
    $("#chk").onsubmit = (e) => { e.preventDefault(); location.href = verifyHref(new FormData(e.target).get("kode").trim().toUpperCase()); };
  },

  async verify(_, code) {
    try {
      const c = await api(`/certificates/${encodeURIComponent(code)}`);
      $view.innerHTML = `<div class="page"><div class="cert">
        <div class="seal">${icon("shield-check")}</div>
        <span class="badge ok">Sertifikat asli</span>
        <p style="margin-top:1rem">Diberikan kepada</p>
        <div class="who">${esc(c.name)}</div>
        <p>atas keikutsertaan dalam <strong>${esc(c.title)}</strong><br>${fmtDate(c.start_date)}</p>
        <p class="muted">Kode <span class="code">${esc(c.code)}</span><br>Diterbitkan ${new Date(c.issued_at).toLocaleString("id-ID")}</p>
        ${STATIC ? "" : `<a class="btn" href="${esc(c.pdf)}" target="_blank" rel="noopener">${icon("download")}Unduh PDF</a>`}
      </div></div>`;
    } catch {
      $view.innerHTML = `<div class="page"><div class="cert invalid">
        <div class="seal">${icon("x")}</div>
        <h1 style="font-size:2rem">Sertifikat tidak ditemukan</h1>
        <p>Kode <span class="code">${esc(code)}</span> tidak terdaftar. Periksa lagi huruf dan angkanya.</p>
        <a class="btn ghost" href="${STATIC ? "#/cek" : "/#/cek"}">Cek kode lain</a>
      </div></div>`;
    }
  },

  async search(params) {
    const q = params.get("q") || "";
    const r = await api(`/search?q=${encodeURIComponent(q)}`);
    const block = (title, ic, items, empty) => `<section class="panel"><h3 style="display:flex;gap:.5rem;align-items:center">${icon(ic)}${title}</h3>
      ${items.length ? `<ul class="rank-list">${items.join("")}</ul>` : `<p class="muted" style="margin:0">${empty}</p>`}</section>`;
    $view.innerHTML = `<div class="page">
      <div class="page-intro"><h1>Hasil untuk “${esc(q)}”</h1></div>
      <div class="cols">
        ${block("Kegiatan", "calendar", r.events.map((e) => `<li><a class="name" href="#/kegiatan/${e.id}">${esc(e.title)}</a><span class="sub">${fmtDate(e.start_date)}</span></li>`), "Tidak ada kegiatan yang cocok.")}
        ${block("Sekolah", "school", r.schools.map((s) => `<li><span class="name">${esc(s.name)}</span><span class="sub">${esc(s.city)}, ${esc(s.province)}</span></li>`), "Tidak ada sekolah yang cocok.")}
        ${block("Guru dan peserta", "user-round", r.people.map((p) => `<li><span class="name">${esc(p.name)}</span><span class="sub">${p.role === "teacher" ? "Guru" : "Siswa"}, ${esc(p.school || "-")}</span></li>`), "Tidak ada yang cocok. Siswa tanpa izin orang tua tidak ditampilkan.")}
      </div>
    </div>`;
  },
};

function showRecap(r) {
  const prov = r.by_province, schools = r.top_schools;
  const pmax = Math.max(...prov.map((p) => p.participants), 1);
  $("#recap-out").innerHTML = `<div class="section-head" style="margin-top:2.5rem"><div><h2>Hasil rekap</h2><p>${r.workers} worker, ${r.seconds} detik.</p></div></div>
    <div class="cols">
      <div class="panel flush table-wrap"><table><thead><tr><th>Provinsi</th><th class="num">Peserta</th><th class="num">Rata-rata</th><th class="num">Lulus</th><th class="bar-cell hide-sm"><span class="sr">Perbandingan</span></th></tr></thead>
        <tbody>${prov.map((p) => `<tr><td>${esc(p.name)}</td><td class="num">${fmt(p.participants)}</td><td class="num">${p.average.toFixed(2)}</td><td class="num">${p.pass_rate}%</td>
          <td class="bar-cell hide-sm"><div class="hbar"><i style="width:${(100 * p.participants / pmax).toFixed(1)}%"></i></div></td></tr>`).join("")}</tbody></table></div>
      <div class="panel flush table-wrap"><table><thead><tr><th class="num">#</th><th>Sekolah dengan rata-rata tertinggi</th><th class="num">Peserta</th><th class="num">Rata-rata</th></tr></thead>
        <tbody>${schools.map((s, i) => `<tr><td class="num rank-cell">${i + 1}</td><td>${esc(s.name)}</td><td class="num">${fmt(s.participants)}</td><td class="num">${s.average.toFixed(2)}</td></tr>`).join("")}</tbody></table></div>
    </div>`;
}

/* ---------------------------------------------------------------- tab kegiatan */
async function tabGallery(id) {
  const media = await api(`/events/${id}/media`);
  const el = $("#tab");
  if (!el || el.dataset.tab !== "galeri") return;
  el.innerHTML = media.length
    ? `<div class="gallery">${media.map(mediaTile).join("")}</div>`
    : emptyState("image", "Belum ada foto atau video untuk kegiatan ini.", `<small>Admin bisa mengunggah di tab Kelola, atau lewat Tulis cerita.</small>`);
  bindLightbox(el);
  pollPending(el, media, () => tabGallery(id));
}

async function tabStories(id) {
  const list = await api(`/stories?event_id=${id}&limit=50${token() ? "&drafts=1" : ""}`);
  $("#tab").innerHTML = `<div class="lb-tools"><p class="muted" style="margin:0">Cerita, foto, dan video dari kegiatan ini.</p>
      ${STATIC ? "" : `<a class="btn" href="#/cerita/baru?event=${id}">${icon("square-pen")}Tulis cerita</a>`}</div>
    ${list.length ? `<div class="events">${list.map(storyCard).join("")}</div>` : emptyState("book-open", "Belum ada cerita untuk kegiatan ini.")}`;
}

let liveTimer = null;
const stopLive = () => { clearInterval(liveTimer); liveTimer = null; };

async function tabLeaderboard(id, rounds) {
  const el = $("#tab");
  el.innerHTML = `<div class="lb-tools">
      <label>Babak <select id="round">${rounds.map((r) => `<option>${esc(r)}</option>`).join("")}</select></label>
      <label class="live on" id="live-l"><input type="checkbox" id="live" checked><span class="dot"></span>Perbarui otomatis</label>
    </div>
    <div id="podium"></div>
    <div class="cols-2-1">
      <div class="panel flush table-wrap"><table><thead><tr><th class="num">#</th><th>Nama</th><th class="hide-sm">Sekolah</th><th class="num">Nilai</th></tr></thead><tbody id="lb"></tbody></table></div>
      <div class="panel"><h3>Sebaran nilai</h3><div class="chart" id="ev-hist"></div>
        <p class="muted" style="font-size:.85rem;margin:.6rem 0 0">Nama siswa tanpa izin orang tua ditampilkan sebagai inisial, sesuai UU Pelindungan Data Pribadi.</p></div>
    </div>`;
  const round = $("#round");
  let prev = new Map();
  const load = async (first) => {
    const rows = await api(`/events/${id}/leaderboard?round=${encodeURIComponent(round.value)}&limit=50`);
    const top = rows.slice(0, 3);
    const order = [top[1], top[0], top[2]].filter(Boolean);
    $("#podium").innerHTML = `<div class="podium">${order.map((r) => `<div class="step r${r.rank}"><div class="who"><div class="medal">${r.rank}</div>
      <div class="nm">${esc(r.name)}</div><div class="school">${esc(r.school_name)}</div><div class="sc">${r.score.toFixed(2)}</div></div><div class="block"></div></div>`).join("")}</div>`;
    const tbody = $("#lb");
    const before = new Map($$("tr", tbody).map((tr) => [tr.dataset.pid, tr.getBoundingClientRect().top]));
    tbody.innerHTML = rows.slice(3).map((r) => {
      const p = prev.get(r.person_id);
      const delta = p && !first ? p.rank - r.rank : 0;
      const changed = p && !first && (p.score !== r.score || delta);
      return `<tr class="lb-row${changed ? " changed" : ""}" data-pid="${r.person_id}"><td class="num rank-cell">${r.rank}${delta ? `<span class="delta ${delta > 0 ? "up" : "down"}">${delta > 0 ? "▲" : "▼"}${Math.abs(delta)}</span>` : ""}</td>
        <td>${esc(r.name)}<small class="show-sm"><br>${esc(r.school_name)}</small></td><td class="hide-sm">${esc(r.school_name)}</td><td class="num"><b>${r.score.toFixed(2)}</b></td></tr>`;
    }).join("") || `<tr><td colspan="4">${emptyState("trophy", "Belum ada peserta lain di babak ini.")}</td></tr>`;
    if (!REDUCED && before.size) $$("tr", tbody).forEach((tr) => {   // animasi FLIP saat urutan berubah
      const b = before.get(tr.dataset.pid); if (b == null) return;
      const dy = b - tr.getBoundingClientRect().top; if (!dy) return;
      tr.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 600, easing: "cubic-bezier(.2,.8,.2,1)" });
    });
    prev = new Map(rows.map((r) => [r.person_id, r]));
  };
  round.onchange = () => { prev = new Map(); load(true).catch((e) => toast(e.message, true)); };
  const live = $("#live");
  const startLive = () => { stopLive(); liveTimer = setInterval(() => { if (!document.body.contains(live)) return stopLive(); load(false).catch(() => {}); }, 4000); };
  live.onchange = () => { $("#live-l").classList.toggle("on", live.checked); live.checked ? startLive() : stopLive(); };
  await load(true);
  startLive();
  api(`/insights?event_id=${id}`).then((ins) => mountHistogram($("#ev-hist"), ins.histogram.buckets)).catch(() => {});
}

async function tabParticipants(id) {
  const rows = await api(`/events/${id}/participants?limit=200`);
  $("#tab").innerHTML = rows.length
    ? `<div class="panel flush table-wrap"><table><thead><tr><th>Nama</th><th>Peran</th><th>Sekolah</th></tr></thead><tbody>${rows.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.role === "teacher" ? "Guru" : "Siswa"}</td><td>${esc(p.school)}</td></tr>`).join("")}</tbody></table></div>
       <p class="muted" style="margin-top:.6rem;font-size:.88rem">Menampilkan paling banyak 200 pendaftar.</p>`
    : emptyState("users", "Belum ada pendaftar di kegiatan ini.", "<small>Peserta lomba tercatat lewat nilai di tab Leaderboard.</small>");
}

async function tabCertificates(id) {
  const rows = await api(`/events/${id}/certificates?limit=100`);
  $("#tab").innerHTML = rows.length
    ? `<div class="panel flush table-wrap"><table><thead><tr><th>Nama</th><th>Kode verifikasi</th><th class="num">Dokumen</th></tr></thead><tbody>${rows.map((c) => `<tr><td>${esc(c.name)}</td><td><code>${esc(c.code)}</code></td>
        <td class="num"><a href="${verifyHref(c.code)}">Cek keaslian</a>${STATIC ? "" : ` &nbsp; <a href="/api/certificates/${esc(c.code)}/pdf" target="_blank" rel="noopener">Unduh PDF</a>`}</td></tr>`).join("")}</tbody></table></div>`
    : emptyState("award", "Sertifikat belum diterbitkan.", "<small>Admin bisa menerbitkan semua sertifikat sekaligus di tab Kelola.</small>");
}

async function tabRegister(id, e) {
  const pct = e.quota ? (100 * (e.quota - e.seats_left)) / e.quota : 0;
  $("#tab").innerHTML = `<div class="cols"><form class="panel form" id="reg">
    <h3>${icon("plus")}Daftar ke kegiatan ini</h3>
    <div><div class="hbar" style="height:12px"><i id="fill" style="width:0"></i></div>
      <p class="status-line" id="seats" style="margin-top:.4rem">${fmt(e.quota - e.seats_left)} dari ${fmt(e.quota)} kursi terisi</p></div>
    <label>ID peserta <input name="pid" type="number" min="1" required placeholder="Contoh: 120"></label>
    <button>Daftar sekarang</button>
    <p class="note">Kuota dijaga dengan satu perintah atomic di database, jadi tidak akan pernah terlampaui meski banyak orang mendaftar bersamaan.</p></form></div>`;
  requestAnimationFrame(() => ($("#fill").style.width = pct + "%"));
  $("#reg").onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      const r = await api(`/events/${id}/register`, { method: "POST", json: { person_id: +new FormData(ev.target).get("pid") } });
      toast(`Pendaftaran berhasil. Sisa ${fmt(r.seats_left)} kursi.`);
      const used = e.quota - r.seats_left;
      $("#fill").style.width = (100 * used) / e.quota + "%";
      $("#seats").textContent = `${fmt(used)} dari ${fmt(e.quota)} kursi terisi`;
    } catch (err) { toast(err.message, true); }
  };
}

async function tabManage(id, rounds) {
  const el = $("#tab");
  el.innerHTML = `${STATIC ? `<div class="panel" style="margin-bottom:1rem;border-left:4px solid var(--key-yellow)">${icon("lock")} Versi demo ini hanya bisa membaca data. Unggah foto, input nilai, dan sertifikat berjalan di versi server.</div>` : token() ? "" : `<div class="panel" style="margin-bottom:1rem;border-left:4px solid var(--key-yellow)">${icon("lock")} Fitur di bawah butuh token admin. <a href="#/admin">Simpan token di halaman Admin</a>.</div>`}
  <div class="cols">
    <form class="panel form" id="up"><h3>${icon("upload")}Unggah foto dan video</h3><p class="note">Server langsung menjawab. Thumbnail dan konversi video dikerjakan worker paralel, satu file satu tugas.</p>
      <input name="files" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" multiple required aria-label="Pilih foto atau video"><button>Unggah</button><div id="up-status" class="status-line"></div></form>
    <form class="panel form" id="sc"><h3>${icon("list-ordered")}Input nilai juri</h3><p class="note">Kalau juri lain sudah mengubah nilai yang sama, simpananmu ditolak supaya tidak ada nilai yang tertimpa diam-diam.</p>
      <div class="row"><label style="flex:1">ID peserta <input name="pid" type="number" min="1" required></label><label style="flex:1">Babak <input name="round" value="${esc(rounds[0] || "final")}" required></label></div>
      <div class="row"><label style="flex:1">Nilai <input name="score" type="number" min="0" max="100" step="0.01" required></label><label style="flex:1">Juri <input name="judge" value="Juri 1" required></label></div>
      <div class="row"><button type="button" class="ghost" id="load-score">Muat nilai saat ini</button><button>Simpan nilai</button></div><div id="sc-status" class="status-line"></div></form>
    <div class="panel form"><h3>${icon("award")}Terbitkan sertifikat</h3><p class="note">Satu PDF untuk setiap peserta, dibuat paralel oleh worker. Setiap sertifikat punya kode yang bisa dicek.</p>
      <button id="cert">Terbitkan semua sertifikat</button><div id="cert-status" class="status-line"></div></div>
  </div>`;
  let version = null;
  const sc = $("#sc");
  $("#load-score").onclick = async () => {
    const f = new FormData(sc);
    if (!f.get("pid")) return toast("Isi ID peserta dulu.", true);
    try {
      const r = await api(`/events/${id}/scores/${f.get("pid")}?round=${encodeURIComponent(f.get("round"))}`);
      version = r.version; if (r.score != null) sc.score.value = r.score;
      $("#sc-status").textContent = r.version ? `Versi ${r.version}, terakhir diubah ${r.judged_by}.` : "Peserta ini belum punya nilai di babak ini.";
    } catch (err) { toast(err.message, true); }
  };
  sc.onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(sc);
    try {
      const r = await api(`/events/${id}/scores`, { method: "POST", json: { person_id: +f.get("pid"), round: f.get("round"), score: +f.get("score"), judge: f.get("judge"), expected_version: version } });
      version = r.version; toast(`Nilai disimpan (versi ${r.version}). Leaderboard diperbarui otomatis.`);
    } catch (err) {
      if (err.status === 409 && err.data?.current) { version = err.data.current.version; $("#sc-status").textContent = `Ditolak: nilai sudah ${err.data.current.score} dari ${err.data.current.judged_by} (versi ${version}). Periksa lalu simpan lagi.`; }
      toast(err.message, true);
    }
  };
  $("#up").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(); for (const f of e.target.files.files) fd.append("files", f);
    const st = $("#up-status"); st.textContent = "Mengunggah...";
    try {
      const t0 = performance.now();
      const r = await api(`/events/${id}/media`, { method: "POST", body: fd });
      st.textContent = `${r.accepted.length} file diterima dalam ${Math.round(performance.now() - t0)} ms${r.rejected.length ? `, ${r.rejected.length} ditolak (${r.rejected.map((x) => x.reason).join(" ")})` : ""}. Sedang diproses di latar.`;
      setTimeout(() => { const g = $$(".tabs button")[0]; if (g && g.getAttribute("aria-selected") !== "true") toast("Foto siap. Buka tab Galeri untuk melihatnya."); }, 4000);
    } catch (err) { st.textContent = ""; toast(err.message, true); }
  };
  $("#cert").onclick = async (e) => {
    const btn = e.currentTarget; btn.disabled = true;
    const st = $("#cert-status");
    try {
      const { job_id } = await api(`/events/${id}/certificates`, { method: "POST" });
      if (!job_id) { st.textContent = "Tugas yang sama sudah ada di antrean."; return; }
      const label = { queued: "Menunggu worker", running: "Sedang membuat PDF" };
      const job = await waitJob(job_id, (j) => (st.textContent = label[j.status] || j.status));
      st.textContent = job.status === "done" ? `${fmt(job.result.issued)} sertifikat terbit dalam ${job.result.seconds} detik oleh ${job.result.processes} proses.` : "Gagal menerbitkan sertifikat.";
    } catch (err) { toast(err.message, true); }
    finally { btn.disabled = false; }
  };
}

/* ---------------------------------------------------------------- router */
async function route() {
  stopLive(); hideTip();
  $("#nav").classList.remove("open"); $(".topbar").classList.remove("open"); $("#menu-btn").setAttribute("aria-expanded", "false");
  if (location.pathname.startsWith("/verify/") && location.hash) return location.replace("/" + location.hash);
  if (location.pathname.startsWith("/verify/")) return render(() => pages.verify(null, decodeURIComponent(location.pathname.split("/")[2])));
  const [path, qs] = (location.hash.slice(1) || "/").split("?");
  const params = new URLSearchParams(qs || "");
  const parts = path.split("/").filter(Boolean);
  $$(".nav a").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === "#/" + (parts[0] || "")));
  if (!parts.length) return render(() => pages.home());
  if (parts[0] === "kegiatan" && parts[1]) return render(() => pages.event(params, parts[1]));
  if (parts[0] === "cerita" && parts[1] === "baru") return render(() => pages.compose(params, null));
  if (parts[0] === "cerita" && parts[1] && parts[2] === "ubah") return render(() => pages.compose(params, parts[1]));
  if (parts[0] === "cerita" && parts[1]) return render(() => pages.story(params, parts[1]));
  if (parts[0] === "verify" && parts[1]) return render(() => pages.verify(null, decodeURIComponent(parts[1])));
  const map = { cerita: "stories", kegiatan: "events", guru: "teachers", rekap: "recap", lab: "lab", admin: "admin", cari: "search", cek: "check" };
  const page = pages[map[parts[0]]];
  if (!page) return ($view.innerHTML = `<div class="page">${emptyState("search", "Halaman ini tidak ada.", '<a class="btn" href="#/">Kembali ke beranda</a>')}</div>`);
  return render(() => page(params, parts[1]));
}

async function render(fn) {
  $view.innerHTML = `<div class="loading" aria-label="Memuat"><div class="skel" style="height:56px;width:45%"></div><div class="skel" style="height:220px"></div><div class="skel" style="height:140px"></div></div>`;
  try { await fn(); }
  catch (err) { $view.innerHTML = `<div class="page"><div class="panel error-box"><h3>Halaman gagal dimuat</h3><p>${esc(err.message)}</p><button onclick="location.reload()">${icon("refresh-cw")}Coba lagi</button></div></div>`; }
  window.scrollTo(0, 0);
  $view.focus({ preventScroll: true });
}

$("#search-form").onsubmit = (e) => {
  e.preventDefault();
  const q = $("#search-input").value.trim();
  if (q.length >= 2) location.hash = `#/cari?q=${encodeURIComponent(q)}`;
};
$("#menu-btn").onclick = () => {
  const open = $("#nav").classList.toggle("open");
  $(".topbar").classList.toggle("open", open);
  $("#menu-btn").setAttribute("aria-expanded", String(open));
};
const lbox = document.getElementById("lightbox");
$(".lb-close", lbox).onclick = () => lbox.close();
lbox.addEventListener("click", (e) => { if (e.target === lbox) lbox.close(); });
window.addEventListener("hashchange", route);
route();
