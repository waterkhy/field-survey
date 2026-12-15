/* =========================================================
 * model.js — 번호 매기기와 자료 묶음
 *  번호 규칙(기획서 3장)
 *   - 지점 번호: order(기록 순서) 기준으로 1, 2, 3 … 자동. 지점을 지우면 다시 매긴다.
 *   - 사진 부번호: 지점 안에서 찍은 순서대로 a, b, c …
 *   - 시설 번호: 지점 번호를 따른다. 한 지점에 여러 개면 3-1, 3-2 …
 *               내보낼 때 '연번' 옵션을 고르면 1, 2, 3 … 으로 바꾼다.
 * ========================================================= */
let FAC_CONFIG = null;   // config/facilities.json 내용

async function loadFacConfig() {
  if (FAC_CONFIG) return FAC_CONFIG;
  const r = await fetch('config/facilities.json');
  FAC_CONFIG = await r.json();
  return FAC_CONFIG;
}
function facType(code) {
  return (FAC_CONFIG.types.find(t => t.code === code)) || FAC_CONFIG.types[FAC_CONFIG.types.length - 1];
}
// 시설명 (기타는 입력한 시설명 사용)
function facName(f) {
  const t = facType(f.type);
  if (t.code === 'ETC' && f.specs && f.specs.title) return f.specs.title;
  return t.name;
}
// 규격 문자열 만들기 (format 틀에 값 채우기, 빈칸은 '-')
function facSpec(f) {
  const t = facType(f.type);
  const specs = f.specs || {};
  const hasAny = t.fields.some(fl => fl.key !== 'title' && specs[fl.key] !== undefined && specs[fl.key] !== '');
  if (!hasAny) return '';
  return (t.format || '').replace(/\{(\w+)\}/g, (_, k) => (specs[k] === undefined || specs[k] === '') ? '-' : specs[k]).trim();
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
function subLetter(i) { return i < 26 ? LETTERS[i] : LETTERS[Math.floor(i / 26) - 1] + LETTERS[i % 26]; }
function pad(n, w = 2) { return String(n).padStart(w, '0'); }

/* 과업 하나의 자료를 번호까지 매겨서 한 번에 가져오기
 * opts.withBlobs=false 이면 사진 Blob은 그대로 두되(IndexedDB가 참조만 줌) 쓰지 않는다 */
async function loadBundle(projectId) {
  await loadFacConfig();
  const project = await DB.get('projects', projectId);
  const points = (await DB.by('points', 'projectId', projectId)).sort((a, b) => a.order - b.order);
  const photos = await DB.by('photos', 'projectId', projectId);
  const facs = await DB.by('facilities', 'projectId', projectId);
  const w = points.length >= 100 ? 3 : 2;

  let serial = 0;
  points.forEach((p, i) => {
    p.no = i + 1;
    p.noStr = pad(p.no, w);
    p.photos = photos.filter(ph => ph.pointId === p.id).sort((a, b) => a.order - b.order);
    p.photos.forEach((ph, j) => { ph.sub = subLetter(j); ph.label = `${p.no}-${ph.sub}`; });
    p.rep = p.photos.find(ph => ph.rep) || null;
    p.facs = facs.filter(f => f.pointId === p.id).sort((a, b) => a.order - b.order);
    p.facs.forEach((f, j) => {
      serial++;
      f.serial = serial;
      f.noPoint = p.facs.length > 1 ? `${p.no}-${j + 1}` : `${p.no}`;
      f.noPointFile = p.facs.length > 1 ? `${p.noStr}-${j + 1}` : p.noStr;
      f.point = p;
    });
  });
  // 탐문: 기록 순서대로 1, 2, 3 …
  const interviews = (await DB.by('interviews', 'projectId', projectId)).sort((a, b) => a.order - b.order);
  interviews.forEach((iv, i) => { iv.no = i + 1; iv.noStr = pad(iv.no, interviews.length >= 100 ? 3 : 2); });
  return { project, points, photos, facs, interviews, width: w };
}

/* 성명 가리기: 성만 남기고 '○○' (예: 김철수 → 김○○, 김 → 김○○)
 * 내보내는 모든 파일에는 이 이름만 쓴다. 실명(realName)은 휴대폰 안에만 둔다. */
function maskName(surname) {
  const s = String(surname || '').trim();
  if (!s) return '○○○';
  // 두 글자 성(남궁, 황보, 제갈, 선우, 독고, 사공 등)은 앞 두 글자 유지
  const two = ['남궁', '황보', '제갈', '선우', '독고', '사공', '서문', '동방', '어금', '망절'];
  const head = two.includes(s.slice(0, 2)) ? s.slice(0, 2) : s[0];
  return head + '○○';
}

/* 방재시설 조사결과 3항목(가이드북: 상태·작동·운영 및 관리). 작동·운영이 비어 있으면 상태 값을 쓴다 */
function facConds(f) {
  return { cond: f.cond || '', work: f.condWork || f.cond || '', mgmt: f.condMgmt || f.cond || '' };
}

/* 탐문 '피해 없음' 기본 문구 */
const NO_DAMAGE_OPINION = '과거 집중호우로 인한 피해가 발생한 적이 없었음.';
const DAMAGE_KEYS = ['dmgYear', 'dmgPlace', 'dmgCause', 'dmgHuman', 'dmgHouse', 'dmgFarm', 'dmgPublic', 'dmgEtc', 'dmgRange', 'recovery'];
