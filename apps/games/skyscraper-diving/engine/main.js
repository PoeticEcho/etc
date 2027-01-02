/* ============================================================================
   스카이스크래퍼 다이빙 v5.2 — main.js
   Three.js 렌더러·카메라·입력·메인 루프·UI 바인딩·사운드 버튼·모듈 훅 연결·검증 핸들
   (v3.1: 저속모드 기본 ON UI · 입수각 검증 핸들 추가)
   (v4.0: 히든 우주 이스터에그 · 우주 모드 토글 · 우주 배경 카메라 · 새 핸들)
   (v4.1: 우주 해금 = 850m 끝에서 3초 홀드 — 3→2→1 카운트다운·원형 게이지·틱 사운드·진동, 손 떼거나 내리면 즉시 취소)
   (v4.2: 모바일 짧은 우주 힌트 칩 · 우주 연출 품질 계수(퍼프/스파크/후광/pixelRatio) · 원경 랜드마크 안개 완화)
   (v4.4: 제자리 점프(스프링보드 반동 타이밍) UI · 낮/노을/야경 시간대 스위치 · 실시간 입수각 미니 게이지 · 결과 1줄 코칭)
   (v4.5: BGM 4종 심리스 무한 루프 — 시간대/우주 모드 자동 크로스페이드 · SFX 자동 덕킹 · 🎵 음악 / 🔊 효과음 분리 토글)
   (v4.6: 제자리 점프 터치 버그 수정 — Pointer Events 단일 경로·화면 어디를 탭해도 판정·220ms 입력 가드·펌프당 최대 10회 왕복(11.5초)
          · 좌우 스와이프로 팔 벌리기/모으기(관성모멘트 I ×1.0→×2.6 · L = I·ω) + 팔 미니 바)
   (v4.7: 스와이프 최적화 — pointermove 는 목표(armTarget)만 기록(DOM 0) → physics 부드러운 추종(1-exp(-k·rawDt))
          · rAF 게이지 DOM 쓰기 임계값(0.005)+transform GPU 합성 · 리본 링버퍼 재사용(GC 0) · touch-action wrapper
          · 제자리 점프 2×PERFECT 보상 '0.1초 봐주는 룰' 세이프 윈도우 + ✨ 배지/결과 카드)
   (v4.8: 올림픽 피니시 리플레이 — 링버퍼 기록 → 결과 카드와 함께 수면 옆 중계 카메라 0.35× 자동 루프 · REPLAY 배지/일시정지/종료
          · 잠수 깊이(depthM) 물리 + 수중 기포·실시간 깊이 표시 + 결과 카드 '잠수 깊이' · 물 위 3D 러버덕 튜브(+DUCK! 보너스))
   (v5.1.1: 자동 루프 제거 — 0.35× 리플레이 1회 자동 재생 후 결과 화면으로 종료, 결과 카드 🎬 다시 보기 버튼으로 같은 클립 1회 재생)
   (v5.2: 리플레이 중 결과 카드 숨김(선수·러버덕 가림 해소) · 최종 점수 0~10.0 만점 상한 클램프 · 공기 저항 물리(자세·수평도·팔벌림·스핀 연동)
          · 공기 저항 구름 라인 DRAGFX(3D 와류 리본) + __sky.airDrag() 검증 핸들)
   (v4.9: 수직 스와이프 🌪️ 트위스트 · 도약 방향(Forward/Back/Reverse) · ⚖️ 올림픽 심판 모드 토글(기본 OFF·localStorage) + 지정 기술 칩
          · 결과 카드 수행 기술/DD/시그니처 배지/5인 심판 점수판 · __sky.tricks()/twist()/contract()/olympic()/dir() 핸들)
   ============================================================================ */
import { TAU, clamp, lerp, damp, smoothstep, P, SPACE, SPRING, ARM, GRACE, DEPTH, DUCK, REPLAY, TOD_STORE_KEY, BGM, TWIST, OLYMPIC_STORE_KEY } from './constants.js';
import { S, SHARED, W3D, Q, C, CAM, RT, UI, HOOKS } from './state.js';
import { buildTextures, markerTex } from './textures.js';
import {
  patchStd, buildMaterials, buildLandmarkMats, buildLights, buildSky, buildClouds, buildCity, buildWater,
  makeEnvCanvas, getEnvTex, setEnvZone, buildLandmarks, updateLandmarks, landmarkInfo, buildWorld,
  buildEffects, updateAtmosphere3, landmarkMesh, box, clearGroup,
  TOD_KEYS, TOD_INFO, setTimeOfDay
} from './world.js';
import { buildDiver, poseDiver, updateDiver3, setDiverMood, FACE, getSpineBend } from './diver.js';
import {
  initSplash3, clearSplash3, spawnSplash3, updateSplash3, buildParticles, updateParticles3, buildTrail,
  updateTrail3, buildAirCut, updateAirCut, resetAirCut, airState, AIR,
  buildAirDrag, updateAirDrag, resetAirDrag, DRAGFX
} from './vfx.js';
import { game, SPLASH, resetGame, startDive, springTap, springInfo, coachFor, update, updateSlowSplash, resetSplashSlow, updateLabels, pxToWX, diverVisY, startSurfacing, updateParticles, updateHUDText, evaluateEntry, bodyLowY, ENTRY_FLAT_DEG, BODY_EXT, setArmTarget, graceInfo, depthInfo, depthFromEntry, depthQuality, cancelResultTimer, addTwistKick, setTwistVel, twistInfo, trickInfo, contractInfo, setDiveDirPhysics, setOlympicPhysics, airDragInfo, MAX_SCORE } from './physics.js';
import { DIRS, POSTURES, ddFor, diveCode, trickShortName, trickFullName, judgeScores, olympicScore, makeContract, evaluateContract, fmtRev, trackerInfo } from './tricks.js';
import {
  initReflection, initReflectVecs, initPost, renderMain, gfxFrame, gfxApply, gfxLoad, gfxSave, gfxInitUI,
  gfxInfo, gfxResetAdapt, gfxOpenPanel, gfxClosePanel, gfxTogglePanel, gfxUserToggle, gfxQuick, gfxToggleAuto,
  gfxSetDirect, gfxSimFps, gfxAdaptStep, gfxAdaptFeed, gfxAll, gfxRecommended, gfxRecompute, GFX, GFX_KEYS, GFX_META,
  GFX_STEPS, GFX_ADAPT, GFX_UI, POST, gfxToast, gfxSpaceQ
} from './gfx.js';
import { AudioEngine } from './audio.js';
import {
  initSpace, buildSpaceWorld, setupRings, resetSpaceState, updateSpace, setSpaceMode,
  isSpaceUnlocked, markSpaceUnlocked, onSpaceEntry, onSpaceResult, spaceInfo, setSpaceSyncHook
} from './space.js';
import { loadRecords, RECORDS } from './records.js';
import { replayBegin, replayReset, replayTick, replayMarkEntry, replayStart, replayTogglePause, replayStop, replayFrame, replayStep, replayCamUpdate, replayInfo, REP } from './replay.js';
import { buildDuck, updateDuck, duckRelocate, duckAtEntry, duckReplayAttach, duckInfo, DUCK_ST } from './duck.js';
import { spawnBubbleTrail } from './vfx.js';

// ------------------------------------------------------------------ DOM 참조
const wrapper = document.getElementById('canvasWrapper');
const canvas = document.getElementById('gameCanvas');
Object.assign(UI, {
  sidebar: document.getElementById('sidebar'),
  hud: document.getElementById('hud'),
  actionArea: document.getElementById('action-btn-area'),
  scorePanel: document.getElementById('scorePanel'),
  btnJump: document.getElementById('btn-jump'),
  btnReplay: document.getElementById('btn-replay'),
  btnRewatch: document.getElementById('btn-rewatch'),   // v5.1.1 리플레이 다시 보기(수동 1회 재생)
  btnRestartOverlay: document.getElementById('btn-restart-overlay'),
  btnCam: document.getElementById('btn-cam-toggle'),
  btnSlow: document.getElementById('btn-slow-toggle'),
  btnSound: document.getElementById('btn-sound'),
  soundIc: document.getElementById('sound-ic'),
  soundText: document.getElementById('sound-text'),
  btnBgm: document.getElementById('btn-bgm'),
  bgmIc: document.getElementById('bgm-ic'),
  bgmText: document.getElementById('bgm-text'),
  fallback: document.getElementById('webglFallback'),
  fallbackWhy: document.getElementById('fallbackWhy'),
  cloudOverlay: document.getElementById('cloudOverlay'),

  lblHeight: document.getElementById('lbl-height'),
  lblJump: document.getElementById('lbl-jump'),
  inpHeight: document.getElementById('inp-height'),
  inpJump: document.getElementById('inp-jump'),

  lblRun: document.getElementById('lbl-run'),
  inpRun: document.getElementById('inp-run'),
  lblRotSkill: document.getElementById('lbl-rotSkill'),
  inpRotSkill: document.getElementById('inp-rotSkill'),
  inpSpinDir: document.getElementsByName('spinDir'),

  hudAlt: document.getElementById('hud-alt'),
  hudRot: document.getElementById('hud-rot'),
  hudTwistRow: document.getElementById('hud-twist-row'),
  hudTwist: document.getElementById('hud-twist'),
  hudSpd: document.getElementById('hud-spd'),
  depthGauge: document.getElementById('depth-gauge'),
  depthContainer: document.getElementById('depth-gauge-container'),

  scoreText: document.getElementById('scoreText'),
  scoreComment: document.getElementById('scoreComment'),
  scoreReact: document.getElementById('scoreReact'),
  resBadge: document.getElementById('resBadge'),
  resAngle: document.getElementById('res-angle'),
  resDepth: document.getElementById('res-depth'),
  slowBadge: document.getElementById('slowBadge'),
  // v4.0 우주 모드 UI
  btnSpace: document.getElementById('btn-space-toggle'),
  spaceState: document.getElementById('space-state'),
  spaceBanner: document.getElementById('spaceBanner'),
  spaceFlash: document.getElementById('spaceFlash'),
  boomFlash: document.getElementById('boomFlash'),
  boomBanner: document.getElementById('boomBanner'),
  ringToast: document.getElementById('ringToast'),
  hudSpace: document.getElementById('hud-space'),
  hudMach: document.getElementById('hud-mach'),
  hudHeatLbl: document.getElementById('hud-heat-lbl'),
  hudHeatGauge: document.getElementById('heat-gauge'),
  hudReentry: document.getElementById('hud-reentry'),
  hudRingsRow: document.getElementById('hud-rings-row'),
  hudRings: document.getElementById('hud-rings'),
  resRecords: document.getElementById('res-records'),
  resBonus: document.getElementById('res-bonus'),
  resRings: document.getElementById('res-rings'),
  resRingBonus: document.getElementById('res-ringbonus'),
  // v4.4 UI
  btnTod: document.getElementById('btn-tod'),
  todIc: document.getElementById('tod-ic'),
  todText: document.getElementById('tod-text'),
  resCoach: document.getElementById('resCoach'),
  resSpring: document.getElementById('resSpring'),
  // v4.7 0.1초 세이프 결과 배지
  resGrace: document.getElementById('resGrace'),
  // v4.8 잠수 깊이 · 러버덕 · 리플레이 UI
  hudDepth: document.getElementById('hud-depth'),
  hudDepthRow: document.getElementById('hud-depth-row'),
  resDepthNew: document.getElementById('resDepthNew'),
  resDuck: document.getElementById('resDuck'),
  duckToast: document.getElementById('duckToast'),
  replayBar: document.getElementById('replayBar'),
  replayPause: document.getElementById('btnReplayPause'),
  replayStop: document.getElementById('btnReplayStop'),
  replayPauseTxt: document.getElementById('replayPauseTxt'),
  replayLoop: document.getElementById('replayLoop'),
  // v4.9 도약 방향 · 올림픽 심판 모드 · 기술/DD/시그니처/심판 점수판 UI
  inpDiveDir: document.getElementsByName('diveDir'),
  btnOlympic: document.getElementById('olympicToggle'),
  contractChip: document.getElementById('contractChip'),
  contractTxt: document.getElementById('contractTxt'),
  contractDd: document.getElementById('contractDd'),
  resKicker: document.getElementById('resKicker'),
  resTrick: document.getElementById('resTrick'),
  resTrickCode: document.getElementById('resTrickCode'),
  resTrickName: document.getElementById('resTrickName'),
  resTrickDd: document.getElementById('resTrickDd'),
  resTricks: document.getElementById('resTricks'),
  resOlympic: document.getElementById('resOlympic'),
  roJudges: document.getElementById('roJudges'),
  roCalc: document.getElementById('roCalc'),
  roTotal: document.getElementById('roTotal'),
  roMission: document.getElementById('roMission')
});
S.gameRef = game;

// ------------------------------------------------------------------ 3D 실패 폴백
function fail3D(reason) {
  W3D.ok = false; W3D.reason = reason || '';
  if (UI.fallback) { UI.fallback.classList.remove('hidden'); if (UI.fallbackWhy) UI.fallbackWhy.textContent = reason || ''; }
}

// ------------------------------------------------------------------ 저속모드 버튼 UI (v3.1: 기본 ON)
function syncSlowUI() {
  if (!UI.btnSlow) return;
  const on = !!game.slowMotion;
  const txt = document.getElementById('slow-text');
  if (txt) txt.textContent = on ? '저속모드' : '정상 속도';
  UI.btnSlow.classList.toggle('on', on);
  UI.btnSlow.classList.toggle('slow-on', on);
  UI.btnSlow.setAttribute('aria-pressed', on ? 'true' : 'false');
  UI.btnSlow.title = on ? '저속모드 켜짐 (슬로우모션) — 누르면 정상 속도' : '정상 속도 — 누르면 저속모드';
}
HOOKS.syncSlowUI = syncSlowUI;

