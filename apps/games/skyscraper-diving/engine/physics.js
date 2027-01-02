/* ============================================================================
   스카이스크래퍼 다이빙 v5.2 — physics.js
   낙하·회전(꾹 누름/떼기/탭탭)·수중 감속·부상 상태 머신·점수·등급·입수 슬로우모션
   + v3.1: 저속모드 기본 ON(진짜 시간 확대) · 입수각 판정 전면 수정(머리부터 수직 기준) · 리딩 엣지 수면 접촉 판정
   + v4.0: 히든 우주 모드(100km 압축 고도 · 마하/열기 HUD · 궤도 입수 / 그을린 배치기 반전 엔딩 · 링 보너스 · 최고 기록)
   + v4.7: 팔 벌림 목표(armTarget) 부드러운 추종(1-exp(-k·rawDt)) · '0.1초 봐주는 룰' 세이프 윈도우(2×PERFECT 보상)
   + v4.8: 잠수 깊이(depthM) 물리 모델 · 수중 감속 하강 프로필 · 러버덕 튜브 통과 보너스 · 리플레이 재생 중 물리 정지
   + v4.9: 트위스트(세로축 나사 회전 twist · 수직 스와이프 킥) · 기본 3자세 × 반 바퀴 회전수 기술 인식 + DD/코드
          · 물리 시그니처 3종(이글 브레이크 · 자세 체인 · 더블 퍼펙트 런치) · 도약 방향(Forward/Back/Reverse)
          · ⚖️ 올림픽 5인 심판 채점(기본 OFF) + 지정 기술(Contract) 챌린지
   + v5.2: 공기 저항 물리(수평 자세·팔 벌림 감속 / TUCK·스핀 가속 · 우주 공기 밀도 rho) · 최종 점수 10.0 상한 클램프
   ============================================================================ */
import { clamp, lerp, damp, smoothstep, P, SOUND_STORE_KEY, POOL, SLOW, SPACE, SPRING, ARM, GRACE, DEPTH, DUCK, TWIST, OLYMPIC, AIRDRAG, spaceAltFromY, spaceMachFromAlt, fmtAltM, airDensityAtAlt } from './constants.js';
import { W3D, UI, HOOKS, S } from './state.js';
import { updateRecords, recordsText } from './records.js';
import { DIRS, trickReset, trickTick, trickFinish, trackerInfo, makeContract, evaluateContract, olympicScore } from './tricks.js';

// ------------------------------------------------------------------ Game State (원본 + 3D 보조 필드)
export let game = {
  state: 'ready', // ready, spring(v4.4 제자리 점프 타이밍), diving, finished
  timeScale: 1.0,
  slowMotion: SLOW.defaultOn,   // v3.1: 저속모드 기본 ON
  cameraMode: 'auto',
  spaceMode: false,             // v4.0 히든 우주 모드
  // v4.9 도약 방향(Forward/Back/Reverse) · 올림픽 심판 모드(기본 OFF) · 지정 기술(Contract)
  diveDir: 'F',
  olympic: false,
  contract: null,
  attemptSeq: 0,
  // v4.4 제자리 점프(스프링보드 반동 타이밍) 상태
  spring: { active: false, skipped: false, stage: 0, t: 0, needle: 0, roundTrip: 1, guardBlocked: 0, grades: [], bonus: 0, grade: 'miss', launched: false, done: false, dip: 0, kick: 0, lastGrade: null, lastGradeLife: 0, lastBonus: 0, ringShown: 0, perfects: 0 },
  // v4.8 리플레이 재생 상태(재생 중에는 finished 물리·리액션을 멈추고 기록된 다이버 상태를 그린다) — replay.js 가 갱신
  replay: { active: false, paused: false },
  // v4.8 수중 하강 프로필(입수 시 depthM 으로부터 계산) — 물리 상태
  under: { depthM: 0, d0: 0, y0: 0, travelPx: 0, T: 1, t: 0, done: false },
  // v4.7 '0.1초 봐주는 룰' — 제자리 점프 2×PERFECT 보상 세이프 윈도우
  grace: { active: false, saved: false, windowSec: GRACE.windowSec, windowUnits: GRACE.windowUnits, rawErrDeg: null, savedErrDeg: null, rawScore: null, savedScore: null, samples: 0, bestLagSec: null },
  space: { heat: 0, maxMach: 0, sonicDone: false, charred: false, steam: null, spins: 0 },
  rings: { list: [], combo: 0, best: 0, bonus: 0, passed: 0, total: 0 },
  // v5.2 공기 저항 실시간 상태(낙하 중 매 프레임 갱신 · __sky.airDrag() 검증 핸들) — 객체 재할당 없이 숫자만 쓴다
  drag: { airDrag: 1, mulBase: 1, dragLevel: 0.26, rho: 1, shape: 1, horiz: 0, arm: 0, tuck: 0, spinK: 0, speed: 0, speedKmh: 0, alt: null },

  cam: { x: 0, y: 0, targetX: 0, targetY: 0 },

  diver: {
    x: 0, y: 0,
    vx: 0, vy: 0,
    angle: 0,
    angularMom: 0,
    angularVel: 0,
    poseFactor: 0,
    direction: 1,
    maxDepth: 0, // 최대 수심 기록용
    spinDir: 1, holdT: 0, wasTouch: false, tapPulse: 0, taps: 0, spinTotal: 0,
    armSpread: 0, // v4.6: 0=양팔 몸에 딱 붙인 유선형(I ×1.0) ↔ 1=양팔 수평 대자(I ×2.6) — L = I·ω
    armTarget: 0, // v4.7: 스와이프가 기록하는 목표값 (pointermove 는 이것만 쓴다 — DOM 0)
    armFollow: false, // v4.7: setArmTarget 이 켜면 physics 가 armSpread 를 부드럽게 추종
    yaw: 0,       // 수면 부상 후 카메라 정면 응시용
    // v4.9 🌪️ 트위스트(세로축 나사 회전) · 도약 방향
    twist: 0, twistVel: 0, twistTotal: 0,
    dirKey: 'F', diveYaw: 0
  },

  // 입수 결과·수면 부상 리액션 상태
  entry: null,        // { score, diffDeg, mood, bellyflop, isRipEntry }
  finishT: 0,         // 입수 후 실시간 경과
  surfacing: false,   // 부력 상승 연출 시작됨
  surfT0: 0,
  surfFromY: 0,
  surfFromAngle: 0,
  surfDur: 0.55,
  surfK: 0,           // 0=수중, 1=수면 포트레이트

  board: { x: 100, y: 150, width: 80 }, // 보드 위치 조정
  waterLevel: 0,
  totalHeightMeters: 0,

  trail: [],
  particles: [],
  delayedEffects: [],

  input: {
    isTouching: false,
    isDragging: false,
    lastX: 0, lastY: 0
  },

  diveClock: 0
};

export function updateLabels() {
  UI.lblHeight.innerText = game.spaceMode ? '🚀 우주 100km' : UI.inpHeight.value + 'm';
  const jumpVal = UI.inpJump.value;
  UI.lblJump.innerText = jumpVal > 70 ? '강력함' : (jumpVal > 40 ? '보통' : '약함');
  UI.lblRun.innerText = UI.inpRun.value + '%';
  UI.lblRotSkill.innerText = UI.inpRotSkill.value + '%';
}

export function resetGame(fullReset = true) {
  if (fullReset) {
    game.state = 'ready';
    if (HOOKS.onState) { try { HOOKS.onState(game.state); } catch (e) {} }
    UI.sidebar.classList.remove('away');
    UI.sidebar.style.display = '';
    UI.scorePanel.classList.add('hidden');
    UI.hud.classList.remove('flex');
    UI.hud.classList.add('hidden');
    UI.hud.style.display = '';
    UI.actionArea.classList.remove('flex');
    UI.actionArea.classList.add('hidden');
    UI.actionArea.style.display = '';
    UI.btnRestartOverlay.classList.add('hidden');
    UI.depthContainer.classList.add('hidden');
    UI.btnJump.disabled = false;
    game.cam.x = 0;
  }

  const heightMeters = game.spaceMode ? SPACE.simH : parseInt(UI.inpHeight.value, 10);
  game.totalHeightMeters = heightMeters;
  const dropPx = heightMeters * P.meterScale;

  game.waterLevel = game.board.y + dropPx;

  // 다이버 위치 초기화
  game.diver.direction = 1;
  game.diver.x = game.board.x + game.board.width - 15;
  game.diver.y = game.board.y - 50;
  game.diver.vx = 0; game.diver.vy = 0;
  game.diver.angle = 0;
  game.diver.angularVel = 0;
  game.diver.angularMom = 0;
  game.diver.poseFactor = 0;
  game.diver.maxDepth = 0;
  game.diver.spinDir = 1; game.diver.holdT = 0; game.diver.wasTouch = false; game.diver.tapPulse = 0; game.diver.taps = 0; game.diver.spinTotal = 0;
  game.diver.armSpread = 0;
  game.diver.armTarget = 0; game.diver.armFollow = false;
  game.diver.yaw = 0;
  // v4.9 트위스트·도약 방향 초기화 (대기 중에도 Back 이면 몸을 돌려 세운다)
  game.diver.twist = 0; game.diver.twistVel = 0; game.diver.twistTotal = 0;
  const dirNow = DIRS[game.diveDir] || DIRS.F;
  game.diver.dirKey = dirNow.key; game.diver.diveYaw = dirNow.facing;
  game.diveClock = 0;
  // v4.9 ⚖️ 올림픽 심판 모드: 매 라운드 지정 기술(Contract) 생성 / OFF 면 null
  if (game.olympic) {
    game.attemptSeq = (game.attemptSeq || 0) + 1;
    game.contract = makeContract({ heightM: heightMeters, spaceMode: !!game.spaceMode, attempt: game.attemptSeq });
  } else game.contract = null;
  // v4.4 제자리 점프 상태 초기화
  Object.assign(game.spring, { active: false, skipped: false, stage: 0, t: 0, needle: 0, roundTrip: 1, guardBlocked: 0, grades: [], bonus: 0, grade: 'miss', launched: false, done: false, dip: 0, kick: 0, lastGrade: null, lastGradeLife: 0, lastBonus: 0, ringShown: 0, perfects: 0 });
  // v4.8 잠수 깊이 프로필 초기화
  Object.assign(game.under, { depthM: 0, d0: 0, y0: 0, travelPx: 0, T: 1, t: 0, done: false });
  game.replay.active = false; game.replay.paused = false;
  // v4.7 0.1초 세이프 초기화
  graceReset();
  Object.assign(game.grace, { active: false, saved: false, rawErrDeg: null, savedErrDeg: null, rawScore: null, savedScore: null, samples: 0, bestLagSec: null });
  // v4.0 우주 상태·링 초기화
  game.space.heat = 0; game.space.maxMach = 0; game.space.sonicDone = false; game.space.charred = false; game.space.steam = null; game.space.spins = 0;
  game.rings.combo = 0; game.rings.best = 0; game.rings.bonus = 0; game.rings.passed = 0; game.rings.total = 0;
  // v5.2 공기 저항 상태 초기화(기본 수직 유선형 = 배율 1.0)
  Object.assign(game.drag, { airDrag: 1, mulBase: 1, dragLevel: (1 - AIRDRAG.minMul) / (AIRDRAG.maxMul - AIRDRAG.minMul), rho: 1, shape: 1, horiz: 0, arm: 0, tuck: 0, spinK: 0, speed: 0, speedKmh: 0, alt: null });
  if (UI.hudSpace) UI.hudSpace.classList.add('hidden');
  // 표정·붉은 자국·고글 위치·부상 리액션 초기화
  game.entry = null; game.finishT = 0; game.surfacing = false; game.surfT0 = 0; game.surfK = 0; game.surfFromAngle = 0; game.surfFromY = 0;
  if (W3D.ok && HOOKS.setDiverMood) HOOKS.setDiverMood('focus', false);

  // 카메라: 시작 시 다이버와 아래가 조금 보이게
  game.cam.y = game.board.y - 150;
  game.cam.targetY = game.cam.y;

  game.trail = [];
  game.particles = [];
  game.delayedEffects = [];

  updateLabels();
  resetSplashSlow();
  if (HOOKS.onReset) HOOKS.onReset(fullReset);
  if (W3D.ok && HOOKS.onReset3D) HOOKS.onReset3D(heightMeters);
}

