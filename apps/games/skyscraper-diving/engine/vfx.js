/* ============================================================================
   스카이스크래퍼 다이빙 v3.0 — vfx.js
   ① 3D 스플래시(크라운 물막·동심원 파문 3겹·물방울/미스트/수중 기포)
   ② 공기를 가르는 낙하 VFX: 3D 스피드라인(Air Streaks) · 슬립스트림/와류 리본 · 구름 통과 안개
   ③ 물보라 파티클(2D물리→3D) · 낙하 궤적
   ============================================================================ */
import { TAU, clamp, lerp, damp, smoothstep, rng, CLOUD_LAYERS, POOL } from './constants.js';
import { S, RT } from './state.js';
import { game, SPLASH, pxToWX, pxToWY } from './physics.js';

// ------------------------------------------------------------------ 3D 스플래시: 크라운 물막 · 다층 물방울/미스트 · 동심원 파문 3겹 · 수중 기포 기둥
function crownGeometry() {
  const NS = 112, NR = 12;
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= NR; j++) {
    const s = j / NR;
    for (let i = 0; i <= NS; i++) {
      const th = (i % NS) / NS * TAU;
      const spike = 0.56 + 0.30 * Math.pow(Math.abs(Math.sin(th * 7.0 + 0.7)), 0.7)
                  + 0.17 * Math.pow(Math.abs(Math.sin(th * 13.0 + 2.1)), 1.3)
                  + 0.06 * Math.sin(th * 23.0);
      const rimK = Math.pow(s, 1.35);
      const flare = 0.42 + 0.62 * Math.pow(s, 1.6) + 0.05 * s * Math.sin(th * 9.0);
      const y = Math.max(0.001, spike) * rimK;
      const r = flare * (1 + 0.04 * Math.sin(th * 5.0 + 1.3));
      pos.push(Math.cos(th) * r, y, Math.sin(th) * r);
      uv.push(i / NS, s);
    }
  }
  for (let j = 0; j < NR; j++) for (let i = 0; i < NS; i++) {
    const a = j * (NS + 1) + i, b = a + 1, c = a + (NS + 1), d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function initSplash3() {
  const scene = RT.scene;
  const g = new THREE.Group(); g.position.set(0, 0.02, 0); g.visible = true; scene.add(g);
  const crownMat = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 }, uGlow: { value: 1 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending, fog: false,
    vertexShader: 'varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 vUv; varying vec3 vN; uniform float uOpacity, uTime, uGlow;\n' +
      'void main(){\n' +
      '  float s = clamp(vUv.y, 0.0, 1.0);\n' +
      '  float streak = 0.5 + 0.5 * sin(vUv.x * 140.0 + sin(vUv.y * 9.0 + uTime * 5.0) * 2.0);\n' +
      '  float rimK = smoothstep(0.72, 1.0, s);\n' +
      '  float base = 0.10 + 0.40 * s * s;\n' +
      '  float a = (base + rimK * 0.44 + streak * 0.08) * uOpacity;\n' +
      '  vec3 deep = vec3(0.40, 0.76, 0.98);\n' +
      '  vec3 lite = vec3(0.95, 0.99, 1.0);\n' +
      '  vec3 col = mix(deep, lite, clamp(0.26 + 0.5 * rimK + 0.14 * streak + 0.18 * abs(vN.y), 0.0, 1.0));\n' +
      '  gl_FragColor = vec4(col * (0.9 + 0.35 * rimK * uGlow), clamp(a, 0.0, 1.0));\n' +
      '}'
  });
  const crown = new THREE.Mesh(crownGeometry(), crownMat);
  crown.frustumCulled = false; crown.renderOrder = 7; crown.visible = false;
  g.add(crown);
  // 동심원 파문 링 3겹
  const rings = [];
  for (let i = 0; i < 3; i++) {
    const rm = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 }, uTint: { value: new THREE.Color(0xe8f8ff) } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vUv; uniform float uOpacity; uniform vec3 uTint;\n' +
        'void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p);\n' +
        '  float band = smoothstep(0.68, 0.86, r) * (1.0 - smoothstep(0.90, 1.0, r));\n' +
        '  float edge = smoothstep(0.86, 0.95, r) * (1.0 - smoothstep(0.96, 1.0, r));\n' +
        '  gl_FragColor = vec4(uTint, (band * 0.55 + edge * 0.6) * uOpacity); }'
    }));
    rm.rotation.x = -Math.PI / 2; rm.position.y = 0.055 + i * 0.012; rm.visible = false; rm.renderOrder = 5;
    rm.frustumCulled = false;
    g.add(rm); rings.push(rm);
  }
  // 스플래시 파티클(물방울·미스트·기포)
  const MAX = 1500;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 3), size = new Float32Array(MAX), alpha = new Float32Array(MAX);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  geo.setDrawRange(0, 0);
  const pmat = new THREE.ShaderMaterial({
    uniforms: { uPxScale: { value: 800 } },
    vertexShader: 'attribute vec3 aColor; attribute float aSize; attribute float aAlpha; varying vec3 vC; varying float vA; uniform float uPxScale;\n' +
      'void main(){ vC = aColor; vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = clamp(aSize * uPxScale / max(-mv.z, 0.1), 1.0, 360.0); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'varying vec3 vC; varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard; float a = smoothstep(0.5, 0.05, d); a = a * a * vA; gl_FragColor = vec4(vC, a); }',
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, toneMapped: true
  });
  const pts = new THREE.Points(geo, pmat);
  pts.frustumCulled = false; pts.renderOrder = 7;
  g.add(pts);
  S.splFX = { group: g, crown, crownMat, rings, pts, geo, pos, col, size, alpha, pmat, MAX };
  S.splList = [];
  S.splState = { age: -1, power: 0, x: 0, z: 0, bubLeft: 0, bubMaxDepth: 1, isRip: false, crownH: 1, crownR: 1 };
}

