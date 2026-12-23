/**
 * Safe Offline Session Mirror, Saved Quick Accounts (ZERO plaintext passwords),
 * Last-Visited Study Location, and Strict Network-vs-Server-Rejection Classifier.
 */
import type { AuthProfile, StaffAssignment } from './types';
import { ROLE_LABEL_AR } from './utils';

const OFFLINE_SESSION_KEY = 'ims_v4_offline_session_mirror';
const SAVED_ACCOUNTS_KEY = 'ims_v4_saved_accounts';
const LAST_STUDY_PREFIX = 'ims_v4_last_study_';
const MAX_SAVED_ACCOUNTS = 6;

export const AUTH_REJECTED_EVENT = 'ims:auth-rejected';

export interface OfflineSessionMirror {
  profile: AuthProfile;
  assignments: StaffAssignment[];
  savedAt: number;
}

export interface SavedAccountEntry {
  mode: 'student' | 'staff';
  identifier: string;
  name: string;
  roleLabel: string;
  lastUsedAt: number;
}

export interface LastStudyLocation {
  subjectId: string;
  subjectName: string;
  lessonNo: number;
  lessonName: string;
  visitedAt: number;
}

/**
 * Persists a non-secret offline session mirror (profile + assignments ONLY; ZERO passwords/tokens).
 */
