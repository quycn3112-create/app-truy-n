/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web';
import { createPiperPhonemize } from '../utils/piperPhonemize.js';

type OfflineModelId = 'vi_VN-vais1000-medium' | 'vi_VN-vivos-x_low';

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

interface SynthChunkInput {
  text: string;
  pauseMs: number;
}

type WorkerInboundMessage =
  | { type: 'warmup'; modelId: OfflineModelId; secondaryModelId?: OfflineModelId }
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
    };

const LOCAL_MODEL_CACHE_NAME = 'inapp-tts-models-v2';
const LOCAL_ENGINE_CACHE_NAME = 'inapp-tts-engine-v2';

const sessionCache = new Map<OfflineModelId, LoadedModelBundle>();
const modelLoadPromises = new Map<OfflineModelId, Promise<LoadedModelBundle>>();
let phonemizerAssetsPromise: Promise<{ wasm: ArrayBuffer; data: ArrayBuffer }> | null = null;
let ortConfigured = false;

// Bộ nhớ đệm âm vị và PCM theo câu để đọc lại hoặc tinh chỉnh âm sắc gần như tức thì (0ms)
const phonemeCache = new Map<string, number[]>();
const rawPcmCache = new Map<string, { pcm: Float32Array; sampleRate: number }>();
const MAX_PHONEME_CACHE = 400;
const MAX_PCM_CACHE = 90;

const cancelledRequests = new Set<number>();

function setLru<K, V>(map: Map<K, V>, key: K, value: V, limit: number) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

function configureOrtOnce() {
  if (ortConfigured) return;
  ortConfigured = true;
  ort.env.wasm.wasmPaths = '/tts-engine/';
  ort.env.wasm.simd = true;
  const canUseThreads = typeof self.crossOriginIsolated !== 'undefined' && self.crossOriginIsolated;
  ort.env.wasm.numThreads = canUseThreads ? Math.min(4, self.navigator?.hardwareConcurrency || 2) : 1;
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
      // Bỏ qua lỗi bộ nhớ đệm trong worker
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
  requestId?: number
): Promise<LoadedModelBundle> {
  const existing = sessionCache.get(modelId);
  if (existing) return existing;

  const inflight = modelLoadPromises.get(modelId);
  if (inflight) return inflight;

  const loader = (async () => {
    configureOrtOnce();
    if (requestId !== undefined) {
      self.postMessage({
        type: 'progress',
        requestId,
        phase: 'engine',
        percent: 16,
        message: 'Đang nạp mô hình giọng nói tiếng Việt nội bộ...',
      });
    }

    const jsonUrl = `/tts-engine/voices/${modelId}.onnx.json`;
    const onnxUrl = `/tts-engine/voices/${modelId}.onnx`;

    const jsonBuf = await loadBundledAsset(LOCAL_MODEL_CACHE_NAME, jsonUrl, 'application/json');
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
          message: 'Đang chuẩn bị bộ tổng hợp giọng nói nội bộ...',
        });
      }
    );

    if (requestId !== undefined) {
      self.postMessage({
        type: 'progress',
        requestId,
        phase: 'engine',
        percent: 54,
        message: 'Đang tối ưu hóa bộ xử lý âm thanh...',
      });
    }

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

async function phonemizeBatchCached(
  chunks: SynthChunkInput[],
  espeakVoice: string,
  assets: { wasm: ArrayBuffer; data: ArrayBuffer }
): Promise<number[][]> {
  const voiceKey = espeakVoice || 'vi';
  const resolved: Array<number[] | null> = chunks.map(
    (c) => phonemeCache.get(`${voiceKey}|${c.text}`) ?? null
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
        if (file.endsWith('.wasm')) return '/tts-engine/piper_phonemize.wasm';
        if (file.endsWith('.data')) return '/tts-engine/piper_phonemize.data';
        return file;
      },
      print: (line: string) => {
        try {
          const parsed = JSON.parse(line) as { phoneme_ids?: number[] };
          if (Array.isArray(parsed.phoneme_ids)) {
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
        setLru(phonemeCache, `${voiceKey}|${chunks[idx].text}`, ids, MAX_PHONEME_CACHE);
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

  if (msg.type === 'warmup') {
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
      const [assets, { session, config }] = await Promise.all([
        loadPhonemizerAssets(requestId),
        ensureModelLoaded(modelId, requestId),
      ]);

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

      const phonemeBatches = await phonemizeBatchCached(chunks, config.espeak?.voice || 'vi', assets);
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
      const safeSpeakerId = Math.max(0, Math.min(msg.speakerId, maxSpeakerIdx));

      for (let i = 0; i < phonemeBatches.length; i++) {
        if (cancelledRequests.has(requestId)) {
          self.postMessage({ type: 'cancelled', requestId });
          return;
        }

        const ids = phonemeBatches[i];
        if (!ids || ids.length === 0) continue;

        const pct = Math.round(60 + ((i + 0.25) / phonemeBatches.length) * 32);
        self.postMessage({
          type: 'progress',
          requestId,
          phase: 'synthesize',
          percent: pct,
          message: `Đang tạo giọng nói mượt mà (câu ${i + 1}/${phonemeBatches.length})...`,
        });

        const pcmCacheKey = `${modelId}|${safeSpeakerId}|${effectiveLengthScale.toFixed(3)}|${chunks[i].text}`;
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

          const outputs = await session.run(feeds);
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
        modelId,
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
