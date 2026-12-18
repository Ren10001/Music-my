const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const output=process.argv[2]||path.join(__dirname,'instrument-screenshots');
fs.mkdirSync(output,{recursive:true});
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
 await context.addInitScript(()=>{window.__nativeTest=async message=>{const r=JSON.parse(message);try{const response=await fetch('/native',{method:'POST',headers:{'Content-Type':'application/json'},body:message});const data=await response.json();window.resolveNative(r.id,data.success,data.value);}catch(error){window.resolveNative(r.id,false,error.message);}};});
 const page=await context.newPage(), errors=[],commands=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(r.url().endsWith('/native'))commands.push(JSON.parse(r.postData()).command);});
 const ready=()=>page.waitForFunction(()=>typeof catalog!=='undefined'&&catalog&&document.querySelectorAll('#commonKeyList button').length===7);
 const emit=frequency=>page.evaluate(f=>window.onNativeEvent('tuner',{frequency:f,volume:.2}),frequency);
 const snapshot=async name=>{await page.evaluate(()=>{scrollTo(0,0);document.activeElement?.blur();document.querySelector('#toast').classList.remove('visible');});await page.screenshot({path:path.join(output,name+'.png'),fullPage:true,animations:'disabled'});};
 const noOverflow=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal overflow');
 await page.goto('http://127.0.0.1:8769/');await ready();
 await page.evaluate(()=>go('settings'));assert.equal(await page.locator('[data-tuner-style]').count(),3);
 await snapshot('01-settings');
 for(const mode of ['trace','ruler','dial']){
  await page.click(`[data-tuner-style="${mode}"]`);
  assert.equal(await page.locator(`[data-tuner-style="${mode}"]`).getAttribute('aria-checked'),'true');
  await page.click('#previewTunerStyle');await page.click('#startTuner');await page.waitForFunction(()=>tunerRunning);
  assert.equal(await page.locator('#tunerInstrument [data-tuner-string]').count(),6);
  await emit(82.406889);assert.equal(await page.locator('#tunerTarget').innerText(),'E2');
  await emit(329.627557);assert.equal(await page.locator('#tunerTarget').innerText(),'E4');
  assert.equal(await page.locator('.tuner-stage').getAttribute('data-status'),'in');
  await emit(196*Math.pow(2,-15/1200));assert.equal(await page.locator('#tunerTarget').innerText(),'G3');
  assert.match(await page.locator('#cents').innerText(),/-15.0/);
  await page.click('#tunerInstrument [data-tuner-string="0"]');assert.equal(await page.locator('#tunerAuto').isChecked(),false);
  await emit(329.627557);assert.match(await page.locator('#cents').innerText(),/2400.0/);assert.equal(await page.locator('.tuner-stage').getAttribute('data-status'),'sharp');
  await emit(82.406889*Math.pow(2,2/1200));assert.equal(await page.locator('.tuner-stage').getAttribute('data-status'),'in');
  await noOverflow();await snapshot('02-tuner-'+mode);
  await emit(0);assert.equal(await page.locator('.tuner-stage').getAttribute('data-status'),'waiting');assert.match(await page.locator('#cents').innerText(),/等待/);
  await page.check('#tunerAuto');await page.fill('#referenceA','432');await page.dispatchEvent('#referenceA','change');await emit(108);assert.equal(await page.locator('#tunerTarget').innerText(),'A2');assert.equal(await page.locator('.tuner-stage').getAttribute('data-status'),'in');
  await page.click('#playTuningReference');await page.waitForFunction(()=>pending.size===0);assert.ok(commands.includes('playReference'));await emit(196);assert.match(await page.locator('#cents').innerText(),/等待/);await page.evaluate(()=>referenceUntil=0);
  await page.fill('#referenceA','440');await page.dispatchEvent('#referenceA','change');
  await page.evaluate(()=>go('settings'));
 }
 await page.reload();await ready();assert.equal(await page.evaluate(()=>tunerStyle),'dial');
 await page.evaluate(()=>go('tuner'));for(let i=0;i<8;i++){await page.selectOption('#tuning',String(i));assert.equal(await page.locator('#tunerInstrument [data-tuner-string]').count(),6);}
 await page.selectOption('#tuning','0');await page.evaluate(()=>go('chords'));await snapshot('03-keys');
 const names={C:['C','Dm','Em','F','G','Am','G7'],D:['D','Em','F#m','G','A','Bm','A7'],E:['E','F#m','G#m','A','B','C#m','B7'],F:['F','Gm','Am','Bb','C','Dm','C7'],G:['G','Am','Bm','C','D','Em','D7'],A:['A','Bm','C#m','D','E','F#m','E7'],B:['B','C#m','D#m','E','F#','G#m','F#7']};
 for(const key of Object.keys(names)){
  await page.click(`[data-common-key="${key}"]`);await page.waitForFunction(k=>currentCommon?.key===k&&document.querySelectorAll('.common-chord-card').length===7,key);
  assert.deepEqual(await page.locator('.chord-card-heading b').allTextContents(),names[key]);assert.equal(await page.locator('#commonChordGrid svg').count(),7);
  assert.equal(await page.locator('#commonChordGrid svg [x="NaN"]').count(),0);
  await page.locator('.chord-card-main').first().click();assert.equal(await page.locator('.common-chord-tip').first().isVisible(),true);
  await page.locator('[data-common-play]').last().click();await page.waitForFunction(()=>pending.size===0);
  await noOverflow();if(['C','D','B'].includes(key))await snapshot('04-chords-'+key);
  await page.click('#commonKeyBack');
 }
 await page.click('[data-common-key="D"]');await page.waitForFunction(()=>currentCommon?.key==='D');await page.getByRole('button',{name:'收藏 F#m',exact:true}).click();assert.equal(await page.getByRole('button',{name:'取消收藏 F#m',exact:true}).getAttribute('aria-pressed'),'true');
 await page.click('#allChordMode');await page.selectOption('#chordRoot','F#');await page.selectOption('#chordType','m');await page.waitForFunction(()=>document.querySelector('#chordName').textContent==='F#m');assert.equal(await page.locator('#chordDiagram svg').count(),1);
 await page.evaluate(()=>go('settings'));await page.selectOption('#theme','dark');await snapshot('05-settings-dark');await page.evaluate(()=>go('chords'));await page.click('#commonChordMode');await snapshot('06-chords-dark');
 for(const width of [320,360,430,768]){await page.setViewportSize({width,height:844});for(const id of ['tuner','settings','chords']){await page.evaluate(id=>go(id),id);await noOverflow();}}
 assert.deepEqual(errors,[]);fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({status:'passed',styles:3,keys:7,chordEntries:49,widths:[320,360,390,430,768],octaves:true,manualLock:true,calibration:true,persistence:true,commands:[...new Set(commands)],errors},null,2));
 console.log('PASS: 3 tuner styles, calibrated absolute-pitch string selection, persistence, 49 chord cards, actual synthesis, responsive light/dark views. Hardware microphone is not simulated.');await browser.close();
})().catch(e=>{console.error(e);process.exit(1);});