// ------------------------------------------------------------------ v4.4 제자리 점프(스프링보드 반동 타이밍)
// DIVE! → 짧은 SPRING JUMP! 구간(2회 펌프, 최대 2.3초) → 타이밍 결과에 따른 도약 높이 보너스와 함께 발사.
//  · PERFECT(둘 다) → +35% · GOOD(둘 다 PERFECT/GOOD, MISS 없음) → +15% · MISS/타임아웃 → +0%(기존 도약과 동일)
//  · 타임아웃 시 MISS로 자동 발사 → 게임이 멈추지 않는다.
//  · opts.skipSpring = true 이면 타이밍 구간 없이 기존과 동일한 도약(0%)으로 바로 출발(검증·빠른 플레이용).
export function combineSpringGrades(grades) {
  if (!grades.length) return 'miss';
  if (grades.every(g => g === 'perfect')) return 'perfect';
  if (grades.every(g => g === 'perfect' || g === 'good')) return 'good';
  return 'miss';
}

export function startDive(opts) {
  if (game.state !== 'ready') return;
  if (opts && opts.skipSpring) { beginLaunch(0, 'miss', true); return; }
  const sp = game.spring;
  sp.active = true; sp.skipped = false; sp.stage = 0; sp.t = 0; sp.needle = 0; sp.roundTrip = 1; sp.guardBlocked = 0; sp.grades = [];
  sp.bonus = 0; sp.grade = 'miss'; sp.launched = false; sp.done = false; sp.dip = 0; sp.kick = 0;
  sp.lastGrade = null; sp.lastGradeLife = 0; sp.lastBonus = 0; sp.ringShown = 0;
  sp.perfects = 0;
  graceReset();
  game.grace.active = false; game.grace.saved = false;
  game.state = 'spring';
  if (HOOKS.onState) { try { HOOKS.onState(game.state); } catch (e) {} }
  if (HOOKS.audioSpringStart) { try { HOOKS.audioSpringStart(sp.stage); } catch (e) {} }
}

// 화면 탭/클릭/스페이스 — 현재 바늘 위치로 이번 펌프 등급을 판정
// (games.onlySpring=1 로 테스트에서 등급을 지정해 호출할 수 있게 강제 등급 인자도 받는다)
export function springTap(forceGrade) {
  const sp = game.spring;
  if (game.state !== 'spring' || !sp.active) return null;
  let grade = forceGrade;
  if (grade !== 'perfect' && grade !== 'good' && grade !== 'miss') {
    const d = Math.abs(sp.needle - SPRING.center);
    grade = d <= SPRING.perfect ? 'perfect' : (d <= SPRING.good ? 'good' : 'miss');
  }
  return resolveSpringStage(grade);
}

function resolveSpringStage(grade) {
  const sp = game.spring;
  sp.grades.push(grade);
  if (grade === 'perfect') sp.perfects = (sp.perfects || 0) + 1;
  sp.lastGrade = grade; sp.lastGradeLife = 0.9;
  sp.kick = grade === 'perfect' ? 1 : (grade === 'good' ? 0.55 : 0);
  if (HOOKS.audioSpringHit) { try { HOOKS.audioSpringHit(grade, sp.stage); } catch (e) {} }
  if (HOOKS.onSpringHit) { try { HOOKS.onSpringHit(grade, sp.stage); } catch (e) {} }
  if (sp.stage < SPRING.stages - 1) {
    sp.stage++; sp.t = 0; sp.needle = 0; sp.roundTrip = 1;
    if (HOOKS.audioSpringStart) { try { HOOKS.audioSpringStart(sp.stage); } catch (e) {} }
    return { grade, stage: sp.stage, bonus: null, launched: false };
  }
  const finalGrade = combineSpringGrades(sp.grades);
  const bonus = SPRING.bonus[finalGrade];
  sp.lastBonus = bonus;
  beginLaunch(bonus, finalGrade, false);
  return { grade, stage: sp.stage, bonus, finalGrade, launched: true };
}

function beginLaunch(bonus, grade, skipped) {
  const sp = game.spring;
  sp.active = false; sp.bonus = bonus; sp.grade = grade; sp.launched = true; sp.done = true; sp.skipped = !!skipped;
  sp.dip = 0; sp.kick = 0;
  game.state = 'diving';
  if (HOOKS.onState) { try { HOOKS.onState(game.state); } catch (e) {} }
  game.diveClock = 0;

  // v4.7 '0.1초 봐주는 룰': 제자리 점프 2회 모두 PERFECT(+35%) 로 출발하면 0.10초 세이프 윈도우 획득
  //  · __sky.dive() 디버그 경로(skipped) · GOOD 이하(+15%/+0%) 는 발동하지 않는다
  const perfects = skipped ? 0 : (sp.perfects || 0);
  const graceOn = !skipped && grade === 'perfect' && (perfects >= SPRING.stages || (bonus || 0) >= SPRING.bonus.perfect - 1e-9);
  graceReset();
  Object.assign(game.grace, { active: graceOn, saved: false, rawErrDeg: null, savedErrDeg: null, rawScore: null, savedScore: null, samples: 0, bestLagSec: null });
  if (graceOn && HOOKS.domGraceOn) { try { HOOKS.domGraceOn(); } catch (e) {} }

  UI.sidebar.classList.add('away');
  setTimeout(() => { if (game.state !== 'ready') UI.sidebar.style.display = 'none'; }, 300);

  UI.hud.classList.remove('hidden');
  UI.hud.classList.add('flex');
  UI.actionArea.classList.remove('hidden');
  UI.actionArea.classList.add('flex');
  UI.btnRestartOverlay.classList.remove('hidden');
  // v4.0 우주 모드 HUD (MACH·HEAT·RE-ENTRY) + 링 카운터
  if (UI.hudSpace) UI.hudSpace.classList.toggle('hidden', !game.spaceMode);
  if (UI.hudRingsRow) UI.hudRingsRow.classList.toggle('hidden', !(game.rings.total > 0));
  if (UI.hudReentry) UI.hudReentry.classList.remove('show');
  game.space.maxMach = 0; game.space.sonicDone = false; game.space.spins = 0;
  game.diver.spinTotal = 0;

  const jumpPower = parseInt(UI.inpJump.value, 10) / 100;
  const runPower = parseInt(UI.inpRun.value, 10) / 100;
  const rotSkill = parseInt(UI.inpRotSkill.value, 10) / 100;

  // 점프: 높이 뛸수록 체공시간 증가 — v4.4 도약 높이 보너스(높이 +B% → 초기 상승 속도 × sqrt(1+B))
  const heightMul = Math.sqrt(1 + (bonus || 0));
  game.diver.vy = -(3 + jumpPower * 5) * heightMul;
  game.diver.vx = (2 + runPower * 4) * game.diver.direction;

  let spinDir = 1;
  const checked = Array.from(UI.inpSpinDir).find(r => r.checked);
  if (checked) spinDir = parseInt(checked.value, 10);

  // v4.9 도약 방향: Back 은 몸을 등지고(yaw π) · Back/Reverse 는 회전 방향 반전 · 초기 기울임도 반대로
  const D = DIRS[game.diveDir] || DIRS.F;
  const dirSpin = D.spinFlip ? -spinDir : spinDir;
  let initialSpinForce = rotSkill * 0.4;
  game.diver.angularMom = P.moiLayout * (initialSpinForce * dirSpin);
  game.diver.angle = D.lean * Math.PI / 8 * game.diver.direction;
  game.diver.spinDir = dirSpin; game.diver.holdT = 0; game.diver.wasTouch = false; game.diver.tapPulse = 0; game.diver.taps = 0;
  game.diver.armSpread = 0; game.diver.armTarget = 0; game.diver.armFollow = false;
  game.diver.dirKey = D.key; game.diver.diveYaw = D.facing;
  game.diver.twist = 0; game.diver.twistVel = 0; game.diver.twistTotal = 0;
  // v4.9 기술 트래커(자세 체인·이글 브레이크·자세 평균) 초기화
  trickReset();

  if (HOOKS.audioDiveStart) HOOKS.audioDiveStart();
  if (HOOKS.audioSpringLaunch) { try { HOOKS.audioSpringLaunch(grade, bonus); } catch (e) {} }
  if (W3D.ok && HOOKS.onStartDive3D) HOOKS.onStartDive3D();
}

