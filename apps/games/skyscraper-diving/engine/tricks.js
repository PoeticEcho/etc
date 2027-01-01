/* ============================================================================
   스카이스크래퍼 다이빙 v4.9 — tricks.js
   · 기본 3자세 × 회전수(반 바퀴 .5 공식) 기술 인식: Tuck(C) · Pike(B) · Straight/Layout(A) → 예: 2½ Tuck · 3½ Pike · 1½ Straight
   · 난이도 계수(DD) · 실제 올림픽식 기술 코드(예: 105C · 205C · 307B · 5152C)
   · 도약 방향(Forward 100 · Back 200 · Reverse 300)
   · 물리 시그니처 3종 추적: 🦅 이글 브레이크 · 🔄 자세 체인 · ✨ 더블 퍼펙트 런치
   · ⚖️ 올림픽 5인 심판 채점(최고/최저 제외 × DD) · 지정 기술(Contract) 생성/판정
   (물리 상수·게임 상태를 모르는 순수 계산 + 낙하 중 추적 상태만 보관 → 단독 검증 가능)
   ============================================================================ */
import { clamp, TWIST, EAGLE, POSE_CHAIN, DOUBLE_PERFECT, OLYMPIC, TRICKS } from './constants.js';

// ------------------------------------------------------------------ 도약 방향 (올림픽 다이빙 그룹 1/2/3)
//  · F(Forward · 100): 앞으로 도약 — 기존 v4.8 과 동일(회전 방향 라디오 그대로)
//  · B(Back · 200): 뒤로 도약 — 몸이 수면 쪽을 등지고(yaw π) 회전 방향 반전 · DD +0.2
//  · R(Reverse · 300): 앞을 향해 도약하되 회전 방향 반전 · DD +0.3
export const DIRS = {
  F: { key: 'F', digit: '1', code: '100', name: 'Forward', ko: '앞', ddBonus: 0.0, facing: 0, spinFlip: false, lean: -1 },
  B: { key: 'B', digit: '2', code: '200', name: 'Back', ko: '뒤', ddBonus: 0.2, facing: Math.PI, spinFlip: true, lean: 1 },
  R: { key: 'R', digit: '3', code: '300', name: 'Reverse', ko: '리버스', ddBonus: 0.3, facing: 0, spinFlip: true, lean: 1 }
};

// ------------------------------------------------------------------ 기본 3자세 (FINA 포지션 A/B/C)
export const POSTURES = {
  A: { key: 'A', name: 'Straight', ko: '스트레이트', ddBonus: 0.30 },
  B: { key: 'B', name: 'Pike', ko: '파이크', ddBonus: 0.15 },
  C: { key: 'C', name: 'Tuck', ko: '턱', ddBonus: 0.0 }
};

// ------------------------------------------------------------------ 난이도 계수(DD) · 기술 코드 · 기술명
// 반 바퀴(halfSomers) 기준 기본 DD 표 (0=0바퀴, 1=½, 2=1, 3=1½, 4=2, 5=2½ …)
//  예) Forward 2½ Tuck = 2.2 (105C) · Back 2½ Tuck = 2.4 (205C) · Reverse 2½ Tuck = 2.5 (305C)
//      Forward 3½ Pike = 3.0 + 0.15 → 3.2 (307B) · Forward 2½ Tuck + 1 Twist = 2.2 + 0.4 = 2.6 (5152C)
const DD_BASE = [0.6, 1.0, 1.3, 1.5, 1.9, 2.2, 2.7, 3.0, 3.5, 3.8, 4.2, 4.6, 5.0];
export const round1 = (x) => Math.round((x + 1e-9) * 10) / 10;
export const round2 = (x) => Math.round((x + 1e-9) * 100) / 100;

