import { AudioTrackConfig, BgmPresetId, StudioSlot, TrackKey } from '../types';

function encodeWavFromAudioBuffer(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataByteLength = length * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataByteLength, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const clamped = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể chuyển dữ liệu WAV.'));
    reader.readAsDataURL(blob);
  });
}

async function decodeUrlToBuffer(ctx: BaseAudioContext, url: string): Promise<AudioBuffer> {
  const resp = await fetch(url);
  const arr = await resp.arrayBuffer();
  return await ctx.decodeAudioData(arr);
}

export function computeBufferPeaks(buffer: AudioBuffer, samples = 48): number[] {
  const chData = buffer.getChannelData(0);
  if (!chData || chData.length === 0) return Array(samples).fill(0.15);
  const step = Math.max(1, Math.floor(chData.length / samples));
  const raw: number[] = [];
  let maxPeak = 0.001;
  for (let i = 0; i < samples; i++) {
    const start = i * step;
    const end = Math.min(chData.length, start + step);
    let peak = 0;
    for (let j = start; j < end; j += Math.max(1, Math.floor((end - start) / 24))) {
      const v = Math.abs(chData[j]);
      if (v > peak) peak = v;
    }
    raw.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }
  return raw.map((v) => Math.max(0.12, Math.min(1, v / maxPeak)));
}

export async function extractWaveformPeaks(
  url: string,
  samples = 48
): Promise<{ durationSec: number; peaks: number[] }> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const buf = await decodeUrlToBuffer(ctx, url);
    return {
      durationSec: buf.duration,
      peaks: computeBufferPeaks(buf, samples),
    };
  } finally {
    ctx.close().catch(() => {});
  }
}

export function getDefaultChimePeaks(kind: 'opening' | 'closing', samples = 36): number[] {
  const profile =
    kind === 'opening'
      ? [0.38, 0.52, 0.44, 0.68, 0.56, 0.78, 0.65, 0.92, 0.84, 0.98, 0.76, 0.55, 0.34]
      : [0.85, 0.72, 0.68, 0.58, 0.62, 0.48, 0.42, 0.55, 0.44, 0.32, 0.25, 0.18, 0.14];
  return Array.from({ length: samples }, (_, i) => {
    const pos = (i / (samples - 1)) * (profile.length - 1);
    const idx = Math.floor(pos);
    const next = Math.min(profile.length - 1, idx + 1);
    const frac = pos - idx;
    return profile[idx] * (1 - frac) + profile[next] * frac;
  });
}

export function getBgmPreviewPeaks(preset: BgmPresetId, samples = 64): number[] {
  if (preset === 'none') return Array(samples).fill(0.08);
  return Array.from({ length: samples }, (_, i) => {
    const t = i / samples;
    const wave =
      preset === 'march'
        ? 0.45 + 0.32 * Math.abs(Math.sin(t * Math.PI * 10))
        : 0.38 + 0.24 * Math.sin(t * Math.PI * 6) ** 2 + 0.12 * Math.cos(t * Math.PI * 14);
    return Math.max(0.15, Math.min(0.92, wave));
  });
}

/**
 * Tinh chỉnh tốc độ đọc và cao độ (semitones) trên dữ liệu WAV thật để tải về đúng như khi nghe.
 */
export async function processSpeechWav(
  dataUrl: string,
  speed: number,
  pitchSemitones: number
): Promise<{ dataUrl: string; durationSec: number }> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const probeCtx = new AudioCtx();
  try {
    const decoded = await decodeUrlToBuffer(probeCtx, dataUrl);
    const playbackFactor = Math.max(0.6, Math.min(1.6, speed * Math.pow(2, pitchSemitones / 24)));
    if (Math.abs(playbackFactor - 1.0) < 0.015) {
      return { dataUrl, durationSec: decoded.duration };
    }
    const targetSamples = Math.max(1, Math.ceil((decoded.length / playbackFactor) * (44100 / decoded.sampleRate)));
    const offline = new OfflineAudioContext(decoded.numberOfChannels, targetSamples, 44100);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.playbackRate.value = playbackFactor;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    const wavBlob = encodeWavFromAudioBuffer(rendered);
    const outUrl = await blobToDataUrl(wavBlob);
    return { dataUrl: outUrl, durationSec: rendered.duration };
  } finally {
    probeCtx.close().catch(() => {});
  }
}

