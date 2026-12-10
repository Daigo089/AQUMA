import { answerWithBrowserAi } from "./browserAi";
import { useEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createSampleData, kindLabels } from "./data";
import { loadChatHistory, loadChatMemories, loadData, saveChatHistory, saveChatMemories, saveData } from "./storage";
import type { AppData, AquariumRecord, ChatMessage, RecordKind, ScreenId, Tank, TankIconId } from "./types";
import { createRecordsExcel, createRecordsWord } from "./recordExport";
import logoImage from "../AQUMALOGO.png";

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
}

const tankNameCollator = new Intl.Collator("ja", { sensitivity: "base" });

const screenNames: Record<ScreenId, string> = {
  "F-1": "起動画面",
  "F-6": "水槽一覧画面", "F-7": "水槽登録・編集画面", "F-8": "水槽ホーム画面", "F-9": "記録一覧画面", "F-10": "記録追加・編集画面",
  "F-11": "記録詳細画面", "F-12": "AIチャット画面", "F-13": "データグラフ画面", "F-14": "AI分析結果・対応記録画面", "F-16": "プロフィール画面", "F-17": "記録カレンダー",
};

const navItems: Array<{ screen: ScreenId; label: string; icon: string }> = [
  { screen: "F-6", label: "水槽", icon: "◫" }, { screen: "F-9", label: "記録", icon: "≋" },
  { screen: "F-13", label: "水質", icon: "⌁" }, { screen: "F-16", label: "プロフィール", icon: "◉" },
];

const shortDate = (value: string) => new Date(value).toLocaleDateString("ja-JP", { month: "short", day: "numeric" });
const dateTime = (value: string) => new Date(value).toLocaleString("ja-JP", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const exportDate = () => new Date().toLocaleDateString("sv-SE");
function downloadFile(file: Blob, filename: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
function recordExportRows(records: AquariumRecord[], tanks: Tank[]) {
  const tankNames = new Map(tanks.map((tank) => [tank.id, tank.name]));
  return records.map((record) => [
    dateTime(record.date), tankNames.get(record.tankId) ?? "削除済みの水槽", kindLabels[record.kind], record.title, record.detail,
    record.temperature == null ? "" : `${record.temperature} °C`, record.ph?.toString() ?? "",
    record.ammonia == null ? "" : `${record.ammonia} mg/L`, record.nitrite == null ? "" : `${record.nitrite} mg/L`,
    record.nitrate == null ? "" : `${record.nitrate} mg/L`, record.mood ?? "",
  ]);
}
const dateInput = (value?: string) => {
  const date = value ? new Date(value) : new Date();
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
};
const uid = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function imageToData(file: File, maxEdge = 1200): Promise<string> {
  if (file.size > 8 * 1024 * 1024) throw new Error("画像は8MB以下を選択してください。");
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("画像を読み込めませんでした。");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", .78);
  } finally { URL.revokeObjectURL(source); }
}

function Icon({ children }: { children: ReactNode }) { return <span className="icon" aria-hidden="true">{children}</span>; }
function Brand({ compact = false }: { compact?: boolean }) { return <span className={`brand ${compact ? "brand-compact" : ""}`}><span className="brand-image" style={{ backgroundImage: `url(${logoImage})` }} aria-hidden="true"/><b>AQUMA</b></span>; }
function Button({ children, variant = "secondary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  return <button className={`button button-${variant} ${className}`} {...props}>{children}</button>;
}
function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description?: string; action?: ReactNode }) {
  return <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{description && <p className="page-description">{description}</p>}</div>{action}</div>;
}
const tankIcons: Record<TankIconId, { symbol: string; label: string }> = {
  fish: { symbol: "🐟", label: "魚" },
  "tropical-fish": { symbol: "🐠", label: "熱帯魚" },
  shrimp: { symbol: "🦐", label: "エビ" },
  snail: { symbol: "🐌", label: "巻貝" },
  plants: { symbol: "🌿", label: "水草" },
  coral: { symbol: "🪸", label: "サンゴ" },
};

function TankIcon({ tank, className = "" }: { tank: Pick<Tank, "icon" | "iconPhoto" | "style">; className?: string }) {
  if (tank.iconPhoto) return <img className={`${className} tank-icon-photo`} src={tank.iconPhoto} alt=""/>;
  const symbol = tank.icon ? tankIcons[tank.icon]?.symbol : undefined;
  return <span aria-hidden="true" className={`${className} ${symbol ? "tank-icon-symbol" : `tiny-tank tiny-${tank.style}`}`}>{symbol}</span>;
}

function TankArt({ tank, className = "" }: { tank: Tank; className?: string }) {
  return <div className={`tank-art art-${tank.style} ${tank.photo ? "has-photo" : ""} ${className}`} style={tank.photo ? { backgroundImage: `url(${tank.photo})` } : undefined} aria-label={`${tank.name}の水槽写真エリア`} role="img"><span className="art-glow"/><span className="art-plant plant-one"/><span className="art-plant plant-two"/><span className="art-fish"/><span className="art-caption">{tank.photo ? "" : "AQUARIUM PHOTO"}</span></div>;
}

