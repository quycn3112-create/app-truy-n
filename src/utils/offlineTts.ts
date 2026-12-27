import { BaseVoiceId, ClonedVoiceProfile, TtsQualityMode } from '../types';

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
    baseLengthScale: 1.01,
    noiseScale: 0.64,
    noiseW: 0.78,
  },
  vi_vivos_male_deep: {
    id: 'vi_vivos_male_deep',
    name: 'Quốc Bảo',
    gender: 'Nam',
    role: 'Giọng Nam trầm ấm, nghiêm trang (tin chính luận)',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 3,
    refPitchHz: 120,
    baseLengthScale: 1.06,
    noiseScale: 0.62,
    noiseW: 0.76,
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
    noiseScale: 0.65,
    noiseW: 0.78,
  },
  vi_25h_female: {
    id: 'vi_25h_female',
    name: 'Thu Trang',
    gender: 'Nữ',
    role: 'Giọng Nữ ấm áp, truyền cảm (chuyên mục văn hóa)',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 22,
    refPitchHz: 200,
    baseLengthScale: 1.03,
    noiseScale: 0.65,
    noiseW: 0.78,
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
  firstChunkMs?: number;
  sampleRate: number;
  modelId: OfflineModelId;
}

export const FORMANT_BAND_FREQS = [140, 320, 700, 1500, 3000, 5200] as const;
export const FORMANT_BAND_LABELS = ['Siêu trầm', 'Ấm ngực', 'Độ dày', 'Trung âm', 'Sáng rõ', 'Thoát hơi'] as const;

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
  formantBandsDb: [number, number, number, number, number, number];
  acousticSummary: string;
  stylePrompt: string;
}

// =========================================================================
// QUẢN LÝ WEB WORKER CHẠY NỀN (KHÔNG ĐƠ GIAO DIỆN, TỐI ƯU TỐC ĐỘ)
// =========================================================================

let sharedWorker: Worker | null = null;
let nextRequestId = 1;
const warmedModels = new Set<OfflineModelId>();

interface ActiveRequestHandlers {
  onProgress?: (p: OfflineTtsProgress) => void;
  onChunk?: (chunk: {
    index: number;
    total: number;
    text: string;
    pcm: Float32Array;
    sampleRate: number;
    pauseMs: number;
  }) => void;
  onDone: (info: { sampleRate: number; modelId: OfflineModelId }) => void;
  onError: (err: Error) => void;
}

const activeRequests = new Map<number, ActiveRequestHandlers>();

function getOrCreateTtsWorker(): Worker {
  if (!sharedWorker) {
    sharedWorker = new Worker(new URL('../workers/ttsWorker.ts', import.meta.url), {
      type: 'module',
    });
    sharedWorker.onmessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'warmed' && msg.modelId) {
        warmedModels.add(msg.modelId as OfflineModelId);
        return;
      }

      const handlers = activeRequests.get(msg.requestId);
      if (!handlers) return;

      if (msg.type === 'progress') {
        handlers.onProgress?.({
          phase: msg.phase,
          percent: msg.percent,
          message: msg.message,
        });
      } else if (msg.type === 'chunk') {
        handlers.onChunk?.({
          index: msg.index,
          total: msg.total,
          text: msg.text,
          pcm: msg.pcm as Float32Array,
          sampleRate: msg.sampleRate,
          pauseMs: msg.pauseMs,
        });
      } else if (msg.type === 'done') {
        activeRequests.delete(msg.requestId);
        handlers.onDone({ sampleRate: msg.sampleRate, modelId: msg.modelId });
      } else if (msg.type === 'cancelled') {
        activeRequests.delete(msg.requestId);
        handlers.onError(new Error('Đã dừng tổng hợp giọng nói.'));
      } else if (msg.type === 'error') {
        activeRequests.delete(msg.requestId);
        handlers.onError(new Error(msg.message || 'Lỗi tổng hợp giọng nói nội bộ.'));
      }
    };
    sharedWorker.onerror = (err) => {
      const failure = new Error(err.message || 'Lỗi luồng xử lý giọng nói nền.');
      for (const [id, h] of activeRequests.entries()) {
        activeRequests.delete(id);
        h.onError(failure);
      }
      sharedWorker?.terminate();
      sharedWorker = null;
    };
  }
  return sharedWorker;
}

