/* ============================================================================
   스카이스크래퍼 다이빙 v3.1 — constants.js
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
  { key: 'lotte', name: '롯데월드타워', h: 555, x: 209, z: -865, yaw: 0.62, tick: 22 },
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
export const APP_VERSION = 'v3.1';