export default function App() {
  const [data, setData] = useState<AppData>(() => loadData());
  const [screen, setScreen] = useState<ScreenId>("F-1");
  const [history, setHistory] = useState<ScreenId[]>([]);
  const [tankId, setTankId] = useState(data.tanks[0]?.id ?? "");
  const [recordId, setRecordId] = useState("");
  const [editTankId, setEditTankId] = useState("");
  const [editRecordId, setEditRecordId] = useState("");
  const [newRecordKind, setNewRecordKind] = useState<RecordKind>("observation");
  const [toast, setToast] = useState("");
  const [collectionIndex, setCollectionIndex] = useState(0);
  const [chatStatus, setChatStatus] = useState("");
  const [chatError, setChatError] = useState("");
  const chatInFlight = useRef(false);
  const [chatHistory, setChatHistory] = useState<Record<string, ChatMessage[]>>(() => loadChatHistory());
  const [chatMemories, setChatMemories] = useState<Record<string, string>>(() => loadChatMemories());
  const [chartRange, setChartRange] = useState<7 | 30>(7);
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [calendarTank, setCalendarTank] = useState("");
  const [filterKind, setFilterKind] = useState<RecordKind | "all">("all");
  const [filterTankId, setFilterTankId] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    saveData(data);
  }, [data]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (screen !== "F-6" || (event.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName))) return;
      if (event.key === "ArrowRight") setCollectionIndex((i) => (i + 1) % Math.max(data.tanks.length, 1));
      if (event.key === "ArrowLeft") setCollectionIndex((i) => (i - 1 + Math.max(data.tanks.length, 1)) % Math.max(data.tanks.length, 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen, data.tanks.length]);

  const sortedTanks = useMemo(() => [...data.tanks].sort((a, b) =>
    tankNameCollator.compare(a.nameReading?.trim() || a.name, b.nameReading?.trim() || b.name)
    || tankNameCollator.compare(a.name, b.name)
  ), [data.tanks]);
  const tank = data.tanks.find((item) => item.id === tankId) ?? data.tanks[0];
  const records = useMemo(() => data.records.filter((item) => item.tankId === tank?.id && !item.archived).sort((a, b) => b.date.localeCompare(a.date)), [data.records, tank?.id]);
  const allRecords = useMemo(() => [...data.records].filter((record) => !record.archived).sort((a, b) => b.date.localeCompare(a.date)), [data.records]);

  function navigate(next: ScreenId, replace = false) {
    setHistory((items) => replace ? items : [...items, screen]);
    setScreen(next);
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  }
  function back(fallback: ScreenId = "F-6") {
    const prev = history[history.length - 1];
    if (prev) { setHistory((items) => items.slice(0, -1)); setScreen(prev); }
    else setScreen(fallback);
  }
  function notify(message: string) { setToast(message); }
  function patchData(update: (current: AppData) => AppData) { setData((current) => update(current)); }
  function openTank(id: string) { setTankId(id); navigate("F-8"); }
  function startTankForm(id = "") { setEditTankId(id); navigate("F-7"); }
  function startRecordForm(id = "", kind: RecordKind = "observation") { setEditRecordId(id); setNewRecordKind(kind); navigate("F-10"); }
  function openCalendar(id: string) {
    setCalendarTank(id);
    setCalendarDate(new Date());
    navigate("F-17");
  }
  function viewRecord(id: string) { setRecordId(id); navigate("F-11"); }
  function addRecord(record: AquariumRecord) {
    patchData((current) => ({ ...current, records: [record, ...current.records] }));
    notify("記録を保存しました");
  }
  function addQuickRecord(tankId: string, kind: RecordKind, detail = "") {
    const timestamp = new Date().toISOString();
    addRecord({ id: uid("record"), tankId, kind, title: kindLabels[kind], detail, date: timestamp, createdAt: timestamp, updatedAt: timestamp });
  }
  function updateRecord(record: AquariumRecord) {
    patchData((current) => ({ ...current, records: current.records.map((item) => item.id === record.id ? { ...record, updatedAt: new Date().toISOString() } : item) }));
    notify("記録を更新しました");
  }
  function deleteRecord(id: string) {
    if (!window.confirm("この記録を削除しますか？記録履歴から非表示になります。")) return;
    patchData((current) => ({ ...current, records: current.records.map((item) => item.id === id ? { ...item, archived: true, updatedAt: new Date().toISOString() } : item) }));
    notify("記録を削除しました");
    back("F-9");
  }
  function saveTank(nextTank: Tank) {
    patchData((current) => ({ ...current, tanks: current.tanks.some((item) => item.id === nextTank.id) ? current.tanks.map((item) => item.id === nextTank.id ? nextTank : item) : [...current.tanks, nextTank] }));
    setTankId(nextTank.id);
    notify("水槽を保存しました");
    setScreen("F-8");
    setHistory((items) => items.slice(0, -1));
  }
  function removeTank(id: string) {
    const target = data.tanks.find((item) => item.id === id);
    if (!target || !window.confirm(`「${target.name}」を削除しますか？関連する記録は履歴として保持されます。`)) return;
    patchData((current) => ({ ...current, tanks: current.tanks.filter((item) => item.id !== id) }));
    setTankId(data.tanks.find((item) => item.id !== id)?.id ?? "");
    notify("水槽を削除しました");
    navigate("F-6");
  }
  async function sendChat(text: string) {
    if (!tank || chatInFlight.current) return;
    chatInFlight.current = true;
    setChatError("");
    setChatStatus("AI相談を準備しています…");
    const currentTankId = tank.id;
    const userMessage: ChatMessage = { id: uid("chat"), role: "user", text, createdAt: new Date().toISOString() };
    const messages = [...(chatHistory[currentTankId] ?? []), userMessage];
    const pendingHistory = { ...chatHistory, [currentTankId]: messages };
    setChatHistory(pendingHistory);
    saveChatHistory(pendingHistory);
    try {
      let answer: string;
      if (import.meta.env.DEV) {
        const response = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text, context: JSON.stringify({ tank, records: records.slice(0, 30), memory: chatMemories[currentTankId] ?? "" }) }),
        });
        const payload = await response.json() as { text?: string; error?: string };
        if (!response.ok || !payload.text) throw new Error(payload.error || "Ollamaから回答を受け取れませんでした。");
        answer = payload.text;
      } else {
        answer = await answerWithBrowserAi(tank, records, chatMemories[currentTankId] ?? "", messages, setChatStatus);
      }
      const assistantMessage: ChatMessage = { id: uid("chat"), role: "assistant", text: answer, createdAt: new Date().toISOString() };
      const nextHistory = { ...pendingHistory, [currentTankId]: [...messages, assistantMessage] };
      setChatHistory(nextHistory);
      if (!saveChatHistory(nextHistory)) notify("会話を保存できませんでした。ブラウザーの空き容量を確認してください。");
    } catch (error) {
      console.warn("AQUMA chat request failed", error);
      setChatError(error instanceof Error ? error.message : "回答を作成できませんでした。もう一度お試しください。");
    } finally {
      chatInFlight.current = false;
      setChatStatus("");
    }
  }
  function saveTankMemory(id: string, note: string) {
    const nextMemories = { ...chatMemories, [id]: note };
    setChatMemories(nextMemories);
    notify(saveChatMemories(nextMemories) ? "水槽メモを保存しました" : "水槽メモを保存できませんでした。空き容量を確認してください。");
  }
  function clearTankChat(id: string) {
    if (chatInFlight.current) return;
    const nextHistory = { ...chatHistory };
    delete nextHistory[id];
    setChatHistory(nextHistory);
    if (!saveChatHistory(nextHistory)) notify("会話履歴を削除できませんでした。");
    else notify("この水槽の会話履歴を削除しました");
  }

  if (screen === "F-1") return <Splash onContinue={() => navigate("F-6", true)} />;

  const activeNav: ScreenId = ["F-8", "F-7"].includes(screen) ? "F-6" : ["F-10", "F-11", "F-17"].includes(screen) ? "F-9" : screen;
  const pageTitle = screen === "F-6" ? "水槽一覧" : screen === "F-7" ? editTankId ? "水槽を編集" : "水槽を登録" : screen === "F-8" ? tank?.name ?? "水槽ホーム" : screen === "F-9" ? "記録" : screen === "F-17" ? "記録カレンダー" : screen === "F-10" ? editRecordId ? "記録を編集" : "新しい記録" : screen === "F-11" ? "記録の詳細" : screen === "F-12" ? "AI相談" : screen === "F-13" ? "データを見る" : screen === "F-14" ? "分析と気づき" : "プロフィール";

  return <div className={`app-frame ${screen === "F-10" && !editRecordId ? "is-quick-record" : ""}`}>
    <aside className="sidebar"><Brand/><div className="tank-sidebar-heading"><span>水槽一覧</span><small>{data.tanks.length}件</small></div><nav className="tank-sidebar-list" aria-label="水槽一覧">
      {sortedTanks.map((item) => <button key={item.id} className={`tank-sidebar-item ${tank?.id === item.id && screen !== "F-6" ? "is-selected" : ""}`} onClick={() => openTank(item.id)} aria-current={tank?.id === item.id && screen !== "F-6" ? "page" : undefined}><TankIcon tank={item} className="tank-sidebar-thumb"/><span className="tank-sidebar-copy"><b>{item.name}</b><small>{item.volume ? `約${item.volume} L` : "水槽情報を見る"}</small></span><i aria-hidden="true">›</i></button>)}
      {!data.tanks.length && <p className="tank-sidebar-empty">登録した水槽がここに表示されます。</p>}
    </nav><button className="tank-sidebar-add" onClick={() => startTankForm()}>＋ 水槽を追加</button></aside>
    <div className="workspace"><header className="topbar"><div className="mobile-brand"><Brand compact/></div><div className="breadcrumbs"><span>AQUMA</span><i>/</i><strong>{pageTitle}</strong></div><div className="top-actions"><button className="avatar top-avatar" onClick={() => navigate("F-16")} aria-label="プロフィール">{data.user.name.slice(0, 1).toUpperCase()}</button></div></header>
      <main className={`main-content ${screen === "F-6" ? "tank-collection-screen" : ""} ${screen === "F-8" ? "tank-home-screen" : ""} ${screen === "F-16" ? "account-screen" : ""}`} key={screen}>
        {screen === "F-6" && <TankCollection tanks={sortedTanks} index={collectionIndex % Math.max(sortedTanks.length, 1)} setIndex={setCollectionIndex} onOpen={openTank} onAdd={() => startTankForm()} onCharts={() => navigate("F-13")} onInsights={() => navigate("F-14")} onAI={() => navigate("F-12")} data={data}/>}
        {screen === "F-7" && <TankForm key={editTankId || "new"} tank={data.tanks.find((item) => item.id === editTankId)} onSave={saveTank} onCancel={() => back("F-6")} onDelete={editTankId ? () => removeTank(editTankId) : undefined}/>}
        {screen === "F-8" && tank && <TankHome tank={tank} messages={chatHistory[tank.id] ?? []} onSendChat={sendChat} chatStatus={chatStatus} chatError={chatError} onQuickRecord={(kind) => addQuickRecord(tank.id, kind)} onSaveMemo={(detail) => addQuickRecord(tank.id, "note", detail)} onRecordWaterQuality={() => startRecordForm("", "measurement")} onCalendar={() => openCalendar(tank.id)} onEdit={() => startTankForm(tank.id)}/>}
        {screen === "F-9" && <RecordList records={allRecords} tanks={data.tanks} filter={filterKind} setFilter={setFilterKind} search={searchTerm} setSearch={setSearchTerm} tankFilter={filterTankId} setTankFilter={setFilterTankId} onAdd={() => startRecordForm()} onOpen={viewRecord} onTank={setTankId} onCalendar={() => openCalendar(filterTankId === "all" ? tank?.id ?? "" : filterTankId)}/>}
        {screen === "F-17" && <RecordCalendar records={allRecords} tanks={sortedTanks} selectedDate={calendarDate} onDateChange={setCalendarDate} selectedTank={sortedTanks.find(({ id }) => id === calendarTank)?.id ?? sortedTanks[0]?.id ?? ""} onTankChange={setCalendarTank} onOpen={viewRecord} onBack={() => back("F-9")} backLabel={history.at(-1) === "F-8" ? "水槽へ戻る" : "記録一覧へ戻る"}/>}
        {screen === "F-10" && <RecordForm key={editRecordId || `new-${newRecordKind}`} record={data.records.find((item) => item.id === editRecordId)} tanks={data.tanks} preferredTank={tank?.id ?? ""} preferredKind={newRecordKind} onSave={(record) => { if (editRecordId) { updateRecord(record); setRecordId(record.id); setScreen("F-11"); setHistory((items) => items.slice(0, -1)); } else addRecord(record); }} onCancel={() => back("F-9")}/>}
        {screen === "F-11" && <RecordDetail record={data.records.find((item) => item.id === recordId)} tank={data.tanks.find((item) => item.id === data.records.find((entry) => entry.id === recordId)?.tankId)} onBack={() => back("F-9")} onEdit={() => startRecordForm(recordId)} onDelete={() => deleteRecord(recordId)}/>}
        {screen === "F-12" && <AIChat tank={tank} records={records} messages={chatHistory[tank?.id ?? ""] ?? []} memory={chatMemories[tank?.id ?? ""] ?? ""} onSend={sendChat} chatStatus={chatStatus} chatError={chatError} onMemorySave={saveTankMemory} onClearHistory={clearTankChat} onTankChange={setTankId} tanks={data.tanks}/>}
        {screen === "F-13" && <DataCharts tanks={data.tanks} tank={tank} records={records} onTankChange={setTankId} range={chartRange} setRange={setChartRange} onAdd={() => startRecordForm("", "measurement")}/>}
        {screen === "F-14" && <Insights tank={tank} records={records} onAddRecord={() => startRecordForm()}/>}
        {screen === "F-16" && <>
          <Account profile={data.user} onSave={(name, email) => { patchData((current) => ({ ...current, user: { ...current.user, name, email } })); notify("プロフィールを保存しました"); }} onTitle={() => { setHistory([]); setScreen("F-1"); }}/>
          <ProfileSettings onReset={() => {
            if (!window.confirm("サンプルデータを読み込みますか？現在の水槽と記録は置き換わります。")) return;
            setData(createSampleData());
            notify("サンプルデータを読み込みました");
          }}/>
        </>}
      </main>
      {!(screen === "F-10" && !editRecordId) && <MobileNav active={activeNav} onNavigate={navigate}/>}
      <div className={`toast ${toast ? "toast-visible" : ""}`} role="status" aria-live="polite">{toast}</div>
      <span className="screen-id" aria-label="画面ID">{screen} · {screenNames[screen]}</span>
    </div>
  </div>;
}

function Splash({ onContinue }: { onContinue: () => void }) {
  return <button className="splash-screen splash-logo-only" onClick={onContinue} aria-label="タップしてAQUMAをはじめる">
    <span className="title-water-caustics" aria-hidden="true"/><span className="title-water-glow" aria-hidden="true"/>
    <span className="title-logo-wrap"><img className="splash-logo-image" src={logoImage} alt="" /></span>
    <span className="title-start">タップしてはじめる <i aria-hidden="true">↓</i></span>
  </button>;
}

function MobileNav({ active, onNavigate }: { active: ScreenId; onNavigate: (screen: ScreenId) => void }) {
  return <nav className="mobile-nav" aria-label="メインナビゲーション">{navItems.map((item) => <button key={item.screen} className={active === item.screen ? "is-active" : ""} onClick={() => onNavigate(item.screen)}><Icon>{item.icon}</Icon><span>{item.label}</span></button>)}</nav>;
}

