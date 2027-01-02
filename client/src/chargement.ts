// Chargement : à partir d'une liste de matériel (poids et dimensions),
// estime combien de camions il faut et de quel type.
//
// Chaque article a un poids, une longueur, une largeur, une hauteur et
// une quantité, plus un diamètre optionnel : si le diamètre est renseigné,
// l'article est un tube, compté comme un rectangle de longueur × diamètre
// × diamètre, c'est-à-dire son encombrement. Sinon, ce sont les dimensions
// longueur × largeur × hauteur qui comptent — ce qui couvre aussi les
// poutres, qui passent avec leurs dimensions normales.
//
// Estimation seulement : le nombre de camions est le plus contraignant
// entre le poids et le volume ; le détail par camion est un remplissage
// simple (articles les plus gros d'abord), pas un plan de chargement au
// centimètre près. Un article non empilable réserve la hauteur utile
// au-dessus de lui dans le détail par camion. Le détail indique aussi le
// mètre plancher occupé (longueur de plateau au sol) : ça dit si ça tient
// au sol. Les charges utiles et les dimensions de plateau sont des valeurs
// standard françaises, affichées dans l'interface. La signalisation et le
// bon sens sur place font foi.

import { fmtNum, fmtT, type Preset } from "./lib";

export interface ChargementItem {
  id: string;
  name: string;
  /** Poids d'un article, en kg. */
  weightKg: number;
  /** Dimensions d'un article, en cm. Pour un tube, seule la longueur
   *  compte ici ; largeur et hauteur sont le diamètre (voir diameterCm). */
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  /** Diamètre en cm (0 = pas de diamètre). S'il est renseigné, l'article
   *  est un tube ; sinon, c'est un article rectangulaire (palette, poutre…). */
  diameterCm: number;
  qty: number;
  stackable: boolean;
}

/** Un article est un tube quand son diamètre est renseigné. */
export function isTube(item: ChargementItem): boolean {
  return item.diameterCm > 0;
}

export interface LoadingSpec {
  /** Charge utile, en kg. */
  payloadKg: number;
  /** Dimensions utiles du plateau / de la caisse, en m. */
  bedLengthM: number;
  bedWidthM: number;
  bedHeightM: number;
  /** true = valeurs standard françaises affichées (pas mesurées sur le véhicule). */
  standard: boolean;
}

/**
 * Valeurs standard françaises par profil : charge utile et plateau.
 * Le profil de l'appli donne le PTAC et le gabarit du véhicule, pas la
 * charge utile ni le plateau — d'où ces valeurs standard, affichées.
 */
export const LOADING_SPECS: Record<string, LoadingSpec> = {
  // Semi-remorque : tare ~15 t, remorque standard 13,60 × 2,48 m, hauteur utile 2,70 m.
  "44": { payloadKg: 29000, bedLengthM: 13.6, bedWidthM: 2.48, bedHeightM: 2.7, standard: true },
  // Porteur 32 t : tare ~13 t, caisse ~7,60 × 2,48 m, hauteur utile 2,60 m.
  "32": { payloadKg: 19000, bedLengthM: 7.6, bedWidthM: 2.48, bedHeightM: 2.6, standard: true },
  // Porteur 26 t : tare ~11 t, caisse ~7,20 × 2,48 m, hauteur utile 2,60 m.
  "26": { payloadKg: 15000, bedLengthM: 7.2, bedWidthM: 2.48, bedHeightM: 2.6, standard: true },
  // Porteur 19 t : tare ~8 t, caisse ~6,20 × 2,48 m, hauteur utile 2,50 m.
  "19": { payloadKg: 11000, bedLengthM: 6.2, bedWidthM: 2.48, bedHeightM: 2.5, standard: true },
  // Porteur 12 t : tare ~5,5 t, caisse ~5,50 × 2,48 m, hauteur utile 2,50 m.
  "12": { payloadKg: 6500, bedLengthM: 5.5, bedWidthM: 2.48, bedHeightM: 2.5, standard: true },
  // Petit porteur 7,5 t : tare ~4 t, caisse ~4,60 × 2,30 m, hauteur utile 2,30 m.
  "7.5": { payloadKg: 3500, bedLengthM: 4.6, bedWidthM: 2.3, bedHeightM: 2.3, standard: true },
  // Fourgon 3,5 t : tare ~2,3 t, caisse ~4,00 × 2,00 m, hauteur utile 1,90 m.
  "3.5": { payloadKg: 1200, bedLengthM: 4.0, bedWidthM: 2.0, bedHeightM: 1.9, standard: true },
};

