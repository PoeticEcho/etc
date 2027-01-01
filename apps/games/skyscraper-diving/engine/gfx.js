/* ============================================================================
   스카이스크래퍼 다이빙 v5.0 — gfx.js
   리니어 HalfFloat 파이프라인 · 플레이너 리플렉션(경사 클립) · 절반 해상도 SSAO
   · 깊이 기반 볼류메트릭 연무 · HDR 이미시브 블룸 · ACES 필믹 단일 출력 패스
   (로그 언샤프 마스크 + 약한 S커브 + sRGB + 1/255 디더) · ✨ 그래픽 12종 스위치 · FPS 자동 품질
   ============================================================================ */
import { clamp, lerp, smoothstep } from './constants.js';
import { S, FX, SHARED, W3D, Q, RT, CAM, HOOKS } from './state.js';

// ------------------------------------------------------------------ 평면 반사 (미러 패스 · Reflector 방식 경사 클립)
export function initReflection() {
  const renderer = RT.renderer;
  const R = { ok: false, rt: null, cam: new THREE.PerspectiveCamera(), mat: new THREE.Matrix4(), clipBias: 0.003, size: 1024, w: 0, h: 0, half: false, passes: 0 };
  try {
    const gl = renderer.getContext();
    R.half = renderer.capabilities.isWebGL2 && !!gl.getExtension('EXT_color_buffer_float');
    // v5.0: 해상도 — 데스크톱 고품질 1024(가로) · 모바일 512 · 그 외 640 (자동 품질 단계에서도 완화)
    const high = Q.tier === 'high' && !Q.mobile && !Q.software;
    R.size = high ? 1024 : (Q.mobile ? 512 : 640);
    R.ok = true;
  } catch (e) { console.warn('[sky] reflection init', e && e.message); R.ok = false; }
  S.refl = R;
  if (R.ok) { if (S.waterUni) S.waterUni.uReflMatrix.value = R.mat; reflEnsure(); }
}

export function reflEnsure() {
  const R = S.refl, renderer = RT.renderer;
  if (!R || !R.ok || !renderer) return;
  if (!RT._dbSize) RT._dbSize = new THREE.Vector2();
  renderer.getDrawingBufferSize(RT._dbSize);
  const aspect = RT._dbSize.x / Math.max(1, RT._dbSize.y);
  // 자동 품질 level 2+ 에서는 가로 해상도를 한 단계 낮춰 발열 보호
  const lv = (GFX && GFX.level) ? GFX.level : 0;
  let w = R.size;
  if (lv >= 2) w = Math.max(256, Math.round(R.size * 0.6));
  const h = Math.max(128, Math.min(1024, Math.round(w / Math.max(0.3, aspect))));
  if (R.rt && R.w === w && R.h === h) return;
  if (R.rt) { try { R.rt.dispose(); } catch (e) {} }
  R.w = w; R.h = h;
  R.rt = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: R.half ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: true, stencilBuffer: false });
  R.rt.texture.generateMipmaps = false;
  if (S.waterUni) S.waterUni.tRefl.value = R.rt.texture;
}

let _rDir = null, _rLook = null, _rSkyP = null;
const _rv = {};
export function initReflectVecs() {
  _rDir = new THREE.Vector3(); _rLook = new THREE.Vector3(); _rSkyP = new THREE.Vector3();
  _rv.camPos = new THREE.Vector3(); _rv.view = new THREE.Vector3(); _rv.target = new THREE.Vector3();
  _rv.look = new THREE.Vector3(); _rv.rot = new THREE.Matrix4(); _rv.normal = new THREE.Vector3();
  _rv.plane = new THREE.Plane(); _rv.clip = new THREE.Vector4(); _rv.q = new THREE.Vector4(); _rv.point = new THREE.Vector3();
}

