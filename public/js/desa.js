import { renderHeader, renderFooter, esc, fmtNum, fmtDec } from './common.js';

renderHeader('desa');

function getRequestedSlug() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('slug')) return params.get('slug').toLowerCase();
  const m = window.location.pathname.match(/^\/desa\/([a-z0-9-]+)/i);
  return m ? m[1].toLowerCase() : 'bawang';
}

const slug = getRequestedSlug();
let desaData = null;

async function initDesaPage() {
  try {
    const [ov, detail, desaGj, rwGj, jProv, jKab, jDesa] = await Promise.all([
      fetch('/api/overview').then(r => r.json()),
      fetch(`/api/villages/${slug}`).then(r => {
        if (!r.ok) throw new Error('Desa tidak ditemukan');
        return r.json();
      }),
      fetch('/gis/desa.geojson').then(r => r.json()),
      fetch('/gis/rw.geojson').then(r => r.json()),
      fetch('/gis/jalan_provinsi.geojson').then(r => r.json()),
      fetch('/gis/jalan_kabupaten.geojson').then(r => r.json()),
      fetch('/gis/jalan_desa.geojson').then(r => r.json())
    ]);

    desaData = detail;
    document.title = `Desa ${detail.nama} • Portal Kecamatan Bawang`;
    document.getElementById('bc-desa').textContent = `Desa ${detail.nama}`;
    document.getElementById('desa-title').textContent = `Desa ${detail.nama}`;
    document.getElementById('desa-tagline').textContent = detail.tagline;
    document.getElementById('btn-map-desa').href = `/peta?desa=${detail.slug}`;
    document.getElementById('btn-map-detail-5').href = `/peta?desa=${detail.slug}&level=5`;

    // Dropdown switcher across 18 villages
    const sel = document.getElementById('switch-desa-select');
    sel.innerHTML = (ov.villages || []).map(v =>
      `<option value="${esc(v.slug)}" ${v.slug === slug ? 'selected' : ''}>Desa ${esc(v.nama)}</option>`
    ).join('');
    sel.addEventListener('change', () => {
      window.location.href = `/desa/${sel.value}`;
    });

    // KPIs
    document.getElementById('d-kode').textContent = detail.kode_kd || '-';
    document.getElementById('d-pop').textContent = fmtNum(detail.populasi);
    document.getElementById('d-area').textContent = `${fmtDec(detail.luas_ha)} Ha`;
    document.getElementById('d-bld').textContent = fmtNum(detail.bangunan_count);
    document.getElementById('d-pts').textContent = `${fmtNum(detail.points_count)} Titik`;
    document.getElementById('d-road').textContent = `${fmtDec(detail.road_km_total)} km jaringan jalan`;

    // Profile prose
    document.getElementById('d-prof-heading').textContent = `Profil Desa ${detail.nama}`;
    document.getElementById('d-desc').textContent = detail.deskripsi;
    document.getElementById('d-potensi').textContent = detail.potensi || 'Data potensi masih dalam pemutakhiran.';
    document.getElementById('d-dusun').textContent = detail.dusun_info || 'Data pembagian Dusun/RW/RT belum tersedia.';
    document.getElementById('d-source').textContent = detail.sumber_profil;

    // Road breakdown
    const rk = detail.road_km || {};
    document.getElementById('d-road-breakdown').innerHTML = [
      ['Jalan Provinsi', rk.provinsi || 0, '#b91c1c'],
      ['Jalan Kabupaten', rk.kabupaten || 0, '#d97706'],
      ['Jalan Desa', rk.desa || 0, '#0f766e'],
      ['Jalan Lingkungan / Permukiman', rk.lingkungan || 0, '#475569'],
      ['Total Panjang Jalan Terpetakan', rk.total || 0, '#064D4B']
    ].map(([lbl, val, col]) => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;background:var(--bg-page);border-radius:9px;border-left:3px solid ${col}">
        <span style="font-size:13.5px">${lbl}</span>
        <strong style="color:var(--primary-800)">${fmtDec(val)} km</strong>
      </div>
    `).join('');

    // RW / RT Breakdown
    const rwWrap = document.getElementById('d-rw-breakdown');
    if (detail.rw_detail && detail.rw_detail.length) {
      rwWrap.innerHTML = `
        <div style="margin-bottom:10px;font-size:13px;color:var(--text-muted)">
          Poligon batas RW &amp; RT tersedia lengkap: <strong>${detail.jumlah_rw} RW</strong> dan <strong>${detail.jumlah_rt} RT</strong>.
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px">
          ${detail.rw_detail.map(item => `
            <div style="padding:9px 11px;background:var(--bg-page);border:1px solid var(--border);border-radius:9px;font-size:12.5px">
              <strong style="color:var(--primary-800)">${esc(item.rw)}</strong>
              <div style="color:var(--text-muted)">${item.jumlah_rt} RT (${esc(item.rts.join(', '))})</div>
            </div>
          `).join('')}
        </div>
      `;
    } else if (detail.jumlah_rw) {
      rwWrap.innerHTML = `
        <div style="padding:14px;background:var(--emerald-100);border-radius:10px;color:#065f46;font-size:13.5px">
          <strong>Terverifikasi Secara Administratif:</strong><br/>
          ${detail.jumlah_dusun ? `Jumlah Dusun: <strong>${detail.jumlah_dusun}</strong><br/>` : ''}
          Jumlah RW: <strong>${detail.jumlah_rw}</strong> &bull; Jumlah RT: <strong>${detail.jumlah_rt}</strong><br/>
          <span style="font-size:12px">Catatan: Poligon spasial per-RW/RT saat ini baru tersedia di repositori GIS untuk Desa Gemuruh.</span>
        </div>
      `;
    } else {
      rwWrap.innerHTML = `
        <div style="padding:14px;background:var(--bg-page);border:1px dashed var(--border-strong);border-radius:10px;color:var(--text-muted);font-size:13.5px">
          Data batas poligon RW dan RT untuk Desa ${esc(detail.nama)} <strong>belum tersedia</strong> pada repositori GIS asli maupun sumber terbuka terverifikasi. Gunakan tombol Admin untuk memperbarui struktur dusun/RW/RT jika dokumen resmi desa sudah tersedia.
        </div>
      `;
    }

    // POI table
    renderPoiTable(detail.points || []);
    document.getElementById('d-poi-filter').addEventListener('input', e => {
      const q = e.target.value.toLowerCase().trim();
      const filtered = (detail.points || []).filter(p =>
        `${p.nama} ${p.kategori} ${p.jenis || ''} ${p.alamat || ''}`.toLowerCase().includes(q)
      );
      renderPoiTable(filtered);
    });

    // Unverified Schools
    if (detail.unverified_schools && detail.unverified_schools.length) {
      document.getElementById('unv-schools-card').style.display = 'block';
      document.getElementById('d-unv-list').innerHTML = detail.unverified_schools.map(s => `
        <div style="padding:10px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:9px;font-size:13px">
          <strong>${esc(s.nama)}</strong> (NPSN: ${esc(s.npsn)} • ${esc(s.jenjang)} ${esc(s.status)})
          <div style="color:var(--text-muted);font-size:12px;margin-top:2px">${esc(s.alamat)} — <em>${esc(s.catatan)}</em></div>
        </div>
      `).join('');
    }

    // Mini Boundary Map
    const miniMap = L.map('desa-mini-map', { scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(miniMap);
    const ftDesa = desaGj.features.find(f => f.properties.slug === slug);
    if (ftDesa) {
      const boundary = L.geoJSON(ftDesa, {
        style: { color: '#064D4B', weight: 3, fillColor: '#10b981', fillOpacity: 0.16 }
      });
      // Set initial map view/bounds BEFORE adding overlays & circleMarkers
      miniMap.fitBounds(boundary.getBounds(), { padding: [20, 20] });
      boundary.addTo(miniMap);

      if (slug === 'gemuruh') {
        L.geoJSON(rwGj, { style: { color: '#0e7490', weight: 1.5, dashArray: '4,3', fillOpacity: 0.05 } }).addTo(miniMap);
      }
      const filterRoads = (gj, col, w) => {
        const feats = gj.features.filter(f => f.properties.desa_slug === slug || f.properties.desa === detail.nama);
        if (!feats.length) return;
        L.geoJSON({ type: 'FeatureCollection', features: feats }, { style: { color: col, weight: w } }).addTo(miniMap);
      };
      filterRoads(jProv, '#b91c1c', 3.5);
      filterRoads(jKab, '#d97706', 2.5);
      filterRoads(jDesa, '#0f766e', 1.8);

      (detail.points || []).forEach(p => {
        L.circleMarker([p.lat, p.lon], {
          radius: 5.5, color: '#fff', weight: 1.5, fillColor: '#064D4B', fillOpacity: 0.9
        }).bindPopup(`<strong>${esc(p.nama)}</strong><br/>${esc(p.kategori)} • ${esc(p.jenis || '')}`).addTo(miniMap);
      });
    } else {
      miniMap.setView([detail.centroid[1] || -7.42, detail.centroid[0] || 109.63], 13);
    }

    renderFooter(ov.region);
  } catch (err) {
    console.error(err);
    document.getElementById('desa-title').textContent = 'Desa Tidak Ditemukan';
    document.getElementById('d-desc').textContent = err.message;
    renderFooter(null);
  }
}

function renderPoiTable(list) {
  const tb = document.getElementById('d-poi-tbody');
  if (!list.length) {
    tb.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--text-light)">Belum ada titik fasilitas cocok dengan filter pada desa ini.</td></tr>`;
    return;
  }
  tb.innerHTML = list.map(p => `
    <tr>
      <td><strong>${esc(p.nama)}</strong>${p.npsn ? `<div style="font-size:11.5px;color:var(--text-light)">NPSN: ${esc(p.npsn)}</div>` : ''}</td>
      <td><span class="badge badge-emerald">${esc(p.kategori)}</span></td>
      <td>${esc(p.jenis || '-')}</td>
      <td>${esc(p.alamat || '-')}</td>
      <td style="font-size:12px">
        <span class="badge">${esc(p.status_verifikasi || 'terverifikasi')}</span>
        <div style="color:var(--text-light);margin-top:3px">${esc(p.sumber)}</div>
      </td>
    </tr>
  `).join('');
}

initDesaPage();
