/* ============================================================================
   스카이스크래퍼 다이빙 v3.0 — gfx.js
   평면 수면 반사 · 후처리(블룸/모션블러/ACES/색감) · ✨ 그래픽 12종 스위치 · FPS 자동 품질
   ============================================================================ */
import { clamp, lerp } from './constants.js';
import { S, FX, SHARED, W3D, Q, RT, CAM, HOOKS } from './state.js';

// ------------------------------------------------------------------ 평면 반사 (미러 패스)
export function initReflection() {
  const renderer = RT.renderer;
  const R = { ok: false, rt: null, cam: new THREE.PerspectiveCamera(), mat: new THREE.Matrix4(), size: 256, passes: 0 };
  try {
    const gl = renderer.getContext();
    const half = renderer.capabilities.isWebGL2 && !!gl.getExtension('EXT_color_buffer_float');
    const size = (Q.tier === 'high' && !Q.mobile) ? 384 : 256;
    R.size = size;
    R.rt = new THREE.WebGLRenderTarget(size, size, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: true, stencilBuffer: false });
    R.rt.texture.generateMipmaps = false;
    S.waterUni.tRefl.value = R.rt.texture;
    S.waterUni.uReflMatrix.value = R.mat;
    R.ok = true;
  } catch (e) { console.warn('[sky] reflection init', e && e.message); R.ok = false; }
  S.refl = R;
}

let _rDir = null, _rLook = null, _rSkyP = null;
export function initReflectVecs() {
  _rDir = new THREE.Vector3(); _rLook = new THREE.Vector3(); _rSkyP = new THREE.Vector3();
}

export function reflectPass() {
  const R = S.refl, renderer = RT.renderer, camera = RT.camera, scene = RT.scene;
  const waterMesh = RT.waterMesh, skyMesh = RT.skyMesh;
  if (!R || !R.ok || !waterMesh) return;
  const c = camera, mc = R.cam;
  c.updateMatrixWorld();
  mc.position.set(c.position.x, -c.position.y, c.position.z);
  c.getWorldDirection(_rDir);
  _rLook.copy(c.position).addScaledVector(_rDir, 12);
  _rLook.y = -_rLook.y;
  mc.up.set(0, -1, 0);
  mc.lookAt(_rLook);
  mc.projectionMatrix.copy(c.projectionMatrix);
  mc.projectionMatrixInverse.copy(c.projectionMatrixInverse);
  mc.updateMatrixWorld(true);
  R.mat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  R.mat.multiply(mc.projectionMatrix);
  R.mat.multiply(mc.matrixWorldInverse);

  // 미러 패스에서 숨길 것들: 물면 · 카메라 자식(빛줄기·안개) · 수중 연출 · 스카이 패스용 공기 스트릭
  const hide = [waterMesh, S.shaftGroup, S.urayGroup, S.airGroup];
  const was = hide.map(o => o ? o.visible : false);
  hide.forEach(o => { if (o) o.visible = false; });
  _rSkyP.copy(skyMesh.position);
  skyMesh.position.copy(mc.position);

  const prevTarget = renderer.getRenderTarget();
  const prevAuto = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(R.rt);
  renderer.clear();
  renderer.render(scene, mc);
  renderer.setRenderTarget(prevTarget);
  renderer.shadowMap.autoUpdate = prevAuto;
  skyMesh.position.copy(_rSkyP);
  hide.forEach((o, i) => { if (o) o.visible = was[i]; });
  R.passes++;
}

// ------------------------------------------------------------------ 후처리 (블룸 · 모션 블러 · ACES · 색감)
export const POST = {
  ready: false, w: 0, h: 0, cur: 0, rtA: null, rtB: null, bw: 0, bh: 0, rtBright: null, rtBlurA: null, rtBlurB: null,
  scene: null, cam: null, mat: null, brightMat: null, blurMat: null, motionK: 0, feedbackK: 0, hasPrev: false, half: false,
  renders: 0, bloomRenders: 0, lastActive: false, needResize: true, gradeTop: null, gradeBot: null, gradeOp: 0.08
};

