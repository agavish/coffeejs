import { BoilerType, ControlStyle, PumpType } from '../data/machines';

export type SteamAudioZone = 'off' | 'purge' | 'stretch' | 'vortex' | 'screech' | 'high';
export type SwitchSoundStyle = 'tactile' | 'rocker' | 'e61-lever' | 'paddle' | 'beep' | 'capsule' | 'dial';
export type GrinderAcousticStyle = 'niche' | 'df64' | 'eureka' | 'conical' | 'hand';

/**
 * Zero-download procedural Web Audio synthesizer modeled on real espresso hardware acoustics:
 * - Machine-specific switch clicks (micro-switch, heavy Gaggia rocker clack, E61 cam clunk, Jura beep, Nespresso lever snap)
 * - Grinder-specific burr acoustics (Niche low-RPM rumble, DF64 flat-burr whine, Eureka Silent hum, hand crank crunch)
 * - Authentic pump profiles (Breville low-bar pre-infusion thump -> 60Hz buzz, quiet 45dB rotary hum, Jura P.E.P. pulse, Nespresso 19-bar buzz, Flair silence)
 * - Iconic 3-way solenoid / E61 exhaust depressurization whoosh ("PSSHHT!") at shot stop
 * - Boiler-accurate steam (Breville/Dedica pulsing thermocoil thump vs smooth dry dual-boiler steam) + real barista audio zones (paper-tear stretch, smooth vortex, buried screech)
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  private grinderNodes: {
    noise: AudioBufferSourceNode;
    osc: OscillatorNode;
    subOsc: OscillatorNode;
    gain: GainNode;
    filter: BiquadFilterNode;
    lfo?: OscillatorNode;
    crackleInterval?: number;
  } | null = null;

  private pumpNodes: {
    osc: OscillatorNode;
    subOsc: OscillatorNode;
    dripNoise: AudioBufferSourceNode;
    gain: GainNode;
    dripGain: GainNode;
    filter: BiquadFilterNode;
    baseGain: number;
    pumpType: PumpType;
    controlStyle: ControlStyle;
  } | null = null;

  private steamNodes: {
    noise: AudioBufferSourceNode;
    screechOsc: OscillatorNode;
    bandFilter: BiquadFilterNode;
    mainGain: GainNode;
    screechGain: GainNode;
    thumpInterval?: number;
    stretchTimer: number;
    currentZone: SteamAudioZone;
  } | null = null;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.76, this.ctx.currentTime, 0.03);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public unlock(): void {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -13;
        comp.knee.value = 16;
        comp.ratio.value = 6;
        comp.attack.value = 0.004;
        comp.release.value = 0.14;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.76;
        this.masterGain.connect(comp);
        comp.connect(this.ctx.destination);

        const sr = this.ctx.sampleRate;
        const len = sr * 3;
        this.noiseBuffer = this.ctx.createBuffer(1, len, sr);
        const data = this.noiseBuffer.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < len; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.997 * b0 + white * 0.029;
          b1 = 0.985 * b1 + white * 0.032;
          b2 = 0.950 * b2 + white * 0.048;
          data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch {
      // Ignore strict mobile autoplay / AudioContext restrictions without breaking app UI
    }
  }

  private ready(): boolean {
    this.unlock();
    return !!(this.ctx && this.masterGain && this.noiseBuffer && !this.muted);
  }

  public playClick(pitch = 680): void {
    this.playSwitchSound('tactile', pitch);
  }

  /** Machine-authentic mechanical click / clack / clunk / beep */
  public playSwitchSound(style: SwitchSoundStyle, pitch = 680): void {
    if (!this.ready() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    if (style === 'beep') {
      // Jura Swiss soft capacitive tone
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.1);
      return;
    }

    if (style === 'rocker') {
      // Heavy Gaggia Classic snap-action rocker CLACK (two-part spring snap)
      [0, 0.028].forEach((offset, i) => {
        if (!this.ctx || !this.masterGain) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = i === 0 ? 'square' : 'triangle';
        osc.frequency.setValueAtTime(i === 0 ? 480 : 210, now + offset);
        osc.frequency.exponentialRampToValueAtTime(i === 0 ? 160 : 72, now + offset + 0.04);
        g.gain.setValueAtTime(i === 0 ? 0.24 : 0.34, now + offset);
        g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.055);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(now + offset);
        osc.stop(now + offset + 0.06);
      });
      return;
    }

    if (style === 'e61-lever') {
      // Heavy brass E61 cam lever mechanical clunk
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.085);
      g.gain.setValueAtTime(0.32, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.11);
      return;
    }

    if (style === 'capsule') {
      // Nespresso aluminum foil pierce crunch + lever latch snap
      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2400;
        bp.Q.value = 2.5;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.18, now);
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(this.masterGain);
        src.start(now, 0.3, 0.08);
      }
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now + 0.04);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.11);
      g.gain.setValueAtTime(0.28, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + 0.04);
      osc.stop(now + 0.13);
      return;
    }

    if (style === 'paddle') {
      // La Marzocco Linea Micra crisp magnetic micro-switch tick
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1320, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.022);
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.026);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.03);
      return;
    }

    // Default crisp tactile micro-switch / dial detent
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.42, now + 0.032);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.042);
  }

  public playDialDetent(stepNormalized = 0.5): void {
    this.playSwitchSound('dial', 420 + stepNormalized * 340);
  }

  /** Iconic 3-way solenoid / E61 lower exhaust dump "PSSHHT!" at the end of a shot */
  public playSolenoidRelease(isE61 = false): void {
    if (!this.ready() || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dur = isE61 ? 0.46 : 0.28;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isE61 ? 2600 : 3100, now);
    bp.frequency.exponentialRampToValueAtTime(isE61 ? 900 : 1200, now + dur);
    bp.Q.value = 1.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(isE61 ? 0.28 : 0.22, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 1.5, dur + 0.04);

    // Subtle solenoid relay click at start
    this.playSwitchSound('paddle');
  }

  /** Jura E8 motorized brew-group compression / puck-eject servo whir */
  public playBrewUnitServo(durationS = 1.1): void {
    if (!this.ready() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.linearRampToValueAtTime(245, now + durationS * 0.5);
    osc.frequency.linearRampToValueAtTime(165, now + durationS);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 460;

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.1, now + 0.08);
    g.gain.setValueAtTime(0.1, now + durationS - 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, now + durationS);

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + durationS + 0.02);
  }

  public playWdtTick(): void {
    if (!this.ready() || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2600 + Math.random() * 1400;
    filter.Q.value = 5;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.055, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 2, 0.05);
  }

  public playTampThunk(): void {
    if (!this.ready() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
    this.playClick(950);
  }

  public playPortafilterLock(): void {
    if (!this.ready() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [0, 0.11].forEach((offset, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(idx === 0 ? 310 : 140, now + offset);
      osc.frequency.exponentialRampToValueAtTime(idx === 0 ? 190 : 58, now + offset + 0.09);
      g.gain.setValueAtTime(idx === 0 ? 0.18 : 0.36, now + offset);
      g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.11);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.12);
    });
  }

  public playBellowsPuff(): void {
    if (!this.ready() || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(820, now);
    filter.frequency.exponentialRampToValueAtTime(210, now + 0.16);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random(), 0.2);
  }

  /** Realistic grinder burr acoustics tailored to Niche, DF64, Eureka Silent, Conical, or Hand Crank */
  public startGrinder(finenessNormalized = 0.5, style: GrinderAcousticStyle = 'conical'): void {
    if (!this.ready() || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    this.stopGrinder();
    const now = this.ctx.currentTime;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';

    const osc = this.ctx.createOscillator();
    const subOsc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    const gain = this.ctx.createGain();

    let targetVol = 0.26;
    if (style === 'niche') {
      // Low 330 RPM deep warm conical rumble
      filter.frequency.value = 520 + (1 - finenessNormalized) * 260;
      filter.Q.value = 1.9;
      osc.type = 'triangle';
      osc.frequency.value = 92;
      subOsc.type = 'sine';
      subOsc.frequency.value = 46;
      oscGain.gain.value = 0.12;
      targetVol = 0.22;
    } else if (style === 'df64') {
      // High 1400 RPM 64mm flat-burr crisp energetic whine
      filter.frequency.value = 1050 + (1 - finenessNormalized) * 620;
      filter.Q.value = 2.4;
      osc.type = 'sawtooth';
      osc.frequency.value = 215 + (1 - finenessNormalized) * 50;
      subOsc.type = 'triangle';
      subOsc.frequency.value = 108;
      oscGain.gain.value = 0.11;
      targetVol = 0.29;
    } else if (style === 'eureka') {
      // Eureka Silent Technology: remarkably damped smooth hum
      filter.frequency.value = 640 + (1 - finenessNormalized) * 280;
      filter.Q.value = 2.0;
      osc.type = 'sine';
      osc.frequency.value = 148;
      subOsc.type = 'triangle';
      subOsc.frequency.value = 74;
      oscGain.gain.value = 0.08;
      targetVol = 0.16;
    } else if (style === 'hand') {
      // Pure rhythmic bean-cracking hand crank (zero motor hum)
      filter.frequency.value = 820;
      filter.Q.value = 1.6;
      osc.type = 'triangle';
      osc.frequency.value = 58;
      subOsc.type = 'sine';
      subOsc.frequency.value = 29;
      oscGain.gain.value = 0.04;
      targetVol = 0.22;
    } else {
      // Classic Breville / Baratza / Fellow conical burr crunch
      filter.frequency.value = 760 + (1 - finenessNormalized) * 480;
      filter.Q.value = 2.1;
      osc.type = 'sawtooth';
      osc.frequency.value = 148 + (1 - finenessNormalized) * 42;
      subOsc.type = 'triangle';
      subOsc.frequency.value = 74;
      oscGain.gain.value = 0.1;
      targetVol = 0.28;
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(targetVol, now + 0.08);

    noise.connect(filter);
    filter.connect(gain);
    osc.connect(oscGain);
    subOsc.connect(oscGain);
    oscGain.connect(gain);
    gain.connect(this.masterGain);

    let lfo: OscillatorNode | undefined;
    if (style === 'hand') {
      lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.frequency.value = 3.1;
      lfoGain.gain.value = 0.13;
      lfo.connect(lfoGain);
      lfoGain.connect(gain.gain);
      lfo.start(now);
    }

    // Subtle realistic roasted bean-crackle pops while grinding
    const crackleInterval = window.setInterval(() => {
      if (Math.random() < 0.65) this.playBeanCrack();
    }, 95);

    noise.start(now);
    osc.start(now);
    subOsc.start(now);

    this.grinderNodes = { noise, osc, subOsc, gain, filter, lfo, crackleInterval };
  }

  private playBeanCrack(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1600 + Math.random() * 1800;
    bp.Q.value = 4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08 + Math.random() * 0.07, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 2, 0.03);
  }

  public stopGrinder(): void {
    if (!this.grinderNodes || !this.ctx) return;
    const now = this.ctx.currentTime;
    const { noise, osc, subOsc, gain, lfo, crackleInterval } = this.grinderNodes;
    if (crackleInterval !== undefined) window.clearInterval(crackleInterval);
    try {
      gain.gain.setTargetAtTime(0.0001, now, 0.045);
      noise.stop(now + 0.14);
      osc.stop(now + 0.14);
      subOsc.stop(now + 0.14);
      lfo?.stop(now + 0.14);
    } catch {
      // ignore
    }
    this.grinderNodes = null;
  }

  public startPump(pumpType: PumpType, controlStyle: ControlStyle = 'breville-express'): void {
    if (!this.ready() || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    this.stopPump();
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const subOsc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);

    let baseGain = 0.16;
    if (pumpType === 'rotary') {
      // 45dB commercial whisper rotary vane hum (Bianca / Linea Micra)
      osc.type = 'sine';
      osc.frequency.value = 98;
      subOsc.type = 'triangle';
      subOsc.frequency.value = 196;
      filter.frequency.value = 210;
      baseGain = 0.068;
    } else if (pumpType === 'manual') {
      // Flair 58: virtually silent manual hydraulic flow
      osc.type = 'sine';
      osc.frequency.value = 55;
      subOsc.type = 'sine';
      subOsc.frequency.value = 110;
      filter.frequency.value = 130;
      baseGain = 0.012;
    } else if (controlStyle === 'nespresso-essenza') {
      // Nespresso compact 19-bar high-pitched vibration hum
      osc.type = 'sawtooth';
      osc.frequency.value = 120;
      subOsc.type = 'square';
      subOsc.frequency.value = 240;
      filter.frequency.value = 460;
      baseGain = 0.14;
    } else {
      // Classic 60Hz Ulka vibratory pump (Breville / Gaggia / Profitec / Dedica / Jura)
      osc.type = 'sawtooth';
      osc.frequency.value = 60;
      subOsc.type = 'square';
      subOsc.frequency.value = 120;
      filter.frequency.value = 270;
      baseGain = 0.16;
    }

    gain.gain.linearRampToValueAtTime(baseGain, now + 0.1);

    const dripNoise = this.ctx.createBufferSource();
    dripNoise.buffer = this.noiseBuffer;
    dripNoise.loop = true;
    const dripFilter = this.ctx.createBiquadFilter();
    dripFilter.type = 'bandpass';
    dripFilter.frequency.value = 1350;
    dripFilter.Q.value = 2.8;
    const dripGain = this.ctx.createGain();
    dripGain.gain.value = 0.001;

    osc.connect(filter);
    subOsc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    dripNoise.connect(dripFilter);
    dripFilter.connect(dripGain);
    dripGain.connect(this.masterGain);

    osc.start(now);
    subOsc.start(now);
    dripNoise.start(now);

    this.pumpNodes = { osc, subOsc, dripNoise, gain, dripGain, filter, baseGain, pumpType, controlStyle };
  }

  public updatePump(pressureBar: number, flowMlPerSec: number, isPreInfusion = false, pepPulseGain = 1.0): void {
    if (!this.pumpNodes || !this.ctx) return;
    const now = this.ctx.currentTime;
    const pNorm = Math.max(0, Math.min(1, pressureBar / 10));

    // Authentic Breville low-bar pre-infusion sounds softer & deeper before full 9-bar ramp!
    const preMul = isPreInfusion ? 0.52 : 1.0;
    this.pumpNodes.gain.gain.setTargetAtTime(this.pumpNodes.baseGain * preMul * pepPulseGain, now, 0.05);

    // Under load at 9 bar, vibratory pumps subtly deepen/dampen in timbre
    const baseCut = this.pumpNodes.controlStyle === 'nespresso-essenza' ? 380 : 185;
    this.pumpNodes.filter.frequency.setTargetAtTime(baseCut + (1 - pNorm) * 145, now, 0.07);

    const dripLevel = Math.min(0.11, flowMlPerSec * 0.032);
    this.pumpNodes.dripGain.gain.setTargetAtTime(dripLevel, now, 0.07);
  }

  public stopPump(withSolenoid = false, isE61 = false): void {
    if (!this.pumpNodes || !this.ctx) return;
    const now = this.ctx.currentTime;
    const { osc, subOsc, dripNoise, gain, dripGain } = this.pumpNodes;
    try {
      gain.gain.setTargetAtTime(0.0001, now, 0.035);
      dripGain.gain.setTargetAtTime(0.0001, now, 0.035);
      osc.stop(now + 0.12);
      subOsc.stop(now + 0.12);
      dripNoise.stop(now + 0.12);
    } catch {
      // ignore
    }
    this.pumpNodes = null;
    if (withSolenoid) {
      this.playSolenoidRelease(isE61);
    }
  }

  /** Boiler-accurate steaming: thermocoils/thermojets pulse (thump-thump); true boilers produce continuous dry steam! */
  public startSteam(boilerType: BoilerType = 'thermocoil'): void {
    if (!this.ready() || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    this.stopSteam();
    const now = this.ctx.currentTime;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;

    const bandFilter = this.ctx.createBiquadFilter();
    bandFilter.type = 'bandpass';
    bandFilter.frequency.value = 1800;
    bandFilter.Q.value = 1.2;

    const mainGain = this.ctx.createGain();
    mainGain.gain.setValueAtTime(0.0001, now);
    mainGain.gain.linearRampToValueAtTime(0.24, now + 0.08);

    const screechOsc = this.ctx.createOscillator();
    screechOsc.type = 'sawtooth';
    screechOsc.frequency.value = 1950;
    const screechFilter = this.ctx.createBiquadFilter();
    screechFilter.type = 'bandpass';
    screechFilter.frequency.value = 2100;
    screechFilter.Q.value = 6;
    const screechGain = this.ctx.createGain();
    screechGain.gain.value = 0.0001;

    noise.connect(bandFilter);
    bandFilter.connect(mainGain);
    mainGain.connect(this.masterGain);

    screechOsc.connect(screechFilter);
    screechFilter.connect(screechGain);
    screechGain.connect(this.masterGain);

    noise.start(now);
    screechOsc.start(now);

    // Authentic Breville / Dedica thermocoil pulsing water-injection thump (~1.6 Hz) during steam!
    let thumpInterval: number | undefined;
    if (boilerType === 'thermocoil' || boilerType === 'thermojet') {
      thumpInterval = window.setInterval(() => this.playThermocoilThump(), 620);
    }

    this.steamNodes = {
      noise,
      screechOsc,
      bandFilter,
      mainGain,
      screechGain,
      thumpInterval,
      stretchTimer: 0,
      currentZone: 'purge',
    };
  }

  private playThermocoilThump(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.075);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public updateSteam(zone: SteamAudioZone, tempC: number, dt: number): void {
    if (!this.steamNodes || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const tempNorm = Math.max(0, Math.min(1, (tempC - 4) / 65));
    this.steamNodes.currentZone = zone;

    if (zone === 'purge') {
      this.steamNodes.bandFilter.frequency.setTargetAtTime(2800, now, 0.06);
      this.steamNodes.bandFilter.Q.setTargetAtTime(0.8, now, 0.06);
      this.steamNodes.mainGain.gain.setTargetAtTime(0.25, now, 0.05);
      this.steamNodes.screechGain.gain.setTargetAtTime(0.0001, now, 0.05);
    } else if (zone === 'high') {
      this.steamNodes.bandFilter.frequency.setTargetAtTime(3400, now, 0.06);
      this.steamNodes.bandFilter.Q.setTargetAtTime(0.7, now, 0.06);
      this.steamNodes.mainGain.gain.setTargetAtTime(0.32, now, 0.05);
      this.steamNodes.screechGain.gain.setTargetAtTime(0.0001, now, 0.05);
    } else if (zone === 'stretch') {
      this.steamNodes.bandFilter.frequency.setTargetAtTime(950 + tempNorm * 450, now, 0.08);
      this.steamNodes.bandFilter.Q.setTargetAtTime(1.5, now, 0.08);
      this.steamNodes.mainGain.gain.setTargetAtTime(0.18, now, 0.06);
      this.steamNodes.screechGain.gain.setTargetAtTime(0.0001, now, 0.05);

      this.steamNodes.stretchTimer += dt;
      if (this.steamNodes.stretchTimer > 0.16 + Math.random() * 0.12) {
        this.steamNodes.stretchTimer = 0;
        this.playPaperTearKiss();
      }
    } else if (zone === 'vortex') {
      this.steamNodes.bandFilter.frequency.setTargetAtTime(420 + tempNorm * 460, now, 0.08);
      this.steamNodes.bandFilter.Q.setTargetAtTime(2.0, now, 0.08);
      this.steamNodes.mainGain.gain.setTargetAtTime(0.17, now, 0.06);
      this.steamNodes.screechGain.gain.setTargetAtTime(0.0001, now, 0.05);
    } else if (zone === 'screech') {
      this.steamNodes.bandFilter.frequency.setTargetAtTime(1250 + tempNorm * 500, now, 0.05);
      this.steamNodes.mainGain.gain.setTargetAtTime(0.22, now, 0.05);
      this.steamNodes.screechOsc.frequency.setTargetAtTime(1750 + tempNorm * 520, now, 0.05);
      this.steamNodes.screechGain.gain.setTargetAtTime(0.09, now, 0.05);
    }
  }

  private playPaperTearKiss(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3200;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.17, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 2, 0.08);
  }

  public stopSteam(): void {
    if (!this.steamNodes || !this.ctx) return;
    const now = this.ctx.currentTime;
    const { noise, screechOsc, mainGain, screechGain, thumpInterval } = this.steamNodes;
    if (thumpInterval !== undefined) window.clearInterval(thumpInterval);
    try {
      mainGain.gain.setTargetAtTime(0.0001, now, 0.04);
      screechGain.gain.setTargetAtTime(0.0001, now, 0.04);
      noise.stop(now + 0.14);
      screechOsc.stop(now + 0.14);
    } catch {
      // ignore
    }
    this.steamNodes = null;
  }

  public playPourAndClink(): void {
    if (!this.ready() || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(650, now);
    bp.frequency.linearRampToValueAtTime(1150, now + 0.75);
    bp.Q.value = 3;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, 0.2, 0.9);

    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const ng = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = now + 0.6 + i * 0.09;
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(0.11, t + 0.02);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(ng);
      ng.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.6);
    });
  }

  public playCueBeep(high = false): void {
    if (!this.ready() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = high ? 880 : 620;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.13, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public stopAll(): void {
    this.stopGrinder();
    this.stopPump(false);
    this.stopSteam();
  }
}
