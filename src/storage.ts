import { createInitialData } from "./data";
import type { AppData, ChatMessage } from "./types";

const DATA_KEY = "aquma-app-data-v1";
const SESSION_KEY = "aquma-demo-session-v1";
const INTRO_KEY = "aquma-intro-seen-v1";
const SPLASH_KEY = "aquma-splash-seen-v1";
const CHAT_HISTORY_KEY = "aquma-chat-history-v1";
const CHAT_MEMORY_KEY = "aquma-chat-memory-v1";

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

export function loadData(): AppData {
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppData;
      if (parsed.version === 1 && Array.isArray(parsed.tanks) && Array.isArray(parsed.records) && parsed.user) return parsed;
    }
  } catch (error) {
    console.warn("AQUMA local data could not be read", error);
  }
  const initial = createInitialData();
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

export const isLoggedIn = () => localStorage.getItem(SESSION_KEY) === "demo";
export const signIn = () => localStorage.setItem(SESSION_KEY, "demo");
export const signOut = () => localStorage.removeItem(SESSION_KEY);
export const hasSeenIntro = () => localStorage.getItem(INTRO_KEY) === "yes";
export const markIntroSeen = () => localStorage.setItem(INTRO_KEY, "yes");
export const hasSeenSplash = () => localStorage.getItem(SPLASH_KEY) === "yes";
export const markSplashSeen = () => localStorage.setItem(SPLASH_KEY, "yes");

