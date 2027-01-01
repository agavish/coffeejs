export type RoastLevel = 'light' | 'medium' | 'dark';

export interface RoastProfile {
  id: RoastLevel;
  label: string;
  color: number;
  cremaColor: number;
  tempC: number;
  ratioOffset: number; // added to drink ratio
  grindOffsetUnits: number; // negative = finer, positive = coarser (normalized -1..1)
  preInfusionS: number;
  summary: string;
}

export const ROAST_PROFILES: Record<RoastLevel, RoastProfile> = {
  light: {
    id: 'light',
    label: 'Light Roast',
    color: 0x6f4324,
    cremaColor: 0xc98a47,
    tempC: 95,
    ratioOffset: 0.5,
    grindOffsetUnits: -0.35,
    preInfusionS: 9,
    summary: 'Dense, bright & floral. Needs finer grind, 94–96°C, longer pre-infusion, and wider ~1:2.5 yield.',
  },
  medium: {
    id: 'medium',
    label: 'Medium Roast',
    color: 0x4a2a16,
    cremaColor: 0xb97435,
    tempC: 93,
    ratioOffset: 0,
    grindOffsetUnits: 0,
    preInfusionS: 6,
    summary: 'Balanced caramel & cocoa sweetness. Classic 1:2 ratio at 93°C in 25–30 seconds.',
  },
  dark: {
    id: 'dark',
    label: 'Dark Roast',
    color: 0x2b170d,
    cremaColor: 0x9b5a26,
    tempC: 89,
    ratioOffset: -0.3,
    grindOffsetUnits: 0.35,
    preInfusionS: 2,
    summary: 'Soluble, bold & roasty. Use cooler 88–90°C water, slightly coarser grind, and tighter ~1:1.7 yield.',
  },
};

export interface DrinkSpec {
  id: string;
  name: string;
  shortName: string;
  category: 'Pure Espresso' | 'Water & Ice' | 'Milk Classics';
  ratio: number; // yield / dose
  targetTimeMin: number;
  targetTimeMax: number;
  needsMilk: boolean;
  needsHotWater?: boolean;
  isIced?: boolean;
  milkVolumeMl: number;
  stretchSecondsMin: number;
  stretchSecondsMax: number;
  foamDepthLabel: string;
  foamThicknessRatio: number; // 0 to 0.45 visual foam height ratio
  targetTempC: number;
  cupStyle: 'demitasse' | 'gibraltar' | 'tulip' | 'cappuccino' | 'tall-mug' | 'iced-glass';
  cupColor: number;
  artStyle: 'none' | 'crema' | 'dot' | 'heart' | 'rosetta' | 'layered-ice';
  description: string;
}

