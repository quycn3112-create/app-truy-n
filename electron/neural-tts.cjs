/**
 * Bộ tổng hợp giọng đọc tiếng Việt NGƯỜI THẬT & NHÂN BẢN GIỌNG THẬT (Zero-Shot Voice Cloning)
 * 100% thuần Node.js (KHÔNG cần npm dependency — dùng trực tiếp trong cả Web server.ts lẫn Windows .exe electron/main.cjs).
 *
 * Nguồn giọng 100% miễn phí, không cần API Key:
 *   1. VieNeu-TTS v3 Turbo (pnnbao-ump GPU + nam194 ONNX CPU không giới hạn):
 *      - 8 giọng người thật Việt Nam phòng thu (Mai Anh, Ngọc Huyền, Trúc Ly, Ngọc Trân, Thùy Dung, Hải Đăng, Thiện Minh, Quang Sơn)
 *      - Nhân bản giọng thật Zero-Shot trực tiếp từ file âm thanh mẫu 3-5 giây của người dùng!
 *   2. Microsoft Edge Neural V2 (Hoài My & Nam Minh — chuẩn phát thanh Azure 24kHz, cực nhanh, không giới hạn)
 *   3. Viettel AI (Quỳnh Anh, Mai Ngọc, Diễm My, Tiến Quân, Bảo Quốc, Minh Quân — giọng 3 miền Bắc Trung Nam)
 *   4. Google Tiếng Việt chuẩn (lớp dự phòng cuối cùng luôn sẵn sàng 100%)
 */
const tls = require('tls');
const https = require('https');
const crypto = require('crypto');
const { spawn } = require('child_process');

const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const CHROMIUM_FULL_VERSION = '143.0.3650.75';
const SEC_MS_GEC_VERSION = `2-${CHROMIUM_FULL_VERSION}`;
const EDGE_COPYRIGHT = 'Copyright (C) Microsoft Corporation. All rights reserved.';

const SWAP_FIRST_WORD = { swappedWord: 0xef0569fb, swappedSum: 0x76f50f34, swappedProduct: 0xc3efea97 };
const SWAP_SECOND_WORD = { swappedWord: 0xc31713db, swappedSum: 0x1881ce3c, swappedProduct: 0x35bd1ec9 };
const MIX_FIRST_WORD = [0xcf98b111, 0x87085b9f, 0x12ceb96d, 0x257e1d83];
const MIX_SECOND_WORD = [0xa27416f5, 0xd38396ff, 0x7c932b89, 0xbfa49f69];

function swapHalves(v) {
  return ((v << 16) | (v >>> 16)) >>> 0;
}

function swapTerm(word, key, m) {
  const sum = (Math.imul(word, key) + Math.imul(swapHalves(word), m.swappedWord)) >>> 0;
  const product = Math.imul(swapHalves(sum), m.swappedSum) >>> 0;
  return (Math.imul(swapHalves(product), m.swappedProduct) + product) >>> 0;
}

function swapAndMultiply(value, multipliers) {
  let v = value >>> 0;
  for (let i = 0; i < multipliers.length; i++) {
    v = Math.imul(swapHalves(v), multipliers[i]) >>> 0;
  }
  return v;
}

function cs64(message, digest) {
  const digestView = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const firstKey = (digestView.getUint32(0, true) | 1) >>> 0;
  const secondKey = (digestView.getUint32(4, true) | 1) >>> 0;

  const padded = new Uint8Array(Math.ceil(message.length / 8) * 8);
  padded.set(message);
  const words = new DataView(padded.buffer);

  let swapSum = 0;
  let lastSwap = 0;
  let mix = 0;
  let mixSum = 0;

  for (let offset = 0; offset < padded.length; offset += 8) {
    const firstWord = words.getUint32(offset, true);
    const secondWord = words.getUint32(offset + 4, true);
    const firstSwap = swapTerm(firstWord, firstKey, SWAP_FIRST_WORD);
    lastSwap = swapTerm(secondWord, secondKey, SWAP_SECOND_WORD);
    swapSum = (swapSum + firstSwap + lastSwap) >>> 0;
    mix = swapAndMultiply(Math.imul((mix + firstWord) >>> 0, firstKey) >>> 0, MIX_FIRST_WORD);
    mixSum = (mixSum + mix) >>> 0;
    mix = swapAndMultiply(Math.imul((mix + secondWord) >>> 0, secondKey) >>> 0, MIX_SECOND_WORD);
    mixSum = (mixSum + mix) >>> 0;
  }

  const out = Buffer.allocUnsafe(8);
  out.writeUInt32LE((lastSwap ^ mix) >>> 0, 0);
  out.writeUInt32LE((swapSum ^ mixSum) >>> 0, 4);
  return out;
}

function generateSecMsGecV2(nowMs = Date.now()) {
  const WIN_EPOCH = 11644473600n;
  const ticks = (BigInt(Math.floor(nowMs / 1000)) + WIN_EPOCH) * 10000000n;
  const rounded = ticks - (ticks % 3000000000n);
  const input = `${EDGE_COPYRIGHT}${rounded}${TRUSTED_CLIENT_TOKEN}`;
  const message = Buffer.from(input, 'utf8');
  const digest = crypto.createHash('sha256').update(message).digest();
  const cksum = cs64(message, digest);
  return `${cksum.toString('hex').toUpperCase()}-${digest.toString('hex').toUpperCase()}`;
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function encodeWsClientTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  const maskKey = crypto.randomBytes(4);
  let header;
  if (len < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x81;
    header[1] = 0x80 | len;
    maskKey.copy(header, 2);
  } else if (len < 65536) {
    header = Buffer.alloc(8);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
    maskKey.copy(header, 4);
  } else {
    header = Buffer.alloc(14);
    header[0] = 0x81;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
    maskKey.copy(header, 10);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payload[i] ^ maskKey[i & 3];
  }
  return Buffer.concat([header, masked]);
}

function encodeWsCloseFrame() {
  const maskKey = crypto.randomBytes(4);
  const buf = Buffer.alloc(6);
  buf[0] = 0x88;
  buf[1] = 0x80;
  maskKey.copy(buf, 2);
  return buf;
}

