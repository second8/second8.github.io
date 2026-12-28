'use strict';
const $ = id => document.getElementById(id), KEY = 'radar.v1', RECENT = 'radar.recent', HOME = { lat: 42.656, lng: 21.158 };
const RED = '#d9001b';
let base = [], mine = [], recent = [];
let mode = 'idle';                 // idle | drive (real GPS) | sim (played along the route)
let me = null, state = {}, route = null, editing = null, following = true, held = false;
let watch, timer, lock, audio, toastTimer, simS = 0;

const read = k => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
mine = read(KEY); recent = read(RECENT);
const keep = () => write(KEY, mine) || toast('Telefoni nuk po e ruan listën. Mos e përdor dritaren private.');
// The published list, with this phone's own additions, changes and deletions on top.
const all = () => [...base.filter(b => !mine.some(m => m.id === b.id)), ...mine.filter(m => !m.gone)];
const put = r => { mine = [...mine.filter(m => m.id !== r.id), r]; keep(); };
const show = (ids, on) => ids.split(' ').forEach(id => $(id).hidden = !on);

function toast(text) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 5000);
}

// ---------- Map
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
const map = new maplibregl.Map({ container: 'map', center: HOME, zoom: 12.6, attributionControl: { compact: true } });
const restyle = () => style().then(s => map.setStyle(s, { diff: false })).catch(() => toast('Harta nuk u hap. Kontrollo internetin.'));
night.addEventListener('change', restyle); restyle();
map.once('idle', () => setTimeout(() => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'), 5000));

map.on('style.load', () => {
  const ls = map.getStyle().layers, top = ls.findLastIndex(l => l.type !== 'symbol'), under = ls[top + 1]?.id, round = { 'line-cap': 'round', 'line-join': 'round' };
  map.addSource('route', { type: 'geojson', data: routeData() });
  map.addLayer({ id: 'route-edge', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#0b3f9e', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 7, 17, 17] } }, under);
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#3d86ff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 4.5, 17, 12] } }, under);
});
const routeData = () => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route?.coords ?? [] } });
const drawRoute = () => map.getSource('route')?.setData(routeData());

// A finger on the map pauses the camera, a drag or pinch lets go of it until "Te unë".
const free = () => { if (mode !== 'idle' && following) { following = false; $('follow').hidden = false; } };
map.getCanvasContainer().addEventListener('pointerdown', () => held = true);
for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => setTimeout(() => held = false, 60));
map.on('dragstart', free); map.on('wheel', free);
for (const e of ['zoomstart', 'rotatestart', 'pitchstart']) map.on(e, ev => ev.originalEvent && free());

const el = (cls, html = '') => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; return e; };
const mark = (element, o = {}) => new maplibregl.Marker({ element, subpixelPositioning: true, ...o });
const puck = mark(el('me', '<svg viewBox="0 0 44 44"><path d="M22 4 37 38 22 30 7 38Z" fill="#1673ff" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg>'), { rotationAlignment: 'map', pitchAlignment: 'map' });
const flag = mark(el('end'));
let pins = [];
function draw() {
  pins.forEach(p => p.remove()); pins = [];
  for (const r of all()) {
    if (r.dir != null) // Wedge behind the sign: the stretch of road the radar looks at.
      pins.push(mark(el('way', `<svg viewBox="0 0 92 92"><path d="M46 46 32 90H60Z" fill="${RED}" opacity=".45"/></svg>`), { rotationAlignment: 'map', pitchAlignment: 'map', rotation: r.dir }).setLngLat(r).addTo(map));
    const sign = el('pin sign', '<span></span>'); sign.firstChild.textContent = r.limit ?? '?';
    const drag = editing?.id === r.id, pin = mark(sign, { draggable: drag }).setLngLat(r).addTo(map);
    if (drag) { const way = pins.at(-1); pin.on('drag', () => { Object.assign(editing, { lat: pin.getLngLat().lat, lng: pin.getLngLat().lng }); delete editing.path; if (r.dir != null) way.setLngLat(editing); }); }
    else sign.addEventListener('click', e => { e.stopPropagation(); if (!editing && mode !== 'sim') edit(r); });
    pins.push(pin);
  }
}

