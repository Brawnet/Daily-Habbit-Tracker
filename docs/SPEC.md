# Habbit — Spesifikasi v1

Aplikasi PWA pribadi Habit Tracker & Daily Journal untuk satu pengguna di banyak Device (iOS Safari Home Screen & Android Chrome). Biaya Rp0.

Sumber kebenaran lain (baca dulu, jangan diduplikasi di sini):

- `GLOSSARY.md` — istilah domain. Pakai istilah ini **persis** di kode, UI, nama sheet, dan komentar (Habit, Scheduled Time, Archived Habit, Check-in, Streak, Day, Journal Entry, Diary, Device, Reminder).
- `docs/adr/0001` offline-first · `0002` Sheets sumber kebenaran, Diary satu arah · `0003` arsitektur Reminder · `0004` layout `--app-height` & floating bottom nav · `0005` Journal History & pengeditan entry lampau · `0006` judul opsional Journal Entry & Heading 3 Diary · `0007` Scheduled Time opsional pada Habit & Kolom ke-8 `Habits`.

Nama aplikasi: **Habbit** (dengan dua "b", disengaja). UI berbahasa **Inggris**. Pengaturan tema per Device tersedia dalam 3 pilihan: `Light`, `Dark`, dan `System` (default mengikuti tema Device).

---

## 1. Aturan domain

| Aturan | Detail |
|---|---|
| Day | `YYYY-MM-DD` dari waktu **lokal Device**, ganti tengah malam. Bangun dari `getFullYear/getMonth/getDate` — jangan `toISOString()` (UTC). Saat app terbuka melewati tengah malam atau kembali terlihat, UI re-render ke Day baru. |
| Check-in | Biner. Maks satu per Habit per Day. ID deterministik `${habitId}:${day}`. Membatalkan = `deleted: true` (tombstone), bukan hapus baris. |
| Jendela Check-in | Hanya **hari ini dan kemarin** yang bisa ditambah/dibatalkan. Masa depan & lebih lama dari kemarin: read-only. |
| Habit | Hanya harian. Bisa tambah, ganti nama, atur `Scheduled Time` opsional (`HH:MM` lokal Device atau `""` untuk `Anytime`), urut naik/turun (khusus `Anytime`; `Habit` terjadwal otomatis urut kronologis), arsip/aktifkan lagi (mempertahankan `scheduledTime`). `Scheduled Time` bersifat panduan visual lunak tanpa penalti terlambat maupun trigger push terpisah. **Tidak ada hapus.** Ganti nama tidak mengubah riwayat. |
| Streak | Lihat GLOSSARY. Hari ini belum Check-in → hitung dari kemarin. Contoh: Check-in 17,18,19; tanggal 20 pagi = 3; tanggal 21 tanpa Check-in 20 = 0. |
| Journal Entry | Maks satu per Day, key = `day`. Judul opsional (`title`: single-line trim, maks. 120 karakter, fallback dinamis ke `Day` milik entri saat kosong), tanpa Mood. Entry yang sudah ada dapat diedit kembali untuk semua Day hingga hari ini (`day <= today`), sedangkan pembuatan entry baru dibatasi di Device maksimal 7 hari ke belakang (`[today - 7, today]`). Masa depan dilarang. Entry dianggap "ada/tertulis" bila `!isBlank(title) || !isBlank(content)`. |
| Diary | Google Docs, satu file per tahun, urut kronologis. Ditulis Apps Script, tidak pernah dibaca aplikasi. Lihat §6.3. |
| Reminder | Satu jam global untuk semua Device (default `20:00`, diatur di Settings, tersinkron). Dikirim maks sekali per hari, hanya bila ada Habit aktif tanpa Check-in hari ini **atau** belum ada Journal Entry hari ini. Ke semua Device yang mengaktifkan notifikasi. Tap → buka tab Today. Zona waktu server: `Asia/Jakarta`. |
| Search | Di Device (offline). Case- & diacritic-insensitive. Query dipecah per spasi, semua token harus cocok (AND) terhadap `title`, `content`, atau representasi tanggal (`2026-10-20`, `20 oct 2026`, `20 october 2026`, `tuesday`, `oct 2026`). Token yang cocok di `title` dan `content` di-highlight dengan `<mark>`. |

## 2. Struktur repo