/**
 * Tạo nhạc hiệu trang trọng (Nhạc dạo đầu / Nhạc dạo cuối) bằng Web Audio API.
 */
export function buildMilitaryChimeBuffer(ctx: BaseAudioContext, kind: 'opening' | 'closing'): AudioBuffer {
  const sr = ctx.sampleRate;
  const notes =
    kind === 'opening'
      ? [
          { freq: 392.0, dur: 0.24 }, // G4
          { freq: 523.25, dur: 0.24 }, // C5
          { freq: 659.25, dur: 0.26 }, // E5
          { freq: 783.99, dur: 0.42 }, // G5
          { freq: 1046.5, dur: 0.65 }, // C6
        ]
      : [
          { freq: 783.99, dur: 0.28 }, // G5
          { freq: 659.25, dur: 0.28 }, // E5
          { freq: 523.25, dur: 0.36 }, // C5
          { freq: 392.0, dur: 0.85 }, // G4
        ];

  const totalDur = notes.reduce((acc, n) => acc + n.dur, 0) + 0.25;
  const buf = ctx.createBuffer(1, Math.ceil(totalDur * sr), sr);
  const data = buf.getChannelData(0);

  let cursor = 0;
  for (const note of notes) {
    const len = Math.floor(note.dur * sr);
    for (let i = 0; i < len && cursor + i < data.length; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.025) * Math.exp(-3.2 * (t / note.dur));
      const wave =
        0.55 * Math.sin(2 * Math.PI * note.freq * t) +
        0.28 * Math.sin(2 * Math.PI * note.freq * 2 * t) +
        0.12 * Math.sin(2 * Math.PI * note.freq * 3 * t);
      data[cursor + i] += wave * env * 0.62;
    }
    cursor += Math.floor(note.dur * 0.92 * sr);
  }
  return buf;
}

/**
 * Tạo nhạc nền trang trọng / hành khúc kéo dài theo tổng thời lượng chương trình.
 */
function renderBackgroundPadLoop(buf: Float32Array, sampleRate: number, preset: BgmPresetId, gainScale: number) {
  if (preset === 'none' || gainScale <= 0) return;
  const chords =
    preset === 'march'
      ? [
          [261.63, 329.63, 392.0], // C major
          [349.23, 440.0, 523.25], // F major
          [392.0, 493.88, 587.33], // G major
          [261.63, 329.63, 392.0],
        ]
      : [
          [220.0, 261.63, 329.63], // Am warm
          [174.61, 220.0, 261.63], // F major
          [261.63, 329.63, 392.0], // C major
          [196.0, 246.94, 293.66], // G major
        ];

  const barDur = preset === 'march' ? 2.4 : 3.6;
  for (let i = 0; i < buf.length; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.floor(t / barDur) % chords.length;
    const localT = t % barDur;
    const chordEnv =
      Math.sin(Math.min(1, localT / 0.45) * (Math.PI / 2)) *
      (0.85 + 0.15 * Math.sin(2 * Math.PI * (preset === 'march' ? 1.66 : 0.45) * t));
    const freqs = chords[chordIdx];
    let s = 0;
    for (const f of freqs) {
      s += Math.sin(2 * Math.PI * f * t) * 0.28 + Math.sin(2 * Math.PI * (f * 0.5) * t) * 0.12;
    }
    const fadeIn = Math.min(1, t / 0.6);
    const fadeOut = Math.min(1, (buf.length - i) / (sampleRate * 0.8));
    buf[i] += s * chordEnv * fadeIn * fadeOut * gainScale;
  }
}

export function getSlotTrackKey(slot: StudioSlot): TrackKey {
  if (slot.trackId) return slot.trackId;
  if (slot.itemType === 'intro_music') return 'intro';
  if (slot.itemType === 'outro_music') return 'outro';
  if (slot.itemType === 'bgm_music') return 'bgm';
  return 'voice';
}

export interface TimelinePlacement {
  slotId: string;
  trackKey: TrackKey;
  startSec: number;
  endSec: number;
  effectiveDurSec: number;
}

