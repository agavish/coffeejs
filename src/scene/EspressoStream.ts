import * as THREE from 'three';

/**
 * Physically-inspired visual espresso extraction system:
 * 1. Bottomless basket underside glistening wet film + pre-infusion beads (0–5s)
 * 2. Concave hyperbolic honey-funnel coalescing into a thin, glossy undulating "mouse-tail" stream
 *    with custom GLSL downward-flowing tiger striping, wet Fresnel sheen, and progressive blonding
 * 3. Twin thin glossy mouse-tail streams for Double-Spout portafilters and Jura dual nozzles
 * 4. Realistic thin ballistic channeling micro-jets (only when puck prep is poor — zero confetti dots!)
 * 5. Animated crema impact ripple ring inside the cup
 */

const ESPRESSO_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uFlow;
  uniform float uWobble;
  uniform float uCoalesce;
  uniform float uOffsetX;
  uniform float uOffsetZ;
  varying vec2 vUv;
  varying vec3 vNormalWorld;
  varying vec3 vViewPos;
  varying float vHeight; // 0 = top at basket, 1 = bottom at cup

  void main() {
    vUv = uv;
    vHeight = 1.0 - uv.y; // LatheGeometry uv.y goes 0 (bottom) -> 1 (top), so vHeight 0=top, 1=bottom

    vec3 pos = position;

    // Gentle capillary surface-tension pulse traveling downward along the mouse-tail
    float speed = 4.5 + uFlow * 4.0;
    float pulse = sin(vHeight * 20.0 - uTime * speed) * 0.085
                + sin(vHeight * 37.0 - uTime * speed * 1.45) * 0.04;
    float radialMod = 1.0 + pulse * smoothstep(0.06, 0.35, vHeight);

    // Slight natural viscous sway on the lower tail
    float swayAmp = (0.002 + uWobble * 0.009) * smoothstep(0.15, 1.0, vHeight);
    float swayX = sin(uTime * (5.0 + uWobble * 6.0) - vHeight * 7.0) * swayAmp;
    float swayZ = cos(uTime * (4.3 + uWobble * 5.0) - vHeight * 6.5) * swayAmp;

    // Off-center pull when puck is unevenly tamped
    float shiftFactor = smoothstep(0.0, 0.25, vHeight);

    pos.x = pos.x * radialMod + swayX + uOffsetX * shiftFactor;
    pos.z = pos.z * radialMod + swayZ + uOffsetZ * shiftFactor;

    // During early coalescence, shrink the lower tail smoothly downward from the basket
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalWorld = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const ESPRESSO_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uFlow;
  uniform float uBlond;      // 0 = deep dark mahogany early extraction, 1 = late golden blonding
  uniform float uTiger;      // 0..1 intensity of dark/gold tiger striping
  uniform float uChanneling; // 0..1 pale side-streak indicator
  uniform float uRoastDark;  // 0 = light roast, 0.5 = medium, 1 = dark

  varying vec2 vUv;
  varying vec3 vNormalWorld;
  varying vec3 vViewPos;
  varying float vHeight;

  // Compact procedural noise for organic tiger-striping bands
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(vViewPos);
    vec3 L1 = normalize(vec3(0.55, 0.72, 0.65)); // sunlit cafe window key light
    vec3 L2 = normalize(vec3(-0.6, 0.3, 0.4));

    // Downward-flowing UV coordinates for realistic viscous folding bands
    float flowSpeed = 1.6 + uFlow * 1.4;
    vec2 flowUv = vec2(vUv.x * 7.5, vHeight * 3.8 - uTime * flowSpeed);
    float n1 = noise(flowUv);
    float n2 = noise(flowUv * vec2(2.3, 1.7) + vec2(3.1, -uTime * flowSpeed * 0.4));
    float stripe = smoothstep(0.28, 0.74, n1 * 0.62 + n2 * 0.38);

    // Core specialty espresso palette:
    // Early extraction: deep bittersweet mahogany -> Peak: rich hazelnut & crimson-amber -> Late: golden caramel
    vec3 darkMahogany = mix(vec3(0.14, 0.055, 0.018), vec3(0.06, 0.022, 0.008), uRoastDark);
    vec3 richHazelnut = mix(vec3(0.44, 0.21, 0.075), vec3(0.32, 0.14, 0.045), uRoastDark);
    vec3 goldenCrema  = vec3(0.76, 0.47, 0.19);
    vec3 paleBlonde   = vec3(0.84, 0.64, 0.36);

    // Base color shifts progressively from dark mahogany -> hazelnut -> blonding
    vec3 baseDark = mix(darkMahogany, richHazelnut, smoothstep(0.12, 0.85, uBlond));
    vec3 baseLight = mix(richHazelnut, goldenCrema, smoothstep(0.05, 0.7, uBlond));
    baseLight = mix(baseLight, paleBlonde, smoothstep(0.68, 1.0, uBlond));

    // Folded tiger-stripe bands (strongest during mid-shot peak crema!)
    float stripeMix = stripe * (0.35 + 0.65 * uTiger);
    vec3 albedo = mix(baseDark, baseLight, stripeMix);

    // Pale one-sided streak when channeling occurs
    float sideJet = smoothstep(0.62, 0.92, sin(vUv.x * 6.28318)) * uChanneling;
    albedo = mix(albedo, paleBlonde, sideJet * 0.65);

    // Subtle rich darker core near the basket funnel lip
    albedo *= mix(0.82, 1.06, smoothstep(0.0, 0.22, vHeight));

    // Glossy wet liquid shading (Blinn-Phong + Fresnel rim sheen like warm honey)
    float diff1 = max(dot(N, L1), 0.0);
    float diff2 = max(dot(N, L2), 0.0);
    vec3 H1 = normalize(L1 + V);
    float spec1 = pow(max(dot(N, H1), 0.0), 72.0);
    vec3 H2 = normalize(L2 + V);
    float spec2 = pow(max(dot(N, H2), 0.0), 36.0);
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);

    vec3 color = albedo * (0.44 + diff1 * 0.68 + diff2 * 0.24);
    // Warm translucent amber rim glow on edges of thin viscous tail
    color += vec3(0.68, 0.34, 0.1) * fresnel * 0.34;
    // Crisp wet window specular highlight!
    color += vec3(1.0, 0.95, 0.86) * (spec1 * 0.82 + spec2 * 0.22);

    gl_FragColor = vec4(color, 0.97);
  }