export function reflectPass() {
  const R = S.refl, renderer = RT.renderer, camera = RT.camera, scene = RT.scene;
  const waterMesh = RT.waterMesh, skyMesh = RT.skyMesh;
  if (!R || !R.ok || !waterMesh || !_rv.view) return;
  reflEnsure();
  const mc = R.cam;
  camera.updateMatrixWorld();
  _rv.camPos.setFromMatrixPosition(camera.matrixWorld);
  _rv.normal.set(0, 1, 0); _rv.point.set(0, 0, 0);
  _rv.view.subVectors(_rv.point, _rv.camPos);
  if (_rv.view.dot(_rv.normal) > 0) return;        // 카메라가 수면 아래 → 반사 없음
  _rv.view.reflect(_rv.normal).negate(); _rv.view.add(_rv.point);
  _rv.rot.extractRotation(camera.matrixWorld);
  _rv.look.set(0, 0, -1).applyMatrix4(_rv.rot).add(_rv.camPos);
  _rv.target.subVectors(_rv.point, _rv.look); _rv.target.reflect(_rv.normal).negate(); _rv.target.add(_rv.point);
  mc.position.copy(_rv.view);
  mc.up.set(0, 1, 0).applyMatrix4(_rv.rot).reflect(_rv.normal);
  mc.lookAt(_rv.target);
  mc.near = camera.near; mc.far = camera.far;
  mc.updateMatrixWorld();
  mc.projectionMatrix.copy(camera.projectionMatrix);
  // 텍스처 행렬 (월드 → 반사 RT UV)
  R.mat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  R.mat.multiply(mc.projectionMatrix); R.mat.multiply(mc.matrixWorldInverse);
  // 경사 클립 평면 (three Reflector 의 clipBias 0.003 방식) — 수면 아래 지오메트리(풀바닥·잠긴 벽·수중 다이버·러버덕)가
  //   거울상에 잘못 비치지 않도록 미러 카메라의 근평면을 수면에 맞춘다 (재질 재컴파일 없음).
  if (!R.noClip) {
  _rv.plane.setFromNormalAndCoplanarPoint(_rv.normal, _rv.point);
  _rv.plane.applyMatrix4(mc.matrixWorldInverse);
  _rv.clip.set(_rv.plane.normal.x, _rv.plane.normal.y, _rv.plane.normal.z, _rv.plane.constant);
  const pm = mc.projectionMatrix;
  _rv.q.x = (Math.sign(_rv.clip.x) + pm.elements[8]) / pm.elements[0];
  _rv.q.y = (Math.sign(_rv.clip.y) + pm.elements[9]) / pm.elements[5];
  _rv.q.z = -1.0;
  _rv.q.w = (1.0 + pm.elements[10]) / pm.elements[14];
  _rv.clip.multiplyScalar(2.0 / _rv.clip.dot(_rv.q));
  pm.elements[2] = _rv.clip.x;
  pm.elements[6] = _rv.clip.y;
  pm.elements[10] = _rv.clip.z + 1.0 - R.clipBias;
  pm.elements[14] = _rv.clip.w;
  mc.projectionMatrixInverse.copy(pm).invert();
  }

  // 미러 패스에서 숨길 것들: 물면 · 카메라 자식(빛줄기·안개) · 수중 연출 · 공기 스트릭
  const hide = [waterMesh, S.shaftGroup, S.urayGroup, S.airGroup];
  if (S.lmUi) for (let i = 0; i < S.lmUi.length; i++) { hide.push(S.lmUi[i].sprite, S.lmUi[i].line); }   // 랜드마크 이름표는 거울상에서 제외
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

// ------------------------------------------------------------------ v5.0 후처리 파라미터
// 최종 출력 패스에서 딱 1회: 로그 언샤프(0.45) → ACES 필믹(exposure ~0.95) → 약한 S커브(22%) → sRGB → 1/255 디더
export const POST_CFG = {
  exposure: 0.95, unsharp: 0.45, scurve: 0.22, dither: 1 / 255,
  bloomThreshold: 3.2, bloomStrength: 0.62,
  ssaoRadius: 1.3, ssaoDistK: 0.045, ssaoBias: 0.03, ssaoStrength: 0.62, ssaoPower: 3.0,
  hazeDensity: 0.00030, hazeScale: 170
};

export const POST = {
  ready: false, w: 0, h: 0, cur: 0, rtA: null, rtB: null, bw: 0, bh: 0, qw: 0, qh: 0,
  rtBright: null, rtBlurA: null, rtBlurB: null, rtBloom2A: null, rtBloom2B: null,
  rtAO: null, rtAOB: null,
  scene: null, cam: null, mat: null, brightMat: null, blurMat: null, ssaoMat: null, aoBlurMat: null, downsampleMat: null,
  motionK: 0, feedbackK: 0, hasPrev: false, half: false,
  renders: 0, bloomRenders: 0, ssaoRenders: 0, lastActive: false, needResize: true,
  gradeTop: null, gradeBot: null, gradeOp: 0.08,
  cfg: POST_CFG,
  ssao: { on: false, scale: 0.5, samples: 16, blurTaps: 9, w: 0, h: 0, passes: 0, full: true },
  haze: { on: false, density: POST_CFG.hazeDensity, scale: POST_CFG.hazeScale, col: null, sunCol: null, sunDir: null, passes: 0 },
  refl: { w: 0, h: 0, clip: 0.003 }
};

function makeRT(w, h, withDepth) {
  const rt = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: POST.half ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: true, stencilBuffer: false });
  rt.texture.generateMipmaps = false;
  if (withDepth) {
    try {
      const dt = new THREE.DepthTexture(w, h);
      dt.type = THREE.UnsignedIntType; dt.format = THREE.DepthFormat;
      dt.minFilter = THREE.NearestFilter; dt.magFilter = THREE.NearestFilter; dt.generateMipmaps = false;
      rt.depthTexture = dt;
    } catch (e) { console.warn('[sky] depth texture', e && e.message); }
  }
  return rt;
}

