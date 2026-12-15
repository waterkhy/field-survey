/* =========================================================
 * compass.js — 나침반(촬영 방위각)
 *
 *  안드로이드 크롬의 'deviceorientationabsolute' 이벤트를 쓴다.
 *  alpha·beta·gamma 세 값으로 휴대폰의 3차원 자세를 구하고,
 *  "후면 카메라가 향하는 방향"(기기 -Z축)을 수평면에 투영해 방위각을 계산한다.
 *
 *  ▸ 왜 3차원 계산인가?
 *    기획서의 heading = (360 - alpha + screen.orientation.angle) % 360 은
 *    휴대폰을 '바닥에 눕혔을 때 화면 위쪽'이 가리키는 방향이다.
 *    사진을 찍을 때는 휴대폰을 세워 들고, 카메라는 화면 뒤쪽을 향하므로
 *    -Z축 방향을 써야 정확하다. 이 방식은 세로·가로(화면 회전)와 무관하게
 *    카메라 방향을 그대로 주므로 가로 촬영도 자동으로 반영된다.
 *    휴대폰을 거의 눕혀 땅을 찍을 때(카메라 방향의 수평 성분이 작을 때)는
 *    기획서 공식(화면 회전 반영)으로 대신 계산한다.
 *
 *  ▸ 자북 → 진북
 *    안드로이드 센서는 자북 기준이다. 과업 설정의 자편각(서편 = 음수,
 *    한국 약 -8°)을 더해 진북 기준으로 바꾼다. → Compass.trueHeading(decl)
 * ========================================================= */
