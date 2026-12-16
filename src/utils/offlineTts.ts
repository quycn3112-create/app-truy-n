import * as ort from 'onnxruntime-web';
import { BaseVoiceId, ClonedVoiceProfile } from '../types';
import { createPiperPhonemize } from './piperPhonemize.js';

export type OfflineModelId = 'vi_VN-vais1000-medium' | 'vi_VN-vivos-x_low';

export interface OfflineVoiceSpec {
  id: BaseVoiceId;
  name: string;
  gender: 'Nam' | 'Nữ';
  role: string;
  modelId: OfflineModelId;
  speakerId: number;
  refPitchHz: number;
  baseLengthScale: number;
  noiseScale: number;
  noiseW: number;
}

export const OFFLINE_VOICE_SPECS: Record<BaseVoiceId, OfflineVoiceSpec> = {
  vi_vais_female: {
    id: 'vi_vais_female',
    name: 'Ngọc Hà',
    gender: 'Nữ',
    role: 'Giọng Nữ chuẩn phát thanh, mượt mà (tích hợp sẵn)',
    modelId: 'vi_VN-vais1000-medium',
    speakerId: 0,
    refPitchHz: 215,
    baseLengthScale: 1.0,
    noiseScale: 0.667,
    noiseW: 0.8,
  },
  vi_vivos_male_clear: {
    id: 'vi_vivos_male_clear',
    name: 'Minh Quân',
    gender: 'Nam',
    role: 'Giọng Nam rõ ràng, dứt khoát (tin thời sự)',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 0,
    refPitchHz: 138,
    baseLengthScale: 1.02,
    noiseScale: 0.65,
    noiseW: 0.8,
  },
  vi_vivos_male_deep: {
    id: 'vi_vivos_male_deep',
    name: 'Quốc Bảo',
    gender: 'Nam',
    role: 'Giọng Nam trầm ấm, nghiêm trang (tin chính luận)',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 3,
    refPitchHz: 120,
    baseLengthScale: 1.07,
    noiseScale: 0.62,
    noiseW: 0.78,
  },
  vi_vivos_female_fast: {
    id: 'vi_vivos_female_fast',
    name: 'Lan Anh',
    gender: 'Nữ',
    role: 'Giọng Nữ sáng rõ, tốc độ cao (điểm tin nhanh)',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 12,
    refPitchHz: 225,
    baseLengthScale: 0.99,
    noiseScale: 0.667,
    noiseW: 0.8,
  },
  vi_25h_female: {
    id: 'vi_25h_female',
    name: 'Thu Trang',
    gender: 'Nữ',
    role: 'Giọng Nữ ấm áp, truyền cảm (chuyên mục văn hóa)',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 22,
    refPitchHz: 200,
    baseLengthScale: 1.04,
    noiseScale: 0.667,
    noiseW: 0.8,
  },
};

const LEGACY_VOICE_MAP: Record<string, BaseVoiceId> = {
  Charon: 'vi_vivos_male_deep',
  Fenrir: 'vi_vivos_male_clear',
  Puck: 'vi_vivos_male_clear',
  Kore: 'vi_vais_female',
  Zephyr: 'vi_25h_female',
};

export function resolveOfflineVoiceId(id?: string): BaseVoiceId {
  if (!id) return 'vi_vais_female';
  if (id in OFFLINE_VOICE_SPECS) return id as BaseVoiceId;
  if (id in LEGACY_VOICE_MAP) return LEGACY_VOICE_MAP[id];
  return 'vi_vais_female';
}

const LOCAL_MODEL_CACHE_NAME = 'inapp-tts-models-v2';
const LOCAL_ENGINE_CACHE_NAME = 'inapp-tts-engine-v2';

interface PiperVoiceConfig {
  audio: { sample_rate: number };
  espeak: { voice: string };
  inference: { noise_scale: number; length_scale: number; noise_w: number };
  num_speakers?: number;
  speaker_id_map?: Record<string, number>;
}

interface LoadedModelBundle {
  session: ort.InferenceSession;
  config: PiperVoiceConfig;
}

export interface OfflineTtsProgress {
  phase: 'engine' | 'phonemize' | 'synthesize' | 'clone_dsp' | 'finalize';
  percent: number;
  message: string;
}

