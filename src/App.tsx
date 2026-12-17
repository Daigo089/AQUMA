import { analyzeRecordPhoto, answerPhotoChat, answerWithBrowserAi, modelDownloadStatus } from "./browserAi";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { answerTankOverview, buildTankChatContext } from "./tankChatContext";
import { careTaskLabels, careTasks, createSampleData, kindLabels } from "./data";
import { loadChatHistory, loadChatMemories, loadChatThreadSettings, loadData, loadLastTankId, loadProfile, saveChatHistory, saveChatMemories, saveChatThreadSettings, saveData, saveLastTankId, saveProfile, type ChatThreadSettings } from "./storage";
import type { AppData, AquariumRecord, CalendarPlan, CalendarRepeatFrequency, CareTask, ChatMessage, RecordKind, ScreenId, Tank, TankWaterType } from "./types";
import { livestockTemperatureRange, splitLivestockNames } from "./livestockTemperature";
import { createRecordsExcel } from "./recordExport";
import { tankIconOptions, tankIcons, type TankIconId } from "./tankIcons";
import arowanaIcon from "./arowana-icon.webp";
import clownfishIcon from "./clownfish-icon.webp";
import logoImage from "../AQUMALOGO.png";

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
}

const tankNameCollator = new Intl.Collator("ja", { sensitivity: "base" });
const lastVisitKey = "aquma-last-visit-v1";
const onboardingStartedKey = "aquma-onboarding-started-v1";
const mobileSignedOutKey = "aquma-mobile-signed-out-v1";
const threeDaysMs = 3 * 24 * 60 * 60 * 1000;

const screenNames: Record<ScreenId, string> = {
  "F-1": "起動画面", "F-2": "初回の水槽登録案内",
  "F-7": "水槽登録・編集画面", "F-8": "水槽ホーム画面", "F-9": "記録一覧画面", "F-10": "記録追加・編集画面",
  "F-11": "記録詳細画面", "F-12": "AIチャット画面", "F-13": "データグラフ画面", "F-14": "AI分析結果・対応記録画面", "F-16": "プロフィール画面", "F-17": "カレンダー", "F-18": "水槽詳細画面", "F-19": "水槽管理", "F-20": "月別の記録",
};

const pageLinks: { screen: ScreenId; label: string; icon: string }[] = [
  { screen: "F-8", label: "ホーム", icon: "◫" },
  { screen: "F-17", label: "記録カレンダー", icon: "▦" },
  { screen: "F-12", label: "チャット", icon: "☷" },
  { screen: "F-13", label: "グラフ", icon: "⌁" },
];
const desktopNavigation = [
  { screen: "F-12", label: "チャット", icon: "M4 5h16v11H9l-5 4V5Zm4 4h8m-8 3h5" },
  { screen: "F-19", label: "水槽管理", icon: "M3 5h18v14H3zM3 10c3-2 5 2 9 0s6 2 9 0m-13 5h1m6 0h1" },
  { screen: "F-17", label: "カレンダー", icon: "M4 5h16v15H4zM8 3v4m8-4v4M4 9h16m-12 4h1m3 0h1m3 0h1" },
] as const;

type DesktopTheme = "light" | "dark";
const desktopThemeKey = "aquma-desktop-theme";

function loadDesktopTheme(): DesktopTheme {
  try {
    return localStorage.getItem(desktopThemeKey) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

// Keep this query aligned with the desktop media queries in the stylesheets.
const desktopScreenQuery = "(min-width: 761px), (hover: hover) and (pointer: fine)";
const desktopMainScreen = "F-12";

function isDesktopLayout() {
  return window.matchMedia(desktopScreenQuery).matches;
}

function subscribeToDesktopLayout(callback: () => void) {
  const layout = window.matchMedia(desktopScreenQuery);
  layout.addEventListener("change", callback);
  return () => layout.removeEventListener("change", callback);
}

function isMobileOnlyPage(screen: ScreenId) {
  return screen === "F-8" || screen === "F-13";
}

function isDesktopOnlyPage(screen: ScreenId) {
  return screen === "F-18" || screen === "F-19" || screen === "F-20";
}

function availableScreen(screen: ScreenId): ScreenId {
  const desktop = isDesktopLayout();
  if (desktop && isMobileOnlyPage(screen)) return desktopMainScreen;
  return !desktop && isDesktopOnlyPage(screen) ? "F-8" : screen;
}

const minChatHistoryWidth = 15;
const chatThreadPrefix = (tankId: string) => `thread:${encodeURIComponent(tankId)}:`;

const shortDate = (value: string) => new Date(value).toLocaleDateString("ja-JP", { month: "short", day: "numeric" });
const dateTime = (value: string) => new Date(value).toLocaleString("ja-JP", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const dateInput = (value?: string) => {
  const date = value ? new Date(value) : new Date();
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
};
function waterChangeDueDate(tank: Tank, lastWaterChange?: AquariumRecord): string | undefined {
  if (tank.nextWaterChangeDate) return tank.nextWaterChangeDate;
  if (!lastWaterChange || tank.dismissedWaterChangeRecord === `${lastWaterChange.id}:${lastWaterChange.date}`) return undefined;
  const dueDate = new Date(lastWaterChange.date);
  dueDate.setDate(dueDate.getDate() + 7);
  return dateInput(dueDate.toISOString()).slice(0, 10);
}

function tankRegistrationDate(tank?: Tank) {
  const value = tank?.createdAt ?? "";
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return undefined;
  date.setHours(0, 0, 0, 0);
  return date;
}
const uid = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function imageToData(file: File, maxEdge = 1200): Promise<string> {
  if (file.size > 8 * 1024 * 1024) throw new Error("画像は8MB以下を選択してください。");
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    return snapshotToData(image, image.naturalWidth, image.naturalHeight, maxEdge);
  } finally { URL.revokeObjectURL(source); }
}

function snapshotToData(source: CanvasImageSource, width: number, height: number, maxEdge = 1200) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("画像を読み込めませんでした。");
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", .78);
}

function Icon({ children }: { children: ReactNode }) { return <span className="icon" aria-hidden="true">{children}</span>; }
function SidebarMenuIcon({ path }: { path: string }) {
  return <svg className="sidebar-menu-icon" width="16" height="16" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path}/>
  </svg>;
}
function Brand({ compact = false }: { compact?: boolean }) { return <span className={`brand ${compact ? "brand-compact" : ""}`}><span className="brand-image" style={{ backgroundImage: `url(${logoImage})` }} aria-hidden="true"/><b>AQUMA</b></span>; }
function Button({ children, variant = "secondary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  return <button className={`button button-${variant} ${className}`} {...props}>{children}</button>;
}
function PageHeading({ eyebrow, title, description, action }: { eyebrow?: string; title?: string; description?: string; action?: ReactNode }) {
  return <div className="page-heading"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}{title && <h1>{title}</h1>}{description && <p className="page-description">{description}</p>}</div>{action}</div>;
}
function tankWaterType(tank: Pick<Tank, "waterType">): TankWaterType {
  return tank.waterType ?? "freshwater";
}

function TankIcon({ tank, className = "" }: { tank: Pick<Tank, "icon" | "iconPhoto" | "style" | "waterType">; className?: string }) {
  if (tank.iconPhoto) return <img className={`${className} tank-icon-photo`} src={tank.iconPhoto} alt=""/>;
  const option = tank.icon ? tankIcons.get(tank.icon) : undefined;
  if (option && "position" in option) {
    return <span aria-hidden="true" className={`${className} tank-icon-illustration`} style={{ backgroundPosition: option.position }}/>;
  }
  if (option && "symbol" in option) {
    return <span aria-hidden="true" className={`${className} tank-icon-symbol`}>{option.symbol}</span>;
  }
  const image = tankWaterType(tank) === "saltwater" ? clownfishIcon : arowanaIcon;
  return <img className={`${className} tank-icon-photo tank-icon-default`} src={image} alt=""/>;
}

function TankArt({ tank, className = "" }: { tank: Tank; className?: string }) {
  return <div className={`tank-art art-${tank.style} ${tank.photo ? "has-photo" : ""} ${className}`} style={tank.photo ? { backgroundImage: `url(${tank.photo})` } : undefined} aria-label={`${tank.name}の水槽写真エリア`} role="img"><span className="art-glow"/><span className="art-plant plant-one"/><span className="art-plant plant-two"/><span className="art-fish"/><span className="art-caption">{tank.photo ? "" : "AQUARIUM PHOTO"}</span></div>;
}

function TankSelectionThumbnail({ tank }: { tank: Tank }) {
  if (tank.photo) return <img className="tank-sidebar-thumb tank-icon-photo" src={tank.photo} alt=""/>;
  return <TankIcon tank={{ waterType: tank.waterType, style: tank.style }} className="tank-sidebar-thumb"/>;
}

