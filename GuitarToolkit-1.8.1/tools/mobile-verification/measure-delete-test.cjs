const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base=process.argv[2]||'http://127.0.0.1:8792',out=process.argv[3],image=process.argv[4];
if(!out||!image)throw Error('Pass output folder and a local score JPG.');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});const page=await context.newPage(),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
  await page.goto(base);await page.waitForFunction(()=>typeof catalog!=='undefined'&&catalog&&offlineInitialized);await page.evaluate(()=>go('scoreImage'));
  const picker=page.waitForEvent('filechooser');await page.click('#pickOfflineScore');await(await picker).setFiles(image);await page.waitForFunction(()=>!document.querySelector('#runOfflineScore').disabled&&document.querySelector('#busy').hidden);
  await page.click('#runOfflineScore');await page.waitForFunction(()=>offlineDraft?.measures?.length>0&&document.querySelector('#busy').hidden,{},{timeout:60000});
  const original=await page.evaluate(()=>structuredClone(offlineDraft));const count=original.measures.length;assert.ok(count>10);assert.ok(await page.locator('#offlineUndoMeasure').isDisabled());
  // Reproduce a detected fragment: an empty first measure before the valid score.
  await page.evaluate(()=>{const fragment=structuredClone(offlineDraft.measures[0]);fragment.events=[];offlineDraft.measures.unshift(fragment);offlineDraft.measures.forEach((m,i)=>m.number=i+1);persistOffline();renderOfflineDraft();});
  assert.match(await page.locator('#offlineMeasureStatus').innerText(),/0\.00/);await page.check('#offlineReviewed');await page.click('#offlineDeleteMeasure');
  assert.equal(await page.evaluate(()=>offlineDraft.measures.length),count);assert.equal(await page.locator('#offlineReviewed').isChecked(),false);assert.ok(await page.locator('#exportOfflineScore').isDisabled());assert.match(await page.locator('#offlineWarnings').innerText(),/删节前/);
  assert.deepEqual(await page.evaluate(()=>offlineDraft.measures.map(m=>m.number)),Array.from({length:count},(_,i)=>i+1));
  assert.deepEqual(await page.evaluate(()=>offlineDraft.measures[0]),original.measures[0]);
  await page.click('#previewOfflineScore');await page.waitForFunction(n=>offlineScorePlayer?.score?.masterBars?.length===n,count,{timeout:30000});await page.waitForSelector('#offlineScoreRender svg');await page.check('#offlineReviewed');
  // Removing a middle measure invalidates a rendered score and confirmation.
  await page.selectOption('#offlineMeasureSelect','7');await page.click('#offlineDeleteMeasure');assert.equal(await page.evaluate(()=>offlineDraft.measures.length),count-1);assert.equal(await page.locator('#offlineReviewed').isChecked(),false);assert.equal(await page.locator('#offlineScoreRender svg').count(),0);
  // Edits in a retained measure must survive undo of another measure.
  await page.selectOption('#offlineMeasureSelect','4');const fret=page.locator('#offlineEventRows tr').first().locator('input').first();await fret.fill('7');await fret.dispatchEvent('change');const edited=await page.evaluate(()=>structuredClone(offlineDraft.measures[4]));
  await page.fill('#offlineTitle','删除后修改的曲名');await page.locator('#offlineTitle').dispatchEvent('change');await page.click('#offlineUndoMeasure');
  assert.equal(await page.evaluate(()=>offlineDraft.measures.length),count);assert.equal(await page.evaluate(()=>offlineMeasureIndex),7);assert.deepEqual(await page.evaluate(()=>offlineDraft.measures[4]),edited);assert.deepEqual(await page.evaluate(()=>offlineDraft.measures[7]),original.measures[7]);assert.equal(await page.evaluate(()=>offlineDraft.options.title),'删除后修改的曲名');
  // Persisted undo is also available after a refresh.
  await page.reload();await page.waitForFunction(()=>offlineInitialized&&offlineDraft);await page.evaluate(()=>go('scoreImage'));await page.click('#offlineUndoMeasure');assert.equal(await page.evaluate(()=>offlineDraft.measures.length),count+1);assert.equal(await page.evaluate(()=>offlineDraft.measures[0].events.length),0);assert.deepEqual(await page.evaluate(()=>offlineDraft.measures[5].events),edited.events);
  await page.click('#offlineDeleteMeasure');await page.selectOption('#offlineMeasureSelect',String(count-1));await page.click('#offlineDeleteMeasure');assert.equal(await page.evaluate(()=>offlineMeasureIndex),count-2);await page.click('#offlineUndoMeasure');assert.equal(await page.evaluate(()=>offlineMeasureIndex),count-1);
  // The real downloaded MusicXML contains exactly the retained measures.
  await page.check('#offlineReviewed');const download=page.waitForEvent('download');await page.click('#exportOfflineScore');const file=await download;const xmlPath=path.join(out,'retained-measures.musicxml');await file.saveAs(xmlPath);const xml=fs.readFileSync(xmlPath,'utf8');assert.equal((xml.match(/<measure number=/g)||[]).length,count);assert.match(xml,new RegExp(`<measure number="${count}"`));
  const retained=await page.evaluate(()=>structuredClone(offlineDraft.measures));
  for(let i=0;i<count;i++)await page.click('#offlineDeleteMeasure');
  assert.equal(await page.evaluate(()=>offlineDraft.measures.length),0);assert.ok(await page.locator('#offlineDeleteMeasure').isDisabled());assert.ok(await page.locator('#previewOfflineScore').isDisabled());assert.ok(await page.locator('#exportOfflineScore').isDisabled());assert.match(await page.locator('#offlineMeasureStatus').innerText(),/所有小节已删除/);
  await page.reload();await page.waitForFunction(()=>offlineInitialized&&offlineDraft);await page.evaluate(()=>go('scoreImage'));assert.ok(await page.locator('#offlineDraftArea').isVisible());assert.ok(await page.locator('#offlineUndoMeasure').isEnabled());assert.ok(await page.locator('#previewOfflineScore').isDisabled());
  for(let i=0;i<count;i++)await page.click('#offlineUndoMeasure');assert.deepEqual(await page.evaluate(()=>offlineDraft.measures),retained);assert.ok(await page.locator('#previewOfflineScore').isEnabled());
  await page.selectOption('#offlineMeasureSelect','4');await page.screenshot({path:path.join(out,'measure-delete-controls.png'),fullPage:true});
  await page.click('#offlineDeleteMeasure');await page.click('#clearOfflineScore');assert.equal(await page.evaluate(()=>offlineDeletedMeasures.length),0);assert.equal(await page.locator('#offlineDraftArea').isVisible(),false);
  const outside=requests.filter(u=>!u.startsWith(base+'/')&&!u.startsWith('data:')&&!u.startsWith('blob:'));assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({status:'passed',actualJpg:true,originalMeasures:count,emptyFragmentDeleted:true,firstMiddleLastDeletion:true,renumbering:true,retainedEditsAndCoordinatesPreserved:true,previewAndReviewInvalidated:true,undoAfterReload:true,deleteAllAndRestoreAll:true,exportedMeasureCount:count,clearResetsHistory:true,externalRequests:outside,errors},null,2));
  console.log('PASS: empty/first/middle/last measure deletion, numbering, edited data preservation, persistent undo, delete-all/reload/restore-all, and actual MusicXML download.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