export interface OfflineTtsResult {
  wavBlob: Blob;
  dataUrl: string;
  durationSec: number;
  elapsedMs: number;
  sampleRate: number;
  modelId: OfflineModelId;
}

export interface VoiceBiometricAnalysis {
  baseVoice: BaseVoiceId;
  detectedPitchHz: number;
  sampleDurationSec: number;
  cloneSpeakerId: number;
  clonePitchOffset: number;
  cloneSpeedScale: number;
  cloneWarmthDb: number;
  cloneBodyDb: number;
  cloneClarityDb: number;
  acousticSummary: string;
  stylePrompt: string;
}

const sessionCache = new Map<OfflineModelId, LoadedModelBundle>();
const modelLoadPromises = new Map<OfflineModelId, Promise<LoadedModelBundle>>();
let phonemizerAssetsPromise: Promise<{ wasm: ArrayBuffer; data: ArrayBuffer }> | null = null;
let ortConfigured = false;

function configureOrtOnce() {
  if (ortConfigured) return;
  ortConfigured = true;
  ort.env.wasm.wasmPaths = '/tts-engine/';
  ort.env.wasm.simd = true;
  const canUseThreads = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
  ort.env.wasm.numThreads = canUseThreads ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
}

async function loadBundledAsset(
  cacheName: string,
  localUrl: string,
  contentType: string,
  onDownloadProgress?: (loaded: number, total: number) => void
): Promise<ArrayBuffer> {
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(cacheName);
      const hit = await cache.match(localUrl);
      if (hit) {
        const buf = await hit.arrayBuffer();
        if (buf.byteLength > 0) {
          onDownloadProgress?.(buf.byteLength, buf.byteLength);
          return buf;
        }
      }
    } catch {
      // Bỏ qua lỗi bộ nhớ đệm trình duyệt
    }
  }

  const resp = await fetch(localUrl);
  if (!resp.ok) {
    throw new Error(`Không thể nạp tài nguyên giọng đọc tích hợp (${resp.status}).`);
  }

  const total = Number(resp.headers.get('Content-Length') || 0);
  let buf: ArrayBuffer;

  if (resp.body && onDownloadProgress) {
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        onDownloadProgress(loaded, total);
      }
    }
    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    buf = merged.buffer;
  } else {
    buf = await resp.arrayBuffer();
    onDownloadProgress?.(buf.byteLength, total || buf.byteLength);
  }

  if (typeof caches !== 'undefined' && buf.byteLength > 0) {
    try {
      const cache = await caches.open(cacheName);
      await cache.put(
        localUrl,
        new Response(buf.slice(0), {
          headers: {
            'Content-Type': contentType,
            'Content-Length': String(buf.byteLength),
          },
        })
      );
    } catch {
      // Bỏ qua nếu bộ nhớ đệm trình duyệt đầy
    }
  }

  return buf;
}

async function loadPhonemizerAssets(
  onProgress?: (p: OfflineTtsProgress) => void
): Promise<{ wasm: ArrayBuffer; data: ArrayBuffer }> {
  if (!phonemizerAssetsPromise) {
    phonemizerAssetsPromise = (async () => {
      onProgress?.({
        phase: 'engine',
        percent: 10,
        message: 'Đang khởi động bộ phát âm tiếng Việt tích hợp...',
      });
      const [wasm, data] = await Promise.all([
        loadBundledAsset(LOCAL_ENGINE_CACHE_NAME, '/tts-engine/piper_phonemize.wasm', 'application/wasm'),
        loadBundledAsset(LOCAL_ENGINE_CACHE_NAME, '/tts-engine/piper_phonemize.data', 'application/octet-stream'),
      ]);
      return { wasm, data };
    })().catch((err) => {
      phonemizerAssetsPromise = null;
      throw err;
    });
  }
  return phonemizerAssetsPromise;
}