```
/frontend                 ← proyek Vite vanilla JS (Vercel Root Directory)
  /api/send-push.js       ← Vercel Serverless Function (Node)
  /public/icon.svg        ← sumber ikon; PNG dihasilkan @vite-pwa/assets-generator
  /src
    main.js  styles.css  sw.js
    /shared/contracts.js  ← JSDoc typedef, konstanta ACTIONS, ERRORS, STORES
    /domain/              ← fungsi murni: day, streak, stats, search
    /data/                ← config, db, repo, outbox, merge, api, sync
    /pwa/                 ← install, push, update
    /ui/                  ← shell, today, history, settings, activities
  index.html  vite.config.js  vitest.config.js  pwa-assets.config.js  package.json
/gas-backend
  Code.gs  appsscript.json
  /tests/*.test.js        ← memuat Code.gs via node:vm + stub global GAS; dijalankan Vitest dari /frontend
/docs/adr  /docs/SPEC.md  GLOSSARY.md  README.md (panduan deploy)
```

## 3. Stack & dependency

Vanilla JS (ES modules), tanpa framework UI. Install dengan versi **exact** (`npm install -E`), versi stabil terbaru saat instalasi:

- runtime: `idb`, `workbox-precaching`, `workbox-routing`, `web-push` (hanya dipakai `/api`)
- dev: `vite`, `vite-plugin-pwa`, `tailwindcss`, `@tailwindcss/vite`, `vitest`, `fake-indexeddb`, `@vite-pwa/assets-generator`

`vite-plugin-pwa` memakai strategi **`injectManifest`** (`src/sw.js` kustom karena butuh handler push) dan `registerType: 'prompt'` (toast "Update available · Reload"; jangan auto-reload saat user mengetik jurnal). Tanpa library chart.

`package.json` scripts minimal: `dev`, `build`, `preview`, `test` (`vitest run`), `generate-pwa-assets`.

## 4. Data model

Semua timestamp ISO-8601 UTC string. `updatedAt` diisi Device saat mutasi; `serverUpdatedAt` diisi server saat menulis (dipakai untuk cursor pull, kebal clock skew).

