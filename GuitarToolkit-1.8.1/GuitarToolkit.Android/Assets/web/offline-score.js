'use strict';
let offlineDraft=load('offlineScoreDraft',null),offlineMeasureIndex=0,offlineScorePlayer=null,offlineInitialized=false;
if(!Array.isArray(offlineDraft?.measures)||!offlineDraft.options)offlineDraft=null;
let offlineDeletedMeasures=load('offlineScoreDeletedMeasures',[]);
if(!offlineDraft||!Array.isArray(offlineDeletedMeasures)||offlineDeletedMeasures.some(item=>!Number.isInteger(item?.index)||item.index<0||!Array.isArray(item?.measure?.events)))offlineDeletedMeasures=[];
const offlineDurations=[[60,'三十二分'],[90,'附点三十二分'],[120,'十六分'],[180,'附点十六分'],[240,'八分'],[360,'附点八分'],[480,'四分'],[720,'附点四分'],[960,'二分'],[1440,'附点二分'],[1920,'全音符']];
window.pauseOfflineScore=()=>offlineScorePlayer?.pause();
function invalidateOfflinePreview(){offlineScorePlayer?.destroy();offlineScorePlayer=null;$('offlineScoreRender').replaceChildren();$('offlineReviewed').checked=false;$('exportOfflineScore').disabled=true;}
function persistOffline(){store('offlineScoreDraft',offlineDraft);store('offlineScoreDeletedMeasures',offlineDeletedMeasures);}
function updateOfflineOptions(){if(!offlineDraft)return;offlineDraft.options=readOfflineOptions();invalidateOfflinePreview();persistOffline();renderOfflineMeasure();}
function readOfflineOptions(){return{title:$('offlineTitle').value.trim()||'图片吉他谱',tempo:Number($('offlineTempo').value)||90,beats:Number($('offlineMeter').value.split('/')[0]),beatType:Number($('offlineMeter').value.split('/')[1]),capo:Number($('offlineCapo').value)||0,tuning:(catalog?.tunings[Number($('offlineTuning').value)]?.notes||['E2','A2','D3','G3','B3','E4']).map(noteMidi).reverse()};}
window.initializeOfflineScore=function(){
 if(offlineInitialized||!catalog)return;offlineInitialized=true;
 optionList($('offlineTuning'),catalog.tunings,t=>t.id,t=>t.name);
 if(offlineDraft){const o=offlineDraft.options;$('offlineTitle').value=o.title;$('offlineTempo').value=o.tempo;$('offlineMeter').value=o.beats+'/'+o.beatType;$('offlineCapo').value=o.capo;const tuningIndex=catalog.tunings.findIndex(t=>JSON.stringify(t.notes.map(noteMidi).reverse())===JSON.stringify(o.tuning));if(tuningIndex>=0)$('offlineTuning').value=String(tuningIndex);renderOfflineDraft();}
 const preview=load('offlineScorePreview','');if(preview){$('offlineSourceImage').src=preview;$('offlineSourceImage').decode().then(renderOfflineMeasure).catch(()=>{});$('offlineSourceName').textContent=load('offlineScoreSourceName','已暂存对照图片');}
};
function renderOfflineDraft(selectedIndex=0){
 $('offlineDraftArea').hidden=!offlineDraft;invalidateOfflinePreview();if(!offlineDraft)return;
 optionList($('offlineMeasureSelect'),offlineDraft.measures,(_,i)=>i,m=>'第 '+m.number+' 小节');offlineMeasureIndex=selectedIndex;
 $('offlineWarnings').textContent=(offlineDeletedMeasures.length?'原始识别记录（以下统计为删节前）：\n':'')+offlineDraft.warnings.join('\n');$('offlineDraftSummary').textContent=`当前保留 ${offlineDraft.measures.length} 个小节 · 请逐小节校对后导出`;
 $('offlineMeasureHistory').textContent=offlineDeletedMeasures.length?`已删除 ${offlineDeletedMeasures.length} 个小节，可逐次撤销。保留小节已重新编号，原图位置保持对应。`:'可以删除误识别或不需要的小节；删错后可撤销。';
 renderOfflineMeasure();
}
function renderOfflineMeasure(){
 const count=offlineDraft?.measures?.length||0;
 offlineMeasureIndex=Math.max(0,Math.min(offlineMeasureIndex,count-1));
 $('offlinePrevious').disabled=!count||offlineMeasureIndex===0;$('offlineNext').disabled=!count||offlineMeasureIndex===count-1;
 for(const id of ['offlineMeasureSelect','offlineDeleteMeasure','offlineAddEvent','previewOfflineScore','playOfflineScore','offlineReviewed'])$(id).disabled=!count;
 $('offlineUndoMeasure').disabled=!offlineDeletedMeasures.length;
 if(!count){$('offlineEventRows').replaceChildren();$('offlineImageCanvas').width=1;$('offlineImageCanvas').height=1;$('offlineMeasureStatus').textContent='所有小节已删除。可撤销删除，或重新选择图片识别。';$('offlineMeasureStatus').classList.remove('invalid');return;}
 $('offlineMeasureSelect').value=String(offlineMeasureIndex);
 const measure=offlineDraft.measures[offlineMeasureIndex],rows=$('offlineEventRows');rows.replaceChildren();
 measure.events.forEach((event,eventIndex)=>{
  const row=document.createElement('tr'),number=document.createElement('td');number.textContent=eventIndex+1;row.append(number);
  const timing=document.createElement('td'),duration=document.createElement('select');duration.setAttribute('aria-label',`第 ${eventIndex+1} 组时值`);optionList(duration,offlineDurations,d=>d[0],d=>d[1]);duration.value=String(event.duration);
  duration.onchange=()=>{event.duration=Number(duration.value);invalidateOfflinePreview();persistOffline();renderOfflineMeasure();};timing.append(duration);row.append(timing);
  for(let string=1;string<=6;string++){
   const cell=document.createElement('td'),input=document.createElement('input'),note=event.notes.find(n=>n.string===string);
   input.inputMode='numeric';input.value=note?(note.fret??'?'):'';input.placeholder='—';input.className=note&&note.confidence<.7?'uncertain':'';input.setAttribute('aria-label',`第 ${eventIndex+1} 组 ${string} 弦品位`);
   input.onchange=()=>{const raw=input.value.trim();let n=event.notes.find(n=>n.string===string);event.notes=event.notes.filter(n=>n.string!==string);if(raw){n=n||{string,fret:null,confidence:1,x:event.x,y:measure.top,width:0,height:0};n.fret=/^\d{1,2}$/.test(raw)?Number(raw):null;n.confidence=1;event.notes.push(n);}invalidateOfflinePreview();persistOffline();renderOfflineMeasure();};cell.append(input);row.append(cell);
  }
  const actions=document.createElement('td'),add=document.createElement('button'),remove=document.createElement('button');add.className=remove.className='quiet';add.textContent='＋';remove.textContent='×';add.setAttribute('aria-label',`在第 ${eventIndex+1} 组后加音符`);remove.setAttribute('aria-label',`删除第 ${eventIndex+1} 组`);
  add.onclick=()=>{measure.events.splice(eventIndex+1,0,{x:Math.round((event.x+(measure.events[eventIndex+1]?.x||measure.right))/2),duration:240,notes:[]});invalidateOfflinePreview();persistOffline();renderOfflineMeasure();};
  remove.onclick=()=>{measure.events.splice(eventIndex,1);invalidateOfflinePreview();persistOffline();renderOfflineMeasure();};actions.append(add,remove);row.append(actions);rows.append(row);
 });
 const total=measure.events.reduce((n,e)=>n+e.duration,0),expected=offlineDraft.options.beats*1920/offlineDraft.options.beatType;
 $('offlineMeasureStatus').textContent=`第 ${measure.number} 小节：${(total/480).toFixed(2)} / ${(expected/480).toFixed(2)} 拍`+(total===expected?' · 时值合计正确，仍需对照原谱':' · 请修正时值');
 $('offlineMeasureStatus').classList.toggle('invalid',total!==expected);
 const canvas=$('offlineImageCanvas'),image=$('offlineSourceImage');canvas.width=Math.max(1,measure.right-measure.left+16);canvas.height=Math.max(1,measure.bottom-measure.top+16);const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
 if(image.complete&&image.naturalWidth){const scale=image.naturalWidth/offlineDraft.width;ctx.drawImage(image,(measure.left-8)*scale,(measure.top-8)*scale,canvas.width*scale,canvas.height*scale,0,0,canvas.width,canvas.height);for(const e of measure.events)for(const n of e.notes)if(n.width>0){ctx.strokeStyle=n.confidence<.7?'#ca7b0b':'#2b7c68';ctx.lineWidth=1;ctx.strokeRect(n.x-measure.left+6,n.y-measure.top+6,n.width+4,n.height+4);}}
 else{ctx.fillStyle='#263f31';ctx.font='14px sans-serif';ctx.fillText('重新选择图片可显示原图对照',12,30);}
}
on('pickOfflineScore',()=>busy('从手机选择图片…',async()=>{
 const picked=await native('pickOfflineScore');if(!picked)return;
 offlineDraft=null;offlineDeletedMeasures=[];persistOffline();renderOfflineDraft();$('offlineSourceName').textContent=picked.name;$('offlineTitle').value=picked.name.replace(/\.[^.]+$/,'');
 $('offlineSourceImage').src=picked.preview;await $('offlineSourceImage').decode();store('offlineScorePreview',picked.preview);store('offlineScoreSourceName',picked.name);$('runOfflineScore').disabled=false;
}));
on('runOfflineScore',()=>busy('正在本机检测六线谱、品位与小节…',async()=>{const result=await native('recognizeOfflineScore',{options:readOfflineOptions()});offlineDraft=result;offlineDeletedMeasures=[];persistOffline();renderOfflineDraft();},true));
on('offlineMeasureSelect',()=>{offlineMeasureIndex=Number($('offlineMeasureSelect').value);renderOfflineMeasure();},'change');
on('offlinePrevious',()=>{offlineMeasureIndex--;renderOfflineMeasure();});on('offlineNext',()=>{offlineMeasureIndex++;renderOfflineMeasure();});
on('offlineDeleteMeasure',()=>{
 if(!offlineDraft?.measures?.length)return;
 const index=offlineMeasureIndex,[measure]=offlineDraft.measures.splice(index,1);offlineDeletedMeasures.push({index,measure});
 offlineDraft.measures.forEach((m,i)=>m.number=i+1);persistOffline();renderOfflineDraft(index);toast('已删除当前小节，可点击“撤销删除”恢复。');
});
on('offlineUndoMeasure',()=>{
 if(!offlineDraft||!offlineDeletedMeasures.length)return;
 const item=offlineDeletedMeasures.pop(),index=Math.min(item.index,offlineDraft.measures.length);offlineDraft.measures.splice(index,0,item.measure);
 offlineDraft.measures.forEach((m,i)=>m.number=i+1);persistOffline();renderOfflineDraft(index);toast('已恢复删除的小节。');
});
on('offlineAddEvent',()=>{const m=offlineDraft?.measures[offlineMeasureIndex];if(!m)return;m.events.push({x:m.right-15,duration:240,notes:[]});invalidateOfflinePreview();persistOffline();renderOfflineMeasure();});
for(const id of ['offlineTitle','offlineTempo','offlineMeter','offlineCapo','offlineTuning'])on(id,updateOfflineOptions,'change');
on('previewOfflineScore',()=>busy('校验并渲染 MusicXML 初稿…',async()=>{
 const xml=await native('previewOfflineScore',{draft:offlineDraft});offlineScorePlayer?.destroy();offlineScorePlayer=new alphaTab.AlphaTabApi($('offlineScoreRender'),{core:{fontDirectory:'vendor/alphatab/font/',useWorkers:false},display:{scale:.8,staveProfile:1},player:{enablePlayer:true,soundFont:'vendor/alphatab/soundfont/sonivox.sf2'}});
 offlineScorePlayer.scoreLoaded.on(score=>{for(const track of score.tracks)for(const staff of track.staves){staff.showStandardNotation=true;staff.showTablature=true;}});
 offlineScorePlayer.error.on(e=>toast('乐谱预览失败：'+e.message));offlineScorePlayer.masterVolume=Number($('volume').value)/100;offlineScorePlayer.load(new TextEncoder().encode(xml));
}));
on('playOfflineScore',()=>{if(!offlineScorePlayer?.score)throw Error('请先点击“校验并预览”。');offlineScorePlayer.playPause();});
on('stopAll',()=>window.pauseOfflineScore());on('volume',()=>{if(offlineScorePlayer)offlineScorePlayer.masterVolume=Number($('volume').value)/100;},'input');
on('offlineReviewed',()=>{$('exportOfflineScore').disabled=!$('offlineReviewed').checked||!offlineDraft?.measures?.length;},'change');
on('exportOfflineScore',()=>busy('导出 MusicXML…',async()=>{if(!$('offlineReviewed').checked)throw Error('请先对照原图校对。');if(await native('exportOfflineScore',{draft:offlineDraft,confirmed:true}))toast('MusicXML 已保存到所选位置。');}));
on('clearOfflineScore',()=>{offlineDraft=null;offlineDeletedMeasures=[];persistOffline();store('offlineScorePreview','');$('offlineSourceImage').removeAttribute('src');$('offlineSourceName').textContent='尚未选择图片';$('runOfflineScore').disabled=true;renderOfflineDraft();});
if(typeof catalog!=='undefined'&&catalog)window.initializeOfflineScore();