function TankCollection({ tanks, index, setIndex, onOpen, onAdd, onCharts, onInsights, onAI, data }: { tanks: Tank[]; index: number; setIndex: (fn: (i: number) => number) => void; onOpen: (id: string) => void; onAdd: () => void; onCharts: () => void; onInsights: () => void; onAI: () => void; data: AppData }) {
  const swipeStart = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const suppressCardClick = useRef(false);
  const current = tanks[index] ?? tanks[0];
  const welcomeDate = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(new Date()).toUpperCase();
  const latestMeasurement = current ? data.records.filter((item) => item.tankId === current.id && item.kind === "measurement" && !item.archived).sort((a, b) => b.date.localeCompare(a.date))[0] : undefined;
  function startPhotoSwipe(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    suppressCardClick.current = false;
    swipeStart.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function endPhotoSwipe(event: ReactPointerEvent<HTMLButtonElement>) {
    const start = swipeStart.current;
    if (start?.pointerId !== event.pointerId) return;
    swipeStart.current = null;
    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaX) < 35 || Math.abs(deltaX) <= Math.abs(deltaY)) return;
    suppressCardClick.current = true;
    if (tanks.length > 1) {
      setIndex((i) => (i + (deltaX < 0 ? 1 : -1) + tanks.length) % tanks.length);
    }
  }
  if (!tanks.length) return <>
    <div className="welcome-row beginner-welcome"><div><p className="eyebrow">はじめての方へ</p><h1>まずは水槽を登録しましょう。</h1><p className="page-description">水槽名・寸法・飼育している魚や生き物を入力してください。水量は寸法から概算します。</p></div></div>
    <section className="beginner-start surface-panel"><div className="beginner-start-icon">1</div><div className="beginner-start-copy"><p className="eyebrow">STEP 1 · まずはここから</p><h2>水槽に名前と寸法を登録</h2><p>「リビングの水槽」などの名前と、幅・奥行き・高さを入力します。水量は自動で概算します。</p><Button variant="primary" onClick={onAdd}>水槽を登録する <span>→</span></Button></div><div className="beginner-next-steps"><div><b>2</b><span><strong>今日の様子を記録</strong><small>魚の元気さや気づきをメモ</small></span></div><div><b>3</b><span><strong>水質の数値を記録</strong><small>測定したときだけで大丈夫</small></span></div></div></section>
    <p className="beginner-reassurance">毎日すべてを記録する必要はありません。まずは水槽を眺めて、気づいたことを残すところから始めましょう。</p>
  </>;
  return <>
    <div className="welcome-row"><div><p className="eyebrow">{welcomeDate} <span className="eyebrow-rule"/> YOUR AQUARIUM JOURNAL</p><h1>おかえりなさい、{data.user.name}<span className="aqua-period">。</span></h1><p className="page-description">水槽を、もっと深く。今日の変化を記録してみましょう。</p></div></div>
    <div className="dashboard-grid"><section className="collection-column"><div className="collection-heading"><div><p className="eyebrow">YOUR COLLECTION <span>· {tanks.length} TANKS</span></p><h2>水槽一覧</h2></div><div className="carousel-control"><span><b>{String(index + 1).padStart(2, "0")}</b> / {String(tanks.length).padStart(2, "0")}</span></div></div>
      <div className="featured-tank" key={current.id}><button className="featured-art-button" onPointerDown={startPhotoSwipe} onPointerUp={endPhotoSwipe} onLostPointerCapture={(event) => {
        if (swipeStart.current?.pointerId === event.pointerId) swipeStart.current = null;
      }} onClick={(event) => {
        if (event.detail > 0 && suppressCardClick.current) return;
        onOpen(current.id);
      }} aria-label={`${current.name}。左右にスワイプして水槽を切り替え、タップで開く`}><TankArt tank={current}/><span className="art-label"><i/> 水槽</span><span className="photo-hint">クリックして水槽を開く ↗</span></button><div className="featured-copy"><div className="feature-topline"><span>{current.style === "forest" ? "水草レイアウト" : current.style === "river" ? "渓流・自然" : "ブルー・海水風"}</span><button className="icon-button" onClick={onAdd} aria-label="水槽を追加">＋</button></div><button className="tank-title-button" onClick={() => onOpen(current.id)}><h3>{(current.icon || current.iconPhoto) && <TankIcon tank={current}/>} {current.name}</h3><span>↗</span></button><p className="tank-subtitle">{current.lengthCm && current.widthCm && current.heightCm ? `${current.lengthCm} × ${current.widthCm} × ${current.heightCm} cm` : "寸法未登録"}{current.volume ? <> <i/> 約{current.volume} L</> : null}</p><div className="feature-metrics"><Metric label="水温" value={latestMeasurement?.temperature?.toFixed(1) ?? "—"} unit="°C"/><Metric label="pH" value={latestMeasurement?.ph?.toFixed(1) ?? "—"}/><Metric label="硝酸塩" value={latestMeasurement?.nitrate?.toString() ?? "—"} unit="mg/L"/></div><div className="feature-foot"><span>{latestMeasurement ? `最終測定：${shortDate(latestMeasurement.date)}` : "測定値はまだありません"}</span><button onClick={() => onOpen(current.id)}>水槽を開く <b>→</b></button></div></div></div>
      <div className="tank-selector-row"><div className="tank-selector">{tanks.map((item, i) => <button key={item.id} className={i === index ? "selected" : ""} onClick={() => { setIndex(() => i); if (i === index) onOpen(item.id); }}><TankIcon tank={item}/>{item.name}<i>{String(i + 1).padStart(2, "0")}</i></button>)}<button type="button" className="tank-selector-add" onClick={onAdd}>＋ 水槽を追加</button></div><span className="keyboard-hint">左右にスワイプ・← → キーで切り替え</span></div>
      <div className="below-grid"><button className="mini-feature" onClick={onCharts}><span className="mini-icon">⌁</span><span><small>DATA & TRENDS</small><b>水槽の変化を見る</b></span><i>↗</i><div className="mini-spark"><svg viewBox="0 0 120 30"><path d="M0 24 C15 22 17 11 31 15 S49 22 61 13 78 17 91 8 108 12 120 3"/></svg></div></button><button className="mini-feature" onClick={onInsights}><span className="mini-icon">≋</span><span><small>RECORD SUMMARY</small><b>記録を振り返る</b></span><i>↗</i></button></div>
    </section><aside className="right-column"><div className="insight-teaser"><div className="insight-orbit"/><p className="eyebrow">AQUUMA INSIGHT</p><span className="insight-star">✳</span><h3>記録の先に、<br/><em>気づきがある。</em></h3><p>水槽の変化を一緒に振り返りましょう。記録をもとに、確認のヒントをご案内します。</p><button onClick={onAI}>AIに相談する <b>↗</b></button></div>
    </aside></div>
  </>;
}

function Metric({ label, value, unit }: { label: string; value: string; unit?: string }) { return <div className="metric"><span>{label}</span><strong>{value}<small>{unit}</small></strong></div>; }
function EmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) { return <div className="empty-state"><span>◌</span><h3>{title}</h3><p>{text}</p>{action}</div>; }

function TankHome({ tank, messages, onSendChat, chatStatus, chatError, onQuickRecord, onSaveMemo, onRecordWaterQuality, onCalendar, onEdit }: { tank: Tank; messages: ChatMessage[]; onSendChat: (text: string) => void; chatStatus: string; chatError: string; onQuickRecord: (kind: RecordKind) => void; onSaveMemo: (detail: string) => void; onRecordWaterQuality: () => void; onCalendar: () => void; onEdit: () => void }) {
  const [memoOpen, setMemoOpen] = useState(false);
  const dimensions = tank.lengthCm && tank.widthCm && tank.heightCm ? `${tank.lengthCm} × ${tank.widthCm} × ${tank.heightCm} cm` : "寸法未登録";
  const quickKinds: RecordKind[] = ["feeding", "care", "measurement", "water"];
  return <>
    <PageHeading eyebrow="水槽の記録" title={tank.name} description={`${dimensions}${tank.volume ? ` · 約${tank.volume} L` : ""}`} action={<Button onClick={onEdit}>水槽情報を編集</Button>}/>
    <div className="beginner-tip"><b>毎日の管理は、まず「よく見る」ことから。</b><span>魚の泳ぎ方や食べ方など、気づいた変化があれば記録しましょう。水質測定や水換えは、必要なときに行った内容を残せば十分です。</span></div>
    <div className="tank-home-layout">
      <div className="tank-home-main">
        <TankArt tank={tank} className="tank-home-art"/>
        <Button className="tank-calendar-button" onClick={onCalendar}>記録カレンダー</Button>
      </div>
      <aside className="tank-home-aside">
        <section className="surface-panel tank-quick-actions">
          <div className="panel-title-row"><div><p className="eyebrow">QUICK RECORD</p><h2>水槽の記録</h2></div></div>
          <div className="tank-quick-action-grid">{quickKinds.map((kind) => <Button key={kind} onClick={() => onQuickRecord(kind)}>{kindLabels[kind]}</Button>)}</div>
          <Button variant="primary" className="tank-memo-button" onClick={() => setMemoOpen(true)}>メモを残す</Button>
          <button className="chart-callout" onClick={onRecordWaterQuality}><span>⌁</span><div><b>水質を記録</b><small>水温やpHを入力</small></div><i>→</i></button>
        </section>
        <TankAIChatPanel tank={tank} messages={messages} onSend={onSendChat} chatStatus={chatStatus} chatError={chatError}/>
        <div className="ad-slot" aria-label="広告掲載スペース"><span>広告</span><b>広告掲載スペース</b></div>
      </aside>
    </div>
    {memoOpen && <MemoDialog onClose={() => setMemoOpen(false)} onSave={(detail) => { onSaveMemo(detail); setMemoOpen(false); }}/>}
  </>;
}

function ChatStatus({ status, error }: { status: string; error: string }) {
  if (error) return <p className="form-error" role="alert">{error}</p>;
  if (status) return <p className="muted-copy" role="status">{status}</p>;
  return null;
}

function TankAIChatPanel({ tank, messages, onSend, chatStatus, chatError }: { tank: Tank; messages: ChatMessage[]; onSend: (text: string) => void; chatStatus: string; chatError: string }) {
  const [input, setInput] = useState("");
  const messageEnd = useRef<HTMLDivElement>(null);
  useEffect(() => { messageEnd.current?.scrollIntoView({ behavior: scrollBehavior(), block: "end" }); }, [messages]);
  function submit(event: FormEvent) {
    event.preventDefault();
    const text = input.trim();
    if (!text || chatStatus) return;
    onSend(text);
    setInput("");
  }
  return <section className="surface-panel tank-ai-entry" aria-label="AIに相談">
    <div className="tank-ai-heading"><span>✳</span><div><p className="eyebrow">AI CHAT</p><h2>AIに相談</h2></div></div>
    <div className="tank-ai-messages" aria-live="polite">
      {!messages.length && <div className="chat-message assistant"><span className="chat-avatar">✳</span><div><b>AQUMA Guide</b><p>{tank.name}の記録をもとに、気になることを一緒に確認します。</p></div></div>}
      {messages.map((message) => <div className={`chat-message ${message.role}`} key={message.id}>{message.role === "assistant" && <span className="chat-avatar">✳</span>}<div><p>{message.text}</p></div></div>)}
      <div ref={messageEnd}/>
    </div>
    <ChatStatus status={chatStatus} error={chatError}/>
    <form className="tank-ai-prompt" onSubmit={submit}>
      <input value={input} onChange={(event) => setInput(event.target.value)} placeholder="水槽について相談する…" aria-label="AIへの相談内容" />
      <button type="submit" disabled={!input.trim() || !!chatStatus} aria-label="相談を送信">↑</button>
    </form>
  </section>;
}

function MemoDialog({ onClose, onSave }: { onClose: () => void; onSave: (detail: string) => void }) {
  const [detail, setDetail] = useState("");
  function submit(event: FormEvent) { event.preventDefault(); if (detail.trim()) onSave(detail.trim()); }
  return <div className="memo-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="memo-dialog surface-panel" role="dialog" aria-modal="true" aria-labelledby="memo-dialog-title"><div className="panel-title-row"><div><p className="eyebrow">水槽の記録</p><h2 id="memo-dialog-title">メモを残す</h2></div><button className="icon-button" type="button" aria-label="閉じる" onClick={onClose}>×</button></div><form onSubmit={submit}><label className="field">メモ<textarea autoFocus rows={5} maxLength={2000} value={detail} onChange={(event) => setDetail(event.target.value)} placeholder="水槽の様子や気づいたことを入力"/></label><div className="form-footer"><Button type="button" onClick={onClose}>キャンセル</Button><span/><Button variant="primary" type="submit" disabled={!detail.trim()}>メモを保存</Button></div></form></section></div>;
}

