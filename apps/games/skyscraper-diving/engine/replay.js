/* ============================================================================
   스카이스크래퍼 다이빙 v4.9 — replay.js
   올림픽 피니시 리플레이: 낙하 중 매 프레임 고정 크기 타입드 배열(링버퍼)에 다이버 상태를 샘플링해 두고,
   입수 완료 + 결과 카드와 함께 수면 옆 중계 카메라(측면 로우 앵글)로 0.35배속 자동 1회 재생한 뒤 종료한다.
   (v5.1.1: 자동 루프 제거 — 1회 완주 시 결과 화면으로 자연 복귀, 수동 다시 보기는 같은 클립을 다시 1회 재생)
     · 샘플: wx(x) · visY(y) · rot(angle) · poseFactor · armSpread · ts(원래 timeScale) · t(실시간 초) · twist(v4.9 세로축 나사 회전)
     · 객체 할당 0 (Float32Array × 8) · 낙하 중 DOM 쓰기 0 유지
     · 클립: 입수 직전 max(preSec, 고도 maxAirY 이하) → 입수 → 스플래시 → 수중 잠수 초기(postSec)
     · 입수 교차 순간 스플래시·수면 파문·(우주)수증기·(러버덕)토스트를 다시 재생한다
     · 재생 중 물리(game.state==='finished')는 정지(game.replay.active) — 종료 시 스냅샷 복원
   ============================================================================ */
import { clamp, lerp, smoothstep, REPLAY, SLOW, P } from './constants.js';
import { S, RT, CAM, UI, HOOKS, W3D } from './state.js';
import { game, SPLASH, pxToWX, diverVisY } from './physics.js';
import { spawnSplash3, clearSplash3, spawnBubbleTrail } from './vfx.js';
import { setDiverMood } from './diver.js';

const N = REPLAY.ring;
const rT = new Float32Array(N), rWX = new Float32Array(N), rVY = new Float32Array(N), rROT = new Float32Array(N);
const rPOSE = new Float32Array(N), rARM = new Float32Array(N), rTS = new Float32Array(N), rTWIST = new Float32Array(N);

export const REP = {
  // 기록(링버퍼)
  head: 0, n: 0, recT: 0, recording: false, entryPending: false, entryT: -1, samples: 0,
  // 클립(논리 인덱스 k = 0..n-1, 오래된 순)
  I0: 0, I1: 0, clipT0: 0, clipT1: 0, clipLen: 0, entryK: 0,
  // 재생
  active: false, paused: false, playT: 0, loops: 0, crossed: false, curK: 0, bubAcc: 0, animScale: REPLAY.rate, ended: false,
  cur: { wx: 0, visY: 0, rot: 0, pose: 0, arm: 0, ts: 0.35, twist: 0 },
  snap: null,
  meta: null,
  cam: { px: 0, py: 0, pz: 0, tx: 0, ty: 0, tz: 0, fov: REPLAY.camFov },
  events: { crossings: 0, loops: 0, splashes: 0, bubbles: 0 }
};

function idxAt(k) { return (REP.head - REP.n + k + N * 2) % N; }
function tAt(k) { return rT[idxAt(k)]; }

// ------------------------------------------------------------------ 기록 시작/정지 (launch · reset)
export function replayBegin() {
  REP.head = 0; REP.n = 0; REP.recT = 0; REP.recording = true; REP.entryPending = false; REP.entryT = -1; REP.samples = 0;
  REP.active = false; REP.paused = false; game.replay.active = false; game.replay.paused = false;
  REP.crossed = false; REP.loops = 0; REP.curK = 0; REP.bubAcc = 0; REP.ended = false;
  if (HOOKS.replayUI) { try { HOOKS.replayUI(); } catch (e) {} }
}
export function replayReset() {
  REP.recording = false; REP.n = 0; REP.head = 0; REP.recT = 0; REP.entryT = -1; REP.entryPending = false;
  REP.active = false; REP.paused = false; game.replay.active = false; game.replay.paused = false;
  REP.snap = null; REP.meta = null; REP.crossed = false; REP.ended = false;
  if (HOOKS.replayUI) { try { HOOKS.replayUI(); } catch (e) {} }
}

