/* =========================================================
 * camera.js — 앱 안 카메라와 이미지 처리
 *  - getUserMedia로 후면 카메라 미리보기를 띄운다.
 *  - 촬영: ImageCapture.takePhoto()로 원본 해상도를 받고,
 *          안 되면 미리보기 화면을 캔버스로 캡처한다.
 *  - 사진 방향(세로/가로)이 미리보기와 다르면 90° 돌려 맞춘다.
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

  // 사진 촬영. mode: 'hi'(원본, takePhoto) | 'screen'(화면캡처)
  async function shoot(mode = 'hi') {
    if (mode === 'hi' && capturer && capturer.takePhoto) {
      try {
        let blob = await capturer.takePhoto();
        // 미리보기(세로/가로)와 사진 방향이 다르면 돌려 맞춘다
        const vPortrait = video.videoHeight > video.videoWidth;
        const bmp = await createImageBitmap(blob);
        const pPortrait = bmp.height > bmp.width;
        bmp.close && bmp.close();
        if (vPortrait !== pPortrait) blob = await rotateBlob(blob, 90);
        return { blob, method: 'takePhoto' };
      } catch (e) {
        console.warn('takePhoto 실패 → 화면 캡처로 대체', e);
      }
    }
    return { blob: await grabFrame(), method: 'canvas' };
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
