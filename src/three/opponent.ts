import * as THREE from 'three';

export interface OpponentRig {
  group: THREE.Group;
  torsoPivot: THREE.Group;
  headPivot: THREE.Group;
  rightShoulderPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  rightWristPivot: THREE.Group;
  /** Moves the articulated right arm & kimono sleeve via 2-bone IK to grasp a world-space point */
  setRightHandWorldTarget: (
    worldTarget: THREE.Vector3 | null,
    pinch: number,
    dt: number,
  ) => void;
  getRestingKneeTargetWorld: (out: THREE.Vector3) => THREE.Vector3;
  dispose: () => void;
}

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _perp = new THREE.Vector3();
const _uDir = new THREE.Vector3();
const _fDir = new THREE.Vector3();
const _xAxis = new THREE.Vector3();
const _zAxis = new THREE.Vector3();
const _vNeg = new THREE.Vector3();
const _vLocal = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();
const _DOWN = new THREE.Vector3(0, -1, 0);

const UPPER_ARM_LEN = 3.2;
const FOREARM_HAND_LEN = 3.7;

function createSilkWeaveCanvas(
  baseHex: string,
  stripeHex: string | null,
  size = 256,
  brocade = false,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.055)';
    ctx.fillRect(0, y, size, 1);
  }
  for (let x = 0; x < size; x += 3) {
    ctx.fillStyle = x % 6 === 0 ? 'rgba(255,255,255,0.024)' : 'rgba(0,0,0,0.045)';
    ctx.fillRect(x, 0, 1, size);
  }

  if (brocade) {
    ctx.strokeStyle = 'rgba(255, 232, 175, 0.08)';
    ctx.lineWidth = 1;
    const step = 32;
    for (let y = 0; y < size; y += step) {
      for (let x = 0; x < size; x += step) {
        ctx.beginPath();
        ctx.moveTo(x + step * 0.5, y + 4);
        ctx.lineTo(x + step - 4, y + step * 0.5);
        ctx.lineTo(x + step * 0.5, y + step - 4);
        ctx.lineTo(x + 4, y + step * 0.5);
        ctx.closePath();
        ctx.stroke();
      }
    }
  }

  if (stripeHex) {
    ctx.fillStyle = stripeHex;
    for (let x = 0; x < size; x += 10) {
      ctx.fillRect(x, 0, 2, size);
      ctx.fillRect(x + 5, 0, 1, size);
    }
  }
  return c;
}

function createFaceSkinCanvas(size = 512): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#dcb08c';
  ctx.fillRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.44,
    size * 0.06,
    size * 0.5,
    size * 0.48,
    size * 0.5,
  );
  grad.addColorStop(0, 'rgba(248, 206, 176, 0.30)');
  grad.addColorStop(0.58, 'rgba(218, 165, 128, 0.08)');
  grad.addColorStop(1, 'rgba(148, 96, 68, 0.24)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle cheekbone & nose-bridge warmth
  const cheekL = ctx.createRadialGradient(size * 0.36, size * 0.55, 4, size * 0.36, size * 0.55, size * 0.14);
  cheekL.addColorStop(0, 'rgba(212, 128, 108, 0.12)');
  cheekL.addColorStop(1, 'rgba(212, 128, 108, 0)');
  ctx.fillStyle = cheekL;
  ctx.fillRect(0, 0, size, size);

  const cheekR = ctx.createRadialGradient(size * 0.64, size * 0.55, 4, size * 0.64, size * 0.55, size * 0.14);
  cheekR.addColorStop(0, 'rgba(212, 128, 108, 0.12)');
  cheekR.addColorStop(1, 'rgba(212, 128, 108, 0)');
  ctx.fillStyle = cheekR;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 2400; i++) {
    const x = (i * 7919) % size;
    const y = (i * 6271) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(165, 108, 76, 0.045)' : 'rgba(255, 228, 204, 0.045)';
    ctx.fillRect(x, y, 2, 2);
  }

  return c;
}

function createIrisCanvas(size = 128): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size * 0.5;

  ctx.fillStyle = '#1b110c';
  ctx.fillRect(0, 0, size, size);

  const irisGrad = ctx.createRadialGradient(half, half, size * 0.1, half, half, half);
  irisGrad.addColorStop(0, '#100906');
  irisGrad.addColorStop(0.32, '#2d1c12');
  irisGrad.addColorStop(0.68, '#4a2e1d');
  irisGrad.addColorStop(0.88, '#26170e');
  irisGrad.addColorStop(1, '#120b07');
  ctx.fillStyle = irisGrad;
  ctx.beginPath();
  ctx.arc(half, half, half, 0, Math.PI * 2);
  ctx.fill();

  // Radial iris fibers
  ctx.strokeStyle = 'rgba(130, 88, 56, 0.28)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 36; i++) {
    const ang = (i / 36) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(half + Math.cos(ang) * size * 0.16, half + Math.sin(ang) * size * 0.16);
    ctx.lineTo(half + Math.cos(ang) * size * 0.42, half + Math.sin(ang) * size * 0.42);
    ctx.stroke();
  }

  // Pupil
  ctx.fillStyle = '#070505';
  ctx.beginPath();
  ctx.arc(half, half, size * 0.165, 0, Math.PI * 2);
  ctx.fill();

  // Subtle warm catchlight
  ctx.fillStyle = 'rgba(255, 246, 230, 0.85)';
  ctx.beginPath();
  ctx.arc(half - size * 0.11, half - size * 0.11, size * 0.06, 0, Math.PI * 2);
  ctx.fill();

  return c;
}

