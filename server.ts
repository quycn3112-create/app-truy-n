import express from "express";
import fs from "fs";
import http from "http";
import https from "https";
import { createRequire } from "module";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import JSZip from "jszip";
import { GoogleGenAI, Type } from "@google/genai";

const requireCjs = createRequire(import.meta.url);
const { synthesizeFreeNeuralVietnamese, prewarmClonedVoiceReference, warmupBingNeuralToken } = requireCjs("./electron/neural-tts.cjs") as {
  synthesizeFreeNeuralVietnamese: (opts: {
    text: string;
    voiceId?: string;
    gender?: "Nam" | "Nữ";
    speed?: number;
    pitchSemitones?: number;
    isClonedVoice?: boolean;
    referenceId?: string;
    referenceAudioBase64?: string;
    referenceAudioMime?: string;
    referenceText?: string;
  }) => Promise<{
    audioBase64: string;
    mimeType: string;
    engine: string;
    engineLabel?: string;
    sampleRate: number;
    clonedReal?: boolean;
    speedApplied?: boolean;
    refId?: string;
  }>;
  prewarmClonedVoiceReference: (opts: {
    referenceAudioBase64?: string;
    referenceAudioMime?: string;
  }) => Promise<{ warmed: boolean; cached?: boolean; deduped?: boolean; refId?: string }>;
  warmupBingNeuralToken: () => Promise<{ warmed: boolean }>;
};

const { createEmbeddedGpuManager } = requireCjs("./electron/gpu-manager.cjs") as {
  createEmbeddedGpuManager: (opts?: {
    isElectron?: boolean;
    scriptPath?: string;
    workDir?: string;
    port?: number;
  }) => {
    getStatus: () => Promise<Record<string, unknown>>;
    setupAndStart: (opts?: { gpuMode?: string; forceRestart?: boolean }) => Promise<Record<string, unknown>>;
    autoEnableAndStart: () => void;
    autoStartIfInstalled: () => void;
    stop: (userDisabled?: boolean) => void;
    isReady: () => boolean;
    trySynthesizeViaLocalGpu: (payload: Record<string, unknown>) => Promise<{
      audioBase64: string;
      mimeType: string;
      engine: string;
      engineLabel?: string;
      sampleRate: number;
      clonedReal?: boolean;
      speedApplied?: boolean;
      refId?: string;
    } | null>;
    tryPrewarmViaLocalGpu: (payload: Record<string, unknown>) => Promise<unknown>;
  };
};

dotenv.config();
if (!process.env.OPENAI_API_KEY?.trim().startsWith("sk-")) {
  const localEnvPath = path.resolve(process.cwd(), ".env");
  if (fs.existsSync(localEnvPath)) {
    const parsedEnv = dotenv.parse(fs.readFileSync(localEnvPath));
    if (parsedEnv.OPENAI_API_KEY?.trim()) {
      process.env.OPENAI_API_KEY = parsedEnv.OPENAI_API_KEY.trim();
    }
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const embeddedGpuManager = createEmbeddedGpuManager({
  isElectron: false,
  scriptPath: path.resolve(__dirname, "local-gpu-engine", "gpu_voice_server.py"),
  workDir: path.resolve(__dirname, "local-gpu-engine"),
  port: 8787,
});
embeddedGpuManager.autoEnableAndStart();
process.once("exit", () => embeddedGpuManager.stop(false));
process.once("SIGINT", () => {
  embeddedGpuManager.stop(false);
  process.exit(0);
});
process.once("SIGTERM", () => {
  embeddedGpuManager.stop(false);
  process.exit(0);
});

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const PYTHON_PROJECT_DIR = path.resolve(__dirname, "tro_ly_truyen_thanh_ai");

const BINARY_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".gif", ".ico", ".jfif", ".webp", ".wav", ".mp3"]);

interface ProjectFileEntry {
  path: string;
  size: number;
  lines: number;
  content: string;
  isBinary: boolean;
  fullPath: string;
}

function collectPythonProjectFiles(dir: string, baseDir: string): ProjectFileEntry[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: ProjectFileEntry[] = [];

  for (const entry of entries) {
    if (entry.name === "__pycache__" || entry.name === ".venv" || entry.name === "dist" || entry.name === "build") {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectPythonProjectFiles(fullPath, baseDir));
    } else {
      const relPath = path.relative(baseDir, fullPath).replace(/\\/g, "/");
      const ext = path.extname(entry.name).toLowerCase();
      const isBinary = BINARY_EXTENSIONS.has(ext);
      const stat = fs.statSync(fullPath);
      const content = isBinary ? "" : fs.readFileSync(fullPath, "utf-8");
      results.push({
        path: relPath,
        size: stat.size,
        lines: isBinary ? 0 : content.split(/\r?\n/).length,
        content,
        isBinary,
        fullPath,
      });
    }
  }
  return results.sort((a, b) => a.path.localeCompare(b.path));
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (!process.env.GEMINI_API_KEY) {
    return { status: 400, message: "Chưa cấu hình GEMINI_API_KEY trong Secrets của môi trường." };
  }
  if (lower.includes("403") || lower.includes("permission_denied")) {
    return { status: 403, message: "API Key không có quyền truy cập hoặc chưa hợp lệ (403)." };
  }
  if (lower.includes("429") || lower.includes("resource_exhausted")) {
    return { status: 429, message: "Vượt quá hạn mức yêu cầu (429). Vui lòng thử lại sau ít phút." };
  }
  return { status: 500, message: `Lỗi xử lý AI: ${msg}` };
}