// ------------------------------------------------------------------ v4.4 시간대 스위치 (낮 ☀️ · 노을 🌅 · 야경 🌙)
function todUI() {
  const cur = S.todKey || 'day';
  const I = TOD_INFO[cur] || TOD_INFO.day;
  if (UI.btnTod) {
    UI.btnTod.dataset.tod = cur;
    UI.btnTod.setAttribute('aria-label', '시간대 변경 (현재 ' + I.label + ')');
    UI.btnTod.title = '시간대: ' + I.label + ' — 누르면 ' + TOD_INFO[TOD_KEYS[(TOD_KEYS.indexOf(cur) + 1) % TOD_KEYS.length]].label;
  }
  if (UI.todIc) UI.todIc.textContent = I.icon;
  if (UI.todText) UI.todText.textContent = I.label;
  return { key: cur, label: I.label, icon: I.icon };
}
function setTodKey(key) {
  const k = setTimeOfDay(key) || 'day';
  try { localStorage.setItem(TOD_STORE_KEY, k); } catch (e) {}
  todUI();
  // v4.5: 시간대(낮·노을·야경)에 맞는 BGM 트랙으로 자동 크로스페이드 (우주 모드 중이면 space 유지)
  try { AudioEngine.setBgmScene(game.spaceMode ? 'space' : k); } catch (e) {}
  return k;
}
function cycleTod() {
  const cur = S.todKey || 'day';
  const next = TOD_KEYS[(TOD_KEYS.indexOf(cur) + 1) % TOD_KEYS.length];
  try { AudioEngine.unlock(); } catch (e) {}
  return setTodKey(next);
}

// ------------------------------------------------------------------ v4.9 🧭 도약 방향 (Forward 100 · Back 200 · Reverse 300)
function getDiveDir() {
  const arr = UI.inpDiveDir || [];
  const c = Array.from(arr).find(r => r.checked);
  return c ? c.value : 'F';
}
function syncDirUI() {
  const k = game.diveDir || 'F';
  const arr = UI.inpDiveDir || [];
  for (const r of arr) r.checked = (r.value === k);
  syncContractUI();
  return k;
}
function setDiveDir(k) {
  const key = DIRS[k] ? k : 'F';
  setDiveDirPhysics(key);
  syncDirUI();
  return key;
}

// ------------------------------------------------------------------ v4.9 ⚖️ 올림픽 심판 모드 (기본 OFF · ✨ 그래픽 패널의 설정 토글 · localStorage)
function syncOlympicUI() {
  const on = !!game.olympic;
  const b = UI.btnOlympic || (UI.btnOlympic = document.getElementById('olympicToggle'));
  if (b) { b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); }
}
function syncContractUI() {
  const el = UI.contractChip || (UI.contractChip = document.getElementById('contractChip'));
  if (!el) return;
  const c = game.contract;
  const st = game.state;
  const show = !!(game.olympic && c && (st === 'ready' || st === 'spring' || st === 'diving'));
  el.classList.toggle('hidden', !show);
  el.setAttribute('aria-hidden', show ? 'false' : 'true');
  if (show) {
    if (UI.contractTxt) UI.contractTxt.textContent = c.name;
    if (UI.contractDd) UI.contractDd.textContent = 'DD ' + c.dd.toFixed(1);
    el.classList.toggle('warn', (game.diveDir || 'F') !== c.dirKey);
  } else el.classList.remove('warn');
}
function setOlympic(on) {
  const v = setOlympicPhysics(!!on);
  try { localStorage.setItem(OLYMPIC_STORE_KEY, v ? '1' : '0'); } catch (e) {}
  syncOlympicUI();
  // 대기 중이면 새 모드에 맞게 지정 기술(Contract)을 다시 뽑는다 (리셋 훅이 계약·칩·리플레이를 정리)
  if (game.state === 'ready') resetGame(false);
  syncContractUI();
  return v;
}
function olympicUI() {
  const el = UI.contractChip; const c = game.contract; const e = game.entry;
  const b = UI.btnOlympic;
  return {
    on: !!game.olympic, ls: (() => { try { return localStorage.getItem(OLYMPIC_STORE_KEY); } catch (err) { return null; } })(),
    toggle: b ? { on: b.classList.contains('on'), checked: b.getAttribute('aria-checked') } : null,
    contract: c ? Object.assign({}, c) : null, selectedDir: game.diveDir || 'F',
    chip: el ? { hidden: el.classList.contains('hidden'), warn: el.classList.contains('warn'), text: (el.innerText || '').replace(/\s+/g, ' ').trim(), box: (() => { const r = el.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; })() } : null,
    result: e && e.olympic ? e.olympic : null
  };
}

// ------------------------------------------------------------------ v4.4 제자리 점프 타이밍 UI
const SJ = { hud: null, needle: null, pump: null, round: null, result: null, ring: null, title: null, sub: null, shown: null, titleKey: '' };
function sjDom() {
  if (SJ.hud) return SJ;
  SJ.hud = document.getElementById('springHud'); SJ.needle = document.getElementById('sjNeedle');
  SJ.pump = document.getElementById('sjPump'); SJ.round = document.getElementById('sjRound'); SJ.result = document.getElementById('sjResult');
  SJ.ring = document.getElementById('sjRing'); SJ.title = document.getElementById('sjTitle'); SJ.sub = document.getElementById('sjSub');
  return SJ;
}
function springTitleForMode() {
  const D = sjDom(); if (!D.title) return;
  const key = game.spaceMode ? 'space' : 'earth';
  if (SJ.titleKey === key) return;
  SJ.titleKey = key;
  D.title.textContent = game.spaceMode ? '🚀 SHUTTLE BOOST KICK!' : 'SPRING JUMP!';
  D.sub.textContent = game.spaceMode ? '램프가 튀어 오르는 순간 화면을 탭! (최대 10회 왕복)' : '골드 존에서 화면을 탭! (최대 10회 왕복)';
}
function updateSpringUI() {
  const D = sjDom(); if (!D.hud) return;
  const sp = game.spring; const on = game.state === 'spring' && !!sp && sp.active;
  if (on !== SJ.shown) { D.hud.classList.toggle('hidden', !on); D.hud.setAttribute('aria-hidden', on ? 'false' : 'true'); SJ.shown = on; }
  if (!on) return;
  springTitleForMode();
  const n = clamp(sp.needle || 0, 0, 1);
  if (D.needle) D.needle.style.left = (n * 100).toFixed(1) + '%';
  if (D.needle) D.needle.classList.toggle('hot', Math.abs(n - SPRING.center) <= SPRING.perfect);
  const pumpTxt = '펌프 ' + (sp.stage + 1) + '/' + SPRING.stages;
  if (D.pump && D.pump.textContent !== pumpTxt) D.pump.textContent = pumpTxt;
  const roundTxt = '왕복 ' + (sp.roundTrip || 1) + '/' + SPRING.roundTrips;
  if (D.round && D.round.textContent !== roundTxt) D.round.textContent = roundTxt;
  const g = (sp.lastGrade && sp.lastGradeLife > 0) ? sp.lastGrade : null;
  let txt = '';
  if (g === 'perfect') txt = 'PERFECT! +35%';
  else if (g === 'good') txt = 'GOOD! +15%';
  else if (g === 'miss') txt = 'MISS +0%';
  if (D.result) {
    if (D.result.textContent !== txt) D.result.textContent = txt;
    if (D.result.dataset.g !== (g || '')) { D.result.dataset.g = g || ''; D.result.className = 'sj-result' + (g ? ' ' + g : ''); }
  }
}
function springHitFx(grade) {
  const D = sjDom();
  const sp = game.spring;
  if (grade === 'perfect' && D.ring) { D.ring.classList.remove('go'); void D.ring.offsetWidth; D.ring.classList.add('go'); }
  if (grade === 'perfect') sp.ringShown = (sp.ringShown || 0) + 1;
  try { if (navigator.vibrate) { const pat = grade === 'perfect' ? [12, 22, 36] : (grade === 'good' ? 12 : 0); if (pat) navigator.vibrate(pat); } } catch (e) {}
  if (W3D.ok) CAM.shake = Math.max(CAM.shake || 0, grade === 'perfect' ? 0.32 : (grade === 'good' ? 0.16 : 0));
}
HOOKS.onSpringHit = springHitFx;

// ------------------------------------------------------------------ v4.7 DOM 쓰기 카운터 (검증용 — rAF 게이지 갱신만 집계)
const DOMW = { ang: 0, arm: 0, grace: 0, total: 0 };
function resetDomWrites() { DOMW.ang = 0; DOMW.arm = 0; DOMW.grace = 0; DOMW.total = 0; }
function domStats() { return { ang: DOMW.ang, arm: DOMW.arm, grace: DOMW.grace, total: DOMW.ang + DOMW.arm + DOMW.grace }; }

// ------------------------------------------------------------------ v4.4 실시간 입수각 미니 게이지 (v4.7: 변화 임계값 + 캐시 — 같은 값이면 DOM 안 씀)
const AG = { el: null, deg: null, lbl: null, needle: null, arc: null, shown: null, G: null, lastNeedle: -1, lastArc: '', lastDegText: null, lastLbl: null, lastBand: '', lastDatasetDeg: null };
function arcPathSvg(cx, cy, r, a0, a1) {
  const pt = (a) => { const t = a * Math.PI / 180; return [cx + r * Math.cos(t), cy + r * Math.sin(t)]; };
  const s = pt(a0), e = pt(a1), large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  return 'M' + s[0].toFixed(2) + ' ' + s[1].toFixed(2) + ' A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + e[0].toFixed(2) + ' ' + e[1].toFixed(2);
}
function agDom() {
  if (AG.el) return AG;
  AG.el = document.getElementById('angleGauge');
  AG.deg = document.getElementById('agDeg'); AG.lbl = document.getElementById('agLbl');
  AG.needle = document.getElementById('agNeedle'); AG.arc = document.getElementById('agArc');
  const zg = document.getElementById('agZoneG'), zy = document.getElementById('agZoneY'), zr = document.getElementById('agZoneR');
  if (zg) zg.setAttribute('d', arcPathSvg(50, 50, 42, 90, 105));
  if (zy) zy.setAttribute('d', arcPathSvg(50, 50, 42, 105, 130));
  if (zr) zr.setAttribute('d', arcPathSvg(50, 50, 42, 130, 270));
  return AG;
}
function updateAngleGauge() {
  const D = agDom(); if (!D.el) return;
  const show = game.state === 'diving';
  if (show !== AG.shown) { D.el.classList.toggle('hidden', !show); D.el.setAttribute('aria-hidden', show ? 'false' : 'true'); AG.shown = show; DOMW.ang++; }
  if (!show) { updateGraceBadge(false); return; }
  const bend = HOOKS.getSpineBend ? HOOKS.getSpineBend() : 0;
  const E = evaluateEntry(game.diver.angle - bend);
  const deg = clamp(E.errDeg, 0, 180);
  const band = deg <= 15 ? 'ok' : (deg <= 39 ? 'warn' : 'bad');
  const col = band === 'ok' ? '#4ade80' : (band === 'warn' ? '#facc15' : '#f87171');
  const lbl = band === 'ok' ? '수직!' : (band === 'warn' ? '주의' : '배치기!');
  // 0.1° 이상 변할 때만 바늘·아크·숫자 갱신 (같은 값이면 DOM 쓰기 0)
  if (D.needle && Math.abs(deg - AG.lastNeedle) >= 0.1) {
    D.needle.setAttribute('transform', 'rotate(' + deg.toFixed(1) + ' 50 50)'); AG.lastNeedle = deg; DOMW.ang++;
  }
  const arcKey = (deg > 0.4 ? deg.toFixed(1) : '0') + '|' + band;
  if (D.arc && arcKey !== AG.lastArc) {
    D.arc.setAttribute('d', deg > 0.4 ? arcPathSvg(50, 50, 33, 90, 90 + deg) : '');
    D.arc.setAttribute('stroke', col); AG.lastArc = arcKey; DOMW.ang++;
  }
  const degText = Math.round(deg) + '°';
  if (D.deg && (degText !== AG.lastDegText || band !== AG.lastBand)) {
    D.deg.textContent = degText; D.deg.style.color = col; AG.lastDegText = degText; DOMW.ang++;
  }
  if (D.lbl && (lbl !== AG.lastLbl || band !== AG.lastBand)) {
    D.lbl.textContent = lbl; D.lbl.style.color = col; AG.lastLbl = lbl; DOMW.ang++;
  }
  if (band !== AG.lastBand) { D.el.dataset.band = band; D.el.dataset.label = lbl; DOMW.ang++; }
  if (degText !== AG.lastDatasetDeg) { D.el.dataset.deg = String(Math.round(deg)); AG.lastDatasetDeg = degText; DOMW.ang++; }
  AG.lastBand = band;
  if (AG.G) Object.assign(AG.G, { deg: +deg.toFixed(2), band, label: lbl, color: col, visible: true });
  updateArmGauge();
  updateGraceBadge(!!game.grace.active);
}

// ------------------------------------------------------------------ v4.7 0.1초 세이프 배지 (입수각 게이지 안 + 도약 토스트)
const GRB = { badge: null, shown: null, toast: null, toastShown: 0 };
function updateGraceBadge(on) {
  if (!GRB.badge) GRB.badge = document.getElementById('graceBadge');
  const el = GRB.badge; if (!el) return;
  const v = !!on;
  if (v !== GRB.shown) {
    el.classList.toggle('hidden', !v); el.setAttribute('aria-hidden', v ? 'false' : 'true'); GRB.shown = v; DOMW.grace++;
  }
}
function tweenGraceToast() {
  const el = document.getElementById('graceToast'); if (!el) return;
  GRB.toast = el; GRB.toastShown = (GRB.toastShown || 0) + 1;
  el.classList.add('show');
  tweenEl(el, 1900, (e, u) => {
    let op = 1, sc = 1, ty = 0;
    if (u < 0.10) { op = u / 0.10; sc = 0.72 + 0.28 * (u / 0.10); }
    else if (u > 0.78) { op = Math.max(0, 1 - (u - 0.78) / 0.22); ty = -10 * ((u - 0.78) / 0.22); }
    e.style.opacity = op.toFixed(3);
    e.style.transform = 'translateX(-50%) scale(' + sc.toFixed(3) + ') translateY(' + ty.toFixed(1) + 'px)';
  }, (e) => { e.style.opacity = '0'; e.style.transform = ''; e.classList.remove('show'); });
}
HOOKS.domGraceOn = () => { try { tweenGraceToast(); } catch (e) {} };