async function ensureModelLoaded(
  modelId: OfflineModelId,
  onProgress?: (p: OfflineTtsProgress) => void
): Promise<LoadedModelBundle> {
  const existing = sessionCache.get(modelId);
  if (existing) return existing;

  const inflight = modelLoadPromises.get(modelId);
  if (inflight) return inflight;

  const loader = (async () => {
    configureOrtOnce();
    onProgress?.({
      phase: 'engine',
      percent: 18,
      message: 'Đang nạp bộ giọng đọc tích hợp trong phần mềm...',
    });

    const jsonUrl = `/tts-engine/voices/${modelId}.onnx.json`;
    const onnxUrl = `/tts-engine/voices/${modelId}.onnx`;

    const jsonBuf = await loadBundledAsset(LOCAL_MODEL_CACHE_NAME, jsonUrl, 'application/json');
    const config = JSON.parse(new TextDecoder('utf-8').decode(jsonBuf)) as PiperVoiceConfig;

    const onnxBuf = await loadBundledAsset(
      LOCAL_MODEL_CACHE_NAME,
      onnxUrl,
      'application/octet-stream',
      (loaded, total) => {
        const ratio = total > 0 ? Math.min(1, loaded / total) : 0.5;
        onProgress?.({
          phase: 'engine',
          percent: Math.round(18 + ratio * 38),
          message: 'Đang chuẩn bị bộ tổng hợp giọng đọc nội bộ...',
        });
      }
    );

    onProgress?.({
      phase: 'engine',
      percent: 60,
      message: 'Đang khởi tạo bộ tổng hợp âm thanh...',
    });

    const session = await ort.InferenceSession.create(new Uint8Array(onnxBuf), {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });

    const bundle: LoadedModelBundle = { session, config };
    sessionCache.set(modelId, bundle);
    return bundle;
  })().finally(() => {
    modelLoadPromises.delete(modelId);
  });

  modelLoadPromises.set(modelId, loader);
  return loader;
}

/**
 * Khởi động sẵn bộ giọng đọc tích hợp ở chế độ nền để lần bấm tạo giọng đầu tiên thật nhanh.
 */
export function warmupInAppVoiceEngine(voiceId?: string): void {
  const spec = OFFLINE_VOICE_SPECS[resolveOfflineVoiceId(voiceId)];
  loadPhonemizerAssets().catch(() => {});
  ensureModelLoaded(spec.modelId).catch(() => {});
}

// =========================================================================
// PHÂN TÍCH SINH TRẮC GIỌNG MẪU CỤC BỘ (NHÂN BẢN GIỌNG NÓI 100% OFFLINE)
// =========================================================================

function estimateFramePitchHz(frame: Float32Array, sampleRate: number): number | null {
  // Kiểm tra năng lượng khung (bỏ qua khoảng lặng)
  let rms = 0;
  for (let i = 0; i < frame.length; i++) rms += frame[i] * frame[i];
  rms = Math.sqrt(rms / frame.length);
  if (rms < 0.015) return null;

  const minLag = Math.floor(sampleRate / 320); // 320 Hz
  const maxLag = Math.min(frame.length - 1, Math.floor(sampleRate / 75)); // 75 Hz
  if (maxLag <= minLag) return null;

  let bestLag = -1;
  let bestCorr = 0;
  let energy0 = 0;
  for (let i = 0; i < frame.length - maxLag; i++) energy0 += frame[i] * frame[i];
  if (energy0 < 1e-6) return null;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    let energyLag = 0;
    const limit = frame.length - lag;
    for (let i = 0; i < limit; i++) {
      corr += frame[i] * frame[i + lag];
      energyLag += frame[i + lag] * frame[i + lag];
    }
    const norm = corr / (Math.sqrt(energy0 * energyLag) + 1e-9);
    if (norm > bestCorr) {
      bestCorr = norm;
      bestLag = lag;
    }
  }

  if (bestCorr < 0.52 || bestLag <= 0) return null;
  return sampleRate / bestLag;
}

