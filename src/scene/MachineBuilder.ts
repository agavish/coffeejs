import * as THREE from 'three';
import { MachineSpec } from '../data/machines';
import { DynamicDisplayTexture, createButtonIconTexture } from './ProceduralTextures';

export interface BuiltMachine {
  group: THREE.Group;
  groupHeadPos: THREE.Vector3;
  dripTraySurfaceY: number;
  builtInChutePos?: THREE.Vector3;
  builtInDial?: THREE.Object3D;
  builtInBeans?: THREE.Object3D;
  gaugeNeedle?: THREE.Object3D;
  groupGaugeNeedle?: THREE.Object3D;
  pidDisplay?: DynamicDisplayTexture;
  brewControl?: THREE.Object3D;
  flowPaddle?: THREE.Object3D;
  steamKnob?: THREE.Object3D;
  powerControl?: THREE.Object3D;
  capsuleLever?: THREE.Object3D;
  steamWandPivot: THREE.Group;
  steamTipWorldOffset: THREE.Vector3;
  powerLed?: THREE.MeshStandardMaterial;
  brewLed?: THREE.MeshStandardMaterial;
  steamLed?: THREE.MeshStandardMaterial;
  interactiveMeshes: THREE.Object3D[];
  stepHighlightPos: Partial<Record<'grind' | 'pull' | 'steam', THREE.Vector3>>;
}

function tagInteractive(
  obj: THREE.Object3D,
  action: string,
  label: string,
  registry: THREE.Object3D[]
): void {
  obj.userData.interactiveAction = action;
  obj.userData.label = label;
  registry.push(obj);
}

