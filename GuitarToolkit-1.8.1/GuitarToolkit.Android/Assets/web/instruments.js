/* Original vector interface components; no reference-app artwork or branding is used. */
(function (global) {
 'use strict';
 const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const styles = [
  {id:'trace',name:'轨迹琴头',description:'观察音高变化，逐弦调准',label:'音高轨迹'},
  {id:'ruler',name:'游标琴头',description:'刻度清楚，快速找到中心',label:'线性游标'},
  {id:'dial',name:'弧形仪表',description:'大字音名，专注细微偏差',label:'精细仪表'}
 ];
 const clamp = (n,a,b) => Math.max(a,Math.min(b,n));
 function midi(note) {const m=/^([A-G])([#b]?)([0-8])$/.exec(note);if(!m)return NaN;return (Number(m[3])+1)*12+{C:0,D:2,E:4,F:5,G:7,A:9,B:11}[m[1]]+(m[2]==='#'?1:m[2]==='b'?-1:0);}
 function frequency(note,reference=440){return reference*Math.pow(2,(midi(note)-69)/12);}
 function noteLabel(note){const m=/^([A-G][#b]?)(\d)$/.exec(note);return m?esc(m[1])+'<sub>'+m[2]+'</sub>':esc(note);}
 function evaluatePitch(frame,notes,selected,automatic,reference=440) {
  const valid=Number.isFinite(frame?.frequency)&&frame.frequency>30&&frame.frequency<2000&&frame.volume>=.005;
  if(!valid)return {valid:false,index:clamp(selected,0,5),cents:0,status:'waiting',frequency:0};
  const errors=notes.map(note=>1200*Math.log2(frame.frequency/frequency(note,reference)));
  let index=clamp(selected,0,5);
  if(automatic){const nearest=errors.reduce((best,n,i)=>Math.abs(n)<Math.abs(errors[best])?i:best,0);if(nearest===index||Math.abs(errors[nearest])+18<Math.abs(errors[index]))index=nearest;}
  const cents=errors[index];
  return {valid:true,index,cents,status:Math.abs(cents)<=(global.GTTuningSession?.policy.tolerance??5)+1e-6?'in':cents<0?'flat':'sharp',frequency:frame.frequency};
 }

 function headstock(notes,selected,preview=false,prefix='main') {
  const id=prefix+'-wood';
  let svg=`<svg class="headstock-art" viewBox="0 0 360 336" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#486d5b"/><stop offset=".52" stop-color="#294e3d"/><stop offset="1" stop-color="#132d22"/></linearGradient></defs><path d="M154 300L150 262Q140 245 137 226L117 66Q146 54 155 35Q180 19 205 35Q214 54 243 66L223 226Q220 245 210 262L206 336H154Z" fill="url(#${id})" stroke="#9cb79c" stroke-width="1.2"/><path d="M154 336V263M206 336V263" stroke="#d2b77d" stroke-width="3"/><path d="M141 74Q162 73 179 43M145 91Q175 99 211 73M154 141Q184 154 220 131M159 197Q184 212 213 187" fill="none" stroke="#acc6ae" stroke-opacity=".12"/><path d="M174 69L180 59L186 69L180 79Z" fill="#e8c68d"/><text x="180" y="102" text-anchor="middle" fill="#d5dfcd" font-size="10" letter-spacing="3">G T</text>`;
  const anchors=[[0,141,218],[1,135,162],[2,129,106],[3,231,106],[4,225,162],[5,219,218]];
  for(const [i,x,y] of anchors){const left=i<3;const px=left?x-23:x+23;svg+=`<g data-string-peg="${i}" class="tuner-peg ${i===selected?'active':''}"><path d="M${x} ${y}H${px}" stroke-width="7"/><rect x="${left?px-17:px-1}" y="${y-13}" width="18" height="26" rx="7"/><circle cx="${x}" cy="${y}" r="6"/></g>`;}
  for(const [i,x,y] of anchors)svg+=`<path data-string-wire="${i}" class="tuner-wire ${i===selected?'active':''}" d="M${159+i*8.5} 336V267L${x} ${y}" stroke-width="${2.2-i*.2}"/>`;
  svg+='<path d="M152 265H208" stroke="#f1e3c7" stroke-width="7"/><path d="M155 281H205M155 311H205" stroke="#7c9a7d" stroke-width="2"/></svg>';
  if(preview)return svg;
  const positions=['left bottom','left middle','left top','right top','right middle','right bottom'];
  return `<div class="headstock-shell">${svg}${notes.map((note,i)=>`<button class="tuner-string ${positions[i]} ${i===selected?'active':''}" data-tuner-string="${i}" aria-pressed="${i===selected}" aria-label="锁定第 ${6-i} 弦 ${esc(note)}"><span>${noteLabel(note)}</span><small>${6-i} 弦</small></button>`).join('')}</div>`;
 }

 function trace(preview=false){return `<svg class="pitch-trace ${preview?'mini':''}" viewBox="0 0 320 110" aria-hidden="true"><path d="M16 20H304M16 55H304M16 90H304" class="signal-grid"/><path d="M160 12V98" class="signal-center"/><text x="18" y="16">+50</text><text x="18" y="106">−50</text><text x="286" y="51">0</text><path ${preview?'':'id="pitchTrace"'} d="${preview?'M28 86L58 78L84 83L109 63L138 68L164 53L196 54L229 52L258 56L292 55':'M18 55H302'}" class="signal-path"/><circle ${preview?'':'id="pitchPoint"'} cx="${preview?292:302}" cy="55" r="5" class="signal-point"/></svg>`;}
 function ruler(preview=false){let svg='<svg class="pitch-ruler" viewBox="0 0 320 110" aria-hidden="true"><rect x="12" y="20" width="296" height="54" rx="12" class="ruler-bed"/><rect x="151" y="22" width="18" height="50" rx="6" class="ruler-sweet"/>';
  for(let c=-50;c<=50;c+=5){const x=160+c*2.7;svg+=`<path d="M${x} ${c%25===0?35:46}V66" class="ruler-tick"/>`;if(c%25===0)svg+=`<text x="${x}" y="92" text-anchor="middle">${c>0?'+':''}${c}</text>`;}
  return svg+`<g ${preview?'':'id="rulerNeedle"'} transform="translate(160 0)" class="ruler-needle"><path d="M-5 12L0 20L5 12Z"/><path d="M0 22V72"/></g></svg>`;
 }
 function dial(preview=false){let svg='<svg class="pitch-dial" viewBox="0 0 320 190" aria-hidden="true"><path d="M33 116A142 142 0 0 1 287 116" class="dial-arc"/><path d="M143 29A142 142 0 0 1 177 29" class="dial-sweet"/>';
  for(let c=-50;c<=50;c+=5){const a=c/50*64*Math.PI/180,x=160+142*Math.sin(a),y=170-142*Math.cos(a),r=c%25===0?124:131;svg+=`<path d="M${x} ${y}L${160+r*Math.sin(a)} ${170-r*Math.cos(a)}" class="dial-tick"/>`;}
  svg+=`<g ${preview?'':'id="dialNeedle"'} transform="rotate(0 160 170)" class="dial-needle"><path d="M160 171V43"/><circle cx="160" cy="170" r="7"/></g><text x="29" y="145" class="dial-side">♭</text><text x="285" y="145" class="dial-side">♯</text></svg>`;return svg;
 }
 function stage(mode,notes,selected){return `<div class="tuner-stage ${mode}" data-status="waiting"><div class="tuner-stage-top"><span>${styles.find(s=>s.id===mode)?.label||styles[0].label}</span><span id="tunerStatus" class="tuner-live-status">等待声音</span></div>${mode==='dial'?dial():mode==='ruler'?ruler():trace()}<div class="tuner-readout"><strong id="tunerTarget">${noteLabel(notes[selected])}</strong><div><b id="frequency">— Hz</b><small id="tunerTargetFrequency">目标 — Hz</small><small id="cents">等待拨弦</small></div></div><p id="tuningInstruction" class="tuner-instruction">请拨动第 ${6-selected} 弦</p><div id="tuningHold" class="tuning-hold" role="progressbar" aria-label="本弦稳定完成进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>${mode==='dial'?`<div class="dial-strings">${notes.map((n,i)=>`<button data-tuner-string="${i}" class="tuner-string compact ${i===selected?'active':''}" aria-pressed="${i===selected}" aria-label="锁定第 ${6-i} 弦 ${n}"><span>${noteLabel(n)}</span><small>${6-i} 弦</small></button>`).join('')}</div>`:headstock(notes,selected)}<div class="tuner-direction"><span>♭ 偏低 · 轻拧紧</span><span>偏高 · 轻放松 ♯</span></div></div>`;}
 function previews(selected){return styles.map((style,i)=>`<button class="tuner-style-choice ${selected===style.id?'selected':''}" role="radio" aria-checked="${selected===style.id}" data-tuner-style="${style.id}" tabindex="${selected===style.id?0:-1}"><span class="tuner-preview ${style.id}">${style.id==='dial'?dial(true):`<span class="mini-signal">${style.id==='trace'?trace(true):ruler(true)}</span><span class="mini-neck">${headstock([],0,true,'preview-'+style.id)}</span>`}</span><span class="style-copy"><small>0${i+1}</small><b>${style.name}</b><em>${style.description}</em></span><span class="style-check">${selected===style.id?'✓':'○'}</span></button>`).join('');}

 function chordDiagram(chord,compact=false){
  const frets=chord.frets,base=Math.max(1,chord.baseFret),fingers=chord.fingers,barres=chord.barres||[];
  let svg=`<svg viewBox="0 0 210 232" class="finger-diagram ${compact?'compact':''}" role="img" aria-label="${esc(chord.displayName||chord.root)} 和弦指法，第六弦在左，第一弦在右"><title>${esc(frets.map((f,i)=>`${6-i}弦${f<0?'不弹':f===0?'空弦':f+'品'}`).join('，'))}</title>`;
  for(let f=0;f<=5;f++)svg+=`<path d="M38 ${55+f*28}H173" class="chord-fret ${f===0&&base===1?'nut':''}"/>`;
  for(let s=0;s<6;s++){const x=38+s*27;svg+=`<path d="M${x} 55V195" class="chord-string" stroke-width="${1.6-s*.16}"/><text x="${x}" y="218" text-anchor="middle" class="chord-string-number">${6-s}</text>`;if(frets[s]<=0)svg+=`<text x="${x}" y="38" text-anchor="middle" class="chord-open">${frets[s]<0?'×':'○'}</text>`;}
  svg+=`<text x="10" y="73" class="chord-position">${base}</text>`;
  for(const barre of barres){const x=38+(6-barre.fromString)*27,width=(barre.fromString-barre.endString)*27,y=55+(barre.fret-base+.5)*28;svg+=`<rect x="${x-8}" y="${y-8}" width="${width+16}" height="16" rx="8" class="chord-barre"/><text x="${x+width/2}" y="${y+3.5}" text-anchor="middle" class="chord-finger">${barre.finger}</text>`;}
  frets.forEach((f,s)=>{if(f<=0)return;const finger=fingers?.[s],covered=barres.some(b=>b.fret===f&&b.finger===finger&&6-s<=b.fromString&&6-s>=b.endString);if(covered)return;const x=38+s*27,y=55+(f-base+.5)*28;svg+=`<circle cx="${x}" cy="${y}" r="9" class="chord-dot"/>`;if(finger)svg+=`<text x="${x}" y="${y+3.5}" text-anchor="middle" class="chord-finger">${finger}</text>`;});
  return svg+'</svg>';
 }
 global.GTInstruments={styles,midi,frequency,noteLabel,evaluatePitch,stage,previews,chordDiagram};
})(window);
