import { renderHeader, renderFooter, esc, fmtNum, fmtDec, categorySvg } from './common.js';

renderHeader('home');

let overviewData = null;

async function initHome() {
  try {
    const res = await fetch('/api/overview');
    if (!res.ok) throw new Error('Gagal memuat data portal');
    overviewData = await res.json();

    const r = overviewData.region || {};
    if (r.deskripsi_hero) document.getElementById('hero-desc').textContent = r.deskripsi_hero;
    if (r.pengumuman_aktif) {
      document.getElementById('announcement-bar').style.display = 'block';
      document.getElementById('announcement-text').textContent = r.pengumuman_aktif;
    }
    if (r.alamat_kantor) {
      document.getElementById('region-office-info').textContent =
        `Kantor Kecamatan Bawang beralamat di ${r.alamat_kantor}. Melayani koordinasi pemerintahan 18 desa, administrasi kependudukan, dan keterbukaan informasi geospasial warga.`;
    }
    if (r.jam_layanan) {
      document.getElementById('region-hours').textContent = r.jam_layanan;
    }

    const t = overviewData.totals;
    document.getElementById('kpi-desa').textContent = `${fmtNum(t.desa)} Desa`;
    document.getElementById('kpi-pop').textContent = fmtNum(t.penduduk);
    document.getElementById('kpi-area').textContent = `${fmtDec(t.luas_ha)} Ha`;
    document.getElementById('kpi-bld').textContent = fmtNum(t.bangunan);
    document.getElementById('kpi-pts').textContent = `${fmtNum(t.points)} Titik`;
    document.getElementById('kpi-road').textContent = `${fmtDec(t.road_km)} km ruas jalan`;

    renderVillages();
    renderCategories(overviewData.categories || []);
    renderNews(overviewData.news || []);
    renderFooter(r);
  } catch (err) {
    console.error(err);
    renderFooter(null);
  }
}

function renderVillages() {
  if (!overviewData) return;
  const q = (document.getElementById('desa-search').value || '').toLowerCase().trim();
  const sortBy = document.getElementById('desa-sort').value;

  let list = [...(overviewData.villages || [])];
  if (q) {
    list = list.filter(v =>
      v.nama.toLowerCase().includes(q) ||
      (v.tagline || '').toLowerCase().includes(q) ||
      (v.potensi || '').toLowerCase().includes(q)
    );
  }

  list.sort((a, b) => {
    if (sortBy === 'populasi') return (b.populasi || 0) - (a.populasi || 0);
    if (sortBy === 'luas') return (b.luas_ha || 0) - (a.luas_ha || 0);
    if (sortBy === 'points') return (b.points_count || 0) - (a.points_count || 0);
    if (sortBy === 'bangunan') return (b.bangunan_count || 0) - (a.bangunan_count || 0);
    return a.nama.localeCompare(b.nama, 'id');
  });

  const grid = document.getElementById('villages-grid');
  if (!list.length) {
    grid.innerHTML = `<div class="card" style="grid-column:1/-1;text-align:center;color:var(--text-muted)">Tidak ada desa yang cocok dengan kata kunci "${esc(q)}".</div>`;
    return;
  }

  grid.innerHTML = list.map(v => {
    const rwBadge = v.rw_polygon_tersedia
      ? `<span class="badge badge-gold">GIS RT/RW Lengkap (${v.jumlah_rw} RW/${v.jumlah_rt} RT)</span>`
      : v.jumlah_rw
        ? `<span class="badge badge-emerald">${v.jumlah_rw} RW • ${v.jumlah_rt} RT Terdata</span>`
        : `<span class="badge">Batas Desa &amp; Jalan Terpetakan</span>`;

    return `
      <article class="card village-card">
        <div>
          <div class="village-card-top">
            <div>
              <h3 class="village-name">Desa ${esc(v.nama)}</h3>
              <div class="village-code">${esc(v.kode_kd || '')}</div>
            </div>
            ${rwBadge}
          </div>
          <p style="font-size:13px;color:var(--text-muted);margin:10px 0 12px">${esc(v.tagline)}</p>
          <div class="village-stats-mini">
            <div class="village-stat-row"><span>Penduduk</span><strong>${fmtNum(v.populasi)} jiwa</strong></div>
            <div class="village-stat-row"><span>Luas Wilayah</span><strong>${fmtDec(v.luas_ha)} ha</strong></div>
            <div class="village-stat-row"><span>Bangunan / Jalan</span><strong>${fmtNum(v.bangunan_count)} / ${fmtDec(v.road_km_total, 1)} km</strong></div>
            <div class="village-stat-row"><span>Lokasi Terpetakan</span><strong>${fmtNum(v.points_count)} titik</strong></div>
          </div>
        </div>
        <div class="village-card-actions">
          <a href="/desa/${esc(v.slug)}" class="btn btn-outline btn-sm">Profil Desa</a>
          <a href="/peta?desa=${esc(v.slug)}" class="btn btn-primary btn-sm">Peta GIS</a>
        </div>
      </article>
    `;
  }).join('');
}

function renderCategories(cats) {
  const grid = document.getElementById('categories-grid');
  grid.innerHTML = cats.map(c => `
    <a href="/peta?kategori=${esc(c.key)}" class="card cat-tile">
      <div class="cat-icon-box" style="background:${esc(c.color)}">
        ${categorySvg(c.key, 20)}
      </div>
      <div>
        <div style="font-weight:700;color:var(--primary-800);font-size:14.5px">${esc(c.label)}</div>
        <div style="font-size:12.5px;color:var(--text-muted)">${fmtNum(c.count)} titik lokasi</div>
      </div>
    </a>
  `).join('');
}

function renderNews(items) {
  const grid = document.getElementById('news-grid');
  grid.innerHTML = items.map((n, idx) => `
    <article class="card news-card">
      <div>
        <div class="news-meta">
          <span class="badge ${n.is_pinned ? 'badge-gold' : 'badge-emerald'}">${esc(n.kategori)}</span>
          <span>${esc(n.tanggal_publikasi || '')}</span>
        </div>
        <h3 class="news-title" style="margin-top:10px">${esc(n.judul)}</h3>
        <p class="news-summary" style="margin-top:8px">${esc(n.ringkasan)}</p>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding-top:10px;border-top:1px solid #edf3f1;font-size:12.5px">
        <span style="color:var(--text-light)">Wilayah: <strong>${esc(n.desa_terkait || 'Semua Desa')}</strong></span>
        <button class="btn btn-outline btn-sm read-news-btn" data-idx="${idx}">Baca</button>
      </div>
    </article>
  `).join('');

  grid.querySelectorAll('.read-news-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const n = items[Number(btn.dataset.idx)];
      if (!n) return;
      document.getElementById('modal-news-cat').textContent = n.kategori;
      document.getElementById('modal-news-title').textContent = n.judul;
      document.getElementById('modal-news-meta').textContent =
        `${n.tanggal_publikasi || ''} • Wilayah: ${n.desa_terkait || 'Semua Desa'} • Sumber: ${n.sumber || 'Portal Kecamatan'}`;
      document.getElementById('modal-news-body').textContent = n.konten;
      document.getElementById('news-modal').classList.add('open');
    });
  });
}

document.getElementById('desa-search').addEventListener('input', renderVillages);
document.getElementById('desa-sort').addEventListener('change', renderVillages);
document.getElementById('modal-close-btn').addEventListener('click', () => {
  document.getElementById('news-modal').classList.remove('open');
});
document.getElementById('news-modal').addEventListener('click', e => {
  if (e.target.id === 'news-modal') e.target.classList.remove('open');
});

initHome();
