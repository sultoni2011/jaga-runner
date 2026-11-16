// Uji jaga.mjs tanpa jaringan: node --test (di folder ini). Data contoh sintetis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { nilai, kumpulkanAntre, gagalTerakhir, namaAman, BATAS_MUTLAK_MENIT } from "./jaga.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const SKRIP = path.join(DIR, "jaga.mjs");
const SEKARANG = "2026-11-16T03:07:00Z";
const S = Date.parse(SEKARANG);
const lalu = (menit) => new Date(S - menit * 60_000).toISOString();

// Bidang yang TIDAK boleh muncul di keluaran publik (diisi penanda unik supaya kebocoran mudah tertangkap).
const RAHASIA = {
  head_branch: "PENANDA-BRANCH-77",
  head_sha: "PENANDA-SHA-0123456789abcdef",
  display_title: "PENANDA-JUDUL-COMMIT",
  actor: { login: "PENANDA-ACTOR" },
  repository: { full_name: "PENANDA-PEMILIK/PENANDA-REPO" },
};
const run = (id, status, jobs, menitRun = 0, nama = "uji") => ({
  id, name: nama, status, created_at: lalu(menitRun), run_started_at: lalu(menitRun), jobs, ...RAHASIA,
});
const job = (status, menit) => ({ status, created_at: lalu(menit), started_at: lalu(menit), runner_name: "PENANDA-RUNNER" });

const teks = (h) => h.baris.join("\n");
const tanpaRahasia = (h) => {
  for (const p of ["PENANDA-BRANCH", "PENANDA-SHA", "PENANDA-JUDUL", "PENANDA-ACTOR", "PENANDA-PEMILIK", "PENANDA-REPO", "PENANDA-RUNNER"]) {
    assert.ok(!teks(h).includes(p), `keluaran memuat ${p}`);
  }
};

test("A1-1 antre 25 menit, runner tidak bekerja -> exit 1 + ringkasan", () => {
  const h = nilai({ runs: [run(101, "queued", [job("queued", 25)], 25)], riwayatJaga: [], sekarangMs: S });
  assert.equal(h.kode, 1);
  assert.match(teks(h), /Hasil: GAGAL - runner tampak macet/);
  assert.match(teks(h), /- run 101 \| uji \| antre sejak 2026-11-16 02:42 UTC \(09:42 WIB\) \| 25 menit/);
  assert.match(teks(h), /Restart-Service actions\.runner\.\*/);
  assert.match(teks(h), /pindah hotspot/);
  tanpaRahasia(h);
});

test("A1-2 antre 5 menit -> exit 0", () => {
  const h = nilai({ runs: [run(102, "queued", [job("queued", 5)], 5)], riwayatJaga: [], sekarangMs: S });
  assert.equal(h.kode, 0);
  assert.match(teks(h), /Hasil: AMAN/);
  assert.match(teks(h), /- run 102 \| uji \| .* \| 5 menit/);
});

test("A1-3 kosong -> exit 0", () => {
  const h = nilai({ runs: [], riwayatJaga: [], sekarangMs: S });
  assert.equal(h.kode, 0);
  assert.match(teks(h), /Run antre: 0/);
});

test("batas tepat 20 menit belum gagal (> 20, bukan >= 20); 21 menit gagal", () => {
  assert.equal(nilai({ runs: [run(1, "queued", [job("queued", 20)], 20)], riwayatJaga: [], sekarangMs: S }).kode, 0);
  assert.equal(nilai({ runs: [run(1, "queued", [job("queued", 21)], 21)], riwayatJaga: [], sekarangMs: S }).kode, 1);
});

test("tafsiran (a): runner sibuk (ada job in_progress) -> antre 40 menit tidak gagal", () => {
  const h = nilai({
    runs: [run(201, "in_progress", [job("completed", 30), job("in_progress", 25)], 30), run(202, "queued", [job("queued", 40)], 40, "drill-sql")],
    riwayatJaga: [], sekarangMs: S,
  });
  assert.equal(h.kode, 0);
  assert.match(teks(h), /Runner sedang menjalankan job: ya/);
  assert.match(teks(h), /- run 202 \| drill-sql \| .* \| 40 menit/);
});

