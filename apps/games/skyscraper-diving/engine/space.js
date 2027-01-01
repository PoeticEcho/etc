/* ============================================================================
   스카이스크래퍼 다이빙 v4.0 — space.js
   히든 우주 모드: 우주 배경(푸른 지구 곡면+대기 림 · 달 · 고리 달린 토성 · 별/은하수는 sky 셰이더) ·
   고도 구간(우주→재진입→성층권→대류권) 가중치 · 마하/열기 · 소닉붐 응축 원뿔 · 재진입 플라즈마 ·
   공중 링 · 수증기/연기 스프라이트 · 다이버 열 발광/그을음 · 우주왕복선 월드
   ============================================================================ */
import {
  TAU, clamp, lerp, damp, smoothstep, rng, makeCanvas,
  SPACE, spaceAltFromY, spaceMachFromAlt, spaceZones, SPACE_UNLOCK_KEY
} from './constants.js';
import { S, RT, CAM, W3D, Q, HOOKS } from './state.js';
import { game, pxToWX, resetGame } from './physics.js';
import { clearGroup, setEnvZone } from './world.js';
import { texFromCanvas } from './textures.js';
import { buildShuttle, createShuttleMats } from './shuttle.js';
import { AudioEngine } from './audio.js';
import { gfxToast, gfxSpaceQ } from './gfx.js';

const _v = { x: 0, y: 0, z: 0 };
const _pv = { x: 0, y: 0, z: 0 };
const _tmpV = { x: 0, y: 0, z: 0, m: null };

// 고도 구간 팔레트 (선형 RGB — sky 셰이더 유니폼과 같은 색공간)
const PAL = {
  strato: { top: [0.012, 0.024, 0.105], mid: [0.045, 0.075, 0.30], bot: [0.24, 0.16, 0.55], gnd: [0.035, 0.045, 0.16] },
  reentry: { top: [0.022, 0.012, 0.055], mid: [0.16, 0.055, 0.17], bot: [1.0, 0.44, 0.15], gnd: [0.25, 0.06, 0.03] },
  space: { top: [0.001, 0.001, 0.004], mid: [0.001, 0.002, 0.008], bot: [0.004, 0.008, 0.022], gnd: [0.0, 0.0, 0.002] }
};

