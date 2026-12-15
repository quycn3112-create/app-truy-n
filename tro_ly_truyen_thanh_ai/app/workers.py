"""Các Worker chạy nền (QThread) giúp giao diện PySide6 không bị treo khi xử lý AI, TTS hoặc FFmpeg."""

from __future__ import annotations

import traceback
from typing import Any, Callable

from PySide6.QtCore import QThread, Signal


class TaskWorker(QThread):
    """Worker tổng quát thực thi hàm tác vụ nặng trên luồng nền."""

    progress = Signal(int, str)
    succeeded = Signal(object)
    failed = Signal(str)

    def __init__(self, fn: Callable[..., Any], *args: Any, **kwargs: Any) -> None:
        super().__init__()
        self._fn = fn
        self._args = args
        self._kwargs = kwargs

    def run(self) -> None:
        try:
            # Nếu hàm hỗ trợ tham số progress_callback thì truyền signal vào
            if "use_progress" in self._kwargs:
                use_progress = self._kwargs.pop("use_progress")
                if use_progress:
                    self._kwargs["progress_callback"] = lambda pct, msg: self.progress.emit(pct, msg)

            result = self._fn(*self._args, **self._kwargs)
            self.succeeded.emit(result)
        except Exception as exc:
            err_msg = str(exc).strip() or traceback.format_exc()
            self.failed.emit(err_msg)