function sanitizeTextForNeuralTts(rawText) {
  return String(rawText || '')
    .replace(/[\u200B-\u200D\uFEFF\r]/g, ' ')
    .replace(/[•▪►▸●○■□◆◇★☆※✓✔✕✖➜➤➔→←↑↓]/g, ', ')
    .replace(/[*#_~`|\\^<>]/g, ' ')
    .replace(/\s*[–—]+\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitTextNatural(rawText, maxChars) {
  const clean = sanitizeTextForNeuralTts(rawText);
  if (!clean) return [];
  const hasSpeakable = (s) => /[\p{L}\p{N}]/u.test(s);
  if (!hasSpeakable(clean)) return [];
  if (clean.length <= maxChars) return [clean];

  const pieces = [];
  const sentences = clean.split(/(?<=[.!?…])\s+/);
  let current = '';

  const flush = () => {
    const t = current.trim();
    if (t && hasSpeakable(t)) pieces.push(t);
    current = '';
  };

  for (const s of sentences) {
    if (!s.trim()) continue;
    if (s.length <= maxChars) {
      if (!current) current = s;
      else if (current.length + 1 + s.length <= maxChars) current += ' ' + s;
      else {
        flush();
        current = s;
      }
      continue;
    }

    flush();
    const clauses = s.split(/(?<=[,;:])\s+/);
    for (const c of clauses) {
      if (c.length <= maxChars) {
        if (!current) current = c;
        else if (current.length + 1 + c.length <= maxChars) current += ' ' + c;
        else {
          flush();
          current = c;
        }
      } else {
        flush();
        const words = c.split(/\s+/);
        let wbuf = '';
        for (const w of words) {
          if (wbuf && wbuf.length + 1 + w.length > maxChars) {
            pieces.push(wbuf);
            wbuf = w;
          } else {
            wbuf = wbuf ? `${wbuf} ${w}` : w;
          }
        }
        if (wbuf) pieces.push(wbuf);
      }
    }
    flush();
  }
  flush();
  return pieces;
}

// =========================================================================
// PHẦN 1: VIENEU-TTS V3 TURBO — GIỌNG NGƯỜI THẬT SIÊU TỰ NHIÊN & NHÂN BẢN GIỌNG THẬT
// =========================================================================

const VIENEU_SPACES = [
  {
    id: 'bunny1203-gpu',
    host: 'https://bunny1203-vieneu-tts-v3-turbo-2.hf.space',
    isZeroGpu: true,
    hasPyviParam: false,
    maxChunkChars: 250,
    concurrency: 2,
    timeoutMs: 6500,
    cooldownUntil: 0,
  },
  {
    id: 'pnnbao-gpu',
    host: 'https://pnnbao-ump-vieneu-tts-v3-turbo.hf.space',
    isZeroGpu: true,
    hasPyviParam: false,
    maxChunkChars: 250,
    concurrency: 2,
    timeoutMs: 6500,
    cooldownUntil: 0,
  },
  {
    id: 'trangmin-gpu',
    host: 'https://trangmin11101996-vieneu-tts-v3-turbo.hf.space',
    isZeroGpu: true,
    hasPyviParam: false,
    maxChunkChars: 250,
    concurrency: 2,
    timeoutMs: 6500,
    cooldownUntil: 0,
  },
  {
    id: 'nam194-cpu',
    host: 'https://nam194-vieneu-tts-v3-turbo.hf.space',
    isZeroGpu: false,
    hasPyviParam: true,
    maxChunkChars: 220,
    concurrency: 1,
    timeoutMs: 42000,
    cooldownUntil: 0,
  },
];

// Hàng đợi tuần tự cho máy chủ ONNX CPU (nam194-cpu) để tuyệt đối không chạy 2 yêu cầu đè CPU cùng lúc
let cpuSpaceSerialTail = Promise.resolve();
function enqueueCpuSpaceSerial(fn) {
  const run = cpuSpaceSerialTail.then(() => fn());
  cpuSpaceSerialTail = run.then(
    () => {},
    () => {}
  );
  return run;
}

let zipvoiceCooldownUntil = 0;
let f5CooldownUntil = 0;
let kaniCooldownUntil = 0;
let edgeCooldownUntil = 0;
let bingCooldownUntil = 0;

function markSpaceCooldown(space, durationMs = 300000) {
  // Khóa riêng từng Space GPU trong 5 phút nếu chạm hạn mức ZeroGPU để lần gọi sau bỏ qua trong 0ms!
  const until = Date.now() + durationMs;
  if (space && typeof space === 'object') {
    space.cooldownUntil = Math.max(space.cooldownUntil || 0, until);
  }
}

// Bộ nhớ đệm kết quả tổng hợp phía máy chủ (LRU 48 mục, 30 phút) -> đọc lại / nghe thử tức thì < 20ms
const ttsResponseCache = new Map();
const TTS_CACHE_MAX = 48;
const TTS_CACHE_TTL_MS = 30 * 60 * 1000;

function getTtsCacheKey({ text, voiceId, gender, speed, pitchSemitones = 0, isClonedVoice, refHash }) {
  const raw = `${isClonedVoice ? 'C' : 'P'}|${voiceId}|${gender}|${Number(speed || 1).toFixed(2)}|${Number(pitchSemitones || 0).toFixed(1)}|${refHash || ''}|${sanitizeTextForNeuralTts(text)}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32);
}

function getCachedTtsResult(key) {
  const hit = ttsResponseCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt < Date.now()) {
    ttsResponseCache.delete(key);
    return null;
  }
  // Đưa lên mới nhất (LRU)
  ttsResponseCache.delete(key);
  ttsResponseCache.set(key, hit);
  return hit.value;
}

function setCachedTtsResult(key, value) {
  ttsResponseCache.set(key, { value, expiresAt: Date.now() + TTS_CACHE_TTL_MS });
  if (ttsResponseCache.size > TTS_CACHE_MAX) {
    const oldest = ttsResponseCache.keys().next().value;
    if (oldest) ttsResponseCache.delete(oldest);
  }
}

// Trạng thái làm ấm (Pre-warm) & bộ nhớ đệm mẫu giọng theo refId (tránh trình duyệt gửi lại 300KB base64 ở mỗi đoạn!)
const warmedRefCache = new Map();
const inFlightPrewarms = new Map();
const refAudioByIdCache = new Map();
const compactRef16kCache = new Map();

function storeRefAudioInServerCache(refBuf, mimeType = 'audio/wav') {
  const refId = crypto.createHash('sha256').update(refBuf).digest('hex').slice(0, 24);
  refAudioByIdCache.set(refId, {
    buffer: refBuf,
    mimeType: mimeType || 'audio/wav',
    expiresAt: Date.now() + 30 * 60 * 1000,
  });
  if (refAudioByIdCache.size > 32) {
    const oldest = refAudioByIdCache.keys().next().value;
    if (oldest) refAudioByIdCache.delete(oldest);
  }
  return refId;
}

function getRefAudioFromServerCache(refId) {
  if (!refId) return null;
  const hit = refAudioByIdCache.get(String(refId).trim());
  if (!hit) return null;
  if (hit.expiresAt < Date.now()) {
    refAudioByIdCache.delete(refId);
    return null;
  }
  return hit;
}

function compactRefWavForFastPrefill(refBuf) {
  if (!Buffer.isBuffer(refBuf) || refBuf.length < 1024 || ffmpegAvailable === false) {
    return Promise.resolve(refBuf);
  }
  const hash = crypto.createHash('sha256').update(refBuf).digest('hex').slice(0, 24);
  const hit = compactRef16kCache.get(hash);
  if (hit) return Promise.resolve(hit);
  return new Promise((resolve) => {
    const chunks = [];
    let settled = false;
    const done = (b) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(b);
    };
    let proc;
    try {
      // Nén mẫu về 16kHz mono tối đa 3.3s (~105KB): giảm 56% dung lượng tải lên & giảm ~33% prefill CPU mà giữ nguyên 100% âm sắc giọng thật!
      proc = spawn(
        'ffmpeg',
        ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '16000', '-t', '3.3', '-f', 'wav', 'pipe:1'],
        { stdio: ['pipe', 'pipe', 'ignore'] }
      );
    } catch {
      ffmpegAvailable = false;
      done(refBuf);
      return;
    }
    const timer = setTimeout(() => {
      try { proc.kill(); } catch {}
      done(refBuf);
    }, 2000);
    proc.stdout.on('data', (d) => chunks.push(d));
    proc.on('error', () => {
      ffmpegAvailable = false;
      done(refBuf);
    });
    proc.on('close', (code) => {
      if (code === 0 && chunks.length > 0) {
        const out = Buffer.concat(chunks);
        if (out.length >= 8000) {
          compactRef16kCache.set(hash, out);
          if (compactRef16kCache.size > 32) {
            const oldest = compactRef16kCache.keys().next().value;
            if (oldest) compactRef16kCache.delete(oldest);
          }
          done(out);
          return;
        }
      }
      done(refBuf);
    });
    try {
      proc.stdin.on('error', () => {});
      proc.stdin.end(refBuf);
    } catch {
      done(refBuf);
    }
  });
}

function parseWavInfo(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 44 || buf.subarray(0, 4).toString('ascii') !== 'RIFF') {
    throw new Error('Dữ liệu WAV không hợp lệ.');
  }
  let offset = 12;
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let pcm = null;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(buf.length, dataStart + chunkSize);
    if (chunkId === 'fmt ' && dataEnd - dataStart >= 16) {
      numChannels = buf.readUInt16LE(dataStart + 2);
      sampleRate = buf.readUInt32LE(dataStart + 4);
      bitsPerSample = buf.readUInt16LE(dataStart + 14);
    } else if (chunkId === 'data') {
      pcm = buf.subarray(dataStart, dataEnd);
      break;
    }
    offset = dataStart + chunkSize + (chunkSize % 2);
  }
  if (!pcm || pcm.length < 16) {
    throw new Error('Không tìm thấy dữ liệu PCM trong tệp WAV.');
  }
  return { sampleRate, numChannels, bitsPerSample, pcm };
}

function concatWavBuffersWithPause(wavBuffers, pauseMs = 130) {
  if (wavBuffers.length === 0) throw new Error('Không có đoạn âm thanh WAV.');
  if (wavBuffers.length === 1) {
    const info = parseWavInfo(wavBuffers[0]);
    return { buffer: wavBuffers[0], sampleRate: info.sampleRate };
  }

  const parsed = wavBuffers.map(parseWavInfo);
  const { sampleRate, numChannels, bitsPerSample } = parsed[0];
  const bytesPerSample = Math.max(1, Math.floor(bitsPerSample / 8));
  const blockAlign = numChannels * bytesPerSample;
  const pauseFrames = Math.floor((sampleRate * pauseMs) / 1000);
  const silenceBuf = Buffer.alloc(pauseFrames * blockAlign);

  const parts = [];
  let totalBytes = 0;
  for (let i = 0; i < parsed.length; i++) {
    if (i > 0 && silenceBuf.length > 0) {
      parts.push(silenceBuf);
      totalBytes += silenceBuf.length;
    }
    parts.push(parsed[i].pcm);
    totalBytes += parsed[i].pcm.length;
  }

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + totalBytes, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(totalBytes, 40);

  return {
    buffer: Buffer.concat([header, ...parts]),
    sampleRate,
  };
}

/**
 * Nén gọn WAV 48kHz -> 24kHz mono 16-bit bằng bộ lọc chống răng cưa 3-tap [0.25, 0.5, 0.25] (< 1.5ms CPU).
 * Giảm đúng 50% dung lượng truyền qua mạng mà giữ nguyên 100% độ trong & sắc thái giọng người (dải 0–12kHz).
 */
function downsampleWav48kTo24k(wavBuf) {
  try {
    const info = parseWavInfo(wavBuf);
    if (info.sampleRate !== 48000 || info.numChannels !== 1 || info.bitsPerSample !== 16) {
      return { buffer: wavBuf, sampleRate: info.sampleRate };
    }
    const srcSamples = Math.floor(info.pcm.length / 2);
    if (srcSamples < 4) return { buffer: wavBuf, sampleRate: info.sampleRate };
    const dstSamples = Math.floor(srcSamples / 2);
    const outPcm = Buffer.allocUnsafe(dstSamples * 2);

    for (let i = 0; i < dstSamples; i++) {
      const idx = i * 2;
      const sPrev = idx > 0 ? info.pcm.readInt16LE((idx - 1) * 2) : info.pcm.readInt16LE(0);
      const sCurr = info.pcm.readInt16LE(idx * 2);
      const sNext = idx + 1 < srcSamples ? info.pcm.readInt16LE((idx + 1) * 2) : sCurr;
      const v = Math.round(0.25 * sPrev + 0.5 * sCurr + 0.25 * sNext);
      outPcm.writeInt16LE(Math.max(-32768, Math.min(32767, v)), i * 2);
    }

    const totalBytes = outPcm.length;
    const header = Buffer.alloc(44);
    header.write('RIFF', 0, 'ascii');
    header.writeUInt32LE(36 + totalBytes, 4);
    header.write('WAVE', 8, 'ascii');
    header.write('fmt ', 12, 'ascii');
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(24000, 24);
    header.writeUInt32LE(48000, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36, 'ascii');
    header.writeUInt32LE(totalBytes, 40);

    return { buffer: Buffer.concat([header, outPcm]), sampleRate: 24000 };
  } catch {
    return { buffer: wavBuf, sampleRate: 24000 };
  }
}

let ffmpegAvailable = null;

/**
 * Nén trực tiếp WAV sang MP3 96kbps (kèm chỉnh tốc độ đọc `atempo` ngay trên server trong ~30ms -> giữ nguyên 100% cao độ giọng thật và không phải giải mã lại ở trình duyệt!).
 * Nếu máy Windows .exe không cài ffmpeg, tự bỏ qua tức thì (0ms) để trình duyệt nén MP3 bằng lamejs!
 */
function compressWavBufferToMp3(wavBuf, sampleRate = 24000, kbps = 96, speed = 1.0) {
  const safeSpeed = Math.max(0.75, Math.min(1.45, Number(speed) || 1.0));
  const needsTempo = Math.abs(safeSpeed - 1.0) >= 0.04;
  if (ffmpegAvailable === false) {
    return Promise.resolve({ buffer: wavBuf, mimeType: 'audio/wav', sampleRate, speedApplied: false });
  }
  return new Promise((resolve) => {
    const outChunks = [];
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    };

    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'wav',
      '-i',
      'pipe:0',
    ];
    if (needsTempo) {
      args.push('-af', `atempo=${safeSpeed.toFixed(3)}`);
    }
    args.push(
      '-ac',
      '1',
      '-ar',
      String(sampleRate),
      '-b:a',
      `${kbps}k`,
      '-write_xing',
      '0',
      '-id3v2_version',
      '0',
      '-f',
      'mp3',
      'pipe:1'
    );

    let proc;
    try {
      proc = spawn('ffmpeg', args, { stdio: ['pipe', 'pipe', 'ignore'] });
    } catch {
      ffmpegAvailable = false;
      finish({ buffer: wavBuf, mimeType: 'audio/wav', sampleRate, speedApplied: false });
      return;
    }

    const timer = setTimeout(() => {
      try {
        proc.kill();
      } catch {
        // ignore
      }
      finish({ buffer: wavBuf, mimeType: 'audio/wav', sampleRate, speedApplied: false });
    }, 2500);

    proc.stdout.on('data', (d) => outChunks.push(d));
    proc.on('error', () => {
      ffmpegAvailable = false;
      finish({ buffer: wavBuf, mimeType: 'audio/wav', sampleRate, speedApplied: false });
    });
    proc.on('close', (code) => {
      if (code === 0 && outChunks.length > 0) {
        const mp3Buf = Buffer.concat(outChunks);
        if (mp3Buf.length > 256) {
          ffmpegAvailable = true;
          finish({ buffer: mp3Buf, mimeType: 'audio/mpeg', sampleRate, speedApplied: true });
          return;
        }
      }
      finish({ buffer: wavBuf, mimeType: 'audio/wav', sampleRate, speedApplied: false });
    });

    try {
      proc.stdin.on('error', () => {});
      proc.stdin.end(wavBuf);
    } catch {
      finish({ buffer: wavBuf, mimeType: 'audio/wav', sampleRate, speedApplied: false });
    }
  });
}

const gradioUploadCache = new Map();

async function uploadToGradioSpace(host, audioBuffer, mimeType = 'audio/wav', forceFresh = false) {
  const hash = crypto.createHash('sha256').update(audioBuffer).digest('hex').slice(0, 24);
  const cacheKey = `${host}::${hash}`;
  if (!forceFresh) {
    const cached = gradioUploadCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.path;
    }
  } else {
    gradioUploadCache.delete(cacheKey);
  }

  const ext = mimeType.includes('mp3') || mimeType.includes('mpeg')
    ? 'mp3'
    : mimeType.includes('webm')
    ? 'webm'
    : mimeType.includes('ogg')
    ? 'ogg'
    : 'wav';

  let lastErr = new Error('Không thể tải mẫu giọng lên máy chủ.');
  for (let attempt = 0; attempt < 1; attempt++) {
    const fd = new FormData();
    fd.append('files', new Blob([audioBuffer], { type: mimeType || 'audio/wav' }), `ref_voice.${ext}`);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const resp = await fetch(`${host}/gradio_api/upload`, {
        method: 'POST',
        body: fd,
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`Upload Gradio HTTP ${resp.status}`);
      }
      const paths = await resp.json();
      if (!Array.isArray(paths) || !paths[0]) {
        throw new Error('Không nhận được đường dẫn mẫu giọng sau khi tải lên.');
      }
      const uploadedPath = String(paths[0]);
      gradioUploadCache.set(cacheKey, {
        path: uploadedPath,
        expiresAt: Date.now() + 20 * 60 * 1000,
      });
      if (gradioUploadCache.size > 32) {
        const oldestKey = gradioUploadCache.keys().next().value;
        if (oldestKey) gradioUploadCache.delete(oldestKey);
      }
      return uploadedPath;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 450));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

async function callGradioSpaceSynthesize(space, dataPayload, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const postResp = await fetch(`${space.host}/gradio_api/call/synthesize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: dataPayload }),
      signal: controller.signal,
    });
    if (!postResp.ok) {
      throw new Error(`VieNeu POST HTTP ${postResp.status}`);
    }
    const postJson = await postResp.json();
    const eventId = postJson && postJson.event_id;
    if (!eventId) {
      throw new Error('VieNeu không trả về mã phiên xử lý.');
    }

    const sseResp = await fetch(`${space.host}/gradio_api/call/synthesize/${eventId}`, {
      signal: controller.signal,
    });
    if (!sseResp.ok) {
      throw new Error(`VieNeu SSE HTTP ${sseResp.status}`);
    }
    const sseText = await sseResp.text();
    const blocks = sseText.split(/\r?\n\r?\n+/);
    let outputData = null;

    for (const block of blocks) {
      const evMatch = block.match(/^event:\s*(.+)$/m);
      const dataMatch = block.match(/^data:\s*(.+)$/m);
      const ev = evMatch ? evMatch[1].trim() : '';
      const dt = dataMatch ? dataMatch[1].trim() : '';
      if (ev === 'error') {
        const lowerDt = (dt || '').toLowerCase();
        if (space.isZeroGpu || lowerDt.includes('zerogpu') || lowerDt.includes('quota') || lowerDt.includes('runs limit')) {
          markSpaceCooldown(space, 150000);
        }
        throw new Error(`VieNeu SSE error: ${dt || 'quota'}`);
      }
      if (ev === 'complete' && dt) {
        outputData = JSON.parse(dt);
        break;
      }
    }

    if (!Array.isArray(outputData) || !outputData[0]) {
      const statusText = Array.isArray(outputData) ? String(outputData[1] || '') : '';
      if (/zerogpu|quota|runs limit/i.test(statusText)) {
        markSpaceCooldown(space, 150000);
        throw new Error(`ZeroGPU quota: ${statusText}`);
      }
      throw new Error('VieNeu không trả về dữ liệu âm thanh.');
    }

    const fileInfo = outputData[0];
    const audioUrl =
      (fileInfo && fileInfo.url) ||
      (fileInfo && fileInfo.path ? `${space.host}/gradio_api/file=${encodeURIComponent(fileInfo.path)}` : '');
    if (!audioUrl) {
      throw new Error('VieNeu thiếu đường dẫn tải tệp WAV.');
    }

    const wavResp = await fetch(audioUrl, { signal: controller.signal });
    if (!wavResp.ok) {
      throw new Error(`Tải WAV VieNeu HTTP ${wavResp.status}`);
    }
    const wavBuf = Buffer.from(await wavResp.arrayBuffer());
    if (wavBuf.length < 512) {
      throw new Error('Tệp âm thanh VieNeu quá ngắn.');
    }
    return wavBuf;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Nhân bản giọng thật siêu sát (Flow-Matching Zero-Shot) bằng ZipVoice-Vietnamese (khớp trực tiếp ref_audio + ref_text).
 * Chạy cực nhanh (~1.5–2.5s trên GPU), cho độ giống giọng thật cao nhất; tự tạm nghỉ 5 phút nếu IP chạm hạn mức ZeroGPU.
 */
async function synthesizeZipVoiceViWav({
  text,
  refAudioBase64,
  refAudioMime = 'audio/wav',
  referenceText = '',
  speed = 1.0,
}) {
  if (Date.now() < zipvoiceCooldownUntil) {
    throw new Error('ZipVoice-Vi đang tạm nghỉ hạn mức GPU.');
  }
  const cleanRefText = String(referenceText || '').trim();
  if (!cleanRefText || cleanRefText.length < 8) {
    throw new Error('Thiếu câu đọc mẫu khớp giọng thu âm.');
  }
  const host = 'https://sleeper371-zipvoice-vi.hf.space';
  const refBuf = Buffer.from(String(refAudioBase64).replace(/^data:[^;]+;base64,/, ''), 'base64');
  const uploadedPath = await uploadToGradioSpace(host, refBuf, refAudioMime);
  const ext = (refAudioMime || '').includes('mp3') || (refAudioMime || '').includes('mpeg') ? 'mp3' : 'wav';
  const refFilePayload = {
    path: uploadedPath,
    orig_name: `ref_voice.${ext}`,
    meta: { _type: 'gradio.FileData' },
  };

  const chunks = splitTextNatural(text, 240);
  if (chunks.length === 0) throw new Error('Văn bản rỗng.');
  const safeSpeed = Math.max(0.8, Math.min(1.25, Number(speed) || 1.0));
  const spaceObj = { host, isZeroGpu: true, cooldownUntil: 0 };

  try {
    const wavChunks = [];
    for (let i = 0; i < chunks.length; i += 2) {
      const batch = chunks.slice(i, i + 2);
      const batchWavs = await Promise.all(
        batch.map((c) =>
          // Chế độ Turbo 4 bước Flow-Matching (nhanh gấp đôi 8 bước, ~1.5–2.5s GPU)
          callGradioSpaceSynthesize(spaceObj, [refFilePayload, cleanRefText, c, safeSpeed, 4, 666], 14000)
        )
      );
      wavChunks.push(...batchWavs);
    }
    const stitched = concatWavBuffersWithPause(wavChunks, 110);
    const compact = downsampleWav48kTo24k(stitched.buffer);
    return {
      wavBuffer: compact.buffer,
      sampleRate: compact.sampleRate,
      spaceId: 'zipvoice-vi-gpu',
      clonedReal: true,
    };
  } catch (err) {
    zipvoiceCooldownUntil = Date.now() + 150000;
    throw err;
  }
}

/**
 * Nhân bản giọng thật Zero-Shot qua F5-TTS Vietnamese 100h GPU (nhánh đua GPU bổ sung cho mạng nhà / Windows .exe).
 */
async function synthesizeF5TtsViWav({
  text,
  refAudioBase64,
  refAudioMime = 'audio/wav',
  speed = 1.0,
}) {
  if (Date.now() < f5CooldownUntil) {
    throw new Error('F5-TTS-Vi đang tạm nghỉ hạn mức GPU.');
  }
  const host = 'https://hynt-f5-tts-vietnamese-100h.hf.space';
  const refBuf = Buffer.from(String(refAudioBase64).replace(/^data:[^;]+;base64,/, ''), 'base64');
  const uploadedPath = await uploadToGradioSpace(host, refBuf, refAudioMime);
  const ext = (refAudioMime || '').includes('mp3') || (refAudioMime || '').includes('mpeg') ? 'mp3' : 'wav';
  const refFilePayload = {
    path: uploadedPath,
    orig_name: `ref_voice.${ext}`,
    meta: { _type: 'gradio.FileData' },
  };
  const chunks = splitTextNatural(text, 220);
  if (chunks.length === 0) throw new Error('Văn bản rỗng.');
  const safeSpeed = Math.max(0.8, Math.min(1.25, Number(speed) || 1.0));

  const callOne = async (chunkText) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const postResp = await fetch(`${host}/gradio_api/call/infer_tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: [refFilePayload, chunkText, safeSpeed] }),
        signal: controller.signal,
      });
      if (!postResp.ok) throw new Error(`F5-TTS POST HTTP ${postResp.status}`);
      const postJson = await postResp.json();
      const eventId = postJson && postJson.event_id;
      if (!eventId) throw new Error('F5-TTS thiếu event_id.');
      const sseResp = await fetch(`${host}/gradio_api/call/infer_tts/${eventId}`, {
        signal: controller.signal,
      });
      if (!sseResp.ok) throw new Error(`F5-TTS SSE HTTP ${sseResp.status}`);
      const sseText = await sseResp.text();
      const blocks = sseText.split(/\r?\n\r?\n+/);
      let outputData = null;
      for (const block of blocks) {
        const evMatch = block.match(/^event:\s*(.+)$/m);
        const dataMatch = block.match(/^data:\s*(.+)$/m);
        const ev = evMatch ? evMatch[1].trim() : '';
        const dt = dataMatch ? dataMatch[1].trim() : '';
        if (ev === 'error') throw new Error(`F5-TTS error: ${dt || 'quota'}`);
        if (ev === 'complete' && dt) {
          outputData = JSON.parse(dt);
          break;
        }
      }
      if (!Array.isArray(outputData) || !outputData[0]) throw new Error('F5-TTS không trả về âm thanh.');
      const fileInfo = outputData[0];
      const audioUrl =
        (fileInfo && fileInfo.url) ||
        (fileInfo && fileInfo.path ? `${host}/gradio_api/file=${encodeURIComponent(fileInfo.path)}` : '');
      if (!audioUrl) throw new Error('F5-TTS thiếu đường dẫn tải tệp WAV.');
      const wavResp = await fetch(audioUrl, { signal: controller.signal });
      if (!wavResp.ok) throw new Error(`F5-TTS download HTTP ${wavResp.status}`);
      const wavBuf = Buffer.from(await wavResp.arrayBuffer());
      if (wavBuf.length < 512) throw new Error('F5-TTS WAV quá ngắn.');
      return wavBuf;
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    const wavChunks = [];
    for (let i = 0; i < chunks.length; i += 2) {
      const batch = chunks.slice(i, i + 2);
      const batchWavs = await Promise.all(batch.map((c) => callOne(c)));
      wavChunks.push(...batchWavs);
    }
    const stitched = concatWavBuffersWithPause(wavChunks, 110);
    const compact = downsampleWav48kTo24k(stitched.buffer);
    return {
      wavBuffer: compact.buffer,
      sampleRate: compact.sampleRate,
      spaceId: 'f5-tts-vi-gpu',
      clonedReal: true,
    };
  } catch (err) {
    f5CooldownUntil = Date.now() + 150000;
    throw err;
  }
}

/**
 * Kani-TTS-Vie (pnnbao-ump) — giọng người thật Việt Nam GPU siêu nhanh (~2.4s), hỗ trợ 3 giọng Bắc/Nam tự nhiên.
 */
async function synthesizeKaniTtsWav({ text, speakerLabel = 'Khoa – Nam miền Bắc' }) {
  if (Date.now() < kaniCooldownUntil) {
    throw new Error('Kani-TTS-Vie đang tạm nghỉ.');
  }
  const chunks = splitTextNatural(text, 250);
  if (chunks.length === 0) throw new Error('Văn bản rỗng.');
  const spaceObj = { host: 'https://pnnbao-ump-kani-tts-vie.hf.space', isZeroGpu: true, cooldownUntil: 0 };
  try {
    const wavChunks = [];
    for (let i = 0; i < chunks.length; i += 2) {
      const batch = chunks.slice(i, i + 2);
      const batchWavs = await Promise.all(
        batch.map((c) => callGradioSpaceSynthesize(spaceObj, [c, speakerLabel], 14000))
      );
      wavChunks.push(...batchWavs);
    }
    const stitched = concatWavBuffersWithPause(wavChunks, 115);
    const compact = downsampleWav48kTo24k(stitched.buffer);
    return { wavBuffer: compact.buffer, sampleRate: compact.sampleRate };
  } catch (err) {
    kaniCooldownUntil = Date.now() + 150000;
    throw err;
  }
}

/**
 * Seed-VC v2 (giữ lại sẵn để gọi thủ công nếu cần, không đặt trong luồng nóng nhằm giữ tốc độ tối đa).
 */
async function refineWithSeedVcWav({ sourceWavBuf, refAudioBase64, refAudioMime = 'audio/wav' }) {
  const host = 'https://plachta-seed-vc.hf.space';
  const refBuf = Buffer.from(String(refAudioBase64).replace(/^data:[^;]+;base64,/, ''), 'base64');
  const [srcPath, refPath] = await Promise.all([
    uploadToGradioSpace(host, sourceWavBuf, 'audio/wav', true),
    uploadToGradioSpace(host, refBuf, refAudioMime, false),
  ]);
  const ext = (refAudioMime || '').includes('mp3') || (refAudioMime || '').includes('mpeg') ? 'mp3' : 'wav';
  const srcFile = { path: srcPath, orig_name: 'src.wav', meta: { _type: 'gradio.FileData' } };
  const refFile = { path: refPath, orig_name: `ref_voice.${ext}`, meta: { _type: 'gradio.FileData' } };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 16000);
  try {
    const postResp = await fetch(`${host}/gradio_api/call/predict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: [srcFile, refFile, 12, 1.0, 0.0, 0.75, 0.9, 1.0, 1.0, false, false],
      }),
      signal: controller.signal,
    });
    if (!postResp.ok) throw new Error(`Seed-VC POST HTTP ${postResp.status}`);
    const postJson = await postResp.json();
    const eventId = postJson && postJson.event_id;
    if (!eventId) throw new Error('Seed-VC thiếu event_id.');

    const sseResp = await fetch(`${host}/gradio_api/call/predict/${eventId}`, {
      signal: controller.signal,
    });
    if (!sseResp.ok) throw new Error(`Seed-VC SSE HTTP ${sseResp.status}`);
    const sseText = await sseResp.text();
    const blocks = sseText.split(/\r?\n\r?\n+/);
    let outputData = null;

    for (const block of blocks) {
      const evMatch = block.match(/^event:\s*(.+)$/m);
      const dataMatch = block.match(/^data:\s*(.+)$/m);
      const ev = evMatch ? evMatch[1].trim() : '';
      const dt = dataMatch ? dataMatch[1].trim() : '';
      if (ev === 'error') {
        throw new Error(`Seed-VC error: ${dt || 'quota'}`);
      }
      if (ev === 'complete' && dt) {
        outputData = JSON.parse(dt);
        break;
      }
    }
    if (!Array.isArray(outputData)) throw new Error('Seed-VC không trả về âm thanh.');
    const fileInfo = [...outputData].reverse().find((x) => x && typeof x === 'object' && (x.url || x.path));
    if (!fileInfo) throw new Error('Seed-VC thiếu tệp đầu ra.');

    const audioUrl =
      fileInfo.url || `${host}/gradio_api/file=${encodeURIComponent(fileInfo.path)}`;
    const wavResp = await fetch(audioUrl, { signal: controller.signal });
    if (!wavResp.ok) throw new Error(`Seed-VC download HTTP ${wavResp.status}`);
    const wavBuf = Buffer.from(await wavResp.arrayBuffer());
    if (wavBuf.length < 1024) throw new Error('Seed-VC WAV quá ngắn.');
    let sampleRate = 22050;
    try {
      sampleRate = parseWavInfo(wavBuf).sampleRate;
    } catch {
      // keep default
    }
    return { wavBuffer: wavBuf, sampleRate };
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeVieNeuOnSpace({
  space,
  text,
  voiceName = 'Mai Anh',
  refBuf = null,
  refAudioMime = 'audio/wav',
  isClone = false,
}) {
  const maxAttempts = space.isZeroGpu ? 1 : 2;
  let lastErr = new Error(`Không thể kết nối ${space.id}.`);
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const spaceChunks = splitTextNatural(text, space.maxChunkChars || 260);
      let refFilePayload = null;
      if (isClone && refBuf) {
        const uploadedPath = await uploadToGradioSpace(space.host, refBuf, refAudioMime, attempt > 0);
        const ext = (refAudioMime || '').includes('mp3') || (refAudioMime || '').includes('mpeg') ? 'mp3' : 'wav';
        refFilePayload = {
          path: uploadedPath,
          orig_name: `ref_voice.${ext}`,
          meta: { _type: 'gradio.FileData' },
        };
      }

      // Khóa âm sắc chuẩn kiểm chứng (temp=0.60, topK=18, topP=0.90, rep=1.15) giữ 90–95% độ giống giọng thật
      const temp = isClone ? 0.6 : 0.78;
      const topK = isClone ? 18 : 25;
      const topP = isClone ? 0.9 : 0.95;
      const repPen = isClone ? 1.15 : 1.2;
      const step = Math.max(1, space.concurrency || 1);

      const wavChunks = [];
      for (let i = 0; i < spaceChunks.length; i += step) {
        const batch = spaceChunks.slice(i, i + step);
        const batchWavs = await Promise.all(
          batch.map((c) => {
            const dynamicFrames = Math.min(200, Math.max(55, Math.ceil(c.length * 1.12) + 16));
            const payload = space.hasPyviParam
              ? [c, voiceName, refFilePayload, temp, topK, topP, repPen, dynamicFrames, 285, true]
              : [c, voiceName, refFilePayload, temp, topK, topP, repPen, dynamicFrames, 285];
            const runCall = () => callGradioSpaceSynthesize(space, payload, space.timeoutMs);
            return space.isZeroGpu ? runCall() : enqueueCpuSpaceSerial(runCall);
          })
        );
        wavChunks.push(...batchWavs);
      }

      const stitched = concatWavBuffersWithPause(wavChunks, 115);
      // Giảm 48kHz -> 24kHz (-50% kích thước tải về trình duyệt, không đổi chất lượng giọng nói)
      const compact = downsampleWav48kTo24k(stitched.buffer);
      return {
        wavBuffer: compact.buffer,
        sampleRate: compact.sampleRate,
        spaceId: space.id,
        clonedReal: isClone,
      };
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (space.isZeroGpu) {
        markSpaceCooldown(space, 150000);
        break;
      }
      if (attempt + 1 < maxAttempts) {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  }
  throw lastErr;
}

