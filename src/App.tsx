import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  ArrowLeft,
  BellRing,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Download,
  FileAudio,
  FileText,
  FileUp,
  Home,
  Mic,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Settings,
  Sliders,
  Square,
  Trash2,
  Upload,
  Volume2,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import {
  BgmPresetId,
  BroadcastAudioItem,
  BroadcastScheduleItem,
  BulletinRecord,
  ClonedVoiceProfile,
  DEFAULT_BROADCAST_SCHEDULES,
  DEFAULT_MUSIC_COLLECTION,
  DEFAULT_RADIO_STATIONS,
  MusicLibraryItem,
  NavSection,
  RadioStation,
  STANDARD_SLOTS,
  ScheduleDayCode,
  StudioSlot,
  TTS_VOICES,
  TtsAudioClip,
  TtsQualityMode,
  UserAccount,
  VOICE_REGIONS,
} from './types';
import { AudioTrackStudio } from './components/AudioTrackStudio';
import { RadioBroadcastPanel } from './components/RadioBroadcastPanel';
import { NewsManagerPanel } from './components/NewsManagerPanel';
import { BroadcastSchedulePanel } from './components/BroadcastSchedulePanel';
import { PortalLoginScreen } from './components/PortalLoginScreen';
import { AccountModal } from './components/AccountModal';
import { AppHeaderBar } from './components/AppHeaderBar';
import { SettingsPanel } from './components/SettingsPanel';
import { extractWaveformPeaks } from './utils/audioMixer';
import { playBroadcastReminderChime } from './utils/broadcastChime';
import { extractTextFromDocumentFile } from './utils/wordDocs';
import {
  getInitials,
  loadAccounts,
  loadStoredSession,
  persistSession,
  saveAccounts,
} from './utils/authStore';
import {
  EmbeddedGpuEngineStatus,
  OFFLINE_VOICE_SPECS,
  OfflineTtsProgress,
  analyzeVoiceSampleOffline,
  cancelActiveTtsSynthesis,
  checkLocalGpuEngine,
  encodeMonoWav,
  extractCleanCloneReferenceWav,
  getEmbeddedGpuStatus,
  getLocalGpuConfig,
  isTtsCancelledError,
  prewarmClonedVoiceOnServer,
  resolveOfflineVoiceId,
  startEmbeddedGpu,
  stopStreamingPlayback,
  synthesizeOfflineNeuralTts,
  warmupInAppVoiceEngine,
} from './utils/offlineTts';
import {
  CIT_DEFAULT_PRONUNCIATION_ENTRIES,
  CIT_PAUSE_TAG_PRESETS,
  CitPronunciationEntry,
  loadCitPronunciationDict,
  saveCitPronunciationDict,
} from './utils/citVoiceStudio';

const CINEMATIC_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const STORAGE_KEY_BULLETINS = 'tltt_bulletins_v1';
const STORAGE_KEY_CLONED_VOICES = 'tltt_cloned_voices_v1';
const STORAGE_KEY_RADIO_STATIONS = 'tltt_radio_stations_v1';
const STORAGE_KEY_SCHEDULES = 'tltt_schedules_v1';
const PRIMARY_CLONE_ID = 'my-cloned-voice';
const PRIMARY_CLONE_VALUE = `clone:${PRIMARY_CLONE_ID}`;
const DEFAULT_CLONE_SAMPLE_TEXT =
  'Kính chào quý thính giả, hôm nay trời nắng đẹp, tôi thu âm giọng nói thật của mình để phát bản tin hằng ngày cho đơn vị.';

