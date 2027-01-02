/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web';
import { createPiperPhonemize } from '../utils/piperPhonemize.js';

type OfflineModelId = 'vi_VN-vais1000-medium' | 'vi_VN-25hours_single-low' | 'vi_VN-vivos-x_low';

interface PiperVoiceConfig {
  audio: { sample_rate: number };
  espeak: { voice: string };
  inference: { noise_scale: number; length_scale: number; noise_w: number };
  num_symbols?: number;
  num_speakers?: number;
  speaker_id_map?: Record<string, number>;
  phoneme_id_map?: Record<string, number[]>;
}

interface LoadedModelBundle {
  session: ort.InferenceSession;
  config: PiperVoiceConfig;
  actualModelId: OfflineModelId;
  executionProvider: 'webgpu' | 'wasm';
  onnxBuf?: ArrayBuffer;
}

/**
 * Lọc sạch mọi mã âm vị vượt quá phạm vi bảng nhúng [0, numSymbols - 1] của mô hình ONNX.
 * Ngăn triệt để lỗi Gather out-of-bounds (ví dụ idx=134 trong khi VIVOS chỉ có 130 ký hiệu 0..129).
 */
function sanitizePhonemeIds(rawIds: number[], config: PiperVoiceConfig): number[] {
  let numSymbols = typeof config.num_symbols === 'number' && config.num_symbols > 0 ? config.num_symbols : 0;
  if (!numSymbols && config.phoneme_id_map) {
    let maxId = 0;
    for (const arr of Object.values(config.phoneme_id_map)) {
      if (Array.isArray(arr)) {
        for (const id of arr) {
          if (typeof id === 'number' && id > maxId) maxId = id;
        }
      }
    }
    numSymbols = maxId > 0 ? maxId + 1 : 130;
  }
  if (!numSymbols) numSymbols = 130;

  const cleaned: number[] = [];
  for (let i = 0; i < rawIds.length; i++) {
    const id = rawIds[i];
    if (!Number.isInteger(id) || id < 0 || id >= numSymbols) {
      continue;
    }
    // Bỏ pad 0 trùng lặp liên tiếp nếu một ký hiệu vượt ngưỡng nằm giữa hai dấu 0 vừa bị loại bỏ
    if (id === 0 && cleaned.length > 0 && cleaned[cleaned.length - 1] === 0) {
      continue;
    }
    cleaned.push(id);
  }

  if (cleaned.length < 3) {
    return [1, 0, 3, 0, 2];
  }
  if (cleaned[0] !== 1 && numSymbols > 1) {
    cleaned.unshift(1);
  }
  if (cleaned[cleaned.length - 1] !== 2 && numSymbols > 2) {
    cleaned.push(2);
  }
  return cleaned;
}

function isLikelyHtmlPayload(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 12) return false;
  const head = new Uint8Array(buf, 0, Math.min(64, buf.byteLength));
  let idx = 0;
  while (idx < head.length && (head[idx] === 0x20 || head[idx] === 0x09 || head[idx] === 0x0a || head[idx] === 0x0d)) {
    idx++;
  }
  if (idx >= head.length || head[idx] !== 0x3c) return false; // '<'
  const snippet = new TextDecoder('utf-8').decode(head.subarray(idx)).toLowerCase();
  return snippet.startsWith('<!doctype') || snippet.startsWith('<html') || snippet.startsWith('<head');
}

interface SynthChunkInput {
  text: string;
  pauseMs: number;
}

type GpuPreference = 'auto' | 'discrete' | 'integrated' | 'cpu';

type WorkerInboundMessage =
  | { type: 'warmup'; modelId: OfflineModelId; secondaryModelId?: OfflineModelId; gpuPreference?: GpuPreference }
  | { type: 'setGpuPreference'; gpuPreference: GpuPreference }
  | { type: 'cancel'; requestId: number }
  | {
      type: 'synthesize';
      requestId: number;
      modelId: OfflineModelId;
      chunks: SynthChunkInput[];
      speakerId: number;
      baseLengthScale: number;
      speed: number;
      pitchFactor: number;
      noiseScale: number;
      noiseW: number;
      voiceDisplayHint?: string;
      gpuPreference?: GpuPreference;
    };

