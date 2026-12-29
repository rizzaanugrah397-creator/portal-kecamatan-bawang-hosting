import { renderHeader, esc, fmtNum, fmtDec, categorySvg, CATEGORY_META, showToast } from './common.js';

renderHeader('peta');

// 18 harmonious village choropleth colors (emerald, teal, sage, warm amber, slate tint)
const DESA_PALETTE = [
  '#0f766e', '#10b981', '#0d9488', '#059669', '#14b8a6', '#2dd4bf',
  '#3b82f6', '#0284c7', '#0891b2', '#65a30d', '#16a34a', '#ca8a04',
  '#d97706', '#047857', '#0e7490', '#2563eb', '#4d7c0f', '#065f46'
];

const state = {
  autoHierarchy: true,
  activeLevel: 1,
  selectedDesa: 'all',
  activeCategories: new Set(Object.keys(CATEGORY_META)),
  layerEnabled: {
    kecamatan: true,
    desa: true,
    rw: true,
    rt: true,
    jalan_provinsi: true,
    jalan_kabupaten: true,
    jalan_desa: true,
    jalan_lingkungan: true,
    sungai: true,
    penggunaan_lahan: true,
    bangunan: true
  },
  basemap: 'osm',
  villages: [],
  categories: [],
  pointsGeo: null,
  desaGeo: null,
  kecamatanGeo: null,
  loadedBuildings: new Map(), // slug -> FeatureCollection
  buildingFetchPromises: new Map(),
  renderedBuildingSlugs: new Set()
};

// Leaflet map setup
const canvasRenderer = L.canvas({ padding: 0.35 });
const map = L.map('gis-map', {
  center: [-7.434, 109.635],
  zoom: 12,
  minZoom: 11,
  maxZoom: 19,
  zoomControl: false
});
L.control.zoom({ position: 'bottomright' }).addTo(map);
L.control.scale({ position: 'bottomright', imperial: false }).addTo(map);
// Explicit panes so administrative boundaries sit below roads/buildings and never hijack Level 5 clicks
map.createPane('landusePane').style.zIndex = 320;
map.createPane('adminSubPane').style.zIndex = 340;
map.createPane('roadCanvasPane').style.zIndex = 380;
const landuseRenderer = L.canvas({ pane: 'landusePane', padding: 0.35 });
const roadRenderer = L.canvas({ pane: 'roadCanvasPane', padding: 0.35 });
// Prevent popups from hiding behind floating top HUD toolbar or bottom status bar
L.Popup.prototype.options.autoPanPaddingTopLeft = L.point(24, 86);
L.Popup.prototype.options.autoPanPaddingBottomRight = L.point(24, 72);

// Tile Basemaps
const tileOsm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; OpenStreetMap contributors'
});
const tileEsri = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
  maxZoom: 19,
  attribution: 'Tiles &copy; Esri World Imagery'
});
tileOsm.addTo(map);

// Organized Overlay LayerGroups
const lgKecamatan = L.layerGroup().addTo(map);
const lgDesa = L.layerGroup();
const lgDesaOutline = L.layerGroup(); // subtle boundary reference at Level 3-5
const lgRw = L.layerGroup();
const lgRt = L.layerGroup();
const lgLanduse = L.layerGroup();
const lgSungai = L.layerGroup();
const lgJalanLingkungan = L.layerGroup();
const lgJalanDesa = L.layerGroup();
const lgJalanKab = L.layerGroup();
const lgJalanProv = L.layerGroup();
const lgBangunan = L.layerGroup();

const markerCluster = L.markerClusterGroup({
  showCoverageOnHover: false,
  maxClusterRadius: 42,
  disableClusteringAtZoom: 18,
  spiderfyOnMaxZoom: true
});

let markerIndexById = new Map();
let kecamatanBounds = null;
let desaBoundsMap = new Map();

function computeLevelFromZoom(z) {
  if (z <= 12) return 1;
  if (z <= 14) return 2;
  if (z === 15) return 3;
  if (z === 16) return 4;
  return 5;
}

function pointInRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

function findDesaAtCenter(latlng) {
  if (!state.desaGeo) return null;
  const pt = [latlng.lng, latlng.lat];
  for (const f of state.desaGeo.features) {
    const b = f.properties.bbox;
    if (b && (pt[0] < b[0] || pt[0] > b[2] || pt[1] < b[1] || pt[1] > b[3])) continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
      if (pointInRing(pt, poly[0])) return f.properties.nama_desa || f.properties.kel_desa;
    }
  }
  return null;
}

function makeMarkerIcon(catKey, color) {
  const col = color || CATEGORY_META[catKey]?.color || '#0F766E';
  return L.divIcon({
    className: '',
    iconSize: [30, 30],
    iconAnchor: [15, 29],
    popupAnchor: [0, -26],
    html: `<div class="gis-pin-marker" style="background:${col}">${categorySvg(catKey, 14)}</div>`
  });
}

function setLayerVisibility(group, shouldShow) {
  if (shouldShow && !map.hasLayer(group)) map.addLayer(group);
  if (!shouldShow && map.hasLayer(group)) map.removeLayer(group);
}

