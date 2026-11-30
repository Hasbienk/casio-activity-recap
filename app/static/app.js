/* CASIO Activity Recap: front end tanpa build step (vanilla JS). */
"use strict";

const $view = document.getElementById("view");
const KIND = { training: "Pelatihan", competition: "Kompetisi", program: "Program" };
const fmt = (n) => (n == null ? "-" : Number(n).toLocaleString("id-ID"));
const fmtDate = (d) => (d ? new Date(d + (d.length === 10 ? "T00:00:00" : "")).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "-");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function token() { try { return localStorage.getItem("adminToken") || ""; } catch { return ""; } }
function setToken(t) { try { localStorage.setItem("adminToken", t); } catch { /* storage tidak tersedia */ } }

function toast(msg, isError = false) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.className = "show" + (isError ? " error" : "");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.className = ""), 3500);
}

async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.json !== undefined) { headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(opts.json); }
  if (token()) headers["X-Admin-Token"] = token();
  const res = await fetch("/api" + path, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = data.detail;
    const msg = typeof d === "string" ? d : d?.message || `Gagal (${res.status})`;
    const err = new Error(msg); err.status = res.status; err.data = d; throw err;
  }
  return data;
}

async function waitJob(id, onTick) {
  for (let i = 0; i < 600; i++) {
    const job = await api(`/jobs/${id}`);
    if (onTick) onTick(job);
    if (job.status === "done" || job.status === "failed") return job;
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new Error("Tugas terlalu lama.");
}

const kindBadge = (k) => `<span class="badge ${esc(k)}">${esc(KIND[k] || k)}</span>`;

function eventCard(e) {
  const peserta = e.registered || e.scored;
  return `<a class="card event-card" href="#/kegiatan/${e.id}">
    <div>${kindBadge(e.kind)}</div>
    <h3>${esc(e.title)}</h3>
    <div class="meta"><span>${fmtDate(e.start_date)}</span>${e.location ? `<span>${esc(e.location)}</span>` : ""}${e.province ? `<span>${esc(e.province)}</span>` : ""}</div>
    <div class="meta"><span>${fmt(peserta)} peserta di sistem</span><span>${fmt(e.photos)} foto</span><span>${fmt(e.views)} kali dilihat</span></div>
  </a>`;
}

// ------------------------------------------------------------------ halaman
const pages = {
  async home() {
    const [s, events] = await Promise.all([api("/stats"), api("/events?limit=6")]);
    const q = s.jobs || {};
    $view.innerHTML = `
      <section class="hero">
        <div class="card lead">
          <h1>Semua jejak kegiatan CASIO, di satu tempat</h1>
          <p>Pelatihan guru, kompetisi siswa, dan program poin guru tercatat lengkap dengan foto, nilai, leaderboard, dan sertifikat yang bisa diverifikasi.</p>
          <p>Pekerjaan berat (thumbnail, rekap, sertifikat) dikerjakan worker paralel di latar, jadi halaman tetap cepat.</p>
        </div>
        <div class="card">
          <h3>Antrian tugas worker</h3>
          <table><tbody>
            <tr><td>Menunggu</td><td class="num">${fmt(q.queued || 0)}</td></tr>
            <tr><td>Sedang dikerjakan</td><td class="num">${fmt(q.running || 0)}</td></tr>
            <tr><td>Selesai</td><td class="num">${fmt(q.done || 0)}</td></tr>
            <tr><td>Gagal</td><td class="num">${fmt(q.failed || 0)}</td></tr>
          </tbody></table>
          <p class="muted" style="margin-top:.6rem">Worker mengambil tugas dengan <code>FOR UPDATE SKIP LOCKED</code>.</p>
        </div>
      </section>
      <section class="grid stats">
        ${[["Kegiatan", s.events], ["Pelatihan", s.trainings], ["Kompetisi", s.competitions], ["Sekolah", s.schools],
           ["Guru", s.teachers], ["Siswa", s.students], ["Nilai tercatat", s.scores], ["Foto", s.media], ["Sertifikat", s.certificates]]
          .map(([l, v]) => `<div class="card stat"><div class="value">${fmt(v)}</div><div class="label">${l}</div></div>`).join("")}
      </section>
      <h2>Kegiatan terbaru</h2>
      <section class="grid cards">${events.map(eventCard).join("")}</section>`;
  },

  async events(params) {
    const kind = params.get("kind") || "";
    const q = params.get("q") || "";
    const events = await api(`/events?limit=200${kind ? "&kind=" + kind : ""}${q ? "&q=" + encodeURIComponent(q) : ""}`);
    $view.innerHTML = `
      <h1>Kegiatan</h1>
      <form class="row" id="filter" style="margin-bottom:1rem">
        <label>Jenis <select name="kind">
          <option value="">Semua</option>
          ${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${k === kind ? "selected" : ""}>${v}</option>`).join("")}
        </select></label>
        <label>Kata kunci <input name="q" value="${esc(q)}" placeholder="Jakarta, PRISM, ..."></label>
        <button type="submit">Terapkan</button>
      </form>
      <p class="muted">${fmt(events.length)} kegiatan</p>
      <section class="grid cards">${events.map(eventCard).join("") || '<div class="empty">Tidak ada kegiatan.</div>'}</section>`;
    document.getElementById("filter").onsubmit = (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      location.hash = `#/kegiatan?kind=${f.get("kind")}&q=${encodeURIComponent(f.get("q"))}`;
    };
  },

  async event(_, id) {
    const e = await api(`/events/${id}`);
    const rounds = (e.rounds || []).filter(Boolean);
    $view.innerHTML = `
      <p><a href="#/kegiatan">&larr; Semua kegiatan</a></p>
      <div>${kindBadge(e.kind)}</div>
      <h1>${esc(e.title)}</h1>
      <div class="meta" style="margin-bottom:.75rem">
        <span>${fmtDate(e.start_date)}${e.end_date ? " s.d. " + fmtDate(e.end_date) : ""}</span>
        ${e.location ? `<span>${esc(e.location)}</span>` : ""}${e.province ? `<span>${esc(e.province)}</span>` : ""}
        <span>${fmt(e.views)} kali dilihat</span>
      </div>
      ${e.description ? `<p>${esc(e.description)}</p>` : ""}
      ${e.source_url ? `<p><a href="${esc(e.source_url)}" target="_blank" rel="noopener">Sumber: artikel resmi CASIO</a></p>` : ""}
      <section class="grid stats">
        <div class="card stat"><div class="value">${fmt(e.registered)}</div><div class="label">Terdaftar</div></div>
        <div class="card stat"><div class="value">${fmt(e.scored)}</div><div class="label">Peserta bernilai</div></div>
        <div class="card stat"><div class="value">${e.quota == null ? "Tanpa batas" : fmt(e.seats_left) + " / " + fmt(e.quota)}</div><div class="label">Sisa kuota</div></div>
        <div class="card stat"><div class="value">${fmt(e.certificates)}</div><div class="label">Sertifikat</div></div>
      </section>
      <div class="tabs" role="tablist">
        <button data-tab="galeri" class="active">Galeri</button>
        ${rounds.length ? '<button data-tab="leaderboard">Leaderboard</button>' : ""}
        <button data-tab="peserta">Peserta</button>
        <button data-tab="sertifikat">Sertifikat</button>
        ${e.quota != null ? '<button data-tab="daftar">Daftar</button>' : ""}
        <button data-tab="kelola">Kelola (admin)</button>
      </div>
      <div id="tab"></div>`;
    const tabs = {
      galeri: () => tabGallery(id),
      leaderboard: () => tabLeaderboard(id, rounds),
      peserta: () => tabParticipants(id),
      sertifikat: () => tabCertificates(id),
      daftar: () => tabRegister(id),
      kelola: () => tabManage(id, rounds),
    };
    $view.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => {
      $view.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("active", x === b));
      tabs[b.dataset.tab]().catch((err) => toast(err.message, true));
    }));
    await tabGallery(id);
  },

  async teachers() {
    const rows = await api("/teachers/leaderboard?limit=50");
    $view.innerHTML = `
      <h1>Poin Guru</h1>
      <p class="muted">Seperti program CASIO Teacher Point: setiap aktivitas (ikut pelatihan, unggah bahan ajar, video) menambah poin. Total dihitung di <em>materialized view</em> dan disegarkan worker dengan <code>REFRESH ... CONCURRENTLY</code>, jadi halaman ini tetap bisa dibaca selama penyegaran.</p>
      <div class="card table-wrap"><table>
        <thead><tr><th class="num">#</th><th>Guru</th><th>Sekolah</th><th>Provinsi</th><th class="num">Aktivitas</th><th class="num">Poin</th></tr></thead>
        <tbody>${rows.map((r, i) => `<tr><td class="num">${i + 1}</td><td>${esc(r.full_name)}</td><td>${esc(r.school_name)}</td><td>${esc(r.province)}</td><td class="num">${fmt(r.activities)}</td><td class="num">${fmt(r.total_points)}</td></tr>`).join("")}</tbody>
      </table></div>`;
  },

  async recap() {
    $view.innerHTML = `
      <h1>Rekap Nilai Paralel</h1>
      <p>Rekap seluruh nilai lomba per provinsi dan sekolah dengan pola <strong>chunk &rarr; hitung lokal &rarr; gabung</strong> (Session 5). Setiap proses membaca rentang data miliknya, menghitung di salinan privat, lalu hasilnya digabung. Hasil harus identik untuk berapa pun jumlah proses.</p>
      <div class="card">
        <div class="row">
          <label>Jumlah worker <select id="rw"><option>1</option><option selected>2</option><option>4</option><option>8</option></select></label>
          <button id="run1">Jalankan rekap</button>
          <button id="runall" class="secondary">Bandingkan 1, 2, 4 worker</button>
        </div>
        <div id="bench" style="margin-top:1rem"></div>
        <p class="muted" style="margin-top:.6rem">Catatan Amdahl: pada data kecil, biaya membuat proses dan membuka koneksi lebih besar daripada pekerjaannya, jadi speedup bisa di bawah 1&times;. Jalankan <code>python -m scripts.bench_p3_recap</code> dengan 1 juta nilai untuk melihat speedup nyata.</p>
      </div>
      <div id="recap-out"></div>`;
    const runs = [];
    const drawBench = () => {
      if (!runs.length) return;
      const t1 = runs.find((r) => r.workers === 1)?.seconds;
      const max = Math.max(...runs.map((r) => r.seconds));
      const sums = new Set(runs.map((r) => JSON.stringify(r.checksum)));
      document.getElementById("bench").innerHTML = `
        <table><thead><tr><th>Worker</th><th class="num">Baris</th><th class="num">Waktu (detik)</th><th class="num">Speedup</th><th>Durasi</th></tr></thead><tbody>
        ${runs.map((r) => `<tr><td>${r.workers}</td><td class="num">${fmt(r.rows)}</td><td class="num">${r.seconds.toFixed(3)}</td>
          <td class="num">${t1 ? (t1 / r.seconds).toFixed(2) + "&times;" : "-"}</td>
          <td style="width:35%"><div class="bar-track"><div class="bar" style="width:${(100 * r.seconds / max).toFixed(1)}%"></div></div></td></tr>`).join("")}
        </tbody></table>
        <p style="margin-top:.6rem">${sums.size === 1 ? '<span class="badge ok">Hasil identik di semua run</span>' : '<span class="badge bad">Hasil berbeda!</span>'}
        <span class="muted"> checksum: ${esc(JSON.stringify(runs[0].checksum))}</span></p>`;
    };
    const run = async (w) => {
      const { job_id } = await api("/reports/recap", { method: "POST", json: { workers: w } });
      const job = await waitJob(job_id);
      if (job.status !== "done") throw new Error("Rekap gagal: " + (job.error || ""));
      const r = job.result;
      runs.push(r); drawBench(); showRecap(r);
    };
    const lock = (on) => ["run1", "runall"].forEach((i) => (document.getElementById(i).disabled = on));
    document.getElementById("run1").onclick = async () => { lock(true); try { await run(+document.getElementById("rw").value); } catch (e) { toast(e.message, true); } lock(false); };
    document.getElementById("runall").onclick = async () => { lock(true); runs.length = 0; try { for (const w of [1, 2, 4]) await run(w); } catch (e) { toast(e.message, true); } lock(false); };
  },

  async lab() {
    $view.innerHTML = `
      <h1>Lab PDC: Race Condition pada Kuota</h1>
      <p>Ribuan pendaftar mengirim permintaan bersamaan untuk kegiatan berkuota. Rekor nyata CASIO: <strong>2.811 siswa</strong> ikut penyisihan online CASIO Math Competition Sumatera Barat 2023.</p>
      <div class="grid two">
        <div class="card"><h3>Versi salah</h3><pre>seats = SELECT seats_left
if seats &gt; 0:
    (verifikasi data)
    UPDATE seats_left = seats - 1</pre><p class="muted">Cek dan tulis terpisah. Dua permintaan bisa lolos cek bersamaan.</p></div>
        <div class="card"><h3>Versi benar</h3><pre>UPDATE events
SET seats_left = seats_left - 1
WHERE id = $1 AND seats_left &gt; 0
RETURNING seats_left</pre><p class="muted">Cek dan ambil kursi dalam satu perintah atomic.</p></div>
      </div>
      <div class="card" style="margin-top:1rem">
        <div class="row">
          <label>Pendaftar <input id="n" type="number" value="1000" min="10" max="3000"></label>
          <label>Kuota <input id="quota" type="number" value="100" min="1" max="1000"></label>
          <label>Permintaan serentak <input id="cc" type="number" value="16" min="2" max="64"></label>
          <button id="unsafe" class="secondary">Jalankan versi salah</button>
          <button id="atomic">Jalankan versi benar</button>
        </div>
      </div>
      <div class="grid two" id="race-out" style="margin-top:1rem"></div>`;
    const go = async (mode, btn) => {
      btn.disabled = true;
      try {
        const r = await api("/lab/race", { method: "POST", json: { mode, registrants: +n.value, quota: +quota.value, concurrency: +cc.value } });
        const div = document.createElement("div");
        div.className = "card result " + (r.correct ? "ok" : "bad");
        div.innerHTML = `<h3>${mode === "unsafe" ? "Versi salah" : "Versi benar"} ${r.correct ? '<span class="badge ok">Benar</span>' : '<span class="badge bad">Kuota jebol</span>'}</h3>
          <div class="big">${fmt(r.registered)} terdaftar</div>
          <p>Kuota ${fmt(r.quota)} &middot; sisa kursi tercatat ${fmt(r.seats_left)} &middot; kelebihan <strong>${fmt(r.oversold)}</strong></p>
          <p class="muted">${fmt(r.registrants)} pendaftar, ${r.concurrency} permintaan serentak, ${r.seconds} detik</p>`;
        document.getElementById("race-out").prepend(div);
      } catch (e) { toast(e.message, true); }
      btn.disabled = false;
    };
    const n = document.getElementById("n"), quota = document.getElementById("quota"), cc = document.getElementById("cc");
    document.getElementById("unsafe").onclick = (e) => go("unsafe", e.target);
    document.getElementById("atomic").onclick = (e) => go("atomic", e.target);
  },

  async admin() {
    $view.innerHTML = `
      <h1>Admin</h1>
      <div class="grid two">
        <form class="card form" id="tok">
          <h3>Token admin</h3>
          <p class="muted">Dibutuhkan untuk unggah foto, input nilai, sertifikat, dan membuat kegiatan. Disimpan di browser ini saja.</p>
          <label>Token <input name="t" type="password" value="${esc(token())}" autocomplete="off"></label>
          <button>Simpan token</button>
        </form>
        <form class="card form" id="new-ev">
          <h3>Kegiatan baru</h3>
          <label>Judul <input name="title" required minlength="3"></label>
          <div class="row">
            <label>Jenis <select name="kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
            <label>Tanggal <input name="start_date" type="date" required></label>
            <label>Kuota <input name="quota" type="number" min="0" placeholder="kosong = tanpa batas"></label>
          </div>
          <div class="row">
            <label>Lokasi <input name="location"></label>
            <label>Provinsi <input name="province"></label>
          </div>
          <label>Deskripsi <textarea name="description" rows="3"></textarea></label>
          <button>Buat kegiatan</button>
        </form>
      </div>
      <h2>Tugas worker terbaru</h2>
      <div class="card table-wrap" id="jobs"></div>`;
    document.getElementById("tok").onsubmit = (e) => { e.preventDefault(); setToken(new FormData(e.target).get("t")); toast("Token disimpan."); };
    document.getElementById("new-ev").onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      f.quota = f.quota === "" ? null : +f.quota;
      for (const k of ["location", "province", "description"]) if (!f[k]) f[k] = null;
      try { const ev = await api("/events", { method: "POST", json: f }); toast("Kegiatan dibuat."); location.hash = `#/kegiatan/${ev.id}`; }
      catch (err) { toast(err.message, true); }
    };
    const jobs = await api("/jobs?limit=20");
    document.getElementById("jobs").innerHTML = `<table><thead><tr><th>ID</th><th>Jenis</th><th>Status</th><th>Worker</th><th>Dibuat</th></tr></thead><tbody>
      ${jobs.map((j) => `<tr><td>${j.id}</td><td>${esc(j.kind)}</td><td><span class="badge ${j.status === "done" ? "ok" : j.status === "failed" ? "bad" : ""}">${esc(j.status)}</span></td><td>${esc(j.worker || "-")}</td><td>${new Date(j.created_at).toLocaleString("id-ID")}</td></tr>`).join("")}
      </tbody></table>`;
  },

  async verify(_, code) {
    try {
      const c = await api(`/certificates/${encodeURIComponent(code)}`);
      $view.innerHTML = `<div class="card result ok"><h1>Sertifikat valid</h1>
        <p><strong>${esc(c.name)}</strong> tercatat mengikuti <strong>${esc(c.title)}</strong> (${fmtDate(c.start_date)}).</p>
        <p class="muted">Kode ${esc(c.code)}, diterbitkan ${new Date(c.issued_at).toLocaleString("id-ID")}</p>
        <a class="btn" href="${esc(c.pdf)}" target="_blank" rel="noopener">Unduh PDF</a></div>`;
    } catch {
      $view.innerHTML = `<div class="card result bad"><h1>Sertifikat tidak ditemukan</h1><p>Kode <code>${esc(code)}</code> tidak terdaftar.</p></div>`;
    }
  },

  async search(params) {
    const q = params.get("q") || "";
    const r = await api(`/search?q=${encodeURIComponent(q)}`);
    $view.innerHTML = `<h1>Hasil pencarian "${esc(q)}"</h1>
      <h2>Kegiatan</h2>${r.events.map((e) => `<p><a href="#/kegiatan/${e.id}">${esc(e.title)}</a> <small>${fmtDate(e.start_date)}</small></p>`).join("") || '<p class="muted">Tidak ada.</p>'}
      <h2>Sekolah</h2>${r.schools.map((s) => `<p>${esc(s.name)} <small>${esc(s.city)}, ${esc(s.province)}</small></p>`).join("") || '<p class="muted">Tidak ada.</p>'}
      <h2>Guru dan peserta</h2>${r.people.map((p) => `<p>${esc(p.name)} <small>${esc(p.role)} &middot; ${esc(p.school || "-")}</small></p>`).join("") || '<p class="muted">Tidak ada. Siswa tanpa persetujuan orang tua tidak ditampilkan.</p>'}`;
  },
};

