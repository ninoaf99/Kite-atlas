import { RAW } from './spots.js';
import * as W from './wind.js';

/* ---------- constantes & stockage ---------- */
const MS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
const MF = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const LV = { D: 'Débutant', I: 'Intermédiaire', C: 'Confirmé' };
const WT = { F: 'Flat', C: 'Clapot', V: 'Vagues' };
const C = { ideal: '#2fe6c0', ok: '#ffb03b', mid: '#7fb8ff', wait: '#8aa0ad' };
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { toast("Stockage plein : la sauvegarde a échoué"); } }
};
const slug = n => n.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const pad = n => String(n).padStart(2, '0');
const isoLocal = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const fmtDay = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }); };
const fmtDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }); };
const nf = (v, d = 0) => v == null ? '—' : Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d });

const prefs = Object.assign({ weight: 75, thr: 15 }, LS.get('ka:prefs', {}));
const favs = new Set(LS.get('ka:favs', []));
let sessions = LS.get('ka:sessions', []);
let recents = LS.get('ka:escales', []);

const spots = RAW.map(([n, c, lat, lon, m, l, w, sea]) => {
  const a = [...m].map(Number);
  return { key: slug(n), n, c, lat, lon, m: a, l, w, sea, ideal: a.filter(v => v === 2).length, sail: a.filter(v => v > 0).length };
});
const byKey = new Map(spots.map(s => [s.key, s]));

const TODAY = new Date();
const st = { mode: LS.get('ka:mode', 'season') === 'wind' ? 'wind' : 'season', mo: TODAY.getMonth(), day: 0, lv: 'all', only: false, fav: false, sel: null, panel: null, esc: null, form: null };
let FC = null, fcState = 'idle', fcErr = '';
const DAILY = new Map();
const desk = matchMedia('(min-width:900px)');

function toast(t) { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { e.hidden = true; }, 3200); }

/* ---------- logique de filtre ---------- */
const dayLabel = i => i === 0 ? "aujourd'hui" : i === 1 ? 'demain' : fmtDay(isoLocal(addDays(TODAY, i)));
function windScore(s) {
  const d = DAILY.get(s.key); if (!d) return null;
  if (st.day < 0) return d.filter(x => x.hours >= 2).length;
  const k = isoLocal(addDays(TODAY, st.day)), x = d.find(y => y.date === k); return x ? x.hours : 0;
}
function visible() {
  return spots.filter(s => {
    if (st.fav && !favs.has(s.key)) return false;
    if (st.lv !== 'all' && s.l !== st.lv) return false;
    if (st.mode === 'season') return st.mo >= 0 ? s.m[st.mo] >= (st.only ? 2 : 1) : (!st.only || s.ideal >= 6);
    if (fcState !== 'ready') return true;
    const v = windScore(s); if (v == null) return false;
    return st.day < 0 ? v >= (st.only ? 3 : 1) : v >= (st.only ? 4 : 1);
  });
}
function isTop(s) {
  if (st.mode === 'season') return st.mo >= 0 ? s.m[st.mo] === 2 : s.ideal >= 6;
  const v = windScore(s); return v != null && (st.day < 0 ? v >= 3 : v >= 4);
}
function color(s) {
  if (st.mode === 'season') return st.mo >= 0 ? (s.m[st.mo] === 2 ? C.ideal : C.ok) : (s.ideal >= 6 ? C.ideal : s.ideal >= 3 ? C.mid : C.ok);
  if (fcState !== 'ready') return C.wait;
  return isTop(s) ? C.ideal : C.ok;
}
const score = s => st.mode === 'season' ? (st.mo >= 0 ? s.m[st.mo] : s.ideal) : (windScore(s) ?? -1);

function computeDaily() {
  DAILY.clear(); if (!FC) return;
  for (const s of spots) if (FC[s.key]) DAILY.set(s.key, W.daily(FC[s.key], s.sea, prefs.thr));
}
async function loadForecasts() {
  if (fcState === 'loading') return;
  fcState = 'loading'; update();
  try { FC = await W.forecast(spots, 7); computeDaily(); fcState = 'ready'; }
  catch (e) { fcState = 'error'; fcErr = e.message || 'erreur réseau'; }
  update(); if (st.panel === 'spot') renderPanel();
}

/* ---------- barre ---------- */
function renderChips() {
  const items = st.mode === 'season'
    ? [[-1, "Toute l'année"], ...MS.map((t, i) => [i, t])]
    : [[-1, '7 jours'], ...Array.from({ length: 7 }, (_, i) => [i, i === 0 ? 'Auj.' : i === 1 ? 'Dem.' : fmtDay(isoLocal(addDays(TODAY, i)))])];
  const cur = st.mode === 'season' ? st.mo : st.day;
  $('chips').innerHTML = items.map(([v, t]) => `<button class="chip${st.mode === 'season' && v === TODAY.getMonth() ? ' now' : ''}" data-v="${v}" aria-pressed="${v === cur}">${t}</button>`).join('');
  const a = $('chips').querySelector('[aria-pressed=true]'); if (a) a.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}
$('lvl').innerHTML = [['all', 'Tous niveaux'], ['D', 'Débutant'], ['I', 'Interm.'], ['C', 'Confirmé']].map(([k, t]) => `<button data-l="${k}">${t}</button>`).join('');
$('chips').addEventListener('click', e => { const b = e.target.closest('.chip'); if (!b) return; if (st.mode === 'season') st.mo = +b.dataset.v; else st.day = +b.dataset.v; update(); renderChips(); });
$('lvl').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.lv = b.dataset.l; update(); });
$('only').addEventListener('click', () => { st.only = !st.only; update(); });
$('fav').addEventListener('click', () => { st.fav = !st.fav; update(); if (st.fav && !favs.size) toast('Aucun favori pour l’instant : ouvre un spot et touche « Favori »'); });
$('mode').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.dataset.mode === st.mode) return;
  st.mode = b.dataset.mode; LS.set('ka:mode', st.mode); renderChips(); update();
  if (st.mode === 'wind' && fcState !== 'ready') loadForecasts();
});
$('listBtn').addEventListener('click', () => st.panel === 'list' ? closePanel() : openPanel('list'));
document.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => st.panel === b.dataset.open ? closePanel() : openPanel(b.dataset.open)));
new ResizeObserver(() => document.documentElement.style.setProperty('--bh', $('bar').offsetHeight + 'px')).observe($('bar'));

