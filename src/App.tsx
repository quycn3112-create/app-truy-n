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
  VOICE_REGIONS,
} from './types';
import { AudioTrackStudio } from './components/AudioTrackStudio';
import { RadioBroadcastPanel } from './components/RadioBroadcastPanel';
import { NewsManagerPanel } from './components/NewsManagerPanel';
import { BroadcastSchedulePanel } from './components/BroadcastSchedulePanel';
import { extractWaveformPeaks } from './utils/audioMixer';
import { playBroadcastReminderChime } from './utils/broadcastChime';
import {
  OFFLINE_VOICE_SPECS,
  OfflineTtsProgress,
  analyzeVoiceSampleOffline,
  resolveOfflineVoiceId,
  synthesizeOfflineNeuralTts,
  warmupInAppVoiceEngine,
} from './utils/offlineTts';

const CINEMATIC_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

interface LightSparkle {
  id: number;
  leftPct: number;
  delay: number;
  duration: number;
  size: number;
  kind: 'beam' | 'spark';
}

const LIGHT_SPARKLES: LightSparkle[] = Array.from({ length: 18 }, (_, i) => ({
  id: i,
  leftPct: (i * 43 + 5) % 92,
  delay: (i * 0.42) % 6,
  duration: 6 + (i % 4) * 1.4,
  size: 9 + (i % 3) * 3,
  kind: i % 3 === 0 ? 'beam' : 'spark',
}));

function GoldenSparkleLayer() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden z-[1]">
      {LIGHT_SPARKLES.map((p) => (
        <motion.div
          key={p.id}
          initial={{ y: '105vh', opacity: 0 }}
          animate={{ y: ['-5vh'], opacity: [0, 0.65, 0] }}
          transition={{
            duration: p.duration,
            delay: p.delay,
            repeat: Infinity,
            ease: 'linear',
          }}
          style={{ left: `${p.leftPct}%`, position: 'absolute', top: 0 }}
        >
          {p.kind === 'beam' ? (
            <div className="w-[1.5px] h-14 bg-gradient-to-t from-transparent via-[#F7D774]/75 to-transparent" />
          ) : (
            <svg width={p.size} height={p.size} viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="3.5" fill="#FCE694" fillOpacity="0.75" />
            </svg>
          )}
        </motion.div>
      ))}
    </div>
  );
}

function HubTileEmblem({
  icon,
  gradientClass,
  shadowClass,
}: {
  icon: React.ReactNode;
  gradientClass: string;
  shadowClass: string;
}) {
  return (
    <div
      className={`w-14 h-14 rounded-2xl ${gradientClass} border border-[#F8DC7C]/80 ${shadowClass} flex items-center justify-center text-[#FFF8DF] group-hover:scale-108 transition-transform duration-200`}
    >
      {icon}
    </div>
  );
}

function PortalMilitaryBackdrop() {
  const [bgFailed, setBgFailed] = useState(false);
  const [tankFailed, setTankFailed] = useState(false);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden bg-gradient-to-b from-[#FFFDF2] via-[#FDF3D0] to-[#0B3522]"
    >
      {/* Nền chính tách từ ảnh 1: họa tiết trống đồng vàng kem, góc xanh-vàng sao đỏ và dải sóng xanh dưới đáy */}
      {!bgFailed && (
        <motion.img
          src="/assets/aistudio/portal_bg_slide.png"
          alt="Giao diện mở đầu nền vàng trống đồng và sao đỏ"
          referrerPolicy="no-referrer"
          onError={() => setBgFailed(true)}
          initial={{ scale: 1.04, opacity: 0.85 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.9, ease: CINEMATIC_EASE }}
          className="absolute inset-0 w-full h-full object-cover object-center select-none"
        />
      )}

      {/* Hiệu ứng luồng sáng vàng quét dịu trên nền */}
      <motion.div
        initial={{ x: '-60%', opacity: 0 }}
        animate={{ x: ['-60%', '140%'], opacity: [0, 0.35, 0] }}
        transition={{ duration: 6.5, repeat: Infinity, repeatDelay: 3.5, ease: 'easeInOut' }}
        className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-[#FFF6C8]/65 to-transparent -skew-x-12"
      />

      {/* Xe tăng 365 cùng chiến sĩ chào và cờ đỏ sao vàng ở góc dưới bên phải */}
      {!tankFailed && (
        <motion.img
          src="/assets/aistudio/portal_tank_cutout.png"
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setTankFailed(true)}
          initial={{ opacity: 0, x: 48, y: 26, scale: 0.95 }}
          animate={{ opacity: 1, x: 0, y: [0, -4, 0], scale: 1 }}
          transition={{
            opacity: { duration: 0.65, delay: 0.15, ease: CINEMATIC_EASE },
            x: { duration: 0.72, delay: 0.15, ease: CINEMATIC_EASE },
            scale: { duration: 0.72, delay: 0.15, ease: CINEMATIC_EASE },
            y: { duration: 5.2, delay: 0.85, repeat: Infinity, ease: 'easeInOut' },
          }}
          className="absolute bottom-0 right-0 sm:right-3 md:right-6 w-52 sm:w-72 md:w-88 lg:w-[390px] xl:w-[440px] h-auto object-contain drop-shadow-[0_14px_26px_rgba(12,34,20,0.34)] select-none z-[2]"
        />
      )}

      <GoldenSparkleLayer />
    </div>
  );
}