export default function App() {
  const [data, setData] = useState<AppData>(() => loadData());
  const [desktopTheme, setDesktopTheme] = useState(loadDesktopTheme);
  const desktop = useSyncExternalStore(subscribeToDesktopLayout, isDesktopLayout);
  const [profileRegistered, setProfileRegistered] = useState(() => Boolean(loadProfile()));
  const needsProfileRegistration = !desktop && !data.tanks.length && !profileRegistered;
  const tankChooser = useRef<HTMLDialogElement>(null);
  const desktopNotices = useRef<HTMLDialogElement>(null);
  const tankChooserList = useRef<HTMLDivElement>(null);
  const [mobileSignedOut, setMobileSignedOut] = useState(() => {
    try { return localStorage.getItem(mobileSignedOutKey) === "1"; }
    catch { return false; }
  });
  const [screen, setScreen] = useState<ScreenId>(() => {
    if (!desktop && mobileSignedOut) return "F-1";
    if (data.tanks.length) return availableScreen("F-8");
    if (!desktop) return "F-2";
    try {
      return localStorage.getItem(onboardingStartedKey) ? "F-2" : "F-1";
    } catch {
      return "F-1";
    }
  });
  const isTankHome = screen === "F-8";
  const isOnboarding = screen === "F-2" || (screen === "F-7" && data.tanks.length === 0);
  const [history, setHistory] = useState<ScreenId[]>([]);
  const [tankId, setTankId] = useState(() => {
    const lastTankId = loadLastTankId();
    return data.tanks.find(({ id }) => id === lastTankId)?.id ?? data.tanks[0]?.id ?? "";
  });
  const [recordId, setRecordId] = useState("");
  const [editTankId, setEditTankId] = useState("");
  const [editRecordId, setEditRecordId] = useState("");
  const recordPhotoInput = useRef<HTMLInputElement>(null);
  const recordPhotoFile = useRef<File | undefined>(undefined);
  const [newRecordKind, setNewRecordKind] = useState<RecordKind>("observation");
  useEffect(() => {
    if (screen !== "F-10") recordPhotoFile.current = undefined;
  }, [screen]);
  const [toast, setToast] = useState("");
  const [notifications, setNotifications] = useState<string[]>([]);
  const [showReturnGreeting, setShowReturnGreeting] = useState(false);
  const [today, setToday] = useState(() => dateInput().slice(0, 10));
  const [remindersEnabled, setRemindersEnabled] = useState(() => {
    try { return localStorage.getItem("aquma-notifications-v1") !== "off"; }
    catch { return true; }
  });
  const [chatStatus, setChatStatus] = useState("");
  const [chatError, setChatError] = useState<{ key: string; message: string }>();
  const [chatThreadKey, setChatThreadKey] = useState("");
  const [mobileChatHistoryOpen, setMobileChatHistoryOpen] = useState(false);
  const [chatHistoryWidth, setChatHistoryWidth] = useState(minChatHistoryWidth);
  const [pendingChatKey, setPendingChatKey] = useState("");
  const chatInFlight = useRef(false);
  const [chatHistory, setChatHistory] = useState<Record<string, ChatMessage[]>>(() => loadChatHistory());
  const [chatThreadSettings, setChatThreadSettings] = useState(loadChatThreadSettings);
  const [chatMemories, setChatMemories] = useState<Record<string, string>>(() => loadChatMemories());
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [historyMonth, setHistoryMonth] = useState(() => new Date());
  const [calendarMonth, setCalendarMonth] = useState(calendarDate);
  const [calendarTank, setCalendarTank] = useState("");

  useEffect(() => {
    saveData(data);
  }, [data]);
  useEffect(() => {
    function recordVisit() {
      if (document.visibilityState !== "visible") return;
      try {
        const now = Date.now();
        const lastVisit = Number(localStorage.getItem(lastVisitKey));
        localStorage.setItem(lastVisitKey, String(now));
        if (lastVisit > 0 && now - lastVisit >= threeDaysMs) setShowReturnGreeting(true);
      } catch (error) {
        console.warn("AQUMA last visit could not be recorded", error);
      }
    }
    recordVisit();
    document.addEventListener("visibilitychange", recordVisit);
    return () => document.removeEventListener("visibilitychange", recordVisit);
  }, []);
  useEffect(() => {
    if (!isTankHome) return;
    const refreshDate = () => setToday(dateInput().slice(0, 10));
    refreshDate();
    const timer = window.setInterval(refreshDate, 60_000);
    window.addEventListener("focus", refreshDate);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshDate);
    };
  }, [isTankHome]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const sortedTanks = useMemo(() => [...data.tanks].sort((a, b) =>
    tankNameCollator.compare(a.nameReading?.trim() || a.name, b.nameReading?.trim() || b.name)
    || tankNameCollator.compare(a.name, b.name)
  ), [data.tanks]);
  const tank = data.tanks.find((item) => item.id === tankId) ?? data.tanks[0];
  const calendarTankId = data.tanks.find(({ id }) => id === calendarTank)?.id ?? tank?.id;
  const sidebarTankId = screen === "F-17" ? calendarTankId
    : screen === "F-7" ? editTankId
    : tank?.id;
  const lastTankId = tank?.id;
  useEffect(() => {
    saveLastTankId(lastTankId);
  }, [lastTankId]);
  const records = useMemo(() => data.records.filter((item) => item.tankId === tank?.id && !item.archived).sort((a, b) => b.date.localeCompare(a.date)), [data.records, tank?.id]);
  const allRecords = useMemo(() => [...data.records].filter((record) => !record.archived).sort((a, b) => b.date.localeCompare(a.date)), [data.records]);

  const lastWaterChanges = useMemo(() => {
    const latest = new Map<string, AquariumRecord>();
    for (const record of allRecords) {
      if (record.kind !== "water") continue;
      const timestamp = new Date(record.date).getTime();
      if (!Number.isFinite(timestamp)) continue;
      const previous = latest.get(record.tankId);
      if (!previous || timestamp > new Date(previous.date).getTime()) latest.set(record.tankId, record);
    }
    return latest;
  }, [allRecords]);
  const waterChangeSchedule = sortedTanks.map((item) => ({
    id: item.id,
    name: item.name,
    nextWaterChangeDate: waterChangeDueDate(item, lastWaterChanges.get(item.id)),
  }));

  useEffect(() => {
    const desktop = window.matchMedia(desktopScreenQuery);
    function closeDesktopDialogsOnMobile() {
      if (desktop.matches) return;
      tankChooser.current?.close();
      desktopNotices.current?.close();
    }
    desktop.addEventListener("change", closeDesktopDialogsOnMobile);
    return () => desktop.removeEventListener("change", closeDesktopDialogsOnMobile);
  }, []);

  useEffect(() => {
    if (!isMobileOnlyPage(screen) && !isDesktopOnlyPage(screen)) return;
    const desktop = window.matchMedia(desktopScreenQuery);
    function updateScreenForWidth() {
      const next = availableScreen(screen);
      if (next !== screen) {
        setScreen(next);
        setHistory((current) => current.filter((item) => availableScreen(item) === item));
      }
    }
    updateScreenForWidth();
    desktop.addEventListener("change", updateScreenForWidth);
    return () => desktop.removeEventListener("change", updateScreenForWidth);
  }, [screen]);

  function navigate(next: ScreenId, replace = false) {
    setHistory((items) => replace ? items : [...items, screen]);
    setScreen(availableScreen(next));
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  }
  function back(fallback: ScreenId = "F-8") {
    const prev = history[history.length - 1];
    if (prev) setHistory((items) => items.slice(0, -1));
    setScreen(availableScreen(prev ?? fallback));
  }
  function changeDesktopTheme(theme: DesktopTheme) {
    setDesktopTheme(theme);
    try {
      localStorage.setItem(desktopThemeKey, theme);
    } catch {
      notify("配色の設定を保存できませんでした。");
    }
  }
  function notify(message: string) {
    setToast(message);
    setNotifications((items) => [message, ...items].slice(0, 5));
  }
  function patchData(update: (current: AppData) => AppData) { setData((current) => update(current)); }
  function toggleReminders(enabled: boolean) {
    try {
      localStorage.setItem("aquma-notifications-v1", enabled ? "on" : "off");
      setRemindersEnabled(enabled);
    } catch {
      setToast("お知らせの設定を保存できませんでした。");
    }
  }
  function setWaterChangeSchedule(tankId: string, date?: string) {
    patchData((current) => ({
      ...current,
      tanks: current.tanks.map((item) => item.id === tankId
        ? { ...item, nextWaterChangeDate: date }
        : item),
    }));
    setToast(date ? "水換え予定を登録しました" : "手動の水換え予定を解除しました");
  }
  function completeWaterChange(tankId: string) {
    const lastWaterChange = lastWaterChanges.get(tankId);
    patchData((current) => ({
      ...current,
      tanks: current.tanks.map((item) => item.id === tankId ? {
        ...item,
        nextWaterChangeDate: undefined,
        dismissedWaterChangeRecord: lastWaterChange ? `${lastWaterChange.id}:${lastWaterChange.date}` : undefined,
      } : item),
    }));
  }
  function updateProfile(name: string, email: string, registering = false): boolean {
    const profile = { ...data.user, name, email, createdAt: registering ? new Date().toISOString() : data.user.createdAt };
    if (!saveProfile(profile)) {
      notify("プロフィールを保存できませんでした。ブラウザーの保存設定や空き容量を確認してください。");
      return false;
    }
    patchData((current) => ({ ...current, user: profile }));
    setProfileRegistered(true);
    setToast("プロフィールを保存しました");
    return true;
  }
  function logOutMobile() {
    try { localStorage.setItem(mobileSignedOutKey, "1"); } catch { /* Keep the current session signed out. */ }
    setMobileSignedOut(true);
    setHistory([]);
    setToast("");
    setScreen("F-1");
  }
  function startTankForm(id = "") { setEditTankId(id); navigate("F-7"); }
  function startRecordForm(id = "", kind: RecordKind = "observation", file?: File) {
    recordPhotoFile.current = file;
    setEditRecordId(id);
    setNewRecordKind(kind);
    navigate("F-10");
  }
  function openCalendar(id: string) {
    setTankId(id);
    showTankCalendar(id);
    navigate("F-17");
  }
  function showTankCalendar(id: string) {
    setCalendarTank(id);
    const selectedTank = data.tanks.find((item) => item.id === id);
    const startDate = new Date(`${selectedTank?.startedAt ?? ""}T00:00:00`);
    const registeredDate = tankRegistrationDate(selectedTank);
    const initialDate = Number.isNaN(startDate.getTime()) ? registeredDate ?? new Date() : startDate;
    showCalendarMonth(registeredDate && initialDate < registeredDate ? registeredDate : initialDate);
  }
  function showCalendarMonth(date: Date) {
    setCalendarMonth(date);
    setCalendarDate(date);
  }
  function viewRecord(id: string) {
    const record = allRecords.find((item) => item.id === id);
    if (record && data.tanks.some((item) => item.id === record.tankId)) setTankId(record.tankId);
    setRecordId(id);
    navigate("F-11");
  }
  function openPage(next: ScreenId) {
    if (next === screen) return;
    if (next === "F-17") openCalendar(tank?.id ?? "");
    else if (next === "F-12" && tank) openTankChat(tank.id);
    else navigate(next);
  }
  function switchTank(id: string) {
    if (screen === "F-12") {
      if (id !== tank?.id) openTankChat(id);
      return;
    }

    setTankId(id);
    if (screen === "F-17") {
      if (id !== calendarTankId) showTankCalendar(id);
    } else if (screen === "F-7") setEditTankId(id);
    else if ((screen === "F-11" || (screen === "F-10" && editRecordId)) && id !== tank?.id) {
      showTankCalendar(id);
      navigate("F-17", true);
    } else if (screen === "F-16") {
      navigate("F-8");
    }
  }
  function addRecord(record: AquariumRecord) {
    patchData((current) => ({ ...current, records: [record, ...current.records] }));
    notify("記録を保存しました");
  }
  function addQuickRecord(tankId: string, kind: RecordKind, detail = "") {
    const timestamp = new Date().toISOString();
    const id = uid("record");
    addRecord({ id, tankId, kind, title: kindLabels[kind], detail, date: timestamp, createdAt: timestamp, updatedAt: timestamp });
    return id;
  }
  function addCareRecords(tankId: string, tasks: CareTask[]) {
    if (!tasks.length) return;
    const timestamp = new Date().toISOString();
    const entries = tasks.map((careTask): AquariumRecord => ({
      id: uid("record"), tankId, kind: "care", careTask, title: careTaskLabels[careTask], detail: "",
      date: timestamp, createdAt: timestamp, updatedAt: timestamp,
    }));
    patchData((current) => ({ ...current, records: [...entries, ...current.records] }));
    notify(`メンテナンスの記録を${entries.length}件保存しました`);
    return entries[0].id;
  }
  function undoMaintenance(id: string) {
    const updatedAt = new Date().toISOString();
    patchData(current => ({ ...current, records: current.records.map(record =>
      record.id === id && record.tankId === tank?.id ? { ...record, archived: true, updatedAt } : record
    ) }));
    notify("記録を取り消しました");
  }
  function updateRecord(record: AquariumRecord) {
    patchData((current) => ({ ...current, records: current.records.map((item) => item.id === record.id ? { ...record, updatedAt: new Date().toISOString() } : item) }));
    notify("記録を更新しました");
  }
  function deleteRecord(id: string) {
    if (!window.confirm("この記録を削除しますか？記録履歴から非表示になります。")) return;
    patchData((current) => ({ ...current, records: current.records.map((item) => item.id === id ? { ...item, archived: true, updatedAt: new Date().toISOString() } : item) }));
    notify("記録を削除しました");
    back("F-17");
  }
  function saveCalendarPlan(tankId: string, date: string, plan: CalendarPlan) {
    patchData((current) => ({
      ...current,
      tanks: current.tanks.map((item) => item.id === tankId
        ? { ...item, calendarPlans: { ...item.calendarPlans, [date]: plan } }
        : item),
    }));
    notify("予定を保存しました");
  }
  function saveTank(nextTank: Tank) {
    patchData((current) => ({ ...current, tanks: current.tanks.some((item) => item.id === nextTank.id) ? current.tanks.map((item) => item.id === nextTank.id ? nextTank : item) : [...current.tanks, nextTank] }));
    setTankId(nextTank.id);
    notify("水槽を保存しました");
    const previous = history.at(-1);
    setScreen(availableScreen(previous === "F-18" || previous === "F-19" ? previous : "F-8"));
    setHistory((items) => items.slice(0, -1));
  }
  function removeTank(id: string) {
    const target = data.tanks.find((item) => item.id === id);
    if (!target || !window.confirm(`「${target.name}」を削除しますか？関連する記録は履歴として保持されます。`)) return;
    patchData((current) => ({ ...current, tanks: current.tanks.filter((item) => item.id !== id) }));
    const nextTankId = data.tanks.find((item) => item.id !== id)?.id ?? "";
    setTankId(nextTankId);
    notify("水槽を削除しました");
    setScreen(availableScreen("F-8"));
    setHistory((items) => items.slice(0, -1));
  }
  function startChatThread(id: string) {
    setChatThreadKey(chatThreadPrefix(id) + uid("chat"));
  }
  function startNewChat() {
    if (!tank) return;
    startChatThread(tank.id);
    setMobileChatHistoryOpen(false);
    if (screen !== "F-12") navigate("F-12");
  }
  function openTankChat(id: string) {
    setTankId(id);
    const prefix = chatThreadPrefix(id);
    const lastThread = Object.keys(chatHistory).reverse().find((key) => key.startsWith(prefix) && chatHistory[key].length);
    if (lastThread) setChatThreadKey(lastThread);
    else startChatThread(id);
    if (screen !== "F-12") navigate("F-12");
  }
  function chatFeedback(key: string) {
    return {
      chatStatus: pendingChatKey === key ? chatStatus : chatStatus ? "別のチャットで回答を作成中です…" : "",
      chatError: chatError?.key === key ? chatError.message : "",
    };
  }
  async function sendChat(text: string, conversationKey = tank?.id ?? "", photo?: string) {
    if (!tank || chatInFlight.current) return;
    chatInFlight.current = true;
    setChatError(undefined);
    setPendingChatKey(conversationKey);
    setChatStatus("AI相談を準備しています…");
    const userMessage: ChatMessage = { id: uid("chat"), role: "user", text: photo ? `［画像を添付］\n${text}` : text, photo, createdAt: new Date().toISOString() };
    const messages = [...(chatHistory[conversationKey] ?? []), userMessage];
    const pendingHistory = { ...chatHistory, [conversationKey]: messages };
    setChatHistory(pendingHistory);
    if (!saveChatHistory(pendingHistory) && photo) notify("添付画像を保存できませんでした。ブラウザーの空き容量を確認してください。");
    try {
      const waterChangeDate = waterChangeSchedule.find(({ id }) => id === tank.id)?.nextWaterChangeDate;
      const overview = !photo ? answerTankOverview(text, tank, waterChangeDate) : undefined;
      const context = overview ? "" : buildTankChatContext({
        tank,
        records,
        waterChangeDate,
        memory: chatMemories[tank.id],
        previousChats: Object.entries(chatHistory)
          .filter(([key]) => key !== conversationKey && (key === tank.id || key.startsWith(chatThreadPrefix(tank.id))))
          .flatMap(([, entries]) => entries)
          .sort((first, second) => second.createdAt.localeCompare(first.createdAt)),
        question: text,
      });
      let answer: string;
      if (overview) {
        answer = overview;
      } else if (photo) {
        answer = await answerPhotoChat(photo, text, context, setChatStatus);
      } else if (useOllama) {
        const response = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: text,
            previousMessages: messages.slice(-5, -1).map(({ role, text }) => ({ role, content: text.slice(0, 360) })),
            context,
          }),
        });
        const payload = await response.json() as { text?: string; error?: string };
        if (!response.ok || !payload.text) throw new Error(payload.error || "Ollamaから回答を受け取れませんでした。");
        answer = payload.text;
      } else {
        answer = await answerWithBrowserAi(context, messages, setChatStatus);
      }
      const assistantMessage: ChatMessage = { id: uid("chat"), role: "assistant", text: answer, createdAt: new Date().toISOString() };
      const nextHistory = { ...pendingHistory, [conversationKey]: [...messages, assistantMessage] };
      setChatHistory(nextHistory);
      if (!saveChatHistory(nextHistory)) notify("会話を保存できませんでした。ブラウザーの空き容量を確認してください。");
    } catch (error) {
      console.warn("AQUMA chat request failed", error);
      setChatError({ key: conversationKey, message: error instanceof Error ? error.message : "回答を作成できませんでした。もう一度お試しください。" });
    } finally {
      chatInFlight.current = false;
      setChatStatus("");
    }
  }
  function deleteChatThread(key: string, title: string) {
    if (chatInFlight.current || !window.confirm(`「${title}」を本当に削除しますか？`)) return;
    const nextHistory = { ...chatHistory };
    delete nextHistory[key];
    if (!saveChatHistory(nextHistory)) {
      notify("チャットを削除できませんでした。");
      return;
    }
    setChatHistory(nextHistory);
    if (activeChatKey === key) {
      setChatThreadKey("");
      setChatError(undefined);
    }
    if (chatThreadSettings[key]) {
      const nextSettings = { ...chatThreadSettings };
      delete nextSettings[key];
      if (saveChatThreadSettings(nextSettings)) setChatThreadSettings(nextSettings);
    }
    notify("チャットを削除しました");
  }

  function updateChatThreadSettings(key: string, changes: ChatThreadSettings) {
    const next = { ...chatThreadSettings, [key]: { ...chatThreadSettings[key], ...changes } };
    if (saveChatThreadSettings(next)) {
      setChatThreadSettings(next);
    } else {
      notify("チャット履歴の設定を保存できませんでした。");
    }
  }
  function updateChatMemory(id: string, note: string) {
    const next = { ...chatMemories, [id]: note };
    if (saveChatMemories(next)) {
      setChatMemories(next);
      notify("水槽メモを保存しました");
    } else {
      notify("水槽メモを保存できませんでした。ブラウザーの空き容量を確認してください。");
    }
  }

  if (screen === "F-1") return <div className="app-frame is-onboarding" data-desktop-theme={desktopTheme}>
    <Splash signedOut={!desktop && mobileSignedOut} onContinue={() => {
      try {
        localStorage.setItem(onboardingStartedKey, "1");
        if (!desktop) localStorage.removeItem(mobileSignedOutKey);
      } catch { /* Continue in this session. */ }
      if (!desktop) setMobileSignedOut(false);
      navigate(data.tanks.length ? "F-8" : "F-2", true);
    }}/>
  </div>;

  const chatPrefix = tank ? chatThreadPrefix(tank.id) : "";
  const chatThreads = tank ? Object.entries(chatHistory)
    .filter(([key, messages]) => (key === tank.id || key.startsWith(chatPrefix)) && messages.length)
    .reverse()
    .map(([key, messages]) => ({
      key,
      title: chatThreadSettings[key]?.title ?? messages[0].text,
      pinned: chatThreadSettings[key]?.pinned === true,
    })) : [];
  const activeChatKey = !tank ? "" : chatThreadKey === tank.id || chatThreadKey.startsWith(chatPrefix)
    ? chatThreadKey
    : chatThreads[0]?.key ?? chatPrefix + "default";
  const activeChatTitle = chatThreads.find(({ key }) => key === activeChatKey)?.title ?? "新しいチャット";


  const tomorrowDate = new Date(`${today}T12:00:00`);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = dateInput(tomorrowDate.toISOString()).slice(0, 10);
  const waterChangeReminders = remindersEnabled ? waterChangeSchedule.filter(
    ({ nextWaterChangeDate }) => nextWaterChangeDate && nextWaterChangeDate <= tomorrow,
  ) : [];
  const planReminders = data.tanks.flatMap((item) => Object.entries(item.calendarPlans ?? {}).flatMap(([start, plan]) =>
    typeof plan !== "string" && plan.notify && calendarPlanOccursOn(plan, start, today)
      ? [{ key: `${item.id}:${start}`, tankName: item.name, title: plan.title }]
      : []));
  const baseNoticeCount = Number(Boolean(data.showWelcomeNotice)) + Number(showReturnGreeting) + waterChangeReminders.length + notifications.length;
  const noticeCount = baseNoticeCount + planReminders.length;
  const noticeBell = <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/>
    <path d="M10 21h4"/>
  </svg>;
  const profileButton = <button className="avatar top-avatar" onClick={() => openPage("F-16")} aria-label="プロフィール" aria-current={screen === "F-16" ? "page" : undefined}>{data.user.name.slice(0, 1).toUpperCase()}</button>;
  const renderNoticePanel = (showHeading = true) => <section className="home-notifications" aria-label="通知">
    {showHeading && <h2>通知</h2>}
    {data.showWelcomeNotice && <div className="welcome-notice">
      <strong>毎日の管理は、まず「よく見る」ことから。</strong>
      <p>魚の泳ぎ方や食べ方など、気づいた変化があれば記録しましょう。水質測定や水換えは、必要なときに行った内容を残せば十分です。</p>
      <Button onClick={() => patchData((current) => ({ ...current, showWelcomeNotice: false }))}>確認しました</Button>
    </div>}
    {showReturnGreeting && <p className="return-greeting">おかえりなさい、{data.user.name}。</p>}
    {waterChangeReminders.length > 0 && <ul className="water-change-reminders">
      {waterChangeReminders.map(({ id, name, nextWaterChangeDate }) => <li key={id}>
        <p>「{name}」の{nextWaterChangeDate === tomorrow ? "水換えは明日がおすすめです。" :
          nextWaterChangeDate === today ? "水換えは今日の予定です。" : "水換えの予定日が過ぎています。"}</p>
        <Button onClick={() => completeWaterChange(id)} aria-label={`「${name}」の水換え予定を完了`}>完了</Button>
      </li>)}
    </ul>}
    {notifications.length > 0 && <ul>{notifications.map((message, index) => <li key={index}>{message}</li>)}</ul>}
    {!showHeading && planReminders.length > 0 && <ul>
      {planReminders.map(({ key, tankName, title }) => <li key={key}>今日の予定「{title}」（{tankName}）</li>)}
    </ul>}
    {(showHeading ? baseNoticeCount : noticeCount) === 0 && (showHeading ? <p>現在、通知はありません。</p> : <p className="desktop-notice-empty">通知なし</p>)}
  </section>;

  const tankNavigation = <nav className="tank-sidebar-list" aria-label="水槽一覧" onClick={(event) => {
    if (event.target instanceof Element && event.target.closest("button")) event.currentTarget.closest("details")?.removeAttribute("open");
  }}>
    {sortedTanks.map((item) => <button key={item.id} className={`tank-sidebar-item ${sidebarTankId === item.id ? "is-selected" : ""}`} onClick={() => switchTank(item.id)} aria-current={sidebarTankId === item.id ? "true" : undefined}><TankIcon tank={item} className="tank-sidebar-thumb"/><span className="tank-sidebar-copy"><b>{item.name}</b><small>{item.volume ? `約${item.volume} L` : "水槽情報を見る"}</small></span><i aria-hidden="true">›</i></button>)}
    {!data.tanks.length && <p className="tank-sidebar-empty">登録した水槽がここに表示されます。</p>}
    <button className="tank-sidebar-add" onClick={() => startTankForm()}>＋ 水槽を追加</button>
  </nav>;

  const isChatScreen = screen === "F-12";
  const sidebarTank = data.tanks.find(({ id }) => id === sidebarTankId);
  const desktopSidebarNavigation = <div className="desktop-sidebar-navigation">
    <img className="desktop-sidebar-logo" src={logoImage} alt="AQUMA"/>
    <Button type="button" className="desktop-tank-chooser-trigger" aria-haspopup="dialog"
      onClick={() => {
        tankChooser.current?.showModal();
        tankChooserList.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
      }}>
      {sidebarTank && <TankSelectionThumbnail tank={sidebarTank}/>}
      <span>{sidebarTank?.name ?? "水槽を選択"}</span><span aria-hidden="true">⌄</span>
    </Button>
    <nav className="desktop-section-nav" aria-label="ページ移動">
      {desktopNavigation.map(({ screen: target, label, icon }) => <button key={target} type="button" className="sidebar-icon-item"
        aria-current={screen === target ? "page" : undefined}
        onClick={() => {
          if (target === screen) return;
          if (target === "F-12") navigate(target);
          else openPage(target);
        }}><SidebarMenuIcon path={icon}/><span>{label}</span></button>)}
      <input ref={recordPhotoInput} type="file" accept="image/*" hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!file || !sidebarTank) return;
          setTankId(sidebarTank.id);
          startRecordForm("", "observation", file);
        }}/>
      <button type="button" className="sidebar-icon-item" disabled={!sidebarTank || screen === "F-10"}
        onClick={() => recordPhotoInput.current?.click()}><SidebarMenuIcon path="M3 7h4l2-3h6l2 3h4v13H3zM15 13a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/><span>写真から記録</span></button>
      <button type="button" className="sidebar-icon-item" disabled={!sidebarTank}
        aria-current={screen === "F-18" ? "page" : undefined}
        onClick={() => {
          if (!sidebarTank) return;
          setTankId(sidebarTank.id);
          openPage("F-18");
        }}><SidebarMenuIcon path="M4 4h16v16H4zM8 8h8m-8 4h8m-8 4h5"/><span>水槽詳細</span></button>
    </nav>
  </div>;

  function renderDesktopSidebarContext() {
    switch (screen) {
      case "F-19":
        return desktop && sidebarTank && <section className="desktop-sidebar-context" aria-label="水槽の操作">
          <Button type="button" className="sidebar-icon-item" onClick={() => startTankForm(sidebarTank.id)}><SidebarMenuIcon path="m4 16 12-12 4 4L8 20H4v-4ZM14 6l4 4"/><span>水槽情報を編集</span></Button>
          <Button type="button" className="sidebar-icon-item" onClick={() => {
            setHistoryMonth(new Date());
            navigate("F-20");
          }}><SidebarMenuIcon path="M4 5h16v15H4zM8 3v4m8-4v4M4 9h16m-12 4h8m-8 3h5"/><span>月別の記録を見る</span></Button>
        </section>;
      default:
        return null;
    }
  }

  const desktopAccountActions = <div className="desktop-account-actions" role="group" aria-label="プロフィールと通知">
    <button type="button" className="desktop-notice-trigger" data-has-notices={noticeCount > 0 || undefined}
      aria-label={noticeCount ? `通知 ${noticeCount}件` : "通知"} aria-haspopup="dialog" aria-controls="desktop-notifications"
      onClick={() => desktopNotices.current?.showModal()}>
      {noticeBell}
    </button>
    {profileButton}
  </div>;

  return <div className={`app-frame ${isOnboarding ? "is-onboarding" : ""} ${screen === "F-10" && !editRecordId ? "is-quick-record" : ""}`} data-desktop-theme={desktopTheme}
    style={{ "--desktop-sidebar-size": `${chatHistoryWidth}vw` } as CSSProperties}>
    {!isOnboarding && tank?.photo && <img className="tank-page-background" src={tank.photo} alt=""/>}
    {!isOnboarding && !isChatScreen && screen !== "F-16" && <aside className="sidebar" aria-label="サイドバー">
      {desktopSidebarNavigation}
      {renderDesktopSidebarContext()}
    </aside>}
    <dialog ref={desktopNotices} id="desktop-notifications" className="surface-panel desktop-notifications-dialog"
      aria-labelledby="desktop-notifications-title"
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="desktop-notifications-content">
        <header className="desktop-notifications-heading">
          <h2 id="desktop-notifications-title">通知</h2>
          <Button type="button" onClick={() => desktopNotices.current?.close()}>閉じる</Button>
        </header>
        {renderNoticePanel(false)}
      </div>
    </dialog>
    <dialog ref={tankChooser} className="surface-panel desktop-tank-chooser" aria-labelledby="tank-chooser-title"
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="tank-chooser-panel">
        <div className="tank-chooser-heading">
          <h2 id="tank-chooser-title">水槽を選択</h2>
          <Button type="button" onClick={() => tankChooser.current?.close()}>閉じる</Button>
        </div>
        {sortedTanks.length ? <div className="tank-chooser-strip">
          <Button type="button" className="tank-chooser-scroll" aria-label="前の水槽へ"
            onClick={() => tankChooserList.current?.scrollBy({ left: -170, behavior: scrollBehavior() })}>‹</Button>
          <div className="tank-chooser-list" ref={tankChooserList} role="group" aria-label="水槽一覧">
            {sortedTanks.map((item) => <button key={item.id} type="button" className="tank-chooser-card"
              aria-pressed={sidebarTankId === item.id} onClick={() => {
                tankChooser.current?.close();
                switchTank(item.id);
              }}>
              <TankSelectionThumbnail tank={item}/>
              <strong>{item.name}</strong>
              {item.volume > 0 && <small>約{item.volume} L</small>}
            </button>)}
          </div>
          <Button type="button" className="tank-chooser-scroll" aria-label="次の水槽へ"
            onClick={() => tankChooserList.current?.scrollBy({ left: 170, behavior: scrollBehavior() })}>›</Button>
        </div> : <p className="muted-copy">登録済みの水槽はありません。</p>}
        <div className="tank-chooser-actions">
          <Button type="button" onClick={() => {
            tankChooser.current?.close();
            startTankForm();
          }}>＋ 水槽を追加</Button>
        </div>
      </div>
    </dialog>
    <div className="workspace">
      {!isOnboarding && <header className="topbar">
        <div className="top-actions">
          <details name="mobile-header-menu" className="mobile-tank-menu">
            <summary>
              <span>{data.tanks.find((item) => item.id === sidebarTankId)?.name ?? "水槽を選択"}</span>
              <span aria-hidden="true">▾</span>
            </summary>
            <div className="mobile-tank-menu-panel">{tankNavigation}</div>
          </details>
          <details key={screen} name="mobile-header-menu" className="mobile-notice-menu">
            <summary aria-label="通知">{noticeBell}</summary>
            <div className="mobile-notice-menu-panel">{renderNoticePanel()}</div>
          </details>
          {profileButton}
        </div>
      </header>}
      {!isOnboarding && !isChatScreen && <div className="desktop-page-actions">{desktopAccountActions}</div>}
      <main className={`main-content ${screen === "F-19" ? "tank-management-screen" : ""} ${isTankHome && tank ? "tank-home-screen" : ""} ${screen === "F-16" ? "account-screen" : ""} ${screen === "F-12" ? "chat-screen" : ""} ${screen === "F-17" ? "calendar-screen" : ""} ${screen === "F-13" ? "graph-screen" : ""}`} key={screen}>
        {(screen === "F-2" || (isTankHome && !tank)) && (needsProfileRegistration
          ? <FirstProfileSetup onSave={(name, email) => updateProfile(name, email, true)}/>
          : <FirstTankSetup onAdd={() => startTankForm()}/>)}
        {screen === "F-7" && <TankForm key={editTankId || "new"} tank={data.tanks.find((item) => item.id === editTankId)} onSave={saveTank} onCancel={() => back()} onDelete={editTankId ? () => removeTank(editTankId) : undefined}/>}
        {screen === "F-8" && tank && <TankHome key={tank.id} tank={tank} messages={chatHistory[tank.id] ?? []} onSendChat={sendChat} {...chatFeedback(tank.id)} onOpenChat={() => openTankChat(tank.id)} onQuickRecord={(kind) => addQuickRecord(tank.id, kind)} onSaveCare={(tasks) => addCareRecords(tank.id, tasks)} lastFilterCleaning={records.find((record) => record.kind === "care" && record.careTask === "filter")?.date} onSaveMemo={(detail) => addQuickRecord(tank.id, "note", detail)} onSaveMeasurement={addRecord} onEdit={() => startTankForm(tank.id)}/>}
        {screen === "F-20" && <>
          <PageHeading title="月別の記録" description={tank?.name ?? ""}
            action={<Button type="button" onClick={() => back("F-19")}>水槽管理に戻る</Button>}/>
          <section className="surface-panel monthly-history">
            <MonthlyHistory records={records} month={historyMonth} setMonth={setHistoryMonth} onOpen={viewRecord}/>
          </section>
        </>}
        {screen === "F-19" && !tank && <PageHeading title="水槽管理" description="登録済みの水槽はありません。"/>}
        {(screen === "F-18" || screen === "F-19") && tank && <TankDetails tank={tank}
          management={screen === "F-19"}
          maintenance={desktop && screen === "F-19" ? <TankMaintenance key={tank.id} records={records} onUndo={undoMaintenance} onRecord={(task) => {
            if (task === "water" || task === "feeding") return addQuickRecord(tank.id, task);
            return addCareRecords(tank.id, [task]);
          }}/> : null}
          nextWaterChangeDate={waterChangeSchedule.find(({ id }) => id === tank.id)?.nextWaterChangeDate}
          onEdit={() => startTankForm(tank.id)}/>}
        {screen === "F-9" && <RecordList records={allRecords} tanks={data.tanks} selectedTank={tank} onAdd={() => startRecordForm()} onOpen={viewRecord} onTank={setTankId} onCalendar={() => openCalendar(tank?.id ?? "")}/>}
        {screen === "F-17" && <div className="calendar-first-tank">{!tank && <FirstTankSetup onAdd={() => startTankForm()}/>}</div>}
        {screen === "F-17" && <RecordCalendar records={allRecords} tanks={data.tanks} selectedDate={calendarDate} onDateChange={setCalendarDate} onSavePlan={saveCalendarPlan} displayedMonth={calendarMonth} onMonthChange={showCalendarMonth} selectedTank={calendarTankId ?? ""} waterChangeDate={waterChangeSchedule.find(({ id }) => id === calendarTankId)?.nextWaterChangeDate} onSetWaterChangeDate={(date) => { if (calendarTankId) setWaterChangeSchedule(calendarTankId, date); }} onAdd={() => startRecordForm()} onOpen={viewRecord} onList={() => openPage("F-9")}/>}
        {screen === "F-10" && <RecordForm key={editRecordId || `new-${newRecordKind}-${tank?.id ?? ""}`} record={data.records.find((item) => item.id === editRecordId)} tanks={data.tanks} preferredTank={(history.at(-1) === "F-17" ? calendarTankId : tank?.id) ?? ""} preferredKind={newRecordKind} initialPhotoFile={recordPhotoFile.current} preferredDate={history.at(-1) === "F-17" ? calendarDate : undefined} onSave={(record) => { if (editRecordId) { updateRecord(record); setRecordId(record.id); setScreen("F-11"); setHistory((items) => items.slice(0, -1)); } else {
          addRecord(record);
          if (history.at(-1) === "F-17") {
            setCalendarTank(record.tankId);
            setTankId(record.tankId);
            const date = new Date(record.date);
            if (dayKey(date) === dayKey(calendarDate)) setCalendarDate(date);
            else showCalendarMonth(date);
            back("F-17");
          } else if (isDesktopLayout()) back("F-12");
        } }} onCancel={() => back("F-17")}/>}
        {screen === "F-11" && <RecordDetail record={data.records.find((item) => item.id === recordId)} tank={data.tanks.find((item) => item.id === data.records.find((entry) => entry.id === recordId)?.tankId)} onBack={() => back("F-9")} onEdit={() => startRecordForm(recordId)} onDelete={() => deleteRecord(recordId)}/>}
        {screen === "F-12" && <>
          <div className="mobile-chat-toolbar">
            <Button aria-expanded={mobileChatHistoryOpen} aria-controls="chat-thread-list" onClick={() => setMobileChatHistoryOpen((open) => !open)}>チャット履歴</Button>
            <Button variant="primary" disabled={!tank} onClick={startNewChat}>＋ 新規チャット</Button>
          </div>
          <section id="chat-thread-list" className={`chat-thread-list ${mobileChatHistoryOpen ? "is-open-on-mobile" : ""}`} aria-labelledby="chat-thread-title">
            {desktopSidebarNavigation}
            <div className="chat-history-heading">
              <h2 id="chat-thread-title">チャット履歴</h2>
              <Button type="button" className="sidebar-page-button desktop-new-chat" aria-label="新しいチャット" title="新しいチャット"
                disabled={!tank} onClick={startNewChat}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
                  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.4-3A7.5 7.5 0 1 1 20 11.5Z"/>
                  <path d="M9 11.5h7m-3.5-3.5v7"/>
                </svg>
              </Button>
            </div>
            <ChatHistoryScroll>
              {chatThreads.length ? <ul>
                {[...chatThreads].sort((first, second) => {
                  if (first.pinned !== second.pinned) return Number(second.pinned) - Number(first.pinned);
                  return desktop && first.pinned ? tankNameCollator.compare(first.title, second.title) : 0;
                }).map(({ key, title, pinned }) => (
                  <ChatThreadRow key={key} title={title} pinned={pinned} selected={key === activeChatKey}
                    photos={(chatHistory[key] ?? []).filter((message) => message.role === "user" && Boolean(message.photo))}
                    deleteDisabled={Boolean(chatStatus)} onDelete={() => deleteChatThread(key, title)}
                    onSelect={() => {
                      setChatThreadKey(key);
                      setMobileChatHistoryOpen(false);
                    }}
                    onRename={(name) => updateChatThreadSettings(key, { title: name })}
                    onPinToggle={() => updateChatThreadSettings(key, { pinned: !pinned })}/>
                ))}
              </ul> : <p>チャット履歴はありません。</p>}
            </ChatHistoryScroll>
          </section>
          <ChatPaneDivider width={chatHistoryWidth} onResize={setChatHistoryWidth}/>
          <AIChat key={activeChatKey} title={activeChatTitle} desktopActions={desktopAccountActions} tank={tank} onAddTank={() => startTankForm()} messages={chatHistory[activeChatKey] ?? []} memory={tank ? chatMemories[tank.id] ?? "" : ""} onMemorySave={updateChatMemory} onSend={(text, photo) => sendChat(text, activeChatKey, photo)} {...chatFeedback(activeChatKey)}/>
        </>}
        {screen === "F-13" && <DataCharts tank={tank} records={records} onAdd={() => startRecordForm("", "measurement")}/>}
        {screen === "F-14" && <Insights tank={tank} records={records} onAddRecord={() => startRecordForm()}/>}
        {screen === "F-16" && <>
          <Account profile={data.user} onBack={() => back("F-12")} onSave={updateProfile} onLogout={desktop ? undefined : logOutMobile} onTitle={() => { setHistory([]); setScreen("F-1"); }}/>
          {!desktop && <MobileIntroPreview/>}
          <ProfileSettings desktopTheme={desktopTheme} onDesktopThemeChange={changeDesktopTheme} remindersEnabled={remindersEnabled} onToggleReminders={toggleReminders} onReset={() => {
            if (!window.confirm("サンプルデータを読み込みますか？現在の水槽と記録は置き換わります。")) return;
            patchData((current) => ({ ...createSampleData(), user: current.user, showWelcomeNotice: current.showWelcomeNotice }));
            notify("サンプルデータを読み込みました");
          }}/>
        </>}
      </main>
      {!isOnboarding && !(screen === "F-10" && !editRecordId) && <MobileNav active={screen} onNavigate={openPage}/>}
      <div className={`toast ${toast ? "toast-visible" : ""}`} role="status" aria-live="polite">{toast}</div>
      {screen !== "F-12" && <span className="screen-id" aria-label="画面ID">{screen} · {screenNames[screen]}</span>}
    </div>
  </div>;
}

