/* ============================================================================
   스카이스크래퍼 다이빙 v4.9.1 — duck.js
   물 위 3D 러버덕 튜브 (Rubber Duck Ring) — v4.9 조형/재질 리모델링 + v4.9.1 부속품 접합 핫픽스
     · v4.9.1: 머리·목·날개·꼬리가 토러스 표면에서 떠 있던 좌표를 토러스 단면(ringR=0.62·tubeR=0.17)
       기준으로 다시 앉혀 빈틈 없이 파묻혀 이어지게 수정(머리 높이 하강·목 필렛·단일 물방울 날개·매끄러운 곡선 꼬리)
     · 매끄러운 고세그먼트 토러스 + 캔버스 텍스처(노랑→주황 그라데이션 · 끊김 없는 흰 스트라이프 · 엠보싱 홈)
       → 유광 PBR(MeshPhysicalMaterial: clearcoat · sheen · 환경반사)
     · 입체 돔 눈알 + 흰 캐치라이트 2개 + 눈썹 포인트 + 은은한 핑크 볼터치
     · 뾰족한 원뿔 대신 납작·둥근 상·하 2단 오리 부리 + 살짝 벌린 미소 입선 + 콧구멍
     · 볼록한 볼/턱 · 정수리 살짝 솟음 · 매끄러운 목 연결 필렛
     · 둥근 물방울형 입체 날개(양쪽) · 위로 말린 꽁지 꼬리 · 입체 공기주입 밸브(마개)
     · 물 위에 떠 있을 때 튜브 주변의 잔물결 링 2겹(가볍게 맥동 — 매 프레임 할당 0)
     · 판정/연출 100% 보존: 통과 반경 catchR(0.8m) · +DUCK! +1.0점 · 허리에 끼고 잠수/부상/리플레이
   ============================================================================ */
import { clamp, lerp, TAU, P, POOL, DUCK, SPACE } from './constants.js';
import { S, RT, HOOKS, UI, SHARED } from './state.js';
import { game, pxToWX } from './physics.js';

