/* =========================================================
 * db.js — IndexedDB 저장소
 *  - 모든 입력은 즉시 여기에 저장한다("저장" 버튼 없음).
 *  - 저장소(store) 구성
 *      projects   : 과업
 *      points     : 지점 (projectId 인덱스)
 *      photos     : 현장사진, 사진 Blob 포함 (projectId, pointId 인덱스)
 *      facilities : 방재시설, 사진 Blob 포함 (projectId, pointId 인덱스)
 *      interviews : 탐문조사 (2단계에서 사용, 미리 만들어 둠)
 * ========================================================= */
const DB = (() => {
  const NAME = 'field-survey';
  const VERSION = 1;
  let db = null;

  // DB 열기 (처음 한 번만 실제로 열고 이후에는 재사용)
  function open() {
    if (db) return Promise.resolve(db);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('projects')) d.createObjectStore('projects', { keyPath: 'id' });
        for (const s of ['points', 'photos', 'facilities', 'interviews']) {
          if (d.objectStoreNames.contains(s)) continue;
          const st = d.createObjectStore(s, { keyPath: 'id' });
          st.createIndex('projectId', 'projectId');
          if (s === 'photos' || s === 'facilities') st.createIndex('pointId', 'pointId');
        }
      };
      req.onsuccess = () => { db = req.result; resolve(db); };
      req.onerror = () => reject(req.error);
    });
  }

  // 요청 하나를 Promise로 감싸기
  function wrap(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function store(name, mode = 'readonly') {
    const d = await open();
    return d.transaction(name, mode).objectStore(name);
  }

  return {
    open,
    // 고유 ID 만들기
    newId() {
      if (crypto.randomUUID) return crypto.randomUUID();
      return Date.now().toString(36) + Math.random().toString(36).slice(2);
    },
    // 저장(새로 만들기·덮어쓰기 모두)
    async put(name, obj) {
      obj.updatedAt = Date.now();
      return wrap((await store(name, 'readwrite')).put(obj));
    },
    /* 읽고-고치고-저장하기를 한 줄로 세워서(직렬) 실행한다.
     * 여러 입력칸이 동시에 저장될 때 서로 덮어써서 값이 사라지는 것을 막는다.
     * fn(cur)은 cur를 직접 고친다. */
    update(name, id, fn) {
      this._q = (this._q || Promise.resolve()).then(async () => {
        const cur = await this.get(name, id);
        if (!cur) return null;
        await fn(cur);
        await this.put(name, cur);
        return cur;
      }).catch(e => { console.error(e); return null; });
      return this._q;
    },
    async get(name, id) { return wrap((await store(name)).get(id)); },
    async del(name, id) { return wrap((await store(name, 'readwrite')).delete(id)); },
    async all(name) { return wrap((await store(name)).getAll()); },
    // 인덱스로 찾기 (예: 어떤 지점의 사진 전부)
    async by(name, index, value) {
      return wrap((await store(name)).index(index).getAll(value));
    },
    // 과업과 그 하위 자료를 모두 삭제
    async deleteProject(projectId) {
      for (const s of ['points', 'photos', 'facilities', 'interviews']) {
        const items = await this.by(s, 'projectId', projectId);
        for (const it of items) await this.del(s, it.id);
      }
      await this.del('projects', projectId);
    },
    // 지점과 그 사진·시설을 모두 삭제
    async deletePoint(pointId) {
      for (const s of ['photos', 'facilities']) {
        const items = await this.by(s, 'pointId', pointId);
        for (const it of items) await this.del(s, it.id);
      }
      await this.del('points', pointId);
    },
  };
})();
