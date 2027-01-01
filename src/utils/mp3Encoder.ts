import { Mp3Encoder } from '@breezystack/lamejs';

function float32ToInt16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

/**
 * Nén PCM Mono (Float32Array) sang MP3 chuẩn phát thanh (nhẹ hơn WAV 75–85%, chạy 100% cục bộ không cần ffmpeg).
 */
export function encodeMonoMp3(pcm: Float32Array, sampleRate: number, kbps = 96): Blob {
  const validSr = sampleRate >= 8000 && sampleRate <= 48000 ? sampleRate : 24000;
  const encoder = new Mp3Encoder(1, validSr, kbps);
  const samples = float32ToInt16(pcm);
  const blockSize = 1152;
  const mp3Parts: BlobPart[] = [];

  for (let i = 0; i < samples.length; i += blockSize) {
    const chunk = samples.subarray(i, Math.min(samples.length, i + blockSize));
    const encoded = encoder.encodeBuffer(chunk);
    if (encoded.length > 0) {
      mp3Parts.push(new Uint8Array(encoded));
    }
  }
  const flush = encoder.flush();
  if (flush.length > 0) {
    mp3Parts.push(new Uint8Array(flush));
  }

  return new Blob(mp3Parts, { type: 'audio/mpeg' });
}

/**
 * Nén AudioBuffer (Mono hoặc Stereo từ Phòng thu) sang MP3 nhẹ (mặc định 128kbps).
 */
export function encodeAudioBufferToMp3(buffer: AudioBuffer, kbps = 128): Blob {
  const numChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const sampleRate = buffer.sampleRate >= 8000 && buffer.sampleRate <= 48000 ? buffer.sampleRate : 44100;
  const encoder = new Mp3Encoder(numChannels, sampleRate, kbps);
  const left = float32ToInt16(buffer.getChannelData(0));
  const right = numChannels > 1 ? float32ToInt16(buffer.getChannelData(1)) : null;
  const blockSize = 1152;
  const mp3Parts: BlobPart[] = [];

  for (let i = 0; i < left.length; i += blockSize) {
    const end = Math.min(left.length, i + blockSize);
    const lChunk = left.subarray(i, end);
    const encoded = right
      ? encoder.encodeBuffer(lChunk, right.subarray(i, end))
      : encoder.encodeBuffer(lChunk);
    if (encoded.length > 0) {
      mp3Parts.push(new Uint8Array(encoded));
    }
  }
  const flush = encoder.flush();
  if (flush.length > 0) {
    mp3Parts.push(new Uint8Array(flush));
  }

  return new Blob(mp3Parts, { type: 'audio/mpeg' });
}

/**
 * Chuyển trực tiếp mảng byte WAV (16-bit PCM) sang MP3 trên trình duyệt (dùng trên Windows .exe khi máy không có ffmpeg).
 */
export function convertPcmWavBytesToMp3Bytes(wavBytes: Uint8Array, kbps = 96): Uint8Array | null {
  if (wavBytes.byteLength < 44) return null;
  const dv = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const riff = String.fromCharCode(wavBytes[0], wavBytes[1], wavBytes[2], wavBytes[3]);
  if (riff !== 'RIFF') return null;

  let offset = 12;
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let pcmStart = -1;
  let pcmLen = 0;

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
      pcmStart = dataStart;
      pcmLen = dataEnd - dataStart;
      break;
    }
    offset = dataStart + sz + (sz % 2);
  }

  if (pcmStart < 0 || pcmLen < 32 || bitsPerSample !== 16 || numChannels !== 1) return null;

  const sampleCount = Math.floor(pcmLen / 2);
  const samples = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    samples[i] = dv.getInt16(pcmStart + i * 2, true);
  }

  const encoder = new Mp3Encoder(1, sampleRate, kbps);
  const blockSize = 1152;
  const parts: Uint8Array[] = [];
  let totalLen = 0;

  for (let i = 0; i < sampleCount; i += blockSize) {
    const encoded = encoder.encodeBuffer(samples.subarray(i, Math.min(sampleCount, i + blockSize)));
    if (encoded.length > 0) {
      const copy = new Uint8Array(encoded);
      parts.push(copy);
      totalLen += copy.byteLength;
    }
  }
  const flush = encoder.flush();
  if (flush.length > 0) {
    const copy = new Uint8Array(flush);
    parts.push(copy);
    totalLen += copy.byteLength;
  }

  if (totalLen === 0) return null;
  const merged = new Uint8Array(totalLen);
  let cursor = 0;
  for (const p of parts) {
    merged.set(p, cursor);
    cursor += p.byteLength;
  }
  return merged;
}