// ------------------------------------------------------------------ v4.6 팔 벌리기 미니 바 (v4.7: 임계값 0.005 + transform GPU 합성 — left/width 는 레이아웃 유발)
const ARMG = { bar: null, fill: null, knob: null, val: null, track: null, trackW: 0, lastSpread: -1, lastTxt: '', lastSpreadV: '', lastPct: '' };
function armGaugeDom() {
  if (!ARMG.bar) {
    ARMG.bar = document.getElementById('armBar'); ARMG.fill = document.getElementById('agArmFill');
    ARMG.knob = document.getElementById('agArmKnob'); ARMG.val = document.getElementById('agArmI');
    ARMG.track = document.getElementById('agArmTrack');
  }
  return ARMG;
}
function armTrackWidth() {
  const D = armGaugeDom(); if (!D.track) return 0;
  if (!D.trackW) D.trackW = D.track.clientWidth || 1;   // 게이지가 보일 때 한 번만 읽어 캐시 (pointermove 에서는 절대 안 읽음)
  return D.trackW;
}
function updateArmGauge() {
  const D = armGaugeDom(); if (!D.bar) return;
  const sp = clamp(game.diver.armSpread || 0, 0, 1);
  const mul = 1 + sp * (ARM.moiMax - 1);
  const pct = (sp * 100).toFixed(1) + '%';
  const txt = 'I ×' + mul.toFixed(1);
  const sprd = sp > 0.03;
  const changed = Math.abs(sp - ARMG.lastSpread) >= ARM.barEps || (sp === 0 && ARMG.lastSpread !== 0) || (sp === 1 && ARMG.lastSpread !== 1);
  if (changed) {
    const w = armTrackWidth();
    if (D.fill) { D.fill.style.transform = 'scaleX(' + sp.toFixed(4) + ')'; DOMW.arm++; }
    if (D.knob && w) { D.knob.style.transform = 'translateX(' + (sp * w).toFixed(1) + 'px)'; DOMW.arm++; }
    if (D.fill && ARMG.lastPct !== pct) { D.fill.dataset.pct = pct; ARMG.lastPct = pct; DOMW.arm++; }
    const spv = sp.toFixed(2);
    if (ARMG.lastSpreadV !== spv) { D.bar.dataset.spreadV = spv; ARMG.lastSpreadV = spv; DOMW.arm++; }
    ARMG.lastSpread = sp;
  }
  if (D.val && ARMG.lastTxt !== txt) { D.val.textContent = txt; ARMG.lastTxt = txt; DOMW.arm++; }
  const sprKey = sprd ? '1' : '0';
  if (D.bar.dataset.spread !== sprKey) { D.bar.dataset.spread = sprKey; D.bar.classList.toggle('spread', sprd); DOMW.arm++; }
}
function armInfo() {
  const dv = game.diver; const sp = clamp(dv.armSpread || 0, 0, 1);
  const mul = 1 + sp * (ARM.moiMax - 1);
  const baseMOI = P.moiLayout - (dv.poseFactor || 0) * (P.moiLayout - P.moiTuck);
  const D = armGaugeDom();
  const b = D.bar ? D.bar.getBoundingClientRect() : null;
  return {
    spread: +sp.toFixed(3), moiMul: +mul.toFixed(3), baseMOI: +baseMOI.toFixed(1), moi: +(baseMOI * mul).toFixed(1),
    angMom: +dv.angularMom.toFixed(3), angVel: +dv.angularVel.toFixed(4), pose: +(dv.poseFactor || 0).toFixed(3), taps: dv.taps || 0,
    val: D.val ? D.val.textContent : null, fill: D.fill ? (D.fill.dataset.pct || '0.0%') : null, spreadClass: !!(D.bar && D.bar.classList.contains('spread')),
    fillTransform: D.fill ? D.fill.style.transform : null, knobTransform: D.knob ? D.knob.style.transform : null,
    target: +(dv.armTarget || 0).toFixed(3), follow: !!dv.armFollow,
    box: b ? { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) } : null,
    gaugeHidden: !!(AG.el && AG.el.classList.contains('hidden'))
  };
}
function gaugeInfo() {
  const D = agDom();
  const bend = HOOKS.getSpineBend ? HOOKS.getSpineBend() : 0;
  const E = evaluateEntry(game.diver.angle - bend);
  const deg = clamp(E.errDeg, 0, 180);
  const band = deg <= 15 ? 'ok' : (deg <= 39 ? 'warn' : 'bad');
  return {
    visible: !!(D.el && !D.el.classList.contains('hidden')),
    computedVisible: game.state === 'diving',
    deg: +deg.toFixed(2), band, label: band === 'ok' ? '수직!' : (band === 'warn' ? '주의' : '배치기!'),
    domDeg: D.deg ? D.deg.textContent : null, domLbl: D.lbl ? D.lbl.textContent : null,
    needle: D.needle ? D.needle.getAttribute('transform') : null,
    state: game.state
  };
}

// ------------------------------------------------------------------ v4.4 보드 휨·반동 연출 (스프링보드 피벗)
function updateBoardSpring() {
  const bp = S.boardPivot; if (!bp) return;
  const sp = game.spring;
  let ang = 0;
  if (game.state === 'spring' && sp && sp.active) ang = -((sp.needle || 0) ** 1.3) * 0.17 + (sp.kick || 0) * 0.085;
  else if (game.state === 'diving' && sp && sp.launched && game.diveClock < 0.25) ang = (sp.kick || 0) * 0.085 * (1 - game.diveClock / 0.25);
  if (Math.abs(bp.rotation.z - ang) > 0.0002) bp.rotation.z = ang;
}


// ------------------------------------------------------------------ v4.0 우주 모드 UI · 해금 이스터에그
function syncSpaceUI() {
  const unlocked = isSpaceUnlocked();
  if (UI.btnSpace) {
    UI.btnSpace.classList.toggle('hidden', !unlocked);
    UI.btnSpace.classList.toggle('on', !!game.spaceMode);
    UI.btnSpace.setAttribute('aria-pressed', game.spaceMode ? 'true' : 'false');
    UI.btnSpace.title = game.spaceMode ? '우주 모드 ON (100km 카르만 라인) — 누르면 지구 모드' : '우주 모드 OFF — 누르면 우주(100km)로';
  }
  if (UI.spaceState) UI.spaceState.innerText = game.spaceMode ? 'ON' : 'OFF';
  if (UI.inpHeight) UI.inpHeight.disabled = !!game.spaceMode;
  if (UI.lblHeight) UI.lblHeight.innerText = game.spaceMode ? '🚀 우주 100km' : (UI.inpHeight ? UI.inpHeight.value + 'm' : '');
  if (unlocked && HOLD.active) cancelUnlockHold();
  updateTopHint();
  // v4.5: 우주 모드 진입/이탈 시 bgm-space.mp3 ↔ 현재 시간대 BGM 자동 크로스페이드
  try { AudioEngine.setBgmScene(game.spaceMode ? 'space' : (S.todKey || 'day')); } catch (e) {}
}
setSpaceSyncHook(syncSpaceUI);

// ------------------------------------------------------------------ v4.1 850m 3초 홀드 해금
// 슬라이더가 850m(최댓값)인 채로 3초 유지되면 해금. 유지 중에는 3→2→1 카운트다운 + 원형 게이지 + 틱 사운드/진동,
// 손을 떼거나 850m 아래로 내리면 즉시 취소·리셋. 3초 완료 시 플래시 + ORBIT UNLOCKED! + 팡파레 + 영구 해금.
const UNLOCK_HOLD_MS = 3000;
const UNLOCK_RING_C = 97.39;          // r=15.5 원 둘레 (SVG viewBox 40)
const HOLD = { active: false, t0: 0, raf: 0, timer: 0, src: null, lastN: 0, frac: 0, ticks: 0 };
let UNLOCK_UI = null;
function unlockEls() {
  if (UNLOCK_UI) return UNLOCK_UI;
  UNLOCK_UI = {
    ctrl: document.getElementById('heightCtrl'),
    box: document.getElementById('unlockHold'),
    num: document.getElementById('unlockNum'),
    fg: document.getElementById('unlockRingFg'),
    lbl: document.getElementById('unlockHoldLbl'),
    sub: document.getElementById('unlockHoldSub'),
    sr: document.getElementById('unlockHoldSr'),
    hint: document.getElementById('spaceHint')
  };
  return UNLOCK_UI;
}
function unlockHoldInfo() {
  return {
    active: HOLD.active, src: HOLD.src, ticks: HOLD.ticks,
    elapsed: HOLD.active ? Math.round(performance.now() - HOLD.t0) : 0,
    num: HOLD.lastN, frac: +HOLD.frac.toFixed(3), durationMs: UNLOCK_HOLD_MS
  };
}
function updateTopHint() {
  const E = unlockEls();
  const unlocked = isSpaceUnlocked();
  const atTop = !!UI.inpHeight && parseInt(UI.inpHeight.value, 10) >= 850 && !unlocked && !game.spaceMode && game.state === 'ready';
  if (E.ctrl) E.ctrl.classList.toggle('at-top', atTop && !HOLD.active);
  // v4.2 모바일 짧은 우주 힌트: 해금 전 · 지구 모드에서만 노출. 850m에 닿으면 문구를 "지금 3초만 꾹 버티세요!"로 바꿔준다.
  // 해금 완료(또는 우주 모드)면 hidden 으로 완전히 숨기고, 3초 홀드 중에는 .holding CSS 로 opacity 0 처리한다.
  if (E.hint) {
    E.hint.classList.toggle('hidden', unlocked || !!game.spaceMode);
    E.hint.classList.toggle('at-top', atTop && !HOLD.active);
    E.hint.classList.toggle('dim', game.state !== 'ready');
  }
}
function spaceHintInfo() {
  const el = unlockEls().hint;
  if (!el) return null;
  const cs = window.getComputedStyle(el), b = el.getBoundingClientRect();
  const vis = cs.display !== 'none' && parseFloat(cs.opacity) > 0.05;
  return {
    unlocked: isSpaceUnlocked(), spaceMode: !!game.spaceMode,
    hiddenClass: el.classList.contains('hidden'), atTop: el.classList.contains('at-top'), dim: el.classList.contains('dim'),
    holding: el.closest('.height-ctrl') ? el.closest('.height-ctrl').classList.contains('holding') : false,
    display: cs.display, opacity: +(parseFloat(cs.opacity) || 0).toFixed(2), visible: vis,
    text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
    box: { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }
  };
}
function setHoldNum(n) {
  const E = unlockEls();
  if (E.num) {
    E.num.textContent = String(n);
    E.num.classList.remove('pop'); void E.num.offsetWidth; E.num.classList.add('pop');
  }
  if (E.sr) E.sr.textContent = n + '초';
}
function showHoldUI(show) {
  const E = unlockEls();
  if (E.ctrl) E.ctrl.classList.toggle('holding', !!show);
  if (UI.inpHeight) UI.inpHeight.classList.toggle('holding', !!show);
  if (E.box) { E.box.classList.toggle('show', !!show); E.box.setAttribute('aria-hidden', show ? 'false' : 'true'); }
  if (E.fg) E.fg.style.strokeDashoffset = UNLOCK_RING_C.toFixed(2);
  try { updateTopHint(); } catch (e) {}   // v4.2: 홀드 중에는 at-top 글로우·힌트 강조를 끄고 CSS 로 힌트를 숨긴다
}
function beginUnlockHold(src) {
  if (HOLD.active || isSpaceUnlocked() || game.spaceMode || game.state !== 'ready') return false;
  if (!UI.inpHeight || parseInt(UI.inpHeight.value, 10) < 850) return false;
  HOLD.active = true; HOLD.t0 = performance.now(); HOLD.src = src || 'pointer'; HOLD.frac = 0; HOLD.lastN = 3; HOLD.ticks = 0;
  showHoldUI(true);
  if (unlockEls().ctrl) unlockEls().ctrl.classList.remove('at-top');
  setHoldNum(3);
  try { AudioEngine.unlock(); AudioEngine.unlockTick(3); } catch (e) {}
  try { if (navigator.vibrate) navigator.vibrate(16); } catch (e) {}
  cancelAnimationFrame(HOLD.raf);
  clearTimeout(HOLD.timer);
  HOLD.raf = requestAnimationFrame(unlockHoldLoop);
  // rAF가 느린 환경(소프트웨어 렌더링·백그라운드 탭)에서도 정확한 3초에 완료되도록 타이머 백업
  HOLD.timer = setTimeout(() => { finishHoldDue(); }, UNLOCK_HOLD_MS + 2);
  return true;
}
function finishHoldDue() {
  if (!HOLD.active) return false;
  if (performance.now() - HOLD.t0 < UNLOCK_HOLD_MS) return false;
  completeUnlockHold();
  return true;
}
function unlockHoldLoop() {
  if (!HOLD.active) return;
  const E = unlockEls();
  const elapsed = performance.now() - HOLD.t0;
  const frac = clamp(elapsed / UNLOCK_HOLD_MS, 0, 1);
  HOLD.frac = frac;
  const n = Math.max(1, Math.ceil(3 * (1 - frac) - 1e-6));
  if (n !== HOLD.lastN && frac < 1) {
    HOLD.lastN = n; HOLD.ticks++;
    setHoldNum(n);
    try { AudioEngine.unlockTick(n); } catch (e) {}
    try { if (navigator.vibrate) navigator.vibrate(16); } catch (e) {}
  }
  if (E.fg) E.fg.style.strokeDashoffset = (UNLOCK_RING_C * (1 - frac)).toFixed(2);
  if (frac >= 1) { completeUnlockHold(); return; }
  if (game.state !== 'ready' || parseInt(UI.inpHeight.value, 10) < 850) { cancelUnlockHold(); return; }
  HOLD.raf = requestAnimationFrame(unlockHoldLoop);
}
function cancelUnlockHold() {
  if (!HOLD.active) return;
  HOLD.active = false; HOLD.frac = 0; HOLD.lastN = 0;
  cancelAnimationFrame(HOLD.raf); HOLD.raf = 0; clearTimeout(HOLD.timer); HOLD.timer = 0;
  showHoldUI(false);
  updateTopHint();
}
function completeUnlockHold() {
  HOLD.active = false; HOLD.frac = 1;
  cancelAnimationFrame(HOLD.raf); HOLD.raf = 0; clearTimeout(HOLD.timer); HOLD.timer = 0;
  showHoldUI(false);
  unlockSpaceNow();
}
function unlockSpaceNow() {
  if (isSpaceUnlocked()) { syncSpaceUI(); return; }
  markSpaceUnlocked();
  try { AudioEngine.unlock(); AudioEngine.unlockFanfare(); } catch (e) {}
  try { if (navigator.vibrate) navigator.vibrate([30, 40, 90]); } catch (e) {}
  tweenSpaceFlash();
  showSpaceBanner('🚀 ORBIT UNLOCKED! 카르만 라인 돌파!', 2600);
  syncSpaceUI();
  setSpaceMode(true);
}
function bindUnlockHold() {
  const inp = UI.inpHeight; if (!inp) return;
  let downId = null, keyHeld = false, swallowClickUntil = 0;
  const isTop = () => parseInt(inp.value, 10) >= 850;
  const eligible = () => game.state === 'ready' && !isSpaceUnlocked() && !game.spaceMode;
  // v4.1: 해금이 끝난 순간에도 손가락이 슬라이더에 닿아 있으면, 손을 뗄 때 브라우저가 만든 합성 click 이
  //       바로 아래 새로 나타난 '🚀 우주 모드' 토글 버튼에 떨어져 방금 켜진 우주 모드를 OFF 로 되돌린다.
  //       해금 직후의 그 한 번의 click 을 캡처 단계에서 삼킨다.
  window.addEventListener('click', (e) => {
    if (performance.now() < swallowClickUntil) { e.preventDefault(); e.stopPropagation(); swallowClickUntil = 0; }
  }, true);
  inp.addEventListener('pointerdown', (e) => {
    if (downId !== null) return;
    downId = e.pointerId;
    if (!eligible()) return;
    if (isTop()) beginUnlockHold('pointer');
  });
  inp.addEventListener('input', () => {
    const v = parseInt(inp.value, 10);
    updateTopHint();
    if (v >= 850 && (downId !== null || keyHeld) && eligible()) {
      if (!HOLD.active) beginUnlockHold(downId !== null ? 'pointer' : 'key');
    } else if (v < 850) {
      cancelUnlockHold();
    }
  });
  const onRelease = (e) => {
    if (downId === null) return;
    if (e && e.pointerId != null && e.pointerId !== downId) return;
    downId = null;
    // 3초를 이미 채웠으면 프레임이 느려서 아직 완료 처리 전이어도 해금으로 인정 (정확히 3.0초 경계)
    if (finishHoldDue()) { swallowClickUntil = performance.now() + 400; return; }
    if (isSpaceUnlocked()) swallowClickUntil = performance.now() + 400;
    cancelUnlockHold();
  };
  window.addEventListener('pointerup', onRelease);
  window.addEventListener('pointercancel', onRelease);
  window.addEventListener('blur', () => { downId = null; keyHeld = false; cancelUnlockHold(); });
  // 키보드 접근성: 최댓값에서 →/↑/End/PageUp 를 누르고 있는 경우도 동일하게 취급
  inp.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'End' && e.key !== 'PageUp') return;
    if (!eligible()) return;
    keyHeld = true;
    if (isTop() && !HOLD.active) beginUnlockHold('key');
  });
  window.addEventListener('keyup', (e) => {
    if (!keyHeld) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'End' || e.key === 'PageUp' || e.key === 'Tab' || e.key === 'Escape') {
      keyHeld = false; cancelUnlockHold();
    }
  });
  inp.addEventListener('contextmenu', (e) => { if (HOLD.active) e.preventDefault(); });
  updateTopHint();
}

