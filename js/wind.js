// Données météo : Open-Meteo (gratuit, non commercial, CC BY 4.0). Aucune clé API.
const FC = 'https://api.open-meteo.com/v1/forecast';
const MAR = 'https://marine-api.open-meteo.com/v1/marine';
const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const TTL = 2 * 3600e3; // 2 h de cache par appareil pour ménager le quota gratuit

const cget = k => { try { const v = JSON.parse(localStorage.getItem(k)); if (v && Date.now() - v.t < TTL) return v.d; } catch (e) {} return null; };
const cset = (k, d) => { try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), d })); } catch (e) { clearCache(); } };
export function clearCache() { try { Object.keys(localStorage).filter(k => k.startsWith('wx:')).forEach(k => localStorage.removeItem(k)); } catch (e) {} }

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Open-Meteo a répondu ' + r.status);
  const j = await r.json();
  if (j && j.error) throw new Error(j.reason || 'Erreur Open-Meteo');
  return Array.isArray(j) ? j : [j];
}
const norm = j => ({ off: j.utc_offset_seconds || 0, t: j.hourly.time, ws: j.hourly.wind_speed_10m, wg: j.hourly.wind_gusts_10m, wd: j.hourly.wind_direction_10m });

/** Prévisions horaires de vent pour une liste de spots [{key, lat, lon}], en nœuds. days ≤ 16. */
export async function forecast(spots, days = 7) {
  const out = {}, miss = [];
  for (const s of spots) { const c = cget(`wx:f${days}:${s.key}`); if (c) out[s.key] = c; else miss.push(s); }
  for (let i = 0; i < miss.length; i += 60) {
    const part = miss.slice(i, i + 60);
    const url = `${FC}?latitude=${part.map(s => s.lat.toFixed(3)).join(',')}&longitude=${part.map(s => s.lon.toFixed(3)).join(',')}` +
      `&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m&wind_speed_unit=kn&timeformat=unixtime&timezone=auto&forecast_days=${days}`;
    const arr = await getJSON(url);
    arr.forEach((j, k) => { const f = norm(j); out[part[k].key] = f; cset(`wx:f${days}:${part[k].key}`, f); });
  }
  return out;
}

/** Température de surface de la mer et hauteur des vagues (24 h à venir). null si indisponible (lac, rivière). */
export async function marine(s) {
  const k = `wx:m:${s.key}`; const c = cget(k); if (c !== null) return c;
  let d = null;
  try {
    const [j] = await getJSON(`${MAR}?latitude=${s.lat.toFixed(3)}&longitude=${s.lon.toFixed(3)}&hourly=sea_surface_temperature,wave_height&timeformat=unixtime&timezone=auto&forecast_days=2`);
    const now = Date.now() / 1000, h = j.hourly, idx = h.time.findIndex(t => t >= now - 1800);
    const i0 = idx < 0 ? 0 : idx, win = h.wave_height.slice(i0, i0 + 24).filter(v => v != null);
    const sst = h.sea_surface_temperature[i0];
    d = { sst: sst == null ? null : sst, wave: win.length ? Math.max(...win) : null };
  } catch (e) { d = { sst: null, wave: null, err: true }; }
  cset(k, d); return d;
}

/** Recherche de ville (géocodage Open-Meteo). */
export async function geocode(q) {
  const r = await fetch(`${GEO}?name=${encodeURIComponent(q)}&count=6&language=fr&format=json`);
  if (!r.ok) throw new Error('Recherche indisponible');
  const j = await r.json();
  return (j.results || []).map(x => ({ name: x.name, lat: x.latitude, lon: x.longitude, sub: [x.admin1, x.country].filter(Boolean).join(', ') }));
}

/* ---------- calculs ---------- */
export const DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
export const card = d => DIRS[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];
const adiff = (a, b) => { const d = Math.abs(((a - b) % 360 + 540) % 360 - 180); return d; };

/** Classe le vent par rapport à la plage. sea = direction de la plage vers le large (°). */
export function shore(from, sea) {
  if (sea == null || from == null) return null;
  const d = adiff(from, sea);
  if (d <= 30) return { k: 'on', t: 'onshore', c: 'warn' };
  if (d <= 70) return { k: 'sideon', t: 'side-on', c: 'ok' };
  if (d <= 110) return { k: 'side', t: 'side-shore', c: 'ok' };
  if (d <= 150) return { k: 'sideoff', t: 'side-off', c: 'warn' };
  return { k: 'off', t: 'offshore', c: 'bad' };
}
const circMean = arr => { let x = 0, y = 0; for (const d of arr) { x += Math.sin(d * Math.PI / 180); y += Math.cos(d * Math.PI / 180); } return arr.length ? (Math.atan2(x, y) * 180 / Math.PI + 360) % 360 : null; };

/** Heures navigables : 8 h–19 h locales, vent ≥ seuil, rafales ≤ 45 nœuds, pas offshore. */
export function hourOk(f, i, sea, thr) {
  const h = new Date((f.t[i] + f.off) * 1000).getUTCHours();
  if (h < 8 || h > 19) return false;
  const ws = f.ws[i], wg = f.wg[i];
  if (ws == null || ws < thr || (wg != null && wg > 45)) return false;
  const sh = shore(f.wd[i], sea);
  return !(sh && sh.k === 'off');
}

/** Résumé par jour local du spot. Option range = [dateDébut, dateFin] au format AAAA-MM-JJ. */
export function daily(f, sea, thr, range) {
  const days = new Map(), now = Date.now() / 1000 - 3600;
  for (let i = 0; i < f.t.length; i++) {
    if (f.t[i] < now) continue; // heures déjà passées
    const dt = new Date((f.t[i] + f.off) * 1000), key = dt.toISOString().slice(0, 10), h = dt.getUTCHours();
    if (range && (key < range[0] || key > range[1])) continue;
    if (!days.has(key)) days.set(key, { date: key, hours: 0, max: 0, gust: 0, dirs: [], win: null, run: null });
    const d = days.get(key);
    if (h >= 8 && h <= 19) {
      d.max = Math.max(d.max, f.ws[i] || 0); d.gust = Math.max(d.gust, f.wg[i] || 0);
      if ((f.ws[i] || 0) >= thr * 0.8) d.dirs.push(f.wd[i]);
    }
    if (hourOk(f, i, sea, thr)) {
      d.hours++;
      if (d.run && d.run.end === h - 1) d.run.end = h; else d.run = { start: h, end: h };
      if (!d.win || d.run.end - d.run.start > d.win.end - d.win.start) d.win = { ...d.run };
    }
  }
  return [...days.values()].map(d => ({ ...d, dir: circMean(d.dirs), sh: shore(circMean(d.dirs), sea) }));
}

/** Taille d'aile indicative (règle empirique : poids kg × 2,2 ÷ vent en nœuds). */
export const kiteSize = (kg, kn) => kn > 0 ? Math.max(5, Math.min(17, Math.round(kg * 2.2 / kn))) : null;

/** Combinaison conseillée selon la température de l'eau (indicatif). */
export function wetsuit(t) {
  if (t == null) return null;
  if (t >= 25) return 'Lycra ou short';
  if (t >= 22) return 'Top néoprène ou shorty';
  if (t >= 19) return '3/2 mm';
  if (t >= 16) return '4/3 mm';
  if (t >= 13) return '5/4 mm et chaussons';
  return '6/5 mm, chaussons, gants et cagoule';
}

export function distKm(a, b) {
  const R = 6371, r = Math.PI / 180, dl = (b.lat - a.lat) * r, dn = (b.lon - a.lon) * r;
  const x = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
