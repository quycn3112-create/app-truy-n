import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Download,
  Edit3,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CIT_BROADCAST_PRESET_ENTRIES,
  CIT_DEFAULT_PRONUNCIATION_ENTRIES,
  CitPronunciationEntry,
  applyCitPronunciationDict,
  exportCitDictToCsv,
  parseCitDictFromCsv,
} from '../utils/citVoiceStudio';

interface PronunciationDictPanelProps {
  entries: CitPronunciationEntry[];
  onChange: (next: CitPronunciationEntry[]) => void;
  /** Văn bản mẫu từ ô soạn thảo (nếu có) để xem trước ngay câu nào sẽ được thay đổi */
  sampleText?: string;
  /** Nút thu gọn khi nhúng trong thanh công cụ chuyển giọng */
  onClose?: () => void;
  /** Chế độ gọn khi mở trong màn hình chuyển giọng */
  compact?: boolean;
}

export function PronunciationDictPanel({
  entries,
  onChange,
  sampleText = '',
  onClose,
  compact = false,
}: PronunciationDictPanelProps) {
  const [wordInput, setWordInput] = useState('');
  const [readingInput, setReadingInput] = useState('');
  const [matchCaseInput, setMatchCaseInput] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editWord, setEditWord] = useState('');
  const [editReading, setEditReading] = useState('');
  const [editMatchCase, setEditMatchCase] = useState(true);
  const [testInput, setTestInput] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const showFeedback = (kind: 'ok' | 'err', text: string) => {
    setFeedback({ kind, text });
    window.setTimeout(() => setFeedback(null), 3500);
  };

  const handleAdd = () => {
    const word = wordInput.trim();
    const reading = readingInput.trim().replace(/\s+/g, ' ');
    if (!word || !reading) {
      showFeedback('err', 'Vui lòng nhập đủ cả Từ gốc và Cách đọc.');
      return;
    }
    const existed = entries.some((e) => e.word.toLowerCase() === word.toLowerCase());
    const next: CitPronunciationEntry[] = [
      {
        id: `cit-custom-${Date.now()}`,
        word,
        reading,
        matchCase: matchCaseInput,
      },
      ...entries.filter((e) => e.word.toLowerCase() !== word.toLowerCase()),
    ];
    onChange(next);
    setWordInput('');
    setReadingInput('');
    showFeedback(
      'ok',
      existed
        ? `Đã cập nhật cách đọc cho "${word}" → "${reading}".`
        : `Đã thêm "${word}" → "${reading}" vào từ điển.`
    );
  };

  const handleStartEdit = (entry: CitPronunciationEntry) => {
    setEditingId(entry.id);
    setEditWord(entry.word);
    setEditReading(entry.reading);
    setEditMatchCase(entry.matchCase);
  };

  const handleSaveEdit = () => {
    if (!editingId) return;
    const w = editWord.trim();
    const r = editReading.trim().replace(/\s+/g, ' ');
    if (!w || !r) {
      showFeedback('err', 'Từ gốc và Cách đọc không được để trống.');
      return;
    }
    const next = entries.map((e) =>
      e.id === editingId ? { ...e, word: w, reading: r, matchCase: editMatchCase } : e
    );
    onChange(next);
    setEditingId(null);
    showFeedback('ok', `Đã lưu cách đọc "${w}" → "${r}".`);
  };

  const handleRemove = (id: string) => {
    onChange(entries.filter((e) => e.id !== id));
    if (editingId === id) setEditingId(null);
  };

  const handleAddBroadcastPack = () => {
    const existingKeys = new Set(entries.map((e) => e.word.toLowerCase()));
    const toAdd = CIT_BROADCAST_PRESET_ENTRIES.filter((p) => !existingKeys.has(p.word.toLowerCase()));
    if (toAdd.length === 0) {
      showFeedback('ok', 'Bộ từ viết tắt Phát thanh & Hành chính đã có đủ trong từ điển.');
      return;
    }
    onChange([...toAdd, ...entries]);
    showFeedback('ok', `Đã thêm ${toAdd.length} từ viết tắt Phát thanh – Hành chính – Quân sự.`);
  };

  const handleResetDefault = () => {
    onChange([...CIT_DEFAULT_PRONUNCIATION_ENTRIES]);
    setEditingId(null);
    showFeedback('ok', `Đã khôi phục ${CIT_DEFAULT_PRONUNCIATION_ENTRIES.length} từ mặc định CIT Voice Studio.`);
  };

  const handleExportCsv = () => {
    const csv = exportCitDictToCsv(entries);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tu-dien-phat-am-cit-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showFeedback('ok', `Đã xuất ${entries.length} từ ra tệp CSV (mở được bằng Excel).`);
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseCitDictFromCsv(text);
      if (parsed.length === 0) {
        showFeedback('err', 'Không tìm thấy cặp từ hợp lệ. Định dạng mỗi dòng: từ_gốc,cách_đọc');
        return;
      }
      const importedKeys = new Set(parsed.map((p) => p.word.toLowerCase()));
      const merged = [...parsed, ...entries.filter((cur) => !importedKeys.has(cur.word.toLowerCase()))];
      onChange(merged);
      showFeedback('ok', `Đã nhập ${parsed.length} mục từ điển từ "${file.name}".`);
    } catch {
      showFeedback('err', 'Không thể đọc tệp từ điển đã chọn.');
    }
  };

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) => e.word.toLowerCase().includes(q) || e.reading.toLowerCase().includes(q)
    );
  }, [entries, searchQuery]);

  const effectivePreviewSource = testInput.trim() || sampleText.trim().slice(0, 220);
  const previewResult = useMemo(() => {
    if (!effectivePreviewSource) return '';
    return applyCitPronunciationDict(effectivePreviewSource, entries);
  }, [effectivePreviewSource, entries]);

  return (
    <div
      className={
        compact
          ? 'rounded-xl border border-[#DFB350] bg-[#FDFBF6] p-4 space-y-3.5'
          : 'bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4 shadow-xs'
      }
    >
      {/* Tiêu đề & nút thao tác nhanh */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EFE8DA]">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-[#FEF2F2] text-[#A61B24] flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-[#0F172A]">
              Từ điển phát âm — Quy định cách đọc từ ({entries.length} từ)
            </h3>
            <p className="text-[11px] text-[#64748B]">
              Tự động đổi từ viết tắt, tên riêng, tiếng nước ngoài sang đúng cách đọc tiếng Việt trước khi tạo giọng nói (tự bảo vệ thẻ [nghỉ Xs]).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,.txt"
            onChange={(e) => void handleImportCsv(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={handleAddBroadcastPack}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CCFBF1] bg-[#F0FDFA] hover:bg-[#CCFBF1] text-[#0F766E] text-[11px] font-bold cursor-pointer"
            title="Thêm nhanh 16 từ viết tắt Phát thanh, Hành chính, Quân sự (Đ/c, HĐND, QĐND, PCCC, ATGT...)"
          >
            <Sparkles className="w-3 h-3" />
            <span>+ Bộ Phát thanh</span>
          </button>
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155] text-[11px] font-semibold cursor-pointer"
            title="Nhập danh sách từ điển từ file CSV / TXT"
          >
            <Upload className="w-3 h-3" />
            <span>Nhập CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155] text-[11px] font-semibold cursor-pointer"
            title="Xuất danh sách từ điển ra file CSV mở bằng Excel"
          >
            <Download className="w-3 h-3" />
            <span>Xuất CSV</span>
          </button>
          <button
            type="button"
            onClick={handleResetDefault}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white hover:border-[#A61B24] hover:text-[#A61B24] text-[#64748B] text-[11px] font-semibold cursor-pointer"
            title="Khôi phục 19 từ mặc định của CIT Voice Studio"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Mặc định</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-2 py-1.5 text-xs font-semibold text-[#6B615A] hover:text-[#1F1A17] cursor-pointer"
            >
              Thu gọn
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`px-3 py-2 rounded-lg text-xs font-semibold border ${
            feedback.kind === 'ok'
              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Biểu mẫu thêm cặp từ mới */}
      <div className="rounded-xl border border-[#E6DFD1] bg-white p-3.5 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-bold text-[#334155] mb-1">
              Từ viết trong văn bản
            </label>
            <input
              type="text"
              value={wordInput}
              onChange={(e) => setWordInput(e.target.value)}
              placeholder="VD: UBND, ChatGPT, Đ/c, KTX..."
              className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg bg-[#F8FAFC] focus:bg-white focus:border-[#A61B24] text-[#0F172A]"
            />
          </div>
          <div className="sm:col-span-5">
            <label className="block text-[11px] font-bold text-[#334155] mb-1">
              Đọc thành tiếng Việt như thế nào
            </label>
            <input
              type="text"
              value={readingInput}
              onChange={(e) => setReadingInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAdd();
                }
              }}
              placeholder="VD: ủy ban nhân dân, chát gi pi ti..."
              className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg bg-[#F8FAFC] focus:bg-white focus:border-[#A61B24] text-[#0F172A]"
            />
          </div>
          <div className="sm:col-span-3">
            <button
              type="button"
              onClick={handleAdd}
              disabled={!wordInput.trim() || !readingInput.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold disabled:opacity-45 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm cách đọc</span>
            </button>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-[11px] text-[#475569] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={matchCaseInput}
            onChange={(e) => setMatchCaseInput(e.target.checked)}
            className="rounded border-[#CBD5E1] accent-[#A61B24]"
          />
          <span>
            Phân biệt chữ HOA / thường (nên bật cho từ viết tắt như <strong>UBND</strong>, <strong>CPU</strong>, <strong>MB</strong>; tắt cho tên tiếng Anh như Zalo, ChatGPT)
          </span>
        </label>
      </div>

      {/* Thanh tìm kiếm & Danh sách từ điển */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm nhanh từ gốc hoặc cách đọc..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#CBD5E1] bg-white focus:border-[#A61B24] text-[#0F172A]"
            />
          </div>
          <span className="text-[11px] font-semibold text-[#64748B] tabular-nums">
            Hiển thị {filteredEntries.length} / {entries.length} mục
          </span>
        </div>

        <div
          className={`overflow-y-auto divide-y divide-[#F1F5F9] border border-[#E2E8F0] rounded-xl bg-white ${
            compact ? 'max-h-52' : 'max-h-72'
          }`}
        >
          {filteredEntries.length === 0 ? (
            <div className="p-4 text-xs text-[#64748B] text-center">
              {searchQuery.trim()
                ? `Không tìm thấy từ nào khớp "${searchQuery.trim()}".`
                : 'Chưa có từ nào trong từ điển. Hãy thêm cặp "Từ gốc → Cách đọc" ở phía trên.'}
            </div>
          ) : (
            filteredEntries.map((entry) => {
              const isEditing = editingId === entry.id;
              if (isEditing) {
                return (
                  <div
                    key={entry.id}
                    className="p-2.5 bg-[#FFFBEB] flex flex-wrap items-center gap-2 text-xs"
                  >
                    <input
                      type="text"
                      value={editWord}
                      onChange={(e) => setEditWord(e.target.value)}
                      className="w-28 sm:w-36 px-2 py-1 text-xs font-bold border border-[#D97706] rounded bg-white"
                      placeholder="Từ gốc"
                    />
                    <span className="text-[#94A3B8]">→</span>
                    <input
                      type="text"
                      value={editReading}
                      onChange={(e) => setEditReading(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveEdit();
                        }
                      }}
                      className="flex-1 min-w-[140px] px-2 py-1 text-xs border border-[#D97706] rounded bg-white"
                      placeholder="Cách đọc"
                    />
                    <label className="inline-flex items-center gap-1 text-[11px] text-[#475569] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editMatchCase}
                        onChange={(e) => setEditMatchCase(e.target.checked)}
                        className="accent-[#A61B24]"
                      />
                      <span>[Aa]</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleSaveEdit}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#059669] hover:bg-[#047857] text-white text-[11px] font-bold cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      <span>Lưu</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="p-1 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                      title="Hủy sửa"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[#F8FAFC] transition-colors"
                >
                  <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-bold text-[#0F172A] font-mono">{entry.word}</span>
                    <span className="text-[#94A3B8]">→</span>
                    <span className="text-[#0F766E] font-medium">{entry.reading}</span>
                    {entry.matchCase && (
                      <span
                        className="text-[10px] font-semibold text-[#64748B]"
                        title="Phân biệt chữ HOA/thường"
                      >
                        [HOA/thường]
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStartEdit(entry)}
                      className="p-1.5 rounded-md text-[#64748B] hover:text-[#0F766E] hover:bg-[#F0FDFA] cursor-pointer"
                      title="Sửa cách đọc"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(entry.id)}
                      className="p-1.5 rounded-md text-[#64748B] hover:text-[#A61B24] hover:bg-[#FEF2F2] cursor-pointer"
                      title="Xóa khỏi từ điển"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Khung kiểm tra nhanh: Gõ thử câu để xem giọng AI sẽ đọc thành chữ gì */}
      <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-[11px] font-bold text-[#334155]">
            Kiểm tra nhanh văn bản sẽ được đọc thành gì:
          </label>
          {testInput && (
            <button
              type="button"
              onClick={() => setTestInput('')}
              className="text-[11px] text-[#64748B] hover:text-[#A61B24] cursor-pointer"
            >
              Xóa câu thử
            </button>
          )}
        </div>
        <input
          type="text"
          value={testInput}
          onChange={(e) => setTestInput(e.target.value)}
          placeholder="Gõ thử câu VD: UBND TP.HCM gửi file PDF 50MB qua Zalo [nghỉ 1s] bằng ChatGPT..."
          className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A]"
        />
        {previewResult && (
          <div className="text-xs bg-white border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#1E293B] leading-relaxed">
            <span className="font-bold text-[#0F766E] mr-1.5">AI sẽ đọc:</span>
            <span>{previewResult}</span>
          </div>
        )}
      </div>
    </div>
  );
}