function Splash({ onContinue, signedOut }: { onContinue: () => void; signedOut: boolean }) {
  return <button className="splash-screen splash-logo-only" onClick={onContinue} aria-label={signedOut ? "AQUMAを再開する" : "タップしてAQUMAをはじめる"}>
    <span className="title-water-caustics" aria-hidden="true"/><span className="title-water-glow" aria-hidden="true"/>
    <span className="title-logo-wrap"><img className="splash-logo-image" src={logoImage} alt="" /></span>
    <span className="title-start">{signedOut ? "タップして再開" : "タップしてはじめる"} <i aria-hidden="true">↓</i></span>
  </button>;
}

function MobileNav({ active, onNavigate }: { active: ScreenId; onNavigate: (screen: ScreenId) => void }) {
  return <nav className="mobile-nav" aria-label="メインナビゲーション">{pageLinks.map((item) => <button key={item.screen} type="button" aria-current={active === item.screen ? "page" : undefined} className={active === item.screen ? "is-active" : ""} onClick={() => onNavigate(item.screen)}><Icon>{item.icon}</Icon><span>{item.label}</span></button>)}</nav>;
}

const firstProfileIntro = [
  "ようこそ、AQUMAへ！",
  "魚たちは今日、どんなふうに泳いでいるかな？ 毎日の小さな変化を、一緒に見つけていこう。",
  "最初に、あなたの表示名を教えてください。",
];

function ProfileIntro({ onFinish, preview = false }: { onFinish: () => void; preview?: boolean }) {
  const [step, setStep] = useState(0);
  const lastStep = step === firstProfileIntro.length - 1;
  const nextLabel = !lastStep ? "タップして進む" : preview ? "案内を閉じる" : "ユーザー登録へ";

  return <>
    <div className="first-profile-dialogue" aria-live="polite">
      <p key={step}>{firstProfileIntro[step]}</p>
    </div>
    <div className="first-profile-intro-actions">
      <Button variant="ghost" onClick={onFinish}>{preview ? "閉じる" : "案内をスキップ"}</Button>
      <Button variant="primary" onClick={lastStep ? onFinish : () => setStep(step + 1)}>
        {nextLabel} <span aria-hidden="true">→</span>
      </Button>
    </div>
  </>;
}

function MobileIntroPreview() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [isOpen, setIsOpen] = useState(false);

  return <>
    <Button className="mobile-intro-preview-button" onClick={() => {
      dialog.current?.showModal();
      setIsOpen(true);
    }}>はじめの案内を見る</Button>
    <dialog ref={dialog} className="mobile-intro-preview" aria-label="はじめの案内" onClose={() => setIsOpen(false)}>
      {isOpen && <ProfileIntro preview onFinish={() => dialog.current?.close()}/>}
    </dialog>
  </>;
}

function FirstProfileSetup({ onSave }: { onSave: (name: string, email: string) => boolean }) {
  const [showIntro, setShowIntro] = useState(true);
  const [error, setError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get("name") ?? "").trim();
    const email = String(fields.get("email") ?? "").trim();
    if (!name) {
      setError("表示名を入力してください。");
      return;
    }
    if (!onSave(name, email)) setError("ユーザー情報を保存できませんでした。");
  }

  return <div className="first-profile-setup">
    {showIntro ? <ProfileIntro onFinish={() => setShowIntro(false)}/> : <>
      <PageHeading title="ユーザー登録" description="表示名を登録してから、水槽の設定に進みます。"/>
      <form className="surface-panel account-card" onSubmit={submit}>
        <div className="editor-grid">
          <label className="field">表示名<input name="name" autoComplete="nickname" maxLength={40} required/></label>
          <label className="field">メールアドレス（任意）<input name="email" type="email" autoComplete="email"/></label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="form-footer"><Button variant="primary" type="submit">登録して次へ</Button></div>
      </form>
    </>}
  </div>;
}

function FirstTankSetup({ onAdd }: { onAdd: () => void }) {
  return <>
    <div className="welcome-row beginner-welcome"><div><p className="eyebrow">はじめての方へ</p><h1>まずは水槽を登録しましょう。</h1><p className="page-description">水槽名・寸法・飼育している魚や生き物を入力してください。水量は寸法から概算します。</p></div></div>
    <section className="beginner-start surface-panel"><div className="beginner-start-icon">1</div><div className="beginner-start-copy"><p className="eyebrow">STEP 1 · まずはここから</p><h2>水槽に名前と寸法を登録</h2><p>「リビングの水槽」などの名前と、幅・奥行き・高さを入力します。水量は自動で概算します。</p><Button variant="primary" onClick={onAdd}>水槽を登録する <span>→</span></Button></div><div className="beginner-next-steps"><div><b>2</b><span><strong>今日の様子を記録</strong><small>魚の元気さや気づきをメモ</small></span></div><div><b>3</b><span><strong>水質の数値を記録</strong><small>測定したときだけで大丈夫</small></span></div></div></section>
    <p className="beginner-reassurance">毎日すべてを記録する必要はありません。まずは水槽を眺めて、気づいたことを残すところから始めましょう。</p>
  </>;
}

function EmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) { return <div className="empty-state"><span>◌</span><h3>{title}</h3><p>{text}</p>{action}</div>; }

