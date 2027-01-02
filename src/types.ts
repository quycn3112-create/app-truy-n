export type NavSection = 'tts' | 'studio' | 'radio' | 'archive' | 'schedule' | 'settings' | 'python';

export interface UserAccount {
  id: string;
  username: string;
  passwordHash: string;
  fullName: string;
  unit: string;
  avatarColor: string;
  createdAt: string;
  lastLoginAt?: string;
}

export type TtsQualityMode = 'fast' | 'broadcast';

export type StudioEffectsPresetId = 'broadcast' | 'warm_studio' | 'outdoor_pa' | 'dry' | 'custom';

export interface StudioAudioEffectsConfig {
  enabled: boolean;
  presetId: StudioEffectsPresetId;
  applyTarget: 'voice' | 'master';
  warmthDb: number;
  reverb: {
    enabled: boolean;
    mixPct: number;
    decaySec: number;
    dampingHz: number;
  };
  echo: {
    enabled: boolean;
    mixPct: number;
    delayMs: number;
    feedbackPct: number;
  };
  compressor: {
    enabled: boolean;
    thresholdDb: number;
    ratio: number;
    attackMs: number;
    releaseMs: number;
    makeupGainDb: number;
  };
}

export const STUDIO_EFFECTS_PRESETS: Record<
  Exclude<StudioEffectsPresetId, 'custom'>,
  { label: string; description: string; config: Omit<StudioAudioEffectsConfig, 'applyTarget'> }
> = {
  broadcast: {
    label: 'Phát thanh chuẩn',
    description: 'Giọng dày ấm, nén chuẩn đài phát thanh, vang phòng nhẹ',
    config: {
      enabled: true,
      presetId: 'broadcast',
      warmthDb: 2.5,
      reverb: { enabled: true, mixPct: 14, decaySec: 0.9, dampingHz: 3200 },
      echo: { enabled: false, mixPct: 10, delayMs: 160, feedbackPct: 18 },
      compressor: { enabled: true, thresholdDb: -20, ratio: 4, attackMs: 8, releaseMs: 160, makeupGainDb: 3.5 },
    },
  },
  warm_studio: {
    label: 'Phòng thu vang ấm',
    description: 'Tăng âm trầm ấm, độ vang mượt và tiếng vọng cực nhẹ',
    config: {
      enabled: true,
      presetId: 'warm_studio',
      warmthDb: 4.0,
      reverb: { enabled: true, mixPct: 26, decaySec: 1.5, dampingHz: 2500 },
      echo: { enabled: true, mixPct: 10, delayMs: 170, feedbackPct: 20 },
      compressor: { enabled: true, thresholdDb: -22, ratio: 3.5, attackMs: 10, releaseMs: 180, makeupGainDb: 3.0 },
    },
  },
  outdoor_pa: {
    label: 'Loa truyền thanh',
    description: 'Nén động lực mạnh, giọng vang rõ khi phát loa ngoài trời',
    config: {
      enabled: true,
      presetId: 'outdoor_pa',
      warmthDb: 1.5,
      reverb: { enabled: true, mixPct: 18, decaySec: 1.2, dampingHz: 3800 },
      echo: { enabled: true, mixPct: 18, delayMs: 210, feedbackPct: 26 },
      compressor: { enabled: true, thresholdDb: -26, ratio: 6, attackMs: 5, releaseMs: 140, makeupGainDb: 5.0 },
    },
  },
  dry: {
    label: 'Âm thanh mộc',
    description: 'Tắt toàn bộ hiệu ứng, giữ nguyên bản thu gốc',
    config: {
      enabled: false,
      presetId: 'dry',
      warmthDb: 0,
      reverb: { enabled: false, mixPct: 0, decaySec: 0.8, dampingHz: 3200 },
      echo: { enabled: false, mixPct: 0, delayMs: 160, feedbackPct: 15 },
      compressor: { enabled: false, thresholdDb: -18, ratio: 3, attackMs: 10, releaseMs: 160, makeupGainDb: 0 },
    },
  },
};