export function initPost() {
  const renderer = RT.renderer;
  try {
    const gl = renderer.getContext();
    POST.half = renderer.capabilities.isWebGL2 && !!gl.getExtension('EXT_color_buffer_float');
    // 품질 티어: 고사양 데스크톱 = 절반 해상도 SSAO 16샘플 · 그 외(모바일/저사양) = lite(0.34배율 8샘플) 자동 완화
    const full = (Q.tier === 'high' && !Q.mobile && !Q.software);
    POST.ssao.full = full;
    POST.ssao.scale = full ? 0.5 : 0.34;
    POST.ssao.samples = full ? 16 : 8;
    POST.ssao.blurTaps = full ? 9 : 5;
    POST.ssao.power = full ? 3.2 : 2.8;
    POST.haze.col = new THREE.Color(0.7, 0.82, 0.95);
    POST.haze.sunCol = new THREE.Color(1.0, 0.9, 0.7);
    POST.haze.sunDir = new THREE.Vector3(-0.36, 0.82, 0.45).normalize();

    const vs = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

    // ---------- 최종 출력 셰이더: 모션블러/피드백 + AO + 볼류메트릭 연무 + HDR 블룸 + 언샤프 + ACES + S커브 + 등급 + sRGB + 디더
    const fs = `varying vec2 vUv;
      uniform sampler2D tCur, tPrev, tBloom, tBloom2, tDepth, tAO;
      uniform vec2 uRes, uTexel;
      uniform float uExposure, uMotionK, uFeedback, uHasPrev, uGrade, uBloomK, uTime, uGradeOp, uSharp, uSCurve, uDither;
      uniform float uAOOn, uAOPow, uHazeOn, uHazeDensity, uHazeScale;
      uniform vec3 uGradeTop, uGradeBot, uHazeCol, uHazeSunCol, uSunDirW;
      uniform mat4 uProjInv, uCamWorld;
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
      vec3 san(vec3 c){ vec3 r = vec3(0.0); if (c.r >= 0.0 && c.r < 48.0) r.r = c.r; if (c.g >= 0.0 && c.g < 48.0) r.g = c.g; if (c.b >= 0.0 && c.b < 48.0) r.b = c.b; return r; }
      void main(){
        vec2 uv = vUv;
        vec3 lin;
        if (uMotionK > 0.001) {
          vec2 dir = uv - vec2(0.5, 0.5);
          float rad = length(dir * vec2(uRes.x / uRes.y, 1.0));
          float edge = smoothstep(0.06, 0.72, rad);
          float k = uMotionK * 0.10 * edge;
          vec3 sum = vec3(0.0); float wsum = 0.0;
          for (int i = 0; i < 7; i++) {
            float f = float(i) / 6.0; float tt = (f - 0.5) * 2.0; float w = 1.0 - 0.6 * abs(tt);
            vec2 suv = clamp(uv + dir * (k * tt), vec2(0.002), vec2(0.998));
            sum += san(texture2D(tCur, suv).rgb) * w; wsum += w;
          }
          lin = sum / wsum;
          if (uFeedback > 0.001 && uHasPrev > 0.5) {
            vec3 pv = san(texture2D(tPrev, uv).rgb);
            float fb = uFeedback * edge;
            lin = mix(lin, mix(lin, pv, 0.75), fb);
          }
        } else lin = san(texture2D(tCur, uv).rgb);

        // ---- 절반 해상도 SSAO (분리형 블러 결과) — pow(ao, ~2.8~3.2) 접촉감
        if (uAOOn > 0.5) {
          float ao = clamp(texture2D(tAO, uv).r, 0.0, 1.0);
          lin *= mix(1.0, pow(ao, uAOPow), uAOOn);
        }

        // ---- 깊이 기반 볼류메트릭 연무 (높이 지수 감쇠 + 태양 산란 — 옅게!)
        if (uHazeOn > 0.5) {
          float d = texture2D(tDepth, uv).x;
          if (d < 0.99999) {
            vec4 vp = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
            vec3 vpos = vp.xyz / vp.w;
            vec3 wpos = (uCamWorld * vec4(vpos, 1.0)).xyz;
            vec3 rd = wpos - cameraPosition; float dist = length(rd); rd /= max(dist, 1e-4);
            float dy = rd.y * dist;
            float e0 = exp(-max(cameraPosition.y, -30.0) / uHazeScale);
            float e1 = exp(-max(wpos.y, -30.0) / uHazeScale);
            float integ = abs(dy) > 0.01 ? (uHazeScale * dist / dy) * (e0 - e1) : dist * e0;
            integ = max(integ, 0.0);
            float T = exp(-uHazeDensity * integ);
            float sunAmt = pow(max(dot(rd, uSunDirW), 0.0), 5.0);
            vec3 hc = mix(uHazeCol, uHazeSunCol, clamp(0.08 + 0.55 * sunAmt, 0.0, 0.8));
            lin = lin * T + hc * (1.0 - T);
          }
        }

        // ---- HDR 이미시브 블룸 (톤 매핑 이전, 높은 임계값)
        if (uBloomK > 0.001) {
          vec3 b1 = min(san(texture2D(tBloom, uv).rgb), vec3(24.0));
          vec3 b2 = min(san(texture2D(tBloom2, uv).rgb), vec3(24.0));
          lin += (b1 * 0.58 + b2 * 0.42) * uBloomK;
        }

        // ---- 로그 공간 4탭 언샤프 마스크 (톤 매핑 직전 · 0.45)
        if (uSharp > 0.001) {
          vec3 lc = log2(max(lin, vec3(1e-4)));
          vec3 nb = log2(max(san(texture2D(tCur, uv + vec2(uTexel.x, 0.0)).rgb), vec3(1e-4)))
                  + log2(max(san(texture2D(tCur, uv - vec2(uTexel.x, 0.0)).rgb), vec3(1e-4)))
                  + log2(max(san(texture2D(tCur, uv + vec2(0.0, uTexel.y)).rgb), vec3(1e-4)))
                  + log2(max(san(texture2D(tCur, uv - vec2(0.0, uTexel.y)).rgb), vec3(1e-4)));
          nb *= 0.25;
          lin = exp2(clamp(lc + (lc - nb) * uSharp, -12.0, 6.5));
        }

        // ---- ACES 필믹 톤 매핑 (파이프라인 전체에서 딱 1회)
        vec3 tm = ACES(lin);
        // ---- 약한 S커브 22% (그림자 미세하게 눌러 영화적 대비)
        tm = mix(tm, tm * tm * (3.0 - 2.0 * tm), uSCurve);
        // ---- sRGB 변환 (딱 1회)
        vec3 s = SRGB(tm);
        if (uGrade > 0.5) {
          s = clamp((s - 0.5) * 1.07 + 0.5, 0.0, 1.0);
          float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
          s = clamp(mix(vec3(l), s, 1.14), 0.0, 1.0);
          vec3 tint = mix(uGradeBot, uGradeTop, 1.0 - smoothstep(0.04, 0.66, uv.y));
          s = mix(s, SoftLight(s, tint), clamp(uGradeOp * 2.0, 0.0, 0.5));
          vec2 q = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
          float vig = 1.0 - smoothstep(0.30, 1.02, length(q) * 1.12);
          s *= mix(0.90, 1.0, vig);
          float g = fract(sin(dot(uv * uRes + vec2(uTime * 37.0, uTime * 19.0), vec2(12.9898, 78.233))) * 43758.5453);
          s += (g - 0.5) * 0.010;
        }
        // ---- 1/255 디더 (하늘 그라디언트 밴딩 제거 · 항상)
        float dh = fract(sin(dot(uv * uRes + vec2(11.7, 3.3), vec2(12.9898, 78.233))) * 43758.5453);
        s += (dh - 0.5) * uDither;
        gl_FragColor = vec4(clamp(s, 0.0, 1.0), 1.0);
      }`;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        tCur: { value: null }, tPrev: { value: null }, tBloom: { value: null }, tBloom2: { value: null }, tDepth: { value: null }, tAO: { value: null },
        uRes: { value: new THREE.Vector2(1, 1) }, uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
        uExposure: { value: POST_CFG.exposure }, uMotionK: { value: 0 }, uFeedback: { value: 0 }, uHasPrev: { value: 0 },
        uGrade: { value: 1 }, uBloomK: { value: 0 }, uTime: { value: 0 }, uGradeOp: { value: 0.08 },
        uSharp: { value: POST_CFG.unsharp }, uSCurve: { value: POST_CFG.scurve }, uDither: { value: POST_CFG.dither },
        uAOOn: { value: 0 }, uAOPow: { value: POST.ssao.power },
        uHazeOn: { value: 0 }, uHazeDensity: { value: 0 }, uHazeScale: { value: POST_CFG.hazeScale },
        uGradeTop: { value: new THREE.Vector3(1, 1, 1) }, uGradeBot: { value: new THREE.Vector3(0.4, 0.6, 1.0) },
        uHazeCol: { value: new THREE.Vector3(0.7, 0.82, 0.95) }, uHazeSunCol: { value: new THREE.Vector3(1.0, 0.9, 0.7) },
        uSunDirW: { value: new THREE.Vector3(-0.36, 0.82, 0.45) },
        uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }
      },
      vertexShader: vs, fragmentShader: fs, depthTest: false, depthWrite: false, toneMapped: false
    });

    // ---------- HDR 블룸 브라이트 패스 (높은 임계값 3.2 + 소프트 니)
    const brightMat = new THREE.ShaderMaterial({
      uniforms: { tCur: { value: null }, uThresh: { value: POST_CFG.bloomThreshold }, uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) } },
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
          float knee = uThresh * 0.5;
          float soft = clamp(l - uThresh + knee, 0.0, 2.0 * knee);
          soft = soft * soft / max(4.0 * knee, 1e-4);
          float k = max(soft, l - uThresh) / max(l, 1e-4);
          gl_FragColor = vec4(min(c, vec3(30.0)) * k, 1.0);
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
    // 2단계 블룸 다운샘플(쿼터 해상도로 넓게 퍼지는 후광 — radius 0.4 느낌)
    const downsampleMat = new THREE.ShaderMaterial({
      uniforms: { tCur: { value: null }, uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) } },
      vertexShader: vs,
      fragmentShader: `varying vec2 vUv; uniform sampler2D tCur; uniform vec2 uTexel;
        void main(){ vec3 c = texture2D(tCur, vUv + uTexel * vec2(1.0, 1.0)).rgb + texture2D(tCur, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tCur, vUv + uTexel * vec2(1.0, -1.0)).rgb + texture2D(tCur, vUv + uTexel * vec2(-1.0, -1.0)).rgb; gl_FragColor = vec4(c * 0.25, 1.0); }`,
      depthTest: false, depthWrite: false, toneMapped: false
    });

    // ---------- 절반 해상도 SSAO (DepthTexture 기반 · 노멀은 이웃 깊이 차이로 재구성 · 인터리브드 그라디언트 노이즈)
    const NS = POST.ssao.samples;
    const ssaoMat = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: null }, uDepthTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
        uProjInv: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() },
        uRadius: { value: POST_CFG.ssaoRadius }, uDistK: { value: POST_CFG.ssaoDistK }, uBias: { value: POST_CFG.ssaoBias }, uStrength: { value: POST_CFG.ssaoStrength }
      },
      vertexShader: vs,
      fragmentShader: `varying vec2 vUv;
        uniform sampler2D tDepth; uniform vec2 uDepthTexel; uniform mat4 uProjInv, uProj;
        uniform float uRadius, uDistK, uBias, uStrength;
        const int NS = ${NS};
        vec3 viewPos(vec2 uv, float d){
          vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
          vec4 v = uProjInv * ndc; return v.xyz / v.w;
        }
        void main(){
          float d0 = texture2D(tDepth, vUv).x;
          if (d0 >= 0.99999) { gl_FragColor = vec4(1.0); return; }
          vec3 p = viewPos(vUv, d0);
          vec3 pR = viewPos(vUv + vec2(uDepthTexel.x, 0.0), texture2D(tDepth, vUv + vec2(uDepthTexel.x, 0.0)).x);
          vec3 pL = viewPos(vUv - vec2(uDepthTexel.x, 0.0), texture2D(tDepth, vUv - vec2(uDepthTexel.x, 0.0)).x);
          vec3 pT = viewPos(vUv + vec2(0.0, uDepthTexel.y), texture2D(tDepth, vUv + vec2(0.0, uDepthTexel.y)).x);
          vec3 pB = viewPos(vUv - vec2(0.0, uDepthTexel.y), texture2D(tDepth, vUv - vec2(0.0, uDepthTexel.y)).x);
          vec3 N = normalize(cross(pR - pL, pT - pB));
          if (dot(N, -p) < 0.0) N = -N;
          vec3 up = abs(N.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
          vec3 T = normalize(cross(up, N)); vec3 B = cross(N, T);
          float rnd = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float a0 = rnd * 6.2831853;
          float radius = uRadius + abs(p.z) * uDistK;
          float occ = 0.0;
          for (int i = 0; i < NS; i++) {
            float fi = (float(i) + 0.5) / float(NS);
            float ang = a0 + float(i) * 2.39996323;
            float z = fi;
            float r = sqrt(max(1.0 - z * z, 0.0)) * fi;
            float sc = 0.15 + 0.85 * fi;
            vec3 k = vec3(cos(ang) * r, sin(ang) * r, z) * sc;
            vec3 sp = p + (T * k.x + B * k.y + N * k.z) * radius;
            vec4 off = uProj * vec4(sp, 1.0); off.xyz /= off.w; off.xy = off.xy * 0.5 + 0.5;
            if (off.x < 0.001 || off.x > 0.999 || off.y < 0.001 || off.y > 0.999) continue;
            float sd = texture2D(tDepth, off.xy).x;
            if (sd >= 0.99999) continue;
            vec3 spv = viewPos(off.xy, sd);
            float rangeCheck = smoothstep(0.0, 1.0, radius / max(abs(p.z - spv.z), 1e-4));
            occ += (spv.z >= sp.z + uBias ? 1.0 : 0.0) * rangeCheck;
          }
          float ao = 1.0 - (occ / float(NS)) * uStrength;
          gl_FragColor = vec4(vec3(clamp(ao, 0.0, 1.0)), 1.0);
        }`,
      depthTest: false, depthWrite: false, toneMapped: false
    });
    const BT = POST.ssao.blurTaps;
    const aoBlurMat = new THREE.ShaderMaterial({
      uniforms: { tCur: { value: null }, uDir: { value: new THREE.Vector2(1 / 512, 0) } },
      vertexShader: vs,
      fragmentShader: `varying vec2 vUv; uniform sampler2D tCur; uniform vec2 uDir;
        void main(){ float s = 0.0, w = 0.0;
          for (int i = -${(BT - 1) / 2}; i <= ${(BT - 1) / 2}; i++) { float ww = 1.0 - abs(float(i)) / ${((BT - 1) / 2 + 1)}.0; s += texture2D(tCur, vUv + uDir * float(i)).r * ww; w += ww; }
          gl_FragColor = vec4(vec3(s / w), 1.0); }`,
      depthTest: false, depthWrite: false, toneMapped: false
    });

    const sc = new THREE.Scene();
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    sc.add(quad);
    POST.mat = mat; POST.brightMat = brightMat; POST.blurMat = blurMat; POST.downsampleMat = downsampleMat;
    POST.ssaoMat = ssaoMat; POST.aoBlurMat = aoBlurMat;
    POST.scene = sc; POST.cam = cam;
    POST.bloomScene = new THREE.Scene();
    POST.bloomQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), brightMat);
    POST.bloomQuad.frustumCulled = false;
    POST.bloomScene.add(POST.bloomQuad);
    POST.ready = true;
  } catch (e) { console.warn('[sky] post init', e && e.message); POST.ready = false; if (RT.renderer) { try { RT.renderer.toneMapping = THREE.ACESFilmicToneMapping; } catch (err) {} } }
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
  for (const k of ['rtA', 'rtB', 'rtBright', 'rtBlurA', 'rtBlurB', 'rtBloom2A', 'rtBloom2B', 'rtAO', 'rtAOB']) { if (POST[k]) { try { POST[k].dispose(); } catch (e) {} } }
  POST.rtA = makeRT(w, h, true); POST.rtB = makeRT(w, h, true);
  const bw = Math.max(2, Math.round(w / 2)), bh = Math.max(2, Math.round(h / 2));
  POST.bw = bw; POST.bh = bh;
  POST.rtBright = makeRT(bw, bh, false); POST.rtBlurA = makeRT(bw, bh, false); POST.rtBlurB = makeRT(bw, bh, false);
  const qw = Math.max(2, Math.round(w / 4)), qh = Math.max(2, Math.round(h / 4));
  POST.qw = qw; POST.qh = qh;
  POST.rtBloom2A = makeRT(qw, qh, false); POST.rtBloom2B = makeRT(qw, qh, false);
  const aw = Math.max(2, Math.round(w * POST.ssao.scale)), ah = Math.max(2, Math.round(h * POST.ssao.scale));
  POST.ssao.w = aw; POST.ssao.h = ah;
  POST.rtAO = makeRT(aw, ah, false); POST.rtAOB = makeRT(aw, ah, false);
  // 새 RT 는 정의되지 않은 값(NaN 가능)이 남지 않도록 영으로 초기화
  try {
    const prevRT = renderer.getRenderTarget();
    const rts = [POST.rtA, POST.rtB, POST.rtBright, POST.rtBlurA, POST.rtBlurB, POST.rtBloom2A, POST.rtBloom2B, POST.rtAO, POST.rtAOB];
    for (let i = 0; i < rts.length; i++) { renderer.setRenderTarget(rts[i]); renderer.clear(true, true, true); }
    renderer.setRenderTarget(prevRT);
  } catch (e) {}
  POST.hasPrev = false;
  POST.mat.uniforms.uRes.value.set(w, h);
  POST.mat.uniforms.uTexel.value.set(1 / w, 1 / h);
  POST.brightMat.uniforms.uTexel.value.set(1 / w, 1 / h);
  POST.downsampleMat.uniforms.uTexel.value.set(1 / bw, 1 / bh);
  POST.ssaoMat.uniforms.uDepthTexel.value.set(1 / w, 1 / h);
  POST.aoBlurMat.uniforms.uDir.value.set(1 / aw, 0);
}