export function springInfo() {
  const sp = game.spring;
  return {
    state: game.state, active: !!sp.active, stage: sp.stage, stages: SPRING.stages, t: +sp.t.toFixed(3), dur: SPRING.stageDur,
    roundTrip: sp.roundTrip || 1, roundTrips: SPRING.roundTrips, roundDur: SPRING.roundDur, guard: SPRING.guard, guardBlocked: sp.guardBlocked || 0,
    needle: +sp.needle.toFixed(4), grades: sp.grades.slice(), bonus: sp.bonus, grade: sp.grade, launched: !!sp.launched, skipped: !!sp.skipped,
    center: SPRING.center, perfect: SPRING.perfect, good: SPRING.good, dip: +sp.dip.toFixed(3), kick: +sp.kick.toFixed(3),
    lastGrade: sp.lastGrade, lastGradeLife: +sp.lastGradeLife.toFixed(2), lastBonus: sp.lastBonus,
    perfects: sp.perfects || 0, graceActive: !!game.grace.active
  };
}

// v4.7: 관성모멘트 배율 — armSpread 0→1 이면 I 가 1.0→2.6 배 (각운동량 L 은 그대로라 ω = L/I 가 즉시 감속/가속)
export function armMOIMul(spread) { return 1 + clamp(spread || 0, 0, 1) * (ARM.moiMax - 1); }

// ------------------------------------------------------------------ v4.7 스와이프 목표(armTarget) · '0.1초 봐주는 룰' 링버퍼
// pointermove 는 setArmTarget(v) 로 숫자 목표만 기록한다(동기 DOM 쓰기 0).
// 실제 팔 벌림(armSpread)은 physics.update 가 매 프레임 실시간(1-exp(-k·rawDt)) 으로 부드럽게 추종 → ω=L/I 급변(pop) 없음.
export function setArmTarget(v) {
  const dv = game.diver;
  const t = clamp(v == null ? 0 : +v, 0, 1);
  if (dv.armFollow && Math.abs(t - (dv.armTarget || 0)) < ARM.targetEps) return dv.armTarget;
  dv.armTarget = t; dv.armFollow = true;
  return t;
}
export function clearArmTarget() { const dv = game.diver; dv.armTarget = 0; dv.armFollow = false; return 0; }

// v4.7 0.1초 세이프 링버퍼 — 낙하 중 매 게임 틱의 입수각 오차(errDeg)를 최근 0.10초(게임 시간) 창에 기록
const GRING = { N: GRACE.ring, t: new Float64Array(GRACE.ring), err: new Float64Array(GRACE.ring), ang: new Float64Array(GRACE.ring), head: 0, n: 0, pushes: 0 };
function graceReset() { GRING.head = 0; GRING.n = 0; }
function gracePush(t, ang) {
  const e = evaluateEntry(ang);
  GRING.t[GRING.head] = t; GRING.err[GRING.head] = e.errDeg; GRING.ang[GRING.head] = ang;
  GRING.head = (GRING.head + 1) % GRING.N;
  if (GRING.n < GRING.N) GRING.n++;
  GRING.pushes++;
  game.grace.samples = GRING.n;
}
// 최근 windowUnits 안에서 오차가 가장 작았던 샘플(현재 샘플 포함)을 찾는다. 없으면 null.
function graceBest(tNow) {
  const from = tNow - GRACE.windowUnits - 1e-9;
  let bi = -1, be = Infinity;
  for (let i = 0; i < GRING.n; i++) {
    const idx = (GRING.head - 1 - i + GRING.N * 2) % GRING.N;
    if (GRING.t[idx] < from) break;          // 링은 시간 오름차순(뒤로 갈수록 오래됨)
    if (GRING.err[idx] < be) { be = GRING.err[idx]; bi = idx; }
  }
  if (bi < 0) return null;
  return { idx: bi, t: GRING.t[bi], errDeg: GRING.err[bi], ang: GRING.ang[bi] };
}
export function graceInfo() {
  const g = game.grace;
  const lag = g.bestLagSec;
  return { active: !!g.active, saved: !!g.saved, windowSec: GRACE.windowSec, windowUnits: GRACE.windowUnits,
    rawErrDeg: g.rawErrDeg == null ? null : +g.rawErrDeg.toFixed(2), savedErrDeg: g.savedErrDeg == null ? null : +g.savedErrDeg.toFixed(2),
    rawScore: g.rawScore == null ? null : +g.rawScore.toFixed(3), savedScore: g.savedScore == null ? null : +g.savedScore.toFixed(3),
    bestLagSec: lag == null ? null : +lag.toFixed(3), samples: GRING.n, ringCap: GRING.N, angle: +game.diver.angle.toFixed(4),
    armTarget: +(game.diver.armTarget || 0).toFixed(4), armFollow: !!game.diver.armFollow, armSpread: +(game.diver.armSpread || 0).toFixed(4),
    diveClock: +game.diveClock.toFixed(3), pushes: GRING.pushes };
}

// ------------------------------------------------------------------ v5.2 공기 저항 물리 (자세·수평도·팔 벌림·스핀 연동)
//   · 수평도 horiz = |sin(angle)| (0=몸이 수직, 1=배/등이 지면을 향한 수평 대자)
//   · TUCK(poseFactor→1) 은 공 모양에 가까워져 수평 의존이 80% 줄고(tuckSym) 저항 자체도 ×0.5
//   · 고속 스핀(|angularVel|) 은 ×(1−0.45·spinK), 우주 모드에서는 고도별 공기 밀도 rho 를 곱한다.
//   · 결과 airDrag = 1 + (mulBase − 1) · rho — 기본 수직 유선형(1.0)은 그대로, 브레이크는 최대 3.0(수평+팔 벌림), TUCK+스핀은 최소 ~0.3.
//   · 물리량은 모두 숫자만 계산(객체 할당 0) → 동일 입력 동일 결과(결정적 시뮬레이션) 유지.
export const MAX_SCORE = 10.0;
export function clampFinalScore(score, bonus) {
  const raw = (Number(score) || 0) + (Number(bonus) || 0);
  return clamp(raw, 0, MAX_SCORE);
}
export const DRAG_SPAN = AIRDRAG.maxMul - AIRDRAG.minMul;

export function computeAirDragState() {
  const dv = game.diver, D = game.drag;
  const horizBase = Math.abs(Math.sin(dv.angle || 0));
  const arm = clamp(dv.armSpread || 0, 0, 1);
  const tuck = clamp(dv.poseFactor || 0, 0, 1);
  const spinK = clamp(Math.abs(dv.angularVel || 0) / AIRDRAG.spinRef, 0, 1);
  const horizEff = horizBase * (1 - AIRDRAG.tuckSym * tuck);
  const shape = 1 + AIRDRAG.horizGain * horizEff + arm * (AIRDRAG.armGain + (1 - AIRDRAG.armGain) * horizBase);
  const mulBase = shape * (1 - AIRDRAG.tuckGain * tuck) * (1 - AIRDRAG.spinGain * spinK);
  let rho = 1, alt = null;
  if (game.spaceMode) {
    const h3 = clamp((game.waterLevel - dv.y) / P.meterScale, 0, SPACE.simH);
    alt = spaceAltFromY(h3);
    rho = airDensityAtAlt(alt);
  }
  const airDrag = 1 + (mulBase - 1) * rho;
  const dragLevel = clamp((airDrag - AIRDRAG.minMul) / DRAG_SPAN, 0, 1);
  const speed = Math.abs(dv.vy || 0) * 60 / P.meterScale;   // m/s (게임 스케일)
  D.airDrag = airDrag; D.mulBase = mulBase; D.rho = rho; D.dragLevel = dragLevel; D.shape = shape;
  D.horiz = horizBase; D.arm = arm; D.tuck = tuck; D.spinK = spinK; D.speed = speed; D.speedKmh = speed * 3.6;
  D.alt = alt;
  return D;
}
export function airDragInfo() {
  const d = game.drag;
  return {
    airDrag: +d.airDrag.toFixed(4), dragLevel: +d.dragLevel.toFixed(4), mulBase: +d.mulBase.toFixed(4), rho: +d.rho.toFixed(4),
    shape: +d.shape.toFixed(4), horiz: +d.horiz.toFixed(3), arm: +d.arm.toFixed(3), tuck: +d.tuck.toFixed(3), spinK: +d.spinK.toFixed(3),
    speed: +d.speed.toFixed(2), speedKmh: +d.speedKmh.toFixed(1), vy: +(game.diver.vy || 0).toFixed(2), alt: d.alt == null ? null : +d.alt.toFixed(0),
    minMul: AIRDRAG.minMul, maxMul: AIRDRAG.maxMul, state: game.state, spaceMode: !!game.spaceMode
  };
}

