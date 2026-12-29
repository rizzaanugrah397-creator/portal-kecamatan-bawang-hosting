# Portal Informasi Wilayah & Web GIS Kecamatan Bawang

Portal informasi wilayah resmi dan sistem informasi geografis (Web GIS) interaktif 5 tingkat untuk **Kecamatan Bawang, Kabupaten Banjarnegara, Jawa Tengah** (`Kode Kemendagri 33.04.05`).

## Menjalankan Lokal & Hosting

### Persyaratan Server
- **Node.js versi `>= 22.5`** (direkomendasikan **Node.js 24 LTS**) karena menggunakan modul bawaan `node:sqlite` tanpa dependensi eksternal (`npm install` tidak diperlukan).
- Untuk deployment cepat, gunakan arsip siap upload `portal-kecamatan-bawang-hosting.zip` atau salin file/folder berikut ke server:
  - `server.mjs`
  - `package.json`
  - `public/` (seluruh tampilan web, Leaflet lokal, ikon, dan layer `public/gis/*.geojson`)
  - `data/` (`seed_data.json`, `gis_stats.json`, `unverified_schools.json`, dan `portal.db`)

### Menjalankan Aplikasi
```bash
node server.mjs
# atau
npm start
```

Server otomatis membaca `PORT` dan `HOST` dari environment variable (bawaan `0.0.0.0:3000`), sehingga langsung kompatibel dengan VPS (PM2/Nginx/Caddy), Railway, Render, Fly.io, maupun cPanel/DirectAdmin Node.js App.
Buka di browser lokal pada: `http://127.0.0.1:3000`

### Akun Dashboard Admin
- **URL:** `http://127.0.0.1:3000/admin`
- **Username:** `admin`
- **Password bawaan:** `Bawang@2026` *(dapat diubah pada tab Informasi Wilayah & Akun)*

### Pengujian Otomatis
```powershell
npm run verify
```

## Struktur Proyek
- `server.mjs` — Server HTTP Node.js (v24) + database SQLite (`node:sqlite` di `data/portal.db`) dengan validasi batas poligon desa otomatis untuk input titik lokasi admin.
- `scripts/build_gis_dataset.mjs` — Penggabungan dan validasi dataset spasial dari ekspor QGIS2Web asli (`qgis2web_2026_12_29-15_50_19_194423/`), OpenStreetMap, Overture Maps Places, Kemendikdasmen, dan Wikidata.
- `scripts/build_seed_data.mjs` — Penyusunan profil 18 desa, daftar sekolah dengan koordinat belum terverifikasi (`data/unverified_schools.json`), serta berita wilayah terverifikasi.
- `scripts/verify_portal.mjs` — Pengujian otomatis validitas 39 file GeoJSON (`24.911` fitur), seluruh rute HTTP, otentikasi admin, dan CRUD SQLite.
- `public/gis/` — Seluruh layer GeoJSON terstandarisasi (`kecamatan`, `desa`, `rw`, `rt`, `bangunan/*.geojson`, `jalan_*`, `sungai`, `penggunaan_lahan`, `point_*`, `points_all`).
- `public/` — Antarmuka Beranda (`index.html`), Peta GIS 5 Level (`peta.html`), Profil 18 Desa (`desa.html`), Direktori (`direktori.html`), Berita (`berita.html`), dan Dashboard Admin (`admin.html`).
