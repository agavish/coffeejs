import { DrinkSpec, ROAST_PROFILES, RoastLevel } from './drinks';
import { GrinderSpec } from './grinders';
import { MachineSpec } from './machines';

export interface TargetRecipe {
  doseG: number;
  yieldG: number;
  ratio: number;
  tempC: number;
  preInfusionS: number;
  timeMinS: number;
  timeMaxS: number;
  idealGrindSetting: number;
  unitLabel: 'g' | 'ml';
}

export function computeTargetRecipe(
  machine: MachineSpec,
  grinder: GrinderSpec,
  drink: DrinkSpec,
  roast: RoastLevel,
  autoStrength = 6
): TargetRecipe {
  const rp = ROAST_PROFILES[roast];

  // Authentic Nespresso OriginalLine capsule volumes & timings (25ml Ristretto / 40ml Espresso / 110ml Lungo)
  if (machine.capabilities.automation === 'capsule') {
    const yieldMl = drink.id === 'ristretto' ? 25 : drink.id === 'lungo' ? 110 : 40;
    const timeMinS = drink.id === 'ristretto' ? 10 : drink.id === 'lungo' ? 22 : 14;
    const timeMaxS = drink.id === 'ristretto' ? 15 : drink.id === 'lungo' ? 30 : 20;
    return {
      doseG: 6,
      yieldG: yieldMl,
      ratio: +(yieldMl / 6).toFixed(1),
      tempC: 90,
      preInfusionS: 1,
      timeMinS,
      timeMaxS,
      idealGrindSetting: grinder.idealMediumSetting,
      unitLabel: 'ml',
    };
  }

  // Authentic Jura E8 variable brewing unit (6g–16g scaled by 1–8 Bean Aroma Strength) + P.E.P. cycle timing
  if (machine.capabilities.automation === 'super-auto') {
    const strengthClamped = Math.max(1, Math.min(8, autoStrength));
    const doseG = Math.round(6 + ((strengthClamped - 1) / 7) * 10); // 6g (1 bean) -> 16g (8 beans)
    const yieldMl =
      drink.id === 'ristretto'
        ? 25
        : drink.id === 'lungo'
        ? 90
        : drink.id === 'americano'
        ? 45
        : 45;
    const timeMinS = drink.id === 'lungo' ? 24 : 18;
    const timeMaxS = drink.id === 'lungo' ? 34 : 26;
    return {
      doseG,
      yieldG: yieldMl,
      ratio: +(yieldMl / Math.max(1, doseG)).toFixed(1),
      tempC: rp.tempC,
      preInfusionS: 2,
      timeMinS,
      timeMaxS,
      idealGrindSetting: grinder.idealMediumSetting,
      unitLabel: 'ml',
    };
  }

  const doseG = machine.recommendedDoseG;
  // Keep Ristretto concentrated (1.2–1.5) even on light roasts so it doesn't drift into a standard shot
  const rawRatio = drink.id === 'ristretto'
    ? Math.min(1.5, Math.max(1.2, drink.ratio + rp.ratioOffset * 0.4))
    : Math.max(1.2, drink.ratio + rp.ratioOffset);
  const ratio = +rawRatio.toFixed(1);
  const yieldG = Math.round(doseG * ratio);

  // Portafilter size adjusts grind slightly (58mm needs slightly finer than 54mm/51mm)
  const pfOffset = machine.portafilterMm === 58 ? -0.25 : machine.portafilterMm === 51 ? 0.35 : 0;
  // Lungo slightly coarser, ristretto slightly finer
  const drinkOffset = drink.id === 'lungo' ? 0.3 : drink.id === 'ristretto' ? -0.2 : 0;
  const normalizedDelta = rp.grindOffsetUnits + pfOffset + drinkOffset;

  const rawIdeal = grinder.idealMediumSetting + normalizedDelta / grinder.stepSensitivity;
  const clamped = Math.max(grinder.dialMin, Math.min(grinder.dialMax, rawIdeal));
  const snapped = Math.round(clamped / grinder.dialStep) * grinder.dialStep;
  const idealGrindSetting = +snapped.toFixed(2);

  return {
    doseG,
    yieldG,
    ratio,
    tempC: rp.tempC,
    preInfusionS: rp.preInfusionS,
    timeMinS: drink.targetTimeMin,
    timeMaxS: drink.targetTimeMax,
    idealGrindSetting,
    unitLabel: 'g',
  };
}

