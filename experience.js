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
const studio = { mode:'guided', spread:'one', draws:[], index:0, step:0, reference:'quick', hidden:false, answer:'', code:'', busy:false, requestId:0, completed:false, started:0, timer:null, stats:{seen:{},sessions:0} };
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
  stage.inspection=true;stage.readerIndex=Math.max(0,Math.min(index,stage.picked.length-1));
  const reader=$('#room-reader');
  reader.innerHTML=stage.picked.map((d,i)=>`<article class="reader-page" aria-label="${i+1}번 ${esc(cardMap.get(d.cardId).nameKo)}">${roomFace(d,i,true)}</article>`).join('');
  reader.hidden=false;$('#stage-arena').hidden=true;
  reader.scrollLeft=reader.clientWidth*stage.readerIndex;
  reader.focus({preventScroll:true});
  if(!reducedMotion())reader.animate([{opacity:0,transform:'translateY(55px)'},{opacity:1,transform:'translateY(0)'}],{duration:330,easing:'ease-out'});
}
function roomCloseReader() {
  stage.inspection=false;$('#room-reader').hidden=true;$('#stage-arena').hidden=false;$('#stage-arena').focus({preventScroll:true});
}
function roomReaderNext(delta) {
  const reader=$('#room-reader');
  stage.readerIndex=Math.max(0,Math.min(stage.picked.length-1,stage.readerIndex+delta));
  reader.scrollTo({left:reader.clientWidth*stage.readerIndex,behavior:reducedMotion()?'instant':'smooth'});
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
  reader.addEventListener('pointerdown',e=>{if(!e.isPrimary)return;const now=performance.now();pan={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,t0:now,lastT:now,vx:0,vy:0,axis:null,left:reader.scrollLeft};reader.setPointerCapture(e.pointerId);reader.style.scrollSnapType='none';});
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
    if(pan.axis==='x')reader.scrollLeft=pan.left-dx;
  });
  const endPan=e=>{
    if(!pan||pan.id!==e.pointerId)return;
    const dx=e.clientX-pan.x,dy=e.clientY-pan.y;
    const elapsed=Math.max(16,performance.now()-pan.t0);
    const vx=Math.abs(pan.vx)>Math.abs(dx/elapsed)?pan.vx:dx/elapsed;
    const vy=Math.abs(pan.vy)>Math.abs(dy/elapsed)?pan.vy:dy/elapsed;
    const axis=pan.axis;
    reader.style.scrollSnapType='';pan=null;
    if(axis!=='x' && dy>42 && dy>Math.abs(dx) && (dy>55 || vy>0.35)){roomCloseReader();return;}
    if(axis!=='y' && (Math.abs(dx)>32 || (Math.abs(dx)>14 && Math.abs(vx)>0.28)))roomReaderNext(dx<0?1:-1);
    else roomReaderNext(0);
  };
  reader.addEventListener('pointerup',endPan);reader.addEventListener('pointercancel',()=>{pan=null;reader.style.scrollSnapType='';roomReaderNext(0);});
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

