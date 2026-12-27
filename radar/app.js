'use strict';
const ROAD = [[21.146434,42.652571],[21.147421,42.652807],[21.148159,42.652972],[21.148567,42.653072],[21.148984,42.653182],[21.149839,42.65342],[21.150381,42.653562],[21.150427,42.653573],[21.151293,42.65381],[21.152489,42.654151],[21.152697,42.654205],[21.152882,42.654255],[21.152926,42.654267],[21.153131,42.654322],[21.1547,42.654764],[21.155623,42.655025],[21.155636,42.655028],[21.155791,42.655074],[21.155901,42.655102],[21.156774,42.65535],[21.157405,42.65553],[21.157644,42.655588],[21.157835,42.655626],[21.157941,42.65564],[21.158037,42.655648],[21.158216,42.655658],[21.158425,42.655657],[21.158503,42.655656],[21.158751,42.655636],[21.159332,42.655561],[21.159444,42.655546],[21.159583,42.655526]]; // Bulevardi Bill Klinton, © OpenStreetMap contributors
const $ = id => document.getElementById(id), KEY = 'radar.v1';
const RED = '#d9001b';
let base = [], mine = [], demoRadar = null;
let me = null, state = {}, mode = 'idle', following = true, editing = null, watch, timer, lock, audio, toastTimer;

try { mine = JSON.parse(localStorage.getItem(KEY)) || []; } catch {}
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(mine)); return true; } catch { toast('Telefoni nuk po e ruan listën. Mos e përdor dritaren private.'); return false; } };
// The published list, with this phone's own additions, changes and deletions on top.
const all = () => mode === 'demo' ? [demoRadar]
  : [...base.filter(b => !mine.some(m => m.id === b.id)), ...mine.filter(m => !m.gone)];
const put = r => { mine = [...mine.filter(m => m.id !== r.id), r]; keep(); };

function toast(text) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 5000);
}

// Map
const night = matchMedia('(prefers-color-scheme: dark)');
// OpenFreeMap's ready style, with Albanian names, and roads bright enough to read at night.
async function style() {
  const st = await (await fetch('https://tiles.openfreemap.org/styles/' + (night.matches ? 'dark' : 'positron'))).json();
  for (const l of st.layers) {
    if (l.type === 'symbol' && JSON.stringify(l.layout?.['text-field'] ?? '').includes('name')) {
      l.layout['text-field'] = ['coalesce', ['get', 'name:sq'], ['get', 'name']];
      if (night.matches) l.paint = { ...l.paint, 'text-color': '#c3c8ce', 'text-halo-color': '#15171a' };
    }
    if (!night.matches) continue;
    if (l['source-layer'] === 'building') l.paint = { ...l.paint, 'fill-color': '#252930', 'fill-outline-color': '#2d323a' };
    if (l.type === 'background') l.paint = { 'background-color': '#1b1e22' };
    if (l.type === 'line' && l['source-layer'] === 'transportation') l.paint = { ...l.paint, 'line-color': /major|motorway|primary|trunk/.test(l.id) ? '#6a727c' : '#434a53' };
  }
  return st;
}
const map = new maplibregl.Map({ container: 'map', center: [21.158, 42.656], zoom: 12.6, attributionControl: { compact: true } });
const restyle = () => style().then(s => map.setStyle(s)).catch(() => toast('Harta nuk u hap. Kontrollo internetin.'));
night.addEventListener('change', restyle); restyle();
map.once('idle', () => setTimeout(() => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'), 5000));
map.on('dragstart', () => { following = false; $('follow').hidden = !me; });

const el = (cls, html) => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; return e; };
const puck = new maplibregl.Marker({ rotationAlignment: 'map', pitchAlignment: 'map', element: el('me',
  '<svg viewBox="0 0 44 44"><path d="M22 4 37 38 22 30 7 38Z" fill="#1673ff" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg>') });
let pins = [];
function draw() {
  pins.forEach(p => p.remove()); pins = [];
  for (const r of all()) {
    if (r.dir != null) {
      // Wedge trailing the sign: the stretch of road the radar looks at.
      const way = new maplibregl.Marker({ rotationAlignment: 'map', pitchAlignment: 'map', rotation: r.dir, element: el('way',
        `<svg viewBox="0 0 92 92"><path d="M46 46 32 90H60Z" fill="${RED}" opacity=".45"/></svg>`) }).setLngLat(r).addTo(map);
      pins.push(way);
    }
    const sign = el('pin sign', '<span></span>'); sign.firstChild.textContent = r.limit ?? '?';
    const drag = editing?.id === r.id;
    const pin = new maplibregl.Marker({ element: sign, draggable: drag }).setLngLat(r).addTo(map);
    if (drag) { const way = pins.at(-1); pin.on('drag', () => { Object.assign(editing, { lat: pin.getLngLat().lat, lng: pin.getLngLat().lng }); if (r.dir != null) way.setLngLat(editing); }); }
    else if (mode !== 'demo') sign.addEventListener('click', e => { e.stopPropagation(); if (!editing) edit(r); });
    pins.push(pin);
  }
}

// Sound
function beep(times) {
  if (!audio) return;
  for (let i = 0; i < times * 2; i++) {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .22;
    o.frequency.value = i % 2 ? 1175 : 880; o.connect(g).connect(audio.destination);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.5, t + .015); g.gain.exponentialRampToValueAtTime(.001, t + .2);
    o.start(t); o.stop(t + .21);
  }
}
async function wake() { try { lock = await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if (!document.hidden && mode !== 'idle') { wake(); audio?.resume(); } });