/** Véhicule léger : une voiture, pas un véhicule de transport de marchandises. */
export const FREIGHT_PRESET_KEYS = ["44", "32", "26", "19", "12", "7.5", "3.5"];

export function loadingSpec(key: string, profile: Preset["profile"]): LoadingSpec {
  const spec = LOADING_SPECS[key];
  if (spec) return spec;
  // Profil inconnu : estimation prudente à partir du gabarit du véhicule.
  return {
    payloadKg: Math.round(profile.weight * 1000 * 0.6),
    bedLengthM: Math.round(profile.length * 0.65 * 10) / 10,
    bedWidthM: Math.round(profile.width * 0.97 * 100) / 100,
    bedHeightM: Math.round(profile.height * 0.7 * 10) / 10,
    standard: true,
  };
}

export function specVolumeM3(spec: LoadingSpec): number {
  return spec.bedLengthM * spec.bedWidthM * spec.bedHeightM;
}

/** Dimensions utiles d'un article, en mètres : pour un tube, le diamètre
 *  sert de largeur et de hauteur (encombrement longueur × diamètre × diamètre). */
export function itemDims(item: ChargementItem): { lengthM: number; widthM: number; heightM: number } {
  if (isTube(item)) {
    const d = item.diameterCm / 100;
    return { lengthM: item.lengthCm / 100, widthM: d, heightM: d };
  }
  return { lengthM: item.lengthCm / 100, widthM: item.widthCm / 100, heightM: item.heightCm / 100 };
}

export function itemVolumeM3(item: ChargementItem): number {
  const d = itemDims(item);
  return d.lengthM * d.widthM * d.heightM;
}

/** Surface au sol d'un article, en m² (pour un tube : longueur × diamètre). */
export function itemFootprintM2(item: ChargementItem): number {
  const d = itemDims(item);
  return d.lengthM * d.widthM;
}

/** Nombre de couches qui tiennent en hauteur dans le plateau (1 si non empilable). */
export function stackLayers(item: ChargementItem, spec: LoadingSpec): number {
  if (!item.stackable) return 1;
  const d = itemDims(item);
  return Math.max(1, Math.floor(spec.bedHeightM / d.heightM));
}

/** Longueur de plancher occupée, en mètres : surface au sol totale divisée
 *  par la largeur du plateau (1 mètre plancher = 1 m de plateau sur toute
 *  sa largeur). Les articles empilables comptent pour leur surface divisée
 *  par le nombre de couches qui tiennent en hauteur. */
export function floorLengthM(areaM2: number, spec: LoadingSpec): number {
  return areaM2 / spec.bedWidthM;
}

export function fmtFloorM(m: number): string {
  return fmtNum(m, 1) + " m";
}

/** L'article tient-il dans le plateau (longueur et largeur interchangeables) ? */
export function fitsInBed(item: ChargementItem, spec: LoadingSpec): boolean {
  const d = itemDims(item);
  if (d.heightM > spec.bedHeightM) return false;
  return (
    (d.lengthM <= spec.bedLengthM && d.widthM <= spec.bedWidthM) ||
    (d.widthM <= spec.bedLengthM && d.lengthM <= spec.bedWidthM)
  );
}

export function fmtKg(kg: number): string {
  if (kg >= 1000) return fmtT(kg / 1000);
  return Math.round(kg) + " kg";
}

/** Capacité de levage minimum de grue pour un article, en tonnes : son
 *  poids arrondi au-dessus à 0,1 t, jamais moins de 0,1 t. Une grue lève
 *  les articles un par un : c'est le poids unitaire qui compte, pas le
 *  poids total du chargement. */
export function minCraneT(weightKg: number): number {
  return Math.max(0.1, Math.ceil(weightKg / 100) / 10);
}

/** « Grue : 0,8 t min. » pour un article de 800 kg. */
export function fmtCraneT(weightKg: number): string {
  return "Grue : " + fmtT(minCraneT(weightKg)) + " min.";
}