export function initPost() {
  const renderer = RT.renderer;
  try {
    const gl = renderer.getContext();
    POST.half = renderer.capabilities.isWebGL2 && !!gl.getExtension('EXT_color_buffer_float');
    const vs = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
    const fs = `varying vec2 vUv;
      uniform sampler2D tCur, tPrev, tBloom;
      uniform vec2 uRes;
      uniform float uExposure, uMotionK, uFeedback, uHasPrev, uGrade, uBloomK, uTime, uGradeOp;
      uniform vec3 uGradeTop, uGradeBot;
      vec3 RRTAndODTFit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
      vec3 ACES(vec3 color){
        const mat3 In = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
        const mat3 Out = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
        color *= uExposure / 0.6;
        color = In * color; color = RRTAndODTFit(color); color = Out * color;
        return clamp(color, 0.0, 1.0);
      }
      vec3 SRGB(vec3 c){ return mix(pow(max(c, 0.0), vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))); }
      vec3 SoftLight(vec3 s, vec3 t){
        vec3 r1 = s - (1.0 - 2.0 * t) * s * (1.0 - s);
        vec3 d = ((16.0 * s - 12.0) * s + 4.0) * s;
        d = mix(d, sqrt(max(s, vec3(0.0))), step(0.25, s));
        vec3 r2 = s + (2.0 * t - 1.0) * (d - s);
        return mix(r1, r2, step(vec3(0.5), t));
      }
      void main(){
        vec4 acc;
        if (uMotionK > 0.001) {
          vec2 dir = vUv - vec2(0.5, 0.5);
          float rad = length(dir * vec2(uRes.x / uRes.y, 1.0));
          float edge = smoothstep(0.06, 0.72, rad);
          float k = uMotionK * 0.10 * edge;
          vec4 sum = vec4(0.0); float wsum = 0.0;
          for (int i = 0; i < 7; i++) {
            float f = float(i) / 6.0; float tt = (f - 0.5) * 2.0; float w = 1.0 - 0.6 * abs(tt);
            vec2 suv = clamp(vUv + dir * (k * tt), vec2(0.002), vec2(0.998));
            sum += texture2D(tCur, suv) * w; wsum += w;
          }
          acc = sum / wsum;
          if (uFeedback > 0.001 && uHasPrev > 0.5) {
            vec4 pp = texture2D(tPrev, vUv);
            vec3 pv = vec3(0.0);
            if (pp.r >= 0.0 && pp.r < 48.0) pv.r = pp.r;
            if (pp.g >= 0.0 && pp.g < 48.0) pv.g = pp.g;
            if (pp.b >= 0.0 && pp.b < 48.0) pv.b = pp.b;
            pp = vec4(pv, 1.0);
            float fb = uFeedback * edge;
            acc = mix(acc, mix(acc, pp, 0.75), fb);
          }
        } else acc = texture2D(tCur, vUv);
        vec3 lin = vec3(0.0);
        if (acc.r >= 0.0 && acc.r < 48.0) lin.r = acc.r;
        if (acc.g >= 0.0 && acc.g < 48.0) lin.g = acc.g;
        if (acc.b >= 0.0 && acc.b < 48.0) lin.b = acc.b;
        lin += min(texture2D(tBloom, vUv).rgb, vec3(24.0)) * uBloomK;
        vec3 s = SRGB(ACES(lin));
        if (uGrade > 0.5) {
          s = clamp((s - 0.5) * 1.07 + 0.5, 0.0, 1.0);
          float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
          s = clamp(mix(vec3(l), s, 1.14), 0.0, 1.0);
          vec3 tint = mix(uGradeBot, uGradeTop, 1.0 - smoothstep(0.04, 0.66, vUv.y));
          s = mix(s, SoftLight(s, tint), clamp(uGradeOp * 2.0, 0.0, 0.5));
          vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
          float vig = 1.0 - smoothstep(0.30, 1.02, length(q) * 1.12);
          s *= mix(0.90, 1.0, vig);
          float g = fract(sin(dot(vUv * uRes + vec2(uTime * 37.0, uTime * 19.0), vec2(12.9898, 78.233))) * 43758.5453);
          s += (g - 0.5) * 0.026;
        }
        gl_FragColor = vec4(clamp(s, 0.0, 1.0), 1.0);
      }`;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        tCur: { value: null }, tPrev: { value: null }, tBloom: { value: null }, uRes: { value: new THREE.Vector2(1, 1) },
        uExposure: { value: 1.0 }, uMotionK: { value: 0 }, uFeedback: { value: 0 }, uHasPrev: { value: 0 },
        uGrade: { value: 1 }, uBloomK: { value: 0 }, uTime: { value: 0 }, uGradeOp: { value: 0.08 },
        uGradeTop: { value: new THREE.Vector3(1, 1, 1) }, uGradeBot: { value: new THREE.Vector3(0.4, 0.6, 1.0) }
      },
      vertexShader: vs, fragmentShader: fs, depthTest: false, depthWrite: false, toneMapped: false
    });
    const brightMat = new THREE.ShaderMaterial({
      uniforms: { tCur: { value: null }, uThresh: { value: 0.7 }, uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) } },
      vertexShader: vs,
      fragmentShader: `varying vec2 vUv; uniform sampler2D tCur; uniform float uThresh; uniform vec2 uTexel;
        void main(){
          vec3 c = texture2D(tCur, vUv).rgb;
          c += texture2D(tCur, vUv + uTexel * vec2(1.0, 0.0)).rgb;
          c += texture2D(tCur, vUv + uTexel * vec2(-1.0, 0.0)).rgb;
          c += texture2D(tCur, vUv + uTexel * vec2(0.0, 1.0)).rgb;
          c += texture2D(tCur, vUv + uTexel * vec2(0.0, -1.0)).rgb;
          c *= 0.2;
          float l = max(c.r, max(c.g, c.b));
          float k = max(l - uThresh, 0.0) / max(l, 0.0001);
          gl_FragColor = vec4(min(c, vec3(12.0)) * k, 1.0);
        }`,
      depthTest: false, depthWrite: false, toneMapped: false
    });
    const blurMat = new THREE.ShaderMaterial({
      uniforms: { tCur: { value: null }, uDir: { value: new THREE.Vector2(1 / 512, 0) } },
      vertexShader: vs,
      fragmentShader: `varying vec2 vUv; uniform sampler2D tCur; uniform vec2 uDir;
        void main(){
          vec3 c = texture2D(tCur, vUv).rgb * 0.2270270270;
          c += texture2D(tCur, vUv + uDir * 1.3846153846).rgb * 0.3162162162;
          c += texture2D(tCur, vUv - uDir * 1.3846153846).rgb * 0.3162162162;
          c += texture2D(tCur, vUv + uDir * 3.2307692308).rgb * 0.0702702703;
          c += texture2D(tCur, vUv - uDir * 3.2307692308).rgb * 0.0702702703;
          gl_FragColor = vec4(c, 1.0);
        }`,
      depthTest: false, depthWrite: false, toneMapped: false
    });
    const sc = new THREE.Scene();
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    sc.add(quad);
    POST.mat = mat; POST.brightMat = brightMat; POST.blurMat = blurMat; POST.scene = sc; POST.cam = cam;
    POST.bloomScene = new THREE.Scene();
    POST.bloomQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), brightMat);
    POST.bloomQuad.frustumCulled = false;
    POST.bloomScene.add(POST.bloomQuad);
    POST.ready = true;
  } catch (e) { console.warn('[sky] post init', e && e.message); POST.ready = false; }
}

