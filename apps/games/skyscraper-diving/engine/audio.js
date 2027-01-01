/* ============================================================================
   스카이스크래퍼 다이빙 v4.0 — audio.js
   Web Audio 절차적 효과음 엔진 (외부 음원 파일 0개 · 순수 합성)
     · v3.1 합성 Convolution Reverb (야외 도심/수영장 반사 IR — 초기 반사 + 부드러운 감쇠 테일, dry/wet 버스 분리, 수중 진입 시 웻 감소)
     · 낙하 바람 "쉬이이~" : 멀티밴드 핑크/브라운 노이즈 + 좌우 스테레오 공기 흐름 + 절제된 속도 공진, 저속모드에선 더 묵직하게
     · 회전/탭 우쉬 "휙!"   : 밴드패스 노이즈 스윕 (+저속모드에서 길게 늘어짐)
     · 입수 스플래시 "풍덩!" : 4단계(rip·clean·normal·belly) — 수면 임팩트 트랜지언트 + 저역 캐비티 공진 + 10~35개 물방울 스프레이 그레인 + 잔물결 테일 + 야외 리버브
     · 수중: 로우패스 먹먹함 + 깊은 럼블 + 동글동글한 기포 팝 · 부상 · 결과 벨/패드 아르페지오
     · 음소거 localStorage 저장 · 첫 사용자 제스처에 AudioContext unlock
     · v4.5 배경음악(BGM) 4종 — AudioContext+AudioBufferSourceNode(loop=true) 샘플 단위 갭리스 무한 루프
         · 지연 로딩(현재 시간대 곡 먼저 → 나머지 idle 프리페치, 실패해도 게임/SFX 무관)
         · 시간대(낮·노을·야경)/🚀 우주 모드 자동 전환 1.2초 크로스페이드 · SFX 자동 덕킹 · 🎵 음악 토글(localStorage)
         · Web Audio 불가/디코드 실패 시 HTMLAudioElement(loop) 폴백
   ============================================================================ */
import { clamp, SOUND_STORE_KEY, BGM, BGM_STORE_KEY } from './constants.js';

// ---- v4.5 BGM 내부 상태
const BGMX = {
  mode: 'none',            // 'webaudio' | 'htmlaudio' | 'none'
  musicOn: true,           // 🎵 음악 토글
  scene: 'day',            // 원하는 트랙(현재 시간대/우주)
  current: null,           // 실제 재생 중인 대표 트랙
  raw: {}, rawBytes: {}, buffers: {}, decoded: {}, loadState: {}, loading: {}, decoding: {},
  nodes: [],               // [{ key, src, gain, loop, stopping, stopAt, startedAt }]
  switches: 0, crossfades: 0, errors: 0, started: false, fallback: false, lastSwitch: null,
  duckLevel: BGM.levels.title, duckTarget: BGM.levels.title, duckMode: 'title', duckChanges: 0, duckHistory: [],
  html: {}, htmlCur: null, htmlTimer: 0,
  prefetchScheduled: false
};
const BGM_URL = (key) => {
  try { return new URL('../audio/' + BGM.tracks[key], import.meta.url).href; } catch (e) { return 'skyscraper-diving/audio/' + BGM.tracks[key]; }
};

const S = {
  nodes: 0, whooshes: 0, bubbles: 0, surfaces: 0, results: 0, errors: 0,
  splashes: [], lastSplash: null, underOn: false, windOn: false,
  // v4.0 우주/재진입/소닉붐/링/해금/수증기 카운터
  sonicBooms: 0, ringChimes: 0, unlocks: 0, steams: 0, unlockTicks: 0, lastTick: null, lastSonic: null, lastRing: null,
  // v4.4 제자리 점프(스프링보드 반동) 스프링 사운드 카운터
  springJumps: 0, lastSpring: null,
  // v4.8 러버덕 튜브 통과 — 꽥꽥 + 차임
  duckQuacks: 0, lastDuck: null
};

const WET_OUT = 0.42;       // 야외 리버브 기본 웻 레벨
const WET_UNDER = 0.10;     // 수중에서는 웻을 줄여 먹먹하게

