import * as THREE from 'three';
import { GrinderSpec } from '../data/grinders';

export interface BuiltGrinder {
  group: THREE.Group;
  dialRing: THREE.Object3D;
  bellows?: THREE.Object3D;
  crankArm?: THREE.Object3D;
  chuteTip: THREE.Vector3; // local position where grounds emerge
  portafilterDockPos: THREE.Vector3; // local position where PF sits while grinding
}

export function buildGrinderMesh(
  spec: GrinderSpec,
  walnutTex: THREE.CanvasTexture,
  wholeBeansTex?: THREE.CanvasTexture
): BuiltGrinder {
  const group = new THREE.Group();
  group.name = `grinder-${spec.id}`;

  const bodyMat = new THREE.MeshStandardMaterial({
    color: spec.visual.bodyColor,
    metalness: spec.visual.style === 'eureka' ? 0.85 : 0.35,
    roughness: spec.visual.style === 'eureka' ? 0.18 : 0.42,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.visual.accentColor,
    metalness: 0.45,
    roughness: 0.38,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe6e8eb,
    metalness: 0.92,
    roughness: 0.14,
  });

  const woodMat = new THREE.MeshStandardMaterial({
    map: walnutTex,
    roughness: 0.48,
    metalness: 0.05,
  });

  // Fast transparent smoked glass (no GPU transmission pass!)
  const smokedGlassMat = new THREE.MeshStandardMaterial({
    color: 0x453428,
    roughness: 0.14,
    metalness: 0.18,
    transparent: true,
    opacity: 0.56,
  });

  const beanMat = new THREE.MeshStandardMaterial({
    color: wholeBeansTex ? 0xffffff : 0x422515,
    map: wholeBeansTex ?? null,
    roughness: 0.52,
    metalness: 0.06,
  });

  let dialRing: THREE.Object3D = new THREE.Group();
  let bellows: THREE.Object3D | undefined;
  let crankArm: THREE.Object3D | undefined;
  const chuteTip = new THREE.Vector3(0, 0.48, 0.24);
  const portafilterDockPos = new THREE.Vector3(0, 0.22, 0.28);

  if (spec.visual.style === 'built-in') {
    return { group, dialRing, chuteTip, portafilterDockPos };
  }

  if (spec.visual.style === 'niche') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.07, 24), woodMat);
    base.position.y = 0.035;
    base.scale.set(1.0, 1, 1.3);
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.68, 24), bodyMat);
    body.position.set(0, 0.42, -0.05);
    body.rotation.x = 0.18;
    body.castShadow = true;
    body.userData.interactiveAction = 'grind-run';
    body.userData.label = 'Niche Zero Power Switch (Start / Stop Grinding)';
    group.add(body);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.065, 24), chromeMat);
    collar.position.set(0, 0.74, -0.01);
    collar.rotation.x = 0.18;
    collar.userData.interactiveAction = 'grind-dial';
    collar.userData.label = 'Niche Zero Grind Collar (Click to Step)';
    const dot = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.035, 0.04), accentMat);
    dot.position.set(0, 0, 0.19);
    collar.add(dot);
    group.add(collar);
    dialRing = collar;

    // Smoked lid + oak disc
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.185, 0.12, 28), smokedGlassMat);
    lid.position.set(0, 0.83, 0.01);
    lid.rotation.x = 0.18;
    group.add(lid);

    // Chute
    const chute = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.14, 20), chromeMat);
    chute.position.set(0, 0.48, 0.17);
    chute.rotation.x = 0.4;
    group.add(chute);

    // Wood accent front plate
    const frontWood = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.02, 24), woodMat);
    frontWood.position.set(0, 0.075, 0.22);
    group.add(frontWood);

    chuteTip.set(0, 0.42, 0.22);
    portafilterDockPos.set(0, 0.20, 0.24);
  } else if (spec.visual.style === 'df64') {
    // Sleek matte base
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.62), bodyMat);
    base.position.set(0, 0.03, 0.05);
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    // Angled matte cylinder
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.175, 0.72, 32), bodyMat);
    cyl.position.set(0, 0.42, -0.04);
    cyl.rotation.x = 0.2;
    cyl.castShadow = true;
    group.add(cyl);

    // Copper/chrome dial collar
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.06, 32), accentMat);
    collar.position.set(0, 0.76, 0.02);
    collar.rotation.x = 0.2;
    collar.userData.interactiveAction = 'grind-dial';
    collar.userData.label = `${spec.shortName} Stepless Dial (Click to Step)`;
    const pointer = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.04, 0.05), chromeMat);
    pointer.position.set(0, 0, 0.18);
    collar.add(pointer);
    group.add(collar);
    dialRing = collar;

    // Accordion silicone bellows!
    const bellowsGrp = new THREE.Group();
    bellowsGrp.position.set(0, 0.82, 0.03);
    bellowsGrp.rotation.x = 0.2;
    const rubberMat = new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.78, metalness: 0.05 });
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.028, 12, 24), rubberMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = i * 0.052;
      bellowsGrp.add(ring);
    }
    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.03, 24), woodMat);
    topCap.position.y = 0.155;
    bellowsGrp.add(topCap);
    bellowsGrp.userData.interactiveAction = 'bellows';
    bellowsGrp.userData.label = 'Pump Silicone Bellows (Zero Retention Purge)';
    group.add(bellowsGrp);
    bellows = bellowsGrp;

    // Angled chute
    const chute = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.16, 0.12), bodyMat);
    chute.position.set(0, 0.49, 0.16);
    chute.rotation.x = 0.35;
    group.add(chute);

    // Side power button
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.03, 18), chromeMat);
    btn.rotation.z = Math.PI / 2;
    btn.position.set(0.175, 0.24, 0.05);
    btn.userData.interactiveAction = 'grind-run';
    btn.userData.label = `${spec.shortName} Power Button (Start / Stop Grinding)`;
    group.add(btn);

    chuteTip.set(0, 0.42, 0.22);
    portafilterDockPos.set(0, 0.20, 0.24);
  } else if (spec.visual.style === 'eureka') {
    // Boxy Italian chrome body
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.72, 0.48), bodyMat);
    body.position.set(0, 0.38, -0.02);
    body.castShadow = true;
    body.receiveShadow = true;
    body.userData.interactiveAction = 'grind-run';
    body.userData.label = `${spec.shortName} Touch Display (Start / Stop Grinding)`;
    group.add(body);

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.62), accentMat);
    base.position.set(0, 0.025, 0.04);
    group.add(base);

    // Square clear hopper with beans
    const hopper = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.32), smokedGlassMat);
    hopper.position.set(0, 0.91, -0.02);
    group.add(hopper);

    const beans = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.28), beanMat);
    beans.position.set(0, 0.84, -0.02);
    group.add(beans);

    // Top stepless micrometer dial knob
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.07, 24), accentMat);
    knob.position.set(0.13, 0.77, 0.14);
    knob.userData.interactiveAction = 'grind-dial';
    knob.userData.label = `${spec.shortName} Micrometer Dial (Click to Step)`;
    const marker = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.02, 0.04), chromeMat);
    marker.position.set(0, 0.036, 0.03);
    knob.add(marker);
    group.add(knob);
    dialRing = knob;

    // Front chute nose
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.14), chromeMat);
    nose.position.set(0, 0.56, 0.24);
    nose.userData.interactiveAction = 'grind-run';
    nose.userData.label = `${spec.shortName} Portafilter Fork Switch (Grind)`;
    group.add(nose);

    chuteTip.set(0, 0.45, 0.26);
    portafilterDockPos.set(0, 0.21, 0.28);
  } else if (spec.visual.style === 'hand') {
    // Sculptural manual hand grinder (1Zpresso J-Ultra)
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.62, 28), bodyMat);
    body.position.set(0, 0.31, 0);
    body.castShadow = true;
    group.add(body);

    // Textured grip band
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.116, 0.116, 0.24, 28), accentMat);
    grip.position.set(0, 0.34, 0);
    group.add(grip);

    // Top numbered adjustment dial
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.118, 0.07, 28), chromeMat);
    dial.position.set(0, 0.56, 0);
    dial.userData.interactiveAction = 'grind-dial';
    dial.userData.label = `${spec.shortName} Micro-Click Dial (8 microns/click)`;
    group.add(dial);
    dialRing = dial;

    // Crank assembly
    const crank = new THREE.Group();
    crank.position.set(0, 0.64, 0);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.08, 12), chromeMat);
    crank.add(stem);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.022, 0.03), chromeMat);
    arm.position.set(0.15, 0.035, 0);
    crank.add(arm);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 20, 16), woodMat);
    knob.position.set(0.31, 0.08, 0);
    crank.add(knob);
    crank.userData.interactiveAction = 'grind-run';
    crank.userData.label = `${spec.shortName} Hand Crank (Turn to Grind)`;
    group.add(crank);
    crankArm = crank;

    chuteTip.set(0, 0.18, 0.14);
    portafilterDockPos.set(0, 0.16, 0.26);
  } else {
    // Baratza Encore ESP / Fellow Opus clean modern silhouette
    const isOpus = spec.visual.style === 'opus';
    const base = new THREE.Mesh(
      isOpus ? new THREE.CylinderGeometry(0.2, 0.21, 0.06, 28) : new THREE.BoxGeometry(0.42, 0.06, 0.54),
      bodyMat
    );
    base.position.set(0, 0.03, 0.02);
    base.castShadow = true;
    group.add(base);

    const tower = new THREE.Mesh(
      isOpus ? new THREE.CylinderGeometry(0.18, 0.19, 0.68, 28) : new THREE.CylinderGeometry(0.16, 0.21, 0.64, 24),
      bodyMat
    );
    tower.position.set(0, 0.38, -0.04);
    tower.castShadow = true;
    tower.userData.interactiveAction = 'grind-run';
    tower.userData.label = `${spec.shortName} Power Switch (Start / Stop Grinding)`;
    group.add(tower);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.185, 0.06, 28), accentMat);
    collar.position.set(0, 0.71, -0.04);
    collar.userData.interactiveAction = 'grind-dial';
    collar.userData.label = `${spec.shortName} Grind Collar (Click to Step)`;
    const tick = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.035, 0.04), chromeMat);
    tick.position.set(0, 0, 0.185);
    collar.add(tick);
    group.add(collar);
    dialRing = collar;

    const hopper = new THREE.Mesh(
      new THREE.CylinderGeometry(isOpus ? 0.18 : 0.21, 0.16, isOpus ? 0.2 : 0.34, 24),
      isOpus ? bodyMat : smokedGlassMat
    );
    hopper.position.set(0, isOpus ? 0.84 : 0.91, -0.04);
    group.add(hopper);

    if (!isOpus) {
      const beans = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.16, 20), beanMat);
      beans.position.set(0, 0.84, -0.04);
      group.add(beans);
    }

    const chute = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.16), bodyMat);
    chute.position.set(0, 0.49, 0.14);
    group.add(chute);

    chuteTip.set(0, 0.42, 0.21);
    portafilterDockPos.set(0, 0.20, 0.24);
  }

  return { group, dialRing, bellows, crankArm, chuteTip, portafilterDockPos };
}