export function makeRT(w, h) {
  const rt = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: POST.half ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: true, stencilBuffer: false });
  rt.texture.generateMipmaps = false;
  return rt;
}
export function postEnsure() {
  const renderer = RT.renderer;
  if (!RT._dbSize) RT._dbSize = new THREE.Vector2();
  renderer.getDrawingBufferSize(RT._dbSize);
  const cap = 1400;
  const s = Math.min(1, cap / Math.max(1, RT._dbSize.x, RT._dbSize.y));
  const w = Math.max(2, Math.round(RT._dbSize.x * s)), h = Math.max(2, Math.round(RT._dbSize.y * s));
  if (w === POST.w && h === POST.h && POST.rtA) return;
  POST.w = w; POST.h = h;
  if (POST.rtA) { try { POST.rtA.dispose(); } catch (e) {} }
  if (POST.rtB) { try { POST.rtB.dispose(); } catch (e) {} }
  if (POST.rtBright) { try { POST.rtBright.dispose(); } catch (e) {} }
  if (POST.rtBlurA) { try { POST.rtBlurA.dispose(); } catch (e) {} }
  if (POST.rtBlurB) { try { POST.rtBlurB.dispose(); } catch (e) {} }
  POST.rtA = makeRT(w, h); POST.rtB = makeRT(w, h);
  const bw = Math.max(2, Math.round(w / 2)), bh = Math.max(2, Math.round(h / 2));
  POST.bw = bw; POST.bh = bh;
  POST.rtBright = makeRT(bw, bh); POST.rtBlurA = makeRT(bw, bh); POST.rtBlurB = makeRT(bw, bh);
  // 새 RT 는 스왑체인 스왑시 정의되지 않은 값(NaN 가능)이 남지 않도록 영으로 초기화
  try {
    const prevRT = renderer.getRenderTarget();
    const rts = [POST.rtA, POST.rtB, POST.rtBright, POST.rtBlurA, POST.rtBlurB];
    for (let i = 0; i < rts.length; i++) { renderer.setRenderTarget(rts[i]); renderer.clear(true, true, true); }
    renderer.setRenderTarget(prevRT);
  } catch (e) {}
  POST.hasPrev = false;
  POST.mat.uniforms.uRes.value.set(w, h);
  POST.brightMat.uniforms.uTexel.value.set(1 / w, 1 / h);
}

export function renderPostPass(quadScene, quadMat, target) {
  const renderer = RT.renderer;
  POST.bloomQuad.material = quadMat;
  renderer.setRenderTarget(target || null);
  renderer.render(POST.bloomScene, POST.cam);
}