test("tafsiran (a): run in_progress yang job berikutnya antre 30 menit tanpa job berjalan -> gagal (tingkat job, bukan run)", () => {
  const h = nilai({ runs: [run(203, "in_progress", [job("completed", 45), job("queued", 30)], 45)], riwayatJaga: [], sekarangMs: S });
  assert.equal(h.kode, 1);
  assert.match(teks(h), /- run 203 \| uji \| .* \| 30 menit/);
});

test(`tafsiran (a): batas mutlak ${BATAS_MUTLAK_MENIT} menit gagal walau runner sibuk; ${BATAS_MUTLAK_MENIT} tepat belum`, () => {
  const sibuk = run(301, "in_progress", [job("in_progress", 10)], 10);
  const h = nilai({ runs: [sibuk, run(302, "queued", [job("queued", 151)], 151)], riwayatJaga: [], sekarangMs: S });
  assert.equal(h.kode, 1);
  assert.match(teks(h), /antre lebih dari 150 menit walau runner sedang menjalankan job/);
  assert.equal(nilai({ runs: [sibuk, run(303, "queued", [job("queued", 150)], 150)], riwayatJaga: [], sekarangMs: S }).kode, 0);
});

test("keputusan 16 Nov (1): antre 25 menit + ada job berjalan -> tidak alarm (exit 0)", () => {
  const h = nilai({
    runs: [run(311, "in_progress", [job("in_progress", 12)], 12), run(312, "queued", [job("queued", 25)], 25)],
    riwayatJaga: [], sekarangMs: S,
  });
  assert.equal(h.kode, 0);
  assert.match(teks(h), /Hasil: AMAN/);
  assert.match(teks(h), /- run 312 \| uji \| .* \| 25 menit/);
  assert.match(teks(h), /Runner sedang menjalankan job: ya/);
});

test("keputusan 16 Nov (2): antre 160 menit + ada job berjalan -> alarm (exit 1)", () => {
  const h = nilai({
    runs: [run(321, "in_progress", [job("in_progress", 12)], 12), run(322, "queued", [job("queued", 160)], 160)],
    riwayatJaga: [], sekarangMs: S,
  });
  assert.equal(h.kode, 1);
  assert.match(teks(h), /Hasil: GAGAL - ada run antre lebih dari 150 menit walau runner sedang menjalankan job/);
  assert.match(teks(h), /- run 322 \| uji \| .* \| 160 menit/);
  assert.match(teks(h), /Runner sedang menjalankan job: ya/);
});

test("run queued tanpa daftar job memakai waktu run; status waiting/pending/requested = antre", () => {
  assert.equal(nilai({ runs: [run(401, "queued", [], 22)], riwayatJaga: [], sekarangMs: S }).kode, 1);
  for (const st of ["waiting", "pending", "requested"]) {
    assert.equal(nilai({ runs: [run(402, "in_progress", [job(st, 22)], 22)], riwayatJaga: [], sekarangMs: S }).kode, 1, st);
  }
});

test("tafsiran (b) anti-banjir: gagal 45 menit lalu -> DITAHAN exit 0; 125 menit lalu -> exit 1", () => {
  const runs = [run(501, "queued", [job("queued", 60)], 60)];
  const h1 = nilai({ runs, riwayatJaga: [{ id: 9001, conclusion: "failure", display_title: "jaga", run_started_at: lalu(45) }], sekarangMs: S });
  assert.equal(h1.kode, 0);
  assert.match(teks(h1), /DITAHAN \(anti-banjir\): run jaga terakhir gagal 45 menit lalu/);
  assert.match(teks(h1), /Email berikutnya paling cepat 2026-11-16 04:22 UTC \(11:22 WIB\)/);
  const h2 = nilai({ runs, riwayatJaga: [{ id: 9002, conclusion: "failure", display_title: "jaga", run_started_at: lalu(125) }], sekarangMs: S });
  assert.equal(h2.kode, 1);
});

