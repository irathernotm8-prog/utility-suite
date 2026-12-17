// Easel — finding a face in a reference picture (MediaPipe Face Landmarker, on this computer) and describing
// what is distinctive about it, for caricatures.
'use strict';

const Face = (() => {
  let landmarker = null, loading = null;
  async function load() {
    if (landmarker) return landmarker;
    if (!loading) loading = (async () => {
      const base = 'easel://app/vendor/mediapipe';
      const { FaceLandmarker, FilesetResolver } = await import(base + '/vision_bundle.mjs');
      const files = await FilesetResolver.forVisionTasks(base);
      landmarker = await FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: base + '/face_landmarker.task', delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 3 });
      return landmarker;
    })().catch((e) => { loading = null; throw e; });
    return loading;
  }

  const IDX = {
    face_outline: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109],
    left_eye: [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466], // the person's left (right side of the picture)
    right_eye: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
    left_brow: [276, 283, 282, 295, 285, 300, 293, 334, 296, 336], right_brow: [46, 53, 52, 65, 55, 70, 63, 105, 66, 107],
    nose_line: [168, 6, 197, 195, 5, 4, 1, 2], nose_base: [98, 97, 2, 326, 327],
    lips_outer: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185],
    mouth_line: [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308],
    jaw: [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454],
  };
  const PT = { forehead_top: 10, chin: 152, nose_tip: 1, nose_bridge: 168, nose_bottom: 2, mouth_left_corner: 291, mouth_right_corner: 61, upper_lip_top: 0, lower_lip_bottom: 17, left_cheek_edge: 454, right_cheek_edge: 234, left_jaw_corner: 397, right_jaw_corner: 172, between_brows: 9 };
  // rough average proportions (fractions of face width W = cheek edge to cheek edge, or face height H = top of forehead to chin)
  const TYPICAL = { face_height_to_width: 1.25, eye_spacing: 0.46, eye_width: 0.22, nose_width: 0.27, mouth_width: 0.38, nose_length: 0.27, chin_length: 0.22, forehead: 0.2, jaw_width: 0.78, lip_fullness: 0.32 };
  const NAMES = { face_height_to_width: 'face length (vs width)', eye_spacing: 'distance between the eyes', eye_width: 'eye size', nose_width: 'nose width', mouth_width: 'mouth width', nose_length: 'nose length', chin_length: 'chin length', forehead: 'forehead height', jaw_width: 'jaw width', lip_fullness: 'lip fullness' };

  async function find(ref, { all = false } = {}) {
    const im = refImage(ref.file) || await loadRefImage(ref.file);
    const lm = await load(); const res = lm.detect(im);
    if (!res.faceLandmarks || !res.faceLandmarks.length) { S.faces.set(ref.file, null); return null; }
    const placed = S.doc.layers.find((l) => l.kind === 'image' && l.image && l.image.ref === ref.file);
    const W0 = im.naturalWidth, H0 = im.naturalHeight;
    const map = placed ? (p) => [r1(placed.image.x + p.x * placed.image.w), r1(placed.image.y + p.y * placed.image.h)] : (p) => [r1(p.x * W0), r1(p.y * H0)];
    const faces = res.faceLandmarks.map((pts) => describe(pts.map(map)));
    faces.sort((a, b) => b.size - a.size);
    const out = { ...faces[0], file: ref.file, placed: !!placed, coordinates: placed ? 'canvas px' : 'picture px (place the reference to get canvas px)', reference: ref.name, faces: faces.length };
    S.faces.set(ref.file, out); return all ? { ...out, others: faces.slice(1) } : out;
  }
  const r1 = (v) => Math.round(v * 10) / 10;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const mid = (a, b) => [r1((a[0] + b[0]) / 2), r1((a[1] + b[1]) / 2)];
  const centroid = (ps) => [r1(ps.reduce((s, p) => s + p[0], 0) / ps.length), r1(ps.reduce((s, p) => s + p[1], 0) / ps.length)];

  function describe(P) {
    const features = {}; for (const [k, ids] of Object.entries(IDX)) features[k] = ids.map((i) => P[i]); for (const [k, i] of Object.entries(PT)) features[k] = P[i];
    features.left_eye_center = centroid(features.left_eye); features.right_eye_center = centroid(features.right_eye);
    if (P.length > 473) { features.left_pupil = P[473]; features.right_pupil = P[468]; }
    const W = dist(P[234], P[454]), H = dist(P[10], P[152]);
    const m = {
      face_height_to_width: H / W,
      eye_spacing: dist(features.left_eye_center, features.right_eye_center) / W,
      eye_width: (dist(P[33], P[133]) + dist(P[362], P[263])) / 2 / W,
      nose_width: dist(P[64], P[294]) / W,
      mouth_width: dist(P[61], P[291]) / W,
      nose_length: dist(P[168], P[2]) / H,
      chin_length: dist(P[17], P[152]) / H,
      forehead: dist(P[10], P[9]) / H,
      jaw_width: dist(P[172], P[397]) / W,
      lip_fullness: dist(P[0], P[17]) / Math.max(1, dist(P[61], P[291])),
    };
    const proportions = {}; const distinctive = [];
    for (const [k, v] of Object.entries(m)) { const t = TYPICAL[k]; const ratio = v / t; proportions[k] = { value: Math.round(v * 1000) / 1000, vs_typical: Math.round(ratio * 100) / 100 }; if (Math.abs(ratio - 1) >= 0.08) distinctive.push({ feature: NAMES[k], ratio: Math.round(ratio * 100) / 100, say: `${NAMES[k]} is ${ratio > 1 ? Math.round((ratio - 1) * 100) + '% more' : Math.round((1 - ratio) * 100) + '% less'} than average` }); }
    distinctive.sort((a, b) => Math.abs(b.ratio - 1) - Math.abs(a.ratio - 1));
    const roll = Math.atan2(features.left_eye_center[1] - features.right_eye_center[1], features.left_eye_center[0] - features.right_eye_center[0]) * 180 / Math.PI;
    const faceMid = mid(P[234], P[454]); const yaw = (P[1][0] - faceMid[0]) / (W / 2);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of features.face_outline) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    return {
      box: { x: r1(x0), y: r1(y0), w: r1(x1 - x0), h: r1(y1 - y0) }, size: (x1 - x0) * (y1 - y0), face_width: r1(W), face_height: r1(H),
      head: { tilt_degrees: Math.round(roll), turn: Math.abs(yaw) < 0.12 ? 'facing forward' : yaw > 0 ? 'turned toward the picture’s right' : 'turned toward the picture’s left' },
      distinctive: distinctive.slice(0, 6), proportions, features,
      note: 'Averages are rough. Exaggerate the biggest differences, keep the eyes and the hair/head shape recognisable.',
    };
  }
  return { find, load };
})();
