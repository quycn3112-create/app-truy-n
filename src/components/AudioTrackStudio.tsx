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
  DEFAULT_TRACK_CONFIGS,
  MusicCategory,
  MusicLibraryItem,
  STANDARD_SLOTS,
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
    clipBg: 'bg-gradient-to-b from-[#B91C24] to-[#7F0E14]',
    clipBorder: 'border-[#F0C860]',
    waveColor: '#FCE59A',
    activeText: 'text-[#FFFDF8]',
    badgeBg: 'bg-[#B91C24] text-[#FCE59A]',
    laneAccent: '#D9383F',
  },
  gold: {
    clipBg: 'bg-gradient-to-b from-[#E5A92A] to-[#B67B11]',
    clipBorder: 'border-[#FFF1BA]',
    waveColor: '#3B080A',
    activeText: 'text-[#2B0608]',
    badgeBg: 'bg-[#D99B26] text-[#2B0608]',
    laneAccent: '#F0B93E',
  },
  amber: {
    clipBg: 'bg-gradient-to-b from-[#0E7490] to-[#155E75]',
    clipBorder: 'border-[#67E8F9]',
    waveColor: '#CFFAFE',
    activeText: 'text-[#F0FDFA]',
    badgeBg: 'bg-[#0E7490] text-[#E0F2FE]',
    laneAccent: '#22D3EE',
  },
  burgundy: {
    clipBg: 'bg-gradient-to-b from-[#881337] to-[#580A23]',
    clipBorder: 'border-[#FDA4AF]',
    waveColor: '#FFE4E6',
    activeText: 'text-[#FFF1F2]',
    badgeBg: 'bg-[#9F1239] text-[#FFE4E6]',
    laneAccent: '#FB7185',
  },
  olive: {
    clipBg: 'bg-gradient-to-b from-[#15803D] to-[#166534]',
    clipBorder: 'border-[#86EFAC]',
    waveColor: '#DCFCE7',
    activeText: 'text-[#F0FDF4]',
    badgeBg: 'bg-[#15803D] text-[#DCFCE7]',
    laneAccent: '#4ADE80',
  },
  slate: {
    clipBg: 'bg-gradient-to-b from-[#6D28D9] to-[#4C1D95]',
    clipBorder: 'border-[#C4B5FD]',
    waveColor: '#EDE9FE',
    activeText: 'text-[#F5F3FF]',
    badgeBg: 'bg-[#6D28D9] text-[#EDE9FE]',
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

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const assetPreviewAudioRef = useRef<HTMLAudioElement | null>(null);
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
    return () => {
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
  }, [slots, tracks, bgmPreset, customBgmUrl, bgmVolume, voiceVolume, gapMs]);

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

      {/* 1. BÀN ĐIỀU KHIỂN PHÒNG THU CHUYÊN NGHIỆP (PRO BROADCAST CONSOLE) */}
      <div className="rounded-2xl bg-gradient-to-b from-[#241B19] to-[#1A1413] border border-[#DFB350]/40 shadow-sm text-[#FFFDF8] overflow-hidden">
        {/* Hàng trên: Tên chương trình + Đồng hồ LED + VU Meter + REC */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-[230px]">
            <div className="w-9 h-9 rounded-xl bg-[#A61B24] border border-[#DFB350]/55 flex items-center justify-center shrink-0">
              <Disc3 className={`w-5 h-5 text-[#F5D67B] ${isPlayingTimeline || isRecordingMic ? 'animate-spin' : ''}`} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] font-medium text-[#E8DDD4]">Dự án phòng thu truyền thanh</div>
              <input
                type="text"
                value={programTitle}
                onChange={(e) => onProgramTitleChange(e.target.value)}
                className="w-full bg-transparent hover:bg-white/5 focus:bg-white/10 px-1.5 py-0.5 -ml-1.5 rounded text-sm sm:text-base font-bold text-white border border-transparent focus:border-[#DFB350] focus:outline-none"
              />
            </div>
          </div>

          {/* Đồng hồ Timecode + VU Meter trực tiếp */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="px-3.5 py-2 rounded-xl bg-[#120D0C] border border-white/12 flex items-center gap-3">
              <div className="font-mono text-base sm:text-lg font-bold tracking-tight text-[#F5D67B] tabular-nums">
                {formatTimecode(playheadSec)}
                <span className="text-xs text-[#A3928A] font-medium ml-1.5">
                  / {formatTimecode(studioOutputDur > 0 && !renderDirty ? studioOutputDur : layout.totalDurationSec)}
                </span>
              </div>
              <div className="hidden sm:block h-5 w-px bg-white/15" />
              <div className="hidden sm:flex flex-col gap-0.5">
                <span className="text-[9px] font-mono uppercase tracking-wider text-[#B8A8A0]">
                  {isRecordingMic ? 'MIC IN' : 'MASTER OUT'}
                </span>
                <StudioVuMeter level={vuLevel} isRecording={isRecordingMic} />
              </div>
            </div>

            <button
              type="button"
              onClick={handleToggleMicRecord}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                isRecordingMic
                  ? 'bg-[#DC2626] text-white ring-2 ring-[#FCA5A5]'
                  : 'bg-[#A61B24] hover:bg-[#8C151D] text-white border border-[#DFB350]/50'
              }`}
            >
              {isRecordingMic ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-4 h-4 text-[#F5D67B]" />}
              <span className="tabular-nums">
                {isRecordingMic
                  ? `Đang thu ${String(Math.floor(micRecSec / 60)).padStart(2, '0')}:${String(micRecSec % 60).padStart(2, '0')}`
                  : 'Thu âm Mic'}
              </span>
            </button>
          </div>
        </div>

        {/* Hàng Transport chuyên nghiệp */}
        <div className="px-4 sm:px-5 py-2.5 bg-[#16100F] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleStopTimeline}
              title="Về đầu 00:00"
              className="p-2 rounded-lg bg-white/8 hover:bg-white/15 text-[#F5D67B] cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleTogglePlayTimeline}
              disabled={isRendering}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F5D67B] hover:bg-[#F9E29A] text-[#241B19] text-xs font-bold disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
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
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-semibold text-[#F5EFE9] cursor-pointer transition-colors whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Dừng</span>
            </button>

            <div className="hidden sm:block h-5 w-px bg-white/15 mx-0.5" />

            <button
              type="button"
              onClick={handleSplitSelectedAtPlayhead}
              disabled={!selectedSlot}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-white/8 hover:bg-white/16 text-[#F5D67B] text-xs font-semibold disabled:opacity-35 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Cắt đôi</span>
            </button>
            <button
              type="button"
              onClick={handleDuplicateSelected}
              disabled={!selectedSlot}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-white/8 hover:bg-white/16 text-white text-xs font-semibold disabled:opacity-35 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Nhân đôi</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddTrack()}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-white/8 hover:bg-white/16 text-[#9EE2C4] text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>+ Rãnh mới</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 text-xs text-[#E5D4CC]">
              <ZoomIn className="w-3.5 h-3.5 text-[#F5D67B]" />
              <input
                type="range"
                min={50}
                max={240}
                step={10}
                value={zoomPct}
                onChange={(e) => setZoomPct(Number(e.target.value))}
                className="w-20 accent-[#DFB350]"
                aria-label="Thu phóng thước thời gian"
              />
              <span className="font-mono tabular-nums w-9 text-right text-[#F5D67B]">{zoomPct}%</span>
            </div>

            <button
              type="button"
              onClick={() => handleRenderMaster(false)}
              disabled={isRendering}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#147D63] hover:bg-[#106650] text-white text-xs font-bold disabled:opacity-55 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Volume2 className="w-4 h-4" />
              <span>{isRendering ? 'Đang xuất...' : 'Xuất Master WAV'}</span>
            </button>

            {renderedUrl && (
              <>
                <a
                  href={renderedUrl}
                  download={`${(programTitle || 'chuong_trinh').replace(/\s+/g, '_')}.wav`}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#F5D67B] text-xs font-bold transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Tải WAV</span>
                </a>
                <button
                  type="button"
                  onClick={onSendToRadio}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#F5D67B] hover:bg-[#F9E29A] text-[#241B19] text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>Sang Phát tin</span>
                </button>
              </>
            )}
          </div>
        </div>

        {studioError && (
          <div className="px-4 py-2 bg-[#450A0A] border-t border-[#EF4444]/40 text-xs text-[#FECACA]">
            {studioError}
          </div>
        )}
      </div>

      {/* 2. BÀN TIMELINE ĐA RÃNH CHUẨN PHÒNG THU (DARK DAW WORKSPACE) */}
      <div className="rounded-2xl bg-[#1A1415] border border-[#3B2A2C] shadow-[0_8px_24px_rgba(32,12,14,0.16)] overflow-hidden">
        <div className="px-4 py-2 bg-[#251C1E] border-b border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-bold text-[#FCE59A] flex items-center gap-2">
            <Sliders className="w-3.5 h-3.5 text-[#E3B23C]" />
            <span>Bàn dựng đa rãnh ({tracks.length} rãnh · {slots.length} clip âm thanh)</span>
          </div>
          <div className="text-[#C7B4AC] text-[11px]">
            Kéo thả file MP3/WAV trực tiếp vào rãnh · Kéo clip trái/phải đổi mốc giờ, lên/xuống đổi rãnh
          </div>
        </div>

        <div className="flex overflow-hidden">
          {/* CỘT TRÁI: MIXER TỪNG RÃNH */}
          <div className="w-[260px] sm:w-[290px] shrink-0 border-r border-white/10 bg-[#20181A]">
            <div className="h-8 px-3 border-b border-white/10 bg-[#171112] flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#B6A199]">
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
                      ? 'bg-[#312225]'
                      : audible
                      ? 'bg-[#20181A] hover:bg-[#291E21]'
                      : 'bg-[#171213] opacity-55'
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
                        className="min-w-0 flex-1 bg-transparent hover:bg-white/10 focus:bg-[#140E0F] px-1 py-0.5 rounded text-xs font-bold text-[#FAF5F0] border border-transparent focus:border-[#E3B23C] focus:outline-none truncate"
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
                        className="inline-flex items-center gap-0.5 px-1.5 h-6 rounded bg-white/10 hover:bg-white/20 border border-[#E3B23C]/50 text-[10px] font-bold text-[#FCE59A] cursor-pointer whitespace-nowrap"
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
                            ? 'bg-[#DC2626] text-white border-[#F87171]'
                            : 'bg-white/8 text-[#E5D4CC] border-white/15 hover:bg-white/16'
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
                            ? 'bg-[#F59E0B] text-[#2B0608] border-[#FDE68A]'
                            : 'bg-white/8 text-[#E5D4CC] border-white/15 hover:bg-white/16'
                        }`}
                      >
                        S
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <Volume2 className="w-3.5 h-3.5 text-[#E3B23C] shrink-0" />
                    <input
                      type="range"
                      min={0}
                      max={150}
                      value={tr.volumePct}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => updateTrackVolume(tr.id, Number(e.target.value))}
                      className="flex-1 accent-[#E3B23C]"
                      aria-label={`Âm lượng ${tr.label}`}
                    />
                    <span className="text-[11px] font-mono font-bold text-[#FCE59A] tabular-nums w-9 text-right">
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
                        className="p-1 rounded text-[#A38E85] hover:text-[#FCA5A5] hover:bg-white/10 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            <div className="p-2.5 bg-[#171112]">
              <button
                type="button"
                onClick={() => handleAddTrack()}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-dashed border-[#E3B23C]/55 bg-white/5 hover:bg-white/12 text-[#FCE59A] text-xs font-bold cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Thêm rãnh âm thanh mới</span>
              </button>
            </div>
          </div>

          {/* CỘT PHẢI: THƯỚC THỜI GIAN + CÁC LÀN RÃNH */}
          <div className="flex-1 overflow-x-auto bg-[#151011] relative">
            <div style={{ width: `${timelineWidthPx}px` }} className="relative select-none">
              <div
                onClick={handleRulerSeek}
                className="h-8 border-b border-white/10 bg-[#1B1415] relative cursor-pointer"
              >
                {rulerTicks.map((sec) => (
                  <div
                    key={sec}
                    style={{ left: `${sec * pxPerSec}px` }}
                    className="absolute top-0 bottom-0 border-l border-white/15 pl-1.5 flex items-center text-[10px] font-mono font-semibold text-[#C7B4AC] tabular-nums"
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
                        ? 'bg-[#3C2B14] ring-2 ring-inset ring-[#F8DC7C]'
                        : audible
                        ? laneIndex % 2 === 0
                          ? 'bg-[#171213]'
                          : 'bg-[#1D1618]'
                        : 'bg-[#120D0E] opacity-45'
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
                        <span className="text-[11px] text-[#7D6A63] italic">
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
                              ? 'border-[#FFF3B0] ring-2 ring-[#F8DC7C] shadow-[0_6px_18px_rgba(0,0,0,0.45)] z-10'
                              : `${toneStyle.clipBorder} opacity-92 hover:opacity-100`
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

              <div className="h-[52px] bg-[#140F10] px-4 flex items-center text-[11px] text-[#9A857C]">
                Mẹo phòng thu: Bấm nút Thu âm Mic trên thanh điều khiển để thu giọng nói trực tiếp vào rãnh đang chọn ({activeTrack?.label}).
              </div>

              {/* Kim Playhead sáng vàng-đỏ */}
              <div
                style={{ left: `${playheadSec * pxPerSec}px` }}
                className="absolute top-0 bottom-0 w-[2px] bg-[#F8DC7C] shadow-[0_0_8px_rgba(248,220,124,0.8)] z-30 pointer-events-none"
              >
                <div className="w-3 h-3 -ml-[5px] bg-[#EF4444] border border-[#FCE59A] rotate-45 -mt-0.5" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. KHO TÀI NGUYÊN PHÒNG THU (GIỌNG MỤC 1 + SƯU TẦM NHẠC + FILE) & TRÌNH CHỈNH SỬA CLIP */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* CỘT TRÁI (6 CỘT): KHO GIỌNG NÓI MỤC 1 + SƯU TẦM NHẠC NỀN / NHẠC DẠO + FILE */}
        <section className="xl:col-span-6 bg-white border border-[#E6E1D8] rounded-2xl shadow-sm p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#1F1A17] flex items-center gap-2">
              <Headphones className="w-4 h-4 text-[#A61B24]" />
              <span>Kho âm thanh đưa vào rãnh</span>
            </h3>

            <div className="flex items-center gap-1 p-1 bg-[#F2EFE8] rounded-xl">
              <button
                type="button"
                onClick={() => setDockTab('tts')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  dockTab === 'tts'
                    ? 'bg-[#A61B24] text-white shadow-sm'
                    : 'text-[#5C534D] hover:text-[#1F1A17]'
                }`}
              >
                Giọng nói Mục 1 ({ttsLibrary.length})
              </button>
              <button
                type="button"
                onClick={() => setDockTab('music')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  dockTab === 'music'
                    ? 'bg-[#A61B24] text-white shadow-sm'
                    : 'text-[#5C534D] hover:text-[#1F1A17]'
                }`}
              >
                Sưu tầm nhạc ({musicCollection.length})
              </button>
              <button
                type="button"
                onClick={() => setDockTab('files')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  dockTab === 'files'
                    ? 'bg-[#A61B24] text-white shadow-sm'
                    : 'text-[#5C534D] hover:text-[#1F1A17]'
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
              <div className="text-xs text-[#6B615A] leading-relaxed">
                Các file giọng đọc bạn đã chuyển đổi ở mục <strong className="text-[#1F1A17]">01. Chuyển văn bản thành giọng nói</strong> sẽ tự động hiển thị tại đây để cho thẳng vào rãnh phòng thu.
              </div>

              {ttsLibrary.length === 0 ? (
                <div className="py-10 px-4 text-center rounded-xl border border-dashed border-[#DFD8CC] bg-[#F8F6F1] space-y-2.5">
                  <Waves className="w-6 h-6 mx-auto text-[#C47616]" />
                  <p className="text-xs font-semibold text-[#1F1A17]">
                    Chưa có file giọng nói nào từ Mục 01.
                  </p>
                  <button
                    type="button"
                    onClick={onGoToTts}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    <Mic className="w-3.5 h-3.5 text-[#F5D67B]" />
                    <span>Sang Mục 01 để chuyển văn bản thành giọng nói</span>
                  </button>
                </div>
              ) : (
                <div className="border border-[#E6E1D8] rounded-xl divide-y divide-[#EFECE6] max-h-[290px] overflow-y-auto">
                  {ttsLibrary.map((clip) => (
                    <div
                      key={clip.id}
                      className="p-3.5 flex items-center justify-between gap-3 hover:bg-[#F8F6F1] transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-[#1F1A17] truncate">{clip.title}</div>
                        <div className="text-[11px] text-[#6B615A] truncate tabular-nums mt-0.5">
                          {clip.voiceLabel} · {clip.durationSec.toFixed(1)}s · {clip.createdAt}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleAssetPreview(clip.id, clip.audioUrl)}
                          className="p-2 rounded-lg border border-[#DFD8CC] bg-white text-[#5C534D] hover:bg-[#F8F6F1] hover:text-[#A61B24] cursor-pointer transition-colors"
                          title="Nghe thử"
                        >
                          {previewClipId === clip.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleInsertTtsClip(clip)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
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
                <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F2EFE8] rounded-lg text-xs">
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
                          ? 'bg-white text-[#1F1A17] shadow-sm'
                          : 'text-[#5C534D] hover:text-[#1F1A17]'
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
                    className="px-2.5 py-1.5 text-xs border border-[#DFD8CC] rounded-lg bg-white text-[#1F1A17]"
                    aria-label="Phân loại nhạc sưu tầm"
                  >
                    <option value="intro">Loại: Nhạc dạo đầu</option>
                    <option value="bgm">Loại: Nhạc nền</option>
                    <option value="outro">Loại: Nhạc dạo cuối</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => collectMusicInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <FolderPlus className="w-3.5 h-3.5 text-[#F5D67B]" />
                    <span>Sưu tầm MP3/WAV</span>
                  </button>
                </div>
              </div>

              <div className="border border-[#E6E1D8] rounded-xl divide-y divide-[#EFECE6] max-h-[260px] overflow-y-auto">
                {filteredMusic.map((m) => (
                  <div
                    key={m.id}
                    className="p-3.5 flex items-center justify-between gap-2.5 hover:bg-[#F8F6F1] transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#1F1A17] truncate flex items-center gap-1.5">
                        <Music className="w-3.5 h-3.5 text-[#C47616] shrink-0" />
                        <span className="truncate">{m.title}</span>
                      </div>
                      <div className="text-[11px] text-[#6B615A] tabular-nums mt-0.5">
                        {musicCategoryLabel(m.category)} · {m.durationSec}s · {m.description}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {m.audioUrl && (
                        <button
                          type="button"
                          onClick={() => handleToggleAssetPreview(m.id, m.audioUrl)}
                          className="p-2 rounded-lg border border-[#DFD8CC] bg-white text-[#5C534D] hover:bg-[#F8F6F1] hover:text-[#A61B24] cursor-pointer transition-colors"
                          title="Nghe thử"
                        >
                          {previewClipId === m.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleInsertMusicLibraryItem(m)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Cho vào rãnh</span>
                      </button>
                      {!m.isBuiltIn && (
                        <button
                          type="button"
                          onClick={() => onRemoveMusicItem(m.id)}
                          title="Xóa khỏi kho sưu tầm"
                          className="p-2 rounded-lg text-[#B42318] hover:bg-[#FEF2F2] cursor-pointer transition-colors"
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
                className="rounded-xl border-2 border-dashed border-[#DFD8CC] hover:border-[#A61B24] bg-[#F8F6F1] hover:bg-[#FDF7F7] p-5 text-center cursor-pointer transition-colors space-y-1"
              >
                <Upload className="w-5 h-5 mx-auto text-[#A61B24]" />
                <div className="text-xs font-bold text-[#1F1A17]">
                  Bấm chọn hoặc kéo thả nhiều file MP3 / WAV / M4A từ máy
                </div>
                <div className="text-[11px] text-[#6B615A]">
                  Sẽ nạp vào rãnh đang chọn: <strong className="text-[#A61B24]">{activeTrack?.label}</strong>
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
                  className="px-3.5 py-2 rounded-xl border border-[#DFD8CC] text-xs font-semibold text-[#1F1A17] bg-white hover:bg-[#F8F6F1] cursor-pointer transition-colors"
                >
                  Nạp khung 3 phần chuẩn
                </button>
                <button
                  type="button"
                  onClick={onAiArrangeProgram}
                  disabled={isArranging}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DFD8CC] text-xs font-semibold text-[#1F1A17] bg-[#F8F6F1] hover:bg-[#F2EFE8] disabled:opacity-50 cursor-pointer transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#C47616]" />
                  <span>{isArranging ? 'Đang sắp xếp...' : 'Tự động dựng khung từ Kho tin'}</span>
                </button>
              </div>

              {bulletins.length > 0 && (
                <div className="pt-3 border-t border-[#EFECE6] space-y-2">
                  <div className="text-xs font-bold text-[#1F1A17]">Bản tin từ Mục 04 (Quản lý tin)</div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {bulletins.slice(0, 8).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => onAddBulletinSlot(b)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#F8F6F1] border border-[#E6E1D8] hover:border-[#A61B24] hover:bg-white text-[#1F1A17] text-[11px] font-semibold truncate max-w-full cursor-pointer transition-colors"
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
        <section className="xl:col-span-6 bg-white border border-[#E6E1D8] rounded-2xl shadow-sm p-5 space-y-4">
          {selectedSlot ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EFECE6]">
                <h3 className="text-sm font-bold text-[#1F1A17] flex items-center gap-2">
                  <FileAudio className="w-4 h-4 text-[#A61B24]" />
                  <span>Tinh chỉnh Clip đang chọn</span>
                </h3>
                <button
                  type="button"
                  onClick={() => onSlotsChange((prev) => prev.filter((s) => s.id !== selectedSlot.id))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F3C4C0] text-xs font-semibold text-[#B42318] hover:bg-[#FEF2F2] cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Xóa clip</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                <div className="md:col-span-5">
                  <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">Tiêu đề clip</label>
                  <input
                    type="text"
                    value={selectedSlot.title}
                    onChange={(e) => updateSelectedSlot({ title: e.target.value })}
                    className="w-full px-3 py-2 text-xs font-semibold border border-[#DFD8CC] rounded-xl bg-white focus:border-[#A61B24] focus:outline-none text-[#1F1A17]"
                  />
                </div>
                <div className="md:col-span-4">
                  <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">Thuộc rãnh</label>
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
                    className="w-full px-3 py-2 text-xs font-semibold border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                  >
                    {tracks.map((tr, i) => (
                      <option key={tr.id} value={tr.id}>
                        R{i + 1} — {tr.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-[#5C534D] mb-1.5 tabular-nums">
                    Âm lượng ({selectedSlot.volumePct ?? 100}%)
                  </label>
                  <input
                    type="range"
                    min={10}
                    max={150}
                    value={selectedSlot.volumePct ?? 100}
                    onChange={(e) => updateSelectedSlot({ volumePct: Number(e.target.value) })}
                    className="w-full accent-[#A61B24] mt-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-[#5C534D] mb-1">Mốc vào (s)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={selectedPlacement ? Math.round(selectedPlacement.startSec * 10) / 10 : selectedSlot.startSec ?? 0}
                    onChange={(e) => updateSelectedSlot({ startSec: Math.max(0, Number(e.target.value)) })}
                    className="w-full px-2.5 py-2 text-xs border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#5C534D] mb-1">Cắt đầu (s)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={selectedSlot.trimStartSec ?? 0}
                    onChange={(e) => updateSelectedSlot({ trimStartSec: Math.max(0, Number(e.target.value)) })}
                    className="w-full px-2.5 py-2 text-xs border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#5C534D] mb-1">Cắt cuối (0=hết)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={selectedSlot.trimEndSec ?? 0}
                    onChange={(e) => updateSelectedSlot({ trimEndSec: Math.max(0, Number(e.target.value)) })}
                    className="w-full px-2.5 py-2 text-xs border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#5C534D] mb-1">Fade In (s)</label>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.05}
                    value={selectedSlot.fadeInSec ?? 0.05}
                    onChange={(e) => updateSelectedSlot({ fadeInSec: Math.max(0, Number(e.target.value)) })}
                    className="w-full px-2.5 py-2 text-xs border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#5C534D] mb-1">Fade Out (s)</label>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.05}
                    value={selectedSlot.fadeOutSec ?? 0.1}
                    onChange={(e) => updateSelectedSlot({ fadeOutSec: Math.max(0, Number(e.target.value)) })}
                    className="w-full px-2.5 py-2 text-xs border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17] tabular-nums"
                  />
                </div>
              </div>

              {selectedSlot.itemType === 'speech' && (
                <div>
                  <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">Lời đọc TTS của clip</label>
                  <textarea
                    rows={3}
                    value={selectedSlot.script}
                    onChange={(e) => updateSelectedSlot({ script: e.target.value })}
                    placeholder="Nhập nội dung để tạo giọng đọc trực tiếp trên clip này..."
                    className="w-full px-3.5 py-2.5 text-xs border border-[#DFD8CC] rounded-xl bg-[#F8F6F1]/50 focus:bg-white focus:border-[#A61B24] focus:outline-none leading-relaxed text-[#1F1A17]"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DFD8CC] text-xs font-semibold text-[#1F1A17] bg-white hover:bg-[#F8F6F1] hover:border-[#A61B24]/50 cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5 text-[#A61B24]" />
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
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#A61B24] text-white text-xs font-bold hover:bg-[#8C151D] disabled:opacity-45 cursor-pointer transition-colors"
                  >
                    <Mic className="w-3.5 h-3.5 text-[#F5D67B]" />
                    <span>
                      {synthesizingSlotId === selectedSlot.id
                        ? 'Đang tổng hợp giọng...'
                        : 'Tạo giọng đọc TTS'}
                    </span>
                  </button>
                )}

                {selectedSlot.audioName && (
                  <span className="text-xs font-medium text-[#147D63] truncate max-w-[230px]">
                    · {selectedSlot.audioName}
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-[#6B615A]">
              Bấm chọn một clip trên các rãnh để chỉnh sửa mốc giờ, âm lượng, cắt đầu/cuối và hiệu ứng Fade.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
