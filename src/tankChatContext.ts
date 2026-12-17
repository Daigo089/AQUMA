import { careTaskLabels, kindLabels } from "./data";
import type { AquariumRecord, ChatMessage, Tank } from "./types";

type TankChatContextInput = {
  tank: Tank;
  records: AquariumRecord[];
  waterChangeDate?: string;
  memory?: string;
  previousChats?: ChatMessage[];
  question: string;
};

const relevantTerms = [
  "フィルター", "掃除", "清掃", "メンテナンス", "水換え", "水温", "pH",
  "アンモニア", "亜硝酸", "硝酸塩", "測定", "餌", "照明", "ヒーター", "水草", "観察",
];

function rankEntries<T>(entries: T[], question: string, describe: (entry: T) => string) {
  const query = question.normalize("NFKC").toLowerCase();
  const keywords = relevantTerms.filter((term) => query.includes(term.toLowerCase()));
  const words = query.match(/[\p{Script=Han}\p{Script=Katakana}\p{Letter}\p{Number}]{2,}/gu) ?? [];
  return entries.map((entry) => {
    const text = describe(entry).normalize("NFKC").toLowerCase();
    const score = keywords.reduce((sum, word) => sum + (text.includes(word.toLowerCase()) ? 3 : 0), 0)
      + words.reduce((sum, word) => sum + (text.includes(word) ? 1 : 0), 0);
    return { entry, score };
  }).sort((first, second) => second.score - first.score).map(({ entry }) => entry);
}

function section(title: string, entries: unknown[], limit: number) {
  const lines: string[] = [];
  let used = 0;
  for (const entry of entries) {
    const line = JSON.stringify(entry);
    if (used + line.length + 1 > limit) continue;
    lines.push(line);
    used += line.length + 1;
  }
  return `${title}（全${entries.length}件のうち${lines.length}件を参照）\n${lines.join("\n")}`;
}

function equipmentEntry(name: string, present?: boolean, details?: string, type?: string) {
  return { 名称: name, 有無: present, 内容: details?.slice(0, 100), 方式: type };
}

export function buildTankChatContext({ tank, records, waterChangeDate, memory, previousChats = [], question }: TankChatContextInput) {
  const profile = {
    水槽名: tank.name,
    よみがな: tank.nameReading,
    種類: tank.waterType === "saltwater" ? "海水" : "淡水",
    寸法: tankDimensions(tank),
    概算水量L: tank.volume || undefined,
    飼育開始日: tank.startedAt,
    登録日: tank.createdAt,
    生体: tank.livestock.slice(0, 240),
    水草: tank.plants.slice(0, 180),
    水槽メモ: tank.description.slice(0, 240),
    次回水換え予定: waterChangeDate,
    写真登録済み: Boolean(tank.photo),
    相談メモ: memory?.slice(0, 220),
  };
  const equipment = [
    equipmentEntry("フィルター", tank.filterPresent, tank.filterDetails, tank.filterType),
    equipmentEntry("ヒーター", tank.heaterPresent, tank.heaterDetails),
    equipmentEntry("エアポンプ", tank.airPumpPresent, tank.airPumpDetails),
    equipmentEntry("照明", tank.lightingPresent, tank.lightingDetails),
    equipmentEntry("水温計", tank.thermometerPresent, tank.thermometerDetails),
    equipmentEntry("バクテリア剤", tank.bacteriaProductsPresent, tank.bacteriaProducts),
    equipmentEntry("カルキ抜き", tank.chlorineRemoverPresent, tank.chlorineRemoverProduct),
    equipmentEntry("水質調整剤", tank.waterConditionerPresent, tank.waterConditionerProducts),
    ...(tank.otherEquipmentItems ?? []).map((item) => equipmentEntry(item.name, undefined, item.details)),
    equipmentEntry("機材メモ", undefined, tank.equipment),
  ].filter(({ 有無, 内容, 方式 }) => 有無 !== undefined || 内容 || 方式);
  const livestock = (tank.livestockItems ?? []).map(({ name, temperatureMin, temperatureMax }) => ({
    生体名: name, 水温目安下限: temperatureMin, 水温目安上限: temperatureMax,
  }));
  const matchingRecords = records.filter((record) => record.tankId === tank.id && !record.archived);
  const recordLabel = (record: AquariumRecord) =>
    record.kind === "care" && record.careTask ? careTaskLabels[record.careTask] : kindLabels[record.kind];
  const entries = rankEntries(matchingRecords, question, (record) =>
    `${recordLabel(record)} ${record.title} ${record.detail} ${record.date}`).map((record) => ({
    日時: record.date,
    種類: recordLabel(record),
    タイトル: record.title,
    詳細: record.detail.slice(0, 240),
    水温: record.temperature,
    pH: record.ph,
    アンモニア: record.ammonia,
    亜硝酸: record.nitrite,
    硝酸塩: record.nitrate,
    生体の様子: record.mood,
  }));
  const plans = Object.entries(tank.calendarPlans ?? {}).sort(([first], [second]) => second.localeCompare(first))
    .map(([date, plan]) => ({ 開始日: date, 予定: plan }));
  const questions = previousChats.filter(({ role }) => role === "user").map(({ text }) => text.slice(0, 160));
  const rank = <T,>(items: T[]) => rankEntries(items, question, (item) => JSON.stringify(item));

  return [
    `登録情報\n${JSON.stringify(profile)}`,
    section("機材・添加剤", rank(equipment), 750),
    section("登録生体と水温目安", rank(livestock), 400),
    section("保存済みの記録", entries, 1250),
    section("カレンダーの予定", rank(plans), 450),
    section("過去の相談でユーザーが書いた内容（未確認）", rank(questions), 250),
  ].join("\n\n");
}

function tankDimensions(tank: Tank) {
  return tank.lengthCm && tank.widthCm && tank.heightCm
    ? `${tank.lengthCm} × ${tank.widthCm} × ${tank.heightCm} cm`
    : tank.size;
}

export function answerTankOverview(question: string, tank: Tank, waterChangeDate?: string) {
  if (!/^(?:この|選択中の)水槽(?:について)?(?:教えて|説明して|紹介して)(?:ください)?[。！？?!\s]*$/.test(question.trim())) return;
  const fields = [
    ["種類", tank.waterType === "saltwater" ? "海水" : "淡水"],
    ["寸法", tankDimensions(tank)],
    ["概算水量", tank.volume ? `約${tank.volume} L` : ""],
    ["飼育生体", tank.livestock || tank.livestockItems?.map(({ name }) => name).join("、")],
    ["水草", tank.plants],
    ["フィルター", [tank.filterType, tank.filterDetails].filter(Boolean).join(" · ")],
    ["機材メモ", tank.equipment],
    ["飼育開始日", tank.startedAt],
    ["次回の水換え予定", waterChangeDate],
    ["水槽メモ", tank.description],
  ];
  return [`「${tank.name}」の登録情報です。`, ...fields.filter(([, value]) => value).map(([label, value]) => `・${label}　${value}`)].join("\n");
}
