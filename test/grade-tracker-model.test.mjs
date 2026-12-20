import assert from 'node:assert/strict';
import {MODEL,PRESETS,presetScores,calculate} from '../src/components/grade-tracker/tracker.mjs';
const expected={half:[2000,50,'F'],c8:[2160,54,'F'],two:[2320,58,'F'],three:[2480,62,'D'],pass:[2400,60,'D'],a:[3850,96.25,'A'],zero:[0,0,'F'],full:[4000,100,'A']};
for(const [key] of PRESETS){const r=calculate(presetScores(key));assert.deepEqual([r.points,r.percent,r.grade],expected[key]);assert.equal(r.counts.filter(x=>!x).length,3);}
const half=presetScores('half');assert.deepEqual(calculate(half).counts.slice(0,8),[true,true,true,true,true,false,false,false]);
for(const bad of [-1,321,NaN,160.1,'160',null]){const a=[...half];a[0]=bad;assert.equal(calculate(a),null)}
assert.equal(calculate(half.slice(1)),null);
let seed=402;const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
for(let i=0;i<1000;i++){const a=MODEL.assignments.map(x=>Math.floor(next()*(x.max+1)));const r=calculate(a);const independent=[...a.slice(0,8)].sort((a,b)=>b-a).slice(0,5).concat(a.slice(8)).reduce((s,x)=>s+x,0);assert.equal(r.points,independent);assert.equal(r.counts.filter(x=>x).length,15)}
console.log('PASS: 8 presets, ties, invalid values, 1,000 randomized independent calculations');
import { readFileSync } from 'node:fs';
for (const filename of ['tracker.mjs','tracker.css']) {
  assert.deepEqual(readFileSync(new URL('../public/grade-tracker/'+filename,import.meta.url)),readFileSync(new URL('../src/components/grade-tracker/'+filename,import.meta.url)),filename+' standalone and site copies must match');
}
assert.equal(readFileSync(new URL('../public/grade-tracker/AQR_Q2_Grade_Tracker.xlsx',import.meta.url)).subarray(0,4).toString('hex'),'504b0304');
console.log('PASS: hosted and embedded model/styles identical, workbook ZIP signature');
