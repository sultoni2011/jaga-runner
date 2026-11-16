# jaga-runner - penjaga runner laptop

Tiap 30 menit workflow `jaga` membaca antrean GitHub Actions di **repo privat yang dijaga** (dengan token baca-saja).
Bila ada run yang menunggu runner laptop terlalu lama, run `jaga` dibuat **merah**, lalu GitHub mengirim email
"Run failed" ke pemilik repo ini. Tidak ada yang ditulis ke repo privat.

Kenapa repo publik terpisah: menit GitHub Actions di repo publik gratis, sedangkan repo privat tidak boleh memakai
runner GitHub.

Log repo publik bisa dibaca siapa saja. Karena itu skrip hanya mencetak: id run, nama workflow, waktu dan lama antre,
dan saran. Nama repo privat disimpan sebagai secret (`JAGA_REPO`), jadi tersamar `***` di log. Branch, judul
run/commit, nama pengguna, sha, dan isi repo privat tidak pernah dicetak.

Isi repo ini:

| Berkas | Guna |
|---|---|
| `.github/workflows/halo.yml` | uji sekali bahwa Actions repo publik jalan (langkah 1); boleh dihapus sesudah lulus |
| `.github/workflows/jaga.yml` | jadwal tiap 30 menit + tombol manual + keepalive bulanan |
| `jaga.mjs` | pemeriksa (Node bawaan runner, tanpa paket tambahan) |
| `jaga.test.mjs` | uji tanpa jaringan: `node --test` |

## Langkah pasang

Kerjakan berurutan. Gagal di satu langkah = berhenti, laporkan ke reviewer (cukup teks pesan galatnya).

### 1. Buat repo publik dan uji `halo`

1. github.com -> tombol **+** (kanan atas) -> **New repository**. Repository name: `jaga-runner`. Pilih **Public**.
   Centang **Add a README file**. Klik **Create repository**.
   Harapan: halaman repo baru terbuka.
2. **Add file** -> **Create new file**. Di kotak nama ketik persis `.github/workflows/halo.yml` (garis miring membuat
   folder). Tempel isi berkas `halo.yml`. Klik **Commit changes...** -> **Commit changes**.
   Harapan: berkas `halo.yml` tampil di folder `.github/workflows`.
3. Tab **Actions** -> klik **halo** di kiri -> **Run workflow** -> **Run workflow**.
   Harapan: dalam 1-2 menit muncul run `halo` bercentang hijau; buka run -> job `halo` -> langkah **Halo** berisi
   `halo: Actions repo publik berjalan` dan versi Node (`v20...` atau lebih baru).

Bila tombol Run workflow tidak ada, run merah, atau muncul pesan tagihan/akun dibatasi: **BERHENTI**, jangan lanjut
ke langkah 2, laporkan teks pesannya.

### 2. Buat token baca-saja (fine-grained)

1. Foto profil (kanan atas) -> **Settings** -> **Developer settings** (paling bawah kiri) -> **Personal access tokens**
   -> **Fine-grained tokens** -> **Generate new token**.
2. Isi:
   - Token name: `jaga-runner`
   - Resource owner: akun Anda sendiri
   - Expiration: **Custom** -> tanggal 1 tahun dari hari ini (catat tanggalnya)
   - Repository access: **Only select repositories** -> pilih **hanya** repo privat yang dijaga (satu repo saja;
     jangan pilih repo `jaga-runner`, jangan pilih "All repositories")
   - Permissions -> Repository permissions -> **Actions: Read-only**. **Metadata: Read-only** ikut otomatis (wajib,
     tidak bisa dimatikan). Semua izin lain biarkan **No access**. Account permissions: semua **No access**.
3. Klik **Generate token**.
   Harapan: ringkasan sebelum tombol menyebut 1 repository dan hanya akses **read** ke **actions** dan **metadata**
   (tidak ada kata write, tidak ada izin lain). Token tampil sekali: salin. Jangan tempel token di chat, dokumen,
   atau berkas mana pun selain secret di langkah 3.

### 3. Isi secret di repo `jaga-runner`

Repo `jaga-runner` -> **Settings** -> **Secrets and variables** -> **Actions** -> **New repository secret**:

1. Name `JAGA_TOKEN`, Secret = token dari langkah 2 -> **Add secret**.
2. Name `JAGA_REPO`, Secret = `pemilik/nama-repo` repo privat yang dijaga, persis seperti di alamat
   `github.com/pemilik/nama-repo` -> **Add secret**.

Harapan: bagian Repository secrets berisi dua nama: `JAGA_REPO` dan `JAGA_TOKEN`.

### 4. Salin berkas

Untuk tiap berkas, urut seperti di bawah: **Add file** -> **Create new file** -> ketik nama persis -> tempel isi ->
**Commit changes**. README.md: buka berkas `README.md` -> ikon pensil -> ganti seluruh isi -> **Commit changes**.

1. `jaga.mjs`
2. `jaga.test.mjs`
3. `README.md`
4. `.github/workflows/jaga.yml` (terakhir, supaya jadwal pertama sudah menemukan `jaga.mjs`)