test("tafsiran (b): UJI PAKSA, run ini sendiri, dan run sukses tidak dihitung anti-banjir", () => {
  const riwayat = [
    { id: 1, conclusion: "failure", display_title: "jaga UJI PAKSA", run_started_at: lalu(10) },
    { id: 2, conclusion: "failure", display_title: "jaga", run_started_at: lalu(0) },
    { id: 3, conclusion: "success", display_title: "jaga", run_started_at: lalu(30) },
  ];
  assert.equal(gagalTerakhir(riwayat, 2), null);
  const h = nilai({ runs: [run(502, "queued", [job("queued", 30)], 30)], riwayatJaga: riwayat, sekarangMs: S, idRunSendiri: 2 });
  assert.equal(h.kode, 1);
});

test("tafsiran (b): riwayat jaga tidak terbaca -> tidak menahan (email lebih baik daripada diam)", () => {
  const h = nilai({ runs: [run(503, "queued", [job("queued", 30)], 30)], riwayatJaga: null, sekarangMs: S });
  assert.equal(h.kode, 1);
  assert.match(teks(h), /riwayat run jaga tidak terbaca/);
});

test("uji_paksa: kosong -> exit 1 + UJI PAKSA, tidak ditahan anti-banjir", () => {
  const h = nilai({ runs: [], riwayatJaga: [{ id: 7, conclusion: "failure", display_title: "jaga", run_started_at: lalu(5) }], sekarangMs: S, ujiPaksa: true });
  assert.equal(h.kode, 1);
  assert.match(teks(h), /UJI PAKSA: run ini sengaja dibuat gagal/);
  assert.match(teks(h), /Hasil: AMAN/);
});

test("galat API -> exit 1; galat berulang dalam 2 jam -> ditahan", () => {
  const g = "daftar run (queued): HTTP 401 - token ditolak";
  assert.equal(nilai({ runs: [], riwayatJaga: [], sekarangMs: S, galat: g }).kode, 1);
  const h = nilai({ runs: [], riwayatJaga: [{ id: 8, conclusion: "failure", display_title: "jaga", run_started_at: lalu(30) }], sekarangMs: S, galat: g });
  assert.equal(h.kode, 0);
  assert.match(teks(h), /PEMERIKSAAN GAGAL/);
  assert.match(teks(h), /DITAHAN/);
});

test("privasi: nama workflow disaring (tanpa baris baru / perintah ::), bidang rahasia tidak tercetak", () => {
  assert.equal(namaAman("uji\n::add-mask::x"), "uji???add-mask??x");
  assert.equal(namaAman("a".repeat(60)).length, 40);
  const h = nilai({ runs: [run(601, "queued", [job("queued", 30)], 30, "drill\r\n::warning::x")], riwayatJaga: [], sekarangMs: S });
  assert.ok(!/\n::/.test(teks(h)));
  tanpaRahasia(h);
});

test("run tanpa waktu sah -> galat (bukan diam)", () => {
  assert.throws(() => kumpulkanAntre([{ id: 1, status: "queued", jobs: [{ status: "queued" }] }], S), /tanpa waktu antre yang sah/);
});

// ---- CLI (proses terpisah) ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jaga-"));
const berkas = (nama, isi) => {
  const f = path.join(tmp, nama);
  fs.writeFileSync(f, JSON.stringify(isi));
  return f;
};
const jalan = (args, env = {}) => {
  const bersih = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot ?? "" };
  return spawnSync(process.execPath, [SKRIP, ...args], { encoding: "utf8", env: { ...bersih, ...env } });
};