export function update(rawDt) {
  // 자동 입수 슬로우모션과 사용자 저속모드가 겹쳐도 충돌 없이 Math.min
  const userScale = game.slowMotion ? SLOW.scale : 1.0;
  const splashRate = SLOW.splashRate * (game.slowMotion ? SLOW.splashScale : 1.0);
  const splashScale = SPLASH.active ? splashRate : 1.0;
  const targetScale = Math.min(userScale, splashScale);
  game.timeScale = damp(game.timeScale, targetScale, 9, rawDt || 0.01667);
  const dt = game.timeScale;
  const rawF = (rawDt || 0.01667) * 60;   // 실시간 프레임 환산 (탭/꾹 판정은 저속모드에서도 실시간 기준)

  if (game.state === 'spring') {
    // v4.4/v4.6 제자리 점프: 바늘이 한 펌프에서 최대 10회 왕복 + 타임아웃 MISS 자동 진행 (저속모드와 무관한 실시간 기준)
    const sp = game.spring; const dtR = rawDt || 0.01667;
    sp.t += dtR;
    const u = clamp(sp.t / SPRING.stageDur, 0, 1);
    const rt = Math.min(SPRING.roundTrips - 1, Math.floor(u * SPRING.roundTrips));   // 0..9 왕복 인덱스
    const rv = clamp(u * SPRING.roundTrips - rt, 0, 1);                              // 왕복 안 진행도 0..1
    sp.roundTrip = rt + 1;
    sp.needle = 1 - Math.abs(1 - 2 * rv);           // 왕복마다 0 → 1(피크) → 0
    sp.dip = -0.20 * Math.pow(sp.needle, 1.35);     // 무릎 굽힘·보드 휨 (아래로)
    if (sp.kick > 0) sp.kick = Math.max(0, sp.kick - dtR * 3.4);   // 탭 직후 튀어 오르는 반동
    if (sp.lastGradeLife > 0) sp.lastGradeLife = Math.max(0, sp.lastGradeLife - dtR);
    if (sp.active && sp.t >= SPRING.stageDur) resolveSpringStage('miss');
  } else if (game.state === 'diving') {
    game.diveClock += dt;
    const dv = game.diver;
    const touching = game.input.isTouching;
    const rawS = rawDt || 0.01667;

    // ---- v4.7 팔 벌림 부드러운 추종: pointermove 가 기록한 목표(armTarget)를 실시간 1-exp(-k·rawDt) 로 따라간다.
    //      (v4.6 은 pointermove 마다 armSpread 를 직접 바꿔 ω = L/I 가 한 프레임에 튀었다 — pop 제거)
    if (dv.armFollow) {
      dv.armSpread = damp(dv.armSpread || 0, dv.armTarget || 0, ARM.followK, rawS);
      if (Math.abs(dv.armSpread - (dv.armTarget || 0)) <= ARM.followSnap) dv.armSpread = dv.armTarget || 0;
      dv.armSpread = clamp(dv.armSpread, 0, 1);
    }

    // ---- v4.6 관성모멘트 배율 (팔 벌림): armSpread 0→1 이면 I ×1.0→×2.6 — 각운동량 L 은 보존되므로 ω 가 즉시 1/2.6 로 감속
    const moiArm = armMOIMul(dv.armSpread || 0);
    // ---- 회전 조작감: 꾹 누르면 TUCK 가속 / 떼면 관성 감속 / 짧은 탭은 미세 각도 펄스
    if (touching) {
      if (!dv.wasTouch) {
        dv.holdT = 0; dv.wasTouch = true;
        if (HOOKS.audioWhoosh) HOOKS.audioWhoosh(0.42, 'hold');
      }
      dv.holdT += rawF;
      // v4.6: TUCK(꾹 누르기) 중에는 팔을 자동으로 몸 쪽으로 접는다 → I 도 함께 줄어 빠른 회전 (v4.7: 목표를 0 으로)
      if (dv.holdT > P.tapWindow && ((dv.armSpread || 0) > 0.001 || (dv.armTarget || 0) > 0.001)) { dv.armTarget = 0; dv.armFollow = true; }
    } else {
      if (dv.wasTouch) {
        if (dv.holdT <= P.tapWindow) {   // 짧은 탭(≈200ms 이내): 작은 회전 킥 + 부드러운 감속
          const moiR = (P.moiLayout - dv.poseFactor * (P.moiLayout - P.moiTuck)) * moiArm;
          dv.angularMom += moiR * P.tapKick * (dv.spinDir || 1);
          dv.tapPulse = P.tapDampFrames;
          dv.taps = (dv.taps || 0) + 1;
          if (HOOKS.audioWhoosh) HOOKS.audioWhoosh(0.72, 'tap');
        }
        dv.wasTouch = false;
      }
      dv.holdT = 0;
    }
    const targetPose = touching ? 1.0 : 0.0;
    const tuckRate = touching ? (dv.holdT > P.tapWindow ? P.tuckInFast : P.tuckIn) : P.tuckOut;
    dv.poseFactor += (targetPose - dv.poseFactor) * Math.min(1, tuckRate * dt);

    const currentMOI = (P.moiLayout - (dv.poseFactor * (P.moiLayout - P.moiTuck))) * moiArm;
    if (touching) {
      // 웅크리며 MOI 감소 + 미세 토크 보정으로 회전 가속을 유지
      const want = P.moiTuck * P.tuckSpinMax * (dv.spinDir || 1);
      dv.angularMom += (want - dv.angularMom) * P.holdTorque * dv.poseFactor * dt;
    } else {
      let d = P.releaseDamp;
      if (dv.tapPulse > 0) { d = P.tapDamp; dv.tapPulse = Math.max(0, dv.tapPulse - dt); }
      dv.angularMom *= Math.pow(d, dt);
    }
    dv.angularVel = dv.angularMom / currentMOI;

    // v5.2 공기 저항 계수 갱신(현재 자세·수평도·팔 벌림·스핀·우주 공기 밀도) → 중력 가속 뒤 세로 항력에 적용
    const dragNow = computeAirDragState();

    game.diver.vy += P.gravity * dt;

    // 공기 저항 (dt 스케일 — 저속모드에서도 궤적·종단속도가 정상 모드와 같도록 '진짜 시간 확대')
    // v5.2: 세로 항력 지수를 airDrag 로 변조 — 수평+팔 벌림은 감속(>1), TUCK·스핀·유선형은 가속(<1)
    game.diver.vx *= Math.pow(P.airFrictionH, dt);
    game.diver.vy *= Math.pow(P.airFrictionV, dt * dragNow.airDrag);

    game.diver.x += game.diver.vx * dt;
    game.diver.y += game.diver.vy * dt;
    game.diver.angle += game.diver.angularVel * dt;
    // v4.0 최대 연속 회전 (회전수 = 총 회전각 / 2π)
    game.diver.spinTotal = (game.diver.spinTotal || 0) + Math.abs(game.diver.angularVel * dt);
    game.space.spins = game.diver.spinTotal / (Math.PI * 2);

    // ---- v4.9 🌪️ 트위스트(세로축 나사 회전): 수직 스와이프 킥(twistVel)이 게임 dt 로 감쇠하며 twist 를 쌓는다
    //      (객체 할당 0 · DOM 0 · 반드시 게임 dt 로만 진행 → 리플레이 링버퍼에 그대로 기록)
    dv.twistVel = clamp((dv.twistVel || 0) * Math.pow(TWIST.decay, dt), -TWIST.maxVel, TWIST.maxVel);
    if (Math.abs(dv.twistVel) < 0.0005) dv.twistVel = 0;
    if (dv.twistVel) { dv.twist = (dv.twist || 0) + dv.twistVel * dt; dv.twistTotal = (dv.twistTotal || 0) + Math.abs(dv.twistVel * dt); }
    // ---- v4.9 기술 트래커: 자세 체인 전환·이글 브레이크 급제동 추적
    trickTick(rawS, dt, game, game.diveClock);

    if (game.trail.length === 0 || Math.hypot(game.diver.x - game.trail[game.trail.length - 1].x, game.diver.y - game.trail[game.trail.length - 1].y) > 30) {
      game.trail.push({ x: game.diver.x, y: game.diver.y });
    }

    // v4.7 '0.1초 봐주는 룰': 낙하 중 매 게임 틱의 입수각 오차를 링버퍼에 기록 (최근 0.10초 게임 시간)
    {
      const bendNow = HOOKS.getSpineBend ? HOOKS.getSpineBend() : 0;
      gracePush(game.diveClock, game.diver.angle - bendNow);
    }

    // 수면 첫 접촉(리딩 엣지: 머리 끝/발 끝/몸통) 감지 → 자동 입수 슬로우모션 스플래시
    const leadPx = -bodyLowY(game.diver.angle) * P.meterScale;   // 펠비스보다 아래로 앞서 나온 거리(px)
    if (SPLASH.armed) {
      const altM = (game.waterLevel - (game.diver.y + leadPx)) / P.meterScale;
      const spdK2 = clamp((Math.abs(game.diver.vy) - 8) / 100, 0, 1);
      const trigM = 3.5 + spdK2 * 1.5;
      if (game.diver.vy > 0 && altM <= trigM) {
        SPLASH.armed = false; SPLASH.active = true; SPLASH.entered = false; SPLASH.t = 0; SPLASH.trigAlt = altM;
        SPLASH.slowest = 1; SPLASH.triggerCount++;
      }
    }
    if (game.diver.y + leadPx > game.waterLevel) {
      handleEntry();
    }

    UI.hudRot.innerText = game.diver.poseFactor > 0.8 ? "TUCK" : (game.diver.poseFactor < 0.2 ? "LAYOUT" : "PIKE");

  } else if (game.state === 'finished') {
    // --- v4.8 수중 잠수 깊이 프로필 + 수면 부상 ---
    //  리플레이 재생 중(game.replay.active)에는 물리·리액션을 멈추고 replay.js 가 기록된 다이버 상태를 그린다.
    if (!(game.replay && game.replay.active)) {
      game.finishT += (rawDt || 0.01667);
      if (!game.surfacing) {
        // 수평 이동·회전은 기존처럼 수중 항력으로 감쇠 (dt 스케일 — 저속모드에서도 같은 궤적)
        game.diver.vx *= Math.pow(0.9, dt);
        game.diver.x += game.diver.vx * dt;
        game.diver.angularVel *= Math.pow(0.8, dt);
        game.diver.angle += game.diver.angularVel * dt;
        // v4.8: 입수 시 depthM 으로 계산한 감속 하강 곡선 — y(τ) = y0 + travelPx·(1−(1−τ)²), τ = t/T (게임 dt 단위)
        const uw = game.under;
        uw.t += dt;
        const tau = clamp(uw.t / uw.T, 0, 1);
        const ee = 1 - (1 - tau) * (1 - tau);
        game.diver.y = uw.y0 + uw.travelPx * ee;
        uw.done = tau >= 1;
        game.diver.vy = uw.done ? 0 : (2 * uw.travelPx / uw.T) * (1 - tau);
        // 최대 수심 체크 + 수영장 바닥 안전 클램프 (수영장 깊이 13m)
        let currentDepth = (game.diver.y - game.waterLevel) / P.meterScale;
        if (currentDepth > POOL.maxDepthM) { game.diver.y = game.waterLevel + POOL.maxDepthM * P.meterScale; currentDepth = POOL.maxDepthM; game.diver.vy = 0; uw.done = true; }
        if (currentDepth > game.diver.maxDepth) game.diver.maxDepth = currentDepth;
        // 수심 게이지 업데이트 (목표 depthM 대비)
        if (game.diver.maxDepth > 0) {
          const p = Math.min(100, (currentDepth / Math.max(0.01, uw.depthM)) * 100);
          UI.depthGauge.style.width = `${p}%`;
        }
        // 하강이 끝나면(또는 비상 상한 2.4초) 부력 상승(수면 리액션)으로 전환
        if (game.finishT > 0.9 && (uw.done || game.finishT > 2.4)) startSurfacing();
      }
      if (game.surfacing) {
        // 부력으로 수면 위까지 떠올라 상반신을 내밀고 직립·둥둥 (살아 있는 마무리)
        const tt = game.finishT - game.surfT0;
        const e = 1 - Math.pow(1 - clamp(tt / game.surfDur, 0, 1), 3);
        game.surfK = e;
        const surfPx = game.waterLevel + 6;         // 루트가 수면 아래 0.30m → 가슴 위가 물 밖으로
        const bt = tt - game.surfDur;
        const bob = bt > 0 ? Math.sin(bt * 2.25) * 2.6 * Math.min(1, bt * 2.5) : 0;
        game.diver.y = lerp(game.surfFromY, surfPx, e) + bob;
        game.diver.angle = game.surfFromAngle * (1 - e);   // 몸을 세워 직립
        game.diver.vx = 0; game.diver.vy = 0; game.diver.angularVel = 0;
        UI.depthGauge.style.width = '0%';
      }
    }
  }

  updateParticles(dt);
  updateHUDText();
  // v4.8: 프레임 끝 콜백 — 리플레이 링버퍼 샘플링(고정 타입드 배열 · 객체 할당 0)
  if (HOOKS.onTick) { try { HOOKS.onTick(rawDt, dt); } catch (e) {} }
}