/**
 * Loại bỏ phần đầu ID3v2, thẻ đuôi ID3v1 và khung đầu Xing/Info (nếu có) trên từng đoạn MP3
 * để khi ghép nhiều đoạn lại thành 1 tệp MP3 duy nhất, thời lượng & phát lại mượt 100% trên mọi trình phát!
 */
export function stripMp3ContainerMetadata(bytes: Uint8Array): Uint8Array {
  let start = 0;
  let end = bytes.byteLength;

  // 1. Bỏ thẻ đầu ID3v2 ("ID3")
  if (
    end - start >= 10 &&
    bytes[start] === 0x49 &&
    bytes[start + 1] === 0x44 &&
    bytes[start + 2] === 0x33
  ) {
    const id3Size =
      ((bytes[start + 6] & 0x7f) << 21) |
      ((bytes[start + 7] & 0x7f) << 14) |
      ((bytes[start + 8] & 0x7f) << 7) |
      (bytes[start + 9] & 0x7f);
    const hasFooter = (bytes[start + 5] & 0x10) !== 0;
    const nextStart = start + 10 + id3Size + (hasFooter ? 10 : 0);
    if (nextStart < end) start = nextStart;
  }

  // 2. Bỏ thẻ đuôi ID3v1 ("TAG", 128 byte cuối)
  if (
    end - start > 128 &&
    bytes[end - 128] === 0x54 &&
    bytes[end - 127] === 0x41 &&
    bytes[end - 126] === 0x47
  ) {
    end -= 128;
  }

  // 3. Căn về sync frame MP3 đầu tiên (0xFF 0xE0+) và bỏ khung Xing/Info nếu tồn tại
  while (start + 4 < end) {
    if (bytes[start] === 0xff && (bytes[start + 1] & 0xe0) === 0xe0) {
      break;
    }
    start++;
  }

  if (end - start >= 48) {
    // Tìm chữ ký "Xing" hoặc "Info" trong 48 byte đầu của khung 1 (chỉ chứa metadata độ dài 1 đoạn)
    const probeEnd = Math.min(end - 4, start + 48);
    let hasXing = false;
    for (let i = start + 4; i <= probeEnd; i++) {
      const isXing =
        bytes[i] === 0x58 && bytes[i + 1] === 0x69 && bytes[i + 2] === 0x6e && bytes[i + 3] === 0x67;
      const isInfo =
        bytes[i] === 0x49 && bytes[i + 1] === 0x6e && bytes[i + 2] === 0x66 && bytes[i + 3] === 0x6f;
      if (isXing || isInfo) {
        hasXing = true;
        break;
      }
    }
    if (hasXing) {
      // Nhảy tới sync frame tiếp theo
      let nextFrame = start + 4;
      while (nextFrame + 4 < end) {
        if (bytes[nextFrame] === 0xff && (bytes[nextFrame + 1] & 0xe0) === 0xe0) {
          start = nextFrame;
          break;
        }
        nextFrame++;
      }
    }
  }

  return start < end ? bytes.subarray(start, end) : bytes;
}

export function concatMp3ChunksClean(chunks: Uint8Array[]): Uint8Array {
  const cleaned = chunks.map(stripMp3ContainerMetadata);
  let totalLen = 0;
  for (const c of cleaned) totalLen += c.byteLength;
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of cleaned) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}