export async function analyzeVoiceSampleOffline(
  audioDataUrl: string,
  gender: 'Nam' | 'Nữ',
  region: string
): Promise<VoiceBiometricAnalysis> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();

  try {
    const resp = await fetch(audioDataUrl);
    const arr = await resp.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arr);
    const sampleRate = decoded.sampleRate;
    const ch = decoded.getChannelData(0);
    const durationSec = Math.round(decoded.duration * 10) / 10;

    // 1. Đo cao độ cơ bản (F0 Hz) trên các khung có tiếng nói
    const frameSize = Math.floor(sampleRate * 0.032);
    const hop = Math.floor(sampleRate * 0.02);
    const pitches: number[] = [];
    const energies: number[] = [];
    let lowEnergy = 0;
    let highEnergy = 0;

    // Bộ lọc đơn giản tách dải trầm và dải sáng (1st-order low-pass / high-pass)
    let lpState = 0;
    const lpAlpha = 0.08;

    for (let offset = 0; offset + frameSize < ch.length; offset += hop) {
      const frame = ch.subarray(offset, offset + frameSize);
      const f0 = estimateFramePitchHz(frame, sampleRate);
      if (f0) pitches.push(f0);

      let frameE = 0;
      for (let i = 0; i < frame.length; i++) {
        const s = frame[i];
        frameE += s * s;
        lpState += lpAlpha * (s - lpState);
        lowEnergy += lpState * lpState;
        const hp = s - lpState;
        highEnergy += hp * hp;
      }
      energies.push(Math.sqrt(frameE / frame.length));
    }

    pitches.sort((a, b) => a - b);
    const defaultPitch = gender === 'Nam' ? 132 : 210;
    const detectedPitchHz =
      pitches.length >= 3
        ? Math.round(pitches[Math.floor(pitches.length * 0.5)])
        : defaultPitch;

    // 2. Đo nhịp nói tự nhiên dựa trên mật độ đỉnh âm tiết
    const avgE = energies.reduce((acc, v) => acc + v, 0) / Math.max(1, energies.length);
    let syllablePeaks = 0;
    for (let i = 1; i < energies.length - 1; i++) {
      if (energies[i] > avgE * 1.18 && energies[i] > energies[i - 1] && energies[i] >= energies[i + 1]) {
        syllablePeaks++;
      }
    }
    const voicedSec = Math.max(0.8, energies.filter((e) => e > avgE * 0.35).length * 0.02);
    const syllablesPerSec = syllablePeaks / voicedSec;
    const cloneSpeedScale = Number(
      Math.max(0.9, Math.min(1.14, 1 + (syllablesPerSec - 4.2) * 0.045)).toFixed(2)
    );

    // 3. Đo tỷ lệ âm trầm / âm sáng để tạo bộ lọc cộng hưởng âm sắc riêng của người nói
    const brightnessRatio = highEnergy / Math.max(1e-6, lowEnergy);
    const cloneWarmthDb = Number(
      Math.max(-3.5, Math.min(4.5, (1.15 - brightnessRatio) * 2.8)).toFixed(1)
    );
    const cloneClarityDb = Number(
      Math.max(-3.0, Math.min(4.5, (brightnessRatio - 0.85) * 2.6)).toFixed(1)
    );
    const cloneBodyDb = Number(
      Math.max(-2.0, Math.min(3.5, gender === 'Nam' ? 1.8 : 1.0)).toFixed(1)
    );

    // 4. Chọn giọng nền và mã người nói khớp nhất từ 65 giọng Việt tích hợp
    let baseVoice: BaseVoiceId;
    let cloneSpeakerId: number;

    if (gender === 'Nam') {
      if (detectedPitchHz < 126) {
        baseVoice = 'vi_vivos_male_deep';
        cloneSpeakerId = 3;
      } else if (detectedPitchHz < 146) {
        baseVoice = 'vi_vivos_male_clear';
        cloneSpeakerId = region.includes('Nam') ? 7 : 0;
      } else {
        baseVoice = 'vi_vivos_male_clear';
        cloneSpeakerId = 14;
      }
    } else {
      if (region.includes('Bắc') && detectedPitchHz >= 195) {
        baseVoice = 'vi_vais_female';
        cloneSpeakerId = 0;
      } else if (detectedPitchHz < 195) {
        baseVoice = 'vi_25h_female';
        cloneSpeakerId = 22;
      } else {
        baseVoice = 'vi_vivos_female_fast';
        cloneSpeakerId = 12;
      }
    }

    const baseSpec = OFFLINE_VOICE_SPECS[baseVoice];
    const rawSemi = 12 * Math.log2(detectedPitchHz / baseSpec.refPitchHz);
    const clonePitchOffset = Number(Math.max(-3.2, Math.min(3.2, rawSemi)).toFixed(1));

    const pitchDesc =
      gender === 'Nam'
        ? detectedPitchHz < 125
          ? 'trầm ấm'
          : detectedPitchHz < 150
          ? 'nam trung rõ ràng'
          : 'sáng, dứt khoát'
        : detectedPitchHz < 195
        ? 'nữ trầm ấm, truyền cảm'
        : detectedPitchHz < 225
        ? 'nữ trung chuẩn phát thanh'
        : 'nữ thanh sáng';

    const acousticSummary = `Âm sắc ${pitchDesc} (F0: ${detectedPitchHz} Hz) · Nhịp đọc ${cloneSpeedScale.toFixed(
      2
    )}x · Đã trích xuất đặc trưng giọng (${durationSec}s)`;

    return {
      baseVoice,
      detectedPitchHz,
      sampleDurationSec: durationSec,
      cloneSpeakerId,
      clonePitchOffset,
      cloneSpeedScale,
      cloneWarmthDb,
      cloneBodyDb,
      cloneClarityDb,
      acousticSummary,
      stylePrompt: `Nhân bản âm sắc ${gender} · ${region} · F0 ${detectedPitchHz}Hz`,
    };
  } finally {
    ctx.close().catch(() => {});
  }
}