function createKamonCanvas(size = 128): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const h = size * 0.5;
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(232, 228, 218, 0.86)';
  ctx.lineWidth = size * 0.055;
  ctx.beginPath();
  ctx.arc(h, h, size * 0.41, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(232, 228, 218, 0.86)';
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.ellipse(
      h + Math.cos(a) * size * 0.17,
      h + Math.sin(a) * size * 0.17,
      size * 0.14,
      size * 0.09,
      a,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.fillStyle = '#141720';
  ctx.beginPath();
  ctx.arc(h, h, size * 0.065, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

function buildSculptedZabutonGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(2.65, 48, 28);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const nx = x / 2.65;
    const ny = y / 2.65;
    const nz = z / 2.65;

    // Superellipse square cushion footprint with soft rounded corners
    const rMax = Math.max(Math.abs(nx), Math.abs(nz));
    const rEuclid = Math.hypot(nx, nz);
    const blend = rEuclid > 0.0001 ? THREE.MathUtils.lerp(1, rEuclid / Math.max(rMax, 0.0001), 0.72) : 1;

    const sx = nx * blend * 2.55;
    const sz = nz * blend * 2.55;

    // Cushion thickness profile + gentle center tufted dip on top
    const edgeDrop = Math.max(0, 1 - Math.pow(rMax, 2.3));
    const centerDip = ny > 0 ? Math.exp(-rEuclid * rEuclid * 14) * 0.11 : 0;
    const sy = ny > 0
      ? Math.max(0.02, ny * (0.24 + edgeDrop * 0.24) - centerDip)
      : Math.min(0.02, ny * 0.04) + 0.04;

    pos.setXYZ(i, sx, sy, sz);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildSculptedHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.62, 64, 48);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Cranial/jaw proportions
    y *= 1.18;
    x *= 0.89;
    z *= 0.98;

    // Taper lower jaw & chin organically
    if (y < 0.05) {
      const t = Math.min(1, (0.05 - y) / 0.75);
      x *= 1 - t * 0.28;
      if (z > 0) z *= 1 - t * 0.1;
    }

    // Cheekbones (zygomatic arch prominence)
    const cheekMask =
      Math.exp(-Math.pow((Math.abs(x) - 0.29) / 0.15, 2)) *
      Math.exp(-Math.pow((y + 0.04) / 0.16, 2)) *
      (z > 0.12 ? 1 : 0);
    z += cheekMask * 0.048;
    x += Math.sign(x) * cheekMask * 0.024;

    // Temple slight indentation
    const templeMask =
      Math.exp(-Math.pow((Math.abs(x) - 0.48) / 0.12, 2)) *
      Math.exp(-Math.pow((y - 0.12) / 0.18, 2)) *
      (z > 0 ? 1 : 0);
    x -= Math.sign(x) * templeMask * 0.032;

    // Brow ridge & forehead slope
    const browMask =
      Math.exp(-Math.pow((y - 0.16) / 0.09, 2)) *
      Math.exp(-Math.pow(x / 0.34, 2)) *
      (z > 0.28 ? 1 : 0);
    z += browMask * 0.046;

    // Eye socket hollows
    const socketMask =
      Math.exp(-Math.pow((Math.abs(x) - 0.205) / 0.095, 2)) *
      Math.exp(-Math.pow((y - 0.065) / 0.075, 2)) *
      (z > 0.25 ? 1 : 0);
    z -= socketMask * 0.072;

    // Sculpted nasal bridge + tip + nostril alae
    const bridgeMask =
      Math.exp(-Math.pow(x / 0.062, 2)) *
      Math.exp(-Math.pow((y + 0.02) / 0.14, 2)) *
      (z > 0.35 ? 1 : 0);
    const tipMask =
      Math.exp(-Math.pow(x / 0.068, 2)) *
      Math.exp(-Math.pow((y + 0.125) / 0.065, 2)) *
      (z > 0.35 ? 1 : 0);
    const nostrilMask =
      Math.exp(-Math.pow((Math.abs(x) - 0.068) / 0.034, 2)) *
      Math.exp(-Math.pow((y + 0.135) / 0.042, 2)) *
      (z > 0.35 ? 1 : 0);
    z += bridgeMask * 0.095 + tipMask * 0.075 + nostrilMask * 0.048;

    // Philtrum dip & upper/lower sculpted lips
    const philtrum =
      Math.exp(-Math.pow(x / 0.025, 2)) *
      Math.exp(-Math.pow((y + 0.195) / 0.035, 2)) *
      (z > 0.35 ? 1 : 0);
    const upperLip =
      Math.exp(-Math.pow(x / 0.115, 2)) *
      Math.exp(-Math.pow((y + 0.238) / 0.026, 2)) *
      (z > 0.35 ? 1 : 0);
    const lipPart =
      Math.exp(-Math.pow(x / 0.12, 2)) *
      Math.exp(-Math.pow((y + 0.268) / 0.015, 2)) *
      (z > 0.35 ? 1 : 0);
    const lowerLip =
      Math.exp(-Math.pow(x / 0.095, 2)) *
      Math.exp(-Math.pow((y + 0.302) / 0.030, 2)) *
      (z > 0.35 ? 1 : 0);
    z += -philtrum * 0.022 + upperLip * 0.045 - lipPart * 0.034 + lowerLip * 0.048;

    // Chin prominence & sub-labial dip
    const chinDip =
      Math.exp(-Math.pow(x / 0.095, 2)) *
      Math.exp(-Math.pow((y + 0.355) / 0.035, 2)) *
      (z > 0.32 ? 1 : 0);
    const chinMask =
      Math.exp(-Math.pow(x / 0.14, 2)) *
      Math.exp(-Math.pow((y + 0.44) / 0.1, 2)) *
      (z > 0.2 ? 1 : 0);
    z += -chinDip * 0.028 + chinMask * 0.07;

    // Occiput roundness at back of head
    if (z < -0.15 && y > -0.1 && y < 0.35) {
      z -= 0.045;
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildHakamaPleatGeometry(length: number, topW: number, botW: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-topW * 0.5, 0);
  shape.lineTo(topW * 0.5, 0);
  shape.quadraticCurveTo(botW * 0.52, -length * 0.55, botW * 0.5, -length);
  shape.quadraticCurveTo(0, -length - 0.06, -botW * 0.5, -length);
  shape.quadraticCurveTo(-botW * 0.52, -length * 0.55, -topW * 0.5, 0);

  return new THREE.ExtrudeGeometry(shape, {
    steps: 2,
    depth: 0.085,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.024,
    bevelSegments: 3,
  });
}

function buildKimonoSleeveGeometry(len: number, drop: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.48);
  shape.quadraticCurveTo(len * 0.52, 0.5, len, 0.36);
  shape.quadraticCurveTo(len + 0.04, -drop * 0.38, len * 0.94, -drop * 0.72);
  shape.quadraticCurveTo(len * 0.58, -drop, 0.18, -drop);
  shape.quadraticCurveTo(-0.08, -drop * 0.88, -0.06, -drop * 0.25);
  shape.quadraticCurveTo(-0.06, 0.24, 0, 0.48);

  return new THREE.ExtrudeGeometry(shape, {
    steps: 3,
    depth: 0.46,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.1,
    bevelSegments: 4,
  });
}

function buildLapelStripGeometry(length: number, width: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-width * 0.5, 0);
  shape.lineTo(width * 0.5, 0);
  shape.quadraticCurveTo(width * 0.58, -length * 0.5, width * 0.44, -length);
  shape.lineTo(-width * 0.44, -length);
  shape.quadraticCurveTo(-width * 0.56, -length * 0.5, -width * 0.5, 0);

  return new THREE.ExtrudeGeometry(shape, {
    steps: 2,
    depth: 0.09,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.025,
    bevelSegments: 3,
  });
}

function buildPalmGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.18, 0.02);
  shape.quadraticCurveTo(0, -0.04, 0.18, 0.02);
  shape.quadraticCurveTo(0.24, 0.2, 0.22, 0.41);
  shape.quadraticCurveTo(0.08, 0.48, 0, 0.47);
  shape.quadraticCurveTo(-0.1, 0.48, -0.22, 0.39);
  shape.quadraticCurveTo(-0.24, 0.2, -0.18, 0.02);

  return new THREE.ExtrudeGeometry(shape, {
    steps: 1,
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.035,
    bevelSegments: 3,
  });
}

interface FingerRig {
  basePivot: THREE.Group;
  midPivot: THREE.Group;
  tipPivot: THREE.Group;
}

