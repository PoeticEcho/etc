/* ============================================================================
   스카이스크래퍼 다이빙 v3.0 — textures.js
   절차적 PBR 텍스처 생성기: 콘크리트/유리/금속/피부/수영장/도시지면/파사드/구름/얼굴데칼
   외부 이미지 파일 없이 Canvas2D로 즉석 생성 (모두 THREE.CanvasTexture)
   ============================================================================ */
import { TAU, clamp, rng, makeCanvas } from './constants.js';
import { S, SHARED, RT } from './state.js';

export function texFromCanvas(cv, opt) {
  opt = opt || {};
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = opt.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (opt.repeat) t.repeat.set(opt.repeat[0], opt.repeat[1]);
  t.anisotropy = Math.min(8, RT.renderer.capabilities.getMaxAnisotropy());
  return t;
}

export function grainCanvas(g, w, h, amp, seed) {
  const rnd = rng(seed);
  try {
    const img = g.getImageData(0, 0, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rnd() - 0.5) * 2 * amp;
      d[i] = clamp(d[i] + n, 0, 255); d[i + 1] = clamp(d[i + 1] + n, 0, 255); d[i + 2] = clamp(d[i + 2] + n, 0, 255);
    }
    g.putImageData(img, 0, 0);
  } catch (e) {}
}

// 높이맵 캔버스 → 탄젠트 공간 노멀맵 (절차적)
export function heightToNormal(cv, strength) {
  const w = cv.width, h = cv.height;
  const sd = cv.getContext('2d').getImageData(0, 0, w, h).data;
  const step = w >= 256 ? 2 : 1;
  const gw = Math.max(2, Math.floor(w / step)), gh = Math.max(2, Math.floor(h / step));
  const H = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      let s = 0;
      for (let dy = 0; dy < step; dy++) for (let dx = 0; dx < step; dx++) {
        const i = (((y * step + dy) % h) * w + ((x * step + dx) % w)) * 4;
        s += sd[i] * 0.299 + sd[i + 1] * 0.587 + sd[i + 2] * 0.114;
      }
      H[y * gw + x] = s / (step * step * 255);
    }
  }
  const out = document.createElement('canvas'); out.width = gw; out.height = gh;
  const g = out.getContext('2d'); const img = g.createImageData(gw, gh); const d = img.data;
  const S2 = (strength == null ? 2.2 : strength) * step * 1.35;
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const l = H[y * gw + ((x - 1 + gw) % gw)], r = H[y * gw + ((x + 1) % gw)];
      const u = H[((y - 1 + gh) % gh) * gw + x], dn = H[((y + 1) % gh) * gw + x];
      let nx = (l - r) * S2, ny = (dn - u) * S2, nz = 1.0;
      const il = 1 / Math.hypot(nx, ny, nz); nx *= il; ny *= il; nz *= il;
      const i = (y * gw + x) * 4;
      d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(out);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = Math.min(8, RT.renderer.capabilities.getMaxAnisotropy());
  return t;
}

export function roundRectPath(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
}

export function drawHandprint(g, W, H) {
  g.clearRect(0, 0, W, H);
  g.save();
  g.shadowColor = 'rgba(255,40,40,0.85)'; g.shadowBlur = 14;
  g.fillStyle = 'rgba(255,70,60,0.82)';
  g.beginPath(); g.ellipse(W * 0.50, H * 0.60, W * 0.235, H * 0.235, 0, 0, TAU); g.fill();
  const fg = [[0.32, 0.33, -0.22, 0.050, 0.145], [0.425, 0.26, -0.07, 0.050, 0.165], [0.535, 0.245, 0.05, 0.050, 0.175], [0.645, 0.27, 0.17, 0.048, 0.155]];
  for (const f of fg) {
    g.save(); g.translate(W * f[0], H * f[1]); g.rotate(f[2]);
    g.beginPath(); g.ellipse(0, -H * 0.06, W * f[3], H * f[4], 0, 0, TAU); g.fill(); g.restore();
  }
  g.save(); g.translate(W * 0.245, H * 0.58); g.rotate(-0.95);
  g.beginPath(); g.ellipse(0, -H * 0.08, W * 0.058, H * 0.14, 0, 0, TAU); g.fill(); g.restore();
  g.restore();
  g.strokeStyle = 'rgba(255,120,110,0.35)'; g.lineWidth = 5;
  g.beginPath(); g.ellipse(W * 0.5, H * 0.60, W * 0.30, H * 0.33, 0, 0, TAU); g.stroke();
}

