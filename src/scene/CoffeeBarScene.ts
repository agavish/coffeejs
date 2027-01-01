import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DrinkSpec, ROAST_PROFILES, RoastLevel } from '../data/drinks';
import { GrinderSpec } from '../data/grinders';
import { MachineSpec } from '../data/machines';
import { BuiltGrinder, buildGrinderMesh } from './GrinderBuilder';
import { EspressoStreamVisual } from './EspressoStream';
import { GrindingVisual } from './GrindingVisual';
import { BuiltMachine, buildMachineMesh } from './MachineBuilder';
import {
  DynamicDisplayTexture,
  createCoffeeGroundsTexture,
  createDrinkTopTexture,
  createPressureGaugeTexture,
  createSoftParticleTexture,
  createTileBacksplashTexture,
  createWalnutTexture,
  createWholeBeansTexture,
} from './ProceduralTextures';

export type CameraStage = 'overview' | 'grind' | 'prep' | 'pull' | 'steam' | 'serve';
export type PortafilterStyle = 'bottomless' | 'double-spout';

export interface SceneVisualState {
  stage: CameraStage;
  powerOn: boolean;
  portafilterStyle: PortafilterStyle;
  capsuleOpen: boolean;
  grindProgress: number;
  isGrinding: boolean;
  grindDialNorm: number;
  wdtProgress: number;
  wdtAngle: number;
  wdtActive: boolean;
  tampProgress: number;
  isTamping: boolean;
  portafilterLocked: boolean;
  isPulling: boolean;
  isHotWater: boolean;
  pressureBar: number;
  flowRate: number;
  yieldRatio: number;
  channelingSeverity: number;
  flowPaddlePos: number;
  isSteaming: boolean;
  steamDepth: number;
  milkStretchRatio: number;
  milkTempC: number;
  steamZone: 'off' | 'purge' | 'high' | 'stretch' | 'vortex' | 'screech';
  pourProgress: number;
  scaleGrams: number;
  scaleSeconds: number;
  pidTempC: number;
}