// HUD 깊이 표시 캐시 (같은 글자 반복 DOM 쓰기 방지)
const HUD_D = { depthShown: false, depthTxt: '', twistShown: false, twistTxt: '' };

// 입수 스플래시 등급 (사운드 4단계와 동일 기준)
export function splashTier(rawScore, deg) {
  if (rawScore >= 9.0) return 'rip';
  if (rawScore >= 7.0) return 'clean';
  if (rawScore >= 5.0) return 'normal';
  return 'belly';
}

// ------------------------------------------------------------------ v3.1 입수각 판정 (실측 검증·전면 수정)
// 메시 기준: 다이버 로컬 +Y(골반→머리)는 월드에서 h=(sin a, cos a), 로컬 +X(배/얼굴 정면)는 f=(cos a, -sin a).
//   a=0°    머리 위·정면 오른쪽 (수직, 발부터)
//   a=90°   머리 오른쪽·배 아래 (수평 → 배치기)
//   a=180°  머리 아래·정면 왼쪽 (머리부터 수직 = 오차 0°)
//   a=270°  머리 왼쪽·배 위 (수평 → 등치기)
// v3.0의 |(a mod π) - π/2| 식은 90° 어긋나 수평 입수에 10점, 머리부터 수직 입수에 0점을 주는 버그였다.
// v3.1은 sin/cos로 주기 처리(여러 바퀴·음수 각도 무관)하고, 머리와 발을 구분한다.
export const ENTRY_FLAT_DEG = 40;   // 수직선에서 40° 넘게 누우면 배치기/등치기

export function evaluateEntry(a) {
  const hy = Math.cos(a);                 // 척추(골반→머리)의 위쪽 성분
  const fy = -Math.sin(a);                // 정면(배/얼굴)의 위쪽 성분
  const errRad = Math.acos(clamp(-hy, -1, 1));        // '머리→아래'(0,-1)와 척추 사이 각 0..π
  const tiltRad = Math.acos(clamp(Math.abs(hy), 0, 1)); // 수직선과의 기울기 0..π/2 (0=수직, 90=수평)
  const errDeg = errRad * 180 / Math.PI;
  const tiltDeg = tiltRad * 180 / Math.PI;
  const headFirst = hy < 0;               // 머리가 골반보다 아래 (머리부터 입수)
  const feetFirstRaw = hy > 0;            // 발이 아래
  const flat = tiltDeg >= ENTRY_FLAT_DEG; // 수면과 40° 이내로 누움
  const bellyFlop = flat && fy < 0;       // 배·얼굴이 아래 → 배치기
  const backFlop = flat && fy >= 0;       // 등이 아래 → 등치기
  const headScore = Math.max(0, 10 - errRad * 10);   // 머리부터 수직 0°=10.0, 45°=2.15, 90°=0
  const tidyFeet = feetFirstRaw && !flat;            // 발부터 오차 130~180°, 깔끔하게 수직
  const feetScore = tidyFeet ? Math.max(1.0, (10 - tiltRad * 10) * 0.3) : 1.0; // 발부터는 최대 3.0점
  let score;
  if (headFirst) score = headScore;
  else if (tidyFeet) score = feetScore;
  else score = 1.0;                                  // 배치기·등치기·기울어진 발입수 바닥점
  if (score < 1.0) score = 1.0;                      // 표시 점수는 최소 1.0 (기존 규칙 유지)
  // 사운드 등급용 점수: 머리부터=점수 그대로, 발부터 깔끔=clean까지, 누운 입수=배치기
  const tierScore = headFirst ? headScore : (tidyFeet ? Math.min(8.5, 10 - tiltRad * 10) : 0);
  return {
    errDeg, tiltDeg, headFirst, feetFirst: tidyFeet, feetFirstRaw, flat, bellyFlop, backFlop,
    headScore, score, tierScore, flopType: flat ? (bellyFlop ? 'belly' : 'back') : null
  };
}

// 다이버 몸 끝(머리 끝·발 끝·몸통 반지름) — 수면 첫 접촉(리딩 엣지) 판정용 (m, 골반 기준 월드 y 오프셋)
export const BODY_EXT = { head: 0.84, foot: 1.12, radius: 0.19 };
export function bodyLowY(a) {
  const hy = Math.cos(a);
  return Math.min(hy * BODY_EXT.head, -hy * BODY_EXT.foot, -BODY_EXT.radius);
}

// ------------------------------------------------------------------ v4.8 잠수 깊이(depthM) 물리 모델
// 입수각 오차(E) · 입수 속도 vy(px/dt) · 포즈(armSpread, poseFactor) 로 최대 잠수 깊이(m)를 구한다.
//   · 깊이는 입수 속도의 거듭제곱(exp 0.49)에 비례 — 수중 저항 감속이 커서 속도가 2배여도 깊이는 1.4배 수준.
//   · 입수각 품질 q: 머리부터 수직 1.0 → 20° 0.88 → 39° 0.6 · 배치기/등치기(≥40°) 0.34→0.14 · 발부터 수직 0.42
//   · 포즈: 유선형(armSpread 0)이 가장 깊고, 대자(armSpread 1)는 ×0.66 · TUCK 웅크림은 ×(1+0.06·pose)
export function depthQuality(E) {
  if (!E) return 0.15;
  if (E.flat) return lerp(DEPTH.qFlatNear, DEPTH.qFlatFar, smoothstep(40, 88, E.tiltDeg));
  if (E.headFirst) return Math.pow(Math.max(0, Math.cos(E.errDeg * Math.PI / 180)), DEPTH.qHeadExp);
  if (E.feetFirst) return DEPTH.qFeet * Math.pow(Math.max(0, Math.cos(E.tiltDeg * Math.PI / 180)), DEPTH.qFeetExp);
  return 0.15;
}
export function depthFromEntry(E, vyPxPerDt, armSpread, poseFactor) {
  const vMs = Math.abs(vyPxPerDt || 0) * 60 / P.meterScale;          // px/dt → m/s (게임 스케일)
  const q = depthQuality(E);
  const poseK = (1 - DEPTH.armK * clamp(armSpread || 0, 0, 1)) * (1 + DEPTH.poseK * clamp(poseFactor || 0, 0, 1));
  const d = DEPTH.k * Math.pow(Math.max(vMs, 1) / DEPTH.vRef, DEPTH.exp) * q * poseK;
  return clamp(d, DEPTH.min, Math.min(DEPTH.max, POOL.maxDepthM));
}
// 입수 순간 호출 — depthM 과 함께 수중 하강 프로필(감속 곡선) 파라미터를 game.under 에 확정한다.
function setupUnderwater(E, vyAtEntry) {
  const dv = game.diver;
  const depthM = depthFromEntry(E, vyAtEntry, dv.armSpread || 0, dv.poseFactor || 0);
  const d0 = (dv.y - game.waterLevel) / P.meterScale;               // 입수 순간 골반 깊이(리딩 엣지 보정 포함)
  const travelM = Math.max(0.12, depthM - d0);
  const T = clamp(DEPTH.T0 + DEPTH.T1 * depthM, DEPTH.Tmin, DEPTH.Tmax);
  Object.assign(game.under, { depthM, d0, y0: dv.y, travelPx: travelM * P.meterScale, T, t: 0, done: false });
  return game.under;
}
export function depthInfo() {
  const u = game.under, dv = game.diver;
  const cur = game.state === 'finished' ? Math.max(0, (dv.y - game.waterLevel) / P.meterScale) : 0;
  return { depthM: +u.depthM.toFixed(2), d0: +u.d0.toFixed(2), T: +u.T.toFixed(2), t: +u.t.toFixed(2), done: !!u.done,
    maxDepth: +dv.maxDepth.toFixed(2), current: +cur.toFixed(2), surfacing: !!game.surfacing };
}

// v4.4 결과 1줄 코칭 — evaluateEntry 결과(E)와 입수각 오차 deg로 플레이어 눈높이의 한 줄 조언을 고른다.
//  · 머리부터: 0~5° 완벽 / 6~20° 아깝다 / 21~39° 탭탭탭 제안
//  · 배·등 치기(E.flat): 떨어진 자세 + 손 떼는 시점 조언  · 발부터: 반 바퀴 더 돌리기 제안
export function coachFor(E, deg) {
  const d = Math.round(E && E.errDeg != null ? E.errDeg : deg);
  // 40~115° 누운 입수(배치기·등치기 포함) — 머리가 약간 아래라도 기울지 않고 누우면 이 문구를 준다
  if (E && E.flat) return '앗, 배/등으로 떨어졌어요! 조금 일찍(또는 늦게) 손을 떼 보세요';
  if (E && E.headFirst) {
    if (d <= 5) return '완벽한 수직 입수! 물결 하나 안 났어요';
    if (d <= 20) return '아깝다! ' + d + '°만 더 숙였으면 만점권!';
    return '입수 직전에 탭탭탭으로 조금만 더 맞춰 보세요';
  }
  return '발부터 들어갔어요! 반 바퀴만 더 돌리거나 일찍 떼면 머리 입수!';
}

