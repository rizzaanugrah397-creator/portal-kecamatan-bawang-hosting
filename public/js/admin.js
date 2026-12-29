import { renderHeader, renderFooter, esc, showToast } from './common.js';

renderHeader('admin');

let ovData = null;
let pointsList = [];
let pickerMap = null;
let pickerMarker = null;

async function checkAuth() {
  const res = await fetch('/api/auth/me').then(r => r.json());
  if (res.authenticated) {
    document.getElementById('admin-login-view').style.display = 'none';
    document.getElementById('admin-workspace').style.display = 'block';
    document.getElementById('btn-logout').style.display = 'inline-flex';
    await loadAdminData();
  } else {
    document.getElementById('admin-login-view').style.display = 'block';
    document.getElementById('admin-workspace').style.display = 'none';
    document.getElementById('btn-logout').style.display = 'none';
  }
}

document.getElementById('login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const errEl = document.getElementById('login-error');
  errEl.style.display = 'none';
  const username = document.getElementById('login-user').value.trim();
  const password = document.getElementById('login-pass').value;
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  const data = await res.json();
  if (!res.ok) {
    errEl.textContent = data.error || 'Login gagal.';
    errEl.style.display = 'block';
    return;
  }
  showToast(`Selamat datang, ${data.user.display_name}`);
  await checkAuth();
});

document.getElementById('btn-logout').addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  showToast('Anda telah keluar dari mode admin.');
  await checkAuth();
});

// Admin Tabs
document.querySelectorAll('.admin-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.admin-tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const t = btn.dataset.atab;
    document.querySelectorAll('.admin-pane').forEach(p => {
      p.style.display = p.id === `pane-${t}` ? 'block' : 'none';
    });
    if (t === 'points') setTimeout(() => pickerMap?.invalidateSize(), 150);
  });
});

async function loadAdminData() {
  const [ov, news, pts] = await Promise.all([
    fetch('/api/overview').then(r => r.json()),
    fetch('/api/news').then(r => r.json()),
    fetch('/api/gis/points').then(r => r.json())
  ]);
  ovData = ov;
  pointsList = pts.features || [];

  // Populate shared village selects
  const nfDesa = document.getElementById('nf-desa');
  nfDesa.innerHTML = '<option value="Semua Desa">Semua Desa</option>' +
    (ov.villages || []).map(v => `<option value="${esc(v.nama)}">Desa ${esc(v.nama)}</option>`).join('');

  const pfKat = document.getElementById('pf-kat');
  pfKat.innerHTML = (ov.categories || []).map(c => `<option value="${esc(c.key)}">${esc(c.label)}</option>`).join('');

  const vilSel = document.getElementById('vil-select');
  vilSel.innerHTML = (ov.villages || []).map(v => `<option value="${esc(v.slug)}">Desa ${esc(v.nama)}</option>`).join('');
  loadVillageToForm(vilSel.value);

  renderNewsList(news);
  renderPointsTable();
  renderCategoriesList(ov.categories || []);
  fillRegionForm(ov.region || {});
  renderFooter(ov.region);
  initPickerMap();
}

// --- NEWS CRUD ---
function renderNewsList(list) {
  const wrap = document.getElementById('admin-news-list');
  wrap.innerHTML = list.map(n => `
    <div style="padding:11px;border:1px solid var(--border);border-radius:10px;background:#fcfefe">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
        <strong style="font-size:13.5px;color:var(--primary-800)">${esc(n.judul)}</strong>
        <span class="badge">${esc(n.tanggal_publikasi || '')}</span>
      </div>
      <div style="font-size:12px;color:var(--text-muted);margin:4px 0 8px">${esc(n.kategori)} • ${esc(n.desa_terkait)}</div>
      <div style="display:flex;gap:6px">
        <button class="btn btn-outline btn-sm edit-news-btn" data-id="${n.id}">Edit</button>
        <button class="btn btn-danger btn-sm del-news-btn" data-id="${n.id}">Hapus</button>
      </div>
    </div>
  `).join('');

  wrap.querySelectorAll('.edit-news-btn').forEach(b => b.addEventListener('click', () => {
    const n = list.find(x => x.id === Number(b.dataset.id));
    if (!n) return;
    document.getElementById('news-form-title').textContent = 'Edit Berita #' + n.id;
    document.getElementById('nf-id').value = n.id;
    document.getElementById('nf-judul').value = n.judul;
    document.getElementById('nf-kat').value = n.kategori;
    document.getElementById('nf-desa').value = n.desa_terkait;
    document.getElementById('nf-tgl').value = n.tanggal_publikasi || '';
    document.getElementById('nf-sumber').value = n.sumber || '';
    document.getElementById('nf-ringkasan').value = n.ringkasan || '';
    document.getElementById('nf-konten').value = n.konten;
    document.getElementById('nf-pinned').checked = Boolean(n.is_pinned);
  }));

  wrap.querySelectorAll('.del-news-btn').forEach(b => b.addEventListener('click', async () => {
    const r = await fetch(`/api/news/${b.dataset.id}`, { method: 'DELETE' });
    if (!r.ok) return showToast('Gagal menghapus berita', true);
    showToast('Berita berhasil dihapus.');
    const news = await fetch('/api/news').then(x => x.json());
    renderNewsList(news);
  }));
}

