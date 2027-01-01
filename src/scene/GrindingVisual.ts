import * as THREE from 'three';

export interface GrindingVisualParams {
  active: boolean;
  bellowsBurst: number; // 0..1 extra puff when pumping bellows
  chuteOrigin: THREE.Vector3; // exact world pos of chute exit
  moundTopPos: THREE.Vector3; // exact world pos of top of rising coffee mound inside basket
  basketRadius: number;
  grindFineness: number; // 0 = coarse, 1 = very fine
  roastDarkness: number; // 0 = light, 0.5 = medium, 1 = dark
}

interface GrainParticle {
  phase: number; // 0..1 lifecycle along fall
  speed: number;
  jitterX: number;
  jitterZ: number;
  driftX: number;
  driftZ: number;
  scale: number;
  aspectY: number;
  rotSpeedX: number;
  rotSpeedY: number;
  rotInit: number;
  isClump: boolean;
  isChaff: boolean;
  pulseSlot: number; // creates natural auger/burr clumping bursts
}

/**
 * Ultra-lightweight, photorealistic coffee grinding cascade:
 * - 1 single InstancedMesh draw call of 220 irregular 3D coffee granules, micro-clumps & golden chaff flecks
 * - Accelerating ballistic gravity fall from chute throat strictly onto the rising mound surface
 * - Burr/auger pulsing flow waves (grounds exit in fluffy bursts, never a solid rod!)
 * - 1 single Points draw call of 56 fine airborne coffee-dust / electrostatic chaff motes
 */
export class GrindingVisual {
  public readonly group = new THREE.Group();

  private readonly grainCount = 320;
  private readonly dustCount = 68;

  private grainMesh: THREE.InstancedMesh;
  private grainData: GrainParticle[] = [];
  private grainMat: THREE.MeshStandardMaterial;

  private dustPoints: THREE.Points;
  private dustPosAttr: THREE.BufferAttribute;
  private dustMat: THREE.PointsMaterial;
  private dustSeed: Float32Array;

  // Reusable math objects (zero per-frame GC allocations!)
  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();
  private lastRoastDark = -1;
  private tailFade = 0;

  constructor(softParticleTex: THREE.CanvasTexture) {
    this.group.name = 'grinding-visual';

    // Fine faceted micro-granule (0.0034 radius -> looks like fluffy freshly ground espresso, not pebbles!)
    const grainGeo = new THREE.IcosahedronGeometry(0.0034, 0);
    const pos = grainGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const n = 0.78 + ((Math.sin(i * 19.7) * 0.5 + 0.5) * 0.44);
      pos.setXYZ(i, x * n * 1.15, y * n * 0.85, z * n * 1.05);
    }
    grainGeo.computeVertexNormals();

