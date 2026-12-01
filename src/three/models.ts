import * as THREE from 'three';
import { BoardPiece, PieceType, Side } from '../shogi/types';
import { ShogiTextureBundle } from './textures';

export const BOARD_W = 3.33;
export const BOARD_D = 3.64;
export const BOARD_SLAB_H = 1.48;
export const BOARD_LEG_H = 1.12;
export const BOARD_TOP_Y = BOARD_LEG_H + BOARD_SLAB_H; // 2.60

export const CELL_W = 0.34;
export const CELL_D = 0.37;

export const KOMADAI_W = 1.24;
export const KOMADAI_D = 1.24;
export const KOMADAI_TOP_Y = 2.46;

export function squareToWorld(r: number, c: number): THREE.Vector3 {
  return new THREE.Vector3((c - 4) * CELL_W, BOARD_TOP_Y, (r - 4) * CELL_D);
}

/** Authentic physical dimensions per Shogi piece rank (1 unit = 10 cm) */
export const KOMA_DIMENSIONS: Record<
  PieceType,
  { w: number; l: number; baseT: number; tipT: number }
> = {
  OU: { w: 0.285, l: 0.318, baseT: 0.092, tipT: 0.052 },
  HI: { w: 0.275, l: 0.308, baseT: 0.088, tipT: 0.05 },
  KA: { w: 0.275, l: 0.308, baseT: 0.088, tipT: 0.05 },
  KI: { w: 0.264, l: 0.296, baseT: 0.082, tipT: 0.047 },
  GI: { w: 0.264, l: 0.296, baseT: 0.082, tipT: 0.047 },
  KE: { w: 0.25, l: 0.284, baseT: 0.076, tipT: 0.044 },
  KY: { w: 0.246, l: 0.282, baseT: 0.074, tipT: 0.044 },
  FU: { w: 0.232, l: 0.266, baseT: 0.07, tipT: 0.042 },
};

/**
 * Builds a composite 9-part Hon-Kaya Shogi-ban (将棋盤) resting flush on y=0.
 */