export const DEFAULT_STUDIO_AUDIO_EFFECTS: StudioAudioEffectsConfig = {
  ...STUDIO_EFFECTS_PRESETS.broadcast.config,
  applyTarget: 'voice',
};

export type ScheduleDayCode = 'T2' | 'T3' | 'T4' | 'T5' | 'T6' | 'T7' | 'CN';

export type ScheduleSourceType = 'bulletin' | 'audio' | 'radio';

export interface BroadcastScheduleItem {
  id: string;
  title: string;
  time: string; // HH:mm
  days: ScheduleDayCode[];
  specificDate?: string; // YYYY-MM-DD cho lịch phát ngày cụ thể trong tháng
  targetMonth?: string; // YYYY-MM cho lịch phát theo tuần cụ thể trong tháng
  targetWeekOfMonth?: number; // 1..6 (Tuần 1, Tuần 2, Tuần 3, Tuần 4, Tuần 5 trong tháng)
  remindBeforeMin?: number; // Nhắc trước 0 / 5 / 10 / 15 phút
  sourceType: ScheduleSourceType;
  sourceId?: string;
  sourceLabel: string;
  audioUrl?: string;
  radioStreamUrl?: string;
  durationMin: number;
  note: string;
  enabled: boolean;
  lastTriggeredDate?: string;
}

export interface TtsAudioClip {
  id: string;
  title: string;
  voiceLabel: string;
  textPreview: string;
  audioUrl: string;
  durationSec: number;
  createdAt: string;
}

export type MusicCategory = 'intro' | 'bgm' | 'outro';

export interface MusicLibraryItem {
  id: string;
  title: string;
  category: MusicCategory;
  description: string;
  durationSec: number;
  isBuiltIn?: boolean;
  presetType?: 'intro_chime' | 'outro_chime' | 'bgm_ceremonial' | 'bgm_march';
  audioUrl?: string;
  addedAt: string;
}

export const DEFAULT_MUSIC_COLLECTION: MusicLibraryItem[] = [
  {
    id: 'builtin-intro-chime',
    title: 'Nhạc dạo đầu kèn đồng trang trọng',
    category: 'intro',
    description: 'Nhạc hiệu mở đầu chương trình truyền thanh chuẩn',
    durationSec: 2.2,
    isBuiltIn: true,
    presetType: 'intro_chime',
    addedAt: 'Mặc định',
  },
  {
    id: 'builtin-bgm-ceremonial',
    title: 'Nhạc nền hòa âm trang trọng êm dịu',
    category: 'bgm',
    description: 'Âm nền nhẹ nâng giọng phát thanh viên',
    durationSec: 16,
    isBuiltIn: true,
    presetType: 'bgm_ceremonial',
    addedAt: 'Mặc định',
  },
  {
    id: 'builtin-bgm-march',
    title: 'Nhạc nền hành khúc nhịp đều khí thế',
    category: 'bgm',
    description: 'Phù hợp tin thi đua, huấn luyện, lực lượng vũ trang',
    durationSec: 16,
    isBuiltIn: true,
    presetType: 'bgm_march',
    addedAt: 'Mặc định',
  },
  {
    id: 'builtin-outro-chime',
    title: 'Nhạc dạo cuối kết thúc chương trình',
    category: 'outro',
    description: 'Nhạc hiệu khép lại bản tin truyền thanh',
    durationSec: 2.2,
    isBuiltIn: true,
    presetType: 'outro_chime',
    addedAt: 'Mặc định',
  },
];

