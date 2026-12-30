/* ============================================================================
   스카이스크래퍼 다이빙 v3.0 — physics.js
   낙하·회전(꾹 누름/떼기/탭탭)·수중 감속·부상 상태 머신·점수·등급·입수 슬로우모션
   (v1 원본 물리 공식·점수 100% 보존)
   ============================================================================ */
import { clamp, lerp, damp, smoothstep, P, SOUND_STORE_KEY, POOL } from './constants.js';
import { W3D, UI, HOOKS, S } from './state.js';

// ------------------------------------------------------------------ Game State (원본 + 3D 보조 필드)
export let game = {
  state: 'ready', // ready, diving, finished
  timeScale: 1.0,
  slowMotion: false,
  cameraMode: 'auto',

  cam: { x: 0, y: 0, targetX: 0, targetY: 0 },

  diver: {
    x: 0, y: 0,
    vx: 0, vy: 0,
    angle: 0,
    angularMom: 0,
    angularVel: 0,
    poseFactor: 0,
    direction: 1,
    maxDepth: 0, // 최대 수심 기록용
    spinDir: 1, holdT: 0, wasTouch: false, tapPulse: 0, taps: 0,
    yaw: 0        // 수면 부상 후 카메라 정면 응시용
  },

  // 입수 결과·수면 부상 리액션 상태
  entry: null,        // { score, diffDeg, mood, bellyflop, isRipEntry }
  finishT: 0,         // 입수 후 실시간 경과
  surfacing: false,   // 부력 상승 연출 시작됨
  surfT0: 0,
  surfFromY: 0,
  surfFromAngle: 0,
  surfDur: 0.55,
  surfK: 0,           // 0=수중, 1=수면 포트레이트

  board: { x: 100, y: 150, width: 80 }, // 보드 위치 조정
  waterLevel: 0,
  totalHeightMeters: 0,

  trail: [],
  particles: [],
  delayedEffects: [],

  input: {
    isTouching: false,
    isDragging: false,
    lastX: 0, lastY: 0
  },

  diveClock: 0
};

export function updateLabels() {
  UI.lblHeight.innerText = UI.inpHeight.value + 'm';
  const jumpVal = UI.inpJump.value;
  UI.lblJump.innerText = jumpVal > 70 ? '강력함' : (jumpVal > 40 ? '보통' : '약함');
  UI.lblRun.innerText = UI.inpRun.value + '%';
  UI.lblRotSkill.innerText = UI.inpRotSkill.value + '%';
}

export function resetGame(fullReset = true) {
  if (fullReset) {
    game.state = 'ready';
    UI.sidebar.classList.remove('away');
    UI.sidebar.style.display = '';
    UI.scorePanel.classList.add('hidden');
    UI.hud.classList.remove('flex');
    UI.hud.classList.add('hidden');
    UI.hud.style.display = '';
    UI.actionArea.classList.remove('flex');
    UI.actionArea.classList.add('hidden');
    UI.actionArea.style.display = '';
    UI.btnRestartOverlay.classList.add('hidden');
    UI.depthContainer.classList.add('hidden');
    UI.btnJump.disabled = false;
    game.cam.x = 0;
  }

  const heightMeters = parseInt(UI.inpHeight.value, 10);
  game.totalHeightMeters = heightMeters;
  const dropPx = heightMeters * P.meterScale;

  game.waterLevel = game.board.y + dropPx;

  // 다이버 위치 초기화
  game.diver.direction = 1;
  game.diver.x = game.board.x + game.board.width - 15;
  game.diver.y = game.board.y - 50;
  game.diver.vx = 0; game.diver.vy = 0;
  game.diver.angle = 0;
  game.diver.angularVel = 0;
  game.diver.angularMom = 0;
  game.diver.poseFactor = 0;
  game.diver.maxDepth = 0;
  game.diver.spinDir = 1; game.diver.holdT = 0; game.diver.wasTouch = false; game.diver.tapPulse = 0; game.diver.taps = 0;
  game.diver.yaw = 0;
  game.diveClock = 0;
  // 표정·붉은 자국·고글 위치·부상 리액션 초기화
  game.entry = null; game.finishT = 0; game.surfacing = false; game.surfT0 = 0; game.surfK = 0; game.surfFromAngle = 0; game.surfFromY = 0;
  if (W3D.ok && HOOKS.setDiverMood) HOOKS.setDiverMood('focus', false);

  // 카메라: 시작 시 다이버와 아래가 조금 보이게
  game.cam.y = game.board.y - 150;
  game.cam.targetY = game.cam.y;

  game.trail = [];
  game.particles = [];
  game.delayedEffects = [];

  updateLabels();
  resetSplashSlow();
  if (HOOKS.onReset) HOOKS.onReset(fullReset);
  if (W3D.ok && HOOKS.onReset3D) HOOKS.onReset3D(heightMeters);
}