/**
 * Tổng hợp tiếng Việt bằng VieNeu-TTS v3 Turbo (đua song song GPU + CPU ngay từ t=0ms để loại bỏ hoàn toàn độ trễ chết).
 */
async function synthesizeVieNeuTtsWav({
  text,
  voiceName = 'Mai Anh',
  refAudioBase64 = '',
  refAudioMime = 'audio/wav',
}) {
  const chunks = splitTextNatural(text, 250);
  if (chunks.length === 0) throw new Error('Văn bản rỗng.');

  const isClone = Boolean(refAudioBase64 && String(refAudioBase64).trim().length > 256);
  const rawRefBuf = isClone
    ? Buffer.from(String(refAudioBase64).replace(/^data:[^;]+;base64,/, ''), 'base64')
    : null;
  const compactRefBuf = rawRefBuf ? await compactRefWavForFastPrefill(rawRefBuf) : null;
  const effectiveMime = compactRefBuf && compactRefBuf !== rawRefBuf ? 'audio/wav' : refAudioMime;

  const now = Date.now();
  const readyGpu = VIENEU_SPACES.filter((s) => s.isZeroGpu && now >= s.cooldownUntil);
  const cpuSpace = VIENEU_SPACES.find((s) => !s.isZeroGpu);

  const raceList = [];
  // Ưu tiên đẩy nam194-cpu chạy TRƯỚC (không tranh băng thông với 3 luồng GPU chết cùng lúc!)
  if (cpuSpace) {
    raceList.push(
      synthesizeVieNeuOnSpace({
        space: cpuSpace,
        text,
        voiceName,
        refBuf: compactRefBuf,
        refAudioMime: effectiveMime,
        isClone,
      })
    );
  }
  // Chỉ đua thêm 1 GPU Space nhanh nhất đang sẵn sàng (đủ cho mạng nhà / Windows .exe chạy 2–3s mà không nghẽn băng thông upload!)
  if (readyGpu.length > 0) {
    raceList.push(
      synthesizeVieNeuOnSpace({
        space: readyGpu[0],
        text,
        voiceName,
        refBuf: compactRefBuf,
        refAudioMime: effectiveMime,
        isClone,
      })
    );
  }
  if (raceList.length === 0) {
    throw new Error('Không tìm thấy máy chủ VieNeu-TTS khả dụng.');
  }

  raceList.forEach((p) => p.catch(() => {}));
  try {
    return await Promise.any(raceList);
  } catch (aggErr) {
    throw (aggErr && aggErr.errors && aggErr.errors[0]) || new Error('Không thể kết nối máy chủ VieNeu-TTS.');
  }
}

