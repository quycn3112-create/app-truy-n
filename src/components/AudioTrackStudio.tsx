import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileAudio,
  FolderPlus,
  Mic,
  Music,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Scissors,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AudioTrackConfig,
  BgmPresetId,
  BroadcastAudioItem,
  BulletinRecord,
  DEFAULT_STUDIO_AUDIO_EFFECTS,
  DEFAULT_TRACK_CONFIGS,
  MusicCategory,
  MusicLibraryItem,
  StudioSlot,
  TrackColorTone,
  TtsAudioClip,
} from '../types';
import {
  computeEstimatedTimelineLayout,
  createLiveTimelineEngine,
  estimateClipDurationSec,
  extractWaveformPeaks,
  getBgmPreviewPeaks,
  getDefaultChimePeaks,
  getSlotTrackKey,
  LiveTimelineEngine,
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
  onRemoveTtsClip: (id: string) => void;
  onClearTtsLibrary: () => void;
  producedAudioFiles: BroadcastAudioItem[];
  onRemoveProducedAudio: (id: string) => void;
  onClearProducedAudio: () => void;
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
  onClearStudioOutput: () => void;
  onExportSuccess: (dataUrl: string, durationSec: number) => void;
  onSendToRadio: () => void;
  onMixAllMissingSpeech: () => Promise<StudioSlot[]>;
}

const TRACK_COLORS: Record<
  TrackColorTone,
  { clipBg: string; wave: string; dot: string }
> = {
  crimson: {
    clipBg: 'bg-[#9F1239]',
    wave: '#FDA4AF',
    dot: 'bg-[#FB7185]',
  },
  gold: {
    clipBg: 'bg-[#0F766E]',
    wave: '#99F6E4',
    dot: 'bg-[#2DD4BF]',
  },
  amber: {
    clipBg: 'bg-[#1D4ED8]',
    wave: '#93C5FD',
    dot: 'bg-[#60A5FA]',
  },
  burgundy: {
    clipBg: 'bg-[#B45309]',
    wave: '#FDE68A',
    dot: 'bg-[#FBBF24]',
  },
  olive: {
    clipBg: 'bg-[#15803D]',
    wave: '#BBF7D0',
    dot: 'bg-[#4ADE80]',
  },
  slate: {
    clipBg: 'bg-[#6D28D9]',
    wave: '#DDD6FE',
    dot: 'bg-[#A78BFA]',
  },
};

const CUSTOM_TONES: TrackColorTone[] = ['olive', 'slate', 'amber', 'crimson', 'gold', 'burgundy'];
const TRACK_HEIGHT = 64;

function MiniWaveform({ peaks, color }: { peaks: number[]; color: string }) {
  return (
    <svg
      viewBox={`0 0 ${peaks.length * 4} 22`}
      preserveAspectRatio="none"
      className="w-full h-5 pointer-events-none select-none opacity-85"
      aria-hidden="true"
    >
      {peaks.map((amp, i) => {
        const h = Math.max(2, Math.round(amp * 20));
        const y = Math.round((22 - h) / 2);
        return (
          <rect
            key={i}
            x={i * 4 + 0.8}
            y={y}
            width={2.1}
            height={h}
            rx={1}
            fill={color}
          />
        );
      })}
    </svg>
  );
}