export function ddBaseFor(halfSomers) {
  const h = Math.max(0, Math.round(halfSomers || 0));
  if (h < DD_BASE.length) return DD_BASE[h];
  return round1(5.0 + 0.4 * (h - 12));
}
export function ddFor(halfSomers, posture, dirKey, halfTwists) {
  const h = Math.max(0, Math.round(halfSomers || 0));
  const p = POSTURES[posture] || POSTURES.C;
  const d = DIRS[dirKey] || DIRS.F;
  const t = Math.max(0, Math.round(halfTwists || 0));
  return round1(ddBaseFor(h) + p.ddBonus + d.ddBonus + 0.2 * t);
}
// 반 바퀴 수 → '2½' · '1' · '½' · '3½' 표기
export function fmtRev(half) {
  const h = Math.max(0, Math.round(half || 0));
  const whole = Math.floor(h / 2);
  const frac = h % 2;
  if (!frac) return String(whole);
  return whole === 0 ? '½' : whole + '½';
}
// 실제 올림픽식 기술 코드
//  · 트위스트 없음: 방향 digit(1/2/3) + 두 자리 수(반 바퀴 수, 0·½ 은 01) + 자세 문자 → 105C · 205C · 307B · 101A
//  · 트위스트 있음: 5 + 방향 digit + 반 바퀴 수(1자리) + 반 트위스트 수(1자리) + 자세 문자 → 5152C (Forward 2½ Tuck + 1 Twist)
export function diveCode(halfSomers, posture, dirKey, halfTwists) {
  const d = DIRS[dirKey] || DIRS.F;
  const p = POSTURES[posture] ? posture : 'C';
  const h = Math.max(0, Math.round(halfSomers || 0));
  const t = Math.max(0, Math.round(halfTwists || 0));
  if (t >= 1) {
    const sd = Math.min(9, Math.max(1, h));
    const td = Math.min(9, t);
    return '5' + d.digit + sd + td + p;
  }
  const num = Math.max(1, h);
  return d.digit + String(num).padStart(2, '0') + p;
}
// 기술명: '2½ Tuck' (+ ' · 1 Twist')  ·  전체 이름: 'Forward 2½ Tuck · 1 Twist'
export function trickShortName(halfSomers, posture, halfTwists) {
  const h = Math.max(0, Math.round(halfSomers || 0));
  const p = (POSTURES[posture] || POSTURES.C).name;
  let s = (h === 0 ? p : (fmtRev(h) + ' ' + p));
  const t = Math.max(0, Math.round(halfTwists || 0));
  if (t >= 1) s += ' · ' + fmtRev(t) + ' Twist';
  return s;
}
export function trickFullName(dirKey, halfSomers, posture, halfTwists) {
  const d = DIRS[dirKey] || DIRS.F;
  return d.name + ' ' + trickShortName(halfSomers, posture, halfTwists);
}
// 낙하 전체 평균 poseFactor → 지배 자세 (Tuck / Pike / Straight)
export function postureFromAvgPose(avg) {
  const a = clamp(avg || 0, 0, 1);
  if (a >= TRICKS.tuckMin) return 'C';
  if (a <= TRICKS.straightMax) return 'A';
  return 'B';
}

// ------------------------------------------------------------------ 낙하 중 트래커 (자세 체인 · 이글 브레이크 · 자세 평균)
const TR = {
  poseTime: 0, poseWeighted: 0, frames: 0,
  rotTotal: 0, poseRotWeighted: 0,
  cand: null, candT: 0, confirmed: null, chain: [], transitions: 0,
  fastPeak: 0, lastFastT: -9999, brakeStart: -1, brakePeak: 0, brakeMin: 0, braked: false, brakeRatio: null,
  maxAngVel: 0, maxArm: 0
};
export function trickReset() {
  TR.poseTime = 0; TR.poseWeighted = 0; TR.frames = 0;
  TR.rotTotal = 0; TR.poseRotWeighted = 0;
  TR.cand = null; TR.candT = 0; TR.confirmed = null; TR.chain = []; TR.transitions = 0;
  TR.fastPeak = 0; TR.lastFastT = -9999; TR.brakeStart = -1; TR.brakePeak = 0; TR.brakeMin = 0; TR.braked = false; TR.brakeRatio = null;
  TR.maxAngVel = 0; TR.maxArm = 0;
}
// physics.update 의 diving 분기에서 매 프레임 호출 (숫자만 기록 — 객체 할당 0 · DOM 0)
export function trickTick(rawS, dt, game, diveClock) {
  const dv = game.diver;
  const rs = rawS || 0.0167;
  const dc = diveClock || 0;
  const pose = clamp(dv.poseFactor || 0, 0, 1);
  TR.poseTime += rs; TR.poseWeighted += pose * rs; TR.frames++;
  // 지배 자세용: 회전각(|angularVel·dt|) 가중 평균 poseFactor — 턱으로 돌린 시간이 지배적이면 Tuck,
  //  한 번도 안 감았으면 Straight, 톡톡 톡으로 중간 자세를 유지했으면 Pike.
  const dth = Math.abs((dv.angularVel || 0) * (dt || 0));
  if (dth > 1e-6) { TR.rotTotal += dth; TR.poseRotWeighted += pose * dth; }

  // --- 자세 체인: poseFactor 밴드 분류 + 최소 유지 시간(실시간) 확인
  const cls = pose >= POSE_CHAIN.tuckMin ? 'C' : (pose <= POSE_CHAIN.straightMax ? 'A' : 'B');
  if (cls !== TR.cand) { TR.cand = cls; TR.candT = 0; }
  TR.candT += rs;
  if (TR.candT >= POSE_CHAIN.minHold && TR.confirmed !== cls) {
    if (TR.confirmed == null) TR.chain = [cls];
    else { TR.chain.push(cls); TR.transitions++; }
    TR.confirmed = cls;
  }

  // --- 이글 브레이크: 고속 회전(peak ≥ fastVel) 직후 armSpread ≥ 0.7 로 급제동(피크의 50% 이하)
  const v = Math.abs(dv.angularVel || 0);
  const sp = clamp(dv.armSpread || 0, 0, 1);
  if (v > TR.maxAngVel) TR.maxAngVel = v;
  if (sp > TR.maxArm) TR.maxArm = sp;
  if (v >= EAGLE.fastVel) { if (v > TR.fastPeak) TR.fastPeak = v; TR.lastFastT = dc; }
  if (sp >= EAGLE.spreadMin) {
    if (TR.brakeStart < 0 && TR.fastPeak >= EAGLE.fastVel && (dc - TR.lastFastT) <= EAGLE.recent) {
      TR.brakeStart = dc; TR.brakePeak = TR.fastPeak; TR.brakeMin = v;
    }
    if (TR.brakeStart >= 0 && !TR.braked && (dc - TR.brakeStart) <= EAGLE.measure) {
      if (v < TR.brakeMin) TR.brakeMin = v;
      TR.brakeRatio = TR.brakeMin / Math.max(1e-6, TR.brakePeak);
      if (TR.brakeMin <= EAGLE.brakeRatio * TR.brakePeak) TR.braked = true;
    }
  }
}

