import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CalendarClock,
  Download,
  Edit3,
  Eye,
  FileAudio,
  FileSpreadsheet,
  FileText,
  Mic,
  Pause,
  Play,
  Plus,
  Radio,
  Search,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import { BroadcastAudioItem, BulletinRecord, EDITORIAL_MODES, LENGTH_MODES } from '../types';
import { exportBulletinToWordDoc, extractTextFromDocumentFile } from '../utils/wordDocs';

interface NewsManagerPanelProps {
  bulletins: BulletinRecord[];
  onBulletinsChange: React.Dispatch<React.SetStateAction<BulletinRecord[]>>;
  producedAudioFiles: BroadcastAudioItem[];
  onAddProducedAudio: (item: BroadcastAudioItem) => void;
  onRemoveProducedAudio: (id: string) => void;
  onSendToStudio: (b: BulletinRecord) => void;
  onSendAudioToStudio: (item: BroadcastAudioItem) => void;
  onSendToBroadcast: (item: BroadcastAudioItem) => void;
  onSendToTts: (b: BulletinRecord) => void;
  onSendToSchedule: (b: BulletinRecord) => void;
}

const SMOOTH_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function formatSec(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return '--:--';
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export const NewsManagerPanel: React.FC<NewsManagerPanelProps> = ({
  bulletins,
  onBulletinsChange,
  producedAudioFiles,
  onAddProducedAudio,
  onRemoveProducedAudio,
  onSendToStudio,
  onSendAudioToStudio,
  onSendToBroadcast,
  onSendToTts,
  onSendToSchedule,
}) => {
  const [activeTab, setActiveTab] = useState<'word' | 'audio'>('word');

  // Tab 1: Bản tin & File Word
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Tất cả chuyên mục');
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [isImportingDoc, setIsImportingDoc] = useState(false);
  const [importNotice, setImportNotice] = useState('');

  // Editor form states
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState<string>(EDITORIAL_MODES[0]);
  const [formIntro, setFormIntro] = useState('');
  const [formBody, setFormBody] = useState('');
  const [formOutro, setFormOutro] = useState('');
  const [formSourceFileType, setFormSourceFileType] = useState<'word' | 'txt' | 'manual'>('manual');
  const [formWordFileName, setFormWordFileName] = useState<string | undefined>(undefined);
  const [formWordFileUrl, setFormWordFileUrl] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState('');

  // Tab 2: File âm thanh đã làm
  const [audioSearch, setAudioSearch] = useState('');
  const [audioOriginFilter, setAudioOriginFilter] = useState<'all' | 'studio' | 'tts' | 'upload'>('all');
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const docImportRef = useRef<HTMLInputElement | null>(null);
  const audioUploadRef = useRef<HTMLInputElement | null>(null);

  const filteredBulletins = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bulletins.filter((b) => {
      const matchSearch =
        !q ||
        b.title.toLowerCase().includes(q) ||
        b.intro.toLowerCase().includes(q) ||
        b.body.toLowerCase().includes(q) ||
        b.outro.toLowerCase().includes(q) ||
        (b.wordFileName || '').toLowerCase().includes(q);
      const matchCat = categoryFilter === 'Tất cả chuyên mục' || b.category === categoryFilter;
      return matchSearch && matchCat;
    });
  }, [bulletins, search, categoryFilter]);

  const filteredAudio = useMemo(() => {
    const q = audioSearch.trim().toLowerCase();
    return producedAudioFiles.filter((item) => {
      const origin =
        item.origin ||
        (item.sourceLabel.toLowerCase().includes('phòng thu')
          ? 'studio'
          : item.sourceLabel.toLowerCase().includes('tts')
          ? 'tts'
          : 'upload');
      const matchOrigin = audioOriginFilter === 'all' || origin === audioOriginFilter;
      const matchQ =
        !q || item.title.toLowerCase().includes(q) || item.sourceLabel.toLowerCase().includes(q);
      return matchOrigin && matchQ;
    });
  }, [producedAudioFiles, audioSearch, audioOriginFilter]);

  const previewRecord = useMemo(
    () => bulletins.find((b) => b.id === previewId) || null,
    [bulletins, previewId]
  );

  const resetForm = () => {
    setEditingId(null);
    setFormTitle('');
    setFormCategory(EDITORIAL_MODES[0]);
    setFormIntro('');
    setFormBody('');
    setFormOutro('');
    setFormSourceFileType('manual');
    setFormWordFileName(undefined);
    setFormWordFileUrl(undefined);
    setFormError('');
  };

  const openCreate = () => {
    resetForm();
    setShowEditor(true);
  };

  const openEdit = (b: BulletinRecord) => {
    setEditingId(b.id);
    setFormTitle(b.title);
    setFormCategory(b.category);
    setFormIntro(b.intro);
    setFormBody(b.body);
    setFormOutro(b.outro);
    setFormSourceFileType(b.sourceFileType || 'manual');
    setFormWordFileName(b.wordFileName);
    setFormWordFileUrl(b.wordFileUrl);
    setFormError('');
    setShowEditor(true);
  };

  const handleSave = () => {
    if (!formTitle.trim()) {
      setFormError('Vui lòng nhập tiêu đề bản tin truyền thanh.');
      return;
    }
    if (!formBody.trim() && !formIntro.trim()) {
      setFormError('Vui lòng nhập nội dung bản tin.');
      return;
    }

    const totalWords = countWords([formIntro, formBody, formOutro].join(' '));
    const lengthMode =
      totalWords < 280 ? LENGTH_MODES[0] : totalWords < 560 ? LENGTH_MODES[1] : LENGTH_MODES[2];

    if (editingId) {
      onBulletinsChange((prev) =>
        prev.map((item) =>
          item.id === editingId
            ? {
                ...item,
                title: formTitle.trim(),
                category: formCategory,
                intro: formIntro.trim(),
                body: formBody.trim(),
                outro: formOutro.trim(),
                lengthMode,
                sourceFileType: formSourceFileType,
                wordFileName: formWordFileName,
                wordFileUrl: formWordFileUrl,
              }
            : item
        )
      );
    } else {
      const now = new Date();
      const createdAt = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(
        2,
        '0'
      )}/${now.getFullYear()} ${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}`;
      const record: BulletinRecord = {
        id: `news-${Date.now()}`,
        title: formTitle.trim(),
        category: formCategory,
        intro: formIntro.trim(),
        body: formBody.trim(),
        outro: formOutro.trim(),
        checkNotes: [],
        lengthMode,
        createdAt,
        sourceFileType: formSourceFileType,
        wordFileName: formWordFileName,
        wordFileUrl: formWordFileUrl,
      };
      onBulletinsChange((prev) => [record, ...prev]);
    }

    setShowEditor(false);
    resetForm();
  };

  const handleImportWordOrTxt = async (file: File) => {
    setIsImportingDoc(true);
    setImportNotice('');
    setFormError('');
    try {
      const lower = file.name.toLowerCase();
      const isWord = lower.endsWith('.docx') || lower.endsWith('.doc');
      const extracted = await extractTextFromDocumentFile(file);
      const cleanName = file.name.replace(/\.[^.]+$/, '');
      const fileUrl = URL.createObjectURL(file);

      setEditingId(null);
      setFormTitle(cleanName);
      setFormCategory(EDITORIAL_MODES[0]);
      setFormIntro('');
      setFormBody(extracted);
      setFormOutro('');
      setFormSourceFileType(isWord ? 'word' : 'txt');
      setFormWordFileName(file.name);
      setFormWordFileUrl(fileUrl);
      setShowEditor(true);
      setImportNotice(
        isWord
          ? `Đã đọc nội dung từ file Word "${file.name}". Kiểm tra lại và bấm "Lưu bản tin" để đưa vào kho.`
          : `Đã nhập tệp "${file.name}". Kiểm tra lại và bấm "Lưu bản tin".`
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể đọc tệp Word/TXT này.');
      setShowEditor(true);
    } finally {
      setIsImportingDoc(false);
    }
  };

  const handleDownloadTxt = (b: BulletinRecord) => {
    const fullText = [
      `TIÊU ĐỀ: ${b.title}`,
      `CHUYÊN MỤC: ${b.category}`,
      `NGÀY LƯU: ${b.createdAt}`,
      '',
      b.intro,
      b.body,
      b.outro,
    ]
      .filter(Boolean)
      .join('\n\n');
    const blob = new Blob([fullText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${b.title.replace(/[^\w\s-]/g, '').replace(/\s+/g, '_') || 'ban_tin'}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleUploadAudioFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      const url = URL.createObjectURL(file);
      onAddProducedAudio({
        id: `archive-audio-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: file.name.replace(/\.[^.]+$/, ''),
        sourceLabel: `File âm thanh tải lên (${file.name})`,
        audioUrl: url,
        origin: 'upload',
        createdAt: new Date().toISOString().slice(11, 16),
      });
    });
  };

  const toggleAudioPreview = (item: BroadcastAudioItem) => {
    const el = previewAudioRef.current;
    if (!el) return;
    if (playingAudioId === item.id) {
      el.pause();
      setPlayingAudioId(null);
      return;
    }
    el.src = item.audioUrl;
    el.currentTime = 0;
    el.play()
      .then(() => setPlayingAudioId(item.id))
      .catch(() => setPlayingAudioId(null));
  };

  return (
    <div className="space-y-5">
      <audio
        ref={previewAudioRef}
        onEnded={() => setPlayingAudioId(null)}
        className="hidden"
      />

      <input
        ref={docImportRef}
        type="file"
        accept=".docx,.doc,.txt,.md,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,text/plain"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportWordOrTxt(f);
          e.target.value = '';
        }}
      />

      <input
        ref={audioUploadRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg"
        multiple
        className="hidden"
        onChange={(e) => {
          handleUploadAudioFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Thanh chọn 2 kho: Bản tin & File Word / File âm thanh đã làm */}
      <div className="bg-white border border-[#E6E1D8] rounded-2xl shadow-sm p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F2EFE8] rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab('word')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'word'
                ? 'bg-[#244C8F] text-white shadow-sm'
                : 'text-[#5C534D] hover:text-[#1F1A17]'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>Bản tin &amp; File Word ({bulletins.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('audio')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'audio'
                ? 'bg-[#A61B24] text-white shadow-sm'
                : 'text-[#5C534D] hover:text-[#1F1A17]'
            }`}
          >
            <FileAudio className="w-4 h-4" />
            <span>File âm thanh đã làm ({producedAudioFiles.length})</span>
          </button>
        </div>

        <div className="text-xs text-[#6B615A] tabular-nums font-medium px-1">
          Tổng kho lưu trữ: <strong className="text-[#1F1A17]">{bulletins.length}</strong> bản tin/Word ·{' '}
          <strong className="text-[#1F1A17]">{producedAudioFiles.length}</strong> file âm thanh
        </div>
      </div>

      <AnimatePresence mode="wait">
        {activeTab === 'word' ? (
          <motion.section
            key="mgr-word"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: SMOOTH_EASE }}
            className="bg-white border border-[#E6E1D8] rounded-2xl shadow-sm p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EFECE6]">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-[#1F1A17] flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-[#244C8F]" />
                  <span>Kho Bản tin &amp; Tài liệu Word (.docx / .doc)</span>
                </h2>
                <div className="text-xs text-[#6B615A]">
                  Nhập trực tiếp file Word (.docx/.doc), xuất ra file Word (.doc) hoặc gửi sang tạo giọng đọc &amp; Phòng thu.
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isImportingDoc}
                  onClick={() => docImportRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#C6D5EE] text-[#244C8F] bg-[#F3F7FD] hover:bg-[#E7EFFB] text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isImportingDoc ? 'Đang đọc file Word...' : 'Nhập file Word / TXT'}</span>
                </button>
                <button
                  type="button"
                  onClick={openCreate}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
                >
                  <Plus className="w-4 h-4 text-[#F5D67B]" />
                  <span>Soạn bản tin mới</span>
                </button>
              </div>
            </div>

            {importNotice && (
              <div className="p-3.5 rounded-xl bg-[#F3F7FD] border border-[#C6D5EE] text-xs font-medium text-[#244C8F]">
                {importNotice}
              </div>
            )}

            {/* Form tạo / sửa bản tin */}
            {showEditor && (
              <div className="rounded-2xl border border-[#DFB350] bg-[#FDFBF7] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EFECE6]">
                  <h3 className="text-sm font-bold text-[#1F1A17]">
                    {editingId ? 'Chỉnh sửa bản tin truyền thanh' : 'Soạn & lưu bản tin / tài liệu Word mới'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setShowEditor(false);
                      resetForm();
                    }}
                    className="text-xs font-semibold text-[#6B615A] hover:text-[#1F1A17] cursor-pointer"
                  >
                    Đóng
                  </button>
                </div>

                {formWordFileName && (
                  <div className="text-xs text-[#244C8F] font-medium flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" />
                    <span>Tệp nguồn: {formWordFileName}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                  <div className="md:col-span-7">
                    <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">Tiêu đề bản tin</label>
                    <input
                      type="text"
                      value={formTitle}
                      onChange={(e) => setFormTitle(e.target.value)}
                      placeholder="Nhập tiêu đề bản tin..."
                      className="w-full px-3.5 py-2 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17] focus:border-[#A61B24] focus:outline-none"
                    />
                  </div>
                  <div className="md:col-span-5">
                    <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">Chuyên mục</label>
                    <select
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                    >
                      {EDITORIAL_MODES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-12">
                    <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">
                      Lời mở đầu (tùy chọn)
                    </label>
                    <textarea
                      rows={2}
                      value={formIntro}
                      onChange={(e) => setFormIntro(e.target.value)}
                      placeholder="Lời chào hoặc câu dẫn vào bản tin..."
                      className="w-full px-3.5 py-2.5 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17] leading-relaxed"
                    />
                  </div>

                  <div className="md:col-span-12">
                    <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">
                      Nội dung chính bản tin
                    </label>
                    <textarea
                      rows={6}
                      value={formBody}
                      onChange={(e) => setFormBody(e.target.value)}
                      placeholder="Nhập nội dung chính cần lưu trữ và phát sóng..."
                      className="w-full px-3.5 py-2.5 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17] leading-relaxed"
                    />
                  </div>

                  <div className="md:col-span-12">
                    <label className="block text-xs font-semibold text-[#5C534D] mb-1.5">
                      Lời kết (tùy chọn)
                    </label>
                    <textarea
                      rows={2}
                      value={formOutro}
                      onChange={(e) => setFormOutro(e.target.value)}
                      placeholder="Câu kết thúc hoặc lời chào cuối tin..."
                      className="w-full px-3.5 py-2.5 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17] leading-relaxed"
                    />
                  </div>
                </div>

                {formError && (
                  <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#F3C4C0] text-xs font-medium text-[#B42318]">
                    {formError}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#EFECE6]">
                  <span className="text-xs text-[#6B615A] tabular-nums">
                    Độ dài: <strong className="text-[#1F1A17]">{countWords([formIntro, formBody, formOutro].join(' '))}</strong> từ
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowEditor(false);
                        resetForm();
                      }}
                      className="px-4 py-2 rounded-xl border border-[#DFD8CC] bg-white text-[#5C534D] text-xs font-semibold hover:bg-[#F8F6F1] cursor-pointer transition-colors"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      onClick={handleSave}
                      className="px-5 py-2 rounded-xl bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold cursor-pointer transition-colors"
                    >
                      {editingId ? 'Cập nhật bản tin' : 'Lưu vào kho'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Bộ lọc & Tìm kiếm */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-[#8A8078] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm theo tên bản tin, nội dung hoặc tên file Word..."
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17] placeholder:text-[#9A9088]"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3.5 py-2.5 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
              >
                <option value="Tất cả chuyên mục">Tất cả chuyên mục</option>
                {EDITORIAL_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            {/* Danh sách bản tin & file Word */}
            {filteredBulletins.length === 0 ? (
              <div className="py-12 text-center space-y-3 border border-dashed border-[#DFD8CC] rounded-2xl bg-[#F8F6F1]">
                <p className="text-sm font-semibold text-[#1F1A17]">
                  Chưa có bản tin hoặc file Word nào trong kho.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => docImportRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#244C8F] text-white text-xs font-bold hover:bg-[#1D3E75] cursor-pointer transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Nhập file Word (.docx/.doc)</span>
                  </button>
                  <button
                    type="button"
                    onClick={openCreate}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#A61B24] text-white text-xs font-bold hover:bg-[#8C151D] cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Soạn bản tin đầu tiên</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="border border-[#E6E1D8] rounded-xl overflow-x-auto bg-white">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#F4F1EA] text-[#4A423D] border-b border-[#E6E1D8] text-xs">
                      <th className="py-3 px-4 font-semibold">Tiêu đề bản tin / File Word</th>
                      <th className="py-3 px-3.5 font-semibold whitespace-nowrap">Chuyên mục</th>
                      <th className="py-3 px-3.5 font-semibold text-right whitespace-nowrap">Số từ</th>
                      <th className="py-3 px-3.5 font-semibold whitespace-nowrap">Ngày lưu</th>
                      <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {filteredBulletins.map((b) => {
                      const words = countWords([b.intro, b.body, b.outro].join(' '));
                      const isViewing = previewId === b.id;
                      const isWord = b.sourceFileType === 'word';
                      return (
                        <tr
                          key={b.id}
                          className={`transition-colors ${isViewing ? 'bg-[#F3F7FD]' : 'hover:bg-[#FAF8F4]'}`}
                        >
                          <td className="py-3.5 px-4">
                            <button
                              type="button"
                              onClick={() => setPreviewId(isViewing ? null : b.id)}
                              className="text-left font-bold text-[#1F1A17] hover:text-[#A61B24] transition-colors cursor-pointer"
                            >
                              {b.title}
                            </button>
                            {(isWord || b.wordFileName) && (
                              <div className="text-[11px] text-[#6B615A] mt-0.5 truncate max-w-sm">
                                {isWord && <span className="font-semibold text-[#244C8F]">File Word</span>}
                                {isWord && b.wordFileName && ' · '}
                                {b.wordFileName && <span>{b.wordFileName}</span>}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-3.5 text-xs text-[#5C534D] whitespace-nowrap">
                            {b.category}
                          </td>
                          <td className="py-3.5 px-3.5 text-xs text-right font-mono tabular-nums text-[#4A423D] whitespace-nowrap">
                            {words}
                          </td>
                          <td className="py-3.5 px-3.5 text-xs text-[#6B615A] tabular-nums whitespace-nowrap">
                            {b.createdAt}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => onSendToTts(b)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#A65F0E] hover:underline cursor-pointer"
                              >
                                <Mic className="w-3.5 h-3.5" />
                                <span>Đọc giọng</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onSendToStudio(b)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#A61B24] hover:underline cursor-pointer"
                              >
                                <Sliders className="w-3.5 h-3.5" />
                                <span>Phòng thu</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onSendToSchedule(b)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#147D63] hover:underline cursor-pointer"
                              >
                                <CalendarClock className="w-3.5 h-3.5" />
                                <span>Lên lịch</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => exportBulletinToWordDoc(b)}
                                title="Xuất file Microsoft Word (.doc)"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F3F7FD] border border-[#C6D5EE] text-[#244C8F] hover:bg-[#E7EFFB] text-[11px] font-bold cursor-pointer transition-colors"
                              >
                                <Download className="w-3 h-3" />
                                <span>Word</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setPreviewId(isViewing ? null : b.id)}
                                title="Xem nhanh nội dung"
                                className="text-[#6B615A] hover:text-[#244C8F] cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEdit(b)}
                                title="Chỉnh sửa"
                                className="text-[#6B615A] hover:text-[#1F1A17] cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadTxt(b)}
                                title="Tải file TXT"
                                className="text-[#6B615A] hover:text-[#147D63] cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onBulletinsChange((prev) => prev.filter((x) => x.id !== b.id));
                                  if (previewId === b.id) setPreviewId(null);
                                }}
                                title="Xóa bản tin"
                                className="text-[#B42318] hover:text-[#8C151D] cursor-pointer"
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

            {/* Khung xem nhanh nội dung */}
            {previewRecord && (
              <div className="rounded-2xl border border-[#C6D5EE] bg-[#F8FAFD] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2EAF5]">
                  <div>
                    <h3 className="text-sm font-bold text-[#1F1A17]">{previewRecord.title}</h3>
                    <div className="text-xs text-[#6B615A] mt-0.5">
                      {previewRecord.category} · Lưu lúc {previewRecord.createdAt}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => exportBulletinToWordDoc(previewRecord)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#244C8F] text-white text-xs font-bold hover:bg-[#1D3E75] cursor-pointer transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Tải file Word (.doc)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSendToTts(previewRecord)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#A61B24] text-white text-xs font-bold hover:bg-[#8C151D] cursor-pointer transition-colors"
                    >
                      <Mic className="w-3.5 h-3.5 text-[#F5D67B]" />
                      <span>Đọc ở Mục 01</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewId(null)}
                      className="text-xs font-semibold text-[#6B615A] hover:text-[#1F1A17] cursor-pointer px-2"
                    >
                      Đóng
                    </button>
                  </div>
                </div>
                <div className="text-sm text-[#1F1A17] whitespace-pre-line leading-relaxed max-h-64 overflow-y-auto">
                  {[previewRecord.intro, previewRecord.body, previewRecord.outro]
                    .filter(Boolean)
                    .join('\n\n')}
                </div>
              </div>
            )}
          </motion.section>
        ) : (
          /* TAB 2: FILE ÂM THANH ĐÃ LÀM */
          <motion.section
            key="mgr-audio"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: SMOOTH_EASE }}
            className="bg-white border border-[#E6E1D8] rounded-2xl shadow-sm p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EFECE6]">
              <div>
                <h2 className="text-base font-bold text-[#1F1A17] flex items-center gap-2">
                  <FileAudio className="w-4 h-4 text-[#A61B24]" />
                  <span>Kho File âm thanh đã làm (Phòng thu &amp; Giọng nói Mục 1)</span>
                </h2>
                <p className="text-xs text-[#6B615A] mt-0.5">
                  Tất cả file WAV/MP3 đã xuất từ Phòng thu, tạo ở Mục 01 hoặc tải lên đều lưu tập trung tại đây.
                </p>
              </div>
              <button
                type="button"
                onClick={() => audioUploadRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-[#F5D67B]" />
                <span>Tải lên file âm thanh (MP3/WAV)</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F2EFE8] rounded-xl">
                {(
                  [
                    { id: 'all', label: 'Tất cả' },
                    { id: 'studio', label: 'Xuất từ Phòng thu' },
                    { id: 'tts', label: 'Giọng đọc Mục 1' },
                    { id: 'upload', label: 'Tệp tải lên' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setAudioOriginFilter(t.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      audioOriginFilter === t.id
                        ? 'bg-white text-[#1F1A17] shadow-sm'
                        : 'text-[#5C534D] hover:text-[#1F1A17]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search className="w-4 h-4 text-[#8A8078] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={audioSearch}
                  onChange={(e) => setAudioSearch(e.target.value)}
                  placeholder="Tìm tên file âm thanh..."
                  className="w-full pl-10 pr-3.5 py-2 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17]"
                />
              </div>
            </div>

            {filteredAudio.length === 0 ? (
              <div className="py-12 text-center space-y-2 border border-dashed border-[#DFD8CC] rounded-2xl bg-[#F8F6F1]">
                <p className="text-sm font-semibold text-[#1F1A17]">Chưa có file âm thanh nào trong kho.</p>
                <p className="text-xs text-[#6B615A]">
                  Mỗi giọng nói bạn tạo ở Mục 01 hoặc chương trình xuất từ Phòng thu Mục 02 sẽ tự động lưu tại đây.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {filteredAudio.map((item) => {
                  const isPlaying = playingAudioId === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                        isPlaying
                          ? 'border-[#A61B24] bg-[#FDF7F7]'
                          : 'border-[#E6E1D8] bg-[#FAF8F4] hover:bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#1F1A17] truncate">{item.title}</div>
                          <div className="text-xs text-[#6B615A] mt-0.5 truncate tabular-nums">
                            {item.sourceLabel} · {item.createdAt}
                            {item.durationSec ? ` · ${formatSec(item.durationSec)}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleAudioPreview(item)}
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                            isPlaying
                              ? 'bg-[#A61B24] text-white'
                              : 'bg-white border border-[#DFD8CC] text-[#A61B24] hover:bg-[#FDF7F7]'
                          }`}
                          title={isPlaying ? 'Dừng nghe thử' : 'Nghe thử'}
                        >
                          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#EFECE6]">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onSendToBroadcast(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#A61B24] text-white text-xs font-semibold hover:bg-[#8C151D] cursor-pointer transition-colors"
                          >
                            <Radio className="w-3.5 h-3.5 text-[#F5D67B]" />
                            <span>Phát tin ngay</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSendAudioToStudio(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#147D63] text-white text-xs font-semibold hover:bg-[#106650] cursor-pointer transition-colors"
                          >
                            <Sliders className="w-3.5 h-3.5" />
                            <span>Đưa vào Phòng thu</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <a
                            href={item.audioUrl}
                            download={`${item.title.replace(/[^\w\s-]/g, '').replace(/\s+/g, '_') || 'am_thanh'}.mp3`}
                            title="Tải MP3 xuống máy"
                            className="p-2 rounded-lg border border-[#DFD8CC] bg-white text-[#5C534D] hover:text-[#244C8F] transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              if (playingAudioId === item.id) {
                                previewAudioRef.current?.pause();
                                setPlayingAudioId(null);
                              }
                              onRemoveProducedAudio(item.id);
                            }}
                            title="Xóa file âm thanh"
                            className="p-2 rounded-lg border border-[#F3C4C0] bg-white text-[#B42318] hover:bg-[#FEF2F2] cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
};