export const AudioEngine = {
  ctx: null, master: null, bus: null, muffle: null, comp: null,
  dryGain: null, revSend: null, convolver: null, wetGain: null, irBuf: null,
  wind: null, wbub: null, rumble: null, muted: false, unlocked: false, ready: false,
  spaceDrone: null, heart: null, plasma: null, crackle: null, _spaceMixLast: { s: -1, p: -1 },
  onMuteChange: null, onBgmChange: null, bgmOut: null, _grains: 0, _slowK: 0,

  // ---- 초기화 (음소거 저장값 로드 — AudioContext 는 첫 제스처/호출 시 지연 생성)
  init() {
    try {
      const saved = localStorage.getItem(SOUND_STORE_KEY);
      this.muted = saved === 'off';
    } catch (e) { this.muted = false; }
    try {
      const b = localStorage.getItem(BGM_STORE_KEY);
      BGMX.musicOn = b !== 'off';
    } catch (e) { BGMX.musicOn = true; }
    BGMX.duckTarget = BGM.levels.title; BGMX.duckLevel = BGM.levels.title; BGMX.duckMode = 'title';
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
      // 마스터 체인: (bus dry + bus→reverb wet) → compressor → muffle(lowpass) → master → destination
      this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 1; this.master.connect(ctx.destination);
      this.muffle = ctx.createBiquadFilter(); this.muffle.type = 'lowpass'; this.muffle.frequency.value = 18000; this.muffle.Q.value = 0.6; this.muffle.connect(this.master);
      this.comp = ctx.createDynamicsCompressor(); this.comp.threshold.value = -10; this.comp.knee.value = 18; this.comp.ratio.value = 8; this.comp.attack.value = 0.002; this.comp.release.value = 0.22; this.comp.connect(this.muffle);
      this.bus = ctx.createGain(); this.bus.gain.value = 1;
      // dry 버스
      this.dryGain = ctx.createGain(); this.dryGain.gain.value = 1.0;
      this.bus.connect(this.dryGain); this.dryGain.connect(this.comp);
      // 합성 Convolution Reverb (야외 도심/수영장 반사 IR)
      this.irBuf = this._makeIR(1.7, 2.9);
      this.convolver = ctx.createConvolver(); this.convolver.buffer = this.irBuf; this.convolver.normalize = true;
      this.revSend = ctx.createGain(); this.revSend.gain.value = 0.9;
      this.wetGain = ctx.createGain(); this.wetGain.gain.value = WET_OUT;
      this.bus.connect(this.revSend); this.revSend.connect(this.convolver); this.convolver.connect(this.wetGain); this.wetGain.connect(this.comp);
      // 노이즈 버퍼 (화이트·핑크·브라운)
      this._noise = { white: this._makeNoise('white'), pink: this._makeNoise('pink'), brown: this._makeNoise('brown') };
      this._buildWind();
      this._buildUnderwaterLoop();
      this._buildSpaceLoops();
      // v4.5 BGM 출력 버스 — SFX 마스터(master)와 분리: SFX 음소거와 무관하게 🎵 음악 토글로만 제어,
      // 덕킹 레벨(0.38/0.22/0.14/0.35)은 이 bgmOut 게인 하나로 조절한다.
      if (BGMX.mode !== 'htmlaudio') {
        this.bgmOut = ctx.createGain(); this.bgmOut.gain.value = 0; this.bgmOut.connect(ctx.destination);
        BGMX.mode = 'webaudio';
      }
      this.ready = true;
      this._bgmOnCtx();
      return true;
    } catch (e) { S.errors++; console.warn('[sky] audio init', e && e.message); this.ctx = null; return false; }
  },

  // ---- 합성 임펄스 응답: 초기 반사(빌딩·수영장 벽) + 시간에 따라 어두워지는 확산 테일
  _makeIR(dur, decay) {
    const ctx = this.ctx, sr = ctx.sampleRate, len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(2, len, sr);
    const taps = [[0.007, 0.55], [0.013, 0.42], [0.023, 0.36], [0.036, 0.28], [0.051, 0.22], [0.069, 0.16], [0.094, 0.11], [0.128, 0.075]];
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < taps.length; i++) {
        const pos = Math.floor((taps[i][0] + (ch ? 0.0019 : 0)) * sr);
        if (pos < len) d[pos] += (ch ? 1 : -1) * taps[i][1] * (i % 2 ? 1 : -0.8);
      }
      let lp = 0, lp2 = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const env = Math.exp(-t * decay) * (1 - Math.exp(-t * 90));
        const w = Math.random() * 2 - 1;
        const cut = 0.55 * Math.exp(-t * 1.6) + 0.04;
        lp += (w - lp) * cut; lp2 += (lp - lp2) * cut;
        d[i] += lp2 * env * 0.34;
      }
      const fade = Math.floor(sr * 0.12);
      for (let i = 0; i < fade; i++) d[len - 1 - i] *= i / fade;
    }
    S.nodes++;
    return buf;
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
        b0 = 0.99765 * b0 + w * 0.0990460; b1 = 0.96300 * b1 + w * 0.2965164; b2 = 0.57000 * b2 + w * 1.0526913;
        d[i] = clamp((b0 + b1 + b2 + w * 0.1848) * 0.22, -1, 1);
      } else { last = (last + 0.02 * w) / 1.02; d[i] = clamp(last * 3.2, -1, 1); }
    }
    S.nodes++;
    return buf;
  },

  _pan(v) {
    const ctx = this.ctx;
    if (!ctx.createStereoPanner) return null;
    const p = ctx.createStereoPanner(); p.pan.value = clamp(v, -1, 1); return p;
  },

  // ---- 낙하 바람: 멀티밴드(브라운 럼블 + 핑크 저역 + 핑크 중역 + 화이트 고역 + 절제된 공진) + 좌우 패닝 LFO
  _buildWind() {
    const ctx = this.ctx, bus = this.bus;
    const layer = (buf, type, freq, q, panBase) => {
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(g);
      let out = g;
      const p = this._pan(panBase);
      if (p) { g.connect(p); out = p; }
      out.connect(bus); src.start();
      S.nodes += 5;
      return { src, f, g, p };
    };
    const rum = layer(this._noise.brown, 'lowpass', 130, 0.55, 0.0);      // 공기 덩어리의 묵직한 럼블
    const low = layer(this._noise.pink, 'lowpass', 300, 0.55, 0.0);       // 낮은 바람
    const mid = layer(this._noise.pink, 'bandpass', 520, 0.5, 0.0);       // 공기 터뷸런스
    const hi = layer(this._noise.white, 'bandpass', 2000, 0.8, 0.0);      // "쉬이이~" (톤 절제)
    const res = layer(this._noise.white, 'bandpass', 680, 4.2, 0.0);      // 속도 공진 (휘파람 절제)
    // 좌우 공기 흐름 LFO (서로 다른 느린 주기)
    const mkLfo = (freq, gain, targets) => {
      const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = freq;
      const g = ctx.createGain(); g.gain.value = gain; osc.connect(g);
      for (const t of targets) if (t) g.connect(t);
      osc.start(); S.nodes += 2; return { osc, g };
    };
    mkLfo(0.09, 0.30, [rum.p && rum.p.pan, low.p && low.p.pan]);
    mkLfo(0.17, -0.36, [mid.p && mid.p.pan]);
    mkLfo(0.13, 0.34, [hi.p && hi.p.pan]);
    mkLfo(0.21, -0.22, [res.p && res.p.pan]);
    this.wind = { rum, low, mid, hi, res, lfo: null, src: low.src, filt: low.f, g: low.g, src2: hi.src, filt2: hi.f, g2: hi.g, src3: mid.src, filt3: mid.f, g3: mid.g };
  },

  _buildUnderwaterLoop() {
    const ctx = this.ctx;
    // 수중 기포 루프 (핑크 → 밴드패스)
    const src = ctx.createBufferSource(); src.buffer = this._noise.pink; src.loop = true;
    const filt = ctx.createBiquadFilter(); filt.type = 'bandpass'; filt.frequency.value = 380; filt.Q.value = 1.6;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(filt); filt.connect(g); g.connect(this.bus); src.start();
    this.wbub = { src, filt, g };
    // 깊은 수중 럼블 (브라운 → 로우패스)
    const rsrc = ctx.createBufferSource(); rsrc.buffer = this._noise.brown; rsrc.loop = true;
    const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 95; rf.Q.value = 0.5;
    const rg = ctx.createGain(); rg.gain.value = 0;
    rsrc.connect(rf); rf.connect(rg); rg.connect(this.bus); rsrc.start();
    this.rumble = { src: rsrc, filt: rf, g: rg };
    S.nodes += 8;
  },

  // ---- v4.0 우주 진공 드론 · 심장박동 펄스 · 재진입 플라즈마 로어 · 지직거리는 스파크 텍스처
  _makeCrackle() {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * 1.8);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let n = 0;
    while (n < len) {
      n += Math.floor(20 + Math.random() * Math.random() * 1400);
      if (n >= len) break;
      const amp = (0.35 + Math.random() * 0.65) * (Math.random() < 0.5 ? 1 : -1);
      const dur = 8 + Math.floor(Math.random() * 42);
      for (let i = 0; i < dur && n + i < len; i++) d[n + i] += amp * Math.pow(1 - i / dur, 2) * (Math.random() * 2 - 1);
    }
    S.nodes++;
    return buf;
  },
  _buildSpaceLoops() {
    const ctx = this.ctx, bus = this.bus;
    const mkBus = () => { const g = ctx.createGain(); g.gain.value = 0; g.connect(bus); return g; };
    // (1) 우주 진공 드론 — 브라운 초저역 + 사인 41/62Hz
    {
      const b = mkBus();
      const n = ctx.createBufferSource(); n.buffer = this._noise.brown; n.loop = true;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 72; lp.Q.value = 0.7;
      const ng = ctx.createGain(); ng.gain.value = 0.55; n.connect(lp); lp.connect(ng); ng.connect(b); n.start();
      for (const [f, g, type] of [[41.2, 0.13, 'sine'], [61.7, 0.055, 'sine'], [82.4, 0.018, 'triangle']]) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
        const og = ctx.createGain(); og.gain.value = g; o.connect(og); og.connect(b); o.start();
      }
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07; const lg = ctx.createGain(); lg.gain.value = 18; lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
      this.spaceDrone = { bus: b, lp, ng };
      S.nodes += 12;
    }
    // (2) 먹먹한 심장박동 펄스 — 52Hz 사인을 ~1.05Hz(더블 펄스) LFO로 변조
    {
      const b = mkBus();
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 52;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 140; lp.Q.value = 0.6;
      const g = ctx.createGain(); g.gain.value = 0.018;
      const l1 = ctx.createOscillator(); l1.type = 'sine'; l1.frequency.value = 1.05; const l1g = ctx.createGain(); l1g.gain.value = 0.085; l1.connect(l1g); l1g.connect(g.gain); l1.start();
      const l2 = ctx.createOscillator(); l2.type = 'sine'; l2.frequency.value = 2.1; const l2g = ctx.createGain(); l2g.gain.value = 0.035; l2.connect(l2g); l2g.connect(g.gain); l2.start();
      o.connect(lp); lp.connect(g); g.connect(b); o.start();
      this.heart = { bus: b, g, lp };
      S.nodes += 10;
    }
    // (3) 재진입 플라즈마 로어 — 두터운 저역/중역 + 지지직 스파크
    {
      const b = mkBus();
      const add = (buf, type, freq, q, gain) => {
        const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
        const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
        const g = ctx.createGain(); g.gain.value = gain; s.connect(f); f.connect(g); g.connect(b); s.start();
        return { s, f, g };
      };
      const lo = add(this._noise.brown, 'lowpass', 135, 0.6, 0.68);
      const mid = add(this._noise.pink, 'bandpass', 430, 0.65, 0.52);
      const hi = add(this._noise.white, 'bandpass', 1500, 0.55, 0.20);
      const lfo = ctx.createOscillator(); lfo.frequency.value = 2.3; const lg = ctx.createGain(); lg.gain.value = 0.16; lfo.connect(lg); lg.connect(lo.g.gain); lfo.start();
      this.plasma = { bus: b, lo, mid, hi };
      S.nodes += 14;
    }
    // (4) 스파크 크래클 (지직거리는 고역)
    {
      const b = mkBus();
      const s = ctx.createBufferSource(); s.buffer = this._makeCrackle(); s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 3100; f.Q.value = 0.8;
      const g = ctx.createGain(); g.gain.value = 0.75; s.connect(f); f.connect(g); g.connect(b); s.start();
      const h = ctx.createBufferSource(); h.buffer = this._noise.white; h.loop = true;
      const hf = ctx.createBiquadFilter(); hf.type = 'highpass'; hf.frequency.value = 4600; hf.Q.value = 0.7;
      const hg = ctx.createGain(); hg.gain.value = 0.06; h.connect(hf); hf.connect(hg); hg.connect(b); h.start();
      this.crackle = { bus: b, s, f, g };
      S.nodes += 8;
    }
  },
  spaceStart() { S.spaceWanted = true; },
  spaceStop() { S.spaceWanted = false; this.spaceMix(0, 0, 0); },
  // 매 프레임 호출 — spaceK(진공 드론·심박), plasmaK(재진입 로어·스파크)
  spaceMix(spaceK, plasmaK, slowK) {
    if (!this.ready || !this.ctx || !this.spaceDrone) return;
    const s = clamp(spaceK || 0, 0, 1), p = clamp(plasmaK || 0, 0, 1);
    if (Math.abs(s - this._spaceMixLast.s) < 0.012 && Math.abs(p - this._spaceMixLast.p) < 0.012) return;
    this._spaceMixLast.s = s; this._spaceMixLast.p = p;
    const t = this.ctx.currentTime;
    try {
      this.spaceDrone.bus.gain.setTargetAtTime(s * 0.50, t, 0.25);
      this.heart.bus.gain.setTargetAtTime(s * 0.95 * (1 - 0.35 * clamp(slowK || 0, 0, 1)), t, 0.3);
      this.plasma.bus.gain.setTargetAtTime(p * 0.62, t, 0.12);
      this.crackle.bus.gain.setTargetAtTime(Math.pow(p, 1.5) * 0.52, t, 0.1);
    } catch (e) { S.errors++; }
  },

  // ---- v4.0 소닉붐: 0.15초 정적(마스터 덕킹) → 깊은 서브 드롭 + 파열 트랜지언트 + 리버브 테일
  sonicBoom() {
    if (!this._ensure()) return false;
    this.unlock();
    const ctx = this.ctx, t = ctx.currentTime + 0.01;
    try {
      const base = this.muted ? 0 : 1;
      const mg = this.master.gain;
      try {
        mg.cancelScheduledValues(t);
        mg.setValueAtTime(base, t);
        mg.linearRampToValueAtTime(base * 0.02, t + 0.025);
        mg.setValueAtTime(base * 0.02, t + 0.155);
        mg.linearRampToValueAtTime(base, t + 0.215);
      } catch (e) {}
      const tb = t + 0.16;
      this._duckWet(Math.min(0.85, WET_OUT + 0.4), 1.6);
      this._subThump({ t: tb, f0: 110, f1: 24, dur: 1.15, gain: 0.62 });
      this._subThump({ t: tb + 0.005, f0: 70, f1: 18, dur: 0.75, gain: 0.34 });
      this._noiseBurst({ t: tb, dur: 0.42, type: 'white', ftype: 'lowpass', f0: 5200, f1: 110, q: 0.6, gain: 0.55, attack: 0.004 });
      this._noiseBurst({ t: tb, dur: 0.085, type: 'white', ftype: 'highpass', f0: 2600, f1: 1800, q: 0.8, gain: 0.34, attack: 0.002 });
      this._noiseBurst({ t: tb + 0.02, dur: 1.5, type: 'brown', ftype: 'lowpass', f0: 150, f1: 40, q: 0.5, gain: 0.42 });
      this._subThump({ t: tb + 0.13, f0: 88, f1: 22, dur: 0.9, gain: 0.30 });
      this._noiseBurst({ t: tb + 0.125, dur: 0.3, type: 'white', ftype: 'lowpass', f0: 2400, f1: 110, q: 0.6, gain: 0.24, attack: 0.004 });
      S.sonicBooms++;
      S.lastSonic = { at: Date.now(), duck: 0.155, boomT: 0.16 };
    } catch (e) { S.errors++; }
    return true;
  },

  // ---- v4.4 제자리 점프(스프링보드 반동 타이밍) — 보드가 튕기는 "띠용~" 스윕 + 등급별 차임, launch=true 면 "퉁!" 발사 타격
  springJump(grade, launch) {
    if (!this._ensure()) return false;
    this.unlock();
    const ctx = this.ctx, t = ctx.currentTime + 0.006;
    try {
      const g = (grade === 'perfect' || grade === 'good') ? grade : 'miss';
      const lvl = g === 'perfect' ? 1 : (g === 'good' ? 0.6 : 0.22);
      // 보드 반동 스프링 "띠용~" — 상승하는 삼각파 스윕
      this._tone({ t, f0: 150 + 50 * lvl, f1: 360 + 280 * lvl, dur: 0.20 + 0.06 * lvl, gain: 0.035 + 0.05 * lvl, type: 'triangle', lp: 2400 + 800 * lvl, attack: 0.006 });
      this._tone({ t: t + 0.01, f0: 300 + 100 * lvl, f1: 720 + 520 * lvl, dur: 0.14 + 0.04 * lvl, gain: 0.02 + 0.03 * lvl, type: 'sine', attack: 0.004 });
      if (launch) {
        // 발사 "퉁!" — 서브 스러스트 + 반동 슬랩
        this._subThump({ t, f0: 120 + 30 * lvl, f1: 36, dur: 0.34 + 0.14 * lvl, gain: 0.18 + 0.22 * lvl });
        this._noiseBurst({ t, dur: 0.16, type: 'pink', ftype: 'bandpass', f0: 420, f1: 1600 + 1400 * lvl, q: 1.1, gain: 0.05 + 0.08 * lvl, attack: 0.004, sweep: 0.9 });
      }
      if (g === 'perfect') {
        this._bell({ t: t + 0.03, f0: 1318.51, dur: 0.6, gain: 0.05 });
        this._bell({ t: t + 0.10, f0: 1975.53, dur: 0.55, gain: 0.032 });
        this._noiseBurst({ t: t + 0.02, dur: 0.24, type: 'white', ftype: 'highpass', f0: 6000, f1: 9000, q: 0.7, gain: 0.024, attack: 0.02 });
      } else if (g === 'good') {
        this._bell({ t: t + 0.03, f0: 987.77, dur: 0.42, gain: 0.034 });
      }
      S.springJumps++; S.lastSpring = { grade: g, launch: !!launch, at: Date.now() };
    } catch (e) { S.errors++; }
    return true;
  },

  // ---- v4.0 공중 링 통과: 콤보에 따라 피치가 올라가는 맑은 벨 아르페지오
  ringChime(combo) {
    if (!this._ensure()) return;
    this.unlock();
    const ctx = this.ctx, t = ctx.currentTime + 0.01;
    try {
      const c = Math.max(1, combo | 0);
      const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
      const step = scale[Math.min(c - 1, scale.length - 1)];
      const base = 659.25 * Math.pow(2, step / 12);
      const notes = [base, base * Math.pow(2, 4 / 12), base * Math.pow(2, 7 / 12), base * 2];
      for (let i = 0; i < notes.length; i++) {
        this._bell({ t: t + i * 0.055, f0: notes[i], dur: 0.55 + 0.1 * i, gain: 0.058 + 0.006 * i });
        this._tone({ t: t + i * 0.055, f0: notes[i] * 2, dur: 0.28, gain: 0.014, type: 'sine', attack: 0.012 });
      }
      this._noiseBurst({ t: t + 0.02, dur: 0.22, type: 'white', ftype: 'highpass', f0: 6000, f1: 9000, q: 0.7, gain: 0.03, attack: 0.02 });
      S.ringChimes++; S.lastRing = { combo: c, base: +base.toFixed(1), at: Date.now() };
    } catch (e) { S.errors++; }
  },

  // ---- v4.8 러버덕 튜브 통과: 경쾌한 "꽥-꽥!" (나무 밴드패스 스윕) + 밝은 차임
  duckQuack() {
    if (!this._ensure()) return false;
    this.unlock();
    const ctx = this.ctx, t = ctx.currentTime + 0.01;
    try {
      const quack = (ts, f0, f1, dur, gain) => {
        const osc = ctx.createOscillator(); osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f0, ts);
        osc.frequency.exponentialRampToValueAtTime(f1, ts + dur * 0.86);
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
        bp.frequency.setValueAtTime(f0 * 2.4, ts); bp.Q.value = 3.4;
        bp.frequency.exponentialRampToValueAtTime(f1 * 2.1, ts + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, ts);
        g.gain.exponentialRampToValueAtTime(gain, ts + 0.012);
        g.gain.exponentialRampToValueAtTime(gain * 0.55, ts + dur * 0.55);
        g.gain.exponentialRampToValueAtTime(0.0001, ts + dur);
        osc.connect(bp); bp.connect(g); g.connect(this.bus);
        osc.start(ts); osc.stop(ts + dur + 0.03);
        S.nodes += 3;
      };
      quack(t, 560, 330, 0.16, 0.15);          // 꽥!
      quack(t + 0.19, 620, 350, 0.18, 0.13);   // 꽥!
      this._bell({ t: t + 0.02, f0: 987.77, dur: 0.5, gain: 0.05 });
      this._bell({ t: t + 0.11, f0: 1318.51, dur: 0.55, gain: 0.045 });
      this._noiseBurst({ t: t + 0.01, dur: 0.2, type: 'white', ftype: 'highpass', f0: 5200, f1: 8000, q: 0.7, gain: 0.02, attack: 0.02 });
      S.duckQuacks++; S.lastDuck = { at: Date.now() };
    } catch (e) { S.errors++; }
    return true;
  },

  // ---- v4.1 850m 홀드 해금 카운트다운 틱: 3→2→1 한 칸씩 올라가는 맥박 블립 (짧은 트라이앵글 + 벨 + 공기 틱)
  unlockTick(n) {
    if (!this._ensure()) return false;
    this.unlock();
    const ctx = this.ctx, t = ctx.currentTime + 0.01;
    try {
      const k = Math.max(1, Math.min(3, n | 0 || 1));
      const f = k === 3 ? 493.88 : (k === 2 ? 622.25 : 783.99);
      this._subThump({ t, f0: 140, f1: 70, dur: 0.09, gain: 0.05 });
      this._tone({ t: t + 0.004, f0: f, f1: f * 1.18, dur: 0.17, gain: 0.05, type: 'triangle', lp: 3000, attack: 0.004 });
      this._bell({ t: t + 0.012, f0: f * 2, dur: 0.24, gain: 0.014 });
      this._noiseBurst({ t, dur: 0.035, type: 'white', ftype: 'highpass', f0: 3600, f1: 5200, q: 0.8, gain: 0.018, attack: 0.001 });
      S.unlockTicks++; S.lastTick = { n: k, f: +f.toFixed(2), at: Date.now() };
    } catch (e) { S.errors++; }
    return true;
  },

  // ---- v4.0 우주 해금 팡파르: 상승 신스 아르페지오 + 리저 + 알림 벨
  unlockFanfare() {
    if (!this._ensure()) return;
    this.unlock();
    const ctx = this.ctx, t = ctx.currentTime + 0.02;
    try {
      this._duckWet(Math.min(0.7, WET_OUT + 0.25), 1.2);
      this._noiseBurst({ t, dur: 0.75, type: 'white', ftype: 'bandpass', f0: 500, f1: 6500, q: 1.1, gain: 0.12, attack: 0.25, sweep: 0.95 });
      this._subThump({ t: t + 0.62, f0: 130, f1: 42, dur: 0.45, gain: 0.32 });
      const seq = [329.63, 415.3, 523.25, 659.25, 830.61, 1046.5, 1318.51];
      for (let i = 0; i < seq.length; i++) {
        const tt = t + 0.08 + i * 0.075;
        this._tone({ t: tt, f0: seq[i], dur: 0.34, gain: 0.085, type: 'sawtooth', lp: 2400 + i * 350, attack: 0.008 });
        this._tone({ t: tt, f0: seq[i] * 2, dur: 0.26, gain: 0.03, type: 'triangle', attack: 0.006 });
        this._bell({ t: tt + 0.01, f0: seq[i] * 2, dur: 0.42, gain: 0.022 });
      }
      this._bell({ t: t + 0.68, f0: 1568.0, dur: 1.3, gain: 0.06 });
      this._bell({ t: t + 0.68, f0: 1046.5, dur: 1.5, gain: 0.05 });
      S.unlocks++;
    } catch (e) { S.errors++; }
  },

  // ---- 사용자 제스처 unlock
  unlock() {
    if (!this._ensure()) {
      // Web Audio 불가 → HTMLAudioElement 폴백으로 BGM 이라도 재생
      if (BGMX.mode === 'none' || BGMX.mode === 'htmlaudio') { BGMX.mode = 'htmlaudio'; if (BGMX.musicOn) { try { this._bgmStartHtml(BGMX.scene); } catch (e) {} } }
      return false;
    }
    try {
      if (this.ctx.state === 'suspended') { const p = this.ctx.resume(); if (p && p.catch) p.catch(() => {}); }
      this.unlocked = true;
    } catch (e) { S.errors++; }
    try { if (BGMX.musicOn) this._bgmSync(); } catch (e) { BGMX.errors++; }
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

  // ---- 리버브 웻 레벨 (입수·결과 순간 잠깐 키웠다가 복귀 / 수중에선 먹먹하게)
  _wetTo(level, t, tc) {
    if (!this.wetGain) return;
    try { this.wetGain.gain.setTargetAtTime(level, t, tc == null ? 0.04 : tc); } catch (e) {}
  },
  _wetBase() { return S.underOn ? WET_UNDER : WET_OUT; },
  _duckWet(level, hold) {
    if (!this.ctx || !this.wetGain) return;
    const t = this.ctx.currentTime;
    try {
      const g = this.wetGain.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(level, t, 0.03);
      g.setTargetAtTime(this._wetBase(), t + (hold || 0.5), 0.35);
    } catch (e) {}
  },

  // ---- 낙하 바람 (매 프레임 호출) · slowK: 저속모드면 공기가 더 묵직하고 드라마틱하게 감속
  startWind() {
    if (!this._ensure()) return;
    this.unlock();
    S.windOn = true;
  },
  stopWind() {
    S.windOn = false;
    if (!this.ctx || !this.wind) return;
    const t = this.ctx.currentTime, w = this.wind;
    try {
      for (const k of ['rum', 'low', 'mid', 'hi', 'res']) w[k].g.gain.setTargetAtTime(0, t, 0.15);
    } catch (e) {}
  },
  updateWind(speedK, dt, active, slowK) {
    if (!this.ready || !this.ctx || !this.wind) return;
    const w = this.wind, t = this.ctx.currentTime;
    const k = clamp(speedK, 0, 1);
    const slow = clamp(slowK || 0, 0, 1);
    this._slowK = slow;
    const on = active && S.windOn;
    try {
      const ts = 1 - 0.55 * slow;   // 저속모드: 변조도 천천히
      const lfo = 0.86 + 0.10 * Math.sin(t * 2.3 * ts) + 0.05 * Math.sin(t * 5.7 * ts + 1.1);
      const lowF = (90 + 300 * k + 700 * k * k) * (1 - 0.12 * slow) * lfo;
      const lowG = on ? (0.05 + 0.36 * Math.pow(k, 1.3)) * lfo * (1 + 0.35 * slow) : 0;
      const midF = (260 + 520 * k) * lfo;
      const midG = on ? (0.03 + 0.30 * Math.pow(k, 1.25)) * lfo * (1 + 0.28 * slow) : 0;
      const hiF = (1200 + 3000 * k) * (0.94 + 0.06 * Math.sin(t * 3.1 * ts + 0.4));
      const hiG = on ? 0.075 * Math.pow(k, 2.2) * (1 - 0.35 * slow) : 0;     // 거친 고역은 줄이고
      const rumG = on ? (0.045 + 0.30 * Math.pow(k, 1.15)) * (1 + 0.45 * slow) : 0;  // 저역 럼블은 키운다
      const whF = (520 + 720 * k) * (1 + 0.06 * Math.sin(t * 1.7 * ts));
      const whG = on ? 0.035 * Math.pow(k, 2.6) : 0;
      w.rum.f.frequency.setTargetAtTime(70 + 160 * k, t, 0.1); w.rum.g.gain.setTargetAtTime(rumG, t, 0.12);
      w.low.f.frequency.setTargetAtTime(lowF, t, 0.09); w.low.g.gain.setTargetAtTime(lowG, t, 0.11);
      w.mid.f.frequency.setTargetAtTime(midF, t, 0.09); w.mid.g.gain.setTargetAtTime(midG, t, 0.11);
      w.hi.f.frequency.setTargetAtTime(hiF, t, 0.08); w.hi.g.gain.setTargetAtTime(hiG, t, 0.11);
      w.res.f.frequency.setTargetAtTime(whF, t, 0.1); w.res.g.gain.setTargetAtTime(whG, t, 0.12);
    } catch (e) { S.errors++; }
  },

  // ---- 회전/탭 우쉬 "휙!" (slow=true면 소리도 길게 늘어짐)
  whoosh(strength, kind, slow) {
    if (!this._ensure()) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.005;
    const st = clamp(strength == null ? 0.6 : strength, 0.1, 1);
    const base = kind === 'tap' ? 0.16 : 0.24;
    const dur = base * (slow ? 1.55 : 1);
    try {
      const src = ctx.createBufferSource(); src.buffer = this._noise[Math.random() < 0.6 ? 'white' : 'pink'];
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.3;
      const g = ctx.createGain();
      const f0 = kind === 'tap' ? 900 : 520, f1 = kind === 'tap' ? 2600 : 2000, f2 = kind === 'tap' ? 1300 : 700;
      f.frequency.setValueAtTime(f0, t);
      f.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.42);
      f.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.13 * st, t + dur * 0.22);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g);
      let out = g;
      const p = this._pan((Math.random() * 2 - 1) * 0.35); if (p) { g.connect(p); out = p; }
      out.connect(this.bus);
      src.start(t, Math.random() * 1.2, dur + 0.03); src.stop(t + dur + 0.05);
      S.whooshes++; S.nodes += 5;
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
    src.connect(f); f.connect(g);
    let out = g;
    if (o.pan != null) { const p = this._pan(o.pan); if (p) { g.connect(p); out = p; } }
    out.connect(o.dest || this.bus);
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
  // 수면 임팩트 트랜지언트 — 짧은 물막 파열(고역 클릭)
  _impact(t, gain, f0, f1, dur) {
    this._noiseBurst({ t, dur: dur || 0.05, type: 'white', ftype: 'highpass', f0: f0 || 2200, f1: f1 || 3800, q: 0.85, gain, attack: 0.0015 });
    this._noiseBurst({ t: t + 0.002, dur: (dur || 0.05) * 0.9, type: 'white', ftype: 'bandpass', f0: (f0 || 2200) * 0.7, f1: (f1 || 3800) * 0.6, q: 1.2, gain: gain * 0.55, attack: 0.002 });
  },
  // 물속 캐비티 공진 "덩/푸옹" — 피치 하강 서브 + 둥근 공진음
  _cavity(o) {
    this._subThump({ t: o.t, f0: o.f0, f1: o.f1, dur: o.dur, gain: o.gain });
    if (o.res) {
      const ctx = this.ctx, t = o.t;
      const osc = ctx.createOscillator(); osc.type = 'triangle';
      osc.frequency.setValueAtTime(o.res, t);
      osc.frequency.exponentialRampToValueAtTime(o.res * 0.55, t + o.dur * 0.9);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.resGain || 0.08), t + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.6;
      osc.connect(lp); lp.connect(g); g.connect(this.bus);
      osc.start(t); osc.stop(t + o.dur + 0.03);
      S.nodes += 4;
    }
  },
  // 물방울/물보라 스프레이 그레인 — 미세 밴드패스 버스트 N개가 시간차로 튀는 질감
  _sprayGrains(o) {
    const ctx = this.ctx, t0 = o.t, n = o.count | 0;
    for (let i = 0; i < n; i++) {
      const t = t0 + Math.pow(Math.random(), 1.6) * o.dur;
      const dur = 0.012 + Math.random() * (o.maxDur || 0.055);
      const f0 = o.fMin + Math.random() * (o.fMax - o.fMin);
      const src = ctx.createBufferSource(); src.buffer = this._noise[Math.random() < 0.7 ? 'white' : 'pink'];
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = f0; f.Q.value = 1.0 + Math.random() * 2.6;
      const g = ctx.createGain();
      const pk = (o.gain || 0.06) * (0.35 + Math.random() * 0.9);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, pk), t + dur * 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g);
      let out = g;
      const p = this._pan((Math.random() * 2 - 1) * (o.spread == null ? 0.7 : o.spread)); if (p) { g.connect(p); out = p; }
      out.connect(this.bus);
      const off = Math.random() * 1.8;
      src.start(t, off, dur + 0.01); src.stop(t + dur + 0.02);
      S.nodes += 5; this._grains++;
    }
  },
  _bubbleBlips(o) {
    const ctx = this.ctx, t0 = o.t;
    const n = o.count | 0;
    for (let i = 0; i < n; i++) {
      // 불규칙 간격: 앞쪽에 몰리고 뒤로 드문드문 — "보글보글"
      const t = t0 + Math.pow(Math.random(), 1.35) * o.dur;
      const f0 = o.fMin + Math.random() * (o.fMax - o.fMin);
      const dur = 0.03 + Math.random() * Math.random() * 0.08;
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f0 * (1.35 + Math.random() * 0.65), t + dur);
      const g = ctx.createGain();
      const pk = (o.gain || 0.06) * (0.45 + Math.random() * 0.8);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, pk), t + 0.005 + Math.random() * 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let out = osc;
      if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; osc.connect(f); out = f; }
      out.connect(g);
      let outN = g;
      const p = this._pan((Math.random() * 2 - 1) * 0.45); if (p) { g.connect(p); outN = p; }
      outN.connect(this.bus);
      osc.start(t); osc.stop(t + dur + 0.02);
      S.nodes += (o.lp ? 6 : 4);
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
    S.nodes += (o.lp ? 4 : 2);
  },
  // 부드러운 벨 (기본음 + 배음 2·3배 + 삼각파 몸통, 소프트 어택)
  _bell(o) {
    const ctx = this.ctx, t = o.t;
    const parts = [[1.0, 1.0, 'sine'], [2.0, 0.32, 'sine'], [3.01, 0.12, 'sine'], [1.0, 0.32, 'triangle']];
    for (const [mul, gk, type] of parts) {
      const osc = ctx.createOscillator(); osc.type = type; osc.frequency.setValueAtTime(o.f0 * mul, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain * gk), t + (o.attack || 0.03) * (mul > 1 ? 0.7 : 1));
      g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur * (mul > 2 ? 0.45 : (mul > 1 ? 0.65 : 1)));
      osc.connect(g); g.connect(this.bus);
      osc.start(t); osc.stop(t + o.dur + 0.05);
      S.nodes += 2;
    }
  },

  // ---- 입수 스플래시 "풍덩!" 4단계 × 속도/높이 무게감 (v3.1 리파인)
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
    const slow = !!o.slow;
    let grains = 0;
    try {
      this._duckWet(Math.min(0.7, WET_OUT + 0.22), 0.6);   // 입수 순간 야외 리버브를 잠깐 더 크게
      if (tier === 'rip') {
        // 1) 완벽한 수직 입수 — 날카롭고 작은 "촥! 첨벙"
        this._impact(t, 0.32 * (0.7 + 0.3 * power), 2600, 4600, 0.04);
        this._noiseBurst({ t: t + 0.01, dur: 0.16, type: 'white', ftype: 'bandpass', f0: 1700, f1: 620, q: 0.9, gain: 0.15 });
        this._cavity({ t: t + 0.008, f0: 120, f1: 62, dur: 0.14 + 0.06 * tall, gain: 0.07 + 0.12 * tall, res: 210, resGain: 0.035 + 0.03 * tall });
        this._sprayGrains({ t: t + 0.02, count: 12, fMin: 1400, fMax: 4600, dur: 0.34, gain: 0.045, maxDur: 0.04 }); grains = 12;
        this._noiseBurst({ t: t + 0.04, dur: 0.5, type: 'pink', ftype: 'lowpass', f0: 480, f1: 150, q: 0.55, gain: 0.05 + 0.04 * tall });
        this._bubbleBlips({ t: t + 0.10, count: 8, fMin: 820, fMax: 2000, dur: 0.45, gain: 0.05 });
        this._tone({ t: t + 0.02, f0: 1760, f1: 1320, dur: 0.09, gain: 0.032, type: 'sine' });
      } else if (tier === 'clean') {
        // 2) 깔끔한 입수 — 맑고 시원한 "첨벙~"
        this._impact(t, 0.30, 2200, 3800, 0.05);
        this._noiseBurst({ t: t, dur: 0.30, type: 'white', ftype: 'bandpass', f0: 2000, f1: 480, q: 0.75, gain: 0.27 });
        this._cavity({ t: t, f0: 118, f1: 50, dur: 0.24 + 0.10 * tall, gain: 0.14 + 0.20 * tall, res: 190, resGain: 0.05 + 0.03 * tall });
        this._noiseBurst({ t: t + 0.035, dur: 0.6 + 0.15 * tall, type: 'pink', ftype: 'lowpass', f0: 1000, f1: 220, q: 0.6, gain: 0.15 + 0.08 * tall });
        this._sprayGrains({ t: t + 0.03, count: 20, fMin: 900, fMax: 4200, dur: 0.55, gain: 0.05 }); grains = 20;
        this._bubbleBlips({ t: t + 0.10, count: 14, fMin: 560, fMax: 1400, dur: 0.8, gain: 0.05 });
      } else if (tier === 'normal') {
        // 3) 보통 입수 — 묵직한 "풍덩!"
        this._impact(t, 0.32, 2000, 3200, 0.055);
        this._noiseBurst({ t: t, dur: 0.65, type: 'white', ftype: 'lowpass', f0: 2600, f1: 180, q: 0.7, gain: 0.35 });
        this._cavity({ t: t, f0: 100, f1: 38, dur: 0.34 + 0.16 * tall, gain: 0.24 + 0.26 * tall, res: 165, resGain: 0.07 + 0.04 * tall });
        this._noiseBurst({ t: t + 0.04, dur: 1.05 + 0.4 * tall, type: 'pink', ftype: 'lowpass', f0: 760, f1: 110, q: 0.6, gain: 0.24 + 0.12 * tall });
        this._noiseBurst({ t: t + 0.05, dur: 1.2 + 0.5 * tall, type: 'brown', ftype: 'lowpass', f0: 150, f1: 55, q: 0.5, gain: 0.20 + 0.15 * tall });
        this._sprayGrains({ t: t + 0.03, count: 28, fMin: 600, fMax: 3600, dur: 0.85, gain: 0.05 }); grains = 28;
        this._noiseBurst({ t: t + 0.16, dur: 0.85 + 0.5 * tall, type: 'pink', ftype: 'bandpass', f0: 640, f1: 240, q: 0.5, gain: 0.11 });
        this._bubbleBlips({ t: t + 0.15, count: 20, fMin: 360, fMax: 1050, dur: 1.1, gain: 0.05 });
      } else {
        // 4) 배치기/등치기 — "철푸덕!! 콰앙~" (수면 슬랩 + 저역 붐 + 풍성한 물보라 + 잔물결 + 짧은 코믹 톤)
        this._impact(t, 0.46, 1900, 3200, 0.05);
        this._noiseBurst({ t: t + 0.006, dur: 0.075, type: 'white', ftype: 'bandpass', f0: 2900, f1: 1250, q: 1.7, gain: 0.44, attack: 0.002 });
        this._noiseBurst({ t: t + 0.042, dur: 0.11, type: 'white', ftype: 'bandpass', f0: 2000, f1: 700, q: 1.2, gain: 0.24, attack: 0.004 });
        this._cavity({ t: t + 0.005, f0: 108, f1: 28, dur: 0.60 + 0.28 * tall, gain: 0.42 + 0.24 * tall, res: 150, resGain: 0.10 + 0.05 * tall });
        this._noiseBurst({ t: t + 0.02, dur: 1.15, type: 'white', ftype: 'lowpass', f0: 2900, f1: 140, q: 0.7, gain: 0.44 });
        this._noiseBurst({ t: t + 0.08, dur: 1.7 + 0.9 * tall, type: 'pink', ftype: 'lowpass', f0: 820, f1: 85, q: 0.6, gain: 0.30 + 0.12 * tall });
        this._noiseBurst({ t: t + 0.05, dur: 1.4 + 0.6 * tall, type: 'brown', ftype: 'lowpass', f0: 140, f1: 55, q: 0.5, gain: 0.32 + 0.2 * tall });
        this._sprayGrains({ t: t + 0.015, count: 35, fMin: 500, fMax: 4000, dur: 1.0, gain: 0.06 }); grains = 35;
        this._noiseBurst({ t: t + 0.24, dur: 0.55, type: 'pink', ftype: 'bandpass', f0: 900, f1: 320, q: 0.6, gain: 0.16 });
        this._noiseBurst({ t: t + 0.46, dur: 0.65, type: 'pink', ftype: 'bandpass', f0: 760, f1: 280, q: 0.6, gain: 0.12 });
        this._noiseBurst({ t: t + 0.72, dur: 0.70, type: 'pink', ftype: 'bandpass', f0: 620, f1: 240, q: 0.6, gain: 0.085 });
        this._bubbleBlips({ t: t + 0.20, count: 32, fMin: 260, fMax: 900, dur: 1.5, gain: 0.055 });
        // 짧은 코믹 아픔 리액션 톤 (부드러운 하강)
        this._tone({ t: t + 0.16, f0: 330, f1: 150, dur: 0.28, gain: 0.07, type: 'triangle', lp: 900, vib: 10, vibDepth: 10, attack: 0.03 });
      }
      // v4.0 우주 수증기 폭발 입수 — 뜨거운 "치이이이이익~"(고역 밴드패스 히스 + 보일링 기포) 레이어 결합
      if (o.steam) {
        this._noiseBurst({ t: t + 0.07, dur: 0.20, type: 'white', ftype: 'bandpass', f0: 8200, f1: 5200, q: 1.4, gain: 0.21, attack: 0.004 });
        this._noiseBurst({ t: t + 0.02, dur: 1.9 + 0.5 * tall, type: 'white', ftype: 'bandpass', f0: 6800, f1: 2900, q: 0.75, gain: 0.16, attack: 0.012, sweep: 0.8 });
        this._noiseBurst({ t: t + 0.05, dur: 1.25, type: 'white', ftype: 'highpass', f0: 5200, f1: 4200, q: 0.9, gain: 0.085 });
        this._sprayGrains({ t: t + 0.04, count: 26, fMin: 3800, fMax: 7600, dur: 1.35, gain: 0.028, maxDur: 0.035 });
        this._bubbleBlips({ t: t + 0.08, count: 26, fMin: 420, fMax: 1500, dur: 1.6, gain: 0.05 });
        this._noiseBurst({ t: t + 0.10, dur: 1.6 + 0.4 * tall, type: 'pink', ftype: 'bandpass', f0: 3600, f1: 1800, q: 0.6, gain: 0.05 });
        S.steams++;
      }
      S.lastSplash = { tier, speedK: +speedK.toFixed(2), heightK: +heightK.toFixed(2), tall: +tall.toFixed(2), bellyflop: !!o.bellyflop, backflop: !!o.backflop, diffDeg: o.diffDeg, grains, slow, steam: !!o.steam, at: Date.now() };
      S.splashes.push(S.lastSplash); if (S.splashes.length > 30) S.splashes.shift();
    } catch (e) { S.errors++; }
  },

  // ---- 수중 전환 (마스터 로우패스 + 기포 루프 + 깊은 럼블 + 리버브 웻 감소)
  underwater(on) {
    if (!this._ensure()) return;
    S.underOn = !!on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    try {
      const f = on ? 420 : 18000;
      this.muffle.frequency.cancelScheduledValues(t);
      this.muffle.frequency.setTargetAtTime(f, t, on ? 0.06 : 0.16);
      this._wetTo(on ? WET_UNDER : WET_OUT, t, on ? 0.08 : 0.2);
      if (this.wbub) {
        this.wbub.g.gain.cancelScheduledValues(t);
        this.wbub.g.gain.setTargetAtTime(on ? 0.085 : 0, t, on ? 0.12 : 0.2);
        this.wbub.filt.frequency.setTargetAtTime(on ? 360 : 300, t, 0.2);
      }
      if (this.rumble) {
        this.rumble.g.gain.cancelScheduledValues(t);
        this.rumble.g.gain.setTargetAtTime(on ? 0.17 : 0, t, on ? 0.15 : 0.25);
        this.rumble.filt.frequency.setTargetAtTime(on ? 110 : 80, t, 0.2);
      }
    } catch (e) { S.errors++; }
  },

  // ---- 수중 기포 "보글보글" (동글동글·불규칙)
  bubbles(dur) {
    if (!this._ensure()) return;
    const d = dur == null ? 1.5 : dur;
    try {
      const t = this.ctx.currentTime + 0.02;
      const n = Math.max(4, Math.round(16 * d));
      this._bubbleBlips({ t, count: n, fMin: 280, fMax: 920, dur: d, gain: 0.06, lp: 1100 });
    } catch (e) { S.errors++; }
  },

  // ---- 수면 부상 + 작은 물튀김
  surface() {
    if (!this._ensure()) return;
    const t = this.ctx.currentTime + 0.01;
    try {
      this._impact(t, 0.10, 1400, 2600, 0.03);
      this._noiseBurst({ t, dur: 0.22, type: 'white', ftype: 'bandpass', f0: 1300, f1: 780, q: 0.8, gain: 0.13 });
      this._noiseBurst({ t: t + 0.02, dur: 0.36, type: 'pink', ftype: 'lowpass', f0: 600, f1: 190, q: 0.6, gain: 0.07 });
      this._sprayGrains({ t: t + 0.02, count: 6, fMin: 900, fMax: 3200, dur: 0.3, gain: 0.03, maxDur: 0.035 });
      this._bubbleBlips({ t: t + 0.05, count: 4, fMin: 680, fMax: 1250, dur: 0.28, gain: 0.04 });
      S.surfaces++;
    } catch (e) { S.errors++; }
  },

  // ---- 결과 사운드: 완벽/좋음 = 따뜻한 벨/패드 아르페지오 · 배치기/아픔 = 부드러운 저역 퍼커시브 + 짧은 하강
  result(mood, isRip, bellyflop) {
    if (!this._ensure()) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.02;
    try {
      this._duckWet(Math.min(0.68, WET_OUT + 0.2), 1.2);
      if (mood === 'happy') {
        const seq = isRip ? [523.25, 659.25, 783.99, 987.77, 1318.5] : [523.25, 659.25, 783.99];
        for (const pf of [130.81, 392.0, 523.25]) this._tone({ t, f0: pf, dur: 1.6, gain: 0.026, type: 'sine', attack: 0.2, lp: 1400 });
        for (let i = 0; i < seq.length; i++) {
          const tt = t + 0.05 + i * 0.11;
          this._bell({ t: tt, f0: seq[i], dur: 1.05, gain: 0.072 });
          this._tone({ t: tt, f0: seq[i] * 2, dur: 0.5, gain: 0.02, type: 'sine', attack: 0.02 });
        }
        if (isRip) this._bell({ t: t + 0.62, f0: 1568.0, dur: 1.3, gain: 0.048 });
      } else if (mood === 'ok') {
        this._bell({ t, f0: 440, dur: 0.7, gain: 0.06 });
        this._bell({ t: t + 0.17, f0: 554.37, dur: 0.8, gain: 0.055 });
      } else {
        this._subThump({ t: t + 0.02, f0: 120, f1: 46, dur: 0.32, gain: bellyflop ? 0.20 : 0.14 });
        this._tone({ t, f0: bellyflop ? 300 : 260, f1: bellyflop ? 118 : 130, dur: bellyflop ? 0.42 : 0.34, gain: 0.085, type: 'triangle', lp: 780, vib: 8, vibDepth: 10, attack: 0.03 });
        this._tone({ t: t + 0.02, f0: 150, f1: 72, dur: 0.36, gain: 0.05, type: 'sine', attack: 0.02 });
      }
      S.results++;
    } catch (e) { S.errors++; }
  },

  // ====================================================================== v4.5 BGM (배경음악 4종 · 심리스 무한 루프)
  // ---- 지연 로딩: 현재 씬 곡을 1순위로 fetch, 나머지 3곡은 idle 때 백그라운드 프리페치(실패해도 게임/SFX 무관)
  bgmPrefetch(sceneKey) {
    try {
      if (sceneKey && BGM.tracks[sceneKey]) BGMX.scene = sceneKey;
      this._bgmLoad(BGMX.scene);
      if (BGMX.prefetchScheduled) return;
      BGMX.prefetchScheduled = true;
      const rest = () => { for (const k of BGM.keys) { if (k !== BGMX.scene) { try { this._bgmLoad(k); } catch (e) {} } } };
      if (typeof window.requestIdleCallback === 'function') {
        try { window.requestIdleCallback(rest, { timeout: 2500 }); return; } catch (e) {}
      }
      setTimeout(rest, BGM.prefetchDelayMs);
    } catch (e) { BGMX.errors++; }
  },

  _bgmLoad(key) {
    if (!BGM.tracks[key]) key = 'day';
    if (BGMX.buffers[key]) return Promise.resolve(BGMX.buffers[key]);
    if (BGMX.loading[key]) return BGMX.loading[key];
    let p;
    if (BGMX.raw[key]) p = Promise.resolve(BGMX.raw[key]);
    else {
      BGMX.loadState[key] = 'loading';
      p = fetch(BGM_URL(key))
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
        .then((ab) => { BGMX.raw[key] = ab; BGMX.rawBytes[key] = ab.byteLength; BGMX.loadState[key] = 'fetched'; return ab; })
        .catch((e) => {
          BGMX.loadState[key] = 'error'; BGMX.errors++;
          try { console.warn('[sky] bgm fetch', key, e && e.message); } catch (_) {}
          if (BGMX.scene === key && BGMX.musicOn) this._bgmFallbackStart(key);
          return null;
        });
    }
    p = p.then((ab) => {
      if (!ab) return null;
      if (this.ctx && BGMX.mode !== 'htmlaudio' && !BGMX.buffers[key]) return this._bgmDecode(key);
      return null;
    });
    const done = p.then((buf) => { delete BGMX.loading[key]; return buf; }, () => { delete BGMX.loading[key]; return null; });
    BGMX.loading[key] = done;
    return done;
  },

  _bgmDecode(key) {
    if (BGMX.buffers[key]) return Promise.resolve(BGMX.buffers[key]);
    const ab = BGMX.raw[key]; if (!ab || !this.ctx) return Promise.resolve(null);
    if (BGMX.decoding[key]) return BGMX.decoding[key];
    let copy; try { copy = ab.slice(0); } catch (e) { copy = ab; }
    BGMX.loadState[key] = 'decoding';
    let pr;
    try {
      pr = this.ctx.decodeAudioData(copy).then((buf) => {
        BGMX.buffers[key] = buf;
        BGMX.decoded[key] = { duration: +buf.duration.toFixed(3), channels: buf.numberOfChannels, sampleRate: buf.sampleRate, length: buf.length };
        BGMX.loadState[key] = 'ready'; delete BGMX.decoding[key];
        if (BGMX.scene === key && BGMX.musicOn && this.ctx && BGMX.mode !== 'htmlaudio') this._bgmStart(key);
        return buf;
      }).catch((e) => {
        BGMX.loadState[key] = 'error'; BGMX.errors++; delete BGMX.decoding[key];
        try { console.warn('[sky] bgm decode', key, e && e.message); } catch (_) {}
        if (BGMX.scene === key && BGMX.musicOn) this._bgmFallbackStart(key);
        return null;
      });
    } catch (e) { BGMX.loadState[key] = 'error'; BGMX.errors++; return Promise.resolve(null); }
    BGMX.decoding[key] = pr;
    return pr;
  },

  _bgmOnCtx() {
    // 이미 받아 둔(프리페치) 버퍼를 디코드하고 현재 씬 트랙을 시작한다
    for (const k of BGM.keys) { if (BGMX.raw[k] && !BGMX.buffers[k]) { try { this._bgmDecode(k); } catch (e) {} } }
    this._bgmSync();
  },

  _bgmSync() {
    const key = BGMX.scene;
    if (BGMX.mode === 'htmlaudio') { if (BGMX.musicOn) this._bgmStartHtml(key); return; }
    if (!this.ctx || !this.bgmOut || !BGMX.musicOn) return;      // 사용자 제스처 전 — unlock() 때 시작
    try { if (this.ctx.state === 'suspended') { const p = this.ctx.resume(); if (p && p.catch) p.catch(() => {}); } } catch (e) {}
    if (BGMX.buffers[key]) { this._bgmStart(key); return; }
    this._bgmLoad(key).then((buf) => { if (buf && BGMX.musicOn && BGMX.mode === 'webaudio' && BGMX.scene === key) this._bgmStart(key); });
  },

  // ---- AudioBufferSourceNode(loop=true) 샘플 단위 갭리스 재생 + 1.2초 크로스페이드
  _bgmStart(key) {
    if (!this.ctx || !this.bgmOut || BGMX.mode !== 'webaudio') return false;
    const buf = BGMX.buffers[key]; if (!buf) return false;
    if (BGMX.nodes.some((n) => n.key === key && !n.stopping)) { BGMX.current = key; return true; }
    const ctx = this.ctx, t = ctx.currentTime, X = BGM.crossfade;
    let node;
    try {
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
      src.connect(g); g.connect(this.bgmOut);
      src.start(t);
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(1, t + X);
      node = { key, src, gain: g, loop: true, stopping: false, stopAt: null, startedAt: +t.toFixed(3) };
      BGMX.nodes.push(node);
      src.onended = () => {
        const i = BGMX.nodes.indexOf(node); if (i >= 0) BGMX.nodes.splice(i, 1);
        if (BGMX.mode === 'webaudio' && BGMX.current === key && !BGMX.nodes.some((n) => n.key === key && !n.stopping)) BGMX.current = null;
      };
    } catch (e) { BGMX.errors++; return false; }
    let prev = null;
    for (const n of BGMX.nodes) {
      if (n === node || n.stopping) continue;
      prev = n.key; n.stopping = true; n.stopAt = +(t + X + 0.05).toFixed(3);
      try {
        const cur = Math.max(0.0001, n.gain.gain.value);
        n.gain.gain.cancelScheduledValues(t);
        n.gain.gain.setValueAtTime(cur, t);
        n.gain.gain.linearRampToValueAtTime(0.0001, t + X);
        n.src.stop(t + X + 0.05);
      } catch (e) { BGMX.errors++; }
    }
    BGMX.current = key; BGMX.switches++; if (prev) BGMX.crossfades++;
    BGMX.lastSwitch = { from: prev, to: key, at: Date.now(), dur: X };
    BGMX.started = true;
    this._bgmApplyOut(0.02);
    return true;
  },

  _bgmApplyOut(tc) {
    const target = BGMX.musicOn ? BGMX.duckTarget : 0;
    if (BGMX.mode === 'htmlaudio') { this._bgmHtmlVol(); return; }
    if (!this.ctx || !this.bgmOut) return;
    const t = this.ctx.currentTime;
    try { this.bgmOut.gain.cancelScheduledValues(t); this.bgmOut.gain.setTargetAtTime(target, t, tc == null ? 0.10 : tc); } catch (e) { BGMX.errors++; }
  },

  _bgmStopAll(fade) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime, X = Math.max(0.05, fade == null ? 0.25 : fade);
    for (const n of BGMX.nodes) {
      if (n.stopping) continue;
      n.stopping = true; n.stopAt = +(t + X + 0.03).toFixed(3);
      try {
        n.gain.gain.cancelScheduledValues(t);
        n.gain.gain.setValueAtTime(Math.max(0.0001, n.gain.gain.value), t);
        n.gain.gain.linearRampToValueAtTime(0.0001, t + X);
        n.src.stop(t + X + 0.03);
      } catch (e) { BGMX.errors++; }
    }
  },

  // ---- 🎵 음악 토글 (localStorage 저장 · 기본 ON)
  setMusic(on) {
    const want = !!on;
    BGMX.musicOn = want;
    try { localStorage.setItem(BGM_STORE_KEY, want ? 'on' : 'off'); } catch (e) {}
    if (want) {
      if (BGMX.mode === 'htmlaudio') this._bgmStartHtml(BGMX.scene);
      else this._bgmSync();
      this._bgmApplyOut(0.08);
    } else {
      this._bgmApplyOut(0.06);
      if (BGMX.mode === 'htmlaudio') this._bgmHtmlStopAll(); else this._bgmStopAll(0.25);
    }
    if (this.onBgmChange) { try { this.onBgmChange(BGMX.musicOn); } catch (e) {} }
    return BGMX.musicOn;
  },
  toggleMusic() { return this.setMusic(!BGMX.musicOn); },
  isMusicOn() { return BGMX.musicOn; },

  // ---- 현재 시간대/우주 모드에 맞는 트랙으로 자동 크로스페이드
  setBgmScene(key) {
    if (!BGM.tracks[key]) key = 'day';
    BGMX.scene = key;
    if (BGMX.mode === 'htmlaudio') { if (BGMX.musicOn) this._bgmStartHtml(key); return key; }
    if (this.ctx && BGMX.musicOn) this._bgmSync();
    else { try { this._bgmLoad(key); } catch (e) {} }
    return key;
  },

  // ---- SFX 자동 덕킹: 대기 0.38 · 낙하/점프/재진입 0.22 · 입수 직후 1.2초 0.14 · 결과 0.35
  setBgmDuck(level, mode) {
    const lv = clamp(level == null ? BGM.levels.title : level, 0, 1);
    const md = mode || '';
    if (Math.abs(lv - BGMX.duckTarget) < 0.003 && md === BGMX.duckMode) return;
    BGMX.duckTarget = lv; BGMX.duckMode = md; BGMX.duckChanges++;
    BGMX.duckHistory.push({ level: lv, mode: md, at: Date.now() });
    if (BGMX.duckHistory.length > 40) BGMX.duckHistory.shift();
    this._bgmApplyOut(0.10);
  },

  // ---- HTMLAudioElement(loop) 폴백 — Web Audio 불가/디코드 실패 시에도 BGM 은 이중 안전하게 재생
  _bgmFallbackStart(key) {
    BGMX.mode = 'htmlaudio'; BGMX.fallback = true;
    if (BGMX.musicOn) this._bgmStartHtml(key);
  },
  bgmForceFallback() {   // 검증용: Web Audio 노드를 끄고 HTMLAudioElement 경로로 즉시 전환
    if (this.ctx) this._bgmStopAll(0.05);
    BGMX.mode = 'htmlaudio'; BGMX.fallback = true; BGMX.current = null;
    if (BGMX.musicOn) this._bgmStartHtml(BGMX.scene);
    return BGMX.mode;
  },
  bgmUseWebAudio() {     // 검증용: 폴백 해제
    this._bgmHtmlStopAll(); BGMX.mode = this.ctx ? 'webaudio' : 'none';
    if (this.ctx && BGMX.musicOn) this._bgmSync();
    return BGMX.mode;
  },
  _bgmStartHtml(key) {
    if (!BGM.tracks[key]) key = 'day';
    try {
      for (const k of Object.keys(BGMX.html)) { if (k !== key) BGMX.html[k].target = 0; }
      let h = BGMX.html[key];
      if (!h) {
        const el = new Audio(BGM_URL(key)); el.loop = true; el.preload = 'auto'; el.volume = 0;
        h = BGMX.html[key] = { el, cur: 0, target: 1, url: el.src };
      }
      h.target = 1; h.el.loop = true;
      try { const p = h.el.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
      if (BGMX.htmlCur !== key) BGMX.switches++;
      BGMX.htmlCur = key; BGMX.current = key; BGMX.started = true;
      if (!BGMX.htmlTimer) BGMX.htmlTimer = setInterval(() => this._bgmHtmlTick(), 40);
      this._bgmHtmlTick();
      return true;
    } catch (e) { BGMX.errors++; return false; }
  },
  _bgmHtmlStopAll() {
    for (const k of Object.keys(BGMX.html)) { const h = BGMX.html[k]; h.target = 0; h.cur = 0; h.el.volume = 0; try { h.el.pause(); } catch (e) {} }
    if (BGMX.htmlTimer) { clearInterval(BGMX.htmlTimer); BGMX.htmlTimer = 0; }
    BGMX.htmlCur = null; if (BGMX.mode === 'htmlaudio') BGMX.current = null;
  },
  _bgmHtmlTick() {
    const X = BGM.crossfade, step = 0.04 / X;
    let anyTarget = false;
    for (const k of Object.keys(BGMX.html)) {
      const h = BGMX.html[k];
      const tgt = BGMX.musicOn ? h.target : 0;
      if (h.cur < tgt) h.cur = Math.min(tgt, h.cur + step); else if (h.cur > tgt) h.cur = Math.max(tgt, h.cur - step);
      const lvl = BGMX.musicOn ? BGMX.duckTarget : 0;
      try { h.el.volume = clamp(h.cur * lvl, 0, 1); } catch (e) {}
      if (h.cur <= 0.0001 && h.target <= 0 && !h.el.paused) { try { h.el.pause(); } catch (e) {} }
      if (h.target > 0) anyTarget = true;
      if (BGMX.htmlCur === k && h.cur <= 0.0001 && h.target <= 0) BGMX.htmlCur = null;
    }
    if (BGMX.htmlCur === null) { if (BGMX.mode === 'htmlaudio') BGMX.current = null; if (!anyTarget && BGMX.htmlTimer) { clearInterval(BGMX.htmlTimer); BGMX.htmlTimer = 0; } }
  },
  _bgmHtmlVol() {
    if (BGMX.mode === 'htmlaudio' && !BGMX.htmlTimer) BGMX.htmlTimer = setInterval(() => this._bgmHtmlTick(), 40);
  },

  bgmInfo() {
    const active = [];
    let playing = false, loop = null;
    try {
      for (const n of BGMX.nodes) {
        const gv = +(n.gain.gain.value).toFixed(4);
        active.push({ key: n.key, gain: gv, loop: !!n.loop, stopping: !!n.stopping, stopAt: n.stopAt || null, startedAt: n.startedAt });
        if (!n.stopping) { playing = true; loop = !!n.loop; }
      }
    } catch (e) {}
    const tracks = {};
    for (const k of BGM.keys) {
      tracks[k] = {
        state: BGMX.loadState[k] || 'idle', fetched: !!BGMX.raw[k], bytes: BGMX.rawBytes[k] || 0, decoded: !!BGMX.buffers[k],
        duration: BGMX.decoded[k] ? BGMX.decoded[k].duration : null, channels: BGMX.decoded[k] ? BGMX.decoded[k].channels : null,
        sampleRate: BGMX.decoded[k] ? BGMX.decoded[k].sampleRate : null, url: BGM_URL(k)
      };
    }
    let html = null;
    if (BGMX.mode === 'htmlaudio') {
      const k = BGMX.htmlCur || Object.keys(BGMX.html).slice(-1)[0];
      if (k && BGMX.html[k]) { const h = BGMX.html[k]; html = { key: k, src: h.url, loop: !!h.el.loop, paused: !!h.el.paused, volume: +h.el.volume.toFixed(4), cur: +h.cur.toFixed(3), target: h.target }; playing = !h.el.paused; loop = !!h.el.loop; }
    }
    let gainOut = 0;
    try { if (this.bgmOut) gainOut = +this.bgmOut.gain.value.toFixed(4); } catch (e) {}
    return {
      version: 'v4.5', mode: BGMX.mode, musicOn: BGMX.musicOn, scene: BGMX.scene,
      current: BGMX.mode === 'htmlaudio' ? BGMX.htmlCur : BGMX.current,
      playing, loop: playing ? loop : null, ctxState: this.ctx ? this.ctx.state : 'none',
      crossfade: BGM.crossfade,
      crossfading: active.some((x) => x.stopping) || active.filter((x) => !x.stopping && x.gain > 0.001).length > 1,
      active, switches: BGMX.switches, crossfades: BGMX.crossfades, errors: BGMX.errors, fallback: BGMX.fallback, lastSwitch: BGMX.lastSwitch,
      duck: { target: +BGMX.duckTarget.toFixed(3), mode: BGMX.duckMode, changes: BGMX.duckChanges, gain: gainOut, levels: BGM.levels, entryDuckSec: BGM.entryDuckSec, history: BGMX.duckHistory.slice(-8) },
      tracks, html, levels: BGM.levels,
      ls: (() => { try { return localStorage.getItem(BGM_STORE_KEY); } catch (e) { return null; } })()
    };
  },

  // ---- 검증/디버그용
  stats() { return { nodes: S.nodes, whooshes: S.whooshes, bubbles: S.bubbles, surfaces: S.surfaces, results: S.results, errors: S.errors, grains: this._grains, splashes: S.splashes.slice(), lastSplash: S.lastSplash, underOn: S.underOn, windOn: S.windOn, sonicBooms: S.sonicBooms, ringChimes: S.ringChimes, unlocks: S.unlocks, steams: S.steams, unlockTicks: S.unlockTicks, lastTick: S.lastTick, lastSonic: S.lastSonic, lastRing: S.lastRing, springJumps: S.springJumps, lastSpring: S.lastSpring, duckQuacks: S.duckQuacks, lastDuck: S.lastDuck }; },
  info() {
    let windGain = 0, windFreq = 0, masterGain = 0, muffleFreq = 0, ctxState = 'none';
    let wetGain = 0, dryGain = 0, revSend = 0, irLen = 0, hasConv = false, convolverBuf = false;
    let layers = null;
    try {
      if (this.ctx && this.wind) {
        windGain = +this.wind.low.g.gain.value.toFixed(4); windFreq = +this.wind.low.f.frequency.value.toFixed(1);
        masterGain = +this.master.gain.value.toFixed(3); muffleFreq = +this.muffle.frequency.value.toFixed(1);
        ctxState = this.ctx.state;
        wetGain = +this.wetGain.gain.value.toFixed(3); dryGain = +this.dryGain.gain.value.toFixed(3);
        revSend = +this.revSend.gain.value.toFixed(3);
        hasConv = !!this.convolver; convolverBuf = !!(this.convolver && this.convolver.buffer);
        irLen = this.irBuf ? +this.irBuf.duration.toFixed(2) : 0;
        layers = {
          rumble: +this.wind.rum.g.gain.value.toFixed(4), low: +this.wind.low.g.gain.value.toFixed(4),
          mid: +this.wind.mid.g.gain.value.toFixed(4), hi: +this.wind.hi.g.gain.value.toFixed(4), res: +this.wind.res.g.gain.value.toFixed(4),
          lowF: +this.wind.low.f.frequency.value.toFixed(1), resF: +this.wind.res.f.frequency.value.toFixed(1),
          panLow: +this.wind.low.p.pan.value.toFixed(3), panMid: +this.wind.mid.p.pan.value.toFixed(3), panHi: +this.wind.hi.p.pan.value.toFixed(3)
        };
      }
    } catch (e) {}
    let space = null;
    try {
      if (this.ctx && this.spaceDrone) {
        space = {
          droneGain: +this.spaceDrone.bus.gain.value.toFixed(4), heartGain: +this.heart.bus.gain.value.toFixed(4),
          plasmaGain: +this.plasma.bus.gain.value.toFixed(4), crackleGain: +this.crackle.bus.gain.value.toFixed(4),
          built: !!(this.spaceDrone && this.heart && this.plasma && this.crackle),
          wanted: !!S.spaceWanted, mixLast: { s: this._spaceMixLast.s, p: this._spaceMixLast.p }
        };
      }
    } catch (e) {}
    return { ready: this.ready, ctxState, muted: this.muted, unlocked: this.unlocked, windGain, windFreq, masterGain, muffleFreq,
      reverb: { hasConv, convolverBuf, irLen, wetGain, dryGain, revSend }, slowK: this._slowK, layers, space, stats: this.stats(), bgm: this.bgmInfo() };
  }
};