// ------------------------------------------------------------------ 매 프레임 샘플링 (physics.update 끝 · 고정 배열 · 할당 0)
export function replayTick(rawDt) {
  if (!REP.recording) return;
  const st = game.state;
  if (st !== 'diving' && st !== 'finished') return;
  if (st === 'finished' && game.replay.active) { REP.recording = false; return; }
  REP.recT += (rawDt || 0.0167);
  const i = REP.head;
  rT[i] = REP.recT;
  rWX[i] = pxToWX(game.diver.x);
  rVY[i] = diverVisY();
  rROT[i] = game.diver.angle;
  rPOSE[i] = game.diver.poseFactor || 0;
  rARM[i] = game.diver.armSpread || 0;
  rTS[i] = game.timeScale || 1;
  rTWIST[i] = game.diver.twist || 0;   // v4.9 🌪️ 트위스트(세로축 나사 회전) 재연용
  REP.head = (i + 1) % N;
  if (REP.n < N) REP.n++;
  REP.samples++;
  if (REP.entryPending) {
    REP.entryPending = false;
    REP.entryT = REP.recT;
    REP.entryK = REP.n - 1;
  }
}

// 입수 순간(main 의 HOOKS.onEntry3D)에서 호출 — 이번 프레임 샘플이 입수 샘플이 된다
export function replayMarkEntry(entry) {
  REP.entryPending = true;
  const e = entry || game.entry || {};
  REP.meta = {
    wx: pxToWX(game.diver.x), vyAbs: Math.abs(game.diver.vy), splashSize: e.splashSize == null ? 60 : e.splashSize,
    isRip: !!e.isRipEntry, duckPassed: !!e.duckPassed, mood: e.mood || 'ok', flopType: e.flopType || null,
    charred: !!e.charred, steam: !!e.steam, space: !!e.space
  };
}

// ------------------------------------------------------------------ 재생 시작 (결과 카드 표시 순간)
export function replayStart() {
  // v5.1.1: 자동 1회 재생이 끝난 뒤에도 같은 클립을 수동으로 다시 1회 재생할 수 있다 (리셋 시 entryT·버퍼가 비워짐)
  if (REP.active) return false;
  if (!REP.recording && !(REP.n >= 4 && REP.entryT >= 0)) return false;
  if (REP.entryT < 0 || REP.n < 4) return false;
  REP.recording = false;
  const n = REP.n;
  // 입수 샘플 k 찾기 (시간 기준)
  let ek = REP.entryK; if (ek < 0 || ek >= n) ek = n - 1;
  for (let k = n - 1; k >= 0; k--) { if (rT[idxAt(k)] <= REP.entryT + 1e-6) { ek = k; break; } }
  REP.entryK = ek;
  // 클립 시작: (a) entryT - preSec 보다 뒤, (b) 고도 maxAirY 이하인 첫 샘플
  let k0 = 0;
  while (k0 < ek && rT[idxAt(k0)] < REP.entryT - REPLAY.preSec) k0++;
  while (k0 < ek && rVY[idxAt(k0)] > REPLAY.maxAirY) k0++;
  // 클립 끝: entryT + postSec 이내 마지막 샘플 (기록된 마지막 샘플까지)
  let k1 = ek;
  while (k1 + 1 < n && rT[idxAt(k1 + 1)] <= REP.entryT + REPLAY.postSec) k1++;
  REP.I0 = k0; REP.I1 = k1;
  REP.clipT0 = rT[idxAt(k0)]; REP.clipT1 = rT[idxAt(k1)];
  REP.clipLen = Math.max(0.05, REP.clipT1 - REP.clipT0);
  if (REP.clipT1 - REP.entryT < 0.05) { REP.clipT1 = REP.entryT + 0.05; REP.clipLen = REP.clipT1 - REP.clipT0; }
  REP.playT = REP.clipT0; REP.curK = k0; REP.crossed = false; REP.loops = 0; REP.bubAcc = 0; REP.ended = false;
  REP.active = true; REP.paused = false; REP.animScale = REPLAY.rate;
  game.replay.active = true; game.replay.paused = false;
  // 실시간 다이버 상태 스냅샷 (리플레이 종료 시 복원)
  const dv = game.diver;
  REP.snap = { x: dv.x, y: dv.y, angle: dv.angle, pose: dv.poseFactor, arm: dv.armSpread, twist: dv.twist || 0, yaw: dv.yaw || 0, vx: dv.vx, vy: dv.vy, angVel: dv.angularVel };
  // 실시간 스플래시 정리 → 리플레이가 다시 스폰
  SPLASH.active = false; SPLASH.camK = 0;
  if (S.waterUni) S.waterUni.uSplashT.value = -100;
  if (W3D.ok) { try { clearSplash3(); } catch (e) {} }
  CAM.init = false;
  setDiverMood('focus', false, false);
  if (HOOKS.replayUI) { try { HOOKS.replayUI(); } catch (e) {} }
  return true;
}

export function replayTogglePause() {
  if (!REP.active) return false;
  REP.paused = !REP.paused; game.replay.paused = REP.paused;
  if (HOOKS.replayUI) { try { HOOKS.replayUI(); } catch (e) {} }
  return REP.paused;
}