export function createShogiBanGroup(textures: ShogiTextureBundle): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ShogiBan';

  const kayaSideMat = new THREE.MeshStandardMaterial({
    map: textures.kayaAlbedo,
    bumpMap: textures.kayaBump,
    bumpScale: 0.008,
    roughnessMap: textures.kayaRoughness,
    roughness: 0.92,
    metalness: 0.01,
    envMapIntensity: 0.36,
  });

  const kayaTopMat = new THREE.MeshStandardMaterial({
    map: textures.boardTopAlbedo,
    bumpMap: textures.boardTopBump,
    bumpScale: 0.005,
    roughnessMap: textures.boardTopRoughness,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.16,
  });

  const legWoodMat = new THREE.MeshPhysicalMaterial({
    map: textures.kayaAlbedo,
    color: new THREE.Color('#b67d3c'),
    roughness: 0.36,
    metalness: 0.02,
    clearcoat: 0.24,
    clearcoatRoughness: 0.34,
    envMapIntensity: 0.45,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1d150f'),
    roughness: 0.85,
    metalness: 0.05,
  });

  const hw = BOARD_W / 2;
  const hd = BOARD_D / 2;
  const bev = 0.03;
  const slabShape = new THREE.Shape();
  slabShape.moveTo(-hw + bev, -hd);
  slabShape.lineTo(hw - bev, -hd);
  slabShape.quadraticCurveTo(hw, -hd, hw, -hd + bev);
  slabShape.lineTo(hw, hd - bev);
  slabShape.quadraticCurveTo(hw, hd, hw - bev, hd);
  slabShape.lineTo(-hw + bev, hd);
  slabShape.quadraticCurveTo(-hw, hd, -hw, hd - bev);
  slabShape.lineTo(-hw, -hd + bev);
  slabShape.quadraticCurveTo(-hw, -hd, -hw + bev, -hd);

  const slabGeo = new THREE.ExtrudeGeometry(slabShape, {
    depth: BOARD_SLAB_H - 0.045,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 3,
  });
  slabGeo.rotateX(-Math.PI / 2);
  slabGeo.translate(0, BOARD_LEG_H + 0.02, 0);
  slabGeo.computeVertexNormals();

  const slabMesh = new THREE.Mesh(slabGeo, kayaSideMat);
  slabMesh.castShadow = true;
  slabMesh.receiveShadow = true;
  group.add(slabMesh);

  const topPlaneGeo = new THREE.PlaneGeometry(BOARD_W, BOARD_D);
  topPlaneGeo.rotateX(-Math.PI / 2);
  const topMesh = new THREE.Mesh(topPlaneGeo, kayaTopMat);
  topMesh.position.y = BOARD_TOP_Y;
  topMesh.receiveShadow = true;
  kayaTopMat.polygonOffset = true;
  kayaTopMat.polygonOffsetFactor = -1;
  kayaTopMat.polygonOffsetUnits = -1;
  group.add(topMesh);

  const hesoRimGeo = new THREE.BoxGeometry(0.95, 0.04, 0.95);
  const hesoRim = new THREE.Mesh(hesoRimGeo, darkTrimMat);
  hesoRim.position.set(0, BOARD_LEG_H - 0.015, 0);
  group.add(hesoRim);

  const legProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.14, 0.0),
    new THREE.Vector2(0.16, 0.14),
    new THREE.Vector2(0.24, 0.32),
    new THREE.Vector2(0.27, 0.56),
    new THREE.Vector2(0.22, 0.8),
    new THREE.Vector2(0.15, 0.94),
    new THREE.Vector2(0.19, 1.06),
    new THREE.Vector2(0.2, 1.11),
    new THREE.Vector2(0.0, 1.11),
  ];
  const legGeo = new THREE.LatheGeometry(legProfile, 8);
  legGeo.computeVertexNormals();

  const padGeo = new THREE.CylinderGeometry(0.145, 0.155, 0.018, 16);

  const legOffsets: [number, number][] = [
    [-1.18, -1.32],
    [1.18, -1.32],
    [-1.18, 1.32],
    [1.18, 1.32],
  ];

  for (const [lx, lz] of legOffsets) {
    const legMesh = new THREE.Mesh(legGeo, legWoodMat);
    legMesh.position.set(lx, 0.016, lz);
    legMesh.rotation.y = Math.PI / 8;
    legMesh.castShadow = true;
    legMesh.receiveShadow = true;
    group.add(legMesh);

    const padMesh = new THREE.Mesh(padGeo, darkTrimMat);
    padMesh.position.set(lx, 0.009, lz);
    padMesh.receiveShadow = true;
    group.add(padMesh);
  }

  const shadowGeo = new THREE.PlaneGeometry(BOARD_W * 1.42, BOARD_D * 1.42);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.position.y = 0.004;
  group.add(shadowPlane);

  return group;
}

/**
 * Builds a composite 6-part Komadai (駒台) grounded at y=0.
 */
export function createKomadaiGroup(
  side: Side,
  textures: ShogiTextureBundle,
): THREE.Group {
  const group = new THREE.Group();
  group.name = `Komadai-${side}`;

  const topMat = new THREE.MeshPhysicalMaterial({
    map: textures.kayaAlbedo,
    bumpMap: textures.kayaBump,
    bumpScale: 0.005,
    roughnessMap: textures.kayaRoughness,
    color: new THREE.Color('#b88142'),
    roughness: 0.92,
    metalness: 0.01,
    clearcoat: 0.06,
    clearcoatRoughness: 0.6,
    envMapIntensity: 0.32,
  });

  const pillarMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3a2515'),
    roughness: 0.62,
    metalness: 0.04,
  });

  const feltMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#191411'),
    roughness: 0.92,
    metalness: 0.0,
  });

  const slabGeo = new THREE.BoxGeometry(KOMADAI_W, 0.14, KOMADAI_D);
  const slab = new THREE.Mesh(slabGeo, topMat);
  slab.position.y = KOMADAI_TOP_Y - 0.07;
  slab.castShadow = true;
  slab.receiveShadow = true;
  group.add(slab);

  const collarGeo = new THREE.BoxGeometry(KOMADAI_W * 0.88, 0.06, KOMADAI_D * 0.88);
  const collar = new THREE.Mesh(collarGeo, pillarMat);
  collar.position.y = KOMADAI_TOP_Y - 0.17;
  collar.castShadow = true;
  group.add(collar);

  const pPoints = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.24, 0),
    new THREE.Vector2(0.2, 0.15),
    new THREE.Vector2(0.14, 0.55),
    new THREE.Vector2(0.13, 1.45),
    new THREE.Vector2(0.18, 2.05),
    new THREE.Vector2(0.22, 2.25),
    new THREE.Vector2(0, 2.25),
  ];
  const pillarGeo = new THREE.LatheGeometry(pPoints, 16);
  const pillar = new THREE.Mesh(pillarGeo, pillarMat);
  pillar.position.y = 0.04;
  pillar.castShadow = true;
  pillar.receiveShadow = true;
  group.add(pillar);

  const footGeo1 = new THREE.BoxGeometry(0.86, 0.07, 0.24);
  const foot1 = new THREE.Mesh(footGeo1, pillarMat);
  foot1.position.y = 0.045;
  foot1.castShadow = true;
  foot1.receiveShadow = true;
  group.add(foot1);

  const footGeo2 = new THREE.BoxGeometry(0.24, 0.07, 0.86);
  const foot2 = new THREE.Mesh(footGeo2, pillarMat);
  foot2.position.y = 0.045;
  foot2.castShadow = true;
  foot2.receiveShadow = true;
  group.add(foot2);

  const padGeo = new THREE.BoxGeometry(0.88, 0.014, 0.25);
  const pad = new THREE.Mesh(padGeo, feltMat);
  pad.position.y = 0.007;
  group.add(pad);

  const shadGeo = new THREE.PlaneGeometry(KOMADAI_W * 1.4, KOMADAI_D * 1.4);
  shadGeo.rotateX(-Math.PI / 2);
  const shadMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const shad = new THREE.Mesh(shadGeo, shadMat);
  shad.position.y = 0.003;
  group.add(shad);

  if (side === 'sente') {
    group.position.set(2.48, 0, 1.15);
  } else {
    group.position.set(-2.48, 0, -1.15);
  }

  return group;
}

