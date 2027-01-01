/* ============================================================================
   스카이스크래퍼 다이빙 v4.8 — records.js
   최고 기록 localStorage 저장 (최고 점수 · 최고 마하 · 최대 연속 회전 · 링 콤보 · 최고 잠수 깊이)
   ============================================================================ */
import { RECORDS_KEY } from './constants.js';

export const RECORDS = { bestScore: 0, bestMach: 0, maxSpin: 0, maxRingCombo: 0, bestDepth: 0 };

export function loadRecords() {
  try {
    const d = JSON.parse(localStorage.getItem(RECORDS_KEY) || 'null');
    if (d && typeof d === 'object') {
      RECORDS.bestScore = +(d.bestScore || 0);
      RECORDS.bestMach = +(d.bestMach || 0);
      RECORDS.maxSpin = +(d.maxSpin || 0);
      RECORDS.maxRingCombo = +(d.maxRingCombo || 0);
      RECORDS.bestDepth = +(d.bestDepth || 0);   // v4.8 잠수 깊이 최고 기록(m)
    }
  } catch (e) {}
  return RECORDS;
}
export function saveRecords() {
  try { localStorage.setItem(RECORDS_KEY, JSON.stringify({ v: 1, bestScore: +RECORDS.bestScore.toFixed(2), bestMach: +RECORDS.bestMach.toFixed(2), maxSpin: Math.round(RECORDS.maxSpin), maxRingCombo: Math.round(RECORDS.maxRingCombo), bestDepth: +RECORDS.bestDepth.toFixed(2) })); } catch (e) {}
}
export function clearRecords() {
  RECORDS.bestScore = 0; RECORDS.bestMach = 0; RECORDS.maxSpin = 0; RECORDS.maxRingCombo = 0; RECORDS.bestDepth = 0;
  try { localStorage.removeItem(RECORDS_KEY); } catch (e) {}
}
// 다이빙 1회 결과 반영 — 갱신된 항목 이름 배열(newBest) 반환
export function updateRecords(o) {
  const newBest = [];
  const sc = +(o.score || 0), mm = +(o.mach || 0), sp = +(o.spins || 0), rc = +(o.ringCombo || 0), dp = +(o.depth || 0);
  if (sc > RECORDS.bestScore + 0.005) { RECORDS.bestScore = sc; newBest.push('score'); }
  if (mm > RECORDS.bestMach + 0.01) { RECORDS.bestMach = mm; newBest.push('mach'); }
  if (sp > RECORDS.maxSpin + 0.02) { RECORDS.maxSpin = sp; newBest.push('spin'); }
  if (rc > RECORDS.maxRingCombo) { RECORDS.maxRingCombo = rc; newBest.push('ring'); }
  if (dp > RECORDS.bestDepth + 0.05) { RECORDS.bestDepth = dp; newBest.push('depth'); }
  if (newBest.length) saveRecords();
  return { records: { bestScore: RECORDS.bestScore, bestMach: RECORDS.bestMach, maxSpin: RECORDS.maxSpin, maxRingCombo: RECORDS.maxRingCombo, bestDepth: RECORDS.bestDepth }, newBest };
}
export function recordsText(r) {
  const rec = r || RECORDS;
  return '🏆 최고 ' + (+rec.bestScore).toFixed(1) + '점 · Mach ' + (+rec.bestMach).toFixed(1) + ' · ' + Math.round(rec.maxSpin) + '회전 · 링 ' + Math.round(rec.maxRingCombo) + '콤보';
}
