'use strict';
// Integer ticks match the shared parser: 480 per quarter. This module suggests
// editable rhythm hypotheses; it never infers an unknown pitch from a deficit.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.GTJianpuRhythm=api;})(typeof window==='object'?window:globalThis,()=>{
 const quarter=480,denominators=[1,2,4,8,16,32];
 const durations=denominators.flatMap(den=>[0,1,2].map(dots=>({ticks:1920/den*[1,1.5,1.75][dots],suffix:'/'+den+'.'.repeat(dots),cost:({4:0,8:1,2:2,16:3,1:4,32:5})[den]+dots*2}))).sort((a,b)=>a.cost-b.cost);
 const byTicks=ticks=>durations.find(d=>d.ticks===ticks),beats=ticks=>Number((ticks/quarter).toFixed(4));
 function read(raw){
  const value=raw.replace(/[’′]/g,"'").replace(/，/g,','),m=value.match(/^([#b♯♭]?[0-7][',]*|\?)(?:\/(1|2|4|8|16|32))?(\.{0,2})$/);
  if(value==='-')return{kind:'extension',ticks:quarter};
  if(!m)return{kind:'invalid',ticks:0};
  const pitch=m[1],oct=pitch.match(/[',]+$/)?.[0]||'';
  if(oct.length>2||oct.includes("'")&&oct.includes(',')||pitch.includes('0')&&pitch!=='0')return{kind:'invalid',ticks:0};
  const unknown=pitch==='?',bare=unknown&&!m[2]&&!m[3],ticks=bare?0:1920/Number(m[2]||4)*[1,1.5,1.75][(m[3]||'').length];
  return{kind:unknown?'unknown':'note',pitch,bare,ticks};
 }
 function analyze(text){
  const measures=[],errors=[];if(text.length>200000)errors.push('简谱超过 200000 字符，请分段校对。');let meter='4/4',meterExplicit=false,hasBody=false,tokens=[],event=null;
  function finish(){if(!tokens.length)return;const known=tokens.reduce((sum,t)=>sum+t.ticks,0),unknown=tokens.some(t=>t.kind==='unknown'),invalid=tokens.some(t=>t.kind==='invalid'),start=tokens[0].start,end=tokens.at(-1).end;
   measures.push({number:measures.length+1,start,end,text:text.slice(start,end),tokens,known,unknown,invalid,beats:beats(known),events:tokens.filter(t=>t.event).map(t=>t.event),editable:!/^\s*\/\//m.test(text.slice(start,end))});tokens=[];event=null;}
  for(const line of text.matchAll(/[^\r\n]+/g)){
   const trimmed=line[0].trim().replace(/^\uFEFF/,'');if(!trimmed||trimmed.startsWith('//'))continue;
   const header=trimmed.match(/^(title|标题|1|time|拍号|tempo|BPM|速度)\s*=\s*(.+)$/i);
   if(header){if(hasBody)errors.push('头信息须放在音符之前。');const name=header[1].toLowerCase(),value=header[2].trim();
    if(name==='time'||name==='拍号'){meter=value;meterExplicit=true;if(!['2/4','3/4','4/4','6/8'].includes(meter))errors.push('拍号支持 2/4、3/4、4/4、6/8。');}
    if(name==='1'&&!/^[A-Ga-g][#b♯♭]?[3-5]?$/.test(value))errors.push('请检查调号。');
    if(['tempo','bpm','速度'].includes(name)&&(!/^\d+$/.test(value)||Number(value)<30||Number(value)>240))errors.push('速度须为 30–240 BPM。');continue;
   }
   hasBody=true;for(const match of line[0].matchAll(/[|｜]+|[^\s|｜]+/g)){
    if(/^[|｜]+$/.test(match[0])){finish();continue;}
    const token={raw:match[0],start:line.index+match.index,end:line.index+match.index+match[0].length,...read(match[0])};
    if(token.kind==='extension'){if(!event)token.kind='invalid';else{event.end=token.end;event.ticks+=quarter;}}
    else if(token.kind==='note'||token.kind==='unknown'){event={start:token.start,end:token.end,pitch:token.pitch,ticks:token.ticks,bare:token.bare,tokenIndex:tokens.length};token.event=event;}else event=null;
    tokens.push(token);
   }
  }
  finish();const [n,d]=meter.split('/').map(Number),target=errors.length?0:n*1920/d;
  for(const m of measures){m.expected=beats(target);m.target=target;m.deficit=target-m.known;m.valid=!errors.length&&!m.unknown&&!m.invalid&&m.known===target;}
  return{text,meter,meterExplicit,target,errors,measures,issues:measures.filter(m=>!m.valid)};
 }
 function combinations(total,count,limit=8){
  const found=[];let visited=0;
  function visit(left,remaining,parts){if(++visited>10000)return;if(remaining===0){if(left===0)found.push(parts);return;}if(left<=0)return;for(const d of durations){if(d.ticks>left)continue;visit(left-d.ticks,remaining-1,[...parts,d]);}}
  visit(total,count,[]);return found.sort((a,b)=>a.reduce((s,d)=>s+d.cost,0)-b.reduce((s,d)=>s+d.cost,0)).slice(0,limit);
 }
 function patch(text,edits){let result=text;for(const e of [...edits].sort((a,b)=>b.start-a.start))result=result.slice(0,e.start)+e.text+result.slice(e.end);return result;}
 function suggestions(analysis,number){
  const m=analysis.measures.find(m=>m.number===number),found=[],seen=new Set();if(!m||m.valid||analysis.errors.length||m.invalid||!m.editable||!m.target)return found;
  const bare=m.tokens.filter(t=>t.bare),local=edits=>edits.map(e=>({...e,start:e.start-m.start,end:e.end-m.start}));
  const add=(label,edits,assumption)=>{const preview=patch(m.text,local(edits));if(seen.has(preview))return;const check=analyze('time='+analysis.meter+'\n'+preview);if(check.errors.length||check.measures.length!==1||check.measures[0].invalid||check.measures[0].known!==m.target||check.measures[0].tokens.some(t=>t.bare))return;
   seen.add(preview);found.push({label,preview,assumption,unknown:check.measures[0].unknown});};
  if(bare.length&&bare.length<=4&&m.deficit>0){
   for(const parts of combinations(m.deficit,bare.length,4))add('给问号分配时值：'+parts.map(d=>beats(d.ticks)+' 拍').join('＋'),bare.map((t,i)=>({start:t.start,end:t.end,text:'?'+parts[i].suffix})),'假设每个问号对应一个漏识音；音高待填。');
   if(bare.length===1)for(const count of [2,3])for(const parts of combinations(m.deficit,count,2))add('问号处拆为 '+count+' 个音：'+parts.map(d=>beats(d.ticks)+' 拍').join('＋'),[{start:bare[0].start,end:bare[0].end,text:parts.map(d=>'?'+d.suffix).join(' ')}],'假设问号处漏了多个音；每个音高均须对照原谱填写。');
   return found.slice(0,8);
  }
  if(bare.length)return found;
  if(m.deficit!==0){
   const changes=m.events.filter(e=>!e.bare).map(e=>({e,d:byTicks(e.ticks+m.deficit)})).filter(c=>c.d).sort((a,b)=>a.d.cost-b.d.cost||b.e.start-a.e.start);
   for(const {e,d} of changes.slice(0,3))add('修改第 '+(e.tokenIndex+1)+' 组时值：'+beats(e.ticks)+' → '+beats(d.ticks)+' 拍',[{start:e.start,end:e.end,text:e.pitch+d.suffix}],'假设音符时值或延音线漏识；保留该音高。');
   if(changes.length<3){const edits=m.events.filter(e=>!e.bare).slice(0,32).flatMap(e=>durations.filter(d=>d.ticks!==e.ticks&&Math.abs(d.ticks-e.ticks)<Math.abs(m.deficit)).map(d=>({e,d,delta:d.ticks-e.ticks})));let count=0;
    outer:for(let i=0;i<edits.length;i++)for(let j=i+1;j<edits.length;j++){const a=edits[i],b=edits[j];if(a.e===b.e||a.delta+b.delta!==m.deficit)continue;add('同时修改第 '+(a.e.tokenIndex+1)+'、'+(b.e.tokenIndex+1)+' 组时值',[a,b].map(({e,d})=>({start:e.start,end:e.end,text:e.pitch+d.suffix})),'假设两处时值误识；两个音高均保留。');if(++count>=2)break outer;}
   }
   if(m.deficit>0){for(const parts of [combinations(m.deficit,1,1)[0],combinations(m.deficit,2,1)[0]].filter(Boolean))add('末尾补休止：'+parts.map(d=>beats(d.ticks)+' 拍').join('＋'),[{start:m.end,end:m.end,text:' '+parts.map(d=>'0'+d.suffix).join(' ')}],'仅在原谱相应位置确有休止时采用；实际休止位置可在编辑区调整。');
    for(const parts of [combinations(m.deficit,1,1)[0],combinations(m.deficit,2,1)[0]].filter(Boolean))add('末尾补待确认音：'+parts.map(d=>beats(d.ticks)+' 拍').join('＋'),[{start:m.end,end:m.end,text:' '+parts.map(d=>'?'+d.suffix).join(' ')}],'假设漏音，位置可编辑；音高不可由总拍数推断。');}
  }
  return found.slice(0,9);
 }
 function validateMeasures(text){const a=analyze(text);if(a.errors.length||!a.measures.length)return null;return{measures:a.measures.length,issues:a.issues.map(m=>({number:m.number,beats:m.beats,expected:m.expected,unknown:m.unknown||m.invalid,valid:m.valid}))};}
 return{analyze,suggestions,read,patch,validateMeasures,beats};
});