function showRecap(r) {
  const prov = r.by_province, schools = r.top_schools;
  document.getElementById("recap-out").innerHTML = `
    <h2>Hasil rekap (${r.workers} worker, ${r.seconds} detik)</h2>
    <div class="grid two">
      <div class="card table-wrap"><h3>Per provinsi</h3><table><thead><tr><th>Provinsi</th><th class="num">Peserta</th><th class="num">Rata-rata</th><th class="num">Lulus &ge; 60</th></tr></thead>
        <tbody>${prov.map((p) => `<tr><td>${esc(p.name)}</td><td class="num">${fmt(p.participants)}</td><td class="num">${p.average.toFixed(2)}</td><td class="num">${p.pass_rate}%</td></tr>`).join("")}</tbody></table></div>
      <div class="card table-wrap"><h3>20 sekolah teratas (rata-rata)</h3><table><thead><tr><th>Sekolah</th><th class="num">Peserta</th><th class="num">Rata-rata</th></tr></thead>
        <tbody>${schools.map((s) => `<tr><td>${esc(s.name)}</td><td class="num">${fmt(s.participants)}</td><td class="num">${s.average.toFixed(2)}</td></tr>`).join("")}</tbody></table></div>
    </div>`;
}

async function tabGallery(id) {
  const media = await api(`/events/${id}/media`);
  document.getElementById("tab").innerHTML = media.length
    ? `<div class="gallery">${media.map((m) => `<figure>${m.status === "ready" ? `<a href="/files/thumbs/${esc(m.thumb_md)}" target="_blank" rel="noopener"><img loading="lazy" src="/files/thumbs/${esc(m.thumb_sm)}" alt="${esc(m.filename)}"></a>` : esc(m.status === "failed" ? "Gagal diproses" : "Sedang diproses...")}</figure>`).join("")}</div>`
    : '<div class="empty">Belum ada foto. Admin bisa mengunggah di tab Kelola.</div>';
}

