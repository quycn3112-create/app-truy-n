import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  BellRing,
  Calendar,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  List,
  Play,
  Plus,
  Power,
  Radio,
  Search,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BroadcastAudioItem,
  BroadcastScheduleItem,
  BulletinRecord,
  RadioStation,
  SCHEDULE_DAYS,
  ScheduleDayCode,
  ScheduleSourceType,
} from '../types';

interface BroadcastSchedulePanelProps {
  schedules: BroadcastScheduleItem[];
  onSchedulesChange: React.Dispatch<React.SetStateAction<BroadcastScheduleItem[]>>;
  bulletins: BulletinRecord[];
  broadcastQueue: BroadcastAudioItem[];
  radioStations: RadioStation[];
  onTriggerBroadcast: (item: BroadcastScheduleItem) => void;
  reminderEnabled: boolean;
  onReminderEnabledChange: (enabled: boolean) => void;
  reminderSound: boolean;
  onReminderSoundChange: (enabled: boolean) => void;
  onTestReminder: (sample?: BroadcastScheduleItem) => void;
}

const SMOOTH_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const JS_DAY_TO_CODE: Record<number, ScheduleDayCode> = {
  0: 'CN',
  1: 'T2',
  2: 'T3',
  3: 'T4',
  4: 'T5',
  5: 'T6',
  6: 'T7',
};

const DAY_CODE_TO_FULL_LABEL: Record<ScheduleDayCode, string> = {
  T2: 'Thứ 2',
  T3: 'Thứ 3',
  T4: 'Thứ 4',
  T5: 'Thứ 5',
  T6: 'Thứ 6',
  T7: 'Thứ 7',
  CN: 'Chủ nhật',
};

const ALL_DAYS: ScheduleDayCode[] = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const WEEKDAYS: ScheduleDayCode[] = ['T2', 'T3', 'T4', 'T5', 'T6'];
const WEEKEND: ScheduleDayCode[] = ['T7', 'CN'];

function toLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toMonthKey(year: number, monthIndex0: number): string {
  return `${year}-${String(monthIndex0 + 1).padStart(2, '0')}`;
}

function formatMonthKeyVi(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  if (!y || !m) return monthKey;
  return `Tháng ${m}/${y}`;
}

function formatDayMonth(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatViDateFromIso(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

/** Tính số tuần trong tháng (bắt đầu từ Thứ 2: Tuần 1, Tuần 2, Tuần 3, Tuần 4, Tuần 5...) */
function getWeekOfMonthMon(date: Date): number {
  const firstOfMonth = new Date(date.getFullYear(), date.getMonth(), 1);
  const firstMonOffset = (firstOfMonth.getDay() + 6) % 7; // Mon=0..Sun=6
  return Math.floor((firstMonOffset + date.getDate() - 1) / 7) + 1;
}

interface MonthWeekInfo {
  weekNumber: number;
  rangeLabel: string;
  firstInMonthIso: string;
  days: Array<{
    date: Date;
    iso: string;
    code: ScheduleDayCode;
    inCurrentMonth: boolean;
  }>;
}

function buildWeeksForMonth(year: number, monthIndex0: number): MonthWeekInfo[] {
  const firstOfMonth = new Date(year, monthIndex0, 1);
  const lastOfMonth = new Date(year, monthIndex0 + 1, 0);
  const startOffset = (firstOfMonth.getDay() + 6) % 7; // Mon=0..Sun=6
  const totalSpan = startOffset + lastOfMonth.getDate();
  const weekCount = Math.ceil(totalSpan / 7);
  const gridStart = new Date(year, monthIndex0, 1 - startOffset);

  const weeks: MonthWeekInfo[] = [];
  for (let w = 0; w < weekCount; w++) {
    const days: MonthWeekInfo['days'] = [];
    for (let dIdx = 0; dIdx < 7; dIdx++) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + w * 7 + dIdx);
      days.push({
        date: d,
        iso: toLocalIsoDate(d),
        code: JS_DAY_TO_CODE[d.getDay()],
        inCurrentMonth: d.getMonth() === monthIndex0,
      });
    }
    const inMonthDays = days.filter((x) => x.inCurrentMonth);
    const firstInMonth = inMonthDays[0]?.date || days[0].date;
    const lastInMonth = inMonthDays[inMonthDays.length - 1]?.date || days[6].date;
    weeks.push({
      weekNumber: w + 1,
      rangeLabel: `${formatDayMonth(firstInMonth)} – ${formatDayMonth(lastInMonth)}`,
      firstInMonthIso: toLocalIsoDate(firstInMonth),
      days,
    });
  }
  return weeks;
}

function formatDaysLabel(days: ScheduleDayCode[]): string {
  if (days.length === 7) return 'Cả tuần';
  if (days.length === 5 && WEEKDAYS.every((d) => days.includes(d))) return 'Thứ 2 – Thứ 6';
  if (days.length === 2 && WEEKEND.every((d) => days.includes(d))) return 'Thứ 7 & CN';
  return days.join(', ');
}

function formatDaysSummary(item: BroadcastScheduleItem): string {
  if (item.specificDate) {
    return `Ngày ${formatViDateFromIso(item.specificDate)}`;
  }
  if (item.targetMonth && item.targetWeekOfMonth) {
    return `Tuần ${item.targetWeekOfMonth} · ${formatMonthKeyVi(item.targetMonth)} (${formatDaysLabel(item.days)})`;
  }
  const days = item.days;
  if (days.length === 7) return 'Hàng ngày';
  if (days.length === 5 && WEEKDAYS.every((d) => days.includes(d))) return 'Thứ 2 – Thứ 6 (Hàng tuần)';
  if (days.length === 2 && WEEKEND.every((d) => days.includes(d))) return 'Thứ 7 & CN (Hàng tuần)';
  return `${days.join(', ')} (Hàng tuần)`;
}

function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = (hhmm || '00:00').split(':');
  const h = Number(hStr) || 0;
  const m = Number(mStr) || 0;
  return h * 60 + m;
}

function matchesDate(item: BroadcastScheduleItem, date: Date): boolean {
  const iso = toLocalIsoDate(date);
  if (item.specificDate) {
    return item.specificDate === iso;
  }
  const code = JS_DAY_TO_CODE[date.getDay()];
  if (item.targetMonth && item.targetWeekOfMonth) {
    const dateMonth = toMonthKey(date.getFullYear(), date.getMonth());
    return (
      dateMonth === item.targetMonth &&
      getWeekOfMonthMon(date) === item.targetWeekOfMonth &&
      item.days.includes(code)
    );
  }
  return item.days.includes(code);
}

function getNextOccurrence(item: BroadcastScheduleItem, now: Date): Date | null {
  if (!item.enabled) return null;
  const [hStr, mStr] = item.time.split(':');
  const targetH = Number(hStr) || 0;
  const targetM = Number(mStr) || 0;

  if (item.specificDate) {
    const [y, m, d] = item.specificDate.split('-').map(Number);
    if (!y || !m || !d) return null;
    const candidate = new Date(y, m - 1, d, targetH, targetM, 0, 0);
    return candidate.getTime() > now.getTime() ? candidate : null;
  }

  if (item.days.length === 0) return null;
  const maxOffset = item.targetMonth && item.targetWeekOfMonth ? 90 : 7;
  for (let offset = 0; offset <= maxOffset; offset++) {
    const candidate = new Date(now);
    candidate.setDate(now.getDate() + offset);
    candidate.setHours(targetH, targetM, 0, 0);
    if (candidate.getTime() > now.getTime() && matchesDate(item, candidate)) {
      return candidate;
    }
  }
  return null;
}

function formatCountdown(ms: number): string {
  if (ms <= 0) return 'Đang đến giờ phát';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const hhmmss = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return days > 0 ? `${days} ngày ${hhmmss}` : hhmmss;
}

