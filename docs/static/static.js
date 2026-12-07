/* Mode statis untuk GitHub Pages: data dari snapshot JSON, fitur paralel dijalankan di browser.
   Hanya dimuat oleh docs/index.html. Aplikasi utama (FastAPI) tidak memakai file ini. */
"use strict";
window.STATIC_MODE = true;

let SNAP = null;
const snapshot = async () => (SNAP ||= await fetch("data/snapshot.json").then((r) => r.json()));
const needServer = () => { const e = new Error("Fitur ini butuh server. Di versi demo ini data hanya bisa dibaca."); e.status = 501; throw e; };

async function staticApi(path, opts = {}) {
  const S = await snapshot();
  const [p, qs] = path.split("?");
  const q = new URLSearchParams(qs || "");
  const seg = p.split("/").filter(Boolean);
  const method = (opts.method || "GET").toUpperCase();
  if (method !== "GET") {
    if (p === "/lab/race") return simulateRace(opts.json || JSON.parse(opts.body || "{}"));
    return needServer();
  }
  if (p === "/stats") return S.stats;
  if (p === "/insights") return S.insights[q.get("event_id") || "default"] || S.insights.default;
  if (p === "/events") {
    const kind = q.get("kind"), kw = (q.get("q") || "").toLowerCase();
    return S.events.filter((e) => (!kind || e.kind === kind) && (!kw || (e.title + " " + (e.location || "")).toLowerCase().includes(kw)))
      .slice(0, +(q.get("limit") || 50));
  }
  if (seg[0] === "events" && seg[1]) {
    const id = seg[1];
    if (!seg[2]) { const e = S.event[id]; if (!e) throw Object.assign(new Error("Kegiatan tidak ditemukan."), { status: 404 }); return e; }
    if (seg[2] === "media") return [];
    if (seg[2] === "leaderboard") return ((S.leaderboard[id] || {})[q.get("round")] || []).slice(0, +(q.get("limit") || 20));
    if (seg[2] === "participants") return S.participants[id] || [];
    if (seg[2] === "certificates") return S.certificates.filter((c) => String(c.event_id) === id).slice(0, +(q.get("limit") || 50));
    if (seg[2] === "scores") return needServer();
  }
  if (seg[0] === "certificates" && seg[1]) {
    const c = S.certificates.find((x) => x.code === decodeURIComponent(seg[1]).toUpperCase());
    if (!c) throw Object.assign(new Error("Sertifikat tidak ditemukan."), { status: 404 });
    return c;
  }
  if (p === "/stories") {
    const ev = q.get("event_id");
    let list = (S.stories || []).filter((x) => !ev || String(x.event_id) === ev);
    const bid = q.get("before_id");
    if (bid) list = list.slice(list.findIndex((x) => String(x.id) === bid) + 1);
    return list.slice(0, +(q.get("limit") || 12));
  }
  if (seg[0] === "stories" && seg[1]) {
    const st = (S.story || {})[seg[1]];
    if (!st) throw Object.assign(new Error("Cerita tidak ditemukan."), { status: 404 });
    return st;
  }
  if (p === "/teachers/leaderboard") return S.teachers;
  if (p === "/jobs") return [];
  if (p === "/search") {
    const kw = (q.get("q") || "").toLowerCase();
    return {
      events: S.events.filter((e) => e.title.toLowerCase().includes(kw) || (e.location || "").toLowerCase().includes(kw)).slice(0, 10),
      schools: S.schools.filter((s) => s.name.toLowerCase().includes(kw) || s.city.toLowerCase().includes(kw)).slice(0, 10),
      people: S.teachers.filter((t) => t.full_name.toLowerCase().includes(kw)).slice(0, 10)
        .map((t) => ({ name: t.full_name, role: "teacher", school: t.school_name })),
    };
  }
  return needServer();
}

/* Race condition sungguhan di event loop JavaScript: setiap "permintaan" adalah fungsi async.
   Cara salah: baca sisa kursi, menunggu (verifikasi), lalu menulis. Di antara baca dan tulis,
   permintaan lain ikut membaca nilai lama. Cara benar: cek dan potong dalam satu langkah. */
async function simulateRace({ mode, registrants = 1000, quota = 100, concurrency = 16 }) {
  const t0 = performance.now();
  let seats = quota, registered = 0, next = 0;
  const pause = () => new Promise((r) => setTimeout(r, Math.random() * 2));
  const client = async () => {
    while (next < registrants) {
      next++;
      if (mode === "atomic") {
        if (seats > 0) { seats--; registered++; }
        await pause();
      } else {
        const left = seats;          // SELECT seats_left
        await pause();               // verifikasi data pendaftar
        if (left > 0) { seats = left - 1; registered++; }   // UPDATE seats_left = left - 1
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(64, concurrency)) }, client));
  const oversold = Math.max(0, registered - quota);
  return { mode, registrants, quota, concurrency, registered, seats_left: Math.max(0, seats), oversold,
           correct: oversold === 0, seconds: +((performance.now() - t0) / 1000).toFixed(3) };
}