export function startDive() {
  if (game.state !== 'ready') return;
  game.state = 'diving';
  game.diveClock = 0;

  UI.sidebar.classList.add('away');
  setTimeout(() => { if (game.state !== 'ready') UI.sidebar.style.display = 'none'; }, 300);

  UI.hud.classList.remove('hidden');
  UI.hud.classList.add('flex');
  UI.actionArea.classList.remove('hidden');
  UI.actionArea.classList.add('flex');
  UI.btnRestartOverlay.classList.remove('hidden');

  const jumpPower = parseInt(UI.inpJump.value, 10) / 100;
  const runPower = parseInt(UI.inpRun.value, 10) / 100;
  const rotSkill = parseInt(UI.inpRotSkill.value, 10) / 100;

  // 점프: 높이 뛸수록 체공시간 증가
  game.diver.vy = -(3 + jumpPower * 5);
  game.diver.vx = (2 + runPower * 4) * game.diver.direction;

  let spinDir = 1;
  const checked = Array.from(UI.inpSpinDir).find(r => r.checked);
  if (checked) spinDir = parseInt(checked.value, 10);

  let initialSpinForce = rotSkill * 0.4;
  game.diver.angularMom = P.moiLayout * (initialSpinForce * spinDir);
  game.diver.angle = -Math.PI / 8 * game.diver.direction;
  game.diver.spinDir = spinDir; game.diver.holdT = 0; game.diver.wasTouch = false; game.diver.tapPulse = 0; game.diver.taps = 0;

  if (HOOKS.audioDiveStart) HOOKS.audioDiveStart();
  if (W3D.ok && HOOKS.onStartDive3D) HOOKS.onStartDive3D();
}

