/* =========================================================
 * camera.js — 앱 안 카메라와 이미지 처리
 *  - getUserMedia로 후면 카메라 미리보기를 띄운다.
 *  - 촬영: ImageCapture.takePhoto()로 원본 해상도를 받고,
 *          안 되면 미리보기 화면을 캔버스로 캡처한다.
 *  - 휴대폰 실제 자세(가로/세로)에 맞게 사진을 돌리고, EXIF 회전 태그를 픽셀에 반영한다.
 *  - 썸네일(작은 사진)을 만들어 목록 화면을 가볍게 한다.
 * ========================================================= */
const Camera = (() => {
  let stream = null, track = null, capturer = null, video = null;

  async function open(videoEl) {
    video = videoEl;
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
    });
    track = stream.getVideoTracks()[0];
    capturer = ('ImageCapture' in window) ? new ImageCapture(track) : null;
    video.srcObject = stream;
    await video.play().catch(() => {});
  }

  function close() {
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = track = capturer = null;
    if (video) video.srcObject = null;
  }

  // 미리보기 화면을 캔버스로 캡처
  async function grabFrame() {
    const w = video.videoWidth, h = video.videoHeight;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(video, 0, 0, w, h);
    return canvasToBlob(c, 0.92);
  }

  /* 사진 촬영. mode: 'hi'(원본, takePhoto) | 'screen'(화면캡처)
   * rot: 셔터 순간의 휴대폰 자세로 구한 회전각(시계방향 0/90/180/270, Compass.photoRotation())
   *      화면 자동회전이 꺼진 갤럭시에서 가로로 들고 찍으면 사진이 세로로 눕는 문제를 바로잡는다. */
  async function shoot(mode = 'hi', rot = 0) {
    if (mode === 'hi' && capturer && capturer.takePhoto) {
      try {
        const blob = await capturer.takePhoto();
        return { blob: await normalizePhoto(blob, rot), method: 'takePhoto', rot };
      } catch (e) {
        console.warn('takePhoto 실패 → 화면 캡처로 대체', e);
      }
    }
    return { blob: await normalizePhoto(await grabFrame(), rot), method: 'canvas', rot };
  }

  return { open, close, shoot, get active() { return !!stream; } };
})();

/* ---------- 이미지 도우미 ---------- */
function canvasToBlob(canvas, q = 0.9) {
  return new Promise(res => canvas.toBlob(res, 'image/jpeg', q));
}

// 사진을 deg(90, 180, 270)만큼 시계방향으로 돌린 새 JPEG
async function rotateBlob(blob, deg) {
  const bmp = await createImageBitmap(blob);
  const swap = deg % 180 !== 0;
  const c = document.createElement('canvas');
  c.width = swap ? bmp.height : bmp.width;
  c.height = swap ? bmp.width : bmp.height;
  const g = c.getContext('2d');
  g.translate(c.width / 2, c.height / 2);
  g.rotate(deg * Math.PI / 180);
  g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
  bmp.close && bmp.close();
  return canvasToBlob(c, 0.92);
}

/* JPEG의 EXIF 회전 태그(1~8) 읽기. 없으면 1 */
async function exifOrientation(blob) {
  try {
    const v = new DataView(await blob.slice(0, 128 * 1024).arrayBuffer());
    if (v.getUint16(0) !== 0xFFD8) return 1;
    let o = 2;
    while (o + 4 < v.byteLength) {
      const marker = v.getUint16(o), len = v.getUint16(o + 2);
      if (marker === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) {      // 'Exif'
        const t = o + 10, le = v.getUint16(t) === 0x4949;
        const ifd = t + v.getUint32(t + 4, le), n = v.getUint16(ifd, le);
        for (let i = 0; i < n; i++) {
          const e = ifd + 2 + i * 12;
          if (v.getUint16(e, le) === 0x0112) return v.getUint16(e + 8, le);
        }
        return 1;
      }
      if ((marker & 0xFF00) !== 0xFF00) break;
      o += 2 + len;
    }
  } catch (e) { /* 무시 */ }
  return 1;
}

/* 사진을 '실제 픽셀이 똑바로 선' JPEG로 만든다.
 *  - EXIF 회전 태그에만 의존하면 한글(HWP) 등 일부 프로그램에서 사진이 눕는다.
 *  - rot(시계방향)만큼 추가로 돌린다(가로 촬영 보정).
 *  돌릴 필요가 없으면 원본 그대로(재압축 없음) 돌려준다. */
async function normalizePhoto(blob, rot = 0) {
  const ori = await exifOrientation(blob);
  if (ori === 1 && !rot) return blob;
  const bmp = await createImageBitmap(blob);           // 크롬은 EXIF 회전을 적용해서 읽는다
  const swap = rot % 180 !== 0;
  const c = document.createElement('canvas');
  c.width = swap ? bmp.height : bmp.width;
  c.height = swap ? bmp.width : bmp.height;
  const g = c.getContext('2d');
  g.translate(c.width / 2, c.height / 2);
  g.rotate(rot * Math.PI / 180);
  g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
  bmp.close && bmp.close();
  return canvasToBlob(c, 0.92);
}

// 썸네일(긴 변 max px)
async function makeThumb(blob, max = 360) {
  const bmp = await createImageBitmap(blob);
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const size = { w: bmp.width, h: bmp.height };
  bmp.close && bmp.close();
  return { thumb: await canvasToBlob(c, 0.8), ...size };
}
