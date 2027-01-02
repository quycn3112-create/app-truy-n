import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  formatLicenseKeyInput,
  type LicenseSnapshot,
} from '../utils/licenseStore';

interface LicenseGateModalProps {
  mode: 'locked' | 'modal';
  snapshot: LicenseSnapshot;
  onActivate: (rawKey: string) => Promise<{ ok: boolean; message: string }>;
  onClose?: () => void;
}

function formatVnDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export const LicenseGateModal: React.FC<LicenseGateModalProps> = ({
  mode,
  snapshot,
  onActivate,
  onClose,
}) => {
  const [keyInput, setKeyInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isLocked = mode === 'locked';

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (!raw.trim()) {
      setKeyInput('');
      setErrorMsg(null);
      return;
    }
    setKeyInput(formatLicenseKeyInput(raw));
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await onActivate(keyInput);
      if (res.ok) {
        setSuccessMsg(res.message);
        setKeyInput('');
        if (!isLocked && onClose) {
          setTimeout(() => onClose(), 900);
        }
      } else {
        setErrorMsg(res.message);
      }
    } catch {
      setErrorMsg('Không thể xác thực mã bản quyền. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center p-4 ${
        isLocked
          ? 'bg-gradient-to-br from-[#2E0508] via-[#4A0A0F] to-[#1D0406]'
          : 'bg-black/60 backdrop-blur-sm'
      }`}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ duration: 0.22 }}
        className="w-full max-w-lg rounded-2xl bg-[#FFFDF9] border-2 border-[#D9B66B] shadow-[0_24px_64px_rgba(0,0,0,0.45)] overflow-hidden"
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-[#5E0A10] via-[#8E1117] to-[#5E0A10] px-6 py-5 text-white relative">
          {!isLocked && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="absolute top-4 right-4 p-1.5 rounded-lg bg-white/10 hover:bg-white/25 text-white cursor-pointer"
              aria-label="Đóng cửa sổ kích hoạt"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-[#FCE59A]/20 border border-[#FCE59A]/60 flex items-center justify-center shrink-0">
              {isLocked ? (
                <Lock className="w-6 h-6 text-[#FCE59A]" />
              ) : (
                <KeyRound className="w-6 h-6 text-[#FCE59A]" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#FCE59A]">
                Biên Tập Truyền Thanh · Bản Quyền Phần Mềm
              </div>
              <h2 className="text-lg font-extrabold leading-tight mt-0.5">
                {isLocked
                  ? 'Đã hết thời gian dùng thử 7 ngày'
                  : 'Kích hoạt Bản quyền Vĩnh viễn'}
              </h2>
            </div>
          </div>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {isLocked ? (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-4 text-sm text-[#7F1D1D] space-y-1.5">
              <div className="font-bold flex items-center gap-2">
                <Clock className="w-4 h-4 shrink-0 text-[#B91C1C]" />
                <span>Thời gian dùng thử ({snapshot.trialDays} ngày) đã kết thúc</span>
              </div>
              <p className="text-xs leading-relaxed text-[#991B1B]">
                Vui lòng nhập mã bản quyền do đơn vị cung cấp để mở khóa sử dụng vĩnh viễn toàn bộ chức năng biên tập, tổng hợp giọng đọc và phát thanh.
              </p>
            </div>
          ) : (
            <div className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A] p-4 text-sm text-[#78350F] space-y-1">
              <div className="font-bold flex items-center gap-2">
                <Clock className="w-4 h-4 shrink-0 text-[#B45309]" />
                <span>
                  Bản dùng thử · Còn {snapshot.daysRemaining} ngày (hết hạn {formatVnDate(snapshot.expiresAt)})
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[#92400E]">
                Bạn có thể nhập mã bản quyền ngay bây giờ để kích hoạt sử dụng vĩnh viễn, không giới hạn thời gian và không cần kết nối mạng.
              </p>
            </div>
          )}

          {snapshot.clockTampered && (
            <div className="rounded-lg bg-amber-50 border border-amber-300 px-3.5 py-2.5 text-xs text-amber-900 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Phát hiện đồng hồ hệ thống bị chỉnh lùi ngày. Thời hạn dùng thử được tính theo mốc sử dụng gần nhất.</span>
            </div>
          )}

          <div className="space-y-2">
            <label
              htmlFor="license-key-input"
              className="block text-xs font-extrabold uppercase tracking-wider text-[#5A4B42]"
            >
              Mã bản quyền vĩnh viễn
            </label>
            <input
              id="license-key-input"
              type="text"
              value={keyInput}
              onChange={handleInputChange}
              placeholder="BTTT-XXXX-XXXX-XXXX-XXXX"
              autoComplete="off"
              spellCheck={false}
              autoFocus
              className="w-full rounded-xl border-2 border-[#D6C7B2] bg-white px-4 py-3 font-mono text-base font-bold tracking-widest text-[#1F1A17] placeholder:text-[#B5A694] focus:border-[#8E1117] focus:outline-none uppercase"
            />
            <p className="text-[11px] text-[#7A6B60]">
              Nhập hoặc dán mã bản quyền gồm 5 cụm ký tự bắt đầu bằng <span className="font-mono font-bold">BTTT-</span>.
            </p>
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            {!isLocked && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-[#D6C7B2] bg-white hover:bg-[#F5EFE6] text-xs font-bold text-[#4A3B32] cursor-pointer"
              >
                Tiếp tục dùng thử
              </button>
            )}
            <button
              type="submit"
              disabled={submitting || !keyInput.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#7A0E14] to-[#9E161E] hover:brightness-110 disabled:opacity-50 text-white text-xs font-extrabold shadow-md cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-[#FCE59A]" />
              <span>{submitting ? 'Đang xác thực...' : 'Kích hoạt vĩnh viễn'}</span>
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
};