interface KomaGeometrySet {
  body: THREE.BufferGeometry;
  topPlate: THREE.BufferGeometry;
  bottomPlate: THREE.BufferGeometry;
  shadow: THREE.BufferGeometry;
}

const komaGeoCache = new Map<PieceType, KomaGeometrySet>();

function getKomaGeometries(type: PieceType): KomaGeometrySet {
  const existing = komaGeoCache.get(type);
  if (existing) return existing;

  const { w, l, baseT, tipT } = KOMA_DIMENSIONS[type];
  const hw = w / 2;
  const sw = w * 0.39;
  const hl = l / 2;
  const shoulderZ = -hl * 0.48;

  const pts: [number, number][] = [
    [-hw, hl],
    [hw, hl],
    [sw, shoulderZ],
    [0, -hl],
    [-sw, shoulderZ],
  ];

  const topY = (z: number) => {
    const t = (hl - z) / l;
    return baseT + (tipT - baseT) * t;
  };

  const inset = 0.925;
  const bevelDrop = 0.0085;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    uva: [number, number],
    uvb: [number, number],
    uvc: [number, number],
  ) => {
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c);
    uvs.push(...uva, ...uvb, ...uvc);
    indices.push(base, base + 1, base + 2);
  };

  const uvOf = (x: number, z: number): [number, number] => [
    (x / w + 0.5) * 0.92 + 0.04,
    (0.5 - z / l) * 0.92 + 0.04,
  ];

  const topOuter: [number, number, number][] = pts.map(([x, z]) => [x, topY(z) - bevelDrop, z]);
  const topInner: [number, number, number][] = pts.map(([x, z]) => [
    x * inset,
    topY(z * inset),
    z * inset,
  ]);
  const botOuter: [number, number, number][] = pts.map(([x, z]) => [x, bevelDrop, z]);
  const botInner: [number, number, number][] = pts.map(([x, z]) => [
    x * inset,
    0,
    z * inset,
  ]);

  for (let i = 1; i < 4; i++) {
    const a = topInner[0];
    const b = topInner[i];
    const c = topInner[i + 1];
    pushTri(a, b, c, uvOf(a[0], a[2]), uvOf(b[0], b[2]), uvOf(c[0], c[2]));
  }

  for (let i = 1; i < 4; i++) {
    const a = botInner[0];
    const b = botInner[i + 1];
    const c = botInner[i];
    pushTri(a, b, c, uvOf(a[0], a[2]), uvOf(b[0], b[2]), uvOf(c[0], c[2]));
  }

  // Continuous side & bevel UVs matching wood grain fiber flow
  let accumEdge = 0;
  for (let i = 0; i < 5; i++) {
    const n = (i + 1) % 5;
    const edgeLen = Math.hypot(pts[n][0] - pts[i][0], pts[n][1] - pts[i][1]);
    const u0 = (accumEdge / (w * 3.2)) % 1;
    const u1 = ((accumEdge + edgeLen) / (w * 3.2)) % 1 || 0.95;
    accumEdge += edgeLen;

    // Top chamfer bevel
    pushTri(
      topOuter[i],
      topOuter[n],
      topInner[n],
      uvOf(topOuter[i][0], topOuter[i][2]),
      uvOf(topOuter[n][0], topOuter[n][2]),
      uvOf(topInner[n][0], topInner[n][2]),
    );
    pushTri(
      topOuter[i],
      topInner[n],
      topInner[i],
      uvOf(topOuter[i][0], topOuter[i][2]),
      uvOf(topInner[n][0], topInner[n][2]),
      uvOf(topInner[i][0], topInner[i][2]),
    );

    // Side edge wall (wood grain running cleanly)
    pushTri(
      botOuter[i],
      botOuter[n],
      topOuter[n],
      [u0, 0.12],
      [u1, 0.12],
      [u1, 0.42],
    );
    pushTri(
      botOuter[i],
      topOuter[n],
      topOuter[i],
      [u0, 0.12],
      [u1, 0.42],
      [u0, 0.42],
    );

    // Bottom chamfer bevel
    pushTri(
      botInner[i],
      botInner[n],
      botOuter[n],
      [u0, 0.04],
      [u1, 0.04],
      [u1, 0.12],
    );
    pushTri(
      botInner[i],
      botOuter[n],
      botOuter[i],
      [u0, 0.04],
      [u1, 0.12],
      [u0, 0.12],
    );
  }

  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  body.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  body.setIndex(indices);
  body.computeVertexNormals();
  body.computeTangents();

  const buildPlate = (isBottom: boolean) => {
    const pPos: number[] = [];
    const pUv: number[] = [];
    const pIdx: number[] = [];
    const sc = 0.915;
    const verts: [number, number, number][] = pts.map(([x, z]) => [
      x * sc,
      isBottom ? -0.0008 : topY(z * sc) + 0.0008,
      z * sc,
    ]);
    for (let i = 0; i < 5; i++) {
      const [vx, vy, vz] = verts[i];
      pPos.push(vx, vy, vz);
      const u = isBottom ? 0.5 - vx / w : 0.5 + vx / w;
      const v = 0.5 - vz / l;
      pUv.push(u, v);
    }
    if (!isBottom) {
      pIdx.push(0, 1, 2, 0, 2, 3, 0, 3, 4);
    } else {
      pIdx.push(0, 2, 1, 0, 3, 2, 0, 4, 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(pUv, 2));
    geo.setIndex(pIdx);
    geo.computeVertexNormals();
    geo.computeTangents();
    return geo;
  };

  const topPlate = buildPlate(false);
  const bottomPlate = buildPlate(true);

  const shadow = new THREE.PlaneGeometry(w * 1.38, l * 1.35);
  shadow.rotateX(-Math.PI / 2);

  const set = { body, topPlate, bottomPlate, shadow };
  komaGeoCache.set(type, set);
  return set;
}