export const SCHEDULE_DAYS: Array<{ code: ScheduleDayCode; label: string; jsDay: number }> = [
  { code: 'T2', label: 'Thứ 2', jsDay: 1 },
  { code: 'T3', label: 'Thứ 3', jsDay: 2 },
  { code: 'T4', label: 'Thứ 4', jsDay: 3 },
  { code: 'T5', label: 'Thứ 5', jsDay: 4 },
  { code: 'T6', label: 'Thứ 6', jsDay: 5 },
  { code: 'T7', label: 'Thứ 7', jsDay: 6 },
  { code: 'CN', label: 'Chủ nhật', jsDay: 0 },
];

export const DEFAULT_BROADCAST_SCHEDULES: BroadcastScheduleItem[] = [
  {
    id: 'sched-morning-news',
    title: 'Chương trình Thời sự buổi sáng',
    time: '05:30',
    days: ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'],
    remindBeforeMin: 5,
    sourceType: 'radio',
    sourceId: 'vov1',
    sourceLabel: 'VOV1 — Đài Tiếng nói Việt Nam (Thời sự)',
    radioStreamUrl: 'https://str.vov.gov.vn/vovlive/vov1vov5Vietnamese.sdp_aac/playlist.m3u8',
    durationMin: 30,
    note: 'Tiếp sóng bản tin thời sự sáng đầu ngày',
    enabled: true,
  },
  {
    id: 'sched-noon-unit',
    title: 'Bản tin truyền thanh nội bộ buổi trưa',
    time: '11:30',
    days: ['T2', 'T3', 'T4', 'T5', 'T6'],
    remindBeforeMin: 5,
    sourceType: 'bulletin',
    sourceLabel: 'Bản tin tổng hợp trong ngày',
    durationMin: 15,
    note: 'Phát tin hoạt động huấn luyện, thi đua trong ngày',
    enabled: true,
  },
  {
    id: 'sched-afternoon-program',
    title: 'Chuyên mục Giáo dục chính trị & Văn hóa chiều',
    time: '17:00',
    days: ['T2', 'T3', 'T4', 'T5', 'T6', 'T7'],
    remindBeforeMin: 10,
    sourceType: 'audio',
    sourceLabel: 'Chương trình đã dựng tại Phòng thu',
    durationMin: 20,
    note: 'Phát chương trình truyền thanh sau giờ huấn luyện',
    enabled: true,
  },
  {
    id: 'sched-evening-news',
    title: 'Tiếp sóng Thời sự tối & Điểm tin',
    time: '19:00',
    days: ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'],
    remindBeforeMin: 5,
    sourceType: 'radio',
    sourceId: 'vov1',
    sourceLabel: 'VOV1 — Đài Tiếng nói Việt Nam (Thời sự)',
    radioStreamUrl: 'https://str.vov.gov.vn/vovlive/vov1vov5Vietnamese.sdp_aac/playlist.m3u8',
    durationMin: 30,
    note: 'Tiếp sóng bản tin thời sự quốc gia buổi tối',
    enabled: true,
  },
];

export interface SourceItem {
  id: string;
  name: string;
  content: string;
}

export interface BulletinRecord {
  id: string;
  title: string;
  category: string;
  intro: string;
  body: string;
  outro: string;
  checkNotes: string[];
  lengthMode: string;
  createdAt: string;
  sourceFileType?: 'word' | 'txt' | 'manual' | 'file';
  wordFileName?: string;
  wordFileUrl?: string;
  attachmentName?: string;
  attachmentUrl?: string;
  attachmentSize?: number;
  attachmentMime?: string;
}

export interface BroadcastAudioItem {
  id: string;
  title: string;
  sourceLabel: string;
  audioUrl: string;
  durationSec?: number;
  createdAt: string;
  origin?: 'tts' | 'studio' | 'upload';
}

export type TrackKey = string;

export type TrackColorTone = 'crimson' | 'gold' | 'amber' | 'burgundy' | 'olive' | 'slate';

export interface AudioTrackConfig {
  id: string;
  key: TrackKey;
  label: string;
  role: 'intro' | 'voice' | 'bgm' | 'outro' | 'custom';
  tone: TrackColorTone;
  muted: boolean;
  solo: boolean;
  volumePct: number;
}