export function replayStop() {
  if (!REP.active) return false;
  REP.active = false; REP.paused = false; game.replay.active = false; game.replay.paused = false;
  const s = REP.snap, dv = game.diver;
  if (s) { dv.x = s.x; dv.y = s.y; dv.angle = s.angle; dv.poseFactor = s.pose; dv.armSpread = s.arm; dv.twist = s.twist || 0; dv.yaw = s.yaw; dv.vx = s.vx; dv.vy = s.vy; dv.angularVel = s.angVel; }
  if (W3D.ok) { try { clearSplash3(); } catch (e) {} }
  if (S.waterUni) S.waterUni.uSplashT.value = -100;
  const e = game.entry;
  setDiverMood(e ? e.mood : 'focus', e ? e.flopType : false, e ? e.charred : false);
  CAM.init = false;
  if (HOOKS.replayUI) { try { HOOKS.replayUI(); } catch (e) {} }
  return true;
}

// ------------------------------------------------------------------ 샘플 보간
const cur = REP.cur;
function sampleAt(T) {
  let k = REP.curK; if (k < REP.I0) k = REP.I0; if (k > REP.I1 - 1) k = REP.I1 - 1;
  while (k < REP.I1 - 1 && rT[idxAt(k + 1)] <= T) k++;
  REP.curK = k;
  const a = idxAt(k), kb = Math.min(k + 1, REP.I1), b = idxAt(kb);
  const ta = rT[a], tb = rT[b];
  const u = tb > ta ? clamp((T - ta) / (tb - ta), 0, 1) : 0;
  cur.wx = lerp(rWX[a], rWX[b], u);
  cur.visY = lerp(rVY[a], rVY[b], u);
  cur.rot = lerp(rROT[a], rROT[b], u);
  cur.pose = lerp(rPOSE[a], rPOSE[b], u);
  cur.arm = lerp(rARM[a], rARM[b], u);
  cur.twist = lerp(rTWIST[a], rTWIST[b], u);
  cur.ts = rTS[a];
  cur.u = u; cur.k = k;
}

// 입수 교차 연출 재생 (스플래시·수면 파문·수증기·러버덕·표정)
function crossingFx() {
  REP.crossed = true; REP.events.crossings++;
  const M = REP.meta; if (!M) return;
  const wx = M.wx;
  if (W3D.ok) {
    if (S.waterUni) { S.waterUni.uSplashPos.value.set(wx, 0, 0); S.waterUni.uSplashT.value = S.animT || 0; }
    CAM.shake = 0.16;
    const dv = game.diver, vySave = dv.vy;
    dv.vy = M.vyAbs;
    try { spawnSplash3(wx, 0, M.splashSize, M.isRip); } catch (e) {}
    dv.vy = vySave;
    REP.events.splashes++;
    if (M.steam && game.spaceMode && HOOKS.replaySteam) { try { HOOKS.replaySteam(wx, M.splashSize, M.isRip); } catch (e) {} }
  }
  try { setDiverMood(M.mood, M.flopType, M.charred); } catch (e) {}
  if (M.duckPassed && HOOKS.replayDuck) { try { HOOKS.replayDuck(); } catch (e) {} }
}

// ------------------------------------------------------------------ 재생 한 프레임 (render3D 에서 updateDiver3 전에 호출)
export function replayFrame(rawDt) {
  if (!REP.active) return 0;
  const raw = rawDt || 0.0167;
  if (!REP.paused) {
    REP.playT += raw * REPLAY.rate;
    if (REP.playT >= REP.clipT1) {
      // v5.1.1: 자동 루프 제거 — 딱 1회 재생 후 종료(결과 화면 유지). replayStop 이 스냅샷·카메라·UI 를 복원한다.
      REP.playT = REP.clipT1;
      REP.ended = true;
      replayStop();
      return 0;
    }
    sampleAt(REP.playT);
    if (!REP.crossed && REP.playT >= REP.entryT) crossingFx();
    // 수중 기포 트레일(가볍게) — 입수 후 수면 아래로 내려가는 동안
    if (REP.crossed && cur.visY < -0.35 && W3D.ok && S.splState && S.splState.age >= 0) {
      REP.bubAcc += raw;
      if (REP.bubAcc > 0.07) {
        REP.bubAcc = 0;
        REP.events.bubbles += spawnBubbleTrail(cur.wx, cur.visY - 0.1, 0.05, 1 + (Math.random() < 0.5 ? 1 : 0), 1.0);
      }
    }
  }
  // 기록값을 game.diver 에 반영 → updateDiver3/poseDiver 가 그대로 그린다
  const dv = game.diver;
  dv.x = cur.wx * P.meterScale + game.board.x;
  dv.y = game.waterLevel - cur.visY * P.meterScale;
  dv.angle = cur.rot;
  dv.poseFactor = cur.pose;
  dv.armSpread = cur.arm;
  dv.twist = cur.twist;
  dv.yaw = 0;
  dv.angularVel = 0;
  return raw * REPLAY.rate * (REP.paused ? 0 : 1);   // 이번 프레임의 리플레이 애니메이션 시간(초) — render3D 가 S.animT/스플래시에 사용
}