```js
/** @typedef {{ id: string /*uuid*/, name: string /*1–60*/, sortOrder: number, archived: boolean, linkedActivity?: 'journal' | 'book_summary' | null, scheduledTime?: string /*HH:MM or ''*/, createdAt: string, updatedAt: string }} Habit */
/** @typedef {{ id: string /*uuid*/, habitId: string, day: string /*YYYY-MM-DD*/, deleted: boolean, updatedAt: string }} CheckIn */
/** @typedef {{ day: string /*YYYY-MM-DD*/, title?: string /*<=120*/, content: string, updatedAt: string, printedToDiaryAt: string }} JournalEntry */
/** @typedef {{ key: 'reminderTime', value: string, updatedAt: string }} Setting */
/** @typedef {{ id: string, title: string, author: string, createdAt: string, updatedAt: string }} Book */
/** @typedef {{ id: string, bookId: string, title: string, content: string, sortOrder: number, createdAt: string, updatedAt: string }} BookChapter */
/** @typedef {{ id: string, title: string, author: string, type: 'Book' | 'Course' | 'Article' | 'Other', status: 'Backlog' | 'In Progress' | 'Completed', totalPages: number, summary: string, archived: boolean, createdAt: string, updatedAt: string }} Activity */

Google Sheets (dibuat `setup()`; seluruh sheet diformat teks `@` agar tanggal tidak dikonversi; boolean ditulis/dibaca sebagai string `TRUE`/`FALSE`):

| Sheet | Kolom (header baris 1) |
|---|---|
| `Habits` | id, name, sortOrder, archived, createdAt, updatedAt, serverUpdatedAt, scheduledTime |
| `Check_Ins` | id, habitId, day, deleted, updatedAt, serverUpdatedAt |
| `Journal_Entries` | day, content, updatedAt, printedToDiaryAt, serverUpdatedAt, title |
| `Settings` | key, value, updatedAt, serverUpdatedAt |
| `Push_Subscriptions` | deviceId, endpoint, p256dh, auth, createdAt |
| `Activities` | id, title, author, type, status, totalPages, summary, archived, createdAt, updatedAt, serverUpdatedAt |

IndexedDB `habbit` (via `idb`): stores `habits` (keyPath `id`), `checkIns` (`id`, index `habitId`), `journalEntries` (`day`), `settings` (`key`), `activities` (`id`), `books` (`id`), `bookChapters` (`id`, index `bookId`), `outbox` (`key` = `${type}:${recordKey}`, nilai = snapshot record terbaru, ter-coalesce), `meta` (`key`: `cursor`, `lastSyncedAt`). Catatan: `books` dan `bookChapters` adalah workspace pembelajaran lokal pada Device dan tidak diantrikan ke outbox sync Google Sheets.

localStorage: `habbit.gasUrl`, `habbit.pin`, `habbit.deviceId` (uuid, dibuat sekali), `habbit.theme` (`'light' | 'dark' | 'system'`, default `'system'`, lokal per Device dan tidak disinkronkan ke Google Sheets).

## 5. Kontrak API (PWA → Apps Script)

Satu endpoint: URL `/exec` Web App. **Semua** request:

```js
fetch(gasUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // hindari preflight CORS
  redirect: 'follow',                                      // ikuti 302 Apps Script
  body: JSON.stringify({ pin, deviceId, action, ...payload }),
});
```

Server: `JSON.parse(e.postData.contents)`. Selalu HTTP 200 (Apps Script tak bisa set status), body JSON:

- sukses `{ ok: true, ... }`
- gagal `{ ok: false, error: 'UNAUTHORIZED' | 'BAD_REQUEST' | 'RATE_LIMITED' | 'INTERNAL', message }`

`doGet` hanya mengembalikan `{ ok: true, app: 'habbit' }` — tidak pernah data.

| action | payload | respons |
|---|---|---|
| `ping` | — | `{ ok, serverTime, timeZone }` |
| `sync` | `{ since: string\|null, changes: { habits, checkIns, journalEntries, settings, activities } }` | `{ ok, cursor, changes: {…sama}, rejected: [{ type, key, reason }] }` |
| `subscribePush` | `{ subscription: PushSubscriptionJSON }` | `{ ok }` (upsert per `deviceId`) |
| `unsubscribePush` | — | `{ ok }` |
| `testPush` | — | `{ ok, results }` (kirim ke Device pemanggil saja) |

Aturan `sync` di server (di dalam `LockService.getScriptLock().waitLock(20000)`):

1. `now` = waktu server, dipaksa monoton (> nilai terakhir di Script Properties).
2. Per record masuk: cari by key. Tulis bila belum ada **atau** `incoming.updatedAt > existing.updatedAt` (dengan `incoming.updatedAt` dibatasi atas / clamped ke waktu server `now` untuk mencegah pemalsuan timestamp masa depan); set `serverUpdatedAt = now`. `printedToDiaryAt` dari klien diabaikan. Aturan lock sinkronisasi:
   - Check-in: hanya hari ini dan kemarin (`day === todayJakarta || day === yesterdayJakarta`) yang dapat diubah; tanggal di luar jendela ini ditolak dengan reason `LOCKED`.
   - Journal Entry: semua catatan hingga hari ini (`day <= todayJakarta`) disinkronkan via LWW dan dapat diperbarui tanpa lock `printedToDiaryAt` agar edit masa lalu dan sinkronisasi offline tetap diterima (ADR-0005). Hanya entri masa depan (`day > todayJakarta`) atau format tanggal tidak valid yang ditolak dengan `LOCKED`.
3. Balas semua record dengan `serverUpdatedAt > since` (`since` null = semua). `cursor = now`.

Auth: bandingkan `pin` dengan Script Property `PIN` menggunakan perbandingan timing-safe (`timingSafeEqualPin`). PIN minimal 4 karakter. Kegagalan >10x berturut-turut dalam 10 menit (CacheService terproteksi LockService) → `RATE_LIMITED` selama 10 menit bagi percobaan tidak terautentikasi (pemanggil dengan PIN valid tidak terpengaruh DoS lockout).

## 6. Backend Apps Script (`gas-backend/Code.gs`)

Container-bound ke Spreadsheet. `appsscript.json`: `timeZone: "Asia/Jakarta"`, `runtimeVersion: "V8"`, webapp `executeAs: USER_DEPLOYING`, `access: ANYONE_ANONYMOUS`, `oauthScopes` eksplisit berprinsip least privilege (`https://www.googleapis.com/auth/spreadsheets.currentonly` dan `https://www.googleapis.com/auth/drive.file`, serta `script.external_request`, `script.scriptapp`).

