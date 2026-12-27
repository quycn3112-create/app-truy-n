import React from 'react';
import { motion } from 'motion/react';
import {
  CalendarClock,
  FileText,
  Home,
  Mic,
  Radio,
  Settings,
  Sliders,
} from 'lucide-react';
import { NavSection, UserAccount } from '../types';
import { getInitials } from '../utils/authStore';

/**
 * Cờ Đảng Cộng sản Việt Nam (ảnh chuẩn chính thức) & Cờ Tổ quốc Việt Nam (Quốc kỳ chuẩn tỉ lệ 3:2).
 * Đặt đúng nghi thức: Cờ Đảng bên trái, Cờ Tổ quốc bên phải.
 */
const PARTY_FLAG_IMAGE = '/assets/aistudio/image_4f989016.png';

function CeremonialFlagsPair() {
  return (
    <div
      className="flex items-center gap-2 shrink-0 select-none"
      aria-label="Cờ Đảng Cộng sản Việt Nam và Cờ Tổ quốc Việt Nam"
      title="Cờ Đảng Cộng sản Việt Nam & Cờ Tổ quốc Việt Nam"
    >
      {/* 1. Cờ Đảng Cộng sản Việt Nam (đúng chuẩn hình ảnh chính thức) */}
      <div className="relative w-12 h-8 sm:w-[60px] sm:h-10 rounded-[4px] overflow-hidden shadow-[0_4px_14px_rgba(32,4,6,0.45)] ring-1 ring-[#FFE484]/90 shrink-0 bg-[#EA2027]">
        <img
          src={PARTY_FLAG_IMAGE}
          alt="Cờ Đảng Cộng sản Việt Nam"
          className="w-full h-full object-cover block"
          draggable={false}
        />
      </div>

      {/* 2. Cờ Tổ quốc Việt Nam (Quốc kỳ chuẩn tỉ lệ 3:2, sao vàng 5 cánh thẳng) */}
      <svg
        viewBox="0 0 900 600"
        className="w-12 h-8 sm:w-[60px] sm:h-10 rounded-[4px] shadow-[0_4px_14px_rgba(32,4,6,0.45)] ring-1 ring-[#FFE484]/90 shrink-0"
        role="img"
        aria-label="Cờ Tổ quốc Việt Nam"
      >
        {/* Nền đỏ tươi đồng sắc với Cờ Đảng */}
        <rect width="900" height="600" fill="#EA2027" />
        {/* Ngôi sao vàng 5 cánh chuẩn (R = 180 = 1/5 chiều dài, cạnh ngang thẳng tuyệt đối) */}
        <polygon
          points="450,120 490.41,244.38 621.19,244.38 515.39,321.25 555.80,445.62 450,368.75 344.20,445.62 384.61,321.25 278.81,244.38 409.59,244.38"
          fill="#FFFF00"
        />
      </svg>
    </div>
  );
}

interface AppHeaderBarProps {
  activeView: NavSection;
  onSelectView: (view: NavSection) => void;
  onGoPortal: () => void;
  currentUser: UserAccount | null;
  onOpenAccount: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  index: string;
  label: string;
  caption: string;
  icon: React.ComponentType<{ className?: string }>;
  activeGradient: string;
  activeShadow: string;
  idleSurface: string;
  iconBadge: string;
}> = [
  {
    id: 'tts',
    index: '01',
    label: 'Văn bản sang giọng',
    caption: 'Giọng đọc & Nhân bản',
    icon: Mic,
    activeGradient: 'bg-gradient-to-r from-[#C81E2B] to-[#991420]',
    activeShadow: 'shadow-[0_8px_20px_rgba(185,28,36,0.28)]',
    idleSurface: 'bg-[#FFF7F7] hover:bg-[#FFECEE] border-[#F4D5D8] text-[#6E121A]',
    iconBadge: 'bg-[#C81E2B] text-[#FFF4D6]',
  },
  {
    id: 'studio',
    index: '02',
    label: 'Phòng thu & Dựng tin',
    caption: 'Đa rãnh · FX phát thanh',
    icon: Sliders,
    activeGradient: 'bg-gradient-to-r from-[#D97706] to-[#B45309]',
    activeShadow: 'shadow-[0_8px_20px_rgba(180,83,9,0.28)]',
    idleSurface: 'bg-[#FFFBF0] hover:bg-[#FEF3D6] border-[#F3DFB2] text-[#7A4409]',
    iconBadge: 'bg-[#D97706] text-white',
  },
  {
    id: 'radio',
    index: '03',
    label: 'Phát tin & Radio',
    caption: 'Phát loa & Tiếp sóng',
    icon: Radio,
    activeGradient: 'bg-gradient-to-r from-[#0F766E] to-[#115E59]',
    activeShadow: 'shadow-[0_8px_20px_rgba(15,118,110,0.28)]',
    idleSurface: 'bg-[#F2FCF9] hover:bg-[#E1F7F1] border-[#BFEBE0] text-[#0D5952]',
    iconBadge: 'bg-[#0F766E] text-white',
  },
  {
    id: 'archive',
    index: '04',
    label: 'Quản lý bản tin',
    caption: 'Kho Word & Âm thanh',
    icon: FileText,
    activeGradient: 'bg-gradient-to-r from-[#1D4ED8] to-[#1E40AF]',
    activeShadow: 'shadow-[0_8px_20px_rgba(29,78,216,0.26)]',
    idleSurface: 'bg-[#F3F7FF] hover:bg-[#E5EEFF] border-[#CADDFC] text-[#1A3E8F]',
    iconBadge: 'bg-[#1D4ED8] text-white',
  },
  {
    id: 'schedule',
    index: '05',
    label: 'Lịch phát tin',
    caption: 'Lịch tuần & Nhắc giờ',
    icon: CalendarClock,
    activeGradient: 'bg-gradient-to-r from-[#EA580C] to-[#C2410C]',
    activeShadow: 'shadow-[0_8px_20px_rgba(194,65,12,0.26)]',
    idleSurface: 'bg-[#FFF7F2] hover:bg-[#FFECE1] border-[#F9D8C4] text-[#8F340B]',
    iconBadge: 'bg-[#EA580C] text-white',
  },
  {
    id: 'settings',
    index: '06',
    label: 'Cài đặt',
    caption: 'Hệ thống & Sao lưu',
    icon: Settings,
    activeGradient: 'bg-gradient-to-r from-[#475569] to-[#1E293B]',
    activeShadow: 'shadow-[0_8px_20px_rgba(30,41,59,0.28)]',
    idleSurface: 'bg-[#F8FAFC] hover:bg-[#EEF2F6] border-[#D5DEE8] text-[#334155]',
    iconBadge: 'bg-[#475569] text-white',
  },
];

