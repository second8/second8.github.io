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

// me: {lat,lng,heading(deg|null),speed(km/h)}; state: {id,min,near}. Returns {radar,d,over,beep} or null.
function step(me, radars, state) {
  if (me.heading == null) return null;
  let best = null;
  for (const r of radars) {
    if (r.dir != null && turn(me.heading, r.dir) > LANE) continue;
    const d = dist(me, r), off = turn(bearing(me, r), me.heading), held = state.id === r.id;
    if (held ? d > DROP || (off > 100 && d > 15) : d > WARN || off > SIDE) continue;
    if (!best || d < best.d) best = { radar: r, d };
  }
  if (!best) { state.id = null; return null; }
  if (state.id !== best.radar.id) { state.id = best.radar.id; state.near = false; best.beep = 1; }
  best.over = best.radar.limit != null && me.speed > best.radar.limit;
  if (best.d < 200 && !state.near) { state.near = true; if (best.over) best.beep = 2; }
  return best;
}
if (typeof module !== 'undefined') module.exports = { dist, bearing, turn, step };
