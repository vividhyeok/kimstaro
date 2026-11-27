'use strict';

const STUDIO_KEY = 'cardroom.studio.v1';
const STEPS = [
  ['관찰', '눈에 보이는 인물·물건·행동을 두 가지 말해 보세요. 해석은 잠시 뒤에요.'],
  ['주제', '그 장면에서 읽을 수 있는 주제 한두 개를 골라 보세요. 의미를 전부 나열하지 않아도 됩니다.'],
  ['자리', '이 카드는 어느 자리인가요? 같은 카드도 상황·장애물·조언에서 다르게 읽습니다.'],
  ['연결', '그 주제를 현재 질문과 연결해 보세요. 아는 사실과 아직 확인할 추측을 구분해요.'],
  ['행동', '상대가 확인할 질문 하나와 작게 시도할 행동 하나로 마무리해 보세요.']
];
const stage = {spread:'three',phase:'idle',deck:[],picked:[],sound:false,busy:false,timer:null,gesture:null,audio:null,token:0,renderer:null,shuffleHeld:false,inspection:false,readerIndex:0};
const studio = { mode:'guided', spread:'one', draws:[], index:0, step:0, reference:'quick', hidden:true, answer:'', code:'', busy:false, requestId:0, completed:false, started:0, timer:null, pickedSymbols:[], pickedThemes:[], quiz:null, quizStreak:0, stats:{seen:{},sessions:0} };
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const pause = ms => new Promise(resolve => setTimeout(resolve, reducedMotion() ? 0 : ms));
const esc = escapeHTML;

