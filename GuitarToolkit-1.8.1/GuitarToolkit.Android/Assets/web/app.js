'use strict';
if (!window.structuredClone) window.structuredClone = value => JSON.parse(JSON.stringify(value));
if (!Array.prototype.at) Object.defineProperty(Array.prototype,'at',{value:function(i){return this[i<0?this.length+i:i];}});
const $ = id => document.getElementById(id);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const modules = [
 ['tuner','♮','调音器','实时麦克风调音'],['metronome','♩','节拍器','找到练习的节奏'],['chords','♬','和弦库','指法、音色与收藏'],
 ['scales','≋','音阶指板','点击指板试听'],['intervals','◉','音程训练','听辨与答题统计'],['progressions','▥','和弦进行','预设与自由编配'],
 ['inspiration','✦','创作灵感','离线和声模型'],['melody','♫','旋律创作','模型、钢琴与编辑'],['circle','◌','五度圈','探索调性关系'],
 ['tabs','☷','吉他谱','曲谱库与多轨播放'],['lesson','▶','杜丘之歌','全曲视频与分段练习'],['scoreImage','▧','图片乐谱','离线识谱与 MusicXML'],['jianpu','↗','简谱指弹','识谱、编配与导出'],['settings','⚙','设置','声音、主题与备份']
];
const pending = new Map(); let requestId = 0;
function native(command, args = {}) {
 return new Promise((resolve,reject) => { const id = ++requestId; pending.set(id,{resolve,reject});
  const message = JSON.stringify({id,command,args});
  if (window.__nativeTest) window.__nativeTest(message);
  else { try { prompt('GT:' + message,''); } catch(error) { pending.delete(id); reject(error); } }
 });
}
window.resolveNative = (id,success,value) => { const task=pending.get(id); if(!task)return; pending.delete(id); success?task.resolve(value):task.reject(new Error(value)); };
let toastTimer;
function toast(message) { $('toast').textContent=message; $('toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),6500); }
let busyCount=0;
async function busy(message, action, recognition=false) {
 busyCount++; $('busyText').textContent=message; $('busy').hidden=false; $('busyCancel').style.display=recognition?'block':'none';
 try { return await action(); } finally { if(--busyCount===0)$('busy').hidden=true; }
}
function on(id,action,event='click') { $(id).addEventListener(event,async e=>{try{await action(e);}catch(error){toast(error.message||String(error));}}); }
function optionList(element,items,value,name) { element.replaceChildren(...items.map((item,i)=>{const o=document.createElement('option');o.value=value?value(item,i):String(i);o.textContent=name?name(item,i):String(item);return o;})); }
const load = (key,fallback) => {try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
function store(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{toast('本机存储空间不足，请导出备份。');}}
let catalog, currentPage='home', player, metroRunning=false, generated=[], melody=[], selectedMelody=-1, arrangement=null, voicings=[], chordIndex=0;
let progression=[], currentTab=null, circleIndex=0, rangeStart=null, rangeEnd=null;
let favorites=load('favorites',[]), savedProgressions=load('progressions',[]), savedMelodies=load('melodies',[]), tabFavorites=load('tabFavorites',[]);
let tunerStyle=load('tunerUi','trace'), selectedString=Number(load('tunerString',0)), tunerRunning=false, lastTunerFrame=null, pitchHistory=[], referenceUntil=0;
let currentCommon=null, commonRequest=0;
const androidTuner=location.hostname==='guitartoolkit.local';
const tuningSession=new GTTuningSession.Session({mobile:androidTuner,quick:load('quickTune',true)});
$('quickTuneSettings').hidden=!androidTuner;
$('standardTuneTiming').hidden=androidTuner;
$('quickTune').checked=tuningSession.quick;
on('quickTune',()=>{
 tuningSession.quick=androidTuner&&$('quickTune').checked;
 store('quickTune',tuningSession.quick);
 tuningSession.interrupt();
 paintTunerReading(lastTunerFrame);
},'change');
if(!GTInstruments.styles.some(s=>s.id===tunerStyle))tunerStyle='trace';
if(!Number.isInteger(selectedString)||selectedString<0||selectedString>5)selectedString=0;
const noteNames=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
function noteMidi(name) {const m=/^([A-G])([#b]?)(\d)$/.exec(name);if(!m)return 60;let n={'C':0,'D':2,'E':4,'F':5,'G':7,'A':9,'B':11}[m[1]]+(m[2]==='#'?1:m[2]==='b'?-1:0);return (Number(m[3])+1)*12+n;}
function midiName(n){return noteNames[(n%12+12)%12]+(Math.floor(n/12)-1);}
function chip(text,action,selected=false){const b=document.createElement('button');b.textContent=text;b.className=selected?'selected':'';b.onclick=()=>Promise.resolve(action?.()).catch(e=>toast(e.message));return b;}
function notesToPlay(midis,duration=1){return midis.map((m,i)=>({midi:m,start:i*duration,beats:duration}));}
async function playNotes(notes,tempo=84,loop=false){await native('playNotes',{notes,tempo,loop});}
async function go(page){
 if(page===currentPage)return;
 if(currentPage==='tuner'){tunerRunning=false;tuningSession.interrupt();await native('stopTuner');lastTunerFrame=null;paintTunerReading(null);}
 if(currentPage==='tabs')player?.pause();
 if(currentPage==='scoreImage')window.pauseOfflineScore?.();
 if(currentPage==='videoReview')window.pauseVideoReview?.();
 if(currentPage==='lesson')window.duqiuLesson.close();
 if(currentPage==='metronome'&&metroRunning){await native('stopMetronome');metroRunning=false;updateMetro();}
 document.querySelectorAll('.page').forEach(e=>e.classList.toggle('active',e.id===page));
 currentPage=page; $('pageTitle').textContent=modules.find(m=>m[0]===page)?.[2]||(page==='about'?'关于':'吉他工具箱');
 $('back').style.visibility=page==='home'?'hidden':'visible';document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===page));window.scrollTo(0,0);
 if(page==='tabs'){initPlayer();await refreshTabs();setTimeout(()=>player?.render(),100);}
 if(page==='videoReview')await window.openVideoReview?.();
 if(page==='lesson')await window.duqiuLesson.open();
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-page]');if(b)go(b.dataset.page).catch(e=>toast(e.message));});
on('back',()=>go('home'));
on('stopAll',async()=>{window.pauseVideoReview?.();window.duqiuLesson.pause();await native('stop');player?.stop();metroRunning=false;tunerRunning=false;lastTunerFrame=null;paintTunerReading(null);updateMetro();toast('声音和麦克风已停止');});
window.onNativeEvent=(name,data)=>{
 if(name==='tuner'&&tunerRunning&&Date.now()>referenceUntil){paintTunerReading(data,true);}
 if(name==='beat')document.querySelectorAll('#beatDots i').forEach((e,i)=>e.classList.toggle('on',i===data.beat));
 if(name==='pause'){player?.pause();window.pauseOfflineScore?.();window.pauseVideoReview?.();window.duqiuLesson?.pause();metroRunning=false;tunerRunning=false;lastTunerFrame=null;paintTunerReading(null);updateMetro();}
 if(name==='error'){if(currentPage==='tuner'){tunerRunning=false;paintTunerReading(null);}toast(data.message);}
};

function tuningNotes(){return catalog?.tunings[Number($('tuning').value)]?.notes||['E2','A2','D3','G3','B3','E4'];}
function renderTunerInstrument(){
 $('tunerInstrument').innerHTML=GTInstruments.stage(tunerStyle,tuningNotes(),selectedString);
 $('tunerStyleName').textContent=GTInstruments.styles.find(s=>s.id===tunerStyle).name;
 $('tunerStyleGallery').innerHTML=GTInstruments.previews(tunerStyle);
 paintTunerReading(lastTunerFrame);
}
function paintTunerReading(frame,append=false){
 const stage=$('tunerInstrument').firstElementChild;if(!stage)return;
 const notes=tuningNotes(),reading=GTInstruments.evaluatePitch(tunerRunning?frame:null,notes,selectedString,$('tunerAuto').checked,Number($('referenceA').value)||440);
 if(!tunerRunning)tuningSession.interrupt();
 const at=androidTuner&&Number.isFinite(frame?.captureMs)?frame.captureMs:performance.now();
 const completion=append?tuningSession.update(reading,at):null;
 if(completion?.held)return;
 if(append)lastTunerFrame=frame;
 if(reading.index!==selectedString){selectedString=reading.index;pitchHistory=[];store('tunerString',selectedString);}
 stage.dataset.status=reading.status;
 const target=notes[selectedString];
 if($('tunerTarget').dataset.note!==target){
  $('tunerTarget').dataset.note=target;
  $('tunerTarget').innerHTML=GTInstruments.noteLabel(target);
 }
 $('frequency').textContent=reading.valid?`实测 ${reading.frequency.toFixed(2)} Hz`:'实测 — Hz';
 $('tunerTargetFrequency').textContent=`目标 ${GTInstruments.frequency(notes[selectedString],Number($('referenceA').value)||440).toFixed(2)} Hz`;
 $('cents').textContent=reading.valid?`${reading.cents>0?'+':''}${reading.cents.toFixed(1)} 音分`:'等待拨弦';
 $('tunerStatus').textContent=!tunerRunning?'麦克风未开启':!reading.valid?'等待拨弦':reading.status==='in'?'已调准':reading.status==='flat'?'音高偏低':'音高偏高';
 $('tuningInstruction').textContent=!reading.valid?`请拨动第 ${6-selectedString} 弦 ${notes[selectedString]}`:reading.status==='in'?'保持住，让琴弦自然发声':reading.status==='flat'?'偏低 · 轻拧紧弦钮':'偏高 · 轻放松弦钮';
 const done=tuningSession.completed[selectedString], progress=tuningSession.index===selectedString?tuningSession.progress:0;
 if(done){$('tuningInstruction').textContent=reading.valid&&reading.status!=='in'?'本弦曾完成，正在复核偏差':`✓ 第 ${6-selectedString} 弦已完成，可继续下一根`;
  if(tunerRunning&&(!reading.valid||reading.status==='in'))$('tunerStatus').textContent='本弦已完成 ✓';
 }else if(reading.valid&&reading.status==='in'){
  const holdSeconds=tuningSession.duration(selectedString)/1000;
  $('tunerStatus').textContent='稳定确认中';$('tuningInstruction').textContent=`稳定计时 ${(Math.floor(progress*holdSeconds*10+1e-6)/10).toFixed(1)} / ${holdSeconds.toFixed(1)} 秒`;
 }
 $('tuningHold').style.setProperty('--hold',String(done?1:progress));
 $('tuningHold').setAttribute('aria-valuenow',String(Math.round((done?1:progress)*100)));
 if(androidTuner&&!done&&reading.valid&&reading.status!=='in'&&progress>0)
  $('tunerStatus').textContent=reading.status==='flat'?'稍低 · 暂停计时':'稍高 · 暂停计时';
 const count=tuningSession.completed.filter(Boolean).length;
 const countText=count===6?'✓ 六根弦已完成':`本轮已完成 ${count} / 6 弦`;
 if($('tuningCompletionCount').textContent!==countText)$('tuningCompletionCount').textContent=countText;
 $('tunerSelectionHint').textContent=$('tunerAuto').checked?'自动选弦中 · 也可点击音名锁定一根弦':`已锁定第 ${6-selectedString} 弦 · 开启自动选弦可恢复识别`;
 $('tunerInstrument').querySelectorAll('[data-tuner-string]').forEach(b=>{const index=Number(b.dataset.tunerString),active=index===selectedString,complete=tuningSession.completed[index];b.classList.toggle('active',active);b.classList.toggle('completed',complete);b.setAttribute('aria-pressed',String(active));b.setAttribute('aria-label',`锁定第 ${6-index} 弦 ${notes[index]}${complete?'，已完成':''}`);});
 $('tunerInstrument').querySelectorAll('[data-string-wire],[data-string-peg]').forEach(e=>e.classList.toggle('active',Number(e.dataset.stringWire??e.dataset.stringPeg)===selectedString));
 const rawCents=Math.max(-50,Math.min(50,reading.cents));
 // Only ease the visual position. The completion check always uses the measured pitch.
 const previous=pitchHistory.at(-1);
 const cents=androidTuner&&reading.valid&&previous!=null&&Math.abs(previous-rawCents)<12
  ?previous*.45+rawCents*.55:rawCents;
 if($('rulerNeedle'))$('rulerNeedle').setAttribute('transform',`translate(${160+cents*2.7} 0)`);
 if($('dialNeedle'))$('dialNeedle').setAttribute('transform',`rotate(${cents/50*64} 160 170)`);
 if(reading.valid&&append){pitchHistory.push(cents);if(pitchHistory.length>36)pitchHistory.shift();}
 if(!reading.valid)pitchHistory=[];
 if($('pitchTrace')){const samples=pitchHistory.length>1?pitchHistory:[cents,cents];$('pitchTrace').setAttribute('d',samples.map((n,i)=>`${i?'L':'M'}${18+i/(samples.length-1)*284} ${55-n*.72}`).join(' '));$('pitchPoint').setAttribute('cy',String(55-cents*.72));}
 $('startTuner').textContent=tunerRunning?'重新开始调音':'开始调音';
 if(completion?.newlyCompleted!=null&&$('tunerCompletionSound').checked)playTuningCompletion();
}
function updateTuning(){tuningSession.reset();pitchHistory=[];lastTunerFrame=null;store('tunerTuning',Number($('tuning').value));$('tuningNotes').replaceChildren(...tuningNotes().map((n,i)=>chip(`${6-i}弦 ${n}`,()=>playReference(i))));renderTunerInstrument();}
async function playReference(index=selectedString){tuningSession.interrupt();referenceUntil=Date.now()+1400;lastTunerFrame=null;paintTunerReading(null);await native('playReference',{note:tuningNotes()[index],referenceA:Number($('referenceA').value)||440});toast('参考音播放中，请随后拨弦调音。');}
async function playTuningCompletion(){
 const muteMs=androidTuner?650:1500;
 referenceUntil=Math.max(referenceUntil,Date.now()+muteMs);tuningSession.interrupt();lastTunerFrame=null;pitchHistory=[];
 try{await native('tuningComplete');referenceUntil=Math.max(referenceUntil,Date.now()+muteMs);}
 catch(error){toast('提示音未能播放：'+error.message);}
}
on('resetTuningSession',()=>{tuningSession.reset();lastTunerFrame=null;pitchHistory=[];paintTunerReading(null);});
on('tunerCompletionSound',()=>store('tunerCompletionSound',$('tunerCompletionSound').checked),'change');
on('previewTuningSound',playTuningCompletion);
function selectTunerStyle(style){if(!GTInstruments.styles.some(s=>s.id===style))return;tunerStyle=style;store('tunerUi',style);renderTunerInstrument();}
on('tunerInstrument',e=>{const target=e.target.closest('[data-tuner-string]');if(!target)return;tuningSession.interrupt();selectedString=Number(target.dataset.tunerString);$('tunerAuto').checked=false;pitchHistory=[];store('tunerAuto',false);store('tunerString',selectedString);paintTunerReading(lastTunerFrame);});
on('tunerAuto',()=>{tuningSession.interrupt();store('tunerAuto',$('tunerAuto').checked);pitchHistory=[];paintTunerReading(lastTunerFrame);},'change');
on('chooseTunerStyle',async()=>{await go('settings');$('tunerStyleSettings').scrollIntoView({block:'start',behavior:'smooth'});});
on('previewTunerStyle',()=>go('tuner'));
on('tunerStyleGallery',e=>{const target=e.target.closest('[data-tuner-style]');if(target)selectTunerStyle(target.dataset.tunerStyle);});
on('tunerStyleGallery',e=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();let index=GTInstruments.styles.findIndex(s=>s.id===tunerStyle);index=(index+(e.key==='ArrowLeft'||e.key==='ArrowUp'?-1:1)+3)%3;selectTunerStyle(GTInstruments.styles[index].id);$('tunerStyleGallery').querySelector(`[data-tuner-style="${tunerStyle}"]`).focus();},'keydown');
on('playTuningReference',()=>playReference());
on('tuning',updateTuning,'change');
on('startTuner',async()=>{tuningSession.interrupt();await native('tuner',{referenceA:Number($('referenceA').value),gain:Number($('gain').value)});tunerRunning=true;lastTunerFrame=null;pitchHistory=[];paintTunerReading(null);});
on('stopTuner',async()=>{await native('stopTuner');tunerRunning=false;lastTunerFrame=null;pitchHistory=[];paintTunerReading(null);});
function updateMetro(){const beats=Number($('beats').value);$('bpmValue').textContent=$('bpm').value;$('toggleMetro').textContent=metroRunning?'停止节拍器':'开始节拍器';$('beatDots').replaceChildren(...Array.from({length:beats},()=>document.createElement('i')));}
async function applyTempo(){updateMetro();if(metroRunning)await native('metronome',{bpm:Number($('bpm').value),beats:Number($('beats').value)});store('tempo',[$('bpm').value,$('beats').value]);}
on('toggleMetro',async()=>{metroRunning=!metroRunning;await native(metroRunning?'metronome':'stopMetronome',{bpm:Number($('bpm').value),beats:Number($('beats').value)});updateMetro();});
on('bpm',applyTempo,'input');on('beats',applyTempo,'change');
on('bpmMinus',async()=>{$('bpm').value=Number($('bpm').value)-1;await applyTempo();});on('bpmPlus',async()=>{$('bpm').value=Number($('bpm').value)+1;await applyTempo();});
let taps=[];on('tapTempo',async()=>{const now=performance.now();if(taps.length&&now-taps.at(-1)>2500)taps=[];taps.push(now);if(taps.length>6)taps.shift();if(taps.length>1){$('bpm').value=Math.round(60000*(taps.length-1)/(now-taps[0]));await applyTempo();}});

async function renderChord(){
 const root=$('chordRoot').value,type=$('chordType').value;const data=await native('chord',{root,type});voicings=data.voicings;chordIndex=0;
 $('chordName').textContent=root+(type==='Major'?'':type);$('chordFormula').textContent=`${data.formula}　·　${data.notes.join(' · ')}`;
 optionList($('voicing'),voicings,(_,i)=>i,v=>`${v.positionLabel} · ${['容易','中等','较难'][v.difficulty]||''}`);renderVoicing();renderFavorites();
}
function renderVoicing(){
 const chord=voicings[Number($('voicing').value)||0];if(!chord){$('chordDiagram').textContent='暂无指法';return;}
 $('chordDiagram').innerHTML=GTInstruments.chordDiagram(chord);
 $('chordFingeringHelp').textContent=(chord.fingers?'数字为左手指号，横条为横按；× 不弹，○ 空弦。 ':'')+chord.tip;
}
function renderFavorites(){const key=$('chordRoot').value+'|'+$('chordType').value;$('favoriteChord').textContent=favorites.includes(key)?'★ 已收藏':'☆ 收藏';$('favoriteChords').replaceChildren(...favorites.map(key=>{const [root,type]=key.split('|');return chip(root+(type==='Major'?'':type),async()=>{$('chordRoot').value=root;$('chordType').value=type;await renderChord();});}));}
on('chordRoot',renderChord,'change');on('chordType',renderChord,'change');on('voicing',renderVoicing,'change');
on('playChord',()=>native('playChord',{root:$('chordRoot').value,type:$('chordType').value,voicing:Number($('voicing').value)}));
on('favoriteChord',()=>{const key=$('chordRoot').value+'|'+$('chordType').value;favorites=favorites.includes(key)?favorites.filter(k=>k!==key):[...favorites,key];store('favorites',favorites);renderFavorites();});

function setChordMode(mode){const common=mode==='common';$('commonChordView').hidden=!common;$('allChordView').hidden=common;for(const [id,active]of[['commonChordMode',common],['allChordMode',!common]]){$(id).classList.toggle('active',active);$(id).setAttribute('aria-pressed',String(active));}store('chordBrowseMode',mode);}
function renderCommonKeys(){const relatives={C:'Am',D:'Bm',E:'C#m',F:'Dm',G:'Em',A:'F#m',B:'G#m'};$('commonKeyList').replaceChildren(...(catalog.commonKeys||['C','D','E','F','G','A','B']).map(key=>{const button=document.createElement('button');button.className='common-key-card';button.dataset.commonKey=key;button.innerHTML=`<span class="common-key-badge">${key}</span><span class="common-key-copy"><b>${key} 调常用和弦</b><small>7 个和弦 · 关系小调 ${relatives[key]}</small></span><i aria-hidden="true">↗</i>`;button.onclick=()=>loadCommonKey(key).catch(e=>toast(e.message));return button;}));}
async function loadCommonKey(key){const request=++commonRequest;const data=await native('commonChords',{key});if(request!==commonRequest)return;currentCommon=data;store('commonChordKey',key);$('commonKeyHome').hidden=true;$('commonKeyDetail').hidden=false;$('commonKeyTitle').textContent=`${data.key} 调常用和弦`;$('commonKeySubtitle').textContent=`关系小调 ${data.relativeMinor} · 点击指法查看建议`;renderCommonCards();}
function renderCommonCards(){if(!currentCommon)return;$('commonChordGrid').replaceChildren(...currentCommon.chords.map((item,i)=>{const d=item.diagram,key=d.root+'|'+d.type,card=document.createElement('article');card.className='common-chord-card';const main=document.createElement('button');main.className='chord-card-main';main.setAttribute('aria-expanded','false');main.setAttribute('aria-controls','common-tip-'+i);main.setAttribute('aria-label',`查看 ${d.displayName} 指法建议`);main.innerHTML=`<span class="chord-card-heading"><b>${escapeHtml(d.displayName)}</b><span>${escapeHtml(item.degree)}</span></span><span class="chord-card-purpose">${escapeHtml(item.function)}</span>${GTInstruments.chordDiagram(d,true)}`;const tip=document.createElement('p');tip.id='common-tip-'+i;tip.className='common-chord-tip';tip.hidden=true;tip.textContent=d.tip;main.onclick=()=>{tip.hidden=!tip.hidden;card.classList.toggle('selected',!tip.hidden);main.setAttribute('aria-expanded',String(!tip.hidden));};const actions=document.createElement('div');actions.className='chord-card-actions';const play=document.createElement('button');play.textContent='♪ 试听';play.dataset.commonPlay=d.displayName;play.setAttribute('aria-label','试听 '+d.displayName);play.onclick=()=>native('playCommonChord',{root:d.root,type:d.type}).catch(e=>toast(e.message));const favorite=document.createElement('button');favorite.textContent=favorites.includes(key)?'★':'☆';favorite.setAttribute('aria-label',(favorites.includes(key)?'取消收藏 ':'收藏 ')+d.displayName);favorite.setAttribute('aria-pressed',String(favorites.includes(key)));favorite.onclick=()=>{favorites=favorites.includes(key)?favorites.filter(k=>k!==key):[...favorites,key];store('favorites',favorites);renderFavorites();renderCommonCards();};actions.append(play,favorite);card.append(main,actions,tip);return card;}));}
on('commonChordMode',()=>{setChordMode('common');renderCommonCards();});on('allChordMode',()=>setChordMode('all'));
on('commonKeyBack',()=>{commonRequest++;currentCommon=null;$('commonKeyDetail').hidden=true;$('commonKeyHome').hidden=false;store('commonChordKey',null);});

function scaleMidi(){const root=Number($('scaleRoot').selectedIndex);return catalog.scales[Number($('scaleType').value)].intervals.map(n=>48+root+n);}
function renderScale(){
 const root=Number($('scaleRoot').selectedIndex),scale=catalog.scales[Number($('scaleType').value)],tuning=catalog.tunings[Number($('scaleTuning').value)].notes.map(noteMidi);
 $('scaleNotes').replaceChildren(...scale.intervals.map(n=>chip(noteNames[(root+n)%12],()=>playNotes([{midi:48+root+n,start:0,beats:1}]))));
 let svg='<svg viewBox="0 0 805 210" role="img" aria-label="音阶指板，点击音符试听">';
 for(let s=0;s<6;s++)svg+=`<path d="M35 ${35+(5-s)*27}H790" stroke="#a4afa4" stroke-width="${s<3?1.6:1}"/>`;
 for(let f=0;f<=12;f++){const x=40+f*60;svg+=`<path d="M${x+25} 30V175" stroke="#c6cfc1"/><text x="${x}" y="198" font-size="11" fill="currentColor">${f}</text>`;for(let s=0;s<6;s++){const midi=tuning[s]+f,degree=(midi-root+120)%12;if(scale.intervals.includes(degree))svg+=`<g data-midi="${midi}" style="cursor:pointer"><circle cx="${x}" cy="${35+(5-s)*27}" r="11" fill="${degree===0?'#d7ab63':'#456e53'}"/><text x="${x}" y="${39+(5-s)*27}" text-anchor="middle" fill="white" font-size="9">${noteNames[midi%12]}</text></g>`;}}
 $('fretboard').innerHTML=svg+'</svg>';
}
on('scaleRoot',renderScale,'change');on('scaleType',renderScale,'change');on('scaleTuning',renderScale,'change');
on('fretboard',e=>{const g=e.target.closest('[data-midi]');if(g)return playNotes([{midi:Number(g.dataset.midi),start:0,beats:1}]);});
on('playScale',()=>{const notes=scaleMidi();return playNotes(notesToPlay([...notes,notes[0]+12,...notes.slice().reverse()],.5),84);});

let intervalAnswered=true;
function renderIntervalAnswers(){const max=Number($('intervalMax').value);$('intervalAnswers').replaceChildren(...catalog.intervals.filter(i=>i.semitones<=max&&($('intervalUnison').checked||i.semitones>0)).map(i=>chip(i.name,()=>answerInterval(i.semitones))));}
async function newInterval(){await native('intervalNew',{max:Number($('intervalMax').value),unison:$('intervalUnison').checked});intervalAnswered=false;$('intervalResult').textContent='听完这两个音，再选择答案。';}
async function answerInterval(answer){if(intervalAnswered)return toast('请先播放新题。');const r=await native('intervalAnswer',{answer});intervalAnswered=true;$('intervalResult').textContent=`${r.correct?'回答正确':'再接再厉'} · 正确答案：${r.answer}`;$('intervalStats').textContent=`${r.correctAnswers}/${r.totalAnswers} 正确 · ${r.accuracy.toFixed(0)}%`;if($('intervalAuto').checked)setTimeout(()=>{if(currentPage==='intervals')newInterval().catch(e=>toast(e.message));},1300);}
on('intervalNew',newInterval);on('intervalRepeat',()=>native('intervalRepeat'));on('intervalMax',renderIntervalAnswers,'change');on('intervalUnison',renderIntervalAnswers,'change');on('intervalReset',async()=>{await native('intervalReset');$('intervalStats').textContent='本轮尚未答题';});

let diatonic=[];
async function renderDiatonic(){diatonic=await native('diatonic',{root:$('progressionRoot').value,mode:Number($('progressionMode').value)});$('diatonic').replaceChildren(...diatonic.map(s=>chip(`${s.degree} · ${s.root}${s.chordType==='Major'?'':s.chordType}`,()=>{progression.push(s);renderSteps();})));}
function chordLabel(s){return s.root+(s.chordType==='Major'?'':s.chordType);}
function renderSteps(){$('progressionSteps').replaceChildren(...progression.map((s,i)=>chip(chordLabel(s),()=>{progression.splice(i,1);renderSteps();})));store('currentProgression',{root:$('progressionRoot').value,mode:$('progressionMode').value,steps:progression});}
async function progressionNotes(steps,beats=4){
 let notes=[];for(let i=0;i<steps.length;i++){const c=await native('chord',{root:steps[i].root,type:steps[i].chordType});const chord=c.voicings[0];if(!chord)continue;chord.frets.forEach((f,s)=>{if(f>=0)notes.push({midi:[40,45,50,55,59,64][s]+f,start:i*beats+s*.025,beats:beats*.88,volume:.08});});}return notes;
}
async function playProgression(steps,tempo,loop=false){if(!steps.length)throw Error('请先添加和弦。');return busy('准备和弦试听…',async()=>playNotes(await progressionNotes(steps),Number(tempo),loop));}
function refreshSavedProgressions(){optionList($('savedProgressions'),savedProgressions,(_,i)=>i,s=>s.name);}
on('progressionRoot',renderDiatonic,'change');on('progressionMode',renderDiatonic,'change');
on('loadPreset',()=>{progression=catalog.presets[Number($('progressionPreset').value)].degrees.map(i=>diatonic[i%diatonic.length]);renderSteps();});
on('playProgression',()=>playProgression(progression,$('progressionTempo').value,$('progressionLoop').checked));
on('saveProgression',()=>{if(!progression.length)throw Error('请先添加和弦。');const name=$('progressionName').value.trim()||`进行 ${savedProgressions.length+1}`;savedProgressions.push({name,root:$('progressionRoot').value,mode:$('progressionMode').value,steps:structuredClone(progression)});store('progressions',savedProgressions);refreshSavedProgressions();toast('进行已保存在手机');});
on('openProgression',async()=>{const s=savedProgressions[Number($('savedProgressions').value)];if(!s)throw Error('没有已保存的进行。');$('progressionRoot').value=s.root;$('progressionMode').value=s.mode;progression=structuredClone(s.steps);await renderDiatonic();renderSteps();});
on('exportProgression',()=>native('exportText',{name:'和弦进行.txt',text:progression.map(chordLabel).join(' | ')}));

const generationModes=[['Major','大调'],['NaturalMinor','自然小调'],['HarmonicMinor','和声小调'],['Dorian','多利亚'],['Phrygian','弗里几亚']];
function buildGenerationFields(prefix){
 const root=$(''+prefix+'Fields');const fields=[['Root','调性',catalog.roots.map(s=>[s,s])],['Mode','调式',generationModes],['Style','风格',[['Pop','流行'],['Rock','摇滚'],['Metal','金属'],['Ambient','氛围'],['Blues','布鲁斯']]],['Mood','情绪',[['Calm','平静'],['Bright','明亮'],['Dark','暗沉'],['Epic','史诗'],['Tense','紧张']]]];
 root.innerHTML=fields.map((f,i)=>`${i%2===0?'<div class="row">':''}<label>${f[1]}<select id="${prefix+f[0]}">${f[2].map(o=>`<option value="${o[0]}">${o[1]}</option>`).join('')}</select></label>${i%2===1?'</div>':''}`).join('')+`<div class="row"><label>随机温度<input id="${prefix}Temperature" type="number" min="0.2" max="1.5" step="0.1" value="0.8"></label><label>候选数 Top-K<input id="${prefix}TopK" type="number" min="1" max="16" value="8"></label></div>`;
}
function generationRequest(prefix){return{rootNote:$(prefix+'Root').value,mode:$(prefix+'Mode').value,style:$(prefix+'Style').value,mood:$(prefix+'Mood').value,temperature:Math.max(.2,Math.min(1.5,Number($(prefix+'Temperature').value)||.8)),topK:Math.max(1,Math.min(16,Number($(prefix+'TopK').value)||8)),bars:Number($(prefix+'Bars').value)};}
on('generateProgression',()=>busy('本地模型正在生成和声…',async()=>{const data=await native('generateProgression',generationRequest('inspiration'));generated=data.chords;$('generatedChords').replaceChildren(...generated.map(s=>chip(`${s.romanNumeral} · ${s.displayName}`,()=>native('playChord',{root:s.root,type:s.chordType}))));$('progressionModelStatus').textContent=data.modelStatus+' '+data.suggestedScale+'。'+data.guitarHint;}));
on('playGenerated',()=>playProgression(generated,84));
on('useGenerated',async()=>{if(!generated.length)throw Error('请先生成和弦。');progression=generated.map(s=>({degree:s.romanNumeral,root:s.root,chordType:s.chordType}));$('progressionRoot').value=$('inspirationRoot').value;$('progressionMode').value=$('inspirationMode').value==='Major'?'0':'1';await go('progressions');await renderDiatonic();renderSteps();});

function melodyMidi(e){if(e.midi!=null)return e.midi;const degrees={'1':0,'b2':1,'2':2,'b3':3,'3':4,'4':5,'#4':6,'5':7,'b6':8,'6':9,'b7':10,'7':11,'8':12};return 60+noteNames.indexOf($('melodyRoot').value)+(degrees[e.degree]??0)+(e.octaveOffset||0)*12;}
function renderMelody(){
 $('melodyEvents').replaceChildren(...melody.map((e,i)=>chip(`${e.isRest?'休止':midiName(melodyMidi(e))} · ${e.beats}拍`,()=>{selectedMelody=i;$('melodyDuration').value=String(e.beats);renderMelody();},i===selectedMelody)));
 const target=(Number($('melodyMeter').value.split('/')[0])*4/Number($('melodyMeter').value.split('/')[1]))*Number($('melodyBars').value),total=melody.reduce((a,n)=>a+n.beats,0);
 $('melodyLength').textContent=`当前 ${total} 拍 · 目标 ${target} 拍。转简谱前需保证小节时值完整。`;store('currentMelody',{events:melody,root:$('melodyRoot').value,meter:$('melodyMeter').value,bars:$('melodyBars').value});
}
function makePiano(){$('piano').replaceChildren(...Array.from({length:36},(_,i)=>{const midi=i+48,b=document.createElement('button');b.className=[1,3,6,8,10].includes(midi%12)?'black':'';b.textContent=midiName(midi);b.onclick=async()=>{try{if(selectedMelody>=0&&melody[selectedMelody]){melody[selectedMelody]={...melody[selectedMelody],midi,isRest:false};renderMelody();}await playNotes([{midi,start:0,beats:1}]);}catch(e){toast(e.message);}};return b;}));}
on('generateMelody',()=>busy('本地模型正在生成旋律…',async()=>{const data=await native('generateMelody',{...generationRequest('melody'),meter:$('melodyMeter').value,progressionRomanNumerals:$('melodyBacking').value.trim().split(/\s+/)});melody=data.events;selectedMelody=-1;$('melodyModelStatus').textContent=data.modelStatus;renderMelody();}));
on('melodyDuration',()=>{if(selectedMelody>=0){melody[selectedMelody].beats=Number($('melodyDuration').value);renderMelody();}},'change');
on('melodyRest',()=>{if(selectedMelody>=0){melody[selectedMelody].isRest=true;renderMelody();}});on('melodyRemove',()=>{if(selectedMelody>=0){melody.splice(selectedMelody,1);selectedMelody=-1;renderMelody();}});
on('melodyAdd',()=>{melody.push({midi:60+noteNames.indexOf($('melodyRoot').value),beats:Number($('melodyDuration').value),isRest:false});selectedMelody=melody.length-1;renderMelody();});
on('melodyPad',()=>{const length=Number($('melodyMeter').value.split('/')[0])*4/Number($('melodyMeter').value.split('/')[1]);let remaining=(length-melody.reduce((a,n)=>a+n.beats,0)%length)%length;for(const duration of[2,1,.5,.25])while(remaining>=duration){melody.push({midi:60,beats:duration,isRest:true});remaining-=duration;}renderMelody();});
on('playMelody',()=>busy('准备旋律与伴奏…',async()=>{let start=0;const notes=melody.map(e=>{const n={midi:melodyMidi(e),start,beats:e.beats,rest:e.isRest};start+=e.beats;return n;});if(!notes.length)throw Error('请先生成或编辑旋律。');if($('melodyWithBacking').checked){const mode=$('melodyMode').value==='Major'?0:1,steps=await native('diatonic',{root:$('melodyRoot').value,mode}),romans=$('melodyBacking').value.trim().split(/\s+/),bar=Number($('melodyMeter').value.split('/')[0])*4/Number($('melodyMeter').value.split('/')[1]);const backing=Array.from({length:Math.ceil(start/bar)},(_,i)=>steps.find(s=>s.degree.toLowerCase()===romans[i%romans.length]?.toLowerCase())||steps[0]);notes.push(...(await progressionNotes(backing,bar)).filter(n=>n.start<start).map(n=>({...n,beats:Math.min(n.beats,start-n.start),volume:.045})));}await playNotes(notes,Number($('melodyTempo').value),$('melodyLoop').checked);}));
function melodyJianpu(){
 if(!melody.length)throw Error('请先编辑旋律。');const tonic=60+noteNames.indexOf($('melodyRoot').value),meter=$('melodyMeter').value,barTicks=Number(meter.split('/')[0])*1920/Number(meter.split('/')[1]);
 let tokens=[],tick=0;for(const e of melody){const duration=Math.round(e.beats*480);if(tick+duration>barTicks)throw Error('存在跨小节音符，请在编辑区拆分后再转简谱。');let value='0';if(!e.isRest){const delta=melodyMidi(e)-tonic,octave=Math.floor(delta/12),pc=((delta%12)+12)%12;value=['1','#1','2','#2','3','4','#4','5','#5','6','#6','7'][pc]+(octave>0?"'".repeat(octave):','.repeat(-octave));}const denominator={120:16,240:8,480:4,960:2,1920:1}[duration];if(!denominator)throw Error('当前时值不能转换，请改为标准音符时值。');tokens.push(value+'/'+denominator);tick+=duration;if(tick===barTicks){tokens.push('|');tick=0;}}
 if(tick!==0)throw Error('末小节不完整，请先点击“补齐末小节休止”。');return`title=旋律指弹\n1=${$('melodyRoot').value}4\ntime=${meter}\ntempo=${$('melodyTempo').value}\n${tokens.join(' ')}`;
}
on('melodyToJianpu',async()=>{const text=melodyJianpu();$('notationText').value=text;invalidateArrangement();saveNotation();await go('jianpu');});
function refreshSavedMelodies(){optionList($('savedMelodies'),savedMelodies,(_,i)=>i,s=>s.name);}
on('exportMelody',async()=>{if(!melody.length)throw Error('没有旋律可保存。');const draft={name:`旋律草稿 ${savedMelodies.length+1}`,events:structuredClone(melody),root:$('melodyRoot').value,meter:$('melodyMeter').value,bars:$('melodyBars').value};savedMelodies.push(draft);store('melodies',savedMelodies);refreshSavedMelodies();await native('exportText',{name:draft.name+'.json',text:JSON.stringify(draft,null,2)});});
on('openMelody',()=>{const draft=savedMelodies[Number($('savedMelodies').value)];if(!draft)throw Error('没有已保存的草稿。');melody=structuredClone(draft.events);$('melodyRoot').value=draft.root;$('melodyMeter').value=draft.meter;$('melodyBars').value=draft.bars;selectedMelody=-1;renderMelody();});

function renderCircle(){let svg='<svg viewBox="0 0 360 360" role="img" aria-label="可点击的五度圈">';catalog.circle.forEach((key,i)=>{const angle=(i*30-90)*Math.PI/180,x=180+128*Math.cos(angle),y=180+128*Math.sin(angle);svg+=`<g data-circle="${i}" style="cursor:pointer"><circle cx="${x}" cy="${y}" r="27" fill="${i===circleIndex?'#e6b976':'#e2eadd'}"/><text x="${x}" y="${y-2}" text-anchor="middle" fill="#244a37" font-size="16" font-weight="600">${key.major}</text><text x="${x}" y="${y+15}" text-anchor="middle" fill="#557358" font-size="10">${key.minor}</text></g>`;});svg+='<text x="180" y="176" text-anchor="middle" font-size="17" fill="currentColor">五度圈</text><text x="180" y="198" text-anchor="middle" font-size="10" fill="currentColor">外圈大调 · 内圈小调</text></svg>';$('circleWheel').innerHTML=svg;const key=catalog.circle[circleIndex];$('circleKey').textContent=key.major+' 大调 / '+key.minor;$('circleSignature').textContent=key.signature;$('circleChords').replaceChildren(...key.chords.map(s=>chip(`${s.degree} ${chordLabel(s)}`,()=>native('playChord',{root:s.root,type:s.chordType}))));}
on('circleWheel',e=>{const g=e.target.closest('[data-circle]');if(g){circleIndex=Number(g.dataset.circle);renderCircle();}});
on('circleUse',async()=>{const enharmonic={'Db':'C#','Ab':'G#','Eb':'D#','Bb':'A#'};$('progressionRoot').value=enharmonic[catalog.circle[circleIndex].major]||catalog.circle[circleIndex].major;$('progressionMode').value='0';await renderDiatonic();await go('progressions');});

function initPlayer(){
 if(player)return;
 const playerSettings={enablePlayer:true,enableCursor:true,enableUserInteraction:true,soundFont:'vendor/alphatab/soundfont/sonivox.sf2'};
 // Android serves the score UI from intercepted assets, outside the browser's worklet loader.
 if(location.hostname==='guitartoolkit.local')playerSettings.outputMode=alphaTab.PlayerOutputMode.WebAudioScriptProcessor;
 player=new alphaTab.AlphaTabApi($('tabRender'),{core:{fontDirectory:'vendor/alphatab/font/',useWorkers:false},display:{scale:.85,staveProfile:1},player:playerSettings});
 player.error.on(e=>toast('曲谱处理失败：'+e.message));
 player.scoreLoaded.on(score=>{
  $('tabTitle').textContent=score.title||currentTab?.name||'曲谱';
  optionList($('tabTrack'),score.tracks,(_,i)=>i,t=>t.name||'未命名音轨');
  $('tabStatus').textContent=`${score.tracks.length} 条音轨 · ${score.masterBars.length} 小节。点击谱面可定位，拖选可设播放区间。`;
  $('tabFollowPanel').hidden=false;
  $('tabMeasure').disabled=true;
  optionList($('tabMeasure'),score.masterBars,bar=>bar.index,bar=>`第 ${bar.index+1} 小节`);
  $('tabMeasureStatus').textContent=`第 1 / ${score.masterBars.length} 小节`;
  rangeStart=rangeEnd=null;
 });
 player.playerReady.on(()=>{
  $('tabMeasure').disabled=false;
  updateTabFollow();
  updateTabPosition(player.tickPosition);
 });
 player.playerPositionChanged.on(position=>updateTabPosition(position.currentTick));
 player.playerStateChanged.on(event=>{
  $('tabPlay').textContent=event.state===1?'暂停':'播放';
  if(event.state===1)updateTabFollow();
 });
 player.masterVolume=Number($('volume').value)/100;
 updateTabFollow();
}
function updateTabFollow(){
 if(!player)return;
 const header=document.querySelector('header').getBoundingClientRect().height;
 const desktopNav=document.body.classList.contains('desktop')?document.querySelector('body > nav').getBoundingClientRect().height:0;
 player.settings.player.scrollMode=$('tabFollow').checked?alphaTab.ScrollMode.Continuous:alphaTab.ScrollMode.Off;
 player.settings.player.scrollOffsetY=-Math.ceil(header+desktopNav+12);
 player.updateSettings();
}
function updateTabPosition(tick){
 const bars=player.tickCache?.masterBars;
 if(!bars?.length||$('tabMeasure').disabled)return;
 // The playback lookup includes repeat visits and pickup lengths.
 let low=0,high=bars.length;
 while(low<high){
  const middle=(low+high)>>>1;
  if(bars[middle].start<=tick)low=middle+1;
  else high=middle;
 }
 const index=bars[Math.max(0,low-1)].masterBar.index;
 const status=`第 ${index+1} / ${player.score.masterBars.length} 小节`;
 if($('tabMeasure').value!==String(index))$('tabMeasure').value=String(index);
 if($('tabMeasureStatus').textContent!==status)$('tabMeasureStatus').textContent=status;
}
on('tabFollow',updateTabFollow,'change');
on('tabMeasure',()=>{
 const index=Number($('tabMeasure').value);
 const bar=player?.tickCache?.masterBars.find(entry=>entry.masterBar.index===index);
 if(!bar){updateTabPosition(player.tickPosition);throw Error('播放顺序中没有这一小节。');}
 const range=player.playbackRange;
 if(range&&(bar.start<range.startTick||bar.start>=range.endTick)){
  player.playbackRange=null;
  rangeStart=rangeEnd=null;
 }
 player.tickPosition=bar.start;
 updateTabPosition(player.tickPosition);
 if($('tabFollow').checked)requestAnimationFrame(()=>{if(currentPage==='tabs')player.scrollToCursor();});
},'change');
function loadTabData(data){if(!data)return;currentTab=data;const bytes=Uint8Array.from(atob(data.data),c=>c.charCodeAt(0));player.load(bytes);renderTabFavorite();store('recentTab',data.path||'');}
async function refreshTabs(){const entries=await native('listTabs');optionList($('tabLibrary'),entries,e=>e.path,e=>(tabFavorites.includes(e.path)?'★ ':'')+e.name);const recent=load('recentTab','');if(entries.some(e=>e.path===recent))$('tabLibrary').value=recent;}
function renderTabFavorite(){$('tabFavorite').textContent=currentTab?.path&&tabFavorites.includes(currentTab.path)?'★ 已收藏':'☆ 收藏';}
on('importTab',()=>busy('打开手机曲谱…',async()=>{const data=await native('pickTab');if(data){initPlayer();loadTabData(data);await refreshTabs();}}));
on('refreshTabs',refreshTabs);on('openLibraryTab',()=>busy('载入曲谱…',async()=>{if(!$('tabLibrary').value)throw Error('曲谱库为空，请先导入。');loadTabData(await native('openTab',{path:$('tabLibrary').value}));}));
on('tabFavorite',async()=>{if(!currentTab?.path)throw Error('请先打开曲谱。');tabFavorites=tabFavorites.includes(currentTab.path)?tabFavorites.filter(p=>p!==currentTab.path):[...tabFavorites,currentTab.path];store('tabFavorites',tabFavorites);renderTabFavorite();await refreshTabs();});
on('tabPlay',()=>{initPlayer();if(!player.score)throw Error('请先导入曲谱。');player.playPause();});on('tabStop',()=>player?.stop());
on('tabTrack',()=>{const track=player?.score?.tracks[Number($('tabTrack').value)];if(track)player.renderTracks([track]);},'change');
on('tabSpeed',()=>{if(player)player.playbackSpeed=Number($('tabSpeed').value)/100;},'input');
on('tabProfile',()=>{if(player){player.settings.display.staveProfile=Number($('tabProfile').value);player.updateSettings();player.render();}},'change');
on('tabLoop',()=>{if(player)player.isLooping=$('tabLoop').checked;},'change');on('tabMetro',()=>{if(player)player.metronomeVolume=$('tabMetro').checked ? 0.45 : 0;},'change');
on('tabSolo',()=>{if(player?.score)player.changeTrackSolo(player.score.tracks.filter((_,i)=>i===Number($('tabTrack').value)),$('tabSolo').checked);},'change');
on('tabMute',()=>{if(player?.score)player.changeTrackMute(player.score.tracks.filter((_,i)=>i===Number($('tabTrack').value)),$('tabMute').checked);},'change');
on('rangeStart',()=>{if(!player?.score)throw Error('请先载入曲谱。');rangeStart=player.tickPosition;toast('已设置循环起点');});
on('rangeEnd',()=>{if(rangeStart==null)throw Error('请先设置循环起点。');rangeEnd=player.tickPosition;if(rangeEnd<=rangeStart)throw Error('终点须晚于起点，可先播放至终点。');player.playbackRange={startTick:rangeStart,endTick:rangeEnd};player.isLooping=true;$('tabLoop').checked=true;toast('循环选区已启用');});
on('rangeClear',()=>{if(player)player.playbackRange=null;rangeStart=rangeEnd=null;});
async function printScore(id){if(!$(id).childElementCount)throw Error('请先生成或打开曲谱。');document.body.dataset.print=id;await native('print');}
on('tabPrint',()=>printScore('tabRender'));

function notationOptions(){return{capo:Number($('capo').value),octaveShift:Number($('octave').value),maxFret:Number($('maxFret').value),chords:$('notationChords').value,arpeggios:$('arpeggios').checked};}
function saveNotation(){store('notation',{text:$('notationText').value,options:notationOptions()});}
function invalidateArrangement(){arrangement=null;document.querySelectorAll('[data-result]').forEach(b=>b.disabled=true);$('notationScore').replaceChildren();$('notationWarnings').textContent='输入或编配选项已修改，请重新生成。';}
for(const id of ['notationText','capo','octave','maxFret','notationChords','arpeggios'])on(id,()=>{invalidateArrangement();saveNotation();},id==='notationText'||id==='notationChords'?'input':'change');
on('notationExample',()=>{$('notationText').value=catalog.example;$('notationChords').value='C | Am | G | C';invalidateArrangement();saveNotation();});
on('importNotation',()=>busy('选择简谱来源…',async()=>{const r=await native('pickNotation');if(!r)return;$('notationSource').textContent=r.name;if(r.kind==='text'){$('notationText').value=r.text;invalidateArrangement();saveNotation();}else toast('图片／PDF 已选择，请在识谱设置中点击“上传并识别”，或手动输入简谱。');}));
on('recognize',()=>busy('正在上传并识谱，请稍候…',async()=>{const text=await native('recognize',{endpoint:$('apiEndpoint').value.trim(),model:$('apiModel').value.trim(),key:$('apiKey').value});$('notationText').value=text;invalidateArrangement();saveNotation();toast('识别结果已载入，请对照原谱校对。');},true));
on('cancelRecognition',()=>native('cancelRecognition'));on('busyCancel',()=>native('cancelRecognition'));
on('arrange',()=>busy('正在编配指弹六线谱…',async()=>{const r=await native('arrange',{text:$('notationText').value,options:notationOptions()});arrangement=r;$('notationScore').innerHTML=r.svg;$('notationWarnings').textContent=`已生成 ${r.bars} 小节。`+r.warnings.join('\n');document.querySelectorAll('[data-result]').forEach(b=>b.disabled=false);saveNotation();}));
function requireArrangement(){if(!arrangement)throw Error('请先生成六线谱。');return arrangement.version;}
on('playArrangement',()=>busy('准备指弹试听…',()=>native('playArrangement',{version:requireArrangement()})));
on('openArrangement',async()=>{const xml=await native('arrangementXml',{version:requireArrangement()});await go('tabs');initPlayer();currentTab={name:'指弹独奏'};player.load(new TextEncoder().encode(xml));renderTabFavorite();});
on('exportArrangement',()=>busy('保存指弹谱…',async()=>{const ok=await native('exportArrangement',{version:requireArrangement(),format:$('exportFormat').value});if(ok)toast('文件已保存至你选择的位置。');}));
on('notationPrint',()=>printScore('notationScore'));

function applyTheme(){document.body.classList.toggle('dark',$('theme').value==='dark');store('theme',$('theme').value);}
on('theme',applyTheme,'change');on('volume',async()=>{const volume=Number($('volume').value);await native('volume',{value:volume});if(player)player.masterVolume=volume/100;store('volume',volume);},'input');
on('referenceA',()=>{const value=Math.max(430,Math.min(450,Number($('referenceA').value)||440));$('referenceA').value=value;store('referenceA',value);tuningSession.reset();pitchHistory=[];paintTunerReading(lastTunerFrame);},'change');on('gain',async()=>{
 const gain=Number($('gain').value);store('gain',gain);
 if(androidTuner&&tunerRunning)await native('tunerGain',{gain});
},'change');
on('exportWorkspace',()=>native('exportText',{name:'吉他工具箱备份.json',text:JSON.stringify({version:1,notation:load('notation',null),favorites,savedProgressions,savedMelodies,theme:$('theme').value},null,2)}));

async function initialize(){
 if(location.hostname==='guitartoolkit.local')modules.splice(modules.findIndex(m=>m[0]==='tabs')+1,0,['videoReview','▶','视频对谱','杜秋之歌 · 六线谱校对']);
 $('toolTiles').replaceChildren(...modules.map(([page,icon,title,description])=>{const b=document.createElement('button');b.className='tile';b.dataset.page=page;b.innerHTML=`<b>${icon}</b><span><strong>${title}</strong><small>${description}</small></span>`;return b;}));
 $('back').style.visibility='hidden';$('theme').value=load('theme','light');applyTheme();$('volume').value=load('volume',60);$('referenceA').value=load('referenceA',440);$('gain').value=load('gain',100);
 catalog=await native('catalog');document.querySelectorAll('select.root').forEach(select=>optionList(select,catalog.roots,n=>n,n=>n));
 window.initializeOfflineScore?.();
 optionList($('chordType'),catalog.chordTypes,t=>t.id,t=>t.name);optionList($('tuning'),catalog.tunings,t=>t.id,t=>t.name);optionList($('scaleTuning'),catalog.tunings,t=>t.id,t=>t.name);optionList($('scaleType'),catalog.scales,(_,i)=>i,s=>s.name);
 optionList($('beats'),Array.from({length:7},(_,i)=>i+2),n=>n,n=>n+' 拍');optionList($('capo'),Array.from({length:8},(_,i)=>i),n=>n,n=>n+' 品');optionList($('progressionMode'),catalog.modes,m=>m.id,m=>m.name);optionList($('progressionPreset'),catalog.presets,(_,i)=>i,p=>p.name);
 const tempo=load('tempo',['84','4']);$('bpm').value=tempo[0];$('beats').value=tempo[1];updateMetro();$('tempoPresets').replaceChildren(...[60,80,100,120,160].map(n=>chip(n,async()=>{$('bpm').value=n;await applyTempo();})));
 $('tunerAuto').checked=load('tunerAuto',true);$('tunerCompletionSound').checked=load('tunerCompletionSound',true);const savedTuning=Number(load('tunerTuning',0));if(catalog.tunings[savedTuning])$('tuning').value=String(savedTuning);
 buildGenerationFields('inspiration');buildGenerationFields('melody');updateTuning();renderCommonKeys();setChordMode(load('chordBrowseMode','common')==='all'?'all':'common');const commonKey=load('commonChordKey',null);if(catalog.commonKeys.includes(commonKey))await loadCommonKey(commonKey);renderScale();renderIntervalAnswers();renderCircle();makePiano();refreshSavedProgressions();refreshSavedMelodies();
 const saved=load('notation',null);if(saved){$('notationText').value=saved.text;$('capo').value=saved.options.capo;$('octave').value=saved.options.octaveShift;$('maxFret').value=saved.options.maxFret;$('notationChords').value=saved.options.chords;$('arpeggios').checked=saved.options.arpeggios;}
 const oldProgression=load('currentProgression',null);if(oldProgression){$('progressionRoot').value=oldProgression.root;$('progressionMode').value=oldProgression.mode;progression=oldProgression.steps;}
 const oldMelody=load('currentMelody',null);if(oldMelody){melody=oldMelody.events;$('melodyRoot').value=oldMelody.root;$('melodyMeter').value=oldMelody.meter;$('melodyBars').value=oldMelody.bars;renderMelody();}
 await renderChord();await renderDiatonic();renderSteps();await native('volume',{value:Number($('volume').value)});
}
initialize().catch(e=>toast('初始化失败：'+e.message));