// ------------------------------------------------------------------ v3.0 도심 지면(도로망·차선·인도·공원·강) 2048²
// TEXTURE-SPAN 2400m × 2400m (centered on pool world x=20,z=0)
function makeCityGround() {
  const SZ = 2048, SPAN = 2400, PXM = SZ / SPAN;   // px per meter
  const cv = makeCanvas(SZ, SZ, (g, w, h) => {
    const rss = rng(515151);
    // 기준 바탕 (아스팔트·블록)
    g.fillStyle = '#1b222c'; g.fillRect(0, 0, w, h);
    const cell = 150 * PXM;               // 150m 블록
    const majorEvery = 4;                 // 600m 마다 대로
    // 1) 블록 내부 (건물 지붕·주차장·공원)
    for (let by = 0; by < h; by += cell) for (let bx = 0; bx < w; bx += cell) {
      const mx = Math.round(bx / cell) % majorEvery === 0, my = Math.round(by / cell) % majorEvery === 0;
      const rw = (mx ? 26 : 13) * PXM * 0.5, rh = (my ? 26 : 13) * PXM * 0.5;
      const x0 = bx + rw, y0 = by + rh, x1 = bx + cell - rw, y1 = by + cell - rh;
      const bw = x1 - x0, bh = y1 - y0;
      const kind = rss();
      if (kind < 0.12) {                         // 공원
        g.fillStyle = '#245239'; g.fillRect(x0, y0, bw, bh);
        g.fillStyle = 'rgba(28,66,40,0.55)';
        for (let i = 0; i < 26; i++) { const r = 2 + rss() * 4; g.beginPath(); g.arc(x0 + rss() * bw, y0 + rss() * bh, r, 0, TAU); g.fill(); }
        g.fillStyle = 'rgba(200,190,150,0.35)'; g.fillRect(x0, y0 + bh * 0.46, bw, 3);
      } else if (kind < 0.2) {                   // 주차장/광장
        g.fillStyle = '#2c333d'; g.fillRect(x0, y0, bw, bh);
        g.strokeStyle = 'rgba(220,225,230,0.35)'; g.lineWidth = 1;
        for (let yy = y0 + 6; yy < y1 - 4; yy += 9) { g.beginPath(); g.moveTo(x0 + 4, yy); g.lineTo(x1 - 4, yy); g.stroke(); }
      } else {                                   // 빌딩 지붕 블록 (여러 채)
        g.fillStyle = '#3b424c'; g.fillRect(x0, y0, bw, bh);       // 인도
        g.fillStyle = '#252c35'; g.fillRect(x0 + 4, y0 + 4, bw - 8, bh - 8);
        const nx = 2 + Math.floor(rss() * 2), ny = 2 + Math.floor(rss() * 2);
        for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
          if (rss() < 0.18) continue;
          const pw = (bw - 12) / nx, ph = (bh - 12) / ny;
          const c = 34 + Math.floor(rss() * 42);
          g.fillStyle = 'rgb(' + c + ',' + (c + 6) + ',' + (c + 14) + ')';
          g.fillRect(x0 + 6 + i * pw + 2, y0 + 6 + j * ph + 2, pw - 4, ph - 4);
          g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x0 + 6 + i * pw + 2, y0 + 6 + j * ph + 2, pw - 4, 3);
          g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x0 + 6 + i * pw + 2, y0 + 6 + j * ph + ph - 5, pw - 4, 3);
        }
      }
    }
    // 2) 도로망 + 차선
    const drawRoadH = (y, wpx, major) => {
      g.fillStyle = '#14181e'; g.fillRect(0, y - wpx / 2, w, wpx);
      g.fillStyle = 'rgba(230,230,220,0.75)';
      if (major) { g.fillRect(0, y - wpx * 0.5 + 2, w, 1.6); g.fillRect(0, y + wpx * 0.5 - 4, w, 1.6); }
      g.fillStyle = major ? 'rgba(250,210,90,0.85)' : 'rgba(230,235,240,0.55)';
      const dash = major ? 14 : 9, gap = major ? 12 : 12;
      for (let x = 0; x < w; x += dash + gap) g.fillRect(x, y - 1, dash, 2);
      if (major) { g.fillStyle = 'rgba(250,210,90,0.85)'; for (let x = 0; x < w; x += dash + gap) { g.fillRect(x, y - wpx * 0.25 - 1, dash, 1.4); g.fillRect(x, y + wpx * 0.25, dash, 1.4); } }
    };
    const drawRoadV = (x, wpx, major) => {
      g.fillStyle = '#14181e'; g.fillRect(x - wpx / 2, 0, wpx, h);
      g.fillStyle = 'rgba(230,230,220,0.75)';
      if (major) { g.fillRect(x - wpx * 0.5 + 2, 0, 1.6, h); g.fillRect(x + wpx * 0.5 - 4, 0, 1.6, h); }
      g.fillStyle = major ? 'rgba(250,210,90,0.85)' : 'rgba(230,235,240,0.55)';
      const dash = major ? 14 : 9, gap = major ? 12 : 12;
      for (let y = 0; y < h; y += dash + gap) g.fillRect(x - 1, y, 2, dash);
      if (major) { for (let y = 0; y < h; y += dash + gap) { g.fillRect(x - wpx * 0.25 - 1, y, 1.4, dash); g.fillRect(x + wpx * 0.25, y, 1.4, dash); } }
    };
    for (let by = 0; by <= h; by += cell) drawRoadH(by, (Math.round(by / cell) % majorEvery === 0 ? 26 : 13) * PXM, Math.round(by / cell) % majorEvery === 0);
    for (let bx = 0; bx <= w; bx += cell) drawRoadV(bx, (Math.round(bx / cell) % majorEvery === 0 ? 26 : 13) * PXM, Math.round(bx / cell) % majorEvery === 0);
    // 3) 교차로 횡단보도 (대로 교차점)
    for (let by = 0; by <= h; by += cell) for (let bx = 0; bx <= w; bx += cell) {
      if (Math.round(by / cell) % majorEvery === 0 && Math.round(bx / cell) % majorEvery === 0) {
        const hw = 26 * PXM * 0.5, bw = 13 * PXM * 0.5;
        g.fillStyle = 'rgba(240,242,245,0.78)';
        for (let i = -4; i <= 4; i++) {
          const o = i * 2.6;
          g.fillRect(bx - hw - bw * 1.5, by + o, bw, 1.5); g.fillRect(bx + hw, by + o, bw * 1.4, 1.5);
          g.fillRect(bx + o, by - hw - bw * 1.5, 1.5, bw); g.fillRect(bx + o, by + hw, 1.5, bw * 1.4);
        }
      }
    }
    // 4) 강 (도심 관통 곡선 수로 + 다리)
    g.save();
    const riverPath = new Path2D();
    riverPath.moveTo(-100, h * 0.72);
    riverPath.bezierCurveTo(w * 0.25, h * 0.66, w * 0.4, h * 0.80, w * 0.62, h * 0.74);
    riverPath.bezierCurveTo(w * 0.8, h * 0.69, w * 0.9, h * 0.78, w + 100, h * 0.71);
    g.lineCap = 'round';
    g.strokeStyle = '#1e4468'; g.lineWidth = 56 * PXM; g.stroke(riverPath);
    g.strokeStyle = '#295a86'; g.lineWidth = 44 * PXM; g.stroke(riverPath);
    g.strokeStyle = 'rgba(160,215,245,0.22)'; g.lineWidth = 14 * PXM; g.stroke(riverPath);
    // 다리 (대로 위치마다)
    g.strokeStyle = '#4a525c'; g.lineWidth = 18 * PXM;
    for (let bx = 0; bx <= w; bx += cell * majorEvery) { g.beginPath(); g.moveTo(bx, h * 0.60); g.lineTo(bx, h * 0.90); g.stroke(); }
    g.restore();
    // 5) 미세 노이즈
    for (let i = 0; i < 4000; i++) { const v = rss() < 0.5 ? 255 : 0; g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.035)'; g.fillRect(rss() * w, rss() * h, 2, 2); }
    grainCanvas(g, w, h, 4, 8080);
  });
  const t = texFromCanvas(cv, { srgb: true });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;   // v4.3: 지면 반지름 1800m 확장에 맞춰 2400m 타일 반복
  t.anisotropy = Math.min(8, RT.renderer.capabilities.getMaxAnisotropy());
  return t;
}