export function isVoiceModelWarmed(voiceId?: string): boolean {
  const spec = OFFLINE_VOICE_SPECS[resolveOfflineVoiceId(voiceId)];
  return warmedModels.has(spec.modelId);
}

/**
 * Khởi động sẵn bộ giọng đọc tích hợp trên Web Worker nền ngay sau khi đăng nhập
 * để lần bấm tạo giọng đầu tiên gần như tức thì (< 1 giây).
 */
export function warmupInAppVoiceEngine(voiceId?: string): void {
  try {
    const spec = OFFLINE_VOICE_SPECS[resolveOfflineVoiceId(voiceId)];
    const secondary: OfflineModelId =
      spec.modelId === 'vi_VN-vivos-x_low' ? 'vi_VN-vais1000-medium' : 'vi_VN-vivos-x_low';
    const worker = getOrCreateTtsWorker();
    worker.postMessage({
      type: 'warmup',
      modelId: spec.modelId,
      secondaryModelId: secondary,
    });
  } catch {
    // ignore
  }
}

export function cancelActiveTtsSynthesis(requestId?: number): void {
  if (!sharedWorker) return;
  if (requestId !== undefined) {
    sharedWorker.postMessage({ type: 'cancel', requestId });
  } else {
    for (const id of activeRequests.keys()) {
      sharedWorker.postMessage({ type: 'cancel', requestId: id });
    }
  }
}

// =========================================================================
// PHÂN TÍCH SINH TRẮC GIỌNG MẪU 6 BĂNG CỘNG HƯỞNG (NHÂN BẢN GIỌNG OFFLINE)
// =========================================================================

// Bảng ánh xạ giọng nền VIVOS 65 người nói theo cao độ và đặc trưng âm sắc
const VIVOS_MATCH_CATALOG: Array<{
  speakerId: number;
  gender: 'Nam' | 'Nữ';
  regionHint: 'Bắc' | 'Trung' | 'Nam';
  pitchHz: number;
  baseVoice: BaseVoiceId;
}> = [
  { speakerId: 3, gender: 'Nam', regionHint: 'Bắc', pitchHz: 112, baseVoice: 'vi_vivos_male_deep' },
  { speakerId: 5, gender: 'Nam', regionHint: 'Trung', pitchHz: 122, baseVoice: 'vi_vivos_male_deep' },
  { speakerId: 0, gender: 'Nam', regionHint: 'Bắc', pitchHz: 136, baseVoice: 'vi_vivos_male_clear' },
  { speakerId: 7, gender: 'Nam', regionHint: 'Nam', pitchHz: 142, baseVoice: 'vi_vivos_male_clear' },
  { speakerId: 14, gender: 'Nam', regionHint: 'Bắc', pitchHz: 156, baseVoice: 'vi_vivos_male_clear' },
  { speakerId: 18, gender: 'Nam', regionHint: 'Nam', pitchHz: 128, baseVoice: 'vi_vivos_male_deep' },
  { speakerId: 22, gender: 'Nữ', regionHint: 'Bắc', pitchHz: 188, baseVoice: 'vi_25h_female' },
  { speakerId: 28, gender: 'Nữ', regionHint: 'Nam', pitchHz: 198, baseVoice: 'vi_25h_female' },
  { speakerId: 12, gender: 'Nữ', regionHint: 'Bắc', pitchHz: 222, baseVoice: 'vi_vivos_female_fast' },
  { speakerId: 35, gender: 'Nữ', regionHint: 'Trung', pitchHz: 210, baseVoice: 'vi_25h_female' },
  { speakerId: 41, gender: 'Nữ', regionHint: 'Nam', pitchHz: 234, baseVoice: 'vi_vivos_female_fast' },
];

function estimateFramePitchHz(frame: Float32Array, sampleRate: number): number | null {
  let rms = 0;
  for (let i = 0; i < frame.length; i++) rms += frame[i] * frame[i];
  rms = Math.sqrt(rms / frame.length);
  if (rms < 0.014) return null;

  const minLag = Math.floor(sampleRate / 340);
  const maxLag = Math.min(frame.length - 1, Math.floor(sampleRate / 72));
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

  if (bestCorr < 0.5 || bestLag <= 0) return null;
  return sampleRate / bestLag;
}