export interface StudioSlot {
  id: string;
  trackId?: string;
  startSec?: number;
  slotType: string;
  title: string;
  itemType: 'intro_music' | 'speech' | 'outro_music' | 'audio_file' | 'bgm_music';
  bgmPresetId?: BgmPresetId;
  script: string;
  transitionBefore?: string;
  audioUrl?: string;
  audioName?: string;
  durationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  volumePct?: number;
  waveformPeaks?: number[];
}

export interface RadioStation {
  id: string;
  name: string;
  description: string;
  streamUrl: string;
  fallbackUrls?: string[];
  formatTag?: 'HLS' | 'MP3';
  isCustom?: boolean;
}

export interface PythonProjectFile {
  path: string;
  size: number;
  lines: number;
  content: string;
}

export const EDITORIAL_MODES = [
  'Tin hoạt động cơ sở',
  'Tin lực lượng vũ trang',
  'Tin thời sự',
  'Tin giáo dục chính trị',
  'Tin tuyên truyền',
  'Chuyên mục truyền thống',
  'Bản tin phát thanh tổng hợp',
] as const;

export const LENGTH_MODES = [
  'Ngắn (khoảng 180 - 250 từ)',
  'Trung bình (khoảng 350 - 500 từ)',
  'Dài (khoảng 650 - 900 từ)',
] as const;

