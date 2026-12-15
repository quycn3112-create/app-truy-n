"""Dịch vụ tích hợp Gemini AI & ChatGPT (OpenAI) cho biên tập tin tức và dựng chương trình truyền thanh quân đội."""

from __future__ import annotations

import json
import re
import socket
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from app.config import DEFAULT_GEMINI_MODEL, DEFAULT_OPENAI_MODEL, LENGTH_MODES


class GeminiServiceError(Exception):
    """Lỗi nghiệp vụ hoặc kết nối khi làm việc với AI API."""


@dataclass
class EditedBulletinResult:
    title: str
    intro: str
    body: str
    outro: str
    check_notes: List[str] = field(default_factory=list)


@dataclass
class ArrangedProgramItem:
    bulletin_id: int
    slot_type: str
    title: str
    transition_before: str
    reason: str = ""


@dataclass
class ArrangedProgramResult:
    program_title: str
    greeting_script: str
    closing_script: str
    ordered_items: List[ArrangedProgramItem] = field(default_factory=list)


def _translate_gemini_error(exc: Exception) -> str:
    """Chuyển đổi lỗi kỹ thuật sang thông báo tiếng Việt rõ ràng cho người dùng."""
    msg = str(exc)
    lower = msg.lower()
    if isinstance(exc, socket.gaierror) or any(
        k in lower for k in ("connection", "timeout", "timed out", "network", "name or service", "nodename")
    ):
        return (
            "Không thể kết nối tới máy chủ AI. Vui lòng kiểm tra kết nối Internet "
            "hoặc cấu hình tường lửa/proxy tại đơn vị."
        )
    if "api_key_invalid" in lower or "api key not valid" in lower or "400" in lower and "key" in lower:
        return "API Key không hợp lệ. Vui lòng kiểm tra lại khóa API trong mục Cài đặt."
    if "401" in lower or "incorrect api key" in lower or "invalid_api_key" in lower:
        return "OpenAI API Key (ChatGPT) không hợp lệ hoặc đã hết hạn. Vui lòng kiểm tra lại trong Cài đặt."
    if "403" in lower or "permission_denied" in lower:
        return "API Key không có quyền truy cập mô hình này hoặc đã bị vô hiệu hóa (403)."
    if "429" in lower or "resource_exhausted" in lower or "quota" in lower:
        return "API Key đã vượt quá hạn mức sử dụng (Quota 429). Vui lòng thử lại sau ít phút."
    if "404" in lower or "not_found" in lower:
        return "Không tìm thấy mô hình AI được cấu hình. Vui lòng kiểm tra lại tên mô hình trong Cài đặt."
    return f"Lỗi khi gọi AI API: {msg}"


def _extract_json_block(raw_text: str) -> Dict[str, Any]:
    """Trích xuất an toàn khối JSON từ phản hồi của mô hình."""
    text = (raw_text or "").strip()
    if not text:
        raise GeminiServiceError("AI trả về nội dung rỗng.")
    fence_match = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, re.DOTALL)
    if fence_match:
        text = fence_match.group(1)
    else:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end != -1 and end > start:
            text = text[start : end + 1]
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise GeminiServiceError(f"Không thể phân tích kết quả JSON từ AI: {exc}") from exc


