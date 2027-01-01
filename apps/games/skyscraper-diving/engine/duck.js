/* ============================================================================
   스카이스크래퍼 다이빙 v4.8 — duck.js
   물 위 3D 러버덕 튜브 (Rubber Duck Ring)
     · 수영장 수면(y=0)에 떠 있는 노란 튜브 + 러버덕 머리(부리·눈·꼬리)
     · 판마다 기본 수평 점프 착수점 근처에 살짝 랜덤 배치(jitter) + 아주 느린 표류(drift)
     · 입수 지점이 튜브 중심 반경 catchR 안이면 통과: +DUCK! 토스트 · +1.0점 · 꽥꽥 사운드
       → 그 순간부터 튜브가 다이버 허리에 끼어 함께 잠수·부상한다(riding)
   ============================================================================ */
import { clamp, lerp, TAU, P, POOL, DUCK, SPACE } from './constants.js';
import { S, RT, HOOKS, UI } from './state.js';
import { game, pxToWX } from './physics.js';

const R = DUCK.ringR, TR = DUCK.tubeR;
export const DUCK_ST = {
  built: false, group: null, spin: null,
  x: 0, z: 0, baseX: 0, baseZ: 0, y: DUCK.floatY,
  phX: 0, phZ: 0, t: 0,
  riding: false, caught: false, visible: true,
  catches: 0, lastEntry: null, lastPred: 0
};

// ------------------------------------------------------------------ 3D 메시
export function buildDuck() {
  if (!RT.scene || !window.THREE) return;
  const g = new THREE.Group(); g.name = 'rubberDuckRing';
  const spin = new THREE.Group(); g.add(spin);
  const yellow = new THREE.MeshStandardMaterial({ color: 0xffcf1a, roughness: 0.34, metalness: 0.0, emissive: 0x4a3400, emissiveIntensity: 0.30, envMapIntensity: 0.8 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xff8b1a, roughness: 0.42, metalness: 0.0, emissive: 0x5a2400, emissiveIntensity: 0.30, envMapIntensity: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x14100c, roughness: 0.22, metalness: 0.0 });
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.30, metalness: 0.0, emissive: 0x333333, emissiveIntensity: 0.2 });
  const mk = (geo, mat, parent) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false; parent.add(m); return m; };

  // 노란 튜브 (도넛) — XZ 평면에 눕힌다 (축 = Y)
  const torus = mk(new THREE.TorusGeometry(R, TR, 16, 44), yellow, spin);
  torus.rotation.x = Math.PI / 2;
  // 튜브 장식: 흰색 얇은 밴드 3개 (수영용 링 느낌)
  for (let i = 0; i < 3; i++) {
    const band = mk(new THREE.TorusGeometry(R, TR * 1.02, 8, 40, 0.36), white, spin);
    band.rotation.x = Math.PI / 2;
    band.rotation.z = i * TAU / 3 + 0.5;
  }
  // 러버덕 머리 (튜브 +X 쪽 위에 얹힘) — 크기는 링 반지름 R 에 비례
  const K = R / 0.62;                                   // 기준 링(R=0.62) 대비 배율
  const head = mk(new THREE.SphereGeometry(0.26 * K, 20, 16), yellow, spin);
  head.position.set(R * 0.98, 0.34 * K, 0); head.scale.set(1.06, 1.0, 0.95);
  // 부리 (주황 원뿔 → +X)
  const beak = mk(new THREE.ConeGeometry(0.095 * K, 0.22 * K, 12), orange, spin);
  beak.position.set(R * 0.98 + 0.30 * K, 0.30 * K, 0); beak.rotation.z = -Math.PI / 2;
  const beakLow = mk(new THREE.SphereGeometry(0.072 * K, 10, 8), orange, spin);
  beakLow.position.set(R * 0.98 + 0.20 * K, 0.235 * K, 0); beakLow.scale.set(1.25, 0.5, 0.9);
  // 눈 (검은 구슬 + 흰 하이라이트)
  for (const s of [-1, 1]) {
    const eye = mk(new THREE.SphereGeometry(0.046 * K, 10, 8), dark, spin);
    eye.position.set(R * 0.98 + 0.11 * K, 0.435 * K, s * 0.125 * K);
    const hl = mk(new THREE.SphereGeometry(0.016 * K, 8, 6), white, spin);
    hl.position.set(R * 0.98 + 0.145 * K, 0.452 * K, s * 0.115 * K); hl.castShadow = false;
  }
  // 꼬리 (뒤쪽 −X 로 살짝 들린 꼬리깃)
  const tail = mk(new THREE.ConeGeometry(0.11 * K, 0.26 * K, 10), yellow, spin);
  tail.position.set(-R * 0.98, 0.30 * K, 0); tail.rotation.z = Math.PI / 2 + 0.55; tail.scale.set(1, 1, 0.6);
  // 옆 날개 혹 (양옆)
  for (const s of [-1, 1]) {
    const wing = mk(new THREE.SphereGeometry(0.14 * K, 12, 8), yellow, spin);
    wing.position.set(R * 0.42, 0.24 * K, s * (R * 0.72)); wing.scale.set(1.25, 0.55, 0.55);
  }
  g.visible = true;
  RT.scene.add(g);
  DUCK_ST.group = g; DUCK_ST.spin = spin; DUCK_ST.built = true;
  duckRelocate(true);
  return DUCK_ST;
}