export interface EstimatedTimelineLayout {
  totalDurationSec: number;
  placements: TimelinePlacement[];
  bgmSpan: { startSec: number; endSec: number } | null;
}

export function estimateClipDurationSec(slot: StudioSlot): number {
  let rawDur = slot.durationSec && slot.durationSec > 0 ? slot.durationSec : 0;
  if (rawDur <= 0) {
    if (slot.itemType === 'intro_music') rawDur = 1.92;
    else if (slot.itemType === 'outro_music') rawDur = 1.88;
    else if (slot.itemType === 'bgm_music') rawDur = 10.0;
    else if (slot.itemType === 'audio_file') rawDur = 5.0;
    else {
      const words = slot.script.trim() ? slot.script.trim().split(/\s+/).length : 0;
      rawDur = words > 0 ? Math.max(2.5, words * 0.42) : 3.5;
    }
  }
  const trimStart = Math.max(0, Math.min(rawDur - 0.15, slot.trimStartSec ?? 0));
  const trimEnd = slot.trimEndSec && slot.trimEndSec > trimStart ? Math.min(rawDur, slot.trimEndSec) : rawDur;
  return Math.max(0.25, trimEnd - trimStart);
}

/**
 * Tính vị trí tất cả clip trên các rãnh (hỗ trợ cả vị trí tự do `startSec` song song giữa các rãnh
 * lẫn xếp nối tiếp tự động cho các clip mới chưa có `startSec`).
 */
export function computeEstimatedTimelineLayout(slots: StudioSlot[], gapMs: number): EstimatedTimelineLayout {
  const gapSec = Math.max(0, gapMs / 1000);
  let autoCursor = 0;
  let maxEnd = 0;
  const placements: TimelinePlacement[] = [];

  slots.forEach((slot) => {
    const dur = estimateClipDurationSec(slot);
    const hasExplicitStart = typeof slot.startSec === 'number' && Number.isFinite(slot.startSec);
    const startSec = hasExplicitStart ? Math.max(0, slot.startSec!) : autoCursor;
    const endSec = startSec + dur;

    placements.push({
      slotId: slot.id,
      trackKey: getSlotTrackKey(slot),
      startSec,
      endSec,
      effectiveDurSec: dur,
    });

    if (!hasExplicitStart) {
      autoCursor = endSec + gapSec;
    } else if (endSec > autoCursor && slot.itemType !== 'bgm_music') {
      autoCursor = endSec + gapSec;
    }
    if (endSec > maxEnd) maxEnd = endSec;
  });

  const speechPlacements = placements.filter((p) => p.trackKey === 'voice');
  const bgmSpan =
    speechPlacements.length > 0
      ? {
          startSec: Math.min(...speechPlacements.map((p) => p.startSec)),
          endSec: Math.max(...speechPlacements.map((p) => p.endSec)),
        }
      : maxEnd > 0
      ? { startSec: 0, endSec: maxEnd }
      : null;

  return {
    totalDurationSec: Math.max(6, maxEnd + 0.5),
    placements,
    bgmSpan,
  };
}

/**
 * Hòa âm song song toàn bộ các rãnh (Multi-Track DAW Mixdown) thành 1 file WAV chất lượng cao.
 * Hỗ trợ nhiều file chồng lớp cùng lúc trên nhiều rãnh khác nhau, Mute/Solo từng rãnh,
 * âm lượng riêng từng clip & từng rãnh, cắt đầu/cuối và Fade In/Fade Out mượt mà.
 */