function update() {
  document.querySelectorAll('#mode button').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === st.mode));
  document.querySelectorAll('#lvl button').forEach(b => b.setAttribute('aria-pressed', b.dataset.l === st.lv));
  $('only').setAttribute('aria-pressed', st.only); $('fav').setAttribute('aria-pressed', st.fav);
  $('onlyTxt').textContent = st.mode === 'season' ? (st.mo >= 0 ? 'Pleine saison uniquement' : 'Pleine saison ≥ 6 mois') : (st.day < 0 ? '3 jours ou plus' : '4 h ou plus');
  const v = visible(), top = v.filter(isTop).length;
  let cnt;
  if (st.mode === 'season') cnt = st.mo >= 0 ? `<b>${v.length}</b> spots ventés en ${MF[st.mo]} · <b>${top}</b> en pleine saison` : `<b>${v.length}</b> spots · <b>${top}</b> avec 6 mois ou plus de pleine saison`;
  else if (fcState === 'loading' || fcState === 'idle') cnt = 'Chargement des prévisions de vent…';
  else if (fcState === 'error') cnt = `Prévisions indisponibles (${esc(fcErr)}). Réessaie dans quelques minutes.`;
  else cnt = st.day < 0 ? `<b>${v.length}</b> spots navigables au moins un jour d’ici 7 jours · <b>${top}</b> avec 3 jours ou plus` : `<b>${v.length}</b> spots navigables ${dayLabel(st.day)} · <b>${top}</b> avec 4 h ou plus à ${prefs.thr} nœuds ou plus`;
  $('count').innerHTML = cnt;
  $('legend').innerHTML = st.mode === 'season'
    ? (st.mo >= 0 ? `<span style="--c:${C.ideal}">Pleine saison</span><span style="--c:${C.ok}">Navigable</span>` : `<span style="--c:${C.ideal}">≥ 6 mois idéaux</span><span style="--c:${C.mid}">3 à 5</span><span style="--c:${C.ok}">≤ 2</span>`)
    : (st.day < 0 ? `<span style="--c:${C.ideal}">3 jours ou plus</span><span style="--c:${C.ok}">1 à 2 jours</span>` : `<span style="--c:${C.ideal}">4 h ou plus</span><span style="--c:${C.ok}">1 à 3 h</span>`);
  shown = v;
  if (world) { world.htmlElementsData(st.esc ? [...v, st.esc] : v); paint(); }
  if (st.panel === 'list') renderPanel();
}