export function clearSplash3() {
  const fx = S.splFX; if (!fx) return;
  fx.crown.visible = false;
  for (let i = 0; i < fx.rings.length; i++) fx.rings[i].visible = false;
  fx.geo.setDrawRange(0, 0);
  if (S.splList) S.splList.length = 0;
  if (S.splState) { S.splState.age = -1; S.splState.bubLeft = 0; }
}

export function spawnSplash3(x, z, splashSize, isRip) {
  const sp = SPLASH;
  const vAbs = Math.abs(game.diver.vy);
  const spdK = clamp((vAbs - 8) / 100, 0, 1);
  const belly = clamp((splashSize - 60) / 90, 0, 1);          // 60=Nice / 150=HUGE
  const power = clamp(0.38 + spdK * 0.62 + belly * 0.24 - (isRip ? 0.24 : 0), 0.28, 1.35);
  sp.x = x; sp.z = z; sp.power = power; sp.splashSize = splashSize;
  const st = S.splState;
  st.age = 0; st.power = power; st.x = x; st.z = z; st.isRip = !!isRip;
  st.crownH = 1.15 + 2.9 * power;
  st.crownR = 0.75 + 0.95 * power;
  st.bubLeft = Math.round(120 + 380 * power);
  st.bubMaxDepth = 2.2 + 11 * power;
  if (!S.splFX) return;
  const L = S.splList, rnd = Math.random;
  // 다층 물방울 (크기·투명도 다양)
  const nDrop = Math.round(200 + 620 * power);
  const vUp = Math.sqrt(2 * 9.8 * st.crownH * 0.62);
  for (let i = 0; i < nDrop; i++) {
    const th = rnd() * TAU, rr = st.crownR * (0.50 + 0.55 * rnd());
    const layer = rnd();
    const big = layer < 0.16 ? 1.8 : (layer < 0.5 ? 1.0 : 0.52);
    L.push({
      k: 0, x: x + Math.cos(th) * rr, y: 0.12 + rnd() * 0.55 * st.crownH, z: z + Math.sin(th) * rr,
      vx: Math.cos(th) * (0.4 + 1.9 * rnd() * (0.5 + power)), vy: vUp * (0.35 + 0.85 * rnd()),
      vz: Math.sin(th) * (0.4 + 1.9 * rnd() * (0.5 + power)),
      age: 0, life: 0.9 + rnd() * 1.1, size: (0.045 + 0.10 * rnd()) * big * (0.7 + 0.5 * power),
      r: 0.86, g: 0.96, b: 1.0, a: 0.85 + 0.15 * rnd(), delay: rnd() * 0.12, alpha: 0
    });
  }
  // 미스트
  const nMist = Math.round(35 + 110 * power);
  for (let i = 0; i < nMist; i++) {
    const th = rnd() * TAU, rr = st.crownR * (0.3 + 1.1 * rnd());
    L.push({
      k: 1, x: x + Math.cos(th) * rr, y: 0.2 + rnd() * 1.2 * st.crownH, z: z + Math.sin(th) * rr,
      vx: Math.cos(th) * (0.2 + 0.9 * rnd()), vy: 0.5 + 1.4 * rnd() * (0.5 + power * 0.5), vz: Math.sin(th) * (0.2 + 0.9 * rnd()),
      age: 0, life: 1.1 + rnd() * 1.4, size: (0.45 + 1.5 * rnd()) * (0.7 + 0.4 * power),
      r: 0.9, g: 0.97, b: 1.0, a: 0.06 + 0.12 * rnd(), delay: rnd() * 0.15, alpha: 0
    });
  }
}

