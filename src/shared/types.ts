export interface Region {
  id: number;
  name: string;
  nameEn: string;
  sortOrder: number;
  color: string;
}

export interface Supervisor {
  id: number;
  name: string;
  phone: string;
  regionId: number | null;
  active: boolean;
  notes: string;
}

export interface Branch {
  code: string;
  name: string;
  nameEn: string;
  regionId: number | null;
  supervisorId: number | null;
  sortOrder: number;
  active: boolean;
  city: string;
  otoName: string;
  inOto: boolean;
  updatedAt: string;
}

export type RecipientKind = 'person' | 'group';

export interface Recipient {
  id: number;
  name: string;
  jid: string;
  kind: RecipientKind;
  /** 'summary' and/or 'region:<id>' image keys */
  images: string[];
  active: boolean;
  sendCaption: boolean;
}

export interface BranchRow {
  code: string;
  name: string;
  supervisor: string;
  atBranch: number;
  completed: number;
  rejected: number;
}

export interface Totals {
  atBranch: number;
  completed: number;
  rejected: number;
}

export interface RegionReport {
  id: number;
  name: string;
  rows: BranchRow[];
  totals: Totals;
}

export interface ReportData {
  slot: string; // ISO datetime with zone offset
  date: string; // yyyy-MM-dd
  time: string; // HH:mm
  completedStart: string;
  rejectedStart: string;
  timezone: string;
  regions: RegionReport[];
  totals: Totals;
  unmapped: BranchRow[];
  source: 'live' | 'sample';
}

export interface ReportRun {
  id: number;
  slot: string;
  trigger: 'schedule' | 'manual' | 'catchup';
  status: 'running' | 'rendered' | 'sent' | 'partial' | 'failed' | 'skipped';
  templateId: string;
  totals: Totals | null;
  imageKeys: string[];
  error: string;
  createdAt: string;
  finishedAt: string | null;
  deliveriesSent: number;
  deliveriesFailed: number;
}

export interface Delivery {
  id: number;
  runId: number;
  recipientId: number | null;
  recipientName: string;
  jid: string;
  imageKey: string;
  status: 'pending' | 'sent' | 'failed';
  messageId: string;
  attempts: number;
  error: string;
  sentAt: string | null;
}

export interface ActivityEntry {
  id: number;
  at: string;
  level: 'info' | 'warn' | 'error' | 'success';
  category: string;
  message: string;
  meta: Record<string, unknown> | null;
}

export interface TestResult {
  ok: boolean;
  message: string;
  details?: Record<string, unknown>;
  durationMs?: number;
}

export interface TemplateInfo {
  id: string;
  name: string;
  nameAr: string;
  description: string;
  colors: import('./settings.js').ReportColors;
}

export interface FontInfo {
  id: string;
  name: string;
}

export type UserRole = 'admin' | 'user';

export interface User {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  /** Screens this user may open; null = every screen. Ignored for administrators. */
  screens: string[] | null;
  createdAt: string;
  lastLoginAt: string | null;
}