/* ---------- globe ---------- */
let world = null, shown = [];
const EOX_YEAR = 2025;
const IMG = 'https://cdn.jsdelivr.net/npm/three-globe@2.45.7/example/img/';
const tileUrl = (x, y, l) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-${EOX_YEAR}_3857/default/g/${l}/${y}/${x}.jpg`;
function marker(d) {
  const e = document.createElement('div');
  if (d.isCity) { e.className = 'city'; e.textContent = '✈'; return e; }
  e.className = 'mk'; e.setAttribute('role', 'button'); e.setAttribute('aria-label', d.n);
  e.innerHTML = '<div class="ic"></div><div class="chip"></div><span class="nm"></span>';
  e.querySelector('.nm').textContent = d.n;
  e.addEventListener('click', ev => { ev.stopPropagation(); select(d, false); });
  d.el = e; one(d); return e;
}
/* marqueurs : silhouette de kite (saison), flèche de vent (prévisions), étiquette chiffrée au zoom */
const KITE = (c, z) => `<svg viewBox="-16 -16 32 32" width="${z}" height="${z}"><path d="M-14 -1 Q0 -15 14 -1 Q7 -5 0 -4 Q-7 -5 -14 -1Z" fill="${c}" stroke="#04121d" stroke-width="1.3" stroke-linejoin="round"/><path d="M-13 -1 L0 13 L13 -1" fill="none" stroke="rgba(238,244,246,.8)" stroke-width="1"/><circle cx="0" cy="13" r="1.6" fill="rgba(238,244,246,.9)"/></svg>`;
const ARROW = (c, len, rot, z = 32) => `<svg viewBox="-16 -16 32 32" width="${z}" height="${z}" style="transform:rotate(${Math.round(rot)}deg)"><path d="M0 ${-len / 2} L${len * 0.3} ${len * 0.1} L0 0 L${-len * 0.3} ${len * 0.1}Z" fill="${c}" stroke="#04121d" stroke-width="1.1" stroke-linejoin="round"/><line x1="0" y1="0" x2="0" y2="${len / 2}" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/></svg>`;
function dayInfo(s) {
  const d = DAILY.get(s.key); if (!d) return null;
  if (st.day < 0) return [...d].sort((a, b) => b.hours - a.hours || b.max - a.max)[0] || null;
  const k = isoLocal(addDays(TODAY, st.day)); return d.find(y => y.date === k) || null;
}
function one(s) {
  if (!s.el) return;
  const c = color(s), top = isTop(s), short = esc(s.n.split(' (')[0]);
  let ic, chip;
  if (st.mode === 'wind' && fcState === 'ready') {
    const x = dayInfo(s), kn = x ? x.max : 0;
    if (x && x.dir != null) {
      const len = 12 + Math.min(kn, 35) / 35 * 17;
      ic = ARROW(c, len, x.dir + 180);
      chip = `${ARROW(c, 22, x.dir + 180, 16)}<b>${nf(kn)} nd</b>`;
    } else { ic = KITE(c, 18); chip = `<i style="background:${c}"></i><b>${nf(kn)} nd</b>`; }
  } else {
    ic = KITE(c, top ? 26 : 19);
    chip = `<i style="background:${c}"></i><b>${short}</b>`;
  }
  s.el.querySelector('.ic').innerHTML = ic; s.el.querySelector('.chip').innerHTML = chip;
  s.el.style.setProperty('--c', c);
  s.el.classList.toggle('top', top); s.el.classList.toggle('sel', st.sel === s); s.el.classList.toggle('fav', favs.has(s.key));
}
function paint() { for (const s of spots) one(s); }
function setAttr(zoomed) {
  $('attr').innerHTML = zoomed
    ? `Imagerie <a href="https://cloudless.eox.at" target="_blank" rel="noopener">EOxCloudless ${EOX_YEAR}</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data ${EOX_YEAR}) · Météo <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>`
    : `Imagerie NASA Blue Marble · Météo <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>`;
}
function rings() {
  const r = [];
  if (st.sel) r.push({ lat: st.sel.lat, lon: st.sel.lon, max: 3.2, sp: 2.2, rep: 1100 });
  if (st.esc) r.push({ lat: st.esc.lat, lon: st.esc.lon, max: st.esc.radius / 111.2, sp: st.esc.radius / 111.2, rep: 1800 });
  if (world) world.ringsData(r);
}
if (window.Globe) {
  const el = $('g');
  world = Globe({ animateIn: true })(el)
    .globeImageUrl(IMG + 'earth-blue-marble.jpg').bumpImageUrl(IMG + 'earth-topology.png').backgroundImageUrl(IMG + 'night-sky.png').backgroundColor('#02060b')
    .showAtmosphere(true).atmosphereColor('#7cc8ff').atmosphereAltitude(0.17)
    .globeTileEngineMaxLevel(15)
    .htmlLat('lat').htmlLng('lon').htmlAltitude(0)
    .htmlElement(d => d.el || marker(d))
    .htmlElementVisibilityModifier((e, v) => { e.style.opacity = v ? 1 : 0; e.style.pointerEvents = v ? 'auto' : 'none'; })
    .onGlobeClick(() => { if (st.panel === 'spot') closePanel(); })
    .ringLat('lat').ringLng('lon').ringAltitude(0.002).ringColor(() => t => `rgba(255,255,255,${0.9 * (1 - t)})`)
    .ringMaxRadius('max').ringPropagationSpeed('sp').ringRepeatPeriod('rep');
  world.onGlobeReady(() => { const l = $('load'); if (l) l.remove(); });
  const r = world.renderer(); r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const sun = world.lights().find(l => l.type === 'DirectionalLight'); if (sun) { sun.position.set(1, 0.6, 1.2); sun.intensity = Math.max(sun.intensity, 1.9); }
  const mat = world.globeMaterial(); mat.bumpScale = 12;
  const finish = () => {
    if (!mat.map || !mat.map.image) return setTimeout(finish, 150);
    const T = mat.map.constructor, an = r.capabilities.getMaxAnisotropy();
    mat.map.anisotropy = an; mat.map.needsUpdate = true;
    const img = new Image(); img.onload = () => { const sp = new T(img); sp.anisotropy = an; sp.needsUpdate = true; mat.specularMap = sp; mat.specular.set('#4f6b80'); mat.shininess = 24; mat.needsUpdate = true; }; img.crossOrigin = 'anonymous'; img.src = IMG + 'earth-water.png';
  };
  finish();
  const ctl = world.controls(), R = world.getGlobeRadius();
  ctl.minDistance = R * 1.0009; ctl.zoomSpeed = 0.9;
  ctl.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches; ctl.autoRotateSpeed = 0.35;
  el.addEventListener('pointerdown', () => { ctl.autoRotate = false; });
  let tiles = false, base = null;
  const findBase = () => { if (!base) world.scene().traverse(o => { if (!base && o.isMesh && o.material === mat) base = o; }); return base; };
  world.onZoom(p => {
    document.body.classList.toggle('near', p.altitude < 0.85);
    const want = tiles ? p.altitude < 1.3 : p.altitude < 1.1;
    if (want === tiles) return; tiles = want; setAttr(want);
    world.globeTileEngineUrl(want ? tileUrl : null);
    const fix = () => { const b = findBase(); if (b) { b.visible = true; b.scale.setScalar(want ? 0.9985 : 1); } };
    fix(); setTimeout(fix, 0); setTimeout(fix, 120);
  });
  world.pointOfView({ lat: 22, lng: -8, altitude: innerWidth < 600 ? 3.1 : 2.3 }, 0);
  new ResizeObserver(() => world.width(el.clientWidth).height(el.clientHeight)).observe(el);
} else { $('load').textContent = "Le globe 3D n'a pas pu se charger. La liste des spots reste disponible."; }
setAttr(false);

function fly(lat, lon, alt) { if (world) { world.controls().autoRotate = false; world.pointOfView({ lat, lng: lon, altitude: alt }, 900); } }
function select(s, doFly) {
  st.sel = s; paint(); rings();
  if (!s) { if (st.panel === 'spot') closePanel(); return; }
  if (doFly) fly(s.lat, s.lon, 1.2);
  if (world) world.controls().autoRotate = false;
  openPanel('spot');
}

/* ---------- panneau ---------- */
function openPanel(name) {
  if (name === 'spot' && st.panel && st.panel !== 'spot') st.back = st.panel;
  if (name !== 'spot') { st.back = null; if (st.sel) { st.sel = null; paint(); rings(); } }
  st.panel = name; if (name !== 'carnet') st.form = null;
  $('panel').hidden = false; renderPanel(); $('pbody').scrollTop = 0;
  document.querySelectorAll('[data-open]').forEach(b => b.setAttribute('aria-pressed', b.dataset.open === name));
}
function closePanel() {
  const was = st.panel;
  if (was === 'spot' && st.sel) { st.sel = null; paint(); rings(); }
  if (was === 'spot' && st.back) return openPanel(st.back);
  if (desk.matches && was !== 'list') return openPanel('list');
  st.panel = null; $('panel').hidden = true;
  document.querySelectorAll('[data-open]').forEach(b => b.setAttribute('aria-pressed', false));
}
$('pclose').addEventListener('click', closePanel);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && st.panel) closePanel(); });
function renderPanel() {
  const r = { list: listView, spot: spotView, escale: escaleView, carnet: carnetView, settings: settingsView }[st.panel];
  $('pbody').onclick = null;
  if (r) r();
}

/* liste */
function listView() {
  const v = [...shown].sort((a, b) => score(b) - score(a) || a.n.localeCompare(b.n, 'fr'));
  $('ptitle').textContent = st.mode === 'season' ? (st.mo >= 0 ? `Spots en ${MF[st.mo]}` : "Spots, toute l'année") : (st.day < 0 ? 'Vent sur 7 jours' : `Vent ${dayLabel(st.day)}`);
  const side = s => {
    if (st.mode === 'season') return esc(s.c);
    const v = windScore(s); if (v == null) return '…';
    return st.day < 0 ? `${v} j navigable${v > 1 ? 's' : ''}` : `${v} h`;
  };
  $('pbody').innerHTML = `<div class="items">${v.length ? v.map(s => `<button data-k="${s.key}"><i style="--c:${color(s)}"></i><span>${esc(s.n)}${favs.has(s.key) ? ' <b class="st">★</b>' : ''}</span><small>${side(s)}</small></button>`).join('') : '<p class="muted">Aucun spot ne correspond à ces filtres.</p>'}</div>
  <p class="note">Saisons indicatives, établies d’après les régimes de vent dominants. Vérifie les prévisions avant de partir.</p>`;
  $('pbody').querySelector('.items').onclick = e => { const b = e.target.closest('button[data-k]'); if (b) select(byKey.get(b.dataset.k), true); };
}

/* fiche spot */
function seasonText(m, v) {
  if (m.every(x => x >= v)) return "toute l'année";
  const out = [];
  for (let i = 0; i < 12; i++) if (m[i] >= v && m[(i + 11) % 12] < v) { let j = i; while (m[(j + 1) % 12] >= v) j = (j + 1) % 12; out.push(i === j ? MF[i] : `${MF[i]} → ${MF[j]}`); }
  return out.length ? out.join(' et ') : '—';
}
const arrow = (from, col = '#eef4f6') => from == null ? '' : `<svg class="arr" viewBox="0 0 16 16" style="transform:rotate(${from + 180}deg)"><path d="M8 1.5 12.5 13 8 10.3 3.5 13z" fill="${col}"/></svg>`;
function spotView() {
  const s = st.sel; if (!s) return closePanel();
  $('ptitle').textContent = s.n;
  const ss = sessions.filter(x => x.spot === s.key).sort((a, b) => b.date.localeCompare(a.date));
  $('pbody').innerHTML = `<p class="sub">${esc(s.c)} · ${LV[s.l]} · ${[...s.w].map(k => WT[k]).join(' · ')}</p>
  <div class="acts"><button class="btn fav" data-act="fav" aria-pressed="${favs.has(s.key)}">★ Favori</button><button class="btn" data-act="sess">+ Session</button><a class="btn" href="https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lon}" target="_blank" rel="noopener">Carte ↗</a></div>
  <div class="sec"><h3>Vent sur 7 jours</h3><div id="spWind"><p class="skel">Chargement des prévisions…</p></div></div>
  <div class="sec"><h3>Conditions et matériel</h3><div id="spCond"><p class="skel">Chargement…</p></div></div>
  <div class="sec"><h3>Saison</h3>
    <div class="cal">${s.m.map((v, i) => `<div class="v${v}${i === TODAY.getMonth() ? ' cur' : ''}" title="${MF[i]}"></div>`).join('')}</div>
    <div class="calm">${MS.map(t => `<span>${t[0]}</span>`).join('')}</div>
    <dl class="facts" style="margin-top:10px"><dt>Pleine saison</dt><dd>${seasonText(s.m, 2)}</dd><dt>Navigable</dt><dd>${s.sail === 12 ? "toute l'année" : s.sail + ' mois sur 12'}</dd></dl>
    <p class="note">Saison estimée d’après les régimes de vent dominants, pas d’après des statistiques mesurées.</p></div>
  <div class="sec"><h3>Le spot</h3><dl class="facts">
    <dt>Plage tournée vers</dt><dd>${s.sea == null ? 'non calculée (lac, rivière ou double côte)' : `${W.card(s.sea)} (${s.sea}°), estimation`}</dd>
    <dt>Niveau conseillé</dt><dd>${LV[s.l]}</dd><dt>Plan d’eau</dt><dd>${[...s.w].map(k => WT[k]).join(' · ')}</dd>
    <dt>Coordonnées</dt><dd>${s.lat.toFixed(3)}°, ${s.lon.toFixed(3)}°</dd></dl>
    <p class="note"><a href="https://www.windfinder.com/search?query=${encodeURIComponent(s.n.split(' (')[0])}" target="_blank" rel="noopener">Statistiques de vent sur Windfinder ↗</a></p></div>
  ${ss.length ? `<div class="sec"><h3>Tes sessions ici (${ss.length})</h3>${ss.slice(0, 5).map(sessRow).join('')}</div>` : ''}`;
  $('pbody').querySelector('.acts').onclick = e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'fav') { favs.has(s.key) ? favs.delete(s.key) : favs.add(s.key); LS.set('ka:favs', [...favs]); b.setAttribute('aria-pressed', favs.has(s.key)); paint(); if (st.fav) update(); }
    if (b.dataset.act === 'sess') { st.form = newSession(s.key); openCarnetForm(); }
  };
  fillSpot(s);
}
async function fillSpot(s) {
  let f = FC && FC[s.key];
  const pm = W.marine(s);
  try { if (!f) f = (await W.forecast([s], 7))[s.key]; }
  catch (e) { if (st.sel === s) $('spWind').innerHTML = `<p class="skel">Prévisions indisponibles (${esc(e.message)}).</p>`; f = null; }
  if (st.sel !== s || st.panel !== 'spot') return;
  const days = f ? W.daily(f, s.sea, prefs.thr).slice(0, 7) : [];
  if (f) {
    const best = [...days].sort((a, b) => b.hours - a.hours || b.max - a.max)[0];
    $('spWind').innerHTML = `${best && best.hours ? `<p style="margin:0 0 6px">Meilleur jour : <b>${fmtDay(best.date)}</b>, ${best.hours} h navigables${best.win ? ` (${best.win.start}–${best.win.end + 1} h)` : ''}, jusqu’à ${nf(best.max)} nœuds${best.sh ? ` ${best.sh.t}` : ''}.</p>` : `<p style="margin:0 0 6px">Pas de créneau à ${prefs.thr} nœuds ou plus dans les 7 jours.</p>`}
      <div class="fig" id="chart"></div>
      <table class="days"><tbody>${days.map(d => `<tr><td>${fmtDay(d.date)}</td><td>${arrow(d.dir)}${d.dir == null ? '—' : W.card(d.dir)}</td><td>${nf(d.max)} <span class="muted">(${nf(d.gust)})</span> nd</td><td>${d.sh ? `<span class="badge ${d.sh.c}">${d.sh.t}</span>` : ''}</td><td class="k" style="color:${d.hours >= 4 ? C.ideal : d.hours ? C.ok : 'var(--dim)'}">${d.hours ? d.hours + ' h' : '—'}</td></tr>`).join('')}</tbody></table>
      <p class="note">Vent moyen max entre 8 h et 19 h (rafales), heure locale du spot. Navigable = ${prefs.thr} nœuds ou plus, rafales ≤ 45 nœuds, pas offshore.</p>`;
    const fig = $('chart'); drawChart(fig, f, s, days);
    if (drawChart.ro) drawChart.ro.disconnect();
    drawChart.ro = new ResizeObserver(() => drawChart(fig, f, s, days)); drawChart.ro.observe(fig);
  }
  const m = await pm;
  if (st.sel !== s || st.panel !== 'spot') return;
  const best = days.length ? [...days].sort((a, b) => b.hours - a.hours || b.max - a.max)[0] : null;
  let kn = null;
  if (best && best.hours && f) { const v = []; for (let i = 0; i < f.t.length; i++) if (new Date((f.t[i] + f.off) * 1000).toISOString().slice(0, 10) === best.date && W.hourOk(f, i, s.sea, prefs.thr)) v.push(f.ws[i]); kn = v.reduce((a, b) => a + b, 0) / v.length; }
  const kite = W.kiteSize(prefs.weight, kn), suit = W.wetsuit(m.sst);
  const al = [], ds = arr => arr.map(d => fmtDay(d.date)).join(', ');
  const off = days.filter(d => d.sh && d.sh.k === 'off' && d.max >= prefs.thr), soff = days.filter(d => d.sh && d.sh.k === 'sideoff' && d.max >= prefs.thr);
  const gus = days.filter(d => d.gust >= 35 || (d.max >= 10 && d.gust - d.max >= 14));
  if (off.length) al.push(['', `Offshore ${ds(off)} : le vent pousse vers le large. Ne navigue pas sans bateau de sécurité.`]);
  if (soff.length) al.push(['w', `Side-off ${ds(soff)} : dérive vers le large possible.`]);
  if (gus.length) al.push(['w', `Vent irrégulier ${ds(gus)} : rafales jusqu’à ${nf(Math.max(...gus.map(d => d.gust)))} nœuds.`]);
  if (m.wave != null && m.wave >= 2) al.push(['w', `Vagues jusqu’à ${nf(m.wave, 1)} m dans les 24 h.`]);
  if (m.sst != null && m.sst < 14) al.push(['w', `Eau froide (${nf(m.sst, 1)} °C) : risque d’hypothermie en cas de longue nage.`]);
  $('spCond').innerHTML = `<div class="kpis">
      <div><span class="big">${m.sst == null ? '—' : nf(m.sst, 1) + '°'}</span><small>Eau en surface</small></div>
      <div><span class="big">${m.wave == null ? '—' : nf(m.wave, 1) + ' m'}</span><small>Vagues max 24 h</small></div>
      <div><span class="big">${kite ? kite + ' m²' : '—'}</span><small>Aile pour ${prefs.weight} kg${kn ? `, ${nf(kn)} nd` : ''}</small></div></div>
    ${suit ? `<p style="margin:10px 0 0">Tenue conseillée : <b>${suit}</b></p>` : `<p class="note">Température de l’eau indisponible ici (lac, rivière ou lagune hors du modèle marin).</p>`}
    <p class="note">Aile : règle empirique poids × 2,2 ÷ vent en nœuds, à ajuster selon ta planche et ton niveau. Poids modifiable dans les réglages.</p>
    <h3 style="margin-top:14px">Points d’attention</h3>
    ${al.length ? `<ul class="alerts">${al.slice(0, 6).map(([c, t]) => `<li class="${c}">${esc(t)}</li>`).join('')}</ul>` : '<p class="muted" style="margin:0">Rien de particulier dans les prévisions.</p>'}
    <p class="note">Les prévisions ne voient ni les récifs, ni les courants, ni les zones interdites : renseigne-toi auprès d’une école locale.</p>`;
}
function drawChart(el, f, s, days) {
  const Wd = el.clientWidth, H = el.clientHeight; if (!Wd) return;
  const pl = 26, pb = 20, pt = 8, n = f.t.length, max = Math.max(30, Math.ceil(Math.max(...f.wg.filter(v => v != null)) / 5) * 5);
  const x = i => pl + i * (Wd - pl - 4) / (n - 1), y = v => H - pb - (v / max) * (H - pb - pt), bw = (Wd - pl - 4) / (n - 1);
  let g = '';
  for (let v = 0; v <= max; v += 10) g += `<line x1="${pl}" x2="${Wd - 4}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(255,255,255,.08)"/><text x="${pl - 5}" y="${y(v) + 4}" fill="#9fb3bf" font-size="11" text-anchor="end">${v}</text>`;
  for (let i = 0; i < n; i++) if (W.hourOk(f, i, s.sea, prefs.thr)) g += `<rect x="${x(i) - bw / 2}" y="${pt}" width="${bw + 0.5}" height="${H - pb - pt}" fill="rgba(47,230,192,.16)"/>`;
  let di = 0;
  for (let i = 0; i < n; i++) {
    const h = new Date((f.t[i] + f.off) * 1000).getUTCHours();
    if (h === 0 && i > 0) g += `<line x1="${x(i)}" x2="${x(i)}" y1="${pt}" y2="${H - pb}" stroke="rgba(255,255,255,.14)"/>`;
    if (h === 12 && days[di]) { g += `<text x="${x(i)}" y="${H - 5}" fill="#9fb3bf" font-size="11" text-anchor="middle">${Wd < 380 ? fmtDay(days[di].date).split(' ')[1] : esc(fmtDay(days[di].date))}</text>`; di++; }
  }
  g += `<line x1="${pl}" x2="${Wd - 4}" y1="${y(prefs.thr)}" y2="${y(prefs.thr)}" stroke="#ffb03b" stroke-dasharray="4 4"/>`;
  const line = arr => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v || 0).toFixed(1)}`).join('');
  g += `<path d="${line(f.wg)}" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1"/><path d="${line(f.ws)}" fill="none" stroke="#2fe6c0" stroke-width="2"/>`;
  el.innerHTML = `<svg viewBox="0 0 ${Wd} ${H}" role="img" aria-label="Vent et rafales sur 7 jours, en nœuds">${g}</svg>`;
}