// ---------- Sound and screen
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

// ---------- Movement: GPS speaks once a second, the screen moves 60 times a second.
// Between fixes the car keeps rolling at its last speed, and each new fix is blended in instead of jumped to.
let fix = null, car = null, cam = null, frame = 0, last = 0, lastTick = 0, offSince = 0, asking = 0;
const mix = (a, b, k) => a + (b - a) * k, spin = (a, b, k) => (a + (((b - a) % 360 + 540) % 360 - 180) * k + 360) % 360;
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
const onward = (p, h, m) => ({ lat: p.lat + m * Math.cos(h * RAD) / 111195, lng: p.lng + m * Math.sin(h * RAD) / (111195 * Math.cos(p.lat * RAD)) });

function gotFix(p) { // {lat, lng, speed in m/s, heading or null}
  p.t = performance.now();
  if (route) {
    const q = project(route.line, p, car?.s != null ? car.s - 80 : 0, car?.s != null ? car.s + 400 : Infinity), any = q.off < 40 ? q : project(route.line, p);
    const facing = p.heading == null || p.speed < 3 || turn(any.heading, p.heading) < 100;
    if (any.off < 40 && facing) { p.s = any.s; offSince = 0; }
    else { offSince ||= p.t; if (p.t - offSince > 4000 && p.speed > 1.5) reroute(p); }
  }
  fix = p; me = { lat: p.lat, lng: p.lng, heading: p.heading, speed: p.speed * 3.6 };
  if (!car) { car = { lat: p.lat, lng: p.lng, heading: p.heading ?? 0, s: p.s }; puck.setLngLat(car).addTo(map); aim(); }
  $('speed').firstChild.textContent = Math.round(p.speed * 3.6);
  if (!frame) { last = performance.now(); frame = requestAnimationFrame(roll); }
}
function roll(now) {
  frame = requestAnimationFrame(roll);
  const dt = Math.min(.1, (now - last) / 1000); last = now; if (!fix) return;
  const age = (now - fix.t) / 1000, v = age < 2.5 ? fix.speed : 0, ahead = fix.speed * Math.min(age, 2.5);
  if (fix.s != null) {
    const want = fix.s + ahead;
    if (car.s == null || Math.abs(want - car.s) > 120) car.s = want;
    else car.s = Math.max(car.s, car.s + v * dt + (want - car.s - v * dt) * ease(dt, .9)); // never rolls backwards
    car.s = Math.min(car.s, lengthOf(route.line));
    const p = at(route.line, car.s), h = at(route.line, car.s + 10).heading, k = ease(dt, .25);
    const gap = dist(car, p); car.lat = gap > 200 ? p.lat : mix(car.lat, p.lat, gap > 4 ? k : 1); car.lng = gap > 200 ? p.lng : mix(car.lng, p.lng, gap > 4 ? k : 1);
    car.heading = spin(car.heading, h, ease(dt, .3));
  } else {
    car.s = null;
    if (fix.heading != null) car.heading = spin(car.heading, fix.heading, ease(dt, .45));
    const h = fix.heading ?? car.heading, want = onward(fix, h, ahead), go = onward(car, h, v * dt), k = dist(go, want) > 150 ? 1 : ease(dt, .9);
    car.lat = mix(go.lat, want.lat, k); car.lng = mix(go.lng, want.lng, k);
  }
  if (following && !held && !editing) {
    const H = map.getContainer().clientHeight, goal = { zoom: 16, pitch: 50, top: H * .42 };
    const k = cam.k = Math.min(1, cam.k + dt / 1.1), e = k * k * (3 - 2 * k);
    map.jumpTo({ center: [mix(cam.lng, car.lng, e), mix(cam.lat, car.lat, e)], zoom: mix(cam.zoom, goal.zoom, e), pitch: mix(cam.pitch, goal.pitch, e), bearing: spin(cam.bearing, car.heading, e), padding: { top: goal.top * e } });
  }
  puck.setLngLat(car).setRotation(car.heading);
  if (now - lastTick > 200) { lastTick = now; tick(); }
}
// Start a glide from wherever the map is now to the car.
function aim() {
  const c = map.getCenter(); following = true; $('follow').hidden = true;
  const p = map.unproject([map.getContainer().clientWidth / 2, map.getContainer().clientHeight / 2]);
  cam = { k: 0, lat: p.lat ?? c.lat, lng: p.lng ?? c.lng, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
}
$('follow').onclick = () => car && aim();

// ---------- What the driver reads
function panel(big, sub, limit, cls = '') {
  $('big').textContent = big; $('big').classList.toggle('calm', !cls); $('sub').textContent = sub;
  $('sign').hidden = !cls; $('sign').firstChild.textContent = limit ?? '?'; $('top').className = cls;
}
const clock = s => new Date(Date.now() + s * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
let shownTurn = null;
function tick() {
  const speed = fix.speed * 3.6, onRoute = route && car.s != null;
  const a = onRoute ? stepRoute(car.s, route.radars, speed, state) : step({ ...car, heading: fix.heading, speed }, all(), state);
  if (a) { if (a.beep) beep(a.beep); panel(metres(a.d), a.over ? 'Ngadalëso, radar përpara' : 'Radar përpara', a.radar.limit, a.over ? 'over' : 'warn'); }
  else panel('Asnjë radar i njohur përpara', 'Lista është ende duke u plotësuar');
  $('top').hidden = !!route && !a;
  $('turn').hidden = !route;
  if (!route) return;
  if (!onRoute) { $('arrow').innerHTML = icon('straight'); shownTurn = null; $('tdist').textContent = 'Jashtë rrugës'; $('tsay').textContent = 'Po kërkoj rrugën e re'; return; }
  const left = route.metres - car.s, t = route.turns.find(t => t.s > car.s - 3) || route.turns.at(-1);
  if (t !== shownTurn) { shownTurn = t; $('arrow').innerHTML = icon(t.icon); }
  $('tdist').textContent = metres(t.s - car.s); $('tsay').textContent = t.road ? `${t.say}\n${t.road}` : t.say;
  const secs = route.seconds * left / route.metres;
  $('eta').textContent = `${mode === 'sim' ? 'Provë. ' : ''}Mbërrin ${clock(secs)}, ${minutes(secs)}, ${metres(left)}`;
  if (left < 25) { const n = route.to.name; halt(); toast('Mbërrite: ' + n); }
}

// ---------- Driving
function onGPS({ coords: c }) {
  const p = { lat: c.latitude, lng: c.longitude, speed: c.speed ?? 0, heading: fix?.heading ?? null };
  if (c.speed == null && fix) { // some phones give no speed: work it out
    const d = dist(fix, p), s = (performance.now() - fix.t) / 1000; if (d < 8 && s < 4) return;
    p.speed = d / s; if (d >= 8) p.heading = bearing(fix, p);
  } else if (p.speed > 1.9 && c.heading != null && !isNaN(c.heading)) p.heading = c.heading; // standing still, GPS heading is noise
  gotFix(p);
}
function noGPS(e) {
  if (e.code === 1) { halt(); toast('Lejo lokacionin për këtë faqe te cilësimet e telefonit, pastaj provo prapë.'); }
  else if (!fix) panel('Po kërkoj sinjalin GPS', 'Dil në vend të hapur nëse zgjat');
}
function run(m) {
  audio ??= new (window.AudioContext || window.webkitAudioContext)(); audio.resume();
  try { navigator.audioSession.type = 'transient'; } catch {}
  stopMoving(); mode = m; state = {}; shownTurn = null; wake(); sheet('bar');
  show('go start open', false); show('speed stop top', true); $('add').hidden = m === 'sim'; $('eta').hidden = !route;
  $('speed').firstChild.textContent = '0';
}
function stopMoving() {
  navigator.geolocation?.clearWatch(watch); clearInterval(timer); cancelAnimationFrame(frame); frame = 0;
  fix = car = me = null; offSince = 0; puck.remove();
}
function drive() {
  if (!navigator.geolocation) return toast('Ky telefon nuk e jep lokacionin.');
  run('drive'); panel('Po kërkoj sinjalin GPS', 'Zgjat disa sekonda');
  watch = navigator.geolocation.watchPosition(onGPS, noGPS, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}
function halt() {
  stopMoving(); lock?.release().catch(() => {}); lock = null; mode = 'idle'; dropRoute(); sheet('bar');
  show('go start open', true); show('speed stop add eta top turn follow', false);
  map.easeTo({ center: HOME, zoom: 12.6, pitch: 0, bearing: 0, padding: { top: 0 } });
}
$('start').onclick = () => { dropRoute(); drive(); };
$('stop').onclick = halt;

// Plays the route with one position a second, exactly like a phone would give.
function simulate() {
  run('sim'); simS = 0; let v = 8;
  const go = () => {
    const n = route.radars.find(r => r.s > simS && r.s - simS < 170), t = route.turns.find(t => t.s > simS && t.s - simS < 45 && t.icon !== 'arrive');
    const want = t ? 6 : n?.radar.limit ? (n.radar.limit - 2) / 3.6 : 14.7;
    v += Math.max(-3, Math.min(2, want - v)); simS = Math.min(route.metres, simS + v);
    gotFix({ ...at(route.line, simS), s: undefined, speed: simS >= route.metres ? 0 : v });
  };
  go(); timer = setInterval(go, 1000);
}

// ---------- From a place to a place
let from = null, to = null, picking = 'to', ix = null, loading = null;
const ready = () => loading ??= Promise.all(['places.json', 'houses.json'].map(f => fetch(f).then(r => r.json()))).then(([p, h]) => ix = buildIndex(p, h)).catch(e => { loading = null; throw e; });
const whereAmI = () => new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), no, { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 }) : no());