// ------------------------------------------------------------------ v5.1 수영장 바닥 (깊은 네이비~다크 블루 수심 그라디언트 + 은은한 저대비 격자·레인 라인)
function makePoolFloor() {
  const SZ = 1024;
  const cv = makeCanvas(SZ, SZ, (g, w, h) => {
    const rss = rng(6464);
    // 깊은 네이비~다크 블루 타일 — 명도 변주는 ±5% 안팎으로 낮춰 수면(하늘·반사)이 먼저 읽히게 한다
    const pal = ['#071a38', '#081e42', '#09234a', '#061735', '#092852', '#071c3d'];
    for (let y = 0; y < h; y += 16) for (let x = 0; x < w; x += 16) {
      g.fillStyle = pal[Math.floor(rss() * pal.length)]; g.fillRect(x, y, 16, 16);
      g.fillStyle = 'rgba(120,190,255,0.05)'; g.fillRect(x + 1, y + 1, 14, 2);
    }
    // 은은한 저대비 격자(줄눈) — 타일 그리드 강도 최소
    g.strokeStyle = 'rgba(2,10,26,0.55)'; g.lineWidth = 1.2;
    for (let i = 0; i <= w; i += 16) { g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); }
    // 레인 라인 (수평 방향 — x축) 7개 라인: 저대비 시안 블루
    g.fillStyle = 'rgba(72,176,226,0.30)';
    for (let i = 0; i < 7; i++) { const y = h * (0.14 + i * 0.12); g.fillRect(w * 0.04, y - 4, w * 0.92, 8); }
    // 양 끝 터치 패드
    g.fillStyle = 'rgba(160,220,250,0.20)'; g.fillRect(0, 0, 10, h); g.fillRect(w - 10, 0, 10, h);
    // 중앙 'DIVE' 존 표시
    g.strokeStyle = 'rgba(255,225,130,0.34)'; g.lineWidth = 5;
    g.strokeRect(w * 0.42, h * 0.28, w * 0.16, h * 0.44);
    // 수심 그라디언트: 중앙(깊은 곳)은 짙은 네이비로 가라앉고 가장자리(얕은 곳)는 한 톤 밝은 블루
    const grd = g.createRadialGradient(w / 2, h / 2, w * 0.04, w / 2, h / 2, w * 0.5);
    grd.addColorStop(0.0, 'rgba(2,8,22,0.68)');
    grd.addColorStop(0.55, 'rgba(3,12,30,0.40)');
    grd.addColorStop(0.86, 'rgba(6,20,44,0.10)');
    grd.addColorStop(1.0, 'rgba(36,120,190,0.16)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  });
  const t = texFromCanvas(cv, { srgb: true });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ------------------------------------------------------------------ v2.2 도심 파사드 텍스처 생성기 (v3.0: 512² 고해상도 + 실내 깊이감)
export function makeFacadeSet(style) {
  const W = 512, H = 512, cols = 4, rows = 4, cw = W / cols, rh = H / rows;
  const seed = { glass: 7101, conc: 7102, res: 7103, lotte: 7104, burj: 7105 }[style] || 7100;
  const rss = rng(seed);
  const pal = {
    glass: ['#1a3a58', '#1d4262', '#224a6e', '#17354f', '#26527a', '#1b3f60'],
    conc: ['#9aa1a8', '#8c939a', '#a6adb4', '#7f878e'],
    res: ['#c8b49a', '#b9a389', '#d2c1a8', '#a8927a'],
    lotte: ['#9fc4e6', '#b6d6f0', '#8db6da', '#c4dff5', '#a8cbe8'],
    burj: ['#a9c8e2', '#bcd7ec', '#93b7d6', '#cfe4f4', '#a2c1dd']
  }[style];
  const isGlass = (style === 'glass' || style === 'lotte' || style === 'burj');
  const alb = makeCanvas(W, H, (g) => {
    g.fillStyle = style === 'conc' ? '#8e9499' : (style === 'res' ? '#b8a48c' : (isGlass ? '#a9c8e2' : '#17324e'));
    g.fillRect(0, 0, W, H);
    for (let ry = 0; ry < rows; ry++) for (let cx = 0; cx < cols; cx++) {
      const x = cx * cw, y = ry * rh;
      if (isGlass) {
        // 유리 커튼월: 유리 패널 + 실내 조명/블라인드 실루엣 + 반사 대각 하이라이트
        const c = pal[Math.floor(rss() * pal.length)];
        g.fillStyle = c; g.fillRect(x + 3, y + 3, cw - 6, rh * 0.70);
        const grd = g.createLinearGradient(0, y + 3, 0, y + rh * 0.70);
        grd.addColorStop(0, 'rgba(255,255,255,0.30)'); grd.addColorStop(0.55, 'rgba(255,255,255,0.04)'); grd.addColorStop(1, 'rgba(0,0,0,0.22)');
        g.fillStyle = grd; g.fillRect(x + 3, y + 3, cw - 6, rh * 0.70);
        // 실내 블라인드/층간 실루엣
        if (rss() < 0.55) { g.fillStyle = 'rgba(12,26,44,0.30)'; g.fillRect(x + 3, y + 3, cw - 6, rh * (0.10 + rss() * 0.28)); }
        if (rss() < 0.4) { g.fillStyle = 'rgba(255,232,190,0.17)'; g.fillRect(x + cw * (0.1 + rss() * 0.4), y + rh * 0.30, cw * 0.16, rh * 0.34); }
        // 반사 사선
        g.save(); g.beginPath(); g.rect(x + 3, y + 3, cw - 6, rh * 0.70); g.clip();
        g.fillStyle = 'rgba(225,245,255,0.16)'; g.beginPath(); g.moveTo(x, y + rh * 0.7); g.lineTo(x + cw * 0.55, y); g.lineTo(x + cw * 0.78, y); g.lineTo(x + cw * 0.2, y + rh * 0.7); g.closePath(); g.fill();
        g.restore();
        g.fillStyle = style === 'glass' ? '#2a3e55' : (style === 'lotte' ? '#7fa6c8' : '#86a8c4');
        g.fillRect(x, y + rh * 0.72, cw, rh * 0.28);
        g.fillStyle = style === 'glass' ? '#0c1c2e' : '#5f87aa';
        g.fillRect(x, y, 3, rh); g.fillRect(x + cw - 3, y, 3, rh);
        g.fillStyle = 'rgba(10,22,38,0.6)'; g.fillRect(x, y, cw, 3);
        if (style === 'lotte' || style === 'burj') { g.fillStyle = 'rgba(60,90,120,0.6)'; g.fillRect(x + cw * 0.5 - 1.6, y, 3.2, rh); }
      } else if (style === 'conc') {
        const c = pal[Math.floor(rss() * pal.length)];
        g.fillStyle = c; g.fillRect(x, y, cw, rh);
        g.fillStyle = rss() < 0.12 ? '#d8e6f2' : '#22384e';
        g.fillRect(x + cw * 0.2, y + rh * 0.22, cw * 0.6, rh * 0.52);
        g.fillStyle = 'rgba(200,230,255,0.25)'; g.fillRect(x + cw * 0.2, y + rh * 0.22, cw * 0.6, rh * 0.12);
        g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x + cw * 0.2, y + rh * 0.74, cw * 0.6, 3);
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y + rh - 3, cw, 3);
        g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x, y, 3, rh);
      } else {
        const c = pal[Math.floor(rss() * pal.length)];
        g.fillStyle = c; g.fillRect(x, y, cw, rh);
        g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(x, y + rh * 0.60, cw, rh * 0.16);
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x, y + rh * 0.76, cw, 5);
        g.fillStyle = '#31465a';
        g.fillRect(x + cw * 0.12, y + rh * 0.14, cw * 0.34, rh * 0.42);
        g.fillRect(x + cw * 0.54, y + rh * 0.14, cw * 0.34, rh * 0.42);
        g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x + cw * 0.12, y + rh * 0.14, cw * 0.34, 3);
        g.fillStyle = 'rgba(190,220,245,0.22)'; g.fillRect(x + cw * 0.14, y + rh * 0.16, cw * 0.14, rh * 0.36);
        g.fillRect(x + cw * 0.56, y + rh * 0.16, cw * 0.14, rh * 0.36);
      }
    }
    for (let i = 0; i < 2200; i++) { const v = rss() < 0.5 ? 255 : 0; g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.03)'; g.fillRect(rss() * W, rss() * H, 3, 3); }
  });
  const em = makeCanvas(W, H, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const r2 = rng(seed + 77);
    for (let ry = 0; ry < rows; ry++) for (let cx = 0; cx < cols; cx++) {
      if (r2() < (style === 'res' ? 0.22 : 0.14)) {
        const x = cx * cw, y = ry * rh;
        const warm = r2() < 0.75;
        g.fillStyle = warm ? 'rgba(255,208,128,0.95)' : 'rgba(190,230,255,0.9)';
        if (style === 'conc') g.fillRect(x + cw * 0.22, y + rh * 0.24, cw * 0.56, rh * 0.48);
        else if (style === 'res') { g.fillRect(x + cw * 0.14, y + rh * 0.16, cw * 0.30, rh * 0.38); g.fillRect(x + cw * 0.56, y + rh * 0.16, cw * 0.30, rh * 0.38); }
        else g.fillRect(x + 5, y + 5, cw - 10, rh * 0.66);
      }
    }
  });
  const rg = makeCanvas(W, H, (g) => {
    g.fillStyle = (style === 'conc' || style === 'res') ? '#c8c8c8' : '#3a3a3a'; g.fillRect(0, 0, W, H);
    const r3 = rng(seed + 33);
    for (let ry = 0; ry < rows; ry++) for (let cx = 0; cx < cols; cx++) {
      const x = cx * cw, y = ry * rh;
      if (style === 'conc') { g.fillStyle = '#2c2c2c'; g.fillRect(x + cw * 0.2, y + rh * 0.22, cw * 0.6, rh * 0.52); }
      else if (style === 'res') { g.fillStyle = '#343434'; g.fillRect(x + cw * 0.12, y + rh * 0.14, cw * 0.34, rh * 0.42); g.fillRect(x + cw * 0.54, y + rh * 0.14, cw * 0.34, rh * 0.42); g.fillStyle = '#d8d8d8'; g.fillRect(x, y + rh * 0.60, cw, rh * 0.16); }
      else { g.fillStyle = '#262626'; g.fillRect(x + 4, y + 4, cw - 8, rh * 0.68); }
    }
    for (let i = 0; i < 900; i++) { const v = 120 + Math.floor(r3() * 90); g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.25)'; g.fillRect(r3() * W, r3() * H, 4, 4); }
  });
  const ht = makeCanvas(W, H, (g) => {
    g.fillStyle = '#909090'; g.fillRect(0, 0, W, H);
    for (let ry = 0; ry < rows; ry++) for (let cx = 0; cx < cols; cx++) {
      const x = cx * cw, y = ry * rh;
      if (style === 'conc' || style === 'res') {
        g.fillStyle = '#404040';
        if (style === 'conc') g.fillRect(x + cw * 0.2, y + rh * 0.22, cw * 0.6, rh * 0.52);
        else { g.fillRect(x + cw * 0.12, y + rh * 0.14, cw * 0.34, rh * 0.42); g.fillRect(x + cw * 0.54, y + rh * 0.14, cw * 0.34, rh * 0.42); }
      } else {
        g.fillStyle = '#c8c8c8'; g.fillRect(x, y, 5, rh); g.fillRect(x, y + rh * 0.70, cw, rh * 0.30);
        g.fillStyle = '#606060'; g.fillRect(x + 8, y + 4, cw - 16, rh * 0.64);
      }
    }
  });
  return {
    albedo: texFromCanvas(alb, { srgb: true }), emissive: texFromCanvas(em, { srgb: true }),
    rough: texFromCanvas(rg, {}), normal: heightToNormal(ht, 1.5)
  };
}