Satu file, tetapi logika murni (format/parse heading Diary, posisi sisip, keputusan Reminder, merge LWW, teks notifikasi) dipisah ke fungsi tanpa akses global GAS agar bisa diuji di Node.

### 6.1 Script Properties

`PIN` (diisi manual user, disarankan ≥16 karakter acak, minimal 4 karakter), `PUSH_SHARED_SECRET` (dibuat `setup()` bila kosong, di-mask pada log eksekusi agar tidak bocor), `PUSH_ENDPOINT_URL` (diisi manual setelah deploy Vercel), `DIARY_FOLDER_ID`, `DIARY_DOC_<YYYY>`, `LAST_REMINDER_DAY`, `LAST_SERVER_NOW`.

### 6.2 `setup()` — idempoten, dijalankan manual sekali

Buat sheet + header (termasuk perluasan otomatis header `Habits` dari 7 ke 8 kolom dan `Journal_Entries` dari 5 ke 6 kolom pada spreadsheet eksisting) + format teks bila belum ada; buat folder Drive `Habbit Diary`; generate `PUSH_SHARED_SECRET` bila kosong; hapus lalu pasang ulang trigger `printDiary` (harian ~02:00) dan `checkReminder` (tiap 10 menit); log ringkasan + langkah berikutnya.

### 6.3 `syncDiaryEntries()` & `printDiary()` (auto-sync 10 menit & trigger harian)

Auto-sync jurnal ke Google Drive Doc dijalankan setiap 10 menit di dalam siklus background `checkReminder()` serta di-catch up harian pada `printDiary()` (~02:00 Jakarta).

Ambil Journal Entry yang belum dicetak (`!printedToDiaryAt`, selama `title` atau `content` tidak kosong) atau telah diedit setelah pencetakan (`serverUpdatedAt > printedToDiaryAt`). Entri dikelompokkan per tahun (`YYYY`) untuk membuka dan menyimpan setiap Google Doc sekali per siklus di folder `DIARY_FOLDER_ID`:
- Bila heading tanggal sudah ada di Doc:
  - Jika `title` atau `content` diisi: update Heading 3 opsional (`title` bila ada) dan isi paragraf secara in-place di bawah Heading 2 tanggal tersebut tanpa membuat heading tanggal duplikat.
  - Jika `title` dan `content` keduanya kosong/dihapus: hapus heading tanggal dan seluruh paragraf entri tersebut dari Doc.
- Bila heading tanggal belum ada dan `title` atau `content` tidak kosong: sisipkan blok di **posisi kronologis**:
  - Heading 2: `EEEE, d MMMM yyyy` (contoh `Tuesday, 20 October 2026`)
  - Heading 3 opsional: `title` (hanya disisipkan bila tidak kosong)
  - satu paragraf Normal per baris `content` (bila ada)
  - satu paragraf kosong sebagai pemisah
- Set `printedToDiaryAt = serverNow`. Entry yang gagal dicoba lagi di run berikutnya.
- Aturan `LOCKED`: hanya entri masa depan (`day > todayJakarta`) yang ditolak sinkronisasinya; seluruh `Journal Entry` dengan `day <= todayJakarta` yang baru ditulis atau diperbarui akan disisipkan secara kronologis atau diperbarui in-place di Google Docs `Diary` oleh `syncDiaryEntries()`.

### 6.4 `checkReminder()` (trigger 10 menit)

Menjalankan `syncDiaryEntries(ss, props, { includeToday: true })` dalam blok `try/catch` agar entri jurnal hari ini otomatis tersimpan ke Google Doc setiap 10 menit tanpa menunggu pergantian hari.

Kemudian mengevaluasi pengiriman push notification:
Keluar bila: `nowHHMM < reminderTime`, atau `LAST_REMINDER_DAY === todayJakarta`, atau tidak ada subscription, atau `PUSH_ENDPOINT_URL` kosong. Hitung Habit aktif tanpa Check-in (non-deleted) hari ini dan apakah Journal Entry hari ini ada (`!isBlank(title) || !isBlank(content)`). Tidak ada yang tertunda → set `LAST_REMINDER_DAY`, keluar. Selain itu `UrlFetchApp` POST ke `PUSH_ENDPOINT_URL` dengan header `x-push-secret` dan body `{ subscriptions, notification: { title: 'Habbit', body, url: '/?tab=today' } }`. Teks body: `2 habits left · Journal not written yet` / `1 habit left` / `Journal not written yet`. Hapus subscription yang hasilnya 404/410. Set `LAST_REMINDER_DAY`.
## 7. Web Push