Harapan: tab **Actions** memuat dua workflow di kiri: `halo` dan `jaga`. Pemeriksaan terjadwal pertama muncul
dalam 30-60 menit (jadwal GitHub sering terlambat beberapa menit).

### 5. Uji email gagal (`uji_paksa`)

1. Pastikan email gagal menyala: foto profil -> **Settings** -> **Notifications** -> bagian **Actions**: pilih
   **Email** dan centang **Only notify for failed workflows**.
2. Repo `jaga-runner` -> **Actions** -> **jaga** -> **Run workflow** -> centang **uji_paksa** -> **Run workflow**.
   Harapan: run `jaga UJI PAKSA` merah dalam 1-2 menit. Buka run -> job `periksa` -> langkah **Periksa antrean
   runner** memuat `Hasil: AMAN` (atau `GAGAL` bila memang ada antre), baris `Runner sedang menjalankan job: ...`, dan
   baris `UJI PAKSA: run ini sengaja dibuat gagal ...`. Email "Run failed: jaga" masuk dalam beberapa menit (cek juga
   folder Spam).
   Bila log memuat `PEMERIKSAAN GAGAL - ... HTTP 401` atau `HTTP 404`: token atau `JAGA_REPO` salah -> ulangi
   langkah 2 atau 3.
3. **Run workflow** sekali lagi **tanpa** centang.
   Harapan: run `jaga` hijau, log `Hasil: AMAN`.

Catatan: email jadwal dikirim ke pengguna yang terakhir mengubah baris `cron` di `jaga.yml` (Anda, karena Anda yang
meng-commit berkas itu). Bila workflow pernah dinonaktifkan lalu diaktifkan lagi, email dikirim ke pengguna yang
mengaktifkannya.

## Aturan pemeriksaan

- **Antre** = job (atau run yang belum punya job) berstatus `queued`, `waiting`, `pending`, atau `requested`.
- **Merah** bila:
  - ada antre **lebih dari 20 menit** dan **tidak ada job yang sedang berjalan** (runner menganggur padahal ada
    pekerjaan = runner tampak mati/putus), atau
  - ada antre **lebih dari 150 menit** walau ada job berjalan (job macet atau antrean tidak wajar).
- Runner hanya satu, jadi run yang menunggu di belakang run lain yang sedang berjalan **bukan** tanda rusak dan tidak
  membuat merah. Runner mati tertangkap paling lambat sekitar 50 menit sesudah run mulai antre (20 menit + jeda
  jadwal 30 menit), ditambah keterlambatan jadwal GitHub.
- **Anti-banjir**: bila run `jaga` sebelumnya gagal kurang dari 120 menit lalu, kegagalan baru **ditahan** (run hijau,
  log menulis `DITAHAN (anti-banjir)` dan jam email berikutnya). Jadi email paling banyak sekali per 2 jam. Run
  `UJI PAKSA` tidak dihitung. Riwayat dibaca dari daftar run `jaga` repo ini; bila daftar itu tidak terbaca, tidak
  ada yang ditahan.
- **Keepalive**: GitHub mematikan jadwal repo publik sesudah 60 hari tanpa aktivitas. Tanggal 1 tiap bulan job
  `keepalive` membuat satu commit kosong "keepalive bulanan (jaga.yml)".

## Batasan yang diketahui

- Jadwal GitHub bisa terlambat atau sesekali terlewat; pemeriksaan berikutnya tetap jalan.
- Token tidak boleh membaca status runner secara langsung (butuh izin Administration, sengaja tidak diberikan), jadi
  "runner mati" disimpulkan dari antrean.
- Token berlaku 1 tahun. Sesudah kedaluwarsa, run merah dengan `HTTP 401`: buat token baru (langkah 2), ganti secret
  `JAGA_TOKEN` (langkah 3).
- Repo ini harus tetap **publik** (skrip diambil tanpa kata sandi, dan menit gratis hanya untuk repo publik).

## Mematikan sementara

Repo `jaga-runner` -> **Actions** -> **jaga** -> tombol **...** (kanan atas) -> **Disable workflow**. Menyalakan
lagi: tombol yang sama -> **Enable workflow** (email jadwal sesudah itu dikirim ke akun yang menekan Enable).

## Menghapus

1. Repo `jaga-runner` -> **Settings** -> paling bawah **Delete this repository**.
2. Foto profil -> **Settings** -> **Developer settings** -> **Personal access tokens** -> **Fine-grained tokens** ->
   `jaga-runner` -> **Delete**.

Harapan: repo hilang dari daftar repo Anda dan token `jaga-runner` hilang dari daftar token.

## Uji lokal

```
node --test
```

Harapan: `# tests 21`, `# pass 21`, dan `# fail 0`. Mencoba satu contoh tanpa jaringan:
`node jaga.mjs --contoh <berkas.json> --sekarang 2026-11-16T03:07:00Z` (bentuk berkas: lihat `jaga.test.mjs`).
