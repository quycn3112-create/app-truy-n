import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  LogOut,
  Mic,
  Play,
  RefreshCw,
  RotateCcw,
  Sliders,
  Square,
  Upload,
  UserCog,
  Volume2,
  Zap,
} from 'lucide-react';
import {
  ClonedVoiceProfile,
  TTS_VOICES,
  TtsQualityMode,
  UserAccount,
} from '../types';
import { getInitials } from '../utils/authStore';
import {
  BrowserWebGpuInfo,
  checkLocalGpuEngine,
  detectBrowserWebGpuAdapters,
  EmbeddedGpuEngineStatus,
  getEmbeddedGpuStatus,
  getLocalGpuConfig,
  GpuPreferenceMode,
  LocalGpuConfig,
  LocalGpuHealth,
  setLocalGpuConfig,
  startEmbeddedGpu,
  stopEmbeddedGpu,
} from '../utils/offlineTts';
import {
  CIT_DEFAULT_API_URL,
  CitServerHealth,
  CitVoiceStudioConfig,
  checkCitVoiceStudioServer,
  getCitVoiceStudioConfig,
  setCitVoiceStudioConfig,
} from '../utils/citVoiceStudio';

interface SettingsPanelProps {
  currentUser: UserAccount | null;
  onOpenAccount: () => void;
  onLogout: () => void;
  // Cài đặt giọng đọc
  ttsVoice: string;
  onTtsVoiceChange: (v: string) => void;
  clonedVoices: ClonedVoiceProfile[];
  ttsQualityMode: TtsQualityMode;
  onTtsQualityModeChange: (m: TtsQualityMode) => void;
  ttsSpeed: number;
  onTtsSpeedChange: (v: number) => void;
  ttsPitch: number;
  onTtsPitchChange: (v: number) => void;
  streamingEnabled: boolean;
  onStreamingEnabledChange: (v: boolean) => void;
  // Cài đặt phòng thu
  programTitle: string;
  onProgramTitleChange: (v: string) => void;
  voiceVolume: number;
  onVoiceVolumeChange: (v: number) => void;
  bgmVolume: number;
  onBgmVolumeChange: (v: number) => void;
  gapMs: number;
  onGapMsChange: (v: number) => void;
  // Cài đặt nhắc lịch phát tin
  reminderEnabled: boolean;
  onReminderEnabledChange: (v: boolean) => void;
  reminderSound: boolean;
  onReminderSoundChange: (v: boolean) => void;
  onTestReminder: () => void;
  // Thống kê & sao lưu dữ liệu cục bộ
  stats: {
    bulletinsCount: number;
    clonedVoicesCount: number;
    schedulesCount: number;
    radioStationsCount: number;
  };
  onExportBackup: () => void;
  onImportBackup: (jsonText: string) => { ok: boolean; message: string };
  onResetDefaults: () => void;
}