- VAPID dibuat user: `npx web-push generate-vapid-keys`.
- Env Vercel: `VITE_VAPID_PUBLIC_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:…`), `PUSH_SHARED_SECRET`.
- `api/send-push.js`: POST saja; tolak 401 bila `x-push-secret` tidak cocok (perbandingan constant-time); kirim via `web-push` (TTL 3600) ke setiap subscription; balas `{ results: [{ endpoint, ok, statusCode }] }`. Stateless, tanpa jadwal.
- `src/sw.js`: `precacheAndRoute(self.__WB_MANIFEST)`, navigation fallback ke `index.html`; `push` → **selalu** `showNotification` (iOS mencabut izin bila push tidak menampilkan notifikasi); `notificationclick` → fokus jendela yang ada atau buka `url`. Request ke Apps Script tidak di-cache.
- `pwa/push.js`: state `unsupported | needs-install (iOS non-standalone) | default | denied | subscribed`. `requestPermission()` hanya dari tap tombol. Subscribe → action `subscribePush`.

## 8. PWA & kompatibilitas iOS/Android (wajib semua)

- `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` (tanpa `maximum-scale`).
- `apple-mobile-web-app-capable=yes`, `mobile-web-app-capable=yes`, `apple-mobile-web-app-status-bar-style=black-translucent`, `apple-mobile-web-app-title=Habbit`, `<link rel="apple-touch-icon" href="/apple-touch-icon-180x180.png">`, `<meta id="meta-theme-color" name="theme-color">` (`#F6F5F2` light / `#161514` dark) serta CSS `color-scheme` disinkronkan dinamis mengikuti tema aktif (`Light`, `Dark`, atau `System`).
- Manifest: `name`/`short_name` `Habbit`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, ikon 192/512/maskable.
- Header: `padding-top: env(safe-area-inset-top)`; floating bottom nav (`position: absolute` di dalam `.shell-layout`, bukan `position: fixed` sesuai `ADR-0004`): `bottom: max(12px, env(safe-area-inset-bottom, 12px))` serta ruang gulir bawah `#tab-content` `calc(max(12px, env(safe-area-inset-bottom, 12px)) + 88px)`; kiri/kanan juga untuk landscape. Tinggi layout menggunakan arsitektur `--app-height` dalam normal flow (`100dvh` di browser, di-override ke `100vh` saat standalone via `navigator.standalone` / `@media (display-mode: standalone)` dan disinkronisasi dinamis via `computeAppHeight()` piksel aktual untuk mengisi penuh layar tanpa celah status bar maupun pemotongan).
- Semua `input`, `select`, `textarea`: `font-size: 16px` minimum.
- Install: `beforeinstallprompt` → tombol Install (Android). iOS Safari & belum standalone (`navigator.standalone !== true` dan bukan `display-mode: standalone`) → instruksi "Tap Share → Add to Home Screen" **plus** catatan: aplikasi terpasang punya storage terpisah, atur sync setelah install. Sudah terpasang → "Installed ✓".
- Panggil `navigator.storage.persist()` saat startup bila tersedia.
- Aksesibilitas: target sentuh ≥44px, `aria-pressed` pada tombol Check-in, label untuk semua input, fokus terlihat, hormati `prefers-reduced-motion`, kontras AA.

## 9. Sync klien (`data/`)

- Setiap mutasi lewat `repo.js`: set `updatedAt`, `put` ke store, upsert ke `outbox`, emit event perubahan, `scheduleSync(3000)`.
- `syncNow()`: satu in-flight saja. Kirim isi outbox + `since = meta.cursor`. Sukses → hapus entri outbox yang `updatedAt`-nya sama dengan yang dikirim; merge `changes` (menang bila lokal tidak ada atau `incoming.updatedAt > local.updatedAt`, kecuali lokal masih di outbox dengan `updatedAt` lebih baru; `printedToDiaryAt` selalu dari server); simpan `cursor`, `lastSyncedAt`. Record `rejected` LOCKED → ambil versi server.
- Pemicu: startup, `visibilitychange` → visible, `online`, `scheduleSync`, tombol Sync now. Tanpa config → app tetap berfungsi penuh secara lokal, status "Not configured".
- Status: `not-configured | idle | syncing | offline | error`, + jumlah pending, ditampilkan kecil di header.

