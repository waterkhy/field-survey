/* =========================================================
 * import.js — 백업 불러오기
 *
 *  내보내기로 만든 ZIP(백업_원본.json + 사진)이나 JSON 하나를 읽어
 *  새 과업으로 만든다. 폰을 바꾸거나 다른 폰에서 이어서 작업할 때 쓴다.
 *   - 모든 ID를 새로 만들어서, 같은 폰에 이미 있는 과업과 섞이지 않게 한다.
 *   - 같은 과업(원래 ID가 같은 과업)이 이미 있으면 이름 뒤에 "(불러옴)"을 붙인다.
 *   - 사진은 ZIP 안의 파일 경로(file, photoFile)로 찾는다.
 *     내보낼 때 "전체 사진 포함"을 껐으면 대표사진 외 사진은 ZIP에 없어서 빠진다.
 *   - 탐문 실명은 내보내기 파일에 들어 있지 않으므로 불러온 뒤에도 비어 있다.
 * ========================================================= */
const Importer = (() => {

  async function importFile(file, onProgress = () => {}) {
    let data, zip = null;
    if (/\.json$/i.test(file.name) || file.type === 'application/json') {
      data = JSON.parse(await file.text());
    } else {
      onProgress('ZIP 여는 중');
      zip = await JSZip.loadAsync(file);
      const entry = zip.file(/백업_원본\.json$/)[0];
      if (!entry) throw new Error('ZIP 안에 백업_원본.json이 없습니다. 이 앱에서 내보낸 ZIP인지 확인하세요.');
      data = JSON.parse(await entry.async('string'));
      // ZIP을 폴더째 다시 압축한 경우 등: 백업 JSON 위치를 기준으로 경로를 맞춘다
      zip._base = entry.name.slice(0, entry.name.length - '백업_원본.json'.length);
    }
    if (data.app !== 'field-survey' || !data.project) throw new Error('이 앱의 백업 파일이 아닙니다.');

    // ZIP 안 사진 읽기 (없으면 null)
    async function blobOf(path) {
      if (!zip || !path) return null;
      const e = zip.file(zip._base + path);
      if (!e) return null;
      const b = await e.async('blob');
      return new Blob([b], { type: /\.png$/i.test(path) ? 'image/png' : 'image/jpeg' });
    }

    const existing = await DB.all('projects');
    const newId = new Map();                         // 옛 ID → 새 ID
    const idOf = old => { if (!newId.has(old)) newId.set(old, DB.newId()); return newId.get(old); };

    // ---- 과업 ----
    const pj = { ...data.project, id: idOf(data.project.id), importedAt: Date.now(), importedFrom: data.project.id };
    const dup = existing.some(p => p.id === data.project.id || p.importedFrom === data.project.id);
    if (dup) pj.name = `${pj.name} (불러옴)`;
    const projectId = pj.id;
    const count = { points: 0, photos: 0, facs: 0, interviews: 0, missing: 0 };

    try {
      // ---- 지점 ----
      for (const p of data.points || []) {
        await DB.put('points', { ...p, id: idOf(p.id), projectId });
        count.points++;
      }
      // ---- 사진 ----
      const photos = data.photos || [];
      for (let i = 0; i < photos.length; i++) {
        const ph = photos[i];
        onProgress(`사진 ${i + 1}/${photos.length}`);
        const blob = await blobOf(ph.file);
        if (!blob) { count.missing++; continue; }
        const { thumb, w, h } = await makeThumb(blob);
        const rec = { ...ph, id: idOf(ph.id), projectId, pointId: idOf(ph.pointId), blob, thumb, w, h };
        delete rec.file; delete rec.sub;
        await DB.put('photos', rec);
        count.photos++;
      }
      // ---- 방재시설 ----
      for (const f of data.facilities || []) {
        const blob = await blobOf(f.photoFile);
        if (f.photoFile && !blob) count.missing++;
        const rec = { ...f, id: idOf(f.id), projectId, pointId: idOf(f.pointId), photo: blob, thumb: blob ? (await makeThumb(blob)).thumb : null };
        delete rec.photoFile;
        await DB.put('facilities', rec);
        count.facs++;
      }
      // ---- 탐문 ----
      for (const iv of data.interviews || []) {
        const blob = await blobOf(iv.photoFile);
        if (iv.photoFile && !blob) count.missing++;
        const rec = { realName: '', ...iv, id: idOf(iv.id), projectId, photo: blob, thumb: blob ? (await makeThumb(blob)).thumb : null };
        delete rec.photoFile;
        await DB.put('interviews', rec);
        count.interviews++;
      }
      // 과업은 마지막에 저장: 중간에 실패하면 과업 목록에 반쪽짜리가 보이지 않게
      await DB.put('projects', pj);
    } catch (e) {
      await DB.deleteProject(projectId).catch(() => {});   // 실패하면 들어간 것 지우기
      throw e;
    }
    return { id: projectId, name: pj.name, ...count };
  }

  return { importFile };
})();
