# VKU Credit Registration Helper

Extension Chrome (Manifest V3) hỗ trợ sinh viên VKU tra cứu lớp học phần, lưu cache offline chống quá tải server, xếp lịch học dự kiến và hủy nhanh học phần theo ID trên các cổng `daotao.vku.udn.vn`, `dk1.vku.udn.vn`, `dk2.vku.udn.vn`.

---

## 1. Cách cài đặt Extension vào Chrome / Edge

### Bước 1: Tải mã nguồn về máy
- **Cách 1 (Tải ZIP trực tiếp — khuyên dùng):**
  1. Truy cập repo: <https://github.com/Khang-23ITB093/VKU-Credit-Registration-Helper>
  2. Bấm nút **Code** → **Download ZIP**.
  3. Giải nén file ZIP ra một thư mục cố định trên máy (không xóa thư mục này sau khi cài).
- **Cách 2 (Dùng Git):**
  ```bash
  git clone https://github.com/Khang-23ITB093/VKU-Credit-Registration-Helper.git
  ```

### Bước 2: Nạp Extension vào trình duyệt
1. Mở Chrome (hoặc Edge / Cốc Cốc) và truy cập `chrome://extensions/` (Edge: `edge://extensions/`).
2. Bật công tắc **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
3. Bấm **Load unpacked** (Tải tiện ích đã giải nén).
4. Chọn đúng thư mục `VKU-Credit-Registration-Helper` (thư mục có chứa file `manifest.json`).
5. Bấm vào biểu tượng mảnh ghép (Extensions) trên thanh công cụ trình duyệt và **Ghim (Pin)** extension **VKU Credit Registration Helper** để mở nhanh.

---

## 2. Cách nhập file JSON lớp học phần có sẵn (`danh-sach-hoc-phan-ky-2-2026-2027.json`)

Repo đã đính kèm sẵn file dữ liệu lớp học phần dùng chung **[danh-sach-hoc-phan-ky-2-2026-2027.json](danh-sach-hoc-phan-ky-2-2026-2027.json)** ngay trong thư mục vừa tải/giải nén (hoặc bạn có thể dùng file `vku-shared-courses-*.json` được chia sẻ):

1. Bấm vào icon **VKU Credit Registration Helper** trên thanh công cụ Chrome.
2. Bấm nút **Mở trang đầy đủ** ở góc trên bên phải để mở trang Workspace.
3. Trên thanh tiêu đề phía trên, bấm nút **Nhập JSON** rồi chọn file **`danh-sach-hoc-phan-ky-2-2026-2027.json`** trong thư mục extension (hoặc file `.json` khác của bạn).
4. Khi hộp thoại **Chọn cách nhập file Backup JSON** hiện ra:
   - Chọn **Gộp thêm (Merge)** nếu bạn muốn giữ lại dữ liệu môn đang có và bổ sung thêm từ file mới.
   - Chọn **Ghi đè toàn bộ (Replace)** nếu bạn muốn thay toàn bộ danh mục và chi tiết lớp bằng file mới.

> **Lưu ý:** File JSON chia sẻ dùng chung chỉ chứa danh mục môn, danh sách lớp, link đăng ký và link hủy nhanh — **không chứa lịch cá nhân**, nên lịch đã đăng ký và các lớp dự kiến của bạn vẫn được giữ nguyên.
>
> **Khuyến nghị để dữ liệu đúng nhất với cá nhân:** File JSON dùng chung chỉ mang tính tham khảo nhanh (sĩ số cũ hoặc một số lớp chưa có sẵn link ĐK do tài khoản người xuất bị trùng lịch). Sau khi nhập JSON và đăng nhập vào `dk1`/`dk2`, bạn nên bấm **Quét lại trang VKU**, rồi chọn **Tải lớp đã chọn** (hoặc bấm **Tải link ĐK** ở từng lớp thiếu link, hoặc bật **Tải mới** → **Tải toàn bộ**) để lấy sĩ số và link đăng ký chính xác nhất cho tài khoản của bạn.

---

## 3. Đăng nhập `dk1` / `dk2` và sử dụng Extension

1. Mở tab mới và đăng nhập vào cổng đăng ký tín chỉ VKU:
   - <https://dk1.vku.udn.vn>
   - hoặc <https://dk2.vku.udn.vn>
   - hoặc <https://daotao.vku.udn.vn>
2. Mở trang **Đăng ký tín chỉ** (`/sv/dang-ky-tin-chi`) hoặc trang **Lịch học** (`/sv/lich-hoc`) để extension nhận diện phiên đăng nhập và đồng bộ lịch đã đăng ký của bạn.
3. Bấm vào icon **VKU Credit Registration Helper** trên thanh công cụ Chrome:
   - Góc trên hiển thị trạng thái `Live: dk1.vku.udn.vn` (hoặc `dk2` / `daotao`) kèm số tín chỉ.
   - Nếu mới mở trang hoặc vừa đăng ký/hủy xong mà chưa thấy lịch cập nhật, bấm **Quét lại trang VKU** (khi trang đang mở không có bảng đã đăng ký, extension tự động lấy dự phòng từ `/sv/lich-hoc` trên đúng cổng `dk1`/`dk2`/`daotao` bạn đang dùng).

---

## 4. Các tính năng chính

- **Tìm kiếm nhanh không cần dấu:** Gõ tên môn không dấu, tên viết tắt (ví dụ `xstk`, `triet mac`), mã học phần hoặc ID rồi bấm **Tìm kiếm** hoặc **Xem tất cả học phần**.
- **Tải lớp chống quá tải server:** Tự điều chỉnh luồng tải (AIMD 1–3 luồng), timeout tùy chọn (`10s`–`30s`), tự retry khi nghẽn và lưu cache từng môn ngay khi tải xong để dùng offline.
- **Bộ lọc trực quan:** Lọc theo **Chỉ còn chỗ**, **Ẩn trùng lịch**, và lọc nhanh bằng các nút **Giảng viên** ngay dưới tiêu đề mỗi học phần.
- **Lịch học dự kiến & Cảnh báo trùng lịch:** Bấm **+ Lịch dự kiến** trên từng lớp để xem gộp chung với **Lịch đã đăng ký** theo từng tiết (`07:30`–`17:00`) ở cả Popup và tab **Lịch học dự kiến**.
- **Kho ID & Hủy nhanh:** Lưu sẵn ID học phần và link hủy `/sv/xoa-dang-ky-tung-lophp?id=...` cùng lịch sử các lớp đã bấm **Đăng ký** để mở lại hoặc hủy nhanh khi web trường lag.
- **Xuất JSON dùng chung:** Bấm **Xuất JSON** để chia sẻ danh sách môn & lớp cho bạn bè mà không lộ lịch học cá nhân.

---

## 5. Kiểm thử dành cho nhà phát triển

```bash
cd VKU-Credit-Registration-Helper
node --test tests/schedule-parser.test.js tests/vku-parser.test.js tests/storage-backup.test.js
```
