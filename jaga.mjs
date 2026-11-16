#!/usr/bin/env node
// jaga.mjs - pemeriksa antrean runner self-hosted milik repo privat yang dijaga. Dijalankan workflow
// .github/workflows/jaga.yml di repo publik ini tiap 30 menit. Tanpa dependensi (Node >= 18: fetch bawaan).
//
// Keluaran (log publik + step summary) HANYA: id run, nama workflow, waktu/lama antre, saran. Tidak pernah mencetak
// nama repo yang dijaga, branch, judul run/commit, actor, sha, atau isi lain dari repo privat.
//
// Pakai:
//   node jaga.mjs
//       Mode jaringan. Env: JAGA_TOKEN (wajib, token baca-saja Actions repo privat), JAGA_REPO (wajib, "pemilik/nama";
//       disimpan sebagai secret supaya tersamar di log), TOKEN_REPO_SENDIRI (opsional, untuk anti-banjir: membaca riwayat
//       run jaga di repo publik ini), UJI_PAKSA ("true" = sengaja gagal). GITHUB_REPOSITORY, GITHUB_RUN_ID,
//       GITHUB_WORKFLOW_REF, GITHUB_API_URL, GITHUB_STEP_SUMMARY diisi GitHub Actions.
//   node jaga.mjs --contoh <berkas.json> --sekarang <ISO> [--uji-paksa]
//       Tanpa jaringan. Berkas: { "runs": [...run + "jobs": [...]], "riwayatJaga": [...run jaga], "galat": "teks" }.
//
// Keluar: 0 = aman, atau ditahan anti-banjir; 1 = runner tampak macet, pemeriksaan gagal, atau UJI PAKSA.
//
// Aturan (tafsiran blok, lihat README.md "Aturan pemeriksaan"):
//   - antre = job (atau run tanpa job) berstatus selain in_progress/completed (queued, waiting, pending, requested).
//   - GAGAL bila ada antre > 20 menit DAN tidak ada job in_progress (runner tidak sedang bekerja = tampak mati);
//     atau ada antre > 150 menit walau ada job in_progress (job macet / antrean tidak wajar).
//   - Anti-banjir: bila run jaga sebelumnya (bukan UJI PAKSA) gagal kurang dari 120 menit lalu, kegagalan baru ditahan
//     (exit 0, ditulis "DITAHAN"). Jadi email gagal paling banyak sekali per 2 jam.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BATAS_ANTRE_MENIT = 20;
export const BATAS_MUTLAK_MENIT = 150;
export const JEDA_EMAIL_MENIT = 120;
export const JUDUL_UJI_PAKSA = "jaga UJI PAKSA";
const STATUS_RUN_DIBACA = ["queued", "waiting", "pending", "requested", "in_progress"];
const MENIT = 60_000;

const waktu = (iso) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : NaN;
};
const pertamaSah = (...daftar) => {
  for (const x of daftar) {
    const t = waktu(x);
    if (Number.isFinite(t)) return t;
  }
  return NaN;
};

// Nama workflow dari repo privat: hanya huruf/angka/spasi/._()- dan maks 40 karakter (baris baru atau "::" tidak
// pernah sampai ke log, jadi tidak bisa menjadi perintah workflow).
export const namaAman = (s) => String(s ?? "?").replace(/[^A-Za-z0-9 ._()-]/g, "?").slice(0, 40) || "?";
const idAman = (x) => (/^[0-9]{1,20}$/.test(String(x)) ? String(x) : "?");

const dua = (n) => String(n).padStart(2, "0");
export function jamUtcWib(ms) {
  const u = new Date(ms);
  const w = new Date(ms + 7 * 60 * MENIT);
  const tgl = `${u.getUTCFullYear()}-${dua(u.getUTCMonth() + 1)}-${dua(u.getUTCDate())}`;
  return `${tgl} ${dua(u.getUTCHours())}:${dua(u.getUTCMinutes())} UTC (${dua(w.getUTCHours())}:${dua(w.getUTCMinutes())} WIB)`;
}

