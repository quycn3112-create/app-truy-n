import { UserAccount } from '../types';

const STORAGE_KEY_ACCOUNTS = 'tltt_user_accounts_v2';
const STORAGE_KEY_SESSION = 'tltt_active_session_v2';

export const AVATAR_COLORS = [
  '#0068B7',
  '#9B1821',
  '#116B55',
  '#B46910',
  '#244C8F',
  '#3B4D2B',
];

/**
 * Băm mật khẩu cục bộ (dùng SHA-256 khi có crypto.subtle, có cơ chế dự phòng cho môi trường Offline HTTP).
 */
export async function hashPasswordLocal(password: string, salt = 'tltt_internal_v1'): Promise<string> {
  const input = `${salt}::${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const data = new TextEncoder().encode(input);
      const digest = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // fallback below
    }
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
  }
  return `fb_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function verifyPasswordLocal(password: string, storedHash: string): Promise<boolean> {
  const hashed = await hashPasswordLocal(password);
  if (hashed === storedHash) return true;
  if (storedHash.startsWith('plain_default:') && storedHash.slice(14) === password) {
    return true;
  }
  return false;
}

export const DEFAULT_USER_ACCOUNTS: UserAccount[] = [
  {
    id: 'acc-default-1',
    username: 'canbo',
    passwordHash: 'plain_default:123456',
    fullName: 'Nguyễn Văn Minh',
    unit: 'Ban Tuyên huấn — Đơn vị',
    avatarColor: '#0068B7',
    createdAt: '2026-01-01 08:00',
  },
];

export function loadAccounts(): UserAccount[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ACCOUNTS);
    if (raw) {
      const parsed = JSON.parse(raw) as UserAccount[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_USER_ACCOUNTS;
}

export function saveAccounts(accounts: UserAccount[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_ACCOUNTS, JSON.stringify(accounts));
  } catch {
    // ignore
  }
}

export interface StoredSession {
  userId: string;
  remember: boolean;
  signedInAt: string;
}

export function loadStoredSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SESSION) || sessionStorage.getItem(STORAGE_KEY_SESSION);
    if (!raw) return null;
    return JSON.parse(raw) as StoredSession;
  } catch {
    return null;
  }
}

export function persistSession(session: StoredSession | null): void {
  try {
    localStorage.removeItem(STORAGE_KEY_SESSION);
    sessionStorage.removeItem(STORAGE_KEY_SESSION);
    if (!session) return;
    const serialized = JSON.stringify(session);
    if (session.remember) {
      localStorage.setItem(STORAGE_KEY_SESSION, serialized);
    } else {
      sessionStorage.setItem(STORAGE_KEY_SESSION, serialized);
    }
  } catch {
    // ignore
  }
}

export function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