export async function renderFullStudioProgramWav(params: {
  slots: StudioSlot[];
  tracks?: AudioTrackConfig[];
  bgmPreset?: BgmPresetId;
  customBgmUrl?: string;
  bgmVolumePct?: number;
  voiceVolumePct?: number;
  gapMs: number;
}): Promise<{
  dataUrl: string;
  durationSec: number;
  placements: TimelinePlacement[];
  bgmSpan: { startSec: number; endSec: number } | null;
}> {
  const { slots, tracks, bgmPreset = 'none', customBgmUrl, bgmVolumePct = 25, voiceVolumePct = 100, gapMs } = params;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const probeCtx = new AudioCtx();
  const sr = 44100;

  const hasAnySolo = (tracks ?? []).some((t) => t.solo);
  const isTrackAudible = (key: TrackKey) => {
    const tr = tracks?.find((t) => t.id === key || t.key === key);
    if (!tr) return true;
    if (tr.muted) return false;
    if (hasAnySolo) return tr.solo;
    return true;
  };
  const getTrackGain = (key: TrackKey) => {
    const tr = tracks?.find((t) => t.id === key || t.key === key);
    return tr ? tr.volumePct / 100 : 1;
  };

  try {
    const layout = computeEstimatedTimelineLayout(slots, gapMs);
    const placementById = new Map(layout.placements.map((p) => [p.slotId, p]));

    const decodedSegments: Array<{
      slot: StudioSlot;
      buffer: AudioBuffer;
      trackKey: TrackKey;
      startSec: number;
      trimStart: number;
      playDur: number;
    }> = [];

    for (const slot of slots) {
      const trackKey = getSlotTrackKey(slot);
      if (!isTrackAudible(trackKey)) continue;

      let buffer: AudioBuffer | null = null;
      if (slot.audioUrl) {
        try {
          buffer = await decodeUrlToBuffer(probeCtx, slot.audioUrl);
        } catch {
          // Rơi về âm thanh dự phòng bên dưới nếu không giải mã được
        }
      }

      if (!buffer) {
        if (slot.itemType === 'intro_music') {
          buffer = buildMilitaryChimeBuffer(probeCtx, 'opening');
        } else if (slot.itemType === 'outro_music') {
          buffer = buildMilitaryChimeBuffer(probeCtx, 'closing');
        } else if (slot.itemType === 'bgm_music') {
          const preset = slot.bgmPresetId && slot.bgmPresetId !== 'none' ? slot.bgmPresetId : 'ceremonial';
          const bgmDur = estimateClipDurationSec(slot);
          const padBuf = probeCtx.createBuffer(1, Math.max(sr, Math.ceil(bgmDur * sr)), sr);
          renderBackgroundPadLoop(padBuf.getChannelData(0), sr, preset, 0.55);
          buffer = padBuf;
        }
      }

      if (!buffer) continue;

      const rawDur = buffer.duration;
      const trimStart = Math.max(0, Math.min(rawDur - 0.1, slot.trimStartSec ?? 0));
      const trimEnd =
        slot.trimEndSec && slot.trimEndSec > trimStart ? Math.min(rawDur, slot.trimEndSec) : rawDur;
      const playDur = Math.max(0.15, trimEnd - trimStart);
      const planned = placementById.get(slot.id);
      const startSec = Math.max(0, planned ? planned.startSec : 0);

      decodedSegments.push({
        slot,
        buffer,
        trackKey,
        startSec,
        trimStart,
        playDur,
      });
    }

    if (decodedSegments.length === 0) {
      throw new Error(
        'Chưa có tệp âm thanh nào để hòa âm (hoặc tất cả rãnh đang bị tắt tiếng). Hãy thêm file MP3/WAV hoặc tạo giọng đọc TTS vào ít nhất một rãnh.'
      );
    }

    const totalDuration = Math.max(
      1.0,
      ...decodedSegments.map((s) => s.startSec + s.playDur + 0.15)
    );
    const totalFrames = Math.max(sr, Math.ceil(totalDuration * sr));
    const offline = new OfflineAudioContext(2, totalFrames, sr);

    // Master compressor nhẹ giúp chống vỡ tiếng khi nhiều rãnh phát đồng thời
    const masterComp = offline.createDynamicsCompressor();
    masterComp.threshold.value = -3;
    masterComp.knee.value = 12;
    masterComp.ratio.value = 4;
    masterComp.attack.value = 0.005;
    masterComp.release.value = 0.15;
    masterComp.connect(offline.destination);

    // 1. Trộn tất cả các clip trên tất cả các rãnh song song theo đúng vị trí startSec
    for (const seg of decodedSegments) {
      const src = offline.createBufferSource();
      src.buffer = seg.buffer;

      const gainNode = offline.createGain();
      const trackGain = getTrackGain(seg.trackKey);
      const clipGain = (seg.slot.volumePct ?? 100) / 100;
      const roleScale = seg.slot.itemType === 'speech' ? voiceVolumePct / 100 : 1.0;
      const baseGain = Math.max(0.0001, trackGain * clipGain * roleScale);

      const fadeIn = Math.min(seg.playDur * 0.45, Math.max(0, seg.slot.fadeInSec ?? 0.03));
      const fadeOut = Math.min(seg.playDur * 0.45, Math.max(0, seg.slot.fadeOutSec ?? 0.05));

      if (fadeIn > 0.01) {
        gainNode.gain.setValueAtTime(0.0001, seg.startSec);
        gainNode.gain.linearRampToValueAtTime(baseGain, seg.startSec + fadeIn);
      } else {
        gainNode.gain.setValueAtTime(baseGain, seg.startSec);
      }
      if (fadeOut > 0.01) {
        const fadeOutStart = Math.max(seg.startSec + fadeIn, seg.startSec + seg.playDur - fadeOut);
        gainNode.gain.setValueAtTime(baseGain, fadeOutStart);
        gainNode.gain.linearRampToValueAtTime(0.0001, seg.startSec + seg.playDur);
      }

      src.connect(gainNode);
      gainNode.connect(masterComp);
      src.start(seg.startSec, seg.trimStart, seg.playDur);
    }

    // 2. Nếu chưa có clip nào trên rãnh BGM mà người dùng vẫn bật preset BGM phụ trợ
    const hasExplicitBgmClip = decodedSegments.some(
      (s) => s.trackKey === 'bgm' || s.slot.itemType === 'bgm_music'
    );
    let bgmSpan: { startSec: number; endSec: number } | null = null;
    if (!hasExplicitBgmClip && bgmPreset !== 'none' && bgmVolumePct > 0 && isTrackAudible('bgm')) {
      const voiceSegs = decodedSegments.filter((s) => s.slot.itemType === 'speech');
      if (voiceSegs.length > 0) {
        const bgmStart = Math.min(...voiceSegs.map((s) => s.startSec));
        const bgmEnd = Math.max(...voiceSegs.map((s) => s.startSec + s.playDur));
        const bgmDur = Math.max(0.5, bgmEnd - bgmStart);
        bgmSpan = { startSec: bgmStart, endSec: bgmEnd };
        const trackBgmScale = getTrackGain('bgm');
        const bgmScale = (bgmVolumePct / 100) * 0.48 * trackBgmScale;

        if (bgmPreset === 'custom' && customBgmUrl) {
          const bgmBuf = await decodeUrlToBuffer(probeCtx, customBgmUrl);
          const bgmSrc = offline.createBufferSource();
          bgmSrc.buffer = bgmBuf;
          bgmSrc.loop = true;
          const bgmGain = offline.createGain();
          const targetGain = (bgmVolumePct / 100) * trackBgmScale;
          bgmGain.gain.setValueAtTime(0.001, bgmStart);
          bgmGain.gain.linearRampToValueAtTime(targetGain, bgmStart + 0.5);
          bgmGain.gain.setValueAtTime(targetGain, Math.max(bgmStart, bgmEnd - 0.7));
          bgmGain.gain.linearRampToValueAtTime(0.001, bgmEnd);
          bgmSrc.connect(bgmGain);
          bgmGain.connect(masterComp);
          bgmSrc.start(bgmStart);
          bgmSrc.stop(bgmEnd);
        } else {
          const bgmBuf = offline.createBuffer(1, Math.ceil(bgmDur * sr), sr);
          renderBackgroundPadLoop(bgmBuf.getChannelData(0), sr, bgmPreset, bgmScale);
          const bgmSrc = offline.createBufferSource();
          bgmSrc.buffer = bgmBuf;
          bgmSrc.connect(masterComp);
          bgmSrc.start(bgmStart);
        }
      }
    }

    const rendered = await offline.startRendering();
    const wavBlob = encodeWavFromAudioBuffer(rendered);
    const dataUrl = await blobToDataUrl(wavBlob);
    return {
      dataUrl,
      durationSec: rendered.duration,
      placements: decodedSegments.map((s) => ({
        slotId: s.slot.id,
        trackKey: s.trackKey,
        startSec: s.startSec,
        endSec: s.startSec + s.playDur,
        effectiveDurSec: s.playDur,
      })),
      bgmSpan,
    };
  } finally {
    probeCtx.close().catch(() => {});
  }
}