// Driving
function panel(big, sub, limit, cls = '') {
  $('big').textContent = big; $('big').classList.toggle('calm', !cls); $('sub').textContent = sub;
  $('sign').hidden = !cls; $('sign').firstChild.textContent = limit ?? '?'; $('top').className = cls;
}
function moved(p) {
  me = p;
  $('speed').firstChild.textContent = Math.round(p.speed);
  puck.setLngLat(p).setRotation(p.heading ?? 0).addTo(map);
  if (following && !editing) map.easeTo({ center: p, bearing: p.heading ?? map.getBearing(), zoom: 15.8, pitch: 45, padding: { top: map.getContainer().clientHeight * .35 }, duration: mode === 'demo' ? 220 : 1000, easing: t => t });
  const a = step(me, all(), state);
  if (!a) return panel('Asnjë radar i njohur përpara', mode === 'demo' ? 'Provë me një radar të shpikur' : 'Lista është ende duke u plotësuar');
  if (a.beep) beep(a.beep);
  panel(Math.max(10, Math.round(a.d / 10) * 10) + ' m', a.over ? 'Ngadalëso, radar përpara' : 'Radar përpara', a.radar.limit, a.over ? 'over' : 'warn');
}
function onGPS({ coords: c }) {
  const p = { lat: c.latitude, lng: c.longitude, speed: (c.speed ?? 0) * 3.6, heading: me?.heading ?? null };
  if (c.speed == null && me) { const d = dist(me, p); if (d < 15) return; p.speed = me.speed; p.heading = bearing(me, p); }
  else if (p.speed > 7 && c.heading != null && !isNaN(c.heading)) p.heading = c.heading; // standing still, GPS heading is noise
  moved(p);
}
function noGPS(e) {
  if (e.code === 1) { halt(); toast('Lejo lokacionin për këtë faqe te cilësimet e telefonit, pastaj provo prapë.'); }
  else panel('Po kërkoj sinjalin GPS', 'Dil në vend të hapur nëse zgjat');
}
function run(m) {
  audio ??= new (window.AudioContext || window.webkitAudioContext)(); audio.resume();
  try { navigator.audioSession.type = 'transient'; } catch {}
  mode = m; me = null; state = {}; following = true; wake();
  for (const id of ['start', 'demo', 'open']) $(id).hidden = true;
  $('speed').hidden = $('stop').hidden = false; $('add').hidden = m === 'demo';
}
function halt() {
  navigator.geolocation?.clearWatch(watch); clearInterval(timer); lock?.release().catch(() => {}); lock = null;
  mode = 'idle'; me = null; puck.remove(); $('follow').hidden = true;
  for (const id of ['start', 'demo', 'open']) $(id).hidden = false;
  $('speed').hidden = $('stop').hidden = $('add').hidden = true;
  panel('Radarët e Prishtinës', 'Të paralajmëron 500 m para radarit'); draw();
  map.easeTo({ center: [21.158, 42.656], zoom: 12.6, pitch: 0, bearing: 0, padding: { top: 0 } });
}
$('start').onclick = () => {
  if (!navigator.geolocation) return toast('Ky telefon nuk e jep lokacionin.');
  run('drive'); draw(); panel('Po kërkoj sinjalin GPS', 'Zgjat disa sekonda');
  watch = navigator.geolocation.watchPosition(onGPS, noGPS, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
};
$('stop').onclick = halt;
$('follow').onclick = () => { following = true; $('follow').hidden = true; if (me) moved(me); };

$('demo').onclick = () => {
  const pts = ROAD.map(([lng, lat]) => ({ lng, lat })), at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + dist(pts[i - 1], pts[i]));
  const spot = m => { let i = at.findIndex(v => v > m) - 1; if (i < 0) i = pts.length - 2; const k = (m - at[i]) / (at[i + 1] - at[i]), a = pts[i], b = pts[i + 1];
    return { lat: a.lat + (b.lat - a.lat) * k, lng: a.lng + (b.lng - a.lng) * k, heading: bearing(a, b) }; };
  const R = 820, r = spot(R);
  demoRadar = { id: 'demo', lat: r.lat, lng: r.lng, dir: r.heading, limit: 40 };
  run('demo'); draw();
  let m = 230, v = 54;
  timer = setInterval(() => {
    if (R - m < 230 && R > m) v = Math.max(38, v - .45); // the driver slows down
    m += v / 3.6 * .2;
    if (m > at.at(-1) - 5) return halt();
    moved({ ...spot(m), speed: v });
  }, 200);
};