const SPACE_SEQ = { active: false, timers: [], hideT: 0 };
// ---- v4.0 DOM 연출 트윈 (CSS 키프레임 대신 rAF 기반 인라인 스타일 — 헤드리스에서도 확실히 보이게)
const TW = [];
function tweenEl(el, dur, fn, done) {
  if (!el) return;
  for (let i = TW.length - 1; i >= 0; i--) if (TW[i].el === el) TW.splice(i, 1);
  TW.push({ el, t0: performance.now(), dur, fn, done });
  fn(el, 0);
}
function updateTweens(now) {
  for (let i = TW.length - 1; i >= 0; i--) {
    const tw = TW[i]; const u = clamp((now - tw.t0) / tw.dur, 0, 1);
    tw.fn(tw.el, u);
    if (u >= 1) { TW.splice(i, 1); if (tw.done) tw.done(tw.el); }
  }
}
function tweenBoomFlash() {
  const el = UI.boomFlash; if (!el) return;
  el.classList.add('on');
  tweenEl(el, 640, (e, u) => {
    const op = u < 0.12 ? u / 0.12 : Math.max(0, 1 - (u - 0.12) / 0.88);
    e.style.opacity = op.toFixed(3);
    e.style.transform = 'scale(' + (0.62 + 1.13 * (1 - Math.pow(1 - u, 2))).toFixed(3) + ')';
  }, (e) => { e.style.opacity = '0'; e.style.transform = ''; e.classList.remove('on'); });
}
function tweenBoomBanner() {
  const el = UI.boomBanner; if (!el) return;
  el.classList.add('show');
  tweenEl(el, 1300, (e, u) => {
    let op = 1, sc = 1;
    if (u < 0.12) { op = u / 0.12; sc = 0.55 + 0.59 * (u / 0.12); }
    else if (u < 0.24) sc = 1.14 - 0.14 * ((u - 0.12) / 0.12);
    if (u > 0.72) op = Math.max(0, 1 - (u - 0.72) / 0.28);
    e.style.opacity = op.toFixed(3);
    e.style.transform = 'translateX(-50%) scale(' + sc.toFixed(3) + ')';
  }, (e) => { e.style.opacity = '0'; e.style.transform = ''; e.classList.remove('show'); });
}
function tweenRingToast(text) {
  const el = UI.ringToast; if (!el) return;
  el.textContent = text; el.classList.add('show');
  tweenEl(el, 1000, (e, u) => {
    let op = 1, sc = 1, ty = 0;
    if (u < 0.14) { op = u / 0.14; sc = 0.6 + 0.52 * (u / 0.14); }
    else if (u < 0.28) sc = 1.12 - 0.12 * ((u - 0.14) / 0.14);
    if (u > 0.7) { op = Math.max(0, 1 - (u - 0.7) / 0.3); ty = -14 * ((u - 0.7) / 0.3); }
    e.style.opacity = op.toFixed(3);
    e.style.transform = 'translateX(-50%) scale(' + sc.toFixed(3) + ') translateY(' + ty.toFixed(1) + 'px)';
  }, (e) => { e.style.opacity = '0'; e.style.transform = ''; e.classList.remove('show'); });
}
function tweenSpaceFlash() {
  const el = UI.spaceFlash; if (!el) return;
  el.classList.add('on');
  tweenEl(el, 900, (e, u) => {
    const op = u < 0.12 ? u / 0.12 : Math.max(0, 1 - (u - 0.12) / 0.88);
    e.style.opacity = op.toFixed(3);
  }, (e) => { e.style.opacity = '0'; e.classList.remove('on'); });
}
function showSpaceBanner(text, holdMs) {
  const bn = UI.spaceBanner; if (!bn) return;
  bn.textContent = text; bn.classList.add('show');
  bn.style.opacity = '1'; bn.style.transform = 'translate(-50%,-50%) scale(1)';
  clearTimeout(SPACE_SEQ.hideT);
  if (holdMs) SPACE_SEQ.hideT = setTimeout(() => { bn.classList.remove('show'); bn.style.opacity = '0'; bn.style.transform = 'translate(-50%,-50%) scale(.82)'; }, holdMs);
}
HOOKS.domBoom = () => { try { tweenBoomFlash(); tweenBoomBanner(); } catch (e) {} };
HOOKS.domRingToast = (text) => { try { tweenRingToast(text); } catch (e) {} };

// ------------------------------------------------------------------ v4.8 러버덕 +DUCK! 토스트 (rAF 트윈)
const DTOAST = { shown: 0 };
function tweenDuckToast() {
  const el = UI.duckToast || document.getElementById('duckToast'); if (!el) return;
  UI.duckToast = el; DTOAST.shown++;
  el.textContent = DUCK.toast;
  el.classList.add('show');
  tweenEl(el, 1500, (e, u) => {
    let op = 1, sc = 1, ty = 0;
    if (u < 0.10) { op = u / 0.10; sc = 0.66 + 0.34 * (u / 0.10); }
    else if (u < 0.22) sc = 1.0 + 0.12 * Math.sin(((u - 0.10) / 0.12) * Math.PI);
    if (u > 0.74) { op = Math.max(0, 1 - (u - 0.74) / 0.26); ty = -12 * ((u - 0.74) / 0.26); }
    e.style.opacity = op.toFixed(3);
    e.style.transform = 'translateX(-50%) scale(' + sc.toFixed(3) + ') translateY(' + ty.toFixed(1) + 'px)';
  }, (e) => { e.style.opacity = '0'; e.style.transform = ''; e.classList.remove('show'); });
}
HOOKS.domDuckToast = () => { try { tweenDuckToast(); } catch (e) {} };
HOOKS.audioDuck = () => { try { AudioEngine.unlock(); AudioEngine.duckQuack(); } catch (e) {} };

// ------------------------------------------------------------------ v4.8 리플레이 UI 동기화 (REPLAY · 0.35× 바 · 일시정지 · 종료)
function syncReplayUI() {
  const on = !!(game.replay && game.replay.active);
  const bar = UI.replayBar || (UI.replayBar = document.getElementById('replayBar'));
  if (bar) { bar.classList.toggle('hidden', !on); bar.setAttribute('aria-hidden', on ? 'false' : 'true'); }
  if (UI.replayPauseTxt) UI.replayPauseTxt.textContent = REP.paused ? '재생' : '일시정지';
  if (UI.replayPause) { UI.replayPause.classList.toggle('paused', !!REP.paused); UI.replayPause.setAttribute('aria-pressed', REP.paused ? 'true' : 'false'); UI.replayPause.setAttribute('aria-label', REP.paused ? '리플레이 재생' : '리플레이 일시정지'); }
  if (UI.replayLoop) UI.replayLoop.textContent = REP.loops > 0 ? ('↻ ' + REP.loops) : '';
  if (UI.btnRewatch) UI.btnRewatch.classList.toggle('hidden', on || game.state !== 'finished');   // v5.1.1: 재생 중엔 숨기고 결과 화면에서만 표시
  if (UI.hud) {
    if (on) UI.hud.classList.add('hidden');
    else if (game.state === 'finished') UI.hud.classList.remove('hidden');
  }
  // v5.2: 리플레이 재생 중에는 하단 결과 카드를 숨긴다 — 선수 입수·잠수·러버덕 튜브 장면을 100% 보이게
  //       (리플레이 자동 종료 또는 ✕ 종료 → REP.active=false 순간 결과 카드가 다시 나타난다. 다시 보기 재생 중에도 숨김)
  const sp = UI.scorePanel || (UI.scorePanel = document.getElementById('scorePanel'));
  if (sp) {
    if (on) sp.classList.add('hidden');
    else if (game.state === 'finished' && game.entry) sp.classList.remove('hidden');
  }
}
HOOKS.replayUI = () => { try { syncReplayUI(); } catch (e) {} };
HOOKS.replayDuck = () => { try { duckReplayAttach(); tweenDuckToast(); AudioEngine.duckQuack(); } catch (e) {} };
HOOKS.replaySteam = (wx, splashSize, isRip) => {
  // 우주 모드 수증기 폭발 입수 재연 — 재생 시점엔 열기(heat)가 식어 있으므로 잠시 열기를 되살려 발동
  try { const h = game.space.heat; game.space.heat = Math.max(h, 0.5); onSpaceEntry(wx, splashSize, isRip); game.space.heat = h; } catch (e) {}
};

// ------------------------------------------------------------------ v4.8 실시간 수중 기포 트레일 (다이버가 내려가는 동안 가볍게)
const UBUB = { acc: 0 };
function underwaterBubbleTick(rawDt) {
  if (!W3D.ok || game.state !== 'finished' || game.replay.active || game.surfacing) return;
  const uw = game.under; if (!uw || uw.depthM <= 0 || uw.t <= 0) return;
  const st = S.splState; if (!st || st.age < 0) return;
  UBUB.acc += rawDt || 0.0167;
  if (UBUB.acc < 0.06) return;
  UBUB.acc = 0;
  const wy = (game.diver.y - game.waterLevel) / P.meterScale;   // 수면 아래로 잠긴 깊이(m, 양수)
  if (wy < 0.25) return;
  spawnBubbleTrail(pxToWX(game.diver.x), -wy, 0.05, 1 + (Math.random() < 0.5 ? 1 : 0), 1.0);
}

function startUnlockSequence() {
  // v4.1: 기존 즉시 해금(검증용) — 연출 없이 바로 영구 해금 + 우주 모드 진입
  unlockSpaceNow();
}

// ------------------------------------------------------------------ 사운드 버튼 UI (v4.5: 🔊 효과음 · 🎵 음악 분리)
function syncSoundUI(muted) {
  if (!UI.btnSound) return;
  const m = !!muted;
  if (UI.soundIc) UI.soundIc.textContent = m ? '🔇' : '🔊';
  if (UI.soundText) UI.soundText.textContent = '효과음';
  UI.btnSound.classList.toggle('off', m);
  UI.btnSound.classList.toggle('on', !m);
  UI.btnSound.setAttribute('aria-pressed', m ? 'false' : 'true');
  UI.btnSound.setAttribute('aria-label', m ? '효과음 켜기' : '효과음 끄기');
  UI.btnSound.title = m ? '효과음 꺼짐 — 누르면 켜기' : '효과음 켜짐 — 누르면 끄기';
}
function syncBgmUI(on) {
  if (!UI.btnBgm) return;
  const o = on !== false;
  if (UI.bgmIc) UI.bgmIc.textContent = o ? '🎵' : '🔇';
  if (UI.bgmText) UI.bgmText.textContent = '음악';
  UI.btnBgm.classList.toggle('on', o);
  UI.btnBgm.classList.toggle('off', !o);
  UI.btnBgm.setAttribute('aria-pressed', o ? 'true' : 'false');
  UI.btnBgm.setAttribute('aria-label', o ? '배경음악 끄기' : '배경음악 켜기');
  UI.btnBgm.title = o ? '배경음악 켜짐 — 누르면 끄기' : '배경음악 꺼짐 — 누르면 켜기';
}
function initSoundButton() {
  AudioEngine.onMuteChange = syncSoundUI;
  AudioEngine.onBgmChange = syncBgmUI;
  AudioEngine.init();
  syncSoundUI(AudioEngine.muted);
  syncBgmUI(AudioEngine.isMusicOn());
  if (UI.btnSound) {
    UI.btnSound.addEventListener('pointerdown', (e) => e.stopPropagation());
    UI.btnSound.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      AudioEngine.unlock();
      AudioEngine.toggle();
      try { UI.btnSound.blur(); } catch (err) {}
    });
  }
  if (UI.btnBgm) {
    UI.btnBgm.addEventListener('pointerdown', (e) => e.stopPropagation());
    UI.btnBgm.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      AudioEngine.unlock();
      AudioEngine.toggleMusic();
      try { UI.btnBgm.blur(); } catch (err) {}
    });
  }
  // 첫 사용자 제스처에 AudioContext unlock (+ BGM 시작)
  const unlockOnce = () => {
    try { AudioEngine.unlock(); } catch (e) {}
  };
  window.addEventListener('pointerdown', unlockOnce, { passive: true });
  window.addEventListener('touchstart', unlockOnce, { passive: true });
  window.addEventListener('keydown', unlockOnce);
}

