'use strict';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const STORAGE_KEY = 'cardroom.readings.v1';
const SUITS = { wands: '완드', cups: '컵', swords: '소드', pentacles: '펜타클' };
const SPREADS = {
  one: { id: 'one_focus_v1', name: '한 장 · 지금의 초점', description: '한 장의 그림에서 지금 질문에 연결되는 태도나 주제를 살펴봐요.', positions: [['focus', '지금의 초점']] },
  three: { id: 'three_situation_v1', name: '세 장 · 상황 / 장애물 / 조언', description: '상황을 보고, 진행을 어렵게 하는 요인을 살핀 뒤, 내가 시도할 태도와 행동을 연결해요.', positions: [['situation', '현재 상황'], ['challenge', '장애물'], ['advice', '조언']] },
  celtic: { id: 'celtic_rws_app_v1', name: '켈틱 크로스 · 열 장', description: '대표 카드를 생략한 앱용 변형이에요. 읽기 편하도록 번호 순서로 보여 드립니다. 2번의 가로 배치와 카드의 정·역방향은 별개예요. 10번은 확정된 미래가 아닌 조건부 흐름으로 읽어요.', positions: [['current', '현재'], ['challenge', '장애물'], ['goal', '지향'], ['foundation', '기반'], ['past', '지나온 영향'], ['next', '다가오는 영향'], ['self', '나의 태도'], ['environment', '환경'], ['hopes', '희망·두려움'], ['trajectory', '조건부 흐름']] }
};
let cards = [];
let cardMap = new Map();
let activeFilter = 'all';
let currentDraw = null;
let toastTimer;
let dialogTrigger;

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function textValue(value) {
  if (Array.isArray(value)) return value.map(textValue).filter(Boolean).join(' · ');
  if (value && typeof value === 'object') return Object.values(value).map(textValue).filter(Boolean).join(' · ');
  return String(value ?? '');
}
function safePath(value) {
  const path = String(value || '');
  if (/^(?:https?:)?\/\//i.test(path) || /^(?:javascript|data):/i.test(path)) return '';
  return path;
}
function normalizeCard(card) {
  const suitAlias = { W: 'wands', C: 'cups', S: 'swords', P: 'pentacles', wand: 'wands', cup: 'cups', sword: 'swords', pentacle: 'pentacles' };
  const suit = suitAlias[card.suit] || card.suit || null;
  return { ...card, id: String(card.id), nameKo: card.nameKo || card.name_ko || String(card.id), nameEn: card.nameEn || card.name_en || '', arcana: card.arcana || (String(card.id).startsWith('M') ? 'major' : 'minor'), suit, symbols: textValue(card.symbols), upright: textValue(card.upright), reversed: textValue(card.reversed), question: textValue(card.question), image: safePath(card.image || `assets/cards/${card.id}.png`), originalImage: safePath(card.originalImage), illustrationNote: textValue(card.illustrationNote) };
}
function randomInt(bound) {
  if (!Number.isSafeInteger(bound) || bound < 1 || bound > 0x100000000) throw new RangeError('잘못된 추출 범위입니다.');
  if (!globalThis.crypto?.getRandomValues) throw new Error('안전한 무작위 추출을 사용할 수 없어요. HTTPS 주소에서 다시 열어 주세요.');
  const limit = Math.floor(0x100000000 / bound) * bound;
  const words = new Uint32Array(1);
  do { crypto.getRandomValues(words); } while (words[0] >= limit);
  return words[0] % bound;
}
function shuffleDeck(source) {
  const result = source.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3500);
}
function route() {
  const requested = location.hash.slice(1).split('?')[0] || 'stage';
  const target = ['stage', 'training', 'draw', 'library', 'learn', 'journal'].includes(requested) ? requested : 'stage';
  $$('.view').forEach(view => { const active = view.id === `view-${target}`; view.hidden = !active; view.classList.toggle('active', active); });
  $$('[data-route]').forEach(link => { if (link.dataset.route === target) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current'); });
  document.body.classList.toggle('stage-mode', target === 'stage');
  window.dispatchEvent(new CustomEvent('cardroom:route', {detail: target}));
  if (target === 'journal') renderJournal();
  if (target === 'library') renderLibrary();
  window.scrollTo({ top: 0, behavior: 'instant' });
}
function bindImageFallback(root = document) {
  $$('img[data-fallback]', root).forEach(img => {
    img.addEventListener('error', () => {
      img.hidden = true;
      const fallback = document.createElement('span');
      fallback.className = 'library-fallback';
      fallback.textContent = '✳';
      fallback.setAttribute('aria-label', '카드 이미지를 불러오지 못했어요');
      img.after(fallback);
    }, { once: true });
  });
}
function installHeroImages() {
  [['hero-left', 'M02'], ['hero-center', 'M17'], ['hero-right', 'M00']].forEach(([elementId, cardId]) => {
    const img = document.getElementById(elementId);
    const card = cardMap.get(cardId);
    if (!card) return;
    img.addEventListener('load', () => { img.hidden = false; }, { once: true });
    img.src = card.image;
  });
}

function startReading(event) {
  event.preventDefault();
  if (cards.length !== 78) { showToast('카드 자료를 모두 불러온 뒤 다시 시도해 주세요.'); return; }
  const spreadKey = $('input[name="spread"]:checked').value;
  const spread = SPREADS[spreadKey];
  const useReversals = $('#use-reversals').checked;
  try {
    currentDraw = {
      id: crypto.randomUUID ? crypto.randomUUID() : `reading-${Date.now()}-${randomInt(1000000)}`,
      createdAt: new Date().toISOString(),
      question: $('#question').value.trim() || '지금 내가 주목할 태도나 주제는 무엇인가?',
      spreadKey,
      spreadId: spread.id,
      useReversals,
      practice: $('#practice-mode').checked,
      notes: '',
      cards: shuffleDeck(cards).slice(0, spread.positions.length).map((card, index) => ({ cardId: card.id, positionId: spread.positions[index][0], positionName: spread.positions[index][1], orientation: useReversals && randomInt(2) === 1 ? 'reversed' : 'upright', revealed: false, explanationOpen: !$('#practice-mode').checked }))
    };
    $('#reading-notes').value = '';
    $('#save-status').textContent = '';
    renderReading();
    $('#reading-stage').hidden = false;
    $('#reading-stage').scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
    $('#reading-stage').focus({ preventScroll: true });
  } catch (error) { showToast(error.message); }
}
function renderReading() {
  if (!currentDraw) return;
  const spread = SPREADS[currentDraw.spreadKey];
  $('#reading-heading').textContent = spread.name;
  $('#reading-question').textContent = currentDraw.question;
  $('#spread-description').textContent = spread.description;
  const container = $('#drawn-cards');
  container.className = `drawn-cards ${currentDraw.spreadKey === 'one' ? 'single' : currentDraw.spreadKey === 'celtic' ? 'celtic' : ''}`;
  container.innerHTML = currentDraw.cards.map((draw, index) => {
    const card = cardMap.get(draw.cardId);
    const reversed = draw.orientation === 'reversed';
    const horizontal = currentDraw.spreadKey === 'celtic' && index === 1;
    const orientation = reversed ? '역방향' : '정방향';
    const meaning = reversed ? card.reversed : card.upright;
    const art = draw.revealed ? `<div class="card-art${reversed ? ' reversed' : ''}${horizontal ? ' horizontal' : ''}"><img src="${escapeHTML(card.image)}" alt="${escapeHTML(card.nameKo)} ${orientation}" data-fallback></div>` : '<div class="card-art"><div class="card-back"><span class="card-back-symbol" aria-hidden="true">✳</span><span class="reveal-hint">눌러서 펼치기</span></div></div>';
    return `<article class="drawn-card"><p class="position-label"><b>${index + 1}</b>${escapeHTML(draw.positionName)}</p><button class="card-reveal" type="button" data-reveal="${index}" aria-label="${index + 1}번 ${escapeHTML(draw.positionName)} ${draw.revealed ? `${escapeHTML(card.nameKo)} ${orientation}, 상세 해설 보기` : '카드 펼치기'}">${art}</button>${draw.revealed ? `<h3 class="card-name">${escapeHTML(card.nameKo)}</h3><p class="card-subtitle">${escapeHTML(card.nameEn)}<span class="orientation-tag${reversed ? ' reverse' : ''}">${orientation}</span></p><button type="button" class="explanation-toggle" data-explanation="${index}" aria-expanded="${draw.explanationOpen}" aria-controls="explanation-${index}">${draw.explanationOpen ? '해설 접기 −' : '내 해석 뒤, 해설 보기 ＋'}</button><div id="explanation-${index}" class="card-explanation" ${draw.explanationOpen ? '' : 'hidden'}><h4>그림의 단서</h4><p>${escapeHTML(card.symbols)}</p><h4>${orientation}에서 살필 것</h4><p>${escapeHTML(meaning)}</p><h4>질문으로 연결하기</h4><p>${escapeHTML(card.question)}</p><button type="button" class="card-detail-link" data-detail="${escapeHTML(card.id)}">정·역방향 전체 해설 ↗</button></div>` : '<h3 class="card-name">아직 펼치지 않은 카드</h3><p class="card-subtitle">그림을 보기 전, 질문을 떠올려요.</p>'}</article>`;
  }).join('');
  $('#reveal-all').hidden = currentDraw.cards.every(card => card.revealed);
  bindImageFallback(container);
}
function onDrawnCardsClick(event) {
  const reveal = event.target.closest('[data-reveal]');
  if (reveal) {
    const index = Number(reveal.dataset.reveal);
    const draw = currentDraw.cards[index];
    if (draw.revealed) { openCard(draw.cardId, reveal); return; }
    draw.revealed = true;
    renderReading();
    $(`[data-reveal="${index}"]`).focus({ preventScroll: true });
  }
  const explanation = event.target.closest('[data-explanation]');
  if (explanation) {
    const index = Number(explanation.dataset.explanation);
    currentDraw.cards[index].explanationOpen = !currentDraw.cards[index].explanationOpen;
    renderReading();
    $(`[data-explanation="${index}"]`).focus({ preventScroll: true });
  }
  const detail = event.target.closest('[data-detail]');
  if (detail) openCard(detail.dataset.detail, detail);
}

function renderLibrary() {
  const query = $('#card-search').value.trim().toLocaleLowerCase();
  const filtered = cards.filter(card => {
    const matchesFilter = activeFilter === 'all' || (activeFilter === 'major' ? card.arcana === 'major' : card.suit === activeFilter);
    const haystack = `${card.nameKo} ${card.nameEn} ${card.id} ${card.symbols} ${card.upright} ${card.reversed}`.toLocaleLowerCase();
    return matchesFilter && (!query || haystack.includes(query));
  });
  $('#library-count').textContent = `${filtered.length}장의 카드`;
  $('#library-empty').hidden = filtered.length !== 0;
  $('#card-library').innerHTML = filtered.map(card => `<button class="library-card" type="button" data-card="${escapeHTML(card.id)}" aria-label="${escapeHTML(card.nameKo)} 해설 보기"><span class="library-image"><img src="${escapeHTML(card.image)}" alt="" loading="lazy" decoding="async" data-fallback></span><strong>${escapeHTML(card.nameKo)}</strong><small>${escapeHTML(card.nameEn)}</small></button>`).join('');
  bindImageFallback($('#card-library'));
}
function openCard(id, trigger) {
  const card = cardMap.get(id);
  if (!card) return;
  dialogTrigger = trigger || document.activeElement;
  const category = card.arcana === 'major' ? 'MAJOR ARCANA / 메이저 아르카나' : `${String(card.suit || '').toUpperCase()} / ${SUITS[card.suit] || '마이너 아르카나'}`;
  const note = card.illustrationNote || 'RWS 상징을 재해석한 학습용 AI 일러스트입니다. 원본 도판과 세부 표현이 다를 수 있어요.';
  $('#dialog-content').innerHTML = `<div class="dialog-layout"><div class="dialog-art"><img src="${escapeHTML(card.image)}" alt="${escapeHTML(card.nameKo)} 카드 일러스트" data-fallback><small>${escapeHTML(note)}</small>${card.originalImage ? `<a class="original-link" href="${escapeHTML(card.originalImage)}" target="_blank" rel="noopener">참고 원본 도판 열기 ↗</a>` : ''}</div><div class="dialog-info"><p class="eyebrow">${escapeHTML(category)}</p><h2 id="dialog-title">${escapeHTML(card.nameKo)}</h2><p class="dialog-en">${escapeHTML(card.nameEn)}</p><div class="meaning-block"><h3>그림과 상징</h3><p>${escapeHTML(card.symbols)}</p></div><div class="meaning-block"><h3>↑ 정방향</h3><p>${escapeHTML(card.upright)}</p></div><div class="meaning-block"><h3>↓ 역방향</h3><p>${escapeHTML(card.reversed)}</p></div><div class="question-block"><strong>직접 읽어 볼 질문</strong><br>${escapeHTML(card.question)}</div><p class="fine-print">위 의미는 현대 RWS 학습용 종합입니다. 질문과 자리에서 맞는 의미를 골라 읽고, 확인되지 않은 사실은 단정하지 않아요.</p></div></div>`;
  bindImageFallback($('#dialog-content'));
  $('#card-dialog').showModal();
  document.body.style.overflow = 'hidden';
  $('#close-dialog').focus();
}
function closeCard() {
  $('#card-dialog').close();
}
function readJournal() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(value)) return [];
    return value.filter(entry => entry && typeof entry.id === 'string' && Array.isArray(entry.cards) && SPREADS[entry.spreadKey] && typeof entry.createdAt === 'string').slice(0, 200);
  } catch { return []; }
}
function writeJournal(entries) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(entries)); return true; }
  catch { showToast('이 기기에 저장할 수 없어요. 저장 공간과 브라우저 설정을 확인해 주세요.'); return false; }
}
function saveReading() {
  if (!currentDraw) return;
  if (!currentDraw.cards.every(card => card.revealed)) { showToast('모든 카드를 펼친 뒤 기록해 주세요.'); return; }
  currentDraw.notes = $('#reading-notes').value.trim();
  const entries = readJournal();
  const existingIndex = entries.findIndex(entry => entry.id === currentDraw.id);
  const record = JSON.parse(JSON.stringify(currentDraw));
  if (existingIndex >= 0) entries[existingIndex] = record;
  else entries.unshift(record);
  if (writeJournal(entries.slice(0, 200))) {
    $('#save-status').textContent = existingIndex >= 0 ? '기록을 수정했어요.' : '기록했어요. 나의 기록에서 다시 볼 수 있어요.';
    showToast(existingIndex >= 0 ? '리딩 기록을 수정했어요.' : '이 기기에 리딩을 기록했어요.');
  }
}
function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '날짜 미상' : new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
}
function renderJournal() {
  const entries = readJournal();
  $('#journal-count').textContent = `총 ${entries.length}개의 리딩`;
  $('#journal-empty').hidden = entries.length !== 0;
  $('#export-journal').disabled = entries.length === 0;
  $('#delete-journal').disabled = entries.length === 0;
  $('#journal-list').innerHTML = entries.map(entry => {
    const miniCards = entry.cards.map(draw => {
      const card = cardMap.get(draw.cardId);
      if (!card) return '';
      return `<button type="button" class="journal-mini-card" data-journal-card="${escapeHTML(card.id)}" aria-label="${escapeHTML(card.nameKo)} 해설 보기" style="padding:0;border:0;background:transparent"><img src="${escapeHTML(card.image)}" alt="" loading="lazy" class="${draw.orientation === 'reversed' ? 'reversed' : ''}" data-fallback><span>${escapeHTML(card.nameKo)}<br>${draw.orientation === 'reversed' ? '역방향' : '정방향'}</span></button>`;
    }).join('');
    return `<article class="journal-entry"><time datetime="${escapeHTML(entry.createdAt)}">${escapeHTML(formatDate(entry.createdAt))}</time><h2>${escapeHTML(entry.question)}</h2><div class="journal-mini-cards">${miniCards}</div><p class="journal-notes">${escapeHTML(entry.notes || '아직 작성한 리딩이 없어요.')}</p><p class="journal-meta">${escapeHTML(SPREADS[entry.spreadKey].name)} · ${entry.useReversals ? '역방향 포함' : '정방향만'} · 무작위 추출</p><div class="entry-actions"><button type="button" data-restore="${escapeHTML(entry.id)}">이 배열 이어서 읽기 ↗</button><button type="button" data-delete="${escapeHTML(entry.id)}">이 기록 삭제</button></div></article>`;
  }).join('');
  bindImageFallback($('#journal-list'));
}
function exportJournal() {
  const entries = readJournal();
  if (!entries.length) return;
  const payload = { app: 'CARD ROOM', version: 1, exportedAt: new Date().toISOString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, readings: entries };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `cardroom-journal-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function onJournalClick(event) {
  const cardButton = event.target.closest('[data-journal-card]');
  if (cardButton) { openCard(cardButton.dataset.journalCard, cardButton); return; }
  const deleteButton = event.target.closest('[data-delete]');
  if (deleteButton) {
    if (!confirm('이 리딩 기록을 이 기기에서 삭제할까요?')) return;
    if (writeJournal(readJournal().filter(entry => entry.id !== deleteButton.dataset.delete))) { renderJournal(); showToast('기록을 삭제했어요.'); }
  }
  const restoreButton = event.target.closest('[data-restore]');
  if (restoreButton) {
    const entry = readJournal().find(item => item.id === restoreButton.dataset.restore);
    if (!entry) return;
    if (entry.cards.some(draw => !cardMap.has(draw.cardId))) { showToast('이 기록의 일부 카드를 찾을 수 없어요.'); return; }
    currentDraw = JSON.parse(JSON.stringify(entry));
    currentDraw.cards.forEach(card => { card.revealed = true; });
    $('#question').value = entry.question;
    $(`input[name="spread"][value="${entry.spreadKey}"]`).checked = true;
    $('#use-reversals').checked = !!entry.useReversals;
    $('#practice-mode').checked = !!entry.practice;
    $('#reading-notes').value = entry.notes || '';
    $('#save-status').textContent = '';
    renderReading();
    $('#reading-stage').hidden = false;
    location.hash = 'draw';
    setTimeout(() => { $('#reading-stage').scrollIntoView({ block: 'start' }); $('#reading-stage').focus({ preventScroll: true }); }, 40);
  }
}

async function init() {
  route();
  $('#draw-button').disabled = true;
  window.addEventListener('hashchange', route);
  $('#draw-form').addEventListener('submit', startReading);
  $('#drawn-cards').addEventListener('click', onDrawnCardsClick);
  $('#reveal-all').addEventListener('click', () => { if (!currentDraw) return; currentDraw.cards.forEach(draw => { draw.revealed = true; }); renderReading(); });
  $('#save-reading').addEventListener('click', saveReading);
  $('#reading-notes').addEventListener('input', () => { if (currentDraw) currentDraw.notes = $('#reading-notes').value; $('#save-status').textContent = ''; });
  $('#card-search').addEventListener('input', renderLibrary);
  $$('.filters button').forEach(button => button.addEventListener('click', () => { activeFilter = button.dataset.filter; $$('.filters button').forEach(item => { item.classList.toggle('selected', item === button); item.setAttribute('aria-pressed', String(item === button)); }); renderLibrary(); }));
  $('#card-library').addEventListener('click', event => { const button = event.target.closest('[data-card]'); if (button) openCard(button.dataset.card, button); });
  $('#close-dialog').addEventListener('click', closeCard);
  $('#card-dialog').addEventListener('click', event => { if (event.target === $('#card-dialog')) { const rect = event.target.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeCard(); } });
  $('#card-dialog').addEventListener('close', () => { document.body.style.overflow = ''; dialogTrigger?.focus({ preventScroll: true }); });
  $('#journal-list').addEventListener('click', onJournalClick);
  $('#export-journal').addEventListener('click', exportJournal);
  $('#delete-journal').addEventListener('click', () => { if (confirm('이 기기에 저장한 모든 리딩을 삭제할까요? 이 작업은 되돌릴 수 없어요.')) { if (writeJournal([])) { renderJournal(); showToast('모든 리딩 기록을 삭제했어요.'); } } });
  try {
    const response = await fetch('data/cards.json');
    if (!response.ok) throw new Error('카드 자료를 불러오지 못했어요.');
    const source = await response.json();
    const rawCards = Array.isArray(source) ? source : source.cards;
    if (!Array.isArray(rawCards)) throw new Error('카드 자료의 형식을 확인해 주세요.');
    cards = rawCards.map(normalizeCard);
    cardMap = new Map(cards.map(card => [card.id, card]));
    if (cards.length !== 78 || cardMap.size !== 78) throw new Error('78장의 카드 자료가 모두 준비되지 않았어요. 잠시 후 다시 열어 주세요.');
    const illustratedCount = cards.filter(card => card.artworkOrigin === 'ai_generated' || card.image.startsWith('assets/cards/')).length;
    $('#load-status').textContent = illustratedCount < 78 ? `새 일러스트 ${illustratedCount}장 · 나머지 ${78 - illustratedCount}장은 RWS 원전 그림으로 볼 수 있어요.` : '';
    $('#draw-button').disabled = false;
    window.dispatchEvent(new Event('cardroom:ready'));
    installHeroImages();
    renderLibrary();
    renderJournal();
  } catch (error) { $('#load-status').classList.add('error'); $('#load-status').textContent = `${error.message} 새로고침해서 다시 시도해 주세요.`; }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
init();