export function update(rawDt) {
  // 자동 입수 슬로우모션과 사용자 슬로우 모드가 겹쳐도 충돌 없이 Math.min
  const userScale = game.slowMotion ? 0.2 : 1.0;
  const splashScale = SPLASH.active ? SPLASH.rate : 1.0;
  const targetScale = Math.min(userScale, splashScale);
  game.timeScale = damp(game.timeScale, targetScale, 9, rawDt || 0.01667);
  const dt = game.timeScale;

  if (game.state === 'diving') {
    game.diveClock += dt;
    const dv = game.diver;
    const touching = game.input.isTouching;

    // ---- 회전 조작감: 꾹 누르면 TUCK 가속 / 떼면 관성 감속 / 짧은 탭은 미세 각도 펄스
    if (touching) {
      if (!dv.wasTouch) {
        dv.holdT = 0; dv.wasTouch = true;
        if (HOOKS.audioWhoosh) HOOKS.audioWhoosh(0.42, 'hold');
      }
      dv.holdT += dt;
    } else {
      if (dv.wasTouch) {
        if (dv.holdT <= P.tapWindow) {   // 짧은 탭(≈200ms 이내): 작은 회전 킥 + 부드러운 감속
          const moiR = P.moiLayout - dv.poseFactor * (P.moiLayout - P.moiTuck);
          dv.angularMom += moiR * P.tapKick * (dv.spinDir || 1);
          dv.tapPulse = P.tapDampFrames;
          dv.taps = (dv.taps || 0) + 1;
          if (HOOKS.audioWhoosh) HOOKS.audioWhoosh(0.72, 'tap');
        }
        dv.wasTouch = false;
      }
      dv.holdT = 0;
    }
    const targetPose = touching ? 1.0 : 0.0;
    const tuckRate = touching ? (dv.holdT > P.tapWindow ? P.tuckInFast : P.tuckIn) : P.tuckOut;
    dv.poseFactor += (targetPose - dv.poseFactor) * Math.min(1, tuckRate * dt);

    const currentMOI = P.moiLayout - (dv.poseFactor * (P.moiLayout - P.moiTuck));
    if (touching) {
      // 웅크리며 MOI 감소 + 미세 토크 보정으로 회전 가속을 유지
      const want = P.moiTuck * P.tuckSpinMax * (dv.spinDir || 1);
      dv.angularMom += (want - dv.angularMom) * P.holdTorque * dv.poseFactor * dt;
    } else {
      let d = P.releaseDamp;
      if (dv.tapPulse > 0) { d = P.tapDamp; dv.tapPulse = Math.max(0, dv.tapPulse - dt); }
      dv.angularMom *= Math.pow(d, dt);
    }
    dv.angularVel = dv.angularMom / currentMOI;

    game.diver.vy += P.gravity * dt;

    // 공기 저항 (속도가 빠를수록 저항 커짐) - 종단 속도 구현
    game.diver.vx *= P.airFrictionH;
    game.diver.vy *= P.airFrictionV;

    game.diver.x += game.diver.vx * dt;
    game.diver.y += game.diver.vy * dt;
    game.diver.angle += game.diver.angularVel * dt;

    if (game.trail.length === 0 || Math.hypot(game.diver.x - game.trail[game.trail.length - 1].x, game.diver.y - game.trail[game.trail.length - 1].y) > 30) {
      game.trail.push({ x: game.diver.x, y: game.diver.y });
    }

    // 수면 위 3.5~5m(속도 연동) 감지 → 자동 입수 슬로우모션 스플래시
    if (SPLASH.armed) {
      const altM = (game.waterLevel - game.diver.y) / P.meterScale;
      const spdK2 = clamp((Math.abs(game.diver.vy) - 8) / 100, 0, 1);
      const trigM = 3.5 + spdK2 * 1.5;
      if (game.diver.vy > 0 && altM <= trigM) {
        SPLASH.armed = false; SPLASH.active = true; SPLASH.entered = false; SPLASH.t = 0; SPLASH.trigAlt = altM;
        SPLASH.slowest = 1; SPLASH.triggerCount++;
      }
    }
    if (game.diver.y > game.waterLevel) {
      handleEntry();
    }

    UI.hudRot.innerText = game.diver.poseFactor > 0.8 ? "TUCK" : (game.diver.poseFactor < 0.2 ? "LAYOUT" : "PIKE");

  } else if (game.state === 'finished') {
    // --- 리얼한 수중 물리 ---
    game.finishT += (rawDt || 0.01667);
    if (!game.surfacing) {
      game.diver.vx *= 0.9;
      let drag = (game.diver.vy > 0) ? P.waterEntryDrag : P.waterDragBase;
      game.diver.vy *= drag;
      game.diver.vy -= P.buoyancy * dt; // 부력은 항상 위로 작용
      game.diver.x += game.diver.vx * dt;
      game.diver.y += game.diver.vy * dt;
      game.diver.angularVel *= 0.8;
      game.diver.angle += game.diver.angularVel * dt;
      // 최대 수심 체크 + v3.0 수영장 바닥 충돌 (수영장 깊이 13m)
      let currentDepth = (game.diver.y - game.waterLevel) / P.meterScale;
      if (currentDepth > POOL.maxDepthM) {
        game.diver.y = game.waterLevel + POOL.maxDepthM * P.meterScale;
        if (game.diver.vy > 0) game.diver.vy = 0;
        currentDepth = POOL.maxDepthM;
      }
      if (currentDepth > game.diver.maxDepth) game.diver.maxDepth = currentDepth;
      // 수면 위로 올라오면 둥둥 뜨게
      if (game.diver.y < game.waterLevel + 10 && game.diver.vy < 0) {
        game.diver.y = game.waterLevel + 10;
        game.diver.vy = 0;
      }
      // 수심 게이지 업데이트
      if (game.diver.maxDepth > 0) {
        let p = Math.min(100, (currentDepth / game.diver.maxDepth) * 100);
        UI.depthGauge.style.width = `${p}%`;
      }
      // 하강이 거의 끝나면 부력 상승(수면 리액션)으로 전환
      if (game.finishT > 0.9 && (game.diver.vy <= 1.6 || game.finishT > 2.4)) startSurfacing();
    }
    if (game.surfacing) {
      // 부력으로 수면 위까지 떠올라 상반신을 내밀고 직립·둥둥 (살아 있는 마무리)
      const tt = game.finishT - game.surfT0;
      const e = 1 - Math.pow(1 - clamp(tt / game.surfDur, 0, 1), 3);
      game.surfK = e;
      const surfPx = game.waterLevel + 6;         // 루트가 수면 아래 0.30m → 가슴 위가 물 밖으로
      const bt = tt - game.surfDur;
      const bob = bt > 0 ? Math.sin(bt * 2.25) * 2.6 * Math.min(1, bt * 2.5) : 0;
      game.diver.y = lerp(game.surfFromY, surfPx, e) + bob;
      game.diver.angle = game.surfFromAngle * (1 - e);   // 몸을 세워 직립
      game.diver.vx = 0; game.diver.vy = 0; game.diver.angularVel = 0;
      UI.depthGauge.style.width = '0%';
    }
  }

  updateParticles(dt);
  updateHUDText();
}

