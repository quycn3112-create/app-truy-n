import { BaseVoiceId, ClonedVoiceProfile, TtsQualityMode } from '../types';
import { concatMp3ChunksClean, convertPcmWavBytesToMp3Bytes, encodeMonoMp3 } from './mp3Encoder';
import {
  applyCitPronunciationDict,
  hasCitPauseTags,
  splitCitPauseTags,
  synthesizeViaCitVoiceStudioApi,
} from './citVoiceStudio';

export type OfflineModelId = 'vi_VN-vais1000-medium' | 'vi_VN-25hours_single-low' | 'vi_VN-vivos-x_low';

export interface OfflineVoiceSpec {
  id: BaseVoiceId;
  citVoiceName: string;
  name: string;
  gender: 'Nam' | 'Nữ';
  role: string;
  modelId: OfflineModelId;
  speakerId: number;
  refPitchHz: number;
  baseLengthScale: number;
  noiseScale: number;
  noiseW: number;
  defaultPitchSemitones?: number;
}

export const OFFLINE_VOICE_SPECS: Record<BaseVoiceId, OfflineVoiceSpec> = {
  vi_vais_female: {
    id: 'vi_vais_female',
    citVoiceName: 'Mai Anh',
    name: 'Mai Anh',
    gender: 'Nữ',
    role: 'CIT VieNeu v3 · Nữ Miền Bắc · Tin tức',
    modelId: 'vi_VN-vais1000-medium',
    speakerId: 0,
    refPitchHz: 205,
    baseLengthScale: 1.0,
    noiseScale: 0.667,
    noiseW: 0.8,
  },
  vi_vieneu_ngochuyen: {
    id: 'vi_vieneu_ngochuyen',
    citVoiceName: 'Ngọc Huyền',
    name: 'Ngọc Huyền',
    gender: 'Nữ',
    role: 'CIT VieNeu v3 · Nữ Miền Bắc · Tự nhiên',
    modelId: 'vi_VN-25hours_single-low',
    speakerId: 0,
    refPitchHz: 214,
    baseLengthScale: 1.02,
    noiseScale: 0.667,
    noiseW: 0.8,
  },
  cit_trucly: {
    id: 'cit_trucly',
    citVoiceName: 'Trúc Ly',
    name: 'Trúc Ly',
    gender: 'Nữ',
    role: 'CIT VieNeu v3 · Nữ Miền Bắc · Trong sáng',
    modelId: 'vi_VN-vais1000-medium',
    speakerId: 0,
    refPitchHz: 212,
    baseLengthScale: 0.99,
    noiseScale: 0.66,
    noiseW: 0.79,
  },
  vi_viettel_maingoc: {
    id: 'vi_viettel_maingoc',
    citVoiceName: 'Trúc Ly',
    name: 'Mai Ngọc',
    gender: 'Nữ',
    role: 'CIT VieNeu v3 · Nữ Miền Trung · Ấm áp',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 15,
    refPitchHz: 196,
    baseLengthScale: 1.02,
    noiseScale: 0.64,
    noiseW: 0.78,
  },
  vi_vieneu_ngoctran: {
    id: 'vi_vieneu_ngoctran',
    citVoiceName: 'Ngọc Trân',
    name: 'Ngọc Trân',
    gender: 'Nữ',
    role: 'CIT VieNeu v3 · Nữ Miền Trung · Tự nhiên',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 28,
    refPitchHz: 202,
    baseLengthScale: 1.01,
    noiseScale: 0.65,
    noiseW: 0.78,
  },
  vi_vieneu_thuydung: {
    id: 'vi_vieneu_thuydung',
    citVoiceName: 'Thùy Dung',
    name: 'Thùy Dung',
    gender: 'Nữ',
    role: 'CIT VieNeu v3 · Nữ Miền Nam · Tin tức',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 44,
    refPitchHz: 220,
    baseLengthScale: 0.96,
    noiseScale: 0.66,
    noiseW: 0.79,
  },
  cit_quynhanh: {
    id: 'cit_quynhanh',
    citVoiceName: 'Quỳnh Anh',
    name: 'Quỳnh Anh',
    gender: 'Nữ',
    role: 'CIT VieNeu v3 · Nữ Miền Bắc · Đọc truyện',
    modelId: 'vi_VN-vais1000-medium',
    speakerId: 0,
    refPitchHz: 208,
    baseLengthScale: 1.01,
    noiseScale: 0.66,
    noiseW: 0.8,
  },
  cit_ngoclinh: {
    id: 'cit_ngoclinh',
    citVoiceName: 'Ngọc Linh',
    name: 'Ngọc Linh',
    gender: 'Nữ',
    role: 'CIT VieNeu v3 · Nữ Miền Bắc · Kể chuyện',
    modelId: 'vi_VN-25hours_single-low',
    speakerId: 0,
    refPitchHz: 210,
    baseLengthScale: 1.02,
    noiseScale: 0.66,
    noiseW: 0.79,
  },
  cit_doantrang: {
    id: 'cit_doantrang',
    citVoiceName: 'Đoan Trang',
    name: 'Đoan Trang',
    gender: 'Nữ',
    role: 'CIT VieNeu v3 · Nữ Miền Bắc · Thanh lịch',
    modelId: 'vi_VN-vais1000-medium',
    speakerId: 0,
    refPitchHz: 204,
    baseLengthScale: 1.0,
    noiseScale: 0.66,
    noiseW: 0.8,
  },
  cit_thucdoan: {
    id: 'cit_thucdoan',
    citVoiceName: 'Thục Đoan',
    name: 'Thục Đoan',
    gender: 'Nữ',
    role: 'CIT VieNeu v3 · Nữ Miền Nam · Kể chuyện',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 35,
    refPitchHz: 198,
    baseLengthScale: 1.03,
    noiseScale: 0.64,
    noiseW: 0.78,
  },
  cit_myduyen: {
    id: 'cit_myduyen',
    citVoiceName: 'Mỹ Duyên',
    name: 'Mỹ Duyên',
    gender: 'Nữ',
    role: 'CIT VieNeu v3 · Nữ Miền Nam · Đọc truyện',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 41,
    refPitchHz: 215,
    baseLengthScale: 1.01,
    noiseScale: 0.65,
    noiseW: 0.78,
  },
  cit_kimthanh: {
    id: 'cit_kimthanh',
    citVoiceName: 'Kim Thanh',
    name: 'Kim Thanh',
    gender: 'Nữ',
    role: 'CIT VieNeu v3 · Nữ Miền Nam · Đọc truyện',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 36,
    refPitchHz: 206,
    baseLengthScale: 1.0,
    noiseScale: 0.65,
    noiseW: 0.78,
  },
  vi_vivos_male_clear: {
    id: 'vi_vivos_male_clear',
    citVoiceName: 'Hải Đăng',
    name: 'Hải Đăng',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Bắc · Chuẩn mặc định',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 0,
    refPitchHz: 132,
    baseLengthScale: 1.0,
    noiseScale: 0.64,
    noiseW: 0.78,
  },
  cit_minhduc: {
    id: 'cit_minhduc',
    citVoiceName: 'Minh Đức',
    name: 'Minh Đức',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Bắc · Tin tức',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 3,
    refPitchHz: 126,
    baseLengthScale: 0.99,
    noiseScale: 0.64,
    noiseW: 0.78,
  },
  vi_vieneu_thienminh: {
    id: 'vi_vieneu_thienminh',
    citVoiceName: 'Thiện Minh',
    name: 'Thiện Minh',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Bắc · Kể chuyện trầm ấm',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 24,
    refPitchHz: 118,
    baseLengthScale: 1.03,
    noiseScale: 0.63,
    noiseW: 0.77,
  },
  vi_vieneu_quangson: {
    id: 'vi_vieneu_quangson',
    citVoiceName: 'Quang Sơn',
    name: 'Quang Sơn',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Trung · Tự nhiên',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 12,
    refPitchHz: 124,
    baseLengthScale: 1.02,
    noiseScale: 0.64,
    noiseW: 0.77,
  },
  cit_minhtriet: {
    id: 'cit_minhtriet',
    citVoiceName: 'Minh Triết',
    name: 'Minh Triết',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Nam · Tin tức',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 7,
    refPitchHz: 138,
    baseLengthScale: 0.98,
    noiseScale: 0.65,
    noiseW: 0.78,
  },
  vi_vivos_male_deep: {
    id: 'vi_vivos_male_deep',
    citVoiceName: 'Thái Sơn',
    name: 'Minh Quân',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Nam · Phóng sự',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 8,
    refPitchHz: 136,
    baseLengthScale: 0.99,
    noiseScale: 0.65,
    noiseW: 0.78,
  },
  vi_vivos_male_command: {
    id: 'vi_vivos_male_command',
    citVoiceName: 'Quốc Tuấn',
    name: 'Quốc Việt',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Bắc · Hùng tráng',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 4,
    refPitchHz: 134,
    baseLengthScale: 0.95,
    noiseScale: 0.64,
    noiseW: 0.78,
  },
  cit_thientamduc: {
    id: 'cit_thientamduc',
    citVoiceName: 'Thiền Tâm Đức',
    name: 'Thiền Tâm Đức',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Bắc · Kể chuyện sâu lắng',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 24,
    refPitchHz: 114,
    baseLengthScale: 1.06,
    noiseScale: 0.62,
    noiseW: 0.76,
  },
  cit_phamtuyen: {
    id: 'cit_phamtuyen',
    citVoiceName: 'Phạm Tuyên',
    name: 'Phạm Tuyên',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Bắc · Tự nhiên',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 5,
    refPitchHz: 128,
    baseLengthScale: 1.0,
    noiseScale: 0.64,
    noiseW: 0.78,
  },
  cit_thaison: {
    id: 'cit_thaison',
    citVoiceName: 'Thái Sơn',
    name: 'Thái Sơn',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Nam · Kể chuyện',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 18,
    refPitchHz: 125,
    baseLengthScale: 1.02,
    noiseScale: 0.64,
    noiseW: 0.78,
  },
  cit_xuanvinh: {
    id: 'cit_xuanvinh',
    citVoiceName: 'Xuân Vĩnh',
    name: 'Xuân Vĩnh',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Bắc · Tự nhiên',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 14,
    refPitchHz: 140,
    baseLengthScale: 0.99,
    noiseScale: 0.65,
    noiseW: 0.78,
  },
  cit_thanhbinh: {
    id: 'cit_thanhbinh',
    citVoiceName: 'Thanh Bình',
    name: 'Thanh Bình',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Bắc · Kể chuyện',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 3,
    refPitchHz: 122,
    baseLengthScale: 1.03,
    noiseScale: 0.63,
    noiseW: 0.77,
  },
  cit_ductri: {
    id: 'cit_ductri',
    citVoiceName: 'Đức Trí',
    name: 'Đức Trí',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Nam · Đọc truyện',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 18,
    refPitchHz: 128,
    baseLengthScale: 1.02,
    noiseScale: 0.64,
    noiseW: 0.78,
  },
  cit_quoctuan: {
    id: 'cit_quoctuan',
    citVoiceName: 'Quốc Tuấn',
    name: 'Quốc Tuấn',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Bắc · Tự nhiên',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 0,
    refPitchHz: 135,
    baseLengthScale: 0.98,
    noiseScale: 0.65,
    noiseW: 0.78,
  },
  cit_adam: {
    id: 'cit_adam',
    citVoiceName: 'Adam',
    name: 'Adam',
    gender: 'Nam',
    role: 'CIT VieNeu v3 · Nam Miền Nam · Tự nhiên',
    modelId: 'vi_VN-vivos-x_low',
    speakerId: 7,
    refPitchHz: 142,
    baseLengthScale: 0.98,
    noiseScale: 0.65,
    noiseW: 0.78,
  },
};

const LEGACY_VOICE_MAP: Record<string, BaseVoiceId> = {
  Charon: 'vi_vieneu_thienminh',
  Fenrir: 'vi_vivos_male_clear',
  Puck: 'vi_vivos_male_command',
  Kore: 'vi_vais_female',
  Zephyr: 'vi_vieneu_ngochuyen',
  vi_vieneu_maianh: 'vi_vais_female',
  vi_vieneu_haidang: 'vi_vivos_male_clear',
  vi_25h_female: 'vi_vais_female',
  vi_vivos_female_fast: 'vi_vieneu_thuydung',
  vi_viettel_tienquan: 'vi_vivos_male_clear',
  vi_viettel_baoquoc: 'vi_vieneu_quangson',
  vi_vivos_female_news: 'vi_vais_female',
  vi_vivos_female_central: 'vi_viettel_maingoc',
  vi_vivos_female_south_warm: 'vi_vieneu_ngoctran',
  vi_vivos_female_south_bright: 'vi_vieneu_thuydung',
  vi_vivos_male_north_young: 'vi_vivos_male_clear',
  vi_vivos_male_central: 'vi_vieneu_quangson',
  vi_vivos_male_south_clear: 'vi_vivos_male_deep',
  vi_vivos_male_south_deep: 'vi_vivos_male_deep',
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
  engineLabel?: string;
  clonedReal?: boolean;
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
    try {
      sharedWorker.postMessage({
        type: 'setGpuPreference',
        gpuPreference: getLocalGpuConfig().gpuMode,
      });
    } catch {
      // ignore
    }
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
      const detail = [err.message, err.filename ? `${err.filename}:${err.lineno}` : '']
        .filter(Boolean)
        .join(' · ');
      const failure = new Error(detail ? `Lỗi luồng giọng nói nền: ${detail}` : 'Lỗi luồng xử lý giọng nói nền.');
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
    const worker = getOrCreateTtsWorker();
    worker.postMessage({
      type: 'warmup',
      modelId: spec.modelId,
      secondaryModelId: spec.modelId === 'vi_VN-vivos-x_low' ? 'vi_VN-vais1000-medium' : 'vi_VN-vivos-x_low',
    });
  } catch {
    // ignore
  }
}

export const TTS_CANCELLED_ERROR_NAME = 'TtsSynthesisCancelledError';

