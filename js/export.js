/* =========================================================
 * export.js — ZIP 내보내기 (사무실 작업용)
 *
 *  과업명_현장조사_YYYYMMDD.zip
 *   ├─ 2장_현장사진/대표/01.jpg …      (지점당 대표 1장, 사진대지용)
 *   ├─ 2장_현장사진/전체/01_a.jpg …
 *   ├─ 3장_방재시설/01_우수집수정.jpg …
 *   ├─ 3장_탐문조사/탐문_01.jpg …
 *   ├─ 현장조사_정리.xlsx               (현장사진목록, 방재시설목록, 방재시설집계(3-27), 탐문조사(3-20), 좌표)
 *   ├─ GIS/
 *   │   ├─ 지점.csv, 사진방향.csv, 방재시설.csv, 탐문.csv   (CP949: ArcMap 10.1에서 한글이 안 깨짐)
 *   │   ├─ 좌표계_EPSG5187.prj   (ArcMap XY Data 좌표계 Import용)
 *   │   ├─ ArcMap_사용법.txt, 좌표계.txt
 *   │   ├─ UTF-8/  같은 CSV의 UTF-8(BOM) 판
 *   │   └─ QGIS/   현장조사.qgs(더블클릭하면 심볼·라벨·화살표 회전까지 설정된 채 열림) + 레이어별 GeoJSON(WGS84)
 *   └─ 백업_원본.json                  (앱으로 다시 불러오기용)
 *
 *  사진은 설정의 '사진 크기'(기본 긴 변 1920px)보다 크면 줄여서 넣는다.
 *  QGIS 프로젝트 틀: config/qgis_template.qgs ({{SRS}} {{TITLE}} {{XMIN}}… 자리를 채움).
 *  틀을 고치려면 tools/make_qgis_template.py 참고.
 * ========================================================= */
