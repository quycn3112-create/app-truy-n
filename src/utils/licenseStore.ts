export const TRIAL_DAYS = 7;
export const TRIAL_DURATION_MS = TRIAL_DAYS * 24 * 60 * 60 * 1000;

export const LICENSE_PREFIX = 'BTTT';
export const LICENSE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

const LICENSE_STORAGE_KEY = 'bttt_license_state_v1';
const LICENSE_BACKUP_KEY = 'bttt_app_telemetry_v1';
const LICENSE_SALT = 'BTTT::VN-RADIO-STUDIO::PERMANENT-2026::9F4C7E2A';

export type LicenseStatus = 'trial' | 'expired' | 'licensed';

export interface LicenseState {
  firstLaunchAt: number;
  lastSeenAt: number;
  activatedKey: string | null;
  activatedAt: number | null;
}

export interface LicenseSnapshot {
  status: LicenseStatus;
  trialDays: number;
  daysRemaining: number;
  hoursRemaining: number;
  remainingMs: number;
  firstLaunchAt: number;
  expiresAt: number;
  activatedKey: string | null;
  maskedKey: string | null;
  activatedAt: number | null;
  clockTampered: boolean;
}

function avalanche32(x: number): number {
  let h = x >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function fnv1a32(input: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return avalanche32(hash);
}

export function computeLicenseSignature(seg1: string, seg2: string, seg3: string): string {
  const payload = `${LICENSE_PREFIX}-${seg1}-${seg2}-${seg3}|${LICENSE_SALT}`;
  const seeds = [0x811c9dc5, 0x9e3779b1, 0x85ebca77, 0xc2b2ae3d];
  let out = '';
  for (let i = 0; i < 4; i += 1) {
    const h = fnv1a32(`${payload}#${i}`, seeds[i]);
    const idx = h % LICENSE_ALPHABET.length;
    out += LICENSE_ALPHABET[idx];
  }
  return out;
}

export function normalizeLicenseKey(raw: string): string {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';

  const withoutPrefix = cleaned.startsWith(LICENSE_PREFIX)
    ? cleaned.slice(LICENSE_PREFIX.length)
    : cleaned;

  const trimmed = withoutPrefix.slice(0, 16);
  const chunks: string[] = [];
  for (let i = 0; i < trimmed.length; i += 4) {
    chunks.push(trimmed.slice(i, i + 4));
  }
  return [LICENSE_PREFIX, ...chunks].join('-');
}

export function formatLicenseKeyInput(raw: string): string {
  const upper = String(raw || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!upper.replace(/-/g, '')) return '';
  return normalizeLicenseKey(upper);
}

export function validateLicenseKey(raw: string): boolean {
  const normalized = normalizeLicenseKey(raw);
  const parts = normalized.split('-');
  if (parts.length !== 5) return false;
  const [prefix, seg1, seg2, seg3, sig] = parts;
  if (prefix !== LICENSE_PREFIX) return false;
  if (seg1.length !== 4 || seg2.length !== 4 || seg3.length !== 4 || sig.length !== 4) {
    return false;
  }
  if (seg1[0] !== 'V') return false;

  const allBody = `${seg1}${seg2}${seg3}${sig}`;
  for (let i = 0; i < allBody.length; i += 1) {
    if (!LICENSE_ALPHABET.includes(allBody[i])) {
      return false;
    }
  }

  return computeLicenseSignature(seg1, seg2, seg3) === sig;
}

export function maskLicenseKey(raw: string | null): string | null {
  if (!raw) return null;
  const normalized = normalizeLicenseKey(raw);
  const parts = normalized.split('-');
  if (parts.length !== 5) return normalized;
  return `${parts[0]}-${parts[1]}-****-****-${parts[4]}`;
}

function isValidTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 1_700_000_000_000;
}

function sanitizeLicenseState(raw: unknown, now = Date.now()): LicenseState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<LicenseState>;
  const firstLaunchAt = isValidTimestamp(obj.firstLaunchAt) ? obj.firstLaunchAt : now;
  const lastSeenAt = isValidTimestamp(obj.lastSeenAt)
    ? Math.max(obj.lastSeenAt, firstLaunchAt)
    : Math.max(now, firstLaunchAt);
  const activatedKey =
    typeof obj.activatedKey === 'string' && validateLicenseKey(obj.activatedKey)
      ? normalizeLicenseKey(obj.activatedKey)
      : null;
  const activatedAt = activatedKey
    ? isValidTimestamp(obj.activatedAt)
      ? obj.activatedAt
      : now
    : null;

  return {
    firstLaunchAt,
    lastSeenAt,
    activatedKey,
    activatedAt,
  };
}

export function mergeLicenseStates(
  a: LicenseState | null,
  b: LicenseState | null,
  now = Date.now(),
): LicenseState {
  if (!a && !b) {
    return {
      firstLaunchAt: now,
      lastSeenAt: now,
      activatedKey: null,
      activatedAt: null,
    };
  }
  if (!a && b) {
    return {
      firstLaunchAt: Math.min(b.firstLaunchAt, now),
      lastSeenAt: Math.max(b.lastSeenAt, now),
      activatedKey: b.activatedKey,
      activatedAt: b.activatedAt,
    };
  }
  if (a && !b) {
    return {
      firstLaunchAt: Math.min(a.firstLaunchAt, now),
      lastSeenAt: Math.max(a.lastSeenAt, now),
      activatedKey: a.activatedKey,
      activatedAt: a.activatedAt,
    };
  }

  const left = a as LicenseState;
  const right = b as LicenseState;
  const activatedKey = left.activatedKey || right.activatedKey || null;
  const activatedAt = left.activatedKey
    ? left.activatedAt || now
    : right.activatedKey
      ? right.activatedAt || now
      : null;

  return {
    firstLaunchAt: Math.min(left.firstLaunchAt, right.firstLaunchAt, now),
    lastSeenAt: Math.max(left.lastSeenAt, right.lastSeenAt, now),
    activatedKey,
    activatedAt,
  };
}