/**
 * Đo năng lượng 6 dải tần cộng hưởng âm sắc thực bằng bộ lọc Biquad bandpass OfflineAudioContext.
 */
async function measureSixBandVocalEnvelope(
  channelData: Float32Array,
  sampleRate: number
): Promise<[number, number, number, number, number, number]> {
  // Giới hạn tối đa 12 giây mẫu để phân tích siêu nhanh (< 120ms)
  const maxSamples = Math.min(channelData.length, Math.floor(sampleRate * 12));
  const slice = channelData.subarray(0, maxSamples);

  const rmsList: number[] = [];
  for (const freq of FORMANT_BAND_FREQS) {
    try {
      const off = new OfflineAudioContext(1, slice.length, sampleRate);
      const buf = off.createBuffer(1, slice.length, sampleRate);
      buf.getChannelData(0).set(slice);

      const src = off.createBufferSource();
      src.buffer = buf;

      const bp = off.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq;
      bp.Q.value = 1.4;

      src.connect(bp);
      bp.connect(off.destination);
      src.start(0);

      const rendered = await off.startRendering();
      const out = rendered.getChannelData(0);
      let sumSq = 0;
      for (let i = 0; i < out.length; i++) sumSq += out[i] * out[i];
      rmsList.push(Math.sqrt(sumSq / Math.max(1, out.length)) + 1e-6);
    } catch {
      rmsList.push(0.05);
    }
  }

  // Đường cong chuẩn phát thanh tham chiếu tương đối cho 6 dải (140, 320, 700, 1500, 3000, 5200Hz)
  const refProfile = [0.22, 0.34, 0.3, 0.24, 0.16, 0.09];
  const totalEnergy = rmsList.reduce((a, b) => a + b, 0) || 1;
  const relDb = rmsList.map((rms, idx) => {
    const ratio = rms / totalEnergy / refProfile[idx];
    const db = 10 * Math.log10(Math.max(0.2, Math.min(5.0, ratio)));
    // Nén về [-4.2, +4.2] dB để tái tạo màu giọng chân thực mà không bị ù hay gắt
    return Number(Math.max(-4.2, Math.min(4.2, db * 0.65)).toFixed(1));
  });

  return [relDb[0], relDb[1], relDb[2], relDb[3], relDb[4], relDb[5]];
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

    // 1. Đo cao độ cơ bản (F0 Hz) và mật độ âm tiết
    const frameSize = Math.floor(sampleRate * 0.032);
    const hop = Math.floor(sampleRate * 0.022);
    const pitches: number[] = [];
    const energies: number[] = [];

    for (let offset = 0; offset + frameSize < ch.length; offset += hop) {
      const frame = ch.subarray(offset, offset + frameSize);
      const f0 = estimateFramePitchHz(frame, sampleRate);
      if (f0) pitches.push(f0);

      let frameE = 0;
      for (let i = 0; i < frame.length; i++) frameE += frame[i] * frame[i];
      energies.push(Math.sqrt(frameE / frame.length));
    }

    pitches.sort((a, b) => a - b);
    const defaultPitch = gender === 'Nam' ? 132 : 210;
    const detectedPitchHz =
      pitches.length >= 3
        ? Math.round(pitches[Math.floor(pitches.length * 0.5)])
        : defaultPitch;

    // 2. Đo nhịp nói tự nhiên theo mật độ âm tiết
    const avgE = energies.reduce((acc, v) => acc + v, 0) / Math.max(1, energies.length);
    let syllablePeaks = 0;
    for (let i = 1; i < energies.length - 1; i++) {
      if (energies[i] > avgE * 1.18 && energies[i] > energies[i - 1] && energies[i] >= energies[i + 1]) {
        syllablePeaks++;
      }
    }
    const voicedSec = Math.max(0.8, energies.filter((e) => e > avgE * 0.35).length * 0.022);
    const syllablesPerSec = syllablePeaks / voicedSec;
    const cloneSpeedScale = Number(
      Math.max(0.9, Math.min(1.14, 1 + (syllablesPerSec - 4.2) * 0.045)).toFixed(2)
    );

    // 3. Phân tích 6 dải tần cộng hưởng âm sắc thực
    const formantBandsDb = await measureSixBandVocalEnvelope(ch, sampleRate);
    const cloneWarmthDb = Number(((formantBandsDb[0] + formantBandsDb[1]) / 2).toFixed(1));
    const cloneBodyDb = Number(((formantBandsDb[2] + formantBandsDb[3]) / 2).toFixed(1));
    const cloneClarityDb = Number(((formantBandsDb[4] + formantBandsDb[5]) / 2).toFixed(1));

    // 4. Chọn giọng nền gần nhất trong danh mục người nói VIVOS / VAIS
    let baseVoice: BaseVoiceId;
    let cloneSpeakerId: number;

    if (gender === 'Nữ' && region.includes('Bắc') && detectedPitchHz >= 202 && detectedPitchHz <= 230) {
      baseVoice = 'vi_vais_female';
      cloneSpeakerId = 0;
    } else {
      const regionTag = region.includes('Nam') ? 'Nam' : region.includes('Trung') ? 'Trung' : 'Bắc';
      const candidates = VIVOS_MATCH_CATALOG.filter((c) => c.gender === gender);
      let best = candidates[0];
      let bestScore = Infinity;
      for (const c of candidates) {
        const pitchDiff = Math.abs(c.pitchHz - detectedPitchHz);
        const regionBonus = c.regionHint === regionTag ? -12 : 0;
        const score = pitchDiff + regionBonus;
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
      baseVoice = best.baseVoice;
      cloneSpeakerId = best.speakerId;
    }

    const baseSpec = OFFLINE_VOICE_SPECS[baseVoice];
    const rawSemi = 12 * Math.log2(detectedPitchHz / baseSpec.refPitchHz);
    const clonePitchOffset = Number(Math.max(-3.0, Math.min(3.0, rawSemi)).toFixed(1));

    const pitchDesc =
      gender === 'Nam'
        ? detectedPitchHz < 125
          ? 'nam trầm ấm'
          : detectedPitchHz < 150
          ? 'nam trung vang rõ'
          : 'nam sáng, dứt khoát'
        : detectedPitchHz < 195
        ? 'nữ trầm ấm, truyền cảm'
        : detectedPitchHz < 225
        ? 'nữ trung chuẩn phát thanh'
        : 'nữ thanh sáng';

    const acousticSummary = `Âm sắc ${pitchDesc} (F0: ${detectedPitchHz} Hz) · Nhịp ${cloneSpeedScale.toFixed(
      2
    )}x · Phổ 6 băng (${durationSec}s mẫu)`;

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
      formantBandsDb,
      acousticSummary,
      stylePrompt: `Nhân bản 6 băng ${gender} · ${region} · F0 ${detectedPitchHz}Hz`,
    };
  } finally {
    ctx.close().catch(() => {});
  }
}