const komaMatCache = new Map<string, THREE.Material>();

function getFaceMaterial(
  key: string,
  textures: ShogiTextureBundle,
  isPromoted = false,
): THREE.MeshPhysicalMaterial {
  const cacheKey = `${textures.quality}_${key}_${isPromoted ? 'pro' : 'nor'}`;
  const existing = komaMatCache.get(cacheKey) as THREE.MeshPhysicalMaterial | undefined;
  if (existing) return existing;

  const faceMaps = textures.pieceFaces.get(key);
  const isUltra = textures.quality === 'ultra';

  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xffffff),
    map: faceMaps?.albedo || textures.tsugeWoodAlbedo,
    bumpMap: faceMaps?.bump || textures.tsugeWoodBump,
    bumpScale: isPromoted ? 0.014 : 0.011,
    normalMap: isUltra ? faceMaps?.normal || textures.tsugeWoodNormal : null,
    normalScale: new THREE.Vector2(0.68, 0.68),
    roughnessMap: isUltra ? faceMaps?.roughness || textures.tsugeWoodRoughness : null,
    roughness: isUltra ? (isPromoted ? 0.85 : 0.98) : isPromoted ? 0.22 : 0.48,
    metalness: 0.0,
    clearcoat: isPromoted ? (isUltra ? 0.94 : 0.84) : isUltra ? 0.16 : 0.14,
    clearcoatRoughness: isPromoted ? 0.07 : 0.36,
    specularIntensity: isPromoted ? 1.0 : 0.65,
    sheen: isPromoted ? 0.16 : 0.24,
    sheenRoughness: isPromoted ? 0.28 : 0.48,
    sheenColor: new THREE.Color(isPromoted ? '#ffbd82' : '#ffdba6'),
    envMapIntensity: isPromoted ? 0.96 : 0.48,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  komaMatCache.set(cacheKey, mat);
  return mat;
}

