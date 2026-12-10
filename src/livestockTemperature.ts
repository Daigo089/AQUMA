type TemperatureRange = { min: number; max: number };

const referenceRanges: Record<string, TemperatureRange> = {
  // OATA: How to look after Siamese fighting fish (Bettas)
  ベタ: { min: 20, max: 28 },
  "ベタ・ハーフムーン": { min: 20, max: 28 },
  "ベタ・スプレンデンス": { min: 20, max: 28 },
  // Fluval: Species Spotlight – Cardinal Tetra
  カージナルテトラ: { min: 24, max: 28 },
  // RSPCA Australia: How should I care for my goldfish?
  金魚: { min: 20, max: 24 },
  キンギョ: { min: 20, max: 24 },
};

export function splitLivestockNames(value: string) {
  return value.split(/[,、，\n]/).map((name) => name.trim()).filter(Boolean);
}

export function livestockTemperatureRange({ name, temperatureMin, temperatureMax }: {
  name: string;
  temperatureMin?: number;
  temperatureMax?: number;
}): TemperatureRange | undefined {
  if (temperatureMin !== undefined && temperatureMax !== undefined &&
      Number.isFinite(temperatureMin) && Number.isFinite(temperatureMax) && temperatureMin <= temperatureMax) {
    return { min: temperatureMin, max: temperatureMax };
  }
  const species = name.normalize("NFKC").replace(/\s*\d+\s*(?:匹|尾)\s*$/, "").trim();
  return Object.hasOwn(referenceRanges, species) ? referenceRanges[species] : undefined;
}

export function temperatureStatus(value: number, { min, max }: TemperatureRange) {
  if (value < min) return { outside: true, label: min - value <= 1 ? "水温が少し低いです" : "水温が低いです" };
  if (value > max) return { outside: true, label: value - max <= 1 ? "水温が少し高いです" : "水温が高いです" };
  return { outside: false, label: "水温は目安の範囲内です" };
}
