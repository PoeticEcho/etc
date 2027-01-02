/* ============================================================================
   스카이스크래퍼 다이빙 v4.3-s3 — world.js
   사실적 하늘 돔·태양·다층 구름·도시 지면(도로/공원/강)·수영장·5종 랜드마크·재질·조명
   ============================================================================ */
import { TAU, clamp, lerp, smoothstep, rng, makeCanvas, LMS, CLOUD_LAYERS, POOL } from './constants.js';
import { S, FX, SHARED, W3D, Q, C, RT, CAM, HOOKS } from './state.js';
import { texFromCanvas, grainCanvas, heightToNormal, makeFacadeSet, labelTex, roundRectPath } from './textures.js';
import { GFX, POST } from './gfx.js';
import { loftGeo, loftSample, patchGeo } from './loft.js';

// ============================================================================
// v4.4 시간대(낮 · 노을 · 야경) — world.js
//  TOD_KEYS 순서대로 원탭 순환. 팔레트는 지면(k=0)~고도(k=1) 색, 조명·발광·물색·등급을 함께 바꾼다.
//  우주 모드에서는 대기권(wAtmo) 구간에만 적용되고, 성층권 위는 기존 우주 배경이 우선한다.
// ============================================================================
export const TOD_KEYS = ['day', 'sunset', 'night'];
export const TOD_INFO = {
  day: { key: 'day', label: '낮', icon: '☀️', env: 0 },
  sunset: { key: 'sunset', label: '노을', icon: '🌅', env: 10 },
  night: { key: 'night', label: '야경', icon: '🌙', env: 20 }
};

// 시간대별 원색(hex)·방향·수치 — THREE.Color 는 첫 사용 시점에 지연 생성한다(부트 전 모듈 평가 안전)
const TOD_RAW = {
  day: {
    topLo: 0x1756bd, topHi: 0x04081c, midLo: 0x3b84dd, midHi: 0x0c2564, botLo: 0xa9d1f1, botHi: 0x5f9cec,
    gndLo: 0x1f3f66, gndHi: 0x152f58, fogLo: 0xaed3f6, fogHi: 0x84aee6,
    sunDir: [-0.36, 0.82, 0.45], skySun: [-0.36, 0.82, 0.45], sunCol: 0xfff2c8,
    hemiCol: 0xcfe8ff, hemiGnd: 0x223f62, hemiI: 0.92, dirCol: 0xfff1d6, dirI: 3.0, rimCol: 0x8fd4ff, rimI: 1.4,
    starLo: 0, starHi: 1, cloudCol: 0xffffff, cloudHi: 0xffffff,
    sunSpriteCol: 0xfff0c0, sunSpriteI: 0.85, sunSpriteS: 300,
    exposure: 0.92, gradeTop: 0xfff0d0, gradeBot: 0x6fb0ff,
    waterDeep: 0x06495f, waterShallow: 0x5cf0d6, waterPool: 0x1ad6cf, poolLight: 0, fogMul: 1.0,
    hazeDensity: 0.00007, hazeScale: 175, hazeMul: 1.0
  },
  sunset: {
    topLo: 0x1b1d5c, topHi: 0x0a0d2e, midLo: 0xc2556c, midHi: 0x3a2060, botLo: 0xffb262, botHi: 0xd8604e,
    gndLo: 0x4a2c46, gndHi: 0x2a1a36, fogLo: 0xffa070, fogHi: 0xc8606c,
    sunDir: [-0.46, 0.30, -0.84], skySun: [-0.46, 0.16, -0.87], sunCol: 0xffb056,
    hemiCol: 0xffc49a, hemiGnd: 0x40283e, hemiI: 0.72, dirCol: 0xffb074, dirI: 2.7, rimCol: 0xff9a78, rimI: 1.7,
    starLo: 0.10, starHi: 1, cloudCol: 0xffc0a0, cloudHi: 0xd8707a,
    sunSpriteCol: 0xffb060, sunSpriteI: 0.95, sunSpriteS: 360,
    exposure: 0.95, gradeTop: 0xffc890, gradeBot: 0x7a4a9a,
    waterDeep: 0x1b3350, waterShallow: 0x86c9b4, waterPool: 0x2fa6ae, poolLight: 0.15, fogMul: 1.12,
    hazeDensity: 0.00015, hazeScale: 150, hazeMul: 1.0
  },
  night: {
    topLo: 0x04081e, topHi: 0x01030b, midLo: 0x0a1840, midHi: 0x030818, botLo: 0x1f3168, botHi: 0x0b1838,
    gndLo: 0x070d1c, gndHi: 0x04070f, fogLo: 0x121c3a, fogHi: 0x091126,
    sunDir: [0.34, 0.62, -0.70], skySun: [0.34, 0.62, -0.70], sunCol: 0x9fb8ff,
    hemiCol: 0x3a5890, hemiGnd: 0x080c18, hemiI: 0.36, dirCol: 0xa8c0ff, dirI: 0.85, rimCol: 0x7ea8ff, rimI: 0.95,
    starLo: 0.55, starHi: 1, cloudCol: 0x2a3558, cloudHi: 0x1c2640,
    sunSpriteCol: 0xdce8ff, sunSpriteI: 0.72, sunSpriteS: 170,
    exposure: 0.98, gradeTop: 0x2c3e86, gradeBot: 0x0a1230,
    waterDeep: 0x03182c, waterShallow: 0x156878, waterPool: 0x1aa8bd, poolLight: 0.8, fogMul: 1.0,
    hazeDensity: 0.00008, hazeScale: 200, hazeMul: 1.0
  }
};

// 발광(emissive) 세기 — 낮은 기존값 유지, 노을은 은은한 워밍업, 야경은 창문·랜드마크 조명을 강하게
//  eiffel/eiffelStone/patina/patinaDark 는 야경 황금 투광(에펠)·여신상 조명용 emissive 세기
const TOD_EMIS = {
  day: { glass: 1.25, city: 0.30, cityGlass: 0.36, cityConc: 0.34, cityRes: 0.32, lotte: 0.42, lotteCrown: 0.35, burj: 0.45, gold: 1.4, flame: 1.5, flameMid: 1.75, eiffel: 0.0, eiffelStone: 0.0, patina: 0.0, patinaDark: 0.0, poolGlow: 0.0 },
  sunset: { glass: 1.5, city: 0.75, cityGlass: 0.85, cityConc: 0.7, cityRes: 0.65, lotte: 0.9, lotteCrown: 0.7, burj: 0.95, gold: 1.8, flame: 2.2, flameMid: 2.4, eiffel: 0.1, eiffelStone: 0.05, patina: 0.05, patinaDark: 0.04, poolGlow: 0.06 },
  night: { glass: 3.6, city: 4.6, cityGlass: 4.4, cityConc: 3.6, cityRes: 3.9, lotte: 4.4, lotteCrown: 3.4, burj: 4.2, gold: 4.0, flame: 6.0, flameMid: 5.6, eiffel: 2.6, eiffelStone: 1.2, patina: 0.7, patinaDark: 0.7, poolGlow: 0.7 }
};

const TOD_PAL_CACHE = {};
function todPal(key) {
  const k = TOD_INFO[key] ? key : 'day';
  if (TOD_PAL_CACHE[k]) return TOD_PAL_CACHE[k];
  const r = TOD_RAW[k];
  const col = (h) => new THREE.Color(h);
  const dir = (a) => new THREE.Vector3(a[0], a[1], a[2]).normalize();
  const p = { key: k, label: TOD_INFO[k].label, icon: TOD_INFO[k].icon, env: TOD_INFO[k].env };
  for (const n of ['topLo', 'topHi', 'midLo', 'midHi', 'botLo', 'botHi', 'gndLo', 'gndHi', 'fogLo', 'fogHi', 'sunCol', 'hemiCol', 'hemiGnd', 'dirCol', 'rimCol', 'cloudCol', 'cloudHi', 'sunSpriteCol', 'gradeTop', 'gradeBot', 'waterDeep', 'waterShallow', 'waterPool']) p[n] = col(r[n]);
  p.sunDir = dir(r.sunDir); p.skySun = dir(r.skySun);
  for (const n of ['hemiI', 'dirI', 'rimI', 'starLo', 'starHi', 'sunSpriteI', 'sunSpriteS', 'exposure', 'poolLight', 'fogMul', 'hazeDensity', 'hazeScale']) p[n] = r[n];
  p.emis = TOD_EMIS[k];
  TOD_PAL_CACHE[k] = p;
  return p;
}
export function todKey() { return S.todKey || 'day'; }
export function todColor(name) { return todPal(todKey())[name]; }

// 시간대 전환 — 팔레트는 updateAtmosphere3 가 매 프레임 적용, 여기서는 상태·환경맵·보드/등 기본값을 즉시 맞춘다
export function setTimeOfDay(key) {
  if (!TOD_INFO[key]) key = 'day';
  S.todKey = key;
  const pal = todPal(key);
  S.todEnvBase = pal.env;
  if (!W3D.ok) return key;
  try {
    const H = W3D.worldH;
    if (W3D.style && W3D.style !== 'space') setEnvZone(pal.env + (H > 450 ? 0 : (H > 120 ? 1 : 2)));
    else setEnvZone(pal.env);
  } catch (e) {}
  // 일시정지(테스트·정찰) 상태에서도 즉시 화면에 반영되도록 대기를 한 번 돌린다
  try { if (RT.skyUni) updateAtmosphere3(0.0001); } catch (e) {}
  return key;
}

// ------------------------------------------------------------------ 재질(표준 PBR + 림/노이즈/거칠기/AO/SSS/코스틱 셰이더 패치)
export function patchStd(mat, cfg) {
  cfg = cfg || {};
  const e = {
    uRimColor: { value: new THREE.Color(cfg.rimColor != null ? cfg.rimColor : 0xffffff) },
    uRimStrength: { value: cfg.rim != null ? cfg.rim : 0.25 },
    uRimPower: { value: cfg.rimPower != null ? cfg.rimPower : 2.6 },
    uNoiseAmp: { value: cfg.noiseAmp != null ? cfg.noiseAmp : 0.16 },
    uNoiseScale: { value: cfg.noiseScale != null ? cfg.noiseScale : 0.4 },
    uAOMode: { value: cfg.aoMode || 0 },
    uFlatR: { value: cfg.flatR != null ? cfg.flatR : 0.86 },
    uSSSK: { value: cfg.sss || 0 },
    uSSSColor: { value: new THREE.Color(cfg.sssColor != null ? cfg.sssColor : 0xffd9a0) },
    uCausMatK: { value: cfg.caustic || 0 },
    uHaze: { value: 0 },
    flatR: cfg.flatR != null ? cfg.flatR : 0.86,
    mat: mat
  };
  mat.userData.fx = e;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = e.uRimColor; shader.uniforms.uRimStrength = e.uRimStrength; shader.uniforms.uRimPower = e.uRimPower;
    shader.uniforms.uNoiseAmp = e.uNoiseAmp; shader.uniforms.uNoiseScale = e.uNoiseScale; shader.uniforms.uFlatR = e.uFlatR; shader.uniforms.uAOMode = e.uAOMode;
    shader.uniforms.uHaze = e.uHaze; shader.uniforms.uSkyBot = SHARED.uSkyBot; shader.uniforms.uSkyMid = SHARED.uSkyMid; shader.uniforms.uSkyTop = SHARED.uSkyTop;
    shader.uniforms.uV8NoiseK = SHARED.uNoiseK; shader.uniforms.uV8RoughK = SHARED.uRoughK;
    shader.uniforms.uV8AO = SHARED.uAO; shader.uniforms.uV8RimK = SHARED.uRimK; shader.uniforms.uV8NoiseTex = SHARED.uNoiseTex;
    shader.uniforms.uSSSK = e.uSSSK; shader.uniforms.uSSSColor = e.uSSSColor; shader.uniforms.uCausMatK = e.uCausMatK;
    shader.uniforms.uV8CausK = SHARED.uCausK; shader.uniforms.uV8Time = SHARED.uTimeC; shader.uniforms.uV8SunView = SHARED.uSunView; shader.uniforms.uV8UpView = SHARED.uUpView; shader.uniforms.uV8SunColT = SHARED.uSunColT;
    shader.uniforms.uV8WaterY = SHARED.uWaterY; shader.uniforms.uV8PoolC = SHARED.uPoolC; shader.uniforms.uV8PoolR = SHARED.uPoolR;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 v8W; varying vec3 v8L; varying vec3 v8N;');
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nv8L = position;');
    shader.vertexShader = shader.vertexShader.replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\n      v8N = normalize(transformedNormal);');
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n      { vec4 v8wp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n        v8wp = instanceMatrix * v8wp;\n#endif\n        v8W = (modelMatrix * v8wp).xyz; }');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
      `#include <common>
varying vec3 v8W; varying vec3 v8L; varying vec3 v8N;
uniform vec3 uRimColor; uniform float uRimStrength; uniform float uRimPower;
uniform float uNoiseAmp; uniform float uNoiseScale; uniform float uAOMode; uniform float uFlatR;
uniform float uV8NoiseK; uniform float uV8RoughK; uniform float uV8AO; uniform float uV8RimK; uniform sampler2D uV8NoiseTex;
uniform float uHaze; uniform vec3 uSkyBot; uniform vec3 uSkyMid; uniform vec3 uSkyTop;
uniform float uSSSK; uniform vec3 uSSSColor; uniform float uCausMatK;
uniform float uV8CausK; uniform float uV8Time; uniform vec3 uV8SunView; uniform vec3 uV8UpView; uniform vec3 uV8SunColT;
uniform float uV8WaterY; uniform vec2 uV8PoolC; uniform float uV8PoolR;
vec2 cHash2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float causCell(vec2 uv, float t){
  vec2 i = floor(uv), f = fract(uv); float f1 = 8.0, f2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)); vec2 o = cHash2(i + g);
    o = 0.5 + 0.42 * sin(t + 6.2831853 * o);
    vec2 r = g + o - f; float d = dot(r, r);
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
  }
  float e = sqrt(f2) - sqrt(f1);
  return pow(1.0 - clamp(e * 5.0, 0.0, 1.0), 5.0);
}`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(uFlatR, roughnessFactor, uV8RoughK);
      {
        vec3 v8nt = texture2D(uV8NoiseTex, (v8W.xz + vec2(v8W.y * 0.37, v8W.y * 0.61)) * uNoiseScale).rgb;
        float v8n = v8nt.r * 0.52 + v8nt.g * 0.24 + v8nt.b * 0.24;
        diffuseColor.rgb *= 1.0 + (v8n - 0.5) * (uNoiseAmp * uV8NoiseK);
        roughnessFactor = clamp(roughnessFactor + (v8nt.b - 0.5) * 0.18 * uV8NoiseK, 0.045, 1.0);
        float v8ao = 0.0;
        if (uAOMode > 0.5) v8ao = exp(-max(v8W.y, 0.0) * 0.32) * 0.55;
        diffuseColor.rgb *= 1.0 - v8ao * uV8AO;
      }`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      {
        vec3 v8nn = normalize(v8N);
        vec3 v8vv = normalize(vViewPosition);
        float v8ndv = clamp(dot(v8nn, v8vv), 0.0, 1.0);
        // v5.0 프레넬 림 라이트: 노멀 맵 이전 기하 법선 + 해 방향 마스크 + smoothstep 실루엣 가장자리 제한
        float v8fres = pow(1.0 - v8ndv, uRimPower);
        float v8sun = smoothstep(-0.3, 0.4, dot(v8nn, uV8SunView));
        float v8ny = dot(v8nn, uV8UpView);
        float v8mask = clamp(1.0 - 0.7 * v8ny, 0.1, 1.5);
        float v8edge = smoothstep(0.50, 0.92, 1.0 - v8ndv);
        vec3 v8rc = mix(uRimColor, uV8SunColT, 0.55);
        reflectedLight.directDiffuse += v8rc * (v8fres * v8edge * v8sun * v8mask * uRimStrength * uV8RimK * 3.2);
        // v5.0 서브서피스 스캐터링: 역광 시 은은하게 투과/반짝이는 경량 항 (고무·수영복·피부·수모)
        if (uSSSK > 0.001) {
          vec3 v8H = normalize(uV8SunView + v8nn * 0.35);
          float v8t = pow(clamp(dot(v8vv, -v8H), 0.0, 1.0), 3.0) * 1.8 + 0.25 * clamp(dot(-v8nn, uV8SunView), 0.0, 1.0);
          vec3 v8alb = diffuseColor.rgb;
          vec3 v8tr = v8alb * v8alb * mix(vec3(1.0), uSSSColor, 0.6);
          totalEmissiveRadiance += v8tr * uV8SunColT * (v8t * uSSSK * uV8RimK * 1.5);
        }
        // v5.0 워터 코스틱: 수면 아래 잠긴 타일 바닥·벽면에 Voronoi(F2−F1) 2겹 빛 그물 — 깊이 감쇠
        if (uCausMatK > 0.001 && uV8CausK > 0.001 && v8W.y < uV8WaterY) {
          float v8dep = uV8WaterY - v8W.y;
          float v8in = (1.0 - smoothstep(uV8PoolR - 1.2, uV8PoolR + 0.2, length(v8W.xz - uV8PoolC))) * smoothstep(0.0, 0.4, v8dep);
          float v8c1 = causCell(v8W.xz * 0.78, uV8Time * 1.1);
          float v8c2 = causCell(v8W.xz * 0.46 + vec2(5.2, 1.3), uV8Time * 0.75 + 3.1);
          float v8ca = v8c1 * 0.62 + v8c2 * 0.55;
          float v8att = exp(-v8dep * 0.045);
          totalEmissiveRadiance += uV8SunColT * (v8ca * v8att * v8in * uCausMatK * uV8CausK * 2.6);
        }
      }`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <tonemapping_fragment>', 'if (uHaze > 0.001) { vec3 v8hd = normalize(v8W - cameraPosition); float v8hy = max(v8hd.y, 0.0); vec3 v8hc = mix(uSkyBot, uSkyMid, smoothstep(0.0, 0.28, v8hy)); v8hc = mix(v8hc, uSkyTop, smoothstep(0.2, 0.82, v8hy)); gl_FragColor.rgb = mix(gl_FragColor.rgb, v8hc, clamp(uHaze, 0.0, 1.0)); }\n#include <tonemapping_fragment>');
  };
  mat.customProgramCacheKey = () => 'skystd';
  FX.rough.push(e);
  return e;
}
export function regNormal(m, k) { m.userData.nk = k; FX.normal.push(m); return m; }
export function regEnv(m, base) { m.userData.envBase = base; FX.env.push(m); return m; }