/* escale */
function escaleView() {
  $('ptitle').textContent = 'Mode escale';
  const a = st.escA || isoLocal(TODAY), b = st.escB || isoLocal(addDays(TODAY, 2)), r = st.escR || 150;
  $('pbody').innerHTML = `<p class="sub">Entre ta ville d’escale et tes dates : je cherche les spots proches, de saison, avec la prévision si l’escale est dans les 16 jours.</p>
  <form class="f" id="escForm" autocomplete="off">
    <label>Ville d’escale<input id="escQ" placeholder="Ex. Fortaleza, Cancún, Le Cap" value="${esc(st.esc ? st.esc.name : '')}"></label>
    <div class="sug" id="escSug"></div>
    <div class="two"><label>Arrivée<input type="date" id="escA" value="${a}"></label><label>Départ<input type="date" id="escB" value="${b}"></label></div>
    <label>Rayon de recherche<select id="escR">${[50, 100, 150, 250, 400].map(v => `<option value="${v}"${v === r ? ' selected' : ''}>${v} km</option>`).join('')}</select></label>
  </form>
  ${recents.length ? `<div class="sec" style="margin-top:12px;padding-top:10px"><p class="note" style="margin:0 0 6px">Escales récentes</p><div class="recent">${recents.map((c, i) => `<button class="btn" data-ri="${i}">${esc(c.name)}</button>`).join('')}</div></div>` : ''}
  ${st.esc ? '<div class="acts" style="margin-top:10px"><button class="btn" id="escClr">Retirer l’escale du globe</button></div>' : ''}
  <div id="escRes"></div>`;
  if ($('escClr')) $('escClr').onclick = () => { st.esc = null; rings(); update(); renderPanel(); };
  const q = $('escQ'); let tmo = null, seq = 0;
  q.addEventListener('input', () => {
    clearTimeout(tmo); const v = q.value.trim(); if (v.length < 2) { $('escSug').innerHTML = ''; return; }
    tmo = setTimeout(async () => {
      const my = ++seq;
      try {
        const res = await W.geocode(v); if (my !== seq) return;
        $('escSug').innerHTML = res.length ? res.map((c, i) => `<button type="button" data-i="${i}">${esc(c.name)} <small>${esc(c.sub)}</small></button>`).join('') : '<p class="note">Aucune ville trouvée.</p>';
        $('escSug').onclick = e => { const bt = e.target.closest('button'); if (!bt) return; pickCity(res[+bt.dataset.i]); };
      } catch (e) { $('escSug').innerHTML = `<p class="note">${esc(e.message)}</p>`; }
    }, 350);
  });
  $('escForm').addEventListener('submit', e => e.preventDefault());
  ['escA', 'escB', 'escR'].forEach(id => $(id).addEventListener('change', () => { st.escA = $('escA').value; st.escB = $('escB').value; st.escR = +$('escR').value; if (st.esc) runEscale(); }));
  $('pbody').querySelectorAll('[data-ri]').forEach(bt => bt.addEventListener('click', () => pickCity(recents[+bt.dataset.ri])));
  if (st.esc) runEscale();
}
function pickCity(c) {
  st.esc = { name: c.name, sub: c.sub, lat: c.lat, lon: c.lon, isCity: true, radius: st.escR || 150 };
  recents = [c, ...recents.filter(x => x.name !== c.name || x.sub !== c.sub)].slice(0, 6); LS.set('ka:escales', recents);
  $('escQ').value = c.name; $('escSug').innerHTML = ''; runEscale();
}
async function runEscale() {
  const e = st.esc; if (!e) return;
  const A = $('escA').value || isoLocal(TODAY), B = $('escB').value < A ? A : ($('escB').value || A), R = +$('escR').value;
  e.radius = R; st.escA = A; st.escB = B; st.escR = R;
  if (world) { world.htmlElementsData([...shown, e]); rings(); fly(e.lat, e.lon, Math.min(2.2, Math.max(0.35, R / 900 + 0.25))); }
  const mo = +A.slice(5, 7) - 1;
  const all = spots.map(s => ({ s, d: W.distKm(e, s) })).sort((a, b) => a.d - b.d);
  const near = all.filter(x => x.d <= R).slice(0, 12), list = near.length ? near : all.slice(0, 3);
  const horizon = isoLocal(addDays(TODAY, 15)), fc = A <= horizon;
  const row = ({ s, d }, info) => `<button data-k="${s.key}"><i style="--c:${s.m[mo] === 2 ? C.ideal : s.m[mo] ? C.ok : '#5d6b75'}"></i><span>${esc(s.n)}<br><small style="text-align:left;display:block">${info}</small></span><small>${nf(d)} km</small></button>`;
  const seasonInfo = s => s.m[mo] === 2 ? `Pleine saison en ${MF[mo]}` : s.m[mo] ? `Navigable en ${MF[mo]}` : `Hors saison en ${MF[mo]}`;
  const head = near.length ? `<b>${near.length}</b> spot${near.length > 1 ? 's' : ''} à moins de ${R} km de ${esc(e.name)}` : `Aucun spot de la liste à moins de ${R} km de ${esc(e.name)}. Les plus proches :`;
  const paintRes = info => {
    $('escRes').innerHTML = `<div class="sec"><p style="margin:0 0 8px">${head}</p><div class="items">${list.map(x => row(x, info(x.s))).join('')}</div>
    <p class="note">${fc ? `Prévision de vent pour la période du ${fmtDate(A)} au ${fmtDate(B > horizon ? horizon : B)}, entre 8 h et 19 h.` : 'Ton escale est à plus de 16 jours : la prévision s’affichera à l’approche. En attendant, la saison sert de repère.'}</p></div>`;
    $('escRes').querySelector('.items').onclick = ev => { const bt = ev.target.closest('button[data-k]'); if (bt) select(byKey.get(bt.dataset.k), true); };
  };
  paintRes(s => seasonInfo(s) + (fc ? ' · prévision…' : ''));
  if (!fc) return;
  try {
    const f = await W.forecast(list.map(x => x.s), 16);
    if (st.esc !== e || st.panel !== 'escale') return;
    paintRes(s => {
      const ds = W.daily(f[s.key], s.sea, prefs.thr, [A, B]), h = ds.reduce((a, d) => a + d.hours, 0);
      const b = [...ds].sort((a, c) => c.hours - a.hours || c.max - a.max)[0];
      return h ? `<b style="color:${C.ideal}">${h} h navigables</b> · meilleur : ${fmtDay(b.date)}${b.win ? ` ${b.win.start}–${b.win.end + 1} h` : ''}, ${nf(b.max)} nd` : `Pas de vent à ${prefs.thr} nœuds prévu · ${seasonInfo(s).toLowerCase()}`;
    });
  } catch (err) { paintRes(s => seasonInfo(s) + ' · prévision indisponible'); }
}

