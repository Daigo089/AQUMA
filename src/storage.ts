import { createInitialData } from "./data";
import type { AppData, ChatMessage, UserProfile } from "./types";

const DATA_KEY = "aquma-app-data-v1";
const LAST_TANK_KEY = "aquma-last-tank-v1";
const PROFILE_KEY = "aquma-profile-v1";
const CHAT_HISTORY_KEY = "aquma-chat-history-v1";
const CHAT_MEMORY_KEY = "aquma-chat-memory-v1";

export function loadLastTankId(): string | null {
  try {
    return localStorage.getItem(LAST_TANK_KEY);
  } catch {
    return null;
  }
}

export function saveLastTankId(tankId: string | undefined): void {
  try {
    if (tankId) localStorage.setItem(LAST_TANK_KEY, tankId);
    else localStorage.removeItem(LAST_TANK_KEY);
  } catch (error) {
    console.warn("AQUMA last tank could not be saved", error);
  }
}

export function loadChatHistory(): Record<string, ChatMessage[]> {
  try {
    const parsed = JSON.parse(localStorage.getItem(CHAT_HISTORY_KEY) || "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).map(([tankId, value]) => [tankId, Array.isArray(value) ? value.filter((item): item is ChatMessage => !!item && typeof item === "object" && typeof (item as ChatMessage).id === "string" && ((item as ChatMessage).role === "user" || (item as ChatMessage).role === "assistant") && typeof (item as ChatMessage).text === "string" && typeof (item as ChatMessage).createdAt === "string") : []]));
  } catch (error) {
    console.warn("AQUMA chat history could not be read", error);
    return {};
  }
}

export function saveChatHistory(history: Record<string, ChatMessage[]>): boolean {
  try { localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(history)); return true; }
  catch (error) { console.error("AQUMA chat history could not be saved", error); return false; }
}

const CHAT_THREAD_SETTINGS_KEY = "aquma-chat-thread-settings-v1";

export type ChatThreadSettings = { title?: string; pinned?: boolean };

export function loadChatThreadSettings(): Record<string, ChatThreadSettings> {
  try {
    const parsed = JSON.parse(localStorage.getItem(CHAT_THREAD_SETTINGS_KEY) || "{}") as Record<string, ChatThreadSettings | null>;
    return Object.fromEntries(Object.entries(parsed).flatMap(([key, value]) => {
      if (!value || typeof value !== "object") return [];
      return [[key, {
        title: typeof value.title === "string" ? value.title : undefined,
        pinned: value.pinned === true,
      }]];
    }));
  } catch (error) {
    console.warn("AQUMA chat thread settings could not be read", error);
    return {};
  }
}

export function saveChatThreadSettings(settings: Record<string, ChatThreadSettings>): boolean {
  try {
    localStorage.setItem(CHAT_THREAD_SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch (error) {
    console.error("AQUMA chat thread settings could not be saved", error);
    return false;
  }
}

export function loadChatMemories(): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(CHAT_MEMORY_KEY) || "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  } catch (error) {
    console.warn("AQUMA chat memory could not be read", error);
    return {};
  }
}

export function saveChatMemories(memories: Record<string, string>): boolean {
  try { localStorage.setItem(CHAT_MEMORY_KEY, JSON.stringify(memories)); return true; }
  catch (error) { console.error("AQUMA chat memory could not be saved", error); return false; }
}

export function loadProfile(): UserProfile | undefined {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return;
    const profile = JSON.parse(raw) as UserProfile | null;
    if (profile && typeof profile.name === "string" && profile.name.trim() &&
      typeof profile.email === "string" && typeof profile.createdAt === "string") return profile;
  } catch (error) {
    console.warn("AQUMA profile could not be read", error);
  }
}

export function saveProfile(profile: UserProfile): boolean {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    return true;
  } catch (error) {
    console.error("AQUMA profile could not be saved", error);
    return false;
  }
}

export function loadData(): AppData {
  const savedProfile = loadProfile();
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppData;
      if (parsed.version === 1 && Array.isArray(parsed.tanks) && Array.isArray(parsed.records) && parsed.user) {
        const { level: _level, xp: _xp, ...user } = parsed.user as AppData["user"] & { level?: number; xp?: number };
        const records = parsed.records.map((record) => {
          const { xpAwarded: _xpAwarded, ...savedRecord } = record as AppData["records"][number] & { xpAwarded?: number };
          return savedRecord;
        });
        const { xpAwards: _xpAwards, ...data } = parsed as AppData & { xpAwards?: unknown };
        const cleanData = { ...data, user: savedProfile ?? user, records };
        saveData(cleanData);
        return cleanData;
      }
    }
  } catch (error) {
    console.warn("AQUMA local data could not be read", error);
  }
  const initial = createInitialData();
  if (savedProfile) initial.user = savedProfile;
  else initial.showWelcomeNotice = true;
  saveData(initial);
  return initial;
}

export function saveData(data: AppData): void {
  try {
    localStorage.setItem(DATA_KEY, JSON.stringify(data));
  } catch (error) {
    console.error("AQUMA local data could not be saved", error);
  }
}
