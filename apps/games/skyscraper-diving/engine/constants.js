/* ============================================================================
   스카이스크래퍼 다이빙 v5.2 — constants.js
   수학 헬퍼 · 물리 상수(P) · 랜드마크 메타(LMS) · 구름 층 고도 · 그래픽 키 · 저속모드 정책
   ============================================================================ */

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : (v > b ? b : v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const rand = (a, b) => a + Math.random() * (b - a);
export function rng(seed) { let s = seed >>> 0; return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
export function makeCanvas(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; }

// ------------------------------------------------------------------ Physics Constants (v1 원본 그대로)
export const P = {
  gravity: 0.25,          // 중력 (약간 증가)
  meterScale: 20,         // 1m = 20px (850m 표현을 위해 축소)
  airFrictionH: 0.995,    // 수평 공기 저항
  airFrictionV: 0.998,    // 수직 공기 저항 (종단 속도 시뮬레이션용)

  // 수중 물리 (개선됨)
  waterEntryDrag: 0.96,   // 입수 직후 감속 (높을수록 덜 감속 = 더 깊이 들어감)
  waterDragBase: 0.92,    // 기본 수중 저항
  buoyancy: 0.08,         // 부력 (떠오르는 힘)

  moiLayout: 250,
  moiTuck: 50,
  tuckSpeed: 0.15,

  // v2.1 회전 조작감 파라미터 (핵심 낙하·수중 물리/점수 공식은 원본 유지)
  tuckIn: 0.10,        // 꾹 누름 초반(탭 구간) 수축 반응
  tuckInFast: 0.24,    // 탭 구간(200ms)을 넘겨 꾹 누르면 빠르게 TUCK
  tuckOut: 0.10,       // 떼면 LAYOUT 이완(펴짐) 반응
  tapWindow: 12,       // 프레임 단위(60fps 기준 ≈200ms) 이내면 탭
  tapKick: 0.020,      // 탭 릴리스 미세 회전 킥 (각속도 펄스)
  tapDamp: 0.90,       // 탭 펄스 감쇠(프레임당)
  tapDampFrames: 30,   // 탭 펄스 감쇠 유지 프레임
  releaseDamp: 0.978,  // 떼었을 때 회전 관성 감쇠(프레임당)
  holdTorque: 0.05,    // 웅크릴 때 회전 모멘텀 보정 비율
  tuckSpinMax: 1.05    // TUCK 최대 각속도(rad/frame)
};

// ------------------------------------------------------------------ v3.1 저속모드(슬로우모션) 정책
// 기본 ON. 0.2배는 850m에서 60초 넘게 걸려 답답했으므로 0.35배(약 2.9배 여유 시간)로 조정.
// 에어 드래그도 dt 스케일로 바꿔 저속모드에서도 궤적·종단속도가 정상 모드와 같게 유지된다(진짜 시간 확대).
export const SLOW = {
  defaultOn: true,
  scale: 0.35,          // 기본 저속 시간 배율
  splashScale: 0.55,    // 저속모드 중 'SLOW SPLASH' 입수 슬로우 추가 배율 (0.28*0.55≈0.154)
  splashRate: 0.28      // 정상 모드에서의 입수 슬로우 배율
};

// ------------------------------------------------------------------ 5종 랜드마크 (실제 높이 그대로 같은 씬에 항상 서 있음)
export const LMS = [
  { key: 'platform', name: '올림픽 다이빙대', h: 10, x: 30, z: -32, yaw: -1.87, tick: 4 },
  { key: 'statue', name: '자유의 여신상', h: 93, x: 35, z: -156, yaw: -0.21, tick: 9 },
  { key: 'eiffel', name: '에펠탑', h: 300, x: 333, z: -335, yaw: 0.52, tick: 16 },
  // v4.3 2단계: 롯데월드타워 x 209 → 300 (+91m) — 10m 기본 시점에서 여신상(NDC −0.46~−0.25) 뒤에 완전히 먹히지 않고 바로 오른쪽에 서도록 최소 이동
  { key: 'lotte', name: '롯데월드타워', h: 555, x: 300, z: -865, yaw: 0.62, tick: 22 },
  { key: 'burj', name: '부르즈 할리파', h: 828, x: 734, z: -1122, yaw: 0.40, tick: 30 }
];

// ------------------------------------------------------------------ v3.0 구름 층 (낙하 중 실제로 뚫고 지나가는 고도)
export const CLOUD_LAYERS = [
  { y: 150, h: 24, n: 13, seed: 9101 },
  { y: 320, h: 27, n: 13, seed: 9102 },
  { y: 500, h: 30, n: 14, seed: 9103 },
  { y: 660, h: 30, n: 12, seed: 9104 }
];

// 수영장(원형 개방) 월드 중심·반지름 — 물 셰이더/수영장 바닥/레인과 공유
export const POOL = { cx: 20, cz: 0, r: 30, floorY: -13.45, maxDepthM: 13.0 };

// 사운드/음소거 저장 키
export const SOUND_STORE_KEY = 'skyscraper-diving-sound-v1';
export const GFX_STORE_KEY = 'skyscraper-diving-gfx-v1';
export const SPACE_UNLOCK_KEY = 'skyscraper-diving-space-unlocked-v1';
export const RECORDS_KEY = 'skyscraper-diving-records-v1';
export const TOD_STORE_KEY = 'skyscraper-diving-tod-v1';   // v4.4 시간대(낮·노을·야경) 저장 키
export const BGM_STORE_KEY = 'skyscraper-diving-bgm-v1';   // v4.5 배경음악(🎵 음악) ON/OFF 저장 키
export const OLYMPIC_STORE_KEY = 'skyscraper-diving-olympic-v1';   // v4.9 올림픽 심판 모드 ON/OFF 저장 키 (기본 OFF)
export const APP_VERSION = 'v5.2';

// ------------------------------------------------------------------ v4.5 배경음악 4종 (심리스 무한 루프 · 시간대/우주 자동 전환 · SFX 자동 덕킹)
// 각 곡은 앞뒤 무음 제거 + 4초 등전력 크로스페이드 루프 편곡(96kbps stereo 44.1kHz MP3, 곡당 ~0.8MB).
// levels: 대기(타이틀) 0.38 · 낙하/제자리 점프/재진입 0.22 · 입수 직후 1.2초 0.14 · 결과 화면 0.35
export const BGM = {
  tracks: { day: 'bgm-day.mp3', sunset: 'bgm-sunset.mp3', night: 'bgm-night.mp3', space: 'bgm-space.mp3' },
  keys: ['day', 'sunset', 'night', 'space'],
  crossfade: 1.2,          // 트랙 전환 크로스페이드(초)
  entryDuckSec: 1.2,       // 입수 직후 추가 덕킹 유지(초)
  levels: { title: 0.38, dive: 0.22, entry: 0.14, result: 0.35, replay: 0.18 },   // v4.8: 리플레이 중 BGM 추가 덕킹(0.18)
  prefetchDelayMs: 700     // 현재 시간대 곡을 먼저 로드한 뒤 나머지 3곡 idle 프리로드 지연
};

// ------------------------------------------------------------------ v4.8 잠수 깊이(depthM) 물리 모델
// 입수각 오차(유효 오차) · 입수 속도(낙하 높이) · 포즈(유선형 armSpread vs 대자) 로 최대 잠수 깊이(m)를 계산한다.
//   depthM = k · (v / vRef)^exp · q(입수각) · poseK(포즈)
//   · 10m 완벽 수직 ≈ 4.2m · 100m ≈ 6.7m · 300m ≈ 8.4m · 850m ≈ 10.3m · 우주(100km) ≈ 11.3m
//   · 10m 배치기(90°) ≈ 0.6m · 발부터 수직 ≈ 1.8m · 대자(armSpread=1) 완벽 수직 ≈ 2.8m
//   · 실제 물리(수영장 최대 수심 POOL.maxDepthM=13m) 안에서 끝난다.
// exp = 0.49: v 는 10m 낙하에서 34 m/s(게임 스케일), 850m 에서 213 m/s → 수중 저항 감속으로 깊이 증가가 완만해진다.
export const DEPTH = {
  k: 4.2, vRef: 34.0, exp: 0.49,
  min: 0.35, max: 13.0,
  qFlatNear: 0.34, qFlatFar: 0.14,      // 40° 부근 → 88° 수평
  qFeet: 0.42, qFeetExp: 1.6,
  qHeadExp: 2.0,                        // cos(errDeg)^2.0
  armK: 0.34,                           // armSpread 1(대자) → 깊이 ×(1−0.34)
  poseK: 0.06,                          // TUCK 웅크림 → 깊이 ×(1+0.06·pose)
  // 수중 하강 시간(게임 dt 단위): T = clamp(T0 + T1·depthM, Tmin, Tmax)
  T0: 8.0, T1: 1.05, Tmin: 10.0, Tmax: 22.0
};

// ------------------------------------------------------------------ v4.8 물 위 러버덕 튜브 (Rubber Duck Ring)
// 수영장 수면에 떠 있는 노란 튜브. 매 판 기본 수평 점프 착수점 근처에 살짝 랜덤 배치 + 느리게 표류.
// 입수 순간 튜브 중심 반경 catchR 안으로 들어오면 통과(+DUCK! · +1.0점 · 꽥꽥 사운드) 후 허리에 끼어 함께 잠수·부상.
export const DUCK = {
  ringR: 0.62, tubeR: 0.17, catchR: 0.8,
  bonus: 1.0,
  jitterX: 0.25, jitterZ: 0.15,          // 판마다 기준점 랜덤 오프셋(m)
  driftX: 0.45, driftZ: 0.15,            // 느린 표류 진폭(m)
  driftWX: 0.38, driftWZ: 0.27,          // 표류 각속도(rad/s)
  floatY: 0.10, bobAmp: 0.045, bobW: 1.9,
  waistY: 0.08,                          // riding 시 허리(골반 기준) 오프셋
  toast: '+DUCK! 🦆 러버덕 튜브 통과! +1.0점'
};

// ------------------------------------------------------------------ v4.8 올림픽 피니시 리플레이 (REPLAY · 0.35×)
// 낙하 중 매 프레임 고정 크기 타입드 배열(링버퍼)에 다이버 상태를 샘플링해 마지막 구간을 보관하고,
// 결과 카드와 함께 수면 옆 중계 카메라(측면 로우 앵글)로 0.35배속 자동 1회 재생 후 종료한다(v5.1.1: 자동 루프 제거).
export const REPLAY = {
  ring: 512,             // 링버퍼 슬롯 수 (60fps 기준 8.5초 · 120fps 기준 4.3초)
  rate: 0.35,            // 재생 배속 (0.35×)
  preSec: 2.0,           // 입수 직전까지 되감는 최대 시간(실시간 초)
  postSec: 0.9,          // 입수 후 수중 잠수 초기까지 보여주는 시간(실시간 초)
  maxAirY: 24,           // 공중 리플레이 시작 상한 고도(m) — 큰 높이에서도 마지막 입수 구간만 보여준다
  camFov: 50,
  badge: 'REPLAY · 0.35×'
};

// ------------------------------------------------------------------ v4.4/v4.6 제자리 점프(스프링보드 반동 타이밍) 상수
// DIVE! 후 2회 펌프 → 발사. v4.6: 한 펌프에서 바늘이 최대 10회 왕복(왕복 1회 1.15초 × 10 = 11.5초)까지 기다린다.
// 바늘은 0→1→0 왕복(피크 1.0 = 보드가 가장 휘었다가 튕겨 나오는 순간)이며 골드 스윗스팟(center)에서 탭하면 발동.
//  · PERFECT(±perfect) : 점프 높이 +35%  · GOOD(±good) : +15%  · MISS/타임아웃 : +0% (기존 도약과 동일)
// 2회 모두 PERFECT → +35%, MISS 없이 PERFECT/GOOD 조합 → +15%, 그 외(MISS 포함) → +0%.
// v4.6: 스프링 진입 직후 guard(0.22초) 동안의 입력은 무시 — DIVE! 탭 직후 유령 클릭/더블탭으로 1회차가 바로 MISS 되지 않도록.
export const SPRING = {
  stages: 2,
  roundDur: 1.15,              // 바늘 한 왕복(0→1→0) 시간(초, 실시간 기준)
  roundTrips: 10,              // 한 펌프당 최대 왕복 수
  stageDur: 1.15 * 10,         // 한 펌프 최대 시간 = 11.5초 (10회 왕복) — 두 번 맞추면 기다리지 않고 바로 도약
  guard: 0.22,                 // 스프링 진입 직후 입력 가드(초)
  center: 0.86,                // 스윗스팟 중심 (0..1)
  perfect: 0.065,              // PERFECT 판정 폭 (±)
  good: 0.14,                  // GOOD 판정 폭 (±)
  bonus: { perfect: 0.35, good: 0.15, miss: 0 },
  label: { perfect: 'PERFECT!', good: 'GOOD!', miss: 'MISS' },
  hint: '골드 존에서 화면을 탭!'
};

// ------------------------------------------------------------------ v4.6 좌우 스와이프 = 팔 벌리기/모으기 (각운동량 보존 L = I·ω)
// 기본 armSpread=0(양팔을 몸에 딱 붙인 유선형, I ×1.0 → 기존 각속도 그대로).
// 오른쪽 스와이프로 armSpread→1(대자 모양, I ×2.6 → 같은 L 에서 각속도 1/2.6 ≈ 0.385배로 감속), 왼쪽 스와이프로 다시 0(복구).
export const ARM = {
  moiMax: 2.6,          // armSpread 1.0 일 때 관성모멘트 배율
  swipePx: 120,         // armSpread 0→1 전체에 해당하는 수평 드래그 거리(px)
  swipeThresh: 14,      // 좌우 스와이프로 판정하는 최소 수평 이동(px)
  tapMove: 12,          // 이 미만 이동은 탭(짧게)/꾹 누르기(TUCK)
  tuckFold: 6.0,        // TUCK(꾹 누르기) 중 팔을 몸 쪽으로 접는 속도(1/s)
  spreadDeg: 88,        // 시각적 팔 벌림 각도(머리 위 유선형 → 몸 옆 수평)
  // v4.7: pointermove 는 목표값만 기록 — physics 가 실시간(1-exp(-k·rawDt))으로 부드럽게 추종해 ω=L/I 급변(pop) 제거
  followK: 25,          // 목표 추종 속도(1/s, 실시간 기준 · τ=40ms)
  followSnap: 0.0004,   // 목표에 이만큼 가까우면 스냅
  targetEps: 0.0008,    // 스와이프 중 목표 변화 무시 임계값(지터 0)
  barEps: 0.005         // 미니 바 DOM 갱신 임계값(변화 0.005 이상일 때만)
};

// ------------------------------------------------------------------ v4.7 '0.1초 봐주는 룰' (제자리 점프 2×PERFECT 보상)
// 2회 모두 PERFECT(도약 +35%)로 출발하면 낙하 중 최근 0.10초(게임 시간) 링버퍼를 기록해 두었다가,
// 수면에 닿는 순간 '현재 각도 오차' vs '직전 0.10초 안에서 가장 좋았던 각도 오차' 중 더 좋은 쪽으로 채점한다.
// 시간 단위: physics 의 게임 시간은 dt(=timeScale) 누적이라 60fps 정상 속도에서 1단위 = 1/60초 → 0.10초 = 6.0 단위.
// 저속모드(0.35×)에서도 같은 게임 시간 창(프레임 수 0.35배 → 실시간 약 0.29초)이라 낙하 거리 기준으로 공정하다.
export const GRACE = {
  windowSec: 0.10,      // 세이프 윈도우(게임 시간, 초)
  windowUnits: 6.0,     // 같은 값의 dt 단위(0.10 × 60)
  ring: 64,             // 낙하 중 입수각 오차 링버퍼 크기
  badge: '✨ 0.1초 세이프 ON'
};

// ------------------------------------------------------------------ v4.9 🌪️ 트위스트 (세로축 나사 회전 · 수직 스와이프)
// 기존 좌우 스와이프(팔 벌리기 armSpread) · 탭/홀드(가로축 공중제비 rot) 와 겹치지 않게 '수직 우세' 스와이프로 분리한다.
//  · pointermove 는 |ty| ≥ swipeThresh && |ty| > |tx| * verticalRatio 일 때만 twist 모드로 전환(좌우는 기존 |tx| ≥ 14 && |tx| > |ty|).
//  · 수직 이동 stepPx(48px)마다 반 바퀴(½ Twist) 킥: twistVel += kickVel(0.11 rad/dt) → 게임 dt 로 decay(0.97^dt) 하며 감쇠.
//    실측: 킥 1회(48px) ≈ 0.5바퀴(10m 0.50 · 100m 0.57) — 96px 스와이프 ≈ 1 Twist.
//  · twistVel 은 반드시 게임 dt 로만 진행(객체 할당 0 · DOM 쓰기 0) → 리플레이 링버퍼에 그대로 기록된다.
export const TWIST = {
  swipeThresh: 16,       // 트위스트 스와이프로 인정하는 최소 수직 이동(px)
  verticalRatio: 1.35,   // |ty| > 1.35·|tx| 여야 수직 우세(좌우 스와이프와 각도 히스테리시스 분리)
  stepPx: 48,            // 수직 48px = 반 바퀴(½ Twist) 킥 1회
  kickVel: 0.11,         // 킥 1회가 더하는 twistVel (rad / 게임 dt 단위)
  decay: 0.97,           // 게임 dt 단위 감쇠 계수
  maxVel: 0.55,          // 최대 twistVel (약 4.4바퀴/초 · 게임 시간)
  residualPx: 14,        // 손을 뗄 때 남은 수직 이동이 이 이상이면 비례 킥
  tuckKeepFrames: 12     // 누름이 이 프레임(P.tapWindow)을 넘긴 뒤의 수직 스와이프는 TUCK 자세를 유지한 채 트위스트
};

// ------------------------------------------------------------------ v4.9 물리 시그니처 3종 (이글 브레이크 · 자세 체인 · 더블 퍼펙트 런치)
export const EAGLE = {
  fastVel: 0.55,         // '고속 회전' 기준 각속도(|angularVel|, rad / 게임 dt)
  spreadMin: 0.7,        // 오른쪽 스와이프 팔 벌리기(armSpread) ≥ 0.7
  brakeRatio: 0.5,       // 급제동: 각속도가 고속 피크의 50% 이하로 떨어져야 함
  measure: 24,           // 급제동 측정 창(게임 dt 단위)
  recent: 24,            // 고속 회전 직후여야 인정하는 창(게임 dt 단위)
  cleanDeg: 25,          // 깔끔한 입수: 입수각 오차 ≤ 25°
  ddBonus: 0.2
};
export const POSE_CHAIN = {
  tuckMin: 0.66,         // poseFactor ≥ 0.66 → Tuck (C)
  straightMax: 0.30,     // poseFactor ≤ 0.30 → Straight (A) · 그 사이 Pike (B)
  minHold: 0.12,         // 자세 전환을 '의미 있게' 인정하는 최소 유지 시간(실시간 초)
  transitions: 2,        // 자세 전환 2회 이상 → 자세 체인 발동
  ddBonus: 0.2
};
export const DOUBLE_PERFECT = { ddBonus: 0.2 };

// ------------------------------------------------------------------ v4.9 ⚖️ 올림픽 5인 심판 채점 · 지정 기술 챌린지 (기본 OFF)
//  · 심판 5명: base(0~10) + offsets → 0.5점 단위로 반올림 · 최고 1명 + 최저 1명 제외(취소선) · 남은 3명 합 × DD = 최종 총점
//  · 지정 기술(Contract) 불일치 시 감점(judge base −missPenalty) + 감점 사유 표시
export const OLYMPIC = {
  defaultOn: false,
  judgeOffsets: [-0.5, 0.0, 0.5, -0.25, 0.25],
  judgeStep: 0.5,
  missPenalty: 0.8,
  judges: 5, keep: 3
};
export const TRICKS = {
  tuckMin: 0.62,         // 회전각 가중 평균 poseFactor ≥ 0.62 → Tuck (C) (회전이 없으면 시간 평균)
  straightMax: 0.33      // ≤ 0.33 → Straight (A) · 그 사이 Pike (B)
};

// ------------------------------------------------------------------ v4.0 히든 우주 모드 (카르만 라인 100km → 재진입 → 성층권 → 도심 → 0m)
// 시뮬레이션 낙하 높이 1,500m(3D 미터 그대로 사용) = 표시 고도 100,000m(100km)에서 0m까지 압축 매핑.
// 기본(정상) 약 10.1초 · 저속모드(0.35×) 약 28.9초 — 답답하지 않은 낙하 템포.
export const SPACE = {
  simH: 1500,
  displayTop: 100000,
  // [시뮬레이션 3D y(m), 표시 고도(m)] — 오름차순
  altAnchors: [[0, 0], [860, 12000], [1100, 40000], [1410, 75000], [1500, 100000]],
  // [표시 고도(m), 마하] — 오름차순. 하강 시 0 → 5.4 피크 → 1.0(소닉붐) → 감속
  machAnchors: [[0, 0.25], [6000, 0.50], [12000, 0.80], [13200, 0.95], [14000, 1.05], [20000, 2.00], [30000, 3.20], [40000, 4.40], [50000, 5.20], [64000, 5.40], [75000, 4.00], [84000, 2.60], [92000, 1.20], [100000, 0.0]]
};
function piecewise(anchors, x) {
  const n = anchors.length;
  if (x <= anchors[0][0]) return anchors[0][1];
  if (x >= anchors[n - 1][0]) return anchors[n - 1][1];
  for (let i = 0; i < n - 1; i++) {
    const a = anchors[i], b = anchors[i + 1];
    if (x >= a[0] && x <= b[0]) { const t = (x - a[0]) / Math.max(1e-9, b[0] - a[0]); return a[1] + (b[1] - a[1]) * t; }
  }
  return anchors[n - 1][1];
}
export function spaceAltFromY(y) { return clamp(piecewise(SPACE.altAnchors, y), 0, SPACE.displayTop); }
export function spaceMachFromAlt(a) { return piecewise(SPACE.machAnchors, a); }
// 고도 구간 가중치 — space(우주) / reentry(재진입) / strato(성층권) / atmo(대류권·도심). 합 = 1
export function spaceZones(a) {
  const wSpace = smoothstep(72000, 78000, a);
  const wReentry = (1 - smoothstep(72000, 78000, a)) * smoothstep(36000, 43000, a);
  const wStrato = smoothstep(11500, 14000, a) * (1 - smoothstep(36000, 42000, a));
  const wAtmo = 1 - smoothstep(11500, 14000, a);
  const sum = Math.max(1e-6, wSpace + wReentry + wStrato + wAtmo);
  return { wSpace: wSpace / sum, wReentry: wReentry / sum, wStrato: wStrato / sum, wAtmo: wAtmo / sum };
}
export function fmtAltM(a) {
  const v = Math.round(Math.max(0, a));
  return v.toLocaleString('en-US') + 'm';
}

// ------------------------------------------------------------------ v5.2 공기 저항 물리 계수 (자세·수평도·팔 벌림·스핀 연동)
//  · 기본(수직 유선형 LAYOUT · 팔 모음 · 스핀 없음) 배율 = 1.0 — 기존 낙하 궤적·템포 그대로.
//  · 감속(스카이다이빙 브레이크): 배/등이 지면을 향한 수평 자세(|sin angle|→1) + 팔 벌림(armSpread→1) → 단면적↑ → 배율 최대 3.0
//    (수평만으로 2.0 · 수평+팔 벌림 3.0 · 수직+팔 벌림 1.45). 종단속도가 낮아져 실제 낙하 속도가 눈에 띄게 줄어든다.
//  · 가속(유선형·TUCK·스핀): TUCK(poseFactor→1) ×0.5 · TUCK 시 수평 의존 80% 완화(구형 단면) · 고속 스핀(|angularVel|≥spinRef) ×0.55
//    → 배율 최소 약 0.31 — 낙하 속도가 빨라진다.
//  · 우주 모드: 압축 고도(100km)에 따른 공기 밀도 계수 rho(0..1)를 곱해 저밀도·진공 구간에서는 새 저항 변조가 자연스럽게 사라진다.
export const AIRDRAG = {
  horizGain: 1.0,        // 수평도(|sin angle|) 1 → 저항 배율 +1.0
  armGain: 0.45,         // 팔 벌림 기본 항 (수평일 때 armGain + (1−armGain)·1 = +1.0)
  tuckGain: 0.5,         // TUCK 자세 → 저항 ×(1 − 0.5) = ×0.5
  tuckSym: 0.8,          // TUCK 시 수평 의존 80% 완화 (공 모양에 가까운 단면)
  spinGain: 0.45,        // 고속 스핀 → 저항 ×(1 − 0.45) = ×0.55
  spinRef: 0.9,          // spinK=1 이 되는 각속도(rad / 게임 dt) — 일반 TUCK 회전(≈1.05)이면 포화
  minMul: 0.28,          // dragLevel 정규화 하한 (TUCK+스핀 최소 배율 부근)
  maxMul: 3.0,           // dragLevel 정규화 상한 (수평+팔 벌림)
  // 우주 모드 표시 고도(m) → 공기 밀도 계수 rho (1=해수면, 0=진공) 오름차순
  rhoAnchors: [[0, 1.0], [12000, 0.62], [20000, 0.28], [36000, 0.08], [50000, 0.03], [75000, 0.008], [100000, 0.0005]]
};
export function airDensityAtAlt(alt) {
  const A = AIRDRAG.rhoAnchors;
  if (alt <= A[0][0]) return A[0][1];
  const n = A.length;
  if (alt >= A[n - 1][0]) return A[n - 1][1];
  for (let i = 0; i < n - 1; i++) {
    const a = A[i], b = A[i + 1];
    if (alt >= a[0] && alt <= b[0]) { const t = (alt - a[0]) / Math.max(1e-9, b[0] - a[0]); return clamp(a[1] + (b[1] - a[1]) * t, 0, 1); }
  }
  return A[n - 1][1];
}
