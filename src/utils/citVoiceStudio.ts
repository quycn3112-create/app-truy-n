/**
 * Tích hợp mã nguồn mở CIT Voice Studio (https://github.com/Cuongyd196/cit-voice-studio)
 * Giấy phép: Apache-2.0 License (Copyright Cuongyd196 / VieNeu-TTS v3 Turbo)
 *
 * Bao gồm các thành phần cốt lõi chuyển thể chuẩn từ CIT Voice Studio:
 *   1. Bộ phân tích thẻ ngắt nghỉ [nghỉ 1s], [nghỉ 0.5s], [nghỉ 500ms], [pause 2s] (từ src/vieneu_utils/pause_tags.py)
 *   2. Từ điển phát âm tùy chỉnh bảo vệ thẻ [...] & 18 mục mặc định (từ src/vieneu_utils/pronunciation.py & docs/tu-dien/)
 *   3. Danh mục 25 giọng tiếng Việt chuẩn VieNeu-TTS v3 Turbo (từ src/vieneu/assets/voices_v3_turbo.json)
 *   4. Kết nối trực tiếp máy chủ API cục bộ CIT Voice Studio (http://127.0.0.1:8001: /health, /voices, /api/tts/generate)
 */

export const CIT_DEFAULT_API_URL = 'http://127.0.0.1:8001';
const CIT_API_CONFIG_KEY = 'radio_cit_voice_studio_config_v1';
const CIT_DICT_STORAGE_KEY = 'radio_cit_pronunciation_dict_v1';

// =========================================================================
// 1. THẺ NGẮT NGHỈ CIT VOICE STUDIO (src/vieneu_utils/pause_tags.py)
// =========================================================================

export const CIT_DEFAULT_PAUSE_S = 1.0;
export const CIT_MAX_PAUSE_S = 10.0;

// Khớp chính xác regex của CIT Voice Studio: [nghỉ 1s], [nghỉ 0.5s], [nghỉ 500ms], [nghỉ 2 giây], [pause 2s], [nghỉ]
const PAUSE_TAG_RE = /\[\s*(?:nghỉ|nghi|pause)(?![^\W\d_])([^\]]*)\]/gi;
const PAUSE_ARG_RE = /^\s*(\d+(?:[.,]\d+)?)\s*(ms|s|giây|giay|sec|seconds?)?\s*$/i;

export const CIT_PAUSE_TAG_PRESETS = [
  { tag: '[nghỉ 0.5s]', label: 'Nghỉ 0.5s' },
  { tag: '[nghỉ 1s]', label: 'Nghỉ 1s' },
  { tag: '[nghỉ 2s]', label: 'Nghỉ 2s' },
] as const;

export function parseCitPauseArg(arg: string): number {
  const trimmed = (arg || '').trim();
  if (!trimmed) return CIT_DEFAULT_PAUSE_S;
  const match = PAUSE_ARG_RE.exec(trimmed);
  if (!match) return 0;
  let value = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(value)) return 0;
  if ((match[2] || '').toLowerCase() === 'ms') {
    value /= 1000;
  }
  return Math.min(Math.max(value, 0), CIT_MAX_PAUSE_S);
}

export function hasCitPauseTags(text: string): boolean {
  if (!text) return false;
  PAUSE_TAG_RE.lastIndex = 0;
  return PAUSE_TAG_RE.test(text);
}

export interface CitPauseSegment {
  text: string;
  pauseSec: number;
}

/**
 * Tách văn bản thành danh sách các đoạn kèm thời lượng nghỉ phía sau (tương đương split_pauses() của CIT Voice Studio).
 * Nếu hai thẻ nghỉ đứng cạnh nhau, cộng dồn thời lượng nghỉ vào đoạn trước đó.
 */