// ------------------------------------------------------------------ 3D 부트
function boot3D() {
  S.time = 0; S.animT = 0;
  if (!window.THREE) { fail3D('Three.js 라이브러리를 불러오지 못했어요 (네트워크 확인).'); return; }
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) { fail3D('이 브라우저에서는 WebGL을 사용할 수 없어요.'); return; }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    Q.rendererStr = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    Q.software = /swiftshader|llvmpipe|software|softpipe/i.test(Q.rendererStr);
    const lose = gl.getExtension('WEBGL_lose_context'); if (lose) { try { lose.loseContext(); } catch (e) {} }
  } catch (e) { fail3D('WebGL 확인 중 오류: ' + (e && e.message)); return; }
  Q.mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  Q.tier = (Q.software || Q.mobile) ? 'medium' : 'high';
  Q.shadowSize = Q.tier === 'high' ? 2048 : 1024;
  Q.dprCap = Q.software ? 1 : (Q.tier === 'high' ? 2 : 1.75);

  try {
    RT.renderer = new THREE.WebGLRenderer({ canvas, antialias: !Q.software, alpha: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  } catch (e) { fail3D('WebGL 렌더러를 만들지 못했어요: ' + (e && e.message)); return; }
  const renderer = RT.renderer;
  if (!renderer || !renderer.getContext()) { fail3D('WebGL 컨텍스트를 만들지 못했어요.'); return; }

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); W3D.lost = true; }, false);
  canvas.addEventListener('webglcontextrestored', () => { W3D.lost = false; W3D.restored = (W3D.restored || 0) + 1; POST.hasPrev = false; }, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // v5.0: 톤 매핑·sRGB 변환은 마지막 출력 패스에서 딱 1회만 (씬은 리니어 HalfFloat RT 로 렌더)
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = true;

  RT.SUN_DIR = new THREE.Vector3(-0.36, 0.82, 0.45).normalize();
  RT.V3.a = new THREE.Vector3(); RT.V3.b = new THREE.Vector3();
  // v5.0: SSS/림라이트(뷰 공간 태양 방향) 공유 유니폼 초기화
  SHARED.uSunView.value = new THREE.Vector3(0, 1, 0); SHARED.uUpView.value = new THREE.Vector3(0, 1, 0); SHARED.uSunColT.value = new THREE.Color(1, 1, 1);
  initReflectVecs();
  RT._dbSize = new THREE.Vector2();
  POST.gradeTop = new THREE.Color(0xfff0d0); POST.gradeBot = new THREE.Color(0x6fb0ff);

  RT.scene = new THREE.Scene();
  RT.scene.background = new THREE.Color(0x0a1a3a);
  S.fog = new THREE.FogExp2(0xbfe0ff, 0.0008);
  RT.scene.fog = S.fog;

  RT.camera = new THREE.PerspectiveCamera(54, 1, 0.15, 4200);
  RT.camera.position.set(-4, 12, 14);
  RT.scene.add(RT.camera);

  C.topLo = new THREE.Color(0x1756bd); C.topHi = new THREE.Color(0x04081c);
  C.midLo = new THREE.Color(0x3b84dd); C.midHi = new THREE.Color(0x0c2564);
  C.botLo = new THREE.Color(0xa9d1f1); C.botHi = new THREE.Color(0x5f9cec);
  C.gndLo = new THREE.Color(0x1f3f66); C.gndHi = new THREE.Color(0x152f58);
  C.fogLo = new THREE.Color(0xaed3f6); C.fogHi = new THREE.Color(0x84aee6);
  C.underLo = new THREE.Color(0x0d6aa6); C.underHi = new THREE.Color(0x052247);
  C.gradeTopA = new THREE.Color(0xfff0d0); C.gradeBotA = new THREE.Color(0x6fb0ff);
  C.gradeTopU = new THREE.Color(0x7fdcff); C.gradeBotU = new THREE.Color(0x02152c);

  RT.towerGroup = new THREE.Group();
  RT.scene.add(RT.towerGroup);

  buildTextures();
  buildMaterials();
  buildLandmarkMats();
  buildLights();
  buildSky();
  buildClouds();
  buildCity();
  buildWater();
  initReflection();
  buildDiver();
  buildParticles();
  buildTrail();
  buildEffects();
  buildAirCut();
  buildAirDrag();
  initSplash3();
  buildLandmarks();
  initPost();
  initSpace();
  try { buildDuck(); } catch (e) {}

  W3D.ok = true;
  gfxInitUI();
  gfxLoad();
  resize3D();
  buildWorld(parseInt(UI.inpHeight.value, 10), true);
  gfxApply();
  gfxResetAdapt();
  CAM.init = false;
  POST.hasPrev = false;
}

function resize3D() {
  if (!W3D.ok) return;
  try { ARMG.trackW = 0; } catch (e) {}   // v4.7: 팔 미니 바 트랙 폭 캐시 무효화
  const renderer = RT.renderer, camera = RT.camera;
  const w = wrapper.clientWidth || 1, h = wrapper.clientHeight || 1;
  const dpr = Math.min(window.devicePixelRatio || 1, Q.dprCap) * gfxSpaceQ().dpr;   // v4.2: 자동 품질 level 에 따른 pixelRatio 계수 반영
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  POST.needResize = true;
}
// v4.2 우주 인지형 자동 품질: 자동 품질 단계(0→3)가 바뀌면 렌더러 pixelRatio 도 함께 조절 (level 0·1=1.0 · level 2=0.88 · level 3=0.75)
function applyRenderScale() {
  if (!W3D.ok || !RT.renderer) return;
  const base = Math.min(window.devicePixelRatio || 1, Q.dprCap);
  const pr = Math.max(0.5, base * gfxSpaceQ().dpr);
  if (Math.abs(RT.renderer.getPixelRatio() - pr) > 0.002) { RT.renderer.setPixelRatio(pr); POST.needResize = true; }
}
HOOKS.applyRenderScale = applyRenderScale;
function resize() { resize3D(); }

// ------------------------------------------------------------------ 훅 연결
HOOKS.setDiverMood = setDiverMood;
HOOKS.onState = () => { try { updateTopHint(); } catch (e) {} try { syncContractUI(); } catch (e) {} };   // v4.2: ready/diving/finished 상태에 따라 모바일 힌트 강도(dim) 갱신 · v4.9 지정 기술 칩
HOOKS.clearSplash3 = clearSplash3;
HOOKS.getSpineBend = getSpineBend;   // v3.1: TUCK 허리 굽힘 보정 (골반→머리 벡터 기준 입수각 판정)
HOOKS.onReset = (full) => {
  resetAirCut();
  resetAirDrag();
  AudioEngine.stopWind();
  if (full) AudioEngine.underwater(false);
  syncSlowUI();
  resetSpaceState();
  syncSpaceUI();
  // v4.8: 리플레이 기록/재생 리셋 + 러버덕 튜브를 이번 판 착수점 근처로 재배치
  try { replayReset(); } catch (e) {}
  try { duckRelocate(); } catch (e) {}
  // v4.9 올림픽 심판 모드 지정 기술(Contract) 칩 갱신
  try { syncContractUI(); } catch (e) {}
};
HOOKS.onReset3D = (H) => {
  if (game.spaceMode) buildSpaceWorld(H); else buildWorld(H, false);
  CAM.shake = 0;
  CAM.init = false;
  if (S.waterUni) { S.waterUni.uSplashT.value = -100; }
  setupRings(H);
  updateDiver3(0.016);
};
HOOKS.onStartDive3D = () => { CAM.shake = 0; try { replayBegin(); } catch (e) {} };
HOOKS.onEntry3D = (splashSize, isRip) => {
  const W = S.waterUni;
  const wx = pxToWX(game.diver.x);
  W.uSplashPos.value.set(wx, 0, 0);
  W.uSplashT.value = S.animT || 0;
  W.uSplashPos.value.y = 0;
  CAM.shake = 0.22 + splashSize * 0.0022;
  SPLASH.x = wx; SPLASH.z = 0; SPLASH.entered = true;
  spawnSplash3(wx, 0, splashSize, isRip);
  onSpaceEntry(wx, splashSize, isRip);
  // v4.8: 리플레이 링버퍼에 '이번 프레임이 입수 샘플' 임을 표시 (physics.update 끝에서 replayTick 이 기록)
  try { replayMarkEntry(game.entry); } catch (e) {}
};
// v4.8: physics.update 끝 프레임 콜백 — 리플레이 샘플링(고정 타입드 배열) + 실시간 수중 기포
HOOKS.onTick = (rawDt) => {
  try { replayTick(rawDt); } catch (e) {}
  try { underwaterBubbleTick(rawDt); } catch (e) {}
};
HOOKS.duckAtEntry = (wx) => duckAtEntry(wx);
// v4.8: 결과 카드가 뜨는 순간 리플레이 자동 시작
HOOKS.onResultShown = () => { if (W3D.ok) { try { replayStart(); } catch (e) {} } };
HOOKS.onSpaceResult = onSpaceResult;
HOOKS.updateSpace = updateSpace;
HOOKS.onSurface = () => {
  CAM.init = false; CAM.shake = 0;
  if (W3D.ok) {
    const wx = pxToWX(game.diver.x);
    if (S.waterUni) { S.waterUni.uSplashPos.value.set(wx, 0, 0); S.waterUni.uSplashT.value = S.animT || 0; }
  }
};
HOOKS.audioDiveStart = () => { AudioEngine.unlock(); AudioEngine.startWind(); if (game.spaceMode) AudioEngine.spaceStart(); };
HOOKS.audioSpringHit = (grade) => { AudioEngine.springJump(grade, false); };
HOOKS.audioSpringLaunch = (grade) => { AudioEngine.springJump(grade, true); };
HOOKS.audioWhoosh = (k, kind) => { AudioEngine.whoosh(k, kind, game.slowMotion); };
HOOKS.audioSplash = (opts) => { AudioEngine.splash(opts); };
HOOKS.audioUnderwater = (on) => { AudioEngine.underwater(on); };
HOOKS.audioBubbles = (d) => { AudioEngine.bubbles(d); };
HOOKS.audioSurface = () => { AudioEngine.surface(); };
HOOKS.audioResult = (mood, isRip, belly) => { AudioEngine.result(mood, isRip, belly); };

// ------------------------------------------------------------------ 카메라 (v2.1/2.2 유지 + v3 구름 통과 터뷸런스)
const _camPos = { x: 0, y: 0, z: 14 }, _camLook = { x: 0, y: 0, z: 0 };
function updateCamera3(rawDt) {
  const camera = RT.camera;
  // v4.8 올림픽 피니시 리플레이 — 수면 옆 중계 카메라(측면 로우 앵글)로 전환
  if (game.replay && game.replay.active) {
    replayCamUpdate(REP.cam);
    const C = REP.cam;
    if (!CAM.init) { CAM.x = C.px; CAM.y = C.py; CAM.z = C.pz; CAM.lx = C.tx; CAM.ly = C.ty; CAM.lz = C.tz; CAM.fov = C.fov; CAM.init = true; }
    CAM.x = damp(CAM.x, C.px, 7.5, rawDt); CAM.y = damp(CAM.y, C.py, 8.5, rawDt); CAM.z = damp(CAM.z, C.pz, 7.5, rawDt);
    CAM.lx = damp(CAM.lx, C.tx, 9.5, rawDt); CAM.ly = damp(CAM.ly, C.ty, 9.5, rawDt); CAM.lz = damp(CAM.lz, C.tz, 9.5, rawDt);
    CAM.fov = damp(CAM.fov, C.fov, 6, rawDt);
    let rx = 0, ry = 0;
    if (CAM.shake > 0) {
      const shk = CAM.shake;
      rx = (Math.random() - 0.5) * shk * 1.6; ry = (Math.random() - 0.5) * shk * 1.6;
      CAM.shake = Math.max(0, CAM.shake - rawDt * (0.9 + CAM.shake * 1.5));
    }
    camera.position.set(CAM.x + rx, CAM.y + ry, CAM.z);
    camera.lookAt(CAM.lx, CAM.ly, CAM.lz);
    if (Math.abs(CAM.fov - RT.lastFov) > 0.02) { camera.fov = CAM.fov; camera.updateProjectionMatrix(); RT.lastFov = CAM.fov; }
    return;
  }
  const st = game.state;
  const dwx = pxToWX(game.diver.x);
  const dwy = diverVisY();
  const H = game.totalHeightMeters;
  const spd = Math.abs(game.diver.vy);
  const spK = clamp((spd - 12) / 85, 0, 1);
  let px, py, pz, tx, ty, tz, fovT = 54, rx = 7, ry = 7, rz = 7, rl = 10;
  const aspK = camera.aspect < 1.15 ? clamp((1.15 - camera.aspect) * 38, 0, 26) : 0;   // 세로 화면(모바일)은 좌우 시야 확보
  if (st === 'ready' || st === 'spring') {
    const rootY = H + 0.945;
    if (game.spaceMode) {
      // v4.0 우주 타이틀: 우주왕복선(열린 화물칸·플랫폼) + 도약 자세의 다이버 + 지구 곡면·달·토성
      px = dwx + 3.0; py = rootY + 3.2; pz = 17.2;
      tx = dwx - 6.2; ty = rootY + 0.75; tz = -2.2;
      fovT = 56 + aspK;
    } else {
      px = dwx - 4.0; py = rootY + 1.6; pz = 10.5;
      tx = dwx + 1.0; ty = rootY + 1.6 + 0.915; tz = 0;
      fovT = 54 + aspK;
    }
  } else if (st === 'diving') {
    px = dwx - 5.9 - spK * 1.5; py = dwy + 1.75 + spK * 0.6; pz = 10.4 + spK * 2.2;
    tx = dwx + 0.9; ty = dwy - 0.2 - spK * 0.45; tz = 0;
    fovT = 54 + aspK + spK * 28;
    rx = 30; ry = 60; rz = 30; rl = 50;
  } else {
    if (game.surfacing) {
      const fovD = 54 + aspK;
      const V = 1.78;                                    // 화면 수직이 보여줄 월드 높이(m)
      const dist = V / (2 * Math.tan(fovD * Math.PI / 360));
      const dxn = -0.40, dyn = 0.14, dzn = 0.906;
      const lookY = -0.30 + 0.555;
      px = dwx + dxn * dist; py = lookY + dyn * dist; pz = dzn * dist;
      tx = dwx + 0.02; ty = lookY; tz = 0;
      fovT = fovD; rx = 16; ry = 16; rz = 16; rl = 18;
    } else {
      px = dwx - 4.0; py = dwy + 1.05; pz = 7.6;
      tx = dwx + 0.2; ty = dwy + 0.1; tz = 0;
      fovT = 54 + aspK; rx = 7; ry = 8; rz = 7; rl = 12;
    }
  }
  if (!CAM.init) {
    CAM.x = px; CAM.y = py; CAM.z = pz; CAM.lx = tx; CAM.ly = ty; CAM.lz = tz; CAM.fov = fovT; CAM.init = true;
  }

  if (game.cameraMode === 'fixed' && CAM.freeze) {
    const F = CAM.freeze;
    _camPos.x = F.x; _camPos.y = F.y; _camPos.z = F.z;
    _camLook.x = F.lx; _camLook.y = F.ly; _camLook.z = F.lz;
  } else {
    CAM.x = damp(CAM.x, px, rx, rawDt);
    CAM.y = damp(CAM.y, py, ry, rawDt);
    CAM.z = damp(CAM.z, pz, rz, rawDt);
    CAM.lx = damp(CAM.lx, tx, rl, rawDt);
    CAM.ly = damp(CAM.ly, ty, rl, rawDt);
    CAM.lz = damp(CAM.lz, tz, rl, rawDt);
    _camPos.x = CAM.x; _camPos.y = CAM.y; _camPos.z = CAM.z;
    _camLook.x = CAM.lx; _camLook.y = CAM.ly; _camLook.z = CAM.lz;
  }

  // 입수 슬로우 스플래시 시네마틱 — 수면 바로 위 로우앵글·사선 근접
  const ck = SPLASH.camK;
  if (ck > 0.001) {
    const sx = SPLASH.x;
    _camPos.x = lerp(_camPos.x, sx - 3.3, ck); _camPos.y = lerp(_camPos.y, 0.56, ck); _camPos.z = lerp(_camPos.z, 5.0, ck);
    _camLook.x = lerp(_camLook.x, sx + 0.22, ck); _camLook.y = lerp(_camLook.y, 1.5, ck); _camLook.z = lerp(_camLook.z, 0.0, ck);
  }
  CAM.fov = damp(CAM.fov, lerp(fovT, 52, ck), 3.5, rawDt);

  let sxh = 0, syh = 0;
  if (CAM.shake > 0) {
    const s = CAM.shake;
    sxh = (Math.random() - 0.5) * s * 1.6; syh = (Math.random() - 0.5) * s * 1.6;
    CAM.shake = Math.max(0, CAM.shake - rawDt * (0.9 + CAM.shake * 1.5));
  } else if (st === 'diving' && spK > 0.45) {
    const s = (spK - 0.45) * 0.05;
    sxh = (Math.random() - 0.5) * s; syh = (Math.random() - 0.5) * s;
  }
  // v3.0 구름 통과 + 고속 낙하 터뷸런스
  if (st === 'diving') {
    const tk = (AIR.turb || 0);
    if (tk > 0.012) {
      const s = tk * 0.085;
      sxh += (Math.random() - 0.5) * s; syh += (Math.random() - 0.5) * s;
    }
  }
  camera.position.set(_camPos.x + sxh, _camPos.y + syh, _camPos.z);
  camera.lookAt(_camLook.x, _camLook.y, _camLook.z);
  if (Math.abs(CAM.fov - RT.lastFov) > 0.02) {
    camera.fov = CAM.fov; camera.updateProjectionMatrix(); RT.lastFov = CAM.fov;
  }
}

