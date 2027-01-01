import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Download,
  Edit3,
  FileAudio,
  FileText,
  Mic,
  Paperclip,
  Pause,
  Play,
  Plus,
  Radio,
  Search,
  Sliders,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { BroadcastAudioItem, BulletinRecord, EDITORIAL_MODES, LENGTH_MODES } from '../types';
import { extractTextFromDocumentFile } from '../utils/wordDocs';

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
const MAX_INLINE_DATA_URL_BYTES = 1_500_000;

function formatSec(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return '--:--';
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function fileToPersistentUrl(file: File): Promise<string> {
  if (file.size <= MAX_INLINE_DATA_URL_BYTES) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || URL.createObjectURL(file)));
      reader.onerror = () => resolve(URL.createObjectURL(file));
      reader.readAsDataURL(file);
    });
  }
  return URL.createObjectURL(file);
}

async function tryExtractReadableText(file: File): Promise<string> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.docx') || lower.endsWith('.doc') || lower.endsWith('.txt') || lower.endsWith('.md')) {
    try {
      return await extractTextFromDocumentFile(file);
    } catch {
      return '';
    }
  }
  return '';
}

export const NewsManagerPanel: React.FC<NewsManagerPanelProps> = ({
  bulletins,
  onBulletinsChange,
  producedAudioFiles,
  onAddProducedAudio,
  onRemoveProducedAudio,
  onSendAudioToStudio,
  onSendToBroadcast,
  onSendToTts,
}) => {
  const [activeTab, setActiveTab] = useState<'word' | 'audio'>('word');

  // Tab 1: Quản lý văn bản (chỉ hiện tên & file đính kèm + chỗ thêm file)
  const [search, setSearch] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [pendingFile, setPendingFile] = useState<{
    name: string;
    url: string;
    size: number;
    mime: string;
    extractedText: string;
    sourceType: 'word' | 'txt' | 'file';
  } | null>(null);
  const [isReadingFile, setIsReadingFile] = useState(false);
  const [formError, setFormError] = useState('');

  // Sửa tên nhanh trên từng dòng
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editingRowTitle, setEditingRowTitle] = useState('');
  const [attachingRowId, setAttachingRowId] = useState<string | null>(null);

  // Tab 2: File âm thanh đã làm
  const [audioSearch, setAudioSearch] = useState('');
  const [audioOriginFilter, setAudioOriginFilter] = useState<'all' | 'studio' | 'tts' | 'upload'>('all');
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const addFileInputRef = useRef<HTMLInputElement | null>(null);
  const rowAttachInputRef = useRef<HTMLInputElement | null>(null);
  const audioUploadRef = useRef<HTMLInputElement | null>(null);

  const filteredBulletins = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bulletins.filter((b) => {
      if (!q) return true;
      const fileName = (b.attachmentName || b.wordFileName || '').toLowerCase();
      return b.title.toLowerCase().includes(q) || fileName.includes(q);
    });
  }, [bulletins, search]);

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

  const handlePickNewAttachment = async (file: File) => {
    setIsReadingFile(true);
    setFormError('');
    try {
      const lower = file.name.toLowerCase();
      const sourceType: 'word' | 'txt' | 'file' =
        lower.endsWith('.docx') || lower.endsWith('.doc')
          ? 'word'
          : lower.endsWith('.txt') || lower.endsWith('.md')
          ? 'txt'
          : 'file';
      const [url, extractedText] = await Promise.all([
        fileToPersistentUrl(file),
        tryExtractReadableText(file),
      ]);
      setPendingFile({
        name: file.name,
        url,
        size: file.size,
        mime: file.type || 'application/octet-stream',
        extractedText,
        sourceType,
      });
      if (!newTitle.trim()) {
        setNewTitle(file.name.replace(/\.[^.]+$/, ''));
      }
    } catch {
      setFormError('Không thể đọc tệp đính kèm này. Vui lòng thử chọn lại.');
    } finally {
      setIsReadingFile(false);
    }
  };

  const handleAddDocument = () => {
    const finalTitle = newTitle.trim() || (pendingFile ? pendingFile.name.replace(/\.[^.]+$/, '') : '');
    if (!finalTitle) {
      setFormError('Vui lòng nhập tên văn bản hoặc chọn file đính kèm.');
      return;
    }
    const now = new Date();
    const createdAt = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(
      2,
      '0'
    )}/${now.getFullYear()} ${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;

    const record: BulletinRecord = {
      id: `news-${Date.now()}`,
      title: finalTitle,
      category: EDITORIAL_MODES[0],
      intro: '',
      body: pendingFile?.extractedText || '',
      outro: '',
      checkNotes: [],
      lengthMode: LENGTH_MODES[0],
      createdAt,
      sourceFileType: pendingFile ? pendingFile.sourceType : 'manual',
      wordFileName: pendingFile?.name,
      wordFileUrl: pendingFile?.url,
      attachmentName: pendingFile?.name,
      attachmentUrl: pendingFile?.url,
      attachmentSize: pendingFile?.size,
      attachmentMime: pendingFile?.mime,
    };

    onBulletinsChange((prev) => [record, ...prev]);
    setNewTitle('');
    setPendingFile(null);
    setFormError('');
  };

  const handleAttachFileToRow = async (rowId: string, file: File) => {
    try {
      const lower = file.name.toLowerCase();
      const sourceType: 'word' | 'txt' | 'file' =
        lower.endsWith('.docx') || lower.endsWith('.doc')
          ? 'word'
          : lower.endsWith('.txt') || lower.endsWith('.md')
          ? 'txt'
          : 'file';
      const [url, extractedText] = await Promise.all([
        fileToPersistentUrl(file),
        tryExtractReadableText(file),
      ]);
      onBulletinsChange((prev) =>
        prev.map((item) =>
          item.id === rowId
            ? {
                ...item,
                body: extractedText || item.body,
                sourceFileType: sourceType,
                wordFileName: file.name,
                wordFileUrl: url,
                attachmentName: file.name,
                attachmentUrl: url,
                attachmentSize: file.size,
                attachmentMime: file.type || 'application/octet-stream',
              }
            : item
        )
      );
    } finally {
      setAttachingRowId(null);
    }
  };

  const handleSaveRowTitle = (rowId: string) => {
    const trimmed = editingRowTitle.trim();
    if (trimmed) {
      onBulletinsChange((prev) =>
        prev.map((item) => (item.id === rowId ? { ...item, title: trimmed } : item))
      );
    }
    setEditingRowId(null);
    setEditingRowTitle('');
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
        ref={addFileInputRef}
        type="file"
        accept=".docx,.doc,.pdf,.txt,.md,.rtf,.xlsx,.xls,.pptx,.ppt,image/*,audio/*,*/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handlePickNewAttachment(f);
          e.target.value = '';
        }}
      />

      <input
        ref={rowAttachInputRef}
        type="file"
        accept=".docx,.doc,.pdf,.txt,.md,.rtf,.xlsx,.xls,.pptx,.ppt,image/*,audio/*,*/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && attachingRowId) {
            void handleAttachFileToRow(attachingRowId, f);
          }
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

      {/* Thanh chọn 2 kho: Quản lý văn bản / File âm thanh đã làm */}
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
            <span>Quản lý văn bản ({bulletins.length})</span>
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
          Tổng lưu trữ: <strong className="text-[#1F1A17]">{bulletins.length}</strong> văn bản ·{' '}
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
            transition={{ duration: 0.2, ease: SMOOTH_EASE }}
            className="bg-white border border-[#E6E1D8] rounded-2xl shadow-sm p-5 sm:p-6 space-y-5"
          >
            {/* Khu vực thêm văn bản & file đính kèm gọn gàng */}
            <div className="rounded-xl border border-[#E6E1D8] bg-[#FAF8F4] p-4 space-y-3">
              <div className="text-xs font-bold text-[#1F1A17]">Thêm văn bản &amp; file đính kèm</div>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                <div className="md:col-span-5">
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => {
                      setNewTitle(e.target.value);
                      if (formError) setFormError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddDocument();
                    }}
                    placeholder="Nhập tên văn bản..."
                    className="w-full px-3.5 py-2.5 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17] placeholder:text-[#9A9088] focus:border-[#244C8F] focus:outline-none"
                  />
                </div>

                <div className="md:col-span-5 flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    disabled={isReadingFile}
                    onClick={() => addFileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-[#C6D5EE] bg-[#F3F7FD] hover:bg-[#E7EFFB] text-[#244C8F] text-xs font-bold cursor-pointer whitespace-nowrap transition-colors shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isReadingFile ? 'Đang nạp file...' : pendingFile ? 'Đổi file' : 'Thêm file đính kèm'}</span>
                  </button>

                  {pendingFile ? (
                    <div className="flex items-center gap-1.5 min-w-0 text-xs text-[#1F1A17] bg-white border border-[#DFD8CC] rounded-lg px-2.5 py-2 flex-1">
                      <Paperclip className="w-3.5 h-3.5 text-[#244C8F] shrink-0" />
                      <span className="truncate font-medium">{pendingFile.name}</span>
                      <button
                        type="button"
                        onClick={() => setPendingFile(null)}
                        title="Bỏ file đã chọn"
                        className="text-[#8A8078] hover:text-[#B42318] shrink-0 cursor-pointer ml-auto"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-[#8A8078] truncate">
                      Word, PDF, TXT, ảnh, âm thanh...
                    </span>
                  )}
                </div>

                <div className="md:col-span-2 flex justify-end">
                  <button
                    type="button"
                    disabled={isReadingFile}
                    onClick={handleAddDocument}
                    className="w-full md:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold cursor-pointer whitespace-nowrap transition-colors disabled:opacity-60"
                  >
                    <Plus className="w-4 h-4 text-[#F5D67B]" />
                    <span>Lưu</span>
                  </button>
                </div>
              </div>

              {formError && (
                <div className="text-xs font-medium text-[#B42318]">{formError}</div>
              )}
            </div>

            {/* Ô tìm kiếm đơn giản */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 text-[#8A8078] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm theo tên văn bản hoặc tên file đính kèm..."
                  className="w-full pl-10 pr-3.5 py-2 text-sm border border-[#DFD8CC] rounded-xl bg-white text-[#1F1A17] placeholder:text-[#9A9088]"
                />
              </div>
              <span className="text-xs text-[#6B615A] tabular-nums">
                Hiển thị <strong className="text-[#1F1A17]">{filteredBulletins.length}</strong> văn bản
              </span>
            </div>

            {/* Danh sách văn bản: CHỈ hiện Tên văn bản và File đính kèm */}
            {filteredBulletins.length === 0 ? (
              <div className="py-12 text-center space-y-2 border border-dashed border-[#DFD8CC] rounded-2xl bg-[#F8F6F1]">
                <p className="text-sm font-semibold text-[#1F1A17]">
                  Chưa có văn bản nào được lưu.
                </p>
                <p className="text-xs text-[#6B615A]">
                  Nhập tên văn bản và bấm &ldquo;Thêm file đính kèm&rdquo; ở khung phía trên để thêm mới.
                </p>
              </div>
            ) : (
              <div className="border border-[#E6E1D8] rounded-xl overflow-x-auto bg-white">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#F4F1EA] text-[#4A423D] border-b border-[#E6E1D8] text-xs">
                      <th className="py-3 px-4 font-semibold">Tên văn bản</th>
                      <th className="py-3 px-4 font-semibold">File đính kèm</th>
                      <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {filteredBulletins.map((b) => {
                      const fileName = b.attachmentName || b.wordFileName;
                      const fileUrl = b.attachmentUrl || b.wordFileUrl;
                      const hasReadableText = Boolean((b.body || b.intro || b.outro).trim());
                      const isEditing = editingRowId === b.id;

                      return (
                        <tr key={b.id} className="hover:bg-[#FAF8F4] transition-colors">
                          <td className="py-3.5 px-4 align-middle">
                            {isEditing ? (
                              <div className="flex items-center gap-1.5 max-w-md">
                                <input
                                  type="text"
                                  value={editingRowTitle}
                                  onChange={(e) => setEditingRowTitle(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveRowTitle(b.id);
                                    if (e.key === 'Escape') {
                                      setEditingRowId(null);
                                      setEditingRowTitle('');
                                    }
                                  }}
                                  autoFocus
                                  className="flex-1 px-2.5 py-1.5 text-sm border border-[#244C8F] rounded-lg bg-white text-[#1F1A17] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSaveRowTitle(b.id)}
                                  title="Lưu tên"
                                  className="p-1.5 rounded-lg bg-[#147D63] text-white hover:bg-[#106650] cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRowId(null);
                                    setEditingRowTitle('');
                                  }}
                                  title="Hủy"
                                  className="p-1.5 rounded-lg border border-[#DFD8CC] text-[#6B615A] hover:text-[#1F1A17] cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span className="font-semibold text-[#1F1A17]">{b.title}</span>
                            )}
                          </td>

                          <td className="py-3.5 px-4 align-middle">
                            {fileName ? (
                              <div className="flex flex-wrap items-center gap-2">
                                {fileUrl ? (
                                  <a
                                    href={fileUrl}
                                    download={fileName}
                                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#244C8F] hover:underline"
                                    title={`Tải file ${fileName}`}
                                  >
                                    <Paperclip className="w-3.5 h-3.5 shrink-0" />
                                    <span className="truncate max-w-[260px]">{fileName}</span>
                                    {b.attachmentSize ? (
                                      <span className="text-[11px] font-normal text-[#6B615A] tabular-nums">
                                        ({formatFileSize(b.attachmentSize)})
                                      </span>
                                    ) : null}
                                  </a>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4A423D]">
                                    <Paperclip className="w-3.5 h-3.5 shrink-0 text-[#6B615A]" />
                                    <span className="truncate max-w-[260px]">{fileName}</span>
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAttachingRowId(b.id);
                                    rowAttachInputRef.current?.click();
                                  }}
                                  className="text-[11px] font-semibold text-[#6B615A] hover:text-[#244C8F] cursor-pointer"
                                >
                                  Đổi file
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setAttachingRowId(b.id);
                                  rowAttachInputRef.current?.click();
                                }}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#244C8F] hover:underline cursor-pointer"
                              >
                                <Paperclip className="w-3.5 h-3.5" />
                                <span>Thêm file đính kèm</span>
                              </button>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-right whitespace-nowrap align-middle">
                            <div className="inline-flex items-center gap-3">
                              {fileUrl && fileName && (
                                <a
                                  href={fileUrl}
                                  download={fileName}
                                  title="Tải file đính kèm"
                                  className="text-[#244C8F] hover:text-[#1D3E75]"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </a>
                              )}
                              {hasReadableText && (
                                <button
                                  type="button"
                                  onClick={() => onSendToTts(b)}
                                  title="Đưa sang đọc giọng nói"
                                  className="text-[#A65F0E] hover:text-[#8C151D] cursor-pointer"
                                >
                                  <Mic className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingRowId(b.id);
                                  setEditingRowTitle(b.title);
                                }}
                                title="Đổi tên văn bản"
                                className="text-[#6B615A] hover:text-[#1F1A17] cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onBulletinsChange((prev) => prev.filter((x) => x.id !== b.id))
                                }
                                title="Xóa văn bản"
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
          </motion.section>
        ) : (
          /* TAB 2: FILE ÂM THANH ĐÃ LÀM */
          <motion.section
            key="mgr-audio"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: SMOOTH_EASE }}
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
