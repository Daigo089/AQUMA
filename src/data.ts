import type { AppData, AquariumRecord, CareTask, RecordKind, Tank } from "./types";

const day = (offset: number, hour = 9, minute = 0) => {
  const date = new Date();
  date.setDate(date.getDate() - offset);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
};

const tanks: Tank[] = [
  {
    id: "tank-forest", name: "水草の森", style: "forest", size: "60 × 30 × 36 cm", volume: 58,
    startedAt: "2025-08-12", livestock: "カージナルテトラ 12匹、オトシンクルス 3匹、ヤマトヌマエビ 8匹",
    plants: "グロッソスティグマ、ロタラ・ロトンディフォリア、ミクロソリウム",
    equipment: "外部式フィルター、CO₂添加、LED照明、ヒーター 150W", description: "石組みを中心にしたネイチャーアクアリウム。朝の斜光がきれい。", createdAt: day(95),
  },
  {
    id: "tank-river", name: "ひかりの小川", style: "river", size: "45 × 27 × 30 cm", volume: 32,
    startedAt: "2025-11-03", livestock: "ラスボラ・エスペイ 10匹、コリドラス・ピグミー 5匹",
    plants: "アヌビアス・ナナ、ウィローモス、クリプトコリネ", equipment: "外掛けフィルター、LED照明、ヒーター 100W",
    description: "流木にモスを巻き、渓流の水辺をイメージ。", createdAt: day(63),
  },
  {
    id: "tank-betta", name: "蒼のベタ水槽", nameReading: "あおのべたすいそう", style: "ocean", size: "25 × 20 × 25 cm", volume: 10,
    startedAt: "2026-01-18", livestock: "ベタ・ハーフムーン 1匹", plants: "アマゾンフロッグピット、アヌビアス・プチ",
    equipment: "スポンジフィルター、小型ヒーター 25W", description: "ベタのヒレが映える、落ち着いた青の小型水槽。", createdAt: day(42),
  },
];

const readings = [
  [25.6, 6.7, 0, 0, 10], [25.7, 6.8, 0, 0, 12], [25.5, 6.8, 0, 0, 11],
  [25.8, 6.9, 0, 0, 13], [25.6, 6.8, 0, 0, 12], [25.7, 6.8, 0, 0, 11], [25.8, 6.8, 0, 0, 12],
];

function sampleRecord(tank: Tank, index: number, row: number[]): AquariumRecord {
  const [temperature, ph, ammonia, nitrite, nitrate] = row;
  const d = day(6 - index, 8 + (index % 3), index * 7);
  return {
    id: `${tank.id}-reading-${index}`, tankId: tank.id, kind: "measurement", title: "水質・環境を測定",
    detail: "いつもの測定ポイントで記録しました。", date: d, temperature, ph, ammonia, nitrite, nitrate,
    mood: "元気", createdAt: d, updatedAt: d,
  };
}

const actionExamples: Array<{ offset: number; kind: RecordKind; title: string; detail: string }> = [
  { offset: 0, kind: "observation", title: "生体の様子を観察", detail: "全体的に活発。餌への反応も良好。" },
  { offset: 1, kind: "feeding", title: "餌やり", detail: "フレークを少量。食べ残しなし。" },
  { offset: 3, kind: "water", title: "定期水換え", detail: "全体の約1/3を水換え。" },
];

function sampleActions(tank: Tank): AquariumRecord[] {
  return actionExamples.map((item, index) => {
    const d = day(item.offset, 8 + index, 20);
    return { id: `${tank.id}-action-${index}`, tankId: tank.id, kind: item.kind, title: item.title, detail: item.detail, date: d, mood: "元気", createdAt: d, updatedAt: d };
  });
}

export function createSampleData(): AppData {
  const records = tanks.flatMap((tank) => [...readings.map((row, index) => sampleRecord(tank, index, row)), ...sampleActions(tank)]);
  return {
    version: 1,
    user: { name: "Yuki", email: "yuki@example.com", createdAt: day(112) },
    tanks,
    records,
  };
}

export function createInitialData(): AppData {
  return {
    version: 1,
    user: { name: "Yuki", email: "yuki@example.com", createdAt: new Date().toISOString() },
    tanks: [],
    records: [],
  };
}

export const kindLabels: Record<RecordKind, string> = {
  water: "水換え", care: "メンテナンス", feeding: "餌やり", observation: "観察", measurement: "水質測定", note: "メモ",
};

export const careTaskLabels: Record<CareTask, string> = {
  filter: "フィルター掃除",
  algae: "コケ取り",
  substrate: "底床掃除",
  plants: "水草の手入れ",
  equipment: "機材の点検・交換",
  other: "その他の手入れ",
};

export const careTasks = Object.keys(careTaskLabels) as CareTask[];
