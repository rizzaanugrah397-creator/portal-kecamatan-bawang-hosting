import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const GIS_DIR = path.join(PUBLIC_DIR, 'gis');
const DB_PATH = path.join(DATA_DIR, 'portal.db');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

// --- Spatial point-in-polygon validator using official 18 village polygons ---
const desaFeatures = JSON.parse(fs.readFileSync(path.join(GIS_DIR, 'desa.geojson'), 'utf8')).features;

function pointInRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInGeometry(pt, geom) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  for (const poly of polys) {
    if (!pointInRing(pt, poly[0])) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) {
      if (pointInRing(pt, poly[h])) { inHole = true; break; }
    }
    if (!inHole) return true;
  }
  return false;
}

function detectDesaByCoord(lon, lat) {
  for (const f of desaFeatures) {
    const b = f.properties.bbox;
    if (b && (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3])) continue;
    if (pointInGeometry([lon, lat], f.geometry)) {
      const cleanName = f.properties.nama_desa || f.properties.kel_desa || String(f.properties.nama || '').replace(/^Desa\s+/i, '').trim();
      return { nama: cleanName, slug: f.properties.slug };
    }
  }
  return null;
}

// --- Password Hashing & Auth Helpers ---
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, origHash] = String(stored).split(':');
  if (!salt || !origHash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const orig = Buffer.from(origHash, 'hex');
  return candidate.length === orig.length && crypto.timingSafeEqual(candidate, orig);
}