export function trackerInfo() {
  const avgPose = TR.poseTime > 0 ? TR.poseWeighted / TR.poseTime : 0;
  const rotPose = TR.rotTotal > 0.15 ? TR.poseRotWeighted / TR.rotTotal : avgPose;
  const cc = compactChain(TR.chain);
  return {
    frames: TR.frames, avgPose: +avgPose.toFixed(3), rotPose: +rotPose.toFixed(3), rotTotal: +TR.rotTotal.toFixed(2), posture: postureFromAvgPose(rotPose),
    transitions: Math.max(0, cc.length - 2), chain: cc.map(k => POSTURES[k].name), rawChain: TR.chain.map(k => POSTURES[k].name), confirmed: TR.confirmed,
    fastPeak: +TR.fastPeak.toFixed(3), maxAngVel: +TR.maxAngVel.toFixed(3), maxArm: +TR.maxArm.toFixed(3),
    brakeStart: TR.brakeStart < 0 ? null : +TR.brakeStart.toFixed(1), brakePeak: +TR.brakePeak.toFixed(3), brakeMin: +TR.brakeMin.toFixed(3),
    brakeRatio: TR.brakeRatio == null ? null : +TR.brakeRatio.toFixed(3), braked: !!TR.braked
  };
}

// 자세 체인의 '통과(Pike)' 제거: Tuck↔Straight 스윕 중 잠시 스쳐 간 Pike 와 낙하 끝의 릴리즈 Pike 는 전환으로 세지 않는다.
//  예) [Straight, Pike, Tuck, Pike] → [Straight, Tuck] (0 전환 = 단순 턱 다이빙)
//      [Straight, Pike, Tuck, Pike, Straight, Pike, Tuck, Pike] → [Straight, Tuck, Straight, Tuck] (2 전환 = 자세 체인)
export function compactChain(chain) {
  const out = [];
  for (let i = 0; i < chain.length; i++) {
    const c = chain[i];
    const last = i === chain.length - 1;
    const prevOut = out.length ? out[out.length - 1] : null;
    if (c === 'B') {
      if (last) continue;
      const next = chain[i + 1];
      if ((prevOut === 'A' && next === 'C') || (prevOut === 'C' && next === 'A')) continue;
    }
    if (prevOut !== c) out.push(c);
  }
  return out;
}
export function chainSwitches(chain) { return Math.max(0, compactChain(chain).length - 2); }

