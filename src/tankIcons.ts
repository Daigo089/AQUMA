const standardIcons = {
  fish: { symbol: "🐟", label: "魚" },
  "tropical-fish": { symbol: "🐠", label: "熱帯魚" },
  shrimp: { symbol: "🦐", label: "エビ" },
  snail: { symbol: "🐌", label: "巻貝" },
  plants: { symbol: "🌿", label: "水草" },
  coral: { symbol: "🪸", label: "サンゴ" },
} as const;

// The fish illustrations are ordered left to right in a five-column atlas.
const illustratedFish = {
  medaka: "メダカ",
  goldfish: "金魚",
  koi: "錦鯉",
  betta: "ベタ",
  guppy: "グッピー",
  "neon-tetra": "ネオンテトラ",
  "cardinal-tetra": "カージナルテトラ",
  "zebra-danio": "ゼブラダニオ",
  "cherry-barb": "チェリーバルブ",
  "harlequin-rasbora": "ラスボラ",
  angelfish: "エンゼルフィッシュ",
  discus: "ディスカス",
  gourami: "グラミー",
  platy: "プラティ",
  molly: "モーリー",
  corydoras: "コリドラス",
  otocinclus: "オトシンクルス",
  pleco: "プレコ",
  "kuhli-loach": "クーリーローチ",
  "pea-puffer": "アベニーパファー",
  clownfish: "カクレクマノミ",
  "blue-tang": "ナンヨウハギ",
  "yellow-tang": "キイロハギ",
  "royal-gramma": "ロイヤルグラマ",
  lionfish: "ミノカサゴ",
} as const;

export type TankIconId = keyof typeof standardIcons | keyof typeof illustratedFish;
type TankIconOption = { label: string } & ({ symbol: string } | { position: string });

export const tankIconOptions = [
  ...Object.entries(standardIcons),
  ...Object.entries(illustratedFish).map(([id, label], index) => [
    id,
    { label, position: `${(index % 5) * 25}% ${Math.floor(index / 5) * 25}%` },
  ]),
] as [TankIconId, TankIconOption][];

export const tankIcons = new Map(tankIconOptions);
