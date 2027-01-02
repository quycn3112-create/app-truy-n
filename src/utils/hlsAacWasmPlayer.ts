import { AACDecoder } from '@wasm-audio-decoders/aac';

/**
 * Kiểm tra xem trình duyệt / Electron hiện tại có hỗ trợ giải mã AAC (mp4a.40.2) gốc qua MediaSource hay không.
 * Trên bản đóng gói Electron .exe chuẩn (proprietary_codecs=false), giá trị này là false.
 */
export function supportsNativeHlsAac(): boolean {
  if (typeof window === 'undefined') return false;
  // Trong bản đóng gói Electron .exe trên Windows, luôn ưu tiên bộ giải mã AAC WASM tích hợp
  // để không phụ thuộc codec AAC bản quyền bị lược bỏ khỏi Chromium Electron chuẩn.
  if (typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent || '')) {
    return false;
  }
  if (typeof MediaSource !== 'undefined' && typeof MediaSource.isTypeSupported === 'function') {
    if (
      MediaSource.isTypeSupported('audio/mp4; codecs="mp4a.40.2"') ||
      MediaSource.isTypeSupported('video/mp2t; codecs="mp4a.40.2"')
    ) {
      return true;
    }
  }
  const probe = document.createElement('audio');
  if (probe.canPlayType('application/vnd.apple.mpegurl') !== '') {
    return true;
  }
  return false;
}

/**
 * Tách dữ liệu âm thanh ADTS AAC từ phân đoạn MPEG-TS (gói 188 byte, dùng cho audio-lss.vov.vn & VOV Giao thông).
 */
function extractAdtsFromMpegTs(tsBytes: Uint8Array): Uint8Array {
  const audioChunks: Uint8Array[] = [];
  let totalLen = 0;

  // Tìm vị trí đồng bộ 0x47 đầu tiên
  let offset = 0;
  while (offset + 188 <= tsBytes.length && tsBytes[offset] !== 0x47) {
    offset++;
  }

  // Giữ lại các PID có PES audio (stream_id 0xC0..0xDF)
  const audioPids = new Set<number>();

  // Vòng 1: nhận diện Audio PID dựa vào đầu gói PES (00 00 01 Cx)
  for (let pos = offset; pos + 188 <= tsBytes.length; pos += 188) {
    if (tsBytes[pos] !== 0x47) continue;
    const pusi = (tsBytes[pos + 1] & 0x40) !== 0;
    if (!pusi) continue;
    const pid = ((tsBytes[pos + 1] & 0x1f) << 8) | tsBytes[pos + 2];
    const afc = (tsBytes[pos + 3] >> 4) & 0x03;
    if (afc !== 1 && afc !== 3) continue;
    let payloadStart = pos + 4;
    if (afc === 3) {
      const afLen = tsBytes[pos + 4];
      payloadStart = pos + 5 + afLen;
    }
    if (payloadStart + 9 > pos + 188) continue;
    if (
      tsBytes[payloadStart] === 0x00 &&
      tsBytes[payloadStart + 1] === 0x00 &&
      tsBytes[payloadStart + 2] === 0x01
    ) {
      const streamId = tsBytes[payloadStart + 3];
      if (streamId >= 0xc0 && streamId <= 0xdf) {
        audioPids.add(pid);
      }
    }
  }

  // Vòng 2: tách payload từ các Audio PID, bỏ phần header PES để lấy ADTS tinh khiết
  for (let pos = offset; pos + 188 <= tsBytes.length; pos += 188) {
    if (tsBytes[pos] !== 0x47) continue;
    const pid = ((tsBytes[pos + 1] & 0x1f) << 8) | tsBytes[pos + 2];
    if (audioPids.size > 0 && !audioPids.has(pid)) continue;
    const pusi = (tsBytes[pos + 1] & 0x40) !== 0;
    const afc = (tsBytes[pos + 3] >> 4) & 0x03;
    if (afc !== 1 && afc !== 3) continue;

    let payloadStart = pos + 4;
    if (afc === 3) {
      const afLen = tsBytes[pos + 4];
      payloadStart = pos + 5 + afLen;
    }
    const packetEnd = pos + 188;
    if (payloadStart >= packetEnd) continue;

    if (
      pusi &&
      payloadStart + 9 <= packetEnd &&
      tsBytes[payloadStart] === 0x00 &&
      tsBytes[payloadStart + 1] === 0x00 &&
      tsBytes[payloadStart + 2] === 0x01
    ) {
      const pesHeaderDataLen = tsBytes[payloadStart + 8];
      payloadStart = payloadStart + 9 + pesHeaderDataLen;
    }

    if (payloadStart < packetEnd) {
      const slice = tsBytes.subarray(payloadStart, packetEnd);
      audioChunks.push(slice);
      totalLen += slice.byteLength;
    }
  }

  const merged = new Uint8Array(totalLen);
  let cursor = 0;
  for (const c of audioChunks) {
    merged.set(c, cursor);
    cursor += c.byteLength;
  }
  return merged;
}

