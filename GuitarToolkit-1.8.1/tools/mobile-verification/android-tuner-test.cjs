const test = require('node:test');
const assert = require('node:assert/strict');
const {Session} = require('../../GuitarToolkit.Android/Assets/web/tuning-session.js');
const mobile = (quick=true) => new Session({mobile:true, quick});
const sample = (s,t,cents=0,index=0) => s.update({valid:cents!=null,index,cents},t);
function feed(s,first,last,index=0,cents=0){
 for(let t=first;t<=last;t+=50)sample(s,t,cents,index);
}
test('Android quick and normal confirmation require real in-tune audio on all six strings',()=>{
 for(const quick of [true,false])for(let i=0;i<6;i++){
  const s=mobile(quick),need=i<3?(quick?800:1500):(quick?500:600);
  feed(s,0,need-50,i,5);
  assert.equal(sample(s,need-1,5,i).newlyCompleted,null);
  assert.equal(sample(s,need,-5,i).newlyCompleted,i);
  assert.equal(sample(s,need+50,0,i).newlyCompleted,null);
 }
});
test('one weak block, borderline reading or harmonic freezes progress without transferring credit',()=>{
 for(const [c,index] of [[null,0],[5.3,0],[0,5]]){
  const s=mobile();feed(s,0,400);
  sample(s,450,c,index);assert.equal(s.progress,.5);
  sample(s,500);assert.equal(s.progress,.5);
  feed(s,550,850);assert.equal(s.completed[0],false);
  assert.equal(sample(s,900).newlyCompleted,0);
  assert.equal(s.completed[5],false);
 }
});
test('silence, actual detuning, switch and time discontinuities require a fresh hold',()=>{
 for(const breakHold of [s=>feed(s,450,700,0,null),s=>sample(s,450,14),
  s=>feed(s,450,500,3),s=>sample(s,800),s=>sample(s,50),s=>s.interrupt()]){
  const s=mobile();feed(s,0,400);breakHold(s);assert.equal(s.progress,0);
  assert.equal(s.completed.some(Boolean),false);
 }
});
test('intermittent or persistently out-of-range audio cannot eventually trickle over the threshold',()=>{
 for(const deviation of [null,5.2,10]){
  const s=mobile();
  for(let t=0;t<6000;t+=50)sample(s,t,t%200<100?0:deviation);
  assert.equal(s.completed[0],false);
 }
});
test('stable recheck revokes a stale mark and only a new stable hold restores it',()=>{
 const s=mobile();feed(s,0,800);s.interrupt();assert.equal(s.completed[0],true);
 feed(s,1000,1750,0,14);assert.equal(s.completed[0],true);
 assert.equal(sample(s,1800,14).revoked,0);
 feed(s,1850,2600);assert.equal(s.completed[0],false);
 assert.equal(sample(s,2650).newlyCompleted,0);
});