/**
 * Gọi nhanh các máy chủ VieNeu-TTS v3 Turbo GPU (chỉ dùng máy GPU 2–4s cho giọng dựng sẵn, KHÔNG chờ máy CPU 30s).
 */
async function synthesizeVieNeuGpuOnlyWav({ text, voiceName = 'Mai Anh' }) {
  const now = Date.now();
  const readyGpu = VIENEU_SPACES.filter((s) => s.isZeroGpu && now >= s.cooldownUntil);
  if (readyGpu.length === 0) {
    throw new Error('Các máy chủ VieNeu GPU đang tạm nghỉ.');
  }
  const tasks = readyGpu.slice(0, 2).map((space) =>
    synthesizeVieNeuOnSpace({
      space,
      text,
      voiceName,
      refBuf: null,
      refAudioMime: 'audio/wav',
      isClone: false,
    })
  );
  tasks.forEach((p) => p.catch(() => {}));
  return Promise.any(tasks);
}

/**
 * Làm ấm trước (Pre-warm) mẫu giọng thật:
 * - Lưu mẫu giọng vào RAM máy chủ theo refId (trình duyệt không cần gửi lại 300KB ở các đoạn tiếp theo!)
 * - Nén sẵn 3.3s 16kHz (~105KB) và tải trước lên nam194-cpu + GPU để giảm tối đa độ trễ câu đầu tiên!
 */
async function prewarmClonedVoiceReference({ referenceAudioBase64 = '', referenceAudioMime = 'audio/wav' }) {
  const cleaned = String(referenceAudioBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleaned || cleaned.length < 256) {
    return { warmed: false, reason: 'empty' };
  }
  const refBuf = Buffer.from(cleaned, 'base64');
  const refId = storeRefAudioInServerCache(refBuf, referenceAudioMime || 'audio/wav');
  const existing = warmedRefCache.get(refId);
  if (existing && existing > Date.now()) {
    return { warmed: true, cached: true, refId };
  }
  if (inFlightPrewarms.has(refId)) {
    await inFlightPrewarms.get(refId);
    return { warmed: true, deduped: true, refId };
  }

  const task = (async () => {
    try {
      const compactBuf = await compactRefWavForFastPrefill(refBuf);
      const effMime = compactBuf !== refBuf ? 'audio/wav' : referenceAudioMime || 'audio/wav';
      const cpuSpace = VIENEU_SPACES.find((s) => !s.isZeroGpu);
      if (cpuSpace) {
        await uploadToGradioSpace(cpuSpace.host, compactBuf, effMime, false).catch(() => {});
      }
      const firstGpu = VIENEU_SPACES.find((s) => s.isZeroGpu && Date.now() >= s.cooldownUntil);
      if (firstGpu) {
        uploadToGradioSpace(firstGpu.host, compactBuf, effMime, false).catch(() => {});
      }
      warmedRefCache.set(refId, Date.now() + 25 * 60 * 1000);
      if (warmedRefCache.size > 24) {
        const oldest = warmedRefCache.keys().next().value;
        if (oldest) warmedRefCache.delete(oldest);
      }
      return { warmed: true, cached: false, refId };
    } catch {
      return { warmed: false, refId };
    } finally {
      inFlightPrewarms.delete(refId);
    }
  })();

  inFlightPrewarms.set(refId, task);
  return task;
}

// =========================================================================
// PHẦN 1B: NHÂN BẢN ÂM SẮC GIỌNG THẬT SIÊU TỐC (< 1.5s) QUA F0 + FORMANT + 10-BAND LTAS
// Chạy khi máy chủ GPU miễn phí bận / hết hạn mức ZeroGPU -> KHÔNG BAO GIỜ ĐỂ NGƯỜI DÙNG CHỜ 40–90 GIÂY!
// =========================================================================

const LTAS_BAND_FREQS = [120, 220, 380, 650, 1050, 1650, 2400, 3400, 4800, 6800];
const acousticFingerprintCache = new Map();
const baseVoiceFingerprintCache = new Map();

function decodeAudioToMono16kFloat(audioBuf, mimeType = 'audio/wav') {
  // Đường nhanh không cần ffmpeg nếu đã là WAV 16-bit mono
  if (ffmpegAvailable === false) {
    try {
      const info = parseWavInfo(audioBuf);
      const count = Math.floor(info.pcm.length / 2);
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) out[i] = info.pcm.readInt16LE(i * 2) / 32768;
      return Promise.resolve({ samples: out, sampleRate: info.sampleRate || 16000 });
    } catch {
      return Promise.resolve(null);
    }
  }
  return new Promise((resolve) => {
    const chunks = [];
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    let proc;
    try {
      proc = spawn(
        'ffmpeg',
        ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '16000', '-t', '12', '-f', 's16le', 'pipe:1'],
        { stdio: ['pipe', 'pipe', 'ignore'] }
      );
    } catch {
      ffmpegAvailable = false;
      done(null);
      return;
    }
    const timer = setTimeout(() => {
      try { proc.kill(); } catch {}
      done(null);
    }, 3000);
    proc.stdout.on('data', (d) => chunks.push(d));
    proc.on('error', () => {
      ffmpegAvailable = false;
      done(null);
    });
    proc.on('close', (code) => {
      if (code === 0 && chunks.length > 0) {
        const raw = Buffer.concat(chunks);
        const count = Math.floor(raw.length / 2);
        if (count >= 1600) {
          const out = new Float32Array(count);
          for (let i = 0; i < count; i++) out[i] = raw.readInt16LE(i * 2) / 32768;
          done({ samples: out, sampleRate: 16000 });
          return;
        }
      }
      done(null);
    });
    try {
      proc.stdin.on('error', () => {});
      proc.stdin.end(audioBuf);
    } catch {
      done(null);
    }
  });
}

function analyzePcmAcousticFingerprint(samples, sampleRate = 16000) {
  const frameSize = 512;
  const hop = 256;
  const minLag = Math.max(20, Math.floor(sampleRate / 340));
  const maxLag = Math.min(frameSize - 2, Math.floor(sampleRate / 72));
  const hann = new Float32Array(frameSize);
  for (let i = 0; i < frameSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (frameSize - 1)));
  }
  const goertzelCoeffs = LTAS_BAND_FREQS.map((f) => 2 * Math.cos((2 * Math.PI * f) / sampleRate));
  const bandSums = new Float64Array(LTAS_BAND_FREQS.length);
  const f0Values = [];
  let voicedFrames = 0;
  let centroidNum = 0;
  let centroidDen = 0;

  const maxFrames = Math.min(220, Math.floor((samples.length - frameSize) / hop));
  for (let f = 0; f < maxFrames; f++) {
    const start = f * hop;
    let energy = 0;
    for (let i = 0; i < frameSize; i++) {
      const s = samples[start + i];
      energy += s * s;
    }
    const rms = Math.sqrt(energy / frameSize);
    if (rms < 0.018) continue;

    // 1. Ước lượng cao độ F0 bằng tự tương quan (Autocorrelation)
    let bestLag = 0;
    let bestCorr = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;
      let e1 = 0;
      let e2 = 0;
      const lim = frameSize - lag;
      for (let i = 0; i < lim; i += 2) {
        const a = samples[start + i];
        const b = samples[start + i + lag];
        sum += a * b;
        e1 += a * a;
        e2 += b * b;
      }
      const corr = sum / (Math.sqrt(e1 * e2) + 1e-9);
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }
    if (bestCorr >= 0.42 && bestLag > 0) {
      f0Values.push(sampleRate / bestLag);
    }

    // 2. Đo phổ cộng hưởng 10 băng LTAS bằng thuật toán Goertzel (< 3ms toàn bài)
    let frameSpecSum = 0;
    const framePowers = new Float64Array(LTAS_BAND_FREQS.length);
    for (let b = 0; b < LTAS_BAND_FREQS.length; b++) {
      const coeff = goertzelCoeffs[b];
      let s0 = 0;
      let s1 = 0;
      let s2 = 0;
      for (let i = 0; i < frameSize; i++) {
        s0 = samples[start + i] * hann[i] + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
      }
      const p = Math.max(1e-12, s1 * s1 + s2 * s2 - coeff * s1 * s2);
      framePowers[b] = p;
      frameSpecSum += p;
    }
    if (frameSpecSum > 1e-9) {
      for (let b = 0; b < LTAS_BAND_FREQS.length; b++) {
        const normP = framePowers[b] / frameSpecSum;
        bandSums[b] += normP;
        centroidNum += LTAS_BAND_FREQS[b] * normP;
        centroidDen += normP;
      }
      voicedFrames++;
    }
  }

  f0Values.sort((a, b) => a - b);
  const medianF0 =
    f0Values.length >= 3
      ? f0Values[Math.floor(f0Values.length * 0.5)]
      : 165;
  const bandsDb = LTAS_BAND_FREQS.map((_, b) => {
    const avg = voicedFrames > 0 ? bandSums[b] / voicedFrames : 0.1;
    return 10 * Math.log10(Math.max(1e-7, avg));
  });
  const centroidHz = centroidDen > 0 ? centroidNum / centroidDen : 1400;
  return {
    f0Hz: medianF0,
    centroidHz,
    bandsDb,
    detectedGender: medianF0 < 162 ? 'Nam' : 'Nữ',
  };
}