export function renderPostPass(quadScene, quadMat, target) {
  const renderer = RT.renderer;
  POST.bloomQuad.material = quadMat;
  renderer.setRenderTarget(target || null);
  renderer.render(POST.bloomScene, POST.cam);
}

// v5.0: 절반 해상도 SSAO 패스 + 분리형 블러 → rtAOB
function ssaoPass(rtCur) {
  const renderer = RT.renderer, camera = RT.camera;
  const sm = POST.ssaoMat.uniforms, bm = POST.aoBlurMat.uniforms;
  sm.tDepth.value = rtCur.depthTexture ? rtCur.depthTexture : null;
  sm.uProjInv.value.copy(camera.projectionMatrixInverse);
  sm.uProj.value.copy(camera.projectionMatrix);
  sm.uRadius.value = POST_CFG.ssaoRadius;
  sm.uDistK.value = POST_CFG.ssaoDistK;
  sm.uBias.value = POST_CFG.ssaoBias;
  sm.uStrength.value = POST_CFG.ssaoStrength;
  renderPostPass(POST.bloomScene, POST.ssaoMat, POST.rtAO);
  // 분리형 블러 H → rtAOB → V → rtAO (결과는 rtAO)
  bm.tCur.value = POST.rtAO.texture; bm.uDir.value.set(1 / POST.ssao.w, 0);
  renderPostPass(POST.bloomScene, POST.aoBlurMat, POST.rtAOB);
  bm.tCur.value = POST.rtAOB.texture; bm.uDir.value.set(0, 1 / POST.ssao.h);
  renderPostPass(POST.bloomScene, POST.aoBlurMat, POST.rtAO);
  POST.ssaoRenders++;
  POST.ssao.passes++;
}

