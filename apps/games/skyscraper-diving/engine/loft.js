/* ============================================================================
   스카이스크래퍼 다이빙 v3.0 — loft.js
   Catmull-Rom 로프트 지오메트리 유틸 (다이버 바디·랜드마크 실루엣·데칼 패치 공용)
   ============================================================================ */
import { TAU, lerp } from './constants.js';

export function crv2(p0, p1, p2, p3, t) { const t2 = t * t, t3 = t2 * t; return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3); }

export function loftSample(keys, nRows) {
  keys = keys.slice().sort((a, b) => a[0] - b[0]);
  const K = keys.length, rows = [];
  for (let i = 0; i < nRows; i++) {
    const u = (nRows === 1 ? 0 : i / (nRows - 1)) * (K - 1);
    const k = Math.min(K - 2, Math.floor(u)), t = u - k;
    const a = keys[Math.max(0, k - 1)], b = keys[k], c = keys[k + 1], d = keys[Math.min(K - 1, k + 2)];
    rows.push([0, 1, 2, 3, 4].map(j => crv2(a[j] || 0, b[j] || 0, c[j] || 0, d[j] || 0, t)));
  }
  return rows;
}

// keys: [[y, rx, rz, ox, oz], ...] → 매끄러운 단면(초타원) 로프트 지오메트리
export function loftGeo(keys, nRows, seg, opt) {
  opt = opt || {};
  const rows = loftSample(keys, nRows);
  const e = opt.e || 2.0, N = seg;
  const pos = [], uv = [], idx = [];
  const uvU = opt.uvU || 1, uvV = opt.uvV || 0;
  for (let r = 0; r < rows.length; r++) {
    const y = rows[r][0], rx = Math.max(0.0012, rows[r][1]), rz = Math.max(0.0012, rows[r][2]), ox = rows[r][3] || 0, oz = rows[r][4] || 0;
    for (let i = 0; i < N; i++) {
      const th = i / N * TAU, cs = Math.cos(th), sn = Math.sin(th);
      const px = ox + rx * Math.sign(cs) * Math.pow(Math.abs(cs), 2 / e);
      const pz = oz + rz * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / e);
      pos.push(px, y, pz);
      uv.push((i / N) * uvU, uvV ? y / uvV : r / (rows.length - 1));
    }
  }
  for (let r = 0; r < rows.length - 1; r++) for (let i = 0; i < N; i++) {
    const a = r * N + i, b = r * N + (i + 1) % N, c = (r + 1) * N + i, d = (r + 1) * N + (i + 1) % N;
    idx.push(a, c, b, b, c, d);
  }
  const addCap = (r, top) => {
    const y = rows[r][0], ox = rows[r][3] || 0, oz = rows[r][4] || 0;
    const ci = pos.length / 3; pos.push(ox, y, oz); uv.push(0.5, top ? 1 : 0);
    for (let i = 0; i < N; i++) {
      const a = r * N + i, b = r * N + (i + 1) % N;
      if (top) idx.push(ci, b, a); else idx.push(ci, a, b);
    }
  };
  if (opt.capTop !== false) addCap(rows.length - 1, true);
  if (opt.capBottom !== false) addCap(0, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// 로프트 표면을 따라 붙는 데칼 패치(얼굴·붉은 자국) — uv(0..1, 0..1)로 캔버스 텍스처 매핑
export function patchGeo(keys, y0, y1, angHalf, grow, centerTheta, nY, nX, exp) {
  const rows = loftSample(keys, 110);
  const e = exp || 2.1, N = nX || 18, M = nY || 14;
  const at = (y) => {
    if (y <= rows[0][0]) return rows[0];
    if (y >= rows[rows.length - 1][0]) return rows[rows.length - 1];
    let lo = 0, hi = rows.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (rows[mid][0] <= y) lo = mid; else hi = mid; }
    const a = rows[lo], b = rows[hi], t = (y - a[0]) / Math.max(1e-6, b[0] - a[0]);
    return [y, lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t), lerp(a[4], b[4], t)];
  };
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= M; j++) {
    const v = j / M;                                  // 0 = 위(y1)
    const y = lerp(y1, y0, v);
    const r = at(y);
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const th = centerTheta - angHalf + u * 2 * angHalf;
      const cs = Math.cos(th), sn = Math.sin(th);
      const px = (r[3] || 0) + (r[1] + grow) * Math.sign(cs) * Math.pow(Math.abs(cs), 2 / e);
      const pz = (r[4] || 0) + (r[2] + grow) * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / e);
      pos.push(px, y, pz); uv.push(u, 1 - v);
    }
  }
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, c = a + (N + 1), d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const nrm = g.attributes.normal, vi = ((M >> 1) * (N + 1)) + (N >> 1);
  if (nrm.getX(vi) * Math.cos(centerTheta) + nrm.getZ(vi) * Math.sin(centerTheta) < 0) {
    const arr = g.index.array;
    for (let i = 0; i < arr.length; i += 3) { const t = arr[i + 1]; arr[i + 1] = arr[i + 2]; arr[i + 2] = t; }
    g.index.needsUpdate = true; g.computeVertexNormals();
  }
  return g;
}