export function buildMachineMesh(
  spec: MachineSpec,
  walnutTex: THREE.CanvasTexture,
  gaugeTex: THREE.CanvasTexture,
  wholeBeansTex?: THREE.CanvasTexture
): BuiltMachine {
  const group = new THREE.Group();
  group.name = `machine-${spec.id}`;
  const interactiveMeshes: THREE.Object3D[] = [];
  const stepHighlightPos: Partial<Record<'grind' | 'pull' | 'steam', THREE.Vector3>> = {};

  const { width: W, height: H, depth: D, bodyColor, accentColor, metalness, roughness, woodAccent, wandSide } = spec.visual;

  // Lightweight MeshStandardMaterial everywhere (zero expensive transmission render passes!)
  const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, metalness, roughness });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe6e9ec, metalness: 0.88, roughness: 0.16 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: accentColor, metalness: 0.48, roughness: 0.36 });
  const woodMat = new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.45, metalness: 0.05 });
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.82, metalness: 0.05 });

  // Fast transparent smoked hopper glass (no GPU transmission pass!)
  const smokedGlassMat = new THREE.MeshStandardMaterial({
    color: 0x453428,
    roughness: 0.14,
    metalness: 0.18,
    transparent: true,
    opacity: 0.56,
  });

  const powerLed = new THREE.MeshStandardMaterial({
    color: 0x45c47a,
    emissive: 0x35b86a,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  const brewLed = new THREE.MeshStandardMaterial({
    color: 0xf4ece1,
    emissive: 0xf2dfc4,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });

  const steamLed = new THREE.MeshStandardMaterial({
    color: 0x4a4542,
    emissive: 0xd97332,
    emissiveIntensity: 0.0,
    roughness: 0.2,
  });

  const dripTraySurfaceY = 0.14;
  let groupHeadX = spec.hasBuiltInGrinder && spec.portafilterMm > 0 ? 0.21 : 0;
  let groupHeadY = H * 0.64;
  let groupHeadZ = D * 0.46;

  let gaugeNeedle: THREE.Object3D | undefined;
  let groupGaugeNeedle: THREE.Object3D | undefined;
  let pidDisplay: DynamicDisplayTexture | undefined;
  let brewControl: THREE.Object3D | undefined;
  let flowPaddle: THREE.Object3D | undefined;
  let steamKnob: THREE.Object3D | undefined;
  let powerControl: THREE.Object3D | undefined;
  let capsuleLever: THREE.Object3D | undefined;
  let builtInChutePos: THREE.Vector3 | undefined;
  let builtInDial: THREE.Object3D | undefined;
  let builtInBeans: THREE.Object3D | undefined;

  const addButtonIcon = (
    radius: number,
    symbol: string,
    x: number,
    y: number,
    z: number,
    action: string,
    label: string,
    horizontal = false
  ) => {
    const iconMat = new THREE.MeshBasicMaterial({
      map: createButtonIconTexture(symbol, '#dce0e4', '#1d1916'),
    });
    const cap = new THREE.Mesh(new THREE.CircleGeometry(radius, 18), iconMat);
    if (horizontal) {
      cap.rotation.x = -Math.PI / 2;
      cap.position.set(x, y, z);
    } else {
      cap.position.set(x, y, z);
    }
    tagInteractive(cap, action, label, interactiveMeshes);
    group.add(cap);
    return cap;
  };

  const createGauge = (radius: number, x: number, y: number, z: number) => {
    const gGrp = new THREE.Group();
    gGrp.position.set(x, y, z);

    const bezel = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.14, 10, 24), chromeMat);
    gGrp.add(bezel);

    const face = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 0.94, 24),
      new THREE.MeshStandardMaterial({ map: gaugeTex, roughness: 0.35 })
    );
    face.position.z = 0.004;
    gGrp.add(face);

    const needlePivot = new THREE.Group();
    needlePivot.position.z = 0.012;
    const needle = new THREE.Mesh(
      new THREE.BoxGeometry(radius * 0.09, radius * 0.72, 0.006),
      new THREE.MeshStandardMaterial({ color: 0xc44d34, roughness: 0.3 })
    );
    needle.position.y = radius * 0.26;
    needlePivot.add(needle);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.12, radius * 0.12, 0.014, 12), darkMetalMat);
    cap.rotation.x = Math.PI / 2;
    needlePivot.add(cap);

    needlePivot.rotation.z = 2.25;
    gGrp.add(needlePivot);
    group.add(gGrp);
    return needlePivot;
  };

  if (spec.controlStyle === 'flair-lever') {
    const basePlate = new THREE.Mesh(new THREE.BoxGeometry(W * 0.95, 0.08, D * 0.96), bodyMat);
    basePlate.position.set(0, 0.04, 0.05);
    basePlate.castShadow = true;
    basePlate.receiveShadow = true;
    group.add(basePlate);

    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, H * 0.76, 0.18), bodyMat);
    post.position.set(0, H * 0.42, -0.28);
    post.castShadow = true;
    group.add(post);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.62), bodyMat);
    arm.position.set(0, H * 0.68, -0.02);
    arm.castShadow = true;
    group.add(arm);

    groupHeadX = 0;
    groupHeadY = H * 0.56;
    groupHeadZ = 0.22;
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.34, 24), darkMetalMat);
    cyl.position.set(0, groupHeadY + 0.12, groupHeadZ);
    cyl.castShadow = true;
    group.add(cyl);

    // Inline Electric Brew Head Temp Controller Puck on base
    const ctrlPuck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.07, 0.032, 18), darkMetalMat);
    ctrlPuck.position.set(-0.32, 0.096, 0.36);
    tagInteractive(ctrlPuck, 'temp-cycle', 'Brew Head Temp (Low / Med / High)', interactiveMeshes);
    group.add(ctrlPuck);
    const ctrlLed = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.01, 12), powerLed);
    ctrlLed.position.set(-0.32, 0.115, 0.36);
    group.add(ctrlLed);

    gaugeNeedle = createGauge(0.105, 0.18, groupHeadY + 0.34, groupHeadZ + 0.05);

    const leverPivot = new THREE.Group();
    leverPivot.position.set(0, H * 0.74, -0.26);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 1.05), chromeMat);
    bar.position.set(0, 0, 0.5);
    leverPivot.add(bar);
    const woodGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.32, 16), woodMat);
    woodGrip.rotation.x = Math.PI / 2;
    woodGrip.position.set(0, 0, 0.96);
    leverPivot.add(woodGrip);
    leverPivot.rotation.x = -0.82;
    tagInteractive(leverPivot, 'brew-double', 'Manual Pressure Lever (Pull Shot)', interactiveMeshes);
    group.add(leverPivot);
    brewControl = leverPivot;
  } else if (spec.controlStyle === 'jura-e8') {
    const drip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.96, dripTraySurfaceY, D * 0.96), chromeMat);
    drip.position.set(0, dripTraySurfaceY / 2, 0.04);
    drip.castShadow = true;
    drip.receiveShadow = true;
    group.add(drip);

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(W, H - dripTraySurfaceY, D * 0.86), bodyMat);
    chassis.position.set(0, dripTraySurfaceY + (H - dripTraySurfaceY) / 2, -0.06);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    group.add(chassis);

    const topLid = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 0.035, D * 0.72), chromeMat);
    topLid.position.set(0, H + 0.018, -0.08);
    group.add(topLid);

    // Top Power Button
    const pwrBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.025, 16), powerLed);
    pwrBtn.position.set(-0.36, H + 0.04, 0.24);
    tagInteractive(pwrBtn, 'power', 'Power Button', interactiveMeshes);
    group.add(pwrBtn);
    powerControl = pwrBtn;

    const frontZ = D * 0.375;
    pidDisplay = new DynamicDisplayTexture(220, 110);
    pidDisplay.update('JURA E8', 'READY · 1-TOUCH', '#f5b971');
    const tft = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.24),
      new THREE.MeshBasicMaterial({ map: pidDisplay.texture })
    );
    tft.position.set(0, H - 0.32, frontZ + 0.004);
    tagInteractive(tft, 'brew-double', 'One-Touch Brew Display', interactiveMeshes);
    group.add(tft);
    brewControl = tft;

    // Side soft-keys next to TFT (Strength & Hot Water / Rinse)
    const keyStrength = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.025), chromeMat);
    keyStrength.position.set(-0.32, H - 0.26, frontZ + 0.008);
    tagInteractive(keyStrength, 'strength-cycle', 'Bean Aroma Strength Button', interactiveMeshes);
    group.add(keyStrength);

    const keyWater = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.025), chromeMat);
    keyWater.position.set(0.32, H - 0.26, frontZ + 0.008);
    tagInteractive(keyWater, 'hot-water', 'Hot Water / Milk Rinse Button', interactiveMeshes);
    group.add(keyWater);

    groupHeadX = 0;
    groupHeadY = H * 0.48;
    groupHeadZ = frontZ + 0.17;
    const spoutBlock = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.18), chromeMat);
    spoutBlock.position.set(0, groupHeadY + 0.08, frontZ + 0.11);
    spoutBlock.castShadow = true;
    group.add(spoutBlock);

    [-0.045, 0.045].forEach((sx) => {
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.012, 0.08, 10), chromeMat);
      nozzle.position.set(sx, groupHeadY - 0.04, groupHeadZ);
      group.add(nozzle);
    });

    const frother = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.2, 0.12), chromeMat);
    frother.position.set(0.28, groupHeadY + 0.06, frontZ + 0.08);
    group.add(frother);
  } else if (spec.controlStyle === 'nespresso-essenza') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D * 0.72), bodyMat);
    body.position.set(0, H / 2, -0.14);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Brushed titanium rim highlights so the matte-black chassis reads cleanly against the counter
    const topTrim = new THREE.Mesh(new THREE.BoxGeometry(W + 0.012, 0.022, D * 0.73), chromeMat);
    topTrim.position.set(0, H - 0.01, -0.14);
    group.add(topTrim);
    const frontBezel = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, 0.02, 0.02), chromeMat);
    frontBezel.position.set(0, H * 0.66, D * 0.22);
    group.add(frontBezel);

    // Extended drip tray platform so demitasse sits centered with zero front-face clipping!
    const tray = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.07, 0.44), darkMetalMat);
    tray.position.set(0, 0.035, D * 0.46);
    tray.receiveShadow = true;
    group.add(tray);
    const trayGrate = new THREE.Mesh(new THREE.BoxGeometry(W * 0.78, 0.012, 0.38), chromeMat);
    trayGrate.position.set(0, 0.074, D * 0.46);
    group.add(trayGrate);

    // Articulated Chrome Capsule Lever
    const leverPivot = new THREE.Group();
    leverPivot.position.set(0, H + 0.015, -0.14);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(W * 0.62, 0.04, 0.34), chromeMat);
    lever.position.set(0, 0.01, 0.16);
    leverPivot.add(lever);
    tagInteractive(leverPivot, 'capsule-lever', 'Capsule Chamber Lever (Load / Eject Pod)', interactiveMeshes);
    group.add(leverPivot);
    capsuleLever = leverPivot;

    // 2 Top Buttons with engraved icons: Espresso (Left) & Lungo (Right)
    const btnEsp = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.026, 16), powerLed);
    btnEsp.position.set(-0.11, H + 0.014, -0.32);
    tagInteractive(btnEsp, 'brew-single', 'Espresso Button (40ml)', interactiveMeshes);
    group.add(btnEsp);
    addButtonIcon(0.038, '1', -0.11, H + 0.03, -0.32, 'brew-single', 'Espresso Button (40ml)', true);

    const btnLungo = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.026, 16), brewLed);
    btnLungo.position.set(0.11, H + 0.014, -0.32);
    tagInteractive(btnLungo, 'brew-double', 'Lungo Button (110ml)', interactiveMeshes);
    group.add(btnLungo);
    addButtonIcon(0.038, '2', 0.11, H + 0.03, -0.32, 'brew-double', 'Lungo Button (110ml)', true);
    brewControl = btnEsp;

    groupHeadX = 0;
    groupHeadY = H * 0.54;
    groupHeadZ = D * 0.48;
    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.15, 0.28), darkMetalMat);
    snout.position.set(0, groupHeadY + 0.08, D * 0.36);
    group.add(snout);
    const spoutTip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.016, 0.06, 12), chromeMat);
    spoutTip.position.set(0, groupHeadY - 0.01, groupHeadZ);
    group.add(spoutTip);
  } else {
    // Semi-Auto / Enthusiast / Prosumer Chassis
    const dripBase = new THREE.Mesh(new THREE.BoxGeometry(W * 0.98, dripTraySurfaceY, D * 0.96), darkMetalMat);
    dripBase.position.set(0, dripTraySurfaceY / 2, 0.06);
    dripBase.castShadow = true;
    dripBase.receiveShadow = true;
    group.add(dripBase);

    const grate = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.018, D * 0.48), chromeMat);
    grate.position.set(0, dripTraySurfaceY + 0.009, D * 0.25);
    grate.receiveShadow = true;
    group.add(grate);

    const towerDepth = D * 0.56;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(W, H - dripTraySurfaceY, towerDepth), bodyMat);
    tower.position.set(0, dripTraySurfaceY + (H - dripTraySurfaceY) / 2, -D * 0.22);
    tower.castShadow = true;
    tower.receiveShadow = true;
    group.add(tower);

    const hoodH = H * 0.32;
    const hoodD = D * 0.46;
    const hood = new THREE.Mesh(new THREE.BoxGeometry(W, hoodH, hoodD), bodyMat);
    hood.position.set(0, H - hoodH / 2, D * 0.26);
    hood.castShadow = true;
    hood.receiveShadow = true;
    group.add(hood);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(W * 0.94, 0.03, D * 0.46), chromeMat);
    rail.position.set(0, H + 0.015, -D * 0.2);
    group.add(rail);

    const pfRadius = spec.portafilterMm === 58 ? 0.16 : spec.portafilterMm === 54 ? 0.145 : 0.132;
    groupHeadY = H - hoodH - 0.03;
    groupHeadZ = D * 0.34;

    if (spec.controlStyle === 'e61-paddle') {
      groupHeadZ = D * 0.56;
      const e61Neck = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.26), chromeMat);
      e61Neck.position.set(groupHeadX, groupHeadY + 0.12, D * 0.44);
      group.add(e61Neck);

      const e61Bell = new THREE.Mesh(new THREE.CylinderGeometry(pfRadius * 1.12, pfRadius * 1.06, 0.28, 24), chromeMat);
      e61Bell.position.set(groupHeadX, groupHeadY + 0.08, groupHeadZ);
      e61Bell.castShadow = true;
      group.add(e61Bell);

      // Iconic Bianca E61 Group-Head Pressure Gauge (shows live flow-paddle modulated group pressure!)
      groupGaugeNeedle = createGauge(0.056, groupHeadX, groupHeadY + 0.12, groupHeadZ + pfRadius * 1.13);

      const paddlePivot = new THREE.Group();
      paddlePivot.position.set(groupHeadX, groupHeadY + 0.26, groupHeadZ);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.08, 12), chromeMat);
      paddlePivot.add(stem);
      const walnutHandle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.035, 0.22), woodMat);
      walnutHandle.position.set(0, 0.04, 0.09);
      paddlePivot.add(walnutHandle);
      tagInteractive(paddlePivot, 'flow-paddle', 'Walnut Flow-Control Paddle (Bloom / 9 Bar / Taper)', interactiveMeshes);
      group.add(paddlePivot);
      flowPaddle = paddlePivot;

      const camPivot = new THREE.Group();
      camPivot.position.set(groupHeadX + 0.19, groupHeadY + 0.08, groupHeadZ);
      const camRod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.22, 10), chromeMat);
      camRod.position.y = -0.1;
      camPivot.add(camRod);
      const camKnob = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 10), woodMat);
      camKnob.position.y = -0.22;
      camPivot.add(camKnob);
      tagInteractive(camPivot, 'brew-double', 'E61 Brew Lever (Start / Stop Shot)', interactiveMeshes);
      group.add(camPivot);
      brewControl = camPivot;

      gaugeNeedle = createGauge(0.095, -0.34, H - hoodH * 0.5, D * 0.495);

      pidDisplay = new DynamicDisplayTexture();
      const pidMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.22, 0.11),
        new THREE.MeshBasicMaterial({ map: pidDisplay.texture })
      );
      pidMesh.position.set(0.34, H - hoodH * 0.46, D * 0.496);
      group.add(pidMesh);
      addButtonIcon(0.022, '−', 0.28, H - hoodH * 0.68, D * 0.502, 'pid-down', 'LCC PID Temp −1°C');
      addButtonIcon(0.022, '+', 0.40, H - hoodH * 0.68, D * 0.502, 'pid-up', 'LCC PID Temp +1°C');

      // Left Walnut Steam Knob & Right Walnut Hot Water Knob
      const leftKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.09, 18), woodMat);
      leftKnob.rotation.x = Math.PI / 2;
      leftKnob.position.set(-0.5, H - hoodH * 0.5, D * 0.52);
      tagInteractive(leftKnob, 'steam-toggle', 'Walnut Steam Valve (Open / Close)', interactiveMeshes);
      group.add(leftKnob);
      steamKnob = leftKnob;

      const rightKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.09, 18), woodMat);
      rightKnob.rotation.x = Math.PI / 2;
      rightKnob.position.set(0.54, H - hoodH * 0.5, D * 0.52);
      tagInteractive(rightKnob, 'hot-water', 'Hot Water Valve (Americano)', interactiveMeshes);
      group.add(rightKnob);
    } else {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(pfRadius * 1.1, pfRadius * 1.04, 0.12, 24), chromeMat);
      collar.position.set(groupHeadX, groupHeadY + 0.03, groupHeadZ);
      collar.castShadow = true;
      group.add(collar);
    }

    const frontZ = D * 0.496;
    const faceY = H - hoodH * 0.5;

    if (spec.controlStyle === 'breville-express') {
      // Built-in Bean Hopper
      const hopperBase = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.08, 22), darkMetalMat);
      hopperBase.position.set(-0.34, H + 0.04, -0.02);
      group.add(hopperBase);

      const hopperGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.19, 0.42, 22), smokedGlassMat);
      hopperGlass.position.set(-0.34, H + 0.28, -0.02);
      group.add(hopperGlass);

      const beans = new THREE.Mesh(
        new THREE.CylinderGeometry(0.23, 0.165, 0.25, 22),
        new THREE.MeshStandardMaterial({
          color: wholeBeansTex ? 0xffffff : 0x3f2314,
          map: wholeBeansTex ?? null,
          roughness: 0.5,
          metalness: 0.05,
        })
      );
      beans.position.set(-0.34, H + 0.2, -0.02);
      group.add(beans);
      builtInBeans = beans;

      const hopperLid = new THREE.Mesh(new THREE.CylinderGeometry(0.275, 0.275, 0.04, 22), darkMetalMat);
      hopperLid.position.set(-0.34, H + 0.51, -0.02);
      group.add(hopperLid);

      // Built-in Grinder Chute Housing + Dark Exit Throat + Stainless U-Cradle Forks
      const chuteGrp = new THREE.Group();
      chuteGrp.position.set(-0.36, groupHeadY + 0.02, groupHeadZ - 0.02);

      const chuteHousing = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.12, 0.14), darkMetalMat);
      chuteGrp.add(chuteHousing);

      // Angled black nozzle throat where grounds actually cascade from
      const chuteNozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.028, 0.06, 14), darkMetalMat);
      chuteNozzle.position.set(0, -0.072, 0.012);
      chuteNozzle.rotation.x = 0.16;
      chuteGrp.add(chuteNozzle);

      // Recessed dark interior bore so grounds emerge cleanly from inside the chute
      const chuteBore = new THREE.Mesh(
        new THREE.CircleGeometry(0.024, 14),
        new THREE.MeshBasicMaterial({ color: 0x100a07 })
      );
      chuteBore.rotation.x = Math.PI / 2;
      chuteBore.position.set(0, -0.102, 0.017);
      chuteGrp.add(chuteBore);

      // Iconic stainless U-shaped portafilter cradle forks + back activation button
      const cradleBack = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.03), chromeMat);
      cradleBack.position.set(0, -0.205, -0.09);
      chuteGrp.add(cradleBack);

      const activationBtn = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.042, 0.028), darkMetalMat);
      activationBtn.position.set(0, -0.205, -0.065);
      chuteGrp.add(activationBtn);

      [-1, 1].forEach((side) => {
        const fork = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.19), chromeMat);
        fork.position.set(side * 0.108, -0.205, 0.005);
        chuteGrp.add(fork);
        const lip = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.032, 0.018), chromeMat);
        lip.position.set(side * 0.108, -0.192, 0.095);
        chuteGrp.add(lip);
      });

      tagInteractive(chuteGrp, 'grind-run', 'Grinder Cradle Switch (Start / Stop Grinding)', interactiveMeshes);
      group.add(chuteGrp);
      builtInChutePos = new THREE.Vector3(-0.36, groupHeadY - 0.075, groupHeadZ);

      // Left-side Grind Dial (clickable to adjust finer/coarser!)
      const sideDial = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.06, 20), darkMetalMat);
      sideDial.rotation.z = Math.PI / 2;
      sideDial.position.set(-W / 2 - 0.03, H - 0.25, 0.12);
      const dialNotch = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.018, 0.07), chromeMat);
      dialNotch.position.set(0, 0.06, 0);
      sideDial.add(dialNotch);
      tagInteractive(sideDial, 'grind-dial', 'Grind Size Dial (Click to Step Setting)', interactiveMeshes);
      group.add(sideDial);
      builtInDial = sideDial;

      gaugeNeedle = createGauge(0.115, 0.22, faceY + 0.01, frontZ);

      // ALL 4 iconic chrome front buttons wired with engraved icons & generous hitboxes!
      const bbeButtons: { x: number; symbol: string; action: string; label: string; led?: THREE.MeshStandardMaterial }[] = [
        { x: -0.49, symbol: '⏻', action: 'power', label: 'Power Button (On / Off)', led: powerLed },
        { x: -0.32, symbol: '1×', action: 'dose-toggle', label: 'Filter Size Button (Single / Double Dose)' },
        { x: 0.44, symbol: '1', action: 'brew-single', label: '1-Cup Button (Single Espresso)', led: brewLed },
        { x: 0.57, symbol: '2', action: 'brew-double', label: '2-Cup Button (Double Espresso)', led: brewLed },
      ];
      bbeButtons.forEach((cfg) => {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.046, 0.036, 18), chromeMat);
        b.rotation.x = Math.PI / 2;
        b.position.set(cfg.x, faceY - 0.03, frontZ + 0.002);
        tagInteractive(b, cfg.action, cfg.label, interactiveMeshes);
        group.add(b);
        addButtonIcon(0.038, cfg.symbol, cfg.x, faceY - 0.03, frontZ + 0.021, cfg.action, cfg.label);
        if (cfg.led) {
          const ledRing = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.007, 8, 20), cfg.led);
          ledRing.position.set(cfg.x, faceY - 0.03, frontZ + 0.006);
          tagInteractive(ledRing, cfg.action, cfg.label, interactiveMeshes);
          group.add(ledRing);
        }
        if (cfg.action === 'power') powerControl = b;
        if (cfg.action === 'brew-double') brewControl = b;
      });

      // Right-side Steam / Hot Water Rotary Dial
      const sKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.085, 0.07, 20), chromeMat);
      sKnob.rotation.z = Math.PI / 2;
      sKnob.position.set(W / 2 + 0.035, faceY - 0.02, 0.14);
      const knobBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.12), darkMetalMat);
      knobBar.position.set(0.015, 0, 0);
      sKnob.add(knobBar);
      tagInteractive(sKnob, 'steam-toggle', 'Steam / Hot Water Side Dial', interactiveMeshes);
      group.add(sKnob);
      steamKnob = sKnob;
    } else if (spec.controlStyle === 'breville-bambino') {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(W * 0.88, 0.16, 0.02), darkMetalMat);
      panel.position.set(0, faceY + 0.02, frontZ - 0.005);
      group.add(panel);

      const bambButtons = [
        { x: -0.32, symbol: '1', action: 'brew-single', label: '1-Cup Button (Single Shot)' },
        { x: -0.16, symbol: '2', action: 'brew-double', label: '2-Cup Button (Double Shot)', led: brewLed },
        { x: 0.0, symbol: '♨', action: 'steam-toggle', label: 'Steam Button (Start / Stop Steam)', led: steamLed },
        { x: 0.16, symbol: '°C', action: 'temp-cycle', label: 'Milk Temp Button (55 / 60 / 65°C)' },
        { x: 0.32, symbol: '☁', action: 'foam-cycle', label: 'Milk Foam Level Button (1 / 2 / 3)' },
      ];
      bambButtons.forEach((cfg) => {
        const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.04, 0.028, 16), chromeMat);
        btn.rotation.x = Math.PI / 2;
        btn.position.set(cfg.x, faceY + 0.02, frontZ + 0.008);
        tagInteractive(btn, cfg.action, cfg.label, interactiveMeshes);
        group.add(btn);
        addButtonIcon(0.033, cfg.symbol, cfg.x, faceY + 0.02, frontZ + 0.023, cfg.action, cfg.label);
        if (cfg.led) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.006, 8, 18), cfg.led);
          ring.position.set(cfg.x, faceY + 0.02, frontZ + 0.012);
          tagInteractive(ring, cfg.action, cfg.label, interactiveMeshes);
          group.add(ring);
        }
        if (cfg.action === 'brew-double') brewControl = btn;
        if (cfg.action === 'steam-toggle') steamKnob = btn;
      });
    } else if (spec.controlStyle === 'gaggia-rockers') {
      const fascia = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, 0.24, 0.025), darkMetalMat);
      fascia.position.set(0, faceY, frontZ - 0.004);
      group.add(fascia);

      const rockers = [
        { x: -0.22, action: 'power', label: 'Power Rocker Switch (On / Off)', led: powerLed, rot: -0.18 },
        { x: 0, action: 'brew-double', label: 'Brew Rocker Switch (Start / Stop Shot)', led: brewLed, rot: 0.16 },
        { x: 0.22, action: 'steam-toggle', label: 'Steam Rocker Switch (Heat / Steam)', led: steamLed, rot: 0.16 },
      ];
      rockers.forEach((cfg) => {
        const rocker = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.13, 0.045), darkMetalMat);
        rocker.position.set(cfg.x, faceY, frontZ + 0.016);
        rocker.rotation.x = cfg.rot;
        tagInteractive(rocker, cfg.action, cfg.label, interactiveMeshes);
        group.add(rocker);

        const dot = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.02, 0.01), cfg.led);
        dot.position.set(cfg.x, faceY - 0.085, frontZ + 0.012);
        group.add(dot);

        if (cfg.action === 'power') powerControl = rocker;
        if (cfg.action === 'brew-double') brewControl = rocker;
        if (cfg.action === 'steam-toggle') steamKnob = rocker;
      });

      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 18), darkMetalMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(W / 2 + 0.03, faceY + 0.03, 0.1);
      tagInteractive(wheel, 'steam-toggle', 'Steam Valve Wheel (Open / Close)', interactiveMeshes);
      group.add(wheel);
    } else if (spec.controlStyle === 'profitec-pid') {
      pidDisplay = new DynamicDisplayTexture();
      const pid = new THREE.Mesh(
        new THREE.PlaneGeometry(0.24, 0.12),
        new THREE.MeshBasicMaterial({ map: pidDisplay.texture })
      );
      pid.position.set(-0.24, faceY + 0.04, frontZ + 0.004);
      group.add(pid);

      // PID - and + buttons directly below display!
      addButtonIcon(0.025, '−', -0.3, faceY - 0.06, frontZ + 0.014, 'pid-down', 'PID Temp −1°C');
      addButtonIcon(0.025, '+', -0.18, faceY - 0.06, frontZ + 0.014, 'pid-up', 'PID Temp +1°C');

      gaugeNeedle = createGauge(0.105, 0.24, faceY + 0.02, frontZ);

      const brewBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.048, 0.032, 18), chromeMat);
      brewBtn.rotation.x = Math.PI / 2;
      brewBtn.position.set(0, faceY + 0.03, frontZ + 0.008);
      tagInteractive(brewBtn, 'brew-double', 'Brew Button & Shot Timer', interactiveMeshes);
      group.add(brewBtn);
      addButtonIcon(0.04, '☕', 0, faceY + 0.03, frontZ + 0.025, 'brew-double', 'Brew Button & Shot Timer');
      brewControl = brewBtn;

      const steamBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, 0.028, 16), chromeMat);
      steamBtn.rotation.x = Math.PI / 2;
      steamBtn.position.set(0, faceY - 0.06, frontZ + 0.008);
      tagInteractive(steamBtn, 'steam-toggle', 'Steam Mode Button', interactiveMeshes);
      group.add(steamBtn);
      addButtonIcon(0.028, '♨', 0, faceY - 0.06, frontZ + 0.023, 'steam-toggle', 'Steam Mode Button');

      const sWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.065, 20), darkMetalMat);
      sWheel.rotation.z = Math.PI / 2;
      sWheel.position.set(W / 2 + 0.035, faceY + 0.02, 0.12);
      tagInteractive(sWheel, 'steam-toggle', 'Rotary Steam Valve', interactiveMeshes);
      group.add(sWheel);
      steamKnob = sWheel;
    } else if (spec.controlStyle === 'linea-paddle') {
      const steelBand = new THREE.Mesh(new THREE.BoxGeometry(W * 0.96, 0.24, 0.02), chromeMat);
      steelBand.position.set(0, faceY, frontZ - 0.004);
      group.add(steelBand);

      const paddlePivot = new THREE.Group();
      paddlePivot.position.set(0, faceY + 0.06, frontZ + 0.03);
      const paddleBlade = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.035, 0.18), darkMetalMat);
      paddleBlade.position.set(0, 0, 0.08);
      paddlePivot.add(paddleBlade);
      paddlePivot.rotation.y = 0.45;
      tagInteractive(paddlePivot, 'brew-double', 'Magnetic Brew Paddle (Slide Left to Brew)', interactiveMeshes);
      group.add(paddlePivot);
      brewControl = paddlePivot;

      gaugeNeedle = createGauge(0.085, 0.42, faceY - 0.02, frontZ + 0.006);

      const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), powerLed);
      jewel.position.set(0.24, faceY + 0.02, frontZ + 0.012);
      tagInteractive(jewel, 'power', 'Power Status Switch', interactiveMeshes);
      group.add(jewel);
      powerControl = jewel;

      const sKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.072, 0.08, 18), darkMetalMat);
      sKnob.rotation.x = Math.PI / 2;
      sKnob.position.set(-0.42, faceY, frontZ + 0.03);
      tagInteractive(sKnob, 'steam-toggle', 'Commercial Steam Valve', interactiveMeshes);
      group.add(sKnob);
      steamKnob = sKnob;
    } else if (spec.controlStyle === 'dedica-slim') {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(W * 0.42, H * 0.25, 0.02), darkMetalMat);
      stripe.position.set(0, faceY, frontZ - 0.004);
      group.add(stripe);

      const dedicaButtons = [
        { x: -0.15, action: 'brew-single', label: '1-Cup Espresso Button' },
        { x: 0, action: 'brew-double', label: '2-Cup Double Espresso Button' },
        { x: 0.15, action: 'steam-toggle', label: 'Steam Mode Button' },
      ];
      dedicaButtons.forEach((cfg) => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.025, 0.09), chromeMat);
        b.position.set(cfg.x, H + 0.015, D * 0.26);
        tagInteractive(b, cfg.action, cfg.label, interactiveMeshes);
        group.add(b);
        if (cfg.action === 'brew-double') brewControl = b;
        if (cfg.action === 'steam-toggle') steamKnob = b;
      });
    }
  }

  // Articulated Steam Wand
  const steamWandPivot = new THREE.Group();
  const wandSign = wandSide === 'right' ? 1 : -1;
  const wandBaseX = spec.hasSteamWand ? wandSign * (W * 0.42) : W * 0.62;
  const wandBaseY = spec.hasSteamWand ? groupHeadY + 0.02 : 0.85;
  const wandBaseZ = D * 0.3;
  steamWandPivot.position.set(wandBaseX, wandBaseY, wandBaseZ);

  const wandBall = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), chromeMat);
  steamWandPivot.add(wandBall);

  const wandTube = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.013, 0.56, 10), chromeMat);
  wandTube.position.set(wandSign * 0.06, -0.26, 0.08);
  wandTube.rotation.z = wandSign * 0.2;
  wandTube.rotation.x = 0.24;
  steamWandPivot.add(wandTube);

  const wandGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.11, 10), woodAccent ? woodMat : rubberMat);
  wandGrip.position.set(wandSign * 0.035, -0.14, 0.04);
  wandGrip.rotation.z = wandSign * 0.2;
  wandGrip.rotation.x = 0.24;
  steamWandPivot.add(wandGrip);

  const wandTip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.014, 0.055, 10), chromeMat);
  wandTip.position.set(wandSign * 0.115, -0.52, 0.155);
  wandTip.rotation.z = wandSign * 0.2;
  wandTip.rotation.x = 0.24;
  steamWandPivot.add(wandTip);

  steamWandPivot.visible = spec.hasSteamWand;
  if (spec.hasSteamWand) {
    tagInteractive(steamWandPivot, 'steam-toggle', 'Steam Wand (Start / Stop Steaming)', interactiveMeshes);
  }
  group.add(steamWandPivot);

  const steamTipWorldOffset = new THREE.Vector3(
    wandBaseX + wandSign * 0.115,
    wandBaseY - 0.54,
    wandBaseZ + 0.16
  );

  if (builtInChutePos) {
    stepHighlightPos.grind = builtInChutePos.clone().add(new THREE.Vector3(0, -0.02, 0.04));
  }
  if (brewControl) {
    stepHighlightPos.pull = brewControl.position.clone().add(new THREE.Vector3(0, 0, 0.03));
  }
  if (steamKnob && spec.hasSteamWand) {
    stepHighlightPos.steam = steamKnob.position.clone().add(new THREE.Vector3(0, 0, 0.04));
  }

  return {
    group,
    groupHeadPos: new THREE.Vector3(groupHeadX, groupHeadY, groupHeadZ),
    dripTraySurfaceY,
    builtInChutePos,
    builtInDial,
    builtInBeans,
    gaugeNeedle,
    groupGaugeNeedle,
    pidDisplay,
    brewControl,
    flowPaddle,
    steamKnob,
    powerControl,
    capsuleLever,
    steamWandPivot,
    steamTipWorldOffset,
    powerLed,
    brewLed,
    steamLed,
    interactiveMeshes,
    stepHighlightPos,
  };
}
