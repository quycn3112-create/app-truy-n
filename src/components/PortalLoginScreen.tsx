import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  User,
  UserPlus,
} from 'lucide-react';
import { UserAccount } from '../types';
import {
  AVATAR_COLORS,
  getInitials,
  hashPasswordLocal,
  verifyPasswordLocal,
} from '../utils/authStore';

const CINEMATIC_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const LOTUS_OVERVIEW_BG = '/assets/aistudio/image_bf354af8.png';

interface PortalLoginScreenProps {
  accounts: UserAccount[];
  currentUser: UserAccount | null;
  onLoginSuccess: (account: UserAccount, remember: boolean) => void;
  onRegisterAccount: (account: UserAccount, remember: boolean) => void;
  onUpdateAccount: (updated: UserAccount) => void;
  onContinueWorkspace: () => void;
  onLogout: () => void;
}

export function PortalLoginScreen({
  accounts,
  currentUser,
  onLoginSuccess,
  onRegisterAccount,
  onUpdateAccount,
  onContinueWorkspace,
  onLogout,
}: PortalLoginScreenProps) {
  const [authTab, setAuthTab] = useState<'login' | 'register' | 'password'>('login');
  const [bgError, setBgError] = useState(false);

  // Đăng nhập
  const [username, setUsername] = useState(accounts[0]?.username || 'canbo');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // Đăng ký
  const [regFullName, setRegFullName] = useState('');
  const [regUnit, setRegUnit] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');

  // Đổi mật khẩu ngay trên trang đầu
  const [cpUsername, setCpUsername] = useState(accounts[0]?.username || 'canbo');
  const [cpCurrentPassword, setCpCurrentPassword] = useState('');
  const [cpNewPassword, setCpNewPassword] = useState('');
  const [cpConfirmPassword, setCpConfirmPassword] = useState('');

  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const switchTab = (nextTab: 'login' | 'register' | 'password') => {
    setAuthTab(nextTab);
    setAuthError('');
    setAuthSuccess('');
    if (nextTab === 'password' && username.trim()) {
      setCpUsername(username.trim());
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');
    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser || !password) {
      setAuthError('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
      return;
    }

    setIsSubmitting(true);
    try {
      const matched = accounts.find((a) => a.username.toLowerCase() === cleanUser);
      if (!matched) {
        setAuthError('Không tìm thấy tài khoản này. Vui lòng kiểm tra lại hoặc chuyển sang mục Đăng ký.');
        return;
      }
      const ok = await verifyPasswordLocal(password, matched.passwordHash);
      if (!ok) {
        setAuthError('Mật khẩu chưa chính xác (mật khẩu mặc định là 123456).');
        return;
      }
      onLoginSuccess(
        {
          ...matched,
          lastLoginAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        rememberMe
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');
    const cleanUser = regUsername.trim().toLowerCase();
    if (!regFullName.trim()) {
      setAuthError('Vui lòng nhập họ và tên.');
      return;
    }
    if (!/^[a-z0-9._-]{3,24}$/.test(cleanUser)) {
      setAuthError('Tên đăng nhập dài 3–24 ký tự, chỉ gồm chữ thường, số, dấu chấm hoặc gạch dưới.');
      return;
    }
    if (accounts.some((a) => a.username.toLowerCase() === cleanUser)) {
      setAuthError('Tên đăng nhập này đã tồn tại. Vui lòng chọn tên khác.');
      return;
    }
    if (regPassword.length < 4) {
      setAuthError('Mật khẩu cần tối thiểu 4 ký tự.');
      return;
    }
    if (regPassword !== regConfirm) {
      setAuthError('Xác nhận mật khẩu chưa khớp.');
      return;
    }

    setIsSubmitting(true);
    try {
      const passwordHash = await hashPasswordLocal(regPassword);
      const newAccount: UserAccount = {
        id: `acc-${Date.now()}`,
        username: cleanUser,
        passwordHash,
        fullName: regFullName.trim(),
        unit: regUnit.trim() || 'Đơn vị Truyền thanh Nội bộ',
        avatarColor: AVATAR_COLORS[accounts.length % AVATAR_COLORS.length],
        createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
        lastLoginAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      };
      onRegisterAccount(newAccount, true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');
    const cleanUser = cpUsername.trim().toLowerCase();
    if (!cleanUser || !cpCurrentPassword || !cpNewPassword) {
      setAuthError('Vui lòng nhập đầy đủ thông tin để đổi mật khẩu.');
      return;
    }

    setIsSubmitting(true);
    try {
      const matched = accounts.find((a) => a.username.toLowerCase() === cleanUser);
      if (!matched) {
        setAuthError('Không tìm thấy tài khoản tương ứng trên máy.');
        return;
      }
      const ok = await verifyPasswordLocal(cpCurrentPassword, matched.passwordHash);
      if (!ok) {
        setAuthError('Mật khẩu hiện tại chưa chính xác.');
        return;
      }
      if (cpNewPassword.length < 4) {
        setAuthError('Mật khẩu mới cần tối thiểu 4 ký tự.');
        return;
      }
      if (cpNewPassword !== cpConfirmPassword) {
        setAuthError('Xác nhận mật khẩu mới chưa khớp.');
        return;
      }

      const passwordHash = await hashPasswordLocal(cpNewPassword);
      onUpdateAccount({
        ...matched,
        passwordHash,
      });
      setUsername(matched.username);
      setPassword('');
      setCpCurrentPassword('');
      setCpNewPassword('');
      setCpConfirmPassword('');
      setAuthSuccess('Đã đổi mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <motion.section
      key="portal-screen"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.35, ease: CINEMATIC_EASE }}
      className="relative flex-1 min-h-screen flex flex-col items-center justify-center px-4 sm:px-8 py-8 overflow-hidden bg-gradient-to-b from-[#FAF5E4] via-[#F7F1DD] to-[#EAF0DC]"
    >
      {/* Hình nền hoa sen hồng & họa tiết trống đồng trang nhã */}
      {!bgError && (
        <motion.img
          src={LOTUS_OVERVIEW_BG}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={() => setBgError(true)}
          initial={{ scale: 1.03, opacity: 0.88 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.75, ease: CINEMATIC_EASE }}
          className="pointer-events-none absolute inset-0 w-full h-full object-cover object-bottom select-none"
        />
      )}

      {/* Nội dung trung tâm gọn gàng, hài hòa trên nền sen */}
      <div className="relative z-10 w-full max-w-3xl mx-auto flex flex-col items-center pb-24 sm:pb-32">
        {/* TIÊU ĐỀ TRUNG TÂM */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42, ease: CINEMATIC_EASE }}
          className="text-center max-w-2xl px-2 mb-6 sm:mb-8"
        >
          <div className="text-xs sm:text-sm md:text-[15px] font-extrabold uppercase tracking-[0.24em] text-[#B46910]">
            PHẦN MỀM
          </div>
          <h1 className="mt-1.5 text-2xl sm:text-3xl md:text-[38px] font-black uppercase tracking-tight text-[#8C151D] leading-[1.18] text-balance drop-shadow-[0_2px_10px_rgba(255,253,245,0.95)]">
            BIÊN TẬP TIN
            <br />
            TRUYỀN THANH NỘI BỘ
          </h1>

          {/* Đường kẻ mảnh có ngôi sao vàng ở giữa */}
          <div className="mt-3.5 flex items-center justify-center gap-3">
            <span className="h-[1.5px] w-20 sm:w-32 bg-gradient-to-r from-transparent to-[#D6A64A]" />
            <svg
              viewBox="0 0 24 24"
              className="w-4 h-4 text-[#D98B1C] shrink-0"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M12 2.5l2.85 5.95 6.55.9-4.78 4.58 1.16 6.52L12 17.3l-5.78 3.15 1.16-6.52L2.6 9.35l6.55-.9L12 2.5z" />
            </svg>
            <span className="h-[1.5px] w-20 sm:w-32 bg-gradient-to-l from-transparent to-[#D6A64A]" />
          </div>
        </motion.div>

        {/* KHUNG ĐĂNG NHẬP / ĐĂNG KÝ / ĐỔI MẬT KHẨU */}
        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.42, delay: 0.06, ease: CINEMATIC_EASE }}
          className="w-full max-w-[430px] rounded-2xl bg-white/98 backdrop-blur-md shadow-[0_20px_48px_rgba(74,24,18,0.16)] border border-[#E5D8BF] overflow-hidden"
        >
          {currentUser ? (
            <div>
              <div className="bg-gradient-to-r from-[#8C151D] via-[#A61B24] to-[#8C151D] px-6 py-3.5 text-center text-sm font-bold text-[#FFF8E7]">
                Phiên làm việc đang mở
              </div>
              <div className="p-6 space-y-5">
                <div className="rounded-xl bg-[#FAF6EE] border border-[#E6DAC2] p-4 flex items-center gap-3.5">
                  <div
                    className="w-12 h-12 rounded-xl text-white font-extrabold text-sm flex items-center justify-center shrink-0"
                    style={{ backgroundColor: currentUser.avatarColor }}
                  >
                    {getInitials(currentUser.fullName)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#1F1A17] truncate">{currentUser.fullName}</div>
                    <div className="text-xs text-[#6B615A] truncate">@{currentUser.username}</div>
                    <div className="text-[11px] text-[#9A5B10] font-semibold truncate mt-0.5">
                      {currentUser.unit}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onContinueWorkspace}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-[#9B1821] to-[#7D1017] hover:brightness-105 text-white text-sm font-bold shadow-sm cursor-pointer transition-all"
                >
                  <span>Vào phần mềm làm việc</span>
                  <ArrowRight className="w-4 h-4 text-[#F8DC7C]" />
                </button>

                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={onLogout}
                    className="text-xs font-semibold text-[#9B1821] hover:underline cursor-pointer"
                  >
                    Đăng xuất để chuyển tài khoản khác
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div>
              <div className="grid grid-cols-3 bg-gradient-to-r from-[#8C151D] via-[#A61B24] to-[#8C151D]">
                <button
                  type="button"
                  onClick={() => switchTab('login')}
                  className={`inline-flex items-center justify-center gap-1.5 py-3.5 px-2 text-xs sm:text-[13px] font-bold transition-colors whitespace-nowrap cursor-pointer border-b-[3px] ${
                    authTab === 'login'
                      ? 'bg-white/15 text-white border-[#F8DC7C]'
                      : 'text-[#FCE7B2]/80 hover:text-white hover:bg-white/8 border-transparent'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5 shrink-0" />
                  <span>Đăng nhập</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchTab('register')}
                  className={`inline-flex items-center justify-center gap-1.5 py-3.5 px-2 text-xs sm:text-[13px] font-bold transition-colors whitespace-nowrap cursor-pointer border-b-[3px] ${
                    authTab === 'register'
                      ? 'bg-white/15 text-white border-[#F8DC7C]'
                      : 'text-[#FCE7B2]/80 hover:text-white hover:bg-white/8 border-transparent'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>Đăng ký</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchTab('password')}
                  className={`inline-flex items-center justify-center gap-1.5 py-3.5 px-2 text-xs sm:text-[13px] font-bold transition-colors whitespace-nowrap cursor-pointer border-b-[3px] ${
                    authTab === 'password'
                      ? 'bg-white/15 text-white border-[#F8DC7C]'
                      : 'text-[#FCE7B2]/80 hover:text-white hover:bg-white/8 border-transparent'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span>Đổi mật khẩu</span>
                </button>
              </div>

              <div className="p-6">
                {authTab === 'login' && (
                  <form onSubmit={handleLoginSubmit} className="space-y-4">
                    <div>
                      <label className="block text-[13px] font-bold text-[#2C241F] mb-1.5">
                        Tên đăng nhập
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-[#9B8E82] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          autoComplete="username"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="Nhập tên đăng nhập"
                          className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-lg border border-[#DDD2BE] bg-[#FCFBF8] text-[#1F1A17] placeholder:text-[#A3968A] focus:bg-white focus:border-[#9B1821]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[13px] font-bold text-[#2C241F] mb-1.5">
                        Mật khẩu
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-[#9B8E82] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Nhập mật khẩu truy cập"
                          className="w-full pl-10 pr-10 py-2.5 text-sm rounded-lg border border-[#DDD2BE] bg-[#FCFBF8] text-[#1F1A17] placeholder:text-[#A3968A] focus:bg-white focus:border-[#9B1821]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7C7067] hover:text-[#1F1A17] cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs pt-0.5">
                      <label className="inline-flex items-center gap-2 text-[#574E47] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="w-3.5 h-3.5 rounded border-[#CFC5B4] accent-[#9B1821]"
                        />
                        <span>Ghi nhớ đăng nhập</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => switchTab('password')}
                        className="font-semibold text-[#9B1821] hover:underline cursor-pointer"
                      >
                        Đổi mật khẩu?
                      </button>
                    </div>

                    {authError && (
                      <div className="p-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]">
                        {authError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-[#9B1821] to-[#7D1017] hover:brightness-105 text-white text-sm font-bold shadow-[0_6px_18px_rgba(140,21,29,0.28)] disabled:opacity-60 cursor-pointer transition-all"
                    >
                      <LogIn className="w-4 h-4 text-[#F8DC7C]" />
                      <span>{isSubmitting ? 'Đang xác thực...' : 'Đăng nhập hệ thống'}</span>
                    </button>

                    <div className="text-center text-[11px] text-[#7A6E65]">
                      Tài khoản mặc định: <span className="font-semibold text-[#3D332C]">canbo</span> · Mật khẩu:{' '}
                      <span className="font-semibold text-[#3D332C]">123456</span>
                    </div>
                  </form>
                )}

                {authTab === 'register' && (
                  <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                    <div>
                      <label className="block text-[13px] font-bold text-[#2C241F] mb-1">
                        Họ và tên
                      </label>
                      <input
                        type="text"
                        value={regFullName}
                        onChange={(e) => setRegFullName(e.target.value)}
                        placeholder="Nhập họ và tên"
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#DDD2BE] bg-[#FCFBF8] focus:bg-white focus:border-[#9B1821]"
                      />
                    </div>

                    <div>
                      <label className="block text-[13px] font-bold text-[#2C241F] mb-1">
                        Đơn vị công tác
                      </label>
                      <input
                        type="text"
                        value={regUnit}
                        onChange={(e) => setRegUnit(e.target.value)}
                        placeholder="VD: Ban Tuyên huấn — Tiểu đoàn 1"
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#DDD2BE] bg-[#FCFBF8] focus:bg-white focus:border-[#9B1821]"
                      />
                    </div>

                    <div>
                      <label className="block text-[13px] font-bold text-[#2C241F] mb-1">
                        Tên đăng nhập
                      </label>
                      <input
                        type="text"
                        value={regUsername}
                        onChange={(e) => setRegUsername(e.target.value)}
                        placeholder="Viết liền không dấu (VD: canbo_d1)"
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#DDD2BE] bg-[#FCFBF8] focus:bg-white focus:border-[#9B1821]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[13px] font-bold text-[#2C241F] mb-1">
                          Mật khẩu
                        </label>
                        <input
                          type="password"
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          placeholder="Tối thiểu 4 ký tự"
                          className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#DDD2BE] bg-[#FCFBF8] focus:bg-white focus:border-[#9B1821]"
                        />
                      </div>
                      <div>
                        <label className="block text-[13px] font-bold text-[#2C241F] mb-1">
                          Nhập lại mật khẩu
                        </label>
                        <input
                          type="password"
                          value={regConfirm}
                          onChange={(e) => setRegConfirm(e.target.value)}
                          placeholder="Khớp mật khẩu"
                          className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#DDD2BE] bg-[#FCFBF8] focus:bg-white focus:border-[#9B1821]"
                        />
                      </div>
                    </div>

                    {authError && (
                      <div className="p-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]">
                        {authError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#9B1821] to-[#7D1017] hover:brightness-105 text-white text-sm font-bold shadow-[0_6px_18px_rgba(140,21,29,0.28)] disabled:opacity-60 cursor-pointer transition-all"
                    >
                      <UserPlus className="w-4 h-4 text-[#F8DC7C]" />
                      <span>{isSubmitting ? 'Đang khởi tạo...' : 'Đăng ký tài khoản'}</span>
                    </button>
                  </form>
                )}

                {authTab === 'password' && (
                  <form onSubmit={handleChangePasswordSubmit} className="space-y-3.5">
                    <div>
                      <label className="block text-[13px] font-bold text-[#2C241F] mb-1">
                        Tên đăng nhập
                      </label>
                      <input
                        type="text"
                        value={cpUsername}
                        onChange={(e) => setCpUsername(e.target.value)}
                        placeholder="Nhập tên tài khoản cần đổi"
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#DDD2BE] bg-[#FCFBF8] focus:bg-white focus:border-[#9B1821]"
                      />
                    </div>

                    <div>
                      <label className="block text-[13px] font-bold text-[#2C241F] mb-1">
                        Mật khẩu hiện tại
                      </label>
                      <input
                        type="password"
                        value={cpCurrentPassword}
                        onChange={(e) => setCpCurrentPassword(e.target.value)}
                        placeholder="Nhập mật khẩu đang dùng"
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#DDD2BE] bg-[#FCFBF8] focus:bg-white focus:border-[#9B1821]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[13px] font-bold text-[#2C241F] mb-1">
                          Mật khẩu mới
                        </label>
                        <input
                          type="password"
                          value={cpNewPassword}
                          onChange={(e) => setCpNewPassword(e.target.value)}
                          placeholder="Tối thiểu 4 ký tự"
                          className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#DDD2BE] bg-[#FCFBF8] focus:bg-white focus:border-[#9B1821]"
                        />
                      </div>
                      <div>
                        <label className="block text-[13px] font-bold text-[#2C241F] mb-1">
                          Xác nhận mật khẩu
                        </label>
                        <input
                          type="password"
                          value={cpConfirmPassword}
                          onChange={(e) => setCpConfirmPassword(e.target.value)}
                          placeholder="Nhập lại mật khẩu mới"
                          className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#DDD2BE] bg-[#FCFBF8] focus:bg-white focus:border-[#9B1821]"
                        />
                      </div>
                    </div>

                    {authError && (
                      <div className="p-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]">
                        {authError}
                      </div>
                    )}

                    {authSuccess && (
                      <div className="p-2.5 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#065F46] flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>{authSuccess}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#9B1821] to-[#7D1017] hover:brightness-105 text-white text-sm font-bold shadow-[0_6px_18px_rgba(140,21,29,0.28)] disabled:opacity-60 cursor-pointer transition-all"
                    >
                      <KeyRound className="w-4 h-4 text-[#F8DC7C]" />
                      <span>{isSubmitting ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}</span>
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </motion.section>
  );
}