class GeminiService:
    """Lớp gọi ChatGPT (OpenAI) phục vụ biên tập phát thanh."""

    def __init__(
        self,
        api_key: str = "",
        model: str = DEFAULT_GEMINI_MODEL,
        provider: str = "chatgpt",
        openai_api_key: str = "",
        openai_model: str = DEFAULT_OPENAI_MODEL,
    ) -> None:
        self.api_key = (api_key or "").strip()
        self.model = (model or DEFAULT_GEMINI_MODEL).strip()
        self.provider = (provider or "chatgpt").strip().lower()
        self.openai_api_key = (openai_api_key or "").strip()
        self.openai_model = (openai_model or DEFAULT_OPENAI_MODEL).strip()

    def _create_client(self):
        if not self.api_key:
            raise GeminiServiceError(
                "Chưa cấu hình Gemini API Key. Vui lòng vào mục 'Cài đặt' để nhập API Key."
            )
        try:
            from google import genai
        except ImportError as exc:
            raise GeminiServiceError(
                "Thiếu thư viện google-genai. Vui lòng chạy: pip install google-genai"
            ) from exc

        return genai.Client(api_key=self.api_key)

    def _call_openai_chat(self, system_instruction: str, prompt: str, json_mode: bool = True) -> str:
        if not self.openai_api_key:
            raise GeminiServiceError(
                "Chưa cấu hình OpenAI API Key cho ChatGPT. Vui lòng vào mục 'Cài đặt' để nhập OpenAI API Key."
            )
        payload: Dict[str, Any] = {
            "model": self.openai_model,
            "temperature": 0.4,
            "messages": [
                {"role": "system", "content": system_instruction},
                {"role": "user", "content": prompt},
            ],
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}

        req = urllib.request.Request(
            "https://api.openai.com/v1/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.openai_api_key}",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                raw = resp.read().decode("utf-8")
                parsed = json.loads(raw)
                return str(parsed["choices"][0]["message"]["content"] or "").strip()
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="ignore")
            raise GeminiServiceError(_translate_gemini_error(Exception(f"HTTP {exc.code}: {err_body}"))) from exc
        except Exception as exc:
            raise GeminiServiceError(_translate_gemini_error(exc)) from exc

    def test_connection(self) -> str:
        """Kiểm tra kết nối thực tế tới Gemini AI hoặc ChatGPT."""
        if self.provider == "chatgpt":
            reply = self._call_openai_chat(
                "Trả lời ngắn gọn bằng tiếng Việt.",
                "Nói đúng câu sau: Kết nối ChatGPT truyền thanh sẵn sàng.",
                json_mode=False,
            )
            return f"Kết nối ChatGPT ({self.openai_model}) thành công: {reply}"

        client = self._create_client()
        try:
            response = client.models.generate_content(
                model=self.model,
                contents="Trả lời ngắn gọn bằng tiếng Việt: Kết nối hệ thống truyền thanh sẵn sàng.",
            )
            reply = (response.text or "").strip()
            if not reply:
                raise GeminiServiceError("Kết nối thành công nhưng mô hình không phản hồi nội dung.")
            return f"Kết nối Gemini ({self.model}) thành công: {reply}"
        except GeminiServiceError:
            raise
        except Exception as exc:
            raise GeminiServiceError(_translate_gemini_error(exc)) from exc

    def edit_and_synthesize_news(
        self,
        sources: List[Dict[str, str]],
        editorial_mode: str,
        length_mode: str,
        unit_name: str = "",
    ) -> EditedBulletinResult:
        """Phân tích nhiều nguồn tin và biên tập thành bản tin phát thanh hoàn chỉnh."""
        if not sources:
            raise GeminiServiceError("Vui lòng nhập hoặc tải lên ít nhất một nội dung nguồn.")

        length_desc = LENGTH_MODES.get(length_mode, length_mode)
        joined_sources = "\n\n".join(
            f"--- NGUỒN {idx}: {src.get('name', f'Tài liệu {idx}')} ---\n{src.get('content', '').strip()}"
            for idx, src in enumerate(sources, start=1)
            if src.get("content", "").strip()
        )
        if not joined_sources:
            raise GeminiServiceError("Các nguồn tài liệu đều đang trống.")

        system_instruction = (
            "Bạn là Biên tập viên Phát thanh giàu kinh nghiệm. "
            "Nhiệm vụ của bạn là biên tập và tổng hợp các nguồn tài liệu đầu vào thành một bản tin truyền thanh hoàn chỉnh.\n\n"
            "NGUYÊN TẮC BẮT BUỘC:\n"
            "1. Văn phong báo chí, truyền thanh: trang nghiêm, chuẩn mực, chính xác, mạch lạc, câu văn giàu nhịp điệu phát thanh, dễ nghe, dễ hiểu.\n"
            "2. TUYỆT ĐỐI KHÔNG tự ý bịa đặt số liệu, ngày tháng, chức danh, tên cơ quan, tên nhân vật hay sự kiện không có trong nguồn.\n"
            "3. Nếu thông tin trong nguồn bị thiếu, viết tắt khó hiểu, mâu thuẫn hoặc chưa rõ ràng (ví dụ thiếu ngày tháng, thiếu số liệu, tên viết tắt chưa giải nghĩa), PHẢI giữ nguyên ý hoặc đánh dấu trực tiếp trong văn bản bằng cú pháp [CẦN KIỂM TRA: lý do] và liệt kê vào trường check_notes.\n"
            "4. Viết tự nhiên để đọc thành tiếng (tránh ký hiệu rườm rà, gạch đầu dòng khô cứng trong phần nội dung phát thanh).\n"
            "5. Trả về đúng định dạng JSON gồm các khóa: title, intro, body, outro, check_notes."
        )

        prompt = (
            f"Chế độ biên tập: {editorial_mode}\n"
            f"Độ dài yêu cầu: {length_mode} ({length_desc})\n\n"
            f"Hãy tổng hợp và biên tập các tài liệu nguồn dưới đây thành một bản tin phát thanh hoàn chỉnh gồm:\n"
            f"- title: Tiêu đề bản tin ngắn gọn, súc tích.\n"
            f"- intro: Lời dẫn chương trình mở đầu bản tin (tự nhiên, trang trọng).\n"
            f"- body: Nội dung chính bản tin đã tổng hợp mạch lạc theo văn phong phát thanh.\n"
            f"- outro: Lời kết bản tin.\n"
            f"- check_notes: Danh sách các điểm chưa rõ cần cán bộ biên tập kiểm tra lại (mảng chuỗi, để rỗng [] nếu mọi thông tin đã rõ).\n\n"
            f"CÁC TÀI LIỆU NGUỒN:\n{joined_sources}"
        )

        if self.provider == "chatgpt":
            raw_json = self._call_openai_chat(system_instruction, prompt, json_mode=True)
            data = _extract_json_block(raw_json)
            return EditedBulletinResult(
                title=str(data.get("title", "Bản tin truyền thanh")).strip(),
                intro=str(data.get("intro", "")).strip(),
                body=str(data.get("body", "")).strip(),
                outro=str(data.get("outro", "")).strip(),
                check_notes=[str(x).strip() for x in (data.get("check_notes") or []) if str(x).strip()],
            )

        client = self._create_client()
        from google.genai import types

        schema = types.Schema(
            type=types.Type.OBJECT,
            properties={
                "title": types.Schema(type=types.Type.STRING),
                "intro": types.Schema(type=types.Type.STRING),
                "body": types.Schema(type=types.Type.STRING),
                "outro": types.Schema(type=types.Type.STRING),
                "check_notes": types.Schema(
                    type=types.Type.ARRAY,
                    items=types.Schema(type=types.Type.STRING),
                ),
            },
            required=["title", "intro", "body", "outro", "check_notes"],
        )

        try:
            response = client.models.generate_content(
                model=self.model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    response_schema=schema,
                ),
            )
            data = _extract_json_block(response.text or "")
            return EditedBulletinResult(
                title=str(data.get("title", "Bản tin truyền thanh đơn vị")).strip(),
                intro=str(data.get("intro", "")).strip(),
                body=str(data.get("body", "")).strip(),
                outro=str(data.get("outro", "")).strip(),
                check_notes=[str(x).strip() for x in (data.get("check_notes") or []) if str(x).strip()],
            )
        except GeminiServiceError:
            raise
        except Exception as exc:
            raise GeminiServiceError(_translate_gemini_error(exc)) from exc

    def auto_arrange_program(
        self,
        bulletins: List[Dict[str, Any]],
        program_title: str = "Chương trình Phát thanh",
        unit_name: str = "",
    ) -> ArrangedProgramResult:
        """AI tự động sắp xếp các bản tin theo trình tự hợp lý và tạo lời chào, lời chuyển tiếp, lời kết."""
        if not bulletins:
            raise GeminiServiceError("Cần ít nhất 1 bản tin để AI sắp xếp chương trình.")

        bulletin_summary = "\n".join(
            f"- ID={b['id']} | Chuyên mục: {b.get('category', '')} | Tiêu đề: {b.get('title', '')} | "
            f"Tóm tắt: {(b.get('body', '') or '')[:260].replace(chr(10), ' ')}..."
            for b in bulletins
        )

        system_instruction = (
            "Bạn là Tổng đạo diễn chương trình Phát thanh Truyền thanh. "
            "Nhiệm vụ: Sắp xếp danh sách các bản tin được cung cấp theo bố cục chương trình truyền thanh chuẩn, "
            "đồng thời viết lời chào mở đầu chương trình, lời dẫn chuyển tiếp ngắn gọn mượt mà trước mỗi bản tin, "
            "và lời kết chương trình trang trọng. KHÔNG bịa đặt sự kiện mới ngoài các bản tin đã cho. "
            "Trả về JSON gồm: program_title, greeting_script, closing_script, ordered_items "
            "(mỗi phần tử gồm bulletin_id, slot_type, title, transition_before, reason)."
        )

        prompt = (
            f"Tên chương trình: {program_title}\n\n"
            f"Danh sách bản tin hiện có:\n{bulletin_summary}\n\n"
            f"Hãy sắp xếp TẤT CẢ các ID bản tin trên thành một kịch bản chương trình hoàn chỉnh."
        )

        if self.provider == "chatgpt":
            raw_json = self._call_openai_chat(system_instruction, prompt, json_mode=True)
            data = _extract_json_block(raw_json)
            items = []
            for raw_item in data.get("ordered_items") or []:
                items.append(
                    ArrangedProgramItem(
                        bulletin_id=int(raw_item.get("bulletin_id", 0)),
                        slot_type=str(raw_item.get("slot_type", "Tin phát thanh")),
                        title=str(raw_item.get("title", "")),
                        transition_before=str(raw_item.get("transition_before", "")).strip(),
                        reason=str(raw_item.get("reason", "")).strip(),
                    )
                )
            return ArrangedProgramResult(
                program_title=str(data.get("program_title", program_title)).strip(),
                greeting_script=str(data.get("greeting_script", "")).strip(),
                closing_script=str(data.get("closing_script", "")).strip(),
                ordered_items=items,
            )

        client = self._create_client()
        from google.genai import types

        schema = types.Schema(
            type=types.Type.OBJECT,
            properties={
                "program_title": types.Schema(type=types.Type.STRING),
                "greeting_script": types.Schema(type=types.Type.STRING),
                "closing_script": types.Schema(type=types.Type.STRING),
                "ordered_items": types.Schema(
                    type=types.Type.ARRAY,
                    items=types.Schema(
                        type=types.Type.OBJECT,
                        properties={
                            "bulletin_id": types.Schema(type=types.Type.INTEGER),
                            "slot_type": types.Schema(type=types.Type.STRING),
                            "title": types.Schema(type=types.Type.STRING),
                            "transition_before": types.Schema(type=types.Type.STRING),
                            "reason": types.Schema(type=types.Type.STRING),
                        },
                        required=["bulletin_id", "slot_type", "title", "transition_before"],
                    ),
                ),
            },
            required=["program_title", "greeting_script", "closing_script", "ordered_items"],
        )

        try:
            response = client.models.generate_content(
                model=self.model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    response_schema=schema,
                ),
            )
            data = _extract_json_block(response.text or "")
            items = []
            for raw_item in data.get("ordered_items") or []:
                items.append(
                    ArrangedProgramItem(
                        bulletin_id=int(raw_item.get("bulletin_id", 0)),
                        slot_type=str(raw_item.get("slot_type", "Tin phát thanh")),
                        title=str(raw_item.get("title", "")),
                        transition_before=str(raw_item.get("transition_before", "")).strip(),
                        reason=str(raw_item.get("reason", "")).strip(),
                    )
                )
            return ArrangedProgramResult(
                program_title=str(data.get("program_title", program_title)).strip(),
                greeting_script=str(data.get("greeting_script", "")).strip(),
                closing_script=str(data.get("closing_script", "")).strip(),
                ordered_items=items,
            )
        except GeminiServiceError:
            raise
        except Exception as exc:
            raise GeminiServiceError(_translate_gemini_error(exc)) from exc