// ------------------------------------------------------------------ 기본 수평 점프 착수점 예측 (m) — 현재 슬라이더 설정 기준
export function predictLandingWX() {
  const H = game.spaceMode ? SPACE.simH : (parseInt(UI.inpHeight ? UI.inpHeight.value : '100', 10) || 100);
  const jump = (parseInt(UI.inpJump ? UI.inpJump.value : '50', 10) || 50) / 100;
  const run = (parseInt(UI.inpRun ? UI.inpRun.value : '50', 10) || 50) / 100;
  let vy = -(3 + jump * 5), vx = (2 + run * 4);
  let x = game.board.x + game.board.width - 15, y = game.board.y - 50;
  const wl = game.board.y + H * P.meterScale;
  for (let i = 0; i < 5000; i++) {
    vy = (vy + P.gravity) * P.airFrictionV; vx *= P.airFrictionH;
    x += vx; y += vy;
    if (y >= wl) break;
  }
  return (x - game.board.x) / P.meterScale;
}

// ------------------------------------------------------------------ 배치 (매 판 살짝 다른 위치 · 느린 표류)
export function duckRelocate(silent) {
  const pred = predictLandingWX();
  DUCK_ST.lastPred = pred;
  DUCK_ST.baseX = pred + (Math.random() * 2 - 1) * DUCK.jitterX;
  DUCK_ST.baseZ = (Math.random() * 2 - 1) * DUCK.jitterZ;
  DUCK_ST.phX = Math.random() * TAU; DUCK_ST.phZ = Math.random() * TAU;
  DUCK_ST.riding = false; DUCK_ST.caught = false;
  floatPos();
  if (!silent) placeFloating(0);
}

function floatPos() {
  const t = DUCK_ST.t;
  DUCK_ST.x = DUCK_ST.baseX + DUCK.driftX * Math.sin(t * DUCK.driftWX + DUCK_ST.phX);
  DUCK_ST.z = DUCK_ST.baseZ + DUCK.driftZ * Math.sin(t * DUCK.driftWZ + DUCK_ST.phZ);
  return DUCK_ST;
}
export function duckFloatPos() { return floatPos(); }