function TankHome({ tank, messages, onSendChat, chatStatus, chatError, onOpenChat, onQuickRecord, onSaveCare, lastFilterCleaning, onSaveMemo, onSaveMeasurement, onEdit }: { tank: Tank; messages: ChatMessage[]; onSendChat: (text: string) => void; chatStatus: string; chatError: string; onOpenChat: () => void; onQuickRecord: (kind: RecordKind) => void; onSaveCare: (tasks: CareTask[]) => void; lastFilterCleaning?: string; onSaveMemo: (detail: string) => void; onSaveMeasurement: (record: AquariumRecord) => void; onEdit: () => void }) {
  const [memoOpen, setMemoOpen] = useState(false);
  const careDialog = useRef<HTMLDialogElement>(null);
  const [selectedCareTasks, setSelectedCareTasks] = useState<CareTask[]>([]);

  function submitCare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!careDialog.current?.open || !selectedCareTasks.length) return;
    onSaveCare(selectedCareTasks);
    careDialog.current.close();
  }
  const dimensions = tank.lengthCm && tank.widthCm && tank.heightCm ? `${tank.lengthCm} × ${tank.widthCm} × ${tank.heightCm} cm` : "寸法未登録";
  const quickKinds: RecordKind[] = ["feeding", "care", "measurement", "water"];
  return <>
    <PageHeading title={tank.name} description={`${dimensions}${tank.volume ? ` · 約${tank.volume} L` : ""}`} action={<Button onClick={onEdit}>水槽情報を編集</Button>}/>
    <div className="tank-home-layout">
      <div className="tank-home-main">
        <TankArt tank={tank} className="tank-home-art"/>
        <div className="ad-slot" aria-label="広告掲載スペース"><span>広告</span><b>広告掲載スペース</b></div>
      </div>
      <aside className="tank-home-aside">
        <section className="surface-panel tank-quick-actions">
          <div className="panel-title-row"><div><p className="eyebrow">QUICK RECORD</p><h2>水槽の記録</h2></div></div>
          <div className="tank-quick-action-grid">
            {quickKinds.map((kind) => <Button key={kind} className={kind === "measurement" ? "desktop-quick-measurement" : ""} onClick={() => kind === "care" ? careDialog.current?.showModal() : onQuickRecord(kind)}>{kindLabels[kind]}</Button>)}
            <Button className="mobile-tank-memo-button" onClick={() => setMemoOpen(true)}>メモを残す</Button>
          </div>
          <HomeMeasurementForm tankId={tank.id} onSave={onSaveMeasurement}/>
        </section>
        <TankAIChatPanel onOpenChat={onOpenChat} tank={tank} messages={messages} onSend={onSendChat} chatStatus={chatStatus} chatError={chatError}/>
      </aside>
    </div>
    <dialog ref={careDialog} className="memo-dialog surface-panel care-dialog" aria-labelledby="care-dialog-title" onClose={() => setSelectedCareTasks([])}>
      <div className="panel-title-row">
        <h2 id="care-dialog-title">メンテナンスの作業を記録</h2>
        <button type="button" className="icon-button" aria-label="閉じる" onClick={() => careDialog.current?.close()}>×</button>
      </div>
      <form onSubmit={submitCare}>
        <fieldset className="care-task-options">
          <legend>行った作業を選択</legend>
          <div className="tank-quick-action-grid">
            {careTasks.map((task) => <label key={task} className="care-task-option">
              <input type="checkbox" checked={selectedCareTasks.includes(task)} onChange={(event) => {
                const checked = event.currentTarget.checked;
                setSelectedCareTasks((current) => checked ? [...current, task] : current.filter((item) => item !== task));
              }}/>
              {careTaskLabels[task]}
            </label>)}
          </div>
        </fieldset>
        <div className="care-cleaning-note">
          <p>掃除は汚れや水流の状態を見て、必要な箇所から行いましょう。</p>
          {lastFilterCleaning && <p>前回のフィルター掃除：{dateTime(lastFilterCleaning)}</p>}
          {selectedCareTasks.includes("filter") && <p>生物ろ材は一度に全部洗わず、必要な分を取り出した飼育水で軽くすすぎましょう。</p>}
          <p>掃除のタイミングや方法に迷ったら、AIエージェントのアクマに相談してみましょう。</p>
        </div>
        <div className="form-footer">
          <Button type="button" onClick={() => careDialog.current?.close()}>キャンセル</Button>
          <span/>
          <Button type="submit" variant="primary" disabled={!selectedCareTasks.length}>確定</Button>
        </div>
      </form>
    </dialog>
    {memoOpen && <MemoDialog onClose={() => setMemoOpen(false)} onSave={(detail) => { onSaveMemo(detail); setMemoOpen(false); }}/>}
  </>;
}

function normalizeMeasurementInput(value: string) {
  return value.normalize("NFKC").replace(/。/g, ".").replace(/−/g, "-");
}