function readLocalKey(key: string, now: number): LicenseState | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return sanitizeLicenseState(JSON.parse(raw), now);
  } catch {
    return null;
  }
}

export function saveLocalLicenseState(state: LicenseState): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const serialized = JSON.stringify(state);
    window.localStorage.setItem(LICENSE_STORAGE_KEY, serialized);
    window.localStorage.setItem(LICENSE_BACKUP_KEY, serialized);
  } catch {
    // Ignore storage quota errors in restricted webviews.
  }
}

export function loadLocalLicenseState(now = Date.now()): LicenseState {
  const primary = readLocalKey(LICENSE_STORAGE_KEY, now);
  const backup = readLocalKey(LICENSE_BACKUP_KEY, now);
  const merged = mergeLicenseStates(primary, backup, now);
  saveLocalLicenseState(merged);
  return merged;
}

export function computeLicenseSnapshot(state: LicenseState, now = Date.now()): LicenseSnapshot {
  const expiresAt = state.firstLaunchAt + TRIAL_DURATION_MS;
  const clockTampered = now < state.lastSeenAt - 5 * 60 * 1000;

  if (state.activatedKey && validateLicenseKey(state.activatedKey)) {
    return {
      status: 'licensed',
      trialDays: TRIAL_DAYS,
      daysRemaining: Number.POSITIVE_INFINITY,
      hoursRemaining: Number.POSITIVE_INFINITY,
      remainingMs: Number.POSITIVE_INFINITY,
      firstLaunchAt: state.firstLaunchAt,
      expiresAt,
      activatedKey: state.activatedKey,
      maskedKey: maskLicenseKey(state.activatedKey),
      activatedAt: state.activatedAt,
      clockTampered: false,
    };
  }

  const effectiveNow = Math.max(now, state.lastSeenAt);
  const elapsedMs = Math.max(0, effectiveNow - state.firstLaunchAt);
  const remainingMs = Math.max(0, TRIAL_DURATION_MS - elapsedMs);
  const status: LicenseStatus = remainingMs > 0 ? 'trial' : 'expired';

  return {
    status,
    trialDays: TRIAL_DAYS,
    daysRemaining: remainingMs > 0 ? Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000))) : 0,
    hoursRemaining: remainingMs > 0 ? Math.max(1, Math.ceil(remainingMs / (60 * 60 * 1000))) : 0,
    remainingMs,
    firstLaunchAt: state.firstLaunchAt,
    expiresAt,
    activatedKey: null,
    maskedKey: null,
    activatedAt: null,
    clockTampered,
  };
}

export function getCurrentLicenseSnapshot(now = Date.now()): LicenseSnapshot {
  const state = loadLocalLicenseState(now);
  return computeLicenseSnapshot(state, now);
}

export async function syncLicenseWithHost(): Promise<LicenseSnapshot> {
  const now = Date.now();
  const localState = loadLocalLicenseState(now);

  try {
    const getRes = await fetch('/api/license/state', {
      method: 'GET',
      cache: 'no-store',
    });
    let hostState: LicenseState | null = null;
    if (getRes.ok) {
      const data = await getRes.json();
      hostState = sanitizeLicenseState(data?.state ?? data, now);
    }

    const merged = mergeLicenseStates(localState, hostState, now);
    saveLocalLicenseState(merged);

    await fetch('/api/license/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(merged),
    }).catch(() => {});

    return computeLicenseSnapshot(merged, now);
  } catch {
    return computeLicenseSnapshot(localState, now);
  }
}

export async function activateLicenseKey(rawKey: string): Promise<{
  ok: boolean;
  message: string;
  snapshot: LicenseSnapshot;
}> {
  const now = Date.now();
  const current = loadLocalLicenseState(now);
  const normalized = normalizeLicenseKey(rawKey);

  if (!normalized || normalized.length < 10) {
    return {
      ok: false,
      message: 'Vui lòng nhập đầy đủ mã bản quyền (định dạng BTTT-XXXX-XXXX-XXXX-XXXX).',
      snapshot: computeLicenseSnapshot(current, now),
    };
  }

  if (!validateLicenseKey(normalized)) {
    return {
      ok: false,
      message: 'Mã bản quyền không hợp lệ hoặc đã bị sai ký tự. Vui lòng kiểm tra lại.',
      snapshot: computeLicenseSnapshot(current, now),
    };
  }

  const nextState: LicenseState = {
    firstLaunchAt: current.firstLaunchAt,
    lastSeenAt: Math.max(current.lastSeenAt, now),
    activatedKey: normalized,
    activatedAt: now,
  };

  saveLocalLicenseState(nextState);

  try {
    await fetch('/api/license/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(nextState),
    });
  } catch {
    // Local persistence already succeeded; host sync will catch up next launch.
  }

  return {
    ok: true,
    message: 'Kích hoạt bản quyền vĩnh viễn thành công!',
    snapshot: computeLicenseSnapshot(nextState, now),
  };
}