function placeFloating(rawDt) {
  const g = DUCK_ST.group; if (!g) return;
  const bob = DUCK.bobAmp * Math.sin(DUCK_ST.t * DUCK.bobW + DUCK_ST.phX);
  g.position.set(DUCK_ST.x, DUCK.floatY + bob, DUCK_ST.z);
  g.rotation.set(0.045 * Math.sin(DUCK_ST.t * 1.3 + DUCK_ST.phZ), 0, 0.05 * Math.sin(DUCK_ST.t * 1.1 + DUCK_ST.phX));
}

// ------------------------------------------------------------------ 프레임 갱신 (render3D 에서 호출)
export function updateDuck(rawDt) {
  const D = DUCK_ST; if (!D.built) return;
  const dt = clamp(rawDt || 0.0167, 0, 0.1);
  D.t += dt;
  // 우주 고고도(지상 세계 숨김)에서는 숨긴다
  const hideWorld = !!(game.spaceMode && S.space && S.space.ready && S.space.hideWorld);
  if (D.group.visible === hideWorld) D.group.visible = !hideWorld;
  if (D.riding && S.diver && S.diver.root) {
    const root = S.diver.root;
    const ang = game.diver.angle || 0;
    const wy = DUCK.waistY;
    D.group.position.set(root.position.x + wy * Math.sin(ang), root.position.y + wy * Math.cos(ang), root.position.z);
    D.group.rotation.set(0, 0, -ang);
    D.spin.rotation.y += dt * 0.6;                 // 몸통 축 주위로 살짝 돌아간다
  } else {
    floatPos();
    D.spin.rotation.y += dt * 0.22;                // 느리게 둥둥 회전
    placeFloating(dt);
  }
}

// ------------------------------------------------------------------ 입수 순간 판정 (physics.handleEntry → HOOKS.duckAtEntry)
export function duckAtEntry(wx) {
  floatPos();
  const dx = wx - DUCK_ST.x, dz = 0 - DUCK_ST.z;
  const dist = Math.hypot(dx, dz);
  const passed = dist <= DUCK.catchR;
  DUCK_ST.lastEntry = { wx: +wx.toFixed(2), duckX: +DUCK_ST.x.toFixed(2), duckZ: +DUCK_ST.z.toFixed(2), dist: +dist.toFixed(2), passed, t: +DUCK_ST.t.toFixed(2) };
  if (passed) {
    DUCK_ST.riding = true; DUCK_ST.caught = true; DUCK_ST.catches++;
    try { if (HOOKS.audioDuck) HOOKS.audioDuck(); } catch (e) {}
    try { if (HOOKS.domDuckToast) HOOKS.domDuckToast(); } catch (e) {}
  }
  return { passed, dist, bonus: passed ? DUCK.bonus : 0, x: DUCK_ST.x, z: DUCK_ST.z };
}

// 리플레이에서 다시 통과 연출할 때(토스트·사운드) 링을 허리에 다시 끼운다
export function duckReplayAttach() { DUCK_ST.riding = true; }

export function duckInfo() {
  return {
    built: DUCK_ST.built, x: +DUCK_ST.x.toFixed(3), z: +DUCK_ST.z.toFixed(3), y: +DUCK_ST.y.toFixed(3),
    baseX: +DUCK_ST.baseX.toFixed(3), baseZ: +DUCK_ST.baseZ.toFixed(3), pred: +DUCK_ST.lastPred.toFixed(3),
    riding: DUCK_ST.riding, caught: DUCK_ST.caught, catches: DUCK_ST.catches,
    catchR: DUCK.catchR, ringR: R, tubeR: TR, bonus: DUCK.bonus, t: +DUCK_ST.t.toFixed(2),
    lastEntry: DUCK_ST.lastEntry, visible: !!(DUCK_ST.group && DUCK_ST.group.visible),
    pos: DUCK_ST.group ? { x: +DUCK_ST.group.position.x.toFixed(3), y: +DUCK_ST.group.position.y.toFixed(3), z: +DUCK_ST.group.position.z.toFixed(3), rz: +DUCK_ST.group.rotation.z.toFixed(3) } : null
  };
}