// ------------------------------------------------------------------ 전체 텍스처 빌드
export function buildTextures() {
  const T = {};
  // 0) 공용 절차적 fbm 노이즈 (R 거침 · G 미세 · B 중간)
  T.procNoise = (function () {
    const w = 256, h = 256, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); const img = g.createImageData(w, h);
    const rnd = rng(24680); const grids = {};
    function lattice(G) { if (!grids[G]) { const L = new Float32Array(G * G); for (let i = 0; i < G * G; i++) L[i] = rnd(); grids[G] = L; } return grids[G]; }
    function sample(G, u, v) {
      const L = lattice(G); const x = u * G, y = v * G;
      const x0 = Math.floor(x) % G, y0 = Math.floor(y) % G, x1 = (x0 + 1) % G, y1 = (y0 + 1) % G;
      const fx = x - Math.floor(x), fy = y - Math.floor(y);
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const a = L[y0 * G + x0], b = L[y0 * G + x1], cc = L[y1 * G + x0], d = L[y1 * G + x1];
      const top = a + (b - a) * sx, bot = cc + (d - cc) * sx;
      return top + (bot - top) * sy;
    }
    function fbm(u, v, base, oct) { let s = 0, a = 0.5, f = base, n = 0; for (let o = 0; o < oct; o++) { s += a * sample(f, u, v); n += a; f *= 2; a *= 0.5; } return s / n; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h, i = (y * w + x) * 4;
      img.data[i] = Math.round(fbm(u, v, 4, 4) * 255);
      img.data[i + 1] = Math.round(fbm(u, v, 24, 3) * 255);
      img.data[i + 2] = Math.round(fbm(u, v, 8, 3) * 255);
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    return t;
  })();
  SHARED.uNoiseTex.value = T.procNoise;

  // 1) 콘크리트 (다이빙 타워 · 상판)
  const concreteAlbedoCv = makeCanvas(256, 256, (g, w, h) => {
    const rnd = rng(8801);
    g.fillStyle = '#99a4b1'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 44; i++) {
      const x = rnd() * w, y = rnd() * h, r = 8 + rnd() * 42, dark = rnd() < 0.82;
      const a = (dark ? 0.08 + rnd() * 0.14 : 0.04 + rnd() * 0.05).toFixed(3);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, dark ? 'rgba(40,52,70,' + a + ')' : 'rgba(255,255,255,' + a + ')');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, r * (0.7 + rnd() * 0.8), r * (0.5 + rnd() * 0.7), rnd() * 3, 0, TAU); g.fill();
    }
    g.fillStyle = 'rgba(40,52,70,0.35)';
    for (let y = 0; y < h; y += 64) g.fillRect(0, y, w, 2);
    for (let x = 0; x < w; x += 128) g.fillRect(x, 0, 2, h);
    for (let i = 0; i < 14; i++) {
      const x = rnd() * w; const len = 30 + rnd() * 90;
      const gr = g.createLinearGradient(0, 0, 0, len);
      gr.addColorStop(0, 'rgba(50,66,88,0.22)'); gr.addColorStop(1, 'rgba(50,66,88,0)');
      g.fillStyle = gr; g.fillRect(x, 0, 4 + rnd() * 10, len);
    }
    for (let i = 0; i < 900; i++) {
      const v = rnd() < 0.5 ? 255 : 30;
      g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.03 + rnd() * 0.09).toFixed(3) + ')';
      const s = 0.7 + rnd() * 2.2;
      g.fillRect(rnd() * w, rnd() * h, s, s);
    }
    grainCanvas(g, w, h, 11, 991);
  });
  const concreteHtCv = makeCanvas(256, 256, (g, w, h) => {
    const rnd = rng(4411);
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 64) { g.fillStyle = 'rgba(20,20,20,0.9)'; g.fillRect(0, y, w, 3); }
    for (let x = 0; x < w; x += 128) { g.fillStyle = 'rgba(20,20,20,0.85)'; g.fillRect(x, 0, 3, h); }
    for (let i = 0; i < 2200; i++) { const v = 96 + Math.floor(rnd() * 64); g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.6)'; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); }
    for (let i = 0; i < 40; i++) { const x = rnd() * w, y = rnd() * h, r = 3 + rnd() * 9; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(20,20,20,0.55)'); gr.addColorStop(1, 'rgba(128,128,128,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
  });
  const concreteRoughCv = makeCanvas(256, 256, (g, w, h) => {
    const rnd = rng(7723);
    g.fillStyle = '#d6d6d6'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 42; i++) { const x = rnd() * w, y = rnd() * h, r = 8 + rnd() * 26; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(40,40,40,0.75)'); gr.addColorStop(1, 'rgba(214,214,214,0)'); g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, r, r * 0.7, rnd() * 3, 0, TAU); g.fill(); }
    for (let i = 0; i < 600; i++) { const v = rnd() < 0.5 ? 240 : 150; g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.5)'; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); }
  });
  T.concreteAlbedo = texFromCanvas(concreteAlbedoCv, { srgb: true });
  T.concreteNormal = heightToNormal(concreteHtCv, 2.4);
  T.concreteRough = texFromCanvas(concreteRoughCv, {});

  // 2) 유리 커튼월 (초고층 스카이스크래퍼) — 4층×4창 타일
  const CELL = 64;
  const glassEmissiveCv = makeCanvas(256, 256, (g, w, h) => {
    const rnd = rng(5151);
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const x = c * CELL, y = r * CELL;
      if (rnd() < 0.42) {
        const warm = rnd() < 0.6;
        const a = 0.35 + rnd() * 0.65;
        const gr = g.createLinearGradient(x, y, x, y + CELL);
        gr.addColorStop(0, warm ? 'rgba(255,214,140,' + a + ')' : 'rgba(190,235,255,' + a + ')');
        gr.addColorStop(1, warm ? 'rgba(255,170,80,' + a * 0.75 + ')' : 'rgba(120,200,255,' + a * 0.75 + ')');
        g.fillStyle = gr; g.fillRect(x + 7, y + 8, CELL - 14, CELL - 16);
        g.fillStyle = 'rgba(0,0,0,0.35)';
        const bh = 4 + rnd() * 16;
        g.fillRect(x + 7, y + 8, CELL - 14, bh * 0.5);
        if (rnd() < 0.5) g.fillRect(x + 7 + rnd() * 30, y + 30, 10 + rnd() * 12, CELL - 38);
      }
    }
  });
  const glassAlbedoCv = makeCanvas(256, 256, (g, w, h) => {
    const rnd = rng(8201);
    g.fillStyle = '#131c2c'; g.fillRect(0, 0, w, h);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const x = c * CELL, y = r * CELL;
      const b = 0.75 + rnd() * 0.5;
      const gr = g.createLinearGradient(x, y, x + 8, y + CELL);
      gr.addColorStop(0, 'rgb(' + Math.round(38 * b) + ',' + Math.round(86 * b) + ',' + Math.round(138 * b) + ')');
      gr.addColorStop(0.55, 'rgb(' + Math.round(70 * b) + ',' + Math.round(134 * b) + ',' + Math.round(196 * b) + ')');
      gr.addColorStop(1, 'rgb(' + Math.round(24 * b) + ',' + Math.round(62 * b) + ',' + Math.round(108 * b) + ')');
      g.fillStyle = gr; g.fillRect(x + 5, y + 6, CELL - 10, CELL - 12);
      g.fillStyle = 'rgba(220,245,255,0.16)';
      g.beginPath(); g.moveTo(x + 8, y + 6); g.lineTo(x + 30, y + 6); g.lineTo(x + 8, y + 40); g.closePath(); g.fill();
    }
    g.fillStyle = '#1b2740';
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { g.fillRect(c * CELL, r * CELL, CELL, 6); g.fillRect(c * CELL, r * CELL, 5, CELL); }
  });
  const glassRoughCv = makeCanvas(256, 256, (g, w, h) => {
    const rnd = rng(9090);
    g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, w, h);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const dirty = rnd() < 0.25;
      const v = dirty ? 120 + Math.floor(rnd() * 50) : 16 + Math.floor(rnd() * 20);
      g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
      g.fillRect(c * CELL + 5, r * CELL + 6, CELL - 10, CELL - 12);
    }
  });
  const glassHtCv = makeCanvas(256, 256, (g, w, h) => {
    g.fillStyle = '#3a3a3a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e8e8e8';
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { g.fillRect(c * CELL, r * CELL, CELL, 7); g.fillRect(c * CELL, r * CELL, 6, CELL); }
  });
  T.glassAlbedo = texFromCanvas(glassAlbedoCv, { srgb: true });
  T.glassEmissive = texFromCanvas(glassEmissiveCv, { srgb: true });
  T.glassRough = texFromCanvas(glassRoughCv, {});
  T.glassNormal = heightToNormal(glassHtCv, 2.0);

  // 3) 금속 (철골·난간·첨탑)
  const metalHtCv = makeCanvas(128, 128, (g, w, h) => {
    const rss = rng(8822);
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 120; i++) { const y = Math.floor(rss() * h); const v = 90 + Math.floor(rss() * 80); g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.5)'; g.fillRect(0, y, w, 1 + rss() * 2); }
    for (let i = 0; i < 26; i++) { const x = rss() * w, y = rss() * h, r = 2 + rss() * 4; g.fillStyle = 'rgba(230,230,230,0.75)'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
  });
  const metalRoughCv = makeCanvas(128, 128, (g, w, h) => {
    const rss = rng(6621);
    g.fillStyle = '#6c6c6c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) { const v = 70 + Math.floor(rss() * 120); g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.55)'; const r = 4 + rss() * 18; g.beginPath(); g.ellipse(rss() * w, rss() * h, r, r * 0.8, rss() * 3, 0, TAU); g.fill(); }
  });
  T.metalNormal = heightToNormal(metalHtCv, 2.0);
  T.metalRough = texFromCanvas(metalRoughCv, {});

  // 4) 천/피부 (다이버 슈트)
  const clothHtCv = makeCanvas(128, 128, (g, w, h) => {
    const rss = rng(4242);
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 3200; i++) {
      const light = rss() < 0.5, v = light ? 150 + Math.floor(rss() * 70) : 70 + Math.floor(rss() * 50);
      g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.6)';
      const s = 0.7 + rss() * 1.8;
      g.beginPath(); g.ellipse(rss() * w, rss() * h, s, s * (0.5 + rss() * 0.9), rss() * Math.PI, 0, TAU); g.fill();
    }
  });
  const clothRoughCv = makeCanvas(128, 128, (g, w, h) => {
    const rss = rng(5142);
    g.fillStyle = '#c4c4c4'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2200; i++) { const v = 120 + Math.floor(rss() * 110); g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.55)'; const s = 0.8 + rss() * 2.0; g.beginPath(); g.ellipse(rss() * w, rss() * h, s, s * 0.6, rss() * Math.PI, 0, TAU); g.fill(); }
  });
  T.clothNormal = heightToNormal(clothHtCv, 2.0);
  T.clothRough = texFromCanvas(clothRoughCv, {});

  // 4b) v2.2 피부용 부드러운 노멀 (천 직물 대신 미세한 스킨 결)
  const skinHtCv = makeCanvas(128, 128, (g, w, h) => {
    const rss = rng(9911);
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) { const v = 122 + Math.floor(rss() * 14); g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.30)'; const s = 1.6 + rss() * 3.4; g.beginPath(); g.arc(rss() * w, rss() * h, s, 0, TAU); g.fill(); }
  });
  T.skinNormal = heightToNormal(skinHtCv, 0.7);

  // 4c) 앞머리(수모 밑 잔머리) 데칼 텍스처
  T.bangsTex = (function () {
    const cv = makeCanvas(256, 64, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const rss = rng(3131);
      const grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, '#3a2617'); grd.addColorStop(1, '#2a1a0f');
      g.fillStyle = grd;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(w, 0);
      for (let i = 24; i >= 0; i--) {
        const x = i / 24 * w;
        const dip = 0.34 + 0.22 * Math.abs(Math.sin(i * 1.7 + 0.5)) + 0.10 * rss();
        g.lineTo(x, h * clamp(dip, 0.2, 0.9));
      }
      g.closePath(); g.fill();
    });
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  })();

  // 4d) 배치기 붉은 손자국 데칼 텍스처
  T.handprintTex = (function () {
    const cv = makeCanvas(256, 256, (g, w, h) => drawHandprint(g, w, h));
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  })();

  // 5) 수영장 벽 타일 — v5.1: 깊은 네이비 모자이크 + 저대비 줄눈 (수면 대비 강화)
  T.tileAlbedo = texFromCanvas(makeCanvas(256, 256, (g, w, h) => {
    const rss = rng(3311);
    const pal = ['#0a2550', '#0c2c5e', '#0e356c', '#082046', '#113d7a', '#0b2a5a'];
    for (let y = 0; y < h; y += 16) for (let x = 0; x < w; x += 16) {
      g.fillStyle = pal[Math.floor(rss() * pal.length)];
      g.fillRect(x + 1, y + 1, 14, 14);
      g.fillStyle = 'rgba(120,190,255,0.07)'; g.fillRect(x + 1, y + 1, 14, 2);
    }
    g.strokeStyle = 'rgba(3,12,30,0.55)'; g.lineWidth = 1.2;
    for (let y = 0; y <= h; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    for (let x = 0; x <= w; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  }), { srgb: true });

  // 6) 광장 데크(도심 바닥) — v5.1: 따뜻한 베이지/샌드 석재 파벌 + 배수 그레이팅 띠
  T.deckAlbedo = texFromCanvas(makeCanvas(256, 256, (g, w, h) => {
    const rss = rng(7171);
    g.fillStyle = '#b39b74'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 64) for (let x = 0; x < w; x += 64) {
      const v = rss();
      g.fillStyle = 'rgb(' + Math.round(198 + v * 26) + ',' + Math.round(175 + v * 24) + ',' + Math.round(133 + v * 22) + ')';
      g.fillRect(x + 2, y + 2, 60, 60);
      g.fillStyle = 'rgba(255,248,232,0.16)'; g.fillRect(x + 2, y + 2, 60, 3);
      g.fillStyle = 'rgba(96,76,48,0.12)'; g.fillRect(x + 2, y + 59, 60, 3);
      for (let i = 0; i < 5; i++) { g.fillStyle = 'rgba(120,96,62,' + (0.05 + rss() * 0.06) + ')'; g.fillRect(x + 4 + rss() * 50, y + 6 + rss() * 48, 2 + rss() * 12, 1 + rss()); }
    }
    g.strokeStyle = 'rgba(112,88,56,0.62)'; g.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) { g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); }
    // 배수 그레이팅 띠
    g.fillStyle = 'rgba(126,104,72,0.75)';
    for (let i = 0; i < w; i += 8) g.fillRect(i, 0, 4, 4);
    for (let i = 0; i < 600; i++) { const v = rss() < 0.5 ? 255 : 70; g.fillStyle = 'rgba(' + v + ',' + (v - 12) + ',' + Math.max(0, v - 40) + ',0.06)'; g.fillRect(rss() * 256, rss() * 256, 2, 2); }
  }), { srgb: true });
  T.deckAlbedo.repeat.set(1, 1);   // v5.1: 데크 링(수영장 가장자리 30.15m → 52m) 월드 스케일

  // 6a) v5.1 공원 잔디 — 싱그러운 초록 잔디(명암 변주·잔디 결·은은한 깎은 줄무늬)
  T.lawnAlbedo = texFromCanvas(makeCanvas(512, 512, (g, w, h) => {
    const rss = rng(8383);
    g.fillStyle = '#3a8236'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 64) { g.fillStyle = (Math.floor(x / 64) % 2 === 0) ? 'rgba(190,240,130,0.08)' : 'rgba(12,54,20,0.09)'; g.fillRect(x, 0, 64, h); }
    for (let i = 0; i < 260; i++) {
      const x = rss() * w, y = rss() * h, r = 8 + rss() * 34, light = rss() < 0.5;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, light ? 'rgba(104,186,76,0.20)' : 'rgba(20,62,26,0.26)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
    for (let i = 0; i < 9000; i++) {
      const x = rss() * w, y = rss() * h, l = 2 + rss() * 5;
      g.strokeStyle = (rss() < 0.5 ? 'rgba(128,206,84,' : 'rgba(24,80,30,') + (0.16 + rss() * 0.22) + ')';
      g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rss() - 0.5) * 2.4, y - l); g.stroke();
    }
    for (let i = 0; i < 26; i++) { const x = rss() * w, y = rss() * h, r = 3 + rss() * 10; g.fillStyle = 'rgba(150,136,74,' + (0.08 + rss() * 0.10) + ')'; g.beginPath(); g.ellipse(x, y, r, r * 0.7, rss() * 3, 0, TAU); g.fill(); }
  }), { srgb: true });
  T.lawnAlbedo.repeat.set(1, 1);

  // 6b-pre) v5.1 수영장 코핑 — 밝은 따뜻한 아이보리/베이지 석재(석재 이음매·미세 결)
  T.copingAlbedo = texFromCanvas(makeCanvas(256, 256, (g, w, h) => {
    const rss = rng(8484);
    g.fillStyle = '#e6d6b5'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 64) for (let x = 0; x < w; x += 64) {
      const v = rss();
      g.fillStyle = 'rgb(' + Math.round(224 + v * 14) + ',' + Math.round(206 + v * 12) + ',' + Math.round(172 + v * 12) + ')';
      g.fillRect(x + 1, y + 1, 62, 62);
      for (let i = 0; i < 4; i++) { g.fillStyle = 'rgba(176,152,112,' + (0.08 + rss() * 0.08) + ')'; g.fillRect(x + 4 + rss() * 50, y + 6 + rss() * 44, 6 + rss() * 20, 1.4); }
    }
    g.strokeStyle = 'rgba(150,126,88,0.55)'; g.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) { g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); }
  }), { srgb: true });
  T.copingAlbedo.repeat.set(1, 1);

  // 6b) v3.0 광장 포장(링 바깥 도시 연결부) — 밝은 석재 타일 + 조경 띠
  T.plazaAlbedo = texFromCanvas(makeCanvas(512, 512, (g, w, h) => {
    const rss = rng(7272);
    g.fillStyle = '#9c9a94'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 32) {
      const v = 138 + Math.floor(rss() * 26);
      g.fillStyle = 'rgb(' + v + ',' + (v - 2) + ',' + (v - 8) + ')';
      g.fillRect(x + 1, y + 1, 30, 30);
    }
    g.fillStyle = 'rgba(54,118,72,0.9)'; g.beginPath(); g.arc(w * 0.5, h * 0.5, w * 0.09, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(230,230,220,0.5)'; g.lineWidth = 3; g.beginPath(); g.arc(w * 0.5, h * 0.5, w * 0.16, 0, TAU); g.stroke();
  }), { srgb: true });
  T.plazaAlbedo.repeat.set(6, 6);

  // 6c) v3.0 도심 지면 지도 (도로망·차선·횡단보도·공원·강)
  T.cityGround = makeCityGround();
  // 6d) v3.0 수영장 바닥 (타일 + 레인 라인)
  T.poolFloor = makePoolFloor();

  // 7) 도심 빌딩(원경 스카이라인)
  const cityEmCv = makeCanvas(128, 128, (g, w, h) => {
    const rss = rng(6061);
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (let y = 4; y < h; y += 10) for (let x = 4; x < w; x += 12) {
      if (rss() < 0.4) { g.fillStyle = rss() < 0.6 ? 'rgba(255,214,150,0.85)' : 'rgba(190,230,255,0.85)'; g.fillRect(x, y, 7, 5); }
    }
  });
  T.cityAlbedo = texFromCanvas(makeCanvas(128, 128, (g, w, h) => {
    const rss = rng(6161);
    g.fillStyle = '#26364f'; g.fillRect(0, 0, w, h);
    for (let y = 4; y < h; y += 10) for (let x = 4; x < w; x += 12) {
      const v = 28 + Math.floor(rss() * 48);
      g.fillStyle = 'rgb(' + v + ',' + (v + 16) + ',' + (v + 44) + ')';
      g.fillRect(x, y, 7, 5);
    }
  }), { srgb: true, repeat: [2, 5] });
  T.cityEmissive = texFromCanvas(cityEmCv, { srgb: true, repeat: [2, 5] });


