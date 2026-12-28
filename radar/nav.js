// Search and directions. Pure functions first, the one network call last.
const plain = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/["'’.,()/-]+/g, ' ').replace(/\s+/g, ' ').trim();

let index = null;
function buildIndex(places, houses) {
  const items = places.items.map(([name, w, lat, lng, a, alias]) => ({ name, w, lat, lng, area: places.areas[a], key: plain(name + ' ' + (alias || '')), own: plain(name) }));
  const streets = Object.entries(houses).map(([name, list]) => ({ name, key: plain(name), list }));
  return { items, streets };
}
function near1(a, b) { // one typo, or another Albanian ending (trenit, trenave)
  let c = 0; while (c < a.length && a[c] === b[c]) c++; if (c >= 4 && c >= a.length - 2) return true;
  if (Math.abs(a.length - b.length) > 1) b = b.slice(0, a.length);
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}
const SMALL = new Set(['rruga', 'rr', 'i', 'e', 'te', 'se', 'ne', 'tek']);
function search(ix, text, me, max = 8) {
  const q = plain(text), words = q.split(' ').filter(w => w && !SMALL.has(w)); if (!q) return [];
  if (!words.length) words.push(q);
  const out = [], num = words.length > 1 && /^\d+\w?$/.test(words.at(-1)) ? words.at(-1) : null;
  if (num) {
    const ws = words.slice(0, -1);
    for (const s of ix.streets) if (ws.every(w => s.key.split(' ').some(k => k.startsWith(w))))
      for (const [n, lat, lng] of s.list) if (plain(n) === num) out.push({ name: `${s.name} ${n}`, area: '', lat, lng, score: 90 });
  }
  const scan = (hit, base) => {
    for (const p of ix.items) {
      const ks = p.key.split(' '); if (!words.every(w => ks.some(k => hit(w, k)))) continue;
      let score = base + p.w * 6 - dist(me, p) / 4000 - p.own.length / 12;
      if (p.own === q || p.own === words.join(' ')) score += q.includes(' ') ? 30 : 14; else if (p.own.startsWith(words[0])) score += 8;
      out.push({ name: p.name, area: p.area, lat: p.lat, lng: p.lng, score });
    }
  };
  scan((w, k) => k.startsWith(w), 40);
  if (out.length < 3) { const seen = new Set(out.map(p => p.name + p.lat)), n = out.length; scan((w, k) => k.startsWith(w) || (w.length > 3 && near1(w, k)), 0); out.splice(n, Infinity, ...out.slice(n).filter(p => !seen.has(p.name + p.lat))); }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}

const NTH = ['', 'e parë', 'e dytë', 'e tretë', 'e katërt', 'e pestë', 'e gjashtë', 'e shtatë', 'e tetë'];
const SAY = { left: 'Kthehu majtas', right: 'Kthehu djathtas', 'slight left': 'Mbaj majtas', 'slight right': 'Mbaj djathtas', 'sharp left': 'Kthehu fort majtas', 'sharp right': 'Kthehu fort djathtas', uturn: 'Kthehu mbrapsht', straight: 'Vazhdo drejt' };
// OSRM steps to the few moments a driver needs to be told about.
function turnsOf(steps, length) {
  const total = steps.reduce((t, s) => t + s.distance, 0) || 1, list = []; let s = 0;
  steps.forEach((st, i) => {
    const { type, modifier = 'straight', exit } = st.maneuver, round = /^(roundabout|rotary)$/.test(type);
    const quiet = /^(depart|new name|notification|exit r|merge)/.test(type) || (!round && type !== 'arrive' && type !== 'fork' && modifier === 'straight');
    if (!quiet) list.push({ s: s / total * length, icon: round ? 'round' : type === 'arrive' ? 'arrive' : modifier,
      say: round ? `Te rrethi, dalja ${NTH[exit] || exit || ''}`.trim() : type === 'arrive' ? 'Destinacioni' : SAY[modifier],
      road: round ? steps[i + 1]?.name || st.name : type === 'arrive' ? '' : st.name });
    s += st.distance;
  });
  return list;
}
const ICON = { straight: 'M24 42V8M13 19 24 8l11 11', right: 'M13 42V25a8 8 0 0 1 8-8h17M29 7l10 10-10 10', 'slight right': 'M16 42V29L34 11M20 10h15v15', 'sharp right': 'M14 42V11l21 21M35 16v17H18', uturn: 'M35 42V19a10 10 0 0 0-20 0v14M6 24l9 10 9-10', round: 'M27 45V38A12 12 0 0 0 39 26A12 12 0 0 0 27 14H9M17 6 9 14l8 8', arrive: 'M14 43V7h22l-6 9 6 9H14' };
function icon(name) {
  const left = /left/.test(name), d = ICON[name.replace('left', 'right')] || ICON.straight;
  return `<svg viewBox="0 0 48 48" aria-hidden="true"${left ? ' style="transform:scaleX(-1)"' : ''}>${name === 'round' ? '<circle cx="27" cy="26" r="12" fill="none" stroke="currentColor" stroke-width="5.5" opacity=".35"/>' : ''}<path d="${d}" fill="none" stroke="currentColor" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
const metres = m => m < 1000 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',') + ' km';
const minutes = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' orë ' + m % 60 + ' min'; };

// The route service is the community OpenStreetMap server: fine for testing, not for a public launch (see README).
async function getRoute(from, to, heading) {
  const turnBack = heading == null ? '' : `&bearings=${Math.round(heading)},60;`;
  const url = `https://routing.openstreetmap.de/routed-car/route/v1/driving/${from.lng.toFixed(6)},${from.lat.toFixed(6)};${to.lng.toFixed(6)},${to.lat.toFixed(6)}?overview=full&geometries=geojson&steps=true`;
  let j = await (await fetch(url + turnBack)).json();
  if (j.code !== 'Ok' && turnBack) j = await (await fetch(url)).json();
  if (j.code !== 'Ok') throw new Error(j.code);
  const r = j.routes[0], line = makeLine(r.geometry.coordinates);
  return { line, coords: r.geometry.coordinates, seconds: r.duration, metres: lengthOf(line), turns: turnsOf(r.legs[0].steps, lengthOf(line)) };
}
if (typeof module !== 'undefined') module.exports = { plain, buildIndex, search, turnsOf, metres, minutes };
