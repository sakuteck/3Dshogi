import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  BoardPiece,
  GameState,
  HAND_PIECE_ORDER,
  HandPieceType,
  ShogiMove,
  Side,
  SquareCoord,
} from '../shogi/types';
import { findKing } from '../shogi/rules';
import { shogiAudio } from './audio';
import {
  IdleEffectHandle,
  IdleEffectType,
  createIdleAtmosphereEffect,
  createIncenseBurnerProp,
} from './atmosphere';
import {
  BOARD_TOP_Y,
  CELL_D,
  CELL_W,
  KOMADAI_TOP_Y,
  KOMA_DIMENSIONS,
  clearKomaCaches,
  createKomaGroup,
  createKomadaiGroup,
  createShogiBanGroup,
  createSunbeamDustParticles,
  createWashitsuEnvironment,
  squareToWorld,
} from './models';
import { OpponentRig, createKimonoOpponent } from './opponent';
import {
  QualityMode,
  ShogiTextureBundle,
  createShogiTextureBundle,
  createShogiTextureBundleAsync,
} from './textures';

const KayaCinematicVignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    vignetteStrength: { value: 0.24 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float vignetteStrength;
    varying vec2 vUv;
    void main() {
      vec4 col = texture2D(tDiffuse, vUv);
      vec2 d = vUv - vec2(0.5);
      float dist = dot(d, d);
      float vig = smoothstep(0.18, 0.72, dist) * vignetteStrength;
      col.rgb *= (1.0 - vig);
      // Preserve rich, deep wood contrast without lifting board highlights
      col.rgb = pow(max(col.rgb, vec3(0.0)), vec3(1.01, 1.005, 1.018));
      gl_FragColor = col;
    }
  `,
};

export type CameraPreset = 'standard' | 'gote' | 'overhead' | 'cinematic' | 'side';

export interface SceneCallbacks {
  onSquareClick: (coord: SquareCoord) => void;
  onHandPieceClick: (side: Side, type: HandPieceType) => void;
  onWebGLContextLost?: () => void;
}

interface PieceVisual {
  id: string;
  group: THREE.Group;
  flipPivot: THREE.Group;
  piece: BoardPiece;
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  startRotY: number;
  targetRotY: number;
  startRotZ: number;
  targetRotZ: number;
  startTiltX: number;
  targetTiltX: number;
  animProgress: number;
  animDuration: number;
  animDelay: number;
  moveDist: number;
  isPromotionFlip: boolean;
  isAnimating: boolean;
  snapSoundPending: boolean;
  komadaiSoundPending: boolean;
  isSelected: boolean;
  locType: 'board' | 'hand';
  boardCoord?: SquareCoord;
  handSide?: Side;
  handType?: HandPieceType;
}

const _v3 = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetCamLook = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

const HAND_SLOT_OFFSETS: Record<HandPieceType, [number, number]> = {
  HI: [-0.34, -0.34],
  KA: [0.02, -0.34],
  KI: [0.36, -0.34],
  GI: [-0.34, 0.04],
  KE: [0.02, 0.04],
  KY: [0.36, 0.04],
  FU: [0.0, 0.38],
};

export class ShogiSceneController {
  private container: HTMLElement;
  private callbacks: SceneCallbacks;
  private isSoftwareGl: boolean;
  private quality: QualityMode;

  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private textures: ShogiTextureBundle;
  private envRenderTarget: THREE.WebGLRenderTarget;

  private environmentGroup: THREE.Group;
  private keyLight!: THREE.DirectionalLight;
  private andonLight!: THREE.PointLight;
  private softboxGroup: THREE.Group;
  private dustParticles: THREE.Points | null = null;
  private opponent: OpponentRig | null = null;
  private opponentSide: Side = 'gote';
  private opponentThinking = false;
  private activeHandPieceId: string | null = null;
  private handFollowThroughTimer = 0;
  private handTargetPos = new THREE.Vector3();
  private lastCarriedPos = new THREE.Vector3();

  private idleEffects: IdleEffectHandle[] = [];
  private idleMode: 'auto' | 'both' | 'sakura' | 'incense' | 'off' = 'auto';
  private lastActivityAt = 0;
  private idleIntensity = 0;
  private koroOrigin = new THREE.Vector3(3.42, 0.43, -2.15);

  private squareHitboxes: THREE.Mesh[][] = [];
  private squareHighlights: THREE.Mesh[][] = [];
  private lastMoveMarkers: THREE.Mesh[] = [];
  private checkRing: THREE.Mesh;
  private selectionRing: THREE.Mesh;
  private bestMoveMarkerGroup: THREE.Group;
  private handHitboxes: THREE.Mesh[] = [];

  private pieceVisuals = new Map<string, PieceVisual>();
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private raycastTargets: THREE.Object3D[] = [];

  private cameraGoalActive = false;
  private camDampLambda = 5.5;
  private pointerDownPos = { x: 0, y: 0 };
  private hoveredSquare: SquareCoord | null = null;
  private currentLegalTargets: SquareCoord[] = [];
  private lastGameState: GameState | null = null;

  private lastFrameTime = performance.now();
  private elapsed = 0;
  private frameId = 0;
  private disposed = false;
  private qualitySwitchSeq = 0;

  constructor(
    container: HTMLElement,
    callbacks: SceneCallbacks,
    initialQuality: QualityMode = 'standard',
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.quality = initialQuality;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const bgHex = 0x15100c;
    this.scene.background = new THREE.Color(bgHex);
    this.scene.fog = new THREE.FogExp2(bgHex, 0.032);

    const aspect = width / Math.max(1, height);
    const fov = aspect < 1 ? THREE.MathUtils.clamp(44 / Math.max(0.64, aspect * 0.96), 44, 68) : 44;
    this.camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 70);
    this.camera.position.set(0, 7.25, 3.1);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 2.55, 0.22);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.065;
    this.controls.minDistance = 2.4;
    this.controls.maxDistance = 16.5;
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.enablePan = true;
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.cameraGoalActive = false;
      this.markActivity();
    });

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRenderTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    pmrem.dispose();

    this.softboxGroup = new THREE.Group();
    this.scene.add(this.softboxGroup);
    this.setupLighting();

    this.environmentGroup = new THREE.Group();
    this.scene.add(this.environmentGroup);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createShogiTextureBundle(maxAniso, this.quality);
    this.buildStaticStage();

    this.opponent = createKimonoOpponent(maxAniso);
    this.positionOpponent();
    this.scene.add(this.opponent.group);

    this.checkRing = this.createSquareRingMesh(0xd93829, 0.88);
    this.checkRing.visible = false;
    this.scene.add(this.checkRing);

    this.selectionRing = this.createSquareRingMesh(0xf0b85b, 0.92);
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    this.bestMoveMarkerGroup = new THREE.Group();
    this.bestMoveMarkerGroup.visible = false;
    this.scene.add(this.bestMoveMarkerGroup);

    this.buildBoardInteractionGrid();
    this.buildHandHitboxes();
    this.applyQualitySettings(true);

    // Ensure heavy Noto Serif JP / Shippori Mincho web fonts render into piece textures once loaded
    if (typeof document !== 'undefined' && document.fonts) {
      Promise.all([
        document.fonts.load('900 120px "Noto Serif JP"').catch(() => null),
        document.fonts.load('800 120px "Shippori Mincho"').catch(() => null),
        document.fonts.ready,
      ]).then(() => {
        if (!this.disposed) {
          this.rebuildTexturesAndPieces();
        }
      });
    }

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.startLoop();
  }

  private setupLighting() {
    const hemi = new THREE.HemisphereLight(0xfff0d8, 0x452c18, 0.58);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff1da, 1.7);
    key.position.set(5.8, 10.6, 4.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 26;
    key.shadow.camera.left = -6.8;
    key.shadow.camera.right = 6.8;
    key.shadow.camera.top = 6.8;
    key.shadow.camera.bottom = -6.8;
    key.shadow.bias = -0.00035;
    key.shadow.normalBias = 0.018;
    key.shadow.radius = 2.6;
    this.keyLight = key;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0xffcf91, 0.62);
    rim.position.set(-2.5, 5.2, -6.5);
    this.scene.add(rim);

    // Warm Andon lantern glow in the back-left tatami corner (no extra shadow pass)
    const andonLight = new THREE.PointLight(0xffa248, 0.4, 9.5, 1.8);
    andonLight.position.set(-4.6, 1.12, -4.65);
    this.andonLight = andonLight;
    this.scene.add(andonLight);

    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      // Soft off-axis fill softboxes to sculpt piece chamfers & room warmth without specular board glare
      const topSoftbox = new THREE.RectAreaLight(0xfff1d6, 0.14, 4.4, 4.4);
      topSoftbox.position.set(-5.2, 5.8, -1.2);
      topSoftbox.lookAt(0, BOARD_TOP_Y, 0);
      this.softboxGroup.add(topSoftbox);

      const shojiBounce = new THREE.RectAreaLight(0xffd79e, 0.2, 6.4, 3.4);
      shojiBounce.position.set(0, 5.4, -6.6);
      shojiBounce.lookAt(0, BOARD_TOP_Y, 0);
      this.softboxGroup.add(shojiBounce);

      // Low grazing warm accent box from the right edge to catch raised piece calligraphy & bevels
      const grazingAccent = new THREE.RectAreaLight(0xffe4b8, 0.18, 4.2, 2.0);
      grazingAccent.position.set(5.4, 3.6, 2.2);
      grazingAccent.lookAt(0, BOARD_TOP_Y, 0);
      this.softboxGroup.add(grazingAccent);
    }
  }

  private buildStaticStage() {
    while (this.environmentGroup.children.length > 0) {
      const child = this.environmentGroup.children[0];
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material?.dispose();
        }
      });
      this.environmentGroup.remove(child);
    }

    this.environmentGroup.add(createWashitsuEnvironment(this.textures));
    this.environmentGroup.add(createShogiBanGroup(this.textures));
    this.environmentGroup.add(createKomadaiGroup('sente', this.textures));
    this.environmentGroup.add(createKomadaiGroup('gote', this.textures));
    this.environmentGroup.add(
      createIncenseBurnerProp(new THREE.Vector3(this.koroOrigin.x, 0, this.koroOrigin.z)),
    );
  }

  private configurePostProcessing(width: number, height: number) {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
      this.bloomPass = null;
    }

    if (this.quality !== 'ultra' || this.isSoftwareGl) {
      return;
    }

    const pr = this.renderer.getPixelRatio();
    const maxSamples = this.renderer.capabilities.maxSamples || 0;
    const rt = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(width * pr)),
      Math.max(1, Math.floor(height * pr)),
      {
        type: THREE.HalfFloatType,
        samples: maxSamples >= 4 ? 4 : maxSamples >= 2 ? 2 : 0,
      },
    );
    const composer = new EffectComposer(this.renderer, rt);
    composer.setPixelRatio(pr);
    composer.setSize(width, height);

    composer.addPass(new RenderPass(this.scene, this.camera));

    const bloom = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.055, // subtle bloom strictly for emissive Andon lantern & gold rim highlights (never the board)
      0.38,
      1.28,
    );
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    composer.addPass(new ShaderPass(KayaCinematicVignetteShader));

    this.composer = composer;
    this.bloomPass = bloom;
  }

  private applyQualitySettings(initial = false, skipCompile = false) {
    const isUltra = this.quality === 'ultra';
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    // 1. Pixel ratio
    const dpr = window.devicePixelRatio || 1;
    const targetPR = this.isSoftwareGl
      ? 1
      : isUltra
      ? Math.min(dpr, 2.25)
      : Math.min(dpr, 1.5);
    this.renderer.setPixelRatio(targetPR);
    this.renderer.setSize(width, height);

    // 2. Shadow map resolution
    if (!this.isSoftwareGl && this.keyLight.shadow.mapSize.width !== (isUltra ? 4096 : 1024)) {
      const sz = isUltra ? 4096 : 1024;
      this.keyLight.shadow.mapSize.set(sz, sz);
      this.keyLight.shadow.radius = isUltra ? 2.8 : 1.5;
      if (this.keyLight.shadow.map) {
        this.keyLight.shadow.map.dispose();
        this.keyLight.shadow.map = null;
      }
    }

    // 3. Balance key light, exposure, softbox area lights, and Andon intensity for Ultra
    this.keyLight.intensity = isUltra ? 1.32 : 1.62;
    this.renderer.toneMappingExposure = isUltra ? 0.88 : 0.94;
    this.softboxGroup.visible = isUltra && !this.isSoftwareGl;
    this.andonLight.intensity = isUltra ? 1.25 : 0.42;

    // 4. Sunbeam Dust Particles in Ultra mode
    if (isUltra && !this.dustParticles) {
      this.dustParticles = createSunbeamDustParticles();
      this.scene.add(this.dustParticles);
    } else if (!isUltra && this.dustParticles) {
      this.scene.remove(this.dustParticles);
      this.dustParticles.geometry.dispose();
      (this.dustParticles.material as THREE.Material).dispose();
      this.dustParticles = null;
    }

    // 5. Post-processing composer
    this.configurePostProcessing(width, height);

    if (!initial && !skipCompile && !this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private applyBundleAndRebuildScene(nextBundle: ShogiTextureBundle) {
    const prevTextures = this.textures;
    this.textures = nextBundle;

    clearKomaCaches();
    this.buildStaticStage();

    for (const vis of this.pieceVisuals.values()) {
      const oldGroup = vis.group;
      const pos = oldGroup.position.clone();
      const rotY = oldGroup.rotation.y;
      const rotZ = vis.flipPivot.rotation.z;
      const tiltX = vis.flipPivot.rotation.x;

      this.scene.remove(oldGroup);

      const newGroup = createKomaGroup(vis.piece, this.textures);
      const newFlip = newGroup.getObjectByName('flipPivot') as THREE.Group;
      newGroup.position.copy(pos);
      newGroup.rotation.y = rotY;
      newFlip.rotation.z = rotZ;
      newFlip.rotation.x = tiltX;

      this.scene.add(newGroup);
      vis.group = newGroup;
      vis.flipPivot = newFlip;
    }

    prevTextures.dispose();
  }

  private rebuildTexturesAndPieces() {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const bundle = createShogiTextureBundle(maxAniso, this.quality);
    this.applyBundleAndRebuildScene(bundle);
  }

  /** Live-switches between Standard and Ultra asynchronously with progress callbacks (zero UI freeze) */
  public async setQualityModeAsync(
    nextQuality: QualityMode,
    onProgress?: (pct: number, label: string) => void,
  ): Promise<boolean> {
    if (this.quality === nextQuality) {
      onProgress?.(100, '完了');
      return true;
    }
    const seq = ++this.qualitySwitchSeq;
    const isCancelled = () => this.disposed || this.qualitySwitchSeq !== seq;
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    const nextBundle = await createShogiTextureBundleAsync(
      maxAniso,
      nextQuality,
      onProgress,
      isCancelled,
    );
    if (!nextBundle || isCancelled()) {
      return false;
    }

    onProgress?.(
      88,
      nextQuality === 'ultra' ? '和室舞台と駒を配置中…' : '盤面と駒を更新中…',
    );
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    if (isCancelled()) {
      nextBundle.dispose();
      return false;
    }

    this.quality = nextQuality;
    this.applyBundleAndRebuildScene(nextBundle);

    onProgress?.(
      95,
      nextQuality === 'ultra'
        ? '4K影と超高精細シェーダーを調律中…'
        : '描画パイプラインを更新中…',
    );
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    if (isCancelled()) return false;

    this.applyQualitySettings(false, false);
    onProgress?.(100, '準備完了');
    return true;
  }

  /** Synchronous fallback if needed */
  public setQualityMode(nextQuality: QualityMode) {
    if (this.quality === nextQuality) return;
    this.quality = nextQuality;
    this.rebuildTexturesAndPieces();
    this.applyQualitySettings(false);
  }

  private positionOpponent() {
    if (!this.opponent) return;
    if (this.opponentSide === 'gote') {
      this.opponent.group.position.set(0, 0, -4.05);
      this.opponent.group.rotation.y = 0;
    } else {
      this.opponent.group.position.set(0, 0, 4.05);
      this.opponent.group.rotation.y = Math.PI;
    }
  }

  public setOpponentSide(side: Side) {
    if (this.opponentSide === side) return;
    this.opponentSide = side;
    this.positionOpponent();
  }

  public setOpponentThinking(thinking: boolean) {
    this.opponentThinking = thinking;
  }

  private markActivity() {
    this.lastActivityAt = this.elapsed;
  }

  /** Dynamically attaches falling sakura petals or rising incense smoke into the Three.js scene */
  public addIdleAtmosphereEffect(type: IdleEffectType): IdleEffectHandle {
    const existing = this.idleEffects.find((e) => e.type === type);
    if (existing) return existing;
    const handle = createIdleAtmosphereEffect(this.scene, type, this.koroOrigin);
    this.idleEffects.push(handle);
    return handle;
  }

  public setIdleAtmosphereMode(mode: 'auto' | 'both' | 'sakura' | 'incense' | 'off') {
    this.idleMode = mode;
    if (mode === 'both') {
      this.addIdleAtmosphereEffect('incense');
      this.addIdleAtmosphereEffect('sakura');
    } else if (mode === 'sakura') {
      this.addIdleAtmosphereEffect('sakura');
    } else if (mode === 'incense') {
      this.addIdleAtmosphereEffect('incense');
    }
  }

  private createSquareRingMesh(colorHex: number, opacity: number): THREE.Mesh {
    const hw = CELL_W * 0.45;
    const hd = CELL_D * 0.45;
    const t = 0.022;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, -hd);
    shape.lineTo(hw, -hd);
    shape.lineTo(hw, hd);
    shape.lineTo(-hw, hd);
    shape.closePath();

    const hole = new THREE.Path();
    hole.moveTo(-hw + t, -hd + t);
    hole.lineTo(hw - t, -hd + t);
    hole.lineTo(hw - t, hd - t);
    hole.lineTo(-hw + t, hd - t);
    hole.closePath();
    shape.holes.push(hole);

    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = BOARD_TOP_Y + 0.009;
    return mesh;
  }

  private buildBoardInteractionGrid() {
    const hitGeo = new THREE.BoxGeometry(CELL_W * 0.96, 0.14, CELL_D * 0.96);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });

    const hlGeo = new THREE.PlaneGeometry(CELL_W * 0.88, CELL_D * 0.88);
    hlGeo.rotateX(-Math.PI / 2);

    const lmGeo = new THREE.PlaneGeometry(CELL_W * 0.94, CELL_D * 0.94);
    lmGeo.rotateX(-Math.PI / 2);

    for (let r = 0; r < 9; r++) {
      this.squareHitboxes[r] = [];
      this.squareHighlights[r] = [];
      for (let c = 0; c < 9; c++) {
        const pos = squareToWorld(r, c);

        const hit = new THREE.Mesh(hitGeo, hitMat);
        hit.position.set(pos.x, BOARD_TOP_Y + 0.05, pos.z);
        hit.userData = { kind: 'square', r, c };
        hit.layers.enable(1);
        this.scene.add(hit);
        this.squareHitboxes[r][c] = hit;
        this.raycastTargets.push(hit);

        const hlMat = new THREE.MeshBasicMaterial({
          color: 0xe8b95b,
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
        });
        const hl = new THREE.Mesh(hlGeo, hlMat);
        hl.position.set(pos.x, BOARD_TOP_Y + 0.007, pos.z);
        hl.visible = false;
        this.scene.add(hl);
        this.squareHighlights[r][c] = hl;
      }
    }

    for (let i = 0; i < 2; i++) {
      const m = new THREE.Mesh(
        lmGeo,
        new THREE.MeshBasicMaterial({
          color: 0xd9963b,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        }),
      );
      m.visible = false;
      this.scene.add(m);
      this.lastMoveMarkers.push(m);
    }
  }

  private buildHandHitboxes() {
    const hitGeo = new THREE.BoxGeometry(0.32, 0.25, 0.34);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });

    for (const side of ['sente', 'gote'] as const) {
      const baseX = side === 'sente' ? 2.48 : -2.48;
      const baseZ = side === 'sente' ? 1.15 : -1.15;
      const sign = side === 'sente' ? 1 : -1;

      for (const type of HAND_PIECE_ORDER) {
        const [ox, oz] = HAND_SLOT_OFFSETS[type];
        const hit = new THREE.Mesh(hitGeo, hitMat);
        hit.position.set(baseX + ox * sign, KOMADAI_TOP_Y + 0.08, baseZ + oz * sign);
        hit.userData = { kind: 'hand', side, type };
        hit.layers.enable(1);
        this.scene.add(hit);
        this.handHitboxes.push(hit);
        this.raycastTargets.push(hit);
      }
    }
  }

  private bindEvents() {
    const dom = this.renderer.domElement;

    const onPointerDown = (e: PointerEvent) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.markActivity();
    };

    const onPointerUp = (e: PointerEvent) => {
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (dx * dx + dy * dy > 36) return;

      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.pointer, this.camera);
      this.raycaster.layers.set(1);
      const hits = this.raycaster.intersectObjects(this.raycastTargets, false);
      if (hits.length > 0) {
        const data = hits[0].object.userData;
        if (data.kind === 'square') {
          this.callbacks.onSquareClick({ r: data.r, c: data.c });
        } else if (data.kind === 'hand') {
          this.callbacks.onHandPieceClick(data.side, data.type);
        }
      }
    };

    let lastMoveCheck = 0;
    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastMoveCheck < 45) return;
      lastMoveCheck = now;

      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.pointer, this.camera);
      this.raycaster.layers.set(1);
      const hits = this.raycaster.intersectObjects(this.raycastTargets, false);

      if (hits.length > 0) {
        const data = hits[0].object.userData;
        dom.style.cursor = 'pointer';
        if (data.kind === 'square') {
          this.hoveredSquare = { r: data.r, c: data.c };
          return;
        }
      } else {
        dom.style.cursor = 'grab';
      }
      this.hoveredSquare = null;
    };

    const onResize = () => {
      if (this.disposed) return;
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      const aspect = w / Math.max(1, h);
      this.camera.aspect = aspect;
      this.camera.fov =
        aspect < 1 ? THREE.MathUtils.clamp(44 / Math.max(0.64, aspect * 0.96), 44, 68) : 44;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      if (this.quality === 'ultra' && !this.isSoftwareGl) {
        this.configurePostProcessing(w, h);
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      this.callbacks.onWebGLContextLost?.();
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('webglcontextlost', onContextLost);
    window.addEventListener('resize', onResize);

    this.cleanupListeners = () => {
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('webglcontextlost', onContextLost);
      window.removeEventListener('resize', onResize);
    };
  }

  private cleanupListeners: () => void = () => {};

  public syncGameState(state: GameState, animateMove = true) {
    const prevState = this.lastGameState;
    this.lastGameState = state;
    if (animateMove) this.markActivity();

    const seenIds = new Set<string>();
    let anyMoved = false;

    const getOrCreateVisual = (piece: BoardPiece): PieceVisual => {
      let vis = this.pieceVisuals.get(piece.id);
      if (!vis) {
        const group = createKomaGroup(piece, this.textures);
        const flipPivot = group.getObjectByName('flipPivot') as THREE.Group;
        this.scene.add(group);
        vis = {
          id: piece.id,
          group,
          flipPivot,
          piece: { ...piece },
          startPos: new THREE.Vector3(),
          targetPos: new THREE.Vector3(),
          startRotY: piece.side === 'sente' ? 0 : Math.PI,
          targetRotY: piece.side === 'sente' ? 0 : Math.PI,
          startRotZ: piece.promoted ? Math.PI : 0,
          targetRotZ: piece.promoted ? Math.PI : 0,
          startTiltX: 0,
          targetTiltX: 0,
          animProgress: 1,
          animDuration: 0.22,
          animDelay: 0,
          moveDist: 0,
          isPromotionFlip: false,
          isAnimating: false,
          snapSoundPending: false,
          komadaiSoundPending: false,
          isSelected: false,
          locType: 'board',
        };
        this.pieceVisuals.set(piece.id, vis);
      }
      return vis;
    };

    const moveVisualTo = (
      vis: PieceVisual,
      dest: THREE.Vector3,
      side: Side,
      promoted: boolean,
      type: BoardPiece['type'],
      isNewlyAppeared: boolean,
    ) => {
      const rotY = side === 'sente' ? 0 : Math.PI;
      const rotZ = promoted ? Math.PI : 0;
      const dim = KOMA_DIMENSIONS[type];
      const tiltX = promoted ? -Math.atan2(dim.baseT - dim.tipT, dim.l) : 0;
      const adjustedDest = dest.clone();
      if (promoted) {
        adjustedDest.y += ((dim.baseT + dim.tipT) * 0.5) * Math.cos(tiltX) + 0.001;
      }

      const posChanged = vis.targetPos.distanceToSquared(adjustedDest) > 0.0001;
      const rotChanged =
        Math.abs(vis.targetRotY - rotY) > 0.01 || Math.abs(vis.targetRotZ - rotZ) > 0.01;

      if (isNewlyAppeared || !animateMove) {
        vis.group.position.copy(adjustedDest);
        vis.group.rotation.y = rotY;
        vis.flipPivot.rotation.z = rotZ;
        vis.flipPivot.rotation.x = tiltX;
        vis.startPos.copy(adjustedDest);
        vis.targetPos.copy(adjustedDest);
        vis.startRotY = vis.targetRotY = rotY;
        vis.startRotZ = vis.targetRotZ = rotZ;
        vis.startTiltX = vis.targetTiltX = tiltX;
        vis.animProgress = 1;
        vis.animDelay = 0;
        vis.moveDist = 0;
        vis.isPromotionFlip = false;
        vis.isAnimating = false;
      } else if (posChanged || rotChanged) {
        const dist = vis.group.position.distanceTo(adjustedDest);
        const promoFlip = Math.abs(vis.targetRotZ - rotZ) > 0.1;

        vis.startPos.copy(vis.group.position);
        vis.targetPos.copy(adjustedDest);
        vis.startRotY = vis.group.rotation.y;
        vis.targetRotY = rotY;
        vis.startRotZ = vis.flipPivot.rotation.z;
        vis.targetRotZ = rotZ;
        vis.startTiltX = vis.flipPivot.rotation.x;
        vis.targetTiltX = tiltX;
        vis.animProgress = 0;
        vis.moveDist = dist;
        vis.isPromotionFlip = promoFlip;

        if (vis.locType === 'hand' && posChanged) {
          // Captured piece glides onto the Komadai cleanly right after the strike
          vis.animDelay = 0.075;
          vis.animDuration = THREE.MathUtils.clamp(0.24 + dist * 0.032, 0.28, 0.36);
        } else {
          const isOppHandMove =
            vis.locType === 'board' &&
            vis.piece.side === this.opponentSide &&
            posChanged;
          // Give the seated kimono opponent 0.22s to reach forward and grasp the piece
          vis.animDelay = isOppHandMove ? 0.22 : 0;
          vis.animDuration =
            THREE.MathUtils.clamp(0.16 + dist * 0.04, 0.18, 0.29) + (promoFlip ? 0.055 : 0);
          if (isOppHandMove) {
            this.activeHandPieceId = vis.id;
            this.handFollowThroughTimer = 0;
          }
        }

        vis.isAnimating = true;
        vis.snapSoundPending = vis.locType === 'board' || !posChanged;
        vis.komadaiSoundPending = vis.locType === 'hand' && posChanged;
        anyMoved = true;
      }
    };

    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const p = state.board[r][c];
        if (!p) continue;
        seenIds.add(p.id);
        const existed = this.pieceVisuals.has(p.id);
        const vis = getOrCreateVisual(p);
        vis.piece = { ...p };
        vis.locType = 'board';
        vis.boardCoord = { r, c };
        vis.handSide = undefined;
        vis.handType = undefined;

        const world = squareToWorld(r, c);
        moveVisualTo(vis, world, p.side, p.promoted, p.type, !existed);
      }
    }

    for (const side of ['sente', 'gote'] as const) {
      const baseX = side === 'sente' ? 2.48 : -2.48;
      const baseZ = side === 'sente' ? 1.15 : -1.15;
      const sign = side === 'sente' ? 1 : -1;

      for (const type of HAND_PIECE_ORDER) {
        const ids = state.handPieceIds[side][type];
        const [ox, oz] = HAND_SLOT_OFFSETS[type];
        ids.forEach((id, idx) => {
          seenIds.add(id);
          const pieceObj: BoardPiece = { id, side, type, promoted: false };
          const existed = this.pieceVisuals.has(id);
          const vis = getOrCreateVisual(pieceObj);
          vis.piece = pieceObj;
          vis.locType = 'hand';
          vis.boardCoord = undefined;
          vis.handSide = side;
          vis.handType = type;

          const stackY = idx * 0.032;
          const stackX = (idx % 2) * 0.035 * sign;
          const dest = new THREE.Vector3(
            baseX + ox * sign + stackX,
            KOMADAI_TOP_Y + stackY,
            baseZ + oz * sign,
          );
          moveVisualTo(vis, dest, side, false, type, !existed);
        });
      }
    }

    for (const [id, vis] of this.pieceVisuals.entries()) {
      if (!seenIds.has(id)) {
        this.scene.remove(vis.group);
        this.pieceVisuals.delete(id);
      }
    }

    if (state.lastMove) {
      const toPos = squareToWorld(state.lastMove.to.r, state.lastMove.to.c);
      this.lastMoveMarkers[0].position.set(toPos.x, BOARD_TOP_Y + 0.005, toPos.z);
      this.lastMoveMarkers[0].visible = true;

      if (state.lastMove.from) {
        const fromPos = squareToWorld(state.lastMove.from.r, state.lastMove.from.c);
        this.lastMoveMarkers[1].position.set(fromPos.x, BOARD_TOP_Y + 0.005, fromPos.z);
        this.lastMoveMarkers[1].visible = true;
      } else {
        this.lastMoveMarkers[1].visible = false;
      }
    } else {
      this.lastMoveMarkers[0].visible = false;
      this.lastMoveMarkers[1].visible = false;
    }

    if (state.inCheck) {
      const kingCoord = findKing(state.board, state.turn);
      if (kingCoord) {
        const kp = squareToWorld(kingCoord.r, kingCoord.c);
        this.checkRing.position.set(kp.x, BOARD_TOP_Y + 0.009, kp.z);
        this.checkRing.visible = true;
        if (animateMove && prevState && prevState.ply < state.ply) {
          shogiAudio.playCheckWarning();
        }
      } else {
        this.checkRing.visible = false;
      }
    } else {
      this.checkRing.visible = false;
    }

    if (animateMove && anyMoved && state.status === 'checkmate' && prevState?.status === 'playing') {
      shogiAudio.playEndgameChord();
    }
  }

  public setSelection(
    selectedCoord: SquareCoord | null,
    selectedHand: { side: Side; type: HandPieceType } | null,
    legalTargets: SquareCoord[],
  ) {
    this.currentLegalTargets = legalTargets;

    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        this.squareHighlights[r][c].visible = false;
      }
    }

    for (const t of legalTargets) {
      const hl = this.squareHighlights[t.r][t.c];
      const hasOpp = Boolean(this.lastGameState?.board[t.r][t.c]);
      const mat = hl.material as THREE.MeshBasicMaterial;
      mat.color.setHex(hasOpp ? 0xd9583b : 0xdfb259);
      mat.opacity = hasOpp ? 0.34 : 0.28;
      hl.visible = true;
    }

    if (selectedCoord) {
      const pos = squareToWorld(selectedCoord.r, selectedCoord.c);
      this.selectionRing.position.set(pos.x, BOARD_TOP_Y + 0.009, pos.z);
      this.selectionRing.visible = true;
    } else {
      this.selectionRing.visible = false;
    }

    for (const vis of this.pieceVisuals.values()) {
      if (
        selectedCoord &&
        vis.locType === 'board' &&
        vis.boardCoord?.r === selectedCoord.r &&
        vis.boardCoord?.c === selectedCoord.c
      ) {
        vis.isSelected = true;
      } else if (
        selectedHand &&
        vis.locType === 'hand' &&
        vis.handSide === selectedHand.side &&
        vis.handType === selectedHand.type
      ) {
        const ids = this.lastGameState?.handPieceIds[selectedHand.side][selectedHand.type] || [];
        vis.isSelected = ids[ids.length - 1] === vis.id;
      } else {
        vis.isSelected = false;
      }
    }
  }

  public setBestMoveHint(move: ShogiMove | null) {
    while (this.bestMoveMarkerGroup.children.length > 0) {
      const ch = this.bestMoveMarkerGroup.children[0] as THREE.Mesh;
      ch.geometry?.dispose();
      if (Array.isArray(ch.material)) ch.material.forEach((m) => m.dispose());
      else ch.material?.dispose();
      this.bestMoveMarkerGroup.remove(ch);
    }

    if (!move) {
      this.bestMoveMarkerGroup.visible = false;
      return;
    }

    const toPos = squareToWorld(move.to.r, move.to.c);
    toPos.y = BOARD_TOP_Y + 0.015;

    const ringGeo = new THREE.RingGeometry(0.11, 0.145, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x3ec48f,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.copy(toPos);
    this.bestMoveMarkerGroup.add(ring);

    if (move.from) {
      const fromPos = squareToWorld(move.from.r, move.from.c);
      fromPos.y = BOARD_TOP_Y + 0.015;
      const midPos = fromPos.clone().lerp(toPos, 0.5);
      midPos.y += 0.34;

      const curve = new THREE.QuadraticBezierCurve3(fromPos, midPos, toPos);
      const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.014, 8, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: 0x3ec48f,
        transparent: true,
        opacity: 0.85,
      });
      this.bestMoveMarkerGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
    }

    this.bestMoveMarkerGroup.visible = true;
  }

  public setCameraPreset(preset: CameraPreset) {
    this.markActivity();
    this.camDampLambda = 5.5;
    switch (preset) {
      case 'standard':
        _targetCamPos.set(0, 7.25, 3.1);
        _targetCamLook.set(0, 2.55, 0.22);
        break;
      case 'gote':
        _targetCamPos.set(0, 7.25, -3.1);
        _targetCamLook.set(0, 2.55, -0.22);
        break;
      case 'overhead':
        _targetCamPos.set(0, 7.45, 0.25);
        _targetCamLook.set(0, 2.58, 0);
        break;
      case 'cinematic':
        _targetCamPos.set(5.2, 6.4, 5.6);
        _targetCamLook.set(0, 3.2, -0.7);
        break;
      case 'side':
        _targetCamPos.set(6.6, 5.0, 2.2);
        _targetCamLook.set(0, 3.1, -0.6);
        break;
    }
    this.cameraGoalActive = true;
  }

  /** Smoothly glides camera to a custom cinematic angle for Highlight Playback */
  public setCinematicShot(
    pos: [number, number, number],
    lookAt: [number, number, number],
    dampLambda = 2.4,
  ) {
    this.markActivity();
    this.camDampLambda = dampLambda;
    _targetCamPos.set(pos[0], pos[1], pos[2]);
    _targetCamLook.set(lookAt[0], lookAt[1], lookAt[2]);
    this.cameraGoalActive = true;
  }

  private startLoop() {
    const afterDraw = (cb: () => void) => {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const dt = Math.min(Math.max(0, (now - this.lastFrameTime) / 1000), 0.05);
      this.lastFrameTime = now;
      this.elapsed += dt;

      if (this.cameraGoalActive) {
        const alpha = 1 - Math.exp(-this.camDampLambda * dt);
        this.camera.position.lerp(_targetCamPos, alpha);
        this.controls.target.lerp(_targetCamLook, alpha);
        if (
          this.camera.position.distanceToSquared(_targetCamPos) < 0.0005 &&
          this.controls.target.distanceToSquared(_targetCamLook) < 0.0005
        ) {
          this.camera.position.copy(_targetCamPos);
          this.controls.target.copy(_targetCamLook);
          this.cameraGoalActive = false;
        }
      }

      this.controls.update();

      // Gentle sunbeam dust motes & warm Andon lantern candle shimmer in Ultra mode
      if (this.dustParticles) {
        this.dustParticles.rotation.y = this.elapsed * 0.015;
        this.dustParticles.position.y = Math.sin(this.elapsed * 0.45) * 0.08;
      }
      if (this.quality === 'ultra' && this.andonLight) {
        this.andonLight.intensity =
          1.25 + Math.sin(this.elapsed * 2.3) * 0.045 + Math.sin(this.elapsed * 5.1) * 0.025;
      }

      // Lifelike Kimono opponent breathing, contemplative board gaze, & articulated hand-carry IK
      if (this.opponent) {
        const camBehindOpponent =
          (this.opponentSide === 'gote' && this.camera.position.z < -2.35 && this.camera.position.y < 9.5) ||
          (this.opponentSide === 'sente' && this.camera.position.z > 2.35 && this.camera.position.y < 9.5);
        this.opponent.group.visible = !camBehindOpponent;

        const carriedVis = this.activeHandPieceId
          ? this.pieceVisuals.get(this.activeHandPieceId)
          : undefined;
        let handTarget: THREE.Vector3 | null = null;
        let pinchAmt = 0;

        if (carriedVis && carriedVis.isAnimating) {
          if (carriedVis.animDelay > 0) {
            this.handTargetPos.copy(carriedVis.startPos);
            this.handTargetPos.y += 0.24;
            pinchAmt = 0.65;
          } else {
            this.handTargetPos.copy(carriedVis.group.position);
            this.handTargetPos.y += 0.16;
            pinchAmt = 1.0;
          }
          this.lastCarriedPos.copy(this.handTargetPos);
          handTarget = this.handTargetPos;
        } else if (this.handFollowThroughTimer > 0) {
          this.handFollowThroughTimer = Math.max(0, this.handFollowThroughTimer - dt);
          handTarget = this.lastCarriedPos;
          pinchAmt = 0.28;
        }

        const breath = Math.sin(this.elapsed * 1.45);
        const isReaching = handTarget !== null;
        const targetTorsoPitch = isReaching
          ? 0.18
          : (this.opponentThinking ? 0.05 : 0.0) + breath * 0.008;
        this.opponent.torsoPivot.position.y = 2.38 + breath * 0.014;
        this.opponent.torsoPivot.rotation.x = THREE.MathUtils.damp(
          this.opponent.torsoPivot.rotation.x,
          targetTorsoPitch,
          isReaching ? 9 : 4,
          dt,
        );

        let targetHeadX = this.opponentThinking
          ? 0.36 + Math.sin(this.elapsed * 0.7) * 0.025
          : 0.29 + Math.sin(this.elapsed * 0.4) * 0.015;
        let targetHeadY = this.opponentThinking
          ? Math.sin(this.elapsed * 0.55) * 0.06
          : Math.sin(this.elapsed * 0.25) * 0.025;
        if (isReaching && handTarget) {
          targetHeadX = 0.42;
          const xSign = this.opponentSide === 'gote' ? 1 : -1;
          targetHeadY = THREE.MathUtils.clamp(handTarget.x * 0.12 * xSign, -0.25, 0.25);
        }

        this.opponent.headPivot.rotation.x = THREE.MathUtils.damp(
          this.opponent.headPivot.rotation.x,
          targetHeadX,
          5,
          dt,
        );
        this.opponent.headPivot.rotation.y = THREE.MathUtils.damp(
          this.opponent.headPivot.rotation.y,
          targetHeadY,
          4.5,
          dt,
        );

        this.opponent.setRightHandWorldTarget(handTarget, pinchAmt, dt);
      }

      // Dynamic idle atmosphere (falling cherry blossom petals & rising incense smoke)
      const isIdle = this.elapsed - this.lastActivityAt > 4.5;
      if (this.idleMode === 'auto' && isIdle && this.idleEffects.length === 0) {
        this.addIdleAtmosphereEffect('incense');
        this.addIdleAtmosphereEffect('sakura');
      }
      const targetIntensity =
        this.idleMode === 'off'
          ? 0
          : this.idleMode !== 'auto'
          ? 1
          : isIdle
          ? 1
          : 0.14;
      this.idleIntensity = THREE.MathUtils.damp(this.idleIntensity, targetIntensity, 1.1, dt);
      for (const eff of this.idleEffects) {
        const activeForMode =
          this.idleMode === 'auto' ||
          this.idleMode === 'both' ||
          this.idleMode === eff.type;
        eff.update(dt, this.elapsed, activeForMode ? this.idleIntensity : 0);
      }

      for (const vis of this.pieceVisuals.values()) {
        if (vis.isAnimating) {
          if (vis.animDelay > 0) {
            vis.animDelay = Math.max(0, vis.animDelay - dt);
            continue;
          }

          vis.animProgress = Math.min(1, vis.animProgress + dt / vis.animDuration);
          const t = vis.animProgress;

          // Horizontal glide arrives right before final downward snap (0..88% of duration)
          const ht = Math.min(1, t / 0.88);
          const hx = ht * ht * (3 - 2 * ht);
          _v3.lerpVectors(vis.startPos, vis.targetPos, hx);

          // Realistic lift-and-snap arc: quick clean lift, poised carry, accelerating snap down
          let peak =
            vis.locType === 'hand'
              ? 0.34
              : THREE.MathUtils.clamp(0.12 + vis.moveDist * 0.045, 0.14, 0.27);
          if (vis.isPromotionFlip) {
            peak = Math.max(peak, 0.25);
          }
          const liftEnv =
            t < 0.32
              ? Math.sin((t / 0.32) * (Math.PI / 2))
              : 1 - Math.pow((t - 0.32) / 0.68, 1.9);
          const arcHeight = Math.max(0, liftEnv) * peak;
          _v3.y += arcHeight;

          vis.group.position.copy(_v3);
          vis.group.rotation.y = THREE.MathUtils.lerp(vis.startRotY, vis.targetRotY, hx);

          // Mid-air promotion flip centered cleanly while elevated
          const ft = THREE.MathUtils.clamp((t - 0.2) / 0.56, 0, 1);
          const fe = ft * ft * (3 - 2 * ft);
          vis.flipPivot.rotation.z = THREE.MathUtils.lerp(vis.startRotZ, vis.targetRotZ, fe);

          // Subtle natural finger-lift pitch that levels crisp on impact
          const flightPitch = Math.sin(t * Math.PI) * (vis.locType === 'board' ? -0.14 : 0.1);
          vis.flipPivot.rotation.x =
            THREE.MathUtils.lerp(vis.startTiltX, vis.targetTiltX, hx) + flightPitch;

          const shadow = vis.group.getObjectByName('komaShadow') as THREE.Mesh | undefined;
          if (shadow) {
            shadow.position.y = Math.max(0.002, 0.002 - arcHeight);
          }

          if (vis.animProgress >= 1) {
            vis.isAnimating = false;
            vis.group.position.copy(vis.targetPos);
            vis.group.rotation.y = vis.targetRotY;
            vis.flipPivot.rotation.z = vis.targetRotZ;
            vis.flipPivot.rotation.x = vis.targetTiltX;
            if (shadow) shadow.position.y = 0.002;
            if (this.activeHandPieceId === vis.id) {
              this.activeHandPieceId = null;
              this.handFollowThroughTimer = 0.14;
              this.lastCarriedPos.copy(vis.targetPos);
              this.lastCarriedPos.y += 0.16;
            }
            if (vis.snapSoundPending) {
              vis.snapSoundPending = false;
              shogiAudio.playKomaSnap(
                vis.piece.type === 'HI' || vis.piece.type === 'KA' || vis.piece.type === 'OU',
              );
            } else if (vis.komadaiSoundPending) {
              vis.komadaiSoundPending = false;
              shogiAudio.playKomadaiPlace();
            }
          }
        } else {
          const liftTarget = vis.isSelected ? vis.targetPos.y + 0.068 : vis.targetPos.y;
          vis.group.position.y = THREE.MathUtils.damp(
            vis.group.position.y,
            liftTarget,
            18,
            dt,
          );
        }
      }

      if (this.hoveredSquare && this.currentLegalTargets.length > 0) {
        const isLegal = this.currentLegalTargets.some(
          (t) => t.r === this.hoveredSquare!.r && t.c === this.hoveredSquare!.c,
        );
        if (isLegal) {
          const hl = this.squareHighlights[this.hoveredSquare.r][this.hoveredSquare.c];
          (hl.material as THREE.MeshBasicMaterial).opacity = 0.5;
        }
      }

      if (this.composer && !this.isSoftwareGl) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }

      if (this.isSoftwareGl) {
        afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      tick();
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.cleanupListeners();
    this.controls.dispose();
    this.composer?.dispose();
    this.textures.dispose();
    this.envRenderTarget.dispose();
    this.opponent?.dispose();
    for (const eff of this.idleEffects) {
      eff.dispose();
    }
    this.idleEffects = [];
    clearKomaCaches();

    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
