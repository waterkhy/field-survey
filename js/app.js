/* =========================================================
 * app.js — 화면 흐름과 사용자 조작
 *
 *  주소(#) 별 화면
 *    #/                과업 목록
 *    #/new             새 과업
 *    #/p/{과업}         과업 메인(지도)
 *    #/p/{과업}/list    지점 목록
 *    #/p/{과업}/set     과업 설정
 *    #/p/{과업}/export  내보내기
 *    #/pt/{지점}        지점 상세 (탭: 현장사진 / 방재시설)
 *    #/ph/{사진}        사진 상세 (방위각 수정, ★, 회전, 삭제)
 *    #/fac/{시설}       방재시설 입력
 *    #/p/{과업}/iv      탐문 목록  (interview.js)
 *    #/iv/{탐문}        탐문 입력  (interview.js)
 *  카메라는 화면 위에 덮이는 별도 덮개(#camera)로 띄운다.
 * ========================================================= */

const $ = s => document.querySelector(s);
const view = $('#view');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 화면이 바뀔 때 정리할 일(지도 해제, 이벤트 해제 등)
let cleanups = [];
function onLeave(fn) { cleanups.push(fn); }

// 사진 미리보기용 URL (화면이 바뀌면 해제해서 메모리 아낌)
let objectUrls = [];
function urlOf(blob) { if (!blob) return ''; const u = URL.createObjectURL(blob); objectUrls.push(u); return u; }