// 입수 스플래시 등급 (v3.0 사운드 4단계와 동일 기준)
export function splashTier(rawScore, deg) {
  if (rawScore >= 9.0) return 'rip';
  if (rawScore >= 7.0) return 'clean';
  if (rawScore >= 5.0) return 'normal';
  return 'belly';
}

export function handleEntry() {
  game.state = 'finished';
  game.finishT = 0; game.surfacing = false; game.surfK = 0;
  UI.actionArea.classList.add('hidden');
  UI.depthContainer.classList.remove('hidden'); // 수심 게이지 표시

  game.diver.y = game.waterLevel + 10;

  let normAngle = Math.abs(game.diver.angle % Math.PI);
  let diff = Math.abs(normAngle - (Math.PI / 2));
  let rawScore = Math.max(0, 10 - (diff * 10));
  let score = rawScore;
  let deg = Math.round(diff * 180 / Math.PI);

  let isRipEntry = score > 8.5;
  let comment = "";
  let splashSize = 0;

  if (isRipEntry) {
    comment = "Perfect Entry! 🏆";
    splashSize = 20;
    createWorthingtonJet(game.diver.x, game.waterLevel);
  } else if (score > 5) {
    comment = "Nice Dive!";
    splashSize = 60;
  } else {
    comment = "HUGE SPLASH! 🌊";
    splashSize = 150;
    score = Math.max(score, 1.0);
  }

  // 입수 결과 → 3단계 표정 + 배치기 리액션
  const mood = rawScore >= 8.0 ? 'happy' : (rawScore >= 5.0 ? 'ok' : 'hurt');
  const bellyflop = mood === 'hurt' && deg >= 40;      // 수평에 가깝게 떨어져 배/등으로 찍음
  let reaction, badge;
  if (mood === 'happy') { reaction = isRipEntry ? '완벽한 입수! 🏆' : '깔끔한 입수! 😄'; badge = '😄'; }
  else if (mood === 'ok') { reaction = '그럭저럭 무사 입수 😅'; badge = '😅'; }
  else if (bellyflop) { reaction = '배치기!! 😫 철푸덕~'; badge = '😫'; }
  else { reaction = '아야야… 물이 아파 😖'; badge = '😖'; }
  game.entry = { score: rawScore, scoreShown: score, diffDeg: deg, isRipEntry, mood, bellyflop, reaction, badge };
  const entryRef = game.entry;
  if (W3D.ok && HOOKS.setDiverMood) HOOKS.setDiverMood(mood, bellyflop);

  createSplash(game.diver.x, game.waterLevel, splashSize, isRipEntry);
  createBubbles(game.diver.x, game.waterLevel, 50); // 거품 많이

  if (W3D.ok && HOOKS.onEntry3D) HOOKS.onEntry3D(splashSize, isRipEntry);

  // v3.0 사운드: 입수 스플래시 4단계 (점수·오차·속도·높이 연동)
  const speedK = clamp((Math.abs(game.diver.vy) - 8) / 100, 0, 1);
  const heightK = clamp(game.totalHeightMeters / 850, 0, 1);
  if (HOOKS.audioSplash) HOOKS.audioSplash({ tier: splashTier(rawScore, deg), speedK, heightK, bellyflop, diffDeg: deg, score: rawScore, splashSize });
  // 잠시 후 수중 전환 + 기포
  setTimeout(() => {
    if (game.state !== 'finished' || game.entry !== entryRef) return;
    if (HOOKS.audioUnderwater) HOOKS.audioUnderwater(true);
    if (HOOKS.audioBubbles) HOOKS.audioBubbles(1.6);
  }, 140);

  // 결과창은 다이버가 수면 위로 떠올라 표정을 보여줄 때 띄운다
  setTimeout(() => {
    if (game.state !== 'finished' || game.entry !== entryRef) return;
    UI.scoreText.innerText = score.toFixed(1);
    UI.scoreComment.innerText = comment;
    UI.scoreComment.className = isRipEntry ? "rip" : "";
    UI.scoreComment.classList.toggle('rip', isRipEntry);
    if (UI.scoreReact) { UI.scoreReact.innerText = reaction; UI.scoreReact.className = 'res-react ' + mood; }
    if (UI.resBadge) UI.resBadge.innerText = badge;

    UI.resAngle.innerText = `${deg}°`;

    // 수심 업데이트 루프에서 최종 수심 갱신하도록 함
    const checkDepthInterval = setInterval(() => {
      UI.resDepth.innerText = `${game.diver.maxDepth.toFixed(1)}m`;
      // 속도가 0에 가까워지거나 다시 올라오면 인터벌 종료
      if (game.diver.vy <= 0) clearInterval(checkDepthInterval);
    }, 100);

    UI.scorePanel.classList.remove('hidden');
    UI.btnRestartOverlay.classList.add('hidden');
    if (HOOKS.audioResult) HOOKS.audioResult(mood, isRipEntry, bellyflop);
  }, 2500); // 깊게 들어가므로 딜레이를 줌
}