// runs: daftar run belum selesai, masing-masing membawa "jobs" (percobaan terakhir). Hasil: satu baris antre per run
// (job antre tertua) dan apakah ada job yang sedang dikerjakan runner.
export function kumpulkanAntre(runs, sekarangMs) {
  const antre = [];
  let sibuk = false;
  const sudah = new Set();
  for (const run of Array.isArray(runs) ? runs : []) {
    if (!run || run.status === "completed" || sudah.has(String(run.id))) continue;
    sudah.add(String(run.id));
    const jobs = Array.isArray(run.jobs) ? run.jobs.filter(Boolean) : [];
    if (jobs.some((j) => j.status === "in_progress")) sibuk = true;
    const tunggu = jobs.filter((j) => j.status !== "in_progress" && j.status !== "completed");
    let sejak = NaN;
    if (tunggu.length) {
      sejak = Math.min(...tunggu.map((j) => pertamaSah(j.created_at, j.started_at, run.run_started_at, run.created_at)));
    } else if (jobs.length === 0 && run.status !== "in_progress") {
      sejak = pertamaSah(run.run_started_at, run.created_at);
    } else {
      continue;
    }
    if (!Number.isFinite(sejak)) throw new Error(`data run ${idAman(run.id)} tanpa waktu antre yang sah`);
    antre.push({ id: idAman(run.id), nama: namaAman(run.name), sejak, menit: Math.floor((sekarangMs - sejak) / MENIT) });
  }
  antre.sort((a, b) => a.sejak - b.sejak);
  return { antre, sibuk };
}

// Waktu mulai run jaga terakhir yang GAGAL, selain run ini dan selain UJI PAKSA. null = tidak ada / tidak terbaca.
export function gagalTerakhir(riwayat, idRunSendiri) {
  if (!Array.isArray(riwayat)) return null;
  let t = null;
  for (const r of riwayat) {
    if (!r || r.conclusion !== "failure") continue;
    if (idRunSendiri != null && String(r.id) === String(idRunSendiri)) continue;
    if (String(r.display_title ?? "").includes("UJI PAKSA")) continue;
    const m = pertamaSah(r.run_started_at, r.created_at);
    if (Number.isFinite(m) && (t === null || m > t)) t = m;
  }
  return t;
}

const SARAN = [
  "Saran:",
  "1. Di laptop, PowerShell Administrator: Restart-Service actions.runner.*",
  "2. Cek internet laptop (buka github.com di browser).",
  "3. Internet putus/lambat: pindah hotspot, lalu ulangi langkah 1.",
  "4. Pastikan laptop menyala, dicolok, dan tidak tidur.",
];