/* ---------- 설정(기기 단위, localStorage) ---------- */
const Settings = {
  get(k, d) { try { const v = localStorage.getItem('fs.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { localStorage.setItem('fs.' + k, JSON.stringify(v)); },
};

/* ---------- 토스트·대화상자 ---------- */
let toastTimer;
function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}
function modal(html) {
  $('#modalBox').innerHTML = html; $('#modal').classList.remove('hidden');
  return $('#modalBox');
}
function closeModal() { $('#modal').classList.add('hidden'); $('#modalBox').innerHTML = ''; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

/* 입력 즉시 저장: 입력이 멈추고 0.4초 뒤 저장 */
function debounce(fn, ms = 400) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

function fmtTime(t) {
  if (!t) return '';
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function today() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function accClass(acc) { return acc == null ? 'bad' : acc <= 10 ? 'good' : acc <= 20 ? 'mid' : 'bad'; }

// 방위각 화살표 SVG (작은 표시용)
function arrowSvg(deg, color = '#d00000', size = 22) {
  return `<svg class="azi-arrow" width="${size}" height="${size}" viewBox="-12 -12 24 24"><g transform="rotate(${deg || 0})">
    <line x1="0" y1="9" x2="0" y2="-7" stroke="${color}" stroke-width="3"/><path d="M0,-11 L-6,-3 L6,-3 Z" fill="${color}"/></g></svg>`;
}

/* =========================================================
 * 라우터
 * ========================================================= */
async function route() {
  cleanups.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
  cleanups = [];
  objectUrls.forEach(u => URL.revokeObjectURL(u)); objectUrls = [];
  closeModal();
  const parts = (location.hash.replace(/^#\/?/, '') || '').split('/');
  try {
    if (!parts[0]) return await renderProjects();
    if (parts[0] === 'new') return await renderNewProject();
    if (parts[0] === 'p' && !parts[2]) return await renderMap(parts[1]);
    if (parts[0] === 'p' && parts[2] === 'list') return await renderList(parts[1]);
    if (parts[0] === 'p' && parts[2] === 'set') return await renderSettings(parts[1]);
    if (parts[0] === 'p' && parts[2] === 'export') return await renderExport(parts[1]);
    if (parts[0] === 'p' && parts[2] === 'iv') return await renderInterviews(parts[1]);
    if (parts[0] === 'iv') return await renderInterview(parts[1]);
    if (parts[0] === 'pt') return await renderPoint(parts[1], parts[2] || 'photo');
    if (parts[0] === 'ph') return await renderPhoto(parts[1]);
    if (parts[0] === 'fac') return await renderFacility(parts[1]);
    location.hash = '#/';
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="pad"><h2>오류</h2><p>${esc(e.message || e)}</p><a class="btn" href="#/">처음으로</a></div>`;
  }
}
window.addEventListener('hashchange', () => { if (!Cam.isOpen) route(); });

/* =========================================================
 * 1. 과업 목록
 * ========================================================= */
async function renderProjects() {
  const projects = (await DB.all('projects')).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const points = await DB.all('points');
  view.innerHTML = `
    <header class="topbar"><h1>재해영향평가 현장조사</h1></header>
    <div class="pad stack">
      <a class="btn primary block" href="#/new">＋ 새 과업</a>
      ${projects.length ? '' : '<p class="muted">아직 과업이 없습니다. "새 과업"을 눌러 시작하세요.</p>'}
      ${projects.map(p => `
        <a class="card link" href="#/p/${p.id}">
          <h3>${esc(p.name)}</h3>
          <div class="muted">${esc(p.date || '')} · ${esc(p.surveyor || '')} · 지점 ${points.filter(x => x.projectId === p.id).length}개</div>
        </a>`).join('')}
      <div class="card">
        <div><b>저장공간</b> <span id="storage" class="muted">확인 중…</span></div>
        <div class="muted" id="persist"></div>
      </div>
      <button class="btn block" id="bImport">📂 백업 불러오기 (ZIP / JSON)</button>
      <p class="muted">다른 휴대폰에서 내보낸 ZIP을 불러와 이어서 작업할 수 있습니다. 앱 버전 ${APP_VERSION}</p>
    </div>
    <input type="file" id="importFile" accept=".zip,.json,application/zip,application/json" hidden>`;
  showStorage();
  $('#bImport').onclick = () => {
    const inp = $('#importFile'); inp.value = '';
    inp.onchange = async () => {
      const file = inp.files && inp.files[0]; if (!file) return;
      const box = modal('<h2>불러오는 중…</h2><p class="muted" id="impMsg"></p>');
      try {
        const r = await Importer.importFile(file, msg => { const el = box.querySelector('#impMsg'); if (el) el.textContent = msg; });
        closeModal();
        alert(`불러오기 완료: ${r.name}\n지점 ${r.points}개, 사진 ${r.photos}장, 시설 ${r.facs}개, 탐문 ${r.interviews}건` +
          (r.missing ? `\n\nZIP에 없는 사진 ${r.missing}장은 빠졌습니다 (내보낼 때 "전체 사진 포함"을 켜야 모두 들어갑니다).` : ''));
        location.hash = '#/p/' + r.id;
      } catch (e) {
        console.error(e); closeModal(); alert('불러오기 실패: ' + (e.message || e));
      }
    };
    inp.click();
  };
}

async function showStorage() {
  if (!navigator.storage || !navigator.storage.estimate) { $('#storage').textContent = '이 브라우저는 확인 불가'; return; }
  const e = await navigator.storage.estimate();
  const mb = v => (v / 1024 / 1024).toFixed(1) + 'MB';
  const gb = v => (v / 1024 / 1024 / 1024).toFixed(1) + 'GB';
  const el = $('#storage'); if (el) el.textContent = `${mb(e.usage || 0)} 사용 / 최대 ${gb(e.quota || 0)}`;
  const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
  const pe = $('#persist');
  if (pe) pe.textContent = persisted ? '영구 저장 허용됨 (브라우저가 임의로 지우지 않음)' : '영구 저장 미허용: 홈 화면에 설치하면 허용될 가능성이 높습니다';
}

/* =========================================================
 * 2. 새 과업
 * ========================================================= */
async function renderNewProject() {
  const lastEpsg = Settings.get('lastEpsg', 'EPSG:5187');
  view.innerHTML = `
    <header class="topbar"><button onclick="location.hash='#/'">←</button><h1>새 과업</h1></header>
    <form class="pad" id="f">
      <label class="f">과업명</label><input type="text" name="name" required placeholder="예: ○○지구 도시개발사업">
      <label class="f">조사일</label><input type="date" name="date" value="${today()}">
      <label class="f">조사자</label><input type="text" name="surveyor" value="${esc(Settings.get('lastSurveyor', ''))}">
      <label class="f">출력 좌표계</label>
      <select name="epsg">${Object.entries(Geo.CRS).map(([k, v]) => `<option value="${k}" ${k === lastEpsg ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
      <label class="f">자편각(°) <small>서편은 음수. 한국 약 -8°, 진북 보정용</small></label>
      <input type="number" name="decl" step="0.1" value="${Settings.get('lastDecl', -8)}">
      <div style="height:16px"></div>
      <button class="btn primary block" type="submit">만들기</button>
    </form>`;
  $('#f').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const p = {
      id: DB.newId(), name: fd.get('name').trim(), date: fd.get('date'), surveyor: fd.get('surveyor').trim(),
      epsg: fd.get('epsg'), declination: Number(fd.get('decl') || 0), facNumbering: 'point', createdAt: Date.now(),
    };
    Settings.set('lastEpsg', p.epsg); Settings.set('lastSurveyor', p.surveyor); Settings.set('lastDecl', p.declination);
    await DB.put('projects', p);
    location.hash = '#/p/' + p.id;
  });
}

/* =========================================================
 * 3. 과업 메인(지도)
 * ========================================================= */
async function renderMap(pid) {
  const bundle = await loadBundle(pid);
  const { project, points, interviews } = bundle;
  if (!project) { location.hash = '#/'; return; }
  Geo.start(); Compass.start();

  view.innerHTML = `
    <header class="topbar">
      <button onclick="location.hash='#/'">←</button>
      <h1>${esc(project.name)}</h1>
      <span class="chip" id="gpsChip">GPS…</span>
      <button onclick="location.hash='#/p/${pid}/set'">⚙</button>
    </header>
    <div class="mapwrap">
      <div id="map"></div>
      <button class="mapfab" id="btnMe" style="bottom:100px" title="내 위치">◎</button>
      <button class="mapfab" id="btnEdit" style="bottom:168px" title="지점 위치 고치기">✥</button>
      <div class="mapbanner hidden" id="editBanner">지점·탐문 표시를 손가락으로 끌어 옮기세요<br><small>다 고쳤으면 ✥를 다시 누르세요</small></div>
      <nav class="bottombar">
        <button class="btn add" id="btnAdd">＋지점</button>
        <a class="btn" href="#/p/${pid}/iv">탐문</a>
        <a class="btn" href="#/p/${pid}/list">목록</a>
        <a class="btn" href="#/p/${pid}/export">내보내기</a>
      </nav>
    </div>`;

  // ---- 지도 만들기 ----
  const map = L.map('map', { zoomControl: true, attributionControl: true });
  onLeave(() => map.remove());
  addBaseLayers(map);

  // 지점 번호 원 + 촬영방향 화살표
  // 사업지구 경계 (빨간 점선)
  const bnd = Boundary.draw(map, project.boundary);

  const group = L.featureGroup().addTo(map);
  const movable = [];   // 위치 고치기 모드에서 끌 수 있는 표시들
  let editing = false;
  for (const p of points) {
    if (p.lat == null) continue;
    const repId = (p.rep || p.photos[0] || {}).id;
    let arrows = null;
    if (p.photos.length) {
      arrows = L.marker([p.lat, p.lng], { icon: arrowsIcon(p.photos.map(ph => ({ azi: ph.azi, rep: ph.id === repId }))), interactive: false }).addTo(group);
    }
    const m = L.marker([p.lat, p.lng], {
      icon: L.divIcon({ className: '', html: `<div class="pt-marker${p.adjusted ? ' adj' : ''}">${p.no}</div>`, iconSize: [34, 34], iconAnchor: [17, 17] }),
    }).on('click', () => { if (!editing) location.hash = '#/pt/' + p.id; }).addTo(group);
    movable.push({ m, arrows, store: 'points', rec: p, label: `지점 ${p.no}` });
  }

  // 탐문 위치 (파란 네모 '탐1')
  for (const iv of interviews) {
    if (iv.lat == null) continue;
    const m = L.marker([iv.lat, iv.lng], {
      icon: L.divIcon({ className: '', html: `<div class="iv-marker">탐${iv.no}</div>`, iconSize: [44, 28], iconAnchor: [22, 14] }),
    }).on('click', () => { if (!editing) location.hash = '#/iv/' + iv.id; }).addTo(group);
    movable.push({ m, arrows: null, store: 'interviews', rec: iv, label: `탐문 ${iv.no}` });
  }

  /* 위치 고치기 모드 (기획서 4.1: 지도에서 끌어서 보정, 보정 표시를 남김)
   *  - ✥를 누르면 지점·탐문 표시를 끌 수 있다. 놓으면 몇 m 옮기는지 묻고 저장한다.
   *  - 처음 GPS 위치는 latOrig/lngOrig에 남겨 두어 지점 화면에서 되돌릴 수 있다. */
  for (const it of movable) {
    it.m.on('drag', e => { if (it.arrows) it.arrows.setLatLng(e.target.getLatLng()); });
    it.m.on('dragend', async e => {
      const to = e.target.getLatLng(), from = L.latLng(it.rec.lat, it.rec.lng);
      const d = map.distance(from, to);
      if (d < 0.5 || !confirm(`${it.label} 위치를 ${d < 10 ? d.toFixed(1) : Math.round(d)}m 옮길까요?`)) {
        e.target.setLatLng(from); if (it.arrows) it.arrows.setLatLng(from); return;
      }
      await DB.update(it.store, it.rec.id, cur => {
        if (cur.latOrig == null) { cur.latOrig = cur.lat; cur.lngOrig = cur.lng; }
        cur.lat = to.lat; cur.lng = to.lng; cur.adjusted = true;
      });
      it.rec.lat = to.lat; it.rec.lng = to.lng;
      const el = e.target.getElement() && e.target.getElement().querySelector('.pt-marker');
      if (el) el.classList.add('adj');
      await touchProject(pid);
      toast(`${it.label} 위치 보정됨`);
    });
  }
  $('#btnEdit').onclick = () => {
    editing = !editing;
    movable.forEach(it => editing ? it.m.dragging.enable() : it.m.dragging.disable());
    $('#btnEdit').classList.toggle('on', editing);
    $('#editBanner').classList.toggle('hidden', !editing);
    if (editing && !movable.length) toast('옮길 지점이 없습니다');
  };

  // 내 위치와 바라보는 방향
  const me = L.marker([0, 0], { icon: meIcon(null), interactive: false, zIndexOffset: 1000 });
  const meCircle = L.circle([0, 0], { radius: 1, color: '#1565c0', weight: 1, fillOpacity: .1, interactive: false });
  let centered = false;
  const view0 = Settings.get('mapView', null);
  if (group.getLayers().length) map.fitBounds(group.getBounds().pad(0.3), { maxZoom: 18 });
  else if (bnd) map.fitBounds(bnd.getBounds().pad(0.1), { maxZoom: 18 });
  else if (view0) map.setView(view0.c, view0.z);
  else map.setView([36.0, 128.6], 9);   // 경북 일대
  if (group.getLayers().length || bnd || view0) centered = true;

  function updateGps() {
    const f = Geo.fix, chip = $('#gpsChip');
    if (!chip) return;
    if (!f) { chip.textContent = Geo.error ? 'GPS 없음' : 'GPS…'; chip.title = Geo.error || ''; chip.className = 'chip bad'; return; }
    chip.textContent = `±${Math.round(f.acc)}m`; chip.className = 'chip ' + accClass(f.acc);
    me.setLatLng([f.lat, f.lng]); meCircle.setLatLng([f.lat, f.lng]).setRadius(f.acc);
    if (!map.hasLayer(me)) { me.addTo(map); meCircle.addTo(map); }
    if (!centered) { map.setView([f.lat, f.lng], 17); centered = true; }
  }
  onLeave(Geo.onChange(updateGps)); updateGps();

  let lastDraw = 0;
  onLeave(Compass.onChange(() => {
    if (Date.now() - lastDraw < 200) return; lastDraw = Date.now();
    me.setIcon(meIcon(Compass.trueHeading(project.declination)));
  }));

  map.on('moveend', () => Settings.set('mapView', { c: map.getCenter(), z: map.getZoom() }));
  $('#btnMe').onclick = () => { if (Geo.fix) map.setView([Geo.fix.lat, Geo.fix.lng], Math.max(map.getZoom(), 17)); else toast('GPS 위치가 아직 없습니다'); };
  $('#btnAdd').onclick = () => addPointFlow(project, map);
}

// 배경지도: OSM 기본, VWorld 키가 있으면 VWorld 일반·영상 추가
function addBaseLayers(map) {
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '© OpenStreetMap',
  });
  const key = Settings.get('vworldKey', '');
  if (key) {
    const base = L.tileLayer(`https://api.vworld.kr/req/wmts/1.0.0/${key}/Base/{z}/{y}/{x}.png`, { maxZoom: 19, attribution: '© VWorld' });
    const sat = L.tileLayer(`https://api.vworld.kr/req/wmts/1.0.0/${key}/Satellite/{z}/{y}/{x}.jpeg`, { maxZoom: 19, attribution: '© VWorld' });
    const name = Settings.get('baseLayer', 'VWorld 일반');
    const layers = { 'VWorld 일반': base, 'VWorld 영상': sat, 'OSM': osm };
    (layers[name] || base).addTo(map);
    L.control.layers(layers, null, { position: 'topright' }).addTo(map);
    map.on('baselayerchange', e => Settings.set('baseLayer', e.name));
  } else {
    osm.addTo(map);
  }
}

// 한 지점의 촬영방향 화살표들 (원 바깥에서 시작)
function arrowsIcon(list) {
  const S = 110, R0 = 19, R1 = 50;
  const arrows = list.filter(a => a.azi != null).map(a => {
    const c = a.rep ? '#d00000' : '#1565c0', w = a.rep ? 4 : 3;
    return `<g transform="rotate(${a.azi})"><line x1="0" y1="${-R0}" x2="0" y2="${-R1 + 9}" stroke="#fff" stroke-width="${w + 3}"/>
      <line x1="0" y1="${-R0}" x2="0" y2="${-R1 + 9}" stroke="${c}" stroke-width="${w}"/>
      <path d="M0,${-R1} L-7,${-R1 + 12} L7,${-R1 + 12} Z" fill="${c}" stroke="#fff" stroke-width="1.5"/></g>`;
  }).join('');
  return L.divIcon({ className: '', iconSize: [S, S], iconAnchor: [S / 2, S / 2],
    html: `<svg width="${S}" height="${S}" viewBox="${-S / 2} ${-S / 2} ${S} ${S}">${arrows}</svg>` });
}
function meIcon(heading) {
  const cone = heading == null ? '' :
    `<path d="M0,0 L-14,-40 A42,42 0 0,1 14,-40 Z" fill="rgba(21,101,192,.35)" transform="rotate(${heading})"/>`;
  return L.divIcon({ className: 'me-marker', iconSize: [90, 90], iconAnchor: [45, 45],
    html: `<svg width="90" height="90" viewBox="-45 -45 90 90">${cone}<circle r="9" fill="#1565c0" stroke="#fff" stroke-width="3"/></svg>` });
}

/* ---------- 지점 추가 (GPS 정확도 확인) ---------- */
const ACC_LIMIT = 20;   // m, 이보다 나쁘면 경고

async function addPointFlow(project, map) {
  Geo.start();
  const f = Geo.fix;
  if (f && f.acc <= ACC_LIMIT && Geo.ageSec() < 30) return createPoint(project, f);

  // 정확도가 나쁘거나 위치가 없음 → 대화상자
  let auto = false;
  const box = modal(`
    <h2>GPS 정확도 확인</h2>
    <div class="bigacc" id="accNow">-</div>
    <p class="muted" id="accMsg"></p>
    <div class="stack">
      <button class="btn primary block" id="mWait">잠시 기다리기 (±${ACC_LIMIT}m 이내면 자동 기록)</button>
      <button class="btn block" id="mNow">지금 위치로 기록</button>
      <button class="btn block" id="mCenter">지도 가운데로 기록</button>
      <button class="btn block danger" id="mCancel">취소</button>
    </div>`);
  const upd = () => {
    const g = Geo.fix;
    const el = box.querySelector('#accNow'); if (!el) return;
    el.textContent = g ? `±${Math.round(g.acc)}m` : '위치 없음';
    el.style.color = g ? (g.acc <= ACC_LIMIT ? '#0a7a2f' : '#d00000') : '#d00000';
    box.querySelector('#accMsg').textContent = g
      ? (g.acc <= ACC_LIMIT ? '정확도가 좋습니다.' : `정확도가 ${ACC_LIMIT}m보다 나쁩니다. 하늘이 트인 곳에서 잠시 기다려 보세요.`)
      : (Geo.error || 'GPS 신호를 찾는 중입니다.');
    box.querySelector('#mNow').disabled = !g;
    if (auto && g && g.acc <= ACC_LIMIT) { stop(); createPoint(project, g); }
  };
  const off = Geo.onChange(upd);
  const stop = () => { off(); closeModal(); };
  upd();
  box.querySelector('#mWait').onclick = e => { auto = true; e.target.textContent = '기다리는 중… (자동 기록)'; e.target.disabled = true; };
  box.querySelector('#mNow').onclick = () => { const g = Geo.fix; stop(); if (g) createPoint(project, g); };
  box.querySelector('#mCenter').onclick = () => {
    const c = map.getCenter(); stop();
    createPoint(project, { lat: c.lat, lng: c.lng, acc: null, time: Date.now() }, true);
  };
  box.querySelector('#mCancel').onclick = stop;
}

async function createPoint(project, fix, fromMap = false) {
  const pts = await DB.by('points', 'projectId', project.id);
  const order = pts.reduce((m, p) => Math.max(m, p.order), 0) + 1;
  const p = {
    id: DB.newId(), projectId: project.id, order,
    lat: fix.lat, lng: fix.lng, acc: fix.acc, time: Date.now(), gpsTime: fix.time,
    memo: '', adjusted: fromMap,
  };
  await DB.put('points', p);
  await touchProject(project.id);
  toast(`지점 ${pts.length + 1} 기록` + (fix.acc != null ? ` (±${Math.round(fix.acc)}m)` : ' (지도 위치)'));
  location.hash = '#/pt/' + p.id;
}
// 과업의 '마지막 수정 시각'만 갱신 (과업 목록 정렬용)
function touchProject(pid) { return DB.update('projects', pid, () => {}); }

/* =========================================================
 * 4. 지점 목록
 * ========================================================= */
async function renderList(pid, reorder = false) {
  const { points } = await loadBundle(pid);
  view.innerHTML = `
    <header class="topbar"><button id="bBack">←</button><h1>${reorder ? '순서 바꾸기' : '지점 목록'} (${points.length})</h1>
      ${points.length > 1 ? `<button id="bMode">${reorder ? '완료' : '순서'}</button>` : ''}</header>
    ${reorder ? '<div class="pad warnbox" style="margin:10px">☰ 를 누른 채 위아래로 끌거나 ▲▼를 누르세요. "완료"를 누르면 번호를 1부터 다시 매깁니다. (시설 번호도 함께 바뀝니다)</div>' : ''}
    <div id="plist">
      ${points.length ? '' : '<p class="pad muted">지점이 없습니다. 지도 화면에서 "＋지점"을 누르세요.</p>'}
      ${points.map(p => {
        const rep = p.rep || p.photos[0];
        const inner = `
          ${rep ? `<img src="${urlOf(rep.thumb)}" alt="">` : '<div class="noimg"></div>'}
          <span class="num">${p.no}</span>
          <div style="flex:1">
            <div><b>사진 ${p.photos.length}</b> · 시설 ${p.facs.length} ${p.rep ? '' : (p.photos.length ? '<small>(★ 미지정)</small>' : '')}
</div>
            <div class="muted">${fmtTime(p.time)} · ${p.acc != null ? '±' + Math.round(p.acc) + 'm' : '지도 위치'} ${esc(p.memo || '')}</div>
          </div>`;
        // 순서 바꾸기 화면은 폭이 좁으므로 작은 사진과 짧은 글만
        return reorder
          ? `<div class="list-item" data-id="${p.id}">
               ${rep ? `<img src="${urlOf(rep.thumb)}" alt="" style="width:48px;height:48px">` : '<div class="noimg" style="width:48px;height:48px"></div>'}
               <span class="num">${p.no}</span>
               <div style="flex:1;min-width:0"><b>사진 ${p.photos.length}·시설 ${p.facs.length}</b>
                 <div class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><span class="was">원래 ${p.no}</span> ${esc(p.memo || '')}</div></div>
               <div class="mvs"><button class="mv" data-d="-1">▲</button><button class="mv" data-d="1">▼</button></div>
               <span class="handle">☰</span></div>`
          : `<a class="list-item" href="#/pt/${p.id}">${inner}</a>`;
      }).join('')}
    </div>`;
  $('#bBack').onclick = () => { location.hash = '#/p/' + pid; };
  if (!reorder) {
    if ($('#bMode')) $('#bMode').onclick = () => renderList(pid, true);
    return;
  }

  const list = $('#plist');
  // 화면의 번호 원을 현재 순서대로 다시 표시
  const relabel = () => [...list.children].forEach((it, i) => { it.querySelector('.num').textContent = i + 1; });
  list.querySelectorAll('.mv').forEach(b => b.onclick = () => {
    const it = b.closest('.list-item');
    if (b.dataset.d === '-1' && it.previousElementSibling) list.insertBefore(it, it.previousElementSibling);
    if (b.dataset.d === '1' && it.nextElementSibling) list.insertBefore(it.nextElementSibling, it);
    relabel();
  });
  // ☰ 끌어서 옮기기 (손가락·마우스 공통 pointer 이벤트)
  list.querySelectorAll('.handle').forEach(h => {
    let dragging = null;
    h.addEventListener('pointerdown', e => {
      e.preventDefault(); dragging = h.closest('.list-item');
      dragging.classList.add('dragging'); h.setPointerCapture(e.pointerId);
    });
    h.addEventListener('pointermove', e => {
      if (!dragging) return;
      const y = e.clientY;
      if (y < 90) window.scrollBy(0, -12);                       // 화면 끝에서 자동 스크롤
      if (y > window.innerHeight - 60) window.scrollBy(0, 12);
      let before = null;
      for (const it of list.children) {
        if (it === dragging) continue;
        const r = it.getBoundingClientRect();
        if (y < r.top + r.height / 2) { before = it; break; }
      }
      if (before !== dragging.nextElementSibling) { list.insertBefore(dragging, before); relabel(); }
    });
    const end = () => { if (dragging) { dragging.classList.remove('dragging'); dragging = null; } };
    h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
  });
  // 완료: 화면 순서대로 order 1, 2, 3 … 저장 → 번호 다시 매기기
  $('#bMode').onclick = async () => {
    const ids = [...list.children].map(it => it.dataset.id);
    const changed = ids.some((id, i) => points[i].id !== id);
    for (let i = 0; i < ids.length; i++) {
      await DB.update('points', ids[i], cur => { cur.order = i + 1; });
    }
    if (changed) { await touchProject(pid); toast('번호를 다시 매겼습니다'); }
    renderList(pid, false);
  };
  $('#bBack').onclick = () => {
    if (confirm('순서 바꾸기를 저장하지 않고 나갈까요?')) renderList(pid, false);
  };
}

/* =========================================================
 * 5. 지점 상세 (현장사진 / 방재시설 탭)
 * ========================================================= */
async function renderPoint(ptId, tab) {
  const point = await DB.get('points', ptId);
  if (!point) { history.back(); return; }
  const bundle = await loadBundle(point.projectId);
  const p = bundle.points.find(x => x.id === ptId);
  const project = bundle.project;
  const back = `#/p/${project.id}`;

  view.innerHTML = `
    <header class="topbar"><button onclick="location.hash='${back}'">←</button>
      <span class="num">${p.no}</span><h1>지점 ${p.no}</h1>
      <span class="chip ${accClass(p.acc)}">${p.acc != null ? '±' + Math.round(p.acc) + 'm' : '지도'}</span></header>
    <nav class="tabs">
      <button data-t="photo" class="${tab === 'photo' ? 'on' : ''}">현장사진 (${p.photos.length})</button>
      <button data-t="fac" class="${tab === 'fac' ? 'on' : ''}">방재시설 (${p.facs.length})</button>
    </nav>
    <div class="pad stack" id="tabBody"></div>`;
  view.querySelectorAll('.tabs button').forEach(b => b.onclick = () => location.replace(`#/pt/${ptId}/${b.dataset.t}`));
  const body = $('#tabBody');

  if (tab === 'photo') {
    body.innerHTML = `
      <button class="btn orange block" id="bCam" style="min-height:72px;font-size:22px">📷 촬영 (방향 자동 기록)</button>
      <div class="row">
        <button class="btn" id="bRecord">기본 카메라앱</button>
        <button class="btn" id="bGallery">갤러리에서</button>
      </div>
      ${p.photos.length && !p.rep ? '<div class="warnbox">★를 눌러 사진대지에 넣을 대표사진을 고르세요.</div>' : ''}
      <div class="photos">
        ${p.photos.map(ph => `
          <div class="ph ${ph.rep ? 'rep' : ''}">
            <a href="#/ph/${ph.id}"><img src="${urlOf(ph.thumb)}" alt="${ph.label}"></a>
            <button class="star" data-id="${ph.id}" aria-label="대표사진">${ph.rep ? '★' : '☆'}</button>
            <div class="cap"><span>${p.no}-${ph.sub}</span>
              <span>${ph.azi != null ? arrowSvg(ph.azi) + Math.round(ph.azi) + '° ' + dirName(ph.azi) : '<small>방향 없음</small>'}</span></div>
          </div>`).join('')}
      </div>
      <label class="f">지점 메모</label>
      <textarea id="memo" placeholder="예: 도로 횡단 배수관 유입부">${esc(p.memo || '')}</textarea>
      <div class="muted">위치: ${p.lat != null ? p.lat.toFixed(6) + ', ' + p.lng.toFixed(6) : '-'} · ${fmtTime(p.time)} ${p.adjusted ? '· <b>위치 보정됨</b>' : ''}
        ${p.latOrig != null ? ` <button class="linkbtn" id="bRestore">GPS 원래 위치로 되돌리기 (${Math.round(L.latLng(p.lat, p.lng).distanceTo([p.latOrig, p.lngOrig]))}m)</button>` : ''}</div>
      <button class="btn danger block" id="bDel">지점 삭제</button>
      <div class="footer-space"></div>`;

    $('#bCam').onclick = () => Cam.open({ project, point: p, mode: 'point' });
    $('#bRecord').onclick = () => recordThenNativeCamera(project, p);
    $('#bGallery').onclick = () => pickFile('#fileGallery', async file => {
      await addPhoto(p, file, null, 'none'); route();
    });
    body.querySelectorAll('.star').forEach(b => b.onclick = async () => { await setRep(p, b.dataset.id); route(); });
    $('#memo').addEventListener('input', debounce(async e => {
      await DB.update('points', ptId, cur => { cur.memo = e.target.value; });
    }));
    if ($('#bRestore')) $('#bRestore').onclick = async () => {
      if (!confirm('지도에서 옮기기 전의 GPS 위치로 되돌릴까요?')) return;
      await DB.update('points', ptId, cur => {
        cur.lat = cur.latOrig; cur.lng = cur.lngOrig; cur.adjusted = false; delete cur.latOrig; delete cur.lngOrig;
      });
      toast('원래 위치로 되돌렸습니다'); route();
    };
    $('#bDel').onclick = async () => {
      if (!confirm(`지점 ${p.no}과 사진 ${p.photos.length}장, 시설 ${p.facs.length}개를 삭제할까요?\n뒤 번호는 하나씩 당겨집니다.`)) return;
      await DB.deletePoint(ptId); await touchProject(project.id);
      toast('지점 삭제됨'); location.hash = back;
    };
  } else {
    body.innerHTML = `
      <button class="btn orange block" id="bAddFac" style="min-height:72px;font-size:22px">＋ 시설 추가</button>
      ${p.facs.map(f => `
        <a class="list-item" href="#/fac/${f.id}">
          ${f.thumb ? `<img src="${urlOf(f.thumb)}" alt="">` : '<div class="noimg"></div>'}
          <span class="num">${f.noPoint}</span>
          <div style="flex:1"><b>${esc(facName(f))}</b>
            <div class="muted">${esc(facSpec(f))} ${f.cond ? '· ' + f.cond : '· <b style="color:#d00000">관리상태 미입력</b>'}</div></div>
        </a>`).join('')}
      ${p.facs.length ? '' : '<p class="muted">이 지점에 방재시설이 없으면 비워 두세요.</p>'}`;
    $('#bAddFac').onclick = () => chooseFacType(async code => {
      const f = await createFacility(p, code);
      location.hash = '#/fac/' + f.id;
    });
  }
}

// 대표사진(★) 지정: 지점당 1장. 이미 대표면 해제.
async function setRep(p, photoId) {
  for (const ph of p.photos) {
    const cur = await DB.get('photos', ph.id);
    const want = ph.id === photoId ? !cur.rep : false;
    if (cur.rep !== want) { cur.rep = want; await DB.put('photos', cur); }
  }
}

// 사진 저장 (원본 Blob + 썸네일 + 방위각)
async function addPhoto(point, blob, azi, src, extra = {}) {
  if (src !== 'auto') blob = await normalizePhoto(blob);   // 기본 카메라앱·갤러리 사진: EXIF 회전을 픽셀에 반영
  const { thumb, w, h } = await makeThumb(blob);
  const existing = await DB.by('photos', 'pointId', point.id);
  const order = existing.reduce((m, x) => Math.max(m, x.order), 0) + 1;
  const ph = {
    id: DB.newId(), projectId: point.projectId, pointId: point.id, order,
    blob, thumb, w, h,
    azi: azi == null ? null : Math.round(azi * 10) / 10,
    aziSrc: src,                      // auto | record | manual | none
    rep: existing.length === 0,       // 첫 사진은 자동으로 대표(★), 바꿀 수 있음
    desc: '', takenAt: Date.now(), ...extra,
  };
  await DB.put('photos', ph);
  await touchProject(point.projectId);
  return { ph, index: existing.length };
}

// 파일 선택창 열기
function pickFile(sel, cb) {
  const inp = $(sel);
  inp.value = '';
  inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) cb(f); };
  inp.click();
}

/* 보조 방법: "방향 기록" 후 기본 카메라앱으로 촬영 */
function recordThenNativeCamera(project, point) {
  Compass.start();
  const box = modal(`
    <h2>방향 기록 후 기본 카메라</h2>
    <p class="muted">찍을 방향으로 휴대폰 뒷면을 향하게 들고 "방향 기록"을 누르면, 기록한 방위각이 다음에 찍는 사진에 붙습니다.</p>
    <div class="bigacc" id="hdNow">---</div>
    <div class="stack">
      <button class="btn primary block" id="mRec">방향 기록하고 카메라 열기</button>
      <button class="btn block" id="mNoDir">방향 없이 카메라 열기</button>
      <button class="btn block danger" id="mX">취소</button>
    </div>`);
  const upd = () => {
    const h = Compass.trueHeading(project.declination);
    const el = box.querySelector('#hdNow');
    if (el) el.textContent = h == null ? (Compass.supported === false ? '나침반 없음' : '---') : `${Math.round(h)}° ${dirName(h)}`;
  };
  const off = Compass.onChange(upd); upd();
  const go = azi => {
    off(); closeModal();
    pickFile('#fileCapture', async file => {
      const { index } = await addPhoto(point, file, azi, azi == null ? 'none' : 'record');
      toast(`${point.no}-${subLetter(index)} 저장` + (azi != null ? ` ${Math.round(azi)}°` : ''));
      route();
    });
  };
  box.querySelector('#mRec').onclick = () => go(Compass.trueHeading(project.declination));
  box.querySelector('#mNoDir').onclick = () => go(null);
  box.querySelector('#mX').onclick = () => { off(); closeModal(); };
}

/* =========================================================
 * 6. 사진 상세 (방위각 수동 보정, 대표, 회전, 삭제)
 * ========================================================= */
/* 사진 방위각을 지도에서 고치기 (기획서 4.2: 작은 지도에서 화살표를 돌려 수동 보정)
 *  지점을 가운데 두고, 화살표 끝의 빨간 동그라미를 끌면 그 방향이 방위각이 된다.
 *  웹지도(메르카토르)는 위쪽이 진북이고 각도가 보존되므로 화면 각도 = 진북 기준 방위각. */
function makeAziMap(project, p, onDrag, onDone) {
  const map = L.map('aziMap', { zoomControl: true, attributionControl: false, maxZoom: 19 });
  onLeave(() => map.remove());
  addBaseLayers(map);
  Boundary.draw(map, project.boundary);
  const c = L.latLng(p.lat, p.lng);
  map.setView(c, 18);
  L.marker(c, { interactive: false, icon: L.divIcon({ className: '', html: `<div class="pt-marker">${p.no}</div>`, iconSize: [34, 34], iconAnchor: [17, 17] }) }).addTo(map);
  const line = L.polyline([c, c], { color: '#d00000', weight: 5, interactive: false }).addTo(map);
  const handle = L.marker(c, { draggable: true, zIndexOffset: 1000,
    icon: L.divIcon({ className: '', html: '<div class="azi-handle"></div>', iconSize: [40, 40], iconAnchor: [20, 20] }) }).addTo(map);
  const R = 95;   // 지점에서 동그라미까지 화면 거리(px)
  let cur = null;
  function tip(azi) {
    const o = map.latLngToContainerPoint(c), r = (azi || 0) * Math.PI / 180;
    return map.containerPointToLatLng(L.point(o.x + R * Math.sin(r), o.y - R * Math.cos(r)));
  }
  function place(azi) {
    cur = azi;
    const t = tip(azi);
    handle.setLatLng(t);
    line.setLatLngs(azi == null ? [c, c] : [c, t]);
  }
  handle.on('drag', () => {
    const o = map.latLngToContainerPoint(c), h = map.latLngToContainerPoint(handle.getLatLng());
    const azi = Math.round((Math.atan2(h.x - o.x, o.y - h.y) * 180 / Math.PI + 360) % 360) % 360;
    line.setLatLngs([c, handle.getLatLng()]);
    cur = azi; onDrag(azi);
  });
  handle.on('dragend', () => { place(cur); onDone(); });
  map.on('zoomend moveend', () => place(cur));
  return { place };
}

async function renderPhoto(phId) {
  const ph = await DB.get('photos', phId);
  if (!ph) { history.back(); return; }
  const bundle = await loadBundle(ph.projectId);
  const p = bundle.points.find(x => x.id === ph.pointId);
  const me = p.photos.find(x => x.id === phId);
  const back = `#/pt/${p.id}/photo`;

  view.innerHTML = `
    <header class="topbar"><button onclick="location.hash='${back}'">←</button><h1>사진 ${p.no}-${me.sub}</h1>
      <button id="bStar">${ph.rep ? '★ 대표' : '☆ 대표'}</button></header>
    <img class="bigphoto" id="big" src="${urlOf(ph.blob)}" alt="">
    <div class="pad stack">
      <label class="f">촬영 방위각 (진북 기준 시계방향) <small id="src">${{ auto: '앱 카메라 자동', record: '방향기록', manual: '수동 수정', none: '없음' }[ph.aziSrc] || ''}</small></label>
      <div class="azi-edit">
        <button class="btn" data-d="-10">-10</button><button class="btn" data-d="-1">-1</button>
        <input type="number" id="azi" min="0" max="359" step="1" value="${ph.azi != null ? Math.round(ph.azi) : ''}" placeholder="---">
        <button class="btn" data-d="1">+1</button><button class="btn" data-d="10">+10</button>
      </div>
      <div style="text-align:center" id="aziView"></div>
      ${p.lat != null ? `<div id="aziMap" class="azimap"></div>
      <p class="muted">철구조물·차량 근처에서는 나침반이 틀어질 수 있습니다. 지도에서 <b>빨간 동그라미를 끌어</b> 찍은 방향으로 돌리거나 숫자를 고치세요.${Settings.get('vworldKey', '') ? '' : ' 설정에 VWorld 인증키를 넣으면 항공사진으로 볼 수 있습니다.'}</p>`
      : '<p class="muted">철구조물·차량 근처에서는 나침반이 틀어질 수 있습니다. 지도·지형을 보고 숫자를 고치세요.</p>'}
      <label class="f">설명(선택)</label>
      <input type="text" id="desc" value="${esc(ph.desc || '')}" placeholder="예: 상류 방향 전경">
      <div class="row">
        <button class="btn" id="bRot">↻ 90° 회전</button>
        <button class="btn danger" id="bDel">사진 삭제</button>
      </div>
      <div class="muted">${ph.w}×${ph.h} · ${(ph.blob.size / 1024 / 1024).toFixed(1)}MB · ${fmtTime(ph.takenAt)} ${ph.method ? '· ' + ph.method : ''}</div>
    </div>`;

  const aziEl = $('#azi');
  let aziMap = null;   // 작은 지도 (아래에서 만듦)
  const showAzi = fromMap => {
    const v = aziEl.value === '' ? null : Number(aziEl.value);
    $('#aziView').innerHTML = v == null ? '' : arrowSvg(v, '#d00000', 80) + `<div style="font-size:24px;font-weight:900">${Math.round(v)}° ${dirNameKr(v)}</div>`;
    if (aziMap && fromMap !== true) aziMap.place(v);   // 지도에서 끄는 중이면 동그라미를 건드리지 않음
  };
  const save = debounce(async () => {
    const v = aziEl.value === '' ? null : ((Number(aziEl.value) % 360) + 360) % 360;
    const desc = $('#desc').value;
    await DB.update('photos', phId, cur => {
      if (cur.azi !== v) {
        if (cur.aziOrig === undefined) cur.aziOrig = cur.azi;   // 처음 자동값은 따로 보관
        cur.azi = v; cur.aziSrc = 'manual';
        const el = $('#src'); if (el) el.textContent = '수동 수정';
      }
      cur.desc = desc;
    });
  });
  if (p.lat != null) aziMap = makeAziMap(bundle.project, p, v => { aziEl.value = v; showAzi(true); }, () => save());
  showAzi();
  aziEl.addEventListener('input', () => { showAzi(); save(); });
  $('#desc').addEventListener('input', save);
  view.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
    const v = aziEl.value === '' ? 0 : Number(aziEl.value);
    aziEl.value = ((Math.round(v + Number(b.dataset.d)) % 360) + 360) % 360;
    showAzi(); save();
  });
  $('#bStar').onclick = async () => { await setRep(p, phId); route(); };
  $('#bRot').onclick = async () => {
    toast('회전 중…');
    const cur = await DB.get('photos', phId);
    cur.blob = await rotateBlob(cur.blob, 90);
    const t = await makeThumb(cur.blob); cur.thumb = t.thumb; cur.w = t.w; cur.h = t.h;
    await DB.put('photos', cur); route();
  };
  $('#bDel').onclick = async () => {
    if (!confirm('이 사진을 삭제할까요?')) return;
    await DB.del('photos', phId);
    // 대표사진을 지웠으면 남은 첫 사진을 대표로
    if (ph.rep) {
      const rest = (await DB.by('photos', 'pointId', p.id)).sort((a, b) => a.order - b.order);
      if (rest[0]) { rest[0].rep = true; await DB.put('photos', rest[0]); }
    }
    location.hash = back;
  };
}

/* =========================================================
 * 7. 방재시설
 * ========================================================= */
function chooseFacType(cb) {
  const box = modal(`<h2>시설 종류</h2>
    <div class="grid2">${FAC_CONFIG.types.map(t => `<button class="typebtn" data-c="${t.code}">${esc(t.name)}</button>`).join('')}</div>
    <div style="height:10px"></div><button class="btn block" id="mX">취소</button>`);
  box.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { closeModal(); cb(b.dataset.c); });
  box.querySelector('#mX').onclick = closeModal;
}

