const assert=require('node:assert/strict'),engine=require('../../GuitarToolkit.Web/wwwroot/audio-score.js'),rhythm=require('../../GuitarToolkit.Web/wwwroot/jianpu-rhythm.js');
const notes=[60,62,64,65,67,69,71,72],frames=Array.from({length:450},(_,i)=>{const time=i*.02,index=Math.floor(time-.65),active=index>=0&&index<8;return{time,rms:active?.2:0,pitches:active?[{midi:notes[index],strength:.92,onset:time-.65-index<.08?.8:.1}]:[]};}),data={duration:9,frames};
const text="1=C4\ntime=4/4\ntempo=84\n1/4 ? 3/4 4/4 | 5/4 6/4 7/4 1'/4 |",settings={first:1,count:2,bpm:84,auto:true,mode:'mono'};
const result=engine.calibrate(text,data,settings);assert.equal(result.results[0].preview,'1/4 2/4 3/4 4/4');assert.equal(result.results[0].eligible,true);assert.equal(result.results[1].changed,false);assert.ok(Math.abs(result.fit.offset-.65)<.12);assert.ok(Math.abs(result.fit.bpm-60)<1.1);
assert.ok(engine.calibrate(text,data,{...settings,mode:'mix'}).results.every(r=>!r.eligible));
const wrong={duration:9,frames:frames.map(f=>({...f,pitches:f.pitches.length?[{midi:48,strength:.95,onset:.2}]:[]}))};assert.throws(()=>engine.calibrate(text,wrong,settings),/没有可靠匹配/);
assert.throws(()=>engine.calibrate('time=4/4\n? ? ? ? |',data,{...settings,count:1}),/已知旋律音太少/);
assert.throws(()=>engine.calibrate(text,{duration:1,frames:frames.slice(0,50)},settings),/不足/);
assert.throws(()=>engine.calibrate('time=5/4\n1/1 |',data,settings),/拍号/);
const shifted={duration:9,frames:frames.map(f=>({...f,pitches:f.pitches.map(p=>({...p,midi:p.midi-12}))}))};const octave=engine.calibrate(text,shifted,settings);assert.equal(octave.fit.shift,-12);assert.equal(octave.results[0].preview,'1/4 2/4 3/4 4/4','recording octave offset must preserve written register');
for(let units=1;units<=16;units++){const value=engine.duration('3',units),m=rhythm.analyze('time=4/4\n'+value).measures[0];assert.equal(m.known,units*120);assert.equal(m.invalid,false);}
for(let note=48;note<=84;note++){const p=engine.pitch(note,65);assert.equal(engine.midi(p,65),note);}
assert.ok(result.results.every(r=>rhythm.analyze('time=4/4\n'+r.preview).issues.length===0));
console.log('PASS: audio-derived missing pitch; tempo/offset alignment; octave preservation, mixed/unknown/mismatch/short/invalid guards; chromatic pitch and 16th-grid rhythm encoding.');