/**
 * Áp dụng bộ lọc cộng hưởng 3 dải âm sắc (Warmth / Body / Clarity) của giọng nhân bản.
 */
async function applyClonedVoiceTimbreDsp(
  pcm: Float32Array,
  sampleRate: number,
  profile: ClonedVoiceProfile
): Promise<Float32Array> {
  const warmth = profile.cloneWarmthDb ?? 0;
  const body = profile.cloneBodyDb ?? 0;
  const clarity = profile.cloneClarityDb ?? 0;
  if (Math.abs(warmth) < 0.25 && Math.abs(body) < 0.25 && Math.abs(clarity) < 0.25) {
    return pcm;
  }

  try {
    const offline = new OfflineAudioContext(1, pcm.length, sampleRate);
    const buffer = offline.createBuffer(1, pcm.length, sampleRate);
    buffer.getChannelData(0).set(pcm);

    const src = offline.createBufferSource();
    src.buffer = buffer;

    const lowShelf = offline.createBiquadFilter();
    lowShelf.type = 'lowshelf';
    lowShelf.frequency.value = 190;
    lowShelf.gain.value = warmth;

    const midPeak = offline.createBiquadFilter();
    midPeak.type = 'peaking';
    midPeak.frequency.value = 1100;
    midPeak.Q.value = 1.1;
    midPeak.gain.value = body;

    const highShelf = offline.createBiquadFilter();
    highShelf.type = 'highshelf';
    highShelf.frequency.value = 3600;
    highShelf.gain.value = clarity;

    const comp = offline.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 3;
    comp.attack.value = 0.005;
    comp.release.value = 0.12;

    src.connect(lowShelf);
    lowShelf.connect(midPeak);
    midPeak.connect(highShelf);
    highShelf.connect(comp);
    comp.connect(offline.destination);
    src.start(0);

    const rendered = await offline.startRendering();
    return new Float32Array(rendered.getChannelData(0));
  } catch {
    return pcm;
  }
}

// =========================================================================
// CHUẨN HÓA VĂN BẢN TIẾNG VIỆT & TỔNG HỢP GIỌNG NÓI NỘI BỘ 100% OFFLINE
// =========================================================================

