/* ============================================================================
   스카이스크래퍼 다이빙 v3.0 — diver.js
   다이버 모델(매끄러운 로프트 인체·수영복·수모·투명 고글) · 3단계 표정 데칼 · 배치기 손자국 · 포즈
   ============================================================================ */
import { TAU, clamp, lerp, smoothstep } from './constants.js';
import { S, RT } from './state.js';
import { loftGeo, patchGeo } from './loft.js';
import { roundRectPath } from './textures.js';
import { game, pxToWX, diverVisY } from './physics.js';

// ---- 표정 캔버스 (실시간 표정 텍스처)
export const FACE = { cv: null, ctx: null, tex: null, mood: '', belly: false, drawn: false };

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

export function drawFace(f, mood, belly) {
  const g = f.ctx, W = 512, H = 512;
  g.clearRect(0, 0, W, H);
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

export function setDiverMood(mood, bellyflop) {
  const f = getFaceCanvas();
  if (f.drawn && f.mood === mood && f.belly === !!bellyflop) return;
  f.mood = mood; f.belly = !!bellyflop; f.drawn = true;
  drawFace(f, mood, !!bellyflop);
  if (f.tex) f.tex.needsUpdate = true;
  if (S.diver && S.diver.parts) {
    if (S.diver.parts.slapFront) S.diver.parts.slapFront.visible = !!bellyflop;
    if (S.diver.parts.slapBack) S.diver.parts.slapBack.visible = !!bellyflop;
  }
}

// ------------------------------------------------------------------ 다이버 빌드 (v2.2 인체 유지 + v3.0 젖은 광택 파라미터)
export function buildDiver() {
  const scene = RT.scene;
  const root = new THREE.Group();
  const M = S.mat;
  const parts = { cur: {} };
  const mk = (geo, mat, parent) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false; parent.add(m); return m; };

  // ---- 골반(루트) : 자머(jammer) 수영복
  const pelSuit = [
    [-0.12, 0.050, 0.066, 0.004, 0],
    [-0.075, 0.098, 0.136, 0.0, 0],
    [-0.03, 0.118, 0.166, -0.006, 0],
    [0.05, 0.114, 0.164, 0.0, 0],
    [0.108, 0.106, 0.150, 0.004, 0]
  ];
  mk(loftGeo(pelSuit, 16, 28, { e: 2.35 }), M.suit, root);

  // ---- 허리 그룹(몸통·목·머리·팔)
  const waist = new THREE.Group(); waist.position.set(0, 0.10, 0); root.add(waist);
  parts.waist = waist;

  const torsoKeysAbs = [
    [0.020, 0.104, 0.150, 0.002, 0],
    [0.070, 0.102, 0.144, 0.004, 0],
    [0.140, 0.098, 0.134, 0.007, 0],
    [0.210, 0.104, 0.144, 0.011, 0],
    [0.290, 0.114, 0.158, 0.014, 0],
    [0.360, 0.122, 0.170, 0.014, 0],
    [0.420, 0.116, 0.186, 0.010, 0],
    [0.455, 0.108, 0.184, 0.008, 0],
    [0.485, 0.094, 0.152, 0.006, 0],
    [0.510, 0.078, 0.100, 0.004, 0],
    [0.532, 0.062, 0.064, 0.004, 0],
    [0.560, 0.053, 0.055, 0.005, 0],
    [0.590, 0.050, 0.052, 0.008, 0],
    [0.615, 0.048, 0.050, 0.008, 0]
  ];
  const torsoKeys = torsoKeysAbs.map(k => [k[0] - 0.10, k[1], k[2], k[3], k[4]]);
  mk(loftGeo(torsoKeys, 40, 28, { e: 2.3, capTop: false }), M.skin, waist);
  const torsoSuit = [
    [0.02, 0.109, 0.155, 0.002, 0],
    [0.10, 0.110, 0.153, 0.004, 0],
    [0.165, 0.104, 0.138, 0.006, 0],
    [0.174, 0.100, 0.136, 0.006, 0],
    [0.188, 0.100, 0.135, 0.006, 0]
  ].map(k => [k[0] - 0.10, k[1], k[2], k[3], k[4]]);
  mk(loftGeo(torsoSuit, 12, 28, { e: 2.35 }), M.suit, waist);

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
  mk(loftGeo(headKeys, 30, 28, { e: 2.1 }), M.skin, headG);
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
  mk(loftGeo(capKeys, 16, 26, { e: 2.1, capBottom: false }), M.cap, headG);
  // 고글 (투명 틴트 렌즈 — 눈이 보인다 + 결과 시 이마로 올림)
  const goggles = new THREE.Group(); headG.add(goggles); parts.goggles = goggles;
  const strap = mk(new THREE.TorusGeometry(0.086, 0.007, 8, 40), M.strap, goggles);
  strap.rotation.x = Math.PI / 2; strap.position.set(0.006, 0.106, 0); strap.scale.set(1.10, 0.98, 0.95);
  for (const s of [-1, 1]) {
    const rim = mk(new THREE.SphereGeometry(0.033, 18, 12), M.strap, goggles); rim.scale.set(0.26, 0.62, 1.0); rim.position.set(0.096, 0.107, s * 0.033);
    const lens = mk(new THREE.SphereGeometry(0.0315, 20, 14), M.lens, goggles); lens.scale.set(0.20, 0.575, 0.95); lens.position.set(0.101, 0.107, s * 0.033); lens.castShadow = false; lens.renderOrder = 3;
  }
  const bridge = mk(new THREE.BoxGeometry(0.012, 0.009, 0.014), M.strap, goggles); bridge.position.set(0.100, 0.109, 0);

  // 팔
  function makeArm(side) {
    const sh = new THREE.Group(); sh.position.set(0, 0.34, side * 0.176); sh.rotation.order = 'ZXY'; waist.add(sh);
    const ball = mk(new THREE.SphereGeometry(0.061, 20, 14), M.skin, sh); ball.scale.set(0.96, 0.90, 0.96);
    const up = [[-0.302, 0.030, 0.030, 0, 0], [-0.292, 0.039, 0.038, 0, 0], [-0.262, 0.040, 0.039, 0.001, 0], [-0.205, 0.044, 0.043, 0.002, 0], [-0.135, 0.051, 0.049, 0.002, 0], [-0.070, 0.057, 0.055, 0, 0], [-0.020, 0.059, 0.058, 0, 0], [0.020, 0.048, 0.048, 0, 0], [0.046, 0.022, 0.022, 0, 0]];
    mk(loftGeo(up, 20, 20, { e: 2.1 }), M.skin, sh);
    const el = new THREE.Group(); el.position.set(0, -0.30, 0); sh.add(el);
    mk(new THREE.SphereGeometry(0.043, 16, 12), M.skin, el);
    const fo = [[-0.262, 0.020, 0.030, 0, 0], [-0.250, 0.021, 0.028, 0, 0], [-0.225, 0.028, 0.027, 0, 0], [-0.180, 0.033, 0.032, 0.001, 0], [-0.120, 0.039, 0.038, 0.002, 0], [-0.060, 0.045, 0.043, 0.001, 0], [-0.010, 0.043, 0.042, 0, 0], [0.016, 0.030, 0.030, 0, 0]];
    mk(loftGeo(fo, 20, 20, { e: 2.1 }), M.skin, el);
    const hand = [[-0.186, 0.003, 0.010, 0, 0], [-0.170, 0.007, 0.024, 0, 0], [-0.125, 0.011, 0.036, 0, 0], [-0.075, 0.015, 0.043, 0, 0.002], [-0.030, 0.019, 0.040, 0, 0.002], [0.002, 0.020, 0.032, 0, 0], [0.020, 0.020, 0.030, 0, 0]];
    const hm = mk(loftGeo(hand, 16, 18, { e: 2.6 }), M.skin, el); hm.position.y = -0.248;
    const thumb = mk(new THREE.CapsuleGeometry(0.009, 0.028, 3, 8), M.skin, el); thumb.position.set(0.010, -0.290, side * 0.034); thumb.rotation.x = side * 0.45;
    return { sh, el, side };
  }
  parts.armL = makeArm(1); parts.armR = makeArm(-1);

  // 다리
  function makeLeg(side) {
    const hip = new THREE.Group(); hip.position.set(0, -0.02, side * 0.094); root.add(hip);
    const th = [[-0.468, 0.030, 0.030, 0, 0], [-0.455, 0.052, 0.050, 0, 0], [-0.40, 0.056, 0.053, 0.002, 0], [-0.34, 0.061, 0.058, 0.004, 0], [-0.22, 0.077, 0.072, 0.008, 0], [-0.10, 0.093, 0.088, 0.008, 0], [-0.02, 0.099, 0.095, 0.004, 0], [0.03, 0.094, 0.090, 0, 0], [0.06, 0.070, 0.070, 0, 0]];
    mk(loftGeo(th, 24, 24, { e: 2.15 }), M.skin, hip);
    const thSuit = [[-0.30, 0.068, 0.062, 0.006, 0], [-0.298, 0.070, 0.064, 0.006, 0], [-0.22, 0.086, 0.079, 0.008, 0], [-0.10, 0.102, 0.095, 0.008, 0], [-0.02, 0.106, 0.101, 0.004, 0], [0.035, 0.100, 0.095, 0, 0], [0.062, 0.074, 0.074, 0, 0]];
    mk(loftGeo(thSuit, 14, 22, { e: 2.15 }), M.suit, hip);
    const kn = new THREE.Group(); kn.position.set(0, -0.46, 0); hip.add(kn);
    const kb = mk(new THREE.SphereGeometry(0.050, 18, 14), M.skin, kn); kb.scale.set(1.0, 0.90, 0.95);
    const shin = [[-0.436, 0.015, 0.015, 0, 0], [-0.420, 0.027, 0.026, 0, 0], [-0.33, 0.033, 0.031, -0.002, 0], [-0.24, 0.043, 0.039, -0.010, 0], [-0.17, 0.053, 0.047, -0.014, 0], [-0.085, 0.051, 0.045, -0.010, 0], [-0.02, 0.048, 0.044, 0, 0], [0.014, 0.040, 0.038, 0, 0]];
    mk(loftGeo(shin, 22, 22, { e: 2.1 }), M.skin, kn);
    const ft = new THREE.Group(); ft.position.set(0, -0.43, 0); kn.add(ft);
    const ab = mk(new THREE.SphereGeometry(0.028, 14, 10), M.skin, ft); ab.position.set(0.002, 0.004, 0); ab.scale.set(1.05, 0.95, 0.95);
    const footKeys = [[-0.215, 0.003, 0.010, 0, 0], [-0.200, 0.008, 0.026, 0, 0], [-0.150, 0.016, 0.038, 0, 0], [-0.085, 0.026, 0.042, 0, 0], [-0.020, 0.036, 0.040, 0, 0], [0.030, 0.036, 0.036, 0, 0], [0.056, 0.022, 0.024, 0, 0]];
    const fm = mk(loftGeo(footKeys, 16, 18, { e: 2.3 }), M.skin, ft); fm.rotation.z = Math.PI / 2;
    return { hip, kn, ft, side };
  }
  parts.legL = makeLeg(1); parts.legR = makeLeg(-1);

  // 배치기 붉은 손자국 데칼 (배치기일 때만 표시)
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

// ------------------------------------------------------------------ 포즈 (v2.2 그대로)
export function poseDiver(dt) {
  const D = S.diver; if (!D) return;
  const p = game.diver.poseFactor, t = S.time;
  const st = game.state;
  const mood = (game.entry && game.entry.mood) || 'focus';
  const belly = !!(game.entry && game.entry.bellyflop);
  let hip, knee, ankle, waistT, headT;
  let eL, bL, aL, eR, bR, aR;
  if (st === 'diving') {
    const tk = smoothstep(0.10, 0.85, p);
    hip = lerp(0.045, 2.04, tk);
    knee = lerp(0.06, 2.36, tk);
    ankle = lerp(-1.08, -0.42, tk);
    const el = lerp(Math.PI - 0.05, 0.72, tk), bd = lerp(0.04, 0.30, tk), ad = lerp(0.30, 0.26, tk);
    eL = eR = el; bL = bR = bd; aL = aR = ad;
    waistT = lerp(0.03, 0.28, tk);
    headT = lerp(-0.14, 0.05, tk);
  } else if (st === 'finished') {
    const w1 = Math.sin(t * 2.1), w2 = Math.sin(t * 2.1 + 1.9);
    if (mood === 'happy') {
      hip = 0.10 + w1 * 0.05; knee = 0.18 + w2 * 0.07; ankle = -0.22;
      eL = 2.42 + Math.sin(t * 5.4) * 0.17; bL = 0.20 + Math.sin(t * 5.4 + 0.7) * 0.07; aL = -0.42;
      eR = 2.42 + Math.sin(t * 5.4 + 1.1) * 0.17; bR = 0.20 + Math.sin(t * 5.4 + 1.8) * 0.07; aR = -0.42;
      waistT = 0.02 + w1 * 0.025; headT = -0.06 + Math.sin(t * 3.1) * 0.03;
    } else if (mood === 'hurt') {
      hip = 0.72 + w1 * 0.06; knee = 1.05 + w2 * 0.08; ankle = -0.40;
      eL = 0.50 + w1 * 0.05; bL = 1.46 + w2 * 0.05; aL = 0.40;
      eR = 1.45 + Math.sin(t * 7.2) * 0.42; bR = 0.55; aR = -0.28;
      waistT = (belly ? 0.30 : 0.22) + w1 * 0.04; headT = 0.12;
    } else {
      hip = 0.18 + w1 * 0.05; knee = 0.28 + w2 * 0.07; ankle = -0.28;
      eL = 0.78 + Math.sin(t * 2.8) * 0.24; bL = 0.62 + Math.sin(t * 2.8 + 0.6) * 0.14; aL = -0.06;
      eR = 0.78 + Math.sin(t * 2.8 + 1.5) * 0.24; bR = 0.62 + Math.sin(t * 2.8 + 2.1) * 0.14; aR = -0.06;
      waistT = 0.04; headT = 0.03;
    }
  } else {
    eL = eR = 0.13 + Math.sin(t * 1.6) * 0.025; bL = bR = 0.15; aL = aR = 0.11;
    waistT = 0.0; headT = 0.0; hip = 0.03; knee = 0.05; ankle = -0.03;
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
}

// v3.0 젖은 피부·수영복 광택 (입수 후 물에서 나오면 roughness↓ clearcoat↑)
export function updateDiverWet(dt) {
  if (!S.diver) return;
  const M = S.mat;
  const target = (game.state === 'finished') ? 1 : 0;
  S.diver.wetK += (target - S.diver.wetK) * Math.min(1, dt * 2.4);
  const w = S.diver.wetK;
  if (M.skin) { M.skin.roughness = lerp(0.50, 0.24, w); M.skin.clearcoat = lerp(0.06, 0.55, w); M.skin.clearcoatRoughness = lerp(0.60, 0.18, w); M.skin.envMapIntensity = (M.skin.userData.envBase || 0.42) * (1 + 0.5 * w); }
  if (M.suit) { M.suit.roughness = lerp(0.46, 0.22, w); M.suit.clearcoat = lerp(0.22, 0.7, w); M.suit.clearcoatRoughness = lerp(0.35, 0.12, w); M.suit.envMapIntensity = (M.suit.userData.envBase || 0.65) * (1 + 0.5 * w); }
}

export function updateDiver3(rawDt) {
  if (!S.diver) return;
  const D = S.diver, camera = RT.camera;
  const dx = pxToWX(game.diver.x), dy = diverVisY();
  S.lastDiverX = dx; S.lastDiverY = dy;
  D.root.position.set(dx, dy, 0);
  D.root.rotation.z = -game.diver.angle;
  // 수면 부상 후에는 카메라(정면) 쪽으로 몸을 돌려 표정을 보여준다
  let yawT = 0;
  if (game.state === 'finished' && game.surfacing && camera) {
    const ddx = camera.position.x - D.root.position.x, ddz = camera.position.z - D.root.position.z;
    yawT = Math.atan2(-ddz, ddx);
  }
  const yk = 1 - Math.exp(-5.5 * (rawDt || 0.016));
  game.diver.yaw = game.diver.yaw == null ? yawT : lerp(game.diver.yaw, yawT, yk);
  D.root.rotation.y = game.diver.yaw || 0;
  poseDiver(rawDt);
  updateDiverWet(rawDt || 0.016);
}
