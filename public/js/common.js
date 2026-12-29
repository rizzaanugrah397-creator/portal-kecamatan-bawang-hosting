export const CATEGORY_META = {
  pemerintahan: { label: 'Pemerintahan', color: '#064D4B', svg: '<path d="M3 21h18M4 18h16M6 18V9m4 9V9m4 9V9m4 9V9M2 9l10-6 10 6H2z"/>' },
  pendidikan: { label: 'Pendidikan', color: '#2563EB', svg: '<path d="M22 10v6M2 10l10-5 10 5-10 5-10-5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>' },
  kesehatan: { label: 'Kesehatan', color: '#DC2626', svg: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/><path d="M12 6v6m-3-3h6"/>' },
  ibadah: { label: 'Tempat Ibadah', color: '#059669', svg: '<path d="M12 2c2 2.5 4 4 4 6.5V11h3v10H5V11h3V8.5C8 6 10 4.5 12 2z"/><path d="M10 21v-5a2 2 0 1 1 4 0v5"/>' },
  ekonomi: { label: 'Ekonomi & Pasar', color: '#D97706', svg: '<path d="M3 9l1-5h16l1 5M4 9v11h16V9M9 20v-6h6v6"/>' },
  kuliner: { label: 'Kuliner', color: '#EA580C', svg: '<path d="M7 2v9m-3-9v5a3 3 0 0 0 6 0V2M7 11v11M17 2v20M17 2c2 0 3 3 3 6s-1 4-3 4"/>' },
  jasa: { label: 'Usaha & Jasa', color: '#7C3AED', svg: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>' },
  fasilitas_umum: { label: 'Fasilitas Umum & Wisata', color: '#0D9488', svg: '<circle cx="12" cy="12" r="9"/><polygon points="15.5 8.5 13 13 8.5 15.5 11 11 15.5 8.5"/>' },
  perusahaan: { label: 'Perusahaan / Industri', color: '#475569', svg: '<path d="M2 20V9l6 4V9l6 4V4h8v16H2z"/>' },
  pribadi: { label: 'Objek Survei Pribadi', color: '#64748B', svg: '<path d="M3 10.5L12 3l9 7.5V21H3v-10.5z"/>' }
};

export function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function fmtNum(n) {
  return Number(n || 0).toLocaleString('id-ID');
}

export function fmtDec(n, digits = 2) {
  return Number(n || 0).toLocaleString('id-ID', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function categorySvg(catKey, size = 18) {
  const m = CATEGORY_META[catKey] || CATEGORY_META.fasilitas_umum;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${m.svg}</svg>`;
}

export const BAWANG_CREST_SVG = `
<svg class="brand-crest" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Lambang Portal Kecamatan Bawang">
  <path d="M32 4L56 12V31C56 45.5 45.6 55.8 32 60C18.4 55.8 8 45.5 8 31V12L32 4Z" fill="#064D4B" stroke="#C89B3C" stroke-width="2.5"/>
  <path d="M32 10L50 16.5V30.5C50 42 41.8 50.5 32 54.2C22.2 50.5 14 42 14 30.5V16.5L32 10Z" fill="#096B68"/>
  <path d="M16 37L26 24L35 34L42 26L48 37H16Z" fill="#10B981" opacity="0.9"/>
  <path d="M17 41C21 38.5 25 43.5 29 41C33 38.5 37 43.5 41 41C44 39.2 46 40.5 47 41.5" stroke="#FDE68A" stroke-width="2.3" stroke-linecap="round"/>
  <circle cx="32" cy="18" r="3.5" fill="#FDE68A"/>
</svg>`;

export function renderHeader(activeKey = 'home') {
  const host = document.getElementById('site-header-mount');
  if (!host) return;
  const items = [
    { key: 'home', href: '/', label: 'Beranda' },
    { key: 'peta', href: '/peta', label: 'Peta GIS 5 Level', cta: true },
    { key: 'desa', href: '/#desa-section', label: '18 Desa' },
    { key: 'direktori', href: '/direktori', label: 'Direktori Lokasi' },
    { key: 'berita', href: '/berita', label: 'Berita & Info' },
    { key: 'admin', href: '/admin', label: 'Admin' }
  ];
  host.innerHTML = `
    <div class="gov-topbar">
      <div class="container gov-topbar-inner">
        <span>Portal Informasi Wilayah &amp; GIS Resmi • Kab. Banjarnegara, Jawa Tengah</span>
        <span class="gov-topbar-badge">Kecamatan Bawang • Kode Kemendagri 33.04.05 • 18 Desa</span>
      </div>
    </div>
    <header class="site-header">
      <div class="container header-inner">
        <a href="/" class="brand-link">
          ${BAWANG_CREST_SVG}
          <div>
            <div class="brand-text-title">Portal Kecamatan Bawang</div>
            <div class="brand-text-sub">Sistem Informasi Geografis &amp; Pemerintahan Wilayah</div>
          </div>
        </a>
        <button class="nav-toggle" id="nav-toggle-btn" aria-label="Buka menu navigasi">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 6h18M3 12h18M3 18h18"/></svg>
        </button>
        <nav class="nav-links" id="main-nav-links">
          ${items.map(it => `<a href="${it.href}" class="nav-link ${it.cta ? 'nav-cta' : ''} ${activeKey === it.key ? 'active' : ''}">${it.label}</a>`).join('')}
        </nav>
      </div>
    </header>
  `;
  const btn = document.getElementById('nav-toggle-btn');
  const nav = document.getElementById('main-nav-links');
  if (btn && nav) {
    btn.addEventListener('click', () => nav.classList.toggle('open'));
  }
}

export function renderFooter(region = null) {
  const host = document.getElementById('site-footer-mount');
  if (!host) return;
  const addr = region?.alamat_kantor || 'Jl. Raya Mantrianom No. 33, Kec. Bawang, Kab. Banjarnegara 53471';
  const jam = region?.jam_layanan || 'Senin–Kamis 07.30–15.30 WIB • Jumat 07.30–11.30 WIB';
  const src = region?.sumber_data || 'Ekspor QGIS2Web Kec. Bawang, OpenStreetMap, Overture Maps, Kemendikdasmen, Wikidata, Portal Desa Resmi.';
  host.innerHTML = `
    <footer class="site-footer">
      <div class="container">
        <div class="footer-grid">
          <div>
            <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">
              ${BAWANG_CREST_SVG}
              <div>
                <div style="color:#fff;font-weight:800;font-size:16px">Kecamatan Bawang</div>
                <div style="font-size:12px;color:#a7f3d0">Kabupaten Banjarnegara, Jawa Tengah</div>
              </div>
            </div>
            <p style="font-size:13.5px;margin:0;line-height:1.65">${esc(addr)}<br/>Jam Pelayanan: ${esc(jam)}</p>
          </div>
          <div>
            <h4 class="footer-title">Navigasi Portal</h4>
            <ul class="footer-list">
              <li><a href="/">Beranda Portal</a></li>
              <li><a href="/peta">Peta GIS Bertingkat 5 Level</a></li>
              <li><a href="/direktori">Direktori Lokasi &amp; Fasilitas</a></li>
              <li><a href="/berita">Berita &amp; Pengumuman</a></li>
              <li><a href="/admin">Dashboard Administrasi</a></li>
            </ul>
          </div>
          <div>
            <h4 class="footer-title">Desa Utama &amp; Model GIS</h4>
            <ul class="footer-list">
              <li><a href="/desa/gemuruh">Desa Gemuruh (Model RT/RW)</a></li>
              <li><a href="/desa/bawang">Desa Bawang</a></li>
              <li><a href="/desa/mantrianom">Desa Mantrianom</a></li>
              <li><a href="/desa/pucang">Desa Pucang</a></li>
              <li><a href="/desa/blambangan">Desa Blambangan</a></li>
              <li><a href="/desa/winong">Desa Winong</a></li>
            </ul>
          </div>
          <div>
            <h4 class="footer-title">Transparansi Data GIS</h4>
            <p style="font-size:12.5px;margin:0;line-height:1.65">${esc(src)}</p>
          </div>
        </div>
        <div class="footer-bottom">
          <span>&copy; 2026 Portal Informasi Wilayah &amp; GIS Kecamatan Bawang • Kab. Banjarnegara</span>
          <span>Hierarki Peta: Kecamatan → Desa → RW → RT → Detail Bangunan &amp; Fasilitas</span>
        </div>
      </div>
    </footer>
  `;
}

export function showToast(msg, isError = false) {
  let c = document.getElementById('toast-container');
  if (!c) {
    c = document.createElement('div');
    c.id = 'toast-container';
    c.className = 'toast-container';
    document.body.appendChild(c);
  }
  const el = document.createElement('div');
  el.className = `toast ${isError ? 'error' : ''}`;
  el.textContent = msg;
  c.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}