// ------------------------------------------------------------------ 재질 빌드
export function buildMaterials() {
  const T = S.tex; const M = {};
  // 콘크리트(다이빙 타워·상판)
  M.concrete = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.concreteAlbedo, normalMap: T.concreteNormal, normalScale: new THREE.Vector2(0.75, 0.75), roughnessMap: T.concreteRough, roughness: 1.0, metalness: 0.02, envMapIntensity: 0.35 });
  patchStd(M.concrete, { rim: 0.2, rimPower: 2.6, noiseAmp: 0.84, noiseScale: 0.55, aoMode: 1, flatR: 0.93 }); regNormal(M.concrete, 0.75); regEnv(M.concrete, 0.35);
  // 유리 커튼월(스카이스크래퍼)
  M.glass = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.glassAlbedo, emissiveMap: T.glassEmissive, emissive: 0xffffff, emissiveIntensity: 1.25, roughnessMap: T.glassRough, roughness: 1.0, metalness: 0.55, normalMap: T.glassNormal, normalScale: new THREE.Vector2(0.7, 0.7), envMapIntensity: 1.15 });
  patchStd(M.glass, { rim: 0.25, rimPower: 2.6, noiseAmp: 0.2, noiseScale: 0.12, aoMode: 1, flatR: 0.82 }); regNormal(M.glass, 0.7); regEnv(M.glass, 1.15);
  // 철골(에펠형 격자탑)
  M.metal = new THREE.MeshStandardMaterial({ color: 0x6f5b47, normalMap: T.metalNormal, normalScale: new THREE.Vector2(0.5, 0.5), roughnessMap: T.metalRough, roughness: 1.0, metalness: 0.72, envMapIntensity: 0.9 });
  patchStd(M.metal, { rim: 0.34, rimPower: 2.4, noiseAmp: 0.52, noiseScale: 0.3, aoMode: 1, flatR: 0.85 }); regNormal(M.metal, 0.5); regEnv(M.metal, 0.9);
  // 강철(난간·첨탑·프레임)
  M.steel = new THREE.MeshStandardMaterial({ color: 0xb4c4d8, normalMap: T.metalNormal, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.34, metalness: 0.72, envMapIntensity: 1.0 });
  patchStd(M.steel, { rim: 0.36, rimPower: 2.3, noiseAmp: 0.24, noiseScale: 0.5, aoMode: 0, flatR: 0.72 }); regNormal(M.steel, 0.35); regEnv(M.steel, 1.0);
  // 다이빙 보드(유리섬유)
  M.board = new THREE.MeshStandardMaterial({ color: 0x2f7df6, normalMap: T.clothNormal, normalScale: new THREE.Vector2(0.25, 0.25), roughness: 0.28, metalness: 0.12, envMapIntensity: 0.9 });
  patchStd(M.board, { rim: 0.4, rimPower: 2.2, noiseAmp: 0.28, noiseScale: 0.8, aoMode: 0, flatR: 0.78, sss: 0.22, sssColor: 0x6fb8ff }); regNormal(M.board, 0.25); regEnv(M.board, 0.9);
  // 광장 데크 (v5.1: 따뜻한 베이지/샌드 석재 수변 데크)
  M.deck = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.deckAlbedo, normalMap: T.concreteNormal, normalScale: new THREE.Vector2(0.4, 0.4), roughness: 0.84, metalness: 0.04, envMapIntensity: 0.12 });
  patchStd(M.deck, { rim: 0.0, noiseAmp: 0.45, noiseScale: 0.06, aoMode: 0, flatR: 0.9 }); regNormal(M.deck, 0.4); regEnv(M.deck, 0.12);
  // v5.1 공원 잔디 (데크 바깥 링 — 싱그러운 초록)
  M.lawn = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.lawnAlbedo, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.05 });
  patchStd(M.lawn, { rim: 0.0, noiseAmp: 0.42, noiseScale: 0.09, aoMode: 0, flatR: 0.95 }); regEnv(M.lawn, 0.05);
  // v3 도심 지면 (도로망·차선·공원·강)
  M.groundCity = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.cityGround, normalMap: T.concreteNormal, normalScale: new THREE.Vector2(0.25, 0.25), roughness: 0.94, metalness: 0.02, envMapIntensity: 0.07 });
  patchStd(M.groundCity, { rim: 0.0, noiseAmp: 0.22, noiseScale: 0.015, aoMode: 0, flatR: 0.94 }); regNormal(M.groundCity, 0.25); regEnv(M.groundCity, 0.07);
  // 수영장 벽 타일 — v5.0: 잠긴 벽면 워터 코스틱 + 수중 그림자 수신
  M.tile = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.tileAlbedo, normalMap: T.glassNormal, normalScale: new THREE.Vector2(0.4, 0.4), roughness: 0.32, metalness: 0.05, envMapIntensity: 0.55, side: THREE.DoubleSide });
  patchStd(M.tile, { rim: 0.18, rimPower: 2.6, noiseAmp: 0.4, noiseScale: 0.3, aoMode: 0, flatR: 0.8, caustic: 0.7 }); regNormal(M.tile, 0.4); regEnv(M.tile, 0.55);
  // v3 수영장 바닥 (타일 + 레인 라인) — v5.0: Voronoi 2겹 워터 코스틱
  M.poolFloor = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.poolFloor, normalMap: T.glassNormal, normalScale: new THREE.Vector2(0.3, 0.3), roughness: 0.36, metalness: 0.04, envMapIntensity: 0.5, side: THREE.DoubleSide });
  patchStd(M.poolFloor, { rim: 0.0, noiseAmp: 0.3, noiseScale: 0.25, aoMode: 0, flatR: 0.6, caustic: 0.78 }); regNormal(M.poolFloor, 0.3); regEnv(M.poolFloor, 0.5);
  // 수영장 코핑(테두리) — v5.1: 밝은 따뜻한 아이보리/베이지 석재 링 + 둥근 엣지(토러스)
  M.coping = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.copingAlbedo, roughness: 0.56, metalness: 0.02, envMapIntensity: 0.28 });
  patchStd(M.coping, { rim: 0.1, noiseAmp: 0.14, noiseScale: 0.4, flatR: 0.72 }); regEnv(M.coping, 0.28);
  M.copingEdge = new THREE.MeshStandardMaterial({ color: 0xf0e4c8, roughness: 0.46, metalness: 0.02, envMapIntensity: 0.32 });
  patchStd(M.copingEdge, { rim: 0.12, noiseAmp: 0.1, noiseScale: 0.5, flatR: 0.62 }); regEnv(M.copingEdge, 0.32);
  M.rope = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.02, envMapIntensity: 0.5 });
  patchStd(M.rope, { rim: 0.2, noiseAmp: 0.1, noiseScale: 1.5, flatR: 0.55 }); regEnv(M.rope, 0.5);
  // 도심 원경 빌딩
  M.city = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.cityAlbedo, emissiveMap: T.cityEmissive, emissive: 0xffffff, emissiveIntensity: 0.3, roughness: 0.82, metalness: 0.1, envMapIntensity: 0.2 });
  patchStd(M.city, { rim: 0.24, noiseAmp: 0.4, noiseScale: 0.1, aoMode: 0, flatR: 0.86 }); regEnv(M.city, 0.25);
  // 도심 빌딩 파사드 재질 (유리 커튼월 / 콘크리트 / 주거 / 마감 철골 / 항공장애등)
  M.cityGlass = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.facadeGlass.albedo, emissiveMap: T.facadeGlass.emissive, emissive: 0xffffff, emissiveIntensity: 0.36, roughnessMap: T.facadeGlass.rough, roughness: 1.0, metalness: 0.55, normalMap: T.facadeGlass.normal, normalScale: new THREE.Vector2(0.9, 0.9), envMapIntensity: 1.35 });
  patchStd(M.cityGlass, { rim: 0.22, rimPower: 2.6, rimColor: 0xcfe8ff, noiseAmp: 0.16, noiseScale: 0.07, aoMode: 1, flatR: 0.14 }); regNormal(M.cityGlass, 0.9); regEnv(M.cityGlass, 1.35);
  M.cityConc = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.facadeConc.albedo, emissiveMap: T.facadeConc.emissive, emissive: 0xffffff, emissiveIntensity: 0.34, roughnessMap: T.facadeConc.rough, roughness: 1.0, metalness: 0.06, normalMap: T.facadeConc.normal, normalScale: new THREE.Vector2(0.9, 0.9), envMapIntensity: 0.30 });
  patchStd(M.cityConc, { rim: 0.16, rimPower: 2.6, rimColor: 0xdfeaff, noiseAmp: 0.30, noiseScale: 0.05, aoMode: 1, flatR: 0.84 }); regNormal(M.cityConc, 0.9); regEnv(M.cityConc, 0.30);
  M.cityRes = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.facadeRes.albedo, emissiveMap: T.facadeRes.emissive, emissive: 0xffffff, emissiveIntensity: 0.32, roughnessMap: T.facadeRes.rough, roughness: 1.0, metalness: 0.05, normalMap: T.facadeRes.normal, normalScale: new THREE.Vector2(0.85, 0.85), envMapIntensity: 0.26 });
  patchStd(M.cityRes, { rim: 0.15, rimPower: 2.6, rimColor: 0xffe9d0, noiseAmp: 0.34, noiseScale: 0.05, aoMode: 1, flatR: 0.80 }); regNormal(M.cityRes, 0.85); regEnv(M.cityRes, 0.26);
  M.cityTrim = new THREE.MeshStandardMaterial({ color: 0x4c5b70, normalMap: T.metalNormal, normalScale: new THREE.Vector2(0.4, 0.4), roughness: 0.5, metalness: 0.55, envMapIntensity: 0.75 });
  patchStd(M.cityTrim, { rim: 0.3, rimPower: 2.4, noiseAmp: 0.2, noiseScale: 0.15, aoMode: 1, flatR: 0.5 }); regNormal(M.cityTrim, 0.4); regEnv(M.cityTrim, 0.75);
  // v4.3 3단계: 도심 빌딩 옥상 — 방수 시트·콘크리트 슬래브 텍스처 (옥상에 옆면 창문 텍스처가 입혀지지 않도록 별도 슬래브가 사용)
  M.cityRoof = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.cityRoof, normalMap: T.concreteNormal, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.93, metalness: 0.02, envMapIntensity: 0.12 });
  patchStd(M.cityRoof, { rim: 0.06, rimPower: 2.6, noiseAmp: 0.34, noiseScale: 0.05, aoMode: 0, flatR: 0.92 }); regNormal(M.cityRoof, 0.35); regEnv(M.cityRoof, 0.12);
  M.beacon = new THREE.MeshBasicMaterial({ color: 0xff3b2d, toneMapped: true }); M.beacon.userData._own = true;
  M.lamp = new THREE.MeshBasicMaterial({ color: 0xffd48a, toneMapped: true }); M.lamp.userData._own = true;
  M.lmGlassBand = new THREE.MeshStandardMaterial({ color: 0xa9dcff, transparent: true, opacity: 0.55, roughness: 0.08, metalness: 0.45, envMapIntensity: 1.5 });
  regEnv(M.lmGlassBand, 1.5);
  S.cityBeaconMat = M.beacon;
  // 다이버: 매끄러운 피부(MeshPhysicalMaterial sheen) · 투톤 수영복 · 수모 · 투명 틴트 고글
  M.skin = new THREE.MeshPhysicalMaterial({ color: 0xf2b28f, roughness: 0.50, metalness: 0.0, sheen: 0.62, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffd8c2), clearcoat: 0.06, clearcoatRoughness: 0.6, normalMap: T.skinNormal, normalScale: new THREE.Vector2(0.06, 0.06), envMapIntensity: 0.42 });
  patchStd(M.skin, { rim: 0.46, rimPower: 2.2, rimColor: 0xd8f0ff, noiseAmp: 0.07, noiseScale: 0.9, aoMode: 0, flatR: 0.52, sss: 0.85, sssColor: 0xffb894 }); regNormal(M.skin, 0.06); regEnv(M.skin, 0.42);
  const suitCv = makeCanvas(256, 256, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, w, 0);
    grd.addColorStop(0, '#0c2e78'); grd.addColorStop(0.5, '#1552c8'); grd.addColorStop(1, '#0c2e78');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    for (const u of [0.25, 0.75]) {
      const x = u * w;
      g.fillStyle = '#38bdf8'; g.fillRect(x - 14, 0, 28, h);
      g.fillStyle = '#f8fafc'; g.fillRect(x - 20, 0, 4, h); g.fillRect(x + 16, 0, 4, h);
      g.fillStyle = '#facc15'; g.fillRect(x - 3, 0, 6, h);
    }
    const rnd = rng(5150);
    for (let i = 0; i < 1400; i++) { const v = rnd() < 0.5 ? 255 : 0; g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.03 + rnd() * 0.05).toFixed(3) + ')'; g.fillRect(rnd() * w, rnd() * h, 1.5, 1.5); }
  });
  M.suitTex = texFromCanvas(suitCv, { srgb: true });
  M.suit = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: M.suitTex, normalMap: T.clothNormal, normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.46, metalness: 0.08, sheen: 0.5, sheenRoughness: 0.4, sheenColor: new THREE.Color(0x9ad4ff), clearcoat: 0.22, clearcoatRoughness: 0.35, envMapIntensity: 0.65 });
  patchStd(M.suit, { rim: 0.5, rimPower: 2.0, rimColor: 0xbfe6ff, noiseAmp: 0.24, noiseScale: 2.4, aoMode: 0, flatR: 0.62, sss: 0.45, sssColor: 0x8fd0ff }); regNormal(M.suit, 0.45); regEnv(M.suit, 0.65);
  M.cap = new THREE.MeshStandardMaterial({ color: 0x1f9cf0, normalMap: T.clothNormal, normalScale: new THREE.Vector2(0.22, 0.22), roughness: 0.28, metalness: 0.12, envMapIntensity: 0.8 });
  patchStd(M.cap, { rim: 0.62, rimPower: 2.0, rimColor: 0xd6f2ff, noiseAmp: 0.16, noiseScale: 3.0, aoMode: 0, flatR: 0.44, sss: 0.55, sssColor: 0x9fe0ff }); regNormal(M.cap, 0.22); regEnv(M.cap, 0.8);
  // 고글: 반투명 클리어/틴트 렌즈 — 눈과 표정이 들여다보인다
  M.lens = new THREE.MeshPhysicalMaterial({ color: 0xdff8ff, transparent: true, opacity: 0.13, roughness: 0.10, metalness: 0.0, clearcoat: 0.35, clearcoatRoughness: 0.08, envMapIntensity: 0.75, depthWrite: false, side: THREE.DoubleSide });
  patchStd(M.lens, { rim: 0.5, rimPower: 2.2, rimColor: 0xffffff, noiseAmp: 0.0, noiseScale: 1.0, aoMode: 0, flatR: 0.1 }); regEnv(M.lens, 0.75);
  M.strap = new THREE.MeshStandardMaterial({ color: 0x0f1c33, roughness: 0.42, metalness: 0.15, envMapIntensity: 0.4 });
  M.brow = new THREE.MeshStandardMaterial({ color: 0x2a2118, roughness: 0.6, metalness: 0.0 });
  M.eye = new THREE.MeshStandardMaterial({ color: 0x16223a, roughness: 0.25, metalness: 0.0 });
  S.mat = M;
}

// ------------------------------------------------------------------ 랜드마크 재질
export function buildLandmarkMats() {
  const T = S.tex, M = S.mat;
  M.stone = new THREE.MeshStandardMaterial({ color: 0xd8ccb9, normalMap: T.concreteNormal, normalScale: new THREE.Vector2(0.45, 0.45), roughnessMap: T.concreteRough, roughness: 1.0, metalness: 0.02, envMapIntensity: 0.3 });
  patchStd(M.stone, { rim: 0.18, rimPower: 2.6, noiseAmp: 0.72, noiseScale: 0.045, aoMode: 1, flatR: 0.9 }); regNormal(M.stone, 0.45); regEnv(M.stone, 0.3);
  M.patina = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.patinaAlbedo, normalMap: T.patinaNormal, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.74, metalness: 0.25, envMapIntensity: 0.7 });
  patchStd(M.patina, { rim: 0.32, rimPower: 2.4, rimColor: 0xcff5e6, noiseAmp: 0.5, noiseScale: 0.05, aoMode: 1, flatR: 0.8 }); regNormal(M.patina, 0.5); regEnv(M.patina, 0.7);
  M.gold = new THREE.MeshStandardMaterial({ color: 0xffd267, emissive: 0xffb43a, emissiveIntensity: 1.4, roughness: 0.3, metalness: 0.7, envMapIntensity: 1.2 });
  patchStd(M.gold, { rim: 0.6, rimPower: 2.0, rimColor: 0xfff0b0, noiseAmp: 0.08, noiseScale: 0.3, aoMode: 0, flatR: 0.3 }); regEnv(M.gold, 1.2);
  M.lotteGlass = (function () {
    const m = new THREE.MeshStandardMaterial({ color: 0xc4d9ec, map: T.lotteTex.albedo, emissiveMap: T.lotteTex.emissive, emissive: 0xffffff, emissiveIntensity: 0.42, roughnessMap: T.lotteTex.rough, roughness: 1.0, metalness: 0.55, normalMap: T.lotteTex.normal, normalScale: new THREE.Vector2(0.8, 0.8), envMapIntensity: 1.4 });
    patchStd(m, { rim: 0.30, rimPower: 2.4, rimColor: 0xdff2ff, noiseAmp: 0.12, noiseScale: 0.05, aoMode: 1, flatR: 0.16 }); regNormal(m, 0.8); regEnv(m, 1.4);
    return m;
  })();
  // v4.3 2단계: 롯데월드타워 — 사선 다이아그리드 오버레이(알파 텍스처) · 반투명 유리 크라운 · 내부 프레임 전용 강철 · 곡면 밀착 V 슬릿
  M.lotteDiagrid = (function () {
    const m = new THREE.MeshStandardMaterial({ color: 0xbcd6ec, map: T.lotteDiagrid, transparent: true, opacity: 0.72, roughness: 0.26, metalness: 0.72, envMapIntensity: 1.3, depthWrite: false, side: THREE.DoubleSide });
    patchStd(m, { rim: 0.34, rimPower: 2.3, rimColor: 0xe6f4ff, noiseAmp: 0.0, noiseScale: 0.05, aoMode: 0, flatR: 0.30 }); regEnv(m, 1.3);
    return m;
  })();
  M.lotteCrownGlass = (function () {
    // v4.3 2단계: 크라운 유리는 본체와 같은 롯데 유리 텍스처를 그대로 공유(추가 GPU 업로드 0)
    const m = new THREE.MeshStandardMaterial({ color: 0xd9ecff, map: T.lotteTex.albedo, emissiveMap: T.lotteTex.emissive, emissive: 0xd8ecff, emissiveIntensity: 0.35, roughnessMap: T.lotteTex.rough, roughness: 0.22, metalness: 0.34, normalMap: T.lotteTex.normal, normalScale: new THREE.Vector2(0.5, 0.5), transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.75 });
    patchStd(m, { rim: 0.6, rimPower: 2.0, rimColor: 0xe8f6ff, noiseAmp: 0.05, noiseScale: 0.05, aoMode: 0, flatR: 0.12 }); regNormal(m, 0.5); regEnv(m, 1.75);
    return m;
  })();
  M.lotteSteel = new THREE.MeshStandardMaterial({ color: 0xc2d3e3, roughness: 0.28, metalness: 0.8, envMapIntensity: 1.35 });
  patchStd(M.lotteSteel, { rim: 0.4, rimPower: 2.2, rimColor: 0xe8f6ff, noiseAmp: 0.1, noiseScale: 0.05, aoMode: 0, flatR: 0.26 }); regEnv(M.lotteSteel, 1.35);
  M.lotteSlit = new THREE.MeshStandardMaterial({ color: 0x16344f, roughness: 0.18, metalness: 0.78, envMapIntensity: 1.2, side: THREE.DoubleSide });
  patchStd(M.lotteSlit, { rim: 0.25, rimPower: 2.4, rimColor: 0x9fc8e8, noiseAmp: 0.05, noiseScale: 0.1, aoMode: 0, flatR: 0.2 }); regEnv(M.lotteSlit, 1.15);
  M.lotteCrown = new THREE.MeshStandardMaterial({ color: 0xcfdce8, roughness: 0.26, metalness: 0.85, envMapIntensity: 1.45 });
  patchStd(M.lotteCrown, { rim: 0.4, rimPower: 2.2, rimColor: 0xe8f6ff, noiseAmp: 0.1, noiseScale: 0.05, aoMode: 0, flatR: 0.22 }); regEnv(M.lotteCrown, 1.45);
  // v4.3 2단계: 부르즈 할리파 고해상도 커튼월(1024² 알루미늄 멀리언·층선) + 세트백 데크·파라펫 알루미늄 트림
  M.burjGlass = (function () {
    const F = T.burjFacade;
    // v4.3 2단계: 1024² 유리 커튼월(알베도·노멀) + 512² 발광 — GPU 메모리 절약을 위해 거칠기 맵은 두지 않고 상수 roughness 사용
    const a = F.albedo.clone(), n = F.normal.clone(), e = F.emissive.clone();
    [a, n, e].forEach(t => { t.needsUpdate = true; t.repeat.set(1 / 16, 1 / 16); });
    const m = new THREE.MeshStandardMaterial({ color: 0xd8e6f2, map: a, emissiveMap: e, emissive: 0xffffff, emissiveIntensity: 0.45, roughness: 0.24, metalness: 0.66, normalMap: n, normalScale: new THREE.Vector2(1.05, 1.05), envMapIntensity: 1.6 });
    patchStd(m, { rim: 0.38, rimPower: 2.2, rimColor: 0xdff2ff, noiseAmp: 0.06, noiseScale: 0.04, aoMode: 1, flatR: 0.16 }); regNormal(m, 1.05); regEnv(m, 1.6);
    return m;
  })();
  M.burjDeck = new THREE.MeshStandardMaterial({ color: 0xb9cadb, roughness: 0.34, metalness: 0.55, envMapIntensity: 1.15 });
  patchStd(M.burjDeck, { rim: 0.3, rimPower: 2.4, rimColor: 0xe4f4ff, noiseAmp: 0.2, noiseScale: 0.06, aoMode: 0, flatR: 0.3 }); regEnv(M.burjDeck, 1.15);
  M.burjTrim = new THREE.MeshStandardMaterial({ color: 0xdbe6ef, roughness: 0.3, metalness: 0.78, envMapIntensity: 1.4 });
  patchStd(M.burjTrim, { rim: 0.42, rimPower: 2.2, rimColor: 0xe8f6ff, noiseAmp: 0.08, noiseScale: 0.05, aoMode: 0, flatR: 0.26 }); regEnv(M.burjTrim, 1.4);
  M.burjSteel = new THREE.MeshStandardMaterial({ color: 0xc6d3e0, roughness: 0.3, metalness: 0.82, envMapIntensity: 1.3 });
  patchStd(M.burjSteel, { rim: 0.4, rimPower: 2.2, rimColor: 0xe8f6ff, noiseAmp: 0.08, noiseScale: 0.05, aoMode: 0, flatR: 0.26 }); regEnv(M.burjSteel, 1.3);
  // v4.3 2단계: 최상단 항공장애등 전용 점멸 재질(도시 64동 공용 M.beacon 과 분리 — updateLandmarks 에서 1.6초 주기로 점멸)
  M.lotteBeacon = new THREE.MeshBasicMaterial({ color: 0xff5a3c, toneMapped: true }); M.lotteBeacon.userData._own = true;
  M.burjBeacon = new THREE.MeshBasicMaterial({ color: 0xff3b2d, toneMapped: true }); M.burjBeacon.userData._own = true;
  M.glassDark = new THREE.MeshStandardMaterial({ color: 0x0b1a33, roughness: 0.35, metalness: 0.5, envMapIntensity: 0.6 });
  regEnv(M.glassDark, 0.6);
  // 랜드마크 전용(고도 안개 페이드용 uHaze를 따로 제어 — 플레이어 타워/보드와 공유하지 않음)
  M.eiffel = new THREE.MeshStandardMaterial({ color: 0x8a6c50, normalMap: T.metalNormal, normalScale: new THREE.Vector2(0.5, 0.5), roughnessMap: T.metalRough, roughness: 1.0, metalness: 0.4, envMapIntensity: 0.85 });
  patchStd(M.eiffel, { rim: 0.32, rimPower: 2.4, noiseAmp: 0.5, noiseScale: 0.04, aoMode: 1, flatR: 0.85 }); regNormal(M.eiffel, 0.5); regEnv(M.eiffel, 0.85);
  // v4.3 3단계: 에펠탑 4개 다리 석조 교각 받침대(콘크리트/석재) — 랜드마크 전용 재질(대기 안개 uHaze 를 에펠과 같이 받도록 eiffel 재질 목록에 포함)
  M.eiffelStone = new THREE.MeshStandardMaterial({ color: 0xe2d6c2, map: T.concreteAlbedo, normalMap: T.concreteNormal, normalScale: new THREE.Vector2(0.65, 0.65), roughnessMap: T.concreteRough, roughness: 1.0, metalness: 0.02, envMapIntensity: 0.28 });
  patchStd(M.eiffelStone, { rim: 0.16, rimPower: 2.6, noiseAmp: 0.62, noiseScale: 0.09, aoMode: 1, flatR: 0.9 }); regNormal(M.eiffelStone, 0.65); regEnv(M.eiffelStone, 0.28);
  M.lmSteel = new THREE.MeshStandardMaterial({ color: 0xb4c4d8, normalMap: T.metalNormal, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.34, metalness: 0.72, envMapIntensity: 1.0 });
  patchStd(M.lmSteel, { rim: 0.36, rimPower: 2.3, noiseAmp: 0.2, noiseScale: 0.05, aoMode: 0, flatR: 0.72 }); regNormal(M.lmSteel, 0.35); regEnv(M.lmSteel, 1.0);
  M.lmConcrete = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.concreteAlbedo, normalMap: T.concreteNormal, normalScale: new THREE.Vector2(0.75, 0.75), roughnessMap: T.concreteRough, roughness: 1.0, metalness: 0.02, envMapIntensity: 0.35 });
  patchStd(M.lmConcrete, { rim: 0.2, rimPower: 2.6, noiseAmp: 0.84, noiseScale: 0.09, aoMode: 1, flatR: 0.93 }); regNormal(M.lmConcrete, 0.75); regEnv(M.lmConcrete, 0.35);
  M.lmBoard = new THREE.MeshStandardMaterial({ color: 0x2f7df6, normalMap: T.clothNormal, normalScale: new THREE.Vector2(0.25, 0.25), roughness: 0.28, metalness: 0.12, envMapIntensity: 0.9 });
  patchStd(M.lmBoard, { rim: 0.4, rimPower: 2.2, noiseAmp: 0.28, noiseScale: 0.9, aoMode: 0, flatR: 0.78 }); regNormal(M.lmBoard, 0.25); regEnv(M.lmBoard, 0.9);
  // v4.3 1단계 여신상: 금속/유리 3단 불꽃(emissive) · 음각 얼굴(눈썹·눈·입술) · 정판(JULY IV MDCCLXXVI) 표면
  M.patinaDark = new THREE.MeshStandardMaterial({ color: 0x2f6e63, roughness: 0.62, metalness: 0.3, envMapIntensity: 0.5 });
  patchStd(M.patinaDark, { rim: 0.18, rimPower: 2.4, noiseAmp: 0.3, noiseScale: 0.5, aoMode: 0, flatR: 0.6 }); regEnv(M.patinaDark, 0.5);
  M.flame = new THREE.MeshStandardMaterial({ color: 0xff9a2e, emissive: 0xff5a00, emissiveIntensity: 1.5, roughness: 0.25, metalness: 0.15, transparent: true, opacity: 0.82, depthWrite: false });
  M.flameMid = new THREE.MeshStandardMaterial({ color: 0xffc24a, emissive: 0xffa020, emissiveIntensity: 1.75, roughness: 0.2, metalness: 0.1 });
  M.flameCore = new THREE.MeshBasicMaterial({ color: 0xffe6a0, toneMapped: true });
  M.tabletTex = (function () {
    const cv = makeCanvas(256, 512, (g, w, h) => {
      const rss = rng(4310);
      g.fillStyle = '#7cc4ad'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 44; i++) { g.fillStyle = rss() < 0.5 ? 'rgba(40,110,95,0.16)' : 'rgba(190,240,215,0.14)'; g.fillRect(rss() * w, 0, 2 + rss() * 6, h); }
      g.strokeStyle = '#e6c26a'; g.lineWidth = 14; g.strokeRect(16, 16, w - 32, h - 32);
      g.strokeStyle = 'rgba(70,50,10,0.55)'; g.lineWidth = 3; g.strokeRect(30, 30, w - 60, h - 60);
      g.fillStyle = '#274f48'; g.textAlign = 'center'; g.textBaseline = 'middle';
      let fw = 50; g.font = '700 ' + fw + 'px Georgia, "Times New Roman", serif';
      while (g.measureText('MDCCLXXVI').width > 188 && fw > 12) { fw -= 2; g.font = '700 ' + fw + 'px Georgia, "Times New Roman", serif'; }
      g.fillText('JULY', w / 2, h * 0.42);
      g.fillText('IV', w / 2, h * 0.53);
      g.fillText('MDCCLXXVI', w / 2, h * 0.635);
    });
    return texFromCanvas(cv, { srgb: true });
  })();
  M.tabletFace = new THREE.MeshStandardMaterial({ map: M.tabletTex, roughness: 0.5, metalness: 0.35, envMapIntensity: 0.7 });
  patchStd(M.tabletFace, { rim: 0.3, rimPower: 2.4, rimColor: 0xfff0c0, noiseAmp: 0.25, noiseScale: 0.3, aoMode: 0, flatR: 0.6 }); regEnv(M.tabletFace, 0.7);
  // 랜드마크 재질은 자체 대기 원근(하늘색 페이드)을 쓰므로 three 기본 fog는 끈다
  [M.stone, M.patina, M.gold, M.lotteGlass, M.lotteCrown, M.lotteCrownGlass, M.lotteDiagrid, M.lotteSteel, M.lotteSlit, M.burjGlass, M.burjDeck, M.burjTrim, M.burjSteel, M.glassDark, M.eiffel, M.eiffelStone, M.lmSteel, M.lmConcrete, M.lmBoard, M.lmGlassBand, M.lamp, M.beacon, M.lotteBeacon, M.burjBeacon, M.patinaDark, M.flame, M.flameMid, M.flameCore, M.tabletFace].forEach(m => { m.fog = false; });
}

// ------------------------------------------------------------------ 조명 · 하늘 · 구름
export function buildLights() {
  const scene = RT.scene;
  RT.hemiLight = new THREE.HemisphereLight(0xcfe8ff, 0x223f62, 0.92);
  scene.add(RT.hemiLight);

  const dirLight = new THREE.DirectionalLight(0xfff1d6, 3.0);
  RT.dirLight = dirLight;
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(Q.shadowSize, Q.shadowSize);
  const sc = dirLight.shadow.camera;
  sc.left = -16; sc.right = 16; sc.top = 16; sc.bottom = -16; sc.near = 1; sc.far = 160;
  sc.updateProjectionMatrix();
  dirLight.shadow.bias = -0.0004;
  dirLight.shadow.normalBias = 0.03;
  if ('radius' in dirLight.shadow) dirLight.shadow.radius = 4;
  RT.sunTarget = new THREE.Object3D();
  RT.sunTarget.position.set(0, 0, 0);
  scene.add(RT.sunTarget);
  dirLight.target = RT.sunTarget;
  scene.add(dirLight);

  // 그림자 OFF용 쌍둥이 라이트 (셰이더 재컴파일 없이 그림자만 끔)
  RT.dirLightNS = new THREE.DirectionalLight(0xfff1d6, 0);
  RT.dirLightNS.castShadow = false;
  RT.dirLightNS.target = RT.sunTarget;
  scene.add(RT.dirLightNS);

  RT.rimLight = new THREE.DirectionalLight(0x8fd4ff, 1.4);
  RT.rimLight.position.set(-0.6, 0.4, -1);
  scene.add(RT.rimLight);
  S.dirI = 3.0;
}

