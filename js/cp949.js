/* =========================================================
 * cp949.js — 문자열을 CP949(EUC-KR 확장, 한국어 윈도우 ANSI)로 바꾸기
 *
 *  ArcMap 10.1은 UTF-8 CSV의 한글을 깨뜨리므로, CP949로 저장한 CSV를 기본으로 넣는다.
 *  브라우저에는 CP949 '인코더'가 없지만 '디코더'(TextDecoder('euc-kr'))는 있다.
 *  그래서 처음 한 번 2바이트 코드 전체를 디코딩해 거꾸로 된 표(글자 → 코드)를 만든다.
 *  (WHATWG 표준의 euc-kr 디코더는 윈도우 CP949와 같은 표를 쓴다. 한글 11,172자 모두 포함)
 *  표에 없는 글자(이모지 등)는 '?'로 바꾼다.
 * ========================================================= */
const CP949 = (() => {
  let table = null;   // Map: 글자 → 2바이트 코드

  function build() {
    table = new Map();
    const dec = new TextDecoder('euc-kr');
    const b = new Uint8Array(2);
    for (let lead = 0x81; lead <= 0xFE; lead++) {
      for (let trail = 0x41; trail <= 0xFE; trail++) {
        b[0] = lead; b[1] = trail;
        const s = dec.decode(b);
        // 정상 글자 한 개로 풀린 것만 (잘못된 코드는 '\uFFFD' 또는 두 글자로 풀림)
        if (s.length === 1 && s !== '\uFFFD' && !table.has(s)) table.set(s, (lead << 8) | trail);
      }
    }
  }

  // 문자열 → Uint8Array (CP949)
  function encode(str) {
    if (!table) build();
    const out = [];
    let unknown = 0;
    for (const ch of String(str)) {
      const c = ch.codePointAt(0);
      if (c < 0x80) { out.push(c); continue; }
      const code = table.get(ch);
      if (code == null) { out.push(0x3F); unknown++; continue; }   // '?'
      out.push(code >> 8, code & 0xFF);
    }
    const bytes = new Uint8Array(out);
    bytes.unknown = unknown;
    return bytes;
  }

  return { encode };
})();
