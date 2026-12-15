"""Đọc và trích xuất văn bản từ các định dạng DOCX, PDF, TXT."""

from __future__ import annotations

from pathlib import Path
from typing import Tuple


class DocumentReadError(Exception):
    """Lỗi khi đọc tài liệu nguồn."""


def read_text_file(path: Path) -> str:
    """Đọc file TXT hỗ trợ nhiều bảng mã tiếng Việt phổ biến."""
    encodings = ("utf-8-sig", "utf-8", "utf-16", "cp1258", "latin-1")
    raw = path.read_bytes()
    for enc in encodings:
        try:
            return raw.decode(enc).strip()
        except UnicodeDecodeError:
            continue
    raise DocumentReadError(f"Không thể giải mã bảng mã của file văn bản: {path.name}")


def read_docx_file(path: Path) -> str:
    """Đọc toàn bộ đoạn văn và bảng biểu trong file Word (.docx)."""
    try:
        from docx import Document
    except ImportError as exc:
        raise DocumentReadError(
            "Thiếu thư viện python-docx. Vui lòng chạy: pip install python-docx"
        ) from exc

    try:
        doc = Document(str(path))
    except Exception as exc:
        raise DocumentReadError(f"Không thể mở file Word '{path.name}': {exc}") from exc

    parts = []
    for para in doc.paragraphs:
        text = para.text.strip()
        if text:
            parts.append(text)

    for table in doc.tables:
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
            if cells:
                parts.append(" | ".join(cells))

    content = "\n".join(parts).strip()
    if not content:
        raise DocumentReadError(f"File Word '{path.name}' không có nội dung văn bản.")
    return content


def read_pdf_file(path: Path) -> str:
    """Đọc văn bản từ file PDF bằng thư viện pypdf."""
    try:
        from pypdf import PdfReader
    except ImportError as exc:
        raise DocumentReadError(
            "Thiếu thư viện pypdf. Vui lòng chạy: pip install pypdf"
        ) from exc

    try:
        reader = PdfReader(str(path))
        if reader.is_encrypted:
            try:
                reader.decrypt("")
            except Exception as exc:
                raise DocumentReadError(
                    f"File PDF '{path.name}' được bảo vệ bằng mật khẩu."
                ) from exc

        pages = []
        for idx, page in enumerate(reader.pages, start=1):
            txt = (page.extract_text() or "").strip()
            if txt:
                pages.append(txt)
        content = "\n\n".join(pages).strip()
        if not content:
            raise DocumentReadError(
                f"File PDF '{path.name}' không chứa lớp văn bản (có thể là PDF dạng ảnh scan)."
            )
        return content
    except DocumentReadError:
        raise
    except Exception as exc:
        raise DocumentReadError(f"Lỗi đọc file PDF '{path.name}': {exc}") from exc


def load_document(file_path: str) -> Tuple[str, str]:
    """Tải nội dung từ đường dẫn file DOCX, PDF hoặc TXT. Trả về (tên_file, nội_dung)."""
    path = Path(file_path)
    if not path.exists() or not path.is_file():
        raise DocumentReadError(f"Không tìm thấy tệp: {file_path}")

    ext = path.suffix.lower()
    if ext == ".txt":
        return path.name, read_text_file(path)
    if ext == ".docx":
        return path.name, read_docx_file(path)
    if ext == ".pdf":
        return path.name, read_pdf_file(path)
    if ext == ".doc":
        raise DocumentReadError(
            "Định dạng .doc cũ chưa được hỗ trợ trực tiếp. Vui lòng lưu lại thành .docx trong Word."
        )
    raise DocumentReadError(f"Định dạng tệp '{ext}' không được hỗ trợ. Chỉ hỗ trợ DOCX, PDF, TXT.")