    this.grainMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, // tinted per-instance in linear space!
      roughness: 0.96,
      metalness: 0.01,
    });

    this.grainMesh = new THREE.InstancedMesh(grainGeo, this.grainMat, this.grainCount);
    this.grainMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.grainMesh.frustumCulled = false;

    for (let i = 0; i < this.grainCount; i++) {
      const r = Math.random();
      const isClump = r < 0.14;
      const isChaff = !isClump && r > 0.955; // ~4.5% subtle golden chaff flecks
      const angle = Math.random() * Math.PI * 2;
      // Denser center core with feathery stray particles at edges
      const spreadR = Math.pow(Math.random(), 0.95);

      this.grainData.push({
        phase: Math.random(),
        speed: isClump ? 2.15 + Math.random() * 0.85 : isChaff ? 1.2 + Math.random() * 0.55 : 1.9 + Math.random() * 1.2,
        jitterX: Math.cos(angle) * spreadR,
        jitterZ: Math.sin(angle) * spreadR,
        driftX: (Math.random() - 0.5) * (isChaff ? 2.2 : 0.75),
        driftZ: (Math.random() - 0.5) * (isChaff ? 2.2 : 0.75),
        scale: isClump ? 1.35 + Math.random() * 0.7 : isChaff ? 0.55 + Math.random() * 0.45 : 0.48 + Math.random() * 0.78,
        aspectY: isChaff ? 0.35 : 0.88 + Math.random() * 0.42,
        rotSpeedX: (Math.random() - 0.5) * 18,
        rotSpeedY: (Math.random() - 0.5) * 18,
        rotInit: Math.random() * Math.PI * 2,
        isClump,
        isChaff,
        pulseSlot: Math.floor(Math.random() * 7),
      });

      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.grainMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.grainMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.grainMesh);

    // Fine airborne coffee-dust & electrostatic chaff mist around the stream & mound impact
    const dustGeo = new THREE.BufferGeometry();
    const dustPos = new Float32Array(this.dustCount * 3);
    this.dustSeed = new Float32Array(this.dustCount * 4);
    for (let i = 0; i < this.dustCount; i++) {
      this.dustSeed[i * 4] = Math.random(); // phase
      this.dustSeed[i * 4 + 1] = Math.random() * Math.PI * 2; // angle
      this.dustSeed[i * 4 + 2] = 0.2 + Math.random() * 0.9; // radius weight
      this.dustSeed[i * 4 + 3] = 0.7 + Math.random() * 0.9; // speed
    }
    this.dustPosAttr = new THREE.BufferAttribute(dustPos, 3);
    dustGeo.setAttribute('position', this.dustPosAttr);

    this.dustMat = new THREE.PointsMaterial({
      color: 0x3b2113,
      map: softParticleTex,
      size: 0.044,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(dustGeo, this.dustMat);
    this.dustPoints.frustumCulled = false;
    this.group.add(this.dustPoints);

    this.applyRoastColors(0.5);
    this.group.visible = false;
  }

  private applyRoastColors(roastDarkness: number): void {
    if (Math.abs(this.lastRoastDark - roastDarkness) < 0.02) return;
    this.lastRoastDark = roastDarkness;

    // Exact sRGB -> Linear specialty ground coffee palette matching the coffee mound!
    const darkBase = new THREE.Color().setRGB(
      THREE.MathUtils.lerp(0.28, 0.11, roastDarkness),
      THREE.MathUtils.lerp(0.15, 0.055, roastDarkness),
      THREE.MathUtils.lerp(0.08, 0.028, roastDarkness),
      THREE.SRGBColorSpace
    );
    const midBase = new THREE.Color().setRGB(
      THREE.MathUtils.lerp(0.42, 0.19, roastDarkness),
      THREE.MathUtils.lerp(0.24, 0.105, roastDarkness),
      THREE.MathUtils.lerp(0.125, 0.052, roastDarkness),
      THREE.SRGBColorSpace
    );
    const chaffColor = new THREE.Color(0x9b7247);

    for (let i = 0; i < this.grainCount; i++) {
      const g = this.grainData[i];
      if (g.isChaff) {
        this.tmpColor.copy(chaffColor).offsetHSL(0, 0, (Math.random() - 0.5) * 0.05);
      } else {
        const mixT = Math.random();
        this.tmpColor.copy(darkBase).lerp(midBase, mixT);
        if (g.isClump) {
          this.tmpColor.multiplyScalar(0.76);
        }
      }
      this.grainMesh.setColorAt(i, this.tmpColor);
    }
    if (this.grainMesh.instanceColor) {
      this.grainMesh.instanceColor.needsUpdate = true;
    }
    this.dustMat.color.copy(darkBase).lerp(midBase, 0.55);
  }

  public update(t: number, dt: number, params: GrindingVisualParams): void {
    const intensity = params.active ? 1.0 : Math.max(0, params.bellowsBurst);
    if (intensity > 0.02) {
      this.tailFade = Math.min(1, this.tailFade + dt * 11);
    } else {
      this.tailFade = Math.max(0, this.tailFade - dt * 5.2);
    }

    if (this.tailFade <= 0.005) {
      this.group.visible = false;
      return;
    }

    this.group.visible = true;
    this.applyRoastColors(params.roastDarkness);

    const top = params.chuteOrigin;
    const bot = params.moundTopPos;
    const fallDist = Math.max(0.045, top.y - bot.y);

    // Chute aperture width narrows at top and fans gently as granules fall & bounce onto the mound
    const topSpread = 0.017 + params.bellowsBurst * 0.008;
    const botSpread = Math.min(params.basketRadius * 0.58, 0.036 + fallDist * 0.14 + params.bellowsBurst * 0.018);

    // Finer grind = slightly more fluffy micro-clumps & dust; coarser = slightly heavier/faster grains
    const grainSizeMul = (0.78 + (1 - params.grindFineness) * 0.36) * (0.85 + this.tailFade * 0.15);
    const speedMul = 0.88 + (1 - params.grindFineness) * 0.32 + params.bellowsBurst * 0.45;

    // Natural rhythmic auger/burr pulse (real grinders eject grounds in quick fluffy surges!)
    const burrPulse = 0.72 + 0.28 * Math.sin(t * 21.0) * Math.cos(t * 7.3);

    for (let i = 0; i < this.grainCount; i++) {
      const g = this.grainData[i];
      g.phase += dt * g.speed * speedMul;
      if (g.phase >= 1) {
        g.phase -= 1;
      }

      const p = g.phase;
      // If stopping, let lower grains finish falling without spawning fresh ones at the very top
      if (intensity < 0.05 && p < 1 - this.tailFade) {
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.grainMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      // Ballistic gravity curve: slower right out of chute, accelerates smoothly downward
      const yNorm = 0.22 * p + 0.78 * p * p;
      const y = top.y - yNorm * fallDist;

      // Subtle auger pulse bunching along the vertical stream
      const slotWave = Math.sin(t * 14.0 + g.pulseSlot * 1.15 - p * 9.0);
      const radialSpread = THREE.MathUtils.lerp(topSpread, botSpread, Math.pow(p, 0.85));

      // Impact scatter: in the last 12% of fall, grains hop slightly sideways onto the conical mound slope
      const bounce = p > 0.88 ? ((p - 0.88) / 0.12) * 0.022 : 0;

      const x =
        THREE.MathUtils.lerp(top.x, bot.x, yNorm) +
        g.jitterX * radialSpread +
        (g.driftX * 0.012 * p + bounce * g.jitterX) +
        slotWave * 0.004 * p;

      const z =
        THREE.MathUtils.lerp(top.z, bot.z, yNorm) +
        g.jitterZ * radialSpread +
        (g.driftZ * 0.012 * p + bounce * g.jitterZ) +
        Math.cos(t * 11.0 + g.pulseSlot) * 0.003 * p;

      // Crisp pop-in right below chute & soft fade into mound at bottom
      const edgeScale = Math.min(1, p * 7.5) * Math.min(1, (1 - p) * 7.0);
      const pulseScale = g.isClump ? 0.82 + burrPulse * 0.34 : 1.0;
      const s = g.scale * grainSizeMul * edgeScale * pulseScale;

      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(g.rotInit + t * g.rotSpeedX, g.rotInit * 0.7 + t * g.rotSpeedY, g.rotInit * 0.4);
      this.dummy.scale.set(s, s * g.aspectY, s);
      this.dummy.updateMatrix();
      this.grainMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.grainMesh.instanceMatrix.needsUpdate = true;

    // Fine coffee-dust haze & electrostatic chaff fluttering around the stream & impact zone
    this.dustMat.opacity = (0.2 + params.grindFineness * 0.16 + params.bellowsBurst * 0.22) * this.tailFade;
    this.dustMat.size = 0.044 + params.grindFineness * 0.018;

    for (let i = 0; i < this.dustCount; i++) {
      const baseP = this.dustSeed[i * 4];
      const angle = this.dustSeed[i * 4 + 1];
      const radW = this.dustSeed[i * 4 + 2];
      const spd = this.dustSeed[i * 4 + 3];

      const p = (baseP + t * spd * 0.9) % 1;
      const isImpactPuff = i >= this.dustCount * 0.62;

      if (isImpactPuff) {
        // Delicate static dust bloom rising/fanning slightly right off the coffee mound
        const r = (0.018 + p * params.basketRadius * 0.82) * radW;
        const a = angle + t * 0.9;
        const px = bot.x + Math.cos(a) * r;
        const py = bot.y + Math.sin(p * Math.PI) * 0.038;
        const pz = bot.z + Math.sin(a) * r;
        this.dustPosAttr.setXYZ(i, px, py, pz);
      } else {
        // Soft falling coffee dust halo hugging the granular stream
        const r = THREE.MathUtils.lerp(0.015, 0.052, p) * radW;
        const a = angle + t * 1.4;
        const px = THREE.MathUtils.lerp(top.x, bot.x, p) + Math.cos(a) * r;
        const py = top.y - p * fallDist;
        const pz = THREE.MathUtils.lerp(top.z, bot.z, p) + Math.sin(a) * r;
        this.dustPosAttr.setXYZ(i, px, py, pz);
      }
    }
    this.dustPosAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.grainMesh.geometry.dispose();
    this.grainMat.dispose();
    this.dustPoints.geometry.dispose();
    this.dustMat.dispose();
  }
}