function loadStudioStats() {
  try { const s=JSON.parse(localStorage.getItem(STUDIO_KEY)||'null'); if(s && typeof s.seen==='object' && s.seen && Number.isFinite(s.sessions)) studio.stats=s; } catch {}
}
function persistStudioStats() {
  try { localStorage.setItem(STUDIO_KEY,JSON.stringify(studio.stats)); } catch { showToast('학습 기록을 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.'); }
  $('#trained-count').textContent=Object.keys(studio.stats.seen).filter(id=>cardMap.has(id)).length;
  $('#practice-count').textContent=studio.stats.sessions;
}
function cardBack(extra='') { return `<span class="ritual-back ${extra}" aria-hidden="true"><span class="back-inner"><span class="back-moon">☾</span><span class="back-star">✳</span><span class="back-sigil">✧</span></span></span>`; }
function stageSound(note=0) {
  if(!stage.sound) return;
  try {
    stage.audio ||= new (window.AudioContext||window.webkitAudioContext)();
    stage.audio.resume().catch(()=>{});
    const now=stage.audio.currentTime;
    [0,7,12].forEach((interval,i)=>{ const osc=stage.audio.createOscillator(), gain=stage.audio.createGain(); osc.type='sine';osc.frequency.value=220*Math.pow(2,(interval+note)/12);gain.gain.setValueAtTime(0,now);gain.gain.linearRampToValueAtTime(.035,now+.015+i*.025);gain.gain.exponentialRampToValueAtTime(.001,now+.42+i*.08);osc.connect(gain).connect(stage.audio.destination);osc.start(now);osc.stop(now+.7); });
  } catch {}
}
function stageAnnouncement(text) {
  const node=$('#stage-announcement');
  node.textContent=text;node.classList.remove('play');void node.offsetWidth;node.classList.add('play');
  clearTimeout(stage.timer);stage.timer=setTimeout(()=>node.classList.remove('play'),1050);
  $('#stage-prompt').textContent=text;
}
function roomFace(draw,index,large=false) {
  const card=cardMap.get(draw.cardId);
  return `<img src="${esc(card.image)}" alt="${esc(card.nameKo)} ${draw.orientation==='reversed'?'역방향':'정방향'}" class="${draw.orientation==='reversed'?'reversed':''}" draggable="false"><div class="face-caption"><h2>${esc(card.nameKo)}</h2><p>${index+1} · ${esc(SPREADS[stage.spread].positions[index][1])}${draw.orientation==='reversed'?' · 역방향':''}</p></div>`;
}
function stageRender() {
  if(!stage.renderer)stage.renderer=new PhysicalDeck($('#stage-deck'));
  const total=SPREADS[stage.spread].positions.length;
  const arena=$('#stage-arena');
  arena.dataset.phase=stage.phase;arena.dataset.count=stage.picked.length;
  $('#stage-start').disabled=stage.busy||cards.length!==78;
  $('#picked-tray').innerHTML=stage.picked.map((d,i)=>`<span><img src="${esc(cardMap.get(d.cardId).image)}" alt="${esc(cardMap.get(d.cardId).nameKo)}" class="${d.orientation==='reversed'?'reversed':''}"></span>`).join('');
  $('#table-spread').hidden=stage.phase!=='complete';
  $('#draw-focus').hidden=!stage.picked.length||stage.phase==='complete'||stage.phase==='shuffling'||stage.phase==='ready';
  if(stage.phase==='complete') {
    $('#table-spread').className=`table-spread ${total===1?'one-card':total===10?'ten-cards':'three-cards'}`;
    $('#table-spread').innerHTML=stage.picked.map((d,i)=>`<button type="button" class="table-card" data-table-card="${i}" aria-label="${esc(cardMap.get(d.cardId).nameKo)} 크게 보기">${roomFace(d,i)}</button>`).join('');
  }
  $('#stage-to-training').disabled=stage.picked.length!==total;
  $$('[data-stage-spread]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.stageSpread===stage.spread)));
}
function roomPool() {const picked=new Set(stage.picked.map(d=>d.cardId));return cards.filter(c=>!picked.has(c.id));}
async function stageShuffle(direction=1,held=false) {
  if(stage.busy||cards.length!==78||stage.phase==='complete')return;
  const token=++stage.token;
  stage.busy=true;stage.shuffleHeld=held;stage.phase='shuffling';stage.inspection=false;
  stage.deck=shuffleDeck(roomPool());stageRender();
  stage.renderer.beginHandling(direction,reducedMotion());
  const packetSizes=[4,1,3,5,1];let pass=0;
  do {
    if(reducedMotion())await new Promise(r=>setTimeout(r,150));
    else await stage.renderer.cut(packetSizes[pass%packetSizes.length],direction,pass===0?500:360);
    if(token!==stage.token)return;
    // The gesture changes presentation only. Each order uses fresh Web Crypto
    // bytes and excludes every card already drawn; duration is never a seed.
    stage.deck=shuffleDeck(roomPool());pass++;
  }while(stage.shuffleHeld);
  await stage.renderer.settle(reducedMotion());
  if(token!==stage.token)return;
  stage.phase='ready';stage.busy=false;stageRender();
}
function roomStopShuffle() {stage.shuffleHeld=false;stage.renderer?.finishCurrent();}
async function stageDraw() {
  if(stage.busy||cards.length!==78)return;
  const total=SPREADS[stage.spread].positions.length;
  if(stage.picked.length>=total){roomOpenReader(0);return;}
  stage.busy=true;
  if(!stage.deck.length)stage.deck=shuffleDeck(roomPool());
  const card=stage.deck[0],token=stage.token;
  const image=new Image();image.src=card.image;
  try{await image.decode();}catch{stage.busy=false;showToast('카드 그림을 불러오지 못했어요. 연결을 확인해 주세요.');return;}
  if(token!==stage.token)return;
  const draw={cardId:card.id,orientation:$('#stage-reversals').checked&&randomInt(2)?'reversed':'upright',revealed:true};
  stage.phase='drawing';$('#stage-arena').dataset.phase='drawing';
  $('#draw-focus').hidden=true;
  const rect=await stage.renderer.take(card.image,draw.orientation==='reversed',reducedMotion());
  if(token!==stage.token)return;
  stage.deck.shift();stage.picked.push(draw);stage.phase='drawn';stageRender();
  const focus=$('#draw-focus');focus.innerHTML=roomFace(draw,stage.picked.length-1,true);focus.hidden=false;
  const img=focus.querySelector('img');
  if(!reducedMotion()){
    const end=img.getBoundingClientRect();
    await img.animate([{transform:`translate(${rect.x+rect.width/2-end.x-end.width/2}px,${rect.y+rect.height/2-end.y-end.height/2}px) scale(${Math.max(.15,rect.width/end.width)})`,opacity:.85},{transform:'translate(0,0) scale(1)',opacity:1}],{duration:350,easing:'cubic-bezier(.2,.7,.3,1)'}).finished;
  }
  stageSound(stage.picked.length*2);
  if(stage.picked.length===total){
    await pause(650);if(token!==stage.token)return;
    stage.phase='complete';stageRender();
  }
  stage.busy=false;$('#stage-start').disabled=false;
  $('#stage-prompt').textContent=`${total}장 중 ${stage.picked.length}장, ${card.nameKo}`;
}
function roomNewReading() {
  if(stage.busy)return;
  stage.token++;stage.previous=stage.picked.map(d=>({...d}));stage.picked=[];stage.deck=[];stage.phase='idle';stage.inspection=false;
  $('#room-reader').hidden=true;$('#stage-arena').hidden=false;stage.renderer?.release();stageRender();
}
function roomOpenReader(index=0) {
  if(stage.busy||!stage.picked.length)return;
  if(stage.readerRaf){cancelAnimationFrame(stage.readerRaf);stage.readerRaf=0;}
  stage.inspection=true;stage.readerIndex=Math.max(0,Math.min(index,stage.picked.length-1));
  const reader=$('#room-reader');
  reader.innerHTML=stage.picked.map((d,i)=>`<article class="reader-page" aria-label="${i+1}번 ${esc(cardMap.get(d.cardId).nameKo)}">${roomFace(d,i,true)}</article>`).join('');
  reader.hidden=false;$('#stage-arena').hidden=true;
  reader.scrollLeft=reader.clientWidth*stage.readerIndex;
  reader.focus({preventScroll:true});
  if(!reducedMotion())reader.animate([{opacity:0,transform:'translateY(55px)'},{opacity:1,transform:'translateY(0)'}],{duration:330,easing:'ease-out'});
}
function roomCloseReader() {
  if(stage.readerRaf){cancelAnimationFrame(stage.readerRaf);stage.readerRaf=0;}
  stage.inspection=false;$('#room-reader').hidden=true;$('#stage-arena').hidden=false;$('#stage-arena').focus({preventScroll:true});
}
function roomReaderNext(delta,baseIndex=stage.readerIndex) {
  const reader=$('#room-reader');
  if(stage.readerRaf){cancelAnimationFrame(stage.readerRaf);stage.readerRaf=0;}
  stage.readerIndex=Math.max(0,Math.min(stage.picked.length-1,baseIndex+delta));
  const target=reader.clientWidth*stage.readerIndex;
  const start=reader.scrollLeft,dist=target-start;
  if(reducedMotion()||Math.abs(dist)<1.5){reader.scrollLeft=target;return;}
  const t0=performance.now(),dur=220;
  const step=now=>{
    const p=Math.min(1,(now-t0)/dur);
    const ease=1-Math.pow(1-p,3);
    reader.scrollLeft=start+dist*ease;
    if(p<1)stage.readerRaf=requestAnimationFrame(step);
    else{reader.scrollLeft=target;stage.readerRaf=0;}
  };
  stage.readerRaf=requestAnimationFrame(step);
}
function roomSettings() {if(!stage.busy)$('#room-settings').showModal();}
function stagePointerDown(event) {
  if((event.pointerType==='mouse'&&event.button!==0)||!event.isPrimary||stage.busy)return;
  const now=performance.now();
  stage.gesture={id:event.pointerId,x:event.clientX,y:event.clientY,lastX:event.clientX,lastY:event.clientY,t0:now,lastT:now,vx:0,vy:0,axis:null,moved:false,shuffling:false};
  $('#stage-arena').setPointerCapture(event.pointerId);
  stage.holdTimer=setTimeout(()=>{if(stage.gesture&&!stage.gesture.moved){stage.gesture=null;roomSettings();}},650);
}
function stagePointerMove(event) {
  const g=stage.gesture;if(!g||g.id!==event.pointerId)return;
  const now=performance.now();
  const dx=event.clientX-g.x,dy=event.clientY-g.y;
  const dt=Math.max(8,now-g.lastT);
  g.vx=(event.clientX-g.lastX)/dt;
  g.vy=(event.clientY-g.lastY)/dt;
  g.lastX=event.clientX;g.lastY=event.clientY;g.lastT=now;
  if(!g.moved && Math.hypot(dx,dy)>8){g.moved=true;clearTimeout(stage.holdTimer);}
  if(!g.axis && Math.hypot(dx,dy)>10){
    if(Math.abs(dx)>Math.abs(dy)*1.18)g.axis='x';
    else if(Math.abs(dy)>Math.abs(dx)*1.18)g.axis='y';
  }
  if(stage.phase==='complete')return;
  if(g.axis==='x'){
    if(!g.shuffling && Math.abs(dx)>22){g.shuffling=true;stageShuffle(Math.sign(dx)||1,true);}
    else if(!g.shuffling&&!stage.busy)stage.renderer.preview(dx,0);
  }else if(g.axis==='y'&&!g.shuffling&&!stage.busy){
    if(dy<0)stage.renderer.preview(0,dy);
    else stage.renderer.release();
  }
}
function stagePointerUp(event) {
  clearTimeout(stage.holdTimer);
  const g=stage.gesture;if(!g||g.id!==event.pointerId)return;stage.gesture=null;
  if(g.shuffling){roomStopShuffle();return;}
  stage.renderer.release();
  const dx=event.clientX-g.x,dy=event.clientY-g.y;
  const elapsed=Math.max(16,performance.now()-g.t0);
  const vx=Math.abs(g.vx)>Math.abs(dx/elapsed)?g.vx:dx/elapsed;
  const vy=Math.abs(g.vy)>Math.abs(dy/elapsed)?g.vy:dy/elapsed;
  if(Math.hypot(dx,dy)>10)stage.suppressClickUntil=Date.now()+350;
  const isUp=g.axis!=='x' && Math.abs(dy)>=Math.abs(dx) && (dy<-34 || (dy<-16 && vy<-0.3));
  const isDown=g.axis!=='x' && Math.abs(dy)>=Math.abs(dx) && (dy>44 || (dy>20 && vy>0.35));
  const isHoriz=g.axis!=='y' && Math.abs(dx)>Math.abs(dy) && (Math.abs(dx)>34 || (Math.abs(dx)>16 && Math.abs(vx)>0.3));
  if(stage.phase==='complete'){
    if(isUp)roomOpenReader(0);
    else if(isDown && (dy>68 || vy>0.48))roomNewReading();
    else if(isHoriz)roomOpenReader(dx<0?Math.min(1,stage.picked.length-1):0);
  }else if(isUp)stageDraw();
  else if(isDown)roomSettings();
  else if(isHoriz)stageShuffle(Math.sign(dx)||1,false);
}
function initRoomGestures() {
  const arena=$('#stage-arena'),reader=$('#room-reader');
  arena.addEventListener('pointerdown',stagePointerDown);arena.addEventListener('pointermove',stagePointerMove);arena.addEventListener('pointerup',stagePointerUp);
  arena.addEventListener('pointercancel',()=>{clearTimeout(stage.holdTimer);stage.gesture=null;roomStopShuffle();if(!stage.busy)stage.renderer?.release();});
  arena.addEventListener('contextmenu',e=>e.preventDefault());
  arena.addEventListener('keydown',e=>{
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown',' ','Escape'].includes(e.key))e.preventDefault();
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){if(stage.phase==='complete')roomOpenReader(0);else if(!stage.busy)stageShuffle(e.key==='ArrowLeft'?-1:1,true);}
    else if(e.key==='ArrowUp'||e.key===' ')stageDraw();
    else if(e.key==='ArrowDown'){if(stage.phase==='complete')roomNewReading();else roomSettings();}
  });
  arena.addEventListener('keyup',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight')roomStopShuffle();});
  let wheelAt=0;
  arena.addEventListener('wheel',e=>{e.preventDefault();if(stage.busy||Date.now()-wheelAt<900)return;wheelAt=Date.now();if(stage.phase==='complete'){if(Math.abs(e.deltaX)>35)roomOpenReader(0);else if(Math.abs(e.deltaY)>35)roomOpenReader(0);}else if(Math.abs(e.deltaX)>35)stageShuffle(Math.sign(e.deltaX),false);else if(e.deltaY<-35||e.deltaY>35)stageDraw();},{passive:false});
  arena.addEventListener('click',e=>{if(Date.now()<(stage.suppressClickUntil||0))return;const b=e.target.closest('[data-table-card]');if(b)roomOpenReader(Number(b.dataset.tableCard));});
  let pan=null;
  reader.addEventListener('pointerdown',e=>{
    if(!e.isPrimary)return;
    if(stage.readerRaf){cancelAnimationFrame(stage.readerRaf);stage.readerRaf=0;}
    const w=reader.clientWidth||390;
    const baseIndex=Math.max(0,Math.min(stage.picked.length-1,stage.readerIndex));
    const now=performance.now();
    pan={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,t0:now,lastT:now,vx:0,vy:0,axis:null,baseIndex,left:baseIndex*w};
    reader.scrollLeft=pan.left;
    reader.setPointerCapture(e.pointerId);
  });
  reader.addEventListener('pointermove',e=>{
    if(!pan||pan.id!==e.pointerId)return;
    const now=performance.now(),dt=Math.max(8,now-pan.lastT);
    const dx=e.clientX-pan.x,dy=e.clientY-pan.y;
    pan.vx=(e.clientX-pan.lastX)/dt;pan.vy=(e.clientY-pan.lastY)/dt;
    pan.lastX=e.clientX;pan.lastY=e.clientY;pan.lastT=now;
    if(!pan.axis && Math.hypot(dx,dy)>8){
      if(Math.abs(dx)>Math.abs(dy)*1.15)pan.axis='x';
      else if(Math.abs(dy)>Math.abs(dx)*1.15)pan.axis='y';
    }
    if(pan.axis==='x'){
      const maxScroll=Math.max(0,(stage.picked.length-1)*(reader.clientWidth||390));
      reader.scrollLeft=Math.max(0,Math.min(maxScroll,pan.left-dx));
    }
  });
  const endPan=e=>{
    if(!pan||pan.id!==e.pointerId)return;
    const dx=e.clientX-pan.x,dy=e.clientY-pan.y;
    const elapsed=Math.max(16,performance.now()-pan.t0);
    const vx=Math.abs(pan.vx)>Math.abs(dx/elapsed)?pan.vx:dx/elapsed;
    const vy=Math.abs(pan.vy)>Math.abs(dy/elapsed)?pan.vy:dy/elapsed;
    const {axis,baseIndex}=pan;
    pan=null;
    if(axis!=='x' && dy>42 && dy>Math.abs(dx) && (dy>55 || vy>0.35)){roomCloseReader();return;}
    if(axis!=='y' && (Math.abs(dx)>32 || (Math.abs(dx)>14 && Math.abs(vx)>0.28)))roomReaderNext(dx<0?1:-1,baseIndex);
    else roomReaderNext(0,baseIndex);
  };
  reader.addEventListener('pointerup',endPan);reader.addEventListener('pointercancel',()=>{if(!pan)return;const b=pan.baseIndex;pan=null;roomReaderNext(0,b);});
  reader.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','ArrowDown','Escape'].includes(e.key))e.preventDefault();if(e.key==='ArrowLeft')roomReaderNext(-1);if(e.key==='ArrowRight')roomReaderNext(1);if(e.key==='ArrowDown'||e.key==='Escape')roomCloseReader();});
  let readerWheelAt=0;
  reader.addEventListener('wheel',e=>{e.preventDefault();if(Date.now()-readerWheelAt<500)return;readerWheelAt=Date.now();if(Math.abs(e.deltaX)>25)roomReaderNext(Math.sign(e.deltaX));else if(e.deltaY>45)roomCloseReader();},{passive:false});
  window.addEventListener('resize',()=>{if(stage.inspection)reader.scrollLeft=reader.clientWidth*stage.readerIndex;});
  $('#stage-start').onclick=()=>stageShuffle(1,false);$('#room-options').onclick=roomSettings;
  $('#room-settings').addEventListener('click',e=>{if(e.target===$('#room-settings')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
  $('#room-settings-close').onclick=()=>$('#room-settings').close();
  $('#room-new').onclick=()=>{roomNewReading();$('#room-settings').close();};
  $('#room-study').onclick=()=>{if(stage.picked.length===SPREADS[stage.spread].positions.length)stageToTraining();else location.hash='training';$('#room-settings').close();};
  $('#stage-to-training').onclick=()=>{stageToTraining();$('#room-settings').close();};
  $$('[data-stage-spread]').forEach(b=>b.onclick=()=>{if(stage.busy)return;stage.spread=b.dataset.stageSpread;roomNewReading();stageRender();});
  $('#stage-sound').onchange=e=>{stage.sound=e.target.checked;stageSound();};
  document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(stage.holdTimer);stage.gesture=null;roomStopShuffle();}});
}

const SUIT_ANATOMY = {
  major: { badge: '메이저 아르카나', element: '삶의 큰 전환점 · 핵심 주제', tip: '일상의 사소한 해프닝보다 질문자가 마주한 중요한 가치·태도·국면 전환으로 읽습니다.' },
  wands: { badge: '완드 · 불(Fire)', element: '의지 · 시작 · 추진 · 열정', tip: '무엇을 시작하고 밀고 나갈지(또는 어디서 과열·성급함이 생기는지)를 중심으로 읽습니다.' },
  cups: { badge: '컵 · 물(Water)', element: '감정 · 관계 · 공감 · 수용', tip: '마음의 흐름, 사람 사이의 정서적 거리와 신뢰, 직관적 만족을 중심으로 읽습니다.' },
  swords: { badge: '소드 · 공기(Air)', element: '생각 · 판단 · 소통 · 경계', tip: '머릿속의 걱정, 기준 설정, 명확한 대화, 분리하고 결단할 문제를 중심으로 읽습니다.' },
  pentacles: { badge: '펜타클 · 흙(Earth)', element: '현실 · 시간 · 기술 · 자원', tip: '실제 쏟는 시간, 돈, 몸의 컨디션, 꾸준히 쌓는 기술과 환경을 중심으로 읽습니다.' }
};
const RANK_ANATOMY = {
  1: 'Ace (1) · 씨앗과 첫 잠재력 (완성된 결과가 아닌 시작할 자원)',
  2: '숫자 2 · 선택, 균형, 맞은편과의 조율',
  3: '숫자 3 · 초기 전개, 첫 결과의 출현, 협력 또는 파열',
  4: '숫자 4 · 구조와 기반, 안정 유지(지나치면 방어·정체)',
  5: '숫자 5 · 마찰, 변화, 기존 균형을 흔드는 시험',
  6: '숫자 6 · 조정, 교환, 회복, 다음 국면으로의 이동',
  7: '숫자 7 · 재평가, 전략 점검, 버티기, 선택의 기로',
  8: '숫자 8 · 집중 수행, 반복, 빠른 속도 혹은 제약',
  9: '숫자 9 · 개인적 성숙, 집약, 끝자락의 만족 또는 긴장',
  10: '숫자 10 · 한 주기의 충만·과부하·다음 단계로의 전환',
  11: '시종(Page) · 배우는 태도, 탐색, 작은 소식, 첫 시도',
  12: '기사(Knight) · 움직이는 태도, 적극적 추구, 속도와 방향 점검',
  13: '여왕(Queen) · 품고 가꾸는 태도, 내적 숙련, 안정적 환경 조성',
  14: '왕(King) · 운영하는 태도, 책임 있는 판단, 외적 영향력 행사'
};

function extractSymbolClues(card) {
  if(!card?.symbols) return [];
  const sents = card.symbols.split('.').map(s=>s.trim()).filter(Boolean);
  const first = sents[0] || card.symbols;
  let items = first.split(/[,·]/).map(s=>s.trim()).filter(Boolean);
  if(items.length === 1 && /(?:과|와|며)\s+/.test(items[0])) {
    const sub = items[0].split(/(?:과|와|며)\s+/).map(s=>s.trim()).filter(Boolean);
    if(sub.length > 1) items = sub;
  }
  if(items.length < 2 && sents[1]) {
    items.push(...sents[1].split(/[,·]/).map(s=>s.trim()).filter(Boolean).slice(0,2));
  }
  return items.slice(0, 5);
}

function extractThemeClues(card, orientation='upright') {
  const raw = orientation === 'reversed' ? card?.reversed : card?.upright;
  if(!raw) return [];
  const sents = raw.split('.').map(s=>s.trim()).filter(Boolean);
  const first = sents[0] || raw;
  const items = first.split(/[,·]|(?:\s+또는\s+)/).map(s=>s.trim()).filter(Boolean);
  if(items.length < 3 && sents[1]) items.push(sents[1]);
  return items.slice(0, 5);
}

function buildThreePositionExamples(card, orientation='upright') {
  const sym = extractSymbolClues(card)[0] || '핵심 장면';
  const upThemes = extractThemeClues(card, 'upright');
  const revThemes = extractThemeClues(card, 'reversed');
  const t1 = (orientation==='reversed' ? revThemes[0] : upThemes[0]) || '핵심 주제';
  const t2 = (orientation==='reversed' ? (revThemes[1]||revThemes[0]) : (upThemes[1]||upThemes[0])) || t1;
  const revNote = orientation==='reversed' ? ' (역방향이므로 막힘·과잉·내면화 관점)' : '';
  return [
    {
      pos: '현재 상황',
      role: '지금 질문자가 서 있는 흐름과 분위기',
      text: `“${card.nameKo}의 ‘${sym}’ 장면에서 ‘${t1}’ 흐름을 읽었습니다${revNote}. 현재 상황 자리이므로, 지금 질문에서는 ${t2}이라는 주제가 중심에 놓여 있는지 살펴볼 수 있습니다.”`
    },
    {
      pos: '장애물',
      role: '진행을 더디게 하거나 조율이 필요한 작동 방식',
      text: `“장애물 자리에 ${card.nameKo}${orientation==='reversed'?' 역방향':''}이 놓였어요. ‘${sym}’의 모습이 지나쳐서 ‘${revThemes[0]||t1}’처럼 흐르거나 부담이 되고 있지 않은지 점검해 보면 좋겠습니다.”`
    },
    {
      pos: '조언',
      role: '질문자가 직접 시도할 태도나 작은 행동',
      text: `“조언 자리에서는 ${card.nameKo}의 ‘${sym}’처럼 ‘${upThemes[0]||t1}’ 태도를 가져보라고 제안합니다. 먼저 ${card.question.replace(/[“”]/g,'').split('?')[0]}? 라는 질문을 확인하며 작은 행동 하나를 정해 보세요.”`
    }
  ];
}

function renderSuitProgress() {
  const bar = $('#suit-progress-bar');
  if(!bar || !cards.length) return;
  const groups = [
    ['major', '메이저', 22],
    ['wands', '완드(불)', 14],
    ['cups', '컵(물)', 14],
    ['swords', '소드(공기)', 14],
    ['pentacles', '펜타클(흙)', 14]
  ];
  const dueCount = cards.filter(c => studio.stats.seen[c.id] && studio.stats.seen[c.id].due <= Date.now()).length;
  const dueEl = $('#review-due-count');
  if(dueEl) dueEl.textContent = dueCount;
  bar.innerHTML = groups.map(([key, label, total]) => {
    const seen = cards.filter(c => (key==='major' ? c.arcana==='major' : c.suit===key) && studio.stats.seen[c.id]).length;
    const pct = Math.round((seen / total) * 100);
    return `<button type="button" class="suit-pill" data-filter-suit="${key}" title="${label} 학습 카드로 필터 변경"><span>${label}</span><b>${seen}/${total}</b><i style="width:${pct}%"></i></button>`;
  }).join('');
}

function renderCardAnatomy(card, draw) {
  const box = $('#anatomy-tags');
  if(!box || !card) return;
  const suitInfo = SUIT_ANATOMY[card.arcana === 'major' ? 'major' : card.suit] || SUIT_ANATOMY.major;
  const rankText = card.arcana === 'major'
    ? `메이저 ${card.rank}번 · 인생의 주요 국면과 원형`
    : (RANK_ANATOMY[card.rank] || `숫자 ${card.rank}`);
  const revPolicy = draw.orientation === 'reversed'
    ? `<div class="anatomy-item rev"><strong>↓ 역방향 독법 4대 렌즈</strong><span>① 지연·막힘 · ② 과잉·결핍 · ③ 내면화 · ④ 해소·회복 중 현재 자리에 맞는 하나만 선택</span></div>`
    : '';
  box.innerHTML = `
    <div class="anatomy-item"><strong>${esc(suitInfo.badge)}</strong><span>${esc(suitInfo.element)}</span><small>${esc(suitInfo.tip)}</small></div>
    <div class="anatomy-item"><strong>수비학·계급 뼈대</strong><span>${esc(rankText)}</span></div>
    ${revPolicy}
  `;
}

function renderClueBuilder(card, draw) {
  const symBox = $('#symbol-chips'), themeBox = $('#theme-chips'), frameBox = $('#frame-chips');
  if(!symBox || !themeBox || !frameBox || !card) return;
  const symbols = extractSymbolClues(card);
  const themes = extractThemeClues(card, draw.orientation);
  $('#theme-chip-hint').textContent = `${draw.orientation==='reversed'?'↓ 역방향':'↑ 정방향'} · ${draw.positionName} 자리에 어울리는 키워드를 눌러 보세요`;
  symBox.innerHTML = symbols.map(s => `<button type="button" class="clue-chip ${studio.pickedSymbols.includes(s)?'active':''}" data-pick-symbol="${esc(s)}">👁 ${esc(s)}</button>`).join('');
  themeBox.innerHTML = themes.map(t => `<button type="button" class="clue-chip theme ${studio.pickedThemes.includes(t)?'active':''}" data-pick-theme="${esc(t)}">✦ ${esc(t)}</button>`).join('');

  const symSample = studio.pickedSymbols[0] || symbols[0] || '핵심 장면';
  const themeSample = studio.pickedThemes[0] || themes[0] || '핵심 주제';
  const pos = draw.positionName;
  const frames = [];
  if(studio.draws.length > 1) {
    frames.push({
      label: `${pos} 자리 연결문 추가`,
      text: `[${pos} · ${card.nameKo}] ‘${symSample}’ 장면에서 ‘${themeSample}’을(를) 읽었습니다. ${pos==='장애물'?'이 부분이 과해지거나 막히지 않는지 살피고,':pos==='조언'?'따라서 작은 실천으로 연결해 보면 좋겠습니다.':'현재 이 흐름이 바탕에 있습니다.'}`
    });
    if(studio.draws.length === 3) {
      const c0 = cardMap.get(studio.draws[0].cardId), c1 = cardMap.get(studio.draws[1].cardId), c2 = cardMap.get(studio.draws[2].cardId);
      frames.push({
        label: '3장 전체 스토리 한 번에 조립',
        text: `현재 상황인 ${c0.nameKo}의 흐름 속에서, 장애물 자리의 ${c1.nameKo}처럼 부담이나 막힘이 작동하고 있는지 확인이 필요합니다. 조언 자리의 ${c2.nameKo}가 제안하듯 작은 행동 하나를 먼저 시도해 보세요.`
      });
    }
  } else {
    frames.push(
      {
        label: `기본(${pos}) 프레임`,
        text: `${card.nameKo}의 ‘${symSample}’ 모습에서 ‘${themeSample}’이라는 주제를 읽었습니다. 이 자리는 ${pos}이므로, 지금 질문에서는 이 흐름을 먼저 살펴볼 수 있습니다.`
      },
      {
        label: '장애물 각도로 말하기',
        text: `${card.nameKo}의 ‘${symSample}’ 장면이 과해지거나 막히면 ‘${extractThemeClues(card,'reversed')[0]||themeSample}’처럼 작동할 수 있어요. 무엇이 진행을 어렵게 하는지 확인해 보세요.`
      },
      {
        label: '조언·행동으로 마무리',
        text: `조언으로 읽으면 ‘${themeSample}’ 태도를 취해 보는 것입니다. ${card.question.replace(/[“”]/g,'').split('?')[0]}? 확인하고 오늘 작은 행동 하나를 실행해 보세요.`
      }
    );
  }
  frameBox.innerHTML = frames.map((f, i) => `<button type="button" class="frame-chip" data-insert-frame="${i}"><b>＋ ${esc(f.label)}</b><span>${esc(f.text)}</span></button>`).join('');
  studio.currentFrames = frames;
}

function evaluateLiveRubric(text, card, draw) {
  const t = (text || '').trim();
  if(!t) return ['missing','missing','missing','missing','missing'];
  const symbols = extractSymbolClues(card);
  const themes = [...extractThemeClues(card,'upright'), ...extractThemeClues(card,'reversed')];
  const hasObs = studio.pickedSymbols.length > 0 || symbols.some(s => t.includes(s.slice(0,3))) || /장면|모습|보이|인물|손|배경|들고|서 있|앉아/.test(t);
  const hasTheme = studio.pickedThemes.length > 0 || themes.some(k => t.includes(k.slice(0,2))) || /주제|의미|흐름|태도|유지|시작|변화|균형|연습|준비/.test(t);
  const hasPos = t.includes(draw.positionName) || /상황|장애물|조언|초점|자리|현재/.test(t);
  const qWords = ($('#training-question')?.value || '').split(/\s+/).filter(w => w.length >= 2);
  const hasConn = qWords.some(w => t.includes(w.slice(0,2))) || /질문|내 상황|지금|공부|관계|일|프로젝트|확인/.test(t);
  const hasAct = /\?|해\s*보|시도|점검|기록|실천|먼저|오늘|행동|어떨까/.test(t);
  return [
    hasObs ? 'present' : (t.length > 12 ? 'partial' : 'missing'),
    hasTheme ? 'present' : (t.length > 18 ? 'partial' : 'missing'),
    hasPos ? 'present' : 'missing',
    hasConn ? 'present' : (t.length > 25 ? 'partial' : 'missing'),
    hasAct ? 'present' : 'missing'
  ];
}

function renderSelfCheck() {
  const bar = $('#self-check-bar');
  const d = trainingCurrent(), c = d && cardMap.get(d.cardId);
  if(!bar || !c) return;
  const checks = evaluateLiveRubric($('#training-answer').value, c, d);
  const labels = ['① 관찰(그림 근거)', '② 주제(키워드)', '③ 자리(역할)', '④ 질문 연결', '⑤ 확인·작은 행동'];
  const count = checks.filter(v => v === 'present').length;
  bar.innerHTML = `<div class="self-check-head"><strong>내 문장 5단계 자가진단 (${count}/5 충족)</strong><small>단서 칩을 누르거나 문장을 적으면 실시간으로 불이 켜집니다</small></div><div class="self-check-pills">${checks.map((v,i)=>`<span class="check-pill ${v}">${labels[i]} <b>${v==='present'?'✓':v==='partial'?'◐':'○'}</b></span>`).join('')}</div>`;
}

function generateQuiz() {
  if(cards.length !== 78) return;
  const d = trainingCurrent(), target = (d && cardMap.get(d.cardId)) || cards[randomInt(cards.length)];
  const distractors = shuffleDeck(cards.filter(c => c.id !== target.id)).slice(0, 3);
  const quizTypes = ['symbol_to_card', 'position_application', 'reversal_judgment'];
  const qType = quizTypes[randomInt(quizTypes.length)];
  let prompt = '', options = [], explanation = '';

  if(qType === 'symbol_to_card') {
    const sym = extractSymbolClues(target).slice(0, 2).join(', ');
    const theme = extractThemeClues(target, 'upright').slice(0, 2).join(' · ');
    prompt = `그림에 [${sym}] 장면이 등장하며, [${theme}] 주제를 다루는 카드는 무엇일까요?`;
    options = shuffleDeck([target, ...distractors]).map(c => ({
      id: c.id,
      label: `${c.nameKo} (${c.nameEn})`,
      sub: c.symbols.split('.')[0],
      correct: c.id === target.id
    }));
    explanation = `${target.nameKo}(${target.id})의 핵심 상징은 “${target.symbols}”이며, 정방향에서는 “${target.upright}”을(를) 읽습니다.`;
  } else if(qType === 'position_application') {
    const ex = buildThreePositionExamples(target, 'upright');
    const bad1 = distractors[0];
    prompt = `[${target.nameKo}] 카드가 ‘2번 · 장애물(진행을 어렵게 하는 요인)’ 자리에 나왔을 때 가장 정석적인 리딩은 무엇일까요?`;
    options = shuffleDeck([
      { id: 'correct', label: ex[1].text.replace(/[“”]/g,''), sub: '그림의 특성이 과하거나 막히는 작동 방식으로 해석', correct: true },
      { id: 'wrong1', label: `“${target.nameKo}이 나왔으니 결과가 무조건 실패하거나 나쁜 일이 생깁니다.”`, sub: '단정적 길흉 예언 (지양)', correct: false },
      { id: 'wrong2', label: `“${bad1.nameKo}처럼 ${bad1.upright.split('.')[0]}을 의미하므로 아무 문제가 없습니다.”`, sub: '다른 카드의 의미와 혼동', correct: false },
      { id: 'wrong3', label: `“자리와 상관없이 무조건 ${target.upright.split(',')[0]}이 잘 풀린다는 뜻입니다.”`, sub: '자리(장애물)의 역할을 무시한 해석', correct: false }
    ]);
    explanation = `같은 카드라도 ‘장애물’ 자리에 놓이면 그 카드의 에너지가 과잉·부족·고집으로 작동하는 지점을 점검해야 합니다.`;
  } else {
    prompt = `[${target.nameKo}] 카드가 ‘역방향(↓)’으로 나왔을 때, 이 그림을 바탕으로 가장 적절하게 읽은 것은?`;
    options = shuffleDeck([
      { id: 'correct', label: `${target.reversed}`, sub: `${target.nameKo} 역방향의 정석 의미 (지연·과잉·내면화·회복)`, correct: true },
      ...distractors.map(c => ({ id: c.id, label: `${c.reversed}`, sub: `${c.nameKo} 역방향의 의미`, correct: false }))
    ]);
    explanation = `${target.nameKo}의 정방향은 “${target.upright.split('.')[0]}”이고, 역방향은 “${target.reversed}” 관점으로 조율해 읽습니다.`;
  }

  studio.quiz = { targetId: target.id, prompt, options, explanation, answered: false };
  renderQuiz();
}

function renderQuiz() {
  const arena = $('#quiz-arena'), workbook = $('#reading-workbook');
  if(!arena || !workbook) return;
  const isQuiz = studio.mode === 'quiz';
  arena.hidden = !isQuiz;
  workbook.hidden = isQuiz;
  if(!isQuiz) return;
  if(!studio.quiz) generateQuiz();
  const q = studio.quiz;
  $('#quiz-streak').textContent = `연속 정답 ${studio.quizStreak} 🔥`;
  $('#quiz-body').innerHTML = `
    <p class="quiz-prompt">${esc(q.prompt)}</p>
    <div class="quiz-options">
      ${q.options.map((o, i) => `
        <button type="button" class="quiz-option ${q.answered ? (o.correct ? 'correct' : (q.picked === i ? 'wrong' : '')) : ''}" data-quiz-pick="${i}" ${q.answered ? 'disabled' : ''}>
          <strong>${esc(o.label)}</strong>
          ${q.answered ? `<small>${esc(o.sub)}</small>` : ''}
        </button>
      `).join('')}
    </div>
    ${q.answered ? `<div class="quiz-feedback ${q.wasCorrect ? 'ok' : 'retry'}"><strong>${q.wasCorrect ? '정답입니다! ✓' : '아쉬워요! 아래 해설로 단서를 확인해 보세요.'}</strong><p>${esc(q.explanation)}</p></div>` : ''}
  `;
}

function stageToTraining() {
  studio.requestId++;studio.busy=false;
  studio.mode=stage.spread==='three'?'connect':'guided';studio.spread=stage.spread;
  studio.draws=stage.picked.map((d,i)=>({...d,positionName:SPREADS[stage.spread].positions[i][1]}));studio.index=0;studio.answer='';studio.completed=false;
  studio.pickedSymbols=[];studio.pickedThemes=[];
  $('#training-answer').value='';studio.hidden=true;studioRender();location.hash='training';
}
function trainingCurrent(){return studio.draws[studio.index];}
function trainingGuide() {
  const d=trainingCurrent(),c=d&&cardMap.get(d.cardId);if(!c)return;
  $('#coach-state').textContent=studio.code?'AI 코치 연결됨':'즉시 가이드';
  const examples = buildThreePositionExamples(c, d.orientation);
  $('#coach-output').innerHTML=`
    <p class="coach-lead">${esc(STEPS[studio.step][1])}</p>
    <div class="coach-guidance">
      <span class="mini-label">이 카드를 3가지 자리에서 읽는 즉석 비교</span>
      <div class="position-drills">
        ${examples.map(ex => `
          <div class="pos-drill-item ${ex.pos === d.positionName ? 'active' : ''}">
            <strong>${esc(ex.pos)} <small>(${esc(ex.role)})</small></strong>
            <p>${esc(ex.text)}</p>
          </div>
        `).join('')}
      </div>
    </div>
    <div class="coach-example">
      <span class="mini-label">내담자에게 건넬 열린 질문</span>
      <p>${esc(c.question)}</p>
    </div>
    <p class="coach-footnote">위 3자리 모범 문장은 AI 연결 없이도 78장 모두 즉시 생성됩니다. 내 문장과 비교해 보세요.</p>
  `;
}
function trainingReference() {
  const d=trainingCurrent(),c=d&&cardMap.get(d.cardId);if(!c)return;
  const orientation=d.orientation==='reversed'?'역방향':'정방향';
  $('#reference-body').hidden=studio.hidden;$('#reference-hidden-note').hidden=!studio.hidden;
  $('#reference-toggle').textContent=studio.hidden?'해설 열기 ＋':'해설 가리기 −';$('#reference-toggle').setAttribute('aria-expanded',String(!studio.hidden));
  const compareBtn = $('#training-compare');
  if(compareBtn) compareBtn.textContent = studio.hidden ? '해설 열어 대조하기 👁' : '해설 가리기 −';
  $$('[data-reference]').forEach(b=>{const active=b.dataset.reference===studio.reference;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;});
  $('#reference-content').setAttribute('aria-labelledby',`ref-tab-${studio.reference}`);
  const examples = buildThreePositionExamples(c, d.orientation);
  if(studio.reference==='quick') {
    $('#reference-content').innerHTML=`
      <p class="reference-orientation">${orientation} · 현재 자리: ${esc(d.positionName)}</p>
      <p class="reference-meaning">${esc(d.orientation==='reversed'?c.reversed:c.upright)}</p>
      <div class="reference-question"><span>질문으로 잇기 (RWS 원전·현대 차이 포함)</span><p>${esc(c.question)}</p></div>
      <div class="reference-tri-pos">
        <h3>같은 카드, 자리별 실전 대사 비교</h3>
        ${examples.map(ex => `<div class="tri-pos-row ${ex.pos===d.positionName?'current':''}"><b>${esc(ex.pos)}</b><p>${esc(ex.text)}</p></div>`).join('')}
      </div>
    `;
  } else if(studio.reference==='meaning') {
    $('#reference-content').innerHTML=`<div class="reference-pair"><div class="${d.orientation==='upright'?'current':''}"><h3>↑ 정방향 (Upright)</h3><p>${esc(c.upright)}</p></div><div class="${d.orientation==='reversed'?'current':''}"><h3>↓ 역방향 (Reversed)</h3><p>${esc(c.reversed)}</p></div></div>`;
  } else {
    const syms = extractSymbolClues(c);
    $('#reference-content').innerHTML=`
      <div class="symbol-breakdown-list">${syms.map(s=>`<span class="sym-tag">👁 ${esc(s)}</span>`).join('')}</div>
      <p class="reference-meaning">${esc(c.symbols)}</p>
      <details class="original-comparison" open><summary>1909 RWS 원전 도판과 나란히 비교</summary><div><img src="${esc(c.originalImage)}" alt="${esc(c.nameKo)} RWS 재현 도판"><p>${esc(c.illustrationNote)}</p></div></details>
    `;
  }
}
function studioRender() {
  if(studio.busy){studio.requestId++;setCoachBusy(false);}
  const d=trainingCurrent(),c=d&&cardMap.get(d.cardId);if(!c)return;
  $('#training-position').textContent=d.positionName;
  $('#training-number').textContent=`${String(studio.index+1).padStart(2,'0')} / ${String(studio.draws.length).padStart(2,'0')}`;
  $('#training-card').innerHTML=`<img src="${esc(c.image)}" alt="${esc(c.nameKo)} ${d.orientation==='reversed'?'역방향':'정방향'}" class="${d.orientation==='reversed'?'reversed':''}"><h2>${esc(c.nameKo)}</h2><p>${esc(c.nameEn)} <span>${d.orientation==='reversed'?'↓ 역방향':'↑ 정방향'} · ${esc(c.id)}</span></p>`;
  $('#training-strip').innerHTML=studio.draws.length>1?studio.draws.map((draw,i)=>`<button type="button" data-study-index="${i}" aria-pressed="${i===studio.index}" aria-label="${i+1}번 ${esc(draw.positionName)}, ${esc(cardMap.get(draw.cardId).nameKo)}"><img src="${esc(cardMap.get(draw.cardId).image)}" alt="" class="${draw.orientation==='reversed'?'reversed':''}"><span>${esc(draw.positionName)}</span></button>`).join(''):'';
  $('#training-previous').disabled=studio.draws.length<2;$('#training-next-card').disabled=false;
  const modeNames = { guided: '한 장 해부 & 조립', connect: '세 장 서사 연결', sprint: '60초 블라인드 실전', quiz: '자리·상징 퀴즈' };
  $('#training-mode-badge').textContent=modeNames[studio.mode]||'한 장 해부';
  $$('[data-training-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.trainingMode===studio.mode)));
  $$('[data-step]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.step)===studio.step)));
  $('#step-instruction').textContent=STEPS[studio.step][1];
  $('#training-caption').textContent=studio.draws.length>1?'위 카드 스트립을 눌러 상황·장애물·조언을 차례로 조립하세요.':'해설을 열기 전, 보이는 상징 칩과 주제를 먼저 골라보세요.';
  renderSuitProgress();
  renderCardAnatomy(c, d);
  renderClueBuilder(c, d);
  renderSelfCheck();
  renderQuiz();
  trainingReference();
  trainingGuide();
  persistStudioStats();
}
function trainingNew() {
  if(cards.length!==78)return;
  studio.requestId++;studio.busy=false;setCoachBusy(false);
  clearInterval(studio.timer);studio.timer=null;
  const filter=$('#training-suit').value;
  let pool=cards.filter(c=>{
    if(filter==='all') return true;
    if(filter==='unseen') return !studio.stats.seen[c.id];
    if(filter==='review') return studio.stats.seen[c.id]&&studio.stats.seen[c.id].due<=Date.now();
    if(filter==='major') return c.arcana==='major';
    return c.suit===filter;
  });
  if(!pool.length){
    showToast(filter==='review'?'지금 복습할 카드가 없어 전체 카드에서 뽑았어요.':filter==='unseen'?'모든 카드를 한 번씩 만나보셨네요! 전체 카드에서 뽑습니다.':'전체 카드에서 연습해요.');
    pool=cards;
  }
  studio.spread=studio.mode==='connect'?'three':'one';
  if(pool.length<SPREADS[studio.spread].positions.length){showToast('선택한 분류의 카드 수가 적어 전체 카드에서 뽑았어요.');pool=cards;}
  studio.draws=shuffleDeck(pool).slice(0,SPREADS[studio.spread].positions.length).map((c,i)=>({cardId:c.id,positionName:SPREADS[studio.spread].positions[i][1],orientation:$('#training-reversals').checked&&randomInt(2)?'reversed':'upright',revealed:true}));
  studio.index=0;studio.step=0;studio.answer='';studio.completed=false;studio.started=Date.now();
  studio.pickedSymbols=[];studio.pickedThemes=[];
  studio.hidden = studio.mode !== 'quiz';
  studio.quiz = null;
  $('#training-timer').classList.remove('time-low');
  $('#training-answer').value='';$('#training-save-status').textContent='';$('#training-complete').disabled=false;
  $('#training-timer').hidden=studio.mode!=='sprint';
  studioRender();
  if(studio.mode==='sprint'){
    $('#training-timer').textContent='60초';
    studio.timer=setInterval(()=>{if(location.hash!=='#training'){clearInterval(studio.timer);return;}const left=Math.max(0,60-Math.floor((Date.now()-studio.started)/1000));$('#training-timer').textContent=`${left}초`;$('#training-timer').classList.toggle('time-low',left<=10);if(!left){clearInterval(studio.timer);$('#training-save-status').textContent='60초가 지났어요! 자동으로 열린 정답 해설과 내 문장을 대조해 보세요.';studio.hidden=false;trainingReference();}},250);
  }
}
function confidence(kind) {
  const d=trainingCurrent();if(!d)return;
  const old=studio.stats.seen[d.cardId]||{attempts:0};studio.stats.seen[d.cardId]={attempts:old.attempts+1,due:Date.now()+(kind==='known'?2*86400000:60000),confidence:kind};
  persistStudioStats();$('#training-save-status').textContent=kind==='known'?'이틀 뒤 복습 목록에 다시 나타나요.':'1분 뒤부터 복습 목록에서 다시 볼 수 있어요.';
}
function trainingComplete() {
  if(studio.completed)return;
  if(!$('#training-answer').value.trim()){showToast('한 문장이라도 내 해석을 남겨 보세요.');$('#training-answer').focus();return;}
  studio.completed=true;studio.stats.sessions++;
  studio.draws.forEach(d=>{if(!studio.stats.seen[d.cardId])studio.stats.seen[d.cardId]={attempts:1,due:Date.now()+86400000,confidence:'practice'};});
  persistStudioStats();clearInterval(studio.timer);$('#training-complete').disabled=true;
  const record={id:crypto.randomUUID(),createdAt:new Date().toISOString(),question:$('#training-question').value.trim(),spreadKey:studio.spread,spreadId:SPREADS[studio.spread].id,useReversals:studio.draws.some(d=>d.orientation==='reversed'),practice:true,notes:$('#training-answer').value.trim(),cards:studio.draws.map((d,i)=>({...d,positionId:SPREADS[studio.spread].positions[i][0],revealed:true,explanationOpen:true}))};
  if(writeJournal([record,...readJournal()].slice(0,200)))$('#training-save-status').textContent='연습을 마쳤어요. 내 리딩을 기록에 저장했습니다.';
}
function setCoachBusy(value) {
  studio.busy=value;
  ['training-hint','training-feedback'].forEach(id=>$('#'+id).disabled=value);
  $('#coach-ask-form button').disabled=value;
  $('#coach-output').setAttribute('aria-busy',String(value));
}
function coachConnectDialog() { $('#coach-connect-status').textContent='';$('#coach-dialog').showModal();$('#coach-code').focus(); }
async function coachConnect(event) {
  event.preventDefault();const button=$('#coach-connect-form button[type="submit"]');button.disabled=true;$('#coach-connect-status').textContent='연결을 확인하고 있어요…';
  try{
    const code=$('#coach-code').value.trim();
    const r=await fetch('/api/coach',{headers:{'X-Coach-Code':code},cache:'no-store'});
    const data=await r.json();if(!r.ok)throw new Error(data.error||'코치에 연결하지 못했어요.');
    studio.code=code;$('#coach-code').value='';$('#coach-connect').textContent='AI 코치 연결됨 ✓';$('#coach-dialog').close();trainingGuide();
  }catch(e){$('#coach-connect-status').textContent=e.message;}finally{button.disabled=false;}
}
async function askCoach(action,question='') {
  if(studio.busy||!trainingCurrent())return;
  if(!studio.code){coachConnectDialog();return;}
  const answer=$('#training-answer').value.trim();
  if(action==='review'&&answer.length<10){showToast('피드백을 받을 리딩을 한 문장 이상 적어 주세요.');$('#training-answer').focus();return;}
  const requestId=++studio.requestId;setCoachBusy(true);
  $('#coach-output').innerHTML='<div class="coach-thinking"><span>✧</span><p>그림과 당신의 문장을 함께 읽고 있어요…</p></div>';
  try{
    const response=await fetch('/api/coach',{method:'POST',headers:{'Content-Type':'application/json','X-Coach-Code':studio.code},body:JSON.stringify({action,question:$('#training-question').value.trim(),answer,ask:question,step:studio.step,spread:studio.spread,focus:studio.index,cards:studio.draws.map(d=>({id:d.cardId,orientation:d.orientation}))}),signal:AbortSignal.timeout(65000)});
    const data=await response.json();if(requestId!==studio.requestId)return;
    if(!response.ok){if(response.status===401)studio.code='';throw new Error(data.error||'피드백을 불러오지 못했어요.');}
    $('#coach-state').textContent='AI 피드백';
    const list=(title,values,cls)=>values?.length?`<div class="coach-feedback-group ${cls}"><h3>${title}</h3>${values.map(s=>`<p>${esc(s)}</p>`).join('')}</div>`:'';
    $('#coach-output').innerHTML=`<p class="coach-lead">${esc(data.headline)}</p>${list('잘 연결한 점',data.strengths,'positive')}${list('다음에 보완할 점',data.improvements,'improve')}<div class="coach-rubric">${data.checks.map((v,i)=>`<span class="${esc(v)}">${esc(STEPS[i][0])}<b>${v==='present'?'✓':v==='partial'?'◐':'○'}</b></span>`).join('')}</div><div class="coach-example"><span class="mini-label">말로 읽어 보는 예시</span><p>${esc(data.example)}</p></div><div class="coach-next"><b>한 번 더 생각해 볼 질문</b><p>${esc(data.followUp)}</p></div><small class="coach-footnote">AI 피드백 · 교재와 대조하며 활용하세요.</small>`;
  }catch(e){if(requestId!==studio.requestId)return;$('#coach-output').innerHTML=`<p class="coach-error">${esc(e.name==='TimeoutError'?'응답이 늦어지고 있어요. 잠시 후 다시 시도해 주세요.':e.message)}</p><button class="button secondary" id="coach-retry" type="button">다시 시도</button>`;$('#coach-retry').onclick=()=>askCoach(action,question);}
  finally{if(requestId===studio.requestId)setCoachBusy(false);}
}
function bootExperience() {
  loadStudioStats();persistStudioStats();$('#study-card-list').innerHTML=cards.map(c=>`<option value="${esc(c.id+' '+c.nameKo)}"></option>`).join('');stageRender();$('#stage-start').disabled=false;$('#training-new').disabled=false;trainingNew();
}
function appendClueToAnswer(snippet) {
  const box = $('#training-answer');
  const cur = box.value.trim();
  box.value = cur ? `${cur} ${snippet}` : snippet;
  studio.answer = box.value;
  renderSelfCheck();
}
function initExperience() {
  initRoomGestures();
  $$('[data-training-mode]').forEach(b=>b.onclick=()=>{studio.mode=b.dataset.trainingMode;trainingNew();});
  $('#training-new').onclick=trainingNew;
  $('#training-suit').onchange=trainingNew;
  $('#training-reversals').onchange=trainingNew;
  $('#training-strip').onclick=e=>{const b=e.target.closest('[data-study-index]');if(b){studio.index=Number(b.dataset.studyIndex);studio.pickedSymbols=[];studio.pickedThemes=[];studioRender();}};
  $('#training-previous').onclick=()=>{studio.index=(studio.index-1+studio.draws.length)%studio.draws.length;studio.pickedSymbols=[];studio.pickedThemes=[];studioRender();};
  $('#training-next-card').onclick=()=>{if(studio.draws.length===1){trainingNew();return;}studio.index=(studio.index+1)%studio.draws.length;studio.pickedSymbols=[];studio.pickedThemes=[];studioRender();};
  $$('[data-confidence]').forEach(b=>b.onclick=()=>confidence(b.dataset.confidence));
  $$('[data-reference]').forEach(b=>{b.onclick=()=>{studio.reference=b.dataset.reference;studio.hidden=false;trainingReference();};b.onkeydown=e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();const all=$$('[data-reference]');const i=all.indexOf(b);const next=all[(i+(e.key==='ArrowRight'?1:2))%3];next.click();next.focus();};});
  $('#reference-toggle').onclick=()=>{studio.hidden=!studio.hidden;trainingReference();};
  if($('#training-compare'))$('#training-compare').onclick=()=>{studio.hidden=!studio.hidden;trainingReference();if(!studio.hidden)$('#reference-title').scrollIntoView({behavior:reducedMotion()?'instant':'smooth',block:'nearest'});};
  $$('[data-step]').forEach(b=>b.onclick=()=>{studio.step=Number(b.dataset.step);studioRender();});
  $$('[data-scenario]').forEach(b=>b.onclick=()=>{
    $('#training-question').value=b.dataset.scenario;
    renderSelfCheck();
  });
  $('#suit-progress-bar')?.addEventListener('click',e=>{
    const pill=e.target.closest('[data-filter-suit]');
    if(!pill)return;
    $('#training-suit').value=pill.dataset.filterSuit;
    trainingNew();
  });
  $('#symbol-chips')?.addEventListener('click',e=>{
    const btn=e.target.closest('[data-pick-symbol]');
    if(!btn)return;
    const sym=btn.dataset.pickSymbol;
    if(!studio.pickedSymbols.includes(sym))studio.pickedSymbols.push(sym);
    const d=trainingCurrent(),c=d&&cardMap.get(d.cardId);
    if(!$('#training-answer').value.trim() && c) {
      appendClueToAnswer(`${c.nameKo}의 ‘${sym}’ 장면이 먼저 눈에 들어옵니다.`);
    } else if(!$('#training-answer').value.includes(sym)) {
      appendClueToAnswer(`또한 ‘${sym}’ 모습이 보입니다.`);
    }
    studio.step=Math.max(studio.step,1);
    renderClueBuilder(c,d);renderSelfCheck();
  });
  $('#theme-chips')?.addEventListener('click',e=>{
    const btn=e.target.closest('[data-pick-theme]');
    if(!btn)return;
    const th=btn.dataset.pickTheme;
    if(!studio.pickedThemes.includes(th))studio.pickedThemes.push(th);
    const d=trainingCurrent(),c=d&&cardMap.get(d.cardId);
    if(!$('#training-answer').value.includes(th)) {
      appendClueToAnswer(`이 장면에서 ‘${th}’이라는 주제를 읽었습니다.`);
    }
    studio.step=Math.max(studio.step,2);
    renderClueBuilder(c,d);renderSelfCheck();
  });
  $('#frame-chips')?.addEventListener('click',e=>{
    const btn=e.target.closest('[data-insert-frame]');
    if(!btn||!studio.currentFrames)return;
    const frame=studio.currentFrames[Number(btn.dataset.insertFrame)];
    if(!frame)return;
    const box=$('#training-answer');
    if(studio.draws.length>1 && box.value.trim() && !frame.label.includes('전체')) {
      box.value=`${box.value.trim()}\n${frame.text}`;
    } else {
      box.value=frame.text;
    }
    studio.answer=box.value;
    studio.step=4;
    renderSelfCheck();
    box.focus();
  });
  $('#quiz-arena')?.addEventListener('click',e=>{
    const pick=e.target.closest('[data-quiz-pick]');
    if(pick && studio.quiz && !studio.quiz.answered){
      const idx=Number(pick.dataset.quizPick);
      const opt=studio.quiz.options[idx];
      studio.quiz.answered=true;
      studio.quiz.picked=idx;
      studio.quiz.wasCorrect=!!opt?.correct;
      studio.quizStreak=opt?.correct ? studio.quizStreak+1 : 0;
      const tid=studio.quiz.targetId;
      const old=studio.stats.seen[tid]||{attempts:0};
      studio.stats.seen[tid]={attempts:old.attempts+1,due:Date.now()+(opt?.correct?2*86400000:60000),confidence:opt?.correct?'known':'again'};
      studio.hidden=false;
      renderQuiz();trainingReference();renderSuitProgress();persistStudioStats();
    }
  });
  if($('#quiz-next'))$('#quiz-next').onclick=()=>trainingNew();
  $('#training-answer').oninput=e=>{studio.answer=e.target.value;renderSelfCheck();};
  $('#training-question').oninput=()=>renderSelfCheck();
  $('#training-pick').oninput=e=>{const value=e.target.value.trim();const c=cards.find(c=>c.nameKo===value||c.id===value.toUpperCase()||`${c.id} ${c.nameKo}`===value);if(!c)return;if(studio.draws.some((d,i)=>i!==studio.index&&d.cardId===c.id)){showToast('이미 이 배열에 있는 카드예요.');return;}studio.draws[studio.index].cardId=c.id;studio.completed=false;studio.pickedSymbols=[];studio.pickedThemes=[];studio.quiz=null;$('#training-complete').disabled=false;studioRender();e.target.value='';};
  $('#training-complete').onclick=trainingComplete;$('#training-hint').onclick=()=>askCoach('hint');$('#training-feedback').onclick=()=>askCoach('review');
  $('#coach-connect').onclick=coachConnectDialog;$('#coach-connect-form').onsubmit=coachConnect;$('#coach-cancel').onclick=()=>$('#coach-dialog').close();
  $('#coach-ask-form').onsubmit=e=>{e.preventDefault();const q=$('#coach-ask').value.trim();if(q)askCoach('ask',q);};
  window.addEventListener('cardroom:ready',bootExperience,{once:true});
  window.addEventListener('cardroom:route',e=>{if(e.detail!=='training'){clearInterval(studio.timer);studio.timer=null;}if(e.detail==='stage')stageRender();else roomStopShuffle();});
  if(cards.length===78)bootExperience();
}
initExperience();