/**
 * Chuỗi xử lý hậu kỳ chuẩn phòng thu phát thanh + tái tạo âm sắc 6 băng cho giọng nhân bản.
 * - Lọc cắt trầm 80Hz khử ù nền
 * - 6 băng cộng hưởng (hoặc 3 băng nâng chuẩn phát thanh)
 * - Nén động lực phát thanh dịu 2.6:1 giúp âm lượng đều, rõ chữ
 */
export async function applyBroadcastMasteringAndCloneDsp(
  pcm: Float32Array,
  sampleRate: number,
  profile?: ClonedVoiceProfile | null
): Promise<Float32Array> {
  try {
    const offline = new OfflineAudioContext(1, pcm.length, sampleRate);
    const buffer = offline.createBuffer(1, pcm.length, sampleRate);
    buffer.getChannelData(0).set(pcm);

    const src = offline.createBufferSource();
    src.buffer = buffer;

    let lastNode: AudioNode = src;

    // 1. Lọc cắt tần số thấp < 78Hz (khử tiếng ù và gió micro)
    const hpf = offline.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = 78;
    hpf.Q.value = 0.7;
    lastNode.connect(hpf);
    lastNode = hpf;

    // 2. Nếu có hồ sơ giọng nhân bản, áp dụng bộ lọc 6 băng cộng hưởng thực + bù tinh chỉnh của người dùng
    if (profile) {
      const bands = profile.formantBandsDb;
      if (bands && bands.length === 6) {
        const extraWarmth = (profile.cloneWarmthDb ?? 0) - (bands[0] + bands[1]) / 2;
        const extraBody = (profile.cloneBodyDb ?? 0) - (bands[2] + bands[3]) / 2;
        const extraClarity = (profile.cloneClarityDb ?? 0) - (bands[4] + bands[5]) / 2;
        const adjustments = [
          bands[0] + extraWarmth * 0.7,
          bands[1] + extraWarmth * 0.7,
          bands[2] + extraBody * 0.7,
          bands[3] + extraBody * 0.7,
          bands[4] + extraClarity * 0.7,
          bands[5] + extraClarity * 0.7,
        ];

        FORMANT_BAND_FREQS.forEach((freq, idx) => {
          const gainDb = Math.max(-5.5, Math.min(5.5, adjustments[idx]));
          if (Math.abs(gainDb) < 0.2) return;
          const eq = offline.createBiquadFilter();
          eq.type = idx === 0 ? 'lowshelf' : idx === 5 ? 'highshelf' : 'peaking';
          eq.frequency.value = freq;
          eq.Q.value = 1.15;
          eq.gain.value = gainDb;
          lastNode.connect(eq);
          lastNode = eq;
        });
      } else {
        const warmth = profile.cloneWarmthDb ?? 0;
        const body = profile.cloneBodyDb ?? 0;
        const clarity = profile.cloneClarityDb ?? 0;
        if (Math.abs(warmth) >= 0.2) {
          const f = offline.createBiquadFilter();
          f.type = 'lowshelf';
          f.frequency.value = 190;
          f.gain.value = warmth;
          lastNode.connect(f);
          lastNode = f;
        }
        if (Math.abs(body) >= 0.2) {
          const f = offline.createBiquadFilter();
          f.type = 'peaking';
          f.frequency.value = 1100;
          f.Q.value = 1.1;
          f.gain.value = body;
          lastNode.connect(f);
          lastNode = f;
        }
        if (Math.abs(clarity) >= 0.2) {
          const f = offline.createBiquadFilter();
          f.type = 'highshelf';
          f.frequency.value = 3400;
          f.gain.value = clarity;
          lastNode.connect(f);
          lastNode = f;
        }
      }
    } else {
      // Nâng nhẹ độ sáng phụ âm tiếng Việt chuẩn phát thanh (+1.2dB tại 2.8kHz)
      const presence = offline.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 2800;
      presence.Q.value = 1.2;
      presence.gain.value = 1.2;
      lastNode.connect(presence);
      lastNode = presence;
    }

    // 3. Nén động lực phát thanh nhẹ để giọng đều, êm tai trên hệ thống loa truyền thanh
    const comp = offline.createDynamicsCompressor();
    comp.threshold.value = -17;
    comp.knee.value = 10;
    comp.ratio.value = 2.6;
    comp.attack.value = 0.006;
    comp.release.value = 0.11;
    lastNode.connect(comp);
    comp.connect(offline.destination);

    src.start(0);
    const rendered = await offline.startRendering();
    return new Float32Array(rendered.getChannelData(0));
  } catch {
    return pcm;
  }
}

