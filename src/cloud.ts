import type { AppData } from "./types";

const url = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, "");
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const SESSION_KEY = "aquma-cloud-session-v1";

export interface CloudSession {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  user: { id: string; email?: string; user_metadata?: Record<string, unknown> };
}

type CloudAuthResponse = Omit<CloudSession, "expires_at"> & { expires_at?: number; expires_in?: number };

function toSession(value: CloudAuthResponse): CloudSession {
  return {
    ...value,
    expires_at: value.expires_at ?? Math.floor(Date.now() / 1000) + (value.expires_in ?? 3600),
  };
}

function configured() {
  if (!url || !anonKey) throw new Error("オンライン登録の接続設定がまだありません。");
}

async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  configured();
  const response = await fetch(`${url}${path}`, {
    ...init,
    headers: {
      apikey: anonKey!,
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  const payload = await response.json().catch(() => ({})) as { message?: string; msg?: string; error_description?: string };
  if (!response.ok) throw new Error(payload.message || payload.msg || payload.error_description || "オンラインサービスに接続できませんでした。");
  return payload as T;
}

export async function registerCloudAccount(email: string, password: string, name: string) {
  const result = await request<CloudAuthResponse>("/auth/v1/signup", {
    method: "POST",
    body: JSON.stringify({ email, password, data: { display_name: name } }),
  });
  if (!result.access_token || !result.refresh_token) throw new Error("確認メールを送信しました。メール内のリンクを開いてからログインしてください。");
  return toSession(result);
}

export async function loginCloudAccount(email: string, password: string): Promise<CloudSession> {
  const result = await request<CloudAuthResponse>("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  return toSession(result);
}

export async function sendPasswordReset(email: string) {
  await request<unknown>("/auth/v1/recover", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function loadCloudSession(): CloudSession | null {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null") as CloudSession | null; }
  catch { return null; }
}

export function saveCloudSession(session: CloudSession) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearCloudSession() {
  localStorage.removeItem(SESSION_KEY);
}

export async function refreshCloudSession(session: CloudSession): Promise<CloudSession> {
  const refreshed = await request<Omit<CloudAuthResponse, "user"> & { user?: CloudSession["user"] }>("/auth/v1/token?grant_type=refresh_token", {
    method: "POST",
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  const next = toSession({ ...refreshed, user: refreshed.user ?? session.user });
  saveCloudSession(next);
  return next;
}

async function authenticated<T>(session: CloudSession, operation: (token: string) => Promise<T>): Promise<T> {
  try { return await operation(session.access_token); }
  catch (error) {
    if (session.expires_at && session.expires_at * 1000 > Date.now() + 30_000) throw error;
    const refreshed = await refreshCloudSession(session);
    return operation(refreshed.access_token);
  }
}

export function loadCloudData(session: CloudSession) {
  return authenticated(session, async (token) => {
    const rows = await request<Array<{ data: AppData }>>(`/rest/v1/aquma_user_data?user_id=eq.${encodeURIComponent(session.user.id)}&select=data`, {}, token);
    return rows[0]?.data;
  });
}

export function saveCloudData(session: CloudSession, data: AppData) {
  return authenticated(session, async (token) => {
    await request<unknown>("/rest/v1/aquma_user_data?on_conflict=user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ user_id: session.user.id, data }),
    }, token);
  });
}
