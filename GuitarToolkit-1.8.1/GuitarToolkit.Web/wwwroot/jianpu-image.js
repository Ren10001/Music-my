'use strict';
(()=>{
 let source=null,job=null,headerHints=null,lastImageDraft=false,reviewRequired=load('jianpuImageReviewRequired',false)===true;
 const panel=document.createElement('div');panel.id='jianpuImagePanel';panel.className='jianpu-image-panel';panel.hidden=true;
 panel.innerHTML='<div class="row"><h3>本机离线识别 · 图片简谱</h3><button id="runJianpuImage" type="button">离线识别到文本</button></div><p id="jianpuImageName" class="muted"></p><p class="muted">请裁出纯数字谱行，排除标题、歌词、和弦图及其他谱表。支持清晰印刷简谱与谱行分离。以下设置写入文本；可读取的页眉调号／拍号会给出建议，须确认。</p><div class="row"><label>曲名<input id="jianpuImageTitle" maxlength="100" value="图片简谱"></label><label>调号 1=<input id="jianpuImageKey" value="C" maxlength="4"></label><label>拍号<select id="jianpuImageMeter"><option>4/4</option><option>3/4</option><option>2/4</option><option>6/8</option></select></label><label>速度 BPM<input id="jianpuImageTempo" type="number" min="30" max="240" value="84"></label></div><div class="row jianpu-crop-controls"><label>裁掉上边 %<input id="jianpuCropTop" type="number" min="0" max="95" value="0"></label><label>裁掉下边 %<input id="jianpuCropBottom" type="number" min="0" max="95" value="0"></label><label>裁掉左边 %<input id="jianpuCropLeft" type="number" min="0" max="95" value="0"></label><label>裁掉右边 %<input id="jianpuCropRight" type="number" min="0" max="95" value="0"></label></div><div class="jianpu-image-preview"><canvas id="jianpuImageCanvas" aria-label="待识别的简谱范围及识别标记"></canvas></div><p id="jianpuImageStatus" class="offline-notice" role="status" aria-live="polite">选择清晰图片后点击离线识别。</p>';
 const review=document.createElement('div');review.id='jianpuImageReview';review.className='offline-notice';review.innerHTML='<label class="check"><input id="jianpuImageReviewed" type="checkbox">我已对照原谱核对数字、八度、节奏和小节线，再生成指弹谱</label><span>这是待校对草稿。? 和不完整小节必须修正；未检出的节奏线会暂按四分音符处理。</span>';
 const hint=document.createElement('div');hint.className='offline-notice';hint.hidden=true;hint.innerHTML='<p id="jianpuHeaderHintText"></p><button id="applyJianpuHeader" type="button" class="secondary">采用页眉调号／拍号</button>';panel.append(hint);
 const choose=document.createElement('button');choose.id='chooseJianpuImage';choose.className='secondary';choose.textContent='导入简谱图片 JPG／BMP／PNG';choose.type='button';
 document.querySelector('#importNotation').after(choose);document.querySelector('#notationSource').after(panel);
 document.querySelector('#notationText').closest('label').after(review);
 const diagnostics=document.createElement('p');diagnostics.id='jianpuMeasureDiagnostics';diagnostics.className='offline-notice';diagnostics.setAttribute('role','status');review.before(diagnostics);
 function updateReview(){review.hidden=!reviewRequired;diagnostics.hidden=!reviewRequired;$('arrange').disabled=reviewRequired&&!$('jianpuImageReviewed').checked;const result=GTJianpuOmr.validateMeasures($('notationText').value);diagnostics.textContent=!result?'请先填写有效拍号 time=2/4 等。':result.issues.length?`小节检查：${result.measures} 小节，${result.issues.length} 小节须校对。`+result.issues.slice(0,15).map(m=>`第 ${m.number} 小节：${m.unknown?'含未知符号，已读 ':''}${m.beats} / ${m.expected} 拍`).join('；')+(result.issues.length>15?'；其余请逐小节检查。':'。'):`小节检查：${result.measures} 小节时值合计符合拍号；仍须核对音高、八度点与漏音。`;}
 function requireReview(){reviewRequired=true;store('jianpuImageReviewRequired',true);$('jianpuImageReviewed').checked=false;updateReview();}
 window.requireJianpuDraftReview=requireReview;
 window.clearJianpuImageReview=()=>{lastImageDraft=false;headerHints=null;hint.hidden=true;reviewRequired=false;store('jianpuImageReviewRequired',false);$('jianpuImageReviewed').checked=false;updateReview();};
 window.cancelLocalJianpuOcr=()=>{if(job){job.cancelled=true;job.reject(Error('图片简谱识别已取消，原文本未修改。'));job.worker?.terminate();}};
 function crop(){
  if(!source)throw Error('请先选择 JPG、BMP 或 PNG 简谱图片。');
  const values=['Left','Right','Top','Bottom'].map(side=>Number($('jianpuCrop'+side).value));
  if(values.some(v=>!Number.isFinite(v)||v<0||v>95)||values[0]+values[1]>=98||values[2]+values[3]>=98)throw Error('裁剪边距无效，请至少保留一段完整谱行。');
  const [left,right,top,bottom]=values,w=Math.round(source.naturalWidth*(100-left-right)/100),h=Math.round(source.naturalHeight*(100-top-bottom)/100);
  const small=w<600,scale=Math.min(small?4:2,Math.max(1,1600/w),Math.sqrt(12000000/(w*h)));
  const canvas=$('jianpuImageCanvas');canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=!small;ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(source,source.naturalWidth*left/100,source.naturalHeight*top/100,w,h,0,0,canvas.width,canvas.height);return canvas;
 }
 on('chooseJianpuImage',async()=>{
  const file=await new Promise((resolve,reject)=>{const input=document.createElement('input');input.type='file';input.accept='.jpg,.jpeg,.bmp,.png,image/jpeg,image/bmp,image/png';input.hidden=true;document.body.append(input);input.oncancel=()=>{input.remove();resolve(null);};input.onchange=()=>{const chosen=input.files[0];input.remove();if(chosen?.size>20*1024*1024)reject(Error('图片不能超过 20 MB。'));else resolve(chosen||null);};input.click();});
  if(!file)return;
  await busy('读取本地简谱图片…',async()=>{const url=URL.createObjectURL(file),image=new Image();try{image.src=url;await image.decode();if(image.naturalWidth*image.naturalHeight>12000000)throw Error('图片不能超过 1200 万像素，请先缩小或分割谱页。');source=image;headerHints=null;hint.hidden=true;lastImageDraft=false;panel.hidden=false;$('jianpuImageTitle').value=file.name.replace(/\.[^.]+$/,'');$('jianpuImageName').textContent=file.name+' · '+image.naturalWidth+' × '+image.naturalHeight;for(const side of ['Top','Bottom','Left','Right'])$('jianpuCrop'+side).value='0';crop();$('jianpuImageStatus').textContent='图片已载入，当前简谱文本尚未修改。调整识别范围后点击“离线识别到文本”。';}catch(error){throw Error('图片读取失败：'+error.message);}finally{URL.revokeObjectURL(url);}});
 });
 for(const side of ['Top','Bottom','Left','Right'])on('jianpuCrop'+side,()=>{crop();$('jianpuImageStatus').textContent='识别范围已修改，请重新点击“离线识别到文本”。';if(reviewRequired)requireReview();},'change');
 on('runJianpuImage',()=>busy('正在本机准备数字识别…',async()=>{
  const key=$('jianpuImageKey').value.trim(),tempo=Number($('jianpuImageTempo').value),meter=$('jianpuImageMeter').value,title=$('jianpuImageTitle').value.trim()||'图片简谱';
  if(!/^[A-Ga-g][#b]?[3-5]?$/.test(key)||!Number.isInteger(tempo)||tempo<30||tempo>240)throw Error('请填写有效调号（如 C、G、Bb）及 30–240 BPM 速度。');
  if(job)throw Error('请先完成或取消当前识别。');
  const current={cancelled:false,worker:null,reject:null},cancelled=new Promise((_,reject)=>current.reject=reject);job=current;
  const process=async()=>{
   const canvas=crop(),prepared=GTJianpuOmr.prepare(canvas);
   const worker=await Tesseract.createWorker('eng',1,{workerPath:new URL('vendor/ocr/worker.min.js',location.href).href,corePath:new URL('vendor/ocr/core/',location.href).href,langPath:new URL('vendor/ocr/lang/',location.href).href,workerBlobURL:false,cacheMethod:'none',gzip:true,errorHandler:()=>{},logger:message=>{if(job===current&&!current.cancelled)$('busyText').textContent='本机离线识别：'+(message.status==='recognizing text'?Math.round((message.progress||0)*100)+'%':message.status);}});
   current.worker=worker;if(current.cancelled){await worker.terminate();throw Error('图片简谱识别已取消。');}
   await worker.setParameters({tessedit_char_whitelist:'0123456789#b',tessedit_pageseg_mode:'6',preserve_interword_spaces:'1',user_defined_dpi:'300'});
   const result=await worker.recognize(prepared.clean,{}, {blocks:true,text:true});if(current.cancelled)throw Error('图片简谱识别已取消。');
   $('busyText').textContent='正在逐字复核易混淆数字…';await GTJianpuOmr.refine(worker,result.data,prepared,()=>current.cancelled);
   const draft=GTJianpuOmr.interpret(result.data,prepared);headerHints=await GTJianpuOmr.readHeader(worker,prepared,()=>current.cancelled);if(current.cancelled)throw Error('图片简谱识别已取消。');
   $('notationText').value=`title=${title.replace(/[\r\n]/g,' ')}\n1=${key}\ntime=${meter}\ntempo=${tempo}\n${draft.body}`;$('notationChords').value='';invalidateArrangement();saveNotation();requireReview();lastImageDraft=true;hint.hidden=!headerHints;
   if(headerHints)$('jianpuHeaderHintText').textContent='页眉建议：'+(headerHints.keyNeedsReview?'调号含未确认记号，请对照原图手填。 ':'')+(headerHints.key?'1='+headerHints.key+'　':'')+(headerHints.meter?'拍号 '+headerHints.meter:'')+'。当前文本采用 1='+key+'、'+meter+'；请核对后采用或手动修正。';
   $('notationSource').textContent='离线图片简谱初稿 · 请对照上方原图校对文本';$('jianpuImageStatus').textContent=`${draft.automaticRows?`已定位 ${draft.detectedRows} 行数字谱，已分离标题／歌词区域。`:`未定位可靠谱行，请手动裁剪标题和歌词。`}已识别 ${draft.notes} 个数字音符，${draft.unknown} 个未知符号、${draft.lowConfidence} 个待重点复核数字。绿色／黄色框不代表已找出全部错误。\n`+draft.warnings.join('\n');
   const ctx=canvas.getContext('2d');ctx.lineWidth=2;for(const box of draft.boxes){ctx.strokeStyle=box.unknown?'#c98119':'#27816b';ctx.strokeRect(box.x0-2,box.y0-2,box.x1-box.x0+4,box.y1-box.y0+4);}
   return draft;
  };
  try{await Promise.race([process(),cancelled]);}finally{if(job===current)job=null;current.cancelled=true;await current.worker?.terminate();}
 },true));
 function syncHeader(){if(!lastImageDraft)return;const key=$('jianpuImageKey').value.trim(),meter=$('jianpuImageMeter').value,tempo=Number($('jianpuImageTempo').value);if(!/^[A-Ga-g][#b]?[3-5]?$/.test(key)||!Number.isInteger(tempo)||tempo<30||tempo>240)throw Error('请检查调号和速度。');$('notationText').value=$('notationText').value.replace(/^title=.*$/m,'title='+($('jianpuImageTitle').value.trim()||'图片简谱')).replace(/^1=.*$/m,'1='+key).replace(/^time=.*$/m,'time='+meter).replace(/^tempo=.*$/m,'tempo='+tempo);invalidateArrangement();saveNotation();requireReview();}
 on('applyJianpuHeader',()=>{if(!headerHints||!lastImageDraft)return;if(headerHints.key)$('jianpuImageKey').value=headerHints.key;if(headerHints.meter)$('jianpuImageMeter').value=headerHints.meter;syncHeader();hint.hidden=true;toast('已更新调号／拍号，请继续校对音符和节奏。');});
 for(const id of ['jianpuImageKey','jianpuImageMeter','jianpuImageTempo','jianpuImageTitle'])on(id,syncHeader,'change');
 on('jianpuImageReviewed',updateReview,'change');on('notationText',()=>{if(reviewRequired)requireReview();},'input');on('notationExample',()=>window.clearJianpuImageReview());
 updateReview();
})();
