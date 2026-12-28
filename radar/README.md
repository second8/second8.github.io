# Radarët e Prishtinës

Warns drivers 500 m before a fixed speed radar. Live at https://second8.github.io/radar/

- `radars.json`: the published list. Paste the output of Lista > Kopjo listën here. Each radar: `id`, `lat`, `lng`, `dir` (heading of the traffic it measures, in degrees, or null for both directions), `limit` (km/h or null).
  Optional `path`: the road leading to the radar as [lng, lat] points. With it, drivers on a parallel street are not warned.
- `engine.js`: distances, lines and the warning logic, no page code. `nav.js`: place search, turn texts, route request. Tests: `node test/engine.test.js`, `node test/nav.test.js`.
- `app.js`, `index.html`: map, GPS, smooth movement, directions, sound, adding and editing. Radars added on a phone stay on that phone until they are put in `radars.json`. Change `?v=` in index.html when a script changes, so phones load the new one.
- `places.json`, `houses.json`: our own search list from OpenStreetMap, built with `tools/build_places.py`. No outside search service is used (the free ones block after a few searches).
- Fixed radars only: no signal detection, no police locations.
- Map: OpenFreeMap, data (c) OpenStreetMap contributors. Keep the credit.

**Before a public launch:** directions come from routing.openstreetmap.de, a community server meant for light use. Move `getRoute` in nav.js to our own OSRM server or a paid one first.