function HomeMeasurementForm({ tankId, onSave }: { tankId: string; onSave: (record: AquariumRecord) => void }) {
  const [temperature, setTemperature] = useState("");
  const [ph, setPh] = useState("");
  const [error, setError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const temperatureInput = normalizeMeasurementInput(temperature).trim();
    const phInput = normalizeMeasurementInput(ph).trim();
    if (!temperatureInput && !phInput) {
      setError("水温かpHを入力してください。");
      return;
    }
    const decimal = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/;
    const temperatureValue = temperatureInput ? Number(temperatureInput) : undefined;
    const phValue = phInput ? Number(phInput) : undefined;
    if (temperatureValue !== undefined && (!decimal.test(temperatureInput) || !Number.isFinite(temperatureValue))) {
      setError("水温を数値で入力してください。");
      return;
    }
    if (phValue !== undefined && (!decimal.test(phInput) || !Number.isFinite(phValue) || phValue < 0 || phValue > 14)) {
      setError("pHは0〜14の数値で入力してください。");
      return;
    }
    const timestamp = new Date().toISOString();
    onSave({
      id: uid("record"),
      tankId,
      kind: "measurement",
      title: kindLabels.measurement,
      detail: "",
      date: timestamp,
      temperature: temperatureValue,
      ph: phValue,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    setTemperature("");
    setPh("");
    setError("");
  }

  return <form className="home-measurement-form mobile-home-measurement" aria-label="水質測定" onSubmit={submit}>
    <label className="field">水温（℃）
      <input type="text" inputMode="decimal" value={temperature}
        onChange={(event) => setTemperature(normalizeMeasurementInput(event.currentTarget.value))}
        onCompositionEnd={(event) => setTemperature(normalizeMeasurementInput(event.currentTarget.value))}/>
    </label>
    <label className="field">pH
      <input type="text" inputMode="decimal" value={ph}
        onChange={(event) => setPh(normalizeMeasurementInput(event.currentTarget.value))}
        onCompositionEnd={(event) => setPh(normalizeMeasurementInput(event.currentTarget.value))}/>
    </label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <Button type="submit" variant="primary">確定</Button>
  </form>;
}

function ChatStatus({ status, error }: { status: string; error: string }) {
  if (error) return <p className="form-error" role="alert">{error}</p>;
  if (status.startsWith(modelDownloadStatus)) {
    return <div className="chat-disclaimer">
      <span aria-hidden="true">✳</span>
      <div>
        <b>AIの処理について</b>
        <p>AIはブラウザー内で動きます。初回の相談時にモデルをダウンロードします。</p>
        <p role="status">{status}</p>
      </div>
    </div>;
  }
  if (status) return <p className="muted-copy" role="status">{status}</p>;
  return null;
}

function TankAIChatPanel({ tank, messages, onSend, chatStatus, chatError, onOpenChat }: { onOpenChat: () => void; tank: Tank; messages: ChatMessage[]; onSend: (text: string) => void; chatStatus: string; chatError: string }) {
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
  return <section className="surface-panel tank-ai-entry" aria-label="チャット">
    <div className="tank-ai-heading"><span aria-hidden="true">✳</span><h2>チャット</h2><Button onClick={onOpenChat}>チャットを開く</Button></div>
    <div className="tank-ai-messages" aria-live="polite">
      {!messages.length && <div className="chat-message assistant"><span className="chat-avatar">✳</span><div><b>アクマ</b><p>{tank.name}の記録をもとに、気になることを一緒に確認します。</p></div></div>}
      {messages.map((message) => <div className={`chat-message ${message.role}`} key={message.id}>{message.role === "assistant" && <span className="chat-avatar">✳</span>}<div><p>{message.text}</p></div></div>)}
      <ChatStatus status={chatStatus} error={chatError}/>
      <div ref={messageEnd}/>
    </div>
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
function MonthlyHistory({ records, month, setMonth, onOpen }: {
  records: AquariumRecord[];
  month: Date;
  setMonth: (date: Date) => void;
  onOpen: (id: string) => void;
}) {
  const year = month.getFullYear();
  const index = month.getMonth();
  const start = new Date(year, index, 1).getTime();
  const end = new Date(year, index + 1, 1).getTime();
  const days = new Map<number, { items: AquariumRecord[]; counts: Map<string, number> }>();
  let total = 0;
  for (const record of records) {
    const date = new Date(record.date);
    if (!(date.getTime() >= start && date.getTime() < end)) continue;
    const day = date.getDate();
    const group = days.get(day) ?? { items: [], counts: new Map<string, number>() };
    const label = record.kind === "care" && record.careTask
      ? careTaskLabels[record.careTask] : kindLabels[record.kind];
    group.items.push(record);
    group.counts.set(label, (group.counts.get(label) ?? 0) + 1);
    days.set(day, group);
    total++;
  }

  return <>
    <div className="history-month">
      <button type="button" aria-label="前月" onClick={() => setMonth(new Date(year, index - 1, 1))}>‹</button>
      <strong aria-live="polite">{year}年{index + 1}月</strong>
      <button type="button" aria-label="翌月" onClick={() => setMonth(new Date(year, index + 1, 1))}>›</button>
    </div>
    <div className="history-summary">
      <h2>記録 {total}件</h2>
      <button type="button" onClick={() => setMonth(new Date())}>今月に戻る</button>
    </div>
    <div className="history-entries" key={start}>
      {!total && <p>この月の記録はありません。</p>}
      {[...days].sort(([a], [b]) => b - a).map(([day, { items, counts }]) => {
        const summary = [...counts].map(([label, count]) => `${label} ×${count}`).join("　");
        return <details key={day}>
          <summary>
            <strong>{day}日（{calendarWeekdays[new Date(year, index, day).getDay()]}）</strong>
            <span title={summary}>{summary}</span>
          </summary>
          {items.map(record => <button key={record.id} type="button" onClick={() => onOpen(record.id)}>
            <time dateTime={record.date}>{new Date(record.date).toLocaleTimeString("ja-JP", {hour: "2-digit", minute: "2-digit"})}</time>
            <span>{record.title || kindLabels[record.kind]}{record.detail && `　${record.detail}`}</span>
          </button>)}
        </details>;
      })}
    </div>
  </>;
}

const maintenanceActions = ["water", "feeding", ...careTasks] as const;
type MaintenanceAction = typeof maintenanceActions[number];

function TankMaintenance({ records, onRecord, onUndo }: {
  records: AquariumRecord[];
  onRecord: (task: MaintenanceAction) => string | undefined;
  onUndo: (id: string) => void;
}) {
  const [recent, setRecent] = useState<Partial<Record<MaintenanceAction, string>>>({});
  const today = dayKey(new Date());
  return <section className="surface-panel tank-details-panel tank-maintenance">
    <h2>メンテナンス・日々のお世話</h2>
    <p>項目をクリックすると、現在の日時で1件記録します。</p>
    <div className="maintenance-actions">
      {maintenanceActions.map((task) => {
        const routine = task === "water" || task === "feeding";
        const label = routine ? kindLabels[task] : careTaskLabels[task];
        const last = records.find(record => routine ? record.kind === task
          : record.kind === "care" && record.careTask === task);
        const date = last && new Date(last.date);
        const done = date && dayKey(date) === today;
        const undoId = recent[task];
        return <div className="maintenance-item" key={task}>
          <button type="button" className={done ? "recorded" : ""}
            onClick={() => {
              const id = onRecord(task);
              setRecent(current => ({ ...current, [task]: id }));
            }}>
            <strong>{label}</strong>
            <small>{done ? "✓ 本日 " + date.toLocaleTimeString("ja-JP", {hour: "2-digit", minute: "2-digit"})
              : date ? "前回 " + date.toLocaleDateString("ja-JP") : "未記録"}</small>
            <span aria-hidden="true">＋</span>
          </button>
          {undoId && <button type="button" className="maintenance-undo"
            aria-label={label + "の直前の記録を取り消し"}
            onClick={() => {
              onUndo(undoId);
              setRecent(current => ({ ...current, [task]: undefined }));
            }}>取り消し</button>}
        </div>;
      })}
    </div>
  </section>;
}

function TankDetails({ tank, management, maintenance, nextWaterChangeDate, onEdit }: {
  tank: Tank;
  management: boolean;
  maintenance: ReactNode;
  nextWaterChangeDate?: string;
  onEdit: () => void;
}) {
  const dimensions = tank.lengthCm && tank.widthCm && tank.heightCm
    ? `${tank.lengthCm} × ${tank.widthCm} × ${tank.heightCm} cm`
    : tank.size;
  const equipment = [
    ["フィルター", equipmentSummary(tank.filterPresent ?? (tank.filterType ? true : undefined),
      [tank.filterType, tank.filterDetails].filter(Boolean).join(" · "))],
    ["ヒーター", equipmentSummary(tank.heaterPresent, tank.heaterDetails)],
    ["エアポンプ", equipmentSummary(tank.airPumpPresent, tank.airPumpDetails)],
    ["照明", equipmentSummary(tank.lightingPresent, tank.lightingDetails)],
    ["水温計", equipmentSummary(tank.thermometerPresent, tank.thermometerDetails)],
    ["バクテリア剤", equipmentSummary(tank.bacteriaProductsPresent ?? (tank.bacteriaProducts ? true : undefined), tank.bacteriaProducts)],
    ["カルキ抜き", equipmentSummary(tank.chlorineRemoverPresent, tank.chlorineRemoverProduct)],
    ["水質調整剤", equipmentSummary(tank.waterConditionerPresent ?? (tank.waterConditionerProducts ? true : undefined), tank.waterConditionerProducts)],
    ["その他の機材", otherEquipmentSummary(tank)],
  ];
  return <>
    {management ? <PageHeading title="水槽管理" description={tank.name}/> : (
      <div className="tank-details-actions">
        <Button type="button" variant="primary" onClick={onEdit}>水槽情報を編集</Button>
      </div>
    )}
    <div className="tank-details-layout">
      <section className="surface-panel tank-details-panel">
        <h2>基本情報</h2>
        {tank.photo && <img className="tank-details-photo" src={tank.photo} alt={`${tank.name}の写真`}/>}
        <Fact label="水槽の種類" value={tankWaterType(tank) === "saltwater" ? "海水水槽" : "淡水水槽"}/>
        <Fact label="寸法" value={dimensions}/>
        <Fact label="水量の概算" value={tank.volume ? `約${tank.volume} L` : ""}/>
        <Fact label="飼育開始日" value={tank.startedAt}/>
        <Fact label="次回の水換え予定" value={nextWaterChangeDate ?? ""}/>
      </section>
      {maintenance ?? <>
      <section className="surface-panel tank-details-panel">
        <h2>生体・水草・メモ</h2>
        <Fact label="飼育生体" value={tank.livestockItems?.map(({ name, temperatureMin, temperatureMax }) =>
          temperatureMin != null && temperatureMax != null
            ? `${name}（${temperatureMin}〜${temperatureMax} ℃）`
            : name).join("、") || tank.livestock}/>
        <Fact label="水草" value={tank.plants}/>
        <Fact label="メモ" value={tank.description}/>
      </section>
      <section className="surface-panel tank-details-panel">
        <h2>機材・添加剤</h2>
        {equipment.map(([label, value]) => <Fact key={label} label={label} value={value}/>)}
      </section>
      </>}
    </div>
  </>;
}

function EquipmentCheckRow({ label, checked, details, onCheckedChange, onDetailsChange, presenceText = "あり", detailsPlaceholder = "メーカー・型番（任意）", filterType, onFilterTypeChange }: { label: string; checked: boolean; details: string; onCheckedChange: (checked: boolean) => void; onDetailsChange: (details: string) => void; presenceText?: string; detailsPlaceholder?: string; filterType?: string; onFilterTypeChange?: (value: string) => void }) {
  return <div className={`equipment-check-row ${onFilterTypeChange ? "filter-equipment-row" : ""}`}><label><input type="checkbox" checked={checked} onChange={(event) => onCheckedChange(event.target.checked)}/><span>{label}{presenceText}</span></label>{onFilterTypeChange && <select className="filter-type-select" aria-label="フィルター方式" value={filterType ?? ""} onChange={(event) => onFilterTypeChange(event.target.value)} disabled={!checked}><option value="">方式（任意）</option><option>外部式</option><option>上部式</option><option>外掛け式</option><option>底面式</option><option>スポンジ式</option><option>投げ込み式</option><option>オーバーフロー</option><option>その他</option></select>}<input type="text" value={details} onChange={(event) => onDetailsChange(event.target.value)} placeholder={detailsPlaceholder} aria-label={`${label}のメーカー・型番`} disabled={!checked}/></div>;
}
function Fact({ label, value }: { label: string; value: string }) { return <div className="fact-row"><span>{label}</span><p>{value || "未登録"}</p></div>; }

function TankForm({ tank, onSave, onCancel, onDelete }: { tank?: Tank; onSave: (tank: Tank) => void; onCancel: () => void; onDelete?: () => void }) {
  const [form, setForm] = useState<Tank>(() => {
    if (!tank) return { id: uid("tank"), name: "", nameReading: "", style: "forest" as Tank["style"], size: "", volume: 0, startedAt: "", livestock: "", livestockItems: [{ id: uid("livestock"), name: "" }], plants: "", equipment: "", otherEquipmentItems: [] as NonNullable<Tank["otherEquipmentItems"]>, filterPresent: false, heaterPresent: false, airPumpPresent: false, lightingPresent: false, thermometerPresent: false, bacteriaProductsPresent: false, chlorineRemoverPresent: false, waterConditionerPresent: false, description: "", createdAt: new Date().toISOString() };
    const names = splitLivestockNames(tank.livestock);
    const livestockItems = tank.livestockItems?.length ? tank.livestockItems
      : (names.length ? names : [""]).map((name) => ({ id: uid("livestock"), name }));
    const otherEquipmentItems = tank.otherEquipmentItems ?? (tank.equipment.trim() ? [{ id: uid("equipment"), name: tank.equipment, details: "" }] : []);
    return { ...tank, waterType: tankWaterType(tank), livestockItems, equipment: tank.otherEquipmentItems ? tank.equipment : "", otherEquipmentItems, filterPresent: tank.filterPresent ?? Boolean(tank.filterType), bacteriaProductsPresent: tank.bacteriaProductsPresent ?? Boolean(tank.bacteriaProducts), chlorineRemoverPresent: tank.chlorineRemoverPresent ?? false, waterConditionerPresent: tank.waterConditionerPresent ?? Boolean(tank.waterConditionerProducts) };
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
    update("icon", icon);
    update("iconPhoto", undefined);
    setIconPhotoError("");
  }
  function addPlant() { setPlantsItems((items) => [...items, ""]); }
  function editPlant(index: number, value: string) { setPlantsItems((items) => items.map((item, itemIndex) => itemIndex === index ? value : item)); }
  function removePlant(index: number) { setPlantsItems((items) => items.filter((_, itemIndex) => itemIndex !== index)); }
  function addLivestockItem() {
    update("livestockItems", [...(form.livestockItems ?? []), { id: uid("livestock"), name: "" }]);
  }
  function editLivestockItem(id: string, changes: Partial<Omit<NonNullable<Tank["livestockItems"]>[number], "id">>) {
    setForm((current) => ({
      ...current,
      livestockItems: (current.livestockItems ?? []).map((item) => item.id === id ? { ...item, ...changes } : item),
    }));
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
    const invalidRange = livestockItems.find(({ temperatureMin, temperatureMax }) =>
      (temperatureMin !== undefined || temperatureMax !== undefined) &&
      (temperatureMin === undefined || temperatureMax === undefined || temperatureMin > temperatureMax));
    if (invalidRange) {
      setError(`${invalidRange.name}の水温目安は、下限と上限を両方入力し、下限を上限以下にしてください。`);
      return;
    }
    const otherEquipmentItems = (form.otherEquipmentItems ?? []).filter((item) => item.name.trim() || item.details.trim()).map((item) => ({ ...item, name: item.name.trim(), details: item.details.trim() }));
    setPendingTank({ ...form, waterType: tankWaterType(form), name: form.name.trim(), nameReading: form.nameReading?.trim() || undefined, livestock: livestockItems.map((item) => item.name).join("、"), livestockItems, plants: plantsItems.map((item) => item.trim()).filter(Boolean).join("、"), volume: estimatedVolume, otherEquipmentItems });
    setError("");
    setConfirming(true);
  }
  if (confirming && pendingTank) {
    const confirmationRows: Array<[string, ReactNode]> = [
      ["水槽名", pendingTank.name],
      ["水槽の種類", tankWaterType(pendingTank) === "saltwater" ? "海水水槽" : "淡水水槽"],
      ["アイコン", <span className="tank-icon-photo-preview"><TankIcon tank={pendingTank}/>{pendingTank.iconPhoto ? "アップロードした写真" : pendingTank.icon ? tankIcons.get(pendingTank.icon)?.label : tankWaterType(pendingTank) === "saltwater" ? "カクレクマノミ" : "アロワナ"}</span>],
      ["水槽名のよみがな", pendingTank.nameReading ?? ""],
      ["水槽の寸法", `${pendingTank.lengthCm} × ${pendingTank.widthCm} × ${pendingTank.heightCm} cm`],
      ["水量の概算", `約${pendingTank.volume} L`],
      ["飼育開始日", pendingTank.startedAt || "未入力"],
      ["次回の水換え予定日", pendingTank.nextWaterChangeDate || "前回の水換えから7日後（自動）"],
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
    <label className="field">水槽の種類
      <select value={tankWaterType(form)} onChange={(event) => update("waterType", event.target.value as TankWaterType)}>
        <option value="freshwater">淡水水槽</option>
        <option value="saltwater">海水水槽</option>
      </select>
    </label>
    <fieldset className="field-group wide tank-icon-field">
      <legend>水槽アイコン</legend>
      <div className="tank-icon-options">
        <label>
          <input type="radio" name="tank-icon" checked={!form.icon && !form.iconPhoto} disabled={loadingIconPhoto} onChange={() => choosePresetIcon()}/>
          <span className="tank-icon-option"><TankIcon tank={form}/><span>標準</span></span>
        </label>
        {tankIconOptions.map(([id, { label }]) => <label key={id}>
          <input type="radio" name="tank-icon" checked={form.icon === id && !form.iconPhoto} disabled={loadingIconPhoto} onChange={() => choosePresetIcon(id)}/>
          <span className="tank-icon-option"><TankIcon tank={{ ...form, icon: id }}/><span>{label}</span></span>
        </label>)}
      </div>
      <div className="tank-icon-upload">
        <div className="tank-icon-photo-preview">
          <TankIcon tank={form}/>
          {form.iconPhoto
            ? <Button type="button" disabled={loadingIconPhoto} onClick={() => { update("iconPhoto", undefined); setIconPhotoError(""); }}>写真を外す</Button>
            : <span className="field-hint">{form.icon ? tankIcons.get(form.icon)?.label : tankWaterType(form) === "saltwater" ? "カクレクマノミ" : "アロワナ"}のイラストを表示します。</span>}
        </div>
        <label className="field">
          アイコンに使う写真（任意）
          <input type="file" accept="image/*" disabled={loadingIconPhoto} onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void chooseIconPhoto(file);
          }}/>
          <small className="field-hint">最大8MB。端末内で縮小して保存します。</small>
        </label>
        {loadingIconPhoto && <p className="field-hint" role="status">写真を読み込んでいます…</p>}
        {iconPhotoError && <p className="form-error" role="alert">{iconPhotoError}</p>}
      </div>
    </fieldset>
    <label className="field wide">水槽名のよみがな（任意） <input value={form.nameReading ?? ""} onChange={(e) => update("nameReading", e.target.value)} placeholder="例：りびんぐのすいそう" maxLength={80}/><small>五十音順の並び替えに使います。</small></label>
    <div className="field-group wide"><p className="field-group-label">水槽の寸法（必須） <span>幅 × 奥行き × 高さから水量を概算します</span></p><div className="measurement-inputs"><label className={`field ${attempted && (!form.lengthCm || (Number(form.lengthCm) < 1 || Number(form.lengthCm) > 1000)) ? "field-invalid" : ""}`}>幅 (cm)<input type="number" value={form.lengthCm ?? ""} onChange={(e) => update("lengthCm", e.target.value)} placeholder="60"/>{attempted && (!form.lengthCm || (Number(form.lengthCm) < 1 || Number(form.lengthCm) > 1000)) && <small className="validation-message">1〜1,000cmで入力してください。</small>}</label><label className={`field ${attempted && (!form.widthCm || (Number(form.widthCm) < 1 || Number(form.widthCm) > 1000)) ? "field-invalid" : ""}`}>奥行き (cm)<input type="number" value={form.widthCm ?? ""} onChange={(e) => update("widthCm", e.target.value)} placeholder="30"/>{attempted && (!form.widthCm || (Number(form.widthCm) < 1 || Number(form.widthCm) > 1000)) && <small className="validation-message">1〜1,000cmで入力してください。</small>}</label><label className={`field ${attempted && (!form.heightCm || (Number(form.heightCm) < 1 || Number(form.heightCm) > 1000)) ? "field-invalid" : ""}`}>高さ (cm)<input type="number" value={form.heightCm ?? ""} onChange={(e) => update("heightCm", e.target.value)} placeholder="36"/>{attempted && (!form.heightCm || (Number(form.heightCm) < 1 || Number(form.heightCm) > 1000)) && <small className="validation-message">1〜1,000cmで入力してください。</small>}</label></div></div>
    <div className="field calculated-volume"><span>水量の概算</span><strong>{estimatedVolume ? `約${estimatedVolume} L` : "寸法を入力してください"}</strong><small>幅 × 奥行き × 高さ ÷ 1,000。実際の水量は底砂などで少なくなります。</small></div>
    <label className="field">飼育開始日（任意） <input className="date-text-input" type="text" inputMode="numeric" autoComplete="off" value={startedAtInput} onChange={(e) => updateStartedAt(e.target.value)} placeholder="年/月/日" maxLength={10}/><small className="field-hint">8桁で入力します（例：20261203）。「/」は自動で入ります。分からない場合は空欄で大丈夫です。</small></label>
    <label className="field">次回の水換え予定日（任意）<input type="date" value={form.nextWaterChangeDate ?? ""} onChange={(event) => update("nextWaterChangeDate", event.target.value || undefined)}/><small className="field-hint">空欄の場合は、最後の水換え記録から7日後が予定日になります。予定日の前日からホームに通知します。</small></label>
    <div className={`field-group wide livestock-list ${attempted && !(form.livestockItems ?? []).some((item) => item.name.trim()) ? "field-invalid" : ""}`}>
      <div className="other-equipment-heading">
        <p className="field-group-label">飼っている魚や生き物（必須） <span>1項目以上入力してください</span></p>
        <Button type="button" onClick={addLivestockItem}>＋ 追加</Button>
      </div>
      {(form.livestockItems ?? []).map((item, index) => {
        const reference = livestockTemperatureRange({ name: item.name });
        return <div className="livestock-entry" key={item.id}>
          <input type="text" value={item.name} onChange={(event) => editLivestockItem(item.id, { name: event.target.value })}
            placeholder={index === 0 ? "例：メダカ 5匹" : "魚・生き物の種類や匹数"} aria-label={`飼育生体 ${index + 1}`}/>
          <Button type="button" className="remove-equipment-button" onClick={() => removeLivestockItem(item.id)}>削除</Button>
          <details className="livestock-temperature">
            <summary>水温の目安（任意）{reference && ` · ${reference.min}〜${reference.max}℃`}</summary>
            <div className="livestock-temperature-fields">
              <label className="field">下限（℃）
                <input type="number" step="any" value={item.temperatureMin ?? ""} placeholder={reference?.min.toString()}
                  onChange={(event) => editLivestockItem(item.id, { temperatureMin: event.target.value === "" ? undefined : event.target.valueAsNumber })}/>
              </label>
              <label className="field">上限（℃）
                <input type="number" step="any" value={item.temperatureMax ?? ""} placeholder={reference?.max.toString()}
                  onChange={(event) => editLivestockItem(item.id, { temperatureMax: event.target.value === "" ? undefined : event.target.valueAsNumber })}/>
              </label>
            </div>
          </details>
        </div>;
      })}
      <small className="field-hint">魚や生き物ごとに入力します。不明なら「不明」、これから飼う場合は「飼育予定」と入力してください。</small>
      {attempted && !(form.livestockItems ?? []).some((item) => item.name.trim()) && <small className="validation-message">飼育生体を1項目以上入力してください。</small>}
    </div>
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

function RecordList({ records, tanks, selectedTank, onAdd, onOpen, onTank, onCalendar }: {
  records: AquariumRecord[];
  tanks: Tank[];
  selectedTank?: Tank;
  onAdd: () => void;
  onOpen: (id: string) => void;
  onTank: (id: string) => void;
  onCalendar: () => void;
}) {
  const [kind, setKind] = useState<RecordKind | "all">("all");
  const [search, setSearch] = useState("");
  const [tankFilter, setTankFilter] = useState("all");
  const exportTank = tanks.find((item) => item.id === tankFilter) ?? selectedTank ?? tanks[0];
  const visible = records.filter((record) =>
    (kind === "all" || record.kind === kind)
    && (tankFilter === "all" || record.tankId === tankFilter)
    && `${record.title} ${record.detail} ${recordKindLabel(record)}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  );

  return <>
    <PageHeading eyebrow="水槽の記録" title="記録一覧" description="水槽ごとの記録を検索して確認できます。" action={<div className="heading-actions"><Button onClick={onCalendar}>カレンダー</Button><RecordDownload records={records} tank={exportTank} registeredDate={tankRegistrationDate(exportTank)}/><Button variant="primary" onClick={onAdd}>＋ 記録を追加</Button></div>}/>
    <div className="record-toolbar">
      <label className="search-box"><span aria-hidden="true">⌕</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="記録を検索" aria-label="記録を検索"/></label>
      <select aria-label="記録種別で絞り込む" value={kind} onChange={(event) => setKind(event.target.value as RecordKind | "all")}>
        <option value="all">すべての記録</option>
        {Object.entries(kindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <select aria-label="水槽で絞り込む" value={tankFilter} onChange={(event) => {
        setTankFilter(event.target.value);
        if (event.target.value !== "all") onTank(event.target.value);
      }}>
        <option value="all">すべての水槽</option>
        {tanks.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </div>
    {visible.length ? <div className="surface-panel record-list-page">{visible.map((record) => {
      const recordTank = tanks.find((item) => item.id === record.tankId);
      return <button className="record-row" key={record.id} onClick={() => onOpen(record.id)}>
        <span className={`record-kind kind-${record.kind}`}>{recordKindLabel(record)}</span>
        <span className="record-row-copy"><b>{record.title}</b><small>{recordTank?.name ?? "削除済みの水槽"} · {record.detail || "詳細なし"}</small></span>
        <time>{dateTime(record.date)}</time><i aria-hidden="true">→</i>
      </button>;
    })}</div> : <EmptyState title="該当する記録がありません" text="検索条件を変えるか、新しい記録を追加してください。" action={<Button variant="primary" onClick={onAdd}>＋ 記録を追加</Button>}/>}
  </>;
}

const calendarKinds = [
  { kind: "water", label: "水換え" },
  { kind: "feeding", label: "餌やり" },
  { kind: "care", label: "メンテナンス" },
  { kind: "measurement", label: "水質測定" },
  { kind: "note", label: "メモ" },
] as const;

const calendarRecordLabels: Record<RecordKind, string> = {
  water: "換水",
  feeding: "餌やり",
  care: "整備",
  measurement: "水質",
  note: "メモ",
  observation: "観察",
};

const calendarWeekdays = ["日", "月", "火", "水", "木", "金", "土"];

function dayKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

type CalendarRepeatChoice = CalendarRepeatFrequency | "none";

const calendarRepeatOptions: Record<CalendarRepeatChoice, string> = {
  none: "しない",
  daily: "毎日",
  weekly: "毎週",
  biweekly: "隔週",
  monthly: "毎月",
  yearly: "毎年",
  custom: "カスタム",
};

const calendarRepeatDays = { daily: 1, weekly: 7, biweekly: 14 };

function calendarPlanOccursOn(plan: CalendarPlan, start: string, date: string) {
  if (start === date) return true;
  const firstDay = new Date(start);
  const day = new Date(date);
  const elapsedDays = (day.getTime() - firstDay.getTime()) / 86_400_000;
  if (!(elapsedDays > 0)) return false;

  const frequency = plan.repeatFrequency;
  if (frequency === "monthly" || frequency === "yearly") {
    if (frequency === "yearly" && day.getUTCMonth() !== firstDay.getUTCMonth()) return false;
    const monthEnd = new Date(day);
    monthEnd.setUTCMonth(day.getUTCMonth() + 1, 0);
    return day.getUTCDate() === Math.min(firstDay.getUTCDate(), monthEnd.getUTCDate());
  }

  const interval = !frequency || frequency === "custom" ? plan.repeatEveryDays : calendarRepeatDays[frequency];
  return Boolean(interval && elapsedDays % interval === 0);
}

function CalendarPlanChoice<T extends string>({ label, value, options, open, onToggle, onSelect }: {
  label: string;
  value: T;
  options: Record<T, string>;
  open: boolean;
  onToggle: () => void;
  onSelect: (value: T) => void;
}) {
  return <div className="calendar-frequency-picker">
    <Button type="button" aria-label={`${label} ${options[value]}`} aria-expanded={open} onClick={onToggle}>
      {options[value]} <span className="calendar-frequency-arrows" aria-hidden="true"/>
    </Button>
    {open && <div className="surface-panel calendar-frequency-options" role="group" aria-label={label}>
      {(Object.keys(options) as T[]).map((choice) => <Button key={choice} type="button"
        aria-pressed={value === choice} onClick={() => onSelect(choice)}>{options[choice]}</Button>)}
    </div>}
  </div>;
}

function RecordCalendar({ records, tanks, selectedDate, onDateChange, onSavePlan, displayedMonth, onMonthChange, selectedTank, waterChangeDate, onSetWaterChangeDate, onAdd, onOpen, onList }: {
  records: AquariumRecord[];
  tanks: Tank[];
  selectedDate: Date;
  onDateChange: (date: Date) => void;
  onSavePlan: (tankId: string, date: string, plan: CalendarPlan) => void;
  displayedMonth: Date;
  onMonthChange: (date: Date) => void;
  selectedTank: string;
  waterChangeDate?: string;
  onSetWaterChangeDate: (date?: string) => void;
  onAdd: () => void;
  onOpen: (id: string) => void;
  onList: () => void;
}) {
  const desktop = useSyncExternalStore(subscribeToDesktopLayout, isDesktopLayout);
  const planDialog = useRef<HTMLDialogElement>(null);
  const [planStart, setPlanStart] = useState("");
  const [planDraft, setPlanDraft] = useState<CalendarPlan>({ title: "" });
  const [frequency, setFrequency] = useState<CalendarRepeatChoice>("none");
  const [openPlanChoice, setOpenPlanChoice] = useState<"frequency" | "notice" | null>(null);
  const [interval, setIntervalDays] = useState("1");
  useEffect(() => { planDialog.current?.close(); }, [desktop, selectedTank]);
  const showsRecordKind = (kind: RecordKind) => !desktop || kind === "note" || kind === "observation";
  const tank = tanks.find(({ id }) => id === selectedTank);
  function plansOn(date: string) {
    if (!desktop) return [];
    return Object.entries(tank?.calendarPlans ?? {}).flatMap(([start, saved]) => {
      const plan = typeof saved === "string" ? { title: saved } : saved;
      return calendarPlanOccursOn(plan, start, date) ? [{ start, plan }] : [];
    });
  }

  function editPlan(start: string, plan: CalendarPlan = { title: "" }) {
    setPlanStart(start);
    setPlanDraft(plan);
    setOpenPlanChoice(null);
    setFrequency(plan.repeatFrequency ?? (plan.repeatEveryDays ? "custom" : "none"));
    setIntervalDays(String(plan.repeatEveryDays ?? 1));
  }

  const registeredDate = tankRegistrationDate(tank);
  const milestones = [
    { date: registeredDate, label: "水槽登録日", shortLabel: "登録" },
    { date: waterChangeDate ? new Date(`${waterChangeDate}T00:00:00`) : undefined, label: "水換え予定日", shortLabel: "換水予定" },
  ];
  const milestonesForDay = (key: string) => milestones.filter(({ date }) => date && dayKey(date) === key);
  const year = displayedMonth.getFullYear();
  const month = displayedMonth.getMonth();
  const firstOfMonth = new Date(year, month, 1);
  const previousMonth = new Date(year, month - 1, 1);
  const previousSelection = registeredDate && previousMonth < registeredDate ? registeredDate : previousMonth;
  const start = firstOfMonth.getDay();
  const cellCount = calendarWeekdays.length * 6;
  const firstVisible = new Date(year, month, 1 - start);
  const afterVisible = new Date(year, month, 1 - start + cellCount);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayKey = dayKey(today);
  const selectedKey = dayKey(selectedDate);
  const recordsByDay = new Map<string, AquariumRecord[]>();

  for (const record of records) {
    if (record.tankId !== selectedTank || !showsRecordKind(record.kind)) continue;
    const date = new Date(record.date);
    if (date < firstVisible || date >= afterVisible) continue;
    const key = dayKey(date);
    const existing = recordsByDay.get(key);
    if (existing) existing.push(record);
    else recordsByDay.set(key, [record]);
  }

  const selectedRecords = [...(recordsByDay.get(selectedKey) ?? [])]
    .sort((first, second) => new Date(first.date).getTime() - new Date(second.date).getTime());
  const selectedLabel = selectedDate.toLocaleDateString("ja-JP", { month: "long", day: "numeric", weekday: "short" });
  const selectedDateInput = dateInput(selectedDate.toISOString()).slice(0, 10);
  const selectedPlans = plansOn(selectedDateInput);
  const repeatDays = Number(interval);
  const customRepeat = frequency === "custom";
  const validInterval = !customRepeat || (Number.isSafeInteger(repeatDays) && repeatDays > 0);
  const isManualWaterChangeDate = tank?.nextWaterChangeDate === selectedDateInput;

  return <div className="calendar-layout">
    <section className="surface-panel record-calendar" aria-labelledby="calendar-month">
      <div className="calendar-toolbar">
        <h1 id="calendar-month" aria-live="polite">{year}年{month + 1}月</h1>
        <div className="calendar-month-controls">
          <Button onClick={() => onMonthChange(previousSelection)} disabled={registeredDate !== undefined && firstOfMonth <= registeredDate} aria-label="前の月">‹</Button>
          <Button onClick={() => onMonthChange(new Date(year, month + 1, 1))} aria-label="次の月">›</Button>
        </div>
      </div>
      {!desktop && <ul className="calendar-legend" aria-label="記録の種類">
        {calendarKinds.map(({ kind, label }) => <li key={kind} className={`calendar-tag calendar-${kind}`}>{label}</li>)}
      </ul>}
      {desktop && <dialog ref={planDialog} className="memo-dialog surface-panel calendar-download-dialog"
        aria-labelledby="calendar-plan-title" onCancel={(event) => {
          if (!openPlanChoice) return;
          event.preventDefault();
          setOpenPlanChoice(null);
        }}>
        <h2 id="calendar-plan-title">{selectedLabel}の予定</h2>
        <form onSubmit={(event) => {
          event.preventDefault();
          const title = planDraft.title.trim();
          if (!tank || !title || !validInterval) return;
          onSavePlan(tank.id, planStart, {
            title,
            notes: planDraft.notes?.trim() || undefined,
            notify: planDraft.notify || undefined,
            repeatFrequency: frequency === "none" ? undefined : frequency,
            repeatEveryDays: customRepeat ? repeatDays : undefined,
          });
          planDialog.current?.close();
        }}>
          {selectedPlans.some(({ start }) => start !== selectedDateInput) && <label className="field">編集する予定
            <select value={planStart} onChange={(event) => {
              const start = event.target.value;
              editPlan(start, selectedPlans.find((item) => item.start === start)?.plan);
            }}>
              {!selectedPlans.some(({ start }) => start === selectedDateInput) && <option value={selectedDateInput}>この日に新しい予定</option>}
              {selectedPlans.map(({ start, plan }) => <option key={start} value={start}>{plan.title}（{start}開始）</option>)}
            </select>
          </label>}
          <label className="field">タイトル
            <input value={planDraft.title} onChange={(event) => setPlanDraft({ ...planDraft, title: event.target.value })}
              maxLength={200} required/>
          </label>
          <label className="field">メモ（任意）
            <textarea value={planDraft.notes ?? ""} onChange={(event) => setPlanDraft({ ...planDraft, notes: event.target.value })}
              rows={3} maxLength={200}/>
          </label>
          <div className="field-group calendar-plan-repeat">
            <div className="settings-row">
              <span>繰り返し</span>
              <CalendarPlanChoice label="繰り返し頻度" value={frequency} options={calendarRepeatOptions}
                open={openPlanChoice === "frequency"}
                onToggle={() => setOpenPlanChoice((open) => open === "frequency" ? null : "frequency")}
                onSelect={(choice) => {
                  setFrequency(choice);
                  setOpenPlanChoice(null);
                }}/>
            </div>
            {customRepeat && <div className="calendar-plan-interval">
              <label className="field">間隔（日）
                <input type="number" min={1} step={1} value={interval}
                  onChange={(event) => setIntervalDays(event.target.value)} required/>
              </label>
            </div>}
          </div>
          <div className="field-group calendar-plan-repeat">
            <div className="settings-row">
              <span>通知</span>
              <CalendarPlanChoice label="通知" value={planDraft.notify ? "on" : "off"} options={{ off: "しない", on: "する" }}
                open={openPlanChoice === "notice"}
                onToggle={() => setOpenPlanChoice((open) => open === "notice" ? null : "notice")}
                onSelect={(choice) => {
                  setPlanDraft({ ...planDraft, notify: choice === "on" });
                  setOpenPlanChoice(null);
                }}/>
            </div>
          </div>
          {planStart !== selectedDateInput && <p className="field-hint">変更は繰り返し予定全体に反映されます。</p>}
          <div className="form-footer">
            <Button type="button" onClick={() => planDialog.current?.close()}>キャンセル</Button>
            <span/>
            <Button type="submit" variant="primary" disabled={!planDraft.title.trim() || !validInterval}>予定を保存</Button>
          </div>
        </form>
      </dialog>}
      <div className="calendar-days">
        {calendarWeekdays.map((weekday) => <span className="calendar-weekday" key={weekday}>{weekday}</span>)}
        {Array.from({ length: cellCount }, (_, index) => {
          const date = new Date(year, month, index + 1 - start);
          const outsideMonth = date.getMonth() !== month;
          const key = dayKey(date);
          const day = dateInput(date.toISOString()).slice(0, 10);
          const plans = plansOn(day);
          const dayRecords = recordsByDay.get(key) ?? [];
          const counts = new Map<RecordKind, number>();
          for (const { kind } of dayRecords) {
            counts.set(kind, (counts.get(kind) ?? 0) + 1);
          }
          const activities = [...counts];
          const dayMilestones = milestonesForDay(key);
          const label = [
            `${date.getMonth() + 1}月${date.getDate()}日`,
            ...plans.map(({ plan }) => `予定 ${plan.title}`),
            ...dayMilestones.map(({ label }) => label),
            ...activities.map(([kind, count]) => `${kindLabels[kind]}${count}件`),
          ].join("、");

          return <button key={key} type="button" className={outsideMonth ? "calendar-day calendar-day-outside" : "calendar-day"} onClick={() => {
              onDateChange(date);
              if (desktop && tank) {
                const existing = plans.find(({ start }) => start === day) ?? plans[0];
                editPlan(existing?.start ?? day, existing?.plan);
                planDialog.current?.showModal();
              }
            }} aria-haspopup={desktop && tank ? "dialog" : undefined}
            disabled={desktop ? !tank : registeredDate !== undefined && date < registeredDate}
            aria-label={label} aria-pressed={key === selectedKey} aria-current={key === todayKey ? "date" : undefined}>
            <span className="calendar-day-heading" aria-hidden="true">
              <span className="calendar-date-number">{date.getDate()}</span>
              {dayMilestones.length > 0 && <span className="calendar-day-milestones">
                {dayMilestones.map(({ label, shortLabel }) => <span className="calendar-milestone" key={label} title={label}>
                  <span className="calendar-milestone-full">{label}</span>
                  <span className="calendar-milestone-short">{shortLabel}</span>
                </span>)}
              </span>}
            </span>
            <span className="calendar-day-tags" aria-hidden="true">
              {plans.map(({ start, plan }) => <span key={start} className="calendar-tag calendar-note" title={plan.title}>{plan.title}</span>)}
              {activities.map(([kind, count]) => <span className={`calendar-tag calendar-${kind}`} key={kind}>
                {calendarRecordLabels[kind]}{count > 1 ? `×${count}` : ""}
              </span>)}
            </span>
          </button>;
        })}
      </div>
    </section>
    {!desktop && <div className="calendar-sidebar">
      <div className="mobile-calendar-record-list"><Button onClick={onList}>記録一覧</Button></div>
      <RecordDownload
        records={records}
        key={selectedTank}
        tank={tank}
        registeredDate={registeredDate}
      />
      <section className="surface-panel calendar-selection" aria-labelledby="calendar-selection-title">
        <div className="calendar-selection-heading">
          <h2 id="calendar-selection-title" aria-live="polite">{selectedLabel}の記録</h2>
          <Button onClick={onAdd} disabled={!selectedTank}>＋ 記録を追加</Button>
        </div>
        <div className="calendar-records" key={selectedKey} tabIndex={0} role="region" aria-labelledby="calendar-selection-title">
          {milestonesForDay(selectedKey).map(({ label }) => <p className="calendar-selected-milestone" key={label}>{label}</p>)}
          {tank && (isManualWaterChangeDate
            ? <Button type="button" onClick={() => onSetWaterChangeDate()}>手動の水換え予定を解除</Button>
            : <Button type="button" disabled={selectedDate < today}
                onClick={() => onSetWaterChangeDate(selectedDateInput)}>
                {tank.nextWaterChangeDate ? "水換え予定をこの日に変更" : "この日を水換え予定にする"}
              </Button>)}
          {selectedRecords.length === 0 && <p className="muted-copy">この日の記録はありません。</p>}
          {selectedRecords.map((record) => {
            const time = new Date(record.date).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
            return <button type="button" className="calendar-record" key={record.id} onClick={() => onOpen(record.id)}>
              <time dateTime={record.date}>{time}</time>
              <span className="calendar-record-copy">
                <span className={`calendar-tag calendar-${record.kind}`}>{recordKindLabel(record)}</span>
                {record.title !== kindLabels[record.kind] && <b>{record.title}</b>}
                {record.kind === "note" && record.detail && <span className="calendar-note-text">{record.detail}</span>}
              </span>
              <span aria-hidden="true">›</span>
            </button>;
          })}
        </div>
      </section>
    </div>}
  </div>;
}

function recordKindLabel(record: AquariumRecord) {
  return record.kind === "care" && record.careTask ? careTaskLabels[record.careTask] ?? kindLabels.care : kindLabels[record.kind];
}

function RecordDownload({ records, tank, registeredDate }: { records: AquariumRecord[]; tank?: Tank; registeredDate?: Date }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [period, setPeriod] = useState<"month" | "all" | "range">("month");
  const [month, setMonth] = useState("");
  const earliestDate = registeredDate ? dateInput(registeredDate.toISOString()).slice(0, 10) : "";
  const [rangeStart, setRangeStart] = useState(() => {
    const monthStart = `${dateInput().slice(0, 7)}-01`;
    return earliestDate > monthStart ? earliestDate : monthStart;
  });
  const [rangeEnd, setRangeEnd] = useState(() => {
    const today = dateInput().slice(0, 10);
    return earliestDate > today ? earliestDate : today;
  });
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const tankRecords = records.filter((record) => record.tankId === tank?.id);
  const recordsByMonth = new Map<string, AquariumRecord[]>();
  for (const record of tankRecords) {
    const date = new Date(record.date);
    if (Number.isNaN(date.getTime())) continue;
    const recordMonth = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const monthRecords = recordsByMonth.get(recordMonth);
    if (monthRecords) monthRecords.push(record);
    else recordsByMonth.set(recordMonth, [record]);
  }
  const months = [...recordsByMonth.keys()].sort().reverse();
  const selectedMonth = recordsByMonth.has(month) ? month : months[0] ?? "";
  const rangeValid = Boolean(rangeStart && rangeEnd && rangeStart >= earliestDate && rangeStart <= rangeEnd);
  const start = new Date(`${rangeStart}T00:00:00`);
  const afterEnd = new Date(`${rangeEnd}T00:00:00`);
  afterEnd.setDate(afterEnd.getDate() + 1);
  let matchingRecords = period === "month" ? recordsByMonth.get(selectedMonth) ?? [] : [];
  if (period === "all") matchingRecords = tankRecords;
  if (period === "range" && rangeValid) {
    matchingRecords = tankRecords.filter((record) => {
      const date = new Date(record.date);
      return date >= start && date < afterEnd;
    });
  }

  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!tank || !matchingRecords.length || exporting) return;
    setExporting(true);
    setError("");
    try {
      const date = new Date().toLocaleDateString("sv-SE");
      const rows = matchingRecords.map((record) => [
        dateInput(record.date).replace("T", " "), tank.name, recordKindLabel(record), record.title, record.detail,
        record.temperature == null ? "" : `${record.temperature} °C`, record.ph?.toString() ?? "",
        record.ammonia == null ? "" : `${record.ammonia} mg/L`, record.nitrite == null ? "" : `${record.nitrite} mg/L`,
        record.nitrate == null ? "" : `${record.nitrate} mg/L`, record.mood ?? "",
      ]);
      const file = await createRecordsExcel(rows);
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `AQUMA記録_${date}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      dialog.current?.close();
    } catch (error) {
      console.error("Record export failed", error);
      setError("ファイルを作成できませんでした。もう一度お試しください。");
    } finally {
      setExporting(false);
    }
  }

  return <>
    <Button className="calendar-download-button"
      aria-haspopup="dialog" disabled={!tank} onClick={() => {
      setError("");
      dialog.current?.showModal();
    }}>データをダウンロード</Button>
    <dialog ref={dialog} className="memo-dialog surface-panel calendar-download-dialog" aria-labelledby="record-download-title"
      onCancel={(event) => { if (exporting) event.preventDefault(); }}>
      <div className="panel-title-row">
        <h2 id="record-download-title">記録をダウンロード</h2>
        <button type="button" className="icon-button" aria-label="閉じる" disabled={exporting} onClick={() => dialog.current?.close()}>×</button>
      </div>
      <form onSubmit={download}>
        <p className="muted-copy download-record-count" aria-live="polite">{tank?.name} · {matchingRecords.length}件</p>
        <div className="field">
          <span id="record-download-period">対象期間</span>
          <div className="download-period-options" role="group" aria-labelledby="record-download-period">
            <Button type="button" aria-pressed={period === "month"} disabled={exporting} onClick={() => setPeriod("month")}>月指定</Button>
            <Button type="button" aria-pressed={period === "all"} disabled={exporting} onClick={() => setPeriod("all")}>全期間</Button>
            <Button type="button" aria-pressed={period === "range"} disabled={exporting} onClick={() => setPeriod("range")}>日付指定</Button>
          </div>
        </div>
        {period === "month" && <label className="field">年月
          <select value={selectedMonth} disabled={exporting || !months.length} onChange={(event) => setMonth(event.target.value)}>
            {!months.length && <option value="">記録がある月はありません</option>}
            {months.map((value) => {
              const [year, monthNumber] = value.split("-");
              return <option key={value} value={value}>{year}年{Number(monthNumber)}月</option>;
            })}
          </select>
        </label>}
        {period === "range" && <>
          <div className="download-date-range">
            <label className="field">開始日
              <input type="date" value={rangeStart} min={earliestDate || undefined} required disabled={exporting}
                onChange={(event) => setRangeStart(event.target.value)}/>
            </label>
            <label className="field">終了日
              <input type="date" value={rangeEnd} min={rangeStart >= earliestDate ? rangeStart || undefined : earliestDate} required disabled={exporting}
                onChange={(event) => setRangeEnd(event.target.value)}/>
            </label>
          </div>
          {rangeStart && rangeStart < earliestDate && <p className="form-error" role="alert">開始日は水槽登録日以降を選んでください。</p>}
          {rangeStart && rangeEnd && rangeEnd < rangeStart && <p className="form-error" role="alert">終了日は開始日以降を選んでください。</p>}
        </>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="form-footer">
          <Button type="button" disabled={exporting} onClick={() => dialog.current?.close()}>キャンセル</Button>
          <span/>
          <Button type="submit" variant="primary" disabled={exporting || !matchingRecords.length}>
            {exporting ? "作成中…" : "Excelをダウンロード"}
          </Button>
        </div>
      </form>
    </dialog>
  </>;
}

function RecordForm({ record, tanks, preferredTank, preferredKind, preferredDate, initialPhotoFile, onSave, onCancel }: { record?: AquariumRecord; tanks: Tank[]; preferredTank: string; preferredKind: RecordKind; preferredDate?: Date; initialPhotoFile?: File; onSave: (record: AquariumRecord) => void; onCancel: () => void }) {
  const desktop = useSyncExternalStore(subscribeToDesktopLayout, isDesktopLayout);
  const video = useRef<HTMLVideoElement>(null);
  const camera = useRef<MediaStream | null>(null);
  const analysis = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const [cameraState, setCameraState] = useState<"closed" | "opening" | "ready" | "streaming">("closed");
  const [selectedPhotoFile, setSelectedPhotoFile] = useState(initialPhotoFile);
  const [photoStatus, setPhotoStatus] = useState(initialPhotoFile ? "写真を読み込んでいます…" : "");
  const [analysisPhoto, setAnalysisPhoto] = useState("");
  const [photoDraftReady, setPhotoDraftReady] = useState(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      camera.current?.getTracks().forEach((track) => track.stop());
      analysis.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (desktop) return;
    camera.current?.getTracks().forEach((track) => track.stop());
    camera.current = null;
    analysis.current?.abort();
    setCameraState("closed");
    setPhotoStatus("");
    setAnalysisPhoto("");
    setSelectedPhotoFile(undefined);
  }, [desktop]);
  const [kind, setKind] = useState<RecordKind>(record?.kind ?? preferredKind);
  const [careTask, setCareTask] = useState<CareTask | "">(record?.careTask ?? "");
  const careLabel = kind === "care" && careTask ? careTaskLabels[careTask] : undefined;
  const [tankId, setTankId] = useState(record?.tankId ?? preferredTank ?? tanks[0]?.id ?? "");
  const [title, setTitle] = useState(record?.title ?? ""); const [detail, setDetail] = useState(record?.detail ?? ""); const [date, setDate] = useState(() => {
    const now = new Date();
    const defaultDate = preferredDate === undefined ? now
      : new Date(preferredDate.getFullYear(), preferredDate.getMonth(), preferredDate.getDate(), now.getHours(), now.getMinutes());
    return dateInput(record?.date ?? defaultDate.toISOString());
  });
  const [temperature, setTemperature] = useState(record?.temperature?.toString() ?? ""); const [ph, setPh] = useState(record?.ph?.toString() ?? ""); const [ammonia, setAmmonia] = useState(record?.ammonia?.toString() ?? ""); const [nitrite, setNitrite] = useState(record?.nitrite?.toString() ?? ""); const [nitrate, setNitrate] = useState(record?.nitrate?.toString() ?? "");
  const [mood, setMood] = useState<AquariumRecord["mood"]>(record?.mood); const [error, setError] = useState("");
  const [photo, setPhoto] = useState(record?.photo ?? "");
  useEffect(() => {
    if (!desktop || !selectedPhotoFile) return;
    let active = true;
    setError("");
    setPhotoStatus("写真を読み込んでいます…");
    void imageToData(selectedPhotoFile).then((image) => {
      if (!active) return;
      setAnalysisPhoto(image);
      setPhotoDraftReady(false);
    }).catch((reason: Error) => {
      if (active) setError(reason.message);
    }).finally(() => {
      if (!active) return;
      setPhotoStatus("");
      setSelectedPhotoFile(undefined);
    });
    return () => { active = false; };
  }, [desktop, selectedPhotoFile]);

  function stopCamera() {
    camera.current?.getTracks().forEach((track) => track.stop());
    camera.current = null;
    if (video.current) video.current.srcObject = null;
    setCameraState("closed");
  }

  async function openCamera() {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("このブラウザーではカメラを開けません。写真ファイルを選択してください。");
      return;
    }
    setCameraState("opening");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      if (!mounted.current || !video.current || !isDesktopLayout()) {
        stream.getTracks().forEach((track) => track.stop());
        if (mounted.current) setCameraState("closed");
        return;
      }
      camera.current = stream;
      video.current.srcObject = stream;
      setCameraState("streaming");
    } catch {
      if (mounted.current) {
        setCameraState("closed");
        setError("カメラを開けませんでした。カメラの権限を確認するか、写真ファイルを選択してください。");
      }
    }
  }

  function takePhoto() {
    const preview = video.current;
    if (!preview?.videoWidth || !preview.videoHeight) return;
    try {
      setAnalysisPhoto(snapshotToData(preview, preview.videoWidth, preview.videoHeight));
      setPhotoDraftReady(false);
      setError("");
      stopCamera();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "撮影できませんでした。");
    }
  }

  async function createPhotoDraft() {
    if (!analysisPhoto || analysis.current) return;
    const controller = new AbortController();
    analysis.current = controller;
    setError("");
    setPhotoStatus("画像解析モデルを準備しています…");
    try {
      const draft = await analyzeRecordPhoto(analysisPhoto, setPhotoStatus, controller.signal);
      setDetail((current) => [current.trim(), draft].filter(Boolean).join("\n\n"));
      setAnalysisPhoto("");
      setPhotoDraftReady(true);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error && reason.message.includes("WebGPU") ? reason.message
          : "写真を解析できませんでした。メモを手入力して保存できます。");
      }
    } finally {
      analysis.current = null;
      if (!controller.signal.aborted) setPhotoStatus("");
    }
  }

  const registeredDate = preferredDate ? tankRegistrationDate(tanks.find((item) => item.id === tankId)) : undefined;
  const earliestDate = registeredDate ? dateInput(registeredDate.toISOString()) : undefined;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (desktop && (photoStatus || cameraState !== "closed")) return;
    if (!tankId) { setError("水槽を選択してください。"); return; }
    const chosenTitle = title.trim() || careLabel || kindLabels[kind];
    const timestamp = new Date(date).toISOString();
    const numeric = (value: string) => value.trim() === "" ? undefined : Number(value);
    onSave({ id: record?.id ?? uid("record"), tankId, kind, careTask: kind === "care" && careTask ? careTask : undefined, title: chosenTitle, detail: detail.trim(), date: timestamp, temperature: numeric(temperature), ph: numeric(ph), ammonia: numeric(ammonia), nitrite: numeric(nitrite), nitrate: numeric(nitrate), mood, createdAt: record?.createdAt ?? timestamp, updatedAt: new Date().toISOString(), photo: desktop ? record?.photo : photo });
  }

  return <><PageHeading eyebrow="水槽の記録" title={record ? "記録を編集" : "水槽の記録を追加"} description="メモを一言入力するだけで記録できます。記録の種類は必要なときだけ変更してください。"/><form className="surface-panel editor-form" onSubmit={submit}><div className="editor-grid">
    {desktop && <div className="field-group wide record-photo-tools">
      <label className="field">解析する写真
        <input type="file" accept="image/*" disabled={Boolean(photoStatus) || cameraState !== "closed"}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (!file) return;
            event.currentTarget.value = "";
            setSelectedPhotoFile(file);
          }}/>
      </label>
      <video ref={video} className="record-camera-preview" autoPlay muted playsInline
        hidden={cameraState === "closed" || cameraState === "opening"}
        onCanPlay={() => { if (camera.current) setCameraState("ready"); }}/>
      {analysisPhoto && cameraState === "closed" && <img className="upload-preview" src={analysisPhoto} alt="解析する写真のプレビュー"/>}
      <div className="record-photo-buttons">
        {cameraState === "closed" ? <Button type="button" disabled={Boolean(photoStatus)} onClick={() => void openCamera()}>カメラで撮る</Button>
          : <Button type="button" disabled={cameraState === "opening"} onClick={stopCamera}>カメラを閉じる</Button>}
        {cameraState === "ready" && <Button type="button" onClick={takePhoto}>撮影</Button>}
        <Button type="button" variant="primary" disabled={!analysisPhoto || Boolean(photoStatus) || cameraState !== "closed"}
          onClick={() => void createPhotoDraft()}>写真を解析</Button>
      </div>
      {cameraState === "opening" && <p className="field-hint" role="status">カメラを開いています…</p>}
      {photoStatus && <p className="field-hint" role="status">{photoStatus}</p>}
      {photoDraftReady && <p className="field-hint" role="status">観察メモに下書きを追加しました。内容を確認して保存してください。</p>}
      <p className="field-hint">写真はブラウザー内で解析し、記録には観察メモだけを残します。初回は画像解析モデルをダウンロードします。</p>
    </div>}
    <label className="field">対象の水槽 <select value={tankId} onChange={(e) => setTankId(e.target.value)} required>{tanks.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <details className="field-group wide record-type-options"><summary>記録の種類を変更（任意） <span>現在は「{kindLabels[kind]}」として保存します</span></summary><label className="field">記録の種類 <select value={kind} onChange={(e) => setKind(e.target.value as RecordKind)}>{Object.entries(kindLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label></details>
    {kind === "care" && <label className="field">作業内容
      <select value={careTask} onChange={(event) => setCareTask(event.target.value as CareTask | "")}>
        <option value="">未分類</option>
        {careTasks.map((task) => <option key={task} value={task}>{careTaskLabels[task]}</option>)}
      </select>
    </label>}
    <label className="field">記録日時 <input type="datetime-local" min={earliestDate} value={date} onChange={(e) => setDate(e.target.value)} required/></label>
    <label className="field">タイトル（任意） <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={careLabel ?? kindLabels[kind]} maxLength={70}/></label>
    {kind === "measurement" && <div className="field-group wide"><p className="field-group-label">水質・環境測定 <span>測定した項目だけ入力してください</span></p><div className="measurement-inputs"><label className="field">水温 (°C)<input type="number" step="0.1" value={temperature} onChange={(e) => setTemperature(e.target.value)} placeholder="25.8"/></label><label className="field">pH<input type="number" step="0.1" min="0" max="14" value={ph} onChange={(e) => setPh(e.target.value)} placeholder="6.8"/></label><label className="field">アンモニア (mg/L)<input type="number" step="0.01" value={ammonia} onChange={(e) => setAmmonia(e.target.value)} placeholder="0"/></label><label className="field">亜硝酸 (mg/L)<input type="number" step="0.01" value={nitrite} onChange={(e) => setNitrite(e.target.value)} placeholder="0"/></label><label className="field">硝酸塩 (mg/L)<input type="number" step="1" value={nitrate} onChange={(e) => setNitrate(e.target.value)} placeholder="12"/></label></div></div>}
    <details className="field-group wide record-type-options"><summary>生体の様子を記録（任意）</summary><label className="field">生体の様子 <select value={mood ?? ""} onChange={(e) => setMood((e.target.value || undefined) as AquariumRecord["mood"])}><option value="">記録しない</option><option>元気</option><option>少し気になる</option><option>要観察</option></select></label></details>
    <label className="field wide">メモ <textarea rows={4} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="例：餌をあげた／水換えをした／魚が元気に泳いでいた"/></label>
    {!desktop && <label className="field wide">写真を添付 <input type="file" accept="image/*" onChange={(e) => { const file = e.target.files?.[0]; if (file) void imageToData(file).then(setPhoto).catch((reason: Error) => setError(reason.message)); }}/>{photo && <img className="upload-preview" src={photo} alt="添付写真プレビュー"/>}<small className="field-hint">画像は縮小してこのブラウザに保存します（最大8MB）。</small></label>}
  </div>{error && <p className="form-error">{error}</p>}<p className="history-note">種類を選ばなくても「観察」として保存できます。タイトル・数値・生体の様子は空欄で大丈夫です。</p><div className="form-footer"><span/><Button type="button" onClick={onCancel}>キャンセル</Button><Button variant="primary" type="submit" disabled={desktop && (Boolean(photoStatus) || cameraState !== "closed")}>{record ? "変更を保存" : "記録を保存"}</Button></div></form></>;
}

function RecordDetail({ record, tank, onBack, onEdit, onDelete }: { record?: AquariumRecord; tank?: Tank; onBack: () => void; onEdit: () => void; onDelete: () => void }) {
  if (!record) return <EmptyState title="記録が見つかりません" text="この記録は削除されたか、存在しません。" action={<Button onClick={onBack}>戻る</Button>}/>;
  const values: Array<[string, string]> = [["水温", record.temperature == null ? "—" : `${record.temperature} °C`], ["pH", record.ph?.toString() ?? "—"], ["アンモニア", record.ammonia == null ? "—" : `${record.ammonia} mg/L`], ["亜硝酸", record.nitrite == null ? "—" : `${record.nitrite} mg/L`], ["硝酸塩", record.nitrate == null ? "—" : `${record.nitrate} mg/L`]];
  return <><PageHeading eyebrow="RECORD DETAIL · F-11" title={record.title} description={`${tank?.name ?? "水槽未登録"} · ${dateTime(record.date)}`} action={<div className="heading-actions"><Button variant="danger" onClick={onDelete}>削除</Button><Button variant="primary" onClick={onEdit}>編集する</Button></div>}/><div className="detail-layout"><article className="surface-panel detail-card"><div className="detail-kind"><span className={`record-kind kind-${record.kind}`}>⌁</span><span>{recordKindLabel(record)}</span><span className="detail-mood">生体の様子：{record.mood ?? "未記録"}</span></div>{record.kind === "measurement" && <div className="detail-measures">{values.map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}</div>}<div className="detail-description"><span>メモ</span><p>{record.detail || "メモはありません。"}</p></div>{record.photo && <img className="record-photo" src={record.photo} alt="記録に添付された写真"/>}<div className="detail-dates"><span>登録 {dateTime(record.createdAt)}</span><span>更新 {dateTime(record.updatedAt)}</span></div></article><aside className="surface-panel detail-side"><p className="eyebrow">TANK CONTEXT</p><h3>{tank?.name ?? "水槽情報なし"}</h3>{tank && <><TankArt tank={tank}/><Fact label="寸法" value={tank.lengthCm && tank.widthCm && tank.heightCm ? `${tank.lengthCm} × ${tank.widthCm} × ${tank.heightCm} cm` : "未登録"}/><Fact label="水量（概算）" value={tank.volume ? `約${tank.volume} L` : "未登録"}/><Fact label="生体" value={tank.livestock}/></>}<Button className="full-button" onClick={onBack}>戻る</Button></aside></div></>;
}

const useOllama = import.meta.env.DEV && import.meta.env.MODE === "ollama";

function ChatHistoryScroll({ children }: { children: ReactNode }) {
  const scrollArea = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const area = scrollArea.current;
    const list = content.current;
    if (!area || !list) return;

    function updateFade() {
      if (!area) return;
      area.toggleAttribute("data-fade-top", area.scrollTop > 1);
      area.toggleAttribute("data-fade-bottom", area.scrollHeight - area.clientHeight - area.scrollTop > 1);
    }

    const observer = new ResizeObserver(updateFade);
    observer.observe(area);
    observer.observe(list);
    area.addEventListener("scroll", updateFade, { passive: true });
    updateFade();
    return () => {
      area.removeEventListener("scroll", updateFade);
      observer.disconnect();
    };
  }, []);

  return <div className="chat-thread-scroll" ref={scrollArea}><div ref={content}>{children}</div></div>;
}