// ------------------------------------------------------------------ 입수 순간 기술 판정
// 반환: { performed, signatures, ddBase, ddBonus, dd }
export function trickFinish(game, E) {
  const dv = game.diver;
  const dirKey = DIRS[dv.dirKey] ? dv.dirKey : 'F';
  const halfSomers = Math.max(0, Math.round((dv.spinTotal || 0) / Math.PI));
  const avgPoseTime = TR.poseTime > 0 ? TR.poseWeighted / TR.poseTime : clamp(dv.poseFactor || 0, 0, 1);
  const avgPose = TR.rotTotal > 0.15 ? TR.poseRotWeighted / TR.rotTotal : avgPoseTime;   // 회전각 가중 지배 자세
  const posture = postureFromAvgPose(avgPose);
  const halfTwists = Math.max(0, Math.round((dv.twistTotal || 0) / Math.PI));
  const ddBase = ddFor(halfSomers, posture, dirKey, halfTwists);
  const code = diveCode(halfSomers, posture, dirKey, halfTwists);
  const errDeg = E && E.errDeg != null ? E.errDeg : 180;

  const eagleOn = !!(TR.braked && errDeg <= EAGLE.cleanDeg);
  const cc = compactChain(TR.chain);
  const switches = Math.max(0, cc.length - 2);
  const chainOn = switches >= POSE_CHAIN.transitions;
  const dblOn = !!(game.grace && game.grace.active);   // 2×PERFECT 제자리 점프 발사 보상
  const signatures = {
    eagle: { on: eagleOn, bonus: eagleOn ? EAGLE.ddBonus : 0, brakePeak: +TR.brakePeak.toFixed(3), brakeMin: +TR.brakeMin.toFixed(3), brakeRatio: TR.brakeRatio == null ? null : +TR.brakeRatio.toFixed(3), errDeg: +errDeg.toFixed(1) },
    poseChain: { on: chainOn, bonus: chainOn ? POSE_CHAIN.ddBonus : 0, transitions: switches, chain: cc.map(k => POSTURES[k].name) },
    doublePerfect: { on: dblOn, bonus: dblOn ? DOUBLE_PERFECT.ddBonus : 0 }
  };
  const ddBonus = round1(signatures.eagle.bonus + signatures.poseChain.bonus + signatures.doublePerfect.bonus);
  const dd = round1(ddBase + ddBonus);
  const performed = {
    dirKey, halfSomers, posture, halfTwists,
    rev: +(halfSomers / 2).toFixed(1), twistRev: +(halfTwists / 2).toFixed(1),
    avgPose: +avgPose.toFixed(3), spinRev: +((dv.spinTotal || 0) / (Math.PI * 2)).toFixed(2),
    code, ddBase, dd, ddBonus,
    shortName: trickShortName(halfSomers, posture, halfTwists),
    name: trickFullName(dirKey, halfSomers, posture, halfTwists)
  };
  return { performed, signatures, ddBase, ddBonus, dd };
}

// ------------------------------------------------------------------ ⚖️ 올림픽 5인 심판 채점
// 심판 5명 = clamp(round((base + offset) / 0.5) * 0.5, 0, 10) · 최고 1명(highIdx) + 최저 1명(lowIdx) 제외 → 남은 3명 합(sum3)
export function judgeScores(entryScore) {
  const base = clamp(entryScore || 0, 0, 10);
  const offs = OLYMPIC.judgeOffsets;
  const judges = offs.map(o => clamp(Math.round((base + o) / OLYMPIC.judgeStep) * OLYMPIC.judgeStep, 0, 10));
  let hi = 0;
  for (let i = 1; i < judges.length; i++) if (judges[i] > judges[hi]) hi = i;
  let lo = -1;
  for (let i = 0; i < judges.length; i++) { if (i === hi) continue; if (lo < 0 || judges[i] < judges[lo]) lo = i; }
  let sum3 = 0;
  for (let i = 0; i < judges.length; i++) if (i !== hi && i !== lo) sum3 += judges[i];
  return { base: +base.toFixed(2), judges: judges.map(v => round1(v)), highIdx: hi, lowIdx: lo, dropped: [hi, lo], sum3: round1(sum3), keep: OLYMPIC.keep };
}
export function olympicScore(judgeBase, dd) {
  const J = judgeScores(judgeBase);
  const ddR = round1(dd);
  const total = round2(J.sum3 * ddR);
  return Object.assign(J, { dd: ddR, total });
}