// ------------------------------------------------------------------ 렌더
let FROZEN = false;
function render3D(rawDt) {
  const dt = FROZEN ? 0 : rawDt;
  S.time += dt;
  const tsc = clamp(game.timeScale, 0.02, 1);
  // v4.8 올림픽 피니시 리플레이: 기록된 다이버 상태를 0.35× 로 재생 (물·스플래시 애니메이션도 같은 배속)
  const repOn = !!(game.replay && game.replay.active);
  if (repOn && dt > 0) replayFrame(dt);
  const animK = repOn ? REPLAY.rate : tsc;
  S.animT = (S.animT || 0) + dt * animK;   // 슬로우모션이 물·스플래시 애니메이션에도 적용
  gfxAdaptFeed(dt);
  gfxFrame(dt);
  updateDiver3(dt);
  updateCamera3(dt);
  updateAtmosphere3(dt);
  updateAirCut(dt);
  updateAirDrag(dt);
  updateSplash3(dt * animK);
  updateParticles3();
  updateTrail3();
  try { updateDuck(dt); } catch (e) {}
  updateLandmarks();
  try { updateBoardSpring(); } catch (e) {}
  renderMain();
}

// ------------------------------------------------------------------ 입력 (v4.6: Pointer Events 단일 경로)
// · 스프링 구간: window 캡처 pointerdown 한 곳에서 판정 — 캔버스·#springHud·사이드바·DIVE! 버튼 등 '화면 어디를 탭해도' springTap 발동
//   (헤더의 음악/효과음/시간대/그래픽 같은 실제 버튼과 링크는 제외). 진입 직후 SPRING.guard(0.22초) 동안은 무시(유령 클릭·더블탭 방지).
// · 낙하 구간: wrapper pointerdown → 누름(탭/꾹=TUCK) 또는 좌우 스와이프(≥14px)=팔 벌리기/모으기(armSpread)로 분기.
function isUI(target) { return !!(target && target.closest && target.closest('button, #sidebar, #gfxPanel, #scorePanel, a, input, label')); }
// 스프링 구간에서 '탭'으로 세지 않을 실제 조작 버튼(단, DIVE! 버튼은 오히려 타이밍 탭 대상!)
function isSpringSkip(target) {
  if (!target || !target.closest) return false;
  if (target.closest('#btn-jump')) return false;
  return !!target.closest('button, a, input, label, .gfx-panel, .showcase-nav-btn');
}
const PTR = { id: null, x0: 0, y0: 0, mode: 'idle', spread0: 0, t0: 0, armTarget: null, moves: 0, domWrites: 0, twistFed: 0, twistTy: 0, keepTuck: false };
// v4.9 🌪️ 수직 스와이프 = 트위스트(세로축 나사 회전): 누적 수직 이동 stepPx(48px)마다 반 바퀴(½ Twist) 킥 (DOM 0 · 숫자만 기록)
function twistFeed(ty) {
  PTR.twistTy = ty;
  const want = ty / TWIST.stepPx;
  const d = want - PTR.twistFed;
  if (Math.abs(d) >= 1) {
    const whole = d > 0 ? Math.floor(d) : Math.ceil(d);
    PTR.twistFed += whole;
    addTwistKick(whole);
    if (HOOKS.audioWhoosh) { try { HOOKS.audioWhoosh(0.34, 'tap'); } catch (err) {} }
    if (PTR.keepTuck) game.diver.holdT = Math.max(game.diver.holdT || 0, P.tapWindow + 1);
    return whole;
  }
  return 0;
}
function springInput() {
  const sp = game.spring;
  if (game.state !== 'spring' || !sp || !sp.active) return false;
  if ((sp.t || 0) < SPRING.guard) { sp.guardBlocked = (sp.guardBlocked || 0) + 1; return false; }   // v4.6: 진입 직후 입력 가드
  try { springTap(); } catch (err) {}
  return true;
}
function onWindowPointerDown(e) {
  if (game.state !== 'spring') return;
  if (e.isPrimary === false) return;
  if (isSpringSkip(e.target)) return;
  if (e.cancelable) { try { e.preventDefault(); } catch (err) {} }
  try { e.stopPropagation(); } catch (err) {}
  springInput();
}
function handleInputStart(e) {
  if (game.state === 'spring') return;    // window 캡처 pointerdown 에서 이미 처리
  if (isUI(e.target)) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (e.isPrimary === false) return;
  PTR.id = e.pointerId; PTR.x0 = e.clientX; PTR.y0 = e.clientY; PTR.t0 = performance.now() || 0;
  PTR.mode = 'press'; PTR.spread0 = clamp(game.diver.armFollow ? (game.diver.armTarget || 0) : (game.diver.armSpread || 0), 0, 1); PTR.armTarget = null;
  game.input.isTouching = true;
  game.input.isDragging = true;
  game.input.lastX = e.clientX;
  game.input.lastY = e.clientY;
}
function handleInputEnd(e) {
  if (e && e.pointerId !== undefined && PTR.id !== null && e.pointerId !== PTR.id) return;
  // v4.9 트위스트: 손을 뗄 때 남은 수직 이동이 residualPx 이상이면 비례 킥
  if (PTR.mode === 'twist') {
    const resid = PTR.twistTy / TWIST.stepPx - PTR.twistFed;
    if (Math.abs(resid) >= TWIST.residualPx / TWIST.stepPx) addTwistKick(resid);
  }
  game.input.isTouching = false;
  game.input.isDragging = false;
  PTR.id = null; PTR.mode = 'idle'; PTR.keepTuck = false;
}
// v4.7 스와이프 최적화: 포인터 이동 핸들러는 '목표 숫자'만 기록한다 (DOM 쓰기 0 · getBoundingClientRect 0 · 레이아웃 읽기 0).
//  · 목표는 시작점 기준 절대값(PTR.spread0 + tx/swipePx) — 증분 누적이 아니라서 흔들림/지터가 없다.
//  · 실제 팔 벌림(armSpread)·게이지 DOM 갱신은 physics / rAF 루프 안에서 부드럽게 따라온다.
function handleInputMove(e) {
  if (!game.input.isDragging) return;
  if (PTR.id !== null && e.pointerId !== undefined && e.pointerId !== PTR.id) return;
  PTR.moves++;
  const cx = e.clientX, cy = e.clientY;
  const dx = cx - game.input.lastX, dy = cy - game.input.lastY;

  if (game.state === 'diving') {
    const tx = cx - PTR.x0, ty = cy - PTR.y0;
    if (PTR.mode === 'press') {
      // 좌우 스와이프 확정(수평 이동 ≥ 14px, 수직보다 수평 우세): 누름(TUCK)·탭킥 취소 후 armTarget 조절 모드로
      if (Math.abs(tx) >= ARM.swipeThresh && Math.abs(tx) > Math.abs(ty)) {
        PTR.mode = 'swipe';
        game.input.isTouching = false;
        game.diver.wasTouch = false; game.diver.holdT = 0;
        const t = setArmTarget(clamp(PTR.spread0 + tx / ARM.swipePx, 0, 1));
        PTR.armTarget = t;
        if (HOOKS.audioWhoosh) { try { HOOKS.audioWhoosh(0.46, 'hold'); } catch (err) {} }
      } else if (Math.abs(ty) >= TWIST.swipeThresh && Math.abs(ty) > Math.abs(tx) * TWIST.verticalRatio) {
        // v4.9 수직 우세 스와이프 = 🌪️ 트위스트(세로축 나사 회전) — 좌우 스와이프(각도 분리)와 절대 충돌하지 않는다
        //  · 이미 TUCK 으로 꿹 누르고 있던 경우(holdT > tapWindow)에는 Tuck 자세를 유지한 채 나사 회전
        //  · 짧게 탭하자마자 수직으로 쓸면 TUCK 없이 스트레이트 트위스트
        PTR.mode = 'twist';
        PTR.keepTuck = ((game.diver.holdT || 0) > P.tapWindow);
        PTR.twistFed = 0; PTR.twistTy = ty;
        if (!PTR.keepTuck) { game.input.isTouching = false; game.diver.wasTouch = false; game.diver.holdT = 0; }
        twistFeed(ty);
      }
    } else if (PTR.mode === 'swipe') {
      // 오른쪽으로 쓸면 팔 벌리기(느려짐), 왼쪽으로 쓰면 모으기(빨라짐) — 목표만 기록 (setArmTarget 내부 targetEps 미만 변화는 무시)
      const t = clamp(PTR.spread0 + tx / ARM.swipePx, 0, 1);
      const prev = PTR.armTarget == null ? -1 : PTR.armTarget;
      if (Math.abs(t - prev) >= ARM.targetEps) PTR.armTarget = setArmTarget(t);
    } else if (PTR.mode === 'twist') {
      twistFeed(ty);
    }
  } else if (game.cameraMode === 'fixed' && CAM.freeze) {
    const s = 0.035;
    CAM.freeze.x -= dx * s; CAM.freeze.y += dy * s; CAM.freeze.lx -= dx * s; CAM.freeze.ly -= dy * s;
  }
  game.input.lastX = cx;
  game.input.lastY = cy;
}