interface DragClipState {
  mode: 'move' | 'trim-left' | 'trim-right';
  slotId: string;
  startClientX: number;
  startClientY: number;
  origStartSec: number;
  origTrimStartSec: number;
  origTrimEndSec: number;
  rawDurationSec: number;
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
  ttsLibrary,
  onRemoveTtsClip,
  producedAudioFiles,
  onRemoveProducedAudio,
  musicCollection,
  onAddMusicItem,
  onRemoveMusicItem,
  onGoToTts,
  onSynthesizeSlotAudio,
  synthesizingSlotId,
  studioError,
  onStudioError,
  studioOutputUrl,
  onExportSuccess,
  onSendToRadio,
  onMixAllMissingSpeech,
}: AudioTrackStudioProps) {
  const [tracks, setTracks] = useState<AudioTrackConfig[]>(DEFAULT_TRACK_CONFIGS);
  const [activeTrackId, setActiveTrackId] = useState<string>(DEFAULT_TRACK_CONFIGS[1]?.id || 'voice');
  const [selectedSlotId, setSelectedSlotId] = useState<string>(slots[1]?.id || slots[0]?.id || '');
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState<number>(0);
  const [isExporting, setIsExporting] = useState(false);
  const [dragOverTrackId, setDragOverTrackId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<DragClipState | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);

  // Mic recording
  const [isRecordingMic, setIsRecordingMic] = useState(false);
  const [micRecSec, setMicRecSec] = useState(0);

  // Bottom quick library tray
  const [trayTab, setTrayTab] = useState<'tts' | 'music' | 'exported'>('tts');
  const [previewAssetId, setPreviewAssetId] = useState<string | null>(null);

  const engineRef = useRef<LiveTimelineEngine | null>(null);
  const assetAudioRef = useRef<HTMLAudioElement | null>(null);
  const trackFileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetTrackRef = useRef<string>(activeTrackId);
  const musicUploadInputRef = useRef<HTMLInputElement | null>(null);
  const timelineAreaRef = useRef<HTMLDivElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<BlobPart[]>([]);
  const recTimerRef = useRef<number | null>(null);

  // Always keep latest refs for smooth seek/spacebar/live updates
  const playheadRef = useRef(playheadSec);
  playheadRef.current = playheadSec;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  useEffect(() => {
    const eng = createLiveTimelineEngine();
    engineRef.current = eng;
    return () => {
      eng.dispose();
      engineRef.current = null;
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    };
  }, []);

  useEffect(() => {
    const validIds = new Set(tracks.map((t) => t.id));
    if (tracks.length > 0 && slots.some((s) => !validIds.has(getSlotTrackKey(s)))) {
      const fallbackId = tracks[0].id;
      onSlotsChange((prev) =>
        prev.map((s) => (validIds.has(getSlotTrackKey(s)) ? s : { ...s, trackId: fallbackId }))
      );
    }
  }, [tracks, slots, onSlotsChange]);

  useEffect(() => {
    if (!slots.some((s) => s.id === selectedSlotId)) {
      setSelectedSlotId(slots[0]?.id || '');
    }
  }, [slots, selectedSlotId]);

  const layout = useMemo(() => computeEstimatedTimelineLayout(slots, gapMs), [slots, gapMs]);
  const pxPerSec = useMemo(() => (zoomPct / 100) * 40, [zoomPct]);
  const totalDurationSec = Math.max(1, layout.totalDurationSec);
  const timelineDurationSec = Math.max(20, Math.ceil(totalDurationSec + 8));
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

  const formatTime = (sec: number) => {
    const safe = Math.max(0, sec);
    const mins = Math.floor(safe / 60);
    const secs = Math.floor(safe % 60);
    const tenths = Math.floor((safe - Math.floor(safe)) * 10);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
  };

  const stopAssetPreview = useCallback(() => {
    if (assetAudioRef.current && !assetAudioRef.current.paused) {
      assetAudioRef.current.pause();
    }
    setPreviewAssetId(null);
  }, []);

  const startPlayFrom = useCallback(
    async (fromSec: number, customTracks?: AudioTrackConfig[], customSlots?: StudioSlot[]) => {
      const eng = engineRef.current;
      if (!eng) return;
      stopAssetPreview();
      onStudioError('');
      setIsPlaying(true);
      try {
        await eng.play({
          slots: customSlots ?? slots,
          tracks: customTracks ?? tracks,
          gapMs,
          voiceVolumePct: voiceVolume,
          fromSec,
          onTick: (sec) => setPlayheadSec(sec),
          onEnded: (endedAt) => {
            setPlayheadSec(endedAt);
            setIsPlaying(false);
          },
        });
      } catch (err) {
        setIsPlaying(false);
        onStudioError(err instanceof Error ? err.message : 'Không thể phát âm thanh trên rãnh.');
      }
    },
    [slots, tracks, gapMs, voiceVolume, stopAssetPreview, onStudioError]
  );

  const handlePause = useCallback(() => {
    const eng = engineRef.current;
    if (eng) {
      const pausedAt = eng.pause();
      setPlayheadSec(pausedAt);
    }
    setIsPlaying(false);
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (isPlayingRef.current) {
      handlePause();
    } else {
      const startAt = playheadRef.current >= Math.max(0, totalDurationSec - 0.1) ? 0 : playheadRef.current;
      void startPlayFrom(startAt);
    }
  }, [handlePause, startPlayFrom, totalDurationSec]);

  const handleRestart = useCallback(() => {
    stopAssetPreview();
    engineRef.current?.stop();
    setIsPlaying(false);
    setPlayheadSec(0);
  }, [stopAssetPreview]);

  // Spacebar toggles Play / Pause like CapCut
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.code !== 'Space' || ev.repeat) return;
      const target = ev.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
      ev.preventDefault();
      handleTogglePlay();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay]);

  // Scrubbing playhead by clicking or dragging ruler
  const computeSecFromClientX = useCallback(
    (clientX: number) => {
      const el = timelineAreaRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const x = Math.max(0, clientX - rect.left);
      return Math.min(timelineDurationSec, Math.round((x / pxPerSec) * 20) / 20);
    },
    [pxPerSec, timelineDurationSec]
  );

  useEffect(() => {
    if (!isScrubbing) return;
    const onMove = (ev: MouseEvent) => {
      const nextSec = computeSecFromClientX(ev.clientX);
      setPlayheadSec(nextSec);
    };
    const onUp = (ev: MouseEvent) => {
      const finalSec = computeSecFromClientX(ev.clientX);
      setPlayheadSec(finalSec);
      setIsScrubbing(false);
      if (isPlayingRef.current) {
        void startPlayFrom(finalSec);
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isScrubbing, computeSecFromClientX, startPlayFrom]);

  // Drag clip (move across time/tracks) OR trim left/right edges like CapCut
  useEffect(() => {
    if (!dragState) return;
    const onMove = (ev: MouseEvent) => {
      const dxSec = (ev.clientX - dragState.startClientX) / pxPerSec;

      if (dragState.mode === 'move') {
        let nextStart = Math.max(0, dragState.origStartSec + dxSec);
        if (Math.abs(nextStart - playheadRef.current) * pxPerSec < 8) {
          nextStart = playheadRef.current;
        }
        nextStart = Math.round(nextStart * 10) / 10;

        const rowDelta = Math.round((ev.clientY - dragState.startClientY) / TRACK_HEIGHT);
        const nextIdx = Math.max(0, Math.min(tracks.length - 1, dragState.origTrackIndex + rowDelta));
        const targetTrack = tracks[nextIdx];

        onSlotsChange((prev) =>
          prev.map((s) =>
            s.id === dragState.slotId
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
      } else if (dragState.mode === 'trim-left') {
        const maxTrim = Math.max(0, dragState.origTrimEndSec - 0.3);
        const nextTrimStart = Math.max(0, Math.min(maxTrim, Math.round((dragState.origTrimStartSec + dxSec) * 10) / 10));
        const deltaTrim = nextTrimStart - dragState.origTrimStartSec;
        const nextStartSec = Math.max(0, Math.round((dragState.origStartSec + deltaTrim) * 10) / 10);
        onSlotsChange((prev) =>
          prev.map((s) =>
            s.id === dragState.slotId
              ? { ...s, startSec: nextStartSec, trimStartSec: nextTrimStart }
              : s
          )
        );
      } else if (dragState.mode === 'trim-right') {
        const minEnd = dragState.origTrimStartSec + 0.3;
        const nextTrimEnd = Math.max(
          minEnd,
          Math.min(dragState.rawDurationSec, Math.round((dragState.origTrimEndSec + dxSec) * 10) / 10)
        );
        onSlotsChange((prev) =>
          prev.map((s) =>
            s.id === dragState.slotId
              ? { ...s, trimEndSec: nextTrimEnd >= dragState.rawDurationSec - 0.05 ? 0 : nextTrimEnd }
              : s
          )
        );
      }
    };

    const onUp = () => setDragState(null);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragState, pxPerSec, tracks, onSlotsChange]);

  const getTrackEndSec = (trackId: string): number => {
    let maxEnd = 0;
    for (const s of slots) {
      if (getSlotTrackKey(s) !== trackId) continue;
      const p = layout.placements.find((x) => x.slotId === s.id);
      const start = typeof s.startSec === 'number' ? s.startSec : p?.startSec ?? 0;
      const dur = estimateClipDurationSec(s);
      if (start + dur > maxEnd) maxEnd = start + dur;
    }
    return Math.round(maxEnd * 10) / 10;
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
      onStudioError('Vui lòng chọn tệp âm thanh (.mp3, .wav, .m4a, .ogg, .aac).');
      return;
    }
    onStudioError('');
    const targetTrack = tracks.find((t) => t.id === targetTrackId) ?? tracks[0];
    let cursorSec =
      typeof explicitStartSec === 'number' ? Math.max(0, explicitStartSec) : getTrackEndSec(targetTrack.id);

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
      newClips.push({
        id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        trackId: targetTrack.id,
        startSec: Math.round(cursorSec * 10) / 10,
        slotType: targetTrack.label,
        title: file.name.replace(/\.[^.]+$/, ''),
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
        fadeInSec: 0.05,
        fadeOutSec: 0.08,
        volumePct: 100,
      });
      cursorSec += durationSec + 0.2;
    }
    onSlotsChange((prev) => [...prev, ...newClips]);
    setActiveTrackId(targetTrack.id);
    if (newClips.length > 0) setSelectedSlotId(newClips[newClips.length - 1].id);
  };

  const handleAddTrack = () => {
    const idx = tracks.length + 1;
    const id = `track-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const next: AudioTrackConfig = {
      id,
      key: id,
      label: `Rãnh ${idx}`,
      role: 'custom',
      tone: CUSTOM_TONES[(idx - 1) % CUSTOM_TONES.length],
      muted: false,
      solo: false,
      volumePct: 100,
    };
    setTracks((prev) => [...prev, next]);
    setActiveTrackId(id);
  };

  const handleDeleteTrack = (trackId: string) => {
    if (tracks.length <= 1) return;
    if (isPlayingRef.current) handlePause();
    const remaining = tracks.filter((t) => t.id !== trackId);
    setTracks(remaining);
    onSlotsChange((prev) => prev.filter((s) => getSlotTrackKey(s) !== trackId));
    if (activeTrackId === trackId) setActiveTrackId(remaining[0].id);
  };

  const handleToggleMute = (trackId: string) => {
    const nextTracks = tracks.map((t) => (t.id === trackId ? { ...t, muted: !t.muted } : t));
    setTracks(nextTracks);
    if (isPlayingRef.current) {
      void startPlayFrom(playheadRef.current, nextTracks);
    }
  };

  const handleTrackVolume = (trackId: string, volumePct: number) => {
    const nextTracks = tracks.map((t) => (t.id === trackId ? { ...t, volumePct } : t));
    setTracks(nextTracks);
  };

  const handleSplitAtPlayhead = () => {
    if (!selectedSlot || !selectedPlacement) return;
    const offset = playheadSec - selectedPlacement.startSec;
    if (offset <= 0.2 || offset >= selectedPlacement.effectiveDurSec - 0.2) {
      onStudioError('Đặt vạch phát vào giữa đoạn đang chọn rồi bấm Cắt đôi.');
      return;
    }
    onStudioError('');
    if (isPlayingRef.current) handlePause();
    const origTrimStart = selectedSlot.trimStartSec ?? 0;
    const splitPoint = Math.round((origTrimStart + offset) * 10) / 10;
    const origTotalDur = selectedSlot.durationSec || selectedPlacement.effectiveDurSec + origTrimStart;

    const part1: StudioSlot = {
      ...selectedSlot,
      title: `${selectedSlot.title} (1)`,
      trimEndSec: splitPoint,
    };
    const part2: StudioSlot = {
      ...selectedSlot,
      id: `${selectedSlot.id}-p2-${Date.now()}`,
      title: `${selectedSlot.title} (2)`,
      startSec: Math.round((selectedPlacement.startSec + offset + 0.05) * 10) / 10,
      trimStartSec: splitPoint,
      trimEndSec: selectedSlot.trimEndSec && selectedSlot.trimEndSec > splitPoint ? selectedSlot.trimEndSec : origTotalDur,
    };
    onSlotsChange((prev) => {
      const idx = prev.findIndex((s) => s.id === selectedSlot.id);
      if (idx < 0) return prev;
      const next = [...prev];
      next.splice(idx, 1, part1, part2);
      return next;
    });
    setSelectedSlotId(part2.id);
  };

  const handleDuplicateSelected = () => {
    if (!selectedSlot || !selectedPlacement) return;
    const copy: StudioSlot = {
      ...selectedSlot,
      id: `dup-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: `${selectedSlot.title} (Bản sao)`,
      startSec: Math.round((selectedPlacement.endSec + 0.2) * 10) / 10,
    };
    onSlotsChange((prev) => [...prev, copy]);
    setSelectedSlotId(copy.id);
  };

  const handleDeleteSelected = () => {
    if (!selectedSlot) return;
    if (isPlayingRef.current) handlePause();
    onSlotsChange((prev) => prev.filter((s) => s.id !== selectedSlot.id));
    setSelectedSlotId('');
  };

  const handleToggleMicRecord = async () => {
    if (isRecordingMic) {
      if (recTimerRef.current) {
        window.clearInterval(recTimerRef.current);
        recTimerRef.current = null;
      }
      recorderRef.current?.stop();
      setIsRecordingMic(false);
      return;
    }
    onStudioError('');
    if (isPlayingRef.current) handlePause();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(recChunksRef.current, { type: mime });
        const stamp = new Date()
          .toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
          .replace(/:/g, '');
        const file = new File([blob], `Thu_am_${stamp}.webm`, { type: mime });
        void addAudioFilesToTrack([file], activeTrack?.id || 'voice', playheadRef.current);
      };
      recorderRef.current = recorder;
      recorder.start();
      setMicRecSec(0);
      setIsRecordingMic(true);
      recTimerRef.current = window.setInterval(() => setMicRecSec((s) => s + 1), 1000);
    } catch {
      onStudioError('Không truy cập được micro. Hãy cấp quyền micro cho trình duyệt.');
    }
  };

  const handleInsertTtsClip = async (clip: TtsAudioClip) => {
    const voiceTrack = tracks.find((t) => t.role === 'voice') ?? activeTrack;
    const startSec = getTrackEndSec(voiceTrack.id);
    let peaks: number[] | undefined;
    try {
      const wf = await extractWaveformPeaks(clip.audioUrl, 48);
      peaks = wf.peaks;
    } catch {
      peaks = undefined;
    }
    const newSlot: StudioSlot = {
      id: `tts-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      trackId: voiceTrack.id,
      startSec: startSec > 0 ? Math.round((startSec + 0.3) * 10) / 10 : 2.0,
      slotType: voiceTrack.label,
      title: clip.title,
      itemType: 'speech',
      script: clip.textPreview,
      audioUrl: clip.audioUrl,
      audioName: clip.voiceLabel,
      durationSec: Math.max(1, clip.durationSec),
      waveformPeaks: peaks,
      trimStartSec: 0,
      trimEndSec: 0,
      fadeInSec: 0.04,
      fadeOutSec: 0.08,
      volumePct: 100,
    };
    onSlotsChange((prev) => [...prev, newSlot]);
    setActiveTrackId(voiceTrack.id);
    setSelectedSlotId(newSlot.id);
  };

  const handleInsertMusicItem = async (item: MusicLibraryItem) => {
    const targetRole = item.category;
    const matched = tracks.find((t) => t.role === targetRole) ?? activeTrack;
    const endSec = getTrackEndSec(matched.id);
    let startSec = endSec > 0 ? endSec + 0.2 : 0;
    if (targetRole === 'bgm' && endSec === 0) startSec = 1.5;
    if (targetRole === 'outro' && endSec === 0) startSec = Math.max(0, Math.round(totalDurationSec * 10) / 10);

    let peaks: number[] | undefined;
    if (item.audioUrl) {
      try {
        const wf = await extractWaveformPeaks(item.audioUrl, 48);
        peaks = wf.peaks;
      } catch {
        peaks = undefined;
      }
    }

    const newSlot: StudioSlot = {
      id: `mus-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      trackId: matched.id,
      startSec: Math.round(startSec * 10) / 10,
      slotType: matched.label,
      title: item.title,
      itemType:
        targetRole === 'intro' ? 'intro_music' : targetRole === 'outro' ? 'outro_music' : 'bgm_music',
      bgmPresetId:
        item.presetType === 'bgm_march'
          ? 'march'
          : item.presetType === 'bgm_ceremonial'
          ? 'ceremonial'
          : undefined,
      script: '',
      audioUrl: item.audioUrl,
      audioName: item.title,
      durationSec: item.durationSec,
      waveformPeaks: peaks,
      trimStartSec: 0,
      trimEndSec: 0,
      fadeInSec: targetRole === 'bgm' ? 0.4 : 0.05,
      fadeOutSec: targetRole === 'bgm' ? 0.6 : 0.15,
      volumePct: targetRole === 'bgm' ? 70 : 100,
    };
    onSlotsChange((prev) => [...prev, newSlot]);
    setActiveTrackId(matched.id);
    setSelectedSlotId(newSlot.id);
  };

  const handleInsertProducedItem = async (item: BroadcastAudioItem) => {
    const targetTrack = activeTrack ?? tracks[0];
    const startSec = getTrackEndSec(targetTrack.id);
    let dur = item.durationSec && item.durationSec > 0 ? item.durationSec : 8;
    let peaks: number[] | undefined;
    try {
      const wf = await extractWaveformPeaks(item.audioUrl, 48);
      dur = Math.max(0.5, wf.durationSec);
      peaks = wf.peaks;
    } catch {
      peaks = undefined;
    }
    const newSlot: StudioSlot = {
      id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      trackId: targetTrack.id,
      startSec: startSec > 0 ? Math.round((startSec + 0.2) * 10) / 10 : 0,
      slotType: targetTrack.label,
      title: item.title,
      itemType: 'audio_file',
      script: '',
      audioUrl: item.audioUrl,
      audioName: item.sourceLabel,
      durationSec: dur,
      waveformPeaks: peaks,
      trimStartSec: 0,
      trimEndSec: 0,
      fadeInSec: 0.04,
      fadeOutSec: 0.08,
      volumePct: 100,
    };
    onSlotsChange((prev) => [...prev, newSlot]);
    setActiveTrackId(targetTrack.id);
    setSelectedSlotId(newSlot.id);
  };

  const handleUploadMusicCollection = async (fileList: FileList) => {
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
      onAddMusicItem({
        id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        title: f.name.replace(/\.[^.]+$/, ''),
        category: 'bgm' as MusicCategory,
        description: 'Nhạc tải lên',
        durationSec: Math.round(dur * 10) / 10,
        audioUrl: url,
        addedAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
      });
    }
  };

  const handleToggleAssetPreview = (id: string, url?: string) => {
    const el = assetAudioRef.current;
    if (!el || !url) return;
    if (previewAssetId === id && !el.paused) {
      el.pause();
      setPreviewAssetId(null);
      return;
    }
    if (isPlayingRef.current) handlePause();
    el.src = url;
    el.currentTime = 0;
    el.play()
      .then(() => setPreviewAssetId(id))
      .catch(() => setPreviewAssetId(null));
  };

  const handleExportMp3 = async () => {
    onStudioError('');
    if (isPlayingRef.current) handlePause();
    setIsExporting(true);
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
        effects: DEFAULT_STUDIO_AUDIO_EFFECTS,
      });
      onExportSuccess(mixed.dataUrl, mixed.durationSec);
    } catch (err) {
      onStudioError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsExporting(false);
    }
  };

  const rulerTicks = useMemo(() => {
    const step = zoomPct >= 150 ? 2 : zoomPct >= 80 ? 5 : 10;
    const list: number[] = [];
    for (let t = 0; t <= timelineDurationSec; t += step) list.push(t);
    return list;
  }, [timelineDurationSec, zoomPct]);

  const canSplit = Boolean(
    selectedSlot &&
      selectedPlacement &&
      playheadSec > selectedPlacement.startSec + 0.2 &&
      playheadSec < selectedPlacement.endSec - 0.2
  );

  return (
    <div className="space-y-4">
      <audio ref={assetAudioRef} onEnded={() => setPreviewAssetId(null)} />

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
        ref={musicUploadInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleUploadMusicCollection(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {studioError && (
        <div className="px-4 py-2.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C] flex items-center justify-between gap-3">
          <span>{studioError}</span>
          <button
            type="button"
            onClick={() => onStudioError('')}
            className="text-[#991B1B] hover:underline font-semibold whitespace-nowrap cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {/* BÀN DỰNG ĐA RÃNH KIỂU CAPCUT */}
      <div className="rounded-2xl bg-[#11151E] border border-[#232A3B] text-white overflow-hidden shadow-sm">
        {/* 1. THANH ĐIỀU KHIỂN CHÍNH: TÊN DỰ ÁN — PLAY / TẠM DỪNG — XUẤT MP3 */}
        <div className="px-4 py-3 bg-[#161B26] border-b border-white/10 flex flex-wrap items-center justify-between gap-4">
          {/* Tên dự án */}
          <div className="flex items-center gap-2 min-w-[180px] flex-1 max-w-xs">
            <input
              type="text"
              value={programTitle}
              onChange={(e) => onProgramTitleChange(e.target.value)}
              aria-label="Tên chương trình phòng thu"
              className="w-full bg-transparent hover:bg-white/6 focus:bg-white/10 px-2 py-1 -ml-2 rounded-lg text-sm font-semibold text-white border border-transparent focus:border-white/25 focus:outline-none truncate"
            />
          </div>

          {/* Nút Play / Tạm dừng lớn ở chính giữa giống CapCut */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleRestart}
              title="Tua về 00:00"
              className="w-9 h-9 rounded-lg bg-white/6 hover:bg-white/12 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleTogglePlay}
              title="Phát / Tạm dừng (Phím Space)"
              className={`inline-flex items-center justify-center gap-2 min-w-[132px] h-10 px-5 rounded-xl text-sm font-bold whitespace-nowrap cursor-pointer transition-colors ${
                isPlaying
                  ? 'bg-[#D97706] hover:bg-[#B45309] text-white'
                  : 'bg-[#10B981] hover:bg-[#059669] text-[#052E16]'
              }`}
            >
              {isPlaying ? (
                <>
                  <Pause className="w-4 h-4 fill-current" />
                  <span>Tạm dừng</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>Play</span>
                </>
              )}
            </button>

            <div className="font-mono text-sm font-semibold tabular-nums text-slate-200 min-w-[126px]">
              <span className="text-white">{formatTime(playheadSec)}</span>
              <span className="text-slate-500 mx-1">/</span>
              <span className="text-slate-400">{formatTime(totalDurationSec)}</span>
            </div>
          </div>

          {/* Xuất MP3 & Gửi Radio */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleExportMp3()}
              disabled={isExporting || slots.length === 0}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isExporting ? 'Đang xuất MP3...' : 'Xuất MP3'}</span>
            </button>

            {studioOutputUrl && (
              <>
                <a
                  href={studioOutputUrl}
                  download={`${programTitle.replace(/[^\w\s-]/g, '').replace(/\s+/g, '_') || 'phong_thu'}.mp3`}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/8 hover:bg-white/15 text-slate-100 text-xs font-semibold whitespace-nowrap transition-colors"
                >
                  <FileAudio className="w-3.5 h-3.5 text-[#34D399]" />
                  <span>Tải MP3</span>
                </a>
                <button
                  type="button"
                  onClick={onSendToRadio}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/8 hover:bg-white/15 text-slate-100 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
                >
                  <Radio className="w-3.5 h-3.5 text-[#FBBF24]" />
                  <span>Phát Radio</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* 2. THANH CÔNG CỤ GỌN NHẸ TRÊN TIMELINE */}
        <div className="px-4 py-2 bg-[#131822] border-b border-white/8 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                uploadTargetTrackRef.current = activeTrack?.id || tracks[0].id;
                trackFileInputRef.current?.click();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 text-slate-100 font-medium whitespace-nowrap cursor-pointer transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-[#60A5FA]" />
              <span>Thêm file</span>
            </button>

            <button
              type="button"
              onClick={() => void handleToggleMicRecord()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium whitespace-nowrap cursor-pointer transition-colors ${
                isRecordingMic
                  ? 'bg-[#DC2626] text-white'
                  : 'bg-white/8 hover:bg-white/14 text-slate-100'
              }`}
            >
              {isRecordingMic ? <Square className="w-3 h-3 fill-current" /> : <Mic className="w-3.5 h-3.5 text-[#FB7185]" />}
              <span className="tabular-nums">
                {isRecordingMic
                  ? `Dừng thu ${String(Math.floor(micRecSec / 60)).padStart(2, '0')}:${String(micRecSec % 60).padStart(2, '0')}`
                  : 'Thu âm'}
              </span>
            </button>

            <div className="h-4 w-px bg-white/12 mx-0.5" />

            <button
              type="button"
              onClick={handleSplitAtPlayhead}
              disabled={!canSplit}
              title="Cắt đôi đoạn đang chọn tại vị trí vạch phát"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/6 hover:bg-white/14 disabled:opacity-35 text-slate-200 font-medium whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Cắt đôi</span>
            </button>

            <button
              type="button"
              onClick={handleDuplicateSelected}
              disabled={!selectedSlot}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/6 hover:bg-white/14 disabled:opacity-35 text-slate-200 font-medium whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Nhân bản</span>
            </button>

            <button
              type="button"
              onClick={handleDeleteSelected}
              disabled={!selectedSlot}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/6 hover:bg-[#7F1D1D] disabled:opacity-35 text-slate-200 hover:text-white font-medium whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Xóa đoạn</span>
            </button>

            {selectedSlot && selectedSlot.itemType === 'speech' && !selectedSlot.audioUrl && selectedSlot.script && (
              <button
                type="button"
                onClick={() => void onSynthesizeSlotAudio(selectedSlot)}
                disabled={synthesizingSlotId === selectedSlot.id}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white font-medium whitespace-nowrap cursor-pointer transition-colors"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{synthesizingSlotId === selectedSlot.id ? 'Đang tạo giọng...' : 'Tạo giọng đoạn này'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleAddTrack}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/6 hover:bg-white/14 text-slate-200 font-medium whitespace-nowrap cursor-pointer transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#34D399]" />
              <span>Thêm rãnh</span>
            </button>
          </div>

          {/* Âm lượng đoạn đang chọn + Zoom */}
          <div className="flex items-center gap-4">
            {selectedSlot && (
              <div className="flex items-center gap-2 text-slate-300">
                <Volume2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="max-w-[110px] truncate text-slate-300">{selectedSlot.title}</span>
                <input
                  type="range"
                  min={0}
                  max={150}
                  value={selectedSlot.volumePct ?? 100}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onSlotsChange((prev) =>
                      prev.map((s) => (s.id === selectedSlot.id ? { ...s, volumePct: val } : s))
                    );
                  }}
                  aria-label="Âm lượng đoạn đang chọn"
                  className="w-20 accent-[#10B981]"
                />
                <span className="font-mono tabular-nums text-[11px] text-slate-400 w-9 text-right">
                  {selectedSlot.volumePct ?? 100}%
                </span>
              </div>
            )}

            <div className="flex items-center gap-1.5 text-slate-400">
              <button
                type="button"
                onClick={() => setZoomPct((z) => Math.max(50, z - 20))}
                aria-label="Thu nhỏ trục thời gian"
                className="p-1 rounded hover:bg-white/10 text-slate-300 cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <input
                type="range"
                min={50}
                max={220}
                step={10}
                value={zoomPct}
                onChange={(e) => setZoomPct(Number(e.target.value))}
                aria-label="Thu phóng trục thời gian"
                className="w-20 accent-[#60A5FA]"
              />
              <button
                type="button"
                onClick={() => setZoomPct((z) => Math.min(220, z + 20))}
                aria-label="Phóng to trục thời gian"
                className="p-1 rounded hover:bg-white/10 text-slate-300 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* 3. KHU VỰC RÃNH ÂM THANH ĐA TẦNG KIỂU CAPCUT */}
        <div className="flex overflow-hidden">
          {/* Cột tên rãnh cố định bên trái */}
          <div className="w-[184px] sm:w-[205px] shrink-0 bg-[#151A25] border-r border-white/10 select-none">
            {/* Ô trống tương ứng thanh thước đo thời gian */}
            <div className="h-7 border-b border-white/10 px-3 flex items-center text-[11px] font-medium text-slate-400">
              Rãnh âm thanh ({tracks.length})
            </div>

            {tracks.map((tr) => {
              const tone = TRACK_COLORS[tr.tone] ?? TRACK_COLORS.slate;
              const isActive = tr.id === activeTrackId;
              return (
                <div
                  key={tr.id}
                  style={{ height: `${TRACK_HEIGHT}px` }}
                  onClick={() => setActiveTrackId(tr.id)}
                  className={`px-2.5 border-b border-white/8 flex flex-col justify-center gap-1.5 cursor-pointer transition-colors ${
                    isActive ? 'bg-[#1D2433]' : 'hover:bg-white/4'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${tone.dot}`} />
                    <input
                      type="text"
                      value={tr.label}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        setTracks((prev) =>
                          prev.map((x) => (x.id === tr.id ? { ...x, label: e.target.value } : x))
                        )
                      }
                      aria-label={`Tên rãnh ${tr.label}`}
                      className="flex-1 min-w-0 bg-transparent text-xs font-medium text-slate-100 focus:bg-white/10 rounded px-1 py-0.5 focus:outline-none truncate"
                    />
                    <button
                      type="button"
                      title="Thêm file vào rãnh này"
                      onClick={(e) => {
                        e.stopPropagation();
                        uploadTargetTrackRef.current = tr.id;
                        trackFileInputRef.current?.click();
                      }}
                      className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleMute(tr.id);
                      }}
                      title={tr.muted ? 'Bật tiếng rãnh' : 'Tắt tiếng rãnh'}
                      className={`p-1 rounded cursor-pointer transition-colors ${
                        tr.muted ? 'bg-[#991B1B] text-white' : 'text-slate-400 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      {tr.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={140}
                      value={tr.volumePct}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => handleTrackVolume(tr.id, Number(e.target.value))}
                      onMouseUp={() => {
                        if (isPlayingRef.current) void startPlayFrom(playheadRef.current);
                      }}
                      aria-label={`Âm lượng ${tr.label}`}
                      className="flex-1 h-1 accent-[#10B981]"
                    />
                    <span className="font-mono tabular-nums text-[10px] text-slate-400 w-7 text-right">
                      {tr.volumePct}%
                    </span>
                    {tracks.length > 1 && (
                      <button
                        type="button"
                        title="Xóa rãnh"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteTrack(tr.id);
                        }}
                        className="p-1 rounded text-slate-500 hover:text-[#FB7185] hover:bg-white/8 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Cột Timeline cuộn ngang bên phải */}
          <div className="flex-1 overflow-x-auto bg-[#0D1017]">
            <div
              ref={timelineAreaRef}
              style={{ width: `${timelineWidthPx}px` }}
              className="relative select-none"
            >
              {/* Thước đo thời gian (bấm hoặc kéo để tua kim phát) */}
              <div
                onMouseDown={(ev) => {
                  const sec = computeSecFromClientX(ev.clientX);
                  setPlayheadSec(sec);
                  setIsScrubbing(true);
                }}
                className="h-7 bg-[#151A25] border-b border-white/10 relative cursor-ew-resize"
              >
                {rulerTicks.map((sec) => (
                  <div
                    key={sec}
                    style={{ left: `${sec * pxPerSec}px` }}
                    className="absolute top-0 bottom-0 border-l border-white/15 pl-1.5 flex items-center text-[10px] font-mono text-slate-400 tabular-nums pointer-events-none"
                  >
                    {formatTime(sec).slice(0, 5)}
                  </div>
                ))}
              </div>

              {/* Các rãnh âm thanh */}
              {tracks.map((tr, laneIndex) => {
                const tone = TRACK_COLORS[tr.tone] ?? TRACK_COLORS.slate;
                const lanePlacements = layout.placements.filter((p) => p.trackKey === tr.id);
                const isDropTarget = dragOverTrackId === tr.id;

                return (
                  <div
                    key={tr.id}
                    style={{ height: `${TRACK_HEIGHT}px` }}
                    onMouseDown={(ev) => {
                      setActiveTrackId(tr.id);
                      const sec = computeSecFromClientX(ev.clientX);
                      setPlayheadSec(sec);
                      if (isPlayingRef.current) {
                        void startPlayFrom(sec);
                      }
                    }}
                    onDragOver={(ev) => {
                      ev.preventDefault();
                      setDragOverTrackId(tr.id);
                    }}
                    onDragLeave={() => setDragOverTrackId((prev) => (prev === tr.id ? null : prev))}
                    onDrop={(ev) => {
                      ev.preventDefault();
                      setDragOverTrackId(null);
                      if (ev.dataTransfer.files && ev.dataTransfer.files.length > 0) {
                        const rect = ev.currentTarget.getBoundingClientRect();
                        const dropSec = Math.max(0, Math.round(((ev.clientX - rect.left) / pxPerSec) * 10) / 10);
                        void addAudioFilesToTrack(ev.dataTransfer.files, tr.id, dropSec);
                      }
                    }}
                    className={`border-b border-white/8 relative transition-colors ${
                      isDropTarget
                        ? 'bg-[#1E3A5F]/50 ring-1 ring-inset ring-[#60A5FA]'
                        : tr.muted
                        ? 'bg-[#0B0E14] opacity-40'
                        : laneIndex % 2 === 0
                        ? 'bg-[#0F131C]'
                        : 'bg-[#121722]'
                    }`}
                  >
                    {/* Đường lưới dọc mờ */}
                    {rulerTicks.map((sec) => (
                      <div
                        key={sec}
                        style={{ left: `${sec * pxPerSec}px` }}
                        className="absolute top-0 bottom-0 border-l border-white/[0.04] pointer-events-none"
                      />
                    ))}

                    {lanePlacements.length === 0 && (
                      <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none text-[11px] text-slate-600">
                        {isDropTarget ? 'Thả file âm thanh vào đây...' : 'Kéo thả file MP3/WAV vào rãnh này'}
                      </div>
                    )}

                    {/* Các đoạn âm thanh (Clips) */}
                    {lanePlacements.map((p) => {
                      const slot = slots.find((s) => s.id === p.slotId);
                      if (!slot) return null;
                      const isSelected = slot.id === selectedSlotId;
                      const widthPx = Math.max(56, p.effectiveDurSec * pxPerSec);
                      const rawDur = Math.max(0.5, slot.durationSec || p.effectiveDurSec + (slot.trimStartSec ?? 0));
                      const effTrimEnd =
                        slot.trimEndSec && slot.trimEndSec > (slot.trimStartSec ?? 0) ? slot.trimEndSec : rawDur;

                      const peaks =
                        slot.waveformPeaks && slot.waveformPeaks.length > 0
                          ? slot.waveformPeaks
                          : slot.itemType === 'intro_music'
                          ? getDefaultChimePeaks('opening', 32)
                          : slot.itemType === 'outro_music'
                          ? getDefaultChimePeaks('closing', 32)
                          : slot.itemType === 'bgm_music'
                          ? getBgmPreviewPeaks(slot.bgmPresetId || 'ceremonial', 44)
                          : Array.from({ length: 32 }, (_, idx) =>
                              slot.audioUrl ? 0.35 + 0.45 * Math.abs(Math.sin(idx * 0.7)) : 0.16
                            );

                      const missingSpeech = slot.itemType === 'speech' && !slot.audioUrl;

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
                            setDragState({
                              mode: 'move',
                              slotId: slot.id,
                              startClientX: ev.clientX,
                              startClientY: ev.clientY,
                              origStartSec: p.startSec,
                              origTrimStartSec: slot.trimStartSec ?? 0,
                              origTrimEndSec: effTrimEnd,
                              rawDurationSec: rawDur,
                              origTrackIndex: laneIndex,
                            });
                          }}
                          style={{
                            left: `${p.startSec * pxPerSec}px`,
                            width: `${widthPx}px`,
                          }}
                          className={`absolute top-1.5 bottom-1.5 rounded-lg ${tone.clipBg} ${
                            isSelected
                              ? 'ring-2 ring-white shadow-md z-10'
                              : 'ring-1 ring-white/20 hover:ring-white/45'
                          } ${dragState?.slotId === slot.id ? 'cursor-grabbing z-20' : 'cursor-grab'} px-2.5 py-1 flex flex-col justify-between overflow-hidden`}
                        >
                          {/* Thanh kéo cắt đầu (trái) giống CapCut */}
                          {isSelected && (
                            <div
                              title="Kéo để cắt phần đầu"
                              onMouseDown={(ev) => {
                                ev.stopPropagation();
                                setDragState({
                                  mode: 'trim-left',
                                  slotId: slot.id,
                                  startClientX: ev.clientX,
                                  startClientY: ev.clientY,
                                  origStartSec: p.startSec,
                                  origTrimStartSec: slot.trimStartSec ?? 0,
                                  origTrimEndSec: effTrimEnd,
                                  rawDurationSec: rawDur,
                                  origTrackIndex: laneIndex,
                                });
                              }}
                              className="absolute left-0 top-0 bottom-0 w-2 bg-white/90 hover:bg-white cursor-ew-resize flex items-center justify-center z-20"
                            >
                              <span className="w-0.5 h-4 bg-slate-800 rounded-full" />
                            </div>
                          )}

                          {/* Thanh kéo cắt cuối (phải) giống CapCut */}
                          {isSelected && (
                            <div
                              title="Kéo để cắt phần cuối"
                              onMouseDown={(ev) => {
                                ev.stopPropagation();
                                setDragState({
                                  mode: 'trim-right',
                                  slotId: slot.id,
                                  startClientX: ev.clientX,
                                  startClientY: ev.clientY,
                                  origStartSec: p.startSec,
                                  origTrimStartSec: slot.trimStartSec ?? 0,
                                  origTrimEndSec: effTrimEnd,
                                  rawDurationSec: rawDur,
                                  origTrackIndex: laneIndex,
                                });
                              }}
                              className="absolute right-0 top-0 bottom-0 w-2 bg-white/90 hover:bg-white cursor-ew-resize flex items-center justify-center z-20"
                            >
                              <span className="w-0.5 h-4 bg-slate-800 rounded-full" />
                            </div>
                          )}

                          <div className="flex items-center justify-between gap-1.5 text-[11px] font-semibold text-white">
                            <span className="truncate">
                              {slot.title}
                              {missingSpeech ? ' (chưa có tiếng)' : ''}
                            </span>
                            <span className="font-mono text-[10px] tabular-nums text-white/80 shrink-0">
                              {p.effectiveDurSec.toFixed(1)}s
                            </span>
                          </div>
                          <MiniWaveform peaks={peaks} color={tone.wave} />
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              {/* Kim phát thẳng đứng kiểu CapCut */}
              <div
                style={{ transform: `translateX(${playheadSec * pxPerSec}px)` }}
                className="absolute top-0 bottom-0 left-0 w-[2px] bg-white shadow-[0_0_8px_rgba(255,255,255,0.65)] z-30 pointer-events-none"
              >
                <div className="w-3 h-3 -ml-[5px] bg-white rounded-b-sm" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* KHAY CHỌN NHANH ÂM THANH ĐỂ ĐƯA VÀO RÃNH (GỌN 1 KHỐI DUY NHẤT) */}
      <div className="rounded-2xl bg-white border border-[#DCE5F0] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg">
            <button
              type="button"
              onClick={() => setTrayTab('tts')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                trayTab === 'tts' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Giọng đã tạo ({ttsLibrary.length})
            </button>
            <button
              type="button"
              onClick={() => setTrayTab('music')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                trayTab === 'music' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Kho nhạc nền ({musicCollection.length})
            </button>
            <button
              type="button"
              onClick={() => setTrayTab('exported')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                trayTab === 'exported' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              File đã xuất ({producedAudioFiles.length})
            </button>
          </div>

          {trayTab === 'music' && (
            <button
              type="button"
              onClick={() => musicUploadInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD5E1] text-xs font-semibold text-[#1E293B] hover:bg-[#F8FAFC] whitespace-nowrap cursor-pointer transition-colors"
            >
              <Music className="w-3.5 h-3.5 text-[#1D4ED8]" />
              <span>Tải nhạc từ máy</span>
            </button>
          )}
        </div>

        <div className="p-3">
          {/* Tab 1: Giọng đã tạo từ Mục 1 */}
          {trayTab === 'tts' && (
            ttsLibrary.length === 0 ? (
              <div className="py-6 text-center space-y-2">
                <p className="text-xs text-[#64748B]">Chưa có file giọng đọc nào từ Mục 01.</p>
                <button
                  type="button"
                  onClick={onGoToTts}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>Sang Mục 01 tạo giọng đọc</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#F1F5F9] max-h-[210px] overflow-y-auto">
                {ttsLibrary.map((clip) => (
                  <div key={clip.id} className="py-2 px-1.5 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] rounded-lg">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[#0F172A] truncate">{clip.title}</div>
                      <div className="text-[11px] text-[#64748B] truncate tabular-nums">
                        {clip.voiceLabel} · {clip.durationSec.toFixed(1)}s · {clip.createdAt}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleAssetPreview(clip.id, clip.audioUrl)}
                        title="Nghe thử"
                        className="p-1.5 rounded-lg border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A] hover:bg-white cursor-pointer"
                      >
                        {previewAssetId === clip.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleInsertTtsClip(clip)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Vào rãnh</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveTtsClip(clip.id)}
                        title="Xóa"
                        className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {/* Tab 2: Kho nhạc nền & nhạc dạo */}
          {trayTab === 'music' && (
            <div className="divide-y divide-[#F1F5F9] max-h-[210px] overflow-y-auto">
              {musicCollection.map((item) => (
                <div key={item.id} className="py-2 px-1.5 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] rounded-lg">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[#0F172A] truncate">{item.title}</div>
                    <div className="text-[11px] text-[#64748B] truncate tabular-nums">
                      {item.category === 'intro' ? 'Nhạc dạo đầu' : item.category === 'outro' ? 'Nhạc dạo cuối' : 'Nhạc nền'} · {item.durationSec.toFixed(1)}s
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.audioUrl && (
                      <button
                        type="button"
                        onClick={() => handleToggleAssetPreview(item.id, item.audioUrl)}
                        title="Nghe thử"
                        className="p-1.5 rounded-lg border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A] hover:bg-white cursor-pointer"
                      >
                        {previewAssetId === item.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleInsertMusicItem(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Vào rãnh</span>
                    </button>
                    {!item.isBuiltIn && (
                      <button
                        type="button"
                        onClick={() => onRemoveMusicItem(item.id)}
                        title="Xóa"
                        className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Tab 3: File đã xuất */}
          {trayTab === 'exported' && (
            producedAudioFiles.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#64748B]">
                Chưa có file nào được xuất. Bấm <strong>Xuất MP3</strong> ở thanh trên cùng để lưu bản dựng.
              </div>
            ) : (
              <div className="divide-y divide-[#F1F5F9] max-h-[210px] overflow-y-auto">
                {producedAudioFiles.map((item) => (
                  <div key={item.id} className="py-2 px-1.5 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] rounded-lg">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[#0F172A] truncate">{item.title}</div>
                      <div className="text-[11px] text-[#64748B] truncate tabular-nums">
                        {item.sourceLabel}
                        {item.durationSec ? ` · ${item.durationSec.toFixed(1)}s` : ''} · {item.createdAt}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleAssetPreview(item.id, item.audioUrl)}
                        title="Nghe thử"
                        className="p-1.5 rounded-lg border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A] hover:bg-white cursor-pointer"
                      >
                        {previewAssetId === item.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleInsertProducedItem(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Vào rãnh</span>
                      </button>
                      <a
                        href={item.audioUrl}
                        download={`${item.title.replace(/[^\w\s-]/g, '').replace(/\s+/g, '_') || 'phong_thu'}.mp3`}
                        title="Tải MP3"
                        className="p-1.5 rounded-lg border border-[#E2E8F0] text-[#0F766E] hover:bg-[#F0FDF9]"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => onRemoveProducedAudio(item.id)}
                        title="Xóa"
                        className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
