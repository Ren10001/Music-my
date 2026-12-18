'use strict';

(() => {
 if (location.hostname !== 'guitartoolkit.local') return;

 const page = document.createElement('section');
 page.id = 'videoReview';
 page.className = 'page';
 page.innerHTML = `
  <div class="card">
   <span class="eyebrow">离线视频对谱</span>
   <h1>杜秋之歌</h1>
   <p class="muted">前 30 秒六线谱草稿。按视频时间分段，橙色问号标记疑似音。</p>
   <video id="reviewVideo" controls playsinline preload="metadata" hidden></video>
   <button id="loadReviewVideo">加载原视频</button>
   <p id="reviewPosition" class="message" role="status">点选品位可定位原视频。</p>
  </div>
  <div class="card">
   <h2>时间轴六线谱</h2>
   <label>视频片段<select id="reviewSegment"></select></label>
   <label class="check"><input id="reviewFollow" type="checkbox" checked>跟随视频播放</label>
   <p id="reviewCoverage" class="muted" hidden>已超出草稿范围。六线谱覆盖视频前 30 秒。</p>
   <p class="muted">左右滑动看全谱。描边品位按你提供的首段指法调整。</p>
   <div class="scroll" id="reviewTabScroll" tabindex="0" aria-label="六线谱，可横向滑动"><div id="reviewTab"></div></div>
   <div class="row"><button id="reviewPrevious" class="secondary">上一段</button><button id="reviewNext" class="secondary">下一段</button></div>
  </div>
  <div class="card">
   <h2>首段按弦</h2>
   <p>食指第 5 品横按。中指按 6 弦 7 品，无名指按 5 弦 7 品，小指按 4 弦 7 品。</p>
   <div id="reviewOpeningDiagram"></div>
   <p class="muted">6 到 1 弦按住的位置为 7 · 7 · 7 · 5 · 5 · 5。六线谱只列音轨中的候选音，拨弦与节奏待校对。</p>
   <button id="seekReviewOpening" class="secondary">定位首段原视频</button>
   <details><summary>查看原视频标注图</summary><img id="reviewOpeningImage" loading="lazy" alt="第 5、7 品按弦位置标注"></details>
  </div>`;
 document.querySelector('main').append(page);

 const video = $('reviewVideo');
 const segment = $('reviewSegment');
 const step = 3;
 let score;
 let videoLoad;
 let pendingSeek;
 let scoreLoad;
 let columns = [];
 let activeColumn;
 let followFrame;

 async function readAsset(name) {
  const response = await fetch(`video-review/${name}`);
  if (!response.ok) throw new Error('无法读取安装包中的视频对谱资料。');
  return response;
 }

 function loadVideo() {
  if (!videoLoad) {
   $('loadReviewVideo').disabled = true;
   $('loadReviewVideo').textContent = '正在载入…';
   videoLoad = readAsset('source.mp4').then(response => response.blob()).then(blob => {
    video.src = URL.createObjectURL(blob);
    video.hidden = false;
    $('loadReviewVideo').hidden = true;
   }).catch(error => {
    videoLoad = undefined;
    $('loadReviewVideo').disabled = false;
    $('loadReviewVideo').textContent = '重新加载原视频';
    throw error;
   });
  }
  return videoLoad;
 }

 async function seek(time, label) {
  video.pause();
  pendingSeek = time;
  $('reviewPosition').textContent = `${time.toFixed(2)} 秒 · ${label}`;
  if (video.readyState >= 1) video.currentTime = time;
  else await loadVideo();
 }

 function renderTab() {
  const index = segment.selectedIndex;
  const start = index * step;
  const groups = new Map();
  for (const event of score.events) {
   if (event.start < start || event.start >= start + step || !event.string) continue;
   if (!groups.has(event.group)) groups.set(event.group, new Map());
   groups.get(event.group).set(event.string, event);
  }

  const table = document.createElement('table');
  table.className = 'review-tab';
  const headings = table.createTHead().insertRow();
  headings.insertCell().textContent = '弦';
  columns = Array.from(groups.values(), notes => {
   const time = Math.min(...Array.from(notes.values(), event => event.start));
   const heading = headings.insertCell();
   heading.textContent = time.toFixed(2);
   return { time, notes, cells: [heading] };
  });
  activeColumn = undefined;
  const body = table.createTBody();
  for (let string = 1; string <= 6; string++) {
   const row = body.insertRow();
   const name = document.createElement('th');
   name.scope = 'row';
   name.textContent = `${string}弦`;
   row.append(name);
   for (const column of columns) {
    const cell = row.insertCell();
    column.cells.push(cell);
    const event = column.notes.get(string);
    if (!event) continue;
    const note = document.createElement('button');
    note.className = 'review-note secondary';
    note.classList.toggle('uncertain', event.uncertain);
    note.classList.toggle('corrected', Boolean(event.previousFingering));
    note.textContent = `${event.fret}${event.uncertain ? '?' : ''}`;
    const label = `${string}弦${event.fret}品 · ${event.pitch}${event.finger ? ' · ' + event.finger : ''}`;
    note.setAttribute('aria-label', `${label} · ${event.start.toFixed(2)} 秒`);
    note.onclick = () => seek(event.start, label).catch(error => toast(error.message));
    cell.append(note);
   }
  }
  $('reviewTab').replaceChildren(table);
  $('reviewTabScroll').scrollLeft = 0;
  $('reviewPrevious').disabled = index === 0;
  $('reviewNext').disabled = index === segment.options.length - 1;
 }

 function markColumn(column) {
  if (activeColumn === column) return;
  activeColumn?.cells.forEach(cell => cell.classList.remove('review-now'));
  activeColumn = column;
  if (!column) return;
  column.cells.forEach(cell => cell.classList.add('review-now'));
  const scroller = $('reviewTabScroll');
  const cell = column.cells[0].getBoundingClientRect();
  const viewport = scroller.getBoundingClientRect();
  const labelWidth = column.cells[0].parentElement.firstElementChild.offsetWidth;
  if (cell.left < viewport.left + labelWidth || cell.right > viewport.right) {
   scroller.scrollLeft += cell.left - viewport.left - labelWidth;
  }
 }

 function syncVideo() {
  if (!score || !page.classList.contains('active') || !video.readyState) return;
  const time = video.currentTime;
  const outside = time >= score.report.analyzedSeconds;
  $('reviewCoverage').hidden = !outside;
  if (outside || !$('reviewFollow').checked) {
   markColumn(undefined);
   return;
  }
  const index = Math.floor(time / step);
  if (segment.selectedIndex !== index) {
   segment.selectedIndex = index;
   renderTab();
  }
  let column;
  for (const candidate of columns) {
   if (candidate.time > time) break;
   column = candidate;
  }
  markColumn(column);
 }

 function followPlayback() {
  syncVideo();
  if (!video.paused && page.classList.contains('active')) followFrame = requestAnimationFrame(followPlayback);
 }

 async function openScore() {
  if (!scoreLoad) {
   scoreLoad = readAsset('draft.json').then(response => response.json()).then(draft => {
    score = draft;
    const opening = score.report.openingFingeringCorrection;
    const frets = [6, 5, 4, 3, 2, 1].map(string => opening.heldFrets[string]);
    $('reviewOpeningDiagram').innerHTML = GTInstruments.chordDiagram({
     displayName: '杜秋之歌首段', baseFret: opening.barreFret, frets,
     fingers: [2, 3, 4, 1, 1, 1],
     barres: [{ fromString: 6, endString: 1, fret: opening.barreFret, finger: 1 }]
    });
    $('reviewOpeningImage').src = 'video-review/opening.png';
    const duration = score.report.analyzedSeconds;
    optionList(segment, Array.from({ length: Math.ceil(duration / step) }, (_, i) => i * step),
     time => time, time => `${time}–${Math.min(time + step, duration)} 秒`);
    renderTab();
   }).catch(error => {
    scoreLoad = undefined;
    throw error;
   });
  }
  return scoreLoad;
 }

 video.addEventListener('loadedmetadata', () => {
  if (pendingSeek !== undefined) { video.currentTime = pendingSeek; pendingSeek = undefined; }
  syncVideo();
 });
 video.addEventListener('seeked', syncVideo);
 video.addEventListener('play', () => { cancelAnimationFrame(followFrame); followPlayback(); });
 video.addEventListener('pause', () => { cancelAnimationFrame(followFrame); syncVideo(); });
 video.addEventListener('error', () => toast('手机未能播放安装包内的 MP4。六线谱仍可查看。'));
 on('loadReviewVideo', loadVideo);
 on('reviewFollow', syncVideo, 'change');
 on('seekReviewOpening', async () => {
  await openScore();
  await seek(score.report.openingFingeringCorrection.start, '首段按弦');
 });
 on('reviewSegment', renderTab, 'change');
 on('reviewPrevious', () => { segment.selectedIndex--; renderTab(); });
 on('reviewNext', () => { segment.selectedIndex++; renderTab(); });
 window.openVideoReview = openScore;
 window.pauseVideoReview = () => video.pause();
 document.addEventListener('visibilitychange', () => { if (document.hidden) video.pause(); });
})();