function otherEquipmentSummary(tank: Tank) {
  const items = (tank.otherEquipmentItems ?? []).map((item) => [item.name, item.details].filter(Boolean).join(" · "));
  return [tank.equipment, ...items].filter(Boolean).join("、");
}
function equipmentSummary(present?: boolean, details?: string) {
  if (present == null) return "未登録";
  return present ? `あり${details?.trim() ? ` · ${details.trim()}` : ""}` : "なし";
}
function EquipmentCheckRow({ label, checked, details, onCheckedChange, onDetailsChange, presenceText = "あり", detailsPlaceholder = "メーカー・型番（任意）", filterType, onFilterTypeChange }: { label: string; checked: boolean; details: string; onCheckedChange: (checked: boolean) => void; onDetailsChange: (details: string) => void; presenceText?: string; detailsPlaceholder?: string; filterType?: string; onFilterTypeChange?: (value: string) => void }) {
  return <div className={`equipment-check-row ${onFilterTypeChange ? "filter-equipment-row" : ""}`}><label><input type="checkbox" checked={checked} onChange={(event) => onCheckedChange(event.target.checked)}/><span>{label}{presenceText}</span></label>{onFilterTypeChange && <select className="filter-type-select" aria-label="フィルター方式" value={filterType ?? ""} onChange={(event) => onFilterTypeChange(event.target.value)} disabled={!checked}><option value="">方式（任意）</option><option>外部式</option><option>上部式</option><option>外掛け式</option><option>底面式</option><option>スポンジ式</option><option>投げ込み式</option><option>オーバーフロー</option><option>その他</option></select>}<input type="text" value={details} onChange={(event) => onDetailsChange(event.target.value)} placeholder={detailsPlaceholder} aria-label={`${label}のメーカー・型番`} disabled={!checked}/></div>;
}
function Fact({ label, value }: { label: string; value: string }) { return <div className="fact-row"><span>{label}</span><p>{value || "未登録"}</p></div>; }
function RecordRow({ record, onClick }: { record: AquariumRecord; onClick: () => void }) { return <button className="record-row" onClick={onClick}><span className={`record-kind kind-${record.kind}`}>{record.kind === "measurement" ? "⌁" : record.kind === "water" ? "◉" : record.kind === "feeding" ? "✳" : "↗"}</span><span className="record-row-copy"><b>{record.title}</b><small>{record.detail}</small></span><time>{dateTime(record.date)}</time><i>→</i></button>; }