function ChatThreadRow({ title, pinned, selected, photos, deleteDisabled, onDelete, onSelect, onRename, onPinToggle }: {
  title: string;
  pinned: boolean;
  selected: boolean;
  photos: ChatMessage[];
  deleteDisabled: boolean;
  onDelete: () => void;
  onSelect: () => void;
  onRename: (title: string) => void;
  onPinToggle: () => void;
}) {
  const [draft, setDraft] = useState<string>();
  const menu = useRef<HTMLDetailsElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const popoverId = useId();
  const gallery = useRef<HTMLDialogElement>(null);
  const galleryTitleId = useId();

  function closeMenu() {
    if (menu.current) menu.current.open = false;
    popover.current?.hidePopover?.();
  }

  function beginRename() {
    closeMenu();
    setDraft(title.slice(0, 120));
  }

  const pinMenuAction = <Button type="button" className="desktop-chat-menu-extra"
    onClick={() => { closeMenu(); onPinToggle(); }}>{pinned ? "ピン留めを解除" : "ピン留め"}</Button>;

  const desktopMenuActions = <>
    <Button type="button" className="desktop-chat-menu-extra" variant="danger" disabled={deleteDisabled}
      onClick={() => { closeMenu(); onDelete(); }}>チャットの削除</Button>
    <Button type="button" className="desktop-chat-menu-extra"
      onClick={() => { closeMenu(); gallery.current?.showModal(); }}>共有資料</Button>
  </>;

  if (draft !== undefined) {
    return <li><form className="chat-thread-rename" onSubmit={(event) => {
      event.preventDefault();
      const name = draft.trim();
      if (!name) return;
      onRename(name);
      setDraft(undefined);
    }} onKeyDown={(event) => { if (event.key === "Escape") setDraft(undefined); }}>
      <input aria-label="チャットタイトル" value={draft} maxLength={120} autoFocus onFocus={(event) => event.currentTarget.select()} onChange={(event) => setDraft(event.target.value)}/>
      <button type="submit" disabled={!draft.trim()}>保存</button>
      <button type="button" onClick={() => setDraft(undefined)}>取消</button>
    </form></li>;
  }

  return <li className="chat-thread-row">
    <Button className="chat-thread-title" title={title} aria-current={selected ? "true" : undefined} onClick={onSelect}>{title}</Button>
    <button className="chat-thread-pin" type="button" aria-label={pinned ? "固定を解除" : "固定する"} aria-pressed={pinned}
      title={pinned ? "固定を解除" : "固定する"} onClick={onPinToggle}>📌</button>
    <button className="chat-thread-popover-trigger" type="button" popoverTarget={popoverId}
      aria-label="チャットの操作" title="チャットの操作" onClick={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const panel = popover.current;
        if (!panel) return;
        panel.style.left = `${bounds.right + 8}px`;
        panel.style.top = `${Math.max(4, Math.min(bounds.top, window.innerHeight - 190))}px`;
        panel.style.maxWidth = `${window.innerWidth - bounds.right - 16}px`;
      }}>…</button>
    <div className="surface-panel chat-thread-popover" id={popoverId} popover="auto" ref={popover}>
      {pinMenuAction}
      <Button type="button" onClick={beginRename}>名前の変更</Button>
      {desktopMenuActions}
    </div>
    <details className="chat-thread-menu" name="chat-thread-menu" ref={menu}>
      <summary aria-label="チャットの操作" title="チャットの操作">…</summary>
      {pinMenuAction}
      <button type="button" onClick={beginRename}>名前を変更</button>
      {desktopMenuActions}
    </details>
    <dialog ref={gallery} className="surface-panel memo-dialog chat-shared-gallery" aria-labelledby={galleryTitleId}>
      <div className="panel-title-row">
        <h2 id={galleryTitleId}>共有資料</h2>
        <Button type="button" onClick={() => gallery.current?.close()}>閉じる</Button>
      </div>
      {photos.length ? <ul className="chat-shared-photos">
        {photos.map(({ id, photo, createdAt }) => <li key={id}>
          <img src={photo} alt="チャットに添付した写真"/>
          <time dateTime={createdAt}>{dateTime(createdAt)}</time>
        </li>)}
      </ul> : <p>保存済みの共有写真はありません。</p>}
    </dialog>
  </li>;
}