function openFind(which) {
  picking = which; $('find').hidden = false; $('q').value = ''; $('q').placeholder = which === 'to' ? 'Ku po shkon?' : 'Prej nga nisesh?';
  $('q').focus(); hits(); ready().then(hits, () => note('Lista e vendeve nuk u hap. Kontrollo internetin.'));
}
const note = text => { const p = document.createElement('p'); p.textContent = text; $('hits').replaceChildren(p); };
function hits() {
  const text = $('q').value.trim(), here = { name: 'Vendi im', area: '', here: true };
  const list = text ? ix ? search(ix, text, me || HOME) : null : [...(picking === 'from' ? [here] : []), ...recent];
  if (!list) return note('Po hapet lista');
  if (!list.length) return note(text ? 'Nuk u gjet. Provo emrin e rrugës ose një vend afër.' : 'Shkruaj një rrugë, adresë, lagje ose vend.');
  $('hits').replaceChildren(...list.map(p => {
    const b = document.createElement('button'), n = document.createElement('span'), a = document.createElement('span');
    n.textContent = p.name; a.textContent = p.area || ''; b.append(n, a); b.onclick = () => pick(p); return b;
  }));
  $('hits').scrollTop = 0;
}
$('go').onclick = () => openFind('to');
$('from').onclick = () => openFind('from');
$('q').oninput = hits;
$('form').onsubmit = e => { e.preventDefault(); $('hits').querySelector('button')?.click(); };
$('back').onclick = () => { $('find').hidden = true; $('q').blur(); };