export function handleEntry() {
  game.state = 'finished';
  if (HOOKS.onState) { try { HOOKS.onState(game.state); } catch (e) {} }
  game.finishT = 0; game.surfacing = false; game.surfK = 0;
  UI.actionArea.classList.add('hidden');
  UI.depthContainer.classList.remove('hidden'); // 수심 게이지 표시

  // v3.1: 리딩 엣지(머리 끝/발 끝/몸통)가 실제로 물에 닿은 순간을 입수 시점으로 삼는다.
  // (v3.0은 골반이 수면을 지날 때 판정 → 머리부터 수직 입수 시 머리·상체가 이미 잠긴 뒤 스플래시가 났다)
  const lowY = bodyLowY(game.diver.angle);
  game.diver.y = game.waterLevel - lowY * P.meterScale + 5;   // 리딩 엣지를 수면 아래 0.25m에

  // v3.1: 웅크리기(TUCK/PIKE)로 허리가 굽은 만큼 골반→머리(척추) 벡터 기준으로 각도를 보정해 판정
  const spineBend = HOOKS.getSpineBend ? HOOKS.getSpineBend() : 0;
  let E = evaluateEntry(game.diver.angle - spineBend);
  let deg = Math.round(E.errDeg);
  const rawErrDeg = E.errDeg;                                   // v4.7: 세이프 보정 전(현재 각도) 오차
  let graceSaved = false;
  // v4.7 '0.1초 봐주는 룰': 2×PERFECT 보상이 있으면 직전 0.10초(게임 시간) 창에서 가장 좋았던 입수각을 찾아
  //   현재보다 점수가 실제로 높을 때만 그 각도로 채점한다 (evaluateEntry 식 자체는 그대로 · 보상 없으면 동작 0).
  if (game.grace.active) {
    const best = graceBest(game.diveClock);
    if (best && best.errDeg < rawErrDeg - 1e-6) {
      const Es = evaluateEntry(best.ang);
      if (Es.score > E.score + 1e-6) {
        graceSaved = true;
        game.grace.saved = true;
        game.grace.rawErrDeg = rawErrDeg; game.grace.savedErrDeg = best.errDeg;
        game.grace.rawScore = E.score; game.grace.savedScore = Es.score;
        game.grace.bestLagSec = Math.max(0, (game.diveClock - best.t) / 60);   // dt 단위 → 초(정상 60fps 기준)
        E = Es; deg = Math.round(E.errDeg);
      }
    }
  }
  const rawScore = E.headFirst ? E.headScore : 0;   // happy/ok/hurt 문턱은 머리부터 입수 점수 기준
  const score = E.score;

  // v4.9 기술 판정: 기본 3자세 × 반 바퀴 회전수 · 트위스트 · 물리 시그니처 3종 · DD/코드
  const trick = trickFinish(game, E);
  // v4.9 ⚖️ 올림픽 심판 모드(기본 OFF): 지정 기술 판정 + 5인 심판 × DD
  let olympicRes = null;
  if (game.olympic && game.contract) {
    const mission = evaluateContract(game.contract, trick.performed);
    const judgeBase = clamp(E.score - (mission.success ? 0 : OLYMPIC.missPenalty), 0, 10);
    const J = olympicScore(judgeBase, trick.dd);
    olympicRes = Object.assign({ active: true, contract: game.contract, mission, entryScore: +E.score.toFixed(2), judgeBase: +judgeBase.toFixed(2), ddFinal: trick.dd, penalty: mission.success ? 0 : OLYMPIC.missPenalty }, J);
  }
  const isRipEntry = E.headFirst && rawScore > 8.5;

  // v4.8 잠수 깊이(depthM): 입수각·입수 속도·포즈 → 최대 잠수 깊이 + 수중 감속 하강 프로필(game.under)
  const entryVy = Math.abs(game.diver.vy);
  const underSetup = setupUnderwater(E, entryVy);
  const depthM = underSetup.depthM;
  // v4.8 러버덕 튜브 통과 판정 — 입수 지점(수면 x)이 튜브 중심 반경(catchR) 안이면 통과(+DUCK!)
  const wxEntry = pxToWX(game.diver.x);
  const duckPass = HOOKS.duckAtEntry ? HOOKS.duckAtEntry(wxEntry) : null;
  const duckPassed = !!(duckPass && duckPass.passed);
  const duckBonus = duckPassed ? DUCK.bonus : 0;
  // v5.2: 러버덕 보너스 등 모든 가산 후 최종 점수는 최소 0 ~ 최대 10.0 으로 엄격히 제한(만점 11.0 버그 수정)
  const scoreSum = score + duckBonus;
  const finalScore = clampFinalScore(score, duckBonus);
  const duckCapped = duckPassed && scoreSum > MAX_SCORE + 1e-9;
  const duckBonusApplied = Math.max(0, finalScore - score);

  let comment = "", splashSize = 0, mood, reaction, badge;
  if (E.headFirst && rawScore >= 8.0) {
    mood = 'happy'; splashSize = isRipEntry ? 20 : 55;
    comment = isRipEntry ? "Perfect Entry! 🏆" : "Nice Dive!";
    reaction = isRipEntry ? '완벽한 입수! 🏆' : '깔끔한 입수! 😄'; badge = '😄';
  } else if (E.headFirst && rawScore >= 5.0) {
    mood = 'ok'; splashSize = 60; comment = "Nice Dive!"; reaction = '그럭저럭 무사 입수 😅'; badge = '😅';
  } else if (E.feetFirst) {
    mood = 'ok'; splashSize = 42; comment = "Feet First! 🙃"; reaction = '발부터 입수! 🙃'; badge = '🙃';
  } else if (E.flat && E.backFlop) {
    mood = 'hurt'; splashSize = 140; comment = "HUGE SPLASH! 🌊"; reaction = '등치기!! 😫 텀벙~'; badge = '😫';
  } else if (E.flat && E.bellyFlop) {
    mood = 'hurt'; splashSize = 150; comment = "HUGE SPLASH! 🌊"; reaction = '배치기!! 😫 철푸덕~'; badge = '😫';
  } else {
    mood = 'hurt'; splashSize = 110; comment = "HUGE SPLASH! 🌊"; reaction = '아야야… 물이 아파 😖'; badge = '😖';
  }
  if (isRipEntry) createWorthingtonJet(game.diver.x, game.waterLevel);

  // v4.0 우주 모드 반전 엔딩 리액션 (완벽/깔끔 = 궤도 수직 입수 · 보통/발부터 = 머쓱 · 배치기/등치기 = 전설의 인간 유성 배치기)
  const space = !!game.spaceMode;
  if (space) {
    if (E.headFirst && rawScore >= 8.0) {
      reaction = '궤도 수직 입수 성공!! 🏅'; badge = isRipEntry ? '🏅' : '😄';
      comment = isRipEntry ? 'Orbital Entry! 🚀' : 'Nice Dive!';
    } else if (E.headFirst && rawScore >= 5.0) {
      reaction = '구름 뚫고 무사 입수 😅';
    } else if (E.feetFirst) {
      reaction = '발부터 입수! 🙃';
    } else if (E.flat) {
      reaction = '전설의 인간 유성 배치기!! ☄️'; badge = '☄️'; comment = 'LEGENDARY METEOR! ☄️';
    }
  }

  // 입수 결과 → 3단계 표정 + 배치기/등치기 손자국(배=앞, 등=뒤)
  const bellyflop = E.flat && E.bellyFlop;
  const charred = space && E.flat;
  const steam = space && game.space.heat > 0.18;
  game.space.charred = charred; game.space.steam = steam || null;
  // v4.4 결과 1줄 코칭 — 플레이어 눈높이의 구체적 조언 (+ 도약 보너스 문구)
  // v4.7: 0.1초 세이프가 실제로 점수를 올렸으면 전용 코칭으로 교체
  const coachText = graceSaved ? '퍼펙트 2회 보상으로 아슬아슬하게 세이프! ✨' : coachFor(E, deg);
  const spInfo = game.spring;
  const springBonus = spInfo && spInfo.skipped ? 0 : (spInfo ? spInfo.bonus : 0);
  const springGrade = spInfo && spInfo.skipped ? 'miss' : (spInfo ? spInfo.grade : 'miss');
  game.entry = {
    score: rawScore, scoreShown: score, diffDeg: deg, tiltDeg: Math.round(E.tiltDeg), spineBendDeg: +(spineBend * 180 / Math.PI).toFixed(1),
    isRipEntry, mood, bellyflop, backflop: E.flat && E.backFlop, flat: E.flat, feetFirst: E.feetFirst, reaction, badge,
    splashSize, space, charred, steam, flopType: E.flopType,
    coach: coachText, springBonus, springGrade, springText: springBonus > 0 ? ('도약 +' + Math.round(springBonus * 100) + '%') : '',
    // v4.7 '0.1초 봐주는 룰' 결과 (보상 없음 / 미발동이면 graceSaved=false, rawErrDeg 그대로 채점)
    graceActive: !!game.grace.active, graceSaved, graceRawDeg: Math.round(rawErrDeg), graceSavedDeg: deg,
    graceRawErrDeg: +rawErrDeg.toFixed(2), graceSavedErrDeg: +E.errDeg.toFixed(2),
    graceRawScore: game.grace.rawScore == null ? null : +game.grace.rawScore.toFixed(3), graceSavedScore: graceSaved ? +score.toFixed(3) : null,
    graceLagSec: game.grace.bestLagSec == null ? null : +game.grace.bestLagSec.toFixed(3),
    // v4.8 잠수 깊이 + 러버덕 튜브
    depthM: +depthM.toFixed(2), entryVy: +entryVy.toFixed(2),
    duckPassed, duckBonus, duckDist: duckPass ? +duckPass.dist.toFixed(2) : null,
    duckX: duckPass ? +duckPass.x.toFixed(2) : null, duckZ: duckPass ? +duckPass.z.toFixed(2) : null,
    // v5.2 최종 점수 클램프(0..10.0) · 러버덕 보너스가 만점 상한에 걸렸는지
    finalScore: +finalScore.toFixed(3), scoreSum: +scoreSum.toFixed(3), duckBonusApplied: +duckBonusApplied.toFixed(3), duckCapped, maxScore: MAX_SCORE,
    // v4.9 기술 인식 · 시그니처 · 올림픽 심판
    trick: trick.performed, signatures: trick.signatures, ddBase: trick.ddBase, ddBonus: trick.ddBonus, dd: trick.dd,
    olympic: olympicRes
  };
  const entryRef = game.entry;
  if (W3D.ok && HOOKS.setDiverMood) HOOKS.setDiverMood(mood, E.flopType, charred);

  createSplash(game.diver.x, game.waterLevel, splashSize, isRipEntry);
  createBubbles(game.diver.x, game.waterLevel, 50); // 거품 많이

  if (W3D.ok && HOOKS.onEntry3D) HOOKS.onEntry3D(splashSize, isRipEntry);

  // v3.1 사운드: 입수 스플래시 4단계 (점수·오차·속도·높이·저속모드 연동)
  const speedK = clamp((Math.abs(game.diver.vy) - 8) / 100, 0, 1);
  const heightK = clamp(game.totalHeightMeters / 850, 0, 1);
  const tier = E.flat ? 'belly' : (E.feetFirst ? (E.tierScore >= 7.0 ? 'clean' : 'normal') : splashTier(E.tierScore, deg));
  if (HOOKS.audioSplash) HOOKS.audioSplash({ tier, speedK, heightK, bellyflop: E.flat, backflop: E.flat && E.backFlop, diffDeg: deg, score: rawScore, splashSize, slow: !!game.slowMotion, steam });
  // 잠시 후 수중 전환 + 기포
  setTimeout(() => {
    if (game.state !== 'finished' || game.entry !== entryRef) return;
    if (HOOKS.audioUnderwater) HOOKS.audioUnderwater(true);
    if (HOOKS.audioBubbles) HOOKS.audioBubbles(1.6);
  }, 140);

  // 결과창은 다이버가 수면 위로 떠올라 표정을 보여줄 때 띄운다
  game.resultTimer = setTimeout(() => {
    if (game.state !== 'finished' || game.entry !== entryRef) return;
    // v4.8: 러버덕 통과 보너스(+1.0점)는 점수에 가산되어 표시된다
    // v5.2: 러버덕 보너스를 더한 뒤에도 최종 점수는 0 ~ 10.0 (만점 상한) — 10.0 완벽 입수 + 통과는 10.0 유지
    // v4.9: 올림픽 심판 모드 ON 이면 큰 점수는 최종 올림픽 총점(3심판 합 × DD) — OFF(기본)는 기존 그대로
    const oly = entryRef.olympic;
    UI.scoreText.innerText = oly ? oly.total.toFixed(2) : finalScore.toFixed(1);
    if (UI.scoreText) UI.scoreText.classList.toggle('olympic', !!oly);
    UI.scoreComment.innerText = comment;
    UI.scoreComment.className = isRipEntry ? "rip" : "";
    UI.scoreComment.classList.toggle('rip', isRipEntry);
    if (UI.scoreReact) { UI.scoreReact.innerText = reaction; UI.scoreReact.className = 'res-react ' + mood; }
    if (UI.resBadge) UI.resBadge.innerText = badge;

    UI.resAngle.innerText = `${deg}°`;
    // v4.8 잠수 깊이 지표 (기존 '최대 수심' 자리를 물리 모델 depthM 으로 대체) + 최고 기록 갱신 표기
    if (UI.resDepth) UI.resDepth.innerText = depthM.toFixed(1) + 'm';
    if (UI.resDepthNew) UI.resDepthNew.classList.add('hidden');
    // v4.8 러버덕 튜브 통과 배지 (v5.2: 만점 상한에 걸리면 상한 문구를 명확히 표시)
    if (UI.resDuck) {
      UI.resDuck.classList.toggle('hidden', !duckPassed);
      UI.resDuck.innerText = duckPassed ? (duckCapped
        ? ('🦆 러버덕 튜브 통과! +' + DUCK.bonus.toFixed(1) + '점 (만점 ' + MAX_SCORE.toFixed(1) + ' 상한)')
        : ('🦆 러버덕 튜브 통과! +' + DUCK.bonus.toFixed(1) + '점')) : '';
    }
    // v4.4 결과 1줄 코칭 + 도약 보너스 배지
    if (UI.resCoach) UI.resCoach.innerText = entryRef.coach || coachFor(E, deg);
    if (UI.resSpring) {
      const sb = entryRef.springBonus || 0;
      UI.resSpring.classList.toggle('hidden', !(sb > 0));
      UI.resSpring.innerText = sb > 0 ? ('🚀 ' + entryRef.springText) : '';
    }
    // v4.7 0.1초 세이프 발동 배지: ✨ 0.1초 세이프 발동! ({rawErr}° → {savedErr}°)
    if (UI.resGrace) {
      UI.resGrace.classList.toggle('hidden', !entryRef.graceSaved);
      UI.resGrace.innerText = entryRef.graceSaved ? ('✨ 0.1초 세이프 발동! (' + entryRef.graceRawDeg + '° → ' + entryRef.graceSavedDeg + '°)') : '';
    }
    // v4.9 수행 기술명(예: 2½ Tuck) + 기술 코드 + 난이도 계수(DD) + 물리 시그니처 배지
    const tk = entryRef.trick;
    if (UI.resTrickCode) UI.resTrickCode.innerText = tk.code;
    if (UI.resTrickName) UI.resTrickName.innerText = tk.name;
    if (UI.resTrickDd) UI.resTrickDd.innerText = entryRef.ddBonus > 0 ? ('DD ' + entryRef.ddBase.toFixed(1) + ' +' + entryRef.ddBonus.toFixed(1) + ' = ' + entryRef.dd.toFixed(1)) : ('DD ' + entryRef.dd.toFixed(1));
    if (UI.resTricks) {
      const sg = entryRef.signatures || {};
      const chips = [];
      if (sg.eagle && sg.eagle.on) chips.push('🦅 이글 브레이크 +' + sg.eagle.bonus.toFixed(1));
      if (sg.poseChain && sg.poseChain.on) chips.push('🔄 자세 체인 ×' + sg.poseChain.transitions + ' +' + sg.poseChain.bonus.toFixed(1));
      if (sg.doublePerfect && sg.doublePerfect.on) chips.push('✨ 더블 퍼펙트 런치 +' + sg.doublePerfect.bonus.toFixed(1));
      UI.resTricks.innerHTML = chips.map(t => '<span class="rt-chip">' + t + '</span>').join('');
      UI.resTricks.classList.toggle('hidden', chips.length === 0);
    }
    // v4.9 ⚖️ 올림픽 5인 심판 점수판 (ON 일 때만)
    if (UI.resOlympic) {
      UI.resOlympic.classList.toggle('hidden', !oly);
      if (oly) {
        if (UI.roJudges) UI.roJudges.innerHTML = oly.judges.map((v, i) => '<span class="ro-judge' + (i === oly.highIdx || i === oly.lowIdx ? ' drop' : '') + '" data-j="' + (i + 1) + '" title="' + (i === oly.highIdx ? '최고점 제외' : (i === oly.lowIdx ? '최저점 제외' : '유효 점수')) + '">' + v.toFixed(1) + '</span>').join('');
        const kept = oly.judges.filter((v, i) => i !== oly.highIdx && i !== oly.lowIdx);
        if (UI.roCalc) UI.roCalc.innerText = '입수 ' + oly.entryScore.toFixed(1) + '점 · (' + kept.map(v => v.toFixed(1)).join(' + ') + ') × DD ' + oly.dd.toFixed(1) + ' =';
        if (UI.roTotal) UI.roTotal.innerText = oly.total.toFixed(2);
        if (UI.roMission) { UI.roMission.innerText = oly.mission.reasonText; UI.roMission.className = 'ro-mission ' + (oly.mission.success ? 'ok' : 'miss'); }
      }
      if (UI.resKicker) UI.resKicker.innerText = oly ? 'OLYMPIC TOTAL · ⚖️' : 'DIVE RESULT';
    }

    UI.scorePanel.classList.remove('hidden');
    UI.btnRestartOverlay.classList.add('hidden');
    // v4.0 최고 기록(점수·마하·회전·링 콤보) + 링 보너스 — 결과 카드 하단 컴팩트 노출
    try {
      const rec = updateRecords({ score: rawScore, mach: game.space.maxMach || 0, spins: game.space.spins || 0, ringCombo: game.rings.best || 0, depth: depthM });
      if (UI.resRecords) UI.resRecords.innerText = recordsText(rec.records) + (rec.newBest.length ? ' 🆕' : '');
      // v4.8: 잠수 깊이 최고 기록 갱신 시 지표 옆에 🆕 최고! 보조 표기
      if (UI.resDepthNew) UI.resDepthNew.classList.toggle('hidden', rec.newBest.indexOf('depth') < 0);
      if (entryRef) { entryRef.depthNew = rec.newBest.indexOf('depth') >= 0; entryRef.newBest = rec.newBest.slice(); }
      if (UI.resBonus) {
        UI.resBonus.classList.toggle('hidden', !(game.rings.total > 0));
        if (UI.resRings) UI.resRings.innerText = game.rings.passed + '/' + game.rings.total;
        if (UI.resRingBonus) UI.resRingBonus.innerText = '+' + game.rings.bonus.toFixed(0);
      }
    } catch (e) {}
    if (space && HOOKS.onSpaceResult) HOOKS.onSpaceResult(mood, E.flopType, isRipEntry);
    if (HOOKS.audioResult) HOOKS.audioResult(mood, isRipEntry, bellyflop);
    // v4.8: 결과 카드 표시와 동시에 올림픽 피니시 리플레이 자동 시작
    if (HOOKS.onResultShown) { try { HOOKS.onResultShown(entryRef); } catch (e) {} }
  }, 2500); // 깊게 들어가므로 딜레이를 줌
}