// ------------------------------------------------------------------ 지정 기술(Contract)
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// 높이별로 현실적으로 달성 가능한 난이도: 반 바퀴 목표 범위 · 자세 · 트위스트 · 방향
export function makeContract(o) {
  const H = o && o.spaceMode ? 2000 : Math.max(10, Math.round((o && o.heightM) || 10));
  const attempt = (o && o.attempt) || 1;
  let list;
  if (H <= 15) list = [1, 2];
  else if (H <= 50) list = [2, 3, 4];
  else if (H <= 150) list = [3, 4, 5];
  else if (H <= 350) list = [4, 5, 6, 7];
  else if (H <= 600) list = [5, 6, 7, 8];
  else list = [6, 7, 8, 9];
  const rnd = mulberry32((0x51C0DE ^ Math.imul(attempt, 2654435761) ^ Math.imul(H, 7919)) >>> 0);
  const halfSomers = list[Math.floor(rnd() * list.length)];
  // 자세는 회전각 가중 poseFactor 로 판정 → 작은 회전수는 턱 자세(rAvg≥0.62)에 닿기 어렵고,
  //  큰 회전수는 놓기(Straight)만으로는 닿기 어렵다. 실측 가능 범위로 현실적인 자세만 고른다.
  //   h≤3: Straight/Pike · 4≤h≤6: Pike/Tuck · h≥7: Tuck(주) / Pike
  const pr = rnd();
  let posture;
  if (halfSomers <= 3) posture = pr < 0.45 ? 'A' : 'B';
  else if (halfSomers <= 6) posture = pr < 0.55 ? 'B' : 'C';
  else posture = pr < 0.68 ? 'C' : 'B';
  const tr = rnd();
  const maxTw = halfSomers <= 2 ? 2 : (H <= 150 ? 3 : 4);
  let halfTwists = tr < 0.45 ? 0 : (tr < 0.72 ? 1 : (tr < 0.90 ? 2 : (tr < 0.97 ? 3 : 4)));
  halfTwists = Math.min(halfTwists, maxTw);
  const dr = rnd();
  let dirKey = dr < 0.5 ? 'F' : (dr < 0.75 ? 'B' : 'R');
  if (H <= 15 && dirKey === 'R') dirKey = 'B';
  const dd = ddFor(halfSomers, posture, dirKey, halfTwists);
  return {
    id: 'C' + attempt, attempt, heightM: H, dirKey, halfSomers, posture, halfTwists,
    dirName: DIRS[dirKey].name, postureName: POSTURES[posture].name,
    code: diveCode(halfSomers, posture, dirKey, halfTwists),
    name: trickFullName(dirKey, halfSomers, posture, halfTwists),
    shortName: trickShortName(halfSomers, posture, halfTwists),
    dd,
    label: DIRS[dirKey].name + ' · ' + fmtRev(halfSomers) + '바퀴 ' + POSTURES[posture].name + (halfTwists ? ' · ' + fmtRev(halfTwists) + ' Twist' : '')
  };
}
// 지정 기술 vs 실제 수행 기술 — 불일치 항목마다 솔직한 감점 사유 문구
export function evaluateContract(contract, performed) {
  if (!contract || !performed) return { success: false, mismatches: [], reasonText: '' };
  const mm = [];
  if (performed.dirKey !== contract.dirKey) mm.push({ field: 'dir', target: contract.dirKey, actual: performed.dirKey, text: '목표 ' + DIRS[contract.dirKey].name + ' / 실제 ' + DIRS[performed.dirKey].name });
  if (performed.halfSomers !== contract.halfSomers) mm.push({ field: 'rot', target: contract.halfSomers, actual: performed.halfSomers, text: '목표 ' + (contract.halfSomers / 2) + '바퀴 / 실제 ' + (performed.halfSomers / 2) + '바퀴' });
  if (performed.posture !== contract.posture) mm.push({ field: 'posture', target: contract.posture, actual: performed.posture, text: '목표 ' + POSTURES[contract.posture].name + ' / 실제 ' + POSTURES[performed.posture].name });
  if (performed.halfTwists !== contract.halfTwists) mm.push({ field: 'twist', target: contract.halfTwists, actual: performed.halfTwists, text: '목표 ' + (contract.halfTwists / 2) + ' Twist / 실제 ' + (performed.halfTwists / 2) + ' Twist' });
  const success = mm.length === 0;
  return {
    success, mismatches: mm,
    reasonText: success ? ('✅ 미션 성공! ' + contract.name) : ('❌ 감점 — ' + mm.map(m => m.text).join(' · '))
  };
}

export const TWIST_CFG = TWIST;