export function AppHeaderBar({
  activeView,
  onSelectView,
  onGoPortal,
  currentUser,
  onOpenAccount,
}: AppHeaderBarProps) {
  return (
    <div className="sticky top-0 z-30 shrink-0 shadow-[0_6px_22px_rgba(68,14,18,0.14)]">
      {/* THANH TIÊU ĐỀ LỚN: CỜ ĐẢNG · CỜ TỔ QUỐC BÊN TRÁI + TÊN PHẦN MỀM LỚN CĂN GIỮA + TÀI KHOẢN BÊN PHẢI */}
      <header className="relative bg-gradient-to-r from-[#7F0E16] via-[#B41E28] to-[#7F0E16] text-[#FFFDF9] border-b-2 border-[#F0C65B] px-4 sm:px-8 py-4 sm:py-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,rgba(255,232,162,0.22)_0%,transparent_66%)]"
        />

        <div className="relative max-w-[1360px] mx-auto flex flex-col sm:flex-row items-center justify-center gap-3">
          {/* Cờ Đảng & Cờ Tổ quốc góc trái */}
          <div className="sm:absolute sm:left-0 sm:top-1/2 sm:-translate-y-1/2 flex items-center">
            <CeremonialFlagsPair />
          </div>

          {/* Tên phần mềm nổi bật, to rõ căn giữa */}
          <div className="text-center px-2 sm:px-40">
            <div className="text-[11px] sm:text-xs font-extrabold uppercase tracking-[0.26em] text-[#FDE68A] leading-none">
              PHẦN MỀM
            </div>
            <h1 className="mt-1.5 text-lg sm:text-2xl lg:text-[28px] font-black uppercase tracking-wide text-white leading-tight drop-shadow-[0_2px_10px_rgba(38,4,8,0.34)]">
              BIÊN TẬP TIN TRUYỀN THANH NỘI BỘ
            </h1>
          </div>

          {/* Góc phải: Tài khoản & Nút về màn hình đăng nhập */}
          <div className="sm:absolute sm:right-0 sm:top-1/2 sm:-translate-y-1/2 flex items-center gap-2 shrink-0">
            {currentUser && (
              <button
                type="button"
                onClick={onOpenAccount}
                className="inline-flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-xl bg-white/14 hover:bg-white/24 border border-[#F5D67B]/45 text-[#FFF8E7] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                <span
                  className="w-7 h-7 rounded-lg text-white text-[11px] font-extrabold flex items-center justify-center shrink-0 shadow-xs"
                  style={{ backgroundColor: currentUser.avatarColor }}
                >
                  {getInitials(currentUser.fullName)}
                </span>
                <span className="hidden lg:flex flex-col items-start text-left leading-tight max-w-[125px]">
                  <span className="text-xs font-bold text-white truncate w-full">{currentUser.fullName}</span>
                  <span className="text-[10px] text-[#FDE68A]/90 truncate w-full">{currentUser.unit}</span>
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onGoPortal}
              title="Quay về màn hình đăng nhập"
              aria-label="Quay về màn hình đăng nhập"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#FDF2D0] hover:bg-[#FCE49C] text-[#6E0D14] flex items-center justify-center shadow-xs cursor-pointer transition-colors shrink-0"
            >
              <Home className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* THANH 6 CHỨC NĂNG MÀU SẮC HÀI HÒA, MƯỢT MÀ */}
      <nav
        aria-label="Các chức năng phần mềm"
        className="bg-white/96 backdrop-blur-md border-b border-[#E5DEC9]"
      >
        <div className="max-w-[1360px] mx-auto px-3 sm:px-6 lg:px-8 py-2.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <motion.button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.985 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className={`group relative flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left cursor-pointer transition-all duration-200 ${
                  isActive
                    ? `${item.activeGradient} ${item.activeShadow} border-transparent text-white`
                    : `${item.idleSurface}`
                }`}
              >
                <span
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                    isActive ? 'bg-white/20 text-[#FFF4D6]' : `${item.iconBadge} shadow-xs`
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <span className="min-w-0 flex-1 leading-tight">
                  <span
                    className={`block text-[12px] font-extrabold truncate ${
                      isActive ? 'text-white' : ''
                    }`}
                  >
                    {item.index}. {item.label}
                  </span>
                  <span
                    className={`block text-[10px] truncate mt-0.5 ${
                      isActive ? 'text-white/85' : 'text-[#6B615A]'
                    }`}
                  >
                    {item.caption}
                  </span>
                </span>
              </motion.button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