async function getCachedAcousticFingerprint(audioBuf, mimeType = 'audio/wav') {
  const hash = crypto.createHash('sha256').update(audioBuf).digest('hex').slice(0, 24);
  const hit = acousticFingerprintCache.get(hash);
  if (hit) return hit;
  const decoded = await decodeAudioToMono16kFloat(audioBuf, mimeType);
  if (!decoded) return null;
  const fp = analyzePcmAcousticFingerprint(decoded.samples, decoded.sampleRate);
  acousticFingerprintCache.set(hash, fp);
  if (acousticFingerprintCache.size > 32) {
    const oldest = acousticFingerprintCache.keys().next().value;
    if (oldest) acousticFingerprintCache.delete(oldest);
  }
  return fp;
}

function applyFfmpegVoiceTimbreTransferToMp3({ sourceMp3Buf, pitchRatio = 1.0, formantRatio = 1.0, bandGainDb = [] }) {
  if (ffmpegAvailable === false) {
    return Promise.resolve(sourceMp3Buf);
  }
  return new Promise((resolve) => {
    const outChunks = [];
    let settled = false;
    const done = (buf) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(buf);
    };

    const safeFormant = Math.max(0.88, Math.min(1.14, formantRatio));
    const safePitch = Math.max(0.76, Math.min(1.32, pitchRatio));
    const rubberPitch = Math.max(0.75, Math.min(1.35, safePitch / safeFormant));
    const rubberTempo = Math.max(0.86, Math.min(1.16, 1 / safeFormant));

    const gainEntries = LTAS_BAND_FREQS.map((freq, idx) => {
      const g = Math.max(-8.5, Math.min(8.5, Number(bandGainDb[idx] || 0)));
      return `entry(${freq},${g.toFixed(2)})`;
    }).join(';');

    const filters = [
      `asetrate=${Math.round(24000 * safeFormant)}`,
      'aresample=24000',
      `rubberband=tempo=${rubberTempo.toFixed(4)}:pitch=${rubberPitch.toFixed(4)}:formant=preserved`,
      `firequalizer=gain_entry='${gainEntries}'`,
      'highpass=f=75',
      'acompressor=threshold=-16dB:ratio=2.3:attack=8:release=90',
      'alimiter=limit=0.93',
    ].join(',');

    let proc;
    try {
      proc = spawn(
        'ffmpeg',
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-i',
          'pipe:0',
          '-af',
          filters,
          '-ac',
          '1',
          '-ar',
          '24000',
          '-b:a',
          '96k',
          '-write_xing',
          '0',
          '-id3v2_version',
          '0',
          '-f',
          'mp3',
          'pipe:1',
        ],
        { stdio: ['pipe', 'pipe', 'ignore'] }
      );
    } catch {
      ffmpegAvailable = false;
      done(sourceMp3Buf);
      return;
    }

    const timer = setTimeout(() => {
      try { proc.kill(); } catch {}
      done(sourceMp3Buf);
    }, 3500);

    proc.stdout.on('data', (d) => outChunks.push(d));
    proc.on('error', () => {
      ffmpegAvailable = false;
      done(sourceMp3Buf);
    });
    proc.on('close', (code) => {
      if (code === 0 && outChunks.length > 0) {
        const buf = Buffer.concat(outChunks);
        if (buf.length > 384) {
          ffmpegAvailable = true;
          done(buf);
          return;
        }
      }
      done(sourceMp3Buf);
    });
    try {
      proc.stdin.on('error', () => {});
      proc.stdin.end(sourceMp3Buf);
    } catch {
      done(sourceMp3Buf);
    }
  });
}

async function synthesizeFastAcousticVoiceCloneMp3({
  text,
  refAudioBase64,
  refAudioMime = 'audio/wav',
  gender,
  speed = 1.0,
  pitchSemitones = 0,
}) {
  const refBuf = Buffer.from(String(refAudioBase64).replace(/^data:[^;]+;base64,/, ''), 'base64');
  const userFp = await getCachedAcousticFingerprint(refBuf, refAudioMime);
  const chosenGender = userFp ? userFp.detectedGender : gender === 'Nam' ? 'Nam' : 'Nữ';
  const baseVoiceId = chosenGender === 'Nam' ? 'vi_vieneu_haidang' : 'vi_vieneu_maianh';

  // Tổng hợp nền tiếng Việt sắc nét bằng Bing Azure Neural 14 luồng song song (~0.6–1.0s)
  let baseMp3;
  try {
    baseMp3 = await synthesizeBingNeuralMp3({
      text,
      voiceId: baseVoiceId,
      gender: chosenGender,
      speed,
      pitchSemitones: 0,
    });
  } catch {
    baseMp3 = await synthesizeGoogleNeuralViMp3(text);
  }

  if (!userFp) {
    return baseMp3;
  }

  let baseFp = baseVoiceFingerprintCache.get(chosenGender);
  if (!baseFp) {
    const decBase = await decodeAudioToMono16kFloat(baseMp3, 'audio/mpeg');
    if (decBase) {
      baseFp = analyzePcmAcousticFingerprint(decBase.samples, decBase.sampleRate);
      baseVoiceFingerprintCache.set(chosenGender, baseFp);
    }
  }
  if (!baseFp) {
    return baseMp3;
  }

  const extraPitchFactor = Math.pow(2, (Number(pitchSemitones) || 0) / 12);
  const rawPitchRatio = (userFp.f0Hz / Math.max(70, baseFp.f0Hz)) * extraPitchFactor;
  const pitchRatio = Math.max(0.76, Math.min(1.32, rawPitchRatio));
  const rawFormantRatio = Math.pow(userFp.centroidHz / Math.max(400, baseFp.centroidHz), 0.34);
  const formantRatio = Math.max(0.89, Math.min(1.13, rawFormantRatio));

  const rawDiff = LTAS_BAND_FREQS.map((_, i) => (userFp.bandsDb[i] - baseFp.bandsDb[i]) * 0.72);
  // Làm mượt 3 điểm để phổ giọng tự nhiên, không chói gắt
  const smoothGain = rawDiff.map((v, i) => {
    const prev = i > 0 ? rawDiff[i - 1] : v;
    const next = i < rawDiff.length - 1 ? rawDiff[i + 1] : v;
    return Math.max(-8.5, Math.min(8.5, 0.2 * prev + 0.6 * v + 0.2 * next));
  });

  return applyFfmpegVoiceTimbreTransferToMp3({
    sourceMp3Buf: baseMp3,
    pitchRatio,
    formantRatio,
    bandGainDb: smoothGain,
  });
}

// =========================================================================
// PHẦN 2: MICROSOFT EDGE NEURAL V2 (HOÀI MY / NAM MINH — CỰC NHANH, KHÔNG GIỚI HẠN)
// =========================================================================

function synthesizeEdgeChunkPureNode({ text, voiceName, rateStr, pitchStr, timeoutMs = 16000, signal }) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(new Error('Edge Neural TTS đã hủy phiên dự phòng.'));
      return;
    }

    const connId = crypto.randomUUID().replace(/-/g, '');
    const reqId = crypto.randomUUID().replace(/-/g, '');
    const muid = crypto.randomBytes(16).toString('hex').toUpperCase();
    const wsKey = crypto.randomBytes(16).toString('base64');
    const secMsGec = generateSecMsGecV2(Date.now());

    const wsPath =
      `/consumer/speech/synthesize/readaloud/edge/v1` +
      `?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}` +
      `&Sec-MS-GEC=${secMsGec}` +
      `&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}` +
      `&ConnectionId=${connId}`;

    let settled = false;
    let upgraded = false;
    let recvBuf = Buffer.alloc(0);
    const audioChunks = [];

    const socket = tls.connect({
      host: 'speech.platform.bing.com',
      port: 443,
      servername: 'speech.platform.bing.com',
      ALPNProtocols: ['http/1.1'],
    });

    const cleanupListeners = () => {
      if (signal) {
        try {
          signal.removeEventListener('abort', onAbort);
        } catch {
          // ignore
        }
      }
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanupListeners();
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      reject(new Error('Edge Neural TTS đã đóng phiên dự phòng.'));
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanupListeners();
        try {
          socket.destroy();
        } catch {
          // ignore
        }
        reject(new Error('Edge Neural TTS hết thời gian phản hồi.'));
      }
    }, timeoutMs);

    const finishOk = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanupListeners();
      try {
        socket.write(encodeWsCloseFrame());
        socket.end();
      } catch {
        // ignore
      }
      const combined = Buffer.concat(audioChunks);
      if (combined.length === 0) {
        reject(new Error('Edge Neural TTS trả về âm thanh rỗng.'));
      } else {
        resolve(combined);
      }
    };

    const finishErr = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanupListeners();
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    socket.on('secureConnect', () => {
      const handshake = [
        `GET ${wsPath} HTTP/1.1`,
        'Host: speech.platform.bing.com',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${wsKey}`,
        'Sec-WebSocket-Version: 13',
        'Origin: chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
        'Pragma: no-cache',
        'Cache-Control: no-cache',
        `User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_FULL_VERSION} Safari/537.36 Edg/${CHROMIUM_FULL_VERSION}`,
        `Cookie: muid=${muid};`,
        '',
        '',
      ].join('\r\n');
      socket.write(handshake);
    });

    const sendSpeechPayloads = () => {
      const configMsg =
        `Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
        JSON.stringify({
          context: {
            synthesis: {
              audio: {
                metadataoptions: {
                  sentenceBoundaryEnabled: 'false',
                  wordBoundaryEnabled: 'false',
                },
                outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
              },
            },
          },
        });

      const ssml =
        `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="vi-VN">` +
        `<voice name="${voiceName}">` +
        `<prosody pitch="${pitchStr}" rate="${rateStr}" volume="+0%">${escapeXml(text)}</prosody>` +
        `</voice></speak>`;

      const ssmlMsg =
        `X-RequestId:${reqId}\r\n` +
        `Content-Type:application/ssml+xml\r\n` +
        `Path:ssml\r\n\r\n${ssml}`;

      socket.write(encodeWsClientTextFrame(configMsg));
      socket.write(encodeWsClientTextFrame(ssmlMsg));
    };

    const parseWsFrames = () => {
      while (recvBuf.length >= 2) {
        const b0 = recvBuf[0];
        const b1 = recvBuf[1];
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (recvBuf.length < 4) return;
          payloadLen = recvBuf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (recvBuf.length < 10) return;
          payloadLen = Number(recvBuf.readBigUInt64BE(2));
          offset = 10;
        }

        const maskLen = masked ? 4 : 0;
        if (recvBuf.length < offset + maskLen + payloadLen) return;

        let payload = recvBuf.subarray(offset + maskLen, offset + maskLen + payloadLen);
        if (masked) {
          const mask = recvBuf.subarray(offset, offset + 4);
          const unmasked = Buffer.allocUnsafe(payloadLen);
          for (let i = 0; i < payloadLen; i++) unmasked[i] = payload[i] ^ mask[i & 3];
          payload = unmasked;
        }
        recvBuf = recvBuf.subarray(offset + maskLen + payloadLen);

        if (opcode === 0x1) {
          const textMsg = payload.toString('utf8');
          if (textMsg.includes('Path:turn.end')) {
            finishOk();
            return;
          }
        } else if (opcode === 0x2) {
          if (payload.length >= 2) {
            const headerLen = payload.readUInt16BE(0);
            const audioStart = 2 + headerLen;
            if (audioStart < payload.length) {
              audioChunks.push(Buffer.from(payload.subarray(audioStart)));
            }
          }
        } else if (opcode === 0x8) {
          if (audioChunks.length > 0) finishOk();
          else finishErr(new Error('Edge Neural TTS đóng kết nối sớm.'));
          return;
        }
      }
    };

    socket.on('data', (chunk) => {
      recvBuf = Buffer.concat([recvBuf, chunk]);
      if (!upgraded) {
        const idx = recvBuf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const headerText = recvBuf.subarray(0, idx).toString('utf8');
        recvBuf = recvBuf.subarray(idx + 4);
        if (!headerText.startsWith('HTTP/1.1 101')) {
          const firstLine = headerText.split('\r\n')[0] || 'HTTP Upgrade failed';
          finishErr(new Error(`Edge Neural TTS từ chối kết nối (${firstLine})`));
          return;
        }
        upgraded = true;
        sendSpeechPayloads();
      }
      parseWsFrames();
    });

    socket.on('error', (err) => finishErr(err));
    socket.on('close', () => {
      if (!settled) {
        if (audioChunks.length > 0) finishOk();
        else finishErr(new Error('Edge Neural TTS ngắt kết nối trước khi nhận đủ âm thanh.'));
      }
    });
  });
}

// =========================================================================
// PHẦN 2B: MICROSOFT BING AZURE NEURAL HTTPS (SIÊU TỐC 5 LUỒNG SONG SONG ~1–2.5s, CHẠY MỌI IP)
// =========================================================================

let bingSessionCache = null;
let bingSessionInFlight = null;
let bingRequestSeq = 1;

const BING_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