/** Moment de charge (tonnes-mètres) : poids × portée. C'est le chiffre
 *  qui dimensionne la grue : une grue de 20 t·m lève 2 t à 10 m. Arrondi
 *  au-dessus à 1 t·m. */
export function craneMomentTm(weightKg: number, reachM: number): number {
  return Math.ceil((weightKg / 1000) * reachM);
}

/** Type de grue conseillé selon le moment de charge : jusqu'à 80 t·m un
 *  camion bras grue (grue auxiliaire HIAB montée sur le camion) suffit —
 *  sur un porteur 32 t, les grosses grues montées vont jusqu'à 80 t·m ;
 *  au-delà, il faut une grue mobile télescopique. */
export function craneType(momentTm: number): string {
  if (momentTm <= 80) return "camion bras grue";
  return "grue mobile télescopique";
}

/** Poids estimé d'une grue auxiliaire montée sur le camion, en kg, selon
 *  son moment de charge : une grue de chargement pèse de 1,5 à 5 t selon
 *  sa classe (davantage pour les très grosses). Estimation : le poids
 *  exact dépend du modèle de grue. */
export function craneWeightKg(momentTm: number): number {
  if (momentTm <= 10) return 1500;
  if (momentTm <= 25) return 2500;
  if (momentTm <= 60) return 3500;
  if (momentTm <= 80) return 5000;
  return 6000;
}

export function fmtM3(m3: number): string {
  return fmtNum(m3, m3 < 10 ? 1 : 0) + " m³";
}

function fmtDim(m: number): string {
  return fmtNum(m, 2).replace(/0+$/, "").replace(/,$/, "");
}

export function fmtBed(spec: LoadingSpec): string {
  return fmtDim(spec.bedLengthM) + " × " + fmtDim(spec.bedWidthM) + " × " + fmtDim(spec.bedHeightM) + " m";
}

/** Dimensions d'un article telles qu'elles s'affichent dans la liste. */
export function fmtItemDims(item: ChargementItem): string {
  if (isTube(item)) {
    return "Tube — " + item.lengthCm + " × Ø " + item.diameterCm + " cm";
  }
  return item.lengthCm + " × " + item.widthCm + " × " + item.heightCm + " cm";
}

export interface ChargementOption {
  key: string;
  name: string;
  /** PTAC en tonnes (profil de l'appli). */
  ptacT: number;
  spec: LoadingSpec;
  volumeM3: number;
  trucks: number;
  trucksByWeight: number;
  trucksByVolume: number;
  /** Remplissage moyen de la flotte recommandée, en %. */
  fillWeightPct: number;
  fillVolumePct: number;
  /** Mètre plancher total pour ce type de camion : longueur de plateau
   * occupée par tout le matériel (surface au sol effective divisée par la
   * largeur du plateau de ce type). */
  floorLengthM: number;
  /** Articles qui ne tiennent pas dans ce type de camion. */
  blockedItems: string[];
}

export interface TruckLoadUnit {
  name: string;
  qty: number;
  weightKg: number;
  volumeM3: number;
}

export interface TruckLoad {
  vehicleName: string;
  units: TruckLoadUnit[];
  weightKg: number;
  volumeM3: number;
  fillWeightPct: number;
  fillVolumePct: number;
  /** Longueur de plancher occupée au sol, en mètres. */
  floorLengthM: number;
  /** Longueur du plateau, en mètres. */
  bedLengthM: number;
}

export interface ChargementResult {
  totalWeightKg: number;
  totalVolumeM3: number;
  /** Longueur de plancher totale occupée par tout le matériel, en mètres
   * (somme du plancher occupé dans chaque camion de la recommandation). */
  totalFloorM: number;
  unitCount: number;
  /** Article le plus lourd (poids unitaire) : c'est lui qui fixe la
   *  capacité minimum de grue pour le chargement. */
  heaviestUnit: { name: string; weightKg: number } | null;
  /** Articles qui ne tiennent dans aucun camion de la flotte. */
  oversized: { name: string; reason: string }[];
  options: ChargementOption[];
  best: ChargementOption | null;
  /** Détail du chargement, camion par camion, pour la recommandation. */
  loads: TruckLoad[];
  /** Camions ajoutés par le remplissage (encombrement) au-delà du calcul poids/volume. */
  extraTrucks: number;
}