export function normalizeVietnameseForTts(raw: string): string {
  let text = raw
    .replace(/\r\n/g, '\n')
    .replace(/[*#_`~]+/g, ' ')
    .replace(/[“”„‟]/g, '"')
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[—–]/g, ', ');

  text = text.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, '$1 tháng $2 năm $3');
  text = text.replace(/\b(\d{1,2})\/(\d{1,2})\b/g, '$1 tháng $2');
  text = text.replace(/\b(\d{1,2})[h:](\d{2})\b/gi, (_, h: string, m: string) => {
    const hour = Number(h);
    const min = Number(m);
    return min === 0 ? `${hour} giờ` : `${hour} giờ ${min} phút`;
  });
  text = text.replace(/(\d+)\s*%/g, '$1 phần trăm');
  text = text.replace(/\b(\d{4})\s*-\s*(\d{4})\b/g, '$1 đến $2');

  const replacements: Array<[RegExp, string]> = [
    [/\bTP\.\s*/g, 'Thành phố '],
    [/\bUBND\b/g, 'Ủy ban nhân dân'],
    [/\bHĐND\b/g, 'Hội đồng nhân dân'],
    [/\bQĐND\b/g, 'Quân đội nhân dân'],
    [/\bCHXHCN\b/g, 'Cộng hòa xã hội chủ nghĩa'],
    [/\bLLVT\b/g, 'Lực lượng vũ trang'],
    [/\bBCH\b/g, 'Ban chỉ huy'],
    [/\bPCCC\b/g, 'phòng cháy chữa cháy'],
    [/\bATGT\b/g, 'an toàn giao thông'],
    [/\bCSGT\b/g, 'cảnh sát giao thông'],
    [/\bVSATTP\b/g, 'vệ sinh an toàn thực phẩm'],
    [/\bTW\b/g, 'Trung ương'],
    [/\bVOV\b/g, 'Đài Tiếng nói Việt Nam'],
    [/\bTT\.\s*/g, 'Thị trấn '],
  ];
  for (const [pattern, replacement] of replacements) {
    text = text.replace(pattern, replacement);
  }

  return text.replace(/[ \t]+/g, ' ').trim();
}

interface TextChunk {
  text: string;
  pauseMs: number;
}

export function splitVietnameseSentences(raw: string, maxChars = 175): TextChunk[] {
  const normalized = normalizeVietnameseForTts(raw);
  if (!normalized) return [];

  const paragraphs = normalized
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: TextChunk[] = [];

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx];
    const sentences = para
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
      const sentence = sentences[sIdx];
      const isLastSentenceInPara = sIdx === sentences.length - 1;
      const basePause = isLastSentenceInPara ? 390 : 250;

      if (sentence.length <= maxChars) {
        chunks.push({ text: sentence, pauseMs: basePause });
        continue;
      }

      const clauses = sentence.split(/(?<=[,;:])\s+/);
      let current = '';
      for (const clause of clauses) {
        if (!current) {
          current = clause;
        } else if (current.length + 1 + clause.length <= maxChars) {
          current += ` ${clause}`;
        } else {
          chunks.push({ text: current.trim(), pauseMs: 145 });
          current = clause;
        }
      }
      if (current.trim()) {
        if (current.length <= maxChars) {
          chunks.push({ text: current.trim(), pauseMs: basePause });
        } else {
          const words = current.trim().split(/\s+/);
          let buf = '';
          for (const w of words) {
            if (buf && buf.length + 1 + w.length > maxChars) {
              chunks.push({ text: buf, pauseMs: 110 });
              buf = w;
            } else {
              buf = buf ? `${buf} ${w}` : w;
            }
          }
          if (buf) chunks.push({ text: buf, pauseMs: basePause });
        }
      }
    }
  }

  return chunks;
}

async function phonemizeBatch(
  chunks: TextChunk[],
  espeakVoice: string,
  assets: { wasm: ArrayBuffer; data: ArrayBuffer }
): Promise<number[][]> {
  const inputPayload = JSON.stringify(chunks.map((c) => ({ text: c.text })));
  const results: number[][] = [];

  const mod = await createPiperPhonemize({
    wasmBinary: assets.wasm.slice(0),
    getPreloadedPackage: () => assets.data.slice(0),
    locateFile: (file: string) => {
      if (file.endsWith('.wasm')) return '/tts-engine/piper_phonemize.wasm';
      if (file.endsWith('.data')) return '/tts-engine/piper_phonemize.data';
      return file;
    },
    print: (line: string) => {
      try {
        const parsed = JSON.parse(line) as { phoneme_ids?: number[] };
        if (Array.isArray(parsed.phoneme_ids)) {
          results.push(parsed.phoneme_ids);
        }
      } catch {
        // Bỏ qua dòng log không phải JSON
      }
    },
    printErr: () => {
      // Bỏ qua cảnh báo nội bộ không ảnh hưởng tổng hợp
    },
  });

  mod.callMain([
    '-l',
    espeakVoice || 'vi',
    '--input',
    inputPayload,
    '--espeak_data',
    '/espeak-ng-data',
  ]);

  if (results.length === 0) {
    throw new Error('Không thể phân tích âm vị tiếng Việt cho văn bản này.');
  }
  return results;
}

