import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { AnimatePresence, motion } from 'motion/react';
import {
  Disc3,
  Download,
  Mic,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  SkipForward,
  Sliders,
  Square,
  Trash2,
  Upload,
  Volume2,
  Waves,
} from 'lucide-react';
import { BroadcastAudioItem, RadioStation } from '../types';
import {
  startWasmHlsAacRadio,
  supportsNativeHlsAac,
  WasmHlsRadioController,
} from '../utils/hlsAacWasmPlayer';

interface RadioBroadcastPanelProps {
  broadcastQueue: BroadcastAudioItem[];
  onAddQueueItem: (item: BroadcastAudioItem) => void;
  onRemoveQueueItem: (id: string) => void;
  onClearQueue?: () => void;
  stations: RadioStation[];
  onAddStation: (station: RadioStation) => void;
  onRemoveStation: (id: string) => void;
  onGoToTts?: () => void;
  onGoToStudio?: () => void;
}

const SMOOTH_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

type QueueFilter = 'all' | 'studio' | 'tts' | 'upload';

function inferOrigin(item: BroadcastAudioItem): 'studio' | 'tts' | 'upload' {
  if (item.origin) return item.origin;
  const lbl = item.sourceLabel.toLowerCase();
  if (lbl.includes('phòng thu') || lbl.includes('dựng') || lbl.includes('master')) return 'studio';
  if (lbl.includes('tts') || lbl.includes('mục 1') || lbl.includes('giọng')) return 'tts';
  return 'upload';
}

function originMeta(origin: 'studio' | 'tts' | 'upload') {
  if (origin === 'studio') {
    return { label: 'Phòng thu', textClass: 'text-[#A61B24]' };
  }
  if (origin === 'tts') {
    return { label: 'Giọng đọc Mục 1', textClass: 'text-[#A05A0E]' };
  }
  return { label: 'Tệp tải lên', textClass: 'text-[#116B55]' };
}