async function callOpenAiJson(systemInstruction: string, userPrompt: string): Promise<Record<string, unknown>> {
  const openAiKey = (process.env.OPENAI_API_KEY || "").trim();
  if (!openAiKey) {
    const err = new Error(
      "Chưa cấu hình OPENAI_API_KEY trong Secrets để sử dụng ChatGPT Biên tập. Vui lòng thêm OPENAI_API_KEY vào cấu hình Secrets."
    );
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const resp = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${openAiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemInstruction },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.35,
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    error?: { message?: string };
    choices?: Array<{ message?: { content?: string } }>;
  };
  if (!resp.ok) {
    const rawMsg = data.error?.message || resp.statusText || "";
    const lower = rawMsg.toLowerCase();
    let message = `Lỗi ChatGPT API (${resp.status}): ${rawMsg}`;
    if (resp.status === 401 || lower.includes("incorrect api key") || lower.includes("invalid_api_key")) {
      message = "OpenAI API Key (ChatGPT) không hợp lệ hoặc đã hết hạn. Vui lòng cập nhật lại OPENAI_API_KEY.";
    } else if (resp.status === 429 && (lower.includes("credit") || lower.includes("quota") || lower.includes("billing"))) {
      message =
        "Tài khoản OpenAI API Key hiện đã hết số dư (credits) hoặc vượt hạn mức. Vui lòng nạp thêm credit tại platform.openai.com/settings/organization/billing để tiếp tục dùng ChatGPT Biên tập.";
    }
    const err = new Error(message);
    (err as Error & { statusCode?: number }).statusCode = resp.status >= 400 && resp.status < 500 ? resp.status : 502;
    throw err;
  }

  const content = data.choices?.[0]?.message?.content?.trim() || "{}";
  return JSON.parse(content) as Record<string, unknown>;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "15mb" }));

  // 1. API Biên tập & Tổng hợp tin tức phát thanh (Sử dụng ChatGPT / OpenAI)
  const handleEditNews = async (req: express.Request, res: express.Response) => {
    try {
      const { sources, mode, lengthMode } = req.body as {
        sources?: Array<{ name: string; content: string }>;
        mode?: string;
        lengthMode?: string;
      };

      const validSources = (sources ?? []).filter((s) => s.content?.trim());
      if (validSources.length === 0) {
        res.status(400).json({ error: "Vui lòng nhập ít nhất một nội dung nguồn." });
        return;
      }

      const joined = validSources
        .map((s, idx) => `--- NGUỒN ${idx + 1}: ${s.name || "Tài liệu"} ---\n${s.content.trim()}`)
        .join("\n\n");

      const systemInstruction =
        "Bạn là Biên tập viên Phát thanh giàu kinh nghiệm. " +
        "Viết bằng văn phong báo chí phát thanh: trang nghiêm, chính xác, mạch lạc, dễ nghe, dễ hiểu. " +
        "Tuyệt đối KHÔNG tự ý bịa đặt số liệu, sự kiện, tên tổ chức hay nhân vật. " +
        "Mọi chi tiết còn thiếu hoặc chưa rõ phải đánh dấu trực tiếp bằng [CẦN KIỂM TRA: ...] và liệt kê vào check_notes. " +
        "Trả về JSON có đủ 5 khóa: title (chuỗi), intro (chuỗi), body (chuỗi), outro (chuỗi), check_notes (mảng chuỗi).";

      const userPrompt =
        `Chế độ biên tập: ${mode || "Tin hoạt động cơ sở"}\n` +
        `Độ dài yêu cầu: ${lengthMode || "Trung bình"}\n\n` +
        `Hãy phân tích, tổng hợp các nguồn dưới đây thành một bản tin truyền thanh hoàn chỉnh:\n\n${joined}`;

      const parsed = await callOpenAiJson(systemInstruction, userPrompt);
      res.json({
        title: String(parsed.title || ""),
        intro: String(parsed.intro || ""),
        body: String(parsed.body || ""),
        outro: String(parsed.outro || ""),
        check_notes: Array.isArray(parsed.check_notes) ? parsed.check_notes.map(String) : [],
      });
    } catch (err) {
      const statusCode = (err as Error & { statusCode?: number }).statusCode;
      if (statusCode) {
        res.status(statusCode).json({ error: err instanceof Error ? err.message : String(err) });
        return;
      }
      res.status(500).json({ error: `Lỗi ChatGPT Biên tập: ${err instanceof Error ? err.message : String(err)}` });
    }
  };

  app.post("/api/gemini/edit-news", handleEditNews);
  app.post("/api/ai/edit-news", handleEditNews);

  // 2. API Tự động sắp xếp chương trình & tạo lời dẫn chuyển tiếp (ChatGPT / OpenAI)
  const handleArrangeProgram = async (req: express.Request, res: express.Response) => {
    try {
      const { bulletins, programTitle } = req.body as {
        bulletins?: Array<{ id: string; category: string; title: string; body: string }>;
        programTitle?: string;
      };

      if (!bulletins || bulletins.length === 0) {
        res.status(400).json({ error: "Cần ít nhất một bản tin để sắp xếp chương trình." });
        return;
      }

      const summary = bulletins
        .map((b) => `- ID=${b.id} | Chuyên mục: ${b.category} | Tiêu đề: ${b.title} | Nội dung: ${b.body.slice(0, 220)}`)
        .join("\n");

      const systemInstruction =
        "Bạn là Tổng đạo diễn chương trình Phát thanh. Sắp xếp các bản tin theo trình tự phát sóng hợp lý " +
        "(Tin thời sự/hoạt động -> Giáo dục chính trị -> Câu chuyện truyền thống), " +
        "viết lời chào mở đầu, lời dẫn chuyển tiếp ngắn gọn trước từng tin và lời kết trang trọng. " +
        "Trả về JSON gồm: program_title, greeting_script, closing_script, ordered_items (mảng {id, slot_type, title, transition_before}).";

      const userPrompt =
        `Tên chương trình: ${programTitle || "Chương trình Phát thanh"}\n\n` +
        `Danh sách bản tin:\n${summary}`;

      const parsed = await callOpenAiJson(systemInstruction, userPrompt);
      res.json(parsed);
    } catch (err) {
      const statusCode = (err as Error & { statusCode?: number }).statusCode;
      if (statusCode) {
        res.status(statusCode).json({ error: err instanceof Error ? err.message : String(err) });
        return;
      }
      res.status(500).json({ error: `Lỗi ChatGPT sắp xếp chương trình: ${err instanceof Error ? err.message : String(err)}` });
    }
  };

  app.post("/api/gemini/arrange-program", handleArrangeProgram);
  app.post("/api/ai/arrange-program", handleArrangeProgram);

  // 3a. API Phân tích mẫu giọng nói người dùng để tạo hồ sơ nhân bản giọng (Voice Design)
  app.post("/api/gemini/analyze-voice", async (req, res) => {
    try {
      const { audioBase64, mimeType, voiceName, gender, region, referenceText } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        voiceName?: string;
        gender?: "Nam" | "Nữ";
        region?: string;
        referenceText?: string;
      };

      if (!audioBase64 || !mimeType) {
        res.status(400).json({ error: "Vui lòng tải lên tệp âm thanh hoặc ghi âm giọng mẫu." });
        return;
      }

      const audioPart = {
        inlineData: {
          mimeType,
          data: audioBase64,
        },
      };

      const promptText =
        `Tên giọng mẫu: ${voiceName || "Giọng phát thanh viên"}\n` +
        `Giới tính khai báo: ${gender || "Nam"}\n` +
        `Chất giọng vùng miền: ${region || "Miền Bắc"}\n` +
        `Lời thoại tham khảo (nếu có): ${referenceText || "(Chưa cung cấp)"}\n\n` +
        `Hãy lắng nghe kỹ đoạn âm thanh mẫu và phân tích chi tiết đặc trưng giọng nói này để tạo hồ sơ tổng hợp giọng đọc tương đồng:\n` +
        `1. baseVoice: chọn MỘT giọng nền phù hợp nhất trong 5 giá trị sau dựa trên giới tính và âm sắc: "Charon" (nam trầm ấm, nghiêm trang), "Fenrir" (nam khỏe, dứt khoát), "Puck" (nam trung, nhanh nhẹn), "Kore" (nữ truyền cảm, chuẩn phát thanh), "Zephyr" (nữ nhẹ nhàng, sáng).\n` +
        `2. acousticSummary: mô tả ngắn gọn 1-2 câu bằng tiếng Việt về cao độ, âm sắc, tốc độ, độ nhấn nhá của giọng mẫu.\n` +
        `3. stylePrompt: viết chỉ dẫn phong cách đọc ngắn gọn, cụ thể bằng tiếng Anh/tiếng Việt kết hợp (tối đa 45 từ) để mô phỏng sát cao độ, nhịp điệu, cách ngắt nghỉ và sắc thái của người nói mẫu khi đọc bản tin truyền thanh.\n` +
        `4. detectedTranscript: chép lại chính xác nội dung người nói đã đọc trong đoạn mẫu.`;

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: { parts: [audioPart, { text: promptText }] },
        config: {
          systemInstruction:
            "Bạn là kỹ sư âm thanh và chuyên gia phân tích giọng nói phát thanh Việt Nam. Trả về đúng định dạng JSON theo schema.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              baseVoice: {
                type: Type.STRING,
                enum: ["Charon", "Fenrir", "Kore", "Zephyr", "Puck"],
              },
              acousticSummary: { type: Type.STRING },
              stylePrompt: { type: Type.STRING },
              detectedTranscript: { type: Type.STRING },
            },
            required: ["baseVoice", "acousticSummary", "stylePrompt", "detectedTranscript"],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim());
      res.json(parsed);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3b. Bộ cấu hình 6 giọng đọc phát thanh tiếng Việt chuẩn phòng thu 24kHz (đã lọc bỏ giọng không chuẩn tiếng Việt)
  const STRICT_VI_ACCENT =
    "Bắt buộc đọc 100% tiếng Việt chuẩn của người Việt Nam bản địa, phát âm tròn vành rõ chữ đủ 6 thanh điệu tiếng Việt (ngang, huyền, sắc, hỏi, ngã, nặng), tuyệt đối không đọc lơ lớ giọng nước ngoài.";

  const STUDIO_VOICE_PROFILES: Record<
    string,
    { geminiVoice: string; gender: "Nam" | "Nữ"; style: string }
  > = {
    vi_vais_female: {
      geminiVoice: "Kore",
      gender: "Nữ",
      style: `${STRICT_VI_ACCENT} Giọng phát thanh viên nữ Việt Nam chuẩn Đài Tiếng nói Việt Nam, mượt mà, trang trọng, truyền cảm.`,
    },
    vi_25h_female: {
      geminiVoice: "Aoede",
      gender: "Nữ",
      style: `${STRICT_VI_ACCENT} Giọng phát thanh viên nữ Việt Nam trầm ấm, dịu dàng, truyền cảm, sâu lắng cho chuyên mục văn hóa.`,
    },
    vi_vivos_female_fast: {
      geminiVoice: "Zephyr",
      gender: "Nữ",
      style: `${STRICT_VI_ACCENT} Giọng phát thanh viên nữ Việt Nam sáng rõ, sắc nét, nhịp đọc gọn gàng chuyên nghiệp cho bản tin điểm tin nhanh.`,
    },
    vi_vivos_male_clear: {
      geminiVoice: "Fenrir",
      gender: "Nam",
      style: `${STRICT_VI_ACCENT} Giọng phát thanh viên nam Việt Nam chuẩn Đài Truyền hình Việt Nam, rõ ràng, dứt khoát, bản lĩnh cho bản tin thời sự.`,
    },
    vi_vivos_male_deep: {
      geminiVoice: "Charon",
      gender: "Nam",
      style: `${STRICT_VI_ACCENT} Giọng phát thanh viên nam Việt Nam trầm ấm, dày dặn, nghiêm trang, đĩnh đạc cho tin chính luận.`,
    },
    vi_vivos_male_command: {
      geminiVoice: "Orus",
      gender: "Nam",
      style: `${STRICT_VI_ACCENT} Giọng phát thanh viên nam Việt Nam vang dội, uy nghiêm, hùng hồn, trang trọng cho thông báo và tuyên truyền.`,
    },
  };

  function splitBroadcastTextForGemini(raw: string, maxChars = 2400): string[] {
    const clean = raw.replace(/\r\n/g, "\n").trim();
    if (!clean) return [];
    if (clean.length <= maxChars) return [clean];
    const paragraphs = clean.split(/\n+/).map((p) => p.trim()).filter(Boolean);
    const out: string[] = [];
    let buf = "";
    for (const para of paragraphs) {
      if (buf && buf.length + 2 + para.length <= maxChars) {
        buf += "\n\n" + para;
      } else if (!buf && para.length <= maxChars) {
        buf = para;
      } else {
        if (buf) {
          out.push(buf);
          buf = "";
        }
        if (para.length <= maxChars) {
          buf = para;
        } else {
          const sentences = para.split(/(?<=[.!?…])\s+/);
          for (const s of sentences) {
            if (!buf) buf = s;
            else if (buf.length + 1 + s.length <= maxChars) buf += " " + s;
            else {
              out.push(buf);
              buf = s;
            }
          }
        }
      }
    }
    if (buf) out.push(buf);
    return out;
  }

  function concatWavBuffers(wavs: Buffer[]): Buffer {
    if (wavs.length === 1) return wavs[0];
    const header = Buffer.from(wavs[0].subarray(0, 44));
    const pcmParts: Buffer[] = [];
    let totalDataLen = 0;
    for (const w of wavs) {
      const dataIdx = w.indexOf(Buffer.from("data"));
      const pcmStart = dataIdx >= 0 ? dataIdx + 8 : 44;
      const pcm = w.subarray(pcmStart);
      pcmParts.push(pcm);
      totalDataLen += pcm.length;
    }
    header.writeUInt32LE(36 + totalDataLen, 4);
    header.writeUInt32LE(totalDataLen, 40);
    return Buffer.concat([header, ...pcmParts]);
  }

  async function synthesizeGeminiStudioWav(params: {
    text: string;
    voiceName: string;
    style: string;
    preferFlagship?: boolean;
  }): Promise<Buffer> {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      throw new Error("Thiếu cấu hình máy chủ giọng đọc Gemini.");
    }
    const blocks = splitBroadcastTextForGemini(params.text, 2400);
    const modelOrder = params.preferFlagship
      ? ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"]
      : ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"];

    const wavBuffers: Buffer[] = [];
    for (const block of blocks) {
      let blockWav: Buffer | null = null;
      let lastErr: unknown = null;
      for (const model of modelOrder) {
        try {
          const interaction = await ttsAi.interactions.create({
            model,
            input: [
              {
                type: "text",
                text: block,
                annotations: [
                  {
                    type: "speech_metadata",
                    style: params.style,
                  },
                ],
              },
            ],
            response_format: { type: "audio" },
            generation_config: {
              speech_config: [
                {
                  language: "vi-VN",
                  voice: params.voiceName,
                },
              ],
            },
            store: false,
          });
          const b64 = interaction.output_audio?.data;
          if (b64) {
            blockWav = Buffer.from(b64, "base64");
            break;
          }
        } catch (err) {
          lastErr = err;
        }
      }
      if (!blockWav) {
        throw lastErr instanceof Error ? lastErr : new Error("Không nhận được dữ liệu âm thanh.");
      }
      wavBuffers.push(blockWav);
    }
    return concatWavBuffers(wavBuffers);
  }

  app.post("/api/tts/neural", async (req, res) => {
    try {
      const {
        text,
        voiceId,
        gender,
        speed,
        pitchSemitones,
        isClonedVoice,
        referenceId,
        referenceAudioBase64,
        referenceAudioMime,
        referenceText,
      } = req.body as {
        text?: string;
        voiceId?: string;
        gender?: "Nam" | "Nữ";
        speed?: number;
        pitchSemitones?: number;
        isClonedVoice?: boolean;
        referenceId?: string;
        referenceAudioBase64?: string;
        referenceAudioMime?: string;
        referenceText?: string;
      };

      const cleanText = String(text || "").trim();
      if (!cleanText) {
        res.status(400).json({ error: "Vui lòng nhập văn bản cần đọc." });
        return;
      }

      const safeText = cleanText.slice(0, 8000);
      const safeVoiceId = String(voiceId || "vi_vais_female");
      const citMaleIds = new Set([
        "vi_vieneu_haidang",
        "vi_vieneu_thienminh",
        "vi_vieneu_quangson",
        "vi_viettel_tienquan",
        "vi_viettel_baoquoc",
        "cit_minhduc",
        "cit_minhtriet",
        "cit_thientamduc",
        "cit_phamtuyen",
        "cit_thaison",
        "cit_xuanvinh",
        "cit_thanhbinh",
        "cit_ductri",
        "cit_quoctuan",
        "cit_adam",
      ]);
      const inferredMale = safeVoiceId.includes("male") || citMaleIds.has(safeVoiceId);
      const profile = STUDIO_VOICE_PROFILES[safeVoiceId];
      const effectiveGender: "Nam" | "Nữ" =
        gender === "Nam" || gender === "Nữ" ? gender : profile ? profile.gender : inferredMale ? "Nam" : "Nữ";
      const spd = typeof speed === "number" ? Math.max(0.75, Math.min(1.45, speed)) : 1.0;
      const ptc = typeof pitchSemitones === "number" ? Math.max(-5, Math.min(5, pitchSemitones)) : 0;

      const ttsInput = {
        text: safeText,
        voiceId: safeVoiceId,
        gender: effectiveGender,
        speed: spd,
        pitchSemitones: ptc,
        isClonedVoice: Boolean(isClonedVoice),
        referenceId: typeof referenceId === "string" ? referenceId : "",
        referenceAudioBase64: typeof referenceAudioBase64 === "string" ? referenceAudioBase64 : "",
        referenceAudioMime: typeof referenceAudioMime === "string" ? referenceAudioMime : "audio/wav",
        referenceText: typeof referenceText === "string" ? referenceText : "",
      };

      let result = null;
      if (embeddedGpuManager.isReady() && (ttsInput.isClonedVoice || Boolean((req.body as { useLocalGpu?: boolean })?.useLocalGpu))) {
        result = await embeddedGpuManager.trySynthesizeViaLocalGpu(ttsInput);
      }
      if (!result) {
        result = await synthesizeFreeNeuralVietnamese(ttsInput);
      }
      res.json(result);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "REF_CACHE_MISS") {
        res.status(409).json({ code: "REF_CACHE_MISS", error: "Cần gửi lại mẫu giọng." });
        return;
      }
      res.status(502).json({
        error: `Không thể tổng hợp giọng đọc tiếng Việt: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  // Làm ấm trước mẫu giọng thật vào RAM máy chủ & GPU tích hợp (chạy ngầm -> tăng tốc 3x)
  app.post("/api/tts/prewarm", async (req, res) => {
    try {
      const { referenceAudioBase64, referenceAudioMime } = req.body as {
        referenceAudioBase64?: string;
        referenceAudioMime?: string;
      };
      const prewarmPayload = {
        referenceAudioBase64: typeof referenceAudioBase64 === "string" ? referenceAudioBase64 : "",
        referenceAudioMime: typeof referenceAudioMime === "string" ? referenceAudioMime : "audio/wav",
      };
      if (embeddedGpuManager.isReady()) {
        embeddedGpuManager.tryPrewarmViaLocalGpu(prewarmPayload).catch(() => {});
      }
      const status = await prewarmClonedVoiceReference(prewarmPayload);
      res.json(status);
    } catch {
      res.json({ warmed: false });
    }
  });

  // Quản lý bộ tăng tốc GPU tích hợp sẵn trực tiếp trong app (khi chạy cục bộ trên máy cá nhân)
  app.get("/api/local-gpu-engine/status", async (_req, res) => {
    try {
      const status = await embeddedGpuManager.getStatus();
      res.json(status);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/local-gpu-engine/start", async (req, res) => {
    try {
      const { gpuMode, forceRestart } = (req.body || {}) as { gpuMode?: string; forceRestart?: boolean };
      embeddedGpuManager
        .setupAndStart({
          gpuMode: typeof gpuMode === "string" ? gpuMode : "auto",
          forceRestart: Boolean(forceRestart),
        })
        .catch(() => {});
      const status = await embeddedGpuManager.getStatus();
      res.json(status);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/local-gpu-engine/stop", async (_req, res) => {
    try {
      embeddedGpuManager.stop(true);
      const status = await embeddedGpuManager.getStatus();
      res.json(status);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Tải gói tăng tốc GPU cục bộ (hỗ trợ cả GPU tích hợp Intel/AMD DirectML & GPU rời NVIDIA CUDA)
  app.get("/api/local-gpu-engine/download", async (_req, res) => {
    try {
      const gpuDir = path.resolve(__dirname, "local-gpu-engine");
      const files = [
        "gpu_voice_server.py",
        "CAI_DAT_VA_CHAY_GPU.bat",
        "CAI_DAT_VA_CHAY_GPU.sh",
        "HUONG_DAN_GPU.txt",
      ];
      const zip = new JSZip();
      const folder = zip.folder("Bo_Tang_Toc_GPU_Giong_Noi");
      if (!folder) {
        res.status(500).json({ error: "Không thể tạo gói nén GPU." });
        return;
      }
      let added = 0;
      for (const fname of files) {
        const full = path.join(gpuDir, fname);
        if (fs.existsSync(full)) {
          folder.file(fname, fs.readFileSync(full));
          added++;
        }
      }
      if (added === 0) {
        res.status(404).json({ error: "Không tìm thấy bộ mã tăng tốc GPU." });
        return;
      }
      const zipBuffer = await zip.generateAsync({
        type: "nodebuffer",
        compression: "DEFLATE",
        compressionOptions: { level: 6 },
      });
      res.setHeader("Content-Type", "application/zip");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="Bo_Tang_Toc_GPU_Giong_Noi.zip"'
      );
      res.setHeader("Content-Length", String(zipBuffer.length));
      res.send(zipBuffer);
    } catch (err) {
      res.status(500).json({
        error: `Lỗi đóng gói bộ chạy GPU: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  // Giữ tương thích endpoint cũ /api/gemini/tts bằng Interactions API chuẩn mới
  app.post("/api/gemini/tts", async (req, res) => {
    try {
      const { text, voiceName, style, isClonedVoice, clonedStylePrompt, baseVoiceName, speed, pitch } = req.body as {
        text?: string;
        voiceName?: string;
        style?: string;
        isClonedVoice?: boolean;
        clonedStylePrompt?: string;
        baseVoiceName?: string;
        speed?: number;
        pitch?: number;
      };

      if (!text?.trim()) {
        res.status(400).json({ error: "Vui lòng nhập văn bản cần đọc." });
        return;
      }

      const targetVoice = (isClonedVoice ? baseVoiceName : voiceName) || "Kore";
      const spd = typeof speed === "number" ? speed : 1.0;
      const ptc = typeof pitch === "number" ? pitch : 0;
      const combinedStyle = [
        isClonedVoice ? clonedStylePrompt || "Giọng phát thanh viên tiếng Việt tự nhiên" : "",
        style || "Trang nghiêm, rõ ràng, chuẩn phát thanh viên Việt Nam",
        spd < 0.92 ? "Đọc chậm rãi, rõ từng chữ." : spd > 1.08 ? "Đọc nhanh gọn, dứt khoát." : "",
        ptc <= -2 ? "Giọng trầm ấm." : ptc >= 2 ? "Giọng thanh sáng." : "",
      ]
        .filter(Boolean)
        .join(" ");

      const wavBuf = await synthesizeGeminiStudioWav({
        text: text.trim().slice(0, 4800),
        voiceName: targetVoice,
        style: combinedStyle,
        preferFlagship: Boolean(isClonedVoice),
      });

      res.json({ audioBase64: wavBuf.toString("base64"), mimeType: "audio/wav" });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3c. Proxy an toàn hỗ trợ phát Radio Online (.m3u8 / MP3 / Icecast stream)
  const rewriteM3u8Playlist = (text: string, finalUrl: string): string =>
    text
      .split(/\r?\n/)
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return line;
        if (trimmed.startsWith("#")) {
          return line.replace(/URI="([^"]+)"/g, (match, uriVal: string) => {
            try {
              const abs = new URL(uriVal, finalUrl).toString();
              return `URI="/api/radio/proxy?url=${encodeURIComponent(abs)}"`;
            } catch {
              return match;
            }
          });
        }
        try {
          const abs = new URL(trimmed, finalUrl).toString();
          return `/api/radio/proxy?url=${encodeURIComponent(abs)}`;
        } catch {
          return line;
        }
      })
      .join("\n");

  const proxyRadioViaNodeHttp = (
    targetUrl: string,
    res: express.Response,
    redirectsLeft = 5
  ): Promise<void> =>
    new Promise((resolve, reject) => {
      let currentUrl: URL;
      try {
        currentUrl = new URL(targetUrl);
      } catch {
        reject(new Error("Đường dẫn stream không hợp lệ."));
        return;
      }

      const client = currentUrl.protocol === "https:" ? https : http;
      const upstreamReq = client.request(
        currentUrl,
        {
          method: "GET",
          insecureHTTPParser: true,
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            Accept: "*/*",
            Connection: "keep-alive",
            "Icy-MetaData": "0",
          },
          ...(currentUrl.protocol === "https:" ? { rejectUnauthorized: false } : {}),
        },
        (upstreamRes) => {
          // Hủy timeout kết nối ngay khi đã nhận header để luồng MP3 phát trực tiếp không bao giờ bị ngắt sau 15 giây
          upstreamReq.setTimeout(0);
          const status = upstreamRes.statusCode || 502;
          const location = upstreamRes.headers.location;
          if ([301, 302, 303, 307, 308].includes(status) && location && redirectsLeft > 0) {
            upstreamRes.resume();
            try {
              const nextUrl = new URL(location, currentUrl).toString();
              proxyRadioViaNodeHttp(nextUrl, res, redirectsLeft - 1).then(resolve, reject);
            } catch (err) {
              reject(err);
            }
            return;
          }

          if (status < 200 || status >= 300) {
            upstreamRes.resume();
            reject(new Error(`Luồng radio nguồn phản hồi HTTP ${status}`));
            return;
          }

          const finalUrl = currentUrl.toString();
          const rawCt = upstreamRes.headers["content-type"];
          const contentType = Array.isArray(rawCt) ? rawCt[0] : rawCt || "application/octet-stream";
          const lowerCt = contentType.toLowerCase();
          const lowerPath = currentUrl.pathname.toLowerCase();

          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Cache-Control", "no-cache, no-store");
          res.setHeader("X-Accel-Buffering", "no");

          if (lowerCt.includes("mpegurl") || lowerPath.endsWith(".m3u8")) {
            const chunks: Buffer[] = [];
            upstreamRes.on("data", (chunk: Buffer) => chunks.push(chunk));
            upstreamRes.on("end", () => {
              if (!res.headersSent) {
                const text = Buffer.concat(chunks).toString("utf-8");
                const rewritten = rewriteM3u8Playlist(text, finalUrl);
                res.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
                res.send(rewritten);
              }
              resolve();
            });
            upstreamRes.on("error", reject);
            return;
          }

          res.setHeader("Content-Type", contentType);
          const contentLength = upstreamRes.headers["content-length"];
          if (contentLength) {
            res.setHeader("Content-Length", contentLength);
          }
          res.flushHeaders();

          res.on("close", () => {
            try {
              upstreamReq.destroy();
              upstreamRes.destroy();
            } catch {
              // ignore
            }
          });
          upstreamRes.on("error", () => {
            if (!res.writableEnded) res.end();
            resolve();
          });
          upstreamRes.on("end", () => resolve());
          upstreamRes.pipe(res);
        }
      );

      upstreamReq.setTimeout(15000, () => {
        upstreamReq.destroy(new Error("Hết thời gian kết nối luồng radio nguồn."));
      });
      upstreamReq.on("error", reject);
      res.on("close", () => {
        if (!res.writableEnded) {
          try {
            upstreamReq.destroy();
          } catch {
            // ignore
          }
        }
      });
      upstreamReq.end();
    });

  app.get("/api/radio/proxy", async (req, res) => {
    const abortController = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const rawUrl = String(req.query.url || "").trim();
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: "Đường dẫn stream không hợp lệ." });
      return;
    }
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      res.status(400).json({ error: "Chỉ hỗ trợ giao thức HTTP/HTTPS." });
      return;
    }

    try {
      const upstream = await fetch(parsedUrl.toString(), {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          Accept: "*/*",
        },
        redirect: "follow",
        signal: abortController.signal,
      });
      if (!upstream.ok || !upstream.body) {
        throw new Error(`HTTP ${upstream.status}`);
      }

      const finalUrl = upstream.url || parsedUrl.toString();
      const contentType = upstream.headers.get("content-type") || "application/octet-stream";
      const lowerCt = contentType.toLowerCase();
      const lowerPath = new URL(finalUrl).pathname.toLowerCase();

      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Cache-Control", "no-cache, no-store");

      if (lowerCt.includes("mpegurl") || lowerPath.endsWith(".m3u8")) {
        const text = await upstream.text();
        const rewritten = rewriteM3u8Playlist(text, finalUrl);
        res.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
        res.send(rewritten);
        return;
      }

      res.setHeader("Content-Type", contentType);
      const contentLength = upstream.headers.get("content-length");
      if (contentLength) {
        res.setHeader("Content-Length", contentLength);
      }

      const { Readable } = await import("stream");
      const nodeStream = Readable.fromWeb(upstream.body as unknown as import("stream/web").ReadableStream);
      nodeStream.on("error", () => {
        if (!res.writableEnded) res.end();
      });
      res.on("close", () => {
        try {
          nodeStream.destroy();
        } catch {
          // ignore
        }
      });
      nodeStream.pipe(res);
    } catch (fetchErr) {
      if (abortController.signal.aborted || res.headersSent) return;
      try {
        await proxyRadioViaNodeHttp(parsedUrl.toString(), res);
      } catch (fallbackErr) {
        if (abortController.signal.aborted || res.headersSent) return;
        const msg =
          fallbackErr instanceof Error
            ? fallbackErr.message
            : fetchErr instanceof Error
            ? fetchErr.message
            : String(fallbackErr);
        res.status(502).json({ error: `Lỗi kết nối Radio Online: ${msg}` });
      }
    }
  });

  // 3d. Proxy + Bộ nhớ đệm đĩa cục bộ cho mô hình giọng đọc AI Offline tiếng Việt (100% miễn phí)
  const OFFLINE_TTS_MODEL_PATHS: Record<string, string> = {
    "vi_VN-vivos-x_low": "vi/vi_VN/vivos/x_low/vi_VN-vivos-x_low.onnx",
    "vi_VN-vais1000-medium": "vi/vi_VN/vais1000/medium/vi_VN-vais1000-medium.onnx",
    "vi_VN-25hours_single-low": "vi/vi_VN/25hours_single/low/vi_VN-25hours_single-low.onnx",
  };
  const TTS_CACHE_DIR = path.resolve(process.cwd(), ".tts-cache");

  app.get("/api/offline-tts/model/:modelId/:ext", async (req, res) => {
    try {
      const modelId = String(req.params.modelId || "").trim();
      const ext = String(req.params.ext || "").trim().toLowerCase();
      const relOnnxPath = OFFLINE_TTS_MODEL_PATHS[modelId];
      if (!relOnnxPath || (ext !== "onnx" && ext !== "json")) {
        res.status(404).json({ error: "Không tìm thấy mô hình giọng đọc Offline yêu cầu." });
        return;
      }

      const fileName = ext === "onnx" ? `${modelId}.onnx` : `${modelId}.onnx.json`;
      const localPath = path.join(TTS_CACHE_DIR, fileName);
      const contentType = ext === "json" ? "application/json; charset=utf-8" : "application/octet-stream";

      // Nếu đã lưu sẵn trên ổ đĩa cục bộ -> phục vụ ngay lập tức (Offline 100%, không cần Internet)
      if (fs.existsSync(localPath)) {
        const stat = fs.statSync(localPath);
        if (stat.size > 0) {
          res.setHeader("Content-Type", contentType);
          res.setHeader("Content-Length", String(stat.size));
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          res.setHeader("X-TTS-Cache", "DISK-HIT");
          fs.createReadStream(localPath).pipe(res);
          return;
        }
      }

      const hfBases = [
        "https://huggingface.co/diffusionstudio/piper-voices/resolve/main",
        "https://huggingface.co/rhasspy/piper-voices/resolve/main",
      ];
      let upstream: Response | null = null;
      let lastStatus = 502;
      for (const hfBase of hfBases) {
        const upstreamUrl = ext === "onnx" ? `${hfBase}/${relOnnxPath}` : `${hfBase}/${relOnnxPath}.json`;
        try {
          const resp = await fetch(upstreamUrl, {
            headers: { "User-Agent": "TroLyTruyenThanh-PiperTTS/1.0" },
          });
          if (resp.ok) {
            upstream = resp;
            break;
          }
          lastStatus = resp.status;
        } catch {
          // Thử mirror kế tiếp
        }
      }
      if (!upstream) {
        res.status(502).json({
          error: `Không thể tải mô hình AI Piper TTS (${lastStatus}). Nếu đang mất mạng, hệ thống sẽ tự dùng giọng Piper VIVOS đã đóng gói sẵn.`,
        });
        return;
      }

      const contentLen = upstream.headers.get("content-length");
      res.setHeader("Content-Type", contentType);
      if (contentLen) res.setHeader("Content-Length", contentLen);
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.setHeader("X-TTS-Cache", "STREAM");

      let tmpPath: string | null = null;
      let fileStream: fs.WriteStream | null = null;
      try {
        fs.mkdirSync(TTS_CACHE_DIR, { recursive: true });
        tmpPath = `${localPath}.${Date.now()}.tmp`;
        fileStream = fs.createWriteStream(tmpPath);
      } catch {
        tmpPath = null;
        fileStream = null;
      }

      if (upstream.body) {
        const reader = upstream.body.getReader();
        let ok = true;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              const chunk = Buffer.from(value);
              if (fileStream) fileStream.write(chunk);
              if (!res.write(chunk)) {
                await new Promise<void>((resolve) => res.once("drain", resolve));
              }
            }
          }
        } catch {
          ok = false;
        } finally {
          if (fileStream) {
            await new Promise<void>((resolve) => fileStream!.end(() => resolve()));
            if (ok && tmpPath && fs.existsSync(tmpPath)) {
              try {
                fs.renameSync(tmpPath, localPath);
              } catch {
                // ignore rename race
              }
            } else if (tmpPath && fs.existsSync(tmpPath)) {
              try {
                fs.unlinkSync(tmpPath);
              } catch {
                // ignore
              }
            }
          }
          res.end();
        }
        return;
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      if (fileStream && tmpPath) {
        fileStream.end(buf, () => {
          try {
            fs.renameSync(tmpPath!, localPath);
          } catch {
            // ignore
          }
        });
      }
      res.send(buf);
    } catch (err) {
      res.status(502).json({
        error: `Lỗi tải mô hình giọng đọc Offline: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  // 4. API liệt kê mã nguồn Desktop Python PySide6
  app.get("/api/desktop-project/files", (_req, res) => {
    const textFiles = collectPythonProjectFiles(PYTHON_PROJECT_DIR, PYTHON_PROJECT_DIR)
      .filter((f) => !f.isBinary)
      .map(({ path: filePath, size, lines, content }) => ({ path: filePath, size, lines, content }));
    res.json({
      projectName: "tro_ly_truyen_thanh_ai",
      totalFiles: textFiles.length,
      totalLines: textFiles.reduce((acc, f) => acc + f.lines, 0),
      files: textFiles,
    });
  });

  // 5. API tải toàn bộ dự án Python thành file .zip
  app.get("/api/desktop-project/download", async (_req, res) => {
    try {
      const files = collectPythonProjectFiles(PYTHON_PROJECT_DIR, PYTHON_PROJECT_DIR);
      const zip = new JSZip();
      const rootFolder = zip.folder("tro_ly_truyen_thanh_ai");
      if (rootFolder) {
        for (const f of files) {
          rootFolder.file(f.path, f.isBinary ? fs.readFileSync(f.fullPath) : f.content);
        }
      }
      const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", 'attachment; filename="tro_ly_truyen_thanh_ai.zip"');
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: `Không thể tạo file nén dự án: ${String(err)}` });
    }
  });

  // Phục vụ tường minh các tệp mô hình giọng nói Offline (/tts-engine/*) với đúng Content-Type nhị phân
  const ttsEngineMimeMap: Record<string, string> = {
    ".wasm": "application/wasm",
    ".data": "application/octet-stream",
    ".onnx": "application/octet-stream",
    ".json": "application/json; charset=utf-8",
  };
  app.use("/tts-engine", (req, res) => {
    const cleanRel = path.normalize(decodeURIComponent(req.path || "")).replace(/^([/\\])+/, "");
    const searchRoots = [
      path.resolve(__dirname, "public", "tts-engine"),
      path.resolve(__dirname, "dist", "tts-engine"),
    ];
    for (const rootDir of searchRoots) {
      const candidate = path.join(rootDir, cleanRel);
      if (!candidate.startsWith(rootDir)) {
        res.status(403).send("Forbidden");
        return;
      }
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const ext = path.extname(candidate).toLowerCase();
        const stat = fs.statSync(candidate);
        res.setHeader("Content-Type", ttsEngineMimeMap[ext] || "application/octet-stream");
        res.setHeader("Content-Length", String(stat.size));
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        if (req.method === "HEAD") {
          res.status(200).end();
          return;
        }
        fs.createReadStream(candidate).pipe(res);
        return;
      }
    }
    res.status(404).type("text/plain").send("Not Found");
  });

  // Phục vụ Vite trong môi trường phát triển hoặc dist/ trong production
  if (process.env.NODE_ENV === "production" && fs.existsSync(path.resolve(__dirname, "dist"))) {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  const PORT = 3000;
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Tro Ly Truyen Thanh AI server listening on http://localhost:${PORT}`);
    warmupBingNeuralToken().catch(() => {});
  });
}

startServer();
