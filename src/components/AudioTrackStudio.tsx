import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Copy,
  Disc3,
  Download,
  FileAudio,
  FolderPlus,
  Headphones,
  Layers,
  Mic,
  Music,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Scissors,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  Waves,
  ZoomIn,
} from 'lucide-react';
import {
  AudioTrackConfig,
  BgmPresetId,
  BulletinRecord,
  DEFAULT_STUDIO_AUDIO_EFFECTS,
  DEFAULT_TRACK_CONFIGS,
  MusicCategory,
  MusicLibraryItem,
  STANDARD_SLOTS,
  STUDIO_EFFECTS_PRESETS,
  StudioAudioEffectsConfig,
  StudioEffectsPresetId,
  StudioSlot,
  TrackColorTone,
  TtsAudioClip,
} from '../types';
import {
  computeEstimatedTimelineLayout,
  estimateClipDurationSec,
  extractWaveformPeaks,
  getBgmPreviewPeaks,
  getDefaultChimePeaks,
  getSlotTrackKey,
  playClipWithLiveEffects,
  renderFullStudioProgramWav,
} from '../utils/audioMixer';

interface AudioTrackStudioProps {
  programTitle: string;
  onProgramTitleChange: (val: string) => void;
  slots: StudioSlot[];
  onSlotsChange: React.Dispatch<React.SetStateAction<StudioSlot[]>>;
  bgmPreset: BgmPresetId;
  onBgmPresetChange: (val: BgmPresetId) => void;
  customBgmUrl: string;
  customBgmName: string;
  onCustomBgmUpload: (file: File) => void;
  bgmVolume: number;
  onBgmVolumeChange: (val: number) => void;
  voiceVolume: number;
  onVoiceVolumeChange: (val: number) => void;
  gapMs: number;
  onGapMsChange: (val: number) => void;
  bulletins: BulletinRecord[];
  ttsLibrary: TtsAudioClip[];
  musicCollection: MusicLibraryItem[];
  onAddMusicItem: (item: MusicLibraryItem) => void;
  onRemoveMusicItem: (id: string) => void;
  onGoToTts: () => void;
  onAddBulletinSlot: (b: BulletinRecord) => void;
  onSynthesizeSlotAudio: (slot: StudioSlot) => Promise<void>;
  synthesizingSlotId: string | null;
  onUploadSlotAudio: (slotId: string, file: File) => void;
  onAiArrangeProgram: () => Promise<void>;
  isArranging: boolean;
  studioError: string;
  onStudioError: (msg: string) => void;
  studioOutputUrl: string | null;
  studioOutputDur: number;
  onExportSuccess: (dataUrl: string, durationSec: number) => void;
  onSendToRadio: () => void;
  onMixAllMissingSpeech: () => Promise<StudioSlot[]>;
}

const TONE_STYLES: Record<
  TrackColorTone,
  { clipBg: string; clipBorder: string; waveColor: string; activeText: string; badgeBg: string; laneAccent: string }
> = {
  crimson: {
    clipBg: 'bg-gradient-to-b from-[#DC2626] to-[#991B1B]',
    clipBorder: 'border-[#FCA5A5]',
    waveColor: '#FEF08A',
    activeText: 'text-white',
    badgeBg: 'bg-[#DC2626] text-white',
    laneAccent: '#EF4444',
  },
  gold: {
    clipBg: 'bg-gradient-to-b from-[#F59E0B] to-[#B45309]',
    clipBorder: 'border-[#FDE68A]',
    waveColor: '#FFFBEB',
    activeText: 'text-[#1E1304]',
    badgeBg: 'bg-[#F59E0B] text-[#1E1304]',
    laneAccent: '#FBBF24',
  },
  amber: {
    clipBg: 'bg-gradient-to-b from-[#0284C7] to-[#0369A1]',
    clipBorder: 'border-[#7DD3FC]',
    waveColor: '#E0F2FE',
    activeText: 'text-white',
    badgeBg: 'bg-[#0284C7] text-white',
    laneAccent: '#38BDF8',
  },
  burgundy: {
    clipBg: 'bg-gradient-to-b from-[#BE185D] to-[#831843]',
    clipBorder: 'border-[#F9A8D4]',
    waveColor: '#FCE7F3',
    activeText: 'text-white',
    badgeBg: 'bg-[#BE185D] text-white',
    laneAccent: '#F472B6',
  },
  olive: {
    clipBg: 'bg-gradient-to-b from-[#059669] to-[#047857]',
    clipBorder: 'border-[#6EE7B7]',
    waveColor: '#D1FAE5',
    activeText: 'text-white',
    badgeBg: 'bg-[#059669] text-white',
    laneAccent: '#34D399',
  },
  slate: {
    clipBg: 'bg-gradient-to-b from-[#7C3AED] to-[#5B21B6]',
    clipBorder: 'border-[#C4B5FD]',
    waveColor: '#EDE9FE',
    activeText: 'text-white',
    badgeBg: 'bg-[#7C3AED] text-white',
    laneAccent: '#A78BFA',
  },
};

const CUSTOM_TONE_CYCLE: TrackColorTone[] = ['olive', 'slate', 'amber', 'crimson', 'gold', 'burgundy'];
const TRACK_ROW_HEIGHT = 82;

function ClipWaveformSvg({ peaks, color }: { peaks: number[]; color: string }) {
  return (
    <svg
      viewBox={`0 0 ${peaks.length * 4} 28`}
      preserveAspectRatio="none"
      className="w-full h-6 pointer-events-none select-none"
      aria-hidden="true"
    >
      {peaks.map((amp, i) => {
        const h = Math.max(3, Math.round(amp * 25));
        const y = Math.round((28 - h) / 2);
        return (
          <rect
            key={i}
            x={i * 4 + 0.8}
            y={y}
            width={2.2}
            height={h}
            rx={1}
            fill={color}
            fillOpacity={0.9}
          />
        );
      })}
    </svg>
  );
}

function StudioVuMeter({ level, isRecording }: { level: number; isRecording: boolean }) {
  const segments = 16;
  const activeCount = Math.round(Math.max(0, Math.min(1, level)) * segments);
  return (
    <div className="flex items-center gap-1" aria-label="Đồng hồ mức âm lượng VU">
      {Array.from({ length: segments }, (_, i) => {
        const lit = i < activeCount;
        const colorClass =
          i >= 13
            ? lit
              ? 'bg-[#EF4444] shadow-[0_0_6px_#EF4444]'
              : 'bg-[#3F2022]'
            : i >= 10
            ? lit
              ? 'bg-[#F59E0B] shadow-[0_0_5px_#F59E0B]'
              : 'bg-[#3D2E1A]'
            : lit
            ? isRecording
              ? 'bg-[#F87171]'
              : 'bg-[#22C55E] shadow-[0_0_5px_#22C55E]'
            : 'bg-[#233229]';
        return (
          <span
            key={i}
            className={`w-1.5 h-4 rounded-[2px] transition-colors duration-75 ${colorClass}`}
          />
        );
      })}
    </div>
  );
}

interface DragClipState {
  slotId: string;
  startClientX: number;
  startClientY: number;
  origStartSec: number;
  origTrackIndex: number;
}