export function RadioBroadcastPanel({
  broadcastQueue,
  onAddQueueItem,
  onRemoveQueueItem,
  onClearQueue,
  stations,
  onAddStation,
  onRemoveStation,
  onGoToTts,
  onGoToStudio,
}: RadioBroadcastPanelProps) {
  const [subTab, setSubTab] = useState<'bulletin' | 'radio'>('bulletin');
  const [originFilter, setOriginFilter] = useState<QueueFilter>('all');
  const [confirmClearQueue, setConfirmClearQueue] = useState(false);

  // Phần A: Phát tin đã làm
  const [activeTrackId, setActiveTrackId] = useState<string | null>(null);
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [deckVolume, setDeckVolume] = useState(100);
  const [deckTime, setDeckTime] = useState(0);
  const [deckDuration, setDeckDuration] = useState(0);
  const deckAudioRef = useRef<HTMLAudioElement | null>(null);
  const localFileInputRef = useRef<HTMLInputElement | null>(null);

  // Phần B: Phát Radio Online
  const [selectedStationId, setSelectedStationId] = useState<string>(stations[0]?.id || 'vov1');
  const [isRadioPlaying, setIsRadioPlaying] = useState(false);
  const [isRadioPaused, setIsRadioPaused] = useState(false);
  const [isRadioConnecting, setIsRadioConnecting] = useState(false);
  const [radioStatus, setRadioStatus] = useState<string>('Sẵn sàng kết nối kênh phát thanh trực tuyến');
  const [radioError, setRadioError] = useState<string>('');
  const [radioVolume, setRadioVolume] = useState(90);
  const [useProxyFallback, setUseProxyFallback] = useState(true);
  const [newStationName, setNewStationName] = useState('');
  const [newStationUrl, setNewStationUrl] = useState('');
  const radioAudioRef = useRef<HTMLAudioElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const wasmRadioRef = useRef<WasmHlsRadioController | null>(null);
  const radioSessionIdRef = useRef(0);

  const filteredQueue = useMemo(() => {
    if (originFilter === 'all') return broadcastQueue;
    return broadcastQueue.filter((item) => inferOrigin(item) === originFilter);
  }, [broadcastQueue, originFilter]);

  const counts = useMemo(() => {
    let studio = 0;
    let tts = 0;
    let upload = 0;
    for (const item of broadcastQueue) {
      const o = inferOrigin(item);
      if (o === 'studio') studio++;
      else if (o === 'tts') tts++;
      else upload++;
    }
    return { all: broadcastQueue.length, studio, tts, upload };
  }, [broadcastQueue]);

  const activeTrackIndex = useMemo(() => {
    if (!activeTrackId) return broadcastQueue.length > 0 ? 0 : -1;
    const idx = broadcastQueue.findIndex((i) => i.id === activeTrackId);
    return idx >= 0 ? idx : broadcastQueue.length > 0 ? 0 : -1;
  }, [broadcastQueue, activeTrackId]);

  const currentTrack = activeTrackIndex >= 0 ? broadcastQueue[activeTrackIndex] : null;
  const activeStation = stations.find((s) => s.id === selectedStationId) ?? stations[0] ?? null;

  useEffect(() => {
    if (deckAudioRef.current) {
      deckAudioRef.current.volume = Math.max(0, Math.min(1, deckVolume / 100));
    }
  }, [deckVolume]);

  useEffect(() => {
    const vol01 = Math.max(0, Math.min(1, radioVolume / 100));
    if (radioAudioRef.current) {
      radioAudioRef.current.volume = vol01;
    }
    if (wasmRadioRef.current) {
      wasmRadioRef.current.setVolume(vol01);
    }
  }, [radioVolume]);

  useEffect(() => {
    return () => {
      radioSessionIdRef.current++;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (wasmRadioRef.current) {
        wasmRadioRef.current.stop();
        wasmRadioRef.current = null;
      }
    };
  }, []);

  const formatTime = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  };

  const handlePlayItem = (item: BroadcastAudioItem) => {
    if (!deckAudioRef.current) return;
    setActiveTrackId(item.id);
    deckAudioRef.current.src = item.audioUrl;
    deckAudioRef.current.currentTime = 0;
    deckAudioRef.current
      .play()
      .then(() => setIsBroadcasting(true))
      .catch(() => setIsBroadcasting(false));
  };

  const handlePlayTrackAt = (index: number) => {
    const item = broadcastQueue[index];
    if (item) handlePlayItem(item);
  };

  const handleDeckEnded = () => {
    if (activeTrackIndex >= 0 && activeTrackIndex < broadcastQueue.length - 1) {
      handlePlayTrackAt(activeTrackIndex + 1);
    } else if (isLooping && broadcastQueue.length > 0) {
      handlePlayTrackAt(0);
    } else {
      setIsBroadcasting(false);
    }
  };

  const handleUploadLocalAudio = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      const url = URL.createObjectURL(file);
      onAddQueueItem({
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: file.name.replace(/\.[^.]+$/, ''),
        sourceLabel: 'Tệp tải lên từ máy',
        audioUrl: url,
        origin: 'upload',
        createdAt: new Date().toISOString().slice(11, 16),
      });
    });
    e.target.value = '';
  };

  const teardownRadioEngines = () => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (wasmRadioRef.current) {
      wasmRadioRef.current.stop();
      wasmRadioRef.current = null;
    }
    if (radioAudioRef.current) {
      radioAudioRef.current.pause();
      radioAudioRef.current.removeAttribute('src');
      radioAudioRef.current.load();
    }
  };

  const stopRadioStream = () => {
    radioSessionIdRef.current++;
    teardownRadioEngines();
    setIsRadioPlaying(false);
    setIsRadioPaused(false);
    setIsRadioConnecting(false);
    setRadioStatus('Đã dừng phát Radio Online');
  };

  const handlePauseOrResumeRadio = async () => {
    if (wasmRadioRef.current) {
      if (isRadioPaused) {
        await wasmRadioRef.current.resume();
        setIsRadioPaused(false);
        setIsRadioPlaying(true);
        setRadioStatus(`Đang phát trực tiếp: ${activeStation?.name || ''}`);
      } else {
        await wasmRadioRef.current.pause();
        setIsRadioPaused(true);
        setIsRadioPlaying(false);
        setRadioStatus(`Đang tạm dừng: ${activeStation?.name || ''}`);
      }
      return;
    }

    const audioEl = radioAudioRef.current;
    if (!audioEl) return;
    if (isRadioPaused) {
      try {
        await audioEl.play();
        setIsRadioPaused(false);
        setIsRadioPlaying(true);
        setRadioStatus(`Đang phát trực tiếp: ${activeStation?.name || ''}`);
      } catch {
        if (activeStation) void startRadioStream(activeStation);
      }
    } else if (isRadioPlaying) {
      audioEl.pause();
      setIsRadioPaused(true);
      setIsRadioPlaying(false);
      setRadioStatus(`Đang tạm dừng: ${activeStation?.name || ''}`);
    }
  };

  const startRadioStream = async (station: RadioStation, preferProxy = useProxyFallback) => {
    const sessionId = ++radioSessionIdRef.current;
    teardownRadioEngines();

    setRadioError('');
    setIsRadioPaused(false);
    setIsRadioPlaying(false);
    setIsRadioConnecting(true);
    setRadioStatus(`Đang kết nối ${station.name}...`);

    const candidateUrls = [station.streamUrl, ...(station.fallbackUrls || [])].filter(Boolean);
    const vol01 = Math.max(0, Math.min(1, radioVolume / 100));
    const isHttpsPage = typeof window !== 'undefined' && window.location.protocol === 'https:';
    const isElectronApp = typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent || '');
    const nativeHlsAacOk = supportsNativeHlsAac();
    let lastFailReason = '';

    const tryCandidate = async (urlIdx: number, viaProxy: boolean, forceWasmHls: boolean): Promise<void> => {
      if (radioSessionIdRef.current !== sessionId) return;
      const rawUrl = candidateUrls[urlIdx];
      if (!rawUrl) {
        setIsRadioConnecting(false);
        setIsRadioPlaying(false);
        setRadioStatus('Kết nối luồng phát thất bại');
        setRadioError(
          `Không thể tiếp sóng kênh này${
            lastFailReason ? ` (${lastFailReason})` : ''
          }. Kiểm tra kết nối Internet của máy hoặc thử chuyển sang kênh FM Hà Nội (MP3) / đài khác.`
        );
        return;
      }

      const mustProxy = viaProxy || isElectronApp || (isHttpsPage && rawUrl.startsWith('http://'));
      const effectiveUrl = mustProxy ? `/api/radio/proxy?url=${encodeURIComponent(rawUrl)}` : rawUrl;
      const isHls = rawUrl.toLowerCase().includes('.m3u8');

      let stepAdvanced = false;
      const tryNextStep = (reason?: string) => {
        if (stepAdvanced || radioSessionIdRef.current !== sessionId) return;
        stepAdvanced = true;
        if (reason) lastFailReason = reason;
        teardownRadioEngines();
        if (!mustProxy) {
          void tryCandidate(urlIdx, true, forceWasmHls);
        } else if (isHls && !forceWasmHls) {
          // Rơi về bộ giải mã AAC WASM tích hợp (đặc biệt dành cho bản Windows .exe)
          void tryCandidate(urlIdx, true, true);
        } else {
          void tryCandidate(urlIdx + 1, preferProxy, false);
        }
      };

      // 1. Luồng HLS (.m3u8) sử dụng WASM FAAD2 khi chạy trên Electron .exe hoặc trình duyệt thiếu codec AAC gốc
      if (isHls && (forceWasmHls || !nativeHlsAacOk)) {
        try {
          const proxiedUrl = `/api/radio/proxy?url=${encodeURIComponent(rawUrl)}`;
          const controller = await startWasmHlsAacRadio({
            proxiedManifestUrl: proxiedUrl,
            initialVolume01: vol01,
            onPlaying: () => {
              if (radioSessionIdRef.current !== sessionId) return;
              setIsRadioConnecting(false);
              setIsRadioPlaying(true);
              setIsRadioPaused(false);
              setRadioStatus(`Đang phát trực tiếp: ${station.name}`);
            },
            onStatus: (msg) => {
              if (radioSessionIdRef.current !== sessionId) return;
              setRadioStatus(msg);
            },
            onError: (msg) => {
              if (radioSessionIdRef.current !== sessionId) return;
              lastFailReason = msg;
              void tryCandidate(urlIdx + 1, true, true);
            },
          });
          if (radioSessionIdRef.current !== sessionId) {
            controller.stop();
            return;
          }
          wasmRadioRef.current = controller;
        } catch (err) {
          lastFailReason = err instanceof Error ? err.message : String(err);
          void tryCandidate(urlIdx + 1, true, true);
        }
        return;
      }

      const audioEl = radioAudioRef.current;
      if (!audioEl) {
        setIsRadioConnecting(false);
        return;
      }
      audioEl.volume = vol01;

      // 2. Luồng HLS (.m3u8) phát gốc qua hls.js trên trình duyệt hỗ trợ AAC, có bộ giám sát tự chuyển sang WASM AAC nếu treo
      if (isHls && Hls.isSupported()) {
        let playingStarted = false;
        const watchdog = window.setTimeout(() => {
          if (!playingStarted && radioSessionIdRef.current === sessionId) {
            tryNextStep('hết thời gian đệm luồng HLS');
          }
        }, 7000);

        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          manifestLoadingTimeOut: 9000,
          fragLoadingTimeOut: 10000,
        });
        hlsRef.current = hls;

        audioEl.onerror = () => {
          window.clearTimeout(watchdog);
          if (!playingStarted) tryNextStep('trình duyệt không giải mã được luồng HLS');
        };
        audioEl.onplaying = () => {
          playingStarted = true;
          window.clearTimeout(watchdog);
          if (radioSessionIdRef.current !== sessionId) return;
          setIsRadioConnecting(false);
          setIsRadioPlaying(true);
          setIsRadioPaused(false);
          setRadioStatus(`Đang phát trực tiếp: ${station.name}`);
        };

        hls.loadSource(effectiveUrl);
        hls.attachMedia(audioEl);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (radioSessionIdRef.current !== sessionId) return;
          audioEl.play().catch(() => {
            window.clearTimeout(watchdog);
            if (radioSessionIdRef.current !== sessionId) return;
            tryNextStep('chuyển sang bộ giải mã AAC tích hợp');
          });
        });
        hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (radioSessionIdRef.current !== sessionId) return;
          const isCodecIssue =
            data.details === Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR ||
            data.details === Hls.ErrorDetails.BUFFER_ADD_CODEC_ERROR ||
            data.details === Hls.ErrorDetails.BUFFER_APPENDING_ERROR;
          if (data.fatal || isCodecIssue) {
            window.clearTimeout(watchdog);
            tryNextStep(data.details);
          }
        });
        return;
      }

      // 3. Luồng trực tiếp MP3 / Icecast / Safari Native HLS
      let mp3Started = false;
      const mp3Watchdog = window.setTimeout(() => {
        if (!mp3Started && radioSessionIdRef.current === sessionId) {
          tryNextStep('hết thời gian chờ kết nối luồng MP3');
        }
      }, 9000);

      audioEl.onerror = () => {
        window.clearTimeout(mp3Watchdog);
        if (radioSessionIdRef.current !== sessionId) return;
        tryNextStep('không mở được luồng MP3');
      };
      audioEl.onplaying = () => {
        mp3Started = true;
        window.clearTimeout(mp3Watchdog);
        if (radioSessionIdRef.current !== sessionId) return;
        setIsRadioConnecting(false);
        setIsRadioPlaying(true);
        setIsRadioPaused(false);
        setRadioStatus(`Đang phát trực tiếp: ${station.name}`);
      };
      audioEl.src = effectiveUrl;
      audioEl.load();
      audioEl
        .play()
        .then(() => {
          mp3Started = true;
          window.clearTimeout(mp3Watchdog);
          if (radioSessionIdRef.current !== sessionId) return;
          setIsRadioConnecting(false);
          setIsRadioPlaying(true);
          setIsRadioPaused(false);
          setRadioStatus(`Đang phát trực tiếp: ${station.name}`);
        })
        .catch(() => {
          window.clearTimeout(mp3Watchdog);
          if (radioSessionIdRef.current !== sessionId) return;
          tryNextStep('không thể bắt đầu phát luồng trực tiếp');
        });
    };

    await tryCandidate(0, preferProxy, isElectronApp);
  };

  const handleAddCustomStation = () => {
    if (!newStationName.trim() || !newStationUrl.trim()) return;
    const station: RadioStation = {
      id: `custom-${Date.now()}`,
      name: newStationName.trim(),
      description: 'Kênh phát thanh trực tuyến tự thêm',
      streamUrl: newStationUrl.trim(),
      isCustom: true,
    };
    onAddStation(station);
    setSelectedStationId(station.id);
    setNewStationName('');
    setNewStationUrl('');
  };

  return (
    <div className="space-y-5">
      {/* Thẻ audio tiếp sóng Radio đặt cố định ngoài subTab để chuyển tab không bị ngắt tiếng */}
      <audio ref={radioAudioRef} playsInline className="hidden" />

      {/* Thanh chuyển chế độ Phát tin đã làm / Radio Online */}
      <div className="bg-white border border-[#E6E1D8] rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F2EFE8] rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab('bulletin')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              subTab === 'bulletin'
                ? 'bg-[#A61B24] text-white shadow-sm'
                : 'text-[#5C534D] hover:text-[#1F1A17]'
            }`}
          >
            <Waves className="w-4 h-4" />
            <span>Phát các file đã làm ({broadcastQueue.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('radio')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              subTab === 'radio'
                ? 'bg-[#116B55] text-white shadow-sm'
                : 'text-[#5C534D] hover:text-[#1F1A17]'
            }`}
          >
            <Radio className="w-4 h-4" />
            <span>Tiếp sóng Radio Online ({stations.length} kênh)</span>
          </button>
        </div>

        {(isBroadcasting || isRadioPlaying) && (
          <div className="text-xs font-semibold text-[#A61B24] flex items-center gap-2 pr-1">
            <Disc3 className="w-4 h-4 text-[#B46910] animate-spin shrink-0" />
            <span className="truncate max-w-[300px]">
              {isBroadcasting
                ? `Đang phát: ${currentTrack?.title || 'Chương trình'}`
                : `Đang tiếp sóng: ${activeStation?.name || ''}`}
            </span>
          </div>
        )}
      </div>

      <AnimatePresence mode="wait">
        {subTab === 'bulletin' ? (
          <motion.div
            key="tab-bulletin"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: SMOOTH_EASE }}
            className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start"
          >
            {/* Bàn điều khiển phát sóng */}
            <section className="xl:col-span-5 bg-white border border-[#E6E1D8] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#F0ECE4]">
                <h2 className="text-sm font-bold text-[#1F1A17]">Bàn điều khiển phát sóng</h2>
                <button
                  type="button"
                  onClick={() => setIsLooping((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                    isLooping
                      ? 'bg-[#FDF8EE] border-[#DFB350] text-[#8C530A]'
                      : 'border-[#DDD6CA] text-[#5C534D] hover:bg-[#F7F5F0]'
                  }`}
                >
                  <Repeat className="w-3.5 h-3.5" />
                  <span>{isLooping ? 'Lặp danh sách: Bật' : 'Lặp danh sách: Tắt'}</span>
                </button>
              </div>

              <div className="rounded-2xl bg-[#241B19] border border-[#D4A44C]/45 text-white p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="font-semibold text-[#F5D67B] flex items-center gap-2">
                    <Disc3 className={`w-4 h-4 ${isBroadcasting ? 'animate-spin text-[#4ADE80]' : 'text-[#F5D67B]'}`} />
                    <span>{isBroadcasting ? 'Đang phát sóng ra loa' : 'Sẵn sàng phát sóng'}</span>
                  </div>
                  {currentTrack && (
                    <span className="font-mono tabular-nums text-[#D8CEC3]">
                      {activeTrackIndex + 1} / {broadcastQueue.length}
                    </span>
                  )}
                </div>

                <div>
                  <div className="text-base font-bold text-[#FFFDF9] truncate">
                    {currentTrack ? currentTrack.title : 'Chưa có tệp âm thanh nào'}
                  </div>
                  <div className="text-xs text-[#D8CEC3] truncate mt-1">
                    {currentTrack
                      ? `${currentTrack.sourceLabel} · Lưu lúc ${currentTrack.createdAt}`
                      : 'Chọn tệp từ danh sách bên phải hoặc nạp MP3/WAV từ máy tính.'}
                  </div>
                </div>

                {/* Cột hiển thị mức sóng âm trực quan */}
                <div className="h-9 rounded-xl bg-black/30 border border-white/10 px-3 flex items-end justify-between gap-1 py-1.5">
                  {Array.from({ length: 24 }, (_, idx) => {
                    const heightPct = isBroadcasting
                      ? 25 + ((idx * 37 + Math.floor(deckTime * 10)) % 70)
                      : 12;
                    return (
                      <div
                        key={idx}
                        style={{ height: `${heightPct}%` }}
                        className={`flex-1 rounded-sm transition-all duration-150 ${
                          isBroadcasting
                            ? idx > 19
                              ? 'bg-[#EF4444]'
                              : idx > 14
                              ? 'bg-[#F59E0B]'
                              : 'bg-[#34D399]'
                            : 'bg-white/15'
                        }`}
                      />
                    );
                  })}
                </div>

                <audio
                  ref={deckAudioRef}
                  src={currentTrack?.audioUrl}
                  onTimeUpdate={() => setDeckTime(deckAudioRef.current?.currentTime ?? 0)}
                  onLoadedMetadata={() => setDeckDuration(deckAudioRef.current?.duration ?? 0)}
                  onEnded={handleDeckEnded}
                />

                <div className="space-y-1">
                  <input
                    type="range"
                    min={0}
                    max={deckDuration || 0}
                    step={0.1}
                    value={deckTime}
                    disabled={!currentTrack}
                    onChange={(e) => {
                      const t = Number(e.target.value);
                      setDeckTime(t);
                      if (deckAudioRef.current) deckAudioRef.current.currentTime = t;
                    }}
                    className="w-full accent-[#F5D67B] cursor-pointer"
                  />
                  <div className="flex justify-between text-xs font-mono text-[#E8DFD3] tabular-nums">
                    <span>{formatTime(deckTime)}</span>
                    <span>{formatTime(deckDuration)}</span>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!currentTrack}
                    onClick={() => {
                      if (!deckAudioRef.current || !currentTrack) return;
                      if (!deckAudioRef.current.src) deckAudioRef.current.src = currentTrack.audioUrl;
                      deckAudioRef.current
                        .play()
                        .then(() => setIsBroadcasting(true))
                        .catch(() => {});
                    }}
                    className="inline-flex items-center justify-center gap-1 py-2.5 rounded-xl bg-[#F5D67B] hover:bg-[#FCE59A] text-[#3B0C0F] text-xs font-bold disabled:opacity-40 cursor-pointer transition-colors"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Phát</span>
                  </button>
                  <button
                    type="button"
                    disabled={!currentTrack || !isBroadcasting}
                    onClick={() => {
                      deckAudioRef.current?.pause();
                      setIsBroadcasting(false);
                    }}
                    className="inline-flex items-center justify-center gap-1 py-2.5 rounded-xl bg-white/12 text-white text-xs font-semibold hover:bg-white/20 disabled:opacity-40 cursor-pointer transition-colors"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>Tạm dừng</span>
                  </button>
                  <button
                    type="button"
                    disabled={!currentTrack}
                    onClick={() => {
                      if (deckAudioRef.current) {
                        deckAudioRef.current.pause();
                        deckAudioRef.current.currentTime = 0;
                      }
                      setDeckTime(0);
                      setIsBroadcasting(false);
                    }}
                    className="inline-flex items-center justify-center gap-1 py-2.5 rounded-xl bg-white/12 text-white text-xs font-semibold hover:bg-white/20 disabled:opacity-40 cursor-pointer transition-colors"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Dừng</span>
                  </button>
                  <button
                    type="button"
                    disabled={broadcastQueue.length < 2}
                    onClick={() => {
                      const nextIdx = (activeTrackIndex + 1) % broadcastQueue.length;
                      handlePlayTrackAt(nextIdx);
                    }}
                    className="inline-flex items-center justify-center gap-1 py-2.5 rounded-xl bg-white/12 text-white text-xs font-semibold hover:bg-white/20 disabled:opacity-40 cursor-pointer transition-colors"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    <span>Tin tiếp</span>
                  </button>
                </div>
              </div>

              {/* Âm lượng đầu ra */}
              <div className="p-4 rounded-xl bg-[#F8F6F1] border border-[#EAE4D9]">
                <div className="flex justify-between text-xs mb-1.5 tabular-nums">
                  <span className="text-[#4A423D] font-semibold flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4 text-[#A61B24]" />
                    <span>Âm lượng phát ra loa</span>
                  </span>
                  <span className="font-bold text-[#A61B24] font-mono">{deckVolume}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={deckVolume}
                  onChange={(e) => setDeckVolume(Number(e.target.value))}
                  className="w-full accent-[#A61B24] cursor-pointer"
                />
              </div>
            </section>

            {/* Danh sách các file đã làm sẵn sàng phát */}
            <section className="xl:col-span-7 bg-white border border-[#E6E1D8] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#F0ECE4]">
                <div>
                  <h2 className="text-sm font-bold text-[#1F1A17]">
                    Danh sách tệp sẵn sàng phát sóng ({broadcastQueue.length})
                  </h2>
                  <p className="text-xs text-[#6B615A] mt-0.5">
                    Tự động đồng bộ từ Phòng thu, Giọng đọc Mục 01 và tệp tải từ máy tính.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={localFileInputRef}
                    type="file"
                    accept="audio/*,.mp3,.wav,.m4a,.ogg"
                    multiple
                    onChange={handleUploadLocalAudio}
                    className="hidden"
                  />
                  {broadcastQueue.length > 0 && onClearQueue && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!confirmClearQueue) {
                          setConfirmClearQueue(true);
                          window.setTimeout(() => setConfirmClearQueue(false), 4000);
                          return;
                        }
                        if (deckAudioRef.current) {
                          deckAudioRef.current.pause();
                          deckAudioRef.current.currentTime = 0;
                        }
                        setIsBroadcasting(false);
                        setDeckTime(0);
                        setActiveTrackId(null);
                        onClearQueue();
                        setConfirmClearQueue(false);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors whitespace-nowrap border ${
                        confirmClearQueue
                          ? 'bg-[#A61B24] border-[#A61B24] text-white'
                          : 'bg-[#FDF4F4] border-[#E9C6C8] text-[#A61B24] hover:bg-[#A61B24] hover:text-white'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{confirmClearQueue ? 'Bấm lần nữa để xóa hết' : 'Xóa tất cả'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => localFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#A61B24] hover:bg-[#8C151D] text-white text-xs font-bold cursor-pointer shadow-sm transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#F8DC7C]" />
                    <span>Nạp MP3 / WAV từ máy</span>
                  </button>
                </div>
              </div>

              {/* Bộ lọc nguồn file */}
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F2EFE8] rounded-xl">
                {(
                  [
                    { id: 'all', label: `Tất cả (${counts.all})` },
                    { id: 'studio', label: `Phòng thu (${counts.studio})` },
                    { id: 'tts', label: `Giọng đọc Mục 1 (${counts.tts})` },
                    { id: 'upload', label: `Tệp tải lên (${counts.upload})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setOriginFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      originFilter === tab.id
                        ? 'bg-white text-[#1F1A17] shadow-sm'
                        : 'text-[#6B615A] hover:text-[#1F1A17]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {filteredQueue.length === 0 ? (
                <div className="py-12 px-5 text-center border border-dashed border-[#DDD6CA] rounded-2xl bg-[#FAF8F4] space-y-3.5">
                  <div className="text-sm font-bold text-[#1F1A17]">
                    {broadcastQueue.length === 0
                      ? 'Chưa có tệp âm thanh nào trong danh sách phát.'
                      : 'Không có tệp nào thuộc nhóm nguồn đang lọc.'}
                  </div>
                  <p className="text-xs text-[#6B615A] max-w-md mx-auto leading-relaxed">
                    Hãy chuyển văn bản thành giọng nói ở Mục 01, dựng chương trình tại Phòng thu Mục 02, hoặc nạp trực tiếp tệp MP3/WAV từ máy tính.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {onGoToTts && (
                      <button
                        type="button"
                        onClick={onGoToTts}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#A61B24] text-white text-xs font-bold hover:bg-[#8C151D] cursor-pointer"
                      >
                        <Mic className="w-3.5 h-3.5" />
                        <span>Mở Mục 01 Tạo giọng</span>
                      </button>
                    )}
                    {onGoToStudio && (
                      <button
                        type="button"
                        onClick={onGoToStudio}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#DDD6CA] bg-white text-[#1F1A17] text-xs font-bold hover:border-[#B46910] hover:text-[#9A550C] cursor-pointer"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>Mở Mục 02 Phòng thu</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="border border-[#EAE4D9] rounded-xl divide-y divide-[#F0ECE4] max-h-[420px] overflow-y-auto bg-white">
                  {filteredQueue.map((item, idx) => {
                    const isCurrent = currentTrack?.id === item.id;
                    const o = inferOrigin(item);
                    const meta = originMeta(o);
                    return (
                      <div
                        key={item.id}
                        className={`p-4 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 transition-colors ${
                          isCurrent ? 'bg-[#FDF8EE]' : 'hover:bg-[#FAF8F4]'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="text-sm font-bold text-[#1F1A17] truncate">{item.title}</div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#6B615A] tabular-nums">
                            <span className="font-mono font-semibold text-[#5C534D]">#{idx + 1}</span>
                            <span aria-hidden="true">·</span>
                            <span className={`font-semibold ${meta.textClass}`}>{meta.label}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.createdAt}</span>
                            {item.durationSec ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{formatTime(item.durationSec)}</span>
                              </>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handlePlayItem(item)}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                              isCurrent && isBroadcasting
                                ? 'bg-[#116B55] text-white'
                                : 'bg-[#A61B24] text-white hover:bg-[#8C151D]'
                            }`}
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>{isCurrent && isBroadcasting ? 'Đang phát' : 'Phát'}</span>
                          </button>
                          <a
                            href={item.audioUrl}
                            download={`${item.title.replace(/[^\w\s-]/g, '').replace(/\s+/g, '_') || 'ban_tin'}.mp3`}
                            title="Tải tệp âm thanh MP3 xuống máy"
                            className="p-2 rounded-lg border border-[#DDD6CA] text-[#5C534D] hover:bg-[#F7F5F0] hover:text-[#1F1A17] transition-colors"
                          >
                            <Download className="w-4 h-4" />
                          </a>
                          <button
                            type="button"
                            onClick={() => onRemoveQueueItem(item.id)}
                            title="Xóa khỏi danh sách phát"
                            className="p-2 rounded-lg border border-[#F0D0CE] text-[#B42318] hover:bg-[#FEF2F2] cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </motion.div>
        ) : (
          /* PHÁT RADIO ONLINE */
          <motion.div
            key="tab-radio"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: SMOOTH_EASE }}
            className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start"
          >
            <section className="xl:col-span-5 bg-white border border-[#E6E1D8] rounded-2xl p-5 sm:p-6 space-y-4">
              <h2 className="text-sm font-bold text-[#1F1A17] pb-3 border-b border-[#F0ECE4]">
                Bộ thu &amp; Tiếp sóng Radio Online
              </h2>

              <div className="rounded-2xl bg-[#16362E] border border-[#D4A44C]/45 text-white p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#F5D67B]">
                  <span>
                    {isRadioConnecting
                      ? 'Đang dò và kết nối luồng sóng...'
                      : isRadioPlaying
                      ? 'Đang tiếp sóng trực tuyến'
                      : isRadioPaused
                      ? 'Đang tạm dừng tiếp sóng'
                      : 'Chờ kết nối đài phát'}
                  </span>
                  {activeStation?.formatTag && (
                    <span className="px-2 py-0.5 rounded bg-white/12 text-[10px] font-bold tracking-wide text-[#CCE6DD]">
                      {activeStation.formatTag}
                    </span>
                  )}
                </div>
                <div className="text-base font-bold truncate">{activeStation?.name || 'Chọn kênh phát thanh'}</div>
                <div className="text-xs text-[#CCE6DD] truncate">{radioStatus}</div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {isRadioPlaying || isRadioPaused ? (
                    <button
                      type="button"
                      onClick={() => void handlePauseOrResumeRadio()}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#F5D67B] hover:bg-[#FCE59A] text-[#1A2E28] text-xs font-bold cursor-pointer transition-colors"
                    >
                      {isRadioPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                      <span>{isRadioPaused ? 'Tiếp tục nghe' : 'Tạm dừng'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!activeStation || isRadioConnecting}
                      onClick={() => activeStation && void startRadioStream(activeStation)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#F5D67B] hover:bg-[#FCE59A] text-[#1A2E28] text-xs font-bold cursor-pointer transition-colors disabled:opacity-60"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{isRadioConnecting ? 'Đang kết nối...' : 'Bắt đầu nghe Radio'}</span>
                    </button>
                  )}

                  {(isRadioPlaying || isRadioPaused) && activeStation && (
                    <button
                      type="button"
                      onClick={() => void startRadioStream(activeStation)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/12 text-white text-xs font-semibold hover:bg-white/20 cursor-pointer transition-colors"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>Kết nối lại</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={stopRadioStream}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/12 text-white text-xs font-semibold hover:bg-white/20 cursor-pointer transition-colors"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Dừng</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
                <label className="inline-flex items-center gap-2 text-[#5C534D] cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={useProxyFallback}
                    onChange={(e) => setUseProxyFallback(e.target.checked)}
                    className="accent-[#116B55]"
                  />
                  <span>Dùng cổng chuyển tiếp máy chủ (khi mạng chặn CORS)</span>
                </label>
              </div>

              <div className="p-4 rounded-xl bg-[#F4F9F7] border border-[#D5E8E1]">
                <div className="flex justify-between text-xs mb-1.5 tabular-nums">
                  <span className="text-[#1D4A3E] font-semibold">Âm lượng Radio Online</span>
                  <span className="font-bold text-[#116B55] font-mono">{radioVolume}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={radioVolume}
                  onChange={(e) => setRadioVolume(Number(e.target.value))}
                  className="w-full accent-[#116B55] cursor-pointer"
                />
              </div>

              {radioError && (
                <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#F5C2C0] text-xs font-medium text-[#B42318]">
                  {radioError}
                </div>
              )}
            </section>

            <section className="xl:col-span-7 bg-white border border-[#E6E1D8] rounded-2xl p-5 sm:p-6 space-y-4">
              <h2 className="text-sm font-bold text-[#1F1A17] pb-3 border-b border-[#F0ECE4]">
                Danh sách kênh Phát thanh Trực tuyến
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {stations.map((st) => {
                  const selected = st.id === activeStation?.id;
                  return (
                    <div
                      key={st.id}
                      className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                        selected
                          ? 'border-[#116B55] bg-[#F4FAF7]'
                          : 'border-[#EAE4D9] bg-[#FAF8F4] hover:bg-white'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#1F1A17] truncate">{st.name}</div>
                        <div className="text-xs text-[#6B615A] truncate mt-0.5">{st.description}</div>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStationId(st.id);
                            void startRadioStream(st);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#116B55] text-white text-xs font-bold hover:bg-[#0D5241] cursor-pointer transition-colors"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>{selected && isRadioPlaying ? 'Đang phát' : 'Mở kênh này'}</span>
                        </button>
                        {st.isCustom && (
                          <button
                            type="button"
                            onClick={() => onRemoveStation(st.id)}
                            className="text-xs font-semibold text-[#B42318] hover:underline cursor-pointer"
                          >
                            Xóa kênh
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-[#F0ECE4] pt-4 space-y-2.5">
                <div className="text-xs font-bold text-[#1F1A17]">
                  Thêm kênh Radio Online mới (HLS .m3u8 / MP3 / Icecast)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={newStationName}
                    onChange={(e) => setNewStationName(e.target.value)}
                    placeholder="Tên đài (VD: VOV / Kênh Radio...)"
                    className="sm:col-span-4 px-3 py-2 text-xs border border-[#DDD6CA] rounded-lg bg-[#FDFCFA] focus:bg-white"
                  />
                  <input
                    type="url"
                    value={newStationUrl}
                    onChange={(e) => setNewStationUrl(e.target.value)}
                    placeholder="https://.../playlist.m3u8 hoặc link stream MP3"
                    className="sm:col-span-6 px-3 py-2 text-xs border border-[#DDD6CA] rounded-lg bg-[#FDFCFA] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomStation}
                    disabled={!newStationName.trim() || !newStationUrl.trim()}
                    className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#116B55] hover:bg-[#0D5241] text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm</span>
                  </button>
                </div>
              </div>
            </section>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