export function saveOfflineSessionMirror(profile: AuthProfile, assignments: StaffAssignment[]): void {
  try {
    const cleanProfile: AuthProfile = {
      role: profile.role,
      name: profile.name,
      ...(profile.seat !== undefined ? { seat: profile.seat } : {}),
      ...(profile.class_id !== undefined ? { class_id: profile.class_id } : {}),
      ...(profile.teacher_id !== undefined ? { teacher_id: profile.teacher_id } : {}),
      ...(profile.is_coordinator !== undefined ? { is_coordinator: profile.is_coordinator } : {}),
    };
    const payload: OfflineSessionMirror = {
      profile: cleanProfile,
      assignments: Array.isArray(assignments) ? assignments : [],
      savedAt: Date.now(),
    };
    localStorage.setItem(OFFLINE_SESSION_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export function readOfflineSessionMirror(): OfflineSessionMirror | null {
  try {
    const raw = localStorage.getItem(OFFLINE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineSessionMirror> | null;
    if (!parsed || !parsed.profile || !parsed.profile.role || !parsed.profile.name) return null;
    if (parsed.profile.role === 'student' && !parsed.profile.seat) return null;
    if (parsed.profile.role !== 'student' && !parsed.profile.teacher_id) return null;
    return {
      profile: parsed.profile,
      assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearOfflineSessionMirror(): void {
  try {
    localStorage.removeItem(OFFLINE_SESSION_KEY);
  } catch {
    // ignore
  }
}

/**
 * Saved Quick Accounts on device (stores ONLY identifier + display name + role label; NEVER stores PINs/passwords).
 */
export function listSavedAccounts(): SavedAccountEntry[] {
  try {
    const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is SavedAccountEntry =>
          x &&
          (x.mode === 'student' || x.mode === 'staff') &&
          typeof x.identifier === 'string' &&
          x.identifier.trim().length > 0 &&
          typeof x.name === 'string'
      )
      .sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0))
      .slice(0, MAX_SAVED_ACCOUNTS);
  } catch {
    return [];
  }
}

export function rememberSavedAccount(profile: AuthProfile): SavedAccountEntry[] {
  const mode: 'student' | 'staff' = profile.role === 'student' ? 'student' : 'staff';
  const identifier = mode === 'student' ? String(profile.seat || '').trim() : String(profile.teacher_id || '').trim();
  if (!identifier) return listSavedAccounts();

  const entry: SavedAccountEntry = {
    mode,
    identifier,
    name: profile.name || (mode === 'student' ? 'طالب' : 'معلم'),
    roleLabel: ROLE_LABEL_AR[profile.role] || (mode === 'student' ? 'طالب' : 'معلم'),
    lastUsedAt: Date.now(),
  };

  const existing = listSavedAccounts().filter(
    (a) => !(a.mode === mode && a.identifier.toLowerCase() === identifier.toLowerCase())
  );
  const next = [entry, ...existing].slice(0, MAX_SAVED_ACCOUNTS);
  try {
    localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function removeSavedAccount(mode: 'student' | 'staff', identifier: string): SavedAccountEntry[] {
  const next = listSavedAccounts().filter(
    (a) => !(a.mode === mode && a.identifier.toLowerCase() === identifier.toLowerCase())
  );
  try {
    localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function clearAllSavedAccounts(): void {
  try {
    localStorage.removeItem(SAVED_ACCOUNTS_KEY);
  } catch {
    // ignore
  }
}

/**
 * Last-Visited Study Location ("استكمال المذاكرة من حيث توقفت")
 */
export function saveLastStudyLocation(seat: number, loc: Omit<LastStudyLocation, 'visitedAt'>): void {
  if (!seat || !loc.subjectId || !loc.lessonNo) return;
  try {
    const payload: LastStudyLocation = { ...loc, visitedAt: Date.now() };
    localStorage.setItem(`${LAST_STUDY_PREFIX}${seat}`, JSON.stringify(payload));
  } catch {
    // ignore
  }
}

export function getLastStudyLocation(seat: number): LastStudyLocation | null {
  if (!seat) return null;
  try {
    const raw = localStorage.getItem(`${LAST_STUDY_PREFIX}${seat}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastStudyLocation> | null;
    if (!parsed || !parsed.subjectId || !parsed.lessonNo || !parsed.lessonName) return null;
    return {
      subjectId: parsed.subjectId,
      subjectName: parsed.subjectName || '',
      lessonNo: Number(parsed.lessonNo),
      lessonName: parsed.lessonName,
      visitedAt: Number(parsed.visitedAt || Date.now()),
    };
  } catch {
    return null;
  }
}

/**
 * Strict classifier distinguishing transient network/offline failures (where the user stays safely
 * inside the offline mirror) vs explicit server authentication/account rejections (where the mirror
 * and sensitive cache MUST be wiped immediately and the user signed out).
 */
export function isExplicitAuthRejection(input: unknown): boolean {
  if (!input) return false;

  const obj = typeof input === 'object' ? (input as Record<string, unknown>) : null;
  const status = typeof obj?.status === 'number' ? obj.status : 0;
  const code = String(obj?.code ?? obj?.error_code ?? obj?.error ?? '').toLowerCase().trim();
  const message = String(
    obj?.message ?? obj?.msg ?? obj?.error_description ?? (typeof input === 'string' ? input : '')
  ).toLowerCase();

  // Transient network / offline errors MUST NEVER be treated as explicit server rejection
  if (
    status >= 500 ||
    message.includes('failed to fetch') ||
    message.includes('networkerror') ||
    message.includes('network request failed') ||
    message.includes('load failed') ||
    message.includes('timeout') ||
    message.includes('aborterror') ||
    message.includes('internet') ||
    message.includes('err_name_not_resolved') ||
    message.includes('offline')
  ) {
    return false;
  }

  const explicitCodes = new Set([
    'user_banned',
    'account_disabled',
    'account_inactive',
    'invalid_grant',
    'refresh_token_not_found',
    'refresh_token_already_used',
    'session_not_found',
    'user_not_found',
  ]);

  if (code && explicitCodes.has(code)) return true;

  if (
    message.includes('user_banned') ||
    message.includes('user is banned') ||
    message.includes('account_disabled') ||
    message.includes('invalid_grant') ||
    message.includes('invalid refresh token') ||
    message.includes('refresh token not found') ||
    message.includes('حسابك موقوف') ||
    message.includes('هذا الحساب موقوف') ||
    message.includes('تم إيقاف هذا الحساب')
  ) {
    return true;
  }

  if (status === 403 && obj?.auth === true) {
    return true;
  }

  return false;
}

export function emitAuthRejected(reason?: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(AUTH_REJECTED_EVENT, { detail: { reason } }));
  } catch {
    // ignore
  }
}