function bindInputs() {
  window.addEventListener('pointerdown', onWindowPointerDown, true);   // v4.6 스프링 구간 단일 캡처 핸들러(화면 어디를 탭해도)
  wrapper.addEventListener('pointerdown', handleInputStart);
  window.addEventListener('pointerup', handleInputEnd);
  window.addEventListener('pointercancel', handleInputEnd);
  window.addEventListener('blur', () => handleInputEnd());
  window.addEventListener('pointermove', handleInputMove, { passive: true });

  UI.inpHeight.addEventListener('input', () => { if (game.state === 'ready') resetGame(false); });
  // v4.1 우주 이스터에그: 850m 끝에서 3초 홀드 (기존 빠른 2회 상승·더블탭 해금은 제거)
  bindUnlockHold();
  if (UI.btnSpace) {
    UI.btnSpace.addEventListener('pointerdown', (e) => e.stopPropagation());
    UI.btnSpace.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      try { AudioEngine.unlock(); } catch (err) {}
      setSpaceMode(!game.spaceMode);
      try { UI.btnSpace.blur(); } catch (err) {}
    });
  }
  UI.inpJump.addEventListener('input', updateLabels);
  UI.inpRun.addEventListener('input', updateLabels);
  UI.inpRotSkill.addEventListener('input', updateLabels);

  // v4.9 🧭 도약 방향 라디오 (앞 100 · 뒤 200 · 리버스 300)
  if (UI.inpDiveDir && UI.inpDiveDir.length) {
    for (const r of Array.from(UI.inpDiveDir)) {
      r.addEventListener('change', () => { if (r.checked) { try { AudioEngine.unlock(); } catch (err) {} setDiveDir(r.value); } });
    }
  }
  // v4.9 ⚖️ 올림픽 심판 모드 토글 (✨ 그래픽 패널 — 기본 OFF)
  if (UI.btnOlympic) {
    UI.btnOlympic.addEventListener('pointerdown', (e) => e.stopPropagation());
    UI.btnOlympic.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      try { AudioEngine.unlock(); } catch (err) {}
      setOlympic(!game.olympic);
      try { UI.btnOlympic.blur(); } catch (err) {}
    });
  }

  UI.btnJump.addEventListener('click', startDive);
  UI.btnJump.addEventListener('touchstart', (e) => { e.preventDefault(); startDive(); });
  // v4.4 시간대 원탭 순환 (낮 → 노을 → 야경)
  if (UI.btnTod) {
    UI.btnTod.addEventListener('pointerdown', (e) => e.stopPropagation());
    UI.btnTod.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); cycleTod(); try { UI.btnTod.blur(); } catch (err) {} });
  }
  // v4.6 제자리 점프: 스페이스도 탭 인정 (화면 탭/클릭은 window 캡처 pointerdown 이 받는다)
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.key === ' ') {
      if (game.state === 'spring') { e.preventDefault(); springInput(); }
    }
  }, true);
  UI.btnReplay.addEventListener('click', () => resetGame(true));
  // v5.1.1 리플레이 다시 보기 — 같은 클립을 딱 1회 다시 재생 후 종료
  if (UI.btnRewatch) UI.btnRewatch.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); try { replayStart(); } catch (err) {} try { UI.btnRewatch.blur(); } catch (err) {} });
  UI.btnRestartOverlay.addEventListener('click', () => resetGame(true));
  // v4.8 리플레이 일시정지/재생 · 리플레이 종료
  if (UI.replayPause) UI.replayPause.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); try { replayTogglePause(); } catch (err) {} try { UI.replayPause.blur(); } catch (err) {} });
  if (UI.replayStop) UI.replayStop.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); try { replayStop(); } catch (err) {} try { UI.replayStop.blur(); } catch (err) {} });

  UI.btnSlow.addEventListener('click', () => {
    game.slowMotion = !game.slowMotion;
    syncSlowUI();
  });

  UI.btnCam.addEventListener('click', () => {
    game.cameraMode = game.cameraMode === 'auto' ? 'fixed' : 'auto';
    document.getElementById('cam-text').innerText = game.cameraMode === 'auto' ? "자동" : "고정";
    if (game.cameraMode === 'fixed' && W3D.ok) {
      CAM.freeze = { x: RT.camera.position.x, y: RT.camera.position.y, z: RT.camera.position.z, lx: CAM.lx, ly: CAM.ly, lz: CAM.lz };
    } else CAM.freeze = null;
  });

  window.addEventListener('resize', resize);
  if (typeof ResizeObserver !== 'undefined') {
    try { new ResizeObserver(() => { resize(); }).observe(wrapper); } catch (e) {}
  }
}

// ------------------------------------------------------------------ 메인 루프
let lastNow = 0, PAUSE_RENDER = false, HOLD_RENDER = false;
function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.1, Math.max(0.001, (now - lastNow) / 1000 || 0.016));
  lastNow = now;
  try { updateTweens(now); } catch (e) {}
  try { updateSpringUI(); } catch (e) {}
  try { updateAngleGauge(); } catch (e) {}
  if (HOLD_RENDER) { if (W3D.ok) render3D(0); return; }   // v3.0 검증용: 시뮬레이션 정지 상태를 rAF로 계속 표시
  if (!PAUSE_RENDER) updateSlowSplash(rawDt);   // 자동 입수 슬로우모션
  if (!PAUSE_RENDER) update(rawDt);             // 물리 (프레임당 timeScale)
  // 사운드: 낙하 바람 실시간 (속도 연동 · v3.1 저속모드에선 묵직하게 감속)
  try {
    const spd = Math.abs(game.diver.vy);
    // v4.0: 우주 진공에서는 바람을 거의 지우고 대기권에 들어오며 점차 되살린다
    const spS = S.space;
    const windK = (game.spaceMode && spS?.ready) ? clamp(1 - (spS.wSpace * 0.97 + spS.wReentry * 0.5 + spS.wStrato * 0.12), 0, 1) : 1;
    AudioEngine.updateWind(clamp((spd - 6) / 100, 0, 1) * windK, rawDt, game.state === 'diving', game.slowMotion ? 1 : 0);
  } catch (e) {}
  // v4.5 BGM 자동 덕킹: 대기 0.38 · 낙하/제자리 점프/재진입 0.22 · 입수 직후 1.2초 0.14 · 결과 화면 0.35
  try {
    const st = game.state;
    let lv = BGM.levels.title, md = 'title';
    if (st === 'diving' || st === 'spring') { lv = BGM.levels.dive; md = 'dive'; }
    else if (st === 'finished') {
      if (game.replay && game.replay.active) { lv = BGM.levels.replay; md = 'replay'; }   // v4.8 리플레이 중 BGM 추가 덕킹(0.18)
      else if ((game.finishT || 0) < BGM.entryDuckSec) { lv = BGM.levels.entry; md = 'entry'; }
      else { lv = BGM.levels.result; md = 'result'; }
    }
    AudioEngine.setBgmDuck(lv, md);
  } catch (e) {}
  if (W3D.ok && !PAUSE_RENDER) render3D(rawDt);
}

