/* =========================================================
 * geo.js — GPS와 좌표 변환
 *  - GPS: watchPosition(고정밀)으로 계속 위치를 받아 최신값을 보관한다.
 *  - 좌표 변환: proj4로 WGS84 경위도를 평면직각좌표(X=동향, Y=북향)로 바꾼다.
 * ========================================================= */
const Geo = (() => {
  // 출력 좌표계 정의 (국토지리정보원 공식 파라미터)
  const CRS = {
    'EPSG:5187': { label: 'EPSG:5187 GRS80 동부원점 (경북·경남 동부)',
      def: '+proj=tmerc +lat_0=38 +lon_0=129 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs' },
    'EPSG:5186': { label: 'EPSG:5186 GRS80 중부원점',
      def: '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs' },
    'EPSG:5185': { label: 'EPSG:5185 GRS80 서부원점',
      def: '+proj=tmerc +lat_0=38 +lon_0=125 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs' },
    'EPSG:5174': { label: 'EPSG:5174 Bessel 중부원점 (구 수치지도)',
      def: '+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel +units=m +no_defs +towgs84=-115.80,474.99,674.11,1.16,-2.31,-1.63,6.43' },
  };
  for (const k in CRS) proj4.defs(k, CRS[k].def);

  const state = {
    fix: null,        // 최신 위치 {lat, lng, acc, time}
    error: null,      // 마지막 오류 메시지
    watchId: null,
    listeners: new Set(),
  };

  function emit() { state.listeners.forEach(fn => { try { fn(state.fix, state.error); } catch (e) { console.error(e); } }); }

  return {
    CRS,
    get fix() { return state.fix; },
    get error() { return state.error; },
    // 위치 추적 시작 (여러 번 불러도 한 번만 시작)
    start() {
      if (state.watchId != null || !navigator.geolocation) {
        if (!navigator.geolocation) { state.error = '이 기기는 GPS를 지원하지 않습니다'; emit(); }
        return;
      }
      state.watchId = navigator.geolocation.watchPosition(
        p => {
          state.fix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, time: p.timestamp };
          state.error = null; emit();
        },
        e => {
          state.error = e.code === 1 ? '위치 권한이 거부되었습니다' : (e.code === 3 ? 'GPS 응답 대기 중' : 'GPS 신호를 받지 못했습니다');
          emit();
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 }
      );
    },
    onChange(fn) { state.listeners.add(fn); return () => state.listeners.delete(fn); },
    // 위치가 몇 초 전 값인지
    ageSec() { return state.fix ? (Date.now() - state.fix.time) / 1000 : Infinity; },
    // 경위도 → 평면좌표 {x, y}
    toXY(lat, lng, epsg) {
      const [x, y] = proj4('EPSG:4326', epsg, [lng, lat]);
      return { x, y };
    },
  };
})();