/* Rekap paralel di browser dengan Web Worker: pola chunk -> hitung lokal -> gabung (Session 5). */
const RECAP_ROWS = 12_000_000;
let RECAP_DATA = null;
function recapData(schools) {
  if (RECAP_DATA) return RECAP_DATA;
  let x = 2026;
  const rnd = () => ((x = (x * 1103515245 + 12345) >>> 0) / 4294967296);
  const school = new Uint16Array(RECAP_ROWS), cents = new Int32Array(RECAP_ROWS);
  for (let i = 0; i < RECAP_ROWS; i++) {
    school[i] = Math.floor(rnd() * schools.length);
    const g = (rnd() + rnd() + rnd() + rnd() - 2) * 26 + 62;   // kira-kira normal, rata-rata 62
    cents[i] = Math.round(Math.max(0, Math.min(100, g)) * 100);
  }
  return (RECAP_DATA = { school, cents });
}
const WORKER_SRC = `onmessage = (m) => {
  const { school, cents, nSchools } = m.data;
  // per sekolah: jumlah peserta, total nilai, total kuadrat (untuk simpangan baku), lulus, dan histogram 10 kelas
  const count = new Float64Array(nSchools), sum = new Float64Array(nSchools), sq = new Float64Array(nSchools),
        pass = new Float64Array(nSchools), hist = new Float64Array(nSchools * 10);
  for (let i = 0; i < school.length; i++) {
    const s = school[i], c = cents[i];
    count[s]++; sum[s] += c; sq[s] += c * c;
    if (c >= 6000) pass[s]++;
    hist[s * 10 + Math.min(9, (c / 1000) | 0)]++;
  }
  postMessage({ count, sum, sq, pass, hist }, [count.buffer, sum.buffer, sq.buffer, pass.buffer, hist.buffer]);
};`;
const POOLS = {};
function pool(n) {   // worker dibuat sekali lalu dipakai ulang, seperti pool proses di server
  if (!POOLS[n]) {
    const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
    POOLS[n] = Array.from({ length: n }, () => new Worker(url));
  }
  return POOLS[n];
}
const runOn = (wk, msg, transfer) => new Promise((resolve, reject) => {
  wk.onmessage = (m) => resolve(m.data); wk.onerror = reject; wk.postMessage(msg, transfer);
});

async function localRecap(workers) {
  const S = await snapshot();
  const schools = S.schools;
  const { school, cents } = recapData(schools);
  const size = Math.ceil(RECAP_ROWS / workers);
  const wks = pool(workers);
  // Potongan data disiapkan sebelum stopwatch, lalu dipindahkan (transfer) ke worker tanpa disalin.
  const chunks = wks.map((_, w) => ({ school: school.slice(w * size, (w + 1) * size), cents: cents.slice(w * size, (w + 1) * size) }));
  const t0 = performance.now();
  const parts = await Promise.all(wks.map((wk, w) => runOn(wk, { ...chunks[w], nSchools: schools.length }, [chunks[w].school.buffer, chunks[w].cents.buffer])));
  const n = schools.length, count = new Float64Array(n), sum = new Float64Array(n), pass = new Float64Array(n);
  for (const p of parts) for (let i = 0; i < n; i++) { count[i] += p.count[i]; sum[i] += p.sum[i]; pass[i] += p.pass[i]; }
  const seconds = (performance.now() - t0) / 1000;
  const prov = {};
  schools.forEach((s, i) => { const r = (prov[s.province] ||= { name: s.province, participants: 0, sum: 0, pass: 0 }); r.participants += count[i]; r.sum += sum[i]; r.pass += pass[i]; });
  const by_province = Object.values(prov).map((r) => ({ name: r.name, participants: r.participants, average: r.sum / r.participants / 100,
    pass_rate: +((100 * r.pass) / r.participants).toFixed(1) })).sort((a, b) => b.average - a.average);
  const top_schools = schools.map((s, i) => ({ name: s.name, participants: count[i], average: count[i] ? sum[i] / count[i] / 100 : 0 }))
    .sort((a, b) => b.average - a.average).slice(0, 20);
  const total = sum.reduce((a, b) => a + b, 0);
  return { workers, rows: RECAP_ROWS, seconds: +seconds.toFixed(3), by_province, top_schools,
           checksum: { score_sum: (total / 100).toFixed(2), rows_counted: count.reduce((a, b) => a + b, 0) } };
}