`;

export interface EspressoStreamState {
  active: boolean;
  isBottomless: boolean;
  isDualSpout: boolean;
  shotTimeS: number;
  flowRate: number;      // ml/s
  yieldRatio: number;    // 0..1.2
  channeling: number;    // 0..1
  roastDarkness: number; // 0 = light, 0.5 = medium, 1 = dark
  topPos: THREE.Vector3;
  cupSurfaceY: number;
  basketRadius: number;
}

export class EspressoStreamVisual {
  public group = new THREE.Group();

  private shaderMat: THREE.ShaderMaterial;
  private bottomlessMesh: THREE.Mesh;
  private spoutStreamL: THREE.Mesh;
  private spoutStreamR: THREE.Mesh;

  // Underside wet dark crema film + glistening pre-infusion beads
  private basketFilmMesh: THREE.Mesh;
  private beadMeshes: THREE.Mesh[] = [];
  private beadSeeds: { angle: number; radius: number; delay: number; size: number }[] = [];

  // Realistic thin ballistic channeling micro-jets (3 thin curved arcs)
  private channelJets: THREE.Mesh[] = [];
  private channelJetMat: THREE.MeshStandardMaterial;

  // Animated crema impact ripple ring at cup liquid surface
  private impactRipple: THREE.Mesh;

  private unitHeight = 1.0;

  constructor() {
    this.shaderMat = new THREE.ShaderMaterial({
      vertexShader: ESPRESSO_VERTEX_SHADER,
      fragmentShader: ESPRESSO_FRAGMENT_SHADER,
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
        uFlow: { value: 1.5 },
        uWobble: { value: 0.1 },
        uCoalesce: { value: 1.0 },
        uOffsetX: { value: 0 },
        uOffsetZ: { value: 0 },
        uBlond: { value: 0.2 },
        uTiger: { value: 0.85 },
        uChanneling: { value: 0 },
        uRoastDark: { value: 0.5 },
      },
    });

    // 1. Hyperbolic concave "honey-funnel -> sleek mouse-tail" LatheGeometry!
    // Built from y = 0 (bottom at cup) to y = 1 (top at basket)
    const bottomlessPts: THREE.Vector2[] = [];
    const segs = 36;
    for (let i = 0; i <= segs; i++) {
      const f = i / segs; // 0 = bottom (cup), 1 = top (basket)
      const distFromTop = 1 - f;
      // Exponential surface-tension curve: wide clinging meniscus at basket, rapidly pulling into sleek ~7mm mouse-tail!
      const funnelR = 0.0085 + 0.068 * Math.pow(Math.max(0, 1 - distFromTop * 3.8), 2.7);
      // Slight gentle gravity taper down to cup
      const tailTaper = 1.0 - distFromTop * 0.22;
      const r = Math.max(0.0062, funnelR * tailTaper);
      bottomlessPts.push(new THREE.Vector2(r, f * this.unitHeight));
    }
    const bottomlessGeo = new THREE.LatheGeometry(bottomlessPts, 32);
    this.bottomlessMesh = new THREE.Mesh(bottomlessGeo, this.shaderMat);
    this.bottomlessMesh.visible = false;
    this.group.add(this.bottomlessMesh);

    // 2. Thin sleek twin mouse-tail geometry for Double-Spouted portafilters & Jura dual nozzles
    const spoutPts: THREE.Vector2[] = [];
    for (let i = 0; i <= 24; i++) {
      const f = i / 24;
      const distFromTop = 1 - f;
      const r = 0.0052 + 0.0065 * Math.pow(Math.max(0, 1 - distFromTop * 5.5), 2.2);
      spoutPts.push(new THREE.Vector2(r * (1 - distFromTop * 0.16), f * this.unitHeight));
    }
    const spoutGeo = new THREE.LatheGeometry(spoutPts, 20);
    this.spoutStreamL = new THREE.Mesh(spoutGeo, this.shaderMat);
    this.spoutStreamR = new THREE.Mesh(spoutGeo, this.shaderMat);
    this.spoutStreamL.visible = false;
    this.spoutStreamR.visible = false;
    this.group.add(this.spoutStreamL, this.spoutStreamR);

    // 3. Underside glistening espresso film + 22 pre-infusion beads clinging to the bottomless basket!
    const darkGlossMat = new THREE.MeshStandardMaterial({
      color: 0x261006,
      roughness: 0.14,
      metalness: 0.12,
    });

    this.basketFilmMesh = new THREE.Mesh(new THREE.CircleGeometry(0.112, 22), darkGlossMat);
    this.basketFilmMesh.rotation.x = Math.PI / 2;
    this.basketFilmMesh.visible = false;
    this.group.add(this.basketFilmMesh);

    const beadGeo = new THREE.SphereGeometry(0.011, 8, 6);
    for (let i = 0; i < 22; i++) {
      const ring = i < 12 ? 0.068 + (i % 3) * 0.01 : 0.032 + (i % 2) * 0.012;
      const angle = (i * 2.39996) % (Math.PI * 2);
      const mesh = new THREE.Mesh(beadGeo, darkGlossMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.beadMeshes.push(mesh);
      this.beadSeeds.push({
        angle,
        radius: ring,
        delay: (i % 7) * 0.25,
        size: 0.65 + (i % 4) * 0.22,
      });
    }

    // 4. Realistic thin ballistic channeling squirt arcs (only visible when puck prep is poor!)
    this.channelJetMat = new THREE.MeshStandardMaterial({
      color: 0xa4622b,
      roughness: 0.18,
      metalness: 0.08,
      transparent: true,
      opacity: 0.88,
    });
    for (let i = 0; i < 3; i++) {
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.12, -0.09, 0.04),
        new THREE.Vector3(0.24, -0.34, 0.09)
      );
      const jetGeo = new THREE.TubeGeometry(curve, 14, 0.0028, 6, false);
      const jet = new THREE.Mesh(jetGeo, this.channelJetMat);
      jet.visible = false;
      this.group.add(jet);
      this.channelJets.push(jet);
    }

    // 5. Animated crema impact ripple ring inside cup
    this.impactRipple = new THREE.Mesh(
      new THREE.RingGeometry(0.012, 0.036, 24),
      new THREE.MeshBasicMaterial({
        color: 0xd99e5b,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
      })
    );
    this.impactRipple.rotation.x = -Math.PI / 2;
    this.impactRipple.visible = false;
    this.group.add(this.impactRipple);
  }

  public update(t: number, s: EspressoStreamState): void {
    if (!s.active) {
      this.bottomlessMesh.visible = false;
      this.spoutStreamL.visible = false;
      this.spoutStreamR.visible = false;
      this.basketFilmMesh.visible = false;
      this.impactRipple.visible = false;
      this.beadMeshes.forEach((b) => (b.visible = false));
      this.channelJets.forEach((j) => (j.visible = false));
      return;
    }

    const dropLen = Math.max(0.08, s.topPos.y - s.cupSurfaceY);

    // Flow- & yield-driven extraction progression:
    // - Choked shots (flowRate < 0.08) stay glistening/beading with zero gushing tail!
    // - Long pre-infusion blooms bead gently until pressure builds and flow establishes
    // - Coarser shots coalesce & gush faster
    const flowGate = THREE.MathUtils.clamp((s.flowRate - 0.04) / 0.45, 0, 1);
    const beadPhase = THREE.MathUtils.clamp((s.shotTimeS - 0.9) / 2.6 + s.yieldRatio * 1.4, 0, 1);
    const coalescePhase = THREE.MathUtils.clamp(s.yieldRatio * 4.5 + flowGate * 0.55 - 0.25, 0, 1);
    const streamReach = THREE.MathUtils.clamp(flowGate * 0.85 + s.yieldRatio * 4.2, 0, 1);
    const blondPhase = THREE.MathUtils.clamp((s.yieldRatio - 0.15) * 0.95, 0, 1);
    // Peak tiger-striping happens in the golden middle of the shot (yieldRatio 0.25 -> 0.85)
    const tigerIntensity = Math.sin(THREE.MathUtils.clamp(s.yieldRatio, 0, 1) * Math.PI) * (1 - s.channeling * 0.45);

    this.shaderMat.uniforms.uTime.value = t;
    this.shaderMat.uniforms.uFlow.value = s.flowRate;
    this.shaderMat.uniforms.uBlond.value = blondPhase;
    this.shaderMat.uniforms.uTiger.value = Math.max(0.2, tigerIntensity);
    this.shaderMat.uniforms.uChanneling.value = s.channeling;
    this.shaderMat.uniforms.uRoastDark.value = s.roastDarkness;
    this.shaderMat.uniforms.uWobble.value = s.channeling * 0.9 + Math.max(0, s.flowRate - 2.2) * 0.22;

    // Slight off-center pull when channeling
    const offsetMag = s.channeling > 0.35 ? (s.channeling - 0.35) * 0.042 : 0;
    this.shaderMat.uniforms.uOffsetX.value = offsetMag;
    this.shaderMat.uniforms.uOffsetZ.value = offsetMag * 0.4;

    if (s.isBottomless) {
      this.spoutStreamL.visible = false;
      this.spoutStreamR.visible = false;

      // Wet glistening film covering the exposed basket screen
      this.basketFilmMesh.visible = beadPhase > 0.05;
      this.basketFilmMesh.position.set(s.topPos.x, s.topPos.y + 0.002, s.topPos.z);
      const filmScale = (s.basketRadius / 0.115) * Math.min(1, beadPhase * 1.25);
      this.basketFilmMesh.scale.setScalar(Math.max(0.01, filmScale));

      // Pre-infusion droplets beading around basket & coalescing inward toward center!
      const showBeads = beadPhase > 0.02 && coalescePhase < 0.98;
      for (let i = 0; i < this.beadMeshes.length; i++) {
        const b = this.beadMeshes[i];
        const seed = this.beadSeeds[i];
        if (!showBeads) {
          b.visible = false;
          continue;
        }
        const localAppear = THREE.MathUtils.clamp((beadPhase * 2.2) - seed.delay * 0.45, 0, 1);
        b.visible = localAppear > 0.05;
        // Beads migrate inward toward the center honey cone as flow establishes
        const pullIn = 1.0 - coalescePhase * 0.82;
        const r = seed.radius * (s.basketRadius / 0.125) * pullIn;
        const sagY = Math.sin(localAppear * Math.PI * 0.5) * (0.012 + coalescePhase * 0.024);
        b.position.set(
          s.topPos.x + Math.cos(seed.angle) * r,
          s.topPos.y - sagY,
          s.topPos.z + Math.sin(seed.angle) * r
        );
        const sc = seed.size * localAppear * (1.0 - coalescePhase * 0.45);
        b.scale.set(sc, sc * (1.2 + coalescePhase * 0.9), sc);
      }

      // Main curved hyperbolic bottomless cone + sleek mouse-tail!
      if (streamReach > 0.04 && s.flowRate > 0.08) {
        this.bottomlessMesh.visible = true;
        const curLen = dropLen * streamReach;
        this.bottomlessMesh.scale.y = curLen;
        const widthScale = THREE.MathUtils.clamp(0.75 + s.flowRate * 0.17, 0.72, 1.38);
        this.bottomlessMesh.scale.x = widthScale * (s.basketRadius / 0.125);
        this.bottomlessMesh.scale.z = widthScale * (s.basketRadius / 0.125);
        this.bottomlessMesh.position.set(s.topPos.x, s.topPos.y - curLen, s.topPos.z);
      } else {
        this.bottomlessMesh.visible = false;
      }

      // Realistic thin curved channeling squirt jets (ONLY when puck prep is poor > 0.42!)
      const showJets = streamReach > 0.3 && s.channeling > 0.42 && s.flowRate > 0.3;
      for (let i = 0; i < this.channelJets.length; i++) {
        const jet = this.channelJets[i];
        const activeJet = showJets && (i === 0 || s.channeling > 0.58 || (i === 2 && s.channeling > 0.72));
        jet.visible = activeJet;
        if (activeJet) {
          const baseAngle = i * 2.15 + Math.sin(t * 2.4 + i) * 0.18;
          const rStart = s.basketRadius * 0.52;
          jet.position.set(
            s.topPos.x + Math.cos(baseAngle) * rStart,
            s.topPos.y - 0.005,
            s.topPos.z + Math.sin(baseAngle) * rStart
          );
          jet.rotation.y = baseAngle + Math.sin(t * 9.0 + i * 3.0) * 0.12;
          // Pulsing squirt burst
          const burst = 0.55 + 0.45 * Math.sin(t * (11.0 + i * 3.5) + i * 1.7);
          const jetScale = (0.6 + s.channeling * 0.65) * burst;
          jet.scale.set(jetScale, Math.min(1.1, dropLen / 0.36), jetScale);
        }
      }
    } else {
      // Double-Spouted Portafilter / Jura E8 / Nespresso sleek twin (or single) mouse-tail streams!
      this.bottomlessMesh.visible = false;
      this.basketFilmMesh.visible = false;
      this.beadMeshes.forEach((b) => (b.visible = false));
      this.channelJets.forEach((j) => (j.visible = false));

      if (streamReach > 0.04 && s.flowRate > 0.08) {
        const curLen = dropLen * streamReach;
        const wScale = THREE.MathUtils.clamp(0.8 + s.flowRate * 0.16, 0.75, 1.32);

        if (s.isDualSpout) {
          const spread = 0.046;
          this.spoutStreamL.visible = true;
          this.spoutStreamR.visible = true;

          this.spoutStreamL.scale.set(wScale, curLen, wScale);
          this.spoutStreamL.position.set(s.topPos.x - spread, s.topPos.y - curLen, s.topPos.z);

          this.spoutStreamR.scale.set(wScale, curLen, wScale);
          this.spoutStreamR.position.set(s.topPos.x + spread, s.topPos.y - curLen, s.topPos.z);
        } else {
          // Single capsule nozzle (Nespresso)
          this.spoutStreamL.visible = true;
          this.spoutStreamR.visible = false;
          this.spoutStreamL.scale.set(wScale * 1.15, curLen, wScale * 1.15);
          this.spoutStreamL.position.set(s.topPos.x, s.topPos.y - curLen, s.topPos.z);
        }
      } else {
        this.spoutStreamL.visible = false;
        this.spoutStreamR.visible = false;
      }
    }

    // Impact crema ripple ring right where the liquid hits the rising espresso surface
    if (streamReach > 0.92 && s.flowRate > 0.12) {
      this.impactRipple.visible = true;
      const pulse = (t * 2.2) % 1;
      const rScale = 0.55 + pulse * 1.45;
      this.impactRipple.scale.set(rScale, rScale, 1);
      this.impactRipple.position.set(s.topPos.x, s.cupSurfaceY + 0.004, s.topPos.z);
      (this.impactRipple.material as THREE.MeshBasicMaterial).opacity = (1 - pulse) * 0.52;
    } else {
      this.impactRipple.visible = false;
    }
  }

  public dispose(): void {
    this.shaderMat.dispose();
    this.channelJetMat.dispose();
  }
}