// --- Core 5-Level Scale-Dependent Visibility Controller ---
async function syncVisibilityByZoom() {
  const z = map.getZoom();
  const level = computeLevelFromZoom(z);
  state.activeLevel = level;
  const e = state.layerEnabled;
  const auto = state.autoHierarchy;

  // Highlight stepper buttons
  document.querySelectorAll('.level-step-btn').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.levelBtn) === level);
  });
  document.querySelectorAll('.level-chip').forEach(chip => {
    const tgt = chip.dataset.jumpLevel;
    const live = (tgt === '1' && level === 1) ||
      (tgt === '2' && level === 2) ||
      (tgt === '3' && level === 3) ||
      (tgt === '3+' && level >= 3) ||
      (tgt === '4' && level === 4) ||
      (tgt === '4+' && level >= 4) ||
      (tgt === '5' && level === 5);
    chip.classList.toggle('is-live', live);
  });

  const mapEl = document.getElementById('gis-map');
  mapEl.className = mapEl.className.replace(/\bgis-lvl-\d\b/g, '').trim();
  mapEl.classList.add(`gis-lvl-${level}`);

  if (auto) {
    setLayerVisibility(lgKecamatan, e.kecamatan && level === 1);
    setLayerVisibility(lgDesa, e.desa && level === 2);
    setLayerVisibility(lgDesaOutline, e.desa && level >= 3);
    setLayerVisibility(lgRw, e.rw && (level === 3 || level === 4));
    setLayerVisibility(lgRt, e.rt && level >= 4);

    setLayerVisibility(lgJalanProv, e.jalan_provinsi && level >= 3);
    setLayerVisibility(lgJalanKab, e.jalan_kabupaten && level >= 3);
    setLayerVisibility(lgSungai, e.sungai && level >= 3);
    setLayerVisibility(lgJalanDesa, e.jalan_desa && level >= 4);
    setLayerVisibility(lgLanduse, e.penggunaan_lahan && level >= 4);
    setLayerVisibility(lgJalanLingkungan, e.jalan_lingkungan && level >= 5);
    setLayerVisibility(lgBangunan, e.bangunan && level >= 5);
    setLayerVisibility(markerCluster, level >= 5);
  } else {
    setLayerVisibility(lgKecamatan, e.kecamatan);
    setLayerVisibility(lgDesa, e.desa);
    setLayerVisibility(lgDesaOutline, false);
    setLayerVisibility(lgRw, e.rw);
    setLayerVisibility(lgRt, e.rt);
    setLayerVisibility(lgJalanProv, e.jalan_provinsi);
    setLayerVisibility(lgJalanKab, e.jalan_kabupaten);
    setLayerVisibility(lgSungai, e.sungai);
    setLayerVisibility(lgJalanDesa, e.jalan_desa);
    setLayerVisibility(lgLanduse, e.penggunaan_lahan);
    setLayerVisibility(lgJalanLingkungan, e.jalan_lingkungan);
    setLayerVisibility(lgBangunan, e.bangunan);
    setLayerVisibility(markerCluster, true);
  }

  // Lazy load buildings for visible villages when at Level 5 (or manual mode at >=16)
  if ((e.bangunan && level >= 5) || (!auto && e.bangunan && z >= 16)) {
    await ensureVisibleBuildingsLoaded();
  }

  updateBottomHud(level, z);
}

function updateBottomHud(level, z) {
  const hud = document.getElementById('map-status-hud');
  const centerDesa = findDesaAtCenter(map.getCenter());
  const desaTxt = centerDesa ? ` • Wilayah: <strong>Desa ${esc(centerDesa)}</strong>` : '';
  const modeTxt = state.autoHierarchy ? '' : ' • <em>Mode Bebas</em>';
  const visiblePts = markerCluster.getLayers().length;

  const levelNames = {
    1: `<strong>Level 1 — Kecamatan Bawang</strong> (Zoom ${z}): Tampilan kesatuan wilayah Kecamatan Bawang. Perbesar peta untuk melihat 18 Desa.`,
    2: `<strong>Level 2 — 18 Desa</strong> (Zoom ${z})${desaTxt}: Klik desa untuk melihat detail atau perbesar ke Zoom 15 untuk batas RW & jalan utama.`,
    3: `<strong>Level 3 — Batas RW, Jalan Utama & Sungai</strong> (Zoom ${z})${desaTxt}${centerDesa && centerDesa !== 'Gemuruh' ? ' • Catatan: Poligon RW spasial baru tersedia untuk Gemuruh' : ''}.`,
    4: `<strong>Level 4 — Batas RT, Jalan Desa & Lahan</strong> (Zoom ${z})${desaTxt}${centerDesa && centerDesa !== 'Gemuruh' ? ' • Poligon RT spasial tersedia di Desa Gemuruh; perbesar lagi ke Zoom 17 untuk bangunan & titik lokasi' : ''}.`,
    5: `<strong>Level 5 — Detail Bangunan, Jalan Lingkungan & Lokasi</strong> (Zoom ${z})${desaTxt} • Menampilkan ${fmtNum(visiblePts)} titik terfilter.`
  };
  hud.innerHTML = levelNames[level] + modeTxt;
}