// --- SQLite Initialization & Seed ---
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS region_info (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    nama_kecamatan TEXT NOT NULL,
    kabupaten TEXT NOT NULL,
    provinsi TEXT NOT NULL,
    kode_kemendagri TEXT,
    kode_pos TEXT,
    alamat_kantor TEXT,
    jam_layanan TEXT,
    telepon TEXT,
    email TEXT,
    deskripsi_hero TEXT,
    pengumuman_aktif TEXT,
    sumber_data TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS categories (
    key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    color TEXT NOT NULL,
    icon TEXT NOT NULL,
    group_name TEXT NOT NULL,
    sort_order INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS villages (
    slug TEXT PRIMARY KEY,
    nama TEXT NOT NULL,
    kode_kd TEXT,
    populasi INTEGER DEFAULT 0,
    luas_ha REAL DEFAULT 0,
    centroid_lon REAL,
    centroid_lat REAL,
    bbox_json TEXT,
    bangunan_count INTEGER DEFAULT 0,
    road_km_total REAL DEFAULT 0,
    road_km_json TEXT,
    unverified_schools_json TEXT,
    tagline TEXT,
    deskripsi TEXT,
    potensi TEXT,
    alamat_kantor TEXT,
    dusun_info TEXT,
    jumlah_dusun INTEGER,
    jumlah_rw INTEGER,
    jumlah_rt INTEGER,
    rw_polygon_tersedia INTEGER DEFAULT 0,
    rw_detail_json TEXT,
    sumber_profil TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS points (
    id TEXT PRIMARY KEY,
    nama TEXT NOT NULL,
    kategori TEXT NOT NULL,
    jenis TEXT,
    alamat TEXT,
    desa TEXT NOT NULL,
    desa_slug TEXT NOT NULL,
    lat REAL NOT NULL,
    lon REAL NOT NULL,
    sumber TEXT,
    status_verifikasi TEXT DEFAULT 'terverifikasi',
    telepon TEXT,
    website TEXT,
    npsn TEXT,
    status_sekolah TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS news (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    judul TEXT NOT NULL,
    slug TEXT,
    kategori TEXT NOT NULL,
    ringkasan TEXT,
    konten TEXT NOT NULL,
    desa_terkait TEXT DEFAULT 'Semua Desa',
    sumber TEXT DEFAULT 'Admin Portal',
    tanggal_publikasi TEXT,
    is_pinned INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS admin_users (
    username TEXT PRIMARY KEY,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT DEFAULT 'admin'
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
`);

function seedDatabaseIfEmpty() {
  const seed = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'seed_data.json'), 'utf8'));
  const pointsGeo = JSON.parse(fs.readFileSync(path.join(GIS_DIR, 'points_all.geojson'), 'utf8'));

  const userCount = db.prepare('SELECT COUNT(*) AS c FROM admin_users').get().c;
  if (userCount === 0) {
    db.prepare('INSERT INTO admin_users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)')
      .run('admin', hashPassword('Bawang@2026'), 'Administrator Kecamatan Bawang', 'admin');
  }

  const regCount = db.prepare('SELECT COUNT(*) AS c FROM region_info').get().c;
  if (regCount === 0) {
    const r = seed.regionInfo;
    db.prepare(`INSERT INTO region_info
      (id, nama_kecamatan, kabupaten, provinsi, kode_kemendagri, kode_pos, alamat_kantor, jam_layanan, telepon, email, deskripsi_hero, pengumuman_aktif, sumber_data)
      VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(r.nama_kecamatan, r.kabupaten, r.provinsi, r.kode_kemendagri, r.kode_pos, r.alamat_kantor, r.jam_layanan, r.telepon, r.email, r.deskripsi_hero, r.pengumuman_aktif, r.sumber_data);
  }

  const catCount = db.prepare('SELECT COUNT(*) AS c FROM categories').get().c;
  if (catCount === 0) {
    const insCat = db.prepare('INSERT INTO categories (key, label, color, icon, group_name, sort_order) VALUES (?, ?, ?, ?, ?, ?)');
    seed.categories.forEach((c, idx) => insCat.run(c.key, c.label, c.color, c.icon, c.group_name, idx + 1));
  }

  const vilCount = db.prepare('SELECT COUNT(*) AS c FROM villages').get().c;
  if (vilCount === 0) {
    const insVil = db.prepare(`INSERT INTO villages
      (slug, nama, kode_kd, populasi, luas_ha, centroid_lon, centroid_lat, bbox_json, bangunan_count, road_km_total, road_km_json, unverified_schools_json, tagline, deskripsi, potensi, alamat_kantor, dusun_info, jumlah_dusun, jumlah_rw, jumlah_rt, rw_polygon_tersedia, rw_detail_json, sumber_profil)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const v of seed.villages) {
      insVil.run(
        v.slug, v.nama, v.kode_kd, v.populasi, v.luas_ha, v.centroid_lon, v.centroid_lat,
        JSON.stringify(v.bbox), v.bangunan_count, v.road_km_total, JSON.stringify(v.road_km_json),
        JSON.stringify(v.unverified_schools), v.tagline, v.deskripsi, v.potensi, v.alamat_kantor,
        v.dusun_info, v.jumlah_dusun, v.jumlah_rw, v.jumlah_rt, v.rw_polygon_tersedia ? 1 : 0,
        v.rw_detail ? JSON.stringify(v.rw_detail) : null, v.sumber_profil
      );
    }
  }

  const ptCount = db.prepare('SELECT COUNT(*) AS c FROM points').get().c;
  if (ptCount === 0) {
    const insPt = db.prepare(`INSERT INTO points
      (id, nama, kategori, jenis, alamat, desa, desa_slug, lat, lon, sumber, status_verifikasi, telepon, website, npsn, status_sekolah)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const f of pointsGeo.features) {
      const p = f.properties;
      const [lon, lat] = f.geometry.coordinates;
      insPt.run(
        p.id, p.nama, p.kategori, p.jenis || null, p.alamat || null,
        p.desa, p.desa_slug, lat, lon, p.sumber || 'GIS Repo',
        p.status_verifikasi || 'terverifikasi', p.telepon || null,
        p.website || null, p.npsn || null, p.status_sekolah || null
      );
    }
  }

  const newsCount = db.prepare('SELECT COUNT(*) AS c FROM news').get().c;
  if (newsCount === 0) {
    const insNews = db.prepare(`INSERT INTO news
      (judul, slug, kategori, ringkasan, konten, desa_terkait, sumber, tanggal_publikasi, is_pinned)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const n of seed.news) {
      const slug = n.judul.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      insNews.run(n.judul, slug, n.kategori, n.ringkasan, n.konten, n.desa_terkait, n.sumber, n.tanggal_publikasi, n.is_pinned ? 1 : 0);
    }
  }
}

seedDatabaseIfEmpty();

// --- HTTP Utilities ---
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon'
};

function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie || '';
  for (const pair of header.split(';')) {
    const idx = pair.indexOf('=');
    if (idx > 0) {
      out[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return out;
}

function getAuthSession(req) {
  const cookies = parseCookies(req);
  const token = cookies.bawang_session || req.headers['x-admin-token'];
  if (!token) return null;
  const row = db.prepare('SELECT s.token, s.username, s.expires_at, u.display_name, u.role FROM sessions s JOIN admin_users u ON u.username = s.username WHERE s.token = ?').get(token);
  if (!row || row.expires_at < Date.now()) {
    if (row) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return row;
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function slugify(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function hydrateVillageRow(v, livePointCounts = {}) {
  return {
    slug: v.slug,
    nama: v.nama,
    kode_kd: v.kode_kd,
    populasi: v.populasi,
    luas_ha: v.luas_ha,
    centroid: [v.centroid_lon, v.centroid_lat],
    bbox: JSON.parse(v.bbox_json || '[]'),
    bangunan_count: v.bangunan_count,
    points_count: livePointCounts[v.slug] ?? 0,
    road_km_total: v.road_km_total,
    road_km: JSON.parse(v.road_km_json || '{}'),
    unverified_schools: JSON.parse(v.unverified_schools_json || '[]'),
    tagline: v.tagline,
    deskripsi: v.deskripsi,
    potensi: v.potensi,
    alamat_kantor: v.alamat_kantor,
    dusun_info: v.dusun_info,
    jumlah_dusun: v.jumlah_dusun,
    jumlah_rw: v.jumlah_rw,
    jumlah_rt: v.jumlah_rt,
    rw_polygon_tersedia: Boolean(v.rw_polygon_tersedia),
    rw_detail: v.rw_detail_json ? JSON.parse(v.rw_detail_json) : null,
    sumber_profil: v.sumber_profil,
    updated_at: v.updated_at
  };
}

function getLivePointCountsByDesa() {
  const rows = db.prepare('SELECT desa_slug, COUNT(*) AS cnt FROM points GROUP BY desa_slug').all();
  const map = {};
  for (const r of rows) map[r.desa_slug] = r.cnt;
  return map;
}

// --- API Router ---
async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method;

  try {
    // Auth endpoints
    if (pathname === '/api/auth/me' && method === 'GET') {
      const sess = getAuthSession(req);
      if (!sess) return sendJson(res, 200, { authenticated: false });
      return sendJson(res, 200, { authenticated: true, user: { username: sess.username, display_name: sess.display_name, role: sess.role } });
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const body = await readBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const user = db.prepare('SELECT * FROM admin_users WHERE username = ?').get(username);
      if (!user || !verifyPassword(password, user.password_hash)) {
        return sendJson(res, 401, { error: 'Nama pengguna atau kata sandi tidak sesuai.' });
      }
      const token = crypto.randomBytes(32).toString('hex');
      const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
      db.prepare('INSERT INTO sessions (token, username, expires_at) VALUES (?, ?, ?)').run(token, user.username, expiresAt);
      return sendJson(res, 200, {
        authenticated: true,
        token,
        user: { username: user.username, display_name: user.display_name, role: user.role }
      }, {
        'Set-Cookie': `bawang_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`
      });
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const cookies = parseCookies(req);
      if (cookies.bawang_session) {
        db.prepare('DELETE FROM sessions WHERE token = ?').run(cookies.bawang_session);
      }
      return sendJson(res, 200, { ok: true }, {
        'Set-Cookie': 'bawang_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'
      });
    }

    // Require admin for mutations below
    const isMutation = method !== 'GET' && method !== 'HEAD';
    const session = isMutation ? getAuthSession(req) : null;
    if (isMutation && !session) {
      return sendJson(res, 401, { error: 'Sesi admin diperlukan. Silakan login terlebih dahulu.' });
    }

    if (pathname === '/api/auth/password' && method === 'POST') {
      const body = await readBody(req);
      const newPass = String(body.new_password || '');
      if (newPass.length < 6) return sendJson(res, 400, { error: 'Kata sandi baru minimal 6 karakter.' });
      db.prepare('UPDATE admin_users SET password_hash = ? WHERE username = ?').run(hashPassword(newPass), session.username);
      return sendJson(res, 200, { ok: true, message: 'Kata sandi diperbarui.' });
    }

    // Overview
    if (pathname === '/api/overview' && method === 'GET') {
      const region = db.prepare('SELECT * FROM region_info WHERE id = 1').get();
      const villages = db.prepare('SELECT * FROM villages ORDER BY nama ASC').all();
      const categories = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, label ASC').all();
      const ptCounts = getLivePointCountsByDesa();
      const catCounts = db.prepare('SELECT kategori, COUNT(*) AS cnt FROM points GROUP BY kategori').all();
      const totalPoints = catCounts.reduce((s, x) => s + x.cnt, 0);
      const pinnedNews = db.prepare('SELECT * FROM news ORDER BY is_pinned DESC, tanggal_publikasi DESC, id DESC LIMIT 6').all();
      return sendJson(res, 200, {
        region,
        totals: {
          desa: villages.length,
          penduduk: villages.reduce((s, v) => s + (v.populasi || 0), 0),
          luas_ha: +villages.reduce((s, v) => s + (v.luas_ha || 0), 0).toFixed(2),
          bangunan: villages.reduce((s, v) => s + (v.bangunan_count || 0), 0),
          points: totalPoints,
          road_km: +villages.reduce((s, v) => s + (v.road_km_total || 0), 0).toFixed(2),
          berita: db.prepare('SELECT COUNT(*) AS c FROM news').get().c
        },
        categories: categories.map(c => ({
          ...c,
          count: (catCounts.find(x => x.kategori === c.key)?.cnt) || 0
        })),
        villages: villages.map(v => hydrateVillageRow(v, ptCounts)),
        news: pinnedNews
      });
    }

    // Region Info
    if (pathname === '/api/region' && method === 'GET') {
      return sendJson(res, 200, db.prepare('SELECT * FROM region_info WHERE id = 1').get());
    }
    if (pathname === '/api/region' && method === 'PUT') {
      const b = await readBody(req);
      db.prepare(`UPDATE region_info SET
        nama_kecamatan = COALESCE(?, nama_kecamatan),
        alamat_kantor = COALESCE(?, alamat_kantor),
        jam_layanan = COALESCE(?, jam_layanan),
        telepon = COALESCE(?, telepon),
        email = COALESCE(?, email),
        deskripsi_hero = COALESCE(?, deskripsi_hero),
        pengumuman_aktif = COALESCE(?, pengumuman_aktif),
        updated_at = CURRENT_TIMESTAMP
        WHERE id = 1`)
        .run(b.nama_kecamatan ?? null, b.alamat_kantor ?? null, b.jam_layanan ?? null, b.telepon ?? null, b.email ?? null, b.deskripsi_hero ?? null, b.pengumuman_aktif ?? null);
      return sendJson(res, 200, db.prepare('SELECT * FROM region_info WHERE id = 1').get());
    }

    // Categories
    if (pathname === '/api/categories' && method === 'GET') {
      const cats = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, label ASC').all();
      const catCounts = db.prepare('SELECT kategori, COUNT(*) AS cnt FROM points GROUP BY kategori').all();
      return sendJson(res, 200, cats.map(c => ({ ...c, count: (catCounts.find(x => x.kategori === c.key)?.cnt) || 0 })));
    }
    if (pathname === '/api/categories' && method === 'POST') {
      const b = await readBody(req);
      const key = slugify(b.key || b.label).replace(/-/g, '_');
      if (!key || !b.label) return sendJson(res, 400, { error: 'Key dan label kategori wajib diisi.' });
      const exists = db.prepare('SELECT key FROM categories WHERE key = ?').get(key);
      if (exists) return sendJson(res, 409, { error: 'Kategori sudah ada.' });
      const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM categories').get().m;
      db.prepare('INSERT INTO categories (key, label, color, icon, group_name, sort_order) VALUES (?, ?, ?, ?, ?, ?)')
        .run(key, b.label.trim(), b.color || '#0F766E', b.icon || 'pin', b.group_name || 'Fasilitas Pelayanan', maxOrder + 1);
      return sendJson(res, 201, db.prepare('SELECT * FROM categories WHERE key = ?').get(key));
    }
    const catMatch = pathname.match(/^\/api\/categories\/([a-z0-9_]+)$/);
    if (catMatch) {
      const catKey = catMatch[1];
      if (method === 'PUT') {
        const b = await readBody(req);
        const info = db.prepare('UPDATE categories SET label = COALESCE(?, label), color = COALESCE(?, color), icon = COALESCE(?, icon), group_name = COALESCE(?, group_name) WHERE key = ?')
          .run(b.label ?? null, b.color ?? null, b.icon ?? null, b.group_name ?? null, catKey);
        if (info.changes === 0) return sendJson(res, 404, { error: 'Kategori tidak ditemukan.' });
        return sendJson(res, 200, db.prepare('SELECT * FROM categories WHERE key = ?').get(catKey));
      }
      if (method === 'DELETE') {
        const used = db.prepare('SELECT COUNT(*) AS c FROM points WHERE kategori = ?').get(catKey).c;
        if (used > 0) return sendJson(res, 400, { error: `Kategori masih dipakai oleh ${used} titik lokasi.` });
        const info = db.prepare('DELETE FROM categories WHERE key = ?').run(catKey);
        if (info.changes === 0) return sendJson(res, 404, { error: 'Kategori tidak ditemukan.' });
        return sendJson(res, 200, { ok: true });
      }
    }

    // Villages
    if (pathname === '/api/villages' && method === 'GET') {
      const rows = db.prepare('SELECT * FROM villages ORDER BY nama ASC').all();
      const ptCounts = getLivePointCountsByDesa();
      return sendJson(res, 200, rows.map(v => hydrateVillageRow(v, ptCounts)));
    }
    const vilMatch = pathname.match(/^\/api\/villages\/([a-z0-9-]+)$/);
    if (vilMatch) {
      const slug = vilMatch[1];
      if (method === 'GET') {
        const row = db.prepare('SELECT * FROM villages WHERE slug = ?').get(slug);
        if (!row) return sendJson(res, 404, { error: 'Desa tidak ditemukan.' });
        const ptCounts = getLivePointCountsByDesa();
        const points = db.prepare('SELECT * FROM points WHERE desa_slug = ? ORDER BY kategori ASC, nama ASC').all(slug);
        const villageNews = db.prepare("SELECT * FROM news WHERE desa_terkait = ? OR desa_terkait = 'Semua Desa' ORDER BY tanggal_publikasi DESC, id DESC LIMIT 6").all(row.nama);
        return sendJson(res, 200, {
          ...hydrateVillageRow(row, ptCounts),
          points,
          news: villageNews
        });
      }
      if (method === 'PUT') {
        const b = await readBody(req);
        const existing = db.prepare('SELECT * FROM villages WHERE slug = ?').get(slug);
        if (!existing) return sendJson(res, 404, { error: 'Desa tidak ditemukan.' });
        db.prepare(`UPDATE villages SET
          populasi = COALESCE(?, populasi),
          tagline = COALESCE(?, tagline),
          deskripsi = COALESCE(?, deskripsi),
          potensi = COALESCE(?, potensi),
          alamat_kantor = COALESCE(?, alamat_kantor),
          dusun_info = COALESCE(?, dusun_info),
          jumlah_dusun = ?,
          jumlah_rw = ?,
          jumlah_rt = ?,
          updated_at = CURRENT_TIMESTAMP
          WHERE slug = ?`)
          .run(
            b.populasi !== undefined && b.populasi !== '' ? Number(b.populasi) : null,
            b.tagline ?? null,
            b.deskripsi ?? null,
            b.potensi ?? null,
            b.alamat_kantor ?? null,
            b.dusun_info ?? null,
            b.jumlah_dusun !== undefined && b.jumlah_dusun !== '' && b.jumlah_dusun !== null ? Number(b.jumlah_dusun) : existing.jumlah_dusun,
            b.jumlah_rw !== undefined && b.jumlah_rw !== '' && b.jumlah_rw !== null ? Number(b.jumlah_rw) : existing.jumlah_rw,
            b.jumlah_rt !== undefined && b.jumlah_rt !== '' && b.jumlah_rt !== null ? Number(b.jumlah_rt) : existing.jumlah_rt,
            slug
          );
        const updated = db.prepare('SELECT * FROM villages WHERE slug = ?').get(slug);
        return sendJson(res, 200, hydrateVillageRow(updated, getLivePointCountsByDesa()));
      }
    }

    // GIS Points (Live SQLite GeoJSON!)
    if (pathname === '/api/gis/points' && method === 'GET') {
      const desaParam = urlObj.searchParams.get('desa');
      const catParam = urlObj.searchParams.get('kategori');
      const qParam = urlObj.searchParams.get('q');
      let sql = 'SELECT p.*, c.label AS kategori_label, c.color AS kategori_color, c.icon AS kategori_icon FROM points p LEFT JOIN categories c ON c.key = p.kategori WHERE 1=1';
      const args = [];
      if (desaParam && desaParam !== 'all') {
        sql += ' AND (p.desa_slug = ? OR LOWER(p.desa) = LOWER(?))';
        args.push(desaParam, desaParam);
      }
      if (catParam && catParam !== 'all') {
        sql += ' AND p.kategori = ?';
        args.push(catParam);
      }
      if (qParam) {
        sql += ' AND (LOWER(p.nama) LIKE ? OR LOWER(COALESCE(p.jenis, \'\')) LIKE ? OR LOWER(COALESCE(p.alamat, \'\')) LIKE ? OR LOWER(p.desa) LIKE ?)';
        const like = `%${qParam.toLowerCase()}%`;
        args.push(like, like, like, like);
      }
      sql += ' ORDER BY p.desa ASC, p.kategori ASC, p.nama ASC';
      const rows = db.prepare(sql).all(...args);
      return sendJson(res, 200, {
        type: 'FeatureCollection',
        features: rows.map(r => ({
          type: 'Feature',
          properties: {
            id: r.id,
            nama: r.nama,
            kategori: r.kategori,
            kategori_label: r.kategori_label || r.kategori,
            kategori_color: r.kategori_color || '#0F766E',
            kategori_icon: r.kategori_icon || 'pin',
            jenis: r.jenis,
            alamat: r.alamat,
            desa: r.desa,
            desa_slug: r.desa_slug,
            sumber: r.sumber,
            status_verifikasi: r.status_verifikasi,
            telepon: r.telepon,
            website: r.website,
            npsn: r.npsn,
            status_sekolah: r.status_sekolah
          },
          geometry: { type: 'Point', coordinates: [r.lon, r.lat] }
        }))
      });
    }

    if (pathname === '/api/points' && method === 'POST') {
      const b = await readBody(req);
      const nama = String(b.nama || '').trim();
      const kategori = String(b.kategori || '').trim();
      const lat = Number(b.lat);
      const lon = Number(b.lon);
      if (!nama || !kategori || !Number.isFinite(lat) || !Number.isFinite(lon)) {
        return sendJson(res, 400, { error: 'Nama lokasi, kategori, latitude, dan longitude valid wajib diisi.' });
      }
      const detected = detectDesaByCoord(lon, lat);
      if (!detected) {
        return sendJson(res, 400, { error: 'Koordinat berada di luar batas poligon 18 desa Kecamatan Bawang.' });
      }
      const id = `adm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      db.prepare(`INSERT INTO points
        (id, nama, kategori, jenis, alamat, desa, desa_slug, lat, lon, sumber, status_verifikasi, telepon, website)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          id, nama, kategori, (b.jenis || kategori).trim(),
          (b.alamat || `Desa ${detected.nama}, Kec. Bawang, Banjarnegara`).trim(),
          detected.nama, detected.slug, +lat.toFixed(6), +lon.toFixed(6),
          (b.sumber || 'Input Admin Portal Kecamatan Bawang').trim(),
          b.status_verifikasi || 'terverifikasi',
          b.telepon || null, b.website || null
        );
      return sendJson(res, 201, db.prepare('SELECT * FROM points WHERE id = ?').get(id));
    }

    const ptMatch = pathname.match(/^\/api\/points\/([A-Za-z0-9_-]+)$/);
    if (ptMatch) {
      const ptId = ptMatch[1];
      if (method === 'PUT') {
        const existing = db.prepare('SELECT * FROM points WHERE id = ?').get(ptId);
        if (!existing) return sendJson(res, 404, { error: 'Titik lokasi tidak ditemukan.' });
        const b = await readBody(req);
        const lat = b.lat !== undefined ? Number(b.lat) : existing.lat;
        const lon = b.lon !== undefined ? Number(b.lon) : existing.lon;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
          return sendJson(res, 400, { error: 'Koordinat latitude/longitude tidak valid.' });
        }
        const detected = detectDesaByCoord(lon, lat);
        if (!detected) {
          return sendJson(res, 400, { error: 'Koordinat berada di luar batas Kecamatan Bawang.' });
        }
        db.prepare(`UPDATE points SET
          nama = ?, kategori = ?, jenis = ?, alamat = ?, desa = ?, desa_slug = ?, lat = ?, lon = ?,
          sumber = ?, status_verifikasi = ?, telepon = ?, website = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`)
          .run(
            (b.nama ?? existing.nama).trim(),
            (b.kategori ?? existing.kategori).trim(),
            (b.jenis ?? existing.jenis ?? '').trim(),
            (b.alamat ?? existing.alamat ?? '').trim(),
            detected.nama, detected.slug, +lat.toFixed(6), +lon.toFixed(6),
            (b.sumber ?? existing.sumber ?? '').trim(),
            b.status_verifikasi ?? existing.status_verifikasi,
            b.telepon ?? existing.telepon,
            b.website ?? existing.website,
            ptId
          );
        return sendJson(res, 200, db.prepare('SELECT * FROM points WHERE id = ?').get(ptId));
      }
      if (method === 'DELETE') {
        const info = db.prepare('DELETE FROM points WHERE id = ?').run(ptId);
        if (info.changes === 0) return sendJson(res, 404, { error: 'Titik lokasi tidak ditemukan.' });
        return sendJson(res, 200, { ok: true });
      }
    }

    // News & Announcements
    if (pathname === '/api/news' && method === 'GET') {
      const desa = urlObj.searchParams.get('desa');
      const kat = urlObj.searchParams.get('kategori');
      let sql = 'SELECT * FROM news WHERE 1=1';
      const args = [];
      if (desa && desa !== 'all') {
        sql += " AND (desa_terkait = ? OR desa_terkait = 'Semua Desa')";
        args.push(desa);
      }
      if (kat && kat !== 'all') {
        sql += ' AND kategori = ?';
        args.push(kat);
      }
      sql += ' ORDER BY is_pinned DESC, tanggal_publikasi DESC, id DESC';
      return sendJson(res, 200, db.prepare(sql).all(...args));
    }
    if (pathname === '/api/news' && method === 'POST') {
      const b = await readBody(req);
      const judul = String(b.judul || '').trim();
      const konten = String(b.konten || '').trim();
      if (!judul || !konten) return sendJson(res, 400, { error: 'Judul dan isi berita wajib diisi.' });
      const tgl = b.tanggal_publikasi || new Date().toISOString().slice(0, 10);
      const info = db.prepare(`INSERT INTO news (judul, slug, kategori, ringkasan, konten, desa_terkait, sumber, tanggal_publikasi, is_pinned)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          judul, slugify(judul), b.kategori || 'Pengumuman Wilayah',
          (b.ringkasan || konten.slice(0, 180)).trim(), konten,
          b.desa_terkait || 'Semua Desa', b.sumber || 'Admin Portal Kecamatan Bawang',
          tgl, b.is_pinned ? 1 : 0
        );
      return sendJson(res, 201, db.prepare('SELECT * FROM news WHERE id = ?').get(info.lastInsertRowid));
    }
    const newsMatch = pathname.match(/^\/api\/news\/(\d+)$/);
    if (newsMatch) {
      const id = Number(newsMatch[1]);
      if (method === 'PUT') {
        const existing = db.prepare('SELECT * FROM news WHERE id = ?').get(id);
        if (!existing) return sendJson(res, 404, { error: 'Berita tidak ditemukan.' });
        const b = await readBody(req);
        db.prepare(`UPDATE news SET
          judul = ?, slug = ?, kategori = ?, ringkasan = ?, konten = ?, desa_terkait = ?, sumber = ?, tanggal_publikasi = ?, is_pinned = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`)
          .run(
            (b.judul ?? existing.judul).trim(),
            slugify(b.judul ?? existing.judul),
            b.kategori ?? existing.kategori,
            (b.ringkasan ?? existing.ringkasan ?? '').trim(),
            (b.konten ?? existing.konten).trim(),
            b.desa_terkait ?? existing.desa_terkait,
            b.sumber ?? existing.sumber,
            b.tanggal_publikasi ?? existing.tanggal_publikasi,
            b.is_pinned !== undefined ? (b.is_pinned ? 1 : 0) : existing.is_pinned,
            id
          );
        return sendJson(res, 200, db.prepare('SELECT * FROM news WHERE id = ?').get(id));
      }
      if (method === 'DELETE') {
        const info = db.prepare('DELETE FROM news WHERE id = ?').run(id);
        if (info.changes === 0) return sendJson(res, 404, { error: 'Berita tidak ditemukan.' });
        return sendJson(res, 200, { ok: true });
      }
    }

    return sendJson(res, 404, { error: 'Endpoint API tidak ditemukan.' });
  } catch (err) {
    console.error('API Error:', err);
    return sendJson(res, 500, { error: err.message || 'Kesalahan server internal.' });
  }
}

// --- Static & Clean Route File Server ---
function resolvePublicFile(pathname) {
  const clean = decodeURIComponent(pathname).split('?')[0];
  if (clean === '/' || clean === '/index.html') return path.join(PUBLIC_DIR, 'index.html');
  if (clean === '/peta' || clean === '/peta.html') return path.join(PUBLIC_DIR, 'peta.html');
  if (clean === '/desa' || clean === '/desa.html' || /^\/desa\/[a-z0-9-]+\/?$/i.test(clean)) return path.join(PUBLIC_DIR, 'desa.html');
  if (clean === '/direktori' || clean === '/direktori.html') return path.join(PUBLIC_DIR, 'direktori.html');
  if (clean === '/berita' || clean === '/berita.html') return path.join(PUBLIC_DIR, 'berita.html');
  if (clean === '/admin' || clean === '/admin.html') return path.join(PUBLIC_DIR, 'admin.html');

  const safeRel = path.normalize(clean).replace(/^(\.\.[/\\])+/, '');
  const candidate = path.join(PUBLIC_DIR, safeRel);
  if (candidate.startsWith(PUBLIC_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (urlObj.pathname.startsWith('/api/')) {
    return handleApi(req, res, urlObj);
  }

  const filePath = resolvePublicFile(urlObj.pathname);
  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h1>404 — Halaman tidak ditemukan</h1><p><a href="/">Kembali ke Beranda Portal Kecamatan Bawang</a></p>');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = filePath.includes(`${path.sep}vendor${path.sep}`) ? 'public, max-age=86400' : 'no-cache';
  res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': cacheControl });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, HOST, () => {
  console.log(`Portal GIS Kecamatan Bawang berjalan di http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}`);
});
