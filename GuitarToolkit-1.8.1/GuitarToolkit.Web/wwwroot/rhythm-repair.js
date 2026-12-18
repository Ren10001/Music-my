'use strict';
(()=>{
 const engine=GTJianpuRhythm,panel=document.createElement('section');panel.id='rhythmRepair';panel.className='rhythm-repair';panel.hidden=true;panel.setAttribute('aria-label','小节时值校对建议');
 panel.innerHTML='<h3>小节时值校对建议</h3><p class="muted">候选仅依据当前拍号计算。请对照原谱核实拍号、小节线、弱起与节奏；总拍数不能确定音高。选择方案会先载入编辑区，应用后才修改本小节。</p><div class="row"><label>需要校对的小节<select id="rhythmMeasure"></select></label><button id="rhythmLocate" class="secondary" type="button">在全文中定位</button><button id="rhythmUndo" class="secondary" type="button">撤销上次应用</button></div><p id="rhythmCurrent"></p><div id="rhythmCandidates" class="rhythm-candidates"></div><label id="rhythmEditorLabel">本小节编辑区<textarea id="rhythmMeasureEditor" rows="3" spellcheck="false"></textarea></label><div id="rhythmPitches" class="row"></div><p id="rhythmDraftStatus" role="status" aria-live="polite"></p><button id="rhythmApply" type="button">应用本小节</button>';
 $('jianpuMeasureDiagnostics').after(panel);
 let source='',analysis=null,selected=0,timer,editing=false,history=load('jianpuRhythmUndo',[]);
 if(!Array.isArray(history))history=[];history=history.filter(h=>typeof h?.before==='string'&&typeof h?.after==='string').slice(-10);
 const validPitch=p=>engine.read(p+'/4').kind==='note';
 function draft(){const text=$('rhythmMeasureEditor').value;if(/[|｜]/.test(text)||/^(?:\s*\/\/|\s*(?:title|标题|1|time|拍号|tempo|BPM|速度)\s*=)/mi.test(text))return null;const a=engine.analyze('time='+analysis.meter+'\n'+text);return a.errors.length||a.measures.length!==1?null:a.measures[0];}
 function updateDraft(rebuild=true){
  if(!analysis)return;const m=draft(),ready=!!m&&!m.invalid&&m.known===m.target&&!m.tokens.some(t=>t.bare);$('rhythmApply').disabled=!ready||!editing;
  $('rhythmApply').textContent=m?.unknown?'仅采用节奏（音高待填）':'应用本小节';
  $('rhythmDraftStatus').textContent=!m?'编辑区只允许一个小节，不含小节线或头信息。':m.invalid?'仍有无法解析的内容，请按简谱格式修改。':`编辑区：${m.beats} / ${m.expected} 拍。`+(m.tokens.some(t=>t.bare)?'问号尚未指定时值。':m.known!==m.target?'时值尚未符合拍号。':m.unknown?'节奏合计符合拍号，问号音高仍待确认，不能生成指弹。':'时值合计符合拍号，请核对原谱后应用。');
  if(!rebuild)return;$('rhythmPitches').replaceChildren();if(!m)return;
  for(const token of m.tokens.filter(t=>t.kind==='unknown'&&!t.bare)){
   const label=document.createElement('label');label.textContent='第 '+(m.tokens.indexOf(token)+1)+' 组问号音高';const input=document.createElement('input');input.placeholder="如 6、1'、b7、0";input.maxLength=5;input.className='rhythm-pitch';input.setAttribute('aria-label',label.textContent);const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='填入此音高';
   button.onclick=()=>{const pitch=input.value.trim().replace(/[’′]/g,"'").replace(/，/g,',');if(!validPitch(pitch)){toast("请填 0–7，可带升降号或八度点，例如 6、1'、b7。");return;}const current=$('rhythmMeasureEditor').value,bodyStart=('time='+analysis.meter+'\n').length;
    if(current.slice(token.start-bodyStart,token.end-bodyStart)!==token.raw){updateDraft();toast('编辑区已改变，请重新选择待填音高。');return;}
    $('rhythmMeasureEditor').value=engine.patch(current,[{start:token.start-bodyStart,end:token.end-bodyStart,text:pitch+token.raw.slice(1)}]);updateDraft();
   };label.append(input,button);$('rhythmPitches').append(label);
  }
 }
 function chooseMeasure(){
  selected=Number($('rhythmMeasure').value);const m=analysis?.measures.find(m=>m.number===selected);$('rhythmCandidates').replaceChildren();editing=!!m?.editable;
  for(const id of ['rhythmEditorLabel','rhythmPitches','rhythmApply','rhythmDraftStatus','rhythmCurrent'])$(id).hidden=!m;
  $('rhythmLocate').disabled=!m;$('rhythmMeasureEditor').disabled=!editing;
  if(!m){$('rhythmApply').disabled=true;return;}
  $('rhythmCurrent').textContent=`第 ${m.number} 小节原文：${m.text}（已计 ${m.beats} / ${m.expected} 拍）`;
  $('rhythmMeasureEditor').value=m.text;
  const choices=engine.suggestions(analysis,selected);
  for(const choice of choices){const card=document.createElement('article'),title=document.createElement('b'),preview=document.createElement('code'),note=document.createElement('p'),button=document.createElement('button');title.textContent=choice.label;preview.textContent=choice.preview;note.textContent=choice.assumption;note.className='muted';button.type='button';button.className='secondary';button.textContent='载入此方案';button.onclick=()=>{if(source!==$('notationText').value){refresh();toast('简谱已改变，已重新计算候选。');return;}$('rhythmMeasureEditor').value=choice.preview;updateDraft();$('rhythmMeasureEditor').focus();};card.append(title,preview,note,button);$('rhythmCandidates').append(card);}
  if(!choices.length){const p=document.createElement('p');p.className='muted';p.textContent=!m.editable?'本小节跨越注释，请在全文中校对以保留注释。':m.invalid?'含不支持的符号，请先在编辑区手动校正。':m.unknown&&m.known===m.target?'拍数已满，仍须确认问号音高；也请检查问号是否为误识符号。':'没有简单的满拍组合；请检查是否漏了小节线、弱起或拍号识别有误，再手动校对。';$('rhythmCandidates').append(p);}
  updateDraft();
 }
 function refresh(){
  clearTimeout(timer);source=$('notationText').value;analysis=engine.analyze(source);const hasHistory=history.length>0;panel.hidden=!analysis.issues.length&&!hasHistory;
  const summary=$('jianpuMeasureDiagnostics');summary.hidden=!analysis.measures.length;
  if(analysis.errors.length)summary.textContent=analysis.errors.join(' ');else if(analysis.measures.length)summary.textContent=`小节检查：${analysis.measures.length} 小节，${analysis.issues.length} 小节须校对。`+(analysis.issues.length?analysis.issues.slice(0,15).map(m=>`第 ${m.number} 小节：${m.unknown?'含未知符号，已读 ':''}${m.beats} / ${m.expected} 拍`).join('；')+'。请在下方选择小节查看组合。':'时值合计符合拍号；仍须核对音高、八度点与漏音。');
  const issues=analysis.errors.length?[]:analysis.issues;$('rhythmMeasure').replaceChildren(...issues.map(m=>{const option=document.createElement('option');option.value=m.number;option.textContent=`第 ${m.number} 小节 · ${m.beats} / ${m.expected} 拍`+(m.unknown?' · 含问号':'');return option;}));
  if(issues.some(m=>m.number===selected))$('rhythmMeasure').value=String(selected);else if(issues.length)$('rhythmMeasure').value=String((issues.find(m=>m.number>=selected)||issues[0]).number);
  $('rhythmMeasure').disabled=!issues.length;$('rhythmUndo').disabled=!history.length||source!==history.at(-1).after;$('rhythmUndo').title=history.length&&source!==history.at(-1).after?'全文另有修改，不能覆盖撤销；可先恢复对应文本。':'';chooseMeasure();
 }
 function schedule(){editing=false;$('rhythmApply').disabled=true;clearTimeout(timer);timer=setTimeout(refresh,180);}
 on('rhythmMeasure',chooseMeasure,'change');on('rhythmMeasureEditor',()=>updateDraft(),'input');
 on('rhythmLocate',()=>{const m=analysis?.measures.find(m=>m.number===selected);if(!m)return;const textarea=$('notationText');textarea.focus();textarea.setSelectionRange(m.start,m.end);});
 function commit(text){$('notationText').value=text;$('notationText').dispatchEvent(new Event('input',{bubbles:true}));window.requireJianpuDraftReview?.();refresh();}
 on('rhythmApply',()=>{
  if(source!==$('notationText').value){refresh();throw Error('全文已改变，请重新选择本小节方案。');}const m=analysis.measures.find(m=>m.number===selected),replacement=$('rhythmMeasureEditor').value.trim(),check=draft();if(!editing||!m?.editable||!check||check.invalid||check.known!==check.target||check.tokens.some(t=>t.bare))throw Error('请先完成本小节时值校对。');
  const after=engine.patch(source,[{start:m.start,end:m.end,text:replacement}]);if(after===source)return;history.push({before:source,after});while(history.length>10||history.reduce((sum,h)=>sum+h.before.length+h.after.length,0)>500000)history.shift();store('jianpuRhythmUndo',history);const number=m.number;commit(after);toast('已应用第 '+number+' 小节'+(check.unknown?'的节奏；问号音高仍须填写。':'，请对照原谱复核。'));
 });
 on('rhythmUndo',()=>{const entry=history.at(-1);if(!entry||entry.after!==$('notationText').value)throw Error('全文已另外修改，不能覆盖撤销。');history.pop();store('jianpuRhythmUndo',history);commit(entry.before);toast('已撤销上次小节修改。');});
 for(const id of ['notationText','jianpuImageKey','jianpuImageMeter','jianpuImageTempo','jianpuImageReviewed'])$(id)?.addEventListener(id==='notationText'?'input':'change',schedule);
 for(const id of ['notationExample','applyJianpuHeader'])$(id)?.addEventListener('click',()=>setTimeout(schedule,0));
 const observer=new MutationObserver(schedule);for(const id of ['notationSource','jianpuImageStatus'])observer.observe($(id),{childList:true,characterData:true,subtree:true});
 const bridge=window.guitarToolkitWeb;let initialized=false;window.guitarToolkitWeb=message=>{const request=JSON.parse(message);if(request.command==='volume'&&!initialized){initialized=true;schedule();}return bridge(message);};
 window.refreshRhythmRepair=refresh;
})();