// Inti keputusan + teks laporan. Masukan sudah berupa data (jaringan atau contoh); tidak ada efek samping.
export function nilai({ runs, riwayatJaga, sekarangMs, ujiPaksa = false, idRunSendiri = null, galat = null }) {
  const baris = [`JAGA RUNNER ${jamUtcWib(sekarangMs)}`];
  let alarm = false;
  let pemicu = [];
  let ringkas = "";
  if (galat) {
    alarm = true;
    ringkas = "pemeriksaan gagal";
    baris.push(`Hasil: PEMERIKSAAN GAGAL - ${galat}`);
  } else {
    const { antre, sibuk } = kumpulkanAntre(runs, sekarangMs);
    pemicu = antre.filter((a) => a.menit > BATAS_MUTLAK_MENIT || (!sibuk && a.menit > BATAS_ANTRE_MENIT));
    alarm = pemicu.length > 0;
    if (!alarm) {
      baris.push(`Hasil: AMAN - tidak ada run yang antre lebih dari ${BATAS_ANTRE_MENIT} menit tanpa runner bekerja.`);
    } else if (!sibuk) {
      ringkas = "runner tampak macet";
      baris.push(`Hasil: GAGAL - runner tampak macet: ada run antre lebih dari ${BATAS_ANTRE_MENIT} menit dan tidak ada job yang sedang berjalan.`);
    } else {
      ringkas = "antrean terlalu lama";
      baris.push(`Hasil: GAGAL - ada run antre lebih dari ${BATAS_MUTLAK_MENIT} menit walau runner sedang menjalankan job (job macet atau antrean tidak wajar).`);
    }
    baris.push(`Run antre: ${antre.length}`);
    for (const a of antre) baris.push(`- run ${a.id} | ${a.nama} | antre sejak ${jamUtcWib(a.sejak)} | ${a.menit} menit`);
    baris.push(`Runner sedang menjalankan job: ${sibuk ? "ya" : "tidak"}`);
  }
  let kode = alarm ? 1 : 0;
  if (alarm) {
    const t = gagalTerakhir(riwayatJaga, idRunSendiri);
    if (riwayatJaga == null) baris.push("Catatan: riwayat run jaga tidak terbaca; anti-banjir dilewati.");
    if (t !== null && sekarangMs - t < JEDA_EMAIL_MENIT * MENIT) {
      kode = 0;
      baris.push(
        `DITAHAN (anti-banjir): run jaga terakhir gagal ${Math.floor((sekarangMs - t) / MENIT)} menit lalu (${jamUtcWib(t)}). ` +
          `Email berikutnya paling cepat ${jamUtcWib(t + JEDA_EMAIL_MENIT * MENIT)} bila masih bermasalah.`,
      );
    } else {
      baris.push(...SARAN);
    }
  }
  if (ujiPaksa) {
    kode = 1;
    baris.push("UJI PAKSA: run ini sengaja dibuat gagal (uji_paksa=true) untuk membuktikan email gagal GitHub sampai. Bukan tanda runner bermasalah.");
  }
  return { kode, baris, pemicu, ringkas: ujiPaksa ? "UJI PAKSA" : ringkas };
}

// ---------- jaringan ----------
const PESAN_HTTP = {
  401: "token ditolak (salah, dicabut, atau kedaluwarsa): buat token baru lalu ganti secret JAGA_TOKEN",
  403: "izin kurang atau batas API: token harus punya Actions Read-only untuk repo yang dijaga",
  404: "repo tidak ditemukan: cek secret JAGA_REPO (bentuk pemilik/nama) dan pastikan repo itu dipilih di token",
};

async function ambil(url, token, jenis) {
  let r;
  try {
    r = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "jaga-runner",
      },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    // Pesan galat fetch tidak dicetak (bisa memuat URL = nama repo).
    throw new Error(`${jenis}: tidak tersambung ke API GitHub (${e?.name === "TimeoutError" ? "batas waktu 20 detik" : "jaringan"})`);
  }
  if (!r.ok) throw new Error(`${jenis}: HTTP ${r.status} - ${PESAN_HTTP[r.status] ?? "jawaban API tidak terduga"}`);
  return r.json();
}