// v4.8 수중 기포 트레일 — 다이버가 잠수하는 동안 가벼운 기포를 다이버 위치에서 띄운다 (S.splList k=2 재사용)
export function spawnBubbleTrail(x, y, z, n, scale) {
  const L = S.splList, st = S.splState;
  if (!L || !st || st.age < 0 || L.length > 1400) return 0;
  let c = 0;
  const sc = scale == null ? 1 : scale;
  for (let i = 0; i < (n | 0); i++) {
    L.push({
      k: 2, x: x + (Math.random() - 0.5) * 0.55, y: y + (Math.random() - 0.5) * 0.45, z: z + (Math.random() - 0.5) * 0.55,
      vx: (Math.random() - 0.5) * 0.30, vy: 0.55 + Math.random() * 0.95, vz: (Math.random() - 0.5) * 0.30,
      age: 0, life: 9, size: (0.035 + Math.random() * 0.085) * sc, r: 0.78, g: 0.94, b: 1.0,
      a: 0.42 + 0.34 * Math.random(), delay: 0, wob: Math.random() * TAU, wf: 3 + Math.random() * 4, alpha: 0
    });
    c++;
  }
  return c;
}

export function updateSplash3(sdt) {
  const fx = S.splFX; if (!fx) return;
  const renderer = RT.renderer, camera = RT.camera;
  if (!RT._dbSize) RT._dbSize = new THREE.Vector2();
  const st = S.splState;
  if (st.age < 0) return;
  st.age += sdt;
  const age = st.age;
  // 1) 크라운 스플래시 (수면 y=0 기준)
  const T_CROWN = 1.0;
  if (age < T_CROWN) {
    const up = 1 - Math.exp(-age / 0.055);
    const down = 1 - smoothstep(0.30, 0.96, age);
    const hK = up * down;
    const rK = 1 - Math.exp(-age / 0.11);
    fx.crown.visible = true;
    fx.crown.position.set(st.x, 0.03, st.z);
    fx.crown.scale.set(st.crownR * (0.45 + 0.55 * rK), st.crownH * Math.max(0.001, hK), st.crownR * (0.45 + 0.55 * rK));
    fx.crownMat.uniforms.uOpacity.value = (1 - smoothstep(0.55, 1.0, age)) * 0.96;
    fx.crownMat.uniforms.uTime.value = age;
  } else fx.crown.visible = false;
  // 2) 파문 링 3겹
  for (let i = 0; i < 3; i++) {
    const rm = fx.rings[i];
    const d0 = i * 0.14, T = 2.1 + i * 0.35;
    const ra = age - d0;
    if (ra > 0 && ra < T) {
      const s = ra / T;
      const R = (0.5 + 0.7 * st.power) + (4.2 + 8.5 * st.power) * Math.pow(s, 0.62);
      rm.visible = true;
      rm.position.set(st.x, 0.06 + i * 0.012, st.z);
      rm.scale.set(R, R, 1);
      rm.material.uniforms.uOpacity.value = Math.pow(1 - s, 1.5) * (0.85 - i * 0.12) * Math.min(1, ra * 8);
    } else rm.visible = false;
  }
  const L = S.splList;
  // 3) 입수 직후 수중 기포 기둥 방출
  if (age < 1.15 && st.bubLeft > 0) {
    const want = Math.min(st.bubLeft, Math.ceil(14 * (1 - age / 1.15) + 4));
    for (let i = 0; i < want; i++) {
      const th = Math.random() * TAU, rr = Math.pow(Math.random(), 0.7) * (0.25 + 0.95 * st.power);
      const dep = 0.4 + Math.random() * st.bubMaxDepth;
      L.push({
        k: 2, x: st.x + Math.cos(th) * rr, y: -dep, z: st.z + Math.sin(th) * rr,
        vx: (Math.random() - 0.5) * 0.25, vy: 0.55 + Math.random() * 1.55, vz: (Math.random() - 0.5) * 0.25,
        age: 0, life: 9, size: 0.03 + Math.random() * 0.10, r: 0.72, g: 0.92, b: 1.0,
        a: 0.5 + 0.3 * Math.random(), delay: 0, wob: Math.random() * TAU, wf: 3 + Math.random() * 4, alpha: 0
      });
      st.bubLeft--;
    }
  }
  // 4) 적분
  for (let i = L.length - 1; i >= 0; i--) {
    const p = L[i];
    p.age += sdt;
    const a = p.age - p.delay;
    if (a < 0) continue;
    if (p.k === 2) {
      p.y += p.vy * sdt;
      p.x += (Math.sin(a * p.wf + p.wob) * 0.25 + p.vx) * sdt;
      p.z += p.vz * sdt;
      if (p.y > -0.04) { L.splice(i, 1); continue; }
      p.alpha = p.a * (1 - smoothstep(2.5, 6.0, p.age));
    } else {
      p.vy -= 9.8 * sdt * (p.k === 1 ? 0.35 : 1);
      if (p.k === 1) { p.vx *= Math.pow(0.4, sdt); p.vz *= Math.pow(0.4, sdt); }
      p.x += p.vx * sdt; p.y += p.vy * sdt; p.z += p.vz * sdt;
      if (p.y < -0.06 || a > p.life) { L.splice(i, 1); continue; }
      const lf = clamp(1 - (a / p.life), 0, 1);
      p.alpha = p.a * (p.k === 1 ? lf : Math.pow(lf, 0.6));
    }
  }
  // 5) 버퍼 기록
  const MAX = fx.MAX; let n = 0;
  for (let i = 0; i < L.length && n < MAX; i++) {
    const p = L[i]; if (p.age < p.delay) continue;
    fx.pos[n * 3] = p.x; fx.pos[n * 3 + 1] = p.y; fx.pos[n * 3 + 2] = p.z;
    fx.col[n * 3] = p.r; fx.col[n * 3 + 1] = p.g; fx.col[n * 3 + 2] = p.b;
    fx.size[n] = p.size; fx.alpha[n] = p.alpha;
    n++;
  }
  fx.geo.setDrawRange(0, n);
  fx.geo.attributes.position.needsUpdate = true;
  fx.geo.attributes.aColor.needsUpdate = true;
  fx.geo.attributes.aSize.needsUpdate = true;
  fx.geo.attributes.aAlpha.needsUpdate = true;
  renderer.getDrawingBufferSize(RT._dbSize);
  fx.pmat.uniforms.uPxScale.value = RT._dbSize.y / (2 * Math.tan(camera.fov * Math.PI / 360));
  // 6) 정리
  if (age > 8 && L.length === 0) {
    st.age = -1; fx.crown.visible = false;
    for (let i = 0; i < 3; i++) fx.rings[i].visible = false;
    fx.geo.setDrawRange(0, 0);
  }
}

