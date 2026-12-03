import { useEffect, useMemo, useState, type ButtonHTMLAttributes, type FormEvent, type ReactNode } from "react";
import { createSampleData, kindLabels } from "./data";
import { hasSeenIntro, hasSeenSplash, isLoggedIn, loadChatHistory, loadChatMemories, loadData, markIntroSeen, markSplashSeen, saveChatHistory, saveChatMemories, saveData, signIn, signOut } from "./storage";
import type { AppData, AquariumRecord, ChatMessage, RecordKind, ScreenId, Tank } from "./types";
import logoImage from "../AQUMALOGO.png";

const screenNames: Record<ScreenId, string> = {
  "F-1": "起動画面", "F-2": "初回紹介画面", "F-3": "ログイン画面", "F-4": "新規登録画面", "F-5": "パスワード再設定画面",
  "F-6": "水槽一覧画面", "F-7": "水槽登録・編集画面", "F-8": "水槽ホーム画面", "F-9": "記録一覧画面", "F-10": "記録追加・編集画面",
  "F-11": "記録詳細画面", "F-12": "AIチャット画面", "F-13": "データグラフ画面", "F-14": "AI分析結果・対応記録画面", "F-15": "設定画面", "F-16": "アカウント情報画面",
};

const navItems: Array<{ screen: ScreenId; label: string; icon: string }> = [
  { screen: "F-6", label: "水槽", icon: "◫" }, { screen: "F-9", label: "記録", icon: "≋" },
  { screen: "F-13", label: "水質", icon: "⌁" }, { screen: "F-12", label: "相談", icon: "✳" },
];