document.getElementById('nf-reset').addEventListener('click', () => {
  document.getElementById('news-form').reset();
  document.getElementById('nf-id').value = '';
  document.getElementById('news-form-title').textContent = 'Tambah Berita / Pengumuman';
});

document.getElementById('news-form').addEventListener('submit', async e => {
  e.preventDefault();
  const id = document.getElementById('nf-id').value;
  const payload = {
    judul: document.getElementById('nf-judul').value,
    kategori: document.getElementById('nf-kat').value,
    desa_terkait: document.getElementById('nf-desa').value,
    tanggal_publikasi: document.getElementById('nf-tgl').value || undefined,
    sumber: document.getElementById('nf-sumber').value,
    ringkasan: document.getElementById('nf-ringkasan').value,
    konten: document.getElementById('nf-konten').value,
    is_pinned: document.getElementById('nf-pinned').checked
  };
  const res = await fetch(id ? `/api/news/${id}` : '/api/news', {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) return showToast(data.error || 'Gagal menyimpan berita', true);
  showToast(id ? 'Berita diperbarui.' : 'Berita baru ditambahkan.');
  document.getElementById('nf-reset').click();
  renderNewsList(await fetch('/api/news').then(x => x.json()));
});

// --- POINTS CRUD & COORDINATE PICKER ---
async function initPickerMap() {
  if (pickerMap) return;
  pickerMap = L.map('admin-picker-map').setView([-7.425, 109.635], 12);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(pickerMap);
  const desaGj = await fetch('/gis/desa.geojson').then(r => r.json());
  L.geoJSON(desaGj, {
    style: { color: '#064D4B', weight: 1.5, fillColor: '#10b981', fillOpacity: 0.12 }
  }).addTo(pickerMap);

  pickerMap.on('click', ev => {
    const { lat, lng } = ev.latlng;
    document.getElementById('pf-lat').value = lat.toFixed(6);
    document.getElementById('pf-lon').value = lng.toFixed(6);
    if (pickerMarker) pickerMarker.setLatLng([lat, lng]);
    else pickerMarker = L.marker([lat, lng]).addTo(pickerMap);
  });
}

function renderPointsTable() {
  const q = (document.getElementById('pt-admin-search').value || '').toLowerCase().trim();
  const filtered = pointsList.filter(f => {
    const p = f.properties;
    return !q || `${p.nama} ${p.desa} ${p.kategori} ${p.jenis || ''}`.toLowerCase().includes(q);
  });
  document.getElementById('pt-total-badge').textContent = filtered.length;
  const tb = document.getElementById('admin-pts-tbody');
  tb.innerHTML = filtered.slice(0, 100).map(f => {
    const p = f.properties;
    return `
      <tr>
        <td><strong>${esc(p.nama)}</strong><div style="font-size:11.5px;color:var(--text-muted)">Desa ${esc(p.desa)} • ${esc(p.jenis || '-')}</div></td>
        <td><span class="badge">${esc(p.kategori_label || p.kategori)}</span></td>
        <td style="white-space:nowrap">
          <button class="btn btn-outline btn-sm edit-pt-btn" data-id="${esc(p.id)}">Edit</button>
          <button class="btn btn-danger btn-sm del-pt-btn" data-id="${esc(p.id)}">Hapus</button>
        </td>
      </tr>
    `;
  }).join('');

  tb.querySelectorAll('.edit-pt-btn').forEach(b => b.addEventListener('click', () => {
    const f = pointsList.find(x => x.properties.id === b.dataset.id);
    if (!f) return;
    const p = f.properties;
    const [lon, lat] = f.geometry.coordinates;
    document.getElementById('pt-form-title').textContent = `Edit Lokasi: ${p.nama}`;
    document.getElementById('pf-id').value = p.id;
    document.getElementById('pf-nama').value = p.nama;
    document.getElementById('pf-kat').value = p.kategori;
    document.getElementById('pf-jenis').value = p.jenis || '';
    document.getElementById('pf-lat').value = lat;
    document.getElementById('pf-lon').value = lon;
    document.getElementById('pf-alamat').value = p.alamat || '';
    document.getElementById('pf-sumber').value = p.sumber || '';
    document.getElementById('pf-status').value = p.status_verifikasi || 'terverifikasi';
    if (pickerMap) {
      pickerMap.setView([lat, lon], 16);
      if (pickerMarker) pickerMarker.setLatLng([lat, lon]);
      else pickerMarker = L.marker([lat, lon]).addTo(pickerMap);
    }
  }));

  tb.querySelectorAll('.del-pt-btn').forEach(b => b.addEventListener('click', async () => {
    const res = await fetch(`/api/points/${b.dataset.id}`, { method: 'DELETE' });
    if (!res.ok) return showToast('Gagal menghapus lokasi.', true);
    showToast('Lokasi berhasil dihapus dari database GIS.');
    pointsList = (await fetch('/api/gis/points').then(r => r.json())).features || [];
    renderPointsTable();
  }));
}

document.getElementById('pt-admin-search').addEventListener('input', renderPointsTable);
document.getElementById('pf-reset').addEventListener('click', () => {
  document.getElementById('pt-form').reset();
  document.getElementById('pf-id').value = '';
  document.getElementById('pt-form-title').textContent = 'Tambah Titik Lokasi GIS';
});

document.getElementById('pt-form').addEventListener('submit', async e => {
  e.preventDefault();
  const id = document.getElementById('pf-id').value;
  const payload = {
    nama: document.getElementById('pf-nama').value,
    kategori: document.getElementById('pf-kat').value,
    jenis: document.getElementById('pf-jenis').value,
    lat: Number(document.getElementById('pf-lat').value),
    lon: Number(document.getElementById('pf-lon').value),
    alamat: document.getElementById('pf-alamat').value,
    sumber: document.getElementById('pf-sumber').value,
    status_verifikasi: document.getElementById('pf-status').value
  };
  const res = await fetch(id ? `/api/points/${id}` : '/api/points', {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) return showToast(data.error || 'Gagal menyimpan lokasi', true);
  showToast(`Titik GIS tersimpan di Desa ${data.desa} & sinkron ke peta!`);
  document.getElementById('pf-reset').click();
  pointsList = (await fetch('/api/gis/points').then(r => r.json())).features || [];
  renderPointsTable();
});

// --- VILLAGES CRUD ---
function loadVillageToForm(slug) {
  const v = (ovData?.villages || []).find(x => x.slug === slug);
  if (!v) return;
  document.getElementById('vil-preview-link').href = `/desa/${v.slug}`;
  document.getElementById('vf-tagline').value = v.tagline || '';
  document.getElementById('vf-pop').value = v.populasi ?? '';
  document.getElementById('vf-dusun-cnt').value = v.jumlah_dusun ?? '';
  document.getElementById('vf-rw-cnt').value = v.jumlah_rw ?? '';
  document.getElementById('vf-rt-cnt').value = v.jumlah_rt ?? '';
  document.getElementById('vf-alamat').value = v.alamat_kantor || '';
  document.getElementById('vf-dusun').value = v.dusun_info || '';
  document.getElementById('vf-desc').value = v.deskripsi || '';
  document.getElementById('vf-potensi').value = v.potensi || '';
}

document.getElementById('vil-select').addEventListener('change', e => loadVillageToForm(e.target.value));
document.getElementById('vil-form').addEventListener('submit', async e => {
  e.preventDefault();
  const slug = document.getElementById('vil-select').value;
  const payload = {
    tagline: document.getElementById('vf-tagline').value,
    populasi: document.getElementById('vf-pop').value,
    jumlah_dusun: document.getElementById('vf-dusun-cnt').value,
    jumlah_rw: document.getElementById('vf-rw-cnt').value,
    jumlah_rt: document.getElementById('vf-rt-cnt').value,
    alamat_kantor: document.getElementById('vf-alamat').value,
    dusun_info: document.getElementById('vf-dusun').value,
    deskripsi: document.getElementById('vf-desc').value,
    potensi: document.getElementById('vf-potensi').value
  };
  const res = await fetch(`/api/villages/${slug}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) return showToast(data.error || 'Gagal menyimpan data desa', true);
  const idx = ovData.villages.findIndex(x => x.slug === slug);
  if (idx >= 0) ovData.villages[idx] = data;
  showToast(`Profil Desa ${data.nama} diperbarui.`);
});

// --- CATEGORIES CRUD ---
function renderCategoriesList(cats) {
  const wrap = document.getElementById('admin-cats-list');
  wrap.innerHTML = cats.map(c => `
    <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border:1px solid var(--border);border-radius:10px">
      <div style="display:flex;align-items:center;gap:10px">
        <span style="width:16px;height:16px;border-radius:4px;background:${esc(c.color)};display:inline-block"></span>
        <div>
          <strong>${esc(c.label)}</strong> <code style="font-size:11px;color:var(--text-light)">${esc(c.key)}</code>
          <div style="font-size:11.5px;color:var(--text-muted)">${esc(c.group_name)} • ${c.count} lokasi</div>
        </div>
      </div>
      <button class="btn btn-danger btn-sm del-cat-btn" data-key="${esc(c.key)}" ${c.count > 0 ? 'disabled title="Masih memiliki lokasi"' : ''}>Hapus</button>
    </div>
  `).join('');

  wrap.querySelectorAll('.del-cat-btn').forEach(b => b.addEventListener('click', async () => {
    const res = await fetch(`/api/categories/${b.dataset.key}`, { method: 'DELETE' });
    const d = await res.json();
    if (!res.ok) return showToast(d.error || 'Gagal menghapus kategori', true);
    showToast('Kategori dihapus.');
    renderCategoriesList(await fetch('/api/categories').then(r => r.json()));
  }));
}

document.getElementById('cat-form').addEventListener('submit', async e => {
  e.preventDefault();
  const res = await fetch('/api/categories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      key: document.getElementById('cf-key').value,
      label: document.getElementById('cf-label').value,
      color: document.getElementById('cf-color').value,
      group_name: document.getElementById('cf-group').value
    })
  });
  const d = await res.json();
  if (!res.ok) return showToast(d.error || 'Gagal menambah kategori', true);
  showToast(`Kategori ${d.label} ditambahkan.`);
  e.target.reset();
  const cats = await fetch('/api/categories').then(r => r.json());
  renderCategoriesList(cats);
  document.getElementById('pf-kat').innerHTML = cats.map(c => `<option value="${esc(c.key)}">${esc(c.label)}</option>`).join('');
});

// --- REGION INFO & PASSWORD ---
function fillRegionForm(r) {
  document.getElementById('rf-nama').value = r.nama_kecamatan || '';
  document.getElementById('rf-alamat').value = r.alamat_kantor || '';
  document.getElementById('rf-jam').value = r.jam_layanan || '';
  document.getElementById('rf-tel').value = r.telepon || '';
  document.getElementById('rf-email').value = r.email || '';
  document.getElementById('rf-hero').value = r.deskripsi_hero || '';
  document.getElementById('rf-ann').value = r.pengumuman_aktif || '';
}

document.getElementById('reg-form').addEventListener('submit', async e => {
  e.preventDefault();
  const res = await fetch('/api/region', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      nama_kecamatan: document.getElementById('rf-nama').value,
      alamat_kantor: document.getElementById('rf-alamat').value,
      jam_layanan: document.getElementById('rf-jam').value,
      telepon: document.getElementById('rf-tel').value,
      email: document.getElementById('rf-email').value,
      deskripsi_hero: document.getElementById('rf-hero').value,
      pengumuman_aktif: document.getElementById('rf-ann').value
    })
  });
  if (!res.ok) return showToast('Gagal memperbarui informasi wilayah.', true);
  showToast('Informasi wilayah berhasil diperbarui.');
});

document.getElementById('pass-form').addEventListener('submit', async e => {
  e.preventDefault();
  const res = await fetch('/api/auth/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ new_password: document.getElementById('new-pass').value })
  });
  const d = await res.json();
  if (!res.ok) return showToast(d.error || 'Gagal mengganti kata sandi', true);
  showToast(d.message);
  e.target.reset();
});

renderFooter(null);
checkAuth();
