/* =========================================================
 * export.js — ZIP 내보내기 (사무실 작업용)
 *
 *  과업명_현장조사_YYYYMMDD.zip
 *   ├─ 2장_현장사진/대표/01.jpg …      (지점당 대표 1장, 사진대지용)
 *   ├─ 2장_현장사진/전체/01_a.jpg …
 *   ├─ 3장_방재시설/01_우수집수정.jpg …
 *   ├─ 현장조사_정리.xlsx               (현장사진목록, 방재시설목록, 좌표)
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
    const { points, facs } = bundle;
    const files = { rep: [], all: [], fac: [] };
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
    return files;
  }

  async function build(projectId, opts, onProgress = () => {}) {
    const bundle = await loadBundle(projectId);
    const { project, points } = bundle;
    const epsg = project.epsg || 'EPSG:5187';
    const decl = project.declination || 0;
    const files = plan(bundle, opts);
    const zip = new JSZip();
    const xy = (lat, lng) => (lat == null ? { x: null, y: null } : Geo.toXY(lat, lng, epsg));

    // ---- 사진 파일 (JPEG는 이미 압축돼 있으므로 STORE로 빠르게) ----
    // 설정한 사진 크기보다 큰 사진(예전에 원본으로 찍은 것)은 줄여서 넣는다. 같은 사진은 한 번만 줄인다.
    const all = [...files.rep, ...files.all, ...files.fac];
    const shrunk = new Map();
    for (let i = 0; i < all.length; i++) {
      const f = all[i];
      const src = f.photo ? f.photo.blob : f.fac.photo;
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
    const fcRows = [['NO', 'TYPE', 'TYPE_KR', 'X', 'Y', 'LON', 'LAT', 'COND', 'AREA', 'SPEC']];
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
        fcRows.push([f.no, t.code, facName(f), r2(c.x), r2(c.y), r7(p.lng), r7(p.lat), f.cond || '', f.area || '', facSpec(f)]);
      }
    }
    zip.file('GIS/지점.csv', csv(ptRows));
    zip.file('GIS/사진방향.csv', csv(phRows));
    zip.file('GIS/방재시설.csv', csv(fcRows));
    zip.file('GIS/좌표계.txt',
      `출력 좌표계: ${Geo.CRS[epsg] ? Geo.CRS[epsg].label : epsg}\r\n` +
      `X = 동향(Easting), Y = 북향(Northing), 단위 m\r\n` +
      `LON/LAT = WGS84 경위도\r\n` +
      `AZI = 촬영 방위각(진북 기준 시계방향, 자편각 ${decl}° 적용)\r\n` +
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

    const s2 = [['번호', '시설명', '규격', '재질', '관리상태', '문제유형', '위치구분', '관련법령', '비고', '사진 파일명', '캡션(시설)', '캡션(관리상태)']];
    for (const p of points) for (const f of p.facs) {
      const fp = files.fac.find(x => x.fac === f);
      s2.push([f.no, facName(f), facSpec(f), f.material || '', f.cond || '', (f.problems || []).join(', '), f.area || '',
        f.law || '', f.note || '', fp ? fp.path.split('/').pop() : '', `(${f.no}) ${facName(f)}`, `관리상태 : ${f.cond || ''}`]);
    }
    addSheet(wb, '방재시설목록', s2, [6, 14, 18, 10, 8, 18, 10, 24, 20, 22, 20, 16]);

    const s3 = [['구분', '번호', '이름', `X (${epsg})`, 'Y', '경도', '위도', 'GPS정확도(m)', '기록시각', '위치보정']];
    for (const p of points) {
      const c = xy(p.lat, p.lng);
      s3.push(['지점', p.no, '', r2(c.x), r2(c.y), r7(p.lng), r7(p.lat), r0(p.acc), timeStr(p.time), p.adjusted ? '보정' : '']);
    }
    for (const p of points) for (const f of p.facs) {
      const c = xy(p.lat, p.lng);
      s3.push(['방재시설', f.no, facName(f), r2(c.x), r2(c.y), r7(p.lng), r7(p.lat), r0(p.acc), timeStr(p.time), '']);
    }
    addSheet(wb, '좌표', s3, [8, 6, 14, 14, 14, 12, 12, 12, 20, 8]);
    zip.file('현장조사_정리.xlsx', XLSX.write(wb, { bookType: 'xlsx', type: 'array' }));

    // ---- 백업 JSON (사진은 ZIP 안 파일 경로로 연결) ----
    const strip = (o, omit) => { const c = { ...o }; omit.forEach(k => delete c[k]); return c; };
    const backup = {
      app: 'field-survey', format: 1, exportedAt: new Date().toISOString(),
      project,
      points: points.map(p => strip(p, ['photos', 'facs', 'rep', 'no', 'noStr'])),
      photos: points.flatMap(p => p.photos.map(ph => ({
        ...strip(ph, ['blob', 'thumb', 'label']),
        file: allPathOf.get(ph.id) || (repPathOf.get(p.id) && (p.rep || p.photos[0]).id === ph.id ? repPathOf.get(p.id) : null),
      }))),
      facilities: points.flatMap(p => p.facs.map(f => ({
        ...strip(f, ['photo', 'thumb', 'point']),
        photoFile: (files.fac.find(x => x.fac === f) || {}).path || null,
      }))),
      interviews: [],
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
