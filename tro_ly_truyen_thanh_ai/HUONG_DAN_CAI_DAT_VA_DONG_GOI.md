# HƯỚNG DẪN CÀI ĐẶT, SỬ DỤNG VÀ ĐÓNG GÓI FILE EXE
**Phần mềm: TRỢ LÝ TRUYỀN THANH AI (Windows Desktop - Python & PySide6)**

---

## 1. Yêu cầu hệ thống
- Hệ điều hành: Windows 10 / Windows 11 (64-bit).
- Python: Phiên bản **3.10, 3.11, 3.12 hoặc 3.13** (tải tại `python.org`, nhớ tích chọn *"Add Python to PATH"* khi cài đặt).
- **FFmpeg** (bắt buộc để ghép nối, trộn nhạc nền và xuất MP3/WAV).

---

## 2. Cài đặt FFmpeg trên Windows
Mở **Command Prompt (CMD)** hoặc **PowerShell** và chạy lệnh:
```bat
winget install Gyan.FFmpeg
```
Sau khi cài xong, khởi động lại CMD và kiểm tra bằng lệnh `ffmpeg -version`.
*(Hoặc tải bản nén từ `gyan.dev/ffmpeg/builds/`, giải nén vào `C:\ffmpeg` rồi chọn đường dẫn `C:\ffmpeg\bin\ffmpeg.exe` trong mục **Cài đặt** của phần mềm).*

---

## 3. Cài đặt thư viện Python
Mở CMD tại thư mục `tro_ly_truyen_thanh_ai`, chạy file `install_windows.bat` hoặc gõ lần lượt:
```bat
python -m venv .venv
.venv\Scripts\activate
pip install --upgrade pip
pip install -r requirements.txt
```

Chạy phần mềm từ mã nguồn:
```bat
.venv\Scripts\python.exe main.py
```

---

## 4. Cấu hình API sử dụng lần đầu
1. Mở phần mềm -> chọn mục **Cài đặt & Hướng dẫn**.
2. Nhập **Gemini API Key** (tạo miễn phí tại Google AI Studio) -> bấm **Kiểm tra kết nối Gemini**.
3. Chọn dịch vụ giọng đọc mặc định:
   - **Edge Neural TTS**: Miễn phí, không cần khóa, có sẵn giọng **NamMinh (Nam miền Bắc)** và **Hoài My (Nữ miền Bắc)** chuẩn phát thanh.
   - **Google Cloud TTS**: Nếu đơn vị có file JSON khóa dịch vụ Google Cloud, chọn đường dẫn tới file `.json`.
   - **Gemini Audio TTS**: Dùng chung Gemini API Key.
4. Bấm **Lưu toàn bộ cài đặt**.

---

## 5. Đóng gói thành file EXE độc lập bằng PyInstaller
Để đóng gói phần mềm mang sang các máy tính khác trong đơn vị (không cần cài Python):

1. Chạy file `build_exe.bat` hoặc chạy lệnh:
   ```bat
   .venv\Scripts\activate
   pyinstaller --clean --noconfirm tro_ly_truyen_thanh.spec
   ```
2. Thư mục thành phẩm sẽ nằm tại:
   `dist\TroLyTruyenThanhAI\TroLyTruyenThanhAI.exe`
3. *(Khuyên dùng để chạy Offline FFmpeg)*: Copy thư mục `ffmpeg\bin\ffmpeg.exe` và `ffprobe.exe` vào bên trong `dist\TroLyTruyenThanhAI\ffmpeg\bin\`, phần mềm sẽ tự động nhận diện mà máy đích không cần cài FFmpeg riêng.
4. Nếu muốn đóng gói thành 1 file EXE duy nhất (`--onefile`), có thể chạy:
   ```bat
   pyinstaller --noconfirm --windowed --onefile --name TroLyTruyenThanhAI main.py
   ```
   *(Lưu ý: bản thư mục `--onedir` trong file `.spec` khởi động nhanh hơn đáng kể với PySide6 trên Windows).*