const Exporter = (() => {

  // 파일명에 쓸 수 없는 문자 제거
  function safe(s) { return String(s || '').replace(/[\\/:*?"<>|]/g, '_').trim() || '과업'; }

  function ext(blob) {
    const t = (blob && blob.type) || '';
    if (t.includes('png')) return 'png';
    if (t.includes('webp')) return 'webp';
    if (t.includes('heic')) return 'heic';
    return 'jpg';
  }

  // CSV 한 줄 (쉼표·따옴표·줄바꿈이 있으면 따옴표로 감싼다)
  function csvRow(arr) {
    return arr.map(v => {
      if (v == null) return '';
      const s = String(v);
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(',');
  }
  function csvText(rows) { return rows.map(csvRow).join('\r\n') + '\r\n'; }
  function csv(rows) { return '\ufeff' + csvText(rows); }                 // UTF-8 (BOM: 엑셀이 한글을 알아봄)
  function xmlEsc(t) { return String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  /* ArcMap용 .prj (Esri WKT). ArcMap 목록의 이름과 같게 Esri 표기를 쓴다 */
  const ESRI_WKT = {
    'EPSG:5187': 'PROJCS["Korea_2000_Korea_East_Belt_2010",GEOGCS["GCS_Korea_2000",DATUM["D_Korea_2000",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",200000.0],PARAMETER["False_Northing",600000.0],PARAMETER["Central_Meridian",129.0],PARAMETER["Scale_Factor",1.0],PARAMETER["Latitude_Of_Origin",38.0],UNIT["Meter",1.0]]',
    'EPSG:5186': 'PROJCS["Korea_2000_Korea_Central_Belt_2010",GEOGCS["GCS_Korea_2000",DATUM["D_Korea_2000",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",200000.0],PARAMETER["False_Northing",600000.0],PARAMETER["Central_Meridian",127.0],PARAMETER["Scale_Factor",1.0],PARAMETER["Latitude_Of_Origin",38.0],UNIT["Meter",1.0]]',
    'EPSG:5185': 'PROJCS["Korea_2000_Korea_West_Belt_2010",GEOGCS["GCS_Korea_2000",DATUM["D_Korea_2000",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",200000.0],PARAMETER["False_Northing",600000.0],PARAMETER["Central_Meridian",125.0],PARAMETER["Scale_Factor",1.0],PARAMETER["Latitude_Of_Origin",38.0],UNIT["Meter",1.0]]',
    'EPSG:5174': 'PROJCS["Korean_1985_Modified_Korea_Central_Belt",GEOGCS["GCS_Korean_Datum_1985",DATUM["D_Korean_Datum_1985",SPHEROID["Bessel_1841",6377397.155,299.1528128]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",200000.0],PARAMETER["False_Northing",500000.0],PARAMETER["Central_Meridian",127.0028902777778],PARAMETER["Scale_Factor",1.0],PARAMETER["Latitude_Of_Origin",38.0],UNIT["Meter",1.0]]',
  };
  const ESRI_NAME = { 'EPSG:5187': 'Korea 2000 Korea East Belt 2010', 'EPSG:5186': 'Korea 2000 Korea Central Belt 2010',
    'EPSG:5185': 'Korea 2000 Korea West Belt 2010', 'EPSG:5174': 'Korean 1985 Modified Korea Central Belt' };

  // GeoJSON 점 하나 (경위도 없으면 null → 빼고 넣음)
  function gjPoint(lat, lng, props) {
    if (lat == null) return null;
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [r7(lng), r7(lat)] }, properties: props };
  }
  function gj(name, feats) { return JSON.stringify({ type: 'FeatureCollection', name, features: feats.filter(Boolean) }); }

  const r2 = v => (v == null || isNaN(v)) ? '' : Math.round(v * 100) / 100;     // 좌표(m) 소수 2자리
  const r7 = v => (v == null || isNaN(v)) ? '' : Math.round(v * 1e7) / 1e7;     // 경위도 소수 7자리
  const r0 = v => (v == null || isNaN(v)) ? '' : Math.round(v);
  function ymd(d) { return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`; }
  function timeStr(t) {
    if (!t) return '';
    const d = new Date(t);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  /* 내보낼 파일 목록 계산 (미리보기와 실제 ZIP에서 같이 씀)
   * opts: { facNumbering: 'point'|'serial', includeAll: true|false } */
  function plan(bundle, opts) {
    const { points, facs, interviews = [] } = bundle;
    const files = { rep: [], all: [], fac: [], iv: [] };
    const facW = facs.length >= 100 ? 3 : 2;
    for (const p of points) {
      const rep = p.rep || p.photos[0];
      if (rep) files.rep.push({ path: `2장_현장사진/대표/${p.noStr}.${ext(rep.blob)}`, photo: rep, point: p, auto: !p.rep });
      if (opts.includeAll) {
        for (const ph of p.photos) files.all.push({ path: `2장_현장사진/전체/${p.noStr}_${ph.sub}.${ext(ph.blob)}`, photo: ph, point: p });
      }
      for (const f of p.facs) {
        f.no = opts.facNumbering === 'serial' ? String(f.serial) : f.noPoint;
        f.noFile = opts.facNumbering === 'serial' ? pad(f.serial, facW) : f.noPointFile;
        if (f.photo) files.fac.push({ path: `3장_방재시설/${f.noFile}_${safe(facName(f))}.${ext(f.photo)}`, fac: f });
      }
    }
    for (const iv of interviews) {
      if (iv.photo) files.iv.push({ path: `3장_탐문조사/탐문_${iv.noStr}.${ext(iv.photo)}`, iv });
    }
    return files;
  }

  async function build(projectId, opts, onProgress = () => {}) {
    const bundle = await loadBundle(projectId);
    const { project, points, interviews } = bundle;
    const epsg = project.epsg || 'EPSG:5187';
    const decl = project.declination || 0;
    const files = plan(bundle, opts);
    const zip = new JSZip();
    const xy = (lat, lng) => (lat == null ? { x: null, y: null } : Geo.toXY(lat, lng, epsg));

    // ---- 사진 파일 (JPEG는 이미 압축돼 있으므로 STORE로 빠르게) ----
    // 설정한 사진 크기보다 큰 사진(예전에 원본으로 찍은 것)은 줄여서 넣는다. 같은 사진은 한 번만 줄인다.
    const all = [...files.rep, ...files.all, ...files.fac, ...files.iv];
    const shrunk = new Map();
    for (let i = 0; i < all.length; i++) {
      const f = all[i];
      const src = f.photo ? f.photo.blob : (f.fac ? f.fac.photo : f.iv.photo);
      if (!shrunk.has(src)) {
        onProgress(`사진 ${i + 1}/${all.length} 준비 중`);
        shrunk.set(src, await normalizePhoto(src, 0));
      }
      zip.file(f.path, shrunk.get(src), { compression: 'STORE' });
    }

    // ---- 사진별 파일명 찾기용 ----
    const allPathOf = new Map(files.all.map(f => [f.photo.id, f.path]));
    const repPathOf = new Map(files.rep.map(f => [f.point.id, f.path]));

    // ---- GIS CSV ----
    const ptRows = [['NO', 'X', 'Y', 'LON', 'LAT', 'ACC', 'TIME', 'ADJ', 'MEMO']];
    const phRows = [['NO', 'SUB', 'X', 'Y', 'AZI', 'DIR', 'REP', 'SRC', 'FILE']];
    const fcRows = [['NO', 'TYPE', 'TYPE_KR', 'X', 'Y', 'LON', 'LAT', 'COND', 'WORK', 'MGMT', 'AREA', 'SPEC']];
    for (const p of points) {
      const c = xy(p.lat, p.lng);
      ptRows.push([p.no, r2(c.x), r2(c.y), r7(p.lng), r7(p.lat), r0(p.acc), timeStr(p.time), p.adjusted ? 1 : 0, p.memo || '']);
      const repId = (p.rep || p.photos[0] || {}).id;
      for (const ph of p.photos) {
        phRows.push([p.no, ph.sub, r2(c.x), r2(c.y), r0(ph.azi), dirName(ph.azi), ph.id === repId ? 1 : 0, ph.aziSrc || '',
          allPathOf.get(ph.id) || '']);
      }
      for (const f of p.facs) {
        const t = facType(f.type);
        const k = facConds(f);
        fcRows.push([f.no, t.code, facName(f), r2(c.x), r2(c.y), r7(p.lng), r7(p.lat), k.cond, k.work, k.mgmt, f.area || '', facSpec(f)]);
      }
    }

    // 탐문 (성명은 가린 이름만)
    const ivPathOf = new Map(files.iv.map(f => [f.iv.id, f.path]));
    const ivRows = [['NO', 'X', 'Y', 'LON', 'LAT', 'ACC', 'NAME', 'SEX', 'AGE', 'YEARS', 'PLACE', 'DMG', 'FILE']];
    for (const iv of interviews) {
      const c = xy(iv.lat, iv.lng);
      ivRows.push([iv.no, r2(c.x), r2(c.y), r7(iv.lng), r7(iv.lat), r0(iv.acc), maskName(iv.surname), iv.gender || '',
        iv.age || '', iv.years || '', iv.place || '', iv.noDamage ? 0 : 1, ivPathOf.get(iv.id) || '']);
    }
    // CSV: GIS/ 바로 아래는 CP949(ArcMap 10.1용), GIS/UTF-8/ 은 같은 내용의 UTF-8판
    let unknown = 0;
    for (const [name, rows] of [['지점', ptRows], ['사진방향', phRows], ['방재시설', fcRows], ['탐문', ivRows]]) {
      const bytes = CP949.encode(csvText(rows));
      unknown += bytes.unknown;
      zip.file(`GIS/${name}.csv`, bytes);
      zip.file(`GIS/UTF-8/${name}.csv`, csv(rows));
    }
    const epsgNo = epsg.replace('EPSG:', '');
    if (ESRI_WKT[epsg]) zip.file(`GIS/좌표계_EPSG${epsgNo}.prj`, ESRI_WKT[epsg]);
    zip.file('GIS/좌표계.txt', '\ufeff' +
      `출력 좌표계: ${Geo.CRS[epsg] ? Geo.CRS[epsg].label : epsg}\r\n` +
      `ArcMap 이름: ${ESRI_NAME[epsg] || '-'}  (좌표계_EPSG${epsgNo}.prj)\r\n` +
      `X = 동향(Easting), Y = 북향(Northing), 단위 m\r\n` +
      `LON/LAT = WGS84 경위도\r\n` +
      `AZI = 촬영 방위각(진북 기준 시계방향, 자편각 ${decl}° 적용)\r\n` +
      `ADJ = 지도에서 위치를 보정한 지점 (1 보정, 0 GPS 그대로)\r\n` +
      `COND/WORK/MGMT = 방재시설 상태/작동/운영 및 관리\r\n` +
      `DMG = 탐문 피해 여부 (1 있음, 0 없음), NAME = 가린 이름\r\n` +
      `SRC = 방위각 출처 (auto: 앱 카메라 자동, record: 방향기록 후 기본카메라, manual: 수동 수정)\r\n` +
      `CSV 인코딩: GIS 폴더 = CP949(ArcMap 10.1·한국어 윈도우), UTF-8 폴더 = UTF-8(BOM)\r\n` +
      (unknown ? `※ CP949에 없는 글자 ${unknown}개는 '?'로 바뀌었습니다. 원래 글자는 UTF-8 폴더 파일에 있습니다.\r\n` : ''));
    zip.file('GIS/ArcMap_사용법.txt', '\ufeff' + guideText(epsg, epsgNo));

    // ---- QGIS: 레이어별 GeoJSON(WGS84) + 심볼까지 맞춘 프로젝트 파일 ----
    onProgress('QGIS 파일 만드는 중');
    const gPts = [], gPh = [], gFc = [], gIv = [];
    for (const p of points) {
      const c = xy(p.lat, p.lng);
      gPts.push(gjPoint(p.lat, p.lng, { NO: p.no, X: r2(c.x), Y: r2(c.y), ACC: r0(p.acc), TIME: timeStr(p.time), ADJ: p.adjusted ? 1 : 0, MEMO: p.memo || '' }));
      const repId = (p.rep || p.photos[0] || {}).id;
      // 방위각 없는 사진은 화살표가 북쪽을 가리켜 오해를 사므로 지도용 GeoJSON에서는 뺀다 (CSV에는 있음)
      p.photos.filter(ph => ph.azi != null).forEach(ph => gPh.push(gjPoint(p.lat, p.lng, { NO: p.no, SUB: ph.sub, LABEL: ph.label,
        X: r2(c.x), Y: r2(c.y), AZI: r0(ph.azi), DIR: dirName(ph.azi), REP: ph.id === repId ? 1 : 0, SRC: ph.aziSrc || '', FILE: allPathOf.get(ph.id) || '' })));
      p.facs.forEach(f => { const k = facConds(f); gFc.push(gjPoint(p.lat, p.lng, { NO: String(f.no), TYPE: facType(f.type).code, TYPE_KR: facName(f),
        X: r2(c.x), Y: r2(c.y), COND: k.cond, WORK: k.work, MGMT: k.mgmt, AREA: f.area || '', SPEC: facSpec(f) })); });
    }
    for (const iv of interviews) {
      const c = xy(iv.lat, iv.lng);
      gIv.push(gjPoint(iv.lat, iv.lng, { NO: iv.no, LABEL: '탐' + iv.no, X: r2(c.x), Y: r2(c.y), ACC: r0(iv.acc), NAME: maskName(iv.surname),
        SEX: iv.gender || '', AGE: iv.age || '', YEARS: iv.years || '', PLACE: iv.place || '', DMG: iv.noDamage ? 0 : 1, FILE: ivPathOf.get(iv.id) || '' }));
    }
    zip.file('GIS/QGIS/지점.geojson', gj('지점', gPts));
    zip.file('GIS/QGIS/사진방향.geojson', gj('사진방향', gPh));
    zip.file('GIS/QGIS/방재시설.geojson', gj('방재시설', gFc));
    zip.file('GIS/QGIS/탐문.geojson', gj('탐문', gIv));
    zip.file('GIS/QGIS/구역경계.geojson', gj('구역경계', Boundary.toFeatures(project.boundary)));
    zip.file('GIS/QGIS/현장조사.qgs', await qgisProject(project, epsg, {
      all: [...points, ...interviews], points, interviews, facs: points.filter(p => p.facs.length) }));

    // ---- 엑셀 ----
    onProgress('엑셀 만드는 중');
    const wb = XLSX.utils.book_new();
    const s1 = [['번호', '대표사진 파일명', '방위각(°)', '방위', '설명', '사진 수', '대표 지정']];
    for (const p of points) {
      const rep = p.rep || p.photos[0];
      s1.push([p.no, repPathOf.get(p.id) ? repPathOf.get(p.id).split('/').pop() : '(사진 없음)',
        rep ? r0(rep.azi) : '', rep ? dirName(rep.azi) : '', rep ? (rep.desc || '') : '', p.photos.length,
        p.rep ? '지정' : (rep ? '미지정(첫 사진 사용)' : '')]);
    }
    addSheet(wb, '현장사진목록', s1, [6, 18, 10, 6, 30, 8, 18]);

    const s2 = [['번호', '시설명', '규격', '재질', '상태', '작동', '운영 및 관리', '문제유형', '위치구분', '관련법령', '비고', '사진 파일명',
      '캡션(시설)', '캡션(관리상태)', '조사결과(가이드북 형식)']];
    for (const p of points) for (const f of p.facs) {
      const fp = files.fac.find(x => x.fac === f);
      const k = facConds(f);
      s2.push([f.no, facName(f), facSpec(f), f.material || '', k.cond, k.work, k.mgmt, (f.problems || []).join(', '), f.area || '',
        f.law || '', f.note || '', fp ? fp.path.split('/').pop() : '', `(${f.no}) ${facName(f)}`, `관리상태 : ${k.cond}`,
        `1. 상태: ${k.cond}\n2. 작동: ${k.work}\n3. 운영 및 관리: ${k.mgmt}`]);
    }
    addSheet(wb, '방재시설목록', s2, [6, 14, 18, 10, 7, 7, 10, 18, 10, 24, 20, 22, 20, 16, 24]);

    // 표 3-27 방재시설 현황: 법령 구분별로 사업지구 내 / 주변지구 해당 시설 (없으면 "없음")
    const allFacs = points.flatMap(p => p.facs);
    const AREAS = FAC_CONFIG.areas;                              // ['사업지구 내', '주변지구']
    const laws = [...FAC_CONFIG.laws];
    allFacs.forEach(f => { if (f.law && !laws.includes(f.law)) laws.push(f.law); });
    const namesIn = (law, area) => {
      const cnt = new Map();
      allFacs.filter(f => (f.law || '기타') === law && (f.area || AREAS[0]) === area)
        .forEach(f => cnt.set(facName(f), (cnt.get(facName(f)) || 0) + 1));
      return cnt.size ? [...cnt].map(([n, c]) => `${n} ${c}개소`).join(', ') : '없음';
    };
    const s4 = [['방재시설 현황 (표 3-27 형식)'], [], ['구분(관련법령)', ...AREAS]];
    laws.forEach(law => s4.push([law, ...AREAS.map(a => namesIn(law, a))]));
    s4.push([], ['시설 종류별 개수'], ['시설 종류', ...AREAS, '계']);
    const kinds = [...new Set(allFacs.map(facName))];
    kinds.forEach(k => {
      const n = AREAS.map(a => allFacs.filter(f => facName(f) === k && (f.area || AREAS[0]) === a).length);
      s4.push([k, ...n, n.reduce((x, y) => x + y, 0)]);
    });
    if (kinds.length) {
      const tot = AREAS.map(a => allFacs.filter(f => (f.area || AREAS[0]) === a).length);
      s4.push(['계', ...tot, allFacs.length]);
    } else s4.push(['(조사한 방재시설 없음)']);
    addSheet(wb, '방재시설집계', s4, [30, 36, 36, 8]);

    // 표 3-20 지역주민 탐문조사: 지침 <표 Ⅲ-3-2> 양식 배치로 한 사람당 한 블록
    const s5 = [], merges = [];
    const M = (r1, c1, r2_, c2) => merges.push({ s: { r: r1, c: c1 }, e: { r: r2_, c: c2 } });
    const v = x => (x === undefined || x === null || x === '') ? '' : x;
    for (const iv of interviews) {
      const r = s5.length;
      const c = xy(iv.lat, iv.lng);
      const dt = iv.time ? new Date(iv.time) : null;
      s5.push([`탐문 ${iv.no}`]);
      s5.push(['면담 주민', '성  명', maskName(iv.surname) + (iv.gender ? ` (${iv.gender})` : ''), '연  령', iv.age ? `${iv.age}세` : '',
        '거주년수', iv.years ? `${iv.years}년` : '']);
      s5.push(['면담 장소', v(iv.place), '', '', '면담 일시', dt ? `${dt.getFullYear()}.${pad(dt.getMonth() + 1)}.${pad(dt.getDate())}` : '', '']);
      M(r + 2, 1, r + 2, 3); M(r + 2, 5, r + 2, 6);
      s5.push(['면담 내용']); M(r + 3, 0, r + 3, 6);
      [['피해발생년도', 'dmgYear'], ['피해발생위치', 'dmgPlace'], ['피 해 원 인', 'dmgCause']].forEach(([lab, k], i) => {
        s5.push([lab, v(iv[k])]); M(r + 4 + i, 1, r + 4 + i, 6);
      });
      s5.push(['피해상황', '인명피해', '가  옥', '농 경 지', '공공시설물', '기  타', '']);
      s5.push(['', v(iv.dmgHuman), v(iv.dmgHouse), v(iv.dmgFarm), v(iv.dmgPublic), v(iv.dmgEtc), '']);
      M(r + 7, 0, r + 8, 0); M(r + 7, 5, r + 7, 6); M(r + 8, 5, r + 8, 6);
      [['재해발생범위', 'dmgRange'], ['복 구 현 황', 'recovery'], ['검 토 의 견', 'opinion']].forEach(([lab, k], i) => {
        s5.push([lab, v(iv[k])]); M(r + 9 + i, 1, r + 9 + i, 6);
      });
      s5.push(['사진', ivPathOf.has(iv.id) ? ivPathOf.get(iv.id).split('/').pop() : '(사진 없음)']); M(r + 12, 1, r + 12, 6);
      s5.push(['위치', c.x == null ? '(위치 없음)' : `X ${r2(c.x)}, Y ${r2(c.y)} (${epsg})`]); M(r + 13, 1, r + 13, 6);
      s5.push([]);
    }
    if (!interviews.length) s5.push(['(탐문 기록 없음)']);
    const ws5 = XLSX.utils.aoa_to_sheet(s5);
    ws5['!merges'] = merges;
    ws5['!cols'] = [14, 12, 14, 12, 14, 12, 12].map(w => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws5, '탐문조사');

    const s3 = [['구분', '번호', '이름', `X (${epsg})`, 'Y', '경도', '위도', 'GPS정확도(m)', '기록시각', '위치보정']];
    for (const p of points) {
      const c = xy(p.lat, p.lng);
      s3.push(['지점', p.no, '', r2(c.x), r2(c.y), r7(p.lng), r7(p.lat), r0(p.acc), timeStr(p.time), p.adjusted ? '보정' : '']);
    }
    for (const p of points) for (const f of p.facs) {
      const c = xy(p.lat, p.lng);
      s3.push(['방재시설', f.no, facName(f), r2(c.x), r2(c.y), r7(p.lng), r7(p.lat), r0(p.acc), timeStr(p.time), '']);
    }
    for (const iv of interviews) {
      const c = xy(iv.lat, iv.lng);
      s3.push(['탐문', iv.no, maskName(iv.surname), r2(c.x), r2(c.y), r7(iv.lng), r7(iv.lat), r0(iv.acc), timeStr(iv.time), '']);
    }
    addSheet(wb, '좌표', s3, [8, 6, 14, 14, 14, 12, 12, 12, 20, 8]);
    zip.file('현장조사_정리.xlsx', XLSX.write(wb, { bookType: 'xlsx', type: 'array' }));

    // ---- 백업 JSON (사진은 ZIP 안 파일 경로로 연결) ----
    const strip = (o, omit) => { const c = { ...o }; omit.forEach(k => delete c[k]); return c; };
    const backup = {
      app: 'field-survey', format: 1, exportedAt: new Date().toISOString(),
      project,
      points: points.map(p => strip(p, ['photos', 'facs', 'rep', 'no', 'noStr'])),
      // 사진 file = ZIP 안 경로 (불러오기 때 이 경로로 사진을 찾는다)
      photos: points.flatMap(p => p.photos.map(ph => ({
        ...strip(ph, ['blob', 'thumb', 'label']),
        file: allPathOf.get(ph.id) || (repPathOf.get(p.id) && (p.rep || p.photos[0]).id === ph.id ? repPathOf.get(p.id) : null),
      }))),
      facilities: points.flatMap(p => p.facs.map(f => ({
        ...strip(f, ['photo', 'thumb', 'point', 'no', 'noFile', 'serial', 'noPoint', 'noPointFile']),
        photoFile: (files.fac.find(x => x.fac === f) || {}).path || null,
      }))),
      // 실명(realName)은 기획서에 따라 어떤 내보내기 파일에도 넣지 않는다
      interviews: interviews.map(iv => ({
        ...strip(iv, ['photo', 'thumb', 'realName', 'no', 'noStr']),
        surname: maskName(iv.surname).replace('○○', ''),   // 성 칸에 이름까지 적었어도 성만 남긴다
        photoFile: ivPathOf.get(iv.id) || null,
      })),
    };
    zip.file('백업_원본.json', JSON.stringify(backup, null, 1));

    onProgress('ZIP 압축 중');
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } },
      meta => onProgress(`ZIP 압축 중 ${Math.round(meta.percent)}%`));
    const name = `${safe(project.name)}_현장조사_${ymd(new Date())}.zip`;
    return { blob, name, files };
  }

  /* QGIS 프로젝트: 틀의 좌표계·제목·화면 범위, 삽도 조판 3개의 범위·축척 막대를 이 과업에 맞게 채운다
   *  groups.all: 처음 화면, groups.facs / interviews / points: 방재시설·탐문조사·사진촬영 위치도 */
  async function qgisProject(project, epsg, groups) {
    const tpl = await (await fetch('config/qgis_template.qgs')).text();
    // 경위도 목록 → 평면좌표 범위 (사업지구 경계는 항상 포함)
    const bbox = items => {
      const ll = items.filter(o => o.lat != null).map(o => [o.lat, o.lng]);
      if (project.boundary) project.boundary.parts.forEach(pt => ll.push(...pt.pts));
      if (!ll.length) return null;
      const xs = [], ys = [];
      ll.forEach(([lat, lng]) => { const c = Geo.toXY(lat, lng, epsg); xs.push(c.x); ys.push(c.y); });
      return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    };
    const whole = bbox(groups.all) || (() => { const c = Geo.toXY(36.0, 128.6, epsg); return { x0: c.x, x1: c.x, y0: c.y, y1: c.y }; })();
    // 처음 화면 범위: 20% 여유, 최소 300m
    const cx = (whole.x0 + whole.x1) / 2, cy = (whole.y0 + whole.y1) / 2;
    const half = Math.max(150, (whole.x1 - whole.x0) * 0.6, (whole.y1 - whole.y0) * 0.6);

    /* 삽도(16×23cm): 대상이 지도 가운데 75% 안에 들어가는 가장 작은 '깔끔한 축척'을 고른다
     * (모서리의 방위표·범례·축척 막대와 겹치지 않게). 축척 막대 숫자 간격은 약 17mm가 되는 깔끔한 값 */
    const W = 0.160, H = 0.230;   // m (종이)
    const SCALES = [500, 600, 800, 1000, 1200, 1500, 2000, 2500, 3000, 4000, 5000, 6000, 8000, 10000, 12000, 15000, 20000, 25000, 30000, 40000, 50000];
    const SEGS = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000];
    const fig = items => {
      const bb = bbox(items) || whole;
      const need = Math.max((bb.x1 - bb.x0) / (W * 0.75), (bb.y1 - bb.y0) / (H * 0.75), 1);
      const scale = SCALES.find(v => v >= need) || Math.ceil(need / 10000) * 10000;
      const mx = (bb.x0 + bb.x1) / 2, my = (bb.y0 + bb.y1) / 2;
      const target = scale * 0.017;
      const seg = SEGS.reduce((a, v) => Math.abs(v - target) < Math.abs(a - target) ? v : a, SEGS[0]);
      return { xmin: mx - scale * W / 2, xmax: mx + scale * W / 2, ymin: my - scale * H / 2, ymax: my + scale * H / 2, seg, scale };
    };
    const figs = {
      FAC: fig(groups.facs.length ? groups.facs : groups.points),
      IV: fig(groups.interviews.length ? groups.interviews : groups.points),
      PH: fig(groups.points),
    };
    const def = (Geo.CRS[epsg] || Geo.CRS['EPSG:5187']).def;
    let out = tpl;
    for (const [k, f] of Object.entries(figs)) {
      out = out.split(`{{${k}_XMIN}}`).join(f.xmin.toFixed(2)).split(`{{${k}_XMAX}}`).join(f.xmax.toFixed(2))
        .split(`{{${k}_YMIN}}`).join(f.ymin.toFixed(2)).split(`{{${k}_YMAX}}`).join(f.ymax.toFixed(2))
        .split(`{{${k}_SEGH}}`).join(String(f.seg / 2))     // 흑백 4칸 막대 (한 칸 = 간격/2)
        .split(`{{${k}_SEG}}`).join(String(f.seg));        // 숫자 막대 (0 · 간격 · 2×간격 m)
    }
    return out
      .split('{{SRS}}').join(`<spatialrefsys><proj4>${def}</proj4><authid>${epsg}</authid></spatialrefsys>`)
      .split('{{TITLE}}').join(xmlEsc(project.name))
      .split('{{XMIN}}').join((cx - half).toFixed(2)).split('{{XMAX}}').join((cx + half).toFixed(2))
      .split('{{YMIN}}').join((cy - half).toFixed(2)).split('{{YMAX}}').join((cy + half).toFixed(2));
  }

  /* GIS/ArcMap_사용법.txt (기획서 5.3) */
  function guideText(epsg, no) {
    const crsName = ESRI_NAME[epsg] || epsg;
    return [
      '현장조사 결과를 GIS에 올리는 방법',
      '==================================',
      '',
      '■ 파일',
      '  GIS 폴더의 지점.csv·사진방향.csv·방재시설.csv·탐문.csv = ArcMap 10.1용(CP949, 한글 안 깨짐)',
      '  UTF-8 폴더 = 같은 내용의 UTF-8판 (QGIS·엑셀·다른 프로그램용)',
      `  좌표계: ${epsg} (ArcMap 이름 "${crsName}"), X = 동향, Y = 북향(m)`,
      '  ※ ZIP을 먼저 압축 해제한 뒤 쓰세요. ZIP 안에서 바로 열면 ArcMap·QGIS가 파일을 못 찾습니다.',
      '',
      '■ ArcMap 10.1',
      '1. 지점 올리기',
      '   ① File → Add Data → Add XY Data',
      '   ② Choose a table: 압축 푼 GIS 폴더의 지점.csv',
      '   ③ X Field: X,  Y Field: Y',
      `   ④ Edit… → Import… → 같은 폴더의 좌표계_EPSG${no}.prj 선택`,
      `      (목록에서 고르려면 Projected Coordinate Systems → National Grids → Asia → ${crsName})`,
      '   ⑤ OK. "Object-ID 필드가 없다"는 안내가 나오면 OK.',
      '   ⑥ 레이어 우클릭 → Data → Export Data → shapefile로 저장해 두면 편집·재사용이 쉽습니다.',
      '      ※ 좌표 대신 경위도로 올리려면 X Field: LON, Y Field: LAT, 좌표계: Geographic → World → WGS 1984',
      '',
      '2. 지점 심볼과 번호',
      '   - Symbology: 주황 원(Circle), 크기 14~16',
      '   - Labels: Label Field = NO, Placement Properties → "Place label on top of the point"(가운데), 흰 글자',
      '',
      '3. 사진방향 화살표',
      '   - 사진방향.csv를 1번처럼 올립니다(한 지점에 사진이 여러 장이면 같은 자리에 여러 줄).',
      '   - Symbology → Categories → Value Field: REP → 1 = 대표사진(빨강 화살표), 0 = 나머지(파랑 화살표)',
      '     화살표는 위(북쪽)를 가리키는 모양을 고르세요. 예: ESRI Arrowheads 글꼴의 위쪽 화살표',
      '   - Symbology → Advanced → Rotation:',
      '       Rotate points by angle in field = AZI',
      '       Rotation Style = Geographic   ★ 반드시 Geographic(진북 기준 시계방향).',
      '                                     기본값 Arithmetic은 반시계방향이라 화살표가 엉뚱하게 돌아갑니다.',
      '   - 화살표가 번호 원과 겹치면 심볼 편집에서 Y Offset을 원 반지름만큼(예: 10pt) 주어 원 바깥으로 빼세요.',
      '   - AZI가 빈 줄은 방위각을 기록하지 못한 사진입니다(화살표 없음).',
      '',
      '4. 방재시설·탐문',
      '   - 같은 방법으로 올립니다. 방재시설 라벨 식(Expression): [NO] & " " & [TYPE_KR]',
      '   - 탐문 NAME은 가린 이름(김○○)입니다.',
      '',
      '5. 심볼 다시 쓰기',
      '   - 한 번 맞춘 레이어는 우클릭 → Save As Layer File(.lyr)로 저장합니다.',
      '   - 다음 과업: .lyr를 Add Data로 올리고 Properties → Source → Set Data Source에서 새 파일로 바꿉니다.',
      '',
      '6. 사업지구 경계',
      '   - ArcMap 10.1은 GeoJSON을 바로 못 읽습니다. 원래 CAD 구역계(DWG/DXF)를 올리세요.',
      '',
      '■ QGIS (3.x 이상)',
      '   - 압축 푼 GIS/QGIS 폴더의 현장조사.qgs를 더블클릭하면',
      '     지점(주황 원·번호), 사진방향 화살표(AZI 회전, 대표=빨강), 방재시설, 탐문, 사업지구 경계(빨간 점선),',
      '     배경지도(OpenStreetMap, 인터넷 필요)가 설정된 채로 열립니다. (QGIS 화면에는 모두 겹쳐 보이고, 삽도에는 따로 나옴)',
      `   - 프로젝트 좌표계는 ${epsg}, GeoJSON 파일은 WGS84 경위도입니다(QGIS가 자동 변환).`,
      '   - QGIS 폴더의 파일들은 같은 폴더에 함께 두어야 합니다(프로젝트가 상대 경로로 찾음).',
      '',
      '■ QGIS 삽도 (16 × 23 cm, 200 dpi)',
      '   - 프로젝트 → 조판 관리자(또는 조판 메뉴)에 방재시설위치도·탐문조사위치도·사진촬영위치도가 들어 있습니다.',
      '   - 각 삽도에는 사업지구 경계와 그 그림의 위치만 나옵니다(번호 원). 방위표·축척 막대·범례도 들어 있습니다.',
      '   - 수치지도·유역경계 등 직접 올린 레이어는 세 삽도에 모두 나옵니다. 배경지도를 안 쓰면 OpenStreetMap을 끄세요.',
      '   - 지도 범위와 축척은 깔끔한 값(1:1,200 등)으로 미리 맞춰 두었습니다. 조판에서 지도를 선택해 축척만 바꾸면 됩니다.',
      '   - 내보내기: 조판 창 → 레이아웃 → 이미지로 내보내기(해상도 200 dpi가 기본값).',
      '',
    ].join('\r\n');
  }

  function addSheet(wb, name, rows, widths) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = widths.map(w => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  }

  return { build, plan, safe, ymd };
})();