export const BroadcastSchedulePanel: React.FC<BroadcastSchedulePanelProps> = ({
  schedules,
  onSchedulesChange,
  bulletins,
  broadcastQueue,
  radioStations,
  onTriggerBroadcast,
  reminderEnabled,
  onReminderEnabledChange,
  reminderSound,
  onReminderSoundChange,
  onTestReminder,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());
  // Mặc định hiển thị Lịch phát tin theo từng tuần trong tháng
  const [viewMode, setViewMode] = useState<'month_weeks' | 'month' | 'list'>('month_weeks');
  const [calendarYear, setCalendarYear] = useState<number>(() => new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState<number>(() => new Date().getMonth());
  const [selectedWeek, setSelectedWeek] = useState<number>(() => getWeekOfMonthMon(new Date()));
  const [selectedIsoDate, setSelectedIsoDate] = useState<string>(() => toLocalIsoDate(new Date()));

  const [dayFilter, setDayFilter] = useState<'ALL' | ScheduleDayCode>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [browserNotifState, setBrowserNotifState] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  // Form states
  const [formTitle, setFormTitle] = useState('');
  const [formTime, setFormTime] = useState('06:00');
  const [formRepeatMode, setFormRepeatMode] = useState<'month_week' | 'weekly' | 'date'>('month_week');
  const [formTargetMonth, setFormTargetMonth] = useState<string>(() =>
    toMonthKey(new Date().getFullYear(), new Date().getMonth())
  );
  const [formTargetWeek, setFormTargetWeek] = useState<number>(() => getWeekOfMonthMon(new Date()));
  const [formSpecificDate, setFormSpecificDate] = useState<string>(() => toLocalIsoDate(new Date()));
  const [formDays, setFormDays] = useState<ScheduleDayCode[]>(ALL_DAYS);
  const [formRemindBefore, setFormRemindBefore] = useState<number>(5);
  const [formSourceType, setFormSourceType] = useState<ScheduleSourceType>('audio');
  const [formSourceId, setFormSourceId] = useState('');
  const [formCustomAudioUrl, setFormCustomAudioUrl] = useState('');
  const [formCustomAudioName, setFormCustomAudioName] = useState('');
  const [formDurationMin, setFormDurationMin] = useState(15);
  const [formNote, setFormNote] = useState('');
  const [formError, setFormError] = useState('');

  // Thêm nhanh nội dung cho tuần đang chọn: Thứ mấy · Mấy giờ · Phát nội dung gì
  const [quickDayCode, setQuickDayCode] = useState<ScheduleDayCode | 'ALL_WEEK'>(() => JS_DAY_TO_CODE[new Date().getDay()]);
  const [quickTime, setQuickTime] = useState('06:30');
  const [quickContent, setQuickContent] = useState('');
  const [quickError, setQuickError] = useState('');

  // Thêm nội dung trực tiếp trên từng dòng Thứ trong tuần
  const [inlineAddIso, setInlineAddIso] = useState<string | null>(null);
  const [inlineAddTime, setInlineAddTime] = useState('06:30');
  const [inlineAddContent, setInlineAddContent] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const todayIso = toLocalIsoDate(now);
  const todayCode = JS_DAY_TO_CODE[now.getDay()];
  const currentMonthKey = toMonthKey(calendarYear, calendarMonth);
  const todayMonthKey = toMonthKey(now.getFullYear(), now.getMonth());
  const todayWeekOfMonth = getWeekOfMonthMon(now);

  const nextScheduleInfo = useMemo(() => {
    let best: { item: BroadcastScheduleItem; at: Date } | null = null;
    for (const item of schedules) {
      const nextDate = getNextOccurrence(item, now);
      if (nextDate && (!best || nextDate.getTime() < best.at.getTime())) {
        best = { item, at: nextDate };
      }
    }
    return best;
  }, [schedules, now]);

  // Danh sách các tuần trong tháng đang xem (Tuần 1, Tuần 2, Tuần 3, Tuần 4, Tuần 5...)
  const monthWeeksWithSchedules = useMemo(() => {
    const baseWeeks = buildWeeksForMonth(calendarYear, calendarMonth);
    return baseWeeks.map((week) => {
      let activeSlotsCount = 0;
      const daysWithItems = week.days.map((d) => {
        const items = schedules
          .filter((s) => matchesDate(s, d.date))
          .sort((a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time));
        if (d.inCurrentMonth) {
          activeSlotsCount += items.filter((i) => i.enabled).length;
        }
        return { ...d, items };
      });
      return {
        ...week,
        days: daysWithItems,
        activeSlotsCount,
      };
    });
  }, [calendarYear, calendarMonth, schedules]);

  // Các tuần cho tháng được chọn trong form tạo lịch
  const formMonthWeeks = useMemo(() => {
    const [yStr, mStr] = formTargetMonth.split('-');
    const y = Number(yStr) || calendarYear;
    const mIdx = (Number(mStr) || calendarMonth + 1) - 1;
    return buildWeeksForMonth(y, mIdx);
  }, [formTargetMonth, calendarYear, calendarMonth]);

  const activeWeekObj = useMemo(() => {
    return (
      monthWeeksWithSchedules.find((w) => w.weekNumber === selectedWeek) ||
      monthWeeksWithSchedules[0]
    );
  }, [monthWeeksWithSchedules, selectedWeek]);

  // Đảm bảo selectedWeek và quickDayCode luôn hợp lệ khi chuyển tuần / chuyển tháng
  useEffect(() => {
    if (selectedWeek > monthWeeksWithSchedules.length) {
      setSelectedWeek(monthWeeksWithSchedules.length || 1);
    }
  }, [monthWeeksWithSchedules.length, selectedWeek]);

  useEffect(() => {
    if (!activeWeekObj || quickDayCode === 'ALL_WEEK') return;
    const hasDay = activeWeekObj.days.some((d) => d.code === quickDayCode && d.inCurrentMonth);
    if (!hasDay) {
      const firstValid = activeWeekObj.days.find((d) => d.inCurrentMonth);
      if (firstValid) setQuickDayCode(firstValid.code);
    }
  }, [activeWeekObj, quickDayCode]);

  const handleQuickAddContent = () => {
    const content = quickContent.trim();
    if (!content) {
      setQuickError('Vui lòng nhập nội dung cần phát.');
      return;
    }
    if (!activeWeekObj) return;

    if (quickDayCode === 'ALL_WEEK') {
      const created: BroadcastScheduleItem = {
        id: `sched-${Date.now()}`,
        title: content,
        time: quickTime || '06:30',
        days: ALL_DAYS,
        targetMonth: currentMonthKey,
        targetWeekOfMonth: activeWeekObj.weekNumber,
        remindBeforeMin: 5,
        sourceType: 'bulletin',
        sourceLabel: content,
        durationMin: 15,
        note: '',
        enabled: true,
      };
      onSchedulesChange((prev) => [...prev, created]);
    } else {
      const matchedDay = activeWeekObj.days.find(
        (d) => d.code === quickDayCode && d.inCurrentMonth
      );
      const created: BroadcastScheduleItem = {
        id: `sched-${Date.now()}`,
        title: content,
        time: quickTime || '06:30',
        days: matchedDay ? [] : [quickDayCode],
        specificDate: matchedDay ? matchedDay.iso : undefined,
        targetMonth: matchedDay ? undefined : currentMonthKey,
        targetWeekOfMonth: matchedDay ? undefined : activeWeekObj.weekNumber,
        remindBeforeMin: 5,
        sourceType: 'bulletin',
        sourceLabel: content,
        durationMin: 15,
        note: '',
        enabled: true,
      };
      onSchedulesChange((prev) => [...prev, created]);
    }

    setQuickContent('');
    setQuickError('');
  };

  const handleSaveInlineDayContent = (isoDate: string) => {
    const content = inlineAddContent.trim();
    if (!content) return;
    const created: BroadcastScheduleItem = {
      id: `sched-${Date.now()}`,
      title: content,
      time: inlineAddTime || '06:30',
      days: [],
      specificDate: isoDate,
      remindBeforeMin: 5,
      sourceType: 'bulletin',
      sourceLabel: content,
      durationMin: 15,
      note: '',
      enabled: true,
    };
    onSchedulesChange((prev) => [...prev, created]);
    setInlineAddIso(null);
    setInlineAddContent('');
  };

  // Lưới lịch tổng theo tháng (bắt đầu từ Thứ 2)
  const monthGridDays = useMemo(() => {
    return monthWeeksWithSchedules.flatMap((w) => w.days);
  }, [monthWeeksWithSchedules]);

  const selectedDateSchedules = useMemo(() => {
    const [y, m, d] = selectedIsoDate.split('-').map(Number);
    if (!y || !m || !d) return [];
    const targetDate = new Date(y, m - 1, d);
    return schedules
      .filter((s) => matchesDate(s, targetDate))
      .sort((a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time));
  }, [selectedIsoDate, schedules]);

  const sortedFilteredSchedules = useMemo(() => {
    return [...schedules]
      .filter((s) => {
        const matchDay = dayFilter === 'ALL' || (!s.specificDate && s.days.includes(dayFilter));
        const q = searchQuery.trim().toLowerCase();
        const matchSearch =
          !q ||
          s.title.toLowerCase().includes(q) ||
          s.sourceLabel.toLowerCase().includes(q) ||
          s.note.toLowerCase().includes(q) ||
          (s.specificDate || '').includes(q) ||
          (s.targetMonth || '').includes(q);
        return matchDay && matchSearch;
      })
      .sort((a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time));
  }, [schedules, dayFilter, searchQuery]);

  const activeCount = schedules.filter((s) => s.enabled).length;
  const todayCount = schedules.filter((s) => s.enabled && matchesDate(s, now)).length;

  const resetForm = (opts?: { presetDate?: string; presetMonth?: string; presetWeek?: number }) => {
    setEditingId(null);
    setFormTitle('');
    setFormTime('06:00');
    if (opts?.presetDate) {
      setFormRepeatMode('date');
      setFormSpecificDate(opts.presetDate);
    } else if (opts?.presetWeek) {
      setFormRepeatMode('month_week');
      setFormTargetMonth(opts.presetMonth || currentMonthKey);
      setFormTargetWeek(opts.presetWeek);
    } else {
      setFormRepeatMode('month_week');
      setFormTargetMonth(currentMonthKey);
      setFormTargetWeek(selectedWeek);
    }
    setFormDays(ALL_DAYS);
    setFormRemindBefore(5);
    setFormSourceType(broadcastQueue.length > 0 ? 'audio' : bulletins.length > 0 ? 'bulletin' : 'radio');
    setFormSourceId('');
    setFormCustomAudioUrl('');
    setFormCustomAudioName('');
    setFormDurationMin(15);
    setFormNote('');
    setFormError('');
  };

  const openCreateForm = (opts?: { presetDate?: string; presetMonth?: string; presetWeek?: number }) => {
    resetForm(opts);
    setShowForm(true);
  };

  const openEditForm = (item: BroadcastScheduleItem) => {
    setEditingId(item.id);
    setFormTitle(item.title);
    setFormTime(item.time);
    if (item.specificDate) {
      setFormRepeatMode('date');
      setFormSpecificDate(item.specificDate);
    } else if (item.targetMonth && item.targetWeekOfMonth) {
      setFormRepeatMode('month_week');
      setFormTargetMonth(item.targetMonth);
      setFormTargetWeek(item.targetWeekOfMonth);
    } else {
      setFormRepeatMode('weekly');
      setFormTargetMonth(currentMonthKey);
      setFormTargetWeek(1);
    }
    setFormDays(item.days.length > 0 ? [...item.days] : ALL_DAYS);
    setFormRemindBefore(item.remindBeforeMin ?? 5);
    setFormSourceType(item.sourceType);
    setFormSourceId(item.sourceId || '');
    setFormCustomAudioUrl(item.audioUrl || '');
    setFormCustomAudioName(item.audioUrl ? item.sourceLabel : '');
    setFormDurationMin(item.durationMin);
    setFormNote(item.note);
    setFormError('');
    setShowForm(true);
  };

  const toggleDayInForm = (code: ScheduleDayCode) => {
    setFormDays((prev) =>
      prev.includes(code) ? prev.filter((d) => d !== code) : [...prev, code]
    );
  };

  const handleRequestBrowserNotif = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setBrowserNotifState(perm);
    } catch {
      // ignore
    }
  };

  const handleSaveSchedule = () => {
    if (!formTitle.trim()) {
      setFormError('Vui lòng nhập tên khung giờ phát sóng.');
      return;
    }
    if ((formRepeatMode === 'weekly' || formRepeatMode === 'month_week') && formDays.length === 0) {
      setFormError('Vui lòng chọn ít nhất một thứ phát trong tuần.');
      return;
    }
    if (formRepeatMode === 'date' && !formSpecificDate) {
      setFormError('Vui lòng chọn ngày cụ thể trong tháng.');
      return;
    }

    let sourceLabel = '';
    let audioUrl: string | undefined;
    let radioStreamUrl: string | undefined;

    if (formSourceType === 'bulletin') {
      const matched = bulletins.find((b) => b.id === formSourceId);
      sourceLabel = matched ? `Văn bản: ${matched.title}` : 'Bản tin tổng hợp trong ngày';
    } else if (formSourceType === 'radio') {
      const matched = radioStations.find((r) => r.id === formSourceId) || radioStations[0];
      sourceLabel = matched ? matched.name : 'Kênh Radio trực tuyến';
      radioStreamUrl = matched?.streamUrl;
    } else {
      if (formCustomAudioUrl) {
        sourceLabel = formCustomAudioName || 'Tệp âm thanh tải lên';
        audioUrl = formCustomAudioUrl;
      } else {
        const matched = broadcastQueue.find((q) => q.id === formSourceId);
        sourceLabel = matched ? matched.title : 'Chương trình đã dựng tại Phòng thu';
        audioUrl = matched?.audioUrl;
      }
    }

    const orderedDays = ALL_DAYS.filter((d) => formDays.includes(d));
    const specificDateVal = formRepeatMode === 'date' ? formSpecificDate : undefined;
    const targetMonthVal = formRepeatMode === 'month_week' ? formTargetMonth : undefined;
    const targetWeekVal = formRepeatMode === 'month_week' ? formTargetWeek : undefined;

    if (editingId) {
      onSchedulesChange((prev) =>
        prev.map((s) =>
          s.id === editingId
            ? {
                ...s,
                title: formTitle.trim(),
                time: formTime,
                days: specificDateVal ? [] : orderedDays,
                specificDate: specificDateVal,
                targetMonth: targetMonthVal,
                targetWeekOfMonth: targetWeekVal,
                remindBeforeMin: formRemindBefore,
                sourceType: formSourceType,
                sourceId: formSourceId || undefined,
                sourceLabel,
                audioUrl,
                radioStreamUrl,
                durationMin: Math.max(1, formDurationMin),
                note: formNote.trim(),
              }
            : s
        )
      );
    } else {
      const created: BroadcastScheduleItem = {
        id: `sched-${Date.now()}`,
        title: formTitle.trim(),
        time: formTime,
        days: specificDateVal ? [] : orderedDays,
        specificDate: specificDateVal,
        targetMonth: targetMonthVal,
        targetWeekOfMonth: targetWeekVal,
        remindBeforeMin: formRemindBefore,
        sourceType: formSourceType,
        sourceId: formSourceId || undefined,
        sourceLabel,
        audioUrl,
        radioStreamUrl,
        durationMin: Math.max(1, formDurationMin),
        note: formNote.trim(),
        enabled: true,
      };
      onSchedulesChange((prev) => [...prev, created]);
      if (specificDateVal) {
        setSelectedIsoDate(specificDateVal);
        const [y, m, d] = specificDateVal.split('-').map(Number);
        if (y && m && d) {
          const parsed = new Date(y, m - 1, d);
          setCalendarYear(y);
          setCalendarMonth(m - 1);
          setSelectedWeek(getWeekOfMonthMon(parsed));
        }
      } else if (targetMonthVal && targetWeekVal) {
        const [yStr, mStr] = targetMonthVal.split('-');
        const y = Number(yStr);
        const mIdx = Number(mStr) - 1;
        if (y && mIdx >= 0 && mIdx <= 11) {
          setCalendarYear(y);
          setCalendarMonth(mIdx);
          setSelectedWeek(targetWeekVal);
        }
      }
    }

    setShowForm(false);
    resetForm();
  };

  const handleDuplicate = (item: BroadcastScheduleItem) => {
    const copy: BroadcastScheduleItem = {
      ...item,
      id: `sched-${Date.now()}`,
      title: `${item.title} (Bản sao)`,
      lastTriggeredDate: undefined,
    };
    onSchedulesChange((prev) => [...prev, copy]);
  };

  const shiftMonth = (delta: number) => {
    const d = new Date(calendarYear, calendarMonth + delta, 1);
    const nextKey = toMonthKey(d.getFullYear(), d.getMonth());
    setCalendarYear(d.getFullYear());
    setCalendarMonth(d.getMonth());
    setSelectedWeek(nextKey === todayMonthKey ? todayWeekOfMonth : 1);
    setInlineAddIso(null);
  };

  const jumpToToday = () => {
    const d = new Date();
    setCalendarYear(d.getFullYear());
    setCalendarMonth(d.getMonth());
    setSelectedIsoDate(toLocalIsoDate(d));
    setSelectedWeek(getWeekOfMonthMon(d));
    setInlineAddIso(null);
  };

  const sourceTypeLabel = (t: ScheduleSourceType) => {
    if (t === 'radio') return 'Tiếp sóng Radio';
    if (t === 'bulletin') return 'Văn bản quản lý';
    return 'File Phòng thu / Âm thanh';
  };

  const formattedClock = now.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const formattedDate = now.toLocaleDateString('vi-VN', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  return (
    <div className="space-y-5">
      {/* Đồng hồ điều hành + Khung phát kế tiếp + Chế độ thông báo nhắc phát tin */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-5 rounded-2xl bg-gradient-to-b from-[#241B19] to-[#1A1413] border border-[#DFB350]/40 p-5 text-[#FFFDF8] flex flex-col justify-between gap-3 shadow-sm">
          <div className="flex items-center justify-between gap-2 text-xs text-[#E8DDD4]">
            <span className="font-semibold text-[#F5D67B]">Đồng hồ điều hành phát sóng</span>
            <span className="capitalize">{formattedDate}</span>
          </div>
          <div className="text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-tight text-[#F5D67B]">
            {formattedClock}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/12 text-xs">
            <span className="text-[#E8DDD4]">
              Tuần {todayWeekOfMonth} · Hôm nay ({todayCode}):{' '}
              <strong className="text-white tabular-nums">{todayCount}</strong> lịch · Đang bật:{' '}
              <strong className="text-white tabular-nums">{activeCount}/{schedules.length}</strong>
            </span>
            <button
              type="button"
              onClick={() => onTestReminder(nextScheduleInfo?.item)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F5D67B] hover:bg-[#F9E29A] text-[#241B19] text-[11px] font-bold cursor-pointer transition-colors"
            >
              <BellRing className="w-3.5 h-3.5" />
              <span>Thử chuông nhắc</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-[#E6E1D8] rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-[11px] font-bold text-[#A61B24]">Khung giờ phát sóng tiếp theo</div>
              {nextScheduleInfo ? (
                <>
                  <h2 className="text-lg font-bold text-[#1F1A17] truncate">
                    {nextScheduleInfo.item.time} — {nextScheduleInfo.item.title}
                  </h2>
                  <div className="text-xs text-[#6B615A]">
                    {sourceTypeLabel(nextScheduleInfo.item.sourceType)} · {nextScheduleInfo.item.sourceLabel} ·{' '}
                    <span className="tabular-nums font-semibold text-[#1F1A17]">
                      {nextScheduleInfo.item.durationMin} phút
                    </span>
                    {nextScheduleInfo.item.remindBeforeMin ? (
                      <span className="ml-1.5 text-[#147D63] font-semibold">
                        · Nhắc trước {nextScheduleInfo.item.remindBeforeMin} phút
                      </span>
                    ) : null}
                  </div>
                </>
              ) : (
                <div className="text-sm font-medium text-[#6B615A]">Chưa có khung giờ phát nào đang bật.</div>
              )}
            </div>

            {nextScheduleInfo && (
              <div className="text-right shrink-0 px-3.5 py-2 rounded-xl bg-[#FBF6E8] border border-[#E8D5A3]">
                <div className="text-[10px] font-semibold text-[#8A5A12]">Đếm ngược</div>
                <div className="text-xl font-bold font-mono tabular-nums text-[#A61B24]">
                  {formatCountdown(nextScheduleInfo.at.getTime() - now.getTime())}
                </div>
              </div>
            )}
          </div>

          {/* Chế độ thông báo nhắc phát tin */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3.5 border-t border-[#EFECE6]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onReminderEnabledChange(!reminderEnabled)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  reminderEnabled
                    ? 'bg-[#147D63] text-white'
                    : 'bg-[#F2EFE8] text-[#5C534D] border border-[#DFD8CC]'
                }`}
              >
                <Bell className="w-3.5 h-3.5" />
                <span>{reminderEnabled ? 'Nhắc phát tin: Đang bật' : 'Nhắc phát tin: Đang tắt'}</span>
              </button>

              <button
                type="button"
                onClick={() => onReminderSoundChange(!reminderSound)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors border ${
                  reminderSound
                    ? 'bg-[#FBF6E8] border-[#DFB350] text-[#7A4B0E]'
                    : 'bg-white border-[#DFD8CC] text-[#6B615A]'
                }`}
              >
                {reminderSound ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span>{reminderSound ? 'Chuông báo: Bật' : 'Chuông báo: Tắt'}</span>
              </button>

              {browserNotifState !== 'unsupported' && browserNotifState !== 'granted' && (
                <button
                  type="button"
                  onClick={handleRequestBrowserNotif}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#F3F7FD] border border-[#C6D5EE] text-[#244C8F] hover:bg-[#E7EFFB] cursor-pointer transition-colors"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>Bật thông báo màn hình</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {nextScheduleInfo && (
                <button
                  type="button"
                  onClick={() => onTriggerBroadcast(nextScheduleInfo.item)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DFD8CC] bg-white text-[#A61B24] hover:bg-[#FDF7F7] hover:border-[#A61B24]/40 text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Phát ngay</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => openCreateForm()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
              >
                <Plus className="w-4 h-4 text-[#F5D67B]" />
                <span>Thêm lịch phát</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Biểu mẫu tạo / chỉnh sửa lịch phát (hỗ trợ Theo tuần trong tháng / Lặp hàng tuần / Ngày cụ thể) */}
      <AnimatePresence>
        {showForm && (
          <motion.section
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: SMOOTH_EASE }}
            className="bg-white border border-[#DFB350] rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm"
          >
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#EFECE6]">
              <h3 className="text-sm font-bold text-[#1F1A17] flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#A61B24]" />
                <span>{editingId ? 'Chỉnh sửa khung giờ phát tin' : 'Tạo khung giờ phát tin mới'}</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  resetForm();
                }}
                className="text-xs font-semibold text-[#6B615A] hover:text-[#1F1A17] cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
              <div className="md:col-span-5">
                <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">
                  Tên chương trình / khung phát
                </label>
                <input
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="VD: Bản tin thời sự sáng..."
                  className="w-full px-3.5 py-2 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">Giờ phát (24h)</label>
                <input
                  type="time"
                  value={formTime}
                  onChange={(e) => setFormTime(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">Thời lượng (phút)</label>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={formDurationMin}
                  onChange={(e) => setFormDurationMin(Number(e.target.value) || 1)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                />
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">Thông báo nhắc trước</label>
                <select
                  value={formRemindBefore}
                  onChange={(e) => setFormRemindBefore(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                >
                  <option value={0}>Đúng giờ phát sóng</option>
                  <option value={5}>Nhắc trước 5 phút</option>
                  <option value={10}>Nhắc trước 10 phút</option>
                  <option value={15}>Nhắc trước 15 phút</option>
                </select>
              </div>

              {/* Chọn kiểu lịch: Theo tuần trong tháng / Lặp hàng tuần / Ngày cụ thể */}
              <div className="md:col-span-12 rounded-xl bg-[#F8F6F1] border border-[#E6E1D8] p-4 space-y-3">
                <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#EFECE6] rounded-xl">
                  <button
                    type="button"
                    onClick={() => setFormRepeatMode('month_week')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      formRepeatMode === 'month_week'
                        ? 'bg-[#A61B24] text-white shadow-sm'
                        : 'text-[#5C534D] hover:text-[#1F1A17]'
                    }`}
                  >
                    Theo tuần trong tháng
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormRepeatMode('weekly')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      formRepeatMode === 'weekly'
                        ? 'bg-[#147D63] text-white shadow-sm'
                        : 'text-[#5C534D] hover:text-[#1F1A17]'
                    }`}
                  >
                    Lặp cố định mọi tuần
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormRepeatMode('date')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      formRepeatMode === 'date'
                        ? 'bg-[#244C8F] text-white shadow-sm'
                        : 'text-[#5C534D] hover:text-[#1F1A17]'
                    }`}
                  >
                    Ngày cụ thể
                  </button>
                </div>

                {formRepeatMode === 'month_week' && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-4">
                      <label className="block text-xs font-semibold text-[#5C534D] mb-1">Tháng phát sóng</label>
                      <input
                        type="month"
                        value={formTargetMonth}
                        onChange={(e) => {
                          setFormTargetMonth(e.target.value);
                          setFormTargetWeek(1);
                        }}
                        className="w-full px-3 py-1.5 text-sm font-mono border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                      />
                    </div>
                    <div className="sm:col-span-8">
                      <label className="block text-xs font-semibold text-[#5C534D] mb-1">Chọn tuần trong tháng</label>
                      <div className="flex flex-wrap gap-1.5">
                        {formMonthWeeks.map((wk) => {
                          const active = formTargetWeek === wk.weekNumber;
                          return (
                            <button
                              key={wk.weekNumber}
                              type="button"
                              onClick={() => setFormTargetWeek(wk.weekNumber)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors tabular-nums ${
                                active
                                  ? 'bg-[#A61B24] border-[#A61B24] text-white'
                                  : 'bg-white border-[#DFD8CC] text-[#4A423D] hover:border-[#A61B24]'
                              }`}
                            >
                              Tuần {wk.weekNumber} ({wk.rangeLabel})
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {formRepeatMode !== 'date' ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-[#6B615A] font-medium">Chọn thứ trong tuần:</span>
                      <button
                        type="button"
                        onClick={() => setFormDays(ALL_DAYS)}
                        className="text-[#A61B24] hover:underline font-semibold cursor-pointer"
                      >
                        Cả tuần
                      </button>
                      <span className="text-[#D2C9BC]">·</span>
                      <button
                        type="button"
                        onClick={() => setFormDays(WEEKDAYS)}
                        className="text-[#A61B24] hover:underline font-semibold cursor-pointer"
                      >
                        Thứ 2 – Thứ 6
                      </button>
                      <span className="text-[#D2C9BC]">·</span>
                      <button
                        type="button"
                        onClick={() => setFormDays(WEEKEND)}
                        className="text-[#A61B24] hover:underline font-semibold cursor-pointer"
                      >
                        Cuối tuần
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {SCHEDULE_DAYS.map((d) => {
                        const selected = formDays.includes(d.code);
                        return (
                          <button
                            key={d.code}
                            type="button"
                            onClick={() => toggleDayInForm(d.code)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                              selected
                                ? 'bg-[#A61B24] border-[#A61B24] text-white'
                                : 'bg-white border-[#DFD8CC] text-[#5C534D] hover:border-[#A61B24]'
                            }`}
                          >
                            {d.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="text-xs font-semibold text-[#244C8F]">Chọn ngày phát trong tháng:</label>
                    <input
                      type="date"
                      value={formSpecificDate}
                      onChange={(e) => setFormSpecificDate(e.target.value)}
                      className="px-3 py-1.5 text-sm font-mono border border-[#C6D5EE] rounded-xl bg-white text-[#1F1A17]"
                    />
                  </div>
                )}
              </div>

              {/* Nguồn phát */}
              <div className="md:col-span-4">
                <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">Nguồn nội dung phát</label>
                <select
                  value={formSourceType}
                  onChange={(e) => {
                    setFormSourceType(e.target.value as ScheduleSourceType);
                    setFormSourceId('');
                  }}
                  className="w-full px-3.5 py-2 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                >
                  <option value="audio">File Phòng thu / Giọng đọc Mục 1</option>
                  <option value="bulletin">Văn bản từ Quản lý văn bản</option>
                  <option value="radio">Tiếp sóng kênh Radio trực tuyến</option>
                </select>
              </div>

              <div className="md:col-span-8">
                <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">
                  {formSourceType === 'radio'
                    ? 'Chọn kênh Radio tiếp sóng'
                    : formSourceType === 'bulletin'
                    ? 'Chọn văn bản đã lưu'
                    : 'Chọn file đã làm hoặc tải file MP3/WAV'}
                </label>

                {formSourceType === 'radio' ? (
                  <select
                    value={formSourceId}
                    onChange={(e) => setFormSourceId(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                  >
                    {radioStations.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                ) : formSourceType === 'bulletin' ? (
                  <select
                    value={formSourceId}
                    onChange={(e) => setFormSourceId(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                  >
                    <option value="">-- Bản tin tổng hợp mới nhất --</option>
                    {bulletins.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title}
                        {b.attachmentName || b.wordFileName ? ` (${b.attachmentName || b.wordFileName})` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={formSourceId}
                      onChange={(e) => {
                        setFormSourceId(e.target.value);
                        setFormCustomAudioUrl('');
                        setFormCustomAudioName('');
                      }}
                      className="flex-1 min-w-[200px] px-3.5 py-2 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                    >
                      <option value="">-- Chương trình mới nhất từ Phòng thu --</option>
                      {broadcastQueue.map((q) => (
                        <option key={q.id} value={q.id}>
                          {q.title} ({q.sourceLabel})
                        </option>
                      ))}
                    </select>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          setFormCustomAudioUrl(URL.createObjectURL(f));
                          setFormCustomAudioName(f.name);
                          setFormSourceId('');
                        }
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DFD8CC] bg-white text-[#1F1A17] hover:bg-[#F8F6F1] text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#A61B24]" />
                      <span>{formCustomAudioName || 'Chọn file MP3/WAV'}</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="md:col-span-12">
                <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">Ghi chú phát sóng</label>
                <input
                  type="text"
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  placeholder="VD: Kiểm tra âm lượng loa trước 2 phút..."
                  className="w-full px-3.5 py-2 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                />
              </div>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#F3C4C0] text-xs font-medium text-[#B42318]">
                {formError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#EFECE6]">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  resetForm();
                }}
                className="px-4 py-2 rounded-xl border border-[#DFD8CC] bg-white text-[#5C534D] text-xs font-semibold hover:bg-[#F8F6F1] cursor-pointer transition-colors"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleSaveSchedule}
                className="px-5 py-2 rounded-xl bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                {editingId ? 'Lưu thay đổi' : 'Lưu vào lịch phát sóng'}
              </button>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Khối hiển thị Lịch phát tin: Mặc định là Từng tuần trong tháng */}
      <section className="bg-white border border-[#E6E1D8] rounded-2xl shadow-sm p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F2EFE8] rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('month_weeks')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                viewMode === 'month_weeks'
                  ? 'bg-[#A61B24] text-white shadow-sm'
                  : 'text-[#5C534D] hover:text-[#1F1A17]'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>Từng tuần trong tháng</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                viewMode === 'month'
                  ? 'bg-[#A61B24] text-white shadow-sm'
                  : 'text-[#5C534D] hover:text-[#1F1A17]'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Lịch tổng tháng</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                viewMode === 'list'
                  ? 'bg-[#A61B24] text-white shadow-sm'
                  : 'text-[#5C534D] hover:text-[#1F1A17]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Danh sách ({schedules.length})</span>
            </button>
          </div>

          {(viewMode === 'month_weeks' || viewMode === 'month') && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="p-2 rounded-lg border border-[#DFD8CC] bg-white hover:bg-[#F8F6F1] text-[#1F1A17] cursor-pointer transition-colors"
                aria-label="Tháng trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-sm font-bold text-[#1F1A17] min-w-[140px] text-center tabular-nums">
                Tháng {String(calendarMonth + 1).padStart(2, '0')} / {calendarYear}
              </div>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="p-2 rounded-lg border border-[#DFD8CC] bg-white hover:bg-[#F8F6F1] text-[#1F1A17] cursor-pointer transition-colors"
                aria-label="Tháng sau"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={jumpToToday}
                className="px-3 py-1.5 rounded-lg bg-[#FBF6E8] border border-[#E8D5A3] text-[#7A4B0E] text-xs font-semibold hover:bg-[#F5EBD0] cursor-pointer transition-colors whitespace-nowrap"
              >
                Tuần hiện tại
              </button>
            </div>
          )}
        </div>

        <AnimatePresence mode="wait">
          {/* CHẾ ĐỘ CHÍNH: LỊCH PHÁT TIN THEO TỪNG TUẦN TRONG THÁNG */}
          {viewMode === 'month_weeks' && (
            <motion.div
              key="view-month-weeks"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: SMOOTH_EASE }}
              className="space-y-4"
            >
              {/* Thanh chọn Tuần 1 / Tuần 2 / Tuần 3 / Tuần 4 / Tuần 5 — ấn tuần nào hiện đúng tuần đó */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                {monthWeeksWithSchedules.map((wk) => {
                  const isCurrentWeek =
                    currentMonthKey === todayMonthKey && wk.weekNumber === todayWeekOfMonth;
                  const active = activeWeekObj?.weekNumber === wk.weekNumber;
                  return (
                    <button
                      key={wk.weekNumber}
                      type="button"
                      onClick={() => {
                        setSelectedWeek(wk.weekNumber);
                        setInlineAddIso(null);
                      }}
                      className={`px-3.5 py-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                        active
                          ? 'bg-[#A61B24] border-[#A61B24] text-white shadow-sm'
                          : isCurrentWeek
                          ? 'bg-[#FBF6E8] border-[#DFB350] text-[#7A4B0E] hover:bg-[#F7EED3]'
                          : 'bg-[#FAF8F4] border-[#E6E1D8] text-[#1F1A17] hover:border-[#C9BFB0] hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-bold tabular-nums">
                          Tuần {wk.weekNumber}
                        </span>
                        <span
                          className={`text-[11px] font-semibold tabular-nums ${
                            active ? 'text-[#F5D67B]' : 'text-[#147D63]'
                          }`}
                        >
                          {wk.activeSlotsCount} lịch
                        </span>
                      </div>
                      <div
                        className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                          active ? 'text-white/85' : 'text-[#6B615A]'
                        }`}
                      >
                        {wk.rangeLabel}
                        {isCurrentWeek && !active ? ' · Hiện tại' : ''}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Khung thêm nhanh nội dung phát tin cho tuần đang xem: Thứ mấy · Mấy giờ · Phát nội dung gì */}
              {activeWeekObj && (
                <div className="rounded-xl border border-[#DFB350]/70 bg-[#FDFBF5] p-4 space-y-2.5">
                  <div className="text-xs font-bold text-[#1F1A17]">
                    Thêm nhanh nội dung cho Tuần {activeWeekObj.weekNumber} ({activeWeekObj.rangeLabel}) — Chọn thứ · Mấy giờ · Nội dung phát
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                    <div className="sm:col-span-3">
                      <select
                        value={quickDayCode}
                        onChange={(e) => setQuickDayCode(e.target.value as ScheduleDayCode | 'ALL_WEEK')}
                        aria-label="Chọn thứ trong tuần"
                        className="w-full px-3 py-2 text-xs font-semibold border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                      >
                        {activeWeekObj.days
                          .filter((d) => d.inCurrentMonth)
                          .map((d) => (
                            <option key={d.iso} value={d.code}>
                              {DAY_CODE_TO_FULL_LABEL[d.code]} ({formatDayMonth(d.date)})
                            </option>
                          ))}
                        <option value="ALL_WEEK">Cả tuần {activeWeekObj.weekNumber} (Thứ 2 – Chủ nhật)</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <input
                        type="time"
                        value={quickTime}
                        onChange={(e) => setQuickTime(e.target.value)}
                        aria-label="Giờ phát"
                        className="w-full px-3 py-2 text-xs font-mono font-bold tabular-nums border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                      />
                    </div>

                    <div className="sm:col-span-5">
                      <input
                        type="text"
                        value={quickContent}
                        onChange={(e) => {
                          setQuickContent(e.target.value);
                          if (quickError) setQuickError('');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleQuickAddContent();
                        }}
                        placeholder="Phát nội dung gì? (VD: Bản tin thi đua sáng...)"
                        className="w-full px-3 py-2 text-xs border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17] placeholder:text-[#9A9088] focus:border-[#A61B24] focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={handleQuickAddContent}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5 text-[#F5D67B]" />
                        <span>Thêm nội dung</span>
                      </button>
                    </div>
                  </div>
                  {quickError && (
                    <div className="text-xs font-medium text-[#B42318]">{quickError}</div>
                  )}
                </div>
              )}

              {/* Hiển thị duy nhất tuần đang chọn — từng Thứ (Thứ 2 → Chủ nhật) + nút thêm nội dung ngay trên từng thứ */}
              {activeWeekObj && (() => {
                const wk = activeWeekObj;
                const isCurrentWeek =
                  currentMonthKey === todayMonthKey && wk.weekNumber === todayWeekOfMonth;
                const inMonthDays = wk.days.filter((d) => d.inCurrentMonth);
                const hasPrevWeek = wk.weekNumber > 1;
                const hasNextWeek = wk.weekNumber < monthWeeksWithSchedules.length;
                return (
                  <div
                    key={`${currentMonthKey}-w${wk.weekNumber}`}
                    className={`rounded-2xl border overflow-hidden ${
                      isCurrentWeek ? 'border-[#DFB350] bg-white' : 'border-[#E6E1D8] bg-white'
                    }`}
                  >
                    <div className="px-4 py-3 border-b border-[#E6E1D8] bg-[#FAF8F4] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <h3 className="text-sm font-bold text-[#1F1A17] tabular-nums">
                          Tuần {wk.weekNumber} — Tháng {String(calendarMonth + 1).padStart(2, '0')}/{calendarYear}
                        </h3>
                        <span className="text-xs text-[#6B615A] tabular-nums">
                          ({wk.rangeLabel})
                        </span>
                        <span className="text-xs text-[#147D63] font-semibold tabular-nums">
                          · {wk.activeSlotsCount} khung phát
                        </span>
                        {isCurrentWeek && (
                          <span className="text-xs font-bold text-[#A61B24]">· Tuần hiện tại</span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!hasPrevWeek}
                          onClick={() => {
                            if (hasPrevWeek) {
                              setSelectedWeek(wk.weekNumber - 1);
                              setInlineAddIso(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DFD8CC] bg-white hover:bg-[#F8F6F1] disabled:opacity-40 disabled:cursor-not-allowed text-[#4A423D] text-xs font-semibold cursor-pointer transition-colors"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          <span>Tuần trước</span>
                        </button>
                        <button
                          type="button"
                          disabled={!hasNextWeek}
                          onClick={() => {
                            if (hasNextWeek) {
                              setSelectedWeek(wk.weekNumber + 1);
                              setInlineAddIso(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DFD8CC] bg-white hover:bg-[#F8F6F1] disabled:opacity-40 disabled:cursor-not-allowed text-[#4A423D] text-xs font-semibold cursor-pointer transition-colors"
                        >
                          <span>Tuần sau</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            openCreateForm({
                              presetMonth: currentMonthKey,
                              presetWeek: wk.weekNumber,
                            })
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#DFD8CC] bg-white hover:bg-[#F8F6F1] text-[#1F1A17] text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#A61B24]" />
                          <span>Thêm lịch nâng cao</span>
                        </button>
                      </div>
                    </div>

                    {/* Bảng hiển thị từng Thứ trong tuần (Thứ 2, Thứ 3, Thứ 4, Thứ 5, Thứ 6, Thứ 7, Chủ nhật) */}
                    <div className="divide-y divide-[#EFECE6]">
                      {inMonthDays.map((dayObj) => {
                          const isToday = dayObj.iso === todayIso;
                          const isAddingHere = inlineAddIso === dayObj.iso;
                          return (
                            <div
                              key={dayObj.iso}
                              className={`grid grid-cols-1 md:grid-cols-12 gap-3 px-4 py-3 transition-colors ${
                                isToday ? 'bg-[#F4FBF8]' : 'hover:bg-[#FDFCF9]'
                              }`}
                            >
                              {/* Cột Thứ & Ngày */}
                              <div className="md:col-span-3 lg:col-span-2 flex md:flex-col justify-between md:justify-start gap-1">
                                <div>
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`text-sm font-bold ${
                                        isToday
                                          ? 'text-[#147D63]'
                                          : dayObj.code === 'T7' || dayObj.code === 'CN'
                                          ? 'text-[#A61B24]'
                                          : 'text-[#1F1A17]'
                                      }`}
                                    >
                                      {DAY_CODE_TO_FULL_LABEL[dayObj.code]}
                                    </span>
                                    {isToday && (
                                      <span className="text-[11px] font-bold text-[#147D63]">· Hôm nay</span>
                                    )}
                                  </div>
                                  <div className="text-xs font-mono tabular-nums text-[#6B615A]">
                                    Ngày {formatDayMonth(dayObj.date)}/{dayObj.date.getFullYear()}
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isAddingHere) {
                                      setInlineAddIso(null);
                                      setInlineAddContent('');
                                    } else {
                                      setInlineAddIso(dayObj.iso);
                                      setInlineAddTime('06:30');
                                      setInlineAddContent('');
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 self-start mt-1 text-xs font-semibold text-[#A61B24] hover:underline cursor-pointer whitespace-nowrap"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>{isAddingHere ? 'Đóng' : 'Thêm nội dung'}</span>
                                </button>
                              </div>

                              {/* Cột Giờ phát & Nội dung phát của Thứ này */}
                              <div className="md:col-span-9 lg:col-span-10 space-y-2">
                                {isAddingHere && (
                                  <div className="rounded-xl border border-[#DFB350] bg-[#FDFBF5] p-2.5 flex flex-wrap items-center gap-2">
                                    <input
                                      type="time"
                                      value={inlineAddTime}
                                      onChange={(e) => setInlineAddTime(e.target.value)}
                                      aria-label={`Giờ phát ${DAY_CODE_TO_FULL_LABEL[dayObj.code]}`}
                                      className="px-2.5 py-1.5 text-xs font-mono font-bold tabular-nums border border-[#DFD8CC] rounded-lg bg-white text-[#1F1A17]"
                                    />
                                    <input
                                      type="text"
                                      value={inlineAddContent}
                                      onChange={(e) => setInlineAddContent(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') handleSaveInlineDayContent(dayObj.iso);
                                        if (e.key === 'Escape') {
                                          setInlineAddIso(null);
                                          setInlineAddContent('');
                                        }
                                      }}
                                      autoFocus
                                      placeholder={`Nhập nội dung phát cho ${DAY_CODE_TO_FULL_LABEL[dayObj.code]} (${formatDayMonth(dayObj.date)})...`}
                                      className="flex-1 min-w-[200px] px-3 py-1.5 text-xs border border-[#DFD8CC] rounded-lg bg-white text-[#1F1A17] placeholder:text-[#9A9088] focus:border-[#A61B24] focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleSaveInlineDayContent(dayObj.iso)}
                                      className="px-3.5 py-1.5 rounded-lg bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                                    >
                                      Lưu
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setInlineAddIso(null);
                                        setInlineAddContent('');
                                      }}
                                      className="px-2.5 py-1.5 rounded-lg border border-[#DFD8CC] bg-white text-[#5C534D] text-xs font-semibold hover:bg-[#F8F6F1] cursor-pointer"
                                    >
                                      Hủy
                                    </button>
                                  </div>
                                )}

                                {dayObj.items.length === 0 ? (
                                  !isAddingHere && (
                                    <div className="text-xs text-[#9A9088] py-1">
                                      Chưa có nội dung phát sóng cho {DAY_CODE_TO_FULL_LABEL[dayObj.code]}.
                                    </div>
                                  )
                                ) : (
                                  <div className="space-y-1.5">
                                    {dayObj.items.map((item) => (
                                      <div
                                        key={item.id}
                                        className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 transition-colors ${
                                          !item.enabled
                                            ? 'border-[#ECE7DF] bg-[#FAF8F5] opacity-55'
                                            : item.specificDate
                                            ? 'border-[#C6D5EE] bg-[#F5F8FE]'
                                            : item.targetWeekOfMonth
                                            ? 'border-[#DFB350] bg-[#FDFBF3]'
                                            : 'border-[#E6E1D8] bg-[#FAF8F4]'
                                        }`}
                                      >
                                        <div className="flex flex-wrap items-baseline gap-2.5 min-w-0 flex-1">
                                          <span className="font-mono text-sm font-bold text-[#A61B24] tabular-nums shrink-0">
                                            {item.time}
                                          </span>
                                          <span className="text-xs font-bold text-[#1F1A17]">
                                            {item.title}
                                          </span>
                                          {item.sourceLabel && item.sourceLabel !== item.title && (
                                            <span className="text-xs text-[#6B615A] truncate">
                                              · {item.sourceLabel}
                                            </span>
                                          )}
                                          {item.note && (
                                            <span className="text-xs text-[#8A8078] truncate">
                                              · {item.note}
                                            </span>
                                          )}
                                        </div>

                                        <div className="inline-flex items-center gap-2.5 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() => onTriggerBroadcast(item)}
                                            className="inline-flex items-center gap-1 text-xs font-bold text-[#147D63] hover:text-[#A61B24] cursor-pointer"
                                            title="Phát ngay"
                                          >
                                            <Play className="w-3.5 h-3.5" />
                                            <span>Phát</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => openEditForm(item)}
                                            className="text-[#6B615A] hover:text-[#1F1A17] cursor-pointer"
                                            title="Chỉnh sửa"
                                          >
                                            <Edit3 className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onSchedulesChange((prev) =>
                                                prev.map((s) =>
                                                  s.id === item.id ? { ...s, enabled: !s.enabled } : s
                                                )
                                              )
                                            }
                                            className={`cursor-pointer ${
                                              item.enabled ? 'text-[#147D63]' : 'text-[#8A8078]'
                                            }`}
                                            title={item.enabled ? 'Tạm tắt lịch này' : 'Bật lại lịch này'}
                                          >
                                            <Power className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onSchedulesChange((prev) =>
                                                prev.filter((s) => s.id !== item.id)
                                              )
                                            }
                                            className="text-[#B42318] hover:text-[#8C151D] cursor-pointer"
                                            title="Xóa nội dung phát"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </motion.div>
          )}

          {/* CHẾ ĐỘ 2: LỊCH TỔNG THÁNG */}
          {viewMode === 'month' && (
            <motion.div
              key="view-month"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: SMOOTH_EASE }}
              className="grid grid-cols-1 xl:grid-cols-12 gap-5"
            >
              <div className="xl:col-span-8">
                <div className="grid grid-cols-7 gap-1.5 mb-1.5">
                  {ALL_DAYS.map((code) => (
                    <div
                      key={code}
                      className={`py-2 text-center text-xs font-bold rounded-lg ${
                        code === 'T7' || code === 'CN'
                          ? 'bg-[#FDF2F2] text-[#A61B24]'
                          : 'bg-[#F4F1EA] text-[#4A423D]'
                      }`}
                    >
                      {code}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1.5">
                  {monthGridDays.map((cell) => {
                    const isToday = cell.iso === todayIso;
                    const isSelected = cell.iso === selectedIsoDate;
                    const activeItems = cell.items.filter((x) => x.enabled);
                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        onClick={() => setSelectedIsoDate(cell.iso)}
                        className={`min-h-[84px] p-1.5 rounded-xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                          isSelected
                            ? 'border-2 border-[#A61B24] bg-[#FDF8EC]'
                            : isToday
                            ? 'border-[#DFB350] bg-[#FBF6E8]'
                            : cell.inCurrentMonth
                            ? 'border-[#E6E1D8] bg-white hover:border-[#C9BFB0] hover:bg-[#FAF8F4]'
                            : 'border-[#F0ECE4] bg-[#FAF8F5] opacity-45'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`text-xs font-bold font-mono tabular-nums px-1.5 py-0.5 rounded-md ${
                              isToday
                                ? 'bg-[#A61B24] text-white'
                                : cell.inCurrentMonth
                                ? 'text-[#1F1A17]'
                                : 'text-[#8A8078]'
                            }`}
                          >
                            {cell.date.getDate()}
                          </span>
                          {activeItems.length > 0 && (
                            <span className="text-[10px] font-semibold text-[#147D63] tabular-nums">
                              {activeItems.length} lịch
                            </span>
                          )}
                        </div>

                        <div className="space-y-0.5 mt-1">
                          {activeItems.slice(0, 2).map((s) => (
                            <div
                              key={s.id}
                              className={`text-[10px] font-semibold truncate px-1.5 py-0.5 rounded ${
                                s.specificDate
                                  ? 'bg-[#EFF5FD] text-[#244C8F]'
                                  : s.targetWeekOfMonth
                                  ? 'bg-[#FBF4DF] text-[#8A5A12]'
                                  : 'bg-[#FDF2F2] text-[#A61B24]'
                              }`}
                            >
                              {s.time} {s.title}
                            </div>
                          ))}
                          {activeItems.length > 2 && (
                            <div className="text-[10px] font-medium text-[#6B615A] pl-1">
                              +{activeItems.length - 2} khung nữa
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Cột chi tiết ngày đang chọn */}
              <div className="xl:col-span-4 rounded-2xl border border-[#E6E1D8] bg-[#FAF8F4] p-4 flex flex-col justify-between gap-3">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E6E1D8]">
                    <div>
                      <div className="text-[11px] font-semibold text-[#6B615A]">
                        Lịch phát trong ngày
                      </div>
                      <div className="text-base font-bold text-[#1F1A17] tabular-nums">
                        Ngày {formatViDateFromIso(selectedIsoDate)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openCreateForm({ presetDate: selectedIsoDate })}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#A61B24] text-white text-xs font-bold hover:bg-[#8C151D] cursor-pointer transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Thêm ngày này</span>
                    </button>
                  </div>

                  {selectedDateSchedules.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[#6B615A]">
                      Không có lịch phát sóng nào trong ngày {formatViDateFromIso(selectedIsoDate)}.
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                      {selectedDateSchedules.map((item) => (
                        <div
                          key={item.id}
                          className={`rounded-xl border p-3.5 bg-white space-y-2 ${
                            item.enabled ? 'border-[#E6E1D8]' : 'border-[#E6E1D8] opacity-60'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-sm font-bold text-[#A61B24] tabular-nums">
                                  {item.time}
                                </span>
                                {item.targetWeekOfMonth && (
                                  <span className="text-[11px] font-semibold text-[#8A5A12]">
                                    · Tuần {item.targetWeekOfMonth}
                                  </span>
                                )}
                                {item.specificDate && (
                                  <span className="text-[11px] font-semibold text-[#244C8F]">
                                    · Lịch riêng ngày
                                  </span>
                                )}
                              </div>
                              <div className="text-xs font-bold text-[#1F1A17] mt-0.5">{item.title}</div>
                              <div className="text-[11px] text-[#6B615A] truncate">{item.sourceLabel}</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => onTriggerBroadcast(item)}
                              className="p-2 rounded-lg bg-[#A61B24] text-white hover:bg-[#8C151D] cursor-pointer shrink-0 transition-colors"
                              title="Phát khung này ngay"
                            >
                              <Play className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="flex items-center justify-between text-[11px] pt-2 border-t border-[#EFECE6]">
                            <span className="text-[#147D63] font-semibold">
                              Nhắc trước {item.remindBeforeMin ?? 5} phút
                            </span>
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => openEditForm(item)}
                                className="text-[#5C534D] hover:text-[#1F1A17] font-semibold cursor-pointer"
                              >
                                Sửa
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onSchedulesChange((prev) =>
                                    prev.map((s) => (s.id === item.id ? { ...s, enabled: !s.enabled } : s))
                                  )
                                }
                                className="text-[#147D63] font-semibold cursor-pointer"
                              >
                                {item.enabled ? 'Tắt' : 'Bật'}
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}

          {/* CHẾ ĐỘ 3: DANH SÁCH CHI TIẾT */}
          {viewMode === 'list' && (
            <motion.div
              key="view-list"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: SMOOTH_EASE }}
              className="space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F2EFE8] rounded-xl">
                  <button
                    type="button"
                    onClick={() => setDayFilter('ALL')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      dayFilter === 'ALL'
                        ? 'bg-white text-[#1F1A17] shadow-sm'
                        : 'text-[#5C534D] hover:text-[#1F1A17]'
                    }`}
                  >
                    Tất cả ({schedules.length})
                  </button>
                  {SCHEDULE_DAYS.map((d) => (
                    <button
                      key={d.code}
                      type="button"
                      onClick={() => setDayFilter(d.code)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        dayFilter === d.code
                          ? 'bg-white text-[#1F1A17] shadow-sm'
                          : d.code === todayCode
                          ? 'text-[#A61B24] hover:bg-white/60'
                          : 'text-[#5C534D] hover:text-[#1F1A17]'
                      }`}
                    >
                      {d.code}
                    </button>
                  ))}
                </div>

                <div className="relative flex-1 min-w-[210px] max-w-xs">
                  <Search className="w-4 h-4 text-[#8A8078] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm khung giờ, tuần hoặc nội dung..."
                    className="w-full pl-10 pr-3.5 py-2 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                  />
                </div>
              </div>

              {sortedFilteredSchedules.length === 0 ? (
                <div className="py-12 text-center space-y-3 border border-dashed border-[#DFD8CC] rounded-2xl bg-[#F8F6F1]">
                  <p className="text-sm text-[#6B615A]">Không có lịch phát nào phù hợp bộ lọc hiện tại.</p>
                  <button
                    type="button"
                    onClick={() => openCreateForm()}
                    className="px-4 py-2 rounded-xl bg-[#A61B24] text-white text-xs font-bold hover:bg-[#8C151D] cursor-pointer transition-colors"
                  >
                    Thêm lịch phát mới
                  </button>
                </div>
              ) : (
                <div className="border border-[#E6E1D8] rounded-xl overflow-x-auto bg-white">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-[#F4F1EA] text-[#4A423D] border-b border-[#E6E1D8] text-xs">
                        <th className="py-3 px-4 font-semibold whitespace-nowrap">Giờ phát</th>
                        <th className="py-3 px-3.5 font-semibold">Chương trình &amp; Nguồn phát</th>
                        <th className="py-3 px-3.5 font-semibold whitespace-nowrap">Tuần / Ngày phát</th>
                        <th className="py-3 px-3.5 font-semibold whitespace-nowrap">Nhắc giờ</th>
                        <th className="py-3 px-3.5 font-semibold whitespace-nowrap">Trạng thái</th>
                        <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE6]">
                      {sortedFilteredSchedules.map((item) => {
                        const isNext = nextScheduleInfo?.item.id === item.id;
                        return (
                          <tr
                            key={item.id}
                            className={`transition-colors ${
                              !item.enabled
                                ? 'bg-[#FAF8F5] opacity-65'
                                : isNext
                                ? 'bg-[#FDFBF5] hover:bg-[#FBF6E8]'
                                : 'hover:bg-[#FAF8F4]'
                            }`}
                          >
                            <td className="py-3.5 px-4 align-top whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5 font-mono text-base font-bold tabular-nums text-[#A61B24]">
                                <Clock className="w-3.5 h-3.5 text-[#C47616]" />
                                <span>{item.time}</span>
                              </div>
                              {isNext && (
                                <div className="text-[11px] font-semibold text-[#A65F0E] mt-0.5">Kế tiếp</div>
                              )}
                            </td>

                            <td className="py-3.5 px-3.5 align-top">
                              <div className="font-bold text-[#1F1A17]">{item.title}</div>
                              <div className="text-xs text-[#6B615A] mt-0.5 flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-[#5C534D]">
                                  {item.sourceType === 'radio' ? (
                                    <span className="inline-flex items-center gap-1">
                                      <Radio className="w-3 h-3 text-[#147D63]" />
                                      Tiếp sóng Radio
                                    </span>
                                  ) : (
                                    sourceTypeLabel(item.sourceType)
                                  )}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{item.sourceLabel}</span>
                              </div>
                              {item.note && (
                                <div className="text-xs text-[#8A8078] mt-0.5">{item.note}</div>
                              )}
                            </td>

                            <td className="py-3.5 px-3.5 align-top text-xs whitespace-nowrap font-semibold">
                              <span
                                className={
                                  item.specificDate
                                    ? 'text-[#244C8F]'
                                    : item.targetWeekOfMonth
                                    ? 'text-[#8A5A12]'
                                    : 'text-[#4A423D]'
                                }
                              >
                                {formatDaysSummary(item)}
                              </span>
                            </td>

                            <td className="py-3.5 px-3.5 align-top text-xs text-[#147D63] font-semibold whitespace-nowrap tabular-nums">
                              {item.remindBeforeMin ? `Trước ${item.remindBeforeMin} phút` : 'Đúng giờ'}
                            </td>

                            <td className="py-3.5 px-3.5 align-top whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  onSchedulesChange((prev) =>
                                    prev.map((s) => (s.id === item.id ? { ...s, enabled: !s.enabled } : s))
                                  )
                                }
                                className={`inline-flex items-center gap-1 text-xs font-semibold cursor-pointer ${
                                  item.enabled ? 'text-[#147D63]' : 'text-[#8A8078]'
                                }`}
                              >
                                <Power className="w-3.5 h-3.5" />
                                <span>{item.enabled ? 'Đang bật' : 'Tạm dừng'}</span>
                              </button>
                            </td>

                            <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => onTriggerBroadcast(item)}
                                  className="inline-flex items-center gap-1 text-xs font-bold text-[#A61B24] hover:underline cursor-pointer"
                                >
                                  <Play className="w-3.5 h-3.5" />
                                  <span>Phát ngay</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditForm(item)}
                                  title="Chỉnh sửa lịch"
                                  className="text-xs font-semibold text-[#6B615A] hover:text-[#1F1A17] cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDuplicate(item)}
                                  title="Nhân đôi khung giờ"
                                  className="text-xs font-semibold text-[#6B615A] hover:text-[#1F1A17] cursor-pointer"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSchedulesChange((prev) => prev.filter((s) => s.id !== item.id))
                                  }
                                  title="Xóa lịch phát"
                                  className="text-xs font-semibold text-[#B42318] hover:text-[#8C151D] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
};
