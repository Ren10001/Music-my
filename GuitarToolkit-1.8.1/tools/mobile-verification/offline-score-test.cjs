const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const output=process.argv[2]||path.join(__dirname,'offline-score-screenshots'),expected=Number(process.argv[3]||0);fs.mkdirSync(output,{recursive:true});
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true}),page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],requests=[],exports=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
 await page.addInitScript(()=>{window.__nativeTest=async message=>{
  const r=JSON.parse(message);
  if(r.command==='recognizeOfflineScore'){
   const image=document.querySelector('#offlineSourceImage'),canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data,gray=new Uint8Array(canvas.width*canvas.height);
   for(let i=0;i<gray.length;i++)gray[i]=Math.floor((rgba[i*4]*299+rgba[i*4+1]*587+rgba[i*4+2]*114)/1000);
   let chunks=[];for(let i=0;i<gray.length;i+=8192)chunks.push(String.fromCharCode(...gray.subarray(i,i+8192)));r.args.gray=btoa(chunks.join(''));r.args.width=canvas.width;r.args.height=canvas.height;
  }
  try{const d=await(await fetch('/native',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(r)})).json();if(r.command==='exportOfflineScore')window.__lastOfflineExport=d;resolveNative(r.id,d.success,d.value);}catch(error){resolveNative(r.id,false,error.message);}
 };});
 await page.goto('http://127.0.0.1:8769/');await page.waitForFunction(()=>typeof catalog!=='undefined'&&catalog&&offlineInitialized);
 await page.evaluate(()=>go('scoreImage'));assert.equal(await page.locator('#exportOfflineScore').isDisabled(),true);
 await page.click('#pickOfflineScore');await page.waitForFunction(()=>document.querySelector('#offlineSourceImage').naturalWidth>0&&document.querySelector('#busy').hidden);
 await page.fill('#offlineTitle','离线识谱验证稿');await page.click('#runOfflineScore');await page.waitForFunction(()=>offlineDraft?.measures?.length>0&&document.querySelector('#busy').hidden,{},{timeout:60000});
 const draft=await page.evaluate(()=>structuredClone(offlineDraft));if(expected)assert.equal(draft.measures.length,expected);
 assert.ok(draft.measures.length>0);assert.ok(draft.measures.flatMap(m=>m.events).length>0);assert.match(await page.locator('#offlineWarnings').innerText(),/校对/);assert.equal(await page.locator('#exportOfflineScore').isDisabled(),true);
 await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(output,'01-recognized.png'),fullPage:true});
 // Real MusicXML export/import, not a mocked XML string.
 await page.click('#previewOfflineScore');await page.waitForFunction(()=>offlineScorePlayer?.score?.masterBars?.length>0,{},{timeout:30000});assert.equal(await page.evaluate(()=>offlineScorePlayer.score.masterBars.length),draft.measures.length);
 await page.waitForSelector('#offlineScoreRender svg');await page.locator('#offlineScoreRender').screenshot({path:path.join(output,'02-musicxml-preview.png')});
 await page.check('#offlineReviewed');await page.evaluate(()=>window.__lastOfflineExport=null);await page.click('#exportOfflineScore');await page.waitForFunction(()=>window.__lastOfflineExport?.success);
 let xml=await page.evaluate(()=>window.__lastOfflineExport.value.xml);assert.match(xml,/<score-partwise/);assert.match(xml,/<string>/);assert.match(xml,/<fret>/);fs.writeFileSync(path.join(output,'recognized.musicxml'),xml);
 // Every edit invalidates review and the previous renderer. Bad rhythm cannot export.
 await page.selectOption('#offlineMeasureSelect','0');await page.locator('#offlineEventRows select').first().selectOption('1920');assert.equal(await page.locator('#offlineReviewed').isChecked(),false);assert.equal(await page.locator('#exportOfflineScore').isDisabled(),true);assert.equal(await page.locator('#offlineScoreRender svg').count(),0);
 await page.check('#offlineReviewed');await page.evaluate(()=>window.__lastOfflineExport=null);await page.click('#exportOfflineScore');await page.waitForFunction(()=>window.__lastOfflineExport?.success===false);assert.match(await page.locator('#toast').innerText(),/时值/);
 await page.locator('#offlineEventRows select').first().selectOption(String(draft.measures[0].events[0].duration));
 const input=page.locator('#offlineEventRows tr').first().locator('input').first();await input.fill('?');await input.dispatchEvent('change');await page.check('#offlineReviewed');await page.evaluate(()=>window.__lastOfflineExport=null);await page.click('#exportOfflineScore');await page.waitForFunction(()=>window.__lastOfflineExport?.success===false);assert.match(await page.locator('#toast').innerText(),/品位/);
 await page.evaluate(d=>{offlineDraft=d;persistOffline();renderOfflineDraft();},draft);
 await page.reload();await page.waitForFunction(()=>offlineInitialized&&offlineDraft?.measures?.length>0);assert.equal(await page.evaluate(()=>offlineDraft.measures.length),draft.measures.length);
 await page.evaluate(()=>go('scoreImage'));for(const width of [360,430,768]){await page.setViewportSize({width,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
 const outside=requests.filter(url=>!url.startsWith('http://127.0.0.1:8769/')&&!url.startsWith('data:')&&!url.startsWith('blob:'));assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
 fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({status:'passed',realJpg:true,measures:draft.measures.length,notes:draft.measures.reduce((a,m)=>a+m.events.reduce((b,e)=>b+e.notes.length,0),0),actualCoreRecognizer:true,actualAlphaTabImport:true,invalidRhythmBlocked:true,unknownFretBlocked:true,reviewRequired:true,externalRequests:outside,errors},null,2));
 console.log('PASS: actual JPG → local C# OCR → editable draft → MusicXML → alphaTab; review and validation gates; no external requests.');await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