// v5.0: HDR 이미시브 블룸 — 밝은 부분만 (threshold 3.2) 하프 해상도 + 쿼터 해상도 2단 블러
function bloomPass(rtCur) {
  const bm = POST.brightMat.uniforms, km = POST.blurMat.uniforms, dm = POST.downsampleMat.uniforms;
  bm.tCur.value = rtCur.texture;
  bm.uThresh.value = POST_CFG.bloomThreshold;
  renderPostPass(POST.bloomScene, POST.brightMat, POST.rtBright);
  // 1단계: 하프 해상도 H/V 가우시안 블러
  km.tCur.value = POST.rtBright.texture; km.uDir.value.set(1.0 / POST.bw, 0);
  renderPostPass(POST.bloomScene, POST.blurMat, POST.rtBlurA);
  km.tCur.value = POST.rtBlurA.texture; km.uDir.value.set(0, 1.0 / POST.bh);
  renderPostPass(POST.bloomScene, POST.blurMat, POST.rtBlurB);
  // 2단계: 쿼터 해상도로 다운샘플 + 넓은 H/V 블러 (반경 0.4 넓은 후광)
  dm.tCur.value = POST.rtBlurB.texture;
  renderPostPass(POST.bloomScene, POST.downsampleMat, POST.rtBloom2A);
  km.tCur.value = POST.rtBloom2A.texture; km.uDir.value.set(2.0 / POST.qw, 0);
  renderPostPass(POST.bloomScene, POST.blurMat, POST.rtBloom2B);
  const t = POST.rtBloom2A; POST.rtBloom2A = POST.rtBloom2B; POST.rtBloom2B = t;   // 결과: rtBloom2A
  km.tCur.value = POST.rtBloom2A.texture; km.uDir.value.set(0, 2.0 / POST.qh);
  renderPostPass(POST.bloomScene, POST.blurMat, POST.rtBloom2B);
  const t2 = POST.rtBloom2A; POST.rtBloom2A = POST.rtBloom2B; POST.rtBloom2B = t2;   // 최종: rtBloom2A
  POST.bloomRenders++;
}