// =========================================================================
// CHUẨN HÓA VĂN BẢN PHÁT THANH TIẾNG VIỆT & TÁCH CÂU TỐI ƯU
// =========================================================================

const ROMAN_MAP: Record<string, string> = {
  I: '1',
  II: '2',
  III: '3',
  IV: '4',
  V: '5',
  VI: '6',
  VII: '7',
  VIII: '8',
  IX: '9',
  X: '10',
  XI: '11',
  XII: '12',
  XIII: '13',
  XIV: '14',
  XV: '15',
  XVI: '16',
  XVII: '17',
  XVIII: '18',
  XIX: '19',
  XX: '20',
};

export function normalizeVietnameseForTts(raw: string): string {
  let text = raw
    .replace(/\r\n/g, '\n')
    .replace(/[*#_`~]+/g, ' ')
    .replace(/[“”„‟]/g, '"')
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[—–]/g, ', ');

  // Chuyển số La Mã đứng sau các từ khóa nghiệp vụ phát thanh (VD: Đại hội XIV, Quân khu IV, Quý III)
  text = text.replace(
    /\b(Đại hội|Quân khu|Quân đoàn|Sư đoàn|Lữ đoàn|Trung đoàn|Tiểu đoàn|Quý|Tháng|Phần|Mục|Chương|Khoản|lần thứ|khóa)\s+(XX|XIX|XVIII|XVII|XVI|XV|XIV|XIII|XII|XI|IX|VIII|VII|VI|IV|III|II|X|V|I)\b/gi,
    (_, prefix: string, roman: string) => `${prefix} ${ROMAN_MAP[roman.toUpperCase()] || roman}`
  );

  // Ngày tháng năm & giờ phút
  text = text.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, '$1 tháng $2 năm $3');
  text = text.replace(/\b(\d{1,2})\/(\d{1,2})\b/g, '$1 tháng $2');
  text = text.replace(/\b(\d{1,2})[h:](\d{2})\b/gi, (_, h: string, m: string) => {
    const hour = Number(h);
    const min = Number(m);
    return min === 0 ? `${hour} giờ` : `${hour} giờ ${min} phút`;
  });

  // Bỏ dấu chấm ngăn cách hàng nghìn trong số tiền/số liệu (VD: 1.500.000 -> 1500000)
  text = text.replace(/\b(\d{1,3})(?:\.(\d{3}))+\b/g, (match) => match.replace(/\./g, ''));

  // Số thập phân dấu phẩy (VD: 8,5% -> 8 phẩy 5 phần trăm)
  text = text.replace(/\b(\d+),(\d+)\b/g, '$1 phẩy $2');

  // Đơn vị tiền tệ và phần trăm
  text = text.replace(/(\d+)\s*(?:VNĐ|VND|đồng|đ)\b/gi, '$1 đồng');
  text = text.replace(/(\d+(?:\s+phẩy\s+\d+)?)\s*%/g, '$1 phần trăm');
  text = text.replace(/\b(\d{4})\s*-\s*(\d{4})\b/g, '$1 đến $2');

  // Từ viết tắt quân sự, hành chính, phát thanh phổ biến
  const replacements: Array<[RegExp, string]> = [
    [/\bTP\.\s*HCM\b/gi, 'Thành phố Hồ Chí Minh'],
    [/\bTP\.\s*/g, 'Thành phố '],
    [/\bTT\.\s*/g, 'Thị trấn '],
    [/\bĐ\/c\b/gi, 'đồng chí'],
    [/\bUBND\b/g, 'Ủy ban nhân dân'],
    [/\bHĐND\b/g, 'Hội đồng nhân dân'],
    [/\bUBMTTQ\b/g, 'Ủy ban Mặt trận Tổ quốc'],
    [/\bQĐND\b/g, 'Quân đội nhân dân'],
    [/\bCHXHCN\b/g, 'Cộng hòa xã hội chủ nghĩa'],
    [/\bLLVT\b/g, 'Lực lượng vũ trang'],
    [/\bBQP\b/g, 'Bộ Quốc phòng'],
    [/\bTCCT\b/g, 'Tổng cục Chính trị'],
    [/\bBCH\b/g, 'Ban chỉ huy'],
    [/\bCBCNV\b/g, 'cán bộ công nhân viên'],
    [/\bQP-AN\b/g, 'quốc phòng an ninh'],
    [/\bANTT\b/g, 'an ninh trật tự'],
    [/\bPCCC\b/g, 'phòng cháy chữa cháy'],
    [/\bATGT\b/g, 'an toàn giao thông'],
    [/\bCSGT\b/g, 'cảnh sát giao thông'],
    [/\bVSATTP\b/g, 'vệ sinh an toàn thực phẩm'],
    [/\bGD&ĐT\b/g, 'giáo dục và đào tạo'],
    [/\bCNTT\b/g, 'công nghệ thông tin'],
    [/\bBHXH\b/g, 'bảo hiểm xã hội'],
    [/\bBHYT\b/g, 'bảo hiểm y tế'],
    [/\bTW\b/g, 'Trung ương'],
    [/\bVOV\b/g, 'Đài Tiếng nói Việt Nam'],
  ];
  for (const [pattern, replacement] of replacements) {
    text = text.replace(pattern, replacement);
  }

  return text.replace(/[ \t]+/g, ' ').trim();
}

