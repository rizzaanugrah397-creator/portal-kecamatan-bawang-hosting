import { renderHeader, renderFooter, esc, fmtNum } from './common.js';

renderHeader('direktori');

let allFeatures = [];

async function initDirectory() {
  const [ov, pts] = await Promise.all([
    fetch('/api/overview').then(r => r.json()),
    fetch('/api/gis/points').then(r => r.json())
  ]);
  allFeatures = pts.features || [];

  const desaSel = document.getElementById('dir-desa');
  (ov.villages || []).forEach(v => {
    const o = document.createElement('option');
    o.value = v.slug;
    o.textContent = `Desa ${v.nama} (${v.points_count})`;
    desaSel.appendChild(o);
  });

  const catSel = document.getElementById('dir-cat');
  (ov.categories || []).forEach(c => {
    const o = document.createElement('option');
    o.value = c.key;
    o.textContent = `${c.label} (${c.count})`;
    catSel.appendChild(o);
  });

  const params = new URLSearchParams(window.location.search);
  if (params.get('desa')) desaSel.value = params.get('desa');
  if (params.get('kategori')) catSel.value = params.get('kategori');

  renderTable();
  document.getElementById('dir-search').addEventListener('input', renderTable);
  desaSel.addEventListener('change', renderTable);
  catSel.addEventListener('change', renderTable);
  renderFooter(ov.region);
}

function renderTable() {
  const q = (document.getElementById('dir-search').value || '').toLowerCase().trim();
  const d = document.getElementById('dir-desa').value;
  const c = document.getElementById('dir-cat').value;

  const list = allFeatures.filter(f => {
    const p = f.properties;
    if (d !== 'all' && p.desa_slug !== d) return false;
    if (c !== 'all' && p.kategori !== c) return false;
    if (q && !`${p.nama} ${p.jenis || ''} ${p.alamat || ''} ${p.desa}`.toLowerCase().includes(q)) return false;
    return true;
  });

  document.getElementById('dir-count').textContent = `Menampilkan ${fmtNum(list.length)} lokasi terverifikasi.`;
  document.getElementById('dir-open-map').href = `/peta?level=5${d !== 'all' ? '&desa=' + d : ''}${c !== 'all' ? '&kategori=' + c : ''}`;

  const tb = document.getElementById('dir-tbody');
  if (!list.length) {
    tb.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--text-light)">Tidak ada lokasi sesuai filter.</td></tr>`;
    return;
  }

  tb.innerHTML = list.map(f => {
    const p = f.properties;
    const [lon, lat] = f.geometry.coordinates;
    return `
      <tr>
        <td><strong>${esc(p.nama)}</strong>${p.npsn ? `<div style="font-size:11.5px;color:var(--text-light)">NPSN: ${esc(p.npsn)}</div>` : ''}</td>
        <td><a href="/desa/${esc(p.desa_slug)}" style="color:var(--primary-700);font-weight:700">Desa ${esc(p.desa)}</a></td>
        <td><span class="badge badge-emerald">${esc(p.kategori_label || p.kategori)}</span><div style="font-size:12px;color:var(--text-muted);margin-top:3px">${esc(p.jenis || '-')}</div></td>
        <td style="font-size:13px">${esc(p.alamat || '-')}</td>
        <td style="font-size:12px;color:var(--text-light)">
          ${esc(p.sumber)}<br/>
          <code>${lat.toFixed(5)}, ${lon.toFixed(5)}</code>
        </td>
      </tr>
    `;
  }).join('');
}

initDirectory();