// 메인 렌더 (반사 → 씬(리니어 HalfFloat + DepthTexture) → SSAO → 블룸 → 단일 출력 패스)
export function renderMain() {
  const renderer = RT.renderer, scene = RT.scene, camera = RT.camera;
  if (!POST.ready) { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
  const on = GFX.on;
  const reflOn = !!(on.reflection && S.refl && S.refl.ok && !W3D.under && !(S.space && S.space.hideWorld));
  const gradeOn = !!on.grade;
  const motionOn = gradeOn && POST.motionK > 0.0015;
  const bloomOn = !!on.bloom;
  const ssaoOn = !!on.ao && !!(POST.ssaoMat && POST.rtAO);
  postEnsure();
  POST.lastActive = true;

  if (reflOn) { S.waterUni.uReflK.value = 1; reflectPass(); }
  else if (S.refl && S.refl.ok) S.waterUni.uReflK.value = 0;

  // 1) 씬 → 리니어 HDR HalfFloat RT (DepthTexture 포함) — 톤 매핑/sRGB 없음
  const cur = POST.cur;
  const rtCur = cur ? POST.rtB : POST.rtA;
  const rtPrev = cur ? POST.rtA : POST.rtB;
  camera.updateMatrixWorld();
  renderer.setRenderTarget(rtCur);
  renderer.clear();
  renderer.render(scene, camera);

  // 2) 절반 해상도 SSAO
  if (ssaoOn) { try { ssaoPass(rtCur); } catch (e) { if (!POST._ssaoErr) { POST._ssaoErr = 1; console.warn('[sky] ssao', e && e.message); } } }

  // 3) HDR 블룸 (톤 매핑 이전 · 높은 임계값)
  if (bloomOn) { try { bloomPass(rtCur); } catch (e) { if (!POST._bloomErr) { POST._bloomErr = 1; console.warn('[sky] bloom', e && e.message); } } }

  // 4) 최종 출력 패스 — ACES 필믹 + S커브 + sRGB + 디더 딱 1회
  const u = POST.mat.uniforms;
  u.tCur.value = rtCur.texture;
  u.tPrev.value = rtPrev.texture;
  u.tBloom.value = POST.rtBlurB.texture;
  u.tBloom2.value = POST.rtBloom2A.texture;
  u.tDepth.value = rtCur.depthTexture || null;
  u.tAO.value = POST.rtAO.texture;
  u.uExposure.value = renderer.toneMappingExposure || POST_CFG.exposure;
  u.uMotionK.value = motionOn ? POST.motionK : 0;
  u.uFeedback.value = motionOn ? POST.feedbackK : 0;
  u.uHasPrev.value = (motionOn && POST.hasPrev) ? 1 : 0;
  u.uGrade.value = gradeOn ? 1 : 0;
  u.uBloomK.value = bloomOn ? POST_CFG.bloomStrength : 0;
  u.uTime.value = S.time;
  u.uGradeOp.value = POST.gradeOp;
  u.uSharp.value = POST_CFG.unsharp;
  u.uSCurve.value = POST_CFG.scurve;
  u.uDither.value = POST_CFG.dither;
  u.uAOOn.value = (ssaoOn && POST.ssaoRenders >= 0) ? 1 : 0;
  u.uAOPow.value = POST.ssao.power;
  const hz = POST.haze;
  u.uHazeOn.value = (hz.on && hz.density > 0) ? 1 : 0;
  u.uHazeDensity.value = hz.density || 0;
  u.uHazeScale.value = hz.scale || POST_CFG.hazeScale;
  if (hz.col) u.uHazeCol.value.set(hz.col.r, hz.col.g, hz.col.b);
  if (hz.sunCol) u.uHazeSunCol.value.set(hz.sunCol.r, hz.sunCol.g, hz.sunCol.b);
  if (hz.sunDir) u.uSunDirW.value.copy(hz.sunDir);
  u.uGradeTop.value.set(POST.gradeTop.r, POST.gradeTop.g, POST.gradeTop.b);
  u.uGradeBot.value.set(POST.gradeBot.r, POST.gradeBot.g, POST.gradeBot.b);
  u.uProjInv.value.copy(camera.projectionMatrixInverse);
  u.uCamWorld.value.copy(camera.matrixWorld);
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
  { key: 'ao', icon: '🌑', ko: '구석 그림자 AO', en: 'SSAO', short: 'AO' },
  { key: 'shadows', icon: '🕶️', ko: '실시간 그림자', en: 'Soft shadow map', short: '그림자' },
  { key: 'hdri', icon: '🌅', ko: '환경 반사 HDRI', en: 'Environment (PMREM)', short: 'HDRI' },
  { key: 'reflection', icon: '🪞', ko: '수면 반사', en: 'Planar reflection', short: '수면 반사' },
  { key: 'caustics', icon: '💠', ko: '물결 빛무늬', en: 'Voronoi caustics', short: '빛무늬' },
  { key: 'rim', icon: '✨', ko: '림라이트 · SSS', en: 'Fresnel rim · SSS', short: '림라이트' },
  { key: 'volumetric', icon: '🔦', ko: '빛줄기 안개', en: 'Volumetric haze', short: '빛줄기' },
  { key: 'bloom', icon: '🌟', ko: '블룸 발광', en: 'HDR bloom', short: '블룸' },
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
    if (SHARED.uCausK) SHARED.uCausK.value = on.caustics ? 1 : 0;
    for (let i = 0; i < FX.ao.length; i++) { const m = FX.ao[i]; if (m) m.visible = !!on.ao; }
    for (let i = 0; i < FX.env.length; i++) applyEnvMat(FX.env[i]);
    applyShadowState();
    if (RT.rimLight) RT.rimLight.intensity = on.rim ? 1.4 : 0;
    if (S.waterUni) {
      S.waterUni.uCaustics.value = on.caustics ? 0.55 : 0;
      S.waterUni.uReflK.value = (on.reflection && S.refl && S.refl.ok) ? 1 : 0;
    }
    if (POST.mat) POST.mat.uniforms.uBloomK.value = on.bloom ? POST_CFG.bloomStrength : 0;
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
    const u = POST.mat ? POST.mat.uniforms : null;
    info.render = {
      noiseK: SHARED.uNoiseK.value, roughK: SHARED.uRoughK.value, aoK: SHARED.uAO.value, rimK: SHARED.uRimK.value,
      normalCount: FX.normal.length, normalSample: FX.normal.length ? +FX.normal[0].normalScale.x.toFixed(2) : null,
      envCount: FX.env.length, envSample: FX.env.length ? +FX.env[0].envMapIntensity.toFixed(3) : null,
      shadowI: +RT.dirLight.intensity.toFixed(2), noShadowI: +RT.dirLightNS.intensity.toFixed(2), shadowAuto: !!(RT.dirLight.shadow && RT.dirLight.shadow.autoUpdate),
      aoVisible: FX.ao.filter(m => m.visible).length, aoTotal: FX.ao.length,
      reflK: +S.waterUni.uReflK.value.toFixed(2), reflPasses: S.refl ? S.refl.passes : 0, reflSize: S.refl ? S.refl.size : 0, reflOk: !!(S.refl && S.refl.ok),
      reflW: S.refl ? S.refl.w : 0, reflH: S.refl ? S.refl.h : 0, reflClip: S.refl ? S.refl.clipBias : 0,
      caustics: +S.waterUni.uCaustics.value.toFixed(2),
      fogDensity: +RT.scene.fog.density.toFixed(5), raysVisible: !!(S.urayGroup && S.urayGroup.visible), shaftsVisible: !!(S.shaftGroup && S.shaftGroup.visible), motesVisible: !!(S.motes && S.motes.visible),
      bloomK: POST.mat ? +POST.mat.uniforms.uBloomK.value.toFixed(2) : 0, bloomRenders: POST.bloomRenders, bloomThresh: POST_CFG.bloomThreshold,
      postRenders: POST.renders, motionK: +POST.motionK.toFixed(3), grade: !!GFX.on.grade, postActive: !!POST.lastActive, postW: POST.w, postH: POST.h,
      // v5.0 실사 파이프라인 실측 필드
      toneMapping: RT.renderer ? RT.renderer.toneMapping : null, toneMappingNo: !!(RT.renderer && RT.renderer.toneMapping === THREE.NoToneMapping),
      hdrHalf: !!POST.half,
      exposure: u ? +u.uExposure.value.toFixed(3) : 0, unsharp: u ? +u.uSharp.value.toFixed(2) : 0, scurve: u ? +u.uSCurve.value.toFixed(2) : 0, dither: u ? +(u.uDither.value * 255).toFixed(2) : 0,
      ssaoOn: !!(POST.ssaoMat && GFX.on.ao), ssaoW: POST.ssao.w, ssaoH: POST.ssao.h, ssaoSamples: POST.ssao.samples, ssaoBlurTaps: POST.ssao.blurTaps, ssaoPower: POST.ssao.power, ssaoRenders: POST.ssaoRenders, ssaoFull: POST.ssao.full,
      hazeOn: !!(POST.haze.on && POST.haze.density > 0), hazeDensity: +(POST.haze.density || 0).toFixed(5), hazeScale: +(POST.haze.scale || 0).toFixed(1),
      depthTex: !!(POST.rtA && POST.rtA.depthTexture),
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