export function createWorthingtonJet(x, y) {
  game.delayedEffects.push({
    timer: 10,
    action: () => {
      for (let i = 0; i < 40; i++) {
        game.particles.push({
          x: x + (Math.random() - 0.5) * 15, y: y,
          vx: (Math.random() - 0.5) * 3,
          vy: -(Math.random() * 20 + 15), // 더 높게 솟구침
          life: 1.0, type: 'water', size: Math.random() * 6 + 3,
          color: 'rgba(200, 240, 255, 0.9)',
          z: (Math.random() - 0.5) * 1.2, vz: (Math.random() - 0.5) * 6
        });
      }
    }
  });
}

export function createSplash(x, y, count, isClean) {
  for (let i = 0; i < count; i++) {
    let speed = isClean ? 10 : 30; // 물 튀김 속도 증가
    game.particles.push({
      x: x, y: y,
      vx: (Math.random() - 0.5) * speed,
      vy: -(Math.random() * speed / 2 + 5),
      life: 1.2, type: 'water', size: Math.random() * 5 + 2,
      color: `rgba(180, 230, 255, ${Math.random()})`,
      z: (Math.random() - 0.5) * 2.2, vz: (Math.random() - 0.5) * 18
    });
  }
}

export function createBubbles(x, y, count) {
  for (let i = 0; i < count; i++) {
    game.particles.push({
      x: x + (Math.random() - 0.5) * 30,
      y: y + Math.random() * 80, // 깊게 생성
      vx: (Math.random() - 0.5) * 2,
      vy: -(Math.random() * 3 + 1),
      life: 2.5, type: 'bubble', size: Math.random() * 4 + 1, // 수명 길게
      color: 'rgba(255, 255, 255, 0.5)',
      z: (Math.random() - 0.5) * 2.4, vz: (Math.random() - 0.5) * 4
    });
  }
}