/* carnet */
const newSession = key => ({ id: 'x' + Date.now().toString(36), spot: key || '', date: isoLocal(TODAY), dur: 2, wind: '', kite: '', board: '', rating: 0, note: '' });
const sessRow = x => { const s = byKey.get(x.spot); return `<div class="sess"><b>${esc(s ? s.n : x.spot)}</b> · ${fmtDate(x.date)}${x.rating ? ' · ' + '★'.repeat(x.rating) : ''}<p>${[x.dur && nf(x.dur, x.dur % 1 ? 1 : 0) + ' h', x.wind && x.wind + ' nd', x.kite && x.kite + ' m²', x.board].filter(Boolean).map(esc).join(' · ')}${x.note ? '<br>' + esc(x.note) : ''}</p></div>`; };
function openCarnetForm() { st.panel = 'carnet'; $('panel').hidden = false; document.querySelectorAll('[data-open]').forEach(b => b.setAttribute('aria-pressed', b.dataset.open === 'carnet')); if (st.sel) { st.sel = null; paint(); rings(); } renderPanel(); $('pbody').scrollTop = 0; }
function carnetView() {
  if (st.form) return formView();
  $('ptitle').textContent = 'Carnet de sessions';
  const list = [...sessions].sort((a, b) => b.date.localeCompare(a.date));
  const hrs = sessions.reduce((a, x) => a + (+x.dur || 0), 0);
  const cnt = {}; sessions.forEach(x => { cnt[x.spot] = (cnt[x.spot] || 0) + 1; });
  const fav = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
  $('pbody').innerHTML = `<div class="kpis"><div><span class="big">${sessions.length}</span><small>Sessions</small></div><div><span class="big">${nf(hrs, hrs % 1 ? 1 : 0)}</span><small>Heures</small></div><div><span class="big" style="font-size:20px">${fav ? esc((byKey.get(fav[0]) || { n: fav[0] }).n.split(' (')[0]) : '—'}</span><small>Spot le plus ridé</small></div></div>
  <div class="acts" style="margin-top:12px"><button class="btn pri" data-a="new">+ Nouvelle session</button><button class="btn" data-a="exp">Exporter</button><button class="btn" data-a="imp">Importer</button><input type="file" id="impF" accept="application/json" hidden></div>
  <p class="note">Tes sessions restent sur cet appareil. Exporte-les de temps en temps pour les garder ou les passer sur un autre téléphone.</p>
  <div class="sec">${list.length ? list.map(x => sessRow(x).replace('</div>', `<div class="acts"><button class="btn" data-e="${x.id}">Modifier</button><button class="btn danger" data-d="${x.id}">Supprimer</button></div></div>`)).join('') : '<p class="muted">Aucune session pour l’instant.</p>'}</div>`;
  $('pbody').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.a === 'new') { st.form = newSession(st.lastSpot); renderPanel(); }
    if (b.dataset.a === 'exp') exportSessions();
    if (b.dataset.a === 'imp') $('impF').click();
    if (b.dataset.e) { st.form = { ...sessions.find(x => x.id === b.dataset.e) }; renderPanel(); }
    if (b.dataset.d) {
      if (b.dataset.confirm) { sessions = sessions.filter(x => x.id !== b.dataset.d); LS.set('ka:sessions', sessions); renderPanel(); toast('Session supprimée'); }
      else { b.dataset.confirm = '1'; b.textContent = 'Confirmer la suppression'; }
    }
  };
  $('impF').onchange = async () => {
    const file = $('impF').files[0]; if (!file) return;
    try {
      const arr = JSON.parse(await file.text()); if (!Array.isArray(arr)) throw new Error();
      const ids = new Set(sessions.map(x => x.id)); let n = 0;
      for (const x of arr) if (x && x.id && x.date && !ids.has(x.id)) { sessions.push({ ...newSession(), ...x, id: String(x.id), date: String(x.date).slice(0, 10) }); n++; }
      LS.set('ka:sessions', sessions); renderPanel(); toast(`${n} session${n > 1 ? 's' : ''} importée${n > 1 ? 's' : ''}`);
    } catch (e) { toast('Fichier non reconnu'); }
  };
}
function exportSessions() {
  const blob = new Blob([JSON.stringify(sessions, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `kite-atlas-sessions-${isoLocal(TODAY)}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function formView() {
  const x = st.form, isNew = !sessions.some(s => s.id === x.id);
  $('ptitle').textContent = isNew ? 'Nouvelle session' : 'Modifier la session';
  const opts = [...spots].sort((a, b) => a.n.localeCompare(b.n, 'fr')).map(s => `<option value="${s.key}"${s.key === x.spot ? ' selected' : ''}>${esc(s.n)}</option>`).join('');
  $('pbody').innerHTML = `<form class="f" id="sf">
    <label>Spot<select name="spot" required><option value="">Choisir…</option>${opts}</select></label>
    <div class="two"><label>Date<input type="date" name="date" value="${esc(x.date)}" required></label><label>Durée (h)<input type="number" name="dur" min="0" max="24" step="0.5" inputmode="decimal" value="${esc(x.dur)}"></label></div>
    <div class="two"><label>Vent moyen (nœuds)<input type="number" name="wind" min="0" max="80" inputmode="numeric" value="${esc(x.wind)}"></label><label>Aile (m²)<input type="number" name="kite" min="1" max="25" step="0.5" inputmode="decimal" value="${esc(x.kite)}"></label></div>
    <label>Planche<input name="board" placeholder="Ex. twin-tip 136, foil 85 l" value="${esc(x.board)}"></label>
    <div><span class="muted" style="font-size:14px">Note</span><div class="stars" id="stars">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-r="${i}" class="${i <= x.rating ? 'on' : ''}" aria-label="${i} sur 5">★</button>`).join('')}</div></div>
    <label>Commentaire<textarea name="note" placeholder="Conditions, figures, sensations…">${esc(x.note)}</textarea></label>
    <div class="acts"><button class="btn pri" type="submit">Enregistrer</button><button class="btn" type="button" id="sfCancel">Annuler</button></div></form>`;
  $('stars').onclick = e => { const b = e.target.closest('button'); if (!b) return; x.rating = +b.dataset.r === x.rating ? 0 : +b.dataset.r; $('stars').querySelectorAll('button').forEach(s => s.classList.toggle('on', +s.dataset.r <= x.rating)); };
  $('sfCancel').onclick = () => { st.form = null; renderPanel(); };
  $('sf').onsubmit = e => {
    e.preventDefault(); const fd = new FormData(e.target);
    const v = { ...x, spot: fd.get('spot'), date: fd.get('date'), dur: +fd.get('dur') || 0, wind: fd.get('wind'), kite: fd.get('kite'), board: String(fd.get('board')).trim(), note: String(fd.get('note')).trim() };
    if (!v.spot || !v.date) return toast('Choisis un spot et une date');
    sessions = isNew ? [...sessions, v] : sessions.map(s => s.id === v.id ? v : s);
    st.lastSpot = v.spot; LS.set('ka:sessions', sessions); st.form = null; renderPanel(); toast('Session enregistrée');
  };
}

/* réglages */
function settingsView() {
  $('ptitle').textContent = 'Réglages';
  $('pbody').innerHTML = `<form class="f" id="pf">
    <label>Ton poids (kg), pour la taille d’aile<input type="number" name="weight" min="30" max="150" inputmode="numeric" value="${prefs.weight}"></label>
    <label>Vent minimum pour naviguer : <b id="thrV" style="color:var(--ink)">${prefs.thr} nœuds</b><input type="range" name="thr" min="10" max="25" step="1" value="${prefs.thr}"></label>
  </form>
  <div class="acts" style="margin-top:12px"><button class="btn" id="clr">Effacer le cache météo</button></div>
  <div class="sec"><h3>Sources et licences</h3>
  <p class="note" style="font-size:14px">Prévisions, température de l’eau, vagues et recherche de villes : <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a> (données CC BY 4.0, usage non commercial).<br>
  Imagerie au zoom : <a href="https://cloudless.eox.at" target="_blank" rel="noopener">EOxCloudless ${EOX_YEAR}</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data ${EOX_YEAR}), licence CC BY-NC-SA 4.0.<br>
  Globe vu de loin : NASA Blue Marble (domaine public).<br>
  Orientation des plages : calculée depuis les côtes <a href="https://www.naturalearthdata.com" target="_blank" rel="noopener">Natural Earth</a> (domaine public).<br>
  Saisons : estimations à partir des régimes de vent dominants, à vérifier avant de réserver.<br>
  App personnelle et gratuite, sans publicité ni collecte de données : tes réglages, favoris et sessions restent sur ton appareil.</p></div>`;
  $('pf').addEventListener('input', e => {
    const fd = new FormData($('pf')); prefs.weight = Math.min(150, Math.max(30, +fd.get('weight') || 75)); prefs.thr = +fd.get('thr');
    $('thrV').textContent = prefs.thr + ' nœuds'; LS.set('ka:prefs', prefs);
    if (e.target.name === 'thr') { computeDaily(); update(); }
  });
  $('clr').onclick = () => { W.clearCache(); FC = null; fcState = 'idle'; DAILY.clear(); toast('Cache effacé'); if (st.mode === 'wind') loadForecasts(); };
}

/* ---------- démarrage ---------- */
renderChips(); update();
if (st.mode === 'wind') loadForecasts();
if (desk.matches) openPanel('list');
desk.addEventListener('change', () => { if (desk.matches && !st.panel) openPanel('list'); });