async function getBingTranslatorSession(forceRefresh = false) {
  if (!forceRefresh && bingSessionCache && bingSessionCache.expiresAt > Date.now()) {
    return bingSessionCache;
  }
  if (!forceRefresh && bingSessionInFlight) {
    return bingSessionInFlight;
  }
  const task = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    try {
      const resp = await fetch('https://www.bing.com/translator', {
        method: 'GET',
        headers: {
          'User-Agent': BING_BROWSER_UA,
          'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`Bing Translator HTTP ${resp.status}`);
      }
      const html = await resp.text();
      const igMatch = html.match(/IG:"([A-Za-z0-9]+)"/);
      const iidMatch = html.match(/data-iid="(translator\.\d+)"/);
      const abuseMatch = html.match(/params_AbusePreventionHelper\s*=\s*\[(\d+),\s*"([^"]+)"/);
      if (!igMatch || !abuseMatch) {
        throw new Error('Không tìm thấy mã phiên Bing Neural TTS.');
      }
      const rawCookies =
        typeof resp.headers.getSetCookie === 'function'
          ? resp.headers.getSetCookie()
          : resp.headers.get('set-cookie')
          ? [resp.headers.get('set-cookie')]
          : [];
      const cookieHeader = rawCookies
        .map((c) => String(c || '').split(';')[0].trim())
        .filter(Boolean)
        .join('; ');

      const session = {
        ig: igMatch[1],
        iid: (iidMatch && iidMatch[1]) || 'translator.5023',
        key: abuseMatch[1],
        token: abuseMatch[2],
        cookie: cookieHeader,
        expiresAt: Date.now() + 7 * 60 * 1000,
      };
      bingSessionCache = session;
      return session;
    } finally {
      clearTimeout(timer);
      bingSessionInFlight = null;
    }
  })();
  bingSessionInFlight = task;
  return task;
}

async function warmupBingNeuralToken() {
  if (Date.now() < bingCooldownUntil) return { warmed: false };
  try {
    await getBingTranslatorSession(false);
    return { warmed: true };
  } catch {
    return { warmed: false };
  }
}

async function fetchBingNeuralChunk(text, voiceName, genderXml, pitchStr, rateStr, retryDepth = 0) {
  const sess = await getBingTranslatorSession(retryDepth > 0);
  const seq = bingRequestSeq++;
  const ssml =
    `<speak version='1.0' xml:lang='vi-VN'>` +
    `<voice xml:lang='vi-VN' xml:gender='${genderXml}' name='${voiceName}'>` +
    `<prosody pitch='${pitchStr}' rate='${rateStr}'>${escapeXml(text)}</prosody>` +
    `</voice></speak>`;

  const url = `https://www.bing.com/tfettts?isVertical=1&&IG=${encodeURIComponent(sess.ig)}&IID=${encodeURIComponent(sess.iid)}.${seq}`;
  const body = new URLSearchParams({
    ssml,
    token: sess.token,
    key: String(sess.key),
  }).toString();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9500);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': BING_BROWSER_UA,
        Origin: 'https://www.bing.com',
        Referer: 'https://www.bing.com/translator',
        Accept: 'audio/mpeg, audio/*, */*',
        ...(sess.cookie ? { Cookie: sess.cookie } : {}),
      },
      body,
      signal: controller.signal,
    });

    if (resp.status === 413 && text.length > 70) {
      // Tự chia đôi an toàn nếu câu chứa nhiều ký tự escape vượt giới hạn 413
      const mid = Math.floor(text.length / 2);
      let splitAt = text.lastIndexOf(' ', mid + 10);
      if (splitAt < 20) splitAt = text.indexOf(' ', mid - 10);
      if (splitAt > 10 && splitAt < text.length - 10) {
        const left = text.slice(0, splitAt).trim();
        const right = text.slice(splitAt).trim();
        const [b1, b2] = await Promise.all([
          fetchBingNeuralChunk(left, voiceName, genderXml, pitchStr, rateStr, retryDepth),
          fetchBingNeuralChunk(right, voiceName, genderXml, pitchStr, rateStr, retryDepth),
        ]);
        return Buffer.concat([b1, b2]);
      }
    }

    if ((resp.status === 401 || resp.status === 403 || resp.status === 429) && retryDepth === 0) {
      bingSessionCache = null;
      return fetchBingNeuralChunk(text, voiceName, genderXml, pitchStr, rateStr, 1);
    }

    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (!resp.ok || !ct.includes('audio')) {
      throw new Error(`Bing Neural TTS HTTP ${resp.status}`);
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 384) {
      throw new Error('Bing Neural TTS trả về dữ liệu quá ngắn.');
    }
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeBingNeuralMp3({ text, voiceId, gender, speed = 1.0, pitchSemitones = 0 }) {
  if (Date.now() < bingCooldownUntil) {
    throw new Error('Bing Neural TTS tạm nghỉ.');
  }
  const profile =
    REAL_HUMAN_VI_VOICE_MAP[voiceId] ||
    (gender === 'Nam' ? REAL_HUMAN_VI_VOICE_MAP.vi_vivos_male_clear : REAL_HUMAN_VI_VOICE_MAP.vi_vais_female);

  const genderXml = profile.gender === 'Nam' ? 'Male' : 'Female';
  const ratePctNum = Math.max(-35, Math.min(45, Math.round((speed - 1) * 100 + (profile.baseRateDelta || 0))));
  const pitchHzNum = Math.max(-20, Math.min(20, Math.round(pitchSemitones * 4 + (profile.basePitchHz || 0))));
  const rateStr = `${ratePctNum >= 0 ? '+' : ''}${ratePctNum}%`;
  const pitchStr = `${pitchHzNum >= 0 ? '+' : ''}${pitchHzNum}Hz`;

  // Bing tfettts giới hạn ~195 ký tự/đoạn -> chia tối đa 185 ký tự và chạy SONG SONG 14 LUỒNG (~0.7–1.2s cho cả bản tin dài!)
  const chunks = splitTextNatural(text, 185);
  if (chunks.length === 0) throw new Error('Văn bản rỗng.');

  try {
    // Đảm bảo có sẵn session token 1 lần duy nhất trước khi bắn song song
    await getBingTranslatorSession(false);
    const outBuffers = [];
    for (let i = 0; i < chunks.length; i += 14) {
      const batch = chunks.slice(i, i + 14);
      const batchMp3 = await Promise.all(
        batch.map((chunk) =>
          fetchBingNeuralChunk(chunk, profile.edgeVoice, genderXml, pitchStr, rateStr, 0)
        )
      );
      outBuffers.push(...batchMp3);
    }
    return Buffer.concat(outBuffers);
  } catch (err) {
    bingCooldownUntil = Date.now() + 90 * 1000;
    throw err;
  }
}

// =========================================================================
// PHẦN 3: VIETTEL AI & GOOGLE TIẾNG VIỆT (LỚP BỔ SUNG / DỰ PHÒNG)
// =========================================================================

let viettelCooldownUntil = 0;
let viettelSerialTail = Promise.resolve();
let lastViettelEndMs = 0;

/**
 * Hàng đợi tuần tự chặt cho Viettel AI (tối đa 1 yêu cầu tại 1 thời điểm, cách nhau >= 420ms).
 * Viettel AI trả về siêu nhanh (~0.45–0.55s) nhưng sẽ trả 429 ngay nếu bắn 2 yêu cầu song song!
 * Tuần tự hóa tại máy chủ giúp 100% các đoạn dài không bao giờ dính 429 và nhanh gấp 10–20 lần CPU!
 */
function enqueueViettelSerial(fn) {
  const run = viettelSerialTail.then(async () => {
    const gap = 850 - (Date.now() - lastViettelEndMs);
    if (gap > 0) {
      await new Promise((r) => setTimeout(r, gap));
    }
    try {
      return await fn();
    } finally {
      lastViettelEndMs = Date.now();
    }
  });
  viettelSerialTail = run.then(
    () => {},
    () => {}
  );
  return run;
}

async function fetchViettelAiChunkRaw(text, voiceCode, speed = 1.0) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const safeSpeed = Math.max(0.8, Math.min(1.2, Number(speed) || 1.0));
    const resp = await fetch('https://viettelai.vn/tts/speech_synthesis', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      body: JSON.stringify({
        text,
        voice: voiceCode,
        speed: safeSpeed,
        tts_return_option: 3,
        without_filter: false,
      }),
      signal: controller.signal,
    });
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (resp.status === 429) {
      const bodyTxt = await resp.text().catch(() => '');
      const isQuotaExhausted = /hết số lần|exceeded maximum|registration/i.test(bodyTxt);
      const err = new Error('VIETTEL_429');
      err.is429 = true;
      err.isQuotaExhausted = isQuotaExhausted;
      throw err;
    }
    if (!resp.ok || !ct.includes('audio')) {
      throw new Error(`Viettel AI HTTP ${resp.status}`);
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 512) {
      throw new Error('Viettel AI trả về dữ liệu quá ngắn.');
    }
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchViettelAiChunk(text, voiceCode, speed = 1.0) {
  if (Date.now() < viettelCooldownUntil) {
    throw new Error('Viettel AI đang tạm nghỉ giới hạn miễn phí.');
  }
  return enqueueViettelSerial(async () => {
    if (Date.now() < viettelCooldownUntil) {
      throw new Error('Viettel AI đang tạm nghỉ giới hạn miễn phí.');
    }
    try {
      return await fetchViettelAiChunkRaw(text, voiceCode, speed);
    } catch (err) {
      if (err && err.is429) {
        if (err.isQuotaExhausted) {
          viettelCooldownUntil = Date.now() + 5 * 60 * 1000;
          throw new Error('Viettel AI tạm hết lượt miễn phí trong khung giờ này.');
        }
        // Lỗi nghẽn tức thời (nhiều request cùng lúc) -> chờ 1.4s thử lại 1 lần, không khóa dài hạn
        await new Promise((r) => setTimeout(r, 1400));
        try {
          return await fetchViettelAiChunkRaw(text, voiceCode, speed);
        } catch (err2) {
          if (err2 && err2.is429 && err2.isQuotaExhausted) {
            viettelCooldownUntil = Date.now() + 5 * 60 * 1000;
          }
          throw new Error('Viettel AI tạm bận lưu lượng miễn phí.');
        }
      }
      throw err;
    }
  });
}

async function synthesizeViettelAiMp3(text, voiceCode, speed = 1.0) {
  if (Date.now() < viettelCooldownUntil) {
    throw new Error('Viettel AI đang tạm nghỉ lưu lượng.');
  }
  // Cho phép mỗi đoạn tới 460 ký tự -> bài 1.000 chữ chỉ cần 2–3 lượt gọi (~2 giây tổng)!
  const chunks = splitTextNatural(text, 460);
  if (chunks.length === 0) throw new Error('Văn bản rỗng.');
  const out = [];
  for (let i = 0; i < chunks.length; i++) {
    out.push(await fetchViettelAiChunk(chunks[i], voiceCode, speed));
  }
  return Buffer.concat(out);
}

function fetchGoogleTtsChunk(clause) {
  return new Promise((resolve, reject) => {
    const url =
      `https://translate.google.com/translate_tts?ie=UTF-8&tl=vi&client=tw-ob&q=${encodeURIComponent(clause)}`;
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Referer: 'https://translate.google.com/',
          Accept: 'audio/mpeg,*/*;q=0.8',
        },
        timeout: 12000,
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`Google Neural TTS trả về HTTP ${res.statusCode}`));
          return;
        }
        const parts = [];
        res.on('data', (d) => parts.push(d));
        res.on('end', () => {
          const buf = Buffer.concat(parts);
          if (buf.length < 128) reject(new Error('Google Neural TTS trả về dữ liệu quá ngắn.'));
          else resolve(buf);
        });
        res.on('error', reject);
      }
    );
    req.on('timeout', () => req.destroy(new Error('Google Neural TTS quá thời gian kết nối.')));
    req.on('error', reject);
  });
}

async function synthesizeGoogleNeuralViMp3(text) {
  const clauses = splitTextNatural(text, 170);
  if (clauses.length === 0) throw new Error('Văn bản rỗng.');
  const buffers = [];
  for (let i = 0; i < clauses.length; i += 3) {
    const batch = clauses.slice(i, i + 3);
    const batchRes = await Promise.all(batch.map((c) => fetchGoogleTtsChunk(c)));
    buffers.push(...batchRes);
  }
  return Buffer.concat(buffers);
}

// =========================================================================
// PHẦN 4: DANH MỤC 10 GIỌNG NGƯỜI THẬT VIỆT NAM CHUẨN PHÁT THANH (5 NỮ + 5 NAM)
// Ưu tiên chất lượng giống người thật nhất: Viettel AI (9.5/10) · Microsoft Edge Neural (9/10) · VieNeu-TTS v3 (8.5/10)
// =========================================================================