export interface TextChunk {
  text: string;
  pauseMs: number;
}

export function splitVietnameseSentences(raw: string, maxChars = 155): TextChunk[] {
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
      const basePause = isLastSentenceInPara ? 420 : 250;

      // Câu đầu tiên giữ ngắn (<= 115 ký tự) để phát nối tiếp tức thì dưới 1 giây
      const chunkLimit = chunks.length === 0 ? Math.min(maxChars, 115) : maxChars;

      if (sentence.length <= chunkLimit) {
        chunks.push({ text: sentence, pauseMs: basePause });
        continue;
      }

      const clauses = sentence.split(/(?<=[,;:])\s+/);
      let current = '';
      for (const clause of clauses) {
        const limit = chunks.length === 0 ? Math.min(maxChars, 115) : maxChars;
        if (!current) {
          current = clause;
        } else if (current.length + 1 + clause.length <= limit) {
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

function normalizePcmPeak(pcm: Float32Array, targetPeak = 0.91): Float32Array {
  let maxAbs = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = Math.abs(pcm[i]);
    if (v > maxAbs) maxAbs = v;
  }
  if (maxAbs < 1e-5) return pcm;
  const gain = Math.min(2.4, targetPeak / maxAbs);
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    const s = pcm[i] * gain;
    out[i] = Math.abs(s) > 0.94 ? Math.tanh(s) : s;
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

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể chuyển đổi tệp âm thanh WAV.'));
    reader.readAsDataURL(blob);
  });
}

