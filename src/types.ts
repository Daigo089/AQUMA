export type ScreenId = "F-1" | "F-2" | "F-3" | "F-4" | "F-5" | "F-6" | "F-7" | "F-8" | "F-9" | "F-10" | "F-11" | "F-12" | "F-13" | "F-14" | "F-15" | "F-16";

export type RecordKind = "water" | "care" | "feeding" | "observation" | "measurement" | "note";

export interface Tank {
  id: string;
  name: string;
  style: "forest" | "river" | "ocean";
  size: string;
  lengthCm?: string;
  widthCm?: string;
  heightCm?: string;
  volume: number;
  startedAt: string;
  livestock: string;
  plants: string;
  equipment: string;
  filterType?: string;
  bacteriaProducts?: string;
  waterConditionerProducts?: string;
  description: string;
  photo?: string;
  createdAt: string;
}

export interface AquariumRecord {
  id: string;
  tankId: string;
  kind: RecordKind;
  title: string;
  detail: string;
  date: string;
  temperature?: number;
  ph?: number;
  ammonia?: number;
  nitrite?: number;
  nitrate?: number;
  mood?: "元気" | "少し気になる" | "要観察";
  photo?: string;
  createdAt: string;
  updatedAt: string;
  archived?: boolean;
}

export interface UserProfile {
  name: string;
  email: string;
  level: number;
  xp: number;
  createdAt: string;
}

export interface AppData {
  version: number;
  user: UserProfile;
  tanks: Tank[];
  records: AquariumRecord[];
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
}
