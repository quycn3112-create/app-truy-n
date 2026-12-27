import React, { useRef, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Database,
  Download,
  LogOut,
  Mic,
  RotateCcw,
  Sliders,
  Upload,
  UserCog,
  Volume2,
} from 'lucide-react';
import {
  ClonedVoiceProfile,
  TTS_VOICES,
  TtsQualityMode,
  UserAccount,
} from '../types';
import { getInitials } from '../utils/authStore';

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
                <h3 className="text-sm font-bold text-[#0F172A]">Cài đặt Giọng đọc AI Offline</h3>
                <p className="text-[11px] text-[#64748B]">Cấu hình giọng phát thanh, tốc độ và phát nối tiếp tức thì</p>
              </div>
            </div>
          </div>

          <div className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">Giọng đọc mặc định</label>
              <select
                value={ttsVoice}
                onChange={(e) => onTtsVoiceChange(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A]"
              >
                <optgroup label="Giọng phát thanh tích hợp">
                  {TTS_VOICES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </optgroup>
                {clonedVoices.length > 0 && (
                  <optgroup label="Giọng nhân bản của đơn vị">
                    {clonedVoices.map((cv) => (
                      <option key={cv.id} value={`clone:${cv.id}`}>
                        [Nhân bản] {cv.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">Chế độ tổng hợp</label>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0]">
                  <button
                    type="button"
                    onClick={() => onTtsQualityModeChange('broadcast')}
                    className={`py-1.5 px-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      ttsQualityMode === 'broadcast'
                        ? 'bg-white text-[#9B1821] shadow-xs'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    Chuẩn phát thanh
                  </button>
                  <button
                    type="button"
                    onClick={() => onTtsQualityModeChange('fast')}
                    className={`py-1.5 px-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      ttsQualityMode === 'fast'
                        ? 'bg-white text-[#0F766E] shadow-xs'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    Siêu nhanh 2.5x
                  </button>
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
