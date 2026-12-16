import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import JSZip from "jszip";
import { GoogleGenAI, Type } from "@google/genai";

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
        model: "gemini-4-hydrogen",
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

  // 3b. API Chuyển văn bản thành giọng nói (Gemini TTS & Giọng nhân bản, kèm tốc độ & cao độ)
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

      const activeModel = isClonedVoice ? "gemini-3.8-flash-tts" : "gemini-3.8-flash-lite-tts";
      const targetVoice = (isClonedVoice ? baseVoiceName : voiceName) || "Charon";
      const spd = typeof speed === "number" ? speed : 1.0;
      const ptc = typeof pitch === "number" ? pitch : 0;

      const paceHint =
        spd < 0.92
          ? "Speak slightly slowly and deliberately."
          : spd > 1.08
          ? "Speak slightly briskly with crisp articulation."
          : "Steady natural broadcast pace.";
      const pitchHint =
        ptc <= -2
          ? "Use a deeper, lower resonance."
          : ptc >= 2
          ? "Use a brighter, slightly higher pitch."
          : "";

      const combinedStyle = [
        isClonedVoice ? clonedStylePrompt || "Natural Vietnamese speaker" : "",
        style || "Trang nghiêm, rõ ràng, chuẩn phát thanh viên quân đội Việt Nam",
        paceHint,
        pitchHint,
      ]
        .filter(Boolean)
        .join(". ");

      const response = await ttsAi.models.generateContent({
        model: activeModel,
        contents: [
          {
            role: "user",
            parts: [
              {
                text: text.trim().slice(0, 1800),
                speechMetadata: {
                  style: combinedStyle,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: targetVoice,
              },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: "Dịch vụ giọng nói không trả về dữ liệu âm thanh." });
        return;
      }

      res.json({ audioBase64: base64Audio, mimeType: "audio/wav" });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3c. Proxy an toàn hỗ trợ phát Radio Online (.m3u8 / audio stream) nếu máy chủ phát chặn CORS
  app.get("/api/radio/proxy", async (req, res) => {
    try {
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

      const upstream = await fetch(parsedUrl.toString(), {
        headers: { "User-Agent": "Mozilla/5.0" },
      });
      if (!upstream.ok || !upstream.body) {
        res.status(upstream.status || 502).json({ error: "Không thể kết nối luồng radio nguồn." });
        return;
      }

      const contentType = upstream.headers.get("content-type") || "application/octet-stream";
      res.setHeader("Content-Type", contentType);
      res.setHeader("Access-Control-Allow-Origin", "*");

      // Nếu là playlist m3u8 thì viết lại các đường dẫn tương đối qua proxy
      if (
        contentType.includes("mpegurl") ||
        parsedUrl.pathname.toLowerCase().endsWith(".m3u8")
      ) {
        const text = await upstream.text();
        const rewritten = text
          .split(/\r?\n/)
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith("#")) return line;
            try {
              const abs = new URL(trimmed, parsedUrl).toString();
              return `/api/radio/proxy?url=${encodeURIComponent(abs)}`;
            } catch {
              return line;
            }
          })
          .join("\n");
        res.send(rewritten);
        return;
      }

      const arrayBuf = await upstream.arrayBuffer();
      res.send(Buffer.from(arrayBuf));
    } catch (err) {
      res.status(502).json({ error: `Lỗi kết nối Radio Online: ${err instanceof Error ? err.message : String(err)}` });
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

      const hfBase = "https://huggingface.co/diffusionstudio/piper-voices/resolve/main";
      const upstreamUrl = ext === "onnx" ? `${hfBase}/${relOnnxPath}` : `${hfBase}/${relOnnxPath}.json`;
      const upstream = await fetch(upstreamUrl, {
        headers: { "User-Agent": "TroLyTruyenThanh-OfflineTTS/1.0" },
      });
      if (!upstream.ok) {
        res.status(502).json({
          error: `Không thể tải mô hình giọng đọc (${upstream.status}). Nếu đang mất mạng, hãy dùng giọng đã lưu sẵn trên máy hoặc chế độ Giọng thiết bị Offline.`,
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
  });
}

startServer();