function HubLotusBackdrop() {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden bg-gradient-to-b from-[#FAF5E4] via-[#F7F1DD] to-[#EAF0DC]"
    >
      {/* Nền ảnh 2: nền kem trống đồng góc phải & hàng hoa sen hồng dưới chân trang */}
      {!imgFailed && (
        <motion.img
          src="/assets/aistudio/image_bf354af8.png"
          alt="Giao diện chức năng nền trống đồng và hoa sen"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          initial={{ scale: 1.03, opacity: 0.85 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.75, ease: CINEMATIC_EASE }}
          className="absolute inset-0 w-full h-full object-cover object-bottom select-none"
        />
      )}
    </div>
  );
}

const STORAGE_KEY_BULLETINS = 'tltt_bulletins_v1';
const STORAGE_KEY_CLONED_VOICES = 'tltt_cloned_voices_v1';
const STORAGE_KEY_RADIO_STATIONS = 'tltt_radio_stations_v1';
const STORAGE_KEY_SCHEDULES = 'tltt_schedules_v1';

export default function App() {
  const [activeView, setActiveView] = useState<'portal' | 'hub' | NavSection>('portal');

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

  // TTS tích hợp sẵn trong phần mềm & Nhân bản giọng nói (Offline 100%, miễn phí 100%)
  const [ttsTitle, setTtsTitle] = useState('');
  const [ttsText, setTtsText] = useState('');
  const [ttsVoice, setTtsVoice] = useState<string>(TTS_VOICES[0].id);
  const [ttsSpeed, setTtsSpeed] = useState<number>(1.0);
  const [ttsPitch, setTtsPitch] = useState<number>(0);
  const [isGeneratingTts, setIsGeneratingTts] = useState(false);
  const [ttsProgress, setTtsProgress] = useState<OfflineTtsProgress | null>(null);
  const [lastTtsElapsedMs, setLastTtsElapsedMs] = useState<number | null>(null);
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
  const [isAnalyzingVoice, setIsAnalyzingVoice] = useState(false);
  const [enrollError, setEnrollError] = useState('');
  const voiceFileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const recordTimerRef = useRef<number | null>(null);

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

  // Khởi động ngầm bộ giọng đọc tích hợp ngay khi vào Mục 1 hoặc Phòng thu để chạy siêu mượt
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

  const handleToggleVoiceRecording = async () => {
    if (isRecordingVoice) {
      mediaRecorderRef.current?.stop();
      setIsRecordingVoice(false);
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
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      recordedChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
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
            if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
            return 45;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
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
      // Phân tích trực tiếp sinh trắc giọng mẫu ngay trong phần mềm (F0 cao độ, nhịp đọc, dải âm sắc 3 băng)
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

  const handleGenerateTts = async (textOverride?: string) => {
    const content = (textOverride ?? ttsText).trim();
    if (!content) {
      setTtsError('Vui lòng nhập nội dung văn bản cần chuyển sang giọng nói.');
      return;
    }

    setTtsError('');
    setIsGeneratingTts(true);
    setTtsProgress({ phase: 'engine', percent: 8, message: 'Đang chuẩn bị tạo giọng đọc...' });
    try {
      const result = await synthesizeOfflineNeuralTts({
        text: content,
        voiceId: activeOfflineVoiceId,
        clonedProfile: selectedClonedVoice,
        speed: ttsSpeed,
        pitchSemitones: ttsPitch,
        onProgress: (p) => setTtsProgress(p),
      });

      setLastTtsElapsedMs(result.elapsedMs);

      const voiceDisplay = selectedClonedVoice
        ? `${selectedClonedVoice.name} (Nhân bản)`
        : `${activeOfflineVoiceSpec.name} (${activeOfflineVoiceSpec.gender})`;

      const finalTitle = `${ttsTitle.trim() || 'Giọng đọc phát thanh'}${
        selectedClonedVoice ? ` (${selectedClonedVoice.name})` : ''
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

      setTimeout(() => {
        if (audioRef.current) {
          audioRef.current.currentTime = 0;
          audioRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
        }
      }, 120);
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsGeneratingTts(false);
      setTimeout(() => setTtsProgress(null), 900);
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

  const featureTiles: Array<{
    id: NavSection;
    index: string;
    label: string;
    upperLabel: string;
    caption: string;
    cardHoverClass: string;
    titleHoverClass: string;
    hubIcon: React.ReactNode;
  }> = [
    {
      id: 'tts',
      index: '01',
      label: 'Chuyển văn bản thành giọng nói',
      upperLabel: 'CHUYỂN VĂN BẢN THÀNH GIỌNG NÓI',
      caption: 'Chọn giọng đọc, tốc độ & độ cao',
      cardHoverClass: 'hover:border-[#A61B24]/70 hover:bg-[#FFFBF9]',
      titleHoverClass: 'group-hover:text-[#A61B24]',
      hubIcon: (
        <HubTileEmblem
          icon={<Mic className="w-6 h-6" />}
          gradientClass="bg-gradient-to-br from-[#B51F29] to-[#82121A]"
          shadowClass="shadow-[0_6px_16px_rgba(166,27,36,0.22)]"
        />
      ),
    },
    {
      id: 'studio',
      index: '02',
      label: 'Phòng thu, dựng tin truyền thanh',
      upperLabel: 'PHÒNG THU, DỰNG TIN TRUYỀN THANH',
      caption: 'Thu âm Mic, nhiều rãnh, nhạc nền & dạo',
      cardHoverClass: 'hover:border-[#B46910]/70 hover:bg-[#FFFDF7]',
      titleHoverClass: 'group-hover:text-[#9A550C]',
      hubIcon: (
        <HubTileEmblem
          icon={<Sliders className="w-6 h-6" />}
          gradientClass="bg-gradient-to-br from-[#C47616] to-[#8C4D09]"
          shadowClass="shadow-[0_6px_16px_rgba(180,105,16,0.22)]"
        />
      ),
    },
    {
      id: 'radio',
      index: '03',
      label: 'Phát tin',
      upperLabel: 'PHÁT TIN',
      caption: 'Phát các file đã làm & tiếp sóng Radio',
      cardHoverClass: 'hover:border-[#116B55]/70 hover:bg-[#F6FCFA]',
      titleHoverClass: 'group-hover:text-[#116B55]',
      hubIcon: (
        <HubTileEmblem
          icon={<Radio className="w-6 h-6" />}
          gradientClass="bg-gradient-to-br from-[#147D63] to-[#0D5241]"
          shadowClass="shadow-[0_6px_16px_rgba(17,107,85,0.22)]"
        />
      ),
    },
    {
      id: 'archive',
      index: '04',
      label: 'Quản lý tin truyền thanh',
      upperLabel: 'QUẢN LÝ TIN TRUYỀN THANH',
      caption: 'Kho file Word (.docx/.doc) & âm thanh',
      cardHoverClass: 'hover:border-[#244C8F]/70 hover:bg-[#F6F9FE]',
      titleHoverClass: 'group-hover:text-[#244C8F]',
      hubIcon: (
        <HubTileEmblem
          icon={<FileText className="w-6 h-6" />}
          gradientClass="bg-gradient-to-br from-[#2B5AA8] to-[#1B3A70]"
          shadowClass="shadow-[0_6px_16px_rgba(36,76,143,0.22)]"
        />
      ),
    },
    {
      id: 'schedule',
      index: '05',
      label: 'Lịch phát tin truyền thanh',
      upperLabel: 'LỊCH PHÁT TIN TRUYỀN THANH',
      caption: 'Lịch tuần, lịch tháng & nhắc giờ phát',
      cardHoverClass: 'hover:border-[#A64B1C]/70 hover:bg-[#FFFBF6]',
      titleHoverClass: 'group-hover:text-[#9A4216]',
      hubIcon: (
        <HubTileEmblem
          icon={<CalendarClock className="w-6 h-6" />}
          gradientClass="bg-gradient-to-br from-[#B85723] to-[#823812]"
          shadowClass="shadow-[0_6px_16px_rgba(166,75,28,0.22)]"
        />
      ),
    },
  ];

  const pageTitles: Record<NavSection, { title: string; subtitle: string }> = {
    tts: {
      title: '01. Chuyển văn bản thành giọng nói',
      subtitle: 'Nhập nội dung, chọn giọng đọc phát thanh và tùy chỉnh tốc độ, cao độ',
    },
    studio: {
      title: '02. Phòng thu, dựng tin truyền thanh',
      subtitle: 'Thu âm trực tiếp, ghép giọng đọc, nhạc nền, nhạc dạo trên nhiều rãnh',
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

        <AnimatePresence mode="wait">
          {/* MÀN HÌNH 1: TRANG MỞ ĐẦU — NỀN ẢNH 1 + Ô CHỮ "PHẦN MỀM" XUỐNG DÒNG "BIÊN TẬP..." CÓ HIỆU ỨNG CHUYỂN ĐỘNG */}
          {activeView === 'portal' ? (
            <motion.section
              key="portal-screen"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.04, y: -14 }}
              transition={{ duration: 0.45, ease: CINEMATIC_EASE }}
              className="relative flex-1 min-h-screen flex flex-col items-center justify-center px-6 py-12 overflow-hidden"
            >
              <PortalMilitaryBackdrop />

              <div className="relative z-10 max-w-4xl w-full mx-auto flex flex-col items-center justify-center text-center pb-24 sm:pb-16 lg:pr-24">
                <motion.button
                  type="button"
                  onClick={() => setActiveView('hub')}
                  initial={{ opacity: 0, y: 26, scale: 0.92 }}
                  animate={{ opacity: 1, y: [0, -5, 0], scale: 1 }}
                  transition={{
                    opacity: { duration: 0.55, ease: CINEMATIC_EASE },
                    scale: { duration: 0.55, ease: CINEMATIC_EASE },
                    y: { duration: 4.4, delay: 0.6, repeat: Infinity, ease: 'easeInOut' },
                  }}
                  whileHover={{ y: -8, scale: 1.03 }}
                  whileTap={{ scale: 0.98 }}
                  className="group relative overflow-hidden rounded-3xl bg-gradient-to-b from-[#A3141B] via-[#860E14] to-[#5E080C] border-2 border-[#E8BE54] ring-4 ring-[#F9E3A0]/45 px-8 sm:px-14 py-7 sm:py-9 shadow-[0_22px_54px_rgba(74,10,12,0.34),0_0_36px_rgba(232,190,84,0.35)] hover:border-[#FFF1BA] hover:shadow-[0_26px_62px_rgba(74,10,12,0.44),0_0_48px_rgba(252,229,154,0.62)] cursor-pointer transition-shadow max-w-2xl w-full"
                >
                  {/* Vệt sáng ánh kim lướt tự động */}
                  <motion.span
                    aria-hidden="true"
                    initial={{ x: '-130%' }}
                    animate={{ x: ['-130%', '230%'] }}
                    transition={{ duration: 2.2, repeat: Infinity, repeatDelay: 3.2, ease: 'easeInOut' }}
                    className="pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-[#FFF6CE]/35 to-transparent -skew-x-12"
                  />

                  <span className="relative flex flex-col items-center gap-2.5 sm:gap-3">
                    <motion.span
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.45, delay: 0.14, ease: CINEMATIC_EASE }}
                      className="text-lg sm:text-2xl lg:text-[26px] font-extrabold uppercase tracking-[0.2em] text-[#FCE59A] drop-shadow-[0_2px_8px_rgba(32,2,4,0.45)]"
                    >
                      PHẦN MỀM
                    </motion.span>

                    <span
                      aria-hidden="true"
                      className="w-28 sm:w-36 h-[2px] rounded-full bg-gradient-to-r from-transparent via-[#F8DC7C] to-transparent"
                    />

                    <motion.span
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.48, delay: 0.24, ease: CINEMATIC_EASE }}
                      className="text-xl sm:text-3xl lg:text-[34px] font-extrabold uppercase tracking-wide text-[#FFFDF7] leading-snug text-balance drop-shadow-[0_3px_12px_rgba(32,2,4,0.5)]"
                    >
                      BIÊN TẬP TIN TRUYỀN THANH NỘI BỘ
                    </motion.span>
                  </span>
                </motion.button>
              </div>
            </motion.section>
          ) : activeView === 'hub' ? (
            /* MÀN HÌNH 2: GIAO DIỆN 5 CHỨC NĂNG TRÊN NỀN ẢNH 2 (HOA SEN & TRỐNG ĐỒNG) */
            <motion.section
              key="hub-screen"
              initial={{ opacity: 0, scale: 0.96, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: -14 }}
              transition={{ duration: 0.42, ease: CINEMATIC_EASE }}
              className="relative flex-1 min-h-screen flex flex-col items-center justify-center px-6 py-10 overflow-hidden"
            >
              <HubLotusBackdrop />

              {/* Nút quay về trang mở đầu */}
              <motion.button
                type="button"
                title="Quay về trang mở đầu"
                aria-label="Quay về trang mở đầu"
                onClick={() => setActiveView('portal')}
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.95 }}
                className="absolute top-4 right-5 z-20 w-11 h-11 rounded-xl bg-[#8E1117] hover:bg-[#6E0B10] border border-[#E5B94C] text-[#FCE59A] flex items-center justify-center shadow-lg cursor-pointer transition-colors"
              >
                <Home className="w-5 h-5" />
              </motion.button>

              <div className="relative z-10 max-w-5xl w-full mx-auto text-center space-y-8 pb-28 sm:pb-36">
                <motion.div
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.38, delay: 0.04, ease: CINEMATIC_EASE }}
                  className="flex flex-col items-center gap-1.5"
                >
                  <span className="text-xs sm:text-sm font-extrabold uppercase tracking-[0.22em] text-[#B46910]">
                    PHẦN MỀM
                  </span>
                  <h1 className="text-xl sm:text-3xl font-extrabold uppercase tracking-wide text-[#8E1117] text-balance drop-shadow-[0_2px_10px_rgba(255,253,245,0.95)]">
                    BIÊN TẬP TIN TRUYỀN THANH NỘI BỘ
                  </h1>
                </motion.div>

                {/* 5 Ô CHỨC NĂNG PHỐI MÀU HÀI HÒA, DỄ NHÌN TRÊN NỀN HOA SEN */}
                <div className="flex flex-wrap justify-center gap-4 sm:gap-5 max-w-5xl mx-auto">
                  {featureTiles.map((tile, idx) => (
                    <motion.button
                      key={tile.id}
                      type="button"
                      onClick={() => setActiveView(tile.id)}
                      initial={{ opacity: 0, y: 20, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{
                        duration: 0.34,
                        delay: 0.06 + idx * 0.05,
                        ease: CINEMATIC_EASE,
                      }}
                      whileHover={{ y: -5, scale: 1.015 }}
                      whileTap={{ scale: 0.985 }}
                      className={`group relative w-full sm:w-[calc(50%-10px)] lg:w-[calc(33.333%-14px)] max-w-[300px] bg-white/95 backdrop-blur-md rounded-2xl border border-[#E5DEC9] ${tile.cardHoverClass} shadow-[0_8px_24px_rgba(68,42,32,0.08)] hover:shadow-[0_16px_34px_rgba(68,42,32,0.14)] px-5 py-6 min-h-[168px] flex flex-col items-center justify-center gap-3.5 cursor-pointer transition-all`}
                    >
                      {tile.hubIcon}
                      <div className="space-y-1 text-center">
                        <div
                          className={`text-[13px] sm:text-sm font-extrabold tracking-tight text-[#1F1A17] ${tile.titleHoverClass} transition-colors leading-snug text-balance`}
                        >
                          {tile.index}. {tile.label}
                        </div>
                        <div className="text-xs text-[#6B615A] leading-relaxed">
                          {tile.caption}
                        </div>
                      </div>
                    </motion.button>
                  ))}
                </div>
              </div>
            </motion.section>
          ) : (
            /* KHÔNG GIAN LÀM VIỆC CHỨC NĂNG — PHỐI MÀU THỐNG NHẤT, SÁNG RÕ & DỄ SỬ DỤNG */
            <motion.div
              key={`workspace-${activeView}`}
              initial={{ opacity: 0, y: 14, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.99 }}
              transition={{ duration: 0.28, ease: CINEMATIC_EASE }}
              className="flex-1 flex flex-col min-h-screen"
            >
              <header className="bg-gradient-to-r from-[#8C151D] via-[#A61B24] to-[#8C151D] text-[#FFFDF9] border-b border-[#DFB350] px-5 sm:px-8 py-3.5 flex items-center justify-between gap-4 shrink-0 z-30 shadow-[0_2px_12px_rgba(68,14,18,0.14)]">
                <div className="min-w-0">
                  <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#FFF8E7] truncate">
                    {pageTitles[activeView].title}
                  </h1>
                  <p className="hidden sm:block text-xs text-[#FCE7B2]/85 truncate mt-0.5">
                    {pageTitles[activeView].subtitle}
                  </p>
                </div>

                <motion.button
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                  onClick={() => setActiveView('hub')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FDF2D0] hover:bg-[#FCE6A6] text-[#5C0D12] text-xs font-bold shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                  <span>Quay lại bảng chức năng</span>
                </motion.button>
              </header>

              <main className="flex-1 w-full bg-[#F7F5F0] overflow-y-auto">
                <div className="max-w-[1320px] mx-auto w-full px-4 sm:px-6 lg:px-8 py-6">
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
                                          : 'Ghi âm mẫu bằng Micro (5 - 20 giây)'}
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
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                  {clonedVoices.map((cv) => {
                                    const isSelected = ttsVoice === `clone:${cv.id}`;
                                    const resolvedBase = resolveOfflineVoiceId(cv.baseVoice);
                                    return (
                                      <div
                                        key={cv.id}
                                        className={`rounded-xl border p-3.5 space-y-2 transition-colors ${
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
                                            }}
                                            title="Xóa giọng nhân bản"
                                            className="text-[#B42318] hover:underline text-xs shrink-0 cursor-pointer"
                                          >
                                            Xóa
                                          </button>
                                        </div>
                                        <p className="text-[11px] text-[#5C534D] line-clamp-2">{cv.acousticSummary}</p>
                                        <div className="flex items-center justify-between gap-2 pt-1">
                                          <button
                                            type="button"
                                            onClick={() => setTtsVoice(`clone:${cv.id}`)}
                                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                                              isSelected
                                                ? 'bg-[#A61B24] text-white'
                                                : 'border border-[#DDD6CA] bg-white text-[#1F1A17] hover:border-[#A61B24] hover:text-[#A61B24]'
                                            }`}
                                          >
                                            {isSelected ? 'Đang chọn đọc' : 'Chọn giọng này'}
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
                                              Nghe mẫu gốc
                                            </button>
                                          )}
                                        </div>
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

                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.99 }}
                                  onClick={() => handleGenerateTts()}
                                  disabled={isGeneratingTts}
                                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#A61B24] hover:bg-[#8C151D] text-white text-sm font-bold disabled:opacity-60 cursor-pointer shadow-sm transition-colors"
                                >
                                  <Volume2 className="w-4 h-4 text-[#F8DC7C]" />
                                  <span>
                                    {isGeneratingTts
                                      ? 'Đang tạo giọng nói...'
                                      : selectedClonedVoice
                                      ? `Tạo giọng đọc nhân bản "${selectedClonedVoice.name}" (WAV)`
                                      : 'Chuyển văn bản thành giọng nói (WAV)'}
                                  </span>
                                </motion.button>

                                {audioUrl && (
                                  <div className="rounded-xl bg-[#241B19] border border-[#D4A44C]/50 p-4 text-white space-y-3">
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                      <div className="min-w-0">
                                        <div className="font-semibold text-[#FCE59A] truncate">{audioTitle}</div>
                                        {lastTtsElapsedMs !== null && (
                                          <div className="text-[10px] text-[#CBBFAD] tabular-nums">
                                            Hoàn tất trong {(lastTtsElapsedMs / 1000).toFixed(1)}s · Offline 100%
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
                  </div>
                </div>
              </main>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
