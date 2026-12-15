/* =========================================================
 * export.js — ZIP 내보내기 (사무실 작업용)
 *
 *  과업명_현장조사_YYYYMMDD.zip
 *   ├─ 2장_현장사진/대표/01.jpg …      (지점당 대표 1장, 사진대지용)
 *   ├─ 2장_현장사진/전체/01_a.jpg …
 *   ├─ 3장_방재시설/01_우수집수정.jpg …
 *   ├─ 3장_탐문조사/탐문_01.jpg …
 *   ├─ 현장조사_정리.xlsx               (현장사진목록, 방재시설목록, 방재시설집계(3-27), 탐문조사(3-20), 좌표)
 *   ├─ GIS/지점.csv, 사진방향.csv, 방재시설.csv  (UTF-8, BOM 포함)
 *   └─ 백업_원본.json                  (앱으로 다시 불러오기용, 2단계에서 불러오기 구현)
 *
 *  사진은 설정의 '사진 크기'(기본 긴 변 1920px)보다 크면 줄여서 넣는다.
 *  ※ 1단계 범위: CSV는 UTF-8. CP949(ArcMap 10.1용)·GeoJSON·사용법 파일은 3단계.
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
  function csv(rows) { return '﻿' + rows.map(csvRow).join('\r\n') + '\r\n'; }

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
    zip.file('GIS/지점.csv', csv(ptRows));
    zip.file('GIS/사진방향.csv', csv(phRows));
    zip.file('GIS/방재시설.csv', csv(fcRows));
    // 탐문 (성명은 가린 이름만)
    const ivPathOf = new Map(files.iv.map(f => [f.iv.id, f.path]));
    const ivRows = [['NO', 'X', 'Y', 'LON', 'LAT', 'ACC', 'NAME', 'SEX', 'AGE', 'YEARS', 'PLACE', 'DMG', 'FILE']];
    for (const iv of interviews) {
      const c = xy(iv.lat, iv.lng);
      ivRows.push([iv.no, r2(c.x), r2(c.y), r7(iv.lng), r7(iv.lat), r0(iv.acc), maskName(iv.surname), iv.gender || '',
        iv.age || '', iv.years || '', iv.place || '', iv.noDamage ? 0 : 1, ivPathOf.get(iv.id) || '']);
    }
    zip.file('GIS/탐문.csv', csv(ivRows));
    zip.file('GIS/좌표계.txt',
      `출력 좌표계: ${Geo.CRS[epsg] ? Geo.CRS[epsg].label : epsg}\r\n` +
      `X = 동향(Easting), Y = 북향(Northing), 단위 m\r\n` +
      `LON/LAT = WGS84 경위도\r\n` +
      `AZI = 촬영 방위각(진북 기준 시계방향, 자편각 ${decl}° 적용)\r\n` +
      `COND/WORK/MGMT = 방재시설 상태/작동/운영 및 관리\r\n` +
      `DMG = 탐문 피해 여부 (1 있음, 0 없음), NAME = 가린 이름\r\n` +
      `SRC = 방위각 출처 (auto: 앱 카메라 자동, record: 방향기록 후 기본카메라, manual: 수동 수정)\r\n` +
      `CSV 인코딩: UTF-8(BOM). ArcMap 10.1용 CP949 버전은 3단계에서 추가 예정.\r\n`);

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

  function addSheet(wb, name, rows, widths) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = widths.map(w => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  }

  return { build, plan, safe, ymd };
})();