// ------------------------------------------------------------------ 중계 카메라 (측면 로우 앵글 · 수면 옆)
export function replayCamUpdate(out) {
  const c = REP.cur; if (!c) return null;
  const sx = REP.meta ? REP.meta.wx : c.wx;
  const h = c.visY;
  const ha = Math.max(0, h);
  // A) 공중 중계: 수면 옆 로우 앵글에서 시작해 다이버가 높으면 따라 넓어진다(물과 다이버가 함께 프레임에)
  // 수영장 레인 로프(z=±7.2·14.4·21.6)를 피해 z 5.0 에서 출발한다
  const ax = sx - 5.2, ay = 0.85 + 0.30 * ha, az = 5.0 + 0.80 * ha;
  const alx = sx + 0.10, aly = 0.9 + 0.48 * ha, alz = 0;
  // B) 수중: 수면 바로 아래에서 측면으로 잠수 구간을 따라간다
  const hw = Math.min(0, h);
  const bx = sx - 4.4, by = -0.25 + 0.5 * hw, bz = 5.0;
  const blx = sx + 0.15, bly = Math.min(-0.05, hw * 0.85 + 0.15), blz = 0;
  const kA = smoothstep(-0.6, 0.25, h);
  out.px = lerp(bx, ax, kA); out.py = lerp(by, ay, kA); out.pz = lerp(bz, az, kA);
  out.tx = lerp(blx, alx, kA); out.ty = lerp(bly, aly, kA); out.tz = 0;
  out.fov = REPLAY.camFov;
  return out;
}

// 검증용: 렌더 없이 리플레이 재생만 n 프레임 진행 (rawDt 기본 1/60초 — 실제 60fps 와 같은 시간 진행)
export function replayStep(n, rawDt) {
  const dt = rawDt || 0.016667;
  let k = 0;
  for (let i = 0; i < (n | 0); i++) { replayFrame(dt); k++; }
  return { steps: k, playT: +REP.playT.toFixed(3), loops: REP.loops, crossed: REP.crossed, active: REP.active, ended: REP.ended, cur: { wx: +cur.wx.toFixed(2), visY: +cur.visY.toFixed(2), rot: +cur.rot.toFixed(3), twist: +cur.twist.toFixed(3) } };
}

// ------------------------------------------------------------------ 검증 핸들
export function replayInfo() {
  return {
    active: REP.active, paused: REP.paused, recording: REP.recording, samples: REP.n, cap: N, entryT: REP.entryT < 0 ? null : +REP.entryT.toFixed(3),
    clip: { t0: +REP.clipT0.toFixed(3), t1: +REP.clipT1.toFixed(3), len: +REP.clipLen.toFixed(3), i0: REP.I0, i1: REP.I1 },
    loopLen: +(REP.clipLen / REPLAY.rate).toFixed(2), rate: REPLAY.rate,
    playT: +REP.playT.toFixed(3), playFrac: +clamp((REP.playT - REP.clipT0) / Math.max(1e-6, REP.clipLen), 0, 1).toFixed(3),
    loops: REP.loops, crossed: REP.crossed, ended: REP.ended, loopsEvent: REP.events.loops, crossings: REP.events.crossings, splashes: REP.events.splashes, bubbles: REP.events.bubbles,
    animScale: +REP.animScale.toFixed(3),
    cur: { wx: +REP.cur.wx.toFixed(2), visY: +REP.cur.visY.toFixed(2), rot: +REP.cur.rot.toFixed(3), pose: +REP.cur.pose.toFixed(3), arm: +REP.cur.arm.toFixed(3), twist: +REP.cur.twist.toFixed(3) },
    meta: REP.meta ? Object.assign({}, REP.meta, { wx: +REP.meta.wx.toFixed(2), vyAbs: +REP.meta.vyAbs.toFixed(2) }) : null,
    cam: { px: +REP.cam.px.toFixed(2), py: +REP.cam.py.toFixed(2), pz: +REP.cam.pz.toFixed(2), tx: +REP.cam.tx.toFixed(2), ty: +REP.cam.ty.toFixed(2), fov: REPLAY.camFov }
  };
}
