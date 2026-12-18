'use strict';
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./jianpu-rhythm.js'):root.GTJianpuRhythm);if(typeof module==='object'&&module.exports)module.exports=api;else root.GTAudioScore=api;})(typeof window==='object'?window:globalThis,rhythm=>{
 const scale=[0,2,4,5,7,9,11],chromatic=['1','#1','2','b3','3','4','#4','5','b6','6','b7','7'];
 function tonic(text){const m=text.match(/^\s*1\s*=\s*([A-Ga-g])([#b♯♭]?)([3-5]?)\s*$/m);if(!m)return 60;return(Number(m[3]||4)+1)*12+'C D EF G A B'.indexOf(m[1].toUpperCase())+(['#','♯'].includes(m[2])?1:['b','♭'].includes(m[2])?-1:0);}
 function midi(pitch,root){const m=pitch?.match(/^([#b♯♭]?)([1-7])([',]*)$/);return m?root+scale[Number(m[2])-1]+(m[1]==='#'||m[1]==='♯'?1:m[1]==='b'||m[1]==='♭'?-1:0)+12*([...m[3]].filter(c=>c==="'").length-[...m[3]].filter(c=>c===',').length):null;}
 function pitch(value,root){const delta=value-root,octave=Math.floor(delta/12);if(Math.abs(octave)>2)return'?';return chromatic[(delta%12+12)%12]+(octave>=0?"'".repeat(octave):','.repeat(-octave));}
 function duration(value,units){const ticks=units*120;for(const den of [1,2,4,8,16,32])for(let dots=0;dots<=2;dots++)if(1920/den*[1,1.5,1.75][dots]===ticks)return value+'/'+den+'.'.repeat(dots);const whole=Math.floor(units/4),remainder=units%4;return value+(remainder===1?'/16':remainder===2?'/8':'/8.')+' -'.repeat(whole);}
 function calibrate(text,data,options){
  const analysis=rhythm.analyze(text);if(analysis.errors.length)throw Error(analysis.errors.join(' '));if(!analysis.measures.length)throw Error('请先载入可编辑简谱。');
  const first=Number(options.first),count=Number(options.count),bpm=Number(options.bpm);if(!Number.isInteger(first)||first<1||!Number.isInteger(count)||count<1||count>16||bpm<30||bpm>240)throw Error('请检查起始小节、1–16 小节数量和速度。');
  const measures=analysis.measures.slice(first-1,first-1+count);if(!measures.length)throw Error('起始小节超出简谱范围。');
  if(measures.some(m=>!m.editable||m.invalid))throw Error('选中小节含不支持的符号或跨行注释，请先在文本中校正。问号可以保留。');
  const root=tonic(text),barBeats=analysis.target/480,anchors=[],written=[];
  measures.forEach((m,i)=>{const missing=m.tokens.filter(t=>t.bare).length,allocation=missing?Math.max(0,m.deficit)/missing:0;let time=i*barBeats;for(const e of m.events){const length=(e.ticks+(e.bare?allocation:0))/480,note=midi(e.pitch,root);if(note!==null){anchors.push({time,duration:length,midi:note});written.push(note);}time+=length;}});
  if(!data.frames?.length)throw Error('没有检测到音频帧。');
  const step=.02,grid=Array.from({length:Math.ceil(data.duration/step)+1},()=>null);let fi=0;for(let i=0;i<grid.length;i++){const t=i*step;while(fi+1<data.frames.length&&Math.abs(data.frames[fi+1].time-t)<Math.abs(data.frames[fi].time-t))fi++;grid[i]=data.frames[fi];}
  const frame=t=>t<0||t>=data.duration?null:grid[Math.min(grid.length-1,Math.round(t/step))];
  const strength=(t,note)=>frame(t)?.pitches.find(p=>p.midi===note)?.strength||0;
  const sampled=anchors.filter((_,i)=>i%Math.max(1,Math.ceil(anchors.length/80))===0),totalBeats=measures.length*barBeats;
  function evaluate(speed,offset,shift){if(offset<0||offset+totalBeats*60/speed>data.duration+.08)return null;let sum=0,matches=0;for(const a of sampled){const start=offset+a.time*60/speed,mid=start+Math.max(.08,a.duration*.5*60/speed),n=a.midi+shift,s=strength(mid,n),edge=Math.max(0,strength(start+.08,n)-strength(start-.06,n));sum+=s+.3*edge;if(s>.3)matches++;}return{bpm:speed,offset,shift,score:sampled.length?sum/sampled.length:0,match:sampled.length?matches/sampled.length:0};}
  let fit=null;
  if(options.auto){
   if(sampled.length<4||new Set(sampled.map(a=>a.midi%12)).size<2)throw Error('已知旋律音太少，无法可靠自动对齐。请关闭自动对齐，手动定位起点并指定速度。');
   for(let speed=30;speed<=240;speed+=2)for(let offset=0;offset<=Math.min(12,data.duration-totalBeats*60/speed+.01);offset+=.1)for(const shift of [-12,0,12]){const f=evaluate(speed,offset,shift);if(f&&(!fit||f.score>fit.score))fit=f;}
   if(fit){const coarse=fit;for(let speed=Math.max(30,coarse.bpm-2);speed<=coarse.bpm+2;speed+=.25)for(let offset=Math.max(0,coarse.offset-.13);offset<=coarse.offset+.13;offset+=.01){const f=evaluate(speed,offset,coarse.shift);if(f&&f.score>fit.score)fit=f;}}
  }else for(const shift of sampled.length?[-12,0,12]:[0]){const f=evaluate(bpm,0,shift);if(f&&(!fit||f.score>fit.score))fit=f;}
  if(!fit)throw Error('所选音频片段不足以覆盖这些小节，请减少小节数或重新定位音频起点。');
  if(sampled.length>=4&&fit.match<.5)throw Error('音频与当前谱段没有可靠匹配。请检查起始小节、音频位置、速度和调号；伴奏或不同版本也可能造成不匹配。');
  const low=Math.max(36,(written.length?Math.min(...written):root-12)+fit.shift-4),high=Math.min(102,(written.length?Math.max(...written):root+18)+fit.shift+4),results=[];
  const levels=data.frames.map(f=>f.rms).sort((a,b)=>a-b),quietThreshold=Math.max(.00001,levels[Math.floor(levels.length*.95)]*.012);
  for(let index=0;index<measures.length;index++){
   const m=measures[index],start=fit.offset+index*barBeats*60/fit.bpm,end=start+barBeats*60/fit.bpm,cells=[];
   for(let q=0;q<Math.round(barBeats*4);q++){
    const center=start+(q+.5)*.25*60/fit.bpm,points=[-.25,0,.25].map(d=>frame(center+d*.25*60/fit.bpm)).filter(Boolean),scores=new Map();let rms=0;
    for(const f of points){rms+=f.rms;for(const p of f.pitches)if(p.midi>=low&&p.midi<=high)scores.set(p.midi,(scores.get(p.midi)||0)+p.strength/points.length);}
    const ranked=[...scores].sort((a,b)=>b[1]-a[1]),top=ranked[0],second=ranked[1]?.[1]||0,quiet=rms/Math.max(1,points.length)<quietThreshold;
    const note=quiet?0:top&&top[1]>=.3?top[0]:'?',ambiguous=!!top&&second>top[1]*.75;
    const onsetTime=start+q*.25*60/fit.bpm,attacks=[-.02,.02,.06].map(d=>frame(onsetTime+d)?.pitches.find(p=>p.midi===note)?.onset||0),attack=Math.max(...attacks)>.5;
    cells.push({note,strength:top?.[1]||0,ambiguous,attack});
   }
   const runs=[];for(const c of cells){const previous=runs.at(-1);if(previous&&previous.note===c.note&&!(c.attack&&previous.units>=2))previous.units++;else runs.push({note:c.note,units:1});}
   const preview=runs.map(r=>duration(r.note===0?'0':r.note==='?'?'?':pitch(r.note-fit.shift,root),r.units)).join(' '),check=rhythm.analyze('time='+analysis.meter+'\n'+preview).measures[0];
   const coverage=cells.filter(c=>c.note!=='?').length/cells.length,ambiguity=cells.filter(c=>c.ambiguous).length/cells.length,mean=cells.reduce((s,c)=>s+c.strength,0)/cells.length,repeated=m.events.some((e,i)=>i>0&&e.pitch===m.events[i-1].pitch)&&runs.length<m.events.length,offGrid=m.events.some(e=>!e.bare&&e.ticks%120!==0),eligible=options.mode==='mono'&&sampled.length>=4&&fit.match>=.65&&coverage===1&&ambiguity<.15&&mean>=.45&&!repeated&&!offGrid&&check&&!check.unknown&&!check.invalid;
   const signature=m=>JSON.stringify(m.events.map(e=>[e.pitch==='0'?0:midi(e.pitch,root)??'?',e.ticks,!!e.bare]));
   const changed=signature(m)!==signature(check);
   results.push({number:m.number,start,end,source:m.text,preview,unknown:!!check?.unknown,eligible,changed,coverage,ambiguity,mean,applyStart:m.start,applyEnd:m.end,reason:check?.unknown?'检测仍有未知音，请试听后手动校对。':offGrid?'原谱含当前网格以外的时值，请试听并核对。':options.mode!=='mono'?'带伴奏录音：须试听并确认本小节。':eligible?'信号较清晰，可试听后采用。':'音高重叠或信号较弱，须试听确认。'});
  }
  return{fit,results,meter:analysis.meter};
 }
 return{calibrate,tonic,midi,pitch,duration};
});