// ------------------------------------------------------------------ 초기화
function init() {
  updateLabels();
  // v4.4 저장된 시간대 복원 (낮·노을·야경)
  try { const t = localStorage.getItem(TOD_STORE_KEY); if (t && TOD_INFO[t]) { S.todKey = t; S.todEnvBase = TOD_INFO[t].env; } } catch (e) {}
  // v4.9 ⚖️ 올림픽 심판 모드 저장값 복원 (기본 OFF) · 도약 방향 기본 Forward
  try { game.olympic = localStorage.getItem(OLYMPIC_STORE_KEY) === '1'; } catch (e) { game.olympic = false; }
  syncOlympicUI();
  setDiveDir(getDiveDir());
  boot3D();
  try { if (W3D.ok) setTimeOfDay(S.todKey || 'day'); } catch (e) {}
  todUI();
  initSoundButton();
  bindInputs();
  loadRecords();
  try {
    const qp = new URLSearchParams(location.search || '');
    if (qp.get('space') === '1') { markSpaceUnlocked(); game.spaceMode = true; }
  } catch (e) {}
  resetGame(false);
  // v4.5 BGM: 현재 시간대(기본 day) 곡 먼저 로드 → 나머지 3곡은 idle 프리페치 (첫 사용자 제스처에 재생 시작)
  try { AudioEngine.bgmPrefetch(game.spaceMode ? 'space' : (S.todKey || 'day')); } catch (e) {}
  syncSlowUI();
  syncSpaceUI();
  syncContractUI();
  lastNow = performance.now();
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ 검증용 핸들
window.__sky = {
  version: 'v5.2',
  get game() { return game; }, P,
  GFX,
  // v4.9 🧭 도약 방향 · 🌪️ 트위스트 · 기술 인식 · ⚖️ 올림픽 심판 검증 핸들
  dir: (k) => (k === undefined ? (game.diveDir || 'F') : setDiveDir(k)),
  dirInfo: () => ({ dir: game.diveDir || 'F', dirKey: game.diver.dirKey || 'F', facing: +(game.diver.diveYaw || 0).toFixed(3), dirs: Object.keys(DIRS), selected: getDiveDir() }),
  olympic: (on) => (on === undefined ? olympicUI() : setOlympic(!!on)),
  olympicUI: () => olympicUI(),
  contract: () => contractInfo(),
  tricks: () => trickInfo(),
  tracker: () => trackerInfo(),
  twist: () => twistInfo(),
  twistKick: (units) => addTwistKick(units == null ? 1 : units),
  twistVel: (v) => setTwistVel(v),
  model: {
    dirs: DIRS, postures: POSTURES,
    ddFor: (h, p, d, t) => ddFor(h, p, d, t), diveCode: (h, p, d, t) => diveCode(h, p, d, t),
    shortName: (h, p, t) => trickShortName(h, p, t), fullName: (d, h, p, t) => trickFullName(d, h, p, t),
    fmtRev: (h) => fmtRev(h), judgeScores: (s) => judgeScores(s), olympicScore: (s, dd) => olympicScore(s, dd),
    makeContract: (o) => makeContract(o), evaluateContract: (c, p) => evaluateContract(c, p)
  },
  // v4.4 제자리 점프 · 시간대 · 입수각 미니 게이지 · 코칭 검증 핸들
  spring: () => Object.assign(springInfo(), { ringShown: game.spring.ringShown || 0 }),
  springTap: (g) => springTap(g),
  springInput: () => springInput(),
  // v4.7 스와이프 최적화 · 0.1초 세이프 검증 핸들
  armTarget: (v) => setArmTarget(v),
  armClear: () => { game.diver.armTarget = 0; game.diver.armFollow = false; return true; },
  grace: () => graceInfo(),
  graceUI: () => {
    const b = document.getElementById('graceBadge'), t = document.getElementById('graceToast'), r = UI.resGrace;
    return {
      badgeHidden: b ? b.classList.contains('hidden') : null, badgeText: b ? b.textContent : null,
      toastClass: t ? t.className : null, toastOpacity: t ? +(parseFloat(t.style.opacity) || 0).toFixed(3) : null, toastText: t ? t.textContent : null, toastShown: GRB.toastShown || 0,
      resGraceHidden: r ? r.classList.contains('hidden') : null, resGraceText: r ? r.textContent : null,
      resCoach: UI.resCoach ? UI.resCoach.textContent : null, resSpring: UI.resSpring ? UI.resSpring.textContent : null,
      resAngle: UI.resAngle ? UI.resAngle.textContent : null
    };
  },
  domStats: () => domStats(),
  domReset: () => { resetDomWrites(); return domStats(); },
  ptr: () => ({ mode: PTR.mode, moves: PTR.moves, armTarget: PTR.armTarget, dragging: !!game.input.isDragging }),
  // v4.6 팔 벌리기(관성모멘트 L = I·ω) 검증 핸들
  arm: () => armInfo(),
  springUI: () => {
    const D = sjDom(); const sp = game.spring;
    const box = D.hud ? D.hud.getBoundingClientRect() : null;
    return {
      hidden: D.hud ? D.hud.classList.contains('hidden') : null,
      title: D.title ? D.title.textContent : null, sub: D.sub ? D.sub.textContent : null,
      pump: D.pump ? D.pump.textContent : null, round: D.round ? D.round.textContent : null,
      result: D.result ? D.result.textContent : null, resultClass: D.result ? D.result.className : null,
      needleLeft: D.needle ? D.needle.style.left : null,
      ringGo: D.ring ? D.ring.classList.contains('go') : null,
      box: box ? { l: Math.round(box.left), t: Math.round(box.top), r: Math.round(box.right), b: Math.round(box.bottom), w: Math.round(box.width), h: Math.round(box.height) } : null,
      spaceMode: !!game.spaceMode, state: game.state
    };
  },
  tod: () => ({ key: S.todKey || 'day', label: (TOD_INFO[S.todKey || 'day'] || TOD_INFO.day).label, icon: (TOD_INFO[S.todKey || 'day'] || TOD_INFO.day).icon }),
  setTod: (k) => setTodKey(k),
  cycleTod: () => cycleTod(),
  todInfo: () => {
    if (!W3D.ok) return { ok: false };
    const M = S.mat, W = S.waterUni, U = RT.skyUni;
    return {
      ok: true, key: S.todKey || 'day', ls: (() => { try { return localStorage.getItem(TOD_STORE_KEY); } catch (e) { return null; } })(),
      btn: UI.btnTod ? { text: (UI.btnTod.innerText || '').replace(/\s+/g, ' ').trim(), tod: UI.btnTod.dataset.tod || null } : null,
      skyTop: '#' + U.uTop.value.getHexString(), skyMid: '#' + U.uMid.value.getHexString(), skyBot: '#' + U.uBot.value.getHexString(),
      sunCol: '#' + U.uSunCol.value.getHexString(), sunDir: [ +U.uSunDir.value.x.toFixed(2), +U.uSunDir.value.y.toFixed(2), +U.uSunDir.value.z.toFixed(2) ],
      starK: +U.uStarK.value.toFixed(3), hemiI: +(RT.hemiLight ? RT.hemiLight.intensity : 0).toFixed(3),
      dirI: +(RT.dirLight ? RT.dirLight.intensity : 0).toFixed(3), rimI: +(RT.rimLight ? RT.rimLight.intensity : 0).toFixed(3),
      exposure: +(RT.renderer ? RT.renderer.toneMappingExposure : 0).toFixed(3),
      envZone: S.envZone,
      emissive: {
        glass: M.glass ? +M.glass.emissiveIntensity.toFixed(2) : null, city: M.city ? +M.city.emissiveIntensity.toFixed(2) : null,
        cityGlass: M.cityGlass ? +M.cityGlass.emissiveIntensity.toFixed(2) : null, lotte: M.lotteGlass ? +M.lotteGlass.emissiveIntensity.toFixed(2) : null,
        burj: M.burjGlass ? +M.burjGlass.emissiveIntensity.toFixed(2) : null, eiffel: M.eiffel ? +M.eiffel.emissiveIntensity.toFixed(2) : null,
        eiffelEmissive: M.eiffel ? '#' + M.eiffel.emissive.getHexString() : null, flame: M.flame ? +M.flame.emissiveIntensity.toFixed(2) : null,
        gold: M.gold ? +M.gold.emissiveIntensity.toFixed(2) : null, poolFloor: M.poolFloor ? +M.poolFloor.emissiveIntensity.toFixed(2) : null
      },
      water: { poolLight: W ? +W.uPoolLight.value.toFixed(2) : null, deep: W ? '#' + W.uDeep.value.getHexString() : null, pool: W ? '#' + W.uPoolCol.value.getHexString() : null }
    };
  },
  gauge: () => gaugeInfo(),
  uiSync: () => { try { updateSpringUI(); updateAngleGauge(); return 'ok'; } catch (e) { return String((e && e.stack) || e); } },
  // v4.1 850m 3초 홀드 해금 검증 핸들
  unlockHold: unlockHoldInfo,
  cancelHold: () => { cancelUnlockHold(); return unlockHoldInfo(); },
  // v4.2 모바일 힌트 · 우주 연출 품질 · pixelRatio 검증 핸들
  hint: spaceHintInfo,
  spaceQ: () => Object.assign({}, gfxSpaceQ()),
  pixelRatio: () => (RT.renderer ? +RT.renderer.getPixelRatio().toFixed(3) : null),
  // v4.0 우주 모드 검증 핸들
  spaceInfo: () => spaceInfo(),
  space: () => spaceInfo(),
  domBoom: () => { if (HOOKS.domBoom) HOOKS.domBoom(); },
  domRingToast: (text) => { if (HOOKS.domRingToast) HOOKS.domRingToast(text || '🎯 RING'); },
  unlockSpace: (enter) => { markSpaceUnlocked(); syncSpaceUI(); if (enter !== false) setSpaceMode(true); return { unlocked: isSpaceUnlocked(), spaceMode: !!game.spaceMode }; },
  spaceMode: (on) => { setSpaceMode(!!on); return !!game.spaceMode; },
  unlocked: () => isSpaceUnlocked(),
  records: () => ({ bestScore: +RECORDS.bestScore.toFixed(2), bestMach: +RECORDS.bestMach.toFixed(2), maxSpin: +(RECORDS.maxSpin || 0).toFixed(2), maxRingCombo: RECORDS.maxRingCombo, bestDepth: +(RECORDS.bestDepth || 0).toFixed(2) }),
  clearRecords: () => { try { localStorage.removeItem('skyscraper-diving-records-v1'); } catch (e) {} RECORDS.bestScore = 0; RECORDS.bestMach = 0; RECORDS.maxSpin = 0; RECORDS.maxRingCombo = 0; RECORDS.bestDepth = 0; },
  // v4.8 올림픽 피니시 리플레이 · 잠수 깊이 · 러버덕 튜브 검증 핸들
  replay: () => replayInfo(),
  replayStart: () => { try { return replayStart(); } catch (e) { return String(e); } },
  replayPause: () => { try { return replayTogglePause(); } catch (e) { return String(e); } },
  replayStep: (n, dt) => { try { return replayStep(n, dt); } catch (e) { return String(e); } },
  replayCam: () => { try { replayCamUpdate(REP.cam); return Object.assign({}, REP.cam); } catch (e) { return String(e); } },
  snapCam: () => { CAM.init = false; return true; },
  cancelResultTimer: () => cancelResultTimer(),
  replayStop: () => { try { return replayStop(); } catch (e) { return String(e); } },
  replayUI: () => {
    const bar = document.getElementById('replayBar'), pt = document.getElementById('replayPauseTxt'), lp = document.getElementById('replayLoop'), hd = document.getElementById('hud');
    const b = bar ? bar.getBoundingClientRect() : null;
    return { barHidden: bar ? bar.classList.contains('hidden') : null, barText: bar ? (bar.innerText || '').replace(/\s+/g, ' ').trim() : null,
      pauseTxt: pt ? pt.textContent : null, loopTxt: lp ? lp.textContent : null, hudHidden: hd ? hd.classList.contains('hidden') : null,
      box: b ? { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) } : null };
  },
  duck: () => duckInfo(),
  duckSet: (x, z) => { DUCK_ST.baseX = x; DUCK_ST.baseZ = z; DUCK_ST.phX = 0; DUCK_ST.phZ = 0; DUCK_ST.t = 0; DUCK_ST.riding = false; DUCK_ST.caught = false; DUCK_ST.x = x; DUCK_ST.z = z; if (DUCK_ST.group) { DUCK_ST.group.position.set(x, DUCK.floatY, z); DUCK_ST.group.rotation.set(0, 0, 0); } return duckInfo(); },
  duckAt: (wx) => duckAtEntry(wx),
  duckToast: () => { const t = document.getElementById('duckToast'); return { shown: DTOAST.shown, text: t ? t.textContent : null, cls: t ? t.className : null, op: t ? +(parseFloat(t.style.opacity) || 0).toFixed(3) : null }; },
  depth: () => depthInfo(),
  depthAt: (deg, vy, arm, pose) => +depthFromEntry(evaluateEntry(deg * Math.PI / 180), vy == null ? 11.36 : vy, arm == null ? 0 : arm, pose == null ? 0 : pose).toFixed(3),
  depthQuality: (deg) => +depthQuality(evaluateEntry(deg * Math.PI / 180)).toFixed(4),
  gfx: {
    keys: GFX_KEYS, meta: GFX_META, steps: GFX_STEPS, state: GFX, adapt: GFX_ADAPT,
    all: gfxAll, recommended: gfxRecommended, recompute: gfxRecompute, apply: gfxApply,
    toggle: gfxUserToggle, quick: gfxQuick, auto: gfxToggleAuto, set: gfxSetDirect,
    open: gfxOpenPanel, close: gfxClosePanel, togglePanel: gfxTogglePanel,
    sim: gfxSimFps, resetAdapt: gfxResetAdapt, step: gfxAdaptStep, info: gfxInfo
  },
  info: gfxInfo,
  state: () => game.state,
  entry: () => game.entry,
  mood: (m, belly) => { setDiverMood(m || 'focus', !!belly); return FACE.mood; },
  surf: () => ({ surfacing: game.surfacing, surfK: +game.surfK.toFixed(2), finishT: +game.finishT.toFixed(2), y: +game.diver.y.toFixed(1), water: game.waterLevel, angle: +game.diver.angle.toFixed(2), yaw: +(game.diver.yaw || 0).toFixed(2), gog: +(S.diver && S.diver.parts.cur.gog != null ? S.diver.parts.cur.gog : 0).toFixed(2), slap: !!(S.diver && S.diver.parts.slapFront && S.diver.parts.slapFront.visible) }),
  faceCanvas: () => (FACE.cv ? FACE.cv.toDataURL('image/png') : null),
  step: (n) => { for (let i = 0; i < (n | 0); i++) { if (SPLASH.active) updateSlowSplash(0.0167); update(); } },
  // v3.0 검증용: 렌더 없이 물리+카메라+대기+VFX 를 한 프레임씩 진행 (카메라 지연 없이 시점 정찰)
  advance: (n, rawDt) => {
    const dt = rawDt || 0.01667;
    for (let i = 0; i < (n | 0); i++) {
      updateSlowSplash(dt); update(dt); gfxAdaptFeed(dt); gfxFrame(dt);
      updateDiver3(dt); updateCamera3(dt); updateAtmosphere3(dt); updateAirCut(dt); updateAirDrag(dt);
      updateSplash3(dt * clamp(game.timeScale, 0.02, 1)); updateParticles3(); updateTrail3(); updateLandmarks();
    }
  },
  dive: (opts) => startDive(Object.assign({ skipSpring: true }, opts || {})),
  diveSpring: () => startDive(),
  reset: (full) => resetGame(full !== false),
  setHeight: (m) => { UI.inpHeight.value = String(m); if (game.state === 'ready') resetGame(false); },
  tuck: (on) => { game.input.isTouching = !!on; },
  cam: () => (W3D.ok ? { x: +RT.camera.position.x.toFixed(2), y: +RT.camera.position.y.toFixed(2), z: +RT.camera.position.z.toFixed(2), fov: +RT.camera.fov.toFixed(1), shake: +(CAM.shake || 0).toFixed(2) } : null),
  water: () => (W3D.ok ? { splashT: S.waterUni.uSplashT.value, reflK: S.waterUni.uReflK.value, camUnder: S.waterUni.uCamUnder.value, time: +S.time.toFixed(2) } : null),
  renderNow: (dt) => { if (W3D.ok) render3D(dt == null ? 0.016 : dt); },
  renderOnly: () => { if (W3D.ok) renderMain(); },
  atmoOnly: (dt) => { if (W3D.ok) updateAtmosphere3(dt || 0.016); },
  freeze: (b) => { FROZEN = !!b; },
  splash: () => ({
    active: SPLASH.active, t: +SPLASH.t.toFixed(2), rate: SPLASH.rate, camK: +SPLASH.camK.toFixed(2), entered: SPLASH.entered,
    timeScale: +game.timeScale.toFixed(3), slowest: +SPLASH.slowest.toFixed(3), x: +SPLASH.x.toFixed(2), power: +SPLASH.power.toFixed(2),
    particles: S.splList ? S.splList.length : 0, crownVisible: !!(S.splFX && S.splFX.crown.visible),
    rings: S.splFX ? S.splFX.rings.filter(r => r.visible).length : 0,
    badge: !!(UI.slowBadge && UI.slowBadge.classList.contains('show'))
  }),
  get splashSlowActive() { return SPLASH.active; },
  splashState: SPLASH,
  landmarks: landmarkInfo,
  freeCam: (p, l) => { game.cameraMode = 'fixed'; CAM.freeze = { x: p[0], y: p[1], z: p[2], lx: l[0], ly: l[1], lz: l[2] }; },
  autoCam: () => { game.cameraMode = 'auto'; CAM.freeze = null; CAM.init = false; },
  rot: () => ({ pose: +game.diver.poseFactor.toFixed(3), angMom: +game.diver.angularMom.toFixed(3), angVel: +game.diver.angularVel.toFixed(4), angle: +game.diver.angle.toFixed(3), holdT: +(game.diver.holdT || 0).toFixed(1), taps: game.diver.taps || 0, tapPulse: +(game.diver.tapPulse || 0).toFixed(1), timeScale: +game.timeScale.toFixed(3) }),
  // v3.1 입수각 판정 검증 핸들 (순수 함수 + 실시간 상태)
  evalEntry: (deg) => { const E = evaluateEntry(deg * Math.PI / 180); return { deg, errDeg: +E.errDeg.toFixed(2), tiltDeg: +E.tiltDeg.toFixed(2), headFirst: E.headFirst, feetFirst: E.feetFirst, flat: E.flat, bellyFlop: E.bellyFlop, backFlop: E.backFlop, score: +E.score.toFixed(2), headScore: +E.headScore.toFixed(2), tierScore: +E.tierScore.toFixed(2), flopType: E.flopType }; },
  bodyLowY: (deg) => +bodyLowY(deg * Math.PI / 180).toFixed(3),
  spineBend: () => +(getSpineBend() * 180 / Math.PI).toFixed(2),
  angleInfo: () => ({ angle: game.diver.angle, deg: +(game.diver.angle * 180 / Math.PI).toFixed(1), entry: game.entry, flatDeg: ENTRY_FLAT_DEG, bodyExt: BODY_EXT }),
  slow: () => ({ slowMotion: game.slowMotion, timeScale: +game.timeScale.toFixed(3), text: (document.getElementById('slow-text') || {}).textContent, on: !!(UI.btnSlow && UI.btnSlow.classList.contains('on')) }),
  pauseRender: (b) => { PAUSE_RENDER = !!b; },
  hold: (b) => { HOLD_RENDER = !!b; },
  audio: {
    init: () => { AudioEngine.init(); const ok = AudioEngine.ensure(); AudioEngine.unlock(); syncSoundUI(AudioEngine.muted); return ok; },
    unlock: () => AudioEngine.unlock(),
    toggle: () => { const m = AudioEngine.toggle(); syncSoundUI(m); return m; },
    mute: (m) => { const r = AudioEngine.setMuted(m); syncSoundUI(r); return r; },
    isMuted: () => AudioEngine.isMuted(),
    startWind: () => AudioEngine.startWind(),
    stopWind: () => AudioEngine.stopWind(),
    wind: (k, slowK) => { AudioEngine.startWind(); AudioEngine.updateWind(k, 0.016, true, slowK || 0); },
    whoosh: (s, kind) => AudioEngine.whoosh(s == null ? 0.7 : s, kind || 'tap'),
    splash: (opts) => AudioEngine.splash(opts),
    bubbles: (d) => AudioEngine.bubbles(d == null ? 1.5 : d),
    underwater: (on) => AudioEngine.underwater(!!on),
    surface: () => AudioEngine.surface(),
    result: (mood, isRip, belly) => AudioEngine.result(mood || 'happy', !!isRip, !!belly),
    ringChime: (combo) => AudioEngine.ringChime(combo == null ? 1 : combo),
    duckQuack: () => AudioEngine.duckQuack(),
    sonicBoom: () => AudioEngine.sonicBoom(),
    unlockFanfare: () => AudioEngine.unlockFanfare(),
    unlockTick: (n) => AudioEngine.unlockTick(n == null ? 3 : n),
    spaceMix: (s, p, sl) => AudioEngine.spaceMix(s, p, sl),
    spaceStart: () => AudioEngine.spaceStart(),
    spaceStop: () => AudioEngine.spaceStop(),
    info: () => AudioEngine.info(),
    stats: () => AudioEngine.stats(),
    // v4.5 BGM 검증 핸들
    bgm: () => AudioEngine.bgmInfo(),
    bgmScene: (key) => AudioEngine.setBgmScene(key),
    bgmToggle: () => { const m = AudioEngine.toggleMusic(); syncBgmUI(m); return m; },
    bgmMusic: (on) => { const m = AudioEngine.setMusic(on); syncBgmUI(m); return m; },
    bgmDuck: (level, mode) => { AudioEngine.setBgmDuck(level, mode); return AudioEngine.bgmInfo().duck; },
    bgmPrefetch: (key) => { AudioEngine.bgmPrefetch(key); return true; },
    bgmFallback: () => AudioEngine.bgmForceFallback(),
    bgmWebAudio: () => AudioEngine.bgmUseWebAudio(),
    bgmIsOn: () => AudioEngine.isMusicOn()
  },
  aircut: airState,
  // v5.2 공기 저항 물리 · 구름 라인 검증 핸들 (수평+팔벌림 < 기본 < TUCK+스핀 속도 비교용)
  airDrag: () => airDragInfo(),
  dragFx: () => ({ built: !!DRAGFX.built, opacity: +DRAGFX.opacity.toFixed(3), level: +DRAGFX.level.toFixed(3), streams: DRAGFX.streams, streamCount: DRAGFX.N, segs: DRAGFX.SEG, width: +DRAGFX.width.toFixed(3), len: +DRAGFX.len.toFixed(2), visible: !!(DRAGFX.mesh && DRAGFX.mesh.visible) }),
  scoreCap: (score, bonus) => (() => { const s = +score || 0, b = +bonus || 0; const r = Math.min(MAX_SCORE, Math.max(0, s + b)); return { score: s, bonus: b, raw: +(s + b).toFixed(3), final: +r.toFixed(3), capped: s + b > MAX_SCORE + 1e-9, max: MAX_SCORE }; })(),
  dbg: { S, SHARED, get scene() { return RT.scene; }, get camera() { return RT.camera; }, get renderer() { return RT.renderer; }, get THREE() { return window.THREE; }, get RT() { return RT; }, AirClip: AIR, get POST() { return POST; } }
};

init();
try { if (window.__skyBootTimer) clearTimeout(window.__skyBootTimer); } catch (e) {}