const LOCAL_MODEL_CACHE_NAME = 'inapp-tts-models-v4';
const LOCAL_ENGINE_CACHE_NAME = 'inapp-tts-engine-v4';

const PIPER_WASM_MIRRORS = [
  'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm',
  'https://unpkg.com/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm',
];
const PIPER_DATA_MIRRORS = [
  'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data',
  'https://unpkg.com/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data',
];
const MODEL_HF_PATHS: Record<OfflineModelId, string> = {
  'vi_VN-vivos-x_low': 'vi/vi_VN/vivos/x_low/vi_VN-vivos-x_low.onnx',
  'vi_VN-vais1000-medium': 'vi/vi_VN/vais1000/medium/vi_VN-vais1000-medium.onnx',
  'vi_VN-25hours_single-low': 'vi/vi_VN/25hours_single/low/vi_VN-25hours_single-low.onnx',
};

const sessionCache = new Map<OfflineModelId, LoadedModelBundle>();
const modelLoadPromises = new Map<OfflineModelId, Promise<LoadedModelBundle>>();
let phonemizerAssetsPromise: Promise<{ wasm: ArrayBuffer; data: ArrayBuffer }> | null = null;
let ortConfigPromise: Promise<void> | null = null;

// Bộ nhớ đệm âm vị và PCM theo câu để đọc lại hoặc tinh chỉnh âm sắc gần như tức thì (0ms)
const phonemeCache = new Map<string, number[]>();
const rawPcmCache = new Map<string, { pcm: Float32Array; sampleRate: number }>();
const MAX_PHONEME_CACHE = 400;
const MAX_PCM_CACHE = 90;

const cancelledRequests = new Set<number>();
let activeGpuPreference: GpuPreference = 'auto';

function setLru<K, V>(map: Map<K, V>, key: K, value: V, limit: number) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

function resolveEngineUrl(relPath: string): string {
  try {
    return new URL(relPath, self.location.origin).href;
  } catch {
    return relPath;
  }
}

async function ensureOrtConfigured(): Promise<void> {
  if (!ortConfigPromise) {
    ortConfigPromise = (async () => {
      // Luôn dùng chế độ đơn luồng SIMD nội bộ để không phụ thuộc ort-wasm-threaded.worker.js hay COOP/COEP
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.simd = true;
      ort.env.wasm.proxy = false;

      let useLocalOrt = false;
      try {
        const probeUrl = resolveEngineUrl('/tts-engine/ort-wasm-simd.wasm');
        const headResp = await fetch(probeUrl, { method: 'HEAD' });
        const ct = (headResp.headers.get('content-type') || '').toLowerCase();
        const cl = Number(headResp.headers.get('content-length') || '0');
        if (headResp.ok && !ct.includes('text/html') && (cl === 0 || cl > 100_000)) {
          useLocalOrt = true;
        }
      } catch {
        useLocalOrt = false;
      }

      if (useLocalOrt) {
        ort.env.wasm.wasmPaths = {
          'ort-wasm.wasm': resolveEngineUrl('/tts-engine/ort-wasm.wasm'),
          'ort-wasm-simd.wasm': resolveEngineUrl('/tts-engine/ort-wasm-simd.wasm'),
          'ort-wasm-threaded.wasm': resolveEngineUrl('/tts-engine/ort-wasm-threaded.wasm'),
          'ort-wasm-simd-threaded.wasm': resolveEngineUrl('/tts-engine/ort-wasm-simd-threaded.wasm'),
        };
      } else {
        const cdnBase = 'https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/1.18.0/';
        ort.env.wasm.wasmPaths = {
          'ort-wasm.wasm': `${cdnBase}ort-wasm.wasm`,
          'ort-wasm-simd.wasm': `${cdnBase}ort-wasm-simd.wasm`,
          'ort-wasm-threaded.wasm': `${cdnBase}ort-wasm-threaded.wasm`,
          'ort-wasm-simd-threaded.wasm': `${cdnBase}ort-wasm-simd-threaded.wasm`,
        };
      }
    })();
  }
  return ortConfigPromise;
}

