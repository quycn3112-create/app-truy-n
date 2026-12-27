import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  KeyRound,
  LogOut,
  Shield,
  Trash2,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { UserAccount } from '../types';
import {
  AVATAR_COLORS,
  getInitials,
  hashPasswordLocal,
  verifyPasswordLocal,
} from '../utils/authStore';

interface AccountModalProps {
  currentUser: UserAccount;
  accounts: UserAccount[];
  onClose: () => void;
  onUpdateAccount: (updated: UserAccount) => void;
  onDeleteAccount: (accountId: string) => void;
  onSwitchAccount: (account: UserAccount) => void;
  onLogout: () => void;
}

export function AccountModal({
  currentUser,
  accounts,
  onClose,
  onUpdateAccount,
  onDeleteAccount,
  onSwitchAccount,
  onLogout,
}: AccountModalProps) {
  const [tab, setTab] = useState<'profile' | 'password' | 'accounts'>('profile');

  // Profile state
  const [fullName, setFullName] = useState(currentUser.fullName);
  const [unit, setUnit] = useState(currentUser.unit);
  const [avatarColor, setAvatarColor] = useState(currentUser.avatarColor);
  const [profileNotice, setProfileNotice] = useState('');

  // Password state
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [passError, setPassError] = useState('');
  const [passNotice, setPassNotice] = useState('');

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) return;
    onUpdateAccount({
      ...currentUser,
      fullName: fullName.trim(),
      unit: unit.trim() || 'Đơn vị Truyền thanh Nội bộ',
      avatarColor,
    });
    setProfileNotice('Đã lưu thông tin hồ sơ tài khoản.');
    setTimeout(() => setProfileNotice(''), 2500);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassError('');
    setPassNotice('');

    const ok = await verifyPasswordLocal(oldPass, currentUser.passwordHash);
    if (!ok) {
      setPassError('Mật khẩu hiện tại chưa đúng.');
      return;
    }
    if (newPass.length < 4) {
      setPassError('Mật khẩu mới cần tối thiểu 4 ký tự.');
      return;
    }
    if (newPass !== confirmPass) {
      setPassError('Nhập lại mật khẩu mới chưa khớp.');
      return;
    }

    const passwordHash = await hashPasswordLocal(newPass);
    onUpdateAccount({ ...currentUser, passwordHash });
    setOldPass('');
    setNewPass('');
    setConfirmPass('');
    setPassNotice('Đã cập nhật mật khẩu thành công.');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B1E36]/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ duration: 0.2 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl bg-white border border-[#DCE5F0] shadow-[0_24px_60px_rgba(12,42,84,0.28)] overflow-hidden"
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-[#0068B7] to-[#0B4F94] text-white px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-11 h-11 rounded-xl border border-white/40 text-white font-extrabold text-sm flex items-center justify-center shrink-0"
              style={{ backgroundColor: currentUser.avatarColor }}
            >
              {getInitials(currentUser.fullName)}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white truncate">{currentUser.fullName}</h2>
              <p className="text-xs text-white/80 truncate">
                @{currentUser.username} · {currentUser.unit}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ tài khoản"
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation tabs */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => setTab('profile')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'profile' ? 'bg-white text-[#0068B7] shadow-sm' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Hồ sơ</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('password')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'password' ? 'bg-white text-[#0068B7] shadow-sm' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Đổi mật khẩu</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('accounts')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'accounts' ? 'bg-white text-[#0068B7] shadow-sm' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Tài khoản ({accounts.length})</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          {tab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">Họ và tên</label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">Đơn vị công tác</label>
                  <input
                    type="text"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-2">Màu nhận diện tài khoản</label>
                <div className="flex items-center gap-2.5">
                  {AVATAR_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setAvatarColor(color)}
                      aria-label={`Chọn màu ${color}`}
                      className={`w-8 h-8 rounded-lg flex items-center justify-center text-white cursor-pointer transition-transform ${
                        avatarColor === color ? 'scale-110 ring-2 ring-offset-2 ring-[#0068B7]' : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: color }}
                    >
                      {avatarColor === color && <Check className="w-4 h-4" />}
                    </button>
                  ))}
                </div>
              </div>

              {profileNotice && (
                <div className="p-2.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#065F46]">
                  {profileNotice}
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2] text-xs font-bold cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Đăng xuất</span>
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0068B7] hover:bg-[#005596] text-white text-xs font-bold cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Lưu thay đổi</span>
                </button>
              </div>
            </form>
          )}

          {tab === 'password' && (
            <form onSubmit={handleChangePassword} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">Mật khẩu hiện tại</label>
                <input
                  type="password"
                  value={oldPass}
                  onChange={(e) => setOldPass(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] focus:bg-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">Mật khẩu mới</label>
                  <input
                    type="password"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    placeholder="Tối thiểu 4 ký tự"
                    className="w-full px-3 py-2 text-sm rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">Nhập lại mật khẩu mới</label>
                  <input
                    type="password"
                    value={confirmPass}
                    onChange={(e) => setConfirmPass(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] focus:bg-white"
                  />
                </div>
              </div>

              {passError && (
                <div className="p-2.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]">
                  {passError}
                </div>
              )}
              {passNotice && (
                <div className="p-2.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#065F46]">
                  {passNotice}
                </div>
              )}

              <div className="flex justify-end pt-2 border-t border-[#E2E8F0]">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0068B7] hover:bg-[#005596] text-white text-xs font-bold cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>Cập nhật mật khẩu</span>
                </button>
              </div>
            </form>
          )}

          {tab === 'accounts' && (
            <div className="space-y-3">
              <p className="text-xs text-[#64748B]">
                Chuyển nhanh giữa các tài khoản đã tạo trên thiết bị này.
              </p>
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {accounts.map((acc) => {
                  const isCurrent = acc.id === currentUser.id;
                  return (
                    <div
                      key={acc.id}
                      className={`rounded-xl border p-3 flex items-center justify-between gap-3 ${
                        isCurrent ? 'border-[#0068B7] bg-[#F0F7FF]' : 'border-[#E2E8F0] bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-9 h-9 rounded-lg text-white text-xs font-extrabold flex items-center justify-center shrink-0"
                          style={{ backgroundColor: acc.avatarColor }}
                        >
                          {getInitials(acc.fullName)}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#0F172A] truncate">
                            {acc.fullName} {isCurrent ? '(Đang dùng)' : ''}
                          </div>
                          <div className="text-[11px] text-[#64748B] truncate">
                            @{acc.username} · {acc.unit}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isCurrent && (
                          <button
                            type="button"
                            onClick={() => {
                              onSwitchAccount(acc);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#CBD5E1] hover:border-[#0068B7] hover:text-[#0068B7] text-xs font-semibold cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Chuyển</span>
                          </button>
                        )}
                        {!isCurrent && accounts.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDeleteAccount(acc.id)}
                            title="Xóa tài khoản"
                            className="p-1.5 rounded-lg text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end pt-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2] text-xs font-bold cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Đăng xuất về màn hình đầu</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
