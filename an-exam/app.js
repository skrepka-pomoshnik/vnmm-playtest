// Browser input is translated to Action JSON. exam-core owns validation,
// state transitions, and legal actions; Ludus owns the visible presentation.

import { WebGpuRenderer } from './graphics/renderer.js';
import { TextPresenter } from './graphics/text.js';
import { DeferredText } from './graphics/deferred_text.js';
import { textGrid } from './graphics/display.mjs';
import { animateWaitingStudent, applyPoses, examCameraSway, examDisplaySettings, examSceneButtons, hallwayPasserbyAge, installExamHud, isExamDoorPart, keyboardLookDirection, renderedFontSize, setCameraFrom, touchStripContains, updateExamScene, updateHallwayScene } from './renderer.js';
import { responseGroups, extraChoices, offerChoice } from './choices.js';
import * as sound from './audio.js';

const canvas = document.getElementById('graphics-canvas');

// Fatigue dizziness (W097-W099): vision fidelity and involuntary head sway
// driven by the authoritative fatigue percent (derived from Composure).
// Presentation only — no core state, no rules change; reduced motion keeps
// the static fidelity loss but never animates sway.
let lastControlAt = performance.now();
for (const controlEvent of ['keydown', 'pointerdown', 'pointermove']) {
  globalThis.addEventListener?.(controlEvent, () => { lastControlAt = performance.now(); }, { passive: true });
}
function applyFatigueVision(view) {
  if (!canvas) return;
  // Keep the commission retry offer, verdict and pause menu legible at zero.
  const fatigue = view?.phase === 'Play' && !menuOpen ? view.fatigue_percent : 0;
  const now = performance.now();
  if (fatigue < 60) {
    if (canvas.style.filter) canvas.style.filter = '';
    if (canvas.style.transition) canvas.style.transition = '';
    if (canvas.style.transform) canvas.style.transform = '';
    return;
  }
  // The vision curve is computed in Rust (view.fatigue_visual, W099);
  // JS owns only the animation clock (pulse/sway phase) and application.
  // Views without the Rust curve (tests) fall back to the same numbers.
  const visual = !menuOpen ? view?.fatigue_visual : null;
  const base = visual ? visual.blur_tenths / 24 : Math.min(1, (fatigue - 55) / 45);
  const pulse = reducedMotion ? 0.7 : 0.65 + 0.35 * Math.sin(now / 900);
  const blur = (base * 2.4 * pulse).toFixed(2);
  const saturate = visual ? (visual.saturate_percent / 100).toFixed(2) : (1 - 0.3 * base).toFixed(2);
  const contrast = visual ? (visual.contrast_percent / 100).toFixed(2) : (1 + 0.15 * base).toFixed(2);
  const blackout = visual ? visual.blackout_percent / 100 : 0;
  // W099: at 100% fatigue the view fades to black over ~1.4s (instant
  // under reduced motion via the empty transition below).
  canvas.style.transition = blackout > 0 && !reducedMotion ? 'filter 1400ms linear' : '';
  canvas.style.filter = `blur(${blur}px) saturate(${saturate}) contrast(${contrast}) brightness(${(1 - blackout).toFixed(2)})`;
  const idle = now - lastControlAt > 2500;
  if (!reducedMotion && fatigue >= 70 && idle) {
    const rot = (Math.sin(now / 1400) * 1.3 * base).toFixed(2);
    const ty = (Math.cos(now / 1700) * 7 * base).toFixed(1);
    canvas.style.transform = `scale(1.05) rotate(${rot}deg) translateY(${ty}px)`;
  } else if (canvas.style.transform) {
    canvas.style.transform = '';
  }
}
const graphicsView = document.getElementById('graphics-view');
const sceneText = document.getElementById('scene');
const statusEl = document.getElementById('status');
const SAVE_KEY = 'an-exam-save';
const GAME_VERSION = '0.8.0';
const LANG_KEY = 'an-exam-lang';
const SOUND_KEY = 'an-exam-sound';
const REDUCED_MOTION_KEY = 'an-exam-reduced-motion';
const INTRO_KEY = 'an-exam-intro-seen-v2';
let reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
try {
  const storedMotion = localStorage.getItem(REDUCED_MOTION_KEY);
  if (storedMotion === 'on' || storedMotion === 'off') reducedMotion = storedMotion === 'on';
} catch { /* follow the operating-system preference */ }

const LANES = { q: 'Left', w: 'Center', e: 'Right' };
function laneIndex(lane) {
  return ({ Left: 0, Center: 1, Right: 2 })[lane] ?? null;
}
function touchStripCardCount() {
  const view = currentView();
  return view?.phase === 'Reward' ? (view.reward_choices?.length ?? 0) : (view?.hand?.length ?? 0);
}
function compactCardGridVisible() {
  const view = currentView();
  return touchInput || (view?.phase === 'Play' && (view.hand?.length ?? 0) > 5
    && (textPresenter.columns < 100 || textPresenter.rows < 30));
}
const DISPLAY_MODES = ['braille', 'ascii'];
const params = new URLSearchParams(location.search);
let displayMode = DISPLAY_MODES.includes(params.get('mode')) ? params.get('mode') : 'braille';
// Phone/tablet layout: the primary pointer is coarse, or the device has a touch
// screen and no mouse or trackpad. A touch laptop keeps the desktop layout; its
// taps still get tap-to-inspect because that is decided per event (pointerType).
const touchInput = matchMedia('(pointer: coarse)').matches
  || (navigator.maxTouchPoints > 0 && !matchMedia('(any-pointer: fine)').matches);
const display = examDisplaySettings(location.search, touchInput);
sceneText.style.fontSize = `${display.font}px`;
sceneText.style.lineHeight = `${display.font}px`;

let wasm = null;
let save = null;
let selectedUid = null;
let retractSelect = false;
let inspectedReward = null;
// Russian by default (Soviet exam); inferred from the browser locale, changed in Settings.
let uiLang = 'ru';
try {
  const stored = localStorage.getItem(LANG_KEY);
  if (stored === 'ru' || stored === 'en') uiLang = stored;
} catch { /* browser storage is optional */ }
let menuSession = null;
let menuOpen = false;
let labels = null;
let viewCache = { save: null, json: null, view: null };
let graphicsHour = null;
let graphicsTicket = 0;
let graphicsVariation = null;
let variationSave = null;
let variationKey = 0;
let realityPoseKey = null;
let realityPoses = null;
let hoverTarget = null;
let cardDrag = null;
let graphicsRenderer = null;
let textPresenter = null;
let graphicsInit = null;
let graphicsFailure = null;
let graphicsPendingView = null;
let graphicsRendering = false;
let resizePending = true;
let sceneMode = 'hallway';
let graphicsSceneMode = null;
const menuMotionStart = performance.now();
// The exam hub corridor is a hallway variant: a door per ticket, entered by choice.
let hubMode = false;
let hubEnteredTicket = -1;
let inventoryOpen = false;
let inventoryPage = null;
let notebookOpen = false;
let notebookSelected = 0;
let notebookAtDesk = false;
let notebookDrag = null;
let returnToNotebook = false;
let walkSession = null;
let interiorWalk = null;
let openingJourney = false;
let journeyHelpVisible = true;
let interiorFrame = 0;
let interiorLast = 0;
let walkPose = [8.0, 1.5, Math.PI / 2];
// Read-only pose readout for scripted walker playtests (T091/T024/T060).
Object.defineProperty(window, '__anExamWalkPose', { get: () => walkPose.slice(), configurable: true });
let walkCameraPitch = 0;
let walkFrame = 0;
let walkLastTime = 0;
let manualWalk = false;
let walkMessage = '';
let documentFocus = null;
let noticeOpen = false;
let baobabOpen = false;
let honourBoardOpen = false;
let chairTurnDone = false;
let chairYawHeldMs = 0;
let archiveDryingMs = 0;
let archiveDryLast = 0;
let archiveProcedureDone = false;
let coinOpen = false;
let coinStage = 0;
let pavelOpen = false;
let pavelStage = 0;
let nightReflectionOpen = false;
let nightLedgerOpen = false;
let studentPaperOpen = false;
let registerOpen = false;
let archiveOpen = false;
let registerDeparturePending = false;
let registerPlacementPending = false;
let registerPaperStart = null;
let registerReviewStart = null;
let helperDoorStart = null;
let helperVoiceHeard = false;
let windowOpen = false;
let tieOpen = false;
let ritualPresenceEntry = null;
let waitingAtDoor = false;
let doorPoses = null;
let hallwayPasserbyPending = false;
let hallwayPasserbyStart = null;
let nightOccupancySeen = 0;
let retryAmbientSeen = false;
let corridorRevealStart = null;
let lastRetryReveal = '';
let nightOccupancyCue = null;
let nightScrapeAt = 0;
let nightScrapeBand = 0;
let nightSeenUntil = 0;
let nightPresenceMotionStart = null;
let coinWarningUntil = 0;
let entryAnimation = null;
let entryAnimationFrame = 0;
let defeatSequence = null;
let defeatFrame = 0;
let gradebookDeparture = null;
let gradebookFrame = 0;
let registerStand = null;
let registerStandFrame = 0;
let examEntryProgress = null;
let examCameraYaw = 0;
// Keep exam head turns within a readable sweep of the room.
const EXAM_YAW_LIMIT = 1.1;
function clampExamYaw(yaw) {
  return Math.max(-EXAM_YAW_LIMIT, Math.min(EXAM_YAW_LIMIT, yaw));
}
let examCameraPitch = 0;
let frameExamYaw = 0;
let frameExamPitch = 0;
let frameExamSway = { x: 0, y: 0, z: 0 };
const frameExamSwayValues = new Float32Array(3);
const examinerControls = new Float32Array(6);
let frameExamAspect = 16 / 9;
let frameExamEntry = null;
let frameExamGlance = 0;
let frameExamGlanceLane = 1;
let pointerLook = null;
let touchHubWalkPointer = null;
let suppressNextClick = false;
let lastReaction = '';
let lastReactionRu = '';
let lastReactionPriority = false;
let lastFeedbackEvents = [];
let lastFeedbackHistory = false;
let lastReactionTicket = null;
let reactionSession = null;
let feedbackPulseState = null;
let feedbackPulseTimer = 0;
const heldWalkKeys = new Set();

// Only what the boot screen needs before the game package exists.
const BOOT = {
  en: { loadingGame: 'Loading the game...', packageMissing: (error) => `Browser package is missing: ${error}. Run ./play.sh to build the browser game.`, confirmQuit: 'End the current examination and return to the main menu? This run will be ended.' },
  ru: { loadingGame: 'Загрузка игры...', packageMissing: (error) => `Не найден браузерный пакет: ${error}. Запустите ./play.sh для сборки игры.`, confirmQuit: 'Завершить текущий экзамен и выйти в главное меню? Текущая попытка будет окончена.' },
};

// Status and loading text comes from Rust (`ui_labels`); `{}` takes one argument.
function str(key, ...args) {
  const snake = key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
  if (!labels) {
    const boot = BOOT[uiLang][key];
    return typeof boot === 'function' ? boot(...args) : boot ?? key;
  }
  return (labels[snake] ?? snake).replace('{}', args[0] ?? '');
}

function loadLabels() {
  if (wasm) labels = JSON.parse(wasm.ui_labels(uiLang));
}

function setStatus(text = '') {
  if (text) {
    if (!reactionSession?.len()) {
      lastReaction = '';
      lastReactionRu = '';
      lastReactionPriority = false;
      clearAcceptedPulse();
    }
  }
  statusEl.textContent = text;
  statusEl.classList.remove('graphics-error');
  statusEl.classList.toggle('notebook-error', !!text && notebookOpen);
}

function setGraphicsError(text) {
  lastReaction = '';
  lastReactionRu = '';
  lastReactionPriority = false;
  clearAcceptedPulse();
  statusEl.textContent = text;
  statusEl.classList.add('graphics-error');
}

function clearAcceptedPulse() {
  if (feedbackPulseTimer) window.clearTimeout(feedbackPulseTimer);
  feedbackPulseTimer = 0;
  feedbackPulseState = null;
}

function acceptedPulseFrame() {
  if (!feedbackPulseState) return;
  const elapsed = performance.now() - feedbackPulseState.startedAt;
  if (elapsed >= feedbackPulseState.durationMs) {
    clearAcceptedPulse();
    const view = currentView();
    if (view) void queueGraphics(view);
    return;
  }
  const view = currentView();
  if (view) void queueGraphics(view);
  feedbackPulseTimer = window.setTimeout(acceptedPulseFrame, 33);
}

function startAcceptedPulse(events, schedule) {
  clearAcceptedPulse();
  if (!events?.length) return;
  feedbackPulseState = { events, durationMs: schedule.duration_ms, motionMs: schedule.motion_ms, startedAt: performance.now() };
  acceptedPulseFrame();
}

function currentAcceptedPulse() {
  if (!feedbackPulseState) return null;
  const elapsed = performance.now() - feedbackPulseState.startedAt;
  const glow = Math.max(0, 1 - elapsed / feedbackPulseState.durationMs);
  return {
    events: feedbackPulseState.events,
    amount: 0.65 * glow,
    progress: Math.min(1, elapsed / feedbackPulseState.motionMs),
  };
}

function currentView() {
  if (!wasm || !save) return null;
  if (viewCache.save === save) return viewCache.view;
  try {
    const json = wasm.view_json(save);
    const view = JSON.parse(json);
    viewCache = view.error ? { save: null, json: null, view: null } : { save, json, view };
    return viewCache.view;
  } catch {
    return null;
  }
}

// A departure animation presents the just-finished exam while the next
// ticket is already committed and saved by the core.
function presentedView() {
  return gradebookDeparture?.view ?? currentView();
}

function presentedJson() {
  return gradebookDeparture?.json ?? viewCache.json;
}

function newLocalizedGame(seed) {
  let next = wasm.new_prepared_game(seed);
  if (uiLang === 'ru') {
    const localized = wasm.set_lang(next, uiLang);
    if (!JSON.parse(localized).error) next = localized;
  }
  return next;
}

// ----- exam preparation (Rust rules + HUD): reading conspects in the hallway -----

const PREP_ROUNDS = 3;
let prepHover = null;
let readingNotes = false;
let pavelInvited = false;
let pavelAsked = false;

function readingsLeft(view = currentView()) {
  return view?.prep_left > 0 && view.phase === 'Reward';
}

function choosingElective(view) {
  return view?.phase === 'Reward' && view.elective_offered && !view.elective_resolved;
}

// The initial visit shares the hub's hold-to-walk strip while the desk
// is available. The door retains its own tap and back-away instructions.
function hallwayWalkStrip() {
  return hubMode || (!waitingAtDoor && readingsLeft());
}

function preparing() {
  const view = currentView();
  return choosingElective(view) || (readingNotes && readingsLeft(view));
}

function prepInput(view) {
  return {
    elective: choosingElective(view),
    left: view.prep_left,
    total: PREP_ROUNDS,
    hover: prepHover,
    aspect: graphicsView.clientWidth / Math.max(1, graphicsView.clientHeight),
    pages: view.reward_choices.map((c) => ({ def_id: c.def_id, accent: c.accent, name: c.name, cost: c.cost, description: c.description })),
  };
}

// The camera sits down at the desk (prepBlend 0 walking .. 1 reading) and each
// taken page turns in the notebook (prepTurnStart) before the next reading shows.
const PREP_BLEND_SECONDS = 0.9;
const PREP_TURN_SECONDS = 0.7;
let prepBlend = 0;
let prepTurnStart = null;
let prepLast = 0;
let prepFrame = 0;

function prepTurn() {
  if (prepTurnStart === null) return null;
  return Math.min(1, (performance.now() - prepTurnStart) / 1000 / PREP_TURN_SECONDS);
}

// At the desk, or still travelling to or from it: no walking.
function deskBusy() {
  return preparing() || prepBlend > 0 || prepTurnStart !== null;
}

// The reading panel is usable once the camera has arrived and no page is turning.
function prepReady() {
  return choosingElective(currentView()) || (preparing() && prepBlend >= 0.999 && prepTurnStart === null);
}

function prepStep(time) {
  prepFrame = 0;
  const dt = prepLast ? Math.min((time - prepLast) / 1000, 0.05) : 1 / 60;
  prepLast = time;
  const target = preparing() || (notebookOpen && notebookAtDesk) ? 1 : 0;
  const step = dt / PREP_BLEND_SECONDS;
  prepBlend = target > prepBlend ? Math.min(target, prepBlend + step) : Math.max(target, prepBlend - step);
  if (prepTurnStart !== null && prepTurn() >= 1) prepTurnStart = null;
  const view = currentView();
  if (view) void queueGraphics(view);
  if (prepBlend !== target || prepTurnStart !== null) {
    prepFrame = requestAnimationFrame(prepStep);
  } else {
    prepLast = 0;
    if (sceneMode === 'hallway') startHallwayWalk();
  }
}

function animatePrep() {
  if (sceneMode !== 'hallway' || prepFrame || choosingElective(currentView())) return;
  if (preparing() || (notebookOpen && notebookAtDesk) || prepBlend > 0 || prepTurnStart !== null) prepFrame = requestAnimationFrame(prepStep);
}

function pageTarget(view, cell) {
  const { columns, rows } = textPresenter;
  if (choosingElective(view)) return wasm.elective_target(columns, rows, cell.column, cell.row);
  return wasm.prep_target_aspect(columns, rows, view.reward_choices.length,
    graphicsView.clientWidth / Math.max(1, graphicsView.clientHeight), cell.column, cell.row);
}

// Takes page `index` of the reading, or skips it for the page count.
function takePage(index) {
  const view = currentView();
  if (!view || !prepReady()) return;
  const choice = view.reward_choices[index];
  if (!choice && index !== -1) return;
  prepHover = null;
  sound.sfx('page_turn', 0.6);
  if (!choosingElective(view)) prepTurnStart = performance.now();
  dispatch({ TakeReward: { card_def_id: choice ? choice.def_id : null } });
  if (!readingsLeft()) {
    readingNotes = false;
    if (returnToNotebook) {
      returnToNotebook = false;
      openNotebook(true);
    }
    walkMessage = walkHint();
  }
  animatePrep();
}

let roomWalk = null;
let roomFrame = 0, roomTime = 0, roomPointer = null, roomHint = '';
let fieldFrame = null;
let finalRecord = null;
const roomKeys = ['KeyA','KeyW','KeyS','KeyD'];
const searches = ['', 'InspectAwayDesk','InspectAwayRadiator','InspectAwayDesks','ReturnToSeat'];

function syncRoom(view) {
  if (view?.away_exploring && sceneMode === 'exam') {
    if (roomWalk) return;
    roomWalk = new wasm.RoomWalk();
    roomHint = touchInput ? localLine('The examiner stepped out. Hold an arrow to walk.', 'Преподаватель вышел. Удерживайте стрелку, чтобы идти.')
      : localLine('The examiner stepped out. WASD to walk.', 'Преподаватель вышел. WASD - ходить.');
    heldWalkKeys.clear();
    selectedUid = null;
    sound.cancelSpeech();
  } else if (roomWalk) {
    roomWalk.free();
    roomWalk = null;
    roomPointer = null;
    heldWalkKeys.clear();
    cancelAnimationFrame(roomFrame);
    roomFrame = 0;
    roomTime = 0;
  }
}

function stepRoom(now) {
  roomFrame = 0;
  if (!roomWalk || menuOpen) return;
  const [a,w,s,d] = roomKeys.map(key => Number(heldWalkKeys.has(key)));
  if (!(a || w || s || d)) { roomTime = 0; return; }
  const before = roomWalk.camera();
  roomWalk.advance(d-a, w-s, roomTime ? (now-roomTime)/1000 : 1/30);
  roomTime = now;
  const after = roomWalk.camera();
  walkSound(before[0],before[2],after[0],after[2]);
  if (roomWalk.spot() && roomWalk.spot() !== 4) roomHint = '';
  void queueGraphics(currentView());
  roomFrame = requestAnimationFrame(stepRoom);
}

function moveInRoom(code) {
  heldWalkKeys.add(code);
  if (!roomFrame) stepRoom(performance.now());
}

function searchRoom() {
  const spot = roomWalk?.spot();
  const action = searches[spot];
  if (!action || !hasLegal(currentView(),action)) return;
  const old = currentView();
  dispatch(action);
  const next = currentView();
  if (old === next || spot === 4) return;
  const found = [null,localLine('A five-kopeck coin!', 'В ящике пятак!'),
    localLine('A cheat sheet behind the pipes.', 'За трубой шпаргалка.'),
    localLine('A useful premise in the margin.', 'В тетради осталась полезная посылка.')];
  const message = old.away_secrets === next.away_secrets ? localLine('Nothing else here.', 'Здесь больше ничего нет.') : found[spot];
  if (roomWalk) roomHint = message;
  else setStatus(message);
  sound.sfx('sfx_paper_rustle',0.45);
  show();
}

function fieldState(view) {
  if (menuOpen) return null;
  const ru = uiLang === 'ru';
  if (ending.open && finalRecord) return {ru,record:{...finalRecord,menu_focus:document.activeElement?.id === 'ending-menu'}};
  if (roomWalk) {
    const labels = ru ? ['', 'Открыть ящик','Заглянуть за батарею','Раскрыть тетрадь на парте','Сесть на место']
      : ['', 'Open drawer','Look behind the radiator','Read the exercise book','Sit back down'];
    const action = labels[roomWalk.spot()];
    return {ru, touch:touchInput, search: action && (touchInput ? action : '[E] ' + action), notice:roomHint};
  }
  if (notebookOpen && tradeRows) {
    const card = view.notebook_cards[notebookSelected];
    return {ru,trade:card?.active ? localLine('Exchange for Pavel’s Notes: ','Обменять на конспект Павла: ') + card.name
      : localLine('Select a card on the left','Выберите карту слева')};
  }
  if (notebookOpen && leaf?.encounter) {
    return {ru,offer:leaf.rows.map((r,i) => touchInput ? r.label : '[' + (i+1) + '] ' + r.label),notice:leaf.text};
  }
  if (notebookOpen && leaf?.rows[0]?.kind === 'BoardCorrectionAnswer') {
    return {ru,board:leaf.text.split('\n')};
  }
  const signs = !landing.hidden && view?.labyrinth?.signs;
  const page = !loosePage.hidden ? loosePage.textContent : '';
  const notice = notebookOpen ? statusEl.textContent :
    document.getElementById('night-cue').textContent || document.getElementById('duel-timeline').textContent;
  if (!signs && !page && !notice) return null;
  return {ru,touch:touchInput,signs:signs || null,page,notice};
}

function fieldPress(event) {
  if (!fieldFrame || menuOpen) return false;
  const cell = pointerCell(event);
  if (!cell) return false;
  const target = wasm.field_hit(fieldFrame, textPresenter.columns,textPresenter.rows,cell.column,cell.row);
  if (ending.open) {
    if (target === 1) restartRun();
    if (target === 2) quitToMenu();
  } else if (roomWalk) {
    if (target === 6) searchRoom();
    if (target >= 7 && target <= 10) {
      roomPointer = {id:event.pointerId,key:roomKeys[target-7]};
      graphicsView.setPointerCapture(event.pointerId);
      moveInRoom(roomPointer.key);
    }
  } else if (tradeRows && target === 15) {
    offerTrade();
  } else if (leaf?.encounter) {
    if (target === 16 || target === 17) { leaf.index = target-16; turnLeaf(2); }
    else turnLeaf(0);
  } else if (leaf?.rows[0]?.kind === 'BoardCorrectionAnswer') {
    if (target === 14) turnLeaf(0);
    if (target >= 11 && target <= 13) { leaf.index = target-11; turnLeaf(2); }
  } else if (target === 5 && !loosePage.hidden) loosePage.click();
  else if (!landing.hidden) {
    if (target === 3 || target === 4) turnAtLanding(target === 4);
  } else return false;
  event.preventDefault();
  suppressNextClick = true;
  window.setTimeout(() => { suppressNextClick = false; },300);
  return true;
}

function stopRoomPointer(event) {
  if (roomPointer?.id !== event.pointerId) return;
  heldWalkKeys.delete(roomPointer.key);
  roomPointer = null;
}


function show() {
  if (!wasm || !save) return;
  let view = currentView();
  syncRoom(view);
  if (!view) {
    try {
      localStorage.setItem(`${SAVE_KEY}-incompatible-${Date.now()}`, save);
    } catch {
      bootFail(str('incompatibleBackupFailed'));
      return;
    }
    setStatus(str('incompatible'));
    save = newLocalizedGame(BigInt((Date.now() & 0xffffffff) >>> 0));
    persist();
    view = currentView();
    if (!view) return;
  }

  if (sceneMode === 'exam' && !entryAnimation && !gradebookDeparture && !registerStand && atFreshTicket(view) && hubEnteredTicket !== view.ticket_index) startHub();
  if (menuOpen || (!nightPresence(view) && !view.labyrinth && sceneMode !== 'interior')) {
    document.getElementById('night-cue').textContent = '';
  }
  updateLanding(view);
  updateOptions(view);
  updateDuelTimeline(view);
  void queueGraphics(presentedView());
  if (sceneMode === 'hallway') {
    startHallwayWalk();
    animatePrep();
  }
}

// Very slow bounded sun drift so window shadows creep (T065); disabled
// under reduced motion. Amplitude exceeds one 5-minute bucket so the
// cross-bucket rebuild happens regularly.
function driftedHour() {
  const drift = reducedMotion ? 0 : 0.09 * Math.sin(performance.now() * (Math.PI * 2 / 240000));
  return examHour() + drift;
}

// Game hour of day for the exam room's window light; `?hour=` overrides it.
function examHour() {
  const forced = params.get('hour');
  if (forced !== null && Number.isFinite(Number(forced))) return Number(forced);
  const minutes = presentedView()?.clock_minutes;
  if (Number.isFinite(minutes) && minutes > 0) return minutes / 60;
  return 8; // the exam is a morning, whatever the local clock says
}

function sceneKey() {
  return ending.open && ending.classList.contains('graduated') ? 'graduation' : sceneMode;
}

