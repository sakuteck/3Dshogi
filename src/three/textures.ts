import * as THREE from 'three';
import { PIECE_KANJI } from '../shogi/rules';
import { PieceType } from '../shogi/types';

export type QualityMode = 'standard' | 'ultra';

export interface PieceFaceMaps {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  normal?: THREE.CanvasTexture;
  roughness?: THREE.CanvasTexture;
}

export interface ShogiTextureBundle {
  quality: QualityMode;
  kayaAlbedo: THREE.CanvasTexture;
  kayaBump: THREE.CanvasTexture;
  kayaRoughness: THREE.CanvasTexture;
  boardTopAlbedo: THREE.CanvasTexture;
  boardTopBump: THREE.CanvasTexture;
  boardTopRoughness: THREE.CanvasTexture;
  tsugeWoodAlbedo: THREE.CanvasTexture;
  tsugeWoodBump: THREE.CanvasTexture;
  tsugeWoodNormal: THREE.CanvasTexture;
  tsugeWoodRoughness: THREE.CanvasTexture;
  tatamiAlbedo: THREE.CanvasTexture;
  tatamiBump: THREE.CanvasTexture;
  shojiAlbedo: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  pieceFaces: Map<string, PieceFaceMaps>;
  dispose: () => void;
}

function seededNoise(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Converts a grayscale height canvas into a tangent-space RGB normal map canvas (fast flat indexing) */
function heightCanvasToNormalCanvas(
  heightCanvas: HTMLCanvasElement,
  strength: number,
): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const srcData = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;
  const inv255 = 1 / 255;

  for (let y = 0; y < h; y++) {
    const ym1 = y > 0 ? y - 1 : 0;
    const yp1 = y < h - 1 ? y + 1 : h - 1;
    const rowM1 = ym1 * w;
    const row0 = y * w;
    const rowP1 = yp1 * w;

    for (let x = 0; x < w; x++) {
      const xm1 = x > 0 ? x - 1 : 0;
      const xp1 = x < w - 1 ? x + 1 : w - 1;

      const tl = srcData[(rowM1 + xm1) << 2] * inv255;
      const t = srcData[(rowM1 + x) << 2] * inv255;
      const tr = srcData[(rowM1 + xp1) << 2] * inv255;
      const l = srcData[(row0 + xm1) << 2] * inv255;
      const r = srcData[(row0 + xp1) << 2] * inv255;
      const bl = srcData[(rowP1 + xm1) << 2] * inv255;
      const b = srcData[(rowP1 + x) << 2] * inv255;
      const br = srcData[(rowP1 + xp1) << 2] * inv255;

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1.0);

      const idx = (row0 + x) << 2;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

function drawWoodGrainCanvas(
  size: number,
  baseR: number,
  baseG: number,
  baseB: number,
  grainContrast: number,
  verticalStreaks: number,
  poresCount: number,
  seed: number,
  baseRoughness = 158,
  waveAmpScale = 1,
  silkBands = 0,
): { albedo: HTMLCanvasElement; bump: HTMLCanvasElement; roughness: HTMLCanvasElement } {
  const rand = seededNoise(seed);

  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const ctxA = albedo.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const ctxB = bump.getContext('2d')!;

  const rough = document.createElement('canvas');
  rough.width = size;
  rough.height = size;
  const ctxR = rough.getContext('2d')!;

  ctxA.fillStyle = `rgb(${baseR}, ${baseG}, ${baseB})`;
  ctxA.fillRect(0, 0, size, size);

  ctxB.fillStyle = 'rgb(128, 128, 128)';
  ctxB.fillRect(0, 0, size, size);

  ctxR.fillStyle = `rgb(${baseRoughness}, ${baseRoughness}, ${baseRoughness})`;
  ctxR.fillRect(0, 0, size, size);

  const scale = size / 1024;

  // Optional subtle horizontal torafu / chatoyant silk ribbons (Mikurajima Tsuge / Kaya figure)
  if (silkBands > 0) {
    for (let i = 0; i < silkBands; i++) {
      const y = rand() * size;
      const bandH = (10 + rand() * 24) * scale;
      const grad = ctxA.createLinearGradient(0, y - bandH, 0, y + bandH);
      grad.addColorStop(0, 'rgba(255, 224, 162, 0)');
      grad.addColorStop(0.5, 'rgba(255, 214, 138, 0.055)');
      grad.addColorStop(1, 'rgba(255, 224, 162, 0)');
      ctxA.fillStyle = grad;
      ctxA.fillRect(0, y - bandH, size, bandH * 2);

      const rGrad = ctxR.createLinearGradient(0, y - bandH, 0, y + bandH);
      rGrad.addColorStop(0, 'rgba(92, 92, 92, 0)');
      rGrad.addColorStop(0.5, 'rgba(84, 84, 84, 0.16)');
      rGrad.addColorStop(1, 'rgba(92, 92, 92, 0)');
      ctxR.fillStyle = rGrad;
      ctxR.fillRect(0, y - bandH, size, bandH * 2);
    }
  }

  // Organic masame & subtle itame rings
  for (let i = 0; i < verticalStreaks; i++) {
    const x = rand() * size;
    const w = (1 + rand() * 3.8) * scale;
    const waveAmp = (1.2 + rand() * 4.4) * scale * waveAmpScale;
    const waveFreq = (0.0025 + rand() * 0.0075) / Math.max(0.5, scale);
    const phase = rand() * Math.PI * 2;
    const delta = (rand() - 0.5) * grainContrast;

    const r = Math.max(0, Math.min(255, Math.round(baseR + delta)));
    const g = Math.max(0, Math.min(255, Math.round(baseG + delta * 0.85)));
    const b = Math.max(0, Math.min(255, Math.round(baseB + delta * 0.62)));

    ctxA.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.36)`;
    ctxA.lineWidth = w;
    ctxA.beginPath();
    const step = Math.max(12, Math.round(28 * scale));
    for (let y = 0; y <= size; y += step) {
      const ox = x + Math.sin(y * waveFreq + phase) * waveAmp;
      if (y === 0) ctxA.moveTo(ox, y);
      else ctxA.lineTo(ox, y);
    }
    ctxA.stroke();

    const bVal = Math.max(0, Math.min(255, Math.round(128 + delta * 0.85)));
    ctxB.strokeStyle = `rgba(${bVal}, ${bVal}, ${bVal}, 0.28)`;
    ctxB.lineWidth = w;
    ctxB.beginPath();
    for (let y = 0; y <= size; y += step) {
      const ox = x + Math.sin(y * waveFreq + phase) * waveAmp;
      if (y === 0) ctxB.moveTo(ox, y);
      else ctxB.lineTo(ox, y);
    }
    ctxB.stroke();

    const rVal = Math.max(82, Math.min(220, Math.round(baseRoughness - delta * 0.5)));
    ctxR.strokeStyle = `rgba(${rVal}, ${rVal}, ${rVal}, 0.24)`;
    ctxR.lineWidth = w;
    ctxR.beginPath();
    for (let y = 0; y <= size; y += step) {
      const ox = x + Math.sin(y * waveFreq + phase) * waveAmp;
      if (y === 0) ctxR.moveTo(ox, y);
      else ctxR.lineTo(ox, y);
    }
    ctxR.stroke();
  }

  // Fine dokan wood pores & medullary flecks
  for (let i = 0; i < poresCount; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = (6 + rand() * 26) * scale;
    const pw = Math.max(1, 1.2 * scale);
    ctxA.fillStyle = rand() > 0.45 ? 'rgba(92, 56, 20, 0.09)' : 'rgba(250, 224, 170, 0.07)';
    ctxA.fillRect(x, y, pw, len);
    ctxB.fillStyle = 'rgba(84, 84, 84, 0.18)';
    ctxB.fillRect(x, y, pw, len);
    ctxR.fillStyle = 'rgba(155, 155, 155, 0.22)';
    ctxR.fillRect(x, y, pw, len);
  }

  return { albedo, bump, roughness: rough };
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}

function buildBoardTopCanvases(
  kaya: { albedo: HTMLCanvasElement; bump: HTMLCanvasElement; roughness: HTMLCanvasElement },
  topSize: number,
  isUltra: boolean,
) {
  const topCanvas = document.createElement('canvas');
  topCanvas.width = topSize;
  topCanvas.height = topSize;
  const ctxTop = topCanvas.getContext('2d')!;
  ctxTop.drawImage(kaya.albedo, 0, 0, topSize, topSize);

  const topBumpCanvas = document.createElement('canvas');
  topBumpCanvas.width = topSize;
  topBumpCanvas.height = topSize;
  const ctxTopBump = topBumpCanvas.getContext('2d')!;
  ctxTopBump.drawImage(kaya.bump, 0, 0, topSize, topSize);

  const topRoughCanvas = document.createElement('canvas');
  topRoughCanvas.width = topSize;
  topRoughCanvas.height = topSize;
  const ctxTopRough = topRoughCanvas.getContext('2d')!;
  ctxTopRough.drawImage(kaya.roughness, 0, 0, topSize, topSize);
  ctxTopRough.fillStyle = isUltra ? 'rgba(176, 176, 176, 0.34)' : 'rgba(182, 182, 182, 0.35)';
  ctxTopRough.fillRect(0, 0, topSize, topSize);

  const vig = ctxTop.createRadialGradient(
    topSize / 2,
    topSize / 2,
    topSize * 0.28,
    topSize / 2,
    topSize / 2,
    topSize * 0.74,
  );
  vig.addColorStop(0, 'rgba(186, 138, 66, 0.03)');
  vig.addColorStop(1, 'rgba(84, 48, 14, 0.09)');
  ctxTop.fillStyle = vig;
  ctxTop.fillRect(0, 0, topSize, topSize);

  const marginX = ((3.33 - 3.06) / 2 / 3.33) * topSize;
  const marginY = ((3.64 - 3.33) / 2 / 3.64) * topSize;
  const gridW = topSize - marginX * 2;
  const gridH = topSize - marginY * 2;
  const lineScale = topSize / 2048;

  // Outer frame & grid lines (crisp dark sumi-urushi tachimori)
  ctxTop.strokeStyle = '#0d0805';
  ctxTop.lineWidth = 6.2 * lineScale;
  ctxTop.strokeRect(marginX, marginY, gridW, gridH);

  ctxTopBump.strokeStyle = 'rgb(220, 220, 220)';
  ctxTopBump.lineWidth = 6.5 * lineScale;
  ctxTopBump.strokeRect(marginX, marginY, gridW, gridH);

  ctxTopRough.strokeStyle = 'rgb(70, 70, 70)';
  ctxTopRough.lineWidth = 6.8 * lineScale;
  ctxTopRough.strokeRect(marginX, marginY, gridW, gridH);

  ctxTop.lineWidth = 4.1 * lineScale;
  ctxTopBump.lineWidth = 4.8 * lineScale;
  ctxTopRough.lineWidth = 4.8 * lineScale;
  for (let i = 1; i < 9; i++) {
    const lx = marginX + (gridW * i) / 9;
    const ly = marginY + (gridH * i) / 9;

    for (const c of [ctxTop, ctxTopBump, ctxTopRough]) {
      c.beginPath();
      c.moveTo(lx, marginY);
      c.lineTo(lx, marginY + gridH);
      c.stroke();

      c.beginPath();
      c.moveTo(marginX, ly);
      c.lineTo(marginX + gridW, ly);
      c.stroke();
    }
  }

  ctxTop.fillStyle = '#140e0a';
  for (const ix of [3, 6]) {
    for (const iy of [3, 6]) {
      const hx = marginX + (gridW * ix) / 9;
      const hy = marginY + (gridH * iy) / 9;
      ctxTop.beginPath();
      ctxTop.arc(hx, hy, 8.5 * lineScale, 0, Math.PI * 2);
      ctxTop.fill();
    }
  }

  ctxTop.fillStyle = 'rgba(38, 24, 12, 0.68)';
  ctxTop.font = `600 ${Math.round(26 * lineScale)}px "Shippori Mincho", "Noto Serif JP", serif`;
  ctxTop.textAlign = 'center';
  ctxTop.textBaseline = 'middle';
  const sujiLabels = ['９', '８', '７', '６', '５', '４', '３', '２', '１'];
  const danLabels = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  for (let i = 0; i < 9; i++) {
    const cx = marginX + (gridW * (i + 0.5)) / 9;
    ctxTop.fillText(sujiLabels[i], cx, marginY * 0.52);

    const cy = marginY + (gridH * (i + 0.5)) / 9;
    ctxTop.fillText(danLabels[i], topSize - marginX * 0.5, cy);
  }

  return { topCanvas, topBumpCanvas, topRoughCanvas };
}

function buildTatamiCanvases(tatamiSize: number) {
  const tatamiCanvas = document.createElement('canvas');
  tatamiCanvas.width = tatamiSize;
  tatamiCanvas.height = tatamiSize;
  const ctxTat = tatamiCanvas.getContext('2d')!;

  const tatBumpCanvas = document.createElement('canvas');
  tatBumpCanvas.width = tatamiSize;
  tatBumpCanvas.height = tatamiSize;
  const ctxTatB = tatBumpCanvas.getContext('2d')!;

  ctxTat.fillStyle = '#8b8e5c';
  ctxTat.fillRect(0, 0, tatamiSize, tatamiSize);
  ctxTatB.fillStyle = 'rgb(128,128,128)';
  ctxTatB.fillRect(0, 0, tatamiSize, tatamiSize);

  const tRand = seededNoise(9921);
  const tatStep = Math.max(2, Math.round((4 * tatamiSize) / 1024));
  for (let y = 0; y < tatamiSize; y += tatStep) {
    const shade = Math.round((tRand() - 0.5) * 18);
    ctxTat.fillStyle = `rgb(${139 + shade}, ${142 + shade}, ${90 + Math.round(shade * 0.7)})`;
    ctxTat.fillRect(0, y, tatamiSize, tatStep - 1);
    ctxTatB.fillStyle = y % (tatStep * 2) === 0 ? 'rgb(158,158,158)' : 'rgb(102,102,102)';
    ctxTatB.fillRect(0, y, tatamiSize, Math.max(1, tatStep - 2));
  }
  const warpStep = Math.round((16 * tatamiSize) / 1024);
  for (let x = 0; x < tatamiSize; x += warpStep) {
    ctxTat.fillStyle = 'rgba(72, 76, 45, 0.14)';
    ctxTat.fillRect(x, 0, 2, tatamiSize);
    ctxTatB.fillStyle = 'rgba(85, 85, 85, 0.3)';
    ctxTatB.fillRect(x, 0, 2, tatamiSize);
  }

  return { tatamiCanvas, tatBumpCanvas };
}

function buildShojiCanvas(size = 512) {
  const shojiCanvas = document.createElement('canvas');
  shojiCanvas.width = size;
  shojiCanvas.height = size;
  const ctxSh = shojiCanvas.getContext('2d')!;
  const gradSh = ctxSh.createLinearGradient(0, 0, 0, size);
  gradSh.addColorStop(0, '#f7e6c3');
  gradSh.addColorStop(0.55, '#ebd1a0');
  gradSh.addColorStop(1, '#c69e66');
  ctxSh.fillStyle = gradSh;
  ctxSh.fillRect(0, 0, size, size);

  // Delicate washi paper fiber texture
  const sRand = seededNoise(4109);
  ctxSh.strokeStyle = 'rgba(255, 248, 232, 0.18)';
  ctxSh.lineWidth = 1;
  for (let i = 0; i < 120; i++) {
    const x = sRand() * size;
    const y = sRand() * size;
    const ang = sRand() * Math.PI * 2;
    const len = 8 + sRand() * 18;
    ctxSh.beginPath();
    ctxSh.moveTo(x, y);
    ctxSh.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctxSh.stroke();
  }

  ctxSh.fillStyle = '#3b2616';
  for (let i = 0; i <= 4; i++) {
    ctxSh.fillRect((i * size) / 4 - 4, 0, 8, size);
  }
  for (let j = 0; j <= 6; j++) {
    ctxSh.fillRect(0, (j * size) / 6 - 3, size, 6);
  }
  return shojiCanvas;
}

function buildContactShadowCanvas() {
  const shadCanvas = document.createElement('canvas');
  shadCanvas.width = 256;
  shadCanvas.height = 256;
  const ctxS = shadCanvas.getContext('2d')!;
  const rad = ctxS.createRadialGradient(128, 128, 12, 128, 128, 124);
  rad.addColorStop(0, 'rgba(10, 7, 4, 0.72)');
  rad.addColorStop(0.55, 'rgba(10, 7, 4, 0.30)');
  rad.addColorStop(1, 'rgba(10, 7, 4, 0)');
  ctxS.fillStyle = rad;
  ctxS.fillRect(0, 0, 256, 256);
  return shadCanvas;
}

function buildPieceFaceMaps(
  chars: string,
  isPromoted: boolean,
  tsuge: { albedo: HTMLCanvasElement; bump: HTMLCanvasElement; roughness: HTMLCanvasElement },
  isUltra: boolean,
  register: <T extends THREE.Texture>(tex: T, isSrgb: boolean) => T,
): PieceFaceMaps {
  const fSize = isUltra ? 1024 : 512;
  const fScale = fSize / 512;

  const fc = document.createElement('canvas');
  fc.width = fSize;
  fc.height = fSize;
  const fctx = fc.getContext('2d')!;

  // Identical Tsuge wood base as the piece body & sides
  fctx.drawImage(tsuge.albedo, 0, 0, fSize, fSize);

  // Subtle hairline lacquer border on promoted faces for immediate intuitive distinction alongside mirror gloss
  if (isPromoted) {
    const m1 = fSize * 0.085;
    const m2 = fSize * 0.105;
    fctx.strokeStyle = 'rgba(222, 168, 78, 0.44)';
    fctx.lineWidth = 2.4 * fScale;
    fctx.beginPath();
    fctx.moveTo(fSize * 0.5, m1);
    fctx.lineTo(fSize - m1 * 1.45, fSize * 0.31);
    fctx.lineTo(fSize - m1 * 0.72, fSize - m1);
    fctx.lineTo(m1 * 0.72, fSize - m1);
    fctx.lineTo(m1 * 1.45, fSize * 0.31);
    fctx.closePath();
    fctx.stroke();

    fctx.strokeStyle = 'rgba(214, 42, 22, 0.24)';
    fctx.lineWidth = 1.4 * fScale;
    fctx.beginPath();
    fctx.moveTo(fSize * 0.5, m2);
    fctx.lineTo(fSize - m2 * 1.42, fSize * 0.32);
    fctx.lineTo(fSize - m2 * 0.75, fSize - m2);
    fctx.lineTo(m2 * 0.75, fSize - m2);
    fctx.lineTo(m2 * 1.42, fSize * 0.32);
    fctx.closePath();
    fctx.stroke();
  }

  const ink = isPromoted ? '#d61b0e' : '#050302';
  const inkHighlight = isPromoted ? '#fa3c26' : '#18100a';

  fctx.textAlign = 'center';
  fctx.textBaseline = 'middle';
  const fontStr = `900 ${Math.round(172 * fScale)}px "Noto Serif JP", "Shippori Mincho", serif`;
  fctx.font = fontStr;

  const c1 = chars[0] || '';
  const c2 = chars[1] || '';
  const y1 = fSize * 0.34;
  const y2 = fSize * 0.695;

  fctx.lineJoin = 'round';
  fctx.lineCap = 'round';

  // Subtle warm golden-amber edge highlight around carved calligraphy for clarity & luxury depth
  fctx.strokeStyle = isPromoted ? 'rgba(248, 206, 146, 0.44)' : 'rgba(236, 188, 118, 0.48)';
  fctx.lineWidth = 10.0 * fScale;
  fctx.strokeText(c1, fSize * 0.5, y1 + 0.8 * fScale);
  fctx.strokeText(c2, fSize * 0.5, y2 + 0.8 * fScale);

  const inkGrad = fctx.createLinearGradient(0, fSize * 0.16, 0, fSize * 0.86);
  inkGrad.addColorStop(0, inkHighlight);
  inkGrad.addColorStop(0.45, ink);
  inkGrad.addColorStop(1, ink);
  fctx.strokeStyle = inkGrad;
  fctx.lineWidth = 4.6 * fScale;
  fctx.strokeText(c1, fSize * 0.5, y1);
  fctx.strokeText(c2, fSize * 0.5, y2);

  fctx.fillStyle = inkGrad;
  fctx.fillText(c1, fSize * 0.5, y1);
  fctx.fillText(c2, fSize * 0.5, y2);

  const albedo = register(new THREE.CanvasTexture(fc), true);

  // Combined fine wood-grain + raised/carved calligraphy bump heightmap
  const hc = document.createElement('canvas');
  hc.width = fSize;
  hc.height = fSize;
  const hctx = hc.getContext('2d')!;
  hctx.drawImage(tsuge.bump, 0, 0, fSize, fSize);
  hctx.textAlign = 'center';
  hctx.textBaseline = 'middle';
  hctx.font = fontStr;
  hctx.lineJoin = 'round';
  hctx.lineCap = 'round';
  hctx.filter = `blur(${Math.max(1, Math.round(1.0 * fScale))}px)`;
  hctx.strokeStyle = 'rgb(242, 242, 242)';
  hctx.lineWidth = 4.6 * fScale;
  hctx.strokeText(c1, fSize * 0.5, y1);
  hctx.strokeText(c2, fSize * 0.5, y2);
  hctx.fillStyle = 'rgb(248, 248, 248)';
  hctx.fillText(c1, fSize * 0.5, y1);
  hctx.fillText(c2, fSize * 0.5, y2);
  hctx.filter = 'none';

  const bump = register(new THREE.CanvasTexture(hc), false);

  if (!isUltra) {
    return { albedo, bump };
  }

  // 768px normal & roughness maps preserve sharp 3D bevel relief while cutting CPU work ~44%
  const mapSize = 768;
  const mScale = mapSize / 512;
  const nhc = document.createElement('canvas');
  nhc.width = mapSize;
  nhc.height = mapSize;
  nhc.getContext('2d')!.drawImage(hc, 0, 0, mapSize, mapSize);
  const normalCanvas = heightCanvasToNormalCanvas(nhc, 4.4);
  const normal = register(new THREE.CanvasTexture(normalCanvas), false);

  const rc = document.createElement('canvas');
  rc.width = mapSize;
  rc.height = mapSize;
  const rctx = rc.getContext('2d')!;
  rctx.drawImage(tsuge.roughness, 0, 0, mapSize, mapSize);
  if (isPromoted) {
    rctx.fillStyle = 'rgba(38, 38, 38, 0.52)';
    rctx.fillRect(0, 0, mapSize, mapSize);
  }
  rctx.textAlign = 'center';
  rctx.textBaseline = 'middle';
  rctx.font = `900 ${Math.round(172 * mScale)}px "Noto Serif JP", "Shippori Mincho", serif`;
  rctx.lineJoin = 'round';
  rctx.lineCap = 'round';
  rctx.strokeStyle = isPromoted ? 'rgb(14, 14, 14)' : 'rgb(24, 24, 24)';
  rctx.lineWidth = 4.6 * mScale;
  rctx.strokeText(c1, mapSize * 0.5, mapSize * 0.34);
  rctx.strokeText(c2, mapSize * 0.5, mapSize * 0.695);
  rctx.fillStyle = isPromoted ? 'rgb(14, 14, 14)' : 'rgb(24, 24, 24)';
  rctx.fillText(c1, mapSize * 0.5, mapSize * 0.34);
  rctx.fillText(c2, mapSize * 0.5, mapSize * 0.695);

  const roughness = register(new THREE.CanvasTexture(rc), false);

  return { albedo, bump, normal, roughness };
}

function getPieceFaceJobs(): { key: string; chars: string; isPromoted: boolean }[] {
  const jobs: { key: string; chars: string; isPromoted: boolean }[] = [];
  const types: PieceType[] = ['FU', 'KY', 'KE', 'GI', 'KI', 'KA', 'HI', 'OU'];
  for (const t of types) {
    if (t === 'OU') {
      jobs.push({ key: 'OU-sente', chars: '玉将', isPromoted: false });
      jobs.push({ key: 'OU-gote', chars: '王将', isPromoted: false });
    } else {
      const def = PIECE_KANJI[t];
      jobs.push({ key: `${t}-normal`, chars: def.normal, isPromoted: false });
      if (def.promoted) {
        jobs.push({ key: `${t}-promoted`, chars: def.promoted, isPromoted: true });
      }
    }
  }
  return jobs;
}

export function createShogiTextureBundle(
  maxAnisotropy: number,
  quality: QualityMode,
): ShogiTextureBundle {
  const isUltra = quality === 'ultra';
  const aniso = isUltra ? maxAnisotropy : Math.min(8, maxAnisotropy);
  const allTextures: THREE.Texture[] = [];

  const register = <T extends THREE.Texture>(tex: T, isSrgb: boolean): T => {
    if (isSrgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = aniso;
    tex.needsUpdate = true;
    allTextures.push(tex);
    return tex;
  };

  const woodSize = isUltra ? 1024 : 512;
  const kaya = drawWoodGrainCanvas(
    woodSize,
    212,
    176,
    118,
    38,
    460,
    780,
    7712,
    158,
    1,
    isUltra ? 10 : 0,
  );
  const kayaAlbedo = register(new THREE.CanvasTexture(kaya.albedo), true);
  kayaAlbedo.wrapS = kayaAlbedo.wrapT = THREE.RepeatWrapping;
  const kayaBump = register(new THREE.CanvasTexture(kaya.bump), false);
  kayaBump.wrapS = kayaBump.wrapT = THREE.RepeatWrapping;
  const kayaRoughness = register(new THREE.CanvasTexture(kaya.roughness), false);
  kayaRoughness.wrapS = kayaRoughness.wrapT = THREE.RepeatWrapping;

  const topSize = isUltra ? 2048 : 1024;
  const { topCanvas, topBumpCanvas, topRoughCanvas } = buildBoardTopCanvases(
    kaya,
    topSize,
    isUltra,
  );
  const boardTopAlbedo = register(new THREE.CanvasTexture(topCanvas), true);
  const boardTopBump = register(new THREE.CanvasTexture(topBumpCanvas), false);
  const boardTopRoughness = register(new THREE.CanvasTexture(topRoughCanvas), false);

  const tsugeSize = isUltra ? 1024 : 512;
  const tsuge = drawWoodGrainCanvas(
    tsugeSize,
    144,
    96,
    46,
    16,
    isUltra ? 400 : 220,
    isUltra ? 480 : 240,
    3191,
    114,
    0.4,
    isUltra ? 14 : 0,
  );
  const tsugeWoodAlbedo = register(new THREE.CanvasTexture(tsuge.albedo), true);
  const tsugeWoodBump = register(new THREE.CanvasTexture(tsuge.bump), false);
  const tsugeWoodNormalCanvas = heightCanvasToNormalCanvas(tsuge.bump, isUltra ? 3.0 : 1.8);
  const tsugeWoodNormal = register(new THREE.CanvasTexture(tsugeWoodNormalCanvas), false);
  const tsugeWoodRoughness = register(new THREE.CanvasTexture(tsuge.roughness), false);

  const tatamiSize = isUltra ? 1024 : 512;
  const { tatamiCanvas, tatBumpCanvas } = buildTatamiCanvases(tatamiSize);
  const tatamiAlbedo = register(new THREE.CanvasTexture(tatamiCanvas), true);
  tatamiAlbedo.wrapS = tatamiAlbedo.wrapT = THREE.RepeatWrapping;
  tatamiAlbedo.repeat.set(4, 4);
  const tatamiBump = register(new THREE.CanvasTexture(tatBumpCanvas), false);
  tatamiBump.wrapS = tatamiBump.wrapT = THREE.RepeatWrapping;
  tatamiBump.repeat.set(4, 4);

  const shojiAlbedo = register(new THREE.CanvasTexture(buildShojiCanvas(512)), true);
  const contactShadow = register(new THREE.CanvasTexture(buildContactShadowCanvas()), false);

  const pieceFaces = new Map<string, PieceFaceMaps>();
  for (const job of getPieceFaceJobs()) {
    pieceFaces.set(
      job.key,
      buildPieceFaceMaps(job.chars, job.isPromoted, tsuge, isUltra, register),
    );
  }

  return {
    quality,
    kayaAlbedo,
    kayaBump,
    kayaRoughness,
    boardTopAlbedo,
    boardTopBump,
    boardTopRoughness,
    tsugeWoodAlbedo,
    tsugeWoodBump,
    tsugeWoodNormal,
    tsugeWoodRoughness,
    tatamiAlbedo,
    tatamiBump,
    shojiAlbedo,
    contactShadow,
    pieceFaces,
    dispose: () => {
      for (const tex of allTextures) tex.dispose();
    },
  };
}

/**
 * Non-blocking chunked texture generator for smooth UI loading overlays when switching quality.
 */
export async function createShogiTextureBundleAsync(
  maxAnisotropy: number,
  quality: QualityMode,
  onProgress?: (pct: number, label: string) => void,
  isCancelled?: () => boolean,
): Promise<ShogiTextureBundle | null> {
  const isUltra = quality === 'ultra';
  const aniso = isUltra ? maxAnisotropy : Math.min(8, maxAnisotropy);
  const allTextures: THREE.Texture[] = [];

  const register = <T extends THREE.Texture>(tex: T, isSrgb: boolean): T => {
    if (isSrgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = aniso;
    tex.needsUpdate = true;
    allTextures.push(tex);
    return tex;
  };

  const abortIfCancelled = () => {
    if (isCancelled?.()) {
      for (const tex of allTextures) tex.dispose();
      return true;
    }
    return false;
  };

  onProgress?.(8, isUltra ? '本榧の柾目木取りを生成中…' : '通常画質テクスチャを準備中…');
  await yieldFrame();
  if (abortIfCancelled()) return null;

  const woodSize = isUltra ? 1024 : 512;
  const kaya = drawWoodGrainCanvas(
    woodSize,
    212,
    176,
    118,
    38,
    460,
    780,
    7712,
    158,
    1,
    isUltra ? 10 : 0,
  );
  const kayaAlbedo = register(new THREE.CanvasTexture(kaya.albedo), true);
  kayaAlbedo.wrapS = kayaAlbedo.wrapT = THREE.RepeatWrapping;
  const kayaBump = register(new THREE.CanvasTexture(kaya.bump), false);
  kayaBump.wrapS = kayaBump.wrapT = THREE.RepeatWrapping;
  const kayaRoughness = register(new THREE.CanvasTexture(kaya.roughness), false);
  kayaRoughness.wrapS = kayaRoughness.wrapT = THREE.RepeatWrapping;

  onProgress?.(18, isUltra ? '本榧盤面の太刀盛り漆線を描画中…' : '盤面を描画中…');
  await yieldFrame();
  if (abortIfCancelled()) return null;

  const topSize = isUltra ? 2048 : 1024;
  const { topCanvas, topBumpCanvas, topRoughCanvas } = buildBoardTopCanvases(
    kaya,
    topSize,
    isUltra,
  );
  const boardTopAlbedo = register(new THREE.CanvasTexture(topCanvas), true);
  const boardTopBump = register(new THREE.CanvasTexture(topBumpCanvas), false);
  const boardTopRoughness = register(new THREE.CanvasTexture(topRoughCanvas), false);

  onProgress?.(28, isUltra ? '古御蔵島黄楊の虎斑木目を生成中…' : '黄楊木目を生成中…');
  await yieldFrame();
  if (abortIfCancelled()) return null;

  const tsugeSize = isUltra ? 1024 : 512;
  const tsuge = drawWoodGrainCanvas(
    tsugeSize,
    144,
    96,
    46,
    16,
    isUltra ? 400 : 220,
    isUltra ? 480 : 240,
    3191,
    114,
    0.4,
    isUltra ? 14 : 0,
  );
  const tsugeWoodAlbedo = register(new THREE.CanvasTexture(tsuge.albedo), true);
  const tsugeWoodBump = register(new THREE.CanvasTexture(tsuge.bump), false);
  const tsugeWoodNormalCanvas = heightCanvasToNormalCanvas(tsuge.bump, isUltra ? 3.0 : 1.8);
  const tsugeWoodNormal = register(new THREE.CanvasTexture(tsugeWoodNormalCanvas), false);
  const tsugeWoodRoughness = register(new THREE.CanvasTexture(tsuge.roughness), false);

  onProgress?.(36, '畳と障子の和室質感を構築中…');
  await yieldFrame();
  if (abortIfCancelled()) return null;

  const tatamiSize = isUltra ? 1024 : 512;
  const { tatamiCanvas, tatBumpCanvas } = buildTatamiCanvases(tatamiSize);
  const tatamiAlbedo = register(new THREE.CanvasTexture(tatamiCanvas), true);
  tatamiAlbedo.wrapS = tatamiAlbedo.wrapT = THREE.RepeatWrapping;
  tatamiAlbedo.repeat.set(4, 4);
  const tatamiBump = register(new THREE.CanvasTexture(tatBumpCanvas), false);
  tatamiBump.wrapS = tatamiBump.wrapT = THREE.RepeatWrapping;
  tatamiBump.repeat.set(4, 4);

  const shojiAlbedo = register(new THREE.CanvasTexture(buildShojiCanvas(512)), true);
  const contactShadow = register(new THREE.CanvasTexture(buildContactShadowCanvas()), false);

  const pieceFaces = new Map<string, PieceFaceMaps>();
  const jobs = getPieceFaceJobs();
  const batchSize = isUltra ? 2 : 5;

  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i];
    pieceFaces.set(
      job.key,
      buildPieceFaceMaps(job.chars, job.isPromoted, tsuge, isUltra, register),
    );
    if ((i + 1) % batchSize === 0 || i === jobs.length - 1) {
      const pct = 40 + Math.round(((i + 1) / jobs.length) * 44);
      onProgress?.(
        pct,
        isUltra
          ? `盛上駒に漆書と立体凹凸を刻印中 (${i + 1}/${jobs.length})…`
          : `駒文字を生成中 (${i + 1}/${jobs.length})…`,
      );
      await yieldFrame();
      if (abortIfCancelled()) return null;
    }
  }

  return {
    quality,
    kayaAlbedo,
    kayaBump,
    kayaRoughness,
    boardTopAlbedo,
    boardTopBump,
    boardTopRoughness,
    tsugeWoodAlbedo,
    tsugeWoodBump,
    tsugeWoodNormal,
    tsugeWoodRoughness,
    tatamiAlbedo,
    tatamiBump,
    shojiAlbedo,
    contactShadow,
    pieceFaces,
    dispose: () => {
      for (const tex of allTextures) tex.dispose();
    },
  };
}