export function AudioTrackStudio({
  programTitle,
  onProgramTitleChange,
  slots,
  onSlotsChange,
  bgmPreset,
  customBgmUrl,
  bgmVolume,
  voiceVolume,
  gapMs,
  bulletins,
  ttsLibrary,
  musicCollection,
  onAddMusicItem,
  onRemoveMusicItem,
  onGoToTts,
  onAddBulletinSlot,
  onSynthesizeSlotAudio,
  synthesizingSlotId,
  onUploadSlotAudio,
  onAiArrangeProgram,
  isArranging,
  studioError,
  onStudioError,
  studioOutputUrl,
  studioOutputDur,
  onExportSuccess,
  onSendToRadio,
  onMixAllMissingSpeech,
}: AudioTrackStudioProps) {
  const [tracks, setTracks] = useState<AudioTrackConfig[]>(DEFAULT_TRACK_CONFIGS);
  const [activeTrackId, setActiveTrackId] = useState<string>(DEFAULT_TRACK_CONFIGS[1]?.id || 'voice');
  const [selectedSlotId, setSelectedSlotId] = useState<string>(slots[1]?.id || slots[0]?.id || '');
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [isRendering, setIsRendering] = useState(false);
  const [isPlayingTimeline, setIsPlayingTimeline] = useState(false);
  const [playheadSec, setPlayheadSec] = useState<number>(0);
  const [renderDirty, setRenderDirty] = useState<boolean>(true);
  const [renderedUrl, setRenderedUrl] = useState<string | null>(studioOutputUrl);
  const [dragOverTrackId, setDragOverTrackId] = useState<string | null>(null);
  const [draggingClip, setDraggingClip] = useState<DragClipState | null>(null);

  // Live Studio Mic Recording & VU Meter
  const [isRecordingMic, setIsRecordingMic] = useState(false);
  const [micRecSec, setMicRecSec] = useState(0);
  const [vuLevel, setVuLevel] = useState(0);

  // Studio Asset Library Dock
  const [dockTab, setDockTab] = useState<'tts' | 'music' | 'files'>('tts');
  const [musicFilter, setMusicFilter] = useState<'all' | MusicCategory>('all');
  const [newMusicCategory, setNewMusicCategory] = useState<MusicCategory>('bgm');
  const [previewClipId, setPreviewClipId] = useState<string | null>(null);

  // Bộ lọc hiệu ứng âm thanh phòng thu (Reverb, Echo, Compressor, Độ ấm)
  const [studioEffects, setStudioEffects] = useState<StudioAudioEffectsConfig>(() => {
    try {
      const raw = localStorage.getItem('tltt_studio_fx_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StudioAudioEffectsConfig>;
        return {
          ...DEFAULT_STUDIO_AUDIO_EFFECTS,
          ...parsed,
          reverb: { ...DEFAULT_STUDIO_AUDIO_EFFECTS.reverb, ...(parsed.reverb || {}) },
          echo: { ...DEFAULT_STUDIO_AUDIO_EFFECTS.echo, ...(parsed.echo || {}) },
          compressor: { ...DEFAULT_STUDIO_AUDIO_EFFECTS.compressor, ...(parsed.compressor || {}) },
        };
      }
    } catch {
      // ignore
    }
    return DEFAULT_STUDIO_AUDIO_EFFECTS;
  });
  const [fxRackOpen, setFxRackOpen] = useState(true);
  const [isAuditioningFx, setIsAuditioningFx] = useState(false);

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const assetPreviewAudioRef = useRef<HTMLAudioElement | null>(null);
  const fxAuditionStopRef = useRef<(() => void) | null>(null);
  const trackFileInputRef = useRef<HTMLInputElement | null>(null);
  const multiFileInputRef = useRef<HTMLInputElement | null>(null);
  const collectMusicInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetTrackRef = useRef<string>(activeTrackId);
  const rafRef = useRef<number | null>(null);
  const studioRecorderRef = useRef<MediaRecorder | null>(null);
  const studioChunksRef = useRef<BlobPart[]>([]);
  const studioRecTimerRef = useRef<number | null>(null);
  const micAnalyserRafRef = useRef<number | null>(null);
  const micAudioCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('tltt_studio_fx_v1', JSON.stringify(studioEffects));
    } catch {
      // ignore
    }
  }, [studioEffects]);

  useEffect(() => {
    return () => {
      fxAuditionStopRef.current?.();
      if (studioRecTimerRef.current) window.clearInterval(studioRecTimerRef.current);
      if (micAnalyserRafRef.current) cancelAnimationFrame(micAnalyserRafRef.current);
      if (micAudioCtxRef.current) void micAudioCtxRef.current.close().catch(() => {});
      if (studioRecorderRef.current && studioRecorderRef.current.state !== 'inactive') {
        studioRecorderRef.current.stop();
      }
    };
  }, []);

  useEffect(() => {
    const validIds = new Set(tracks.map((t) => t.id));
    const hasMissingTrack = slots.some((s) => !validIds.has(getSlotTrackKey(s)));
    if (hasMissingTrack && tracks.length > 0) {
      const fallbackId = tracks[0].id;
      onSlotsChange((prev) =>
        prev.map((s) => (validIds.has(getSlotTrackKey(s)) ? s : { ...s, trackId: fallbackId }))
      );
    }
  }, [tracks, slots, onSlotsChange]);

  useEffect(() => {
    setRenderDirty(true);
  }, [slots, tracks, bgmPreset, customBgmUrl, bgmVolume, voiceVolume, gapMs, studioEffects]);

  useEffect(() => {
    if (studioOutputUrl) setRenderedUrl(studioOutputUrl);
  }, [studioOutputUrl]);

  useEffect(() => {
    if (!slots.some((s) => s.id === selectedSlotId) && slots.length > 0) {
      setSelectedSlotId(slots[0].id);
    }
  }, [slots, selectedSlotId]);

  const layout = useMemo(() => computeEstimatedTimelineLayout(slots, gapMs), [slots, gapMs]);

  const pxPerSec = useMemo(() => (zoomPct / 100) * 34, [zoomPct]);
  const timelineDurationSec = Math.max(20, Math.ceil(layout.totalDurationSec + 8));
  const timelineWidthPx = Math.max(760, Math.round(timelineDurationSec * pxPerSec));

  const selectedSlot = useMemo(
    () => slots.find((s) => s.id === selectedSlotId) ?? null,
    [slots, selectedSlotId]
  );

  const selectedPlacement = useMemo(
    () => layout.placements.find((p) => p.slotId === selectedSlotId) ?? null,
    [layout.placements, selectedSlotId]
  );

  const activeTrack = useMemo(
    () => tracks.find((t) => t.id === activeTrackId) ?? tracks[0],
    [tracks, activeTrackId]
  );

  const hasSoloTrack = useMemo(() => tracks.some((t) => t.solo), [tracks]);
  const isTrackAudible = (trackId: string) => {
    const tr = tracks.find((t) => t.id === trackId);
    if (!tr) return true;
    if (hasSoloTrack) return tr.solo && !tr.muted;
    return !tr.muted;
  };

  // Playhead & VU animation during timeline playback
  useEffect(() => {
    if (!isPlayingTimeline) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (!isRecordingMic) setVuLevel(0);
      return;
    }
    const tick = () => {
      const a = previewAudioRef.current;
      if (a && !a.paused) {
        setPlayheadSec(a.currentTime);
        const pulse = 0.42 + 0.42 * Math.abs(Math.sin(a.currentTime * 11.5)) + 0.14 * Math.random();
        setVuLevel(Math.min(0.95, pulse));
        rafRef.current = requestAnimationFrame(tick);
      }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlayingTimeline, isRecordingMic]);

  // Dragging clips horizontally (time) and vertically (between tracks)
  useEffect(() => {
    if (!draggingClip) return;
    const handleMouseMove = (ev: MouseEvent) => {
      const dx = ev.clientX - draggingClip.startClientX;
      const dy = ev.clientY - draggingClip.startClientY;
      let nextStart = Math.max(0, draggingClip.origStartSec + dx / pxPerSec);
      if (Math.abs(nextStart - playheadSec) * pxPerSec < 8) {
        nextStart = playheadSec;
      }
      nextStart = Math.round(nextStart * 10) / 10;

      const rowDelta = Math.round(dy / TRACK_ROW_HEIGHT);
      const nextTrackIdx = Math.max(0, Math.min(tracks.length - 1, draggingClip.origTrackIndex + rowDelta));
      const targetTrack = tracks[nextTrackIdx];

      onSlotsChange((prev) =>
        prev.map((s) =>
          s.id === draggingClip.slotId
            ? {
                ...s,
                startSec: nextStart,
                trackId: targetTrack ? targetTrack.id : s.trackId,
                slotType: targetTrack ? targetTrack.label : s.slotType,
              }
            : s
        )
      );
      if (targetTrack) setActiveTrackId(targetTrack.id);
    };

    const handleMouseUp = () => setDraggingClip(null);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [draggingClip, pxPerSec, playheadSec, tracks, onSlotsChange]);

  const formatTimecode = (sec: number) => {
    const safe = Math.max(0, sec);
    const mins = Math.floor(safe / 60);
    const secs = Math.floor(safe % 60);
    const tenths = Math.floor((safe - Math.floor(safe)) * 10);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
  };

  const getTrackEndSec = (trackId: string, currentSlots: StudioSlot[]): number => {
    let maxEnd = 0;
    for (const s of currentSlots) {
      if (getSlotTrackKey(s) !== trackId) continue;
      const p = layout.placements.find((x) => x.slotId === s.id);
      const start = typeof s.startSec === 'number' ? s.startSec : p?.startSec ?? 0;
      const dur = estimateClipDurationSec(s);
      if (start + dur > maxEnd) maxEnd = start + dur;
    }
    return Math.round(maxEnd * 10) / 10;
  };

  const handleAddTrack = (customLabel?: string) => {
    const nextNum = tracks.length + 1;
    const tone = CUSTOM_TONE_CYCLE[(nextNum - 1) % CUSTOM_TONE_CYCLE.length];
    const id = `track-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const newTrack: AudioTrackConfig = {
      id,
      key: id,
      label: customLabel || `Rãnh âm thanh ${nextNum}`,
      role: 'custom',
      tone,
      muted: false,
      solo: false,
      volumePct: 100,
    };
    setTracks((prev) => [...prev, newTrack]);
    setActiveTrackId(id);
    return id;
  };

  const handleRenameTrack = (trackId: string, label: string) => {
    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, label } : t)));
  };

  const handleDeleteTrack = (trackId: string) => {
    if (tracks.length <= 1) return;
    const remaining = tracks.filter((t) => t.id !== trackId);
    setTracks(remaining);
    onSlotsChange((prev) => prev.filter((s) => getSlotTrackKey(s) !== trackId));
    if (activeTrackId === trackId) setActiveTrackId(remaining[0].id);
  };

  const toggleTrackMute = (trackId: string) => {
    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, muted: !t.muted } : t)));
  };

  const toggleTrackSolo = (trackId: string) => {
    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, solo: !t.solo } : t)));
  };

  const updateTrackVolume = (trackId: string, volumePct: number) => {
    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, volumePct } : t)));
  };

  const updateSelectedSlot = (patch: Partial<StudioSlot>) => {
    if (!selectedSlot) return;
    onSlotsChange((prev) => prev.map((s) => (s.id === selectedSlot.id ? { ...s, ...patch } : s)));
  };

  const addAudioFilesToTrack = async (
    fileList: FileList | File[],
    targetTrackId: string,
    explicitStartSec?: number
  ) => {
    const files = Array.from(fileList).filter(
      (f) => f.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac|webm)$/i.test(f.name)
    );
    if (files.length === 0) {
      onStudioError('Vui lòng chọn tệp âm thanh hợp lệ (.mp3, .wav, .m4a, .ogg, .aac, .flac).');
      return;
    }
    onStudioError('');
    const targetTrack = tracks.find((t) => t.id === targetTrackId) ?? tracks[0];
    let cursorSec =
      typeof explicitStartSec === 'number'
        ? Math.max(0, explicitStartSec)
        : getTrackEndSec(targetTrack.id, slots);

    const newClips: StudioSlot[] = [];
    for (const file of files) {
      const objectUrl = URL.createObjectURL(file);
      let durationSec = 5;
      let peaks: number[] | undefined;
      try {
        const wf = await extractWaveformPeaks(objectUrl, 48);
        durationSec = Math.max(0.5, wf.durationSec);
        peaks = wf.peaks;
      } catch {
        durationSec = 5;
      }

      const cleanTitle = file.name.replace(/\.[^.]+$/, '');
      const clipId = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      newClips.push({
        id: clipId,
        trackId: targetTrack.id,
        startSec: Math.round(cursorSec * 10) / 10,
        slotType: targetTrack.label,
        title: cleanTitle,
        itemType:
          targetTrack.role === 'intro'
            ? 'intro_music'
            : targetTrack.role === 'outro'
            ? 'outro_music'
            : targetTrack.role === 'bgm'
            ? 'bgm_music'
            : 'audio_file',
        script: '',
        audioUrl: objectUrl,
        audioName: file.name,
        durationSec,
        waveformPeaks: peaks,
        trimStartSec: 0,
        trimEndSec: 0,
        fadeInSec: 0.08,
        fadeOutSec: 0.12,
        volumePct: 100,
      });
      cursorSec += durationSec + 0.3;
    }

    onSlotsChange((prev) => [...prev, ...newClips]);
    setActiveTrackId(targetTrack.id);
    if (newClips.length > 0) setSelectedSlotId(newClips[newClips.length - 1].id);
  };

  // Đưa giọng đọc đã tạo ở Mục 1 vào rãnh Giọng đọc (hoặc rãnh đang chọn)
  const handleInsertTtsClip = async (clip: TtsAudioClip) => {
    const voiceTrack = tracks.find((t) => t.role === 'voice') ?? activeTrack;
    const startSec = getTrackEndSec(voiceTrack.id, slots);
    let peaks: number[] | undefined;
    try {
      const wf = await extractWaveformPeaks(clip.audioUrl, 48);
      peaks = wf.peaks;
    } catch {
      peaks = undefined;
    }
    const newSlot: StudioSlot = {
      id: `tts-in-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      trackId: voiceTrack.id,
      startSec: startSec > 0 ? Math.round((startSec + 0.4) * 10) / 10 : 2.2,
      slotType: voiceTrack.label,
      title: clip.title,
      itemType: 'speech',
      script: clip.textPreview,
      audioUrl: clip.audioUrl,
      audioName: `${clip.voiceLabel} (${clip.durationSec.toFixed(1)}s)`,
      durationSec: Math.max(1, clip.durationSec),
      waveformPeaks: peaks,
      trimStartSec: 0,
      trimEndSec: 0,
      fadeInSec: 0.05,
      fadeOutSec: 0.1,
      volumePct: 100,
    };
    onSlotsChange((prev) => [...prev, newSlot]);
    setActiveTrackId(voiceTrack.id);
    setSelectedSlotId(newSlot.id);
  };

  // Đưa nhạc từ Kho Sưu Tầm Nhạc nền / Nhạc dạo vào đúng rãnh
  const handleInsertMusicLibraryItem = async (item: MusicLibraryItem) => {
    const targetRole = item.category; // 'intro' | 'bgm' | 'outro'
    const matchedTrack = tracks.find((t) => t.role === targetRole) ?? activeTrack;
    const endSec = getTrackEndSec(matchedTrack.id, slots);

    let startSec = endSec > 0 ? endSec + 0.2 : 0;
    if (targetRole === 'bgm' && endSec === 0) startSec = 1.6;
    if (targetRole === 'outro' && endSec === 0) {
      startSec = Math.max(0, Math.round(layout.totalDurationSec * 10) / 10);
    }

    let peaks: number[] | undefined;
    if (item.audioUrl) {
      try {
        const wf = await extractWaveformPeaks(item.audioUrl, 48);
        peaks = wf.peaks;
      } catch {
        peaks = undefined;
      }
    }

    const slotItemType: StudioSlot['itemType'] =
      targetRole === 'intro'
        ? 'intro_music'
        : targetRole === 'outro'
        ? 'outro_music'
        : 'bgm_music';

    const newSlot: StudioSlot = {
      id: `mus-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      trackId: matchedTrack.id,
      startSec: Math.round(startSec * 10) / 10,
      slotType: matchedTrack.label,
      title: item.title,
      itemType: slotItemType,
      bgmPresetId:
        item.presetType === 'bgm_march'
          ? 'march'
          : item.presetType === 'bgm_ceremonial'
          ? 'ceremonial'
          : undefined,
      script: '',
      audioUrl: item.audioUrl,
      audioName: item.isBuiltIn ? `${item.title} (Sẵn có)` : item.title,
      durationSec: item.durationSec,
      waveformPeaks: peaks,
      trimStartSec: 0,
      trimEndSec: 0,
      fadeInSec: targetRole === 'bgm' ? 0.5 : 0.06,
      fadeOutSec: targetRole === 'bgm' ? 0.8 : 0.2,
      volumePct: targetRole === 'bgm' ? 68 : 100,
    };

    onSlotsChange((prev) => [...prev, newSlot]);
    setActiveTrackId(matchedTrack.id);
    setSelectedSlotId(newSlot.id);
  };

  // Sưu tầm thêm file MP3/WAV vào Kho nhạc nền & nhạc dạo
  const handleCollectMusicFiles = async (fileList: FileList) => {
    const files = Array.from(fileList).filter(
      (f) => f.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(f.name)
    );
    for (const f of files) {
      const url = URL.createObjectURL(f);
      let dur = 10;
      try {
        const wf = await extractWaveformPeaks(url, 24);
        dur = Math.max(1, wf.durationSec);
      } catch {
        dur = 10;
      }
      const catLabel =
        newMusicCategory === 'intro'
          ? 'Nhạc dạo đầu tự sưu tầm'
          : newMusicCategory === 'outro'
          ? 'Nhạc dạo cuối tự sưu tầm'
          : 'Nhạc nền tự sưu tầm';
      onAddMusicItem({
        id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        title: f.name.replace(/\.[^.]+$/, ''),
        category: newMusicCategory,
        description: catLabel,
        durationSec: Math.round(dur * 10) / 10,
        audioUrl: url,
        addedAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
      });
    }
  };

  const handleToggleAssetPreview = (id: string, audioUrl?: string) => {
    const el = assetPreviewAudioRef.current;
    if (!el || !audioUrl) return;
    if (previewClipId === id && !el.paused) {
      el.pause();
      setPreviewClipId(null);
      return;
    }
    el.src = audioUrl;
    el.currentTime = 0;
    el.play()
      .then(() => setPreviewClipId(id))
      .catch(() => setPreviewClipId(null));
  };

  // Live Microphone Recording with real-time AnalyserNode VU meter
  const handleToggleMicRecord = async () => {
    if (isRecordingMic) {
      if (studioRecTimerRef.current) {
        window.clearInterval(studioRecTimerRef.current);
        studioRecTimerRef.current = null;
      }
      if (micAnalyserRafRef.current) {
        cancelAnimationFrame(micAnalyserRafRef.current);
        micAnalyserRafRef.current = null;
      }
      if (micAudioCtxRef.current) {
        void micAudioCtxRef.current.close().catch(() => {});
        micAudioCtxRef.current = null;
      }
      studioRecorderRef.current?.stop();
      setIsRecordingMic(false);
      setVuLevel(0);
      return;
    }

    onStudioError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      studioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) studioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(studioChunksRef.current, { type: mime });
        const stamp = new Date()
          .toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
          .replace(/:/g, '');
        const file = new File([blob], `Thu_am_phong_thu_${stamp}.webm`, { type: mime });
        const targetId = activeTrack?.id || 'voice';
        void addAudioFilesToTrack([file], targetId, playheadSec > 0 ? playheadSec : undefined);
      };

      // Live VU Meter via Web Audio API
      try {
        const AudioCtx =
          window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        micAudioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const dataArr = new Uint8Array(analyser.frequencyBinCount);
        const updateVu = () => {
          analyser.getByteTimeDomainData(dataArr);
          let sum = 0;
          for (let i = 0; i < dataArr.length; i++) {
            const v = (dataArr[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / dataArr.length);
          setVuLevel(Math.min(1, rms * 3.8));
          micAnalyserRafRef.current = requestAnimationFrame(updateVu);
        };
        micAnalyserRafRef.current = requestAnimationFrame(updateVu);
      } catch {
        // fallback if analyser unavailable
      }

      studioRecorderRef.current = recorder;
      recorder.start();
      setMicRecSec(0);
      setIsRecordingMic(true);
      studioRecTimerRef.current = window.setInterval(() => {
        setMicRecSec((s) => s + 1);
      }, 1000);
    } catch {
      onStudioError('Không truy cập được micro. Hãy cấp quyền micro cho trình duyệt để thu âm phòng thu.');
    }
  };

  const handleSplitSelectedAtPlayhead = () => {
    if (!selectedSlot || !selectedPlacement) return;
    const offset = playheadSec - selectedPlacement.startSec;
    if (offset <= 0.25 || offset >= selectedPlacement.effectiveDurSec - 0.25) {
      onStudioError('Hãy bấm đặt kim đỏ (Playhead) vào giữa clip đang chọn rồi bấm Cắt đôi.');
      return;
    }
    onStudioError('');
    const origTrimStart = selectedSlot.trimStartSec ?? 0;
    const splitPointInSource = Math.round((origTrimStart + offset) * 10) / 10;
    const origTotalDur = selectedSlot.durationSec || selectedPlacement.effectiveDurSec + origTrimStart;

    const firstHalf: StudioSlot = {
      ...selectedSlot,
      title: `${selectedSlot.title} (Phần 1)`,
      trimEndSec: splitPointInSource,
    };
    const secondHalf: StudioSlot = {
      ...selectedSlot,
      id: `${selectedSlot.id}-p2-${Date.now()}`,
      title: `${selectedSlot.title} (Phần 2)`,
      startSec: Math.round((selectedPlacement.startSec + offset + 0.05) * 10) / 10,
      trimStartSec: splitPointInSource,
      trimEndSec: selectedSlot.trimEndSec && selectedSlot.trimEndSec > splitPointInSource ? selectedSlot.trimEndSec : origTotalDur,
    };

    onSlotsChange((prev) => {
      const idx = prev.findIndex((s) => s.id === selectedSlot.id);
      if (idx < 0) return prev;
      const next = [...prev];
      next.splice(idx, 1, firstHalf, secondHalf);
      return next;
    });
    setSelectedSlotId(secondHalf.id);
  };

  const handleDuplicateSelected = () => {
    if (!selectedSlot || !selectedPlacement) return;
    const copy: StudioSlot = {
      ...selectedSlot,
      id: `dup-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: `${selectedSlot.title} (Bản sao)`,
      startSec: Math.round((selectedPlacement.endSec + 0.3) * 10) / 10,
    };
    onSlotsChange((prev) => [...prev, copy]);
    setSelectedSlotId(copy.id);
  };

  const handleSelectEffectsPreset = (presetId: Exclude<StudioEffectsPresetId, 'custom'>) => {
    const preset = STUDIO_EFFECTS_PRESETS[presetId];
    setStudioEffects((prev) => ({
      ...preset.config,
      applyTarget: prev.applyTarget,
    }));
  };

  const handleToggleAuditionFx = async () => {
    if (isAuditioningFx) {
      fxAuditionStopRef.current?.();
      fxAuditionStopRef.current = null;
      setIsAuditioningFx(false);
      return;
    }

    onStudioError('');
    const candidateAudioUrl =
      (selectedSlot?.audioUrl ? selectedSlot.audioUrl : null) ||
      slots.find((s) => s.itemType === 'speech' && s.audioUrl)?.audioUrl ||
      slots.find((s) => s.audioUrl)?.audioUrl ||
      ttsLibrary[0]?.audioUrl ||
      renderedUrl;

    if (!candidateAudioUrl) {
      await handleRenderMaster(true);
      return;
    }

    try {
      setIsAuditioningFx(true);
      const handle = await playClipWithLiveEffects(candidateAudioUrl, studioEffects, () => {
        fxAuditionStopRef.current = null;
        setIsAuditioningFx(false);
      });
      fxAuditionStopRef.current = handle.stop;
    } catch (err) {
      setIsAuditioningFx(false);
      onStudioError(err instanceof Error ? err.message : 'Không thể nghe thử hiệu ứng trên tệp âm thanh này.');
    }
  };

  const handleRenderMaster = async (autoPlayAfter = false) => {
    onStudioError('');
    setIsRendering(true);
    try {
      const preparedSlots = await onMixAllMissingSpeech();
      const mixed = await renderFullStudioProgramWav({
        slots: preparedSlots,
        tracks,
        bgmPreset,
        customBgmUrl,
        bgmVolumePct: bgmVolume,
        voiceVolumePct: voiceVolume,
        gapMs,
        effects: studioEffects,
      });
      setRenderedUrl(mixed.dataUrl);
      setRenderDirty(false);
      onExportSuccess(mixed.dataUrl, mixed.durationSec);

      if (autoPlayAfter && previewAudioRef.current) {
        previewAudioRef.current.src = mixed.dataUrl;
        previewAudioRef.current.currentTime = playheadSec < mixed.durationSec ? playheadSec : 0;
        await previewAudioRef.current.play();
        setIsPlayingTimeline(true);
      }
    } catch (err) {
      onStudioError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRendering(false);
    }
  };

  const handleTogglePlayTimeline = async () => {
    const a = previewAudioRef.current;
    if (!a) return;
    if (isPlayingTimeline) {
      a.pause();
      setIsPlayingTimeline(false);
      return;
    }
    if (!renderedUrl || renderDirty) {
      await handleRenderMaster(true);
      return;
    }
    if (!a.src || a.src !== renderedUrl) a.src = renderedUrl;
    if (playheadSec < (a.duration || layout.totalDurationSec)) {
      a.currentTime = playheadSec;
    }
    try {
      await a.play();
      setIsPlayingTimeline(true);
    } catch {
      onStudioError('Không thể phát âm thanh thử. Hãy thử bấm Hòa âm & Xuất Master.');
    }
  };

  const handleStopTimeline = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
    }
    setIsPlayingTimeline(false);
    setPlayheadSec(0);
  };

  const handleRulerSeek = (ev: React.MouseEvent<HTMLDivElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const x = Math.max(0, ev.clientX - rect.left);
    const sec = Math.min(timelineDurationSec, x / pxPerSec);
    setPlayheadSec(sec);
    if (previewAudioRef.current && renderedUrl && !renderDirty) {
      previewAudioRef.current.currentTime = Math.min(previewAudioRef.current.duration || sec, sec);
    }
  };

  const rulerTicks = useMemo(() => {
    const step = zoomPct >= 140 ? 2 : zoomPct >= 80 ? 5 : 10;
    const list: number[] = [];
    for (let t = 0; t <= timelineDurationSec; t += step) list.push(t);
    return list;
  }, [timelineDurationSec, zoomPct]);

  const filteredMusic = useMemo(
    () =>
      musicFilter === 'all'
        ? musicCollection
        : musicCollection.filter((m) => m.category === musicFilter),
    [musicCollection, musicFilter]
  );

  const musicCategoryLabel = (cat: MusicCategory) =>
    cat === 'intro' ? 'Nhạc dạo đầu' : cat === 'outro' ? 'Nhạc dạo cuối' : 'Nhạc nền';

  return (
    <div className="space-y-4">
      <audio
        ref={previewAudioRef}
        src={renderedUrl ?? undefined}
        onEnded={() => setIsPlayingTimeline(false)}
      />
      <audio
        ref={assetPreviewAudioRef}
        onEnded={() => setPreviewClipId(null)}
      />

      <input
        ref={trackFileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void addAudioFilesToTrack(e.target.files, uploadTargetTrackRef.current || activeTrack.id);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={multiFileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void addAudioFilesToTrack(e.target.files, activeTrack.id);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={collectMusicInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleCollectMusicFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* 1. BÀN ĐIỀU KHIỂN PHÒNG THU CHUYÊN NGHIỆP (SLATE-NAVY BROADCAST CONSOLE) */}
      <div className="rounded-2xl bg-gradient-to-r from-[#132238] via-[#1B2F4D] to-[#132238] border border-[#2B4368] shadow-[0_8px_24px_rgba(15,23,42,0.14)] text-white overflow-hidden">
        {/* Hàng trên: Tên chương trình + Đồng hồ LED + VU Meter + REC */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-[230px]">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#DC2626] to-[#991B1B] border border-[#FCD34D]/55 shadow-sm flex items-center justify-center shrink-0">
              <Disc3 className={`w-5 h-5 text-[#FDE68A] ${isPlayingTimeline || isRecordingMic ? 'animate-spin' : ''}`} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#93C5FD]">
                Dự án phòng thu truyền thanh
              </div>
              <input
                type="text"
                value={programTitle}
                onChange={(e) => onProgramTitleChange(e.target.value)}
                className="w-full bg-transparent hover:bg-white/8 focus:bg-white/12 px-1.5 py-0.5 -ml-1.5 rounded text-sm sm:text-base font-bold text-white border border-transparent focus:border-[#FCD34D] focus:outline-none"
              />
            </div>
          </div>

          {/* Đồng hồ Timecode + VU Meter trực tiếp */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="px-3.5 py-2 rounded-xl bg-[#0B1524] border border-[#334E73] flex items-center gap-3">
              <div className="font-mono text-base sm:text-lg font-bold tracking-tight text-[#FCD34D] tabular-nums">
                {formatTimecode(playheadSec)}
                <span className="text-xs text-[#94A3B8] font-medium ml-1.5">
                  / {formatTimecode(studioOutputDur > 0 && !renderDirty ? studioOutputDur : layout.totalDurationSec)}
                </span>
              </div>
              <div className="hidden sm:block h-5 w-px bg-white/15" />
              <div className="hidden sm:flex flex-col gap-0.5">
                <span className="text-[9px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {isRecordingMic ? 'MIC IN' : 'MASTER OUT'}
                </span>
                <StudioVuMeter level={vuLevel} isRecording={isRecordingMic} />
              </div>
            </div>

            <button
              type="button"
              onClick={handleToggleMicRecord}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition-all shadow-sm ${
                isRecordingMic
                  ? 'bg-[#EF4444] text-white ring-2 ring-[#FCA5A5]'
                  : 'bg-gradient-to-r from-[#DC2626] to-[#B91C1C] hover:brightness-110 text-white border border-[#FCD34D]/45'
              }`}
            >
              {isRecordingMic ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-4 h-4 text-[#FDE68A]" />}
              <span className="tabular-nums">
                {isRecordingMic
                  ? `Đang thu ${String(Math.floor(micRecSec / 60)).padStart(2, '0')}:${String(micRecSec % 60).padStart(2, '0')}`
                  : 'Thu âm Mic'}
              </span>
            </button>
          </div>
        </div>

        {/* Hàng Transport chuyên nghiệp */}
        <div className="px-4 sm:px-5 py-2.5 bg-[#0F1C2E] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleStopTimeline}
              title="Về đầu 00:00"
              className="p-2 rounded-lg bg-white/8 hover:bg-white/15 text-[#FCD34D] cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleTogglePlayTimeline}
              disabled={isRendering}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-[#FBBF24] to-[#F59E0B] hover:brightness-105 text-[#111827] text-xs font-extrabold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-all shadow-xs"
            >
              {isPlayingTimeline ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>
                {isRendering
                  ? 'Đang hòa âm...'
                  : isPlayingTimeline
                  ? 'Tạm dừng'
                  : renderDirty
                  ? 'Hòa âm & Phát thử'
                  : 'Phát Timeline'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleStopTimeline}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-semibold text-[#E2E8F0] cursor-pointer transition-colors whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Dừng</span>
            </button>

            <div className="hidden sm:block h-5 w-px bg-white/15 mx-0.5" />

            <button
              type="button"
              onClick={handleSplitSelectedAtPlayhead}
              disabled={!selectedSlot}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-white/8 hover:bg-white/16 text-[#FDE68A] text-xs font-semibold disabled:opacity-35 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Cắt đôi</span>
            </button>
            <button
              type="button"
              onClick={handleDuplicateSelected}
              disabled={!selectedSlot}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-white/8 hover:bg-white/16 text-[#E2E8F0] text-xs font-semibold disabled:opacity-35 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Nhân đôi</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddTrack()}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-white/8 hover:bg-white/16 text-[#6EE7B7] text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>+ Rãnh mới</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 text-xs text-[#CBD5E1]">
              <ZoomIn className="w-3.5 h-3.5 text-[#38BDF8]" />
              <input
                type="range"
                min={50}
                max={240}
                step={10}
                value={zoomPct}
                onChange={(e) => setZoomPct(Number(e.target.value))}
                className="w-20 accent-[#38BDF8]"
                aria-label="Thu phóng thước thời gian"
              />
              <span className="font-mono tabular-nums w-9 text-right text-[#E0F2FE]">{zoomPct}%</span>
            </div>

            <button
              type="button"
              onClick={() => handleRenderMaster(false)}
              disabled={isRendering}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold disabled:opacity-55 cursor-pointer whitespace-nowrap transition-colors shadow-xs"
            >
              <Volume2 className="w-4 h-4" />
              <span>{isRendering ? 'Đang xuất...' : 'Xuất Master WAV'}</span>
            </button>

            {renderedUrl && (
              <>
                <a
                  href={renderedUrl}
                  download={`${(programTitle || 'chuong_trinh').replace(/\s+/g, '_')}.wav`}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#FDE68A] text-xs font-bold transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Tải WAV</span>
                </a>
                <button
                  type="button"
                  onClick={onSendToRadio}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#FCD34D] hover:bg-[#FDE68A] text-[#0F172A] text-xs font-extrabold cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>Sang Phát tin</span>
                </button>
              </>
            )}
          </div>
        </div>

        {studioError && (
          <div className="px-4 py-2 bg-[#7F1D1D] border-t border-[#F87171]/40 text-xs text-[#FEE2E2]">
            {studioError}
          </div>
        )}
      </div>

      {/* 2. BÀN TIMELINE ĐA RÃNH CHUẨN PHÒNG THU (CLEAN SLATE DAW WORKSPACE) */}
      <div className="rounded-2xl bg-[#0F172A] border border-[#334155] shadow-[0_8px_24px_rgba(15,23,42,0.12)] overflow-hidden">
        <div className="px-4 py-2.5 bg-[#1E293B] border-b border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-bold text-[#F8FAFC] flex items-center gap-2">
            <Sliders className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>Bàn dựng đa rãnh ({tracks.length} rãnh · {slots.length} clip âm thanh)</span>
          </div>
          <div className="text-[#94A3B8] text-[11px]">
            Kéo thả file MP3/WAV trực tiếp vào rãnh · Kéo clip trái/phải đổi mốc giờ, lên/xuống đổi rãnh
          </div>
        </div>

        <div className="flex overflow-hidden">
          {/* CỘT TRÁI: MIXER TỪNG RÃNH */}
          <div className="w-[260px] sm:w-[290px] shrink-0 border-r border-[#334155] bg-[#162033]">
            <div className="h-8 px-3 border-b border-white/10 bg-[#0F172A] flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#94A3B8]">
              <span>RÃNH MIXER</span>
              <span>+ FILE · M · S</span>
            </div>

            {tracks.map((tr, trackIdx) => {
              const toneStyle = TONE_STYLES[tr.tone] ?? TONE_STYLES.slate;
              const audible = isTrackAudible(tr.id);
              const isActive = tr.id === activeTrackId;

              return (
                <div
                  key={tr.id}
                  onClick={() => setActiveTrackId(tr.id)}
                  style={{ height: `${TRACK_ROW_HEIGHT}px` }}
                  className={`relative px-3 py-2 border-b border-white/8 flex flex-col justify-between transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#22324F]'
                      : audible
                      ? 'bg-[#162033] hover:bg-[#1C2940]'
                      : 'bg-[#0F172A] opacity-55'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold shrink-0 tabular-nums ${toneStyle.badgeBg}`}
                      >
                        R{trackIdx + 1}
                      </span>
                      <input
                        type="text"
                        value={tr.label}
                        onChange={(e) => handleRenameTrack(tr.id, e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        title="Bấm để đổi tên rãnh"
                        className="min-w-0 flex-1 bg-transparent hover:bg-white/10 focus:bg-[#0F172A] px-1 py-0.5 rounded text-xs font-bold text-[#F8FAFC] border border-transparent focus:border-[#38BDF8] focus:outline-none truncate"
                      />
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          uploadTargetTrackRef.current = tr.id;
                          setActiveTrackId(tr.id);
                          trackFileInputRef.current?.click();
                        }}
                        title={`Thêm file âm thanh vào ${tr.label}`}
                        className="inline-flex items-center gap-0.5 px-1.5 h-6 rounded bg-white/10 hover:bg-white/20 border border-[#38BDF8]/45 text-[10px] font-bold text-[#BAE6FD] cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3 h-3" />
                        <span>File</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleTrackMute(tr.id);
                        }}
                        title="Tắt tiếng rãnh (Mute)"
                        className={`w-6 h-6 rounded text-[10px] font-extrabold border cursor-pointer transition-colors ${
                          tr.muted
                            ? 'bg-[#EF4444] text-white border-[#FCA5A5]'
                            : 'bg-white/8 text-[#CBD5E1] border-white/15 hover:bg-white/16'
                        }`}
                      >
                        M
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleTrackSolo(tr.id);
                        }}
                        title="Nghe riêng rãnh này (Solo)"
                        className={`w-6 h-6 rounded text-[10px] font-extrabold border cursor-pointer transition-colors ${
                          tr.solo
                            ? 'bg-[#F59E0B] text-[#0F172A] border-[#FDE68A]'
                            : 'bg-white/8 text-[#CBD5E1] border-white/15 hover:bg-white/16'
                        }`}
                      >
                        S
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <Volume2 className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                    <input
                      type="range"
                      min={0}
                      max={150}
                      value={tr.volumePct}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => updateTrackVolume(tr.id, Number(e.target.value))}
                      className="flex-1 accent-[#38BDF8]"
                      aria-label={`Âm lượng ${tr.label}`}
                    />
                    <span className="text-[11px] font-mono font-bold text-[#E0F2FE] tabular-nums w-9 text-right">
                      {tr.volumePct}%
                    </span>
                    {tracks.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteTrack(tr.id);
                        }}
                        title="Xóa rãnh này"
                        className="p-1 rounded text-[#94A3B8] hover:text-[#FCA5A5] hover:bg-white/10 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            <div className="p-2.5 bg-[#0F172A]">
              <button
                type="button"
                onClick={() => handleAddTrack()}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-dashed border-[#38BDF8]/50 bg-white/5 hover:bg-white/12 text-[#BAE6FD] text-xs font-bold cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Thêm rãnh âm thanh mới</span>
              </button>
            </div>
          </div>

          {/* CỘT PHẢI: THƯỚC THỜI GIAN + CÁC LÀN RÃNH */}
          <div className="flex-1 overflow-x-auto bg-[#0B1220] relative">
            <div style={{ width: `${timelineWidthPx}px` }} className="relative select-none">
              <div
                onClick={handleRulerSeek}
                className="h-8 border-b border-white/10 bg-[#131E33] relative cursor-pointer"
              >
                {rulerTicks.map((sec) => (
                  <div
                    key={sec}
                    style={{ left: `${sec * pxPerSec}px` }}
                    className="absolute top-0 bottom-0 border-l border-white/15 pl-1.5 flex items-center text-[10px] font-mono font-semibold text-[#94A3B8] tabular-nums"
                  >
                    {formatTimecode(sec).slice(0, 5)}
                  </div>
                ))}
              </div>

              {tracks.map((tr, laneIndex) => {
                const toneStyle = TONE_STYLES[tr.tone] ?? TONE_STYLES.slate;
                const audible = isTrackAudible(tr.id);
                const lanePlacements = layout.placements.filter((p) => p.trackKey === tr.id);
                const isDropTarget = dragOverTrackId === tr.id;

                return (
                  <div
                    key={tr.id}
                    style={{ height: `${TRACK_ROW_HEIGHT}px` }}
                    onClick={(ev) => {
                      setActiveTrackId(tr.id);
                      handleRulerSeek(ev);
                    }}
                    onDragOver={(ev) => {
                      ev.preventDefault();
                      setDragOverTrackId(tr.id);
                    }}
                    onDragLeave={() => {
                      setDragOverTrackId((prev) => (prev === tr.id ? null : prev));
                    }}
                    onDrop={(ev) => {
                      ev.preventDefault();
                      setDragOverTrackId(null);
                      if (ev.dataTransfer.files && ev.dataTransfer.files.length > 0) {
                        const rect = ev.currentTarget.getBoundingClientRect();
                        const dropX = Math.max(0, ev.clientX - rect.left);
                        const dropSec = Math.max(0, Math.round((dropX / pxPerSec) * 10) / 10);
                        void addAudioFilesToTrack(ev.dataTransfer.files, tr.id, dropSec);
                      }
                    }}
                    className={`border-b border-white/8 relative transition-colors ${
                      isDropTarget
                        ? 'bg-[#1E3A5F] ring-2 ring-inset ring-[#38BDF8]'
                        : audible
                        ? laneIndex % 2 === 0
                          ? 'bg-[#0F172A]'
                          : 'bg-[#142036]'
                        : 'bg-[#0A101D] opacity-45'
                    }`}
                  >
                    {rulerTicks.map((sec) => (
                      <div
                        key={sec}
                        style={{ left: `${sec * pxPerSec}px` }}
                        className="absolute top-0 bottom-0 border-l border-white/6 pointer-events-none"
                      />
                    ))}

                    {lanePlacements.length === 0 && (
                      <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                        <span className="text-[11px] text-[#64748B] italic">
                          {isDropTarget
                            ? 'Thả tệp âm thanh vào rãnh này...'
                            : 'Chọn giọng từ Mục 1, nhạc từ Kho sưu tầm bên dưới hoặc kéo thả MP3/WAV vào đây'}
                        </span>
                      </div>
                    )}

                    {lanePlacements.map((p) => {
                      const slot = slots.find((s) => s.id === p.slotId);
                      if (!slot) return null;
                      const isSelected = slot.id === selectedSlotId;
                      const isBeingDragged = draggingClip?.slotId === slot.id;
                      const widthPx = Math.max(82, p.effectiveDurSec * pxPerSec);
                      const peaks =
                        slot.waveformPeaks && slot.waveformPeaks.length > 0
                          ? slot.waveformPeaks
                          : slot.itemType === 'intro_music'
                          ? getDefaultChimePeaks('opening', 32)
                          : slot.itemType === 'outro_music'
                          ? getDefaultChimePeaks('closing', 32)
                          : slot.itemType === 'bgm_music'
                          ? getBgmPreviewPeaks(slot.bgmPresetId || 'ceremonial', 48)
                          : Array.from({ length: 36 }, (_, idx) =>
                              slot.audioUrl ? 0.35 + 0.45 * Math.abs(Math.sin(idx * 0.7)) : 0.18
                            );

                      return (
                        <div
                          key={slot.id}
                          role="button"
                          tabIndex={0}
                          onMouseDown={(ev) => {
                            if (ev.button !== 0) return;
                            ev.stopPropagation();
                            setSelectedSlotId(slot.id);
                            setActiveTrackId(tr.id);
                            setDraggingClip({
                              slotId: slot.id,
                              startClientX: ev.clientX,
                              startClientY: ev.clientY,
                              origStartSec: p.startSec,
                              origTrackIndex: laneIndex,
                            });
                          }}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setSelectedSlotId(slot.id);
                            setActiveTrackId(tr.id);
                          }}
                          style={{
                            left: `${p.startSec * pxPerSec}px`,
                            width: `${widthPx}px`,
                          }}
                          className={`absolute top-1.5 bottom-1.5 rounded-lg border ${toneStyle.clipBg} ${
                            isSelected
                              ? 'border-[#FDE047] ring-2 ring-[#FACC15] shadow-[0_6px_18px_rgba(0,0,0,0.45)] z-10'
                              : `${toneStyle.clipBorder} opacity-94 hover:opacity-100`
                          } ${isBeingDragged ? 'cursor-grabbing scale-[1.01] z-20' : 'cursor-grab'} px-2.5 py-1 text-left flex flex-col justify-between overflow-hidden transition-shadow`}
                        >
                          <div className={`flex items-center justify-between gap-1.5 text-[11px] font-bold ${toneStyle.activeText}`}>
                            <span className="truncate">{slot.title}</span>
                            <span className="font-mono text-[10px] tabular-nums shrink-0 opacity-90">
                              {p.effectiveDurSec.toFixed(1)}s
                            </span>
                          </div>
                          <ClipWaveformSvg peaks={peaks} color={toneStyle.waveColor} />
                          <div className={`flex items-center justify-between gap-1 text-[9px] ${toneStyle.activeText} opacity-85`}>
                            <span className="truncate">
                              {slot.audioName
                                ? slot.audioName
                                : slot.itemType === 'speech'
                                ? 'Sẽ tự tạo giọng đọc khi hòa âm'
                                : 'Âm thanh dựng sẵn'}
                            </span>
                            <span className="font-mono tabular-nums shrink-0">
                              @{formatTimecode(p.startSec).slice(0, 5)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              <div className="h-[52px] bg-[#0B1220] px-4 flex items-center text-[11px] text-[#94A3B8]">
                Mẹo phòng thu: Bấm nút Thu âm Mic trên thanh điều khiển để thu giọng nói trực tiếp vào rãnh đang chọn ({activeTrack?.label}).
              </div>

              {/* Kim Playhead sáng vàng-đỏ */}
              <div
                style={{ left: `${playheadSec * pxPerSec}px` }}
                className="absolute top-0 bottom-0 w-[2px] bg-[#FACC15] shadow-[0_0_8px_rgba(250,204,21,0.85)] z-30 pointer-events-none"
              >
                <div className="w-3 h-3 -ml-[5px] bg-[#EF4444] border border-[#FDE047] rotate-45 -mt-0.5" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. BỘ LỌC HIỆU ỨNG ÂM THANH PHÁT THANH (REVERB · ECHO · COMPRESSOR) — NỀN SÁNG THOÁNG DỄ CHỈNH */}
      <section className="bg-white border border-[#DCE5F0] rounded-2xl shadow-xs overflow-hidden">
        <div className="px-4 sm:px-5 py-3 bg-gradient-to-r from-[#F8FAFC] via-[#FFFFFF] to-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setFxRackOpen((v) => !v)}
              className="inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold text-[#0F172A] hover:text-[#B91C1C] cursor-pointer transition-colors"
            >
              <span className="w-8 h-8 rounded-xl bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] flex items-center justify-center">
                <Sliders className="w-4 h-4" />
              </span>
              <span>Bộ lọc hiệu ứng phát thanh (Compressor · Reverb · Echo)</span>
              <span className="text-[11px] font-semibold text-[#64748B]">
                {fxRackOpen ? '▾ Thu gọn' : '▸ Mở rộng'}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                setStudioEffects((prev) => ({
                  ...prev,
                  enabled: !prev.enabled,
                  presetId: !prev.enabled ? (prev.presetId === 'dry' ? 'broadcast' : prev.presetId) : 'dry',
                }))
              }
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                studioEffects.enabled
                  ? 'bg-[#0F766E] text-white shadow-xs'
                  : 'bg-[#E2E8F0] text-[#475569] hover:bg-[#CBD5E1]'
              }`}
            >
              {studioEffects.enabled ? 'Đang bật FX' : 'Đang tắt FX'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(Object.keys(STUDIO_EFFECTS_PRESETS) as Array<Exclude<StudioEffectsPresetId, 'custom'>>).map(
              (presetKey) => {
                const preset = STUDIO_EFFECTS_PRESETS[presetKey];
                const active = studioEffects.presetId === presetKey;
                return (
                  <button
                    key={presetKey}
                    type="button"
                    title={preset.description}
                    onClick={() => handleSelectEffectsPreset(presetKey)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap border ${
                      active
                        ? 'bg-[#1E3A5F] text-white border-[#1E3A5F] shadow-xs'
                        : 'bg-[#F8FAFC] text-[#334155] border-[#DCE5F0] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              }
            )}

            <div className="hidden sm:block h-4 w-px bg-[#CBD5E1] mx-1" />

            <div className="inline-flex items-center p-0.5 rounded-lg bg-[#F1F5F9] border border-[#DCE5F0] text-[11px]">
              <button
                type="button"
                onClick={() => setStudioEffects((prev) => ({ ...prev, applyTarget: 'voice' }))}
                className={`px-2.5 py-1 rounded-md font-bold cursor-pointer whitespace-nowrap transition-colors ${
                  studioEffects.applyTarget === 'voice'
                    ? 'bg-[#B91C1C] text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                Chỉ giọng đọc
              </button>
              <button
                type="button"
                onClick={() => setStudioEffects((prev) => ({ ...prev, applyTarget: 'master' }))}
                className={`px-2.5 py-1 rounded-md font-bold cursor-pointer whitespace-nowrap transition-colors ${
                  studioEffects.applyTarget === 'master'
                    ? 'bg-[#B91C1C] text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                Toàn bản mix
              </button>
            </div>

            <button
              type="button"
              onClick={handleToggleAuditionFx}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                isAuditioningFx
                  ? 'bg-[#DC2626] text-white shadow-xs'
                  : 'bg-[#FFFBEB] hover:bg-[#FEF3C7] text-[#B45309] border border-[#FCD34D]'
              }`}
            >
              {isAuditioningFx ? <Square className="w-3 h-3 fill-current" /> : <Headphones className="w-3.5 h-3.5" />}
              <span>{isAuditioningFx ? 'Dừng thử' : 'Nghe thử FX'}</span>
            </button>
          </div>
        </div>

        {fxRackOpen && (
          <div
            className={`p-4 sm:p-5 grid grid-cols-1 md:grid-cols-3 gap-4 transition-opacity ${
              studioEffects.enabled ? 'opacity-100' : 'opacity-45 pointer-events-none'
            }`}
          >
            {/* 1. COMPRESSOR + ĐỘ ẤM PHÁT THANH (EMERALD) */}
            <div className="rounded-xl bg-[#F0FDF9] border border-[#B8EFE0] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold text-[#0F766E]">Compressor · Nén phát thanh</div>
                  <div className="text-[11px] text-[#475569]">Giữ âm lượng đều, giọng dày và ấm</div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setStudioEffects((prev) => ({
                      ...prev,
                      presetId: 'custom',
                      compressor: { ...prev.compressor, enabled: !prev.compressor.enabled },
                    }))
                  }
                  className={`px-2.5 py-0.5 rounded-md text-[10px] font-extrabold cursor-pointer transition-colors ${
                    studioEffects.compressor.enabled
                      ? 'bg-[#0F766E] text-white'
                      : 'bg-[#E2E8F0] text-[#64748B]'
                  }`}
                >
                  {studioEffects.compressor.enabled ? 'BẬT' : 'TẮT'}
                </button>
              </div>

              <div className="space-y-2.5 text-[11px]">
                <div>
                  <div className="flex justify-between text-[#334155] font-semibold mb-0.5">
                    <span>Độ trầm ấm giọng (Warmth)</span>
                    <span className="font-mono tabular-nums font-bold text-[#0F766E]">
                      +{studioEffects.warmthDb.toFixed(1)} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={6}
                    step={0.5}
                    value={studioEffects.warmthDb}
                    onChange={(e) =>
                      setStudioEffects((prev) => ({
                        ...prev,
                        presetId: 'custom',
                        warmthDb: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#0F766E]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[#334155] font-semibold mb-0.5">
                    <span>Ngưỡng nén (Threshold)</span>
                    <span className="font-mono tabular-nums font-bold text-[#0F766E]">
                      {studioEffects.compressor.thresholdDb} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-40}
                    max={-6}
                    step={1}
                    value={studioEffects.compressor.thresholdDb}
                    onChange={(e) =>
                      setStudioEffects((prev) => ({
                        ...prev,
                        presetId: 'custom',
                        compressor: { ...prev.compressor, enabled: true, thresholdDb: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#0F766E]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between text-[#334155] font-semibold mb-0.5">
                      <span>Tỉ lệ (Ratio)</span>
                      <span className="font-mono tabular-nums font-bold text-[#0F766E]">
                        {studioEffects.compressor.ratio.toFixed(1)}:1
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1.5}
                      max={12}
                      step={0.5}
                      value={studioEffects.compressor.ratio}
                      onChange={(e) =>
                        setStudioEffects((prev) => ({
                          ...prev,
                          presetId: 'custom',
                          compressor: { ...prev.compressor, enabled: true, ratio: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-[#0F766E]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[#334155] font-semibold mb-0.5">
                      <span>Bù lực (Gain)</span>
                      <span className="font-mono tabular-nums font-bold text-[#0F766E]">
                        +{studioEffects.compressor.makeupGainDb.toFixed(1)} dB
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={10}
                      step={0.5}
                      value={studioEffects.compressor.makeupGainDb}
                      onChange={(e) =>
                        setStudioEffects((prev) => ({
                          ...prev,
                          presetId: 'custom',
                          compressor: { ...prev.compressor, enabled: true, makeupGainDb: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-[#0F766E]"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* 2. REVERB — ĐỘ VANG PHÒNG THU (SAPPHIRE) */}
            <div className="rounded-xl bg-[#F0F6FF] border border-[#C5DCFD] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold text-[#1D4ED8]">Reverb · Độ vang phòng thu</div>
                  <div className="text-[11px] text-[#475569]">Tạo không gian âm thanh mượt, sâu</div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setStudioEffects((prev) => ({
                      ...prev,
                      presetId: 'custom',
                      reverb: { ...prev.reverb, enabled: !prev.reverb.enabled },
                    }))
                  }
                  className={`px-2.5 py-0.5 rounded-md text-[10px] font-extrabold cursor-pointer transition-colors ${
                    studioEffects.reverb.enabled
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#E2E8F0] text-[#64748B]'
                  }`}
                >
                  {studioEffects.reverb.enabled ? 'BẬT' : 'TẮT'}
                </button>
              </div>

              <div className="space-y-2.5 text-[11px]">
                <div>
                  <div className="flex justify-between text-[#334155] font-semibold mb-0.5">
                    <span>Mức độ vang (Wet Mix)</span>
                    <span className="font-mono tabular-nums font-bold text-[#1D4ED8]">
                      {studioEffects.reverb.mixPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={60}
                    step={1}
                    value={studioEffects.reverb.mixPct}
                    onChange={(e) =>
                      setStudioEffects((prev) => ({
                        ...prev,
                        presetId: 'custom',
                        reverb: { ...prev.reverb, enabled: Number(e.target.value) > 0, mixPct: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#2563EB]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[#334155] font-semibold mb-0.5">
                    <span>Độ ngân phòng (Decay)</span>
                    <span className="font-mono tabular-nums font-bold text-[#1D4ED8]">
                      {studioEffects.reverb.decaySec.toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={3.0}
                    step={0.1}
                    value={studioEffects.reverb.decaySec}
                    onChange={(e) =>
                      setStudioEffects((prev) => ({
                        ...prev,
                        presetId: 'custom',
                        reverb: { ...prev.reverb, enabled: true, decaySec: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#2563EB]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[#334155] font-semibold mb-0.5">
                    <span>Âm sắc đuôi vang (Ấm ↔ Sáng)</span>
                    <span className="font-mono tabular-nums font-bold text-[#1D4ED8]">
                      {(studioEffects.reverb.dampingHz / 1000).toFixed(1)} kHz
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1800}
                    max={6000}
                    step={100}
                    value={studioEffects.reverb.dampingHz}
                    onChange={(e) =>
                      setStudioEffects((prev) => ({
                        ...prev,
                        presetId: 'custom',
                        reverb: { ...prev.reverb, enabled: true, dampingHz: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#2563EB]"
                  />
                </div>
              </div>
            </div>

            {/* 3. ECHO — TIẾNG VỌNG / DELAY (WARM AMBER) */}
            <div className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold text-[#B45309]">Echo · Tiếng vọng truyền thanh</div>
                  <div className="text-[11px] text-[#475569]">Âm dội êm nhẹ phù hợp loa hội trường</div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setStudioEffects((prev) => ({
                      ...prev,
                      presetId: 'custom',
                      echo: { ...prev.echo, enabled: !prev.echo.enabled },
                    }))
                  }
                  className={`px-2.5 py-0.5 rounded-md text-[10px] font-extrabold cursor-pointer transition-colors ${
                    studioEffects.echo.enabled
                      ? 'bg-[#D97706] text-white'
                      : 'bg-[#E2E8F0] text-[#64748B]'
                  }`}
                >
                  {studioEffects.echo.enabled ? 'BẬT' : 'TẮT'}
                </button>
              </div>

              <div className="space-y-2.5 text-[11px]">
                <div>
                  <div className="flex justify-between text-[#334155] font-semibold mb-0.5">
                    <span>Cường độ vọng (Mix)</span>
                    <span className="font-mono tabular-nums font-bold text-[#B45309]">
                      {studioEffects.echo.mixPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={45}
                    step={1}
                    value={studioEffects.echo.mixPct}
                    onChange={(e) =>
                      setStudioEffects((prev) => ({
                        ...prev,
                        presetId: 'custom',
                        echo: { ...prev.echo, enabled: Number(e.target.value) > 0, mixPct: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#D97706]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[#334155] font-semibold mb-0.5">
                    <span>Độ trễ tiếng vọng (Delay)</span>
                    <span className="font-mono tabular-nums font-bold text-[#B45309]">
                      {studioEffects.echo.delayMs} ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min={80}
                    max={450}
                    step={10}
                    value={studioEffects.echo.delayMs}
                    onChange={(e) =>
                      setStudioEffects((prev) => ({
                        ...prev,
                        presetId: 'custom',
                        echo: { ...prev.echo, enabled: true, delayMs: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#D97706]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[#334155] font-semibold mb-0.5">
                    <span>Độ lặp lại (Feedback)</span>
                    <span className="font-mono tabular-nums font-bold text-[#B45309]">
                      {studioEffects.echo.feedbackPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={55}
                    step={1}
                    value={studioEffects.echo.feedbackPct}
                    onChange={(e) =>
                      setStudioEffects((prev) => ({
                        ...prev,
                        presetId: 'custom',
                        echo: { ...prev.echo, enabled: true, feedbackPct: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#D97706]"
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 4. KHO TÀI NGUYÊN PHÒNG THU (GIỌNG MỤC 1 + SƯU TẦM NHẠC + FILE) & TRÌNH CHỈNH SỬA CLIP */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* CỘT TRÁI (6 CỘT): KHO GIỌNG NÓI MỤC 1 + SƯU TẦM NHẠC NỀN / NHẠC DẠO + FILE */}
        <section className="xl:col-span-6 bg-white border border-[#DCE5F0] rounded-2xl shadow-xs p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-[#0F172A] flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center">
                <Headphones className="w-4 h-4" />
              </span>
              <span>Kho âm thanh đưa vào rãnh</span>
            </h3>

            <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-xl border border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setDockTab('tts')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  dockTab === 'tts'
                    ? 'bg-[#1E3A5F] text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                Giọng nói Mục 1 ({ttsLibrary.length})
              </button>
              <button
                type="button"
                onClick={() => setDockTab('music')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  dockTab === 'music'
                    ? 'bg-[#1E3A5F] text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                Sưu tầm nhạc ({musicCollection.length})
              </button>
              <button
                type="button"
                onClick={() => setDockTab('files')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  dockTab === 'files'
                    ? 'bg-[#1E3A5F] text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                File &amp; Bản tin
              </button>
            </div>
          </div>

          {/* TAB 1: CHỌN FILE GIỌNG NÓI ĐÃ CHUYỂN TỪ MỤC 1 */}
          {dockTab === 'tts' && (
            <motion.div
              key="dock-tts"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="space-y-3 flex-1"
            >
              <div className="text-xs text-[#64748B] leading-relaxed">
                Các file giọng đọc bạn đã chuyển đổi ở mục <strong className="text-[#0F172A]">01. Chuyển văn bản thành giọng nói</strong> sẽ tự động hiển thị tại đây để cho thẳng vào rãnh phòng thu.
              </div>

              {ttsLibrary.length === 0 ? (
                <div className="py-10 px-4 text-center rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] space-y-2.5">
                  <Waves className="w-6 h-6 mx-auto text-[#2563EB]" />
                  <p className="text-xs font-semibold text-[#0F172A]">
                    Chưa có file giọng nói nào từ Mục 01.
                  </p>
                  <button
                    type="button"
                    onClick={onGoToTts}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    <Mic className="w-3.5 h-3.5 text-[#FDE68A]" />
                    <span>Sang Mục 01 để chuyển văn bản thành giọng nói</span>
                  </button>
                </div>
              ) : (
                <div className="border border-[#E2E8F0] rounded-xl divide-y divide-[#EEF2F6] max-h-[290px] overflow-y-auto">
                  {ttsLibrary.map((clip) => (
                    <div
                      key={clip.id}
                      className="p-3.5 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-[#0F172A] truncate">{clip.title}</div>
                        <div className="text-[11px] text-[#64748B] truncate tabular-nums mt-0.5">
                          {clip.voiceLabel} · {clip.durationSec.toFixed(1)}s · {clip.createdAt}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleAssetPreview(clip.id, clip.audioUrl)}
                          className="p-2 rounded-lg border border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#EFF6FF] hover:text-[#1D4ED8] cursor-pointer transition-colors"
                          title="Nghe thử"
                        >
                          {previewClipId === clip.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleInsertTtsClip(clip)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1E3A5F] hover:bg-[#152B47] text-white text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Cho vào rãnh</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* TAB 2: KHO SƯU TẦM ÂM NHẠC NỀN & NHẠC DẠO */}
          {dockTab === 'music' && (
            <motion.div
              key="dock-music"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="space-y-3 flex-1"
            >
              {/* Thanh lọc loại nhạc & Nút sưu tầm thêm file nhạc mới */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg text-xs border border-[#E2E8F0]">
                  {(
                    [
                      ['all', 'Tất cả'],
                      ['intro', 'Nhạc dạo đầu'],
                      ['bgm', 'Nhạc nền'],
                      ['outro', 'Nhạc dạo cuối'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setMusicFilter(val)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                        musicFilter === val
                          ? 'bg-white text-[#0F172A] shadow-xs'
                          : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <select
                    value={newMusicCategory}
                    onChange={(e) => setNewMusicCategory(e.target.value as MusicCategory)}
                    className="px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#0F172A]"
                    aria-label="Phân loại nhạc sưu tầm"
                  >
                    <option value="intro">Loại: Nhạc dạo đầu</option>
                    <option value="bgm">Loại: Nhạc nền</option>
                    <option value="outro">Loại: Nhạc dạo cuối</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => collectMusicInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <FolderPlus className="w-3.5 h-3.5 text-[#A7F3D0]" />
                    <span>Sưu tầm MP3/WAV</span>
                  </button>
                </div>
              </div>

              <div className="border border-[#E2E8F0] rounded-xl divide-y divide-[#EEF2F6] max-h-[260px] overflow-y-auto">
                {filteredMusic.map((m) => (
                  <div
                    key={m.id}
                    className="p-3.5 flex items-center justify-between gap-2.5 hover:bg-[#F8FAFC] transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#0F172A] truncate flex items-center gap-1.5">
                        <Music className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                        <span className="truncate">{m.title}</span>
                      </div>
                      <div className="text-[11px] text-[#64748B] tabular-nums mt-0.5">
                        {musicCategoryLabel(m.category)} · {m.durationSec}s · {m.description}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {m.audioUrl && (
                        <button
                          type="button"
                          onClick={() => handleToggleAssetPreview(m.id, m.audioUrl)}
                          className="p-2 rounded-lg border border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#EFF6FF] hover:text-[#1D4ED8] cursor-pointer transition-colors"
                          title="Nghe thử"
                        >
                          {previewClipId === m.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleInsertMusicLibraryItem(m)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1E3A5F] hover:bg-[#152B47] text-white text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Cho vào rãnh</span>
                      </button>
                      {!m.isBuiltIn && (
                        <button
                          type="button"
                          onClick={() => onRemoveMusicItem(m.id)}
                          title="Xóa khỏi kho sưu tầm"
                          className="p-2 rounded-lg text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {/* TAB 3: TẢI FILE MÁY TÍNH & NẠP BẢN TIN TỪ MỤC 4 */}
          {dockTab === 'files' && (
            <motion.div
              key="dock-files"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="space-y-3 flex-1"
            >
              <div
                onDragOver={(ev) => ev.preventDefault()}
                onDrop={(ev) => {
                  ev.preventDefault();
                  if (ev.dataTransfer.files && ev.dataTransfer.files.length > 0) {
                    void addAudioFilesToTrack(ev.dataTransfer.files, activeTrack.id);
                  }
                }}
                onClick={() => multiFileInputRef.current?.click()}
                className="rounded-xl border-2 border-dashed border-[#CBD5E1] hover:border-[#2563EB] bg-[#F8FAFC] hover:bg-[#EFF6FF] p-5 text-center cursor-pointer transition-colors space-y-1"
              >
                <Upload className="w-5 h-5 mx-auto text-[#2563EB]" />
                <div className="text-xs font-bold text-[#0F172A]">
                  Bấm chọn hoặc kéo thả nhiều file MP3 / WAV / M4A từ máy
                </div>
                <div className="text-[11px] text-[#64748B]">
                  Sẽ nạp vào rãnh đang chọn: <strong className="text-[#1D4ED8]">{activeTrack?.label}</strong>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTracks(DEFAULT_TRACK_CONFIGS);
                    onSlotsChange(STANDARD_SLOTS);
                    setActiveTrackId('voice');
                    setSelectedSlotId(STANDARD_SLOTS[1].id);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-[#CBD5E1] text-xs font-semibold text-[#0F172A] bg-white hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                >
                  Nạp khung 3 phần chuẩn
                </button>
                <button
                  type="button"
                  onClick={onAiArrangeProgram}
                  disabled={isArranging}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD5E1] text-xs font-semibold text-[#0F172A] bg-[#F8FAFC] hover:bg-[#EFF6FF] hover:border-[#93C5FD] disabled:opacity-50 cursor-pointer transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#D97706]" />
                  <span>{isArranging ? 'Đang sắp xếp...' : 'Tự động dựng khung từ Kho tin'}</span>
                </button>
              </div>

              {bulletins.length > 0 && (
                <div className="pt-3 border-t border-[#EEF2F6] space-y-2">
                  <div className="text-xs font-bold text-[#0F172A]">Bản tin từ Mục 04 (Quản lý tin)</div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {bulletins.slice(0, 8).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => onAddBulletinSlot(b)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#DCE5F0] hover:border-[#2563EB] hover:bg-white text-[#0F172A] text-[11px] font-semibold truncate max-w-full cursor-pointer transition-colors"
                      >
                        + {b.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </section>

        {/* CỘT PHẢI (6 CỘT): TINH CHỈNH CLIP ĐANG CHỌN */}
        <section className="xl:col-span-6 bg-white border border-[#DCE5F0] rounded-2xl shadow-xs p-5 space-y-4">
          {selectedSlot ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EEF2F6]">
                <h3 className="text-sm font-extrabold text-[#0F172A] flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center">
                    <FileAudio className="w-4 h-4" />
                  </span>
                  <span>Tinh chỉnh Clip đang chọn</span>
                </h3>
                <button
                  type="button"
                  onClick={() => onSlotsChange((prev) => prev.filter((s) => s.id !== selectedSlot.id))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#FECACA] text-xs font-semibold text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Xóa clip</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                <div className="md:col-span-5">
                  <label className="block text-xs font-semibold text-[#475569] mb-1.5">Tiêu đề clip</label>
                  <input
                    type="text"
                    value={selectedSlot.title}
                    onChange={(e) => updateSelectedSlot({ title: e.target.value })}
                    className="w-full px-3 py-2 text-xs font-semibold border border-[#CBD5E1] rounded-xl bg-[#F8FAFC] focus:bg-white focus:border-[#2563EB] focus:outline-none text-[#0F172A]"
                  />
                </div>
                <div className="md:col-span-4">
                  <label className="block text-xs font-semibold text-[#475569] mb-1.5">Thuộc rãnh</label>
                  <select
                    value={getSlotTrackKey(selectedSlot)}
                    onChange={(e) => {
                      const nextTr = tracks.find((t) => t.id === e.target.value);
                      updateSelectedSlot({
                        trackId: e.target.value,
                        slotType: nextTr ? nextTr.label : selectedSlot.slotType,
                      });
                      setActiveTrackId(e.target.value);
                    }}
                    className="w-full px-3 py-2 text-xs font-semibold border border-[#CBD5E1] rounded-xl bg-[#F8FAFC] text-[#0F172A]"
                  >
                    {tracks.map((tr, i) => (
                      <option key={tr.id} value={tr.id}>
                        R{i + 1} — {tr.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-[#475569] mb-1.5 tabular-nums">
                    Âm lượng ({selectedSlot.volumePct ?? 100}%)
                  </label>
                  <input
                    type="range"
                    min={10}
                    max={150}
                    value={selectedSlot.volumePct ?? 100}
                    onChange={(e) => updateSelectedSlot({ volumePct: Number(e.target.value) })}
                    className="w-full accent-[#2563EB] mt-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">Mốc vào (s)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={selectedPlacement ? Math.round(selectedPlacement.startSec * 10) / 10 : selectedSlot.startSec ?? 0}
                    onChange={(e) => updateSelectedSlot({ startSec: Math.max(0, Number(e.target.value)) })}
                    className="w-full px-2.5 py-2 text-xs border border-[#CBD5E1] rounded-xl bg-[#F8FAFC] text-[#0F172A] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">Cắt đầu (s)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={selectedSlot.trimStartSec ?? 0}
                    onChange={(e) => updateSelectedSlot({ trimStartSec: Math.max(0, Number(e.target.value)) })}
                    className="w-full px-2.5 py-2 text-xs border border-[#CBD5E1] rounded-xl bg-[#F8FAFC] text-[#0F172A] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">Cắt cuối (0=hết)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={selectedSlot.trimEndSec ?? 0}
                    onChange={(e) => updateSelectedSlot({ trimEndSec: Math.max(0, Number(e.target.value)) })}
                    className="w-full px-2.5 py-2 text-xs border border-[#CBD5E1] rounded-xl bg-[#F8FAFC] text-[#0F172A] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">Fade In (s)</label>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.05}
                    value={selectedSlot.fadeInSec ?? 0.05}
                    onChange={(e) => updateSelectedSlot({ fadeInSec: Math.max(0, Number(e.target.value)) })}
                    className="w-full px-2.5 py-2 text-xs border border-[#CBD5E1] rounded-xl bg-[#F8FAFC] text-[#0F172A] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">Fade Out (s)</label>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.05}
                    value={selectedSlot.fadeOutSec ?? 0.1}
                    onChange={(e) => updateSelectedSlot({ fadeOutSec: Math.max(0, Number(e.target.value)) })}
                    className="w-full px-2.5 py-2 text-xs border border-[#CBD5E1] rounded-xl bg-[#F8FAFC] text-[#0F172A] tabular-nums"
                  />
                </div>
              </div>

              {selectedSlot.itemType === 'speech' && (
                <div>
                  <label className="block text-xs font-semibold text-[#475569] mb-1.5">Lời đọc TTS của clip</label>
                  <textarea
                    rows={3}
                    value={selectedSlot.script}
                    onChange={(e) => updateSelectedSlot({ script: e.target.value })}
                    placeholder="Nhập nội dung để tạo giọng đọc trực tiếp trên clip này..."
                    className="w-full px-3.5 py-2.5 text-xs border border-[#CBD5E1] rounded-xl bg-[#F8FAFC] focus:bg-white focus:border-[#2563EB] focus:outline-none leading-relaxed text-[#0F172A]"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD5E1] text-xs font-semibold text-[#0F172A] bg-white hover:bg-[#F8FAFC] hover:border-[#2563EB]/60 cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>Đổi file âm thanh</span>
                  <input
                    type="file"
                    accept="audio/*,.mp3,.wav,.m4a,.ogg"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) onUploadSlotAudio(selectedSlot.id, f);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>

                {selectedSlot.itemType === 'speech' && (
                  <button
                    type="button"
                    disabled={synthesizingSlotId === selectedSlot.id || !selectedSlot.script.trim()}
                    onClick={() => onSynthesizeSlotAudio(selectedSlot)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#B91C1C] text-white text-xs font-bold hover:bg-[#991B1B] disabled:opacity-45 cursor-pointer transition-colors"
                  >
                    <Mic className="w-3.5 h-3.5 text-[#FDE68A]" />
                    <span>
                      {synthesizingSlotId === selectedSlot.id
                        ? 'Đang tổng hợp giọng...'
                        : 'Tạo giọng đọc TTS'}
                    </span>
                  </button>
                )}

                {selectedSlot.audioName && (
                  <span className="text-xs font-semibold text-[#0F766E] truncate max-w-[230px]">
                    · {selectedSlot.audioName}
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-[#64748B]">
              Bấm chọn một clip trên các rãnh để chỉnh sửa mốc giờ, âm lượng, cắt đầu/cuối và hiệu ứng Fade.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
