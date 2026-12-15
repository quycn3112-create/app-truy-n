"""Kiểm thử đơn vị cho các module lõi không phụ thuộc GUI (SQLite, chia đoạn TTS, đọc TXT, tạo nhạc hiệu)."""

import tempfile
import unittest
import wave
from pathlib import Path

from app.database import DatabaseManager
from app.services.audio_service import generate_military_chime_wav
from app.services.document_parser import load_document
from app.services.tts_service import split_text_for_tts


class CoreTests(unittest.TestCase):
    def test_database_crud(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = DatabaseManager(Path(tmp) / "test.db")
            bid = db.save_bulletin(
                title="Tin huấn luyện sẵn sàng chiến đấu",
                category="Tin hoạt động đơn vị",
                intro="Kính chào các đồng chí.",
                body="Sáng nay, đơn vị tổ chức kiểm tra bắn đạn thật đạt kết quả giỏi.",
                outro="Tin phát thanh xin kết thúc tại đây.",
            )
            self.assertGreater(bid, 0)
            items = db.list_bulletins(search_text="huấn luyện")
            self.assertEqual(len(items), 1)
            self.assertEqual(items[0]["title"], "Tin huấn luyện sẵn sàng chiến đấu")

            pid = db.save_program(
                title="Chương trình sáng thứ Hai",
                items=[{"title": "Tin 1", "item_type": "speech"}],
                total_duration_sec=120.5,
            )
            self.assertGreater(pid, 0)
            self.assertEqual(len(db.list_programs(search_text="thứ Hai")), 1)
            db.close()

    def test_split_text_for_tts_preserves_all_words(self) -> None:
        sample = (
            "Đây là câu thứ nhất rất dài để kiểm tra khả năng tự động tách đoạn. " * 25
            + "\n\n"
            + "Đoạn văn thứ hai tiếp nối mạch lạc không bị mất chữ nào."
        )
        chunks = split_text_for_tts(sample, max_chars=220)
        self.assertGreater(len(chunks), 3)
        for ch in chunks:
            self.assertLessEqual(len(ch), 220)
        rejoined = " ".join(chunks)
        self.assertIn("Đoạn văn thứ hai tiếp nối mạch lạc không bị mất chữ nào.", rejoined)

    def test_generate_military_chime_wav(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "chime.wav"
            generate_military_chime_wav(str(out), "opening")
            self.assertTrue(out.exists())
            with wave.open(str(out), "rb") as wf:
                self.assertEqual(wf.getnchannels(), 1)
                self.assertGreater(wf.getnframes(), 10000)

    def test_load_txt_document(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "ban_tin.txt"
            p.write_text("Nội dung tuyên truyền truyền thống đơn vị.", encoding="utf-8")
            name, content = load_document(str(p))
            self.assertEqual(name, "ban_tin.txt")
            self.assertIn("tuyên truyền", content)

    def test_cloned_voices_crud_and_sample_enroll(self) -> None:
        from app.services.voice_clone_service import analyze_voice_sample, prepare_voice_sample

        with tempfile.TemporaryDirectory() as tmp:
            db = DatabaseManager(Path(tmp) / "test_clone.db")
            src_wav = Path(tmp) / "giong_cua_toi.wav"
            generate_military_chime_wav(str(src_wav), "opening")

            prepared_path, dur_sec = prepare_voice_sample(str(src_wav), "Giọng mẫu test")
            self.assertTrue(Path(prepared_path).exists())
            self.assertGreater(dur_sec, 0.5)

            analysis = analyze_voice_sample(
                sample_path=prepared_path,
                voice_name="Giọng của tôi",
                gender="Nam",
                gemini_api_key="",
            )
            self.assertEqual(analysis.base_voice, "Charon")

            vid = db.add_cloned_voice(
                name="Giọng của tôi - Đ/c An",
                sample_path=prepared_path,
                gender="Nam",
                base_voice=analysis.base_voice,
                style_prompt=analysis.style_prompt,
                acoustic_summary=analysis.acoustic_summary,
                duration_sec=dur_sec,
            )
            self.assertGreater(vid, 0)
            voices = db.list_cloned_voices()
            self.assertEqual(len(voices), 1)
            self.assertEqual(voices[0]["name"], "Giọng của tôi - Đ/c An")

            db.delete_cloned_voice(vid)
            self.assertEqual(len(db.list_cloned_voices()), 0)
            Path(prepared_path).unlink(missing_ok=True)
            db.close()

    def test_three_part_slots_ai_providers_and_bgm(self) -> None:
        from app.config import AI_PROVIDERS, DEFAULT_RADIO_STATIONS, STANDARD_PROGRAM_SLOTS
        from app.services.audio_service import generate_background_music_wav
        from app.services.gemini_service import GeminiService, GeminiServiceError

        self.assertEqual(STANDARD_PROGRAM_SLOTS, ["Nhạc dạo đầu", "Nội dung tin", "Nhạc dạo cuối"])
        provider_ids = {p["id"] for p in AI_PROVIDERS}
        self.assertEqual(provider_ids, {"chatgpt"})
        self.assertGreaterEqual(len(DEFAULT_RADIO_STATIONS), 3)

        with tempfile.TemporaryDirectory() as tmp:
            bgm = Path(tmp) / "bgm.wav"
            generate_background_music_wav(str(bgm), "heroic_pad")
            self.assertTrue(bgm.exists())
            with wave.open(str(bgm), "rb") as wf:
                self.assertEqual(wf.getnchannels(), 1)
                self.assertGreater(wf.getnframes(), 24000)

        svc = GeminiService(provider="chatgpt", openai_api_key="")
        with self.assertRaises(GeminiServiceError):
            svc.test_connection()


if __name__ == "__main__":
    unittest.main()