export function SettingsPanel({
  currentUser,
  onOpenAccount,
  onLogout,
  ttsVoice,
  onTtsVoiceChange,
  clonedVoices,
  ttsQualityMode,
  onTtsQualityModeChange,
  ttsSpeed,
  onTtsSpeedChange,
  ttsPitch,
  onTtsPitchChange,
  streamingEnabled,
  onStreamingEnabledChange,
  programTitle,
  onProgramTitleChange,
  voiceVolume,
  onVoiceVolumeChange,
  bgmVolume,
  onBgmVolumeChange,
  gapMs,
  onGapMsChange,
  reminderEnabled,
  onReminderEnabledChange,
  reminderSound,
  onReminderSoundChange,
  onTestReminder,
  stats,
  onExportBackup,
  onImportBackup,
  onResetDefaults,
}: SettingsPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [gpuConfig, setGpuConfigState] = useState<LocalGpuConfig>(() => getLocalGpuConfig());
  const [gpuHealth, setGpuHealth] = useState<LocalGpuHealth | null>(null);
  const [embeddedGpu, setEmbeddedGpu] = useState<EmbeddedGpuEngineStatus | null>(null);
  const [webGpuInfo, setWebGpuInfo] = useState<BrowserWebGpuInfo | null>(null);
  const [checkingGpu, setCheckingGpu] = useState(false);
  const [citConfig, setCitConfigState] = useState<CitVoiceStudioConfig>(() =>
    getCitVoiceStudioConfig()
  );
  const [citHealth, setCitHealth] = useState<CitServerHealth | null>(null);
  const [checkingCit, setCheckingCit] = useState(false);

  const refreshCitHealth = async (force = true, customUrl?: string) => {
    setCheckingCit(true);
    try {
      const h = await checkCitVoiceStudioServer({ force, customUrl });
      setCitHealth(h);
    } finally {
      setCheckingCit(false);
    }
  };

  const updateCitCfg = (patch: Partial<CitVoiceStudioConfig>) => {
    const updated = setCitVoiceStudioConfig(patch);
    setCitConfigState(updated);
  };

  const refreshGpuHealth = async (force = true, customUrl?: string) => {
    setCheckingGpu(true);
    try {
      const [emb, health] = await Promise.all([
        getEmbeddedGpuStatus(),
        checkLocalGpuEngine({ force, customUrl }),
      ]);
      if (emb) setEmbeddedGpu(emb);
      setGpuHealth(health);
    } finally {
      setCheckingGpu(false);
    }
  };

  useEffect(() => {
    detectBrowserWebGpuAdapters()
      .then((info) => setWebGpuInfo(info))
      .catch(() => {});
    void refreshGpuHealth(false);
    void refreshCitHealth(false);
  }, []);

  // Tự động cập nhật tiến độ cài/khởi động GPU tích hợp trong app (mỗi 1.5s khi đang bật)
  useEffect(() => {
    if (!embeddedGpu || (embeddedGpu.state !== 'installing' && embeddedGpu.state !== 'starting')) {
      return;
    }
    const timer = window.setInterval(async () => {
      const next = await getEmbeddedGpuStatus();
      if (next) {
        setEmbeddedGpu(next);
        if (next.state === 'ready') {
          const h = await checkLocalGpuEngine({ force: true });
          setGpuHealth(h);
        }
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [embeddedGpu?.state]);

  const updateGpuCfg = (patch: Partial<LocalGpuConfig>) => {
    const updated = setLocalGpuConfig(patch);
    setGpuConfigState(updated);
  };

  const handleStartEmbeddedGpu = async (modeOverride?: GpuPreferenceMode, forceRestart = false) => {
    const targetMode = modeOverride || gpuConfig.gpuMode;
    if (modeOverride && modeOverride !== gpuConfig.gpuMode) {
      updateGpuCfg({ gpuMode: modeOverride });
    }
    setCheckingGpu(true);
    try {
      const st = await startEmbeddedGpu(targetMode, forceRestart);
      if (st) {
        setEmbeddedGpu(st);
        showNotice('ok', st.phaseMessage || 'Đang khởi động bộ tăng tốc GPU tích hợp trong app...');
      }
    } finally {
      setCheckingGpu(false);
    }
  };

  const handleStopEmbeddedGpu = async () => {
    setCheckingGpu(true);
    try {
      const st = await stopEmbeddedGpu();
      if (st) setEmbeddedGpu(st);
      setGpuHealth(await checkLocalGpuEngine({ force: true }));
      showNotice('ok', 'Đã tắt bộ tăng tốc GPU tích hợp.');
    } finally {
      setCheckingGpu(false);
    }
  };

  const showNotice = (kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => setNotice(null), 4000);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const result = onImportBackup(text);
      showNotice(result.ok ? 'ok' : 'err', result.message);
    } catch {
      showNotice('err', 'Không thể đọc tệp sao lưu đã chọn.');
    }
  };

  return (
    <div className="space-y-5">
      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            notice.kind === 'ok'
              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 1. CÀI ĐẶT TÀI KHOẢN & ĐƠN VỊ */}
        <section className="lg:col-span-6 bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EEF2F6]">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-[#FDF2F2] text-[#B91C24] flex items-center justify-center">
                <UserCog className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">Tài khoản &amp; Đơn vị sử dụng</h3>
                <p className="text-[11px] text-[#64748B]">Thông tin phiên làm việc và tiêu đề chương trình mặc định</p>
              </div>
            </div>
          </div>

          {currentUser && (
            <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-11 h-11 rounded-xl text-white text-sm font-extrabold flex items-center justify-center shrink-0"
                  style={{ backgroundColor: currentUser.avatarColor }}
                >
                  {getInitials(currentUser.fullName)}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#0F172A] truncate">{currentUser.fullName}</div>
                  <div className="text-xs text-[#475569] truncate">
                    @{currentUser.username} · {currentUser.unit}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenAccount}
                  className="px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  Quản lý hồ sơ
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2] text-xs font-bold cursor-pointer transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Đăng xuất</span>
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1.5">
              Tên chương trình truyền thanh mặc định (Phòng thu)
            </label>
            <input
              type="text"
              value={programTitle}
              onChange={(e) => onProgramTitleChange(e.target.value)}
              placeholder="VD: Chương trình Truyền thanh Nội bộ Đơn vị"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] focus:bg-white focus:border-[#9B1821]"
            />
          </div>
        </section>

        {/* 2. CÀI ĐẶT GIỌNG ĐỌC AI MẶC ĐỊNH */}
        <section className="lg:col-span-6 bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EEF2F6]">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-[#FFFBEB] text-[#B45309] flex items-center justify-center">
                <Mic className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">Cài đặt Giọng đọc CIT Voice Studio (VieNeu-TTS v3)</h3>
                <p className="text-[11px] text-[#64748B]">
                  Tích hợp mã nguồn mở CIT Voice Studio (Apache-2.0 · 27 giọng 3 miền Bắc - Trung - Nam + dự phòng AI Piper TTS Offline)
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                Giọng đọc mặc định (CIT Voice Studio · 27 giọng)
              </label>
              <select
                value={ttsVoice}
                onChange={(e) => onTtsVoiceChange(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A]"
              >
                <optgroup label="Giọng nhân bản tích hợp sẵn">
                  <option value="clone:my-cloned-voice">
                    Giọng nhân bản của tôi{' '}
                    {clonedVoices.some(
                      (cv) =>
                        (cv.referenceAudioBase64 && cv.referenceAudioBase64.length > 256) ||
                        (cv.sampleAudioDataUrl && cv.sampleAudioDataUrl.length > 256)
                    )
                      ? '(Đã nạp mẫu)'
                      : '(Chưa nạp mẫu)'}
                  </option>
                  {clonedVoices
                    .filter((cv) => cv.id !== 'my-cloned-voice')
                    .map((cv) => (
                      <option key={cv.id} value={`clone:${cv.id}`}>
                        [Nhân bản] {cv.name}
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
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">Động cơ tổng hợp giọng</label>
                <div className="px-3 py-2 rounded-xl bg-[#F0FDF9] border border-[#CCFBF1] text-xs font-bold text-[#0F766E]">
                  CIT Voice Studio (VieNeu-TTS v3 Turbo · Dự phòng Piper Offline)
                </div>
              </div>

              <div className="flex items-end">
                <label className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] cursor-pointer">
                  <span className="text-xs font-semibold text-[#334155]">Phát nối tiếp tức thì</span>
                  <input
                    type="checkbox"
                    checked={streamingEnabled}
                    onChange={(e) => onStreamingEnabledChange(e.target.checked)}
                    className="w-4 h-4 accent-[#0F766E]"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-1">
              <div>
                <div className="flex justify-between text-xs font-semibold text-[#334155] mb-1">
                  <span>Tốc độ đọc</span>
                  <span className="font-mono tabular-nums text-[#9B1821]">{ttsSpeed.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.35}
                  step={0.05}
                  value={ttsSpeed}
                  onChange={(e) => onTtsSpeedChange(Number(e.target.value))}
                  className="w-full accent-[#9B1821]"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs font-semibold text-[#334155] mb-1">
                  <span>Cao độ giọng</span>
                  <span className="font-mono tabular-nums text-[#9B1821]">
                    {ttsPitch > 0 ? `+${ttsPitch}` : ttsPitch} st
                  </span>
                </div>
                <input
                  type="range"
                  min={-4}
                  max={4}
                  step={1}
                  value={ttsPitch}
                  onChange={(e) => onTtsPitchChange(Number(e.target.value))}
                  className="w-full accent-[#9B1821]"
                />
              </div>
            </div>

            {/* Kết nối máy chủ API cục bộ CIT Voice Studio (http://127.0.0.1:8001) */}
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0F172A] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={citConfig.enabled}
                    onChange={(e) => updateCitCfg({ enabled: e.target.checked })}
                    className="w-4 h-4 accent-[#0F766E]"
                  />
                  <span>Kết nối API máy chủ CIT Voice Studio cục bộ</span>
                </label>
                <span
                  className={`text-[11px] font-bold ${
                    citHealth?.ready ? 'text-[#059669]' : 'text-[#64748B]'
                  }`}
                >
                  {citHealth?.ready
                    ? `Đã kết nối: ${citHealth.engine} (${citHealth.device.toUpperCase()})`
                    : 'Đang dùng động cơ VieNeu-TTS v3 & Piper tích hợp sẵn'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={citConfig.url}
                  onChange={(e) => updateCitCfg({ url: e.target.value })}
                  placeholder={CIT_DEFAULT_API_URL}
                  className="flex-1 min-w-[180px] px-3 py-1.5 text-xs font-mono rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A]"
                />
                <button
                  type="button"
                  disabled={checkingCit}
                  onClick={() => void refreshCitHealth(true, citConfig.url)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingCit ? 'animate-spin' : ''}`} />
                  <span>{checkingCit ? 'Đang kiểm tra...' : 'Kiểm tra CIT API'}</span>
                </button>
              </div>

              <div>
                <div className="flex justify-between text-[11px] font-semibold text-[#475569] mb-1">
                  <span>Độ biểu cảm ngữ điệu (Temperature CIT)</span>
                  <span className="font-mono tabular-nums text-[#0F766E]">{citConfig.temperature.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1.5}
                  step={0.05}
                  value={citConfig.temperature}
                  onChange={(e) => updateCitCfg({ temperature: Number(e.target.value) })}
                  className="w-full accent-[#0F766E]"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 2B. TĂNG TỐC GPU TÍCH HỢP SẴN TRONG APP (CẢ CARD TÍCH HỢP & CARD RỜI) */}
        <section className="lg:col-span-12 bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EEF2F6]">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-[#ECFDF5] text-[#059669] flex items-center justify-center">
                <Cpu className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">
                  Tự động bật GPU tích hợp sẵn (Card tích hợp &amp; Card rời)
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  Tự động kích hoạt khi mở ứng dụng — hỗ trợ WebGPU trình duyệt &amp; GPU máy tính (NVIDIA CUDA · DirectML Intel/AMD · Apple CoreML)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {embeddedGpu?.canManageLocally && (
                <>
                  {embeddedGpu.ready ? (
                    <button
                      type="button"
                      disabled={checkingGpu}
                      onClick={handleStopEmbeddedGpu}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>Tắt tạm GPU</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={
                        checkingGpu ||
                        embeddedGpu.state === 'installing' ||
                        embeddedGpu.state === 'starting'
                      }
                      onClick={() => handleStartEmbeddedGpu(gpuConfig.gpuMode, false)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold cursor-pointer transition-colors disabled:opacity-60"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>
                        {embeddedGpu.state === 'installing' || embeddedGpu.state === 'starting'
                          ? 'Đang tự bật GPU...'
                          : 'Bật lại GPU ngay'}
                      </span>
                    </button>
                  )}
                </>
              )}

              <button
                type="button"
                disabled={checkingGpu}
                onClick={() => refreshGpuHealth(true, gpuConfig.url)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-white text-xs font-bold text-[#0F172A] cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingGpu ? 'animate-spin' : ''}`} />
                <span>Kiểm tra GPU</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-7 space-y-3">
              {/* Trạng thái động cơ GPU phần cứng */}
              <div
                className={`rounded-xl border p-3.5 text-xs ${
                  embeddedGpu?.ready || (gpuHealth?.reachable && gpuHealth.ready)
                    ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                    : embeddedGpu?.state === 'installing' ||
                      embeddedGpu?.state === 'starting' ||
                      gpuHealth?.loading
                    ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                    : embeddedGpu?.state === 'error'
                    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                    : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#334155]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span className="inline-flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 shrink-0" />
                    {embeddedGpu?.ready || (gpuHealth?.reachable && gpuHealth.ready)
                      ? `GPU đã tự động bật: ${embeddedGpu?.activeGpuName || gpuHealth?.gpuName}`
                      : embeddedGpu?.state === 'installing' || embeddedGpu?.state === 'starting'
                      ? `Đang tự động khởi chạy GPU: ${embeddedGpu.phaseMessage}`
                      : embeddedGpu?.state === 'error'
                      ? embeddedGpu.error || embeddedGpu.phaseMessage
                      : embeddedGpu?.canManageLocally
                      ? embeddedGpu.autoEnabled === false
                        ? 'GPU đang tạm tắt (bấm "Bật lại GPU ngay" để tự bật trở lại mỗi khi mở app)'
                        : 'Đang chuẩn bị tự động bật GPU tích hợp & card rời...'
                      : webGpuInfo?.supported
                      ? 'Đã tự động bật WebGPU trình duyệt (Card tích hợp & Card rời)'
                      : 'Đang dùng tăng tốc WASM SIMD tích hợp'}
                  </span>
                </div>

                {(embeddedGpu?.state === 'installing' || embeddedGpu?.state === 'starting') && (
                  <div className="mt-2.5 w-full h-2 rounded-full bg-white/80 overflow-hidden border border-[#FDE68A]">
                    <div
                      className="h-full bg-[#D97706] transition-all duration-300"
                      style={{ width: `${Math.max(8, embeddedGpu.progressPercent || 15)}%` }}
                    />
                  </div>
                )}

                {(embeddedGpu?.ready || (gpuHealth?.reachable && gpuHealth.ready)) && (
                  <p className="mt-1 text-[11px] opacity-90">
                    Trình tăng tốc:{' '}
                    <strong>{embeddedGpu?.activeBackend || gpuHealth?.backend}</strong>
                    {(embeddedGpu?.detectedGpus?.length || gpuHealth?.gpus?.length) ? (
                      <>
                        {' · '}GPU phát hiện:{' '}
                        {(embeddedGpu?.detectedGpus?.length
                          ? embeddedGpu.detectedGpus
                          : gpuHealth?.gpus || []
                        )
                          .map((g) => `${g.name} [${g.kind === 'discrete' ? 'Card rời' : 'Tích hợp'}]`)
                          .join(', ')}
                      </>
                    ) : null}
                  </p>
                )}

                {!embeddedGpu?.ready &&
                  !(gpuHealth?.reachable && gpuHealth.ready) &&
                  embeddedGpu?.state !== 'installing' &&
                  embeddedGpu?.state !== 'starting' && (
                    <p className="mt-1 text-[11px] text-[#64748B]">
                      {embeddedGpu?.canManageLocally
                        ? 'Ứng dụng luôn tự động nhận diện và kích hoạt card rời NVIDIA (CUDA) hoặc card tích hợp Intel/AMD (DirectML) ngay khi mở app, không cần thao tác thủ công.'
                        : 'Bản web đã tự động bật WebGPU của trình duyệt. Khi chạy bản phần mềm Windows (.exe), GPU phần cứng CUDA/DirectML cũng sẽ tự động cài và tự bật ngầm ngay khi mở app.'}
                    </p>
                  )}
              </div>

              {/* Phần cứng GPU phát hiện trực tiếp bởi WebGPU trình duyệt */}
              <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3 text-[11px] text-[#475569] space-y-1">
                <div className="font-semibold text-[#0F172A]">
                  WebGPU tích hợp sẵn trên trình duyệt:{' '}
                  <span className={webGpuInfo?.supported ? 'text-[#059669]' : 'text-[#64748B]'}>
                    {webGpuInfo?.supported ? 'Đang hoạt động' : 'Dự phòng WASM SIMD'}
                  </span>
                </div>
                {webGpuInfo?.supported && webGpuInfo.adapters.length > 0 && (
                  <div className="text-[#475569]">
                    GPU nhận diện:{' '}
                    {webGpuInfo.adapters
                      .map((a) => `${a.name} (${a.kind === 'discrete' ? 'Hiệu năng cao / Rời' : 'Tích hợp'})`)
                      .join(' · ')}
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                  Chọn loại GPU ưu tiên (Card tích hợp / Card rời)
                </label>
                <select
                  value={gpuConfig.gpuMode}
                  onChange={(e) => {
                    const nextMode = e.target.value as GpuPreferenceMode;
                    updateGpuCfg({ gpuMode: nextMode });
                    if (embeddedGpu?.canManageLocally && embeddedGpu.ready) {
                      void handleStartEmbeddedGpu(nextMode, true);
                    }
                  }}
                  className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A]"
                >
                  <option value="auto">Tự động (Card rời + Card tích hợp)</option>
                  <option value="discrete">Ưu tiên Card rời (NVIDIA / AMD RX)</option>
                  <option value="integrated">Ưu tiên Card tích hợp (Intel UHD/Iris Xe, AMD iGPU)</option>
                  <option value="cpu">Chỉ dùng CPU đa luồng</option>
                </select>
              </div>

              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] cursor-pointer text-xs font-semibold text-[#334155]">
                <span>Tự động ưu tiên GPU máy tính cho giọng nhân bản</span>
                <input
                  type="checkbox"
                  checked={gpuConfig.enabled}
                  onChange={(e) => updateGpuCfg({ enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#059669]"
                />
              </label>

              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] cursor-pointer text-xs font-semibold text-[#334155]">
                <span>Dùng GPU máy tính cho cả 10 giọng thường</span>
                <input
                  type="checkbox"
                  checked={gpuConfig.useForAllVoices}
                  onChange={(e) => updateGpuCfg({ useForAllVoices: e.target.checked })}
                  className="w-4 h-4 accent-[#059669]"
                />
              </label>

              {!embeddedGpu?.canManageLocally && (
                <div className="pt-0.5 text-[11px] text-[#64748B] flex items-center justify-between gap-2">
                  <span>Muốn nối GPU máy tính từ bản Web?</span>
                  <a
                    href="/api/local-gpu-engine/download"
                    download="Bo_Tang_Toc_GPU_Giong_Noi.zip"
                    className="font-bold text-[#059669] hover:text-[#047857] underline"
                  >
                    Tải cầu nối GPU
                  </a>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 3. CÀI ĐẶT PHÒNG THU & NHẮC LỊCH PHÁT TIN */}
        <section className="lg:col-span-6 bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EEF2F6]">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-[#F0FDFA] text-[#0F766E] flex items-center justify-center">
                <Sliders className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">Phòng thu &amp; Chuông nhắc lịch</h3>
                <p className="text-[11px] text-[#64748B]">Âm lượng mặc định khi hòa âm và cảnh báo giờ phát sóng</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <div className="flex justify-between text-xs font-semibold text-[#334155] mb-1">
                <span>Âm lượng giọng</span>
                <span className="font-mono tabular-nums text-[#0F766E]">{voiceVolume}%</span>
              </div>
              <input
                type="range"
                min={50}
                max={140}
                step={5}
                value={voiceVolume}
                onChange={(e) => onVoiceVolumeChange(Number(e.target.value))}
                className="w-full accent-[#0F766E]"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs font-semibold text-[#334155] mb-1">
                <span>Âm lượng nhạc nền</span>
                <span className="font-mono tabular-nums text-[#0F766E]">{bgmVolume}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={80}
                step={2}
                value={bgmVolume}
                onChange={(e) => onBgmVolumeChange(Number(e.target.value))}
                className="w-full accent-[#0F766E]"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs font-semibold text-[#334155] mb-1">
                <span>Nghỉ chuyển đoạn</span>
                <span className="font-mono tabular-nums text-[#0F766E]">{gapMs} ms</span>
              </div>
              <input
                type="range"
                min={0}
                max={1500}
                step={50}
                value={gapMs}
                onChange={(e) => onGapMsChange(Number(e.target.value))}
                className="w-full accent-[#0F766E]"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-[#EEF2F6] flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#334155] cursor-pointer">
              <input
                type="checkbox"
                checked={reminderEnabled}
                onChange={(e) => onReminderEnabledChange(e.target.checked)}
                className="w-4 h-4 accent-[#0F766E]"
              />
              <Bell className="w-3.5 h-3.5 text-[#D97706]" />
              <span>Bật chuông nhắc lịch phát sóng tự động</span>
            </label>

            <div className="flex items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] text-xs font-semibold text-[#334155] cursor-pointer">
                <input
                  type="checkbox"
                  checked={reminderSound}
                  onChange={(e) => onReminderSoundChange(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#0F766E]"
                />
                <span>Âm thanh chuông</span>
              </label>
              <button
                type="button"
                onClick={onTestReminder}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] hover:border-[#0F766E] text-xs font-semibold text-[#334155] hover:text-[#0F766E] cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Thử chuông</span>
              </button>
            </div>
          </div>
        </section>

        {/* 4. QUẢN LÝ DỮ LIỆU & SAO LƯU OFFLINE */}
        <section className="lg:col-span-6 bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EEF2F6]">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center">
                <Database className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">Dữ liệu cục bộ &amp; Sao lưu</h3>
                <p className="text-[11px] text-[#64748B]">Xuất file sao lưu dự phòng hoặc khôi phục sang máy tính khác</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
            <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] py-2.5 px-2">
              <div className="text-lg font-extrabold text-[#1D4ED8] tabular-nums">{stats.bulletinsCount}</div>
              <div className="text-[11px] text-[#64748B]">Bản tin lưu</div>
            </div>
            <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] py-2.5 px-2">
              <div className="text-lg font-extrabold text-[#B91C24] tabular-nums">{stats.clonedVoicesCount}</div>
              <div className="text-[11px] text-[#64748B]">Giọng nhân bản</div>
            </div>
            <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] py-2.5 px-2">
              <div className="text-lg font-extrabold text-[#EA580C] tabular-nums">{stats.schedulesCount}</div>
              <div className="text-[11px] text-[#64748B]">Lịch phát sóng</div>
            </div>
            <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] py-2.5 px-2">
              <div className="text-lg font-extrabold text-[#0F766E] tabular-nums">{stats.radioStationsCount}</div>
              <div className="text-[11px] text-[#64748B]">Kênh Radio</div>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={handleImportFile}
          />

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                onExportBackup();
                showNotice('ok', 'Đã tải xuống tệp sao lưu dữ liệu (.json).');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Sao lưu dữ liệu (.json)</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#1E293B] text-xs font-bold cursor-pointer transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-[#1D4ED8]" />
              <span>Khôi phục từ tệp</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onResetDefaults();
                showNotice('ok', 'Đã khôi phục toàn bộ thông số giọng đọc và phòng thu về mặc định chuẩn.');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E2E8F0] hover:border-[#D97706] text-[#64748B] hover:text-[#B45309] text-xs font-semibold cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Đặt lại mặc định</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
