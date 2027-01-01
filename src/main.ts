import './styles/main.css';
import { GrinderAcousticStyle, SoundEngine, SteamAudioZone, SwitchSoundStyle } from './audio/SoundEngine';
import { DEFAULT_DRINK_ID, DRINKS, DrinkSpec, ROAST_PROFILES, RoastLevel, getDrinkById } from './data/drinks';
import { DEFAULT_GRINDER_ID, GRINDERS, GrinderSpec, getGrinderById } from './data/grinders';
import { DEFAULT_MACHINE_ID, MACHINES, MachineSpec, getMachineById } from './data/machines';
import {
  ShotEvaluation,
  SimulationResult,
  SuggestedAction,
  TASTE_SYMPTOMS,
  TargetRecipe,
  computeGrindError,
  computeTargetRecipe,
  evaluateShot,
} from './data/physics';
import { CameraStage, CoffeeBarScene, PortafilterStyle } from './scene/CoffeeBarScene';
import { TelemetryChart } from './ui/TelemetryChart';

type StepId = 'grind' | 'prep' | 'pull' | 'steam' | 'serve';

interface StepDef {
  id: StepId;
  label: string;
}

class CoffeeCoachApp {
  private sound = new SoundEngine();
  private scene!: CoffeeBarScene;

  // Defaults: Breville Barista Express + Built-In Burr + Espresso + Medium Roast
  private machine: MachineSpec = getMachineById(DEFAULT_MACHINE_ID);
  private grinder: GrinderSpec = getGrinderById(DEFAULT_GRINDER_ID);
  private drink: DrinkSpec = getDrinkById(DEFAULT_DRINK_ID);
  private roast: RoastLevel = 'medium';
  private recipe!: TargetRecipe;

  // Unified Live Flow State
  private currentStep: StepId = 'grind';
  private completedSteps = new Set<StepId>();
  private modalTab: 'machine' | 'grinder' | 'roast' = 'machine';
  private selectedSymptomId = 'sour';
  private mobileDockExpanded = false;
  private stepAbort = new AbortController();
  private lastModalOpener: HTMLElement | null = null;

  // Real Physical Machine Hardware State
  private powerOn = true;
  private singleBasketMode = false; // 1-Cup vs 2-Cup dose
  private capsuleOpen = false; // Nespresso top lever
  private capsuleLoaded = true;
  private grindSetting = 5;
  private pidTempC = 93;
  private autoStrength = 6; // Jura E8 1-8 beans
  private autoSteamMode = false; // Bambino Plus auto vs manual
  private autoFoamLevel = 2; // Bambino Plus 1-3
  private autoTempLevel = 2; // Bambino Plus 1=55C, 2=60C, 3=65C
  private portafilterStyle: PortafilterStyle = 'bottomless';

  // Live Interactive Physics State (demand-driven loop — 0% CPU when idle!)
  private doseG = 0;
  private isGrinding = false;
  private autoStopGrindAtTarget = false;
  private wdtProgress = 0;
  private wdtAngle = 0;
  private wdtActive = false;
  private tampProgress = 0;
  private isTamping = false;
  private tampDone = false;

  private isPulling = false;
  private isHotWater = false;
  private shotFinished = false;
  private shotTimeS = 0;
  private yieldG = 0;
  private carryoverRemainingG = 0;
  private pressureBar = 0;
  private peakPressureBar = 0;
  private flowRate = 0;
  private flowPaddlePos = 0.88;
  private usedPressureProfile = false;
  private manualPreInfuseHeld = false;
  private manualPreInfuseStartedAt = 0;
  private preInfusionHeldS = 0;
  private juraMilkTimer = 0;
  private juraMilkDone = false;

  private isSteaming = false;
  private steamFinished = false;
  private steamDepth = 0.34;
  private milkTempC = 4;
  private milkStretchS = 0;
  private milkLateStretchS = 0;
  private milkVortexS = 0;
  private milkScreechS = 0;
  private milkSplatterS = 0;
  private steamZone: SteamAudioZone = 'off';

  private pourProgress = 0;
  private pourActive = false;
  private lastEvaluation: ShotEvaluation | null = null;
  private telemetryChart: TelemetryChart | null = null;
  private chartSampleTimer = 0;

  // Demand-driven simulation loop handles
  private simRafId: number | null = null;
  private lastFrameTs = 0;
  private toastTimeout: number | null = null;

  // DOM refs
  private setupSummaryEl = document.getElementById('setup-summary')!;
  private setupBtnShortEl = document.getElementById('setup-btn-short');
  private mobileDrinkLabelEl = document.getElementById('mobile-drink-label');
  private mobileRecipeMiniEl = document.getElementById('mobile-recipe-mini');
  private mobileDrinkToggleBtn = document.getElementById('btn-mobile-drink-toggle');
  private mobileSheetToggleBtn = document.getElementById('btn-mobile-sheet-toggle');
  private mobileExpandLabelEl = document.getElementById('mobile-expand-label');
  private drinkPillsEl = document.getElementById('drink-pills')!;
  private stepRailEl = document.getElementById('step-rail')!;
  private dockBodyEl = document.getElementById('dock-body')!;
  private dockFooterEl = document.getElementById('dock-action-footer')!;
  private practiceDockEl = document.getElementById('practice-dock')!;
  private resetViewBtn = document.getElementById('btn-reset-view')!;
  private hoverTooltipEl = document.getElementById('hover-tooltip')!;
  private actionToastEl = document.getElementById('action-toast')!;
  private setupModalEl = document.getElementById('setup-modal')!;
  private setupModalContentEl = document.getElementById('setup-modal-content')!;
  private modalRecipePreviewEl = document.getElementById('modal-recipe-preview')!;
  private coachModalEl = document.getElementById('coach-modal')!;
  private coachModalContentEl = document.getElementById('coach-modal-content')!;

  private teleWeightWrap = document.getElementById('tele-weight-wrap')!;
  private telePressureWrap = document.getElementById('tele-pressure-wrap')!;
  private teleWeightEl = document.getElementById('tele-weight')!;
  private teleTimeEl = document.getElementById('tele-time')!;
  private telePressureEl = document.getElementById('tele-pressure')!;
  private teleTempEl = document.getElementById('tele-temp')!;

  constructor() {
    this.recalcRecipe(true);

    const canvasWrap = document.getElementById('canvas-wrap')!;
    this.scene = new CoffeeBarScene(
      canvasWrap,
      this.machine,
      this.grinder,
      this.drink,
      (action) => this.handleMachineControl(action),
      (moved) => this.resetViewBtn.classList.toggle('highlight', moved),
      (label, x, y) => this.updateHoverTooltip(label, x, y)
    );

    this.bindGlobalUI();
    this.updateHeaderSummary();
    this.renderDrinkBar();
    this.goToStep(this.getStepsForSetup()[0].id, false);
    this.updateTelemetryStrip();
    this.syncScene();
  }

  private isNarrowMobile(): boolean {
    return window.innerWidth < 680;
  }

  private setMobileDockExpanded(expanded: boolean): void {
    this.mobileDockExpanded = expanded;
    this.practiceDockEl.classList.toggle('mobile-expanded', expanded);
    document.body.classList.toggle('mobile-dock-expanded', expanded);
    this.mobileSheetToggleBtn?.setAttribute('aria-expanded', String(expanded));
    this.mobileDrinkToggleBtn?.setAttribute('aria-expanded', String(expanded));
    if (this.mobileExpandLabelEl) {
      this.mobileExpandLabelEl.textContent = expanded ? '▾ Less' : '▲ More';
    }
    if (expanded && this.telemetryChart) {
      requestAnimationFrame(() => {
        this.telemetryChart?.resize();
        this.telemetryChart?.render();
      });
    }
  }

  private collapseMobileDockIfNeeded(): void {
    if (this.mobileDockExpanded && this.isNarrowMobile()) {
      this.setMobileDockExpanded(false);
    }
  }

  private updateMobileSheetSummary(): void {
    if (this.mobileDrinkLabelEl) {
      this.mobileDrinkLabelEl.textContent = this.drink.shortName;
    }
    if (this.mobileRecipeMiniEl && this.recipe) {
      this.mobileRecipeMiniEl.textContent =
        this.machine.portafilterMm > 0
          ? `${this.recipe.doseG}g→${this.recipe.yieldG}${this.recipe.unitLabel}`
          : `${this.recipe.yieldG}${this.recipe.unitLabel}`;
    }
  }

  private renderMachineTip(title: string, body: string): string {
    const isDesktop = window.innerWidth >= 680;
    return `
      <details class="machine-callout-details mobile-detail-only" ${isDesktop ? 'open' : ''}>
        <summary>${title}</summary>
        <p>${body}</p>
      </details>
    `;
  }

  private updateHoverTooltip(label: string | null, x: number, y: number): void {
    if (!label) {
      this.hoverTooltipEl.classList.add('hidden');
      return;
    }
    this.hoverTooltipEl.textContent = label;
    this.hoverTooltipEl.style.left = `${x}px`;
    this.hoverTooltipEl.style.top = `${y}px`;
    this.hoverTooltipEl.classList.remove('hidden');
  }

