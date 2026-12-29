import { renderHeader, renderFooter, esc } from './common.js';

renderHeader('berita');

let allNews = [];

async function initNews() {
  const [ov, news] = await Promise.all([
    fetch('/api/overview').then(r => r.json()),
    fetch('/api/news').then(r => r.json())
  ]);
  allNews = news;
  const sel = document.getElementById('news-desa');
  (ov.villages || []).forEach(v => {
    const o = document.createElement('option');
    o.value = v.nama;
    o.textContent = v.nama;
    sel.appendChild(o);
  });
  renderList();
  document.getElementById('news-search').addEventListener('input', renderList);
  sel.addEventListener('change', renderList);
  renderFooter(ov.region);
}

function renderList() {
  const q = (document.getElementById('news-search').value || '').toLowerCase().trim();
  const d = document.getElementById('news-desa').value;
  const list = allNews.filter(n => {
    if (d !== 'all' && n.desa_terkait !== d && n.desa_terkait !== 'Semua Desa') return false;
    if (q && !`${n.judul} ${n.ringkasan} ${n.konten}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const grid = document.getElementById('all-news-grid');
  if (!list.length) {
    grid.innerHTML = `<div class="card" style="grid-column:1/-1;text-align:center;color:var(--text-muted)">Tidak ada berita ditemukan.</div>`;
    return;
  }
  grid.innerHTML = list.map((n, idx) => `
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
        <span style="color:var(--text-light)">${esc(n.sumber)}</span>
        <button class="btn btn-outline btn-sm read-btn" data-idx="${idx}">Baca Lengkap</button>
      </div>
    </article>
  `).join('');

  grid.querySelectorAll('.read-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const n = list[Number(btn.dataset.idx)];
      document.getElementById('modal-news-cat').textContent = n.kategori;
      document.getElementById('modal-news-title').textContent = n.judul;
      document.getElementById('modal-news-meta').textContent =
        `${n.tanggal_publikasi || ''} • Wilayah: ${n.desa_terkait} • Sumber: ${n.sumber}`;
      document.getElementById('modal-news-body').textContent = n.konten;
      document.getElementById('news-modal').classList.add('open');
    });
  });
}

document.getElementById('modal-close-btn').addEventListener('click', () => document.getElementById('news-modal').classList.remove('open'));
document.getElementById('news-modal').addEventListener('click', e => { if (e.target.id === 'news-modal') e.target.classList.remove('open'); });
initNews();
