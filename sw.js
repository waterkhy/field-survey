/* =========================================================
 * sw.js — 서비스워커 (오프라인 동작)
 *  - 앱 파일과 라이브러리를 미리 캐시해 두고, 캐시 먼저 응답한다.
 *  - 배경지도 타일(다른 도메인)은 캐시하지 않고 네트워크로만 받는다.
 *  ★ 앱 파일을 고쳐서 배포할 때는 아래 CACHE 버전 숫자를 반드시 올린다.
 *    (그래야 휴대폰이 새 파일을 받는다)
 * ========================================================= */
const CACHE = 'field-survey-v7';
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/db.js', 'js/geo.js', 'js/compass.js', 'js/camera.js', 'js/model.js', 'js/cp949.js', 'js/boundary.js', 'js/export.js', 'js/import.js', 'js/interview.js', 'js/app.js',
  'config/facilities.json', 'config/qgis_template.qgs',
  'lib/leaflet/leaflet.js', 'lib/leaflet/leaflet.css',
  'lib/leaflet/images/layers.png', 'lib/leaflet/images/layers-2x.png',
  'lib/leaflet/images/marker-icon.png', 'lib/leaflet/images/marker-icon-2x.png', 'lib/leaflet/images/marker-shadow.png',
  'lib/proj4.js', 'lib/jszip.min.js', 'lib/xlsx.full.min.js',
  'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;           // 지도 타일 등은 그냥 네트워크
  // 화면 이동 요청은 항상 index.html로
  if (req.mode === 'navigate') {
    e.respondWith(caches.match('index.html').then(r => r || fetch(req)));
    return;
  }
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(r => r || fetch(req))
  );
});