async function ensureVisibleBuildingsLoaded() {
  if (!state.desaGeo) return;
  const viewBounds = map.getBounds().pad(0.15);
  const toLoad = [];
  for (const f of state.desaGeo.features) {
    const slug = f.properties.slug;
    if (state.renderedBuildingSlugs.has(slug)) continue;
    const b = f.properties.bbox;
    if (!b) continue;
    const db = L.latLngBounds([b[1], b[0]], [b[3], b[2]]);
    if (viewBounds.intersects(db)) toLoad.push(slug);
  }
  await Promise.all(toLoad.map(async slug => {
    if (!state.loadedBuildings.has(slug)) {
      if (!state.buildingFetchPromises.has(slug)) {
        state.buildingFetchPromises.set(
          slug,
          fetch(`/gis/bangunan/${slug}.geojson`).then(r => r.json())
        );
      }
      const gj = await state.buildingFetchPromises.get(slug);
      state.loadedBuildings.set(slug, gj);
    }
    if (state.renderedBuildingSlugs.has(slug)) return;
    state.renderedBuildingSlugs.add(slug);
    const gj = state.loadedBuildings.get(slug);
    L.geoJSON(gj, {
      renderer: canvasRenderer,
      style: () => ({
        color: '#475569',
        weight: 0.9,
        fillColor: '#94a3b8',
        fillOpacity: 0.48
      }),
      onEachFeature: (ft, layer) => {
        const p = ft.properties || {};
        layer.bindPopup(`
          <div class="gis-popup">
            <h4>${esc(p.nama || 'Bangunan')}</h4>
            <div class="gis-popup-meta">
              <span><strong>Desa:</strong> ${esc(p.desa || slug)}</span>
              ${p.subtype ? `<span><strong>Tipe:</strong> ${esc(p.subtype)}${p.class ? ' (' + esc(p.class) + ')' : ''}</span>` : ''}
              ${p.num_floors ? `<span><strong>Lantai:</strong> ${esc(p.num_floors)}</span>` : ''}
              <span><strong>Sumber:</strong> ${esc(p.sumber || 'GIS')}</span>
            </div>
          </div>
        `);
      }
    }).addTo(lgBangunan);
  }));
}

// --- Load All GIS Layers (Level 1 Kecamatan first for instant paint, then L2-L5) ---
async function loadKecamatanLayerFirst() {
  const kec = await fetch('/gis/kecamatan.geojson').then(r => r.json());
  state.kecamatanGeo = kec;

  // Level 1: Kecamatan Bawang unified boundary
  const kecLayer = L.geoJSON(kec, {
    style: () => ({
      color: '#064D4B',
      weight: 3.5,
      fillColor: '#0F766E',
      fillOpacity: 0.22
    }),
    onEachFeature: (ft, lyr) => {
      lyr.bindTooltip('KECAMATAN BAWANG', {
        permanent: true,
        direction: 'center',
        className: 'kec-label-tip'
      });
      lyr.on('click', () => {
        lyr.bindPopup(`
          <div class="gis-popup">
            <h4>Kecamatan Bawang</h4>
            <div class="gis-popup-meta">
              <span><strong>Kabupaten:</strong> Banjarnegara, Jawa Tengah</span>
              <span><strong>Kode Wilayah:</strong> 33.04.05</span>
              <span><strong>Cakupan:</strong> 18 Desa • 67.137 Jiwa • 6.000,32 Ha</span>
            </div>
            <button class="btn btn-primary btn-sm" onclick="window.__zoomToLevel2()">Tampilkan 18 Desa (Level 2)</button>
          </div>
        `).openPopup();
      });
    }
  }).addTo(lgKecamatan);
  kecamatanBounds = kecLayer.getBounds();
}