async function tabLeaderboard(id, rounds) {
  const el = document.getElementById("tab");
  el.innerHTML = `<div class="row" style="margin-bottom:.75rem"><label>Babak <select id="round">${rounds.map((r) => `<option>${esc(r)}</option>`).join("")}</select></label></div><div class="card table-wrap" id="lb"></div>
    <p class="muted" style="margin-top:.5rem">Leaderboard dihitung di depan oleh worker setiap nilai berubah, lalu dibaca langsung tanpa mengurutkan ulang. Nama siswa tanpa persetujuan orang tua ditampilkan sebagai inisial (UU PDP Pasal 25).</p>`;
  const load = async () => {
    const rows = await api(`/events/${id}/leaderboard?round=${encodeURIComponent(round.value)}&limit=50`);
    document.getElementById("lb").innerHTML = `<table><thead><tr><th class="num">Peringkat</th><th>Nama</th><th>Sekolah</th><th class="num">Nilai</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td class="num">${r.rank}</td><td>${esc(r.name)}</td><td>${esc(r.school_name)}</td><td class="num">${r.score.toFixed(2)}</td></tr>`).join("")}</tbody></table>`;
  };
  const round = document.getElementById("round");
  round.onchange = load;
  await load();
}

async function tabParticipants(id) {
  const rows = await api(`/events/${id}/participants?limit=200`);
  document.getElementById("tab").innerHTML = rows.length
    ? `<div class="card table-wrap"><table><thead><tr><th>Nama</th><th>Peran</th><th>Sekolah</th></tr></thead><tbody>${rows.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.role === "teacher" ? "Guru" : "Siswa"}</td><td>${esc(p.school)}</td></tr>`).join("")}</tbody></table></div><p class="muted">Menampilkan maksimal 200 pendaftar.</p>`
    : '<div class="empty">Belum ada pendaftar. Peserta lomba tercatat lewat nilai di tab Leaderboard.</div>';
}

