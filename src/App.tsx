import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  ArrowLeft,
  BellRing,
  CalendarClock,
  Download,
  FileText,
  Home,
  Mic,
  Pause,
  Play,
  Plus,
  Radio,
  Sliders,
  Sparkles,
  Square,
  Upload,
  UserPlus,
  Volume2,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import {
  BaseVoiceId,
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
import {
  getInitials,
  loadAccounts,
  loadStoredSession,
  persistSession,
  saveAccounts,
} from './utils/authStore';
import {
  FORMANT_BAND_LABELS,
  OFFLINE_VOICE_SPECS,
  OfflineTtsProgress,
  analyzeVoiceSampleOffline,
  cancelActiveTtsSynthesis,
  resolveOfflineVoiceId,
  stopStreamingPlayback,
  synthesizeOfflineNeuralTts,
  warmupInAppVoiceEngine,
} from './utils/offlineTts';

const CINEMATIC_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const STORAGE_KEY_BULLETINS = 'tltt_bulletins_v1';
const STORAGE_KEY_CLONED_VOICES = 'tltt_cloned_voices_v1';
const STORAGE_KEY_RADIO_STATIONS = 'tltt_radio_stations_v1';
const STORAGE_KEY_SCHEDULES = 'tltt_schedules_v1';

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
    // Khởi động ngầm bộ giọng nói Web Worker ngay khi đăng nhập để Mục 1 sẵn sàng tức thì
    warmupInAppVoiceEngine('vi_vivos_male_clear');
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
    warmupInAppVoiceEngine('vi_vivos_male_clear');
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
  const [ttsQualityMode, setTtsQualityMode] = useState<TtsQualityMode>('broadcast');
  const [streamPlaybackEnabled, setStreamPlaybackEnabled] = useState<boolean>(true);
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
  const [voiceFormMode, setVoiceFormMode] = useState<'none' | 'clone' | 'quick'>('none');
  const [tuningVoiceId, setTuningVoiceId] = useState<string | null>(null);
  const [enrollName, setEnrollName] = useState('');
  const [enrollGender, setEnrollGender] = useState<'Nam' | 'Nữ'>('Nam');
  const [enrollRegion, setEnrollRegion] = useState<string>(VOICE_REGIONS[0]);
  const [enrollRefText, setEnrollRefText] = useState('');
  const [quickBaseVoice, setQuickBaseVoice] = useState<BaseVoiceId>('vi_vivos_male_clear');
  const [quickStyleNote, setQuickStyleNote] = useState('Giọng đọc phát thanh rõ ràng, mượt mà, nhấn nhá mạch lạc');
  const [enrollAudioBase64, setEnrollAudioBase64] = useState('');
  const [enrollMimeType, setEnrollMimeType] = useState('audio/webm');
  const [enrollPreviewUrl, setEnrollPreviewUrl] = useState<string | null>(null);
  const [enrollFileName, setEnrollFileName] = useState('');
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [micLevelPct, setMicLevelPct] = useState(0);
  const [isAnalyzingVoice, setIsAnalyzingVoice] = useState(false);
  const [enrollError, setEnrollError] = useState('');
  const voiceFileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const micMeterRafRef = useRef<number | null>(null);
  const micAudioCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    try {
      const compact = clonedVoices.map((v) => ({
        ...v,
        sampleAudioDataUrl:
          v.sampleAudioDataUrl && v.sampleAudioDataUrl.length < 900_000 ? v.sampleAudioDataUrl : undefined,
      }));
      localStorage.setItem(STORAGE_KEY_CLONED_VOICES, JSON.stringify(compact));
    } catch {
      // Bỏ qua nếu vượt dung lượng lưu trữ cục bộ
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
      const todayCode = dayMap[now.getDay()];
      const nowMinutes = now.getHours() * 60 + now.getMinutes();

      for (const item of schedules) {
        if (!item.enabled) continue;
        const matchesToday = item.specificDate
          ? item.specificDate === todayIso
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

  const selectedClonedVoice = useMemo(() => {
    if (!ttsVoice.startsWith('clone:')) return null;
    const id = ttsVoice.slice(6);
    return clonedVoices.find((v) => v.id === id) ?? null;
  }, [ttsVoice, clonedVoices]);

  const activeOfflineVoiceId = useMemo(
    () => resolveOfflineVoiceId(selectedClonedVoice ? selectedClonedVoice.baseVoice : ttsVoice),
    [selectedClonedVoice, ttsVoice]
  );

  const activeOfflineVoiceSpec = OFFLINE_VOICE_SPECS[activeOfflineVoiceId];

  // Khởi động ngầm bộ giọng đọc Web Worker ngay khi vào Mục 1 hoặc Phòng thu để chạy siêu nhanh
  useEffect(() => {
    if (activeView === 'tts' || activeView === 'studio') {
      warmupInAppVoiceEngine(activeOfflineVoiceId);
    }
  }, [activeView, activeOfflineVoiceId]);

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

  const handleUploadVoiceSample = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setEnrollError('');
    if (file.size > 9 * 1024 * 1024) {
      setEnrollError('Tệp giọng mẫu tối đa 9MB (khuyến nghị đoạn đọc rõ 10 - 30 giây).');
      e.target.value = '';
      return;
    }
    try {
      const { base64, dataUrl } = await readBlobAsBase64(file);
      const mime = file.type || (file.name.toLowerCase().endsWith('.wav') ? 'audio/wav' : 'audio/mp3');
      setEnrollAudioBase64(base64);
      setEnrollMimeType(mime);
      setEnrollPreviewUrl(dataUrl);
      setEnrollFileName(file.name);
      if (!enrollName.trim()) {
        setEnrollName(file.name.replace(/\.[^.]+$/, ''));
      }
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
    if (micAudioCtxRef.current) {
      micAudioCtxRef.current.close().catch(() => {});
      micAudioCtxRef.current = null;
    }
    setMicLevelPct(0);
  };

  const handleToggleVoiceRecording = async () => {
    if (isRecordingVoice) {
      mediaRecorderRef.current?.stop();
      setIsRecordingVoice(false);
      stopMicMeter();
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      return;
    }

    setEnrollError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setEnrollError('Trình duyệt không hỗ trợ ghi âm trực tiếp. Hãy dùng nút Tải file âm thanh mẫu.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      recordedChunksRef.current = [];

      // Đồng hồ đo mức âm thanh Micro trực tiếp (VU Meter)
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const meterCtx = new AudioCtx();
        micAudioCtxRef.current = meterCtx;
        const src = meterCtx.createMediaStreamSource(stream);
        const analyser = meterCtx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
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
        // Bỏ qua nếu không khởi tạo được VU meter
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stopMicMeter();
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        const { base64, dataUrl } = await readBlobAsBase64(blob);
        setEnrollAudioBase64(base64);
        setEnrollMimeType(mimeType);
        setEnrollPreviewUrl(dataUrl);
        setEnrollFileName(`Ghi_am_truc_tiep_${recordSeconds || 1}s.webm`);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingVoice(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => {
          if (s >= 45) {
            recorder.stop();
            setIsRecordingVoice(false);
            stopMicMeter();
            if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
            return 45;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      stopMicMeter();
      setEnrollError('Không truy cập được Micro. Hãy cấp quyền Micro cho trình duyệt hoặc tải lên tệp âm thanh.');
    }
  };

  const handleAnalyzeAndSaveVoice = async () => {
    if (!enrollName.trim()) {
      setEnrollError('Vui lòng đặt tên cho giọng nói của bạn (ví dụ: Giọng của tôi - Trung úy Hùng).');
      return;
    }
    if (!enrollPreviewUrl || !enrollAudioBase64) {
      setEnrollError('Vui lòng ghi âm trực tiếp hoặc tải lên tệp âm thanh giọng mẫu trước.');
      return;
    }

    setEnrollError('');
    setIsAnalyzingVoice(true);
    try {
      // Phân tích trực tiếp sinh trắc giọng mẫu 6 băng cộng hưởng ngay trong phần mềm
      const analysis = await analyzeVoiceSampleOffline(enrollPreviewUrl, enrollGender, enrollRegion);

      const newProfile: ClonedVoiceProfile = {
        id: `cv-${Date.now()}`,
        name: enrollName.trim(),
        gender: enrollGender,
        region: enrollRegion,
        baseVoice: analysis.baseVoice,
        stylePrompt: analysis.stylePrompt,
        acousticSummary: analysis.acousticSummary,
        sampleText: enrollRefText.trim(),
        sampleAudioDataUrl: enrollPreviewUrl,
        sampleDurationSec: analysis.sampleDurationSec || recordSeconds || undefined,
        detectedPitchHz: analysis.detectedPitchHz,
        cloneSpeakerId: analysis.cloneSpeakerId,
        clonePitchOffset: analysis.clonePitchOffset,
        cloneSpeedScale: analysis.cloneSpeedScale,
        cloneWarmthDb: analysis.cloneWarmthDb,
        cloneBodyDb: analysis.cloneBodyDb,
        cloneClarityDb: analysis.cloneClarityDb,
        formantBandsDb: analysis.formantBandsDb,
        createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      };

      setClonedVoices((prev) => [newProfile, ...prev]);
      setTtsVoice(`clone:${newProfile.id}`);
      setEnrollName('');
      setEnrollRefText('');
      setEnrollAudioBase64('');
      setEnrollPreviewUrl(null);
      setEnrollFileName('');
      setVoiceFormMode('none');
    } catch (err) {
      setEnrollError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsAnalyzingVoice(false);
    }
  };

  const handleUpdateClonedVoice = (voiceId: string, patch: Partial<ClonedVoiceProfile>) => {
    setClonedVoices((prev) => prev.map((v) => (v.id === voiceId ? { ...v, ...patch } : v)));
  };

  const handleQuickAddVoice = () => {
    setEnrollError('');
    if (!enrollName.trim()) {
      setEnrollError('Vui lòng nhập tên giọng đọc mới để thêm vào danh sách.');
      return;
    }
    const spec = OFFLINE_VOICE_SPECS[quickBaseVoice];
    const newProfile: ClonedVoiceProfile = {
      id: `cv-${Date.now()}`,
      name: enrollName.trim(),
      gender: enrollGender,
      region: enrollRegion,
      baseVoice: quickBaseVoice,
      stylePrompt: quickStyleNote.trim() || 'Giọng đọc phát thanh rõ ràng, mạch lạc',
      acousticSummary: `${enrollGender} · ${enrollRegion} · Âm sắc nền: ${spec.name}`,
      sampleText: '',
      cloneSpeakerId: spec.speakerId,
      createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    setClonedVoices((prev) => [newProfile, ...prev]);
    setTtsVoice(`clone:${newProfile.id}`);
    setEnrollName('');
    setVoiceFormMode('none');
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

  const handleGenerateTts = async (textOverride?: string, profileOverride?: ClonedVoiceProfile | null) => {
    const content = (textOverride ?? ttsText).trim();
    if (!content) {
      setTtsError('Vui lòng nhập nội dung văn bản cần chuyển sang giọng nói.');
      return;
    }

    const activeProfile = profileOverride !== undefined ? profileOverride : selectedClonedVoice;
    const effectiveVoiceId = resolveOfflineVoiceId(
      activeProfile ? activeProfile.baseVoice : ttsVoice
    );
    const effectiveSpec = OFFLINE_VOICE_SPECS[effectiveVoiceId];

    // Dừng mọi luồng phát đang chạy trước khi tạo mới
    if (audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
    }
    stopStreamingPlayback();

    setTtsError('');
    setSpeakingSentenceInfo(null);
    setIsGeneratingTts(true);
    setTtsProgress({ phase: 'engine', percent: 8, message: 'Đang chuẩn bị tạo giọng đọc trên luồng nền...' });
    try {
      const useStreaming = streamPlaybackEnabled && !profileOverride;
      const result = await synthesizeOfflineNeuralTts({
        text: content,
        voiceId: effectiveVoiceId,
        clonedProfile: activeProfile,
        speed: ttsSpeed,
        pitchSemitones: ttsPitch,
        qualityMode: ttsQualityMode,
        streamPlayback: useStreaming,
        onProgress: (p) => setTtsProgress(p),
        onSpeakingSentence: (info) => setSpeakingSentenceInfo(info),
      });

      setLastTtsElapsedMs(result.elapsedMs);
      setLastFirstChunkMs(result.firstChunkMs ?? null);

      const voiceDisplay = activeProfile
        ? `${activeProfile.name} (Nhân bản)`
        : `${effectiveSpec.name} (${effectiveSpec.gender})`;

      const finalTitle = `${ttsTitle.trim() || 'Giọng đọc phát thanh'}${
        activeProfile ? ` (${activeProfile.name})` : ''
      }`;
      setAudioUrl(result.dataUrl);
      setAudioTitle(finalTitle);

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

      // Nếu không bật phát nối tiếp tức thì (hoặc đọc thử giọng nhân bản), tự động phát bản WAV hoàn chỉnh
      if (!useStreaming) {
        setTimeout(() => {
          if (audioRef.current) {
            audioRef.current.currentTime = 0;
            audioRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
          }
        }, 120);
      }
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsGeneratingTts(false);
      setTimeout(() => {
        setTtsProgress(null);
        setSpeakingSentenceInfo(null);
      }, 1200);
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
        setTtsQualityMode(data.ttsQualityMode);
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
    setStreamPlaybackEnabled(true);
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
      title: '04. Quản lý tin truyền thanh',
      subtitle: 'Lưu trữ, tìm kiếm bản tin Word (.docx/.doc) và tệp âm thanh đã hoàn thiện',
    },
    schedule: {
      title: '05. Lịch phát tin truyền thanh',
      subtitle: 'Quản lý khung giờ theo tuần, theo tháng và bật chuông nhắc phát sóng',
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
                            {/* NHÂN BẢN GIỌNG NÓI & KHO GIỌNG RIÊNG — ĐẶT NGAY ĐẦU TRANG */}
                            <section className="bg-white border border-[#E6E1D8] rounded-2xl p-5 space-y-4">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="space-y-0.5">
                                  <h2 className="text-sm font-bold text-[#1F1A17] flex items-center gap-2">
                                    <Waves className="w-4 h-4 text-[#A61B24]" />
                                    <span>Nhân bản giọng nói &amp; Kho giọng riêng ({clonedVoices.length} giọng đã tạo)</span>
                                  </h2>
                                  <p className="text-xs text-[#6B615A]">
                                    Ghi âm trực tiếp hoặc tải tệp giọng mẫu để phân tích cao độ, nhịp đọc &amp; âm sắc và nhân bản giọng ngay trong phần mềm (miễn phí, chạy Offline).
                                  </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setVoiceFormMode((m) => (m === 'clone' ? 'none' : 'clone'))}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold shadow-sm cursor-pointer transition-colors"
                                  >
                                    <UserPlus className="w-4 h-4 text-[#F8DC7C]" />
                                    <span>{voiceFormMode === 'clone' ? 'Đóng nhân bản giọng' : 'Nhân bản giọng nói của tôi'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setVoiceFormMode((m) => (m === 'quick' ? 'none' : 'quick'))}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DDD6CA] text-[#1F1A17] bg-[#FAF8F4] text-xs font-semibold hover:border-[#A61B24] hover:text-[#A61B24] cursor-pointer transition-colors"
                                  >
                                    <Plus className="w-4 h-4" />
                                    <span>{voiceFormMode === 'quick' ? 'Đóng thêm nhanh' : 'Thêm nhanh giọng nói'}</span>
                                  </button>
                                </div>
                              </div>

                              {voiceFormMode === 'clone' && (
                                <motion.div
                                  initial={{ opacity: 0, y: -6 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  className="p-4 rounded-xl bg-[#F8F6F1] border border-[#EAE4D9] space-y-3.5"
                                >
                                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                    <div>
                                      <label className="block text-xs font-medium text-[#5C534D] mb-1">
                                        Tên giọng nhân bản
                                      </label>
                                      <input
                                        type="text"
                                        value={enrollName}
                                        onChange={(e) => setEnrollName(e.target.value)}
                                        placeholder="Ví dụ: Giọng của tôi - Đ/c Hùng"
                                        className="w-full px-3 py-2 text-sm border border-[#DDD6CA] rounded-lg bg-white"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-xs font-medium text-[#5C534D] mb-1">
                                        Giới tính giọng mẫu
                                      </label>
                                      <select
                                        value={enrollGender}
                                        onChange={(e) => setEnrollGender(e.target.value as 'Nam' | 'Nữ')}
                                        className="w-full px-3 py-2 text-sm border border-[#DDD6CA] rounded-lg bg-white"
                                      >
                                        <option value="Nam">Giọng Nam</option>
                                        <option value="Nữ">Giọng Nữ</option>
                                      </select>
                                    </div>
                                    <div>
                                      <label className="block text-xs font-medium text-[#5C534D] mb-1">
                                        Chất giọng vùng miền
                                      </label>
                                      <select
                                        value={enrollRegion}
                                        onChange={(e) => setEnrollRegion(e.target.value)}
                                        className="w-full px-3 py-2 text-sm border border-[#DDD6CA] rounded-lg bg-white"
                                      >
                                        {VOICE_REGIONS.map((r) => (
                                          <option key={r} value={r}>{r}</option>
                                        ))}
                                      </select>
                                    </div>
                                  </div>

                                  {/* Đoạn văn mẫu chuẩn phát thanh giúp ghi âm rõ âm sắc 6 băng */}
                                  <div className="rounded-lg bg-white border border-[#E6DFD2] px-3.5 py-2.5 space-y-1">
                                    <div className="text-[11px] font-bold text-[#8E1117]">
                                      Đoạn đọc mẫu gợi ý (đọc tự nhiên 8–15 giây để máy đo chính xác cao độ &amp; âm sắc):
                                    </div>
                                    <p className="text-xs text-[#4A413B] italic leading-relaxed">
                                      &ldquo;Kính chào quý thính giả và các đồng chí! Hôm nay toàn đơn vị tiếp tục thi đua huấn luyện giỏi, rèn luyện kỷ luật nghiêm, xây dựng cơ quan vững mạnh toàn diện.&rdquo;
                                    </p>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-3">
                                    <button
                                      type="button"
                                      onClick={handleToggleVoiceRecording}
                                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                                        isRecordingVoice
                                          ? 'bg-[#B42318] text-white'
                                          : 'bg-[#A61B24] text-white hover:bg-[#8C151D]'
                                      }`}
                                    >
                                      <Mic className="w-3.5 h-3.5 text-[#F8DC7C]" />
                                      <span>
                                        {isRecordingVoice
                                          ? `Đang ghi âm (${recordSeconds}s) — Bấm để dừng`
                                          : 'Ghi âm mẫu bằng Micro (8 - 20 giây)'}
                                      </span>
                                    </button>

                                    <input
                                      ref={voiceFileInputRef}
                                      type="file"
                                      accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm"
                                      onChange={handleUploadVoiceSample}
                                      className="hidden"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => voiceFileInputRef.current?.click()}
                                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD6CA] text-[#1F1A17] bg-white text-xs font-semibold hover:border-[#A61B24] hover:text-[#A61B24] cursor-pointer"
                                    >
                                      <Upload className="w-3.5 h-3.5" />
                                      <span>Tải file âm thanh mẫu (MP3, WAV, M4A)</span>
                                    </button>

                                    {enrollFileName && (
                                      <span className="text-xs font-medium text-[#116B55]">
                                        Đã nạp: {enrollFileName}
                                      </span>
                                    )}
                                  </div>

                                  {isRecordingVoice && (
                                    <div className="rounded-lg bg-white border border-[#E9C6C8] p-2.5 space-y-1.5">
                                      <div className="flex items-center justify-between text-[11px] font-semibold text-[#8C151D] tabular-nums">
                                        <span>Mức tín hiệu Micro trực tiếp (giữ khoảng 40% - 85% để thu rõ nhất)</span>
                                        <span>{micLevelPct}%</span>
                                      </div>
                                      <div className="h-2 w-full rounded-full bg-[#F1ECE3] overflow-hidden">
                                        <div
                                          className="h-full rounded-full bg-gradient-to-r from-[#116B55] via-[#D49A2A] to-[#B42318] transition-all duration-75"
                                          style={{ width: `${Math.max(4, micLevelPct)}%` }}
                                        />
                                      </div>
                                    </div>
                                  )}

                                  {enrollPreviewUrl && (
                                    <div className="bg-white border border-[#DDD6CA] rounded-lg p-2.5 flex flex-wrap items-center gap-3">
                                      <span className="text-xs font-semibold text-[#1F1A17]">Nghe lại giọng mẫu:</span>
                                      <audio controls src={enrollPreviewUrl} className="h-8 flex-1 min-w-[200px]" />
                                    </div>
                                  )}

                                  <div>
                                    <label className="block text-xs font-medium text-[#5C534D] mb-1">
                                      Câu đọc mẫu (tùy chọn)
                                    </label>
                                    <input
                                      type="text"
                                      value={enrollRefText}
                                      onChange={(e) => setEnrollRefText(e.target.value)}
                                      placeholder="Ví dụ: Kính chào quý thính giả! Mời quý vị đón nghe bản tin phát thanh hôm nay."
                                      className="w-full px-3 py-2 text-sm border border-[#DDD6CA] rounded-lg bg-white"
                                    />
                                  </div>

                                  {enrollError && (
                                    <div className="p-2.5 rounded-lg bg-[#FEF2F2] border border-[#F3C4C0] text-xs text-[#B42318]">
                                      {enrollError}
                                    </div>
                                  )}

                                  <div className="flex justify-end">
                                    <button
                                      type="button"
                                      onClick={handleAnalyzeAndSaveVoice}
                                      disabled={isAnalyzingVoice}
                                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#A61B24] text-white text-xs font-bold hover:bg-[#8C151D] disabled:opacity-60 cursor-pointer"
                                    >
                                      <Sparkles className="w-3.5 h-3.5 text-[#F8DC7C]" />
                                      <span>
                                        {isAnalyzingVoice
                                          ? 'Đang phân tích cao độ & âm sắc giọng mẫu...'
                                          : 'Phân tích đặc trưng & Nhân bản giọng nói'}
                                      </span>
                                    </button>
                                  </div>
                                </motion.div>
                              )}

                              {voiceFormMode === 'quick' && (
                                <motion.div
                                  initial={{ opacity: 0, y: -6 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  className="p-4 rounded-xl bg-[#F8F6F1] border border-[#EAE4D9] space-y-3"
                                >
                                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                                    <div>
                                      <label className="block text-xs font-medium text-[#5C534D] mb-1">Tên giọng mới</label>
                                      <input
                                        type="text"
                                        value={enrollName}
                                        onChange={(e) => setEnrollName(e.target.value)}
                                        placeholder="VD: Phát thanh viên Minh Anh"
                                        className="w-full px-3 py-2 text-sm border border-[#DDD6CA] rounded-lg bg-white"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-xs font-medium text-[#5C534D] mb-1">Giới tính</label>
                                      <select
                                        value={enrollGender}
                                        onChange={(e) => setEnrollGender(e.target.value as 'Nam' | 'Nữ')}
                                        className="w-full px-3 py-2 text-sm border border-[#DDD6CA] rounded-lg bg-white"
                                      >
                                        <option value="Nam">Giọng Nam</option>
                                        <option value="Nữ">Giọng Nữ</option>
                                      </select>
                                    </div>
                                    <div>
                                      <label className="block text-xs font-medium text-[#5C534D] mb-1">Vùng miền</label>
                                      <select
                                        value={enrollRegion}
                                        onChange={(e) => setEnrollRegion(e.target.value)}
                                        className="w-full px-3 py-2 text-sm border border-[#DDD6CA] rounded-lg bg-white"
                                      >
                                        {VOICE_REGIONS.map((r) => (
                                          <option key={r} value={r}>{r}</option>
                                        ))}
                                      </select>
                                    </div>
                                    <div>
                                      <label className="block text-xs font-medium text-[#5C534D] mb-1">Giọng nền tích hợp</label>
                                      <select
                                        value={quickBaseVoice}
                                        onChange={(e) => setQuickBaseVoice(e.target.value as BaseVoiceId)}
                                        className="w-full px-3 py-2 text-sm border border-[#DDD6CA] rounded-lg bg-white"
                                      >
                                        {TTS_VOICES.map((v) => (
                                          <option key={v.id} value={v.id}>
                                            {OFFLINE_VOICE_SPECS[v.id].name} ({v.gender})
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </div>
                                  <div>
                                    <label className="block text-xs font-medium text-[#5C534D] mb-1">Ghi chú phong cách</label>
                                    <input
                                      type="text"
                                      value={quickStyleNote}
                                      onChange={(e) => setQuickStyleNote(e.target.value)}
                                      className="w-full px-3 py-2 text-sm border border-[#DDD6CA] rounded-lg bg-white"
                                    />
                                  </div>
                                  {enrollError && (
                                    <div className="p-2.5 rounded-lg bg-[#FEF2F2] border border-[#F3C4C0] text-xs text-[#B42318]">
                                      {enrollError}
                                    </div>
                                  )}
                                  <div className="flex justify-end">
                                    <button
                                      type="button"
                                      onClick={handleQuickAddVoice}
                                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#A61B24] text-white text-xs font-bold hover:bg-[#8C151D] cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5 text-[#F8DC7C]" />
                                      <span>Lưu giọng đọc vào danh sách</span>
                                    </button>
                                  </div>
                                </motion.div>
                              )}

                              {clonedVoices.length > 0 && (
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                                  {clonedVoices.map((cv) => {
                                    const isSelected = ttsVoice === `clone:${cv.id}`;
                                    const isTuning = tuningVoiceId === cv.id;
                                    const resolvedBase = resolveOfflineVoiceId(cv.baseVoice);
                                    const bands = cv.formantBandsDb;
                                    return (
                                      <div
                                        key={cv.id}
                                        className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                                          isSelected
                                            ? 'border-[#A61B24] bg-[#FDF8EE]'
                                            : 'border-[#E6E1D8] bg-[#FAF8F4]'
                                        }`}
                                      >
                                        <div className="flex items-start justify-between gap-2">
                                          <div className="min-w-0">
                                            <div className="text-xs font-bold text-[#1F1A17] truncate">{cv.name}</div>
                                            <div className="text-[11px] text-[#6B615A]">
                                              {cv.gender} · {cv.region} · Nền: {OFFLINE_VOICE_SPECS[resolvedBase].name}
                                            </div>
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setClonedVoices((prev) => prev.filter((x) => x.id !== cv.id));
                                              if (isSelected) setTtsVoice(TTS_VOICES[0].id);
                                              if (isTuning) setTuningVoiceId(null);
                                            }}
                                            title="Xóa giọng nhân bản"
                                            className="text-[#B42318] hover:underline text-xs shrink-0 cursor-pointer"
                                          >
                                            Xóa
                                          </button>
                                        </div>

                                        <p className="text-[11px] text-[#5C534D] line-clamp-2">{cv.acousticSummary}</p>

                                        {/* Hiển thị nhanh biểu đồ phổ 6 băng âm sắc đã trích xuất */}
                                        {bands && bands.length === 6 && (
                                          <div className="grid grid-cols-6 gap-1 pt-0.5" title="Biểu đồ 6 băng cộng hưởng âm sắc">
                                            {bands.map((db, bIdx) => {
                                              const pct = Math.max(15, Math.min(100, Math.round(((db + 4.5) / 9) * 100)));
                                              return (
                                                <div key={bIdx} className="flex flex-col items-center gap-0.5">
                                                  <div className="w-full h-7 rounded bg-[#ECE6DA] flex items-end overflow-hidden p-[1px]">
                                                    <div
                                                      className="w-full rounded-xs bg-gradient-to-t from-[#9B1821] to-[#D49A2A]"
                                                      style={{ height: `${pct}%` }}
                                                    />
                                                  </div>
                                                  <span className="text-[9px] text-[#7A6F67] truncate w-full text-center">
                                                    {FORMANT_BAND_LABELS[bIdx]}
                                                  </span>
                                                </div>
                                              );
                                            })}
                                          </div>
                                        )}

                                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                          <div className="flex items-center gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => setTtsVoice(`clone:${cv.id}`)}
                                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                                                isSelected
                                                  ? 'bg-[#A61B24] text-white'
                                                  : 'border border-[#DDD6CA] bg-white text-[#1F1A17] hover:border-[#A61B24] hover:text-[#A61B24]'
                                              }`}
                                            >
                                              {isSelected ? 'Đang chọn' : 'Chọn giọng'}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setTuningVoiceId(isTuning ? null : cv.id)}
                                              className="px-2 py-1 rounded-lg border border-[#DDD6CA] bg-white text-[#5C534D] hover:text-[#A61B24] hover:border-[#A61B24] text-xs font-semibold cursor-pointer"
                                            >
                                              {isTuning ? 'Đóng chỉnh' : 'Tinh chỉnh'}
                                            </button>
                                          </div>

                                          <div className="flex items-center gap-2">
                                            <button
                                              type="button"
                                              disabled={isGeneratingTts}
                                              onClick={() =>
                                                handleGenerateTts(
                                                  cv.sampleText ||
                                                    'Kính chào quý thính giả! Đây là giọng đọc phát thanh đã được nhân bản trong phần mềm.',
                                                  cv
                                                )
                                              }
                                              className="text-xs font-semibold text-[#A61B24] hover:underline disabled:opacity-50 cursor-pointer"
                                            >
                                              Nghe thử
                                            </button>
                                            {cv.sampleAudioDataUrl && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setAudioUrl(cv.sampleAudioDataUrl!);
                                                  setAudioTitle(`Mẫu gốc: ${cv.name}`);
                                                  setTimeout(() => {
                                                    audioRef.current?.play().then(() => setIsPlaying(true)).catch(() => {});
                                                  }, 80);
                                                }}
                                                className="text-xs font-semibold text-[#116B55] hover:underline cursor-pointer"
                                              >
                                                Mẫu gốc
                                              </button>
                                            )}
                                          </div>
                                        </div>

                                        {/* Bộ tinh chỉnh nhanh 4 thông số âm sắc giọng nhân bản */}
                                        {isTuning && (
                                          <div className="pt-2.5 mt-1 border-t border-[#E6DFD2] space-y-2 text-[11px] tabular-nums">
                                            <label className="block">
                                              <div className="flex justify-between text-[#574E47]">
                                                <span>Bù cao độ</span>
                                                <span className="font-mono font-bold text-[#A61B24]">
                                                  {(cv.clonePitchOffset ?? 0) > 0
                                                    ? `+${cv.clonePitchOffset}`
                                                    : cv.clonePitchOffset ?? 0}{' '}
                                                  st
                                                </span>
                                              </div>
                                              <input
                                                type="range"
                                                min={-30}
                                                max={30}
                                                step={2}
                                                value={Math.round((cv.clonePitchOffset ?? 0) * 10)}
                                                onChange={(e) =>
                                                  handleUpdateClonedVoice(cv.id, {
                                                    clonePitchOffset: Number(e.target.value) / 10,
                                                  })
                                                }
                                                className="w-full accent-[#A61B24]"
                                              />
                                            </label>
                                            <label className="block">
                                              <div className="flex justify-between text-[#574E47]">
                                                <span>Độ trầm ấm</span>
                                                <span className="font-mono font-bold text-[#A61B24]">
                                                  {(cv.cloneWarmthDb ?? 0).toFixed(1)} dB
                                                </span>
                                              </div>
                                              <input
                                                type="range"
                                                min={-40}
                                                max={45}
                                                step={5}
                                                value={Math.round((cv.cloneWarmthDb ?? 0) * 10)}
                                                onChange={(e) =>
                                                  handleUpdateClonedVoice(cv.id, {
                                                    cloneWarmthDb: Number(e.target.value) / 10,
                                                  })
                                                }
                                                className="w-full accent-[#A61B24]"
                                              />
                                            </label>
                                            <label className="block">
                                              <div className="flex justify-between text-[#574E47]">
                                                <span>Độ sáng rõ phụ âm</span>
                                                <span className="font-mono font-bold text-[#A61B24]">
                                                  {(cv.cloneClarityDb ?? 0).toFixed(1)} dB
                                                </span>
                                              </div>
                                              <input
                                                type="range"
                                                min={-35}
                                                max={45}
                                                step={5}
                                                value={Math.round((cv.cloneClarityDb ?? 0) * 10)}
                                                onChange={(e) =>
                                                  handleUpdateClonedVoice(cv.id, {
                                                    cloneClarityDb: Number(e.target.value) / 10,
                                                  })
                                                }
                                                className="w-full accent-[#A61B24]"
                                              />
                                            </label>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </section>

                            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                              <section className="xl:col-span-7 bg-white border border-[#E6E1D8] rounded-2xl p-5 sm:p-6 space-y-4">
                                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#F0ECE4]">
                                  <h2 className="text-sm font-bold text-[#1F1A17]">
                                    1. Nội dung văn bản chuyển thành giọng nói
                                  </h2>
                                  {ttsText.trim() && (
                                    <button
                                      type="button"
                                      onClick={() => setTtsText('')}
                                      className="text-xs font-medium text-[#786D66] hover:text-[#A61B24] cursor-pointer"
                                    >
                                      Xóa nội dung
                                    </button>
                                  )}
                                </div>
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
                                  <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">
                                    Văn bản tiếng Việt
                                  </label>
                                  <textarea
                                    rows={12}
                                    value={ttsText}
                                    onChange={(e) => setTtsText(e.target.value)}
                                    placeholder="Nhập hoặc dán nội dung bản tin tiếng Việt cần chuyển thành giọng đọc phát thanh..."
                                    className="w-full px-3.5 py-3 text-[15px] leading-relaxed border border-[#DDD6CA] rounded-xl bg-[#FDFCFA] focus:bg-white"
                                  />
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[#6B615A] tabular-nums">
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
                              </section>

                              <section className="xl:col-span-5 bg-white border border-[#E6E1D8] rounded-2xl p-5 sm:p-6 space-y-4">
                                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#F0ECE4]">
                                  <h2 className="text-sm font-bold text-[#1F1A17]">
                                    2. Giọng đọc, Tốc độ &amp; Cao độ
                                  </h2>
                                  {(ttsSpeed !== 1.0 || ttsPitch !== 0) && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setTtsSpeed(1.0);
                                        setTtsPitch(0);
                                      }}
                                      className="text-xs font-medium text-[#786D66] hover:text-[#A61B24] cursor-pointer"
                                    >
                                      Đặt lại chuẩn
                                    </button>
                                  )}
                                </div>

                                <div>
                                  <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">
                                    Chọn giọng đọc phát thanh
                                  </label>
                                  <select
                                    value={ttsVoice}
                                    onChange={(e) => setTtsVoice(e.target.value)}
                                    className="w-full px-3.5 py-2.5 text-sm border border-[#DDD6CA] rounded-xl bg-[#FDFCFA] focus:bg-white"
                                  >
                                    {clonedVoices.length > 0 && (
                                      <optgroup label="Giọng nhân bản & giọng riêng của tôi">
                                        {clonedVoices.map((cv) => (
                                          <option key={cv.id} value={`clone:${cv.id}`}>
                                            [Giọng nhân bản] {cv.name} ({cv.gender} · {cv.region})
                                          </option>
                                        ))}
                                      </optgroup>
                                    )}
                                    <optgroup label="Giọng phát thanh tiếng Việt tích hợp sẵn">
                                      {TTS_VOICES.map((v) => (
                                        <option key={v.id} value={v.id}>
                                          {v.label}
                                        </option>
                                      ))}
                                    </optgroup>
                                  </select>
                                  <p className="mt-1.5 text-[11px] text-[#786D66]">
                                    Tích hợp trực tiếp trong phần mềm · Miễn phí 100% · Chạy Offline không cần mạng.
                                  </p>
                                </div>

                                {selectedClonedVoice && (
                                  <div className="p-3 rounded-xl bg-[#FDF8EE] border border-[#EADBB8] text-xs space-y-1">
                                    <div className="font-semibold text-[#8C151D]">
                                      Đang dùng giọng nhân bản: {selectedClonedVoice.name}
                                    </div>
                                    <div className="text-[#5C534D]">{selectedClonedVoice.acousticSummary}</div>
                                  </div>
                                )}

                                {/* Chọn chế độ tốc độ / chất lượng & Phát nối tiếp tức thì */}
                                <div className="p-3.5 rounded-xl bg-[#FAF8F3] border border-[#E6DFD2] space-y-3">
                                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#EFEAE0]">
                                    <button
                                      type="button"
                                      onClick={() => setTtsQualityMode('broadcast')}
                                      className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                                        ttsQualityMode === 'broadcast'
                                          ? 'bg-white text-[#8E1117] shadow-sm'
                                          : 'text-[#665C54] hover:text-[#1F1A17]'
                                      }`}
                                    >
                                      <Sparkles className="w-3.5 h-3.5" />
                                      <span>Chuẩn phát thanh</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setTtsQualityMode('fast')}
                                      className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                                        ttsQualityMode === 'fast'
                                          ? 'bg-white text-[#116B55] shadow-sm'
                                          : 'text-[#665C54] hover:text-[#1F1A17]'
                                      }`}
                                    >
                                      <Zap className="w-3.5 h-3.5" />
                                      <span>Siêu nhanh (2.5x)</span>
                                    </button>
                                  </div>

                                  <label className="flex items-start gap-2.5 text-xs text-[#4A413B] cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      checked={streamPlaybackEnabled}
                                      onChange={(e) => setStreamPlaybackEnabled(e.target.checked)}
                                      className="mt-0.5 rounded border-[#CFC5B4] accent-[#116B55]"
                                    />
                                    <span>
                                      <strong className="text-[#1F1A17]">Phát nối tiếp tức thì:</strong> đọc ngay câu đầu dưới 1 giây trong lúc luồng nền tiếp tục dựng phần còn lại.
                                    </span>
                                  </label>
                                </div>

                                {/* Chỉnh tốc độ đọc & độ cao giọng nói */}
                                <div className="p-4 rounded-xl bg-[#F8F6F1] border border-[#EAE4D9] space-y-3.5">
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

                                  <div className="pt-2 border-t border-[#EAE4D9]">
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

                                {speakingSentenceInfo && (
                                  <div className="p-3 rounded-xl bg-[#EEF8F4] border border-[#BFE2D5] text-xs space-y-1">
                                    <div className="flex items-center justify-between gap-2 font-bold text-[#0F5C48] tabular-nums">
                                      <span>Đang phát nối tiếp câu {speakingSentenceInfo.index + 1}/{speakingSentenceInfo.total}</span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          stopStreamingPlayback();
                                          setSpeakingSentenceInfo(null);
                                        }}
                                        className="text-[11px] underline cursor-pointer"
                                      >
                                        Tắt tiếng
                                      </button>
                                    </div>
                                    <p className="text-[#23483E] line-clamp-2">{speakingSentenceInfo.text}</p>
                                  </div>
                                )}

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

                                <div className="flex items-center gap-2">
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
                                        ? 'Đang tạo giọng nói mượt...'
                                        : selectedClonedVoice
                                        ? `Tạo giọng nhân bản "${selectedClonedVoice.name}"`
                                        : 'Chuyển văn bản thành giọng nói (WAV)'}
                                    </span>
                                  </motion.button>
                                  {isGeneratingTts && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        cancelActiveTtsSynthesis();
                                        stopStreamingPlayback();
                                        setIsGeneratingTts(false);
                                        setTtsProgress(null);
                                        setSpeakingSentenceInfo(null);
                                      }}
                                      className="px-3.5 py-3 rounded-xl border border-[#E5C5C3] bg-[#FEF2F2] text-[#B42318] hover:bg-[#FEE2E2] text-xs font-bold cursor-pointer whitespace-nowrap"
                                    >
                                      Dừng
                                    </button>
                                  )}
                                </div>

                                {audioUrl && (
                                  <div className="rounded-xl bg-[#241B19] border border-[#D4A44C]/50 p-4 text-white space-y-3">
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                      <div className="min-w-0">
                                        <div className="font-semibold text-[#FCE59A] truncate">{audioTitle}</div>
                                        {lastTtsElapsedMs !== null && (
                                          <div className="text-[10px] text-[#CBBFAD] tabular-nums">
                                            {lastFirstChunkMs !== null
                                              ? `Phát câu đầu sau ${(lastFirstChunkMs / 1000).toFixed(1)}s · `
                                              : ''}
                                            Tổng {(lastTtsElapsedMs / 1000).toFixed(1)}s · Hậu kỳ phát thanh Offline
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
                                          audioRef.current?.play().then(() => setIsPlaying(true)).catch(() => {});
                                        }}
                                        className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#F5D67B] hover:bg-[#FCE59A] text-[#3B0C0F] text-xs font-bold cursor-pointer"
                                      >
                                        <Play className="w-3.5 h-3.5" />
                                        <span>Nghe</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={!isPlaying}
                                        onClick={() => {
                                          audioRef.current?.pause();
                                          setIsPlaying(false);
                                        }}
                                        className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-white/12 hover:bg-white/20 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                                      >
                                        <Pause className="w-3.5 h-3.5" />
                                        <span>Tạm dừng</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (audioRef.current) {
                                            audioRef.current.pause();
                                            audioRef.current.currentTime = 0;
                                          }
                                          setAudioTime(0);
                                          setIsPlaying(false);
                                        }}
                                        className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-white/12 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer"
                                      >
                                        <Square className="w-3.5 h-3.5" />
                                        <span>Dừng</span>
                                      </button>
                                    </div>
                                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-white/10">
                                      <a
                                        href={audioUrl}
                                        download={`${(ttsTitle || 'giong_doc').replace(/\s+/g, '_')}.wav`}
                                        className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[#FCE59A] text-xs font-semibold"
                                      >
                                        <Download className="w-3.5 h-3.5" />
                                        <span>Tải WAV</span>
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
                                    </div>
                                  </div>
                                )}

                                {ttsLibrary.length > 0 && (
                                  <div className="rounded-xl border border-[#EAE4D9] bg-[#F8F6F1] p-3.5 space-y-2">
                                    <div className="flex items-center justify-between text-xs">
                                      <span className="font-bold text-[#1F1A17]">
                                        Giọng đã tạo ({ttsLibrary.length}) · Sẵn sàng trong Phòng thu
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setActiveView('studio')}
                                        className="text-xs font-semibold text-[#116B55] hover:underline cursor-pointer"
                                      >
                                        Mở Phòng thu
                                      </button>
                                    </div>
                                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                                      {ttsLibrary.slice(0, 5).map((clip) => (
                                        <div
                                          key={clip.id}
                                          className="flex items-center justify-between gap-2 bg-white border border-[#E6E1D8] rounded-lg px-3 py-2 text-xs"
                                        >
                                          <div className="min-w-0">
                                            <div className="font-semibold text-[#1F1A17] truncate">{clip.title}</div>
                                            <div className="text-[11px] text-[#786D66] tabular-nums">
                                              {clip.voiceLabel} · {formatSec(clip.durationSec)} · {clip.createdAt}
                                            </div>
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setAudioUrl(clip.audioUrl);
                                              setAudioTitle(clip.title);
                                              setTimeout(() => {
                                                audioRef.current?.play().then(() => setIsPlaying(true)).catch(() => {});
                                              }, 80);
                                            }}
                                            className="px-2.5 py-1 rounded-lg bg-[#FDF4F4] border border-[#E9C6C8] text-[#A61B24] hover:bg-[#A61B24] hover:text-white text-xs font-semibold cursor-pointer shrink-0 transition-colors"
                                          >
                                            Nghe
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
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