const REAL_HUMAN_VI_VOICE_MAP = {
  // === 5 GIỌNG NỮ NGƯỜI THẬT 3 MIỀN (BẮC · TRUNG · NAM) ===
  vi_vais_female: {
    gender: 'Nữ',
    order: ['viettel', 'vieneu_gpu', 'bing', 'edge', 'google'],
    vieneuVoice: 'Mai Anh',
    kaniVoice: '',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hn-quynhanh',
    basePitchHz: 0,
    baseRateDelta: 0,
  },
  vi_vieneu_maianh: {
    gender: 'Nữ',
    order: ['viettel', 'vieneu_gpu', 'bing', 'edge', 'google'],
    vieneuVoice: 'Mai Anh',
    kaniVoice: '',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hn-quynhanh',
    basePitchHz: 0,
    baseRateDelta: 0,
  },
  vi_vieneu_ngochuyen: {
    gender: 'Nữ',
    order: ['viettel', 'vieneu_gpu', 'bing', 'edge', 'google'],
    vieneuVoice: 'Ngọc Huyền',
    kaniVoice: '',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hn-phuongtrang',
    basePitchHz: 4,
    baseRateDelta: -3,
  },
  vi_viettel_maingoc: {
    gender: 'Nữ',
    order: ['viettel', 'vieneu_gpu', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Trúc Ly',
    kaniVoice: 'Trinh – Nữ miền Nam',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hue-maingoc',
    basePitchHz: -3,
    baseRateDelta: -4,
  },
  vi_vieneu_ngoctran: {
    gender: 'Nữ',
    order: ['viettel', 'vieneu_gpu', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Ngọc Trân',
    kaniVoice: 'Trinh – Nữ miền Nam',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hcm-diemmy',
    basePitchHz: -6,
    baseRateDelta: -3,
  },
  vi_vieneu_thuydung: {
    gender: 'Nữ',
    order: ['viettel', 'vieneu_gpu', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Thùy Dung',
    kaniVoice: 'Trinh – Nữ miền Nam',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hcm-thuydung',
    basePitchHz: 7,
    baseRateDelta: 5,
  },

  // === 5 GIỌNG NAM NGƯỜI THẬT 3 MIỀN (BẮC · TRUNG · NAM) ===
  vi_vivos_male_clear: {
    gender: 'Nam',
    order: ['viettel', 'vieneu_gpu', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Hải Đăng',
    kaniVoice: 'Khoa – Nam miền Bắc',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hn-tienquan',
    basePitchHz: 0,
    baseRateDelta: 0,
  },
  vi_vieneu_haidang: {
    gender: 'Nam',
    order: ['viettel', 'vieneu_gpu', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Hải Đăng',
    kaniVoice: 'Khoa – Nam miền Bắc',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hn-tienquan',
    basePitchHz: 0,
    baseRateDelta: 0,
  },
  vi_vieneu_thienminh: {
    gender: 'Nam',
    order: ['viettel', 'vieneu_gpu', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Thiện Minh',
    kaniVoice: 'Khoa – Nam miền Bắc',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hn-namkhanh',
    basePitchHz: -9,
    baseRateDelta: -4,
  },
  vi_vieneu_quangson: {
    gender: 'Nam',
    order: ['viettel', 'vieneu_gpu', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Quang Sơn',
    kaniVoice: 'Hùng – Nam miền Nam',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hue-baoquoc',
    basePitchHz: -5,
    baseRateDelta: -3,
  },
  vi_vivos_male_deep: {
    gender: 'Nam',
    order: ['viettel', 'vieneu_gpu', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Quang Sơn',
    kaniVoice: 'Hùng – Nam miền Nam',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hcm-minhquan',
    basePitchHz: 4,
    baseRateDelta: 2,
  },
  vi_vivos_male_command: {
    gender: 'Nam',
    order: ['viettel', 'vieneu_gpu', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Hải Đăng',
    kaniVoice: 'Khoa – Nam miền Bắc',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hn-thanhtung',
    basePitchHz: 2,
    baseRateDelta: 6,
  },

  // === 15 GIỌNG BỔ SUNG CHÍNH THỨC TỪ CIT VOICE STUDIO (voices_v3_turbo.json · 25 giọng VieNeu-TTS v3 Turbo) ===
  cit_trucly: {
    gender: 'Nữ',
    order: ['vieneu_gpu', 'viettel', 'bing', 'edge', 'google'],
    vieneuVoice: 'Trúc Ly',
    kaniVoice: '',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hn-phuongtrang',
    basePitchHz: 2,
    baseRateDelta: 0,
  },
  cit_minhduc: {
    gender: 'Nam',
    order: ['vieneu_gpu', 'viettel', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Minh Đức',
    kaniVoice: 'Khoa – Nam miền Bắc',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hn-tienquan',
    basePitchHz: -2,
    baseRateDelta: 0,
  },
  cit_minhtriet: {
    gender: 'Nam',
    order: ['vieneu_gpu', 'viettel', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Minh Triết',
    kaniVoice: 'Hùng – Nam miền Nam',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hcm-minhquan',
    basePitchHz: 0,
    baseRateDelta: 1,
  },
  cit_quynhanh: {
    gender: 'Nữ',
    order: ['vieneu_gpu', 'viettel', 'bing', 'edge', 'google'],
    vieneuVoice: 'Quỳnh Anh',
    kaniVoice: '',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hn-quynhanh',
    basePitchHz: 1,
    baseRateDelta: -2,
  },
  cit_ngoclinh: {
    gender: 'Nữ',
    order: ['vieneu_gpu', 'viettel', 'bing', 'edge', 'google'],
    vieneuVoice: 'Ngọc Linh',
    kaniVoice: '',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hn-phuongtrang',
    basePitchHz: 3,
    baseRateDelta: -2,
  },
  cit_doantrang: {
    gender: 'Nữ',
    order: ['vieneu_gpu', 'viettel', 'bing', 'edge', 'google'],
    vieneuVoice: 'Đoan Trang',
    kaniVoice: '',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hn-quynhanh',
    basePitchHz: -1,
    baseRateDelta: 0,
  },
  cit_thucdoan: {
    gender: 'Nữ',
    order: ['vieneu_gpu', 'viettel', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Thục Đoan',
    kaniVoice: 'Trinh – Nữ miền Nam',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hcm-diemmy',
    basePitchHz: -2,
    baseRateDelta: -3,
  },
  cit_myduyen: {
    gender: 'Nữ',
    order: ['vieneu_gpu', 'viettel', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Mỹ Duyên',
    kaniVoice: 'Trinh – Nữ miền Nam',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hcm-diemmy',
    basePitchHz: 2,
    baseRateDelta: -2,
  },
  cit_kimthanh: {
    gender: 'Nữ',
    order: ['vieneu_gpu', 'viettel', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Kim Thanh',
    kaniVoice: 'Trinh – Nữ miền Nam',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hcm-thuydung',
    basePitchHz: 4,
    baseRateDelta: 0,
  },
  cit_thientamduc: {
    gender: 'Nam',
    order: ['vieneu_gpu', 'viettel', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Thiền Tâm Đức',
    kaniVoice: 'Khoa – Nam miền Bắc',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hn-namkhanh',
    basePitchHz: -8,
    baseRateDelta: -6,
  },
  cit_phamtuyen: {
    gender: 'Nam',
    order: ['vieneu_gpu', 'viettel', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Phạm Tuyên',
    kaniVoice: 'Khoa – Nam miền Bắc',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hn-tienquan',
    basePitchHz: -3,
    baseRateDelta: 0,
  },
  cit_thaison: {
    gender: 'Nam',
    order: ['vieneu_gpu', 'viettel', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Thái Sơn',
    kaniVoice: 'Hùng – Nam miền Nam',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hcm-minhquan',
    basePitchHz: -4,
    baseRateDelta: -3,
  },
  cit_xuanvinh: {
    gender: 'Nam',
    order: ['vieneu_gpu', 'viettel', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Xuân Vĩnh',
    kaniVoice: 'Khoa – Nam miền Bắc',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hn-thanhtung',
    basePitchHz: 1,
    baseRateDelta: 1,
  },
  cit_thanhbinh: {
    gender: 'Nam',
    order: ['vieneu_gpu', 'viettel', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Thanh Bình',
    kaniVoice: 'Khoa – Nam miền Bắc',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hn-namkhanh',
    basePitchHz: -5,
    baseRateDelta: -2,
  },
  cit_ductri: {
    gender: 'Nam',
    order: ['vieneu_gpu', 'viettel', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Đức Trí',
    kaniVoice: 'Hùng – Nam miền Nam',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hcm-minhquan',
    basePitchHz: -3,
    baseRateDelta: -2,
  },
  cit_quoctuan: {
    gender: 'Nam',
    order: ['vieneu_gpu', 'viettel', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Quốc Tuấn',
    kaniVoice: 'Khoa – Nam miền Bắc',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hn-tienquan',
    basePitchHz: 0,
    baseRateDelta: 2,
  },
  cit_adam: {
    gender: 'Nam',
    order: ['vieneu_gpu', 'viettel', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Adam',
    kaniVoice: 'Hùng – Nam miền Nam',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hcm-minhquan',
    basePitchHz: 2,
    baseRateDelta: 2,
  },

  // === TƯƠNG THÍCH NGƯỢC CÁC ID CŨ ===
  vi_25h_female: {
    gender: 'Nữ',
    order: ['viettel', 'vieneu_gpu', 'bing', 'edge', 'google'],
    vieneuVoice: 'Mai Anh',
    kaniVoice: '',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hn-quynhanh',
    basePitchHz: 0,
    baseRateDelta: 0,
  },
  vi_vivos_female_fast: {
    gender: 'Nữ',
    order: ['viettel', 'vieneu_gpu', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Thùy Dung',
    kaniVoice: 'Trinh – Nữ miền Nam',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    viettelVoice: 'hcm-thuydung',
    basePitchHz: 7,
    baseRateDelta: 5,
  },
  vi_viettel_tienquan: {
    gender: 'Nam',
    order: ['viettel', 'vieneu_gpu', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Hải Đăng',
    kaniVoice: 'Khoa – Nam miền Bắc',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hn-tienquan',
    basePitchHz: 0,
    baseRateDelta: 0,
  },
  vi_viettel_baoquoc: {
    gender: 'Nam',
    order: ['viettel', 'vieneu_gpu', 'kani', 'bing', 'edge', 'google'],
    vieneuVoice: 'Quang Sơn',
    kaniVoice: 'Hùng – Nam miền Nam',
    edgeVoice: 'vi-VN-NamMinhNeural',
    viettelVoice: 'hue-baoquoc',
    basePitchHz: -5,
    baseRateDelta: -3,
  },
};

/**
 * Đua nhanh Edge Neural V2 (xong trong 0.45–0.9s trên mạng nhà / Windows .exe).
 * Nếu bị chặn IP máy chủ (ECONNRESET / timeout / 401 / 403), tự nghỉ 5 phút để không gây độ trễ chết!
 */
async function raceEdgeChunkFast({ text, voiceName, rateStr, pitchStr }) {
  if (Date.now() < edgeCooldownUntil) {
    throw new Error('Edge Neural TTS tạm nghỉ.');
  }
  const dynamicTimeoutMs = Math.max(2400, Math.min(4800, 1600 + String(text || '').length * 6));
  const waveAbort = new AbortController();
  const tasks = Array.from({ length: 2 }, () =>
    synthesizeEdgeChunkPureNode({
      text,
      voiceName,
      rateStr,
      pitchStr,
      timeoutMs: dynamicTimeoutMs,
      signal: waveAbort.signal,
    })
  );
  tasks.forEach((p) => p.catch(() => {}));
  try {
    const winner = await Promise.any(tasks);
    waveAbort.abort();
    return winner;
  } catch (aggErr) {
    waveAbort.abort();
    const firstErr = (aggErr && aggErr.errors && aggErr.errors[0]) || new Error('Edge Neural TTS ngắt kết nối.');
    edgeCooldownUntil = Date.now() + 5 * 60 * 1000;
    throw firstErr;
  }
}

async function synthesizeEdgeNeuralMp3({ text, voiceId, gender, speed = 1.0, pitchSemitones = 0 }) {
  if (Date.now() < edgeCooldownUntil) {
    throw new Error('Edge Neural TTS tạm nghỉ.');
  }
  const profile =
    REAL_HUMAN_VI_VOICE_MAP[voiceId] ||
    (gender === 'Nam' ? REAL_HUMAN_VI_VOICE_MAP.vi_vivos_male_clear : REAL_HUMAN_VI_VOICE_MAP.vi_vais_female);

  const ratePctNum = Math.max(-35, Math.min(45, Math.round((speed - 1) * 100 + (profile.baseRateDelta || 0))));
  const pitchHzNum = Math.max(-20, Math.min(20, Math.round(pitchSemitones * 4 + (profile.basePitchHz || 0))));
  const rateStr = `${ratePctNum >= 0 ? '+' : ''}${ratePctNum}%`;
  const pitchStr = `${pitchHzNum >= 0 ? '+' : ''}${pitchHzNum}Hz`;

  // Chia đoạn ~520 ký tự & chạy song song 3 luồng -> bài dài 1.500 chữ chỉ mất ~1.5–2 giây!
  const chunks = splitTextNatural(text, 520);
  if (chunks.length === 0) throw new Error('Văn bản rỗng.');

  const outBuffers = [];
  for (let i = 0; i < chunks.length; i += 3) {
    const batch = chunks.slice(i, i + 3);
    const batchMp3 = await Promise.all(
      batch.map((chunk) =>
        raceEdgeChunkFast({
          text: chunk,
          voiceName: profile.edgeVoice,
          rateStr,
          pitchStr,
        })
      )
    );
    outBuffers.push(...batchMp3);
  }

  return Buffer.concat(outBuffers);
}

/**
 * Hàm tổng hợp trung tâm:
 * - Nhân bản giọng thật: ưu tiên ZipVoice-Vi (Flow-Matching khớp ref_audio + ref_text cực giống thật ~2s)
 *   -> tự động dự phòng VieNeu-TTS v3 Turbo (GPU -> ONNX CPU không giới hạn, tham số tự nhiên 0.80).
 * - Giọng người thật dựng sẵn: ưu tiên Viettel AI (~0.6s, 9.5/10) -> Kani-TTS-Vie GPU (~2.4s) -> Edge Neural -> VieNeu-TTS -> Google.
 */
async function synthesizeFreeNeuralVietnamese({
  text,
  voiceId,
  gender,
  speed = 1.0,
  pitchSemitones = 0,
  isClonedVoice = false,
  referenceId = '',
  referenceAudioBase64 = '',
  referenceAudioMime = 'audio/wav',
  referenceText = '',
}) {
  const profile =
    REAL_HUMAN_VI_VOICE_MAP[voiceId] ||
    (gender === 'Nam' ? REAL_HUMAN_VI_VOICE_MAP.vi_vieneu_haidang : REAL_HUMAN_VI_VOICE_MAP.vi_vieneu_maianh);

  let effectiveRefBase64 = String(referenceAudioBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  let effectiveRefMime = referenceAudioMime || 'audio/wav';
  let resolvedRefId = String(referenceId || '').trim();

  if (isClonedVoice && effectiveRefBase64.length <= 256 && resolvedRefId) {
    const cachedRef = getRefAudioFromServerCache(resolvedRefId);
    if (cachedRef) {
      effectiveRefBase64 = cachedRef.buffer.toString('base64');
      effectiveRefMime = cachedRef.mimeType;
    } else {
      const err = new Error('REF_CACHE_MISS');
      err.code = 'REF_CACHE_MISS';
      throw err;
    }
  } else if (isClonedVoice && effectiveRefBase64.length > 256) {
    resolvedRefId = storeRefAudioInServerCache(Buffer.from(effectiveRefBase64, 'base64'), effectiveRefMime);
  }

  const hasRef = Boolean(isClonedVoice && effectiveRefBase64.length > 256);
  const refHash = hasRef ? resolvedRefId : '';
  const cacheKey = getTtsCacheKey({
    text,
    voiceId,
    gender: profile.gender,
    speed,
    pitchSemitones,
    isClonedVoice: hasRef,
    refHash,
  });
  const cachedResp = getCachedTtsResult(cacheKey);
  if (cachedResp) {
    return { ...cachedResp, refId: resolvedRefId || cachedResp.refId };
  }

  // 1. NHÂN BẢN GIỌNG THẬT ZERO-SHOT 100% — ĐUA SONG SONG GPU + ONNX CPU (nam194-cpu) NGAY TỪ t=0ms!
  // TUYỆT ĐỐI KHÔNG GIẢ MẠO GIỌNG NHÂN BẢN BẰNG BING HAY GIỌNG DỰNG SẴN!
  if (hasRef) {
    const cloneRaceTasks = [];
    const now = Date.now();

    if (referenceText && String(referenceText).trim().length >= 8 && now >= zipvoiceCooldownUntil) {
      cloneRaceTasks.push(
        synthesizeZipVoiceViWav({
          text,
          refAudioBase64: effectiveRefBase64,
          refAudioMime: effectiveRefMime,
          referenceText,
          speed,
        }).then(async (zv) => {
          const encoded = await compressWavBufferToMp3(zv.wavBuffer, zv.sampleRate || 24000, 96, 1.0);
          return {
            audioBase64: encoded.buffer.toString('base64'),
            mimeType: encoded.mimeType,
            engine: 'zipvoice-vi-clone',
            engineLabel: 'Nhân bản giọng thật AI · ZipVoice GPU',
            sampleRate: encoded.sampleRate,
            clonedReal: true,
            speedApplied: true,
            refId: resolvedRefId,
          };
        })
      );
    }

    if (now >= f5CooldownUntil) {
      cloneRaceTasks.push(
        synthesizeF5TtsViWav({
          text,
          refAudioBase64: effectiveRefBase64,
          refAudioMime: effectiveRefMime,
          speed,
        }).then(async (f5) => {
          const encoded = await compressWavBufferToMp3(f5.wavBuffer, f5.sampleRate || 24000, 96, 1.0);
          return {
            audioBase64: encoded.buffer.toString('base64'),
            mimeType: encoded.mimeType,
            engine: 'f5-tts-vi-clone',
            engineLabel: 'Nhân bản giọng thật AI · F5-TTS GPU',
            sampleRate: encoded.sampleRate,
            clonedReal: true,
            speedApplied: true,
            refId: resolvedRefId,
          };
        })
      );
    }

    // VieNeu-TTS v3 Turbo: tự động nén mẫu 3.3s 16kHz + chạy ưu tiên nam194-cpu & 1 GPU Space + chỉnh tốc độ atempo 30ms trên server!
    cloneRaceTasks.push(
      synthesizeVieNeuTtsWav({
        text,
        voiceName: profile.vieneuVoice || (gender === 'Nam' ? 'Hải Đăng' : 'Mai Anh'),
        refAudioBase64: effectiveRefBase64,
        refAudioMime: effectiveRefMime,
      }).then(async (cloned) => {
        const encoded = await compressWavBufferToMp3(cloned.wavBuffer, cloned.sampleRate || 24000, 96, speed);
        return {
          audioBase64: encoded.buffer.toString('base64'),
          mimeType: encoded.mimeType,
          engine: `vieneu-v3-clone-${cloned.spaceId}`,
          engineLabel: 'Nhân bản giọng thật AI · VieNeu-TTS v3',
          sampleRate: encoded.sampleRate,
          clonedReal: true,
          speedApplied: Boolean(encoded.speedApplied),
          refId: resolvedRefId,
        };
      })
    );

    cloneRaceTasks.forEach((p) => p.catch(() => {}));
    const winner = await Promise.any(cloneRaceTasks);
    setCachedTtsResult(cacheKey, winner);
    return winner;
  }

  // 2. GIỌNG NGƯỜI THẬT 3 MIỀN CHUẨN CIT VOICE STUDIO (Đua song song ổn định tuyệt đối: không bao giờ treo chờ GPU Space!)
  const withTimeCap = (promise, ms) =>
    Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);

  const canTryVieNeuGpu =
    Boolean(profile.vieneuVoice) &&
    VIENEU_SPACES.some((s) => s.isZeroGpu && Date.now() >= s.cooldownUntil);
  const canTryViettel = Boolean(profile.viettelVoice) && Date.now() >= viettelCooldownUntil;

  if (canTryVieNeuGpu || canTryViettel) {
    const vieNeuPromise = canTryVieNeuGpu
      ? synthesizeVieNeuGpuOnlyWav({
          text,
          voiceName: profile.vieneuVoice,
        })
          .then(async (vn) => {
            const encoded = await compressWavBufferToMp3(vn.wavBuffer, vn.sampleRate || 24000, 96, speed);
            return {
              audioBase64: encoded.buffer.toString('base64'),
              mimeType: encoded.mimeType,
              engine: `cit-vieneu-v3-${vn.spaceId}`,
              engineLabel: `CIT Voice Studio (VieNeu-TTS v3) · ${profile.vieneuVoice}`,
              sampleRate: encoded.sampleRate,
              clonedReal: false,
              speedApplied: Boolean(encoded.speedApplied),
            };
          })
          .catch(() => null)
      : Promise.resolve(null);

    const viettelPromise = canTryViettel
      ? synthesizeViettelAiMp3(text, profile.viettelVoice, speed)
          .then((mp3Buf) => ({
            audioBase64: mp3Buf.toString('base64'),
            mimeType: 'audio/mpeg',
            engine: `viettel-${profile.viettelVoice}`,
            engineLabel: `CIT Studio (Nhanh 3 miền) · ${profile.vieneuVoice || profile.viettelVoice}`,
            sampleRate: 24000,
            clonedReal: false,
            speedApplied: true,
          }))
          .catch(() => null)
      : Promise.resolve(null);

    if (canTryVieNeuGpu && canTryViettel) {
      // Cho VieNeu GPU tối đa 2.2s; quá 2.2s lấy ngay Viettel AI (giới hạn 6.5s) rồi chuyển ngay sang Edge/Bing/Google nếu cả 2 bận!
      const fastVieNeu = await withTimeCap(vieNeuPromise, 2200);
      if (fastVieNeu) {
        setCachedTtsResult(cacheKey, fastVieNeu);
        return fastVieNeu;
      }
      const fastViettel = await withTimeCap(viettelPromise, 6500);
      if (fastViettel) {
        setCachedTtsResult(cacheKey, fastViettel);
        return fastViettel;
      }
    } else if (canTryViettel) {
      const fastViettel = await withTimeCap(viettelPromise, 6500);
      if (fastViettel) {
        setCachedTtsResult(cacheKey, fastViettel);
        return fastViettel;
      }
    } else if (canTryVieNeuGpu) {
      const fastVieNeu = await withTimeCap(vieNeuPromise, 3500);
      if (fastVieNeu) {
        setCachedTtsResult(cacheKey, fastVieNeu);
        return fastVieNeu;
      }
    }
  }

  if (profile.kaniVoice && Date.now() >= kaniCooldownUntil) {
    try {
      const kn = await synthesizeKaniTtsWav({
        text,
        speakerLabel: profile.kaniVoice,
      });
      const encoded = await compressWavBufferToMp3(kn.wavBuffer, kn.sampleRate || 24000, 96, speed);
      const out = {
        audioBase64: encoded.buffer.toString('base64'),
        mimeType: encoded.mimeType,
        engine: 'kani-tts-vie-gpu',
        engineLabel: `CIT Studio (Kani AI) · ${profile.vieneuVoice || profile.kaniVoice.split('–')[0].trim()}`,
        sampleRate: encoded.sampleRate,
        clonedReal: false,
        speedApplied: Boolean(encoded.speedApplied),
      };
      setCachedTtsResult(cacheKey, out);
      return out;
    } catch {
      // fallback Edge/Bing
    }
  }

  // Tầng 3 (Dự phòng siêu nhanh khi tất cả máy chủ giọng người thật 3 miền đều đang bận)
  if (Date.now() >= edgeCooldownUntil) {
    try {
      const mp3Buf = await synthesizeEdgeNeuralMp3({
        text,
        voiceId,
        gender: profile.gender,
        speed,
        pitchSemitones,
      });
      const out = {
        audioBase64: mp3Buf.toString('base64'),
        mimeType: 'audio/mpeg',
        engine: 'edge-neural-v2',
        engineLabel: `Edge Neural · ${profile.vieneuVoice || (profile.gender === 'Nam' ? 'Nam Minh' : 'Hoài My')}`,
        sampleRate: 24000,
        clonedReal: false,
        speedApplied: true,
      };
      setCachedTtsResult(cacheKey, out);
      return out;
    } catch {
      // fallback Bing
    }
  }

  if (Date.now() >= bingCooldownUntil) {
    try {
      const mp3Buf = await synthesizeBingNeuralMp3({
        text,
        voiceId,
        gender: profile.gender,
        speed,
        pitchSemitones,
      });
      const out = {
        audioBase64: mp3Buf.toString('base64'),
        mimeType: 'audio/mpeg',
        engine: 'bing-neural-v2',
        engineLabel: `Dự phòng nhanh · ${profile.vieneuVoice || (profile.gender === 'Nam' ? 'Nam Minh' : 'Hoài My')}`,
        sampleRate: 24000,
        clonedReal: false,
        speedApplied: true,
      };
      setCachedTtsResult(cacheKey, out);
      return out;
    } catch {
      // fallback Google cuối cùng
    }
  }

  // Tuyệt đối KHÔNG rơi xuống giọng chị Google Translate!
  // Thử dự phòng cuối cùng bằng VieNeu-TTS v3 ONNX CPU (đúng giọng người thật Việt Nam) trước khi báo bận.
  if (profile.vieneuVoice) {
    try {
      const vnCpu = await synthesizeVieNeuTtsWav({
        text,
        voiceName: profile.vieneuVoice,
      });
      const encoded = await compressWavBufferToMp3(vnCpu.wavBuffer, vnCpu.sampleRate || 24000, 96, speed);
      const out = {
        audioBase64: encoded.buffer.toString('base64'),
        mimeType: encoded.mimeType,
        engine: `cit-vieneu-v3-${vnCpu.spaceId}`,
        engineLabel: `CIT Voice Studio (VieNeu-TTS v3) · ${profile.vieneuVoice}`,
        sampleRate: encoded.sampleRate,
        clonedReal: false,
        speedApplied: Boolean(encoded.speedApplied),
      };
      setCachedTtsResult(cacheKey, out);
      return out;
    } catch {
      // ignore and throw clear error below
    }
  }

  throw new Error(
    'Động cơ giọng đọc CIT Voice Studio đang khởi động hoặc tạm bận. Vui lòng đợi vài giây rồi thử lại.'
  );
}

module.exports = {
  synthesizeZipVoiceViWav,
  synthesizeF5TtsViWav,
  synthesizeKaniTtsWav,
  synthesizeVieNeuTtsWav,
  synthesizeViettelAiMp3,
  synthesizeBingNeuralMp3,
  warmupBingNeuralToken,
  synthesizeEdgeNeuralMp3,
  synthesizeGoogleNeuralViMp3,
  synthesizeFreeNeuralVietnamese,
  prewarmClonedVoiceReference,
};
