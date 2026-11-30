import * as THREE from 'three';
import { PIECE_KANJI } from '../shogi/rules';
import { PieceType } from '../shogi/types';

export type QualityMode = 'standard' | 'ultra';

export interface PieceFaceMaps {
  albedo: THREE.CanvasTexture;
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

/** Converts a grayscale height canvas into a tangent-space RGB normal map canvas */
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

  const sample = (x: number, y: number) => {
    const cx = Math.max(0, Math.min(w - 1, x));
    const cy = Math.max(0, Math.min(h - 1, y));
    return srcData[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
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

  // 1. Hon-Kaya wood grain (classic warm golden Kaya, lighter than the Tsuge pieces)
  const woodSize = isUltra ? 1024 : 512;
  const kaya = drawWoodGrainCanvas(woodSize, 212, 176, 118, 38, 460, 780, 7712);
  const kayaAlbedo = register(new THREE.CanvasTexture(kaya.albedo), true);
  kayaAlbedo.wrapS = kayaAlbedo.wrapT = THREE.RepeatWrapping;
  const kayaBump = register(new THREE.CanvasTexture(kaya.bump), false);
  kayaBump.wrapS = kayaBump.wrapT = THREE.RepeatWrapping;
  const kayaRoughness = register(new THREE.CanvasTexture(kaya.roughness), false);
  kayaRoughness.wrapS = kayaRoughness.wrapT = THREE.RepeatWrapping;

  // 2. Shogi-ban top surface with urushi tachimori lacquer lines
  const topSize = isUltra ? 2048 : 1024;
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
  // Subtle matte beeswax polish overlay so board never blows out under overhead light
  ctxTopRough.fillStyle = 'rgba(182, 182, 182, 0.35)';
  ctxTopRough.fillRect(0, 0, topSize, topSize);

  const vig = ctxTop.createRadialGradient(
    topSize / 2,
    topSize / 2,
    topSize * 0.28,
    topSize / 2,
    topSize / 2,
    topSize * 0.74,
  );
  vig.addColorStop(0, 'rgba(180, 130, 62, 0.02)');
  vig.addColorStop(1, 'rgba(92, 54, 18, 0.08)');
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

  ctxTopBump.strokeStyle = 'rgb(218, 218, 218)';
  ctxTopBump.lineWidth = 6.5 * lineScale;
  ctxTopBump.strokeRect(marginX, marginY, gridW, gridH);

  // Tachimori lacquer is semi-gloss (darker in roughness map, subtle against matte wood)
  ctxTopRough.strokeStyle = 'rgb(74, 74, 74)';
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

  const boardTopAlbedo = register(new THREE.CanvasTexture(topCanvas), true);
  const boardTopBump = register(new THREE.CanvasTexture(topBumpCanvas), false);
  const boardTopRoughness = register(new THREE.CanvasTexture(topRoughCanvas), false);

  // 3. Aged Mikurajima Tsuge (古御蔵島黄楊・深飴色柾目) — rich uniform heirloom amber wood
  const tsugeSize = isUltra ? 1024 : 512;
  const tsuge = drawWoodGrainCanvas(
    tsugeSize,
    144,
    96,
    46,
    16,
    isUltra ? 380 : 220,
    isUltra ? 460 : 240,
    3191,
    114,
    0.4,
  );

  const tsugeWoodAlbedo = register(new THREE.CanvasTexture(tsuge.albedo), true);
  const tsugeWoodNormalCanvas = heightCanvasToNormalCanvas(tsuge.bump, isUltra ? 2.8 : 1.8);
  const tsugeWoodNormal = register(new THREE.CanvasTexture(tsugeWoodNormalCanvas), false);
  const tsugeWoodRoughness = register(new THREE.CanvasTexture(tsuge.roughness), false);

  // 4. Tatami mat woven texture
  const tatamiSize = isUltra ? 1024 : 512;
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

  const tatamiAlbedo = register(new THREE.CanvasTexture(tatamiCanvas), true);
  tatamiAlbedo.wrapS = tatamiAlbedo.wrapT = THREE.RepeatWrapping;
  tatamiAlbedo.repeat.set(4, 4);
  const tatamiBump = register(new THREE.CanvasTexture(tatBumpCanvas), false);
  tatamiBump.wrapS = tatamiBump.wrapT = THREE.RepeatWrapping;
  tatamiBump.repeat.set(4, 4);

  // 5. Shoji screen washi + cedar kumiko lattice
  const shojiCanvas = document.createElement('canvas');
  shojiCanvas.width = 512;
  shojiCanvas.height = 512;
  const ctxSh = shojiCanvas.getContext('2d')!;
  const gradSh = ctxSh.createLinearGradient(0, 0, 0, 512);
  gradSh.addColorStop(0, '#f4e3c1');
  gradSh.addColorStop(0.55, '#ead1a3');
  gradSh.addColorStop(1, '#c9a672');
  ctxSh.fillStyle = gradSh;
  ctxSh.fillRect(0, 0, 512, 512);
  ctxSh.fillStyle = '#3b2616';
  for (let i = 0; i <= 4; i++) {
    ctxSh.fillRect((i * 512) / 4 - 4, 0, 8, 512);
  }
  for (let j = 0; j <= 6; j++) {
    ctxSh.fillRect(0, (j * 512) / 6 - 3, 512, 6);
  }
  const shojiAlbedo = register(new THREE.CanvasTexture(shojiCanvas), true);

  // 6. Soft radial contact shadow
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
  const contactShadow = register(new THREE.CanvasTexture(shadCanvas), false);

  // 7. Moriage-koma / Hori-koma Calligraphy Face Maps (Albedo + Normal + Roughness)
  const pieceFaces = new Map<string, PieceFaceMaps>();
  const fSize = isUltra ? 1024 : 512;
  const fScale = fSize / 512;

  const buildFace = (key: string, chars: string, isPromoted: boolean) => {
    const fc = document.createElement('canvas');
    fc.width = fSize;
    fc.height = fSize;
    const fctx = fc.getContext('2d')!;

    // Identical Tsuge wood base as the piece body & sides
    fctx.drawImage(tsuge.albedo, 0, 0, fSize, fSize);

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

    // Bold, clean brush stroke thickening without clogging intricate kanji interiors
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

    if (!isUltra) {
      pieceFaces.set(key, { albedo });
      return;
    }

    // Ultra Mode: Generate Moriage Raised Lacquer Heightmap -> Tangent-Space Normal Map & Roughness Map!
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

    const normalCanvas = heightCanvasToNormalCanvas(hc, 4.2);
    const normal = register(new THREE.CanvasTexture(normalCanvas), false);

    // Roughness map: hand-rubbed Tsuge satin (~114 = 0.45) vs raised glossy urushi lacquer (~22 = 0.086)
    const rc = document.createElement('canvas');
    rc.width = fSize;
    rc.height = fSize;
    const rctx = rc.getContext('2d')!;
    rctx.drawImage(tsuge.roughness, 0, 0, fSize, fSize);
    rctx.textAlign = 'center';
    rctx.textBaseline = 'middle';
    rctx.font = fontStr;
    rctx.lineJoin = 'round';
    rctx.lineCap = 'round';
    rctx.strokeStyle = 'rgb(22, 22, 22)';
    rctx.lineWidth = 4.6 * fScale;
    rctx.strokeText(c1, fSize * 0.5, y1);
    rctx.strokeText(c2, fSize * 0.5, y2);
    rctx.fillStyle = 'rgb(22, 22, 22)';
    rctx.fillText(c1, fSize * 0.5, y1);
    rctx.fillText(c2, fSize * 0.5, y2);

    const roughness = register(new THREE.CanvasTexture(rc), false);

    pieceFaces.set(key, { albedo, normal, roughness });
  };

  const types: PieceType[] = ['FU', 'KY', 'KE', 'GI', 'KI', 'KA', 'HI', 'OU'];
  for (const t of types) {
    if (t === 'OU') {
      buildFace('OU-sente', '玉将', false);
      buildFace('OU-gote', '王将', false);
    } else {
      const def = PIECE_KANJI[t];
      buildFace(`${t}-normal`, def.normal, false);
      if (def.promoted) {
        buildFace(`${t}-promoted`, def.promoted, true);
      }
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