export interface SuggestedAction {
  label: string;
  grindSetting?: number;
  tempDelta?: number;
  strengthDelta?: number;
  jumpToStep: 'grind' | 'prep' | 'pull' | 'steam';
}

export interface ShotEvaluation {
  score: number; // 0-100
  extractionPct: number; // ~14-24%
  flavorTag: 'Balanced & Sweet' | 'Sour / Under-Extracted' | 'Bitter / Over-Extracted' | 'Channeled (Sour + Bitter)' | 'Thin / Fast';
  channelingRisk: number; // 0-1
  shotDiagnosis: string;
  milkScore?: number;
  milkDiagnosis?: string;
  nextFix: string;
  suggestedAction?: SuggestedAction;
}

export interface SimulationResult {
  grindSetting: number;
  doseG: number;
  pidTempC: number;
  autoStrength?: number;
  wdtQuality: number; // 0-1
  tampQuality: number; // 0-1
  yieldG: number;
  shotTimeS: number;
  peakPressureBar: number;
  preInfusionS: number;
  usedPressureProfile?: boolean;
  channelingSeverity: number; // 0-1
  milkStretchS: number;
  milkLateStretchS?: number; // seconds stretched above 37C (causes macro bubbles!)
  milkVortexS: number;
  milkScreechS: number;
  milkSplatterS?: number; // seconds splattering above milk surface
  milkTempC: number;
  didSteamMilk: boolean;
  didAutoMilk?: boolean;
}

/**
 * Computes normalized grind error:
 * negative = too fine (slower / higher pressure)
 * 0 = dead on ideal
 * positive = too coarse (faster / lower pressure)
 */
export function computeGrindError(
  setting: number,
  idealSetting: number,
  grinder: GrinderSpec
): number {
  return (setting - idealSetting) * grinder.stepSensitivity;
}