// 메인 렌더 (반사 → 씬 → 블룸 → 합성)
export function renderMain() {
  const renderer = RT.renderer, scene = RT.scene, camera = RT.camera;
  if (!POST.ready) { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
  const on = GFX.on;
  const reflOn = !!(on.reflection && S.refl && S.refl.ok && !W3D.under && !(S.space && S.space.hideWorld));
  const gradeOn = !!on.grade;
  const motionOn = gradeOn && POST.motionK > 0.0015;
  const bloomOn = !!on.bloom;
  const postOn = gradeOn || bloomOn || motionOn;
  POST.lastActive = postOn;

  if (reflOn) { S.waterUni.uReflK.value = 1; reflectPass(); }
  else if (S.refl && S.refl.ok) S.waterUni.uReflK.value = 0;

  if (!postOn) {
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
    POST.hasPrev = false;
    POST.renders++;
    return;
  }
  postEnsure();
  const cur = POST.cur;
  const rtCur = cur ? POST.rtB : POST.rtA;
  const rtPrev = cur ? POST.rtA : POST.rtB;
  renderer.setRenderTarget(rtCur);
  renderer.clear();
  renderer.render(scene, camera);

  if (bloomOn) {
    const bm = POST.brightMat.uniforms, km = POST.blurMat.uniforms;
    bm.tCur.value = rtCur.texture;
    renderPostPass(POST.bloomScene, POST.brightMat, POST.rtBright);
    for (let i = 0; i < 2; i++) {
      const spread = i === 0 ? 1.0 : 1.8;
      km.tCur.value = POST.rtBright.texture; km.uDir.value.set(spread / POST.bw, 0);
      renderPostPass(POST.bloomScene, POST.blurMat, POST.rtBlurA);
      km.tCur.value = POST.rtBlurA.texture; km.uDir.value.set(0, spread / POST.bh);
      renderPostPass(POST.bloomScene, POST.blurMat, POST.rtBlurB);
      if (i === 0) { const tmp = POST.rtBright; POST.rtBright = POST.rtBlurB; POST.rtBlurB = tmp; }
    }
    POST.bloomRenders++;
  }

  const u = POST.mat.uniforms;
  u.tCur.value = rtCur.texture;
  u.tPrev.value = rtPrev.texture;
  u.tBloom.value = POST.rtBlurB.texture;
  u.uExposure.value = renderer.toneMappingExposure || 1.0;
  u.uMotionK.value = motionOn ? POST.motionK : 0;
  u.uFeedback.value = motionOn ? POST.feedbackK : 0;
  u.uHasPrev.value = (motionOn && POST.hasPrev) ? 1 : 0;
  u.uGrade.value = gradeOn ? 1 : 0;
  u.uBloomK.value = bloomOn ? 0.95 : 0;
  u.uTime.value = S.time;
  u.uGradeOp.value = POST.gradeOp;
  u.uGradeTop.value.set(POST.gradeTop.r, POST.gradeTop.g, POST.gradeTop.b);
  u.uGradeBot.value.set(POST.gradeBot.r, POST.gradeBot.g, POST.gradeBot.b);
  renderPostPass(POST.scene, POST.mat, null);
  POST.cur = cur ? 0 : 1;
  POST.hasPrev = true;
  POST.renders++;
}

// ------------------------------------------------------------------ ✨ 그래픽 12종 (뱀돌이 레싱 v8.5 이식)
export const GFX_KEYS = ['noise', 'normal', 'rough', 'ao', 'shadows', 'hdri', 'reflection', 'caustics', 'rim', 'volumetric', 'bloom', 'grade'];
export const GFX_META = [
  { key: 'noise', icon: '🌀', ko: '표면 얼룩', en: 'Albedo detail', short: '표면 얼룩' },
  { key: 'normal', icon: '📐', ko: '요철 노멀맵', en: 'Normal map', short: '노멀맵' },
  { key: 'rough', icon: '💧', ko: '거칠기 맵', en: 'Roughness map', short: '거칠기' },
  { key: 'ao', icon: '🌑', ko: '구석 그림자 AO', en: 'Ambient occlusion', short: 'AO' },
  { key: 'shadows', icon: '🕶️', ko: '실시간 그림자', en: 'Shadow map', short: '그림자' },
  { key: 'hdri', icon: '🌅', ko: '환경 반사 HDRI', en: 'Environment (PMREM)', short: 'HDRI' },
  { key: 'reflection', icon: '🪞', ko: '수면 반사', en: 'Planar reflection', short: '수면 반사' },
  { key: 'caustics', icon: '💠', ko: '물결 빛무늬', en: 'Caustics', short: '빛무늬' },
  { key: 'rim', icon: '✨', ko: '림라이트', en: 'Rim light', short: '림라이트' },
  { key: 'volumetric', icon: '🔦', ko: '빛줄기 안개', en: 'God rays · haze', short: '빛줄기' },
  { key: 'bloom', icon: '🌟', ko: '블룸 발광', en: 'Bloom', short: '블룸' },
  { key: 'grade', icon: '🎞️', ko: 'ACES·모션블러', en: 'Filmic + speed blur', short: 'ACES·블러' }
];
export const GFX_STEPS = [['bloom', 'reflection'], ['shadows', 'volumetric'], ['caustics', 'hdri']];
// v4.2 우주 인지형 자동 품질 계수 — 자동 품질 단계(level 0→3)에 맞춰 우주 재진입 연기 퍼프 밀도/생성률·스파크 수·플라즈마 후광·렌더러 pixelRatio 를 함께 낮춘다.
// (지구 씬 전용 효과만 끄던 v4.1 자동 조절을 우주 모드·재진입 구간까지 확장 · level 0 = 최고 품질)
export const GFX_SPACE_Q = [
  { puff: 1.00, trail: 1.00, spark: 1.00, halo: 1.00, dpr: 1.00 },
  { puff: 0.78, trail: 0.72, spark: 0.64, halo: 0.86, dpr: 1.00 },
  { puff: 0.54, trail: 0.46, spark: 0.38, halo: 0.66, dpr: 0.88 },
  { puff: 0.33, trail: 0.26, spark: 0.22, halo: 0.46, dpr: 0.75 }
];
export function gfxSpaceQ() { return GFX_SPACE_Q[clamp(GFX.level | 0, 0, GFX_SPACE_Q.length - 1)]; }
const GFX_STORE_KEY = 'skyscraper-diving-gfx-v1';

export function gfxAll(v) { const o = {}; for (let i = 0; i < GFX_KEYS.length; i++) o[GFX_KEYS[i]] = !!v; return o; }
export function gfxRecommended() {
  const heavy = Q.mobile || Q.software || Q.tier !== 'high';
  const o = gfxAll(true);
  if (heavy) { o.bloom = false; o.reflection = false; }
  return o;
}
export const GFX = { auto: true, base: gfxRecommended(), on: {}, dropped: {}, level: 0, savedAt: 0 };
export function gfxRecompute() {
  const on = {}, dropped = {};
  for (let i = 0; i < GFX_KEYS.length; i++) { const k = GFX_KEYS[i]; on[k] = !!GFX.base[k]; }
  for (let l = 0; l < GFX.level; l++) {
    const step = GFX_STEPS[l]; if (!step) continue;
    for (let j = 0; j < step.length; j++) { const k = step[j]; if (on[k]) { on[k] = false; dropped[k] = true; } }
  }
  GFX.on = on; GFX.dropped = dropped;
}
export function gfxSave() { try { localStorage.setItem(GFX_STORE_KEY, JSON.stringify({ v: 1, auto: GFX.auto, base: GFX.base })); GFX.savedAt = Date.now(); } catch (e) {} }
export function gfxLoad() {
  let d = null; try { d = JSON.parse(localStorage.getItem(GFX_STORE_KEY) || 'null'); } catch (e) {}
  const rec = gfxRecommended();
  GFX.auto = d && typeof d.auto === 'boolean' ? d.auto : true;
  GFX.base = {};
  for (let i = 0; i < GFX_KEYS.length; i++) { const k = GFX_KEYS[i]; GFX.base[k] = d && d.base && typeof d.base[k] === 'boolean' ? d.base[k] : rec[k]; }
  GFX.level = 0;
  gfxRecompute();
}

// 자동 품질 조절 (Adaptive Quality)
export const GFX_ADAPT = { emaMs: 16.7, fps: 60, dispMs: 16.7, dispFps: 60, hold: 0, recT: 0, cool: 0, warmup: 0, wasActive: false, simLock: false, events: [], lastEvent: null, T: [42, 32, 24], HOLD: 2.0, REC: 52, REC_HOLD: 5.0, COOL: 2.5, WARM: 1.5, EMA_TAU: 0.35 };
export function gfxResetAdapt() { const A = GFX_ADAPT; A.hold = 0; A.recT = 0; A.cool = 0; A.warmup = A.WARM; A.wasActive = false; A.emaMs = 16.7; }
export function gfxShortName(k) { for (let i = 0; i < GFX_META.length; i++) if (GFX_META[i].key === k) return GFX_META[i].short; return k; }
export function gfxSetAutoLevel(lv, ev, fps) {
  lv = clamp(lv | 0, 0, GFX_STEPS.length);
  const prev = GFX.on, prevLevel = GFX.level;
  GFX.level = lv;
  gfxRecompute();
  gfxApply();
  const changed = [];
  for (let i = 0; i < GFX_KEYS.length; i++) { const k = GFX_KEYS[i]; if (!!prev[k] !== !!GFX.on[k]) changed.push(k); }
  const q = gfxSpaceQ();
  const evt = { t: +(S.time || 0).toFixed(2), ev: ev, level: lv, fps: Math.round(fps || 0), changed: changed, spaceQ: { puff: q.puff, trail: q.trail, spark: q.spark, halo: q.halo, dpr: q.dpr } };
  GFX_ADAPT.events.push(evt); if (GFX_ADAPT.events.length > 40) GFX_ADAPT.events.shift();
  GFX_ADAPT.lastEvent = evt;
  if (changed.length) {
    const names = changed.map(gfxShortName);
    const txt = names.length <= 2 ? names.join(' · ') : (names.length + '개');
    gfxToast(ev === 'degrade' ? ('🪄 자동: 가볍게 조절했어요 · ' + txt + ' OFF') : ('🪄 자동: 그래픽을 되살렸어요 · ' + txt + ' ON'));
  } else if (ev === 'recover' && lv === 0) gfxToast('🪄 자동: 그래픽을 되살렸어요');
  else if (lv !== prevLevel) {
    // 지구 씬 전용 스위치는 이미 꺼져 있어도(모바일·저사양) 우주 연출 품질(퍼프·스파크·후광·pixelRatio)은 단계별로 바뀐다
    gfxToast(ev === 'degrade' ? ('🪄 자동: 우주 연출 Lv.' + lv + ' · 퍼프 ' + Math.round(q.puff * 100) + '%') : ('🪄 자동: 우주 연출 Lv.' + lv + ' 복원'));
  }
  return evt;
}
export function gfxAdaptStep(dt, active) {
  const A = GFX_ADAPT;
  if (!(dt > 0)) return;
  if (!GFX.auto) { A.hold = 0; A.recT = 0; A.cool = 0; A.warmup = A.WARM; A.wasActive = false; return; }
  if (!active) { A.hold = 0; A.recT = 0; A.warmup = A.WARM; A.wasActive = false; return; }
  if (!A.wasActive) { A.wasActive = true; A.warmup = A.WARM; A.hold = 0; A.recT = 0; A.emaMs = dt * 1000; }
  if (A.warmup > 0) { A.warmup -= dt; A.emaMs = dt * 1000; A.fps = 1000 / Math.max(1, A.emaMs); return; }
  const a = 1 - Math.exp(-dt / A.EMA_TAU);
  A.emaMs += (dt * 1000 - A.emaMs) * a;
  const fps = 1000 / Math.max(1, A.emaMs);
  A.fps = fps;
  if (A.cool > 0) { A.cool -= dt; A.hold = 0; A.recT = 0; return; }
  let target = 0;
  if (fps < A.T[2]) target = 3; else if (fps < A.T[1]) target = 2; else if (fps < A.T[0]) target = 1;
  if (target > GFX.level) {
    A.recT = 0; A.hold += dt;
    if (A.hold >= A.HOLD) {
      const lv = Math.max(target, GFX.level + 1);
      gfxSetAutoLevel(lv, 'degrade', fps);
      A.hold = 0; A.recT = 0; A.cool = A.COOL;
    }
    return;
  }
  A.hold = 0;
  if (GFX.level > 0) {
    if (fps >= A.REC) {
      A.recT += dt;
      if (A.recT >= A.REC_HOLD) { gfxSetAutoLevel(GFX.level - 1, 'recover', fps); A.recT = 0; A.hold = 0; A.cool = A.COOL; }
    } else A.recT = 0;
  }
}
export function gfxAdaptFeed(dt) {
  if (!(dt > 0)) return;
  if (!document.hidden && dt < 0.6) {
    const A = GFX_ADAPT;
    A.dispMs += (dt * 1000 - A.dispMs) * (1 - Math.exp(-dt / 0.45));
    A.dispFps = 1000 / Math.max(1, A.dispMs);
  }
  if (GFX_ADAPT.simLock) return;
  gfxAdaptStep(dt, !document.hidden && W3D.ok);
}
export function gfxSimFps(fps, seconds) {
  const dt = 1 / Math.max(1, fps);
  const n = Math.round(seconds * fps);
  for (let i = 0; i < n; i++) gfxAdaptStep(dt, true);
  const A = GFX_ADAPT;
  const q = gfxSpaceQ();
  return { level: GFX.level, fps: +A.fps.toFixed(1), hold: +A.hold.toFixed(2), recT: +A.recT.toFixed(2), cool: +A.cool.toFixed(2), warmup: +A.warmup.toFixed(2), dropped: Object.keys(GFX.dropped), on: Object.assign({}, GFX.on), spaceQ: { puff: q.puff, trail: q.trail, spark: q.spark, halo: q.halo, dpr: q.dpr }, events: A.events.slice(-8).map(e => ({ ev: e.ev, level: e.level, fps: e.fps, changed: e.changed })) };
}

// 스위치 적용
export function applyNormalMat(m) { const k = m.userData.nk || 0; const s = GFX.on.normal ? k : 0; if (m.normalScale) m.normalScale.set(s, s); }
export function applyEnvMat(m) { const base = m.userData.envBase || 0; m.envMapIntensity = GFX.on.hdri ? base * 1.35 : 0; }
export function applyShadowState() {
  const on = !!GFX.on.shadows;
  const I = S.dirI != null ? S.dirI : 3.0;
  if (RT.dirLight) { RT.dirLight.intensity = on ? I : 0; try { if (RT.dirLight.shadow) RT.dirLight.shadow.autoUpdate = on; } catch (e) {} }
  if (RT.dirLightNS) RT.dirLightNS.intensity = on ? 0 : I;
}
export function gfxApply() {
  if (!W3D.ok) { gfxSyncUI(); return; }
  try {
    const on = GFX.on;
    for (let i = 0; i < FX.normal.length; i++) applyNormalMat(FX.normal[i]);
    SHARED.uNoiseK.value = on.noise ? 1 : 0;
    SHARED.uRoughK.value = on.rough ? 1 : 0;
    for (let i = 0; i < FX.rough.length; i++) FX.rough[i].uFlatR.value = FX.rough[i].flatR;
    SHARED.uAO.value = on.ao ? 1 : 0;
    SHARED.uRimK.value = on.rim ? 1 : 0;
    for (let i = 0; i < FX.ao.length; i++) { const m = FX.ao[i]; if (m) m.visible = !!on.ao; }
    for (let i = 0; i < FX.env.length; i++) applyEnvMat(FX.env[i]);
    applyShadowState();
    if (RT.rimLight) RT.rimLight.intensity = on.rim ? 1.4 : 0;
    if (S.waterUni) {
      S.waterUni.uCaustics.value = on.caustics ? 0.55 : 0;
      S.waterUni.uReflK.value = (on.reflection && S.refl && S.refl.ok) ? 1 : 0;
    }
    if (POST.mat) POST.mat.uniforms.uBloomK.value = on.bloom ? 0.95 : 0;
    if (!on.grade) POST.hasPrev = false;
    // v4.2: 우주 연출 품질 계수에 맞춰 렌더러 pixelRatio 도 조절 (level 2=0.88 · level 3=0.75 · level 0 복귀 시 1.0)
    if (HOOKS && HOOKS.applyRenderScale) HOOKS.applyRenderScale();
  } catch (e) { if (!GFX._errOnce) { GFX._errOnce = true; console.warn('[sky] gfxApply', e && e.message); } }
  gfxSyncUI();
}

// UI
export const GFX_UI = { open: false, fpsAcc: 0, rows: {}, toastTimer: 0, built: false };
export function gfxToast(text) {
  const el = document.getElementById('gfxToast'); if (!el) return;
  el.textContent = text; el.classList.add('show');
  clearTimeout(GFX_UI.toastTimer);
  GFX_UI.toastTimer = setTimeout(() => el.classList.remove('show'), 2300);
}
export function gfxSyncUI() {
  try {
    const panel = document.getElementById('gfxPanel'); if (!panel) return;
    for (let i = 0; i < GFX_META.length; i++) {
      const m = GFX_META[i], row = GFX_UI.rows[m.key]; if (!row) continue;
      const on = !!GFX.on[m.key], dr = !!GFX.dropped[m.key];
      row.classList.toggle('on', on); row.classList.toggle('auto-off', dr);
      row.setAttribute('aria-checked', on ? 'true' : 'false');
      const en = row.querySelector('.gfx-en');
      if (en) en.textContent = dr ? ('자동 제외 · ' + m.en) : m.en;
    }
    const autoBtn = document.getElementById('gfxAutoToggle');
    if (autoBtn) { autoBtn.classList.toggle('on', GFX.auto); autoBtn.setAttribute('aria-checked', GFX.auto ? 'true' : 'false'); }
    const qs = panel.querySelectorAll('[data-gfx-quick]');
    for (let i = 0; i < qs.length; i++) qs[i].classList.toggle('active', qs[i].getAttribute('data-gfx-quick') === 'auto' && GFX.auto);
    const st = document.getElementById('gfxAutoState');
    if (st) {
      const nDrop = Object.keys(GFX.dropped).length;
      st.textContent = !GFX.auto ? '수동 고정' : (nDrop ? ('자동 조절됨 · ' + nDrop + '개 OFF') : '자동 ON');
      st.classList.toggle('reduced', GFX.auto && nDrop > 0);
      st.classList.toggle('manual', !GFX.auto);
    }
  } catch (e) {}
}
export function gfxFpsTick(dt) {
  if (!GFX_UI.open) return;
  GFX_UI.fpsAcc += dt;
  if (GFX_UI.fpsAcc < 0.25) return;
  GFX_UI.fpsAcc = 0;
  const fpsEl = document.getElementById('gfxFps');
  if (fpsEl) fpsEl.textContent = String(Math.round(clamp(GFX_ADAPT.dispFps || 0, 0, 120)));
  gfxSyncUI();
}
export function gfxOpenPanel() {
  const panel = document.getElementById('gfxPanel'); if (!panel) return;
  GFX_UI.open = true; panel.classList.remove('hide'); panel.setAttribute('aria-hidden', 'false');
  const btns = document.querySelectorAll('#btnGfx'); for (let i = 0; i < btns.length; i++) { btns[i].classList.add('open'); btns[i].setAttribute('aria-expanded', 'true'); }
  gfxSyncUI();
  const fpsEl = document.getElementById('gfxFps'); if (fpsEl) fpsEl.textContent = String(Math.round(clamp(GFX_ADAPT.dispFps || 0, 0, 120)));
}
export function gfxClosePanel() {
  const panel = document.getElementById('gfxPanel'); if (!panel) return;
  GFX_UI.open = false; panel.classList.add('hide'); panel.setAttribute('aria-hidden', 'true');
  const btns = document.querySelectorAll('#btnGfx'); for (let i = 0; i < btns.length; i++) { btns[i].classList.remove('open'); btns[i].setAttribute('aria-expanded', 'false'); }
}
export function gfxTogglePanel() { if (GFX_UI.open) gfxClosePanel(); else gfxOpenPanel(); }
export function gfxUserToggle(key) {
  if (GFX_KEYS.indexOf(key) < 0) return;
  const wasAuto = GFX.auto;
  if (GFX.auto) { GFX.base = Object.assign({}, GFX.on); GFX.auto = false; GFX.level = 0; }
  GFX.base[key] = !GFX.base[key];
  gfxRecompute(); gfxApply(); gfxSave(); gfxResetAdapt();
  if (wasAuto) gfxToast('수동 설정으로 고정했어요 · 되돌리려면 [자동]');
}
export function gfxQuick(kind) {
  if (kind === 'auto') { GFX.auto = true; GFX.level = 0; GFX.base = gfxRecommended(); gfxRecompute(); gfxApply(); gfxSave(); gfxResetAdapt(); gfxToast('🪄 자동 품질 조절 · 권장 설정에서 시작해요'); return; }
  const preset = kind === 'all' ? gfxAll(true) : kind === 'none' ? gfxAll(false) : gfxRecommended();
  GFX.auto = false; GFX.level = 0; GFX.base = preset;
  gfxRecompute(); gfxApply(); gfxSave(); gfxResetAdapt();
}
export function gfxToggleAuto() {
  if (GFX.auto) {
    GFX.base = Object.assign({}, GFX.on); GFX.auto = false; GFX.level = 0;
    gfxRecompute(); gfxApply(); gfxSave(); gfxResetAdapt();
    gfxToast('자동 품질 조절을 껐어요 · 지금 화면으로 고정');
  } else {
    GFX.auto = true; GFX.level = 0;
    gfxRecompute(); gfxApply(); gfxSave(); gfxResetAdapt();
    gfxToast('🪄 자동 품질 조절을 켰어요');
  }
}
export function gfxSetDirect(key, on) {
  if (GFX_KEYS.indexOf(key) < 0) return;
  if (GFX.auto) { GFX.base = Object.assign({}, GFX.on); GFX.auto = false; GFX.level = 0; }
  GFX.base[key] = !!on;
  gfxRecompute(); gfxApply(); gfxSave();
}
export function gfxInitUI() {
  if (GFX_UI.built) return; GFX_UI.built = true;
  try {
    const grid = document.getElementById('gfxGrid');
    if (grid) {
      for (let i = 0; i < GFX_META.length; i++) {
        const m = GFX_META[i];
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'gfx-row'; b.dataset.key = m.key; b.setAttribute('role', 'switch');
        b.innerHTML = '<span class="gfx-ic">' + m.icon + '</span><span class="gfx-txt"><b>' + m.ko + '</b><i class="gfx-en">' + m.en + '</i></span><span class="gfx-sw"><i></i></span>';
        b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); gfxUserToggle(m.key); try { b.blur(); } catch (err) {} });
        grid.appendChild(b); GFX_UI.rows[m.key] = b;
      }
    }
    const panel = document.getElementById('gfxPanel');
    if (panel) {
      panel.addEventListener('pointerdown', (e) => e.stopPropagation());
      panel.addEventListener('click', (e) => e.stopPropagation());
      panel.addEventListener('keydown', (e) => { if (e.code === 'Escape') gfxClosePanel(); e.stopPropagation(); });
      const qs = panel.querySelectorAll('[data-gfx-quick]');
      for (let i = 0; i < qs.length; i++) qs[i].addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); gfxQuick(qs[i].getAttribute('data-gfx-quick')); try { qs[i].blur(); } catch (err) {} });
      const cb = document.getElementById('gfxClose');
      if (cb) cb.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); gfxClosePanel(); });
      const at = document.getElementById('gfxAutoToggle');
      if (at) at.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); gfxToggleAuto(); try { at.blur(); } catch (err) {} });
    }
    const openers = document.querySelectorAll('#btnGfx');
    for (let i = 0; i < openers.length; i++) {
      openers[i].addEventListener('pointerdown', (e) => e.stopPropagation());
      openers[i].addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); gfxTogglePanel(); try { openers[i].blur(); } catch (err) {} });
    }
  } catch (e) { console.warn('[sky] gfx ui', e && e.message); }
}