function pick(p) {
  $('back').onclick();
  if (picking === 'to') { to = p; from = null; } else from = p.here ? null : p;
  if (!p.here) { const { name, area, lat, lng } = p; recent = [{ name, area, lat, lng }, ...recent.filter(r => r.name !== name || r.lat !== lat)].slice(0, 8); write(RECENT, recent); }
  plan();
}
let planNo = 0;
async function plan() {
  const no = ++planNo; dropRoute(); sheet('plan'); $('go').hidden = true;
  $('dest').textContent = to.name; $('sum').textContent = 'Po gjej rrugën'; $('from').textContent = 'Nga: ' + (from?.name || 'vendi im');
  show('nav sim', false); flag.setLngLat(to).addTo(map);
  let start = from;
  if (!start) try { start = await whereAmI(); } catch { if (no === planNo) $('sum').textContent = 'Nuk e di ku je. Zgjidh nga nisesh.'; return; }
  try {
    const r = await getRoute(start, to); if (no !== planNo) return;
    setRoute(r); const n = route.radars.length;
    $('sum').textContent = `${minutes(r.seconds)}, ${metres(r.metres)}, ${n ? n === 1 ? '1 radar në rrugë' : n + ' radarë në rrugë' : 'asnjë radar i njohur'}`;
    $('nav').hidden = !!from; $('sim').hidden = false; $('sim').className = from ? 'main' : '';
    const box = r.coords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(r.coords[0], r.coords[0]));
    map.resize(); map.fitBounds(box, { padding: { top: 70, bottom: 50, left: 50, right: 50 }, pitch: 0, bearing: 0, maxZoom: 16, duration: 900 });
  } catch (e) { if (no === planNo) $('sum').textContent = navigator.onLine === false ? 'Nuk ka internet.' : 'Nuk u gjet rrugë. Provo prapë.'; }
}
function setRoute(r) { route = { ...r, to, radars: radarsOn(r.line, all()) }; drawRoute(); flag.setLngLat(to).addTo(map); }
function dropRoute() { route = null; drawRoute(); flag.remove(); }
async function reroute(p) {
  if (performance.now() - asking < 8000) return; asking = performance.now();
  try { const r = await getRoute(p, to, p.heading); if (mode === 'idle' || !route) return; setRoute(r); offSince = 0; if (car) car.s = null; if (fix) { const q = project(r.line, fix); fix.s = q.off < 40 ? q.s : undefined; } }
  catch { toast('Rruga e re nuk u gjet. Provoj prapë.'); }
}
$('cancel').onclick = () => { planNo++; halt(); };
$('nav').onclick = () => { map.setPadding({ top: 0 }); drive(); };
$('sim').onclick = () => { map.setPadding({ top: 0 }); simulate(); };

