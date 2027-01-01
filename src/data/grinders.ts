export interface GrinderSpec {
  id: string;
  name: string;
  brand: string;
  shortName: string;
  burrInfo: string;
  adjustmentType: 'Stepped' | 'Stepless' | 'Micro-Stepped' | 'Manual Clicks';
  dialMin: number;
  dialMax: number;
  dialStep: number;
  dialUnit: string;
  idealMediumSetting: number;
  stepSensitivity: number; // how much 1 unit shifts grind fineness
  hasBellows: boolean;
  isManual: boolean;
  isBuiltIn?: boolean;
  visual: {
    style: 'built-in' | 'niche' | 'df64' | 'encore' | 'eureka' | 'opus' | 'hand';
    bodyColor: number;
    accentColor: number;
    woodAccent?: boolean;
  };
  tip: string;
}

export const GRINDERS: GrinderSpec[] = [
  {
    id: 'built-in-bbe',
    name: 'Built-In Barista Express Grinder',
    brand: 'Breville / Sage',
    shortName: 'Built-In Burr',
    burrInfo: '40mm Conical Steel',
    adjustmentType: 'Stepped',
    dialMin: 1,
    dialMax: 16,
    dialStep: 1,
    dialUnit: 'Setting',
    idealMediumSetting: 5,
    stepSensitivity: 1.0,
    hasBellows: false,
    isManual: false,
    isBuiltIn: true,
    visual: {
      style: 'built-in',
      bodyColor: 0xc9cdd1,
      accentColor: 0x222224,
    },
    tip: 'Always adjust finer while the burrs are running or empty. If setting 1 is still too fast, tighten the internal upper burr collar from 6 down to 4.',
  },
  {
    id: 'niche-zero',
    name: 'Niche Zero',
    brand: 'Niche Coffee',
    shortName: 'Niche Zero',
    burrInfo: '63mm Mazzer Kony Conical',
    adjustmentType: 'Stepless',
    dialMin: 0,
    dialMax: 50,
    dialStep: 0.5,
    dialUnit: 'Mark',
    idealMediumSetting: 16,
    stepSensitivity: 0.45,
    hasBellows: false,
    isManual: false,
    visual: {
      style: 'niche',
      bodyColor: 0xf4f0e8,
      accentColor: 0x23201e,
      woodAccent: true,
    },
    tip: 'Classic chocolatey, syrupy body with near-zero retention. Move just 1–2 notches on the chrome bezel to shift shot time by 3–5 seconds.',
  },
  {
    id: 'df64-gen2',
    name: 'Turin DF64 Gen 2',
    brand: 'Turin / MiiCoffee',
    shortName: 'DF64 Gen 2',
    burrInfo: '64mm Flat Steel + Plasma Ionizer',
    adjustmentType: 'Stepless',
    dialMin: 0,
    dialMax: 90,
    dialStep: 0.5,
    dialUnit: 'Dial',
    idealMediumSetting: 14,
    stepSensitivity: 0.42,
    hasBellows: true,
    isManual: false,
    visual: {
      style: 'df64',
      bodyColor: 0x252629,
      accentColor: 0xc58b4e,
    },
    tip: 'Flat burrs deliver crisp flavor clarity. Slow-feed beans while running and pump the silicone bellows 3 times at the end for zero retention!',
  },
  {
    id: 'baratza-encore-esp',
    name: 'Baratza Encore ESP',
    brand: 'Baratza',
    shortName: 'Encore ESP',
    burrInfo: '40mm M2 Conical Steel',
    adjustmentType: 'Micro-Stepped',
    dialMin: 1,
    dialMax: 40,
    dialStep: 1,
    dialUnit: 'Step',
    idealMediumSetting: 14,
    stepSensitivity: 0.65,
    hasBellows: false,
    isManual: false,
    visual: {
      style: 'encore',
      bodyColor: 0x2c2d30,
      accentColor: 0xd7d2c8,
    },
    tip: 'Settings 1–20 are high-resolution espresso steps (~20 microns each). Start around 14 for medium roast and tap the dosing cup firmly.',
  },
  {
    id: 'eureka-specialita',
    name: 'Eureka Mignon Specialita',
    brand: 'Eureka 1920',
    shortName: 'Mignon Specialita',
    burrInfo: '55mm Flat Steel (Silent Tech)',
    adjustmentType: 'Stepless',
    dialMin: 0,
    dialMax: 5,
    dialStep: 0.1,
    dialUnit: 'Knob',
    idealMediumSetting: 1.5,
    stepSensitivity: 2.2,
    hasBellows: false,
    isManual: false,
    visual: {
      style: 'eureka',
      bodyColor: 0xd6d9dc,
      accentColor: 0x1b1b1d,
    },
    tip: 'Whisper-quiet Italian flat burrs. The top micrometer knob is sensitive—nudge it just 0.2 units at a time while dialing in.',
  },
  {
    id: 'fellow-opus',
    name: 'Fellow Opus',
    brand: 'Fellow',
    shortName: 'Fellow Opus',
    burrInfo: '40mm 6-Blade Conical',
    adjustmentType: 'Micro-Stepped',
    dialMin: 1,
    dialMax: 6,
    dialStep: 0.25,
    dialUnit: 'Ring',
    idealMediumSetting: 2.5,
    stepSensitivity: 1.6,
    hasBellows: false,
    isManual: false,
    visual: {
      style: 'opus',
      bodyColor: 0x1f2022,
      accentColor: 0x606266,
    },
    tip: 'Use settings 1–3 for espresso, and unlock the hidden blue inner micro-ring inside the hopper for fine half-step adjustments.',
  },
  {
    id: '1zpresso-j-ultra',
    name: '1Zpresso J-Ultra',
    brand: '1Zpresso',
    shortName: 'J-Ultra Hand',
    burrInfo: '48mm Coated Heptagonal',
    adjustmentType: 'Manual Clicks',
    dialMin: 100,
    dialMax: 180,
    dialStep: 2,
    dialUnit: 'Clicks',
    idealMediumSetting: 132,
    stepSensitivity: 0.12,
    hasBellows: false,
    isManual: true,
    visual: {
      style: 'hand',
      bodyColor: 0x4b4e54,
      accentColor: 0x8b5a34,
      woodAccent: true,
    },
    tip: '8 microns per click! Hold vertically and spin steadily—cranking faster creates slightly more fines and slows extraction.',
  },
];

export const DEFAULT_GRINDER_ID = 'built-in-bbe';

export function getGrinderById(id: string): GrinderSpec {
  return GRINDERS.find((g) => g.id === id) ?? GRINDERS[0];
}
