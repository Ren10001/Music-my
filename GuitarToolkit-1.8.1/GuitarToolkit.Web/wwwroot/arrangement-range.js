'use strict';
(()=>{
 const panel=document.createElement('section');panel.id='arrangementRange';panel.className='arrangement-range';panel.hidden=true;panel.setAttribute('aria-label','吉他旋律音域检查');
 const status=document.createElement('p');status.id='arrangementRangeStatus';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const actions=document.createElement('div');actions.id='arrangementRangeActions';actions.className='row';
 const help=document.createElement('small');help.textContent='选择方案后再点“生成指弹六线谱”。方案只调整编配选项，原简谱的调号和八度点保留；弦位可达仍需检查手型。';
 panel.append(status,actions,help);$('octave').closest('.row').after(panel);
 let timer,generation=0;
 const snapshot=()=>({text:$('notationText').value,options:notationOptions()});
 async function inspect(){
  clearTimeout(timer);const token=++generation,request=snapshot();actions.replaceChildren();
  if(!request.text.trim()){panel.hidden=true;return;}
  panel.hidden=false;panel.classList.remove('range-warning');status.textContent='正在检查整首旋律的弦位范围…';
  try{
   const result=await native('analyzeArrangementRange',request);if(token!==generation||JSON.stringify(request)!==JSON.stringify(snapshot()))return;
   panel.classList.toggle('range-warning',!result.fits);
   if(!result.notes){status.textContent='当前简谱只有休止符。';return;}
   const range=`旋律音域 ${result.melodyLow}–${result.melodyHigh}；当前弦位可达 ${result.availableLow}–${result.availableHigh}。`;
   status.textContent=result.fits?range+' 音域检查通过。':range+`第 ${result.firstIssue.bar} 小节第 ${result.firstIssue.beat} 拍的 ${result.firstIssue.note} 超出范围。`;
   for(const option of result.suggestions){const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='采用'+option.label;button.onclick=()=>{
    if(token!==generation||JSON.stringify(request)!==JSON.stringify(snapshot())){schedule();return;}
    $('octave').value=String(option.octaveShift);$('maxFret').value=String(option.maxFret);
    $('octave').dispatchEvent(new Event('change',{bubbles:true}));$('maxFret').dispatchEvent(new Event('change',{bubbles:true}));
    inspect();toast('已采用'+option.label+'，请点击“生成指弹六线谱”。');
   };actions.append(button);}
   if(!result.fits&&!result.suggestions.length)status.textContent+='当前八度与品位选项没有覆盖整首旋律的方案，请核对简谱八度点或手动调整调号中的基准八度。';
  }catch(error){if(token!==generation)return;panel.classList.add('range-warning');status.textContent='音域检查尚未完成：'+error.message;}
 }
 function schedule(){generation++;clearTimeout(timer);actions.replaceChildren();if(panel.hidden&&$('notationText').value.trim())panel.hidden=false;status.textContent='编配内容已改变，正在重新检查…';timer=setTimeout(inspect,250);}
 for(const id of ['notationText','capo','octave','maxFret','notationChords','arpeggios'])$(id).addEventListener(id==='notationText'||id==='notationChords'?'input':'change',schedule);
 // OCR and text imports update the textarea programmatically. Review changes
 // and these completion controls also refresh the same authoritative analysis.
 for(const id of ['jianpuImageReviewed','jianpuImageKey','jianpuImageMeter','jianpuImageTempo'])$(id)?.addEventListener('change',schedule);
 for(const id of ['notationExample','applyJianpuHeader'])$(id)?.addEventListener('click',()=>setTimeout(schedule,0));
 const observer=new MutationObserver(schedule);for(const id of ['notationSource','jianpuImageStatus'])if($(id))observer.observe($(id),{childList:true,characterData:true,subtree:true});
 const bridge=window.guitarToolkitWeb;let initialized=false;
 window.guitarToolkitWeb=message=>{const request=JSON.parse(message);if(request.command==='arrange'||request.command==='volume'&&!initialized){initialized=true;schedule();}return bridge(message);};
 window.refreshArrangementRange=inspect;
 window.revealArrangementRange=()=>{inspect();panel.scrollIntoView({block:'center'});};
})();
