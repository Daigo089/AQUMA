import type { TankIconId } from "./tankIcons";

export type ScreenId = "F-1" | "F-2" | "F-7" | "F-8" | "F-9" | "F-10" | "F-11" | "F-12" | "F-13" | "F-14" | "F-16" | "F-17" | "F-18" | "F-19" | "F-20";

export type RecordKind = "water" | "care" | "feeding" | "observation" | "measurement" | "note";

export type CareTask = "filter" | "algae" | "substrate" | "plants" | "equipment" | "other";

export type TankWaterType = "freshwater" | "saltwater";

export type CalendarRepeatFrequency = "daily" | "weekly" | "biweekly" | "monthly" | "yearly" | "custom";

export interface CalendarPlan {
  title: string;
  notes?: string;
  notify?: boolean;
  repeatFrequency?: CalendarRepeatFrequency;
  repeatEveryDays?: number;
}

export interface Tank {
  id: string;
  name: string;
  nameReading?: string;
  waterType?: TankWaterType;
  icon?: TankIconId;
  iconPhoto?: string;
  style: "forest" | "river" | "ocean";
  size: string;
  lengthCm?: string;
  widthCm?: string;
  heightCm?: string;
  volume: number;
  startedAt: string;
  nextWaterChangeDate?: string;
  calendarPlans?: Record<string, CalendarPlan | string>;
  dismissedWaterChangeRecord?: string;
  livestock: string;
  livestockItems?: Array<{ id: string; name: string; temperatureMin?: number; temperatureMax?: number }>;
  plants: string;
  equipment: string;
  otherEquipmentItems?: Array<{ id: string; name: string; details: string }>;
  filterType?: string;
  filterPresent?: boolean;
  filterDetails?: string;
  heaterPresent?: boolean;
  heaterDetails?: string;
  airPumpPresent?: boolean;
  airPumpDetails?: string;
  lightingPresent?: boolean;
  lightingDetails?: string;
  thermometerPresent?: boolean;
  thermometerDetails?: string;
  bacteriaProductsPresent?: boolean;
  bacteriaProducts?: string;
  chlorineRemoverPresent?: boolean;
  chlorineRemoverProduct?: string;
  waterConditionerPresent?: boolean;
  waterConditionerProducts?: string;
  description: string;
  photo?: string;
  createdAt: string;
}

export interface AquariumRecord {
  id: string;
  tankId: string;
  kind: RecordKind;
  careTask?: CareTask;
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
  createdAt: string;
}

export interface AppData {
  version: number;
  showWelcomeNotice?: boolean;
  user: UserProfile;
  tanks: Tank[];
  records: AquariumRecord[];
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  photo?: string;
  createdAt: string;
}