export function createTtsCancelledError(): Error {
  const err = new Error('Đã dừng chuyển văn bản thành giọng nói.');
  err.name = TTS_CANCELLED_ERROR_NAME;
  return err;
}

export function isTtsCancelledError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { name?: string }).name === TTS_CANCELLED_ERROR_NAME);
}

let activeSynthesisGeneration = 0;
let activeSynthesisAbortController: AbortController | null = null;

export function cancelActiveTtsSynthesis(requestId?: number): void {
  activeSynthesisGeneration += 1;
  if (activeSynthesisAbortController) {
    try {
      activeSynthesisAbortController.abort();
    } catch {
      // ignore
    }
    activeSynthesisAbortController = null;
  }
  stopStreamingPlayback();

  if (sharedWorker) {
    if (requestId !== undefined) {
      sharedWorker.postMessage({ type: 'cancel', requestId });
      const pending = activeRequests.get(requestId);
      if (pending) {
        activeRequests.delete(requestId);
        pending.onError(createTtsCancelledError());
      }
    } else {
      for (const [id, pending] of activeRequests.entries()) {
        sharedWorker.postMessage({ type: 'cancel', requestId: id });
        activeRequests.delete(id);
        pending.onError(createTtsCancelledError());
      }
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
  { speakerId: 24, gender: 'Nam', regionHint: 'Bắc', pitchHz: 114, baseVoice: 'vi_vieneu_thienminh' },
  { speakerId: 3, gender: 'Nam', regionHint: 'Bắc', pitchHz: 120, baseVoice: 'vi_vieneu_thienminh' },
  { speakerId: 5, gender: 'Nam', regionHint: 'Trung', pitchHz: 124, baseVoice: 'vi_vieneu_thienminh' },
  { speakerId: 18, gender: 'Nam', regionHint: 'Nam', pitchHz: 126, baseVoice: 'vi_vieneu_thienminh' },
  { speakerId: 0, gender: 'Nam', regionHint: 'Bắc', pitchHz: 138, baseVoice: 'vi_vivos_male_clear' },
  { speakerId: 7, gender: 'Nam', regionHint: 'Nam', pitchHz: 142, baseVoice: 'vi_vivos_male_clear' },
  { speakerId: 14, gender: 'Nam', regionHint: 'Bắc', pitchHz: 154, baseVoice: 'vi_vivos_male_clear' },
  { speakerId: 28, gender: 'Nữ', regionHint: 'Nam', pitchHz: 198, baseVoice: 'vi_vieneu_ngoctran' },
  { speakerId: 22, gender: 'Nữ', regionHint: 'Bắc', pitchHz: 205, baseVoice: 'vi_vais_female' },
  { speakerId: 45, gender: 'Nữ', regionHint: 'Bắc', pitchHz: 208, baseVoice: 'vi_vais_female' },
  { speakerId: 35, gender: 'Nữ', regionHint: 'Trung', pitchHz: 210, baseVoice: 'vi_vieneu_ngoctran' },
  { speakerId: 36, gender: 'Nữ', regionHint: 'Bắc', pitchHz: 215, baseVoice: 'vi_vais_female' },
  { speakerId: 12, gender: 'Nữ', regionHint: 'Bắc', pitchHz: 225, baseVoice: 'vi_vais_female' },
  { speakerId: 41, gender: 'Nữ', regionHint: 'Nam', pitchHz: 230, baseVoice: 'vi_vieneu_ngoctran' },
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
      cloneSpeakerId = 36;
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

const VN_DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];

function readVietnameseThreeDigits(n: number, showLeadingZeroHundred: boolean): string {
  const hundred = Math.floor(n / 100);
  const ten = Math.floor((n % 100) / 10);
  const unit = n % 10;
  const parts: string[] = [];

  if (hundred > 0 || showLeadingZeroHundred) {
    parts.push(`${VN_DIGITS[hundred]} trăm`);
    if (ten === 0 && unit > 0) parts.push('linh');
  }

  if (ten > 1) {
    parts.push(`${VN_DIGITS[ten]} mươi`);
    if (unit === 1) parts.push('mốt');
    else if (unit === 4) parts.push('tư');
    else if (unit === 5) parts.push('lăm');
    else if (unit > 0) parts.push(VN_DIGITS[unit]);
  } else if (ten === 1) {
    parts.push('mười');
    if (unit === 5) parts.push('lăm');
    else if (unit > 0) parts.push(VN_DIGITS[unit]);
  } else if (unit > 0) {
    parts.push(VN_DIGITS[unit]);
  }

  return parts.join(' ');
}

export function vietnameseIntegerToWords(rawDigits: string): string {
  const trimmed = rawDigits.replace(/^0+/, '');
  if (!trimmed) return 'không';
  // Chuỗi dài quá 12 chữ số (số điện thoại, mã hiệu) -> đọc từng chữ số
  if (trimmed.length > 12 || (rawDigits.length > 1 && rawDigits.startsWith('0'))) {
    return rawDigits
      .split('')
      .map((d) => VN_DIGITS[Number(d)] ?? d)
      .join(' ');
  }

  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return rawDigits;
  if (num === 0) return 'không';

  const units = ['', 'nghìn', 'triệu', 'tỷ'];
  const groups: number[] = [];
  let rem = num;
  while (rem > 0) {
    groups.push(rem % 1000);
    rem = Math.floor(rem / 1000);
  }

  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const val = groups[i];
    if (val === 0) continue;
    const isMostSignificant = i === groups.length - 1;
    const words = readVietnameseThreeDigits(val, !isMostSignificant);
    if (words) {
      parts.push(units[i] ? `${words} ${units[i]}` : words);
    }
  }
  return parts.join(' ').trim();
}

/**
 * Đọc số hiệu, phiên hiệu đơn vị, nghị quyết, tuyến đường theo đúng khẩu ngữ phát thanh Việt Nam:
 *   214 -> "hai mười bốn" | 308 -> "ba linh tám" | 325 -> "ba hai lăm" | 240 -> "hai bốn mươi"
 *   361 -> "ba sáu mốt"   | 284 -> "hai tám tư"  | 108 -> "một linh tám" | 05 -> "không năm"
 *   35  -> "ba lăm"       | 24  -> "hai tư"      | 12  -> "mười hai"     | 100 -> "một trăm"
 */
export function readVietnameseSmartCodeNumber(rawDigits: string): string {
  const digits = rawDigits.trim();
  if (!/^\d+$/.test(digits)) return rawDigits;

  // Số có số 0 đứng đầu (VD: 05, 01, 09) -> đọc từng chữ số ("không năm", "không một")
  if (digits.length > 1 && digits.startsWith('0')) {
    return digits
      .split('')
      .map((d) => VN_DIGITS[Number(d)] ?? d)
      .join(' ');
  }

  // Số 1 chữ số
  if (digits.length === 1) {
    return VN_DIGITS[Number(digits)] ?? digits;
  }

  // Số 2 chữ số (VD: 12 -> mười hai, 24 -> hai tư, 35 -> ba lăm, 48 -> bốn tám, 20 -> hai mươi)
  if (digits.length === 2) {
    const a = Number(digits[0]);
    const b = Number(digits[1]);
    if (a === 1) {
      if (b === 0) return 'mười';
      if (b === 5) return 'mười lăm';
      return `mười ${VN_DIGITS[b]}`;
    }
    if (b === 0) return `${VN_DIGITS[a]} mươi`;
    if (b === 1) return `${VN_DIGITS[a]} mốt`;
    if (b === 4) return `${VN_DIGITS[a]} tư`;
    if (b === 5) return `${VN_DIGITS[a]} lăm`;
    return `${VN_DIGITS[a]} ${VN_DIGITS[b]}`;
  }

  // Số 3 chữ số (VD: 214 -> hai mười bốn, 308 -> ba linh tám, 325 -> ba hai lăm, 240 -> hai bốn mươi)
  if (digits.length === 3) {
    const a = Number(digits[0]);
    const b = Number(digits[1]);
    const c = Number(digits[2]);
    if (b === 0 && c === 0) {
      return `${VN_DIGITS[a]} trăm`;
    }
    if (b === 0) {
      if (c === 4) return `${VN_DIGITS[a]} linh tư`;
      return `${VN_DIGITS[a]} linh ${VN_DIGITS[c]}`;
    }
    if (b === 1) {
      if (c === 0) return `${VN_DIGITS[a]} một không`;
      if (c === 5) return `${VN_DIGITS[a]} mười lăm`;
      return `${VN_DIGITS[a]} mười ${VN_DIGITS[c]}`;
    }
    if (c === 0) {
      return `${VN_DIGITS[a]} ${VN_DIGITS[b]} mươi`;
    }
    if (c === 1) return `${VN_DIGITS[a]} ${VN_DIGITS[b]} mốt`;
    if (c === 4) return `${VN_DIGITS[a]} ${VN_DIGITS[b]} tư`;
    if (c === 5) return `${VN_DIGITS[a]} ${VN_DIGITS[b]} lăm`;
    return `${VN_DIGITS[a]} ${VN_DIGITS[b]} ${VN_DIGITS[c]}`;
  }

  // Số 4 chữ số dạng mã hiệu/tổng đài (VD: 4052 -> bốn không năm hai, 1900 -> một chín không không)
  if (digits.length === 4) {
    return digits
      .split('')
      .map((d) => VN_DIGITS[Number(d)] ?? d)
      .join(' ');
  }

  return vietnameseIntegerToWords(digits);
}

const STOP_WORDS_BEFORE_CODE_NUMBER =
  /\b(?:năm|tháng|ngày|quý|đợt|lần|tuổi|giờ|phút|giây|tỷ|triệu|nghìn|ngàn|trăm|hơn|gần|khoảng|trên|dưới|có|gồm|đạt|tăng|giảm|với|là|từ|đến)$/i;

export function normalizeVietnameseForTts(raw: string): string {
  let text = raw
    .replace(/\r\n/g, '\n')
    .replace(/[*#_`~]+/g, ' ')
    .replace(/[“”„‟"«»]/g, ' ')
    .replace(/[‘’‚‛']/g, ' ')
    .replace(/[()[\]{}]/g, ', ')
    .replace(/[—–]/g, ', ');

  // Chuyển số La Mã đứng sau các từ khóa nghiệp vụ phát thanh (VD: Đại hội XIV, Quân khu IV, Quý III)
  text = text.replace(
    /\b(Đại hội|Quân khu|Quân đoàn|Sư đoàn|Lữ đoàn|Trung đoàn|Tiểu đoàn|Quý|Tháng|Phần|Mục|Chương|Khoản|lần thứ|khóa)\s+(XX|XIX|XVIII|XVII|XVI|XV|XIV|XIII|XII|XI|IX|VIII|VII|VI|IV|III|II|X|V|I)\b/gi,
    (_, prefix: string, roman: string) => `${prefix} ${ROMAN_MAP[roman.toUpperCase()] || roman}`
  );

  // Ngày tháng năm & giờ phút (ưu tiên "tháng tư" thay cho "tháng bốn")
  text = text.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (_, d: string, m: string, y: string) => {
    const monthStr = Number(m) === 4 ? 'tư' : m;
    return `${d} tháng ${monthStr} năm ${y}`;
  });
  text = text.replace(/\b(\d{1,2})\/(\d{1,2})\b/g, (_, d: string, m: string) => {
    const monthStr = Number(m) === 4 ? 'tư' : m;
    return `${d} tháng ${monthStr}`;
  });
  text = text.replace(/\b(tháng)\s+0?4\b/gi, '$1 tư');
  text = text.replace(/\b(\d{1,2})[h:](\d{2})\b/gi, (_, h: string, m: string) => {
    const hour = Number(h);
    const min = Number(m);
    return min === 0 ? `${hour} giờ` : `${hour} giờ ${min} phút`;
  });

  // Bỏ dấu chấm ngăn cách hàng nghìn trong số tiền/số liệu (VD: 1.500.000 -> 1500000)
  text = text.replace(/\b(\d{1,3})(?:\.(\d{3}))+\b/g, (match) => match.replace(/\./g, ''));

  // Số thập phân dấu phẩy (VD: 8,5% -> 8 phẩy 5 phần trăm)
  text = text.replace(/\b(\d+),(\d+)\b/g, '$1 phẩy $2');

  // Đơn vị tiền tệ, phần trăm và cỡ nòng vũ khí phổ biến
  text = text.replace(/(\d+)\s*(?:VNĐ|VND|đồng|đ)\b/gi, '$1 đồng');
  text = text.replace(/(\d+(?:\s+phẩy\s+\d+)?)\s*%/g, '$1 phần trăm');
  text = text.replace(/\b(\d{4})\s*-\s*(\d{4})\b/g, '$1 đến $2');
  text = text.replace(/\b(\d+(?:\s+phẩy\s+\d+)?)\s*mm\b/gi, (_, n: string) => {
    if (/^\d{2,3}$/.test(n.trim())) return `${readVietnameseSmartCodeNumber(n.trim())} mi li mét`;
    return `${n} mi li mét`;
  });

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

  // 1. Đọc thông minh phiên hiệu đơn vị quân đội / cơ quan (kể cả có tên binh chủng xen giữa, VD: "Lữ đoàn 214", "Lữ đoàn Pháo phòng không 214", "Bệnh viện Trung ương Quân đội 108", "Sư đoàn 325", "Trung đoàn 240")
  const unitDesignationRe =
    /(^|[^\p{L}\p{N}])((?:Lữ đoàn|Trung đoàn|Sư đoàn|Quân đoàn|Quân khu|Tiểu đoàn|Đại đội|Trung đội|Tiểu đội|Khẩu đội|Phân đội|Biên đội|Phi đội|Hải đoàn|Hải đội|Chi đội|Đoàn|Bệnh viện|Viện|Tổng kho|Kho|Xưởng|Trạm|Nhà máy|Học viện|Bộ Tư lệnh|Đơn vị|Cơ sở)(?:\s+(?:số|[\p{L}-]+)){0,5})\s+(K|X|E|F|D|C|B|A)?(\d{2,4})([A-Za-z]?)(?=$|[^\p{L}\p{N}])/giu;

  text = text.replace(
    unitDesignationRe,
    (
      fullMatch,
      lead: string,
      prefixChunk: string,
      letterPrefix: string | undefined,
      digits: string,
      letterSuffix: string
    ) => {
      // Không nhầm năm (19xx/20xx) hoặc cụm số đếm ("Lữ đoàn năm 2026", "Đơn vị có 250")
      if (digits.length === 4 && /^(19|20)\d{2}$/.test(digits)) return fullMatch;
      if (STOP_WORDS_BEFORE_CODE_NUMBER.test(prefixChunk.trim())) return fullMatch;
      const smart = readVietnameseSmartCodeNumber(digits);
      const lp = letterPrefix ? `${letterPrefix} ` : '';
      const ls = letterSuffix ? ` ${letterSuffix}` : '';
      return `${lead}${prefixChunk} ${lp}${smart}${ls}`;
    }
  );

  // 2. Đọc thông minh số văn bản, nghị quyết, chỉ thị, nghị định, thông tư (VD: "Nghị quyết 35" -> "Nghị quyết ba lăm", "Nghị định 168" -> "Nghị định một sáu tám", "Chỉ thị 05" -> "Chỉ thị không năm")
  const directiveRe =
    /(^|[^\p{L}\p{N}])((?:Nghị quyết|Chỉ thị|Nghị định|Thông tư|Quyết định|Kết luận|Kế hoạch|Công điện|Đề án|Mệnh lệnh)(?:\s+số)?)\s+(\d{2,3})([A-Za-z]?)(?=$|[^\p{L}\p{N}])/giu;

  text = text.replace(
    directiveRe,
    (_, lead: string, prefixChunk: string, digits: string, letterSuffix: string) => {
      const smart = readVietnameseSmartCodeNumber(digits);
      const ls = letterSuffix ? ` ${letterSuffix}` : '';
      return `${lead}${prefixChunk} ${smart}${ls}`;
    }
  );

  // 3. Đọc thông minh tuyến đường, quốc lộ, cao tốc, ngõ, số phòng, đường dây nóng (VD: "Quốc lộ 217", "Ngõ 214", "Đường dây nóng 113")
  const routeAndCodeRe =
    /(^|[^\p{L}\p{N}])((?:Quốc lộ|Tỉnh lộ|Cao tốc|Tuyến đường|Tuyến|Ngõ|Hẻm|Số nhà|Phòng|Kênh|Đường dây nóng|Tổng đài|Hotline)(?:\s+số)?)\s+(\d{2,4})([A-Za-z]?)(?=$|[^\p{L}\p{N}])/giu;

  text = text.replace(
    routeAndCodeRe,
    (fullMatch, lead: string, prefixChunk: string, digits: string, letterSuffix: string) => {
      if (digits.length === 4 && /^(19|20)\d{2}$/.test(digits) && !/Tổng đài|Hotline|Đường dây nóng/i.test(prefixChunk)) {
        return fullMatch;
      }
      const smart =
        /Đường dây nóng|Tổng đài|Hotline/i.test(prefixChunk)
          ? digits
              .split('')
              .map((d) => VN_DIGITS[Number(d)] ?? d)
              .join(' ')
          : readVietnameseSmartCodeNumber(digits);
      const ls = letterSuffix ? ` ${letterSuffix}` : '';
      return `${lead}${prefixChunk} ${smart}${ls}`;
    }
  );

  // 4. Đọc thông minh ký hiệu khí tài, vũ khí có dấu gạch nối (VD: AK-47 -> AK bốn bảy, T-54 -> T năm tư, B-52 -> B năm hai, Su-30 -> Su ba mươi)
  text = text.replace(
    /\b([A-Za-z]{1,4})-(\d{2,3})\b/g,
    (_, modelPrefix: string, digits: string) => `${modelPrefix} ${readVietnameseSmartCodeNumber(digits)}`
  );

  // 5. Các con số đếm, năm, số liệu còn lại chuyển sang số tiếng Việt chuẩn (VD: 82 năm -> tám mươi hai năm, 2026 -> hai nghìn không trăm hai mươi sáu)
  text = text.replace(/\d+/g, (digits) => vietnameseIntegerToWords(digits));

  return text
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/,\s*,+/g, ', ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export interface TextChunk {
  text: string;
  pauseMs: number;
}

export function splitVietnameseSentences(raw: string, maxChars = 155): TextChunk[] {
  // Hỗ trợ trọn vẹn thẻ ngắt nghỉ [nghỉ 1s], [nghỉ 0.5s], [pause 2s] và từ điển phát âm chuẩn CIT Voice Studio
  const dictApplied = applyCitPronunciationDict(raw);
  const pauseSegments = hasCitPauseTags(dictApplied)
    ? splitCitPauseTags(dictApplied)
    : [{ text: dictApplied, pauseSec: 0 }];

  const chunks: TextChunk[] = [];

  for (const pSeg of pauseSegments) {
    const normalized = normalizeVietnameseForTts(pSeg.text);
    const explicitPauseMs = Math.round(Math.max(0, pSeg.pauseSec) * 1000);
    if (!normalized) {
      if (explicitPauseMs > 0 && chunks.length > 0) {
        chunks[chunks.length - 1].pauseMs += explicitPauseMs;
      }
      continue;
    }

    const startLen = chunks.length;
    const paragraphs = normalized
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);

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

    if (explicitPauseMs > 0 && chunks.length > startLen) {
      chunks[chunks.length - 1].pauseMs = explicitPauseMs;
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

export function encodeMonoWav(pcm: Float32Array, sampleRate: number): Blob {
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
// GIẢI MÃ & HẬU KỲ GIỌNG ĐỌC AI NEURAL HD 24KHZ (MIỄN PHÍ 100%)
// =========================================================================

async function decodeNeuralBase64ToMonoPcm(
  audioBase64: string
): Promise<{ pcm: Float32Array; sampleRate: number }> {
  const binary = atob(audioBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
    const len = decoded.length;
    const mono = new Float32Array(len);
    if (decoded.numberOfChannels === 1) {
      mono.set(decoded.getChannelData(0));
    } else {
      const c0 = decoded.getChannelData(0);
      const c1 = decoded.getChannelData(1);
      for (let i = 0; i < len; i++) {
        mono[i] = (c0[i] + c1[i]) * 0.5;
      }
    }
    return { pcm: mono, sampleRate: decoded.sampleRate };
  } finally {
    ctx.close().catch(() => {});
  }
}

function resamplePcmCubicSmooth(pcm: Float32Array, factor: number): Float32Array {
  if (Math.abs(factor - 1) < 0.008) return pcm;
  const len = pcm.length;
  const outLen = Math.max(1, Math.floor(len / factor));
  const out = new Float32Array(outLen);
  const last = len - 1;
  for (let i = 0; i < outLen; i++) {
    const pos = i * factor;
    const i1 = Math.floor(pos);
    const t = pos - i1;
    const i0 = i1 > 0 ? i1 - 1 : 0;
    const i2 = i1 < last ? i1 + 1 : last;
    const i3 = i1 + 2 <= last ? i1 + 2 : last;
    const p0 = pcm[i0];
    const p1 = pcm[i1];
    const p2 = pcm[i2];
    const p3 = pcm[i3];
    const t2 = t * t;
    const t3 = t2 * t;
    out[i] =
      0.5 *
      (2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  }
  return out;
}

/**
 * Co giãn tốc độ giữ nguyên 100% cao độ & âm sắc giọng thật (WSOLA pitch-preserving time-stretch).
 * Dùng cho giọng nhân bản AI khi người dùng chủ động đổi thanh tốc độ đọc — tuyệt đối không làm méo giọng (chipmunk/trầm giả).
 */
function timeStretchPreservePitchWsola(pcm: Float32Array, speed: number, sampleRate: number): Float32Array {
  if (Math.abs(speed - 1) < 0.03 || pcm.length < sampleRate * 0.15) return pcm;
  const clampedSpeed = Math.max(0.75, Math.min(1.35, speed));
  const winLen = Math.max(256, Math.round(sampleRate * 0.032)); // 32ms frame (~4-8 chu kỳ thanh quản)
  const halfWin = Math.floor(winLen / 2);
  const synHop = halfWin;
  const anaHop = Math.max(64, Math.round(synHop * clampedSpeed));
  const searchRadius = Math.max(32, Math.round(sampleRate * 0.008)); // ±8ms tìm pha khớp sóng

  // Cửa sổ Hann chuẩn để chồng lấp mượt không gợn
  const hann = new Float32Array(winLen);
  for (let i = 0; i < winLen; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winLen - 1)));
  }

  const outLen = Math.max(winLen, Math.round(pcm.length / clampedSpeed) + winLen);
  const out = new Float32Array(outLen);
  const norm = new Float32Array(outLen);

  let inPos = 0;
  let outPos = 0;
  const maxInStart = pcm.length - winLen;

  while (inPos <= maxInStart && outPos + winLen <= outLen) {
    let bestIn = inPos;
    if (outPos > 0) {
      const minCand = Math.max(0, inPos - searchRadius);
      const maxCand = Math.min(maxInStart, inPos + searchRadius);
      let bestCorr = -Infinity;
      // So khớp tương quan chéo nửa đầu khung mới với đuôi đã trộn để nối pha liền mạch
      for (let cand = minCand; cand <= maxCand; cand += 2) {
        let corr = 0;
        let e1 = 0;
        let e2 = 0;
        for (let j = 0; j < halfWin; j += 2) {
          const a = out[outPos + j];
          const b = pcm[cand + j];
          corr += a * b;
          e1 += a * a;
          e2 += b * b;
        }
        const score = corr / (Math.sqrt(e1 * e2) + 1e-7);
        if (score > bestCorr) {
          bestCorr = score;
          bestIn = cand;
        }
      }
    }

    for (let j = 0; j < winLen; j++) {
      const w = hann[j];
      out[outPos + j] += pcm[bestIn + j] * w;
      norm[outPos + j] += w;
    }

    inPos += anaHop;
    outPos += synHop;
  }

  const finalLen = Math.min(outLen, outPos + halfWin);
  const result = new Float32Array(finalLen);
  for (let i = 0; i < finalLen; i++) {
    result[i] = norm[i] > 1e-4 ? out[i] / norm[i] : out[i];
  }
  return result;
}

/**
 * Trích xuất đoạn giọng mẫu sạch chuẩn phòng thu 24kHz 16-bit mono WAV (tối ưu 5.0–7.4 giây):
 * - Giữ tối đa 7.4 giây tiếng nói liên tục (khớp trọn cửa sổ 8.0s của VieNeu-TTS v3 Speaker Encoder + MOSS ref_codes)
 * - Cắt chính xác theo ranh giới ngắt câu/từ tự nhiên (không cắt cụt âm tiết)
 * - Chỉ lọc hạ âm < 40Hz + chuẩn hóa RMS tiếng nói về -16 dBFS (KHÔNG dùng noise gate nhân tạo để bộ lọc neural của mô hình giữ 100% độ ấm & màu giọng thật!)
 */
export async function extractCleanCloneReferenceWav(audioDataUrl: string): Promise<{
  base64: string;
  mimeType: 'audio/wav';
  dataUrl: string;
  durationSec: number;
  qualityLabel: string;
}> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const resp = await fetch(audioDataUrl);
    const arr = await resp.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arr);

    const srcSr = decoded.sampleRate;
    const len = decoded.length;
    if (len < srcSr * 0.8) {
      throw new Error('Đoạn ghi âm giọng mẫu quá ngắn (< 1 giây). Vui lòng đọc rõ ràng khoảng 4–5 giây để AI nhân bản giống giọng bạn nhất.');
    }

    const mono = new Float32Array(len);
    if (decoded.numberOfChannels === 1) {
      mono.set(decoded.getChannelData(0));
    } else {
      const c0 = decoded.getChannelData(0);
      const c1 = decoded.getChannelData(1);
      for (let i = 0; i < len; i++) mono[i] = (c0[i] + c1[i]) * 0.5;
    }

    // Khử DC offset ngay từ đầu
    let dcSum = 0;
    for (let i = 0; i < len; i++) dcSum += mono[i];
    const dcMean = dcSum / len;
    if (Math.abs(dcMean) > 1e-4) {
      for (let i = 0; i < len; i++) mono[i] -= dcMean;
    }

    // Phân tích năng lượng từng khung 40ms để cắt chính xác tiếng nói & tìm khoảng lặng ngắt từ
    const frameStep = Math.max(1, Math.floor(srcSr * 0.04));
    const frameEnergies: number[] = [];
    for (let pos = 0; pos < len; pos += frameStep) {
      const end = Math.min(len, pos + frameStep);
      let s = 0;
      for (let i = pos; i < end; i++) s += mono[i] * mono[i];
      frameEnergies.push(Math.sqrt(s / Math.max(1, end - pos)));
    }

    const sortedE = [...frameEnergies].sort((a, b) => a - b);
    const noiseFloor = sortedE[Math.floor(sortedE.length * 0.12)] || 0.001;
    const speechRef = sortedE[Math.floor(sortedE.length * 0.92)] || 0;

    if (speechRef < 0.0025) {
      throw new Error('Không phát hiện tiếng nói trong bản ghi âm (âm lượng quá nhỏ hoặc micro bị tắt). Vui lòng kiểm tra micro và ghi âm lại.');
    }

    const silenceThresh = Math.max(noiseFloor * 1.8, speechRef * 0.14, 0.004);
    let firstActive = 0;
    while (firstActive < frameEnergies.length && frameEnergies[firstActive] < silenceThresh) firstActive++;
    let lastActive = frameEnergies.length - 1;
    while (lastActive > firstActive && frameEnergies[lastActive] < silenceThresh) lastActive--;

    let startSample = Math.max(0, (firstActive - 2) * frameStep);
    let endSample = Math.min(len, (lastActive + 3) * frameStep);
    if (endSample - startSample < srcSr * 1.4) {
      startSample = 0;
      endSample = Math.min(len, Math.floor(srcSr * 5.8));
    }

    // Cửa sổ vàng 4.6–5.0s: giữ trọn ~90–95% độ giống giọng thật, đồng thời giảm thêm thời gian prefill CPU & dung lượng tải mẫu!
    const maxWindowSamples = Math.floor(srcSr * 5.0);
    if (endSample - startSample > maxWindowSamples) {
      const targetWinFrames = Math.floor((srcSr * 4.6) / frameStep);
      let bestStartFrame = firstActive;
      let bestScore = -1;
      for (let f = firstActive; f + targetWinFrames <= lastActive + 1; f++) {
        let score = 0;
        for (let k = 0; k < targetWinFrames; k++) score += Math.min(frameEnergies[f + k], speechRef * 1.2);
        const edgeBonus =
          (frameEnergies[f] < silenceThresh * 1.4 ? speechRef * 1.5 : 0) +
          (frameEnergies[Math.min(frameEnergies.length - 1, f + targetWinFrames - 1)] < silenceThresh * 1.4
            ? speechRef * 1.5
            : 0);
        if (score + edgeBonus > bestScore) {
          bestScore = score + edgeBonus;
          bestStartFrame = f;
        }
      }
      startSample = Math.max(0, bestStartFrame * frameStep);
      endSample = Math.min(len, startSample + Math.floor(srcSr * 4.8));
    }

    const trimmed = mono.subarray(startSample, endSample);
    const targetSr = 24000;
    const outLen = Math.max(1, Math.round((trimmed.length * targetSr) / srcSr));
    const offline = new OfflineAudioContext(1, outLen, targetSr);
    const srcBuf = offline.createBuffer(1, trimmed.length, srcSr);
    srcBuf.getChannelData(0).set(trimmed);

    const srcNode = offline.createBufferSource();
    srcNode.buffer = srcBuf;

    // Lọc hạ âm < 40Hz (chỉ cắt rung bàn/gió quạt, bảo toàn nguyên vẹn 100% âm trầm ngực & âm sắc giọng thật)
    const hpf = offline.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = 40;
    hpf.Q.value = 0.707;

    srcNode.connect(hpf);
    hpf.connect(offline.destination);
    srcNode.start(0);

    const rendered = await offline.startRendering();
    const rawOut = new Float32Array(rendered.getChannelData(0));

    // Đo mức RMS thực của các khung có tiếng nói (bỏ qua khoảng lặng & tiếng click chuột đột biến)
    const blkSize = Math.floor(targetSr * 0.025);
    const voicedRmsList: number[] = [];
    const blockRms: number[] = [];
    for (let i = 0; i < rawOut.length; i += blkSize) {
      const end = Math.min(rawOut.length, i + blkSize);
      let s = 0;
      for (let j = i; j < end; j++) s += rawOut[j] * rawOut[j];
      const r = Math.sqrt(s / Math.max(1, end - i));
      blockRms.push(r);
    }
    const sortedBlk = [...blockRms].sort((a, b) => a - b);
    const blkNoise = sortedBlk[Math.floor(sortedBlk.length * 0.1)] || 0.001;
    const blkHigh = sortedBlk[Math.floor(sortedBlk.length * 0.85)] || 0.02;
    const voicedGate = Math.max(blkNoise * 1.9, blkHigh * 0.25);

    for (const r of blockRms) {
      if (r >= voicedGate) voicedRmsList.push(r);
    }
    const voicedRms =
      voicedRmsList.length > 0
        ? voicedRmsList.reduce((a, b) => a + b, 0) / voicedRmsList.length
        : blkHigh || 0.05;

    // Chuẩn hóa độ lớn tiếng nói về chuẩn phòng thu -16 dBFS (RMS ~ 0.155) — giữ nguyên 100% dạng sóng tự nhiên, KHÔNG cắt gate làm biến dạng phụ âm!
    const targetRms = 0.155;
    const rmsGain = Math.max(0.45, Math.min(12.0, targetRms / Math.max(1e-4, voicedRms)));

    const finalPcm = new Float32Array(rawOut.length);
    for (let i = 0; i < rawOut.length; i++) {
      let v = rawOut[i] * rmsGain;
      const av = Math.abs(v);
      if (av > 0.9) {
        const excess = av - 0.9;
        v = Math.sign(v) * (0.9 + (0.07 * excess) / (0.07 + excess));
      }
      finalPcm[i] = Math.max(-0.97, Math.min(0.97, v));
    }

    // Bo mượt đầu & cuối 12ms để không có tiếng lách tách
    const fadeSamples = Math.min(Math.floor(targetSr * 0.012), Math.floor(rawOut.length / 4));
    for (let i = 0; i < fadeSamples; i++) {
      const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeSamples);
      finalPcm[i] *= w;
      finalPcm[rawOut.length - 1 - i] *= w;
    }

    const snrDb = Math.round(20 * Math.log10(Math.max(1.2, voicedRms / Math.max(1e-5, blkNoise))));
    const qualityLabel =
      snrDb >= 20
        ? `Rất sạch (${snrDb} dB SNR · Chuẩn phòng thu 24kHz)`
        : snrDb >= 12
        ? `Khá sạch (${snrDb} dB SNR · Chuẩn 24kHz)`
        : `Có tạp âm nhẹ (${snrDb} dB SNR · Nên thu nơi yên tĩnh hơn)`;

    const wavBlob = encodeMonoWav(finalPcm, targetSr);
    const dataUrl = await blobToDataUrl(wavBlob);
    const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
    const durationSec = Math.round((finalPcm.length / targetSr) * 10) / 10;

    return { base64, mimeType: 'audio/wav', dataUrl, durationSec, qualityLabel };
  } finally {
    ctx.close().catch(() => {});
  }
}

function splitNeuralRequestChunks(rawText: string, maxChars = 235): string[] {
  const clean = rawText
    .replace(/[\u200B-\u200D\uFEFF\r]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const out: string[] = [];
  const sentences = clean.split(/(?<=[.!?…])\s+/);
  let buf = '';

  const flush = () => {
    const t = buf.trim();
    if (t && /[\p{L}\p{N}]/u.test(t)) out.push(t);
    buf = '';
  };

  for (const s of sentences) {
    if (!s.trim()) continue;
    if (s.length <= maxChars) {
      if (!buf) buf = s;
      else if (buf.length + 1 + s.length <= maxChars) buf += ' ' + s;
      else {
        flush();
        buf = s;
      }
      continue;
    }
    flush();
    const clauses = s.split(/(?<=[,;:])\s+/);
    for (const c of clauses) {
      if (c.length <= maxChars) {
        if (!buf) buf = c;
        else if (buf.length + 1 + c.length <= maxChars) buf += ' ' + c;
        else {
          flush();
          buf = c;
        }
      } else {
        flush();
        const words = c.split(/\s+/);
        let wbuf = '';
        for (const w of words) {
          if (wbuf && wbuf.length + 1 + w.length > maxChars) {
            out.push(wbuf);
            wbuf = w;
          } else {
            wbuf = wbuf ? `${wbuf} ${w}` : w;
          }
        }
        if (wbuf) out.push(wbuf);
      }
    }
    flush();
  }
  flush();
  return out;
}

/**
 * Chia đoạn tối ưu tốc độ tối đa cho cả giọng dựng sẵn lẫn giọng nhân bản:
 * - Giọng người thật dựng sẵn: máy chủ tự tách <=165 ký tự và chạy 5 luồng song song (~1.2–2.5s),
 *   nên gửi tối đa 820 ký tự/lượt để cả bản tin hoàn tất chỉ trong 1 lượt mạng duy nhất!
 * - Giọng nhân bản thật: tách câu đầu <=85 ký tự để nghe ngay sau vài giây trong khi các đoạn sau chạy nối tiếp.
 */
function splitNeuralChunksProgressive(rawText: string, isClonedVoice: boolean): string[] {
  const clean = rawText
    .replace(/[\u200B-\u200D\uFEFF\r]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return [];

  if (!isClonedVoice) {
    // Giọng dựng sẵn: với bài ngắn (<= 460 ký tự) gửi 1 lượt duy nhất (~0.4–0.9s);
    // với bài dài (> 460 ký tự) tách câu đầu ngắn (~150 ký tự) chạy song song với phần còn lại -> có âm thanh nghe ngay sau ~0.4s!
    if (clean.length <= 460) {
      return [clean];
    }
    let cutNormal = -1;
    const headN = clean.slice(0, 175);
    for (const m of headN.matchAll(/[.!?…](?=\s|$)/g)) {
      const pos = (m.index ?? 0) + 1;
      if (pos >= 35 && pos <= 170) {
        cutNormal = pos;
        break;
      }
    }
    if (cutNormal > 0 && cutNormal < clean.length - 40) {
      const firstN = clean.slice(0, cutNormal).trim();
      const restN = clean.slice(cutNormal).trim();
      if (firstN && restN) {
        return [firstN, ...splitNeuralRequestChunks(restN, 2200)];
      }
    }
    return splitNeuralRequestChunks(clean, 2200);
  }

  // Nhân bản giọng thật Zero-Shot:
  // - Câu đầu ngắn (~45–68 ký tự) để phát ngay sau ~4–5s
  // - Các đoạn sau gom tối đa 275 ký tự (sát ngưỡng 300 của VieNeu) -> giảm ~40% số lượt gọi & giảm hẳn tổng thời gian bài dài!
  if (clean.length <= 72) {
    return [clean];
  }
  const tailMaxChars = 275;
  let cutIdx = -1;
  const searchEnd = Math.min(clean.length, 74);
  const head = clean.slice(0, searchEnd);
  for (const m of head.matchAll(/[.!?…](?=\s|$)/g)) {
    const pos = (m.index ?? 0) + 1;
    if (pos >= 16 && pos <= 70) {
      cutIdx = pos;
      break;
    }
  }
  if (cutIdx === -1) {
    for (const m of head.matchAll(/[,;:](?=\s|$)/g)) {
      const pos = (m.index ?? 0) + 1;
      if (pos >= 22 && pos <= 70) {
        cutIdx = pos;
        break;
      }
    }
  }
  if (cutIdx === -1) {
    const spacePos = head.lastIndexOf(' ', 66);
    if (spacePos >= 28) cutIdx = spacePos;
  }
  if (cutIdx > 0 && cutIdx < clean.length - 16) {
    const firstChunk = clean.slice(0, cutIdx).trim();
    const restText = clean.slice(cutIdx).trim();
    if (firstChunk && restText) {
      return [firstChunk, ...splitNeuralRequestChunks(restText, tailMaxChars)];
    }
  }
  return splitNeuralRequestChunks(clean, tailMaxChars);
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

function parseClientWavPcm(wavBytes: Uint8Array): {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  pcm: Uint8Array;
} | null {
  if (wavBytes.byteLength < 44) return null;
  const dv = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const riff = String.fromCharCode(wavBytes[0], wavBytes[1], wavBytes[2], wavBytes[3]);
  if (riff !== 'RIFF') return null;
  let offset = 12;
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let pcm: Uint8Array | null = null;
  while (offset + 8 <= wavBytes.byteLength) {
    const id = String.fromCharCode(
      wavBytes[offset],
      wavBytes[offset + 1],
      wavBytes[offset + 2],
      wavBytes[offset + 3]
    );
    const sz = dv.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    const dataEnd = Math.min(wavBytes.byteLength, dataStart + sz);
    if (id === 'fmt ' && dataEnd - dataStart >= 16) {
      numChannels = dv.getUint16(dataStart + 2, true);
      sampleRate = dv.getUint32(dataStart + 4, true);
      bitsPerSample = dv.getUint16(dataStart + 14, true);
    } else if (id === 'data') {
      pcm = wavBytes.subarray(dataStart, dataEnd);
      break;
    }
    offset = dataStart + sz + (sz % 2);
  }
  if (!pcm || pcm.byteLength < 16) return null;
  return { sampleRate, numChannels, bitsPerSample, pcm };
}

function stitchClientWavBuffers(wavList: Uint8Array[], pauseMs = 110): {
  wavBytes: Uint8Array;
  sampleRate: number;
  durationSec: number;
} | null {
  const parsed = wavList.map(parseClientWavPcm);
  if (parsed.some((p) => !p)) return null;
  const first = parsed[0]!;
  if (
    parsed.some(
      (p) =>
        p!.sampleRate !== first.sampleRate ||
        p!.numChannels !== first.numChannels ||
        p!.bitsPerSample !== first.bitsPerSample
    )
  ) {
    return null;
  }

  const bytesPerSample = Math.max(1, Math.floor(first.bitsPerSample / 8));
  const blockAlign = first.numChannels * bytesPerSample;
  const pauseBytes = Math.floor((first.sampleRate * pauseMs) / 1000) * blockAlign;
  let totalDataBytes = 0;
  for (let i = 0; i < parsed.length; i++) {
    if (i > 0) totalDataBytes += pauseBytes;
    totalDataBytes += parsed[i]!.pcm.byteLength;
  }

  const out = new Uint8Array(44 + totalDataBytes);
  const dv = new DataView(out.buffer);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) out[off + i] = str.charCodeAt(i);
  };
  writeStr(0, 'RIFF');
  dv.setUint32(4, 36 + totalDataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, first.numChannels, true);
  dv.setUint32(24, first.sampleRate, true);
  dv.setUint32(28, first.sampleRate * blockAlign, true);
  dv.setUint16(32, blockAlign, true);
  dv.setUint16(34, first.bitsPerSample, true);
  writeStr(36, 'data');
  dv.setUint32(40, totalDataBytes, true);

  let cursor = 44;
  for (let i = 0; i < parsed.length; i++) {
    if (i > 0) cursor += pauseBytes; // zero-initialized silence
    out.set(parsed[i]!.pcm, cursor);
    cursor += parsed[i]!.pcm.byteLength;
  }

  const durationSec = Math.max(0.5, totalDataBytes / (first.sampleRate * blockAlign));
  return { wavBytes: out, sampleRate: first.sampleRate, durationSec };
}

const clientPrewarmedKeys = new Map<string, number>();
const clientServerRefIds = new Map<string, string>();
const localGpuRefIds = new Map<string, string>();

// ============================================================================
// KẾT NỐI BỘ TĂNG TỐC GPU MÁY TÍNH (CẢ CARD TÍCH HỢP & CARD RỜI)
// ============================================================================

export type GpuPreferenceMode = 'auto' | 'discrete' | 'integrated' | 'cpu';

export interface LocalGpuConfig {
  enabled: boolean;
  url: string;
  useForAllVoices: boolean;
  gpuMode: GpuPreferenceMode;
}

export interface LocalGpuDeviceInfo {
  name: string;
  vendor: string;
  kind: 'discrete' | 'integrated';
}

export interface BrowserWebGpuInfo {
  supported: boolean;
  discreteName: string;
  integratedName: string;
  adapters: Array<{ name: string; vendor: string; kind: 'discrete' | 'integrated' }>;
}

export interface EmbeddedGpuEngineStatus {
  canManageLocally: boolean;
  isElectron: boolean;
  installed: boolean;
  autoEnabled?: boolean;
  state: 'idle' | 'installing' | 'starting' | 'ready' | 'error';
  ready: boolean;
  phaseMessage: string;
  progressPercent: number;
  gpuMode: string;
  detectedGpus: LocalGpuDeviceInfo[];
  activeGpuName: string;
  activeBackend: string;
  activeProviders: string[];
  localUrl: string;
  error?: string;
}

export interface LocalGpuHealth {
  reachable: boolean;
  ready: boolean;
  loading: boolean;
  gpuName: string;
  backend: string;
  activeProviders: string[];
  gpus: LocalGpuDeviceInfo[];
  error?: string;
  checkedAt: number;
}

const LOCAL_GPU_STORAGE_KEY = 'radio_local_gpu_config_v1';
const DEFAULT_LOCAL_GPU_URL = 'http://127.0.0.1:8787';

let cachedLocalGpuHealth: LocalGpuHealth | null = null;
let inflightLocalGpuProbe: Promise<LocalGpuHealth> | null = null;

export function getLocalGpuConfig(): LocalGpuConfig {
  const defaults: LocalGpuConfig = {
    enabled: true,
    url: DEFAULT_LOCAL_GPU_URL,
    useForAllVoices: false,
    gpuMode: 'auto',
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(LOCAL_GPU_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<LocalGpuConfig>;
    const validModes: GpuPreferenceMode[] = ['auto', 'discrete', 'integrated', 'cpu'];
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      url:
        typeof parsed.url === 'string' && parsed.url.trim().startsWith('http')
          ? parsed.url.trim().replace(/\/+$/, '')
          : DEFAULT_LOCAL_GPU_URL,
      useForAllVoices: Boolean(parsed.useForAllVoices),
      gpuMode:
        parsed.gpuMode && validModes.includes(parsed.gpuMode) ? parsed.gpuMode : 'auto',
    };
  } catch {
    return defaults;
  }
}

export function setLocalGpuConfig(next: Partial<LocalGpuConfig>): LocalGpuConfig {
  const merged: LocalGpuConfig = {
    ...getLocalGpuConfig(),
    ...next,
  };
  merged.url = (merged.url || DEFAULT_LOCAL_GPU_URL).trim().replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCAL_GPU_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // ignore storage quota errors
    }
  }
  cachedLocalGpuHealth = null;
  if (sharedWorker) {
    try {
      sharedWorker.postMessage({ type: 'setGpuPreference', gpuPreference: merged.gpuMode });
    } catch {
      // ignore
    }
  }
  return merged;
}

export function detectBrowserWebGpuSupport(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

export async function detectBrowserWebGpuAdapters(): Promise<BrowserWebGpuInfo> {
  const empty: BrowserWebGpuInfo = {
    supported: false,
    discreteName: '',
    integratedName: '',
    adapters: [],
  };
  if (typeof navigator === 'undefined' || !('gpu' in navigator)) return empty;
  type GpuAdapterLike = {
    info?: { vendor?: string; architecture?: string; device?: string; description?: string };
    requestAdapterInfo?: () => Promise<{ vendor?: string; architecture?: string; device?: string; description?: string }>;
  };
  const gpuNav = navigator as Navigator & {
    gpu?: { requestAdapter?: (opts?: { powerPreference?: string }) => Promise<GpuAdapterLike | null> };
  };
  if (!gpuNav.gpu?.requestAdapter) return empty;

  const readName = async (adapter: GpuAdapterLike | null): Promise<{ name: string; vendor: string } | null> => {
    if (!adapter) return null;
    let info = adapter.info;
    if (!info && typeof adapter.requestAdapterInfo === 'function') {
      try {
        info = await adapter.requestAdapterInfo();
      } catch {
        info = undefined;
      }
    }
    const vendor = (info?.vendor || '').trim();
    const desc = (info?.description || info?.device || info?.architecture || '').trim();
    const label = [desc || vendor || 'WebGPU Hardware'].filter(Boolean).join(' ').trim();
    return { name: label, vendor: vendor || 'GPU' };
  };

  try {
    const [hiAdapter, loAdapter] = await Promise.all([
      gpuNav.gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null),
      gpuNav.gpu.requestAdapter({ powerPreference: 'low-power' }).catch(() => null),
    ]);
    const [hiInfo, loInfo] = await Promise.all([readName(hiAdapter), readName(loAdapter)]);
    if (!hiInfo && !loInfo) return empty;

    const adapters: BrowserWebGpuInfo['adapters'] = [];
    if (hiInfo) {
      adapters.push({ name: hiInfo.name, vendor: hiInfo.vendor, kind: 'discrete' });
    }
    if (loInfo && (!hiInfo || loInfo.name.toLowerCase() !== hiInfo.name.toLowerCase())) {
      adapters.push({ name: loInfo.name, vendor: loInfo.vendor, kind: 'integrated' });
    }
    return {
      supported: true,
      discreteName: hiInfo?.name || '',
      integratedName: loInfo?.name || '',
      adapters,
    };
  } catch {
    return empty;
  }
}

export async function getEmbeddedGpuStatus(): Promise<EmbeddedGpuEngineStatus | null> {
  try {
    const resp = await fetch('/api/local-gpu-engine/status', { method: 'GET' });
    if (!resp.ok) return null;
    return (await resp.json()) as EmbeddedGpuEngineStatus;
  } catch {
    return null;
  }
}

export async function startEmbeddedGpu(
  gpuMode: GpuPreferenceMode = 'auto',
  forceRestart = false
): Promise<EmbeddedGpuEngineStatus | null> {
  try {
    cachedLocalGpuHealth = null;
    const resp = await fetch('/api/local-gpu-engine/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gpuMode, forceRestart }),
    });
    if (!resp.ok) return null;
    return (await resp.json()) as EmbeddedGpuEngineStatus;
  } catch {
    return null;
  }
}

export async function stopEmbeddedGpu(): Promise<EmbeddedGpuEngineStatus | null> {
  try {
    cachedLocalGpuHealth = null;
    const resp = await fetch('/api/local-gpu-engine/stop', { method: 'POST' });
    if (!resp.ok) return null;
    return (await resp.json()) as EmbeddedGpuEngineStatus;
  } catch {
    return null;
  }
}

export async function checkLocalGpuEngine(
  opts?: { force?: boolean; customUrl?: string }
): Promise<LocalGpuHealth> {
  const cfg = getLocalGpuConfig();
  const baseUrl = (opts?.customUrl || cfg.url || DEFAULT_LOCAL_GPU_URL).replace(/\/+$/, '');
  const now = Date.now();

  if (!opts?.force && cachedLocalGpuHealth && now - cachedLocalGpuHealth.checkedAt < 15_000) {
    return cachedLocalGpuHealth;
  }
  if (!opts?.force && inflightLocalGpuProbe) {
    return inflightLocalGpuProbe;
  }

  const probe = (async (): Promise<LocalGpuHealth> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 900);
    try {
      const resp = await fetch(`${baseUrl}/health`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as {
        ok?: boolean;
        ready?: boolean;
        loading?: boolean;
        gpuName?: string;
        backend?: string;
        activeProviders?: string[];
        gpus?: LocalGpuDeviceInfo[];
        error?: string;
      };
      const health: LocalGpuHealth = {
        reachable: Boolean(data?.ok),
        ready: Boolean(data?.ready),
        loading: Boolean(data?.loading),
        gpuName: data?.gpuName || 'GPU máy tính',
        backend: data?.backend || 'ONNX GPU',
        activeProviders: Array.isArray(data?.activeProviders) ? data.activeProviders : [],
        gpus: Array.isArray(data?.gpus) ? data.gpus : [],
        error: data?.error || undefined,
        checkedAt: Date.now(),
      };
      cachedLocalGpuHealth = health;
      return health;
    } catch {
      const offline: LocalGpuHealth = {
        reachable: false,
        ready: false,
        loading: false,
        gpuName: '',
        backend: '',
        activeProviders: [],
        gpus: [],
        checkedAt: Date.now(),
      };
      cachedLocalGpuHealth = offline;
      return offline;
    } finally {
      window.clearTimeout(timer);
    }
  })().finally(() => {
    inflightLocalGpuProbe = null;
  });

  inflightLocalGpuProbe = probe;
  return probe;
}