async function tabCertificates(id) {
  const rows = await api(`/events/${id}/certificates?limit=100`);
  document.getElementById("tab").innerHTML = rows.length
    ? `<div class="card table-wrap"><table><thead><tr><th>Nama</th><th>Kode verifikasi</th><th></th></tr></thead><tbody>${rows.map((c) => `<tr><td>${esc(c.name)}</td><td><code>${esc(c.code)}</code></td><td><a href="/verify/${esc(c.code)}">Verifikasi</a> &middot; <a href="/api/certificates/${esc(c.code)}/pdf" target="_blank" rel="noopener">PDF</a></td></tr>`).join("")}</tbody></table></div>`
    : '<div class="empty">Sertifikat belum diterbitkan. Admin bisa menerbitkan di tab Kelola.</div>';
}

async function tabRegister(id) {
  document.getElementById("tab").innerHTML = `<form class="card form" id="reg" style="max-width:420px">
    <h3>Pendaftaran</h3><p class="muted">Kuota dijaga dengan satu perintah atomic, jadi tidak akan pernah terlampaui.</p>
    <label>ID peserta <input name="pid" type="number" min="1" required></label><button>Daftar</button></form>`;
  document.getElementById("reg").onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api(`/events/${id}/register`, { method: "POST", json: { person_id: +new FormData(e.target).get("pid") } }); toast(`Terdaftar. Sisa kuota ${r.seats_left}.`); }
    catch (err) { toast(err.message, true); }
  };
}