## 10. UI (4 tab, floating solid flat bottom nav dengan ikon + label terlihat dan warna aktif Terracotta: Today · Activities · History · Settings; route `?tab=`)

- **Today**: tanggal panjang; progres `3/5 done`; daftar Habit aktif terurut kronologis `Scheduled Time` (`00:00` → `23:59`, seri waktu oleh `sortOrder`) di atas kelompok `Anytime` (`sortOrder`) dengan heading `Anytime` kondisional hanya bila keduanya ada; setiap Habit terjadwal menampilkan `Scheduled Time` sesuai locale Device pada baris metadata sekunder; kartu Habit selesai tetap di posisi kronologisnya; tombol Check-in + Streak (`🔥 5`); kontrol `+ Add Habit` dan form onboarding *Welcome* empty state memakai *custom time picker popover* klik penuh (kolom jam + langkah 5 menit `:00`–`:55`, adaptif locale 12/24 jam Device, tombol `Clear` & `Done` di dalam popover); klik *Popular Starter* chip mengisi nama Habit lalu memfokuskan kolom `Scheduled Time` (tidak otomatis membuat sebelum disubmit); link ke Manage Habits.
- **History**: khusus riwayat Habit (tetap tanpa tampilan `Scheduled Time`; kartu per Habit aktif: heatmap 12 minggu dengan kolom = minggu dan baris Senin–Minggu, Streak saat ini, Streak terpanjang, completion 30 hari dengan penyebut = Day dalam 30 hari terakhir sejak `createdAt` Habit; sel hari ini & kemarin bisa di-tap untuk toggle Check-in, lainnya read-only; bagian "Archived Habits" ter-collapse).
- **Settings**: *Appearance* (pilihan tema per Device: `Light` | `Dark` | `System`, berlaku seketika tanpa tombol simpan) · *Sync* (URL Web App, PIN `type=password`, Test connection → `ping`, Sync now, last synced, status) · *Manage Habits* (tambah + *custom time picker popover* `Scheduled Time` opsional & `Clear` di dalam popover, daftar aktif dikelompokkan *Scheduled* kronologis di atas *Anytime* sesuai *Today*, catatan bahwa Habit terjadwal otomatis ikut urutan jam, edit inline nama/*custom time picker* `Scheduled Time`/`Clear`/`Linked Activity`, `▲`/`▼` terkunci dengan `aria-disabled="true"` + toast penjelas bagi Habit terjadwal namun bebas di antara `Anytime`, archive/unarchive yang menjaga `scheduledTime`) · *Reminder* (*custom time picker popover* tanpa tombol `Clear` yang menyimpan saat `Done`/tutup, Enable notifications, Send test notification, status) · *Install App* (§8) · versi aplikasi.
- **Activities**: Choice Hub untuk **Books Summary** (pustaka buku, tambah buku, *Continue Summary* per Book Chapter, dan *Read the Summary* terkompilasi) serta **Journals** (menu 2 pilihan *Write a Journal* dan *Journal History*, sementara deep link `?tab=activities&subview=journal` langsung ke *Write a Journal*). Saat memasuki layar tulis (*Write a Journal*, *Edit Journal*, maupun *Continue Summary*), shell otomatis mengaktifkan mode fokus penulisan layar penuh yang menyembunyikan `<header>` dan `#bottom-nav` (dikembalikan seketika saat keluar atau pindah tab) serta mendocking bilah alat pemformatan bawah (`Bullet`, `Numbered`, hitungan kata, status simpan, dan tombol aksi utama) tepat di atas keyboard virtual ponsel lewat `window.visualViewport` (`max-w-2xl` terpusat di desktop, penuh tepi-ke-tepi di ponsel). *Write a Journal* dan *Edit Journal* menyusun semua pertanyaan prompt secara vertikal berurutan dalam satu kanvas gulir (`#journal-prompts-scroll`) sebagai seksi dokumen penuh lebar tanpa sekat kartu maupun bilah stepper `1/2/3`, dengan tiap bidang tulis otomatis memanjang (`min-h-[42dvh]`, `16px`), bilah atas ringkas (`← Back to Journals` / `← Back to Entry`, status simpan, dan *Customize* hanya pada hari ini), strip `Title & Day` lipat-buka (toggle judul opsional + pemilih kalender `[today - 7, today]` di mode *Write* atau tanggal di mode *Edit*; drawer input judul `maxlength="120"`, `16px`, `>= 44×44px` dengan *placeholder* fallback `Title (defaults to <Day>)` yang ikut autosave tanpa mengubah hitungan kata refleksi), serta tombol utama **Done** dan tombol pemformatan (`Bullet`/`Numbered` yang mengikuti editor prompt yang sedang difokuskan) di bilah bawah untuk flush autosave tertunda, menampilkan notifikasi toast di atas (`"Your journal has been saved"`, hilang otomatis 3 detik), lalu kembali ke **Today** (`?tab=today`, membersihkan `subview=journal`) atau *Entry Reader*. *Continue Summary* memakai bilah atas ringkas (`← Back`, dropdown `#chapter-select`, `Read`), judul chapter tanpa batas tepi (`16px`), kanvas ringkasan penuh tinggi layar, dan bilah pemformatan bawah lengket dengan `Save Chapter ✓` / `Save Changes ✓`. *Journal History* menampilkan judul kustom dengan tanggal pendek di baris sekunder (atau langsung tanggal pendek bila tanpa judul), menyediakan search offline dengan `<mark>` di judul dan cuplikan, empty state CTA *Write Today's Journal*, tampilan *Entry Reader* read-only (judul kustom sebagai `<h1>` + tanggal panjang di subjudul, atau tanggal panjang sebagai `<h1>` tanpa duplikasi bila tanpa judul), serta tombol *Edit Journal* untuk mengedit entry `day <= today` (termasuk prompt arsip yang sudah berjawaban).

## 11. Tes (Vitest) — wajib hijau

- `domain/day`: toDay lokal (bukan UTC) dekat tengah malam, addDays lintas bulan/tahun, jendela Check-in, `isJournalEditable` (`day <= today`), `isJournalCreatable` (batas 7 hari inklusif).
- `domain/journal`: kompilasi/dekompilasi prompt, sanitasi HTML, normalisasi judul opsional (`<=120`), status tertulis judul-saja, resolusi fallback `Day`, hitungan kata khusus jawaban prompt.
- `domain/schedule`: validasi/normalisasi `Scheduled Time` (`HH:MM` / `""`), format locale Device (`Intl.DateTimeFormat`), partisi & pengurutan kronologis `Habit` terjadwal + `Anytime`.
- `domain/streak`: contoh §1, hari ini sudah/belum Check-in, gap, Check-in `deleted` diabaikan, longest streak.
- `domain/stats`: completion rate dengan Habit baru < 30 hari; bentuk heatmap & awal minggu Senin.
- `domain/search`: AND token lintas judul/`content`/tanggal, diakritik, cocok tanggal, rentang highlight judul & `content`.
- `data/merge` + `data/sync` (fake-indexeddb, `fetch` di-mock): LWW dua arah, outbox coalesce, outbox tidak terhapus bila record berubah saat sync in-flight, LOCKED.
- `gas-backend/tests`: auth & rate limit, sync upsert + cursor monoton, LOCKED, format/parse heading Diary, posisi sisip kronologis (awal/tengah/akhir/entri terlambat), keputusan & teks Reminder, idempotensi `setup()` (dengan stub).

## 12. Definition of Done

- `npm run build` dan `npm test` di `/frontend` hijau; tidak ada error di console saat `npm run preview`.
- Lighthouse/PWA: manifest valid, SW terdaftar, app terbuka offline setelah kunjungan pertama.
- Setiap butir §8 terverifikasi di kode.
- `README.md` berisi panduan deploy langkah demi langkah (Bahasa Indonesia): Spreadsheet + Apps Script (paste `Code.gs` & `appsscript.json`, isi `PIN`, jalankan `setup()`, deploy Web App *Execute as Me / Anyone*, cara update tanpa ganti URL: *Manage deployments → Edit → New version*) → VAPID keys → push ke GitHub → Vercel (Root Directory `frontend`, env vars §7) → isi `PUSH_ENDPOINT_URL` → install di iPhone & Android → isi URL/PIN di Settings → Enable notifications → troubleshooting (CORS/redirect, PIN salah, notifikasi iOS butuh 16.4+ dan app terpasang, cache SW lama).
- Tidak ada rahasia (PIN, secret, VAPID private key) di repo.