function TankForm({ tank, onSave, onCancel, onDelete }: { tank?: Tank; onSave: (tank: Tank) => void; onCancel: () => void; onDelete?: () => void }) {
  const [form, setForm] = useState<Tank>(() => {
    if (!tank) return { id: uid("tank"), name: "", nameReading: "", style: "forest" as Tank["style"], size: "", volume: 0, startedAt: "", livestock: "", livestockItems: [{ id: uid("livestock"), name: "" }], plants: "", equipment: "", otherEquipmentItems: [] as NonNullable<Tank["otherEquipmentItems"]>, filterPresent: false, heaterPresent: false, airPumpPresent: false, lightingPresent: false, thermometerPresent: false, bacteriaProductsPresent: false, chlorineRemoverPresent: false, waterConditionerPresent: false, description: "", createdAt: new Date().toISOString() };
    const livestockItems = tank.livestockItems?.length ? tank.livestockItems : [{ id: uid("livestock"), name: tank.livestock ?? "" }];
    const otherEquipmentItems = tank.otherEquipmentItems ?? (tank.equipment.trim() ? [{ id: uid("equipment"), name: tank.equipment, details: "" }] : []);
    return { ...tank, livestockItems, equipment: tank.otherEquipmentItems ? tank.equipment : "", otherEquipmentItems, filterPresent: tank.filterPresent ?? Boolean(tank.filterType), bacteriaProductsPresent: tank.bacteriaProductsPresent ?? Boolean(tank.bacteriaProducts), chlorineRemoverPresent: tank.chlorineRemoverPresent ?? false, waterConditionerPresent: tank.waterConditionerPresent ?? Boolean(tank.waterConditionerProducts) };
  });
  const [plantsItems, setPlantsItems] = useState<string[]>(() => tank?.plants ? tank.plants.split(/[,、\n]/).map((item) => item.trim()).filter(Boolean) : []);
  const [startedAtInput, setStartedAtInput] = useState(() => (tank?.startedAt ?? "").replace(/-/g, "/"));
  const [error, setError] = useState("");
  const [iconPhotoError, setIconPhotoError] = useState("");
  const [loadingIconPhoto, setLoadingIconPhoto] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pendingTank, setPendingTank] = useState<Tank | null>(null);
  const widthCm = Number(form.lengthCm);
  const depthCm = Number(form.widthCm);
  const heightCm = Number(form.heightCm);
  const estimatedVolume = widthCm > 0 && depthCm > 0 && heightCm > 0 ? Math.round(widthCm * depthCm * heightCm / 1000) : 0;
  function update<K extends keyof Tank>(key: K, value: Tank[K]) { setForm((current) => ({ ...current, [key]: value })); }
  function updateStartedAt(value: string) {
    const digits = value.replace(/\D/g, "").slice(0, 8);
    const formatted = digits.length <= 4 ? digits : digits.length <= 6 ? `${digits.slice(0, 4)}/${digits.slice(4)}` : `${digits.slice(0, 4)}/${digits.slice(4, 6)}/${digits.slice(6)}`;
    setStartedAtInput(formatted);
    setError("");
    if (!digits) { update("startedAt", ""); return; }
    if (digits.length !== 8) { update("startedAt", ""); return; }
    const year = Number(digits.slice(0, 4));
    const month = Number(digits.slice(4, 6));
    const day = Number(digits.slice(6, 8));
    const date = new Date(year, month - 1, day);
    const valid = year >= 1000 && date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
    update("startedAt", valid ? `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}` : "");
  }
  async function choosePhoto(file?: File) {
    if (!file) return;
    setError("");
    try { update("photo", await imageToData(file)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "画像を読み込めませんでした。"); }
  }
  async function chooseIconPhoto(file: File) {
    setLoadingIconPhoto(true);
    setIconPhotoError("");
    try {
      update("iconPhoto", await imageToData(file, 128));
    } catch (reason) {
      setIconPhotoError(reason instanceof Error ? reason.message : "アイコン写真を読み込めませんでした。");
    } finally {
      setLoadingIconPhoto(false);
    }
  }
  function choosePresetIcon(icon?: TankIconId) {
    setIconPhotoError("");
    setForm((current) => ({ ...current, icon, iconPhoto: undefined }));
  }
  function addPlant() { setPlantsItems((items) => [...items, ""]); }
  function editPlant(index: number, value: string) { setPlantsItems((items) => items.map((item, itemIndex) => itemIndex === index ? value : item)); }
  function removePlant(index: number) { setPlantsItems((items) => items.filter((_, itemIndex) => itemIndex !== index)); }
  function addLivestockItem() {
    update("livestockItems", [...(form.livestockItems ?? []), { id: uid("livestock"), name: "" }]);
  }
  function editLivestockItem(id: string, name: string) {
    setForm((current) => ({ ...current, livestockItems: (current.livestockItems ?? []).map((item) => item.id === id ? { ...item, name } : item) }));
  }
  function removeLivestockItem(id: string) {
    const items = (form.livestockItems ?? []).filter((item) => item.id !== id);
    update("livestockItems", items.length ? items : [{ id: uid("livestock"), name: "" }]);
  }
  function addOtherEquipment() {
    const items = form.otherEquipmentItems ?? [];
    update("otherEquipmentItems", [...items, { id: uid("equipment"), name: "", details: "" }]);
  }
  function editOtherEquipment(id: string, key: "name" | "details", value: string) {
    setForm((current) => ({ ...current, otherEquipmentItems: (current.otherEquipmentItems ?? []).map((item) => item.id === id ? { ...item, [key]: value } : item) }));
  }
  function removeOtherEquipment(id: string) {
    update("otherEquipmentItems", (form.otherEquipmentItems ?? []).filter((item) => item.id !== id));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (loadingIconPhoto) return;
    setAttempted(true);
    const missing = [!form.name.trim() && "水槽名", (!form.lengthCm || (Number(form.lengthCm) < 1 || Number(form.lengthCm) > 1000)) && "幅（1cm以上）", (!form.widthCm || (Number(form.widthCm) < 1 || Number(form.widthCm) > 1000)) && "奥行き（1cm以上）", (!form.heightCm || (Number(form.heightCm) < 1 || Number(form.heightCm) > 1000)) && "高さ（1cm以上）", !(form.livestockItems ?? []).some((item) => item.name.trim()) && "飼育生体"].filter(Boolean);
    if (missing.length) { setError(`必須項目を入力してください：${missing.join("・")}`); return; }
    if (startedAtInput && !form.startedAt) { setError("飼育開始日が正しくありません。8桁で入力してください（例：20261203）。"); return; }
    const livestockItems = (form.livestockItems ?? []).map((item) => ({ ...item, name: item.name.trim() })).filter((item) => item.name);
    const otherEquipmentItems = (form.otherEquipmentItems ?? []).filter((item) => item.name.trim() || item.details.trim()).map((item) => ({ ...item, name: item.name.trim(), details: item.details.trim() }));
    setPendingTank({ ...form, name: form.name.trim(), nameReading: form.nameReading?.trim() || undefined, livestock: livestockItems.map((item) => item.name).join("、"), livestockItems, plants: plantsItems.map((item) => item.trim()).filter(Boolean).join("、"), volume: estimatedVolume, otherEquipmentItems });
    setError("");
    setConfirming(true);
  }
  if (confirming && pendingTank) {
    const confirmationRows: Array<[string, ReactNode]> = [
      ["水槽名", pendingTank.name],
      ["アイコン", pendingTank.iconPhoto
        ? <span className="tank-icon-photo-preview"><TankIcon tank={pendingTank}/> 写真</span>
        : pendingTank.icon ? tankIcons[pendingTank.icon]?.label ?? "標準" : "標準"],
      ["水槽名のよみがな", pendingTank.nameReading ?? ""],
      ["水槽の寸法", `${pendingTank.lengthCm} × ${pendingTank.widthCm} × ${pendingTank.heightCm} cm`],
      ["水量の概算", `約${pendingTank.volume} L`],
      ["飼育開始日", pendingTank.startedAt || "未入力"],
      ["飼育生体", pendingTank.livestock || "未入力"],
      ["水草", pendingTank.plants || "特になし"],
      ["フィルター", equipmentSummary(pendingTank.filterPresent, pendingTank.filterDetails)],
      ["フィルター方式", pendingTank.filterType || "未選択"],
      ["ヒーター", equipmentSummary(pendingTank.heaterPresent, pendingTank.heaterDetails)],
      ["エアポンプ（酸素ポンプ）", equipmentSummary(pendingTank.airPumpPresent, pendingTank.airPumpDetails)],
      ["照明", equipmentSummary(pendingTank.lightingPresent, pendingTank.lightingDetails)],
      ["水温計", equipmentSummary(pendingTank.thermometerPresent, pendingTank.thermometerDetails)],
      ["バクテリア剤", equipmentSummary(pendingTank.bacteriaProductsPresent, pendingTank.bacteriaProducts)],
      ["カルキ抜き", equipmentSummary(pendingTank.chlorineRemoverPresent, pendingTank.chlorineRemoverProduct)],
      ["その他の水質調整剤", equipmentSummary(pendingTank.waterConditionerPresent, pendingTank.waterConditionerProducts)],
      ["その他の機材", otherEquipmentSummary(pendingTank) || "特になし"],
      ["メモ", pendingTank.description || "なし"],
    ];
    return <><PageHeading eyebrow="水槽の準備" title="入力内容の確認" description="入力した内容を確認して、登録を確定してください。"/><section className="surface-panel editor-form tank-confirmation">{pendingTank.photo && <img className="upload-preview" src={pendingTank.photo} alt="登録する水槽の写真"/>}<dl>{confirmationRows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><div className="form-footer"><Button type="button" onClick={() => setConfirming(false)}>戻って編集</Button><span/><Button variant="primary" type="button" onClick={() => onSave(pendingTank)}>{tank ? "変更を保存" : "この内容で登録"}</Button></div></section></>;
  }
  return <><PageHeading eyebrow="水槽の準備" title={tank ? "水槽の情報を編集" : "水槽を登録"} description="水槽名・寸法・飼育している魚や生き物を入力してください。水量は寸法から概算します。"/><form className="surface-panel editor-form" onSubmit={submit} onKeyDown={(event) => { if (event.key === "Enter" && !(event.target instanceof HTMLTextAreaElement)) event.preventDefault(); }}><div className="editor-grid">
    <label className="field wide">水槽の写真（任意） <input type="file" accept="image/*" onChange={(e) => void choosePhoto(e.target.files?.[0])}/>{form.photo && <img className="upload-preview" src={form.photo} alt="水槽写真プレビュー"/>}<small className="field-hint">画像は端末内で縮小して保存します（最大8MB）。</small></label>
    <label className={`field wide ${attempted && !form.name.trim() ? "field-invalid" : ""}`}>水槽の名前（必須） <input value={form.name} onChange={(e) => update("name", e.target.value)} placeholder="例：リビングの水槽" maxLength={40}/>{attempted && !form.name.trim() && <small className="validation-message">水槽名を入力してください。</small>}</label>
    <fieldset className="field-group wide tank-icon-field">
      <legend>水槽アイコン</legend>
      <div className="tank-icon-options">
        <label>
          <input type="radio" name="tank-icon" checked={!form.icon && !form.iconPhoto} disabled={loadingIconPhoto} onChange={() => choosePresetIcon()}/>
          <span className="tank-icon-option"><TankIcon tank={{ style: form.style }}/><span>標準</span></span>
        </label>
        {(Object.entries(tankIcons) as [TankIconId, (typeof tankIcons)[TankIconId]][]).map(([id, { label }]) => <label key={id}>
          <input type="radio" name="tank-icon" checked={form.icon === id && !form.iconPhoto} disabled={loadingIconPhoto} onChange={() => choosePresetIcon(id)}/>
          <span className="tank-icon-option"><TankIcon tank={{ style: form.style, icon: id }}/><span>{label}</span></span>
        </label>)}
      </div>
      <div className="tank-icon-upload">
        <label className="field">
          アイコンに使う写真
          <input type="file" accept="image/*" disabled={loadingIconPhoto} onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void chooseIconPhoto(file);
          }}/>
          <small className="field-hint">最大8MB。端末内で縮小して保存します。</small>
        </label>
        {form.iconPhoto && <div className="tank-icon-photo-preview">
          <img className="tank-icon-photo" src={form.iconPhoto} alt="アイコン写真のプレビュー"/>
          <Button type="button" disabled={loadingIconPhoto} onClick={() => choosePresetIcon(form.icon)}>写真を外す</Button>
        </div>}
        {loadingIconPhoto && <p className="field-hint" role="status">写真を読み込んでいます…</p>}
        {iconPhotoError && <p className="form-error" role="alert">{iconPhotoError}</p>}
      </div>
    </fieldset>
    <label className="field wide">水槽名のよみがな（任意） <input value={form.nameReading ?? ""} onChange={(e) => update("nameReading", e.target.value)} placeholder="例：りびんぐのすいそう" maxLength={80}/><small>五十音順の並び替えに使います。</small></label>
    <div className="field-group wide"><p className="field-group-label">水槽の寸法（必須） <span>幅 × 奥行き × 高さから水量を概算します</span></p><div className="measurement-inputs"><label className={`field ${attempted && (!form.lengthCm || (Number(form.lengthCm) < 1 || Number(form.lengthCm) > 1000)) ? "field-invalid" : ""}`}>幅 (cm)<input type="number" value={form.lengthCm ?? ""} onChange={(e) => update("lengthCm", e.target.value)} placeholder="60"/>{attempted && (!form.lengthCm || (Number(form.lengthCm) < 1 || Number(form.lengthCm) > 1000)) && <small className="validation-message">1〜1,000cmで入力してください。</small>}</label><label className={`field ${attempted && (!form.widthCm || (Number(form.widthCm) < 1 || Number(form.widthCm) > 1000)) ? "field-invalid" : ""}`}>奥行き (cm)<input type="number" value={form.widthCm ?? ""} onChange={(e) => update("widthCm", e.target.value)} placeholder="30"/>{attempted && (!form.widthCm || (Number(form.widthCm) < 1 || Number(form.widthCm) > 1000)) && <small className="validation-message">1〜1,000cmで入力してください。</small>}</label><label className={`field ${attempted && (!form.heightCm || (Number(form.heightCm) < 1 || Number(form.heightCm) > 1000)) ? "field-invalid" : ""}`}>高さ (cm)<input type="number" value={form.heightCm ?? ""} onChange={(e) => update("heightCm", e.target.value)} placeholder="36"/>{attempted && (!form.heightCm || (Number(form.heightCm) < 1 || Number(form.heightCm) > 1000)) && <small className="validation-message">1〜1,000cmで入力してください。</small>}</label></div></div>
    <div className="field calculated-volume"><span>水量の概算</span><strong>{estimatedVolume ? `約${estimatedVolume} L` : "寸法を入力してください"}</strong><small>幅 × 奥行き × 高さ ÷ 1,000。実際の水量は底砂などで少なくなります。</small></div>
    <label className="field">飼育開始日（任意） <input className="date-text-input" type="text" inputMode="numeric" autoComplete="off" value={startedAtInput} onChange={(e) => updateStartedAt(e.target.value)} placeholder="年/月/日" maxLength={10}/><small className="field-hint">8桁で入力します（例：20261203）。「/」は自動で入ります。分からない場合は空欄で大丈夫です。</small></label>
    <div className={`field-group wide livestock-list ${attempted && !(form.livestockItems ?? []).some((item) => item.name.trim()) ? "field-invalid" : ""}`}><div className="other-equipment-heading"><p className="field-group-label">飼っている魚や生き物（必須） <span>1項目以上入力してください</span></p><Button type="button" onClick={addLivestockItem}>＋ 追加</Button></div>{(form.livestockItems ?? []).map((item, index) => <div className="livestock-entry" key={item.id}><input type="text" value={item.name} onChange={(e) => editLivestockItem(item.id, e.target.value)} placeholder={index === 0 ? "例：メダカ 5匹" : "魚・生き物の種類や匹数"} aria-label={`飼育生体 ${index + 1}`}/><Button type="button" className="remove-equipment-button" onClick={() => removeLivestockItem(item.id)}>削除</Button></div>)}<small className="field-hint">魚や生き物ごとに入力します。不明なら「不明」、これから飼う場合は「飼育予定」と入力してください。</small>{attempted && !(form.livestockItems ?? []).some((item) => item.name.trim()) && <small className="validation-message">飼育生体を1項目以上入力してください。</small>}</div>
    <div className="field-group wide livestock-list"><div className="other-equipment-heading"><p className="field-group-label">水草（任意） <span>水草がある場合は追加してください</span></p><Button type="button" onClick={addPlant}>＋ 追加</Button></div>{plantsItems.map((plant, index) => <div className="livestock-entry" key={`plant-${index}`}><input type="text" value={plant} onChange={(event) => editPlant(index, event.target.value)} placeholder="水草の名前" aria-label={`水草 ${index + 1}`}/><Button type="button" className="remove-equipment-button" onClick={() => removePlant(index)}>削除</Button></div>)}{plantsItems.length === 0 && <small className="field-hint">登録がない場合は「特になし」として表示されます。</small>}</div>
    <div className="field-group wide equipment-checklist"><p className="field-group-label">主な飼育機材 <span>チェックあり＝使用中、未チェック＝なし</span></p>
      <EquipmentCheckRow label="フィルター" checked={Boolean(form.filterPresent)} details={form.filterDetails ?? ""} onCheckedChange={(value) => { update("filterPresent", value); if (!value) update("filterType", ""); }} onDetailsChange={(value) => update("filterDetails", value)} filterType={form.filterType ?? ""} onFilterTypeChange={(value) => update("filterType", value)}/>
      <EquipmentCheckRow label="ヒーター" checked={Boolean(form.heaterPresent)} details={form.heaterDetails ?? ""} onCheckedChange={(value) => update("heaterPresent", value)} onDetailsChange={(value) => update("heaterDetails", value)}/>
      <EquipmentCheckRow label="エアポンプ（酸素ポンプ）" checked={Boolean(form.airPumpPresent)} details={form.airPumpDetails ?? ""} onCheckedChange={(value) => update("airPumpPresent", value)} onDetailsChange={(value) => update("airPumpDetails", value)}/>
      <EquipmentCheckRow label="照明" checked={Boolean(form.lightingPresent)} details={form.lightingDetails ?? ""} onCheckedChange={(value) => update("lightingPresent", value)} onDetailsChange={(value) => update("lightingDetails", value)}/>
      <EquipmentCheckRow label="水温計" checked={Boolean(form.thermometerPresent)} details={form.thermometerDetails ?? ""} onCheckedChange={(value) => update("thermometerPresent", value)} onDetailsChange={(value) => update("thermometerDetails", value)}/>
      <EquipmentCheckRow label="バクテリア剤" presenceText="を使用中" details={form.bacteriaProducts ?? ""} detailsPlaceholder="商品名・メーカー（任意）" checked={Boolean(form.bacteriaProductsPresent)} onCheckedChange={(value) => update("bacteriaProductsPresent", value)} onDetailsChange={(value) => update("bacteriaProducts", value)}/>
      <EquipmentCheckRow label="カルキ抜き" presenceText="を使用中" details={form.chlorineRemoverProduct ?? ""} detailsPlaceholder="商品名・メーカー（任意）" checked={Boolean(form.chlorineRemoverPresent)} onCheckedChange={(value) => update("chlorineRemoverPresent", value)} onDetailsChange={(value) => update("chlorineRemoverProduct", value)}/>
      <EquipmentCheckRow label="その他の水質調整剤" presenceText="を使用中" details={form.waterConditionerProducts ?? ""} detailsPlaceholder="商品名・メーカー（任意）" checked={Boolean(form.waterConditionerPresent)} onCheckedChange={(value) => update("waterConditionerPresent", value)} onDetailsChange={(value) => update("waterConditionerProducts", value)}/>
    </div>
    <div className="field-group wide other-equipment-group"><div className="other-equipment-heading"><p className="field-group-label">その他の機材（任意） <span>必要な機材を追加してください</span></p><Button type="button" onClick={addOtherEquipment}>＋ 追加</Button></div>{(form.otherEquipmentItems ?? []).map((item, index) => <div className="other-equipment-row" key={item.id}><input type="text" value={item.name} onChange={(e) => editOtherEquipment(item.id, "name", e.target.value)} placeholder="機材名（例：冷却ファン）" aria-label={`その他の機材 ${index + 1} の名前`}/><input type="text" value={item.details} onChange={(e) => editOtherEquipment(item.id, "details", e.target.value)} placeholder="メーカー・型番（任意）" aria-label={`その他の機材 ${index + 1} のメーカー・型番`}/><Button type="button" className="remove-equipment-button" onClick={() => removeOtherEquipment(item.id)}>削除</Button></div>)}</div>
    <label className="field wide">メモ（任意） <textarea value={form.description} onChange={(e) => update("description", e.target.value)} rows={3} placeholder="水槽について気づいたこと"/></label>
  </div>{error && <p className="form-error">{error}</p>}<div className="form-footer">{onDelete && <Button variant="danger" type="button" onClick={onDelete}>この水槽を削除</Button>}<span/><Button type="button" onClick={onCancel}>キャンセル</Button><Button variant="primary" type="submit" disabled={loadingIconPhoto}>確認画面へ</Button></div></form></>;
}

