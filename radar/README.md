# Radarët e Prishtinës

Warns drivers 500 m before a fixed speed radar. Live at https://second8.github.io/radar/

- `radars.json`: the published list. Paste the output of Lista > Kopjo listën here. Each radar: `id`, `lat`, `lng`, `dir` (heading of the traffic it measures, in degrees, or null for both directions), `limit` (km/h or null).
- `engine.js`: warning logic, no page code. Test it with `node test/engine.test.js`.
- `app.js`, `index.html`: map, GPS, sound, adding and editing. Radars added on a phone stay on that phone until they are put in `radars.json`.
- Fixed radars only: no signal detection, no police locations.
- Map: OpenFreeMap, data © OpenStreetMap contributors. Keep the credit.
