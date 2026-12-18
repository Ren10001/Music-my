'use strict';
// Browser-specific file/audio bridge. Requests stay on this computer's loopback server.
(() => {
 let context, gain, music, stream, input, processor, silent, metroTimer, metroSources=[], recognition, sourceImage, suppressUntil=0, micGeneration=0;
 let volume=0.6;
 const emit=(name,value)=>window.onNativeEvent?.(name,value);
 async function api(command,args={},signal){
  const response=await fetch('/api/native',{method:'POST',headers:{'Content-Type':'application/json','X-GuitarToolkit-Client':'web'},body:JSON.stringify({command,args}),signal});
  if(!response.ok)throw Error(`本地服务请求失败（${response.status}），请检查网页版服务窗口。`);
  const data=await response.json();if(!data.success)throw Error(data.value);return data.value;
 }
 async function audio(){if(!context){context=new AudioContext();gain=context.createGain();gain.gain.value=volume;gain.connect(context.destination);}await context.resume();return context;}
 function stopMusic(){if(music){try{music.stop();}catch{}music.disconnect();music=null;}}
 function bytes(base64){const raw=atob(base64),buffer=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)buffer[i]=raw.charCodeAt(i);return buffer;}
 async function play(data){const ctx=await audio();const buffer=await ctx.decodeAudioData(bytes(data.audio).buffer);stopMusic();music=ctx.createBufferSource();music.buffer=buffer;music.loop=!!data.loop;music.connect(gain);music.start();}
 function download(name,data,type='application/octet-stream'){
  const blob=data instanceof Blob?data:new Blob([data],{type});const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=(name||'乐谱').replace(/[\\/:*?"<>|]/g,'_');document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);return true;
 }
 function pick(accept,maxBytes){return new Promise((resolve,reject)=>{const element=document.createElement('input');element.type='file';element.accept=accept;element.hidden=true;document.body.append(element);const finish=value=>{element.remove();resolve(value);};element.oncancel=()=>finish(null);element.onchange=()=>{const file=element.files[0];if(file&&file.size>maxBytes){element.remove();reject(Error(`文件不能超过 ${maxBytes/1024/1024} MB。`));}else finish(file||null);};element.click();});}
 const fileUrl=file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('读取本地文件失败。'));reader.readAsDataURL(file);});
 async function library(action,item){
  const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('guitarToolkitPcTabs',1);request.onupgradeneeded=()=>request.result.createObjectStore('tabs',{keyPath:'path'});request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  try{return await new Promise((resolve,reject)=>{const tx=db.transaction('tabs',action==='put'?'readwrite':'readonly'),store=tx.objectStore('tabs');const request=action==='put'?store.put(item):action==='get'?store.get(item):store.getAll();let value;request.onsuccess=()=>value=request.result;tx.oncomplete=()=>resolve(value);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('曲谱保存失败。'));});}finally{db.close();}
 }
 async function pickImage(){const file=await pick('.jpg,.jpeg,.bmp,.png,image/jpeg,image/bmp,image/png',20*1024*1024);if(!file)return null;const preview=await fileUrl(file),image=new Image();image.src=preview;await image.decode();if(image.naturalWidth*image.naturalHeight>12000000)throw Error('图片不能超过 1200 万像素，请先缩小或分割谱页。');sourceImage=image;const canvas=document.createElement('canvas'),scale=Math.min(1,2000/Math.max(image.naturalWidth,image.naturalHeight));canvas.width=Math.round(image.naturalWidth*scale);canvas.height=Math.round(image.naturalHeight*scale);const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);return{name:file.name,preview:canvas.toDataURL('image/jpeg',.85)};}
 async function recognize(options){if(!sourceImage)throw Error('请先选择 JPG/BMP/PNG 图片。');const canvas=document.createElement('canvas');canvas.width=sourceImage.naturalWidth;canvas.height=sourceImage.naturalHeight;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(sourceImage,0,0);const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data;const gray=new Uint8Array(canvas.width*canvas.height);for(let i=0;i<gray.length;i++)gray[i]=Math.floor((rgba[i*4]*299+rgba[i*4+1]*587+rgba[i*4+2]*114)/1000);let binary='';for(let i=0;i<gray.length;i+=16384)binary+=String.fromCharCode(...gray.subarray(i,i+16384));const controller=new AbortController();recognition=controller;try{return await api('recognizeOfflineScore',{gray:btoa(binary),width:canvas.width,height:canvas.height,options},controller.signal);}finally{if(recognition===controller)recognition=null;}}
 function stopMic(){micGeneration++;if(processor){processor.onaudioprocess=null;processor.disconnect();processor=null;}input?.disconnect();silent?.disconnect();stream?.getTracks().forEach(t=>t.stop());stream=input=silent=null;}
 async function startMic(args){
  stopMic();const generation=micGeneration,ctx=await audio();await api('resetTuner');
  if(!navigator.mediaDevices?.getUserMedia)throw Error('浏览器未提供麦克风，请使用 Edge/Chrome 打开本地地址。');
  const captured=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});
  if(generation!==micGeneration){captured.getTracks().forEach(t=>t.stop());return true;}stream=captured;
  input=ctx.createMediaStreamSource(stream);processor=ctx.createScriptProcessor(4096,1,1);silent=ctx.createGain();silent.gain.value=0;input.connect(processor);processor.connect(silent);silent.connect(ctx.destination);
  let sending=false;
  processor.onaudioprocess=async event=>{if(sending||generation!==micGeneration||performance.now()<suppressUntil)return;sending=true;try{const reading=await api('tunerSamples',{samples:Array.from(event.inputBuffer.getChannelData(0)),sampleRate:ctx.sampleRate,...args});if(generation===micGeneration)emit('tuner',reading);}catch(error){if(generation===micGeneration){stopMic();emit('error',{message:error.message});}}finally{sending=false;}};return true;
 }
 function stopMetro(){clearInterval(metroTimer);metroTimer=null;for(const oscillator of metroSources){try{oscillator.stop();}catch{}}metroSources=[];}
 async function startMetro(args){const ctx=await audio();stopMetro();let time=ctx.currentTime+.05,beat=0;const bpm=Math.max(30,Math.min(300,args.bpm)),beats=Math.max(2,Math.min(8,args.beats));const tick=()=>{while(time<ctx.currentTime+.12){const osc=ctx.createOscillator(),env=ctx.createGain();osc.frequency.value=beat===0?1320:880;env.gain.setValueAtTime(.0001,time);env.gain.exponentialRampToValueAtTime(.2,time+.003);env.gain.exponentialRampToValueAtTime(.0001,time+.055);osc.connect(env);env.connect(gain);osc.start(time);osc.stop(time+.06);metroSources.push(osc);osc.onended=()=>{osc.disconnect();env.disconnect();metroSources=metroSources.filter(s=>s!==osc);};const currentBeat=beat;setTimeout(()=>{if(metroTimer)emit('beat',{beat:currentBeat});},Math.max(0,(time-ctx.currentTime)*1000));time+=60/bpm;beat=(beat+1)%beats;}};metroTimer=setInterval(tick,25);tick();return true;}
 async function execute(command,args){
  switch(command){
   case 'analyzeScoreAudio':{const controller=new AbortController();window.cancelLocalScoreAudio=()=>controller.abort();try{return await api(command,args,controller.signal);}finally{window.cancelLocalScoreAudio=null;}}
   case 'arrange':try{return await api(command,args);}catch(error){if(error.message.includes('超出当前弦位范围'))window.revealArrangementRange?.();throw error;}
   case 'pickOfflineScore':return pickImage();
   case 'recognizeOfflineScore':return recognize(args.options);
   case 'exportOfflineScore':{const result=await api(command,args);return download((args.draft.options.title||'图片吉他谱')+'.musicxml',result.xml,'application/vnd.recordare.musicxml+xml');}
   case 'cancelRecognition':recognition?.abort();window.cancelLocalJianpuOcr?.();window.cancelLocalScoreAudio?.();window.cancelScoreAudioJob?.();return true;
   case 'tuner':return startMic(args);
   case 'stopTuner':stopMic();return true;
   case 'volume':volume=Math.max(0,Math.min(1,args.value/100));if(gain)gain.gain.value=volume;return true;
   case 'metronome':return startMetro(args);
   case 'stopMetronome':stopMetro();return true;
   case 'stop':stopMusic();stopMetro();stopMic();return true;
   case 'print':window.print();return true;
   case 'exportText':return download(args.name,args.text,'text/plain;charset=utf-8');
   case 'pickNotation':{const file=await pick('.txt,text/plain',20*1024*1024);if(!file)return null;const text=await file.text();window.clearJianpuImageReview?.();return{name:file.name,kind:'text',text};}
   case 'recognize':throw Error('PC 离线版不调用联网识谱服务。JPG/BMP/PNG 六线谱请使用“图片乐谱”；数字简谱可直接导入文本。');
   case 'pickTab':{const file=await pick('.musicxml,.xml,.mxl,.gp,.gp3,.gp4,.gp5,.gpx',10*1024*1024);if(!file)return null;const item={path:crypto.randomUUID(),name:file.name,data:(await fileUrl(file)).split(',')[1]};await library('put',item);return item;}
   case 'listTabs':return(await library('list')).map(({path,name})=>({path,name}));
   case 'openTab':{const tab=await library('get',args.path);if(!tab)throw Error('曲谱不存在，请重新导入。');return tab;}
   case 'exportArrangement':{const result=await api(command,args);return download(result.name,result.data?bytes(result.data):result.text);}
   default:{if(command.startsWith('play')||['intervalNew','intervalRepeat','tuningComplete'].includes(command)){await audio();if(command==='tuningComplete'||command==='playReference'){suppressUntil=performance.now()+1500;await api('resetTuner');}const result=await api(command,args);if(result?.audio){await play(result);return true;}return result;}return api(command,args);}
  }
 }
 window.guitarToolkitWeb=async message=>{const request=JSON.parse(message);try{window.resolveNative(request.id,true,await execute(request.command,request.args));}catch(error){window.resolveNative(request.id,false,error.name==='AbortError'?'离线识别已取消。':error.name==='NotAllowedError'?'请在浏览器地址栏允许使用麦克风。':error.message);}};
 addEventListener('pagehide',()=>{stopMic();stopMetro();stopMusic();});
 addEventListener('visibilitychange',()=>{if(document.hidden){stopMic();stopMetro();stopMusic();emit('pause',null);}});
 addEventListener('DOMContentLoaded',()=>{
  document.title='吉他工具箱 · PC 离线网页版';document.body.classList.add('desktop');document.querySelector('header small').textContent='GUITAR TOOLKIT · PC 1.2.9';
  const navigation=document.querySelector('body > nav');document.querySelector('main').before(navigation);document.documentElement.style.setProperty('--pc-header-height',document.querySelector('header').offsetHeight+'px');
  document.querySelector('.hero .eyebrow').textContent='PC · LOCAL MUSIC WORKSPACE';document.querySelector('.hero h1').innerHTML='一张练习台<br>从调弦到成谱';document.querySelector('.hero p').textContent='练习、乐理、创作与离线图片识谱，在电脑上完成。';
  const cta=document.querySelector('.hero button');cta.dataset.page='scoreImage';cta.textContent='图片乐谱转 MusicXML　↗';
  document.querySelector('.sectionTitle span').textContent='本机运行 · 无需账号';document.querySelector('#home > .card').textContent='本地算法与模型随包提供。选择图片后在本机识别，逐小节校对并导出 MusicXML。';
  document.querySelector('#exportOfflineScore').textContent='下载 MusicXML 到电脑';document.querySelector('#exportArrangement').textContent='保存到电脑';document.querySelector('#importNotation').textContent='导入数字简谱文本';
  document.querySelector('#jianpu details').hidden=true;document.querySelector('#pickOfflineScore').textContent='选择 JPG／BMP／PNG';
  document.querySelector('#settings .card:last-child p').textContent='草稿、收藏和曲谱库保存在当前浏览器中。清除浏览器数据会删除这些内容，请提前导出。';
  document.querySelector('#about .card').innerHTML='<span class="eyebrow">GUITAR TOOLKIT PC WEB 1.2.9</span><h1>吉他工具箱 · 电脑网页版</h1><p>页面、音色、模型和图片识别核心全部由本机服务提供；运行地址只监听 127.0.0.1。无需账号、密钥或云端识谱。</p><h3>文件与麦克风</h3><p>图片由你手动选择后在本机处理。麦克风采样仅发送到本机调音算法，不保存录音；离开调音器或隐藏页面即停止。浏览器需要麦克风授权。</p><h3>识谱范围</h3><p>支持清晰印刷六线谱初稿，时值和品位须人工校对；持续低音、连音和扫弦不能保证完整还原。简谱指弹现支持 JPG/BMP/PNG 数字简谱图片的本机 OCR；原图与识别文本须校对。PDF 请先转换为图片。</p><h3>保存与退出</h3><p>MusicXML 使用浏览器下载；曲谱库和练习数据保存在当前浏览器。关闭服务窗口可退出。本程序不包含 VST3 宿主或模型训练界面。</p><h3>开源许可</h3><p>GuitarToolkit：MIT；alphaTab：MPL-2.0；ONNX Runtime：MIT；Tesseract.js／core、Basic Pitch 模型：Apache-2.0。OCR 模型与完整第三方许可随程序提供。</p>';
 });
})();