const todayKey = () => new Date().toLocaleDateString("sv-SE");
const shortDate = (value: string) => new Date(value).toLocaleDateString("ja-JP", { month: "short", day: "numeric" });
const dateTime = (value: string) => new Date(value).toLocaleString("ja-JP", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const exportDate = () => new Date().toLocaleDateString("sv-SE");
function downloadFile(content: string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function escapeHtml(value: string) { return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char); }
function recordExportRows(records: AquariumRecord[], tanks: Tank[]) {
  const tankNames = new Map(tanks.map((tank) => [tank.id, tank.name]));
  return records.map((record) => [
    dateTime(record.date), tankNames.get(record.tankId) ?? "削除済みの水槽", kindLabels[record.kind], record.title, record.detail,
    record.temperature == null ? "" : `${record.temperature} °C`, record.ph?.toString() ?? "",
    record.ammonia == null ? "" : `${record.ammonia} mg/L`, record.nitrite == null ? "" : `${record.nitrite} mg/L`,
    record.nitrate == null ? "" : `${record.nitrate} mg/L`, record.mood ?? "",
  ]);
}
function downloadRecordsCsv(records: AquariumRecord[], tanks: Tank[]) {
  const headers = ["日時", "水槽", "種類", "タイトル", "メモ", "水温", "pH", "アンモニア", "亜硝酸", "硝酸塩", "生体の様子"];
  const csvCell = (value: string) => {
    const safe = /^[=+@\-\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const csv = [headers, ...recordExportRows(records, tanks)].map((row) => row.map(csvCell).join(",")).join("\r\n");
  downloadFile(`\uFEFF${csv}`, "text/csv;charset=utf-8", `AQUMA記録_${exportDate()}.csv`);
}
function downloadRecordsWord(records: AquariumRecord[], tanks: Tank[]) {
  const headers = ["日時", "水槽", "種類", "タイトル", "メモ", "水温", "pH", "アンモニア", "亜硝酸", "硝酸塩", "生体の様子"];
  const rows = recordExportRows(records, tanks).map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("");
  const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>AQUMA 水槽記録</title><style>body{font-family:Arial,'Yu Gothic',sans-serif;color:#18313a}h1{font-size:22px}p{color:#52686e}table{border-collapse:collapse;width:100%;font-size:10pt}th,td{border:1px solid #9baeb0;padding:6px;text-align:left;vertical-align:top}th{background:#e4f1ed}td{white-space:pre-wrap}</style></head><body><h1>AQUMA 水槽記録</h1><p>出力日：${escapeHtml(exportDate())} ／ ${records.length}件</p><table><thead><tr>${headers.map((cell) => `<th>${escapeHtml(cell)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></body></html>`;
  downloadFile(html, "application/msword;charset=utf-8", `AQUMA記録_${exportDate()}.doc`);
}
const dateInput = (value?: string) => {
  const date = value ? new Date(value) : new Date();
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
};
const uid = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function imageToData(file: File): Promise<string> {
  if (file.size > 8 * 1024 * 1024) throw new Error("画像は8MB以下を選択してください。");
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("画像を読み込めませんでした。");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", .78);
  } finally { URL.revokeObjectURL(source); }
}

async function imageForAnalysis(dataUrl: string): Promise<string> {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const scale = Math.min(1, 896 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("写真を解析用に準備できませんでした。");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", .68);
}

function Icon({ children }: { children: ReactNode }) { return <span className="icon" aria-hidden="true">{children}</span>; }
function Brand({ compact = false }: { compact?: boolean }) { return <span className={`brand ${compact ? "brand-compact" : ""}`}><span className="brand-image" style={{ backgroundImage: `url(${logoImage})` }} aria-hidden="true"/><b>AQUMA</b></span>; }
function Button({ children, variant = "secondary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  return <button className={`button button-${variant} ${className}`} {...props}>{children}</button>;
}
function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description?: string; action?: ReactNode }) {
  return <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{description && <p className="page-description">{description}</p>}</div>{action}</div>;
}
function TankArt({ tank, className = "" }: { tank: Tank; className?: string }) {
  return <div className={`tank-art art-${tank.style} ${tank.photo ? "has-photo" : ""} ${className}`} style={tank.photo ? { backgroundImage: `linear-gradient(180deg,rgba(4,21,30,.02) 20%,rgba(3,18,27,.82) 100%),url(${tank.photo})` } : undefined} aria-label={`${tank.name}の水槽写真エリア`} role="img"><span className="art-glow"/><span className="art-plant plant-one"/><span className="art-plant plant-two"/><span className="art-fish"/><span className="art-caption">{tank.photo ? "" : "AQUARIUM PHOTO"}</span></div>;
}

export default function App() {
  const [data, setData] = useState<AppData>(() => loadData());
  const [screen, setScreen] = useState<ScreenId>(() => hasSeenSplash() ? isLoggedIn() ? "F-6" : hasSeenIntro() ? "F-3" : "F-2" : "F-1");
  const [history, setHistory] = useState<ScreenId[]>([]);
  const [tankId, setTankId] = useState(data.tanks[0]?.id ?? "");
  const [recordId, setRecordId] = useState("");
  const [editTankId, setEditTankId] = useState("");
  const [editRecordId, setEditRecordId] = useState("");
  const [newRecordKind, setNewRecordKind] = useState<RecordKind>("observation");
  const [toast, setToast] = useState("");
  const [collectionIndex, setCollectionIndex] = useState(0);
  const [chatHistory, setChatHistory] = useState<Record<string, ChatMessage[]>>(() => loadChatHistory());
  const [chatMemories, setChatMemories] = useState<Record<string, string>>(() => loadChatMemories());
  const [chartRange, setChartRange] = useState<7 | 30>(7);
  const [filterKind, setFilterKind] = useState<RecordKind | "all">("all");
  const [filterTankId, setFilterTankId] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [missionClaims, setMissionClaims] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("aquma-missions-v1") || "[]") as string[]; } catch { return []; }
  });

  useEffect(() => saveData(data), [data]);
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

  const tank = data.tanks.find((item) => item.id === tankId) ?? data.tanks[0];
  const records = useMemo(() => data.records.filter((item) => item.tankId === tank?.id && !item.archived).sort((a, b) => b.date.localeCompare(a.date)), [data.records, tank?.id]);
  const latestMeasurement = records.find((item) => item.kind === "measurement");
  const allRecords = useMemo(() => [...data.records].filter((record) => !record.archived).sort((a, b) => b.date.localeCompare(a.date)), [data.records]);

  function navigate(next: ScreenId, replace = false) {
    setHistory((items) => replace ? items : [...items, screen]);
    setScreen(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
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
  function viewRecord(id: string) { setRecordId(id); navigate("F-11"); }
  function addRecord(record: AquariumRecord) {
    patchData((current) => ({ ...current, records: [record, ...current.records], user: { ...current.user, xp: current.user.xp + 10, level: Math.floor((current.user.xp + 10) / 100) + 1 } }));
    notify("記録を保存しました · EXP +10");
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
  function completeMission(key: string, points: number) {
    const claimKey = `${todayKey()}-${key}`;
    if (missionClaims.includes(claimKey)) return;
    const next = [...missionClaims, claimKey];
    setMissionClaims(next);
    localStorage.setItem("aquma-missions-v1", JSON.stringify(next));
    patchData((current) => ({ ...current, user: { ...current.user, xp: current.user.xp + points, level: Math.floor((current.user.xp + points) / 100) + 1 } }));
    notify(`ミッション達成 · EXP +${points}`);
  }
  function login(name?: string, email?: string) {
    signIn();
    if (name || email) patchData((current) => ({ ...current, user: { ...current.user, name: name || current.user.name, email: email || current.user.email } }));
    markIntroSeen();
    setHistory([]);
    setScreen("F-6");
  }
  function logout() { signOut(); setScreen("F-3"); setHistory([]); notify("ログアウトしました"); }
  async function sendChat(text: string) {
    const currentTankId = tank?.id ?? "";
    const userMessage: ChatMessage = { id: uid("chat"), role: "user", text, createdAt: new Date().toISOString() };
    const pendingHistory = { ...chatHistory, [currentTankId]: [...(chatHistory[currentTankId] ?? []), userMessage] };
    setChatHistory(pendingHistory);
    saveChatHistory(pendingHistory);
    try {
      const result = await fetch("/api/ai/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: text, context: JSON.stringify({ tank, records: records.slice(0, 30), memory: chatMemories[currentTankId] ?? "" }) }) });
      const payload = await result.json() as { text?: string; error?: string };
      if (!result.ok || !payload.text) throw new Error(payload.error || "AIに接続できません。起動状態を確認してください。");
      const assistantMessage: ChatMessage = { id: uid("chat"), role: "assistant", text: payload.text, createdAt: new Date().toISOString() };
      const nextHistory = { ...pendingHistory, [currentTankId]: [...pendingHistory[currentTankId], assistantMessage] };
      setChatHistory(nextHistory);
      if (!saveChatHistory(nextHistory)) notify("会話を保存できませんでした。ブラウザーの空き容量を確認してください。");
    } catch (error) {
      notify(error instanceof Error ? error.message : "AIに接続できません。起動状態を確認してください。");
    }
  }
  function saveTankMemory(id: string, note: string) {
    const nextMemories = { ...chatMemories, [id]: note };
    setChatMemories(nextMemories);
    notify(saveChatMemories(nextMemories) ? "水槽メモを保存しました" : "水槽メモを保存できませんでした。空き容量を確認してください。");
  }
  function clearTankChat(id: string) {
    const nextHistory = { ...chatHistory };
    delete nextHistory[id];
    setChatHistory(nextHistory);
    if (!saveChatHistory(nextHistory)) notify("会話履歴を削除できませんでした。");
    else notify("この水槽の会話履歴を削除しました");
  }

  if (screen === "F-1") return <Splash onContinue={() => { markSplashSeen(); setScreen(isLoggedIn() ? "F-6" : hasSeenIntro() ? "F-3" : "F-2"); }} />;
  if (screen === "F-2") return <Intro onLogin={() => { markIntroSeen(); navigate("F-3"); }} onRegister={() => { markIntroSeen(); navigate("F-4"); }} />;
  if (["F-3", "F-4", "F-5"].includes(screen)) return <Auth screen={screen} onNavigate={navigate} onLogin={login} onBack={() => back("F-3")} notify={notify} />;

  const activeNav: ScreenId = ["F-8", "F-7"].includes(screen) ? "F-6" : ["F-10", "F-11"].includes(screen) ? "F-9" : screen;
  const pageTitle = screen === "F-6" ? "水槽一覧" : screen === "F-7" ? editTankId ? "水槽を編集" : "水槽を登録" : screen === "F-8" ? tank?.name ?? "水槽ホーム" : screen === "F-9" ? "記録" : screen === "F-10" ? editRecordId ? "記録を編集" : "新しい記録" : screen === "F-11" ? "記録の詳細" : screen === "F-12" ? "AI相談" : screen === "F-13" ? "データを見る" : screen === "F-14" ? "分析と気づき" : screen === "F-15" ? "設定" : "アカウント";

  return <div className="app-frame">
    <aside className="sidebar"><Brand/><div className="side-section-label">AQUARIUM</div><nav className="side-nav" aria-label="メインナビゲーション">
      {navItems.map((item) => <button key={item.screen} className={`side-link ${activeNav === item.screen ? "is-active" : ""}`} onClick={() => navigate(item.screen)}><Icon>{item.icon}</Icon>{item.label}{item.screen === "F-6" && <span className="nav-count">{data.tanks.length}</span>}</button>)}
    </nav><div className="side-progress"><div className="progress-head"><span>KEEP EXPLORING</span><span>LV.{data.user.level}</span></div><div className="xp-track"><i style={{ width: `${data.user.xp % 100}%` }}/></div><small>{data.user.xp % 100} / 100 EXP</small></div><button className="profile-button" onClick={() => navigate("F-16")}><span className="avatar">{data.user.name.slice(0, 1).toUpperCase()}</span><span><b>{data.user.name}</b><small>Aquarium keeper</small></span><span className="more">···</span></button></aside>
    <div className="workspace"><header className="topbar"><div className="mobile-brand"><Brand compact/></div><div className="breadcrumbs"><span>AQUMA</span><i>/</i><strong>{pageTitle}</strong></div><div className="top-actions"><span className="saved-indicator"><i/> ローカルに保存</span><button className="icon-button" aria-label="設定" onClick={() => navigate("F-15")}>⚙</button><button className="avatar top-avatar" onClick={() => navigate("F-16")} aria-label="アカウント">{data.user.name.slice(0, 1).toUpperCase()}</button></div></header>
      <main className="main-content" key={screen}>
        {screen === "F-6" && <TankCollection tanks={data.tanks} index={collectionIndex} setIndex={setCollectionIndex} onOpen={openTank} onAdd={() => startTankForm()} onCharts={() => navigate("F-13")} onMissions={() => navigate("F-14")} onAI={() => navigate("F-12")} data={data} onMission={completeMission} claims={missionClaims}/>}
        {screen === "F-7" && <TankForm key={editTankId || "new"} tank={data.tanks.find((item) => item.id === editTankId)} onSave={saveTank} onCancel={() => back("F-6")} onDelete={editTankId ? () => removeTank(editTankId) : undefined}/>}
        {screen === "F-8" && tank && <TankHome tank={tank} records={records} latest={latestMeasurement} onAdd={() => startRecordForm()} onRecords={() => navigate("F-9")} onChart={() => navigate("F-13")} onAI={() => navigate("F-12")} onEdit={() => startTankForm(tank.id)} onMission={() => startRecordForm()} claims={missionClaims}/>}
        {screen === "F-9" && <RecordList records={allRecords} tanks={data.tanks} filter={filterKind} setFilter={setFilterKind} search={searchTerm} setSearch={setSearchTerm} tankFilter={filterTankId} setTankFilter={setFilterTankId} onAdd={() => startRecordForm()} onOpen={viewRecord} onTank={(id) => setTankId(id)}/>}
        {screen === "F-10" && <RecordForm key={editRecordId || `new-${newRecordKind}`} record={data.records.find((item) => item.id === editRecordId)} tanks={data.tanks} preferredTank={tank?.id ?? ""} preferredKind={newRecordKind} onSave={(record) => { if (editRecordId) updateRecord(record); else addRecord(record); setRecordId(record.id); setScreen("F-11"); setHistory((items) => items.slice(0, -1)); }} onCancel={() => back("F-9")}/>}
        {screen === "F-11" && <RecordDetail record={data.records.find((item) => item.id === recordId)} tank={data.tanks.find((item) => item.id === data.records.find((entry) => entry.id === recordId)?.tankId)} onBack={() => back("F-9")} onEdit={() => startRecordForm(recordId)} onDelete={() => deleteRecord(recordId)}/>}
        {screen === "F-12" && <AIChat tank={tank} records={records} messages={chatHistory[tank?.id ?? ""] ?? []} memory={chatMemories[tank?.id ?? ""] ?? ""} onSend={sendChat} onMemorySave={saveTankMemory} onClearHistory={clearTankChat} onTankChange={setTankId} tanks={data.tanks}/>}
        {screen === "F-13" && <DataCharts tanks={data.tanks} tank={tank} records={records} onTankChange={setTankId} range={chartRange} setRange={setChartRange} onAdd={() => startRecordForm("", "measurement")}/>}
        {screen === "F-14" && <Insights tank={tank} records={records} data={data} claims={missionClaims} onMission={completeMission} onAddRecord={() => startRecordForm()}/>}
        {screen === "F-15" && <Settings onAccount={() => navigate("F-16")} onLogout={logout} onReset={() => { if (window.confirm("サンプルデータを読み込みますか？現在の水槽と記録は置き換わります。")) { const fresh = createSampleData(); setData(fresh); notify("サンプルデータを読み込みました"); } }} />}
        {screen === "F-16" && <Account profile={data.user} onSave={(name, email) => { patchData((current) => ({ ...current, user: { ...current.user, name, email } })); notify("アカウント情報を保存しました"); }} onLogout={logout} onTitle={() => setScreen("F-1")}/>}
      </main>
      <MobileNav active={activeNav} onNavigate={navigate}/>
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

function Intro({ onLogin, onRegister }: { onLogin: () => void; onRegister: () => void }) {
  return <div className="auth-screen intro-screen"><div className="intro-orb orb-one"/><div className="intro-orb orb-two"/><div className="intro-copy"><Brand/><p className="eyebrow">AQUARIUM, UNDERSTOOD</p><h1>水槽の記録から、<br/><em>変化の理由</em>を見つける。</h1><p className="auth-subtitle">日々の観察を、次の発見へ。水槽の変化を記録して、あなたのアクアリウムをもっと深く知る。</p><div className="intro-points"><span><i>01</i> 水槽ごとに記録を整理</span><span><i>02</i> 数値の変化をグラフで確認</span><span><i>03</i> 続けるほど広がるコレクション</span></div><div className="auth-actions"><Button variant="primary" onClick={onLogin}>デモでログイン <span>→</span></Button><button className="text-button" onClick={onRegister}>アカウントを作成</button></div></div><div className="intro-visual"><TankArt tank={{ id: "intro", name: "Water", style: "forest", size: "", volume: 0, startedAt: "", livestock: "", plants: "", equipment: "", description: "", createdAt: "" }}/><div className="visual-note"><span>OBSERVE · RECORD · DISCOVER</span><b>Every drop tells a story.</b></div></div></div>;
}

function Auth({ screen, onNavigate, onLogin, onBack, notify }: { screen: ScreenId; onNavigate: (s: ScreenId) => void; onLogin: (name?: string, email?: string) => void; onBack: () => void; notify: (s: string) => void }) {
  const mode = screen === "F-4" ? "register" : screen === "F-5" ? "reset" : "login";
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [error, setError] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (!email.includes("@")) { setError("メールアドレスを確認してください。"); return; }
    if (mode === "reset") { notify("デモ環境のため、再設定メールは送信されません。入力内容を確認しました。"); onNavigate("F-3"); return; }
    if (mode === "register" && name.trim().length < 1) { setError("お名前を入力してください。"); return; }
    if (password.length < 4) { setError("パスワードは4文字以上で入力してください。"); return; }
    onLogin(name.trim() || undefined, email.trim());
  }
  return <div className="auth-screen"><button className="back-link" onClick={onBack}>← <span>戻る</span></button><div className="auth-card"><Brand/><p className="eyebrow">{mode === "login" ? "WELCOME BACK" : mode === "register" ? "START YOUR JOURNEY" : "ACCOUNT RECOVERY"}</p><h1>{mode === "login" ? "おかえりなさい" : mode === "register" ? "水槽の記録をはじめる" : "パスワードを再設定"}</h1><p className="auth-subtitle">{mode === "login" ? "あなたの水槽が、今日の記録を待っています。" : mode === "register" ? "アカウントを作成して、水槽の変化を残しましょう。" : "登録したメールアドレスを入力してください。"}</p><form className="form-stack" onSubmit={submit}>
    {mode === "register" && <label>お名前<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Yuki" autoComplete="name" required/></label>}
    <label>メールアドレス<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" required/></label>
    {mode !== "reset" && <label>パスワード<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="4文字以上" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={4}/></label>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {mode === "login" && <button type="button" className="text-button align-right" onClick={() => onNavigate("F-5")}>パスワードを忘れた方</button>}
    <Button variant="primary" type="submit">{mode === "login" ? "ログイン" : mode === "register" ? "アカウントを作成" : "再設定方法を確認"} <span>→</span></Button>
  </form><div className="demo-note"><i>i</i><span>デモログイン：メールアドレスと4文字以上の任意のパスワードで入れます。認証情報は外部に送信されません。</span></div>
    {mode === "login" && <button className="text-button auth-switch" onClick={() => onNavigate("F-4")}>初めての方はこちら <b>→</b></button>}
    {mode === "register" && <button className="text-button auth-switch" onClick={() => onNavigate("F-3")}>すでにアカウントをお持ちの方</button>}
  </div></div>;
}

function MobileNav({ active, onNavigate }: { active: ScreenId; onNavigate: (screen: ScreenId) => void }) {
  return <nav className="mobile-nav" aria-label="メインナビゲーション">{navItems.map((item) => <button key={item.screen} className={active === item.screen ? "is-active" : ""} onClick={() => onNavigate(item.screen)}><Icon>{item.icon}</Icon><span>{item.label}</span></button>)}</nav>;
}

function TankCollection({ tanks, index, setIndex, onOpen, onAdd, onCharts, onMissions, onAI, data, onMission, claims }: { tanks: Tank[]; index: number; setIndex: (fn: (i: number) => number) => void; onOpen: (id: string) => void; onAdd: () => void; onCharts: () => void; onMissions: () => void; onAI: () => void; data: AppData; onMission: (key: string, xp: number) => void; claims: string[] }) {
  const current = tanks[index] ?? tanks[0];
  const welcomeDate = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(new Date()).toUpperCase();
  const daily = data.records.filter((item) => new Date(item.date).toLocaleDateString("sv-SE") === todayKey());
  const missionDone = daily.some((item) => item.kind === "measurement");
  const claimKey = `${todayKey()}-daily-measurement`;
  const latestMeasurement = current ? data.records.filter((item) => item.tankId === current.id && item.kind === "measurement" && !item.archived).sort((a, b) => b.date.localeCompare(a.date))[0] : undefined;
  const slide = (delta: number) => setIndex((i) => (i + delta + tanks.length) % Math.max(tanks.length, 1));
  if (!tanks.length) return <>
    <div className="welcome-row beginner-welcome"><div><p className="eyebrow">はじめての方へ</p><h1>まずは水槽を登録しましょう。</h1><p className="page-description">むずかしい設定はいりません。分かることだけ入力すれば、あとから追加できます。</p></div></div>
    <section className="beginner-start surface-panel"><div className="beginner-start-icon">1</div><div className="beginner-start-copy"><p className="eyebrow">STEP 1 · まずはここから</p><h2>水槽に名前をつける</h2><p>「リビングの水槽」など、自分が分かる名前だけで始められます。サイズや魚の種類は後で登録できます。</p><Button variant="primary" onClick={onAdd}>水槽を登録する <span>→</span></Button></div><div className="beginner-next-steps"><div><b>2</b><span><strong>今日の様子を記録</strong><small>魚の元気さや気づきをメモ</small></span></div><div><b>3</b><span><strong>水質の数値を記録</strong><small>測定したときだけで大丈夫</small></span></div></div></section>
    <p className="beginner-reassurance">毎日すべてを記録する必要はありません。まずは水槽を眺めて、気づいたことを残すところから始めましょう。</p>
  </>;
  return <>
    <div className="welcome-row"><div><p className="eyebrow">{welcomeDate} <span className="eyebrow-rule"/> YOUR AQUARIUM JOURNAL</p><h1>おかえりなさい、{data.user.name}<span className="aqua-period">。</span></h1><p className="page-description">水槽を、もっと深く。今日の変化を記録してみましょう。</p></div><Button variant="primary" onClick={onAdd}>＋ 水槽を追加</Button></div>
    <div className="dashboard-grid"><section className="collection-column"><div className="collection-heading"><div><p className="eyebrow">YOUR COLLECTION <span>· {tanks.length} TANKS</span></p><h2>水槽一覧</h2></div><div className="carousel-control"><span><b>{String(index + 1).padStart(2, "0")}</b> / {String(tanks.length).padStart(2, "0")}</span><button aria-label="前の水槽" onClick={() => slide(-1)}>←</button><button aria-label="次の水槽" onClick={() => slide(1)}>→</button></div></div>
      <div className="featured-tank" key={current.id}><button className="featured-art-button" onClick={() => onOpen(current.id)} aria-label={`${current.name}を開く`}><TankArt tank={current}/><span className="art-label"><i/> 水槽</span><span className="photo-hint">クリックして水槽を開く ↗</span></button><div className="featured-copy"><div className="feature-topline"><span>{current.style === "forest" ? "水草レイアウト" : current.style === "river" ? "渓流・自然" : "ブルー・海水風"}</span><button className="icon-button" onClick={onAdd} aria-label="水槽を追加">＋</button></div><button className="tank-title-button" onClick={() => onOpen(current.id)}><h3>{current.name}</h3><span>↗</span></button><p className="tank-subtitle">{current.size || "サイズ未登録"}{current.volume ? <> <i/> {current.volume} L</> : null}</p><div className="feature-metrics"><Metric label="水温" value={latestMeasurement?.temperature?.toFixed(1) ?? "—"} unit="°C"/><Metric label="pH" value={latestMeasurement?.ph?.toFixed(1) ?? "—"}/><Metric label="硝酸塩" value={latestMeasurement?.nitrate?.toString() ?? "—"} unit="mg/L"/></div><div className="feature-foot"><span>{latestMeasurement ? `最終測定：${shortDate(latestMeasurement.date)}` : "測定値はまだありません"}</span><button onClick={() => onOpen(current.id)}>水槽を開く <b>→</b></button></div></div></div>
      <div className="tank-selector-row"><div className="tank-selector">{tanks.map((item, i) => <button key={item.id} className={i === index ? "selected" : ""} onClick={() => { setIndex(() => i); if (i === index) onOpen(item.id); }}><span className={`tiny-tank tiny-${item.style}`}/>{item.name}<i>{String(i + 1).padStart(2, "0")}</i></button>)}</div><span className="keyboard-hint">← → キーで切り替え</span></div>
      <div className="below-grid"><button className="mini-feature" onClick={onCharts}><span className="mini-icon">⌁</span><span><small>DATA & TRENDS</small><b>水槽の変化を見る</b></span><i>↗</i><div className="mini-spark"><svg viewBox="0 0 120 30"><path d="M0 24 C15 22 17 11 31 15 S49 22 61 13 78 17 91 8 108 12 120 3"/></svg></div></button><button className="mini-feature mission-feature" onClick={onMissions}><span className="mini-icon">✳</span><span><small>DAILY DISCOVERY</small><b>今日のミッション</b></span><i>↗</i><div className="mini-progress"><span style={{width: missionDone ? "100%" : "38%"}}/></div></button></div>
    </section><aside className="right-column"><div className="level-panel"><div className="panel-eyebrow">YOUR AQUARIUM JOURNEY <span>✦</span></div><div className="level-title"><div className="level-medal">{data.user.level}</div><div><span>LEVEL {String(data.user.level).padStart(2, "0")}</span><h3>水景の探究者</h3></div><strong>{data.user.xp}<small> EXP</small></strong></div><div className="level-track"><i style={{width:`${data.user.xp % 100}%`}}/></div><div className="level-foot"><span>次のレベルまで</span><b>{100 - data.user.xp % 100} EXP</b></div><div className="level-divider"/><div className="mission-preview"><div><span className="mission-symbol">⌁</span><span><small>今日のミッション</small><b>水質を記録する</b></span></div><span className={missionDone ? "mission-status done" : "mission-status"}>{missionDone ? "達成" : "+15 XP"}</span></div>{missionDone && !claims.includes(claimKey) ? <Button variant="primary" className="claim-button" onClick={() => onMission("daily-measurement", 15)}>報酬を受け取る</Button> : <button className="panel-text-link" onClick={onMissions}>ミッションと実績を見る <b>→</b></button>}</div>
      <div className="insight-teaser"><div className="insight-orbit"/><p className="eyebrow">AQUUMA INSIGHT</p><span className="insight-star">✳</span><h3>記録の先に、<br/><em>気づきがある。</em></h3><p>水槽の変化を一緒に振り返りましょう。記録をもとに、確認のヒントをご案内します。</p><button onClick={onAI}>AIに相談する <b>↗</b></button></div>
    </aside></div>
  </>;
}

function Metric({ label, value, unit }: { label: string; value: string; unit?: string }) { return <div className="metric"><span>{label}</span><strong>{value}<small>{unit}</small></strong></div>; }
function EmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) { return <div className="empty-state"><span>◌</span><h3>{title}</h3><p>{text}</p>{action}</div>; }

function TankHome({ tank, records, latest, onAdd, onRecords, onChart, onAI, onEdit, onMission, claims }: { tank: Tank; records: AquariumRecord[]; latest?: AquariumRecord; onAdd: () => void; onRecords: () => void; onChart: () => void; onAI: () => void; onEdit: () => void; onMission: (key: string, xp: number) => void; claims: string[] }) {
  const todayDone = records.some((item) => item.kind === "observation" && new Date(item.date).toLocaleDateString("sv-SE") === todayKey()) || claims.includes(`${todayKey()}-tank-observation`);
  return <><PageHeading eyebrow="水槽の記録" title={tank.name} description={`${tank.size || "サイズ未登録"}${tank.volume ? ` · ${tank.volume} L` : ""}`} action={<div className="heading-actions"><Button onClick={onEdit}>水槽情報を編集</Button><Button variant="primary" onClick={onAdd}>＋ 今日の様子を記録</Button></div>}/><div className="beginner-tip"><b>毎日の管理は、まず「よく見る」ことから。</b><span>魚の泳ぎ方や食べ方など、気づいた変化があれば記録しましょう。水質測定や水換えは、必要なときに行った内容を残せば十分です。</span></div><div className="tank-home-layout"><div className="tank-home-main"><TankArt tank={tank} className="tank-home-art"/><div className="reading-strip"><Metric label="水温" value={latest?.temperature?.toFixed(1) ?? "—"} unit="°C"/><Metric label="pH" value={latest?.ph?.toFixed(1) ?? "—"}/><Metric label="アンモニア" value={latest?.ammonia?.toString() ?? "—"} unit="mg/L"/><Metric label="亜硝酸" value={latest?.nitrite?.toString() ?? "—"} unit="mg/L"/><Metric label="硝酸塩" value={latest?.nitrate?.toString() ?? "—"} unit="mg/L"/></div><section className="surface-panel"><div className="panel-title-row"><div><p className="eyebrow">最近の記録</p><h2>水槽の様子</h2></div><button className="link-button" onClick={onRecords}>記録をすべて見る →</button></div>{records.slice(0, 4).map((record) => <RecordRow key={record.id} record={record} onClick={onRecords}/>)}{!records.length && <EmptyState title="記録はまだありません" text="観察したことを一言残してみましょう。" action={<Button variant="primary" onClick={onAdd}>今日の様子を記録</Button>}/>}</section></div><aside className="tank-home-aside"><section className="surface-panel tank-facts"><div className="panel-title-row"><div><p className="eyebrow">水槽の情報</p><h2>プロフィール</h2></div></div><Fact label="飼育生体" value={tank.livestock}/><Fact label="水草" value={tank.plants}/><Fact label="使用機材" value={tank.equipment}/><Fact label="フィルター種類" value={tank.filterType ?? ""}/><Fact label="寸法" value={tank.lengthCm || tank.widthCm || tank.heightCm ? `${tank.lengthCm || "?"} × ${tank.widthCm || "?"} × ${tank.heightCm || "?"} cm` : ""}/><Fact label="バクテリア剤" value={tank.bacteriaProducts ?? ""}/><Fact label="カルキ抜き・調整剤" value={tank.waterConditionerProducts ?? ""}/><Fact label="メモ" value={tank.description}/>{tank.startedAt && <div className="started-note">飼い始めた日 <b>{new Date(`${tank.startedAt}T00:00:00`).toLocaleDateString("ja-JP")}</b></div>}</section><button className="chart-callout" onClick={onChart}><span>⌁</span><div><b>水質の変化を見る</b><small>水温やpHの記録を比べる</small></div><i>→</i></button><button className="chart-callout ai-callout" onClick={onAI}><span>✳</span><div><b>記録について相談する</b><small>入力済みの内容を振り返る</small></div><i>→</i></button><div className="care-prompt"><span>今日の観察</span><b>{todayDone ? "今日の観察を記録しました" : "いつもと違う様子はありますか？"}</b><p>変化がなければ記録は不要です。気になったことだけ残しましょう。</p>{todayDone ? <span className="mission-status done">記録済み</span> : <Button onClick={() => onMission("tank-observation", 5)}>観察を記録する</Button>}</div></aside></div></>;
}

function Fact({ label, value }: { label: string; value: string }) { return <div className="fact-row"><span>{label}</span><p>{value || "未登録"}</p></div>; }
function RecordRow({ record, onClick }: { record: AquariumRecord; onClick: () => void }) { return <button className="record-row" onClick={onClick}><span className={`record-kind kind-${record.kind}`}>{record.kind === "measurement" ? "⌁" : record.kind === "water" ? "◉" : record.kind === "feeding" ? "✳" : "↗"}</span><span className="record-row-copy"><b>{record.title}</b><small>{record.detail}</small></span><time>{dateTime(record.date)}</time><i>→</i></button>; }

function TankForm({ tank, onSave, onCancel, onDelete }: { tank?: Tank; onSave: (tank: Tank) => void; onCancel: () => void; onDelete?: () => void }) {
  const [form, setForm] = useState(() => tank ? { ...tank } : { id: uid("tank"), name: "", style: "forest" as Tank["style"], size: "", volume: 0, startedAt: "", livestock: "", plants: "", equipment: "", description: "", createdAt: new Date().toISOString() });
  const [step, setStep] = useState<"photo" | "details">(tank ? "details" : "photo");
  const [error, setError] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisNotice, setAnalysisNotice] = useState("");
  function update<K extends keyof Tank>(key: K, value: Tank[K]) { setForm((current) => ({ ...current, [key]: value })); }
  async function choosePhoto(file?: File) {
    if (!file) return;
    setError("");
    try { update("photo", await imageToData(file)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "画像を読み込めませんでした。"); }
  }
  async function analyzePhoto() {
    if (!form.photo || analyzing) return;
    setAnalyzing(true); setError(""); setAnalysisNotice("");
    try {
      const analysisImage = await imageForAnalysis(form.photo);
      const response = await fetch("/api/ai/analyze-tank", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: analysisImage }) });
      const payload = await response.json() as { text?: string; error?: string };
      if (!response.ok || !payload.text) throw new Error(payload.error || "AIに接続できません。起動状態を確認してください。");
      const text = payload.text.replace(/```(?:json)?/gi, "").replace(/```/g, "").trim();
      const jsonText = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
      const raw = JSON.parse(jsonText || text) as Record<string, unknown>;
      const aliases: Record<string, keyof Pick<Tank, "style" | "livestock" | "plants" | "equipment" | "description">> = { style: "style", tankStyle: "style", tank_style: "style", aquarium_style: "style", 水槽スタイル: "style", livestock: "livestock", fish: "livestock", fish_species: "livestock", 生体: "livestock", plants: "plants", aquatic_plants: "plants", 水草: "plants", equipment: "equipment", visibleEquipment: "equipment", visible_equipment: "equipment", 機材: "equipment", description: "description", notes: "description", 確認事項: "description" };
      const fields: Partial<Pick<Tank, "style" | "livestock" | "plants" | "equipment" | "description">> = {};
      for (const [key, value] of Object.entries(raw)) {
        const field = aliases[key];
        const normalizedValue = Array.isArray(value) ? value.filter((part): part is string => typeof part === "string").join("、") : value;
        if (!field || typeof normalizedValue !== "string" || !normalizedValue.trim()) continue;
        if (field === "style") {
          const normalized = normalizedValue.trim().toLowerCase();
          if (["forest", "river", "ocean"].includes(normalized)) fields.style = normalized as Tank["style"];
          else if (normalized.includes("海水") || normalized.includes("marine")) fields.style = "ocean";
          else if (normalized.includes("渓流") || normalized.includes("river")) fields.style = "river";
          else if (normalized.includes("水草") || normalized.includes("nature") || normalized.includes("forest")) fields.style = "forest";
        } else fields[field] = normalizedValue.trim();
      }
      const entries = Object.entries(fields).filter(([, value]) => Boolean(value));
      if (!entries.length) {
        setAnalysisNotice("AIは写真から確かな候補を見つけられませんでした。分かる情報を下の欄に入力してください。");
        return;
      }
      setForm((current) => ({ ...current, ...fields }));
      setAnalysisNotice(`${entries.length}項目を候補として入力しました。写真と照らし合わせて確認してください。`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "写真を解析できませんでした。もう一度お試しください。"); }
    finally { setAnalyzing(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.name.trim()) { setError("水槽名を入力してください。"); return; }
    onSave({ ...form, name: form.name.trim(), volume: Number(form.volume) || 0 });
  }
  if (step === "photo") return <><PageHeading eyebrow="水槽の準備 · 1 / 2" title="水槽の写真を選ぶ" description="写真は任意です。後から登録することもできます。"/><section className="surface-panel editor-form tank-photo-step"><label className="field wide">水槽の写真（任意）<input type="file" accept="image/*" onChange={(event) => void choosePhoto(event.target.files?.[0])}/><small className="field-hint">選んだ写真は次の画面で確認できます。画像は最大8MB。</small></label>{form.photo && <img className="upload-preview" src={form.photo} alt="選択した水槽写真のプレビュー"/>}{error && <p className="form-error" role="alert">{error}</p>}<div className="local-photo-notice"><b>写真の取り扱い</b><span>AI解析を実行した場合、写真はGitHub Codespaceへ送られ、そこで処理されます。</span></div><div className="form-footer"><Button type="button" onClick={onCancel}>キャンセル</Button><span/><Button type="button" onClick={() => setStep("details")}>写真を使わず入力</Button><Button type="button" variant="primary" disabled={!form.photo} onClick={() => setStep("details")}>写真を確認して次へ</Button></div></section></>;

  return <><PageHeading eyebrow={tank ? "水槽の準備" : "水槽の準備 · 2 / 2"} title={tank ? "水槽の情報を編集" : "情報を確認して登録"} description="内容を確認し、必要な項目を編集してください。水槽名以外は空欄でも登録できます。"/><form className="surface-panel editor-form" onSubmit={submit}>{!tank && <div className="local-photo-notice"><b>登録前の確認</b><span>画像解析時は写真をGitHub Codespaceへ送り、そこで処理します。候補を確認・編集してから登録してください。</span></div>}{!tank && form.photo && <div className="local-ai-actions"><Button type="button" disabled={analyzing} onClick={() => void analyzePhoto()}>{analyzing ? "AIが写真を解析中…時間がかかることがあります" : "AIで写真から候補を作る"}</Button><small>AIは写真から読み取れる候補だけを提示します。寸法や使用製品などはご自身で入力してください。</small>{analysisNotice && <p className="analysis-notice" role="status">{analysisNotice}</p>}</div>}{!tank && !form.photo && analysisNotice && <p className="analysis-notice" role="status">{analysisNotice}</p>}<div className="editor-grid">
    <label className="field wide">水槽の名前（必須） <input value={form.name} onChange={(e) => update("name", e.target.value)} placeholder="例：リビングの水槽" required maxLength={40}/></label>
    <label className="field">水槽スタイル <select value={form.style} onChange={(e) => update("style", e.target.value as Tank["style"])}><option value="forest">水草レイアウト</option><option value="river">渓流・自然</option><option value="ocean">ブルー・海水風</option></select></label>
    <label className="field">水槽サイズ（任意） <input value={form.size} onChange={(e) => update("size", e.target.value)} placeholder="例：小型、60cm規格など"/></label>
    <div className="field-group wide"><p className="field-group-label">水槽の寸法（任意） <span>写真から正確に判断できないため、分かる場合だけ入力</span></p><div className="measurement-inputs"><label className="field">幅 (cm)<input type="number" min="1" max="1000" value={form.lengthCm ?? ""} onChange={(e) => update("lengthCm", e.target.value)} placeholder="60"/></label><label className="field">奥行き (cm)<input type="number" min="1" max="1000" value={form.widthCm ?? ""} onChange={(e) => update("widthCm", e.target.value)} placeholder="30"/></label><label className="field">高さ (cm)<input type="number" min="1" max="1000" value={form.heightCm ?? ""} onChange={(e) => update("heightCm", e.target.value)} placeholder="36"/></label></div></div>
    {tank && <label className="field wide">水槽の写真 <input type="file" accept="image/*" onChange={(e) => void choosePhoto(e.target.files?.[0])}/>{form.photo && <img className="upload-preview" src={form.photo} alt="水槽写真プレビュー"/>}<small className="field-hint">画像は端末内で縮小して保存します（最大8MB）。外部送信はしません。</small></label>}
    <label className="field">水量（L・任意） <input type="number" min="0" max="5000" value={form.volume || ""} onChange={(e) => update("volume", Number(e.target.value))} placeholder="分かれば入力"/></label>
    <label className="field">飼い始めた日（任意） <input type="date" value={form.startedAt} onChange={(e) => update("startedAt", e.target.value)}/></label>
    <label className="field wide">飼っている魚や生き物（任意） <textarea value={form.livestock} onChange={(e) => update("livestock", e.target.value)} rows={2} placeholder="例：メダカ 5匹。まだ分からなくても大丈夫です。"/></label>
    <label className="field wide">水草（任意） <textarea value={form.plants} onChange={(e) => update("plants", e.target.value)} rows={2} placeholder="水草があれば名前を入力"/></label>
    <label className="field">フィルターの種類（任意） <select value={form.filterType ?? ""} onChange={(e) => update("filterType", e.target.value)}><option value="">選択してください／不明</option><option>外部式</option><option>上部式</option><option>外掛け式</option><option>底面式</option><option>スポンジ式</option><option>投げ込み式</option><option>オーバーフロー</option><option>その他</option></select><small className="field-hint">写真では種類を誤認することがあるため、分かる場合だけ選択してください。</small></label>
    <label className="field wide">その他の機材（任意） <textarea value={form.equipment} onChange={(e) => update("equipment", e.target.value)} rows={2} placeholder="例：ヒーター、エアポンプ、照明。型番が分かれば一緒に入力"/></label>
    <label className="field wide">使っているバクテリア剤（任意） <textarea value={form.bacteriaProducts ?? ""} onChange={(e) => update("bacteriaProducts", e.target.value)} rows={2} placeholder="商品名、使用量、使用頻度など。使っていない・不明なら空欄"/></label>
    <label className="field wide">使っているカルキ抜き・水質調整剤（任意） <textarea value={form.waterConditionerProducts ?? ""} onChange={(e) => update("waterConditionerProducts", e.target.value)} rows={2} placeholder="商品名、使用量など。使っていない・不明なら空欄"/></label>
    <label className="field wide">メモ（任意） <textarea value={form.description} onChange={(e) => update("description", e.target.value)} rows={3} placeholder="水槽について気づいたこと"/></label>
  </div>{error && <p className="form-error">{error}</p>}<div className="form-footer">{onDelete && <Button variant="danger" type="button" onClick={onDelete}>この水槽を削除</Button>}{!tank && <Button type="button" onClick={() => setStep("photo")}>写真を選び直す</Button>}<span/><Button type="button" onClick={onCancel}>キャンセル</Button><Button variant="primary" type="submit">{tank ? "変更を保存" : "確認して登録"}</Button></div></form></>;
}

function RecordList({ records, tanks, filter, setFilter, search, setSearch, tankFilter, setTankFilter, onAdd, onOpen, onTank }: { records: AquariumRecord[]; tanks: Tank[]; filter: RecordKind | "all"; setFilter: (kind: RecordKind | "all") => void; search: string; setSearch: (value: string) => void; tankFilter: string; setTankFilter: (id: string) => void; onAdd: () => void; onOpen: (id: string) => void; onTank: (id: string) => void }) {
  const [period, setPeriod] = useState<"week" | "all">("week");
  const weekStart = new Date();
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - 6);
  const visible = records.filter((item) => (period === "all" || new Date(item.date).getTime() >= weekStart.getTime()) && (filter === "all" || item.kind === filter) && (tankFilter === "all" || item.tankId === tankFilter) && `${item.title} ${item.detail}`.toLowerCase().includes(search.toLowerCase()));
  const groups = visible.reduce<Record<string, AquariumRecord[]>>((acc, record) => { const key = new Date(record.date).toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric" }); (acc[key] ??= []).push(record); return acc; }, {});
  const periodCount = period === "week" ? `${visible.length}件` : `全${visible.length}件`;
  return <><PageHeading eyebrow="水槽の記録" title="記録" description="古い記録も保存されています。通常は直近7日分を表示し、必要な期間をファイルに出力できます。" action={<Button variant="primary" onClick={onAdd}>＋ 記録を追加</Button>}/><div className="record-toolbar"><div className="record-period" role="group" aria-label="表示期間"><button className={period === "week" ? "active" : ""} onClick={() => setPeriod("week")}>直近7日</button><button className={period === "all" ? "active" : ""} onClick={() => setPeriod("all")}>全期間</button></div><label className="search-box"><span>⌕</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="記録を検索"/></label><select aria-label="記録種別で絞り込む" value={filter} onChange={(e) => setFilter(e.target.value as RecordKind | "all")}><option value="all">すべての記録</option>{Object.entries(kindLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><select aria-label="水槽で絞り込む" value={tankFilter} onChange={(e) => { setTankFilter(e.target.value); if (e.target.value !== "all") onTank(e.target.value); }}><option value="all">すべての水槽</option>{tanks.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><div className="record-export-actions"><button onClick={() => downloadRecordsCsv(visible, tanks)}>Excel用CSV</button><button onClick={() => downloadRecordsWord(visible, tanks)}>Word用ファイル</button></div></div><p className="record-export-note">表示中の {periodCount} を出力します。全記録を書き出す場合は「全期間」を選んでください。</p><div className="record-list-page">{Object.entries(groups).map(([date, dayRecords]) => <section className="record-day" key={date}><div className="day-label"><b>{date}</b><span>{dayRecords.length}件</span></div><div className="surface-panel record-day-list">{dayRecords.map((record) => <RecordRow key={record.id} record={record} onClick={() => onOpen(record.id)}/>)}</div></section>)}{!visible.length && <EmptyState title={period === "week" ? "直近7日間の記録はありません" : "該当する記録がありません"} text={period === "week" ? "過去の記録は「全期間」で確認できます。" : "検索条件を変えるか、新しい記録を追加してください。"} action={period === "week" ? <Button onClick={() => setPeriod("all")}>全期間を見る</Button> : <Button variant="primary" onClick={onAdd}>＋ 記録を追加</Button>}/>}</div></>;
}

function RecordForm({ record, tanks, preferredTank, preferredKind, onSave, onCancel }: { record?: AquariumRecord; tanks: Tank[]; preferredTank: string; preferredKind: RecordKind; onSave: (record: AquariumRecord) => void; onCancel: () => void }) {
  const [kind, setKind] = useState<RecordKind>(record?.kind ?? preferredKind);
  const [tankId, setTankId] = useState(record?.tankId ?? preferredTank ?? tanks[0]?.id ?? "");
  const [title, setTitle] = useState(record?.title ?? ""); const [detail, setDetail] = useState(record?.detail ?? ""); const [date, setDate] = useState(dateInput(record?.date));
  const [temperature, setTemperature] = useState(record?.temperature?.toString() ?? ""); const [ph, setPh] = useState(record?.ph?.toString() ?? ""); const [ammonia, setAmmonia] = useState(record?.ammonia?.toString() ?? ""); const [nitrite, setNitrite] = useState(record?.nitrite?.toString() ?? ""); const [nitrate, setNitrate] = useState(record?.nitrate?.toString() ?? "");
  const [mood, setMood] = useState<AquariumRecord["mood"]>(record?.mood ?? "元気"); const [error, setError] = useState("");
  const [photo, setPhoto] = useState(record?.photo ?? "");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!tankId) { setError("水槽を選択してください。"); return; }
    const chosenTitle = title.trim() || kindLabels[kind];
    const timestamp = new Date(date).toISOString();
    const numeric = (value: string) => value.trim() === "" ? undefined : Number(value);
    onSave({ id: record?.id ?? uid("record"), tankId, kind, title: chosenTitle, detail: detail.trim(), date: timestamp, temperature: numeric(temperature), ph: numeric(ph), ammonia: numeric(ammonia), nitrite: numeric(nitrite), nitrate: numeric(nitrate), mood, createdAt: record?.createdAt ?? timestamp, updatedAt: new Date().toISOString(), photo });
  }
  return <><PageHeading eyebrow="水槽の記録" title={record ? "記録を編集" : "水槽の記録を追加"} description="最初は観察したことを一言書くだけで大丈夫です。数値は測ったときだけ入力します。"/><div className="beginner-tip record-guide"><b>何を選べばいい？</b><span>迷ったら「観察」を選びます。水温やpHなどを測ったときは「水質測定」を選んで、分かる項目だけ入力してください。</span></div><form className="surface-panel editor-form" onSubmit={submit}><div className="editor-grid">
    <label className="field">対象の水槽 <select value={tankId} onChange={(e) => setTankId(e.target.value)} required>{tanks.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <label className="field">記録の種類 <select value={kind} onChange={(e) => setKind(e.target.value as RecordKind)}>{Object.entries(kindLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><small className="field-hint">迷ったら「観察」を選べば大丈夫です。</small></label>
    <label className="field">記録日時 <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} required/></label>
    <label className="field">タイトル（任意） <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kindLabels[kind]} maxLength={70}/></label>
    {kind === "measurement" && <div className="field-group wide"><p className="field-group-label">水質・環境測定 <span>測定した項目だけ入力してください</span></p><div className="measurement-inputs"><label className="field">水温 (°C)<input type="number" step="0.1" value={temperature} onChange={(e) => setTemperature(e.target.value)} placeholder="25.8"/></label><label className="field">pH<input type="number" step="0.1" min="0" max="14" value={ph} onChange={(e) => setPh(e.target.value)} placeholder="6.8"/></label><label className="field">アンモニア (mg/L)<input type="number" step="0.01" value={ammonia} onChange={(e) => setAmmonia(e.target.value)} placeholder="0"/></label><label className="field">亜硝酸 (mg/L)<input type="number" step="0.01" value={nitrite} onChange={(e) => setNitrite(e.target.value)} placeholder="0"/></label><label className="field">硝酸塩 (mg/L)<input type="number" step="1" value={nitrate} onChange={(e) => setNitrate(e.target.value)} placeholder="12"/></label></div></div>}
    <label className="field">生体の様子 <select value={mood} onChange={(e) => setMood(e.target.value as AquariumRecord["mood"])}><option>元気</option><option>少し気になる</option><option>要観察</option></select></label>
    <label className="field wide">メモ <textarea rows={4} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="変化、気づいたこと、作業内容など"/></label>
    <label className="field wide">写真を添付 <input type="file" accept="image/*" onChange={(e) => { const file = e.target.files?.[0]; if (file) void imageToData(file).then(setPhoto).catch((reason: Error) => setError(reason.message)); }}/>{photo && <img className="upload-preview" src={photo} alt="添付写真プレビュー"/>}<small className="field-hint">画像は縮小してこのブラウザに保存します（最大8MB）。</small></label>
  </div>{error && <p className="form-error">{error}</p>}<p className="history-note">記録日時や数値は、分かる範囲で入力できます。タイトルは空欄でも保存できます。</p><div className="form-footer"><span/><Button type="button" onClick={onCancel}>キャンセル</Button><Button variant="primary" type="submit">{record ? "変更を保存" : "記録を保存"}</Button></div></form></>;
}

function RecordDetail({ record, tank, onBack, onEdit, onDelete }: { record?: AquariumRecord; tank?: Tank; onBack: () => void; onEdit: () => void; onDelete: () => void }) {
  if (!record) return <EmptyState title="記録が見つかりません" text="この記録は削除されたか、存在しません。" action={<Button onClick={onBack}>記録一覧へ戻る</Button>}/>;
  const values: Array<[string, string]> = [["水温", record.temperature == null ? "—" : `${record.temperature} °C`], ["pH", record.ph?.toString() ?? "—"], ["アンモニア", record.ammonia == null ? "—" : `${record.ammonia} mg/L`], ["亜硝酸", record.nitrite == null ? "—" : `${record.nitrite} mg/L`], ["硝酸塩", record.nitrate == null ? "—" : `${record.nitrate} mg/L`]];
  return <><PageHeading eyebrow="RECORD DETAIL · F-11" title={record.title} description={`${tank?.name ?? "水槽未登録"} · ${dateTime(record.date)}`} action={<div className="heading-actions"><Button variant="danger" onClick={onDelete}>削除</Button><Button variant="primary" onClick={onEdit}>編集する</Button></div>}/><div className="detail-layout"><article className="surface-panel detail-card"><div className="detail-kind"><span className={`record-kind kind-${record.kind}`}>⌁</span><span>{kindLabels[record.kind]}</span><span className="detail-mood">生体の様子：{record.mood ?? "未記録"}</span></div>{record.kind === "measurement" && <div className="detail-measures">{values.map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}</div>}<div className="detail-description"><span>メモ</span><p>{record.detail || "メモはありません。"}</p></div>{record.photo && <img className="record-photo" src={record.photo} alt="記録に添付された写真"/>}<div className="detail-dates"><span>登録 {dateTime(record.createdAt)}</span><span>更新 {dateTime(record.updatedAt)}</span></div></article><aside className="surface-panel detail-side"><p className="eyebrow">TANK CONTEXT</p><h3>{tank?.name ?? "水槽情報なし"}</h3>{tank && <><TankArt tank={tank}/><Fact label="サイズ" value={tank.size}/><Fact label="生体" value={tank.livestock}/></>}<Button className="full-button" onClick={onBack}>記録一覧へ戻る</Button></aside></div></>;
}

function AIChat({ tank, tanks, records, messages, memory, onSend, onMemorySave, onClearHistory, onTankChange }: { tank?: Tank; tanks: Tank[]; records: AquariumRecord[]; messages: ChatMessage[]; memory: string; onSend: (text: string) => void; onMemorySave: (tankId: string, note: string) => void; onClearHistory: (tankId: string) => void; onTankChange: (id: string) => void }) {
  const [input, setInput] = useState("");
  const [memoryDraft, setMemoryDraft] = useState(memory);
  const ideas = ["最近の水温の変化を教えて", "水換えの記録を振り返りたい", "生体の様子で見るポイントは？"];
  useEffect(() => setMemoryDraft(memory), [tank?.id, memory]);
  function submit(event: FormEvent) { event.preventDefault(); if (!tank || !input.trim()) return; onSend(input.trim()); setInput(""); }
  return <>
    <PageHeading eyebrow="水槽の相談" title="AIに相談する" description="会話履歴と水槽メモを、このブラウザに水槽ごとに保存します。" action={<div className="heading-actions"><select className="tank-select" value={tank?.id ?? ""} onChange={(e) => onTankChange(e.target.value)}>{tanks.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select><Button disabled={!messages.length} onClick={() => { if (tank && window.confirm(`「${tank.name}」の会話履歴を削除しますか？`)) onClearHistory(tank.id); }}>履歴を削除</Button></div>}/>
    <div className="chat-layout">
      <div className="chat-disclaimer"><span>✳</span><div><b>AIの処理について</b><p>質問と水槽情報はGitHub Codespaceへ送られ、そこで処理されます。外部AIサービスには送信しません。会話履歴と水槽メモはこのブラウザーに保存されます。</p></div><i>AI</i></div>
      <div className="chat-window">
        <div className="chat-context">{tank ? <TankArt tank={tank}/> : <div className="chat-no-tank">水槽未登録</div>}<div><span className="eyebrow">相談する水槽</span><b>{tank?.name ?? "水槽未選択"}</b><small>{records.length}件の記録 · 会話 {messages.length}件</small></div></div>
        {tank && <details className="chat-memory" open={Boolean(memory)}><summary>この水槽について覚えておくメモ {memory ? "・登録済み" : "・未登録"}</summary><p>魚の種類や気になっていることなど、次の相談でも確認したい内容を記入します。</p><textarea value={memoryDraft} onChange={(event) => setMemoryDraft(event.target.value)} rows={3} maxLength={1200} placeholder="例：メダカを飼育中。最近、餌を食べる量が少し減った気がする。"/><div className="chat-memory-footer"><small>{memoryDraft.length}/1200文字 · この水槽だけに保存</small><Button variant="primary" onClick={() => onMemorySave(tank.id, memoryDraft.trim())}>メモを保存</Button></div></details>}
        <div className="chat-messages">
          {!messages.length && <div className="chat-message assistant"><span className="chat-avatar">✳</span><div><b>AQUMA Guide <small>LOCAL AI</small></b><p>こんにちは。{tank?.name ?? "水槽"}の記録をもとに、変化の確認をお手伝いします。気になることを聞いてください。</p></div></div>}
          {messages.map((message) => <div className={`chat-message ${message.role}`} key={message.id}>{message.role === "assistant" && <span className="chat-avatar">✳</span>}<div>{message.role === "assistant" && <b>AQUMA Guide <small>LOCAL AI</small></b>}<p>{message.text}</p><time>{dateTime(message.createdAt)}</time></div></div>)}
        </div>
        {messages.length === 0 && <div className="prompt-suggestions">{ideas.map((idea) => <button key={idea} onClick={() => onSend(idea)}>{idea} <span>↗</span></button>)}</div>}
        <form className="chat-input" onSubmit={submit}><input value={input} onChange={(e) => setInput(e.target.value)} placeholder={tank ? "水槽について相談してみましょう" : "先に水槽を登録してください"} aria-label="相談内容"/><button type="submit" disabled={!input.trim() || !tank} aria-label="送信">↑</button></form>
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

function Insights({ tank, records, data, claims, onMission, onAddRecord }: { tank?: Tank; records: AquariumRecord[]; data: AppData; claims: string[]; onMission: (key: string, xp: number) => void; onAddRecord: () => void }) {
  const todayRecords = records.filter((item) => new Date(item.date).toLocaleDateString("sv-SE") === todayKey());
  const tasks = [
    { key: "daily-measurement", title: "水質を記録する", hint: "水温やpHを測って、今日の状態を残す", xp: 15, done: todayRecords.some((item) => item.kind === "measurement") },
    { key: "daily-observation", title: "生体の様子を観察", hint: "食欲や泳ぎ方などの変化をメモする", xp: 10, done: todayRecords.some((item) => item.kind === "observation") },
    { key: "review-records", title: "記録を振り返る", hint: "過去の記録を開いて変化を見つける", xp: 5, done: records.length >= 3 },
  ];
  const total = records.length; const measurementCount = records.filter((item) => item.kind === "measurement").length;
  const observedDays = new Set(records.filter((item) => item.kind === "observation").map((item) => new Date(item.date).toLocaleDateString("sv-SE")));
  let streak = 0;
  for (let offset = 0; offset < 365; offset += 1) { const day = new Date(); day.setDate(day.getDate() - offset); if (!observedDays.has(day.toLocaleDateString("sv-SE"))) break; streak += 1; }
  const managedDays = tank?.startedAt ? Math.floor((Date.now() - new Date(`${tank.startedAt}T00:00:00`).getTime()) / 86400000) : 0;
  const badges = [{ title: "はじめての記録", desc: "最初の記録を残す", done: total > 0 }, { title: "記録10回", desc: "水槽の変化を10回記録", done: total >= 10 }, { title: "水質ノート", desc: "水質測定を10回記録", done: measurementCount >= 10 }, { title: "観察の習慣", desc: "生体観察を7日分記録", done: streak >= 7 }, { title: "水槽管理100日", desc: "水槽立ち上げから100日", done: managedDays >= 100 }];
  const recentMeasurement = records.find((item) => item.kind === "measurement");
  return <><PageHeading eyebrow="INSIGHT & MISSIONS · F-14" title="分析と気づき" description={`${tank?.name ?? "水槽"}の記録を振り返り、次に確認することを整理します。`}/><div className="insight-summary surface-panel"><div className="summary-copy"><span className="insight-seal">✳</span><p className="eyebrow">RECORD BASED SUMMARY · DEMO</p><h2>記録を続けることが、<br/><em>変化に気づく近道。</em></h2><p>{recentMeasurement ? `直近は水温 ${recentMeasurement.temperature ?? "—"}°C、pH ${recentMeasurement.ph ?? "—"}、硝酸塩 ${recentMeasurement.nitrate ?? "—"} mg/L。記録した数値の範囲を振り返り、気になる変化があれば同じ時間帯に再測定してみてください。` : "測定記録がまだありません。まずは水温やpHを記録すると、次回から変化を比較できます。"}</p><small>AI連携は未設定です。この内容は保存済みデータから作成したデモ表示です。</small></div><div className="summary-score"><span>YOUR JOURNEY</span><b>LV.{data.user.level}</b><small>{data.user.xp} EXP</small><div className="level-track"><i style={{width:`${data.user.xp % 100}%`}}/></div><button onClick={onAddRecord}>測定・観察を記録 <i>→</i></button></div></div><div className="insight-columns"><section className="surface-panel mission-list"><div className="panel-title-row"><div><p className="eyebrow">DAILY DISCOVERY</p><h2>今日のミッション</h2></div><span className="mission-count">{tasks.filter((task) => task.done).length}/{tasks.length} 完了</span></div>{tasks.map((task) => { const claimKey = `${todayKey()}-${task.key}`; const claimed = claims.includes(claimKey); return <div className={`mission-row ${task.done ? "mission-done" : ""}`} key={task.key}><span className="mission-check">{task.done ? "✓" : "○"}</span><div><b>{task.title}</b><small>{task.hint}</small></div>{task.done && !claimed ? <Button onClick={() => onMission(task.key, task.xp)}>受け取る +{task.xp} XP</Button> : <span className="mission-reward">{claimed ? "受取済み" : `+${task.xp} XP`}</span>}</div>; })}<p className="fair-play-note">経験値は観察と記録で獲得できます。必要のない水換えや餌やりを促すミッションはありません。</p></section><section className="surface-panel badge-panel"><div className="panel-title-row"><div><p className="eyebrow">COLLECTION</p><h2>実績バッジ</h2></div><span className="mission-count">{badges.filter((badge) => badge.done).length}/{badges.length}</span></div><div className="badge-grid">{badges.map((badge) => <div className={`badge-item ${badge.done ? "unlocked" : ""}`} key={badge.title}><span>{badge.done ? "✦" : "◇"}</span><b>{badge.title}</b><small>{badge.desc}</small>{badge.done && <i>UNLOCKED</i>}</div>)}</div></section></div></>;
}

function Settings({ onAccount, onLogout, onReset }: { onAccount: () => void; onLogout: () => void; onReset: () => void }) {
  const [notifications, setNotifications] = useState(() => localStorage.getItem("aquma-notifications-v1") !== "off");
  const [units, setUnits] = useState(() => localStorage.getItem("aquma-units-v1") || "metric");
  function toggleNotifications(value: boolean) { setNotifications(value); localStorage.setItem("aquma-notifications-v1", value ? "on" : "off"); }
  return <><PageHeading eyebrow="PREFERENCES · F-15" title="設定" description="AQUMAの表示やアカウントを管理します。"/><div className="settings-layout"><section className="surface-panel settings-group"><p className="eyebrow">PREFERENCES</p><h2>アプリの設定</h2><button className="settings-row" onClick={onAccount}><span><b>アカウント情報</b><small>名前、メールアドレスを編集</small></span><i>→</i></button><div className="settings-row"><span><b>お知らせ</b><small>ミッションや記録のリマインド表示</small></span><label className="switch"><input type="checkbox" checked={notifications} onChange={(e) => toggleNotifications(e.target.checked)}/><i/></label></div><label className="settings-row"><span><b>単位</b><small>水槽サイズ・測定値の単位表示</small></span><select value={units} onChange={(e) => { setUnits(e.target.value); localStorage.setItem("aquma-units-v1", e.target.value); }}><option value="metric">メートル法</option><option value="imperial">ヤード・ポンド法</option></select></label><div className="settings-row"><span><b>データ保存</b><small>このブラウザのローカルストレージ</small></span><span className="storage-status"><i/> 有効</span></div></section><section className="surface-panel settings-group"><p className="eyebrow">ABOUT AQUMA</p><h2>このアプリについて</h2><div className="about-copy"><Brand/><p>水槽の記録から、変化の理由を見つける。</p><small>バージョン 0.1.0 · ローカルデモ</small><p>ログイン、AI相談、通知、データは外部サービスに接続していません。水槽・記録はこのブラウザ内に保存されます。</p></div><button className="settings-row danger-row" onClick={onReset}><span><b>サンプルデータに戻す</b><small>現在のローカルデータを初期状態に置き換える</small></span><i>↻</i></button><button className="settings-row danger-row" onClick={onLogout}><span><b>ログアウト</b><small>デモセッションを終了します</small></span><i>↗</i></button></section></div></>;
}

function Account({ profile, onSave, onLogout, onTitle }: { profile: AppData["user"]; onSave: (name: string, email: string) => void; onLogout: () => void; onTitle: () => void }) {
  const [name, setName] = useState(profile.name); const [email, setEmail] = useState(profile.email); const [saved, setSaved] = useState(false);
  function submit(event: FormEvent) { event.preventDefault(); if (!name.trim() || !email.includes("@")) return; onSave(name.trim(), email.trim()); setSaved(true); }
  return <><PageHeading eyebrow="PROFILE · F-16" title="アカウント情報" description="AQUMAのプロフィールを更新します。"/><form className="surface-panel account-card" onSubmit={submit}><div className="account-banner"><span className="account-avatar">{profile.name.slice(0, 1).toUpperCase()}</span><div><p className="eyebrow">AQUARIUM KEEPER · LEVEL {profile.level}</p><h2>{profile.name}</h2><span>Since {new Date(profile.createdAt).toLocaleDateString("ja-JP", { year: "numeric", month: "long" })}</span></div></div><div className="editor-grid"><label className="field">表示名<input value={name} onChange={(e) => { setName(e.target.value); setSaved(false); }} maxLength={40} required/></label><label className="field">メールアドレス<input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setSaved(false); }} required/></label></div><div className="account-demo-note"><b>デモアカウント</b><span>認証サービスは設定されていません。メールアドレスとパスワードは外部に送信されません。</span></div><div className="form-footer"><Button type="button" onClick={onLogout}>ログアウト</Button><Button type="button" onClick={onTitle}>タイトル画面へ戻る</Button><span/>{saved && <small className="saved-label">保存しました</small>}<Button variant="primary" type="submit">変更を保存</Button></div></form></>;
}