// =========================================================================
// TRÌNH PHÁT NỐI TIẾP TỨC THÌ (STREAMING PLAYBACK < 1 GIÂY)
// =========================================================================

class StreamingChunkAudioPlayer {
  private ctx: AudioContext | null = null;
  private nextStartTime = 0;
  private sources: AudioBufferSourceNode[] = [];
  private closed = false;

  enqueue(pcm: Float32Array, sampleRate: number, pauseMs: number, onStart?: () => void) {
    if (this.closed) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.nextStartTime = this.ctx.currentTime + 0.04;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const normalized = normalizePcmPeak(pcm, 0.88);
    const audioBuf = this.ctx.createBuffer(1, normalized.length, sampleRate);
    audioBuf.getChannelData(0).set(normalized);

    const src = this.ctx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(this.ctx.destination);

    const startAt = Math.max(this.ctx.currentTime + 0.03, this.nextStartTime);
    const delayMs = Math.max(0, (startAt - this.ctx.currentTime) * 1000);
    if (onStart) {
      window.setTimeout(() => {
        if (!this.closed) onStart();
      }, delayMs);
    }

    src.start(startAt);
    this.sources.push(src);
    this.nextStartTime = startAt + audioBuf.duration + pauseMs / 1000;
  }

  stop() {
    this.closed = true;
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        // ignore
      }
    }
    this.sources = [];
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

let activeStreamPlayer: StreamingChunkAudioPlayer | null = null;

export function stopStreamingPlayback(): void {
  if (activeStreamPlayer) {
    activeStreamPlayer.stop();
    activeStreamPlayer = null;
  }
}

// =========================================================================
// HÀM TỔNG HỢP CHÍNH (CHẠY TRÊN WORKER NỀN + HỖ TRỢ STREAMING TỨC THÌ)
// =========================================================================