export function evaluateShot(
  sim: SimulationResult,
  recipe: TargetRecipe,
  machine: MachineSpec,
  grinder: GrinderSpec,
  drink: DrinkSpec
): ShotEvaluation {
  const cap = machine.capabilities;
  const isCapsule = cap.automation === 'capsule';
  const isSuperAuto = cap.automation === 'super-auto';

  // Temperature effect on Extraction Yield (+0.35% EY per +1°C above target)
  const tempDelta = cap.canAdjustTemp ? sim.pidTempC - recipe.tempC : 0;

  // For manual/semi-auto machines with long blooming/pre-infusion, subtract extra bloom time (>3s)
  // so textbook 8s bloom -> 9 bar -> 6 bar taper on Bianca/Flair is REWARDED instead of penalized!
  const bloomCreditS = !isCapsule && !isSuperAuto ? Math.max(0, Math.min(8, sim.preInfusionS - 3)) : 0;
  const effectiveTimeS = Math.max(1, sim.shotTimeS - bloomCreditS * 0.7);
  const midTime = (recipe.timeMinS + recipe.timeMaxS) / 2;
  const timeDelta = effectiveTimeS - midTime;
  const yieldErrRatio = Math.abs(sim.yieldG - recipe.yieldG) / Math.max(1, recipe.yieldG);

  // Automated machines (Nespresso / Jura E8) have their own calibrated scoring & coaching (zero phantom grinder tips!)
  if (isCapsule || isSuperAuto) {
    const strengthFactor = isSuperAuto ? ((sim.autoStrength ?? 6) - 5.5) * 0.35 : 0;
    const rawEY = 20.1 + timeDelta * 0.12 + tempDelta * 0.32 + strengthFactor - yieldErrRatio * 4.5;
    const extractionPct = +Math.max(16.0, Math.min(23.2, rawEY)).toFixed(1);

    let shotScore = 98;
    shotScore -= Math.min(24, Math.abs(timeDelta) * 1.4);
    shotScore -= Math.min(34, yieldErrRatio * 80);
    if (isSuperAuto && (sim.autoStrength ?? 6) <= 2) shotScore -= 8;
    shotScore = Math.round(Math.max(35, Math.min(100, shotScore)));

    let flavorTag: ShotEvaluation['flavorTag'] = 'Balanced & Sweet';
    let shotDiagnosis = isCapsule
      ? `Crisp 19-bar capsule extraction (${sim.yieldG.toFixed(0)}ml in ${sim.shotTimeS.toFixed(0)}s, ${extractionPct}% EY) with dense crema.`
      : `Balanced P.E.P. extraction (${recipe.doseG}g internal dose → ${sim.yieldG.toFixed(0)}ml in ${sim.shotTimeS.toFixed(0)}s, ${extractionPct}% EY).`;
    let nextFix = isCapsule
      ? `Your ${drink.shortName} capsule hit the sweet spot. Try a darker-intensity pod for milk drinks or pre-warm your demitasse.`
      : `Jura E8 Aroma Strength ${sim.autoStrength ?? 6}/8 delivered a balanced cup—save this setting for daily 1-touch pulls.`;
    let suggestedAction: SuggestedAction | undefined;

    if (yieldErrRatio > 0.18) {
      const tooShort = sim.yieldG < recipe.yieldG;
      flavorTag = tooShort ? 'Sour / Under-Extracted' : 'Bitter / Over-Extracted';
      shotDiagnosis = tooShort
        ? `Stopped early at ${sim.yieldG.toFixed(0)}ml (target ${recipe.yieldG}ml)—let the full automated cycle finish for full sweetness.`
        : `Over-ran to ${sim.yieldG.toFixed(0)}ml (target ${recipe.yieldG}ml)—diluted, slightly bitter tail crept into the cup.`;
      nextFix = `Let ${machine.shortName} run uninterrupted to ${recipe.yieldG}ml.`;
      suggestedAction = { label: `Re-Brew Full ${recipe.yieldG}ml`, jumpToStep: 'pull' };
    } else if (isSuperAuto && (sim.autoStrength ?? 6) <= 2) {
      flavorTag = 'Thin / Fast';
      shotDiagnosis = `Low bean strength (${sim.autoStrength}/8, ~${recipe.doseG}g dose) brewed a light, tea-like cup (${extractionPct}% EY).`;
      nextFix = `Increase Jura Aroma Strength to 5–6 beans for a richer ~13g internal puck.`;
      suggestedAction = { label: 'Bump Strength +2 Beans & Re-Brew', strengthDelta: 2, jumpToStep: 'pull' };
    }

    let milkScore: number | undefined;
    let milkDiagnosis: string | undefined;
    let finalScore = shotScore;
    if (isSuperAuto && drink.needsMilk && sim.didAutoMilk) {
      milkScore = 92;
      milkDiagnosis = `Jura Auto Fine-Foam delivered silky ${drink.shortName.toLowerCase()} microfoam at ~60°C with zero manual steaming required.`;
      finalScore = Math.round(shotScore * 0.65 + milkScore * 0.35);
    }

    return {
      score: finalScore,
      extractionPct,
      flavorTag,
      channelingRisk: 0.05,
      shotDiagnosis,
      milkScore,
      milkDiagnosis,
      nextFix,
      suggestedAction,
    };
  }

  // Semi-Auto / Prosumer / Manual Lever Espresso Physics
  const grindErr = computeGrindError(sim.grindSetting, recipe.idealGrindSetting, grinder);
  const puckIntegrity = sim.wdtQuality * 0.55 + sim.tampQuality * 0.45;
  const channelingRisk = Math.max(0, Math.min(1, 1 - puckIntegrity));

  // Reward authentic pressure profiling / blooming on flow-control & lever machines
  const profileBonus =
    cap.canProfilePressure && (sim.usedPressureProfile || sim.preInfusionS >= 4) && sim.peakPressureBar >= 6 && sim.peakPressureBar <= 9.6
      ? 4
      : 0;

  // Simulated extraction yield % (sweet spot 18.5% - 21.5%)
  const rawEY =
    20.0 +
    timeDelta * 0.16 -
    grindErr * 0.78 +
    tempDelta * 0.35 +
    (sim.yieldG - recipe.yieldG) * 0.075 -
    channelingRisk * 1.5;
  const extractionPct = +Math.max(13.5, Math.min(25.0, rawEY)).toFixed(1);

  let shotScore = 100 + profileBonus;
  shotScore -= Math.min(30, Math.abs(timeDelta) * 1.85);
  shotScore -= Math.min(28, yieldErrRatio * 75);
  shotScore -= Math.min(26, channelingRisk * 34);
  if (Math.abs(tempDelta) >= 3) {
    shotScore -= Math.min(12, (Math.abs(tempDelta) - 2) * 3.5);
  }
  if (sim.doseG < recipe.doseG - 1.5 || sim.doseG > recipe.doseG + 1.5) {
    shotScore -= 10;
  }
  shotScore = Math.round(Math.max(18, Math.min(100, shotScore)));

  let flavorTag: ShotEvaluation['flavorTag'] = 'Balanced & Sweet';
  let shotDiagnosis = `Syrupy, sweet extraction (${extractionPct}% EY) right in your ${recipe.yieldG}g / ${recipe.timeMinS}–${recipe.timeMaxS}s sweet spot!`;
  let nextFix = `Write down ${grinder.shortName} @ ${sim.grindSetting} (${sim.pidTempC}°C) for this bag—your recipe is locked in.`;
  let suggestedAction: SuggestedAction | undefined;

  if (channelingRisk > 0.42) {
    flavorTag = 'Channeled (Sour + Bitter)';
    shotDiagnosis = 'Uneven puck density let pressurized water tunnel through—tastes hollow, sharp, and dry at the same time.';
    nextFix = 'Swirl the WDT needles bottom-to-top to break clumps, then press a dead-level tamp before locking in.';
    suggestedAction = { label: 'Fix Puck Prep (WDT & Tamp)', jumpToStep: 'prep' };
  } else if (sim.shotTimeS < recipe.timeMinS - 4 || extractionPct < 18.0) {
    flavorTag = sim.shotTimeS < 17 ? 'Thin / Fast' : 'Sour / Under-Extracted';
    const tempNote = tempDelta <= -3 ? ` (brew temp ${sim.pidTempC}°C was also cool)` : '';
    shotDiagnosis = `Shot ran fast/under-extracted (${sim.shotTimeS.toFixed(0)}s, ${extractionPct}% EY)${tempNote}—acids extracted before sugars had time to dissolve.`;
    const finerTarget = Math.max(grinder.dialMin, +(sim.grindSetting - grinder.dialStep * 2).toFixed(2));
    nextFix = `Adjust ${grinder.shortName} finer (${sim.grindSetting} → ${finerTarget}) so water meets more puck resistance.`;
    suggestedAction = {
      label: `Set ${grinder.shortName} Finer (${finerTarget}) & Re-Pull`,
      grindSetting: finerTarget,
      tempDelta: tempDelta <= -3 ? 2 : 0,
      jumpToStep: 'pull',
    };
  } else if (effectiveTimeS > recipe.timeMaxS + 5 || extractionPct > 22.0) {
    flavorTag = 'Bitter / Over-Extracted';
    const tempNote = tempDelta >= 3 ? ` (brew temp ${sim.pidTempC}°C ran hot)` : '';
    shotDiagnosis = `Shot ran slow/over-extracted (${sim.shotTimeS.toFixed(0)}s, ${extractionPct}% EY)${tempNote}—astringent bitter compounds crept into the finish.`;
    const coarserTarget = Math.min(grinder.dialMax, +(sim.grindSetting + grinder.dialStep * 2).toFixed(2));
    nextFix = `Adjust ${grinder.shortName} coarser (${sim.grindSetting} → ${coarserTarget}) or cut the shot earlier at ${recipe.yieldG}g.`;
    suggestedAction = {
      label: `Set ${grinder.shortName} Coarser (${coarserTarget}) & Re-Pull`,
      grindSetting: coarserTarget,
      tempDelta: tempDelta >= 3 ? -2 : 0,
      jumpToStep: 'pull',
    };
  } else if (yieldErrRatio > 0.16) {
    flavorTag = sim.yieldG < recipe.yieldG ? 'Sour / Under-Extracted' : 'Bitter / Over-Extracted';
    shotDiagnosis = `Yield landed at ${sim.yieldG.toFixed(0)}g instead of ${recipe.yieldG}g—ratio drifted from 1:${recipe.ratio}.`;
    nextFix = `Stop the ${machine.shortName} ~2g early (around ${Math.max(10, recipe.yieldG - 2)}g) so post-stop drips land right on ${recipe.yieldG}g.`;
    suggestedAction = { label: `Re-Pull to ${recipe.yieldG}g Target`, jumpToStep: 'pull' };
  }

  let milkScore: number | undefined;
  let milkDiagnosis: string | undefined;
  let finalScore = shotScore;

  if (drink.needsMilk && sim.didSteamMilk) {
    let mScore = 100;
    const tempErr = Math.abs(sim.milkTempC - drink.targetTempC);
    if (sim.milkTempC > 68) {
      mScore -= 36;
    } else {
      mScore -= Math.min(30, tempErr * 1.8);
    }

    const stretchMid = (drink.stretchSecondsMin + drink.stretchSecondsMax) / 2;
    const stretchErr = Math.abs(sim.milkStretchS - stretchMid);
    mScore -= Math.min(26, stretchErr * 6.5);

    if (sim.milkVortexS < 3.5) {
      mScore -= 18;
    }
    mScore -= Math.min(20, sim.milkScreechS * 8);
    // Real barista milk science: stretching above 37°C injects large un-polishable bubbles!
    const lateStretchS = sim.milkLateStretchS ?? 0;
    if (lateStretchS > 1.2) {
      mScore -= Math.min(22, (lateStretchS - 1.0) * 7.5);
    }
    const splatterS = sim.milkSplatterS ?? 0;
    if (splatterS > 0.8) {
      mScore -= Math.min(18, splatterS * 7);
    }
    milkScore = Math.round(Math.max(18, Math.min(100, mScore)));

    if (sim.milkTempC > 68) {
      milkDiagnosis = `Scorched at ${sim.milkTempC.toFixed(0)}°C—proteins denatured above 68°C. Stop right around ${drink.targetTempC}°C!`;
    } else if (sim.milkTempC < 50) {
      milkDiagnosis = `Lukewarm (${sim.milkTempC.toFixed(0)}°C)—keep rolling the vortex until the pitcher feels just too warm to hold (~${drink.targetTempC}°C).`;
    } else if (lateStretchS > 1.6) {
      milkDiagnosis = `Aerated past 37°C (${lateStretchS.toFixed(1)}s late stretch)—warm milk forms stiff macro-bubbles. Finish all "tss-tss" kisses while cold, then sink to vortex!`;
    } else if (splatterS > 1.2) {
      milkDiagnosis = `Wand sat too high above the milk surface (${splatterS.toFixed(1)}s splattering)—submerge just below the rim before opening steam.`;
    } else if (sim.milkScreechS > 1.8) {
      milkDiagnosis = `Heard screeching! Raise the tip slightly off-center to keep a smooth rolling whirlpool instead of burying the wand.`;
    } else if (sim.milkStretchS < drink.stretchSecondsMin - 0.7) {
      milkDiagnosis = `A bit thin for a ${drink.shortName}—keep the tip kissing the surface for ${drink.stretchSecondsMin}–${drink.stretchSecondsMax}s while cold before sinking.`;
    } else if (sim.milkStretchS > drink.stretchSecondsMax + 1.5) {
      milkDiagnosis = `Extra foamy (${sim.milkStretchS.toFixed(1)}s stretch)—sink the wand earlier once the milk reaches body temp so the vortex polishes bubbles.`;
    } else {
      milkDiagnosis = `Glossy wet-paint microfoam at ${sim.milkTempC.toFixed(0)}°C—sweet lactose and zero macro-bubbles!`;
    }

    finalScore = Math.round(shotScore * 0.6 + milkScore * 0.4);
  }

  return {
    score: finalScore,
    extractionPct,
    flavorTag,
    channelingRisk,
    shotDiagnosis,
    milkScore,
    milkDiagnosis,
    nextFix,
    suggestedAction,
  };
}