/**
 * Builds a composite 4-part procedural Shogi Koma (駒) Group:
 * 1. Tapered beveled aged-Tsuge wedge body with micro wood-grain bump relief
 * 2. Front satin beeswax Tsuge calligraphy face plate (不成)
 * 3. Reverse mirror-lacquer clearcoated promoted face plate (成駒)
 * 4. Grounded soft radial contact shadow
 */
export function createKomaGroup(
  piece: BoardPiece,
  textures: ShogiTextureBundle,
): THREE.Group {
  const group = new THREE.Group();
  group.name = `Koma-${piece.id}`;

  const geos = getKomaGeometries(piece.type);
  const isUltra = textures.quality === 'ultra';
  const bodyKey = `__body_${textures.quality}`;

  let bodyMat = komaMatCache.get(bodyKey) as THREE.MeshPhysicalMaterial | undefined;
  if (!bodyMat) {
    bodyMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xffffff),
      map: textures.tsugeWoodAlbedo,
      bumpMap: textures.tsugeWoodBump,
      bumpScale: 0.012,
      normalMap: isUltra ? textures.tsugeWoodNormal : null,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: isUltra ? textures.tsugeWoodRoughness : null,
      roughness: isUltra ? 0.96 : 0.46,
      metalness: 0.0,
      clearcoat: isUltra ? 0.20 : 0.16,
      clearcoatRoughness: 0.32,
      sheen: 0.22,
      sheenRoughness: 0.46,
      sheenColor: new THREE.Color('#ffdba6'),
      envMapIntensity: 0.56,
    });
    komaMatCache.set(bodyKey, bodyMat);
  }

  const bodyMesh = new THREE.Mesh(geos.body, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;

  const frontKey =
    piece.type === 'OU' ? `OU-${piece.side}` : `${piece.type}-normal`;
  const frontPlate = new THREE.Mesh(
    geos.topPlate,
    getFaceMaterial(frontKey, textures, false),
  );
  frontPlate.receiveShadow = true;

  const hasPromo = piece.type !== 'OU' && piece.type !== 'KI';
  const backKey = hasPromo ? `${piece.type}-promoted` : frontKey;
  const backPlate = new THREE.Mesh(
    geos.bottomPlate,
    getFaceMaterial(backKey, textures, hasPromo),
  );
  backPlate.receiveShadow = true;

  let shadMat = komaMatCache.get('__shadow') as THREE.MeshBasicMaterial | undefined;
  if (!shadMat) {
    shadMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    komaMatCache.set('__shadow', shadMat);
  }
  const shadowMesh = new THREE.Mesh(geos.shadow, shadMat);
  shadowMesh.position.y = 0.002;
  shadowMesh.name = 'komaShadow';
  group.add(shadowMesh);

  const flipGroup = new THREE.Group();
  flipGroup.name = 'flipPivot';
  flipGroup.add(bodyMesh, frontPlate, backPlate);
  group.add(flipGroup);

  return group;
}

export function clearKomaCaches() {
  komaGeoCache.forEach((set) => {
    set.body.dispose();
    set.topPlate.dispose();
    set.bottomPlate.dispose();
    set.shadow.dispose();
  });
  komaGeoCache.clear();
  komaMatCache.forEach((m) => m.dispose());
  komaMatCache.clear();
}

/**
 * Builds the surrounding traditional Washitsu (和室) environment.
 */