function ChatPaneDivider({ width, onResize }: { width: number; onResize: (width: number) => void }) {
  const max = 50;
  const drag = useRef<{ x: number; width: number; total: number } | null>(null);

  function resize(value: number) {
    onResize(Math.min(max, Math.max(minChatHistoryWidth, Math.round(value))));
  }

  return <div
    className="chat-pane-divider"
    role="separator"
    tabIndex={0}
    aria-label="チャット履歴の幅"
    aria-controls="chat-thread-list"
    aria-orientation="vertical"
    aria-valuemin={minChatHistoryWidth}
    aria-valuemax={max}
    aria-valuenow={width}
    aria-valuetext={`${width}%`}
    onPointerDown={(event) => {
      const divider = event.currentTarget;
      if (!event.isPrimary || event.button !== 0 || !divider.previousElementSibling) return;
      const total = window.innerWidth;
      const visibleWidth = divider.previousElementSibling.getBoundingClientRect().width;
      divider.setPointerCapture(event.pointerId);
      drag.current = { x: event.clientX, width: visibleWidth * 100 / total, total };
    }}
    onPointerMove={(event) => {
      const start = drag.current;
      if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      resize(start.width + (event.clientX - start.x) * 100 / start.total);
    }}
    onLostPointerCapture={() => { drag.current = null; }}
    onKeyDown={(event) => {
      switch (event.key) {
        case "ArrowLeft": resize(width - 2); break;
        case "ArrowRight": resize(width + 2); break;
        case "Home": resize(minChatHistoryWidth); break;
        case "End": resize(max); break;
        default: return;
      }
      event.preventDefault();
    }}
  />;
}