export function splitCitPauseTags(text: string): CitPauseSegment[] {
  const out: CitPauseSegment[] = [];
  PAUSE_TAG_RE.lastIndex = 0;
  let pos = 0;
  let match: RegExpExecArray | null;

  while ((match = PAUSE_TAG_RE.exec(text)) !== null) {
    const seg = text.slice(pos, match.index).trim();
    const pause = parseCitPauseArg(match[1] || '');
    if (!seg && out.length > 0) {
      out[out.length - 1] = {
        text: out[out.length - 1].text,
        pauseSec: Math.min(CIT_MAX_PAUSE_S * 2, out[out.length - 1].pauseSec + pause),
      };
    } else {
      out.push({ text: seg, pauseSec: pause });
    }
    pos = match.index + match[0].length;
  }

  const tail = text.slice(pos).trim();
  if (tail || out.length === 0) {
    out.push({ text: tail, pauseSec: 0 });
  }
  return out;
}

// =========================================================================
// 2. TỪ ĐIỂN PHÁT ÂM CIT VOICE STUDIO (src/vieneu_utils/pronunciation.py)
// =========================================================================

export interface CitPronunciationEntry {
  id: string;
  word: string;
  reading: string;
  matchCase: boolean;
}

// 18 mục từ điển chuẩn từ docs/tu-dien/tu-dien-viet-tat-va-cong-nghe.csv + SGK của CIT Voice Studio
export const CIT_DEFAULT_PRONUNCIATION_ENTRIES: CitPronunciationEntry[] = [
  { id: 'cit-ubnd', word: 'UBND', reading: 'ủy ban nhân dân', matchCase: true },
  { id: 'cit-tphcm', word: 'TP.HCM', reading: 'thành phố Hồ Chí Minh', matchCase: true },
  { id: 'cit-csgt', word: 'CSGT', reading: 'cảnh sát giao thông', matchCase: true },
  { id: 'cit-thpt', word: 'THPT', reading: 'trung học phổ thông', matchCase: true },
  { id: 'cit-vnd', word: 'VNĐ', reading: 'việt nam đồng', matchCase: true },
  { id: 'cit-ktx', word: 'KTX', reading: 'ký túc xá', matchCase: true },
  { id: 'cit-sgk', word: 'SGK', reading: 'sách giáo khoa', matchCase: true },
  { id: 'cit-zalo', word: 'Zalo', reading: 'da lô', matchCase: false },
  { id: 'cit-chatgpt', word: 'ChatGPT', reading: 'chát gi pi ti', matchCase: false },
  { id: 'cit-tiktok', word: 'TikTok', reading: 'tích tốc', matchCase: false },
  { id: 'cit-zerotts', word: 'ZeroTTS', reading: 'di rô ti ti ét', matchCase: false },
  { id: 'cit-turbo', word: 'Turbo', reading: 'tua bô', matchCase: false },
  { id: 'cit-mb', word: 'MB', reading: 'mê ga bai', matchCase: true },
  { id: 'cit-gb', word: 'GB', reading: 'gi ga bai', matchCase: true },
  { id: 'cit-cpu', word: 'CPU', reading: 'xi pi diu', matchCase: true },
  { id: 'cit-gpu', word: 'GPU', reading: 'gi pi diu', matchCase: true },
  { id: 'cit-usb', word: 'USB', reading: 'diu ét bi', matchCase: true },
  { id: 'cit-pdf', word: 'PDF', reading: 'pi đi ép', matchCase: true },
  { id: 'cit-mp3', word: 'MP3', reading: 'em pi ba', matchCase: true },
];

const PROTECTED_TAG_RE = /(\[[^\]]+\]|<\|emotion_\d+\|>)/g;