// ------------------------------------------------------------------ 물보라 파티클(2D 물리→3D) · 궤적
export function buildParticles() {
  const scene = RT.scene;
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
      void main(){ vC = aColor; vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = clamp(aSize * uPxScale / max(-mv.z, 0.1), 1.0, 120.0); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vC; varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard; float a = smoothstep(0.5, 0.1, d) * vA; gl_FragColor = vec4(vC, a); }`,
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, toneMapped: true
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.renderOrder = 6;
  scene.add(pts);
  S.part = { pts, geo, pos, col, size, alpha, mat, MAX };
}
export function updateParticles3() {
  const p3 = S.part; if (!p3) return;
  const renderer = RT.renderer, camera = RT.camera;
  if (!RT._dbSize) RT._dbSize = new THREE.Vector2();
  const src = game.particles;
  const n = Math.min(src.length, p3.MAX);
  for (let i = 0; i < n; i++) {
    const p = src[i];
    p3.pos[i * 3] = pxToWX(p.x); p3.pos[i * 3 + 1] = pxToWY(p.y); p3.pos[i * 3 + 2] = p.z || 0;
    const a = clamp(p.life, 0, 1);
    if (p.type === 'bubble') { p3.col[i * 3] = 0.8; p3.col[i * 3 + 1] = 0.94; p3.col[i * 3 + 2] = 1.0; p3.size[i] = p.size * 0.015; p3.alpha[i] = a * 0.7; }
    else { p3.col[i * 3] = 0.82; p3.col[i * 3 + 1] = 0.94; p3.col[i * 3 + 2] = 1.0; p3.size[i] = p.size * 0.02; p3.alpha[i] = a * 0.85; }
  }
  p3.geo.setDrawRange(0, n);
  p3.geo.attributes.position.needsUpdate = true;
  p3.geo.attributes.aColor.needsUpdate = true;
  p3.geo.attributes.aSize.needsUpdate = true;
  p3.geo.attributes.aAlpha.needsUpdate = true;
  renderer.getDrawingBufferSize(RT._dbSize);
  p3.mat.uniforms.uPxScale.value = RT._dbSize.y / (2 * Math.tan(camera.fov * Math.PI / 360));
}

export function buildTrail() {
  const scene = RT.scene;
  const MAX = 420;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(MAX * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setDrawRange(0, 0);
  const mat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, depthWrite: false });
  const line = new THREE.Line(geo, mat);
  line.frustumCulled = false; line.visible = false;
  scene.add(line);
  S.trail = { line, geo, pos, MAX };
}
export function updateTrail3() {
  const T = S.trail; if (!T) return;
  const tr = game.trail;
  const on = game.state !== 'ready' && tr.length >= 2;
  T.line.visible = on;
  if (!on) return;
  const n = Math.min(tr.length, T.MAX);
  for (let i = 0; i < n; i++) {
    T.pos[i * 3] = pxToWX(tr[i].x); T.pos[i * 3 + 1] = pxToWY(tr[i].y); T.pos[i * 3 + 2] = -0.6;
  }
  T.geo.setDrawRange(0, n);
  T.geo.attributes.position.needsUpdate = true;
}

// ============================================================================
//  v3.0 공기를 가르는 낙하 효과 (Air-cutting / Freefall VFX)
//   · 3D 스피드라인: 카메라 주변을 스쳐 위로 지나가는 반투명 기류 스트릭
//   · 슬립스트림 리본: 양손·양발·양어깨 끝에서 휘감기며 흩어지는 수증기 꼬리
//   · 구름 통과 미스트: 구름 고도(150/320/500/660m) 통과 시 화면 가장자리 엷은 미스트 + 터뷸런스
// ============================================================================
export const AIR = {
  built: false, group: null, overlay: null,
  N: 260, strs: [], lineGeo: null, linePos: null, lineAlpha: null, lineMat: null, lines: null,
  RIB: 6, RIB_PTS: 16, RIB_LIFE: 0.42, ribs: [], ribGeo: null, ribPos: null, ribAlpha: null, ribMat: null, ribMesh: null, anchors: [],
  speedK: 0, cloudK: 0, opacity: 0, ribStrength: 0, turb: 0, active: false
};

export function buildAirCut() {
  const scene = RT.scene, camera = RT.camera;
  const g = new THREE.Group(); g.frustumCulled = false; scene.add(g);
  AIR.group = g; S.airGroup = g;
  AIR.overlay = document.getElementById('cloudOverlay');

  // ---- 1) 3D 스피드라인
  const N = AIR.N;
  const pos = new Float32Array(N * 2 * 3), alpha = new Float32Array(N * 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0xf2f8ff) }, uOpacity: { value: 0 } },
    vertexShader: `attribute float aAlpha; varying float vA; void main(){ vA = aAlpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying float vA; uniform vec3 uColor; uniform float uOpacity; void main(){ gl_FragColor = vec4(uColor, clamp(vA * uOpacity, 0.0, 1.0)); }`,
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, fog: false
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false; lines.renderOrder = 10; lines.visible = false;
  g.add(lines);
  AIR.lineGeo = geo; AIR.linePos = pos; AIR.lineAlpha = alpha; AIR.lineMat = mat; AIR.lines = lines;
  const r = rng(880011);
  AIR.strs.length = 0;
  for (let i = 0; i < N; i++) {
    const ang = r() * TAU, rad = 2.2 + Math.pow(r(), 1.5) * 10.5;
    AIR.strs.push({
      ang, rad, ox: Math.cos(ang) * rad, oz: Math.sin(ang) * rad,
      y: (r() * 2 - 1) * 34, k: 0.55 + r() * 0.9, a: 0.40 + r() * 0.60,
      len: 0.6 + r() * 1.8, w: 0.9 + r() * 0.5, seed: r() * 100
    });
  }

  // ---- 2) 슬립스트림 / 와류 리본 (6개 앵커: 양손·양발·양어깨)
  const RIB = AIR.RIB, PTS = AIR.RIB_PTS;
  const verts = RIB * PTS * 2;
  const rpos = new Float32Array(verts * 3), ralpha = new Float32Array(verts);
  const rgeo = new THREE.BufferGeometry();
  rgeo.setAttribute('position', new THREE.BufferAttribute(rpos, 3));
  rgeo.setAttribute('aAlpha', new THREE.BufferAttribute(ralpha, 1));
  const idx = [];
  for (let i = 0; i < RIB; i++) {
    for (let k = 0; k < PTS - 1; k++) {
      const a = i * PTS * 2 + k * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
  }
  rgeo.setIndex(idx);
  rgeo.setDrawRange(0, idx.length);
  const rmat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0xeaf6ff) }, uOpacity: { value: 0 } },
    vertexShader: `attribute float aAlpha; varying float vA; void main(){ vA = aAlpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying float vA; uniform vec3 uColor; uniform float uOpacity; void main(){ gl_FragColor = vec4(uColor, clamp(vA * uOpacity, 0.0, 1.0)); }`,
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false
  });
  const rmesh = new THREE.Mesh(rgeo, rmat);
  rmesh.frustumCulled = false; rmesh.renderOrder = 9; rmesh.visible = false;
  g.add(rmesh);
  AIR.ribGeo = rgeo; AIR.ribPos = rpos; AIR.ribAlpha = ralpha; AIR.ribMat = rmat; AIR.ribMesh = rmesh;
  // v4.7: 리본 점을 매 프레임 객체({x,y,z,t})로 새로 만들지 않고 고정 Float32Array 링버퍼를 재사용 (GC 0)
  AIR.ribs = [];
  for (let i = 0; i < RIB; i++) AIR.ribs.push({ x: new Float32Array(PTS), y: new Float32Array(PTS), z: new Float32Array(PTS), t: new Float32Array(PTS), n: 0 });
  AIR.ribAlloc = 0;          // 빌드 이후 동적 할당 횟수(0 유지 확인용)
  AIR.ribMaxN = 0;
  AIR.anchors = [];   // main.js/diver가 아닌 S.diver.parts에서 매 프레임 직접 조회

  AIR.built = true;
}

export function resetAirCut() {
  if (!AIR.built) return;
  for (const rb of AIR.ribs) rb.n = 0;
  AIR.speedK = 0; AIR.cloudK = 0; AIR.opacity = 0; AIR.ribStrength = 0; AIR.turb = 0;
  AIR._ovOp = 0;
  if (AIR.overlay) AIR.overlay.style.opacity = '0';
  if (AIR.lines) AIR.lines.visible = false;
  if (AIR.ribMesh) AIR.ribMesh.visible = false;
}

const _anchorVec = new THREE.Vector3();
function getAnchorWorld(parts, i, out) {
  let o;
  if (i === 0) o = parts.armL && parts.armL.el;
  else if (i === 1) o = parts.armR && parts.armR.el;
  else if (i === 2) o = parts.legL && parts.legL.ft;
  else if (i === 3) o = parts.legR && parts.legR.ft;
  else if (i === 4) o = parts.armL && parts.armL.sh;
  else o = parts.armR && parts.armR.sh;
  if (!o) return false;
  o.getWorldPosition(_anchorVec);
  out.x = _anchorVec.x; out.y = _anchorVec.y; out.z = _anchorVec.z;
  return true;
}

const _vA = { x: 0, y: 0, z: 0 }, _vB = { x: 0, y: 0, z: 0 };
export function updateAirCut(dt) {
  if (!AIR.built) return;
  const dtt = (dt == null) ? 0.016 : dt;
  const camera = RT.camera;
  const st = game.state;
  const spd = Math.abs(game.diver.vy);
  const speedK = st === 'diving' ? clamp((spd - 6) / 100, 0, 1) : 0;
  AIR.speedK = speedK;

  // 구름층 통과 감지 (카메라 고도 — 낙하 중에만)
  let ck = 0;
  const camY = camera.position.y;
  if (st === 'diving' && camY > 0) {
    for (let i = 0; i < CLOUD_LAYERS.length; i++) {
      const L = CLOUD_LAYERS[i];
      const k = 1 - clamp(Math.abs(camY - L.y) / (L.h * 0.8), 0, 1);
      if (k > ck) ck = k;
    }
  }
  AIR.cloudK = damp(AIR.cloudK, ck, st === 'diving' ? 11 : 12, dtt);
  AIR.turb = AIR.cloudK * 0.9 + (st === 'diving' ? Math.max(0, speedK - 0.5) * 0.12 : 0);

  if (AIR.overlay) {
    const o = st === 'diving' ? clamp(Math.pow(AIR.cloudK, 1.5) * 0.58, 0, 1) : 0;
    // v4.7: 매 프레임 DOM 쓰기 방지 — 변화 0.005 이상(또는 0/ON 전환)일 때만
    const prev = AIR._ovOp || 0;
    if (Math.abs(o - prev) >= 0.005 || (o === 0 && prev !== 0)) { AIR.overlay.style.opacity = o.toFixed(3); AIR._ovOp = o; }
  }

  const plasmaK = (S.space && S.space.plasmaK) ? S.space.plasmaK : 0;
  const targetOpacity = st === 'diving' ? smoothstep(0.02, 0.42, speedK) * (0.80 + AIR.cloudK * 0.5) * (1 - 0.62 * plasmaK) : 0;
  AIR.opacity = damp(AIR.opacity, targetOpacity, 7, dtt);
  const ribTarget = st === 'diving' ? smoothstep(0.05, 0.5, speedK) : 0;
  AIR.ribStrength = damp(AIR.ribStrength, ribTarget, 6, dtt);

  // ---- 스피드라인 갱신 (카메라 상대)
  const N = AIR.N;
  const camPos = camera.position;
  if (AIR.opacity > 0.002) {
    AIR.lines.visible = true;
    AIR.lineMat.uniforms.uOpacity.value = AIR.opacity;
    const rangeY = 12 + 30 * speedK;
    const vyVis = (15 + 240 * speedK) * (0.45 + 0.55 * game.timeScale);
    for (let i = 0; i < N; i++) {
      const s = AIR.strs[i];
      s.y += vyVis * s.k * dtt;
      if (s.y > rangeY) {
        s.y = -rangeY - Math.random() * 5;
        const ang = Math.random() * TAU, rad = 2.2 + Math.pow(Math.random(), 1.5) * (5.5 + 5.5 * speedK);
        s.ox = Math.cos(ang) * rad; s.oz = Math.sin(ang) * rad; s.rad = rad;
      }
      const x = camPos.x + s.ox, z = camPos.z + s.oz, y = camPos.y + s.y;
      const len = (0.6 + 7.0 * speedK) * s.len;
      const o = i * 6;
      AIR.linePos[o] = x; AIR.linePos[o + 1] = y; AIR.linePos[o + 2] = z;
      AIR.linePos[o + 3] = x; AIR.linePos[o + 4] = y + len; AIR.linePos[o + 5] = z;
      const fade = smoothstep(-rangeY * 1.15, -rangeY * 0.7, s.y) * (1 - smoothstep(rangeY * 0.65, rangeY * 1.02, s.y));
      const nearFade = clamp((s.rad - 2.0) / 2.0, 0.25, 1);
      const av = s.a * fade * nearFade;
      AIR.lineAlpha[i * 2] = av; AIR.lineAlpha[i * 2 + 1] = av * 0.3;
    }
    AIR.lineGeo.attributes.position.needsUpdate = true;
    AIR.lineGeo.attributes.aAlpha.needsUpdate = true;
  } else {
    AIR.lines.visible = false;
  }

  // ---- 슬립스트림 리본
  const D = S.diver;
  if (D && D.parts && AIR.ribStrength > 0.004) {
    D.root.updateMatrixWorld(true);
    AIR.ribMesh.visible = true;
    AIR.ribMat.uniforms.uOpacity.value = AIR.ribStrength;
    const tNow = S.time;
    const PTS = AIR.RIB_PTS, RIB = AIR.RIB;
    const pr = D.parts;
    for (let i = 0; i < RIB; i++) {
      const rb = AIR.ribs[i];
      // 현재 앵커 위치
      let ok = getAnchorWorld(pr, i, _vA);
      let n = rb.n;
      if (!ok) { n = 0; }
      else if (n === 0) { rb.x[0] = _vA.x; rb.y[0] = _vA.y; rb.z[0] = _vA.z; rb.t[0] = tNow; n = 1; }
      else {
        // 앵커가 움직였을 때만 점 추가 (고정 버퍼 안에서 뒤로 밀고 맨 앞에 삽입 — 새 객체 없음)
        const d2 = (_vA.x - rb.x[0]) * (_vA.x - rb.x[0]) + (_vA.y - rb.y[0]) * (_vA.y - rb.y[0]) + (_vA.z - rb.z[0]) * (_vA.z - rb.z[0]);
        if (d2 > 0.0009) {
          if (n < PTS) n++;
          for (let j = n - 1; j > 0; j--) { rb.x[j] = rb.x[j - 1]; rb.y[j] = rb.y[j - 1]; rb.z[j] = rb.z[j - 1]; rb.t[j] = rb.t[j - 1]; }
          rb.x[0] = _vA.x; rb.y[0] = _vA.y; rb.z[0] = _vA.z; rb.t[0] = tNow;
        } else { rb.x[0] = _vA.x; rb.y[0] = _vA.y; rb.z[0] = _vA.z; rb.t[0] = tNow; }
      }
      // 오래된 점 제거 / 최대 개수 제한
      while (n > 2 && (tNow - rb.t[n - 1]) > AIR.RIB_LIFE) n--;
      rb.n = n;
      if (n > AIR.ribMaxN) AIR.ribMaxN = n;
      // 리본 정점 기록
      for (let k = 0; k < PTS; k++) {
        const vidx = (i * PTS + k) * 2;
        if (k < n && n >= 2) {
          // v4.7: 점 객체를 만들지 않고 Float32Array 에서 직접 읽는다 (프레임당 할당 0)
          const px0 = rb.x[k], py0 = rb.y[k], pz0 = rb.z[k], pt0 = rb.t[k];
          const ka = k > 0 ? k - 1 : k, kb = k + 1 < n ? k + 1 : k;
          const tax = rb.x[kb] - rb.x[ka], tay = rb.y[kb] - rb.y[ka], taz = rb.z[kb] - rb.z[ka];
          const vx = camera.position.x - px0, vy = camera.position.y - py0, vz = camera.position.z - pz0;
          let nx = tay * vz - taz * vy, ny = taz * vx - tax * vz, nz = tax * vy - tay * vx;
          const sl = Math.hypot(nx, ny, nz) || 1; nx /= sl; ny /= sl; nz /= sl;
          const age = clamp(1 - (tNow - pt0) / AIR.RIB_LIFE, 0, 1);   // 1=방금, 0=사라짐
          const ageK = Math.pow(age, 1.25);
          // 위로 휘감기며 흩어지는 흔들림(사인 웨이브)
          const wob = Math.sin(tNow * 16 + k * 0.8 + i * 1.7) * 0.03 * (1 - age) * (0.5 + speedK);
          // v4.6: 팔을 벌리면(armSpread→1) 손끝 슬립스트림 리본도 따라 넓어진다
          const armK = 1 + 0.75 * clamp((game.diver && game.diver.armSpread) || 0, 0, 1);
          const width = (0.022 + 0.085 * speedK) * (0.35 + 0.95 * (1 - age)) * (k === 0 ? 0.35 : 1) * armK;
          const px = px0 + nx * width, py = py0 + ny * width + wob, pz = pz0 + nz * width;
          const qx = px0 - nx * width, qy = py0 - ny * width + wob, qz = pz0 - nz * width;
          const o = vidx * 3;
          AIR.ribPos[o] = px; AIR.ribPos[o + 1] = py; AIR.ribPos[o + 2] = pz;
          AIR.ribPos[o + 3] = qx; AIR.ribPos[o + 4] = qy; AIR.ribPos[o + 5] = qz;
          const av = ageK * (k === 0 ? 0.15 : 0.95);
          AIR.ribAlpha[vidx] = av; AIR.ribAlpha[vidx + 1] = av;
        } else {
          // 빈 정점 → 앵커 위치에 무알파로 붙여 둠 (NaN 방지)
          const o = vidx * 3;
          const ax = n ? rb.x[n - 1] : 0, ay = n ? rb.y[n - 1] : 0, az = n ? rb.z[n - 1] : 0;
          AIR.ribPos[o] = ax; AIR.ribPos[o + 1] = ay; AIR.ribPos[o + 2] = az;
          AIR.ribPos[o + 3] = ax; AIR.ribPos[o + 4] = ay; AIR.ribPos[o + 5] = az;
          AIR.ribAlpha[vidx] = 0; AIR.ribAlpha[vidx + 1] = 0;
        }
      }
    }
    AIR.ribGeo.attributes.position.needsUpdate = true;
    AIR.ribGeo.attributes.aAlpha.needsUpdate = true;
  } else if (AIR.ribMesh) {
    AIR.ribMesh.visible = false;
    if (D) for (const rb of AIR.ribs) rb.n = 0;
  }
  AIR.active = AIR.lines.visible || (AIR.ribMesh && AIR.ribMesh.visible);
}

export function airState() {
  return {
    built: AIR.built, speedK: +AIR.speedK.toFixed(3), cloudK: +AIR.cloudK.toFixed(3), opacity: +AIR.opacity.toFixed(3),
    ribStrength: +AIR.ribStrength.toFixed(3), turb: +AIR.turb.toFixed(3),
    linesVisible: !!(AIR.lines && AIR.lines.visible), ribbonsVisible: !!(AIR.ribMesh && AIR.ribMesh.visible),
    lineCount: AIR.N, ribbonCount: AIR.RIB, overlayOpacity: AIR.overlay ? +(parseFloat(AIR.overlay.style.opacity) || 0).toFixed(3) : null,
    ribAlloc: AIR.ribAlloc || 0, ribMaxN: AIR.ribMaxN || 0, ribCap: AIR.RIB_PTS
  };
}
