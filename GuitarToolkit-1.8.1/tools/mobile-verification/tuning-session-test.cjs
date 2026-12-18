const test=require('node:test'),assert=require('node:assert/strict');
const {Session,policy}=require('../../GuitarToolkit.Android/Assets/web/tuning-session.js');
const reading=(index=0,cents=0)=>({valid:true,index,cents});
function hold(s,index=0,start=0,cents=0){let event;for(let t=start;t<=start+1500;t+=100){const next=s.update(reading(index,cents),t);if(next.newlyCompleted!==null)event=next;}return event;}
for(const [string,index,holdMs] of [[6,0,1500],[5,1,1500],[4,2,1500],[3,3,600],[2,4,600],[1,5,600]]){
 test(`string ${string} completes at ${holdMs} ms and not one millisecond earlier`,()=>{
  const s=new Session();for(let t=0;t<holdMs;t+=100)assert.equal(s.update(reading(index,4.5),t).newlyCompleted,null);
  assert.equal(s.update(reading(index,-4.5),holdMs-1).newlyCompleted,null);assert.equal(s.completed[index],false);
  assert.equal(s.update(reading(index,0),holdMs).newlyCompleted,index);assert.equal(s.update(reading(index,0),holdMs+100).newlyCompleted,null);
 });
}
test('±5 cents held for 1.5 seconds completes exactly once',()=>{
 const s=new Session();for(let t=0;t<1500;t+=100)assert.equal(s.update(reading(0,t%200?5:-5),t).newlyCompleted,null);
 assert.equal(s.completed[0],false);assert.equal(s.update(reading(0,5),1500).newlyCompleted,0);
 assert.equal(s.update(reading(0,0),1600).newlyCompleted,null);
});
test('out-of-tolerance frame resets the continuous hold',()=>{const s=new Session();s.update(reading(),0);s.update(reading(),300);s.update(reading(0,5.1),400);assert.equal(s.progress,0);assert.equal(hold(s,0,500).newlyCompleted,0);});
test('silence cannot count toward a hold',()=>{const s=new Session();s.update(reading(),0);s.update({valid:false,index:0,cents:0},100);assert.equal(s.progress,0);s.update(reading(),1600);assert.equal(s.completed[0],false);});
test('missing or delayed frames cannot complete a string',()=>{const s=new Session();s.update(reading(),0);s.update(reading(),2000);assert.equal(s.progress,0);assert.equal(s.completed[0],false);});
test('switching strings never transfers accumulated time',()=>{const s=new Session();for(let t=0;t<=1000;t+=100)s.update(reading(),t);s.update(reading(1),1100);assert.equal(s.progress,0);assert.deepEqual(s.completed,Array(6).fill(false));});
test('pause clears the timer but keeps completion marks',()=>{const s=new Session();hold(s);s.interrupt();assert.equal(s.completed[0],true);assert.equal(s.progress,0);assert.equal(s.lastAt,null);});
test('small fluctuations do not revoke or replay completion',()=>{const s=new Session();hold(s);for(let t=1600;t<4000;t+=100)assert.deepEqual(s.update(reading(0,t%200?8:-6),t),{newlyCompleted:null,revoked:null});assert.equal(s.completed[0],true);});
test('brief large deviation does not revoke a completed string',()=>{const s=new Session();hold(s);for(let t=1600;t<2200;t+=100)s.update(reading(0,20),t);s.update(reading(),2200);assert.equal(s.completed[0],true);});
test('sustained detuning revokes completion and allows a fresh confirmation',()=>{const s=new Session();hold(s);for(let t=1600;t<2400;t+=100)s.update(reading(0,20),t);assert.equal(s.update(reading(0,20),2400).revoked,0);assert.equal(s.completed[0],false);assert.equal(hold(s,0,2500).newlyCompleted,0);});
test('all six strings are independent and reset begins a new round',()=>{const s=new Session();for(let i=0;i<6;i++)assert.equal(hold(s,i,i*2000).newlyCompleted,i);assert.ok(s.completed.every(Boolean));s.reset();assert.deepEqual(s.completed,Array(6).fill(false));});
test('invalid input cannot complete or corrupt a round',()=>{const s=new Session();hold(s);for(const r of [reading(6),reading(-1),reading(0,NaN)])s.update(r,3000);assert.equal(s.completed[0],true);assert.equal(s.progress,0);});
test('clock rollback restarts the timing window',()=>{const s=new Session();s.update(reading(),1000);s.update(reading(),1100);s.update(reading(),900);assert.equal(s.progress,0);assert.equal(s.completed[0],false);assert.equal(policy.holdMs,1500);});