export interface TasteSymptom {
  id: string;
  label: string;
  cue: string;
  cause: string;
  appliesTo: (machine: MachineSpec) => boolean;
  getFix: (
    machine: MachineSpec,
    grinder: GrinderSpec,
    recipe: TargetRecipe,
    currentGrind: number,
    currentTempC: number
  ) => string;
  getAction?: (
    machine: MachineSpec,
    grinder: GrinderSpec,
    currentGrind: number
  ) => SuggestedAction | undefined;
}

export const TASTE_SYMPTOMS: TasteSymptom[] = [
  {
    id: 'sour',
    label: 'Sour / Sharp',
    cue: 'Ran fast (<22s), lemony, thin finish',
    cause: 'Under-extracted: water passed too quickly (or too cool) before sweet sugars could dissolve.',
    appliesTo: () => true,
    getFix: (machine, grinder, recipe, currentGrind, currentTempC) => {
      if (machine.capabilities.automation === 'capsule') {
        return `1) Switch to a higher-intensity dark-roast OriginalLine pod. 2) Preheat your demitasse by running a blank hot water shot first. 3) Pull the full ${recipe.yieldG}ml cycle.`;
      }
      if (machine.capabilities.automation === 'super-auto') {
        return `1) Raise Jura Aroma Bean Strength (+1–2 beans) for a richer internal dose. 2) Let the full ${recipe.yieldG}ml P.E.P. cycle finish. 3) Preheat your cup.`;
      }
      const finer = Math.max(grinder.dialMin, +(currentGrind - grinder.dialStep * 2).toFixed(2));
      const tempTip = machine.capabilities.canAdjustTemp
        ? `3) Bump brew temp +2°C (from ${currentTempC}°C to ${Math.min(96, currentTempC + 2)}°C) for light roasts.`
        : '3) Flush hot water to preheat your portafilter thoroughly.';
      return `1) Turn ${grinder.shortName} finer from ${currentGrind} → ${finer}. 2) Or extend yield +5g (to ${recipe.yieldG + 5}g). ${tempTip}`;
    },
    getAction: (machine, grinder, currentGrind) => {
      if (machine.capabilities.automation === 'capsule') {
        return { label: 'Re-Brew Full Capsule Cycle', jumpToStep: 'pull' };
      }
      if (machine.capabilities.automation === 'super-auto') {
        return { label: 'Boost Strength +2 & Re-Brew', strengthDelta: 2, jumpToStep: 'pull' };
      }
      const finer = Math.max(grinder.dialMin, +(currentGrind - grinder.dialStep * 2).toFixed(2));
      return {
        label: `Dial Finer (${currentGrind} → ${finer}) & Re-Pull`,
        grindSetting: finer,
        tempDelta: machine.capabilities.canAdjustTemp ? 1 : 0,
        jumpToStep: 'pull',
      };
    },
  },
  {
    id: 'bitter',
    label: 'Bitter / Dry',
    cue: 'Ran slow (>35s), ashy, drying mouthfeel',
    cause: 'Over-extracted: too much contact time or overly hot water pulled harsh tannins.',
    appliesTo: () => true,
    getFix: (machine, grinder, recipe, currentGrind, currentTempC) => {
      if (machine.capabilities.automation === 'capsule') {
        return `1) Stop the button slightly earlier (e.g., 25–30ml Ristretto) to cut off the bitter tail. 2) Try a lighter, fruitier single-origin capsule.`;
      }
      if (machine.capabilities.automation === 'super-auto') {
        return `1) Lower Jura Aroma Strength by 1–2 beans or select a shorter volume (Ristretto/Espresso instead of Lungo).`;
      }
      const coarser = Math.min(grinder.dialMax, +(currentGrind + grinder.dialStep * 2).toFixed(2));
      const tempTip = machine.capabilities.canAdjustTemp
        ? `3) Lower brew temp from ${currentTempC}°C → ${Math.max(88, currentTempC - 2)}°C.`
        : '';
      return `1) Turn ${grinder.shortName} coarser from ${currentGrind} → ${coarser}. 2) Cut shot 4–5g earlier (around ${Math.max(18, recipe.yieldG - 5)}g). ${tempTip}`;
    },
    getAction: (machine, grinder, currentGrind) => {
      if (machine.capabilities.automation === 'capsule') {
        return { label: 'Pull Shorter Shot', jumpToStep: 'pull' };
      }
      if (machine.capabilities.automation === 'super-auto') {
        return { label: 'Lower Strength −2 & Re-Brew', strengthDelta: -2, jumpToStep: 'pull' };
      }
      const coarser = Math.min(grinder.dialMax, +(currentGrind + grinder.dialStep * 2).toFixed(2));
      return {
        label: `Dial Coarser (${currentGrind} → ${coarser}) & Re-Pull`,
        grindSetting: coarser,
        tempDelta: machine.capabilities.canAdjustTemp ? -1 : 0,
        jumpToStep: 'pull',
      };
    },
  },
  {
    id: 'channeling',
    label: 'Sprayed / Both',
    cue: 'Sideways jets, sour AND bitter at once',
    cause: 'Channeling: cracks or clumps let water blast through one spot while leaving the rest dry.',
    appliesTo: (m) => m.capabilities.requiresPuckPrep,
    getFix: () =>
      `1) Stir with a 0.35mm WDT tool from bottom to top until fluffy and completely level. 2) Tamp dead-level (never tap the side of the portafilter after tamping!). 3) Use gentler 6s pre-infusion.`,
    getAction: () => ({ label: 'Go to WDT & Tamp Prep', jumpToStep: 'prep' }),
  },
  {
    id: 'choked',
    label: 'Choked / No Flow',
    cue: 'Zero drops after 15s, gauge maxed out',
    cause: 'Grind is too fine or basket is overdosed—pump cannot push water through the puck.',
    appliesTo: (m) => m.capabilities.canAdjustGrind,
    getFix: (_machine, grinder, recipe, currentGrind) => {
      const coarser = Math.min(grinder.dialMax, +(currentGrind + grinder.dialStep * 3).toFixed(2));
      return `Coarsen ${grinder.shortName} noticeably (${currentGrind} → ${coarser}) and double-check your dose doesn’t exceed ${recipe.doseG}g.`;
    },
    getAction: (_machine, grinder, currentGrind) => {
      const coarser = Math.min(grinder.dialMax, +(currentGrind + grinder.dialStep * 3).toFixed(2));
      return {
        label: `Coarsen (${currentGrind} → ${coarser}) & Re-Pull`,
        grindSetting: coarser,
        jumpToStep: 'pull',
      };
    },
  },
  {
    id: 'bubbly-milk',
    label: 'Big Milk Bubbles',
    cue: 'Stiff dry foam cap, separates from milk',
    cause: 'Aerated too late (after milk warmed past 37°C) or skipped the rolling vortex.',
    appliesTo: (m) => m.capabilities.hasManualSteam,
    getFix: (machine) =>
      `Finish all stretching in the first 3–6 seconds while milk is still fridge-cold (<37°C), then sink the ${machine.shortName} wand tip 1cm off-center to spin a quiet whirlpool until ~60°C. Tap & swirl before pouring.`,
    getAction: () => ({ label: 'Practice Steaming Now', jumpToStep: 'steam' }),
  },
  {
    id: 'flat-milk',
    label: 'Flat / Scorched Milk',
    cue: 'No microfoam, hot metallic taste',
    cause: 'Wand stayed buried too deep (screeching) and heated past 68°C.',
    appliesTo: (m) => m.capabilities.hasManualSteam,
    getFix: () =>
      `Start with the tip right at the surface until you hear gentle paper-tearing kisses ("tss-tss"), then submerge only 1cm. Stop immediately when the pitcher feels too hot to hold (~60°C).`,
    getAction: () => ({ label: 'Practice Steaming Now', jumpToStep: 'steam' }),
  },
];