// v4.0 대기 산란 하늘 셰이더: Rayleigh/Mie 느낌 그라디언트 + 태양 원반·코로나 + 지평선 광학 + 디더링
//   + v4.0 우주 모드: 다층 별무리(크기·색온도 다양) + 은하수 띠 + 재진입 지평선 주황 발광
export function buildSky() {
  const scene = RT.scene;
  const uni = {
    uTop: { value: new THREE.Color(0x1756bd) }, uMid: { value: new THREE.Color(0x3b84dd) }, uBot: { value: new THREE.Color(0xa9d1f1) }, uGnd: { value: new THREE.Color(0x2c4f78) },
    uSunDir: { value: new THREE.Vector3().copy(RT.SUN_DIR) }, uSunCol: { value: new THREE.Color(0xfff2c8) }, uCloudCol: { value: new THREE.Color(0.96, 0.98, 1.0) }, uStarK: { value: 0 }, uTime: { value: 0 },
    uSpaceK: { value: 0 }, uReentryK: { value: 0 }
  };
  RT.skyUni = uni;
  SHARED.uSkyBot.value = uni.uBot.value; SHARED.uSkyMid.value = uni.uMid.value; SHARED.uSkyTop.value = uni.uTop.value;
  const mat = new THREE.ShaderMaterial({
    uniforms: uni, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vDir; uniform vec3 uTop, uMid, uBot, uGnd, uSunDir, uSunCol, uCloudCol; uniform float uStarK, uTime, uSpaceK, uReentryK;
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        float a = h21(i), b = h21(i+vec2(1.0,0.0)), c = h21(i+vec2(0.0,1.0)), d = h21(i+vec2(1.0,1.0));
        return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }
      float cfbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*n2(p); p=p*2.07+vec2(3.1,1.7); a*=0.5; } return s; }
      float h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
      vec3 h33(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yzz) * p.zyx); }
      float starLayer(vec3 d, float scale, float thresh, float sz, float bright, out vec3 tint){
        vec3 p = d * scale; vec3 i = floor(p); vec3 f = fract(p);
        float h = h31(i); tint = vec3(0.0);
        if (h < thresh) return 0.0;
        vec3 off = 0.18 + 0.64 * h33(i + 1.7);
        float dist = length(f - off);
        float b = pow(smoothstep(sz, 0.0, dist), 3.2);
        float hc = h31(i + 9.2);
        vec3 cold = vec3(0.68, 0.82, 1.0), white = vec3(0.96, 0.97, 1.0), warm = vec3(1.0, 0.80, 0.55);
        tint = hc < 0.34 ? cold : (hc < 0.78 ? white : warm);
        float tw = 0.72 + 0.28 * sin(uTime * (1.3 + h * 2.8) + h * 43.0);
        return b * tw * bright * (0.45 + 0.55 * fract(h * 91.7));
      }
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        // Rayleigh 느낌: 지평선 밝은 하늘색 → 천정 깊은 파랑
        vec3 col = mix(uBot, uMid, smoothstep(0.0, 0.24, h));
        col = mix(col, uTop, smoothstep(0.14, 0.80, h));
        col = mix(col, uGnd, smoothstep(0.0, -0.25, h));
        vec3 sd = normalize(uSunDir);
        float sdot = max(dot(d, sd), 0.0);
        // 태양 원반 + Mie 전방 산란 코로나(넓은 후광 → 좁은 핵)
        col += uSunCol * (pow(sdot, 3600.0) * 42.0 + pow(sdot, 220.0) * 0.85 + pow(sdot, 24.0) * 0.20 + pow(sdot, 5.0) * 0.05) * (1.0 - uSpaceK);
        // 지평선 쪽 대기 후광 (태양 방위 가까울수록 밝게)
        float hzBand = exp(-abs(h) * 11.0);
        vec2 dh = normalize(d.xz + vec2(1e-5)), sh2 = normalize(sd.xz + vec2(1e-5));
        col += uSunCol * hzBand * 0.030 * (0.35 + 0.65 * pow(max(dot(dh, sh2), 0.0), 3.0)) * (1.0 - uSpaceK);
        // 상공 옅은 권운(시러스) — 하늘에 깊이감
        if (h > 0.03) {
          vec2 cp = d.xz / (h + 0.22) * 1.6 + vec2(uTime * 0.002, 0.0);
          float cl = smoothstep(0.58, 0.92, cfbm(cp * 1.4)) * smoothstep(0.03, 0.22, h) * 0.20 * (1.0 - uSpaceK);
          col = mix(col, uCloudCol, cl);
        }
        // v4.0 재진입 지평선 주황 림
        if (uReentryK > 0.01) {
          float rz = exp(-abs(h) * 7.5);
          col += vec3(1.0, 0.42, 0.13) * rz * 0.42 * uReentryK;
          col += vec3(0.85, 0.30, 0.65) * exp(-abs(h) * 3.4) * 0.10 * uReentryK;
        }
        if (uStarK > 0.01 && h > 0.02 && uSpaceK < 0.6) {
          vec2 sp = floor(d.xz / (d.y + 0.35) * 240.0);
          float st = step(0.9965, h21(sp));
          float tw = 0.6 + 0.4 * sin(uTime * 2.0 + h21(sp + 3.1) * 40.0);
          col += vec3(0.9, 0.95, 1.0) * st * tw * uStarK * (1.0 - uSpaceK) * smoothstep(0.02, 0.3, h);
        }
        // v4.0 우주: 칠흑 배경 + 다층 별무리 + 은하수 띠
        if (uSpaceK > 0.001) {
          vec3 bn = normalize(vec3(0.30, 0.90, -0.32));
          float bnd = dot(d, bn);
          float band = exp(-bnd * bnd / (0.21 * 0.21));
          float mwn = cfbm(d.xz * 3.1 + d.y * 2.4 + vec2(1.7, 4.2));
          float dust = cfbm(d.xy * 5.3 + 3.7);
          vec3 mwCol = mix(vec3(0.14, 0.18, 0.40), vec3(0.58, 0.52, 0.46), mwn);
          vec3 spaceCol = vec3(0.0015, 0.002, 0.007);
          spaceCol += mwCol * band * (0.30 + 0.70 * mwn) * 0.62;
          spaceCol *= 1.0 - 0.42 * band * smoothstep(0.42, 0.72, dust);
          vec3 t1, t2, t3;
          float s1 = starLayer(d, 150.0, 0.962, 0.20, 1.25, t1);
          float s2 = starLayer(d, 82.0, 0.976, 0.17, 2.05, t2);
          float s3 = starLayer(d, 36.0, 0.972, 0.135, 3.6, t3);
          spaceCol += t1 * s1 + t2 * s2 + t3 * s3;
          col = mix(col, spaceCol, uSpaceK);
        }
        col += (h21(gl_FragCoord.xy) - 0.5) / 255.0;   // 밴딩 제거 디더
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1900, 40, 24), mat);
  skyMesh.renderOrder = -10; skyMesh.frustumCulled = false;
  scene.add(skyMesh);
  RT.skyMesh = skyMesh;
}

// v3.0 다층 구름: 고공 원경 구름 + 뚫고 지나가는 4개 구름층(150/320/500/660m) + 위습
export function buildClouds() {
  const scene = RT.scene;
  const g = new THREE.Group();
  const r = rng(9001);
  // 원경 구름 (기존)
  for (let i = 0; i < 10; i++) {
    const m = new THREE.SpriteMaterial({ map: S.tex.cloud, transparent: true, opacity: 0.2 + r() * 0.18, depthWrite: false, fog: true, color: 0xffffff });
    const sp = new THREE.Sprite(m);
    sp.position.set(-420 + r() * 880, 100 + r() * 520, -300 + r() * 420);
    const s = 70 + r() * 120; sp.scale.set(s * 1.9, s * 0.85, 1);
    sp.material.rotation = (r() - 0.5) * 0.3;
    g.add(sp);
  }
  // v3.0 구름 층별 퍼프 구름 (낙하 경로 주변을 실제로 지나감 — 성기게 배치해 하늘이 뚫려 보이게)
  S.cloudBanks = [];
  for (const L of CLOUD_LAYERS) {
    const rr = rng(L.seed);
    const bank = new THREE.Group(); bank.userData.layerY = L.y;
    bank.userData.items = [];
    // (a) 층 위를 떠다니는 성긴 구름 (경로 반경 48~230m, 층마다 고르게 분산)
    for (let i = 0; i < L.n; i++) {
      const ang = (i / L.n) * TAU + (rr() - 0.5) * 0.45;
      const rad = 48 + Math.pow(rr(), 1.5) * 190;
      const x = POOL.cx + Math.cos(ang) * rad, z = Math.sin(ang) * rad - 10;
      const m = new THREE.SpriteMaterial({ map: S.tex.cloudPuff, transparent: true, opacity: 0.30 + rr() * 0.22, depthWrite: false, fog: true, color: 0xffffff });
      const sp = new THREE.Sprite(m);
      sp.position.set(x, L.y + (rr() - 0.5) * L.h * 1.3, z);
      const s = 22 + rr() * 34; sp.scale.set(s * 1.8, s * 0.74, 1);
      sp.material.rotation = (rr() - 0.5) * 0.35;
      bank.add(sp); bank.userData.items.push({ sp, base: m.opacity });
    }
    // (b) 낙하 경로 바로 옆을 스쳐 가는 통과 구름 (작게, 2~3개)
    for (let i = 0; i < 3; i++) {
      const ang = 0.25 + i * 0.35 + (rr() - 0.5) * 0.2;   // 카메라가 보는 방향 부근
      const rad = 26 + rr() * 26;
      const x = 3.25 + Math.cos(ang) * rad, z = Math.sin(ang) * rad;
      const m = new THREE.SpriteMaterial({ map: S.tex.cloudPuff, transparent: true, opacity: 0.42 + rr() * 0.16, depthWrite: false, fog: true, color: 0xf6faff });
      const sp = new THREE.Sprite(m);
      sp.position.set(x, L.y + (rr() - 0.5) * L.h * 0.7, z);
      const s = 14 + rr() * 16; sp.scale.set(s * 1.9, s * 0.72, 1);
      sp.material.rotation = (rr() - 0.5) * 0.4;
      bank.add(sp); bank.userData.items.push({ sp, base: m.opacity });
    }
    // 같은 층의 얇은 위습 (원경)
    for (let i = 0; i < 5; i++) {
      const ang = rr() * TAU, rad = 110 + rr() * 170;
      const m = new THREE.SpriteMaterial({ map: S.tex.wisp, transparent: true, opacity: 0.20 + rr() * 0.16, depthWrite: false, fog: true, color: 0xf4f8ff });
      const sp = new THREE.Sprite(m);
      sp.position.set(POOL.cx + Math.cos(ang) * rad, L.y + (rr() - 0.5) * L.h, Math.sin(ang) * rad - 24);
      const s = 40 + rr() * 60; sp.scale.set(s * 2.4, s * 0.42, 1);
      sp.material.rotation = (rr() - 0.5) * 0.6;
      bank.add(sp); bank.userData.items.push({ sp, base: m.opacity });
    }
    g.add(bank);
    S.cloudBanks.push({ y: L.y, h: L.h, group: bank, count: bank.children.length, items: bank.userData.items });
  }
  scene.add(g);
  S.cloudGroup = g;

  const sunM = new THREE.SpriteMaterial({ map: S.tex.halo, color: 0xfff0c0, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false });
  S.sunSprite = new THREE.Sprite(sunM);
  S.sunSprite.scale.set(300, 300, 1);
  S.sunSprite.renderOrder = -5;
  scene.add(S.sunSprite);
  // v4.4 시간대별 구름 색 정용 — 모든 구름 스프라이트 재질 수집
  S.cloudMats = [];
  g.traverse((o) => { if (o.isSprite && o.material) { o.material.userData._cloudBase = true; S.cloudMats.push(o.material); } });
}