/**
 * Kiểm tra xem buffer có bắt đầu bằng gói MPEG-TS (0x47 ... 0x47 sau 188 byte) không.
 */
function isMpegTsBuffer(bytes: Uint8Array): boolean {
  if (bytes.length < 376) return false;
  return bytes[0] === 0x47 && bytes[188] === 0x47;
}

/**
 * Tìm khung ADTS đầu tiên (0xFF 0xF0/0xF1/0xF8/0xF9) trong luồng .aac (bỏ qua thẻ ID3 nếu có).
 */
function stripId3ToAdts(bytes: Uint8Array): Uint8Array {
  let offset = 0;
  // Bỏ qua một hoặc nhiều thẻ ID3v2 ở đầu segment .aac nếu nhà đài chèn timestamp ID3
  while (
    offset + 10 <= bytes.length &&
    bytes[offset] === 0x49 &&
    bytes[offset + 1] === 0x44 &&
    bytes[offset + 2] === 0x33
  ) {
    const size =
      ((bytes[offset + 6] & 0x7f) << 21) |
      ((bytes[offset + 7] & 0x7f) << 14) |
      ((bytes[offset + 8] & 0x7f) << 7) |
      (bytes[offset + 9] & 0x7f);
    const next = offset + 10 + size;
    if (next <= offset || next >= bytes.length) break;
    offset = next;
  }

  // Quét tìm từ đồng bộ khung ADTS đầu tiên (0xFF 0xF0/0xF1/0xF8/0xF9) trong 4KB đầu
  const scanLimit = Math.min(bytes.length - 7, offset + 4096);
  for (let i = offset; i < scanLimit; i++) {
    if (bytes[i] === 0xff && (bytes[i + 1] & 0xf6) === 0xf0) {
      return bytes.subarray(i);
    }
  }
  return offset > 0 ? bytes.subarray(offset) : bytes;
}

/**
 * Tách luồng ADTS thành từng khung (frame) độc lập theo header 7-byte chuẩn ISO/IEC 13818-7.
 * Việc giải mã theo từng lô nhỏ (16 khung ~ 6–12 KB) giúp bộ giải mã FAAD2 WASM KHÔNG BAO GIỜ
 * bị tràn bộ nhớ (RuntimeError: memory access out of bounds) với phân đoạn 256kbps (320KB) của VOV1/2/3/Giao thông trên bản .exe!
 */
function splitAdtsFrames(bytes: Uint8Array): Uint8Array[] {
  const frames: Uint8Array[] = [];
  let i = 0;
  while (i + 7 <= bytes.length) {
    if (bytes[i] === 0xff && (bytes[i + 1] & 0xf6) === 0xf0) {
      const frameLen =
        ((bytes[i + 3] & 0x03) << 11) |
        (bytes[i + 4] << 3) |
        ((bytes[i + 5] & 0xe0) >> 5);
      if (frameLen >= 7 && i + frameLen <= bytes.length) {
        frames.push(bytes.subarray(i, i + frameLen));
        i += frameLen;
        continue;
      }
    }
    i++;
  }
  return frames;
}

function parseHlsLines(manifestText: string): { isMaster: boolean; entries: string[]; targetDurationSec: number } {
  const lines = manifestText.split(/\r?\n/).map((l) => l.trim());
  const isMaster = lines.some((l) => l.startsWith('#EXT-X-STREAM-INF'));
  let targetDurationSec = 4;
  const entries: string[] = [];

  for (const line of lines) {
    if (line.startsWith('#EXT-X-TARGETDURATION:')) {
      const val = Number(line.slice('#EXT-X-TARGETDURATION:'.length));
      if (Number.isFinite(val) && val > 0) targetDurationSec = val;
    } else if (line && !line.startsWith('#')) {
      entries.push(line);
    }
  }
  return { isMaster, entries, targetDurationSec };
}

