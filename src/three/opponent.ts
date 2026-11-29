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
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(0, y, size, 1);
  }
  for (let x = 0; x < size; x += 3) {
    ctx.fillStyle = x % 6 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.04)';
    ctx.fillRect(x, 0, 1, size);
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

  ctx.fillStyle = '#ddb08d';
  ctx.fillRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.44,
    size * 0.06,
    size * 0.5,
    size * 0.48,
    size * 0.5,
  );
  grad.addColorStop(0, 'rgba(246, 204, 174, 0.28)');
  grad.addColorStop(0.6, 'rgba(218, 165, 128, 0.08)');
  grad.addColorStop(1, 'rgba(154, 102, 74, 0.25)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1800; i++) {
    const x = (i * 7919) % size;
    const y = (i * 6271) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(170, 114, 82, 0.05)' : 'rgba(255, 228, 204, 0.05)';
    ctx.fillRect(x, y, 2, 2);
  }

  return c;
}

function createKamonTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  ctx.strokeStyle = '#efe9dc';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(64, 64, 46, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#efe9dc';
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 - Math.PI / 2;
    ctx.beginPath();
    ctx.arc(64 + Math.cos(a) * 18, 64 + Math.sin(a) * 18, 13, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#151923';
  ctx.beginPath();
  ctx.arc(64, 64, 6, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildSculptedHeadGeometry(): THREE.BufferGeometry {
  // ~2.15 units tall adult Japanese cranium + jawline (1 unit = 10 cm)
  const geo = new THREE.SphereGeometry(0.84, 42, 32);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    y *= 1.26;
    x *= 0.92;

    // Taper lower jaw & chin into natural masculine/adult profile
    if (y < 0.06) {
      const jawT = Math.min(1, Math.abs(y - 0.06) / 1.0);
      x *= 1 - jawT * 0.3;
      if (z > 0) {
        z *= 1 - jawT * 0.14;
      } else {
        z *= 1 - jawT * 0.36;
      }
    }

    // Cheekbone definition & brow ridge
    if (y > -0.14 && y < 0.28 && z > 0.25) {
      z += 0.048 * Math.cos((x / 0.78) * Math.PI * 0.5);
    }
    if (y > 0.22 && y < 0.4 && z > 0.45) {
      z += 0.036 * Math.cos((x / 0.65) * Math.PI * 0.5);
    }
    if (Math.abs(x) > 0.56 && y > 0) {
      x *= 0.94;
    }

    // Eye socket recesses
    if (y > -0.02 && y < 0.24 && z > 0.46) {
      const d = Math.min(
        Math.hypot(x + 0.27, y - 0.11),
        Math.hypot(x - 0.27, y - 0.11),
      );
      if (d < 0.2) {
        z -= (1 - d / 0.2) * 0.065;
      }
    }

    pos.setXYZ(i, x, y, z);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

interface ArticulatedHandRig {
  group: THREE.Group;
  indexPivot: THREE.Group;
  middlePivot: THREE.Group;
  thumbPivot: THREE.Group;
  ringPivot: THREE.Group;
  pinkyPivot: THREE.Group;
}

function buildArticulatedHand(skinMat: THREE.Material, isRight: boolean): ArticulatedHandRig {
  const hand = new THREE.Group();
  const s = isRight ? 1 : -1;

  // Anatomical palm tapering smoothly toward knuckles
  const palmGeo = new THREE.BoxGeometry(0.42, 0.125, 0.48);
  const palm = new THREE.Mesh(palmGeo, skinMat);
  palm.position.set(0, 0, 0.22);
  palm.castShadow = true;
  hand.add(palm);

  // Thumb
  const thumbPivot = new THREE.Group();
  thumbPivot.position.set(-s * 0.21, -0.02, 0.14);
  const thumbSeg1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.16, 6, 10), skinMat);
  thumbSeg1.position.set(-s * 0.04, -0.02, 0.1);
  thumbSeg1.rotation.set(Math.PI * 0.44, -s * 0.35, 0);
  thumbSeg1.castShadow = true;
  thumbPivot.add(thumbSeg1);
  hand.add(thumbPivot);

  const makeFinger = (xOff: number, len: number, radius: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(xOff, 0.01, 0.44);

    const prox = new THREE.Mesh(new THREE.CapsuleGeometry(radius, len * 0.56, 6, 10), skinMat);
    prox.position.set(0, -0.02, len * 0.3);
    prox.rotation.x = Math.PI * 0.56;
    prox.castShadow = true;
    pivot.add(prox);

    const dist = new THREE.Mesh(new THREE.CapsuleGeometry(radius * 0.85, len * 0.44, 6, 10), skinMat);
    dist.position.set(0, -0.1, len * 0.72);
    dist.rotation.x = Math.PI * 0.72;
    dist.castShadow = true;
    pivot.add(dist);

    hand.add(pivot);
    return pivot;
  };

  const indexPivot = makeFinger(-s * 0.14, 0.34, 0.04);
  const middlePivot = makeFinger(-s * 0.045, 0.37, 0.042);
  const ringPivot = makeFinger(s * 0.05, 0.34, 0.039);
  const pinkyPivot = makeFinger(s * 0.145, 0.27, 0.034);

  return { group: hand, indexPivot, middlePivot, thumbPivot, ringPivot, pinkyPivot };
}

/**
 * Builds a life-sized (~84 cm seated height, 1 unit = 10 cm) anatomically sculpted
 * Japanese Shogi Master wearing a Montsuki Haori-Hakama kimono, seated in Seiza on
 * a woven silk Zabuton with full 2-bone analytical arm IK for moving pieces.
 */
export function createKimonoOpponent(maxAnisotropy = 4): OpponentRig {
  const disposables: { dispose: () => void }[] = [];
  const trackTex = (canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    t.anisotropy = Math.min(4, maxAnisotropy);
    disposables.push(t);
    return t;
  };

  const kimonoTex = trackTex(createSilkWeaveCanvas('#202838', null), 5, 5);
  const haoriTex = trackTex(createSilkWeaveCanvas('#141924', null), 5, 5);
  const hakamaTex = trackTex(createSilkWeaveCanvas('#272d3a', '#4f586b'), 6, 3);
  const obiTex = trackTex(createSilkWeaveCanvas('#6d522e', '#927345'), 3, 1);
  const zabutonTex = trackTex(createSilkWeaveCanvas('#491f1a', '#5e2b24'), 3, 3);
  const skinTex = trackTex(createFaceSkinCanvas(), 1, 1);
  const kamonTex = createKamonTexture();
  disposables.push(kamonTex);

  const kimonoMat = new THREE.MeshPhysicalMaterial({
    map: kimonoTex,
    roughness: 0.85,
    metalness: 0.01,
    sheen: 0.42,
    sheenColor: new THREE.Color('#5a6d92'),
    sheenRoughness: 0.65,
  });

  const haoriMat = new THREE.MeshPhysicalMaterial({
    map: haoriTex,
    roughness: 0.87,
    metalness: 0.01,
    sheen: 0.34,
    sheenColor: new THREE.Color('#42516e'),
    sheenRoughness: 0.72,
  });

  const hakamaMat = new THREE.MeshPhysicalMaterial({
    map: hakamaTex,
    roughness: 0.78,
    metalness: 0.03,
    sheen: 0.34,
    sheenColor: new THREE.Color('#6c778e'),
    sheenRoughness: 0.62,
  });

  const obiMat = new THREE.MeshStandardMaterial({
    map: obiTex,
    roughness: 0.72,
    metalness: 0.05,
  });

  const whiteCollarMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ece5d7'),
    roughness: 0.86,
  });

  const zabutonMat = new THREE.MeshPhysicalMaterial({
    map: zabutonTex,
    roughness: 0.88,
    sheen: 0.25,
    sheenColor: new THREE.Color('#7c3b32'),
  });

  const skinMat = new THREE.MeshPhysicalMaterial({
    map: skinTex,
    roughness: 0.56,
    metalness: 0.0,
    sheen: 0.22,
    sheenColor: new THREE.Color('#f0ab8e'),
    sheenRoughness: 0.62,
    clearcoat: 0.03,
    clearcoatRoughness: 0.55,
  });

  const hairMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#222024'),
    roughness: 0.72,
    metalness: 0.05,
  });

  const silverHairMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#7a777d'),
    roughness: 0.68,
    metalness: 0.07,
  });

  disposables.push(
    kimonoMat,
    haoriMat,
    hakamaMat,
    obiMat,
    whiteCollarMat,
    zabutonMat,
    skinMat,
    hairMat,
    silverHairMat,
  );

  const root = new THREE.Group();
  root.name = 'KimonoOpponent';

  // 1. Life-size Zabuton cushion (56 x 56 cm) resting flush on tatami (y = 0)
  const zabGeo = new THREE.BoxGeometry(5.6, 0.46, 5.6, 16, 4, 16);
  const zPos = zabGeo.attributes.position;
  for (let i = 0; i < zPos.count; i++) {
    const x = zPos.getX(i);
    const y = zPos.getY(i);
    const z = zPos.getZ(i);
    const edgeFactor = Math.max(Math.abs(x), Math.abs(z)) / 2.8;
    if (y > 0) {
      zPos.setY(i, y + (1 - edgeFactor * edgeFactor) * 0.2);
    }
    if (edgeFactor > 0.75) {
      zPos.setY(i, zPos.getY(i) * (1 - (edgeFactor - 0.75) * 1.45));
    }
  }
  zPos.needsUpdate = true;
  zabGeo.computeVertexNormals();
  const zabuton = new THREE.Mesh(zabGeo, zabutonMat);
  zabuton.position.y = 0.25;
  zabuton.castShadow = true;
  zabuton.receiveShadow = true;
  root.add(zabuton);

  const tasselGeo = new THREE.ConeGeometry(0.11, 0.36, 8);
  for (const [tx, tz] of [
    [-2.74, -2.74],
    [2.74, -2.74],
    [-2.74, 2.74],
    [2.74, 2.74],
  ]) {
    const tassel = new THREE.Mesh(tasselGeo, obiMat);
    tassel.position.set(tx, 0.14, tz);
    tassel.rotation.set(tz > 0 ? 0.45 : -0.45, 0, tx > 0 ? -0.45 : 0.45);
    root.add(tassel);
  }

  // 2. Seated Seiza Lower Body & Pleated Hakama (y = 0.45 .. 2.75)
  const lowerGroup = new THREE.Group();
  root.add(lowerGroup);

  const hipBlock = new THREE.Mesh(
    new THREE.CylinderGeometry(1.36, 1.82, 1.5, 24),
    hakamaMat,
  );
  hipBlock.scale.set(1.18, 1.0, 0.88);
  hipBlock.position.set(0, 1.75, -0.22);
  hipBlock.castShadow = true;
  hipBlock.receiveShadow = true;
  lowerGroup.add(hipBlock);

  for (const sideSign of [-1, 1]) {
    const thigh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.68, 1.78, 10, 20),
      hakamaMat,
    );
    thigh.position.set(sideSign * 0.98, 1.08, 0.72);
    thigh.rotation.set(Math.PI * 0.46, sideSign * 0.16, 0);
    thigh.scale.set(1.08, 1.0, 0.92);
    thigh.castShadow = true;
    thigh.receiveShadow = true;
    lowerGroup.add(thigh);

    // White Tabi socks tucked neatly behind Seiza
    const tabi = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.22, 0.46, 8, 14),
      whiteCollarMat,
    );
    tabi.position.set(sideSign * 0.58, 0.72, -1.48);
    tabi.rotation.x = Math.PI * 0.42;
    lowerGroup.add(tabi);
  }

  // Seven crisp Sendai-hira Hakama pleats across the lap
  for (let p = -3; p <= 3; p++) {
    const pleat = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 1.38, 1.15),
      hakamaMat,
    );
    pleat.position.set(p * 0.34, 1.34, 0.86 - Math.abs(p) * 0.05);
    pleat.rotation.x = -0.82;
    pleat.rotation.y = p * 0.06;
    pleat.castShadow = true;
    pleat.receiveShadow = true;
    lowerGroup.add(pleat);
  }

  // 3. Torso Pivot (at waist y = 2.38)
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 2.38, -0.15);
  root.add(torsoPivot);

  const obi = new THREE.Mesh(
    new THREE.CylinderGeometry(1.26, 1.38, 0.76, 28),
    obiMat,
  );
  obi.scale.set(1.16, 1.0, 0.8);
  obi.position.y = 0.2;
  obi.castShadow = true;
  torsoPivot.add(obi);

  // Anatomical Kimono Torso (~44 cm shoulder width, 3.8 units to shoulder top)
  const torsoProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(1.22, 0.15),
    new THREE.Vector2(1.32, 1.05),
    new THREE.Vector2(1.46, 2.2),
    new THREE.Vector2(1.52, 2.95),
    new THREE.Vector2(1.12, 3.65),
    new THREE.Vector2(0.46, 3.92),
    new THREE.Vector2(0.0, 3.92),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 32);
  const torsoMesh = new THREE.Mesh(torsoGeo, kimonoMat);
  torsoMesh.scale.set(1.22, 1.0, 0.72);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoPivot.add(torsoMesh);

  // Haori outer jacket panels + folded collar
  for (const s of [-1, 1]) {
    const haoriPanel = new THREE.Mesh(
      new THREE.CylinderGeometry(
        1.5,
        1.42,
        3.55,
        20,
        1,
        false,
        s < 0 ? 0.34 : Math.PI * 0.58,
        Math.PI * 0.92,
      ),
      haoriMat,
    );
    haoriPanel.scale.set(1.26, 1.0, 0.76);
    haoriPanel.position.set(s * 0.06, 1.92, -0.02);
    haoriPanel.castShadow = true;
    haoriPanel.receiveShadow = true;
    torsoPivot.add(haoriPanel);
  }

  const haoriBack = new THREE.Mesh(
    new THREE.CylinderGeometry(1.52, 1.44, 3.58, 24, 1, false, Math.PI * 0.65, Math.PI * 0.7),
    haoriMat,
  );
  haoriBack.scale.set(1.26, 1.0, 0.76);
  haoriBack.position.set(0, 1.92, -0.05);
  haoriBack.castShadow = true;
  torsoPivot.add(haoriBack);

  // Inner white Han'eri collar & overlapping left-over-right kimono lapels (左前)
  const haneriLeft = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.32, 0.15), whiteCollarMat);
  haneriLeft.position.set(0.14, 3.45, 0.75);
  haneriLeft.rotation.set(-0.22, -0.18, 0.36);
  torsoPivot.add(haneriLeft);

  const haneriRight = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.32, 0.15), whiteCollarMat);
  haneriRight.position.set(-0.14, 3.45, 0.75);
  haneriRight.rotation.set(-0.22, 0.18, -0.36);
  torsoPivot.add(haneriRight);

  const kimonoLapelR = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.45, 0.18), kimonoMat);
  kimonoLapelR.position.set(-0.24, 2.6, 0.86);
  kimonoLapelR.rotation.set(-0.14, 0.16, -0.28);
  torsoPivot.add(kimonoLapelR);

  const kimonoLapelL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.55, 0.2), kimonoMat);
  kimonoLapelL.position.set(0.23, 2.58, 0.91);
  kimonoLapelL.rotation.set(-0.14, -0.16, 0.3);
  torsoPivot.add(kimonoLapelL);

  // Haori-himo braided white silk cord across chest
  const himo = new THREE.Mesh(
    new THREE.TorusGeometry(0.45, 0.045, 8, 22, Math.PI * 0.76),
    whiteCollarMat,
  );
  himo.position.set(0, 2.64, 1.0);
  himo.rotation.set(Math.PI * 0.55, 0, Math.PI * 0.12);
  torsoPivot.add(himo);

  // Kamon family crests
  const kamonMat = new THREE.MeshBasicMaterial({
    map: kamonTex,
    transparent: true,
    depthWrite: false,
  });
  disposables.push(kamonMat);
  const kamonGeo = new THREE.PlaneGeometry(0.26, 0.26);
  for (const [kx, ky, kz, ry] of [
    [-0.78, 3.04, 1.01, -0.32],
    [0.78, 3.04, 1.01, 0.32],
  ]) {
    const crest = new THREE.Mesh(kamonGeo, kamonMat);
    crest.position.set(kx, ky, kz);
    crest.rotation.y = ry;
    torsoPivot.add(crest);
  }

  // 4. Left Arm (resting calmly on left knee)
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-1.68, 3.25, 0.05);
  torsoPivot.add(leftArmPivot);

  const lShoulder = new THREE.Mesh(new THREE.SphereGeometry(0.5, 18, 14), haoriMat);
  lShoulder.castShadow = true;
  leftArmPivot.add(lShoulder);

  const lSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.54, 1.72, 18), haoriMat);
  lSleeve.position.set(-0.12, -0.82, 0.26);
  lSleeve.rotation.set(-0.32, 0, -0.12);
  lSleeve.castShadow = true;
  leftArmPivot.add(lSleeve);

  const lTamoto = new THREE.Mesh(new THREE.BoxGeometry(0.44, 1.85, 1.38), haoriMat);
  lTamoto.position.set(-0.18, -1.45, 0.14);
  lTamoto.rotation.set(-0.18, 0, -0.08);
  lTamoto.castShadow = true;
  leftArmPivot.add(lTamoto);

  const lCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.34, 0.44, 16), kimonoMat);
  lCuff.position.set(0.14, -1.66, 0.94);
  lCuff.rotation.set(Math.PI * 0.38, 0.24, 0);
  leftArmPivot.add(lCuff);

  const lWrist = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.32, 14), skinMat);
  lWrist.position.set(0.28, -1.8, 1.24);
  lWrist.rotation.set(Math.PI * 0.42, 0.24, 0);
  leftArmPivot.add(lWrist);

  const leftHandRig = buildArticulatedHand(skinMat, false);
  leftHandRig.group.position.set(0.36, -1.88, 1.35);
  leftHandRig.group.rotation.set(0.22, 0.22, -0.08);
  leftArmPivot.add(leftHandRig.group);

  // 5. Articulated Right Arm (2-bone Analytical IK for reaching and placing pieces)
  const rightShoulderPivot = new THREE.Group();
  rightShoulderPivot.position.set(1.68, 3.25, 0.05);
  torsoPivot.add(rightShoulderPivot);

  const rShoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.5, 18, 14), haoriMat);
  rShoulderCap.castShadow = true;
  rightShoulderPivot.add(rShoulderCap);

  // Upper arm extending along local -Y (0 .. -UPPER_ARM_LEN)
  const rUpperSleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.46, 0.56, UPPER_ARM_LEN * 0.95, 18),
    haoriMat,
  );
  rUpperSleeve.position.set(0, -UPPER_ARM_LEN * 0.48, 0);
  rUpperSleeve.castShadow = true;
  rightShoulderPivot.add(rUpperSleeve);

  // Hanging Tamoto kimono sleeve pouch attached under upper arm
  const rTamoto = new THREE.Mesh(new THREE.BoxGeometry(0.44, 1.85, 1.32), haoriMat);
  rTamoto.position.set(0.05, -UPPER_ARM_LEN * 0.65, -0.38);
  rTamoto.castShadow = true;
  rightShoulderPivot.add(rTamoto);

  const rightElbowPivot = new THREE.Group();
  rightElbowPivot.position.set(0, -UPPER_ARM_LEN, 0);
  rightShoulderPivot.add(rightElbowPivot);

  const rElbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.38, 16, 12), haoriMat);
  rightElbowPivot.add(rElbowJoint);

  // Forearm kimono sleeve + inner cuff + wrist extending along local -Y
  const forearmLen = FOREARM_HAND_LEN - 0.52;
  const rForearmSleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.44, 0.3, forearmLen * 0.72, 16),
    kimonoMat,
  );
  rForearmSleeve.position.set(0, -forearmLen * 0.36, 0);
  rForearmSleeve.castShadow = true;
  rightElbowPivot.add(rForearmSleeve);

  const rJubanCuff = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.26, 0.14, 14),
    whiteCollarMat,
  );
  rJubanCuff.position.set(0, -forearmLen * 0.74, 0);
  rightElbowPivot.add(rJubanCuff);

  const rForearmSkin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.155, 0.13, forearmLen * 0.34, 14),
    skinMat,
  );
  rForearmSkin.position.set(0, -forearmLen * 0.86, 0);
  rForearmSkin.castShadow = true;
  rightElbowPivot.add(rForearmSkin);

  const rightWristPivot = new THREE.Group();
  rightWristPivot.position.set(0, -forearmLen, 0);
  rightElbowPivot.add(rightWristPivot);

  const rightHandRig = buildArticulatedHand(skinMat, true);
  // Orient hand so fingers extend along local -Y of wrist by default or forward along +Z
  rightHandRig.group.rotation.x = Math.PI * 0.5;
  rightWristPivot.add(rightHandRig.group);

  // 6. Neck & Sculpted Realistic Human Head (y_world ≈ 6.3 .. 8.5)
  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.42, 0.78, 24),
    skinMat,
  );
  neck.position.set(0, 4.08, 0.03);
  neck.castShadow = true;
  torsoPivot.add(neck);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 4.88, 0.12);
  torsoPivot.add(headPivot);

  const headGeo = buildSculptedHeadGeometry();
  disposables.push(headGeo);
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headPivot.add(headMesh);

  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 12), skinMat);
    ear.scale.set(0.45, 1.18, 0.72);
    ear.position.set(s * 0.76, -0.04, -0.05);
    ear.rotation.y = s * 0.22;
    headPivot.add(ear);
  }

  const noseBridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.24, 6, 12), skinMat);
  noseBridge.position.set(0, -0.06, 0.77);
  noseBridge.rotation.x = -0.3;
  headPivot.add(noseBridge);

  const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.078, 14, 12), skinMat);
  noseTip.position.set(0, -0.19, 0.83);
  noseTip.scale.set(1.18, 0.84, 1.0);
  headPivot.add(noseTip);

  const scleraMat = new THREE.MeshStandardMaterial({ color: '#eee8e0', roughness: 0.24 });
  const irisMat = new THREE.MeshPhysicalMaterial({
    color: '#19100b',
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
  disposables.push(scleraMat, irisMat);

  for (const s of [-1, 1]) {
    const eyeSocket = new THREE.Group();
    eyeSocket.position.set(s * 0.265, 0.1, 0.68);
    eyeSocket.rotation.y = s * 0.16;

    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.084, 16, 14), scleraMat);
    sclera.scale.set(1.22, 0.66, 0.55);
    eyeSocket.add(sclera);

    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.046, 14, 12), irisMat);
    iris.position.set(0, -0.008, 0.036);
    iris.scale.set(1.0, 1.0, 0.52);
    eyeSocket.add(iris);

    const lid = new THREE.Mesh(
      new THREE.TorusGeometry(0.085, 0.02, 8, 16, Math.PI),
      skinMat,
    );
    lid.position.set(0, 0.014, 0.02);
    lid.rotation.x = 0.28;
    eyeSocket.add(lid);

    const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.19, 6, 10), hairMat);
    brow.position.set(s * 0.015, 0.13, 0.045);
    brow.rotation.z = Math.PI * 0.5 - s * 0.12;
    eyeSocket.add(brow);

    headPivot.add(eyeSocket);
  }

  const lipMat = new THREE.MeshStandardMaterial({ color: '#b4786b', roughness: 0.56 });
  disposables.push(lipMat);
  const mouth = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.18, 6, 12), lipMat);
  mouth.position.set(0, -0.42, 0.74);
  mouth.rotation.z = Math.PI * 0.5;
  headPivot.add(mouth);

  // Swept-back dignified hair with silver temple streaks
  const hairCapGeo = new THREE.SphereGeometry(0.875, 36, 24, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const hPos = hairCapGeo.attributes.position;
  for (let i = 0; i < hPos.count; i++) {
    let x = hPos.getX(i);
    let y = hPos.getY(i);
    let z = hPos.getZ(i);
    y *= 1.24;
    x *= 0.93;
    if (z > 0.18) z *= 0.92;
    if (z < -0.18) z *= 1.05;
    hPos.setXYZ(i, x, y, z);
  }
  hPos.needsUpdate = true;
  hairCapGeo.computeVertexNormals();
  disposables.push(hairCapGeo);

  const hairCap = new THREE.Mesh(hairCapGeo, hairMat);
  hairCap.position.set(0, 0.08, -0.08);
  hairCap.rotation.x = -0.24;
  hairCap.castShadow = true;
  headPivot.add(hairCap);

  for (const s of [-1, 1]) {
    const temple = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.48, 0.36), silverHairMat);
    temple.position.set(s * 0.74, 0.12, -0.1);
    temple.rotation.x = -0.18;
    headPivot.add(temple);
  }

  const napeHair = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.48, 0.55, 18, 1, false, Math.PI * 0.65, Math.PI * 0.7),
    hairMat,
  );
  napeHair.position.set(0, -0.28, -0.2);
  headPivot.add(napeHair);

  headPivot.rotation.x = 0.28;

  // Resting right knee target in torso local coordinates
  const restingLocalOffset = new THREE.Vector3(-0.36, -1.95, 1.45);
  const smoothedWristWorld = new THREE.Vector3();
  let handInitialized = false;
  let smoothedPinch = 0;

  const getRestingKneeTargetWorld = (out: THREE.Vector3): THREE.Vector3 => {
    out.copy(restingLocalOffset);
    rightShoulderPivot.updateMatrixWorld(true);
    out.add(rightShoulderPivot.position);
    torsoPivot.localToWorld(out);
    return out;
  };

  const setRightHandWorldTarget = (
    worldTarget: THREE.Vector3 | null,
    pinch: number,
    dt: number,
  ) => {
    torsoPivot.updateMatrixWorld(true);
    const goalWorld = _vA;
    if (worldTarget) {
      goalWorld.copy(worldTarget);
    } else {
      getRestingKneeTargetWorld(goalWorld);
    }

    if (!handInitialized) {
      smoothedWristWorld.copy(goalWorld);
      handInitialized = true;
    } else {
      const speed = worldTarget ? 26 : 9;
      const alpha = 1 - Math.exp(-speed * dt);
      smoothedWristWorld.lerp(goalWorld, alpha);
    }

    smoothedPinch = THREE.MathUtils.damp(smoothedPinch, pinch, 18, dt);

    // Convert smoothed wrist world target into torsoPivot local space
    _vB.copy(smoothedWristWorld);
    torsoPivot.worldToLocal(_vB);

    // Vector from shoulder to target
    _vC.subVectors(_vB, rightShoulderPivot.position);
    const rawDist = _vC.length();
    const d = THREE.MathUtils.clamp(rawDist, 1.1, UPPER_ARM_LEN + FOREARM_HAND_LEN - 0.08);
    _dir.copy(_vC).normalize();

    // 2-Bone Analytical IK (Law of Cosines)
    const cosAlpha = THREE.MathUtils.clamp(
      (UPPER_ARM_LEN * UPPER_ARM_LEN + d * d - FOREARM_HAND_LEN * FOREARM_HAND_LEN) /
        (2 * UPPER_ARM_LEN * d),
      -1,
      1,
    );
    const alpha = Math.acos(cosAlpha);

    // Natural outward-down-back elbow pole vector
    _vD.set(0.62, -0.68, -0.35).normalize();
    _perp.copy(_vD).addScaledVector(_dir, -_vD.dot(_dir));
    if (_perp.lengthSq() < 1e-4) _perp.set(1, 0, 0);
    _perp.normalize();

    _uDir
      .copy(_dir)
      .multiplyScalar(Math.cos(alpha))
      .addScaledVector(_perp, Math.sin(alpha))
      .normalize();

    // Elbow position in torso space -> Forearm unit vector
    _vD.copy(rightShoulderPivot.position).addScaledVector(_uDir, UPPER_ARM_LEN);
    _fDir.subVectors(_vB, _vD);
    if (_fDir.lengthSq() < 1e-5) _fDir.set(0, -1, 0);
    _fDir.normalize();

    // Build stable orthonormal shoulder rotation where local -Y = _uDir
    _xAxis.crossVectors(_uDir, _fDir);
    if (_xAxis.lengthSq() < 1e-4) {
      _xAxis.set(1, 0, 0);
    }
    _xAxis.normalize();
    // Ensure _xAxis points generally outward (+X in torso) to keep sleeve twist natural
    if (_xAxis.x < 0) _xAxis.negate();
    _zAxis.crossVectors(_xAxis, _uDir).negate().normalize();
    _xAxis.crossVectors(_zAxis, _uDir).normalize();

    // Matrix columns: X = _xAxis, Y = -_uDir, Z = _zAxis
    _mat4.makeBasis(_xAxis, _vC.copy(_uDir).negate(), _zAxis);
    rightShoulderPivot.quaternion.setFromRotationMatrix(_mat4);
    rightShoulderPivot.updateMatrixWorld(true);

    // Forearm direction in shoulder local space -> exact elbow rotation
    _quatA.copy(rightShoulderPivot.quaternion).invert();
    _vC.copy(_fDir).applyQuaternion(_quatA).normalize();
    rightElbowPivot.quaternion.setFromUnitVectors(_DOWN, _vC);
    rightElbowPivot.updateMatrixWorld(true);

    // Orient wrist so fingers gently point toward the board and grasp from above
    torsoPivot.getWorldQuaternion(_quatB);
    rightElbowPivot.getWorldQuaternion(_quatA);
    _quatA.invert().multiply(_quatB);
    // Slight downward pitch so fingertips touch the top/sides of the Shogi piece
    _quatB.setFromEuler(new THREE.Euler(worldTarget ? -0.35 : -0.18, 0, 0));
    rightWristPivot.quaternion.copy(_quatA).multiply(_quatB);

    // Animate finger pinch (index + middle finger close gently against thumb)
    rightHandRig.indexPivot.rotation.x = THREE.MathUtils.lerp(0.18, 0.56, smoothedPinch);
    rightHandRig.middlePivot.rotation.x = THREE.MathUtils.lerp(0.22, 0.54, smoothedPinch);
    rightHandRig.ringPivot.rotation.x = THREE.MathUtils.lerp(0.32, 0.72, smoothedPinch);
    rightHandRig.pinkyPivot.rotation.x = THREE.MathUtils.lerp(0.38, 0.8, smoothedPinch);
    rightHandRig.thumbPivot.rotation.z = THREE.MathUtils.lerp(0.0, 0.35, smoothedPinch);
  };

  // Initialize resting knee pose cleanly
  setRightHandWorldTarget(null, 0, 1);

  return {
    group: root,
    torsoPivot,
    headPivot,
    rightShoulderPivot,
    rightElbowPivot,
    rightWristPivot,
    setRightHandWorldTarget,
    getRestingKneeTargetWorld,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