// v4.8 검증용: 예약된 결과 카드 타이머 취소 (테스트가 결정적 스텝으로 화면을 캡처할 때 사용)
export function cancelResultTimer() { try { if (game.resultTimer) { clearTimeout(game.resultTimer); game.resultTimer = 0; } } catch (e) {} return true; }

export function createWorthingtonJet(x, y) {
  game.delayedEffects.push({
    timer: 10,
    action: () => {
      for (let i = 0; i < 40; i++) {
        game.particles.push({
          x: x + (Math.random() - 0.5) * 15, y: y,
          vx: (Math.random() - 0.5) * 3,
          vy: -(Math.random() * 20 + 15), // 더 높게 솟구침
          life: 1.0, type: 'water', size: Math.random() * 6 + 3,
          color: 'rgba(200, 240, 255, 0.9)',
          z: (Math.random() - 0.5) * 1.2, vz: (Math.random() - 0.5) * 6
        });
      }
    }
  });
}

export function createSplash(x, y, count, isClean) {
  for (let i = 0; i < count; i++) {
    let speed = isClean ? 10 : 30; // 물 튀김 속도 증가
    game.particles.push({
      x: x, y: y,
      vx: (Math.random() - 0.5) * speed,
      vy: -(Math.random() * speed / 2 + 5),
      life: 1.2, type: 'water', size: Math.random() * 5 + 2,
      color: `rgba(180, 230, 255, ${Math.random()})`,
      z: (Math.random() - 0.5) * 2.2, vz: (Math.random() - 0.5) * 18
    });
  }
}