// ------------------------------------------------------------------ 건물 파사드 병합 유틸
// v4.3 3단계: 파사드 박스 — 상·하면(옥상·바닥)을 제거한 4면 벽 전용 지오메트리.
//   예전 BoxGeometry 는 +y(top) 면에도 옆면 창문 UV 가 입혀져 옥상이 창문 줄무늬로 보였다.
//   이제 위를 향하는 파사드 삼각형 0개이고, 옥상은 cityRoof(방수 루프) 슬래브가 덮는다.
//   수직 UV 도 반올림해 꽃대기 창 줄 반토막을 없앴다.
export function facadeBox(w, h, d, bay, fl) {
  const hw = w / 2, hd = d / 2, hh = h / 2;
  const ux = Math.max(1, Math.round(d / (4 * bay))), uz = Math.max(1, Math.round(w / (4 * bay))), uy = Math.max(1, Math.round(h / (4 * fl)));
  const pos = [], nor = [], uv = [], idx = [];
  const quad = (nx, nz, p0, p1, p2, p3, su, sv) => {
    const b = pos.length / 3;
    pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
    for (let i = 0; i < 4; i++) nor.push(nx, 0, nz);
    uv.push(0, 0, su, 0, su, sv, 0, sv);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  quad(1, 0, [hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd], ux, uy);     // +x
  quad(-1, 0, [-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd], ux, uy); // -x
  quad(0, 1, [-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd], uz, uy);     // +z
  quad(0, -1, [hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd], uz, uy); // -z
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
export function mergeGeos(list) {
  let vc = 0, ic = 0;
  for (const g of list) { vc += g.attributes.position.count; ic += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3), uv = new Float32Array(vc * 2);
  const idx = new Uint32Array(ic);
  let vo = 0, io = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    uv.set(g.attributes.uv.array, vo * 2);
    if (g.index) { const ia = g.index.array; for (let i = 0; i < ia.length; i++) idx[io + i] = ia[i] + vo; io += ia.length; }
    else { for (let i = 0; i < g.attributes.position.count; i++) idx[io + i] = i + vo; io += g.attributes.position.count; }
    vo += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

// ------------------------------------------------------------------ 도시 · 지면 · 수영장 (v3.0)
export function buildCity() {
  const scene = RT.scene;
  const cg = new THREE.Group(); cg.name = 'city'; scene.add(cg); S.cityGroup = cg;
  // v3.0 도심 지면 지도 (2400m×2400m) — 도로망·차선·횡단보도·공원·강
  // 수영장·광장(반경 102m)은 비워 두는 링 지오메트리(구멍) — 안쪽은 물/수영장이 보인다
  // v4.3 1단계: 도심 지면 지도 반지름 1200m → 1800m 확장 — 부르즈 할리파(원점거리 1,341m)가 지면 밖 허공에 뜨지 않고 도심 지면 위에 접지
  //   텍스처(2400m 스팬)는 UV 를 1200/1800 로 되돌려 타일링하므로 근중경 블록/도로 스케일은 그대로 유지된다
  const GROUND_R = 1800;
  const groundGeo = new THREE.RingGeometry(102, GROUND_R, 160, 1);
  groundGeo.rotateX(-Math.PI / 2);
  {
    const uv = groundGeo.attributes.uv, k = 1200 / GROUND_R;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * k, 0.5 + (uv.getY(i) - 0.5) * k);
    uv.needsUpdate = true;
  }
  const ground = new THREE.Mesh(groundGeo, S.mat.groundCity);
  ground.position.set(POOL.cx, 0.2, 0);
  ground.receiveShadow = true;
  cg.add(ground);
  S.groundMesh = ground;

  // 수변 데크 링 (v5.1: 수영장 가장자리 30.15m → 52m 따뜻한 베이지/샌드 석재 데크)
  const deckGeo = new THREE.RingGeometry(30.15, 52, 128, 1);
  deckGeo.rotateX(-Math.PI / 2);
  S.tex.deckAlbedo.repeat.set(25, 25);
  const deck = new THREE.Mesh(deckGeo, S.mat.deck);
  deck.position.set(POOL.cx, 0.3, 0);
  deck.receiveShadow = true;
  cg.add(deck);
  S.deckMesh = deck;

  // v5.1 공원 잔디 링 (52m → 108m) — 싱그러운 초록 잔디로 하늘·물(쿨톤)과 웜/그린 대비
  const lawnGeo = new THREE.RingGeometry(52, 108, 128, 1);
  lawnGeo.rotateX(-Math.PI / 2);
  S.tex.lawnAlbedo.repeat.set(40, 40);
  const lawn = new THREE.Mesh(lawnGeo, S.mat.lawn);
  lawn.position.set(POOL.cx, 0.3, 0);
  lawn.receiveShadow = true;
  cg.add(lawn);
  S.lawnMesh = lawn;
  // 데크·잔디 경계 석재 엣지 링
  const lawnEdge = new THREE.Mesh(new THREE.RingGeometry(51.65, 52.35, 128, 1), S.mat.copingEdge);
  lawnEdge.rotation.x = -Math.PI / 2; lawnEdge.position.set(POOL.cx, 0.305, 0);
  lawnEdge.receiveShadow = true; cg.add(lawnEdge);

  // 수영장 벽 (원통형 개방) + 바닥 타일·레인 라인 + 코핑(테두리)
  const wallGeo = new THREE.CylinderGeometry(POOL.r, POOL.r, 14, 72, 1, true);
  S.tex.tileAlbedo.repeat.set(24, 1.8);
  const wall = new THREE.Mesh(wallGeo, S.mat.tile);
  wall.position.set(POOL.cx, -6.7, 0);
  wall.receiveShadow = true;
  cg.add(wall);

  const floorGeo = new THREE.CircleGeometry(POOL.r - 0.15, 72);
  floorGeo.rotateX(-Math.PI / 2);
  const poolFloor = new THREE.Mesh(floorGeo, S.mat.poolFloor);
  poolFloor.position.set(POOL.cx, POOL.floorY, 0);
  poolFloor.receiveShadow = true;
  cg.add(poolFloor);
  S.poolFloorMesh = poolFloor;

  // v5.1 코핑: 밝은 따뜻한 아이보리 석재 링 + 둥근 엣지(토러스)로 수영장 경계를 선명하게
  S.tex.copingAlbedo.repeat.set(16, 16);
  const coping = new THREE.Mesh(new THREE.RingGeometry(POOL.r - 0.35, POOL.r + 1.85, 128, 1), S.mat.coping);
  coping.rotation.x = -Math.PI / 2; coping.position.set(POOL.cx, 0.355, 0);
  coping.receiveShadow = true; cg.add(coping);
  const copingEdge = new THREE.Mesh(new THREE.TorusGeometry(POOL.r + 0.25, 0.28, 8, 96), S.mat.copingEdge);
  copingEdge.rotation.x = Math.PI / 2; copingEdge.position.set(POOL.cx, 0.34, 0);
  cg.add(copingEdge);
  // 물넘침 홈(배수 슬롯) — 코핑 바깥의 얇은 따뜻한 다크 홈
  const gutter = new THREE.Mesh(new THREE.RingGeometry(POOL.r + 1.85, POOL.r + 2.25, 96), new THREE.MeshStandardMaterial({ color: 0x8a7a62, roughness: 0.62, metalness: 0.12 }));
  gutter.rotation.x = -Math.PI / 2; gutter.position.set(POOL.cx, 0.318, 0);
  cg.add(gutter);

  // 레인 로프 (수면에 뜬 부표 줄 — 6개 레인 경계)
  (function buildLaneRopes() {
    const zs = [-21.6, -14.4, -7.2, 7.2, 14.4, 21.6];
    const items = [];
    for (const z of zs) {
      const half = Math.sqrt(Math.max(1, (POOL.r - 1.2) * (POOL.r - 1.2) - z * z));
      for (let x = -half; x <= half; x += 0.92) items.push([POOL.cx + x, 0.05, z]);
    }
    const geo = new THREE.SphereGeometry(0.115, 8, 6);
    const mesh = new THREE.InstancedMesh(geo, S.mat.rope, items.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1.55, 0.62, 1.0);
    const col = new THREE.Color();
    for (let i = 0; i < items.length; i++) {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
      m4.compose(new THREE.Vector3(items[i][0], items[i][1], items[i][2]), q, sc);
      mesh.setMatrixAt(i, m4);
      const t = i % 5;
      col.setHex(t === 0 ? 0xff5348 : (t === 1 ? 0xf7f7f7 : (t === 2 ? 0x2f7dff : (t === 3 ? 0xf7f7f7 : 0xffc83d))));
      mesh.setColorAt(i, col);
    }
    mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    cg.add(mesh);
    S.ropeMesh = mesh; S.ropeCount = items.length;
  })();

  // 도심 스카이라인 — 포디움·세트백 타워·옥상 설비·항공장애등·PBR 파사드 (재질별 병합 메시)
  const r = rng(4242);
  const acc = { glass: [], conc: [], res: [], trim: [], beacon: [], roof: [] };
  const addBox = (key, w, h, d, lx, ly, lz, rot, cx, cy, cz, bay, fl) => {
    // v4.3 3단계: 파사드(유리·콘크리트·주거)는 4면 벽 전용 facadeBox, 트림(코니스·파라펫·기계실)은 상·하면 포함 솔리드 박스
    const g = key === 'trim' ? new THREE.BoxGeometry(w, h, d) : facadeBox(w, h, d, bay || 3.4, fl || 3.5);
    g.translate(lx, ly, lz);
    if (rot) g.rotateY(rot);
    g.translate(cx, cy, cz);
    acc[key].push(g);
  };
  // v4.3 3단계: 옥상 슬래브(방수·콘크리트 루프) — 옥상/포디움 상면 전용, UV 를 미터 스케일(12m 타일)로 펼쳐 창문 무늬가 없게 한다
  const ROOF_TILE = 12;
  const roofBox = (w, h, d, lx, ly, lz, rot, cx, cy, cz) => {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    const su = Math.max(1, w / ROOF_TILE), sv = Math.max(1, d / ROOF_TILE);
    for (let i = 0; i < uv.count; i++) {
      const f = Math.floor(i / 4), u = uv.getX(i), v = uv.getY(i);
      if (f === 2 || f === 3) uv.setXY(i, u * su, v * sv);        // 상·하면
      else uv.setXY(i, u * (f < 2 ? sv : su), v * Math.max(1, h / ROOF_TILE));
    }
    g.translate(lx, ly, lz);
    if (rot) g.rotateY(rot);
    g.translate(cx, cy, cz);
    acc.roof.push(g);
  };
  const addCyl = (key, rt, rb, h, lx, ly, lz, rot, cx, cy, cz, seg) => {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg || 10);
    g.translate(lx, ly, lz);
    if (rot) g.rotateY(rot);
    g.translate(cx, cy, cz);
    acc[key].push(g);
  };
  const addBall = (rad, lx, ly, lz, rot, cx, cy, cz) => {
    const g = new THREE.SphereGeometry(rad, 7, 5);
    g.translate(lx, ly, lz);
    if (rot) g.rotateY(rot);
    g.translate(cx, cy, cz);
    acc.beacon.push(g);
  };
  // v4.3 3단계: 배치 검증 — 회전 사각형 SAT 최소 간격(4m) + 수영장 데크(반지름 108m) 안전 반경 밖.
  //   전수 점검에서 15쌍 관주·5동 데크 침범이 나온 뒤, 무작위 배치 루푸에서 물리적 거절 조건으로 동결했다.
  const POD_K = 1.26, GAP_MIN = 4.0, DECK_R = 108, DECK_MIN = DECK_R + 2.0;
  const rectOf = (x, z, w, d, rot) => ({ x, z, hw: w * POD_K / 2, hd: d * POD_K / 2, c: Math.cos(rot), s: Math.sin(rot) });
  const rectGap = (A, B) => {
    let g = -Infinity;
    for (const Q of [A, B]) for (const n of [[Q.c, -Q.s], [Q.s, Q.c]]) {
      const ea = A.hw * Math.abs(A.c * n[0] - A.s * n[1]) + A.hd * Math.abs(A.s * n[0] + A.c * n[1]);
      const eb = B.hw * Math.abs(B.c * n[0] - B.s * n[1]) + B.hd * Math.abs(B.s * n[0] + B.c * n[1]);
      const dd = Math.abs((A.x - B.x) * n[0] + (A.z - B.z) * n[1]) - ea - eb;
      if (dd > g) g = dd;
    }
    return g;
  };
  const distToRect = (R, px, pz) => {
    const dx = px - R.x, dz = pz - R.z;
    const lx = dx * R.c - dz * R.s, lz = dx * R.s + dz * R.c;
    const qx = Math.max(Math.abs(lx) - R.hw, 0), qz = Math.max(Math.abs(lz) - R.hd, 0);
    return Math.hypot(qx, qz);
  };
  const baseY = 0.3, N = 64;
  const layout = []; S.cityLayout = layout;
  let placed = 0, guard = 0;
  while (placed < N && guard++ < N * 90) {
    const ang = r() * TAU, rad = 112 + r() * r() * 640;
    const x = POOL.cx + Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    const azO = Math.atan2(x, -z);
    if (azO > -0.15 && azO < 1.05) continue;          // 랜드마크 부채꼴 구역 비워 둠
    if (Math.hypot(x - 3.25, z) < 95) continue;       // 플레이어 타워·수영장 주변 확보
    const w = 15 + r() * 20, d = 15 + r() * 20;
    const h = 26 + Math.pow(r(), 2) * 168;
    const rot = Math.floor(r() * 4) * Math.PI / 2 + (r() < 0.35 ? (r() - 0.5) * 0.34 : 0);
    const key = h > 95 ? 'glass' : (r() < 0.55 ? 'conc' : 'res');
    // ② 수영장 데크 안전 반경: 포디움 외곽이 데크(108m) 밖인지 검사, ④ 기존 건물과 간격
    const R = rectOf(x, z, w, d, rot);
    if (distToRect(R, POOL.cx, POOL.cz) < DECK_MIN) continue;
    let ok = true;
    for (let q = 0; q < layout.length; q++) if (rectGap(R, layout[q]) < GAP_MIN) { ok = false; break; }
    if (!ok) continue;
    placed++;
    const nT = h > 120 ? 3 : (h > 60 ? 2 : 1);
    const fr = nT === 1 ? [1] : (nT === 2 ? [0.62, 0.38] : [0.52, 0.28, 0.20]);
    let y0 = 0, ww = w, dd = d, topW = w, topD = d;
    for (let t = 0; t < nT; t++) {
      const th = h * fr[t];
      addBox(key, ww, th, dd, 0, y0 + th / 2, 0, rot, x, baseY, z);
      addBox('trim', ww + 0.7, 0.6, dd + 0.7, 0, y0 + th + 0.3, 0, rot, x, baseY, z);   // 세트백 코니스 밴드
      topW = ww; topD = dd;
      y0 += th; ww *= 0.76; dd *= 0.76;
    }
    // v4.3 3단계: 옥상 슬래브 — 코니스 띠(어두운 트림) 안쪽을 방수 루프 텍스처로 덮는다. 파라펫(z ±topD/2)·기계실은 그 위에 그대로.
    const roofW = topW - 0.7, roofD = topD - 0.7;
    roofBox(roofW, 0.16, roofD, 0, h + 0.62, 0, rot, x, baseY, z);
    // 저층부 포디움(로비·아케이드 띠 + 캐노피)
    const podH = 5 + r() * 4;
    addBox('conc', w * 1.26, podH, d * 1.26, 0, podH / 2, 0, rot, x, baseY, z);
    addBox('trim', w * 1.26 + 1.4, 0.5, d * 1.26 + 1.4, 0, podH + 0.25, 0, rot, x, baseY, z);
    // v4.3 3단계: 포디움 옥상 링도 방수 루프 슬래브로 마감(타워가 관통하는 안쪽은 타워 벽에 가려짐)
    roofBox(w * 1.26 - 0.5, 0.14, d * 1.26 - 0.5, 0, podH + 0.56, 0, rot, x, baseY, z);
    // 옥상: 파라펫 + 기계실 + 냉각탑 + 안테나 + 항공장애등
    const ty = h + 0.6;
    addBox('trim', topW, 1.1, 0.45, 0, ty + 0.55, topD / 2, rot, x, baseY, z);
    addBox('trim', topW, 1.1, 0.45, 0, ty + 0.55, -topD / 2, rot, x, baseY, z);
    addBox('trim', 0.45, 1.1, topD, topW / 2, ty + 0.55, 0, rot, x, baseY, z);
    addBox('trim', 0.45, 1.1, topD, -topW / 2, ty + 0.55, 0, rot, x, baseY, z);
    addBox('trim', topW * 0.42, 2.6, topD * 0.42, topW * 0.08, ty + 1.3, -topD * 0.08, rot, x, baseY, z);
    addCyl('trim', topW * 0.10, topW * 0.12, 2.4, -topW * 0.22, ty + 1.2, topD * 0.22, rot, x, baseY, z, 10);
    const ah = 6 + r() * 11;
    addCyl('trim', 0.12, 0.22, ah, topW * 0.08, ty + 2.6 + ah / 2, -topD * 0.08, rot, x, baseY, z, 6);
    addBall(0.6, topW * 0.08, ty + 2.6 + ah + 0.4, -topD * 0.08, rot, x, baseY, z);
    // 검증용 배치 기록 (SAT 재검사·데크 거리·옥상 재료 확인에 사용)
    layout.push({ x, z, w, d, h, rot, key, nT, topW, topD, podH, roofW, roofD, roofTopY: baseY + h + 0.70, podRoofY: baseY + podH + 0.63, hw: R.hw, hd: R.hd, c: R.c, s: R.s });
  }
  const mkCity = (list, mat) => { if (!list.length) return; const m = new THREE.Mesh(mergeGeos(list), mat); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = false; cg.add(m); };
  mkCity(acc.glass, S.mat.cityGlass); mkCity(acc.conc, S.mat.cityConc); mkCity(acc.res, S.mat.cityRes);
  mkCity(acc.trim, S.mat.cityTrim); mkCity(acc.beacon, S.mat.beacon); mkCity(acc.roof, S.mat.cityRoof);
  S.cityCount = placed;
}

// v5.0 수영장 수면 셰이더: Schlick 프레넬 플레이너 리플렉션 + 맑은 투과 + Voronoi 2겹 코스틱 + 스플래시 파문
export function buildWater() {
  const scene = RT.scene;
  const uni = {
    uTime: { value: 0 }, uCamPos: { value: new THREE.Vector3() }, uCamUnder: { value: 0 },
    uSunDir: { value: new THREE.Vector3().copy(RT.SUN_DIR) }, uSunCol: { value: new THREE.Color(0xfff1cf) }, uPoolLight: { value: 0 },
    uSkyTop: { value: new THREE.Color(0x1756bd) }, uSkyMid: { value: new THREE.Color(0x3b84dd) }, uSkyBot: { value: new THREE.Color(0xa9d1f1) },
    uDeep: { value: new THREE.Color(0x06495f) }, uShallow: { value: new THREE.Color(0x5cf0d6) }, uPoolCol: { value: new THREE.Color(0x1ad6cf) },
    uFogCol: { value: new THREE.Color(0xbfe0ff) }, uFogNear: { value: 100 }, uFogFar: { value: 1600 },
    tRefl: { value: null }, uReflMatrix: { value: new THREE.Matrix4() }, uReflK: { value: 0 }, uReflMin: { value: 0.30 }, uReflDebug: { value: 0 },
    uCaustics: { value: 0.55 }, uSplashPos: { value: new THREE.Vector3() }, uSplashT: { value: -100 },
    uPool: { value: new THREE.Vector3(POOL.cx, POOL.cz, POOL.r) }
  };
  const CAUSTIC = `
      float wHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float wNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        float a = wHash(i), b = wHash(i+vec2(1.0,0.0)), c = wHash(i+vec2(0.0,1.0)), d = wHash(i+vec2(1.0,1.0));
        return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }
      float wFbm(vec2 p){ float s = 0.0, a = 0.5; for(int i=0;i<4;i++){ s += a*wNoise(p); p = p*2.03 + vec2(11.3, 7.7); a *= 0.5; } return s; }
      vec2 cHash2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
      float causCell(vec2 uv, float t){
        vec2 i = floor(uv), f = fract(uv); float f1 = 8.0, f2 = 8.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 g = vec2(float(x), float(y)); vec2 o = cHash2(i + g);
          o = 0.5 + 0.42 * sin(t + 6.2831853 * o);
          vec2 r = g + o - f; float d = dot(r, r);
          if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
        }
        float e = sqrt(f2) - sqrt(f1);
        return pow(1.0 - clamp(e * 5.0, 0.0, 1.0), 5.0);
      }
      float causWeb(vec2 p, float t){
        return causCell(p * 0.78, t * 1.1) * 0.62 + causCell(p * 0.46 + vec2(5.2, 1.3), t * 0.75 + 3.1) * 0.55;
      }
      vec2 wGrad(vec2 p, float t){
        vec2 g = vec2(0.0);
        vec2 d1 = normalize(vec2(0.9, 0.35));  g += d1 * 0.10  * cos(dot(p, d1) * 0.62 + t * 1.35);
        vec2 d2 = normalize(vec2(-0.45, 0.9)); g += d2 * 0.11  * cos(dot(p, d2) * 1.31 + t * 1.90);
        vec2 d3 = normalize(vec2(0.7, -0.7));  g += d3 * 0.105 * cos(dot(p, d3) * 2.60 - t * 2.40);
        vec2 d4 = normalize(vec2(-0.8, -0.2)); g += d4 * 0.108 * cos(dot(p, d4) * 4.90 + t * 3.10);
        vec2 d5 = normalize(vec2(0.25, 0.97)); g += d5 * 0.085 * cos(dot(p, d5) * 9.10 + t * 4.30);
        return g;
      }
    `;
  const fs = `
      varying vec3 vW;
      uniform float uTime, uReflK, uReflMin, uReflDebug, uCaustics, uSplashT, uCamUnder, uFogNear, uFogFar, uPoolLight;
      uniform vec3 uCamPos, uSunDir, uSunCol, uDeep, uShallow, uSkyTop, uSkyMid, uSkyBot, uFogCol, uSplashPos, uPoolCol, uPool;
      uniform sampler2D tRefl; uniform mat4 uReflMatrix;
      ${CAUSTIC}
      vec3 skyFromDir(vec3 d){
        float y = clamp(d.y, 0.0, 1.0);
        vec3 c = mix(uSkyBot, uSkyMid, smoothstep(0.0, 0.3, y));
        c = mix(c, uSkyTop, smoothstep(0.25, 0.85, y));
        float cl = smoothstep(0.5, 0.9, wFbm(d.xz / (y + 0.3) * 1.4 + vec2(uTime * 0.008, 0.0)));
        c = mix(c, vec3(1.0), cl * 0.3);
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        c += uSunCol * (pow(sd, 220.0) * 2.4 + pow(sd, 14.0) * 0.25);
        return c;
      }
      void main(){
        vec2 p = vW.xz; float t = uTime;
        vec2 g = wGrad(p, t);
        float foam = 0.0;
        // 수영장 내부 마스크 (개방된 원통 수영장)
        float poolD = length(p - uPool.xy);
        float poolIn = 1.0 - smoothstep(uPool.z - 0.7, uPool.z + 0.25, poolD);
        // 수영장 가장자리 물넘침 스파클
        float edge = smoothstep(uPool.z - 1.6, uPool.z - 0.2, poolD) * poolIn;
        g += normalize(p - uPool.xy + vec2(1e-4)) * edge * 0.22 * sin(poolD * 5.0 - t * 3.0);
        // v5.1 수면 가장자리 하얀 포말(코핑 림) — "여기부터 물이다" 경계를 한눈에
        float rimD = smoothstep(uPool.z - 2.4, uPool.z - 0.05, poolD);
        float rimN = wNoise(p * 1.35 + vec2(t * 0.35, -t * 0.28)) * 0.62 + wNoise(p * 3.3 - vec2(t * 0.55, t * 0.40)) * 0.38;
        float rimFoam = poolIn * smoothstep(0.62, 0.98, rimD + (rimN - 0.5) * 0.62);
        float rimThin = poolIn * smoothstep(0.86, 0.995, rimD) * (0.55 + 0.45 * rimN);
        if (uSplashT > -50.0) {
          float age = t - uSplashT;
          if (age > 0.0 && age < 8.0) {
            vec2 dv = p - uSplashPos.xz; float r = length(dv) + 0.0001;
            float ring = sin((r - age * 7.0) * 2.4) * exp(-age * 0.85) * exp(-r * 0.05);
            g += (dv / r) * ring * 0.5;
            foam = smoothstep(0.0, 0.12, age) * exp(-age * 1.1) * (1.0 - smoothstep(0.5 + age * 2.6, 1.3 + age * 3.2, r));
          }
        }
        vec3 V = uCamPos - vW; float dist = length(V); V /= max(dist, 0.0001);
        float fogF = clamp((dist - uFogNear) / max(1.0, uFogFar - uFogNear), 0.0, 1.0);
        vec3 col; float alpha = 0.9;
        if (uCamUnder > 0.5) {
          // 수중에서 올려다본 수면: 스넬 창 + 전반사 + Voronoi 코스틱
          vec3 Nu = normalize(vec3(-g.x * 0.5, 1.0, -g.y * 0.5));
          float cosI = clamp(dot(-V, Nu), 0.0, 1.0);
          float win = smoothstep(0.55, 0.74, cosI);
          float cw = causWeb(p, t);
          vec3 skyUp = mix(uSkyBot, uSkyMid, 0.55) * 1.15;
          vec3 winCol = skyUp + uSunCol * cw * 0.9 * uCaustics;
          vec3 tir = mix(uDeep * 0.55, uShallow * 0.8, 0.35 + 0.25 * cw * uCaustics);
          col = mix(tir, winCol, win);
          col += vec3(0.9, 0.97, 1.0) * foam * 0.9;
          col = mix(col, uFogCol, fogF * 0.55);
          alpha = 0.86;
        } else {
          vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
          float ndv = clamp(dot(N, V), 0.0, 1.0);
          // v5.0 Schlick 프레넬 (F0 = uReflMin) — 수직 시 바닥 투과, 저각 시 거울 반사
          float fres = clamp(uReflMin + (1.0 - uReflMin) * pow(1.0 - ndv, 5.0), 0.0, 1.0);
          vec3 R = reflect(-V, N); R.y = abs(R.y);
          vec3 sky = skyFromDir(normalize(R));
          float cw = causWeb(p, t);
          vec3 body = mix(uDeep, uShallow, 0.35 + 0.45 * ndv);
          // 수영장 안쪽: v5.1 밝은 에메랄드 시안/아쿠아 수면층 + 일렁이는 빛무늬 + 야경 수중 조명
          if (poolIn > 0.001) {
            vec3 poolBody = mix(uPoolCol * 0.82, uShallow * 1.14, 0.28 + 0.58 * ndv);
            float lane = 1.0 - smoothstep(0.0, 0.55, abs(sin((p.y) * 0.5236)));
            poolBody = mix(poolBody, poolBody * 0.66, lane * 0.30);
            poolBody += uSunCol * cw * 0.24 * uCaustics;
            poolBody += vec3(0.55, 1.0, 0.92) * cw * 0.34 * uCaustics * (0.35 + 0.65 * ndv);
            poolBody += vec3(0.24, 0.95, 0.88) * uPoolLight * (0.38 + 0.42 * cw) * (0.65 + 0.35 * ndv);
            body = mix(body, poolBody, poolIn);
          }
          vec3 refl = sky;
          if (uReflK > 0.001) {
            vec4 pr = uReflMatrix * vec4(vW, 1.0);
            vec2 ruv = pr.xy / max(pr.w, 0.0001);
            // 물결 노멀 UV 흔들림 — 도시·에펠탑·다이버·러버덕 거울상이 물결 따라 일렁인다
            ruv += N.xz * 0.055 + vec2(sin(t * 1.3 + p.y * 0.55), cos(t * 1.1 + p.x * 0.45)) * 0.004;
            vec4 rc = texture2D(tRefl, clamp(ruv, vec2(0.002), vec2(0.998)));
            refl = mix(sky, rc.rgb, uReflK);
            if (uReflDebug > 0.5) { gl_FragColor = vec4(rc.rgb, 1.0); return; }
          }
          float sd = max(dot(R, normalize(uSunDir)), 0.0);
          refl += uSunCol * (pow(sd, 320.0) * 3.6 + pow(sd, 26.0) * 0.30);
          // 매질 흡수/틴트: 수직 시 바닥(딥 네이비 타일·코스틱)이 맑게 비치고, 저각 시 반사가 지배 (물리적 프리멀티플라이드 블렌딩)
          float absorb = mix(0.13, 0.50, 1.0 - ndv);
          vec3 prem = refl * fres + body * ((1.0 - fres) * absorb);
          float A = clamp(fres + (1.0 - fres) * absorb, 0.06, 0.94);
          col = prem / max(A, 1e-3);
          col += vec3(0.88, 0.99, 0.97) * foam * 1.25;
          col += vec3(0.92, 0.98, 1.0) * edge * 0.18;
          // v5.1 수면 가장자리·입수 구역 하얀 포말 강조
          col = mix(col, vec3(0.95, 1.0, 0.99), rimFoam * 0.72);
          col += vec3(0.88, 1.0, 0.98) * rimThin * 0.55;
          A = max(A, rimFoam * 0.9);
          col = mix(col, uFogCol, fogF * 0.5);
          alpha = A;
        }
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`;
  const mat = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: true,
    vertexShader: `varying vec3 vW; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: fs
  });
  // v4.3 2단계: 1400×1400m 평면 → 수영장 외곽(반지름 POOL.r + 코핑 안쪽 0.55m)만 덮는 원판으로 축소
  //   도심 지면(y=0.2)·데크(y=0.3) 아래로 물 평면이 더 이상 깔리지 않으므로 원경(800~1200m) 깊이 충돌(z-fighting)이 원천적으로 0
  const geo = new THREE.CircleGeometry(POOL.r + 0.55, 96);
  geo.rotateX(-Math.PI / 2);
  const waterMesh = new THREE.Mesh(geo, mat);
  waterMesh.name = 'poolWater';
  waterMesh.position.set(POOL.cx, 0, 0);
  waterMesh.renderOrder = 3;
  waterMesh.frustumCulled = false;
  scene.add(waterMesh);
  RT.waterMesh = waterMesh;
  S.waterUni = uni;
  // v5.0 코스틱 공유 유니폼
  if (SHARED.uPoolC && !SHARED.uPoolC.value) SHARED.uPoolC.value = new THREE.Vector2(POOL.cx, POOL.cz);
  if (SHARED.uWaterY) SHARED.uWaterY.value = 0;
  if (SHARED.uPoolR) SHARED.uPoolR.value = POOL.r;
}

// ------------------------------------------------------------------ 환경맵 (HDRI PMREM)
export function makeEnvCanvas(zone) {
  // v4.4: zone 0~2 = 낮 · 10~12 = 노을 · 20~22 = 야경 (끝자리 숫자 0=고도, 1=중, 2=지면)
  const kind = zone >= 20 ? 2 : (zone >= 10 ? 1 : 0);
  const z = zone % 10;
  const W = 512, H = 256;
  const PAL = [
    [['#04081c', '#0c2564', '#6ea8f0', '#cfe4ff'], ['#0b2a6b', '#2f7ad6', '#9fd8ff', '#e8f6ff'], ['#1a62c4', '#5fb0f2', '#c6eaff', '#f4fbff']],
    [['#140f36', '#4a2258', '#e0704a', '#ffc27a'], ['#2a1a52', '#7a3460', '#ff8a4c', '#ffd08a'], ['#3a225c', '#9a4658', '#ff9a52', '#ffe0a0']],
    [['#01030a', '#050b1e', '#16244e', '#3a4e80'], ['#02050e', '#071030', '#1a2858', '#405888'], ['#030612', '#0a1536', '#1e2f66', '#4a64a0']]
  ];
  const GND = [
    ['#3a5a8c', '#27436e', '#16294a'],
    ['#6a3444', '#44223a', '#221428'],
    ['#0c1428', '#080e1e', '#04070f']
  ];
  return makeCanvas(W, H, (c) => {
    const pal = PAL[kind][z], gnd = GND[kind];
    const gr = c.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0.0, pal[0]);
    gr.addColorStop(0.32, pal[1]);
    gr.addColorStop(0.48, pal[2]);
    gr.addColorStop(0.505, pal[3]);
    gr.addColorStop(0.52, gnd[0]);
    gr.addColorStop(0.72, gnd[1]);
    gr.addColorStop(1.0, gnd[2]);
    c.fillStyle = gr; c.fillRect(0, 0, W, H);
    const hz = c.createLinearGradient(0, H * 0.42, 0, H * 0.56);
    const hzCol = kind === 2 ? 'rgba(120,150,220,' : (kind === 1 ? 'rgba(255,200,150,' : 'rgba(255,255,255,');
    hz.addColorStop(0, hzCol + '0)'); hz.addColorStop(0.5, hzCol + (kind === 2 ? '0.18)' : '0.4)')); hz.addColorStop(1, hzCol + '0)');
    c.fillStyle = hz; c.fillRect(0, H * 0.42, W, H * 0.14);
    const r = rng(7700 + zone * 37);
    for (let i = 0; i < 30; i++) {
      const x = r() * W, y = H * (0.24 + r() * 0.22), rx = W * (0.035 + r() * 0.075), ry = H * (0.012 + r() * 0.026);
      const cg = c.createRadialGradient(x, y, 0, x, y, rx);
      const cc = kind === 2 ? '140,160,220,' : (kind === 1 ? '255,190,150,' : '255,255,255,');
      cg.addColorStop(0, 'rgba(' + cc + (kind === 2 ? 0.08 + r() * 0.08 : 0.12 + r() * 0.18).toFixed(2) + ')'); cg.addColorStop(1, 'rgba(' + cc + '0)');
      c.save(); c.translate(x, y); c.scale(1, ry / rx); c.translate(-x, -y); c.fillStyle = cg; c.beginPath(); c.arc(x, y, rx, 0, TAU); c.fill(); c.restore();
    }
    if (kind === 2) {
      // 야경: 별 + 달
      for (let i = 0; i < 220; i++) { const a = 0.25 + r() * 0.75; c.fillStyle = 'rgba(220,232,255,' + a.toFixed(2) + ')'; const sz = r() < 0.2 ? 1.8 : 1.1; c.fillRect(r() * W, r() * H * 0.46, sz, sz); }
      const mx = W * 0.34, my = H * 0.20, MR = W * 0.035;
      const mg = c.createRadialGradient(mx, my, 0, mx, my, MR * 3.2);
      mg.addColorStop(0, 'rgba(235,242,255,0.95)'); mg.addColorStop(0.3, 'rgba(200,220,255,0.35)'); mg.addColorStop(1, 'rgba(200,220,255,0)');
      c.fillStyle = mg; c.beginPath(); c.arc(mx, my, MR * 3.2, 0, TAU); c.fill();
      c.fillStyle = '#eef3ff'; c.beginPath(); c.arc(mx, my, MR, 0, TAU); c.fill();
    } else {
      const sx = kind === 1 ? W * 0.52 : W * 0.68, sy = kind === 1 ? H * 0.46 : H * 0.24, R = kind === 1 ? W * 0.22 : W * 0.15;
      const sg = c.createRadialGradient(sx, sy, 0, sx, sy, R);
      if (kind === 1) { sg.addColorStop(0, '#fff0c8'); sg.addColorStop(0.1, '#ffc070'); sg.addColorStop(0.4, 'rgba(255,150,90,0.5)'); sg.addColorStop(1, 'rgba(255,120,80,0)'); }
      else { sg.addColorStop(0, '#fff6dd'); sg.addColorStop(0.12, '#fff0c0'); sg.addColorStop(0.4, 'rgba(255,246,220,0.5)'); sg.addColorStop(1, 'rgba(255,255,255,0)'); }
      c.fillStyle = sg; c.beginPath(); c.arc(sx, sy, R, 0, TAU); c.fill();
      if (kind === 0 && z === 0) {
        for (let i = 0; i < 140; i++) { c.fillStyle = 'rgba(255,255,255,' + (0.3 + r() * 0.7).toFixed(2) + ')'; c.fillRect(r() * W, r() * H * 0.42, 1.2, 1.2); }
      }
    }
  });
}
export function getEnvTex(zone) {
  if (!S.envCache) S.envCache = {};
  if (S.envCache[zone]) return S.envCache[zone];
  try {
    const cv = makeEnvCanvas(zone);
    const eq = new THREE.CanvasTexture(cv);
    eq.mapping = THREE.EquirectangularReflectionMapping;
    eq.colorSpace = THREE.SRGBColorSpace;
    if (!S.pmrem) S.pmrem = new THREE.PMREMGenerator(RT.renderer);
    const rt = S.pmrem.fromEquirectangular(eq);
    eq.dispose();
    S.envCache[zone] = rt.texture;
    return rt.texture;
  } catch (e) { console.warn('[sky] env', e && e.message); return null; }
}
export function setEnvZone(zone) {
  const scene = RT.scene;
  if (S.envZone === zone && scene.environment) return;
  const t = getEnvTex(zone);
  if (t) { scene.environment = t; S.envZone = zone; }
}

// ------------------------------------------------------------------ 랜드마크 빌더 (v2.2 상세 유지)
export function own(geo) { geo.userData._own = true; return geo; }
export function clearGroup(g) {
  for (let i = g.children.length - 1; i >= 0; i--) {
    const c = g.children[i];
    c.traverse(o => {
      if (o.geometry && o.geometry.userData && o.geometry.userData._own) { try { o.geometry.dispose(); } catch (e) {} }
      if (o.isSprite && o.material && o.material.userData && o.material.userData._own) { try { o.material.dispose(); } catch (e) {} }
    });
    g.remove(c);
  }
}
export function box(w, h, d, mat, x, y, z) {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (mat === S.mat.concrete || mat === S.mat.board) {
    const uv = geo.attributes.uv;
    const su = Math.max(1, Math.round(Math.max(w, d) / 1.6)), sv = Math.max(1, Math.round(Math.max(h, d) / 1.6));
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
  const m = new THREE.Mesh(own(geo), mat);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}
export function addAOBlob(parent, x, y, z, sx, sz, opacity) {
  const mat = new THREE.MeshBasicMaterial({ map: S.tex.shadowBlob, color: 0x02060f, transparent: true, opacity: opacity == null ? 0.5 : opacity, depthWrite: false });
  mat.userData._own = true;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  m.geometry.userData._own = true;
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z); m.scale.set(sx, sz, 1);
  m.renderOrder = 1;
  m.userData.isAO = true;
  parent.add(m);
  FX.ao.push(m);
  m.visible = !!GFX.on.ao;
  return m;
}
export function buildTopDeck(g, H) {
  const M = S.mat;
  g.add(box(4.5, 0.34, 4.0, M.concrete, -1.85, H - 0.17, 0));
  g.add(box(0.5, 0.34, 1.2, M.steel, 0.4, H - 0.24, 0));
  // v4.4: 스프링보드 끝이 휘었다 튕기도록 왼쪽 지지대(0.4)를 축으로 하는 피벗 그룹으로 감싼다 (월드 위치는 기존과 동일)
  const boardPivot = new THREE.Group();
  boardPivot.position.set(0.4, H, 0);
  const board = box(4.0, 0.11, 1.05, M.board, 1.8, -0.055, 0);
  boardPivot.add(board);
  g.add(boardPivot);
  S.boardPivot = boardPivot; S.boardH = H;
  const railMat = M.steel;
  for (const z of [-1.9, 1.9]) {
    for (const x of [-3.9, -2.6, -1.3]) g.add(box(0.06, 1.05, 0.06, railMat, x, H + 0.52, z));
    g.add(box(2.8, 0.06, 0.06, railMat, -2.6, H + 1.05, z));
    g.add(box(2.8, 0.04, 0.04, railMat, -2.6, H + 0.62, z));
  }
  for (const x of [-3.9]) {
    for (const z of [-0.7, 0.7]) g.add(box(0.06, 1.05, 0.06, railMat, x, H + 0.52, z));
    g.add(box(0.06, 0.06, 4.0, railMat, x, H + 1.05, 0));
    g.add(box(0.04, 0.04, 4.0, railMat, x, H + 0.62, 0));
  }
  addAOBlob(g, 3.25, H + 0.02, 0, 2.3, 2.3, 0.55);
  addAOBlob(g, -1.2, H + 0.02, 0, 2.6, 3.4, 0.32);
}
export function buildPlatformTower(g, H) {
  const M = S.mat;
  // v4.3 3단계: 기둥이 수면(y=0)에서 끝나 수면 위에 떠 보이던 문제 → 수영장 바닥(POOL.floorY=-13.45)까지 내린다.
  //   밑동은 풀바닥에 정확히 닿고(접지 오차 0), 수중 풋팅 패드가 기둥 4개를 받친다.
  const FLOOR = POOL.floorY;
  const legX = [-3.2, -0.8], legZ = [-1.3, 1.3];
  const legH = H - FLOOR, legCy = (H + FLOOR) / 2;
  for (const x of legX) for (const z of legZ) g.add(box(0.55, legH, 0.55, M.concrete, x, legCy, z));
  g.add(box(4.2, 0.4, 4.2, M.concrete, -2.0, FLOOR + 0.2, 0));
  for (const y of [H * 0.42, H * 0.8]) {
    for (const z of legZ) g.add(box(2.95, 0.3, 0.34, M.concrete, -2.0, y, z));
    for (const x of legX) g.add(box(0.34, 0.3, 2.9, M.concrete, x, y, 0));
  }
  for (const z of legZ) {
    const len = Math.hypot(2.4, H * 0.42);
    const brace = box(0.2, len, 0.2, M.steel, -2.0, H * 0.21, z);
    brace.rotation.z = Math.atan2(2.4, H * 0.42);
    g.add(brace);
  }
  if (H >= 10) {
    const y5 = Math.min(5, H * 0.5);
    g.add(box(2.0, 0.22, 2.6, M.concrete, -2.6, y5, 0));
    g.add(box(2.2, 0.09, 0.9, M.board, 0.0, y5 - 0.045, 0));
  }
  addAOBlob(g, -2.0, 0.36, 0, 7.5, 5.5, 0.5);
}

export function barBetween(parent, a, b, r1, r2, mat, radial) {
  const dir = new THREE.Vector3().subVectors(b, a); const len = dir.length();
  const geo = new THREE.CylinderGeometry(r2, r1, len, radial || 8);
  geo.translate(0, len / 2, 0);
  const m = new THREE.Mesh(own(geo), mat);
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  m.frustumCulled = false;
  parent.add(m);
  return m;
}
export function landmarkMesh(parent, geo, mat, x, y, z) {
  const m = new THREE.Mesh(own(geo), mat);
  m.position.set(x || 0, y || 0, z || 0); m.frustumCulled = false;
  parent.add(m);
  return m;
}
export function compassBar(mesh, e, o) { return mesh; }

export function buildOlympicPlatform(g, it) {
  const M = S.mat, G = new THREE.Group();
  G.position.set(it.x, 0.3, it.z); G.rotation.y = it.yaw; g.add(G);
  // 본체 블록: 로컬 y 0..10 = 월드 0.3..10.3 → 수영장 데크 면(y=0.3)에 정확히 접지(부유·관통 0)
  landmarkMesh(G, new THREE.BoxGeometry(7.0, 10, 5.0), M.lmConcrete, 0, 5, 0).name = 'platform_block';
  const decks = [[5, 1.0], [7.5, 1.0], [10, 1.5]];
  const railList = [];
  const addBar = (list, w, h, d, x, y, z) => { const b = new THREE.BoxGeometry(w, h, d); b.translate(x, y, z); list.push(b); };
  for (const [h, bw] of decks) {
    landmarkMesh(G, new THREE.BoxGeometry(8.2, 0.32, 6.0), M.lmConcrete, -0.6, h - 0.16, 0);
    landmarkMesh(G, new THREE.BoxGeometry(4.0, 0.12, bw), M.lmBoard, 4.0, h - 0.06, 0);
    // v4.3 3단계: 3면 안전 난간 — 스프링보드 정면 출구(+x)만 열어 두고 +z · -z · -x(뒤) 세 면을 상·중간 가로대 + 기둥으로 막는다
    const RH = 0.98, yTop = h + RH, yMid = h + 0.52, zS = 2.86, xB = -4.56;
    const runX = (z, x0, x1) => {
      const L = x1 - x0, c = (x0 + x1) / 2;
      addBar(railList, L, 0.065, 0.065, c, yTop, z);
      addBar(railList, L, 0.045, 0.045, c, yMid, z);
      const n = Math.max(1, Math.round(L / 1.9));
      for (let i = 0; i <= n; i++) addBar(railList, 0.07, RH, 0.07, x0 + L * i / n, h + RH / 2, z);
    };
    const runZ = (x, z0, z1) => {
      const L = z1 - z0, c = (z0 + z1) / 2;
      addBar(railList, 0.065, 0.065, L, x, yTop, c);
      addBar(railList, 0.045, 0.045, L, x, yMid, c);
      const n = Math.max(1, Math.round(L / 1.9));
      for (let i = 0; i <= n; i++) addBar(railList, 0.07, RH, 0.07, x, h + RH / 2, z0 + L * i / n);
    };
    runX(zS, xB, 3.42);        // +z 측면
    runX(-zS, xB, 3.42);       // -z 측면
    runZ(xB, -zS, 1.42);       // 뒤쪽(-x) 난간 — 사다리 개구부(z 1.42~2.38) 왼쪽
    runZ(xB, 2.38, zS);        // 사다리 개구부 오른쪽 짧은 난간
  }
  landmarkMesh(G, mergeGeos(railList), M.lmSteel).name = 'platform_rails';
  // v4.3 3단계: 뒤쪽 사다리 — 손잡이 2줄 + 발판(런그) 0.3m 간격. 밑동은 데크(y=0.3)에 정확히 접지, 상단 데크 위 0.95m 까지 손잡이 연장
  const lad = [], LZ = 1.9, LX = -4.78, ladTop = 10.95;
  for (const z of [LZ - 0.33, LZ + 0.33]) addBar(lad, 0.075, ladTop, 0.075, LX, ladTop / 2, z);
  for (let y = 0.3; y <= 9.91; y += 0.3) addBar(lad, 0.07, 0.05, 0.66, LX, y, LZ);
  addBar(lad, 0.075, 0.075, 0.74, LX, ladTop - 0.06, LZ);
  landmarkMesh(G, mergeGeos(lad), M.lmSteel).name = 'platform_ladder';
  landmarkMesh(G, new THREE.BoxGeometry(0.9, 10, 1.4), M.lmSteel, -3.6, 5, -2.6);
}

// ------------------------------------------------------------------ v4.3 1단계: 여신상 조형 헬퍼
// 로프트 표면 위의 점 — phi: 0 = 정면(+z), +phi → +x(여신의 왼쪽) 방향 아지무스
function loftSurfPoint(rows, e, y, phi, off) {
  let lo = 0, hi = rows.length - 1;
  if (y <= rows[0][0]) { lo = 0; hi = 1; y = rows[0][0]; }
  else if (y >= rows[hi][0]) { lo = hi - 1; hi = rows.length - 1; y = rows[hi][0]; }
  else { while (hi - lo > 1) { const m = (lo + hi) >> 1; if (rows[m][0] <= y) lo = m; else hi = m; } }
  const t = clamp((y - rows[lo][0]) / Math.max(1e-6, rows[hi][0] - rows[lo][0]), 0, 1);
  const rx = lerp(rows[lo][1], rows[hi][1], t) + off, rz = lerp(rows[lo][2], rows[hi][2], t) + off;
  const ox = lerp(rows[lo][3] || 0, rows[hi][3] || 0, t), oz = lerp(rows[lo][4] || 0, rows[hi][4] || 0, t);
  const sn = Math.sin(phi), cs = Math.cos(phi);
  return new THREE.Vector3(
    ox + rx * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / e),
    y,
    oz + rz * Math.sign(cs) * Math.pow(Math.abs(cs), 2 / e)
  );
}

// 원통 이음매 없는 테이퍼 튜브(팔·주름·토가 띠·손가락) — CatmullRom 경로 + 프레넬 프레임 + 양 끝 캡
function taperTube(parent, pts, rads, radial, mat) {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
  const M2 = Math.max(10, pts.length * 6), N = radial || 10;
  const fr = curve.computeFrenetFrames(M2, false);
  const pos = [], uv = [], idx = [];
  const rAt = (t) => {
    const u = t * (rads.length - 1), i = Math.min(rads.length - 2, Math.floor(u)), f = u - i;
    return lerp(rads[i], rads[i + 1], f);
  };
  for (let i = 0; i <= M2; i++) {
    const t = i / M2, p = curve.getPointAt(t), rr = Math.max(0.02, rAt(t));
    const n = fr.normals[i], b = fr.binormals[i];
    for (let j = 0; j < N; j++) {
      const a = j / N * TAU, ca = Math.cos(a) * rr, sa = Math.sin(a) * rr;
      pos.push(p.x + n.x * ca + b.x * sa, p.y + n.y * ca + b.y * sa, p.z + n.z * ca + b.z * sa);
      uv.push((j / N) * 4, t * 6);
    }
  }
  for (let i = 0; i < M2; i++) for (let j = 0; j < N; j++) {
    const a = i * N + j, b = i * N + (j + 1) % N, c = (i + 1) * N + j, d = (i + 1) * N + (j + 1) % N;
    idx.push(a, c, b, b, c, d);
  }
  const capAt = (i, end) => {
    const ci = pos.length / 3, p = curve.getPointAt(i / M2);
    pos.push(p.x, p.y, p.z); uv.push(0.5, 0.5);
    for (let j = 0; j < N; j++) { const a = i * N + j, b = i * N + (j + 1) % N; if (end) idx.push(ci, b, a); else idx.push(ci, a, b); }
  };
  capAt(0, false); capAt(M2, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(own(g), mat); m.frustumCulled = false;
  parent.add(m);
  return m;
}

// 지오메트리 UV 타일 배율(노멀맵 늘어짐·가로줄 무늬 방지)
function uvScale(geo, su, sv) {
  const uv = geo.attributes.uv;
  if (uv) for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return geo;
}

function ellipsoid(parent, mat, x, y, z, sx, sy, sz, seg) {
  const s = seg || 14;
  const m = landmarkMesh(parent, new THREE.SphereGeometry(1, s, Math.max(8, s - 2)), mat, x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
}

export function buildStatue(g, it) {
  const M = S.mat, G = new THREE.Group();
  G.position.set(it.x, 0.3, it.z); G.rotation.y = it.yaw; g.add(G);
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

  // ── ① 별 요새 기단 — 11각, 골짜기 내접 반지름 20m (받침대 collar 18.45m 가 안쪽에서 매끈히 접합)
  const star = new THREE.Shape(); const NST = 11;
  for (let i = 0; i < NST * 2; i++) {
    const a = i / (NST * 2) * TAU, r = (i % 2 === 0) ? 34 : 20;
    const px = Math.cos(a) * r, pz = Math.sin(a) * r;
    if (i === 0) star.moveTo(px, pz); else star.lineTo(px, pz);
  }
  star.closePath();
  const fortGeo = new THREE.ExtrudeGeometry(star, { depth: 7, bevelEnabled: false });
  fortGeo.rotateX(-Math.PI / 2);
  landmarkMesh(G, fortGeo, M.stone);

  // ── ② 받침대 — 하나의 매끄러운 로프트(기단 몰딩 · 몸통 · 상단 코니스) + collar(반지름 18.45m ≤ 18.5m)
  const ped = [
    [7.0, 17.8, 17.8, 0, 0], [8.6, 17.8, 17.8, 0, 0], [9.6, 17.5, 17.5, 0, 0],
    [13.5, 16.85, 16.85, 0, 0], [18.0, 16.2, 16.2, 0, 0], [24.0, 15.6, 15.6, 0, 0], [30.0, 15.2, 15.2, 0, 0],
    [35.5, 14.9, 14.9, 0, 0], [37.2, 15.3, 15.3, 0, 0], [38.3, 15.9, 15.9, 0, 0], [39.4, 15.9, 15.9, 0, 0], [40.2, 15.0, 15.0, 0, 0]
  ];
  landmarkMesh(G, loftGeo(ped, 28, 24, { e: 2.0, uvU: 8, uvV: 2.6 }), M.stone).name = 'statue_ped';
  landmarkMesh(G, new THREE.CylinderGeometry(18.45, 18.45, 1.7, 30), M.stone, 0, 7.85, 0).name = 'statue_collar';   // collar — 별 요새 골짜기(20m) 안쪽 · 별 요새 상면(y7)에 턱 없이 접합
  landmarkMesh(G, new THREE.CylinderGeometry(15.95, 15.95, 0.9, 30), M.stone, 0, 39.45, 0);   // 상단 코니스 띠

  // ── ③ 로브 — 14키 매끄러운 드레이프(수평 이음 홈 제거) · 횃불 쪽 어깨가 높고 기울어진 비대칭
  const RE = 2.05;
  const robe = [
    [40.2, 11.3, 9.4, 0, 0], [42.6, 11.65, 9.65, 0, 0], [46.0, 10.8, 8.9, 0.1, 0], [50.0, 9.8, 8.1, 0.2, 0],
    [54.5, 8.6, 7.2, 0.3, 0], [58.5, 7.6, 6.4, 0.3, 0], [62.5, 6.9, 5.9, 0.3, 0.05], [66.0, 6.8, 5.8, 0.2, 0.05],
    [69.2, 7.3, 6.0, 0.0, 0], [72.2, 7.4, 5.9, -0.25, 0], [74.6, 6.1, 5.0, -0.4, 0], [76.0, 4.0, 3.6, -0.2, 0.05],
    [76.9, 2.9, 2.9, 0, 0.12], [77.5, 2.45, 2.45, 0, 0.15]
  ];
  const RR = loftSample(robe, 180);
  landmarkMesh(G, loftGeo(robe, 36, 28, { e: RE, uvU: 6, uvV: 2.2 }), M.patina).name = 'statue_robe';

  //   앞면 그리스 드레이프 리브(주름) — 로브 표면에 반쯤 박힌 세로 골 7줄
  const ribSpec = [[-0.98, 41.2, 62.5, 0.92], [-0.66, 41.0, 67.0, 0.8], [-0.35, 41.0, 69.5, 0.72], [-0.04, 41.0, 63.0, 0.62],
                   [0.27, 41.0, 68.2, 0.74], [0.58, 41.0, 64.5, 0.8], [0.9, 41.2, 61.0, 0.9]];
  for (const rb of ribSpec) {
    const pts = [], rads = [];
    const n = 8;
    for (let i = 0; i <= n; i++) {
      const t = i / n, y = lerp(rb[1], rb[2], t);
      pts.push(loftSurfPoint(RR, RE, y, rb[0], 0.04));
      rads.push(0.14 + rb[3] * Math.sin(Math.PI * Math.pow(t, 0.8)));
    }
    taperTube(G, pts, rads, 8, M.patina);
  }
  //   대각선 스톨라(토가) 띠 — 오른 어깨(횃불 쪽) → 왼쪽 허리로 흐르는 사선 주름
  {
    const path = [[71.6, -0.95], [68.6, -0.58], [65.2, -0.2], [61.6, 0.2], [57.6, 0.58], [53.8, 0.9], [50.2, 1.18]];
    const pts = path.map(p => loftSurfPoint(RR, RE, p[0], p[1], 0.02));
    taperTube(G, pts, [0.55, 1.0, 1.12, 1.15, 1.1, 0.95, 0.55], 10, M.patina);
  }
  //   뒷면: 망토 매듭선(가로) · 중앙 세로 주름 · 허리 매듭 · 양옆 클로크 주름
  {
    const line = [[70.6, 2.12], [69.2, 2.5], [67.6, 2.86], [66.8, Math.PI], [67.6, 3.43], [69.2, 3.78], [70.6, 4.16]];
    const pts = line.map(p => loftSurfPoint(RR, RE, p[0], p[1], 0.02));
    taperTube(G, pts, [0.5, 0.85, 0.92, 0.95, 0.92, 0.85, 0.5], 9, M.patina);
  }
  {
    const pts = [], rads = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8, y = lerp(42.0, 74.0, t); pts.push(loftSurfPoint(RR, RE, y, Math.PI, 0.05)); rads.push(0.2 + 0.55 * Math.sin(Math.PI * Math.pow(t, 0.7))); }
    taperTube(G, pts, rads, 8, M.patina);
  }
  for (const ph of [Math.PI - 0.5, Math.PI + 0.5]) {
    const pts = [], rads = [];
    for (let i = 0; i <= 7; i++) { const t = i / 7, y = lerp(44.0, 69.0, t); pts.push(loftSurfPoint(RR, RE, y, ph, 0.04)); rads.push(0.15 + 0.5 * Math.sin(Math.PI * Math.pow(t, 0.8))); }
    taperTube(G, pts, rads, 8, M.patina);
  }
  //   v4.3 2단계: 뒷허리 타원 매듭(동그란 덩어리) 제거 → 자연스러운 세로 망토 주름 2줄 + 대각선 드레이프 2줄
  for (const ph of [Math.PI - 0.24, Math.PI + 0.24]) {
    const pts = [], rads = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8, y = lerp(43.0, 71.0, t); pts.push(loftSurfPoint(RR, RE, y, ph, 0.05)); rads.push(0.16 + 0.46 * Math.sin(Math.PI * Math.pow(t, 0.72))); }
    taperTube(G, pts, rads, 8, M.patina);
  }
  {
    // 같은 방향으로 흐르는 나란한 대각선 드레이프 2줄(어깨→반대쪽 허리) — 표면을 따라 촘촘히 재샘플(22점)해 곡면에 밀착
    const drSample = (path, n) => {
      const out = [];
      for (let i = 0; i <= n; i++) {
        const u = i / n * (path.length - 1), k = Math.min(path.length - 2, Math.floor(u)), t = u - k;
        out.push([lerp(path[k][0], path[k + 1][0], t), lerp(path[k][1], path[k + 1][1], t)]);
      }
      return out;
    };
    const drape = (path, rMax, nm) => {
      const sp = drSample(path, 26);
      const pts = sp.map(p => loftSurfPoint(RR, RE, p[0], p[1], 0.06));
      const rads = sp.map((p, i) => 0.22 + rMax * Math.sin(Math.PI * Math.pow(i / (sp.length - 1), 0.9)));
      taperTube(G, pts, rads, 10, M.patina).name = nm;
    };
    drape([[71.8, Math.PI - 0.9], [68.6, Math.PI - 0.66], [64.0, Math.PI - 0.38], [59.0, Math.PI - 0.1], [54.2, Math.PI + 0.16], [50.2, Math.PI + 0.38]], 0.42, 'statue_drapeA');
    drape([[70.8, Math.PI - 0.56], [67.4, Math.PI - 0.34], [62.8, Math.PI - 0.08], [57.8, Math.PI + 0.2], [53.2, Math.PI + 0.44], [49.6, Math.PI + 0.6]], 0.36, 'statue_drapeB');
  }
  //   어깨 비대칭 — 오른 어깨(횃불 쪽)가 더 높고 크게 솟음
  ellipsoid(G, M.patina, -4.9, 73.5, 0.05, 2.7, 2.25, 3.05, 16);

  // ── ④ 목 · 얼굴 · 머리카락 — v4.3 2단계: 그리스 조각상 비례(긴 타원형 얼굴 · 콧대 · 눈두덩 음영 · 입술 · 턱선)·입체적으로 재조형
  landmarkMesh(G, loftGeo([[77.2, 2.4, 2.4, 0, 0.16], [78.1, 1.82, 1.98, 0, 0.32], [78.95, 1.55, 1.8, 0, 0.46]], 8, 16, { e: 2.0, uvU: 2, uvV: 1.2 }), M.patina).name = 'statue_neck';
  //   v4.3 2단계: 조각상 얼굴 — 별도 구·타원을 붙이던 방식(만화식 점눈·소시지 입술)을 버리고
  //   머리 로프트 꼭짓점을 직접 변위(displacement)해 콧대·눈썹 융기·눈두덩·눈알·입술·턱을 하나의 매끈한 대리석 면으로 조각한다
  const HE = 1.86;
  const headKeys = [
    [78.95, 0.85, 1.5, 0, 0.55], [79.45, 1.22, 2.28, 0, 0.62], [80.2, 1.58, 2.82, 0, 0.6], [80.62, 1.7, 3.02, 0, 0.55],
    [81.0, 1.78, 3.18, 0, 0.5], [81.8, 1.84, 3.36, 0, 0.36], [82.6, 1.86, 3.36, 0, 0.22], [83.4, 1.78, 3.08, 0, 0.1],
    [84.05, 1.55, 2.5, 0, 0.0], [84.5, 0.85, 1.3, 0, -0.05]
  ];
  const HR = loftSample(headKeys, 140);
  const faceDisp = (s, y) => {
    const B = (a, w) => Math.exp(-(a * a) / (w * w));
    const Gp = (a, w, p) => Math.exp(-Math.pow(Math.abs(a) / w, p || 2.4));
    let d = 0;
    // 코 — 그리스 직선 콧대(이마→코끝으로 곧게 뻗음): 높이 프로파일 + 좁은 폭, 코끝·콧방울·콧구멍 밑 그늘
    if (y > 80.9 && y < 82.9) {
      const nh = [[80.95, 0.0], [81.18, 0.14], [81.34, 0.4], [81.58, 0.56], [81.84, 0.5], [82.1, 0.4], [82.45, 0.27], [82.72, 0.13], [82.88, 0.0]];
      let h = 0;
      for (let i = 0; i < nh.length - 1; i++) if (y >= nh[i][0] && y <= nh[i + 1][0]) { const t = (y - nh[i][0]) / (nh[i + 1][0] - nh[i][0]); h = lerp(nh[i][1], nh[i + 1][1], t * t * (3 - 2 * t)); }
      const wN = lerp(0.3, 0.2, clamp((y - 81.45) / 1.25, 0, 1));
      d += h * Gp(s, wN, 2.4);
      d += 0.2 * B(Math.abs(s) - 0.37, 0.14) * B(y - 81.26, 0.12);          // 콧방울
      d -= 0.08 * B(s, 0.42) * B(y - 81.08, 0.05);                           // 콧구멍 밑 그늘
    }
    // 눈썹 융기 — 콧대 위쪽과 이어져 관자놀이까지 흐르는 아치(얕게 박혀 그 아래 눈두덩이 그늘로 들어감)
    d += 0.2 * B(y - (82.45 + 0.05 * Math.min(1, Math.abs(s) / 1.2)), 0.17) * Math.exp(-Math.pow(Math.abs(s) / 1.25, 4));
    // 눈두덩(움푹한 그늘) + 눈알 + 윗·아래 눈꺼풀 테두리
    const sE = Math.abs(s) - 0.84;
    d -= 0.26 * Gp(sE, 0.46, 2.2) * B(y - 81.84, 0.25);
    d += 0.25 * Gp(sE, 0.32, 2.2) * B(y - 81.84, 0.145);
    d += 0.08 * Gp(sE, 0.35, 2.2) * B(y - 82.02, 0.055);
    d += 0.035 * Gp(sE, 0.32, 2.2) * B(y - 81.68, 0.05);
    // 입 — 컵피드 보우 윗입술 · 도톰한 아랫입술 · 입술 사이 음각 · 인중 · 턱 밑 홈 · 턱
    d += 0.19 * Gp(s, 0.46, 2.2) * B(y - 80.74, 0.11) * (0.9 + 0.1 * Math.cos(s * 10.5));
    d += 0.17 * Gp(s, 0.42, 2.2) * B(y - 80.44, 0.12);
    d -= 0.1 * Gp(s, 0.48, 2.0) * B(y - 80.58, 0.04);
    d -= 0.04 * Gp(s, 0.12, 2.0) * B(y - 80.93, 0.12);
    d -= 0.05 * Gp(s, 0.42, 2.0) * B(y - 80.13, 0.06);
    d += 0.11 * Gp(s, 0.46, 2.0) * B(y - 79.78, 0.34);
    // 광대뼈 — 눈 아래로 잔잔히 도드라지는 면
    d += 0.05 * B(Math.abs(s) - 1.05, 0.38) * B(y - 81.3, 0.36);
    return d;
  };
  const headGeo = loftGeo(headKeys, 96, 84, { e: HE, uvU: 2, uvV: 1.5 });
  {
    const pos = headGeo.attributes.position, nrm = headGeo.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (y < 79.0 || y > 84.35) continue;
      const oz = (function () { let lo = 0, hi = headKeys.length - 1; if (y <= headKeys[0][0]) return headKeys[0][4]; for (let k = 0; k < headKeys.length - 1; k++) if (y <= headKeys[k + 1][0]) { const t = (y - headKeys[k][0]) / (headKeys[k + 1][0] - headKeys[k][0]); return lerp(headKeys[k][4], headKeys[k + 1][4], t); } return headKeys[hi][4]; })();
      const phi = Math.atan2(x, z - oz);                    // 0 = 정면(+z)
      const ap = Math.abs(phi);
      if (ap > 1.35) continue;                              // 얼굴 앞면만 조각
      const s = x;                                          // 얼굴 폭 방향 좌표(m) — 초타원 로프트라 정면에서 x 가 곧 좌우 거리
      const mask = 1 - smoothstep(0.95, 1.35, ap);
      const d = faceDisp(s, y) * mask;
      if (Math.abs(d) > 1e-4) {
        pos.setXYZ(i, x + nrm.getX(i) * d, y + nrm.getY(i) * d, z + nrm.getZ(i) * d);
      }
    }
    pos.needsUpdate = true; headGeo.computeVertexNormals();
  }
  landmarkMesh(G, headGeo, M.patina).name = 'statue_head';
  //   홍채 — 조각된 눈알 앞면에 얇게 박은 음각 점(입체 눈알은 변위로 이미 조각됨)
  {
    const pa = headGeo.attributes.position, na = headGeo.attributes.normal;
    for (const sx of [-1, 1]) {
      let best = -1, bd = 1e9;
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
        if (z < 2.0) continue;
        const dd = (x - sx * 0.84) * (x - sx * 0.84) + (y - 81.84) * (y - 81.84) * 1.6;
        if (dd < bd) { bd = dd; best = i; }
      }
      if (best >= 0) {
        ellipsoid(G, M.patinaDark, pa.getX(best) + na.getX(best) * 0.015, pa.getY(best) + na.getY(best) * 0.015, pa.getZ(best) + na.getZ(best) * 0.015, 0.15, 0.17, 0.045, 10);
      }
    }
  }
  //   입술 사이 음각선 — 변위 홈 위에 얇게 얹은 음각선(원거리에서도 입 모양이 읽히게)
  ellipsoid(G, M.patinaDark, 0, 80.58, 3.66, 0.4, 0.03, 0.06, 8);

  //   머리카락 — 양옆 머리결 · 뒤통수 머리 뭉치 · 번(bun) · 이마 경계선
  for (const sx of [-1, 1]) {
    ellipsoid(G, M.patina, sx * 1.74, 81.9, -1.0, 0.52, 1.6, 1.55, 12);
    taperTube(G, [V3(sx * 2.2, 83.0, 0.35), V3(sx * 2.34, 81.95, -0.55), V3(sx * 2.12, 80.95, -1.6)], [0.16, 0.26, 0.14], 6, M.patina);
    taperTube(G, [V3(sx * 2.1, 82.5, 0.8), V3(sx * 2.28, 81.55, -0.15), V3(sx * 2.04, 80.55, -1.35)], [0.14, 0.24, 0.12], 6, M.patina);
  }
  ellipsoid(G, M.patina, 0, 81.5, -2.45, 1.86, 2.45, 1.55, 14);
  ellipsoid(G, M.patina, 0, 80.05, -3.05, 1.25, 1.25, 1.0, 12);
  {
    const pts = [];
    for (let i = 0; i <= 6; i++) { const ph = lerp(-1.15, 1.15, i / 6); pts.push(loftSurfPoint(HR, HE, 84.0, ph, 0.12)); }
    taperTube(G, pts, [0.16, 0.28, 0.32, 0.32, 0.32, 0.28, 0.16], 6, M.patina);
  }

  // ── ⑤ 왕관 — v4.3 2단계: 얼굴이 길어진 비례에 맞춰 관 밴드를 머리 위로 올림(관 밴드 상면 y=84.35)
  const BAND_TOP = 84.35;
  landmarkMesh(G, uvScale(new THREE.CylinderGeometry(2.72, 2.56, 1.0, 28), 4, 1), M.patina, 0, BAND_TOP - 0.5, 0.05).name = 'statue_crownBand';
  const bandRim = landmarkMesh(G, uvScale(new THREE.TorusGeometry(2.62, 0.24, 6, 28), 6, 1), M.patina, 0, 83.44, 0.05); bandRim.rotation.x = Math.PI / 2; bandRim.name = 'statue_crownRim';
  const raySpec = [[-1.118, 3.5], [-0.746, 3.9], [-0.373, 4.25], [0, 4.55], [0.373, 4.25], [0.746, 3.9], [1.118, 3.5]];
  for (let ri = 0; ri < raySpec.length; ri++) {
    const phi = raySpec[ri][0], hgt = raySpec[ri][1];
    const out = V3(Math.sin(phi), 0, Math.cos(phi));
    const rB = 2.44;
    const coneGeo = uvScale(new THREE.ConeGeometry(0.62, hgt, 8), 2, Math.max(1.5, hgt / 1.6)); coneGeo.translate(0, hgt / 2, 0);
    const dir = V3(out.x * Math.sin(0.42), Math.cos(0.42), out.z * Math.sin(0.42)).normalize();
    const ray = landmarkMesh(G, coneGeo, M.patina, out.x * rB, BAND_TOP - 0.03, 0.05 + out.z * rB);
    ray.quaternion.setFromUnitVectors(V3(0, 1, 0), dir);
    ray.name = 'statue_ray_' + ri;
  }

  // ── ⑥ 오른팔(횃불) — 이음매 없는 타퍼 튜브(어깨망토 속에서 시작) · 고리 소매 · 손가락 · 3단 불꽃
  {
    const pts = [V3(-4.5, 71.3, 0.08), V3(-5.6, 73.3, 0.3), V3(-6.6, 75.8, 0.62), V3(-8.0, 79.8, 1.0), V3(-8.62, 83.6, 1.2), V3(-8.85, 86.3, 1.32)];
    taperTube(G, pts, [2.65, 2.2, 1.95, 1.62, 1.42, 1.15], 12, M.patina).name = 'statue_armR';
    const cd = V3(6.5 - 5.2, 75.6 - 72.4, 0.6 - 0.15).normalize();
    const cr = landmarkMesh(G, uvScale(new THREE.TorusGeometry(2.08, 0.3, 8, 22), 6, 1), M.patina, -5.35 + cd.x * 1.9, 72.75 + cd.y * 1.9, 0.22 + cd.z * 1.9);
    cr.quaternion.setFromUnitVectors(V3(0, 0, 1), cd); cr.name = 'statue_armRCuff';
    // 손: 손바닥(팔 바깥쪽) + 손가락 4개가 자루를 감쌈 + 엄지
    ellipsoid(G, M.patina, -9.62, 86.82, 1.32, 0.82, 1.1, 1.18, 12);
    for (let k = 0; k < 4; k++) {
      const fg = uvScale(new THREE.TorusGeometry(0.95, 0.3, 6, 12, Math.PI + 0.22), 2, 1);
      fg.rotateX(Math.PI / 2);
      landmarkMesh(G, fg, M.patina, -8.85, 87.55 - k * 0.42, 1.32);
    }
    const thg = uvScale(new THREE.TorusGeometry(0.98, 0.32, 6, 10, 0.95), 2, 1);
    thg.rotateX(Math.PI / 2); thg.rotateY(2.3);
    landmarkMesh(G, thg, M.patina, -8.85, 87.95, 1.32);
    // 자루 · 금장 링 · 횃불 컵(발코니)
    taperTube(G, [V3(-8.85, 85.5, 1.32), V3(-8.85, 87.4, 1.32), V3(-8.85, 88.55, 1.32)], [0.62, 0.66, 0.78], 10, M.patina);
    ellipsoid(G, M.patina, -8.85, 85.45, 1.32, 0.72, 0.32, 0.72, 10);
    const ringB = landmarkMesh(G, new THREE.TorusGeometry(0.74, 0.1, 6, 18), M.gold, -8.85, 85.7, 1.32); ringB.rotation.x = Math.PI / 2;
    const cup = [[88.45, 0.74, 0.74, 0, 0], [88.8, 0.95, 0.95, 0, 0], [89.12, 1.35, 1.35, 0, 0], [89.42, 1.68, 1.68, 0, 0], [89.62, 1.86, 1.86, 0, 0]];
    landmarkMesh(G, loftGeo(cup, 12, 18, { e: 2.0, uvU: 3, uvV: 0.8 }), M.patina, -8.85, 0, 1.32);
    const rimT = landmarkMesh(G, new THREE.TorusGeometry(1.86, 0.15, 6, 22), M.gold, -8.85, 89.64, 1.32); rimT.rotation.x = Math.PI / 2;
    const ringG = landmarkMesh(G, new THREE.TorusGeometry(0.86, 0.13, 6, 18), M.gold, -8.85, 88.32, 1.32); ringG.rotation.x = Math.PI / 2;
    // 3단 불꽃 콘(금속/유리 emissive) — 밝은 크림 전구(M.lamp) 제거
    landmarkMesh(G, new THREE.ConeGeometry(1.78, 3.4, 12), M.flame, -8.85, 91.3, 1.32).name = 'statue_flameOuter';       // 외피(반투명 주황) 89.6→93.0
    landmarkMesh(G, new THREE.ConeGeometry(1.14, 2.85, 10), M.flameMid, -8.85, 91.425, 1.32).name = 'statue_flameMid'; // 중간(노랑) 90.0→92.85
    landmarkMesh(G, new THREE.ConeGeometry(0.58, 2.0, 8), M.flameCore, -8.85, 91.85, 1.32).name = 'statue_flameCore';   // 심지(백열) 90.85→92.85
  }

  // ── ⑦ 왼팔 · 정판(책) — v4.3 2단계: 어깨 커프스 틈(삼각 구멍) 제거 → 로브 속에서 넓게 시작해 소매처럼 흘러내리는 연속 튜브 + 롤 소매 고리
  {
    // 로브·어깨 안쪽에서 시작하는 단일 연속 튜브: 소매 넓이가 로브 표면을 아주 비스듬히 뚫고 나온 뒤, 소매 끝에서 부드럽게 졸아들어 팔로 이어진다
    //   (별도 커프스 원통·고리 없음 → 소매와 팔 사이 틈·그늘 구멍 0)
    const pts = [V3(3.4, 72.0, 0.2), V3(6.2, 71.85, 0.36), V3(7.55, 70.75, 0.56), V3(8.15, 70.0, 0.68), V3(8.7, 69.15, 0.82), V3(10.15, 66.0, 1.15), V3(10.4, 64.0, 2.2), V3(9.95, 62.55, 3.45)];
    taperTube(G, pts, [3.45, 2.9, 2.38, 1.86, 1.72, 1.48, 1.3, 1.05], 18, M.patina).name = 'statue_armL';
    ellipsoid(G, M.patina, 9.9, 62.3, 3.7, 1.1, 1.05, 1.05, 12);
  }
  //   정판(책): 2.4 × 7.8 × 1.2 · 중심 (9.4, 59.6, 3.3) · 회전 배치 — 최근접 모서리까지 로브 표면 밖
  const TG = new THREE.Group();
  TG.position.set(9.4, 59.6, 3.3); TG.rotation.set(0, 0.42, 0.12);
  G.add(TG);
  landmarkMesh(TG, uvScale(new THREE.BoxGeometry(2.4, 7.8, 1.2), 1.5, 3), M.patina).name = 'statue_tablet';
  landmarkMesh(TG, new THREE.PlaneGeometry(2.16, 7.5), M.tabletFace, 0, 0, 0.605).name = 'statue_tabletFace';
  for (const yy of [-3.95, 3.95]) landmarkMesh(TG, new THREE.BoxGeometry(2.52, 0.16, 1.32), M.gold, 0, yy, 0);
  for (const xx of [-1.26, 1.26]) landmarkMesh(TG, new THREE.BoxGeometry(0.16, 7.94, 1.32), M.gold, xx, 0, 0);
  //   왼손 — 정판 앞면 윗부분을 짚는 손바닥 + 손가락 4개 + 엄지 (정판 그룹 로컬 좌표)
  ellipsoid(TG, M.patina, 0.05, 3.08, 1.08, 0.9, 1.0, 0.55, 12);
  for (let k = 0; k < 4; k++) {
    const fx = 0.54 - k * 0.36;
    taperTube(TG, [V3(fx, 2.95, 0.86), V3(fx - 0.05, 3.42, 0.78), V3(fx - 0.1, 3.84, 0.66)], [0.23, 0.29, 0.19], 6, M.patina);
  }
  taperTube(TG, [V3(0.76, 2.72, 0.92), V3(0.98, 3.12, 0.84), V3(0.98, 3.52, 0.7)], [0.25, 0.3, 0.19], 6, M.patina);
}

export function buildEiffel(g, it) {
  const M = S.mat, G = new THREE.Group();
  G.position.set(it.x, 0.3, it.z); G.rotation.y = it.yaw; g.add(G);
  const sAt = (y) => {
    if (y <= 57) return 27 + 35 * Math.pow(Math.max(0, 1 - y / 57), 2.3);
    if (y <= 115) return lerp(27, 13.5, (y - 57) / 58);
    if (y <= 196) return lerp(13.5, 6.2, (y - 115) / 81);
    if (y <= 276) return lerp(6.2, 2.0, (y - 196) / 80);
    return lerp(2.0, 0.6, (y - 276) / 24);
  };
  // v4.3 3단계: 다리 밑동이 지면 아래 3.3m 파묻히던 문제 수정
  //   ① 다리 관을 LEG_Y0 부터 시작하도록 올려 관 최하단이 지면 위(석조 교각 내부)에 머물게 하고
  //   ② 지면(y=0.2 → 로컬 -0.1)에 정확히 안착하는 석조 교각 받침대(밑판 + 몸통) 4개를 각 다리 밑에 둔다.
  const GROUND_LY = -0.1;   // 월드 지면 y=0.2 − 그룹 y 0.3
  const LEG_Y0 = 4.6, PED_TOP = 7.2;
  const pierBox = (w, h, d, mat, x, y, z) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv;
    const su = Math.max(1, Math.round(Math.max(w, d) / 1.6)), sv = Math.max(1, Math.round(Math.max(h, d) / 1.6));
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    return landmarkMesh(G, geo, mat, x, y, z);
  };
  let pierIdx = 0;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 12; i++) { const y = LEG_Y0 + (57 - LEG_Y0) * i / 12; const s = sAt(y); pts.push(new THREE.Vector3(sx * s, y, sz * s)); }
    const tg = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 4.2, 7, false);
    landmarkMesh(G, tg, M.eiffel);
    // 교각 받침대 크기: 관 꼭짓점 중 PED_TOP 이하 부분의 실제 외곽을 감싸도록 계산(관이 교각 상면을 뚫고 나온다)
    const pa = tg.attributes.position; let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
    for (let i = 0; i < pa.count; i++) { const vy = pa.getY(i); if (vy > PED_TOP) continue; const vx = pa.getX(i), vz = pa.getZ(i); if (vx < mnx) mnx = vx; if (vx > mxx) mxx = vx; if (vz < mnz) mnz = vz; if (vz > mxz) mxz = vz; }
    const mg = 1.0, pw = (mxx - mnx) + 2 * mg, pd = (mxz - mnz) + 2 * mg, pcx = (mnx + mxx) / 2, pcz = (mnz + mxz) / 2;
    const plinthH = 1.6, dieBot = GROUND_LY + plinthH - 0.05;
    pierBox(pw + 2.0, plinthH, pd + 2.0, M.eiffelStone, pcx, GROUND_LY + plinthH / 2, pcz).name = 'eiffel_pier_base_' + pierIdx;
    pierBox(pw, PED_TOP - dieBot, pd, M.eiffelStone, pcx, (PED_TOP + dieBot) / 2, pcz).name = 'eiffel_pier_' + pierIdx;
    pierIdx++;
  }
  const faces = [
    (x, y, s) => new THREE.Vector3(x, y, s), (x, y, s) => new THREE.Vector3(x, y, -s),
    (x, y, s) => new THREE.Vector3(s, y, x), (x, y, s) => new THREE.Vector3(-s, y, x)
  ];
  for (const f of faces) {
    const pts = [];
    for (let i = 0; i <= 10; i++) {
      const th = i / 10 * Math.PI, y = 9 + Math.sin(th) * 33, s = sAt(y) * 1.04;
      pts.push(f(Math.cos(th) * s, y, s));
    }
    landmarkMesh(G, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 2.3, 6, false), M.eiffel);
  }
  const bars = [];
  const yLevels = [57]; let yy = 57; const stepY = (276 - 57) / 22;
  while (yy < 276 - 0.01) { yy += stepY; yLevels.push(Math.min(276, yy)); }
  for (let l = 0; l < yLevels.length - 1; l++) {
    const y0 = yLevels[l], y1 = yLevels[l + 1], s0 = sAt(y0), s1 = sAt(y1), th = lerp(2.6, 0.7, l / (yLevels.length - 1));
    const C0 = [[s0, s0], [s0, -s0], [-s0, -s0], [-s0, s0]], C1 = [[s1, s1], [s1, -s1], [-s1, -s1], [-s1, s1]];
    for (let c = 0; c < 4; c++) {
      const a = C0[c], b = C0[(c + 1) % 4], a2 = C1[c], b2 = C1[(c + 1) % 4];
      bars.push([a[0], y0, a[1], a2[0], y1, a2[1], th * 1.15]);
      bars.push([a2[0], y1, a2[1], b2[0], y1, b2[1], th]);
      bars.push([a[0], y0, a[1], b2[0], y1, b2[1], th * 0.62]);
      bars.push([b[0], y0, b[1], a2[0], y1, a2[1], th * 0.62]);
    }
  }
  // v4.3 3단계: 57m 아래 하단 격자 — 기존 22구간 격자(57~276)와 같은 문법으로 4면 X자 철골 트러스를 10~57m 에도 채운다
  const lowLevels = [10, 18, 26, 34, 42, 50, 57];
  for (let l = 0; l < lowLevels.length - 1; l++) {
    const y0 = lowLevels[l], y1 = lowLevels[l + 1], s0 = sAt(y0), s1 = sAt(y1), th = lerp(2.5, 2.0, l / (lowLevels.length - 1));
    const C0 = [[s0, s0], [s0, -s0], [-s0, -s0], [-s0, s0]], C1 = [[s1, s1], [s1, -s1], [-s1, -s1], [-s1, s1]];
    for (let c = 0; c < 4; c++) {
      const a = C0[c], b = C0[(c + 1) % 4], a2 = C1[c], b2 = C1[(c + 1) % 4];
      bars.push([a[0], y0, a[1], a2[0], y1, a2[1], th * 1.18]);
      bars.push([a2[0], y1, a2[1], b2[0], y1, b2[1], th]);
      bars.push([a[0], y0, a[1], b2[0], y1, b2[1], th * 0.66]);
      bars.push([b[0], y0, b[1], a2[0], y1, a2[1], th * 0.66]);
    }
  }
  // v4.3 3단계: 다리 4개의 매끈한 관을 감싸는 사선 철골 케이지(모서리 4현 + 면별 X자 브레이싱) — 가까이서 봐도 철탑 다리로 읽힌다
  const CAGE_Y = [PED_TOP - 0.15, 13, 19.5, 26, 33.5, 41, 48.5, 57], CAGE_OFF = 4.55;
  for (const sx2 of [-1, 1]) for (const sz2 of [-1, 1]) {
    const ring = (y) => { const s = sAt(y), cx = sx2 * s, cz = sz2 * s; return [[cx - CAGE_OFF, y, cz - CAGE_OFF], [cx + CAGE_OFF, y, cz - CAGE_OFF], [cx + CAGE_OFF, y, cz + CAGE_OFF], [cx - CAGE_OFF, y, cz + CAGE_OFF]]; };
    for (let l = 0; l < CAGE_Y.length - 1; l++) {
      const A = ring(CAGE_Y[l]), B = ring(CAGE_Y[l + 1]);
      const thC = lerp(1.5, 1.0, l / (CAGE_Y.length - 1)), thX = thC * 0.6;
      for (let c = 0; c < 4; c++) {
        const a = A[c], b = A[(c + 1) % 4], a2 = B[c], b2 = B[(c + 1) % 4];
        bars.push([a[0], a[1], a[2], a2[0], a2[1], a2[2], thC]);          // 모서리 현
        bars.push([a2[0], a2[1], a2[2], b2[0], b2[1], b2[2], thC * 0.8]); // 상단 링
        bars.push([a[0], a[1], a[2], b2[0], b2[1], b2[2], thX]);          // X 사선
        bars.push([b[0], b[1], b[2], a2[0], a2[1], a2[2], thX]);
      }
    }
  }
  const mesh = new THREE.InstancedMesh(own(new THREE.BoxGeometry(1, 1, 1)), M.eiffel, bars.length);
  const m4 = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), dir = new THREE.Vector3(), mid = new THREE.Vector3(), sc = new THREE.Vector3();
  const A = new THREE.Vector3(), B = new THREE.Vector3();
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    A.set(b[0], b[1], b[2]); B.set(b[3], b[4], b[5]);
    dir.subVectors(B, A); const len = dir.length(); dir.divideScalar(len || 1);
    mid.addVectors(A, B).multiplyScalar(0.5); q.setFromUnitVectors(up, dir); sc.set(b[6], len, b[6]);
    m4.compose(mid, q, sc); mesh.setMatrixAt(i, m4);
  }
  mesh.instanceMatrix.needsUpdate = true; mesh.frustumCulled = false; G.add(mesh);
  landmarkMesh(G, new THREE.BoxGeometry(2 * sAt(57) + 4, 2.4, 2 * sAt(57) + 4), M.eiffel, 0, 57, 0);
  landmarkMesh(G, new THREE.BoxGeometry(2 * sAt(115) + 3, 2.0, 2 * sAt(115) + 3), M.eiffel, 0, 115, 0);
  landmarkMesh(G, new THREE.BoxGeometry(2 * sAt(276) + 3, 2.4, 2 * sAt(276) + 3), M.eiffel, 0, 276, 0);
  landmarkMesh(G, new THREE.CylinderGeometry(0.25, 1.5, 16, 8), M.lmSteel, 0, 284, 0);
  landmarkMesh(G, new THREE.CylinderGeometry(0.05, 0.25, 8, 6), M.lmSteel, 0, 296, 0);
  for (const yyy of [57, 115, 196]) {
    const sw = sAt(yyy);
    landmarkMesh(G, new THREE.BoxGeometry(2 * sw - 0.8, 1.9, 2 * sw - 0.8), M.lmGlassBand, 0, yyy + 2.1, 0);
    for (const s of [-1, 1]) {
      landmarkMesh(G, new THREE.BoxGeometry(2 * sw + 1.8, 0.18, 0.18), M.lmSteel, 0, yyy + 3.3, s * (sw + 0.7));
      landmarkMesh(G, new THREE.BoxGeometry(0.18, 0.18, 2 * sw + 1.8), M.lmSteel, s * (sw + 0.7), yyy + 3.3, 0);
    }
    for (let a = 0; a < 8; a++) {
      const ang = a / 8 * TAU + Math.PI / 8, R = (sw + 0.6) * 1.32;
      landmarkMesh(G, new THREE.SphereGeometry(0.55, 6, 5), M.lamp, Math.cos(ang) * R, yyy + 3.5, Math.sin(ang) * R);
    }
  }
  landmarkMesh(G, new THREE.SphereGeometry(0.9, 8, 6), M.lamp, 0, 288.4, 0);
  landmarkMesh(G, new THREE.SphereGeometry(0.7, 8, 6), M.beacon, 0, 296.6, 0);
}

// v4.3 2단계: 롯데월드타워 크라운 껍질 — 위로 벌어지는 V자 개구부(중심 아지무스 centerTh)를 남기고 감싸는 반투명 유리 로프트
function crownShellGeo(keys, e, seg, nRows, gapFn, centerTh, uvU, uvV) {
  const rows = loftSample(keys, nRows);
  const pos = [], uv = [], idx = [];
  const W = seg + 1;
  for (let r = 0; r < rows.length; r++) {
    const y = rows[r][0], rx = rows[r][1], rz = rows[r][2];
    const gap = gapFn(y);
    for (let i = 0; i <= seg; i++) {
      const th = centerTh + gap + (i / seg) * (TAU - 2 * gap);
      const cs = Math.cos(th), sn = Math.sin(th);
      pos.push(rx * Math.sign(cs) * Math.pow(Math.abs(cs), 2 / e), y, rz * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / e));
      uv.push((i / seg) * uvU, y / uvV);
    }
  }
  for (let r = 0; r < rows.length - 1; r++) for (let i = 0; i < seg; i++) {
    const a = r * W + i, b = a + 1, c = (r + 1) * W + i, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function buildLotte(g, it) {
  const M = S.mat, G = new THREE.Group();
  G.position.set(it.x, 0.3, it.z); G.rotation.y = it.yaw; G.name = 'lotte'; g.add(G);
  const rows = [
    [0, 43, 43, 0, 0], [12, 42, 42, 0, 0], [60, 40, 40, 0, 0], [150, 36.5, 36.5, 0, 0],
    [260, 32, 32, 0, 0], [360, 26.5, 26.5, 0, 0], [430, 21.5, 21.5, 0, 0], [480, 17, 17, 0, 0],
    [503, 14.6, 14.6, 0, 0], [512, 13.6, 13.6, 0, 0]
  ];
  const E_BODY = 3.1;
  // 조망 방향(수영장 쪽)을 향하는 로컬 아지무스 — V 슬릿·크라운 개구부가 정면에서 보이게
  const SLIT_TH = 2.50;
  landmarkMesh(G, loftGeo(rows, 30, 44, { e: E_BODY, uvU: 24, uvV: 20 }), M.lotteGlass);
  // ⓐ 사선 다이아그리드 오버레이 — 외피 +0.22m, 16m 정방 타일(uvU 12 · uvV 16)에 45° 사선 격자
  const rowsD = rows.map(r => [r[0], r[1] + 0.22, r[2] + 0.22, 0, 0]);
  const diag = landmarkMesh(G, loftGeo(rowsD, 30, 44, { e: E_BODY, uvU: 12, uvV: 16 }), M.lotteDiagrid);
  diag.name = 'lotte_diagrid'; diag.renderOrder = 2;
  // ⓑ 수직 핀 리브 16줄(외피 +0.35m)
  const NR = 16;
  const rowAt = (y) => {
    if (y <= rows[0][0]) return rows[0][1];
    for (let i = 0; i < rows.length - 1; i++) if (y <= rows[i + 1][0]) { const t = (y - rows[i][0]) / (rows[i + 1][0] - rows[i][0]); return lerp(rows[i][1], rows[i + 1][1], t); }
    return rows[rows.length - 1][1];
  };
  for (let k = 0; k < NR; k++) {
    const th = (k + 0.5) / NR * TAU, cs = Math.cos(th), sn = Math.sin(th);
    const csg = Math.sign(cs), sng = Math.sign(sn), acs = Math.pow(Math.abs(cs), 2 / E_BODY), asn = Math.pow(Math.abs(sn), 2 / E_BODY);
    let prev = null;
    for (const yyy of [13, 150, 300, 430, 507]) {
      const rq = rowAt(yyy) + 0.35;
      const pt = new THREE.Vector3(rq * csg * acs, yyy, rq * sng * asn);
      if (prev) barBetween(G, prev, pt, 0.36, 0.36, M.lotteSteel, 6);
      prev = pt;
    }
  }
  // ⓒ V자 슬릿 — 표면 밖으로 튀어나온 검은 판때기(0.9m 돌출 BoxGeometry) 제거 → 타워 곡면에 밀착한 음영 유리 띠 + 양옆 강철 프레임
  const slitStrip = landmarkMesh(G, patchGeo(rows, 430, 512, 0.05, 0.16, SLIT_TH, 22, 4, E_BODY), M.lotteSlit);
  slitStrip.name = 'lotte_slit'; slitStrip.renderOrder = 3;
  {
    const lpt = (y, th, off) => {
      const rr = rowAt(y) + (off || 0), c2 = Math.cos(th), s2 = Math.sin(th);
      return new THREE.Vector3(rr * Math.sign(c2) * Math.pow(Math.abs(c2), 2 / E_BODY), y, rr * Math.sign(s2) * Math.pow(Math.abs(s2), 2 / E_BODY));
    };
    for (const sgn of [-1, 1]) {
      const pts = []; for (let i = 0; i <= 8; i++) { const y = lerp(430, 512, i / 8); pts.push(lpt(y, SLIT_TH + sgn * 0.062, 0.2)); }
      taperTube(G, pts, [0.14, 0.2, 0.22, 0.22, 0.22, 0.22, 0.22, 0.2, 0.14], 6, M.lotteSteel).name = 'lotte_slitFrame_' + (sgn < 0 ? 'a' : 'b');
    }
  }
  // ── 크라운(512~555m): 은회색 금속 원뿔 제거 → 반투명 유리 커튼월 껍질 + 상부 V자 개구부 + 내부 프레임
  landmarkMesh(G, new THREE.CylinderGeometry(14.3, 14.5, 1.8, 28), M.lotteCrown, 0, 512.4, 0).name = 'lotte_crownBase';
  const crownRows = [
    [512, 13.3, 13.3, 0, 0], [520, 12.4, 12.4, 0, 0], [528, 10.5, 10.5, 0, 0], [536, 8.3, 8.3, 0, 0],
    [543, 5.7, 5.7, 0, 0], [549, 3.1, 3.1, 0, 0], [553, 1.3, 1.3, 0, 0]
  ];
  const E_CROWN = 2.6;
  const Y_GAP0 = 518, Y_GAPT = 553, GAP_MAX = 0.74;
  const crownGap = (y) => { const t = clamp((y - Y_GAP0) / (Y_GAPT - Y_GAP0), 0, 1); return 0.012 + GAP_MAX * Math.pow(t, 1.55); };
  const crownShell = landmarkMesh(G, crownShellGeo(crownRows, E_CROWN, 40, 24, crownGap, SLIT_TH, 10, 12), M.lotteCrownGlass);
  crownShell.name = 'lotte_crownShell'; crownShell.renderOrder = 5;
  const crownAt = (y) => {
    if (y <= crownRows[0][0]) return crownRows[0][1];
    for (let i = 0; i < crownRows.length - 1; i++) if (y <= crownRows[i + 1][0]) { const t = (y - crownRows[i][0]) / (crownRows[i + 1][0] - crownRows[i][0]); return lerp(crownRows[i][1], crownRows[i + 1][1], t); }
    return crownRows[crownRows.length - 1][1];
  };
  const cpt = (y, th, k) => {
    const rr = crownAt(y) * (k == null ? 1 : k), c2 = Math.cos(th), s2 = Math.sin(th);
    return new THREE.Vector3(rr * Math.sign(c2) * Math.pow(Math.abs(c2), 2 / E_CROWN), y, rr * Math.sign(s2) * Math.pow(Math.abs(s2), 2 / E_CROWN));
  };
  //   내부 프레임 — 중심 마스트(512→555.2) + 안쪽 세로 리브 6줄 + 수평 링 4겹 + V 개구부 가로 타이 3줄
  taperTube(G, [V3c(0, 512, 0), V3c(0, 528, 0), V3c(0, 546, 0), V3c(0, 555.2, 0)], [1.05, 0.72, 0.38, 0.1], 8, M.lotteSteel).name = 'lotte_mast';
  for (let k = 0; k < 6; k++) {
    const th = SLIT_TH + 0.9 + (k / 6) * (TAU - 1.8);
    let prev = null;
    for (const yy of [513, 524, 536, 546, 551]) {
      const pt = cpt(yy, th, 0.8);
      if (prev) barBetween(G, prev, pt, 0.3, 0.3, M.lotteSteel, 6);
      prev = pt;
    }
  }
  for (const yy of [518, 527, 536, 544]) {
    const ring = landmarkMesh(G, new THREE.TorusGeometry(crownAt(yy) * 0.82, 0.24, 6, 30), M.lotteSteel, 0, yy, 0);
    ring.rotation.x = Math.PI / 2; ring.name = 'lotte_crownRing_' + yy;
  }
  //   V 개구부 가장자리 프레임(양쪽) + 개구부를 가로지르는 타이 3줄 + V 바닥(522m) 아치
  for (const sgn of [-1, 1]) {
    const pts = []; const rads = [];
    for (let i = 0; i <= 10; i++) { const y = lerp(Y_GAP0, Y_GAPT - 0.5, i / 10); const th = SLIT_TH + sgn * (crownGap(y) + 0.012); pts.push(cpt(y, th, 1.012)); rads.push(0.3); }
    taperTube(G, pts, rads, 6, M.lotteSteel).name = 'lotte_vFrame_' + (sgn < 0 ? 'a' : 'b');
  }
  for (const yy of [532, 540, 547]) {
    const gp = crownGap(yy) + 0.012;
    barBetween(G, cpt(yy, SLIT_TH - gp, 0.94), cpt(yy, SLIT_TH + gp, 0.94), 0.2, 0.2, M.lotteSteel, 6).name = 'lotte_vTie_' + yy;
  }
  landmarkMesh(G, new THREE.SphereGeometry(0.85, 8, 6), M.lamp, 0, 513.6, 0);
  //   최상단 항공장애등 — 받침 캡 + 붉은 점멸등(1.6초 주기)
  landmarkMesh(G, new THREE.CylinderGeometry(0.36, 0.22, 0.9, 10), M.lotteSteel, 0, 554.8, 0);
  landmarkMesh(G, new THREE.SphereGeometry(0.82, 10, 8), M.lotteBeacon, 0, 555.5, 0).name = 'lotte_beacon';
}

function V3c(x, y, z) { return new THREE.Vector3(x, y, z); }

// 부르즈 할리파 Y자 평면 꼭짓점(3개 날개) — yShape 와 파라펫 링(구멍 포함)이 공유
export function yShapePts(L, w) {
  const rIn = w / Math.sin(Math.PI / 3);
  const pts = [];
  for (let k = 0; k < 3; k++) {
    const a = Math.PI / 2 + k * TAU / 3;
    const ix = Math.cos(a - Math.PI / 3) * rIn, iy = Math.sin(a - Math.PI / 3) * rIn;
    const dx = Math.cos(a), dy = Math.sin(a), px = -dy, py = dx;
    pts.push([ix, iy], [dx * L + px * w, dy * L + py * w], [dx * L - px * w, dy * L - py * w]);
  }
  return pts;
}
export function yShape(L, w) {
  const sh = new THREE.Shape();
  const pts = yShapePts(L, w);
  for (let i = 0; i < pts.length; i++) { if (i === 0) sh.moveTo(pts[i][0], pts[i][1]); else sh.lineTo(pts[i][0], pts[i][1]); }
  sh.closePath();
  return sh;
}
// v4.3 2단계: 매끈한 계단식 세트백 파라펫 림 — Y자 외곽을 따라 바깥으로 out 만큼만 두꺼운 얇은 링(지느러미 제거)
function burjRimShape(L, w, out) {
  const sh = yShape(L + out, w + out * 0.42);
  const inner = yShapePts(L + 0.06, w + 0.025);
  const hole = new THREE.Path();
  for (let i = 0; i < inner.length; i++) { if (i === 0) hole.moveTo(inner[i][0], inner[i][1]); else hole.lineTo(inner[i][0], inner[i][1]); }
  hole.closePath();
  sh.holes.push(hole);
  return sh;
}

export function buildBurj(g, it) {
  const M = S.mat, G = new THREE.Group();
  // v4.3 1단계: 부르즈 할리파는 도심 지면(원점거리 1,341m < 지면 반지름 1,800m) 위에 접지 — 발밑을 지면 높이(y=0.2)에 맞춰 틈 0
  G.position.set(it.x, 0.205, it.z); G.rotation.y = it.yaw; G.name = 'burj'; g.add(G);
  const tiers = [[170, 45, 13], [260, 39, 12], [345, 33, 11], [420, 27, 10], [480, 21, 9], [525, 15.5, 8], [560, 10.5, 7], [585, 6.2, 5.2]];
  let y0 = 0;
  for (const t of tiers) {
    const h = t[0] - y0;
    const geo = new THREE.ExtrudeGeometry(yShape(t[1], t[2]), { depth: h, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    // ExtrudeGeometry 그룹 0 = 위·아래 캡(세트백 데크) → M.burjDeck · 그룹 1 = 측면 → M.burjGlass(고해상도 커튼월)
    const tier = landmarkMesh(G, geo, [M.burjDeck, M.burjGlass], 0, y0, 0); tier.name = 'burj_tier_' + t[0];
    // 매끈한 세트백 파라펫 림 — 뾰족한 삼각 지느러미(1.3m 확장 슬래브) 제거, 외곽 0.5m·높이 2.0m 얇은 턱만
    const rg = new THREE.ExtrudeGeometry(burjRimShape(t[1], t[2], 0.5), { depth: 2.0, bevelEnabled: false });
    rg.rotateX(-Math.PI / 2);
    landmarkMesh(G, rg, M.burjTrim, 0, t[0] - 1.6, 0).name = 'burj_rim_' + t[0];
    y0 = t[0];
  }
  // 첨탑 — 다단 테이퍼(585→828m): 가늘어지는 비율을 자연스럽게, 5개 단에서 살짝 꺾이는 칼라 링으로 마감
  const spRows = [
    [585, 3.45, 3.45], [590, 3.0, 3.0], [596, 2.78, 2.78], [600, 2.42, 2.42], [606, 2.2, 2.2],
    [640, 1.9, 1.9], [644, 1.62, 1.62], [690, 1.42, 1.42], [694, 1.18, 1.18],
    [740, 0.98, 0.98], [744, 0.8, 0.8], [790, 0.54, 0.54], [794, 0.42, 0.42], [815, 0.26, 0.26], [828, 0.05, 0.05]
  ];
  const spire = landmarkMesh(G, loftGeo(spRows.map(k => [k[0], k[1], k[2], 0, 0]), 44, 12, { e: 2.0, uvU: 2, uvV: 16 }), M.burjSteel);
  spire.name = 'burj_spire';
  for (const c of [[600, 2.46], [644, 1.64], [694, 1.2], [744, 0.82], [794, 0.44]]) {
    landmarkMesh(G, new THREE.CylinderGeometry(c[1] + 0.16, c[1] + 0.16, 0.85, 12), M.burjTrim, 0, c[0], 0).name = 'burj_collar_' + c[0];
  }
  // 최상단 항공장애등 — 받침 캡 + 붉은 점멸등(1.6초 주기), 깔끔하게 정리
  landmarkMesh(G, new THREE.CylinderGeometry(0.34, 0.2, 0.8, 10), M.burjTrim, 0, 828.3, 0);
  landmarkMesh(G, new THREE.SphereGeometry(0.62, 10, 8), M.burjBeacon, 0, 829.05, 0).name = 'burj_beacon';
}

export function buildLandmarks() {
  const scene = RT.scene;
  const g = new THREE.Group(); scene.add(g);
  const ui = [];
  S.lmExtras = [];
  const M = S.mat;
  const matMap = {
    platform: [M.lmConcrete, M.lmBoard, M.lmSteel], statue: [M.stone, M.patina, M.patinaDark, M.gold, M.flame, M.flameMid, M.tabletFace],
    eiffel: [M.eiffel, M.eiffelStone, M.lmSteel], lotte: [M.lotteGlass, M.lotteCrown, M.lotteCrownGlass, M.lotteDiagrid, M.lotteSteel, M.lotteSlit], burj: [M.burjGlass, M.burjDeck, M.burjTrim, M.burjSteel]
  };
  const builders = { platform: buildOlympicPlatform, statue: buildStatue, eiffel: buildEiffel, lotte: buildLotte, burj: buildBurj };
  for (const it of LMS) {
    builders[it.key](g, it);
    const top = 0.3 + it.h;
    const lg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(it.x, top, it.z), new THREE.Vector3(it.x, top + it.tick, it.z)]);
    const lm = new THREE.LineDashedMaterial({ color: 0xe4f6ff, transparent: true, opacity: 0.55, dashSize: it.tick * 0.24, gapSize: it.tick * 0.16, depthWrite: false, fog: true });
    const line = new THREE.Line(lg, lm); line.computeLineDistances(); line.frustumCulled = false; line.renderOrder = 8;
    scene.add(line); S.lmExtras.push(line);
    const tex = labelTex(it.name + ' ' + it.h + 'm');
    const sm = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.95, depthWrite: false, depthTest: true, fog: true });
    const sp = new THREE.Sprite(sm); sp.center.set(0.5, 0); sp.position.set(it.x, top + it.tick * 1.04, it.z); sp.renderOrder = 9;
    scene.add(sp); S.lmExtras.push(sp);
    ui.push({ key: it.key, name: it.name, h: it.h, x: it.x, z: it.z, top: top, labelY: top + it.tick, sprite: sp, line: line, mats: matMap[it.key] || [] });
  }
  S.lmGroup = g; S.lmUi = ui;
}

// v4.3 2단계: 거리 기반 대기 안개 상수 — haze = HAZE_MAX · (1 − e^−(d/HAZE_K)^HAZE_P)
//   d=170m(여신상) ≈ 0.014 · 480m(에펠) ≈ 0.08 · 900m(롯데) ≈ 0.18 · 1,350m(부르즈) ≈ 0.26
const HAZE_MAX = 0.16, HAZE_K = 1100, HAZE_P = 1.7;
export function hazeForDistance(d) { return clamp(HAZE_MAX * (1 - Math.exp(-Math.pow(Math.max(0, d) / HAZE_K, HAZE_P))), 0, 1); }

export function updateLandmarks() {
  const camera = RT.camera;
  if (!S.lmUi || !camera) return;
  const hidden = !!(S.space && S.space.hideWorld);
  if (S.lmGroup) S.lmGroup.visible = !hidden;
  if (S.lmExtras) for (let i = 0; i < S.lmExtras.length; i++) S.lmExtras[i].visible = !hidden;
  if (hidden) return;
  // v4.3 2단계: 최상단 항공장애등 — 1.6초 주기, 0.25초 동안만 부드럽게 점멸(어두운 적갈색 ↔ 밝은 빨강)
  {
    const ph = (S.animT || 0) % 1.6;
    const k = ph < 0.25 ? Math.pow(Math.sin(Math.PI * ph / 0.25), 0.7) : 0;
    if (S.mat.lotteBeacon) S.mat.lotteBeacon.color.setRGB(0.30 + 0.85 * k, 0.05 + 0.22 * k, 0.04 + 0.16 * k);
    if (S.mat.burjBeacon) S.mat.burjBeacon.color.setRGB(0.30 + 1.0 * k, 0.05 + 0.25 * k, 0.04 + 0.16 * k);
  }
  const fovR = camera.fov * Math.PI / 180;
  const tanH = Math.tan(fovR / 2);
  const camY = camera.position.y;
  for (let i = 0; i < S.lmUi.length; i++) {
    const it = S.lmUi[i];
    const dist = Math.max(1, Math.hypot(it.x - camera.position.x, it.labelY - camera.position.y, it.z - camera.position.z));
    const frac = Q.mobile ? 0.050 : 0.040;
    const wH = dist * 2 * tanH * frac, wW = wH * (560 / 76);
    it.sprite.scale.set(wW, wH, 1);
    // v4.3 2단계: 거리 기반 대기 원근 — 카메라 고도 함수(지상에서 78% 하얀 유령)를 버리고,
    //   카메라와 랜드마크(수직 축 0.3~top 구간) 사이의 실제 유클리드 거리로만 안개를 정한다.
    //   지상(10m)·300m·850m 어느 시점이든 가까운 랜드마크는 또렷하고 먼 랜드마크만 옅게 잠긴다.
    const hdx = it.x - camera.position.x, hdz = it.z - camera.position.z;
    const hdy = Math.max(0, camera.position.y - it.top, 0.3 - camera.position.y);
    const hazeDist = Math.sqrt(hdx * hdx + hdy * hdy + hdz * hdz);
    it._hazeDist = hazeDist;
    const haze = clamp(HAZE_MAX * (1 - Math.exp(-Math.pow(hazeDist / HAZE_K, HAZE_P))), 0, 1);
    const mats = it.mats;
    for (let m = 0; m < mats.length; m++) {
      const fx = mats[m].userData.fx;
      if (fx) fx.uHaze.value = haze;
    }
    const altK = clamp(1.08 - Math.abs(camY - it.top) / 900, 0.3, 1);
    const distK = clamp(1.28 - dist / 2000, 0.35, 1);
    const a = altK * distK * Math.pow(1 - haze, 1.2);
    it.sprite.material.opacity = 0.95 * a;
    it.line.material.opacity = 0.6 * a;
    it.sprite.visible = a > 0.03; it.line.visible = a > 0.03;
  }
}

export function landmarkInfo() {
  const camera = RT.camera;
  if (!S.lmUi || !camera) return [];
  camera.updateMatrixWorld();
  const v = new THREE.Vector3(), v2 = new THREE.Vector3();
  return S.lmUi.map(it => {
    const dist = Math.hypot(it.x - camera.position.x, it.top - camera.position.y, it.z - camera.position.z);
    v.set(it.x, it.top, it.z).project(camera);
    v2.set(it.x, 0.3, it.z).project(camera);
    return {
      key: it.key, h: it.h, dist: +dist.toFixed(1),
      ndcTop: [+v.x.toFixed(3), +v.y.toFixed(3)], ndcBase: [+v2.x.toFixed(3), +v2.y.toFixed(3)],
      inView: v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1,
      haze: +(it.mats.length && it.mats[0].userData.fx ? it.mats[0].userData.fx.uHaze.value : 0).toFixed(3),
      hazeDist: +(S.lmUi && it._hazeDist != null ? it._hazeDist : 0).toFixed(1),
      opacity: +it.sprite.material.opacity.toFixed(2), spriteVis: it.sprite.visible
    };
  });
}

export function buildPlayerTower(g, H) {
  const M = S.mat;
  // v4.3 3단계: 기둥을 수영장 바닥(FLOOR)까지 연장 + 수중 풋팅 패드 → 수면 위 부유감 제거, 풀바닥 정확 접지
  const FLOOR = POOL.floorY;
  const px = [-2.9, -0.8], pz = [-1.25, 1.25];
  const legH = H - FLOOR, legCy = (H + FLOOR) / 2;
  for (const x of px) for (const z of pz) g.add(box(0.34, legH, 0.34, M.steel, x, legCy, z));
  g.add(box(3.9, 0.4, 3.9, M.concrete, -1.85, FLOOR + 0.2, 0));
  const levels = Math.max(1, Math.round(H / clamp(H / 26, 4, 12)));
  const bars = [];
  const yOf = (i) => (i / levels) * (H - 0.2);
  const corners = [[px[0], pz[1]], [px[1], pz[1]], [px[1], pz[0]], [px[0], pz[0]]];
  for (let i = 0; i < levels; i++) {
    const y0 = yOf(i), y1 = yOf(i + 1);
    for (let f = 0; f < 4; f++) {
      const A = corners[f], B = corners[(f + 1) % 4];
      bars.push([A[0], y1, A[1], B[0], y1, B[1], 0.12]);
      if (i % 2 === 0) bars.push([A[0], y0, A[1], B[0], y1, B[1], 0.085]);
      else bars.push([B[0], y0, B[1], A[0], y1, A[1], 0.085]);
    }
  }
  const mesh = new THREE.InstancedMesh(own(new THREE.BoxGeometry(1, 1, 1)), M.steel, bars.length);
  const m4 = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), dir = new THREE.Vector3(), mid = new THREE.Vector3(), sc = new THREE.Vector3();
  const A = new THREE.Vector3(), B = new THREE.Vector3();
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    A.set(b[0], b[1], b[2]); B.set(b[3], b[4], b[5]);
    dir.subVectors(B, A); const len = dir.length(); dir.divideScalar(len || 1);
    mid.addVectors(A, B).multiplyScalar(0.5); q.setFromUnitVectors(up, dir); sc.set(b[6], len, b[6]);
    m4.compose(mid, q, sc); mesh.setMatrixAt(i, m4);
  }
  mesh.instanceMatrix.needsUpdate = true; mesh.frustumCulled = false; g.add(mesh);
}

export function buildWorld(H, force) {
  if (!W3D.ok) return;
  if (!force && Math.abs(H - W3D.worldH) < 0.01) return;
  W3D.worldH = H;
  clearGroup(RT.towerGroup);
  FX.ao.length = 0;      // 타워 AO 데칼은 재생성
  const style = H <= 25 ? 'platform' : 'tower';
  W3D.style = style;
  if (style === 'platform') buildPlatformTower(RT.towerGroup, H);
  else buildPlayerTower(RT.towerGroup, H);
  buildTopDeck(RT.towerGroup, H);
  setEnvZone((S.todEnvBase || 0) + (H > 450 ? 0 : (H > 120 ? 1 : 2)));
  if (RT.dirLight) {
    const sc = RT.dirLight.shadow.camera;
    const ext = 16;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = 160;
    sc.updateProjectionMatrix();
    RT.shadowDyn = null;   // v5.0: 다음 대기 업데이트에서 근지면/고도 프러스텀을 다시 결정
  }
  CAM.init = false;   // 카메라 스냅
  CAM.freeze = null;
}

// ------------------------------------------------------------------ 빛줄기 · 수중 광선 · 부유 먼지
export function buildEffects() {
  const scene = RT.scene, camera = RT.camera;
  const ug = new THREE.Group();
  const list = [];
  const r = rng(7001);
  for (let i = 0; i < 9; i++) {
    const mat = new THREE.MeshBasicMaterial({ map: S.tex.ray, color: 0x9fe8ff, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 36), mat);
    m.position.set(POOL.cx + (r() - 0.5) * 44, -17.5, (r() - 0.5) * 44);
    m.rotation.z = (r() - 0.5) * 0.45;
    m.rotation.y = r() * Math.PI;
    m.renderOrder = 4;
    ug.add(m);
    list.push({ m, ph: r() * 6 });
  }
  ug.visible = false;
  scene.add(ug);
  S.urayGroup = ug; S.uray = list;

  const sg = new THREE.Group();
  const slist = [];
  for (let i = 0; i < 3; i++) {
    const mat = new THREE.SpriteMaterial({ map: S.tex.ray, color: 0xfff2c8, transparent: true, opacity: 0.12, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
    const sp = new THREE.Sprite(mat);
    sp.position.set((i - 1) * 7.5, 9.5, -34);
    sp.scale.set(20 + i * 4, 26 + i * 2, 1);
    sg.add(sp);
    slist.push({ sp, ph: i * 1.9, bx: sp.position.x, bsx: sp.scale.x, bsy: sp.scale.y });
  }
  camera.add(sg);
  S.shaftGroup = sg; S.shafts = slist;

  const N = 110;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3);
  const rr = rng(3003);
  for (let i = 0; i < N; i++) { pos[i * 3] = (rr() - 0.5) * 30; pos[i * 3 + 1] = (rr() - 0.5) * 30; pos[i * 3 + 2] = (rr() - 0.5) * 30; }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ map: S.tex.halo, color: 0xd8f0ff, size: 0.11, sizeAttenuation: true, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const motes = new THREE.Points(geo, mat);
  motes.frustumCulled = false; motes.renderOrder = 2;
  scene.add(motes);
  S.motes = motes;
}

// ------------------------------------------------------------------ 대기 업데이트 (하늘·구름·바다·안개·조명 + v4.0 우주 모드 블렌드)
const SP_TMP = { top: null, mid: null, bot: null, gnd: null, fog: null, c0: null, c1: null, c2: null, c3: null };
function spTmp() {
  if (!SP_TMP.top) { for (const k in SP_TMP) SP_TMP[k] = new THREE.Color(); }
  return SP_TMP;
}
// v4.4 시간대별 발광(emissive) 적용 — 도시 64동 창문·롯데월드타워·부르즈 할리파·에펠탑 황금 투광·여신상·수영장 수중 조명
function applyTodEmissive(E) {
  const M = S.mat; if (!M || !E) return;
  if (M.glass) M.glass.emissiveIntensity = E.glass;
  if (M.city) M.city.emissiveIntensity = E.city;
  if (M.cityGlass) M.cityGlass.emissiveIntensity = E.cityGlass;
  if (M.cityConc) M.cityConc.emissiveIntensity = E.cityConc;
  if (M.cityRes) M.cityRes.emissiveIntensity = E.cityRes;
  if (M.lotteGlass) M.lotteGlass.emissiveIntensity = E.lotte;
  if (M.lotteCrownGlass) M.lotteCrownGlass.emissiveIntensity = E.lotteCrown;
  if (M.burjGlass) M.burjGlass.emissiveIntensity = E.burj;
  if (M.gold) M.gold.emissiveIntensity = E.gold;
  if (M.flame) M.flame.emissiveIntensity = E.flame;
  if (M.flameMid) M.flameMid.emissiveIntensity = E.flameMid;
  if (M.eiffel) { M.eiffel.emissive.setHex(0xffb347); M.eiffel.emissiveIntensity = E.eiffel; }
  if (M.eiffelStone) { M.eiffelStone.emissive.setHex(0xff9e3d); M.eiffelStone.emissiveIntensity = E.eiffelStone; }
  if (M.patina) { M.patina.emissive.setHex(0x2c8a6e); M.patina.emissiveIntensity = E.patina; }
  if (M.patinaDark) { M.patinaDark.emissive.setHex(0x2c8a6e); M.patinaDark.emissiveIntensity = E.patinaDark; }
  // 수영장 수중 조명 — 야경일 때만 풀바닥·타일이 은은하게 청록빛을 낸다
  const poolGlow = E.poolGlow || 0;
  if (M.poolFloor) { M.poolFloor.emissive.setHex(0x1fb8c8); M.poolFloor.emissiveIntensity = poolGlow; }
  if (M.tile) { M.tile.emissive.setHex(0x16a2b6); M.tile.emissiveIntensity = poolGlow * 0.55; }
}

const SPACE_PAL = {
  strato: { top: [0.012, 0.024, 0.105], mid: [0.045, 0.075, 0.30], bot: [0.24, 0.16, 0.55], gnd: [0.035, 0.045, 0.16], fog: [0.05, 0.07, 0.22] },
  reentry: { top: [0.022, 0.012, 0.055], mid: [0.16, 0.055, 0.17], bot: [1.0, 0.44, 0.15], gnd: [0.25, 0.06, 0.03], fog: [0.16, 0.07, 0.09] },
  space: { top: [0.001, 0.001, 0.004], mid: [0.001, 0.002, 0.008], bot: [0.004, 0.008, 0.022], gnd: [0.0, 0.0, 0.002], fog: [0.0, 0.0, 0.004] }
};
export function updateAtmosphere3(rawDt) {
  if (HOOKS.updateSpace) { try { HOOKS.updateSpace(rawDt); } catch (e) { if (!SP_TMP._err) { SP_TMP._err = 1; console.warn('[sky] space', e && e.message); } } }
  const camera = RT.camera, skyUni = RT.skyUni, skyMesh = RT.skyMesh;
  const scene = RT.scene;
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  // v5.0: SSS/림라이트용 뷰 공간 태양 방향·위쪽 방향 + 코스틱 시간 공유 유니폼
  if (SHARED.uTimeC) SHARED.uTimeC.value = S.animT || 0;
  if (SHARED.uSunView && SHARED.uSunView.value) SHARED.uSunView.value.copy(RT.SUN_DIR).transformDirection(camera.matrixWorldInverse);
  if (SHARED.uUpView && SHARED.uUpView.value) SHARED.uUpView.value.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
  const t = S.time;
  const camY = camera.position.y;
  const under = camY < -0.02;
  W3D.under = under;
  const altM = Math.max(0, camY);
  const k = clamp((altM - 15) / 800, 0, 1);
  const sp = S.space;
  const spaceOn = !!(S.gameRef && S.gameRef.spaceMode && sp && sp.ready);
  const pal = todPal(todKey());   // v4.4 시간대 팔레트(낮·노을·야경)

  if (spaceOn) {
    const T = spTmp();
    const wA = sp.wAtmo, wS = sp.wStrato, wR = sp.wReentry, wSp = sp.wSpace;
    const aTop = T.c0.copy(pal.topLo).lerp(pal.topHi, k);
    const aMid = T.c1.copy(pal.midLo).lerp(pal.midHi, k);
    const aBot = T.c2.copy(pal.botLo).lerp(pal.botHi, k);
    const aGnd = T.c3.copy(pal.gndLo).lerp(pal.gndHi, k);
    // 우주 모드 팔레트 블렌드 (atmo → 성층권 → 재진입 → 우주)
    const bTop = T.top.setRGB(
      aTop.r * wA + SPACE_PAL.strato.top[0] * wS + SPACE_PAL.reentry.top[0] * wR + SPACE_PAL.space.top[0] * wSp,
      aTop.g * wA + SPACE_PAL.strato.top[1] * wS + SPACE_PAL.reentry.top[1] * wR + SPACE_PAL.space.top[1] * wSp,
      aTop.b * wA + SPACE_PAL.strato.top[2] * wS + SPACE_PAL.reentry.top[2] * wR + SPACE_PAL.space.top[2] * wSp);
    const bMid = T.mid.setRGB(
      aMid.r * wA + SPACE_PAL.strato.mid[0] * wS + SPACE_PAL.reentry.mid[0] * wR + SPACE_PAL.space.mid[0] * wSp,
      aMid.g * wA + SPACE_PAL.strato.mid[1] * wS + SPACE_PAL.reentry.mid[1] * wR + SPACE_PAL.space.mid[1] * wSp,
      aMid.b * wA + SPACE_PAL.strato.mid[2] * wS + SPACE_PAL.reentry.mid[2] * wR + SPACE_PAL.space.mid[2] * wSp);
    const bBot = T.bot.setRGB(
      aBot.r * wA + SPACE_PAL.strato.bot[0] * wS + SPACE_PAL.reentry.bot[0] * wR + SPACE_PAL.space.bot[0] * wSp,
      aBot.g * wA + SPACE_PAL.strato.bot[1] * wS + SPACE_PAL.reentry.bot[1] * wR + SPACE_PAL.space.bot[1] * wSp,
      aBot.b * wA + SPACE_PAL.strato.bot[2] * wS + SPACE_PAL.reentry.bot[2] * wR + SPACE_PAL.space.bot[2] * wSp);
    const bGnd = T.gnd.setRGB(
      aGnd.r * wA + SPACE_PAL.strato.gnd[0] * wS + SPACE_PAL.reentry.gnd[0] * wR + SPACE_PAL.space.gnd[0] * wSp,
      aGnd.g * wA + SPACE_PAL.strato.gnd[1] * wS + SPACE_PAL.reentry.gnd[1] * wR + SPACE_PAL.space.gnd[1] * wSp,
      aGnd.b * wA + SPACE_PAL.strato.gnd[2] * wS + SPACE_PAL.reentry.gnd[2] * wR + SPACE_PAL.space.gnd[2] * wSp);
    skyUni.uTop.value.copy(bTop); skyUni.uMid.value.copy(bMid); skyUni.uBot.value.copy(bBot); skyUni.uGnd.value.copy(bGnd);
    const starOld = lerp(pal.starLo, pal.starHi, smoothstep(0.55, 0.95, k));
    skyUni.uStarK.value = starOld * wA;
    skyUni.uSpaceK.value = clamp(wSp + 0.35 * wR + 0.06 * wS, 0, 1);
    skyUni.uReentryK.value = wR;
    if (!under) {
      RT.hemiLight.intensity = 0.30 * wSp + 0.50 * wR + 0.72 * wS + pal.hemiI * wA;
      RT.hemiLight.color.setRGB(pal.hemiCol.r * wA + 0.75 * wSp + 0.75 * wR + 0.72 * wS, pal.hemiCol.g * wA + 0.85 * wSp + 0.91 * wR + 0.90 * wS, pal.hemiCol.b * wA + 1.0 * wSp + 0.80 * wR + 1.0 * wS);
      RT.hemiLight.groundColor.copy(pal.hemiGnd);
    }
  } else {
    skyUni.uTop.value.copy(pal.topLo).lerp(pal.topHi, k);
    skyUni.uMid.value.copy(pal.midLo).lerp(pal.midHi, k);
    skyUni.uBot.value.copy(pal.botLo).lerp(pal.botHi, k);
    skyUni.uGnd.value.copy(pal.gndLo).lerp(pal.gndHi, k);
    skyUni.uStarK.value = lerp(pal.starLo, pal.starHi, smoothstep(0.55, 0.95, k));
    skyUni.uSpaceK.value = 0;
    skyUni.uReentryK.value = 0;
    if (!under && RT.hemiLight) { RT.hemiLight.intensity = pal.hemiI; RT.hemiLight.color.copy(pal.hemiCol); RT.hemiLight.groundColor.copy(pal.hemiGnd); }
  }
  // v4.4 시간대 공통: 태양/달 원반 방향·색, 권운 색, 구름 스프라이트 색, 조명 색·세기, 노출, 발광(emissive)
  RT.SUN_DIR.copy(pal.sunDir);
  if (SHARED.uSunColT && SHARED.uSunColT.value) SHARED.uSunColT.value.copy(pal.sunCol);
  skyUni.uSunDir.value.copy(pal.skySun); skyUni.uSunCol.value.copy(pal.sunCol);
  if (skyUni.uCloudCol) skyUni.uCloudCol.value.copy(pal.cloudCol);
  if (S.cloudMats) { for (let i = 0; i < S.cloudMats.length; i++) S.cloudMats[i].color.copy(pal.cloudCol); }
  if (S.sunSprite) { S.sunSprite.material.color.copy(pal.sunSpriteCol); S.sunSprite.material.opacity = pal.sunSpriteI; S.sunSprite.scale.set(pal.sunSpriteS, pal.sunSpriteS, 1); }
  if (!under && RT.dirLight) {
    const sh = !!(GFX.on && GFX.on.shadows);
    S.dirI = pal.dirI;
    RT.dirLight.color.copy(pal.dirCol); RT.dirLightNS.color.copy(pal.dirCol);
    RT.dirLight.intensity = sh ? pal.dirI : 0; RT.dirLightNS.intensity = sh ? 0 : pal.dirI;
  }
  if (RT.rimLight) { RT.rimLight.color.copy(pal.rimCol); RT.rimLight.intensity = (GFX.on && GFX.on.rim) ? pal.rimI : 0; }
  if (RT.renderer && Math.abs((RT.renderer.toneMappingExposure || 1) - pal.exposure) > 0.001) RT.renderer.toneMappingExposure = pal.exposure;
  applyTodEmissive(pal.emis);
  skyUni.uTime.value = t;
  skyMesh.position.copy(camera.position);
  skyMesh.visible = !under;
  const hideWorld = !!(spaceOn && sp.hideWorld);
  // v4.0 우주 고도에선 지상 세계(도시·랜드마크·수영장·구름)를 감추고 우주 배경만 보여준다
  if (S.cityGroup) S.cityGroup.visible = !hideWorld;
  if (RT.waterMesh) RT.waterMesh.visible = !hideWorld;
  if (S.lmGroup) S.lmGroup.visible = !hideWorld;
  if (S.lmExtras) for (let i = 0; i < S.lmExtras.length; i++) S.lmExtras[i].visible = !hideWorld;
  S.cloudGroup.visible = !under && !hideWorld;
  // v3.0: 타이틀(정지) 상태에서 카메라가 구름층 고도 근처면 그 층 구름을 부드럽게 걷어내 시야 확보
  const gSt = S.gameRef ? S.gameRef.state : 'ready';
  for (let b = 0; b < (S.cloudBanks ? S.cloudBanks.length : 0); b++) {
    const bk = S.cloudBanks[b];
    const d = Math.abs(camY - bk.y);
    const kk = (gSt !== 'diving') ? smoothstep(32, 92, d) : 1;
    if (kk !== bk.lastK) {
      for (let j = 0; j < bk.items.length; j++) bk.items[j].sp.material.opacity = bk.items[j].base * kk;
      bk.lastK = kk;
    }
    bk.group.visible = kk > 0.01;
  }
  const sunVis = !under && (!spaceOn || sp.wAtmo > 0.35);
  S.sunSprite.visible = sunVis;
  S.sunSprite.position.copy(camera.position).addScaledVector(pal.skySun, 1500);
  for (let i = 0; i < S.cloudGroup.children.length; i++) {
    const c = S.cloudGroup.children[i];
    c.position.x += (1.6 + (i % 3) * 1.2) * rawDt;
    if (c.position.x > 860) c.position.x = -560;
  }

  const volOn = !!GFX.on.volumetric;
  const W = S.waterUni;
  W.uTime.value = S.animT;
  W.uCamPos.value.copy(camera.position);
  W.uCamUnder.value = under ? 1 : 0;
  W.uSkyTop.value.copy(skyUni.uTop.value);
  W.uSkyMid.value.copy(skyUni.uMid.value);
  W.uSkyBot.value.copy(skyUni.uBot.value);
  // v4.4 시간대 물색·수중 조명
  if (W.uDeep) W.uDeep.value.copy(pal.waterDeep);
  if (W.uShallow) W.uShallow.value.copy(pal.waterShallow);
  if (W.uPoolCol) W.uPoolCol.value.copy(pal.waterPool);
  if (W.uPoolLight) W.uPoolLight.value = pal.poolLight;
  if (W.uSunDir) W.uSunDir.value.copy(pal.skySun);
  if (W.uSunCol) W.uSunCol.value.copy(pal.sunCol);

  const F = S.fog;
  if (under) {
    const depth = -camY;
    const dk = smoothstep(0, 35, depth);
    F.color.copy(C.underLo).lerp(C.underHi, dk);
    F.density = volOn ? lerp(0.024, 0.046, dk) : 0.00002;
    scene.background.copy(F.color);
    W.uFogCol.value.copy(F.color);
    W.uFogNear.value = 0.2;
    W.uFogFar.value = volOn ? 2.0 / F.density : 6000;
  } else if (spaceOn) {
    const T = spTmp();
    const wA = sp.wAtmo, wS = sp.wStrato, wR = sp.wReentry, wSp = sp.wSpace;
    const aFog = T.fog.copy(pal.fogLo).lerp(pal.fogHi, k);
    F.color.setRGB(
      aFog.r * wA + SPACE_PAL.strato.fog[0] * wS + SPACE_PAL.reentry.fog[0] * wR + SPACE_PAL.space.fog[0] * wSp,
      aFog.g * wA + SPACE_PAL.strato.fog[1] * wS + SPACE_PAL.reentry.fog[1] * wR + SPACE_PAL.space.fog[1] * wSp,
      aFog.b * wA + SPACE_PAL.strato.fog[2] * wS + SPACE_PAL.reentry.fog[2] * wR + SPACE_PAL.space.fog[2] * wSp);
    const dAtmo = volOn ? lerp(0.00016, 0.00010, k) : 0.000015;
    F.density = dAtmo * wA + (volOn ? 0.000045 : 0.000012) * wS + 0.000018 * wR + 0.000004 * wSp;
    scene.background.copy(F.color);
    W.uFogCol.value.copy(F.color);
    W.uFogNear.value = 120 + altM * 0.4;
    W.uFogFar.value = volOn ? (1.5 / Math.max(F.density, 1e-5)) : 6000;
  } else {
    F.color.copy(pal.fogLo).lerp(pal.fogHi, k);
    F.density = (volOn ? lerp(0.00016, 0.00010, k) : 0.000015) * pal.fogMul;
    scene.background.set(0x0a1a3a);
    W.uFogCol.value.copy(F.color);
    W.uFogNear.value = 120 + altM * 0.4;
    W.uFogFar.value = volOn ? (1.5 / F.density) : 6000;
  }
  // v5.0 깊이 기반 볼류메트릭 연무 — 높이 지수 감쇠 + 태양 산란 (평소 아주 옅게 · 물속/우주에서는 자동 조절)
  if (POST && POST.haze) {
    const hz = POST.haze;
    if (under) hz.on = false;
    else {
      let dens = 0, hsc = pal.hazeScale;
      if (spaceOn) {
        const wA = sp.wAtmo;
        dens = (volOn ? 0.00014 : 0) * wA * pal.fogMul;
        hsc = lerp(pal.hazeScale, 650, clamp(k, 0, 1));
        hz.on = volOn && dens > 1e-7;
      } else {
        dens = volOn ? pal.hazeDensity * pal.fogMul : 0;
        hsc = pal.hazeScale + altM * 0.45;
        hz.on = volOn && dens > 0;
      }
      hz.density = dens; hz.scale = hsc;
      if (hz.col) hz.col.copy(F.color);
      if (hz.sunCol) hz.sunCol.copy(pal.sunCol);
      if (hz.sunDir) hz.sunDir.copy(pal.sunDir);
    }
  }

  const urayOn = under && volOn && camY > -75;
  S.urayGroup.visible = urayOn;
  if (urayOn) {
    const fade = clamp(1 - (-camY) / 75, 0.12, 1);
    for (const r of S.uray) {
      r.m.material.opacity = (0.12 + 0.14 * (0.6 + 0.4 * Math.sin(t * 0.7 + r.ph))) * fade;
    }
  }
  const shaftOn = !under && volOn && (!spaceOn || sp.wAtmo > 0.55);
  S.shaftGroup.visible = shaftOn;
  if (shaftOn) {
    for (const r of S.shafts) {
      r.sp.material.opacity = (0.016 + 0.008 * Math.sin(t * 0.6 + r.ph)) * (under ? 0.0 : 1.0);
      r.sp.position.x = r.bx + Math.sin(t * 0.2 + r.ph) * 0.6;
    }
  }
  S.motes.visible = volOn && (!spaceOn || sp.wAtmo > 0.35) && !hideWorld;
  if (S.motes.visible) {
    const mp = S.motes.geometry.attributes.position.array;
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    for (let i = 0; i < mp.length; i += 3) {
      const dx = mp[i] - cx, dy = mp[i + 1] - cy, dz = mp[i + 2] - cz;
      if (dx > 15) mp[i] -= 30; else if (dx < -15) mp[i] += 30;
      if (dy > 15) mp[i + 1] -= 30; else if (dy < -15) mp[i + 1] += 30;
      if (dz > 15) mp[i + 2] -= 30; else if (dz < -15) mp[i + 2] += 30;
    }
    S.motes.geometry.attributes.position.needsUpdate = true;
    S.motes.material.opacity = under ? 0.38 : 0.42;
  }

  // 조명 방향: 그림자 카메라가 다이버를 따라감 (근지면에서는 수영장·데크·빌딩 그림자를 위해 넓은 프러스텀)
  const dvx = S.lastDiverX != null ? S.lastDiverX : 0, dvy = S.lastDiverY != null ? S.lastDiverY : 0;
  const nearGround = !spaceOn && !under && dvy < 70 && !(sp && sp.hideWorld);
  const shExt = nearGround ? 150 : 16;
  if (RT.dirLight && RT.dirLight.shadow) {
    const sc = RT.dirLight.shadow.camera;
    if (!RT.shadowDyn || RT.shadowDyn.ext !== shExt) {
      RT.shadowDyn = { ext: shExt };
      sc.left = -shExt; sc.right = shExt; sc.top = shExt; sc.bottom = -shExt;
      sc.near = 1; sc.far = shExt > 16 ? 760 : 160;
      sc.updateProjectionMatrix();
    }
  }
  const lightDist = nearGround ? 340 : 60;
  if (nearGround) RT.sunTarget.position.set(POOL.cx, 6, 0);
  else RT.sunTarget.position.set(dvx + 1.2, dvy, 0);
  RT.dirLight.position.copy(RT.sunTarget.position).addScaledVector(RT.SUN_DIR, lightDist);
  RT.dirLightNS.position.copy(RT.dirLight.position);
  RT.rimLight.position.set(camera.position.x - RT.SUN_DIR.x * 10, camera.position.y + 3, camera.position.z - 12);
  RT.rimLight.target.position.set(dvx, dvy, 0);
  RT.rimLight.target.updateMatrixWorld();

  const gTop = under ? C.gradeTopU : pal.gradeTop, gBot = under ? C.gradeBotU : pal.gradeBot;
  POST.gradeTop.copy(gTop); POST.gradeBot.copy(gBot);
  POST.gradeOp = under ? 0.2 : lerp(0.07, 0.13, k);
  if (S.beaconHalo) S.beaconHalo.material.opacity = 0.55 + 0.4 * Math.sin(t * 2.4);
  if (S.cityBeaconMat) { const bl = Math.pow(Math.max(0, Math.sin(t * 2.1)), 4); S.cityBeaconMat.color.setRGB(0.55 + 0.45 * bl, 0.14 + 0.30 * bl, 0.10 + 0.16 * bl); }
}
