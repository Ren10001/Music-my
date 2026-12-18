const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const output=process.argv[2]||path.join(__dirname,'completion-screenshots');fs.mkdirSync(output,{recursive:true});
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true}),page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[],commands=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().endsWith('/native'))commands.push(JSON.parse(r.postData()));});
 await page.addInitScript(()=>{window.__testNow=0;Object.defineProperty(performance,'now',{value:()=>window.__testNow,configurable:true});window.__nativeTest=async message=>{const r=JSON.parse(message),d=await(await fetch('/native',{method:'POST',headers:{'Content-Type':'application/json'},body:message})).json();resolveNative(r.id,d.success,d.value);};});
 await page.goto('http://127.0.0.1:8769/');await page.waitForFunction(()=>typeof catalog!=='undefined'&&catalog&&document.querySelectorAll('#commonKeyList button').length===7);
 await page.evaluate(()=>go('tuner'));await page.click('#startTuner');await page.waitForFunction(()=>tunerRunning);
 let time=0;const notes=[82.4068892282,110,146.8323839587,195.9977179909,246.9416506281,329.6275569129];
 const emit=async(f,cents=0,volume=.2)=>{time+=100;await page.evaluate(({f,time,volume})=>{window.__testNow=time;onNativeEvent('tuner',{frequency:f,volume});},{f:f*Math.pow(2,cents/1200),time,volume});};
 const acknowledge=()=>page.waitForFunction(()=>pending.size===0);
 const unmute=()=>page.evaluate(()=>{referenceUntil=0;});
 const hold=async(index,cents=0)=>{for(let n=0;n<(index>=3?7:16);n++)await emit(notes[index],cents);await acknowledge();};
 const beepCount=()=>commands.filter(r=>r.command==='tuningComplete').length;
 for(let n=0;n<15;n++)await emit(notes[0],4.5);
 assert.equal(await page.locator('.tuner-string.completed').count(),0);assert.equal(beepCount(),0);
 await emit(notes[0],-4.5);await acknowledge();assert.equal(beepCount(),1);assert.equal(await page.locator('.tuner-string.completed').count(),1);assert.match(await page.locator('#tuningCompletionCount').innerText(),/1 \/ 6/);
 // A perfectly matched speaker tone during suppression cannot advance another string.
 await hold(1);assert.equal(beepCount(),1);assert.equal(await page.evaluate(()=>tuningSession.completed[1]),false);await unmute();
 for(let i=1;i<6;i++){
  if(i>=3){
   for(let n=0;n<6;n++)await emit(notes[i],4);
   assert.equal(await page.evaluate(i=>tuningSession.completed[i],i),false);assert.equal(beepCount(),i);
   assert.match(await page.locator('#tuningInstruction').innerText(),/0.5 \/ 0.6 秒/);
   await emit(notes[i],-4);await acknowledge();
  }else await hold(i,i%2?4:-4);
  assert.equal(beepCount(),i+1);await unmute();
 }
 assert.equal(await page.locator('.tuner-string.completed').count(),6);assert.equal(await page.locator('#tuningCompletionCount').innerText(),'✓ 六根弦已完成');
 for(const style of ['trace','ruler','dial']){
  await page.evaluate(style=>selectTunerStyle(style),style);await emit(notes[0]);
  assert.equal(await page.locator('.tuner-string.completed').count(),6);assert.equal(beepCount(),6);
  await page.evaluate(()=>{scrollTo(0,0);document.activeElement?.blur();});await page.screenshot({path:path.join(output,'completed-'+style+'.png'),fullPage:true,animations:'disabled'});
 }
 // Hysteresis: a brief or small deviation preserves completion; a sustained large one revokes it.
 for(let n=0;n<5;n++)await emit(notes[0],20);await emit(notes[0],0);assert.equal(await page.evaluate(()=>tuningSession.completed[0]),true);
 for(let n=0;n<9;n++)await emit(notes[0],20);assert.equal(await page.evaluate(()=>tuningSession.completed[0]),false);
 await hold(0);assert.equal(beepCount(),7);await unmute();
 await page.click('#resetTuningSession');assert.equal(await page.locator('.tuner-string.completed').count(),0);
 await page.locator('#tuner details').evaluate(d=>d.open=true);await page.uncheck('#tunerCompletionSound');await hold(0);assert.equal(beepCount(),7);assert.equal(await page.evaluate(()=>tuningSession.completed[0]),true);
 await page.fill('#referenceA','432');await page.dispatchEvent('#referenceA','change');assert.equal(await page.locator('.tuner-string.completed').count(),0);
 await page.selectOption('#tuning','1');assert.equal(await page.locator('.tuner-string.completed').count(),0);
 await page.selectOption('#tuning','0');await page.fill('#referenceA','440');await page.dispatchEvent('#referenceA','change');
 for(let n=0;n<10;n++)await emit(notes[0]);await page.evaluate(()=>go('settings'));await page.evaluate(()=>go('tuner'));await page.click('#startTuner');await page.waitForFunction(()=>tunerRunning);
 for(let n=0;n<6;n++)await emit(notes[0]);assert.equal(await page.locator('.tuner-string.completed').count(),0);
 await page.reload();await page.waitForFunction(()=>typeof catalog!=='undefined'&&catalog&&document.querySelectorAll('#commonKeyList button').length===7);
 assert.equal(await page.evaluate(()=>tuningSession.completed.some(Boolean)),false);assert.equal(await page.locator('#tunerCompletionSound').isChecked(),false);
 assert.deepEqual(errors,[]);
 const wave=await page.request.get('http://127.0.0.1:8769/tuning-confirmation.wav');assert.equal(wave.ok(),true);fs.writeFileSync(path.join(output,'tuning-confirmation.wav'),await wave.body());
 fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({status:'passed',holdMsByStringNumber:{1:600,2:600,3:600,4:1500,5:1500,6:1500},toleranceCents:5,sixIndependentMarks:true,oneCuePerCompletion:true,ownSoundSuppressed:true,detuningRecheck:true,soundTogglePersists:true,pauseBreaksHold:true,roundReset:true,errors},null,2));
 console.log('PASS: strings 1/2/3 complete at 0.6 seconds; strings 4/5/6 retain 1.5 seconds; progress labels, six marks, cue deduplication, microphone suppression and recheck verified.');await browser.close();
})().catch(e=>{console.error(e);process.exit(1);});