/**
 * Gửi ngầm mẫu giọng thật của người dùng lên máy chủ để lưu sẵn vào RAM (nhận refId) & tải sẵn lên bộ tổng hợp.
 * Nếu máy tính đang bật bộ tăng tốc GPU cục bộ (127.0.0.1:8787), cũng làm ấm luôn trên GPU cục bộ!
 */
export function prewarmClonedVoiceOnServer(profile?: ClonedVoiceProfile | null): void {
  if (!profile) return;
  const rawB64 = profile.referenceAudioBase64
    ? profile.referenceAudioBase64
    : profile.sampleAudioDataUrl && profile.sampleAudioDataUrl.includes(',')
    ? profile.sampleAudioDataUrl.split(',')[1]
    : '';
  if (!rawB64 || rawB64.length < 256) return;

  const key = `${profile.id}:${rawB64.length}:${rawB64.slice(0, 24)}`;
  const prev = clientPrewarmedKeys.get(key) || 0;
  if (Date.now() - prev < 15 * 60 * 1000) return;
  clientPrewarmedKeys.set(key, Date.now());

  // 1) Làm ấm máy chủ Cloud / Electron nội bộ
  fetch('/api/tts/prewarm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      referenceAudioBase64: rawB64,
      referenceAudioMime: profile.referenceAudioMime || 'audio/wav',
    }),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((data: { refId?: string } | null) => {
      if (data?.refId) {
        clientServerRefIds.set(key, data.refId);
      }
    })
    .catch(() => {
      clientPrewarmedKeys.delete(key);
    });

  // 2) Nếu người dùng đang bật bộ chạy GPU máy tính, nạp sẵn mẫu giọng vào GPU cục bộ
  const gpuCfg = getLocalGpuConfig();
  if (gpuCfg.enabled) {
    checkLocalGpuEngine()
      .then((h) => {
        if (!h.reachable) return null;
        return fetch(`${gpuCfg.url}/api/tts/prewarm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            referenceAudioBase64: rawB64,
            referenceAudioMime: profile.referenceAudioMime || 'audio/wav',
          }),
        });
      })
      .then((r) => (r && r.ok ? r.json() : null))
      .then((data: { refId?: string } | null) => {
        if (data?.refId) {
          localGpuRefIds.set(key, data.refId);
        }
      })
      .catch(() => {});
  }
}

export interface PartialTtsAudioInfo {
  dataUrl: string;
  durationSec: number;
  completedChunks: number;
  totalChunks: number;
  elapsedMs: number;
  engineLabel: string;
  clonedReal: boolean;
}

async function trySynthesizeStudioNeuralApi(params: {
  text: string;
  voiceId: BaseVoiceId;
  gender: 'Nam' | 'Nữ';
  speed: number;
  pitchSemitones: number;
  clonedProfile?: ClonedVoiceProfile | null;
  streamPlayer: StreamingChunkAudioPlayer | null;
  onProgress?: (p: OfflineTtsProgress) => void;
  onSpeakingSentence?: (info: { index: number; total: number; text: string }) => void;
  onPartialAudio?: (partial: PartialTtsAudioInfo) => void;
  startedAt: number;
  abortSignal?: AbortSignal;
  isCancelled?: () => boolean;
}): Promise<OfflineTtsResult | null> {
  const checkCancelled = () => {
    if (params.isCancelled?.() || params.abortSignal?.aborted) {
      throw createTtsCancelledError();
    }
  };
  checkCancelled();
  // Chuẩn bị mẫu giọng thật (referenceAudioBase64) nếu người dùng đang chọn giọng nhân bản của mình
  let refAudioBase64 = params.clonedProfile?.referenceAudioBase64 || '';
  let refAudioMime = params.clonedProfile?.referenceAudioMime || 'audio/wav';
  if (params.clonedProfile && !refAudioBase64 && params.clonedProfile.sampleAudioDataUrl) {
    try {
      params.onProgress?.({
        phase: 'engine',
        percent: 12,
        message: `Đang lọc sạch mẫu giọng gốc của "${params.clonedProfile.name}"...`,
      });
      const extracted = await extractCleanCloneReferenceWav(params.clonedProfile.sampleAudioDataUrl);
      refAudioBase64 = extracted.base64;
      refAudioMime = extracted.mimeType;
    } catch {
      refAudioBase64 = '';
    }
  }

  const hasRealCloneSample = Boolean(params.clonedProfile && refAudioBase64.length > 256);

  // ƯU TIÊN SỐ 0: Kiểm tra bộ tăng tốc GPU máy tính (card tích hợp Intel/AMD DirectML hoặc card rời NVIDIA CUDA)
  const localGpuCfg = getLocalGpuConfig();
  let activeLocalGpu: LocalGpuHealth | null = null;
  if (localGpuCfg.enabled && (hasRealCloneSample || localGpuCfg.useForAllVoices)) {
    const probed = await checkLocalGpuEngine();
    if (probed.reachable && probed.ready) {
      activeLocalGpu = probed;
    }
  }

  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  // Nếu KHÔNG có GPU cục bộ và đang mất mạng -> chuyển thẳng Offline ngay (0ms)!
  if (!activeLocalGpu && !isOnline) {
    params.onProgress?.({
      phase: 'engine',
      percent: 12,
      message: 'Đang ngoại tuyến — tự động dùng bộ giọng Offline siêu nhanh...',
    });
    return null;
  }

  const textChunks = splitNeuralChunksProgressive(params.text, hasRealCloneSample);
  if (textChunks.length === 0) {
    throw new Error('Vui lòng nhập văn bản tiếng Việt cần đọc.');
  }

  type NeuralChunkItem = {
    bytes: Uint8Array;
    base64: string;
    mimeType: string;
    engine: string;
    engineLabel: string;
    sampleRate: number;
    clonedReal: boolean;
    speedApplied: boolean;
  };
  const refCacheKey =
    hasRealCloneSample && params.clonedProfile
      ? `${params.clonedProfile.id}:${refAudioBase64.length}:${refAudioBase64.slice(0, 24)}`
      : '';
  const chunkResults: Array<NeuralChunkItem | undefined> = new Array(textChunks.length);
  let completedCount = 0;
  let firstChunkElapsedMs: number | undefined;
  let lastEmittedPrefix = 0;

  const tryEmitPartialPrefix = () => {
    if (params.isCancelled?.() || params.abortSignal?.aborted) return;
    if (!params.onPartialAudio || textChunks.length <= 1) return;
    let prefixLen = 0;
    while (prefixLen < textChunks.length && chunkResults[prefixLen]) {
      prefixLen++;
    }
    if (prefixLen === 0 || prefixLen <= lastEmittedPrefix || prefixLen >= textChunks.length) return;
    lastEmittedPrefix = prefixLen;

    const prefixItems = chunkResults.slice(0, prefixLen) as NeuralChunkItem[];
    const first = prefixItems[0];
    const allWav = prefixItems.every((c) => c.mimeType.includes('wav'));
    const allMpeg = prefixItems.every((c) => c.mimeType.includes('mpeg') || c.mimeType.includes('mp3'));
    const elapsedMs = Math.round(performance.now() - params.startedAt);

    if (prefixLen === 1) {
      let durationSec = Math.max(0.8, textChunks[0].length / 15);
      if (first.mimeType.includes('wav') && first.bytes.byteLength > 44) {
        const dv = new DataView(first.bytes.buffer, first.bytes.byteOffset, first.bytes.byteLength);
        const byteRate = dv.getUint32(28, true);
        if (byteRate > 0) durationSec = Math.max(0.5, (first.bytes.byteLength - 44) / byteRate);
      } else {
        durationSec = Math.max(0.8, first.bytes.byteLength / 6000);
      }
      params.onPartialAudio({
        dataUrl: `data:${first.mimeType};base64,${first.base64}`,
        durationSec,
        completedChunks: prefixLen,
        totalChunks: textChunks.length,
        elapsedMs,
        engineLabel: first.engineLabel,
        clonedReal: first.clonedReal,
      });
      return;
    }

    if (allWav) {
      const stitched = stitchClientWavBuffers(
        prefixItems.map((c) => c.bytes),
        110
      );
      if (stitched) {
        const mp3Bytes = convertPcmWavBytesToMp3Bytes(stitched.wavBytes, 96);
        const outBytes = mp3Bytes || stitched.wavBytes;
        const outMime = mp3Bytes ? 'audio/mpeg' : 'audio/wav';
        params.onPartialAudio({
          dataUrl: `data:${outMime};base64,${uint8ArrayToBase64(outBytes)}`,
          durationSec: stitched.durationSec,
          completedChunks: prefixLen,
          totalChunks: textChunks.length,
          elapsedMs,
          engineLabel: first.engineLabel,
          clonedReal: first.clonedReal,
        });
      }
    } else if (allMpeg) {
      const merged = concatMp3ChunksClean(prefixItems.map((c) => c.bytes));
      params.onPartialAudio({
        dataUrl: `data:audio/mpeg;base64,${uint8ArrayToBase64(merged)}`,
        durationSec: Math.max(0.8, merged.byteLength / 12000),
        completedChunks: prefixLen,
        totalChunks: textChunks.length,
        elapsedMs,
        engineLabel: first.engineLabel,
        clonedReal: first.clonedReal,
      });
    }
  };

  let useLocalGpuThisRun = Boolean(activeLocalGpu);

  const fetchOneChunk = async (idx: number): Promise<NeuralChunkItem> => {
    checkCancelled();
    const chunkText = textChunks[idx];
    let chunkData: {
      audioBase64?: string;
      mimeType?: string;
      engine?: string;
      engineLabel?: string;
      sampleRate?: number;
      clonedReal?: boolean;
      speedApplied?: boolean;
      refId?: string;
    } | null = null;
    let lastChunkErr: Error | null = null;

    // Bước A: Thử GPU máy tính trước nếu đang kết nối (Card tích hợp DirectML / Card rời CUDA)
    if (useLocalGpuThisRun) {
      let forceLocalFullRef = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        checkCancelled();
        const controller = new AbortController();
        const onOuterAbort = () => controller.abort();
        params.abortSignal?.addEventListener('abort', onOuterAbort, { once: true });
        const timeout = window.setTimeout(() => controller.abort(), 30000);
        try {
          const cachedLocalRefId =
            hasRealCloneSample && !forceLocalFullRef && refCacheKey
              ? localGpuRefIds.get(refCacheKey) || ''
              : '';
          const resp = await fetch(`${localGpuCfg.url}/api/tts/neural`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: chunkText,
              voiceId: params.voiceId,
              gender: params.gender,
              speed: params.speed,
              pitchSemitones: params.pitchSemitones,
              isClonedVoice: hasRealCloneSample,
              referenceId: cachedLocalRefId,
              referenceAudioBase64: hasRealCloneSample && !cachedLocalRefId ? refAudioBase64 : '',
              referenceAudioMime: hasRealCloneSample ? refAudioMime : 'audio/wav',
              referenceText: hasRealCloneSample ? params.clonedProfile?.sampleText || '' : '',
            }),
            signal: controller.signal,
          });
          checkCancelled();
          if (resp.status === 409 && hasRealCloneSample && cachedLocalRefId) {
            if (refCacheKey) localGpuRefIds.delete(refCacheKey);
            forceLocalFullRef = true;
            continue;
          }
          if (resp.ok) {
            const parsed = (await resp.json()) as {
              audioBase64?: string;
              mimeType?: string;
              engine?: string;
              engineLabel?: string;
              sampleRate?: number;
              clonedReal?: boolean;
              speedApplied?: boolean;
              refId?: string;
            };
            checkCancelled();
            if (parsed?.audioBase64) {
              if (parsed.refId && refCacheKey) {
                localGpuRefIds.set(refCacheKey, parsed.refId);
              }
              chunkData = parsed;
              break;
            }
          }
          // Lỗi phía máy chủ GPU cục bộ -> hạ cờ và chuyển mượt sang máy chủ mạng dự phòng
          useLocalGpuThisRun = false;
          cachedLocalGpuHealth = null;
          break;
        } catch (err) {
          if (isTtsCancelledError(err) || params.isCancelled?.() || params.abortSignal?.aborted) {
            throw createTtsCancelledError();
          }
          useLocalGpuThisRun = false;
          cachedLocalGpuHealth = null;
          break;
        } finally {
          window.clearTimeout(timeout);
          params.abortSignal?.removeEventListener('abort', onOuterAbort);
        }
      }
    }

    // Bước B: Nếu chưa có kết quả từ GPU cục bộ -> chạy máy chủ Cloud / Electron như bình thường
    if (!chunkData?.audioBase64) {
      // Giọng thường 3 miền (Viettel AI ~0.5–1.5s, dự phòng VieNeu/Kani GPU ~3–7s): chờ tối đa 12s -> tự chuyển Offline nếu mất mạng/chậm.
      // Giọng nhân bản thật Zero-Shot: giữ 45s + 1 lần thử lại để đảm bảo ra đúng giọng thật của người dùng!
      const maxAttempts = hasRealCloneSample ? 2 : 1;
      const reqTimeoutMs = hasRealCloneSample ? 45000 : 12000;
      let forceSendFullRef = false;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        checkCancelled();
        const controller = new AbortController();
        const onOuterAbort = () => controller.abort();
        params.abortSignal?.addEventListener('abort', onOuterAbort, { once: true });
        const timeout = window.setTimeout(() => controller.abort(), reqTimeoutMs);
        try {
          const cachedRefId =
            hasRealCloneSample && !forceSendFullRef && refCacheKey
              ? clientServerRefIds.get(refCacheKey) || ''
              : '';
          const resp = await fetch('/api/tts/neural', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: chunkText,
              voiceId: params.voiceId,
              gender: params.gender,
              speed: params.speed,
              pitchSemitones: params.pitchSemitones,
              isClonedVoice: hasRealCloneSample,
              useLocalGpu: localGpuCfg.enabled && localGpuCfg.useForAllVoices,
              referenceId: cachedRefId,
              referenceAudioBase64: hasRealCloneSample && !cachedRefId ? refAudioBase64 : '',
              referenceAudioMime: hasRealCloneSample ? refAudioMime : 'audio/wav',
              referenceText: hasRealCloneSample ? params.clonedProfile?.sampleText || '' : '',
            }),
            signal: controller.signal,
          });
          checkCancelled();

          if (resp.status === 409 && hasRealCloneSample && cachedRefId) {
            // Máy chủ vừa khởi động lại -> xóa refId cũ và gửi lại mẫu đầy đủ ngay lập tức
            if (refCacheKey) clientServerRefIds.delete(refCacheKey);
            forceSendFullRef = true;
            continue;
          }

          if (!resp.ok) {
            const errPayload = (await resp.json().catch(() => ({}))) as { error?: string };
            throw new Error(
              errPayload.error ||
                (hasRealCloneSample
                  ? 'Máy chủ nhân bản giọng thật đang tạm bận. Vui lòng thử lại sau vài giây.'
                  : 'Kết nối trực tuyến tạm chậm — đang chuyển sang Offline.')
            );
          }

          const parsed = (await resp.json()) as {
            audioBase64?: string;
            mimeType?: string;
            engine?: string;
            engineLabel?: string;
            sampleRate?: number;
            clonedReal?: boolean;
            speedApplied?: boolean;
            refId?: string;
          };
          checkCancelled();
          if (!parsed?.audioBase64) {
            throw new Error('Không nhận được âm thanh từ máy chủ giọng đọc.');
          }
          if (parsed.refId && refCacheKey) {
            clientServerRefIds.set(refCacheKey, parsed.refId);
          }
          chunkData = parsed;
          break;
        } catch (err) {
          if (isTtsCancelledError(err) || params.isCancelled?.() || params.abortSignal?.aborted) {
            throw createTtsCancelledError();
          }
          lastChunkErr =
            err instanceof Error
              ? err.name === 'AbortError'
                ? new Error('Mạng phản hồi chậm — chuyển sang bộ giọng Offline siêu nhanh...')
                : err
              : new Error(String(err));
          if (attempt + 1 < maxAttempts) {
            await new Promise((r) => setTimeout(r, 600));
            checkCancelled();
          }
        } finally {
          window.clearTimeout(timeout);
          params.abortSignal?.removeEventListener('abort', onOuterAbort);
        }
      }
    }

    checkCancelled();
    if (!chunkData?.audioBase64) {
      throw (
        lastChunkErr ||
        new Error('Không thể kết nối máy chủ giọng đọc trực tuyến.')
      );
    }

    completedCount++;
    if (firstChunkElapsedMs === undefined) {
      firstChunkElapsedMs = Math.round(performance.now() - params.startedAt);
    }
    const pct = Math.min(88, Math.round(18 + (completedCount / textChunks.length) * 70));
    params.onProgress?.({
      phase: 'synthesize',
      percent: pct,
      message:
        textChunks.length > 1
          ? hasRealCloneSample
            ? `Đã xong ${completedCount}/${textChunks.length} đoạn giọng "${params.clonedProfile!.name}" (có thể bấm Nghe ngay)...`
            : `Đã tạo xong ${completedCount}/${textChunks.length} đoạn giọng người thật...`
          : hasRealCloneSample
          ? `Đã hoàn thiện giọng nhân bản "${params.clonedProfile!.name}"...`
          : 'Đang hoàn thiện âm thanh giọng người thật...',
    });

    const item: NeuralChunkItem = {
      bytes: base64ToUint8Array(chunkData.audioBase64),
      base64: chunkData.audioBase64,
      mimeType: chunkData.mimeType || 'audio/mpeg',
      engine: chunkData.engine || '',
      engineLabel: chunkData.engineLabel || 'Chuẩn phòng thu',
      sampleRate: chunkData.sampleRate || 24000,
      clonedReal: Boolean(chunkData.clonedReal),
      speedApplied: Boolean(chunkData.speedApplied),
    };
    chunkResults[idx] = item;
    tryEmitPartialPrefix();
    return item;
  };

  try {
    params.onProgress?.({
      phase: 'synthesize',
      percent: 16,
      message: activeLocalGpu
        ? hasRealCloneSample
          ? `Đang nhân bản trên GPU máy tính (${activeLocalGpu.gpuName}) cho giọng "${params.clonedProfile!.name}"...`
          : `Đang tổng hợp trực tiếp trên GPU máy tính (${activeLocalGpu.gpuName})...`
        : textChunks.length > 1
        ? hasRealCloneSample
          ? `Đang nhân bản siêu tốc ${textChunks.length} đoạn giọng "${params.clonedProfile!.name}" (câu đầu sẵn sàng sau vài giây)...`
          : `Đang tổng hợp siêu tốc ${textChunks.length} đoạn giọng người thật...`
        : hasRealCloneSample
        ? `Đang nhân bản trực tiếp từ giọng thật "${params.clonedProfile!.name}"...`
        : 'Đang tạo giọng đọc người thật Việt Nam siêu tốc...',
    });

    // Giọng thường chạy song song tức thì; giọng nhân bản chạy tuần tự 1 luồng để câu đầu về nhanh ~5–7s và không gây nghẽn máy chủ CPU!
    const concurrency = Math.min(hasRealCloneSample ? 1 : 3, textChunks.length);
    let nextIdx = 0;
    const workers = Array.from({ length: concurrency }, async () => {
      while (true) {
        checkCancelled();
        const myIdx = nextIdx++;
        if (myIdx >= textChunks.length) break;
        await fetchOneChunk(myIdx);
      }
    });
    await Promise.all(workers);
    checkCancelled();

    const finalizedChunks = chunkResults.filter((x): x is NeuralChunkItem => Boolean(x));
    if (finalizedChunks.length !== textChunks.length) {
      if (hasRealCloneSample || isOnline) {
        throw new Error('Không thể tổng hợp đủ các đoạn văn bản. Vui lòng thử lại.');
      }
      return null;
    }

    const firstMeta = finalizedChunks[0];
    const allSpeedHandledOnServer = finalizedChunks.every(
      (c) =>
        c.speedApplied ||
        c.engine === 'bing-neural-v2' ||
        c.engine === 'edge-neural-v2' ||
        c.engine === 'zipvoice-vi-clone' ||
        c.engine === 'f5-tts-vi-clone' ||
        c.engine.startsWith('viettel-')
    );
    const allClonedReal = finalizedChunks.every((c) => c.clonedReal);
    const needsSpeedResample = !allSpeedHandledOnServer && Math.abs(params.speed - 1) >= 0.05;
    const needsPitchResample =
      !allClonedReal &&
      firstMeta.engine !== 'bing-neural-v2' &&
      firstMeta.engine !== 'edge-neural-v2' &&
      Math.abs(params.pitchSemitones) >= 0.4;
    const needsLegacyCloneDsp = !allClonedReal && Boolean(params.clonedProfile);

    // LỐI TẮT SIÊU TỐC (< 10ms): Ghép trực tiếp WAV hoặc MP3 gốc không giải mã lại!
    if (!needsSpeedResample && !needsPitchResample && !needsLegacyCloneDsp) {
      const allWav = finalizedChunks.every((c) => c.mimeType.includes('wav'));
      const allMpeg = finalizedChunks.every((c) => c.mimeType.includes('mpeg') || c.mimeType.includes('mp3'));

      if (finalizedChunks.length === 1) {
        const only = finalizedChunks[0];
        let sampleRate = only.sampleRate;
        let durationSec = Math.max(1, params.text.length / 15);
        let outBytes = only.bytes;
        let outMime = only.mimeType;
        let outBase64 = only.base64;

        if (only.mimeType.includes('wav') && only.bytes.byteLength > 44) {
          const dv = new DataView(only.bytes.buffer, only.bytes.byteOffset, only.bytes.byteLength);
          const sr = dv.getUint32(24, true);
          const byteRate = dv.getUint32(28, true);
          if (sr >= 8000 && sr <= 96000) sampleRate = sr;
          if (byteRate > 0) durationSec = Math.max(0.5, (only.bytes.byteLength - 44) / byteRate);
          // Nếu máy chủ chưa nén MP3 (VD: Windows .exe không có ffmpeg), nén trực tiếp sang MP3 ngay trên trình duyệt!
          const mp3Bytes = convertPcmWavBytesToMp3Bytes(only.bytes, 96);
          if (mp3Bytes) {
            outBytes = mp3Bytes;
            outMime = 'audio/mpeg';
            outBase64 = uint8ArrayToBase64(mp3Bytes);
          }
        } else {
          durationSec = Math.max(0.8, only.bytes.byteLength / 12000);
        }
        const rawBlob = new Blob([outBytes as BlobPart], { type: outMime });
        const dataUrl = `data:${outMime};base64,${outBase64}`;
        const elapsedMs = Math.round(performance.now() - params.startedAt);
        params.onProgress?.({
          phase: 'finalize',
          percent: 100,
          message: allClonedReal
            ? `Hoàn tất nhân bản giọng thật "${params.clonedProfile?.name}" (MP3)!`
            : `Hoàn tất giọng người thật (${only.engineLabel} · MP3)!`,
        });
        return {
          wavBlob: rawBlob,
          dataUrl,
          durationSec,
          elapsedMs,
          firstChunkMs: elapsedMs,
          sampleRate,
          modelId: 'vi_VN-vais1000-medium',
          engineLabel: only.engineLabel,
          clonedReal: allClonedReal,
        };
      }

      if (allWav) {
        const stitched = stitchClientWavBuffers(
          finalizedChunks.map((c) => c.bytes),
          110
        );
        if (stitched) {
          const mp3Bytes = convertPcmWavBytesToMp3Bytes(stitched.wavBytes, 96);
          const outBytes = mp3Bytes || stitched.wavBytes;
          const outMime = mp3Bytes ? 'audio/mpeg' : 'audio/wav';
          const rawBlob = new Blob([outBytes as BlobPart], { type: outMime });
          const dataUrl = `data:${outMime};base64,${uint8ArrayToBase64(outBytes)}`;
          const elapsedMs = Math.round(performance.now() - params.startedAt);
          params.onProgress?.({
            phase: 'finalize',
            percent: 100,
            message: allClonedReal
              ? `Hoàn tất nhân bản giọng thật "${params.clonedProfile?.name}" (MP3)!`
              : `Hoàn tất giọng người thật (${firstMeta.engineLabel} · MP3)!`,
          });
          return {
            wavBlob: rawBlob,
            dataUrl,
            durationSec: stitched.durationSec,
            elapsedMs,
            firstChunkMs: firstChunkElapsedMs ?? elapsedMs,
            sampleRate: stitched.sampleRate,
            modelId: 'vi_VN-vais1000-medium',
            engineLabel: firstMeta.engineLabel,
            clonedReal: allClonedReal,
          };
        }
      }

      if (allMpeg) {
        const merged = concatMp3ChunksClean(finalizedChunks.map((c) => c.bytes));
        const rawBlob = new Blob([merged as BlobPart], { type: 'audio/mpeg' });
        const dataUrl = `data:audio/mpeg;base64,${uint8ArrayToBase64(merged)}`;
        const durationSec = Math.max(0.8, merged.byteLength / 12000);
        const elapsedMs = Math.round(performance.now() - params.startedAt);
        params.onProgress?.({
          phase: 'finalize',
          percent: 100,
          message: allClonedReal
            ? `Hoàn tất nhân bản giọng thật "${params.clonedProfile?.name}" (MP3)!`
            : `Hoàn tất giọng người thật (${firstMeta.engineLabel} · MP3)!`,
        });
        return {
          wavBlob: rawBlob,
          dataUrl,
          durationSec,
          elapsedMs,
          firstChunkMs: firstChunkElapsedMs ?? elapsedMs,
          sampleRate: firstMeta.sampleRate,
          modelId: 'vi_VN-vais1000-medium',
          engineLabel: firstMeta.engineLabel,
          clonedReal: allClonedReal,
        };
      }
    }

    // Đường xử lý ghép + chỉnh tốc độ/cao độ (khi người dùng đổi tốc độ/cao độ hoặc ghép định dạng hỗn hợp)
    params.onProgress?.({
      phase: 'clone_dsp',
      percent: 88,
      message: allClonedReal
        ? `Đang hoàn thiện giọng nhân bản thật "${params.clonedProfile?.name}"...`
        : `Đang tinh chỉnh tốc độ/cao độ (${firstMeta.engineLabel})...`,
    });

    const decodedParts: Float32Array[] = [];
    let targetSampleRate = 24000;
    for (let i = 0; i < finalizedChunks.length; i++) {
      const dec = await decodeNeuralBase64ToMonoPcm(finalizedChunks[i].base64);
      if (i === 0) targetSampleRate = dec.sampleRate;
      const aligned =
        dec.sampleRate === targetSampleRate
          ? dec.pcm
          : resamplePcmCubicSmooth(dec.pcm, dec.sampleRate / targetSampleRate);
      decodedParts.push(aligned);
    }

    const pauseSamples = Math.floor(targetSampleRate * 0.11);
    let totalSamples = 0;
    for (let i = 0; i < decodedParts.length; i++) {
      if (i > 0) totalSamples += pauseSamples;
      totalSamples += decodedParts[i].length;
    }
    let pcm: Float32Array = new Float32Array(totalSamples);
    let cur = 0;
    for (let i = 0; i < decodedParts.length; i++) {
      if (i > 0) cur += pauseSamples;
      pcm.set(decodedParts[i], cur);
      cur += decodedParts[i].length;
    }
    const sampleRate = targetSampleRate;

    if (allClonedReal) {
      // Giữ nguyên 100% cao độ & âm sắc giọng thật của người dùng bằng WSOLA (tuyệt đối không resample làm méo giọng!)
      const userSpeed = Math.max(0.8, Math.min(1.25, params.speed));
      if (Math.abs(userSpeed - 1) >= 0.05) {
        pcm = timeStretchPreservePitchWsola(pcm, userSpeed, sampleRate);
      }
    } else {
      if (needsSpeedResample) {
        const userSpeed = Math.max(0.8, Math.min(1.3, params.speed));
        pcm = resamplePcmCubicSmooth(pcm, userSpeed);
      }
      if (needsPitchResample) {
        const userPitch = Math.max(-3.5, Math.min(3.5, params.pitchSemitones));
        pcm = resamplePcmCubicSmooth(pcm, Math.pow(2, userPitch / 18));
      }
      if (needsLegacyCloneDsp && params.clonedProfile) {
        const fineSemi = Math.max(-2.0, Math.min(2.0, (params.clonedProfile.clonePitchOffset ?? 0) * 0.45));
        if (Math.abs(fineSemi) >= 0.4) {
          pcm = resamplePcmCubicSmooth(pcm, Math.pow(2, fineSemi / 18));
        }
        pcm = await applyBroadcastMasteringAndCloneDsp(pcm, sampleRate, params.clonedProfile);
      }
    }

    params.onProgress?.({
      phase: 'finalize',
      percent: 96,
      message: 'Đang nén tệp âm thanh MP3 gọn nhẹ...',
    });

    const normalized = normalizePcmPeak(pcm, 0.92);
    const mp3Blob = encodeMonoMp3(normalized, sampleRate, 96);
    const dataUrl = await blobToDataUrl(mp3Blob);
    const durationSec = normalized.length / sampleRate;
    const elapsedMs = Math.round(performance.now() - params.startedAt);

    params.onProgress?.({
      phase: 'finalize',
      percent: 100,
      message: allClonedReal
        ? `Hoàn tất nhân bản giọng thật "${params.clonedProfile?.name}" (MP3)!`
        : `Hoàn tất giọng người thật (${firstMeta.engineLabel} · MP3)!`,
    });

    return {
      wavBlob: mp3Blob,
      dataUrl,
      durationSec,
      elapsedMs,
      firstChunkMs: firstChunkElapsedMs ?? elapsedMs,
      sampleRate,
      modelId: 'vi_VN-vais1000-medium',
      engineLabel: firstMeta.engineLabel,
      clonedReal: allClonedReal,
    };
  } catch (err) {
    if (isTtsCancelledError(err) || params.isCancelled?.() || params.abortSignal?.aborted) {
      throw createTtsCancelledError();
    }
    // Khi máy chủ nhân bản giọng thật tạm bận hoặc mất mạng: tự động chuyển mượt sang Piper TTS AI (khớp âm sắc 6 băng)!
    params.onProgress?.({
      phase: 'engine',
      percent: 18,
      message: hasRealCloneSample
        ? 'Chuyển sang AI Piper TTS (khớp cao độ & phổ âm sắc giọng mẫu)...'
        : 'Đang tổng hợp giọng nói bằng AI Piper TTS...',
    });
    return null;
  }
}

// =========================================================================
// HÀM TỔNG HỢP CHÍNH — TÍCH HỢP MÃ NGUỒN CIT VOICE STUDIO (VieNeu-TTS v3 Turbo)
// Ưu tiên: 1. CIT Voice Studio Local API (127.0.0.1:8001) -> 2. GPU / VieNeu-TTS v3 Turbo -> 3. AI Piper TTS Offline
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
  onPartialAudio?: (partial: PartialTtsAudioInfo) => void;
}): Promise<OfflineTtsResult> {
  const startedAt = performance.now();
  let firstChunkMs: number | undefined;

  const resolvedVoiceId = resolveOfflineVoiceId(
    options.clonedProfile ? options.clonedProfile.baseVoice : options.voiceId
  );
  const spec = OFFLINE_VOICE_SPECS[resolvedVoiceId];

  // Áp dụng Từ điển phát âm CIT Voice Studio trước (bảo vệ thẻ [nghỉ Xs])
  const dictText = applyCitPronunciationDict(options.text);
  const containsExplicitPause = hasCitPauseTags(dictText);
  const normalizedText = normalizeVietnameseForTts(
    containsExplicitPause ? splitCitPauseTags(dictText).map((s) => s.text).filter(Boolean).join('. ') : dictText
  );
  if (!normalizedText) {
    throw new Error('Vui lòng nhập văn bản tiếng Việt cần đọc.');
  }

  const hasRealCloneSample = Boolean(
    options.clonedProfile &&
      ((options.clonedProfile.referenceAudioBase64 &&
        options.clonedProfile.referenceAudioBase64.length > 256) ||
        (options.clonedProfile.sampleAudioDataUrl &&
          options.clonedProfile.sampleAudioDataUrl.length > 256))
  );
  const cloneSpeed = hasRealCloneSample ? 1.0 : (options.clonedProfile?.cloneSpeedScale ?? 1.0);
  const clonePitch = hasRealCloneSample
    ? 0
    : (options.clonedProfile?.clonePitchOffset ?? (spec.defaultPitchSemitones ?? 0));
  const speed = Math.max(0.75, Math.min(1.45, (options.speed ?? 1.0) * cloneSpeed));
  const totalPitchSemitones = Math.max(-5, Math.min(5, (options.pitchSemitones ?? 0) + clonePitch));

  stopStreamingPlayback();
  const myGeneration = ++activeSynthesisGeneration;
  if (activeSynthesisAbortController) {
    try {
      activeSynthesisAbortController.abort();
    } catch {
      // ignore
    }
  }
  const runAbortController = new AbortController();
  activeSynthesisAbortController = runAbortController;
  const isRunCancelled = () =>
    myGeneration !== activeSynthesisGeneration || runAbortController.signal.aborted;

  const streamPlayer = options.streamPlayback ? new StreamingChunkAudioPlayer() : null;
  if (streamPlayer) activeStreamPlayer = streamPlayer;

  // BƯỚC 0 (ƯU TIÊN #1): Nếu máy đang mở ứng dụng CIT Voice Studio (http://127.0.0.1:8001) -> gọi trực tiếp /api/tts/generate!
  if (!hasRealCloneSample) {
    try {
      const citLocal = await synthesizeViaCitVoiceStudioApi({
        text: dictText,
        citVoiceName: spec.citVoiceName,
        speed,
        abortSignal: runAbortController.signal,
      });
      if (isRunCancelled()) throw createTtsCancelledError();
      if (citLocal) {
        let outBytes = citLocal.bytes;
        let outMime = citLocal.mimeType;
        let durationSec = citLocal.durationSec ?? Math.max(0.8, dictText.length / 15);
        if (outMime.includes('wav')) {
          const mp3Bytes = convertPcmWavBytesToMp3Bytes(outBytes, 96);
          if (mp3Bytes) {
            outBytes = mp3Bytes;
            outMime = 'audio/mpeg';
          }
        }
        const rawBlob = new Blob([outBytes as BlobPart], { type: outMime });
        const dataUrl = `data:${outMime};base64,${uint8ArrayToBase64(outBytes)}`;
        const elapsedMs = Math.round(performance.now() - startedAt);
        options.onProgress?.({
          phase: 'finalize',
          percent: 100,
          message: `Hoàn tất giọng nói bằng CIT Voice Studio (${spec.citVoiceName} · MP3)!`,
        });
        return {
          wavBlob: rawBlob,
          dataUrl,
          durationSec,
          elapsedMs,
          firstChunkMs: elapsedMs,
          sampleRate: citLocal.sampleRate,
          modelId: spec.modelId,
          engineLabel: citLocal.engineLabel,
          clonedReal: false,
        };
      }
    } catch (err) {
      if (isTtsCancelledError(err) || isRunCancelled()) {
        throw createTtsCancelledError();
      }
      // Tiếp tục sang nhánh VieNeu-TTS v3 Turbo tích hợp bên dưới
    }
  }

  // BƯỚC 1: Tổng hợp bằng lõi CIT Voice Studio (VieNeu-TTS v3 Turbo GPU cục bộ / máy chủ)
  // Hỗ trợ trọn vẹn 25 giọng tiếng Việt 3 miền & Nhân bản giọng thật Zero-Shot 1 bước!
  // Nếu có thẻ [nghỉ Xs] rõ ràng, tổng hợp từng đoạn rồi chèn đúng khoảng lặng chính xác từng mili-giây.
  if (!containsExplicitPause) {
    const studioResult = await trySynthesizeStudioNeuralApi({
      text: normalizedText,
      voiceId: resolvedVoiceId,
      gender: options.clonedProfile ? options.clonedProfile.gender : spec.gender,
      speed,
      pitchSemitones: totalPitchSemitones,
      clonedProfile: options.clonedProfile,
      streamPlayer,
      onProgress: options.onProgress,
      onSpeakingSentence: options.onSpeakingSentence,
      onPartialAudio: options.onPartialAudio,
      startedAt,
      abortSignal: runAbortController.signal,
      isCancelled: isRunCancelled,
    });
    if (isRunCancelled()) {
      throw createTtsCancelledError();
    }
    if (studioResult) {
      return studioResult;
    }
  } else {
    // Có thẻ [nghỉ Xs] -> tổng hợp từng đoạn qua CIT VieNeu-TTS rồi ghép chuẩn theo đúng số giây nghỉ
    try {
      const pauseParts = splitCitPauseTags(dictText);
      const pcmBlocks: Array<{ pcm: Float32Array; pauseSamples: number }> = [];
      let sr = 24000;
      let lastEngineLabel = `CIT Voice Studio · ${spec.citVoiceName}`;
      let anyClonedReal = false;
      let allSucceeded = true;

      const preparedParts = pauseParts.map((seg, idx) => ({
        idx,
        cleanSeg: normalizeVietnameseForTts(seg.text),
        pauseSec: seg.pauseSec,
      }));
      const segResults: Array<Awaited<ReturnType<typeof trySynthesizeStudioNeuralApi>> | null> =
        new Array(preparedParts.length).fill(null);

      // Chạy song song 3 đoạn mỗi đợt để tăng tốc gấp 3 lần khi văn bản có nhiều thẻ [nghỉ Xs]
      const BATCH_SIZE = 3;
      let completedCount = 0;
      for (let start = 0; start < preparedParts.length; start += BATCH_SIZE) {
        if (isRunCancelled()) throw createTtsCancelledError();
        const batch = preparedParts.slice(start, start + BATCH_SIZE);
        await Promise.all(
          batch.map(async (item) => {
            if (!item.cleanSeg) return;
            const res = await trySynthesizeStudioNeuralApi({
              text: item.cleanSeg,
              voiceId: resolvedVoiceId,
              gender: options.clonedProfile ? options.clonedProfile.gender : spec.gender,
              speed,
              pitchSemitones: totalPitchSemitones,
              clonedProfile: options.clonedProfile,
              streamPlayer: null,
              startedAt,
              abortSignal: runAbortController.signal,
              isCancelled: isRunCancelled,
            });
            segResults[item.idx] = res;
            completedCount += 1;
            options.onProgress?.({
              phase: 'synthesize',
              percent: Math.min(88, Math.round(15 + (completedCount / preparedParts.length) * 70)),
              message: `CIT Voice Studio đang đọc nhanh đoạn ${completedCount}/${preparedParts.length}...`,
            });
          })
        );
      }

      for (let i = 0; i < preparedParts.length; i++) {
        if (isRunCancelled()) throw createTtsCancelledError();
        const item = preparedParts[i];
        if (!item.cleanSeg) {
          if (item.pauseSec > 0 && pcmBlocks.length > 0) {
            pcmBlocks[pcmBlocks.length - 1].pauseSamples += Math.round(item.pauseSec * sr);
          }
          continue;
        }
        const segRes = segResults[i];
        if (!segRes) {
          allSucceeded = false;
          break;
        }
        const b64 = segRes.dataUrl.includes(',') ? segRes.dataUrl.split(',')[1] : '';
        if (!b64) {
          allSucceeded = false;
          break;
        }
        const decoded = await decodeNeuralBase64ToMonoPcm(b64);
        if (pcmBlocks.length === 0) sr = decoded.sampleRate;
        const aligned =
          decoded.sampleRate === sr
            ? decoded.pcm
            : resamplePcmCubicSmooth(decoded.pcm, decoded.sampleRate / sr);
        pcmBlocks.push({
          pcm: aligned,
          pauseSamples: Math.round(Math.max(0, item.pauseSec) * sr),
        });
        if (segRes.engineLabel) lastEngineLabel = segRes.engineLabel;
        if (segRes.clonedReal) anyClonedReal = true;
      }

      if (allSucceeded && pcmBlocks.length > 0) {
        let totalLen = 0;
        for (const b of pcmBlocks) totalLen += b.pcm.length + b.pauseSamples;
        const merged = new Float32Array(totalLen);
        let offset = 0;
        for (const b of pcmBlocks) {
          merged.set(b.pcm, offset);
          offset += b.pcm.length + b.pauseSamples;
        }
        const normalized = normalizePcmPeak(merged, 0.92);
        const mp3Blob = encodeMonoMp3(normalized, sr, 96);
        const dataUrl = await blobToDataUrl(mp3Blob);
        const elapsedMs = Math.round(performance.now() - startedAt);
        options.onProgress?.({
          phase: 'finalize',
          percent: 100,
          message: `Hoàn tất giọng nói CIT Voice Studio (${spec.citVoiceName} · MP3)!`,
        });
        return {
          wavBlob: mp3Blob,
          dataUrl,
          durationSec: normalized.length / sr,
          elapsedMs,
          firstChunkMs: elapsedMs,
          sampleRate: sr,
          modelId: spec.modelId,
          engineLabel: lastEngineLabel,
          clonedReal: anyClonedReal,
        };
      }
    } catch (err) {
      if (isTtsCancelledError(err) || isRunCancelled()) {
        throw createTtsCancelledError();
      }
      // Dự phòng mượt xuống AI Piper TTS Offline (vẫn giữ nguyên chính xác thời lượng thẻ [nghỉ Xs]!)
    }
  }

  // BƯỚC 2: Tổng hợp trực tiếp bằng AI Piper TTS (vi_VN-vais1000-medium / vi_VN-25hours_single-low / vi_VN-vivos-x_low)
  const effectiveModelId: OfflineModelId = options.clonedProfile ? 'vi_VN-vivos-x_low' : spec.modelId;
  const rawProfileSpeaker = options.clonedProfile?.cloneSpeakerId;
  const fixedProfileSpeaker =
    rawProfileSpeaker === 0 &&
    options.clonedProfile?.gender === 'Nữ' &&
    options.clonedProfile?.baseVoice === 'vi_vais_female'
      ? 36
      : rawProfileSpeaker;
  const effectiveSpeakerId = options.clonedProfile
    ? (fixedProfileSpeaker ?? (options.clonedProfile.gender === 'Nữ' ? 22 : 0))
    : spec.speakerId;

  // Nếu giọng nhân bản rơi về Piper TTS (offline / không có GPU Zero-Shot), tự bù nhẹ cao độ theo F0 thực đo từ mẫu giọng
  let piperPitchSemitones = totalPitchSemitones;
  if (hasRealCloneSample && options.clonedProfile?.detectedPitchHz && Math.abs(clonePitch) < 0.05) {
    const autoSemi = 12 * Math.log2(options.clonedProfile.detectedPitchHz / spec.refPitchHz);
    const clampedAuto = Math.max(-2.4, Math.min(2.4, autoSemi * 0.65));
    piperPitchSemitones = Math.max(-5, Math.min(5, (options.pitchSemitones ?? 0) + clampedAuto));
  }

  const chunks = splitVietnameseSentences(options.text);
  if (chunks.length === 0) {
    throw new Error('Vui lòng nhập văn bản tiếng Việt cần đọc.');
  }

  const pitchFactor = Math.pow(2, piperPitchSemitones / 18);

  const renderedSegments: Array<{ pcm: Float32Array; pauseSamples: number }> = [];
  let totalSamples = 0;
  let finalSampleRate = 22050;
  let finalModelId: OfflineModelId = effectiveModelId;

  const requestId = nextRequestId++;
  const worker = getOrCreateTtsWorker();

  await new Promise<void>((resolve, reject) => {
    activeRequests.set(requestId, {
      onProgress: (p) => {
        if (!isRunCancelled()) options.onProgress?.(p);
      },
      onChunk: async ({ index, total, text, pcm, sampleRate, pauseMs }) => {
        if (isRunCancelled()) return;
        if (firstChunkMs === undefined) {
          firstChunkMs = Math.round(performance.now() - startedAt);
        }
        finalSampleRate = sampleRate;
        const pauseSamples = Math.floor((sampleRate * pauseMs) / 1000);
        renderedSegments[index] = { pcm, pauseSamples };
        totalSamples += pcm.length + pauseSamples;

        if (streamPlayer && !isRunCancelled()) {
          const masteredChunk = options.clonedProfile
            ? await applyBroadcastMasteringAndCloneDsp(pcm, sampleRate, options.clonedProfile)
            : pcm;
          if (!isRunCancelled()) {
            streamPlayer.enqueue(masteredChunk, sampleRate, pauseMs, () => {
              if (!isRunCancelled()) {
                options.onSpeakingSentence?.({ index, total, text });
              }
            });
          }
        }
      },
      onDone: ({ sampleRate, modelId }) => {
        if (isRunCancelled()) {
          reject(createTtsCancelledError());
          return;
        }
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
    message: 'Đang nén tệp âm thanh MP3 gọn nhẹ...',
  });

  const normalized = normalizePcmPeak(stitched, 0.91);
  const mp3Blob = encodeMonoMp3(normalized, finalSampleRate, 96);
  const dataUrl = await blobToDataUrl(mp3Blob);
  const durationSec = normalized.length / finalSampleRate;

  options.onProgress?.({
    phase: 'finalize',
    percent: 100,
    message: 'Hoàn tất tạo giọng nói bằng AI Piper TTS (MP3)!',
  });

  const piperModelTag =
    finalModelId === 'vi_VN-vais1000-medium'
      ? 'Piper VAIS-1000'
      : finalModelId === 'vi_VN-25hours_single-low'
      ? 'Piper 25Hours'
      : 'Piper VIVOS';

  return {
    wavBlob: mp3Blob,
    dataUrl,
    durationSec,
    elapsedMs: Math.round(performance.now() - startedAt),
    firstChunkMs,
    sampleRate: finalSampleRate,
    modelId: finalModelId,
    engineLabel: options.clonedProfile
      ? `Piper TTS AI (Khớp âm sắc) · ${options.clonedProfile.name}`
      : `${piperModelTag} · ${spec.name}`,
    clonedReal: false,
  };
}