  private showToast(msg: string): void {
    this.actionToastEl.textContent = msg;
    this.actionToastEl.classList.remove('hidden');
    if (this.toastTimeout !== null) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      this.actionToastEl.classList.add('hidden');
    }, 2200);
  }

  private isSimActive(): boolean {
    return (
      this.isGrinding ||
      this.isTamping ||
      this.isPulling ||
      this.carryoverRemainingG > 0.04 ||
      this.isHotWater ||
      this.isSteaming ||
      this.pourActive
    );
  }

  /** Starts physics loop ONLY while an operation is actively running (0% CPU when idle!) */
  private ensureSimLoop(): void {
    if (this.simRafId !== null || !this.isSimActive()) return;
    this.lastFrameTs = performance.now();
    this.simRafId = requestAnimationFrame(this.simTick);
  }

  private getSwitchStyle(): SwitchSoundStyle {
    switch (this.machine.controlStyle) {
      case 'gaggia-rockers':
        return 'rocker';
      case 'e61-paddle':
        return 'e61-lever';
      case 'linea-paddle':
        return 'paddle';
      case 'jura-e8':
        return 'beep';
      case 'nespresso-essenza':
        return 'capsule';
      default:
        return 'tactile';
    }
  }

  private getGrinderAcousticStyle(): GrinderAcousticStyle {
    switch (this.grinder.visual.style) {
      case 'niche':
        return 'niche';
      case 'df64':
        return 'df64';
      case 'eureka':
        return 'eureka';
      case 'hand':
        return 'hand';
      default:
        return 'conical';
    }
  }

  private has3WaySolenoid(): boolean {
    const s = this.machine.controlStyle;
    return (
      s === 'breville-express' ||
      s === 'breville-bambino' ||
      s === 'gaggia-rockers' ||
      s === 'profitec-pid' ||
      s === 'e61-paddle' ||
      s === 'linea-paddle'
    );
  }

  private getStepsForSetup(): StepDef[] {
    const cap = this.machine.capabilities;
    const steps: StepDef[] = [];
    let num = 1;

    if (cap.canAdjustGrind) steps.push({ id: 'grind', label: `${num++}. Grind` });
    if (cap.requiresPuckPrep) steps.push({ id: 'prep', label: `${num++}. Prep` });

    steps.push({
      id: 'pull',
      label: cap.automation === 'super-auto' || cap.automation === 'capsule' ? `${num++}. Brew` : `${num++}. Pull`,
    });

    if (cap.hasManualSteam) {
      steps.push({ id: 'steam', label: `${num++}. Steam` });
    }

    steps.push({ id: 'serve', label: `${num}. Serve` });
    return steps;
  }

  private ensureSupportedDrink(): void {
    const supported = this.machine.capabilities.supportedDrinks;
    if (!supported.includes(this.drink.id)) {
      this.drink = getDrinkById(supported[0] ?? DEFAULT_DRINK_ID);
    }
  }

  private recalcRecipe(resetDial = false): void {
    this.ensureSupportedDrink();
    const base = computeTargetRecipe(this.machine, this.grinder, this.drink, this.roast, this.autoStrength);
    if (this.singleBasketMode && this.machine.portafilterMm > 0) {
      const sDose = Math.round(base.doseG * 0.52);
      this.recipe = { ...base, doseG: sDose, yieldG: Math.round(sDose * base.ratio) };
    } else {
      this.recipe = base;
    }
    this.pidTempC = this.recipe.tempC;
    if (resetDial) {
      this.grindSetting = this.recipe.idealGrindSetting;
    }
    this.autoSteamMode = this.machine.capabilities.hasAutoSteam && !this.machine.capabilities.hasManualSteam;
    this.updateMobileSheetSummary();
  }

  private resetSessionState(): void {
    this.sound.stopAll();
    this.completedSteps.clear();
    this.powerOn = true;
    this.capsuleOpen = false;
    this.capsuleLoaded = true;
    this.doseG = this.machine.capabilities.canAdjustGrind ? 0 : this.recipe.doseG;
    this.isGrinding = false;
    this.autoStopGrindAtTarget = false;
    this.wdtProgress = this.machine.capabilities.requiresPuckPrep ? 0 : 1;
    this.wdtActive = false;
    this.tampProgress = this.machine.capabilities.requiresPuckPrep ? 0 : 1;
    this.isTamping = false;
    this.tampDone = !this.machine.capabilities.requiresPuckPrep;
    this.isPulling = false;
    this.isHotWater = false;
    this.shotFinished = false;
    this.shotTimeS = 0;
    this.yieldG = 0;
    this.carryoverRemainingG = 0;
    this.pressureBar = 0;
    this.peakPressureBar = 0;
    this.flowRate = 0;
    this.flowPaddlePos = 0.88;
    this.usedPressureProfile = false;
    this.manualPreInfuseHeld = false;
    this.preInfusionHeldS = 0;
    this.juraMilkTimer = 0;
    this.juraMilkDone = false;
    this.isSteaming = false;
    this.steamFinished = false;
    this.steamDepth = 0.34;
    this.milkTempC = 4;
    this.milkStretchS = 0;
    this.milkLateStretchS = 0;
    this.milkVortexS = 0;
    this.milkScreechS = 0;
    this.milkSplatterS = 0;
    this.steamZone = 'off';
    this.pourProgress = 0;
    this.pourActive = false;
    this.lastEvaluation = null;
    this.scene?.setDrink(this.drink, this.roast);
    this.updateTelemetryStrip();
    this.syncScene();
  }

  private closeAllModals(): void {
    const wasOpen = !this.setupModalEl.classList.contains('hidden') || !this.coachModalEl.classList.contains('hidden');
    this.setupModalEl.classList.add('hidden');
    this.coachModalEl.classList.add('hidden');
    if (wasOpen && this.lastModalOpener) {
      this.lastModalOpener.focus();
      this.lastModalOpener = null;
    }
  }

  private bindGlobalUI(): void {
    this.resetViewBtn.addEventListener('click', () => {
      this.sound.playClick(640);
      this.scene.resetView();
    });

    const toggleMobileSheet = () => {
      this.sound.playClick(600);
      this.setMobileDockExpanded(!this.mobileDockExpanded);
    };
    this.mobileSheetToggleBtn?.addEventListener('click', toggleMobileSheet);
    this.mobileDrinkToggleBtn?.addEventListener('click', toggleMobileSheet);

    const toggleDockBtn = document.getElementById('btn-toggle-dock');
    toggleDockBtn?.addEventListener('click', toggleMobileSheet);

    // Tapping on the 3D canvas above an expanded mobile sheet collapses it cleanly back to Compact mode
    document.getElementById('canvas-wrap')?.addEventListener(
      'pointerdown',
      () => {
        this.collapseMobileDockIfNeeded();
      },
      { passive: true }
    );

    // Keep --mobile-dock-h synced to actual dock height so ↺ Reset sits cleanly above the dock
    const syncDockHeightVar = () => {
      const h = Math.round(this.practiceDockEl.getBoundingClientRect().height);
      if (h > 0) {
        document.documentElement.style.setProperty('--mobile-dock-h', `${h}px`);
      }
    };
    if (typeof ResizeObserver !== 'undefined') {
      const dockObserver = new ResizeObserver(syncDockHeightVar);
      dockObserver.observe(this.practiceDockEl);
    }
    syncDockHeightVar();

    document.getElementById('btn-drinks-more')?.addEventListener('click', () => {
      this.sound.playClick(680);
      const maxScroll = this.drinkPillsEl.scrollWidth - this.drinkPillsEl.clientWidth;
      if (this.drinkPillsEl.scrollLeft >= maxScroll - 8) {
        this.drinkPillsEl.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        this.drinkPillsEl.scrollBy({ left: 150, behavior: 'smooth' });
      }
    });

    const setupBtn = document.getElementById('btn-setup')!;
    setupBtn.addEventListener('click', () => {
      this.sound.playClick(680);
      this.lastModalOpener = setupBtn;
      this.openSetupModal();
    });

    document.getElementById('btn-close-setup')!.addEventListener('click', () => {
      this.sound.playClick(540);
      this.closeAllModals();
    });

    document.getElementById('btn-apply-setup')!.addEventListener('click', () => {
      this.sound.playClick(760);
      this.closeAllModals();
      this.resetSessionState();
      this.renderDrinkBar();
      this.goToStep(this.getStepsForSetup()[0].id, false);
      this.scene.resetView();
    });

    document.querySelectorAll<HTMLButtonElement>('.modal-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.sound.playClick(660);
        this.modalTab = tab.dataset.tab as 'machine' | 'grinder' | 'roast';
        document.querySelectorAll('.modal-tab').forEach((t) => t.classList.toggle('active', t === tab));
        this.renderSetupModalContent();
      });
    });

    const coachBtn = document.getElementById('btn-coach')!;
    coachBtn.addEventListener('click', () => {
      this.sound.playClick(680);
      this.lastModalOpener = coachBtn;
      this.openCoachModal();
    });

    document.getElementById('btn-close-coach')!.addEventListener('click', () => {
      this.sound.playClick(540);
      this.closeAllModals();
    });

    const soundBtn = document.getElementById('btn-sound')!;
    soundBtn.addEventListener('click', () => {
      const muted = this.sound.toggleMute();
      document.getElementById('sound-icon')!.textContent = muted ? '🔇' : '🔊';
      soundBtn.setAttribute('aria-pressed', String(!muted));
      if (!muted) this.sound.playClick(760);
      if (this.currentStep === 'steam') this.renderSteamStep();
    });

    this.setupModalEl.addEventListener('click', (e) => {
      if (e.target === this.setupModalEl) this.closeAllModals();
    });
    this.coachModalEl.addEventListener('click', (e) => {
      if (e.target === this.coachModalEl) this.closeAllModals();
    });

    // Global Escape closes open modals (or collapses expanded mobile sheet) & restores keyboard focus!
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const hadModal =
          !this.setupModalEl.classList.contains('hidden') || !this.coachModalEl.classList.contains('hidden');
        this.closeAllModals();
        if (!hadModal) this.collapseMobileDockIfNeeded();
      }
    });
  }

  /**
   * Handles EVERY physical 3D button, rocker, dial, lever, paddle, knob & wand click!
   */
  private handleMachineControl(action: string): void {
    this.sound.unlock();

    if (action === 'power') {
      this.sound.playClick(this.powerOn ? 460 : 780);
      this.powerOn = !this.powerOn;
      if (!this.powerOn) {
        this.sound.stopAll();
        this.isGrinding = false;
        this.isPulling = false;
        this.isHotWater = false;
        this.isSteaming = false;
        this.pressureBar = 0;
        this.flowRate = 0;
        this.steamZone = 'off';
        this.showToast(`${this.machine.shortName} Powered OFF`);
      } else {
        this.sound.playCueBeep(true);
        this.showToast(`${this.machine.shortName} Powered ON — Ready (${this.pidTempC}°C)`);
      }
      this.renderCurrentStep();
      this.updateTelemetryStrip();
      this.syncScene();
      return;
    }

    if (!this.powerOn) {
      this.sound.playClick(340);
      this.showToast(`Turn Power ON first to use ${this.machine.shortName}`);
      return;
    }

    if (action === 'dose-toggle') {
      this.sound.playClick(700);
      this.singleBasketMode = !this.singleBasketMode;
      this.recalcRecipe(false);
      this.doseG = Math.min(this.doseG, this.recipe.doseG);
      this.showToast(this.singleBasketMode ? `Single Basket (${this.recipe.doseG}g in → ${this.recipe.yieldG}g out)` : `Double Basket (${this.recipe.doseG}g in → ${this.recipe.yieldG}g out)`);
      this.renderCurrentStep();
      this.updateTelemetryStrip();
      this.syncScene();
      return;
    }

    if (action === 'bellows') {
      this.sound.playBellowsPuff();
      this.scene.triggerBellowsPuff();
      if (this.doseG < this.recipe.doseG) {
        this.doseG = Math.min(this.recipe.doseG, +(this.doseG + 0.6).toFixed(1));
        this.updateStepLiveDOM();
        this.updateTelemetryStrip();
      }
      this.showToast('Bellows puffed — zero retention!');
      return;
    }

    if (action === 'grind-dial' && this.machine.capabilities.canAdjustGrind) {
      const g = this.grinder;
      const next = this.grindSetting + g.dialStep;
      this.grindSetting = next > g.dialMax ? g.dialMin : +next.toFixed(2);
      const norm = (this.grindSetting - g.dialMin) / Math.max(0.01, g.dialMax - g.dialMin);
      this.sound.playDialDetent(norm);
      this.showToast(`${g.shortName}: ${g.dialUnit} ${this.grindSetting}`);
      if (this.currentStep !== 'grind') this.goToStep('grind', false);
      else this.renderGrindStep();
      this.syncScene();
      return;
    }

    if (action === 'grind-run' && this.machine.capabilities.canAdjustGrind) {
      if (this.currentStep !== 'grind') this.goToStep('grind', false);
      if (this.isGrinding) {
        this.stopGrinding();
      } else {
        if (this.doseG >= this.recipe.doseG) this.doseG = 0;
        this.autoStopGrindAtTarget = true;
        this.startGrinding();
        this.showToast(`Grinding ${this.recipe.doseG}g into portafilter...`);
      }
      return;
    }

    if (action === 'capsule-lever') {
      this.sound.playPortafilterLock();
      this.capsuleOpen = !this.capsuleOpen;
      if (!this.capsuleOpen) {
        this.capsuleLoaded = true;
        this.showToast('Fresh capsule locked in ✓');
      } else {
        this.showToast('Capsule chamber opened — click lever again to lock pod');
      }
      this.renderCurrentStep();
      this.syncScene();
      return;
    }

    if (action === 'brew-single' || action === 'brew-double') {
      if (this.machine.controlStyle === 'nespresso-essenza') {
        if (this.capsuleOpen) {
          this.capsuleOpen = false;
          this.capsuleLoaded = true;
          this.sound.playPortafilterLock();
        }
        const targetDrink = action === 'brew-single' ? 'espresso' : 'lungo';
        if (this.drink.id !== targetDrink) {
          this.drink = getDrinkById(targetDrink);
          this.recalcRecipe(false);
          this.scene.setDrink(this.drink, this.roast);
          this.updateHeaderSummary();
          this.renderDrinkBar();
        }
      } else if (this.machine.portafilterMm > 0) {
        const wantSingle = action === 'brew-single';
        if (wantSingle !== this.singleBasketMode && !this.isPulling) {
          this.singleBasketMode = wantSingle;
          this.recalcRecipe(false);
        }
      }

      if (this.currentStep !== 'pull') {
        this.goToStep('pull', false);
      }
      this.togglePullShot();
      this.showToast(
        this.isPulling
          ? action === 'brew-single'
            ? `Brewing Single (${this.recipe.yieldG}g target)`
            : `Brewing ${this.drink.shortName} (${this.recipe.yieldG}g target)`
          : `Shot stopped at ${this.yieldG.toFixed(1)}g (${this.shotTimeS.toFixed(0)}s)`
      );
      return;
    }

    if (action === 'flow-paddle') {
      const presets = [0.3, 0.9, 0.55];
      const next = presets.find((p) => p > this.flowPaddlePos + 0.05) ?? presets[0];
      this.flowPaddlePos = next;
      this.sound.playDialDetent(next);
      this.showToast(`Flow Paddle: ${Math.round(next * 100)}% (${next <= 0.35 ? 'Pre-Infusion' : next >= 0.8 ? 'Peak 9 Bar' : 'Taper'})`);
      const slider = document.getElementById('paddle-slider') as HTMLInputElement | null;
      if (slider) slider.value = String(next);
      const lbl = document.getElementById('paddle-val-label');
      if (lbl) lbl.textContent = `${Math.round(next * 100)}%`;
      this.syncScene();
      return;
    }

    if (action === 'pid-up' || action === 'pid-down') {
      const delta = action === 'pid-up' ? 1 : -1;
      this.pidTempC = Math.max(86, Math.min(98, this.pidTempC + delta));
      this.sound.playClick(delta > 0 ? 740 : 580);
      this.showToast(`PID Brew Temp: ${this.pidTempC}°C`);
      const el = document.getElementById('pid-val');
      if (el) el.textContent = `${this.pidTempC}°C`;
      this.updateTelemetryStrip();
      this.syncScene();
      return;
    }

    if (action === 'temp-cycle') {
      if (this.machine.controlStyle === 'flair-lever') {
        const temps = [90, 93, 96];
        const idx = (temps.indexOf(this.pidTempC) + 1) % temps.length;
        this.pidTempC = temps[idx];
        this.sound.playClick(700);
        this.showToast(`Flair 58 Brew Head: ${this.pidTempC}°C (${idx === 0 ? 'Low' : idx === 1 ? 'Med' : 'High'})`);
        this.updateTelemetryStrip();
        this.syncScene();
      } else {
        // Bambino Plus Milk Temp button (55 / 60 / 65C)
        this.autoTempLevel = (this.autoTempLevel % 3) + 1;
        const tTarget = this.autoTempLevel === 1 ? 55 : this.autoTempLevel === 2 ? 60 : 65;
        this.sound.playClick(700);
        this.showToast(`Auto-Steam Temp: ${tTarget}°C (${this.autoTempLevel === 1 ? 'Warm' : this.autoTempLevel === 2 ? 'Ideal' : 'Hot'})`);
        if (this.currentStep === 'steam') this.renderSteamStep();
      }
      return;
    }

    if (action === 'foam-cycle') {
      this.autoFoamLevel = (this.autoFoamLevel % 3) + 1;
      this.autoSteamMode = true;
      this.sound.playClick(720);
      const label = this.autoFoamLevel === 1 ? '1 (Flat White)' : this.autoFoamLevel === 2 ? '2 (Latte)' : '3 (Cappuccino)';
      this.showToast(`Auto-Steam Foam Level: ${label}`);
      if (this.currentStep === 'steam') this.renderSteamStep();
      return;
    }

    if (action === 'strength-cycle') {
      this.autoStrength = (this.autoStrength % 8) + 1;
      this.sound.playDialDetent(this.autoStrength / 8);
      this.showToast(`Bean Aroma Strength: ${this.autoStrength} / 8 Beans`);
      if (this.currentStep === 'pull') this.renderPullStep();
      return;
    }

    if (action === 'hot-water') {
      this.sound.playClick(660);
      if (this.isHotWater) {
        this.isHotWater = false;
        this.sound.stopSteam();
        this.showToast('Hot Water Closed');
      } else {
        this.sound.stopAll();
        this.isPulling = false;
        this.isSteaming = false;
        this.isHotWater = true;
        this.sound.startSteam();
        this.sound.updateSteam('purge', 90, 0.016);
        this.showToast('Dispensing 90°C Hot Water...');
        this.ensureSimLoop();
      }
      this.syncScene();
      return;
    }

    if (action === 'steam-toggle') {
      if (!this.machine.hasSteamWand) {
        this.showToast(`${this.machine.shortName} has no manual steam wand`);
        return;
      }
      if (this.currentStep !== 'steam') {
        this.goToStep('steam', false);
      }
      this.toggleSteam();
      this.showToast(this.isSteaming ? 'Steam Valve Opened' : `Steam Closed (${this.milkTempC.toFixed(0)}°C)`);
      return;
    }
  }

  private startGrinding(): void {
    if (!this.powerOn) {
      this.showToast('Turn Power ON first');
      return;
    }
    if (this.doseG >= this.recipe.doseG + 2) return;
    this.collapseMobileDockIfNeeded();
    this.isGrinding = true;
    const norm = (this.grindSetting - this.grinder.dialMin) / Math.max(0.01, this.grinder.dialMax - this.grinder.dialMin);
    this.sound.startGrinder(1 - norm, this.getGrinderAcousticStyle());
    document.getElementById('btn-grind-hold')?.classList.add('active');
    this.syncScene();
    this.ensureSimLoop();
  }

  private stopGrinding(): void {
    if (!this.isGrinding) return;
    this.isGrinding = false;
    this.autoStopGrindAtTarget = false;
    this.sound.stopGrinder();
    document.getElementById('btn-grind-hold')?.classList.remove('active');
    if (this.doseG >= this.recipe.doseG - 1) {
      this.completedSteps.add('grind');
      this.renderStepRail();
    }
    this.syncScene();
  }

  private updateHeaderSummary(): void {
    const cap = this.machine.capabilities;
    const gearText = !cap.canAdjustGrind
      ? this.machine.shortName
      : this.grinder.isBuiltIn
      ? `${this.machine.shortName} · Built-In`
      : `${this.machine.shortName} · ${this.grinder.shortName}`;
    this.setupSummaryEl.textContent = `${gearText} · ${this.drink.shortName}`;
    if (this.setupBtnShortEl) {
      this.setupBtnShortEl.textContent = `${this.machine.shortName} ▾`;
    }
    this.updateMobileSheetSummary();

    this.teleWeightWrap.classList.toggle('hidden', this.machine.portafilterMm === 0);
    this.telePressureWrap.classList.toggle('hidden', !this.machine.hasPressureGauge && !cap.canProfilePressure);
  }

  private renderDrinkBar(): void {
    const supported = this.machine.capabilities.supportedDrinks;
    const drinks = DRINKS.filter((d) => supported.includes(d.id));

    this.drinkPillsEl.innerHTML = drinks
      .map(
        (d) =>
          `<button class="drink-chip ${d.id === this.drink.id ? 'active' : ''}" data-quick-drink="${d.id}" role="tab" aria-selected="${d.id === this.drink.id}">${d.shortName}</button>`
      )
      .join('');

    this.drinkPillsEl.querySelectorAll<HTMLButtonElement>('[data-quick-drink]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.playClick(720);
        this.drink = getDrinkById(btn.dataset.quickDrink!);
        this.recalcRecipe(false);
        this.resetSessionState();
        this.updateHeaderSummary();
        this.renderDrinkBar();
        this.collapseMobileDockIfNeeded();
        this.goToStep(this.getStepsForSetup()[0].id, false);
      });
    });
  }

  private goToStep(step: StepId, focusCamera = false): void {
    this.sound.stopAll();
    this.isGrinding = false;
    this.isTamping = false;
    this.isPulling = false;
    this.manualPreInfuseHeld = false;
    this.isHotWater = false;
    this.isSteaming = false;

    this.currentStep = step;

    if (step === 'pull' && this.machine.portafilterMm > 0) {
      this.sound.playPortafilterLock();
    }

    if (step === 'serve') {
      this.finishAndScoreDrink();
    }

    this.renderStepRail();
    this.renderCurrentStep();
    this.dockBodyEl.scrollTop = 0;
    this.updateTelemetryStrip();
    this.syncScene();

    if (focusCamera) {
      this.scene.focusStation(step);
    }
  }

  private renderStepRail(): void {
    const steps = this.getStepsForSetup();
    this.stepRailEl.innerHTML = steps
      .map((s) => {
        const isActive = s.id === this.currentStep;
        const isDone = this.completedSteps.has(s.id) && !isActive;
        return `<button class="step-chip ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}" data-step="${s.id}">${isDone ? '✓ ' : ''}${s.label}</button>`;
      })
      .join('');

    this.stepRailEl.querySelectorAll<HTMLButtonElement>('.step-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.playClick(660);
        this.goToStep(btn.dataset.step as StepId, false);
      });
    });
  }

  private renderPowerOffBanner(): string {
    if (this.powerOn) return '';
    return `
      <div class="control-box" style="border-color: var(--alert); background: var(--alert-soft)">
        <div class="control-row">
          <span class="control-label">Machine is Powered OFF</span>
          <button id="btn-power-restore" class="btn-primary" style="width:auto; padding:6px 12px; font-size:12px">Turn Power ON</button>
        </div>
      </div>
    `;
  }

  private wirePowerRestore(): void {
    document.getElementById('btn-power-restore')?.addEventListener('click', () => {
      this.handleMachineControl('power');
    });
  }

  private renderCurrentStep(): void {
    this.stepAbort.abort();
    this.stepAbort = new AbortController();
    this.telemetryChart = null;
    this.dockFooterEl.innerHTML = '';
    this.dockFooterEl.classList.add('hidden');
    if (this.currentStep === 'grind') this.renderGrindStep();
    else if (this.currentStep === 'prep') this.renderPrepStep();
    else if (this.currentStep === 'pull') this.renderPullStep();
    else if (this.currentStep === 'steam') this.renderSteamStep();
    else this.renderServeStep();
    this.wirePowerRestore();
  }

  private renderGrindStep(): void {
    const g = this.grinder;
    const m = this.machine;
    const rp = ROAST_PROFILES[this.roast];
    const dosePct = Math.min(100, (this.doseG / this.recipe.doseG) * 100);
    const isFlair = m.controlStyle === 'flair-lever';

    this.dockBodyEl.innerHTML = `
      ${this.renderPowerOffBanner()}
      <div class="step-header-row mobile-detail-only">
        <div>
          <div class="step-kicker">${m.shortName} · ${m.portafilterMm}mm ${this.singleBasketMode ? 'Single' : 'Double'}</div>
          <h2 class="step-heading">Grind ${this.recipe.doseG}g for ${this.drink.name}</h2>
        </div>
        <div style="display:flex; gap:5px; align-items:center">
          <button class="focus-btn" id="btn-basket-toggle" title="Toggle Single vs Double basket">${this.singleBasketMode ? '1×' : '2×'}</button>
          <button class="focus-btn" id="btn-focus-station">Zoom</button>
        </div>
      </div>

      <div class="recipe-strip mobile-detail-only">
        <div class="recipe-cell"><span>Dose</span><strong>${this.recipe.doseG}g</strong></div>
        <div class="recipe-cell"><span>Yield (1:${this.recipe.ratio})</span><strong>${this.recipe.yieldG}g</strong></div>
        <div class="recipe-cell"><span>Target</span><strong>${this.recipe.timeMinS}–${this.recipe.timeMaxS}s</strong></div>
      </div>

      ${this.renderMachineTip(`How to operate ${m.shortName}`, m.guides.grindTip)}

      ${
        m.capabilities.canAdjustTemp
          ? isFlair
            ? `<div class="control-box mobile-detail-only">
                <div class="control-row">
                  <span class="control-label">Brew Head Pre-Heat</span>
                  <span class="control-value" id="pid-val">${this.pidTempC}°C</span>
                </div>
                <div class="btn-row">
                  <button class="${this.pidTempC <= 90 ? 'btn-primary' : 'btn-secondary'}" data-flair-temp="90" style="padding:7px; font-size:12px">Low 90°C</button>
                  <button class="${this.pidTempC > 90 && this.pidTempC <= 94 ? 'btn-primary' : 'btn-secondary'}" data-flair-temp="93" style="padding:7px; font-size:12px">Med 93°C</button>
                  <button class="${this.pidTempC > 94 ? 'btn-primary' : 'btn-secondary'}" data-flair-temp="96" style="padding:7px; font-size:12px">High 96°C</button>
                </div>
              </div>`
            : `<div class="control-box mobile-detail-only">
                <div class="control-row">
                  <span class="control-label">PID Brew Temperature</span>
                  <div class="pill-stepper">
                    <button class="step-mini-btn" id="pid-minus" aria-label="Decrease brew temperature">−</button>
                    <span class="control-value" id="pid-val">${this.pidTempC}°C</span>
                    <button class="step-mini-btn" id="pid-plus" aria-label="Increase brew temperature">+</button>
                  </div>
                </div>
                <div class="sweet-hint"><span>Dark: 89–90°C</span><span>Medium: 93°C</span><span>Light: 94–96°C</span></div>
              </div>`
          : ''
      }

      <div class="control-box">
        <div class="control-row">
          <span class="control-label">${g.shortName} <span class="mobile-detail-only">(${g.adjustmentType})</span></span>
          <span class="control-value-group">
            <span class="mobile-compact-only mobile-sweet-badge">~${this.recipe.idealGrindSetting}</span>
            <span class="control-value" id="grind-val-label">${g.dialUnit} ${this.grindSetting}</span>
          </span>
        </div>
        <input id="grind-slider" type="range" min="${g.dialMin}" max="${g.dialMax}" step="${g.dialStep}" value="${this.grindSetting}" />
        <div class="sweet-hint mobile-detail-only">
          <span>← Finer</span>
          <span>Sweet spot: ~${this.recipe.idealGrindSetting}</span>
          <span>Coarser →</span>
        </div>
      </div>

      <p class="tip-note mobile-detail-only"><strong>${rp.label} (${this.pidTempC}°C):</strong> ${rp.summary}</p>
    `;

    // Sticky Action-First Footer (always visible above the fold on mobile & desktop!)
    this.dockFooterEl.classList.remove('hidden');
    this.dockFooterEl.innerHTML = `
      <div class="control-row">
        <span class="control-label">Basket Weight</span>
        <span class="control-value" id="dose-val-label">${this.doseG.toFixed(1)}g / ${this.recipe.doseG}g</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill ${dosePct >= 95 ? 'sage' : ''}" id="dose-bar" style="width:${dosePct}%"></div>
      </div>
      <div class="btn-row">
        <button id="btn-grind-hold" class="btn-hold">${g.isManual ? 'Hold to Crank' : 'Hold to Grind'}</button>
        <button id="btn-grind-auto" class="btn-secondary" style="flex:0.65">${this.isGrinding ? 'Stop' : `Auto ${this.recipe.doseG}g`}</button>
        ${g.hasBellows ? `<button id="btn-bellows" class="btn-secondary" style="flex:0.42">Puff</button>` : ''}
      </div>
      <button id="btn-next-prep" class="btn-primary ${this.doseG >= this.recipe.doseG - 1 ? '' : 'hidden'}">
        Next: WDT &amp; Tamp Puck →
      </button>
    `;

    document.getElementById('btn-focus-station')!.addEventListener('click', () => {
      this.sound.playClick(640);
      this.collapseMobileDockIfNeeded();
      this.scene.focusStation('grind');
    });

    document.getElementById('btn-basket-toggle')?.addEventListener('click', () => {
      this.handleMachineControl('dose-toggle');
    });

    this.dockBodyEl.querySelectorAll<HTMLButtonElement>('[data-flair-temp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.pidTempC = parseInt(btn.dataset.flairTemp!, 10);
        this.sound.playClick(700);
        this.showToast(`Flair 58 Brew Head: ${this.pidTempC}°C`);
        this.updateTelemetryStrip();
        this.renderGrindStep();
      });
    });

    document.getElementById('pid-minus')?.addEventListener('click', () => this.handleMachineControl('pid-down'));
    document.getElementById('pid-plus')?.addEventListener('click', () => this.handleMachineControl('pid-up'));

    const slider = document.getElementById('grind-slider') as HTMLInputElement;
    slider.addEventListener('input', () => {
      this.grindSetting = parseFloat(slider.value);
      const norm = (this.grindSetting - g.dialMin) / Math.max(0.01, g.dialMax - g.dialMin);
      this.sound.playDialDetent(norm);
      document.getElementById('grind-val-label')!.textContent = `${g.dialUnit} ${this.grindSetting}`;
      this.syncScene();
    });

    const holdBtn = document.getElementById('btn-grind-hold')!;
    holdBtn.addEventListener('contextmenu', (e) => e.preventDefault());
    holdBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        holdBtn.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture unavailable
      }
      this.autoStopGrindAtTarget = false;
      this.startGrinding();
    });
    const stopGrindHandler = () => {
      if (!this.autoStopGrindAtTarget) this.stopGrinding();
    };
    window.addEventListener('pointerup', stopGrindHandler, { passive: true, signal: this.stepAbort.signal });
    holdBtn.addEventListener('pointercancel', stopGrindHandler);

    document.getElementById('btn-grind-auto')!.addEventListener('click', () => {
      this.handleMachineControl('grind-run');
    });

    document.getElementById('btn-bellows')?.addEventListener('click', () => this.handleMachineControl('bellows'));

    document.getElementById('btn-next-prep')!.addEventListener('click', () => {
      this.sound.playClick(740);
      this.completedSteps.add('grind');
      this.goToStep('prep', false);
    });
  }

  private renderPrepStep(): void {
    const wdtPct = Math.round(this.wdtProgress * 100);
    const tampPct = Math.round(this.tampProgress * 100);

    this.dockBodyEl.innerHTML = `
      ${this.renderPowerOffBanner()}
      <div class="step-header-row mobile-detail-only">
        <div>
          <div class="step-kicker">Puck Prep · Prevent Channeling</div>
          <h2 class="step-heading">Distribute (WDT) &amp; Tamp</h2>
        </div>
        <button class="focus-btn" id="btn-focus-station">Zoom Puck</button>
      </div>

      ${this.renderMachineTip('Why puck prep matters', 'Break clumps with WDT needles first, then press straight down until the bed stops compressing—skipping prep causes visible sideways channeling spray.')}

      <div class="control-box">
        <div class="control-row">
          <span class="control-label">1. WDT Needle Swirl</span>
          <span class="control-value" id="wdt-pct">${wdtPct}% Even</span>
        </div>
        <div class="wdt-pad" id="wdt-pad">
          <div class="wdt-ring">${wdtPct >= 95 ? 'Fluffy &amp; Even ✓' : 'Swirl in circles'}</div>
          <div class="wdt-dot" id="wdt-dot"></div>
        </div>
        <div class="progress-track mobile-detail-only">
          <div class="progress-fill ${wdtPct >= 90 ? 'sage' : ''}" id="wdt-bar" style="width:${wdtPct}%"></div>
        </div>
      </div>
    `;

    this.dockFooterEl.classList.remove('hidden');
    this.dockFooterEl.innerHTML = `
      <div class="control-row">
        <span class="control-label">2. Level Calibrated Tamp</span>
        <span class="control-value" id="tamp-pct">${this.tampDone ? 'Locked Flat ✓' : `${tampPct}%`}</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill ${this.tampDone ? 'sage' : ''}" id="tamp-bar" style="width:${tampPct}%"></div>
      </div>
      <div class="btn-row">
        <button id="btn-tamp-hold" class="btn-hold">${this.tampDone ? 'Re-Tamp Flat' : 'Hold to Tamp'}</button>
        <button id="btn-quick-prep" class="btn-secondary" style="flex:0.65">Quick Prep</button>
      </div>
      <button id="btn-next-pull" class="btn-primary ${this.tampDone ? '' : 'hidden'}">Lock In &amp; Pull →</button>
    `;

    document.getElementById('btn-focus-station')!.addEventListener('click', () => {
      this.sound.playClick(640);
      this.collapseMobileDockIfNeeded();
      this.scene.focusStation('prep');
    });

    const pad = document.getElementById('wdt-pad')!;
    const dot = document.getElementById('wdt-dot')!;
    let lastPt: { x: number; y: number } | null = null;
    let wdtTickAcc = 0;

    const handleWdtMove = (clientX: number, clientY: number) => {
      const rect = pad.getBoundingClientRect();
      const x = Math.max(8, Math.min(rect.width - 8, clientX - rect.left));
      const y = Math.max(8, Math.min(rect.height - 8, clientY - rect.top));
      dot.style.left = `${x}px`;
      dot.style.top = `${y}px`;
      this.wdtAngle = Math.atan2(y - rect.height / 2, x - rect.width / 2);

      if (lastPt) {
        const dist = Math.hypot(x - lastPt.x, y - lastPt.y);
        this.wdtProgress = Math.min(1, this.wdtProgress + dist * 0.00145);
        wdtTickAcc += dist;
        if (wdtTickAcc > 28) {
          wdtTickAcc = 0;
          this.sound.playWdtTick();
        }
        this.updateStepLiveDOM();
      }
      lastPt = { x, y };
      this.syncScene();
    };

    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        pad.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture unavailable
      }
      this.wdtActive = true;
      lastPt = null;
      handleWdtMove(e.clientX, e.clientY);
    });
    pad.addEventListener('pointermove', (e) => {
      if (!this.wdtActive) return;
      handleWdtMove(e.clientX, e.clientY);
    });
    const endWdt = () => {
      this.wdtActive = false;
      lastPt = null;
      this.syncScene();
    };
    pad.addEventListener('pointerup', endWdt);
    pad.addEventListener('pointercancel', endWdt);

    const tampBtn = document.getElementById('btn-tamp-hold')!;
    tampBtn.addEventListener('contextmenu', (e) => e.preventDefault());
    tampBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        tampBtn.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture unavailable
      }
      if (this.doseG < 4) this.doseG = this.recipe.doseG;
      this.isTamping = true;
      if (this.tampDone) {
        this.tampProgress = 0;
        this.tampDone = false;
      }
      tampBtn.classList.add('active');
      this.syncScene();
      this.ensureSimLoop();
    });
    const stopTamp = () => {
      this.isTamping = false;
      tampBtn.classList.remove('active');
      this.syncScene();
    };
    window.addEventListener('pointerup', stopTamp, { passive: true, signal: this.stepAbort.signal });
    tampBtn.addEventListener('pointercancel', stopTamp);

    document.getElementById('btn-quick-prep')!.addEventListener('click', () => {
      if (this.doseG < 4) this.doseG = this.recipe.doseG;
      this.wdtProgress = 1;
      this.tampProgress = 1;
      this.tampDone = true;
      this.sound.playTampThunk();
      this.completedSteps.add('prep');
      this.goToStep('pull', false);
    });

    document.getElementById('btn-next-pull')!.addEventListener('click', () => {
      this.sound.playClick(740);
      this.completedSteps.add('prep');
      this.goToStep('pull', false);
    });
  }

  private renderPullStep(): void {
    const m = this.machine;
    const cap = m.capabilities;
    const isAuto = cap.automation === 'super-auto' || cap.automation === 'capsule';
    const isFlair = m.controlStyle === 'flair-lever';
    const canHoldPI = m.controlStyle === 'breville-express' || m.controlStyle === 'breville-bambino';
    const unit = this.recipe.unitLabel;
    const nextIsSteam = this.drink.needsMilk && cap.hasManualSteam;
    const nextLabel = nextIsSteam ? 'Next: Steam Milk →' : 'View Cup &amp; Tasting Notes →';

    this.dockBodyEl.innerHTML = `
      ${this.renderPowerOffBanner()}
      <div class="step-header-row mobile-detail-only">
        <div>
          <div class="step-kicker">${m.shortName} · ${m.tier}</div>
          <h2 class="step-heading">${isAuto ? `Brew ${this.drink.name} (${this.recipe.yieldG}${unit})` : `Pull ${this.recipe.yieldG}${unit} (${this.recipe.timeMinS}–${this.recipe.timeMaxS}s)`}</h2>
        </div>
        <button class="focus-btn" id="btn-focus-station">Zoom Group</button>
      </div>

      ${
        !cap.canSteamMilk
          ? `<div class="capability-badge mobile-detail-only">☕ Coffee-only machine (no built-in steam wand)</div>`
          : cap.automation === 'super-auto'
          ? `<div class="capability-badge mobile-detail-only">✨ Fully automatic: grinds, tamps &amp; froths for you</div>`
          : ''
      }

      ${this.renderMachineTip(`How to operate ${m.shortName}`, m.guides.pullAction)}

      ${
        m.controlStyle === 'nespresso-essenza'
          ? `<div class="btn-row ${this.capsuleOpen ? '' : 'mobile-detail-only'}">
              <button id="btn-capsule-lever" class="btn-secondary" style="padding:8px; font-size:12px">
                ${this.capsuleOpen ? 'Close Capsule Lever ✓' : 'Lift Capsule Lever'}
              </button>
            </div>`
          : ''
      }

      ${
        cap.canAdjustStrength
          ? `<div class="control-box">
              <div class="control-row">
                <span class="control-label">Aroma Bean Strength (~${this.recipe.doseG}g)</span>
                <span class="control-value" id="strength-val">${this.autoStrength} / 8 Beans</span>
              </div>
              <input id="strength-slider" type="range" min="1" max="8" step="1" value="${this.autoStrength}" />
              <div class="sweet-hint mobile-detail-only"><span>Mild (6g)</span><span>Balanced (5–6)</span><span>Intense (16g)</span></div>
            </div>
            <div class="control-box mobile-detail-only">
              <div class="control-row">
                <span class="control-label">Brew Temperature</span>
                <span class="control-value" id="pid-val">${this.pidTempC}°C</span>
              </div>
              <div class="btn-row">
                <button class="${this.pidTempC <= 90 ? 'btn-primary' : 'btn-secondary'}" data-jura-temp="90" style="padding:6px; font-size:11.5px">Low 90°C</button>
                <button class="${this.pidTempC > 90 && this.pidTempC <= 93 ? 'btn-primary' : 'btn-secondary'}" data-jura-temp="93" style="padding:6px; font-size:11.5px">Normal 93°C</button>
                <button class="${this.pidTempC > 93 ? 'btn-primary' : 'btn-secondary'}" data-jura-temp="95" style="padding:6px; font-size:11.5px">High 95°C</button>
              </div>
            </div>`
          : ''
      }

      ${
        m.portafilterMm > 0
          ? `<div class="btn-row mobile-detail-only">
              <button id="btn-pf-bottomless" class="${this.portafilterStyle === 'bottomless' ? 'btn-primary' : 'btn-secondary'}" style="padding:7px 9px; font-size:12px">Bottomless (Naked)</button>
              <button id="btn-pf-spout" class="${this.portafilterStyle === 'double-spout' ? 'btn-primary' : 'btn-secondary'}" style="padding:7px 9px; font-size:12px">Double Spout</button>
            </div>`
          : ''
      }

      ${
        !isAuto
          ? `<div class="chart-wrap mobile-detail-only">
              <div class="chart-header">
                <span class="chart-legend-p">● Pressure (bar)</span>
                <span id="shot-visual-phase" style="color:#f5d5a8">${this.getExtractionStageLabel()}</span>
                <span class="chart-legend-f">● Flow</span>
              </div>
              <canvas class="chart-canvas" id="telemetry-canvas"></canvas>
            </div>
            <div class="compact-phase-bar mobile-compact-only">
              <span class="compact-phase-dot ${this.isPulling ? 'live' : ''}" id="compact-phase-dot"></span>
              <span class="compact-phase-label" id="shot-visual-phase-mini">${this.getExtractionStageLabel()}</span>
              <span class="compact-phase-target">${this.recipe.timeMinS}–${this.recipe.timeMaxS}s</span>
            </div>`
          : `<div class="control-box" style="background:#261d17; border-color:#443429; padding:7px 10px">
              <div class="control-row">
                <span class="control-label" style="color:#b8aa9c; font-size:10.5px">LIVE CYCLE</span>
                <span id="shot-visual-phase" style="color:#f5d5a8; font-weight:700; font-size:12px">${this.getExtractionStageLabel()}</span>
              </div>
            </div>`
      }

      ${
        cap.canProfilePressure
          ? `<div class="control-box">
              <div class="control-row">
                <span class="control-label">${m.hasManualLever ? 'Manual Lever Pressure' : 'Walnut Flow Paddle'}</span>
                <span class="control-value" id="paddle-val-label">${Math.round(this.flowPaddlePos * 100)}%</span>
              </div>
              <input id="paddle-slider" type="range" min="0" max="1" step="0.02" value="${this.flowPaddlePos}" />
              <div class="btn-row mobile-detail-only">
                <button class="btn-secondary" data-paddle-preset="0.12" style="padding:5px; font-size:11px">Bloom (2 bar)</button>
                <button class="btn-secondary" data-paddle-preset="0.88" style="padding:5px; font-size:11px">Peak (9 bar)</button>
                <button class="btn-secondary" data-paddle-preset="0.56" style="padding:5px; font-size:11px">Taper (6 bar)</button>
              </div>
            </div>`
          : ''
      }

      <p class="tip-note mobile-detail-only"><strong>Pro Tip:</strong> ${isFlair && this.drink.needsHotWater ? 'Flair 58 has no hot-water boiler—top up your Americano directly from your kettle (~110ml at 90°C).' : m.guides.pullTip}</p>
    `;

    // Sticky Action-First Footer (always above the fold on mobile!)
    this.dockFooterEl.classList.remove('hidden');
    this.dockFooterEl.innerHTML = `
      <div class="control-row">
        <span class="control-label">${isAuto ? 'Auto Dispense Progress' : 'Scale Yield &amp; Timer'}</span>
        <span class="control-value" id="pull-yield-label">${this.yieldG.toFixed(1)}${unit} / ${this.recipe.yieldG}${unit} · ${this.shotTimeS.toFixed(1)}s</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill ${this.yieldG >= this.recipe.yieldG * 0.9 ? 'sage' : ''}" id="pull-bar" style="width:${Math.min(100, (this.yieldG / this.recipe.yieldG) * 100)}%"></div>
      </div>
      <div class="btn-row">
        <button id="btn-pull-toggle" class="btn-primary ${this.isPulling ? 'danger' : 'accent'}">
          ${this.isPulling ? 'Stop Brew Now' : this.shotFinished ? `Brew Fresh ${this.drink.shortName}` : isAuto ? `One-Touch ${this.drink.shortName}` : canHoldPI ? 'Tap / Hold to Pre-Infuse' : 'Start Espresso Shot'}
        </button>
        ${this.drink.needsHotWater && !isFlair ? `<button id="btn-hot-water" class="btn-secondary" style="flex:0.55">${this.isHotWater ? 'Stop Water' : '+ Hot Water'}</button>` : ''}
      </div>
      <button id="btn-next-after-pull" class="btn-primary ${this.shotFinished ? '' : 'hidden'}">${nextLabel}</button>
    `;

    document.getElementById('btn-focus-station')!.addEventListener('click', () => {
      this.sound.playClick(640);
      this.collapseMobileDockIfNeeded();
      this.scene.focusStation('pull');
    });

    document.getElementById('btn-capsule-lever')?.addEventListener('click', () => this.handleMachineControl('capsule-lever'));
    document.getElementById('btn-hot-water')?.addEventListener('click', () => {
      this.handleMachineControl('hot-water');
      this.renderPullStep();
    });

    document.getElementById('btn-pf-bottomless')?.addEventListener('click', () => {
      this.sound.playClick(680);
      this.portafilterStyle = 'bottomless';
      this.syncScene();
      this.renderPullStep();
    });
    document.getElementById('btn-pf-spout')?.addEventListener('click', () => {
      this.sound.playClick(680);
      this.portafilterStyle = 'double-spout';
      this.syncScene();
      this.renderPullStep();
    });

    const strengthSlider = document.getElementById('strength-slider') as HTMLInputElement | null;
    strengthSlider?.addEventListener('input', () => {
      this.autoStrength = parseInt(strengthSlider.value, 10);
      this.recalcRecipe(false);
      this.sound.playDialDetent(this.autoStrength / 8);
      document.getElementById('strength-val')!.textContent = `${this.autoStrength} / 8 Beans`;
      const lbl = strengthSlider.previousElementSibling?.querySelector('.control-label');
      if (lbl) lbl.textContent = `Aroma Bean Strength (~${this.recipe.doseG}g)`;
    });

    this.dockBodyEl.querySelectorAll<HTMLButtonElement>('[data-jura-temp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.pidTempC = parseInt(btn.dataset.juraTemp!, 10);
        this.sound.playClick(700);
        this.showToast(`Jura Brew Temp: ${this.pidTempC}°C`);
        this.updateTelemetryStrip();
        this.renderPullStep();
      });
    });

    const chartCanvas = document.getElementById('telemetry-canvas') as HTMLCanvasElement | null;
    if (chartCanvas) {
      this.telemetryChart = new TelemetryChart(chartCanvas);
    }

    const paddleSlider = document.getElementById('paddle-slider') as HTMLInputElement | null;
    paddleSlider?.addEventListener('input', () => {
      this.flowPaddlePos = parseFloat(paddleSlider.value);
      if (this.isPulling) this.usedPressureProfile = true;
      document.getElementById('paddle-val-label')!.textContent = `${Math.round(this.flowPaddlePos * 100)}%`;
      this.syncScene();
    });

    this.dockBodyEl.querySelectorAll<HTMLButtonElement>('[data-paddle-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.flowPaddlePos = parseFloat(btn.dataset.paddlePreset!);
        if (this.isPulling) this.usedPressureProfile = true;
        this.sound.playDialDetent(this.flowPaddlePos);
        if (paddleSlider) paddleSlider.value = String(this.flowPaddlePos);
        const lbl = document.getElementById('paddle-val-label');
        if (lbl) lbl.textContent = `${Math.round(this.flowPaddlePos * 100)}%`;
        this.syncScene();
      });
    });

    const pullBtn = document.getElementById('btn-pull-toggle')!;
    if (canHoldPI) {
      // Real Breville hold-to-pre-infuse: press & hold holds gentle 3-bar pre-infusion; release ramps to 9 bar!
      // Quick tap starts normal auto-6s pre-infusion; tapping again while pulling stops the shot.
      pullBtn.classList.add('hold-able');
      pullBtn.addEventListener('contextmenu', (e) => e.preventDefault());
      let ignoreNextClick = false;
      pullBtn.addEventListener('pointerdown', (e) => {
        if (this.isPulling) return;
        e.preventDefault();
        try {
          pullBtn.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture unavailable
        }
        ignoreNextClick = true;
        this.manualPreInfuseHeld = true;
        this.manualPreInfuseStartedAt = performance.now();
        this.togglePullShot();
      });
      const releaseHoldPI = () => {
        if (!this.manualPreInfuseHeld) return;
        const heldMs = performance.now() - this.manualPreInfuseStartedAt;
        this.manualPreInfuseHeld = false;
        if (heldMs >= 450 && this.isPulling) {
          this.showToast(`Pre-infusion released (${this.preInfusionHeldS.toFixed(1)}s) → Ramping to 9 bar!`);
        }
      };
      window.addEventListener('pointerup', releaseHoldPI, { passive: true, signal: this.stepAbort.signal });
      pullBtn.addEventListener('pointercancel', releaseHoldPI);
      pullBtn.addEventListener('click', () => {
        if (ignoreNextClick) {
          ignoreNextClick = false;
          return;
        }
        if (this.isPulling) {
          this.togglePullShot();
        }
      });
    } else {
      pullBtn.addEventListener('click', () => this.togglePullShot());
    }

    document.getElementById('btn-next-after-pull')!.addEventListener('click', () => {
      this.sound.playClick(760);
      this.completedSteps.add('pull');
      this.goToStep(nextIsSteam ? 'steam' : 'serve', false);
    });
  }

  private juraStage: 'idle' | 'grind' | 'servo' | 'pep' | 'milk' = 'idle';

  private togglePullShot(): void {
    if (!this.powerOn) {
      this.showToast('Turn Power ON first');
      return;
    }
    this.sound.playSwitchSound(this.getSwitchStyle());
    if (!this.isPulling) {
      this.collapseMobileDockIfNeeded();
      if (this.machine.controlStyle === 'nespresso-essenza' && this.capsuleOpen) {
        this.capsuleOpen = false;
        this.capsuleLoaded = true;
        this.sound.playPortafilterLock();
        this.showToast('Capsule lever locked — brewing pod...');
      }
      if (this.doseG < 4) this.doseG = this.recipe.doseG;
      this.isHotWater = false;
      this.sound.stopSteam();
      this.shotTimeS = 0;
      this.yieldG = 0;
      this.carryoverRemainingG = 0;
      this.pressureBar = 0;
      this.peakPressureBar = 0;
      this.flowRate = 0;
      this.preInfusionHeldS = 0;
      this.usedPressureProfile = false;
      this.juraMilkTimer = 0;
      this.juraMilkDone = false;
      this.shotFinished = false;
      this.isPulling = true;
      this.telemetryChart?.reset();

      if (this.machine.controlStyle === 'jura-e8') {
        this.juraStage = 'grind';
        this.sound.startGrinder(0.55, 'conical');
        this.showToast('Jura E8: Grinding beans internally...');
      } else {
        this.juraStage = 'idle';
        this.sound.startPump(this.machine.pumpType, this.machine.controlStyle);
      }

      this.renderPullButtonState();
      this.updateStepLiveDOM();
      this.ensureSimLoop();
    } else {
      const wasJura = this.machine.controlStyle === 'jura-e8';
      const isAuto = this.machine.capabilities.automation === 'super-auto' || this.machine.capabilities.automation === 'capsule';
      this.isPulling = false;
      this.manualPreInfuseHeld = false;
      this.shotFinished = true;
      this.pressureBar = 0;
      this.flowRate = 0;
      this.juraStage = 'idle';
      this.sound.stopGrinder();
      this.sound.stopSteam();
      this.sound.stopPump(this.has3WaySolenoid(), this.machine.controlStyle === 'e61-paddle');
      if (wasJura) {
        this.sound.playBrewUnitServo(0.85);
      }
      // Realistic post-stop drip carryover (~1.2g on 3-way solenoid machines, ~2.2g on Dedica/Flair!)
      if (!isAuto && this.yieldG > 3) {
        this.carryoverRemainingG = this.has3WaySolenoid() ? 1.2 : 2.2;
        this.ensureSimLoop();
      }
      this.completedSteps.add('pull');
      this.renderStepRail();
      this.renderPullButtonState();
      this.updateStepLiveDOM();
    }
    this.updateTelemetryStrip();
    this.syncScene();
  }

  private renderPullButtonState(): void {
    const isAuto = this.machine.capabilities.automation === 'super-auto' || this.machine.capabilities.automation === 'capsule';
    const canHoldPI = this.machine.controlStyle === 'breville-express' || this.machine.controlStyle === 'breville-bambino';
    const btn = document.getElementById('btn-pull-toggle');
    if (btn) {
      btn.textContent = this.isPulling
        ? 'Stop Brew Now'
        : this.shotFinished
        ? `Brew Fresh ${this.drink.shortName}`
        : isAuto
        ? `One-Touch ${this.drink.shortName}`
        : canHoldPI
        ? 'Tap / Hold to Pre-Infuse'
        : 'Start Espresso Shot';
      btn.className = `btn-primary ${this.isPulling ? 'danger' : 'accent'}${canHoldPI ? ' hold-able' : ''}`;
    }
    document.getElementById('btn-next-after-pull')?.classList.toggle('hidden', !this.shotFinished);
  }

  private renderSteamStep(): void {
    const m = this.machine;
    const d = this.drink;
    const canToggleAuto = m.capabilities.hasAutoSteam && m.capabilities.hasManualSteam;
    const targetTemp = this.autoSteamMode ? (this.autoTempLevel === 1 ? 55 : this.autoTempLevel === 2 ? 60 : 65) : d.needsMilk ? d.targetTempC : 60;
    const stretchMin = d.needsMilk ? d.stretchSecondsMin : 3;
    const stretchMax = d.needsMilk ? d.stretchSecondsMax : 5;
    const isMuted = this.sound.isMuted();

    this.dockBodyEl.innerHTML = `
      ${this.renderPowerOffBanner()}
      <div class="step-header-row mobile-detail-only">
        <div>
          <div class="step-kicker">${m.shortName} · ${d.needsMilk ? `${d.milkVolumeMl}ml Microfoam Coach` : 'Steam Wand Practice'}</div>
          <h2 class="step-heading">Steam Milk${d.needsMilk ? ` for ${d.shortName}` : ''}</h2>
        </div>
        <button class="focus-btn" id="btn-focus-station">Zoom Wand</button>
      </div>

      ${
        isMuted
          ? `<div class="mute-nudge mobile-detail-only">
              <span>🔇 Sound is muted — unmute to hear steam cues</span>
              <button id="btn-unmute-steam">Unmute</button>
            </div>`
          : ''
      }

      ${
        canToggleAuto
          ? `<div class="btn-row mobile-detail-only">
              <button id="btn-steam-manual" class="${!this.autoSteamMode ? 'btn-primary' : 'btn-secondary'}" style="padding:7px; font-size:12px">Manual Wand</button>
              <button id="btn-steam-auto" class="${this.autoSteamMode ? 'btn-primary' : 'btn-secondary'}" style="padding:7px; font-size:12px">Auto-Steam Sensor</button>
            </div>`
          : ''
      }

      ${this.renderMachineTip(
        `${m.shortName} Steaming Guide`,
        this.autoSteamMode
          ? `Set Foam Level (1–3) & Auto-Temp (${targetTemp}°C), place pitcher on the sensor, and start Auto-Steam!`
          : m.guides.steamPrep
      )}

      <div class="control-box">
        ${
          this.autoSteamMode
            ? `<div class="control-row">
                <span class="control-label">Auto Foam Texture</span>
                <span class="control-value">${this.autoFoamLevel === 1 ? 'Flat White (1)' : this.autoFoamLevel === 2 ? 'Latte (2)' : 'Cappuccino (3)'}</span>
              </div>
              <input id="auto-foam-slider" type="range" min="1" max="3" step="1" value="${this.autoFoamLevel}" />
              <div class="control-row mobile-detail-only" style="margin-top:4px">
                <span class="control-label">Auto-Steam Target Temp</span>
                <span class="control-value">${targetTemp}°C</span>
              </div>
              <div class="btn-row mobile-detail-only">
                <button class="${this.autoTempLevel === 1 ? 'btn-primary' : 'btn-secondary'}" data-auto-temp="1" style="padding:6px; font-size:11.5px">Warm 55°C</button>
                <button class="${this.autoTempLevel === 2 ? 'btn-primary' : 'btn-secondary'}" data-auto-temp="2" style="padding:6px; font-size:11.5px">Ideal 60°C</button>
                <button class="${this.autoTempLevel === 3 ? 'btn-primary' : 'btn-secondary'}" data-auto-temp="3" style="padding:6px; font-size:11.5px">Hot 65°C</button>
              </div>`
            : `<div class="control-row">
                <span class="control-label">Wand Depth</span>
                <span class="steam-zone-badge ${this.steamZone}" id="steam-zone-badge">
                  ${this.getSteamZoneText()}
                  <span class="steam-wave ${this.isSteaming ? 'active' : ''} ${this.steamZone}" id="steam-wave"><span></span><span></span><span></span><span></span></span>
                </span>
              </div>
              <input id="steam-depth-slider" type="range" min="0.05" max="0.98" step="0.01" value="${this.steamDepth}" />
              <div class="depth-scale">
                <span>Above</span><span>Stretch ("tss")</span><span>Vortex</span><span>Too Deep</span>
              </div>`
        }
      </div>

      <p class="tip-note mobile-detail-only"><strong>Science:</strong> Stretch only while cold (&lt;37°C), then sink to vortex until <strong>${targetTemp}°C</strong>. Stretching warm milk makes coarse bubbles.</p>
    `;

    // Sticky Action-First Footer (always above the fold on mobile!)
    this.dockFooterEl.classList.remove('hidden');
    this.dockFooterEl.innerHTML = `
      <div class="control-row">
        <span class="control-label">Stretch: <strong id="stretch-val">${this.milkStretchS.toFixed(1)}s</strong> <small>(goal ${stretchMin}–${stretchMax}s)</small></span>
        <span class="control-value" id="milk-temp-val">${this.milkTempC.toFixed(0)}°C / ${targetTemp}°C</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill ${this.milkTempC > 68 ? 'alert' : this.milkTempC >= 55 ? 'sage' : ''}" id="milk-temp-bar" style="width:${Math.min(100, ((this.milkTempC - 4) / 68) * 100)}%"></div>
      </div>
      <div class="btn-row">
        <button id="btn-steam-purge" class="btn-secondary" style="flex:0.42" title="Purge condensation from steam wand">Purge</button>
        <button id="btn-steam-toggle" class="btn-primary ${this.isSteaming ? 'danger' : 'accent'}">
          ${this.isSteaming ? 'Close Steam Valve' : this.steamFinished ? 'Re-Steam Cold Milk' : this.autoSteamMode ? 'Start Auto-Steam' : 'Open Steam Valve'}
        </button>
      </div>
      <button id="btn-next-serve" class="btn-primary ${this.steamFinished ? '' : 'hidden'}">Pour ${d.shortName} &amp; Score →</button>
    `;

    document.getElementById('btn-focus-station')!.addEventListener('click', () => {
      this.sound.playClick(640);
      this.collapseMobileDockIfNeeded();
      this.scene.focusStation('steam');
    });

    document.getElementById('btn-unmute-steam')?.addEventListener('click', () => {
      if (this.sound.isMuted()) {
        this.sound.toggleMute();
        document.getElementById('sound-icon')!.textContent = '🔊';
        document.getElementById('btn-sound')?.setAttribute('aria-pressed', 'true');
        this.sound.playClick(760);
        this.renderSteamStep();
      }
    });

    document.getElementById('btn-steam-manual')?.addEventListener('click', () => {
      this.sound.playClick(660);
      this.autoSteamMode = false;
      this.renderSteamStep();
    });
    document.getElementById('btn-steam-auto')?.addEventListener('click', () => {
      this.sound.playClick(660);
      this.autoSteamMode = true;
      this.renderSteamStep();
    });

    this.dockBodyEl.querySelectorAll<HTMLButtonElement>('[data-auto-temp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.autoTempLevel = parseInt(btn.dataset.autoTemp!, 10);
        this.sound.playClick(700);
        this.renderSteamStep();
      });
    });

    const foamSlider = document.getElementById('auto-foam-slider') as HTMLInputElement | null;
    foamSlider?.addEventListener('input', () => {
      this.autoFoamLevel = parseInt(foamSlider.value, 10);
      this.sound.playDialDetent(this.autoFoamLevel / 3);
      this.renderSteamStep();
    });

    const depthSlider = document.getElementById('steam-depth-slider') as HTMLInputElement | null;
    depthSlider?.addEventListener('input', () => {
      this.steamDepth = parseFloat(depthSlider.value);
      this.updateSteamZone();
      this.syncScene();
    });

    document.getElementById('btn-steam-purge')?.addEventListener('click', () => {
      this.sound.playSolenoidRelease(false);
      this.showToast('Steam wand purged of condensation ✓');
    });

    document.getElementById('btn-steam-toggle')!.addEventListener('click', () => this.toggleSteam());

    document.getElementById('btn-next-serve')!.addEventListener('click', () => {
      this.sound.playClick(760);
      this.completedSteps.add('steam');
      this.goToStep('serve', false);
    });
  }

  private toggleSteam(): void {
    if (!this.powerOn) {
      this.showToast('Turn Power ON first');
      return;
    }
    this.sound.playSwitchSound(this.getSwitchStyle());
    if (!this.isSteaming) {
      this.collapseMobileDockIfNeeded();
      if (this.steamFinished) {
        this.milkTempC = 4;
        this.milkStretchS = 0;
        this.milkLateStretchS = 0;
        this.milkVortexS = 0;
        this.milkScreechS = 0;
        this.milkSplatterS = 0;
        this.steamFinished = false;
      }
      this.isHotWater = false;
      this.isSteaming = true;
      this.updateSteamZone();
      this.sound.startSteam(this.machine.boilerType);
      this.ensureSimLoop();
    } else {
      this.isSteaming = false;
      this.steamFinished = true;
      this.steamZone = 'off';
      this.sound.stopSteam();
      this.completedSteps.add('steam');
      this.renderStepRail();
    }
    if (this.currentStep === 'steam') this.renderSteamStep();
    this.updateTelemetryStrip();
    this.syncScene();
  }

  private updateSteamZone(): void {
    if (!this.isSteaming) {
      this.steamZone = 'off';
      return;
    }
    if (this.autoSteamMode) {
      const targetStretch = this.autoFoamLevel === 1 ? 2 : this.autoFoamLevel === 2 ? 4 : 6;
      this.steamZone = this.milkStretchS < targetStretch ? 'stretch' : 'vortex';
      this.steamDepth = this.steamZone === 'stretch' ? 0.34 : 0.64;
      return;
    }
    if (this.steamDepth < 0.2) this.steamZone = 'high';
    else if (this.steamDepth < 0.45) this.steamZone = 'stretch';
    else if (this.steamDepth < 0.8) this.steamZone = 'vortex';
    else this.steamZone = 'screech';
  }

  private getSteamZoneText(): string {
    switch (this.steamZone) {
      case 'high':
        return 'Splattering (Lower!)';
      case 'stretch':
        return 'Stretch — "tss-tss"';
      case 'vortex':
        return 'Silky Vortex';
      case 'screech':
        return 'Screech! Raise tip!';
      default:
        return 'Valve Closed';
    }
  }

  private applySuggestedAction(action: SuggestedAction): void {
    this.closeAllModals();
    const msgs: string[] = [];
    if (action.grindSetting !== undefined && this.machine.capabilities.canAdjustGrind) {
      this.grindSetting = action.grindSetting;
      msgs.push(`${this.grinder.shortName} → ${this.grindSetting}`);
    }
    if (action.tempDelta && this.machine.capabilities.canAdjustTemp) {
      this.pidTempC = Math.max(88, Math.min(97, this.pidTempC + action.tempDelta));
      msgs.push(`Temp → ${this.pidTempC}°C`);
    }
    if (action.strengthDelta && this.machine.capabilities.canAdjustStrength) {
      this.autoStrength = Math.max(1, Math.min(8, this.autoStrength + action.strengthDelta));
      this.recalcRecipe(false);
      msgs.push(`Strength → ${this.autoStrength}/8`);
    }

    // Reset shot metrics while preserving dial/temp adjustments and puck prep if jumping straight to pull
    this.shotTimeS = 0;
    this.yieldG = 0;
    this.carryoverRemainingG = 0;
    this.pressureBar = 0;
    this.peakPressureBar = 0;
    this.flowRate = 0;
    this.shotFinished = false;
    this.pourProgress = 0;
    this.pourActive = false;
    if (action.jumpToStep === 'pull' && this.machine.capabilities.requiresPuckPrep) {
      if (this.doseG < 4) this.doseG = this.recipe.doseG;
      if (this.wdtProgress < 0.8) this.wdtProgress = 1;
      if (!this.tampDone) {
        this.tampProgress = 1;
        this.tampDone = true;
      }
    }
    this.scene.setDrink(this.drink, this.roast);
    this.goToStep(action.jumpToStep, false);
    if (msgs.length > 0) {
      this.showToast(`Applied: ${msgs.join(' · ')} ✓`);
    }
  }

  private finishAndScoreDrink(): void {
    // Honest scoring: never fabricate a 90/100 score if the user hasn't pulled a shot yet!
    if (!this.shotFinished && this.yieldG < 3) {
      this.lastEvaluation = null;
      return;
    }

    const integrity = this.getPuckIntegrity();
    const sim: SimulationResult = {
      grindSetting: this.grindSetting,
      doseG: this.doseG || this.recipe.doseG,
      pidTempC: this.pidTempC,
      autoStrength: this.autoStrength,
      wdtQuality: this.machine.capabilities.requiresPuckPrep ? this.wdtProgress : 1,
      tampQuality: this.machine.capabilities.requiresPuckPrep ? (this.tampDone ? 1 : this.tampProgress) : 1,
      yieldG: this.yieldG,
      shotTimeS: Math.max(1, this.shotTimeS),
      peakPressureBar: this.peakPressureBar || 9,
      preInfusionS: this.preInfusionHeldS,
      usedPressureProfile: this.usedPressureProfile,
      channelingSeverity: Math.max(0, 1 - integrity),
      milkStretchS: this.milkStretchS,
      milkLateStretchS: this.milkLateStretchS,
      milkVortexS: this.milkVortexS,
      milkScreechS: this.milkScreechS,
      milkSplatterS: this.milkSplatterS,
      milkTempC: this.milkTempC,
      didSteamMilk: this.drink.needsMilk && this.steamFinished,
      didAutoMilk: this.drink.needsMilk && this.juraMilkDone,
    };

    this.lastEvaluation = evaluateShot(sim, this.recipe, this.machine, this.grinder, this.drink);
    this.completedSteps.add('serve');
    this.pourProgress = 0;
    this.pourActive = true;
    this.scene.applyFinishedArtTexture(this.lastEvaluation.milkScore, this.milkLateStretchS);
    this.sound.playPourAndClink();
    this.ensureSimLoop();
  }

  private renderServeStep(): void {
    const ev = this.lastEvaluation;
    if (!ev) {
      this.dockBodyEl.innerHTML = `
        <div class="step-header-row mobile-detail-only">
          <div>
            <div class="step-kicker">Cup Empty · ${this.machine.shortName}</div>
            <h2 class="step-heading">Pull Your ${this.drink.shortName} First</h2>
          </div>
        </div>
        <div class="machine-callout">
          Your cup is still empty! Pull a shot on the <strong>${this.machine.shortName}</strong> first to measure real extraction yield, pressure balance, and milk microfoam texture.
        </div>
      `;
      this.dockFooterEl.classList.remove('hidden');
      this.dockFooterEl.innerHTML = `
        <button id="btn-go-pull" class="btn-primary accent">Go to ${this.machine.capabilities.automation === 'super-auto' || this.machine.capabilities.automation === 'capsule' ? 'Brew' : 'Pull'} Step →</button>
      `;
      document.getElementById('btn-go-pull')!.addEventListener('click', () => {
        this.sound.playClick(720);
        this.goToStep('pull', false);
      });
      return;
    }

    const isWarn = ev.flavorTag !== 'Balanced & Sweet';
    const unit = this.recipe.unitLabel;

    this.dockBodyEl.innerHTML = `
      <div class="step-header-row mobile-detail-only">
        <div>
          <div class="step-kicker">Cup Ready · ${this.machine.shortName}</div>
          <h2 class="step-heading">Your ${this.drink.name}</h2>
        </div>
        <button class="focus-btn" id="btn-focus-station">Zoom Cup</button>
      </div>

      <div class="score-hero">
        <div class="score-circle">
          <strong>${ev.score}</strong>
          <span>/ 100</span>
        </div>
        <div class="score-hero-info">
          <div class="flavor-tag ${isWarn ? 'warn' : ''}">${ev.flavorTag}</div>
          <div class="score-hero-meta">
            <strong>${ev.extractionPct}% EY</strong> · ${this.yieldG.toFixed(0)}${unit} in ${this.shotTimeS.toFixed(0)}s
            ${ev.milkScore !== undefined ? ` · Milk ${ev.milkScore}/100` : ''}
          </div>
        </div>
        <button id="btn-serve-expand-notes" class="mobile-compact-only focus-btn">▲ Notes</button>
      </div>

      <div class="machine-callout mobile-detail-only">
        <strong>Tasting Notes:</strong> ${ev.shotDiagnosis}
        ${ev.milkDiagnosis ? `<br /><br /><strong>Milk Texture:</strong> ${ev.milkDiagnosis}` : ''}
      </div>

      <div class="control-box mobile-detail-only">
        <span class="control-label">Next-Shot Dial-In Tip</span>
        <p style="font-size:12.5px; color:var(--ink); line-height:1.45">${ev.nextFix}</p>
        <p class="tip-note"><strong>Cleanup:</strong> ${this.machine.guides.cleanUp}</p>
      </div>
    `;

    this.dockFooterEl.classList.remove('hidden');
    this.dockFooterEl.innerHTML = `
      ${ev.suggestedAction ? `<button id="btn-apply-serve-fix" class="btn-primary accent">${ev.suggestedAction.label}</button>` : ''}
      <div class="btn-row">
        <button id="btn-retry-shot" class="${ev.suggestedAction ? 'btn-secondary' : 'btn-primary accent'}">Brew Again</button>
        <button id="btn-change-gear" class="btn-secondary">Switch Machine</button>
      </div>
    `;

    document.getElementById('btn-serve-expand-notes')?.addEventListener('click', () => {
      this.sound.playClick(640);
      this.setMobileDockExpanded(true);
    });

    document.getElementById('btn-focus-station')!.addEventListener('click', () => {
      this.sound.playClick(640);
      this.collapseMobileDockIfNeeded();
      this.scene.focusStation('serve');
    });

    document.getElementById('btn-apply-serve-fix')?.addEventListener('click', () => {
      this.sound.playClick(760);
      if (ev.suggestedAction) this.applySuggestedAction(ev.suggestedAction);
    });

    document.getElementById('btn-retry-shot')!.addEventListener('click', () => {
      this.sound.playClick(740);
      this.resetSessionState();
      this.goToStep(this.getStepsForSetup()[0].id, false);
    });

    document.getElementById('btn-change-gear')!.addEventListener('click', () => {
      this.sound.playClick(680);
      this.openSetupModal();
    });
  }

  /* ================= SETUP & COACH MODALS ================= */

  private openSetupModal(): void {
    this.setupModalEl.classList.remove('hidden');
    this.renderSetupModalContent();
  }

  private renderSetupModalContent(): void {
    const cap = this.machine.capabilities;
    const grinderTab = document.getElementById('tab-grinder')!;
    grinderTab.classList.toggle('hidden', !cap.canAdjustGrind);
    if (!cap.canAdjustGrind && this.modalTab === 'grinder') {
      this.modalTab = 'machine';
      document.querySelectorAll('.modal-tab').forEach((t) =>
        t.classList.toggle('active', (t as HTMLElement).dataset.tab === 'machine')
      );
    }

    this.modalRecipePreviewEl.textContent = `${this.machine.shortName}${cap.canAdjustGrind ? ` · ${this.grinder.shortName}` : ''} · ${this.drink.shortName}`;

    if (this.modalTab === 'machine') {
      this.setupModalContentEl.innerHTML = `
        <div class="option-grid">
          ${MACHINES.map((m) => {
            const metaParts: string[] = [m.tier];
            if (m.portafilterMm > 0) metaParts.push(`${m.portafilterMm}mm`);
            metaParts.push(m.heatUpLabel);
            return `
            <button class="option-card ${m.id === this.machine.id ? 'selected' : ''}" data-machine="${m.id}">
              <span class="option-meta">${metaParts.join(' · ')}</span>
              <span class="option-title">${m.name}</span>
              <span class="option-desc">${m.tagline}</span>
            </button>`;
          }).join('')}
        </div>
      `;
      this.setupModalContentEl.querySelectorAll<HTMLButtonElement>('[data-machine]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sound.playClick(720);
          this.machine = getMachineById(btn.dataset.machine!);
          this.singleBasketMode = false;
          if (this.machine.hasBuiltInGrinder && this.machine.capabilities.canAdjustGrind) {
            this.grinder = getGrinderById('built-in-bbe');
          } else if (this.machine.capabilities.canAdjustGrind && this.grinder.isBuiltIn) {
            this.grinder = getGrinderById('niche-zero');
          }
          this.recalcRecipe(true);
          this.scene.setMachine(this.machine);
          this.scene.setGrinder(this.grinder);
          this.resetSessionState();
          this.updateHeaderSummary();
          this.renderDrinkBar();
          this.goToStep(this.getStepsForSetup()[0].id, false);
          this.renderSetupModalContent();
        });
      });
    } else if (this.modalTab === 'grinder') {
      const available = GRINDERS.filter((g) => !g.isBuiltIn || this.machine.hasBuiltInGrinder);
      this.setupModalContentEl.innerHTML = `
        <div class="option-grid">
          ${available
            .map(
              (g) => `
            <button class="option-card ${g.id === this.grinder.id ? 'selected' : ''}" data-grinder="${g.id}">
              <span class="option-meta">${g.burrInfo} · ${g.adjustmentType}</span>
              <span class="option-title">${g.name}</span>
              <span class="option-desc">${g.tip}</span>
            </button>`
            )
            .join('')}
        </div>
      `;
      this.setupModalContentEl.querySelectorAll<HTMLButtonElement>('[data-grinder]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sound.playClick(720);
          this.grinder = getGrinderById(btn.dataset.grinder!);
          this.recalcRecipe(true);
          this.scene.setGrinder(this.grinder);
          this.resetSessionState();
          this.updateHeaderSummary();
          this.goToStep(this.getStepsForSetup()[0].id, false);
          this.renderSetupModalContent();
        });
      });
    } else {
      const supported = this.machine.capabilities.supportedDrinks;
      this.setupModalContentEl.innerHTML = `
        <div class="control-label" style="margin-bottom:8px">Coffee Bean Roast Level</div>
        <div class="roast-row">
          ${(['light', 'medium', 'dark'] as RoastLevel[])
            .map((r) => {
              const rp = ROAST_PROFILES[r];
              return `
              <button class="option-card ${r === this.roast ? 'selected' : ''}" data-roast="${r}">
                <span class="option-title">${rp.label}</span>
                <span class="option-meta">${rp.tempC}°C · ${rp.preInfusionS}s PI</span>
              </button>`;
            })
            .join('')}
        </div>

        <div class="control-label" style="margin-bottom:8px">Supported Drinks for ${this.machine.shortName}</div>
        <div class="option-grid">
          ${DRINKS.filter((d) => supported.includes(d.id))
            .map(
              (d) => `
            <button class="option-card ${d.id === this.drink.id ? 'selected' : ''}" data-drink="${d.id}">
              <span class="option-meta">${d.category} · 1:${d.ratio}${d.needsMilk ? ` · +${d.milkVolumeMl}ml milk` : ''}</span>
              <span class="option-title">${d.name}</span>
              <span class="option-desc">${d.description}</span>
            </button>`
            )
            .join('')}
        </div>
      `;

      this.setupModalContentEl.querySelectorAll<HTMLButtonElement>('[data-roast]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sound.playClick(700);
          this.roast = btn.dataset.roast as RoastLevel;
          this.recalcRecipe(true);
          this.scene.setDrink(this.drink, this.roast);
          this.renderCurrentStep();
          this.updateTelemetryStrip();
          this.renderSetupModalContent();
        });
      });

      this.setupModalContentEl.querySelectorAll<HTMLButtonElement>('[data-drink]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sound.playClick(740);
          this.drink = getDrinkById(btn.dataset.drink!);
          this.recalcRecipe(false);
          this.resetSessionState();
          this.updateHeaderSummary();
          this.renderDrinkBar();
          this.goToStep(this.getStepsForSetup()[0].id, false);
          this.renderSetupModalContent();
        });
      });
    }
  }

  private openCoachModal(): void {
    this.coachModalEl.classList.remove('hidden');
    this.renderCoachModalContent();
  }

  private renderCoachModalContent(): void {
    const applicable = TASTE_SYMPTOMS.filter((s) => s.appliesTo(this.machine));
    const sym = applicable.find((s) => s.id === this.selectedSymptomId) ?? applicable[0];
    this.selectedSymptomId = sym.id;
    const action = sym.getAction?.(this.machine, this.grinder, this.grindSetting);

    this.coachModalContentEl.innerHTML = `
      <div class="symptom-grid">
        ${applicable
          .map(
            (s) => `
          <button class="symptom-card ${s.id === sym.id ? 'selected' : ''}" data-csym="${s.id}">
            <strong>${s.label}</strong>
            <span>${s.cue}</span>
          </button>`
          )
          .join('')}
      </div>
      <div class="coach-answer">
        <div style="font-size:12px; color:var(--ink-muted); margin-bottom:6px"><strong>Why it happens:</strong> ${sym.cause}</div>
        <strong>Exact Fix (${this.machine.shortName}${this.machine.capabilities.canAdjustGrind ? ` + ${this.grinder.shortName} @ ${this.grindSetting}` : ''}):</strong><br />
        ${sym.getFix(this.machine, this.grinder, this.recipe, this.grindSetting, this.pidTempC)}
        ${action ? `<div style="margin-top:10px"><button id="btn-apply-coach-fix" class="btn-primary accent">${action.label}</button></div>` : ''}
      </div>
    `;

    this.coachModalContentEl.querySelectorAll<HTMLButtonElement>('[data-csym]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.playClick(640);
        this.selectedSymptomId = btn.dataset.csym!;
        this.renderCoachModalContent();
      });
    });

    document.getElementById('btn-apply-coach-fix')?.addEventListener('click', () => {
      this.sound.playClick(760);
      if (action) this.applySuggestedAction(action);
    });
  }

  /* ================= DEMAND-DRIVEN PHYSICS TICK (0% IDLE CPU!) ================= */

  private simTick = (now: number): void => {
    this.simRafId = null;
    const dt = Math.min(0.25, Math.max(0.001, (now - this.lastFrameTs) / 1000));
    this.lastFrameTs = now;

    if (this.isGrinding) {
      // Realistic differentiated grind speeds (manual J-Ultra feels more tactile than electric burrs!)
      const rate = this.grinder.isManual ? 2.6 : 5.2;
      this.doseG = Math.min(this.recipe.doseG + 2.5, this.doseG + rate * dt);
      if (this.doseG >= this.recipe.doseG && this.doseG - rate * dt < this.recipe.doseG) {
        this.sound.playCueBeep(true);
        if (this.autoStopGrindAtTarget) {
          this.doseG = this.recipe.doseG;
          this.stopGrinding();
          this.showToast(`Dosed ${this.recipe.doseG}g ✓`);
        }
      }
      this.updateStepLiveDOM();
    }

    if (this.isTamping && !this.tampDone) {
      this.tampProgress = Math.min(1, this.tampProgress + dt * 1.45);
      if (this.tampProgress >= 1) {
        this.tampDone = true;
        this.isTamping = false;
        this.sound.playTampThunk();
        this.completedSteps.add('prep');
        this.renderStepRail();
        this.renderPrepStep();
      } else {
        this.updateStepLiveDOM();
      }
    }

    // Realistic post-stop drip carryover (1.2g solenoid / 2.2g non-solenoid over ~1.3s!)
    if (!this.isPulling && this.carryoverRemainingG > 0.04) {
      const drip = Math.min(this.carryoverRemainingG, dt * 1.45);
      this.carryoverRemainingG -= drip;
      this.yieldG += drip;
      this.updateStepLiveDOM();
    }

    if (this.isPulling) {
      this.shotTimeS += dt;
      const cap = this.machine.capabilities;
      const isJura = this.machine.controlStyle === 'jura-e8';
      const isNespresso = this.machine.controlStyle === 'nespresso-essenza';
      const isFlair = this.machine.controlStyle === 'flair-lever';
      const isAuto = isJura || isNespresso;

      if (isJura) {
        // Real Jura E8 4-stage cycle: Internal Grind (0-2.4s) -> Servo Tamp (2.4-3.5s) -> P.E.P. Pulse Extraction -> Full Auto Fine-Foam Milk!
        if (this.shotTimeS < 2.4) {
          this.pressureBar = 0;
          this.flowRate = 0;
        } else if (this.shotTimeS < 3.5) {
          if (this.juraStage === 'grind') {
            this.juraStage = 'servo';
            this.sound.stopGrinder();
            this.sound.playBrewUnitServo(1.1);
            this.showToast('Jura E8: Compressing brew unit...');
          }
          this.pressureBar = 0;
          this.flowRate = 0;
        } else if (this.juraStage === 'milk') {
          // Dedicated Auto Fine-Foam Frothing phase AFTER espresso finishes!
          this.pressureBar = 0;
          this.flowRate = 0;
          this.juraMilkTimer += dt;
          this.pourProgress = Math.min(1, this.juraMilkTimer / 3.6);
          this.sound.updateSteam('vortex', 60, dt);
          if (this.juraMilkTimer >= 3.6) {
            this.juraMilkDone = true;
            this.togglePullShot();
          }
        } else {
          if (this.juraStage === 'servo') {
            this.juraStage = 'pep';
            this.sound.startPump('vibration', 'jura-e8');
            this.showToast('Jura E8: P.E.P. Pulse Extraction...');
          }
          const pepPulse = Math.sin(this.shotTimeS * 7.8) > -0.15 ? 1.0 : 0.22;
          this.pressureBar = 8.6 * (0.45 + 0.55 * pepPulse);
          this.peakPressureBar = Math.max(this.peakPressureBar, this.pressureBar);
          const strengthFlowFactor = 1.12 - (this.autoStrength - 1) * 0.035;
          this.flowRate = (this.recipe.yieldG / 17.0) * strengthFlowFactor * (0.55 + 0.65 * pepPulse);
          this.yieldG += this.flowRate * dt;
          this.sound.updatePump(this.pressureBar, this.flowRate, false, pepPulse);

          if (this.yieldG >= this.recipe.yieldG) {
            this.yieldG = this.recipe.yieldG;
            if (this.drink.needsMilk) {
              this.juraStage = 'milk';
              this.sound.stopPump(false, false);
              this.sound.startSteam('thermocoil');
              this.showToast('Jura E8: Auto Fine-Foam Frothing...');
            } else {
              this.togglePullShot();
            }
          }
        }
      } else {
        const doseResistOffset = cap.canAdjustGrind ? (this.recipe.doseG - this.doseG) * 0.16 : 0;
        const grindErr = cap.canAdjustGrind
          ? computeGrindError(this.grindSetting, this.recipe.idealGrindSetting, this.grinder) + doseResistOffset
          : 0;
        const channeling = Math.max(0, 1 - this.getPuckIntegrity());
        const canImmediate9Bar =
          this.machine.controlStyle === 'gaggia-rockers' || this.machine.controlStyle === 'linea-paddle';
        const autoPIDuration = this.machine.hasFlowControl
          ? 0
          : isNespresso
          ? 1.1
          : canImmediate9Bar
          ? 0.4
          : this.machine.capabilities.canManualPreInfuse
          ? Math.min(7, this.recipe.preInfusionS)
          : 1.6;
        const paddleFactor = cap.canProfilePressure ? this.flowPaddlePos : 1.0;

        const inPreInfusion =
          (this.manualPreInfuseHeld && this.shotTimeS < 11) ||
          (!this.manualPreInfuseHeld && this.shotTimeS < autoPIDuration);

        let targetBar = isNespresso ? 11.5 : 9.0;
        if (inPreInfusion) {
          this.preInfusionHeldS = this.shotTimeS;
          targetBar = 2.6 + Math.min(1, this.shotTimeS / 6) * 1.1;
        } else if (cap.canProfilePressure) {
          // 0.0 = 0.5 bar true zero-flow bloom; 1.0 = clean 9.0 bar rotary/lever cap (no 9.9 overshoot!)
          const baseCap = Math.max(4.5, Math.min(9.2, 9.0 - grindErr * 1.8 - channeling * 1.6));
          targetBar = 0.4 + paddleFactor * (baseCap - 0.4);
          if (targetBar < 3.6 && this.shotTimeS < 12) {
            this.preInfusionHeldS = Math.max(this.preInfusionHeldS, this.shotTimeS);
          }
        } else {
          const resistanceBar = (isNespresso ? 11.5 : 9.0) - grindErr * 2.1 - channeling * 1.8;
          targetBar = Math.max(2.2, Math.min(12.2, resistanceBar));
        }

        this.pressureBar += (targetBar - this.pressureBar) * Math.min(1, dt * 4.8);
        this.peakPressureBar = Math.max(this.peakPressureBar, this.pressureBar);

        // True choking when grind is severely too fine / overdosed!
        const isChoked = !isAuto && grindErr < -0.95 && channeling < 0.35;
        const isBloomingZeroFlow = cap.canProfilePressure && this.pressureBar < 1.3;

        if (isChoked || isBloomingZeroFlow) {
          this.flowRate = isChoked ? 0.01 : 0.02;
          if (isChoked) this.pressureBar = Math.min(12.0, this.pressureBar + dt * 2.5);
        } else if (this.shotTimeS > (isNespresso ? 1.1 : canImmediate9Bar ? 1.4 : 2.5)) {
          const targetDur = isNespresso
            ? this.drink.id === 'lungo'
              ? 24
              : this.drink.id === 'ristretto'
              ? 12
              : 16
            : (this.recipe.timeMinS + this.recipe.timeMaxS) / 2 - 2.5;
          const baseFlow = this.recipe.yieldG / Math.max(8, targetDur);
          const grindMul = Math.pow(1.48, grindErr);
          const channelBoost = 1 + channeling * 0.65;
          const pressureMul = Math.max(0.08, this.pressureBar / 9.0);
          this.flowRate = Math.max(0.03, Math.min(5.2, baseFlow * grindMul * channelBoost * pressureMul));
          this.yieldG += this.flowRate * dt;
        } else {
          this.flowRate = 0.04;
        }

        this.sound.updatePump(this.pressureBar, this.flowRate, inPreInfusion, 1.0);
      }

      this.chartSampleTimer += dt;
      if (this.chartSampleTimer >= 0.16) {
        this.chartSampleTimer = 0;
        this.telemetryChart?.push(this.shotTimeS, this.pressureBar, this.flowRate);
      }

      if (this.yieldG >= this.recipe.yieldG - 1.5 && this.yieldG - this.flowRate * dt < this.recipe.yieldG - 1.5) {
        this.sound.playCueBeep(true);
      }

      const hitFlairLimit = isFlair && this.yieldG >= 60;
      if (
        (!isJura && isAuto && this.yieldG >= this.recipe.yieldG) ||
        hitFlairLimit ||
        this.yieldG >= this.recipe.yieldG * 2.1 ||
        this.shotTimeS >= 65
      ) {
        if (hitFlairLimit) this.showToast('Flair 58 chamber bottomed out (~60g max stroke)');
        this.togglePullShot();
      }

      this.updateStepLiveDOM();
    }

    if (this.isHotWater) {
      this.pourProgress = Math.min(1, this.pourProgress + dt * 0.25);
      if (this.pourProgress >= 1) {
        this.isHotWater = false;
        this.sound.stopSteam();
        this.showToast('Hot Water Filled ✓');
        if (this.currentStep === 'pull') this.renderPullStep();
      }
    }

    if (this.isSteaming) {
      this.updateSteamZone();
      const power = Math.max(1.2, this.machine.steamPower || 1.6);
      // Real physics: 45ml Cortado heats much faster than a 195ml Latte!
      const volMl = this.drink.needsMilk ? this.drink.milkVolumeMl : 120;
      const volScale = Math.max(0.65, Math.min(1.9, 120 / Math.max(45, volMl)));
      const heatRate = (this.steamZone === 'high' ? 1.8 : 3.2) * (0.68 + power * 0.28) * volScale;
      this.milkTempC = Math.min(82, this.milkTempC + heatRate * dt);

      if (this.steamZone === 'stretch') {
        this.milkStretchS += dt;
        if (this.milkTempC > 37) {
          this.milkLateStretchS += dt;
        }
      } else if (this.steamZone === 'vortex') {
        this.milkVortexS += dt;
      } else if (this.steamZone === 'screech') {
        this.milkScreechS += dt;
      } else if (this.steamZone === 'high') {
        this.milkSplatterS += dt;
      }

      this.sound.updateSteam(this.steamZone, this.milkTempC, dt);

      const targetTemp = this.autoSteamMode
        ? this.autoTempLevel === 1
          ? 55
          : this.autoTempLevel === 2
          ? 60
          : 65
        : this.drink.needsMilk
        ? this.drink.targetTempC
        : 60;
      if (this.milkTempC >= targetTemp && this.milkTempC - heatRate * dt < targetTemp) {
        this.sound.playCueBeep(true);
      }

      if ((this.autoSteamMode && this.milkTempC >= targetTemp) || this.milkTempC >= 80) {
        this.toggleSteam();
      }
      this.updateStepLiveDOM();
    }

    if (this.pourActive) {
      this.pourProgress = Math.min(1, this.pourProgress + dt * 0.65);
      if (this.pourProgress >= 1) this.pourActive = false;
    }

    this.updateTelemetryStrip();
    this.syncScene();

    if (this.isSimActive()) {
      this.simRafId = requestAnimationFrame(this.simTick);
    }
  };

  private updateStepLiveDOM(): void {
    const unit = this.recipe.unitLabel;
    if (this.currentStep === 'grind') {
      const lbl = document.getElementById('dose-val-label');
      const bar = document.getElementById('dose-bar');
      const nextBtn = document.getElementById('btn-next-prep');
      if (lbl) lbl.textContent = `${this.doseG.toFixed(1)}g / ${this.recipe.doseG}g`;
      if (bar) {
        const pct = Math.min(100, (this.doseG / this.recipe.doseG) * 100);
        bar.style.width = `${pct}%`;
        bar.classList.toggle('sage', pct >= 95);
      }
      if (nextBtn) nextBtn.classList.toggle('hidden', this.doseG < this.recipe.doseG - 1);
    } else if (this.currentStep === 'prep') {
      const wPct = Math.round(this.wdtProgress * 100);
      const wLbl = document.getElementById('wdt-pct');
      const wBar = document.getElementById('wdt-bar');
      if (wLbl) wLbl.textContent = `${wPct}% Even`;
      if (wBar) {
        wBar.style.width = `${wPct}%`;
        wBar.classList.toggle('sage', wPct >= 90);
      }
      const tPct = Math.round(this.tampProgress * 100);
      const tLbl = document.getElementById('tamp-pct');
      const tBar = document.getElementById('tamp-bar');
      if (tLbl) tLbl.textContent = this.tampDone ? 'Locked Flat ✓' : `${tPct}%`;
      if (tBar) tBar.style.width = `${tPct}%`;
    } else if (this.currentStep === 'pull') {
      const lbl = document.getElementById('pull-yield-label');
      const bar = document.getElementById('pull-bar');
      const phaseEl = document.getElementById('shot-visual-phase');
      const phaseMiniEl = document.getElementById('shot-visual-phase-mini');
      const phaseDot = document.getElementById('compact-phase-dot');
      const stageText = this.getExtractionStageLabel();
      if (lbl) lbl.textContent = `${this.yieldG.toFixed(1)}${unit} / ${this.recipe.yieldG}${unit} · ${this.shotTimeS.toFixed(1)}s`;
      if (phaseEl) phaseEl.textContent = stageText;
      if (phaseMiniEl) phaseMiniEl.textContent = stageText;
      if (phaseDot) phaseDot.classList.toggle('live', this.isPulling);
      if (bar) {
        bar.style.width = `${Math.min(100, (this.yieldG / this.recipe.yieldG) * 100)}%`;
        bar.classList.toggle('sage', this.yieldG >= this.recipe.yieldG * 0.9);
      }
    } else if (this.currentStep === 'steam') {
      const badge = document.getElementById('steam-zone-badge');
      if (badge) {
        badge.className = `steam-zone-badge ${this.steamZone}`;
        badge.innerHTML = `${this.getSteamZoneText()}<span class="steam-wave ${this.isSteaming ? 'active' : ''} ${this.steamZone}"><span></span><span></span><span></span><span></span></span>`;
      }
      const targetTemp = this.autoSteamMode
        ? this.autoTempLevel === 1
          ? 55
          : this.autoTempLevel === 2
          ? 60
          : 65
        : this.drink.needsMilk
        ? this.drink.targetTempC
        : 60;
      const sVal = document.getElementById('stretch-val');
      const tVal = document.getElementById('milk-temp-val');
      const tBar = document.getElementById('milk-temp-bar');
      if (sVal) sVal.textContent = `${this.milkStretchS.toFixed(1)}s`;
      if (tVal) tVal.textContent = `${this.milkTempC.toFixed(0)}°C / ${targetTemp}°C`;
      if (tBar) {
        tBar.style.width = `${Math.min(100, ((this.milkTempC - 4) / 68) * 100)}%`;
        tBar.className = `progress-fill ${this.milkTempC > 68 ? 'alert' : this.milkTempC >= 55 ? 'sage' : ''}`;
      }
    }
  }

  private getPuckIntegrity(): number {
    if (!this.machine.capabilities.requiresPuckPrep) return 1;
    // Honest physics: skipping WDT & Tamp causes real uneven density & visible channeling!
    return Math.max(0.28, this.wdtProgress * 0.55 + (this.tampDone ? 1 : this.tampProgress) * 0.45);
  }

  private getExtractionStageLabel(): string {
    if (!this.powerOn) return 'Standby (OFF)';
    if (!this.isPulling) return this.shotFinished ? 'Shot Complete' : 'Ready to Pull';
    if (this.machine.controlStyle === 'jura-e8') {
      if (this.juraStage === 'grind') return 'Internal Conical Grinding';
      if (this.juraStage === 'servo') return 'Brew Unit Compressing';
      if (this.juraStage === 'milk') return 'Auto Fine-Foam Frothing';
      return 'P.E.P. Pulse Extraction';
    }
    if (this.machine.controlStyle === 'nespresso-essenza') {
      return this.shotTimeS < 1.1 ? 'Piercing & Pre-Wetting Pod' : '19-Bar Crema Extraction';
    }
    if (this.manualPreInfuseHeld) return `Holding Pre-Infusion (${this.shotTimeS.toFixed(1)}s)`;
    if (this.flowRate <= 0.02 && this.pressureBar > 9.5 && this.shotTimeS > 3) return '⚠ Choked — Too Fine!';
    if (this.pressureBar < 3.6 && this.shotTimeS < 11) return 'Pre-Infusion Blooming';
    if (this.yieldG < 3.5) return this.portafilterStyle === 'bottomless' ? 'Beading & Coalescing' : 'First Drops';
    const puckIntegrity = this.getPuckIntegrity();
    if (1 - puckIntegrity > 0.42 && this.portafilterStyle === 'bottomless') return '⚠ Channeling Spray!';
    const yRatio = this.yieldG / Math.max(1, this.recipe.yieldG);
    if (yRatio < 0.78) return this.portafilterStyle === 'bottomless' ? 'Tiger-Striped Mouse-Tail' : 'Twin Honey Streams';
    return 'Blonding — Watch Scale';
  }

  private updateTelemetryStrip(): void {
    const showDose = this.currentStep === 'grind' || this.currentStep === 'prep';
    const unit = showDose ? 'g' : this.recipe.unitLabel;
    this.teleWeightEl.textContent = `${(showDose ? this.doseG : this.yieldG).toFixed(1)}${unit}`;
    this.teleTimeEl.textContent = this.formatTimer(this.shotTimeS);
    this.telePressureEl.textContent = `${this.pressureBar.toFixed(1)} bar`;
    this.telePressureEl.className = `tele-val ${this.pressureBar >= 7.5 && this.pressureBar <= 10.5 ? 'sweet' : this.pressureBar > 11 ? 'hot' : ''}`;

    if (!this.powerOn) {
      this.teleTempEl.textContent = 'OFF';
      this.teleTempEl.className = 'tele-val';
    } else if (this.currentStep === 'steam') {
      this.teleTempEl.textContent = `${this.milkTempC.toFixed(0)}°C`;
      this.teleTempEl.className = `tele-val ${this.milkTempC > 68 ? 'hot' : this.milkTempC >= 55 ? 'sweet' : ''}`;
    } else {
      this.teleTempEl.textContent = `${this.pidTempC}°C`;
      this.teleTempEl.className = 'tele-val';
    }
  }

  private syncScene(): void {
    const g = this.grinder;
    const dialNorm = (this.grindSetting - g.dialMin) / Math.max(0.01, g.dialMax - g.dialMin);
    const puckIntegrity = this.getPuckIntegrity();

    this.scene.updateVisualState({
      stage: this.currentStep as CameraStage,
      powerOn: this.powerOn,
      portafilterStyle: this.portafilterStyle,
      capsuleOpen: this.capsuleOpen,
      grindProgress: Math.min(1, this.doseG / Math.max(1, this.recipe.doseG)),
      isGrinding: this.isGrinding,
      grindDialNorm: dialNorm,
      wdtProgress: this.wdtProgress,
      wdtAngle: this.wdtAngle,
      wdtActive: this.wdtActive,
      tampProgress: this.tampProgress,
      isTamping: this.isTamping,
      portafilterLocked: this.currentStep === 'pull' || this.currentStep === 'steam' || this.currentStep === 'serve',
      isPulling: this.isPulling,
      isHotWater: this.isHotWater,
      pressureBar: this.pressureBar,
      flowRate: this.flowRate,
      yieldRatio: this.yieldG / Math.max(1, this.recipe.yieldG),
      channelingSeverity: Math.max(0, 1 - puckIntegrity),
      flowPaddlePos: this.flowPaddlePos,
      isSteaming: this.isSteaming,
      steamDepth: this.steamDepth,
      milkStretchRatio: Math.min(1, this.milkStretchS / Math.max(2, this.drink.stretchSecondsMax || 4)),
      milkTempC: this.milkTempC,
      steamZone: this.steamZone,
      pourProgress: this.pourProgress,
      scaleGrams: this.yieldG,
      scaleSeconds: this.shotTimeS,
      pidTempC: this.pidTempC,
    });
  }

  private formatTimer(sec: number): string {
    const mins = Math.floor(sec / 60);
    const rem = Math.floor(sec % 60);
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
}

new CoffeeCoachApp();