const Compass = (() => {
  const D = Math.PI / 180;
  const state = {
    started: false,
    supported: null,   // null=확인 중, true/false
    mag: null,         // 자북 기준 방위각(평활화)
    mode: null,        // 'camera'(세워 듦) | 'flat'(눕힘)
    tilt: null,        // 카메라가 수평에서 위(+)/아래(-)로 기운 각도
    roll: null,        // 휴대폰을 옆으로 돌린 각도 (0 세로, ±90 가로)
    lastAt: 0,
    sx: 0, sy: 0,      // 평활화용 단위벡터 누적
    recent: [],        // 흔들림(보정 필요) 판정용 최근값
    listeners: new Set(),
  };

  // 화면 회전 각도 (0, 90, 180, 270)
  function screenAngle() {
    if (screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
    return window.orientation || 0;
  }

  // alpha, beta, gamma(도) → {heading(자북), mode, tilt}
  function compute(alpha, beta, gamma) {
    const cA = Math.cos(alpha * D), sA = Math.sin(alpha * D);
    const cB = Math.cos(beta * D),  sB = Math.sin(beta * D);
    const cG = Math.cos(gamma * D), sG = Math.sin(gamma * D);
    // 회전행렬 R = Rz(alpha)·Rx(beta)·Ry(gamma) 의 셋째 열에 -1을 곱한 것 = 후면카메라 방향
    const east  = -cA * sG - sA * sB * cG;
    const north =  cA * sB * cG - sA * sG;
    const up    = -cB * cG;
    const horiz = Math.hypot(east, north);
    const tilt = Math.atan2(up, horiz) / D;
    // 하늘(위쪽)이 기기 화면의 어느 쪽인가 → 실제로 휴대폰을 세로/가로 중 어떻게 들었는지
    //   기기좌표의 위쪽 벡터 = R의 셋째 행 = (-cosβ·sinγ, sinβ, cosβ·cosγ)
    //   roll 0 = 세로(위가 위), +90 = 반시계로 눕힌 가로(오른쪽 옆면이 위), -90 = 시계방향 가로, 180 = 거꾸로
    const ux = -cB * sG, uy = sB;
    const roll = Math.hypot(ux, uy) > 0.5 ? Math.atan2(ux, uy) / D : null;   // 거의 눕히면 판단 안 함
    if (horiz < 0.35) {
      // 휴대폰을 거의 눕혔음 → 기획서 공식: 화면 위쪽 방향 (화면 회전 반영)
      return { heading: (360 - alpha + screenAngle() + 360) % 360, mode: 'flat', tilt, roll };
    }
    return { heading: (Math.atan2(east, north) / D + 360) % 360, mode: 'camera', tilt, roll };
  }

  function update(heading, mode, tilt, roll) {
    // 0°/360° 경계에서 튀지 않도록 단위벡터로 평활화
    const k = 0.25;
    const x = Math.sin(heading * D), y = Math.cos(heading * D);
    if (state.mag == null) { state.sx = x; state.sy = y; }
    else { state.sx += (x - state.sx) * k; state.sy += (y - state.sy) * k; }
    state.mag = (Math.atan2(state.sx, state.sy) / D + 360) % 360;
    state.mode = mode; state.tilt = tilt; state.roll = roll;
    state.lastAt = Date.now();
    state.supported = true;
    state.recent.push(heading); if (state.recent.length > 30) state.recent.shift();
    state.listeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
  }

  function onAbsolute(e) {
    if (e.alpha == null) return;
    const r = compute(e.alpha, e.beta || 0, e.gamma || 0);
    update(r.heading, r.mode, r.tilt, r.roll);
  }
  // 아이폰(사파리) 대비용: webkitCompassHeading 이 있으면 사용
  function onRelative(e) {
    if (typeof e.webkitCompassHeading === 'number') {
      const r = compute(360 - e.webkitCompassHeading, e.beta || 0, e.gamma || 0);
      update(r.heading, r.mode, r.tilt, r.roll);
    }
  }

  return {
    // 나침반 시작 (여러 번 불러도 한 번만)
    async start() {
      if (state.started) return;
      state.started = true;
      // iOS 13+ 권한 요청 (안드로이드는 필요 없음)
      if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
        try { await DeviceOrientationEvent.requestPermission(); } catch (e) { /* 무시 */ }
      }
      if ('ondeviceorientationabsolute' in window) {
        window.addEventListener('deviceorientationabsolute', onAbsolute, true);
      } else {
        window.addEventListener('deviceorientation', onRelative, true);
      }
      // 3초 동안 값이 안 들어오면 미지원으로 판단
      setTimeout(() => { if (!state.lastAt) { state.supported = false; state.listeners.forEach(fn => fn()); } }, 3000);
    },
    onChange(fn) { state.listeners.add(fn); return () => state.listeners.delete(fn); },
    get supported() { return state.supported; },
    get mode() { return state.mode; },
    get tilt() { return state.tilt; },
    get roll() { return state.roll; },
    /* 사진을 몇 도(시계방향) 돌려야 하늘이 위로 오는가 (0/90/180/270, 모르면 0)
     * 화면 자동회전이 꺼져 있으면 가로로 들고 찍어도 사진이 세로로 저장되므로
     * 실제 휴대폰 자세(roll)와 화면 회전각의 차이만큼 돌려 준다. */
    photoRotation() {
      if (state.roll == null || !this.live) return 0;
      const q = (Math.round(state.roll / 90) * 90 + 360) % 360;     // 실제 자세(반시계 기준)
      const rel = (q - screenAngle() + 360) % 360;                   // 화면이 이미 반영한 만큼 빼기
      return (360 - rel) % 360;                                      // 반시계 rel° → 시계방향 각도로
    },
    // 최근 1.5초 안에 값이 있는가
    get live() { return Date.now() - state.lastAt < 1500; },
    // 진북 기준 방위각 (decl: 자편각, 서편이면 음수)
    trueHeading(decl = 0) {
      if (state.mag == null) return null;
      const v = ((state.mag + Number(decl || 0)) % 360 + 360) % 360;
      return (Math.round(v * 10) / 10) % 360;      // 359.96° → 0° (화면에 360°로 보이지 않게)
    },
    // 최근 값이 많이 흔들리면 true → "8자 보정" 안내
    get unstable() {
      const a = state.recent; if (a.length < 15) return false;
      let sx = 0, sy = 0;
      a.forEach(h => { sx += Math.sin(h * D); sy += Math.cos(h * D); });
      const R = Math.hypot(sx, sy) / a.length;      // 1에 가까울수록 안정
      return R < 0.93;                                // 대략 표준편차 20° 이상
    },
  };
})();

/* 방위각 → 8방위 한글/영문 */
function dirName(deg) {
  if (deg == null || isNaN(deg)) return '';
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return names[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}
function dirNameKr(deg) {
  if (deg == null || isNaN(deg)) return '';
  const names = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
  return names[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}