// 직전에 입력한 규격(종류별)을 기본값으로
function lastSpecs(code) { return Settings.get('lastSpec.' + code, null); }

async function createFacility(point, code) {
  const t = facType(code);
  const last = lastSpecs(code);
  const existing = await DB.by('facilities', 'pointId', point.id);
  // 사업지구 경계를 불러왔으면 지점이 경계 안인지로 위치구분을 정한다. 없으면 직전 값
  const project = await DB.get('projects', point.projectId);
  const inside = Boundary.contains(project && project.boundary, point.lat, point.lng);
  const area = inside == null ? Settings.get('lastArea', FAC_CONFIG.areas[0]) : FAC_CONFIG.areas[inside ? 0 : 1];
  const f = {
    id: DB.newId(), projectId: point.projectId, pointId: point.id,
    order: existing.reduce((m, x) => Math.max(m, x.order), 0) + 1,
    type: code,
    specs: last ? { ...last.specs } : {},
    material: last ? (last.material || '') : '',
    cond: '', problems: [], area, areaAuto: inside != null,
    law: t.law, photo: null, thumb: null, note: '',
  };
  await DB.put('facilities', f);
  await touchProject(point.projectId);
  if (last) toast('직전 규격을 불러왔습니다');
  return f;
}

async function renderFacility(fid) {
  await loadFacConfig();
  const f = await DB.get('facilities', fid);
  if (!f) { history.back(); return; }
  const bundle = await loadBundle(f.projectId);
  const p = bundle.points.find(x => x.id === f.pointId);
  const bf = p.facs.find(x => x.id === fid);
  const t = facType(f.type);
  const C = FAC_CONFIG;
  const back = `#/pt/${p.id}/fac`;

  const fieldHtml = fl => {
    const v = (f.specs || {})[fl.key] ?? '';
    if (fl.type === 'select') {
      return `<label class="f">${esc(fl.label)}</label><div class="seg" data-spec="${fl.key}">
        ${fl.options.map(o => `<button type="button" data-v="${esc(o)}" class="${v === o ? 'on' : ''}">${esc(o)}</button>`).join('')}</div>`;
    }
    return `<label class="f">${esc(fl.label)}</label><input type="${fl.type === 'number' ? 'number' : 'text'}" ${fl.type === 'number' ? 'inputmode="decimal" step="any"' : ''}
      data-spec="${fl.key}" value="${esc(v)}">`;
  };

  view.innerHTML = `
    <header class="topbar"><button onclick="location.hash='${back}'">←</button>
      <span class="num">${bf.noPoint}</span><h1>${esc(facName(f))}</h1><button id="bType">종류</button></header>
    <div class="pad">
      <div class="row">
        <button class="btn orange" id="bCam">📷 촬영</button>
        <button class="btn" id="bNative">카메라앱</button>
        <button class="btn" id="bGal">갤러리</button>
      </div>
      ${f.photo ? `<img class="bigphoto" style="margin-top:10px;max-height:40vh" src="${urlOf(f.photo)}" alt="">` : '<p class="muted">시설 사진이 없습니다.</p>'}

      <label class="f">1. 상태 <small>(관리상태·노후화)</small></label>
      <div class="seg cond" id="cond">${C.conditions.map(c => `<button type="button" data-v="${c}" class="${f.cond === c ? 'on' : ''}">${c}</button>`).join('')}</div>
      <details ${f.condWork || f.condMgmt ? 'open' : ''} style="margin-top:8px"><summary class="muted" style="font-size:17px;padding:6px 0">2. 작동 · 3. 운영 및 관리 <small>(비우면 상태와 같게 내보냄)</small></summary>
        <label class="f">2. 작동</label>
        <div class="seg cond" id="condWork">${C.conditions.map(c => `<button type="button" data-v="${c}" class="${f.condWork === c ? 'on' : ''}">${c}</button>`).join('')}</div>
        <label class="f">3. 운영 및 관리</label>
        <div class="seg cond" id="condMgmt">${C.conditions.map(c => `<button type="button" data-v="${c}" class="${f.condMgmt === c ? 'on' : ''}">${c}</button>`).join('')}</div>
      </details>

      <label class="f">문제유형 <small>(여러 개 선택)</small></label>
      <div class="checks" id="probs">${C.problems.map(pr => `<label><input type="checkbox" value="${pr}" ${(f.problems || []).includes(pr) ? 'checked' : ''}>${pr}</label>`).join('')}</div>

      <h3 style="margin-top:18px">규격 <small id="specPreview">${esc(facSpec(f))}</small></h3>
      ${t.fields.map(fieldHtml).join('')}
      ${t.materials ? `<label class="f">재질</label><div class="seg" id="mat">${t.materials.map(m => `<button type="button" data-v="${m}" class="${f.material === m ? 'on' : ''}">${m}</button>`).join('')}</div>`
        : `<label class="f">재질 <small>(선택)</small></label><input type="text" id="matText" value="${esc(f.material || '')}">`}

      <label class="f">위치구분 ${f.areaAuto ? '<small>(사업지구 경계로 자동 선택)</small>' : ''}</label>
      <div class="seg" id="area">${C.areas.map(a => `<button type="button" data-v="${a}" class="${f.area === a ? 'on' : ''}">${a}</button>`).join('')}</div>

      <label class="f">관련법령 <small>(표 3-27 구분)</small></label>
      <input type="text" id="law" list="lawList" value="${esc(f.law || '')}">
      <datalist id="lawList">${C.laws.map(l => `<option value="${esc(l)}">`).join('')}</datalist>

      <label class="f">비고</label>
      <textarea id="note">${esc(f.note || '')}</textarea>

      <div style="height:14px"></div>
      <div class="row">
        <button class="btn" id="bClearSpec">규격 비우기</button>
        <button class="btn danger" id="bDel">시설 삭제</button>
      </div>
      <div class="footer-space"></div>
    </div>`;

  // 저장 도우미: 화면의 값을 읽어 즉시 저장
  // patch.spec = {키: 값} 이면 저장된 규격에 그 칸만 덮어쓴다 (여러 칸을 빨리 입력해도 값이 안 사라지게)
  async function save(patch) {
    const cur = await DB.update('facilities', fid, c => {
      if (patch.spec) { c.specs = { ...(c.specs || {}), ...patch.spec }; delete patch.spec; }
      Object.assign(c, patch);
    });
    if (!cur) return;
    Object.assign(f, cur);
    $('#specPreview').textContent = facSpec(cur);
    // 직전 규격으로 기억 (같은 종류 다음 입력 때 기본값)
    Settings.set('lastSpec.' + cur.type, { specs: cur.specs, material: cur.material });
  }
  // 선택 버튼 묶음(seg) 동작
  function seg(el, onPick, toggle = false) {
    el.querySelectorAll('button').forEach(b => b.onclick = () => {
      const was = b.classList.contains('on');
      el.querySelectorAll('button').forEach(x => x.classList.remove('on'));
      if (!(toggle && was)) b.classList.add('on');
      onPick(toggle && was ? '' : b.dataset.v);
    });
  }
  seg($('#cond'), v => save({ cond: v }));
  seg($('#condWork'), v => save({ condWork: v }), true);
  seg($('#condMgmt'), v => save({ condMgmt: v }), true);
  seg($('#area'), v => { Settings.set('lastArea', v); save({ area: v, areaAuto: false }); });
  if ($('#mat')) seg($('#mat'), v => save({ material: v }), true);
  if ($('#matText')) $('#matText').addEventListener('input', debounce(e => save({ material: e.target.value })));
  view.querySelectorAll('.seg[data-spec]').forEach(el => seg(el, v => save({ spec: { [el.dataset.spec]: v } }), true));
  view.querySelectorAll('input[data-spec]').forEach(el => el.addEventListener('input', debounce(() =>
    save({ spec: { [el.dataset.spec]: el.value } }))));
  $('#probs').addEventListener('change', () => save({ problems: [...view.querySelectorAll('#probs input:checked')].map(i => i.value) }));
  $('#law').addEventListener('input', debounce(e => save({ law: e.target.value })));
  $('#note').addEventListener('input', debounce(e => save({ note: e.target.value })));

  const setPhoto = async blob => {
    blob = await normalizePhoto(blob);
    const { thumb } = await makeThumb(blob);
    await save({ photo: blob, thumb });
    route();
  };
  $('#bCam').onclick = () => Cam.open({ project: bundle.project, point: p, mode: 'facility', onShot: setPhoto, label: `시설 ${bf.noPoint} ${facName(f)}` });
  $('#bNative').onclick = () => pickFile('#fileCapture', setPhoto);
  $('#bGal').onclick = () => pickFile('#fileGallery', setPhoto);
  $('#bType').onclick = () => chooseFacType(async code => {
    const nt = facType(code);
    const last = lastSpecs(code);
    await save({ type: code, law: nt.law, specs: last ? { ...last.specs } : {}, material: last ? last.material || '' : '' });
    route();
  });
  $('#bClearSpec').onclick = async () => { await save({ specs: {}, material: '' }); route(); };
  $('#bDel').onclick = async () => {
    if (!confirm(`${facName(f)}(${bf.noPoint})을 삭제할까요?`)) return;
    await DB.del('facilities', fid); location.hash = back;
  };
}

