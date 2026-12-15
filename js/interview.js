/* =========================================================
 * interview.js — 지역주민 탐문조사
 *
 *  화면 구성은 「재해영향평가등의 협의 실무지침」 <표 Ⅲ-3-2> 지역주민 탐문조사 양식 순서를 따른다.
 *    면담 주민: 성명, 연령, 거주년수 / 면담 장소 / 면담 일시
 *    면담 내용: 피해발생년도, 피해발생위치, 피해원인,
 *              피해상황(인명피해, 가옥, 농경지, 공공시설물, 기타), 재해발생범위,
 *              복구현황, 검토 의견
 *  지침 해설: 계획대상지 인근 거주년수 10년 이상 주민 3명 이상 → 내보내기 화면에서 확인해 준다.
 *  성명은 성만 받아도 된다. 내보내는 파일에는 항상 '김○○'처럼 가린 이름만 넣고,
 *  실명(선택 입력)은 휴대폰 안에만 남긴다.
 *
 *  주소(#)
 *    #/p/{과업}/iv   탐문 목록
 *    #/iv/{탐문}     탐문 입력
 * ========================================================= */

// 탐문 목록
async function renderInterviews(pid) {
  const { project, interviews } = await loadBundle(pid);
  if (!project) { location.hash = '#/'; return; }
  Geo.start();
  const ok10 = interviews.filter(iv => Number(iv.years) >= 10).length;
  view.innerHTML = `
    <header class="topbar"><button onclick="location.hash='#/p/${pid}'">←</button><h1>탐문조사 (${interviews.length})</h1></header>
    <div class="pad stack">
      <button class="btn orange block" id="bNew" style="min-height:72px;font-size:22px">＋ 새 탐문 (현재 위치 기록)</button>
      ${interviews.length < 3 || ok10 < 3 ? `<div class="warnbox">지침: 거주 10년 이상 주민 3명 이상 (현재 ${interviews.length}명, 10년 이상 ${ok10}명)</div>` : ''}
    </div>
    <div>
      ${interviews.map(iv => `
        <a class="list-item" href="#/iv/${iv.id}">
          ${iv.thumb ? `<img src="${urlOf(iv.thumb)}" alt="">` : '<div class="noimg"></div>'}
          <span class="num" style="background:#1565c0">${iv.no}</span>
          <div style="flex:1"><b>${esc(maskName(iv.surname))}</b> ${iv.age ? esc(iv.age) + '세' : ''} ${iv.years ? '· 거주 ' + esc(iv.years) + '년' : ''}
            <div class="muted">${esc(iv.place || '')} · ${fmtTime(iv.time)} · ${iv.noDamage ? '피해 없음' : (iv.dmgYear ? '피해 ' + esc(iv.dmgYear) : '피해 내용 미입력')}</div></div>
        </a>`).join('')}
    </div>`;
  $('#bNew').onclick = async () => {
    const iv = await createInterview(project);
    location.hash = '#/iv/' + iv.id;
  };
}

async function createInterview(project) {
  const list = await DB.by('interviews', 'projectId', project.id);
  const f = Geo.fix;
  const iv = {
    id: DB.newId(), projectId: project.id,
    order: list.reduce((m, x) => Math.max(m, x.order), 0) + 1,
    lat: f ? f.lat : null, lng: f ? f.lng : null, acc: f ? f.acc : null,
    time: Date.now(),
    surname: '', realName: '', gender: '', age: '', years: '', place: Settings.get('lastIvPlace', ''),
    dmgYear: '', dmgPlace: '', dmgCause: '', dmgHuman: '', dmgHouse: '', dmgFarm: '', dmgPublic: '', dmgEtc: '',
    dmgRange: '', recovery: '', opinion: '', noDamage: false,
    photo: null, thumb: null,
  };
  await DB.put('interviews', iv);
  await touchProject(project.id);
  toast(f ? `탐문 위치 기록 (±${Math.round(f.acc)}m)` : 'GPS 위치 없이 만들었습니다. 입력 화면에서 다시 기록할 수 있습니다');
  return iv;
}

