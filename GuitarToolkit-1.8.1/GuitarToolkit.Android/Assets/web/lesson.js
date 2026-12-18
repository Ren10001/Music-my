'use strict';
(() => {
 const page = document.createElement('section');
 page.id = 'lesson';
 page.className = 'page';
 page.innerHTML = `
  <div class="lesson-layout">
   <div class="card lesson-media">
    <div class="lesson-title"><h2>杜丘之歌</h2><span class="muted">Minbadly ·《追捕》指弹</span></div>
    <video controls playsinline preload="metadata" id="lessonVideo" aria-label="杜丘之歌同步教学"></video>
    <p id="lessonLoading" role="status"></p>
    <div class="lesson-transport">
     <button id="lessonPlay">播放</button>
     <select id="lessonSpeed" aria-label="播放速度"><option value=".5">0.5 ×</option><option value=".65">0.65 ×</option><option value=".75">0.75 ×</option><option value="1" selected>原速</option><option value="1.25">1.25 ×</option></select>
     <button id="lessonWide" class="secondary">放大视频</button>
    </div>
   </div>
   <div class="card lesson-practice">
    <div class="lesson-select">
     <label>段落<select id="lessonPart"></select></label>
     <label>练习小节<select id="lessonBar"></select></label>
    </div>
    <div class="lesson-transport"><button class="secondary" id="lessonPrev">上一节</button><button id="lessonAgain">重播本节</button><button class="secondary" id="lessonNext">下一节</button></div>
    <div class="lesson-range"><label>循环起始<input type="number" inputmode="numeric" id="lessonFirst" min="1" value="1"></label><label>结束小节<input type="number" inputmode="numeric" id="lessonLast" min="1" value="1"></label><button id="lessonLoop" aria-pressed="false">开始循环</button></div>
    <div class="lesson-harmony"><strong id="lessonChord"></strong><span id="lessonShape"></span></div>
    <p id="lessonTip"></p>
    <div class="scroll" id="lessonScroll" aria-label="本小节六线谱"><div id="lessonTab"></div></div>
    <p id="lessonNote"></p>
   </div>
  </div>
  <details class="card"><summary>读谱说明与数据导出</summary>
   <p>点击谱列定位并暂停，按播放键复听。先跳到起始小节，再填结束小节，点击开始循环。切换段落或小节会重设循环范围。</p>
   <p>按标准调弦 E A D G B E 推定。手型从六弦读到一弦，× 表示不弹。谱面从上往下是一到六弦，0 为空弦。每列代表一次动作，列头为原片秒数。× 代表敲击、闷音或音高不明的过门，? 提示优先复听。视频中的 E* 对应 E(b9,b13)。</p>
   <p>来源为 Minbadly 的 BV1NT4y1j7x7。练习小节按重音与换把分组，扫弦内声、同音异弦及装饰音尚未逐一核实。原声与推定谱请对照使用。</p>
   <div class="row"><button id="lessonBarsCsv" class="secondary">小节与指法 CSV</button><button id="lessonNotesCsv" class="secondary">逐音与节奏 CSV</button></div>
  </details>`;
 document.querySelector('main').append(page);
 const video = $('lessonVideo'), bar = $('lessonBar'), part = $('lessonPart');
 const first = $('lessonFirst'), last = $('lessonLast'), loop = $('lessonLoop');
 const loading = $('lessonLoading'), tab = $('lessonTab');
 const mobile = location.hostname === 'guitartoolkit.local';
 let bars, controller, blobUrl, frame, loopRange, pending, active, current = -1, resume = 0;

 async function asset(name, signal) {
  const response = await fetch('duqiu/' + name, { signal });
  if (!response.ok) throw new Error('课程文件读取失败，请检查安装包。');
  return response;
 }

 function renderBar(index) {
  current = index;
  bar.selectedIndex = index;
  const item = bars[index];
  part.value = item.section;
  $('lessonPrev').disabled = index === 0;
  $('lessonNext').disabled = index === bars.length - 1;
  $('lessonTip').textContent = item.tip;
  const labels = document.createElement('div');
  labels.className = 'lesson-strings';
  for (const text of ['秒','1 E','2 B','3 G','4 D','5 A','6 E']) {
   const line = document.createElement('span');
   line.textContent = text;
   labels.append(line);
  }
  tab.replaceChildren(labels);
  active = undefined;
  $('lessonNote').textContent = '点选谱列可定位起音';
  for (const event of item.events) {
   const button = document.createElement('button');
   button.className = 'lesson-column';
   button.setAttribute('aria-label', describe(event) + '，' + event.time.toFixed(3) + ' 秒');
   const stamp = document.createElement('small');
   stamp.textContent = event.time.toFixed(2);
   button.append(stamp);
   for (let string = 1; string <= 6; string++) {
    const note = event.notes[string], line = document.createElement('span');
    if (note) {
     line.textContent = note[0] + (note[2] ? '?' : '');
     line.classList.toggle('doubt', note[2]);
    } else if (string === 3 && !Object.keys(event.notes).length) line.textContent = '×';
    button.append(line);
   }
   button.onclick = () => { video.pause(); setLoop(false); seek(event.time); };
   tab.append(button);
  }
  $('lessonScroll').scrollLeft = 0;
 }

 function describe(event) {
  return [event.tech, ...Object.entries(event.notes).map(([s,[f,pitch,doubt]]) =>
   s + '弦' + (f ? f + '品' : '空弦') + ' ' + pitch + (doubt ? '?' : ''))].join(' · ');
 }

 function sync(time) {
  if (!bars || !page.classList.contains('active')) return;
  const index = bars.findIndex(item => time < item.end);
  if (current < 0 || current !== index && index >= 0) renderBar(index < 0 ? bars.length-1 : index);
  const item = bars[current];
  let chord = item.chords[0], pos = -1;
  for (const c of item.chords) if (c.time <= time) chord = c;
  if ($('lessonChord').textContent !== chord.name || $('lessonShape').dataset.shape !== chord.shape) {
   $('lessonChord').textContent = chord.name;
   $('lessonShape').dataset.shape = chord.shape;
   $('lessonShape').textContent = '6 → 1 弦　' + chord.shape;
  }
  item.events.forEach((e,i) => { if (e.time <= time + .0005) pos = i; });
  const next = pos < 0 ? undefined : tab.children[pos+1];
  if (next === active) return;
  active?.classList.remove('now');
  active = next;
  $('lessonNote').textContent = active ? describe(item.events[pos]) : '准备起音';
  if (!active) return;
  active.classList.add('now');
  const scroller = $('lessonScroll');
  const bounds = active.getBoundingClientRect(), viewport = scroller.getBoundingClientRect();
  if (bounds.right > viewport.right || bounds.left < viewport.left + 38)
   scroller.scrollLeft += bounds.left - viewport.left - 38;
 }

 function seek(time) {
  if (video.readyState) video.currentTime = time;
  else pending = time;
  sync(time);
 }
 function setLoop(enabled) {
  loopRange = enabled ? [bars[first.value-1].start,bars[last.value-1].end] : null;
  loop.setAttribute('aria-pressed', String(enabled));
  loop.textContent = enabled ? '停止循环' : '开始循环';
 }
 function jump(index) {
  setLoop(false);
  first.value = last.value = index+1;
  seek(bars[index].start);
 }
 function play() {
  if (!video.hasAttribute('src')) throw new Error('视频尚未载入，请稍候。');
  return video.play();
 }
 function update() {
  if (video.seeking || !video.readyState) return;
  if (loopRange && !video.paused && (video.currentTime >= loopRange[1] || video.currentTime < loopRange[0]-.005))
   seek(loopRange[0]);
  else sync(video.currentTime);
 }
 function follow() {
  update();
  if (!video.paused && page.classList.contains('active')) frame = requestAnimationFrame(follow);
 }
 function wide(enabled) {
  page.classList.toggle('wide', enabled);
  $('lessonWide').textContent = enabled ? '退出放大' : '放大视频';
 }
 on('lessonWide', () => wide(!page.classList.contains('wide')));
 document.addEventListener('keydown', e => { if (e.key === 'Escape') wide(false); });
 on('lessonPlay', () => video.paused ? play() : video.pause());
 on('lessonSpeed', () => video.playbackRate = Number($('lessonSpeed').value), 'change');
 on('lessonBar', () => jump(bar.selectedIndex), 'change');
 on('lessonPart', () => jump(bars.findIndex(item => item.section === part.value)), 'change');
 on('lessonPrev', () => jump(current-1));
 on('lessonNext', () => jump(current+1));
 on('lessonAgain', () => { jump(current); return play(); });
 on('lessonLoop', () => {
  if (loopRange) return setLoop(false);
  if (!first.checkValidity() || !last.checkValidity() || !first.value || !last.value || +first.value > +last.value)
   throw new Error('请填写有效的起止小节，结束小节不能早于起始小节。');
  setLoop(true);
  seek(loopRange[0]);
  return play();
 });
 for (const input of [first,last]) input.oninput = () => setLoop(false);
 for (const [id,file,name] of [['lessonBarsCsv','bars.csv','小节与指法'],['lessonNotesCsv','notes.csv','逐音与节奏']])
  on(id, async () => native('exportText',{name:'杜丘之歌-'+name+'.csv',text:'\uFEFF'+await (await asset(file)).text()}));
 video.onloadedmetadata = () => {
  loading.hidden = true;
  video.playbackRate = +$('lessonSpeed').value;
  if (pending !== undefined) { const time = pending; pending = undefined; seek(time); }
 };
 video.onplay = () => { $('lessonPlay').textContent = '暂停'; cancelAnimationFrame(frame); follow(); };
 video.onpause = () => { $('lessonPlay').textContent = '播放'; cancelAnimationFrame(frame); update(); };
 video.onseeked = update;
 video.onended = () => { if (loopRange) { seek(loopRange[0]); play().catch(e=>toast(e.message)); } };
 video.onerror = () => { loading.hidden = false; loading.textContent = '视频无法播放，可继续查谱或返回后重试。'; };
 document.addEventListener('visibilitychange', () => { if (document.hidden) video.pause(); });

 async function open() {
  controller = new AbortController();
  const signal = controller.signal;
  loading.hidden = false;
  loading.textContent = '正在加载离线课程…';
  $('lessonPlay').disabled = true;
  try {
   if (!bars) {
    const data = await (await asset('lesson.json',signal)).json();
    if (signal.aborted) return;
    bars = data;
    optionList(part, [...new Set(bars.map(b=>b.section))], s=>s, s=>s);
    optionList(bar, bars, (_,i)=>i, (b,i)=>'第 '+(i+1)+' 节 · '+b.chords[0].name);
    first.max = last.max = bars.length;
   }
   pending = resume;
   sync(resume);
   if (mobile) {
    // WebView's intercepted asset stream has no HTTP range support. A blob enables seeking.
    const blob = await (await asset('lesson.mp4',signal)).blob();
    if (signal.aborted) return;
    blobUrl = URL.createObjectURL(blob);
   }
   video.src = blobUrl || 'duqiu/lesson.mp4';
   $('lessonPlay').disabled = false;
  } catch (error) {
   if (!signal.aborted) loading.textContent = '载入失败，请返回后重试。'+error.message;
  }
 }
 function close() {
  controller?.abort();
  video.pause();
  wide(false);
  resume = video.ended ? 0 : pending ?? video.currentTime;
  if (video.hasAttribute('src')) { video.removeAttribute('src'); video.load(); }
  if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = null; }
 }
 window.duqiuLesson = {open, close, pause:()=>video.pause()};
})();
