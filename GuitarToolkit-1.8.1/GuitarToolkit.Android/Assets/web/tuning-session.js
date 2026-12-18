/* One tuning round; completion is deliberately not persisted across app launches. */
(function(global){
 'use strict';
 const policy=Object.freeze({tolerance:5,holdMs:1500,maxGapMs:350,recheckCents:12,recheckMs:800,
  mobileGapMs:235,edgeCents:8,quickBassMs:800,quickTrebleMs:500});
 // Guitar tuning arrays run from string 6 (index 0) to string 1 (index 5).
 function holdMsForString(index,quick=false){
  const treble=index>=3&&index<=5;
  return quick?(treble?policy.quickTrebleMs:policy.quickBassMs):(treble?600:policy.holdMs);
 }
 const unchanged=Object.freeze({newlyCompleted:null,revoked:null});
 const held=Object.freeze({...unchanged,held:true});
 class Session{
  constructor({mobile=false,quick=false}={}){this.mobile=mobile;this.quick=mobile&&quick;this.reset();}
  reset(){this.completed=Array(6).fill(false);this.interrupt();}
  interrupt(){
   this.index=-1;this.outsideSince=null;this.lastAt=null;this.candidate=-1;
   this.clearHold();
  }
  clearHold(){this.progress=0;this.acceptedMs=0;this.firstGood=null;this.lastGood=null;this.streak=0;}
  duration(index){return holdMsForString(index,this.quick);}
  update(reading,now){
   const index=reading.index;
   if(!Number.isFinite(now)||!Number.isInteger(index)||index<0||index>5){
    this.interrupt();return unchanged;
   }
   const gap=this.mobile?policy.mobileGapMs:policy.maxGapMs;
   if(this.lastAt!==null&&(now<this.lastAt||now-this.lastAt>gap))this.interrupt();
   const valid=reading.valid&&Number.isFinite(reading.cents);
   // A single harmonic must not steal the active string. Never transfer time across strings.
   if(this.mobile&&valid&&this.index>=0&&index!==this.index&&this.candidate!==index){
    this.candidate=index;this.outsideSince=null;this.streak=0;return held;
   }
   this.candidate=-1;
   if(!valid){
    this.outsideSince=null;this.streak=0;
    if(this.mobile&&this.lastAt!==null&&now-this.lastAt<=gap&&
       (this.lastGood===null||now-this.lastGood<=gap))return held;
    this.interrupt();return unchanged;
   }
   if(index!==this.index)this.interrupt();
   this.index=index;this.lastAt=now;
   const deviation=Math.abs(reading.cents);
   if(this.completed[index]){
    this.progress=1;
    if(deviation>policy.recheckCents){
     if(this.outsideSince===null)this.outsideSince=now;
     if(now-this.outsideSince>=policy.recheckMs){
      this.completed[index]=false;this.interrupt();
      return {newlyCompleted:null,revoked:index};
     }
    }else this.outsideSince=null;
    return unchanged;
   }
   const required=this.duration(index);
   if(this.lastGood!==null&&(now-this.lastGood>gap||
      (this.mobile&&now-this.firstGood>2*required)))this.clearHold();
   if(deviation>policy.tolerance+1e-6){
    if(!this.mobile||deviation>policy.edgeCents)this.clearHold();
    else this.streak=0;
    return unchanged;
   }
   // Only intervals bounded by consecutive in-tune samples count. Never count a dropout.
   if(this.firstGood===null)this.firstGood=now;
   if(this.streak>0)this.acceptedMs+=now-this.lastGood;
   this.lastGood=now;this.streak++;
   const ready=!this.mobile||this.streak>=3;
   this.progress=Math.min(ready?1:.99,this.acceptedMs/required);
   if(this.progress>=1){
    this.completed[index]=true;
    return {newlyCompleted:index,revoked:null};
   }
   return unchanged;
  }
 }
 const api={policy,holdMsForString,Session};global.GTTuningSession=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
