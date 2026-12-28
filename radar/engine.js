// Pure logic: no DOM, so it can be tested alone.
const RAD = Math.PI / 180;
const WARN = 500;      // metres: first warning
const DROP = 650;      // metres: forget a radar that got further away than this
const SIDE = 50;       // degrees: how far off our heading a new radar may lie
const LANE = 60;       // degrees: how close our heading must be to the radar's direction

function dist(a, b) {
  const x = (b.lng - a.lng) * RAD * Math.cos((a.lat + b.lat) / 2 * RAD), y = (b.lat - a.lat) * RAD;
  return Math.hypot(x, y) * 6371000;
}
function bearing(a, b) {
  const y = Math.sin((b.lng - a.lng) * RAD) * Math.cos(b.lat * RAD);
  const x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((b.lng - a.lng) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
const turn = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

// Lines: roads and routes as points with the running distance in metres.
function makeLine(coords) {
  const p = coords.map(([lng, lat]) => ({ lng, lat })); p[0].s = 0;
  for (let i = 1; i < p.length; i++) p[i].s = p[i - 1].s + dist(p[i - 1], p[i]);
  return p;
}
const lengthOf = line => line.at(-1).s;
function at(line, s) {
  s = Math.max(0, Math.min(lengthOf(line), s));
  let a = 0, b = line.length - 1;
  while (b - a > 1) { const m = (a + b) >> 1; line[m].s <= s ? a = m : b = m; }
  const p = line[a], q = line[b], k = q.s > p.s ? (s - p.s) / (q.s - p.s) : 0;
  return { lat: p.lat + (q.lat - p.lat) * k, lng: p.lng + (q.lng - p.lng) * k, heading: bearing(p, q), s };
}
// Nearest point of the line to p, looking only between distances lo and hi.
function project(line, p, lo = 0, hi = Infinity) {
  const kx = 111195 * Math.cos(p.lat * RAD), ky = 111195; let best = { off: Infinity, s: 0 };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i]; if (b.s < lo || a.s > hi || b.s === a.s) continue;
    const ax = (a.lng - p.lng) * kx, ay = (a.lat - p.lat) * ky, dx = (b.lng - a.lng) * kx, dy = (b.lat - a.lat) * ky;
    const k = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))), off = Math.hypot(ax + dx * k, ay + dy * k);
    if (off < best.off) best = { off, s: a.s + (b.s - a.s) * k, heading: bearing(a, b) };
  }
  return best;
}
// Radars that watch this route in the direction we drive it, with their distance from the start.
function radarsOn(line, radars) {
  return radars.map(radar => {
    let best = null;
    for (let lo = 0; lo < lengthOf(line); lo += 200) {
      const q = project(line, radar, lo, lo + 200);
      if (q.off < 28 && (radar.dir == null || turn(q.heading, radar.dir) < LANE) && (!best || q.off < best.off)) best = { radar, ...q };
    }
    return best;
  }).filter(Boolean).sort((a, b) => a.s - b.s);
}
// Distance to a radar whose road we know, or null when we are on another road.
const roads = new WeakMap();
function along(me, r) {
  if (!roads.has(r)) roads.set(r, makeLine(r.path));
  const line = roads.get(r), q = project(line, me);
  return q.off < 38 && turn(q.heading, me.heading) < 45 && q.s < lengthOf(line) - 1 ? lengthOf(line) - q.s : null;
}

// me: {lat,lng,heading(deg|null),speed(km/h)}; state: {id,min,near}. Returns {radar,d,over,beep} or null.
function step(me, radars, state) {
  if (me.heading == null) return null;
  let best = null;
  for (const r of radars) {
    if (r.path) { const d = along(me, r); if (d != null && d <= WARN && (!best || d < best.d)) best = { radar: r, d }; continue; }
    if (r.dir != null && turn(me.heading, r.dir) > LANE) continue;
    const d = dist(me, r), off = turn(bearing(me, r), me.heading), held = state.id === r.id;
    if (held ? d > DROP || (off > 100 && d > 15) : d > WARN || off > SIDE) continue;
    if (!best || d < best.d) best = { radar: r, d };
  }
  return warnFor(best, me.speed, state);
}
// Adds what to say about the nearest radar: over the limit or not, and whether to beep now.
function warnFor(best, speed, state) {
  if (!best) { state.id = null; return null; }
  if (state.id !== best.radar.id) { state.id = best.radar.id; state.near = false; best.beep = 1; }
  best.over = best.radar.limit != null && speed > best.radar.limit;
  if (best.d < 200 && !state.near) { state.near = true; if (best.over) best.beep = 2; }
  return best;
}
// Same, while following a route: only radars on the route count.
function stepRoute(s, list, speed, state) {
  const n = list.find(r => r.s > s - 5 && r.s - s <= WARN);
  return warnFor(n ? { radar: n.radar, d: Math.max(0, n.s - s) } : null, speed, state);
}

if (typeof module !== 'undefined') module.exports = { dist, bearing, turn, step, stepRoute, makeLine, lengthOf, at, project, radarsOn };