export async function synthesizeOfflineNeuralTts(options: {
  text: string;
  voiceId?: string;
  clonedProfile?: ClonedVoiceProfile | null;
  speed?: number;
  pitchSemitones?: number;
  qualityMode?: TtsQualityMode;
  streamPlayback?: boolean;
  onProgress?: (p: OfflineTtsProgress) => void;
  onSpeakingSentence?: (info: { index: number; total: number; text: string }) => void;
}): Promise<OfflineTtsResult> {
  const startedAt = performance.now();
  let firstChunkMs: number | undefined;

  const resolvedVoiceId = resolveOfflineVoiceId(
    options.clonedProfile ? options.clonedProfile.baseVoice : options.voiceId
  );
  const spec = OFFLINE_VOICE_SPECS[resolvedVoiceId];

  // Cho phép chế độ "Siêu nhanh" chuyển sang mô hình VIVOS nhẹ 27MB (nhanh gấp ~2.5 lần)
  const effectiveModelId: OfflineModelId =
    options.qualityMode === 'fast' && spec.modelId === 'vi_VN-vais1000-medium'
      ? 'vi_VN-vivos-x_low'
      : spec.modelId;
  const effectiveSpeakerId =
    options.clonedProfile?.cloneSpeakerId ??
    (effectiveModelId === 'vi_VN-vivos-x_low' && spec.modelId === 'vi_VN-vais1000-medium'
      ? 12
      : spec.speakerId);

  const chunks = splitVietnameseSentences(options.text);
  if (chunks.length === 0) {
    throw new Error('Vui lòng nhập văn bản tiếng Việt cần đọc.');
  }

  const cloneSpeed = options.clonedProfile?.cloneSpeedScale ?? 1.0;
  const clonePitch = options.clonedProfile?.clonePitchOffset ?? 0;
  const speed = Math.max(0.75, Math.min(1.45, (options.speed ?? 1.0) * cloneSpeed));
  const totalPitchSemitones = Math.max(-5, Math.min(5, (options.pitchSemitones ?? 0) + clonePitch));
  const pitchFactor = Math.pow(2, totalPitchSemitones / 18);

  stopStreamingPlayback();
  const streamPlayer = options.streamPlayback ? new StreamingChunkAudioPlayer() : null;
  if (streamPlayer) activeStreamPlayer = streamPlayer;

  const renderedSegments: Array<{ pcm: Float32Array; pauseSamples: number }> = [];
  let totalSamples = 0;
  let finalSampleRate = 22050;
  let finalModelId: OfflineModelId = effectiveModelId;

  const requestId = nextRequestId++;
  const worker = getOrCreateTtsWorker();

  await new Promise<void>((resolve, reject) => {
    activeRequests.set(requestId, {
      onProgress: options.onProgress,
      onChunk: async ({ index, total, text, pcm, sampleRate, pauseMs }) => {
        if (firstChunkMs === undefined) {
          firstChunkMs = Math.round(performance.now() - startedAt);
        }
        finalSampleRate = sampleRate;
        const pauseSamples = Math.floor((sampleRate * pauseMs) / 1000);
        renderedSegments[index] = { pcm, pauseSamples };
        totalSamples += pcm.length + pauseSamples;

        if (streamPlayer) {
          // Áp dụng nhanh bộ lọc âm sắc cho từng câu phát nối tiếp ngay lập tức
          const masteredChunk = options.clonedProfile
            ? await applyBroadcastMasteringAndCloneDsp(pcm, sampleRate, options.clonedProfile)
            : pcm;
          streamPlayer.enqueue(masteredChunk, sampleRate, pauseMs, () => {
            options.onSpeakingSentence?.({ index, total, text });
          });
        }
      },
      onDone: ({ sampleRate, modelId }) => {
        finalSampleRate = sampleRate;
        finalModelId = modelId;
        resolve();
      },
      onError: (err) => {
        streamPlayer?.stop();
        reject(err);
      },
    });

    worker.postMessage({
      type: 'synthesize',
      requestId,
      modelId: effectiveModelId,
      chunks,
      speakerId: effectiveSpeakerId,
      baseLengthScale: spec.baseLengthScale,
      speed,
      pitchFactor,
      noiseScale: spec.noiseScale,
      noiseW: spec.noiseW,
      voiceDisplayHint: options.clonedProfile?.name,
    });
  });

  const leadSilence = Math.floor(finalSampleRate * 0.04);
  let stitched: Float32Array = new Float32Array(leadSilence + totalSamples);
  let cursor = leadSilence;
  for (const seg of renderedSegments) {
    if (!seg) continue;
    stitched.set(seg.pcm, cursor);
    cursor += seg.pcm.length + seg.pauseSamples;
  }

  options.onProgress?.({
    phase: 'clone_dsp',
    percent: 94,
    message: options.clonedProfile
      ? `Đang hoàn thiện âm sắc nhân bản 6 băng "${options.clonedProfile.name}"...`
      : 'Đang hậu kỳ âm thanh chuẩn phát thanh...',
  });

  stitched = await applyBroadcastMasteringAndCloneDsp(stitched, finalSampleRate, options.clonedProfile);

  options.onProgress?.({
    phase: 'finalize',
    percent: 98,
    message: 'Đang đóng gói tệp âm thanh WAV chất lượng cao...',
  });

  const normalized = normalizePcmPeak(stitched, 0.91);
  const wavBlob = encodeMonoWav(normalized, finalSampleRate);
  const dataUrl = await blobToDataUrl(wavBlob);
  const durationSec = normalized.length / finalSampleRate;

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
    firstChunkMs,
    sampleRate: finalSampleRate,
    modelId: finalModelId,
  };
}