export function gfxInfo() {
  const info = {
    ok: W3D.ok, style: W3D.style, height: W3D.worldH, under: !!W3D.under, ctxLost: !!W3D.lost, ctxRestored: W3D.restored || 0, software: !!Q.software, tier: Q.tier,
    auto: GFX.auto, level: GFX.level, base: Object.assign({}, GFX.base), on: Object.assign({}, GFX.on), dropped: Object.keys(GFX.dropped),
    spaceQ: Object.assign({}, gfxSpaceQ()), spaceQTable: GFX_SPACE_Q.map(q => Object.assign({}, q)),
    adapt: { fps: +(GFX_ADAPT.fps || 0).toFixed(1), dispFps: +(GFX_ADAPT.dispFps || 0).toFixed(1), hold: +GFX_ADAPT.hold.toFixed(2), recT: +GFX_ADAPT.recT.toFixed(2), cool: +GFX_ADAPT.cool.toFixed(2), warmup: +GFX_ADAPT.warmup.toFixed(2), events: GFX_ADAPT.events.slice(-8) },
    render: {}
  };
  if (W3D.ok) {
    info.render = {
      noiseK: SHARED.uNoiseK.value, roughK: SHARED.uRoughK.value, aoK: SHARED.uAO.value, rimK: SHARED.uRimK.value,
      normalCount: FX.normal.length, normalSample: FX.normal.length ? +FX.normal[0].normalScale.x.toFixed(2) : null,
      envCount: FX.env.length, envSample: FX.env.length ? +FX.env[0].envMapIntensity.toFixed(3) : null,
      shadowI: +RT.dirLight.intensity.toFixed(2), noShadowI: +RT.dirLightNS.intensity.toFixed(2), shadowAuto: !!(RT.dirLight.shadow && RT.dirLight.shadow.autoUpdate),
      aoVisible: FX.ao.filter(m => m.visible).length, aoTotal: FX.ao.length,
      reflK: +S.waterUni.uReflK.value.toFixed(2), reflPasses: S.refl ? S.refl.passes : 0, reflSize: S.refl ? S.refl.size : 0, reflOk: !!(S.refl && S.refl.ok),
      caustics: +S.waterUni.uCaustics.value.toFixed(2),
      fogDensity: +RT.scene.fog.density.toFixed(5), raysVisible: !!(S.urayGroup && S.urayGroup.visible), shaftsVisible: !!(S.shaftGroup && S.shaftGroup.visible), motesVisible: !!(S.motes && S.motes.visible),
      bloomK: POST.mat ? +POST.mat.uniforms.uBloomK.value.toFixed(2) : 0, bloomRenders: POST.bloomRenders, postRenders: POST.renders,
      motionK: +POST.motionK.toFixed(3), grade: !!GFX.on.grade, postActive: !!POST.lastActive, postW: POST.w, postH: POST.h,
      envZone: S.envZone, uiOpen: GFX_UI.open, fps: +(GFX_ADAPT.dispFps || 0).toFixed(1),
      pixelRatio: (RT.renderer && RT.renderer.getPixelRatio) ? +RT.renderer.getPixelRatio().toFixed(3) : null
    };
  }
  return info;
}

// 모션블러 세기 (속도 연동)
export function gfxFrame(rawDt) {
  let target = 0;
  const gameRef = S.gameRef;
  if (gameRef && gameRef.state === 'diving' && GFX.on.grade) {
    const spd = Math.abs(gameRef.diver.vy);
    target = clamp((spd - 10) / 72, 0, 1) * 0.98;
  }
  POST.motionK += (target - POST.motionK) * (1 - Math.exp(-5.0 * rawDt));
  if (POST.motionK < 0.002) POST.motionK = 0;
  POST.feedbackK = clamp(POST.motionK * 0.42, 0, 0.42);
  if (!GFX.on.grade) POST.hasPrev = false;
  gfxFpsTick(rawDt);
}