export function updateParticles(dt) {
  for (let i = game.delayedEffects.length - 1; i >= 0; i--) {
    game.delayedEffects[i].timer -= dt;
    if (game.delayedEffects[i].timer <= 0) {
      game.delayedEffects[i].action();
      game.delayedEffects.splice(i, 1);
    }
  }

  for (let i = game.particles.length - 1; i >= 0; i--) {
    let p = game.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= 0.01 * dt;

    if (p.type === 'water') p.vy += P.gravity * dt;
    if (p.vz) { p.z = (p.z || 0) + p.vz * dt; p.vz *= 0.985; }

    if (p.life <= 0) game.particles.splice(i, 1);
  }
}

export function updateHUDText() {
  // 높이
  let alt = Math.max(0, (game.waterLevel - game.diver.y) / P.meterScale);
  UI.hudAlt.innerText = `${alt.toFixed(1)}m`;

  // 속도 (대략적인 km/h 환산)
  let speedKmh = Math.abs(game.diver.vy) * 60 / P.meterScale * 3.6;
  UI.hudSpd.innerText = `${speedKmh.toFixed(1)} km/h`;
}

// ------------------------------------------------------------------ 입수 자동 슬로우모션 · 스플래쉬 상태
export const SPLASH = {
  armed: true, active: false, entered: false, t: 0, dur: 1.55, rate: 0.28,
  camK: 0, x: 0, z: 0, power: 0, trigAlt: 0, splashSize: 0, slowest: 1, triggerCount: 0
};
export function resetSplashSlow() {
  SPLASH.armed = true; SPLASH.active = false; SPLASH.entered = false; SPLASH.t = 0; SPLASH.camK = 0;
  SPLASH.power = 0; SPLASH.slowest = 1;
  game.splashSlow = false; game.splashSlowActive = false;
  if (UI.slowBadge) UI.slowBadge.classList.remove('show');
  if (S.diver && S.diver.parts) S.diver.parts.cur = {};
  if (HOOKS.clearSplash3) HOOKS.clearSplash3();
}
export function updateSlowSplash(rawDt) {
  const sp = SPLASH;
  if (sp.active) {
    sp.t += rawDt;
    sp.slowest = Math.min(sp.slowest, game.timeScale);
    if (sp.t >= sp.dur) sp.active = false;
  }
  if (UI.slowBadge) {
    if (sp.active) UI.slowBadge.classList.add('show');
    else UI.slowBadge.classList.remove('show');
  }
  const camTarget = (sp.active && !game.surfacing) ? 1 : 0;
  sp.camK = damp(sp.camK, camTarget, sp.active ? 3.4 : 2.2, rawDt);
  if (sp.camK < 0.001) sp.camK = 0;
  game.splashSlow = sp.active;
  game.splashSlowActive = sp.active;
}

// ------------------------------------------------------------------ 좌표 변환: 물리(px) ↔ 3D(m)
export function pxToWX(px) { return (px - game.board.x) / P.meterScale; }
export function pxToWY(py) { return (game.waterLevel - py) / P.meterScale; }
export function diverVisY() {
  if (game.state === 'ready') return game.totalHeightMeters + 0.99;
  let y = pxToWY(game.diver.y);
  if (game.state === 'diving') y += lerp(-1.51, 0, smoothstep(0, 12, game.diveClock));
  return y;
}

// 부력 상승(수면 리액션) 전환
export function startSurfacing() {
  game.surfacing = true;
  game.surfT0 = game.finishT;
  game.surfFromY = game.diver.y;
  game.surfFromAngle = game.diver.angle;
  game.surfDur = 0.55;
  game.surfK = 0;
  game.diver.vx = 0; game.diver.vy = 0; game.diver.angularVel = 0;
  SPLASH.active = false; SPLASH.camK = 0;
  if (UI.slowBadge) UI.slowBadge.classList.remove('show');
  if (HOOKS.onSurface) HOOKS.onSurface();
  if (HOOKS.audioUnderwater) HOOKS.audioUnderwater(false);
  if (HOOKS.audioSurface) HOOKS.audioSurface();
}