export const DRINKS: DrinkSpec[] = [
  {
    id: 'espresso',
    name: 'Espresso',
    shortName: 'Espresso',
    category: 'Pure Espresso',
    ratio: 2.0,
    targetTimeMin: 25,
    targetTimeMax: 30,
    needsMilk: false,
    milkVolumeMl: 0,
    stretchSecondsMin: 0,
    stretchSecondsMax: 0,
    foamDepthLabel: 'Rich hazelnut crema',
    foamThicknessRatio: 0,
    targetTempC: 93,
    cupStyle: 'demitasse',
    cupColor: 0xf4efe6,
    artStyle: 'crema',
    description: 'The benchmark 1:2 double shot: syrupy body, tiger-striped crema, and balanced sweetness.',
  },
  {
    id: 'latte',
    name: 'Caffè Latte',
    shortName: 'Latte',
    category: 'Milk Classics',
    ratio: 2.0,
    targetTimeMin: 25,
    targetTimeMax: 30,
    needsMilk: true,
    milkVolumeMl: 195,
    stretchSecondsMin: 3,
    stretchSecondsMax: 5,
    foamDepthLabel: 'Silky ~0.8cm pourable microfoam',
    foamThicknessRatio: 0.24,
    targetTempC: 62,
    cupStyle: 'tall-mug',
    cupColor: 0xd9c7b2,
    artStyle: 'rosetta',
    description: 'Creamy, sweet milk canvas (~200ml) textured like wet paint for crisp rosetta latte art.',
  },
  {
    id: 'cappuccino',
    name: 'Cappuccino',
    shortName: 'Cappuccino',
    category: 'Milk Classics',
    ratio: 2.0,
    targetTimeMin: 25,
    targetTimeMax: 30,
    needsMilk: true,
    milkVolumeMl: 120,
    stretchSecondsMin: 5,
    stretchSecondsMax: 7.5,
    foamDepthLabel: 'Plush ≥1.2cm velvety microfoam cap',
    foamThicknessRatio: 0.38,
    targetTempC: 60,
    cupStyle: 'cappuccino',
    cupColor: 0xf4efe6,
    artStyle: 'heart',
    description: 'Classic balance: double espresso crowned with a thick, marshmallow-smooth microfoam dome.',
  },
  {
    id: 'flat-white',
    name: 'Flat White',
    shortName: 'Flat White',
    category: 'Milk Classics',
    ratio: 1.8,
    targetTimeMin: 25,
    targetTimeMax: 30,
    needsMilk: true,
    milkVolumeMl: 110,
    stretchSecondsMin: 1.5,
    stretchSecondsMax: 3,
    foamDepthLabel: 'Glossy ~0.5cm wet-paint microfoam',
    foamThicknessRatio: 0.18,
    targetTempC: 60,
    cupStyle: 'tulip',
    cupColor: 0x456052,
    artStyle: 'rosetta',
    description: 'Punchy double shot fused seamlessly with thin, glossy microfoam in a 150–160ml tulip cup.',
  },
  {
    id: 'cortado',
    name: 'Cortado',
    shortName: 'Cortado',
    category: 'Milk Classics',
    ratio: 2.0,
    targetTimeMin: 25,
    targetTimeMax: 30,
    needsMilk: true,
    milkVolumeMl: 45,
    stretchSecondsMin: 1,
    stretchSecondsMax: 2.5,
    foamDepthLabel: 'Thin ~0.4cm silky microfoam',
    foamThicknessRatio: 0.14,
    targetTempC: 58,
    cupStyle: 'gibraltar',
    cupColor: 0xffffff,
    artStyle: 'heart',
    description: 'Equal parts espresso and silky warm milk in a 4.5oz glass—cuts acidity without hiding coffee flavor.',
  },
  {
    id: 'americano',
    name: 'Americano',
    shortName: 'Americano',
    category: 'Water & Ice',
    ratio: 2.0,
    targetTimeMin: 25,
    targetTimeMax: 30,
    needsMilk: false,
    needsHotWater: true,
    milkVolumeMl: 0,
    stretchSecondsMin: 0,
    stretchSecondsMax: 0,
    foamDepthLabel: 'Preserved crema layer',
    foamThicknessRatio: 0,
    targetTempC: 90,
    cupStyle: 'tall-mug',
    cupColor: 0xded6c8,
    artStyle: 'crema',
    description: 'Double espresso topped with ~110ml of 90°C water—filter-like clarity with espresso richness.',
  },
  {
    id: 'ristretto',
    name: 'Ristretto',
    shortName: 'Ristretto',
    category: 'Pure Espresso',
    ratio: 1.3,
    targetTimeMin: 24,
    targetTimeMax: 29,
    needsMilk: false,
    milkVolumeMl: 0,
    stretchSecondsMin: 0,
    stretchSecondsMax: 0,
    foamDepthLabel: 'Dense syrupy crema',
    foamThicknessRatio: 0,
    targetTempC: 93,
    cupStyle: 'demitasse',
    cupColor: 0x2e2a27,
    artStyle: 'crema',
    description: 'Short, concentrated 1:1.3 pull—cuts off late bitterness for a lush, chocolatey bomb.',
  },
  {
    id: 'lungo',
    name: 'Lungo',
    shortName: 'Lungo',
    category: 'Pure Espresso',
    ratio: 3.0,
    targetTimeMin: 30,
    targetTimeMax: 38,
    needsMilk: false,
    milkVolumeMl: 0,
    stretchSecondsMin: 0,
    stretchSecondsMax: 0,
    foamDepthLabel: 'Light golden crema',
    foamThicknessRatio: 0,
    targetTempC: 93,
    cupStyle: 'tulip',
    cupColor: 0xebe4d7,
    artStyle: 'crema',
    description: 'Elongated 1:3 extraction—slightly coarser grind for higher clarity and lighter body.',
  },
  {
    id: 'iced-latte',
    name: 'Iced Latte',
    shortName: 'Iced Latte',
    category: 'Water & Ice',
    ratio: 1.8,
    targetTimeMin: 25,
    targetTimeMax: 30,
    needsMilk: false,
    isIced: true,
    milkVolumeMl: 160,
    stretchSecondsMin: 0,
    stretchSecondsMax: 0,
    foamDepthLabel: 'Cascading cold crema swirl',
    foamThicknessRatio: 0,
    targetTempC: 5,
    cupStyle: 'iced-glass',
    cupColor: 0xffffff,
    artStyle: 'layered-ice',
    description: 'Concentrated double shot poured gently over crystal ice cubes and cold milk for dramatic marbling.',
  },
];

export const DEFAULT_DRINK_ID = 'espresso';

export function getDrinkById(id: string): DrinkSpec {
  return DRINKS.find((d) => d.id === id) ?? DRINKS[0];
}