function scenePacket(mode) {
  const bytes = mode === 'graduation' ? wasm.graduation_scene_packet()
    : mode === 'entrance' ? wasm.entrance_scene_packet()
    : mode === 'interior' ? wasm.interior_scene_packet()
    : mode === 'menu' ? (params.get('interior') === '1' ? wasm.interior_scene_packet() : wasm.menu_scene_packet())
    : mode === 'intro' ? wasm.intro_scene_packet()
    : mode === 'hallway' ? wasm.hallway_scene_packet_varied(graphicsHour, graphicsTicket, graphicsVariation) : wasm.graphics_scene_packet(graphicsHour, graphicsTicket);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

// The exam scene is rebuilt when the 5-minute bucket (incl. sun drift, T065)
// changes so the light follows the clock.
function installScene(renderer, mode) {
  const bucket = Math.floor(driftedHour() * 12);
  const ticket = mode === 'hallway' && presentedView()?.night_escape_pending ? 2 : presentedView()?.ticket_index ?? 0;
  if (mode === 'hallway' && variationSave !== save) {
    variationKey = wasm.hallway_variation_key(save);
    variationSave = save;
  }
  if (graphicsSceneMode === mode && ((mode !== 'exam' && mode !== 'hallway') || (graphicsHour === bucket / 12 && graphicsTicket === ticket && (mode !== 'hallway' || graphicsVariation === variationKey)))) return;
  graphicsHour = bucket / 12;
  graphicsTicket = ticket;
  graphicsVariation = variationKey;
  renderer.setScene(scenePacket(mode));
  renderer.waitingStudentBase = null;
  renderer.noticeReading = null;
  renderer.registerReading = null;
  renderer.baobabReading = null;
  graphicsSceneMode = mode;
  renderer.hallwayAtlasLang = null;
  renderer.examAtlasKey = null;
  renderer.handShown = undefined;
  renderer.circleKey = null;
  resizePending = true;
}

async function ensureGraphicsRenderer() {
  if (graphicsRenderer) return graphicsRenderer;
  if (!graphicsInit) {
    graphicsInit = (async () => {
      const fonts = await document.fonts.load(`${display.font}px "Ludus Mono"`, 'M\u28ff');
      if (!fonts.length) throw Error('the bundled Ludus Braille font did not load');
      const [shader, textShader, nativeTextShader, glyphShader] = await Promise.all([
        fetch('./graphics/trace.wgsl').then(readShader),
        fetch('./graphics/text.wgsl').then(readShader),
        fetch('./graphics/native_text.wgsl').then(readShader),
        fetch('./graphics/glyphs.wgsl').then(readShader),
      ]);
      const presenter = await TextPresenter.create(sceneText);
      const renderer = await WebGpuRenderer.create(canvas, shader, { textShader, nativeTextShader, glyphShader });
      try {
        graphicsHour = Math.floor(driftedHour() * 12) / 12;
        renderer.setScene(scenePacket(sceneMode));
        graphicsSceneMode = sceneMode;
      } catch (error) {
        renderer.destroy();
        throw error;
      }
      installExamHud(renderer, wasm.paper_texture());
      if (params.get('pipeline') !== 'off') {
        renderer.immediateText = new DeferredText(renderer, { immediateGlyphs: true });
      }
      renderer.onError = (error) => setGraphicsError(str('graphicsError', error.message || error));
      textPresenter = presenter;
      graphicsRenderer = renderer;
      return renderer;
    })();
  }
  try {
    return await graphicsInit;
  } catch (error) {
    graphicsInit = null;
    throw error;
  }
}

async function readShader(response) {
  if (!response.ok) throw Error(`Ludus shader request failed (${response.status})`);
  return response.text();
}

// Reading should remain legible even when the world uses a dense Braille grid.
function readingMode() {
  return sceneMode === 'hallway' && (choosingElective(currentView()) || noticeOpen || studentPaperOpen || registerOpen || archiveOpen
    || inventoryOpen || windowOpen || tieOpen);
}

function resizeGraphics(renderer) {
  const rect = graphicsView.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return false;
  sceneText.hidden = false;
  let font = renderedFontSize(
    rect.width,
    rect.height,
    touchInput,
    resolutionLevel,
    params.has('font') ? display.font : null,
  );
  if (readingMode() && !params.has('font')) font = Math.max(font, 14);
  if (sceneText.style.fontSize !== `${font}px`) {
    sceneText.style.fontSize = `${font}px`;
    sceneText.style.lineHeight = `${font}px`;
  }
  const { cellWidth, lineHeight } = textPresenter.fontMetrics(displayMode);
  textPresenter.cellWidth = cellWidth;
  textPresenter.cellLineHeight = lineHeight;
  const { columns, rows } = textGrid(rect.width, rect.height, cellWidth, lineHeight);
  textPresenter.resize(columns, rows, displayMode);
  if (renderer.width !== textPresenter.width || renderer.height !== textPresenter.height) {
    renderer.resize(textPresenter.width, textPresenter.height);
  }
  renderer.glyphs.dotFill = displayMode === 'braille' ? DETAIL[qualityLevel].dotFill : 0;
  textPresenter.configureGlyphs(renderer, graphicsView, display.sharpness);
  textPresenter.surfaceStyle = params.has('dither') ? { plain: 0, full: 1, hard: 2 }[display.dither] : [0, 1, 1, 1][qualityLevel];

  const aspect = rect.width / rect.height;
  if (sceneMode === 'exam') setExamCamera(renderer, aspect);
  renderer.frame[7] = display.exposure;
  renderer.frame[11] = aspect;
  resizePending = false;
  return true;
}

function setExamCamera(renderer, aspect = graphicsView.clientWidth / graphicsView.clientHeight) {
  frameExamAspect = aspect;
  frameExamEntry = examEntryProgress;
  frameExamGlance = glanceBlend();
  frameExamGlanceLane = glance.lane;
  const entry = frameExamEntry == null ? -1 : frameExamEntry;
  const sway = examCameraSway(performance.now() / 1000, reducedMotion);
  frameExamSway = { x: sway.x, y: sway.y, z: sway.z };
  frameExamSwayValues[0] = sway.x;
  frameExamSwayValues[1] = sway.y;
  frameExamSwayValues[2] = sway.z;
  frameExamYaw = clampExamYaw(examCameraYaw + sway.yaw);
  frameExamPitch = Math.max(-0.55, Math.min(0.55, examCameraPitch + sway.pitch));
  const seated = wasm.exam_camera_with_sway(
    frameExamAspect, frameExamYaw, frameExamPitch, entry, frameExamGlance, frameExamGlanceLane,
    frameExamSwayValues,
  );
  const camera = defeatSequence && !reducedMotion
    ? wasm.defeat_camera_for_ticket(seated, defeatCollapseProgress(), currentView()?.ticket_index ?? 0)
    : gradebookDeparture
      ? wasm.gradebook_camera(gradebookDeparture.camera, frameExamAspect, gradebookDeparture.progress)
      : registerStand
        ? wasm.register_stand_camera(registerStand.camera, frameExamAspect, registerStand.progress)
        : seated;
  if (gradebookDeparture) gradebookDeparture.renderCamera = camera;
  sound.setListener(camera);
  setCameraFrom(renderer, roomWalk ? roomWalk.camera() : camera);
}

// Dry run of the selected (else hovered) hand card; cached per save + card.
let previewCache = { key: null, value: null };
function cardPreview() {
  const view = currentView();
  if (!view || !wasm) return null;
  let uid = selectedUid;
  if (uid == null && hoverTarget && hoverTarget.kind === 'card') {
    uid = view.hand[hoverTarget.index]?.instance_id ?? null;
  }
  if (uid == null) return null;
  const key = `${save}|${uid}`;
  if (previewCache.key !== key) {
    let value = null;
    try {
      value = JSON.parse(wasm.preview_card(save, BigInt(uid)));
    } catch {
      value = null;
    }
    previewCache = { key, value };
  }
  return previewCache.value;
}

// What Rust needs to lay out and draw the exam screen this frame.
// Key hints show only for the first seconds of the walk and of the exam.
const HINT_SECONDS = 20;
const hintClock = { hallway: null, exam: null };
function hintsVisible(scene) {
  const now = performance.now();
  hintClock[scene] ??= now;
  return now - hintClock[scene] < HINT_SECONDS * 1000;
}

// Start the brief corridor prompt only after the reading animation finishes.
function hallwayHints() {
  return !hubMode && !deskBusy() && hintsVisible('hallway');
}

// Do not spend the initial card-choice hint while the examiner is speaking
// or while the entry camera is still moving.
function examHints() {
  const view = currentView();
  return sceneMode === 'exam' && !entryAnimation && view?.ticket_index === 0
    && view.turn === 1 && view.cards_played_this_turn === 0
    && !!speechText && speechText === dismissedSpeech && hintsVisible('exam');
}

function activeReply() {
  return optionsPanel.open && optionsPanel.classList.contains('on-table')
    ? optionsPanel.dataset.argument : null;
}

function replyButtons() {
  const buttons = [...optionsPanel.querySelectorAll('nav button, #options-list button')];
  if (!optionsList.querySelector('.resume')) buttons.push(optionsClose);
  return buttons;
}

function examInput(columns, rows, lang = uiLang) {
  const reply = activeReply();
  const buttons = reply == null ? [] : replyButtons();
  return JSON.stringify({
    lang,
    selected_uid: selectedUid,
    retract_select: retractSelect,
    status: statusEl.textContent,
    reaction: lang === 'ru' ? lastReactionRu : lastReaction,
    reaction_priority: lastReactionPriority,
    ...(reply == null ? {} : {
      reply_focus: Math.max(0, buttons.indexOf(document.activeElement)),
      reply_note: optionsList.querySelector('strong')?.textContent ?? '',
      replies: buttons.map(b => ({
        title: b === optionsClose ? (lang === 'ru' ? 'Вернуться к ответу' : 'Back to my answer') :
          [b.closest('fieldset')?.querySelector('legend')?.textContent, b.firstChild.textContent].filter(Boolean).join('  '),
        detail: b.querySelector('small')?.textContent ?? '',
        secondary: b === optionsClose || b.matches('.resume, [aria-pressed=false], [data-action=ConcedeArgument], [data-action=WithdrawStudentArgument]'),
      })),
    }),
    reply_argument: reply && reply !== 'objection' ? Number(reply) : null,
    reply_objection: reply === 'objection',
    speaker_ticket: reply == null ? lastReactionTicket : null,
    feedback_events: reply == null ? lastFeedbackEvents : [],
    feedback_history: lastFeedbackHistory || (lastReactionTicket !== null && lastReactionTicket !== currentView()?.ticket_index),
    speech_age: reply == null ? speechAge() : 99,
    turn_age: turnAge(),
    rejected_uid: rejectedUid,
    rejected_age: rejectedAge(),
    rejected_reason: rejectedReason,
    grade_stamp: stampedGrade,
    grade_age: gradeAge(),
    preview: cardPreview(),
    touch: touchInput,
    hints: examHints(),
    hide_hand: handHidden || reply != null,
    speech_done: reply == null && !!speechText && speechText === dismissedSpeech,
    hover: reply != null ? null : inspectedReward === null ? hoverTarget : { kind: 'card', index: inspectedReward },
    drag: dragPlacement(),
    accepted: currentAcceptedPulse(),
    aspect: frameExamAspect,
    yaw: frameExamYaw,
    pitch: frameExamPitch,
    sway_x: frameExamSway.x,
    sway_y: frameExamSway.y,
    sway_z: frameExamSway.z,
    entry: frameExamEntry,
    glance: frameExamGlance,
    glance_lane: frameExamGlanceLane,
    board_chalk_progress: boardChalkProgress(),
    columns,
    rows,
  });
}

function menuHud(columns, rows) {
  menuSession.set_paused(sceneMode !== 'menu');
  return menuSession.hud(columns, rows);
}

// Draws later layers over earlier ones; a cell with codepoint 0 is untouched.
function layered(base, ...rest) {
  const out = base.slice();
  for (const layer of rest) {
    for (let at = 0; at < layer.length && at < out.length; at += 3) {
      if (!layer[at]) continue;
      out[at] = layer[at];
      out[at + 1] = layer[at + 1];
      out[at + 2] = layer[at + 2];
    }
  }
  return out;
}

async function drawGraphics(renderer, view) {
  const reading = readingMode();
  if (renderer.readingScale !== reading) {
    renderer.readingScale = reading;
    resizeGraphics(renderer);
  }
  const departure = gradebookDeparture;
  const departureProgress = departure?.progress ?? 0;
  installScene(renderer, sceneKey());
  if (resizePending) resizeGraphics(renderer);
  // Whenever the HUD layer changes wholesale, drop the temporal history so
  // no cell of the previous screen (menu, language) lingers underneath.
  const hudKey = `${sceneKey()}|${choosingElective(view)}|${inventoryOpen}|${inventoryPage}|${notebookOpen}|${notebookSelected}|${noticeOpen}|${coinOpen}|${coinStage}|${pavelOpen}|${pavelStage}|${nightReflectionOpen}|${nightLedgerOpen}|${studentPaperOpen}|${registerOpen}|${archiveOpen}|${!!view?.archive_pending}|${!!view?.archive_released}|${windowOpen ? view?.window_invocations : ""}|${tieOpen}|${menuOpen}|${uiLang}|${displayMode}|${resolutionLevel}|${qualityLevel}|${openingJourney && journeyHelpVisible}|${journeyRoute()}`;
  if (renderer.hudKey !== hudKey) {
    renderer.hudKey = hudKey;
    renderer.invalidateHistory();
  }
  const columns = textPresenter.columns;
  const rows = textPresenter.rows;
  let selectedObject = 0;
  if (sceneMode !== 'exam' && entryAnimation?.phase !== 'hub-door') applyFatigueVision(null);
  const maze = sceneMode === 'hallway' && (view?.labyrinth || entryAnimation?.phase === 'landing');
  sound.scene(ending.open ? (view?.victory ? 'outside' : 'ending') : sceneMode, menuOpen, false,
    ending.open ? sound.endingTheme(view) : maze ? 'labyrinth' : null);
  sound.ticking(sceneMode === 'exam' && !menuOpen && !ending.open && view?.phase === 'Play' && view.turns_left === 1);
  if (sceneKey() === 'graduation') {
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    const distance = 10.5 * Math.max(1, 0.9 / aspect);
    setCameraFrom(renderer, [0, distance * 0.47, distance, 0, -0.5, 0, 0.86]);
    applyPoses(renderer, wasm.graduation_poses(reducedMotion ? 0 : (performance.now() - graduationStart) / 1000));
    renderer.hudSource = () => new Uint32Array(columns * rows * 3);
  } else if (sceneMode === 'intro') {
    const t = introTime();
    setCameraFrom(renderer, wasm.intro_camera(t));
    applyPoses(renderer, wasm.intro_poses(t));
    renderer.hudSource = () => wasm.intro_hud(t, columns, rows, uiLang);
  } else if (sceneMode === 'menu') {
    const time = (performance.now() - menuMotionStart) / 1000;
    if (params.get('interior') === '1') {
      renderer.setCamera(JSON.parse(wasm.interior_camera_at(time, reducedMotion)));
    } else {
      renderer.setCamera(JSON.parse(wasm.menu_camera_at(time, reducedMotion)));
      applyPoses(renderer, wasm.menu_wind_poses(time, reducedMotion));
    }
    renderer.hudSource = () => menuHud(columns, rows);
  } else if (sceneMode === 'interior' || sceneMode === 'entrance') {
    const camera = interiorWalk.camera();
    if (sceneMode === 'interior') renderer.updateObject(156200,{visible:hasLegal(view,'TakeHiddenPage')});
    sound.setListener(camera);
    setCameraFrom(renderer, camera);
    if (sceneMode === 'entrance') {
      applyPoses(renderer, wasm.entrance_wind_poses(performance.now() / 1000, reducedMotion));
    }
    if (journeyDoor) {
      const angle = journeyDoorAngle();
      applyPoses(renderer, sceneMode === 'entrance' ? wasm.entrance_door_poses(angle) : wasm.interior_door_poses(angle));
    }
    const interior = () => openingJourney
      ? wasm.journey_route_hud(uiLang, columns, rows, touchInput, sceneMode === 'entrance', journeyRoute(), journeyHelpVisible)
      : wasm.interior_hud(uiLang, columns, rows, touchInput);
    renderer.hudSource = menuOpen ? () => layered(interior(), menuHud(columns, rows)) : interior;
  } else if (sceneMode === 'hallway') {
    let camera = wasm.hallway_camera(walkPose[0], walkPose[1], walkPose[2], view?.night_gaze_lowered ? -0.34 : walkCameraPitch, prepBlend);
    let physicalProgress = null;
    let physicalSurface = null;
    if (documentFocusActive()) {
      const progress = reducedMotion ? 1 : Math.min(1, (performance.now() - documentFocus.started) / 500);
      camera = wasm.reading_camera(camera, graphicsView.clientWidth / Math.max(1, graphicsView.clientHeight), documentFocus.kind, progress);
      if (['notice', 'register', 'baobab'].includes(documentFocus.kind)) {
        physicalSurface = documentFocus.kind;
        physicalProgress = progress;
      }
    }
    const physicalReady = physicalProgress !== null && physicalProgress >= 1;
    const noticeReading = physicalReady && physicalSurface === 'notice';
    const registerReading = physicalSurface === 'register';
    const baobabReading = physicalSurface === 'baobab';
    const physicalSheet = physicalReady
      ? Array.from(wasm.document_sheet_cells(camera, graphicsView.clientWidth / Math.max(1, graphicsView.clientHeight), physicalSurface, columns, rows))
      : [];
    if (renderer.noticeReading !== noticeReading) {
      for (let id = 87112; id <= 87120; id++) renderer.updateObject(id, { visible: !noticeReading });
      renderer.noticeReading = noticeReading;
    }
    if (graphicsTicket > 0 && renderer.registerReading !== registerReading) {
      renderer.updateObject(99010, { visible: registerReading });
      renderer.registerReading = registerReading;
    }
    if (graphicsTicket > 0 && renderer.baobabReading !== baobabReading) {
      renderer.updateObject(99011, { visible: baobabReading });
      renderer.baobabReading = baobabReading;
    }
    if (graphicsTicket === 0) {
      const face = animateWaitingStudent(renderer, performance.now() / 1000, reducedMotion);
      if (pavelOpen && face) camera.set([face[0], face[1] - 0.14, face[2]], 3);
    }
    sound.setListener(camera);
    setCameraFrom(renderer, camera);
    if (corridorRevealStart !== null) {
      const progress = Math.min(1, (performance.now() - corridorRevealStart) / 700);
      applyPoses(renderer, wasm.hallway_reveal_poses(walkPose[0], walkPose[1], walkPose[2], progress));
      if (progress >= 1) corridorRevealStart = null;
    }
    if (!hubMode) applyPoses(renderer, wasm.prep_page_poses(prepTurn() ?? 0));
    if (hubDoorPoses) applyPoses(renderer, hubDoorPoses);
    if (hubMode) {
      applyPoses(renderer, wasm.hallway_passerby_poses(hallwayPasserbyAge(view?.ticket_index ?? 0, hallwayPasserbyElapsed(), reducedMotion)));
    }
    if ((view?.ticket_index ?? 0) > 0) {
      const progress = view?.helper_door_seen ? helperDoorProgress() : 0;
      applyPoses(renderer, wasm.helper_door_poses(progress));
    }
    renderer.updateObject(9320, { visible: hubMode && hasLegal(view, 'TakeCoin') });
    if (graphicsTicket > 0) {
      const active = !!view?.corridor_pending && !view.labyrinth;
      const student = active && (!view.silent_student_met || (view.silent_student_helped && view.silent_student_met === 1));
      const radiator = hasLegal(view,'RadiatorNotes');
      const request = active && view.legal.some(a => a.ToggleSecondArgument);
      if (!landing.hidden) {
        applyPoses(renderer,wasm.landing_poses(...walkPose,canvas.clientWidth/Math.max(1,canvas.clientHeight),columns,rows));
        renderer.signsVisible = true;
      } else if (renderer.signsVisible && !maze) {
        for (let i=0;i<8;i++) renderer.updateObject(156100+i,{visible:false});
        renderer.signsVisible = false;
      }
      const visible = [student,active && !view.board_answered,active && !view.coatroom_traded,active];
      const key = [...visible,radiator,request].join();
      if (renderer.clueKey !== key) {
        for (let i=0;i<20;i++) renderer.updateObject(156000+i,{visible:visible[i<12?0:i<17?1:i===17?2:3]});
        for (let id=156020;id<=156030;id++) renderer.updateObject(id,{visible:student});
        for (const id of [156031,156032]) renderer.updateObject(id,{visible:radiator && !maze});
        renderer.updateObject(156033,{visible:request});
        renderer.clueKey = key;
      }
    }
    if (graphicsTicket === 2) {
      renderer.updateObject(9552, { visible: !!view.night_corridor_pending && view.night_bell_stage === 3 });
      renderer.updateObject(9390, { visible: !!view.night_corridor_pending && !view.chalk_taken });
      if (nightPresence(view)) {
        const advanced = !!view.night_bells_enabled && view.night_bell_stage === 3;
        const progress = nightPresenceMotionProgress();
        applyPoses(renderer, wasm.night_presence_motion_poses_at(advanced, progress ?? 0, !!view.night_presence_approached));
      }
      for (let id = 9550; id <= 9551; id++) {
        renderer.updateObject(id, { visible: !!view.night_escape_pending && nightPresence(view) });
      }
      for (let id = 9590; id <= 9593; id++) {
        renderer.updateObject(id, { visible: nightPresence(view) });
      }
      const circleKey = `${!!view.night_circle_required}|${view.circle_segments ?? 0}|${!!view.night_corridor_pending}`;
      if (renderer.circleKey !== circleKey) {
        renderer.circleKey = circleKey;
        const mask = view.circle_segments ?? 0;
        for (let index = 0; index < 24; index++) {
          const gap = [0, 8, 16].indexOf(index);
          renderer.updateObject(9500 + index, { visible: !!view.night_circle_required && (gap < 0 || !!(mask & (1 << gap))) });
        }
        for (let segment = 0; segment < 3; segment++) {
          renderer.updateObject(9580 + segment, { visible: !!view.night_circle_required && !!view.night_corridor_pending && !(mask & (1 << segment)) });
        }
      }
    }
    for (let id = 9310; id <= 9313; id += 1) {
      renderer.updateObject(id, { visible: !!view?.corridor_looped });
    }
    const alteredRooms = ['Seeking', 'Reviewed', 'Enrolled', 'Graduated'].includes(view?.register_errand);
    updateHallwayScene(renderer, { doorPoses, lang: uiLang, labels, alteredRooms });
    const hallway = () => wasm.hallway_hud(JSON.stringify({
      lang: uiLang, columns, rows, touch: touchInput, manual: manualWalk, hub_mode: hallwayWalkStrip(), door_ready: waitingAtDoor,
      message: waitingAtDoor && readingsLeft(view)
        ? (uiLang === 'ru'
          ? (touchInput ? 'КОСНИТЕСЬ ДВЕРИ - ВОЙТИ БЕЗ КОНСПЕКТА' : 'ENTER - ВОЙТИ БЕЗ КОНСПЕКТА')
          : (touchInput ? 'TAP THE DOOR TO ENTER WITHOUT NOTES' : 'ENTER - TAKE EXAM WITHOUT NOTES'))
        : walkMessage,
      hints: hallwayHints(),
      night_presence: nightPresence(view), night_gaze_lowered: !!view?.night_gaze_lowered,
      ticket_door: hubMode && hubDoor() >= 0 ? hubDoor() : null,
      notice_open: noticeOpen, baobab_open: baobabOpen, honour_board_open: honourBoardOpen, ticket_index: view?.ticket_index ?? 0,
      document_transition: physicalProgress !== null && physicalProgress < 1,
      document_sheet: physicalSheet.length === 4 ? physicalSheet : null,
      coin_open: coinOpen, coin_stage: coinStage,
      pavel_open: pavelOpen, pavel_stage: pavelStage,
      night_reflection_open: nightReflectionOpen,
      night_ledger_open: nightLedgerOpen,
      night_presence_approached: !!view?.night_presence_approached,
      night_escape_notice: !!view?.night_escape_pending && !!view?.night_escape_clue_enabled && !!view?.night_escape_notice_read,
      student_paper_open: studentPaperOpen,
      register_open: registerOpen,
      archive_open: archiveOpen,
      archive_drying: archiveOpen && !reducedMotion && !archiveProcedureDone,
      archive_pending: !!view?.archive_pending,
      archive_released: !!view?.archive_released,
      register_errand: view?.register_errand ?? 'Dormant',
      window_open: windowOpen,
      tie_open: tieOpen,
      window_invocations: view?.window_invocations ?? 0,
      window_question: view?.window_question ?? "",
      corridor_looped: !!view?.corridor_looped,
        archive_annotation: view?.archive_annotation ?? false,
      prior_failures: view?.prior_failures ?? 0,
      paper_seed: view?.seed >>> 0,
      corridor_pending: !!view?.corridor_pending,
      notice_read: !!view?.notice_read,
      need_changed_notice: !!view?.need_changed_notice,
      prep: view && prepReady() ? prepInput(view) : null,
      quiet: notebookOpen || !!entryAnimation || (!prepReady() && (preparing() || prepBlend > 0)),
      notebook: notebookOpen && view ? {
        cards: view.notebook_cards, selected: notebookSelected, editable: view.notebook_editable,
        leaf: leaf && {title: leaf.title, text: leaf.text, action: leaf.rows[leaf.index]?.label ?? '',
          number: leaf.index + 1, count: leaf.rows.length},
        readings: !tradeRows && (readingsLeft(view) || prepRows(view).length > 0), drag: notebookDrag?.ghost,
      } : null,
      inventory: inventoryOpen && !notebookOpen && view ? { grades: view.grades, tickets: view.ticket_count, deck: view.deck, page: inventoryPage,
        can_tie: hasLegal(view, 'TieGradebook'), tied: view.gradebook_tied,
        notice_read: view.notice_read, changed_notice_read: view.changed_notice_read, student_paper_read: view.student_paper_read, coin_taken: view.coin_taken,
        future_signature_found: view.future_signature_found, night_escape_notice_read: view.night_escape_notice_read, night_reflection_seen: view.night_reflection_seen, night_ledger_read: view.night_ledger_read,
        certified: (view.questions ?? []).filter(q => q.proof_complete).map(q => q.implication?.theorem || q.title) } : null,
      carried_composure: view && view.ticket_index > 0 ? [view.composure, view.max_composure] : null,
    }));
    renderer.hudSource = menuOpen ? () => layered(hallway(), menuHud(columns, rows))
      : view.labyrinth || entryAnimation?.phase === 'landing' ? () => new Uint32Array(columns * rows * 3) : hallway;
  } else {
    setExamCamera(renderer, renderer.frame[11]);
    applyFatigueVision(view);
    trackTurn(view);
    if (!departure && !roomWalk && activeReply() == null) updateSpeech(view);
    const input = examInput(columns, rows);
    const presentationTime = performance.now();
    // The examiner turns from the board to the candidate as they sit down,
    // checks the clock when the turn is over, and writes the answer down
    // while the sheet is in front of them.
    const turn = examEntryProgress == null ? 1 : examEntryProgress;
    const hand = currentAcceptedPulse();
    const review = registerReviewCues();
    const write = Math.max(hand ? Math.sin(Math.min(1, hand.progress) * Math.PI) : 0, review[1]);
    const talking = !reducedMotion && (lastReactionTicket === null || lastReactionTicket === view.ticket_index) && speechText !== dismissedSpeech && (sound.speechPlaying() || speaking()) ? 1 : 0;
    examinerControls.set([stampProgress(), wasm.examiner_kindness(view.ticket_index), turn, Math.max(clockGlance(), review[0]), write, talking]);
    const examinerPoses = wasm.examiner_talking_poses(reducedMotion ? 0 : performance.now() / 1000, view.ticket_index, examinerControls);
    if (roomWalk) {
      // Move the entire group, including unscaled parts, out of the room until the next seated pose.
      for (let at=1; at+22<=examinerPoses.length; at+=22) {
        if (examinerPoses[at] !== 5000) examinerPoses[at+3] -= 20;
      }
    }
    applyPoses(renderer, examinerPoses);
    if (!reducedMotion && redMark.start && redMark.kind === 0) {
      applyPoses(renderer, wasm.examiner_intervention_poses(examinerPoses, view.ticket_index, redMarkProgress()));
    }
    if (view.ticket_index === 2) {
      applyPoses(renderer, wasm.intervention_sleeve_poses(redMark.lane, !reducedMotion && redMark.kind === 0 ? redMarkProgress() : 0));
    }
    const realityKey = `${view.seed}:${view.ticket_index}:${view.turn}:${view.prior_failures ?? 0}`;
    if (realityPoseKey !== realityKey) {
      realityPoses = wasm.exam_reality_poses(save);
      realityPoseKey = realityKey;
    }
    if (realityPoses) applyPoses(renderer, realityPoses);
    if (defeatSequence && !reducedMotion) {
      const collapse = defeatCollapseProgress();
      applyPoses(renderer, wasm.defeat_floor_poses(collapse));
      if (collapse > 0) applyPoses(renderer, wasm.defeat_furniture_poses(collapse));
    }
    if (defeatSequence) {
      const collapse = defeatCollapseProgress();
      applyPoses(renderer, wasm.defeat_trace_poses(view.ticket_index, reducedMotion ? (collapse > 0.02 ? 0.2 : 0) : collapse));
      if (!reducedMotion) applyPoses(renderer, wasm.defeat_scene_poses(view.ticket_index, collapse));
    }
    applyPoses(renderer, wasm.clock_poses(view.clock_minutes ?? 0));
    // Duel v2 slips/clash (D101/D102): professor paper above each sheet.
    {
      let mask = 0;
      let branchesMask = 0;
      for (const argument of view.arguments ?? []) {
        if (argument.standing > 0 && !argument.concealed) mask |= 1 << { Left: 0, Center: 1, Right: 2 }[argument.lane];
        for (const [branchIndex, branch] of (argument.branches ?? []).entries()) {
          if (branch.standing > 0) branchesMask |= 1 << ({ Left: 0, Center: 1, Right: 2 }[argument.lane] * 2 + Math.min(1, branchIndex));
        }
      }
      let clashLane = -1;
      let clashProgress = -1;
      if (duelClash && !reducedMotion) {
        clashLane = duelClash.lane;
        clashProgress = Math.min(1, (performance.now() - duelClash.start) / 700);
        if (clashProgress >= 1) duelClash = null;
      }
      let placeLane = -1;
      let placeProgress = -1;
      if (duelPlace && !reducedMotion) {
        placeLane = duelPlace.lane;
        placeProgress = Math.min(1, (performance.now() - duelPlace.start) / 600);
        if (placeProgress >= 1) duelPlace = null;
      }
      applyPoses(renderer, wasm.duel_poses(mask, clashLane, clashProgress, placeLane, placeProgress, branchesMask));
    }
    const wipe = wipeAmount();
    const dust = glance.erase ? boardChalkEraseProgress() : wipe;
    applyPoses(renderer, wasm.dust_poses(reducedMotion ? 0 : dust, glance.lane));
    if (wipe > 0) applyPoses(renderer, wasm.chalk_wipe_poses(view.ticket_index, wipe));
    const ticketPaper = ticketPaperProgress();
    if (ticketPaper >= 0) applyPoses(renderer, wasm.ticket_paper_poses(ticketPaper));
    if (view.ticket_index === 1) {
      const progress = view.register_errand === 'Returned' && !registerPlacementPending
        ? registerPaperProgress() : -1;
      // ?registerReview=<seconds> pins the review age for captures (like ?hour=).
      const forcedAge = Number(params.get('registerReview'));
      const age = params.has('registerReview') && Number.isFinite(forcedAge) ? forcedAge
        : registerReviewStart === null ? -1 : (performance.now() - registerReviewStart) / 1000;
      if (graphicsView.clientWidth / Math.max(1, graphicsView.clientHeight) >= 0.85) {
        applyPoses(renderer, wasm.register_hand_poses(reducedMotion ? 0 : performance.now() / 1000, age));
        applyPoses(renderer, wasm.register_interaction_poses(progress, age));
      } else {
        // The examiner's left hand is outside the portrait frustum: lift
        // the register partway toward the signature view instead of
        // pulling it off screen to the hand.
        applyPoses(renderer, wasm.register_portrait_poses(progress, age));
      }
    } else registerPaperStart = null;
    if (departure) applyPoses(renderer, wasm.gradebook_poses(departureProgress));
    else if (archiveOpen && !reducedMotion && !archiveProcedureDone) {
      applyPoses(renderer, wasm.gradebook_poses(Math.min(1, archiveDryingMs / 8000)));
    }
    applyPoses(renderer, wasm.fluorescent_poses(
      reducedMotion ? 1.0 : presentationTime / 1000,
      reducedMotion ? -1 : lampFlickerAge(),
      reducedMotion ? 0 : lampFlickerStrength,
    ));
    // Use the scene actually installed, not the just-committed view. A reward
    // that opens ticket 4 sets the commission cue while the departure still
    // shows ticket 3's scene; 8020..8027 do not exist there. The object check
    // is a second guard against any stale scene/cue pairing.
    if (graphicsTicket >= 3 && renderer.hasObject(8020)) {
      applyPoses(renderer, wasm.commission_shadow_poses(
        reducedMotion ? -1 : institutionalShadowAge(),
      ));
    } else {
      const shadowKind = institutionalShadowKind === 3 ? 0 : institutionalShadowKind;
      applyPoses(renderer, wasm.silhouette_poses(
        reducedMotion ? -1 : institutionalShadowAge(),
        reducedMotion ? 0 : shadowKind,
      ));
    }
    applyPoses(renderer, wasm.red_mark_poses(redMark.lane, redMark.kind, redMarkProgress()));
    const inkFlecks = wasm.red_ink_flecks(redMark.lane, redMark.active && redMark.kind === 0 ? redMarkProgress() : 0);
    applyPoses(renderer, inkFlecks);
    const writtenRigor = glance.rigor;
    if (glance.erase) {
      applyPoses(renderer, wasm.board_chalk_erase_poses(
        writtenRigor?.remaining ?? 0,
        writtenRigor?.required ?? 0,
        glance.lane,
        boardChalkProgress(),
        boardChalkEraseProgress(),
      ));
    } else {
      applyPoses(renderer, wasm.board_chalk_poses(
        writtenRigor?.remaining ?? 0,
        writtenRigor?.required ?? 0,
        glance.lane,
        boardChalkProgress(),
      ));
    }
    applyPoses(renderer, wasm.pencil_strike_poses(pencilStrikeProgress(), pencilStrikeLane));
    const tablePoses = wasm.exam_poses(presentedJson(), input);
    selectedObject = updateExamScene(renderer, view, selectedUid, uiLang, labels, tablePoses);
    if (defeatSequence && !reducedMotion && defeatCollapseProgress() > 0) {
      const collapse = defeatCollapseProgress();
      // Construct the static table poses once per defeat; subsequent frames
      // only translate the already-authored packet with its floor slab.
      if (!defeatSequence.tablePoses) defeatSequence.tablePoses = wasm.defeat_table_poses(view.ticket_index, 0);
      applyPoses(renderer, wasm.defeat_shift_poses(defeatSequence.tablePoses, collapse));
      applyPoses(renderer, wasm.defeat_shift_poses(examinerPoses, collapse));
      applyPoses(renderer, wasm.defeat_shift_poses(tablePoses, collapse));
      applyPoses(renderer, wasm.defeat_shift_poses(wasm.defeat_trace_poses(view.ticket_index, collapse), collapse));
      applyPoses(renderer, wasm.defeat_shift_poses(wasm.red_mark_poses(redMark.lane, redMark.kind, redMarkProgress()), collapse));
      applyPoses(renderer, wasm.defeat_shift_poses(inkFlecks, collapse));
    }
    // Hiding the hand puts the held cards (faces 200-204, backs 400-404) away so
    // the sheets on the table can be read; reward choices are always shown.
    const showHand = !roomWalk && activeReply() == null && !defeatSequence && !departure && !registerStand && (!handHidden || view.phase === 'Reward');
    // Poses re-show their objects, so a hidden hand is re-hidden every frame.
    if (!showHand || renderer.handShown !== showHand) {
      renderer.handShown = showHand;
      for (let slot = 0; slot < 5; slot++) {
        renderer.updateObject(200 + slot, { visible: showHand });
        renderer.updateObject(400 + slot, { visible: showHand });
      }
    }
    const departureCamera = departure?.renderCamera;
    const departureAspect = frameExamAspect;
    const exam = () => departure
      ? wasm.gradebook_hud(departureCamera, departureAspect, departure.grade,
        uiLang, departureProgress, columns, rows)
      : wasm.exam_hud(presentedJson(), examInput(columns, rows));
    renderer.hudSource = defeatSequence
      ? () => defeatCollapseProgress() < 0.12 ? wasm.defeat_hud(save, uiLang, columns, rows) : new Uint32Array(columns * rows * 3)
      : registerStand ? () => new Uint32Array(columns * rows * 3)
        : menuOpen ? () => layered(exam(), menuHud(columns, rows)) : exam;
  }
  const field = fieldState(view);
  fieldFrame = field ? JSON.stringify(field) : null;
  if (fieldFrame) {
    const base = renderer.hudSource;
    const frame = fieldFrame;
    renderer.hudSource = () => {
      const overlay = wasm.field_hud(frame,columns,rows);
      return field.record || field.board || field.offer || field.search != null ? overlay : layered(base(),overlay);
    };
  }
  const text = {
    columns,
    rows,
    mode: displayMode,
    glyphs: true,
    surface: true,
  };
  textPresenter.configureSurface(renderer);
  const nativeSurface = renderer.textEncoder.supportsSurface(displayMode);
  const { shadowLights, faceDetail } = DETAIL[qualityLevel];
  const options = { time: sceneMode === 'exam' && !reducedMotion ? performance.now() / 1000 : 0,
    selected: selectedObject, shadowLights, faceDetail, present: false, text };
  if (nativeSurface && renderer.immediateText) {
    // Submit HUD and scene together. queueGraphics coalesces new requests until
    // this frame's selectable text settles, including before a resize or cut.
    text.hud = renderer.hudSource?.(columns, rows);
    await renderer.immediateText.presentImmediate(textPresenter, options);
    return;
  }
  text.glyphs = !nativeSurface;
  renderer.render(options);
  // Native cells are read back for the HUD, then shown in one glyph pass.
  // Rendering them before the HUD caused a visible two-frame blink.
  if (nativeSurface) renderer.presentingGlyphs = true;
  await textPresenter.draw(renderer);
  if (renderer.surfaceGpu) {
    await renderer.presentHudCells(textPresenter.cpuCells, textPresenter.columns, textPresenter.rows);
  }
}

async function queueGraphics(view) {
  if (graphicsFailure) return;
  graphicsPendingView = gradebookDeparture?.view ?? view;
  if (graphicsRendering) return;
  graphicsRendering = true;
  try {
    const renderer = await ensureGraphicsRenderer();
    while (graphicsPendingView) {
      const pending = graphicsPendingView;
      graphicsPendingView = null;
      if (resizePending) resizeGraphics(renderer);
      await drawGraphics(renderer, pending);
    }
  } catch (error) {
    graphicsPendingView = null;
    graphicsFailure = error;
    setGraphicsError(str('graphicsError', error.message || error));
  } finally {
    graphicsRendering = false;
    if (graphicsPendingView) void queueGraphics(graphicsPendingView);
  }
}

function selectCard(card, inspectFirst = false) {
  if (selectedUid !== card.instance_id) sound.sfx('sfx_paper_rustle', 0.26);
  if (inspectFirst) {
    if (selectedUid === card.instance_id) {
      if (card.playable && !card.needs_target) {
        dispatch({ PlayCard: { instance_id: card.instance_id, lane: null } });
      } else {
        cancelSelection();
      }
    } else {
      inspectedReward = null;
      selectedUid = card.instance_id;
      setStatus('');
      show();
    }
    return;
  }
  // Clicking the chosen card again puts it back in the hand.
  if (selectedUid === card.instance_id) {
    cancelSelection();
    return;
  }
  if (!card.playable) {
    setStatus(str('notPlayable', card.name));
    // The examiner crosses out the argument that cannot be used. The card
    // keeps its own footer (the reason it is unplayable).
    rejectCard({ PlayCard: { instance_id: card.instance_id } }, '');
    show();
    return;
  }
  if (!card.needs_target) {
    dispatch({ PlayCard: { instance_id: card.instance_id, lane: null } });
    return;
  }
  selectedUid = card.instance_id;
  setStatus(str('select', card.name));
  show();
}

// Tab / Shift+Tab move the selection along the hand; Enter then
// plays an untargeted card (a targeted one waits for Q/W/E).
function stepHandSelection(direction) {
  const view = currentView();
  if (!view) return;
  const count = view.phase === 'Reward' ? view.reward_choices.length : view.hand.length;
  if (count === 0) return;
  handHidden = false;
  const current = view.phase === 'Reward'
    ? inspectedReward
    : view.hand.findIndex((card) => card.instance_id === selectedUid);
  const next = current === null || current < 0
    ? (direction > 0 ? 0 : count - 1)
    : (current + direction + count) % count;
  if (view.phase === 'Reward') {
    inspectedReward = next;
    selectedUid = null;
    hoverTarget = null;
    setStatus('');
    show();
    return;
  }
  const card = view.hand[next];
  selectedUid = card.instance_id;
  inspectedReward = null;
  setStatus(retractSelect || card.playable ? '' : str('notPlayable', card.name));
  show();
}

function confirmOrDismiss() {
  const view = currentView();
  if (view?.phase === 'Reward' && inspectedReward !== null) {
    const reward = view.reward_choices[inspectedReward];
    if (reward) dispatch({ TakeReward: { card_def_id: reward.def_id } });
    return;
  }
  const card = view?.hand?.find((entry) => entry.instance_id === selectedUid);
  if (retractSelect && card) {
    dispatch({ RetractObjection: { instance_id: card.instance_id } });
    return;
  }
  if (card?.playable && !card.needs_target) {
    dispatch({ PlayCard: { instance_id: card.instance_id, lane: null } });
    return;
  }
  dismissSpeech();
}

function chooseHand(index, inspectFirst = false) {
  handHidden = false;
  const view = currentView();
  if (!view) return;
  if (retractSelect) {
    const card = view.hand[index];
    if (card) dispatch({ RetractObjection: { instance_id: card.instance_id } });
    return;
  }
  if (view.phase === 'Reward') {
    const reward = view.reward_choices[index];
    if (reward && inspectFirst && inspectedReward !== index) {
      inspectedReward = index;
      selectedUid = null;
      hoverTarget = null;
      setStatus('');
      show();
    } else if (reward) {
      const pick = view.legal.find(action => action?.TakeReward?.card_def_id === reward.def_id);
      if (pick) dispatch(pick);
    }
    return;
  }
  const card = view.hand[index];
  if (card) selectCard(card, inspectFirst);
}

function laneAction(key, contest = false) {
  const lane = LANES[key.toLowerCase()];
  if (!lane) return;
  if (retractSelect) {
    setStatus(str('crossSelect'));
    show();
    return;
  }
  const view = currentView();
  if (selectedUid == null) {
    // An empty-hand tap inspects this sheet. Even a single available
    // concession or discard needs a separate, deliberate choice.
    if (canOpenOptions) {
      const replies = extraChoices(view, uiLang === 'ru').filter(row => row.target === lane || (row.argument && !row.target));
      if (replies.length) return openOptions(replies);
    }
    setStatus(str('chooseFirst'));
    show();
    return;
  }
  // Duel v2 (D101 input): Shift+lane contests the examiner argument standing
  // on that lane with the selected card instead of playing it on the question.
  if (contest) {
    chooseResponse(({kind, args, target}) => (kind === 'ContestArgument' || kind === 'ContestBranch')
      && args.instance_id === selectedUid && target === lane);
    return;
  }
  const question = view?.questions.find((entry) => entry.lane === lane);
  if (question?.solved) {
    setStatus(str('laneSolved'));
    show();
    return;
  }
  dispatch({ PlayCard: { instance_id: selectedUid, lane } });
}

// ----- sound setting (Rust menu owns the toggle; the browser plays or not) -----

// Picture detail from Settings: 0 low, 1 medium, 2 high, 3 very high.
const RESOLUTION_KEY = 'an-exam-resolution';
const QUALITY_KEY = 'an-exam-quality';
const DETAIL = [
  { shadowLights: 1, faceDetail: 'ellipsoid', dotFill: 0 },
  { shadowLights: 2, faceDetail: 'ellipsoid', dotFill: 0 },
  { shadowLights: 12, faceDetail: 'adaptive', dotFill: 0.72 },
  { shadowLights: 16, faceDetail: 'full', dotFill: 0.9 },
];
function storedLevel(key) {
  try {
    const raw = localStorage.getItem(key);
    if (/^[0-3]$/.test(raw)) return Number(raw);
  } catch { /* default */ }
  return 2;
}
let resolutionLevel = storedLevel(RESOLUTION_KEY);
let qualityLevel = storedLevel(QUALITY_KEY);

function setDetail(key, level) {
  if (key === RESOLUTION_KEY) resolutionLevel = level;
  else qualityLevel = level;
  try { localStorage.setItem(key, String(level)); } catch { /* ignore */ }
  resizePending = true;
  show();
}

let soundOn = true;
try { soundOn = localStorage.getItem(SOUND_KEY) !== 'off'; } catch { /* default on */ }
sound.setMuted(!soundOn);

// Settings-menu voice rows (V012/V018) read host state at each sync.
function menuVoicePackState() {
  const state = sound.voicePackStatus().state;
  return state === 'ready' ? 1 : state === 'loading' ? 0 : 2;
}

function setSound(on) {
  soundOn = on;
  sound.setMuted(!on);
  try { localStorage.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch { /* ignore */ }
  if (on && sceneMode === 'exam' && speechText && speechText !== dismissedSpeech) {
    speechText = '';
    speechStart = 0;
  }
  if (on && sceneMode === 'hallway') {
    const soundCueActive = walkMessage === nightOccupancyCue?.text || walkMessage === labels.msg_coin_warning;
    if (soundCueActive) walkMessage = walkHint();
  }
  show();
}

function setReducedMotion(on) {
  reducedMotion = on;
  if (on) {
    if (registerStand) finishRegisterStand();
    lampFlickerStart = 0;
    lampFlickerStrength = 0;
    institutionalShadowStart = 0;
    institutionalShadowKind = 0;
    glance.start = 0;
    glance.written = glance.rigor !== null;
    glance.erased = glance.erase;
    clockGlanceStart = 0;
    registerReviewStart = null;
    registerPaperStart = null;
    if (chalkWiped) wipeStart = performance.now() - WIPE_SECONDS * 1000;
    if (ticketPaperStart !== null) ticketPaperStart = performance.now() - TICKET_PAPER_SECONDS * 1000;
    hallwayPasserbyPending = false;
    hallwayPasserbyStart = null;
    nightPresenceMotionStart = null;
  }
  try { localStorage.setItem(REDUCED_MOTION_KEY, on ? 'on' : 'off'); } catch { /* ignore */ }
  menuSession?.sync(uiLang, displayMode === 'braille', soundOn, resolutionLevel, qualityLevel, reducedMotion, Math.round(sound.getSpeechVolume() * 4), menuVoicePackState());
  show();
}

// ----- a solved question: the camera turns to the board, chalk dust rises -----

const GLANCE_SECONDS = 1.2;
const CHALK_ERASE_SECONDS = 1.2;
const CHALK_ERASE_WRITE_END = 0.28;
const CHALK_ERASE_END = 0.70;
const glance = { start: 0, lane: 1, rigor: null, written: false, erase: false, erased: false, keepTable: false };

function glanceProgress() {
  if (!glance.start) return 0;
  const duration = glance.erase ? CHALK_ERASE_SECONDS : GLANCE_SECONDS;
  const p = (performance.now() - glance.start) / 1000 / duration;
  if (p >= 1) {
    glance.start = 0;
    glance.written = true;
    glance.erased = glance.erase;
  }
  return Math.min(p, 1);
}

function boardChalkProgress() {
  if (!glance.rigor) return 0;
  if (glance.written) return 1;
  const progress = glanceProgress();
  if (glance.erase) return Math.max(0, Math.min(1, progress / CHALK_ERASE_WRITE_END));
  return Math.max(0, Math.min(1, (progress - 0.25) / 0.33));
}

function boardChalkEraseProgress() {
  if (!glance.erase) return 0;
  if (glance.erased) return 1;
  const progress = glanceProgress();
  return Math.max(0, Math.min(1,
    (progress - CHALK_ERASE_WRITE_END) / (CHALK_ERASE_END - CHALK_ERASE_WRITE_END)));
}

// Up fast, hold, back down: 0..1..0.
function glanceBlend() {
  const p = glanceProgress();
  if (glance.keepTable) return 0;
  if (p <= 0 || p >= 1) return 0;
  return p < 0.25 ? p / 0.25 : p < 0.7 ? 1 : (1 - p) / 0.3;
}

// The examiner checks the clock when the turn is over: the head turns and
// comes back. Rust owns the turn; JS only times it. It waits for the camera
// to come back from the damage first, or the glance happens off screen.
let clockGlanceStart = 0;
const CLOCK_GLANCE_SECONDS = 1.4;
const CLOCK_GLANCE_DELAY = 3000;

function clockGlance() {
  if (!clockGlanceStart) return 0;
  const age = Math.max(0, (performance.now() - clockGlanceStart) / 1000);
  if (age >= CLOCK_GLANCE_SECONDS) { clockGlanceStart = 0; return 0; }
  // In and back out: a quick look, then the eyes return to the candidate.
  return Math.sin((age / CLOCK_GLANCE_SECONDS) * Math.PI);
}

// The examiner wipes the subject chalk left to right when a question is solved.
let chalkWiped = false;
let wipeStart = 0;
const WIPE_SECONDS = 0.5;

function wipeAmount() {
  if (!chalkWiped) return 0;
  return Math.min(1, (performance.now() - wipeStart) / 1000 / WIPE_SECONDS);
}

function startGlance(events, beforeView, afterView) {
  if (events.some(event => event && typeof event === 'object' && event.TurnEnded) && !reducedMotion) {
    clockGlanceStart = performance.now() + CLOCK_GLANCE_DELAY;
  }
  if (events.some(event => event && typeof event === 'object' && event.QuestionSolved)) {
    chalkWiped = true;
    wipeStart = performance.now() - (reducedMotion ? WIPE_SECONDS * 1000 : 0);
  }
  if (reducedMotion) return;
  const solved = events.find((event) => typeof event === 'object' && event.QuestionSolved);
  const landed = events.find((event) => typeof event === 'object' && event.ObjectionLanded);
  const challenged = events.find((event) => typeof event === 'object' && event.ProofChallengeLanded);
  let lane;
  let question;
  let erase = false;
  if (solved) {
    lane = solved.QuestionSolved.lane;
    question = afterView?.questions?.find((item) => item.lane === lane);
  } else if (landed) {
    lane = landed.ObjectionLanded.lane;
    const before = beforeView?.questions?.find((item) => item.lane === lane);
    const after = afterView?.questions?.find((item) => item.lane === lane);
    if (!before || !after || before.rigor_remaining >= after.rigor_remaining) return;
    question = before;
    erase = true;
  } else if (challenged) {
    lane = challenged.ProofChallengeLanded.lane;
    const before = beforeView?.questions?.find((item) => item.lane === lane);
    const after = afterView?.questions?.find((item) => item.lane === lane);
    if (!before || !after || before.rigor_remaining >= after.rigor_remaining) return;
    question = before;
    erase = true;
  } else {
    const pressure = events.filter(event => event && typeof event === 'object' && event.PressureApplied?.damage > 0)
      .map(event => event.PressureApplied).sort((a, b) => b.damage - a.damage)[0];
    if (!pressure) return;
    lane = pressure.lane;
    question = afterView?.questions?.find(item => item.lane === lane);
  }
  const index = ['Left', 'Center', 'Right'].indexOf(lane);
  glance.lane = index < 0 ? 1 : index;
  glance.rigor = question ? {
    remaining: question.rigor_remaining,
    required: question.rigor_required,
  } : null;
  glance.erase = erase;
  // A challenged or pressured sheet stays in view while the examiner marks it.
  glance.keepTable = !solved;
  glance.erased = false;
  glance.written = false;
  glance.start = performance.now();
}

// ----- examiner speech: Rust writes the lines; JS times the typing and playback -----

let speechText = '';
let speechStart = 0;
let spokenChallenge = null;
let idleAfterReaction = null;

function challengeKey(view) {
  const challenge = view?.pending_objection;
  return challenge ? `${view.ticket_index}:${challenge.lane}:${challenge.due_turn}` : null;
}

// The turn banner appears when the turn changes; JS only keeps the clock.
let lastTurn = -1;
let turnStart = 0;

function trackTurn(view) {
  if (!view) return;
  if (view.turn !== lastTurn) {
    lastTurn = view.turn;
    turnStart = performance.now();
  }
}

function turnAge() {
  return turnStart ? (performance.now() - turnStart) / 1000 : 99;
}

// The examiner's red pencil: the argument that was refused keeps a strike.
let rejectedUid = null;
let rejectedAt = 0;
let rejectedReason = '';

function rejectCard(action, reason) {
  const uid = action?.PlayCard?.instance_id;
  if (uid == null) return;
  rejectedUid = uid;
  rejectedAt = performance.now();
  rejectedReason = reason || '';
}

function rejectedAge() {
  return rejectedUid ? (performance.now() - rejectedAt) / 1000 : 99;
}

// The grade the examiner stamped on a finished ticket.
let stampedGrade = null;
let stampedAt = 0;

function stampGrade(events) {
  const graded = events?.find((event) => event && typeof event === 'object'
    && ('TicketPassed' in event || 'TicketFailed' in event));
  if (!graded) return;
  const grade = graded.TicketPassed?.grade ?? graded.TicketFailed?.grade;
  if (grade == null) return;
  stampedGrade = grade;
  stampedAt = performance.now();
}

function gradeAge() {
  return stampedGrade == null ? 99 : (performance.now() - stampedAt) / 1000;
}

function speechAge() {
  return speechStart ? (performance.now() - speechStart) / 1000 : 99;
}

function speaking() {
  return speechText && speechAge() < speechText.length / 34 + 0.2;
}

function syncQueuedReaction() {
  const entry = reactionSession ? JSON.parse(reactionSession.current()) : null;
  lastReaction = entry ? (uiLang === 'ru' ? entry.ru : entry.en) : '';
  lastReactionRu = entry?.ru ?? '';
  lastFeedbackEvents = entry?.events ?? [];
  lastFeedbackHistory = !!entry?.history;
  lastReactionPriority = !!entry;
  lastReactionTicket = entry?.ticket ?? null;
  dismissedSpeech = null;
  speechText = '';
  speechStart = 0;
  sound.cancelSpeech();
}

function advanceQueuedReaction() {
  if (!reactionSession?.len()) return false;
  const delivered = speechText;
  const entry = JSON.parse(reactionSession.current());
  if (entry?.events?.some(event => event?.ProofChallengeRaised)) {
    spokenChallenge = challengeKey(currentView());
  }
  reactionSession.advance();
  const leaveForRegister = registerDeparturePending && entry?.events?.includes('RegisterRequested');
  syncQueuedReaction();
  // The current rules state can supply the very same line as an idle hint.
  // Remember the line already delivered so draining the queue does not
  // immediately start its recording a second time.
  if (!reactionSession.len() && delivered) {
    speechText = delivered;
    dismissedSpeech = delivered;
    idleAfterReaction = { save, selectedUid };
  }
  if (leaveForRegister) {
    registerDeparturePending = false;
    startRegisterStand();
  }
  return true;
}

function tickQueuedReaction() {
  if (roomWalk || activeReply() != null) return;
  if (sceneMode !== 'exam' || menuOpen || !reactionSession?.len() || !speechText) return;
  const readingTime = Math.max(4, speechText.length / 16 + 1);
  const maximumTime = Math.max(20, readingTime * 3);
  if (speechAge() >= readingTime && (!sound.speechPlaying() || speechAge() >= maximumTime)) {
    advanceQueuedReaction();
    show();
  }
}

function updateSpeech(view) {
  if (!viewCache?.json || menuOpen) return;
  const line = wasm.examiner_line(viewCache.json, examInput(textPresenter.columns, textPresenter.rows));
  const pending = challengeKey(view);
  if (!pending) spokenChallenge = null;
  if (!lastReactionPriority && idleAfterReaction?.save === save && idleAfterReaction.selectedUid === selectedUid) {
    speechText = line;
    dismissedSpeech = line;
    return;
  }
  if (!lastReactionPriority && pending && pending === spokenChallenge) {
    // A persistent challenge is a state, not a new remark after every card.
    speechText = line;
    dismissedSpeech = line;
    return;
  }
  if (line === speechText) return;
  speechText = line;
  speechStart = performance.now();
  if (!line || params.get('voice') === 'off') { sound.cancelSpeech(); return; }
  const behind = view.ticket_index === 3 && (line.includes('секретарь') || line.includes('secretary')
    || line.includes('behind your back') || line.includes('за вашей спиной'));
  // The experimental performances are Russian, even with English subtitles.
  // Ask the same Rust presenter for its Russian line so dynamic text is never
  // guessed or translated independently in JavaScript.
  let spokenLine = line;
  if (uiLang !== 'ru') {
    try {
      const russianSave = wasm.set_lang(save, 'ru');
      const russianView = wasm.view_json(russianSave);
      spokenLine = wasm.examiner_line(russianView, examInput(textPresenter.columns, textPresenter.rows, 'ru')) || line;
    } catch { /* keep the usual fallback if localization is unavailable */ }
  }
  const spokenLanguage = /[А-Яа-яЁё]/.test(spokenLine) ? 'ru' : uiLang;
  const speakerTicket = lastReactionTicket ?? view.ticket_index;
  // V013: objection/verdict lines preempt; commentary queues behind them.
  const speechPriority = view.pending_objection || lastReactionTicket != null ? 2 : 1;
  void sound.speakLine(spokenLine, String(speakerTicket), spokenLanguage, wasm.examiner_kindness(speakerTicket), true, behind, speechPriority);
}

// ----- examiner life: Rust poses the breathing and the stamp; JS supplies the clock -----

const STAMP_SECONDS = 1.3;
const STAMP_CONTACT_PROGRESS = 0.65;
let stampStart = 0;
let duelClash = null;
let duelPlace = null;
let duelLastLine = '';
const sheetKey = lane => ({Left:'Q', Center:'W', Right:'E'})[lane];
// The same picker serves pointer users and ambiguous keyboard shortcuts.
// Buttons hold the complete core action, never a hand index or a guessed lane.
let canOpenOptions = false;
const optionsPanel = document.getElementById('options');
const optionsClose = document.getElementById('options-close');
const optionsList = document.getElementById('options-list');
optionsPanel.onfocusin = () => {
  if (activeReply() != null) void queueGraphics(currentView());
};
optionsClose.onclick = () => optionsPanel.close();
optionsPanel.onclose = () => {
  graphicsView.style.cursor = '';
  const view = currentView();
  if (view) updateDuelTimeline(view);
  if (view && optionsPanel.classList.contains("on-table")) show();
};

function updateOptions(view) {
  const hidden = view.labyrinth || menuOpen || ending.open || defeatSequence || gradebookDeparture || registerStand || registerDeparturePending
    || entryAnimation || inventoryOpen || notebookOpen || noticeOpen || honourBoardOpen || baobabOpen || coinOpen || pavelOpen || studentPaperOpen
    || registerOpen || archiveOpen || windowOpen || tieOpen || preparing() || readingsLeft(view) || view.commission_reward_pending
    || (sceneMode !== 'exam' && sceneMode !== 'hallway');
  const ru = uiLang === 'ru';
  const rows = hidden || view.away_exploring || sceneMode === 'hallway' ? [] : extraChoices(view, ru);
  canOpenOptions = rows.some(row => row.argument || row.formalist);
}

// A loose page is transient presentation. Only an explicit answer dispatches a core action.
let leaf = null;
let tradeRows = null;

function offerTrade() {
  const view = currentView();
  const card = view.notebook_cards[notebookSelected];
  const row = tradeRows?.find(r => r.args.card_def_id === card?.def_id);
  if (!card?.active || !row) return;
  tradeRows = null;
  showLeaf(localLine('Exchange','Обмен'),localLine('Leave this card on the sill for Pavel’s Notes?', 'Оставить эту карту на подоконнике в обмен на конспект Павла?'),[row]);
}
const localLine = (en, ru) => uiLang === 'ru' ? ru : en;
function showLeaf(title, text, rows = [], prep = false, encounter = false) {
  if (!notebookOpen) openNotebook();
  if (!notebookOpen) return;
  leaf = {title, text, rows, prep, encounter, index: 0};
  sound.sfx('page_turn', 0.4);
  show();
}

function prepRows(view) {
  if (!view?.corridor_pending && !view?.night_corridor_pending) return [];
  return extraChoices(view, uiLang === 'ru').filter(r => r.kind.startsWith('Prep'));
}

function preparationLeaf(view, result = '') {
  const hand = view.hand.map(card => card.name + ' (' + card.cost + ')').join('\n');
  showLeaf(localLine("PAVEL'S NOTES", 'КОНСПЕКТ ПАВЛА'),
    [result, localLine('Opening hand', 'В начале экзамена'), hand,
      localLine('Preparation left: ', 'Осталось действий: ') + view.prep_actions_left].filter(Boolean).join('\n'),
    prepRows(view), true);
}

function turnLeaf(code) {
  const {index, rows, prep} = leaf;
  if (code === 0 || (code === -1 && index === 0)) {
    leaf = null;
    if (prep && code === -1) show();
    else toggleInventory();
  } else if (code === 2 && rows[index]) {
    const row = rows[index];
    const view = currentView();
    hallwayChoice(row, view);
  } else if ((code === 1 || code === -1) && rows[index + code]) {
    leaf.index += code;
    sound.sfx('page_turn', 0.4);
    show();
  }
}

// Only show a clue at the object. Leave the main doorway, notice and chair interactions clear.
function findClue(view) {
  if ((!view?.corridor_pending && !view?.night_corridor_pending) || !walkSession || waitingAtDoor || inventoryOpen || view.labyrinth) return null;
  const [x,z] = walkPose;
  const near = (a,b) => Math.hypot(x-a,z-b) < 0.72;
  let kinds, hint, text;
  if (near(6.9,-3) || near(19,-1.45)) {
    kinds = ['RadiatorRest','RadiatorNotes'];
    hint = localLine('A fold of paper between the pipes','Бумажка между рёбрами батареи');
    text = localLine('The pipes are warm. A scrap of notes is wedged behind them. Time for one thing.',
      'Батарея ещё тёплая. За трубой застряла шпаргалка. До звонка успею что-то одно.');
  } else if (near(6.9,-0.9)) {
    kinds = ['CoatroomTrade'];
    hint = localLine('A coat check tag','Номерок на подоконнике');
    text = localLine('Pavel left a copy of his notes. Leave one card in exchange.',
      'Павел оставил копию конспекта. Взамен просил оставить одну карту.');
  } else if (near(9.05,6.3)) {
    kinds = ['EncounterSilentStudent'];
    hint = localLine('A student holds out his notebook','Студент протягивает тетрадь');
    text = localLine('A student holds out an empty notebook.', 'Студент молча протягивает пустую тетрадь.');
  } else if (near(9.1,4.95) && !view.door_riddle_solved) {
    kinds = ['InspectRegisterStamp'];
    hint = localLine('Red ink on a loose sheet','Красная печать на листке');
    text = localLine('A corner of the register is sticking out.', 'Из папки торчит угол ведомости.');
  } else if (near(9.12,1.05)) {
    kinds = ['InspectBlackboard'];
    hint = localLine('Half-erased equation','Полустёртая формула');
  } else if (near(34.15,1.15)) {
    kinds = ['ToggleSecondArgument'];
    hint = localLine('A folded request','Сложенное заявление');
    text = localLine('A second question from the examiner makes Exam III harder.',
      'На третьем экзамене преподаватель сможет выдвинуть второй довод. Отвечать придётся на оба.');
  } else if (near([8,20.8,34.8,48.8][view.ticket_index], view.ticket_index ? 1.3 : 7.65)
      && hubDoor() < 0) {
    kinds = ['ListenDoor'];
    hint = localLine('A voice behind the door','Голос за дверью');
  } else return null;
  const rows = extraChoices(view,uiLang === 'ru').filter(r => kinds.includes(r.kind));
  return rows.length ? {hint,text,rows} : null;
}

function inspectClue() {
  const view = currentView();
  const clue = findClue(view);
  if (!clue) return false;
  const first = clue.rows[0];
  if (first.kind === 'CoatroomTrade') {
    openNotebook();
    tradeRows = clue.rows;
    show();
  } else if (!clue.text || first.kind === 'InspectRegisterStamp') hallwayChoice(first, view);
  else showLeaf(clue.hint, clue.text, clue.rows, false, first.kind !== 'ToggleSecondArgument');
  return true;
}

function openBoard(view) {
  const rows = extraChoices(view, uiLang === 'ru').filter(row => row.kind === 'BoardCorrectionAnswer');
  const [title,...lines] = JSON.parse(wasm.blackboard_lines(uiLang));
  if (rows.length) showLeaf(title, lines.join('\n').replace('²', '^2'), rows);
}

function hallwayChoice(row, before) {
  const {kind, action} = row;
  if (kind === 'InspectBlackboard' && before.board_seen) return openBoard(before);
  dispatch(action);
  const next = currentView();
  if (next === before) return;
  const say = (en, ru) => uiLang === 'ru' ? ru : en;
  let result;
  switch (kind) {
    case 'PrepDraw': return preparationLeaf(next, next.hand.length > before.hand.length
      ? say('Drawn: ', 'Взято: ') + next.hand.at(-1).name : say('Draw pile empty', 'Колода пуста'));
    case 'PrepPeek': return preparationLeaf(next, say('Next card: ', 'Верхняя карта: ') +
      (next.notebook_cards.find(c => c.def_id === next.prep_peek)?.name ?? '-'));
    case 'PrepIntent': return preparationLeaf(next, say('Turn 1: ', 'Первый ход: ') +
      next.questions.map(q => q.lane_name + ' +' + q.pressure_percent + '%').join(', '));
    case 'ListenDoor':
      result = ({argument: say('Expect a challenge on turn two.', 'На втором ходу ждите дополнительный вопрос.'),
        objection: say('He keeps asking for justification.', 'Слышно, как он просит обосновать каждый шаг.'),
        quiet: say('Silence.', 'Тишина.')})[next.listened_hint];
      break;
    case 'InspectBlackboard': return openBoard(next);
    case 'BoardCorrectionAnswer':
      result = next.board_solved
        ? say('Correct. Dividing by x loses the case x <= 0. Premise for the next exam.',
          'Верно. При делении на x потеряли случай x <= 0. На следующем экзамене получите посылку.')
        : say('The error is in step 2. At x = 0 division is impossible. For x < 0 the sign reverses.',
          'Ошибка в шаге 2. На ноль делить нельзя, а при x < 0 знак меняется.');
      break;
    case 'RadiatorRest':
      result = say('Fatigue ', 'Усталость ') + before.fatigue_percent + '% -> ' + next.fatigue_percent + '%';
      break;
    case 'InspectRegisterStamp':
      result = !next.notice_read ? say('Check the date on the noticeboard.', 'Сверьте дату с объявлением на доске.')
        : !next.student_paper_read ? say('Now check the paper on the empty chair.', 'Сверьте с листком на пустом стуле.')
        : say('The stamp matches both papers.', 'Печать совпадает на обоих листах.');
      break;
    case 'EncounterSilentStudent':
      if (!before.silent_student_met) {
        result = action.EncounterSilentStudent.help ? say('He nods and takes the notes.', 'Он кивает и берёт конспект.')
          : say('He turns away.', 'Он отворачивается.');
        break;
      }
      // A returning student and the radiator note both reveal a card.
    case 'RadiatorNotes': {
      const name = next.notebook_cards.find(c => c.def_id === next.prep_peek)?.name;
      result = name ? say('Next card: ', 'Верхняя карта: ') + name : say('Draw pile empty', 'Колода пуста');
      break;
    }
    case 'CoatroomTrade':
      result = before.notebook_cards.find(c => c.def_id === action.CoatroomTrade.card_def_id).name
        + say(' -> Pavel’s Notes', ' -> Конспект Павла');
      break;
    case 'ToggleSecondArgument':
      result = next.duel_second_opt_in
        ? say('Request noted. A second challenge may appear on turn 2 of Exam III.',
          'Просьбу записали. На втором ходу экзамена III возможен ещё один довод.')
        : say('Request withdrawn.', 'Просьба отозвана.');
      break;
  }
  if (next.prep_actions_left !== before.prep_actions_left) {
    result += say('\nPreparation: ', '\nПодготовка: ') + before.prep_actions_left + ' -> ' + next.prep_actions_left;
  }
  if (notebookOpen) toggleInventory();
  nightCaption(result);
}

function openOptions(choices, groupIndex = 0) {
  const view = currentView();
  const ru = uiLang === 'ru';
  const say = (en, russian) => ru ? russian : en;
  if (view.corridor_pending || view.night_corridor_pending || view.away_exploring) return;
  const rows = (choices ?? extraChoices(view, ru)).filter(row => row.argument || row.formalist);
  if (!rows.length) return;
  heldWalkKeys.clear();
  heldLook.clear();
  optionsClose.textContent = '×';
  optionsClose.setAttribute('aria-label', say('Close', 'Закрыть'));
  optionsList.replaceChildren();
  optionsPanel.querySelector("header nav")?.remove();
  const page = optionsList;
  const heading = text => {
    const item = document.createElement('strong');
    item.textContent = text;
    page.append(item);
  };
  const groups = responseGroups(rows, selectedUid);
  optionsPanel.classList.add('on-table');
  {
    const {argument, target, formalist} = groups[groupIndex][0];
    optionsPanel.dataset.argument = formalist ? 'objection' : argument.id;
    if (groups.length > 1) {
      const tabs = document.createElement('nav');
      groups.forEach(([row], i) => {
        const tab = document.createElement('button');
        tab.textContent = (sheetKey(row.target) ?? '?') + '  ' +
          (row.formalist ? say('Justify', 'Обосновать') : say('Dispute', 'Оспорить') +
            (groups.filter(([r]) => !r.formalist && r.target === row.target).length > 1 ? ' ' + (i + 1) : ''));
        tab.setAttribute('aria-pressed', String(i === groupIndex));
        tab.onclick = () => openOptions(rows, i);
        tabs.append(tab);
      });
      optionsClose.before(tabs);
    }
    const question = view.questions.find(q => q.lane === target);
    const label = question ? sheetKey(target) + '  ' + question.title : say('Hidden claim', 'Скрытый довод');
    document.getElementById('options-title').textContent = label;
  }
  const previews = JSON.parse(wasm.preview_replies(save, JSON.stringify(rows.map(r => r.action))));
  rows.forEach((row, i) => { row.effect = [row.cost, previews[i]].filter(Boolean).join('. '); });
  let warnCard = rows.some(row => row.args?.instance_id != null);
  const group = groups[groupIndex];
  {
    const {argument, formalist} = group[0];
    if (argument) {
      const facts = [];
      if (argument.deadline_turn != null) facts.push(say('By the end of turn ', 'До конца хода ') + argument.deadline_turn);
      if (argument.shielded) facts.push(say('Shielded', 'Под защитой'));
      if (argument.support_premise) facts.push(say('With premise', 'С предпосылкой'));
      if (argument.kind === 'false_universal') facts.push('x = ½');
      if (warnCard && group.some(row => row.args?.instance_id != null)) {
        facts.push(say('You spend the card but gain no Proof', 'Вы потратите карту, но прогресс не вырастет'));
        warnCard = false;
      }
      if (facts.length) heading(facts.join('. ') + '.');
    }
    const pairs = new Map();
    for (const {action, label, kind, args, effect} of group) {
      let parent = page;
      const button = document.createElement('button');
      button.dataset.action = kind;
      if (kind === 'ContestBranch') {
        const uid = args.instance_id;
        const index = view.hand.findIndex(c => c.instance_id === uid);
        const card = view.hand[index];
        const caption = '[' + (index + 1) + '] ' + card.name + ' (' + card.cost + ')';
        if (!pairs.has(uid)) {
          const pair = document.createElement('fieldset');
          const legend = document.createElement('legend');
          legend.textContent = caption;
          pair.append(legend);
          pairs.set(uid, pair);
          optionsList.append(pair);
        }
        parent = pairs.get(uid);
        button.textContent = say('Case ', 'Случай ') + args.branch;
        button.setAttribute('aria-label', caption + ' ' + button.textContent + ' ' + (effect ?? ''));
      } else {
        button.textContent = label;
      }
      if (effect) {
        const note = document.createElement('small');
        note.textContent = effect;
        button.append(note);
      }
      if (selectedUid != null && args?.instance_id === selectedUid) button.classList.add('selected');
      button.onclick = () => {
        optionsPanel.close();
        if (currentView() !== view) return;
        dispatch(action);
      };
      parent.append(button);
    }
    if (formalist) {
      const resume = document.createElement('button');
      resume.className = 'resume';
      resume.textContent = say('May I go on?', 'Позвольте продолжить.');
      const note = document.createElement('small');
      const q = view.questions.find(q => q.lane === group[0].target);
      const risk = [];
      if (view.objection_loss_now) risk.push(say('Proof', 'Прогресс') + ' −' + view.objection_loss_now);
      if (q?.premise) risk.push(say('Premises', 'Посылки') + ' −' + q.premise);
      if (q?.lemma) risk.push(say('Lemmas', 'Леммы') + ' −' + q.lemma);
      note.textContent = risk.length ? say('If unanswered at turn end: ', 'Без ответа в конце хода: ') + risk.join(', ')
        : say('Keep playing. The objection stays open.', 'Вернуться к картам. Возражение останется.');
      resume.append(note);
      resume.onclick = () => optionsPanel.close();
      page.append(resume);
    }
  }
  if (!optionsPanel.open) optionsPanel.show();
  optionsList.querySelector('button[data-action]')?.focus({preventScroll: true});
  void queueGraphics(view);
  updateDuelTimeline(view);
  optionsPanel.scrollTop = 0;
}

function chooseResponse(filter) {
  const rows = extraChoices(currentView(), uiLang === 'ru').filter(filter);
  if (rows.length === 1) dispatch(rows[0].action);
  else if (rows.length) openOptions(rows);
  else if (canOpenOptions) openOptions();
}

function updateDuelTimeline(view) {
  const el = document.getElementById('duel-timeline');
  if (!el) return;
  if (menuOpen || gradebookDeparture || sceneMode !== 'exam' || view.phase !== 'Play') {
    el.textContent = '';
    return;
  }
  const ru = uiLang === 'ru';
  const parts = [];
  if (optionsPanel.open && optionsPanel.classList.contains('on-table')) { el.textContent = ''; return; }
  if (duelLastLine) parts.push(duelLastLine);
  else if (view.reaction_armed) parts.push(ru ? 'Следующая Лемма потребует обоснования' : 'Your next Lemma needs justification');
  if (view.insight) parts.push((ru ? 'Инсайт ' : 'Insight ') + view.insight);
  // Corridor notes and board shortcuts are stale once seated.
  el.textContent = parts.join('   ');
}
const TICKET_PAPER_SECONDS = 0.95;
let ticketPaperStart = null;
const PENCIL_STRIKE_SECONDS = 1.1;
let pencilStrikeStart = 0;
let pencilStrikeLane = 1;
const redMark = { start: 0, lane: 1, kind: 0, active: false };
let examinerContactTimer = null;
function redMarkProgress() {
  if (!redMark.active) return 0;
  if (!redMark.start) return 1;
  const progress = (performance.now() - redMark.start) / 1000 / PENCIL_STRIKE_SECONDS;
  if (progress >= 1) redMark.start = 0;
  return Math.min(progress, 1);
}

function clearRedMark() {
  if (examinerContactTimer !== null) window.clearTimeout(examinerContactTimer);
  examinerContactTimer = null;
  redMark.active = false;
  redMark.start = 0;
}

function startRedMark(lane, kind) {
  if (lane == null) return;
  if (examinerContactTimer !== null) window.clearTimeout(examinerContactTimer);
  examinerContactTimer = null;
  redMark.lane = lane;
  redMark.kind = kind;
  redMark.active = true;
  redMark.start = reducedMotion ? 0 : performance.now();
  if (kind === 0 && sceneMode === 'exam') {
    const ticket = currentView()?.ticket_index ?? 0;
    const effect = ['pen_write', 'repair_knock', 'chalkboard', 'grade_stamp'][Math.min(ticket, 3)];
    // Contact follows the raised arm, never the initial announcement. The
    // scene guard prevents a delayed sound from leaking into the corridor.
    examinerContactTimer = window.setTimeout(() => {
      examinerContactTimer = null;
      if (sceneMode === 'exam' && currentView()?.ticket_index === ticket) sound.sfx(effect, 0.3);
    }, reducedMotion ? 0 : PENCIL_STRIKE_SECONDS * 0.9 * 1000);
  }
}

function startRedMarkForEvents(events, schedule) {
  if (schedule.clear_red_mark || events.some(event => event && typeof event === 'object' && event.ObjectionFizzled)) {
    clearRedMark();
  }
  const challengeLanded = events.find((event) => typeof event === 'object' && event.ProofChallengeLanded);
  if (challengeLanded) {
    startRedMark(laneIndex(challengeLanded.ProofChallengeLanded.lane), 0);
    return;
  }
  const objection = events.find((event) => typeof event === 'object' && event.ObjectionLanded);
  if (objection) {
    startRedMark(laneIndex(objection.ObjectionLanded.lane), 0);
    return;
  }
  const challengeRaised = events.find((event) => typeof event === 'object' && event.ProofChallengeRaised);
  if (challengeRaised) {
    startRedMark(laneIndex(challengeRaised.ProofChallengeRaised.lane), 1);
    return;
  }
  const objectionRaised = events.find((event) => typeof event === 'object' && event.ObjectionRaised);
  if (objectionRaised) {
    startRedMark(laneIndex(objectionRaised.ObjectionRaised.lane), 1);
    return;
  }
  // The examiner underlines the lane that actually cost composure. Events are
  // emitted left-to-right; retain that order when two lanes take equal damage.
  let hardestHit = null;
  for (const event of events) {
    const hit = event?.PressureApplied;
    if (hit?.damage > (hardestHit?.damage ?? 0)) hardestHit = hit;
  }
  if (hardestHit) startRedMark(laneIndex(hardestHit.lane), 0);
}

let lampFlickerStart = 0;
let lampFlickerStrength = 0;
let institutionalShadowStart = 0;
let institutionalShadowKind = 0;
let lampFlickerDuration = 0.5;

function startLampFlicker(strength, duration = 0.5) {
  if (reducedMotion) return;
  lampFlickerStart = performance.now();
  lampFlickerStrength = Math.max(0, Math.min(1, strength));
  lampFlickerDuration = duration;
}

// Rust chooses event cues. The host only supplies their common visual clock.
function startAmbientCues(events, view, rejected = false) {
  const cues = JSON.parse(wasm.ambient_cues(JSON.stringify(events), view?.turns_left ?? 0, rejected, reducedMotion));
  const now = performance.now();
  if (cues.reset_board) {
    chalkWiped = false;
    wipeStart = 0;
    clearRedMark();
    Object.assign(glance, { start: 0, rigor: null, written: false, erase: false, erased: false });
  }
  if (cues.lamp_strength > 0) {
    const duration = (view?.ticket_index >= 3 || cues.shadow_kind === 3) ? 2.8 : 0.5;
    startLampFlicker(cues.lamp_strength, duration);
  }
  if (sceneMode === 'exam' && cues.shadow_kind > 0) {
    institutionalShadowKind = (view?.ticket_index >= 3) ? 3 : cues.shadow_kind;
    institutionalShadowStart = now;
  }
  if (cues.ticket_paper) ticketPaperStart = reducedMotion ? now - TICKET_PAPER_SECONDS * 1000 : now;
}

function institutionalShadowAge() {
  if (!institutionalShadowStart) return -1;
  const age = (performance.now() - institutionalShadowStart) / 1000;
  const duration = institutionalShadowKind === 1 ? 0.95 : (institutionalShadowKind === 3 ? 2.8 : 1.65);
  if (age >= duration) {
    institutionalShadowStart = 0;
    institutionalShadowKind = 0;
    return -1;
  }
  return age;
}

function lampFlickerAge() {
  if (!lampFlickerStart) return -1;
  const age = (performance.now() - lampFlickerStart) / 1000;
  const maxAge = lampFlickerDuration || 0.5;
  if (age >= maxAge) {
    lampFlickerStart = 0;
    lampFlickerStrength = 0;
    lampFlickerDuration = 0.5;
    return -1;
  }
  return age;
}

function stampProgress() {
  if (!stampStart) return 0;
  const progress = (performance.now() - stampStart) / 1000 / STAMP_SECONDS;
  if (progress >= 1) stampStart = 0;
  return Math.min(progress, 1);
}

function ticketPaperProgress() {
  if (ticketPaperStart === null) return -1;
  const progress = (performance.now() - ticketPaperStart) / 1000 / TICKET_PAPER_SECONDS;
  if (progress >= 1) {
    ticketPaperStart = null;
    return 1;
  }
  return Math.max(0, progress);
}

function registerPaperProgress() {
  if (registerPaperStart === null) return 1;
  const progress = (performance.now() - registerPaperStart) / 700;
  if (progress >= 1) registerPaperStart = null;
  return Math.max(0, Math.min(progress, 1));
}

function registerReviewCues() {
  if (registerReviewStart === null) return [0, 0, 0];
  const age = (performance.now() - registerReviewStart) / 1000;
  if (age >= 2.2) { registerReviewStart = null; return [0, 0, 0]; }
  return wasm.register_review_cues(age);
}

function helperDoorProgress() {
  if (helperDoorStart === null) return 1;
  const progress = (performance.now() - helperDoorStart) / 650;
  if (progress >= 1) helperDoorStart = null;
  return Math.max(0, Math.min(progress, 1));
}

function pencilStrikeProgress() {
  if (!pencilStrikeStart) return 0;
  const progress = (performance.now() - pencilStrikeStart) / 1000 / PENCIL_STRIKE_SECONDS;
  if (progress >= 1) pencilStrikeStart = 0;
  return Math.min(progress, 1);
}

function nightPresenceMotionProgress() {
  if (nightPresenceMotionStart === null || reducedMotion) return null;
  const progress = (performance.now() - nightPresenceMotionStart) / 1200;
  if (progress >= 1) { nightPresenceMotionStart = null; return 1; }
  return Math.max(0, progress);
}

function idleTick() {
  if (ending.open) {
    const dancing = sceneKey() === 'graduation' && !reducedMotion && !document.hidden;
    if (dancing) void queueGraphics(currentView());
    setTimeout(idleTick, dancing ? 42 : 120);
    return;
  }
  if (!document.hidden && !defeatSequence) tickQueuedReaction();
  // T068: the release mark dries while the archive document stays open at
  // the cabinet; presentation-only timing, frozen under reduced motion.
  if (archiveOpen && !reducedMotion && !archiveProcedureDone) {
    const now = performance.now();
    if (archiveDryLast) archiveDryingMs += now - archiveDryLast;
    archiveDryLast = now;
    if (archiveDryingMs >= 8000) {
      archiveProcedureDone = true;
      walkMessage = labels.msg_archive_ready;
      sound.sfx('page_turn', 0.5);
      show();
    }
  } else {
    archiveDryLast = 0;
  }
  const animateMenu = sceneMode === 'menu' && !reducedMotion;
  const animateHallwayPasserby = sceneMode === 'hallway' && hubMode && hallwayPasserbyStart !== null && !reducedMotion;
  const animateWaiting = sceneMode === 'hallway' && graphicsTicket === 0 && !reducedMotion
    && Math.hypot(walkPose[0] - 6.66, walkPose[1] - 6.28) < 7;
  const animateHelperDoor = sceneMode === 'hallway' && helperDoorStart !== null;
  const animateNightPresence = sceneMode === 'hallway' && nightPresenceMotionStart !== null && !reducedMotion;
  // The breeze over the entrance keeps blowing while the visitor stands still.
  const animateOutdoors = sceneMode === 'entrance' && !reducedMotion && !journeyDoor;
  const animateCorridorReveal = sceneMode === 'hallway' && corridorRevealStart !== null;
  const animateExam = stampStart || ticketPaperStart !== null || registerPaperStart !== null || registerReviewStart !== null || pencilStrikeStart || lampFlickerAge() >= 0
    || glance.start || (clockGlanceStart && performance.now() >= clockGlanceStart) || redMark.start || speaking() || sound.speechPlaying() || duelClash !== null || duelPlace !== null;
  setTimeout(idleTick, animateMenu ? 80 : animateExam || animateHallwayPasserby || animateHelperDoor || animateNightPresence || animateCorridorReveal ? 40 : animateOutdoors ? 70 : 120);
  if (document.hidden || entryAnimation || defeatSequence) return;
  if (animateMenu) {
    const view = currentView();
    if (view) void queueGraphics(view);
    return;
  }
  if ((animateWaiting || animateHallwayPasserby || animateHelperDoor || animateNightPresence || animateOutdoors || animateCorridorReveal) && !menuOpen) {
    const view = currentView();
    if (view) void queueGraphics(view);
    return;
  }
  if (sceneMode !== 'exam' || menuOpen) return;
  const view = currentView();
  if (view) void queueGraphics(view);
}

function playEventSounds(events) {
  const has = (name) => events.some((event) => (typeof event === 'string' ? event === name : name in event));
  if (has('WindowAnswered')) {
    for (const delay of [0, 420, 840]) {
      window.setTimeout(() => { if (sceneMode === 'hallway' && windowOpen) sound.sfx('deadline_tick', 0.3); }, delay);
    }
  }
  if (has('RitualEcho')) {
    for (const delay of [0, 420, 840]) {
      window.setTimeout(() => { if (sceneMode === 'hallway') sound.sfx('deadline_tick', 0.3); }, delay);
    }
  }
  if (!reducedMotion && sceneMode === 'hallway' && events.some(event => event?.NightBell?.number === 3 || event?.NightSeen)) {
    nightPresenceMotionStart = performance.now();
  }
  if (has('NightPresenceApproached')) {
    sound.sfx('chalkboard', 0.25);
    nightCaption(labels.msg_night_approached);
  }
  if (has('NightWardPrepared')) nightCaption(currentView().night_corridor_pending
    ? labels.msg_night_early_ward_ready : labels.msg_night_ward_ready);
  if (has('RitualPresence') || has('NightPresenceWarned')) sound.sfx('sfx_glass_clink', 0.2);
  if (has('NightBell')) sound.sfx('sfx_bong', 0.45);
  if (has('ProofChallengeRaised') || has('ObjectionRaised')) sound.sfx('chalkboard', 0.5);
  if (has('TicketPassed') || has('TicketFailed')) {
    const verdictSave = save;
    stampStart = performance.now();
    setTimeout(
      () => { if (save === verdictSave) sound.sfx('grade_stamp', 0.65); },
      STAMP_SECONDS * STAMP_CONTACT_PROGRESS * 1000,
    );
    if (has('TicketFailed')) {
      const failed = events.find(event => event?.TicketFailed)?.TicketFailed;
      const closeDelay = (STAMP_SECONDS * STAMP_CONTACT_PROGRESS + 0.35) * 1000;
      setTimeout(
        () => { if (save === verdictSave) sound.sfx('sfx_door_close', 0.58); },
        closeDelay,
      );
      if (failed && !reducedMotion) setTimeout(() => {
        if (save === verdictSave && defeatSequence) sound.defeatTail(failed.index);
      }, 3500);
    }
  }
  else if (has('TurnEnded')) sound.sfx('page_turn', 0.48);
  else if (has('CardPlayed')) {
    sound.sfx('card_play', 0.56);
    if (has('QuestionSolved')) sound.sfx('pen_write', 0.48);
  } else if (has('ArchiveReleased')) sound.sfx('grade_stamp', 0.65);
  else if (has('RewardTaken') && sceneMode === 'exam') sound.sfx('sfx_paper_rustle', 0.52);
}

function dispatch(action) {
  if (!wasm || !save || defeatSequence || ending.open) return;
  if (sceneMode === 'exam') registerReviewStart = null;
  const beforeView = currentView();
  const beforeJson = viewCache.json;
  const swap = action?.notebookSwap;
  const result = JSON.parse(swap ? wasm.notebook_swap(save, swap.take, swap.file)
    : wasm.dispatch(save, JSON.stringify(action)));
  if (result.error) {
    sound.sfx('sfx_paper_rustle', 0.5);
    const reason = wasm.rejection_text(result.error, uiLang);
    setStatus(str('rejected', reason));
    rejectCard(action, reason);
    if (sceneMode === 'exam') {
      pencilStrikeStart = performance.now();
      pencilStrikeLane = Math.max(0, laneIndex(action?.PlayCard?.lane) ?? 1);
      startAmbientCues([], beforeView, true);
      startRedMark(laneIndex(action?.PlayCard?.lane), 1);
    }
    show();
    return;
  }
  selectedUid = null;
  retractSelect = false;
  inspectedReward = null;
  rejectedUid = null;
  rejectedReason = '';
  save = result.save;
  persist();
  const view = currentView();
  const found = result.events.find(event => event.HiddenPageTaken)?.HiddenPageTaken;
  if (found) {
    const card = view.notebook_cards.find(c => c.def_id === found.card_def_id);
    sound.sfx('page_turn', 0.6);
    nightCaption((uiLang === 'ru' ? 'В колоду: ' : 'Added to deck: ') + card.name);
  }
  const feedback = JSON.parse(wasm.feedback_schedule(JSON.stringify(result.events)));
  const queueWasEmpty = !reactionSession?.len();
  const added = reactionSession?.push(JSON.stringify(result.events), beforeView?.ticket_index ?? view?.ticket_index ?? 0);
  // Rust may replace pending speech with a verdict or clear it altogether.
  if ((added && (queueWasEmpty || feedback.interrupt_current)) || (!queueWasEmpty && !reactionSession.len())) {
    syncQueuedReaction();
  } else if (reactionSession?.len()) {
    const current = JSON.parse(reactionSession.current());
    lastFeedbackHistory = !!current?.history;
  }
  if (result.events.includes('RegisterRequested')) {
    registerDeparturePending = true;
  }
  stampGrade(result.events);
  const afterView = view;
  ritualPresenceEntry = result.events.find(event => event?.RitualPresence) ?? ritualPresenceEntry;
  playEventSounds(result.events);
  if (view?.phase === 'RunDone') {
    canOpenOptions = false;
    updateDuelTimeline(view);
    archiveOpen = false;
    archiveDryingMs = 0;
    archiveProcedureDone = false;
    if (!reducedMotion && sceneMode === 'exam' && result.events.some(event => event?.TicketFailed)) {
      startDefeatSequence();
    } else {
      showEnding();
    }
    return;
  }
  startAmbientCues(result.events, afterView);
  // Duel v2 clash (D102): a contest result flies the response card onto the
  // argument slip; reduced motion skips the flight (result already applied).
  duelLastLine = '';
  {
    const duelKind = result.events.find((event) => event?.ArgumentDefeated)
      ?? result.events.find((event) => event?.BranchesCollapsed)
      ?? result.events.find((event) => event?.ArgumentContested || event?.BranchContested || event?.ClaimRestricted || event?.ArgumentConceded || event?.InsightSpent || event?.ReactionFired);
    if (duelKind) {
      const ru = uiLang === 'ru';
      duelLastLine = duelKind.ArgumentDefeated ? (ru ? 'УТВЕРЖДЕНИЕ СНЯТО' : 'ARGUMENT DEFEATED')
        : duelKind.BranchesCollapsed ? (ru ? 'ОБА СЛУЧАЯ РАЗОБРАНЫ' : 'BOTH CASES CLOSED')
        : duelKind.BranchContested?.standing_left === 0
          ? (ru ? 'Разобран случай ' + duelKind.BranchContested.branch : 'Case ' + duelKind.BranchContested.branch + ' closed')
        : duelKind.ClaimRestricted ? (ru ? 'ОГРАНИЧЕНИЕ: x∈ℤ' : 'RESTRICTED TO x∈ℤ')
        : duelKind.ArgumentConceded ? (ru ? 'ПРИЗНАНО (−1 ВНИМАНИЯ)' : 'CONCEDED (−1 ATTENTION)')
        : duelKind.InsightSpent ? (ru ? 'ИНСАЙТ ПОТРАЧЕН' : 'INSIGHT SPENT')
        : duelKind.ReactionFired ? (ru ? 'Обоснуйте Лемму' : 'Justify the Lemma')
        : (ru ? 'ОСПАРЕНО' : 'CONTESTED');
      const receiptSave = save;
      setTimeout(() => {
        if (save !== receiptSave) return;
        duelLastLine = '';
        updateDuelTimeline(afterView);
        void queueGraphics(currentView());
      }, 2600);
    }
  }
  if (!reducedMotion) {
    const placedEvent = result.events.find((event) => event?.ArgumentPlaced && event.ArgumentPlaced.kind !== 'unrevealed_claim');
    if (placedEvent) {
      const laneIndex = { Left: 0, Center: 1, Right: 2 }[placedEvent.ArgumentPlaced.lane];
      if (laneIndex !== undefined) duelPlace = { lane: laneIndex, start: performance.now() };
    }
    const reactionEvent = result.events.find((event) => event?.ReactionFired);
    if (reactionEvent) {
      const laneIndex = { Left: 0, Center: 1, Right: 2 }[reactionEvent.ReactionFired.lane];
      if (laneIndex !== undefined) duelClash = { lane: laneIndex, start: performance.now() };
    }
    const duelEvent = result.events.find((event) => event?.ArgumentDefeated || event?.ArgumentContested || event?.BranchContested || event?.BranchesCollapsed);
    if (duelEvent) {
      const duelId = duelEvent.ArgumentDefeated?.argument_id ?? duelEvent.ArgumentContested?.argument_id ?? duelEvent.BranchContested?.argument_id ?? duelEvent.BranchesCollapsed?.argument_id;
      const laneName = (beforeView?.arguments ?? []).find((a) => a.id === duelId)?.lane ?? afterView?.arguments?.find((a) => a.id === duelId)?.lane;
      const laneIndex = { Left: 0, Center: 1, Right: 2 }[laneName];
      if (laneIndex !== undefined) duelClash = { lane: laneIndex, start: performance.now() };
    }
  }
  startRedMarkForEvents(result.events, feedback);
  startGlance(result.events, beforeView, afterView);
  startAcceptedPulse(result.events, feedback);
  setStatus('');
  if (sceneMode === 'exam' && beforeView?.phase === 'Reward' && beforeView.prep_left === 0
    && (view?.phase === 'Play' || choosingElective(view)) && view.ticket_index === beforeView.ticket_index + 1) {
    startGradebookDeparture(beforeView, beforeJson);
  }
  if (!beforeView?.archive_pending && view?.archive_pending) {
    startGradebookDeparture(view, viewCache.json);
    if (!gradebookDeparture) startHub();
  } else if (beforeView?.archive_pending && view?.archive_released && !beforeView?.archive_released) {
    archiveOpen = false;
    archiveDryingMs = 0;
    archiveProcedureDone = false;
    walkMessage = walkHint();
  }
  show();
}

// This paper sits outside the camera so it survives the falling floor.
const ending = document.getElementById('ending');
let graduationStart = 0;
ending.addEventListener('cancel', event => {
  event.preventDefault();
  quitToMenu();
});
document.getElementById('ending-again').addEventListener('click', restartRun);
document.getElementById('ending-menu').addEventListener('click', () => quitToMenu());

function showEnding() {
  if (ending.open || currentView()?.phase !== 'RunDone') return;
  if (defeatFrame) cancelAnimationFrame(defeatFrame);
  defeatSequence = null;
  defeatFrame = 0;
  heldWalkKeys.clear();
  heldLook.clear();
  sound.cancelSpeech();
  sound.ticking(false);
  reactionSession?.clear();
  applyFatigueVision(null);
  const result = JSON.parse(wasm.ending_json(viewCache.json, uiLang));
  for (const key of ['book', 'student', 'stamp', 'title', 'story', 'again', 'menu']) {
    document.getElementById('ending-' + key).textContent = result[key];
  }
  const grades = document.getElementById('ending-grades');
  grades.setAttribute('aria-label', result.grades);
  grades.replaceChildren(...result.subjects.map((subject, index) => {
    const row = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = subject;
    const number = document.createElement('td');
    number.textContent = ['I', 'II', 'III', 'IV'][index];
    const mark = document.createElement('td');
    const grade = currentView().grades[index];
    if (grade != null) {
      const digit = document.createElement('strong');
      digit.textContent = grade;
      mark.append(digit, ' ', result.marks[index]);
    }
    row.append(number, name, mark);
    return row;
  }));
  sound.scene(currentView().victory ? 'outside' : 'ending', false, false, sound.endingTheme(currentView()));
  sound.sfx('page_turn', 0.46);
  ending.classList.toggle('graduated', currentView().victory === true && currentView().archive_released);
  graduationStart = performance.now();
  finalRecord = {...result,numbers:currentView().grades};
  ending.show();
  document.getElementById('ending-again').focus({preventScroll:true});
  void queueGraphics(currentView());
}

function defeatCollapseProgress() {
  if (!defeatSequence || reducedMotion) return 0;
  return Math.max(0, Math.min(1, (defeatSequence.elapsed - 3500) / 4000));
}

function startDefeatSequence() {
  if (defeatSequence) return;
  heldLook.clear();
  heldWalkKeys.clear();
  defeatSequence = { elapsed: 0, lastFrame: null, appealFrames: 0, collapseFrames: 0, finalFrameShown: false };
  const frame = async now => {
    if (!defeatSequence) return;
    if (document.hidden || graphicsRendering) {
      defeatSequence.lastFrame = null;
      defeatFrame = requestAnimationFrame(frame);
      return;
    }
    const sequence = defeatSequence;
    const duration = 7500;
    if (sequence.finalFrameShown) {
      showEnding();
      return;
    }
    if (sequence.lastFrame !== null) {
      // Slow GPUs must actually present the appeal and falling floor rather
      // than skip them when a frame takes several seconds to render.
      let elapsed = sequence.elapsed + Math.min(1000, Math.max(0, now - sequence.lastFrame));
      if (sequence.appealFrames < 3) elapsed = Math.min(elapsed, 3499);
      if (!reducedMotion && sequence.collapseFrames < 4) elapsed = Math.min(elapsed, duration - 1);
      sequence.elapsed = elapsed;
    }
    sequence.lastFrame = now;
    const view = currentView();
    const appealVisible = reducedMotion || sequence.elapsed < 3500;
    if (view) await queueGraphics(view);
    if (defeatSequence !== sequence) return;
    if (appealVisible) sequence.appealFrames += 1;
    else sequence.collapseFrames += 1;
    if (sequence.elapsed >= duration) sequence.finalFrameShown = true;
    defeatFrame = requestAnimationFrame(frame);
  };
  defeatFrame = requestAnimationFrame(frame);
}

const GRADEBOOK_DEPARTURE_MS = 1800;

function startGradebookDeparture(view, json) {
  const grade = view.grades?.at(-1);
  if (reducedMotion || document.hidden || !json || !Number.isInteger(grade)) return;
  const entry = frameExamEntry == null ? -1 : frameExamEntry;
  const camera = wasm.exam_camera_with_sway(frameExamAspect, frameExamYaw, frameExamPitch,
    entry, frameExamGlance, frameExamGlanceLane, frameExamSwayValues);
  heldLook.clear();
  gradebookDeparture = { view, json, grade, camera, renderCamera: camera, progress: 0, started: performance.now() };
  gradebookFrame = requestAnimationFrame(animateGradebookDeparture);
}

function animateGradebookDeparture(now) {
  gradebookFrame = 0;
  if (!gradebookDeparture) return;
  gradebookDeparture.progress = Math.max(0, Math.min(1, (now - gradebookDeparture.started) / GRADEBOOK_DEPARTURE_MS));
  if (gradebookDeparture.progress >= 1 || document.hidden) {
    finishGradebookDeparture();
    return;
  }
  void queueGraphics(gradebookDeparture.view);
  gradebookFrame = requestAnimationFrame(animateGradebookDeparture);
}

function finishGradebookDeparture() {
  if (!gradebookDeparture) return;
  if (gradebookFrame) cancelAnimationFrame(gradebookFrame);
  gradebookFrame = 0;
  gradebookDeparture = null;
  startHub();
  show();
}

// Presentation only: the core has already suspended the examination.
function startRegisterStand() {
  if (reducedMotion || document.hidden) {
    startHub();
    return;
  }
  const entry = frameExamEntry == null ? -1 : frameExamEntry;
  const camera = wasm.exam_camera_with_sway(frameExamAspect, frameExamYaw, frameExamPitch,
    entry, frameExamGlance, frameExamGlanceLane, frameExamSwayValues);
  heldLook.clear();
  heldWalkKeys.clear();
  registerStand = { camera, progress: 0, started: performance.now() };
  registerStandFrame = requestAnimationFrame(animateRegisterStand);
}

function animateRegisterStand(now) {
  registerStandFrame = 0;
  if (!registerStand) return;
  registerStand.progress = Math.max(0, Math.min(1, (now - registerStand.started) / 750));
  if (registerStand.progress >= 1 || document.hidden) {
    finishRegisterStand();
    return;
  }
  void queueGraphics(currentView());
  registerStandFrame = requestAnimationFrame(animateRegisterStand);
}

function finishRegisterStand() {
  if (!registerStand) return;
  if (registerStandFrame) cancelAnimationFrame(registerStandFrame);
  registerStandFrame = 0;
  registerStand = null;
  startHub();
  show();
}

// ----- opening titles: Rust owns the timeline; JS only advances the clock -----

let stride = 0;
let leftFoot = false;
function walkSound(x, z, nextX, nextZ) {
  const distance = Math.hypot(nextX - x, nextZ - z);
  if (distance > 1.05) { stride = 0; return; } // Forest return or scene jump.
  stride += distance;
  if (stride < 1.05) return;
  stride %= 1.05;
  leftFoot = !leftFoot;
  sound.sfx(leftFoot ? 'footstep_left' : 'footstep_corridor', 0.42);
}
let introStart = 0;
let introFrame = 0;

function introTime() {
  return introStart ? (performance.now() - introStart) / 1000 : 0;
}

function startIntro() {
  if (reducedMotion) {
    sceneMode = 'menu';
    openMenu('main');
    return;
  }
  sceneMode = 'intro';
  menuOpen = false;
  introStart = performance.now();
  introFrame = requestAnimationFrame(stepIntro);
}

function stepIntro() {
  introFrame = 0;
  if (sceneMode !== 'intro') return;
  const camera = wasm.intro_camera(introTime());
  if (camera[8] > 0) {
    finishIntro();
    return;
  }
  const view = currentView();
  if (view) void queueGraphics(view);
  introFrame = requestAnimationFrame(stepIntro);
}

function finishIntro() {
  if (sceneMode !== 'intro') return;
  if (introFrame) cancelAnimationFrame(introFrame);
  introFrame = 0;
  sceneMode = 'menu';
  openMenu('main');
}

function startHallwayWalk() {
  if (sceneMode !== 'hallway' || !walkSession || walkFrame || deskBusy() || currentView()?.labyrinth) return;
  walkLastTime = 0;
  walkFrame = requestAnimationFrame(stepHallwayWalk);
}

const HALLWAY_PASSERBY_SECONDS = 7;

function maybeStartHallwayPasserby() {
  if (!hubMode || !hallwayPasserbyPending || (currentView()?.ticket_index ?? 0) >= 2) return;
  const [x, z] = walkPose;
  // Start only near the far door, so the seven-second crossing is visible
  // to someone who explores toward it instead of expiring at the branch.
  if (x < 52 || z < -1.9 || z > 2.1) return;
  hallwayPasserbyPending = false;
  if (!reducedMotion) hallwayPasserbyStart = performance.now();
  if (sound.coinWarning(!!currentView()?.coin_taken)) {
    coinWarningUntil = performance.now() + 2500;
  }
}

function hallwayPasserbyElapsed() {
  if (hallwayPasserbyStart === null) return -1;
  const age = (performance.now() - hallwayPasserbyStart) / 1000;
  if (age >= HALLWAY_PASSERBY_SECONDS) {
    hallwayPasserbyStart = null;
    return -1;
  }
  return age;
}

function maybeStartNightOccupancyCue() {
  // Do not consume a cue while an interactable needs the message strip.
  const hint = walkHint();
  if (!hubMode || !walkSession || (hint && hint !== labels.msg_find_chalk && !hint.startsWith(labels.msg_find_circle) && hint !== labels.msg_enter_night_exam)) return;
  const cue = wasm.night_occupancy_cue(currentView()?.ticket_index ?? 0, walkPose[0], walkPose[1], nightOccupancySeen);
  if (!cue) return;
  nightOccupancySeen |= cue;
  const text = cue === 1 ? labels.msg_night_chalk : cue === 4 ? labels.msg_night_chair : labels.msg_night_steps;
  const active = { text };
  nightOccupancyCue = active;
  sound.sfxBehind(cue === 2 ? 'footstep_corridor' : 'chalkboard', 0.2, cue === 4 ? 0.65 : 1);
  if (cue === 2) {
    for (const delay of [700, 1400]) {
      window.setTimeout(() => {
        if (sceneMode === 'hallway' && nightOccupancyCue === active) sound.sfxBehind('footstep_corridor', 0.2);
      }, delay);
    }
  }
  window.setTimeout(() => {
    if (nightOccupancyCue !== active) return;
    nightOccupancyCue = null;
    if (sceneMode === 'hallway' && walkMessage === text) {
      walkMessage = walkHint();
      show();
    }
  }, 4000);
}

function stepHallwayWalk(time) {
  walkFrame = 0;
  if (sceneMode !== 'hallway' || !walkSession || entryAnimation || menuOpen || noticeOpen || coinOpen || pavelOpen || studentPaperOpen || registerOpen || archiveOpen || windowOpen || tieOpen || inventoryOpen || deskBusy()) return;
  const dt = walkLastTime ? Math.min((time - walkLastTime) / 1000, 0.05) : 1 / 60;
  walkLastTime = time;
  const advance = Number(heldWalkKeys.has('KeyW')) - Number(heldWalkKeys.has('KeyS'));
  const turn = Number(heldWalkKeys.has('KeyD')) - Number(heldWalkKeys.has('KeyA'));
  if (manualWalk && advance === 0 && turn === 0) return;
  const beforeStep = walkPose;
  walkPose = JSON.parse(manualWalk
    ? walkSession.advance(advance, turn, dt)
    : walkSession.guided_step(dt));
  syncNightCircle();
  maybeNightExposure(time);
  maybeNightScrape(time);
  maybeStartHallwayPasserby();
  maybeStartNightOccupancyCue();
  if (hubMode && !retryAmbientSeen && (currentView()?.prior_failures ?? 0) > 0) {
    const cue = wasm.retry_ambient_cue(variationKey, currentView().prior_failures,
      currentView().ticket_index, walkPose[0], walkPose[1], retryAmbientSeen);
    if (cue) {
      retryAmbientSeen = true;
      sound.sfxBehind(cue === 1 ? 'sfx_door_close' : cue === 2 ? 'repair_knock' : 'footstep_corridor', 0.16, 0.8);
    }
  }
  if (!helperVoiceHeard && (nearHelperDoor() || nearRegisterCabinet()) && hasLegal(currentView(), 'InspectHelperDoor')) {
    helperVoiceHeard = true;
    if (params.get('voice') !== 'off') void sound.speakLine(wasm.helper_speech(), 'pavel', 'ru', 0.4);
  }
  const events = JSON.parse(walkSession.take_events());
  walkSound(beforeStep[0], beforeStep[1], walkPose[0], walkPose[1]);
  waitingAtDoor = walkSession.done();
  if (!manualWalk && readingsLeft() && !pavelInvited && nearPavel()) manualWalk = true;
  if (waitingAtDoor && !manualWalk) {
    walkMessage = '';
    const view = currentView();
    if (view) void queueGraphics(view);
    return;
  }
  const hint = walkHint();
  const objectiveHint = hint === labels.msg_find_chalk || hint.startsWith(labels.msg_find_circle) || hint === labels.msg_enter_night_exam;
  walkMessage = waitingAtDoor ? '' : time < nightSeenUntil ? walkMessage : (!soundOn && time < coinWarningUntil) ? labels.msg_coin_warning
    : objectiveHint ? (!soundOn && nightOccupancyCue?.text) || hint : hint || (!soundOn && nightOccupancyCue?.text) || '';
  const view = currentView();
  if (view) void queueGraphics(view);
  walkFrame = requestAnimationFrame(stepHallwayWalk);
}

// Reading focus is purely visual: the walker and rules have already updated.
function documentFocusActive() {
  if (!documentFocus || sceneMode !== 'hallway') return false;
  if (documentFocus.kind === 'register') return registerOpen || archiveOpen;
  if (documentFocus.kind === 'student_paper') return studentPaperOpen;
  return noticeOpen && !nightReflectionOpen && !nightLedgerOpen;
}

function focusDocument(kind) {
  documentFocus = { kind, started: performance.now(), lastFrame: 0 };
  if (reducedMotion) return;
  const focus = documentFocus;
  const animate = time => {
    if (documentFocus !== focus || !documentFocusActive()) return;
    if (time - focus.lastFrame >= 90 || time - focus.started >= 500) {
      focus.lastFrame = time;
      const view = currentView();
      if (view) void queueGraphics(view);
    }
    if (time - focus.started < 500) requestAnimationFrame(animate);
  };
  requestAnimationFrame(animate);
}

// The big exit door sits behind the spawn point (scene z -7).
function nearExitDoor() {
  return sceneMode === 'hallway' && !waitingAtDoor && walkPose[0] < 10 && walkPose[1] < -5.2;
}

function nearBaobab() {
  return sceneMode === 'hallway' && hubMode && !!walkSession
    && (currentView()?.ticket_index ?? 0) > 0 && wasm.near_baobab(walkPose[0], walkPose[1]);
}

function nearHonourBoard() {
  return sceneMode === 'hallway' && hubMode && !!walkSession
    && (currentView()?.ticket_index ?? 0) > 0 && wasm.near_honour_board(walkPose[0], walkPose[1]);
}

function honourBoardHint() {
  return uiLang === 'ru' ? 'E / КОСНИТЕСЬ: ДОСКА ПОЧЁТА' : 'E / TAP: HONOUR BOARD';
}

function nearFoyerDoor() {
  const view = currentView();
  return sceneMode === 'hallway' && hubMode && !!walkSession && !!view
    && !view.archive_pending && !view.corridor_pending && !view.night_corridor_pending && !view.night_escape_pending
    && ['Dormant', 'Returned'].includes(view.register_errand)
    && wasm.near_foyer_door(walkPose[0], walkPose[1]);
}

function enterFoyer(side = true) {
  heldWalkKeys.clear();
  heldLook.clear();
  interiorWalk = wasm.InteriorWalk.landing(side);
  openingJourney = true;
  journeyHelpVisible = false;
  sound.sfx('sfx_door_open', 0.7);
  sceneMode = 'interior';
  show();
}

function nearNoticeBoard() {
  if (sceneMode !== 'hallway' || !hubMode || !walkSession) return false;
  const view = currentView();
  if (nearBaobab() || nearHonourBoard()) return true;
  return (view?.notice_read || view?.night_escape_notice_read || hasLegal(view, 'InspectNotice') || hasLegal(view, 'InspectNightEscapeNotice'))
    && walkPose[0] > 7.4 && walkPose[0] < 10.5 && Math.abs(walkPose[1] - 3.05) < 1.4;
}

function nightReadBlocked(view = currentView()) {
  return !!view?.night_escape_pending && !!view.night_read_requires_gaze && !!view.night_gaze_lowered;
}

function nightReadHint() {
  return touchInput ? labels.msg_night_read_raise_touch : labels.msg_night_read_raise;
}

function openNoticeBoard() {
  if (!nearNoticeBoard() || inventoryOpen || menuOpen) return;
  if (nightReadBlocked()) { walkMessage = nightReadHint(); show(); return; }
  const atBaobab = nearBaobab();
  const atHonourBoard = nearHonourBoard();
  if (!atBaobab && !atHonourBoard) {
    if (hasLegal(currentView(), 'InspectNightEscapeNotice')) dispatch('InspectNightEscapeNotice');
    else if (hasLegal(currentView(), 'InspectNotice')) dispatch('InspectNotice');
    if (!currentView()?.notice_read && !currentView()?.night_escape_notice_read) return;
  }
  baobabOpen = atBaobab;
  honourBoardOpen = atHonourBoard;
  heldWalkKeys.clear();
  heldLook.clear();
  nightReflectionOpen = false;
  nightLedgerOpen = false;
  sound.sfx('page_turn', 0.45);
  noticeOpen = true;
  if (atHonourBoard) documentFocus = null;
  else focusDocument(atBaobab ? 'baobab' : 'notice');
  show();
}

function closeNoticeBoard() {
  noticeOpen = false;
  baobabOpen = false;
  honourBoardOpen = false;
  nightReflectionOpen = false;
  nightLedgerOpen = false;
  show();
}

// T065.2: inspecting the empty secretary chair during the commission exam.
function inspectEmptyChair() {
  if ((currentView()?.ticket_index ?? -1) !== 3) return;
  setStatus(labels.msg_chair_inspect);
  sound.sfxBehind('repair_knock', 0.33);
  show();
}

function nearWindow() {
  return sceneMode === 'hallway' && hubMode && !!walkSession
    && wasm.near_window_alcove(walkPose[0], walkPose[1]);
}

function canInspectNightReflection() {
  const view = currentView();
  return !!view?.night_escape_pending && !!view?.night_reflection_enabled;
}

function openNightReflection() {
  if (!nearWindow() || !canInspectNightReflection() || inventoryOpen || menuOpen) return;
  if (nightReadBlocked()) { walkMessage = nightReadHint(); show(); return; }
  if (hasLegal(currentView(), "InspectNightReflection")) dispatch("InspectNightReflection");
  if (!currentView()?.night_reflection_seen) return;
  heldWalkKeys.clear();
  heldLook.clear();
  nightReflectionOpen = true;
  nightLedgerOpen = false;
  sound.sfx('page_turn', 0.45);
  noticeOpen = true;
  show();
}

function nearNightLedger() {
  const view = currentView();
  return sceneMode === "hallway" && hubMode && !!walkSession && !!view?.night_escape_pending
    && !!view.night_ledger_enabled
    && wasm.near_register_cabinet(walkPose[0], walkPose[1]);
}

function openNightLedger() {
  if (!nearNightLedger() || menuOpen || inventoryOpen) return;
  if (nightReadBlocked()) { walkMessage = nightReadHint(); show(); return; }
  if (hasLegal(currentView(), "InspectNightLedger")) dispatch("InspectNightLedger");
  if (!currentView()?.night_ledger_read) return;
  heldWalkKeys.clear();
  heldLook.clear();
  nightReflectionOpen = false;
  nightLedgerOpen = true;
  sound.sfx('page_turn', 0.45);
  noticeOpen = true;
  show();
}

function nearRegisterCabinet() {
  if (sceneMode !== 'hallway' || !hubMode || !walkSession) return false;
  const state = currentView()?.register_errand;
  return ['Seeking', 'Reviewed', 'Enrolled', 'Graduated'].includes(state)
    && wasm.near_register_cabinet(walkPose[0], walkPose[1]);
}

function nearArchive() {
  return sceneMode === 'hallway' && hubMode && !!walkSession && !!currentView()?.archive_pending && !currentView()?.archive_released
    && wasm.near_register_cabinet(walkPose[0], walkPose[1]);
}

function chooseArchive(choice) {
  if (!archiveOpen || menuOpen || !currentView()?.archive_pending) return;
  if (choice === 1 && (reducedMotion || archiveProcedureDone)) dispatch('RequestRelease');
  else if (choice === 2) dispatch('AcceptEnrollment');
}

function openArchive() {
  if (!nearArchive() || menuOpen || inventoryOpen) return;
  if (hasLegal(currentView(), 'InspectArchive')) dispatch('InspectArchive');
  if (!currentView()?.archive_inspected) return;
  heldWalkKeys.clear();
  heldLook.clear();
  archiveOpen = true;
  focusDocument('register');
  show();
}

function nearNightChalk() {
  const view = currentView();
  return sceneMode === 'hallway' && hubMode && !!walkSession && !!view?.night_corridor_pending
    && !view.chalk_taken && wasm.near_night_chalk(walkPose[0], walkPose[1]);
}

function takeNightChalk() {
  if (!nearNightChalk()) return;
  dispatch('TakeChalk');
  walkMessage = walkHint();
  show();
}

function nearCircleSegment() {
  const view = currentView();
  if (sceneMode !== 'hallway' || !hubMode || !walkSession || !view?.night_corridor_pending
      || !view.chalk_taken || !view.night_circle_required) return -1;
  return wasm.near_circle_segment(walkPose[0], walkPose[1], view.circle_segments ?? 0);
}

function repairNightCircle() {
  const segment = nearCircleSegment();
  if (segment < 0) return;
  dispatch({ RepairCircle: { segment } });
  sound.sfx('chalkboard', 0.25);
  maybeNightScrape(performance.now());
  walkMessage = walkHint();
  show();
}

function nightPresence(view = currentView()) {
  return (!!view?.night_corridor_pending || !!view?.night_escape_pending) && !!view?.night_presence_enabled && view.circle_segments === 7;
}

function nightScrapeLevel() {
  return nightPresence() && sceneMode === 'hallway' && hubMode && walkSession
    ? wasm.night_scraping_level_at(walkPose[0], walkPose[1], !!currentView()?.night_presence_approached) : 0;
}

// Caption each change of distance once. Never displace the walking objective.
let nightCaptionTimer;
function nightCaption(text) {
  const cue = document.getElementById('night-cue');
  cue.textContent = text;
  clearTimeout(nightCaptionTimer);
  void queueGraphics(currentView());
  nightCaptionTimer = setTimeout(() => { cue.textContent = ''; void queueGraphics(currentView()); }, 2500);
}

function maybeNightScrape(time) {
  const band = nightScrapeLevel();
  if (!band) { nightScrapeBand = 0; return; }
  if (band !== nightScrapeBand && !soundOn) {
    nightCaption(band === 2 ? labels.msg_night_scrape_close : labels.msg_night_scrape_far);
  }
  if (band !== nightScrapeBand || time - nightScrapeAt >= 4000) {
    sound.sfx('chalkboard', band === 2 ? 0.35 : 0.14);
    nightScrapeAt = time;
    nightScrapeBand = band;
  }
}

// Walker position is presentation-owned; the core records crossings explicitly.
function syncNightCircle() {
  const view = currentView();
  if (!nightPresence(view) || sceneMode !== 'hallway' || !hubMode || !walkSession) return;
  const inside = wasm.inside_night_circle(walkPose[0], walkPose[1]);
  const action = inside ? 'EnterNightCircle' : 'LeaveNightCircle';
  if (inside !== !!view.night_inside_circle && hasLegal(view, action)) dispatch(action);
}

// Convert an exposed look into the same authoritative action as the door.
// The saved latch prevents repeated losses until the player takes cover.
function maybeNightExposure(time) {
  const view = currentView();
  if (sceneMode !== 'hallway' || !hubMode || menuOpen || inventoryOpen || noticeOpen
      || studentPaperOpen || registerOpen || archiveOpen || windowOpen || tieOpen || entryAnimation
      || !nightPresence(view) || (view.night_rearm_enabled ? view.night_exposure_latched : view.night_was_seen) || view.night_inside_circle
      || view.night_gaze_lowered || !hasLegal(view, 'RiskNightDoor')
      || !wasm.facing_night_presence_at(walkPose[0], walkPose[1], walkPose[2], !!view.night_bells_enabled && view.night_bell_stage === 3, !!view.night_presence_approached)) return;
  const before = view.composure;
  dispatch('RiskNightDoor');
  walkMessage = view.night_ward_ready ? labels.msg_night_ward_broken : labels.msg_night_seen.replace('{}', String(wasm.displayed_fatigue_increase(before, currentView().composure, currentView().max_composure)));
  nightSeenUntil = time + 4000;
}

function reinforceNightCircle() {
  if (!hasLegal(currentView(), "ReinforceNightCircle")) return;
  dispatch("ReinforceNightCircle");
  sound.sfx("chalkboard", 0.25);
  walkMessage = walkHint();
  show();
}

function toggleNightGaze() {
  const view = currentView();
  if (!nightPresence(view)) return;
  const action = view.night_gaze_lowered ? 'RaiseNightGaze' : 'LowerNightGaze';
  if (!hasLegal(view, action)) return;
  dispatch(action);
  walkMessage = walkHint();
  show();
}

function nearHelperDoor() {
  const view = currentView();
  return sceneMode === 'hallway' && hubMode && !!walkSession
    && (view?.helper_door_seen || hasLegal(view, 'InspectHelperDoor'))
    && wasm.near_helper_door(walkPose[0], walkPose[1]);
}

function openHelperDoor() {
  if (!nearHelperDoor() || menuOpen || inventoryOpen) return;
  if (hasLegal(currentView(), 'InspectHelperDoor')) {
    dispatch('InspectHelperDoor');
    if (!currentView()?.helper_door_seen) return;
    helperDoorStart = reducedMotion ? null : performance.now();
    sound.sfx('sfx_door_open', 0.5);
  }
  walkMessage = currentView()?.window_invocations === 3 ? labels.msg_helper_echo : labels.msg_helper_empty;
  show();
}

function openRegisterCabinet() {
  if (!nearRegisterCabinet() || menuOpen || inventoryOpen) return;
  if (hasLegal(currentView(), 'InspectRegister')) dispatch('InspectRegister');
  if (!['Reviewed', 'Enrolled', 'Graduated'].includes(currentView()?.register_errand)) return;
  heldWalkKeys.clear();
  heldLook.clear();
  registerOpen = true;
  focusDocument('register');
  show();
}

function chooseRegister(record) {
  if (!registerOpen) return;
  dispatch({ ChooseRegister: { record } });
  if (currentView()?.register_errand === record) registerOpen = false;
  show();
}

function openWindowRitual() {
  if (!nearWindow() || menuOpen || inventoryOpen) return;
  const count = currentView()?.window_invocations ?? 0;
  if (count >= 2) {
    windowOpen = true;
    heldWalkKeys.clear();
    heldLook.clear();
    show();
    return;
  }
  if (!hasLegal(currentView(), 'InvokeWindow')) return;
  dispatch('InvokeWindow');
  if (currentView()?.window_invocations === 1) walkMessage = labels.msg_window_first;
  else if (currentView()?.window_invocations === 2) {
    windowOpen = true;
    heldWalkKeys.clear();
    heldLook.clear();
  }
  show();
}

function confirmWindowRitual() {
  if (!windowOpen || currentView()?.window_invocations !== 2) return;
  dispatch('InvokeWindow');
  show();
}

function closeWindowRitual() {
  windowOpen = false;
  show();
}

function nearCoin() {
  if (sceneMode !== 'hallway' || !hubMode || !walkSession || !hasLegal(currentView(), 'TakeCoin')) return false;
  return Math.hypot(walkPose[0] - 8, walkPose[1]) < 1.1;
}

function nearReadingNotebook() {
  return sceneMode === 'hallway' && !!walkSession && !waitingAtDoor
    && wasm.near_reading_notebook(walkPose[0], walkPose[1]);
}

// Rust owns the authored nodes, speaker text and available next step. The
// browser only holds the currently displayed node and plays its audio.
function conversationStep(kind, stage) {
  return JSON.parse(wasm.hallway_conversation_for_attempt(kind, stage, 'ru', touchInput, currentView()?.prior_failures ?? 0));
}

function speakConversation(kind, stage) {
  const speech = conversationStep(kind, stage)?.speech;
  if (speech && params.get('voice') !== 'off') {
    void sound.speakLine(speech, kind, 'ru', kind === 'pavel' ? 1 : 0);
  }
}

function takeCoin() {
  if (!nearCoin()) return;
  heldWalkKeys.clear();
  heldLook.clear();
  coinStage = 0;
  coinOpen = true;
  speakConversation('coin', coinStage);
  show();
}

function advanceCoin() {
  const next = conversationStep('coin', coinStage)?.next;
  if (next == null) return;
  sound.cancelSpeech();
  coinStage = next;
  speakConversation('coin', coinStage);
  show();
}

function chooseCoin(gift) {
  if (!coinOpen || !conversationStep('coin', coinStage)?.choices) return;
  dispatch(gift ? 'TakeCoinGift' : 'TakeCoin');
  if (currentView()?.coin_taken) {
    sound.cancelSpeech();
    coinOpen = false;
    walkMessage = labels.msg_coin_taken;
  }
  show();
}

function nearStudentPaper() {
  if (sceneMode !== 'hallway' || !hubMode || !walkSession) return false;
  const view = currentView();
  return (view?.student_paper_read || hasLegal(view, 'InspectStudentPaper'))
    && walkPose[0] < 8.3 && walkPose[1] > 5.3 && walkPose[1] < 7.3;
}

function nearPavel() {
  return sceneMode === 'hallway' && !!walkSession && currentView()?.ticket_index === 0
    && wasm.near_waiting_student(walkPose[0], walkPose[1]);
}

function talkToPavel() {
  if (!nearPavel()) return;
  if (readingsLeft() && pavelAsked) { openNotebook(true); return; }
  heldWalkKeys.clear();
  heldLook.clear();
  pavelStage = readingsLeft() && !pavelInvited ? 3 : 0;
  pavelAsked = pavelStage === 0;
  pavelInvited = true;
  walkMessage = walkHint();
  manualWalk = true;
  pavelOpen = true;
  speakConversation('pavel', pavelStage);
  show();
}

function advancePavel() {
  const next = conversationStep('pavel', pavelStage)?.next;
  sound.cancelSpeech();
  if (next == null) {
    pavelOpen = false;
    if (touchInput && !hubMode && !waitingAtDoor && !deskBusy() && !readingsLeft()) {
      manualWalk = false;
      startHallwayWalk();
    }
    show();
    return;
  }
  pavelStage = next;
  speakConversation('pavel', pavelStage);
  show();
}

function openStudentPaper() {
  if (!nearStudentPaper() || inventoryOpen || menuOpen) return;
  if (!currentView()?.student_paper_read) dispatch('InspectStudentPaper');
  if (!currentView()?.student_paper_read) return;
  heldWalkKeys.clear();
  heldLook.clear();
  studentPaperOpen = true;
  focusDocument('student_paper');
  show();
}

function closeStudentPaper() {
  studentPaperOpen = false;
  show();
}

function attemptCorridorExit() {
  const view = currentView();
  if (view?.archive_pending) {
    if (hasLegal(view, 'LeaveInstitute')) dispatch('LeaveInstitute');
    else { walkMessage = labels.msg_archive_find; show(); }
    return;
  }
  if (view?.night_escape_pending) {
    if (!hasLegal(view, 'EscapeNightCorridor')) {
      walkMessage = view.night_ledger_enabled && !view.night_ledger_read ? labels.msg_night_ledger_find : view.night_escape_clue_enabled && !view.night_escape_notice_read ? labels.msg_night_escape_find_notice : labels.msg_night_escape_exit;
      show();
      return;
    }
    dispatch('EscapeNightCorridor');
    if (currentView()?.night_escape_pending) return;
    heldWalkKeys.clear();
    heldLook.clear();
    walkSession.place(8.0, -4.8, Math.PI / 2);
    walkPose = JSON.parse(walkSession.pose());
    walkMessage = labels.msg_night_escape_complete;
    sound.sfx('sfx_door_open', 0.5);
    show();
    return;
  }
  if (view?.night_corridor_pending) { walkMessage = walkHint(); show(); return; }
  if (!view?.corridor_pending || view.corridor_looped) {
    enterFoyer(false);
    return;
  }
  dispatch('AttemptCorridorExit');
  if (!currentView()?.corridor_looped) return;
  heldWalkKeys.clear();
  heldLook.clear();
  walkSession.place(8.0, 3.05, 0);
  walkPose = JSON.parse(walkSession.pose());
  walkCameraPitch = 0;
  waitingAtDoor = false;
  walkMessage = sound.coinWarning(!!currentView()?.coin_taken) ? labels.msg_coin_loop : labels.msg_corridor_loop;
  if (!reducedMotion) corridorRevealStart = performance.now();
  for (const delay of [250, 800, 1350]) {
    window.setTimeout(() => {
      if (sceneMode === 'hallway' && hubMode && !menuOpen) sound.sfxBehind('footstep_corridor', 0.3);
    }, delay);
  }
  show();
}

// The ticket whose door is in front of the player (0 = the hallway's own door), or -1.
function hubDoor() {
  return hubMode && walkSession ? wasm.door_ticket_at(walkPose[0], walkPose[1]) : -1;
}

// What the walk tells the player about what is in front of them.
function walkHint() {
  const clue = findClue(currentView());
  const hint = clue ? 'E - ' + clue.hint : walkHintText();
  if (!touchInput) return hint;
  const interaction = uiLang === 'ru' ? 'КОСНИТЕСЬ' : 'TAP';
  return hint.replace(/(^|\s)E - /g, `$1${interaction} - `);
}

function walkHintText() {
  const view = currentView();
  if (view?.archive_pending) {
    if (view.archive_released) return nearExitDoor()
      ? (touchInput ? labels.msg_archive_exit_near_touch : labels.msg_archive_exit_near)
      : labels.msg_archive_exit;
    return nearArchive() ? (touchInput ? labels.msg_archive_inspect_touch : labels.msg_archive_inspect) : labels.msg_archive_find;
  }
  if (view?.night_escape_pending) {
    const lower = uiLang === 'ru'
      ? (touchInput ? 'ОПУСТИТЕ ВЗГЛЯД.' : 'C - ОПУСТИТЕ ВЗГЛЯД.')
      : (touchInput ? 'LOWER YOUR EYES.' : 'C - LOWER YOUR EYES.');
    if (view.night_inside_circle) {
      if (!view.night_gaze_lowered) return lower;
      if (hasLegal(view, 'ReinforceNightCircle')) return uiLang === 'ru'
        ? 'ВЫЙДИТЕ ИЗ КРУГА. E - ЗАЩИТА ОТ ОДНОГО ВЗГЛЯДА.'
        : 'LEAVE THE CIRCLE. E - ONE SAFE GLANCE FIRST.';
      return uiLang === 'ru' ? 'ВЫЙДИТЕ ИЗ КРУГА, НЕ ПОДНИМАЯ ГЛАЗ.' : 'LEAVE THE CIRCLE WITH YOUR EYES DOWN.';
    }
    // Looking up is useful only at the actual document. Prioritize a nearby
    // interaction over any distant objective, even when a ward is available.
    if (nearNightLedger() && !view.night_ledger_read) {
      if (nightReadBlocked(view)) return nightReadHint();
      return uiLang === 'ru' ? 'E - ПРОЧИТАТЬ НОЧНУЮ ВЕДОМОСТЬ' : 'E - READ THE NIGHT REGISTER';
    }
    if (nearWindow() && canInspectNightReflection()) return nightReadBlocked(view) ? nightReadHint() : touchInput ? labels.msg_night_reflection_touch : labels.msg_night_reflection;
    if (nearHonourBoard()) return nightReadBlocked(view) ? nightReadHint() : honourBoardHint();
    if (nearNoticeBoard() && !view.night_escape_notice_read) {
      if (nightReadBlocked(view)) return nightReadHint();
      return uiLang === 'ru' ? 'E - УЗНАТЬ ПУТЬ К ЛЕСТНИЦЕ' : 'E - READ THE ROUTE TO THE STAIRS';
    }
    if (!view.night_gaze_lowered) return lower;
    if (view.night_ledger_enabled && !view.night_ledger_read) return labels.msg_night_ledger_find;
    if (view.night_escape_clue_enabled && !view.night_escape_notice_read) return labels.msg_night_escape_find_notice;
    if (nearExitDoor()) return uiLang === 'ru' ? 'E - ВЫЙТИ НА ЛЕСТНИЦУ' : 'E - LEAVE BY THE STAIRS';
    return uiLang === 'ru' ? 'ИДИТЕ К ЛЕСТНИЦЕ, НЕ ПОДНИМАЯ ГЛАЗ.' : 'KEEP YOUR EYES DOWN TO THE STAIRS.';
  }
  if (view?.night_corridor_pending) {
    if (nearExitDoor()) return labels.msg_hub_locked;
    if (nearNightChalk()) return touchInput ? labels.msg_take_chalk_touch : labels.msg_take_chalk;
    if (view.chalk_taken && view.night_circle_required && view.circle_segments !== 7) {
      const count = [0, 1, 2].filter(segment => view.circle_segments & (1 << segment)).length;
      const hint = nearCircleSegment() >= 0
        ? touchInput ? labels.msg_repair_circle_touch : labels.msg_repair_circle
        : labels.msg_find_circle;
      return `${hint} (${count}/3)`;
    }
    if (nightPresence(view)) {
      if (view.night_bells_enabled) {
        return wasm.night_exam_instruction(uiLang, touchInput, view.night_bell_stage,
          !!view.night_inside_circle, !!view.night_gaze_lowered, hubDoor() === 2,
          hasLegal(view, 'ReinforceNightCircle'));
      }
      let instruction;
      if (view.night_inside_circle && view.night_gaze_lowered) {
        instruction = touchInput ? labels.msg_night_sheltered_lowered_touch : labels.msg_night_sheltered_lowered;
      } else if (view.night_gaze_lowered) {
        instruction = hubDoor() === 2 && !view.night_inside_circle && (!view.night_bells_enabled || view.night_bell_stage === 3)
          ? touchInput ? labels.msg_open_night_exam_touch : labels.msg_hub_open
          : touchInput ? labels.msg_night_lowered_touch : labels.msg_night_lowered;
      } else if (view.night_inside_circle) {
        instruction = touchInput ? labels.msg_night_sheltered_touch : labels.msg_night_sheltered;
      } else {
        instruction = touchInput ? labels.msg_night_warning_touch : labels.msg_night_warning;
      }
      return instruction;
    }
    if (view.chalk_taken && hubDoor() === 2) return touchInput ? labels.msg_open_night_exam_touch : labels.msg_hub_open;
    return view.chalk_taken ? labels.msg_enter_night_exam : labels.msg_find_chalk;
  }
  if (nearFoyerDoor()) return touchInput ? labels.msg_foyer_touch : labels.msg_foyer;
  if (nearExitDoor()) return labels.msg_exit;
  if (nearCoin()) return labels.msg_take_coin;
  if (view?.prep_left && nearPavel() && !pavelAsked) return labels.msg_waiting_student;
  if (view?.prep_left && (nearReadingNotebook() || (pavelAsked && nearPavel()))) {
    return uiLang === 'ru' ? 'E - ЗАГЛЯНУТЬ В КОНСПЕКТ ПАВЛА' : "E - READ PAVEL'S NOTES";
  }
  if (nearReadingNotebook()) return uiLang === 'ru' ? 'E - ОТКРЫТЬ КОНСПЕКТ' : 'E - OPEN NOTEBOOK';
  if (nearHonourBoard()) return honourBoardHint();
  if (nearNoticeBoard()) return labels.msg_notice;
  if (nearNightChalk()) return labels.msg_take_chalk;
  if (nearStudentPaper()) return labels.msg_inspect_paper;
  if (nearRegisterCabinet()) return labels.msg_register;
  if (nearHelperDoor()) return currentView()?.helper_door_seen
    ? currentView()?.window_invocations === 3 ? labels.msg_helper_echo : labels.msg_helper_empty
    : labels.msg_helper_offer;
  if (nearWindow()) return hasLegal(currentView(), 'InvokeWindow') || currentView()?.window_invocations === 3 ? labels.msg_window_call : labels.msg_alcove;
  if (wasm.near_waiting_student(walkPose[0], walkPose[1])) {
    return currentView()?.ticket_index > 0 ? labels.msg_student_paper : labels.msg_waiting_student;
  }
  if (!hubMode && view?.prep_left && !pavelInvited) return uiLang === 'ru' ? 'ПАВЕЛ ЖДЁТ У СТОЛА' : 'PAVEL IS WAITING BY THE DESK';
  if (!hubMode) return '';
  const door = hubDoor();
  const next = currentView()?.ticket_index ?? 0;
  if (door < 0) return '';
  if (door === 1 && ['Enrolled', 'Graduated'].includes(currentView()?.register_errand)) return labels.msg_register_return;
  return door === next ? labels.msg_hub_open : door < next ? labels.msg_hub_passed : labels.msg_hub_locked;
}

// After passing an exam the institute folds familiar landmarks into the route.
// Camera anchors only. The core owns the signs, turns, pages and exit.
function placeLanding(fork) {
  const north = -Math.PI / 2, south = Math.PI / 2;
  const anchors = [
    [10.2, 0, Math.PI], [19, 1.15, north], [22, -1.15, south],
    [27, 1.15, north], [31, 1.15, north], [36, -1.15, south],
  ];
  walkSession.place(...anchors[fork.turns.length]);
  walkPose = JSON.parse(walkSession.pose());
}

const landing = document.getElementById('landing');
const loosePage = document.getElementById('loose-page');
const wingButtons = [document.getElementById('west'), document.getElementById('east')];
function updateLoosePage(view) {
  const plant = sceneMode === 'interior' && interiorWalk?.near_fern() && !journeyDoor;
  const paper = sceneMode === 'hallway' && view.labyrinth?.page_name;
  loosePage.hidden = menuOpen || !!entryAnimation || !(plant || paper) || !hasLegal(view, 'TakeHiddenPage');
  if (loosePage.hidden) return;
  const ru = uiLang === 'ru';
  const label = plant ? (ru ? 'В листьях шуршит бумага' : 'Paper rustles in the fern')
    : (ru ? 'Забрать лист: ' : 'Take page: ') + paper;
  loosePage.textContent = (touchInput ? '' : '[E] ') + label;
}

function updateLanding(view) {
  const fork = view.labyrinth;
  landing.hidden = !fork || sceneMode !== 'hallway' || menuOpen || !!entryAnimation;
  updateLoosePage(view);
  if (landing.hidden) return;
  const ru = uiLang === 'ru';
  document.getElementById('directory').textContent = (ru ? 'МАТАНАЛИЗ: АУД. 214' : 'ANALYSIS: ROOM 214');
  for (const [i, button] of wingButtons.entries()) {
    const range = fork.signs[i].join('–');
    button.textContent = i ? range + ' →' : '← ' + range;
    button.dataset.key = touchInput ? '' : i ? 'D' : 'A';
  }
  const trail = fork.turns.map(right => right ? '→' : '←');
  document.getElementById('footprints').textContent = trail.concat(Array(6 - trail.length).fill('_')).join('  ');
}

function turnAtLanding(right) {
  if (landing.hidden || entryAnimation || !currentView()?.labyrinth) return;
  heldWalkKeys.clear();
  heldLook.clear();
  entryAnimation = { phase: 'landing', elapsed: 0, lastTime: 0, right, startPose: walkPose };
  dispatch(right ? 'MazeRight' : 'MazeLeft');
  sound.sfx('footstep_corridor', 0.45);
  stepEntryAnimation(performance.now());
}

function stepLanding({elapsed, right, startPose}) {
  const t = reducedMotion ? 1 : Math.min(1, elapsed / 1.15);
  const [x, z, heading] = startPose;
  const angle = Math.PI / 2 * t * (right ? 1 : -1);
  const forward = 1.15 * Math.abs(Math.sin(angle));
  const side = (right ? 1 : -1) * 2.2 * (1 - Math.cos(angle));
  walkPose = [x + forward * Math.cos(heading) - side * Math.sin(heading),
    z + forward * Math.sin(heading) + side * Math.cos(heading), heading + angle];
  if (t < 1) return;
  entryAnimation = null;
  const view = currentView();
  if (view.labyrinth) {
    placeLanding(view.labyrinth);
    if (!view.labyrinth.turns.length) {
      sound.sfxBehind('sfx_door_close', 0.38, 0.8);
      nightCaption(uiLang === 'ru' ? 'Снова первый пролёт.' : 'Back at the first landing.');
    }
  } else startHub();
  graphicsRenderer?.invalidateHistory();
  show();
}

wingButtons.forEach((button, i) => { button.onclick = () => turnAtLanding(i === 1); });
loosePage.onclick = () => { if (!loosePage.hidden) dispatch('TakeHiddenPage'); };

function startHub() {
  sound.scene('hallway', false);
  speechText = '';
  speechStart = 0;
  sound.cancelSpeech();
  coinOpen = false;
  pavelOpen = false;
  nightOccupancySeen = 0;
  nightOccupancyCue = null;
  nightScrapeAt = 0;
  nightScrapeBand = 0;
  nightSeenUntil = 0;
  nightPresenceMotionStart = null;
  noticeOpen = false;
  honourBoardOpen = false;
  nightReflectionOpen = false;
  nightLedgerOpen = false;
  studentPaperOpen = false;
  registerOpen = false;
  archiveOpen = false;
  helperVoiceHeard = false;
  helperDoorStart = null;
  windowOpen = false;
  tieOpen = false;
  hubMode = true;
  sceneMode = 'hallway';
  // Back out of the exam-room door into the hallway, whose left wall now has a corridor.
  walkSession = new wasm.WalkSession();
  walkSession.unlock_branch();
  if (currentView()?.labyrinth) placeLanding(currentView().labyrinth);
  else if (currentView()?.archive_pending) walkSession.place(HUB_DOOR_X[2], 0, Math.PI);
  else if (currentView()?.night_inside_circle) walkSession.place(wasm.night_circle_center_x(), 0.0, 0.0);
  else if (currentView()?.night_escape_pending) walkSession.place(HUB_DOOR_X[1], 0, Math.PI);
  else if (currentView()?.night_corridor_pending) walkSession.place(HUB_DOOR_X[0] + 2.2, 0, -0.36);
  else if (currentView()?.register_errand && currentView().register_errand !== 'Dormant'
      && currentView().register_errand !== 'Returned') walkSession.place(HUB_DOOR_X[0], 0, 0);
  else walkSession.place(8.0, 7.0, -Math.PI / 2);
  walkSession.set_lang(uiLang);
  walkPose = JSON.parse(walkSession.pose());
  walkCameraPitch = 0;
  const retryKey = `${currentView()?.seed}:${currentView()?.prior_failures}`;
  if (!reducedMotion && (currentView()?.prior_failures ?? 0) > 0 && currentView()?.ticket_index === 1 && retryKey !== lastRetryReveal) {
    corridorRevealStart = performance.now();
    lastRetryReveal = retryKey;
  }
  waitingAtDoor = false;
  doorPoses = null;
  manualWalk = true;
  walkMessage = walkHint();
  hallwayPasserbyPending = true;
  hallwayPasserbyStart = null;
  retryAmbientSeen = false;
  coinWarningUntil = 0;
  examEntryProgress = null;
  heldWalkKeys.clear();
}

function enterHubDoor() {
  if (!hubMode || !walkSession || entryAnimation || menuOpen || inventoryOpen) return;
  const door = hubDoor();
  if (door < 0) return;
  let view = currentView();
  if (view?.archive_pending || view?.night_escape_pending) {
    walkMessage = walkHint();
    show();
    return;
  }
  if (view?.night_corridor_pending) {
    if (door !== 2 || !hasLegal(view, 'EnterNightExam')) {
      if (door === 2 && hasLegal(view, 'RiskNightDoor')) {
        const before = view.composure;
        dispatch('RiskNightDoor');
        walkMessage = labels.msg_night_seen.replace('{}', String(wasm.displayed_fatigue_increase(before, currentView().composure, currentView().max_composure)));
      } else {
        walkMessage = walkHint();
      }
      show();
      return;
    }
    dispatch('EnterNightExam');
    view = currentView();
    if (view?.night_corridor_pending) return;
  }
  if (['Seeking', 'Reviewed', 'Enrolled', 'Graduated'].includes(view?.register_errand)) {
    if (door !== 1 || !hasLegal(view, 'ReturnRegister')) {
      walkMessage = labels.msg_register_goal;
      show();
      return;
    }
    dispatch('ReturnRegister');
    view = currentView();
    if (view?.register_errand !== 'Returned') {
      walkMessage = labels.msg_register_wrong;
      show();
      return;
    }
    registerPlacementPending = true;
  }
  const tiedBeforeEntry = !!view?.gradebook_tied;
  if (view?.corridor_pending) {
    if (door > 0) dispatch({ EnterCorridorDoor: { ticket: door } });
    view = currentView();
    if (view?.corridor_pending) {
      walkMessage = door !== 1 ? labels.msg_corridor_wrong_door
        : !view.corridor_looped ? labels.msg_corridor_goal_exit
        : labels.msg_corridor_goal_notice;
      sound.sfx('sfx_paper_rustle', 0.5);
      show();
      return;
    }
    if (view?.window_invocations === 3 && !tiedBeforeEntry) walkMessage = labels.msg_window_presence;
  }
  if (door !== (currentView()?.ticket_index ?? 0)) {
    sound.sfx('sfx_paper_rustle', 0.5);
    return;
  }
  sound.sfx('sfx_door_open', 0.7);
  hallwayPasserbyPending = false;
  hubEnteredTicket = door;
  // The leaf swings open first; the camera dollies to the threshold, then
  // the room waits behind it (T106: continuous approach, no teleport cut).
  entryAnimation = { phase: 'hub-door', elapsed: 0, lastTime: 0, door, startPose: walkPose.slice(), startPitch: walkCameraPitch };
  canOpenOptions = false;
  entryAnimationFrame = requestAnimationFrame(stepEntryAnimation);
}

// The leaf of a hub door swinging open, then the camera steps into the room.
const HUB_DOOR_SWING_SECONDS = 0.55;
const HUB_DOOR_HOLD_SECONDS = 0.25;
let hubDoorPoses = null;

const HUB_DOOR_X = [22.0, 36.0, 50.0];
function stepHubDoor(animation) {
  const swing = Math.min(1, animation.elapsed / HUB_DOOR_SWING_SECONDS);
  const ease = 1 - (1 - swing) * (1 - swing);
  hubDoorPoses = wasm.hub_door_poses(animation.door - 1, ease * 1.2);
  // T106: dolly the camera from where the player stands to the door
  // threshold while the leaf opens; presentation-only, instant if the
  // player already stands at the door (or under reduced motion).
  if (!reducedMotion && animation.startPose && animation.door >= 1 && animation.door <= 3) {
    const total = HUB_DOOR_SWING_SECONDS + HUB_DOOR_HOLD_SECONDS;
    const t = Math.min(1, animation.elapsed / total);
    const smooth = t * t * (3 - 2 * t);
    const [sx, sz, sh] = animation.startPose;
    const tx = HUB_DOOR_X[animation.door - 1];
    const tz = 1.45;
    let dh = Math.PI / 2 - sh;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    walkPose = [sx + (tx - sx) * smooth, sz + (tz - sz) * smooth, sh + dh * smooth];
    // Fade only during the last step, after a clear view into the room.
    const fade = Math.max(0, Math.min(1, (t - 0.8) / 0.2));
    canvas.style.filter = fade > 0 ? `brightness(${(1 - fade).toFixed(3)})` : '';
  }
  if (animation.elapsed >= HUB_DOOR_SWING_SECONDS + HUB_DOOR_HOLD_SECONDS) {
    canvas.style.filter = '';
    hubMode = false;
    sceneMode = 'exam';
    if (ritualPresenceEntry) {
      startAmbientCues([ritualPresenceEntry], currentView(), false);
      ritualPresenceEntry = null;
    }
    walkSession = null;
    walkFrame = 0;
    heldWalkKeys.clear();
    walkMessage = '';
    hubDoorPoses = null;
    examEntryProgress = 0;
    entryAnimation = { phase: 'sit', elapsed: 0, lastTime: 0 };
  }
}

// A fresh ticket (nothing played yet) is entered through its hub door.
function atFreshTicket(view) {
  // The corridor remains mandatory even with extra draws or spent Focus.
  if (view.corridor_pending || choosingElective(view)) return true;
  return view.ticket_index > 0 && view.phase === 'Play' && view.turn === 1 && view.hand.length === 5
    && view.discard_count === 0 && view.exhaust_count === 0 && view.focus === 3;
}

function toggleInventory() {
  if (sceneMode !== 'hallway' || preparing()) return;
  inventoryOpen = !inventoryOpen;
  cancelNotebookDrag();
  leaf = null;
  tradeRows = null;
  notebookOpen = false;
  notebookAtDesk = false;
  setStatus();
  inventoryPage = null;
  show();
}

function openNotebook(atDesk = false) {
  if (sceneMode !== 'hallway' || preparing() || !currentView()) return;
  if (atDesk && readingsLeft()) {
    heldWalkKeys.clear();
    heldLook.clear();
    manualWalk = true;
    readingNotes = true;
    prepHover = null;
    show();
    return;
  }
  heldWalkKeys.clear();
  heldLook.clear();
  inventoryOpen = true;
  leaf = null;
  tradeRows = null;
  notebookOpen = true;
  notebookAtDesk = atDesk;
  notebookSelected = 0;
  setStatus();
  show();
}

function readFromNotebook() {
  if (tradeRows) return;
  if (!readingsLeft()) {
    if (prepRows(currentView()).length) preparationLeaf(currentView());
    return;
  }
  toggleInventory();
  returnToNotebook = true;
  openNotebook(true);
}

function editNotebook(direction, targetIndex = null) {
  const view = currentView();
  const card = view?.notebook_cards?.[notebookSelected];
  if (tradeRows || !view?.notebook_editable || !card || !direction) return;
  const other = targetIndex == null ? null : view.notebook_cards[targetIndex];
  const before = save;
  if (other && other.def_id !== card.def_id) {
    const [take, file] = direction < 0 ? [other, card] : [card, other];
    dispatch({ notebookSwap: { take: take.def_id, file: file.def_id } });
  } else {
    const kind = direction < 0 ? 'SetAsideCard' : 'RestoreCard';
    // At the minimum a tap still inspects the stack. A swap can proceed
    // because it restores the incoming copy before filing the outgoing one.
    if (!view.legal.some(move => move?.[kind]?.card_def_id === card.def_id)) return;
    dispatch({ [kind]: { card_def_id: card.def_id } });
  }
  if (save !== before) sound.sfx('sfx_paper_rustle', 0.35);
}

function notebookHit(cell) {
  if (!cell || leaf) return -1;
  const view = currentView();
  return wasm.notebook_card_target(textPresenter.columns, textPresenter.rows,
    JSON.stringify(view.notebook_cards), notebookSelected, view.notebook_editable, cell.column, cell.row);
}

function notebookSurface(cell) {
  return cell ? wasm.notebook_surface(textPresenter.columns, textPresenter.rows,
    cell.column, cell.row, readingsLeft() || prepRows(currentView()).length > 0) : 0;
}

function cancelNotebookDrag() {
  const drag = notebookDrag;
  notebookDrag = null;
  graphicsView.style.cursor = '';
  if (drag && graphicsView.hasPointerCapture(drag.id)) graphicsView.releasePointerCapture(drag.id);
}

function startNotebookDrag(event) {
  const hit = notebookHit(pointerCell(event));
  if (hit < 0 || hit % 3 === 1) return;
  event.preventDefault();
  notebookSelected = Math.floor(hit / 3);
  notebookDrag = { id: event.pointerId, direction: hit % 3 - 1, x: event.clientX, y: event.clientY };
  graphicsView.setPointerCapture(event.pointerId);
  setStatus();
  void queueGraphics(currentView());
}

function moveNotebookDrag(event) {
  const drag = notebookDrag;
  if (drag?.id !== event.pointerId) return;
  if (!drag.ghost && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
  const cell = pointerCell(event);
  if (!cell || (drag.ghost?.[1] === cell.column && drag.ghost?.[2] === cell.row)) return;
  drag.ghost = [drag.direction, cell.column, cell.row];
  graphicsView.style.cursor = 'grabbing';
  void queueGraphics(currentView());
}

function finishNotebookDrag(event, cancelled) {
  if (notebookDrag?.id !== event.pointerId) return false;
  const drag = notebookDrag;
  cancelNotebookDrag();
  if (!cancelled) {
    // Capture produces a compatibility click even after a touch drop.
    suppressNextClick = true;
    window.setTimeout(() => { suppressNextClick = false; }, 300);
    const cell = pointerCell(event);
    const hit = notebookHit(cell);
    const moved = drag.ghost || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= 6;
    if (tradeRows) {
      if (moved && cell && wasm.field_hit(fieldFrame,textPresenter.columns,textPresenter.rows,cell.column,cell.row)===15) offerTrade();
    } else if (moved && notebookSurface(cell) === -drag.direction) {
      editNotebook(drag.direction, hit >= 0 ? Math.floor(hit / 3) : null);
    } else if (!moved && hit >= 0 && Math.floor(hit / 3) === notebookSelected && hit % 3 - 1 === drag.direction) {
      editNotebook(drag.direction);
    }
  }
  void queueGraphics(currentView());
  return true;
}

function setInventoryPage(page) {
  const view = currentView();
  if (!inventoryOpen || !view || view.gradebook_tied) return;
  inventoryPage = page !== null && page >= 0 && page < view.ticket_count ? page : null;
  void queueGraphics(view);
}

function nextInventoryPage() {
  setInventoryPage(inventoryPage === null ? 0 : inventoryPage + 1);
}

function openTieChoice() {
  if (!inventoryOpen || !hasLegal(currentView(), 'TieGradebook')) return;
  tieOpen = true;
  show();
}

function confirmTieChoice() {
  if (!tieOpen || !hasLegal(currentView(), 'TieGradebook')) return;
  dispatch('TieGradebook');
  tieOpen = false;
  inventoryPage = null;
  show();
}

function approachExamDoor() {
  if (sceneMode !== 'hallway' || !walkSession || waitingAtDoor || deskBusy()) return;
  manualWalk = false;
  heldWalkKeys.clear();
  for (let step = 0; step < 3000 && !walkSession.done(); step++) {
    walkPose = JSON.parse(walkSession.guided_step(1 / 30));
    walkSession.take_events();
  }
  if (walkSession.done()) {
    waitingAtDoor = true;
    walkMessage = '';
    if (!readingsLeft()) openExamDoor();
  }
  const view = currentView();
  if (view) void queueGraphics(view);
}

function openExamDoor() {
  if (sceneMode !== 'hallway' || !waitingAtDoor || entryAnimation || deskBusy()) return;
  // Only committing to the classroom declines the remaining offers. Use the
  // same recorded skips as the book, and stay outside on a rejected action.
  while (readingsLeft()) {
    const before = currentView().prep_left;
    dispatch({ TakeReward: { card_def_id: null } });
    if (currentView().prep_left >= before) return;
  }
  sound.sfx('sfx_door_open', 0.7);
  heldWalkKeys.clear();
  entryAnimation = { phase: 'door', elapsed: 0, lastTime: 0, startPose: walkPose.slice(), startPitch: walkCameraPitch };
  canOpenOptions = false;
  entryAnimationFrame = requestAnimationFrame(stepEntryAnimation);
}

function stepEntryAnimation(time) {
  entryAnimationFrame = 0;
  if (!entryAnimation) return;
  const dt = entryAnimation.lastTime ? Math.min((time - entryAnimation.lastTime) / 1000, 0.05) : 0;
  entryAnimation.lastTime = time;
  entryAnimation.elapsed += dt;

  // Look back at the doorway even if the player was looking up at the sign.
  if (entryAnimation.startPitch != null) {
    const align = reducedMotion ? 1 : Math.min(1, entryAnimation.elapsed / 0.35);
    walkCameraPitch = entryAnimation.startPitch * (1 - align);
  }
  if (entryAnimation.phase === 'landing') {
    stepLanding(entryAnimation);
  } else if (entryAnimation.phase === 'hub-door') {
    stepHubDoor(entryAnimation);
  } else if (entryAnimation.phase === 'door') {
    // Rust choreographs it: the player steps back, the door swings open, a beat of hold.
    const beat = JSON.parse(wasm.door_beat(entryAnimation.elapsed));
    doorPoses = wasm.door_poses(beat.angle);
    const [startX, startZ, heading] = entryAnimation.startPose;
    const turn = Math.atan2(Math.cos(heading), Math.sin(heading));
    const align = reducedMotion ? 1 : Math.min(1, entryAnimation.elapsed / 0.35);
    walkPose = [startX + (8 - startX) * align, startZ - beat.back, heading + turn * align];
    if (beat.done) enterExamFromHallway();
  } else {
    examEntryProgress = Math.min(1, entryAnimation.elapsed / 0.85);
    if (examEntryProgress >= 1) {
      examEntryProgress = null;
      entryAnimation = null;
      updateOptions(currentView());
      if (registerPlacementPending) {
        registerPaperStart = reducedMotion ? null : performance.now();
        registerReviewStart = reducedMotion ? null : performance.now();
        registerPlacementPending = false;
      }
    }
  }

  const view = currentView();
  if (view) void queueGraphics(view);
  if (entryAnimation) entryAnimationFrame = requestAnimationFrame(stepEntryAnimation);
}

function enterExamFromHallway() {
  if (sceneMode !== 'hallway' || !waitingAtDoor) return;
  sceneMode = 'exam';
  startLampFlicker(0.15);
  walkSession = null;
  walkFrame = 0;
  waitingAtDoor = false;
  walkMessage = '';
  heldWalkKeys.clear();
  examEntryProgress = 0;
  entryAnimation = { phase: 'sit', elapsed: 0, lastTime: 0 };
  try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* in-memory transition remains usable */ }
  setStatus('');
  const view = currentView();
  if (view) void queueGraphics(view);
}

function persist() {
  try {
    localStorage.setItem(SAVE_KEY, save);
  } catch {
    // The in-memory game remains playable when storage is unavailable.
  }
}

// Language is inferred from the browser locale, changed in Settings; never mid-hand.
function applyLanguage(code) {
  uiLang = code === 'en' ? 'en' : 'ru';
  lastReaction = '';
  lastReactionRu = '';
  lastReactionPriority = false;
  clearAcceptedPulse();
  document.documentElement.lang = uiLang;
  try { localStorage.setItem(LANG_KEY, uiLang); } catch { /* ignore */ }
  loadLabels();
  if (wasm && save) {
    const next = wasm.set_lang(save, uiLang);
    if (!JSON.parse(next).error) {
      save = next;
      persist();
    }
  }
  if (walkSession) walkSession.set_lang(uiLang);
  if (sceneMode === 'hallway' && manualWalk && !waitingAtDoor) walkMessage = walkHint();
  setStatus('');
  if (reactionSession?.len()) syncQueuedReaction();
  show();
}

function setDisplayMode(mode) {
  displayMode = mode;
  menuSession?.sync(uiLang, mode === 'braille', soundOn, resolutionLevel, qualityLevel, reducedMotion, Math.round(sound.getSpeechVolume() * 4), menuVoicePackState());
  resizePending = true;
  const url = new URL(location.href);
  if (mode === 'braille') url.searchParams.delete('mode');
  else url.searchParams.set('mode', mode);
  history.replaceState(null, '', url);
  setStatus('');
  show();
}

// A finished run (won or lost) starts over from the reading desk.
function restartRun() {
  if (defeatFrame) cancelAnimationFrame(defeatFrame);
  defeatFrame = 0;
  defeatSequence = null;
  const seed = BigInt((Date.now() & 0xffffffff) >>> 0);
  const previous = currentView();
  const retry = previous?.victory === false ? wasm.retry_failed_game(save, seed) : null;
  if (retry && JSON.parse(retry).error) {
    setStatus(JSON.parse(retry).error);
    show();
    return;
  }
  ending.close();
  save = retry ?? newLocalizedGame(seed);
  persist();
  selectedUid = null;
  retractSelect = false;
  inspectedReward = null;
  lastReaction = '';
  lastReactionRu = '';
  lastReactionPriority = false;
  lastFeedbackEvents = [];
  lastFeedbackHistory = false;
  reactionSession?.clear();
  lastReactionTicket = null;
  startGame();
}

function clickSceneAction(id, view) {
  if (defeatSequence) return;
  if (view.phase === 'RunDone') {
    showEnding();
  } else if (id === 300) {
    if (view.phase === 'Reward') dispatch({ TakeReward: { card_def_id: null } });
    else if (hasLegal(view, 'AskForFifth')) dispatch('AskForFifth');
    else if (hasLegal(view, 'EndTurn')) dispatch('EndTurn');
  } else if (id === 301) {
    if (hasLegal(view, 'SubmitTicket')) dispatch('SubmitTicket');
  } else if (id === 302) {
    cancelSelection();
  }
}

// Legal actions are plain strings for the no-payload moves. Keeping this
// check in one place means the disabled tile and the keyboard cannot send an
// action the core has closed (notably the safe submit after asking for the fifth).
function hasLegal(view, name) {
  return !!view?.legal?.some((a) => a === name);
}

function crossOutStep() {
  const view = currentView();
  if (!view?.legal?.some((action) => action && typeof action === 'object' && action.RetractObjection)) return;
  retractSelect = true;
  selectedUid = null;
  handHidden = false;
  setStatus(str('crossSelect'));
  show();
}

function onScenePick(id, view, inspectFirst = false) {
  if (id >= 200 && id <= 204) {
    const slot = id - 200;
    chooseHand(slot, inspectFirst);
  } else if (id >= 100 && id <= 102) {
    laneAction(['q', 'w', 'e'][id - 100]);
  } else if (id >= 300 && id <= 302) {
    if (view.phase === 'RunDone') {
      clickSceneAction(id, view);
      return;
    }
    const button = examSceneButtons(view, labels)[id - 300];
    if (!button?.enabled) return;
    const offer = offerChoice(view, button.kind);
    if (offer) dispatch(offer);
    else if (button.kind === 'justify') dispatch('JustifyObjection');
    else if (button.kind === 'retract') crossOutStep();
    else clickSceneAction({ end: 300, submit: 301, cancel: 302 }[button.kind], view);
  } else if (id >= 7660 && id <= 7666) {
    inspectEmptyChair();
  }
}

function pointerCell(event) {
  if (!textPresenter?.cellWidth || !textPresenter?.cellLineHeight) return null;
  const rect = graphicsView.getBoundingClientRect();
  const usedWidth = textPresenter.columns * textPresenter.cellWidth;
  const usedHeight = textPresenter.rows * textPresenter.cellLineHeight;
  return {
    column: Math.floor((event.clientX - rect.left - (rect.width - usedWidth) / 2) / textPresenter.cellWidth),
    row: Math.floor((event.clientY - rect.top - (rect.height - usedHeight) / 2) / textPresenter.cellLineHeight),
  };
}

// Pointer position as -1..1 screen coordinates (y up), like the scene projection.
function pointerNdc(event) {
  const rect = graphicsView.getBoundingClientRect();
  return { x: (event.clientX - rect.left) / rect.width * 2 - 1, y: 1 - (event.clientY - rect.top) / rect.height * 2 };
}

function hudTargetAtPoint(event) {
  if (sceneMode !== 'exam' || menuOpen) return null;
  const cell = pointerCell(event);
  const view = currentView();
  if (!cell || !view) return null;
  const target = JSON.parse(wasm.exam_target(viewCache.json, examInput(textPresenter.columns, textPresenter.rows), cell.column, cell.row));
  return target && !target.error ? target : null;
}

function activateHudTarget(target, inspectFirst = false) {
  if (target.kind === 'card') {
    chooseHand(target.index, inspectFirst);
    return;
  }
  if (target.kind === 'lane') {
    laneAction(['q', 'w', 'e'][target.index]);
    return;
  }
  const view = currentView();
  if (!view) return;
  const offer = offerChoice(view, target.id);
  if (offer) dispatch(offer);
  else if (target.id === 'justify') dispatch('JustifyObjection');
  else if (target.id === 'retract') crossOutStep();
  else if (target.id === 'end') clickSceneAction(300, view);
  else if (target.id === 'submit') clickSceneAction(301, view);
  else if (target.id === 'cancel') clickSceneAction(302, view);
  else if (target.id === 'display') cycleDisplayMode();
  else if (target.id === 'cards') toggleHand();
  else if (target.id === 'ok') dismissSpeech();
}

// Look at the room without the hand in the way; and put the examiner's card away.
let handHidden = false;
let dismissedSpeech = null;
function toggleHand() {
  handHidden = !handHidden;
  if (handHidden) cancelSelection();
  show();
}
function dismissSpeech() {
  if (advanceQueuedReaction()) {
    show();
    return;
  }
  dismissedSpeech = speechText;
  sound.cancelSpeech();
  if (registerDeparturePending) {
    registerDeparturePending = false;
    startRegisterStand();
  }
  show();
}

function cancelSelection() {
  if (selectedUid == null && inspectedReward == null && !retractSelect) return;
  selectedUid = null;
  retractSelect = false;
  inspectedReward = null;
  setStatus('');
  show();
}

// Hover feedback: the card rises, lanes and buttons brighten, the cursor becomes a pointer.
function setHover(target) {
  // Reply indices belong to the conversation, never to the combat hover enum.
  if (target?.kind === 'reply') {
    graphicsView.style.cursor = 'pointer';
    if (!target.focus) replyButtons()[target.index]?.focus({preventScroll: true});
    return;
  }
  if (JSON.stringify(target) === JSON.stringify(hoverTarget)) return;
  hoverTarget = target;
  graphicsView.style.cursor = target ? 'pointer' : '';
  const view = currentView();
  if (view && sceneMode === 'exam') void queueGraphics(view);
}

// While a card is dragged it follows the pointer; the scene places it from these screen coordinates.
function dragPlacement() {
  return cardDrag?.active ? { index: cardDrag.index, x: cardDrag.x, y: cardDrag.y } : null;
}

function finishCardDrag(event) {
  if (!cardDrag || event.pointerId !== cardDrag.pointerId) return false;
  const drag = cardDrag;
  cardDrag = null;
  if (!drag.active) return false;
  suppressNextClick = true;
  window.setTimeout(() => { suppressNextClick = false; }, 300);
  const view = currentView();
  const card = view?.hand[drag.index];
  const target = hudTargetAtPoint(event);
  if (!card) {
    show();
    return true;
  }
  if (card.needs_target) {
    if (target?.kind === 'lane') laneAction(['q', 'w', 'e'][target.index]);
    else cancelSelection();
  } else if (pointerNdc(event).y > -0.45) {
    dispatch({ PlayCard: { instance_id: card.instance_id, lane: null } });
  } else {
    cancelSelection();
  }
  return true;
}

// ----- menus (main, pause, settings): state and drawing live in Rust -----

function openMenu(screen) {
  graphicsRenderer?.invalidateHistory();
  menuSession.sync(uiLang, displayMode === 'braille', soundOn, resolutionLevel, qualityLevel, reducedMotion, Math.round(sound.getSpeechVolume() * 4), menuVoicePackState());
  menuSession.open(screen);
  menuOpen = true;
  cancelDragAndHover();
  show();
}

function closeMenu() {
  menuOpen = false;
  graphicsRenderer?.invalidateHistory();
  graphicsView.style.cursor = '';
  if (sceneMode === 'exam' && speechText && speechText !== dismissedSpeech) {
    speechText = '';
    speechStart = 0;
  }
  show();
}

function cancelDragAndHover() {
  cancelNotebookDrag();
  cardDrag = null;
  hoverTarget = null;
  graphicsView.style.cursor = '';
}

// Carries out what the Rust menu asked for.
// A page cannot always close itself: try, then show the farewell card.
function exitGame() {
  sound.setMuted(true);
  menuOpen = false;
  window.close();
  bootEl.classList.remove('is-done');
  document.getElementById('boot-loading').hidden = true;
  const bye = document.getElementById('boot-error');
  bye.textContent = str('exitBye');
  bye.hidden = false;
}

function runMenuEffect(effect) {
  if (effect !== 'none') sound.sfx('ui_click', 0.4);
  if (effect === 'play') {
    menuOpen = false;
    startGame();
  } else if (effect === 'resume') closeMenu();
  else if (effect === 'quit') quitToMenu();
  else if (effect === 'exit') exitGame();
  else if (effect === 'redraw') show();
  else if (effect.startsWith('lang:')) applyLanguage(effect.slice(5));
  else if (effect.startsWith('display:')) setDisplayMode(effect.slice(8));
  else if (effect.startsWith('resolution:')) setDetail(RESOLUTION_KEY, Number(effect.slice(11)));
  else if (effect.startsWith('quality:')) setDetail(QUALITY_KEY, Number(effect.slice(8)));
  else if (effect.startsWith('motion:')) setReducedMotion(effect === 'motion:reduced');
  else if (effect.startsWith('sound:')) setSound(effect === 'sound:on');
  else if (effect.startsWith('speech-volume:')) sound.setSpeechVolume(Number(effect.slice(15)) / 4);
}

function menuKey(event) {
  if (!menuSession.handles(event.code)) return;
  event.preventDefault();
  runMenuEffect(menuSession.key(event.code));
}

function startInteriorWalk() {
  if (!['entrance', 'interior'].includes(sceneMode) || menuOpen || interiorFrame || journeyDoor) return;
  interiorLast = 0;
  interiorFrame = requestAnimationFrame(stepInteriorWalk);
}

function journeyRoute() {
  if (!openingJourney || !interiorWalk) return '';
  const view = currentView();
  const branch = hubMode && !view?.corridor_pending && !view?.night_corridor_pending
    && ['Dormant', 'Returned'].includes(view?.register_errand);
  return interiorWalk.route(branch);
}

function returnToHallway(side) {
  openingJourney = false;
  interiorWalk = null;
  sceneMode = 'hallway';
  if (side) walkSession.place(61, 0, Math.PI);
  else walkSession.place(8, -4.8, Math.PI / 2);
  walkPose = JSON.parse(walkSession.pose());
  walkCameraPitch = 0;
  manualWalk = true;
  walkMessage = walkHint();
  sound.scene('hallway', menuOpen);
}

// The leaves swing open first; the next place appears only once they are open.
const JOURNEY_DOOR_SWING_SECONDS = 1.1;
const JOURNEY_DOOR_HOLD_SECONDS = 0.4;
const JOURNEY_DOOR_ANGLE = 1.45;
let journeyDoor = null;

function journeyDoorAngle() {
  if (!journeyDoor) return 0;
  if (reducedMotion) return JOURNEY_DOOR_ANGLE;
  const swing = Math.min(1, (performance.now() - journeyDoor.start) / 1000 / JOURNEY_DOOR_SWING_SECONDS);
  return JOURNEY_DOOR_ANGLE * (1 - (1 - swing) * (1 - swing));
}

function stepJourneyDoor() {
  if (!journeyDoor) return;
  if (!['entrance', 'interior'].includes(sceneMode)) { journeyDoor = null; return; }
  const elapsed = (performance.now() - journeyDoor.start) / 1000;
  const total = reducedMotion ? JOURNEY_DOOR_HOLD_SECONDS : JOURNEY_DOOR_SWING_SECONDS + JOURNEY_DOOR_HOLD_SECONDS;
  if (elapsed < total) {
    show();
    requestAnimationFrame(stepJourneyDoor);
    return;
  }
  journeyDoor = null;
  if (sceneMode === 'entrance') { interiorWalk = new wasm.InteriorWalk(); sceneMode = 'interior'; }
  else returnToHallway(false);
  show();
}

function advanceJourney() {
  const route = journeyRoute();
  if (!route || route === 'locked' || journeyDoor || menuOpen) return;
  heldWalkKeys.clear();
  sound.sfx('sfx_door_open', 0.7);
  if (route === 'branch') {
    returnToHallway(true);
    show();
    return;
  }
  if (route === 'street') {
    interiorWalk = wasm.InteriorWalk.doorstep();
    sceneMode = 'entrance';
    show();
    return;
  }
  journeyDoor = { start: performance.now() };
  stepJourneyDoor();
}

function stepInteriorWalk(time) {
  interiorFrame = 0;
  if (!['entrance', 'interior'].includes(sceneMode) || menuOpen || !interiorWalk || !heldWalkKeys.size) return;
  const dt = interiorLast ? Math.min((time - interiorLast) / 1000, 0.05) : 1 / 60;
  interiorLast = time;
  const forward = Number(heldWalkKeys.has('KeyW')) - Number(heldWalkKeys.has('KeyS'));
  const side = Number(heldWalkKeys.has('KeyD')) - Number(heldWalkKeys.has('KeyA'));
  const yaw = Number(heldWalkKeys.has('ArrowRight')) - Number(heldWalkKeys.has('ArrowLeft'));
  const pitch = Number(heldWalkKeys.has('ArrowUp')) - Number(heldWalkKeys.has('ArrowDown'));
  if (forward || side) {
    const before = interiorWalk.camera();
    interiorWalk.advance(forward, side, dt);
    const after = interiorWalk.camera();
    walkSound(before[0], before[2], after[0], after[2]);
  }
  interiorWalk.look(yaw * 1.9 * dt, pitch * 1.2 * dt);
  updateLoosePage(currentView());
  const roomSounds = interiorWalk.take_sounds();
  if (roomSounds & 1) sound.sfxBehind('sfx_door_close', 0.32, 0.8);
  if (roomSounds & 2) sound.sfxBehind('repair_knock', 0.18);
  if (roomSounds & 4) sound.sfxBehind('sfx_door_close', 0.22, 0.7);
  const view = currentView();
  if (view) void queueGraphics(view);
  interiorFrame = requestAnimationFrame(stepInteriorWalk);
}

function startGame() {
  readingNotes = false;
  returnToNotebook = false;
  pavelInvited = false;
  pavelAsked = false;
  openingJourney = false;
  interiorWalk = null;
  journeyDoor = null;
  walkCameraPitch = 0;
  if (params.get('interior') === '1') {
    menuOpen = false;
    heldWalkKeys.clear();
    interiorWalk = new wasm.InteriorWalk();
    sceneMode = 'interior';
    show();
    return;
  }
  if (currentView()?.phase === 'RunDone') {
    restartRun();
    return;
  }
  if (registerStandFrame) cancelAnimationFrame(registerStandFrame);
  registerStandFrame = 0;
  registerStand = null;
  menuOpen = false;
  coinOpen = false;
  pavelOpen = false;
  noticeOpen = false;
  honourBoardOpen = false;
  nightReflectionOpen = false;
  nightLedgerOpen = false;
  studentPaperOpen = false;
  registerOpen = false;
  registerDeparturePending = false;
  registerPlacementPending = false;
  registerPaperStart = null;
  registerReviewStart = null;
  windowOpen = false;
  tieOpen = false;
  ritualPresenceEntry = null;
  hubMode = false;
  hubEnteredTicket = -1;
  hallwayPasserbyPending = false;
  hallwayPasserbyStart = null;
  inventoryOpen = false;
  leaf = null;
  tradeRows = null;
  notebookOpen = false;
  notebookAtDesk = false;
  coinOpen = false;
  pavelOpen = false;
  if (currentView()?.corridor_pending || choosingElective(currentView()) || currentView()?.archive_pending || currentView()?.night_corridor_pending || currentView()?.night_escape_pending || ['Seeking', 'Reviewed', 'Enrolled', 'Graduated'].includes(currentView()?.register_errand)) {
    startHub();
    show();
    return;
  }
  let introSeen = false;
  try { introSeen = localStorage.getItem(INTRO_KEY) === '1'; } catch { /* show intro when storage is unavailable */ }
  if (introSeen && !readingsLeft()) {
    sceneMode = 'exam';
    startLampFlicker(0.15);
  } else {
    sceneMode = 'hallway';
    hintClock.hallway = null;
    hintClock.exam = null;
    walkSession = new wasm.WalkSession();
    prepBlend = 0;
    prepTurnStart = null;
    walkSession.set_lang(uiLang);
    walkPose = JSON.parse(walkSession.pose());
    waitingAtDoor = false;
    doorPoses = null;
    manualWalk = true; // no auto-walk: the player walks
    walkMessage = '';
    openingJourney = true;
    journeyHelpVisible = true;
    interiorWalk = wasm.InteriorWalk.entrance();
    sceneMode = 'entrance';
  }
  show();
}

function quitToMenu(force = false) {
  const view = currentView();
  const inProgress = view && view.phase !== 'RunDone';
  if (inProgress && !force) {
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (!window.confirm(str('confirmQuit'))) {
        return;
      }
    }
  }

  ending.close();
  // End the current game so starting from the main menu begins a new run.
  save = newLocalizedGame(BigInt((Date.now() & 0xffffffff) >>> 0));
  persist();
  lastReaction = '';
  lastReactionPriority = false;
  lastFeedbackEvents = [];
  lastFeedbackHistory = false;
  reactionSession?.clear();
  lastReactionTicket = null;

  nightOccupancySeen = 0;
  nightOccupancyCue = null;
  nightScrapeAt = 0;
  nightScrapeBand = 0;
  if (registerStandFrame) cancelAnimationFrame(registerStandFrame);
  registerStandFrame = 0;
  registerStand = null;
  if (prepFrame) cancelAnimationFrame(prepFrame);
  prepFrame = 0;
  prepBlend = 0;
  prepTurnStart = null;
  if (walkFrame) cancelAnimationFrame(walkFrame);
  if (entryAnimationFrame) cancelAnimationFrame(entryAnimationFrame);
  walkFrame = 0;
  entryAnimationFrame = 0;
  entryAnimation = null;
  if (gradebookFrame) cancelAnimationFrame(gradebookFrame);
  gradebookFrame = 0;
  gradebookDeparture = null;
  hallwayPasserbyPending = false;
  hallwayPasserbyStart = null;
  examEntryProgress = null;
  walkSession = null;
  waitingAtDoor = false;
  hubMode = false;
  hubEnteredTicket = -1;
  inventoryOpen = false;
  leaf = null;
  tradeRows = null;
  notebookOpen = false;
  notebookAtDesk = false;
  noticeOpen = false;
  honourBoardOpen = false;
  nightReflectionOpen = false;
  nightLedgerOpen = false;
  studentPaperOpen = false;
  registerOpen = false;
  archiveOpen = false;
  registerDeparturePending = false;
  registerPlacementPending = false;
  registerPaperStart = null;
  registerReviewStart = null;
  windowOpen = false;
  tieOpen = false;
  ritualPresenceEntry = null;
  heldWalkKeys.clear();
  selectedUid = null;
  retractSelect = false;
  inspectedReward = null;
  sceneMode = 'menu';
  openMenu('main');
  cancelDragAndHover();
  show();
}

function cycleDisplayMode() {
  const next = (DISPLAY_MODES.indexOf(displayMode) + 1) % DISPLAY_MODES.length;
  setDisplayMode(DISPLAY_MODES[next]);
}


// Held arrow keys turn the view at a steady speed, once per animation frame
// (key repeat is slow to start and stutters).
const heldLook = new Set();
const LOOK_YAW_SPEED = 1.9;
const LOOK_PITCH_SPEED = 1.2;
let lookFrame = 0;
let lookLast = 0;

function lookTick(time) {
  lookFrame = 0;
  if (!heldLook.size || menuOpen || (sceneMode !== 'hallway' && sceneMode !== 'exam')) {
    heldLook.clear();
    return;
  }
  const dt = lookLast ? Math.min((time - lookLast) / 1000, 0.05) : 1 / 60;
  lookLast = time;
  let yaw = 0;
  let pitch = 0;
  for (const code of heldLook) {
    const direction = keyboardLookDirection(code);
    yaw += direction.yaw;
    pitch += direction.pitch;
  }
  if (sceneMode === 'hallway') {
    if (walkSession) {
      manualWalk = true;
      if (yaw) walkPose = JSON.parse(walkSession.look(yaw * LOOK_YAW_SPEED * dt));
      const limit = wasm.walk_pitch_limit();
      walkCameraPitch = Math.max(-limit, Math.min(limit, walkCameraPitch - pitch * LOOK_PITCH_SPEED * dt));
      maybeNightExposure(time);
      if (time >= nightSeenUntil) walkMessage = walkHint();
    }
  } else {
    examCameraYaw = clampExamYaw(examCameraYaw + yaw * LOOK_YAW_SPEED * dt);
    examCameraPitch = Math.max(-0.55, Math.min(0.55, examCameraPitch - pitch * LOOK_PITCH_SPEED * dt));
    // T065.2: straining to turn all the way around at the commission table
    // draws the answer from behind the player (once per run).
    if ((currentView()?.ticket_index ?? -1) !== 3) {
      chairTurnDone = false;
      chairYawHeldMs = 0;
    } else if (!chairTurnDone) {
      if (Math.abs(examCameraYaw) >= EXAM_YAW_LIMIT - 1e-6 && yaw !== 0) {
        chairYawHeldMs += dt * 1000;
        if (chairYawHeldMs > 700) {
          chairTurnDone = true;
          setStatus(labels.msg_chair_turned);
          sound.sfxBehind('footstep_corridor', 0.4);
          show();
        }
      } else {
        chairYawHeldMs = 0;
      }
    }
  }
  const view = currentView();
  if (view) void queueGraphics(view);
  lookFrame = requestAnimationFrame(lookTick);
}

function applyKeyboardLook(event) {
  if (!keyboardLookDirection(event.code)) return false;
  event.preventDefault();
  heldLook.add(event.code);
  if (!lookFrame) {
    lookLast = 0;
    lookFrame = requestAnimationFrame(lookTick);
  }
  return true;
}

function onKeyDown(event) {
  if (!bootEl.classList.contains('is-done')) return;
  if (ending.open) {
    if (event.repeat) event.preventDefault();
    else if (event.code === 'Escape') {event.preventDefault();quitToMenu();}
    else if (event.code === 'Tab') {
      event.preventDefault();
      document.getElementById(document.activeElement.id === 'ending-menu' ? 'ending-again' : 'ending-menu').focus();
      void queueGraphics(currentView());
    } else if (['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.code)) {
      event.preventDefault();
      const last = event.code === 'ArrowRight' || event.code === 'ArrowDown';
      document.getElementById(last ? 'ending-menu' : 'ending-again').focus();
      void queueGraphics(currentView());
    }
    return;
  }
  if (optionsPanel.open) {
    if (optionsPanel.open && optionsPanel.classList.contains('on-table')) {
      if (event.code === 'Escape' || event.code === 'KeyP') {
        event.preventDefault();
        optionsPanel.close();
      } else if (event.code === 'Enter' || event.code === 'Space') {
        event.preventDefault();
        if (!event.repeat && replyButtons().includes(document.activeElement)) document.activeElement.click();
      } else if (['Tab','ArrowUp','ArrowDown'].includes(event.code)) {
        const buttons = replyButtons();
        const i = buttons.indexOf(document.activeElement);
        event.preventDefault();
        buttons[(i + (event.shiftKey || event.code === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length].focus();
      }
    }
    if (event.repeat) event.preventDefault();
    return;
  }
  if (defeatSequence) {
    event.preventDefault();
    if (!event.repeat && ['Escape', 'Enter', 'Space'].includes(event.code)) showEnding();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyA' && textPresenter?.text) {
    // Keep pointer drag for play. Select the most recent complete text snapshot.
    event.preventDefault();
    textPresenter.flushOverlay(true);
    const range = document.createRange();
    range.selectNodeContents(sceneText);
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return;
  }
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (!notebookOpen && canOpenOptions && event.code === 'KeyP') {
    event.preventDefault();
    if (!event.repeat) openOptions();
    return;
  }
  if (registerStand) {
    event.preventDefault();
    if (event.code === 'Escape' || event.code === 'Enter') finishRegisterStand();
    return;
  }
  if (gradebookDeparture) {
    event.preventDefault();
    if (event.code === 'Escape') finishGradebookDeparture();
    return;
  }
  if (sceneMode === 'intro') {
    event.preventDefault();
    finishIntro();
    return;
  }
  if (sceneMode === 'menu' && !menuOpen) openMenu('main');
  if (menuOpen) {
    menuKey(event);
    return;
  }
  if (roomWalk && event.code !== 'Escape') {
    event.preventDefault();
    if (roomKeys.includes(event.code)) moveInRoom(event.code);
    else if (!event.repeat && ['KeyE','Enter'].includes(event.code)) searchRoom();
    return;
  }
  if (!loosePage.hidden && (event.code === 'KeyE' || event.code === 'Enter')) {
    event.preventDefault();
    if (!event.repeat) loosePage.click();
    return;
  }
  if (sceneMode === 'hallway' && (currentView()?.labyrinth || entryAnimation?.phase === 'landing')) {
    event.preventDefault();
    if (event.repeat || entryAnimation) return;
    if (event.code === 'Escape') openMenu('pause');
    if (event.code === 'KeyA' || event.code === 'ArrowLeft') turnAtLanding(false);
    if (event.code === 'KeyD' || event.code === 'ArrowRight') turnAtLanding(true);
    return;
  }
  if (sceneMode === 'interior' || sceneMode === 'entrance') {
    if (journeyDoor) { event.preventDefault(); return; }
    if (event.code === 'Escape') {
      event.preventDefault();
      heldWalkKeys.clear();
      openMenu('pause');
    } else if ((event.code === 'KeyE' || event.code === 'Enter') && journeyRoute()) {
      event.preventDefault();
      advanceJourney();
    } else if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.code)) {
      event.preventDefault();
      journeyHelpVisible = false;
      heldWalkKeys.add(event.code);
      startInteriorWalk();
    }
    return;
  }
  if (event.code === 'Escape') {
    event.preventDefault();
    if (readingNotes) { if (!event.repeat) takePage(-1); }
    else if (coinOpen) { coinOpen = false; sound.cancelSpeech(); show(); }
    else if (pavelOpen) { pavelOpen = false; sound.cancelSpeech(); show(); }
    else if (noticeOpen) closeNoticeBoard();
    else if (studentPaperOpen) closeStudentPaper();
    else if (registerOpen) { registerOpen = false; show(); }
    else if (archiveOpen) { archiveOpen = false; show(); }
    else if (windowOpen) closeWindowRitual();
    else if (tieOpen) { tieOpen = false; show(); }
    else if (notebookOpen) { toggleInventory(); }
    else if (inventoryOpen) toggleInventory();
    else if (selectedUid != null || inspectedReward != null || retractSelect) cancelSelection();
    else openMenu('pause');
    return;
  }
  if (coinOpen) {
    if (conversationStep('coin', coinStage)?.next != null && (event.code === 'Enter' || event.code === 'KeyE')) { advanceCoin(); return; }
    if (event.code === 'Digit1' || event.code === 'Numpad1') chooseCoin(false);
    else if (event.code === 'Digit2' || event.code === 'Numpad2') chooseCoin(true);
    return;
  }
  if (pavelOpen) {
    if (!event.repeat && (event.code === 'Enter' || event.code === 'KeyE')) advancePavel();
    return;
  }
  if (tieOpen) {
    if (event.code === 'KeyT' || event.code === 'Enter') confirmTieChoice();
    return;
  }
  if (windowOpen) {
    if (event.code === 'Enter' || event.code === 'KeyE') {
      if (currentView()?.window_invocations === 2) confirmWindowRitual();
      else closeWindowRitual();
    }
    return;
  }
  if (noticeOpen) {
    if (event.code === 'Enter' || event.code === 'KeyE') closeNoticeBoard();
    return;
  }
  if (studentPaperOpen) {
    if (event.code === 'Enter' || event.code === 'KeyE') closeStudentPaper();
    return;
  }
  if (registerOpen) {
    if (event.code === 'Digit1' || event.code === 'Numpad1') { event.preventDefault(); chooseRegister('Enrolled'); }
    else if (event.code === 'Digit2' || event.code === 'Numpad2') { event.preventDefault(); chooseRegister('Graduated'); }
    return;
  }
  if (archiveOpen) {
    if (!event.repeat && ['Digit1','Digit2','Numpad1','Numpad2'].includes(event.code)) {
      event.preventDefault();
      chooseArchive(Number(event.code.at(-1)));
    }
    return;
  }
  if (inventoryOpen) {
    if (notebookOpen) {
      if (notebookDrag) return;
      if (tradeRows && event.code === 'Enter') { event.preventDefault(); if (!event.repeat) offerTrade(); return; }
      if (leaf) {
        if (leaf.encounter && !/^Digit[12]$/.test(event.code)) return;
        if (leaf.encounter && /^Digit[12]$/.test(event.code)) {
          const index = Number(event.code.slice(-1))-1;
          if (!event.repeat && leaf.rows[index]) { leaf.index = index; turnLeaf(2); }
          return;
        }
        if (leaf.rows[0]?.kind === 'BoardCorrectionAnswer' && !/^Digit[1-3]$/.test(event.code)) return;
        if (/^Digit[1-3]$/.test(event.code) && leaf.rows[0]?.kind === 'BoardCorrectionAnswer') {
          const index = leaf.rows.findIndex(row => row.args.choice === Number(event.code.slice(-1)));
          if (index >= 0 && !event.repeat) { leaf.index = index; turnLeaf(2); }
          return;
        }
        const key = {ArrowLeft:-1, ArrowRight:1, Enter:2, KeyE:2, KeyN:0, KeyI:0}[event.code];
        if (key != null && !event.repeat) { event.preventDefault(); turnLeaf(key); }
        return;
      }
      if (event.code === 'KeyP' || event.code === 'PageDown') { event.preventDefault(); readFromNotebook(); return; }
      const count = currentView()?.notebook_cards?.length ?? 0;
      if (event.code === 'KeyI' || event.code === 'KeyN') { event.preventDefault(); toggleInventory(); return; }
      if (event.code === 'ArrowUp') { event.preventDefault(); notebookSelected = Math.max(0, notebookSelected - 1); show(); return; }
      if (event.code === 'ArrowDown') { event.preventDefault(); notebookSelected = Math.min(Math.max(0, count - 1), notebookSelected + 1); show(); return; }
      if (event.code === 'ArrowLeft') { event.preventDefault(); if (!event.repeat) editNotebook(1); return; }
      if (event.code === 'ArrowRight') { event.preventDefault(); if (!event.repeat) editNotebook(-1); return; }
      return;
    }
    if (event.code === 'KeyN') { event.preventDefault(); openNotebook(); return; }
    if (event.code === 'KeyI') { event.preventDefault(); toggleInventory(); return; }
    if (event.code === 'KeyT') { event.preventDefault(); openTieChoice(); return; }
    const digit = /^(?:Digit|Numpad)([1-4])$/.exec(event.code);
    if (digit) { event.preventDefault(); setInventoryPage(Number(digit[1]) - 1); return; }
    if (event.code === 'ArrowRight') { event.preventDefault(); nextInventoryPage(); return; }
    if (event.code === 'ArrowLeft') { event.preventDefault(); setInventoryPage(inventoryPage === null ? null : inventoryPage - 1); return; }
    return;
  }
  if (sceneMode === 'hallway' && preparing()) {
    const digit = /^(?:Digit|Numpad)([0-9])$/.exec(event.code);
    if (digit && !event.repeat) {
      event.preventDefault();
      const number = Number(digit[1]);
      takePage(number === 0 ? -1 : number - 1);
    }
    return;
  }
  if (applyKeyboardLook(event)) return;
  if (event.repeat) return;
  if (sceneMode === 'hallway') {
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(event.code)) {
      event.preventDefault();
      // Entry animation commits the transition; the E prompt does not.
      if (entryAnimation) return;
      manualWalk = true;
      heldWalkKeys.add(event.code);
      startHallwayWalk();
      return;
    }
    // W053 quick-walk: after the corridor loop is known, T walks straight
    // to the next door (presentation only — core state untouched, optional
    // inspections remain available on foot).
    if (event.code === 'KeyT' && hubMode && !entryAnimation && currentView()?.corridor_looped
        && !currentView().archive_pending && !currentView().night_escape_pending && !currentView().night_corridor_pending) {
      event.preventDefault();
      const x = HUB_DOOR_X[currentView().ticket_index - 1];
      if (x === undefined) return;
      heldWalkKeys.clear();
      walkSession.place(x, 0.4, Math.PI / 2);
      walkPose = JSON.parse(walkSession.pose());
      walkCameraPitch = 0;
      manualWalk = true;
      walkMessage = walkHint();
      show();
      return;
    }
    if (event.code === 'KeyI') { event.preventDefault(); toggleInventory(); return; }
    if (event.code === 'KeyN') { event.preventDefault(); openNotebook(); return; }
    if (event.code === 'Enter' || event.code === 'KeyE') {
      event.preventDefault();
      if (inventoryOpen) return;
      if (inspectClue()) return;
      if (nearArchive()) openArchive();
      else if (nearFoyerDoor()) enterFoyer();
      else if (hasLegal(currentView(), "ReinforceNightCircle")) reinforceNightCircle();
      else if (nearCoin()) takeCoin();
      else if (nearPavel()) {
        if (!event.repeat) talkToPavel();
      }
      else if (nearReadingNotebook()) openNotebook(true);
      else if (nearNoticeBoard()) openNoticeBoard();
      else if (nearNightChalk()) takeNightChalk();
      else if (nearCircleSegment() >= 0) repairNightCircle();
      else if (nearNightLedger()) openNightLedger();
      else if (nearRegisterCabinet()) openRegisterCabinet();
      else if (nearHelperDoor()) openHelperDoor();
      else if (nearWindow() && canInspectNightReflection()) openNightReflection();
      else if (nearWindow()) openWindowRitual();
      else if (nearStudentPaper()) openStudentPaper();
      else if (nearExitDoor()) attemptCorridorExit();
      else if (hubMode) enterHubDoor();
      else if (waitingAtDoor) openExamDoor();
      else if (event.code === 'Enter' || wasm.door_ticket_at(walkPose[0], walkPose[1]) === 0) approachExamDoor();
      return;
    }
    if (!['KeyM', 'KeyB'].includes(event.code)) return;
  }
  if (event.code === 'Space' || event.code === 'Enter') {
    event.preventDefault();
    const view = currentView();
    if (view?.phase === 'RunDone') showEnding();
    else if (event.code === 'Enter') confirmOrDismiss(); // Enter only confirms; ending a turn takes a deliberate Space
    else if (view?.phase === 'Reward') dispatch({ TakeReward: { card_def_id: null } });
    else if (hasLegal(view, 'AskForFifth')) dispatch('AskForFifth');
    else if (hasLegal(view, 'EndTurn')) dispatch('EndTurn');
  } else if (/^Digit[1-9]$/.test(event.code)) {
    const view = currentView();
    const offer = offerChoice(view, { Digit1: 'accept', Digit2: 'decline' }[event.code]);
    if (offer) {
      dispatch(offer);
      return;
    }
    chooseHand(Number(event.code.slice(-1)) - 1);
  } else if (event.code === 'Tab') {
    // Arrow keys already turn the head in the exam room; Tab walks the hand.
    event.preventDefault();
    stepHandSelection(event.shiftKey ? -1 : 1);
  } else if (event.code === 'KeyH') {
    toggleHand();
  } else if (event.code === 'KeyO') {
    dismissSpeech();
  } else if (event.code === 'KeyQ') {
    laneAction('q', event.shiftKey);
  } else if (event.code === 'KeyW') {
    laneAction('w', event.shiftKey);
  } else if (event.code === 'KeyE') {
    laneAction('e', event.shiftKey);
  } else if (event.code === 'KeyS') {
    const view = currentView();
    if (hasLegal(view, 'SubmitTicket')) dispatch('SubmitTicket');
  } else if (event.code === 'KeyJ') {
    if (hasLegal(currentView(), 'JustifyObjection')) dispatch('JustifyObjection');
  } else if (event.code === 'KeyX') {
    chooseResponse(c => c.kind === 'ContestSupport' && (selectedUid == null || c.args.instance_id === selectedUid));
  } else if (event.code === 'KeyF') {
    chooseResponse(c => c.kind === 'ConcedeArgument');
  } else if (event.code === 'KeyI') {
    chooseResponse(c => c.kind === 'SpendInsight' && !!c.args.redirect_lane === event.shiftKey);
  } else if (event.code === 'KeyV') {
    chooseResponse(c => c.kind === (event.shiftKey ? 'WithdrawStudentArgument' : 'ReinforceArgument'));
  } else if (event.code === 'KeyR') {
    crossOutStep();
  } else if (event.code === 'KeyM') {
    cycleDisplayMode();
  } else if (event.code === 'KeyB') {
    setDisplayMode('braille');
  }
}

// ----- boot overlay (HTML): language choice, loading, and graphics errors -----

const bootEl = document.getElementById('boot');

function bootTitle() {
  document.getElementById('boot-title').textContent = uiLang === 'ru' ? 'ЭКЗАМЕН' : 'AN EXAM';
  document.getElementById('boot-version').textContent = uiLang === 'ru'
    ? `версия ${GAME_VERSION} бета` : `v${GAME_VERSION} beta`;
}

// Stored choice, else the browser locale (Russian for ru*, English otherwise).
function inferLanguage() {
  let stored = null;
  try { stored = localStorage.getItem(LANG_KEY); } catch { /* browser storage is optional */ }
  if (stored === 'ru' || stored === 'en') return stored;
  const locales = navigator.languages?.length ? navigator.languages : [navigator.language];
  return String(locales[0] ?? '').toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

// Browsers keep audio locked until a gesture; the first one unlocks it.
function unlockSoundOnGesture() {
  const unlock = () => {
    sound.unlock();
    // A line may have appeared before the first gesture unlocked audio.
    // Ask Rust for it again rather than leaving the visible line silent.
    if (soundOn && sceneMode === 'exam' && speechText && speechText !== dismissedSpeech) {
      speechText = '';
      speechStart = 0;
      show();
    }
    for (const type of ['keydown', 'pointerdown']) document.removeEventListener(type, unlock, true);
  };
  for (const type of ['keydown', 'pointerdown']) document.addEventListener(type, unlock, true);
}

document.addEventListener('visibilitychange', () => {
  if (sceneMode !== 'exam' || menuOpen || !speechText || speechText === dismissedSpeech) return;
  if (document.hidden) sound.cancelSpeech();
  else {
    speechText = '';
    speechStart = 0;
    show();
  }
});

const BOOT_BAR = 24;

function bootProgress(text, fraction) {
  document.getElementById('boot-loading').hidden = false;
  document.getElementById('boot-text').textContent = text;
  const filled = Math.round(fraction * BOOT_BAR);
  document.getElementById('boot-fill').textContent = `[${'#'.repeat(filled)}${'.'.repeat(BOOT_BAR - filled)}]`;
}

function bootFail(text) {
  document.getElementById('boot-loading').hidden = true;
  const error = document.getElementById('boot-error');
  error.textContent = text;
  error.hidden = false;
}

async function boot() {
  uiLang = inferLanguage();
  unlockSoundOnGesture();
  document.documentElement.lang = uiLang;
  bootTitle();
  bootProgress(str('loadingGame'), 0.15);
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', (event) => {
    heldWalkKeys.delete(event.code);
    heldLook.delete(event.code);
  });
  window.addEventListener('blur', () => {
    heldWalkKeys.clear();
    heldLook.clear();
    touchHubWalkPointer = null;
  });
  window.addEventListener('resize', () => {
    resizePending = true;
    const view = currentView();
    if (view) void queueGraphics(view);
  });
  new ResizeObserver(() => {
    resizePending = true;
    const view = currentView();
    if (view) void queueGraphics(view);
  }).observe(graphicsView);

  const finishPointerLook = (event, allowClick) => {
    if (!pointerLook || event.pointerId !== pointerLook.pointerId) return;
    if (allowClick && pointerLook.moved) {
      suppressNextClick = true;
      window.setTimeout(() => { suppressNextClick = false; }, 300);
    }
    pointerLook = null;
    graphicsView.classList.remove('is-looking');
    if (graphicsView.hasPointerCapture(event.pointerId)) graphicsView.releasePointerCapture(event.pointerId);
  };

  graphicsView.addEventListener('pointerdown', (event) => {
    if (optionsPanel.open) {
      const target = activeReply() == null ? null : hudTargetAtPoint(event);
      const button = target?.kind === 'reply' && replyButtons()[target.index];
      if (!button) optionsPanel.close();
      else if (target.focus) button.focus({preventScroll: true});
      else button.click();
      event.preventDefault();
      suppressNextClick = true;
      window.setTimeout(() => { suppressNextClick = false; }, 300);
      return;
    }
    if (defeatSequence) { event.preventDefault(); showEnding(); return; }
    if (!event.isPrimary || event.button !== 0) return;
    if (fieldPress(event)) return;
    if (gradebookDeparture || registerStand || currentView()?.labyrinth || ending.open || roomWalk) return;
    if (sceneMode === 'intro') {
      suppressNextClick = true;
      finishIntro();
      return;
    }
    if (notebookOpen && !menuOpen) { startNotebookDrag(event); return; }
    if (menuOpen || coinOpen || pavelOpen || noticeOpen || studentPaperOpen || registerOpen || archiveOpen || windowOpen || tieOpen || inventoryOpen || sceneMode === 'menu') return;
    const target = hudTargetAtPoint(event);
    const cell = pointerCell(event);
    const route = journeyRoute();
    if (route && route !== 'locked' && cell && cell.row === (textPresenter.rows >= 7 ? textPresenter.rows - 4 : textPresenter.rows - 1)) {
      event.preventDefault();
      suppressNextClick = true;
      window.setTimeout(() => { suppressNextClick = false; }, 300);
      advanceJourney();
      return;
    }
    if (event.pointerType === 'touch' && (sceneMode === 'interior' || sceneMode === 'entrance')
        && cell && cell.row === 0 && cell.column >= textPresenter.columns - 7) {
      event.preventDefault();
      suppressNextClick = true;
      window.setTimeout(() => { suppressNextClick = false; }, 300);
      if (route && route !== 'locked') advanceJourney();
      else { heldWalkKeys.clear(); openMenu('pause'); }
      return;
    }
    if (event.pointerType === 'touch' && (sceneMode === 'interior' || sceneMode === 'entrance')
        && cell && textPresenter.rows >= 6 && cell.row >= textPresenter.rows - 4) {
      event.preventDefault();
      journeyHelpVisible = false;
      touchHubWalkPointer = event.pointerId;
      heldWalkKeys.add('KeyW');
      graphicsView.setPointerCapture(event.pointerId);
      startInteriorWalk();
      return;
    }
    if (event.pointerType === 'touch' && sceneMode === 'hallway' && hallwayWalkStrip() && !entryAnimation && !deskBusy()
        && cell && textPresenter.rows >= 6 && cell.row >= textPresenter.rows - 4 && cell.row < textPresenter.rows && cell.column >= 0 && cell.column < textPresenter.columns) {
      event.preventDefault();
      touchHubWalkPointer = event.pointerId;
      manualWalk = true;
      heldWalkKeys.add('KeyW');
      graphicsView.setPointerCapture(event.pointerId);
      startHallwayWalk();
      return;
    }
    const touchControl = event.pointerType === 'touch' && (target
      || (sceneMode === 'exam' && compactCardGridVisible() && cell && touchStripContains(cell.column, cell.row, textPresenter.columns, textPresenter.rows, touchStripCardCount())));
    // W015: long-press inspect — Rust computes the detail text
    // (wasm.exam_inspect); JS only forwards the cell and shows it.
    if (sceneMode === 'exam' && target && (target.kind === 'card' || target.kind === 'lane')) {
      const inspectCell = cell;
      const inspectPointer = event.pointerId;
      window.setTimeout(() => {
        if (pointerLook?.pointerId !== inspectPointer || pointerLook.moved) return;
        const reply = JSON.parse(wasm.exam_inspect(viewCache.json, examInput(textPresenter.columns, textPresenter.rows), inspectCell.column, inspectCell.row));
        if (reply?.text) setStatus(reply.text);
      }, 450);
    }
    const view = currentView();
    if (target?.kind === 'card' && !retractSelect && view?.phase !== 'Reward' && view?.hand[target.index]?.playable) {
      cardDrag = { pointerId: event.pointerId, index: target.index, startX: event.clientX, startY: event.clientY, active: false, x: 0, y: 0 };
    }
    pointerLook = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      lookEnabled: !touchControl && !cardDrag,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      backFromDoor: false,
      moved: false,
    };
    graphicsView.setPointerCapture(event.pointerId);
  });
  graphicsView.addEventListener('pointermove', (event) => {
    if (roomWalk || ending.open || leaf?.encounter) return;
    if (notebookDrag) { moveNotebookDrag(event); return; }
    if (notebookOpen && !menuOpen && event.pointerType === 'mouse') {
      const cell = pointerCell(event);
      const hit = notebookHit(cell);
      graphicsView.style.cursor = hit >= 0 && hit % 3 !== 1 ? 'grab'
        : hit >= 0 || notebookSurface(cell) >= 2 ? 'pointer' : '';
      if (hit >= 0 && hit % 3 !== 1 && notebookSelected !== Math.floor(hit / 3)) {
        notebookSelected = Math.floor(hit / 3);
        void queueGraphics(currentView());
      }
      return;
    }
    if (gradebookDeparture || registerStand) return;
    if (menuOpen) {
      const cell = pointerCell(event);
      if (!cell) return;
      const { columns, rows } = textPresenter;
      if (menuSession.hover(cell.column, cell.row, columns, rows)) show();
      graphicsView.style.cursor = menuSession.over_item(cell.column, cell.row, columns, rows) ? 'pointer' : '';
      return;
    }
    if (noticeOpen || studentPaperOpen || registerOpen || archiveOpen || windowOpen || tieOpen || inventoryOpen) return;
    if (sceneMode === 'hallway' && preparing()) {
      const cell = pointerCell(event);
      const view = currentView();
      if (!cell || !view || !prepReady()) return;
      const hit = pageTarget(view, cell);
      const next = hit >= 0 ? hit : null;
      graphicsView.style.cursor = next === null ? '' : 'pointer';
      if (next !== prepHover) {
        prepHover = next;
        void queueGraphics(view);
      }
      return;
    }
    if (cardDrag && event.pointerId === cardDrag.pointerId) {
      if (!cardDrag.active && Math.hypot(event.clientX - cardDrag.startX, event.clientY - cardDrag.startY) > (event.pointerType === 'touch' ? 12 : 6)) {
        cardDrag.active = true;
        const card = currentView()?.hand[cardDrag.index];
        if (card) selectedUid = card.instance_id;
        setHover(null);
      }
      if (cardDrag.active) {
        const ndc = pointerNdc(event);
        cardDrag.x = ndc.x;
        cardDrag.y = ndc.y;
        const view = currentView();
        if (view) void queueGraphics(view);
      }
      return;
    }
    if (!pointerLook) {
      if (sceneMode === 'exam') setHover(hudTargetAtPoint(event));
      return;
    }
    if (event.pointerId !== pointerLook.pointerId) return;
    const dx = event.clientX - pointerLook.lastX;
    const dy = event.clientY - pointerLook.lastY;
    pointerLook.lastX = event.clientX;
    pointerLook.lastY = event.clientY;
    if (!pointerLook.moved
      && Math.hypot(event.clientX - pointerLook.startX, event.clientY - pointerLook.startY) > (pointerLook.pointerType === 'touch' ? 10 : 4)) {
      pointerLook.moved = true;
      const totalX = event.clientX - pointerLook.startX;
      const totalY = event.clientY - pointerLook.startY;
      pointerLook.backFromDoor = pointerLook.pointerType === 'touch'
        && sceneMode === 'hallway' && waitingAtDoor && !deskBusy() && !inventoryOpen
        && totalY > 10 && totalY > Math.abs(totalX) * 1.4;
      graphicsView.classList.add('is-looking');
    }
    if (!pointerLook.lookEnabled || !pointerLook.moved) return;
    if ((sceneMode === 'interior' || sceneMode === 'entrance') && interiorWalk) {
      journeyHelpVisible = false;
      interiorWalk.look(dx * 0.004, -dy * 0.004);
    } else if (sceneMode === 'hallway' && walkSession) {
      manualWalk = true;
      if (pointerLook.backFromDoor && dy > 0 && !entryAnimation && !deskBusy()) {
        const steps = Math.min(5, Math.ceil(dy / 60));
        for (let step = 0; step < steps; step += 1) {
          walkPose = JSON.parse(walkSession.advance(-1, 0, 0.05));
        }
        walkSession.take_events();
        waitingAtDoor = walkSession.done();
        walkMessage = waitingAtDoor ? '' : walkHint();
      } else if (!pointerLook.backFromDoor && (dx !== 0 || dy !== 0)) {
        if (dx !== 0) walkPose = JSON.parse(walkSession.look(-dx * 0.004));
        const limit = wasm.walk_pitch_limit();
        walkCameraPitch = Math.max(-limit, Math.min(limit, walkCameraPitch - dy * 0.004));
        maybeNightExposure(performance.now());
      } else {
        return;
      }
    } else if (sceneMode === 'exam') {
      if (dx === 0) return;
      examCameraYaw = clampExamYaw(examCameraYaw + dx * 0.006);
    } else {
      return;
    }
    const view = currentView();
    if (view) void queueGraphics(view);
  });
  const stopTouchHubWalk = (event) => {
    if (touchHubWalkPointer !== event.pointerId) return false;
    touchHubWalkPointer = null;
    heldWalkKeys.delete('KeyW');
    if (graphicsView.hasPointerCapture(event.pointerId)) graphicsView.releasePointerCapture(event.pointerId);
    suppressNextClick = true;
    window.setTimeout(() => { suppressNextClick = false; }, 300);
    return true;
  };
  graphicsView.addEventListener('pointerup', (event) => {
    stopRoomPointer(event);
    if (finishNotebookDrag(event, false)) return;
    if (stopTouchHubWalk(event)) return;
    finishCardDrag(event);
    finishPointerLook(event, true);
  });
  graphicsView.addEventListener('pointercancel', (event) => {
    stopRoomPointer(event);
    if (finishNotebookDrag(event, true)) return;
    if (stopTouchHubWalk(event)) return;
    if (cardDrag?.active) cancelSelection();
    cardDrag = null;
    finishPointerLook(event, false);
  });
  graphicsView.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    if (gradebookDeparture) {
      finishGradebookDeparture();
      return;
    }
    if (menuOpen) runMenuEffect(menuSession.back());
    else if (sceneMode === 'exam') cancelSelection();
  });
  graphicsView.addEventListener('lostpointercapture', (event) => {
    stopRoomPointer(event);
    if (finishNotebookDrag(event, true)) return;
    if (!stopTouchHubWalk(event)) finishPointerLook(event, false);
  });

  graphicsView.addEventListener('click', async (event) => {
    if (ending.open || defeatSequence || roomWalk) return;
    if (registerStand) {
      finishRegisterStand();
      return;
    }
    if (gradebookDeparture) {
      finishGradebookDeparture();
      return;
    }
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    if (menuOpen) {
      const cell = pointerCell(event);
      if (cell) runMenuEffect(menuSession.click(cell.column, cell.row, textPresenter.columns, textPresenter.rows));
      return;
    }
    if (currentView()?.labyrinth || entryAnimation?.phase === 'landing') return;
    if (sceneMode === 'hallway' && pavelOpen) { advancePavel(); return; }
    if (sceneMode === 'hallway' && preparing()) {
      const cell = pointerCell(event);
      const view = currentView();
      if (cell && view) {
        const hit = pageTarget(view, cell);
        if (hit >= 0) takePage(hit < view.reward_choices.length ? hit : -1);
      }
      return;
    }
    if (sceneMode === 'menu' || sceneMode === 'interior' || sceneMode === 'entrance') return;
    const inspectFirst = event.pointerType === 'touch' || (touchInput && !event.pointerType);
    const hudTarget = hudTargetAtPoint(event);
    if (hudTarget) {
      activateHudTarget(hudTarget, inspectFirst);
      return;
    }
    if (sceneMode === 'exam' && compactCardGridVisible()) {
      const cell = pointerCell(event);
      if (cell && touchStripContains(cell.column, cell.row, textPresenter.columns, textPresenter.rows, touchStripCardCount())) return;
    }
    if (sceneMode === 'hallway') {
      if (registerOpen) {
        const rect = graphicsView.getBoundingClientRect();
        if (event.clientY < rect.top + rect.height / 3) { registerOpen = false; show(); }
        else chooseRegister(event.clientX < rect.left + rect.width / 2 ? 'Enrolled' : 'Graduated');
        return;
      }
      if (archiveOpen) {
        const cell = pointerCell(event);
        if (cell && (!documentFocusActive() || reducedMotion || performance.now() - documentFocus.started >= 500)) {
          chooseArchive(wasm.archive_choice(textPresenter.columns, textPresenter.rows, cell.column, cell.row));
        }
        return;
      }
      if (tieOpen) {
        if (event.clientX >= graphicsView.getBoundingClientRect().left + graphicsView.getBoundingClientRect().width / 2) confirmTieChoice();
        else { tieOpen = false; show(); }
        return;
      }
      if (windowOpen) {
        if (currentView()?.window_invocations === 2
            && event.clientX >= graphicsView.getBoundingClientRect().left + graphicsView.getBoundingClientRect().width / 2) confirmWindowRitual();
        else closeWindowRitual();
        return;
      }
      if (coinOpen) {
        const rect = graphicsView.getBoundingClientRect();
        if (event.clientY < rect.top + rect.height * 0.2) {
          coinOpen = false;
          sound.cancelSpeech();
          show();
          return;
        }
        if (conversationStep('coin', coinStage)?.next != null) { advanceCoin(); return; }
        chooseCoin(event.clientX >= rect.left + rect.width / 2);
        return;
      }
      if (noticeOpen) {
        closeNoticeBoard();
        return;
      }
      if (studentPaperOpen) {
        closeStudentPaper();
        return;
      }
      if (inventoryOpen) {
        if (notebookOpen) {
          const cell = pointerCell(event);
          if (leaf && cell) {
            turnLeaf(wasm.leaf_target(textPresenter.columns,textPresenter.rows,cell.column,cell.row));
            return;
          }
          const hit = notebookHit(cell);
          const surface = notebookSurface(cell);
          if (surface === 3) readFromNotebook();
          else if (surface === 2 || hit === -1) toggleInventory();
          else if (hit >= 0) {
            notebookSelected = Math.floor(hit / 3);
            setStatus();
            show();
          }
          return;
        }
        const target = pointerCell(event);
        if (target && target.row === textPresenter.rows - 1 && hasLegal(currentView(), 'TieGradebook')) {
          openTieChoice();
          return;
        }
        const rect = graphicsView.getBoundingClientRect();
        const fraction = (event.clientX - rect.left) / rect.width;
        if (fraction >= 1 / 3 && fraction < 2 / 3 && inventoryPage === null) openNotebook();
        else if (fraction >= 2 / 3) nextInventoryPage();
        else toggleInventory();
        return;
      }
      const cell = pointerCell(event);
      const headerRows = nightPresence() && textPresenter.columns >= 24 && textPresenter.rows >= 28 ? 4 : 1;
      if (touchInput && cell && cell.row >= 0 && cell.row < headerRows && cell.column >= 0 && cell.column < textPresenter.columns - 11 && textPresenter.columns >= 24 && nightPresence()) {
        toggleNightGaze();
        return;
      }
      if (touchInput && cell && cell.row >= 0 && cell.row < headerRows && cell.column >= textPresenter.columns - 11) {
        toggleInventory();
        return;
      }
      // A mouse click on a specific corridor object must not activate a
      // different nearby object merely because the walker is closer to it.
      if (!touchInput && hubMode && graphicsRenderer) {
        const rect = graphicsView.getBoundingClientRect();
        const x = Math.floor((event.clientX - rect.left) / rect.width * graphicsRenderer.width);
        const y = Math.floor((event.clientY - rect.top) / rect.height * graphicsRenderer.height);
        try {
          const hit = await graphicsRenderer.pick(x, y);
          const target = wasm.hallway_object_target(Math.round(hit.id));
          if (target === 'coin' && hasLegal(currentView(), 'TakeCoin')) {
            if (nearCoin()) takeCoin();
            else { walkMessage = labels.msg_approach_coin; show(); }
            return;
          }
          if (target === 'register' && currentView()?.register_errand === 'Seeking') {
            if (nearRegisterCabinet()) openRegisterCabinet();
            else { walkMessage = labels.msg_register_goal; show(); }
            return;
          }
        } catch (error) {
          setGraphicsError(str('graphicsError', error.message || error));
          return;
        }
      }
      if (inspectClue()) return;
      if (nearArchive()) { openArchive(); return; }
      if (nearFoyerDoor()) { enterFoyer(); return; }
      if (hasLegal(currentView(), "ReinforceNightCircle")) {
        reinforceNightCircle();
        return;
      }
      if (nearCoin()) {
        takeCoin();
        return;
      }
      if (nearPavel()) { talkToPavel(); return; }
      if (nearReadingNotebook()) { openNotebook(true); return; }
      if (nearNoticeBoard()) {
        openNoticeBoard();
        return;
      }
      if (nearNightChalk()) {
        takeNightChalk();
        return;
      }
      if (nearCircleSegment() >= 0) {
        repairNightCircle();
        return;
      }
      if (nearNightLedger()) {
        openNightLedger();
        return;
      }
      if (nearRegisterCabinet()) {
        openRegisterCabinet();
        return;
      }
      if (nearHelperDoor()) {
        openHelperDoor();
        return;
      }
      if (nearWindow() && canInspectNightReflection()) {
        openNightReflection();
        return;
      }
      if (nearWindow()) {
        openWindowRitual();
        return;
      }
      if (nearStudentPaper()) {
        openStudentPaper();
        return;
      }
      if (nearExitDoor()) {
        attemptCorridorExit();
        return;
      }
      if (hubMode) {
        enterHubDoor();
        return;
      }
      if (!waitingAtDoor) {
        if (touchInput) {
          manualWalk = false;
          heldWalkKeys.clear();
          startHallwayWalk();
        }
        return;
      }
      if (!graphicsRenderer || !window.getSelection()?.isCollapsed) return;
      const rect = graphicsView.getBoundingClientRect();
      const x = Math.floor((event.clientX - rect.left) / rect.width * graphicsRenderer.width);
      const y = Math.floor((event.clientY - rect.top) / rect.height * graphicsRenderer.height);
      try {
        const hit = await graphicsRenderer.pick(x, y);
        if (isExamDoorPart(hit.id)) openExamDoor();
        else {
          walkMessage = touchInput ? labels.msg_look_door_touch : labels.msg_look_door;
          const view = currentView();
          if (view) void queueGraphics(view);
        }
      } catch (error) {
        setGraphicsError(str('graphicsError', error.message || error));
      }
      return;
    }
    if (!graphicsRenderer || !window.getSelection()?.isCollapsed) return;
    const view = currentView();
    if (!view) return;
    const rect = graphicsView.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) / rect.width * graphicsRenderer.width);
    const y = Math.floor((event.clientY - rect.top) / rect.height * graphicsRenderer.height);
    try {
      const hit = await graphicsRenderer.pick(x, y);
      if (save && hit.id > 0) onScenePick(Math.round(hit.id), view, inspectFirst);
      else cancelSelection();
    } catch (error) {
      setGraphicsError(str('graphicsError', error.message || error));
    }
  });

  try {
    const pkg = await import('./pkg/exam_wasm.js');
    await pkg.default();
    wasm = pkg;
    reactionSession = new wasm.ReactionSession();
    sound.setAcoustics(JSON.parse(wasm.acoustic_config()));
    sound.setVoiceCatalogFactory(data => new wasm.VoiceCatalog(JSON.stringify(data)));
    loadLabels();
  } catch (error) {
    bootFail(str('packageMissing', error.message || error));
    return;
  }

  if (typeof wasm.graphics_scene_packet !== 'function') {
    bootFail(str('graphicsError', 'scene packet export is missing'));
    return;
  }
  if (typeof wasm.hallway_scene_packet !== 'function') {
    bootFail(str('graphicsError', 'hallway scene packet export is missing'));
    return;
  }
  try {
    save = localStorage.getItem(SAVE_KEY);
  } catch {
    save = null;
  }
  if (!save) {
    save = newLocalizedGame(BigInt((Date.now() & 0xffffffff) >>> 0));
    persist();
  }
  const savedView = currentView();
  if (savedView && savedView.locale?.toLowerCase() !== uiLang) {
    const localizedSave = wasm.set_lang(save, uiLang);
    if (!JSON.parse(localizedSave).error) {
      save = localizedSave;
      persist();
    }
  }
  bootProgress(str('loadingGraphics'), 0.5);
  sceneMode = params.get('intro') === '0' || reducedMotion ? 'menu' : 'intro';
  menuSession = new wasm.MenuSession(uiLang, displayMode === 'braille');
  if (sceneMode === 'menu') openMenu('main');
  try {
    await ensureGraphicsRenderer();
  } catch (error) {
    bootFail(str('graphicsError', error.message || error));
    return;
  }
  bootProgress(str('loadingScene'), 0.85);
  const view = currentView();
  if (view) await queueGraphics(view);
  if (graphicsFailure) {
    bootFail(statusEl.textContent);
    return;
  }
  bootProgress(str('loadingScene'), 1);
  bootEl.classList.add('is-done');
  if (sceneMode === 'intro') startIntro();
  idleTick();
}

boot();
