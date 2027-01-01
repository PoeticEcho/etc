/* ============================================================================
   스카이스크래퍼 다이빙 v3.1 — diver.js
   다이버 모델(매끄러운 로프트 인체·손가락 5지·수영복·수모·투명 고글) · 3단계 표정 데칼 · 배치기/등치기 손자국 · 포즈
   v3.1: 뭉툭한 손 → 손바닥+엄지+검지·중지·약지·소지(3마디 관절·테이퍼·손톱) / 어깨·팔꿈치·무릎·발목 이음매 정리,
         승모근·가슴·장딴지·발뒤꿈치·발가락 실루엣, 젖은 피부 광택 튜닝
   ============================================================================ */
import { TAU, clamp, lerp, smoothstep, rng } from './constants.js';
import { S, RT } from './state.js';
import { loftGeo, patchGeo } from './loft.js';
import { roundRectPath } from './textures.js';
import { game, pxToWX, diverVisY } from './physics.js';

// ---- 표정 캔버스 (실시간 표정 텍스처)
export const FACE = { cv: null, ctx: null, tex: null, mood: '', belly: false, flop: null, charred: false, drawn: false };

// v4.7: 낙하(스와이프) 중 프레임마다 새 배열을 만들지 않도록 상수로 재사용 (GC 0)
const CURL_DIVE = [0.028, 0.05, 0.065];
const CURL_SPRING = [0.18, 0.22, 0.18];
const CURL_READY = [0.16, 0.20, 0.16];
const FINGER_FM = [0.95, 1.0, 1.06, 1.14];

export function getFaceCanvas() {
  if (FACE.cv) return FACE;
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  FACE.cv = c; FACE.ctx = c.getContext('2d');
  FACE.tex = new THREE.CanvasTexture(c);
  FACE.tex.colorSpace = THREE.SRGBColorSpace;
  FACE.tex.wrapS = FACE.tex.wrapT = THREE.ClampToEdgeWrapping;
  try { FACE.tex.anisotropy = Math.min(8, RT.renderer.capabilities.getMaxAnisotropy()); } catch (e) {}
  return FACE;
}

export function faceDrop(g, x, y, w, h) {
  g.fillStyle = '#7fd8ff';
  g.beginPath(); g.moveTo(x, y - h * 0.62);
  g.quadraticCurveTo(x + w * 0.85, y + h * 0.10, x, y + h * 0.62);
  g.quadraticCurveTo(x - w * 0.85, y + h * 0.10, x, y - h * 0.62);
  g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.beginPath(); g.ellipse(x - w * 0.20, y + h * 0.10, w * 0.16, h * 0.18, 0, 0, TAU); g.fill();
}