/** `payloadCutKg` : poids d'une grue montée sur le camion, en kg — il se
 *  déduit de la charge utile de chaque camion (0 = pas de grue montée). */
export function computeChargement(
  items: ChargementItem[],
  presets: Preset[],
  payloadCutKg = 0,
): ChargementResult {
  const valid = items.filter((it) => {
    if (it.qty < 1 || it.weightKg <= 0 || it.lengthCm <= 0) return false;
    if (isTube(it)) return it.diameterCm > 0;
    return it.widthCm > 0 && it.heightCm > 0;
  });
  const totalWeightKg = valid.reduce((s, it) => s + it.weightKg * it.qty, 0);
  const totalVolumeM3 = valid.reduce((s, it) => s + itemVolumeM3(it) * it.qty, 0);
  const unitCount = valid.reduce((s, it) => s + it.qty, 0);
  const heaviestUnit = valid.reduce<{ name: string; weightKg: number } | null>(
    (m, it) => (m === null || it.weightKg > m.weightKg ? { name: it.name, weightKg: it.weightKg } : m),
    null,
  );

  const empty: ChargementResult = {
    totalWeightKg,
    totalVolumeM3,
    totalFloorM: 0,
    unitCount,
    heaviestUnit,
    oversized: [],
    options: [],
    best: null,
    loads: [],
    extraTrucks: 0,
  };
  if (valid.length === 0) return empty;

  const byKey = new Map(presets.map((p) => [p.key, p]));

  // Charge utile effective : si une grue est montée sur le camion, son
  // poids se déduit de la charge utile de chaque camion.
  const specFor = (key: string): LoadingSpec | null => {
    const preset = byKey.get(key);
    if (!preset) return null;
    const s = loadingSpec(key, preset.profile);
    return { ...s, payloadKg: Math.max(0, s.payloadKg - payloadCutKg) };
  };

  // Articles qui ne tiennent dans aucun camion de la flotte.
  const oversized: { name: string; reason: string }[] = [];
  for (const it of valid) {
    const fitsSomewhere = FREIGHT_PRESET_KEYS.some((key) => {
      const spec = specFor(key);
      if (!spec) return false;
      return fitsInBed(it, spec) && it.weightKg <= spec.payloadKg;
    });
    if (!fitsSomewhere) {
      const spec = specFor("44");
      const tooHeavy = spec ? it.weightKg > spec.payloadKg : false;
      const tooBig = spec ? !fitsInBed(it, spec) : false;
      oversized.push({
        name: it.name,
        reason:
          (tooHeavy ? "trop lourd (" + fmtKg(it.weightKg) + " pour un seul article)" : "") +
          (tooHeavy && tooBig ? " et " : "") +
          (tooBig ? "trop grand pour le plateau d'une semi-remorque" : "") ||
          "ne tient dans aucun camion de la flotte",
      });
    }
  }

  const options: ChargementOption[] = [];
  for (const key of FREIGHT_PRESET_KEYS) {
    const preset = byKey.get(key);
    if (!preset) continue;
    const spec = specFor(key);
    if (!spec) continue;
    const volumeM3 = specVolumeM3(spec);
    const blockedItems = valid
      .filter((it) => !fitsInBed(it, spec) || it.weightKg > spec.payloadKg)
      .map((it) => it.name);
    if (blockedItems.length > 0) continue;
    const trucksByWeight = Math.max(1, Math.ceil(totalWeightKg / spec.payloadKg));
    const trucksByVolume = Math.max(1, Math.ceil(totalVolumeM3 / volumeM3));
    const trucks = Math.max(trucksByWeight, trucksByVolume);
    // Surface au sol effective pour ce type de camion (les articles
    // empilables comptent pour leur surface divisée par les couches qui
    // tiennent en hauteur dans son plateau), puis longueur de plancher.
    const floorAreaM2 = valid.reduce(
      (s, it) => s + (itemFootprintM2(it) / stackLayers(it, spec)) * it.qty,
      0,
    );
    options.push({
      key,
      name: preset.profile.name,
      ptacT: preset.profile.weight,
      spec,
      volumeM3,
      trucks,
      trucksByWeight,
      trucksByVolume,
      fillWeightPct: Math.min(100, Math.round((totalWeightKg / (trucks * spec.payloadKg)) * 100)),
      fillVolumePct: Math.min(100, Math.round((totalVolumeM3 / (trucks * volumeM3)) * 100)),
      floorLengthM: floorLengthM(floorAreaM2, spec),
      blockedItems,
    });
  }
  // Moins de camions d'abord, puis le plus petit véhicule.
  options.sort((a, b) => a.trucks - b.trucks || a.ptacT - b.ptacT);
  const best = options[0] || null;

  // Détail par camion pour la recommandation : remplissage simple,
  // articles les plus gros d'abord. Un article non empilable réserve
  // toute la hauteur utile au-dessus de lui dans le camion.
  let loads: TruckLoad[] = [];
  let extraTrucks = 0;
  if (best) {
    interface Unit {
      name: string;
      weightKg: number;
      realVol: number;
      effVol: number;
      /** Surface au sol effective : footprint divisé par les couches empilables. */
      floorM2: number;
    }
    const units: Unit[] = [];
    for (const it of valid) {
      const realVol = itemVolumeM3(it);
      const dims = itemDims(it);
      const effVol = it.stackable
        ? realVol
        : dims.lengthM * dims.widthM * best.spec.bedHeightM;
      const floorM2 = itemFootprintM2(it) / stackLayers(it, best.spec);
      for (let i = 0; i < it.qty; i++) {
        units.push({ name: it.name, weightKg: it.weightKg, realVol, effVol, floorM2 });
      }
    }
    units.sort((a, b) => b.effVol - a.effVol || b.weightKg - a.weightKg);
    interface Bin {
      units: Unit[];
      weightKg: number;
      effVol: number;
      realVol: number;
      floorM2: number;
    }
    const bins: Bin[] = [];
    for (let i = 0; i < best.trucks; i++) {
      bins.push({ units: [], weightKg: 0, effVol: 0, realVol: 0, floorM2: 0 });
    }
    const bedAreaM2 = best.spec.bedLengthM * best.spec.bedWidthM;
    for (const u of units) {
      let bin = bins.find(
        (b) =>
          b.weightKg + u.weightKg <= best.spec.payloadKg &&
          b.effVol + u.effVol <= best.volumeM3 &&
          b.floorM2 + u.floorM2 <= bedAreaM2,
      );
      if (!bin) {
        bin = { units: [], weightKg: 0, effVol: 0, realVol: 0, floorM2: 0 };
        bins.push(bin);
      }
      bin.units.push(u);
      bin.weightKg += u.weightKg;
      bin.effVol += u.effVol;
      bin.realVol += u.realVol;
      bin.floorM2 += u.floorM2;
    }
    extraTrucks = Math.max(0, bins.length - best.trucks);
    loads = bins
      .filter((b) => b.units.length > 0)
      .map((b) => {
        const grouped = new Map<string, TruckLoadUnit>();
        for (const u of b.units) {
          const g = grouped.get(u.name);
          if (g) {
            g.qty += 1;
            g.weightKg += u.weightKg;
            g.volumeM3 += u.realVol;
          } else {
            grouped.set(u.name, { name: u.name, qty: 1, weightKg: u.weightKg, volumeM3: u.realVol });
          }
        }
        return {
          vehicleName: best.name,
          units: [...grouped.values()],
          weightKg: b.weightKg,
          volumeM3: b.realVol,
          fillWeightPct: Math.min(100, Math.round((b.weightKg / best.spec.payloadKg) * 100)),
          fillVolumePct: Math.min(100, Math.round((b.realVol / best.volumeM3) * 100)),
          floorLengthM: floorLengthM(b.floorM2, best.spec),
          bedLengthM: best.spec.bedLengthM,
        };
      });
  }

  // Mètre plancher total : somme du plancher occupé dans chaque camion de
  // la recommandation. Sans recommandation (articles trop grands pour tous
  // les camions), repli sur la surface au sol totale divisée par la largeur
  // d'un plateau de semi (2,48 m).
  const totalFloorM = best
    ? loads.reduce((s, l) => s + l.floorLengthM, 0)
    : valid.reduce((s, it) => s + itemFootprintM2(it), 0) / 2.48;

  return { totalWeightKg, totalVolumeM3, totalFloorM, unitCount, heaviestUnit, oversized, options, best, loads, extraTrucks };
}