function RecordList({ records, tanks, filter, setFilter, search, setSearch, tankFilter, setTankFilter, onAdd, onOpen, onTank, onCalendar }: { records: AquariumRecord[]; tanks: Tank[]; filter: RecordKind | "all"; setFilter: (kind: RecordKind | "all") => void; search: string; setSearch: (value: string) => void; tankFilter: string; setTankFilter: (id: string) => void; onAdd: () => void; onOpen: (id: string) => void; onTank: (id: string) => void; onCalendar: () => void }) {
  const [period, setPeriod] = useState<"week" | "all">("week");
  const weekStart = new Date();
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - 6);
  const visible = records.filter((item) => (period === "all" || new Date(item.date).getTime() >= weekStart.getTime()) && (filter === "all" || item.kind === filter) && (tankFilter === "all" || item.tankId === tankFilter) && `${item.title} ${item.detail}`.toLowerCase().includes(search.toLowerCase()));
  const groups = visible.reduce<Record<string, AquariumRecord[]>>((acc, record) => { const key = new Date(record.date).toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric" }); (acc[key] ??= []).push(record); return acc; }, {});
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  async function exportRecords(format: "xlsx" | "docx") {
    setExporting(true);
    setExportError("");
    try {
      const date = exportDate();
      const rows = recordExportRows(visible, tanks);
      const file = format === "xlsx" ? await createRecordsExcel(rows) : await createRecordsWord(rows, date);
      downloadFile(file, `AQUMA記録_${date}.${format}`);
    } catch (error) {
      console.error("Record export failed", error);
      setExportError("ファイルを作成できませんでした。もう一度お試しください。");
    } finally {
      setExporting(false);
    }
  }

  const periodCount = period === "week" ? `${visible.length}件` : `全${visible.length}件`;
  return <><PageHeading eyebrow="水槽の記録" title="記録" description="古い記録も保存されています。通常は直近7日分を表示し、必要な期間をファイルに出力できます。" action={<div className="heading-actions"><Button onClick={onCalendar}>カレンダー</Button><Button variant="primary" onClick={onAdd}>＋ 記録を追加</Button></div>}/><div className="record-toolbar"><div className="record-period" role="group" aria-label="表示期間"><button className={period === "week" ? "active" : ""} onClick={() => setPeriod("week")}>直近7日</button><button className={period === "all" ? "active" : ""} onClick={() => setPeriod("all")}>全期間</button></div><label className="search-box"><span>⌕</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="記録を検索"/></label><select aria-label="記録種別で絞り込む" value={filter} onChange={(e) => setFilter(e.target.value as RecordKind | "all")}><option value="all">すべての記録</option>{Object.entries(kindLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><select aria-label="水槽で絞り込む" value={tankFilter} onChange={(e) => { setTankFilter(e.target.value); if (e.target.value !== "all") onTank(e.target.value); }}><option value="all">すべての水槽</option>{tanks.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><div className="record-export-actions"><button disabled={exporting} onClick={() => void exportRecords("xlsx")}>Excel (.xlsx)</button><button disabled={exporting} onClick={() => void exportRecords("docx")}>Word (.docx)</button></div></div><p className="record-export-note">表示中の {periodCount} を出力します。全記録を書き出す場合は「全期間」を選んでください。</p>{exportError && <p className="record-export-note" role="alert">{exportError}</p>}<div className="record-list-page">{Object.entries(groups).map(([date, dayRecords]) => <section className="record-day" key={date}><div className="day-label"><b>{date}</b><span>{dayRecords.length}件</span></div><div className="surface-panel record-day-list">{dayRecords.map((record) => <RecordRow key={record.id} record={record} onClick={() => onOpen(record.id)}/>)}</div></section>)}{!visible.length && <EmptyState title={period === "week" ? "直近7日間の記録はありません" : "該当する記録がありません"} text={period === "week" ? "過去の記録は「全期間」で確認できます。" : "検索条件を変えるか、新しい記録を追加してください。"} action={period === "week" ? <Button onClick={() => setPeriod("all")}>全期間を見る</Button> : <Button variant="primary" onClick={onAdd}>＋ 記録を追加</Button>}/>}</div></>;
}

const calendarKinds = [
  { kind: "water", label: "水換え", short: "換水" },
  { kind: "feeding", label: "餌やり", short: "餌" },
  { kind: "care", label: "メンテナンス", short: "整備" },
  { kind: "measurement", label: "水質測定", short: "水質" },
  { kind: "note", label: "メモ", short: "メモ" },
] as const;

const calendarWeekdays = ["日", "月", "火", "水", "木", "金", "土"];

function dayKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function RecordCalendar({ records, tanks, selectedDate, onDateChange, selectedTank, onTankChange, onOpen, onBack, backLabel }: {
  records: AquariumRecord[];
  tanks: Tank[];
  selectedDate: Date;
  onDateChange: (date: Date) => void;
  selectedTank: string;
  onTankChange: (id: string) => void;
  onOpen: (id: string) => void;
  onBack: () => void;
  backLabel: string;
}) {
  const year = selectedDate.getFullYear();
  const month = selectedDate.getMonth();
  const start = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const todayKey = dayKey(new Date());
  const selectedKey = dayKey(selectedDate);
  const dayDetails = useRef<HTMLElement>(null);
  const currentTank = tanks.find(({ id }) => id === selectedTank);
  const recordsByDay = new Map<string, AquariumRecord[]>();

  for (const record of records) {
    if (record.tankId !== selectedTank) continue;
    if (!calendarKinds.some(({ kind }) => record.kind === kind)) continue;
    const date = new Date(record.date);
    if (date.getFullYear() !== year || date.getMonth() !== month) continue;
    const key = dayKey(date);
    const existing = recordsByDay.get(key);
    if (existing) existing.push(record);
    else recordsByDay.set(key, [record]);
  }

  const selectedRecords = [...(recordsByDay.get(selectedKey) ?? [])]
    .sort((first, second) => new Date(first.date).getTime() - new Date(second.date).getTime());
  const selectedLabel = selectedDate.toLocaleDateString("ja-JP", { month: "long", day: "numeric", weekday: "short" });

  return <>
    <PageHeading eyebrow="水槽の記録" title="記録カレンダー" description={currentTank?.name} action={<Button onClick={onBack}>{backLabel}</Button>}/>
    <section className="surface-panel record-calendar">
      <div className="calendar-toolbar">
        <div className="calendar-month-controls">
          <Button onClick={() => onDateChange(new Date(year, month - 1, 1))} aria-label="前の月">‹</Button>
          <h2 aria-live="polite">{year}年{month + 1}月</h2>
          <Button onClick={() => onDateChange(new Date(year, month + 1, 1))} aria-label="次の月">›</Button>
          <Button onClick={() => onDateChange(new Date())}>今日</Button>
        </div>
        <select className="tank-select" aria-label="表示する水槽" disabled={!tanks.length} value={selectedTank} onChange={(event) => onTankChange(event.target.value)}>
          {!tanks.length && <option value="">登録された水槽がありません</option>}
          {tanks.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      <ul className="calendar-legend" aria-label="記録の種類">
        {calendarKinds.map(({ kind, label }) => <li key={kind} className={`calendar-tag calendar-${kind}`}>{label}</li>)}
      </ul>
      <div className="calendar-days">
        {calendarWeekdays.map((weekday) => <span className="calendar-weekday" key={weekday}>{weekday}</span>)}
        {Array.from({ length: start }, (_, index) => <span className="calendar-blank" key={`blank-${index}`} aria-hidden="true"/>)}
        {Array.from({ length: days }, (_, index) => {
          const date = new Date(year, month, index + 1);
          const key = dayKey(date);
          const dayRecords = recordsByDay.get(key) ?? [];
          const tags = calendarKinds.map((item) => ({
            ...item, count: dayRecords.filter((record) => record.kind === item.kind).length,
          })).filter(({ count }) => count > 0);
          const label = [`${month + 1}月${index + 1}日`, ...tags.map(({ label, count }) => `${label}${count}件`)].join("、");

          return <button key={key} type="button" className="calendar-day" onClick={() => {
            onDateChange(date);
            dayDetails.current?.scrollIntoView({ block: "nearest", behavior: scrollBehavior() });
          }}
            aria-label={label} aria-pressed={key === selectedKey} aria-current={key === todayKey ? "date" : undefined}>
            <span className="calendar-date-number">{index + 1}</span>
            <span className="calendar-day-tags" aria-hidden="true">
              {tags.map(({ kind, short, count }) => <span className={`calendar-tag calendar-${kind}`} key={kind}>{short}{count > 1 ? `×${count}` : ""}</span>)}
            </span>
          </button>;
        })}
      </div>
    </section>
    <section ref={dayDetails} className="surface-panel calendar-selection" aria-label="選択した日の記録">
      <h2>{selectedLabel}の記録</h2>
      {selectedRecords.length === 0 && <p className="muted-copy">この日の記録はありません。</p>}
      {selectedRecords.map((record) => {
        const category = calendarKinds.find(({ kind }) => kind === record.kind);
        const time = new Date(record.date).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
        return <button type="button" className="calendar-record" key={record.id} onClick={() => onOpen(record.id)}>
          <time dateTime={record.date}>{time}</time>
          <span className="calendar-record-copy">
            <span className={`calendar-tag calendar-${record.kind}`}>{category?.label}</span>
            {record.title !== kindLabels[record.kind] && <b>{record.title}</b>}
            {record.kind === "note" && record.detail && <span className="calendar-note-text">{record.detail}</span>}
          </span>
          <span aria-hidden="true">›</span>
        </button>;
      })}
    </section>
  </>;
}

function RecordForm({ record, tanks, preferredTank, preferredKind, onSave, onCancel }: { record?: AquariumRecord; tanks: Tank[]; preferredTank: string; preferredKind: RecordKind; onSave: (record: AquariumRecord) => void; onCancel: () => void }) {
  const [kind, setKind] = useState<RecordKind>(record?.kind ?? preferredKind);
  const [tankId, setTankId] = useState(record?.tankId ?? preferredTank ?? tanks[0]?.id ?? "");
  const [title, setTitle] = useState(record?.title ?? ""); const [detail, setDetail] = useState(record?.detail ?? ""); const [date, setDate] = useState(dateInput(record?.date));
  const [temperature, setTemperature] = useState(record?.temperature?.toString() ?? ""); const [ph, setPh] = useState(record?.ph?.toString() ?? ""); const [ammonia, setAmmonia] = useState(record?.ammonia?.toString() ?? ""); const [nitrite, setNitrite] = useState(record?.nitrite?.toString() ?? ""); const [nitrate, setNitrate] = useState(record?.nitrate?.toString() ?? "");
  const [mood, setMood] = useState<AquariumRecord["mood"]>(record?.mood); const [error, setError] = useState("");
  const [photo, setPhoto] = useState(record?.photo ?? "");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!tankId) { setError("水槽を選択してください。"); return; }
    const chosenTitle = title.trim() || kindLabels[kind];
    const timestamp = new Date(date).toISOString();
    const numeric = (value: string) => value.trim() === "" ? undefined : Number(value);
    onSave({ id: record?.id ?? uid("record"), tankId, kind, title: chosenTitle, detail: detail.trim(), date: timestamp, temperature: numeric(temperature), ph: numeric(ph), ammonia: numeric(ammonia), nitrite: numeric(nitrite), nitrate: numeric(nitrate), mood, createdAt: record?.createdAt ?? timestamp, updatedAt: new Date().toISOString(), photo });
  }

  return <><PageHeading eyebrow="水槽の記録" title={record ? "記録を編集" : "水槽の記録を追加"} description="メモを一言入力するだけで記録できます。記録の種類は必要なときだけ変更してください。"/><form className="surface-panel editor-form" onSubmit={submit}><div className="editor-grid">
    <label className="field">対象の水槽 <select value={tankId} onChange={(e) => setTankId(e.target.value)} required>{tanks.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <details className="field-group wide record-type-options"><summary>記録の種類を変更（任意） <span>現在は「{kindLabels[kind]}」として保存します</span></summary><label className="field">記録の種類 <select value={kind} onChange={(e) => setKind(e.target.value as RecordKind)}>{Object.entries(kindLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label></details>
    <label className="field">記録日時 <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} required/></label>
    <label className="field">タイトル（任意） <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kindLabels[kind]} maxLength={70}/></label>
    {kind === "measurement" && <div className="field-group wide"><p className="field-group-label">水質・環境測定 <span>測定した項目だけ入力してください</span></p><div className="measurement-inputs"><label className="field">水温 (°C)<input type="number" step="0.1" value={temperature} onChange={(e) => setTemperature(e.target.value)} placeholder="25.8"/></label><label className="field">pH<input type="number" step="0.1" min="0" max="14" value={ph} onChange={(e) => setPh(e.target.value)} placeholder="6.8"/></label><label className="field">アンモニア (mg/L)<input type="number" step="0.01" value={ammonia} onChange={(e) => setAmmonia(e.target.value)} placeholder="0"/></label><label className="field">亜硝酸 (mg/L)<input type="number" step="0.01" value={nitrite} onChange={(e) => setNitrite(e.target.value)} placeholder="0"/></label><label className="field">硝酸塩 (mg/L)<input type="number" step="1" value={nitrate} onChange={(e) => setNitrate(e.target.value)} placeholder="12"/></label></div></div>}
    <details className="field-group wide record-type-options"><summary>生体の様子を記録（任意）</summary><label className="field">生体の様子 <select value={mood ?? ""} onChange={(e) => setMood((e.target.value || undefined) as AquariumRecord["mood"])}><option value="">記録しない</option><option>元気</option><option>少し気になる</option><option>要観察</option></select></label></details>
    <label className="field wide">メモ <textarea rows={4} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="例：餌をあげた／水換えをした／魚が元気に泳いでいた"/></label>
    <label className="field wide">写真を添付 <input type="file" accept="image/*" onChange={(e) => { const file = e.target.files?.[0]; if (file) void imageToData(file).then(setPhoto).catch((reason: Error) => setError(reason.message)); }}/>{photo && <img className="upload-preview" src={photo} alt="添付写真プレビュー"/>}<small className="field-hint">画像は縮小してこのブラウザに保存します（最大8MB）。</small></label>
  </div>{error && <p className="form-error">{error}</p>}<p className="history-note">種類を選ばなくても「観察」として保存できます。タイトル・数値・生体の様子は空欄で大丈夫です。</p><div className="form-footer"><span/><Button type="button" onClick={onCancel}>キャンセル</Button><Button variant="primary" type="submit">{record ? "変更を保存" : "記録を保存"}</Button></div></form></>;
}

function RecordDetail({ record, tank, onBack, onEdit, onDelete }: { record?: AquariumRecord; tank?: Tank; onBack: () => void; onEdit: () => void; onDelete: () => void }) {
  if (!record) return <EmptyState title="記録が見つかりません" text="この記録は削除されたか、存在しません。" action={<Button onClick={onBack}>記録一覧へ戻る</Button>}/>;
  const values: Array<[string, string]> = [["水温", record.temperature == null ? "—" : `${record.temperature} °C`], ["pH", record.ph?.toString() ?? "—"], ["アンモニア", record.ammonia == null ? "—" : `${record.ammonia} mg/L`], ["亜硝酸", record.nitrite == null ? "—" : `${record.nitrite} mg/L`], ["硝酸塩", record.nitrate == null ? "—" : `${record.nitrate} mg/L`]];
  return <><PageHeading eyebrow="RECORD DETAIL · F-11" title={record.title} description={`${tank?.name ?? "水槽未登録"} · ${dateTime(record.date)}`} action={<div className="heading-actions"><Button variant="danger" onClick={onDelete}>削除</Button><Button variant="primary" onClick={onEdit}>編集する</Button></div>}/><div className="detail-layout"><article className="surface-panel detail-card"><div className="detail-kind"><span className={`record-kind kind-${record.kind}`}>⌁</span><span>{kindLabels[record.kind]}</span><span className="detail-mood">生体の様子：{record.mood ?? "未記録"}</span></div>{record.kind === "measurement" && <div className="detail-measures">{values.map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}</div>}<div className="detail-description"><span>メモ</span><p>{record.detail || "メモはありません。"}</p></div>{record.photo && <img className="record-photo" src={record.photo} alt="記録に添付された写真"/>}<div className="detail-dates"><span>登録 {dateTime(record.createdAt)}</span><span>更新 {dateTime(record.updatedAt)}</span></div></article><aside className="surface-panel detail-side"><p className="eyebrow">TANK CONTEXT</p><h3>{tank?.name ?? "水槽情報なし"}</h3>{tank && <><TankArt tank={tank}/><Fact label="寸法" value={tank.lengthCm && tank.widthCm && tank.heightCm ? `${tank.lengthCm} × ${tank.widthCm} × ${tank.heightCm} cm` : "未登録"}/><Fact label="水量（概算）" value={tank.volume ? `約${tank.volume} L` : "未登録"}/><Fact label="生体" value={tank.livestock}/></>}<Button className="full-button" onClick={onBack}>記録一覧へ戻る</Button></aside></div></>;
}

function AIChat({ tank, tanks, records, messages, memory, onSend, chatStatus, chatError, onMemorySave, onClearHistory, onTankChange }: { tank?: Tank; tanks: Tank[]; records: AquariumRecord[]; messages: ChatMessage[]; memory: string; onSend: (text: string) => void; chatStatus: string; chatError: string; onMemorySave: (tankId: string, note: string) => void; onClearHistory: (tankId: string) => void; onTankChange: (id: string) => void }) {
  const [input, setInput] = useState("");
  const [memoryDraft, setMemoryDraft] = useState(memory);
  const ideas = ["最近の水温の変化を教えて", "水換えの記録を振り返りたい", "生体の様子で見るポイントは？"];
  useEffect(() => setMemoryDraft(memory), [tank?.id, memory]);
  function submit(event: FormEvent) { event.preventDefault(); if (!tank || !input.trim() || chatStatus) return; onSend(input.trim()); setInput(""); }
  return <>
    <PageHeading eyebrow="水槽の相談" title="AIに相談する" description="会話履歴と水槽メモを、このブラウザに水槽ごとに保存します。" action={<div className="heading-actions"><select className="tank-select" value={tank?.id ?? ""} onChange={(e) => onTankChange(e.target.value)}>{tanks.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select><Button disabled={!messages.length || !!chatStatus} onClick={() => { if (tank && window.confirm(`「${tank.name}」の会話履歴を削除しますか？`)) onClearHistory(tank.id); }}>履歴を削除</Button></div>}/>
    <div className="chat-layout">
      <div className="chat-disclaimer"><span>✳</span><div><b>AIの処理について</b><p>公開版のAIはブラウザー内で動きます。初回はAIモデルをダウンロードします。</p></div><i>AI</i></div>
      <div className="chat-window">
        <div className="chat-context">{tank ? <TankArt tank={tank}/> : <div className="chat-no-tank">水槽未登録</div>}<div><span className="eyebrow">相談する水槽</span><b>{tank?.name ?? "水槽未選択"}</b><small>{records.length}件の記録 · 会話 {messages.length}件</small></div></div>
        {tank && <details className="chat-memory" open={Boolean(memory)}><summary>この水槽について覚えておくメモ {memory ? "・登録済み" : "・未登録"}</summary><p>魚の種類や気になっていることなど、次の相談でも確認したい内容を記入します。</p><textarea value={memoryDraft} onChange={(event) => setMemoryDraft(event.target.value)} rows={3} maxLength={1200} placeholder="例：メダカを飼育中。最近、餌を食べる量が少し減った気がする。"/><div className="chat-memory-footer"><small>{memoryDraft.length}/1200文字 · この水槽だけに保存</small><Button variant="primary" onClick={() => onMemorySave(tank.id, memoryDraft.trim())}>メモを保存</Button></div></details>}
        <div className="chat-messages">
          {!messages.length && <div className="chat-message assistant"><span className="chat-avatar">✳</span><div><b>AQUMA Guide <small>LOCAL AI</small></b><p>こんにちは。{tank?.name ?? "水槽"}の記録をもとに、変化の確認をお手伝いします。気になることを聞いてください。</p></div></div>}
          {messages.map((message) => <div className={`chat-message ${message.role}`} key={message.id}>{message.role === "assistant" && <span className="chat-avatar">✳</span>}<div>{message.role === "assistant" && <b>AQUMA Guide <small>LOCAL AI</small></b>}<p>{message.text}</p><time>{dateTime(message.createdAt)}</time></div></div>)}
        </div>
        {messages.length === 0 && <div className="prompt-suggestions">{ideas.map((idea) => <button key={idea} disabled={!tank || !!chatStatus} onClick={() => onSend(idea)}>{idea} <span>↗</span></button>)}</div>}
        <ChatStatus status={chatStatus} error={chatError}/>
        <form className="chat-input" onSubmit={submit}><input value={input} onChange={(e) => setInput(e.target.value)} placeholder={tank ? "水槽について相談してみましょう" : "先に水槽を登録してください"} aria-label="相談内容"/><button type="submit" disabled={!input.trim() || !tank || !!chatStatus} aria-label="送信">↑</button></form>
      </div>
    </div>
  </>;
}

function DataCharts({ tanks, tank, records, onTankChange, range, setRange, onAdd }: { tanks: Tank[]; tank?: Tank; records: AquariumRecord[]; onTankChange: (id: string) => void; range: 7 | 30; setRange: (value: 7 | 30) => void; onAdd: () => void }) {
  const [metric, setMetric] = useState<"temperature" | "ph" | "nitrate">("temperature");
  const labels = { temperature: ["水温", "°C", "24–27", "var(--aqua)"], ph: ["pH", "", "6.0–7.5", "#82c9e8"], nitrate: ["硝酸塩", "mg/L", "0–25", "#c3aeec"] } as const;
  const series = records.filter((item) => item.kind === "measurement" && typeof item[metric] === "number").slice(0, range).reverse();
  const values = series.map((item) => Number(item[metric]));
  const min = values.length ? Math.min(...values) : 0; const max = values.length ? Math.max(...values) : 1;
  const padding = max === min ? Math.max(max * .05, .5) : (max - min) * .25;
  const low = min - padding; const high = max + padding;
  const points = values.map((value, i) => `${values.length < 2 ? 50 : 42 + i * (596 / (values.length - 1))},${170 - ((value - low) / (high - low)) * 135}`).join(" ");
  return <><PageHeading eyebrow="WATER PARAMETERS · F-13" title="データを見る" description="測定値の推移と管理記録を重ねて、変化の前後を比べます。" action={<select className="tank-select" value={tank?.id ?? ""} onChange={(e) => onTankChange(e.target.value)}>{tanks.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}/><div className="chart-controls"><div className="segmented">{([7, 30] as const).map((days) => <button key={days} className={range === days ? "active" : ""} onClick={() => setRange(days)}>{days}日間</button>)}</div><div className="segmented">{(["temperature", "ph", "nitrate"] as const).map((key) => <button key={key} className={metric === key ? "active" : ""} onClick={() => setMetric(key)}>{labels[key][0]}</button>)}</div></div><div className="chart-grid"><section className="surface-panel chart-panel"><div className="chart-title"><div><p className="eyebrow">{tank?.name ?? "水槽"} · {range} DAYS</p><h2>{labels[metric][0]}の推移 <small>{labels[metric][1]}</small></h2></div><span className="chart-range">適正目安 {labels[metric][2]}</span></div>{series.length > 1 ? <div className="chart-wrap"><svg style={{ color: labels[metric][3] }} viewBox="0 0 680 220" role="img" aria-label={`${labels[metric][0]}の測定グラフ`}><defs><linearGradient id="chart-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity=".2"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs><line x1="42" y1="35" x2="638" y2="35" className="gridline"/><line x1="42" y1="100" x2="638" y2="100" className="gridline"/><line x1="42" y1="170" x2="638" y2="170" className="gridline"/><polygon points={`42,180 ${points} 638,180`} fill="url(#chart-fill)"/><polyline points={points} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/><text x="5" y="40">{high.toFixed(1)}</text><text x="5" y="105">{((high + low) / 2).toFixed(1)}</text><text x="5" y="175">{low.toFixed(1)}</text>{series.map((item, i) => <g key={item.id}><circle cx={values.length < 2 ? 340 : 42 + i * (596 / (values.length - 1))} cy={170 - ((values[i] - low) / (high - low)) * 135} r="4"/><text x={values.length < 2 ? 330 : 42 + i * (596 / (values.length - 1)) - 13} y="205">{shortDate(item.date)}</text></g>)}</svg></div> : <EmptyState title="グラフに表示する測定値が足りません" text="同じ項目を2回以上記録すると、推移を表示します。" action={<Button variant="primary" onClick={onAdd}>＋ 測定を記録</Button>}/>}<div className="chart-legend"><span><i/> {labels[metric][0]}</span><span><i className="legend-care"/> 管理記録</span><small>{series.length}件の測定値</small></div></section><aside className="chart-side"><section className="surface-panel"><p className="eyebrow">RECENT MEASUREMENTS</p><h3>測定履歴</h3>{series.slice().reverse().slice(0, 6).map((record) => <div className="reading-row" key={record.id}><span>{shortDate(record.date)}</span><b>{record[metric]} {labels[metric][1]}</b><i>測定</i></div>)}{!series.length && <p className="muted-copy">測定記録はありません。</p>}</section><div className="care-correlation"><span>↗</span><b>変化の前後を確認</b><p>測定値と水換え・清掃などの記録を、同じ日付で振り返ってみましょう。</p><button onClick={onAdd}>測定を追加 <i>→</i></button></div></aside></div></>;
}

function Insights({ tank, records, onAddRecord }: { tank?: Tank; records: AquariumRecord[]; onAddRecord: () => void }) {
  const measurements = records.filter((item) => item.kind === "measurement");
  const observations = records.filter((item) => item.kind === "observation");
  const recentMeasurement = measurements[0];
  const latestObservation = observations[0];
  const kinds = ["measurement", "observation", "feeding", "water", "care", "note"] as const;
  return <><PageHeading eyebrow="RECORD SUMMARY · F-14" title="記録の振り返り" description={`${tank?.name ?? "水槽"}の記録と測定値を確認します。`}/><div className="insight-summary surface-panel"><div className="summary-copy"><span className="insight-seal">⌁</span><p className="eyebrow">水槽の記録</p><h2>記録から、<br/><em>変化を振り返る。</em></h2><p>{recentMeasurement ? `直近の測定は水温 ${recentMeasurement.temperature ?? "—"}°C、pH ${recentMeasurement.ph ?? "—"}、硝酸塩 ${recentMeasurement.nitrate ?? "—"} mg/L です。以前の測定値や管理記録とあわせてご確認ください。` : "測定記録はまだありません。水温やpHを測定して記録すると、次回以降に変化を比べられます。"}</p><small>記録された内容をもとに表示しています。</small></div><div className="summary-score"><span>記録件数</span><b>{records.length}</b><small>件</small><button onClick={onAddRecord}>記録を追加 <i>→</i></button></div></div><div className="insight-columns"><section className="surface-panel mission-list"><div className="panel-title-row"><div><p className="eyebrow">RECORDS</p><h2>記録の内訳</h2></div></div>{kinds.map((kind) => <div className="mission-row" key={kind}><span className="mission-check">{kind === "measurement" ? "⌁" : "·"}</span><div><b>{kindLabels[kind]}</b></div><span className="mission-reward">{records.filter((item) => item.kind === kind).length}件</span></div>)}<p className="muted-copy">{latestObservation ? `直近の観察：${shortDate(latestObservation.date)} · ${latestObservation.title}` : "観察記録はまだありません。"}</p></section><section className="surface-panel badge-panel"><div className="panel-title-row"><div><p className="eyebrow">MEASUREMENTS</p><h2>最近の測定</h2></div><span className="mission-count">{measurements.length}件</span></div>{measurements.slice(0, 5).map((item) => <div className="reading-row" key={item.id}><span>{shortDate(item.date)}</span><b>{item.temperature ?? "—"}°C · pH {item.ph ?? "—"}</b><i>測定</i></div>)}{!measurements.length && <p className="muted-copy">測定記録はありません。</p>}</section></div></>;
}

function ProfileSettings({ onReset }: { onReset: () => void }) {
  const [notifications, setNotifications] = useState(() => localStorage.getItem("aquma-notifications-v1") !== "off");
  const [units, setUnits] = useState(() => localStorage.getItem("aquma-units-v1") || "metric");
  function toggleNotifications(value: boolean) { setNotifications(value); localStorage.setItem("aquma-notifications-v1", value ? "on" : "off"); }
  return <div className="settings-layout profile-settings"><section className="surface-panel settings-group"><p className="eyebrow">PREFERENCES</p><h2>アプリの設定</h2><div className="settings-row"><span><b>お知らせ</b><small>記録に関するお知らせ</small></span><label className="switch"><input type="checkbox" checked={notifications} onChange={(e) => toggleNotifications(e.target.checked)}/><i/></label></div><label className="settings-row"><span><b>単位</b><small>水槽寸法・測定値の単位表示</small></span><select value={units} onChange={(e) => { setUnits(e.target.value); localStorage.setItem("aquma-units-v1", e.target.value); }}><option value="metric">メートル法</option><option value="imperial">ヤード・ポンド法</option></select></label><div className="settings-row"><span><b>データ保存</b><small>このブラウザーに保存</small></span><span className="storage-status"><i/> ローカル保存</span></div></section><section className="surface-panel settings-group"><p className="eyebrow">ABOUT AQUMA</p><h2>このアプリについて</h2><div className="about-copy"><Brand/><p>水槽の記録から、変化の理由を見つける。</p><small>バージョン 0.1.0</small><p>水槽と記録はこのブラウザーに保存します。公開版のAI相談にはWebGPU対応の端末とブラウザーが必要です。</p></div><button className="settings-row danger-row" onClick={onReset}><span><b>サンプルデータに戻す</b><small>現在のローカルデータを初期状態に置き換える</small></span><i>↻</i></button></section></div>;
}

function Account({ profile, onSave, onTitle }: { profile: AppData["user"]; onSave: (name: string, email: string) => void; onTitle: () => void }) {
  const [name, setName] = useState(profile.name); const [email, setEmail] = useState(profile.email); const [saved, setSaved] = useState(false);
  useEffect(() => { setName(profile.name); setEmail(profile.email); }, [profile.name, profile.email]);
  function submit(event: FormEvent) {
    event.preventDefault();
    const savedName = name.trim(); const savedEmail = email.trim();
    if (!savedName || (savedEmail && !savedEmail.includes("@"))) return;
    onSave(savedName, savedEmail);
    setName(savedName); setEmail(savedEmail); setSaved(true);
  }
  return <><PageHeading eyebrow="PROFILE · F-16" title="プロフィール"/><form className="surface-panel account-card" onSubmit={submit}><div className="account-banner"><span className="account-avatar">{profile.name.slice(0, 1).toUpperCase()}</span><div><p className="eyebrow">AQUARIUM KEEPER</p><h2>{profile.name}</h2><span>Since {new Date(profile.createdAt).toLocaleDateString("ja-JP", { year: "numeric", month: "long" })}</span></div></div><div className="editor-grid"><label className="field">表示名<input value={name} onChange={(e) => { setName(e.target.value); setSaved(false); }} maxLength={40} required/></label><label className="field">メールアドレス<input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setSaved(false); }}/></label></div><div className="form-footer"><Button type="button" onClick={onTitle}>タイトル画面へ戻る</Button><span/>{saved && <small className="saved-label">保存しました</small>}<Button variant="primary" type="submit">変更を保存</Button></div></form></>;
}