async function loadBaseVectorLayers() {
  const [desa, rw, rt, jProv, jKab, jDesa, jLing, sungai, lahan] = await Promise.all([
    fetch('/gis/desa.geojson').then(r => r.json()),
    fetch('/gis/rw.geojson').then(r => r.json()),
    fetch('/gis/rt.geojson').then(r => r.json()),
    fetch('/gis/jalan_provinsi.geojson').then(r => r.json()),
    fetch('/gis/jalan_kabupaten.geojson').then(r => r.json()),
    fetch('/gis/jalan_desa.geojson').then(r => r.json()),
    fetch('/gis/jalan_lingkungan.geojson').then(r => r.json()),
    fetch('/gis/sungai.geojson').then(r => r.json()),
    fetch('/gis/penggunaan_lahan.geojson').then(r => r.json())
  ]);

  state.desaGeo = desa;

  // Level 2: 18 Villages + Outline Reference for Level 3-5
  desa.features.forEach((ft, idx) => {
    const p = ft.properties;
    const color = DESA_PALETTE[idx % DESA_PALETTE.length];
    const cleanName = p.nama_desa || p.kel_desa || p.nama;
    const vInfo = state.villages.find(v => v.slug === p.slug) || {};

    const poly = L.geoJSON(ft, {
      style: () => ({
        color: '#042f2e',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.34
      })
    });
    const bounds = poly.getBounds();
    desaBoundsMap.set(p.slug, bounds);
    poly.eachLayer(l => {
      l.bindTooltip(`Desa ${cleanName}`, {
        permanent: true,
        direction: 'center',
        className: 'desa-label-tip'
      });
      l.on('click', () => {
        const liveCnt = (state.pointsGeo?.features || []).filter(ft => ft.properties.desa_slug === p.slug).length || vInfo.points_count || 0;
        l.bindPopup(`
          <div class="gis-popup">
            <h4>Desa ${esc(cleanName)}</h4>
            <div class="gis-popup-meta">
              <span><strong>Kode Desa:</strong> ${esc(p.kode_kd)}</span>
              <span><strong>Penduduk:</strong> ${fmtNum(p.jumlah_penduduk)} jiwa</span>
              <span><strong>Luas Wilayah:</strong> ${fmtDec(p.luas_ha)} ha</span>
              <span><strong>Bangunan / Lokasi:</strong> ${fmtNum(vInfo.bangunan_count || 0)} bangunan • ${fmtNum(liveCnt)} titik</span>
              <span><strong>Status RW/RT:</strong> ${vInfo.rw_polygon_tersedia ? 'Poligon RW & RT Lengkap' : vInfo.jumlah_rw ? `${vInfo.jumlah_rw} RW / ${vInfo.jumlah_rt} RT (administratif)` : 'Poligon RW/RT belum tersedia'}</span>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button class="btn btn-primary btn-sm" onclick="window.__zoomToDesa('${p.slug}', 15)">Zoom ke Desa</button>
              <a class="btn btn-outline btn-sm" href="/desa/${p.slug}">Profil Desa</a>
            </div>
          </div>
        `).openPopup();
      });
    });
    poly.addTo(lgDesa);

    // Subtle reference outline used from Level 3 upwards
    L.geoJSON(ft, {
      interactive: false,
      style: () => ({
        color: '#064D4B',
        weight: 1.8,
        dashArray: '6, 4',
        fillOpacity: 0.02
      })
    }).addTo(lgDesaOutline);
  });

  // Level 3: RW Boundaries (Gemuruh)
  L.geoJSON(rw, {
    pane: 'adminSubPane',
    style: () => ({
      color: '#0e7490',
      weight: 2.2,
      dashArray: '5, 4',
      fillColor: '#06b6d4',
      fillOpacity: 0.14
    }),
    onEachFeature: (ft, lyr) => {
      const p = ft.properties || {};
      const lbl = p['Nama Rw'] || p.nama_rw || 'RW';
      lyr.bindTooltip(`${lbl} (Gemuruh)`, { permanent: true, direction: 'center', className: 'rw-label-tip' });
      lyr.bindPopup(`<div class="gis-popup"><h4>${esc(lbl)} — Desa Gemuruh</h4><div class="gis-popup-meta"><span>Data survei batas RW Desa Gemuruh.</span></div></div>`);
    }
  }).addTo(lgRw);

  // Level 4: RT Boundaries (Gemuruh)
  L.geoJSON(rt, {
    pane: 'adminSubPane',
    style: () => ({
      color: '#d97706',
      weight: 1.3,
      dashArray: '3, 3',
      fillColor: '#fbbf24',
      fillOpacity: 0.1
    }),
    onEachFeature: (ft, lyr) => {
      const p = ft.properties || {};
      const rtName = p['Nama Rt'] || p.nama_rt || 'RT';
      const rwName = p.rw || '';
      lyr.bindTooltip(`${rtName} / ${rwName}`, { permanent: true, direction: 'center', className: 'rt-label-tip' });
      lyr.bindPopup(`<div class="gis-popup"><h4>${esc(rtName)} (${esc(rwName)})</h4><div class="gis-popup-meta"><span><strong>Desa:</strong> ${esc(p.desa || 'Gemuruh')}</span><span><strong>Sumber:</strong> QGIS2Web Repo</span></div></div>`);
    }
  }).addTo(lgRt);

  // Sungai & Saluran
  L.geoJSON(sungai, {
    renderer: roadRenderer,
    style: () => ({ color: '#0284c7', weight: 2.6, opacity: 0.85 }),
    onEachFeature: (ft, lyr) => {
      const p = ft.properties || {};
      lyr.bindPopup(`<div class="gis-popup"><h4>${esc(p.nama || 'Sungai')}</h4><div class="gis-popup-meta"><span><strong>Jenis:</strong> ${esc(p.jenis)}</span><span><strong>Desa:</strong> ${esc(p.desa)}</span><span><strong>Panjang:</strong> ${fmtNum(p.panjang_m)} m</span><span><strong>Sumber:</strong> ${esc(p.sumber)}</span></div></div>`);
    }
  }).addTo(lgSungai);

  // Landuse / Sawah / Perairan
  L.geoJSON(lahan, {
    renderer: landuseRenderer,
    style: ft => {
      const tag = ft.properties?.osm_tag;
      const isWater = tag === 'water' || tag === 'reservoir';
      return {
        color: isWater ? '#0369a1' : '#65a30d',
        weight: 1,
        fillColor: isWater ? '#38bdf8' : '#84cc16',
        fillOpacity: isWater ? 0.45 : 0.25
      };
    },
    onEachFeature: (ft, lyr) => {
      const p = ft.properties || {};
      lyr.bindPopup(`<div class="gis-popup"><h4>${esc(p.nama)}</h4><div class="gis-popup-meta"><span><strong>Kategori:</strong> ${esc(p.kategori_lahan)}</span><span><strong>Desa:</strong> ${esc(p.desa)}</span><span><strong>Sumber:</strong> ${esc(p.sumber)}</span></div></div>`);
    }
  }).addTo(lgLanduse);

  // Roads Hierarchy
  const addRoadLayer = (gj, group, styleObj) => {
    L.geoJSON(gj, {
      renderer: roadRenderer,
      style: () => styleObj,
      onEachFeature: (ft, lyr) => {
        const p = ft.properties || {};
        lyr.bindPopup(`<div class="gis-popup"><h4>${esc(p.nama_jalan || p.kelas_jalan)}</h4><div class="gis-popup-meta"><span><strong>Kelas:</strong> ${esc(p.kelas_jalan)}</span><span><strong>Desa:</strong> ${esc(p.desa)}</span>${p.perkerasan ? `<span><strong>Perkerasan:</strong> ${esc(p.perkerasan)}</span>` : ''}<span><strong>Panjang Segmen:</strong> ${fmtNum(p.panjang_m)} m</span><span><strong>Sumber:</strong> ${esc(p.sumber)}</span></div></div>`);
      }
    }).addTo(group);
  };
  addRoadLayer(jProv, lgJalanProv, { color: '#b91c1c', weight: 4.2, opacity: 0.92 });
  addRoadLayer(jKab, lgJalanKab, { color: '#d97706', weight: 3.1, opacity: 0.88 });
  addRoadLayer(jDesa, lgJalanDesa, { color: '#0f766e', weight: 2.2, opacity: 0.84 });
  addRoadLayer(jLing, lgJalanLingkungan, { color: '#475569', weight: 1.4, opacity: 0.72 });
}