async function tabManage(id, rounds) {
  const el = document.getElementById("tab");
  el.innerHTML = `<div class="grid two">
    <form class="card form" id="up"><h3>Unggah foto</h3><p class="muted">Server langsung menjawab; thumbnail dibuat worker paralel (satu foto = satu tugas).</p>
      <input name="files" type="file" accept="image/jpeg,image/png,image/webp" multiple required><button>Unggah</button><div id="up-status" class="muted"></div></form>
    <form class="card form" id="sc"><h3>Input nilai juri</h3><p class="muted">Memakai optimistic locking: jika juri lain sudah mengubah nilai, simpanan ditolak.</p>
      <div class="row"><label>ID peserta <input name="pid" type="number" min="1" required></label><label>Babak <input name="round" value="${esc(rounds[0] || "final")}" required></label></div>
      <div class="row"><label>Nilai <input name="score" type="number" min="0" max="100" step="0.01" required></label><label>Juri <input name="judge" value="Juri 1" required></label></div>
      <div class="row"><button type="button" class="secondary" id="load-score">Muat nilai saat ini</button><button>Simpan</button></div><div id="sc-status" class="muted"></div></form>
    <div class="card form"><h3>Sertifikat massal</h3><p class="muted">Satu PDF per peserta, dibuat paralel oleh worker.</p><button id="cert">Terbitkan sertifikat</button><div id="cert-status" class="muted"></div></div>
  </div>`;
  let version = null;
  const sc = document.getElementById("sc");
  document.getElementById("load-score").onclick = async () => {
    const f = new FormData(sc);
    const r = await api(`/events/${id}/scores/${f.get("pid")}?round=${encodeURIComponent(f.get("round"))}`);
    version = r.version; if (r.score != null) sc.score.value = r.score;
    document.getElementById("sc-status").textContent = r.version ? `Versi ${r.version}, terakhir oleh ${r.judged_by}.` : "Belum ada nilai.";
  };
  sc.onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(sc);
    try {
      const r = await api(`/events/${id}/scores`, { method: "POST", json: { person_id: +f.get("pid"), round: f.get("round"), score: +f.get("score"), judge: f.get("judge"), expected_version: version } });
      version = r.version; toast(`Nilai tersimpan (versi ${r.version}). Leaderboard diperbarui di latar.`);
    } catch (err) {
      if (err.status === 409 && err.data?.current) { version = err.data.current.version; document.getElementById("sc-status").textContent = `Ditolak: nilai sudah ${err.data.current.score} oleh ${err.data.current.judged_by} (versi ${version}). Periksa lalu simpan lagi.`; }
      toast(err.message, true);
    }
  };
  document.getElementById("up").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(); for (const f of e.target.files.files) fd.append("files", f);
    const st = document.getElementById("up-status"); st.textContent = "Mengunggah...";
    try {
      const t0 = performance.now();
      const r = await api(`/events/${id}/media`, { method: "POST", body: fd });
      st.textContent = `${r.accepted.length} file diterima dalam ${Math.round(performance.now() - t0)} ms${r.rejected.length ? `, ${r.rejected.length} ditolak` : ""}. Thumbnail diproses...`;
      setTimeout(() => tabGallery(id).catch(() => {}), 4000);
    } catch (err) { st.textContent = ""; toast(err.message, true); }
  };
  document.getElementById("cert").onclick = async (e) => {
    e.target.disabled = true;
    const st = document.getElementById("cert-status");
    try {
      const { job_id } = await api(`/events/${id}/certificates`, { method: "POST" });
      if (!job_id) { st.textContent = "Sudah ada di antrian."; return; }
      const job = await waitJob(job_id, (j) => (st.textContent = `Status: ${j.status}`));
      st.textContent = job.status === "done" ? `${job.result.issued} sertifikat dalam ${job.result.seconds} detik (${job.result.processes} proses).` : "Gagal.";
    } catch (err) { toast(err.message, true); }
    e.target.disabled = false;
  };
}

