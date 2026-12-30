/* ============================================================================
   스카이스크래퍼 다이빙 v3.0 — audio.js
   Web Audio 절차적 효과음 엔진 (외부 음원 파일 0개 · 순수 합성)
     · 낙하 바람 "쉬이이~"  : 핑크/화이트 노이즈 + 속도 연동 필터·게인·피치
     · 회전/탭 우쉬 "휙!"   : 밴드패스 노이즈 스윕
     · 입수 스플래시 "풍덩!" : 점수/배치기 4단계 (rip·clean·normal·belly) × 낙하 속도/높이 무게감
     · 수중 전환(로우패스 먹먹함) + 보글보글 기포 · 부상 · 결과 차임/코믹 톤
     · 음소거 localStorage 저장 · 첫 사용자 제스처에 AudioContext unlock
   ============================================================================ */
import { clamp, SOUND_STORE_KEY } from './constants.js';

const S = {
  nodes: 0, whooshes: 0, bubbles: 0, surfaces: 0, results: 0, errors: 0,
  splashes: [], lastSplash: null, underOn: false, windOn: false
};

export const AudioEngine = {
  ctx: null, master: null, bus: null, muffle: null, comp: null,
  wind: null, wbub: null, muted: false, unlocked: false, ready: false,
  onMuteChange: null,

  // ---- 초기화 (음소거 저장값 로드 — AudioContext 는 첫 제스처/호출 시 지연 생성)
  init() {
    try {
      const saved = localStorage.getItem(SOUND_STORE_KEY);
      this.muted = saved === 'off';
    } catch (e) { this.muted = false; }
    return true;
  },

  ensure() { return this._ensure(); },

  _ensure() {
    if (this.ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { S.errors++; return false; }
      const ctx = new AC();
      this.ctx = ctx;
      // 마스터 체인: bus → compressor → muffle(lowpass) → master → destination
      this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 1; this.master.connect(ctx.destination);
      this.muffle = ctx.createBiquadFilter(); this.muffle.type = 'lowpass'; this.muffle.frequency.value = 18000; this.muffle.Q.value = 0.6; this.muffle.connect(this.master);
      this.comp = ctx.createDynamicsCompressor(); this.comp.threshold.value = -10; this.comp.knee.value = 18; this.comp.ratio.value = 8; this.comp.attack.value = 0.002; this.comp.release.value = 0.22; this.comp.connect(this.muffle);
      this.bus = ctx.createGain(); this.bus.gain.value = 1; this.bus.connect(this.comp);
      // 노이즈 버퍼 (화이트·핑크·브라운)
      this._noise = { white: this._makeNoise('white'), pink: this._makeNoise('pink'), brown: this._makeNoise('brown') };
      this._buildWind();
      this._buildUnderwaterLoop();
      this.ready = true;
      return true;
    } catch (e) { S.errors++; console.warn('[sky] audio init', e && e.message); this.ctx = null; return false; }
  },

  _makeNoise(kind) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * 2.0);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w;
      else if (kind === 'pink') {
        // Paul Kellet pink filter
        b0 = 0.99765 * b0 + w * 0.0990460; b1 = 0.96300 * b1 + w * 0.2965164; b2 = 0.57000 * b2 + w * 1.0526913;
        d[i] = clamp((b0 + b1 + b2 + w * 0.1848) * 0.22, -1, 1);
      } else { last = (last + 0.02 * w) / 1.02; d[i] = clamp(last * 3.2, -1, 1); }
    }
    S.nodes++;
    return buf;
  },

  _buildWind() {
    const ctx = this.ctx;
    // 낮은 바람 (핑크 노이즈 → 로우패스)
    const src = ctx.createBufferSource(); src.buffer = this._noise.pink; src.loop = true;
    const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 320; filt.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(filt); filt.connect(g); g.connect(this.bus); src.start();
    // 높은 "쉬이이~" (화이트 노이즈 → 밴드패스)
    const src2 = ctx.createBufferSource(); src2.buffer = this._noise.white; src2.loop = true;
    const filt2 = ctx.createBiquadFilter(); filt2.type = 'bandpass'; filt2.frequency.value = 2200; filt2.Q.value = 1.1;
    const g2 = ctx.createGain(); g2.gain.value = 0;
    src2.connect(filt2); filt2.connect(g2); g2.connect(this.bus); src2.start();
    // 거친 공기 흐름 (브라운 → 밴드패스)
    const src3 = ctx.createBufferSource(); src3.buffer = this._noise.brown; src3.loop = true;
    const filt3 = ctx.createBiquadFilter(); filt3.type = 'bandpass'; filt3.frequency.value = 420; filt3.Q.value = 0.8;
    const g3 = ctx.createGain(); g3.gain.value = 0;
    src3.connect(filt3); filt3.connect(g3); g3.connect(this.bus); src3.start();
    this.wind = { src, filt, g, src2, filt2, g2, src3, filt3, g3 };
    S.nodes += 12;
  },

  _buildUnderwaterLoop() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this._noise.pink; src.loop = true;
    const filt = ctx.createBiquadFilter(); filt.type = 'bandpass'; filt.frequency.value = 380; filt.Q.value = 1.6;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(filt); filt.connect(g); g.connect(this.bus); src.start();
    this.wbub = { src, filt, g };
    S.nodes += 4;
  },

  // ---- 사용자 제스처 unlock
  unlock() {
    if (!this._ensure()) return false;
    try {
      if (this.ctx.state === 'suspended') { const p = this.ctx.resume(); if (p && p.catch) p.catch(() => {}); }
      this.unlocked = true;
    } catch (e) { S.errors++; }
    return this.ctx.state === 'running' || this.ctx.state === 'suspended';
  },

  // ---- 음소거
  setMuted(m) {
    this.muted = !!m;
    try { localStorage.setItem(SOUND_STORE_KEY, this.muted ? 'off' : 'on'); } catch (e) {}
    if (this.ctx && this.master) {
      const t = this.ctx.currentTime;
      try { this.master.gain.cancelScheduledValues(t); this.master.gain.setTargetAtTime(this.muted ? 0 : 1, t, 0.02); } catch (e) {}
    }
    if (this.onMuteChange) { try { this.onMuteChange(this.muted); } catch (e) {} }
    return this.muted;
  },
  toggle() { return this.setMuted(!this.muted); },
  isMuted() { return this.muted; },

  // ---- 낙하 바람 (매 프레임 호출)
  startWind() {
    if (!this._ensure()) return;
    this.unlock();
    S.windOn = true;
  },
  stopWind() {
    S.windOn = false;
    if (!this.ctx || !this.wind) return;
    const t = this.ctx.currentTime;
    try {
      this.wind.g.gain.setTargetAtTime(0, t, 0.15);
      this.wind.g2.gain.setTargetAtTime(0, t, 0.15);
      this.wind.g3.gain.setTargetAtTime(0, t, 0.15);
    } catch (e) {}
  },
  updateWind(speedK, dt, active) {
    if (!this.ready || !this.ctx || !this.wind) return;
    const w = this.wind, t = this.ctx.currentTime;
    const k = clamp(speedK, 0, 1);
    const on = active && S.windOn;
    try {
      // 느린 자연 변조 (돌풍)
      const lfo = 0.88 + 0.12 * Math.sin(t * 2.3) + 0.06 * Math.sin(t * 5.7 + 1.1);
      const f = (240 + 2300 * k * k + 600 * k) * lfo;
      const g = on ? (0.028 + 0.40 * Math.pow(k, 1.35)) * lfo : 0;
      const hiF = (1700 + 3600 * k) * (0.92 + 0.08 * Math.sin(t * 3.1 + 0.4));
      const hiG = on ? 0.11 * Math.pow(k, 2.1) : 0;
      const roughG = on ? 0.16 * Math.pow(k, 1.1) : 0;
      w.filt.frequency.setTargetAtTime(f, t, 0.08);
      w.g.gain.setTargetAtTime(g, t, 0.10);
      w.filt2.frequency.setTargetAtTime(hiF, t, 0.07);
      w.g2.gain.setTargetAtTime(hiG, t, 0.10);
      w.filt3.frequency.setTargetAtTime(360 + 520 * k, t, 0.08);
      w.g3.gain.setTargetAtTime(roughG, t, 0.10);
    } catch (e) { S.errors++; }
  },

  // ---- 회전/탭 우쉬 "휙!"
  whoosh(strength, kind) {
    if (!this._ensure()) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.005;
    const st = clamp(strength == null ? 0.6 : strength, 0.1, 1);
    const dur = kind === 'tap' ? 0.16 : 0.24;
    try {
      const src = ctx.createBufferSource(); src.buffer = this._noise.white;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.3;
      const g = ctx.createGain();
      const f0 = kind === 'tap' ? 900 : 520, f1 = kind === 'tap' ? 2600 : 2000, f2 = kind === 'tap' ? 1300 : 700;
      f.frequency.setValueAtTime(f0, t);
      f.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.42);
      f.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.13 * st, t + dur * 0.22);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(this.bus);
      src.start(t, Math.random() * 1.2, dur + 0.03); src.stop(t + dur + 0.05);
      S.whooshes++; S.nodes += 4;
    } catch (e) { S.errors++; }
  },

  // ---- 저수준 합성 헬퍼
  _noiseBurst(o) {
    const ctx = this.ctx, t = o.t, dur = o.dur;
    const src = ctx.createBufferSource(); src.buffer = this._noise[o.type || 'white'];
    const f = ctx.createBiquadFilter(); f.type = o.ftype || 'lowpass'; f.Q.value = o.q == null ? 0.7 : o.q;
    f.frequency.setValueAtTime(Math.max(20, o.f0), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1 == null ? o.f0 : o.f1), t + dur * (o.sweep || 0.9));
    const g = ctx.createGain();
    const pk = Math.max(0.0002, o.gain);
    const atk = o.attack == null ? Math.min(0.02, dur * 0.15) : o.attack;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(pk, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(o.dest || this.bus);
    const off = Math.random() * Math.max(0.01, 1.9 - dur);
    src.start(t, off, dur + 0.02); src.stop(t + dur + 0.05);
    S.nodes += 4;
  },
  _subThump(o) {
    const ctx = this.ctx, t = o.t, dur = o.dur;
    const osc = ctx.createOscillator(); osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(12, o.f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(this.bus);
    osc.start(t); osc.stop(t + dur + 0.04);
    S.nodes += 2;
  },
  _bubbleBlips(o) {
    const ctx = this.ctx, t0 = o.t;
    const n = o.count | 0;
    for (let i = 0; i < n; i++) {
      const t = t0 + Math.pow(Math.random(), 1.4) * o.dur;
      const f0 = o.fMin + Math.random() * (o.fMax - o.fMin);
      const dur = 0.035 + Math.random() * 0.06;
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f0 * (1.35 + Math.random() * 0.5), t + dur);
      const g = ctx.createGain();
      const pk = (o.gain || 0.06) * (0.5 + Math.random() * 0.8);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, pk), t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(this.bus);
      osc.start(t); osc.stop(t + dur + 0.02);
      S.nodes += 2;
    }
    S.bubbles++;
  },
  _tone(o) {
    const ctx = this.ctx, t = o.t, dur = o.dur;
    const osc = ctx.createOscillator(); osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + dur * (o.sweep || 1));
    if (o.vib) { const l = ctx.createOscillator(); l.frequency.value = o.vib; const lg = ctx.createGain(); lg.gain.value = o.vibDepth || 8; l.connect(lg); lg.connect(osc.frequency); l.start(t); l.stop(t + dur + 0.05); S.nodes += 2; }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), t + (o.attack || 0.012));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let out = osc;
    if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; osc.connect(f); out = f; }
    out.connect(g); g.connect(this.bus);
    osc.start(t); osc.stop(t + dur + 0.05);
    S.nodes += 2;
  },

  // ---- 입수 스플래시 "풍덩!" 4단계 × 속도/높이 무게감
  splash(opts) {
    if (!this._ensure()) return;
    this.unlock();
    const o = opts || {};
    const tier = o.tier || 'normal';
    const speedK = clamp(o.speedK == null ? 0 : o.speedK, 0, 1);
    const heightK = clamp(o.heightK == null ? 0 : o.heightK, 0, 1);
    const tall = clamp(speedK * 0.7 + heightK * 0.5, 0, 1);   // 10m ≈ 0.1 / 300m ≈ 0.5 / 850m = 1
    const power = clamp(0.35 + 0.65 * speedK, 0.35, 1);
    const ctx = this.ctx, t = ctx.currentTime + 0.008;
    try {
      if (tier === 'rip') {
        // 1) 완벽한 수직 입수 — 날카롭고 작은 "쏙! 첨벙"
        this._noiseBurst({ t: t, dur: 0.085, type: 'white', ftype: 'highpass', f0: 2400, f1: 4200, q: 0.8, gain: 0.30 * (0.7 + 0.3 * power), attack: 0.004 });
        this._noiseBurst({ t: t + 0.015, dur: 0.20, type: 'white', ftype: 'bandpass', f0: 1500, f1: 520, q: 0.9, gain: 0.13 });
        this._noiseBurst({ t: t + 0.03, dur: 0.42, type: 'pink', ftype: 'lowpass', f0: 520, f1: 180, q: 0.6, gain: 0.06 + 0.05 * tall });
        this._subThump({ t: t + 0.01, f0: 115, f1: 58, dur: 0.11 + 0.06 * tall, gain: 0.07 + 0.13 * tall });
        this._bubbleBlips({ t: t + 0.09, count: 9, fMin: 760, fMax: 1900, dur: 0.45, gain: 0.055 });
        this._tone({ t: t + 0.02, f0: 1760, f1: 1320, dur: 0.08, gain: 0.04, type: 'sine' });
      } else if (tier === 'clean') {
        // 2) 깔끔한 입수 — 맑고 시원한 "첨벙~"
        this._noiseBurst({ t: t, dur: 0.30, type: 'white', ftype: 'bandpass', f0: 2000, f1: 460, q: 0.75, gain: 0.32 });
        this._noiseBurst({ t: t + 0.04, dur: 0.55 + 0.2 * tall, type: 'pink', ftype: 'lowpass', f0: 1000, f1: 220, q: 0.6, gain: 0.16 + 0.08 * tall });
        this._subThump({ t: t, f0: 120, f1: 46, dur: 0.20 + 0.10 * tall, gain: 0.13 + 0.20 * tall });
        this._bubbleBlips({ t: t + 0.10, count: 16, fMin: 520, fMax: 1350, dur: 0.8, gain: 0.055 });
      } else if (tier === 'normal') {
        // 3) 보통 입수 — 묵직한 "풍덩!"
        this._noiseBurst({ t: t, dur: 0.70, type: 'white', ftype: 'lowpass', f0: 2600, f1: 170, q: 0.7, gain: 0.42 });
        this._noiseBurst({ t: t + 0.04, dur: 1.05 + 0.4 * tall, type: 'pink', ftype: 'lowpass', f0: 760, f1: 110, q: 0.6, gain: 0.26 + 0.12 * tall });
        this._subThump({ t: t, f0: 96, f1: 36, dur: 0.32 + 0.16 * tall, gain: 0.26 + 0.28 * tall });
        this._noiseBurst({ t: t + 0.12, dur: 0.85 + 0.5 * tall, type: 'pink', ftype: 'bandpass', f0: 640, f1: 240, q: 0.5, gain: 0.12 });
        this._bubbleBlips({ t: t + 0.15, count: 22, fMin: 360, fMax: 1050, dur: 1.1, gain: 0.055 });
      } else {
        // 4) 배치기/대형 — "철푸덕!! 콰앙~" (표면 슬랩 + 서브베이스 붐 + 긴 물보라/잔향)
        if (o.bellyflop || (o.diffDeg != null && o.diffDeg >= 40)) {
          this._noiseBurst({ t: t, dur: 0.055, type: 'white', ftype: 'highpass', f0: 1500, f1: 2600, q: 0.9, gain: 0.62, attack: 0.003 });
          this._noiseBurst({ t: t + 0.012, dur: 0.095, type: 'white', ftype: 'bandpass', f0: 2800, f1: 1100, q: 1.5, gain: 0.40, attack: 0.003 });
        } else {
          this._noiseBurst({ t: t, dur: 0.07, type: 'white', ftype: 'bandpass', f0: 2200, f1: 800, q: 1.2, gain: 0.30, attack: 0.004 });
        }
        this._subThump({ t: t + 0.006, f0: 104, f1: 26, dur: 0.62 + 0.28 * tall, gain: 0.44 + 0.26 * tall });
        this._noiseBurst({ t: t + 0.02, dur: 1.15, type: 'white', ftype: 'lowpass', f0: 2900, f1: 140, q: 0.7, gain: 0.50 });
        this._noiseBurst({ t: t + 0.08, dur: 1.7 + 0.9 * tall, type: 'pink', ftype: 'lowpass', f0: 820, f1: 85, q: 0.6, gain: 0.32 + 0.12 * tall });
        this._noiseBurst({ t: t + 0.05, dur: 1.4 + 0.6 * tall, type: 'brown', ftype: 'lowpass', f0: 140, f1: 55, q: 0.5, gain: 0.34 + 0.2 * tall });
        // 연달아 퍼지는 잔물결 (2차 물보라)
        this._noiseBurst({ t: t + 0.24, dur: 0.55, type: 'pink', ftype: 'bandpass', f0: 900, f1: 320, q: 0.6, gain: 0.17 });
        this._noiseBurst({ t: t + 0.46, dur: 0.65, type: 'pink', ftype: 'bandpass', f0: 760, f1: 280, q: 0.6, gain: 0.13 });
        this._noiseBurst({ t: t + 0.72, dur: 0.70, type: 'pink', ftype: 'bandpass', f0: 620, f1: 240, q: 0.6, gain: 0.09 });
        this._bubbleBlips({ t: t + 0.2, count: 34, fMin: 260, fMax: 900, dur: 1.5, gain: 0.06 });
      }
      S.lastSplash = { tier, speedK: +speedK.toFixed(2), heightK: +heightK.toFixed(2), tall: +tall.toFixed(2), bellyflop: !!o.bellyflop, diffDeg: o.diffDeg, at: Date.now() };
      S.splashes.push(S.lastSplash); if (S.splashes.length > 30) S.splashes.shift();
    } catch (e) { S.errors++; }
  },

  // ---- 수중 전환 (마스터 로우패스 + 기포 루프)
  underwater(on) {
    if (!this._ensure()) return;
    S.underOn = !!on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    try {
      const f = on ? 430 : 18000;
      this.muffle.frequency.cancelScheduledValues(t);
      this.muffle.frequency.setTargetAtTime(f, t, on ? 0.06 : 0.16);
      if (this.wbub) {
        this.wbub.g.gain.cancelScheduledValues(t);
        this.wbub.g.gain.setTargetAtTime(on ? 0.085 : 0, t, on ? 0.12 : 0.2);
        this.wbub.filt.frequency.setTargetAtTime(on ? 360 : 300, t, 0.2);
      }
    } catch (e) { S.errors++; }
  },

  // ---- 수중 기포 "보글보글"
  bubbles(dur) {
    if (!this._ensure()) return;
    const d = dur == null ? 1.5 : dur;
    try {
      const t = this.ctx.currentTime + 0.02;
      const n = Math.max(4, Math.round(16 * d));
      this._bubbleBlips({ t, count: n, fMin: 300, fMax: 980, dur: d, gain: 0.055 });
    } catch (e) { S.errors++; }
  },

  // ---- 수면 부상 + 작은 물튀김
  surface() {
    if (!this._ensure()) return;
    const t = this.ctx.currentTime + 0.01;
    try {
      this._noiseBurst({ t, dur: 0.20, type: 'white', ftype: 'bandpass', f0: 1300, f1: 800, q: 0.8, gain: 0.16 });
      this._noiseBurst({ t: t + 0.02, dur: 0.32, type: 'pink', ftype: 'lowpass', f0: 600, f1: 200, q: 0.6, gain: 0.08 });
      this._bubbleBlips({ t: t + 0.05, count: 4, fMin: 700, fMax: 1300, dur: 0.25, gain: 0.04 });
      S.surfaces++;
    } catch (e) { S.errors++; }
  },

  // ---- 결과 사운드: 완벽/좋음 = 밝은 코드 차임 · 아픔/배치기 = 코믹한 하강 톤/쿵
  result(mood, isRip, bellyflop) {
    if (!this._ensure()) return;
    const t = this.ctx.currentTime + 0.01;
    try {
      if (mood === 'happy') {
        const notes = isRip ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25, 783.99];
        for (let i = 0; i < notes.length; i++) {
          const tt = t + i * 0.085;
          this._tone({ t: tt, f0: notes[i], dur: 0.65, gain: 0.085, type: 'triangle' });
          this._tone({ t: tt, f0: notes[i] * 2, dur: 0.35, gain: 0.03, type: 'sine' });
        }
        if (isRip) this._tone({ t: t + 0.38, f0: 1568, dur: 0.5, gain: 0.05, type: 'sine' });
      } else if (mood === 'ok') {
        this._tone({ t: t, f0: 440, dur: 0.24, gain: 0.075, type: 'sine' });
        this._tone({ t: t + 0.16, f0: 554.37, dur: 0.34, gain: 0.07, type: 'sine' });
      } else {
        // 코믹한 하강 "우와아앙~" + 쿵
        this._tone({ t: t, f0: bellyflop ? 360 : 300, f1: bellyflop ? 96 : 120, dur: bellyflop ? 0.5 : 0.38, gain: 0.12, type: 'sawtooth', lp: 900, vib: 9, vibDepth: 14 });
        this._tone({ t: t + 0.02, f0: 180, f1: 70, dur: 0.4, gain: 0.06, type: 'triangle' });
        this._subThump({ t: t + 0.42, f0: 130, f1: 42, dur: 0.26, gain: bellyflop ? 0.24 : 0.16 });
        if (bellyflop) this._tone({ t: t + 0.46, f0: 240, f1: 80, dur: 0.3, gain: 0.07, type: 'square', lp: 700 });
      }
      S.results++;
    } catch (e) { S.errors++; }
  },

  // ---- 검증/디버그용
  stats() { return { nodes: S.nodes, whooshes: S.whooshes, bubbles: S.bubbles, surfaces: S.surfaces, results: S.results, errors: S.errors, splashes: S.splashes.slice(), lastSplash: S.lastSplash, underOn: S.underOn, windOn: S.windOn }; },
  info() {
    let windGain = 0, windFreq = 0, masterGain = 0, muffleFreq = 0, ctxState = 'none';
    try {
      if (this.ctx && this.wind) {
        windGain = +this.wind.g.gain.value.toFixed(4); windFreq = +this.wind.filt.frequency.value.toFixed(1);
        masterGain = +this.master.gain.value.toFixed(3); muffleFreq = +this.muffle.frequency.value.toFixed(1);
        ctxState = this.ctx.state;
      }
    } catch (e) {}
    return { ready: this.ready, ctxState, muted: this.muted, unlocked: this.unlocked, windGain, windFreq, masterGain, muffleFreq, stats: this.stats() };
  }
};