export const TTS_VOICES = [
  // === GIỌNG NỮ CIT VOICE STUDIO (VieNeu-TTS v3 Turbo · 3 miền Bắc - Trung - Nam) ===
  {
    id: 'vi_vais_female',
    citVoiceName: 'Mai Anh',
    label: 'Mai Anh — CIT VieNeu v3 (Nữ Miền Bắc · Tin tức chuẩn phát thanh)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nữ' as const,
  },
  {
    id: 'vi_vieneu_ngochuyen',
    citVoiceName: 'Ngọc Huyền',
    label: 'Ngọc Huyền — CIT VieNeu v3 (Nữ Miền Bắc · Giọng đọc tự nhiên)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nữ' as const,
  },
  {
    id: 'cit_trucly',
    citVoiceName: 'Trúc Ly',
    label: 'Trúc Ly — CIT VieNeu v3 (Nữ Miền Bắc · Tự nhiên, trong sáng)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nữ' as const,
  },
  {
    id: 'vi_vieneu_ngoctran',
    citVoiceName: 'Ngọc Trân',
    label: 'Ngọc Trân — CIT VieNeu v3 (Nữ Miền Trung · Tự nhiên, dịu dàng)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nữ' as const,
  },
  {
    id: 'vi_vieneu_thuydung',
    citVoiceName: 'Thùy Dung',
    label: 'Thùy Dung — CIT VieNeu v3 (Nữ Miền Nam · Tin tức truyền hình)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nữ' as const,
  },
  {
    id: 'vi_viettel_maingoc',
    citVoiceName: 'Trúc Ly',
    label: 'Mai Ngọc — CIT VieNeu v3 (Nữ Miền Trung · Ấm áp, mộc mạc)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nữ' as const,
  },
  {
    id: 'cit_quynhanh',
    citVoiceName: 'Quỳnh Anh',
    label: 'Quỳnh Anh — CIT VieNeu v3 (Nữ Miền Bắc · Đọc truyện truyền cảm)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nữ' as const,
  },
  {
    id: 'cit_ngoclinh',
    citVoiceName: 'Ngọc Linh',
    label: 'Ngọc Linh — CIT VieNeu v3 (Nữ Miền Bắc · Kể chuyện êm dịu)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nữ' as const,
  },
  {
    id: 'cit_doantrang',
    citVoiceName: 'Đoan Trang',
    label: 'Đoan Trang — CIT VieNeu v3 (Nữ Miền Bắc · Tự nhiên, thanh lịch)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nữ' as const,
  },
  {
    id: 'cit_thucdoan',
    citVoiceName: 'Thục Đoan',
    label: 'Thục Đoan — CIT VieNeu v3 (Nữ Miền Nam · Kể chuyện ngọt ngào)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nữ' as const,
  },
  {
    id: 'cit_myduyen',
    citVoiceName: 'Mỹ Duyên',
    label: 'Mỹ Duyên — CIT VieNeu v3 (Nữ Miền Nam · Đọc truyện nhẹ nhàng)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nữ' as const,
  },
  {
    id: 'cit_kimthanh',
    citVoiceName: 'Kim Thanh',
    label: 'Kim Thanh — CIT VieNeu v3 (Nữ Miền Nam · Đọc truyện ấm áp)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nữ' as const,
  },

  // === GIỌNG NAM CIT VOICE STUDIO (VieNeu-TTS v3 Turbo · 3 miền Bắc - Trung - Nam) ===
  {
    id: 'vi_vivos_male_clear',
    citVoiceName: 'Hải Đăng',
    label: 'Hải Đăng — CIT VieNeu v3 (Nam Miền Bắc · Giọng chuẩn mặc định)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
  {
    id: 'cit_minhduc',
    citVoiceName: 'Minh Đức',
    label: 'Minh Đức — CIT VieNeu v3 (Nam Miền Bắc · Tin tức thời sự)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
  {
    id: 'vi_vieneu_thienminh',
    citVoiceName: 'Thiện Minh',
    label: 'Thiện Minh — CIT VieNeu v3 (Nam Miền Bắc · Trầm ấm, kể chuyện)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
  {
    id: 'vi_vieneu_quangson',
    citVoiceName: 'Quang Sơn',
    label: 'Quang Sơn — CIT VieNeu v3 (Nam Miền Trung · Đĩnh đạc, tự nhiên)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
  {
    id: 'cit_minhtriet',
    citVoiceName: 'Minh Triết',
    label: 'Minh Triết — CIT VieNeu v3 (Nam Miền Nam · Tin tức sáng rõ)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
  {
    id: 'vi_vivos_male_deep',
    citVoiceName: 'Thái Sơn',
    label: 'Minh Quân — CIT VieNeu v3 (Nam Miền Nam · Gần gũi, phóng sự)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
  {
    id: 'vi_vivos_male_command',
    citVoiceName: 'Quốc Tuấn',
    label: 'Quốc Việt — CIT VieNeu v3 (Nam Miền Bắc · Hùng tráng, tuyên truyền)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
  {
    id: 'cit_thientamduc',
    citVoiceName: 'Thiền Tâm Đức',
    label: 'Thiền Tâm Đức — CIT VieNeu v3 (Nam Miền Bắc · Kể chuyện sâu lắng)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
  {
    id: 'cit_phamtuyen',
    citVoiceName: 'Phạm Tuyên',
    label: 'Phạm Tuyên — CIT VieNeu v3 (Nam Miền Bắc · Tự nhiên, rõ chữ)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
  {
    id: 'cit_thaison',
    citVoiceName: 'Thái Sơn',
    label: 'Thái Sơn — CIT VieNeu v3 (Nam Miền Nam · Kể chuyện trầm ấm)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
  {
    id: 'cit_xuanvinh',
    citVoiceName: 'Xuân Vĩnh',
    label: 'Xuân Vĩnh — CIT VieNeu v3 (Nam Miền Bắc · Tự nhiên, mạch lạc)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
  {
    id: 'cit_thanhbinh',
    citVoiceName: 'Thanh Bình',
    label: 'Thanh Bình — CIT VieNeu v3 (Nam Miền Bắc · Kể chuyện trang trọng)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
  {
    id: 'cit_ductri',
    citVoiceName: 'Đức Trí',
    label: 'Đức Trí — CIT VieNeu v3 (Nam Miền Nam · Đọc truyện ấm áp)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
  {
    id: 'cit_quoctuan',
    citVoiceName: 'Quốc Tuấn',
    label: 'Quốc Tuấn — CIT VieNeu v3 (Nam Miền Bắc · Tự nhiên, dứt khoát)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
  {
    id: 'cit_adam',
    citVoiceName: 'Adam',
    label: 'Adam — CIT VieNeu v3 (Nam Miền Nam · Tự nhiên, hiện đại)',
    modelId: 'cit-vieneu-v3-turbo',
    sizeLabel: 'CIT Voice Studio · VieNeu-TTS v3 Turbo 48kHz',
    gender: 'Nam' as const,
  },
] as const;

export type BaseVoiceId = (typeof TTS_VOICES)[number]['id'];

export interface ClonedVoiceProfile {
  id: string;
  name: string;
  gender: 'Nam' | 'Nữ';
  region: string;
  baseVoice: BaseVoiceId;
  stylePrompt: string;
  acousticSummary: string;
  sampleText: string;
  sampleAudioDataUrl?: string;
  sampleDurationSec?: number;
  referenceAudioBase64?: string;
  referenceAudioMime?: string;
  referenceDurationSec?: number;
  createdAt: string;
  detectedPitchHz?: number;
  cloneSpeakerId?: number;
  clonePitchOffset?: number;
  cloneSpeedScale?: number;
  cloneWarmthDb?: number;
  cloneBodyDb?: number;
  cloneClarityDb?: number;
  formantBandsDb?: [number, number, number, number, number, number];
}

export const VOICE_REGIONS = [
  'Miền Bắc (Chuẩn phát thanh)',
  'Miền Trung',
  'Miền Nam',
] as const;

export const BGM_PRESETS = [
  { id: 'ceremonial', label: 'Nhạc nền trang trọng (Hòa âm mặc định)' },
  { id: 'march', label: 'Nhạc nền hành khúc nhịp đều' },
  { id: 'none', label: 'Không dùng nhạc nền' },
  { id: 'custom', label: 'Tải lên file nhạc nền MP3 / WAV riêng' },
] as const;

export type BgmPresetId = (typeof BGM_PRESETS)[number]['id'];

export const DEFAULT_TRACK_CONFIGS: AudioTrackConfig[] = [
  { id: 'intro', key: 'intro', label: 'Nhạc dạo đầu', role: 'intro', tone: 'crimson', muted: false, solo: false, volumePct: 95 },
  { id: 'voice', key: 'voice', label: 'Giọng đọc / Nội dung tin', role: 'voice', tone: 'gold', muted: false, solo: false, volumePct: 100 },
  { id: 'bgm', key: 'bgm', label: 'Nhạc nền (BGM)', role: 'bgm', tone: 'amber', muted: false, solo: false, volumePct: 28 },
  { id: 'outro', key: 'outro', label: 'Nhạc dạo cuối', role: 'outro', tone: 'burgundy', muted: false, solo: false, volumePct: 95 },
];

export const STANDARD_SLOTS: StudioSlot[] = [
  {
    id: 'slot-intro-music',
    trackId: 'intro',
    startSec: 0,
    slotType: 'Nhạc dạo đầu',
    title: 'Nhạc dạo đầu chương trình',
    itemType: 'intro_music',
    script: '',
    audioName: 'Nhạc hiệu kèn đồng mở đầu (Mặc định)',
    durationSec: 1.92,
    trimStartSec: 0,
    trimEndSec: 0,
    fadeInSec: 0.05,
    fadeOutSec: 0.15,
    volumePct: 100,
  },
  {
    id: 'slot-news-content',
    trackId: 'voice',
    startSec: 2.2,
    slotType: 'Nội dung tin',
    title: 'Nội dung tin phát thanh chính',
    itemType: 'speech',
    script:
      'Kính chào quý thính giả! Mời quý vị và các bạn đón nghe bản tin phát thanh tổng hợp hôm nay.',
    durationSec: 8.5,
    trimStartSec: 0,
    trimEndSec: 0,
    fadeInSec: 0.05,
    fadeOutSec: 0.1,
    volumePct: 100,
  },
  {
    id: 'slot-bgm-default',
    trackId: 'bgm',
    startSec: 1.8,
    slotType: 'Nhạc nền',
    title: 'Nhạc nền trang trọng',
    itemType: 'bgm_music',
    bgmPresetId: 'ceremonial',
    script: '',
    audioName: 'Nhạc nền trang trọng (Hòa âm mặc định)',
    durationSec: 10.5,
    trimStartSec: 0,
    trimEndSec: 0,
    fadeInSec: 0.4,
    fadeOutSec: 0.6,
    volumePct: 75,
  },
  {
    id: 'slot-outro-music',
    trackId: 'outro',
    startSec: 11.2,
    slotType: 'Nhạc dạo cuối',
    title: 'Nhạc dạo cuối kết thúc chương trình',
    itemType: 'outro_music',
    script: '',
    audioName: 'Nhạc hiệu kết thúc chương trình (Mặc định)',
    durationSec: 1.88,
    trimStartSec: 0,
    trimEndSec: 0,
    fadeInSec: 0.05,
    fadeOutSec: 0.25,
    volumePct: 100,
  },
];

export const DEFAULT_RADIO_STATIONS: RadioStation[] = [
  {
    id: 'vov1',
    name: 'VOV1 — Đài Tiếng nói Việt Nam (Thời sự)',
    description: 'Kênh Thời sự - Chính trị Tổng hợp Quốc gia',
    streamUrl: 'https://str.vov.gov.vn/vovlive/vov1vov5Vietnamese.sdp_aac/playlist.m3u8',
    fallbackUrls: ['https://audio-lss.vov.vn/live/vov1.m3u8'],
    formatTag: 'HLS',
  },
  {
    id: 'vov2',
    name: 'VOV2 — Văn hóa - Đời sống - Khoa giáo',
    description: 'Kênh Thông tin Văn hóa, Giáo dục & Truyền thống',
    streamUrl: 'https://str.vov.gov.vn/vovlive/vov2.sdp_aac/playlist.m3u8',
    fallbackUrls: ['https://audio-lss.vov.vn/live/vov2.m3u8'],
    formatTag: 'HLS',
  },
  {
    id: 'vov3',
    name: 'VOV3 — Âm nhạc - Giải trí',
    description: 'Kênh Âm nhạc, Ca khúc cách mạng & Giải trí',
    streamUrl: 'https://str.vov.gov.vn/vovlive/vov3.sdp_aac/playlist.m3u8',
    fallbackUrls: ['https://audio-lss.vov.vn/live/vov3.m3u8'],
    formatTag: 'HLS',
  },
  {
    id: 'vov-gt',
    name: 'VOV Giao thông Hà Nội',
    description: 'Kênh Thời sự Đô thị & Giao thông trực tuyến',
    streamUrl: 'https://play.vovgiaothong.vn/live/gthn/playlist.m3u8',
    fallbackUrls: ['https://str.vov.gov.vn/vovlive/vovGTHN.sdp_aac/playlist.m3u8'],
    formatTag: 'HLS',
  },
  {
    id: 'hanoi-fm90',
    name: 'Đài PT-TH Hà Nội — FM 90 MHz (Tin tức)',
    description: 'Kênh Tin tức & Giao thông Hà Nội (MP3 tốc độ cao)',
    streamUrl: 'http://14.162.146.90:8000/HANOI90',
    formatTag: 'MP3',
  },
  {
    id: 'hanoi-fm96',
    name: 'Đài PT-TH Hà Nội — FM 96 MHz (Văn hóa)',
    description: 'Kênh Âm nhạc, Đời sống & Giải trí Hà Nội (MP3)',
    streamUrl: 'http://222.252.21.96:8000/HANOI96',
    formatTag: 'MP3',
  },
];
