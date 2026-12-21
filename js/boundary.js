/* =========================================================
 * boundary.js — 사업지구 경계(구역계) 파일 불러오기
 *
 *  읽는 형식
 *   - KML / KMZ  (구글어스 등, 항상 WGS84 경위도)
 *   - GeoJSON    (QGIS 등. 경위도 또는 평면좌표. crs 정보가 있으면 그대로 씀)
 *   - DXF        (CAD 구역계. 평면좌표 LWPOLYLINE·POLYLINE·LINE만 읽음, 호(bulge)는 직선으로 근사)
 *
 *  평면좌표 파일의 좌표계 정하기
 *   - 파일에 좌표계가 적혀 있으면 그것을 쓴다.
 *   - 없으면(DXF 등) 과업 좌표계를 먼저 쓰되, 이미 찍은 지점이 있으면
 *     4개 좌표계(5187·5186·5185·5174) 중 지점과 가장 가까워지는 것을 고른다.
 *
 *  저장 형태 (project.boundary)
 *   { name, src: 'KML'|'GeoJSON'|'DXF', crs, parts: [{ pts: [[lat, lng], …], closed: true|false }] }
 * ========================================================= */
const Boundary = (() => {
  const MAX_VERTICES = 50000;

  /* ---------- 파일 → 경계 ---------- */
  async function read(file, project, points = []) {
    const low = file.name.toLowerCase();
    let raw;   // { parts: [{ xy: [[x, y], …], closed }], crs: 'EPSG:…' | null }
    if (low.endsWith('.kmz')) {
      const z = await JSZip.loadAsync(file);
      const k = Object.keys(z.files).find(n => n.toLowerCase().endsWith('.kml'));
      if (!k) throw new Error('KMZ 안에 KML 파일이 없습니다.');
      raw = fromKML(await z.file(k).async('string'));
    } else if (low.endsWith('.kml')) {
      raw = fromKML(await file.text());
    } else if (low.endsWith('.dxf')) {
      raw = fromDXF(await readText(file));
    } else if (low.endsWith('.geojson') || low.endsWith('.json')) {
      raw = fromGeoJSON(JSON.parse(await file.text()));
    } else {
      throw new Error('KML, KMZ, GeoJSON, DXF 파일만 읽을 수 있습니다.');
    }
    raw.parts = raw.parts.filter(p => p.xy.length >= 2);
    if (!raw.parts.length) throw new Error('파일에서 선이나 다각형을 찾지 못했습니다.');
    const nv = raw.parts.reduce((s, p) => s + p.xy.length, 0);
    if (nv > MAX_VERTICES) throw new Error(`꼭짓점이 너무 많습니다(${nv}개). 구역계 선만 남긴 파일을 쓰세요.`);

    // 경위도인지 평면좌표인지
    const all = raw.parts.flatMap(p => p.xy);
    const isLL = all.every(([x, y]) => Math.abs(x) <= 180 && Math.abs(y) <= 90);
    let crs = raw.crs;
    if (isLL) crs = 'EPSG:4326';
    else if (!crs || !Geo.CRS[crs]) crs = guessCrs(all, project, points);

    const toLL = crs === 'EPSG:4326' ? ([x, y]) => [y, x] : ([x, y]) => { const [lng, lat] = proj4(crs, 'EPSG:4326', [x, y]); return [lat, lng]; };
    const parts = raw.parts.map(p => ({ pts: p.xy.map(toLL).map(([a, b]) => [round7(a), round7(b)]), closed: !!p.closed }));
    // 한국 범위를 벗어나면 좌표계가 틀린 것
    const c = center(parts);
    if (!(c[0] > 32 && c[0] < 39.5 && c[1] > 123 && c[1] < 132.5)) {
      throw new Error(`경계 위치가 한국 밖으로 나옵니다(위도 ${c[0].toFixed(2)}, 경도 ${c[1].toFixed(2)}). 파일 좌표계를 확인하세요.`);
    }
    return { name: file.name, src: low.endsWith('.dxf') ? 'DXF' : (low.endsWith('.json') || low.endsWith('.geojson') ? 'GeoJSON' : 'KML'), crs, parts };
  }

  const round7 = v => Math.round(v * 1e7) / 1e7;

  // DXF는 보통 ASCII지만 레이어 이름이 CP949일 수 있다
  async function readText(file) {
    const buf = await file.arrayBuffer();
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder('euc-kr').decode(buf); }
  }

  // 평면좌표의 좌표계 추정: 지점이 있으면 지점과 가장 가까운 것, 없으면 과업 좌표계
  function guessCrs(xy, project, points) {
    const first = project.epsg || 'EPSG:5187';
    const pts = points.filter(p => p.lat != null);
    if (!pts.length) return first;
    const plat = pts.reduce((s, p) => s + p.lat, 0) / pts.length, plng = pts.reduce((s, p) => s + p.lng, 0) / pts.length;
    const mx = xy.reduce((s, v) => s + v[0], 0) / xy.length, my = xy.reduce((s, v) => s + v[1], 0) / xy.length;
    let best = first, bestD = Infinity;
    for (const k of [first, ...Object.keys(Geo.CRS).filter(k => k !== first)]) {
      const [lng, lat] = proj4(k, 'EPSG:4326', [mx, my]);
      const d = Math.hypot((lat - plat) * 111, (lng - plng) * 111 * Math.cos(plat * Math.PI / 180));   // km
      if (d < bestD - 0.5) { best = k; bestD = d; }   // 0.5km 이상 차이 날 때만 과업 좌표계 대신 다른 것
    }
    return best;
  }

  /* ---------- KML ---------- */
  function fromKML(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('KML 파일을 읽지 못했습니다.');
    const parts = [];
    for (const el of doc.getElementsByTagName('coordinates')) {
      const xy = el.textContent.trim().split(/\s+/).map(t => t.split(',').map(Number)).filter(a => a.length >= 2 && !isNaN(a[0]) && !isNaN(a[1])).map(a => [a[0], a[1]]);
      if (xy.length < 2) continue;   // Point는 건너뜀
      const closed = el.parentNode && el.parentNode.localName === 'LinearRing';
      parts.push({ xy, closed });
    }
    return { parts, crs: 'EPSG:4326' };
  }

  /* ---------- GeoJSON ---------- */
  function fromGeoJSON(obj) {
    let crs = null;
    const name = obj.crs && obj.crs.properties && obj.crs.properties.name;
    if (name) {
      const m = String(name).match(/EPSG:{1,2}(\d+)/i);
      if (m) crs = 'EPSG:' + m[1];
      if (/CRS84/i.test(name)) crs = 'EPSG:4326';
    }
    const parts = [];
    const geom = g => {
      if (!g) return;
      const c = g.coordinates;
      switch (g.type) {
        case 'Polygon': c.forEach(r => parts.push({ xy: r.map(v => [v[0], v[1]]), closed: true })); break;
        case 'MultiPolygon': c.forEach(p => p.forEach(r => parts.push({ xy: r.map(v => [v[0], v[1]]), closed: true }))); break;
        case 'LineString': parts.push({ xy: c.map(v => [v[0], v[1]]), closed: false }); break;
        case 'MultiLineString': c.forEach(l => parts.push({ xy: l.map(v => [v[0], v[1]]), closed: false })); break;
        case 'GeometryCollection': (g.geometries || []).forEach(geom); break;
      }
    };
    if (obj.type === 'FeatureCollection') (obj.features || []).forEach(f => geom(f.geometry));
    else if (obj.type === 'Feature') geom(obj.geometry);
    else geom(obj);
    // 처음과 끝 점이 같은 선은 닫힌 것으로 본다
    parts.forEach(p => { if (!p.closed) p.closed = sameEnds(p.xy); });
    return { parts, crs };
  }

  /* ---------- DXF ---------- */
  function fromDXF(text) {
    const L = text.split(/\r\n|\r|\n/);
    const pairs = [];
    for (let i = 0; i + 1 < L.length; i += 2) pairs.push([parseInt(L[i].trim(), 10), L[i + 1].trim()]);

    // ENTITIES 구역의 도형만 모은다
    const ents = [];
    let section = null, cur = null;
    for (let i = 0; i < pairs.length; i++) {
      const [c, v] = pairs[i];
      if (c === 0 && v === 'SECTION') { section = pairs[i + 1] && pairs[i + 1][1]; cur = null; continue; }
      if (c === 0 && v === 'ENDSEC') { section = null; cur = null; continue; }
      if (section !== 'ENTITIES') continue;
      if (c === 0) { cur = { type: v, g: [] }; ents.push(cur); continue; }
      if (cur) cur.g.push([c, v]);
    }
    const layerOf = e => (e.g.find(([c]) => c === 8) || [])[1] || '';
    const flagOf = e => parseInt((e.g.find(([c]) => c === 70) || [0, '0'])[1], 10) || 0;

    const parts = [];
    for (let i = 0; i < ents.length; i++) {
      const e = ents[i];
      if (e.type === 'LWPOLYLINE') {
        const xy = [];
        let x = null;
        for (const [c, v] of e.g) {
          if (c === 10) x = parseFloat(v);
          else if (c === 20 && x != null) { xy.push([x, parseFloat(v)]); x = null; }
        }
        parts.push({ xy, closed: (flagOf(e) & 1) === 1 || sameEnds(xy), layer: layerOf(e) });
      } else if (e.type === 'POLYLINE') {
        const xy = [];
        let j = i + 1;
        for (; j < ents.length && ents[j].type === 'VERTEX'; j++) {
          const g = ents[j].g;
          const x = parseFloat((g.find(([c]) => c === 10) || [])[1]), y = parseFloat((g.find(([c]) => c === 20) || [])[1]);
          if (!isNaN(x) && !isNaN(y)) xy.push([x, y]);
        }
        parts.push({ xy, closed: (flagOf(e) & 1) === 1 || sameEnds(xy), layer: layerOf(e) });
        i = j;   // SEQEND까지 건너뜀
      } else if (e.type === 'LINE') {
        const n = k => parseFloat((e.g.find(([c]) => c === k) || [])[1]);
        parts.push({ xy: [[n(10), n(20)], [n(11), n(21)]], closed: false, layer: layerOf(e) });
      }
    }
    const ok = parts.filter(p => p.xy.length >= 2 && p.xy.every(([x, y]) => isFinite(x) && isFinite(y)));
    // 레이어 이름에 '구역·경계·사업' 등이 있으면 그 레이어만 쓴다
    const key = /구역|경계|사업|boundary|bound|border/i;
    const picked = ok.some(p => key.test(p.layer)) ? ok.filter(p => key.test(p.layer)) : ok;
    return { parts: picked, crs: null };
  }

  function sameEnds(xy) {
    if (xy.length < 4) return false;
    const a = xy[0], b = xy[xy.length - 1];
    return Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
  }

  function center(parts) {
    const all = parts.flatMap(p => p.pts);
    return [all.reduce((s, v) => s + v[0], 0) / all.length, all.reduce((s, v) => s + v[1], 0) / all.length];
  }

  /* ---------- 점이 경계 안인지 (닫힌 다각형 기준, 경계가 없으면 null) ---------- */
  function contains(b, lat, lng) {
    if (!b || lat == null) return null;
    const rings = b.parts.filter(p => p.closed);
    if (!rings.length) return null;
    let inside = false;   // 여러 다각형은 짝홀 규칙 (구멍이 있는 다각형도 처리)
    for (const r of rings) {
      const P = r.pts;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const [yi, xi] = P[i], [yj, xj] = P[j];
        if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  }

  /* ---------- 지도에 빨간 점선으로 그리기 ---------- */
  function draw(map, b) {
    if (!b) return null;
    const style = { color: '#e00000', weight: 3, dashArray: '10 8', fill: false, interactive: false };
    const g = L.featureGroup(b.parts.map(p => p.closed ? L.polygon(p.pts, style) : L.polyline(p.pts, style)));
    g.addTo(map);
    return g;
  }

  /* ---------- GeoJSON(WGS84) Feature 목록 ---------- */
  function toFeatures(b) {
    if (!b) return [];
    return b.parts.map((p, i) => {
      const c = p.pts.map(([lat, lng]) => [lng, lat]);
      if (p.closed) {
        const a = c[0], z = c[c.length - 1];
        if (a[0] !== z[0] || a[1] !== z[1]) c.push(a);
        return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [c] }, properties: { NO: i + 1, NAME: b.name } };
      }
      return { type: 'Feature', geometry: { type: 'LineString', coordinates: c }, properties: { NO: i + 1, NAME: b.name } };
    });
  }

  function summary(b) {
    if (!b) return '';
    const nv = b.parts.reduce((s, p) => s + p.pts.length, 0);
    const nc = b.parts.filter(p => p.closed).length;
    return `${b.src} · 다각형 ${nc}개${b.parts.length > nc ? `, 선 ${b.parts.length - nc}개` : ''} · 꼭짓점 ${nv}개 · ${b.crs}`;
  }

  return { read, contains, draw, toFeatures, summary, center };
})();