// v4.1 천체(달·토성) 전용 셀프 셰이더 — 장면 조명(고도별 대기 색)에 물들지 않고 화면 기준 고정 태양(좌상단 앞쪽)으로
// 어떤 구간에서도 같은 3/4 달빛을 유지한다. (기존 MeshStandard는 재진입 구간에서 달이 검은 덩어리로 꺼졌다)
function makeSkyBodyMat(tex, opt) {
  opt = opt || {};
  return new THREE.ShaderMaterial({
    uniforms: { uMap: { value: tex }, uFade: { value: 1 }, uGain: { value: opt.gain == null ? 1.0 : opt.gain }, uAmb: { value: opt.amb == null ? 0.07 : opt.amb } },
    transparent: true, depthWrite: false, fog: false,
    vertexShader: `varying vec2 vUv; varying vec3 vNv; varying vec3 vVv;
      void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vNv = normalize(normalMatrix * normal); vVv = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D uMap; uniform float uFade, uGain, uAmb; varying vec2 vUv; varying vec3 vNv; varying vec3 vVv;
      void main(){
        vec3 tex = texture2D(uMap, vUv).rgb;
        vec3 N = normalize(vNv), V = normalize(vVv);
        vec3 L = normalize(vec3(-0.58, 0.60, 0.55));
        float day = smoothstep(-0.28, 0.62, dot(N, L));
        float limb = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.6);
        vec3 col = tex * uGain * (uAmb + 0.95 * day) + vec3(0.16, 0.24, 0.42) * limb * 0.30;
        gl_FragColor = vec4(col, uFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
}

export function isSpaceUnlocked() {
  try { return localStorage.getItem(SPACE_UNLOCK_KEY) === '1'; } catch (e) { return false; }
}
export function markSpaceUnlocked() {
  try { localStorage.setItem(SPACE_UNLOCK_KEY, '1'); } catch (e) {}
}

// ------------------------------------------------------------------ 초기화
export function initSpace() {
  if (!W3D.ok && !RT.scene) return null;
  const scene = RT.scene;
  const sp = {
    ready: false, modeActive: false,
    alt: SPACE.displayTop, mach: 0, heat: 0,
    wSpace: 1, wReentry: 0, wStrato: 0, wAtmo: 0,
    spaceK: 1, plasmaK: 0, hideWorld: false,
    sonicDone: false, sonicT: -1, boomCount: 0, vaporActive: false, vaporT: 0,
    steamMode: null, steamBurst: 0, charred: false, emitT: 0, puffAcc: 0, sparkAcc: 0, smokeAcc: 0, trailAcc: 0,
    prevMach: 0, prevRingY: null, backFade: 1,
    ringPool: [], puffs: [], sparks: null, base: null
  };
  S.space = sp;

  // ---- 재질 기준 색 보관 (열 발광/그을음에서 복원용)
  const M = S.mat || {};
  sp.base = {
    skinColor: M.skin ? M.skin.color.clone() : null,
    suitColor: M.suit ? M.suit.color.clone() : null,
    capColor: M.cap ? M.cap.color.clone() : null
  };

  // ================================================================ 우주 배경 (카메라 추적)
  const back = new THREE.Group(); back.name = 'spaceBack'; back.visible = false; scene.add(back);
  S.spaceBack = back;

  // ---- (1) 푸른 지구 곡면 + 대기 산란 림
  const R_E = 1500;
  const earthMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFade: { value: 1 } },
    fog: false,
    vertexShader: `varying vec3 vNw; varying vec3 vW; varying vec3 vL;
      void main(){ vL = normalize(position); vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vNw = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `varying vec3 vNw; varying vec3 vW; varying vec3 vL; uniform float uTime, uFade;
      float eh(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
      float evn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        float a = eh(i), b = eh(i+vec3(1,0,0)), c = eh(i+vec3(0,1,0)), d = eh(i+vec3(1,1,0));
        float e = eh(i+vec3(0,0,1)), g = eh(i+vec3(1,0,1)), h = eh(i+vec3(0,1,1)), k = eh(i+vec3(1,1,1));
        return mix(mix(mix(a,b,f.x), mix(c,d,f.x), f.y), mix(mix(e,g,f.x), mix(h,k,f.x), f.y), f.z); }
      float efbm(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * evn(p); p = p * 2.03 + vec3(1.7, 9.2, 3.3); a *= 0.5; } return s; }
      void main(){
        vec3 n0 = normalize(vL);
        float eang = uTime * 0.012;
        vec3 nr = vec3(n0.x * cos(eang) - n0.z * sin(eang), n0.y, n0.x * sin(eang) + n0.z * cos(eang));
        // 시선이 닿는 극지방(로컬 +Y)을 중위도로 돌려 대륙·구름이 보이게
        float tx = 1.02;
        vec3 n = vec3(nr.x, nr.y * cos(tx) - nr.z * sin(tx), nr.y * sin(tx) + nr.z * cos(tx));
        float cont = efbm(n * 5.0 + vec3(0.0, 1.5, 4.0));
        float land = smoothstep(0.52, 0.60, cont);
        float cl = efbm(n * 6.2 + vec3(uTime * 0.010, 0.4, 2.0));
        float clouds = smoothstep(0.58, 0.70, cl);
        vec3 ocean = mix(vec3(0.004, 0.026, 0.14), vec3(0.020, 0.095, 0.32), efbm(n * 9.0));
        vec3 landC = mix(vec3(0.030, 0.10, 0.032), vec3(0.22, 0.18, 0.09), efbm(n * 11.0 + 2.0));
        vec3 surf = mix(ocean, landC, land);
        surf = mix(surf, vec3(0.62, 0.66, 0.72), clouds * 0.9);
        float ice = smoothstep(0.86, 0.94, abs(n.y));
        surf = mix(surf, vec3(0.62, 0.68, 0.76), ice);
        vec3 N = normalize(vNw), V = normalize(cameraPosition - vW);
        vec3 L = normalize(vec3(-0.35, 0.80, 0.48));
        float ndl = max(dot(N, L), 0.0);
        float day = smoothstep(0.0, 0.32, ndl);
        vec3 col = surf * (0.015 + 0.86 * day);
        float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.4);
        col += vec3(0.06, 0.24, 0.70) * rim * (0.15 + 0.55 * day);
        float rim2 = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 7.0);
        col += vec3(0.30, 0.62, 1.05) * rim2 * (0.50 + 0.65 * day);
        gl_FragColor = vec4(col * uFade, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const earth = new THREE.Mesh(new THREE.SphereGeometry(R_E, 48, 32), earthMat);
  earth.position.set(0, -R_E - 46, 0); earth.frustumCulled = false; earth.renderOrder = -6;
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: { uFade: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide, fog: false,
    vertexShader: `varying vec3 vNw; varying vec3 vW; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vNw = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `varying vec3 vNw; varying vec3 vW; uniform float uFade;
      void main(){ vec3 N = normalize(vNw); vec3 V = normalize(cameraPosition - vW);
        float rim = pow(1.0 - abs(dot(N, V)), 4.4);
        vec3 col = vec3(0.22, 0.56, 1.08) * rim * 0.95 * uFade;
        gl_FragColor = vec4(col, 1.0);
      }`
  });
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(R_E * 1.035, 48, 32), atmoMat);
  atmo.position.copy(earth.position); atmo.frustumCulled = false; atmo.renderOrder = -5;
  const earthG = new THREE.Group(); earthG.add(earth); earthG.add(atmo); back.add(earthG);

  // ---- (2) 달 (크레이터 텍스처 + 음영)
  const moonCv = makeCanvas(512, 256, (g, w, h) => {
    const r = rng(31337);
    g.fillStyle = '#c9c7c0'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) {   // 마리아(어두운 현무암 평원) — v4.1: 달 그림자처럼 보이지 않게 완만하게
      const x = w * (0.08 + r() * 0.84), y = h * (0.24 + r() * 0.5), rad = w * (0.025 + r() * 0.045);
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(118,120,128,0.50)'); gr.addColorStop(0.55, 'rgba(124,126,132,0.30)'); gr.addColorStop(1, 'rgba(124,126,132,0)');
      g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, rad * 1.2, rad * 0.8, r() * 3, 0, TAU); g.fill();
    }
    for (let i = 0; i < 150; i++) {  // 크레이터
      const x = r() * w, y = r() * h, rad = 1.5 + Math.pow(r(), 2.4) * 13;
      g.fillStyle = 'rgba(88,90,98,' + (0.28 + r() * 0.3).toFixed(2) + ')';
      g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(240,240,232,' + (0.35 + r() * 0.3).toFixed(2) + ')'; g.lineWidth = Math.max(0.8, rad * 0.20);
      g.beginPath(); g.arc(x, y, rad, Math.PI * 0.9, Math.PI * 0.9 + Math.PI * 1.1); g.stroke();
      g.fillStyle = 'rgba(232,232,224,0.30)';
      g.beginPath(); g.arc(x - rad * 0.24, y - rad * 0.22, rad * 0.55, 0, TAU); g.fill();
    }
    for (let i = 0; i < 2200; i++) { const v = r() < 0.5 ? 235 : 70; g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.05)'; g.fillRect(r() * w, r() * h, 1.5, 1.5); }
  });
  const moonMat = makeSkyBodyMat(texFromCanvas(moonCv, { srgb: true }), { gain: 1.18, amb: 0.05 });
  const moon = new THREE.Mesh(new THREE.SphereGeometry(108, 32, 24), moonMat);
  moon.position.set(1460, 282, -823); moon.rotation.y = 0.6; moon.frustumCulled = false; moon.renderOrder = -4; back.add(moon);

  // ---- (3) 고리 달린 토성 (줄무늬 행성 + 반투명 고리 + 틸트)
  const satCv = makeCanvas(512, 256, (g, w, h) => {
    const r = rng(909); const bands = ['#ead6a6', '#d9b77e', '#cfa568', '#e7c993', '#b98f57', '#f1e1b8', '#d3ab6d'];
    let y = 0, bi = 0;
    while (y < h) { const bh = 5 + Math.floor(r() * 20); g.fillStyle = bands[bi % bands.length]; g.fillRect(0, y, w, bh + 1); y += bh; bi++; }
    for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(255,255,255,' + (r() * 0.06).toFixed(3) + ')'; const yy = r() * h; g.fillRect(0, yy, w, 1 + r() * 2); }
    for (let i = 0; i < 160; i++) { g.fillStyle = 'rgba(80,50,20,' + (r() * 0.07).toFixed(3) + ')'; const yy = r() * h; g.fillRect(r() * w, yy, 20 + r() * 70, 1 + r() * 2); }
    // 극지 푸른빛
    let gr = g.createLinearGradient(0, 0, 0, h * 0.12); gr.addColorStop(0, 'rgba(120,150,170,0.55)'); gr.addColorStop(1, 'rgba(120,150,170,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h * 0.12);
    gr = g.createLinearGradient(0, h, 0, h * 0.88); gr.addColorStop(0, 'rgba(120,150,170,0.55)'); gr.addColorStop(1, 'rgba(120,150,170,0)');
    g.fillStyle = gr; g.fillRect(0, h * 0.88, w, h * 0.12);
  });
  const satMat = makeSkyBodyMat(texFromCanvas(satCv, { srgb: true }), { gain: 1.12, amb: 0.10 });
  const satRingCv = makeCanvas(256, 256, (g, w) => {
    const cx = w / 2, cy = w / 2;
    const r = rng(4242);
    // v4.1: RingGeometry 의 UV 는 외반지름을 0.5(픽셀 128)로 정규화한다 — 고리 픽셀 반지름을 66~127 로 그려야
    //        고리 지오메트리(118~226)와 정확히 포개진다. (v4.0은 rr*0.5 = 33~63px — 행성에 가려 고리가 안 보였다)
    for (let rr = 66; rr <= 127; rr += 0.5) {
      const u = (rr - 66) / 61;
      let a = 0.55 + 0.35 * Math.sin(u * 38) * Math.sin(u * 11);
      if (u > 0.42 && u < 0.50) a = 0.06;          // 카시니 간극
      if (u < 0.06) a *= u / 0.06;
      if (u > 0.94) a *= (1 - u) / 0.06;
      const t = 0.78 + 0.2 * r();
      g.strokeStyle = 'rgba(' + Math.round(228 * t) + ',' + Math.round(206 * t) + ',' + Math.round(168 * t) + ',' + clamp(a, 0, 1).toFixed(3) + ')';
      g.lineWidth = 0.7; g.beginPath(); g.arc(cx, cy, rr, 0, TAU); g.stroke();
    }
  });
  const satRingMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(satRingCv), transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: true });
  satRingMat.map.colorSpace = THREE.SRGBColorSpace;
  const saturn = new THREE.Group();
  const satTilt = new THREE.Group();
  const satPlanet = new THREE.Mesh(new THREE.SphereGeometry(92, 40, 28), satMat);
  const satRings = new THREE.Mesh(new THREE.RingGeometry(118, 226, 72, 1), satRingMat);
  satRings.rotation.x = -Math.PI / 2;
  const satSpin = new THREE.Group(); satSpin.add(satPlanet); satSpin.add(satRings);
  satTilt.rotation.z = 0.42; satTilt.rotation.x = 0.32;
  satTilt.add(satSpin);
  saturn.add(satTilt);
  saturn.position.set(116, 193, -1633); saturn.frustumCulled = false;
  satPlanet.renderOrder = -4; satRings.renderOrder = -3;
  back.add(saturn);
  sp.backdrop = { group: back, earthG, earth, atmo, earthMat, atmoMat, moon, moonMat, saturn, satPlanet, satRings, satMat, satRingMat, satSpin, satTilt, R_E };

  // ================================================================ 공중 링 (황금/청록)
  const rg = new THREE.Group(); rg.name = 'skyRings'; scene.add(rg);
  S.ringGroup = rg;
  const ringGeo = new THREE.TorusGeometry(2.7, 0.15, 12, 60);
  const ringGlowGeo = new THREE.TorusGeometry(2.7, 0.42, 8, 44);
  for (let i = 0; i < 5; i++) {
    const gold = i % 2 === 0;
    const mat = new THREE.MeshBasicMaterial({ color: gold ? 0xffd24a : 0x5fe9ff, transparent: true, opacity: 0.95, fog: false });
    const gmat = new THREE.MeshBasicMaterial({ color: gold ? 0xffb02e : 0x35c9ff, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const grp = new THREE.Group();
    const m1 = new THREE.Mesh(ringGeo, mat); m1.frustumCulled = false;
    const m2 = new THREE.Mesh(ringGlowGeo, gmat); m2.frustumCulled = false;
    grp.add(m1); grp.add(m2); grp.visible = false;
    rg.add(grp);
    sp.ringPool.push({ grp, mat, gmat, gold, active: false, passed: false, missed: false, x: 0, y: 0, z: 0, phase: i * 1.3, fade: 1, index: i });
  }

  // ================================================================ 재진입 플라즈마 불꽃 (보우 쇼크 콘)
  const plasmaG = new THREE.Group(); plasmaG.visible = false; scene.add(plasmaG);
  const plasmaMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uK: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uTime, uK;
      void main(){
        float s = clamp(vUv.y, 0.0, 1.0);
        float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.4);
        float streak = 0.55 + 0.45 * sin(vUv.x * 46.0 + uTime * 26.0 + vUv.y * 22.0);
        vec3 col = mix(vec3(1.0, 0.24, 0.03), vec3(1.0, 0.62, 0.14), smoothstep(0.0, 0.62, s));
        col = mix(col, vec3(0.72, 0.20, 0.95), smoothstep(0.70, 1.0, s) * 0.70);
        float grad = sin(clamp(s, 0.0, 1.0) * 3.14159);
        float a = uK * (0.22 + fres * 1.15) * streak * (0.30 + 0.70 * grad);
        // v5.0: 재진입 플라즈마를 HDR(×2.6~×5)로 올려 블룸 임계값(3.2)을 넘게 한다
        gl_FragColor = vec4(col * (2.6 + fres * 2.6), clamp(a, 0.0, 1.0));
      }`
  });
  const plasmaCone = new THREE.Mesh(new THREE.ConeGeometry(1.55, 4.8, 28, 12, true), plasmaMat);
  plasmaCone.rotation.x = Math.PI; plasmaCone.frustumCulled = false; plasmaCone.renderOrder = 12;
  plasmaG.add(plasmaCone);
  const plasmaCapMat = new THREE.MeshBasicMaterial({ color: 0xff7a22, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  plasmaCapMat.color.setRGB(6.0, 1.8, 0.28);   // v5.0 HDR 이미시브
  const plasmaCap = new THREE.Mesh(new THREE.SphereGeometry(0.82, 18, 12), plasmaCapMat);
  plasmaCap.position.set(0, -1.5, 0); plasmaCap.scale.set(1, 0.72, 1); plasmaCap.frustumCulled = false; plasmaCap.renderOrder = 12;
  plasmaG.add(plasmaCap);
  const plasmaHaloMat = new THREE.SpriteMaterial({ map: S.tex.halo, color: 0xff8a3a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, fog: false });
  plasmaHaloMat.color.setRGB(4.6, 1.65, 0.6);   // v5.0 HDR 이미시브 후광
  const plasmaHalo = new THREE.Sprite(plasmaHaloMat);
  plasmaHalo.position.set(0, -1.45, 0); plasmaHalo.scale.set(4.3, 4.3, 1); plasmaHalo.frustumCulled = false; plasmaHalo.renderOrder = 11;
  plasmaG.add(plasmaHalo);
  sp.plasma = { group: plasmaG, cone: plasmaCone, mat: plasmaMat, cap: plasmaCap, capMat: plasmaCapMat, halo: plasmaHalo, haloMat: plasmaHaloMat };

  // ================================================================ 소닉붐 응축 원뿔 (Vapor Cone) + 확산 링
  const vaporG = new THREE.Group(); vaporG.visible = false; scene.add(vaporG);
  const vaporMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOp: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide, fog: false,
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uTime, uOp;
      void main(){
        float s = clamp(vUv.y, 0.0, 1.0);
        float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.2);
        float bands = 0.55 + 0.45 * sin(s * 22.0 - uTime * 26.0 + vUv.x * 8.0);
        float a = uOp * (0.20 + 0.55 * fres) * (0.30 + 0.70 * s) * bands;
        gl_FragColor = vec4(vec3(0.93, 0.97, 1.0) * 3.8, clamp(a, 0.0, 0.92));
      }`
  });
  const vaporCone = new THREE.Mesh(new THREE.ConeGeometry(1.38, 3.1, 32, 10, true), vaporMat);
  vaporCone.rotation.x = Math.PI; vaporCone.frustumCulled = false; vaporCone.renderOrder = 13;
  vaporG.add(vaporCone);
  const vaporRingMat = new THREE.MeshBasicMaterial({ color: 0xf2fbff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  vaporRingMat.color.setRGB(4.2, 4.5, 4.8);   // v5.0 소닉붐 확산 링 HDR
  const vaporRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.055, 8, 56), vaporRingMat);
  vaporRing.frustumCulled = false; vaporRing.renderOrder = 13;
  vaporG.add(vaporRing);
  sp.vapor = { group: vaporG, cone: vaporCone, mat: vaporMat, ring: vaporRing, ringMat: vaporRingMat };

  // ================================================================ 스파크/버스트 파티클 (Points, Additive)
  {
    const MAX = 520;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 3), size = new Float32Array(MAX), alpha = new Float32Array(MAX);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    geo.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uPxScale: { value: 800 } },
      vertexShader: `attribute vec3 aColor; attribute float aSize; attribute float aAlpha; varying vec3 vC; varying float vA; uniform float uPxScale;
        void main(){ vC = aColor; vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = clamp(aSize * uPxScale / max(-mv.z, 0.1), 1.0, 240.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard; float a = smoothstep(0.5, 0.05, d); a = a * a * vA; gl_FragColor = vec4(vC, a); }`,
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, toneMapped: true, fog: false
    });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = 12; scene.add(pts);
    sp.sparks = { geo, pos, col, size, alpha, mat, MAX, list: [], pts };
  }

  // ================================================================ 수증기/연기 스프라이트 풀
  {
    const pg = new THREE.Group(); pg.name = 'steamPuffs'; scene.add(pg);
    sp.puffGroup = pg;
    const N = 96;
    for (let i = 0; i < N; i++) {
      const mat = new THREE.SpriteMaterial({ map: S.tex.cloudPuff, transparent: true, opacity: 0, depthWrite: false, fog: false, color: 0xffffff });
      const spr = new THREE.Sprite(mat); spr.visible = false; spr.frustumCulled = false; spr.renderOrder = 14;
      pg.add(spr);
      sp.puffs.push({ spr, mat, active: false, age: 0, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 1, s1: 2, op: 0.5, rot: 0, rotV: 0, kind: 'steam' });
    }
  }

  sp.ready = true;
  return sp;
}

