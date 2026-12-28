const A = require('assert'), fs = require('fs'), E = Object.assign(global, require('../engine.js')) && require('../engine.js'), N = require('../nav.js'), J = f => JSON.parse(fs.readFileSync(__dirname + '/../' + f));
const ix = N.buildIndex(J('places.json'), J('houses.json')), me = { lat: 42.656, lng: 21.158 };
for (const [q, want] of [['albi mall', /^Albi Mall/], ['albi', /^Albi/], ['prishtina mall', /^Prishtina Mall$/], ['aeroporti', /Aeroporti/], ['germia', /Gërmia/], ['lakrishte', /^Lakrishtë/], ['bill clinton', /Bill Klinton/], ['rruga b', /^Rruga B$/], ['fakulteti teknik', /Fakulteti Teknik/], ['prizren', /^Prizren/], ['swiss diamond', /Swiss Diamond/], ['qkuk', /QKUK/], ['stacioni i trenit', /Trenit|Trenave/], ['lakrishtw', /Lakrishtë/], ['dardania', /^Dardani/], ['peje', /^Pejë/]]) {
  const r = N.search(ix, q, me); console.log(q.padEnd(18), r.slice(0, 4).map(x => x.name + ' | ' + x.area).join('  ;  ')); A(want.test(r[0]?.name), q);
}
const h = Object.entries(J('houses.json'))[5]; A(N.search(ix, h[0] + ' ' + h[1][0][0], me)[0].name.startsWith(h[0]));
A.equal(N.search(ix, 'zzqqxx', me).length, 0);
A.equal(N.metres(4), '10 m'); A.equal(N.metres(1240), '1,2 km'); A.equal(N.minutes(3599), '1 orë 0 min'); A.equal(N.minutes(20), '1 min');
// The Hekurudha radar: seen on its road, silent on Tirana street next to it and against traffic.
const R = J('radars.json')[0], road = E.makeLine(R.path), s = {};
let n = 0; for (let d = 0; d < E.lengthOf(road) - 5; d += 14) if (E.step({ ...E.at(road, d), speed: 50 }, [R], s)) n++; A(n > 30, 'n ' + n);
const tirana = E.makeLine([[21.150419, 42.6575838], [21.1495611, 42.6570416]]); for (let d = 0; d < 90; d += 10) A(!E.step({ ...E.at(tirana, d), speed: 50 }, [R], {}), 'tirana');
const back = E.makeLine([...R.path].reverse()); A(!E.step({ ...E.at(back, 100), speed: 50 }, [R], {}));
const on = E.radarsOn(E.makeLine([...R.path, [21.1483324, 42.6567147]]), [R]); A(on.length === 1 && Math.abs(on[0].s - E.lengthOf(road)) < 3); A.equal(E.radarsOn(back, [R]).length, 0);
console.log('ok');