function trimAndSmoothChunkPcm(pcm: Float32Array, sampleRate: number): Float32Array {
  const threshold = 0.0025;
  const padSamples = Math.floor(sampleRate * 0.018);

  let start = 0;
  while (start < pcm.length && Math.abs(pcm[start]) < threshold) start++;
  let end = pcm.length - 1;
  while (end > start && Math.abs(pcm[end]) < threshold) end--;

  start = Math.max(0, start - padSamples);
  end = Math.min(pcm.length, end + padSamples + 1);
  if (end <= start) return pcm;

  const sliced = pcm.slice(start, end);
  const fadeSamples = Math.min(Math.floor(sampleRate * 0.012), Math.floor(sliced.length / 4));
  for (let i = 0; i < fadeSamples; i++) {
    const gain = 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
    sliced[i] *= gain;
    sliced[sliced.length - 1 - i] *= gain;
  }
  return sliced;
}

function normalizePcmPeak(pcm: Float32Array, targetPeak = 0.9): Float32Array {
  let maxAbs = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = Math.abs(pcm[i]);
    if (v > maxAbs) maxAbs = v;
  }
  if (maxAbs < 1e-5) return pcm;
  const gain = Math.min(2.2, targetPeak / maxAbs);
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    const s = pcm[i] * gain;
    out[i] = Math.abs(s) > 0.96 ? Math.tanh(s) : s;
  }
  return out;
}