// --- Load & Render Live SQLite Points ---
async function loadPoints() {
  const res = await fetch('/api/gis/points');
  state.pointsGeo = await res.json();
  renderFilteredPoints();
}

function renderFilteredPoints() {
  if (!state.pointsGeo) return;
  markerCluster.clearLayers();
  markerIndexById.clear();

  const q = (document.getElementById('gis-search-input').value || '').toLowerCase().trim();
  const filtered = state.pointsGeo.features.filter(ft => {
    const p = ft.properties;
    if (!state.activeCategories.has(p.kategori)) return false;
    if (state.selectedDesa !== 'all' && p.desa_slug !== state.selectedDesa) return false;
    if (q) {
      const hay = `${p.nama} ${p.jenis || ''} ${p.alamat || ''} ${p.desa}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const markers = filtered.map(ft => {
    const p = ft.properties;
    const [lon, lat] = ft.geometry.coordinates;
    const marker = L.marker([lat, lon], { icon: makeMarkerIcon(p.kategori, p.kategori_color) });
    marker._gisProps = p;
    marker.bindPopup(`
      <div class="gis-popup">
        <span class="badge badge-emerald" style="margin-bottom:6px">${esc(p.kategori_label || p.kategori)}</span>
        <h4>${esc(p.nama)}</h4>
        <div class="gis-popup-meta">
          <span><strong>Jenis:</strong> ${esc(p.jenis || '-')}</span>
          <span><strong>Desa:</strong> ${esc(p.desa)}</span>
          <span><strong>Alamat:</strong> ${esc(p.alamat || '-')}</span>
          ${p.npsn ? `<span><strong>NPSN:</strong> ${esc(p.npsn)} (${esc(p.status_sekolah || '')})</span>` : ''}
          ${p.telepon ? `<span><strong>Telepon:</strong> ${esc(p.telepon)}</span>` : ''}
          <span><strong>Status:</strong> ${esc(p.status_verifikasi)} • ${esc(p.sumber)}</span>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <a href="/desa/${esc(p.desa_slug)}" class="btn btn-outline btn-sm">Profil Desa ${esc(p.desa)}</a>
        </div>
      </div>
    `);
    markerIndexById.set(p.id, marker);
    return marker;
  });

  markerCluster.addLayers(markers);
  renderPoiList(filtered);
  updateBottomHud(state.activeLevel, map.getZoom());
}

function renderPoiList(features) {
  const listEl = document.getElementById('gis-poi-list');
  const sumEl = document.getElementById('poi-list-summary');
  sumEl.textContent = `Menampilkan ${fmtNum(features.length)} titik lokasi terfilter (klik untuk zoom Level 5)`;
  const slice = features.slice(0, 120);
  listEl.innerHTML = slice.map(ft => {
    const p = ft.properties;
    return `
      <div class="poi-list-item" data-poi-id="${esc(p.id)}">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:center">
          <strong style="font-size:13px;color:var(--primary-800)">${esc(p.nama)}</strong>
          <span class="badge" style="font-size:10.5px">${esc(p.desa)}</span>
        </div>
        <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px">${esc(p.kategori_label || p.kategori)} • ${esc(p.jenis || '-')}</div>
      </div>
    `;
  }).join('') + (features.length > 120 ? `<div style="font-size:12px;color:var(--text-light);text-align:center;padding:8px">Menampilkan 120 dari ${features.length} lokasi. Gunakan kotak pencarian untuk mempersempit.</div>` : '');

  listEl.querySelectorAll('.poi-list-item').forEach(el => {
    el.addEventListener('click', () => focusPointById(el.dataset.poiId));
  });
}

function focusPointById(id) {
  const marker = markerIndexById.get(id);
  if (!marker) return;
  const ll = marker.getLatLng();
  map.setView(ll, 18, { animate: true });
  setTimeout(() => {
    if (!map.hasLayer(markerCluster)) map.addLayer(markerCluster);
    markerCluster.zoomToShowLayer(marker, () => marker.openPopup());
  }, 420);
}

// --- Search Box Typeahead (Villages + Points) ---
function handleSearchInput() {
  const q = (document.getElementById('gis-search-input').value || '').trim().toLowerCase();
  const box = document.getElementById('gis-search-results');
  renderFilteredPoints();

  if (q.length < 2) {
    box.classList.remove('open');
    box.innerHTML = '';
    return;
  }

  const desaHits = state.villages
    .filter(v => v.nama.toLowerCase().includes(q))
    .slice(0, 5)
    .map(v => ({ type: 'desa', slug: v.slug, label: `Desa ${v.nama}`, sub: `${fmtNum(v.populasi)} jiwa • ${v.points_count} lokasi` }));

  const poiHits = (state.pointsGeo?.features || [])
    .filter(ft => {
      const p = ft.properties;
      return `${p.nama} ${p.jenis || ''} ${p.desa}`.toLowerCase().includes(q);
    })
    .slice(0, 12)
    .map(ft => ({
      type: 'poi',
      id: ft.properties.id,
      label: ft.properties.nama,
      sub: `${ft.properties.kategori_label || ft.properties.kategori} • Desa ${ft.properties.desa}`
    }));

  const combined = [...desaHits, ...poiHits];
  if (!combined.length) {
    box.innerHTML = `<div class="search-hit" style="color:var(--text-light)">Tidak ada hasil untuk "${esc(q)}"</div>`;
    box.classList.add('open');
    return;
  }

  box.innerHTML = combined.map(h => `
    <div class="search-hit" data-type="${h.type}" data-id="${esc(h.id || '')}" data-slug="${esc(h.slug || '')}">
      <strong style="color:var(--primary-800)">${esc(h.label)}</strong>
      <div style="font-size:11px;color:var(--text-muted)">${esc(h.sub)}</div>
    </div>
  `).join('');
  box.classList.add('open');

  box.querySelectorAll('.search-hit').forEach(el => {
    el.addEventListener('click', () => {
      box.classList.remove('open');
      if (el.dataset.type === 'desa') {
        zoomToDesa(el.dataset.slug, 14);
      } else {
        const hitFt = (state.pointsGeo?.features || []).find(f => f.properties.id === el.dataset.id);
        if (hitFt) {
          const p = hitFt.properties;
          if (state.selectedDesa !== 'all' && state.selectedDesa !== p.desa_slug) {
            state.selectedDesa = 'all';
            document.getElementById('gis-desa-filter').value = 'all';
            updateSelectedDesaLink();
          }
          if (!state.activeCategories.has(p.kategori)) {
            state.activeCategories.add(p.kategori);
            const chk = document.querySelector(`.cat-filter-chk[value="${p.kategori}"]`);
            if (chk) chk.checked = true;
          }
          renderFilteredPoints();
        }
        focusPointById(el.dataset.id);
      }
    });
  });
}

function zoomToDesa(slug, minZoomTarget = 14) {
  const bounds = desaBoundsMap.get(slug);
  if (!bounds) return;
  state.selectedDesa = slug;
  document.getElementById('gis-desa-filter').value = slug;
  updateSelectedDesaLink();
  renderFilteredPoints();
  map.fitBounds(bounds, { padding: [36, 36], maxZoom: Math.max(14, minZoomTarget) });
  if (minZoomTarget >= 15 && map.getZoom() < minZoomTarget) {
    map.setZoom(minZoomTarget);
  }
}

window.__zoomToDesa = zoomToDesa;
window.__zoomToLevel2 = () => {
  if (kecamatanBounds) map.fitBounds(kecamatanBounds, { padding: [20, 20] });
  map.setZoom(13);
};

function updateSelectedDesaLink() {
  const btn = document.getElementById('btn-open-desa-page');
  if (state.selectedDesa === 'all') {
    btn.style.display = 'none';
  } else {
    btn.style.display = 'inline-flex';
    btn.href = `/desa/${state.selectedDesa}`;
  }
}

function populateSideControls() {
  // Desa select
  const sel = document.getElementById('gis-desa-filter');
  state.villages.forEach(v => {
    const opt = document.createElement('option');
    opt.value = v.slug;
    opt.textContent = `Desa ${v.nama} (${v.points_count} titik)`;
    sel.appendChild(opt);
  });

  // Category checkboxes
  const catWrap = document.getElementById('gis-cat-filters');
  catWrap.innerHTML = state.categories.map(c => `
    <div class="layer-row">
      <label>
        <input type="checkbox" class="cat-filter-chk" value="${esc(c.key)}" checked />
        <span class="layer-swatch" style="background:${esc(c.color)}"></span>
        <span>${esc(c.label)}</span>
      </label>
      <span class="badge">${fmtNum(c.count)}</span>
    </div>
  `).join('');

  catWrap.querySelectorAll('.cat-filter-chk').forEach(chk => {
    chk.addEventListener('change', () => {
      if (chk.checked) state.activeCategories.add(chk.value);
      else state.activeCategories.delete(chk.value);
      renderFilteredPoints();
    });
  });

  // Build Legend Drawer content
  const leg = document.getElementById('legend-content');
  leg.innerHTML = `
    <div style="font-weight:700;margin-bottom:5px;color:var(--primary-800)">Batas &amp; Jaringan</div>
    <div style="display:grid;gap:4px;margin-bottom:10px">
      <div><span style="display:inline-block;width:16px;height:3px;background:#b91c1c;vertical-align:middle;margin-right:6px"></span> Jalan Provinsi (L3+)</div>
      <div><span style="display:inline-block;width:16px;height:3px;background:#d97706;vertical-align:middle;margin-right:6px"></span> Jalan Kabupaten (L3+)</div>
      <div><span style="display:inline-block;width:16px;height:3px;background:#0f766e;vertical-align:middle;margin-right:6px"></span> Jalan Desa (L4+)</div>
      <div><span style="display:inline-block;width:16px;height:2px;background:#475569;vertical-align:middle;margin-right:6px"></span> Jalan Lingkungan (L5)</div>
      <div><span style="display:inline-block;width:16px;height:3px;background:#0284c7;vertical-align:middle;margin-right:6px"></span> Sungai &amp; Irigasi (L3+)</div>
      <div><span style="display:inline-block;width:12px;height:12px;background:#94a3b8;border:1px solid #475569;vertical-align:middle;margin-right:6px"></span> Bangunan (L5)</div>
    </div>
    <div style="font-weight:700;margin-bottom:5px;color:var(--primary-800)">Kategori Titik Lokasi (Level 5)</div>
    <div style="display:grid;gap:4px">
      ${state.categories.map(c => `<div><span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:${esc(c.color)};vertical-align:middle;margin-right:6px"></span> ${esc(c.label)} (${c.count})</div>`).join('')}
    </div>
  `;
}

// --- Event Wiring ---
function wireUiEvents() {
  // Sidebar Tabs
  document.querySelectorAll('.gis-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.gis-tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const tgt = btn.dataset.tab;
      document.querySelectorAll('.gis-tab-pane').forEach(p => {
        p.style.display = p.id === `tab-${tgt}` ? 'block' : 'none';
      });
    });
  });

  document.getElementById('btn-toggle-sidebar').addEventListener('click', () => {
    document.getElementById('gis-sidebar').classList.toggle('collapsed');
    setTimeout(() => map.invalidateSize(), 260);
  });

  document.getElementById('gis-search-input').addEventListener('input', handleSearchInput);

  document.getElementById('gis-desa-filter').addEventListener('change', e => {
    state.selectedDesa = e.target.value;
    updateSelectedDesaLink();
    renderFilteredPoints();
    if (state.selectedDesa !== 'all') {
      zoomToDesa(state.selectedDesa, 14);
    }
  });

  document.getElementById('btn-zoom-selected-desa').addEventListener('click', () => {
    if (state.selectedDesa === 'all') {
      if (kecamatanBounds) map.fitBounds(kecamatanBounds, { padding: [24, 24], maxZoom: 12 });
    } else {
      zoomToDesa(state.selectedDesa, 15);
    }
  });

  document.getElementById('btn-toggle-all-cats').addEventListener('click', () => {
    const chks = [...document.querySelectorAll('.cat-filter-chk')];
    const allChecked = chks.every(c => c.checked);
    chks.forEach(c => {
      c.checked = !allChecked;
      if (!allChecked) state.activeCategories.add(c.value);
      else state.activeCategories.delete(c.value);
    });
    renderFilteredPoints();
  });

  // Level stepper & jump buttons
  const jumpToLevel = lvl => {
    const zoomTargets = { 1: 12, 2: 13, 3: 15, 4: 16, 5: 17 };
    if (lvl === 1 && kecamatanBounds) {
      map.fitBounds(kecamatanBounds, { padding: [20, 20], maxZoom: 12 });
      return;
    }
    if (lvl >= 3 && lvl <= 5 && state.selectedDesa === 'all' && map.getZoom() <= 13) {
      // Center sensibly when stepping straight to RW/RT/Detail without selecting a village
      const targetCenter = findDesaAtCenter(map.getCenter()) ? map.getCenter() : [-7.4038, 109.649];
      map.setView(targetCenter, zoomTargets[lvl]);
      return;
    }
    map.setZoom(zoomTargets[lvl]);
  };

  document.querySelectorAll('[data-level-btn]').forEach(btn => {
    btn.addEventListener('click', () => jumpToLevel(Number(btn.dataset.levelBtn)));
  });
  document.querySelectorAll('[data-jump-level]').forEach(btn => {
    btn.addEventListener('click', () => {
      const n = Number(String(btn.dataset.jumpLevel).replace('+', ''));
      jumpToLevel(n);
    });
  });

  document.getElementById('btn-reset-kecamatan').addEventListener('click', () => {
    state.selectedDesa = 'all';
    document.getElementById('gis-desa-filter').value = 'all';
    updateSelectedDesaLink();
    state.autoHierarchy = true;
    document.getElementById('chk-auto-hierarchy').checked = true;
    renderFilteredPoints();
    if (kecamatanBounds) map.fitBounds(kecamatanBounds, { padding: [20, 20], maxZoom: 12 });
  });

  document.getElementById('chk-auto-hierarchy').addEventListener('change', e => {
    state.autoHierarchy = e.target.checked;
    syncVisibilityByZoom();
  });

  document.querySelectorAll('input[name="basemap"]').forEach(radio => {
    radio.addEventListener('change', e => {
      const val = e.target.value;
      map.removeLayer(tileOsm);
      map.removeLayer(tileEsri);
      if (val === 'osm') tileOsm.addTo(map);
      if (val === 'esri') tileEsri.addTo(map);
    });
  });

  document.querySelectorAll('[data-layer]').forEach(chk => {
    chk.addEventListener('change', () => {
      state.layerEnabled[chk.dataset.layer] = chk.checked;
      syncVisibilityByZoom();
    });
  });

  document.getElementById('btn-legend').addEventListener('click', () => {
    document.getElementById('map-legend-box').classList.toggle('open');
  });
  document.getElementById('btn-close-legend').addEventListener('click', () => {
    document.getElementById('map-legend-box').classList.remove('open');
  });

  document.getElementById('btn-fullscreen').addEventListener('click', () => {
    const ws = document.getElementById('gis-workspace');
    if (!document.fullscreenElement) ws.requestFullscreen?.();
    else document.exitFullscreen?.();
  });

  map.on('zoomend moveend', () => {
    syncVisibilityByZoom();
  });
}

// --- Bootstrap ---
async function initMapPortal() {
  try {
    const [ov] = await Promise.all([
      fetch('/api/overview').then(r => r.json()),
      loadKecamatanLayerFirst()
    ]);
    state.villages = ov.villages || [];
    state.categories = ov.categories || [];
    populateSideControls();
    if (kecamatanBounds) {
      map.fitBounds(kecamatanBounds, { padding: [24, 24], maxZoom: 12 });
    }
    updateBottomHud(computeLevelFromZoom(map.getZoom()), map.getZoom());

    await loadBaseVectorLayers();
    await loadPoints();
    wireUiEvents();

    // Check URL deep links (?desa=slug, ?level=2..5, ?kategori=key)
    const params = new URLSearchParams(window.location.search);
    const reqDesa = params.get('desa');
    const reqLevel = Number(params.get('level'));
    const reqCat = params.get('kategori');

    if (reqCat && state.activeCategories.has(reqCat)) {
      state.activeCategories = new Set([reqCat]);
      document.querySelectorAll('.cat-filter-chk').forEach(c => {
        c.checked = c.value === reqCat;
      });
      renderFilteredPoints();
    }

    if (reqDesa && desaBoundsMap.has(reqDesa)) {
      zoomToDesa(reqDesa, reqLevel >= 2 && reqLevel <= 5 ? ({ 2: 13, 3: 15, 4: 16, 5: 17 })[reqLevel] : 14);
    } else if (reqLevel >= 2 && reqLevel <= 5) {
      const targetZoom = ({ 2: 13, 3: 15, 4: 16, 5: 17 })[reqLevel];
      if (reqLevel >= 3) map.setView([-7.4038, 109.649], targetZoom);
      else if (kecamatanBounds) { map.fitBounds(kecamatanBounds, { padding: [20, 20] }); map.setZoom(targetZoom); }
    } else if (kecamatanBounds) {
      // Strictly Level 1 on default open!
      map.fitBounds(kecamatanBounds, { padding: [24, 24], maxZoom: 12 });
    }

    if (reqCat && !reqDesa && !reqLevel) {
      map.setView([-7.402, 109.636], 17);
      showToast(`Filter kategori aktif: ${CATEGORY_META[reqCat]?.label || reqCat}`);
    }

    await syncVisibilityByZoom();
  } catch (err) {
    console.error(err);
    showToast('Gagal memuat sebagian data peta GIS.', true);
  }
}

initMapPortal();
