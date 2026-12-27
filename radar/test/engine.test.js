const {dist,bearing,turn,step}=require('../engine.js');const A=require('assert');
const p=JSON.parse(require('fs').readFileSync(__dirname+'/path.json')).map(([lng,lat])=>({lng,lat}));
function walk(path,radars,speed){const st={},ev=[];for(let i=0;i<path.length-1;i++){const h=bearing(path[i],path[i+1]),n=Math.max(1,Math.round(dist(path[i],path[i+1])/14));
 for(let k=0;k<n;k++){const me={lat:path[i].lat+(path[i+1].lat-path[i].lat)*k/n,lng:path[i].lng+(path[i+1].lng-path[i].lng)*k/n,heading:h,speed};const a=step(me,radars,st);ev.push(a&&{d:Math.round(a.d),beep:a.beep,over:a.over})}}return ev}
const i=p.length-6,r={id:'a',...p[i],limit:40,dir:bearing(p[i],p[i+1])};
let e=walk(p,[r],52),hit=e.filter(Boolean);
A(hit.length);A(hit[0].d<=500&&hit[0].d>440,'first at '+hit[0].d);A.deepEqual(hit.map(x=>x.beep).filter(Boolean),[1,2]);A(Math.min(...hit.map(x=>x.d))<15);A.equal(e.at(-1),null);
// no gaps once warned
const f=e.findIndex(Boolean),l=e.findLastIndex(Boolean);A(e.slice(f,l).every(Boolean),'gap');
// opposite traffic: silent. both directions: warned
A(walk([...p].reverse(),[r],52).every(x=>!x),'opposite');
A(walk([...p].reverse(),[{...r,dir:null}],52).some(Boolean));
// slow driver gets one beep; unknown limit never "over"
A.deepEqual(walk(p,[r],35).filter(x=>x?.beep).map(x=>x.beep),[1]);
A(walk(p,[{...r,limit:null}],90).every(x=>!x?.over));
// parallel road 300 m to the side after passing, and two radars in a row
const r2={id:'b',...p[10],limit:40,dir:null};A.equal(walk(p,[r,r2],52).filter(x=>x?.beep===1).length,2);
A(turn(350,10)===20);A(step({...p[0],heading:null,speed:0},[r],{})===null);
console.log('ok; first warning at',hit[0].d,'m; path',Math.round(p.reduce((s,q,i)=>i?s+dist(p[i-1],q):0,0)),'m');