async function fetchValidatedBinary(
  url: string,
  onDownloadProgress?: (loaded: number, total: number) => void
): Promise<ArrayBuffer> {
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const respType = (resp.headers.get('content-type') || '').toLowerCase();
  if (respType.includes('text/html')) {
    throw new Error('Phản hồi trả về HTML thay vì tệp nhị phân');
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

  if (buf.byteLength === 0 || isLikelyHtmlPayload(buf)) {
    throw new Error('Dữ liệu nhận về không phải tệp mô hình hợp lệ');
  }

  return buf;
}

async function loadBundledAsset(
  cacheName: string,
  localUrl: string,
  contentType: string,
  onDownloadProgress?: (loaded: number, total: number) => void,
  fallbackUrls: string[] = []
): Promise<ArrayBuffer> {
  const fullUrl = resolveEngineUrl(localUrl);
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(cacheName);
      const hit = await cache.match(fullUrl);
      if (hit) {
        const buf = await hit.arrayBuffer();
        if (buf.byteLength > 0 && !isLikelyHtmlPayload(buf)) {
          onDownloadProgress?.(buf.byteLength, buf.byteLength);
          return buf;
        }
      }
    } catch {
      // Bỏ qua lỗi bộ nhớ đệm trong worker
    }
  }

  const candidates = [
    fullUrl,
    ...fallbackUrls.map((u) => (u.startsWith('/') ? resolveEngineUrl(u) : u)),
  ];

  let buf: ArrayBuffer | null = null;
  let lastError = '';
  for (const candidateUrl of candidates) {
    try {
      buf = await fetchValidatedBinary(candidateUrl, onDownloadProgress);
      break;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  if (!buf) {
    throw new Error(
      `Không thể nạp tài nguyên giọng đọc (${localUrl}: ${lastError || 'tệp chưa tồn tại cục bộ và không tải được bản dự phòng'}).`
    );
  }

  if (typeof caches !== 'undefined' && buf.byteLength > 0) {
    try {
      const cache = await caches.open(cacheName);
      await cache.put(
        fullUrl,
        new Response(buf.slice(0), {
          headers: {
            'Content-Type': contentType,
            'Content-Length': String(buf.byteLength),
          },
        })
      );
    } catch {
      // ignore quota errors
    }
  }

  return buf;
}

async function loadPhonemizerAssets(
  requestId?: number
): Promise<{ wasm: ArrayBuffer; data: ArrayBuffer }> {
  if (!phonemizerAssetsPromise) {
    phonemizerAssetsPromise = (async () => {
      if (requestId !== undefined) {
        self.postMessage({
          type: 'progress',
          requestId,
          phase: 'engine',
          percent: 10,
          message: 'Đang khởi động bộ phát âm tiếng Việt tích hợp...',
        });
      }
      const [wasm, data] = await Promise.all([
        loadBundledAsset(
          LOCAL_ENGINE_CACHE_NAME,
          '/tts-engine/piper_phonemize.wasm',
          'application/wasm',
          undefined,
          PIPER_WASM_MIRRORS
        ),
        loadBundledAsset(
          LOCAL_ENGINE_CACHE_NAME,
          '/tts-engine/piper_phonemize.data',
          'application/octet-stream',
          undefined,
          PIPER_DATA_MIRRORS
        ),
      ]);
      return { wasm, data };
    })().catch((err) => {
      phonemizerAssetsPromise = null;
      throw err;
    });
  }
  return phonemizerAssetsPromise;
}

async function loadModelBundleDirect(
  modelId: OfflineModelId,
  requestId?: number
): Promise<LoadedModelBundle> {
  const existing = sessionCache.get(modelId);
  if (existing) return existing;

  const inflight = modelLoadPromises.get(modelId);
  if (inflight) return inflight;

  const loader = (async () => {
    await ensureOrtConfigured();
    if (requestId !== undefined) {
      self.postMessage({
        type: 'progress',
        requestId,
        phase: 'engine',
        percent: 16,
        message: `Đang nạp mô hình AI Piper TTS (${modelId})...`,
      });
    }

    const jsonUrl = `/tts-engine/voices/${modelId}.onnx.json`;
    const onnxUrl = `/tts-engine/voices/${modelId}.onnx`;
    const hfRel = MODEL_HF_PATHS[modelId];
    const hfDiffusion = 'https://huggingface.co/diffusionstudio/piper-voices/resolve/main';
    const hfRhasspy = 'https://huggingface.co/rhasspy/piper-voices/resolve/main';

    const jsonBuf = await loadBundledAsset(
      LOCAL_MODEL_CACHE_NAME,
      jsonUrl,
      'application/json',
      undefined,
      [
        `/api/offline-tts/model/${modelId}/json`,
        `${hfDiffusion}/${hfRel}.json`,
        `${hfRhasspy}/${hfRel}.json`,
      ]
    );
    const config = JSON.parse(new TextDecoder('utf-8').decode(jsonBuf)) as PiperVoiceConfig;

    const onnxBuf = await loadBundledAsset(
      LOCAL_MODEL_CACHE_NAME,
      onnxUrl,
      'application/octet-stream',
      (loaded, total) => {
        if (requestId === undefined) return;
        const ratio = total > 0 ? Math.min(1, loaded / total) : 0.5;
        self.postMessage({
          type: 'progress',
          requestId,
          phase: 'engine',
          percent: Math.round(16 + ratio * 34),
          message: `Đang tải mô hình Piper TTS (${Math.round(ratio * 100)}%)...`,
        });
      },
      [
        `/api/offline-tts/model/${modelId}/onnx`,
        `${hfDiffusion}/${hfRel}`,
        `${hfRhasspy}/${hfRel}`,
      ]
    );

    if (requestId !== undefined) {
      self.postMessage({
        type: 'progress',
        requestId,
        phase: 'engine',
        percent: 54,
        message: 'Đang khởi chạy mạng nơ-ron Piper TTS (WebGPU / WASM)...',
      });
    }

    const createSessionWithGpuFallback = async (
      modelBytes: Uint8Array
    ): Promise<{ session: ort.InferenceSession; provider: 'webgpu' | 'wasm' }> => {
      const hasWebGpu =
        activeGpuPreference !== 'cpu' && typeof navigator !== 'undefined' && 'gpu' in navigator;
      if (hasWebGpu) {
        try {
          const gpuNav = navigator as Navigator & {
            gpu?: { requestAdapter?: (opts?: { powerPreference?: string }) => Promise<unknown | null> };
          };
          const primaryPower =
            activeGpuPreference === 'integrated' ? 'low-power' : 'high-performance';
          const secondaryPower =
            activeGpuPreference === 'integrated' ? 'high-performance' : 'low-power';
          let adapter = await gpuNav.gpu?.requestAdapter?.({ powerPreference: primaryPower });
          if (!adapter) {
            adapter = await gpuNav.gpu?.requestAdapter?.({ powerPreference: secondaryPower });
          }
          if (!adapter) {
            adapter = await gpuNav.gpu?.requestAdapter?.();
          }
          if (adapter) {
            const gpuSession = await ort.InferenceSession.create(modelBytes, {
              executionProviders: ['webgpu', 'wasm'],
              graphOptimizationLevel: 'all',
            });
            return { session: gpuSession, provider: 'webgpu' };
          }
        } catch {
          // WebGPU chưa hỗ trợ đầy đủ một số toán tử VITS trên thiết bị này -> chuyển mượt sang WASM SIMD
        }
      }
      const wasmSession = await ort.InferenceSession.create(modelBytes, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
      return { session: wasmSession, provider: 'wasm' };
    };

    const { session, provider } = await createSessionWithGpuFallback(new Uint8Array(onnxBuf));

    const bundle: LoadedModelBundle = {
      session,
      config,
      actualModelId: modelId,
      executionProvider: provider,
      onnxBuf,
    };
    sessionCache.set(modelId, bundle);
    return bundle;
  })().finally(() => {
    modelLoadPromises.delete(modelId);
  });

  modelLoadPromises.set(modelId, loader);
  return loader;
}

async function ensureModelLoaded(
  modelId: OfflineModelId,
  requestId?: number
): Promise<LoadedModelBundle> {
  try {
    return await loadModelBundleDirect(modelId, requestId);
  } catch (err) {
    // Nếu mô hình vais1000-medium chưa được đóng gói sẵn trong bản offline, tự động chuyển sang mô hình VIVOS tích hợp
    if (modelId !== 'vi_VN-vivos-x_low') {
      return await loadModelBundleDirect('vi_VN-vivos-x_low', requestId);
    }
    throw err;
  }
}

function phonemesToModelIds(phonemes: string[], config: PiperVoiceConfig): number[] {
  const map = config.phoneme_id_map;
  if (!map) return [];
  const bos = map['^']?.[0] ?? 1;
  const eos = map['$']?.[0] ?? 2;
  const pad = map['_']?.[0] ?? 0;

  const ids: number[] = [bos, pad];
  for (let i = 0; i < phonemes.length; i++) {
    const mapped = map[phonemes[i]];
    if (Array.isArray(mapped) && mapped.length > 0) {
      for (const id of mapped) {
        ids.push(id, pad);
      }
    }
  }
  ids.push(eos);
  return ids;
}

async function phonemizeBatchCached(
  chunks: SynthChunkInput[],
  config: PiperVoiceConfig,
  assets: { wasm: ArrayBuffer; data: ArrayBuffer }
): Promise<number[][]> {
  const voiceKey = config.espeak?.voice || 'vi';
  const symbolKey = `${voiceKey}|${config.num_symbols || 130}`;
  const resolved: Array<number[] | null> = chunks.map(
    (c) => phonemeCache.get(`${symbolKey}|${c.text}`) ?? null
  );

  const missingIndices: number[] = [];
  const missingPayload: Array<{ text: string }> = [];
  for (let i = 0; i < chunks.length; i++) {
    if (!resolved[i]) {
      missingIndices.push(i);
      missingPayload.push({ text: chunks[i].text });
    }
  }

  if (missingPayload.length > 0) {
    const freshResults: number[][] = [];
    const mod = await createPiperPhonemize({
      wasmBinary: assets.wasm.slice(0),
      getPreloadedPackage: () => assets.data.slice(0),
      locateFile: (file: string) => {
        if (file.endsWith('.wasm')) return resolveEngineUrl('/tts-engine/piper_phonemize.wasm');
        if (file.endsWith('.data')) return resolveEngineUrl('/tts-engine/piper_phonemize.data');
        return file;
      },
      print: (line: string) => {
        try {
          const parsed = JSON.parse(line) as { phonemes?: string[]; phoneme_ids?: number[] };
          if (Array.isArray(parsed.phonemes) && parsed.phonemes.length > 0 && config.phoneme_id_map) {
            freshResults.push(phonemesToModelIds(parsed.phonemes, config));
          } else if (Array.isArray(parsed.phoneme_ids)) {
            freshResults.push(parsed.phoneme_ids);
          }
        } catch {
          // ignore non-JSON log lines
        }
      },
      printErr: () => {},
    });

    mod.callMain([
      '-l',
      voiceKey,
      '--input',
      JSON.stringify(missingPayload),
      '--espeak_data',
      '/espeak-ng-data',
    ]);

    for (let j = 0; j < missingIndices.length; j++) {
      const idx = missingIndices[j];
      const ids = freshResults[j] ?? [];
      resolved[idx] = ids;
      if (ids.length > 0) {
        setLru(phonemeCache, `${symbolKey}|${chunks[idx].text}`, ids, MAX_PHONEME_CACHE);
      }
    }
  }

  const finalList = resolved.map((r) => r ?? []);
  if (finalList.every((ids) => ids.length === 0)) {
    throw new Error('Không thể phân tích âm vị tiếng Việt cho văn bản này.');
  }
  return finalList;
}

function trimAndSmoothChunkPcm(pcm: Float32Array, sampleRate: number): Float32Array {
  const threshold = 0.0022;
  const padSamples = Math.floor(sampleRate * 0.02);

  let start = 0;
  while (start < pcm.length && Math.abs(pcm[start]) < threshold) start++;
  let end = pcm.length - 1;
  while (end > start && Math.abs(pcm[end]) < threshold) end--;

  start = Math.max(0, start - padSamples);
  end = Math.min(pcm.length, end + padSamples + 1);
  if (end <= start) return pcm.slice();

  const sliced = pcm.slice(start, end);
  // Khử lệch DC (DC-offset removal) để ghép câu mượt tuyệt đối không kêu tách
  let mean = 0;
  for (let i = 0; i < sliced.length; i++) mean += sliced[i];
  mean /= Math.max(1, sliced.length);
  if (Math.abs(mean) > 0.0005) {
    for (let i = 0; i < sliced.length; i++) sliced[i] -= mean;
  }

  const fadeSamples = Math.min(Math.floor(sampleRate * 0.014), Math.floor(sliced.length / 4));
  for (let i = 0; i < fadeSamples; i++) {
    const gain = 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
    sliced[i] *= gain;
    sliced[sliced.length - 1 - i] *= gain;
  }
  return sliced;
}

/**
 * Nội suy 4 điểm Catmull-Rom Cubic Spline giúp đổi cao độ mượt mà, không bị rè kim loại ở dải cao.
 */
function resamplePitchCubic(pcm: Float32Array, factor: number): Float32Array {
  if (Math.abs(factor - 1) < 0.006) return pcm;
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

self.onmessage = async (event: MessageEvent<WorkerInboundMessage>) => {
  const msg = event.data;

  if (msg.type === 'cancel') {
    cancelledRequests.add(msg.requestId);
    return;
  }

  if (msg.type === 'setGpuPreference') {
    if (msg.gpuPreference && msg.gpuPreference !== activeGpuPreference) {
      activeGpuPreference = msg.gpuPreference;
      sessionCache.clear();
    }
    return;
  }

  if (msg.type === 'warmup') {
    if (msg.gpuPreference && msg.gpuPreference !== activeGpuPreference) {
      activeGpuPreference = msg.gpuPreference;
      sessionCache.clear();
    }
    try {
      await Promise.all([loadPhonemizerAssets(), ensureModelLoaded(msg.modelId)]);
      self.postMessage({ type: 'warmed', modelId: msg.modelId });
      if (msg.secondaryModelId && msg.secondaryModelId !== msg.modelId) {
        ensureModelLoaded(msg.secondaryModelId)
          .then(() => self.postMessage({ type: 'warmed', modelId: msg.secondaryModelId }))
          .catch(() => {});
      }
    } catch {
      // Im lặng bỏ qua lỗi khởi động nền
    }
    return;
  }

  if (msg.type === 'synthesize') {
    const { requestId, modelId, chunks } = msg;
    cancelledRequests.delete(requestId);

    try {
      const [assets, loadedBundle] = await Promise.all([
        loadPhonemizerAssets(requestId),
        ensureModelLoaded(modelId, requestId),
      ]);
      const { config, actualModelId } = loadedBundle;

      if (cancelledRequests.has(requestId)) {
        self.postMessage({ type: 'cancelled', requestId });
        return;
      }

      self.postMessage({
        type: 'progress',
        requestId,
        phase: 'phonemize',
        percent: 58,
        message: msg.voiceDisplayHint
          ? `Đang phân tích ngữ điệu cho giọng "${msg.voiceDisplayHint}"...`
          : 'Đang phân tích thanh điệu & ngắt nghỉ tiếng Việt...',
      });

      const phonemeBatches = await phonemizeBatchCached(chunks, config, assets);
      const sampleRate = config.audio?.sample_rate || 22050;
      const baseLength = msg.baseLengthScale || config.inference?.length_scale || 1.0;
      const effectiveLengthScale = Math.max(
        0.55,
        Math.min(1.75, (baseLength / msg.speed) * msg.pitchFactor)
      );
      const noiseScale = msg.noiseScale ?? config.inference?.noise_scale ?? 0.667;
      const noiseW = msg.noiseW ?? config.inference?.noise_w ?? 0.8;

      const hasSpeakers = Boolean(
        (config.speaker_id_map && Object.keys(config.speaker_id_map).length > 0) ||
          (config.num_speakers && config.num_speakers > 1)
      );
      const maxSpeakerIdx = Math.max(
        0,
        (config.num_speakers || Object.keys(config.speaker_id_map || {}).length || 1) - 1
      );
      // Nếu yêu cầu mô hình nữ đơn giọng (vais1000-medium / 25hours_single) nhưng rơi về VIVOS đa giọng, chọn speaker nữ chuẩn
      const requestedSpeaker =
        modelId !== actualModelId && msg.speakerId === 0
          ? modelId === 'vi_VN-25hours_single-low'
            ? 36
            : modelId === 'vi_VN-vais1000-medium'
            ? 22
            : msg.speakerId
          : msg.speakerId;
      const safeSpeakerId = Math.max(0, Math.min(requestedSpeaker, maxSpeakerIdx));

      for (let i = 0; i < phonemeBatches.length; i++) {
        if (cancelledRequests.has(requestId)) {
          self.postMessage({ type: 'cancelled', requestId });
          return;
        }

        const rawIds = phonemeBatches[i];
        if (!rawIds || rawIds.length === 0) continue;
        const ids = sanitizePhonemeIds(rawIds, config);

        const pct = Math.round(60 + ((i + 0.25) / phonemeBatches.length) * 32);
        self.postMessage({
          type: 'progress',
          requestId,
          phase: 'synthesize',
          percent: pct,
          message: `Piper TTS AI đang tạo giọng đọc (câu ${i + 1}/${phonemeBatches.length})...`,
        });

        const pcmCacheKey = `${actualModelId}|${safeSpeakerId}|${effectiveLengthScale.toFixed(3)}|${chunks[i].text}`;
        let basePcm: Float32Array;
        const cached = rawPcmCache.get(pcmCacheKey);
        if (cached) {
          basePcm = cached.pcm;
        } else {
          const inputBigInt = BigInt64Array.from(ids, (n) => BigInt(n));
          const feeds: Record<string, ort.Tensor> = {
            input: new ort.Tensor('int64', inputBigInt, [1, ids.length]),
            input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
            scales: new ort.Tensor(
              'float32',
              new Float32Array([noiseScale, effectiveLengthScale, noiseW]),
              [3]
            ),
          };
          if (hasSpeakers) {
            feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(safeSpeakerId)]), [1]);
          }

          let outputs: ort.InferenceSession.OnnxValueMapType;
          try {
            outputs = await loadedBundle.session.run(feeds);
          } catch (runErr) {
            if (loadedBundle.executionProvider === 'webgpu' && loadedBundle.onnxBuf) {
              const wasmSession = await ort.InferenceSession.create(
                new Uint8Array(loadedBundle.onnxBuf),
                {
                  executionProviders: ['wasm'],
                  graphOptimizationLevel: 'all',
                }
              );
              loadedBundle.session = wasmSession;
              loadedBundle.executionProvider = 'wasm';
              outputs = await wasmSession.run(feeds);
            } else {
              throw runErr;
            }
          }
          const outTensor = outputs.output ?? Object.values(outputs)[0];
          const rawFloat = outTensor.data as Float32Array;
          basePcm = trimAndSmoothChunkPcm(rawFloat, sampleRate);
          setLru(rawPcmCache, pcmCacheKey, { pcm: basePcm, sampleRate }, MAX_PCM_CACHE);
        }

        let processed =
          Math.abs(msg.pitchFactor - 1) >= 0.006
            ? resamplePitchCubic(basePcm, msg.pitchFactor)
            : basePcm.slice();

        const pauseMs = i < phonemeBatches.length - 1 ? chunks[i]?.pauseMs ?? 240 : 110;

        self.postMessage(
          {
            type: 'chunk',
            requestId,
            index: i,
            total: phonemeBatches.length,
            text: chunks[i].text,
            pcm: processed,
            sampleRate,
            pauseMs,
          },
          [processed.buffer]
        );
      }

      self.postMessage({
        type: 'done',
        requestId,
        sampleRate,
        modelId: actualModelId,
      });
    } catch (err) {
      self.postMessage({
        type: 'error',
        requestId,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      cancelledRequests.delete(requestId);
    }
  }
};