export class CoffeeBarScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;

  // Demand-driven RAF loop (0% CPU/GPU when idle!)
  private rafId: number | null = null;
  private lastTs = 0;
  private elapsedT = 0;
  private settleRemaining = 0.6;
  private inTick = false;
  private disposed = false;

  // Shared procedural textures (never disposed when swapping machine/grinder/drink)
  private walnutTex: THREE.CanvasTexture;
  private tileTex: THREE.CanvasTexture;
  private gaugeTex: THREE.CanvasTexture;
  private groundsTex: THREE.CanvasTexture;
  private wholeBeansTex: THREE.CanvasTexture;
  private milkVortexTex: THREE.CanvasTexture;
  private scaleDisplay: DynamicDisplayTexture;
  private sharedTextures = new Set<THREE.Texture>();

  // Dynamic assemblies
  private machineSlot = new THREE.Group();
  private grinderSlot = new THREE.Group();
  private cupSlot = new THREE.Group();

  private builtMachine!: BuiltMachine;
  private builtGrinder!: BuiltGrinder;

  // Reusable hero props
  private portafilterGroup = new THREE.Group();
  private doubleSpoutGroup = new THREE.Group();
  private coffeeBedMesh!: THREE.Mesh;
  private coffeeMoundMesh!: THREE.Mesh;
  private wdtGroup = new THREE.Group();
  private tamperGroup = new THREE.Group();
  private tampingMatMesh!: THREE.Mesh;
  private scaleGroup = new THREE.Group();
  private pitcherGroup = new THREE.Group();
  private milkSurfaceMesh!: THREE.Mesh;

  // Dynamic liquid & particle effects
  private grindingVisual!: GrindingVisual;
  private espressoStream!: EspressoStreamVisual;
  private hotWaterStreamMesh!: THREE.Mesh;
  private steamParticles!: THREE.Points;
  private pourStreamMesh!: THREE.Mesh;
  private stepPinMesh!: THREE.Mesh;

  // Cup liquid meshes + exact taper dimensions
  private cupLiquidMesh!: THREE.Mesh;
  private cupTopDisk!: THREE.Mesh;
  private cupMaxHeight = 0.25;
  private cupBaseY = 0.04;
  private cupTopRadius = 0.13;
  private cupBotRadius = 0.082;

  // Active config
  private machineSpec!: MachineSpec;
  private grinderSpec!: GrinderSpec;
  private drinkSpec!: DrinkSpec;
  private roastLevel: RoastLevel = 'medium';

  // Camera transition state
  private desiredCamPos = new THREE.Vector3(0.45, 1.55, 4.35);
  private desiredTarget = new THREE.Vector3(0.1, 0.72, 0.1);
  private isGlidingCamera = false;

  // Pointer tap & throttled hover raycasting
  private raycaster = new THREE.Raycaster();
  private pointerNDC = new THREE.Vector2();
  private tapStart = { x: 0, y: 0 };
  private lastHoverCheck = 0;
  private onAction?: (action: string) => void;
  private onCameraMoved?: (movedFromDefault: boolean) => void;
  private onHoverLabel?: (label: string | null, x: number, y: number) => void;

  // Visual state snapshot
  private vState: SceneVisualState = {
    stage: 'overview',
    powerOn: true,
    portafilterStyle: 'bottomless',
    capsuleOpen: false,
    grindProgress: 0,
    isGrinding: false,
    grindDialNorm: 0.35,
    wdtProgress: 0,
    wdtAngle: 0,
    wdtActive: false,
    tampProgress: 0,
    isTamping: false,
    portafilterLocked: false,
    isPulling: false,
    isHotWater: false,
    pressureBar: 0,
    flowRate: 0,
    yieldRatio: 0,
    channelingSeverity: 0,
    flowPaddlePos: 0.75,
    isSteaming: false,
    steamDepth: 0.35,
    milkStretchRatio: 0,
    milkTempC: 4,
    steamZone: 'off',
    pourProgress: 0,
    scaleGrams: 0,
    scaleSeconds: 0,
    pidTempC: 93,
  };

  private bellowsSquish = 0;
  private lastScaleText = '';
  private lastPidText = '';

  constructor(
    container: HTMLElement,
    initialMachine: MachineSpec,
    initialGrinder: GrinderSpec,
    initialDrink: DrinkSpec,
    onAction?: (action: string) => void,
    onCameraMoved?: (movedFromDefault: boolean) => void,
    onHoverLabel?: (label: string | null, x: number, y: number) => void
  ) {
    this.container = container;
    this.onAction = onAction;
    this.onCameraMoved = onCameraMoved;
    this.onHoverLabel = onHoverLabel;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    // Cap DPR at 1.5 for crisp visuals with huge GPU fillrate savings!
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // Bake shadows on demand instead of every frame!
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf3ece1);
    this.scene.fog = new THREE.Fog(0xf3ece1, 8.5, 18);

    this.camera = new THREE.PerspectiveCamera(
      36,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      40
    );

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.enablePan = true;
    this.controls.enableZoom = true;
    this.controls.minDistance = 1.25;
    this.controls.maxDistance = 9.5;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minPolarAngle = 0.12;
    this.controls.addEventListener('start', () => {
      this.isGlidingCamera = false;
      this.onCameraMoved?.(true);
      this.wake(0.45);
    });
    // Only wake on external user input (wheel/drag), NEVER re-wake during tick()'s own controls.update()!
    this.controls.addEventListener('change', () => {
      if (!this.inTick) this.wake(0.35);
    });

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.7;
    pmrem.dispose();

    this.walnutTex = createWalnutTexture();
    this.tileTex = createTileBacksplashTexture();
    this.gaugeTex = createPressureGaugeTexture();
    this.groundsTex = createCoffeeGroundsTexture();
    this.wholeBeansTex = createWholeBeansTexture();
    this.milkVortexTex = createDrinkTopTexture('milk-vortex');
    this.scaleDisplay = new DynamicDisplayTexture(220, 72);
    this.sharedTextures.add(this.walnutTex);
    this.sharedTextures.add(this.tileTex);
    this.sharedTextures.add(this.gaugeTex);
    this.sharedTextures.add(this.groundsTex);
    this.sharedTextures.add(this.wholeBeansTex);
    this.sharedTextures.add(this.milkVortexTex);
    this.sharedTextures.add(this.scaleDisplay.texture);

    this.setupLighting();
    this.buildCafeEnvironment();
    this.buildBaristaProps();
    this.buildEffects();

    this.machineSlot.position.set(0.18, 0, -0.05);
    this.grinderSlot.position.set(-1.18, 0, 0.05);
    this.scene.add(this.machineSlot);
    this.scene.add(this.grinderSlot);
    this.scene.add(this.cupSlot);

    this.setMachine(initialMachine);
    this.setGrinder(initialGrinder);
    this.setDrink(initialDrink, 'medium');

    this.bindEvents();
    this.snapToDefaultView();
    this.bakeShadows();
    this.wake(0.4);
  }

  private disposeGroupChildren(group: THREE.Group): void {
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) {
        mesh.geometry.dispose();
      }
      if (mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial;
          if (std.map && !this.sharedTextures.has(std.map)) {
            std.map.dispose();
          }
          m.dispose();
        }
      }
    });
    group.clear();
  }

  public bakeShadows(): void {
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Wakes the demand-driven render loop cleanly for at least `seconds` */
  public wake(seconds = 0.35): void {
    if (this.disposed) return;
    this.settleRemaining = Math.max(this.settleRemaining, seconds);
    if (this.rafId === null) {
      this.lastTs = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  private hasContinuousActivity(): boolean {
    const s = this.vState;
    return (
      this.isGlidingCamera ||
      s.isGrinding ||
      !!this.grindingVisual?.group.visible ||
      s.wdtActive ||
      s.isTamping ||
      s.isPulling ||
      s.isHotWater ||
      s.isSteaming ||
      (s.pourProgress > 0.01 && s.pourProgress < 0.99) ||
      this.bellowsSquish > 0.01
    );
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xfff7ea, 0xc7ad91, 0.8);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff2dc, 2.0);
    sun.position.set(3.4, 5.0, 3.8);
    sun.castShadow = true;
    // Fast 512x512 baked shadow map = 4x lighter than 1024x1024 dynamic!
    sun.shadow.mapSize.set(512, 512);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 14;
    sun.shadow.camera.left = -3.0;
    sun.shadow.camera.right = 3.0;
    sun.shadow.camera.top = 3.0;
    sun.shadow.camera.bottom = -1.2;
    sun.shadow.bias = -0.001;
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight(0xdbe8f5, 0.58);
    fill.position.set(-3.8, 2.6, 2.2);
    this.scene.add(fill);

    const rim = new THREE.PointLight(0xffd7a8, 1.0, 7);
    rim.position.set(0.3, 2.0, -1.0);
    this.scene.add(rim);
  }

  private buildCafeEnvironment(): void {
    const counterMat = new THREE.MeshStandardMaterial({
      map: this.walnutTex,
      roughness: 0.42,
      metalness: 0.04,
    });
    const counter = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.18, 3.8), counterMat);
    counter.position.set(0, -0.09, 0.45);
    counter.receiveShadow = true;
    this.scene.add(counter);

    // Warm lower café cabinet apron below the walnut counter (keeps collapsed mobile view grounded!)
    const cabinetMat = new THREE.MeshStandardMaterial({ color: 0x3b2c23, roughness: 0.78, metalness: 0.04 });
    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(8.8, 2.4, 3.6), cabinetMat);
    cabinet.position.set(0, -1.38, 0.3);
    this.scene.add(cabinet);

    const wallMat = new THREE.MeshStandardMaterial({
      map: this.tileTex,
      roughness: 0.65,
      metalness: 0.02,
    });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(11, 5.2), wallMat);
    wall.position.set(0, 2.35, -1.15);
    wall.receiveShadow = true;
    this.scene.add(wall);

    const shelf = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.06, 0.34), counterMat);
    shelf.position.set(-0.2, 2.22, -0.96);
    shelf.castShadow = true;
    shelf.receiveShadow = true;
    this.scene.add(shelf);

    const jarMat = new THREE.MeshStandardMaterial({ color: 0xeae1d3, roughness: 0.35 });
    const jar1 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.28, 16), jarMat);
    jar1.position.set(-1.35, 2.39, -0.96);
    jar1.castShadow = true;
    this.scene.add(jar1);
    const jarLid = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.03, 16), counterMat);
    jarLid.position.set(-1.35, 2.54, -0.96);
    this.scene.add(jarLid);

    this.tampingMatMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.016, 0.56),
      new THREE.MeshStandardMaterial({ color: 0x2a2623, roughness: 0.85 })
    );
    this.tampingMatMesh.position.set(-0.48, 0.008, 0.84);
    this.tampingMatMesh.receiveShadow = true;
    this.scene.add(this.tampingMatMesh);

    const cloth = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.032, 0.52),
      new THREE.MeshStandardMaterial({ color: 0xd6cab8, roughness: 0.92 })
    );
    cloth.position.set(1.52, 0.016, 0.55);
    cloth.rotation.y = 0.08;
    cloth.receiveShadow = true;
    this.scene.add(cloth);
  }

  private buildBaristaProps(): void {
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe6e9ec, metalness: 0.88, roughness: 0.16 });
    const woodMat = new THREE.MeshStandardMaterial({ map: this.walnutTex, roughness: 0.44, metalness: 0.05 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1d1d1f, roughness: 0.55, metalness: 0.3 });

    // Portafilter
    const basketOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.128, 0.11, 24, 1, true), chromeMat);
    basketOuter.material.side = THREE.DoubleSide;
    basketOuter.castShadow = true;
    this.portafilterGroup.add(basketOuter);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.013, 10, 24), chromeMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.054;
    this.portafilterGroup.add(rim);

    const screenDisk = new THREE.Mesh(
      new THREE.CircleGeometry(0.125, 20),
      new THREE.MeshStandardMaterial({ color: 0x8d8e91, metalness: 0.85, roughness: 0.42, side: THREE.DoubleSide })
    );
    screenDisk.rotation.x = Math.PI / 2;
    screenDisk.position.y = -0.052;
    this.portafilterGroup.add(screenDisk);

    [-1, 1].forEach((s) => {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.022, 0.048), chromeMat);
      ear.position.set(s * 0.15, 0.04, 0);
      this.portafilterGroup.add(ear);
    });

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.032, 0.14, 12), chromeMat);
    neck.rotation.x = Math.PI / 2;
    neck.position.set(0, 0.01, 0.19);
    this.portafilterGroup.add(neck);

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.046, 0.38, 16), woodMat);
    handle.rotation.x = Math.PI / 2;
    handle.position.set(0, 0.005, 0.43);
    handle.castShadow = true;
    this.portafilterGroup.add(handle);

    const groundsMat = new THREE.MeshStandardMaterial({
      map: this.groundsTex,
      roughness: 0.94,
      metalness: 0.02,
    });

    this.coffeeBedMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.123, 0.12, 0.092, 22), groundsMat);
    this.coffeeBedMesh.position.y = -0.04;
    this.coffeeBedMesh.scale.y = 0.01;
    this.coffeeBedMesh.visible = false;
    this.portafilterGroup.add(this.coffeeBedMesh);

    // Sculpted fluffy volcanic mound of freshly ground coffee (angle-of-repose cone with crumbly micro-lumps!)
    const moundGeo = new THREE.ConeGeometry(0.12, 0.088, 24, 5, false);
    const mPos = moundGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < mPos.count; i++) {
      let x = mPos.getX(i);
      let y = mPos.getY(i); // -0.044 (base) to +0.044 (tip)
      let z = mPos.getZ(i);
      const hNorm = (y + 0.044) / 0.088; // 0 at base -> 1 at peak
      const angle = Math.atan2(z, x);
      const r = Math.hypot(x, z);

      // Soften the sharp cone tip into a realistic rounded granular heap (angle of repose ~36 deg)
      if (hNorm > 0.02) {
        const domeY = Math.pow(hNorm, 0.78) * 0.088 - 0.044;
        const lump =
          (Math.sin(angle * 5.0 + hNorm * 9.0) * 0.0055 +
            Math.cos(angle * 9.0 - hNorm * 6.0) * 0.0035) *
          Math.sin(hNorm * Math.PI);
        y = domeY + lump;
        if (r > 0.001) {
          const rScale = 1 + (Math.sin(angle * 7.0 + hNorm * 11.0) * 0.065) * Math.sin(hNorm * Math.PI);
          x *= rScale;
          z *= rScale;
        }
      }
      mPos.setXYZ(i, x, y, z);
    }
    moundGeo.computeVertexNormals();
    this.coffeeMoundMesh = new THREE.Mesh(moundGeo, groundsMat);
    this.coffeeMoundMesh.visible = false;
    this.portafilterGroup.add(this.coffeeMoundMesh);

    // Chrome Double-Spout Attachment
    const spoutChamber = new THREE.Mesh(new THREE.CylinderGeometry(0.126, 0.042, 0.065, 20), chromeMat);
    spoutChamber.position.y = -0.082;
    this.doubleSpoutGroup.add(spoutChamber);

    const spoutNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.04, 14), chromeMat);
    spoutNeck.position.y = -0.118;
    this.doubleSpoutGroup.add(spoutNeck);

    [-1, 1].forEach((dir) => {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.011, 0.075, 10), chromeMat);
      arm.position.set(dir * 0.036, -0.138, 0);
      arm.rotation.z = dir * 0.55;
      this.doubleSpoutGroup.add(arm);
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.009, 0.032, 10), chromeMat);
      tip.position.set(dir * 0.052, -0.165, 0);
      this.doubleSpoutGroup.add(tip);
    });
    this.doubleSpoutGroup.visible = false;
    this.portafilterGroup.add(this.doubleSpoutGroup);

    this.portafilterGroup.position.set(-0.48, 0.075, 0.84);
    this.scene.add(this.portafilterGroup);

    // WDT Tool
    const wdtHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.026, 0.18, 14), woodMat);
    wdtHandle.position.y = 0.22;
    this.wdtGroup.add(wdtHandle);

    const needleMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, metalness: 0.9, roughness: 0.18 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 6) * Math.PI * 2;
      const r = i === 0 ? 0 : 0.038;
      const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.002, 0.15, 5), needleMat);
      needle.position.set(Math.cos(a) * r, 0.06, Math.sin(a) * r);
      this.wdtGroup.add(needle);
    }
    this.wdtGroup.visible = false;
    this.scene.add(this.wdtGroup);

    // Tamper
    const tamperBase = new THREE.Mesh(new THREE.CylinderGeometry(0.122, 0.124, 0.042, 22), chromeMat);
    tamperBase.position.y = 0.021;
    tamperBase.castShadow = true;
    this.tamperGroup.add(tamperBase);

    const tamperKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.036, 0.16, 18), woodMat);
    tamperKnob.position.y = 0.12;
    this.tamperGroup.add(tamperKnob);

    const tamperCap = new THREE.Mesh(new THREE.SphereGeometry(0.062, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), woodMat);
    tamperCap.position.y = 0.2;
    this.tamperGroup.add(tamperCap);

    this.tamperGroup.position.set(-0.82, 0.016, 0.94);
    this.scene.add(this.tamperGroup);

    // Scale
    const scaleBody = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.034, 0.44), darkMat);
    scaleBody.position.y = 0.017;
    scaleBody.castShadow = true;
    scaleBody.receiveShadow = true;
    this.scaleGroup.add(scaleBody);

    const scaleScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.32, 0.08),
      new THREE.MeshBasicMaterial({ map: this.scaleDisplay.texture })
    );
    scaleScreen.rotation.x = -Math.PI / 2;
    scaleScreen.position.set(0, 0.036, 0.16);
    this.scaleGroup.add(scaleScreen);
    this.scene.add(this.scaleGroup);

    // Milk Pitcher
    const pitcherBody = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.18, 0.36, 24, 1, true), chromeMat);
    pitcherBody.material.side = THREE.DoubleSide;
    pitcherBody.position.y = 0.18;
    pitcherBody.castShadow = true;
    this.pitcherGroup.add(pitcherBody);

    const pitcherBottom = new THREE.Mesh(new THREE.CircleGeometry(0.18, 20), chromeMat);
    pitcherBottom.rotation.x = -Math.PI / 2;
    pitcherBottom.position.y = 0.004;
    this.pitcherGroup.add(pitcherBottom);

    const spout = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.1, 10, 1, true), chromeMat);
    spout.rotation.z = Math.PI / 2;
    spout.rotation.y = Math.PI / 2;
    spout.position.set(-0.15, 0.34, 0);
    this.pitcherGroup.add(spout);

    const pHandle = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.016, 8, 16, Math.PI * 1.1), chromeMat);
    pHandle.rotation.z = -Math.PI / 2;
    pHandle.position.set(0.17, 0.21, 0);
    this.pitcherGroup.add(pHandle);

    this.milkSurfaceMesh = new THREE.Mesh(
      new THREE.CircleGeometry(0.155, 24),
      new THREE.MeshStandardMaterial({ map: this.milkVortexTex, roughness: 0.22, metalness: 0.05 })
    );
    this.milkSurfaceMesh.rotation.x = -Math.PI / 2;
    this.milkSurfaceMesh.position.y = 0.16;
    this.pitcherGroup.add(this.milkSurfaceMesh);

    this.pitcherGroup.position.set(1.2, 0, 0.62);
    this.scene.add(this.pitcherGroup);
  }

  private buildEffects(): void {
    const particleTex = createSoftParticleTexture();
    this.sharedTextures.add(particleTex);

    this.grindingVisual = new GrindingVisual(particleTex);
    this.scene.add(this.grindingVisual.group);

    this.espressoStream = new EspressoStreamVisual();
    this.scene.add(this.espressoStream.group);

    this.hotWaterStreamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.007, 0.42, 10),
      new THREE.MeshStandardMaterial({ color: 0xeef6fc, roughness: 0.1, transparent: true, opacity: 0.65 })
    );
    this.hotWaterStreamMesh.visible = false;
    this.scene.add(this.hotWaterStreamMesh);

    this.pourStreamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.011, 0.42, 10),
      new THREE.MeshStandardMaterial({ color: 0xfbf6ee, roughness: 0.2 })
    );
    this.pourStreamMesh.visible = false;
    this.scene.add(this.pourStreamMesh);

    const steamCount = 42;
    const steamGeo = new THREE.BufferGeometry();
    const steamPos = new Float32Array(steamCount * 3);
    for (let i = 0; i < steamCount; i++) {
      steamPos[i * 3] = (Math.random() - 0.5) * 0.16;
      steamPos[i * 3 + 1] = Math.random() * 0.45;
      steamPos[i * 3 + 2] = (Math.random() - 0.5) * 0.16;
    }
    steamGeo.setAttribute('position', new THREE.BufferAttribute(steamPos, 3));
    this.steamParticles = new THREE.Points(
      steamGeo,
      new THREE.PointsMaterial({
        color: 0xffffff,
        map: particleTex,
        size: 0.14,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      })
    );
    this.steamParticles.visible = false;
    this.scene.add(this.steamParticles);

    // Subtle terracotta halo ring highlighting the active step's physical 3D machine control
    this.stepPinMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.068, 0.008, 10, 24),
      new THREE.MeshBasicMaterial({ color: 0xd96f32, transparent: true, opacity: 0.85 })
    );
    this.stepPinMesh.visible = false;
    this.scene.add(this.stepPinMesh);
  }

  public setMachine(spec: MachineSpec): void {
    this.machineSpec = spec;
    this.disposeGroupChildren(this.machineSlot);
    this.builtMachine = buildMachineMesh(spec, this.walnutTex, this.gaugeTex, this.wholeBeansTex);
    this.machineSlot.add(this.builtMachine.group);

    const hasPF = spec.portafilterMm > 0;
    this.portafilterGroup.visible = hasPF;
    this.tamperGroup.visible = spec.capabilities.requiresPuckPrep;
    this.tampingMatMesh.visible = spec.capabilities.requiresPuckPrep;
    this.scaleGroup.visible = hasPF;
    this.pitcherGroup.visible = spec.capabilities.hasManualSteam || spec.capabilities.hasAutoSteam;

    if (hasPF) {
      const pfScale = spec.portafilterMm === 58 ? 1.0 : spec.portafilterMm === 54 ? 0.92 : 0.85;
      this.portafilterGroup.scale.setScalar(pfScale);
    }

    const ghWorld = this.getGroupHeadWorldPos();
    const trayY = this.builtMachine.dripTraySurfaceY + 0.018;
    this.scaleGroup.position.set(ghWorld.x, trayY, ghWorld.z);

    this.repositionCup();
    this.bakeShadows();
    if (this.grinderSpec) {
      this.computeDefaultView();
      this.isGlidingCamera = true;
    }
    this.wake(0.6);
  }

  public setGrinder(spec: GrinderSpec): void {
    this.grinderSpec = spec;
    this.disposeGroupChildren(this.grinderSlot);
    const needsStandaloneGrinder =
      this.machineSpec &&
      this.machineSpec.capabilities.canAdjustGrind &&
      !(spec.isBuiltIn && this.machineSpec.hasBuiltInGrinder);

    this.builtGrinder = buildGrinderMesh(spec, this.walnutTex, this.wholeBeansTex);
    this.builtGrinder.group.visible = !!needsStandaloneGrinder;
    this.grinderSlot.add(this.builtGrinder.group);
    this.bakeShadows();

    if (this.machineSpec) {
      this.computeDefaultView();
      this.isGlidingCamera = true;
    }
    this.wake(0.6);
  }

  public setDrink(drink: DrinkSpec, roast: RoastLevel): void {
    this.drinkSpec = drink;
    this.roastLevel = roast;
    this.disposeGroupChildren(this.cupSlot);

    const isGlass = drink.cupStyle === 'gibraltar' || drink.cupStyle === 'iced-glass';
    // Fast transparent glass (zero heavy GPU transmission passes!)
    const cupMat = isGlass
      ? new THREE.MeshStandardMaterial({
          color: 0xf7fbff,
          roughness: 0.1,
          metalness: 0.12,
          transparent: true,
          opacity: 0.42,
        })
      : new THREE.MeshStandardMaterial({
          color: drink.cupColor,
          roughness: 0.24,
          metalness: 0.04,
        });

    let topR = 0.135;
    let botR = 0.095;
    let h = 0.22;

    if (drink.cupStyle === 'demitasse') {
      topR = 0.125;
      botR = 0.082;
      h = 0.2;
    } else if (drink.cupStyle === 'gibraltar') {
      topR = 0.125;
      botR = 0.092;
      h = 0.26;
    } else if (drink.cupStyle === 'tulip') {
      topR = 0.15;
      botR = 0.09;
      h = 0.24;
    } else if (drink.cupStyle === 'cappuccino') {
      topR = 0.17;
      botR = 0.1;
      h = 0.23;
    } else if (drink.cupStyle === 'tall-mug') {
      topR = 0.15;
      botR = 0.115;
      h = 0.34;
    } else if (drink.cupStyle === 'iced-glass') {
      topR = 0.142;
      botR = 0.11;
      h = 0.38;
    }

    this.cupMaxHeight = h * 0.82;
    this.cupBaseY = 0.028;
    this.cupTopRadius = topR * 0.88;
    this.cupBotRadius = botR * 0.84;

    if (!isGlass) {
      const saucer = new THREE.Mesh(
        new THREE.CylinderGeometry(topR * 1.48, topR * 0.9, 0.022, 24),
        new THREE.MeshStandardMaterial({ color: drink.cupColor, roughness: 0.28 })
      );
      saucer.position.y = 0.011;
      saucer.receiveShadow = true;
      this.cupSlot.add(saucer);
    }

    const body = new THREE.Mesh(new THREE.CylinderGeometry(topR, botR, h, isGlass ? 12 : 24, 1, true), cupMat);
    body.material.side = THREE.DoubleSide;
    body.position.y = 0.022 + h / 2;
    body.castShadow = true;
    this.cupSlot.add(body);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(botR, 20), cupMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.024;
    this.cupSlot.add(floor);

    if (!isGlass) {
      const handle = new THREE.Mesh(new THREE.TorusGeometry(h * 0.3, 0.018, 8, 16, Math.PI * 1.25), cupMat);
      handle.rotation.z = -Math.PI / 2;
      handle.position.set(topR - 0.01, 0.022 + h * 0.52, 0);
      this.cupSlot.add(handle);
    }

    if (drink.isIced) {
      const iceMat = new THREE.MeshStandardMaterial({
        color: 0xe6f4ff,
        roughness: 0.12,
        metalness: 0.1,
        transparent: true,
        opacity: 0.58,
      });
      for (let i = 0; i < 4; i++) {
        const cube = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.072, 0.072), iceMat);
        cube.position.set(i % 2 === 0 ? -0.032 : 0.032, 0.11 + i * 0.055, i < 2 ? -0.025 : 0.028);
        cube.rotation.set(i * 0.5, i * 0.9, i * 0.3);
        this.cupSlot.add(cube);
      }
    }

    const rp = ROAST_PROFILES[roast];
    const liquidColor = drink.isIced ? 0xe7d6c0 : rp.color;
    this.cupLiquidMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(this.cupBotRadius * 0.96, this.cupBotRadius * 0.92, 1, 20),
      new THREE.MeshStandardMaterial({ color: liquidColor, roughness: 0.25 })
    );
    this.cupLiquidMesh.visible = false;
    this.cupSlot.add(this.cupLiquidMesh);

    const cremaHex = `#${rp.cremaColor.toString(16).padStart(6, '0')}`;
    const cremaTex = createDrinkTopTexture('crema', cremaHex);
    this.cupTopDisk = new THREE.Mesh(
      new THREE.CircleGeometry(1, 24),
      new THREE.MeshStandardMaterial({ map: cremaTex, roughness: 0.24, metalness: 0.04 })
    );
    this.cupTopDisk.rotation.x = -Math.PI / 2;
    this.cupTopDisk.visible = false;
    this.cupSlot.add(this.cupTopDisk);

    this.repositionCup();
    this.bakeShadows();
    this.wake(0.4);
  }

  public applyFinishedArtTexture(milkScore?: number, lateStretchS = 0): void {
    const rp = ROAST_PROFILES[this.roastLevel];
    const cremaHex = `#${rp.cremaColor.toString(16).padStart(6, '0')}`;
    let style: 'crema' | 'heart' | 'rosetta' | 'layered-ice' | 'flat-milk' | 'bubbly-foam' = 'crema';
    if (this.drinkSpec.artStyle === 'layered-ice') {
      style = 'layered-ice';
    } else if (this.drinkSpec.needsMilk) {
      if (milkScore !== undefined && milkScore < 58) {
        style = lateStretchS > 1.6 ? 'bubbly-foam' : 'flat-milk';
      } else if (lateStretchS > 2.2) {
        style = 'bubbly-foam';
      } else {
        style = this.drinkSpec.artStyle === 'rosetta' ? 'rosetta' : 'heart';
      }
    }

    const tex = createDrinkTopTexture(style, cremaHex);
    const mat = this.cupTopDisk.material as THREE.MeshStandardMaterial;
    mat.map?.dispose();
    mat.map = tex;
    mat.needsUpdate = true;

    if (this.drinkSpec.needsMilk) {
      (this.cupLiquidMesh.material as THREE.MeshStandardMaterial).color.setHex(0xc49567);
    }
    this.wake(0.6);
  }

  public triggerBellowsPuff(): void {
    this.bellowsSquish = 1.0;
    this.wake(0.45);
  }

  public updateVisualState(patch: Partial<SceneVisualState>): void {
    const prevStage = this.vState.stage;
    const prevLock = this.vState.portafilterLocked;
    Object.assign(this.vState, patch);
    if (patch.stage !== prevStage || patch.portafilterLocked !== prevLock) {
      this.bakeShadows();
    }
    this.wake(0.55);
  }

  private computeDefaultView(): void {
    if (!this.builtMachine || !this.machineSpec || !this.grinderSpec) return;

    const w = this.container.clientWidth || 1024;
    const h = this.container.clientHeight || 720;
    const aspect = w / Math.max(1, h);
    const isNarrowMobile = w < 680;
    const hasStandaloneGrinder =
      this.machineSpec.capabilities.canAdjustGrind &&
      !(this.grinderSpec.isBuiltIn && this.machineSpec.hasBuiltInGrinder);

    const centerX = hasStandaloneGrinder ? -0.32 : 0.18;
    const centerY = this.machineSpec.visual.height * 0.5;

    if (isNarrowMobile) {
      const mobileCenterX = hasStandaloneGrinder ? -0.14 : 0.28;
      const dist = Math.max(5.6, (hasStandaloneGrinder ? 3.92 : 3.42) / Math.max(0.45, aspect));
      const mobileYOffset = aspect > 0.52 ? 0.19 : 0.25;
      this.desiredTarget.set(mobileCenterX, centerY - mobileYOffset, 0.1);
      this.desiredCamPos.set(mobileCenterX + 0.26, centerY + 0.42, dist);
    } else {
      const sideShift = w < 1050 ? 0.62 : 0.52;
      const dist = hasStandaloneGrinder ? 5.05 : 4.42;
      this.desiredTarget.set(centerX + sideShift, centerY + 0.1, 0.1);
      this.desiredCamPos.set(centerX + sideShift + 0.44, centerY + 0.64, dist);
    }
  }

  public snapToDefaultView(): void {
    this.computeDefaultView();
    this.inTick = true;
    this.camera.position.copy(this.desiredCamPos);
    this.controls.target.copy(this.desiredTarget);
    this.controls.update();
    this.inTick = false;
    this.isGlidingCamera = false;
    this.onCameraMoved?.(false);
    this.wake(0.15);
  }

  public resetView(): void {
    this.computeDefaultView();
    this.isGlidingCamera = true;
    this.onCameraMoved?.(false);
    this.wake(0.9);
  }

  public focusStation(station: CameraStage): void {
    if (!this.builtMachine || !this.machineSpec || !this.grinderSpec) return;
    const w = this.container.clientWidth || 1024;
    const isNarrowMobile = w < 680;
    const sideShift = isNarrowMobile ? 0 : 0.32;
    const yShift = isNarrowMobile ? -0.14 : 0;
    const zScale = isNarrowMobile ? 1.28 : 1.0;

    if (station === 'overview') {
      this.resetView();
      return;
    }

    const gh = this.getGroupHeadWorldPos();
    const usingBuiltIn = this.grinderSpec.isBuiltIn && this.machineSpec.hasBuiltInGrinder;

    if (station === 'grind') {
      if (usingBuiltIn) {
        this.desiredTarget.set(-0.14 + sideShift, 0.92 + yShift, 0.14);
        this.desiredCamPos.set(-0.55 + sideShift, 1.38, 0.14 + 2.41 * zScale);
      } else {
        this.desiredTarget.set(-1.18 + sideShift, 0.58 + yShift, 0.12);
        this.desiredCamPos.set(-1.0 + sideShift, 1.18, 0.12 + 2.23 * zScale);
      }
    } else if (station === 'prep') {
      this.desiredTarget.set(-0.48 + sideShift * 0.6, 0.14 + yShift * 0.6, 0.82);
      this.desiredCamPos.set(-0.48 + sideShift * 0.6, 1.18, 0.82 + 1.23 * zScale);
    } else if (station === 'pull') {
      this.desiredTarget.set(gh.x + sideShift * 0.6, gh.y - 0.24 + yShift * 0.7, gh.z);
      this.desiredCamPos.set(gh.x + 0.24 + sideShift * 0.6, gh.y + 0.08, gh.z + 2.25 * zScale);
    } else if (station === 'steam') {
      const tip = this.getSteamTipWorldPos();
      const side = this.machineSpec.visual.wandSide === 'right' ? 0.38 : -0.38;
      this.desiredTarget.set(tip.x + sideShift * 0.5, tip.y - 0.08 + yShift * 0.6, tip.z);
      this.desiredCamPos.set(tip.x + side + sideShift * 0.5, tip.y + 0.62, tip.z + 1.55 * zScale);
    } else if (station === 'serve') {
      this.desiredTarget.set(gh.x + sideShift * 0.5, 0.34 + yShift * 0.6, gh.z);
      this.desiredCamPos.set(gh.x + 0.52 + sideShift * 0.5, 0.92, gh.z + 1.68 * zScale);
    }

    this.isGlidingCamera = true;
    this.onCameraMoved?.(true);
    this.wake(0.9);
  }

  private getGroupHeadWorldPos(): THREE.Vector3 {
    return this.builtMachine.groupHeadPos.clone().add(this.machineSlot.position);
  }

  private getSteamTipWorldPos(): THREE.Vector3 {
    return this.builtMachine.steamTipWorldOffset.clone().add(this.machineSlot.position);
  }

  private repositionCup(): void {
    const gh = this.getGroupHeadWorldPos();
    const trayY = this.builtMachine.dripTraySurfaceY + (this.machineSpec.portafilterMm > 0 ? 0.052 : 0.01);
    this.cupSlot.position.set(gh.x, trayY, gh.z);
  }

  private hitInteractive(clientX: number, clientY: number): { action: string; label: string } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);

    const targets: THREE.Object3D[] = [...this.builtMachine.interactiveMeshes];
    if (this.builtGrinder?.group.visible) targets.push(this.grinderSlot);

    const hits = this.raycaster.intersectObjects(targets, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj) {
        if (obj.userData?.interactiveAction) {
          return {
            action: obj.userData.interactiveAction as string,
            label: (obj.userData.label as string) || 'Machine Control',
          };
        }
        obj = obj.parent;
      }
    }
    return null;
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    let lastWidth = this.container.clientWidth;

    const onResize = () => {
      const w = Math.max(1, this.container.clientWidth);
      const h = Math.max(1, this.container.clientHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      // Only re-snap default view when width/orientation changes (ignore mobile URL-bar height shifts)
      if (Math.abs(w - lastWidth) > 20) {
        lastWidth = w;
        this.snapToDefaultView();
      } else {
        this.wake(0.2);
      }
    };
    window.addEventListener('resize', onResize);

    dom.addEventListener('pointerdown', (e) => {
      this.tapStart = { x: e.clientX, y: e.clientY };
    });

    dom.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || e.buttons !== 0) {
        this.onHoverLabel?.(null, 0, 0);
        return;
      }
      const now = performance.now();
      if (now - this.lastHoverCheck < 55) return; // throttled hover raycast = ultra light!
      this.lastHoverCheck = now;

      const hit = this.hitInteractive(e.clientX, e.clientY);
      dom.style.cursor = hit ? 'pointer' : 'grab';
      this.onHoverLabel?.(hit ? hit.label : null, e.clientX, e.clientY);
    });

    dom.addEventListener('pointerleave', () => {
      this.onHoverLabel?.(null, 0, 0);
    });

    dom.addEventListener('pointerup', (e) => {
      const moved = Math.hypot(e.clientX - this.tapStart.x, e.clientY - this.tapStart.y);
      const tapTolerance = e.pointerType === 'touch' ? 18 : 6;
      if (moved < tapTolerance && this.onAction) {
        const hit = this.hitInteractive(e.clientX, e.clientY);
        if (hit) {
          this.onAction(hit.action);
        }
      }
    });
  }

  private tick = (now: number): void => {
    this.rafId = null;
    if (this.disposed) return;

    const dt = Math.min(0.15, Math.max(0.001, (now - this.lastTs) / 1000));
    this.lastTs = now;
    this.elapsedT += dt;
    const t = this.elapsedT;
    const s = this.vState;

    // 1. Camera glide & OrbitControls damping (guarded so controls.update() never re-wakes idle loop!)
    this.inTick = true;
    if (this.isGlidingCamera) {
      const alpha = 1 - Math.exp(-8.0 * dt);
      this.camera.position.lerp(this.desiredCamPos, alpha);
      this.controls.target.lerp(this.desiredTarget, alpha);
      if (
        this.camera.position.distanceTo(this.desiredCamPos) < 0.02 &&
        this.controls.target.distanceTo(this.desiredTarget) < 0.02
      ) {
        this.camera.position.copy(this.desiredCamPos);
        this.controls.target.copy(this.desiredTarget);
        this.isGlidingCamera = false;
      }
    }
    this.controls.update();
    this.inTick = false;

    // 2. Power / Brew / Steam LED indicators
    if (this.builtMachine.powerLed) {
      this.builtMachine.powerLed.emissiveIntensity = s.powerOn ? 1.4 : 0.0;
      this.builtMachine.powerLed.color.setHex(s.powerOn ? 0x45c47a : 0x3b3836);
    }
    if (this.builtMachine.brewLed) {
      this.builtMachine.brewLed.emissiveIntensity = !s.powerOn ? 0.0 : s.isPulling ? 2.1 : 0.85;
      this.builtMachine.brewLed.emissive.setHex(s.isPulling ? 0xe89b48 : 0xf2dfc4);
    }
    if (this.builtMachine.steamLed) {
      this.builtMachine.steamLed.emissiveIntensity = !s.powerOn ? 0.0 : s.isSteaming ? 2.0 : 0.25;
    }

    // 3. Portafilter, Cradle Alignment & Organic Volcanic Coffee Mound
    const hasPF = this.machineSpec.portafilterMm > 0;
    const usingBuiltIn = this.grinderSpec.isBuiltIn && this.machineSpec.hasBuiltInGrinder;
    const gh = this.getGroupHeadWorldPos();
    const roastDarkness = this.roastLevel === 'dark' ? 1.0 : this.roastLevel === 'light' ? 0.0 : 0.5;
    let moundTopLocalY = -0.035;

    if (hasPF) {
      let pfTarget = new THREE.Vector3(-0.48, 0.075, 0.84);
      let pfRotY = 0.25;

      if (s.isGrinding || s.stage === 'grind') {
        if (usingBuiltIn && this.builtMachine.builtInChutePos) {
          const chuteWorld = this.builtMachine.builtInChutePos.clone().add(this.machineSlot.position);
          // Rest portafilter basket cleanly in the stainless U-shaped cradle forks right beneath the chute bore
          pfTarget.set(chuteWorld.x, chuteWorld.y - 0.155, chuteWorld.z + 0.008);
          pfRotY = 0;
        } else {
          const dock = this.builtGrinder.portafilterDockPos.clone().add(this.grinderSlot.position);
          pfTarget.copy(dock);
          pfRotY = 0;
        }
      } else if (s.stage === 'prep' || s.wdtActive || s.isTamping) {
        pfTarget.set(-0.48, 0.075, 0.84);
        pfRotY = 0.1;
      } else if (s.portafilterLocked || s.isPulling || s.stage === 'pull' || s.stage === 'steam' || s.stage === 'serve') {
        pfTarget.set(gh.x, gh.y - 0.075, gh.z);
        pfRotY = 0;
      }

      // Authentic high-frequency burr motor micro-vibration while grinding
      if (s.isGrinding) {
        pfTarget.x += Math.sin(t * 95) * 0.0016;
        pfTarget.y += Math.cos(t * 112) * 0.0012;
      }

      this.portafilterGroup.position.lerp(pfTarget, 1 - Math.exp(-10 * dt));
      this.portafilterGroup.rotation.y = THREE.MathUtils.lerp(this.portafilterGroup.rotation.y, pfRotY, 1 - Math.exp(-10 * dt));

      if (s.grindProgress > 0.015) {
        const bedMat = this.coffeeBedMesh.material as THREE.MeshStandardMaterial;
        // Tint grounds subtly by roast level (light = warm cinnamon, medium = rich walnut, dark = espresso)
        bedMat.color.setRGB(
          THREE.MathUtils.lerp(1.16, 0.72, roastDarkness),
          THREE.MathUtils.lerp(1.06, 0.68, roastDarkness),
          THREE.MathUtils.lerp(0.96, 0.64, roastDarkness)
        );
        bedMat.roughness = 0.95 - s.tampProgress * 0.34;

        // Base fill bed rises smoothly from basket screen up toward rim, then compresses cleanly on tamp
        this.coffeeBedMesh.visible = true;
        const compactedFactor = 1 - s.tampProgress * 0.34;
        const bedFill = Math.min(1, s.grindProgress * 0.92 + s.wdtProgress * 0.12);
        const hScale = Math.max(0.06, bedFill * compactedFactor);
        this.coffeeBedMesh.scale.y = hScale;
        const bedHeight = 0.092 * hScale;
        this.coffeeBedMesh.position.y = -0.05 + bedHeight / 2;
        const bedTopY = -0.05 + bedHeight;

        // Fluffy volcanic mound heaps ABOVE the silver basket rim during grinding,
        // then visibly levels flat during WDT and vanishes under the tamper!
        const fluffiness = Math.max(0, 1 - s.wdtProgress * 0.92) * Math.max(0, 1 - s.tampProgress * 1.4);
        const moundScaleY = Math.pow(s.grindProgress, 0.78) * 0.98 * fluffiness;
        if (moundScaleY > 0.03) {
          this.coffeeMoundMesh.visible = true;
          const moundWidth = Math.min(1.02, 0.42 + Math.pow(s.grindProgress, 0.55) * 0.6);
          this.coffeeMoundMesh.scale.set(moundWidth, moundScaleY, moundWidth);
          this.coffeeMoundMesh.position.y = bedTopY + 0.042 * moundScaleY - 0.01;
          if (s.isGrinding) {
            this.coffeeMoundMesh.rotation.y += dt * 0.35;
          }
          moundTopLocalY = this.coffeeMoundMesh.position.y + 0.04 * moundScaleY;
        } else {
          this.coffeeMoundMesh.visible = false;
          moundTopLocalY = bedTopY;
        }
      } else {
        this.coffeeBedMesh.visible = false;
        this.coffeeMoundMesh.visible = false;
      }
    }

    // 4. Grinder Animations & Realistic Granular Coffee Cascade
    if (usingBuiltIn && this.builtMachine.builtInDial) {
      this.builtMachine.builtInDial.rotation.x = THREE.MathUtils.lerp(
        this.builtMachine.builtInDial.rotation.x,
        s.grindDialNorm * Math.PI * 1.4,
        1 - Math.exp(-12 * dt)
      );
    } else if (this.builtGrinder.dialRing) {
      this.builtGrinder.dialRing.rotation.y = THREE.MathUtils.lerp(
        this.builtGrinder.dialRing.rotation.y,
        s.grindDialNorm * Math.PI * 1.8,
        1 - Math.exp(-12 * dt)
      );
    }

    // Subtle roasted-bean hopper churn while built-in burr grinder runs
    if (usingBuiltIn && this.builtMachine.builtInBeans && s.isGrinding) {
      this.builtMachine.builtInBeans.rotation.y += dt * 0.65;
      this.builtMachine.builtInBeans.position.x = -0.34 + Math.sin(t * 78) * 0.002;
    }

    if (this.builtGrinder.bellows && this.bellowsSquish > 0) {
      this.bellowsSquish = Math.max(0, this.bellowsSquish - dt * 4.5);
      this.builtGrinder.bellows.scale.y = 1 - Math.sin(this.bellowsSquish * Math.PI) * 0.38;
    }

    if (this.builtGrinder.crankArm && s.isGrinding) {
      this.builtGrinder.crankArm.rotation.y += dt * 11;
    }

    const pfScaleForGrind = this.portafilterGroup.scale.x || 1;
    const chuteOrigin =
      usingBuiltIn && this.builtMachine.builtInChutePos
        ? this.builtMachine.builtInChutePos.clone().add(this.machineSlot.position)
        : this.builtGrinder.chuteTip.clone().add(this.grinderSlot.position);

    const moundTopWorld = new THREE.Vector3(
      this.portafilterGroup.position.x,
      this.portafilterGroup.position.y + moundTopLocalY * pfScaleForGrind,
      this.portafilterGroup.position.z
    );

    this.grindingVisual.update(t, dt, {
      active: s.isGrinding && hasPF,
      bellowsBurst: hasPF && !usingBuiltIn ? this.bellowsSquish : 0,
      chuteOrigin,
      moundTopPos: moundTopWorld,
      basketRadius: 0.122 * pfScaleForGrind,
      grindFineness: 1 - s.grindDialNorm,
      roastDarkness,
    });

    // 5. WDT & Tamper
    if (s.wdtActive && hasPF) {
      this.wdtGroup.visible = true;
      const r = 0.042;
      this.wdtGroup.position.set(-0.48 + Math.cos(s.wdtAngle) * r, 0.13, 0.84 + Math.sin(s.wdtAngle) * r);
      this.wdtGroup.rotation.y = s.wdtAngle * 1.4;
    } else {
      this.wdtGroup.visible = false;
    }

    if (this.tamperGroup.visible) {
      const tamperHome = new THREE.Vector3(-0.82, 0.016, 0.94);
      const tamperOverPf = new THREE.Vector3(-0.48, 0.27 - s.tampProgress * 0.16, 0.84);
      this.tamperGroup.position.lerp(s.isTamping ? tamperOverPf : tamperHome, 1 - Math.exp(-12 * dt));
    }

    // 6. Machine Gauges, PID, Rockers, Knobs, Levers, Paddles & Active-Step 3D Guide Ring!
    if (this.builtMachine.gaugeNeedle) {
      // On Bianca V3, main pump gauge sits steady at 9 bar while E61 group gauge reflects paddle pressure
      const pumpBar = this.builtMachine.groupGaugeNeedle && s.isPulling ? 9.0 : s.pressureBar;
      const needleTarget = 2.25 - (Math.min(16, pumpBar) / 16) * 4.5;
      const jitter = s.isPulling ? Math.sin(t * 36) * 0.02 : 0;
      this.builtMachine.gaugeNeedle.rotation.z = THREE.MathUtils.lerp(
        this.builtMachine.gaugeNeedle.rotation.z,
        needleTarget + jitter,
        1 - Math.exp(-10 * dt)
      );
    }
    if (this.builtMachine.groupGaugeNeedle) {
      const grpTarget = 2.25 - (Math.min(16, s.pressureBar) / 16) * 4.5;
      this.builtMachine.groupGaugeNeedle.rotation.z = THREE.MathUtils.lerp(
        this.builtMachine.groupGaugeNeedle.rotation.z,
        grpTarget,
        1 - Math.exp(-12 * dt)
      );
    }

    // Position the subtle 3D terracotta guide ring on the active step's physical control
    const highlightKey =
      s.stage === 'grind' && !s.isGrinding
        ? 'grind'
        : s.stage === 'pull' && !s.isPulling
        ? 'pull'
        : s.stage === 'steam' && !s.isSteaming
        ? 'steam'
        : null;
    const hlLocal = highlightKey ? this.builtMachine.stepHighlightPos[highlightKey] : undefined;
    if (hlLocal && s.powerOn) {
      this.stepPinMesh.visible = true;
      this.stepPinMesh.position.copy(hlLocal).add(this.machineSlot.position);
      this.stepPinMesh.lookAt(this.camera.position);
      const pulse = 1 + Math.sin(t * 4.2) * 0.1;
      this.stepPinMesh.scale.setScalar(pulse);
    } else {
      this.stepPinMesh.visible = false;
    }

    if (this.builtMachine.pidDisplay) {
      const isDualBoiler = this.machineSpec.boilerType === 'dual-boiler';
      const txt = !s.powerOn
        ? 'OFF'
        : this.machineSpec.controlStyle === 'jura-e8'
        ? s.isPulling
          ? this.drinkSpec.shortName.toUpperCase()
          : `${s.pidTempC}°C`
        : s.isPulling
        ? `${s.scaleSeconds.toFixed(1)}s`
        : s.isSteaming && !isDualBoiler
        ? '130°C'
        : `${s.pidTempC}°C`;
      const sub = !s.powerOn
        ? 'STANDBY'
        : this.machineSpec.controlStyle === 'jura-e8'
        ? s.isPulling
          ? `${Math.floor(s.scaleSeconds)}s · AUTO`
          : '1-TOUCH READY'
        : s.isPulling
        ? 'BREWING'
        : s.isSteaming
        ? isDualBoiler
          ? 'DUAL STEAM'
          : 'STEAM'
        : isDualBoiler
        ? 'DUAL PID'
        : 'PID READY';
      if (this.lastPidText !== txt + sub) {
        this.lastPidText = txt + sub;
        this.builtMachine.pidDisplay.update(txt, sub, s.powerOn ? '#f6a74a' : '#554f4a');
      }
    }

    if (this.builtMachine.flowPaddle) {
      this.builtMachine.flowPaddle.rotation.y = THREE.MathUtils.lerp(
        this.builtMachine.flowPaddle.rotation.y,
        -0.75 + s.flowPaddlePos * 1.5,
        1 - Math.exp(-10 * dt)
      );
    }

    if (this.builtMachine.capsuleLever) {
      this.builtMachine.capsuleLever.rotation.x = THREE.MathUtils.lerp(
        this.builtMachine.capsuleLever.rotation.x,
        s.capsuleOpen ? -0.95 : 0,
        1 - Math.exp(-12 * dt)
      );
    }

    if (this.builtMachine.powerControl && this.machineSpec.controlStyle === 'gaggia-rockers') {
      this.builtMachine.powerControl.rotation.x = THREE.MathUtils.lerp(
        this.builtMachine.powerControl.rotation.x,
        s.powerOn ? -0.2 : 0.16,
        1 - Math.exp(-14 * dt)
      );
    }

    if (this.builtMachine.steamKnob) {
      if (this.machineSpec.controlStyle === 'gaggia-rockers') {
        this.builtMachine.steamKnob.rotation.x = THREE.MathUtils.lerp(
          this.builtMachine.steamKnob.rotation.x,
          s.isSteaming ? -0.2 : 0.16,
          1 - Math.exp(-14 * dt)
        );
      } else if (this.machineSpec.controlStyle === 'breville-express') {
        const targetRot = s.isSteaming ? 0.95 : s.isHotWater ? -0.95 : 0;
        this.builtMachine.steamKnob.rotation.x = THREE.MathUtils.lerp(
          this.builtMachine.steamKnob.rotation.x,
          targetRot,
          1 - Math.exp(-12 * dt)
        );
      } else {
        this.builtMachine.steamKnob.rotation.y = THREE.MathUtils.lerp(
          this.builtMachine.steamKnob.rotation.y,
          s.isSteaming ? 1.4 : 0,
          1 - Math.exp(-12 * dt)
        );
      }
    }

    if (this.builtMachine.brewControl) {
      if (this.machineSpec.controlStyle === 'flair-lever') {
        const leverAngle = s.isPulling ? -0.78 + s.flowPaddlePos * 1.05 : -0.82;
        this.builtMachine.brewControl.rotation.x = THREE.MathUtils.lerp(
          this.builtMachine.brewControl.rotation.x,
          leverAngle,
          1 - Math.exp(-9 * dt)
        );
      } else if (this.machineSpec.controlStyle === 'linea-paddle') {
        this.builtMachine.brewControl.rotation.y = THREE.MathUtils.lerp(
          this.builtMachine.brewControl.rotation.y,
          s.isPulling ? -0.45 : 0.45,
          1 - Math.exp(-12 * dt)
        );
      } else if (this.machineSpec.controlStyle === 'gaggia-rockers') {
        this.builtMachine.brewControl.rotation.x = THREE.MathUtils.lerp(
          this.builtMachine.brewControl.rotation.x,
          s.isPulling ? -0.2 : 0.16,
          1 - Math.exp(-14 * dt)
        );
      } else if (this.machineSpec.controlStyle === 'e61-paddle') {
        this.builtMachine.brewControl.rotation.x = THREE.MathUtils.lerp(
          this.builtMachine.brewControl.rotation.x,
          s.isPulling ? -1.45 : 0,
          1 - Math.exp(-10 * dt)
        );
      }
    }

    // 7. Cup Liquid Fill Level
    const totalFill = Math.min(
      1,
      this.drinkSpec.needsMilk || this.drinkSpec.needsHotWater || this.drinkSpec.isIced
        ? Math.min(0.42, s.yieldRatio * 0.38) + s.pourProgress * 0.54
        : s.yieldRatio * 0.84
    );

    let cupSurfaceWorldY = this.cupSlot.position.y + this.cupBaseY + 0.015;
    if (totalFill > 0.01 || this.drinkSpec.isIced) {
      const effectiveFill = this.drinkSpec.isIced ? Math.max(0.55, totalFill) : totalFill;
      const liqH = Math.max(0.01, this.cupMaxHeight * effectiveFill);
      this.cupLiquidMesh.visible = true;
      this.cupLiquidMesh.scale.y = liqH;
      this.cupLiquidMesh.position.y = this.cupBaseY + liqH / 2;

      const rAtFill = THREE.MathUtils.lerp(this.cupBotRadius, this.cupTopRadius, effectiveFill) * 0.94;
      this.cupTopDisk.visible = true;
      this.cupTopDisk.position.y = this.cupBaseY + liqH + 0.002;
      this.cupTopDisk.scale.set(rAtFill, rAtFill, 1);
      if (s.isPulling || s.isHotWater) {
        this.cupTopDisk.rotation.z += dt * 0.55;
      }
      cupSurfaceWorldY = this.cupSlot.position.y + this.cupBaseY + liqH;
    } else {
      this.cupLiquidMesh.visible = false;
      this.cupTopDisk.visible = false;
    }

    // 8. Realistic GLSL Espresso Stream + Hot Water Stream
    const isBottomless = hasPF && s.portafilterStyle === 'bottomless';
    const isDualSpout = (hasPF && s.portafilterStyle === 'double-spout') || this.machineSpec.controlStyle === 'jura-e8';
    this.doubleSpoutGroup.visible = hasPF && s.portafilterStyle === 'double-spout';

    const pfScale = this.portafilterGroup.scale.x || 1;
    const basketRadius = 0.125 * pfScale;
    const streamTopY = hasPF
      ? isBottomless
        ? gh.y - 0.075 - 0.052 * pfScale
        : gh.y - 0.075 - 0.178 * pfScale
      : gh.y - 0.075;

    this.espressoStream.update(t, {
      active: s.isPulling,
      isBottomless,
      isDualSpout,
      shotTimeS: s.scaleSeconds,
      flowRate: s.flowRate,
      yieldRatio: s.yieldRatio,
      channeling: hasPF ? s.channelingSeverity : 0,
      roastDarkness,
      topPos: new THREE.Vector3(gh.x, streamTopY, gh.z),
      cupSurfaceY: cupSurfaceWorldY,
      basketRadius,
    });

    // Hot water stream for Americano / hot-water dispense button!
    this.hotWaterStreamMesh.visible = s.isHotWater;
    if (s.isHotWater) {
      const len = Math.max(0.12, gh.y - 0.08 - cupSurfaceWorldY);
      this.hotWaterStreamMesh.scale.y = len / 0.42;
      this.hotWaterStreamMesh.position.set(gh.x + 0.04, cupSurfaceWorldY + len / 2, gh.z);
    }

    // 9. Digital Scale Display
    const scaleKey = `${s.scaleGrams.toFixed(1)}-${s.scaleSeconds.toFixed(0)}`;
    if (this.lastScaleText !== scaleKey) {
      this.lastScaleText = scaleKey;
      this.scaleDisplay.update(
        `${s.scaleGrams.toFixed(1)}g`,
        `${Math.floor(s.scaleSeconds)}s`,
        s.isPulling ? '#f4a442' : '#d8cfc4'
      );
    }

    // 10. Milk Pitcher & Steam Wand
    this.builtMachine.steamWandPivot.visible = this.machineSpec.hasSteamWand;
    const tipWorld = this.getSteamTipWorldPos();

    if (this.pitcherGroup.visible) {
      if (s.isSteaming || (s.stage === 'steam' && this.machineSpec.hasSteamWand)) {
        const pitcherY = tipWorld.y - 0.34 + s.steamDepth * 0.16;
        const screechJitter = s.isSteaming && s.steamZone === 'screech' ? Math.sin(t * 72) * 0.008 : 0;
        const targetPitcher = new THREE.Vector3(tipWorld.x + screechJitter, Math.max(0.02, pitcherY), tipWorld.z + 0.03);
        this.pitcherGroup.position.lerp(targetPitcher, 1 - Math.exp(-10 * dt));
        this.pitcherGroup.rotation.z = THREE.MathUtils.lerp(
          this.pitcherGroup.rotation.z,
          this.machineSpec.visual.wandSide === 'right' ? 0.14 : -0.14,
          1 - Math.exp(-8 * dt)
        );

        const milkY = 0.15 + s.milkStretchRatio * 0.13;
        this.milkSurfaceMesh.position.y = THREE.MathUtils.lerp(this.milkSurfaceMesh.position.y, milkY, 1 - Math.exp(-6 * dt));
        if (s.isSteaming) {
          const spinSpeed = s.steamZone === 'vortex' ? 9.5 : s.steamZone === 'stretch' ? 5.2 : 1.4;
          this.milkSurfaceMesh.rotation.z += dt * spinSpeed;
        }
      } else if (s.pourProgress > 0.02 && s.pourProgress < 0.96 && this.drinkSpec.needsMilk && this.machineSpec.hasSteamWand) {
        const pourPos = new THREE.Vector3(gh.x + 0.28, this.cupSlot.position.y + 0.44, gh.z);
        this.pitcherGroup.position.lerp(pourPos, 1 - Math.exp(-7 * dt));
        this.pitcherGroup.rotation.z = THREE.MathUtils.lerp(this.pitcherGroup.rotation.z, 0.72, 1 - Math.exp(-7 * dt));
        this.pourStreamMesh.visible = true;
        this.pourStreamMesh.position.set(gh.x + 0.02, this.cupSlot.position.y + 0.28, gh.z);
      } else {
        this.pourStreamMesh.visible = false;
        this.pitcherGroup.position.lerp(new THREE.Vector3(1.2, 0, 0.62), 1 - Math.exp(-7 * dt));
        this.pitcherGroup.rotation.z = THREE.MathUtils.lerp(this.pitcherGroup.rotation.z, 0, 1 - Math.exp(-7 * dt));
      }
    } else {
      this.pourStreamMesh.visible = false;
    }

    // Steam Plume (only while steaming or hot water — never wastes idle GPU frames on Serve!)
    const showSteam = s.isSteaming || s.isHotWater;
    this.steamParticles.visible = showSteam;
    if (showSteam) {
      const origin = s.isSteaming && this.machineSpec.hasSteamWand ? tipWorld : new THREE.Vector3(gh.x, cupSurfaceWorldY + 0.05, gh.z);
      const pos = this.steamParticles.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const phase = (t * 1.45 + i * 0.073) % 1;
        pos.setXYZ(
          i,
          origin.x + Math.sin(t * 2 + i) * 0.04 * phase + ((i % 5) - 2) * 0.015,
          origin.y + phase * 0.45,
          origin.z + Math.cos(t * 1.7 + i) * 0.04 * phase
        );
      }
      pos.needsUpdate = true;
    }

    this.renderer.render(this.scene, this.camera);

    // Smart demand-driven sleep: stop burning frames the moment animations settle!
    if (this.hasContinuousActivity()) {
      this.settleRemaining = 0.25;
      this.rafId = requestAnimationFrame(this.tick);
    } else {
      this.settleRemaining -= dt;
      if (this.settleRemaining > 0) {
        this.rafId = requestAnimationFrame(this.tick);
      }
    }
  };

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.controls.dispose();
    this.grindingVisual.dispose();
    this.espressoStream.dispose();
    this.renderer.dispose();
  }
}
