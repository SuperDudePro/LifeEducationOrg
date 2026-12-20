export const MODEL = {"catcherMax":320,"countCatchers":5,"total":4000,"assignments":[{"id":"C1","category":"Catcher","max":320},{"id":"C2","category":"Catcher","max":320},{"id":"C3","category":"Catcher","max":320},{"id":"C4","category":"Catcher","max":320},{"id":"C5","category":"Catcher","max":320},{"id":"C6","category":"Catcher","max":320},{"id":"C7","category":"Catcher","max":320},{"id":"C8","category":"Catcher","max":320},{"id":"F1","category":"Formative","max":150},{"id":"F2","category":"Formative","max":150},{"id":"F3","category":"Formative","max":150},{"id":"F4","category":"Formative","max":150},{"id":"S1","category":"Summative","max":300},{"id":"S2","category":"Summative","max":300},{"id":"S3","category":"Summative","max":300},{"id":"S4","category":"Summative","max":300},{"id":"S5","category":"Summative","max":300},{"id":"S6","category":"Summative","max":300}],"thresholds":{"D":2400,"C":2800,"B":3200,"A":3600}};
export const PRESETS = [
 ['half','All at 50%',{}],
 ['c8','C8 completed',{C8:320}],
 ['two','Two Catchers at 100%',{C1:320,C8:320}],
 ['three','Three Catchers at 100%',{C1:320,C2:320,C8:320}],
 ['pass','Exactly passing',{C8:320,S6:300,S1:240}],
 ['a','96.25% with S6 at half','a'],
 ['zero','All missing','zero'],
 ['full','All at 100%','full']
];
export function presetScores(key){
 const preset=PRESETS.find(p=>p[0]===key); if(!preset) throw new Error('Unknown preset');
 return MODEL.assignments.map(a=>preset[2]==='zero'?0:preset[2]==='full'?a.max:preset[2]==='a'?(a.id==='S6'?a.max/2:a.max):preset[2][a.id]??a.max/2);
}
export function calculate(scores) {
 if(scores.length!==MODEL.assignments.length || scores.some((v,i)=>!Number.isInteger(v)||v<0||v>MODEL.assignments[i].max)) return null;
 const ranked=MODEL.assignments.map((a,i)=>({a,i,score:scores[i]})).filter(o=>o.a.category==='Catcher').sort((a,b)=>b.score-a.score||a.i-b.i);
 const chosen=new Set(ranked.slice(0,MODEL.countCatchers).map(x=>x.i));
 const counts=MODEL.assignments.map((a,i)=>a.category!=='Catcher'||chosen.has(i));
 const totals={Catcher:0,Formative:0,Summative:0};
 MODEL.assignments.forEach((a,i)=>{if(counts[i])totals[a.category]+=scores[i]});
 const points=Object.values(totals).reduce((a,b)=>a+b,0);
 return {points,percent:points*100/MODEL.total,grade:points>=3600?'A':points>=3200?'B':points>=2800?'C':points>=2400?'D':'F',counts,totals};
}
const fmt=n=>n.toLocaleString('en-US');
export function mountGradeTracker(root,{downloadHref='./AQR_Q2_Grade_Tracker.xlsx'}={}){
 root.classList.add('aqr-grade-tracker');
 let seq=(globalThis.__aqrTrackerSequence??0)+1;globalThis.__aqrTrackerSequence=seq;
 root.innerHTML=`<h2>Try the grade tracker</h2><p class="gt-intro">The current Q3 point distribution. Start with every assessment at the 50% floor, then change the projected points. Only the five highest Catchers count.</p>
 <div class="gt-result" aria-live="polite"><div class="gt-scoreline" data-passing="false"><span class="gt-percent" data-output="percent">50%</span><span class="gt-letter" data-output="grade">F</span></div><p class="gt-points" data-output="points">2,000 / 4,000 points</p><div class="gt-bar" aria-hidden="true"><div class="gt-fill"></div><div class="gt-threshold"></div></div><div class="gt-range"><span>0%</span><span>Pass = 60%</span><span>100%</span></div><p class="gt-delta" data-output="delta">400 points to pass</p><div class="gt-totals"><div class="gt-total">Catchers · 40%<b data-total="Catcher">800 / 1,600</b></div><div class="gt-total">Formatives · 15%<b data-total="Formative">300 / 600</b></div><div class="gt-total">Summatives · 45%<b data-total="Summative">900 / 1,800</b></div></div></div>
 <div class="gt-presets"><h3>Try a scenario</h3><div class="gt-buttons" role="group" aria-label="Example score scenarios"></div><p class="gt-note" data-output="scenario">Every score is half of the possible points. Change any score below.</p></div>
 <div class="gt-groups"></div><p class="gt-notice" data-output="notice" aria-live="polite">0 means missing; positive scores below 50% model a different grading rule.</p><p class="gt-note gt-legend"><b>Grade thresholds:</b> D 2,400 · C 2,800 · B 3,200 · A 3,600. In Q2, C8 earned full credit for genuine completion of the reflection; the presets illustrate the same example under Q3 weights. Ties among Catchers count earlier assignments first; the points are unchanged.</p><div class="gt-footer"><div class="gt-links"><a data-download download="AQR_Q3_Grade_Tracker.xlsx">Download the Q3 spreadsheet (.xlsx)</a><a href="https://appliedquantitativereasoning.com/grade-tracker" target="_blank" rel="noopener noreferrer">AQR student tracker (Q3)</a><a href="https://youtu.be/amafhrOgCcQ" target="_blank" rel="noopener noreferrer">Student walkthrough video (Q3)</a></div><p>This demonstration uses regular Q3 point values, excludes bonus credit, and contains no student data.</p></div>`;
 root.querySelector('[data-download]').href=downloadHref;
 const notes={half:'Every score is half of the possible points. Change any score below.',c8:'C8 earns 320 points; all other scores stay at half.',two:'C1 and C8 earn full credit; all other scores stay at half.',three:'C1, C2 and C8 earn full credit; all other scores stay at half.',pass:'C8 and S6 earn full credit; S1 earns 240 of 300 (90 above half).',a:'Every assignment is full credit except S6, which earns half.',zero:'Every assignment is missing; no points are granted for non-submission.',full:'Every assignment earns its maximum points.'};
 const buttons=root.querySelector('.gt-buttons'),inputs=[],statuses=[];
 PRESETS.forEach(([key,label])=>{const b=document.createElement('button');b.type='button';b.dataset.preset=key;b.textContent=label;b.setAttribute('aria-pressed','false');buttons.append(b)});
 const groups=root.querySelector('.gt-groups');
 for(const [cat,title,sub] of [['Catcher','Catchers','8 offered · best 5 count'],['Formative','Formatives','4 assessments · all count'],['Summative','Summatives','6 assessments · all count']]){
  const group=document.createElement('section');group.className='gt-group';group.innerHTML=`<div class="gt-group-head"><h3>${title}</h3><p>${sub}</p></div>`;groups.append(group);
  MODEL.assignments.forEach((a,i)=>{if(a.category!==cat)return;const item=document.createElement('div');item.className='gt-assignment';const id=`aqr-gt-${seq}-${a.id}`;item.innerHTML=`<label for="${id}">${a.id}<small>max ${a.max}</small></label><input id="${id}" data-assignment="${a.id}" type="number" inputmode="numeric" min="0" max="${a.max}" step="1" aria-label="${a.id} projected points, maximum ${a.max}" value="${a.max/2}"><span class="gt-status"></span>`;group.append(item);inputs[i]=item.querySelector('input');statuses[i]=item.querySelector('.gt-status')});
 }
 const output=(key,value)=>{root.querySelector(`[data-output="${key}"]`).textContent=value;};
 let active='half';
 function update(){
  const scores=inputs.map(e=>e.value.trim()===''?NaN:Number(e.value));let res=calculate(scores);
  inputs.forEach((e,i)=>{const ok=Number.isInteger(scores[i])&&scores[i]>=0&&scores[i]<=MODEL.assignments[i].max;e.setAttribute('aria-invalid',String(!ok));statuses[i].textContent=ok?(res?(res.counts[i]?'Counted':'Dropped'):'—'):'Invalid';statuses[i].dataset.dropped=String(!!res&&!res.counts[i]);});
  root.querySelectorAll('[data-preset]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.preset===active)));
  output('scenario',notes[active]??'Custom scenario. Edit any projected score or select a preset.');
  const notice=root.querySelector('[data-output="notice"]');const below=scores.some((v,i)=>v>0&&v<MODEL.assignments[i].max/2);
  notice.dataset.warning=String(!res||below);
  output('notice',!res?'Enter a whole number between 0 and the maximum for all 18 assignments.':below?'One or more positive scores are below the 50% floor. This is an alternative-policy experiment.':'0 means missing; positive scores below 50% model a different grading rule.');
  root.querySelector('.gt-scoreline').dataset.passing=String(!!res&&res.points>=2400);
  root.querySelector('.gt-fill').style.width=(res?res.percent:0)+'%';
  output('percent',res?Number(res.percent.toFixed(2))+'%':'—');
  output('grade',res?res.grade:'Incomplete');
  output('points',res?fmt(res.points)+' / 4,000 points':'No projected total until all scores are valid');
  output('delta',res?(res.points>=2400?fmt(res.points-2400)+' points above the passing threshold':fmt(2400-res.points)+' points to pass'):'');
  const max={Catcher:1600,Formative:600,Summative:1800};for(const cat of Object.keys(max))root.querySelector(`[data-total="${cat}"]`).textContent=res?fmt(res.totals[cat])+' / '+fmt(max[cat]):'— / '+fmt(max[cat]);
  return res;
 }
 function setPreset(key){active=key;presetScores(key).forEach((v,i)=>{inputs[i].value=String(v)});update()}
 const onClick=e=>{const b=e.target.closest('button[data-preset]');if(b&&root.contains(b))setPreset(b.dataset.preset)};
 const onInput=e=>{if(inputs.includes(e.target)){active=null;update()}};
 root.addEventListener('click',onClick);root.addEventListener('input',onInput);setPreset('half');
 return ()=>{root.removeEventListener('click',onClick);root.removeEventListener('input',onInput);root.replaceChildren();root.classList.remove('aqr-grade-tracker')};
}
