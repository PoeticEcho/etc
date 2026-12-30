/* ============================================================================
   스카이스크래퍼 다이빙 v4.0 — shuttle.js
   절차적 3D 우주왕복선(오비터): 흰 동체 + 검은 내열 타일 배/코 · 삼각 날개 · 수직 꼬리날개 ·
   열린 화물칸 도어 · 엔진 노즐 · 붉은/청색/호박색 표시등 · 오픈 베이 점프 플랫폼
   ============================================================================ */
import { makeCanvas, rng, TAU } from './constants.js';
import { loftGeo } from './loft.js';
import { texFromCanvas } from './textures.js';

export function createShuttleMats() {
  const M = {};
  // 동체용 텍스처: u(둘레) 0/1 = 배(검은 내열 타일), 0.5 = 등(흰색) · v(길이) 테일→노즈
  const bodyCv = makeCanvas(256, 512, (g, w, h) => {
    g.fillStyle = '#eef1f5'; g.fillRect(0, 0, w, h);
    // 흰 동체 미세 패널 라인
    g.strokeStyle = 'rgba(120,135,155,0.38)'; g.lineWidth = 1;
    for (let y = 0; y <= h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    for (let x = 32; x < w; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    // 배쪽 검은 내열 타일 밴드 (u < 0.215 || u > 0.785)
    for (const [x0, x1] of [[0, w * 0.215], [w * 0.785, w]]) {
      g.fillStyle = '#16181d'; g.fillRect(x0, 0, x1 - x0, h);
      g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = 1;
      for (let y = 0; y <= h; y += 9) { g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); }
      for (let x = x0; x <= x1; x += 9) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    }
    // 타일 밴드 경계 페더링 라인
    g.fillStyle = '#2a2e36'; g.fillRect(w * 0.215 - 2, 0, 4, h); g.fillRect(w * 0.785 - 2, 0, 4, h);
    // 노즈 쪽 어두운 히트 세그먼트
    const gr = g.createLinearGradient(0, h * 0.78, 0, h);
    gr.addColorStop(0, 'rgba(20,22,26,0)'); gr.addColorStop(1, 'rgba(20,22,26,0.85)');
    g.fillStyle = gr; g.fillRect(0, h * 0.78, w, h * 0.22);
    // 패널 디테일
    const r = rng(77031);
    for (let i = 0; i < 26; i++) { g.fillStyle = 'rgba(30,40,58,' + (0.25 + r() * 0.3).toFixed(2) + ')'; const x = w * 0.25 + r() * w * 0.5, y = r() * h; g.fillRect(x, y, 6 + r() * 14, 3 + r() * 4); }
  });
  M.body = new THREE.MeshStandardMaterial({ color: 0xffffff, map: texFromCanvas(bodyCv, { srgb: true }), roughness: 0.46, metalness: 0.22, envMapIntensity: 0.55, fog: false });
  M.white = new THREE.MeshStandardMaterial({ color: 0xf0f3f7, roughness: 0.44, metalness: 0.22, envMapIntensity: 0.5, fog: false });
  M.tile = new THREE.MeshStandardMaterial({ color: 0x17191e, roughness: 0.82, metalness: 0.12, envMapIntensity: 0.2, fog: false });
  M.deck = new THREE.MeshStandardMaterial({ color: 0xd5dde8, roughness: 0.38, metalness: 0.45, envMapIntensity: 0.7, fog: false });
  M.orange = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.5, metalness: 0.2, emissive: 0x7a3000, emissiveIntensity: 0.5, fog: false });
  M.bay = new THREE.MeshStandardMaterial({ color: 0x070b12, roughness: 0.95, metalness: 0.1, fog: false });
  M.nozzle = new THREE.MeshStandardMaterial({ color: 0x353c47, roughness: 0.4, metalness: 0.88, envMapIntensity: 0.9, fog: false });
  M.window = new THREE.MeshStandardMaterial({ color: 0x0a1524, roughness: 0.12, metalness: 0.7, envMapIntensity: 1.0, fog: false });
  M.redL = new THREE.MeshBasicMaterial({ color: 0xff3344, fog: false });
  M.cyanL = new THREE.MeshBasicMaterial({ color: 0x66e6ff, fog: false });
  M.amberL = new THREE.MeshBasicMaterial({ color: 0xffc44d, fog: false });
  M.greenL = new THREE.MeshBasicMaterial({ color: 0x6dff9e, fog: false });
  return M;
}

