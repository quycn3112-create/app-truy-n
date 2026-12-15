"""Quản lý cơ sở dữ liệu SQLite cho Trợ Lý Truyền Thanh AI."""

from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.config import get_app_data_dir, get_default_settings


class DatabaseManager:
    """Lớp quản lý SQLite an toàn đa luồng cho cài đặt, bản tin, âm thanh và chương trình."""

    def __init__(self, db_path: Optional[Path] = None) -> None:
        if db_path is None:
            db_path = get_app_data_dir() / "tro_ly_truyen_thanh.db"
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL;")
        self._conn.execute("PRAGMA foreign_keys=ON;")
        self.init_schema()
        self._ensure_default_settings()

    def init_schema(self) -> None:
        """Khởi tạo các bảng dữ liệu nếu chưa tồn tại."""
        with self._lock:
            cur = self._conn.cursor()
            cur.executescript(
                """
                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS bulletins (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    category TEXT NOT NULL,
                    intro TEXT NOT NULL DEFAULT '',
                    body TEXT NOT NULL,
                    outro TEXT NOT NULL DEFAULT '',
                    source_summary TEXT NOT NULL DEFAULT '',
                    check_notes TEXT NOT NULL DEFAULT '',
                    length_mode TEXT NOT NULL DEFAULT '',
                    audio_path TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS programs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    total_duration_sec REAL NOT NULL DEFAULT 0,
                    bgm_path TEXT NOT NULL DEFAULT '',
                    bgm_volume REAL NOT NULL DEFAULT 0.18,
                    voice_volume REAL NOT NULL DEFAULT 1.0,
                    gap_ms INTEGER NOT NULL DEFAULT 900,
                    output_path TEXT NOT NULL DEFAULT '',
                    items_json TEXT NOT NULL DEFAULT '[]',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS audio_assets (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    asset_type TEXT NOT NULL,
                    file_path TEXT NOT NULL,
                    duration_sec REAL NOT NULL DEFAULT 0,
                    voice_name TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS cloned_voices (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    gender TEXT NOT NULL DEFAULT 'Nam',
                    region TEXT NOT NULL DEFAULT 'Miền Bắc (Chuẩn phát thanh)',
                    clone_engine TEXT NOT NULL DEFAULT 'gemini_voice_design',
                    sample_path TEXT NOT NULL,
                    reference_text TEXT NOT NULL DEFAULT '',
                    base_voice TEXT NOT NULL DEFAULT 'Charon',
                    style_prompt TEXT NOT NULL DEFAULT '',
                    acoustic_summary TEXT NOT NULL DEFAULT '',
                    duration_sec REAL NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_bulletins_date ON bulletins(created_at);
                CREATE INDEX IF NOT EXISTS idx_bulletins_title ON bulletins(title);
                CREATE INDEX IF NOT EXISTS idx_programs_date ON programs(created_at);
                CREATE INDEX IF NOT EXISTS idx_cloned_voices_name ON cloned_voices(name);
                """
            )
            self._conn.commit()

    def _now(self) -> str:
        return datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    def _ensure_default_settings(self) -> None:
        defaults = get_default_settings()
        with self._lock:
            cur = self._conn.cursor()
            now = self._now()
            for key, value in defaults.items():
                cur.execute(
                    "INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)",
                    (key, value, now),
                )
            self._conn.commit()

    # -------------------- CÀI ĐẶT --------------------

    def get_setting(self, key: str, default: str = "") -> str:
        with self._lock:
            row = self._conn.execute(
                "SELECT value FROM settings WHERE key = ?", (key,)
            ).fetchone()
            return row["value"] if row else default

    def get_all_settings(self) -> Dict[str, str]:
        with self._lock:
            rows = self._conn.execute("SELECT key, value FROM settings").fetchall()
            return {row["key"]: row["value"] for row in rows}

    def set_setting(self, key: str, value: str) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO settings (key, value, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                """,
                (key, value, self._now()),
            )
            self._conn.commit()

    def save_settings_bulk(self, data: Dict[str, str]) -> None:
        with self._lock:
            now = self._now()
            for key, value in data.items():
                self._conn.execute(
                    """
                    INSERT INTO settings (key, value, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                    """,
                    (key, str(value), now),
                )
            self._conn.commit()

    # -------------------- BẢN TIN --------------------

    def save_bulletin(
        self,
        title: str,
        category: str,
        intro: str,
        body: str,
        outro: str,
        source_summary: str = "",
        check_notes: str = "",
        length_mode: str = "",
        audio_path: str = "",
        bulletin_id: Optional[int] = None,
    ) -> int:
        now = self._now()
        with self._lock:
            if bulletin_id:
                self._conn.execute(
                    """
                    UPDATE bulletins
                    SET title = ?, category = ?, intro = ?, body = ?, outro = ?,
                        source_summary = ?, check_notes = ?, length_mode = ?,
                        audio_path = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        title.strip(),
                        category,
                        intro.strip(),
                        body.strip(),
                        outro.strip(),
                        source_summary,
                        check_notes,
                        length_mode,
                        audio_path,
                        now,
                        bulletin_id,
                    ),
                )
                self._conn.commit()
                return bulletin_id
            cur = self._conn.execute(
                """
                INSERT INTO bulletins (
                    title, category, intro, body, outro, source_summary,
                    check_notes, length_mode, audio_path, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    title.strip(),
                    category,
                    intro.strip(),
                    body.strip(),
                    outro.strip(),
                    source_summary,
                    check_notes,
                    length_mode,
                    audio_path,
                    now,
                    now,
                ),
            )
            self._conn.commit()
            return int(cur.lastrowid)

    def update_bulletin_audio(self, bulletin_id: int, audio_path: str) -> None:
        with self._lock:
            self._conn.execute(
                "UPDATE bulletins SET audio_path = ?, updated_at = ? WHERE id = ?",
                (audio_path, self._now(), bulletin_id),
            )
            self._conn.commit()

    def get_bulletin(self, bulletin_id: int) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM bulletins WHERE id = ?", (bulletin_id,)
            ).fetchone()
            return dict(row) if row else None

    def list_bulletins(
        self,
        search_text: str = "",
        category: str = "",
        date_prefix: str = "",
    ) -> List[Dict[str, Any]]:
        query = "SELECT * FROM bulletins WHERE 1=1"
        params: List[Any] = []
        if search_text.strip():
            query += " AND (title LIKE ? OR body LIKE ?)"
            pattern = f"%{search_text.strip()}%"
            params.extend([pattern, pattern])
        if category and category != "Tất cả chuyên mục":
            query += " AND category = ?"
            params.append(category)
        if date_prefix.strip():
            query += " AND created_at LIKE ?"
            params.append(f"{date_prefix.strip()}%")
        query += " ORDER BY updated_at DESC, id DESC"
        with self._lock:
            rows = self._conn.execute(query, params).fetchall()
            return [dict(r) for r in rows]

    def delete_bulletin(self, bulletin_id: int) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM bulletins WHERE id = ?", (bulletin_id,))
            self._conn.commit()

    # -------------------- CHƯƠNG TRÌNH TRUYỀN THANH --------------------

    def save_program(
        self,
        title: str,
        items: List[Dict[str, Any]],
        description: str = "",
        total_duration_sec: float = 0.0,
        bgm_path: str = "",
        bgm_volume: float = 0.18,
        voice_volume: float = 1.0,
        gap_ms: int = 900,
        output_path: str = "",
        program_id: Optional[int] = None,
    ) -> int:
        now = self._now()
        items_json = json.dumps(items, ensure_ascii=False)
        with self._lock:
            if program_id:
                self._conn.execute(
                    """
                    UPDATE programs
                    SET title = ?, description = ?, total_duration_sec = ?,
                        bgm_path = ?, bgm_volume = ?, voice_volume = ?,
                        gap_ms = ?, output_path = ?, items_json = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        title.strip(),
                        description,
                        float(total_duration_sec),
                        bgm_path,
                        float(bgm_volume),
                        float(voice_volume),
                        int(gap_ms),
                        output_path,
                        items_json,
                        now,
                        program_id,
                    ),
                )
                self._conn.commit()
                return program_id
            cur = self._conn.execute(
                """
                INSERT INTO programs (
                    title, description, total_duration_sec, bgm_path, bgm_volume,
                    voice_volume, gap_ms, output_path, items_json, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    title.strip(),
                    description,
                    float(total_duration_sec),
                    bgm_path,
                    float(bgm_volume),
                    float(voice_volume),
                    int(gap_ms),
                    output_path,
                    items_json,
                    now,
                    now,
                ),
            )
            self._conn.commit()
            return int(cur.lastrowid)

    def list_programs(
        self, search_text: str = "", date_prefix: str = ""
    ) -> List[Dict[str, Any]]:
        query = "SELECT * FROM programs WHERE 1=1"
        params: List[Any] = []
        if search_text.strip():
            query += " AND (title LIKE ? OR description LIKE ?)"
            pattern = f"%{search_text.strip()}%"
            params.extend([pattern, pattern])
        if date_prefix.strip():
            query += " AND created_at LIKE ?"
            params.append(f"{date_prefix.strip()}%")
        query += " ORDER BY updated_at DESC, id DESC"
        with self._lock:
            rows = self._conn.execute(query, params).fetchall()
            results = []
            for r in rows:
                item = dict(r)
                try:
                    item["items"] = json.loads(item.get("items_json") or "[]")
                except json.JSONDecodeError:
                    item["items"] = []
                results.append(item)
            return results

    def delete_program(self, program_id: int) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM programs WHERE id = ?", (program_id,))
            self._conn.commit()

    # -------------------- TÀI NGUYÊN ÂM THANH --------------------

    def add_audio_asset(
        self,
        title: str,
        asset_type: str,
        file_path: str,
        duration_sec: float = 0.0,
        voice_name: str = "",
    ) -> int:
        with self._lock:
            cur = self._conn.execute(
                """
                INSERT INTO audio_assets (title, asset_type, file_path, duration_sec, voice_name, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (title.strip(), asset_type, file_path, float(duration_sec), voice_name, self._now()),
            )
            self._conn.commit()
            return int(cur.lastrowid)

    def list_audio_assets(
        self, search_text: str = "", date_prefix: str = ""
    ) -> List[Dict[str, Any]]:
        query = "SELECT * FROM audio_assets WHERE 1=1"
        params: List[Any] = []
        if search_text.strip():
            query += " AND title LIKE ?"
            params.append(f"%{search_text.strip()}%")
        if date_prefix.strip():
            query += " AND created_at LIKE ?"
            params.append(f"{date_prefix.strip()}%")
        query += " ORDER BY id DESC"
        with self._lock:
            rows = self._conn.execute(query, params).fetchall()
            return [dict(r) for r in rows]

    def delete_audio_asset(self, asset_id: int) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM audio_assets WHERE id = ?", (asset_id,))
            self._conn.commit()

    # -------------------- GIỌNG NHÂN BẢN CỦA NGƯỜI DÙNG --------------------

    def add_cloned_voice(
        self,
        name: str,
        sample_path: str,
        gender: str = "Nam",
        region: str = "Miền Bắc (Chuẩn phát thanh)",
        clone_engine: str = "gemini_voice_design",
        reference_text: str = "",
        base_voice: str = "Charon",
        style_prompt: str = "",
        acoustic_summary: str = "",
        duration_sec: float = 0.0,
    ) -> int:
        with self._lock:
            cur = self._conn.execute(
                """
                INSERT INTO cloned_voices (
                    name, gender, region, clone_engine, sample_path,
                    reference_text, base_voice, style_prompt, acoustic_summary,
                    duration_sec, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    name.strip(),
                    gender,
                    region,
                    clone_engine,
                    sample_path,
                    reference_text.strip(),
                    base_voice,
                    style_prompt.strip(),
                    acoustic_summary.strip(),
                    float(duration_sec),
                    self._now(),
                ),
            )
            self._conn.commit()
            return int(cur.lastrowid)

    def list_cloned_voices(self) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM cloned_voices ORDER BY id DESC"
            ).fetchall()
            return [dict(r) for r in rows]

    def get_cloned_voice(self, voice_id: int) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM cloned_voices WHERE id = ?", (voice_id,)
            ).fetchone()
            return dict(row) if row else None

    def delete_cloned_voice(self, voice_id: int) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM cloned_voices WHERE id = ?", (voice_id,))
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()
