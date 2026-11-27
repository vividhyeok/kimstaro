'use strict';

const STUDIO_KEY = 'cardroom.studio.v1';
const STEPS = [
  ['관찰', '눈에 보이는 인물·물건·행동을 두 가지 말해 보세요. 해석은 잠시 뒤에요.'],
  ['주제', '그 장면에서 읽을 수 있는 주제 한두 개를 골라 보세요. 의미를 전부 나열하지 않아도 됩니다.'],
  ['자리', '이 카드는 어느 자리인가요? 같은 카드도 상황·장애물·조언에서 다르게 읽습니다.'],
  ['연결', '그 주제를 현재 질문과 연결해 보세요. 아는 사실과 아직 확인할 추측을 구분해요.'],
  ['행동', '상대가 확인할 질문 하나와 작게 시도할 행동 하나로 마무리해 보세요.']
];
const stage = { spread:'three', phase:'idle', deck:[], picked:[], sound:false, motion:'cinematic', busy:false, timer:null, gesture:null, audio:null, token:0 };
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
  node.innerHTML=`<span>${Array.from(text).map((ch,i)=>`<i style="--letter:${i}">${ch===' '?'&nbsp;':esc(ch)}</i>`).join('')}</span>`;
  node.classList.remove('play'); void node.offsetWidth; node.classList.add('play');
  clearTimeout(stage.timer);stage.timer=setTimeout(()=>node.classList.remove('play'),1900);
  $('#stage-prompt').textContent=text;
}
function stageRender() {
  const total=SPREADS[stage.spread].positions.length;
  $('#stage-arena').dataset.phase=stage.phase;
  $('#stage-arena').dataset.motion=stage.motion;
  $('#stage-selection').innerHTML=Array.from({length:total},(_,i)=>`<span class="ritual-dot ${i<stage.picked.length?'filled':''}" aria-hidden="true"></span>`).join('');
  $('#stage-selection').setAttribute('aria-label',`${total}장 중 ${stage.picked.length}장`);
  const newMarkup=`<div class="ritual-deck ${stage.phase==='shuffling'?'shuffling':''} ${stage.picked.length===total?'empty-deck':''}" aria-hidden="true">${Array.from({length:7},(_,i)=>`<span class="deck-layer" style="--layer:${i}">${cardBack()}</span>`).join('')}</div><div class="ritual-spread ${stage.spread==='celtic'?'ten':''}">${stage.picked.map((d,i)=>{const c=cardMap.get(d.cardId);return `<button class="ritual-card ${d.revealed?'revealed':''}" style="--deal:${i}" data-ritual-card="${i}" aria-label="${i+1}번 ${esc(SPREADS[stage.spread].positions[i][1])}, ${d.revealed?esc(c.nameKo)+' '+(d.orientation==='reversed'?'역방향':'정방향'):'카드 펼치기'}"><span class="ritual-card-flipper"><span class="ritual-card-back">${cardBack()}</span><span class="ritual-card-face"><img src="${esc(c.image)}" alt="" class="${d.orientation==='reversed'?'reversed':''}"></span></span><span class="ritual-card-name">${d.revealed?esc(c.nameKo):''}<small>${d.revealed?(d.orientation==='reversed'?'↓':'↑')+' '+esc(SPREADS[stage.spread].positions[i][1]):''}</small></span></button>`;}).join('')}</div>`;
  const existingSpread=$('#stage-content .ritual-spread');
  if(stage.phase==='dealing' && existingSpread && existingSpread.children.length===stage.picked.length-1){
    const template=document.createElement('template');template.innerHTML=newMarkup;
    existingSpread.append(template.content.querySelector('.ritual-spread').lastElementChild);
  }else $('#stage-content').innerHTML=newMarkup;
  $('#stage-to-training').hidden=stage.picked.length!==total;
  $('#stage-reset').hidden=stage.picked.length!==total;
  $('#stage-start').disabled=stage.busy || cards.length!==78;
  $('#stage-controls').classList.toggle('is-locked',stage.busy);
}
async function stageShuffle() {
  if(stage.busy || cards.length!==78) return;
  const token=++stage.token;
  stage.busy=true;stage.phase='shuffling';stage.picked=[];stage.deck=shuffleDeck(cards);
  stageRender();stageAnnouncement('SHUFFLE');stageSound(-5);
  await pause(stage.motion==='crisp'?360:stage.motion==='calm'?650:1100);
  if(token!==stage.token)return;
  stage.phase='ready';stage.busy=false;stageRender();
}
async function stageDraw() {
  if(stage.busy || cards.length!==78)return;
  const total=SPREADS[stage.spread].positions.length;
  if(stage.picked.length>=total)return;
  if(!stage.deck.length) stage.deck=shuffleDeck(cards);
  const token=stage.token;
  stage.busy=true;
  const c=stage.deck[stage.picked.length];
  const draw={cardId:c.id,orientation:$('#stage-reversals').checked&&randomInt(2)?'reversed':'upright',revealed:false};
  stage.picked.push(draw);stage.phase='dealing';stageRender();
  const names=['첫 번째 카드','두 번째 카드','세 번째 카드'];
  stageAnnouncement(names[stage.picked.length-1]||`${stage.picked.length}번째 카드`);
  stageSound(stage.picked.length*2);
  await pause(stage.motion==='crisp'?160:420);
  if(token!==stage.token)return;
  draw.revealed=true;
  const button=$(`[data-ritual-card="${stage.picked.length-1}"]`);
  button?.classList.add('revealed');
  if(button){button.querySelector('.ritual-card-name').innerHTML=`${esc(c.nameKo)}<small>${draw.orientation==='reversed'?'↓':'↑'} ${esc(SPREADS[stage.spread].positions[stage.picked.length-1][1])}</small>`;button.setAttribute('aria-label',`${stage.picked.length}번 ${c.nameKo} ${draw.orientation==='reversed'?'역방향':'정방향'}`);}
  await pause(stage.motion==='crisp'?220:530);
  if(token!==stage.token)return;
  stage.busy=false;stage.phase=stage.picked.length===total?'complete':'ready';
  $('#stage-arena').dataset.phase=stage.phase;
  $('#stage-controls').classList.remove('is-locked');$('#stage-start').disabled=false;
  $('#stage-to-training').hidden=stage.phase!=='complete';$('#stage-reset').hidden=stage.phase!=='complete';
  $('#stage-content .ritual-deck')?.classList.toggle('empty-deck',stage.phase==='complete');
  if(stage.phase==='complete') $('#stage-gesture-hint').classList.add('quiet-hint');
}
function stagePointerDown(event) {
  if(event.pointerType==='mouse'&&event.button!==0)return;
  if(stage.busy)return;
  stage.gesture={id:event.pointerId,x:event.clientX,y:event.clientY};
  $('#stage-arena').setPointerCapture(event.pointerId);
}
function stagePointerMove(event) {
  const g=stage.gesture;if(!g||g.id!==event.pointerId)return;
  const dx=event.clientX-g.x,dy=event.clientY-g.y;
  const deck=$('.ritual-deck');
  if(deck)deck.style.setProperty('--drag-x',`${Math.max(-60,Math.min(60,dx*.22))}px`);
  if(deck)deck.style.setProperty('--drag-y',`${Math.max(-55,Math.min(25,dy*.22))}px`);
}
function stagePointerUp(event) {
  const g=stage.gesture;if(!g||g.id!==event.pointerId)return;
  stage.gesture=null;
  const dx=event.clientX-g.x,dy=event.clientY-g.y;
  $('.ritual-deck')?.style.removeProperty('--drag-x');$('.ritual-deck')?.style.removeProperty('--drag-y');
  if(Math.abs(dx)>65 && Math.abs(dx)>Math.abs(dy)*1.2)stageShuffle();
  else if(dy < -60 && Math.abs(dy)>Math.abs(dx)*1.1)stageDraw();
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
  $('#stage-start').onclick=stageShuffle;$('#stage-reset').onclick=stageShuffle;$('#stage-reveal').onclick=stageDraw;
  $('#stage-to-training').onclick=stageToTraining;
  const arena=$('#stage-arena');arena.addEventListener('pointerdown',stagePointerDown);arena.addEventListener('pointermove',stagePointerMove);arena.addEventListener('pointerup',stagePointerUp);arena.addEventListener('pointercancel',()=>{stage.gesture=null;$('.ritual-deck')?.style.removeProperty('--drag-x');$('.ritual-deck')?.style.removeProperty('--drag-y');});
  arena.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','ArrowUp',' '].includes(e.key)){e.preventDefault();if(e.key==='ArrowLeft'||e.key==='ArrowRight')stageShuffle();else stageDraw();}});
  let lastWheel=0;
  arena.addEventListener('wheel',e=>{e.preventDefault();if(Date.now()-lastWheel<1500||stage.busy)return;if(Math.abs(e.deltaX)>40&&Math.abs(e.deltaX)>Math.abs(e.deltaY)){lastWheel=Date.now();stageShuffle();}else if(Math.abs(e.deltaY)>45){lastWheel=Date.now();stageDraw();}},{passive:false});
  $('#stage-content').addEventListener('click',e=>{const b=e.target.closest('[data-ritual-card]');if(b&&stage.picked[Number(b.dataset.ritualCard)]?.revealed){b.classList.toggle('spotlight');}});
  $$('[data-stage-spread]').forEach(b=>b.onclick=()=>{if(stage.busy)return;stage.spread=b.dataset.stageSpread;stage.token++;stage.deck=[];stage.picked=[];stage.phase='idle';$$('[data-stage-spread]').forEach(item=>item.setAttribute('aria-pressed',String(item===b)));stageRender();});
  $('#stage-motion').onchange=e=>{stage.motion=e.target.value;$('#stage-arena').dataset.motion=stage.motion;};
  $('#stage-sound').onclick=()=>{stage.sound=!stage.sound;$('#stage-sound').textContent=stage.sound?'♪':'♩';$('#stage-sound').setAttribute('aria-pressed',String(stage.sound));$('#stage-sound').setAttribute('aria-label',stage.sound?'효과음 끄기':'효과음 켜기');stageSound();};
  $('#stage-fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{showToast('이 브라우저에서는 전체 화면을 지원하지 않아요.');}};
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
  window.addEventListener('cardroom:route',e=>{if(e.detail!=='training'){clearInterval(studio.timer);studio.timer=null;}if(e.detail==='stage')stageRender();});
  if(cards.length===78)bootExperience();
}
initExperience();