function encodeMonoWav(pcm: Float32Array, sampleRate: number): Blob {
  const dataByteLength = pcm.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(offset, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function resamplePitchPcm(pcm: Float32Array, factor: number): Float32Array {
  if (Math.abs(factor - 1) < 0.008) return pcm;
  const outLen = Math.max(1, Math.floor(pcm.length / factor));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * factor;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = pcm[idx] ?? 0;
    const s1 = pcm[Math.min(pcm.length - 1, idx + 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể chuyển đổi tệp âm thanh WAV.'));
    reader.readAsDataURL(blob);
  });
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function synthesizeOfflineNeuralTts(options: {
  text: string;
  voiceId?: string;
  clonedProfile?: ClonedVoiceProfile | null;
  speed?: number;
  pitchSemitones?: number;
  onProgress?: (p: OfflineTtsProgress) => void;
}): Promise<OfflineTtsResult> {
  const startedAt = performance.now();
  const resolvedVoiceId = resolveOfflineVoiceId(
    options.clonedProfile ? options.clonedProfile.baseVoice : options.voiceId
  );
  const spec = OFFLINE_VOICE_SPECS[resolvedVoiceId];

  const chunks = splitVietnameseSentences(options.text);
  if (chunks.length === 0) {
    throw new Error('Vui lòng nhập văn bản tiếng Việt cần đọc.');
  }

  const cloneSpeed = options.clonedProfile?.cloneSpeedScale ?? 1.0;
  const clonePitch = options.clonedProfile?.clonePitchOffset ?? 0;
  const speed = Math.max(0.75, Math.min(1.45, (options.speed ?? 1.0) * cloneSpeed));
  const totalPitchSemitones = Math.max(-5, Math.min(5, (options.pitchSemitones ?? 0) + clonePitch));
  const pitchFactor = Math.pow(2, totalPitchSemitones / 18);

  const [assets, { session, config }] = await Promise.all([
    loadPhonemizerAssets(options.onProgress),
    ensureModelLoaded(spec.modelId, options.onProgress),
  ]);

  options.onProgress?.({
    phase: 'phonemize',
    percent: 66,
    message: options.clonedProfile
      ? `Đang áp dụng ngữ điệu giọng nhân bản "${options.clonedProfile.name}"...`
      : 'Đang phân tích ngữ điệu & thanh điệu tiếng Việt...',
  });
  await yieldToUi();

  const phonemeBatches = await phonemizeBatch(chunks, config.espeak?.voice || 'vi', assets);
  const sampleRate = config.audio?.sample_rate || 22050;
  const baseLength = spec.baseLengthScale || config.inference?.length_scale || 1.0;
  const effectiveLengthScale = Math.max(0.55, Math.min(1.75, (baseLength / speed) * pitchFactor));
  const noiseScale = spec.noiseScale ?? config.inference?.noise_scale ?? 0.667;
  const noiseW = spec.noiseW ?? config.inference?.noise_w ?? 0.8;
  const hasSpeakers = Boolean(
    (config.speaker_id_map && Object.keys(config.speaker_id_map).length > 0) ||
      (config.num_speakers && config.num_speakers > 1)
  );
  const maxSpeakerIdx = Math.max(
    0,
    (config.num_speakers || Object.keys(config.speaker_id_map || {}).length || 1) - 1
  );
  const desiredSpeaker = options.clonedProfile?.cloneSpeakerId ?? spec.speakerId;
  const safeSpeakerId = Math.max(0, Math.min(desiredSpeaker, maxSpeakerIdx));

  const renderedSegments: Array<{ pcm: Float32Array; pauseSamples: number }> = [];
  let totalSamples = 0;

  for (let i = 0; i < phonemeBatches.length; i++) {
    const ids = phonemeBatches[i];
    if (!ids || ids.length === 0) continue;

    const pct = Math.round(68 + ((i + 0.3) / phonemeBatches.length) * 24);
    options.onProgress?.({
      phase: 'synthesize',
      percent: pct,
      message: `Đang tạo giọng nói (đoạn ${i + 1}/${phonemeBatches.length})...`,
    });
    await yieldToUi();

    const inputBigInt = BigInt64Array.from(ids, (n) => BigInt(n));
    const feeds: Record<string, ort.Tensor> = {
      input: new ort.Tensor('int64', inputBigInt, [1, ids.length]),
      input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
      scales: new ort.Tensor('float32', new Float32Array([noiseScale, effectiveLengthScale, noiseW]), [3]),
    };
    if (hasSpeakers) {
      feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(safeSpeakerId)]), [1]);
    }

    const outputs = await session.run(feeds);
    const outTensor = outputs.output ?? Object.values(outputs)[0];
    const rawFloat = outTensor.data as Float32Array;
    let processed = trimAndSmoothChunkPcm(rawFloat, sampleRate);
    if (Math.abs(pitchFactor - 1) >= 0.008) {
      processed = resamplePitchPcm(processed, pitchFactor);
    }

    const pauseMs = i < phonemeBatches.length - 1 ? (chunks[i]?.pauseMs ?? 250) : 120;
    const pauseSamples = Math.floor((sampleRate * pauseMs) / 1000);
    renderedSegments.push({ pcm: processed, pauseSamples });
    totalSamples += processed.length + pauseSamples;
  }

  const leadSilence = Math.floor(sampleRate * 0.05);
  let stitched: Float32Array = new Float32Array(leadSilence + totalSamples);
  let cursor = leadSilence;
  for (const seg of renderedSegments) {
    stitched.set(seg.pcm, cursor);
    cursor += seg.pcm.length + seg.pauseSamples;
  }

  if (options.clonedProfile) {
    options.onProgress?.({
      phase: 'clone_dsp',
      percent: 94,
      message: `Đang tái tạo âm sắc nhân bản "${options.clonedProfile.name}"...`,
    });
    stitched = await applyClonedVoiceTimbreDsp(stitched, sampleRate, options.clonedProfile);
  }

  options.onProgress?.({
    phase: 'finalize',
    percent: 98,
    message: 'Đang chuẩn hóa âm lượng phát thanh...',
  });

  const normalized = normalizePcmPeak(stitched, 0.9);
  const wavBlob = encodeMonoWav(normalized, sampleRate);
  const dataUrl = await blobToDataUrl(wavBlob);
  const durationSec = normalized.length / sampleRate;

  options.onProgress?.({
    phase: 'finalize',
    percent: 100,
    message: 'Hoàn tất tạo giọng nói!',
  });

  return {
    wavBlob,
    dataUrl,
    durationSec,
    elapsedMs: Math.round(performance.now() - startedAt),
    sampleRate,
    modelId: spec.modelId,
  };
}