export interface WasmHlsRadioController {
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  stop: () => void;
  setVolume: (vol01: number) => void;
  isPaused: () => boolean;
}

/**
 * Trình phát Radio HLS AAC bằng WebAssembly (FAAD2 WASM + Web Audio API).
 * Giúp phát trực tiếp VOV1, VOV2, VOV3, VOV Giao thông ngay cả bên trong bản đóng gói Windows .exe
 * nơi Electron Chromium không kèm codec AAC bản quyền.
 */
export async function startWasmHlsAacRadio(params: {
  proxiedManifestUrl: string;
  initialVolume01: number;
  onPlaying: () => void;
  onStatus?: (msg: string) => void;
  onError: (message: string) => void;
}): Promise<WasmHlsRadioController> {
  const { proxiedManifestUrl, initialVolume01, onPlaying, onStatus, onError } = params;

  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  // Mở khóa AudioContext đồng bộ ngay trong sự kiện bấm nút của người dùng
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  const gainNode = audioCtx.createGain();
  gainNode.gain.value = Math.max(0, Math.min(1, initialVolume01));
  gainNode.connect(audioCtx.destination);

  let decoder: AACDecoder | null = new AACDecoder();
  await decoder.ready;
  let isDecoding = false;
  let pendingFree = false;

  const safeFreeDecoder = (inst: AACDecoder | null) => {
    if (!inst) return;
    try {
      inst.free();
    } catch {
      // ignore
    }
  };

  const recreateDecoder = async () => {
    const old = decoder;
    decoder = null;
    safeFreeDecoder(old);
    if (stopped) return;
    const fresh = new AACDecoder();
    await fresh.ready;
    if (stopped) {
      safeFreeDecoder(fresh);
      return;
    }
    decoder = fresh;
  };

  let stopped = false;
  let paused = false;
  let hasNotifiedPlaying = false;
  let nextPlayTime = 0;
  let activeMediaPlaylistUrl = proxiedManifestUrl;
  let pollTimer: number | null = null;
  const activeFetchControllers = new Set<AbortController>();
  const scheduledSources = new Set<AudioBufferSourceNode>();
  const seenSegments = new Set<string>();
  const seenQueue: string[] = [];

  const rememberSegment = (segUrl: string) => {
    seenSegments.add(segUrl);
    seenQueue.push(segUrl);
    if (seenQueue.length > 60) {
      const old = seenQueue.shift();
      if (old) seenSegments.delete(old);
    }
  };

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    if (pollTimer !== null) {
      window.clearTimeout(pollTimer);
      pollTimer = null;
    }
    for (const ctrl of activeFetchControllers) {
      try {
        ctrl.abort();
      } catch {
        // ignore
      }
    }
    activeFetchControllers.clear();
    for (const s of scheduledSources) {
      try {
        s.stop();
      } catch {
        // ignore
      }
    }
    scheduledSources.clear();
    if (isDecoding) {
      pendingFree = true;
    } else {
      const old = decoder;
      decoder = null;
      safeFreeDecoder(old);
    }
    audioCtx.close().catch(() => {});
  };

  const resolvePlaylistUrl = (entry: string, base: string): string => {
    if (entry.startsWith('/api/radio/proxy') || entry.startsWith('http://') || entry.startsWith('https://')) {
      return entry;
    }
    return new URL(entry, window.location.origin + base).toString();
  };

  const fetchText = async (url: string): Promise<string> => {
    const ctrl = new AbortController();
    activeFetchControllers.add(ctrl);
    try {
      const resp = await fetch(url, { signal: ctrl.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.text();
    } finally {
      activeFetchControllers.delete(ctrl);
    }
  };

  const fetchBytes = async (url: string): Promise<Uint8Array> => {
    const ctrl = new AbortController();
    activeFetchControllers.add(ctrl);
    try {
      const resp = await fetch(url, { signal: ctrl.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return new Uint8Array(await resp.arrayBuffer());
    } finally {
      activeFetchControllers.delete(ctrl);
    }
  };

  // Phân giải Master Playlist -> Media Chunklist nếu cần
  const resolveToMediaPlaylist = async (): Promise<{ segments: string[]; targetDurationSec: number }> => {
    const firstText = await fetchText(activeMediaPlaylistUrl);
    const parsed = parseHlsLines(firstText);
    if (parsed.isMaster && parsed.entries.length > 0) {
      activeMediaPlaylistUrl = resolvePlaylistUrl(parsed.entries[0], activeMediaPlaylistUrl);
      const childText = await fetchText(activeMediaPlaylistUrl);
      const childParsed = parseHlsLines(childText);
      return { segments: childParsed.entries, targetDurationSec: childParsed.targetDurationSec };
    }
    return { segments: parsed.entries, targetDurationSec: parsed.targetDurationSec };
  };

  const enqueuePcmChannels = async (channels: Float32Array[], sampleRate: number) => {
    if (stopped || paused || channels.length === 0 || channels[0].length === 0) return;
    const numChannels = channels.length;
    const totalFrames = channels[0].length;
    const sr = sampleRate || 48000;

    const audioBuf = audioCtx.createBuffer(numChannels, totalFrames, sr);
    for (let ch = 0; ch < numChannels; ch++) {
      audioBuf.copyToChannel(new Float32Array(channels[ch]), ch);
    }

    if (audioCtx.state === 'suspended' && !paused) {
      await audioCtx.resume().catch(() => {});
    }

    const now = audioCtx.currentTime;
    if (nextPlayTime < now + 0.04) {
      nextPlayTime = now + 0.14;
    }

    const src = audioCtx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(gainNode);
    scheduledSources.add(src);
    src.onended = () => {
      scheduledSources.delete(src);
    };
    src.start(nextPlayTime);
    nextPlayTime += audioBuf.duration;

    if (!hasNotifiedPlaying) {
      hasNotifiedPlaying = true;
      onPlaying();
    }
  };

  const scheduleSegment = async (segUrl: string) => {
    if (stopped || paused) return;
    const rawBytes = await fetchBytes(segUrl);
    if (stopped || paused || rawBytes.byteLength === 0) return;

    const adtsBytes = isMpegTsBuffer(rawBytes)
      ? stripId3ToAdts(extractAdtsFromMpegTs(rawBytes))
      : stripId3ToAdts(rawBytes);

    if (adtsBytes.byteLength < 16) return;

    const frames = splitAdtsFrames(adtsBytes);
    const batches: Uint8Array[] = [];
    if (frames.length > 0) {
      const MAX_FRAMES_PER_BATCH = 8;
      const MAX_BYTES_PER_BATCH = 6144;
      let curSlice: Uint8Array[] = [];
      let curLen = 0;

      const flushSlice = () => {
        if (curSlice.length === 0 || curLen <= 0) return;
        const merged = new Uint8Array(curLen);
        let off = 0;
        for (const f of curSlice) {
          merged.set(f, off);
          off += f.byteLength;
        }
        batches.push(merged);
        curSlice = [];
        curLen = 0;
      };

      for (const f of frames) {
        if (f.byteLength > MAX_BYTES_PER_BATCH) continue;
        if (
          curSlice.length >= MAX_FRAMES_PER_BATCH ||
          (curSlice.length > 0 && curLen + f.byteLength > MAX_BYTES_PER_BATCH)
        ) {
          flushSlice();
        }
        curSlice.push(f);
        curLen += f.byteLength;
      }
      flushSlice();
    } else if (adtsBytes.byteLength <= 4096) {
      batches.push(new Uint8Array(adtsBytes));
    } else {
      return;
    }

    // Gom PCM từng đoạn ~1.2 giây để phát nối tiếp siêu mượt, tránh tiếng tách giữa các lô nhỏ và bắt đầu phát gần như tức thì
    let accChannels: Float32Array[][] = [];
    let accSamples = 0;
    let currentSr = 48000;

    const flushAcc = async () => {
      if (accSamples <= 0 || accChannels.length === 0) return;
      const mergedChannels = accChannels.map((parts) => {
        const out = new Float32Array(accSamples);
        let pos = 0;
        for (const p of parts) {
          out.set(p, pos);
          pos += p.length;
        }
        return out;
      });
      accChannels = [];
      accSamples = 0;
      await enqueuePcmChannels(mergedChannels, currentSr);
    };

    for (const batch of batches) {
      if (stopped || paused || !decoder) return;
      let decoded;
      isDecoding = true;
      try {
        decoded = await decoder.decode(batch);
      } catch {
        // Nếu WASM gặp khung hỏng -> tự khởi tạo lại bộ giải mã mới sạch sẽ và tiếp tục mượt
        isDecoding = false;
        if (stopped || pendingFree) {
          const old = decoder;
          decoder = null;
          safeFreeDecoder(old);
          return;
        }
        await recreateDecoder();
        if (stopped || !decoder) return;
        isDecoding = true;
        try {
          decoded = await decoder.decode(batch);
        } catch {
          isDecoding = false;
          continue;
        }
      } finally {
        isDecoding = false;
        if (pendingFree || stopped) {
          const old = decoder;
          decoder = null;
          safeFreeDecoder(old);
        }
      }
      if (stopped || paused) return;
      if (!decoded || decoded.samplesDecoded <= 0 || decoded.channelData.length === 0) continue;

      const sr = decoded.sampleRate || currentSr;
      const chCount = decoded.channelData.length;
      if (accChannels.length > 0 && (accChannels.length !== chCount || sr !== currentSr)) {
        await flushAcc();
      }
      currentSr = sr;
      if (accChannels.length === 0) {
        accChannels = Array.from({ length: chCount }, () => []);
      }
      for (let c = 0; c < chCount; c++) {
        accChannels[c].push(new Float32Array(decoded.channelData[c]));
      }
      accSamples += decoded.samplesDecoded;

      // Khi gom đủ ~1.5 giây âm thanh -> đưa ra loa ngay lập tức (đặc biệt giúp kênh 10s như VOV2/VOV3/VOVGT phát cực nhanh!)
      if (accSamples >= Math.floor(currentSr * 1.5)) {
        await flushAcc();
      }
    }

    await flushAcc();
  };

  let consecutiveErrors = 0;

  const pollLoop = async (isFirstPoll: boolean) => {
    if (stopped) return;
    if (paused) {
      pollTimer = window.setTimeout(() => void pollLoop(false), 1200);
      return;
    }

    try {
      const { segments, targetDurationSec } = await resolveToMediaPlaylist();
      if (stopped) return;

      if (segments.length === 0) {
        throw new Error('Danh sách phân đoạn phát trực tuyến đang trống.');
      }

      consecutiveErrors = 0;

      // Lần đầu: lấy 2 phân đoạn gần nhất để phát tức thì và có đệm mượt
      const candidates = isFirstPoll ? segments.slice(-2) : segments;
      const pending: string[] = [];
      for (const entry of candidates) {
        const fullUrl = resolvePlaylistUrl(entry, activeMediaPlaylistUrl);
        if (!seenSegments.has(fullUrl)) {
          rememberSegment(fullUrl);
          pending.push(fullUrl);
        }
      }

      for (const segUrl of pending) {
        if (stopped || paused) break;
        await scheduleSegment(segUrl);
      }

      const nextDelayMs = Math.max(1500, Math.min(4500, Math.round(targetDurationSec * 550)));
      if (!stopped) {
        pollTimer = window.setTimeout(() => void pollLoop(false), nextDelayMs);
      }
    } catch (err) {
      if (stopped) return;
      consecutiveErrors++;
      if (!hasNotifiedPlaying || consecutiveErrors >= 3) {
        cleanup();
        onError(
          err instanceof Error
            ? `Không giải mã được luồng Radio HLS (${err.message}).`
            : 'Không thể tiếp sóng luồng Radio HLS.'
        );
        return;
      }
      onStatus?.('Đang tự động kết nối lại luồng sóng...');
      pollTimer = window.setTimeout(() => void pollLoop(false), 2000);
    }
  };

  onStatus?.('Đang khởi động bộ giải mã Radio AAC tích hợp...');
  void pollLoop(true);

  return {
    pause: async () => {
      if (stopped || paused) return;
      paused = true;
      await audioCtx.suspend().catch(() => {});
    },
    resume: async () => {
      if (stopped || !paused) return;
      paused = false;
      nextPlayTime = audioCtx.currentTime + 0.1;
      await audioCtx.resume().catch(() => {});
    },
    stop: cleanup,
    setVolume: (vol01: number) => {
      gainNode.gain.value = Math.max(0, Math.min(1, vol01));
    },
    isPaused: () => paused,
  };
}