export function createKimonoOpponent(anisotropy = 4): OpponentRig {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // --- Textures ---
  const makeSilkTex = (base: string, stripe: string | null, repX: number, repY: number, brocade = false) => {
    const tex = track(new THREE.CanvasTexture(createSilkWeaveCanvas(base, stripe, 256, brocade)));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repX, repY);
    tex.anisotropy = anisotropy;
    return tex;
  };

  const haoriTex = makeSilkTex('#151822', null, 4, 4);
  const kimonoTex = makeSilkTex('#1a2538', '#22314a', 5, 5);
  const hakamaTex = makeSilkTex('#1f2430', '#5a6476', 7, 3);
  const zabutonTex = makeSilkTex('#6a562a', null, 4, 4, true);

  const skinTex = track(new THREE.CanvasTexture(createFaceSkinCanvas(512)));
  skinTex.colorSpace = THREE.SRGBColorSpace;
  skinTex.anisotropy = anisotropy;

  const irisTex = track(new THREE.CanvasTexture(createIrisCanvas(128)));
  irisTex.colorSpace = THREE.SRGBColorSpace;

  const kamonTex = track(new THREE.CanvasTexture(createKamonCanvas(128)));
  kamonTex.colorSpace = THREE.SRGBColorSpace;

  // --- Physically-Based Materials ---
  const haoriMat = track(
    new THREE.MeshPhysicalMaterial({
      map: haoriTex,
      roughness: 0.78,
      metalness: 0.04,
      sheen: 0.55,
      sheenRoughness: 0.62,
      sheenColor: new THREE.Color('#30384e'),
    }),
  );

  const kimonoMat = track(
    new THREE.MeshPhysicalMaterial({
      map: kimonoTex,
      roughness: 0.72,
      metalness: 0.04,
      sheen: 0.45,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color('#334668'),
    }),
  );

  const hakamaMat = track(
    new THREE.MeshPhysicalMaterial({
      map: hakamaTex,
      roughness: 0.62,
      metalness: 0.08,
      sheen: 0.5,
      sheenRoughness: 0.58,
      sheenColor: new THREE.Color('#748096'),
    }),
  );

  const zabutonMat = track(
    new THREE.MeshPhysicalMaterial({
      map: zabutonTex,
      roughness: 0.8,
      metalness: 0.04,
      sheen: 0.48,
      sheenRoughness: 0.7,
      sheenColor: new THREE.Color('#9e8344'),
    }),
  );

  const whiteCollarMat = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#f0ece1'),
      roughness: 0.58,
      sheen: 0.35,
      sheenColor: new THREE.Color('#ffffff'),
    }),
  );

  const tabiMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ece7dc'),
      roughness: 0.74,
    }),
  );

  const skinMat = track(
    new THREE.MeshPhysicalMaterial({
      map: skinTex,
      roughness: 0.52,
      metalness: 0.0,
      clearcoat: 0.08,
      clearcoatRoughness: 0.68,
      sheen: 0.16,
      sheenRoughness: 0.8,
      sheenColor: new THREE.Color('#ffcdb0'),
    }),
  );

  const lipMat = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#b67764'),
      roughness: 0.42,
      clearcoat: 0.22,
      clearcoatRoughness: 0.4,
    }),
  );

  const nailMat = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#e8cbb9'),
      roughness: 0.28,
      clearcoat: 0.45,
    }),
  );

  const darkHairMat = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#1f2025'),
      roughness: 0.52,
      metalness: 0.08,
      sheen: 0.45,
      sheenColor: new THREE.Color('#6a7080'),
    }),
  );

  const silverHairMat = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#7c8290'),
      roughness: 0.48,
      metalness: 0.1,
      sheen: 0.5,
      sheenColor: new THREE.Color('#b8bec9'),
    }),
  );

  const cordMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#dbd4c3'),
      roughness: 0.45,
      metalness: 0.08,
    }),
  );

  const kamonMat = track(
    new THREE.MeshBasicMaterial({
      map: kamonTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );

  const scleraMat = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#f4efe8'),
      roughness: 0.18,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    }),
  );

  const irisMat = track(
    new THREE.MeshBasicMaterial({
      map: irisTex,
    }),
  );

  // ==========================================================
  // 1. SCULPTED ZABUTON CUSHION & SILK CORNER TASSELS
  // ==========================================================
  const zabutonGeo = track(buildSculptedZabutonGeometry());
  const zabutonMesh = new THREE.Mesh(zabutonGeo, zabutonMat);
  zabutonMesh.castShadow = true;
  zabutonMesh.receiveShadow = true;
  group.add(zabutonMesh);

  // Center tufted knot
  const centerKnotGeo = track(new THREE.TorusGeometry(0.11, 0.032, 10, 24));
  centerKnotGeo.rotateX(Math.PI / 2);
  const centerKnot = new THREE.Mesh(centerKnotGeo, cordMat);
  centerKnot.position.set(0, 0.38, 0.05);
  group.add(centerKnot);

  // Corner silk cords & sculpted tassels
  const tasselCapGeo = track(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0, 0.12),
        new THREE.Vector2(0.055, 0.08),
        new THREE.Vector2(0.085, -0.02),
        new THREE.Vector2(0.11, -0.22),
        new THREE.Vector2(0.04, -0.23),
        new THREE.Vector2(0, -0.22),
      ],
      16,
    ),
  );
  const cornerRingGeo = track(new THREE.TorusGeometry(0.065, 0.022, 8, 16));
  const corners: [number, number][] = [
    [-2.42, -2.42],
    [2.42, -2.42],
    [-2.42, 2.42],
    [2.42, 2.42],
  ];
  for (const [cx, cz] of corners) {
    const knot = new THREE.Mesh(cornerRingGeo, cordMat);
    knot.position.set(cx * 0.96, 0.16, cz * 0.96);
    knot.rotation.set(Math.PI / 3, Math.atan2(cx, cz), 0);
    group.add(knot);

    const tassel = new THREE.Mesh(tasselCapGeo, cordMat);
    tassel.position.set(cx * 1.01, 0.15, cz * 1.01);
    tassel.rotation.z = cx > 0 ? -0.35 : 0.35;
    tassel.rotation.x = cz > 0 ? 0.35 : -0.35;
    tassel.castShadow = true;
    group.add(tassel);
  }

  // ==========================================================
  // 2. SEIZA LOWER BODY, TABI SOCKS & HAKAMA FOLDS (Zero Boxes)
  // ==========================================================
  const lowerBody = new THREE.Group();
  lowerBody.position.set(0, 0.36, 0);
  group.add(lowerBody);

  // Sculpted seated pelvis & Hakama skirt base (LatheGeometry)
  const hakamaBaseGeo = track(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.1, 0.0),
        new THREE.Vector2(1.52, 0.05),
        new THREE.Vector2(1.56, 0.72),
        new THREE.Vector2(1.42, 1.48),
        new THREE.Vector2(1.16, 2.02),
        new THREE.Vector2(0.1, 2.02),
      ],
      32,
    ),
  );
  hakamaBaseGeo.scale(1.06, 1, 0.88);
  const hakamaBase = new THREE.Mesh(hakamaBaseGeo, hakamaMat);
  hakamaBase.position.set(0, 0.14, -0.35);
  hakamaBase.castShadow = true;
  hakamaBase.receiveShadow = true;
  lowerBody.add(hakamaBase);

  // Sculpted Seiza thighs & knees resting forward onto zabuton
  const thighGeo = track(new THREE.SphereGeometry(0.84, 28, 22));
  thighGeo.scale(0.98, 0.76, 1.72);
  for (const s of [-1, 1]) {
    const thigh = new THREE.Mesh(thighGeo, hakamaMat);
    thigh.position.set(s * 0.88, 0.62, 0.68);
    thigh.rotation.set(0.08, s * 0.24, s * -0.05);
    thigh.castShadow = true;
    thigh.receiveShadow = true;
    lowerBody.add(thigh);
  }

  // Layered curved Hakama front pleats (前襞 - beveled ExtrudeGeometry, zero boxes)
  const pleatGeo = track(buildHakamaPleatGeometry(1.55, 0.34, 0.42));
  for (let i = -2; i <= 2; i++) {
    const pleat = new THREE.Mesh(pleatGeo, hakamaMat);
    const angle = i * 0.17;
    pleat.position.set(i * 0.27, 1.98, 0.8 + (2 - Math.abs(i)) * 0.06);
    pleat.rotation.set(-0.56, angle, -angle * 0.25);
    pleat.castShadow = true;
    pleat.receiveShadow = true;
    lowerBody.add(pleat);
  }

  // Sculpted White Tabi Socks tucked behind
  const tabiFootGeo = track(new THREE.SphereGeometry(0.32, 20, 16));
  tabiFootGeo.scale(0.86, 0.68, 1.65);
  const tabiCuffGeo = track(new THREE.CylinderGeometry(0.24, 0.27, 0.32, 18));
  for (const s of [-1, 1]) {
    const foot = new THREE.Mesh(tabiFootGeo, tabiMat);
    foot.position.set(s * 0.62, 0.22, -1.62);
    foot.rotation.set(-0.18, s * 0.18, 0);
    foot.castShadow = true;
    lowerBody.add(foot);

    const cuff = new THREE.Mesh(tabiCuffGeo, tabiMat);
    cuff.position.set(s * 0.64, 0.42, -1.36);
    cuff.rotation.x = 0.55;
    lowerBody.add(cuff);
  }

  // ==========================================================
  // 3. TORSO PIVOT: KIMONO (左前), HAORI, COLLARS & KAMON
  // ==========================================================
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 2.38, -0.35);
  torsoPivot.rotation.x = 0.07;
  group.add(torsoPivot);

  // Anatomical contoured torso form (LatheGeometry)
  const torsoBodyGeo = track(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.05, -0.15),
        new THREE.Vector2(1.18, 0.0),
        new THREE.Vector2(1.26, 0.68),
        new THREE.Vector2(1.38, 1.38),
        new THREE.Vector2(1.52, 2.02),
        new THREE.Vector2(1.26, 2.32),
        new THREE.Vector2(0.55, 2.48),
        new THREE.Vector2(0.05, 2.48),
      ],
      36,
    ),
  );
  torsoBodyGeo.scale(1.06, 1, 0.72);
  const kimonoCore = new THREE.Mesh(torsoBodyGeo, kimonoMat);
  kimonoCore.castShadow = true;
  kimonoCore.receiveShadow = true;
  torsoPivot.add(kimonoCore);

  // Crisp White Han'eri inner collar (sculpted curved TubeGeometry)
  const haneriCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.34, 2.46, 0.24),
    new THREE.Vector3(-0.32, 2.26, 0.62),
    new THREE.Vector3(0.0, 1.66, 0.94),
    new THREE.Vector3(0.32, 2.26, 0.62),
    new THREE.Vector3(0.34, 2.46, 0.24),
  ]);
  const haneriTube = new THREE.Mesh(
    track(new THREE.TubeGeometry(haneriCurve, 36, 0.068, 12, false)),
    whiteCollarMat,
  );
  haneriTube.castShadow = true;
  torsoPivot.add(haneriTube);

  // Overlapping Kimono Eri lapels (左前: viewer's right / wearer's left lapel forward!)
  const kimonoLapelGeo = track(buildLapelStripGeometry(1.18, 0.24));
  const rightLapel = new THREE.Mesh(kimonoLapelGeo, kimonoMat);
  rightLapel.position.set(0.34, 2.38, 0.56);
  rightLapel.rotation.set(-0.4, 0.22, -0.42);
  rightLapel.castShadow = true;
  torsoPivot.add(rightLapel);

  const leftLapel = new THREE.Mesh(kimonoLapelGeo, kimonoMat);
  leftLapel.position.set(-0.34, 2.38, 0.6);
  leftLapel.rotation.set(-0.42, -0.22, 0.44);
  leftLapel.castShadow = true;
  torsoPivot.add(leftLapel);

  // Sculpted Haori Outer Jacket Side Panels (curved shoulders + draped sides)
  const haoriShellGeo = track(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(1.24, -0.25),
        new THREE.Vector2(1.33, 0.55),
        new THREE.Vector2(1.45, 1.35),
        new THREE.Vector2(1.58, 2.02),
        new THREE.Vector2(1.32, 2.34),
        new THREE.Vector2(0.56, 2.48),
      ],
      36,
      Math.PI * 0.22,
      Math.PI * 1.56,
    ),
  );
  haoriShellGeo.scale(1.07, 1, 0.74);
  const haoriShell = new THREE.Mesh(haoriShellGeo, haoriMat);
  haoriShell.castShadow = true;
  haoriShell.receiveShadow = true;
  torsoPivot.add(haoriShell);

  // Rolled Haori Collar (返り衿) - sculpted TubeGeometry draping down front edges
  const haoriCollarCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.62, 0.15, 0.96),
    new THREE.Vector3(-0.62, 1.15, 0.95),
    new THREE.Vector3(-0.56, 2.08, 0.72),
    new THREE.Vector3(-0.42, 2.46, 0.08),
    new THREE.Vector3(0.0, 2.49, -0.45),
    new THREE.Vector3(0.42, 2.46, 0.08),
    new THREE.Vector3(0.56, 2.08, 0.72),
    new THREE.Vector3(0.62, 1.15, 0.95),
    new THREE.Vector3(0.62, 0.15, 0.96),
  ]);
  const haoriCollar = new THREE.Mesh(
    track(new THREE.TubeGeometry(haoriCollarCurve, 56, 0.11, 14, false)),
    haoriMat,
  );
  haoriCollar.castShadow = true;
  torsoPivot.add(haoriCollar);

  // Braided Haori-himo (羽織紐) front silk cord + pearl toggle
  const himoCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.54, 1.38, 0.99),
    new THREE.Vector3(-0.24, 1.32, 1.07),
    new THREE.Vector3(0.0, 1.3, 1.1),
    new THREE.Vector3(0.24, 1.32, 1.07),
    new THREE.Vector3(0.54, 1.38, 0.99),
  ]);
  const himoMesh = new THREE.Mesh(
    track(new THREE.TubeGeometry(himoCurve, 28, 0.036, 10, false)),
    cordMat,
  );
  himoMesh.castShadow = true;
  torsoPivot.add(himoMesh);

  const toggleGeo = track(new THREE.SphereGeometry(0.068, 16, 12));
  toggleGeo.scale(1.25, 0.85, 0.85);
  const toggleMesh = new THREE.Mesh(toggleGeo, cordMat);
  toggleMesh.position.set(0, 1.3, 1.12);
  torsoPivot.add(toggleMesh);

  // Subtle Traditional Kamon Crests (Chest L/R + Back Center)
  const kamonPlaneGeo = track(new THREE.PlaneGeometry(0.26, 0.26));
  const kamonLeft = new THREE.Mesh(kamonPlaneGeo, kamonMat);
  kamonLeft.position.set(-0.96, 1.72, 0.86);
  kamonLeft.rotation.y = -0.5;
  kamonLeft.rotation.x = -0.1;
  torsoPivot.add(kamonLeft);

  const kamonRight = new THREE.Mesh(kamonPlaneGeo, kamonMat);
  kamonRight.position.set(0.96, 1.72, 0.86);
  kamonRight.rotation.y = 0.5;
  kamonRight.rotation.x = -0.1;
  torsoPivot.add(kamonRight);

  const kamonBack = new THREE.Mesh(kamonPlaneGeo, kamonMat);
  kamonBack.position.set(0, 1.88, -1.04);
  kamonBack.rotation.y = Math.PI;
  torsoPivot.add(kamonBack);

  // ==========================================================
  // 4. NECK, HIGH-RES SCULPTED HEAD, FACE, EARS & LAYERED HAIR
  // ==========================================================
  const neckGeo = track(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.05, 0.0),
        new THREE.Vector2(0.46, 0.02),
        new THREE.Vector2(0.36, 0.25),
        new THREE.Vector2(0.35, 0.58),
        new THREE.Vector2(0.38, 0.78),
        new THREE.Vector2(0.05, 0.78),
      ],
      28,
    ),
  );
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.set(0, 2.25, 0.04);
  neck.castShadow = true;
  torsoPivot.add(neck);

  // Subtle Adam's apple contour
  const adamsApple = new THREE.Mesh(track(new THREE.SphereGeometry(0.065, 14, 10)), skinMat);
  adamsApple.scale.set(0.85, 0.75, 1.0);
  adamsApple.position.set(0, 2.66, 0.36);
  torsoPivot.add(adamsApple);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 2.94, 0.08);
  torsoPivot.add(headPivot);

  // High-res Sculpted Head (64x48 deformed skull + facial landmarks)
  const headGeo = track(buildSculptedHeadGeometry());
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.position.y = 0.44;
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headPivot.add(headMesh);

  // Subtle lip tint mesh hugging sculpted mouth contour
  const lipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.115, 0.175, 0.53),
    new THREE.Vector3(-0.045, 0.184, 0.578),
    new THREE.Vector3(0.0, 0.178, 0.586),
    new THREE.Vector3(0.045, 0.184, 0.578),
    new THREE.Vector3(0.115, 0.175, 0.53),
  ]);
  const upperLipAccent = new THREE.Mesh(
    track(new THREE.TubeGeometry(lipCurve, 20, 0.015, 8, false)),
    lipMat,
  );
  headPivot.add(upperLipAccent);

  const lowerLipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.095, 0.16, 0.538),
    new THREE.Vector3(0.0, 0.145, 0.582),
    new THREE.Vector3(0.095, 0.16, 0.538),
  ]);
  const lowerLipAccent = new THREE.Mesh(
    track(new THREE.TubeGeometry(lowerLipCurve, 16, 0.017, 8, false)),
    lipMat,
  );
  headPivot.add(lowerLipAccent);

  // Sculpted Multi-part Ears (outer helix rim + inner bowl + lobe)
  const earRimGeo = track(new THREE.TorusGeometry(0.105, 0.028, 10, 20, Math.PI * 1.45));
  const earBowlGeo = track(new THREE.SphereGeometry(0.085, 14, 12));
  earBowlGeo.scale(0.55, 1.15, 0.45);
  const earLobeGeo = track(new THREE.SphereGeometry(0.048, 12, 10));
  for (const s of [-1, 1]) {
    const earGroup = new THREE.Group();
    earGroup.position.set(s * 0.535, 0.41, -0.02);
    earGroup.rotation.y = s * 0.34;
    earGroup.rotation.z = s * -0.08;

    const rim = new THREE.Mesh(earRimGeo, skinMat);
    rim.rotation.set(0, Math.PI / 2, -0.7);
    rim.castShadow = true;
    earGroup.add(rim);

    const bowl = new THREE.Mesh(earBowlGeo, skinMat);
    bowl.position.set(s * -0.018, 0.0, 0.0);
    earGroup.add(bowl);

    const lobe = new THREE.Mesh(earLobeGeo, skinMat);
    lobe.position.set(0, -0.105, 0.01);
    earGroup.add(lobe);

    headPivot.add(earGroup);
  }

  // Detailed Eyes (Sclera, Textured Iris, Specular Cornea, Curved Eyelids & Brows)
  const scleraGeo = track(new THREE.SphereGeometry(0.072, 20, 16));
  const irisGeo = track(new THREE.CircleGeometry(0.042, 20));
  const corneaGeo = track(new THREE.SphereGeometry(0.045, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.4));
  const corneaMat = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0.05,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.2,
    }),
  );

  for (const s of [-1, 1]) {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(s * 0.205, 0.505, 0.468);
    eyeGroup.rotation.y = s * 0.14;
    eyeGroup.rotation.x = 0.06;

    const sclera = new THREE.Mesh(scleraGeo, scleraMat);
    sclera.scale.set(1.12, 0.84, 0.85);
    eyeGroup.add(sclera);

    const iris = new THREE.Mesh(irisGeo, irisMat);
    iris.position.set(0, 0, 0.061);
    eyeGroup.add(iris);

    const cornea = new THREE.Mesh(corneaGeo, corneaMat);
    cornea.rotation.x = Math.PI / 2;
    cornea.position.set(0, 0, 0.032);
    eyeGroup.add(cornea);

    // Sculpted upper eyelid fold
    const upperLidCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.082, 0.012, 0.038),
      new THREE.Vector3(-0.03, 0.042, 0.066),
      new THREE.Vector3(0.03, 0.042, 0.066),
      new THREE.Vector3(0.082, 0.01, 0.038),
    ]);
    const upperLid = new THREE.Mesh(
      track(new THREE.TubeGeometry(upperLidCurve, 16, 0.013, 8, false)),
      skinMat,
    );
    eyeGroup.add(upperLid);

    // Subtle lower eyelid contour
    const lowerLidCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.075, -0.018, 0.035),
      new THREE.Vector3(0.0, -0.036, 0.06),
      new THREE.Vector3(0.075, -0.018, 0.035),
    ]);
    const lowerLid = new THREE.Mesh(
      track(new THREE.TubeGeometry(lowerLidCurve, 12, 0.009, 6, false)),
      skinMat,
    );
    eyeGroup.add(lowerLid);

    headPivot.add(eyeGroup);

    // Natural curved salt-and-pepper Eyebrows (TubeGeometry)
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.085, 0.605, 0.52),
      new THREE.Vector3(s * 0.195, 0.625, 0.515),
      new THREE.Vector3(s * 0.305, 0.598, 0.455),
    ]);
    const brow = new THREE.Mesh(
      track(new THREE.TubeGeometry(browCurve, 14, 0.019, 8, false)),
      darkHairMat,
    );
    headPivot.add(brow);
  }

  // Organic Sculpted Hair Cap + Swept TubeGeometry Locks & Silver Temple Strands (Zero Boxes)
  const hairCapGeo = track(
    new THREE.SphereGeometry(0.605, 44, 32, 0, Math.PI * 2, 0, Math.PI * 0.68),
  );
  const hPos = hairCapGeo.attributes.position;
  for (let i = 0; i < hPos.count; i++) {
    let x = hPos.getX(i);
    let y = hPos.getY(i);
    let z = hPos.getZ(i);
    y *= 1.12;
    x *= 0.91;
    // Swept hairline cutback across forehead/face
    if (z > 0.15 && y < 0.25) {
      z *= 0.72;
    }
    if (z < -0.1) {
      z -= 0.04;
    }
    hPos.setXYZ(i, x, y, z);
  }
  hairCapGeo.computeVertexNormals();
  const hairCap = new THREE.Mesh(hairCapGeo, darkHairMat);
  hairCap.position.set(0, 0.48, -0.02);
  hairCap.rotation.x = -0.22;
  hairCap.castShadow = true;
  headPivot.add(hairCap);

  // Swept crown/side/nape hair locks (TubeGeometry strands for realistic silhouette)
  const lockSpecs: { pts: [number, number, number][]; r: number; silver?: boolean }[] = [
    // Swept front/side parted locks
    {
      pts: [
        [-0.08, 1.07, 0.18],
        [-0.28, 1.01, 0.34],
        [-0.44, 0.85, 0.34],
        [-0.51, 0.64, 0.21],
      ],
      r: 0.068,
    },
    {
      pts: [
        [0.06, 1.08, 0.2],
        [0.24, 1.03, 0.35],
        [0.42, 0.87, 0.35],
        [0.5, 0.66, 0.22],
      ],
      r: 0.072,
    },
    {
      pts: [
        [0.0, 1.12, 0.05],
        [0.04, 1.08, 0.26],
        [0.14, 0.96, 0.43],
      ],
      r: 0.062,
    },
    {
      pts: [
        [-0.02, 1.12, 0.04],
        [-0.14, 1.06, 0.25],
        [-0.24, 0.92, 0.42],
      ],
      r: 0.058,
    },
    // Silver-grey temple strands (experienced shogi master look)
    {
      pts: [
        [-0.46, 0.78, 0.14],
        [-0.52, 0.61, 0.15],
        [-0.51, 0.44, 0.11],
      ],
      r: 0.036,
      silver: true,
    },
    {
      pts: [
        [0.46, 0.78, 0.14],
        [0.52, 0.61, 0.15],
        [0.51, 0.44, 0.11],
      ],
      r: 0.036,
      silver: true,
    },
    // Tapered back & nape locks
    {
      pts: [
        [-0.25, 0.96, -0.28],
        [-0.3, 0.68, -0.49],
        [-0.24, 0.34, -0.52],
      ],
      r: 0.075,
    },
    {
      pts: [
        [0.25, 0.96, -0.28],
        [0.3, 0.68, -0.49],
        [0.24, 0.34, -0.52],
      ],
      r: 0.075,
    },
    {
      pts: [
        [0.0, 1.0, -0.34],
        [0.0, 0.66, -0.56],
        [0.0, 0.28, -0.54],
      ],
      r: 0.085,
    },
  ];
  for (const spec of lockSpecs) {
    const curve = new THREE.CatmullRomCurve3(spec.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const lockMesh = new THREE.Mesh(
      track(new THREE.TubeGeometry(curve, 16, spec.r, 10, false)),
      spec.silver ? silverHairMat : darkHairMat,
    );
    lockMesh.castShadow = true;
    headPivot.add(lockMesh);
  }

  // ==========================================================
  // 5. LEFT ARM, DROOPING TAMOTO SLEEVE & RESTING HAND
  // ==========================================================
  const leftUpperGeo = track(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.05, 0.0),
        new THREE.Vector2(0.32, 0.05),
        new THREE.Vector2(0.42, 0.8),
        new THREE.Vector2(0.48, 2.2),
        new THREE.Vector2(0.45, 3.0),
        new THREE.Vector2(0.05, 3.05),
      ],
      24,
    ),
  );
  leftUpperGeo.translate(0, -3.05, 0);

  const sleeveDroopGeo = track(buildKimonoSleeveGeometry(2.1, 1.48));
  sleeveDroopGeo.translate(0, 0, -0.23);

  const cuffTrimGeo = track(new THREE.TorusGeometry(0.34, 0.042, 10, 22));
  cuffTrimGeo.rotateX(Math.PI / 2);

  const forearmGeo = track(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.04, 0.0),
        new THREE.Vector2(0.18, 0.04),
        new THREE.Vector2(0.24, 0.6),
        new THREE.Vector2(0.31, 1.8),
        new THREE.Vector2(0.34, 2.55),
        new THREE.Vector2(0.05, 2.6),
      ],
      22,
    ),
  );
  forearmGeo.translate(0, -2.6, 0);

  const palmGeo = track(buildPalmGeometry());
  palmGeo.translate(0, 0, -0.06);

  const buildArticulatedHand = (
    wristParent: THREE.Group,
    isLeft: boolean,
  ): FingerRig[] => {
    const palmMesh = new THREE.Mesh(palmGeo, skinMat);
    palmMesh.castShadow = true;
    wristParent.add(palmMesh);

    const fingerConfigs = [
      // Thumb
      { x: isLeft ? 0.2 : -0.2, y: 0.14, z: 0.02, rz: isLeft ? -0.58 : 0.58, s: 0.92, seg: [0.16, 0.14, 0.11] },
      // Index
      { x: isLeft ? 0.14 : -0.14, y: 0.44, z: 0.0, rz: 0, s: 0.96, seg: [0.22, 0.16, 0.12] },
      // Middle
      { x: 0.0, y: 0.46, z: 0.0, rz: 0, s: 1.0, seg: [0.24, 0.18, 0.13] },
      // Ring
      { x: isLeft ? -0.11 : 0.11, y: 0.43, z: 0.0, rz: 0, s: 0.93, seg: [0.22, 0.16, 0.12] },
      // Pinky
      { x: isLeft ? -0.19 : 0.19, y: 0.37, z: 0.0, rz: 0, s: 0.8, seg: [0.17, 0.13, 0.1] },
    ];

    const rigs: FingerRig[] = [];
    for (const fc of fingerConfigs) {
      const basePivot = new THREE.Group();
      basePivot.position.set(fc.x, fc.y, fc.z);
      basePivot.rotation.z = fc.rz;
      wristParent.add(basePivot);

      const r0 = 0.044 * fc.s;
      const proxGeo = track(new THREE.CapsuleGeometry(r0, fc.seg[0], 6, 12));
      proxGeo.translate(0, fc.seg[0] * 0.5 + r0 * 0.4, 0);
      const proxMesh = new THREE.Mesh(proxGeo, skinMat);
      proxMesh.castShadow = true;
      basePivot.add(proxMesh);

      const midPivot = new THREE.Group();
      midPivot.position.set(0, fc.seg[0] + r0 * 0.65, 0);
      basePivot.add(midPivot);

      const r1 = 0.039 * fc.s;
      const midGeo = track(new THREE.CapsuleGeometry(r1, fc.seg[1], 6, 12));
      midGeo.translate(0, fc.seg[1] * 0.5 + r1 * 0.35, 0);
      const midMesh = new THREE.Mesh(midGeo, skinMat);
      midMesh.castShadow = true;
      midPivot.add(midMesh);

      const tipPivot = new THREE.Group();
      tipPivot.position.set(0, fc.seg[1] + r1 * 0.6, 0);
      midPivot.add(tipPivot);

      const r2 = 0.034 * fc.s;
      const distGeo = track(new THREE.CapsuleGeometry(r2, fc.seg[2], 6, 12));
      distGeo.translate(0, fc.seg[2] * 0.5 + r2 * 0.3, 0);
      const distMesh = new THREE.Mesh(distGeo, skinMat);
      distMesh.castShadow = true;
      tipPivot.add(distMesh);

      // Subtle fingertip nail plate
      const nailGeo = track(new THREE.SphereGeometry(r2 * 0.72, 10, 8));
      nailGeo.scale(0.85, 1.3, 0.35);
      const nailMesh = new THREE.Mesh(nailGeo, nailMat);
      nailMesh.position.set(0, fc.seg[2] + r2 * 0.15, r2 * 0.78);
      tipPivot.add(nailMesh);

      rigs.push({ basePivot, midPivot, tipPivot });
    }
    return rigs;
  };

  // Left Shoulder -> Elbow -> Resting Hand on Left Knee
  const leftShoulder = new THREE.Group();
  leftShoulder.position.set(1.52, 1.98, 0.0);
  leftShoulder.rotation.set(0.28, -0.14, 0.18);
  torsoPivot.add(leftShoulder);

  const lUpper = new THREE.Mesh(leftUpperGeo, haoriMat);
  lUpper.castShadow = true;
  leftShoulder.add(lUpper);

  const lTamoto = new THREE.Mesh(sleeveDroopGeo, haoriMat);
  lTamoto.rotation.z = -Math.PI / 2;
  lTamoto.position.set(0.05, -0.48, 0.0);
  lTamoto.castShadow = true;
  leftShoulder.add(lTamoto);

  const lCuff = new THREE.Mesh(cuffTrimGeo, kimonoMat);
  lCuff.position.set(0, -2.92, 0);
  leftShoulder.add(lCuff);

  const leftElbow = new THREE.Group();
  leftElbow.position.set(0, -3.02, 0);
  leftElbow.rotation.set(-0.78, 0.0, -0.24);
  leftShoulder.add(leftElbow);

  const lForearm = new THREE.Mesh(forearmGeo, haoriMat);
  lForearm.castShadow = true;
  leftElbow.add(lForearm);

  const lWristCuff = new THREE.Mesh(cuffTrimGeo, kimonoMat);
  lWristCuff.scale.setScalar(0.68);
  lWristCuff.position.set(0, -2.42, 0);
  leftElbow.add(lWristCuff);

  const leftWrist = new THREE.Group();
  leftWrist.position.set(0, -2.55, 0);
  leftWrist.rotation.set(0.45, 0.18, 0.15);
  leftElbow.add(leftWrist);

  const leftFingers = buildArticulatedHand(leftWrist, true);
  // Natural relaxed curl on knee
  leftFingers.forEach((f, idx) => {
    const baseC = idx === 0 ? 0.35 : 0.42 + idx * 0.04;
    f.basePivot.rotation.x = -baseC;
    f.midPivot.rotation.x = -0.52;
    f.tipPivot.rotation.x = -0.35;
  });

  // ==========================================================
  // 6. RIGHT ARM (2-BONE IK), DROOPING TAMOTO SLEEVE & PINCH HAND
  // ==========================================================
  const rightShoulderPivot = new THREE.Group();
  rightShoulderPivot.position.set(-1.52, 1.98, 0.0);
  torsoPivot.add(rightShoulderPivot);

  const rUpperGeo = track(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.05, 0.0),
        new THREE.Vector2(0.32, 0.05),
        new THREE.Vector2(0.43, 0.9),
        new THREE.Vector2(0.48, 2.3),
        new THREE.Vector2(0.45, 3.12),
        new THREE.Vector2(0.05, 3.18),
      ],
      24,
    ),
  );
  rUpperGeo.translate(0, -3.18, 0);
  const rUpper = new THREE.Mesh(rUpperGeo, haoriMat);
  rUpper.castShadow = true;
  rightShoulderPivot.add(rUpper);

  const rTamoto = new THREE.Mesh(sleeveDroopGeo, haoriMat);
  rTamoto.rotation.z = -Math.PI / 2;
  rTamoto.position.set(-0.05, -0.48, 0.0);
  rTamoto.castShadow = true;
  rightShoulderPivot.add(rTamoto);

  const rCuff = new THREE.Mesh(cuffTrimGeo, kimonoMat);
  rCuff.position.set(0, -3.02, 0);
  rightShoulderPivot.add(rCuff);

  const rightElbowPivot = new THREE.Group();
  rightElbowPivot.position.set(0, -UPPER_ARM_LEN, 0);
  rightShoulderPivot.add(rightElbowPivot);

  const rForeGeo = track(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.04, 0.0),
        new THREE.Vector2(0.18, 0.05),
        new THREE.Vector2(0.24, 0.68),
        new THREE.Vector2(0.32, 1.9),
        new THREE.Vector2(0.35, 2.75),
        new THREE.Vector2(0.05, 2.8),
      ],
      22,
    ),
  );
  rForeGeo.translate(0, -2.8, 0);
  const rFore = new THREE.Mesh(rForeGeo, haoriMat);
  rFore.castShadow = true;
  rightElbowPivot.add(rFore);

  const rWristCuff = new THREE.Mesh(cuffTrimGeo, kimonoMat);
  rWristCuff.scale.setScalar(0.68);
  rWristCuff.position.set(0, -2.62, 0);
  rightElbowPivot.add(rWristCuff);

  const rightWristPivot = new THREE.Group();
  rightWristPivot.position.set(0, -2.82, 0);
  rightElbowPivot.add(rightWristPivot);

  const rightFingers = buildArticulatedHand(rightWristPivot, false);

  // Orient wrist & fingers along -Y forearm axis so tip at (0, -3.7, 0) reaches worldTarget cleanly
  rightWristPivot.rotation.set(Math.PI, 0, 0);

  // Smooth IK hand tracking
  const currentTargetLocal = new THREE.Vector3(-1.1, 1.0, 1.2);
  let targetInit = false;
  let currentPinch = 0;

  const getRestingKneeTargetWorld = (out: THREE.Vector3): THREE.Vector3 => {
    out.set(-1.12, 1.15, 1.05);
    group.updateMatrixWorld(true);
    return out.applyMatrix4(group.matrixWorld);
  };

  const setRightHandWorldTarget = (
    worldTarget: THREE.Vector3 | null,
    pinch: number,
    dt: number,
  ) => {
    group.updateMatrixWorld(true);
    torsoPivot.updateMatrixWorld(true);

    if (worldTarget) {
      _vA.copy(worldTarget);
    } else {
      getRestingKneeTargetWorld(_vA);
    }

    // Smooth target in torso local space for natural shoulder-to-elbow arc
    torsoPivot.worldToLocal(_vB.copy(_vA));
    if (!targetInit) {
      currentTargetLocal.copy(_vB);
      targetInit = true;
    } else {
      const k = 1 - Math.exp(-Math.min(0.08, Math.max(0.001, dt)) * 11);
      currentTargetLocal.lerp(_vB, k);
    }

    // Subtle body lean toward forward reaches
    const reachForward = THREE.MathUtils.clamp((currentTargetLocal.z - 1.0) / 4.2, 0, 1);
    const goalTorsoX = 0.06 + reachForward * 0.28;
    const goalTorsoZ = THREE.MathUtils.clamp(-currentTargetLocal.x * 0.025, -0.07, 0.07);
    const torsoK = 1 - Math.exp(-Math.min(0.08, Math.max(0.001, dt)) * 6);
    torsoPivot.rotation.x = THREE.MathUtils.lerp(torsoPivot.rotation.x, goalTorsoX, torsoK);
    torsoPivot.rotation.z = THREE.MathUtils.lerp(torsoPivot.rotation.z, goalTorsoZ, torsoK);
    torsoPivot.updateMatrixWorld(true);

    // 2-bone IK in torso local space
    const S = rightShoulderPivot.position;
    _vC.copy(currentTargetLocal); // Goal E
    _dir.subVectors(_vC, S);
    let dist = _dir.length();
    const minReach = 0.9;
    const maxReach = UPPER_ARM_LEN + FOREARM_HAND_LEN - 0.14;
    if (dist < minReach) {
      dist = minReach;
      _dir.normalize().multiplyScalar(dist);
    } else if (dist > maxReach) {
      dist = maxReach;
      _dir.normalize().multiplyScalar(dist);
    }
    _uDir.copy(_dir).normalize();

    // Bend plane outward-downward so elbow never clips torso or board
    _vD.set(-0.52, -0.82, -0.18).normalize();
    _perp.copy(_vD).addScaledVector(_uDir, -_vD.dot(_uDir));
    if (_perp.lengthSq() < 1e-4) {
      _perp.set(-1, 0, 0).addScaledVector(_uDir, -(-_uDir.x));
    }
    _perp.normalize();

    const cosA = THREE.MathUtils.clamp(
      (UPPER_ARM_LEN * UPPER_ARM_LEN + dist * dist - FOREARM_HAND_LEN * FOREARM_HAND_LEN) /
        (2 * UPPER_ARM_LEN * dist),
      -0.98,
      0.98,
    );
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const elbowPos = _vD
      .copy(S)
      .addScaledVector(_uDir, UPPER_ARM_LEN * cosA)
      .addScaledVector(_perp, UPPER_ARM_LEN * sinA);

    const upperVec = _uDir.subVectors(elbowPos, S).normalize();
    const foreVec = _fDir.subVectors(_vC, elbowPos).normalize();

    // Orient shoulder so local -Y points along upperVec
    _quatA.setFromUnitVectors(_DOWN, upperVec);
    // Stabilize twist
    _xAxis.set(0, 0, 1).cross(upperVec);
    if (_xAxis.lengthSq() > 1e-4) {
      _xAxis.normalize();
      _zAxis.crossVectors(_xAxis, upperVec).normalize();
      _vNeg.copy(upperVec).negate();
      _mat4.makeBasis(_xAxis, _vNeg, _zAxis);
      _quatA.setFromRotationMatrix(_mat4);
    }
    rightShoulderPivot.quaternion.copy(_quatA);

    // Orient elbow in shoulder's local space so local -Y points along foreVec
    _quatB.copy(_quatA).invert();
    const localFore = _vLocal.copy(foreVec).applyQuaternion(_quatB).normalize();
    rightElbowPivot.quaternion.setFromUnitVectors(_DOWN, localFore);

    // Finger pinch pose (0 = relaxed on knee, 1 = gripping piece)
    currentPinch = THREE.MathUtils.lerp(currentPinch, THREE.MathUtils.clamp(pinch, 0, 1), torsoK * 1.4);
    const p = currentPinch;
    // Thumb opposes toward index/middle
    rightFingers[0].basePivot.rotation.x = THREE.MathUtils.lerp(-0.35, -0.78, p);
    rightFingers[0].basePivot.rotation.y = THREE.MathUtils.lerp(0.1, 0.52, p);
    rightFingers[0].midPivot.rotation.x = THREE.MathUtils.lerp(-0.4, -0.58, p);
    // Index & Middle pinch slightly bent at distal tip
    rightFingers[1].basePivot.rotation.x = THREE.MathUtils.lerp(-0.42, -0.68, p);
    rightFingers[1].midPivot.rotation.x = THREE.MathUtils.lerp(-0.5, -0.74, p);
    rightFingers[1].tipPivot.rotation.x = THREE.MathUtils.lerp(-0.3, -0.48, p);

    rightFingers[2].basePivot.rotation.x = THREE.MathUtils.lerp(-0.45, -0.7, p);
    rightFingers[2].midPivot.rotation.x = THREE.MathUtils.lerp(-0.52, -0.74, p);
    rightFingers[2].tipPivot.rotation.x = THREE.MathUtils.lerp(-0.32, -0.45, p);

    // Ring & Pinky curl gracefully out of the way when pinching
    rightFingers[3].basePivot.rotation.x = THREE.MathUtils.lerp(-0.5, -0.95, p);
    rightFingers[3].midPivot.rotation.x = THREE.MathUtils.lerp(-0.55, -1.05, p);
    rightFingers[4].basePivot.rotation.x = THREE.MathUtils.lerp(-0.55, -1.1, p);
    rightFingers[4].midPivot.rotation.x = THREE.MathUtils.lerp(-0.55, -1.1, p);
  };

  setRightHandWorldTarget(null, 0, 1);

  return {
    group,
    torsoPivot,
    headPivot,
    rightShoulderPivot,
    rightElbowPivot,
    rightWristPivot,
    setRightHandWorldTarget,
    getRestingKneeTargetWorld,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