// Adding and editing
$('add').onclick = () => {
  if (!me) return toast('Prit sinjalin GPS, pastaj shtoje.');
  const twin = all().find(r => dist(r, me) < 40 && (r.dir == null || me.heading == null || turn(r.dir, me.heading) < 60));
  if (twin) return toast('Ky radar është tashmë në listë.');
  const r = { id: Date.now().toString(36), lat: +me.lat.toFixed(6), lng: +me.lng.toFixed(6), dir: me.heading == null ? null : Math.round(me.heading), limit: null, added: new Date().toISOString() };
  put(r);
  if (me.speed > 7) { draw(); toast('U ruajt. Shto kufirin kur të ndalesh.'); } else edit(r);
};
function edit(r) {
  if (mode === 'drive' && me?.speed > 7) return toast('Ndalu për ta ndryshuar.');
  editing = { ...r }; sheet('edit'); paint();
  map.easeTo({ center: r, zoom: 17, pitch: 0, padding: { top: 0 } });
}
function paint() {
  for (const b of $('limits').children) b.ariaPressed = +b.textContent === editing.limit;
  $('one').ariaPressed = editing.dir != null; $('both').ariaPressed = editing.dir == null; $('turns').hidden = editing.dir == null;
  const saved = mine; mine = [...mine.filter(m => m.id !== editing.id), editing]; draw(); mine = saved; // preview, not saved yet
}
function sheet(id) { for (const s of ['bar', 'edit', 'list']) $(s).hidden = s !== id; map.resize(); }
$('limits').innerHTML = [30, 40, 50, 60, 70, 80, 100, 120].map(n => `<button>${n}</button>`).join('');
$('limits').onclick = e => { if (e.target.tagName === 'BUTTON') { editing.limit = +e.target.textContent; paint(); } };
$('one').onclick = () => { editing.dir ??= Math.round(me?.heading ?? 0); paint(); };
$('both').onclick = () => { editing.dir = null; paint(); };
$('turns').onclick = e => { const t = +e.target.dataset.t; if (t) { editing.dir = (editing.dir + t + 360) % 360; paint(); } };
const done = () => { editing = null; sheet('bar'); draw(); if (me && following) moved(me); };
$('save').onclick = () => { put(editing); done(); };
$('del').onclick = () => {
  if ($('del').textContent !== 'Fshije?') { $('del').textContent = 'Fshije?'; setTimeout(() => $('del').textContent = 'Fshije', 3000); return; }
  $('del').textContent = 'Fshije';
  if (base.some(b => b.id === editing.id)) put({ id: editing.id, gone: true }); else { mine = mine.filter(m => m.id !== editing.id); keep(); }
  done();
};
$('open').onclick = () => {
  const rs = all(); $('count').textContent = rs.length === 1 ? '1 radar' : rs.length + ' radarë';
  $('empty').hidden = !!rs.length; $('copy').hidden = !rs.length; $('items').replaceChildren(...rs.map(r => {
    const b = document.createElement('button'); b.append(el('sign', '<span></span>'), document.createElement('span'));
    b.firstChild.firstChild.textContent = r.limit ?? '?';
    b.lastChild.textContent = r.limit == null ? 'Mungon kufiri' : r.dir == null ? 'Të dy drejtimet' : 'Drejt ' + ['veriut', 'verilindjes', 'lindjes', 'juglindjes', 'jugut', 'jugperëndimit', 'perëndimit', 'veriperëndimit'][Math.round(r.dir / 45) % 8];
    b.onclick = () => edit(r); return b;
  })); sheet('list');
};
$('close').onclick = () => sheet('bar');
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(JSON.stringify(all())); toast('Lista u kopjua.'); } catch { toast('Kopjimi nuk funksionoi. Provo prapë.'); } };

fetch('radars.json').then(r => r.json()).then(d => { base = d; draw(); }).catch(() => {});
draw();