// 탐문 입력 (지침 표 순서)
async function renderInterview(id) {
  const iv = await DB.get('interviews', id);
  if (!iv) { history.back(); return; }
  const bundle = await loadBundle(iv.projectId);
  const me = bundle.interviews.find(x => x.id === id);
  const back = `#/p/${iv.projectId}/iv`;

  const txt = (key, label, ph = '', type = 'text') =>
    `<label class="f">${label}</label><input type="${type}" ${type === 'number' ? 'inputmode="numeric"' : ''} data-k="${key}" value="${esc(iv[key] ?? '')}" placeholder="${esc(ph)}">`;
  const area = (key, label, ph = '') =>
    `<label class="f">${label}</label><textarea data-k="${key}" placeholder="${esc(ph)}" style="min-height:60px">${esc(iv[key] ?? '')}</textarea>`;

  view.innerHTML = `
    <header class="topbar"><button onclick="location.hash='${back}'">←</button>
      <span class="num" style="background:#1565c0">${me.no}</span><h1>탐문 ${me.no}</h1></header>
    <div class="pad">
      <h3>면담 주민</h3>
      <div class="grid2">
        <div>${txt('surname', '성 <small>(성만 입력해도 됨)</small>', '김')}</div>
        <div><label class="f">내보낼 이름</label><div class="bigacc" style="font-size:28px;text-align:left" id="masked">${esc(maskName(iv.surname))}</div></div>
      </div>
      ${txt('realName', '실명 <small>(선택, 휴대폰에만 저장·내보내지 않음)</small>')}
      <label class="f">성별</label>
      <div class="seg" id="gender">${['남', '여'].map(g => `<button type="button" data-v="${g}" class="${iv.gender === g ? 'on' : ''}">${g}</button>`).join('')}</div>
      <div class="grid2">
        <div>${txt('age', '연령(세)', '65', 'number')}</div>
        <div>${txt('years', '거주년수(년)', '30', 'number')}</div>
      </div>
      <div id="yearsWarn"></div>
      ${txt('place', '면담 장소 <small>(주소, 리 단위)</small>', '○○면 ○○리')}
      <div class="muted" style="margin-top:6px">면담 일시: ${fmtDateTime(iv.time)} · 위치: ${iv.lat != null ? `±${Math.round(iv.acc)}m` : '<b style="color:#d00000">없음</b>'}
        <button class="btn" id="bLoc" style="min-height:40px;font-size:15px;margin-left:6px">현재 위치로 다시 기록</button></div>

      <h3 style="margin-top:22px">면담 내용</h3>
      <button class="btn primary block" id="bNoDmg" style="min-height:64px">피해 없음 (모두 '-'로 채우기)</button>
      ${txt('dmgYear', '피해발생년도', '예: 2020년 8월')}
      ${txt('dmgPlace', '피해발생위치', '예: ○○리 마을회관 앞 도로')}
      ${txt('dmgCause', '피해원인', '예: 집중호우로 배수로 월류')}
      <label class="f">피해상황</label>
      <div class="grid2">
        <div>${txt('dmgHuman', '인명피해')}</div>
        <div>${txt('dmgHouse', '가옥')}</div>
        <div>${txt('dmgFarm', '농경지')}</div>
        <div>${txt('dmgPublic', '공공시설물')}</div>
      </div>
      ${txt('dmgEtc', '기타')}
      ${txt('dmgRange', '재해발생범위')}
      ${area('recovery', '복구현황')}
      ${area('opinion', '검토 의견 <small>(결론)</small>')}

      <h3 style="margin-top:22px">사진 <small>(1장)</small></h3>
      <div class="row">
        <button class="btn orange" id="bCam">📷 촬영</button>
        <button class="btn" id="bNative">카메라앱</button>
        <button class="btn" id="bGal">갤러리</button>
      </div>
      ${iv.photo ? `<img class="bigphoto" style="margin-top:10px;max-height:40vh" src="${urlOf(iv.photo)}" alt="">` : '<p class="muted">사진이 없습니다.</p>'}

      <div style="height:20px"></div>
      <button class="btn danger block" id="bDel">탐문 삭제</button>
      <div class="footer-space"></div>
    </div>`;

  const save = patch => DB.update('interviews', id, cur => Object.assign(cur, patch));
  const showYears = () => {
    const y = view.querySelector('[data-k=years]').value;
    $('#yearsWarn').innerHTML = (y !== '' && Number(y) < 10) ? '<div class="warnbox">지침: 거주년수 10년 이상 주민을 대상으로 합니다.</div>' : '';
  };
  showYears();

  view.querySelectorAll('[data-k]').forEach(el => el.addEventListener('input', debounce(() => {
    const k = el.dataset.k;
    const patch = { [k]: el.value };
    if (DAMAGE_KEYS.includes(k) && el.value !== '-') patch.noDamage = false;
    if (k === 'place') Settings.set('lastIvPlace', el.value);
    save(patch);
  })));
  view.querySelector('[data-k=surname]').addEventListener('input', e => { $('#masked').textContent = maskName(e.target.value); });
  view.querySelector('[data-k=years]').addEventListener('input', showYears);
  view.querySelectorAll('#gender button').forEach(b => b.onclick = () => {
    const was = b.classList.contains('on');
    view.querySelectorAll('#gender button').forEach(x => x.classList.remove('on'));
    if (!was) b.classList.add('on');
    save({ gender: was ? '' : b.dataset.v });
  });

  // '피해 없음': 피해항목 모두 '-', 검토 의견에 기본 문구 (수정 가능)
  $('#bNoDmg').onclick = async () => {
    const filled = DAMAGE_KEYS.some(k => iv[k] && iv[k] !== '-');
    if (filled && !confirm('입력한 피해 내용을 모두 "-"로 바꿀까요?')) return;
    const patch = { noDamage: true };
    DAMAGE_KEYS.forEach(k => { patch[k] = '-'; });
    const op = view.querySelector('[data-k=opinion]').value.trim();
    if (!op || op === '-') patch.opinion = NO_DAMAGE_OPINION;
    await save(patch);
    route();
  };
  $('#bLoc').onclick = async () => {
    const f = Geo.fix;
    if (!f) { toast('GPS 위치가 아직 없습니다'); return; }
    await save({ lat: f.lat, lng: f.lng, acc: f.acc });
    toast(`위치 다시 기록 (±${Math.round(f.acc)}m)`); route();
  };

  const setPhoto = async blob => {
    blob = await normalizePhoto(blob);
    const { thumb } = await makeThumb(blob);
    await save({ photo: blob, thumb });
    route();
  };
  $('#bCam').onclick = () => Cam.open({ project: bundle.project, mode: 'single', onShot: setPhoto, label: `탐문 ${me.no}` });
  $('#bNative').onclick = () => pickFile('#fileCapture', setPhoto);
  $('#bGal').onclick = () => pickFile('#fileGallery', setPhoto);
  $('#bDel').onclick = async () => {
    if (!confirm(`탐문 ${me.no}(${maskName(iv.surname)})을 삭제할까요? 뒤 번호는 하나씩 당겨집니다.`)) return;
    await DB.del('interviews', id); location.hash = back;
  };
}

function fmtDateTime(t) {
  if (!t) return '';
  const d = new Date(t);
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