async function bacaJaringan(env) {
  const api = (env.GITHUB_API_URL || "https://api.github.com").replace(/\/+$/, "");
  const hasil = { runs: [], riwayatJaga: null, galat: null };
  // Riwayat run jaga sendiri (repo publik ini) untuk anti-banjir. Gagal dibaca = tidak menahan (lebih baik email lebih).
  if (env.TOKEN_REPO_SENDIRI && /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(env.GITHUB_REPOSITORY ?? "")) {
    const berkas = /\/([^/@]+\.ya?ml)@/.exec(env.GITHUB_WORKFLOW_REF ?? "")?.[1] ?? "jaga.yml";
    try {
      const j = await ambil(`${api}/repos/${env.GITHUB_REPOSITORY}/actions/workflows/${berkas}/runs?status=failure&per_page=20`,
        env.TOKEN_REPO_SENDIRI, "riwayat jaga");
      hasil.riwayatJaga = Array.isArray(j.workflow_runs) ? j.workflow_runs : null;
    } catch {
      hasil.riwayatJaga = null;
    }
  }
  try {
    if (!env.JAGA_TOKEN) throw new Error("secret JAGA_TOKEN kosong: isi di Settings -> Secrets and variables -> Actions");
    if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(env.JAGA_REPO ?? "")) {
      throw new Error("secret JAGA_REPO kosong atau bukan bentuk pemilik/nama");
    }
    const runs = new Map();
    for (const s of STATUS_RUN_DIBACA) {
      const j = await ambil(`${api}/repos/${env.JAGA_REPO}/actions/runs?status=${s}&per_page=100&exclude_pull_requests=true`,
        env.JAGA_TOKEN, `daftar run (${s})`);
      for (const r of Array.isArray(j.workflow_runs) ? j.workflow_runs : []) {
        // Hanya bidang yang dipakai; sisanya (branch, judul, actor, sha, repo) dibuang di sini.
        runs.set(String(r.id), { id: r.id, name: r.name, status: r.status, created_at: r.created_at, run_started_at: r.run_started_at });
      }
    }
    for (const run of runs.values()) {
      const j = await ambil(`${api}/repos/${env.JAGA_REPO}/actions/runs/${idAman(run.id)}/jobs?filter=latest&per_page=100`,
        env.JAGA_TOKEN, `job run ${idAman(run.id)}`);
      run.jobs = (Array.isArray(j.jobs) ? j.jobs : []).map((x) => ({ status: x.status, created_at: x.created_at, started_at: x.started_at }));
    }
    hasil.runs = [...runs.values()];
  } catch (e) {
    hasil.galat = e instanceof Error ? e.message : String(e);
  }
  return hasil;
}

// ---------- CLI ----------
function argumen(argv) {
  const a = { contoh: null, sekarang: null, ujiPaksa: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--contoh") a.contoh = argv[++i];
    else if (argv[i] === "--sekarang") a.sekarang = argv[++i];
    else if (argv[i] === "--uji-paksa") a.ujiPaksa = true;
    else throw new Error(`argumen tidak dikenal: ${argv[i]}`);
  }
  return a;
}

export async function utama(argv, env) {
  const a = argumen(argv);
  const ujiPaksa = a.ujiPaksa || env.UJI_PAKSA === "true";
  let data;
  let sekarangMs;
  if (a.contoh) {
    sekarangMs = waktu(a.sekarang);
    if (!Number.isFinite(sekarangMs)) throw new Error("--contoh wajib disertai --sekarang <ISO>");
    const isi = JSON.parse(fs.readFileSync(a.contoh, "utf8"));
    data = { runs: isi.runs ?? [], riwayatJaga: isi.riwayatJaga === undefined ? [] : isi.riwayatJaga, galat: isi.galat ?? null };
  } else {
    sekarangMs = a.sekarang ? waktu(a.sekarang) : Date.now();
    data = await bacaJaringan(env);
  }
  let hasil;
  try {
    hasil = nilai({ ...data, sekarangMs, ujiPaksa, idRunSendiri: env.GITHUB_RUN_ID ?? null });
  } catch (e) {
    hasil = nilai({ ...data, galat: e instanceof Error ? e.message : String(e), sekarangMs, ujiPaksa, idRunSendiri: env.GITHUB_RUN_ID ?? null });
  }
  return hasil;
}

const langsung = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (langsung) {
  let hasil;
  try {
    hasil = await utama(process.argv.slice(2), process.env);
  } catch (e) {
    hasil = { kode: 1, baris: [`Hasil: PEMERIKSAAN GAGAL - ${e instanceof Error ? e.message : String(e)}`], ringkas: "pemeriksaan gagal" };
  }
  console.log(hasil.baris.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${hasil.baris.join("\n\n")}\n`);
    } catch {
      // ringkasan opsional
    }
  }
  if (hasil.kode !== 0 && process.env.GITHUB_ACTIONS === "true") console.log(`::error title=jaga::${hasil.ringkas || "gagal"}`);
  process.exit(hasil.kode);
}