// ---------- Adding and editing radars
$('add').onclick = () => {
  if (!me) return toast('Prit sinjalin GPS, pastaj shtoje.');
  const here = car || me, twin = all().find(r => dist(r, here) < 40 && (r.dir == null || me.heading == null || turn(r.dir, me.heading) < 60));
  if (twin) return toast('Ky radar është tashmë në listë.');
  const r = { id: Date.now().toString(36), lat: +here.lat.toFixed(6), lng: +here.lng.toFixed(6), dir: me.heading == null ? null : Math.round(me.heading), limit: null, added: new Date().toISOString() };
  put(r); if (route) route.radars = radarsOn(route.line, all());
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
function sheet(id) { for (const s of ['bar', 'plan', 'edit', 'list']) $(s).hidden = s !== id; map.resize(); }
$('limits').innerHTML = [30, 40, 50, 60, 70, 80, 100, 120].map(n => `<button>${n}</button>`).join('');
$('limits').onclick = e => { if (e.target.tagName === 'BUTTON') { editing.limit = +e.target.textContent; paint(); } };
$('one').onclick = () => { editing.dir ??= Math.round(me?.heading ?? 0); paint(); };
$('both').onclick = () => { editing.dir = null; delete editing.path; paint(); };
$('turns').onclick = e => { const t = +e.target.dataset.t; if (t) { editing.dir = (editing.dir + t + 360) % 360; delete editing.path; paint(); } };
const done = () => { editing = null; sheet('bar'); draw(); if (route) route.radars = radarsOn(route.line, all()); if (car && following) aim(); };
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