export function createWashitsuEnvironment(textures: ShogiTextureBundle): THREE.Group {
  const env = new THREE.Group();
  env.name = 'WashitsuEnvironment';

  const tatamiGeo = new THREE.PlaneGeometry(36, 36);
  tatamiGeo.rotateX(-Math.PI / 2);
  const tatamiMat = new THREE.MeshStandardMaterial({
    map: textures.tatamiAlbedo,
    bumpMap: textures.tatamiBump,
    bumpScale: 0.014,
    roughness: 0.88,
    metalness: 0.0,
  });
  const tatami = new THREE.Mesh(tatamiGeo, tatamiMat);
  tatami.receiveShadow = true;
  env.add(tatami);

  const heriMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1d2432'),
    roughness: 0.78,
    metalness: 0.04,
  });
  const heriGeoZ = new THREE.BoxGeometry(0.16, 0.012, 28);
  const heriGeoX = new THREE.BoxGeometry(28, 0.012, 0.16);
  for (const x of [-5.8, 5.8]) {
    const h = new THREE.Mesh(heriGeoZ, heriMat);
    h.position.set(x, 0.006, 0);
    h.receiveShadow = true;
    env.add(h);
  }
  for (const z of [-6.2, 6.2]) {
    const h = new THREE.Mesh(heriGeoX, heriMat);
    h.position.set(0, 0.006, z);
    h.receiveShadow = true;
    env.add(h);
  }

  const isUltra = textures.quality === 'ultra';

  const shojiGroup = new THREE.Group();
  shojiGroup.position.set(0, 5.6, -11.4);

  const shojiPanelGeo = new THREE.PlaneGeometry(20, 11.2);
  const shojiMat = new THREE.MeshStandardMaterial({
    map: textures.shojiAlbedo,
    emissive: new THREE.Color('#c88b42'),
    emissiveMap: textures.shojiAlbedo,
    emissiveIntensity: isUltra ? 0.34 : 0.22,
    roughness: 0.94,
  });
  const shojiPanel = new THREE.Mesh(shojiPanelGeo, shojiMat);
  shojiGroup.add(shojiPanel);

  const cedarMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#2c1c11'),
    roughness: 0.65,
    metalness: 0.02,
  });
  const sill = new THREE.Mesh(new THREE.BoxGeometry(22, 0.45, 0.55), cedarMat);
  sill.position.set(0, -5.4, 0.1);
  shojiGroup.add(sill);

  // Cedar tokonoma/shoji frame pillars & top lintel (kamoi)
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(22, 0.38, 0.48), cedarMat);
  lintel.position.set(0, 5.2, 0.12);
  shojiGroup.add(lintel);

  for (const px of [-9.6, -3.2, 3.2, 9.6]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 11.2, 0.34), cedarMat);
    pillar.position.set(px, 0, 0.12);
    shojiGroup.add(pillar);
  }

  env.add(shojiGroup);

  // Side cedar wall / warm shoji wing (visible during diagonal & highlight camera sweeps)
  const leftShoji = new THREE.Mesh(new THREE.PlaneGeometry(16, 11.2), shojiMat);
  leftShoji.position.set(-10.2, 5.6, -3.4);
  leftShoji.rotation.y = Math.PI / 2;
  env.add(leftShoji);

  const leftSill = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 17), cedarMat);
  leftSill.position.set(-10.1, 0.22, -3.4);
  env.add(leftSill);

  // Traditional Japanese Andon (行灯) floor lantern in the back-left corner
  const andonGroup = new THREE.Group();
  andonGroup.name = 'AndonLantern';
  andonGroup.position.set(-4.6, 0, -4.65);

  const andonBase = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.1, 0.86), cedarMat);
  andonBase.position.y = 0.05;
  andonBase.castShadow = true;
  andonBase.receiveShadow = true;
  andonGroup.add(andonBase);

  const andonWashiMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#fff1d2'),
    emissive: new THREE.Color('#ff9d3b'),
    emissiveIntensity: isUltra ? 1.12 : 0.48,
    roughness: 0.9,
  });
  const andonShade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, 1.18, 24, 1, false),
    andonWashiMat,
  );
  andonShade.position.y = 0.72;
  andonGroup.add(andonShade);

  for (const [cx, cz] of [
    [-0.36, -0.36],
    [0.36, -0.36],
    [-0.36, 0.36],
    [0.36, 0.36],
  ] as const) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.065, 1.38, 0.065), cedarMat);
    post.position.set(cx, 0.74, cz);
    post.castShadow = true;
    andonGroup.add(post);
  }
  const andonCap = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.075, 0.82), cedarMat);
  andonCap.position.y = 1.44;
  andonCap.castShadow = true;
  andonGroup.add(andonCap);

  const andonShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.45, 1.45).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
  );
  andonShadow.position.y = 0.003;
  andonGroup.add(andonShadow);
  env.add(andonGroup);

  // Soft translucent golden-hour sunbeam shafts through the shoji in Ultra mode
  if (isUltra) {
    const beamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffdca4'),
      transparent: true,
      opacity: 0.042,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    for (const bx of [-2.8, 2.6]) {
      const beamGeo = new THREE.ConeGeometry(2.6, 12.5, 24, 1, true);
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(bx, 4.4, -5.8);
      beam.rotation.x = 0.82;
      beam.rotation.z = bx < 0 ? -0.14 : 0.12;
      env.add(beam);
    }
  }

  // Lacquer Koma-bako (駒箱) - outside zabuton footprint
  const boxGroup = new THREE.Group();
  boxGroup.position.set(-3.58, 0, 1.38);
  boxGroup.rotation.y = 0.22;

  const lacquerMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#190d09'),
    roughness: 0.16,
    metalness: 0.06,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d2a248'),
    roughness: 0.22,
    metalness: 0.9,
  });

  const boxBase = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.42, 0.92), lacquerMat);
  boxBase.position.y = 0.21;
  boxBase.castShadow = true;
  boxBase.receiveShadow = true;
  boxGroup.add(boxBase);

  const boxLid = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.14, 0.98), lacquerMat);
  boxLid.position.y = 0.46;
  boxLid.castShadow = true;
  boxGroup.add(boxLid);

  const goldRim = new THREE.Mesh(new THREE.BoxGeometry(0.99, 0.022, 0.99), goldTrimMat);
  goldRim.position.y = 0.39;
  boxGroup.add(goldRim);

  const boxShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.35, 1.35).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  boxShadow.position.y = 0.003;
  boxGroup.add(boxShadow);
  env.add(boxGroup);

  // Ceramic Yunomi Teacup & Wooden Saucer - outside zabuton & komadai
  const teaGroup = new THREE.Group();
  teaGroup.position.set(3.52, 0, -0.45);

  const saucerPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.24, 0),
    new THREE.Vector2(0.36, 0.03),
    new THREE.Vector2(0.38, 0.055),
    new THREE.Vector2(0.22, 0.028),
    new THREE.Vector2(0, 0.025),
  ];
  const saucer = new THREE.Mesh(new THREE.LatheGeometry(saucerPts, 24), cedarMat);
  saucer.castShadow = true;
  saucer.receiveShadow = true;
  teaGroup.add(saucer);

  const cupPts = [
    new THREE.Vector2(0, 0.025),
    new THREE.Vector2(0.14, 0.025),
    new THREE.Vector2(0.19, 0.16),
    new THREE.Vector2(0.21, 0.42),
    new THREE.Vector2(0.195, 0.52),
    new THREE.Vector2(0.175, 0.52),
    new THREE.Vector2(0.165, 0.16),
    new THREE.Vector2(0, 0.08),
  ];
  const ceramicMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#dfd7c8'),
    roughness: 0.28,
    metalness: 0.02,
    clearcoat: 0.78,
    clearcoatRoughness: 0.14,
  });
  const cup = new THREE.Mesh(new THREE.LatheGeometry(cupPts, 24), ceramicMat);
  cup.castShadow = true;
  cup.receiveShadow = true;
  teaGroup.add(cup);

  const teaDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.17, 24).rotateX(-Math.PI / 2),
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#3f5b28'),
      roughness: 0.1,
      clearcoat: 0.92,
      clearcoatRoughness: 0.06,
    }),
  );
  teaDisc.position.y = 0.43;
  teaGroup.add(teaDisc);

  const teaShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, 0.95).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    }),
  );
  teaShadow.position.y = 0.003;
  teaGroup.add(teaShadow);

  env.add(teaGroup);

  return env;
}

/**
 * Subtle warm floating dust motes in the shoji sunbeam for Ultra Quality Mode.
 */
export function createSunbeamDustParticles(): THREE.Points {
  const count = 130;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 9.5;
    positions[i * 3 + 1] = 2.4 + Math.random() * 4.2;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 9.5;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    color: new THREE.Color('#ffe4b5'),
    size: 0.028,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const pts = new THREE.Points(geo, mat);
  pts.name = 'SunbeamDust';
  return pts;
}