function AIChat({ title, desktopActions, tank, onAddTank, messages, memory, onMemorySave, onSend, chatStatus, chatError }: { title: string; desktopActions: ReactNode; tank?: Tank; onAddTank: () => void; messages: ChatMessage[]; memory: string; onMemorySave: (tankId: string, note: string) => void; onSend: (text: string, photo?: string) => void; chatStatus: string; chatError: string }) {
  const desktop = useSyncExternalStore(subscribeToDesktopLayout, isDesktopLayout);
  const [input, setInput] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState("");
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [memoryDraft, setMemoryDraft] = useState(memory);
  const messageList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = messageList.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages]);
  useEffect(() => setMemoryDraft(memory), [tank?.id, memory]);
  const ideas = ["最近の水温の変化を教えて", "水換えの記録を振り返りたい", "生体の様子で見るポイントは？"];
  const attachedPhoto = desktop ? photo : "";
  const canSend = Boolean(tank && (input.trim() || attachedPhoto) && !chatStatus && !photoLoading);
  async function choosePhoto(file: File) {
    setPhotoLoading(true);
    setPhotoError("");
    try {
      setPhoto(await imageToData(file, 512));
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : "画像を読み込めませんでした。");
    } finally {
      setPhotoLoading(false);
    }
  }

  function sendMessage(text: string) {
    if (!tank || chatStatus || photoLoading || (!text && !attachedPhoto)) return;
    onSend(text || "この画像で確認できることを教えてください。", attachedPhoto || undefined);
    setInput("");
    setPhoto("");
    setPhotoError("");
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    sendMessage(input.trim());
  }
  return <div className="chat-layout">
    {useOllama && <div className="chat-disclaimer"><span>✳</span><div><b>AIの処理について</b><p>質問と水槽の記録は、開発サーバー経由でOllamaに送信されます。</p></div><i>AI</i></div>}
    <div className="chat-window">
      <header className="desktop-chat-title"><h2 title={title}>{title}</h2>{desktopActions}</header>
      {tank && <details className="chat-memory" open={Boolean(memory)}><summary>この水槽について覚えておくメモ{memory ? "・登録済み" : "・未登録"}</summary><p>次の相談でも確認したい生体や気になる変化を記録します。</p><textarea value={memoryDraft} onChange={(event) => setMemoryDraft(event.target.value)} rows={3} maxLength={1200} placeholder="例：メダカを飼育中。最近、餌を食べる量が少し減った気がする。"/><div className="chat-memory-footer"><small>{memoryDraft.length}/1200文字・この水槽だけに保存</small><Button variant="primary" onClick={() => onMemorySave(tank.id, memoryDraft.trim())}>メモを保存</Button></div></details>}
      <div className="chat-messages" ref={messageList} role="log" aria-label="アクマとの会話">
        {!messages.length && <div className="chat-welcome">
          <span className="chat-avatar" aria-hidden="true">✳</span>
          <h1>{tank ? "水槽について、何を相談しますか？" : "先に水槽を登録してください"}</h1>
          {!tank && <Button type="button" className="desktop-chat-add-tank" variant="primary" onClick={onAddTank}>水槽を登録する</Button>}
          {tank && <div className="prompt-suggestions">
            {ideas.map((idea) => <button key={idea} type="button" disabled={!!chatStatus || photoLoading} onClick={() => sendMessage(idea)}>{idea}</button>)}
          </div>}
        </div>}
        {messages.map((message) => <div className={`chat-message ${message.role}`} key={message.id}>
          {message.role === "assistant" && <span className="chat-avatar" aria-hidden="true">✳</span>}
          <div>
            {message.role === "assistant" && <b>アクマ</b>}
            {desktop && message.role === "user" && message.photo && <img className="chat-shared-image" src={message.photo} alt="添付した写真"/>}
            <p>{message.text}</p>
          </div>
        </div>)}
      </div>
      <div className="chat-composer">
        <ChatStatus status={chatStatus} error={chatError}/>
        {desktop && photoError && <p className="form-error" role="alert">{photoError}</p>}
        {desktop && photoLoading && <p className="muted-copy" role="status">画像を読み込んでいます…</p>}
        {attachedPhoto && <div className="chat-attachment-preview">
          <img src={attachedPhoto} alt="添付する画像のプレビュー"/>
          <Button type="button" onClick={() => setPhoto("")} disabled={photoLoading}>画像を外す</Button>
        </div>}
        <form className="chat-input" onSubmit={submit}>
          {desktop && <>
            <input ref={fileInput} type="file" accept="image/*" hidden onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void choosePhoto(file);
            }}/>
            <button type="button" className="chat-attach-button" aria-label="画像を添付" title="画像を添付"
              disabled={!tank || photoLoading || Boolean(chatStatus)} onClick={() => fileInput.current?.click()}>＋</button>
          </>}
          <input className="mobile-chat-input" value={input} onChange={(event) => setInput(event.target.value)}
            placeholder="アクマに相談する" aria-label="相談内容" disabled={!tank}/>
          <textarea className="desktop-chat-input" rows={1} value={input} onChange={(event) => setInput(event.target.value)}
            placeholder="アクマにメッセージを送る" aria-label="相談内容" disabled={!tank}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }}/>
          <button type="submit" disabled={!canSend} aria-label="送信">↑</button>
        </form>
      </div>
    </div>
  </div>;
}

const waterCharts = [
  { key: "temperature", title: "水温", unit: "°C", color: "#176b61" },
  { key: "ph", title: "pH", unit: "", color: "#91501b" },
] as const;

function recordIntervalLabel(days: number[]) {
  if (days.length < 2) return "間隔を表示するには2日分の記録が必要";
  const intervals = days.slice(1).map((day, index) => day - days[index]);
  const shortest = Math.min(...intervals);
  const longest = Math.max(...intervals);
  if (intervals.length === 1) return `記録間隔 ${shortest}日（1回分）`;
  if (shortest === longest) return shortest === 1 ? "記録間隔 毎日" : `記録間隔 ${shortest}日おき`;
  return `記録間隔 ${shortest}〜${longest}日`;
}

function DataCharts({ tank, records, onAdd }: {
  tank?: Tank;
  records: AquariumRecord[];
  onAdd: () => void;
}) {
  const range = 30;
  const today = new Date();
  const dates = Array.from({ length: range }, (_, index) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - range + 1 + index));
  const recordsByDate = new Map(dates.map((date) => [dayKey(date), [] as AquariumRecord[]]));
  for (const record of records) {
    recordsByDate.get(dayKey(new Date(record.date)))?.push(record);
  }
  const days = dates.map((date) => {
    const entries = recordsByDate.get(dayKey(date)) ?? [];
    return {
      label: `${date.getMonth() + 1}/${date.getDate()}`,
      water: entries.filter(({ kind }) => kind === "water").length,
      measurements: entries.filter(({ kind }) => kind === "measurement").reverse(),
    };
  });

  return <>
    <div className="chart-controls water-chart-controls">
      <span>直近30日間</span>
      <Button onClick={onAdd} disabled={!tank}>＋ 測定を記録</Button>
    </div>
    <div className="water-chart-grid">
      {waterCharts.map(({ key, title, unit, color }) => {
        const points = days.flatMap((day, index) => day.measurements.flatMap((record) => {
          const value = record[key];
          return typeof value === "number" && Number.isFinite(value) ? [{ index, value }] : [];
        }));
        const recordedDays = [...new Set(points.map(({ index }) => index))];
        const values = points.map(({ value }) => value);
        const outsideTemperatures = key === "temperature"
          ? [...new Set(values.filter((value) => value < 15 || value > 28))]
          : [];
        const min = !values.length ? 0 : Math.min(...values);
        const max = values.length ? Math.max(...values) : 1;
        const padding = max === min ? 0.5 : (max - min) * 0.15;
        const low = key === "temperature" ? 15 : min - padding;
        const high = key === "temperature" ? 28 : max + padding;
        const dayWidth = 400 / range;
        const x = (index: number) => 40 + dayWidth * (index + 0.5);
        const y = (value: number) => 110 - 94 * (Math.max(low, Math.min(high, value)) - low) / (high - low);
        const ticks = key === "temperature" ? [15, 20, 25, 28] : [low, (low + high) / 2, high];
        const description = points.length
          ? points.map(({ index, value }) => `${days[index].label} ${value}${unit}`).join("、")
          : "この期間の測定値はありません。";

        return <section className="surface-panel water-chart" key={key}>
          <div className="water-chart-heading">
            <h2>{title}
              {key === "temperature" && <small>{unit}</small>}
              {key === "ph" && points.length > 0 && <small>最新 {points.at(-1)?.value}</small>}
            </h2>
            {points.length > 0 && <span>{recordIntervalLabel(recordedDays)}</span>}
          </div>
          <svg viewBox="0 0 450 136" role="img" aria-label={`${title}、直近${range}日間`} style={{ color }}>
            <desc>{description}</desc>
            {ticks.map((value) => <g key={value}>
              <line x1="40" x2="440" y1={y(value)} y2={y(value)} className="gridline"/>
              {(key === "temperature" || points.length > 0) && <text x="34" y={y(value) + 4} textAnchor="end">{Number(value.toFixed(2))}</text>}
            </g>)}
            {days.map((day, index) => day.water > 0 &&
              <rect key={day.label} x={x(index) - dayWidth / 2} y="16" width={dayWidth} height="94" className="water-chart-band water-change-band"/>)}
            {points.slice(1).map(({ index, value }, pointIndex) => {
              const previous = points[pointIndex];
              return <line key={pointIndex} className="water-chart-line"
                x1={x(previous.index)} y1={y(previous.value)} x2={x(index)} y2={y(value)}
                strokeDasharray={index - previous.index > 1 ? "4 4" : undefined}/>;
            })}
            {points.map(({ index, value }, pointIndex) => <circle key={pointIndex} cx={x(index)} cy={y(value)} r="3.5" fill="currentColor">
              <title>{`${days[index].label} ${value}${unit}`}</title>
            </circle>)}
            {!points.length && <text x="240" y="68" textAnchor="middle">{description}</text>}
            {days.map(({ label }, index) => {
              const showDate = index % 3 === 0 || index === range - 1;
              return <g key={label} className="water-chart-date">
                <line x1={x(index)} x2={x(index)} y1="110" y2={showDate ? 117 : 114}/>
                {showDate && <text x={x(index)} y="129" textAnchor="middle">{label}</text>}
              </g>;
            })}
          </svg>
          {key === "temperature" && outsideTemperatures.length > 0 &&
            <p className="water-temperature-summary">グラフ範囲外の実測値 {outsideTemperatures.join("℃、")}℃</p>}
        </section>;
      })}
    </div>
    <div className="water-chart-key" aria-label="測定グラフの帯">
      <span><i className="water-change-band"/>水換えを記録した日</span>
    </div>
  </>;
}

function Insights({ tank, records, onAddRecord }: { tank?: Tank; records: AquariumRecord[]; onAddRecord: () => void }) {
  const measurements = records.filter((item) => item.kind === "measurement");
  const observations = records.filter((item) => item.kind === "observation");
  const recentMeasurement = measurements[0];
  const latestObservation = observations[0];
  const kinds = ["measurement", "observation", "feeding", "water", "care", "note"] as const;
  return <><PageHeading eyebrow="RECORD SUMMARY · F-14" title="記録の振り返り" description={`${tank?.name ?? "水槽"}の記録と測定値を確認します。`}/><div className="insight-summary surface-panel"><div className="summary-copy"><span className="insight-seal">⌁</span><p className="eyebrow">水槽の記録</p><h2>記録から、<br/><em>変化を振り返る。</em></h2><p>{recentMeasurement ? `直近の測定は水温 ${recentMeasurement.temperature ?? "—"}°C、pH ${recentMeasurement.ph ?? "—"}、硝酸塩 ${recentMeasurement.nitrate ?? "—"} mg/L です。以前の測定値や管理記録とあわせてご確認ください。` : "測定記録はまだありません。水温やpHを測定して記録すると、次回以降に変化を比べられます。"}</p><small>記録された内容をもとに表示しています。</small></div><div className="summary-score"><span>記録件数</span><b>{records.length}</b><small>件</small><button onClick={onAddRecord}>記録を追加 <i>→</i></button></div></div><div className="insight-columns"><section className="surface-panel mission-list"><div className="panel-title-row"><div><p className="eyebrow">RECORDS</p><h2>記録の内訳</h2></div></div>{kinds.map((kind) => <div className="mission-row" key={kind}><span className="mission-check">{kind === "measurement" ? "⌁" : "·"}</span><div><b>{kindLabels[kind]}</b></div><span className="mission-reward">{records.filter((item) => item.kind === kind).length}件</span></div>)}<p className="muted-copy">{latestObservation ? `直近の観察：${shortDate(latestObservation.date)} · ${latestObservation.title}` : "観察記録はまだありません。"}</p></section><section className="surface-panel badge-panel"><div className="panel-title-row"><div><p className="eyebrow">MEASUREMENTS</p><h2>最近の測定</h2></div><span className="mission-count">{measurements.length}件</span></div>{measurements.slice(0, 5).map((item) => <div className="reading-row" key={item.id}><span>{shortDate(item.date)}</span><b>{item.temperature ?? "—"}°C · pH {item.ph ?? "—"}</b><i>測定</i></div>)}{!measurements.length && <p className="muted-copy">測定記録はありません。</p>}</section></div></>;
}

function ProfileSettings({ desktopTheme, onDesktopThemeChange, remindersEnabled, onToggleReminders, onReset }: { desktopTheme: DesktopTheme; onDesktopThemeChange: (theme: DesktopTheme) => void; remindersEnabled: boolean; onToggleReminders: (enabled: boolean) => void; onReset: () => void }) {
  const [units, setUnits] = useState(() => localStorage.getItem("aquma-units-v1") || "metric");
  return <div className="settings-layout profile-settings"><section className="surface-panel settings-group"><p className="eyebrow">PREFERENCES</p><h2>アプリの設定</h2>
    <label className="settings-row desktop-theme-setting">
      <span><b>画面の配色</b></span>
      <select value={desktopTheme} onChange={(event) => onDesktopThemeChange(event.target.value === "dark" ? "dark" : "light")}>
        <option value="light">明るめ</option>
        <option value="dark">濃いめ</option>
      </select>
    </label>
    <div className="settings-row"><span><b>お知らせ</b><small>水換え予定のリマインダー</small></span><label className="switch"><input type="checkbox" aria-label="水換え予定のリマインダー" checked={remindersEnabled} onChange={(e) => onToggleReminders(e.target.checked)}/><i/></label></div><label className="settings-row"><span><b>単位</b><small>水槽寸法・測定値の単位表示</small></span><select value={units} onChange={(e) => { setUnits(e.target.value); localStorage.setItem("aquma-units-v1", e.target.value); }}><option value="metric">メートル法</option><option value="imperial">ヤード・ポンド法</option></select></label><div className="settings-row"><span><b>データ保存</b><small>このブラウザーに保存</small></span><span className="storage-status"><i/> ローカル保存</span></div></section><section className="surface-panel settings-group"><p className="eyebrow">ABOUT AQUMA</p><h2>このアプリについて</h2><div className="about-copy"><Brand/><p>水槽の記録から、変化の理由を見つける。</p><small>バージョン 0.1.0</small><p>水槽と記録はこのブラウザーに保存します。公開版のAI相談にはWebGPU対応の端末とブラウザーが必要です。</p></div><button className="settings-row danger-row" onClick={onReset}><span><b>サンプルデータに戻す</b><small>現在のローカルデータを初期状態に置き換える</small></span><i>↻</i></button></section></div>;
}

function Account({ profile, onBack, onSave, onTitle, onLogout }: { profile: AppData["user"]; onBack: () => void; onSave: (name: string, email: string) => boolean; onTitle: () => void; onLogout?: () => void }) {
  const [name, setName] = useState(profile.name); const [email, setEmail] = useState(profile.email); const [saved, setSaved] = useState(false);
  useEffect(() => { setName(profile.name); setEmail(profile.email); }, [profile.name, profile.email]);
  function submit(event: FormEvent) {
    event.preventDefault();
    const savedName = name.trim(); const savedEmail = email.trim();
    if (!savedName || (savedEmail && !savedEmail.includes("@"))) return;
    if (!onSave(savedName, savedEmail)) return;
    setName(savedName); setEmail(savedEmail); setSaved(true);
  }
  return <><PageHeading eyebrow="PROFILE · F-16" title="プロフィール" action={<Button type="button" className="desktop-settings-back" onClick={onBack}>戻る</Button>}/><form className="surface-panel account-card" onSubmit={submit}><div className="account-banner"><span className="account-avatar">{profile.name.slice(0, 1).toUpperCase()}</span><div><p className="eyebrow">AQUARIUM KEEPER</p><h2>{profile.name}</h2><span>Since {new Date(profile.createdAt).toLocaleDateString("ja-JP", { year: "numeric", month: "long" })}</span></div></div><div className="editor-grid"><label className="field">表示名<input value={name} onChange={(e) => { setName(e.target.value); setSaved(false); }} maxLength={40} required/></label><label className="field">メールアドレス<input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setSaved(false); }}/></label></div><div className="form-footer"><Button type="button" onClick={onTitle}>タイトル画面へ戻る</Button><span/>{saved && <small className="saved-label">保存しました</small>}<Button variant="primary" type="submit">変更を保存</Button></div>{onLogout && <Button type="button" className="mobile-log-out-button" onClick={onLogout}>ログアウト</Button>}</form></>;
}