test("CLI --contoh: antre 25 -> 1, antre 5 -> 0, kosong -> 0, --uji-paksa -> 1", () => {
  const f25 = berkas("antre-25.json", { runs: [run(101, "queued", [job("queued", 25)], 25)] });
  const f5 = berkas("antre-5.json", { runs: [run(102, "queued", [job("queued", 5)], 5)] });
  const f0 = berkas("kosong.json", { runs: [] });
  const r25 = jalan(["--contoh", f25, "--sekarang", SEKARANG]);
  assert.equal(r25.status, 1, r25.stdout + r25.stderr);
  assert.match(r25.stdout, /25 menit/);
  assert.equal(jalan(["--contoh", f5, "--sekarang", SEKARANG]).status, 0);
  assert.equal(jalan(["--contoh", f0, "--sekarang", SEKARANG]).status, 0);
  const up = jalan(["--contoh", f0, "--sekarang", SEKARANG, "--uji-paksa"]);
  assert.equal(up.status, 1);
  assert.match(up.stdout, /UJI PAKSA/);
  assert.equal(jalan(["--contoh", f0, "--sekarang", SEKARANG], { UJI_PAKSA: "true" }).status, 1);
});

test("CLI mode jaringan tanpa JAGA_TOKEN -> exit 1 dengan pesan jelas, tanpa mencetak JAGA_REPO", () => {
  const r = jalan([], { JAGA_REPO: "PENANDA-PEMILIK/PENANDA-REPO", GITHUB_API_URL: "http://127.0.0.1:9" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /secret JAGA_TOKEN kosong/);
  assert.ok(!r.stdout.includes("PENANDA"));
});

test("CLI mode jaringan: API tak tersambung -> exit 1, pesan tanpa URL/nama repo", () => {
  const r = jalan([], { JAGA_TOKEN: "x", JAGA_REPO: "PENANDA-PEMILIK/PENANDA-REPO", GITHUB_API_URL: "http://127.0.0.1:9" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /tidak tersambung ke API GitHub/);
  assert.ok(!r.stdout.includes("PENANDA") && !r.stdout.includes("127.0.0.1"));
});

// ---- pagar isi workflow (berkas yang ikut disalin ke repo publik) ----
test("jaga.yml: tanpa action pihak ketiga, permissions kosong di atas, secret hanya JAGA_*, tanpa pemicu PR, cron bukan :00", () => {
  const baca = (f) => fs.readFileSync(path.join(DIR, ".github", "workflows", f), "utf8").replace(/\r\n/g, "\n");
  const y = baca("jaga.yml");
  assert.ok(!/^\s*-?\s*uses:/m.test(y), "ada uses:");
  assert.match(y, /^permissions: \{\}$/m);
  assert.deepEqual([...new Set([...y.matchAll(/secrets\.([A-Za-z0-9_]+)/g)].map((m) => m[1]))].sort(), ["JAGA_REPO", "JAGA_TOKEN"]);
  assert.ok(!/pull_request|push:|issue|fork/.test(y), "pemicu selain schedule/workflow_dispatch");
  const cron = [...y.matchAll(/cron: "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(cron, ["7,37 * * * *", "23 2 1 * *"]);
  assert.ok(y.includes("github.event.schedule == '7,37 * * * *'") && y.includes("github.event.schedule == '23 2 1 * *'"), "if job cocok dengan cron");
  const [periksa, keepalive] = y.split(/^  keepalive:$/m);
  assert.ok(keepalive && /permissions:\n\s+contents: write\n/.test(keepalive) && !/node |actions: write|secrets\./.test(keepalive),
    "keepalive: hanya contents: write, tanpa menjalankan kode repo, tanpa secret");
  assert.ok(/permissions:\n\s+actions: read/.test(periksa) && !/write/.test(periksa), "periksa: hanya actions: read");
  const h = baca("halo.yml");
  assert.ok(!/^\s*-?\s*uses:/m.test(h) && /^permissions: \{\}$/m.test(h) && !/secrets\./.test(h));
});
