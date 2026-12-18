const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base=process.argv[2]||'http://127.0.0.1:8793',out=process.argv[3],fixtures=process.argv[4];
if(!out||!fixtures)throw Error('Pass output and independently engraved fixture folders.');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});const requests=[],outside=[],errors=[];
  context.on('request',r=>{requests.push(r.url());if(!r.url().startsWith(base+'/')&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))outside.push(r.url());});
  await context.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(base);await page.waitForFunction(()=>typeof catalog!=='undefined'&&catalog&&document.querySelector('#chordDiagram svg'));await page.evaluate(()=>go('jianpu'));
  async function pick(name){const chooser=page.waitForEvent('filechooser');await page.click('#chooseJianpuImage');await(await chooser).setFiles(path.join(fixtures,name));await page.waitForFunction(()=>document.querySelector('#busy').hidden);}
  async function recognize(){await page.click('#runJianpuImage');await page.waitForFunction(()=>document.querySelector('#busy').hidden,{},{timeout:60000});}
  const basic='| 1/4 2/4 3/4 5/4 | 6/4 5/4 3/4 2/4 | | 4/4 3/4 2/4 5/4 | 1/4 - - - |';
  const rhythm="| 1'/8 2/8 3,/4 5/4 0/4 | 6/4. 5/8 3/4 2/4 |";const results=[];
  for(const [name,expected,bars] of [['basic.jpg',basic,4],['basic.bmp',basic,4],['arial.jpg',basic,4],['arial.bmp',basic,4],['rhythm.jpg',rhythm,2],['rhythm.bmp',rhythm,2],['lyrics.jpg',basic,4],['lyrics.bmp',basic,4]]){
   await pick(name);await recognize();const text=await page.locator('#notationText').inputValue();assert.equal(text.split('\n').slice(4).join(' ').replace(/\s+/g,' ').trim(),expected,name+' text');assert.ok(await page.locator('#arrange').isDisabled());
   await page.check('#jianpuImageReviewed');assert.ok(await page.locator('#arrange').isEnabled());await page.click('#arrange');await page.waitForSelector('#notationScore svg');assert.equal(await page.evaluate(()=>arrangement.bars),bars,name+' bars');
   const event=page.waitForEvent('download');await page.click('#exportArrangement');const download=await event;await download.saveAs(path.join(out,name+'.musicxml'));assert.match(fs.readFileSync(path.join(out,name+'.musicxml'),'utf8'),/<score-partwise/);
   results.push({file:name,bars,textMatched:true,realOcr:true,realArrangement:true});
  }
  await page.evaluate(()=>{scrollTo(0,0);document.querySelector('#toast').classList.remove('visible');});await page.screenshot({path:path.join(out,'jianpu-image-ocr.png'),fullPage:true});
  const saved=await page.locator('#notationText').inputValue();await page.locator('#notationText').fill(saved+' ');assert.ok(await page.locator('#arrange').isDisabled());assert.equal(await page.locator('#jianpuImageReviewed').isChecked(),false);
  await page.reload();await page.waitForFunction(()=>typeof catalog!=='undefined'&&catalog);await page.evaluate(()=>go('jianpu'));assert.equal(await page.locator('#notationText').inputValue(),saved+' ');assert.ok(await page.locator('#arrange').isDisabled());assert.ok(await page.locator('#jianpuImageReview').isVisible());
  await pick('blank.bmp');const beforeBlank=await page.locator('#notationText').inputValue();await recognize();assert.equal(await page.locator('#notationText').inputValue(),beforeBlank);assert.match(await page.locator('#toast').innerText(),/没有找到|没有识别/);
  await pick('unknown.bmp');await recognize();assert.match(await page.locator('#notationText').inputValue(),/\?/);await page.check('#jianpuImageReviewed');await page.click('#arrange');await page.waitForFunction(()=>document.querySelector('#busy').hidden);assert.match(await page.locator('#toast').innerText(),/无法识别/);assert.equal(await page.locator('#notationScore svg').count(),0);
  await pick('basic.bmp');const beforeCancel=await page.locator('#notationText').inputValue();await page.click('#runJianpuImage');await page.click('#busyCancel');await page.waitForFunction(()=>document.querySelector('#busy').hidden);assert.equal(await page.locator('#notationText').inputValue(),beforeCancel);assert.match(await page.locator('#toast').innerText(),/取消/);
  await page.click('#notationExample');assert.ok(await page.locator('#arrange').isEnabled());await page.click('#arrange');await page.waitForSelector('#notationScore svg');assert.equal(await page.evaluate(()=>arrangement.bars),4);
  // BMP also works in the existing six-line guitar image workflow.
  await page.evaluate(()=>go('scoreImage'));const chooser=page.waitForEvent('filechooser');await page.click('#pickOfflineScore');await(await chooser).setFiles(path.join(fixtures,'guitar-tab.bmp'));await page.waitForFunction(()=>!document.querySelector('#runOfflineScore').disabled&&document.querySelector('#busy').hidden);await page.click('#runOfflineScore');await page.waitForFunction(()=>offlineDraft?.measures?.length>0&&document.querySelector('#busy').hidden,{},{timeout:60000});assert.equal(await page.evaluate(()=>offlineDraft.measures.length),19);
  for(const width of [650,1024,1920]){await page.setViewportSize({width,height:1000});await page.evaluate(()=>go('jianpu'));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+width);}
  assert.ok(requests.some(u=>u.endsWith('/worker.min.js')));assert.ok(requests.some(u=>/tesseract-core.*\.wasm\.js$/.test(u)));assert.ok(requests.some(u=>u.endsWith('/eng.traineddata.gz')));assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({status:'passed',fixtures:results,coldLocalEngineAndModel:true,allExternalRequestsBlocked:true,externalRequests:outside,reviewRequired:true,editsAndReloadInvalidateReview:true,blankPreservesText:true,unknownBlocksArrangement:true,cancelPreservesText:true,exampleWorkflowPreserved:true,bmpGuitarTabMeasures:19,errors},null,2));
  console.log('PASS: real local OCR of JPG/BMP in two fonts; octave/beam/dotted/extension/bar interpretation; actual fingerstyle MusicXML; review, unknown, reload, cancel and BMP guitar-tab workflows; external network blocked.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