export function createBubbles(x, y, count) {
  for (let i = 0; i < count; i++) {
    game.particles.push({
      x: x + (Math.random() - 0.5) * 30,
      y: y + Math.random() * 80, // 깊게 생성
      vx: (Math.random() - 0.5) * 2,
      vy: -(Math.random() * 3 + 1),
      life: 2.5, type: 'bubble', size: Math.random() * 4 + 1, // 수명 길게
      color: 'rgba(255, 255, 255, 0.5)',
      z: (Math.random() - 0.5) * 2.4, vz: (Math.random() - 0.5) * 4
    });
  }
}

export function updateParticles(dt) {
  for (let i = game.delayedEffects.length - 1; i >= 0; i--) {
    game.delayedEffects[i].timer -= dt;
    if (game.delayedEffects[i].timer <= 0) {
      game.delayedEffects[i].action();
      game.delayedEffects.splice(i, 1);
    }
  }

  for (let i = game.particles.length - 1; i >= 0; i--) {
    let p = game.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= 0.01 * dt;

    if (p.type === 'water') p.vy += P.gravity * dt;
    if (p.vz) { p.z = (p.z || 0) + p.vz * dt; p.vz *= 0.985; }

    if (p.life <= 0) game.particles.splice(i, 1);
  }
}

export function updateHUDText() {
  // v4.9 실시간 트위스트 표시 (낙하 중 반 바퀴 단위가 바뀔 때만 DOM 쓰기)
  if (UI.hudTwistRow && UI.hudTwist) {
    const ht = Math.round((game.diver.twistTotal || 0) / Math.PI);
    const showT = game.state === 'diving' && ht >= 1;
    if (showT !== HUD_D.twistShown) { UI.hudTwistRow.classList.toggle('hidden', !showT); HUD_D.twistShown = showT; }
    if (showT) {
      const txt = (ht % 2 === 0) ? String(ht / 2) : ((Math.floor(ht / 2) || '') + '½');
      if (txt !== HUD_D.twistTxt) { UI.hudTwist.innerText = txt; HUD_D.twistTxt = txt; }
    }
  }
  // v4.8 실시간 잠수 깊이 표시 (수중 하강·부상 중에만 — 예: '깊이 3.4m') · 값이 바뀔 때만 DOM 쓰기
  if (UI.hudDepth && UI.hudDepthRow) {
    const curD = (game.diver.y - game.waterLevel) / P.meterScale;
    const show = game.state === 'finished' && !(game.replay && game.replay.active) && curD > 0.05;
    if (show !== HUD_D.depthShown) { UI.hudDepthRow.classList.toggle('hidden', !show); HUD_D.depthShown = show; }
    if (show) {
      const txt = curD.toFixed(1) + 'm';
      if (txt !== HUD_D.depthTxt) { UI.hudDepth.innerText = txt; HUD_D.depthTxt = txt; }
    }
  }
  if (game.spaceMode) {
    // v4.0 우주 모드 HUD: 압축 고도(100,000m→0m) · 마하 · 열기 게이지
    const h3 = clamp((game.waterLevel - game.diver.y) / P.meterScale, 0, SPACE.simH);
    const altM = spaceAltFromY(h3);
    const mach = spaceMachFromAlt(altM);
    UI.hudAlt.innerText = fmtAltM(altM);
    UI.hudSpd.innerText = `${(Math.abs(game.diver.vy) * 60 / P.meterScale * 3.6).toFixed(0)} km/h`;
    if (UI.hudMach) UI.hudMach.innerText = mach.toFixed(1);
    const heat = clamp(game.space.heat || 0, 0, 1);
    if (UI.hudHeatGauge) UI.hudHeatGauge.style.width = (heat * 100).toFixed(0) + '%';
    if (UI.hudHeatLbl) UI.hudHeatLbl.innerText = heat > 0.7 ? 'EXTREME' : (heat > 0.25 ? 'HOT' : 'COOL');
    if (UI.hudRings) UI.hudRings.innerText = game.rings.passed + '/' + game.rings.total;
    return;
  }
  // 높이
  let alt = Math.max(0, (game.waterLevel - game.diver.y) / P.meterScale);
  UI.hudAlt.innerText = `${alt.toFixed(1)}m`;

  // 속도 (대략적인 km/h 환산)
  let speedKmh = Math.abs(game.diver.vy) * 60 / P.meterScale * 3.6;
  UI.hudSpd.innerText = `${speedKmh.toFixed(1)} km/h`;
  if (UI.hudRings) UI.hudRings.innerText = game.rings.passed + '/' + game.rings.total;
}

// ------------------------------------------------------------------ 입수 자동 슬로우모션 · 스플래쉬 상태
export const SPLASH = {
  armed: true, active: false, entered: false, t: 0, dur: 1.55, rate: SLOW.splashRate,
  camK: 0, x: 0, z: 0, power: 0, trigAlt: 0, splashSize: 0, slowest: 1, triggerCount: 0
};
export function resetSplashSlow() {
  SPLASH.armed = true; SPLASH.active = false; SPLASH.entered = false; SPLASH.t = 0; SPLASH.camK = 0;
  SPLASH.power = 0; SPLASH.slowest = 1;
  game.splashSlow = false; game.splashSlowActive = false;
  if (UI.slowBadge) UI.slowBadge.classList.remove('show');
  if (S.diver && S.diver.parts) S.diver.parts.cur = {};
  if (HOOKS.clearSplash3) HOOKS.clearSplash3();
}
export function updateSlowSplash(rawDt) {
  const sp = SPLASH;
  if (sp.active) {
    sp.t += rawDt;
    sp.slowest = Math.min(sp.slowest, game.timeScale);
    if (sp.t >= sp.dur) sp.active = false;
  }
  if (UI.slowBadge) {
    if (sp.active) UI.slowBadge.classList.add('show');
    else UI.slowBadge.classList.remove('show');
  }
  const camTarget = (sp.active && !game.surfacing) ? 1 : 0;
  sp.camK = damp(sp.camK, camTarget, sp.active ? 3.4 : 2.2, rawDt);
  if (sp.camK < 0.001) sp.camK = 0;
  game.splashSlow = sp.active;
  game.splashSlowActive = sp.active;
}

// ------------------------------------------------------------------ 좌표 변환: 물리(px) ↔ 3D(m)
export function pxToWX(px) { return (px - game.board.x) / P.meterScale; }
export function pxToWY(py) { return (game.waterLevel - py) / P.meterScale; }
export function diverVisY() {
  if (game.state === 'ready') return game.totalHeightMeters + 0.99;
  // v4.4 제자리 점프: 보드 끝에서 무릎 굽힐 때 내려앉고, 탭하면 탄성으로 살짝 튀어오른다
  if (game.state === 'spring') { const sp = game.spring; return game.totalHeightMeters + 0.99 + (sp ? (sp.dip + sp.kick * 0.16) : 0); }
  let y = pxToWY(game.diver.y);
  if (game.state === 'diving') y += lerp(-1.51, 0, smoothstep(0, 12, game.diveClock));
  return y;
}

// 부력 상승(수면 리액션) 전환
export function startSurfacing() {
  game.surfacing = true;
  game.surfT0 = game.finishT;
  game.surfFromY = game.diver.y;
  game.surfFromAngle = game.diver.angle;
  game.surfDur = 0.55;
  game.surfK = 0;
  game.diver.vx = 0; game.diver.vy = 0; game.diver.angularVel = 0;
  SPLASH.active = false; SPLASH.camK = 0;
  if (UI.slowBadge) UI.slowBadge.classList.remove('show');
  if (HOOKS.onSurface) HOOKS.onSurface();
  if (HOOKS.audioUnderwater) HOOKS.audioUnderwater(false);
  if (HOOKS.audioSurface) HOOKS.audioSurface();
}

// ------------------------------------------------------------------ v4.9 🌪️ 트위스트 · 기술 · 올림픽 검증 핸들
export function addTwistKick(units) {
  if (game.state !== 'diving') return 0;
  const dv = game.diver;
  const u = +units || 0;
  dv.twistVel = clamp((dv.twistVel || 0) + u * TWIST.kickVel, -TWIST.maxVel, TWIST.maxVel);
  return +dv.twistVel.toFixed(4);
}
export function setTwistVel(v) { const dv = game.diver; dv.twistVel = clamp(+v || 0, -TWIST.maxVel, TWIST.maxVel); return +dv.twistVel.toFixed(4); }
export function twistInfo() {
  const dv = game.diver;
  const total = dv.twistTotal || 0;
  return {
    angle: +(dv.twist || 0).toFixed(4), rev: +((dv.twist || 0) / (Math.PI * 2)).toFixed(3), totalRev: +(total / (Math.PI * 2)).toFixed(3),
    halfTwists: Math.round(total / Math.PI), vel: +(dv.twistVel || 0).toFixed(4), maxVel: TWIST.maxVel, decay: TWIST.decay, stepPx: TWIST.stepPx, kickVel: TWIST.kickVel
  };
}
export function trickInfo() {
  const e = game.entry;
  if (game.state === 'finished' && e && e.trick) {
    return { live: false, performed: e.trick, signatures: e.signatures, ddBase: e.ddBase, ddBonus: e.ddBonus, dd: e.dd, tracker: trackerInfo() };
  }
  const dv = game.diver;
  return {
    live: true, halfSomers: Math.round((dv.spinTotal || 0) / Math.PI), halfTwists: Math.round((dv.twistTotal || 0) / Math.PI),
    spinTotal: +(dv.spinTotal || 0).toFixed(3), tracker: trackerInfo()
  };
}
export function contractInfo() {
  const e = game.entry;
  return {
    active: !!game.olympic, olympic: !!game.olympic, selectedDir: game.diveDir || 'F',
    contract: game.contract || null,
    evaluated: e && e.olympic ? { mission: e.olympic.mission, olympic: e.olympic } : null
  };
}
export function setDiveDirPhysics(k) {
  const D = DIRS[k] ? k : 'F';
  game.diveDir = D;
  if (game.state === 'ready') { game.diver.dirKey = D; game.diver.diveYaw = DIRS[D].facing; }
  return D;
}
export function setOlympicPhysics(on) { game.olympic = !!on; return game.olympic; }