// v5.0: 러버덕 튜브·머리·부리 — 경량 SSS(역광 투과) + 프레넬 림 라이트 (노멀 맵 이전 기하 법선 · smoothstep 가장자리)
function patchDuckOptics(mat, cfg) {
  const uSSS = { value: cfg.sss || 0 }, uCol = { value: new THREE.Color(cfg.sssColor != null ? cfg.sssColor : 0xffd45a) };
  const uRim = { value: cfg.rim != null ? cfg.rim : 0.4 }, uRimCol = { value: new THREE.Color(cfg.rimColor != null ? cfg.rimColor : 0xfff2c0) };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSSSK = uSSS; shader.uniforms.uSSSColor = uCol;
    shader.uniforms.uDuckRim = uRim; shader.uniforms.uDuckRimCol = uRimCol;
    shader.uniforms.uSunView = SHARED.uSunView; shader.uniforms.uUpView = SHARED.uUpView; shader.uniforms.uSunColT = SHARED.uSunColT; shader.uniforms.uRimK = SHARED.uRimK;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 v8N;');
    shader.vertexShader = shader.vertexShader.replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\n      v8N = normalize(transformedNormal);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 v8N;\nuniform float uSSSK; uniform vec3 uSSSColor; uniform float uDuckRim; uniform vec3 uDuckRimCol;\nuniform vec3 uSunView; uniform vec3 uUpView; uniform vec3 uSunColT; uniform float uRimK;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n      {\n        vec3 v8nn = normalize(v8N); vec3 v8vv = normalize(vViewPosition);\n        float v8ndv = clamp(dot(v8nn, v8vv), 0.0, 1.0);\n        float v8fres = pow(1.0 - v8ndv, 2.2);\n        float v8sun = smoothstep(-0.3, 0.4, dot(v8nn, uSunView));\n        float v8ny = dot(v8nn, uUpView);\n        float v8mask = clamp(1.0 - 0.7 * v8ny, 0.1, 1.5);\n        float v8edge = smoothstep(0.50, 0.92, 1.0 - v8ndv);\n        vec3 v8rc = mix(uDuckRimCol, uSunColT, 0.55);\n        reflectedLight.directDiffuse += v8rc * (v8fres * v8edge * v8sun * v8mask * uDuckRim * uRimK * 3.2);\n        if (uSSSK > 0.001) {\n          vec3 v8H = normalize(uSunView + v8nn * 0.35);\n          float v8t = pow(clamp(dot(v8vv, -v8H), 0.0, 1.0), 3.0) * 1.8 + 0.25 * clamp(dot(-v8nn, uSunView), 0.0, 1.0);\n          vec3 v8alb = diffuseColor.rgb;\n          vec3 v8tr = v8alb * v8alb * mix(vec3(1.0), uSSSColor, 0.6);\n          totalEmissiveRadiance += v8tr * uSunColT * (v8t * uSSSK * uRimK * 1.5);\n        }\n      }`);
  };
  mat.customProgramCacheKey = () => 'skyduckop';
  return mat;
}

const R = DUCK.ringR, TR = DUCK.tubeR;
export const DUCK_ST = {
  built: false, group: null, spin: null,
  x: 0, z: 0, baseX: 0, baseZ: 0, y: DUCK.floatY,
  phX: 0, phZ: 0, t: 0,
  riding: false, caught: false, visible: true,
  catches: 0, lastEntry: null, lastPred: 0,
  // v4.9 리모델링 메타(검증용) + 수면 잔물결 링
  model: null, ripple: null, ring2: null, ripMat1: null, ripMat2: null
};

// ------------------------------------------------------------------ v4.9 튜브 텍스처 (끊김 없는 스트라이프 + 노랑→주황 그라데이션 + 엠보싱 홈)
// TorusGeometry UV: u = 링 둘레(가로) · v = 튜브 단면(세로). v=0.75가 튜브 위쪽, v=0.25가 물속 아래쪽.
function makeDuckTubeTexture() {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256;
  const g = cv.getContext('2d');
  // 세로(y) 그라데이션: canvas y=0 → v=1(=0 외측 적도) · y=64 → v=0.75(위) · y=128 → v=0.5(안쪽) · y=191 → v=0.25(아래)
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.00, '#ffd83a');   // 외측 적도
  grad.addColorStop(0.22, '#fff27e');   // 위쪽 하이라이트
  grad.addColorStop(0.48, '#ffd633');   // 안쪽
  grad.addColorStop(0.74, '#f59a12');   // 아래(물속) 살짝 따뜻한 주황
  grad.addColorStop(0.88, '#ffc42a');
  grad.addColorStop(1.00, '#ffd83a');
  g.fillStyle = grad; g.fillRect(0, 0, 1024, 256);
  // 미세한 비닐 광택 띠(위쪽 v≈0.75) — 부드럽게
  const sheen = g.createLinearGradient(0, 32, 0, 96);
  sheen.addColorStop(0, 'rgba(255,255,255,0)'); sheen.addColorStop(0.5, 'rgba(255,255,245,0.20)'); sheen.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sheen; g.fillRect(0, 32, 1024, 64);
  // 흰 스트라이프 6개 (u 방향 밴드 → 튜브 단면을 따라 매끄럽게 한 바퀴 감긴다 — 지그재그로 끊기지 않음)
  const stripes = [0.08, 0.25, 0.42, 0.585, 0.75, 0.915];
  const w = 62;
  for (const c of stripes) {
    const x = c * 1024 - w / 2;
    const sg = g.createLinearGradient(0, 0, 0, 256);
    sg.addColorStop(0.00, '#ffffff'); sg.addColorStop(0.20, '#ffffff'); sg.addColorStop(0.46, '#f4f9ff');
    sg.addColorStop(0.72, '#c9d6e8'); sg.addColorStop(0.90, '#f2f6fc'); sg.addColorStop(1.00, '#ffffff');
    g.fillStyle = sg;
    // 둥근 사각형(밴드) — 좌우 끝 라운딩
    const r = 16;
    g.beginPath();
    g.moveTo(x + r, 0); g.lineTo(x + w - r, 0); g.quadraticCurveTo(x + w, 0, x + w, r);
    g.lineTo(x + w, 256 - r); g.quadraticCurveTo(x + w, 256, x + w - r, 256);
    g.lineTo(x + r, 256); g.quadraticCurveTo(x, 256, x, 256 - r);
    g.lineTo(x, r); g.quadraticCurveTo(x, 0, x + r, 0); g.closePath(); g.fill();
    // 엠보싱 홈(밴드 양옆 얇은 음영)
    g.fillStyle = 'rgba(176,112,0,0.30)';
    g.fillRect(x - 3, 0, 3, 256); g.fillRect(x + w, 0, 3, 256);
    g.fillStyle = 'rgba(255,255,255,0.24)';
    g.fillRect(x - 6, 0, 2, 256); g.fillRect(x + w + 4, 0, 2, 256);
  }
  // 밴드 사이 은은한 공기주머니 주름(가로 엠보싱 곡선)
  g.strokeStyle = 'rgba(190,120,0,0.16)'; g.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    const mid = ((stripes[i] + (stripes[(i + 1) % 6] + (i === 5 ? 1 : 0))) / 2) * 1024;
    g.beginPath(); g.moveTo(mid, 14); g.bezierCurveTo(mid + 8, 70, mid - 8, 186, mid, 242); g.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
  try { tex.anisotropy = Math.min(8, RT.renderer ? RT.renderer.capabilities.getMaxAnisotropy() : 4); } catch (e) {}
  return tex;
}

// ------------------------------------------------------------------ 3D 메시 (v4.9 리모델링)
export function buildDuck() {
  if (!RT.scene || !window.THREE) return;
  const g = new THREE.Group(); g.name = 'rubberDuckRing';
  const spin = new THREE.Group(); g.add(spin);
  const K = R / 0.62;                                   // 기준 링(R=0.62) 대비 배율

  // ---------- 재질 (유광 고무/비닐 PBR)
  const tubeMat = new THREE.MeshPhysicalMaterial({
    map: makeDuckTubeTexture(), color: 0xffffff, roughness: 0.26, metalness: 0.0,
    clearcoat: 0.85, clearcoatRoughness: 0.14, sheen: 0.32, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xfff3b0),
    emissive: 0x3a2600, emissiveIntensity: 0.16, envMapIntensity: 1.05
  });
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xffd633, roughness: 0.30, metalness: 0.0, clearcoat: 0.82, clearcoatRoughness: 0.16,
    sheen: 0.30, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xfff1a8),
    emissive: 0x3a2600, emissiveIntensity: 0.16, envMapIntensity: 0.95
  });
  const beakMat = new THREE.MeshPhysicalMaterial({
    color: 0xff9a1c, roughness: 0.32, metalness: 0.0, clearcoat: 0.78, clearcoatRoughness: 0.18,
    emissive: 0x4a2000, emissiveIntensity: 0.18, envMapIntensity: 0.85
  });
  const beakLowMat = new THREE.MeshPhysicalMaterial({
    color: 0xf07f12, roughness: 0.34, metalness: 0.0, clearcoat: 0.74, clearcoatRoughness: 0.2,
    emissive: 0x4a1c00, emissiveIntensity: 0.18, envMapIntensity: 0.8
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x6b2c08, roughness: 0.45, metalness: 0.0, envMapIntensity: 0.3 });
  const browMat = new THREE.MeshStandardMaterial({ color: 0x8a4a12, roughness: 0.5, metalness: 0.0, envMapIntensity: 0.25 });
  const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x1b120d, roughness: 0.06, metalness: 0.0, clearcoat: 1.0, clearcoatRoughness: 0.05, envMapIntensity: 1.1 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const blushMat = new THREE.MeshStandardMaterial({ color: 0xff7f9a, transparent: true, opacity: 0.46, roughness: 0.85, metalness: 0.0, depthWrite: false, emissive: 0x5a1a26, emissiveIntensity: 0.25 });
  const valveMat = new THREE.MeshPhysicalMaterial({ color: 0xfff4d6, roughness: 0.32, metalness: 0.0, clearcoat: 0.7, clearcoatRoughness: 0.2, emissive: 0x3a2a10, emissiveIntensity: 0.12, envMapIntensity: 0.8 });
  const valveCapMat = new THREE.MeshPhysicalMaterial({ color: 0xffa51f, roughness: 0.3, metalness: 0.0, clearcoat: 0.8, clearcoatRoughness: 0.16, emissive: 0x4a2000, emissiveIntensity: 0.18, envMapIntensity: 0.9 });
  // v5.0: 튜브·머리·부리·밸브에 SSS(역광 반투과) + 프레넬 림 라이트 적용
  patchDuckOptics(tubeMat, { sss: 0.90, sssColor: 0xffd45a, rim: 0.46, rimColor: 0xfff0b0 });
  patchDuckOptics(bodyMat, { sss: 0.85, sssColor: 0xffcf40, rim: 0.44, rimColor: 0xfff0b0 });
  patchDuckOptics(beakMat, { sss: 0.55, sssColor: 0xff8a20, rim: 0.40, rimColor: 0xffd090 });
  patchDuckOptics(beakLowMat, { sss: 0.50, sssColor: 0xff7a18, rim: 0.38, rimColor: 0xffc080 });
  patchDuckOptics(valveCapMat, { sss: 0.35, sssColor: 0xffa020, rim: 0.45, rimColor: 0xffe0a0 });
  patchDuckOptics(valveMat, { sss: 0.40, sssColor: 0xfff4d6, rim: 0.45, rimColor: 0xfff0c0 });

  const mk = (geo, mat, parent) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false; parent.add(m); return m; };
  const sph = (rad, ws, hs) => new THREE.SphereGeometry(rad, ws || 16, hs || 12);
  const parts = { head: 0, beak: 0, eyes: 0, glints: 0, brows: 0, blush: 0, wings: 0, tail: 0, valve: 0, stripes: 6 };

  // ---------- 튜브 본체 (매끄러운 고세그먼트 토러스 · XZ 평면에 눕힌다)
  const torus = mk(new THREE.TorusGeometry(R, TR, 22, 64), tubeMat, spin);
  torus.rotation.x = Math.PI / 2;

  // ---------- 머리 (정수리 살짝 솟음 · 볼록한 볼/턱 · 목 연결 필렛)
  // v4.9.1: 머리·목이 토러스 표면 위로 떠 있던 높이(hy=0.47)를 토러스 튜브 속에 아래턱이 파묻히는 높이로 내렸다.
  const hx = R * 1.02, hy = 0.335 * K;
  const cranium = mk(sph(0.235 * K, 22, 16), bodyMat, spin);
  cranium.position.set(hx, hy + 0.02 * K, 0); cranium.scale.set(1.06, 1.0, 0.98); parts.head++;
  const lowerFace = mk(sph(0.192 * K, 20, 14), bodyMat, spin);
  lowerFace.position.set(hx + 0.010 * K, hy - 0.025 * K, 0); lowerFace.scale.set(0.97, 0.90, 0.95); parts.head++;
  const crown = mk(sph(0.075 * K, 12, 10), bodyMat, spin);
  crown.position.set(hx - 0.02 * K, hy + 0.215 * K, 0); crown.scale.set(1.0, 0.72, 1.0); parts.head++;
  // 목 필렛: 아랫부분이 토러스 튜브 속(중심선 위 y≈0.176)에 잠기고 윗부분이 턱·머리와 겹쳐 빈틈 없이 이어진다
  const neck = mk(sph(0.150 * K, 20, 14), bodyMat, spin);
  neck.position.set(hx - 0.020 * K, TR + 0.006 * K, 0); neck.scale.set(0.87, 0.64, 1.08); parts.head++;

  // ---------- 부리 (납작·둥근 상·하 2단 + 미소 입선 + 콧구멍)
  const beakBase = mk(sph(0.078 * K, 14, 12), beakMat, spin);
  beakBase.position.set(hx + 0.108 * K, hy - 0.010 * K, 0); beakBase.scale.set(0.95, 0.66, 0.98); parts.beak++;
  const beakU = mk(sph(0.100 * K, 18, 12), beakMat, spin);
  beakU.position.set(hx + 0.190 * K, hy + 0.012 * K, 0); beakU.scale.set(1.38, 0.42, 1.02); parts.beak++;
  const beakUTip = mk(sph(0.062 * K, 14, 10), beakMat, spin);
  beakUTip.position.set(hx + 0.285 * K, hy + 0.006 * K, 0); beakUTip.scale.set(0.92, 0.44, 1.18); parts.beak++;
  const beakL = mk(sph(0.088 * K, 16, 12), beakLowMat, spin);
  beakL.position.set(hx + 0.180 * K, hy - 0.028 * K, 0); beakL.scale.set(1.18, 0.30, 0.90); parts.beak++;
  const beakLTip = mk(sph(0.050 * K, 12, 10), beakLowMat, spin);
  beakLTip.position.set(hx + 0.255 * K, hy - 0.034 * K, 0); beakLTip.scale.set(0.88, 0.32, 1.05); parts.beak++;
  // 살짝 벌려 미소 짓는 입선 (상·하 부리 사이 얇은 타원 링)
  const smile = mk(new THREE.TorusGeometry(0.100 * K, 0.0075 * K, 6, 26), darkMat, spin);
  smile.rotation.x = Math.PI / 2; smile.scale.set(1.36, 1.0, 0.98); smile.position.set(hx + 0.186 * K, hy - 0.008 * K, 0); smile.castShadow = false; parts.beak++;
  // 콧구멍 2개
  for (const s of [-1, 1]) {
    const n = mk(sph(0.011 * K, 8, 6), darkMat, spin);
    n.position.set(hx + 0.250 * K, hy + 0.046 * K, s * 0.024 * K); n.scale.set(1.0, 0.55, 1.0); n.castShadow = false;
  }

  // ---------- 눈 (입체 돔 안구 + 캐치라이트 2개 + 눈썹 포인트) & 핑크 볼터치
  for (const s of [-1, 1]) {
    const eye = mk(sph(0.056 * K, 16, 12), eyeMat, spin);
    eye.position.set(hx + 0.160 * K, hy + 0.100 * K, s * 0.140 * K); eye.scale.set(0.72, 1.05, 0.92); parts.eyes++;
    const gl1 = mk(sph(0.019 * K, 10, 8), glintMat, spin);
    gl1.position.set(hx + 0.186 * K, hy + 0.128 * K, s * 0.162 * K); gl1.castShadow = false; parts.glints++;
    const gl2 = mk(sph(0.010 * K, 8, 6), glintMat, spin);
    gl2.position.set(hx + 0.180 * K, hy + 0.075 * K, s * 0.172 * K); gl2.castShadow = false; parts.glints++;
    const brow = mk(sph(1, 10, 8), browMat, spin);
    brow.position.set(hx + 0.160 * K, hy + 0.166 * K, s * 0.128 * K); brow.scale.set(0.024 * K, 0.005 * K, 0.016 * K); brow.rotation.z = 0.35 * s; brow.rotation.y = -0.35 * s; brow.castShadow = false; parts.brows++;
    const blush = mk(sph(0.05 * K, 12, 10), blushMat, spin);
    blush.position.set(hx + 0.175 * K, hy + 0.005 * K, s * 0.158 * K); blush.scale.set(0.36, 0.5, 0.75); blush.castShadow = false; parts.blush++;
  }

  // ---------- 날개 (둥근 물방울형 입체 날개 · 양쪽) & 꽁지 꼬리 (위로 말림)
  // v4.9.1: 떠 있던 좌표를 토러스 표면 기준으로 다시 앉혔다 — 날개·꼬리 밑동 중심을 튜브 속(표면 아래)에 두어
  //          표면을 뚫고 매끄럽게 이어져 나오고, 꼬리·날개 끝 조각은 앞 조각과 깊게 겹쳐 빈틈이 없다.
  const WING_A = Math.PI / 2 + 0.16;                    // ±Z 측면에서 살짝 뒤쪽
  for (const s of [-1, 1]) {
    const phi = s * WING_A;
    const cx = R * Math.cos(phi), cz = R * Math.sin(phi);             // 토러스 중심선 위 측면 지점
    const rdx = Math.cos(phi), rdz = Math.sin(phi);                   // 바깥(반지름) 방향
    const fdx = s * Math.sin(phi), fdz = -s * Math.cos(phi);          // 앞쪽(+X) 접선 방향
    const ry = -(phi + Math.PI / 2);                                  // 날개 긴축을 링 접선에 정렬
    const at = (df, dr, y) => [cx + fdx * df + rdx * dr, y, cz + fdz * df + rdz * dr];
    // 날개: 토러스 옆·윗면에 파묻힌 단일 물방울형 불룩 — 앞쪽은 튜브 속에 넣고 뒤쪽 끝만 살짝 들어올린다
    const wing = mk(sph(0.135 * K, 20, 16), bodyMat, spin);
    wing.position.set(...at(-0.025, 0.030, 0.150 * K));
    wing.scale.set(1.45, 0.52, 0.60); wing.rotation.y = ry; wing.rotation.z = 0.26 * s; parts.wings++;
  }
  // 꼬리: 뒤쪽 상단 튜브 속에서 시작해 위로 매끄럽게 말려 올라가는 물방울 꼬리 (꼬리 곡선을 따라 가늘어지는 단일 꼬리 메시)
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-R * 0.995, 0.100 * K, 0),
    new THREE.Vector3(-R * 1.020, 0.195 * K, 0),
    new THREE.Vector3(-R * 1.070, 0.270 * K, 0),
    new THREE.Vector3(-R * 1.120, 0.320 * K, 0),
    new THREE.Vector3(-R * 1.160, 0.365 * K, 0)
  ]);
  const TAIL_SEG = 18, TAIL_RAD = 12;
  const tailGeo = new THREE.TubeGeometry(tailCurve, TAIL_SEG, 1, TAIL_RAD, false);
  {
    // TubeGeometry 반지름 1로 만든 뒤 꼬리 길이 방향으로 꼭지점을 가늘게 조정(밑동 굵게 → 끝 몽통하게)
    const pa = tailGeo.attributes.position;
    for (let i = 0; i <= TAIL_SEG; i++) {
      const s = i / TAIL_SEG;
      const rad = 0.086 * Math.sqrt(1 - s * s);
      const c = tailCurve.getPointAt(s);
      for (let j = 0; j <= TAIL_RAD; j++) {
        const vi = i * (TAIL_RAD + 1) + j;
        pa.setXYZ(vi, c.x + (pa.getX(vi) - c.x) * rad, c.y + (pa.getY(vi) - c.y) * rad, (pa.getZ(vi) - c.z) * rad * 0.82);
      }
    }
    pa.needsUpdate = true; tailGeo.computeVertexNormals();
    // 둘레 이음매(j=0 ↔ j=TAIL_RAD) 꼭지점 노멀을 평균내 이음매 없이 매끄럽게
    const na = tailGeo.attributes.normal;
    for (let i = 0; i <= TAIL_SEG; i++) {
      const a0 = i * (TAIL_RAD + 1), a1 = a0 + TAIL_RAD;
      const nx = (na.getX(a0) + na.getX(a1)) * 0.5, ny = (na.getY(a0) + na.getY(a1)) * 0.5, nz = (na.getZ(a0) + na.getZ(a1)) * 0.5;
      const l = Math.hypot(nx, ny, nz) || 1;
      na.setXYZ(a0, nx / l, ny / l, nz / l); na.setXYZ(a1, nx / l, ny / l, nz / l);
    }
    na.needsUpdate = true;
  }
  mk(tailGeo, bodyMat, spin); parts.tail++;

  // ---------- 입체 공기주입 밸브(마개)
  const va = -2.35;
  const vx = R * Math.cos(va), vz = R * Math.sin(va);
  const valveBase = mk(new THREE.TorusGeometry(0.044 * K, 0.013 * K, 8, 20), valveMat, spin);
  valveBase.rotation.x = Math.PI / 2; valveBase.position.set(vx, TR * 0.97, vz); parts.valve++;
  const valveStem = mk(new THREE.CylinderGeometry(0.030 * K, 0.038 * K, 0.075 * K, 16), valveMat, spin);
  valveStem.position.set(vx, TR + 0.028 * K, vz); parts.valve++;
  const valveCap = mk(new THREE.CylinderGeometry(0.041 * K, 0.035 * K, 0.032 * K, 16), valveCapMat, spin);
  valveCap.position.set(vx, TR + 0.074 * K, vz); parts.valve++;
  const valveKnob = mk(sph(0.020 * K, 10, 8), valveCapMat, spin);
  valveKnob.position.set(vx, TR + 0.094 * K, vz); valveKnob.scale.set(1.0, 0.6, 1.0); parts.valve++;

  // ---------- 수면 잔물결 링 2겹 (물 위에 떠 있을 때만 — 튜브 주변에 가볍게 감김)
  const ripple = new THREE.Group(); ripple.name = 'duckRipples';
  const ripMat1 = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide });
  const ripMat2 = new THREE.MeshBasicMaterial({ color: 0xe6f7ff, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide });
  const ring1 = new THREE.Mesh(new THREE.RingGeometry(R + TR - 0.015, R + TR + 0.055, 64), ripMat1);
  ring1.rotation.x = -Math.PI / 2; ring1.renderOrder = 2; ripple.add(ring1);
  const ring2 = new THREE.Mesh(new THREE.RingGeometry(R + TR + 0.085, R + TR + 0.135, 64), ripMat2);
  ring2.rotation.x = -Math.PI / 2; ring2.renderOrder = 2; ripple.add(ring2);
  g.add(ripple);

  // ---------- 폴리곤 계수(검증용)
  let meshes = 0, tris = 0;
  g.traverse((o) => { if (o.isMesh) { meshes++; const ge = o.geometry; tris += ge.index ? ge.index.count / 3 : (ge.attributes.position ? ge.attributes.position.count / 3 : 0); } });

  g.visible = true;
  RT.scene.add(g);
  DUCK_ST.group = g; DUCK_ST.spin = spin; DUCK_ST.built = true;
  DUCK_ST.ripple = ripple; DUCK_ST.ring2 = ring2; DUCK_ST.ripMat1 = ripMat1; DUCK_ST.ripMat2 = ripMat2;
  DUCK_ST.model = { meshes, tris: Math.round(tris), textured: true, physical: true, parts: Object.assign({}, parts), headR: +0.235 * K, tubeSeg: [22, 64] };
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
  // v4.9 수면 잔물결: 수면(y=0)에 고정 + 아주 가볍게 맥동 (숫자만 갱신 · 할당 0)
  const rp = DUCK_ST.ripple;
  if (rp) {
    rp.visible = true;
    rp.position.y = 0.012 - g.position.y;
    const t = DUCK_ST.t;
    if (DUCK_ST.ring2) { const s = 1 + 0.045 * Math.sin(t * 2.2 + 0.6); DUCK_ST.ring2.scale.set(s, s, 1); }
    if (DUCK_ST.ripMat1) DUCK_ST.ripMat1.opacity = 0.38 + 0.08 * Math.sin(t * 1.9);
    if (DUCK_ST.ripMat2) DUCK_ST.ripMat2.opacity = 0.17 + 0.12 * (0.5 + 0.5 * Math.sin(t * 2.2 - 0.5));
  }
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
    if (D.ripple) D.ripple.visible = false;        // 다이버와 함께 잠수할 때는 물결 숨김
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
  const rp = DUCK_ST.ripple;
  return {
    built: DUCK_ST.built, x: +DUCK_ST.x.toFixed(3), z: +DUCK_ST.z.toFixed(3), y: +DUCK_ST.y.toFixed(3),
    baseX: +DUCK_ST.baseX.toFixed(3), baseZ: +DUCK_ST.baseZ.toFixed(3), pred: +DUCK_ST.lastPred.toFixed(3),
    riding: DUCK_ST.riding, caught: DUCK_ST.caught, catches: DUCK_ST.catches,
    catchR: DUCK.catchR, ringR: R, tubeR: TR, bonus: DUCK.bonus, t: +DUCK_ST.t.toFixed(2),
    lastEntry: DUCK_ST.lastEntry, visible: !!(DUCK_ST.group && DUCK_ST.group.visible),
    pos: DUCK_ST.group ? { x: +DUCK_ST.group.position.x.toFixed(3), y: +DUCK_ST.group.position.y.toFixed(3), z: +DUCK_ST.group.position.z.toFixed(3), rz: +DUCK_ST.group.rotation.z.toFixed(3) } : null,
    // v4.9 리모델링 정보
    model: DUCK_ST.model ? Object.assign({}, DUCK_ST.model) : null,
    ripple: rp ? { visible: !!rp.visible, y: +rp.position.y.toFixed(3), op1: DUCK_ST.ripMat1 ? +DUCK_ST.ripMat1.opacity.toFixed(3) : null, op2: DUCK_ST.ripMat2 ? +DUCK_ST.ripMat2.opacity.toFixed(3) : null, scale2: DUCK_ST.ring2 ? +DUCK_ST.ring2.scale.x.toFixed(3) : null } : null,
    spinY: DUCK_ST.spin ? +DUCK_ST.spin.rotation.y.toFixed(3) : null
  };
}