export function buildShuttle(group, H, M) {
  const G = new THREE.Group();
  group.add(G);
  const mk = (geo, mat, x, y, z) => { try { geo.userData._own = true; } catch (e) {} const m = new THREE.Mesh(geo, mat); m.position.set(x || 0, y || 0, z || 0); m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false; G.add(m); return m; };
  const bx = (w, h, d, mat, x, y, z) => mk(new THREE.BoxGeometry(w, h, d), mat, x, y, z);

  // ---- 1) 점프 플랫폼(오픈 도어에서 뻗은 다이빙 데크) — 윗면 y = H-0.06
  bx(11.8, 0.22, 4.4, M.deck, -0.6, H - 0.17, 0);
  bx(11.8, 0.05, 0.24, M.orange, -0.6, H - 0.045, 2.06);
  bx(11.8, 0.05, 0.24, M.orange, -0.6, H - 0.045, -2.06);
  bx(0.12, 0.10, 4.1, M.cyanL, 5.14, H - 0.03, 0);          // 앞쪽 청록 엣지 라이트
  bx(0.5, 0.16, 4.6, M.white, 5.35, H - 0.15, 0);            // 앞 코밍
  // 데크 지지 스트럿(베이 → 플랫폼)
  for (const s of [-1, 1]) {
    const st = bx(3.2, 0.16, 0.16, M.nozzle, -3.2, H - 0.75, s * 1.6); st.rotation.z = 0.5;
    bx(0.1, 0.9, 0.1, M.nozzle, -4.6, H - 0.6, s * 1.6);
  }
  // 데크 가장자리 호박색 표시등
  for (let i = 0; i < 7; i++) {
    for (const s of [-1, 1]) mk(new THREE.SphereGeometry(0.075, 8, 6), M.amberL, -5.2 + i * 1.7, H - 0.02, s * 2.2);
  }

  // ---- 2) 동체 (테일 x=-20 → 노즈 x=-4.5)
  const fRows = [
    [0.0, 1.42, 1.62], [0.55, 1.86, 2.0], [1.7, 2.08, 2.14], [8.6, 2.08, 2.14],
    [11.4, 2.0, 2.05], [12.9, 1.72, 1.78], [14.1, 1.16, 1.21], [15.0, 0.55, 0.58], [15.42, 0.12, 0.13]
  ];
  const fGeo = loftGeo(fRows, 44, 30, { e: 2.2 });
  const fus = mk(fGeo, M.body, -20, H - 3.05, 0); fus.rotation.z = -Math.PI / 2;
  // 노즈 검은 내열 코
  const nRows = [[12.5, 1.80, 1.87], [13.1, 1.66, 1.72], [14.1, 1.19, 1.24], [15.0, 0.58, 0.61], [15.46, 0.13, 0.14]];
  const nose = mk(loftGeo(nRows, 16, 30, { e: 2.2 }), M.tile, -20, H - 3.05, 0); nose.rotation.z = -Math.PI / 2;

  // ---- 3) 열린 화물칸 (베이) + 위로 활짝 열린 도어 2짝
  bx(9.4, 0.10, 3.0, M.bay, -12.2, H - 0.885, 0);
  bx(9.7, 0.14, 0.24, M.white, -12.2, H - 0.86, 1.56);
  bx(9.7, 0.14, 0.24, M.white, -12.2, H - 0.86, -1.56);
  bx(0.24, 0.14, 3.36, M.white, -16.95, H - 0.86, 0);
  bx(0.24, 0.14, 3.36, M.white, -7.45, H - 0.86, 0);
  for (const s of [1, -1]) {
    const pivot = new THREE.Group(); pivot.position.set(-12.2, H - 0.80, s * 1.5); pivot.rotation.x = -s * 0.95; G.add(pivot);
    const pm = (geo, mat, y, z) => { try { geo.userData._own = true; } catch (e) {} const m = new THREE.Mesh(geo, mat); m.position.set(0, y, z); m.frustumCulled = false; m.castShadow = false; pivot.add(m); return m; };
    pm(new THREE.BoxGeometry(9.2, 0.13, 2.55), M.white, 0, s * 1.28);
    pm(new THREE.BoxGeometry(9.0, 0.05, 2.35), M.tile, -0.09 * s, s * 1.28);
    pm(new THREE.BoxGeometry(9.0, 0.07, 0.08), M.cyanL, 0.07 * s, s * 2.52);
  }

  // ---- 4) 삼각 날개 (델타) + 검은 앞전 + 익단 표시등
  for (const s of [1, -1]) {
    const sh = new THREE.Shape();
    const pts = [[-19.7, 1.7], [-12.6, 1.95], [-16.3, 8.3], [-20.1, 8.3]];
    sh.moveTo(pts[0][0], pts[0][1] * s); for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1] * s); sh.closePath();
    const wg = new THREE.ExtrudeGeometry(sh, { depth: 0.28, bevelEnabled: false });
    wg.rotateX(Math.PI / 2);
    const wm = mk(wg, M.white, 0, H - 3.32, 0);
    // 앞전 검은 타일 스트립
    const lx = (-12.6 + -16.3) / 2, lz = (1.95 + 8.3) / 2 * s;
    const len = Math.hypot(12.6 - 16.3, (8.3 - 1.95)) + 0.3;
    const le = bx(len, 0.14, 0.36, M.tile, lx, H - 3.26, lz);
    le.rotation.y = Math.atan2(-((8.3 - 1.95) * s), (12.6 - 16.3));
    // 익단 붉은 표시등 + OMS 포드
    mk(new THREE.SphereGeometry(0.16, 10, 8), M.redL, -19.75, H - 3.12, s * 8.25);
    const oms = mk(new THREE.CylinderGeometry(0.42, 0.52, 2.6, 12), M.white, -18.4, H - 1.45, s * 1.86); oms.rotation.z = -Math.PI / 2;
  }

  // ---- 5) 수직 꼬리날개 + 상단 붉은 등
  {
    const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(4.9, 0); sh.lineTo(2.05, 7.0); sh.lineTo(0, 6.7); sh.closePath();
    const fg = new THREE.ExtrudeGeometry(sh, { depth: 0.3, bevelEnabled: false });
    mk(fg, M.white, -19.9, H - 1.2, -0.15);
    const tip = bx(1.9, 0.5, 0.36, M.tile, -18.55, H + 5.35, 0); tip.rotation.z = -0.42;
    mk(new THREE.SphereGeometry(0.17, 10, 8), M.redL, -19.35, H + 5.95, 0);
    // 꼬리날개 청록 라인
    const strip = bx(0.08, 4.4, 0.34, M.cyanL, -19.8, H + 2.0, 0); strip.rotation.z = -0.13;
  }

  // ---- 6) 주 엔진 노즐 3기 + 작은 내부 글로우
  for (const z of [-0.95, 0, 0.95]) {
    const n = mk(new THREE.ConeGeometry(0.6, 1.45, 16, 1, true), M.nozzle, -20.55, H - 2.55, z); n.rotation.z = -Math.PI / 2;
    mk(new THREE.SphereGeometry(0.30, 10, 8), M.orange, -20.05, H - 2.55, z);
    const ring = mk(new THREE.TorusGeometry(0.58, 0.06, 8, 18), M.nozzle, -21.1, H - 2.55, z); ring.rotation.y = Math.PI / 2;
  }
  // 조종석 창문
  bx(0.7, 0.3, 0.62, M.window, -6.15, H - 1.62, 0);
  for (const s of [-1, 1]) { const wnd = bx(0.66, 0.3, 0.5, M.window, -6.45, H - 1.36, s * 0.62); wnd.rotation.z = 0.32; }
  // 동체 옆 청록 표시등 라인
  for (const s of [-1, 1]) { bx(6.0, 0.06, 0.07, M.cyanL, -14.0, H - 2.15, s * 2.14); bx(2.4, 0.06, 0.07, M.cyanL, -6.9, H - 2.05, s * 1.82); }

  return {
    group: G,
    lights: { red: M.redL, cyan: M.cyanL, amber: M.amberL, green: M.greenL },
    anchor: { deckX: 3.25, deckY: H - 0.06 }
  };
}
