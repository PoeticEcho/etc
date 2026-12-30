/* ============================================================================
   스카이스크래퍼 다이빙 v3.0 — state.js
   모듈 간에 공유하는 단일 런타임 상태 저장소 (모든 모듈이 같은 객체 참조)
   ============================================================================ */

// 3D 씬 자원 보관 (텍스처·재질·스플래시·구름·랜드마크 등)
export const S = {};

// 실시간 그래픽 스위치 대상 레지스트리
export const FX = { normal: [], env: [], ao: [], rough: [] };

// 공유 셰이더 유니폼
export const SHARED = {
  uNoiseK: { value: 1 }, uRoughK: { value: 1 }, uAO: { value: 1 }, uRimK: { value: 1 }, uNoiseTex: { value: null },
  uSkyBot: { value: null }, uSkyMid: { value: null }, uSkyTop: { value: null }
};

// 3D 상태 플래그
export const W3D = { ok: false, under: false, worldH: -1, style: '', reason: '', lost: false, restored: 0 };

// 품질 등급
export const Q = { tier: 'high', software: false, mobile: false, shadowSize: 2048, dprCap: 2, rendererStr: '' };

// 색 팔레트 (boot 후 THREE.Color로 채움)
export const C = {};

// 카메라 상태
export const CAM = { x: 0, y: 0, z: 14, lx: 0, ly: 0, lz: 0, fov: 55, shake: 0, init: false, freeze: null };

// 렌더러/씬/카메라/조명 등 핵심 참조 (main.js boot3D에서 채움)
export const RT = {
  renderer: null, scene: null, camera: null,
  dirLight: null, dirLightNS: null, hemiLight: null, rimLight: null, sunTarget: null,
  towerGroup: null, skyMesh: null, skyUni: null, waterMesh: null,
  SUN_DIR: null, V3: { a: null, b: null }, lastFov: 55, _dbSize: null
};

// DOM UI 참조 (main.js에서 채움)
export const UI = {};

// 모듈 간 콜백 훅 (main.js에서 연결)
export const HOOKS = {};