function escapeRegexChars(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Áp dụng từ điển phát âm chuẩn CIT Voice Studio:
 * - Bảo vệ toàn bộ thẻ [nghỉ Xs], [cười]... không bao giờ bị thay nhầm
 * - Thử từ dài trước từ ngắn
 * - Khớp nguyên từ theo ranh giới chữ cái/chữ số Unicode tiếng Việt
 * - Hỗ trợ phân biệt chữ HOA/thường (matchCase)
 */
export function applyCitPronunciationDict(
  text: string,
  entries?: CitPronunciationEntry[]
): string {
  const list = (entries ?? loadCitPronunciationDict()).filter(
    (e) => e.word.trim() && e.reading.trim()
  );
  if (!text || list.length === 0) return text;

  const exactMap = new Map<string, string>();
  const foldedMap = new Map<string, string>();
  for (const e of list) {
    const w = e.word.trim();
    const r = e.reading.trim().replace(/\s+/g, ' ');
    if (e.matchCase) exactMap.set(w, r);
    else foldedMap.set(w.toLowerCase(), r);
  }

  // Sắp xếp từ dài trước từ ngắn
  const ordered = [...list].sort((a, b) => b.word.trim().length - a.word.trim().length);
  const alts = ordered.map((e) => escapeRegexChars(e.word.trim()));
  if (alts.length === 0) return text;

  // Ranh giới nguyên từ Unicode (chữ cái tiếng Việt & số)
  const wordRe = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alts.join('|')})(?![\\p{L}\\p{N}_])`, 'giu');

  const parts = text.split(PROTECTED_TAG_RE);
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i].replace(wordRe, (matched) => {
      const exactHit = exactMap.get(matched);
      if (exactHit !== undefined) return exactHit;
      const foldedHit = foldedMap.get(matched.toLowerCase());
      if (foldedHit !== undefined) return foldedHit;
      return matched;
    });
  }
  return parts.join('');
}

export function loadCitPronunciationDict(): CitPronunciationEntry[] {
  if (typeof window === 'undefined') return CIT_DEFAULT_PRONUNCIATION_ENTRIES;
  try {
    const raw = window.localStorage.getItem(CIT_DICT_STORAGE_KEY);
    if (!raw) return CIT_DEFAULT_PRONUNCIATION_ENTRIES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return CIT_DEFAULT_PRONUNCIATION_ENTRIES;
    return parsed
      .filter((x) => x && typeof x.word === 'string' && typeof x.reading === 'string')
      .map((x, idx) => ({
        id: typeof x.id === 'string' && x.id ? x.id : `dict-${idx}`,
        word: x.word.trim(),
        reading: x.reading.trim(),
        matchCase: typeof x.matchCase === 'boolean' ? x.matchCase : true,
      }))
      .filter((x) => x.word && x.reading);
  } catch {
    return CIT_DEFAULT_PRONUNCIATION_ENTRIES;
  }
}

export function saveCitPronunciationDict(entries: CitPronunciationEntry[]): CitPronunciationEntry[] {
  const cleaned = entries
    .map((x, idx) => ({
      id: x.id || `dict-${Date.now()}-${idx}`,
      word: x.word.trim(),
      reading: x.reading.trim().replace(/\s+/g, ' '),
      matchCase: Boolean(x.matchCase),
    }))
    .filter((x) => x.word && x.reading);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CIT_DICT_STORAGE_KEY, JSON.stringify(cleaned));
    } catch {
      // ignore storage quota errors
    }
  }
  return cleaned;
}

// Bộ từ điển mở rộng chuyên dụng cho phát thanh, hành chính, quân sự Việt Nam
export const CIT_BROADCAST_PRESET_ENTRIES: CitPronunciationEntry[] = [
  { id: 'cit-dc', word: 'Đ/c', reading: 'đồng chí', matchCase: false },
  { id: 'cit-hdnd', word: 'HĐND', reading: 'hội đồng nhân dân', matchCase: true },
  { id: 'cit-ubmttq', word: 'UBMTTQ', reading: 'ủy ban mặt trận tổ quốc', matchCase: true },
  { id: 'cit-qdnd', word: 'QĐND', reading: 'quân đội nhân dân', matchCase: true },
  { id: 'cit-llvt', word: 'LLVT', reading: 'lực lượng vũ trang', matchCase: true },
  { id: 'cit-bqp', word: 'BQP', reading: 'bộ quốc phòng', matchCase: true },
  { id: 'cit-tcct', word: 'TCCT', reading: 'tổng cục chính trị', matchCase: true },
  { id: 'cit-bch', word: 'BCH', reading: 'ban chỉ huy', matchCase: true },
  { id: 'cit-pccc', word: 'PCCC', reading: 'phòng cháy chữa cháy', matchCase: true },
  { id: 'cit-atgt', word: 'ATGT', reading: 'an toàn giao thông', matchCase: true },
  { id: 'cit-antt', word: 'ANTT', reading: 'an ninh trật tự', matchCase: true },
  { id: 'cit-bhxh', word: 'BHXH', reading: 'bảo hiểm xã hội', matchCase: true },
  { id: 'cit-bhyt', word: 'BHYT', reading: 'bảo hiểm y tế', matchCase: true },
  { id: 'cit-cntt', word: 'CNTT', reading: 'công nghệ thông tin', matchCase: true },
  { id: 'cit-tw', word: 'TW', reading: 'trung ương', matchCase: true },
  { id: 'cit-vov', word: 'VOV', reading: 'đài tiếng nói việt nam', matchCase: true },
];

function escapeCsvCell(val: string): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Xuất từ điển phát âm ra CSV chuẩn UTF-8 BOM (mở bằng Excel tiếng Việt không lỗi font,
 * tương thích 100% định dạng CSV của CIT Voice Studio).
 */
export function exportCitDictToCsv(entries: CitPronunciationEntry[]): string {
  const header = 'tu_goc,cach_doc,phan_biet_hoa_thuong';
  const rows = entries.map(
    (e) => `${escapeCsvCell(e.word)},${escapeCsvCell(e.reading)},${e.matchCase ? '1' : '0'}`
  );
  return `\uFEFF${header}\n${rows.join('\n')}\n`;
}

function parseCsvRow(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',' || ch === ';' || ch === '\t') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

/**
 * Nhập từ điển phát âm từ CSV / TXT (hỗ trợ cả "từ gốc,cách đọc", "từ gốc = cách đọc", "từ gốc -> cách đọc").
 */
export function parseCitDictFromCsv(rawText: string): CitPronunciationEntry[] {
  const cleaned = rawText.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/);
  const result: CitPronunciationEntry[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx].trim();
    if (!line || line.startsWith('#')) continue;

    let word = '';
    let reading = '';
    let matchCase = true;

    if (line.includes('->')) {
      const [w, ...rest] = line.split('->');
      word = w.trim();
      reading = rest.join('->').trim();
    } else if (line.includes('=')) {
      const [w, ...rest] = line.split('=');
      word = w.trim();
      reading = rest.join('=').trim();
    } else {
      const cols = parseCsvRow(line);
      if (cols.length < 2) continue;
      word = cols[0];
      reading = cols[1];
      if (cols[2] !== undefined && cols[2] !== '') {
        const flag = cols[2].toLowerCase();
        matchCase = !(flag === '0' || flag === 'false' || flag === 'no' || flag === 'khong' || flag === 'không');
      }
    }

    const lowW = word.toLowerCase();
    const lowR = reading.toLowerCase();
    if (
      !word ||
      !reading ||
      ((lowW === 'word' || lowW === 'tu_goc' || lowW === 'từ gốc' || lowW === 'term') &&
        (lowR === 'reading' || lowR === 'cach_doc' || lowR === 'cách đọc' || lowR === 'pronunciation'))
    ) {
      continue;
    }

    result.push({
      id: `cit-csv-${Date.now()}-${idx}`,
      word,
      reading,
      matchCase,
    });
  }
  return result;
}

// =========================================================================
// 3. KẾT NỐI API CỤC BỘ CIT VOICE STUDIO (http://127.0.0.1:8001)
// =========================================================================

export interface CitVoiceStudioConfig {
  enabled: boolean;
  url: string;
  temperature: number;
  apiKey: string;
}

export interface CitRemoteVoice {
  id: string;
  name: string;
  description?: string;
  gender?: string;
  region?: string;
  is_custom?: boolean;
}

export interface CitServerHealth {
  reachable: boolean;
  ready: boolean;
  status: string;
  engine: string;
  backend: string;
  device: string;
  sampleRate: number;
  supportsCloning: boolean;
  voices: CitRemoteVoice[];
  checkedAt: number;
}

let cachedCitHealth: CitServerHealth | null = null;
let inflightCitProbe: Promise<CitServerHealth> | null = null;

export function getCitVoiceStudioConfig(): CitVoiceStudioConfig {
  const defaults: CitVoiceStudioConfig = {
    enabled: true,
    url: CIT_DEFAULT_API_URL,
    temperature: 0.75,
    apiKey: '',
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(CIT_API_CONFIG_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<CitVoiceStudioConfig>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      url:
        typeof parsed.url === 'string' && parsed.url.trim().startsWith('http')
          ? parsed.url.trim().replace(/\/+$/, '')
          : CIT_DEFAULT_API_URL,
      temperature:
        typeof parsed.temperature === 'number'
          ? Math.max(0.1, Math.min(1.5, parsed.temperature))
          : 0.75,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
    };
  } catch {
    return defaults;
  }
}

export function setCitVoiceStudioConfig(
  patch: Partial<CitVoiceStudioConfig>
): CitVoiceStudioConfig {
  const merged: CitVoiceStudioConfig = {
    ...getCitVoiceStudioConfig(),
    ...patch,
  };
  merged.url = (merged.url || CIT_DEFAULT_API_URL).trim().replace(/\/+$/, '');
  merged.temperature = Math.max(0.1, Math.min(1.5, Number(merged.temperature) || 0.75));
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CIT_API_CONFIG_KEY, JSON.stringify(merged));
    } catch {
      // ignore
    }
  }
  cachedCitHealth = null;
  return merged;
}

export async function checkCitVoiceStudioServer(opts?: {
  force?: boolean;
  customUrl?: string;
}): Promise<CitServerHealth> {
  const cfg = getCitVoiceStudioConfig();
  const baseUrl = (opts?.customUrl || cfg.url || CIT_DEFAULT_API_URL).replace(/\/+$/, '');
  const now = Date.now();

  if (
    !opts?.force &&
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1' &&
    /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(baseUrl)
  ) {
    return {
      reachable: false,
      ready: false,
      status: 'offline',
      engine: '',
      backend: '',
      device: '',
      sampleRate: 24000,
      supportsCloning: false,
      voices: [],
      checkedAt: now,
    };
  }

  const cacheTtlMs = cachedCitHealth?.ready ? 25_000 : 60_000;
  if (!opts?.force && cachedCitHealth && now - cachedCitHealth.checkedAt < cacheTtlMs) {
    return cachedCitHealth;
  }
  if (!opts?.force && inflightCitProbe) {
    return inflightCitProbe;
  }

  const probe = (async (): Promise<CitServerHealth> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 250);
    try {
      const headers: Record<string, string> = {};
      if (cfg.apiKey) headers['X-API-Key'] = cfg.apiKey;

      const resp = await fetch(`${baseUrl}/health`, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as {
        status?: string;
        ok?: boolean;
        ready?: boolean;
        engine?: string;
        backend?: string;
        device?: string;
        sample_rate?: number;
        sampleRate?: number;
        supports_cloning?: boolean;
        supportsCloning?: boolean;
      };

      const isReady = data.status === 'ok' || Boolean(data.ready);
      let voices: CitRemoteVoice[] = [];
      if (isReady) {
        try {
          const vResp = await fetch(`${baseUrl}/voices`, {
            method: 'GET',
            headers,
            signal: controller.signal,
          });
          if (vResp.ok) {
            const vJson = await vResp.json();
            if (Array.isArray(vJson)) {
              voices = vJson as CitRemoteVoice[];
            } else if (vJson && Array.isArray(vJson.voices)) {
              voices = vJson.voices as CitRemoteVoice[];
            }
          }
        } catch {
          // ignore voice list fetch errors
        }
      }

      const health: CitServerHealth = {
        reachable: true,
        ready: isReady,
        status: data.status || (isReady ? 'ok' : 'loading'),
        engine: data.engine || 'CIT Voice Studio · VieNeu-TTS v3 Turbo',
        backend: data.backend || 'onnx',
        device: data.device || 'cpu',
        sampleRate: Number(data.sample_rate || data.sampleRate || 48000),
        supportsCloning: Boolean(data.supports_cloning ?? data.supportsCloning ?? true),
        voices,
        checkedAt: Date.now(),
      };
      cachedCitHealth = health;
      return health;
    } catch {
      const offline: CitServerHealth = {
        reachable: false,
        ready: false,
        status: 'offline',
        engine: '',
        backend: '',
        device: '',
        sampleRate: 48000,
        supportsCloning: false,
        voices: [],
        checkedAt: Date.now(),
      };
      cachedCitHealth = offline;
      return offline;
    } finally {
      window.clearTimeout(timer);
    }
  })().finally(() => {
    inflightCitProbe = null;
  });

  inflightCitProbe = probe;
  return probe;
}

/**
 * Gọi trực tiếp endpoint công khai POST /api/tts/generate (hoặc nhân bản Zero-Shot) của CIT Voice Studio (http://127.0.0.1:8001).
 */
export async function synthesizeViaCitVoiceStudioApi(params: {
  text: string;
  citVoiceName: string;
  speed: number;
  temperature?: number;
  referenceAudioBase64?: string;
  referenceText?: string;
  abortSignal?: AbortSignal;
}): Promise<{
  bytes: Uint8Array;
  mimeType: string;
  sampleRate: number;
  durationSec?: number;
  engineLabel: string;
  clonedReal?: boolean;
} | null> {
  const cfg = getCitVoiceStudioConfig();
  if (!cfg.enabled) return null;

  const health = await checkCitVoiceStudioServer();
  if (!health.reachable || !health.ready) return null;

  const hasCloneRef = Boolean(params.referenceAudioBase64 && params.referenceAudioBase64.length > 256);
  if (hasCloneRef && !health.supportsCloning) return null;

  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  params.abortSignal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), 90_000);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (cfg.apiKey) headers['X-API-Key'] = cfg.apiKey;

    const payload: Record<string, unknown> = {
      text: params.text,
      voice_id: params.citVoiceName,
      speed: Math.max(0.75, Math.min(1.5, params.speed || 1.0)),
      temperature: params.temperature ?? cfg.temperature ?? 0.75,
      format: 'mp3',
      use_pronunciation_dict: false,
    };

    if (hasCloneRef) {
      payload.reference_audio_base64 = params.referenceAudioBase64;
      if (params.referenceText?.trim()) {
        payload.reference_text = params.referenceText.trim();
      }
    }

    const resp = await fetch(`${cfg.url}/api/tts/generate`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!resp.ok) {
      return null;
    }

    const buf = new Uint8Array(await resp.arrayBuffer());
    if (buf.byteLength < 256) return null;

    const ct = (resp.headers.get('content-type') || 'audio/mpeg').toLowerCase();
    const mimeType = ct.includes('wav') ? 'audio/wav' : 'audio/mpeg';
    const srHeader = Number(resp.headers.get('x-sample-rate') || health.sampleRate || 48000);
    const durHeader = Number(resp.headers.get('x-duration-seconds') || '0');

    return {
      bytes: buf,
      mimeType,
      sampleRate: Number.isFinite(srHeader) && srHeader >= 8000 ? srHeader : 48000,
      durationSec: Number.isFinite(durHeader) && durHeader > 0 ? durHeader : undefined,
      engineLabel: hasCloneRef
        ? `CIT Voice Studio (${health.engine}) · Nhân bản giọng thật`
        : `CIT Voice Studio (${health.engine}) · ${params.citVoiceName}`,
      clonedReal: hasCloneRef,
    };
  } catch (err) {
    if (params.abortSignal?.aborted) throw err;
    cachedCitHealth = null;
    return null;
  } finally {
    window.clearTimeout(timer);
    params.abortSignal?.removeEventListener('abort', onOuterAbort);
  }
}