// ------------------------------------------------------------------ 우주왕복선 월드
export function buildSpaceWorld(H) {
  if (!W3D.ok) return;
  if (W3D.style === 'space' && Math.abs(W3D.worldH - H) < 0.01 && RT.towerGroup && RT.towerGroup.children.length) return;
  W3D.worldH = H; W3D.style = 'space';
  clearGroup(RT.towerGroup);
  if (!S.shuttleMats) S.shuttleMats = createShuttleMats();
  const sh = buildShuttle(RT.towerGroup, H, S.shuttleMats);
  S.shuttle = sh;
  try { setEnvZone(S.todEnvBase || 0); } catch (e) {}
  CAM.init = false; CAM.freeze = null;
}

// ------------------------------------------------------------------ 명목 낙하 궤적 (링 배치용 — 기본 점프/도움닫기 설정과 동일한 물리)
function nominalPath(H, vy0, vx0) {
  let vy = vy0, vx = vx0, y3 = H, x3 = 3.25;
  const pts = [[H, 3.25]];
  for (let f = 0; f < 5000 && y3 > 0; f++) {
    vy += 0.25; vx *= 0.995; vy *= 0.998;
    x3 += vx / 20; y3 -= vy / 20;
    pts.push([y3, x3]);
  }
  return pts;
}
function pathXAt(pts, ty) {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if ((a[0] >= ty && b[0] <= ty)) {
      const t = (a[0] - ty) / Math.max(1e-6, a[0] - b[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return pts.length ? pts[pts.length - 1][1] : 3.25;
}
export function setupRings(H) {
  const sp = S.space; if (!sp || !sp.ringPool) return;
  const rings = game.rings;
  rings.list.length = 0; rings.combo = 0; rings.best = 0; rings.bonus = 0; rings.passed = 0; rings.total = 0;
  sp.prevRingY = null;
  for (const r of sp.ringPool) { r.active = false; r.passed = false; r.missed = false; r.grp.visible = false; r.fade = 1; r.mat.opacity = 0.95; r.gmat.opacity = 0.26; }
  const uiJump = typeof document !== 'undefined' ? document.getElementById('inp-jump') : null;
  const uiRun = typeof document !== 'undefined' ? document.getElementById('inp-run') : null;
  const jumpP = uiJump ? (parseInt(uiJump.value, 10) || 50) / 100 : 0.5;
  const runP = uiRun ? (parseInt(uiRun.value, 10) || 50) / 100 : 0.5;
  const vy0 = -(3 + jumpP * 5), vx0 = (2 + runP * 4);
  const pts = nominalPath(H, vy0, vx0);
  const ys = [];
  if (game.spaceMode) {
    ys.push(980, 800, 620, 430, 240);          // 성층권 하단 ~ 도심(3D y = 12km→0 구간과 함께)
  } else if (H >= 300) {
    const n = H >= 600 ? 5 : 3;
    const top = H * 0.80, bot = Math.max(70, H * 0.12);
    for (let i = 0; i < n; i++) ys.push(lerp(top, bot, n === 1 ? 0 : i / (n - 1)));
  }
  for (let i = 0; i < ys.length && i < sp.ringPool.length; i++) {
    const r = sp.ringPool[i];
    r.y = ys[i]; r.x = pathXAt(pts, r.y); r.z = 0;
    r.active = true; r.passed = false; r.missed = false; r.fade = 1;
    r.grp.position.set(r.x, r.y, 0); r.grp.visible = true; r.grp.scale.setScalar(1);
    r.mat.opacity = 0.95; r.gmat.opacity = 0.26;
    rings.list.push(r); rings.total++;
  }
}

// ------------------------------------------------------------------ 상태 초기화
export function resetSpaceState() {
  const sp = S.space; if (!sp) return;
  sp.alt = SPACE.displayTop; sp.mach = 0; sp.heat = 0;
  sp.wSpace = 1; sp.wReentry = 0; sp.wStrato = 0; sp.wAtmo = 0;
  sp.spaceK = game.spaceMode ? 1 : 0; sp.plasmaK = 0;
  sp.sonicDone = false; sp.sonicT = -1; sp.vaporActive = false; sp.vaporT = 0;
  sp.steamMode = null; sp.steamBurst = 0; sp.emitT = 0; sp.puffAcc = 0; sp.sparkAcc = 0; sp.smokeAcc = 0; sp.trailAcc = 0;
  sp.prevMach = 0; sp.prevRingY = null; sp.prevDy = null; sp.hotArmed = false;
  sp.hideWorld = !!game.spaceMode;
  game.space.heat = 0; game.space.maxMach = 0; game.space.sonicDone = false; game.space.charred = false; game.space.steam = null; game.space.spins = 0;
  game.rings.combo = 0; game.rings.best = 0; game.rings.bonus = 0; game.rings.passed = 0; game.rings.total = 0; game.rings.list.length = 0;
  sp.charred = false;
  restoreCharred();
  applyHeatVisual(0);
  if (sp.ringPool) for (const r of sp.ringPool) { r.active = false; r.passed = false; r.missed = false; r.grp.visible = false; }
  if (sp.puffs) for (const p of sp.puffs) { p.active = false; p.spr.visible = false; }
  if (sp.sparks) { sp.sparks.list.length = 0; sp.sparks.geo.setDrawRange(0, 0); }
  if (sp.plasma) sp.plasma.group.visible = false;
  if (sp.vapor) sp.vapor.group.visible = false;
  const wr = document.getElementById('hud-reentry'); if (wr) wr.classList.remove('show');
  const hs = document.getElementById('hud-space'); if (hs) hs.classList.add('hidden');
}

// ------------------------------------------------------------------ 모드 전환
export function setSpaceMode(on) {
  const want = !!on && isSpaceUnlocked();
  if (game.spaceMode === want) { if (HOOKS_SYNC) HOOKS_SYNC(); return; }
  game.spaceMode = want;
  resetGame(true);
  if (HOOKS_SYNC) HOOKS_SYNC();
  try { gfxToast(want ? '🚀 우주 모드 ON — 카르만 라인 100km' : '🏙️ 지구 모드 — 다이빙 높이 10~850m'); } catch (e) {}
}
let HOOKS_SYNC = null;
export function setSpaceSyncHook(fn) { HOOKS_SYNC = fn; }

// ------------------------------------------------------------------ 열 발광 / 그을음 재질
function applyHeatVisual(h) {
  const sp = S.space; if (!sp || !S.mat) return;
  const M = S.mat;
  h = clamp(h || 0, 0, 1);
  const ch = sp.charred;
  if (M.skin) {
    M.skin.emissive.setRGB(ch ? 0.42 : 1.0 * 0.95, ch ? 0.07 : lerp(0.42, 0.08, h), ch ? 0.03 : lerp(0.10, 0.015, h));
    M.skin.emissiveIntensity = ch ? 0.30 : h * 2.7;
  }
  if (M.suit) {
    M.suit.emissive.setRGB(ch ? 0.26 : 0.95, ch ? 0.04 : lerp(0.36, 0.07, h), ch ? 0.02 : lerp(0.08, 0.015, h));
    M.suit.emissiveIntensity = ch ? 0.22 : h * 1.7;
  }
  if (M.cap) {
    M.cap.emissive.setRGB(ch ? 0.26 : 0.95, ch ? 0.04 : lerp(0.36, 0.07, h), ch ? 0.02 : lerp(0.08, 0.015, h));
    M.cap.emissiveIntensity = ch ? 0.22 : h * 1.5;
  }
  // 고열 시 피부/수영복 확산광을 붉게 (기준색에서 보간)
  const b = sp.base;
  if (b && b.skinColor && M.skin) {
    if (ch) M.skin.color.setHex(0x5a352b);
    else { M.skin.color.copy(b.skinColor); if (h > 0.01) M.skin.color.lerp(_cRed, h * 0.72); }
  }
  if (b && b.suitColor && M.suit) {
    if (ch) M.suit.color.setHex(0x8d786e);
    else { M.suit.color.copy(b.suitColor); if (h > 0.01) M.suit.color.lerp(_cRed, h * 0.55); }
  }
  if (b && b.capColor && M.cap) {
    if (ch) M.cap.color.setHex(0x6f4c40);
    else { M.cap.color.copy(b.capColor); if (h > 0.01) M.cap.color.lerp(_cRed, h * 0.62); }
  }
}
const _cRed = { r: 1, g: 0.22, b: 0.08 };
function restoreCharred() {
  const sp = S.space; if (!sp || !S.mat) return;
  const M = S.mat, b = sp.base;
  sp.charred = false; game.space.charred = false;
  if (b) {
    if (b.skinColor && M.skin) M.skin.color.copy(b.skinColor);
    if (b.suitColor && M.suit) M.suit.color.copy(b.suitColor);
    if (b.capColor && M.cap) M.cap.color.copy(b.capColor);
  }
  if (M.skin) { M.skin.emissive.setRGB(0, 0, 0); M.skin.emissiveIntensity = 0; }
  if (M.suit) { M.suit.emissive.setRGB(0, 0, 0); M.suit.emissiveIntensity = 0; }
  if (M.cap) { M.cap.emissive.setRGB(0, 0, 0); M.cap.emissiveIntensity = 0; }
}
export function applyCharred() {
  const sp = S.space; if (!sp) return;
  sp.charred = true; game.space.charred = true;
  applyHeatVisual(0);
}

// ------------------------------------------------------------------ 파티클 / 퍼프 스폰
function spawnSpark(x, y, z, o) {
  const sk = S.space.sparks; if (!sk || sk.list.length >= sk.MAX) return;
  sk.list.push({ x, y, z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, life: o.life || 0.7, age: 0, size: o.size || 0.1, r: o.r, g: o.g, b: o.b, drag: o.drag || 0.2 });
}
function spawnPuff(x, y, z, o) {
  const sp = S.space; if (!sp || !sp.puffs.length) return;
  let p = null;
  for (let i = 0; i < sp.puffs.length; i++) { if (!sp.puffs[i].active) { p = sp.puffs[i]; break; } }
  if (!p) { p = sp.puffs[0]; for (let i = 1; i < sp.puffs.length; i++) if (sp.puffs[i].age / sp.puffs[i].life > p.age / p.life) p = sp.puffs[i]; }
  p.active = true; p.age = 0; p.life = o.life || 1.6;
  p.x = x; p.y = y; p.z = z; p.vx = o.vx || 0; p.vy = o.vy || 0; p.vz = o.vz || 0;
  p.s0 = o.s0 || 1; p.s1 = o.s1 || 2; p.op = o.op == null ? 0.5 : o.op;
  p.rot = Math.random() * TAU; p.rotV = (Math.random() - 0.5) * 1.4; p.kind = o.kind || 'steam';
  p.mat.color.setHex(o.color == null ? 0xffffff : o.color);
  p.mat.opacity = 0; p.mat.rotation = p.rot;
  p.spr.visible = true; p.spr.scale.set(p.s0, p.s0 * 0.92, 1);
  p.spr.position.set(x, y, z);
}

// ------------------------------------------------------------------ 입수 수증기 폭발 / 결과 반전 엔딩
export function onSpaceEntry(wx, splashSize, isRip) {
  if (!game.spaceMode) return false;
  const sp = S.space; if (!sp) return false;
  const heat = game.space.heat;
  if (heat <= 0.18) return false;
  // v4.2: 자동 품질 단계에 따라 수증기 폭발 퍼프 수를 조절 (level 0=100% · level 3=33%)
  const q = gfxSpaceQ();
  sp.steamBurst++;
  game.space.steam = true;
  // (1) 거대한 하얀 수증기 기둥 (초반부터 높게 솟음)
  for (let i = 0; i < Math.max(9, Math.round(26 * q.puff)); i++) {
    const tallY = (i % 3 === 0) ? 1.6 + Math.random() * 4.2 : 0.2 + Math.random() * 1.8;
    spawnPuff(wx + (Math.random() - 0.5) * 1.9, tallY, (Math.random() - 0.5) * 1.9, {
      kind: 'steam', vx: (Math.random() - 0.5) * 0.8, vy: 2.4 + Math.random() * 6.2, vz: (Math.random() - 0.5) * 0.8,
      life: 1.0 + Math.random() * 0.9, s0: 1.5 + Math.random() * 1.3, s1: 4.4 + Math.random() * 3.4, op: 0.55, color: 0xffffff
    });
  }
  // (2) 사방으로 퍼지는 미스트
  const n2 = Math.max(7, Math.round(22 * q.puff));
  for (let i = 0; i < n2; i++) {
    const a = (i / n2) * TAU + Math.random() * 0.3, rad = 1.2 + Math.random() * 5.6;
    spawnPuff(wx + Math.cos(a) * rad, 0.3 + Math.random() * 1.6, Math.sin(a) * rad, {
      kind: 'steam', vx: Math.cos(a) * (1.0 + Math.random() * 2.4), vy: 0.8 + Math.random() * 2.8, vz: Math.sin(a) * (1.0 + Math.random() * 2.4),
      life: 0.9 + Math.random() * 0.9, s0: 1.3 + Math.random() * 0.9, s1: 3.8 + Math.random() * 3.0, op: 0.40, color: 0xf6fbff
    });
  }
  // (3) 큰 안개 덩어리
  for (let i = 0; i < Math.max(2, Math.round(5 * q.puff)); i++) {
    spawnPuff(wx + (Math.random() - 0.5) * 4, 1.2 + Math.random() * 2.5, (Math.random() - 0.5) * 3, {
      kind: 'steam', vx: (Math.random() - 0.5) * 0.8, vy: 0.6 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 0.8,
      life: 1.2 + Math.random() * 0.8, s0: 3.0, s1: 10.5 + Math.random() * 2.5, op: 0.28, color: 0xf4faff
    });
  }
  return true;
}

export function onSpaceResult(mood, flopType, isRip) {
  if (!game.spaceMode) return;
  const sp = S.space; if (!sp) return;
  sp.emitT = 0; sp.puffAcc = 0; sp.smokeAcc = 0;
  if (mood === 'happy') sp.steamMode = 'happy';
  else if (mood === 'ok') sp.steamMode = 'light';
  else {
    sp.steamMode = 'smoke'; applyCharred();
    // 배치기 엔딩: 남아 있던 하얀 입수 수증기를 정리해 검은 연기 퐁퐁이 또렷하게 보이게
    for (let i = 0; i < sp.puffs.length; i++) { const p = sp.puffs[i]; if (p.active && p.kind === 'steam') { p.active = false; p.spr.visible = false; } }
  }
}

// ------------------------------------------------------------------ 소닉붐 킥 (Mach 1.0 돌파)
function triggerSonicBoom(dx, dy) {
  const sp = S.space; if (!sp) return;
  sp.sonicDone = true; game.space.sonicDone = true;
  sp.sonicT = S.time || 0; sp.boomCount++;
  sp.vaporActive = true; sp.vaporT = 0;
  CAM.shake = Math.max(CAM.shake || 0, 1.15);
  try { AudioEngine.sonicBoom(); } catch (e) {}
  try { if (HOOKS.domBoom) HOOKS.domBoom(); } catch (e) {}
  // 응축 미스트 링
  const nv = Math.max(6, Math.round(16 * gfxSpaceQ().puff));
  for (let i = 0; i < nv; i++) {
    const a = (i / nv) * TAU;
    spawnPuff(dx + Math.cos(a) * 1.3, dy + (Math.random() - 0.5) * 0.8, Math.sin(a) * 1.3, {
      kind: 'vapor', vx: Math.cos(a) * 3.0, vy: 0.2, vz: Math.sin(a) * 3.0, life: 0.85, s0: 0.55, s1: 1.9, op: 0.55, color: 0xffffff
    });
  }
}

// ------------------------------------------------------------------ 링 통과
function passRing(r, dx, dy) {
  const sp = S.space, rings = game.rings;
  r.passed = true; r.fade = 1;
  rings.combo++; rings.best = Math.max(rings.best, rings.combo); rings.passed++;
  const gain = 2 * rings.combo; rings.bonus += gain;
  const gold = r.gold;
  // v4.2: 자동 품질 단계에 따라 링 통과 스파크 수 조절 (level 0=30 · level 3=7)
  const ns = Math.max(6, Math.round(30 * gfxSpaceQ().spark));
  for (let i = 0; i < ns; i++) {
    const a = Math.random() * TAU, rr = 2.7 * (0.8 + Math.random() * 0.35), sp2 = 1.5 + Math.random() * 5.5;
    spawnSpark(r.x + Math.cos(a) * rr, r.y + Math.sin(a) * rr, (Math.random() - 0.5) * 0.8, {
      vx: Math.cos(a) * sp2, vy: Math.sin(a) * sp2 + 1.2, vz: (Math.random() - 0.5) * 3.5, life: 0.55 + Math.random() * 0.55,
      size: 0.07 + Math.random() * 0.1, r: gold ? 1.0 : 0.45, g: gold ? 0.82 : 0.92, b: gold ? 0.30 : 1.0, drag: 1.2
    });
  }
  try { AudioEngine.ringChime(rings.combo); } catch (e) {}
  try {
    const msg = '🎯 RING x' + rings.combo + ' · +' + gain + '점';
    if (HOOKS.domRingToast) HOOKS.domRingToast(msg);
    else { const el = document.getElementById('ringToast'); if (el) el.textContent = msg; }
  } catch (e) {}
}

// ------------------------------------------------------------------ 카메라 추적 배경·플라즈마·스파크·퍼프·오디오 업데이트
export function updateSpace(rawDt) {
  const sp = S.space; if (!sp || !sp.ready) return;
  const q = gfxSpaceQ();   // v4.2 우주 연출 품질 계수 (자동 품질 level 0→3)
  const dtR = clamp(rawDt == null ? 0.01667 : rawDt, 0.0001, 0.1);
  const dtS = dtR * clamp(game.timeScale, 0.02, 1);
  const spaceOn = !!game.spaceMode;
  sp.modeActive = spaceOn;
  const camera = RT.camera;

  // ---- 다이버 3D 위치
  const dx = pxToWX(game.diver.x);
  const dy = (S.lastDiverY != null) ? S.lastDiverY : 0;
  const diverY = Math.max(0, dy);
  const st = game.state;
  // v4.1: 시뮬 프레임 기준 낙하 속도(3D y 단위 / 시뮬 초) — 재진입 연기 흔적이 다이버와 함께 떨어지도록
  const diveVy = (sp.prevDy != null && dtS > 1e-5) ? clamp((dy - sp.prevDy) / dtS, -400, 400) : 0;
  sp.prevDy = dy;

  // ---- 고도/마하/구간 가중치
  if (spaceOn) {
    sp.alt = spaceAltFromY(Math.min(SPACE.simH, Math.max(0, diverY)));
    sp.mach = spaceMachFromAlt(sp.alt);
    const z = spaceZones(sp.alt);
    sp.wSpace = z.wSpace; sp.wReentry = z.wReentry; sp.wStrato = z.wStrato; sp.wAtmo = z.wAtmo;
    sp.spaceK = clamp(z.wSpace + 0.45 * z.wReentry + 0.05 * z.wStrato, 0, 1);
    sp.plasmaK = (st === 'diving') ? z.wReentry : 0;
    sp.hideWorld = z.wAtmo < 0.02;
  } else {
    sp.alt = 0; sp.mach = 0; sp.wSpace = 0; sp.wReentry = 0; sp.wStrato = 0; sp.wAtmo = 1;
    sp.spaceK = 0; sp.plasmaK = 0; sp.hideWorld = false;
  }

  // ---- 마하 기록·소닉붐·열기
  const GS = game.space;
  if (spaceOn && st === 'diving') {
    if (sp.mach > GS.maxMach) GS.maxMach = sp.mach;
    if (!sp.sonicDone && sp.prevMach > 1.0 && sp.mach <= 1.0) triggerSonicBoom(dx, dy);
    // 재진입에 진입한 뒤에는 입수 전까지 몸이 뜨거운 상태를 유지한다 (수증기 폭발 입수의 원천)
    if (sp.wReentry > 0.05) sp.hotArmed = true;
    const target = sp.wReentry > 0.02 ? Math.max(sp.wReentry, 0.42) : (sp.hotArmed ? 0.42 : 0.0);
    GS.heat += (target - GS.heat) * (1 - Math.exp(-2.6 * dtS));
    if (GS.heat > 1) GS.heat = 1;
  } else if (spaceOn) {
    GS.heat += (0 - GS.heat) * (1 - Math.exp(-3.2 * dtS));
    if (GS.heat < 0.002) GS.heat = 0;
  } else if (GS.heat !== 0) GS.heat = 0;
  sp.heat = GS.heat;
  if (spaceOn || sp._heatShown) { applyHeatVisual(sp.heat); sp._heatShown = sp.heat > 0.002 || sp.charred; }
  sp.prevMach = sp.mach;

  // ---- 공중 링 (통과 판정 + 연출)
  const rings = game.rings;
  if (st === 'diving') {
    const prevY = sp.prevRingY == null ? diverY : sp.prevRingY;
    for (let i = 0; i < rings.list.length; i++) {
      const r = rings.list[i];
      if (!r.active || r.passed || r.missed) continue;
      if (prevY > r.y && diverY <= r.y) {
        if (Math.abs(dx - r.x) <= 2.55) passRing(r, dx, diverY);
        else { r.missed = true; rings.combo = 0; }
      }
    }
    sp.prevRingY = diverY;
  }
  for (let i = 0; i < sp.ringPool.length; i++) {
    const r = sp.ringPool[i];
    if (!r.grp.visible) continue;
    r.grp.rotation.z += dtS * (0.7 + i * 0.12) * (r.passed ? 3.2 : 1);
    const sc = 1 + 0.045 * Math.sin((S.time || 0) * 3.2 + r.phase);
    if (r.passed) {
      r.fade -= dtS * 2.6;
      if (r.fade <= 0) { r.grp.visible = false; r.active = false; continue; }
      r.grp.scale.setScalar(sc * (1 + (1 - r.fade) * 0.75));
      r.mat.opacity = 0.95 * r.fade; r.gmat.opacity = 0.26 * r.fade;
    } else r.grp.scale.setScalar(sc);
  }
  try {
    const hr = document.getElementById('hud-rings');
    if (hr) hr.innerText = rings.passed + '/' + rings.total;
  } catch (e) {}

  // ---- 재진입 플라즈마 불꽃
  const PL = sp.plasma;
  if (PL) {
    const k = sp.plasmaK;
    if (k > 0.02 && st === 'diving' && W3D.ok) {
      PL.group.visible = true;
      PL.group.position.set(dx, dy + 0.35, 0);
      PL.mat.uniforms.uK.value = k;
      PL.mat.uniforms.uTime.value = S.time || 0;
      PL.cone.rotation.y += dtS * 1.6;
      const fl = 0.72 + 0.28 * Math.sin((S.time || 0) * 31);
      const capS = 1 + 0.15 * Math.sin((S.time || 0) * 22);
      PL.capMat.opacity = (0.55 + 0.35 * Math.sin((S.time || 0) * 28)) * k;
      PL.cap.scale.set(capS, 0.72 * capS, capS);
      if (PL.haloMat) PL.haloMat.opacity = 0.34 * k * fl * q.halo;
      // 불티 파티클 스트림
      sp.sparkAcc += dtS * (110 + 260 * k) * q.spark;
      while (sp.sparkAcc >= 1) {
        sp.sparkAcc -= 1;
        const a = Math.random() * TAU, rad = 0.35 + Math.random() * 0.85;
        const gold = Math.random();
        spawnSpark(dx + Math.cos(a) * rad, dy + 0.2 + Math.random() * 1.8, Math.sin(a) * rad, {
          vx: (Math.random() - 0.5) * 2.2, vy: 5.5 + Math.random() * 13.0, vz: (Math.random() - 0.5) * 2.2,
          life: 0.30 + Math.random() * 0.55, size: 0.05 + Math.random() * 0.11,
          r: 1.0, g: gold < 0.55 ? 0.72 : (gold < 0.85 ? 0.5 : 0.55), b: gold < 0.55 ? 0.25 : (gold < 0.85 ? 0.1 : 0.95), drag: 0.15
        });
      }
    } else PL.group.visible = false;
  }

  // ---- v4.1 재진입 연기 흔적: 플라즈마 콘 뒤로 탄 연기 퍼프가 위로 흘러 올라간다 (빛나는 불티와 대비)
  // v4.2: 크기·투명도·지속·밀도를 올려 더 또렷하고 역동적으로. 퍼프는 다이버 뒤(z<0)에서 태어나 실루엣을 가리지 않고,
  //       자동 품질 단계(level 0→3)에 따라 생성률을 q.trail 로 낮춘다.
  if (PL && sp.plasmaK > 0.25 && st === 'diving' && W3D.ok) {
    sp.trailAcc = (sp.trailAcc || 0) + dtS * (20 + 24 * sp.plasmaK) * q.trail;
    const fallV = Math.min(0, diveVy) * 0.90;      // 다이버와 함께 떨어져 뒤에 잔류하는 연기 기둥
    while (sp.trailAcc >= 1) {
      sp.trailAcc -= 1;
      const side = (Math.random() - 0.5) * 1.15;
      const wide = Math.random() < 0.32 ? 1.45 : 1.0;
      spawnPuff(dx + side * wide, dy + 0.35 + Math.random() * 1.25, -0.15 - Math.random() * 0.75, {
        kind: 'smoke', vx: (Math.random() - 0.5) * 1.15, vy: fallV + 0.9 + Math.random() * 2.6, vz: (Math.random() - 0.5) * 0.35,
        life: 0.72 + Math.random() * 0.50, s0: 0.58 + Math.random() * 0.34, s1: 3.0 + Math.random() * 1.5, op: 0.86,
        color: Math.random() < 0.5 ? 0x241a16 : 0x3b2a22
      });
    }
  }

  // ---- 소닉붐 응축 원뿔
  const VP = sp.vapor;
  if (VP) {
    if (sp.vaporActive) {
      sp.vaporT += dtS;
      const t = sp.vaporT, dur = 1.08;
      if (t >= dur) { sp.vaporActive = false; VP.group.visible = false; }
      else {
        VP.group.visible = true;
        VP.group.position.set(dx, dy + 0.35, 0);
        const grow = 1 - Math.pow(1 - clamp(t / 0.22, 0, 1), 3);
        const sc = 0.28 + 0.88 * grow;
        VP.cone.scale.set(sc * (1 + 0.08 * t), 0.55 + 0.55 * grow, sc * (1 + 0.08 * t));
        VP.cone.rotation.y += dtS * 3.0;
        let op;
        if (t < 0.20) op = (t / 0.20) * 0.92;
        else if (t < 0.52) op = 0.92;
        else op = 0.92 * clamp(1 - (t - 0.52) / 0.56, 0, 1);
        VP.mat.uniforms.uOp.value = op; VP.mat.uniforms.uTime.value = S.time || 0;
        // 확산 링
        const rt = clamp(t / 0.78, 0, 1);
        VP.ring.visible = rt < 1;
        VP.ring.position.set(0, -0.2, 0);
        VP.ring.scale.set(0.6 + rt * 5.6, 0.6 + rt * 5.6, 0.6 + rt * 5.6);
        VP.ringMat.opacity = (1 - rt) * 0.85;
      }
    } else if (VP.group.visible) VP.group.visible = false;
  }

  // ---- 스파크/버스트 입자
  const SK = sp.sparks;
  if (SK) {
    const L = SK.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i]; p.age += dtS;
      if (p.age >= p.life) { L.splice(i, 1); continue; }
      const dr = Math.exp(-p.drag * dtS);
      p.vx *= dr; p.vz *= dr; p.vy = p.vy * dr + 0.4 * dtS;
      p.x += p.vx * dtS; p.y += p.vy * dtS; p.z += p.vz * dtS;
    }
    const n = Math.min(L.length, SK.MAX);
    for (let i = 0; i < n; i++) {
      const p = L[i], lf = 1 - p.age / p.life;
      SK.pos[i * 3] = p.x; SK.pos[i * 3 + 1] = p.y; SK.pos[i * 3 + 2] = p.z;
      SK.col[i * 3] = p.r; SK.col[i * 3 + 1] = p.g; SK.col[i * 3 + 2] = p.b;
      SK.size[i] = p.size; SK.alpha[i] = Math.pow(lf, 0.7);
    }
    SK.geo.setDrawRange(0, n);
    SK.geo.attributes.position.needsUpdate = true; SK.geo.attributes.aColor.needsUpdate = true;
    SK.geo.attributes.aSize.needsUpdate = true; SK.geo.attributes.aAlpha.needsUpdate = true;
    if (RT.renderer && camera) {
      if (!RT._dbSize) RT._dbSize = new THREE.Vector2();
      RT.renderer.getDrawingBufferSize(RT._dbSize);
      SK.mat.uniforms.uPxScale.value = RT._dbSize.y / (2 * Math.tan(camera.fov * Math.PI / 360));
    }
  }

  // ---- 수증기/연기 퍼프 업데이트 + 결과 엔딩 이미터
  if (st === 'finished' && game.surfacing && sp.steamMode && S.diver && S.diver.parts && S.diver.parts.head) {
    sp.emitT += dtS;
    S.diver.root.updateMatrixWorld(true);
    const hp = S.diver.parts.head.getWorldPosition(new THREE.Vector3());
    if (sp.steamMode === 'happy') {
      sp.puffAcc += dtS;
      const iv = 0.065 / Math.max(0.2, q.puff);
      while (sp.puffAcc >= iv && sp.emitT < 7.5) {
        sp.puffAcc -= iv;
        const side = (Math.random() - 0.5) * 0.95;
        spawnPuff(hp.x + side, hp.y + 0.02 + (Math.random() - 0.5) * 0.3, hp.z + (Math.random() - 0.5) * 0.45, {
          kind: 'wisp', vx: (Math.random() - 0.5) * 0.28, vy: 0.30 + Math.random() * 0.5, vz: 0,
          life: 1.5 + Math.random() * 1.0, s0: 0.32 + Math.random() * 0.16, s1: 1.35 + Math.random() * 0.55, op: 0.60, color: 0xf6fcff
        });
      }
    } else if (sp.steamMode === 'light') {
      sp.puffAcc += dtS;
      const iv = 0.26 / Math.max(0.2, q.puff);
      while (sp.puffAcc >= iv && sp.emitT < 3.5) {
        sp.puffAcc -= iv;
        spawnPuff(hp.x + (Math.random() - 0.5) * 0.5, hp.y + 0.12, hp.z + (Math.random() - 0.5) * 0.3, {
          kind: 'wisp', vx: (Math.random() - 0.5) * 0.25, vy: 0.28 + Math.random() * 0.4, vz: 0,
          life: 1.2 + Math.random() * 0.7, s0: 0.24, s1: 0.8 + Math.random() * 0.3, op: 0.34, color: 0xf4fbff
        });
      }
    } else if (sp.steamMode === 'smoke') {
      sp.smokeAcc += dtS;
      const iv = 0.115 / Math.max(0.2, q.puff);
      while (sp.smokeAcc >= iv && sp.emitT < 7.0) {
        sp.smokeAcc -= iv;
        const dark = Math.random() < 0.5;
        const sgn = Math.random() < 0.5 ? -1 : 1;
        spawnPuff(hp.x + sgn * (0.10 + Math.random() * 0.24), hp.y + 0.26 + Math.random() * 0.14, hp.z + (Math.random() - 0.5) * 0.22, {
          kind: 'smoke', vx: (Math.random() - 0.5) * 0.30, vy: 0.30 + Math.random() * 0.32, vz: 0,
          life: 1.35 + Math.random() * 0.9, s0: 0.36, s1: 1.15 + Math.random() * 0.45, op: 0.92, color: dark ? 0x242424 : 0x3c3c3c
        });
      }
    }
  }
  for (let i = 0; i < sp.puffs.length; i++) {
    const p = sp.puffs[i]; if (!p.active) continue;
    p.age += dtS;
    const u = p.age / p.life;
    if (u >= 1) { p.active = false; p.spr.visible = false; continue; }
    p.x += p.vx * dtS; p.y += p.vy * dtS; p.z += p.vz * dtS;
    if (p.kind === 'smoke') { p.vx += Math.sin((S.time || 0) * 5 + p.rot) * 0.25 * dtS; }
    const e = 1 - Math.pow(1 - u, 2);
    const sc = lerp(p.s0, p.s1, e);
    p.spr.scale.set(sc, sc * 0.92, 1);
    p.spr.position.set(p.x, p.y, p.z);
    p.mat.rotation += p.rotV * dtS;
    p.mat.opacity = p.op * Math.min(1, u * 9) * Math.pow(1 - u, 1.15);
  }

  // ---- 우주 배경 (카메라 추적 + 고도 페이드)
  const BD = sp.backdrop;
  if (BD && camera) {
    const fade = spaceOn ? clamp(1 - sp.wAtmo, 0, 1) : 0;
    sp.backFade = fade;
    const vis = fade > 0.015 && W3D.ok;
    if (BD.group.visible !== vis) BD.group.visible = vis;
    if (vis) {
      BD.group.position.copy(camera.position);
      BD.earthMat.uniforms.uFade.value = fade;
      BD.atmoMat.uniforms.uFade.value = fade;
      BD.earthMat.uniforms.uTime.value = (S.time || 0);
      BD.moonMat.uniforms.uFade.value = fade; BD.satMat.uniforms.uFade.value = fade; BD.satRingMat.opacity = 0.92 * fade;
      // 달·토성: 화면 기준 일정한 방향(우상단 달 · 좌상단 토성)에 “무한히 먼 천체”처럼 배치
      if (!RT._spFwd) { RT._spFwd = new THREE.Vector3(); RT._spRight = new THREE.Vector3(); RT._spUp = new THREE.Vector3(); }
      const fwd = RT._spFwd, right = RT._spRight, upv = RT._spUp;
      camera.getWorldDirection(fwd);
      right.crossVectors(fwd, THREE.Object3D.DEFAULT_UP);
      if (right.lengthSq() < 0.001) right.set(1, 0, 0);
      right.normalize();
      upv.crossVectors(right, fwd).normalize();
      const place = (obj, sx, sy, dist) => {
        obj.position.set(fwd.x + right.x * sx + upv.x * sy, fwd.y + right.y * sx + upv.y * sy, fwd.z + right.z * sx + upv.z * sy);
        obj.position.normalize().multiplyScalar(dist);
      };
      // 현재 화면(FOV·종횡비) 기준 우상단·좌상단 “화면 안” 위치 계산 — 모바일 세로화면에서도 보이게
      const fovR = (camera.fov || 56) * Math.PI / 360;
      const halfH = Math.tan(fovR), halfW = halfH * (camera.aspect || 1);
      place(BD.moon, 0.74 * halfW, 0.74 * halfH, 1680);
      place(BD.saturn, -0.76 * halfW, 0.60 * halfH, 1600);
      BD.moon.rotation.y += dtR * 0.015;
      BD.satSpin.rotation.y += dtR * 0.05;
    }
  }

  // ---- 우주왕복선 표시등 점멸
  if (S.shuttle && S.shuttle.lights) {
    const L = S.shuttle.lights, t = S.time || 0;
    const rb = Math.pow(Math.max(0, Math.sin(t * 4.2)), 6);
    L.red.color.setRGB((0.42 + 0.58 * rb) * 3.4, (0.10 + 0.18 * rb) * 3.4, (0.12 + 0.14 * rb) * 3.4);
    const cy = 0.72 + 0.28 * Math.sin(t * 2.2);
    L.cyan.color.setRGB(0.30 * cy * 3.2, 0.86 * cy * 3.2, 1.0 * cy * 3.2);
    const am = 0.68 + 0.32 * Math.sin(t * 3.4 + 1.0);
    L.amber.color.setRGB(1.0 * am * 3.2, 0.72 * am * 3.2, 0.24 * am * 3.2);
  }

  // ---- HUD (우주 모드 경고)
  try {
    const wr = document.getElementById('hud-reentry');
    if (wr) wr.classList.toggle('show', spaceOn && st === 'diving' && sp.wReentry > 0.22);
  } catch (e) {}

  // ---- 사운드: 우주 진공 드론·심박 + 재진입 로어/스파크
  try { AudioEngine.spaceMix(spaceOn ? sp.spaceK : 0, spaceOn ? sp.plasmaK : 0, game.slowMotion ? 1 : 0); } catch (e) {}
}

// ------------------------------------------------------------------ 검증/디버그 핸들
export function spaceInfo() {
  const sp = S.space; if (!sp) return null;
  const cam = RT.camera, THREE = window.THREE;
  const project = (obj) => {
    if (!obj || !cam || !THREE) return null;
    obj.updateWorldMatrix(true, false);
    const v = new THREE.Vector3(); obj.getWorldPosition(v);
    const w = v.clone();
    v.project(cam);
    return { ndc: [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)], inView: v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1.05 && Math.abs(v.y) <= 1.05, world: [+w.x.toFixed(1), +w.y.toFixed(1), +w.z.toFixed(1)] };
  };
  const BD = sp.backdrop;
  const rings = game.rings;
  const q = gfxSpaceQ();
  let puffsActive = 0; for (const p of sp.puffs) if (p.active) puffsActive++;
  return {
    unlocked: isSpaceUnlocked(), spaceMode: !!game.spaceMode, modeActive: !!sp.modeActive,
    alt: +sp.alt.toFixed(0), mach: +sp.mach.toFixed(2), heat: +sp.heat.toFixed(3),
    wSpace: +sp.wSpace.toFixed(3), wReentry: +sp.wReentry.toFixed(3), wStrato: +sp.wStrato.toFixed(3), wAtmo: +sp.wAtmo.toFixed(3),
    spaceK: +sp.spaceK.toFixed(3), plasmaK: +sp.plasmaK.toFixed(3), hideWorld: !!sp.hideWorld,
    sonicDone: !!sp.sonicDone, boomCount: sp.boomCount, vaporActive: !!sp.vaporActive, vaporT: +sp.vaporT.toFixed(2),
    steamMode: sp.steamMode, steamBurst: sp.steamBurst, charred: !!sp.charred, emitT: +sp.emitT.toFixed(2),
    backdrop: BD ? {
      visible: !!BD.group.visible, fade: +sp.backFade.toFixed(3),
      earth: project(BD.earth), moon: project(BD.moon), saturn: project(BD.saturn),
      moonOpacity: +(BD.moonMat.uniforms ? BD.moonMat.uniforms.uFade.value : BD.moonMat.opacity).toFixed(2), ringOpacity: +BD.satRingMat.opacity.toFixed(2)
    } : null,
    shuttle: S.shuttle ? { present: true, children: RT.towerGroup.children.length, deckX: S.shuttle.anchor.deckX, deckY: +S.shuttle.anchor.deckY.toFixed(2), lights: !!S.shuttle.lights } : { present: false, children: RT.towerGroup ? RT.towerGroup.children.length : 0 },
    rings: {
      total: rings.total, passed: rings.passed, combo: rings.combo, best: rings.best, bonus: +rings.bonus.toFixed(1),
      list: rings.list.map(r => ({ y: +r.y.toFixed(1), x: +r.x.toFixed(2), active: !!r.active, passed: !!r.passed, missed: !!r.missed, visible: !!r.grp.visible }))
    },
    fx: { puffsActive, sparks: sp.sparks ? sp.sparks.list.length : 0, plasmaVisible: !!(sp.plasma && sp.plasma.group.visible), vaporVisible: !!(sp.vapor && sp.vapor.group.visible),
      puffPool: sp.puffs.length, haloOp: sp.plasma && sp.plasma.haloMat ? +sp.plasma.haloMat.opacity.toFixed(3) : 0,
      quality: { puff: q.puff, trail: q.trail, spark: q.spark, halo: q.halo, dpr: q.dpr } },
    maxMach: +game.space.maxMach.toFixed(2), spins: +(game.space.spins || 0).toFixed(2)
  };
}
