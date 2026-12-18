'use strict';
// Geometry is kept separate from OCR. All coordinates refer to the selected crop.
window.GTJianpuOmr=(()=>{
 const median=a=>{const b=[...a].sort((x,y)=>x-y);return b[Math.floor(b.length/2)]||0;};
 function prepare(canvas){
  const width=canvas.width,height=canvas.height;
  if(width<80||height<30||width*height>12000000)throw Error('识别范围须清晰可读，且不超过 1200 万像素。');
  const rgba=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,width,height).data;
  const mask=new Uint8Array(width*height),seen=new Uint8Array(mask.length),labels=new Uint32Array(mask.length),queue=new Int32Array(mask.length),components=[];
  for(let i=0;i<mask.length;i++)mask[i]=(rgba[i*4]*299+rgba[i*4+1]*587+rgba[i*4+2]*114<190000)?1:0;
  for(let start=0;start<mask.length;start++){
   if(!mask[start]||seen[start])continue;let head=0,tail=1;queue[0]=start;seen[start]=1;let x0=start%width,x1=x0,y0=Math.floor(start/width),y1=y0;
   while(head<tail){const p=queue[head++],x=p%width,y=Math.floor(p/width);x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy||x+dx<0||x+dx>=width||y+dy<0||y+dy>=height)continue;const n=p+dy*width+dx;if(mask[n]&&!seen[n]){seen[n]=1;queue[tail++]=n;}}}
   if(tail>=3){components.push({x0,x1,y0,y1,w:x1-x0+1,h:y1-y0+1,area:tail});for(let i=0;i<tail;i++)labels[queue[i]]=components.length;}
  }
  const glyphs=components.filter(c=>c.h>=10&&c.h<=240&&c.w/c.h>=.12&&c.w/c.h<=1.4&&c.area>=12);
  let glyphHeight=median(glyphs.map(c=>c.h));if(!glyphHeight)throw Error('没有找到可读的数字，请裁掉标题、歌词和空白，或换更清晰的图片。');
  // Repeated tall, thin barlines identify music baselines independently of OCR text.
  // Chinese lyrics can have the same character height as the notes, so height alone is insufficient.
  const barGroups=[];
  for(const c of components.filter(c=>c.h>=Math.max(12,glyphHeight*1.12)&&c.w<=Math.max(3,c.h*.12)&&c.h/c.w>=7).sort((a,b)=>(a.y0+a.y1)-(b.y0+b.y1))){
   const cy=(c.y0+c.y1)/2;let group=barGroups.find(g=>Math.abs(g.cy-cy)<Math.max(5,median(g.bars.map(b=>b.h))*.4));
   if(!group){group={cy,bars:[]};barGroups.push(group);}group.bars.push(c);group.cy=median(group.bars.map(b=>(b.y0+b.y1)/2));
  }
  const systems=barGroups.filter(g=>g.bars.length>=2&&Math.max(...g.bars.map(c=>c.x1))-Math.min(...g.bars.map(c=>c.x0))>width*.25)
   .map(g=>({top:median(g.bars.map(c=>c.y0)),bottom:median(g.bars.map(c=>c.y1)),bars:g.bars})).sort((a,b)=>a.top-b.top);
  const inSystem=c=>!systems.length||systems.some(s=>c.y0>=s.top-glyphHeight*.2&&c.y1<=s.bottom+glyphHeight*.15);
  const musicGlyphs=glyphs.filter(inSystem),bodyGlyphs=musicGlyphs.filter(c=>c.h>=glyphHeight*.65);if(bodyGlyphs.length)glyphHeight=median(bodyGlyphs.map(c=>c.h));
  const thinCurve=c=>{
   if(c.w>glyphHeight*.45||c.h<glyphHeight*.75)return false;const centers=[],counts=[];
   for(let y=c.y0;y<=c.y1;y++){let total=0,n=0;for(let x=c.x0;x<=c.x1;x++)if(mask[y*width+x]){total+=x;n++;}centers.push(n?total/n:null);counts.push(n);}
   if(Math.max(...counts)>=glyphHeight*.24)return false;
   const mean=(from,to)=>{const values=centers.slice(Math.floor(c.h*from),Math.ceil(c.h*to)).filter(v=>v!==null);return values.length?values.reduce((a,b)=>a+b,0)/values.length:NaN;};
   const top=mean(.1,.25),middle=mean(.4,.6),bottom=mean(.75,.9);return(middle-top)*(middle-bottom)>0&&Math.abs(middle-(top+bottom)/2)>Math.max(1.5,glyphHeight*.05);
  };
  const selected=musicGlyphs.filter(c=>c.h>=glyphHeight*.6&&c.h<=glyphHeight*1.2&&!(c.h>glyphHeight*1.12&&c.w<glyphHeight*.45)&&!thinCurve(c));
  const textGroups=[];
  if(systems.length)for(const c of glyphs.filter(c=>!inSystem(c)&&c.h>=glyphHeight*.55).sort((a,b)=>(a.y0+a.y1)-(b.y0+b.y1))){const cy=(c.y0+c.y1)/2;let group=textGroups.find(g=>Math.abs(g.cy-cy)<glyphHeight*.35);if(!group){group={cy,glyphs:[]};textGroups.push(group);}group.glyphs.push(c);group.cy=median(group.glyphs.map(g=>(g.y0+g.y1)/2));}
  const textBands=textGroups.filter(g=>g.glyphs.length>=3&&Math.max(...g.glyphs.map(c=>c.x1))-Math.min(...g.glyphs.map(c=>c.x0))>width*.25).map(g=>({top:median(g.glyphs.map(c=>c.y0))-glyphHeight*.1,bottom:median(g.glyphs.map(c=>c.y1))+glyphHeight*.1}));
  const histogram=new Uint32Array(256);for(let i=0;i<mask.length;i++)histogram[Math.round((rgba[i*4]*299+rgba[i*4+1]*587+rgba[i*4+2]*114)/1000)]++;
  let background=255,total=0;for(let v=0;v<256;v++){total+=histogram[v];if(total>=mask.length*.9){background=v;break;}}
  const markThreshold=Math.min(242,Math.max(190,background-16)),marks=new Uint8Array(mask.length);
  for(let i=0;i<marks.length;i++)marks[i]=(rgba[i*4]*299+rgba[i*4+1]*587+rgba[i*4+2]*114<markThreshold*1000)?1:0;
  const beams=[],beamMask=marks.slice(),markPadding=Math.max(1,Math.round(glyphHeight*.08));
  for(const c of selected)for(let y=Math.max(0,c.y0-markPadding);y<=Math.min(height-1,c.y1+markPadding);y++)beamMask.fill(0,y*width+Math.max(0,c.x0-markPadding),y*width+Math.min(width,c.x1+markPadding+1));
  for(const system of systems){
   const barHeight=median(system.bars.map(c=>c.h)),top=Math.round(system.top),bottom=Math.round(system.bottom),columns=[];
   for(let x=0;x<width;x++){
    if(selected.some(c=>x>=c.x0&&x<=c.x1&&c.y0>=system.top-glyphHeight*.2&&c.y1<=system.bottom+glyphHeight*.2))continue;
    let count=0,longest=0,length=0,gap=0;for(let y=top;y<=bottom;y++){if(marks[y*width+x]){count++;length++;gap=0;}else if(++gap<=Math.max(1,Math.round(glyphHeight*.08)))length++;else length=0;longest=Math.max(longest,length-gap);}
    if(count>=barHeight*.78&&longest>=barHeight*.78)columns.push(x);
   }
   for(let i=0;i<columns.length;i++){const first=columns[i];let last=first;while(i+1<columns.length&&columns[i+1]-last<=2)last=columns[++i];const x=(first+last)/2;if(!system.bars.some(b=>Math.abs((b.x0+b.x1)/2-x)<glyphHeight*.2))system.bars.push({x0:first,x1:last,y0:top,y1:bottom,w:last-first+1,h:bottom-top+1,area:(last-first+1)*(bottom-top+1),repaired:true});}
   system.bars.sort((a,b)=>a.x0-b.x0);
   for(let y=Math.max(0,Math.floor(system.top-glyphHeight*.1));y<=Math.min(height-1,Math.ceil(system.bottom+glyphHeight*.5));y++){
    if(textBands.some(b=>y>=b.top-glyphHeight*.15&&y<=b.bottom+glyphHeight*.15))continue;let start=-1,last=-1,gap=0;
    const finish=()=>{if(start>=0&&last-start+1>=glyphHeight*.4)beams.push({x0:start,x1:last,y0:y,y1:y,w:last-start+1,h:1});};
    for(let x=0;x<width;x++){if(beamMask[y*width+x]){if(start<0)start=x;last=x;gap=0;}else if(start>=0&&++gap>Math.max(1,Math.round(glyphHeight*.08))){finish();start=last=-1;gap=0;}}finish();
   }
  }
  const clean=document.createElement('canvas');clean.width=width;clean.height=height;const ctx=clean.getContext('2d'),pixels=ctx.createImageData(width,height);pixels.data.fill(255);
  for(const c of selected)for(let y=c.y0;y<=c.y1;y++)for(let x=c.x0;x<=c.x1;x++)if(mask[y*width+x]){const i=(y*width+x)*4;pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=0;}
  ctx.putImageData(pixels,0,0);
  // An octave dot often touches a thin slur. Opening the ink separates its thick
  // circular core from that curve without treating the whole joined shape as text.
  const radius=Math.max(1,Math.round(glyphHeight*.04)),thick=new Uint8Array(mask.length),dots=[];seen.fill(0);
  for(let y=radius;y<height-radius;y++)for(let x=radius;x<width-radius;x++){const p=y*width+x;if(mask[p]&&mask[p-radius]&&mask[p+radius]&&mask[p-radius*width]&&mask[p+radius*width]&&mask[p-radius*width-radius]&&mask[p-radius*width+radius]&&mask[p+radius*width-radius]&&mask[p+radius*width+radius])thick[p]=1;}
  for(let start=0;start<thick.length;start++){
   if(!thick[start]||seen[start])continue;let head=0,tail=1;queue[0]=start;seen[start]=1;let x0=start%width,x1=x0,y0=Math.floor(start/width),y1=y0;
   while(head<tail){const p=queue[head++],x=p%width,y=Math.floor(p/width);x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy||x+dx<0||x+dx>=width||y+dy<0||y+dy>=height)continue;const n=p+dy*width+dx;if(thick[n]&&!seen[n]){seen[n]=1;queue[tail++]=n;}}}
   const parent=components[labels[start]-1];
   if(!parent||!(parent.w<=glyphHeight*.45&&parent.h<=glyphHeight*.45||parent.w>=glyphHeight*.8&&parent.w/parent.h>1.2&&parent.h<=glyphHeight*1.05&&!selected.includes(parent)))continue;
   x0=Math.max(0,x0-radius);x1=Math.min(width-1,x1+radius);y0=Math.max(0,y0-radius);y1=Math.min(height-1,y1+radius);const w=x1-x0+1,h=y1-y0+1;
   if(w>glyphHeight*.45||h>glyphHeight*.45)continue;let area=0;for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)area+=mask[y*width+x];dots.push({x0,x1,y0,y1,w,h,area});
  }
  const dotSeeds=components.filter(c=>c.w>=glyphHeight*.18&&c.w<=glyphHeight*.45&&c.h>=glyphHeight*.18&&c.h<=glyphHeight*.45&&c.w/c.h>=.7&&c.w/c.h<=1.5&&c.area>=glyphHeight**2*.04&&c.area/(c.w*c.h)>.6);
  const dotModel=dotSeeds.length>=8?{w:median(dotSeeds.map(c=>c.w)),h:median(dotSeeds.map(c=>c.h)),area:median(dotSeeds.map(c=>c.area))}:null;
  const filteredDots=dots.filter(c=>(!dotModel||c.w>=dotModel.w*.65&&c.h>=dotModel.h*.65&&c.area>=dotModel.area*.5)&&!textBands.some(b=>(c.y0+c.y1)/2>=b.top&&(c.y0+c.y1)/2<=b.bottom));
  let header=null;
  if(systems.length&&systems[0].top>glyphHeight*2){header=document.createElement('canvas');header.width=width;header.height=Math.max(1,Math.floor(systems[0].top-glyphHeight*.6));header.getContext('2d').drawImage(canvas,0,0,width,header.height,0,0,width,header.height);}
  return{clean,source:canvas,width,height,components,glyphs:selected,glyphHeight,systems,textBands,beams,dots:filteredDots,header,ignoredGlyphs:glyphs.length-selected.length};
 }
 async function refine(worker,data,prepared,cancelled=()=>false){
  const H=prepared.glyphHeight;
  const raw=(data.blocks||[]).flatMap(b=>(b.paragraphs||[]).flatMap(p=>(p.lines||[]).flatMap(l=>(l.words||[]).flatMap(w=>w.symbols||[]))))
   .filter(s=>s.text.trim()&&s.bbox.y1-s.bbox.y0>=H*.4&&s.bbox.x1-s.bbox.x0<=H*1.05).map(s=>({...s.bbox,text:s.text.trim(),confidence:s.confidence}));
  const intersects=(c,s)=>Math.min(c.x1+1,s.x1)-Math.max(c.x0,s.x0)>Math.min(c.w,s.x1-s.x0)*.3&&Math.min(c.y1+1,s.y1)-Math.max(c.y0,s.y0)>H*.4;
  const symbols=[],used=new Set();
  for(const c of prepared.glyphs){
   const matches=raw.filter(s=>intersects(c,s));
   if(matches.length>1&&c.w>H*.9&&matches.every((s,i)=>!matches.some((other,j)=>i!==j&&Math.min(s.x1,other.x1)-Math.max(s.x0,other.x0)>H*.1))){for(const s of matches)if(!used.has(s)){symbols.push({...s});used.add(s);}continue;}
   matches.sort((a,b)=>b.confidence-a.confidence);
   const s=matches[0],shared=s&&prepared.glyphs.filter(g=>intersects(g,s)).length>1;
   symbols.push({x0:c.x0,x1:c.x1+1,y0:c.y0,y1:c.y1+1,text:s&&!shared?s.text:'?',confidence:s&&!shared?s.confidence:0});if(s)used.add(s);
  }
  await worker.setParameters({tessedit_pageseg_mode:'10',tessedit_char_whitelist:'0123456789#b'});let checked=0,changed=0;
  for(const s of symbols){
   if(cancelled())throw Error('图片简谱识别已取消。');s.originalText=s.text;s.originalConfidence=s.confidence;
   const w=s.x1-s.x0,h=s.y1-s.y0;if(w<1||h<1||w>H*1.5)continue;
   const crop=document.createElement('canvas');crop.width=crop.height=100;const ctx=crop.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,100,100);const scale=64/h;
   ctx.imageSmoothingQuality='high';ctx.drawImage(prepared.source||prepared.clean,s.x0,s.y0,w,h,50-w*scale/2,18,w*scale,64);const isolated=await worker.recognize(crop,{}, {blocks:true,text:true});checked++;
   let text=isolated.data.text.trim(),confidence=isolated.data.confidence;
   if((!/^[0-7]$/.test(text)||confidence<75)&&!(s.originalConfidence>=80&&/^[89]$/.test(s.originalText))){ctx.fillStyle='#fff';ctx.fillRect(0,0,100,100);ctx.drawImage(prepared.clean,s.x0,s.y0,w,h,50-w*scale/2,18,w*scale,64);const binary=await worker.recognize(crop,{}, {text:true});if(/^[0-7]$/.test(binary.data.text.trim())&&binary.data.confidence>confidence){text=binary.data.text.trim();confidence=binary.data.confidence;}}
   s.isolated={text,confidence};
   if(/^[0-7]$/.test(text)&&confidence>=75&&(confidence>s.confidence+5||!/^[0-7]$/.test(s.text))){if(text!==s.text)changed++;s.text=text;s.confidence=confidence;s.refined=true;}
   if(/^[#b]$/.test(s.text)&&text===s.text&&confidence>=75&&symbols.some(n=>/^[0-7]$/.test(n.text)&&n.x0>s.x1&&n.x0-s.x1<H*.65&&Math.abs(n.y1-s.y1)<H*.35))s.accidental=true;
   if(/^[0-7]$/.test(s.text)&&/^[0-7]$/.test(text)&&s.text!==text)s.disagreement=true;
  }
  const descriptor=s=>{const c=document.createElement('canvas');c.width=24;c.height=32;const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,24,32);ctx.drawImage(prepared.clean,s.x0,s.y0,s.x1-s.x0,s.y1-s.y0,0,0,24,32);const rgba=ctx.getImageData(0,0,24,32).data;return Float32Array.from({length:768},(_,i)=>rgba[i*4]/255);};
  const vectors=symbols.map(descriptor),references=symbols.map((s,i)=>({s,i})).filter(({s})=>/^[0-7]$/.test(s.text)&&s.confidence>=90);let consensus=0;
  for(let i=0;i<symbols.length;i++){
   const s=symbols[i];if(s.accidental&&s.originalConfidence>=80||/^[0-7]$/.test(s.text)&&s.confidence>=80&&!s.disagreement||/^[89]$/.test(s.isolated?.text)||/^[89]$/.test(s.originalText)&&s.originalConfidence>=80&&!s.refined)continue;
   const distances=new Map();for(const ref of references){if(ref.i===i)continue;let distance=0;for(let p=0;p<768;p++)distance+=Math.abs(vectors[i][p]-vectors[ref.i][p]);distance/=768;distance+=Math.abs((s.x1-s.x0)/(s.y1-s.y0)-(ref.s.x1-ref.s.x0)/(ref.s.y1-ref.s.y0))*.08;const list=distances.get(ref.s.text)||[];list.push(distance);distances.set(ref.s.text,list);}
   const ranked=[...distances].filter(([,list])=>list.length>=2).map(([text,list])=>{list.sort((a,b)=>a-b);return{text,distance:(list[0]+list[1])/2};}).sort((a,b)=>a.distance-b.distance);
   if(ranked.length>1&&ranked[0].distance<.13&&ranked[1].distance-ranked[0].distance>.035){if(s.text!==ranked[0].text)changed++;s.text=ranked[0].text;s.accidental=false;s.confidence=Math.max(s.confidence,70);s.refined=true;s.pageConsensus=true;consensus++;}
  }
  data.musicSymbols=symbols;data.refinement={checked,changed,consensus};return data;
 }
 async function readHeader(worker,prepared,cancelled=()=>false){
  if(!prepared.header)return null;if(cancelled())throw Error('图片简谱识别已取消。');
  await worker.setParameters({tessedit_pageseg_mode:'11',tessedit_char_whitelist:'0123456789ABCDEFGabcdefg#b=/'});
  const {data}=await worker.recognize(prepared.header,{}, {blocks:true,text:true});if(cancelled())throw Error('图片简谱识别已取消。');
  const hints={key:null,meter:null},H=prepared.glyphHeight;
  const symbols=(data.blocks||[]).flatMap(b=>(b.paragraphs||[]).flatMap(p=>(p.lines||[]).flatMap(l=>(l.words||[]).flatMap(w=>w.symbols||[]))));
  const cropBox=(x,y,w,h)=>{const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*2));c.height=Math.max(1,Math.round(h*2));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(prepared.header,x,y,w,h,0,0,c.width,c.height);return c;};
  // Re-read only the key formula. Joining all header words could wrongly borrow
  // a 'b' from a neighbouring title or author and invent a flat key.
  for(const one of symbols.filter(s=>s.text==='1')){
   const equals=symbols.find(s=>s.text==='='&&s.bbox.x0>one.bbox.x1&&s.bbox.x0-one.bbox.x1<H*2&&Math.abs(s.bbox.y0-one.bbox.y0)<H);
   if(!equals)continue;
   const roots=symbols.filter(s=>/^[A-G]$/i.test(s.text)&&s.bbox.x0>equals.bbox.x1&&s.bbox.x0-equals.bbox.x1<H*3&&Math.abs(s.bbox.y0-one.bbox.y0)<H).sort((a,b)=>a.bbox.x0-b.bbox.x0);
   const root=roots.at(-1);if(!root)continue;
   const left=Math.max(0,one.bbox.x0-H*.2),top=Math.max(0,Math.min(one.bbox.y0,root.bbox.y0)-H),right=Math.min(prepared.width,root.bbox.x1+H*.2),bottom=Math.min(prepared.header.height,Math.max(one.bbox.y1,root.bbox.y1)+H*.2);
   await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'1ABCDEFGabcdefg#b='});const result=await worker.recognize(cropBox(left,top,right-left,bottom-top),{}, {text:true});
   const match=result.data.text.replace(/\s+/g,'').match(/^1=([b#]?)([A-G])([b#]?)$/i);
   // OCR may merge a raised flat into the equals sign's box. Use the actual ink
   // between the equals sign's left edge and the letter, not its OCR right edge.
   const prefixes=prepared.components.filter(c=>c.x0>=equals.bbox.x0&&c.x1<root.bbox.x0&&c.y0<root.bbox.y1&&c.y1>root.bbox.y0-H&&c.h>H*.35);
   if(match&&result.data.confidence>=85){const accidental=(match[1]||match[3]||'').toLowerCase();if(accidental||!prefixes.length)hints.key=match[2].toUpperCase()+accidental;}
   if(!hints.key){
    const readOne=async box=>{const c=document.createElement('canvas');c.width=c.height=100;const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,100,100);const w=box.x1-box.x0+1,h=box.y1-box.y0+1,scale=64/h;ctx.drawImage(prepared.header,box.x0,box.y0,w,h,50-w*scale/2,18,w*scale,64);return(await worker.recognize(c,{}, {text:true})).data;};
    await worker.setParameters({tessedit_pageseg_mode:'10',tessedit_char_whitelist:'ABCDEFG'});
    const letter=await readOne(root.bbox);await worker.setParameters({tessedit_char_whitelist:'b#'});
    const prefix=prefixes.length===1?await readOne(prefixes[0]):null,rootText=letter.text.trim(),accidental=prefix?.text.trim();
    if(/^[A-G]$/i.test(rootText)&&letter.confidence>=75&&(!prefixes.length||prefix&&prefix.confidence>=75&&/^[b#]$/i.test(accidental)))hints.key=rootText.toUpperCase()+(accidental||'').toLowerCase();
    else hints.keyNeedsReview=true;
   }
   break;
  }
  const headerComponents=prepared.components.filter(c=>c.y1<prepared.header.height);
  const rules=headerComponents.filter(c=>c.h<=H*.25&&c.w>=H*.5&&c.w<=H*1.6&&c.w/c.h>4);
  for(const rule of rules){
   if(cancelled())throw Error('图片简谱识别已取消。');const x=(rule.x0+rule.x1)/2;
   const digits=headerComponents.filter(c=>c.h>=H*.35&&c.h<=H*1.2&&c.w/c.h>=.2&&c.w/c.h<=1.1&&Math.abs((c.x0+c.x1)/2-x)<H*.35);
   const top=digits.filter(c=>c.y1<rule.y0&&rule.y0-c.y1<H*.8).sort((a,b)=>b.y1-a.y1)[0],bottom=digits.filter(c=>c.y0>rule.y1&&c.y0-rule.y1<H*.8).sort((a,b)=>a.y0-b.y0)[0];
   if(!top||!bottom)continue;await worker.setParameters({tessedit_pageseg_mode:'10',tessedit_char_whitelist:'0123456789'});
   const read=async c=>{const image=document.createElement('canvas');image.width=image.height=100;const ctx=image.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,100,100);const scale=64/c.h;ctx.drawImage(prepared.header,c.x0,c.y0,c.w,c.h,50-c.w*scale/2,18,c.w*scale,64);return(await worker.recognize(image,{}, {text:true})).data;};
   const numerator=await read(top),denominator=await read(bottom),meter=numerator.text.trim()+'/'+denominator.text.trim();if(numerator.confidence>=70&&denominator.confidence>=70&&['2/4','3/4','4/4','6/8'].includes(meter)){hints.meter=meter;break;}
  }
  return hints.key||hints.meter||hints.keyNeedsReview?hints:null;
 }
 function interpret(data,prepared){
  const H=prepared.glyphHeight,components=prepared.components;
  const symbols=data.musicSymbols||(data.blocks||[]).flatMap(b=>(b.paragraphs||[]).flatMap(p=>(p.lines||[]).flatMap(l=>(l.words||[]).flatMap(w=>w.symbols||[]))))
   .filter(s=>s.text.trim()&&s.bbox.y1-s.bbox.y0>=H*.4).map(s=>({...s.bbox,text:s.text.trim(),confidence:s.confidence}));
  // A substantial glyph omitted by OCR remains an explicit unknown, never a guessed note.
  for(const c of prepared.glyphs)if(c.area>H*H*.08&&!symbols.some(s=>Math.min(c.x1,s.x1)-Math.max(c.x0,s.x0)>0&&Math.min(c.y1,s.y1)-Math.max(c.y0,s.y0)>H*.25))symbols.push({...c,text:'?',confidence:0});
  const rows=[];for(const s of symbols.sort((a,b)=>(a.y0+a.y1)-(b.y0+b.y1))){const cy=(s.y0+s.y1)/2;let row=rows.find(r=>Math.abs(r.cy-cy)<H*.55);if(!row){row={cy,symbols:[]};rows.push(row);}row.symbols.push(s);row.cy=median(row.symbols.map(v=>(v.y0+v.y1)/2));}
  let unknown=0,notes=0,barCount=0,lowConfidence=0;const boxes=[],lines=[];
  for(const row of rows){
   row.symbols.sort((a,b)=>a.x0-b.x0);if(!row.symbols.length)continue;
   const y0=median(row.symbols.map(s=>s.y0)),y1=median(row.symbols.map(s=>s.y1)),items=[],digitSymbols=row.symbols.filter(s=>/^[0-9?]$/.test(s.text));
   if(!digitSymbols.length)continue;
   const system=prepared.systems?.find(s=>row.cy>=s.top-H*.2&&row.cy<=s.bottom+H*.2);
   const localY=(x,key)=>{const bars=[...system.bars].sort((a,b)=>a.x0-b.x0);let left=bars[0],right=bars.at(-1);for(let i=1;i<bars.length;i++)if(x<bars[i].x0){left=bars[i-1];right=bars[i];break;}if(x<=bars[0].x0)return bars[0][key];if(x>=bars.at(-1).x0)return bars.at(-1)[key];return left[key]+(right[key]-left[key])*(x-left.x0)/Math.max(1,right.x0-left.x0);};
   const rowMarks=components.filter(c=>!system||c.y0>=localY((c.x0+c.x1)/2,'y0')-H*1.5&&c.y1<=localY((c.x0+c.x1)/2,'y1')+H*.2);
   const dots=(prepared.dots||rowMarks).filter(c=>c.w<=H*.45&&c.h<=H*.45&&c.area>=Math.max(3,H*H*.012)&&c.w/c.h>=.5&&c.w/c.h<=2&&c.area/(c.w*c.h)>=.5&&(!system||c.y0>=localY((c.x0+c.x1)/2,'y0')-H*1.5&&c.y1<=localY((c.x0+c.x1)/2,'y1')+H*.2));
   const horizontal=rowMarks.filter(c=>c.w>=H*.4&&c.h<=H*.22);
   let accidental='';
   for(const s of row.symbols){
    if(s.text==='#'||s.text==='b'){if(accidental){items.push({x:s.x0,text:'?'});unknown++;}accidental=s.text;continue;}
    let degree=/^[0-7]$/.test(s.text)?s.text:'?';let octave='',dotted='',denominator=4;
    const center=(s.x0+s.x1)/2;
    const nearDots=dots.filter(c=>Math.abs((c.x0+c.x1)/2-center)<Math.max((s.x1-s.x0)*.7,H*.28)&&
     !digitSymbols.some(other=>other!==s&&Math.abs((c.x0+c.x1)/2-(other.x0+other.x1)/2)<Math.abs((c.x0+c.x1)/2-center)));
    const dotLevels=list=>{const levels=[];for(const c of list.sort((a,b)=>a.y0-b.y0)){const y=(c.y0+c.y1)/2;if(!levels.some(v=>Math.abs(v-y)<H*.35))levels.push(y);}return levels.length;};
    const above=dotLevels(nearDots.filter(c=>c.y1<s.y0-H*.04&&s.y0-c.y1<H*1.6));
    const below=dotLevels(nearDots.filter(c=>c.y0>s.y1+H*.04&&c.y0-s.y1<H*.7));
    if(above&&below||above>2||below>2||degree==='0'&&(above||below))degree='?';else octave="'".repeat(above)+','.repeat(below);
    const beams=horizontal.filter(c=>c.x0<=center&&c.x1>=center&&c.y0>s.y1+H*.04&&c.y0-s.y1<H*.95);
    const beamYs=[];for(const c of beams.sort((a,b)=>a.y0-b.y0))if(!beamYs.some(y=>Math.abs(y-c.y0)<H*.1))beamYs.push(c.y0);
    if(!beamYs.length&&prepared.beams){const soft=prepared.beams.filter(c=>c.x0<=center&&c.x1>=center&&c.y0>s.y1+H*.04&&c.y0-s.y1<H*.95);let previous=-Infinity;for(const c of soft.sort((a,b)=>a.y0-b.y0)){if(c.y0-previous>H*.1)beamYs.push(c.y0);previous=c.y0;}}
    if(beamYs.length<=3)denominator=4*2**beamYs.length;else degree='?';
    const rightDots=dots.filter(c=>c.x0>s.x1+H*.05&&c.x0-s.x1<H*.55&&Math.abs((c.y0+c.y1)/2-(s.y0+s.y1)/2)<H*.25);
    if(rightDots.length===1)dotted='.';else if(rightDots.length>1)degree='?';
    const uncertain=s.confidence<80||s.pageConsensus===true||s.disagreement===true;
    const text=degree==='?'?'?':accidental+degree+octave+'/'+denominator+dotted;accidental='';items.push({x:s.x0,text});boxes.push({...s,unknown:degree==='?'||uncertain});if(degree==='?')unknown++;else{notes++;if(uncertain)lowConfidence++;}
   }
   if(accidental){items.push({x:row.symbols.at(-1).x1+1,text:'?'});unknown++;}
   const bars=system?system.bars:components.filter(c=>c.h>=H*.85&&c.h<=H*3&&c.w<=H*.2&&c.y0<y0+H*.3&&c.y1>y1-H*.3&&!row.symbols.some(s=>c.x1>=s.x0&&c.x0<=s.x1));
   let previous=-Infinity;for(const c of bars.sort((a,b)=>a.x0-b.x0)){if(c.x0-previous<H*.4)continue;items.push({x:c.x0,text:'|'});previous=c.x0;barCount++;}
   for(const c of horizontal.filter(c=>c.y0>y0+H*.2&&c.y1<y1-H*.1)){
    if(c.w>H*1.6){items.push({x:c.x0,text:'?'});unknown++;}else items.push({x:c.x0,text:'-'});
   }
   const line=items.sort((a,b)=>a.x-b.x).map(i=>i.text).join(' ');if(line)lines.push(line);
  }
  if(notes<2&&barCount<2)throw Error('没有识别到足够的简谱数字。请裁出单行清晰数字简谱；手写、五线谱与六线谱请勿使用此入口。');
  return{body:lines.join('\n'),notes,unknown,lowConfidence,bars:barCount,boxes,automaticRows:!!prepared.systems?.length,detectedRows:prepared.systems?.length||rows.length,ignoredGlyphs:prepared.ignoredGlyphs||0,warnings:[
   '离线识别初稿，必须对照原图核对数字、升降号、八度点、节奏线、延音线及小节线。',
   '未检测到节奏线的数字暂按四分音符；遗漏的节奏线会导致时值错误。标题、调号、拍号和速度使用你填写的设置。',
   (prepared.systems?.length?'已按谱行分离标题和歌词，仍须检查漏识。':'未找到可靠小节线，请逐行裁剪，标题／歌词可能仍会混入。')+'手写、三连音、演奏连线和反复结构暂不自动完整还原。? 表示未知内容，不能直接编配；没有保证已发现全部错误。'
  ]};
 }
 function validateMeasures(text){
  if(window.GTJianpuRhythm)return GTJianpuRhythm.validateMeasures(text);
  const meter=text.match(/^time=(\d+)\/(\d+)\s*$/m);if(!meter)return null;
  const target=1920*Number(meter[1])/Number(meter[2]),body=text.split('\n').filter(line=>!/^\s*(title|1|time|tempo)=/.test(line)).join(' '),measures=[];
  for(const segment of body.split('|')){const tokens=segment.trim().split(/\s+/).filter(Boolean);if(!tokens.length)continue;let ticks=0,unknown=false;
   for(const token of tokens){if(token==='-'){ticks+=480;continue;}const match=token.match(/^[#b]?[0-7][',]*\/(1|2|4|8|16|32)(\.)?$/);if(!match){unknown=true;continue;}ticks+=1920/Number(match[1])*(match[2]?1.5:1);}
   measures.push({number:measures.length+1,beats:ticks/480,expected:target/480,unknown,valid:!unknown&&ticks===target});
  }
  return{measures:measures.length,issues:measures.filter(m=>!m.valid)};
 }
 return{prepare,refine,readHeader,interpret,validateMeasures};
})();