export function drawFace(f, mood, belly, charred) {
  const g = f.ctx, W = 512, H = 512;
  g.clearRect(0, 0, W, H);
  // v4.0 그을린 얼굴 (우주 배치기): 검은 그을음 + 그을린 살결 톤
  if (charred) {
    const sg = g.createRadialGradient(W * 0.5, H * 0.52, W * 0.10, W * 0.5, H * 0.52, W * 0.62);
    sg.addColorStop(0, 'rgba(58,34,24,0.55)'); sg.addColorStop(0.62, 'rgba(44,28,22,0.68)'); sg.addColorStop(1, 'rgba(30,20,16,0.40)');
    g.fillStyle = sg; g.fillRect(0, 0, W, H);
    const rr = rng(2026);
    for (let i = 0; i < 22; i++) {
      const x = rr() * W, y = rr() * H * 0.9 + H * 0.04, rad = W * (0.05 + rr() * 0.13);
      g.fillStyle = 'rgba(22,14,12,' + (0.18 + rr() * 0.30).toFixed(2) + ')';
      g.beginPath(); g.ellipse(x, y, rad, rad * (0.45 + rr() * 0.5), rr() * 3, 0, TAU); g.fill();
    }
  }
  const X = (u) => u * W, Y = (v) => v * H;
  const ink = '#2b1810';
  g.lineCap = 'round'; g.lineJoin = 'round';
  const EY = 0.335, BY = 0.118, CY = 0.505, MY = 0.715;
  if (mood === 'focus') {
    for (const s of [-1, 1]) {
      const cx = X(0.5 + s * 0.215), cy = Y(EY);
      g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(cx, cy, W * 0.082, H * 0.068, 0, 0, TAU); g.fill();
      g.fillStyle = '#4a2c18'; g.beginPath(); g.ellipse(cx + s * W * 0.006, cy + H * 0.006, W * 0.046, H * 0.054, 0, 0, TAU); g.fill();
      g.fillStyle = '#140c08'; g.beginPath(); g.ellipse(cx + s * W * 0.006, cy + H * 0.008, W * 0.024, H * 0.031, 0, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,255,255,.95)'; g.beginPath(); g.arc(cx - s * W * 0.014, cy - H * 0.018, W * 0.013, 0, TAU); g.fill();
      g.strokeStyle = ink; g.lineWidth = W * 0.020;
      g.beginPath(); g.ellipse(cx, cy, W * 0.086, H * 0.070, 0, Math.PI * 1.06, Math.PI * 1.94); g.stroke();
      g.lineWidth = W * 0.030; g.beginPath();
      g.moveTo(cx + s * W * 0.085, Y(BY) - H * 0.004);
      g.quadraticCurveTo(cx, Y(BY) - H * 0.026, cx - s * W * 0.078, Y(BY) + H * 0.020);
      g.stroke();
    }
    g.strokeStyle = ink; g.lineWidth = W * 0.028;
    g.beginPath(); g.moveTo(X(0.40), Y(MY)); g.quadraticCurveTo(X(0.5), Y(MY + 0.035), X(0.60), Y(MY - 0.005)); g.stroke();
  } else if (mood === 'happy') {
    for (const s of [-1, 1]) {
      const cx = X(0.5 + s * 0.215), cy = Y(EY + 0.03);
      g.strokeStyle = ink; g.lineWidth = W * 0.040;
      g.beginPath(); g.moveTo(cx - W * 0.090, cy + H * 0.030); g.quadraticCurveTo(cx, cy - H * 0.095, cx + W * 0.090, cy + H * 0.030); g.stroke();
      g.lineWidth = W * 0.028;
      g.beginPath(); g.moveTo(cx - W * 0.078, Y(BY - 0.02)); g.quadraticCurveTo(cx, Y(BY - 0.065), cx + W * 0.078, Y(BY - 0.02)); g.stroke();
      const gx = X(0.5 + s * 0.335), gy = Y(CY + 0.06);
      const rg = g.createRadialGradient(gx, gy, 2, gx, gy, W * 0.115);
      rg.addColorStop(0, 'rgba(255,90,110,0.60)'); rg.addColorStop(1, 'rgba(255,90,110,0)');
      g.fillStyle = rg; g.beginPath(); g.ellipse(gx, gy, W * 0.115, H * 0.075, 0, 0, TAU); g.fill();
    }
    const my = Y(MY - 0.02);
    g.beginPath();
    g.moveTo(X(0.315), my);
    g.quadraticCurveTo(X(0.5), my + H * 0.035, X(0.685), my);
    g.quadraticCurveTo(X(0.655), my + H * 0.215, X(0.5), my + H * 0.205);
    g.quadraticCurveTo(X(0.345), my + H * 0.215, X(0.315), my);
    g.closePath();
    g.fillStyle = '#7a1d24'; g.fill();
    g.save(); g.clip();
    g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(X(0.5), my + H * 0.004, W * 0.195, H * 0.070, 0, 0, TAU); g.fill();
    g.fillStyle = '#f26d8f'; g.beginPath(); g.ellipse(X(0.5), my + H * 0.19, W * 0.13, H * 0.085, 0, 0, TAU); g.fill();
    g.restore();
    g.strokeStyle = ink; g.lineWidth = W * 0.024; g.stroke();
  } else if (mood === 'ok') {
    for (const s of [-1, 1]) {
      const cx = X(0.5 + s * 0.215), cy = Y(EY);
      g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(cx, cy, W * 0.062, H * 0.058, 0, 0, TAU); g.fill();
      g.fillStyle = '#1a110c'; g.beginPath(); g.ellipse(cx + s * W * 0.004, cy + H * 0.004, W * 0.030, H * 0.038, 0, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.arc(cx - W * 0.010, cy - H * 0.014, W * 0.010, 0, TAU); g.fill();
      g.strokeStyle = ink; g.lineWidth = W * 0.026;
      g.beginPath(); g.moveTo(cx - W * 0.070, Y(BY) + (s > 0 ? H * 0.020 : -H * 0.006));
      g.quadraticCurveTo(cx, Y(BY) - H * 0.012, cx + W * 0.070, Y(BY) + (s > 0 ? -H * 0.006 : H * 0.020));
      g.stroke();
    }
    g.strokeStyle = ink; g.lineWidth = W * 0.028;
    g.beginPath(); g.moveTo(X(0.425), Y(MY)); g.quadraticCurveTo(X(0.470), Y(MY + 0.035), X(0.515), Y(MY + 0.002));
    g.quadraticCurveTo(X(0.545), Y(MY - 0.022), X(0.580), Y(MY + 0.006)); g.stroke();
    faceDrop(g, X(0.875), Y(0.30), W * 0.050, H * 0.075);
    faceDrop(g, X(0.905), Y(0.50), W * 0.035, H * 0.052);
  } else {
    // hurt / bellyflop: 빨개진 얼굴 + > < + 비명 입 + 파란 땀방울
    const rg = g.createRadialGradient(X(0.5), Y(0.48), W * 0.05, X(0.5), Y(0.48), W * 0.60);
    rg.addColorStop(0, belly ? 'rgba(255,60,45,0.52)' : 'rgba(255,70,55,0.38)');
    rg.addColorStop(1, 'rgba(255,70,55,0)');
    g.fillStyle = rg; g.fillRect(0, 0, W, H);
    for (const s of [-1, 1]) {
      const cx = X(0.5 + s * 0.215), cy = Y(EY + 0.01);
      g.strokeStyle = ink; g.lineWidth = W * 0.042;
      g.beginPath();
      g.moveTo(cx + s * W * 0.072, cy - H * 0.062);
      g.lineTo(cx - s * W * 0.062, cy);
      g.lineTo(cx + s * W * 0.072, cy + H * 0.062);
      g.stroke();
      g.lineWidth = W * 0.032;
      g.beginPath(); g.moveTo(cx + s * W * 0.085, Y(BY) - H * 0.012); g.lineTo(cx - s * W * 0.070, Y(BY) + H * 0.048); g.stroke();
    }
    const myT = Y(MY - 0.10), myB = Y(MY + 0.17);
    roundRectPath(g, X(0.335), myT, W * 0.33, myB - myT, W * 0.085);
    g.fillStyle = '#7a1d24'; g.fill();
    g.save(); g.clip();
    g.fillStyle = '#ffffff';
    roundRectPath(g, X(0.335), myT, W * 0.33, (myB - myT) * 0.34, W * 0.03); g.fill();
    roundRectPath(g, X(0.335), myB - (myB - myT) * 0.30, W * 0.33, (myB - myT) * 0.30, W * 0.03); g.fill();
    g.strokeStyle = 'rgba(40,20,15,0.55)'; g.lineWidth = W * 0.012;
    for (let k = 1; k < 4; k++) { const x = X(0.335) + W * 0.33 * k / 4; g.beginPath(); g.moveTo(x, myT); g.lineTo(x, myB); g.stroke(); }
    g.fillStyle = '#f26d8f'; g.beginPath(); g.ellipse(X(0.5), (myT + myB) / 2 + (myB - myT) * 0.06, W * 0.085, (myB - myT) * 0.16, 0, 0, TAU); g.fill();
    g.restore();
    g.strokeStyle = ink; g.lineWidth = W * 0.026; g.stroke();
    faceDrop(g, X(0.855), Y(0.24), W * 0.055, H * 0.082);
    faceDrop(g, X(0.905), Y(0.44), W * 0.042, H * 0.062);
    faceDrop(g, X(0.135), Y(0.27), W * 0.046, H * 0.068);
    if (belly) faceDrop(g, X(0.115), Y(0.46), W * 0.034, H * 0.050);
  }
}

export function setDiverMood(mood, flop, charred) {
  // v3.1: flop = false | true(=belly) | 'belly'(배치기) | 'back'(등치기)  · v4.0: charred = 그을린 우주 배치기
  const isBelly = flop === true || flop === 'belly';
  const isBack = flop === 'back';
  const anyFlop = isBelly || isBack;
  const ch = !!charred;
  const f = getFaceCanvas();
  if (f.drawn && f.mood === mood && f.belly === anyFlop && f.flop === (flop || null) && f.charred === ch) return;
  f.mood = mood; f.belly = anyFlop; f.flop = flop || null; f.charred = ch; f.drawn = true;
  drawFace(f, mood, anyFlop, ch);
  if (f.tex) f.tex.needsUpdate = true;
  if (S.diver && S.diver.parts) {
    if (S.diver.parts.slapFront) S.diver.parts.slapFront.visible = isBelly && mood === 'hurt';
    if (S.diver.parts.slapBack) S.diver.parts.slapBack.visible = isBack && mood === 'hurt';
  }
}

// ------------------------------------------------------------------ 다이버 빌드 (v3.1: 손가락 5지·체형 마감·젖은 광택)
export function buildDiver() {
  const scene = RT.scene;
  const root = new THREE.Group();
  const M = S.mat;
  const parts = { cur: {} };
  const mk = (geo, mat, parent) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false; parent.add(m); return m; };

  // 손톱 재질 (살짝 분홍빛·자연스러운 광택)
  if (!M.nail) {
    M.nail = new THREE.MeshPhysicalMaterial({ color: 0xf6d0c2, roughness: 0.34, metalness: 0.0, clearcoat: 0.25, clearcoatRoughness: 0.42, envMapIntensity: 0.35 });
    M.nail.userData._own = true;
  }

  // ---- 골반(루트) : 자머(jammer) 수영복
  const pelSuit = [
    [-0.12, 0.050, 0.066, 0.004, 0],
    [-0.075, 0.098, 0.136, 0.0, 0],
    [-0.03, 0.118, 0.166, -0.006, 0],
    [0.05, 0.114, 0.164, 0.0, 0],
    [0.108, 0.106, 0.150, 0.004, 0]
  ];
  mk(loftGeo(pelSuit, 18, 28, { e: 2.35 }), M.suit, root);

  // ---- 허리 그룹(몸통·목·머리·팔)
  const waist = new THREE.Group(); waist.position.set(0, 0.10, 0); root.add(waist);
  parts.waist = waist;

  // v3.1 몸통: 허리 잘록 → 갈비 → 대흉근(가슴 앞으로) → 쇄골 라인 → 승모근 경사 → 목
  const torsoKeysAbs = [
    [0.020, 0.104, 0.148, 0.004, 0],
    [0.075, 0.100, 0.140, 0.006, 0],
    [0.145, 0.096, 0.132, 0.008, 0],
    [0.215, 0.102, 0.142, 0.012, 0],
    [0.285, 0.112, 0.156, 0.016, 0],
    [0.345, 0.120, 0.168, 0.018, 0],
    [0.400, 0.123, 0.182, 0.017, 0],
    [0.440, 0.114, 0.186, 0.011, 0],
    [0.468, 0.100, 0.164, 0.007, 0],
    [0.492, 0.086, 0.128, 0.005, 0],
    [0.514, 0.072, 0.094, 0.004, 0],
    [0.535, 0.060, 0.062, 0.004, 0],
    [0.560, 0.053, 0.055, 0.005, 0],
    [0.590, 0.050, 0.052, 0.008, 0],
    [0.615, 0.048, 0.050, 0.008, 0]
  ];
  const torsoKeys = torsoKeysAbs.map(k => [k[0] - 0.10, k[1], k[2], k[3], k[4]]);
  mk(loftGeo(torsoKeys, 46, 30, { e: 2.3, capTop: false }), M.skin, waist);
  const torsoSuit = [
    [0.02, 0.109, 0.153, 0.004, 0],
    [0.10, 0.106, 0.147, 0.007, 0],
    [0.165, 0.100, 0.136, 0.008, 0],
    [0.174, 0.097, 0.133, 0.008, 0],
    [0.188, 0.097, 0.132, 0.008, 0]
  ].map(k => [k[0] - 0.10, k[1], k[2], k[3], k[4]]);
  mk(loftGeo(torsoSuit, 14, 30, { e: 2.35 }), M.suit, waist);

  // 머리
  const headG = new THREE.Group(); headG.position.set(0, 0.49, 0); waist.add(headG);
  parts.head = headG;
  const headKeys = [
    [0.000, 0.030, 0.030, 0.028, 0],
    [0.010, 0.050, 0.046, 0.020, 0],
    [0.024, 0.063, 0.057, 0.016, 0],
    [0.040, 0.070, 0.062, 0.013, 0],
    [0.062, 0.079, 0.069, 0.011, 0],
    [0.090, 0.086, 0.075, 0.009, 0],
    [0.118, 0.090, 0.079, 0.006, 0],
    [0.150, 0.090, 0.079, 0.004, 0],
    [0.182, 0.086, 0.076, 0.001, 0],
    [0.212, 0.072, 0.064, 0.000, 0],
    [0.236, 0.046, 0.042, 0.000, 0],
    [0.248, 0.014, 0.013, 0.000, 0]
  ];
  mk(loftGeo(headKeys, 34, 30, { e: 2.1 }), M.skin, headG);
  // 코
  const nose = mk(new THREE.ConeGeometry(0.016, 0.048, 12), M.skin, headG);
  nose.rotation.z = -Math.PI / 2 - 0.16; nose.position.set(0.101, 0.089, 0); nose.scale.set(1, 1, 0.85);
  const noseTip = mk(new THREE.SphereGeometry(0.0115, 10, 8), M.skin, headG); noseTip.position.set(0.120, 0.084, 0); noseTip.scale.set(0.9, 0.95, 0.95);
  // 귀
  for (const s of [-1, 1]) { const ear = mk(new THREE.SphereGeometry(0.022, 10, 8), M.skin, headG); ear.scale.set(0.55, 1.05, 0.42); ear.position.set(-0.004, 0.110, s * 0.077); }
  // 앞머리 (수모 밑으로 살짝) — 패치 데칼
  const bangsMat = new THREE.MeshStandardMaterial({ map: S.tex.bangsTex, transparent: true, depthWrite: false, roughness: 0.65, metalness: 0.0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  bangsMat.userData._own = true;
  const bangs = new THREE.Mesh(patchGeo(headKeys, 0.140, 0.153, 0.98, 0.0024, 0, 4, 14, 2.1), bangsMat);
  bangs.renderOrder = 1; bangs.castShadow = false; headG.add(bangs);
  // 얼굴 표정 데칼 (캔버스 텍스처)
  const faceCv = getFaceCanvas();
  drawFace(faceCv, 'focus', false); FACE.mood = 'focus'; FACE.belly = false; FACE.drawn = true; faceCv.tex.needsUpdate = true;
  const faceMat = new THREE.MeshStandardMaterial({ map: FACE.tex, transparent: true, depthWrite: false, roughness: 0.58, metalness: 0.0, envMapIntensity: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  faceMat.userData._own = true;
  const faceMesh = new THREE.Mesh(patchGeo(headKeys, 0.022, 0.150, 0.95, 0.0022, 0, 16, 22, 2.1), faceMat);
  faceMesh.renderOrder = 2; faceMesh.castShadow = false; headG.add(faceMesh);
  parts.face = faceMesh;
  // 수모 (밀착)
  const capKeys = [
    [0.150, 0.0925, 0.0815, 0.004, 0],
    [0.168, 0.0920, 0.0810, 0.002, 0],
    [0.190, 0.0880, 0.0778, 0.001, 0],
    [0.212, 0.0745, 0.0662, 0.000, 0],
    [0.236, 0.0480, 0.0437, 0.000, 0],
    [0.250, 0.0150, 0.0140, 0.000, 0],
    [0.254, 0.004, 0.004, 0.000, 0]
  ];
  mk(loftGeo(capKeys, 18, 28, { e: 2.1, capBottom: false }), M.cap, headG);
  // 고글 (투명 틴트 렌즈 — 눈이 보인다 + 결과 시 이마로 올림)
  const goggles = new THREE.Group(); headG.add(goggles); parts.goggles = goggles;
  const strap = mk(new THREE.TorusGeometry(0.086, 0.007, 8, 40), M.strap, goggles);
  strap.rotation.x = Math.PI / 2; strap.position.set(0.006, 0.106, 0); strap.scale.set(1.10, 0.98, 0.95);
  for (const s of [-1, 1]) {
    const rim = mk(new THREE.SphereGeometry(0.033, 18, 12), M.strap, goggles); rim.scale.set(0.26, 0.62, 1.0); rim.position.set(0.096, 0.107, s * 0.033);
    const lens = mk(new THREE.SphereGeometry(0.0315, 20, 14), M.lens, goggles); lens.scale.set(0.20, 0.575, 0.95); lens.position.set(0.101, 0.107, s * 0.033); lens.castShadow = false; lens.renderOrder = 3;
  }
  const bridge = mk(new THREE.BoxGeometry(0.012, 0.009, 0.014), M.strap, goggles); bridge.position.set(0.100, 0.109, 0);

  // ---------------------------------------------------------------- v3.1 손가락 빌더
  // el 로컬: 손끝 -Y · 손바닥 +X(앞) · 손등 -X. 마디 관절 3개(굽힘 rotation.z: +면 손바닥 쪽), 손톱은 손등 쪽.
  function buildDigit(parent, basePos, lens, radii, nail) {
    const base = new THREE.Group(); base.position.set(basePos[0], basePos[1], basePos[2]); parent.add(base);
    const joints = []; let node = base;
    for (let k = 0; k < lens.length; k++) {
      const sl = lens[k], r0 = radii[k], r1 = radii[k + 1];
      const kn = new THREE.Mesh(new THREE.SphereGeometry(r0 * 1.04, 10, 8), M.skin); kn.castShadow = true; kn.frustumCulled = false; node.add(kn);
      const g = loftGeo([
        [-sl - 0.002, r1 * 0.82, r1 * 0.82, 0, 0],
        [-sl * 0.52, (r0 + r1) * 0.50, (r0 + r1) * 0.50, 0, 0],
        [0.002, r0 * 1.00, r0 * 1.00, 0, 0],
        [0.008, r0 * 0.84, r0 * 0.84, 0, 0]
      ], 9, 10, { e: 2.05 });
      const seg = new THREE.Mesh(g, M.skin); seg.castShadow = true; seg.frustumCulled = false; node.add(seg);
      if (nail && k === lens.length - 1) {
        const nm = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), M.nail);
        nm.scale.set(r1 * 0.30, sl * 0.38, r1 * 0.66);
        nm.position.set(-r1 * 0.80, -sl * 0.58, 0); nm.castShadow = false; nm.frustumCulled = false; node.add(nm);
      }
      if (k < lens.length - 1) {
        const jg = new THREE.Group(); jg.position.set(0, -sl, 0); node.add(jg);
        joints.push(jg); node = jg;
      }
    }
    return { base, joints };
  }

  // 검지·중지·약지·소지 (z는 엄지 쪽이 +, side로 좌우 대칭)
  const FINGER_DEFS = [
    { z: 0.0305, len: 0.086, r: 0.0092 },
    { z: 0.0098, len: 0.095, r: 0.0095 },
    { z: -0.0112, len: 0.088, r: 0.0090 },
    { z: -0.0302, len: 0.072, r: 0.0079 }
  ];
  const FINGER_SPLIT = [0.40, 0.34, 0.26];
  function makeHand(el, side) {
    // 손바닥 (손목 → 너클, 수트 소매는 없음)
    mk(loftGeo([
      [-0.352, 0.0098, 0.0350, 0.0050, 0],
      [-0.338, 0.0122, 0.0420, 0.0046, 0],
      [-0.312, 0.0140, 0.0452, 0.0040, 0],
      [-0.288, 0.0148, 0.0438, 0.0030, 0],
      [-0.262, 0.0156, 0.0386, 0.0020, 0],
      [-0.240, 0.0176, 0.0330, 0.0012, 0],
      [-0.226, 0.0190, 0.0300, 0.0010, 0]
    ], 22, 22, { e: 2.5 }), M.skin, el);
    // 엄지 두둑(thenar) + 손등 너클 능선
    const thenar = mk(new THREE.SphereGeometry(0.020, 12, 10), M.skin, el);
    thenar.scale.set(0.78, 1.22, 0.86); thenar.position.set(0.0075, -0.264, side * 0.026);
    const fingers = [];
    for (let f = 0; f < 4; f++) {
      const d = FINGER_DEFS[f];
      const lens = [d.len * FINGER_SPLIT[0], d.len * FINGER_SPLIT[1], d.len * FINGER_SPLIT[2]];
      const radii = [d.r, d.r * 0.92, d.r * 0.84, d.r * 0.74];
      const dg = buildDigit(el, [0.0045, -0.340, d.z * side], lens, radii, true);
      dg.spreadK = Math.abs(d.z) / 0.0305; dg.zRel = d.z; dg.side = side;
      fingers.push(dg);
    }
    // 엄지 (2마디, 바깥 아래로 벌어짐)
    const thumb = buildDigit(el, [0.0075, -0.264, side * 0.0300], [0.040, 0.031], [0.0120, 0.0104, 0.0086], true);
    thumb.base.rotation.x = -side * 0.62; thumb.base.rotation.z = 0.30;
    return { fingers, thumb };
  }

  // 팔
  function makeArm(side) {
    const sh = new THREE.Group(); sh.position.set(0, 0.345, side * 0.174); sh.rotation.order = 'ZXY'; waist.add(sh);
    // 삼각근 (어깨 관절) — 상완 로프트와 겹쳐 이음매 감춤
    const ball = mk(new THREE.SphereGeometry(0.062, 22, 16), M.skin, sh); ball.scale.set(0.98, 0.92, 1.02);
    const up = [
      [-0.302, 0.0300, 0.0300, 0.002, 0],
      [-0.288, 0.0355, 0.0350, 0.002, 0],
      [-0.255, 0.0395, 0.0385, 0.002, 0],
      [-0.205, 0.0440, 0.0425, 0.003, 0],
      [-0.150, 0.0490, 0.0470, 0.003, 0],
      [-0.095, 0.0545, 0.0525, 0.002, 0],
      [-0.045, 0.0585, 0.0570, 0.001, 0],
      [-0.005, 0.0560, 0.0555, 0.000, 0],
      [0.022, 0.0440, 0.0440, 0.000, 0],
      [0.040, 0.0200, 0.0200, 0.000, 0]
    ];
    mk(loftGeo(up, 28, 22, { e: 2.1 }), M.skin, sh);
    const el = new THREE.Group(); el.position.set(0, -0.298, 0); sh.add(el);
    const elbow = mk(new THREE.SphereGeometry(0.0395, 18, 14), M.skin, el); elbow.scale.set(1.0, 0.94, 0.97);
    const fo = [
      [-0.262, 0.0195, 0.0275, 0.001, 0],
      [-0.250, 0.0215, 0.0280, 0.001, 0],
      [-0.220, 0.0265, 0.0275, 0.002, 0],
      [-0.175, 0.0320, 0.0315, 0.003, 0],
      [-0.120, 0.0380, 0.0370, 0.003, 0],
      [-0.065, 0.0415, 0.0400, 0.002, 0],
      [-0.015, 0.0385, 0.0375, 0.000, 0],
      [0.012, 0.0300, 0.0300, 0.000, 0]
    ];
    mk(loftGeo(fo, 28, 22, { e: 2.1 }), M.skin, el);
    const hand = makeHand(el, side);
    return { sh, el, side, fingers: hand.fingers, thumb: hand.thumb };
  }
  parts.armL = makeArm(1); parts.armR = makeArm(-1);

  // 다리
  function makeLeg(side) {
    const hip = new THREE.Group(); hip.position.set(0, -0.02, side * 0.094); root.add(hip);
    const th = [
      [-0.468, 0.0295, 0.0295, 0.002, 0],
      [-0.452, 0.0400, 0.0400, 0.002, 0],
      [-0.415, 0.0455, 0.0450, 0.003, 0],
      [-0.360, 0.0520, 0.0510, 0.004, 0],
      [-0.270, 0.0660, 0.0640, 0.006, 0],
      [-0.170, 0.0830, 0.0790, 0.008, 0],
      [-0.070, 0.0950, 0.0905, 0.008, 0],
      [0.005, 0.0975, 0.0945, 0.004, 0],
      [0.045, 0.0900, 0.0880, 0.000, 0],
      [0.070, 0.0660, 0.0660, 0.000, 0]
    ];
    mk(loftGeo(th, 32, 26, { e: 2.15 }), M.skin, hip);
    const thSuit = [
      [-0.296, 0.0560, 0.0530, 0.006, 0],
      [-0.292, 0.0600, 0.0560, 0.006, 0],
      [-0.255, 0.0670, 0.0630, 0.007, 0],
      [-0.170, 0.0890, 0.0840, 0.008, 0],
      [-0.070, 0.1010, 0.0960, 0.008, 0],
      [0.005, 0.1040, 0.1000, 0.004, 0],
      [0.048, 0.0960, 0.0930, 0.000, 0],
      [0.072, 0.0680, 0.0680, 0.000, 0]
    ];
    mk(loftGeo(thSuit, 22, 26, { e: 2.15 }), M.suit, hip);
    const kn = new THREE.Group(); kn.position.set(0, -0.46, 0); hip.add(kn);
    const kb = mk(new THREE.SphereGeometry(0.0495, 20, 16), M.skin, kn); kb.scale.set(0.97, 0.92, 0.93);
    const kneecap = mk(new THREE.SphereGeometry(0.026, 14, 12), M.skin, kn); kneecap.scale.set(0.50, 0.95, 0.78); kneecap.position.set(0.034, 0.000, 0);
    const shin = [
      [-0.436, 0.0150, 0.0150, 0.001, 0],
      [-0.420, 0.0235, 0.0230, 0.000, 0],
      [-0.380, 0.0260, 0.0250, -0.001, 0],
      [-0.320, 0.0310, 0.0295, -0.004, 0],
      [-0.245, 0.0405, 0.0375, -0.011, 0],
      [-0.165, 0.0525, 0.0470, -0.016, 0],
      [-0.085, 0.0510, 0.0450, -0.011, 0],
      [-0.020, 0.0470, 0.0435, -0.002, 0],
      [0.014, 0.0395, 0.0375, 0.000, 0]
    ];
    mk(loftGeo(shin, 30, 24, { e: 2.1 }), M.skin, kn);
    const ft = new THREE.Group(); ft.position.set(0, -0.432, 0); kn.add(ft);
    const ab = mk(new THREE.SphereGeometry(0.0275, 16, 12), M.skin, ft); ab.position.set(0.003, 0.004, 0); ab.scale.set(1.05, 0.95, 0.98);
    const heel = mk(new THREE.SphereGeometry(0.0250, 16, 12), M.skin, ft); heel.position.set(-0.040, -0.010, 0); heel.scale.set(1.05, 0.95, 0.98);
    const footKeys = [
      [-0.170, 0.0165, 0.0405, 0, 0],
      [-0.130, 0.0190, 0.0398, 0, 0],
      [-0.085, 0.0245, 0.0400, 0, 0],
      [-0.025, 0.0325, 0.0382, 0, 0.002],
      [0.028, 0.0320, 0.0345, 0, 0],
      [0.050, 0.0180, 0.0220, 0, 0]
    ];
    const fm = mk(loftGeo(footKeys, 22, 20, { e: 2.3 }), M.skin, ft); fm.rotation.z = Math.PI / 2;
    // 발가락 5개 (엄지발가락이 안쪽) — 발앞꿈치(볼)와 뿌리까지 겹쳐 이음매 없이
    const toeDefs = [
      { z: -0.0295, x: 0.185, r: 0.0125, sx: 1.70, sy: 0.82, sz: 0.95 },
      { z: -0.0105, x: 0.183, r: 0.0098, sx: 1.75, sy: 0.80, sz: 0.88 },
      { z: 0.0055, x: 0.181, r: 0.0090, sx: 1.70, sy: 0.78, sz: 0.86 },
      { z: 0.0195, x: 0.178, r: 0.0082, sx: 1.65, sy: 0.76, sz: 0.84 },
      { z: 0.0315, x: 0.172, r: 0.0074, sx: 1.55, sy: 0.74, sz: 0.82 }
    ];
    for (const td of toeDefs) {
      const tm = mk(new THREE.SphereGeometry(td.r, 12, 10), M.skin, ft);
      tm.scale.set(td.sx, td.sy, td.sz); tm.position.set(td.x, -0.008, td.z * side);
    }
    return { hip, kn, ft, side };
  }
  parts.legL = makeLeg(1); parts.legR = makeLeg(-1);

  // 배치기/등치기 붉은 손자국 데칼 (배치기=앞, 등치기=뒤 — 해당 부위에만 표시)
  const slapMat = new THREE.MeshStandardMaterial({ map: S.tex.handprintTex, transparent: true, depthWrite: false, roughness: 0.55, metalness: 0.0, envMapIntensity: 0.3, opacity: 0.88, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  slapMat.userData._own = true;
  const slapFront = new THREE.Mesh(patchGeo(torsoKeys, 0.030, 0.220, 0.72, 0.0032, 0, 14, 18, 2.3), slapMat);
  slapFront.renderOrder = 3; slapFront.castShadow = false; slapFront.visible = false; waist.add(slapFront);
  const slapBack = new THREE.Mesh(patchGeo(torsoKeys, 0.130, 0.330, 0.75, 0.0032, Math.PI, 14, 18, 2.3), slapMat);
  slapBack.renderOrder = 3; slapBack.castShadow = false; slapBack.visible = false; waist.add(slapBack);
  parts.slapFront = slapFront; parts.slapBack = slapBack;

  scene.add(root);
  S.diver = { root, parts, wetK: 0 };
}

// ------------------------------------------------------------------ 포즈 (v3.1: 손가락 포즈 연동 + 기존 몸 포즈 유지)
export function poseDiver(dt) {
  const D = S.diver; if (!D) return;
  const p = game.diver.poseFactor, t = S.time;
  // v4.8: 리플레이 중에는 'finished' 리액션 포즈 대신 낙하(다이빙) 포즈를 기록값(poseFactor·armSpread)으로 재현한다
  const st = (game.replay && game.replay.active) ? 'diving' : game.state;
  const mood = (game.entry && game.entry.mood) || 'focus';
  const belly = !!(game.entry && game.entry.bellyflop);
  let hip, knee, ankle, waistT, headT;
  let eL, bL, aL, eR, bR, aR;
  // 손가락: curl[3]=마디 굽힘(rad, +면 손바닥 쪽), spread=벌림(rad), th=엄지 벌림(rad)
  let cL, cR, spL, spR, thL, thR;
  const same = (c) => c;
  if (st === 'diving') {
    const tk = smoothstep(0.10, 0.85, p);
    hip = lerp(0.045, 2.04, tk);
    knee = lerp(0.06, 2.36, tk);
    ankle = lerp(-1.08, -0.42, tk);
    const el = lerp(Math.PI - 0.05, 0.72, tk), bd = lerp(0.04, 0.30, tk), ad = lerp(0.30, 0.26, tk);
    // v4.6 팔 벌리기(각운동량 보존 L = I·ω): armSpread 0→1 이면 양팔이 머리 옆 유선형에서 → 몸 옆 수평 대자(T포즈 ~88°)로 부드럽게 벌어짐
    //   (TUCK 이면 tk→1 이라 벌림 효과가 자연스럽게 0 으로 — 팔을 몸에 모은다)
    const sp2 = smoothstep(0, 1, clamp(game.diver.armSpread || 0, 0, 1)) * (1 - tk);
    eL = eR = lerp(el, 1.50, sp2); bL = bR = lerp(bd, 0.04, sp2); aL = aR = lerp(ad, -1.40, sp2);
    waistT = lerp(0.03, 0.28, tk);
    headT = lerp(-0.14, 0.05, tk);
    // 기본 LAYOUT/PIKE/TUCK: 손가락을 가지런히 모으고 곧게 뻗은 다이빙 기본형 — 팔을 벌리면 손가락도 활짝
    cL = cR = CURL_DIVE; spL = spR = lerp(0.006, 0.11, sp2); thL = thR = lerp(0.34, 0.10, sp2);
  } else if (st === 'finished') {
    const w1 = Math.sin(t * 2.1), w2 = Math.sin(t * 2.1 + 1.9);
    if (mood === 'happy') {
      hip = 0.10 + w1 * 0.05; knee = 0.18 + w2 * 0.07; ankle = -0.22;
      eL = 2.42 + Math.sin(t * 5.4) * 0.17; bL = 0.20 + Math.sin(t * 5.4 + 0.7) * 0.07; aL = -0.42;
      eR = 2.42 + Math.sin(t * 5.4 + 1.1) * 0.17; bR = 0.20 + Math.sin(t * 5.4 + 1.8) * 0.07; aR = -0.42;
      waistT = 0.02 + w1 * 0.025; headT = -0.06 + Math.sin(t * 3.1) * 0.03;
      // 환호: 손가락을 살짝 펴서 벌리고 신나게 흔들기
      const hw = Math.sin(t * 6.0), hw2 = Math.sin(t * 6.0 + 1.3);
      cL = [0.02 + 0.05 * Math.max(0, hw), 0.045 + 0.06 * Math.max(0, hw), 0.035 + 0.05 * Math.max(0, hw2)];
      cR = [0.02 + 0.05 * Math.max(0, hw2), 0.045 + 0.06 * Math.max(0, hw2), 0.035 + 0.05 * Math.max(0, -hw)];
      spL = 0.15 + 0.05 * Math.sin(t * 5.2); spR = 0.15 + 0.05 * Math.sin(t * 5.2 + 0.9);
      thL = thR = 0.10 + 0.05 * Math.sin(t * 5.2);
    } else if (mood === 'hurt') {
      hip = 0.72 + w1 * 0.06; knee = 1.05 + w2 * 0.08; ankle = -0.40;
      eL = 0.50 + w1 * 0.05; bL = 1.46 + w2 * 0.05; aL = 0.40;
      eR = 1.45 + Math.sin(t * 7.2) * 0.42; bR = 0.55; aR = -0.28;
      waistT = (belly ? 0.30 : 0.22) + w1 * 0.04; headT = 0.12;
      if (belly) {
        // 배치기: 왼손은 배를 감싸 쥐고(강하게 웅크림) 오른손은 허우적(펴서 흔들기)
        const fw = Math.sin(t * 9.0);
        cL = [0.58, 0.82, 0.52];
        cR = [0.05 + 0.07 * Math.max(0, fw), 0.10 + 0.08 * Math.max(0, Math.sin(t * 9.0 + 0.8)), 0.07 + 0.05 * Math.max(0, Math.sin(t * 9.0 + 1.6))];
        spL = 0.02; spR = 0.17 + 0.06 * Math.sin(t * 8.0); thL = 0.55; thR = 0.22;
      } else {
        cL = [0.34 + 0.10 * w1, 0.50 + 0.10 * w1, 0.38]; cR = [0.34 + 0.10 * w2, 0.50 + 0.10 * w2, 0.38];
        spL = spR = 0.07 + 0.03 * Math.sin(t * 7.0); thL = thR = 0.40;
      }
    } else {
      hip = 0.18 + w1 * 0.05; knee = 0.28 + w2 * 0.07; ankle = -0.28;
      eL = 0.78 + Math.sin(t * 2.8) * 0.24; bL = 0.62 + Math.sin(t * 2.8 + 0.6) * 0.14; aL = -0.06;
      eR = 0.78 + Math.sin(t * 2.8 + 1.5) * 0.24; bR = 0.62 + Math.sin(t * 2.8 + 2.1) * 0.14; aR = -0.06;
      waistT = 0.04; headT = 0.03;
      // ok(그럭저럭·발부터): 힘을 살짝 뺀 자연스러운 손
      cL = [0.20 + 0.05 * w1, 0.27 + 0.05 * w1, 0.20]; cR = [0.20 + 0.05 * w2, 0.27 + 0.05 * w2, 0.20];
      spL = spR = 0.05; thL = thR = 0.40;
    }
  } else if (st === 'spring') {
    // v4.4 제자리 점프: 보드 끝에서 무릎을 굽혀 움츠렸다가(load) 탭 순간(rel) 탄성으로 튀어오른다
    const sp = game.spring || {};
    const rel = clamp(sp.kick || 0, 0, 1);
    const load = clamp((-sp.dip || 0) / 0.20, 0, 1) * (1 - Math.min(1, rel));
    hip = lerp(0.04, 0.82, load) - 0.16 * rel;
    knee = lerp(0.06, 1.24, load) - 0.24 * rel;
    ankle = -0.12 - 0.28 * load;
    // 팔: 뒤로 당겼다가(load) 발사 순간 위로 쓸어 올린다
    eL = lerp(0.14, 2.35, load) * (1 - 0.55 * rel); eR = 0.14 + (eL - 0.14) * 0.97;
    bL = bR = 0.18 + 0.22 * load;
    aL = aR = 0.26 + 0.18 * load;
    waistT = 0.03 + 0.26 * load; headT = -0.08 + 0.14 * load;
    cL = cR = CURL_SPRING; spL = spR = 0.035; thL = thR = 0.40;
  } else {
    eL = eR = 0.13 + Math.sin(t * 1.6) * 0.025; bL = bR = 0.15; aL = aR = 0.11;
    waistT = 0.0; headT = 0.0; hip = 0.03; knee = 0.05; ankle = -0.03;
    // 대기: 편안하게 살짝 굽힌 손
    cL = cR = CURL_READY; spL = spR = 0.03; thL = thR = 0.42;
  }
  const k = 1 - Math.exp(-13 * dt);
  const cur = D.parts.cur;
  const L = (key, target) => { const v = cur[key] == null ? target : lerp(cur[key], target, k); cur[key] = v; return v; };
  const H = L('hip', hip), K = L('knee', knee), A = L('ankle', ankle), W = L('waist', waistT), HD = L('head', headT);
  const pr = D.parts;
  for (const lg of [pr.legL, pr.legR]) { lg.hip.rotation.z = H; lg.kn.rotation.z = -K; lg.ft.rotation.z = A; }
  pr.armL.sh.rotation.z = L('eL', eL); pr.armL.sh.rotation.x = L('aL', aL); pr.armL.el.rotation.z = L('bL', bL);
  pr.armR.sh.rotation.z = L('eR', eR); pr.armR.sh.rotation.x = -L('aR', aR); pr.armR.el.rotation.z = L('bR', bR);
  pr.waist.rotation.z = W; pr.head.rotation.z = HD;
  const gT = (st === 'finished') ? 1 : 0;   // 결과 시점엔 고글을 이마로 올려 표정을 확 보여준다
  const G = L('gog', gT);
  if (pr.goggles) { pr.goggles.position.y = G * 0.050; pr.goggles.position.x = G * 0.012; }

  // ---- v3.1 손가락 포즈 적용 (양손)
  const applyHand = (arm, curl, spread, th) => {
    if (!arm || !arm.fingers) return;
    const hn = arm.side > 0 ? 'hl' : 'hr';
    const sp = L(hn + 'sp', spread);
    const tb = L(hn + 'th', th);
    arm.thumb.base.rotation.x = -arm.side * (0.52 + tb);
    arm.thumb.base.rotation.z = L(hn + 'tz', 0.30 + curl[0] * 0.55);
    arm.thumb.joints[0].rotation.z = L(hn + 'ta', curl[1] * 0.90);
    for (let f = 0; f < arm.fingers.length; f++) {
      const dg = arm.fingers[f];
      const fm = FINGER_FM[f];     // 소지일수록 살짝 더 말림
      dg.base.rotation.x = -Math.sign(dg.zRel) * arm.side * dg.spreadK * sp;
      dg.base.rotation.z = L(hn + 'f' + f + 'a', curl[0] * fm);
      dg.joints[0].rotation.z = L(hn + 'f' + f + 'b', curl[1] * fm);
      dg.joints[1].rotation.z = L(hn + 'f' + f + 'c', curl[2] * fm);
    }
  };
  applyHand(pr.armL, cL, spL, thL);
  applyHand(pr.armR, cR, spR, thR);
}

// v3.1 젖은 피부·수영복 광택 — 플라스틱 마네킹처럼 번들거리지 않게 절제 (입수 후 물에서 나오면 자연스럽게 젖은 톤)
export function updateDiverWet(dt) {
  if (!S.diver) return;
  const M = S.mat;
  const target = (game.state === 'finished') ? 1 : 0;
  S.diver.wetK += (target - S.diver.wetK) * Math.min(1, dt * 2.4);
  const w = S.diver.wetK;
  if (M.skin) { M.skin.roughness = lerp(0.50, 0.35, w); M.skin.clearcoat = lerp(0.06, 0.30, w); M.skin.clearcoatRoughness = lerp(0.60, 0.32, w); M.skin.envMapIntensity = (M.skin.userData.envBase || 0.42) * (1 + 0.26 * w); }
  if (M.suit) { M.suit.roughness = lerp(0.46, 0.29, w); M.suit.clearcoat = lerp(0.22, 0.48, w); M.suit.clearcoatRoughness = lerp(0.35, 0.22, w); M.suit.envMapIntensity = (M.suit.userData.envBase || 0.65) * (1 + 0.32 * w); }
  if (M.nail) { M.nail.roughness = lerp(0.36, 0.25, w); M.nail.clearcoat = lerp(0.2, 0.42, w); }
}

// v3.1 척추 굽힘 보정: 웅크리기(TUCK)로 허리가 굽으면 골반→머리 벡터가 몸통 축(S.angle)에서 벗어난다.
//   월드 벡터 = R(-a)(0,0.10) + R(-a+W)(0,0.49) → 유효 각도 = a − φ(W), φ(W)=atan2(0.49 sinW, 0.10+0.49 cosW)
//   LAYOUT 기본 허리각 W0=0.03에서의 미세 기울기를 0으로 놐아 "머리부터 수직 = 오차 0°" 기준을 유지한다.
export const WAIST_NEUTRAL = 0.03;
export function spineBendAngle(w) {
  const phi = (x) => Math.atan2(0.49 * Math.sin(x), 0.10 + 0.49 * Math.cos(x));
  return phi(w == null ? WAIST_NEUTRAL : w) - phi(WAIST_NEUTRAL);
}
export function getSpineBend() {
  if (!S.diver || !S.diver.parts || !S.diver.parts.cur) return 0;
  const w = S.diver.parts.cur.waist;
  // 펴진 LAYOUT(기본 W0=0.03) 이하의 미세 기울기는 0으로 — 웅크려 굽은 만큼만 양수 보정
  return Math.max(0, spineBendAngle(w == null ? WAIST_NEUTRAL : w));
}

export function updateDiver3(rawDt) {
  if (!S.diver) return;
  const D = S.diver, camera = RT.camera;
  const dx = pxToWX(game.diver.x), dy = diverVisY();
  S.lastDiverX = dx; S.lastDiverY = dy;
  D.root.position.set(dx, dy, 0);
  // 수면 부상 후에는 카메라(정면) 쪽으로 몸을 돌려 표정을 보여준다
  // v4.9: 도약 방향이 Back 이면 낙하 중 몸을 수면 쪽에 등지고(diveYaw = π) 돈다
  let yawT = game.diver.diveYaw || 0;
  if (game.state === 'finished' && game.surfacing && camera && !(game.replay && game.replay.active)) {
    const ddx = camera.position.x - D.root.position.x, ddz = camera.position.z - D.root.position.z;
    yawT = Math.atan2(-ddz, ddx);
  }
  const yk = 1 - Math.exp(-5.5 * (rawDt || 0.016));
  game.diver.yaw = game.diver.yaw == null ? yawT : lerp(game.diver.yaw, yawT, yk);
  // v4.9: 가로축 공중제비(Z) + 🌪️ 세로축 트위스트(몸통 로컬 Y) — 쿼터니언 합성 Rz(-angle) · Ry(yaw + twist)
  //      twist = 0 이면 기존 회전과 완전히 동일하다.
  const twist = game.diver.twist || 0;
  if (window.THREE && THREE.Quaternion) {
    if (!_QZ) { _QZ = new THREE.Quaternion(); _QT = new THREE.Quaternion(); _AXZ = new THREE.Vector3(0, 0, 1); _AXY = new THREE.Vector3(0, 1, 0); }
    _QZ.setFromAxisAngle(_AXZ, -game.diver.angle);
    _QT.setFromAxisAngle(_AXY, (game.diver.yaw || 0) + twist);
    D.root.quaternion.copy(_QZ).multiply(_QT);
  } else {
    D.root.rotation.z = -game.diver.angle;
    D.root.rotation.y = (game.diver.yaw || 0) + twist;
  }
  poseDiver(rawDt);
  updateDiverWet(rawDt || 0.016);
}
// v4.9 트위스트 렌더링용 재사용 쿼터니언(매 프레임 객체 할당 0)
let _QZ = null, _QT = null, _AXZ = null, _AXY = null;