export default function App() {
  // Quản lý tài khoản cán bộ & phiên đăng nhập cục bộ
  const [accounts, setAccounts] = useState<UserAccount[]>(() => loadAccounts());
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => {
    const stored = loadStoredSession();
    if (!stored) return null;
    const all = loadAccounts();
    return all.find((a) => a.id === stored.userId) ?? null;
  });
  const [showAccountModal, setShowAccountModal] = useState(false);

  const [activeView, setActiveView] = useState<'portal' | NavSection>('portal');

  useEffect(() => {
    saveAccounts(accounts);
  }, [accounts]);

  const handleLoginSuccess = (account: UserAccount, remember: boolean) => {
    setAccounts((prev) => prev.map((a) => (a.id === account.id ? account : a)));
    setCurrentUser(account);
    persistSession({
      userId: account.id,
      remember,
      signedInAt: new Date().toISOString(),
    });
    // Khởi động ngầm bộ giọng nói AI Piper TTS (VAIS-1000 Medium + VIVOS) ngay khi đăng nhập
    warmupInAppVoiceEngine(TTS_VOICES[0].id);
    setActiveView('tts');
  };

  const handleRegisterAccount = (newAccount: UserAccount, remember: boolean) => {
    setAccounts((prev) => [...prev, newAccount]);
    setCurrentUser(newAccount);
    persistSession({
      userId: newAccount.id,
      remember,
      signedInAt: new Date().toISOString(),
    });
    warmupInAppVoiceEngine(TTS_VOICES[0].id);
    setActiveView('tts');
  };

  const handleUpdateAccount = (updated: UserAccount) => {
    setAccounts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    if (currentUser?.id === updated.id) {
      setCurrentUser(updated);
    }
  };

  const handleDeleteAccount = (accountId: string) => {
    setAccounts((prev) => prev.filter((a) => a.id !== accountId));
  };

  const handleSwitchAccount = (account: UserAccount) => {
    const refreshed = {
      ...account,
      lastLoginAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    setAccounts((prev) => prev.map((a) => (a.id === refreshed.id ? refreshed : a)));
    setCurrentUser(refreshed);
    persistSession({
      userId: refreshed.id,
      remember: true,
      signedInAt: new Date().toISOString(),
    });
  };

  const handleLogout = () => {
    stopStreamingPlayback();
    cancelActiveTtsSynthesis();
    persistSession(null);
    setCurrentUser(null);
    setShowAccountModal(false);
    setActiveView('portal');
  };

  // Shared Archive state
  const [bulletins, setBulletins] = useState<BulletinRecord[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_BULLETINS);
      return raw ? (JSON.parse(raw) as BulletinRecord[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_BULLETINS, JSON.stringify(bulletins));
  }, [bulletins]);

  // TTS tích hợp sẵn trong phần mềm & Nhân bản giọng nói (Web Worker nền · Streaming < 1s · Offline 100%)
  const [ttsTitle, setTtsTitle] = useState('');
  const [ttsText, setTtsText] = useState('');
  const [ttsVoice, setTtsVoice] = useState<string>(TTS_VOICES[0].id);
  const [ttsSpeed, setTtsSpeed] = useState<number>(1.0);
  const [ttsPitch, setTtsPitch] = useState<number>(0);
  const [ttsQualityMode, setTtsQualityMode] = useState<TtsQualityMode>('fast');
  const [streamPlaybackEnabled, setStreamPlaybackEnabled] = useState<boolean>(false);
  const [speakingSentenceInfo, setSpeakingSentenceInfo] = useState<{
    index: number;
    total: number;
    text: string;
  } | null>(null);
  const [isGeneratingTts, setIsGeneratingTts] = useState(false);
  const [ttsProgress, setTtsProgress] = useState<OfflineTtsProgress | null>(null);
  const [lastTtsElapsedMs, setLastTtsElapsedMs] = useState<number | null>(null);
  const [lastFirstChunkMs, setLastFirstChunkMs] = useState<number | null>(null);
  const [ttsError, setTtsError] = useState('');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioTitle, setAudioTitle] = useState('Chưa nạp âm thanh');
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioTime, setAudioTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [clonedVoices, setClonedVoices] = useState<ClonedVoiceProfile[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_CLONED_VOICES);
      return raw ? (JSON.parse(raw) as ClonedVoiceProfile[]) : [];
    } catch {
      return [];
    }
  });
  const [showCloneUploader, setShowCloneUploader] = useState(false);
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const [citDictEntries, setCitDictEntries] = useState<CitPronunciationEntry[]>(() =>
    loadCitPronunciationDict()
  );
  const [showCitDictEditor, setShowCitDictEditor] = useState(false);
  const [newDictWord, setNewDictWord] = useState('');
  const [newDictReading, setNewDictReading] = useState('');
  const [newDictMatchCase, setNewDictMatchCase] = useState(true);
  const ttsTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [cloneDoneNotice, setCloneDoneNotice] = useState('');
  const [wordImportNotice, setWordImportNotice] = useState('');
  const [isImportingWord, setIsImportingWord] = useState(false);
  const ttsWordFileInputRef = useRef<HTMLInputElement | null>(null);
  const ttsSessionRef = useRef<number>(0);
  const userPausedTtsRef = useRef<boolean>(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [micLevelPct, setMicLevelPct] = useState(0);
  const [isAnalyzingVoice, setIsAnalyzingVoice] = useState(false);
  const [enrollError, setEnrollError] = useState('');
  const voiceFileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const activeRecordingStreamRef = useRef<MediaStream | null>(null);
  const recordStartAtRef = useRef<number>(0);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const rawPcmChunksRef = useRef<Float32Array[]>([]);
  const rawPcmSampleRateRef = useRef<number>(48000);
  const micProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const micMeterRafRef = useRef<number | null>(null);
  const micAudioCtxRef = useRef<AudioContext | null>(null);

  const insertPauseTag = (tag: string) => {
    const el = ttsTextareaRef.current;
    if (!el) {
      setTtsText((prev) => (prev.trim() ? `${prev.trimEnd()} ${tag} ` : `${tag} `));
      return;
    }
    const start = el.selectionStart ?? ttsText.length;
    const end = el.selectionEnd ?? ttsText.length;
    const before = ttsText.slice(0, start);
    const after = ttsText.slice(end);
    const needLeadingSpace = before.length > 0 && !/\s$/.test(before);
    const needTrailingSpace = after.length === 0 || !/^\s/.test(after);
    const inserted = `${needLeadingSpace ? ' ' : ''}${tag}${needTrailingSpace ? ' ' : ''}`;
    const nextText = `${before}${inserted}${after}`;
    const nextCaret = before.length + inserted.length;
    setTtsText(nextText);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const handleAddDictEntry = () => {
    const word = newDictWord.trim();
    const reading = newDictReading.trim();
    if (!word || !reading) return;
    const next: CitPronunciationEntry[] = [
      {
        id: `cit-custom-${Date.now()}`,
        word,
        reading,
        matchCase: newDictMatchCase,
      },
      ...citDictEntries.filter((e) => e.word.toLowerCase() !== word.toLowerCase()),
    ];
    const saved = saveCitPronunciationDict(next);
    setCitDictEntries(saved);
    setNewDictWord('');
    setNewDictReading('');
  };

  const handleRemoveDictEntry = (id: string) => {
    const saved = saveCitPronunciationDict(citDictEntries.filter((e) => e.id !== id));
    setCitDictEntries(saved);
  };

  const handleResetCitDict = () => {
    const saved = saveCitPronunciationDict([...CIT_DEFAULT_PRONUNCIATION_ENTRIES]);
    setCitDictEntries(saved);
  };

  useEffect(() => {
    try {
      const compact = clonedVoices.map((v) => ({
        ...v,
        // Luôn giữ lại mẫu WAV nén chuẩn 24kHz tối đa 7.5s (~480KB base64) để nhân bản giọng thật AI xuyên suốt các phiên mở app
        referenceAudioBase64:
          v.referenceAudioBase64 && v.referenceAudioBase64.length < 950_000 ? v.referenceAudioBase64 : undefined,
        sampleAudioDataUrl:
          v.sampleAudioDataUrl && v.sampleAudioDataUrl.length < 950_000
            ? v.sampleAudioDataUrl
            : v.referenceAudioBase64 && v.referenceAudioBase64.length < 950_000
            ? `data:${v.referenceAudioMime || 'audio/wav'};base64,${v.referenceAudioBase64}`
            : undefined,
      }));
      localStorage.setItem(STORAGE_KEY_CLONED_VOICES, JSON.stringify(compact));
    } catch {
      // Nếu đầy bộ nhớ, ưu tiên giữ mẫu giọng nhân bản thật (referenceAudioBase64) và bỏ bản nghe lại trùng lặp
      try {
        const minimal = clonedVoices.map((v) => ({
          ...v,
          sampleAudioDataUrl: undefined,
          referenceAudioBase64:
            v.referenceAudioBase64 && v.referenceAudioBase64.length < 920_000 ? v.referenceAudioBase64 : undefined,
        }));
        localStorage.setItem(STORAGE_KEY_CLONED_VOICES, JSON.stringify(minimal));
      } catch {
        // ignore
      }
    }
  }, [clonedVoices]);

  // Studio Multi-Track & BGM state
  const [programTitle, setProgramTitle] = useState('Chương trình Phát thanh');
  const [slots, setSlots] = useState<StudioSlot[]>(STANDARD_SLOTS);
  const [bgmPreset, setBgmPreset] = useState<BgmPresetId>('ceremonial');
  const [customBgmUrl, setCustomBgmUrl] = useState<string>('');
  const [customBgmName, setCustomBgmName] = useState<string>('');
  const [bgmVolume, setBgmVolume] = useState(22);
  const [voiceVolume, setVoiceVolume] = useState(100);
  const [gapMs, setGapMs] = useState(700);
  const [isArranging, setIsArranging] = useState(false);
  const [synthesizingSlotId, setSynthesizingSlotId] = useState<string | null>(null);
  const [studioOutputUrl, setStudioOutputUrl] = useState<string | null>(null);
  const [studioOutputDur, setStudioOutputDur] = useState<number>(0);
  const [studioError, setStudioError] = useState('');

  // Kho giọng nói đã chuyển ở Mục 1 & Bộ sưu tập nhạc nền / nhạc dạo cho Phòng thu
  const [ttsLibrary, setTtsLibrary] = useState<TtsAudioClip[]>([]);
  const [musicCollection, setMusicCollection] = useState<MusicLibraryItem[]>(DEFAULT_MUSIC_COLLECTION);

  // Phát tin nội bộ & Radio Online state
  const [broadcastQueue, setBroadcastQueue] = useState<BroadcastAudioItem[]>([]);
  const [radioStations, setRadioStations] = useState<RadioStation[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_RADIO_STATIONS);
      if (raw) {
        const custom = JSON.parse(raw) as RadioStation[];
        return [...DEFAULT_RADIO_STATIONS, ...custom];
      }
    } catch {
      // ignore
    }
    return DEFAULT_RADIO_STATIONS;
  });

  useEffect(() => {
    try {
      const customOnly = radioStations.filter((s) => s.isCustom);
      localStorage.setItem(STORAGE_KEY_RADIO_STATIONS, JSON.stringify(customOnly));
    } catch {
      // ignore
    }
  }, [radioStations]);

  // Lịch phát tin truyền thanh & Chế độ nhắc phát tin toàn ứng dụng
  const [schedules, setSchedules] = useState<BroadcastScheduleItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_SCHEDULES);
      if (raw) {
        const parsed = JSON.parse(raw) as BroadcastScheduleItem[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return DEFAULT_BROADCAST_SCHEDULES;
  });
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderSound, setReminderSound] = useState(true);
  const [confirmClearTts, setConfirmClearTts] = useState(false);
  const [activeReminder, setActiveReminder] = useState<{
    item: BroadcastScheduleItem;
    isAdvance: boolean;
    leadMin: number;
  } | null>(null);
  const firedReminderKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_SCHEDULES, JSON.stringify(schedules));
    } catch {
      // ignore
    }
  }, [schedules]);

  // Kiểm tra lịch nhắc phát tin mỗi 5 giây trên toàn ứng dụng
  useEffect(() => {
    if (!reminderEnabled) return;
    const dayMap: Record<number, ScheduleDayCode> = {
      0: 'CN',
      1: 'T2',
      2: 'T3',
      3: 'T4',
      4: 'T5',
      5: 'T6',
      6: 'T7',
    };

    const checkSchedules = () => {
      const now = new Date();
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const d = String(now.getDate()).padStart(2, '0');
      const todayIso = `${y}-${m}-${d}`;
      const todayMonthKey = `${y}-${m}`;
      const firstOfMonth = new Date(y, now.getMonth(), 1);
      const firstMonOffset = (firstOfMonth.getDay() + 6) % 7;
      const todayWeekOfMonth = Math.floor((firstMonOffset + now.getDate() - 1) / 7) + 1;
      const todayCode = dayMap[now.getDay()];
      const nowMinutes = now.getHours() * 60 + now.getMinutes();

      for (const item of schedules) {
        if (!item.enabled) continue;
        const matchesToday = item.specificDate
          ? item.specificDate === todayIso
          : item.targetMonth && item.targetWeekOfMonth
          ? item.targetMonth === todayMonthKey &&
            item.targetWeekOfMonth === todayWeekOfMonth &&
            item.days.includes(todayCode)
          : item.days.includes(todayCode);
        if (!matchesToday) continue;

        const [hStr, mStr] = item.time.split(':');
        const targetMin = (Number(hStr) || 0) * 60 + (Number(mStr) || 0);
        const lead = item.remindBeforeMin ?? 5;

        // 1. Nhắc trước X phút
        if (lead > 0 && nowMinutes === targetMin - lead) {
          const key = `${todayIso}:${item.id}:pre:${lead}`;
          if (!firedReminderKeysRef.current.has(key)) {
            firedReminderKeysRef.current.add(key);
            if (reminderSound) playBroadcastReminderChime();
            setActiveReminder({ item, isAdvance: true, leadMin: lead });
            if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
              new Notification(`Sắp đến giờ phát sóng (${item.time})`, {
                body: `Còn ${lead} phút: ${item.title} — ${item.sourceLabel}`,
              });
            }
          }
        }

        // 2. Đúng giờ phát sóng
        if (nowMinutes === targetMin) {
          const key = `${todayIso}:${item.id}:due`;
          if (!firedReminderKeysRef.current.has(key)) {
            firedReminderKeysRef.current.add(key);
            if (reminderSound) playBroadcastReminderChime();
            setActiveReminder({ item, isAdvance: false, leadMin: 0 });
            if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
              new Notification(`Đến giờ phát sóng (${item.time})`, {
                body: `${item.title} — ${item.sourceLabel}`,
              });
            }
          }
        }
      }
    };

    checkSchedules();
    const timer = window.setInterval(checkSchedules, 5000);
    return () => window.clearInterval(timer);
  }, [schedules, reminderEnabled, reminderSound]);

  const handleTestReminder = (sample?: BroadcastScheduleItem) => {
    if (reminderSound) playBroadcastReminderChime();
    const target: BroadcastScheduleItem = sample || {
      id: 'demo-reminder',
      title: 'Bản tin phát thanh nội bộ (Thử chuông nhắc)',
      time: new Date().toTimeString().slice(0, 5),
      days: ['T2', 'T3', 'T4', 'T5', 'T6'],
      sourceType: 'audio',
      sourceLabel: 'Chương trình đã dựng tại Phòng thu',
      durationMin: 15,
      note: 'Thông báo nhắc chuẩn bị phát sóng ra hệ thống loa.',
      enabled: true,
      remindBeforeMin: 5,
    };
    setActiveReminder({ item: target, isAdvance: true, leadMin: target.remindBeforeMin ?? 5 });
  };

  const primaryClonedVoice = useMemo(
    () => clonedVoices.find((v) => v.id === PRIMARY_CLONE_ID) ?? clonedVoices[0] ?? null,
    [clonedVoices]
  );

  const hasPrimaryCloneSample = Boolean(
    primaryClonedVoice &&
      ((primaryClonedVoice.referenceAudioBase64 && primaryClonedVoice.referenceAudioBase64.length > 256) ||
        (primaryClonedVoice.sampleAudioDataUrl && primaryClonedVoice.sampleAudioDataUrl.length > 256))
  );

  const isPrimaryCloneSelected =
    ttsVoice === PRIMARY_CLONE_VALUE ||
    (primaryClonedVoice !== null && ttsVoice === `clone:${primaryClonedVoice.id}`);

  const selectedClonedVoice = useMemo(() => {
    if (!ttsVoice.startsWith('clone:')) return null;
    const id = ttsVoice.slice(6);
    if (id === PRIMARY_CLONE_ID) return primaryClonedVoice;
    return clonedVoices.find((v) => v.id === id) ?? null;
  }, [ttsVoice, clonedVoices, primaryClonedVoice]);

  const activeOfflineVoiceId = useMemo(
    () => resolveOfflineVoiceId(selectedClonedVoice ? selectedClonedVoice.baseVoice : ttsVoice),
    [selectedClonedVoice, ttsVoice]
  );

  const activeOfflineVoiceSpec = OFFLINE_VOICE_SPECS[activeOfflineVoiceId];

  // Tự động khởi động ngầm bộ tăng tốc WebGPU trình duyệt ngay khi mở ứng dụng
  useEffect(() => {
    warmupInAppVoiceEngine(activeOfflineVoiceId);
  }, [activeOfflineVoiceId]);

  const [appGpuStatus, setAppGpuStatus] = useState<EmbeddedGpuEngineStatus | null>(null);
  const [appGpuExternalReady, setAppGpuExternalReady] = useState<string>('');

  // Tự động kết nối & bật GPU phần cứng (Card tích hợp + Card rời) ngay khi mở app — không cần bấm thủ công
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const st = await getEmbeddedGpuStatus();
        if (cancelled) return;
        if (st) {
          setAppGpuStatus(st);
          if (st.ready && st.activeGpuName) {
            setAppGpuExternalReady(st.activeGpuName);
          } else if (st.canManageLocally && st.autoEnabled !== false && st.state === 'idle') {
            const cfg = getLocalGpuConfig();
            const started = await startEmbeddedGpu(cfg.gpuMode, false);
            if (!cancelled && started) {
              setAppGpuStatus(started);
            }
          }
        }
      } catch {
        // Bỏ qua lỗi mạng tạm thời
      }
      try {
        const h = await checkLocalGpuEngine({ force: false });
        if (!cancelled && h.reachable && h.ready) {
          setAppGpuExternalReady(h.gpuName);
        }
      } catch {
        // Bỏ qua
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Làm ấm trước mẫu giọng thật vào RAM máy chủ & cập nhật trạng thái GPU khi chọn giọng nhân bản
  useEffect(() => {
    if (selectedClonedVoice) {
      prewarmClonedVoiceOnServer(selectedClonedVoice);
      getEmbeddedGpuStatus()
        .then((st) => {
          if (st) setAppGpuStatus(st);
        })
        .catch(() => {});
      checkLocalGpuEngine({ force: false })
        .then((h) => {
          setAppGpuExternalReady(h.reachable && h.ready ? h.gpuName : '');
        })
        .catch(() => {});
    }
  }, [selectedClonedVoice]);

  useEffect(() => {
    if (!appGpuStatus || (appGpuStatus.state !== 'installing' && appGpuStatus.state !== 'starting')) {
      return;
    }
    const timer = window.setInterval(async () => {
      const next = await getEmbeddedGpuStatus();
      if (next) {
        setAppGpuStatus(next);
        if (next.ready) {
          setAppGpuExternalReady(next.activeGpuName);
        }
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [appGpuStatus?.state]);

  const handleQuickEnableInAppGpu = async () => {
    const cfg = getLocalGpuConfig();
    const st = await startEmbeddedGpu(cfg.gpuMode, false);
    if (st) setAppGpuStatus(st);
  };

  const readBlobAsBase64 = (blob: Blob): Promise<{ base64: string; dataUrl: string }> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const commaIdx = dataUrl.indexOf(',');
        const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
        resolve({ base64, dataUrl });
      };
      reader.onerror = () => reject(new Error('Không thể đọc dữ liệu âm thanh.'));
      reader.readAsDataURL(blob);
    });

  const processAndSavePrimaryClonedVoice = async (
    audioDataUrl: string,
    sourceLabel: string,
    fallbackRefText = ''
  ) => {
    setEnrollError('');
    setTtsError('');
    setIsAnalyzingVoice(true);
    try {
      const cleanRef = await extractCleanCloneReferenceWav(audioDataUrl);
      const initialAnalysis = await analyzeVoiceSampleOffline(cleanRef.dataUrl, 'Nam', VOICE_REGIONS[0]);
      const autoGender: 'Nam' | 'Nữ' = initialAnalysis.detectedPitchHz >= 168 ? 'Nữ' : 'Nam';
      const analysis =
        autoGender === 'Nữ'
          ? await analyzeVoiceSampleOffline(cleanRef.dataUrl, 'Nữ', VOICE_REGIONS[0])
          : initialAnalysis;

      const exactTranscript = await transcribeCloneSampleBestEffort(
        cleanRef.base64,
        fallbackRefText,
        'Giọng nhân bản của tôi',
        autoGender,
        VOICE_REGIONS[0]
      );

      const newProfile: ClonedVoiceProfile = {
        id: PRIMARY_CLONE_ID,
        name: 'Giọng nhân bản của tôi',
        gender: autoGender,
        region: VOICE_REGIONS[0],
        baseVoice: analysis.baseVoice,
        stylePrompt: analysis.stylePrompt,
        acousticSummary: `${sourceLabel} · ${cleanRef.durationSec}s · ${autoGender} (F0 ${analysis.detectedPitchHz} Hz)`,
        sampleText: exactTranscript || fallbackRefText || DEFAULT_CLONE_SAMPLE_TEXT,
        sampleAudioDataUrl: cleanRef.dataUrl,
        sampleDurationSec: cleanRef.durationSec || analysis.sampleDurationSec || undefined,
        referenceAudioBase64: cleanRef.base64,
        referenceAudioMime: cleanRef.mimeType,
        referenceDurationSec: cleanRef.durationSec,
        detectedPitchHz: analysis.detectedPitchHz,
        cloneSpeakerId: analysis.cloneSpeakerId,
        clonePitchOffset: 0,
        cloneSpeedScale: 1.0,
        cloneWarmthDb: analysis.cloneWarmthDb,
        cloneBodyDb: analysis.cloneBodyDb,
        cloneClarityDb: analysis.cloneClarityDb,
        formantBandsDb: analysis.formantBandsDb,
        createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      };

      setClonedVoices((prev) => [newProfile, ...prev.filter((v) => v.id !== PRIMARY_CLONE_ID)]);
      setTtsVoice(PRIMARY_CLONE_VALUE);
      setShowCloneUploader(false);
      setCloneDoneNotice(
        `Đã nạp xong "Giọng nhân bản của tôi" (${sourceLabel}) — chỉ cần bấm Chuyển văn bản thành giọng nói (MP3).`
      );
    } catch (err) {
      setEnrollError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsAnalyzingVoice(false);
    }
  };

  const handleUploadVoiceSample = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setEnrollError('');
    if (file.size > 9 * 1024 * 1024) {
      setEnrollError('Tệp giọng mẫu tối đa 9MB (khuyến nghị đoạn đọc rõ 6 - 30 giây).');
      e.target.value = '';
      return;
    }
    try {
      const { dataUrl } = await readBlobAsBase64(file);
      await processAndSavePrimaryClonedVoice(dataUrl, file.name);
    } catch (err) {
      setEnrollError(err instanceof Error ? err.message : String(err));
    }
    e.target.value = '';
  };

  const stopMicMeter = () => {
    if (micMeterRafRef.current !== null) {
      cancelAnimationFrame(micMeterRafRef.current);
      micMeterRafRef.current = null;
    }
    if (micProcessorRef.current) {
      try {
        micProcessorRef.current.disconnect();
      } catch {
        // ignore
      }
      micProcessorRef.current = null;
    }
    if (micAudioCtxRef.current) {
      micAudioCtxRef.current.close().catch(() => {});
      micAudioCtxRef.current = null;
    }
    setMicLevelPct(0);
  };

  const transcribeCloneSampleBestEffort = async (
    wavBase64: string,
    fallbackText: string,
    voiceName: string,
    gender: 'Nam' | 'Nữ',
    region: string
  ): Promise<string> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5500);
    try {
      const resp = await fetch('/api/gemini/analyze-voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: wavBase64,
          mimeType: 'audio/wav',
          voiceName,
          gender,
          region,
          referenceText: fallbackText,
        }),
        signal: controller.signal,
      });
      if (resp.ok) {
        const parsed = (await resp.json()) as { detectedTranscript?: string };
        const cleanTranscript = (parsed.detectedTranscript || '').trim();
        if (cleanTranscript.length >= 6) {
          return cleanTranscript;
        }
      }
    } catch {
      // Môi trường offline / .exe không có key -> dùng nguyên câu đọc người dùng đã nhập
    } finally {
      window.clearTimeout(timer);
    }
    return fallbackText.trim();
  };

  const handleImportWordToTts = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setTtsError('');
    setWordImportNotice('');
    setIsImportingWord(true);
    try {
      const extracted = await extractTextFromDocumentFile(file);
      if (!extracted.trim()) {
        setTtsError(`Không đọc được nội dung chữ trong tệp "${file.name}" (tệp có thể trống hoặc chỉ là ảnh scan).`);
        return;
      }
      setTtsText(extracted);
      const baseName = file.name.replace(/\.[^.]+$/, '').trim();
      if (baseName) {
        setTtsTitle(baseName);
      }
      setWordImportNotice(`Đã nhập nội dung từ tệp Word: ${file.name}`);
    } catch (err) {
      setTtsError(`Không thể nhập file Word: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsImportingWord(false);
      e.target.value = '';
    }
  };

  const stopActiveVoiceRecording = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (activeRecordingStreamRef.current) {
      activeRecordingStreamRef.current.getTracks().forEach((t) => t.stop());
      activeRecordingStreamRef.current = null;
    }
    stopMicMeter();
    setIsRecordingVoice(false);
  };

  const handleToggleVoiceRecording = async () => {
    if (isRecordingVoice) {
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      } else {
        stopActiveVoiceRecording();
      }
      setIsRecordingVoice(false);
      return;
    }

    setEnrollError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setEnrollError('Trình duyệt không hỗ trợ ghi âm trực tiếp qua Micro. Hãy dùng nút Tải file âm thanh mẫu.');
      return;
    }

    try {
      // Thu âm thô ưu tiên tắt lọc méo giọng để giữ nguyên màu giọng thật; fallback về { audio: true } nếu driver không hỗ trợ ràng buộc chi tiết
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 1,
          },
        });
      } catch (constraintErr) {
        const errName = constraintErr instanceof Error ? constraintErr.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError' || errName === 'NotFoundError') {
          throw constraintErr;
        }
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      activeRecordingStreamRef.current = stream;

      const supportedMime = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ].find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m));

      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime, audioBitsPerSecond: 256000 })
        : new MediaRecorder(stream);

      const resolvedMime = recorder.mimeType || supportedMime || 'audio/webm';
      recordedChunksRef.current = [];
      rawPcmChunksRef.current = [];
      recordStartAtRef.current = Date.now();

      // Ghi trực tiếp sóng âm PCM không nén (WAV gốc) + đồng hồ đo mức âm thanh Micro (VU Meter)
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const meterCtx = new AudioCtx();
        if (meterCtx.state === 'suspended') {
          await meterCtx.resume().catch(() => {});
        }
        micAudioCtxRef.current = meterCtx;
        rawPcmSampleRateRef.current = meterCtx.sampleRate;
        const src = meterCtx.createMediaStreamSource(stream);
        const analyser = meterCtx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);

        const processor = meterCtx.createScriptProcessor(4096, 1, 1);
        const silentGain = meterCtx.createGain();
        silentGain.gain.value = 0;
        processor.onaudioprocess = (ev) => {
          const input = ev.inputBuffer.getChannelData(0);
          rawPcmChunksRef.current.push(new Float32Array(input));
        };
        src.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(meterCtx.destination);
        micProcessorRef.current = processor;

        const dataArr = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteTimeDomainData(dataArr);
          let sum = 0;
          for (let i = 0; i < dataArr.length; i++) {
            const v = (dataArr[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / dataArr.length);
          setMicLevelPct(Math.min(100, Math.round(rms * 280)));
          micMeterRafRef.current = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        // Fallback sang MediaRecorder nếu trình duyệt hạn chế Web Audio
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const elapsedSec = Math.max(1, Math.round((Date.now() - recordStartAtRef.current) / 1000));
        const capturedPcm = rawPcmChunksRef.current.slice();
        const capturedSr = rawPcmSampleRateRef.current || 48000;
        rawPcmChunksRef.current = [];
        stopMicMeter();
        stream.getTracks().forEach((t) => t.stop());
        if (activeRecordingStreamRef.current === stream) {
          activeRecordingStreamRef.current = null;
        }

        let finalBlob: Blob;
        if (capturedPcm.length > 0) {
          let totalLen = 0;
          let peakAbs = 0;
          for (const ch of capturedPcm) {
            totalLen += ch.length;
            for (let i = 0; i < ch.length; i += 4) {
              const av = Math.abs(ch[i]);
              if (av > peakAbs) peakAbs = av;
            }
          }
          // Chỉ chọn luồng PCM WAV trực tiếp nếu thực sự thu được tín hiệu tiếng nói
          if (totalLen > capturedSr * 0.5 && peakAbs > 0.004) {
            const merged = new Float32Array(totalLen);
            let offset = 0;
            for (const ch of capturedPcm) {
              merged.set(ch, offset);
              offset += ch.length;
            }
            finalBlob = encodeMonoWav(merged, capturedSr);
          } else {
            finalBlob = new Blob(recordedChunksRef.current, { type: resolvedMime });
          }
        } else {
          finalBlob = new Blob(recordedChunksRef.current, { type: resolvedMime });
        }

        if (finalBlob.size < 256) {
          setEnrollError('Bản thu âm quá ngắn hoặc Micro chưa thu được tiếng. Hãy kiểm tra Micro và thử ghi lại 5–7 giây.');
          return;
        }

        const { dataUrl } = await readBlobAsBase64(finalBlob);
        await processAndSavePrimaryClonedVoice(
          dataUrl,
          `Ghi âm Mic (${elapsedSec}s)`,
          DEFAULT_CLONE_SAMPLE_TEXT
        );
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecordingVoice(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => {
          if (s >= 25) {
            if (recorder.state !== 'inactive') recorder.stop();
            setIsRecordingVoice(false);
            if (recordTimerRef.current) {
              window.clearInterval(recordTimerRef.current);
              recordTimerRef.current = null;
            }
            return 25;
          }
          return s + 1;
        });
      }, 1000);
    } catch (err) {
      stopActiveVoiceRecording();
      const errName = err instanceof Error ? err.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setEnrollError('Bạn chưa cấp quyền Micro. Hãy bấm biểu tượng ổ khóa / Micro trên thanh địa chỉ trình duyệt để cho phép, hoặc tải file âm thanh mẫu.');
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setEnrollError('Không tìm thấy thiết bị Micro trên máy tính. Hãy cắm Micro hoặc dùng nút Tải file âm thanh mẫu.');
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setEnrollError('Micro đang được ứng dụng khác sử dụng. Hãy tắt ứng dụng kia rồi bấm thu âm lại.');
      } else {
        setEnrollError('Không truy cập được Micro. Hãy cấp quyền Micro cho trình duyệt hoặc tải lên tệp âm thanh mẫu.');
      }
    }
  };

  const handleClearPrimaryClonedVoice = () => {
    if (isRecordingVoice) stopActiveVoiceRecording();
    const removeId = primaryClonedVoice?.id ?? PRIMARY_CLONE_ID;
    setClonedVoices((prev) => prev.filter((v) => v.id !== removeId && v.id !== PRIMARY_CLONE_ID));
    if (ttsVoice === PRIMARY_CLONE_VALUE || ttsVoice === `clone:${removeId}`) {
      setTtsVoice(TTS_VOICES[0].id);
    }
    setCloneDoneNotice('');
    setEnrollError('');
    setShowCloneUploader(false);
  };

  const enqueueAudioForBroadcast = (
    title: string,
    sourceLabel: string,
    url: string,
    durationSec?: number,
    origin: 'tts' | 'studio' | 'upload' = 'upload'
  ) => {
    setBroadcastQueue((prev) => [
      {
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        sourceLabel,
        audioUrl: url,
        durationSec,
        origin,
        createdAt: new Date().toISOString().slice(11, 16),
      },
      ...prev,
    ]);
  };

  const handleStopOrPauseTts = (resetToStart = false) => {
    ttsSessionRef.current += 1;
    userPausedTtsRef.current = true;
    cancelActiveTtsSynthesis();
    stopStreamingPlayback();
    if (audioRef.current) {
      audioRef.current.pause();
      if (resetToStart) {
        audioRef.current.currentTime = 0;
      }
    }
    if (resetToStart) {
      setAudioTime(0);
    }
    setIsPlaying(false);
    setIsGeneratingTts(false);
    setTtsProgress(null);
    setSpeakingSentenceInfo(null);
  };

  const handleGenerateTts = async (textOverride?: string, profileOverride?: ClonedVoiceProfile | null) => {
    const content = (textOverride ?? ttsText).trim();
    if (!content) {
      setTtsError('Vui lòng nhập nội dung văn bản cần chuyển sang giọng nói.');
      return;
    }

    const activeProfile = profileOverride !== undefined ? profileOverride : selectedClonedVoice;
    const isCloneRequested = profileOverride !== undefined ? Boolean(profileOverride) : ttsVoice.startsWith('clone:');
    // Nếu người dùng đang chọn Giọng nhân bản nhưng chưa nạp file hoặc ghi âm mẫu -> mở ngay nút nạp ở trên
    if (
      isCloneRequested &&
      (!activeProfile ||
        (!(activeProfile.referenceAudioBase64 && activeProfile.referenceAudioBase64.length > 256) &&
          !(activeProfile.sampleAudioDataUrl && activeProfile.sampleAudioDataUrl.length > 256)))
    ) {
      setShowCloneUploader(true);
      setTtsError(
        'Giọng nhân bản của tôi chưa có mẫu giọng. Hãy bấm "Tải file mẫu" hoặc "Ghi âm Mic" ở thanh phía trên trước, rồi bấm chuyển MP3.'
      );
      return;
    }
    const effectiveVoiceId = resolveOfflineVoiceId(
      activeProfile ? activeProfile.baseVoice : ttsVoice
    );
    const effectiveSpec = OFFLINE_VOICE_SPECS[effectiveVoiceId];

    // Dừng mọi luồng phát đang chạy trước khi tạo mới
    const mySessionId = ++ttsSessionRef.current;
    userPausedTtsRef.current = false;
    cancelActiveTtsSynthesis();
    if (audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
    }
    stopStreamingPlayback();

    const isStaleOrStopped = () =>
      mySessionId !== ttsSessionRef.current || userPausedTtsRef.current;

    setTtsError('');
    setSpeakingSentenceInfo(null);
    setIsGeneratingTts(true);
    setTtsProgress({ phase: 'engine', percent: 8, message: 'Đang chuyển văn bản thành giọng nói...' });
    try {
      const baseTitle = `${ttsTitle.trim() || 'Giọng đọc phát thanh'}${
        activeProfile ? ` (${activeProfile.name})` : ''
      }`;

      const result = await synthesizeOfflineNeuralTts({
        text: content,
        voiceId: effectiveVoiceId,
        clonedProfile: activeProfile,
        speed: ttsSpeed,
        pitchSemitones: ttsPitch,
        qualityMode: ttsQualityMode,
        // Chỉ xuất hiện file & phát sau khi chuyển xong hoàn toàn 100%
        streamPlayback: false,
        onProgress: (p) => {
          if (!isStaleOrStopped()) setTtsProgress(p);
        },
        onSpeakingSentence: (info) => {
          if (!isStaleOrStopped()) setSpeakingSentenceInfo(info);
        },
        onPartialAudio: (partial) => {
          if (isStaleOrStopped()) return;
          setLastFirstChunkMs((prev) => (prev === null ? partial.elapsedMs : prev));
        },
      });

      if (isStaleOrStopped()) {
        return;
      }

      setLastTtsElapsedMs(result.elapsedMs);
      setLastFirstChunkMs(result.firstChunkMs ?? null);

      const voiceDisplay = activeProfile
        ? `${activeProfile.name}${result.clonedReal ? ' (Nhân bản thật AI)' : ' (Giọng riêng)'}`
        : result.engineLabel || `${effectiveSpec.name} (${effectiveSpec.gender})`;

      const finalTitle = baseTitle;

      // Chuyển xong hoàn toàn mới nạp file kết quả vào trình phát & danh sách bên trái
      setAudioUrl(result.dataUrl);
      setAudioTitle(finalTitle);
      setAudioTime(0);
      setIsPlaying(false);

      if (!textOverride) {
        const nowTime = new Date().toISOString().slice(11, 16);
        const clip: TtsAudioClip = {
          id: `tts-${Date.now()}`,
          title: finalTitle,
          voiceLabel: voiceDisplay,
          textPreview: content.slice(0, 160),
          audioUrl: result.dataUrl,
          durationSec: result.durationSec,
          createdAt: nowTime,
        };
        setTtsLibrary((prev) => [clip, ...prev]);

        enqueueAudioForBroadcast(
          finalTitle,
          `Giọng đọc Mục 1 (${ttsSpeed.toFixed(2)}x, cao độ ${ttsPitch >= 0 ? `+${ttsPitch}` : ttsPitch})`,
          result.dataUrl,
          result.durationSec,
          'tts'
        );
      }

      if (streamPlaybackEnabled && !isStaleOrStopped()) {
        setTimeout(() => {
          if (isStaleOrStopped()) return;
          stopStreamingPlayback();
          if (audioRef.current) {
            audioRef.current.currentTime = 0;
            audioRef.current.play().then(() => {
              if (!isStaleOrStopped()) setIsPlaying(true);
              else audioRef.current?.pause();
            }).catch(() => {});
          }
        }, 120);
      } else {
        setTimeout(() => {
          stopStreamingPlayback();
          if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.currentTime = 0;
          }
          setIsPlaying(false);
        }, 60);
      }
    } catch (err) {
      if (isTtsCancelledError(err) || mySessionId !== ttsSessionRef.current) {
        // Người dùng đã bấm Tạm dừng / Dừng -> dừng hẳn, không báo lỗi và không chạy tiếp
        return;
      }
      setTtsError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mySessionId === ttsSessionRef.current) {
        setIsGeneratingTts(false);
        setTimeout(() => {
          if (mySessionId === ttsSessionRef.current) {
            setTtsProgress(null);
            setSpeakingSentenceInfo(null);
          }
        }, 1200);
      }
    }
  };

  const handleSynthesizeSlotAudio = async (slot: StudioSlot) => {
    if (!slot.script.trim()) {
      setStudioError(`Clip "${slot.title}" chưa có lời đọc để chuyển thành âm thanh.`);
      return;
    }
    setStudioError('');
    setSynthesizingSlotId(slot.id);
    try {
      const result = await synthesizeOfflineNeuralTts({
        text: slot.script.trim(),
        voiceId: activeOfflineVoiceId,
        clonedProfile: selectedClonedVoice,
        speed: ttsSpeed,
        pitchSemitones: ttsPitch,
      });

      let peaks: number[] | undefined;
      try {
        const wf = await extractWaveformPeaks(result.dataUrl, 40);
        peaks = wf.peaks;
      } catch {
        // Bỏ qua nếu không trích xuất được sóng mẫu
      }
      const speakerTag = selectedClonedVoice ? selectedClonedVoice.name : activeOfflineVoiceSpec.name;
      setSlots((prev) =>
        prev.map((s) =>
          s.id === slot.id
            ? {
                ...s,
                audioUrl: result.dataUrl,
                audioName: `Giọng ${speakerTag} (${result.durationSec.toFixed(1)}s)`,
                durationSec: result.durationSec,
                waveformPeaks: peaks ?? s.waveformPeaks,
              }
            : s
        )
      );
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : String(err));
    } finally {
      setSynthesizingSlotId(null);
    }
  };

  const handleUploadSlotAudio = (slotId: string, file: File) => {
    const url = URL.createObjectURL(file);
    setSlots((prev) =>
      prev.map((s) => (s.id === slotId ? { ...s, audioUrl: url, audioName: file.name } : s))
    );
    extractWaveformPeaks(url, 40)
      .then((wf) => {
        setSlots((prev) =>
          prev.map((s) =>
            s.id === slotId ? { ...s, durationSec: wf.durationSec, waveformPeaks: wf.peaks } : s
          )
        );
      })
      .catch(() => {});
  };

  const handleAddBulletinSlot = (b: BulletinRecord) => {
    const script = [b.intro, b.body, b.outro].filter(Boolean).join('\n\n');
    const words = script.trim().split(/\s+/).filter(Boolean).length;
    const estDur = Math.max(4, Math.round((words / 2.6) * 10) / 10);

    setSlots((prev) => {
      let voiceEnd = 2.2;
      for (const s of prev) {
        const tId = s.trackId || (s.itemType === 'intro_music' ? 'intro' : s.itemType === 'outro_music' ? 'outro' : s.itemType === 'bgm_music' ? 'bgm' : 'voice');
        if (tId === 'voice') {
          const sStart = typeof s.startSec === 'number' ? s.startSec : 2.2;
          const sDur = s.durationSec && s.durationSec > 0 ? s.durationSec : 8;
          voiceEnd = Math.max(voiceEnd, sStart + sDur + 0.6);
        }
      }
      const newSlot: StudioSlot = {
        id: `news-${Date.now()}`,
        trackId: 'voice',
        startSec: Math.round(voiceEnd * 10) / 10,
        slotType: 'Nội dung tin',
        title: b.title,
        itemType: 'speech',
        script,
        durationSec: estDur,
        trimStartSec: 0,
        trimEndSec: 0,
        fadeInSec: 0.05,
        fadeOutSec: 0.1,
        volumePct: 100,
      };
      const outroIdx = prev.findIndex((s) => s.itemType === 'outro_music');
      if (outroIdx >= 0) {
        const copy = [...prev];
        const outroSlot = copy[outroIdx];
        const neededOutroStart = newSlot.startSec! + estDur + 0.4;
        if (typeof outroSlot.startSec === 'number' && outroSlot.startSec < neededOutroStart) {
          copy[outroIdx] = { ...outroSlot, startSec: Math.round(neededOutroStart * 10) / 10 };
        }
        copy.splice(outroIdx, 0, newSlot);
        return copy;
      }
      return [...prev, newSlot];
    });
  };

  const prepareStudioSlotsForMix = async (): Promise<StudioSlot[]> => {
    const preparedSlots: StudioSlot[] = [];
    for (const slot of slots) {
      if (slot.itemType === 'speech' && !slot.audioUrl && slot.script.trim()) {
        const result = await synthesizeOfflineNeuralTts({
          text: slot.script.trim(),
          voiceId: activeOfflineVoiceId,
          clonedProfile: selectedClonedVoice,
          speed: ttsSpeed,
          pitchSemitones: ttsPitch,
        });
        let peaks: number[] | undefined;
        try {
          const wf = await extractWaveformPeaks(result.dataUrl, 40);
          peaks = wf.peaks;
        } catch {
          // ignore
        }
        const speakerTag = selectedClonedVoice ? selectedClonedVoice.name : activeOfflineVoiceSpec.name;
        preparedSlots.push({
          ...slot,
          audioUrl: result.dataUrl,
          audioName: `Giọng ${speakerTag} (${result.durationSec.toFixed(1)}s)`,
          durationSec: result.durationSec,
          waveformPeaks: peaks,
        });
      } else {
        preparedSlots.push(slot);
      }
    }
    setSlots(preparedSlots);
    return preparedSlots;
  };

  const handleAiArrangeProgram = async () => {
    if (bulletins.length === 0) {
      setStudioError('Kho lưu trữ chưa có bản tin nào. Hãy lưu ít nhất 1 bản tin trước.');
      return;
    }
    setStudioError('');
    setIsArranging(true);
    try {
      const resp = await fetch('/api/ai/arrange-program', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bulletins: bulletins.slice(0, 8),
          programTitle,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Lỗi sắp xếp chương trình.');

      const estSpeechDur = (text: string) => {
        const w = text.trim().split(/\s+/).filter(Boolean).length;
        return Math.max(4, Math.round((w / 2.6) * 10) / 10);
      };

      const greetingText = data.greeting_script || '';
      const greetingDur = estSpeechDur(greetingText);
      let cursorSec = 2.2;

      const newSlots: StudioSlot[] = [
        {
          id: 'open-music',
          trackId: 'intro',
          startSec: 0,
          slotType: 'Nhạc dạo đầu',
          title: 'Nhạc dạo đầu chương trình',
          itemType: 'intro_music',
          script: '',
          audioName: 'Nhạc hiệu kèn đồng mở đầu (Mặc định)',
          durationSec: 2.2,
          fadeInSec: 0.05,
          fadeOutSec: 0.15,
          volumePct: 100,
        },
        {
          id: 'greeting',
          trackId: 'voice',
          startSec: cursorSec,
          slotType: 'Nội dung tin',
          title: 'Lời chào mở đầu',
          itemType: 'speech',
          script: greetingText,
          durationSec: greetingDur,
          fadeInSec: 0.05,
          fadeOutSec: 0.1,
          volumePct: 100,
        },
      ];
      cursorSec += greetingDur + 0.6;

      for (const item of data.ordered_items || []) {
        const matched = bulletins.find((b) => b.id === item.id);
        const script = matched ? [matched.intro, matched.body, matched.outro].filter(Boolean).join('\n\n') : '';
        const dur = estSpeechDur(script);
        newSlots.push({
          id: `slot-${item.id}`,
          trackId: 'voice',
          startSec: Math.round(cursorSec * 10) / 10,
          slotType: 'Nội dung tin',
          title: item.title || matched?.title || 'Bản tin',
          itemType: 'speech',
          transitionBefore: item.transition_before || '',
          script,
          durationSec: dur,
          fadeInSec: 0.05,
          fadeOutSec: 0.1,
          volumePct: 100,
        });
        cursorSec += dur + 0.6;
      }

      const closingText = data.closing_script || '';
      const closingDur = estSpeechDur(closingText);

      newSlots.push(
        {
          id: 'closing',
          trackId: 'voice',
          startSec: Math.round(cursorSec * 10) / 10,
          slotType: 'Nội dung tin',
          title: 'Lời kết chương trình',
          itemType: 'speech',
          script: closingText,
          durationSec: closingDur,
          fadeInSec: 0.05,
          fadeOutSec: 0.1,
          volumePct: 100,
        },
        {
          id: 'bgm-auto-pad',
          trackId: 'bgm',
          startSec: 1.8,
          slotType: 'Nhạc nền',
          title: 'Nhạc nền êm dịu (Rãnh BGM)',
          itemType: 'bgm_music',
          bgmPresetId: bgmPreset === 'none' ? 'ceremonial' : bgmPreset,
          script: '',
          audioName: 'Nhạc nền tự động theo chương trình',
          durationSec: Math.max(8, Math.round((cursorSec + closingDur - 1.5) * 10) / 10),
          fadeInSec: 0.8,
          fadeOutSec: 1.2,
          volumePct: 30,
        },
        {
          id: 'close-music',
          trackId: 'outro',
          startSec: Math.round((cursorSec + closingDur + 0.3) * 10) / 10,
          slotType: 'Nhạc dạo cuối',
          title: 'Nhạc dạo cuối kết thúc chương trình',
          itemType: 'outro_music',
          script: '',
          audioName: 'Nhạc hiệu kết thúc chương trình (Mặc định)',
          durationSec: 2.2,
          fadeInSec: 0.05,
          fadeOutSec: 0.25,
          volumePct: 100,
        }
      );

      setProgramTitle(data.program_title || programTitle);
      setSlots(newSlots);
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsArranging(false);
    }
  };

  const handleTriggerScheduledBroadcast = (item: BroadcastScheduleItem) => {
    if (item.sourceType === 'audio' && item.audioUrl) {
      enqueueAudioForBroadcast(
        item.title,
        `Theo lịch ${item.time}`,
        item.audioUrl,
        item.durationMin * 60
      );
      setActiveView('radio');
      return;
    }
    if (item.sourceType === 'bulletin') {
      const matched = bulletins.find((b) => b.id === item.sourceId) || bulletins[0];
      if (matched) {
        setTtsTitle(matched.title);
        setTtsText([matched.intro, matched.body, matched.outro].filter(Boolean).join('\n\n'));
      }
      setActiveView('radio');
      return;
    }
    setActiveView('radio');
  };

  const handleSendAudioToStudio = (item: BroadcastAudioItem) => {
    const newId = `audio-clip-${Date.now()}`;
    setSlots((prev) => {
      let voiceEnd = 2.2;
      for (const s of prev) {
        if ((s.trackId || 'voice') === 'voice') {
          const sStart = typeof s.startSec === 'number' ? s.startSec : 2.2;
          const sDur = s.durationSec && s.durationSec > 0 ? s.durationSec : 8;
          voiceEnd = Math.max(voiceEnd, sStart + sDur + 0.4);
        }
      }
      const slot: StudioSlot = {
        id: newId,
        trackId: 'voice',
        startSec: Math.round(voiceEnd * 10) / 10,
        slotType: 'Nội dung tin',
        title: item.title,
        itemType: 'speech',
        script: '',
        audioUrl: item.audioUrl,
        audioName: item.sourceLabel,
        durationSec: item.durationSec || 12,
        trimStartSec: 0,
        trimEndSec: 0,
        fadeInSec: 0.05,
        fadeOutSec: 0.1,
        volumePct: 100,
      };
      return [...prev, slot];
    });
    extractWaveformPeaks(item.audioUrl, 40)
      .then((wf) => {
        setSlots((prev) =>
          prev.map((s) =>
            s.id === newId ? { ...s, durationSec: wf.durationSec, waveformPeaks: wf.peaks } : s
          )
        );
      })
      .catch(() => {});
    setActiveView('studio');
  };

  const handleScheduleFromBulletin = (b: BulletinRecord) => {
    const newEntry: BroadcastScheduleItem = {
      id: `sched-${Date.now()}`,
      title: b.title,
      time: '11:30',
      days: ['T2', 'T3', 'T4', 'T5', 'T6'],
      sourceType: 'bulletin',
      sourceId: b.id,
      sourceLabel: `Bản tin: ${b.title}`,
      durationMin: 15,
      note: `Chuyên mục: ${b.category}`,
      enabled: true,
      remindBeforeMin: 5,
    };
    setSchedules((prev) => [newEntry, ...prev]);
    setActiveView('schedule');
  };

  const formatSec = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  };

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      programTitle,
      ttsVoice,
      ttsQualityMode,
      ttsSpeed,
      ttsPitch,
      streamPlaybackEnabled,
      voiceVolume,
      bgmVolume,
      gapMs,
      reminderEnabled,
      reminderSound,
      bulletins,
      clonedVoices,
      schedules,
      customRadioStations: radioStations.filter((s) => s.isCustom),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sao_luu_truyen_thanh_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = (jsonText: string): { ok: boolean; message: string } => {
    try {
      const data = JSON.parse(jsonText) as Record<string, unknown>;
      if (!data || typeof data !== 'object') {
        return { ok: false, message: 'Tệp sao lưu không hợp lệ.' };
      }
      if (typeof data.programTitle === 'string') setProgramTitle(data.programTitle);
      if (typeof data.ttsVoice === 'string') setTtsVoice(data.ttsVoice);
      if (data.ttsQualityMode === 'broadcast' || data.ttsQualityMode === 'fast') {
        setTtsQualityMode('fast');
      }
      if (typeof data.ttsSpeed === 'number') setTtsSpeed(data.ttsSpeed);
      if (typeof data.ttsPitch === 'number') setTtsPitch(data.ttsPitch);
      if (typeof data.streamPlaybackEnabled === 'boolean') setStreamPlaybackEnabled(data.streamPlaybackEnabled);
      if (typeof data.voiceVolume === 'number') setVoiceVolume(data.voiceVolume);
      if (typeof data.bgmVolume === 'number') setBgmVolume(data.bgmVolume);
      if (typeof data.gapMs === 'number') setGapMs(data.gapMs);
      if (typeof data.reminderEnabled === 'boolean') setReminderEnabled(data.reminderEnabled);
      if (typeof data.reminderSound === 'boolean') setReminderSound(data.reminderSound);
      if (Array.isArray(data.bulletins)) setBulletins(data.bulletins as BulletinRecord[]);
      if (Array.isArray(data.clonedVoices)) setClonedVoices(data.clonedVoices as ClonedVoiceProfile[]);
      if (Array.isArray(data.schedules)) setSchedules(data.schedules as BroadcastScheduleItem[]);
      if (Array.isArray(data.customRadioStations)) {
        const custom = data.customRadioStations as RadioStation[];
        setRadioStations([...DEFAULT_RADIO_STATIONS, ...custom]);
      }
      return { ok: true, message: 'Đã khôi phục dữ liệu và cài đặt hệ thống thành công.' };
    } catch {
      return { ok: false, message: 'Không thể đọc tệp JSON sao lưu. Vui lòng kiểm tra lại tệp.' };
    }
  };

  const handleResetDefaults = () => {
    setProgramTitle('Chương trình Phát thanh');
    setTtsVoice(TTS_VOICES[0].id);
    setTtsQualityMode('broadcast');
    setTtsSpeed(1.0);
    setTtsPitch(0);
    setStreamPlaybackEnabled(false);
    setVoiceVolume(100);
    setBgmVolume(22);
    setGapMs(700);
    setReminderEnabled(true);
    setReminderSound(true);
  };

  const pageTitles: Record<NavSection, { title: string; subtitle: string }> = {
    tts: {
      title: '01. Chuyển văn bản thành giọng nói',
      subtitle: 'Nhập nội dung, chọn giọng đọc phát thanh và tùy chỉnh tốc độ, cao độ',
    },
    studio: {
      title: '02. Phòng thu, dựng tin truyền thanh',
      subtitle: 'Thu âm trực tiếp, ghép giọng đọc, nhạc nền, nhạc dạo và bộ lọc hiệu ứng phát thanh',
    },
    radio: {
      title: '03. Phát tin',
      subtitle: 'Phát trực tiếp các tệp đã biên tập hoặc tiếp sóng các kênh Radio',
    },
    archive: {
      title: '04. Quản lý văn bản & file âm thanh',
      subtitle: 'Lưu tên văn bản kèm file đính kèm và quản lý các tệp âm thanh đã hoàn thiện',
    },
    schedule: {
      title: '05. Lịch phát tin truyền thanh',
      subtitle: 'Lịch phát tin theo từng tuần trong tháng và bật chuông nhắc phát sóng',
    },
    settings: {
      title: '06. Cài đặt hệ thống',
      subtitle: 'Cấu hình giọng đọc mặc định, phòng thu, chuông nhắc lịch và sao lưu dữ liệu cục bộ',
    },
    python: {
      title: '04. Quản lý tin truyền thanh',
      subtitle: 'Lưu trữ, tìm kiếm bản tin Word (.docx/.doc) và tệp âm thanh đã hoàn thiện',
    },
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col bg-[#F7F5F0] text-[#1F1A17] overflow-x-hidden">
        <audio
          ref={audioRef}
          src={audioUrl ?? undefined}
          onTimeUpdate={() => setAudioTime(audioRef.current?.currentTime ?? 0)}
          onLoadedMetadata={() => setAudioDuration(audioRef.current?.duration ?? 0)}
          onEnded={() => setIsPlaying(false)}
        />

        {/* Thông báo nhắc phát tin nổi toàn ứng dụng */}
        <AnimatePresence>
          {activeReminder && (
            <motion.div
              key="global-reminder-toast"
              initial={{ opacity: 0, y: -24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -18, scale: 0.96 }}
              transition={{ duration: 0.28, ease: CINEMATIC_EASE }}
              className="fixed top-4 right-4 z-50 max-w-md w-[calc(100vw-2rem)] rounded-2xl bg-gradient-to-r from-[#5E0A10] via-[#8E1117] to-[#5E0A10] border-2 border-[#F0C860] text-white p-4 shadow-[0_18px_42px_rgba(45,6,9,0.45)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#FCE59A]/20 border border-[#FCE59A]/60 flex items-center justify-center shrink-0">
                    <BellRing className="w-5 h-5 text-[#FCE59A]" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#FCE59A]">
                      {activeReminder.isAdvance
                        ? `Nhắc lịch phát sóng (còn ${activeReminder.leadMin} phút)`
                        : `Đến giờ phát sóng (${activeReminder.item.time})`}
                    </div>
                    <div className="text-sm font-extrabold text-white mt-0.5 truncate">
                      {activeReminder.item.time} — {activeReminder.item.title}
                    </div>
                    <div className="text-xs text-[#FDE8B0] truncate mt-0.5">
                      {activeReminder.item.sourceLabel}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveReminder(null)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/25 text-white cursor-pointer shrink-0"
                  aria-label="Đóng thông báo nhắc lịch"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center justify-end gap-2 mt-3 pt-2.5 border-t border-white/15">
                <button
                  type="button"
                  onClick={() => setActiveReminder(null)}
                  className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold cursor-pointer"
                >
                  Để sau
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = activeReminder.item;
                    setActiveReminder(null);
                    handleTriggerScheduledBroadcast(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-gradient-to-b from-[#F8DC7C] to-[#E3B23C] text-[#4A080B] text-xs font-extrabold hover:brightness-105 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Mở Phát tin ngay</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Cửa sổ quản lý hồ sơ & tài khoản cán bộ */}
        <AnimatePresence>
          {showAccountModal && currentUser && (
            <AccountModal
              currentUser={currentUser}
              accounts={accounts}
              onClose={() => setShowAccountModal(false)}
              onUpdateAccount={handleUpdateAccount}
              onDeleteAccount={handleDeleteAccount}
              onSwitchAccount={handleSwitchAccount}
              onLogout={handleLogout}
            />
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {/* MÀN HÌNH 1: TRANG MỞ ĐẦU KÈM ĐĂNG NHẬP & QUẢN LÝ TÀI KHOẢN */}
          {activeView === 'portal' ? (
            <PortalLoginScreen
              accounts={accounts}
              currentUser={currentUser}
              onLoginSuccess={handleLoginSuccess}
              onRegisterAccount={handleRegisterAccount}
              onUpdateAccount={handleUpdateAccount}
              onContinueWorkspace={() => setActiveView('tts')}
              onLogout={handleLogout}
            />
          ) : (
            /* KHÔNG GIAN LÀM VIỆC: THANH TÊN PHẦN MỀM LỚN CĂN GIỮA + 5 CHỨC NĂNG MÀU SẮC MƯỢT MÀ */
            <div key="authenticated-shell" className="flex-1 flex flex-col min-h-screen">
              <AppHeaderBar
                activeView={activeView}
                onSelectView={(v) => setActiveView(v)}
                onGoPortal={() => setActiveView('portal')}
                currentUser={currentUser}
                onOpenAccount={() => setShowAccountModal(true)}
              />

              <motion.main
                key={`workspace-${activeView}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.24, ease: CINEMATIC_EASE }}
                className="flex-1 w-full bg-[#F7F5F0] overflow-y-auto"
              >
                <div className="max-w-[1320px] mx-auto w-full px-4 sm:px-6 lg:px-8 py-5 space-y-4">
                  {/* Tiêu đề gọn của chức năng đang mở */}
                  <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-[#E5DEC9]">
                    <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[#7D1017]">
                      {pageTitles[activeView].title}
                    </h2>
                    <p className="text-xs text-[#6B615A]">
                      {pageTitles[activeView].subtitle}
                    </p>
                  </div>

                  <div>
                        {/* CHỨC NĂNG 1: CHUYỂN VĂN BẢN THÀNH GIỌNG NÓI & NHÂN BẢN GIỌNG (TÍCH HỢP SẴN TRONG APP · OFFLINE 100%) */}
                        {activeView === 'tts' && (
                          <div className="space-y-5">
                            {/* GIỌNG NHÂN BẢN SẴN CÓ — CHỈ CẦN TẢI FILE HOẶC GHI ÂM MIC LÀ TỰ LƯU & CHỌN SẴN */}
                            <section className="bg-white border border-[#E6E1D8] rounded-2xl p-4 sm:p-5 space-y-3">
                              <input
                                ref={voiceFileInputRef}
                                type="file"
                                accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm"
                                onChange={handleUploadVoiceSample}
                                className="hidden"
                              />

                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="min-w-0 space-y-0.5">
                                  <h2 className="text-sm font-bold text-[#1F1A17] flex flex-wrap items-center gap-2">
                                    <Waves className="w-4 h-4 text-[#A61B24] shrink-0" />
                                    <span>Giọng nhân bản của tôi</span>
                                    {hasPrimaryCloneSample && !isAnalyzingVoice && (
                                      <span className="text-xs font-semibold text-[#116B55]">
                                        · {isPrimaryCloneSelected ? 'Đang chọn · Sẵn sàng chuyển MP3' : 'Đã sẵn sàng'}
                                      </span>
                                    )}
                                  </h2>
                                  {isAnalyzingVoice ? (
                                    <p className="text-xs font-semibold text-[#A61B24]">
                                      Đang tự động xử lý mẫu giọng và lưu vào Giọng nhân bản của tôi...
                                    </p>
                                  ) : cloneDoneNotice && !showCloneUploader && !isRecordingVoice ? (
                                    <p className="text-xs font-semibold text-[#116B55]">{cloneDoneNotice}</p>
                                  ) : hasPrimaryCloneSample && primaryClonedVoice ? (
                                    <p className="text-xs text-[#6B615A] truncate">
                                      {primaryClonedVoice.acousticSummary}
                                    </p>
                                  ) : (
                                    <p className="text-xs text-[#6B615A]">
                                      Tải 1 file giọng nói (MP3/WAV) hoặc ghi âm trực tiếp bằng Mic — hệ thống tự lưu xong là bấm chuyển văn bản sang MP3 ngay.
                                    </p>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  {hasPrimaryCloneSample && !showCloneUploader && !isRecordingVoice ? (
                                    <>
                                      {!isPrimaryCloneSelected && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setTtsVoice(PRIMARY_CLONE_VALUE);
                                            setTtsError('');
                                          }}
                                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold shadow-sm cursor-pointer transition-colors whitespace-nowrap"
                                        >
                                          <Volume2 className="w-3.5 h-3.5 text-[#F8DC7C]" />
                                          <span>Dùng giọng này</span>
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (!primaryClonedVoice) return;
                                          const srcUrl =
                                            primaryClonedVoice.sampleAudioDataUrl ||
                                            `data:${primaryClonedVoice.referenceAudioMime || 'audio/wav'};base64,${primaryClonedVoice.referenceAudioBase64}`;
                                          setAudioUrl(srcUrl);
                                          setAudioTitle('Mẫu giọng gốc — Giọng nhân bản của tôi');
                                          setTimeout(() => {
                                            audioRef.current?.play().then(() => setIsPlaying(true)).catch(() => {});
                                          }, 80);
                                        }}
                                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DFD8CC] bg-[#FAF8F4] hover:bg-[#F2EFE8] text-[#1F1A17] text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
                                      >
                                        <Play className="w-3.5 h-3.5 text-[#116B55]" />
                                        <span>Nghe mẫu</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isAnalyzingVoice}
                                        onClick={() => {
                                          setCloneDoneNotice('');
                                          setEnrollError('');
                                          setShowCloneUploader(true);
                                        }}
                                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DFD8CC] bg-white hover:border-[#A61B24] hover:text-[#A61B24] text-[#1F1A17] text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap disabled:opacity-50"
                                      >
                                        <Mic className="w-3.5 h-3.5" />
                                        <span>Đổi file / Ghi lại</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={handleClearPrimaryClonedVoice}
                                        title="Xóa mẫu giọng nhân bản"
                                        className="p-2 rounded-xl border border-[#EAE4D9] bg-white text-[#786D66] hover:text-[#A61B24] hover:border-[#E9C6C8] hover:bg-[#FDF4F4] cursor-pointer transition-colors"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isAnalyzingVoice}
                                        onClick={handleToggleVoiceRecording}
                                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold shadow-sm cursor-pointer transition-colors whitespace-nowrap disabled:opacity-50 ${
                                          isRecordingVoice
                                            ? 'bg-[#B42318] hover:bg-[#912018] text-white'
                                            : 'bg-[#A61B24] hover:bg-[#8C151D] text-white'
                                        }`}
                                      >
                                        {isRecordingVoice ? (
                                          <Square className="w-3.5 h-3.5 text-[#F8DC7C]" />
                                        ) : (
                                          <Mic className="w-3.5 h-3.5 text-[#F8DC7C]" />
                                        )}
                                        <span className="tabular-nums">
                                          {isRecordingVoice
                                            ? `Dừng & Lưu (${String(recordSeconds).padStart(2, '0')}s / 25s)`
                                            : 'Ghi âm Mic'}
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isRecordingVoice || isAnalyzingVoice}
                                        onClick={() => voiceFileInputRef.current?.click()}
                                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DDD6CA] bg-white hover:border-[#A61B24] hover:text-[#A61B24] text-[#1F1A17] text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap disabled:opacity-50"
                                      >
                                        <Upload className="w-3.5 h-3.5" />
                                        <span>Tải file mẫu (MP3/WAV)</span>
                                      </button>
                                      {hasPrimaryCloneSample && showCloneUploader && !isRecordingVoice && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setShowCloneUploader(false);
                                            setEnrollError('');
                                          }}
                                          className="px-2.5 py-2 rounded-xl text-xs font-semibold text-[#6B615A] hover:text-[#1F1A17] cursor-pointer whitespace-nowrap"
                                        >
                                          Đóng
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>

                              {isRecordingVoice && (
                                <div className="rounded-xl bg-[#FDF8F8] border border-[#E9C6C8] p-3 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#8C151D] tabular-nums">
                                    <span>Đang thu âm Mic — đọc rõ 6–10 giây rồi bấm &ldquo;Dừng &amp; Lưu&rdquo; là tự tạo xong giọng nhân bản</span>
                                    <span>Mức Mic: {micLevelPct}%</span>
                                  </div>
                                  <div className="h-2 w-full rounded-full bg-[#F1ECE3] overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-gradient-to-r from-[#116B55] via-[#D49A2A] to-[#B42318] transition-all duration-75"
                                      style={{ width: `${Math.max(4, micLevelPct)}%` }}
                                    />
                                  </div>
                                  <p className="text-xs text-[#4A413B] italic">
                                    Gợi ý câu đọc: &ldquo;{DEFAULT_CLONE_SAMPLE_TEXT}&rdquo;
                                  </p>
                                </div>
                              )}

                              {enrollError && (
                                <div className="p-2.5 rounded-xl bg-[#FEF2F2] border border-[#F3C4C0] text-xs font-medium text-[#B42318]">
                                  {enrollError}
                                </div>
                              )}
                            </section>

                            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                              {/* CỘT TRÁI: HIỂN THỊ CÁC FILE ÂM THANH SAU KHI CHUYỂN XONG */}
                              <section className="xl:col-span-5 bg-white border border-[#E6E1D8] rounded-2xl p-5 sm:p-6 space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F0ECE4]">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <FileAudio className="w-4 h-4 text-[#A61B24] shrink-0" />
                                    <h2 className="text-sm font-bold text-[#1F1A17] truncate">
                                      File đã chuyển xong
                                    </h2>
                                    {ttsLibrary.length > 0 && (
                                      <span className="text-xs font-semibold text-[#6B615A] tabular-nums">
                                        ({ttsLibrary.length})
                                      </span>
                                    )}
                                  </div>
                                  {ttsLibrary.length > 0 && (
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (!confirmClearTts) {
                                            setConfirmClearTts(true);
                                            window.setTimeout(() => setConfirmClearTts(false), 4000);
                                            return;
                                          }
                                          setTtsLibrary([]);
                                          setConfirmClearTts(false);
                                          if (audioRef.current) {
                                            audioRef.current.pause();
                                            audioRef.current.currentTime = 0;
                                          }
                                          setIsPlaying(false);
                                          setAudioUrl(null);
                                          setAudioTitle('');
                                        }}
                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                                          confirmClearTts
                                            ? 'bg-[#A61B24] text-white'
                                            : 'text-[#A61B24] hover:bg-[#FCE8E9]'
                                        }`}
                                      >
                                        <Trash2 className="w-3 h-3" />
                                        <span>{confirmClearTts ? 'Bấm nữa để xóa hết' : 'Xóa tất cả'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setActiveView('studio')}
                                        className="text-xs font-semibold text-[#116B55] hover:underline cursor-pointer whitespace-nowrap"
                                      >
                                        Phòng thu
                                      </button>
                                    </div>
                                  )}
                                </div>

                                {/* Chỉ hiển thị trình phát sau khi chuyển xong hoàn toàn (không hiện file dang dở khi đang chuyển) */}
                                {audioUrl && !isGeneratingTts && (
                                  <div className="rounded-xl bg-[#241B19] border border-[#D4A44C]/50 p-4 text-white space-y-3">
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                      <div className="min-w-0">
                                        <div className="font-semibold text-[#FCE59A] truncate">{audioTitle}</div>
                                        {lastTtsElapsedMs !== null && (
                                          <div className="text-[10px] text-[#CBBFAD] tabular-nums">
                                            Chuyển xong trong {(lastTtsElapsedMs / 1000).toFixed(1)}s · {isPlaying ? 'Đang phát' : 'Sẵn sàng nghe'}
                                          </div>
                                        )}
                                      </div>
                                      <span className="font-mono text-[11px] text-[#E8DFD3] tabular-nums shrink-0">
                                        {formatSec(audioTime)} / {formatSec(audioDuration)}
                                      </span>
                                    </div>
                                    <input
                                      type="range"
                                      min={0}
                                      max={audioDuration || 0}
                                      step={0.1}
                                      value={audioTime}
                                      onChange={(e) => {
                                        stopStreamingPlayback();
                                        const t = Number(e.target.value);
                                        setAudioTime(t);
                                        if (audioRef.current) audioRef.current.currentTime = t;
                                      }}
                                      className="w-full accent-[#F5D67B] cursor-pointer"
                                    />
                                    <div className="grid grid-cols-3 gap-2">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          userPausedTtsRef.current = false;
                                          stopStreamingPlayback();
                                          const el = audioRef.current;
                                          if (!el) return;
                                          if (el.ended || (el.duration > 0 && el.currentTime >= el.duration - 0.05)) {
                                            el.currentTime = 0;
                                            setAudioTime(0);
                                          }
                                          el.play().then(() => setIsPlaying(true)).catch(() => {});
                                        }}
                                        className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#F5D67B] hover:bg-[#FCE59A] text-[#3B0C0F] text-xs font-bold cursor-pointer"
                                      >
                                        <Play className="w-3.5 h-3.5" />
                                        <span>{!isPlaying && audioTime > 0.2 && audioTime < audioDuration - 0.2 ? 'Phát tiếp' : 'Nghe thử'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={!isPlaying}
                                        onClick={() => handleStopOrPauseTts(false)}
                                        className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-white/12 hover:bg-white/20 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                                      >
                                        <Pause className="w-3.5 h-3.5" />
                                        <span>Tạm dừng</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleStopOrPauseTts(true)}
                                        className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#A61B24]/80 hover:bg-[#A61B24] text-white text-xs font-semibold cursor-pointer"
                                      >
                                        <Square className="w-3.5 h-3.5" />
                                        <span>Dừng</span>
                                      </button>
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-white/10">
                                      <a
                                        href={audioUrl}
                                        download={`${(audioTitle || ttsTitle || 'giong_doc').replace(/\s+/g, '_')}.mp3`}
                                        className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[#FCE59A] text-xs font-semibold"
                                      >
                                        <Download className="w-3.5 h-3.5" />
                                        <span>Tải MP3</span>
                                      </a>
                                      <button
                                        type="button"
                                        onClick={() => setActiveView('studio')}
                                        className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#B46910] hover:bg-[#9A550C] text-white text-xs font-semibold cursor-pointer"
                                      >
                                        <Sliders className="w-3.5 h-3.5" />
                                        <span>Phòng thu</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setActiveView('radio')}
                                        className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#116B55] hover:bg-[#0D5241] text-white text-xs font-semibold cursor-pointer"
                                      >
                                        <Radio className="w-3.5 h-3.5" />
                                        <span>Phát tin</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (audioRef.current) {
                                            audioRef.current.pause();
                                            audioRef.current.currentTime = 0;
                                          }
                                          setIsPlaying(false);
                                          setAudioTime(0);
                                          setAudioDuration(0);
                                          setAudioUrl(null);
                                          setAudioTitle('');
                                        }}
                                        className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-[#A61B24] text-[#FCA5A5] hover:text-white text-xs font-semibold cursor-pointer transition-colors"
                                        title="Đóng trình phát hiện tại"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                        <span>Đóng</span>
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {ttsLibrary.length === 0 ? (
                                  <div className="rounded-xl border border-dashed border-[#DFD8CC] bg-[#FAF8F4] px-4 py-10 text-center space-y-2">
                                    <FileAudio className="w-7 h-7 text-[#B0A69B] mx-auto" />
                                    <div className="text-xs font-bold text-[#4A423D]">
                                      {isGeneratingTts
                                        ? 'Đang chuyển văn bản thành giọng nói...'
                                        : 'Chưa có file âm thanh nào'}
                                    </div>
                                    <p className="text-xs text-[#786D66] leading-relaxed max-w-xs mx-auto">
                                      {isGeneratingTts
                                        ? 'File MP3 hoàn chỉnh sẽ tự động xuất hiện tại đây ngay sau khi chuyển xong 100%.'
                                        : 'Nhập văn bản hoặc tải file Word bên phải rồi bấm Chuyển văn bản thành giọng nói — file chuyển xong sẽ hiện ở đây.'}
                                    </p>
                                  </div>
                                ) : (
                                  <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                                    {ttsLibrary.map((clip) => {
                                      const isLoaded = audioUrl === clip.audioUrl;
                                      return (
                                        <div
                                          key={clip.id}
                                          className={`flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs transition-colors ${
                                            isLoaded
                                              ? 'border-[#A61B24] bg-[#FDF7F7]'
                                              : 'border-[#E6E1D8] bg-[#FAF8F4] hover:bg-white'
                                          }`}
                                        >
                                          <div className="min-w-0 flex-1">
                                            <div className="font-bold text-[#1F1A17] truncate">{clip.title}</div>
                                            <div className="text-[11px] text-[#786D66] tabular-nums truncate mt-0.5">
                                              {clip.voiceLabel} · {formatSec(clip.durationSec)} · {clip.createdAt}
                                            </div>
                                          </div>
                                          <div className="flex items-center gap-1.5 shrink-0">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                stopStreamingPlayback();
                                                setAudioUrl(clip.audioUrl);
                                                setAudioTitle(clip.title);
                                                setAudioTime(0);
                                                setTimeout(() => {
                                                  if (audioRef.current) {
                                                    audioRef.current.currentTime = 0;
                                                    audioRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
                                                  }
                                                }, 80);
                                              }}
                                              className="px-2.5 py-1.5 rounded-lg bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-semibold cursor-pointer transition-colors"
                                            >
                                              Nghe
                                            </button>
                                            <a
                                              href={clip.audioUrl}
                                              download={`${clip.title.replace(/\s+/g, '_')}.mp3`}
                                              className="p-1.5 rounded-lg border border-[#DDD6CA] bg-white text-[#4A423D] hover:text-[#A61B24] hover:border-[#A61B24] transition-colors"
                                              title="Tải file MP3"
                                            >
                                              <Download className="w-3.5 h-3.5" />
                                            </a>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setTtsLibrary((prev) => prev.filter((c) => c.id !== clip.id));
                                                if (audioUrl === clip.audioUrl) {
                                                  audioRef.current?.pause();
                                                  setIsPlaying(false);
                                                  setAudioUrl(null);
                                                  setAudioTitle('');
                                                }
                                              }}
                                              className="p-1.5 rounded-lg border border-[#EAE4D9] bg-white text-[#786D66] hover:text-[#A61B24] hover:border-[#E9C6C8] hover:bg-[#FDF4F4] cursor-pointer transition-colors"
                                              title="Xóa file giọng đọc này"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </section>

                              {/* CỘT PHẢI: SOẠN / NHẬP FILE WORD + NÚT CÀI ĐẶT GIỌNG & TỐC ĐỘ (ẤN VÀO MỚI HIỆN) + CHUYỂN GIỌNG */}
                              <section className="xl:col-span-7 bg-white border border-[#E6E1D8] rounded-2xl p-5 sm:p-6 space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F0ECE4]">
                                  <h2 className="text-sm font-bold text-[#1F1A17]">
                                    Nội dung văn bản chuyển thành giọng nói
                                  </h2>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <input
                                      ref={ttsWordFileInputRef}
                                      type="file"
                                      accept=".docx,.doc,.txt"
                                      onChange={handleImportWordToTts}
                                      className="hidden"
                                    />
                                    <button
                                      type="button"
                                      disabled={isImportingWord}
                                      onClick={() => ttsWordFileInputRef.current?.click()}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#C6D5EE] bg-[#F3F7FD] hover:bg-[#E7EFFB] text-[#1E40AF] text-xs font-bold cursor-pointer transition-colors whitespace-nowrap disabled:opacity-60"
                                    >
                                      <FileUp className="w-3.5 h-3.5" />
                                      <span>{isImportingWord ? 'Đang đọc Word...' : 'Nhập file Word'}</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => setShowVoiceSettings((v) => !v)}
                                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                                        showVoiceSettings
                                          ? 'bg-[#A61B24] border-[#A61B24] text-white'
                                          : 'border-[#DDD6CA] bg-[#FAF8F4] hover:bg-[#F2EFE8] text-[#1F1A17]'
                                      }`}
                                    >
                                      <Settings className="w-3.5 h-3.5" />
                                      <span>Cài đặt giọng &amp; tốc độ</span>
                                      {showVoiceSettings ? (
                                        <ChevronUp className="w-3.5 h-3.5" />
                                      ) : (
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      )}
                                    </button>

                                    {ttsText.trim() && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setTtsText('');
                                          setWordImportNotice('');
                                        }}
                                        className="text-xs font-medium text-[#786D66] hover:text-[#A61B24] cursor-pointer whitespace-nowrap"
                                      >
                                        Xóa chữ
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {/* Dòng tóm tắt cấu hình đang dùng (chữ gọn, không dùng pill) */}
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B615A] tabular-nums">
                                  <span>
                                    Giọng đọc:{' '}
                                    <strong className="text-[#1F1A17]">
                                      {ttsVoice === PRIMARY_CLONE_VALUE
                                        ? `Giọng nhân bản của tôi (${hasPrimaryCloneSample ? 'Đã sẵn sàng' : 'Chưa nạp mẫu'})`
                                        : selectedClonedVoice
                                        ? `${selectedClonedVoice.name} (Nhân bản)`
                                        : activeOfflineVoiceSpec.name}
                                    </strong>{' '}
                                    · Tốc độ: <strong className="text-[#1F1A17]">{ttsSpeed.toFixed(2)}x</strong> · Cao độ:{' '}
                                    <strong className="text-[#1F1A17]">
                                      {ttsPitch > 0 ? `+${ttsPitch}` : ttsPitch}
                                    </strong>
                                  </span>
                                  {wordImportNotice && (
                                    <span className="font-semibold text-[#116B55]">{wordImportNotice}</span>
                                  )}
                                </div>

                                {/* KHUNG CÀI ĐẶT GIỌNG ĐỌC & TỐC ĐỘ — ẨN MẶC ĐỊNH, ẤN "Cài đặt giọng & tốc độ" MỚI HIỆN RA */}
                                <AnimatePresence>
                                  {showVoiceSettings && (
                                    <motion.div
                                      key="tts-voice-settings-panel"
                                      initial={{ opacity: 0, y: -6 }}
                                      animate={{ opacity: 1, y: 0 }}
                                      exit={{ opacity: 0, y: -6 }}
                                      transition={{ duration: 0.18, ease: CINEMATIC_EASE }}
                                      className="rounded-xl border border-[#DFB350] bg-[#FDFBF6] p-4 space-y-4"
                                    >
                                      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#EFE8DA]">
                                        <span className="text-xs font-bold text-[#1F1A17]">
                                          Cài đặt Giọng đọc, Tốc độ &amp; Cao độ
                                        </span>
                                        <div className="flex items-center gap-3">
                                          {(ttsSpeed !== 1.0 || ttsPitch !== 0) && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setTtsSpeed(1.0);
                                                setTtsPitch(0);
                                              }}
                                              className="text-xs font-semibold text-[#A61B24] hover:underline cursor-pointer"
                                            >
                                              Đặt lại chuẩn
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            onClick={() => setShowVoiceSettings(false)}
                                            className="text-xs font-semibold text-[#6B615A] hover:text-[#1F1A17] cursor-pointer"
                                          >
                                            Thu gọn
                                          </button>
                                        </div>
                                      </div>

                                      <div>
                                        <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">
                                          Chọn giọng đọc phát thanh
                                        </label>
                                        <select
                                          value={ttsVoice}
                                          onChange={(e) => setTtsVoice(e.target.value)}
                                          className="w-full px-3.5 py-2.5 text-sm border border-[#DDD6CA] rounded-xl bg-white"
                                        >
                                          <optgroup label="Giọng nhân bản tích hợp sẵn">
                                            <option value={PRIMARY_CLONE_VALUE}>
                                              Giọng nhân bản của tôi{' '}
                                              {hasPrimaryCloneSample
                                                ? `(Đã sẵn sàng · ${primaryClonedVoice?.gender || 'Tự nhận'})`
                                                : '(Chưa nạp mẫu — tải file hoặc ghi âm ở trên)'}
                                            </option>
                                            {clonedVoices
                                              .filter((cv) => cv.id !== PRIMARY_CLONE_ID)
                                              .map((cv) => (
                                                <option key={cv.id} value={`clone:${cv.id}`}>
                                                  [Giọng nhân bản] {cv.name} ({cv.gender} · {cv.region})
                                                </option>
                                              ))}
                                          </optgroup>
                                          <optgroup label="Giọng Nữ CIT Voice Studio (12 giọng · VieNeu-TTS v3 Bắc / Trung / Nam)">
                                            {TTS_VOICES.filter((v) => v.gender === 'Nữ').map((v) => (
                                              <option key={v.id} value={v.id}>
                                                {v.label}
                                              </option>
                                            ))}
                                          </optgroup>
                                          <optgroup label="Giọng Nam CIT Voice Studio (15 giọng · VieNeu-TTS v3 Bắc / Trung / Nam)">
                                            {TTS_VOICES.filter((v) => v.gender === 'Nam').map((v) => (
                                              <option key={v.id} value={v.id}>
                                                {v.label}
                                              </option>
                                            ))}
                                          </optgroup>
                                        </select>
                                        <p className="mt-1.5 text-[11px] text-[#786D66]">
                                          CIT Voice Studio (VieNeu-TTS v3 Turbo · 27 giọng 3 miền + Giọng nhân bản · Dự phòng Offline AI Piper TTS · Apache-2.0).
                                        </p>
                                      </div>

                                      {ttsVoice.startsWith('clone:') && (
                                        <div className="p-3 rounded-xl bg-white border border-[#EADBB8] text-xs space-y-1.5">
                                          <div className="font-semibold text-[#8C151D]">
                                            Đang chọn: {selectedClonedVoice?.name || 'Giọng nhân bản của tôi'}
                                          </div>
                                          <div className="text-[#5C534D]">
                                            {selectedClonedVoice &&
                                            (selectedClonedVoice.referenceAudioBase64 ||
                                              selectedClonedVoice.sampleAudioDataUrl)
                                              ? `${selectedClonedVoice.acousticSummary} — Chỉ cần bấm Chuyển văn bản thành giọng nói (MP3).`
                                              : 'Chưa nạp file giọng mẫu — bấm Ghi âm Mic hoặc Tải file mẫu ở thanh phía trên để kích hoạt.'}
                                          </div>
                                          <div className="pt-1 border-t border-[#EADBB8]/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5C534D]">
                                            {appGpuStatus?.ready || appGpuExternalReady ? (
                                              <span className="font-semibold text-[#059669]">
                                                GPU đã tự động bật: {appGpuStatus?.activeGpuName || appGpuExternalReady}
                                              </span>
                                            ) : appGpuStatus?.state === 'installing' || appGpuStatus?.state === 'starting' ? (
                                              <span className="font-semibold text-[#B45309]">
                                                Đang tự động bật GPU: {appGpuStatus.phaseMessage} ({appGpuStatus.progressPercent}%)
                                              </span>
                                            ) : appGpuStatus?.canManageLocally ? (
                                              <>
                                                <span>
                                                  {appGpuStatus.state === 'error'
                                                    ? `Tự động bật GPU gặp lỗi: ${appGpuStatus.error || 'Chưa khởi chạy được.'}`
                                                    : 'GPU đang tắt — bấm để bật lại:'}
                                                </span>
                                                <button
                                                  type="button"
                                                  onClick={handleQuickEnableInAppGpu}
                                                  className="px-2.5 py-1 rounded-lg bg-[#059669] hover:bg-[#047857] text-white font-bold cursor-pointer"
                                                >
                                                  Bật lại GPU
                                                </button>
                                              </>
                                            ) : (
                                              <>
                                                <span>Đã tự động bật WebGPU trình duyệt · Bản Windows (.exe) tự bật GPU rời &amp; tích hợp</span>
                                                <button
                                                  type="button"
                                                  onClick={() => setActiveView('settings')}
                                                  className="font-bold text-[#059669] hover:text-[#047857] underline cursor-pointer"
                                                >
                                                  Xem cấu hình GPU
                                                </button>
                                              </>
                                            )}
                                          </div>
                                        </div>
                                      )}

                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div>
                                          <div className="flex justify-between text-xs mb-1.5 tabular-nums">
                                            <span className="font-semibold text-[#4A423D]">Tốc độ đọc</span>
                                            <span className="font-mono font-bold text-[#A61B24]">{ttsSpeed.toFixed(2)}x</span>
                                          </div>
                                          <input
                                            type="range"
                                            min={75}
                                            max={140}
                                            step={5}
                                            value={Math.round(ttsSpeed * 100)}
                                            onChange={(e) => setTtsSpeed(Number(e.target.value) / 100)}
                                            className="w-full accent-[#A61B24] cursor-pointer"
                                          />
                                          <div className="flex justify-between text-[11px] text-[#786D66] mt-0.5">
                                            <span>Chậm 0.75x</span>
                                            <span>Chuẩn 1.00x</span>
                                            <span>Nhanh 1.40x</span>
                                          </div>
                                        </div>

                                        <div>
                                          <div className="flex justify-between text-xs mb-1.5 tabular-nums">
                                            <span className="font-semibold text-[#4A423D]">Độ cao giọng nói</span>
                                            <span className="font-mono font-bold text-[#A61B24]">
                                              {ttsPitch > 0 ? `+${ttsPitch}` : ttsPitch} nửa cung
                                            </span>
                                          </div>
                                          <input
                                            type="range"
                                            min={-4}
                                            max={4}
                                            step={1}
                                            value={ttsPitch}
                                            onChange={(e) => setTtsPitch(Number(e.target.value))}
                                            className="w-full accent-[#A61B24] cursor-pointer"
                                          />
                                          <div className="flex justify-between text-[11px] text-[#786D66] mt-0.5">
                                            <span>Trầm (-4)</span>
                                            <span>Tự nhiên (0)</span>
                                            <span>Thanh (+4)</span>
                                          </div>
                                        </div>
                                      </div>

                                      {/* Từ điển phát âm CIT Voice Studio (src/vieneu_utils/pronunciation.py) */}
                                      <div className="pt-2 border-t border-[#EFE8DA] space-y-2.5">
                                        <div className="flex items-center justify-between gap-2">
                                          <button
                                            type="button"
                                            onClick={() => setShowCitDictEditor((v) => !v)}
                                            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1F1A17] hover:text-[#A61B24] cursor-pointer"
                                          >
                                            <span>Từ điển phát âm CIT ({citDictEntries.length} từ viết tắt / thuật ngữ)</span>
                                            {showCitDictEditor ? (
                                              <ChevronUp className="w-3.5 h-3.5" />
                                            ) : (
                                              <ChevronDown className="w-3.5 h-3.5" />
                                            )}
                                          </button>
                                          {showCitDictEditor && (
                                            <button
                                              type="button"
                                              onClick={handleResetCitDict}
                                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6B615A] hover:text-[#A61B24] cursor-pointer"
                                            >
                                              <RotateCcw className="w-3 h-3" />
                                              <span>Khôi phục 19 từ mặc định</span>
                                            </button>
                                          )}
                                        </div>

                                        {showCitDictEditor && (
                                          <div className="rounded-xl border border-[#E6DFD1] bg-white p-3 space-y-2.5">
                                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                              <input
                                                type="text"
                                                value={newDictWord}
                                                onChange={(e) => setNewDictWord(e.target.value)}
                                                placeholder="Từ gốc (VD: UBND, SGK)"
                                                className="sm:col-span-4 px-2.5 py-1.5 text-xs border border-[#DDD6CA] rounded-lg bg-[#FDFCFA]"
                                              />
                                              <input
                                                type="text"
                                                value={newDictReading}
                                                onChange={(e) => setNewDictReading(e.target.value)}
                                                onKeyDown={(e) => {
                                                  if (e.key === 'Enter') {
                                                    e.preventDefault();
                                                    handleAddDictEntry();
                                                  }
                                                }}
                                                placeholder="Cách đọc (VD: ủy ban nhân dân)"
                                                className="sm:col-span-5 px-2.5 py-1.5 text-xs border border-[#DDD6CA] rounded-lg bg-[#FDFCFA]"
                                              />
                                              <button
                                                type="button"
                                                onClick={handleAddDictEntry}
                                                disabled={!newDictWord.trim() || !newDictReading.trim()}
                                                className="sm:col-span-3 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
                                              >
                                                <Plus className="w-3.5 h-3.5" />
                                                <span>Thêm từ</span>
                                              </button>
                                            </div>

                                            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#5C534D] cursor-pointer select-none">
                                              <input
                                                type="checkbox"
                                                checked={newDictMatchCase}
                                                onChange={(e) => setNewDictMatchCase(e.target.checked)}
                                                className="rounded border-[#CFC5B4] accent-[#A61B24]"
                                              />
                                              <span>Phân biệt chữ HOA/thường (khuyên bật cho từ viết tắt như UBND, CPU)</span>
                                            </label>

                                            <div className="max-h-36 overflow-y-auto divide-y divide-[#F3EFE7] border border-[#EFEAE0] rounded-lg">
                                              {citDictEntries.length === 0 ? (
                                                <div className="p-2.5 text-[11px] text-[#786D66] text-center">
                                                  Chưa có từ nào trong từ điển phát âm.
                                                </div>
                                              ) : (
                                                citDictEntries.map((entry) => (
                                                  <div
                                                    key={entry.id}
                                                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                                                  >
                                                    <div className="min-w-0 truncate">
                                                      <span className="font-bold text-[#1F1A17]">{entry.word}</span>
                                                      <span className="mx-1.5 text-[#9B9088]">→</span>
                                                      <span className="text-[#4A423D]">{entry.reading}</span>
                                                      {entry.matchCase && (
                                                        <span className="ml-1.5 text-[10px] font-semibold text-[#786D66]">
                                                          [Aa]
                                                        </span>
                                                      )}
                                                    </div>
                                                    <button
                                                      type="button"
                                                      onClick={() => handleRemoveDictEntry(entry.id)}
                                                      className="p-1 text-[#786D66] hover:text-[#A61B24] cursor-pointer shrink-0"
                                                      title="Xóa mục từ điển"
                                                    >
                                                      <X className="w-3.5 h-3.5" />
                                                    </button>
                                                  </div>
                                                ))
                                              )}
                                            </div>
                                          </div>
                                        )}
                                      </div>

                                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EFE8DA]">
                                        <label className="flex items-center gap-2 text-xs text-[#4A413B] cursor-pointer select-none">
                                          <input
                                            type="checkbox"
                                            checked={streamPlaybackEnabled}
                                            onChange={(e) => setStreamPlaybackEnabled(e.target.checked)}
                                            className="rounded border-[#CFC5B4] accent-[#116B55]"
                                          />
                                          <span>Tự động phát sau khi chuyển xong</span>
                                        </label>
                                        <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#116B55]">
                                          <Zap className="w-3 h-3" />
                                          <span>CIT Voice Studio (VieNeu-TTS v3 · Dự phòng Piper Offline)</span>
                                        </div>
                                      </div>
                                    </motion.div>
                                  )}
                                </AnimatePresence>

                                <div>
                                  <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">
                                    Tên bản thu
                                  </label>
                                  <input
                                    type="text"
                                    value={ttsTitle}
                                    onChange={(e) => setTtsTitle(e.target.value)}
                                    placeholder="Ví dụ: Bản tin tổng hợp buổi sáng"
                                    className="w-full px-3.5 py-2.5 text-sm border border-[#DDD6CA] rounded-xl bg-[#FDFCFA] focus:bg-white"
                                  />
                                </div>
                                <div>
                                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                                    <label className="block text-xs font-semibold text-[#5C534D]">
                                      Văn bản tiếng Việt
                                    </label>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-[11px] text-[#786D66]">Chèn ngắt nghỉ CIT:</span>
                                      {CIT_PAUSE_TAG_PRESETS.map((preset) => (
                                        <button
                                          key={preset.tag}
                                          type="button"
                                          onClick={() => insertPauseTag(preset.tag)}
                                          className="px-2 py-0.5 rounded-md border border-[#DDD6CA] bg-[#FAF8F4] hover:border-[#A61B24] hover:text-[#A61B24] text-[11px] font-semibold text-[#4A423D] cursor-pointer transition-colors"
                                          title={`Chèn thẻ ${preset.tag} tại vị trí con trỏ`}
                                        >
                                          + {preset.label}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                  <textarea
                                    ref={ttsTextareaRef}
                                    rows={12}
                                    value={ttsText}
                                    onChange={(e) => setTtsText(e.target.value)}
                                    placeholder="Nhập, dán nội dung bản tin tiếng Việt (hỗ trợ thẻ ngắt [nghỉ 1s] và từ điển viết tắt CIT) hoặc bấm nút 'Nhập file Word' ở trên..."
                                    className="w-full px-3.5 py-3 text-[15px] leading-relaxed border border-[#DDD6CA] rounded-xl bg-[#FDFCFA] focus:bg-white"
                                  />
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B615A] tabular-nums">
                                  <span>
                                    {ttsText.length} ký tự · {ttsText.trim() ? ttsText.trim().split(/\s+/).length : 0} từ
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleGenerateTts(ttsText.slice(0, 260))}
                                    disabled={isGeneratingTts || !ttsText.trim()}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DDD6CA] bg-[#FAF8F4] text-xs font-semibold text-[#A61B24] hover:border-[#A61B24] hover:bg-[#FDF4F4] disabled:opacity-40 cursor-pointer transition-colors"
                                  >
                                    <Play className="w-3.5 h-3.5" />
                                    <span>Đọc thử đoạn đầu</span>
                                  </button>
                                </div>

                                {ttsProgress && (
                                  <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#E6E1D8] space-y-2">
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                      <span className="font-semibold text-[#1F1A17] truncate">{ttsProgress.message}</span>
                                      <span className="font-mono font-bold text-[#A61B24] tabular-nums shrink-0">
                                        {ttsProgress.percent}%
                                      </span>
                                    </div>
                                    <div className="h-2 w-full rounded-full bg-[#E8E2D7] overflow-hidden">
                                      <div
                                        className="h-full rounded-full bg-gradient-to-r from-[#A61B24] to-[#D49A2A] transition-all duration-200"
                                        style={{ width: `${Math.max(4, Math.min(100, ttsProgress.percent))}%` }}
                                      />
                                    </div>
                                  </div>
                                )}

                                {ttsError && (
                                  <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#F5C2C0] text-xs font-medium text-[#B42318]">
                                    {ttsError}
                                  </div>
                                )}

                                <div className="flex items-center gap-2 pt-1">
                                  <motion.button
                                    type="button"
                                    whileTap={{ scale: 0.99 }}
                                    onClick={() => handleGenerateTts()}
                                    disabled={isGeneratingTts}
                                    className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#A61B24] hover:bg-[#8C151D] text-white text-sm font-bold disabled:opacity-60 cursor-pointer shadow-sm transition-colors"
                                  >
                                    <Volume2 className="w-4 h-4 text-[#F8DC7C]" />
                                    <span>
                                      {isGeneratingTts
                                        ? 'Đang chuyển văn bản thành giọng nói...'
                                        : 'Chuyển văn bản thành giọng nói (MP3)'}
                                    </span>
                                  </motion.button>
                                  {isGeneratingTts && (
                                    <button
                                      type="button"
                                      onClick={() => handleStopOrPauseTts(false)}
                                      className="inline-flex items-center gap-1.5 px-3.5 py-3 rounded-xl border border-[#E5C5C3] bg-[#FEF2F2] text-[#B42318] hover:bg-[#FEE2E2] text-xs font-bold cursor-pointer whitespace-nowrap"
                                    >
                                      <Pause className="w-3.5 h-3.5" />
                                      <span>Tạm dừng</span>
                                    </button>
                                  )}
                                </div>
                              </section>
                            </div>
                          </div>
                        )}

                        {/* CHỨC NĂNG 2: PHÒNG THU, DỰNG TIN TRUYỀN THANH CHUYÊN NGHIỆP */}
                        {activeView === 'studio' && (
                          <AudioTrackStudio
                            programTitle={programTitle}
                            onProgramTitleChange={setProgramTitle}
                            slots={slots}
                            onSlotsChange={setSlots}
                            bgmPreset={bgmPreset}
                            onBgmPresetChange={setBgmPreset}
                            customBgmUrl={customBgmUrl}
                            customBgmName={customBgmName}
                            onCustomBgmUpload={(file) => {
                              setCustomBgmUrl(URL.createObjectURL(file));
                              setCustomBgmName(file.name);
                            }}
                            bgmVolume={bgmVolume}
                            onBgmVolumeChange={setBgmVolume}
                            voiceVolume={voiceVolume}
                            onVoiceVolumeChange={setVoiceVolume}
                            gapMs={gapMs}
                            onGapMsChange={setGapMs}
                            bulletins={bulletins}
                            ttsLibrary={ttsLibrary}
                            onRemoveTtsClip={(id) => {
                              const target = ttsLibrary.find((c) => c.id === id);
                              setTtsLibrary((prev) => prev.filter((c) => c.id !== id));
                              if (target && audioUrl === target.audioUrl) {
                                audioRef.current?.pause();
                                setIsPlaying(false);
                                setAudioUrl(null);
                                setAudioTitle('');
                              }
                            }}
                            onClearTtsLibrary={() => {
                              setTtsLibrary([]);
                            }}
                            producedAudioFiles={broadcastQueue}
                            onRemoveProducedAudio={(id) => {
                              const target = broadcastQueue.find((x) => x.id === id);
                              setBroadcastQueue((prev) => prev.filter((x) => x.id !== id));
                              if (target && studioOutputUrl === target.audioUrl) {
                                setStudioOutputUrl(null);
                                setStudioOutputDur(0);
                              }
                            }}
                            onClearProducedAudio={() => {
                              setBroadcastQueue([]);
                              setStudioOutputUrl(null);
                              setStudioOutputDur(0);
                            }}
                            onClearStudioOutput={() => {
                              setStudioOutputUrl(null);
                              setStudioOutputDur(0);
                            }}
                            musicCollection={musicCollection}
                            onAddMusicItem={(item) => setMusicCollection((prev) => [item, ...prev])}
                            onRemoveMusicItem={(id) =>
                              setMusicCollection((prev) => prev.filter((m) => m.id !== id))
                            }
                            onGoToTts={() => setActiveView('tts')}
                            onAddBulletinSlot={handleAddBulletinSlot}
                            onSynthesizeSlotAudio={handleSynthesizeSlotAudio}
                            synthesizingSlotId={synthesizingSlotId}
                            onUploadSlotAudio={handleUploadSlotAudio}
                            onAiArrangeProgram={handleAiArrangeProgram}
                            isArranging={isArranging}
                            studioError={studioError}
                            onStudioError={setStudioError}
                            studioOutputUrl={studioOutputUrl}
                            studioOutputDur={studioOutputDur}
                            onExportSuccess={(dataUrl, durationSec) => {
                              setStudioOutputUrl(dataUrl);
                              setStudioOutputDur(durationSec);
                              setAudioUrl(dataUrl);
                              setAudioTitle(`${programTitle} (Master Phòng thu)`);
                              enqueueAudioForBroadcast(
                                programTitle,
                                'Xuất từ Phòng thu Multi-Track',
                                dataUrl,
                                durationSec,
                                'studio'
                              );
                            }}
                            onSendToRadio={() => setActiveView('radio')}
                            onMixAllMissingSpeech={prepareStudioSlotsForMix}
                          />
                        )}

                        {/* CHỨC NĂNG 3: PHÁT TIN & TIẾP SÓNG RADIO */}
                        {activeView === 'radio' && (
                          <RadioBroadcastPanel
                            broadcastQueue={broadcastQueue}
                            onAddQueueItem={(item) => setBroadcastQueue((prev) => [item, ...prev])}
                            onRemoveQueueItem={(id) =>
                              setBroadcastQueue((prev) => prev.filter((x) => x.id !== id))
                            }
                            onClearQueue={() => {
                              setBroadcastQueue([]);
                              setStudioOutputUrl(null);
                              setStudioOutputDur(0);
                            }}
                            stations={radioStations}
                            onAddStation={(station) => setRadioStations((prev) => [...prev, station])}
                            onRemoveStation={(id) =>
                              setRadioStations((prev) => prev.filter((x) => x.id !== id))
                            }
                            onGoToTts={() => setActiveView('tts')}
                            onGoToStudio={() => setActiveView('studio')}
                          />
                        )}

                        {/* CHỨC NĂNG 4: QUẢN LÝ TIN TRUYỀN THANH (FILE WORD & FILE ÂM THANH ĐÃ LÀM) */}
                        {activeView === 'archive' && (
                          <NewsManagerPanel
                            bulletins={bulletins}
                            onBulletinsChange={setBulletins}
                            producedAudioFiles={broadcastQueue}
                            onAddProducedAudio={(item) => setBroadcastQueue((prev) => [item, ...prev])}
                            onRemoveProducedAudio={(id) =>
                              setBroadcastQueue((prev) => prev.filter((x) => x.id !== id))
                            }
                            onSendToStudio={(b) => {
                              handleAddBulletinSlot(b);
                              setActiveView('studio');
                            }}
                            onSendAudioToStudio={handleSendAudioToStudio}
                            onSendToBroadcast={(item) => {
                              setBroadcastQueue((prev) => [item, ...prev.filter((x) => x.id !== item.id)]);
                              setActiveView('radio');
                            }}
                            onSendToTts={(b) => {
                              setTtsTitle(b.title);
                              setTtsText([b.intro, b.body, b.outro].filter(Boolean).join('\n\n'));
                              setActiveView('tts');
                            }}
                            onSendToSchedule={handleScheduleFromBulletin}
                          />
                        )}

                        {/* CHỨC NĂNG 5: LỊCH PHÁT TIN TRUYỀN THANH (TUẦN / THÁNG / NHẮC GIỜ) */}
                        {activeView === 'schedule' && (
                          <BroadcastSchedulePanel
                            schedules={schedules}
                            onSchedulesChange={setSchedules}
                            bulletins={bulletins}
                            broadcastQueue={broadcastQueue}
                            radioStations={radioStations}
                            onTriggerBroadcast={handleTriggerScheduledBroadcast}
                            reminderEnabled={reminderEnabled}
                            onReminderEnabledChange={setReminderEnabled}
                            reminderSound={reminderSound}
                            onReminderSoundChange={setReminderSound}
                            onTestReminder={handleTestReminder}
                          />
                        )}

                        {/* CHỨC NĂNG 6: CÀI ĐẶT HỆ THỐNG & SAO LƯU DỮ LIỆU */}
                        {activeView === 'settings' && (
                          <SettingsPanel
                            currentUser={currentUser}
                            onOpenAccount={() => setShowAccountModal(true)}
                            onLogout={handleLogout}
                            ttsVoice={ttsVoice}
                            onTtsVoiceChange={setTtsVoice}
                            clonedVoices={clonedVoices}
                            ttsQualityMode={ttsQualityMode}
                            onTtsQualityModeChange={setTtsQualityMode}
                            ttsSpeed={ttsSpeed}
                            onTtsSpeedChange={setTtsSpeed}
                            ttsPitch={ttsPitch}
                            onTtsPitchChange={setTtsPitch}
                            streamingEnabled={streamPlaybackEnabled}
                            onStreamingEnabledChange={setStreamPlaybackEnabled}
                            programTitle={programTitle}
                            onProgramTitleChange={setProgramTitle}
                            voiceVolume={voiceVolume}
                            onVoiceVolumeChange={setVoiceVolume}
                            bgmVolume={bgmVolume}
                            onBgmVolumeChange={setBgmVolume}
                            gapMs={gapMs}
                            onGapMsChange={setGapMs}
                            reminderEnabled={reminderEnabled}
                            onReminderEnabledChange={setReminderEnabled}
                            reminderSound={reminderSound}
                            onReminderSoundChange={setReminderSound}
                            onTestReminder={() => handleTestReminder()}
                            stats={{
                              bulletinsCount: bulletins.length,
                              clonedVoicesCount: clonedVoices.length,
                              schedulesCount: schedules.length,
                              radioStationsCount: radioStations.length,
                            }}
                            onExportBackup={handleExportBackup}
                            onImportBackup={handleImportBackup}
                            onResetDefaults={handleResetDefaults}
                          />
                        )}
                  </div>
                </div>
              </motion.main>
            </div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