function stageToTraining() {
  studio.requestId++;studio.busy=false;
  studio.mode=stage.spread==='three'?'connect':'guided';studio.spread=stage.spread;
  studio.draws=stage.picked.map((d,i)=>({...d,positionName:SPREADS[stage.spread].positions[i][1]}));studio.index=0;studio.answer='';studio.completed=false;
  $('#training-answer').value='';studio.hidden=false;studioRender();location.hash='training';
}
function trainingCurrent(){return studio.draws[studio.index];}
function trainingGuide() {
  const d=trainingCurrent(),c=d&&cardMap.get(d.cardId);if(!c)return;
  $('#coach-state').textContent=studio.code?'AI 연결됨':'학습 가이드';
  $('#coach-output').innerHTML=`<p class="coach-lead">${esc(STEPS[studio.step][1])}</p><div class="coach-guidance"><span class="mini-label">이번 자리에서 읽는 법</span><p><b>${esc(d.positionName)}</b> 자리는 ${d.positionName==='장애물'?'진행을 어렵게 하는 작동 방식':d.positionName==='조언'?'내가 시도할 태도나 행동':'질문에서 살펴볼 현재의 주제'}에 초점을 맞춰요.</p></div><div class="coach-example"><span class="mini-label">말문을 여는 틀</span><p>“${esc(c.nameKo)}의 ___ 장면에서 ___라는 주제를 읽었어요. 이 자리는 ${esc(d.positionName)}이므로, 질문에서는 ___를 살펴볼 수 있어요.”</p></div><p class="coach-footnote">정답 문장 하나를 외우기보다, 그림의 근거와 질문을 연결해 보세요.</p>`;
}
function trainingReference() {
  const d=trainingCurrent(),c=d&&cardMap.get(d.cardId);if(!c)return;
  const orientation=d.orientation==='reversed'?'역방향':'정방향';
  $('#reference-body').hidden=studio.hidden;$('#reference-hidden-note').hidden=!studio.hidden;
  $('#reference-toggle').textContent=studio.hidden?'해설 열기 ＋':'해설 가리기 −';$('#reference-toggle').setAttribute('aria-expanded',String(!studio.hidden));
  $$('[data-reference]').forEach(b=>{const active=b.dataset.reference===studio.reference;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;});
  $('#reference-content').setAttribute('aria-labelledby',`ref-tab-${studio.reference}`);
  if(studio.reference==='quick')$('#reference-content').innerHTML=`<p class="reference-orientation">${orientation} · ${esc(d.positionName)}</p><p class="reference-meaning">${esc(d.orientation==='reversed'?c.reversed:c.upright)}</p><div class="reference-question"><span>질문으로 잇기</span><p>${esc(c.question)}</p></div>`;
  else if(studio.reference==='meaning')$('#reference-content').innerHTML=`<div class="reference-pair"><div class="${d.orientation==='upright'?'current':''}"><h3>↑ 정방향</h3><p>${esc(c.upright)}</p></div><div class="${d.orientation==='reversed'?'current':''}"><h3>↓ 역방향</h3><p>${esc(c.reversed)}</p></div></div>`;
  else $('#reference-content').innerHTML=`<p class="reference-meaning">${esc(c.symbols)}</p><details class="original-comparison"><summary>RWS 재현 도판과 비교</summary><div><img src="${esc(c.originalImage)}" alt="${esc(c.nameKo)} RWS 재현 도판"><p>${esc(c.illustrationNote)}</p></div></details>`;
}
function studioRender() {
  if(studio.busy){studio.requestId++;setCoachBusy(false);}
  const d=trainingCurrent(),c=d&&cardMap.get(d.cardId);if(!c)return;
  $('#training-position').textContent=d.positionName;
  $('#training-number').textContent=`${String(studio.index+1).padStart(2,'0')} / ${String(studio.draws.length).padStart(2,'0')}`;
  $('#training-card').innerHTML=`<img src="${esc(c.image)}" alt="${esc(c.nameKo)} ${d.orientation==='reversed'?'역방향':'정방향'}" class="${d.orientation==='reversed'?'reversed':''}"><h2>${esc(c.nameKo)}</h2><p>${esc(c.nameEn)} <span>${d.orientation==='reversed'?'↓ 역방향':'↑ 정방향'}</span></p>`;
  $('#training-strip').innerHTML=studio.draws.length>1?studio.draws.map((draw,i)=>`<button type="button" data-study-index="${i}" aria-pressed="${i===studio.index}" aria-label="${i+1}번 ${esc(draw.positionName)}, ${esc(cardMap.get(draw.cardId).nameKo)}"><img src="${esc(cardMap.get(draw.cardId).image)}" alt="" class="${draw.orientation==='reversed'?'reversed':''}"><span>${esc(draw.positionName)}</span></button>`).join(''):'';
  $('#training-previous').disabled=studio.draws.length<2;$('#training-next-card').disabled=false;
  $('#training-mode-badge').textContent=studio.mode==='sprint'?'60초 실전':studio.draws.length>1?'여러 장 연결':'한 장 익히기';
  $$('[data-training-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.trainingMode===studio.mode)));
  $$('[data-step]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.step)===studio.step)));
  $('#step-instruction').textContent=STEPS[studio.step][1];
  $('#training-caption').textContent=studio.draws.length>1?'다른 카드를 눌러 같은 자리에서 비교해 보세요.':'그림에서 단서 두 가지를 찾아보세요.';
  trainingReference();trainingGuide();persistStudioStats();
}
function trainingNew() {
  if(cards.length!==78)return;
  studio.requestId++;studio.busy=false;setCoachBusy(false);
  clearInterval(studio.timer);studio.timer=null;
  const filter=$('#training-suit').value;
  let pool=cards.filter(c=>filter==='all'||filter==='review'?(filter==='all'||(studio.stats.seen[c.id]&&studio.stats.seen[c.id].due<=Date.now())):filter==='major'?c.arcana==='major':c.suit===filter);
  if(!pool.length){showToast('지금 복습할 카드가 없어 전체 카드에서 연습해요.');pool=cards;}
  studio.spread=studio.mode==='connect'?'three':'one';
  if(pool.length<SPREADS[studio.spread].positions.length){showToast('카드 수가 적어 전체 카드에서 세 장을 뽑았어요.');pool=cards;}
  studio.draws=shuffleDeck(pool).slice(0,SPREADS[studio.spread].positions.length).map((c,i)=>({cardId:c.id,positionName:SPREADS[studio.spread].positions[i][1],orientation:$('#training-reversals').checked&&randomInt(2)?'reversed':'upright',revealed:true}));
  studio.index=0;studio.step=0;studio.answer='';studio.completed=false;studio.started=Date.now();studio.hidden=studio.mode==='sprint';
  $('#training-timer').classList.remove('time-low');
  $('#training-answer').value='';$('#training-save-status').textContent='';$('#training-complete').disabled=false;
  $('#training-timer').hidden=studio.mode!=='sprint';
  studioRender();
  if(studio.mode==='sprint'){
    $('#training-timer').textContent='60초';
    studio.timer=setInterval(()=>{if(location.hash!=='#training'){clearInterval(studio.timer);return;}const left=Math.max(0,60-Math.floor((Date.now()-studio.started)/1000));$('#training-timer').textContent=`${left}초`;$('#training-timer').classList.toggle('time-low',left<=10);if(!left){clearInterval(studio.timer);$('#training-save-status').textContent='60초가 지났어요. 작성한 문장을 읽고 해설과 비교해 보세요.';studio.hidden=false;trainingReference();}},250);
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
function initExperience() {
  initRoomGestures();
  $$('[data-training-mode]').forEach(b=>b.onclick=()=>{studio.mode=b.dataset.trainingMode;trainingNew();});$('#training-new').onclick=trainingNew;
  $('#training-strip').onclick=e=>{const b=e.target.closest('[data-study-index]');if(b){studio.index=Number(b.dataset.studyIndex);studioRender();}};
  $('#training-previous').onclick=()=>{studio.index=(studio.index-1+studio.draws.length)%studio.draws.length;studioRender();};$('#training-next-card').onclick=()=>{if(studio.draws.length===1){trainingNew();return;}studio.index=(studio.index+1)%studio.draws.length;studioRender();};
  $$('[data-confidence]').forEach(b=>b.onclick=()=>confidence(b.dataset.confidence));
  $$('[data-reference]').forEach(b=>{b.onclick=()=>{studio.reference=b.dataset.reference;trainingReference();};b.onkeydown=e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();const all=$$('[data-reference]');const i=all.indexOf(b);const next=all[(i+(e.key==='ArrowRight'?1:2))%3];next.click();next.focus();};});
  $('#reference-toggle').onclick=()=>{studio.hidden=!studio.hidden;trainingReference();};
  $$('[data-step]').forEach(b=>b.onclick=()=>{studio.step=Number(b.dataset.step);studioRender();});
  $('#training-answer').oninput=e=>{studio.answer=e.target.value;};
  $('#training-pick').oninput=e=>{const value=e.target.value.trim();const c=cards.find(c=>c.nameKo===value||c.id===value.toUpperCase()||`${c.id} ${c.nameKo}`===value);if(!c)return;if(studio.draws.some((d,i)=>i!==studio.index&&d.cardId===c.id)){showToast('이미 이 배열에 있는 카드예요.');return;}studio.draws[studio.index].cardId=c.id;studio.completed=false;$('#training-complete').disabled=false;studioRender();e.target.value='';};
  $('#training-complete').onclick=trainingComplete;$('#training-hint').onclick=()=>askCoach('hint');$('#training-feedback').onclick=()=>askCoach('review');
  $('#coach-connect').onclick=coachConnectDialog;$('#coach-connect-form').onsubmit=coachConnect;$('#coach-cancel').onclick=()=>$('#coach-dialog').close();
  $('#coach-ask-form').onsubmit=e=>{e.preventDefault();const q=$('#coach-ask').value.trim();if(q)askCoach('ask',q);};
  window.addEventListener('cardroom:ready',bootExperience,{once:true});
  window.addEventListener('cardroom:route',e=>{if(e.detail!=='training'){clearInterval(studio.timer);studio.timer=null;}if(e.detail==='stage')stageRender();else roomStopShuffle();});
  if(cards.length===78)bootExperience();
}
initExperience();