// v5.0: 구름/위습 텍스처 가장자리 페이드 — 스프라이트 쿼드 직사각형 경계가 하늘에 비치지 않게 (destination-in)
function edgeFade(cv, fx, fy) {
  try {
    const g = cv.getContext('2d'), w = cv.width, h = cv.height;
    g.save(); g.globalCompositeOperation = 'destination-in';
    const gx = g.createLinearGradient(0, 0, w, 0);
    gx.addColorStop(0, 'rgba(0,0,0,0)'); gx.addColorStop(fx, 'rgba(0,0,0,1)'); gx.addColorStop(1 - fx, 'rgba(0,0,0,1)'); gx.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gx; g.fillRect(0, 0, w, h);
    const gy = g.createLinearGradient(0, 0, 0, h);
    gy.addColorStop(0, 'rgba(0,0,0,0)'); gy.addColorStop(fy, 'rgba(0,0,0,1)'); gy.addColorStop(1 - fy, 'rgba(0,0,0,1)'); gy.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gy; g.fillRect(0, 0, w, h);
    g.restore();
  } catch (e) {}
  return cv;
}

  // 8) 구름 · 광원 · 그림자 · 빛줄기 스프라이트
  T.cloud = new THREE.CanvasTexture(edgeFade(makeCanvas(256, 128, (g, w, h) => {
    const rss = rng(2020);
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 34; i++) {
      const x = w * (0.12 + rss() * 0.76), y = h * (0.3 + rss() * 0.45), rx = 18 + rss() * 46, ry = rx * (0.42 + rss() * 0.3);
      const gr = g.createRadialGradient(x, y - ry * 0.2, 0, x, y, rx);
      gr.addColorStop(0, 'rgba(255,255,255,' + (0.24 + rss() * 0.3).toFixed(2) + ')');
      gr.addColorStop(0.6, 'rgba(255,255,255,' + (0.08 + rss() * 0.12).toFixed(2) + ')');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.save(); g.translate(x, y); g.scale(1, ry / rx); g.translate(-x, -y);
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rx, 0, TAU); g.fill(); g.restore();
    }
  }), 0.14, 0.18));
  T.cloud.colorSpace = THREE.SRGBColorSpace;
  // v3.0 구름 고밀도 퍼프 (낙하 중 뚫고 지나가는 구름층용 — 밝은 상부·회색 하부 음영)
  T.cloudPuff = new THREE.CanvasTexture(edgeFade(makeCanvas(512, 256, (g, w, h) => {
    const rss = rng(2323);
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 55; i++) {
      const x = w * (0.10 + rss() * 0.80), y = h * (0.30 + rss() * 0.42), rx = 26 + rss() * 80, ry = rx * (0.42 + rss() * 0.30);
      const shade = 0.78 + rss() * 0.22;
      const gr = g.createRadialGradient(x, y - ry * 0.35, 0, x, y, rx);
      gr.addColorStop(0, 'rgba(255,255,255,' + (0.34 + rss() * 0.3).toFixed(2) + ')');
      gr.addColorStop(0.55, 'rgba(' + Math.round(236 * shade) + ',' + Math.round(242 * shade) + ',255,' + (0.14 + rss() * 0.16).toFixed(2) + ')');
      gr.addColorStop(1, 'rgba(210,225,245,0)');
      g.save(); g.translate(x, y); g.scale(1, ry / rx); g.translate(-x, -y);
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rx, 0, TAU); g.fill(); g.restore();
    }
    // 하단 회색 그림자
    const sh = g.createLinearGradient(0, h * 0.42, 0, h);
    sh.addColorStop(0, 'rgba(120,140,170,0)'); sh.addColorStop(1, 'rgba(100,120,155,0.28)');
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = sh; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'source-over';
  }), 0.10, 0.14));
  T.cloudPuff.colorSpace = THREE.SRGBColorSpace;
  // v3.0 슬립스트림/구름 안개용 위습
  T.wisp = new THREE.CanvasTexture(edgeFade(makeCanvas(256, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 7; i++) {
      const y = h * (0.25 + i * 0.08);
      const gr = g.createLinearGradient(0, 0, w, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.25 + i * 0.04, 'rgba(255,255,255,0.22)');
      gr.addColorStop(0.65, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.strokeStyle = gr; g.lineWidth = 2 + (i % 3);
      g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y - 8, w * 0.6, y + 10, w, y - 2); g.stroke();
    }
  }), 0.08, 0.22));
  T.wisp.colorSpace = THREE.SRGBColorSpace;
  T.halo = new THREE.CanvasTexture(makeCanvas(64, 64, (g, w, h) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }));
  T.shadowBlob = new THREE.CanvasTexture(makeCanvas(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }));
  T.ray = new THREE.CanvasTexture(makeCanvas(256, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) {
      const x0 = w * (0.16 + i * 0.085) + ((i % 3) - 1) * 6;
      const spread = (i - 4) * 0.055;
      const grd = g.createLinearGradient(w * 0.5, 0, w * 0.5 + spread * w, h);
      grd.addColorStop(0, 'rgba(255,255,255,0.5)');
      grd.addColorStop(0.5, 'rgba(255,255,255,0.16)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(x0 - 4 - i * 0.7, 0); g.lineTo(x0 + 4 + i * 0.7, 0);
      g.lineTo(x0 + spread * w * 1.5 + 34 + i * 4, h); g.lineTo(x0 + spread * w * 1.5 - 34 - i * 4, h);
      g.closePath(); g.fill();
    }
  }));
  T.ray.colorSpace = THREE.SRGBColorSpace;
  // v2.2 도심 파사드 세트 (커튼월 유리 / 사무 콘크리트 / 주거 / 랜드마크 유리)
  T.facadeGlass = makeFacadeSet('glass');
  T.facadeConc = makeFacadeSet('conc');
  T.facadeRes = makeFacadeSet('res');
  T.lotteTex = makeFacadeSet('lotte');
  // v4.3 2단계: T.burjTex(512² 구 파사드)는 고해상도 T.burjFacade 로 대체되어 제거(텍스처 메모리 절약)
  // v4.3 3단계: 도심 빌딩 옥상(방수 시트·콘크리트 슬래브) 텍스처 — 4×4 방수 패널 + 이음매 + 자갈 결 + 얼룩
  T.cityRoof = (function () {
    const SZ = 256, N = 4, cs = SZ / N;
    const rss = rng(7300);
    const cv = makeCanvas(SZ, SZ, (g, w, h) => {
      g.fillStyle = '#8d9196'; g.fillRect(0, 0, w, h);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const v = 128 + Math.floor(rss() * 26);
        g.fillStyle = 'rgb(' + v + ',' + (v + 2) + ',' + (v + 5) + ')';
        g.fillRect(i * cs + 2, j * cs + 2, cs - 4, cs - 4);
      }
      // 자갈·모래 결
      for (let i = 0; i < 2400; i++) { const v = 96 + Math.floor(rss() * 96); g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.32)'; g.fillRect(rss() * w, rss() * h, 2, 2); }
      // 방수 시트 이음매
      g.strokeStyle = 'rgba(44,48,54,0.55)'; g.lineWidth = 3;
      for (let k = 0; k <= N; k++) { g.beginPath(); g.moveTo(k * cs, 0); g.lineTo(k * cs, h); g.stroke(); g.beginPath(); g.moveTo(0, k * cs); g.lineTo(w, k * cs); g.stroke(); }
      // 누수·물때 얼룩
      for (let i = 0; i < 8; i++) { g.fillStyle = 'rgba(58,68,78,0.11)'; g.beginPath(); g.ellipse(rss() * w, rss() * h, 10 + rss() * 26, 8 + rss() * 18, rss() * 3, 0, TAU); g.fill(); }
    });
    const t = texFromCanvas(cv, { srgb: true });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  })();
  // 녹청(자유의 여신상) 세로 줄무늬 알베도
  T.patinaAlbedo = (function () {
    const cv = makeCanvas(256, 256, (g, w, h) => {
      const rss = rng(6021);
      g.fillStyle = '#63b89f'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 90; i++) {
        const x = rss() * w, ww = 2 + rss() * 9;
        g.fillStyle = rss() < 0.5 ? 'rgba(40,110,95,0.28)' : 'rgba(180,235,210,0.20)';
        g.fillRect(x, 0, ww, h);
      }
      for (let i = 0; i < 600; i++) { const v = rss() < 0.5 ? 235 : 40; g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.05)'; g.fillRect(rss() * w, rss() * h, 3, 3); }
    });
    return texFromCanvas(cv, { srgb: true });
  })();
  // v4.3 1단계: 여신상 녹청 전용 노멀 — 콘크리트 거푸집 가로줄(concreteNormal)을 쓰면 로브·팔에 수평 이음 홈처럼 줄무늬가 생기므로 부드러운 녹청 결만
  T.patinaNormal = (function () {
    const cv = makeCanvas(128, 128, (g, w, h) => {
      const rss = rng(6022);
      g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) { const v = 114 + Math.floor(rss() * 28); g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.5)'; const s = 1 + rss() * 3; g.beginPath(); g.ellipse(rss() * w, rss() * h, s, s * 0.5, 0, 0, TAU); g.fill(); }
    });
    return heightToNormal(cv, 0.5);
  })();
  // ====================================================================
  // v4.3 2단계: 롯데월드타워 다이아그리드 + 부르즈 할리파 고해상도 커튼월
  // ====================================================================
  // ② 롯데월드타워 사선 다이아그리드 오버레이 (알파 텍스처 — 타워 외피 위에 얹는 얇은 격자)
  T.lotteDiagrid = (function () {
    const SZ = 256;
    const cv = makeCanvas(SZ, SZ, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const line = (x0, y0, x1, y1, lw, col) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
      // 타일을 넘어 이어지는 두 방향 사선(합성 다이아몬드) — 128px 주기
      for (let k = -2; k <= 2; k++) {
        const o = k * 128;
        // 그림자 선(입체감)
        line(o + 4, 4, o + w + 4, h + 4, 9, 'rgba(18,44,72,0.42)');
        line(o + w + 4, 4, o + 4, h + 4, 9, 'rgba(18,44,72,0.42)');
      }
      for (let k = -2; k <= 2; k++) {
        const o = k * 128;
        // 금속 멀리언(하이라이트)
        line(o, 0, o + w, h, 5, 'rgba(232,244,255,0.92)');
        line(o + w, 0, o, h, 5, 'rgba(232,244,255,0.92)');
      }
      // 교차점 노드
      g.fillStyle = 'rgba(245,250,255,0.95)';
      for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
        const x = i * 128, y = j * 128; g.beginPath(); g.arc(x, y, 5, 0, TAU); g.fill();
      }
    });
    const t = texFromCanvas(cv, { srgb: true });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  })();
  // ③ 부르즈 할리파 고해상도 유리 커튼월 (1024² — 4베이 × 4개 층 = 16m × 16m 타일)
  //    알루미늄 세로 멀리언 + 수평 층선(스팬드럴) + 반사 유리 + 실내 블라인드
  T.burjFacade = (function () {
    const SZ = 1024, BAYS = 4, FLOORS = 4, bw = SZ / BAYS, fh = SZ / FLOORS;
    const rss = rng(8305);
    const alb = makeCanvas(SZ, SZ, (g) => {
      // 유리 바탕 — 하늘 반사 그라데이션(위 밝고 아래 살짝 짙음)
      const base = g.createLinearGradient(0, 0, 0, SZ);
      base.addColorStop(0, '#7ea9c9'); base.addColorStop(0.5, '#6a97ba'); base.addColorStop(1, '#5a86aa');
      g.fillStyle = base; g.fillRect(0, 0, SZ, SZ);
      const pal = ['#6f9fc4', '#83b1d3', '#5d8db2', '#93bcd9', '#77a5c8', '#55819f'];
      for (let r = 0; r < FLOORS; r++) for (let c = 0; c < BAYS; c++) {
        const x = c * bw, y = r * fh;
        // 판유리 1장 = 베이 폭 안에서 좌우 2장(짧은 멀리언으로 분할)
        for (let s = 0; s < 2; s++) {
          const px = x + s * bw / 2, pw = bw / 2;
          g.fillStyle = pal[Math.floor(rss() * pal.length)];
          g.fillRect(px + 3, y + 16, pw - 6, fh - 30);
          // 위→아래 하늘 반사 그라데이션
          const gr = g.createLinearGradient(0, y + 16, 0, y + fh - 14);
          gr.addColorStop(0, 'rgba(238,248,255,0.42)'); gr.addColorStop(0.45, 'rgba(210,235,255,0.10)'); gr.addColorStop(1, 'rgba(14,38,64,0.30)');
          g.fillStyle = gr; g.fillRect(px + 3, y + 16, pw - 6, fh - 30);
          // 실내 블라인드 · 사무실 불빛 실루엣
          if (rss() < 0.5) { g.fillStyle = 'rgba(18,40,66,0.26)'; g.fillRect(px + 4, y + 18, pw - 8, (fh - 32) * (0.10 + rss() * 0.30)); }
          if (rss() < 0.32) { g.fillStyle = 'rgba(255,232,186,0.18)'; g.fillRect(px + pw * (0.15 + rss() * 0.4), y + fh * 0.42, pw * 0.2, fh * 0.3); }
          // 판유리 사선 반사 하이라이트
          g.save(); g.beginPath(); g.rect(px + 3, y + 16, pw - 6, fh - 30); g.clip();
          g.fillStyle = 'rgba(232,246,255,0.13)'; g.beginPath();
          const o = (c * 37 + r * 53 + s * 29) % 60; g.moveTo(px + o - 10, y + fh); g.lineTo(px + o + pw * 0.5, y); g.lineTo(px + o + pw * 0.5 + 26, y); g.lineTo(px + o + 16, y + fh); g.closePath(); g.fill();
          g.restore();
          // 짧은 세로 멀리언(판 사이) — 알루미늄
          g.fillStyle = '#c9d8e4'; g.fillRect(px - 2, y + 14, 4, fh - 26);
        }
        // 긴 세로 멀리언(베이 경계) — 밝은 알루미늄 + 그림자
        g.fillStyle = '#e9f1f7'; g.fillRect(x - 5, y, 10, fh);
        g.fillStyle = 'rgba(20,40,60,0.55)'; g.fillRect(x + 5, y, 3, fh);
        g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x - 7, y, 2, fh);
      }
      // 수평 층선(스팬드럴) — 불투명 알루미늄 띠 + 상단 하이라이트/하단 그림자
      for (let r = 0; r <= FLOORS; r++) {
        const y = r * fh;
        g.fillStyle = '#cfdbe6'; g.fillRect(0, y - 7, SZ, 14);
        g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillRect(0, y - 7, SZ, 3);
        g.fillStyle = 'rgba(16,36,58,0.55)'; g.fillRect(0, y + 6, SZ, 4);
      }
      // 미세 노이즈
      for (let i = 0; i < 2600; i++) { const v = rss() < 0.5 ? 255 : 0; g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.03)'; g.fillRect(rss() * SZ, rss() * SZ, 3, 3); }
    });
    const em = makeCanvas(SZ, SZ, (g) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, SZ, SZ);
      const r2 = rng(8377);
      for (let r = 0; r < FLOORS; r++) for (let c = 0; c < BAYS; c++) {
        if (r2() < 0.10) {
          const x = c * bw, y = r * fh, s = r2() < 0.5 ? 0 : 1;
          g.fillStyle = r2() < 0.8 ? 'rgba(255,214,140,0.95)' : 'rgba(196,232,255,0.9)';
          g.fillRect(x + s * bw / 2 + 8, y + 22, bw / 2 - 16, fh - 44);
        }
      }
    });
    const ht = makeCanvas(SZ, SZ, (g) => {
      g.fillStyle = '#909090'; g.fillRect(0, 0, SZ, SZ);
      for (let r = 0; r < FLOORS; r++) for (let c = 0; c < BAYS; c++) {
        const x = c * bw, y = r * fh;
        g.fillStyle = '#f4f4f4'; g.fillRect(x - 5, y - 7, 10, fh + 14); g.fillRect(0, y - 7, SZ, 14);
        g.fillStyle = '#5a5a5a'; g.fillRect(x + bw / 2 - 2, y + 14, 4, fh - 26);
        g.fillStyle = '#b0b0b0'; g.fillRect(x + 3, y + 16, bw - 6, fh - 30);
      }
    });
    // 발광 맵은 512²로 줄여 업로드(드문 실내 불빛이라 해상도 여유)
    const emS = makeCanvas(512, 512, (g) => { g.drawImage(em, 0, 0, 512, 512); });
    return {
      albedo: texFromCanvas(alb, { srgb: true }), emissive: texFromCanvas(emS, { srgb: true }),
      normal: heightToNormal(ht, 1.8)
    };
  })();
  T.markers = {};
  S.tex = T;
  return T;
}

export function markerTex(text) {
  if (S.tex.markers[text]) return S.tex.markers[text];
  const cv = makeCanvas(768, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.font = "700 34px 'Noto Sans KR', sans-serif";
    g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(255,255,255,0.92)';
    g.shadowColor = 'rgba(0,10,30,0.85)'; g.shadowBlur = 6;
    g.fillText('--- ' + text, 6, 34);
  });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  S.tex.markers[text] = t;
  return t;
}

export function labelTex(text) {
  const cv = makeCanvas(560, 76, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.font = "700 36px 'Noto Sans KR', sans-serif";
    const tw = g.measureText(text).width + 22;
    const bw = Math.min(w - 6, tw + 56), x0 = (w - bw) / 2;
    g.fillStyle = 'rgba(4,16,42,0.62)'; roundRectPath(g, x0, 8, bw, h - 16, 28); g.fill();
    g.strokeStyle = 'rgba(190,230,255,0.9)'; g.lineWidth = 2.5; roundRectPath(g, x0, 8, bw, h - 16, 28); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff';
    g.shadowColor = 'rgba(0,10,30,0.7)'; g.shadowBlur = 4;
    g.fillText(text, w / 2, h / 2 + 2);
  });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