/* =========================================================
 * 8. 과업 설정
 * ========================================================= */
async function renderSettings(pid) {
  const project = await DB.get('projects', pid);
  const camMode = Settings.get('camMode', 'hi');
  view.innerHTML = `
    <header class="topbar"><button onclick="location.hash='#/p/${pid}'">←</button><h1>과업 설정</h1></header>
    <div class="pad">
      <label class="f">과업명</label><input type="text" id="name" value="${esc(project.name)}">
      <label class="f">조사일</label><input type="date" id="date" value="${esc(project.date || '')}">
      <label class="f">조사자</label><input type="text" id="surveyor" value="${esc(project.surveyor || '')}">
      <label class="f">출력 좌표계</label>
      <select id="epsg">${Object.entries(Geo.CRS).map(([k, v]) => `<option value="${k}" ${k === project.epsg ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
      <label class="f">자편각(°) <small>서편은 음수. 새로 찍는 사진부터 적용</small></label>
      <input type="number" id="decl" step="0.1" value="${project.declination ?? 0}">

      <label class="f">사업지구 경계 <small>(선택, 지도에 빨간 점선)</small></label>
      <div class="card" id="bndBox"></div>
      <input type="file" id="bndFile" class="hidden">

      <h3 style="margin-top:22px">이 휴대폰 설정</h3>
      <label class="f">사진 크기</label>
      <div class="seg" id="pmax">
        ${[[1600, '보고서용 1600px'], [1920, '보고서용 1920px'], [0, '원본(고화질)']].map(([v, t]) =>
          `<button type="button" data-v="${v}" class="${photoMaxSide() === v ? 'on' : ''}">${t}</button>`).join('')}
      </div>
      <p class="muted">보고서 사진대지(한 쪽 3장)에는 1920px이면 충분합니다. 장당 약 0.5~1MB, 원본은 약 5MB.</p>
      <label class="f">앱 카메라 촬영 방식</label>
      <div class="seg" id="cam">
        <button type="button" data-v="hi" class="${camMode === 'hi' ? 'on' : ''}">원본 해상도</button>
        <button type="button" data-v="screen" class="${camMode === 'screen' ? 'on' : ''}">화면 캡처(빠름)</button>
      </div>
      <p class="muted">원본 해상도 사진이 옆으로 눕거나 느리면 "화면 캡처"로 바꾸세요.</p>
      <label class="f">VWorld 인증키 <small>(선택, 입력하면 VWorld 배경지도)</small></label>
      <input type="text" id="vkey" value="${esc(Settings.get('vworldKey', ''))}" autocomplete="off">

      <div style="height:30px"></div>
      <button class="btn danger block" id="bDel">과업 삭제</button>
    </div>`;
  const saveP = debounce(async () => {
    const v = { name: $('#name').value.trim(), date: $('#date').value, surveyor: $('#surveyor').value,
      epsg: $('#epsg').value, declination: Number($('#decl').value || 0) };
    Settings.set('lastEpsg', v.epsg); Settings.set('lastDecl', v.declination);
    await DB.update('projects', pid, cur => { Object.assign(cur, v, { name: v.name || cur.name }); });
  });
  ['name', 'date', 'surveyor', 'epsg', 'decl'].forEach(id => { $('#' + id).addEventListener('input', saveP); $('#' + id).addEventListener('change', saveP); });
  $('#vkey').addEventListener('input', e => Settings.set('vworldKey', e.target.value.trim()));
  view.querySelectorAll('#pmax button').forEach(b => b.onclick = () => {
    view.querySelectorAll('#pmax button').forEach(x => x.classList.remove('on')); b.classList.add('on');
    Settings.set('photoMax', Number(b.dataset.v));
  });
  view.querySelectorAll('#cam button').forEach(b => b.onclick = () => {
    view.querySelectorAll('#cam button').forEach(x => x.classList.remove('on')); b.classList.add('on');
    Settings.set('camMode', b.dataset.v);
  });
  // 사업지구 경계 불러오기 / 지우기
  function showBnd(b) {
    $('#bndBox').innerHTML = b
      ? `<b>📐 ${esc(b.name)}</b><div class="muted">${esc(Boundary.summary(b))}</div>
         <div class="row" style="margin-top:8px"><button class="btn" id="bBnd">바꾸기</button><button class="btn danger" id="bBndDel">지우기</button></div>`
      : `<button class="btn block" id="bBnd">경계 파일 불러오기</button>
         <div class="muted" style="margin-top:6px">KML·KMZ(구글어스), GeoJSON(QGIS), DXF(CAD 구역계)를 읽습니다.
         DXF처럼 좌표계 정보가 없는 파일은 과업 좌표계로 보되, 찍어 둔 지점이 있으면 지점과 맞는 좌표계를 고릅니다.
         경계를 넣으면 새 방재시설의 위치구분(사업지구 내/주변지구)이 자동으로 정해집니다.</div>`;
    $('#bBnd').onclick = () => $('#bndFile').click();
    if ($('#bBndDel')) $('#bBndDel').onclick = async () => {
      if (!confirm('사업지구 경계를 지울까요?')) return;
      await DB.update('projects', pid, cur => { delete cur.boundary; });
      showBnd(null); toast('경계를 지웠습니다');
    };
  }
  showBnd(project.boundary);
  $('#bndFile').onchange = async e => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try {
      const cur = await DB.get('projects', pid);
      const pts = await DB.by('points', 'projectId', pid);
      const b = await Boundary.read(file, cur, pts);
      await DB.update('projects', pid, c => { c.boundary = b; });
      showBnd(b);
      toast(`경계를 불러왔습니다 (${b.crs})`, 3000);
    } catch (err) {
      console.error(err); alert('경계 파일을 읽지 못했습니다.\n' + (err.message || err));
    }
  };

  // 과업 삭제: 두 번 확인
  $('#bDel').onclick = async () => {
    if (!confirm(`"${project.name}" 과업을 삭제할까요?\n사진과 기록이 모두 지워집니다.`)) return;
    const typed = prompt('정말 삭제하려면 과업명을 그대로 입력하세요.\n(먼저 내보내기로 백업했는지 확인하세요)');
    if (typed == null) return;
    if (typed.trim() !== project.name) { alert('과업명이 달라 삭제하지 않았습니다.'); return; }
    await DB.deleteProject(pid);
    toast('과업 삭제됨'); location.hash = '#/';
  };
}

/* =========================================================
 * 9. 내보내기
 * ========================================================= */
async function renderExport(pid) {
  const bundle = await loadBundle(pid);
  const { project, points, interviews } = bundle;
  let opts = { facNumbering: project.facNumbering || 'point', includeAll: Settings.get('includeAll', true) };
  let result = null;

  view.innerHTML = `
    <header class="topbar"><button onclick="location.hash='#/p/${pid}'">←</button><h1>내보내기</h1></header>
    <div class="pad stack">
      <div class="card"><b>좌표계</b> ${esc(Geo.CRS[project.epsg] ? Geo.CRS[project.epsg].label : project.epsg)}
        <div class="muted">바꾸려면 과업 설정(⚙)에서 고르세요. CSV에는 이 좌표 X·Y와 WGS84 경위도가 모두 들어갑니다.</div></div>
      <div>
        <label class="f">방재시설 번호</label>
        <div class="seg" id="facNo">
          <button type="button" data-v="point" class="${opts.facNumbering === 'point' ? 'on' : ''}">지점번호 (3-1)</button>
          <button type="button" data-v="serial" class="${opts.facNumbering === 'serial' ? 'on' : ''}">연번 (1,2,3)</button>
        </div>
      </div>
      <label class="checks"><label><input type="checkbox" id="incAll" ${opts.includeAll ? 'checked' : ''}> 전체 사진도 포함 (2장_현장사진/전체)</label></label>
      <div id="warn"></div>
      <div class="tree" id="tree"></div>
      <button class="btn primary block" id="bMake" style="min-height:68px">ZIP 만들기</button>
      <div id="progress" class="muted"></div>
      <div id="done" class="stack hidden">
        <button class="btn orange block" id="bSave">💾 파일로 저장 (다운로드 폴더)</button>
        <div class="card"><b>카톡으로 PC에 보내기</b>
          <div class="muted">크롬은 ZIP 파일을 다른 앱으로 바로 공유하지 못합니다(크롬의 보안 제한). 저장한 뒤 아래처럼 보내세요.<br>
          ① 카카오톡 → 나와의 채팅 → ＋ → 파일 → 다운로드 폴더의 ZIP 선택<br>
          ② 또는 '내 파일' 앱 → 다운로드 → ZIP 길게 누르기 → 공유 → 카카오톡</div></div>
      </div>
      <p class="muted">조사 도중에도 수시로 만들어 두면 중간 백업이 됩니다. 과업 목록의 "백업 불러오기"로 이 ZIP을 다시 불러올 수 있습니다. 백업용이면 "전체 사진 포함"을 켜 두세요.</p>
    </div>`;

  function preview() {
    const files = Exporter.plan(bundle, opts);
    const nRepAuto = files.rep.filter(f => f.auto).length;
    const noPhoto = points.filter(p => !p.photos.length).map(p => p.no);
    const noCond = points.flatMap(p => p.facs).filter(f => !f.cond).map(f => f.no);
    const noAzi = points.flatMap(p => p.photos).filter(ph => ph.azi == null).map(ph => ph.label);
    const w = [];
    if (noPhoto.length) w.push(`사진 없는 지점: ${noPhoto.join(', ')}`);
    if (nRepAuto) w.push(`대표사진(★) 미지정 ${nRepAuto}곳 → 첫 사진을 대표로 넣습니다`);
    if (noAzi.length) w.push(`방위각 없는 사진: ${noAzi.join(', ')}`);
    if (noCond.length) w.push(`관리상태 미입력 시설: ${noCond.join(', ')}`);
    const iv10 = interviews.filter(iv => Number(iv.years) >= 10).length;
    if (interviews.length < 3 || iv10 < 3) w.push(`탐문: 지침 기준 거주 10년 이상 3명 이상 (현재 ${interviews.length}명, 10년 이상 ${iv10}명)`);
    const ivEmpty = interviews.filter(iv => !iv.noDamage && !iv.dmgYear && !iv.opinion).map(iv => iv.no);
    if (ivEmpty.length) w.push(`면담 내용이 빈 탐문: ${ivEmpty.join(', ')}`);
    $('#warn').innerHTML = w.length ? `<div class="warnbox">${w.map(esc).join('<br>')}</div>` : '';
    const show = (arr, n = 4) => arr.slice(0, n).map(f => f.path.split('/').pop()).join(', ') + (arr.length > n ? ` … (${arr.length}개)` : '');
    $('#tree').textContent =
      `${Exporter.safe(project.name)}_현장조사_${Exporter.ymd(new Date())}.zip\n` +
      `├ 2장_현장사진/대표/  ${show(files.rep) || '(없음)'}\n` +
      (opts.includeAll ? `├ 2장_현장사진/전체/  ${show(files.all) || '(없음)'}\n` : '') +
      `├ 3장_방재시설/  ${show(files.fac, 3) || '(없음)'}\n` +
      `├ 3장_탐문조사/  ${show(files.iv, 3) || '(사진 없음)'}\n` +
      `├ 현장조사_정리.xlsx  (현장사진목록, 방재시설목록, 방재시설집계, 탐문조사, 좌표)\n` +
      `├ GIS/  지점·사진방향·방재시설·탐문.csv (ArcMap용 CP949), .prj, ArcMap_사용법.txt\n` +
      `│  ├ UTF-8/  같은 CSV의 UTF-8판\n` +
      `│  └ QGIS/  현장조사.qgs (더블클릭하면 심볼까지 설정된 채 열림) + GeoJSON${project.boundary ? ' + 구역경계' : ''}\n` +
      `└ 백업_원본.json`;
  }
  preview();

  view.querySelectorAll('#facNo button').forEach(b => b.onclick = async () => {
    view.querySelectorAll('#facNo button').forEach(x => x.classList.remove('on')); b.classList.add('on');
    opts.facNumbering = b.dataset.v;
    await DB.update('projects', pid, cur => { cur.facNumbering = opts.facNumbering; });
    preview();
  });
  $('#incAll').onchange = e => { opts.includeAll = e.target.checked; Settings.set('includeAll', opts.includeAll); preview(); };

  $('#bMake').onclick = async () => {
    const btn = $('#bMake'); btn.disabled = true; $('#done').classList.add('hidden');
    try {
      result = await Exporter.build(pid, opts, msg => { const el = $('#progress'); if (el) el.textContent = msg; });
      const mb = result.blob.size / 1024 / 1024;
      $('#progress').textContent = `완료: ${result.name} (${mb.toFixed(1)}MB)` +
        (mb > 300 ? ' — 카톡 파일 한도(300MB)를 넘습니다. "전체 사진 포함"을 끄거나 드라이브로 보내세요.' : '');
      $('#done').classList.remove('hidden');
    } catch (e) {
      console.error(e); $('#progress').textContent = '실패: ' + (e.message || e);
    } finally { btn.disabled = false; }
  };
  $('#bSave').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(result.blob); a.download = result.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast('다운로드 폴더에 저장합니다');
  };
}

/* =========================================================
 * 10. 카메라 화면 (방위각 실시간 표시, 연속 촬영)
 * ========================================================= */
const Cam = (() => {
  let ctx = null, offCompass = null, count = 0, busy = false;
  const el = id => document.getElementById(id);

  function updateHud() {
    if (!ctx) return;
    const h = Compass.trueHeading(ctx.project.declination);
    const info = el('camInfo');
    if (h == null) {
      el('camDeg').textContent = '---'; el('camDir').textContent = '';
      info.textContent = Compass.supported === false ? '나침반 센서를 찾지 못했습니다. 방향 없이 저장됩니다.' : '나침반 확인 중…';
      info.className = 'cam-info warn';
      return;
    }
    el('camDeg').textContent = Math.round(h) + '°';
    el('camDir').textContent = dirName(h);
    if (!Compass.live) { info.textContent = '나침반 값이 멈췄습니다'; info.className = 'cam-info warn'; }
    else if (Compass.unstable) { info.textContent = '방향이 흔들립니다. "8자 보정"을 해 보세요'; info.className = 'cam-info warn'; }
    else if (Compass.mode === 'flat') { info.textContent = '휴대폰이 거의 누워 있음 (화면 위쪽 방향)'; info.className = 'cam-info warn'; }
    else { info.textContent = `기울기 ${Math.round(Compass.tilt)}° · 자편각 ${ctx.project.declination}° 적용`; info.className = 'cam-info'; }
  }

  async function open(c) {
    ctx = c; count = 0; busy = false;
    el('camLast').removeAttribute('src'); el('camCount').textContent = '';
    el('camLabel').textContent = c.label || (c.point ? `지점 ${c.point.no}` : '');
    el('camera').classList.remove('hidden');
    history.pushState({ cam: 1 }, '');           // 뒤로가기 버튼 = 카메라 닫기
    Compass.start();
    offCompass = Compass.onChange(updateHud); updateHud();
    try {
      await Camera.open(el('camVideo'));
    } catch (e) {
      console.error(e);
      alert('카메라를 열 수 없습니다: ' + (e.message || e.name) + '\n크롬 설정에서 카메라 권한을 확인하세요.');
      close(true);
    }
  }

  function close(fromCode) {
    if (!ctx) return;
    Camera.close();
    if (offCompass) offCompass();
    el('camera').classList.add('hidden');
    const c = ctx; ctx = null;
    if (fromCode && history.state && history.state.cam) history.back();
    if (c.mode === 'point' && count) route();    // 찍은 사진 목록 새로고침
  }

  async function shutter() {
    if (!ctx || busy) return;
    busy = true; el('camShutter').disabled = true;
    // ★ 셔터를 누른 "그 순간"의 방위각을 먼저 잡아 둔다 (촬영 처리 지연과 무관)
    const azi = Compass.live ? Compass.trueHeading(ctx.project.declination) : null;
    const rot = Compass.photoRotation();          // 가로로 들고 찍었으면 사진을 돌릴 각도
    const extra = { tilt: Compass.tilt != null ? Math.round(Compass.tilt) : null, aziMode: Compass.mode,
      roll: Compass.roll != null ? Math.round(Compass.roll) : null };
    const flash = el('camFlash'); flash.classList.add('on'); setTimeout(() => flash.classList.remove('on'), 60);
    try {
      const { blob, method } = await Camera.shoot(Settings.get('camMode', 'hi'), rot);
      if (ctx.onShot) {                // 시설·탐문 사진: 한 장 찍고 닫기
        const cb = ctx.onShot; close(true); await cb(blob); return;
      }
      const { ph, index } = await addPhoto(ctx.point, blob, azi, azi == null ? 'none' : 'auto', { ...extra, method, rot });
      count++;
      el('camLast').src = urlOf(ph.thumb);
      el('camCount').textContent = count;
      toast(`${ctx.point.no}-${subLetter(index)} 저장 ${azi != null ? Math.round(azi) + '° ' + dirName(azi) : '(방향 없음)'}`, 1500);
    } catch (e) {
      console.error(e); alert('촬영 실패: ' + (e.message || e));
    } finally {
      busy = false; const s = el('camShutter'); if (s) s.disabled = false;
    }
  }

  el('camShutter').onclick = shutter;
  el('camDone').onclick = () => close(true);
  el('camHelp').onclick = () => alert('나침반 보정\n\n휴대폰을 손에 들고 공중에 숫자 8을 그리듯 2~3번 크게 돌려 주세요.\n철구조물·차량·전봇대에서 1~2m 떨어져서 하세요.');
  window.addEventListener('popstate', () => { if (ctx) close(false); });

  return { open, close, get isOpen() { return !!ctx; } };
})();

/* =========================================================
 * 시작
 * ========================================================= */
const APP_VERSION = 'v5 (3단계)';

(async function init() {
  await DB.open();
  await loadFacConfig();
  // 브라우저가 저장공간을 임의로 지우지 않도록 영구 저장 요청
  if (navigator.storage && navigator.storage.persist) {
    try { await navigator.storage.persist(); } catch (e) { /* 무시 */ }
  }
  // 서비스워커 등록 (오프라인 동작)
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW 등록 실패', e));
  }
  route();
})();