// ------------------------------------------------------------------ router
async function route() {
  if (location.pathname.startsWith("/verify/") && location.hash) return location.replace("/" + location.hash);
  if (location.pathname.startsWith("/verify/")) return render(() => pages.verify(null, decodeURIComponent(location.pathname.split("/")[2])));
  const [path, qs] = (location.hash.slice(1) || "/").split("?");
  const params = new URLSearchParams(qs || "");
  const parts = path.split("/").filter(Boolean);
  document.querySelectorAll(".nav a").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === "#/" + (parts[0] || "")));
  if (!parts.length) return render(() => pages.home());
  if (parts[0] === "kegiatan" && parts[1]) return render(() => pages.event(params, parts[1]));
  const map = { kegiatan: "events", guru: "teachers", rekap: "recap", lab: "lab", admin: "admin", cari: "search", verify: "verify" };
  const page = pages[map[parts[0]]];
  if (!page) return ($view.innerHTML = '<div class="empty">Halaman tidak ditemukan.</div>');
  return render(() => page(params, parts[1]));
}

async function render(fn) {
  $view.innerHTML = '<div class="loading">Memuat...</div>';
  try { await fn(); } catch (err) { $view.innerHTML = `<div class="card result bad"><h3>Gagal memuat</h3><p>${esc(err.message)}</p></div>`; }
  $view.focus({ preventScroll: true });
}

document.getElementById("search-form").onsubmit = (e) => {
  e.preventDefault();
  const q = document.getElementById("search-input").value.trim();
  if (q.length >= 2) location.hash = `#/cari?q=${encodeURIComponent(q)}`;
};
window.addEventListener("hashchange", route);
route();
