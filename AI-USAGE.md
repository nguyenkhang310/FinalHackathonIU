# Khai báo sử dụng AI

Theo Điều 10 của thể lệ. Mỗi thành viên ghi ngay khi dùng. Bản nộp chính thức theo mẫu của Ban Tổ chức.

| Thời điểm | Công cụ | Phần việc | Người kiểm tra |
|---|---|---|---|
| Trước 26/12/2026 | Claude Code, Codex | Hỗ trợ viết mã, thử nghiệm và tài liệu của sản phẩm Vòng loại, tức commit đầu tiên của repo này | _điền_ |
| 26/12/2026, sáng | Claude Code (Claude Opus 5.6) | Đọc đề, phân tích dữ liệu, soạn bảng phân công, dựng repo, viết `scripts/data.mjs` và các tài liệu | _điền_ |
| 26/12/2026, sáng | Claude Code (Claude Opus 5.6) | Đọc slide giải thích đề; viết `core/`, `tests/test_core.py`, khung bốn thư mục trong `algorithms/`; dọn kết quả Vòng loại; soạn lại phân công | _điền_ |
| 26/12/2026, trưa | Claude Code (Claude Opus 5.6) | Viết `core/api.py`, `core/jobs.py`, `core/tickets.py`; sửa `web/` của Vòng loại theo đề chung kết, giữ các trang và bố cục cũ; đưa app vào `mobile/` và đổi sang bàn trải; viết `tests/test_api.py`, `tests/browser.py` | _điền_ |
| 26/12/2026, trưa | Claude Code (Claude Opus 5.6) | Viết thuật toán TV1 trong `algorithms/tv1_khang/` và `tests/test_tv1.py`; đo và ghi kết quả | _điền_ |
| 26/12/2026, sáng | Claude Code (Claude Opus 5.6) | Đọc đề và slide, đo thử Sparrow (MIT) so với điểm khởi đầu, soạn danh sách việc cho TV3 | Nghĩa |
| 26/12/2026, trưa | Claude Code (Claude Opus 5.6), nhiều agent song song | TV3: viết `place*.cpp/.hpp`, `algorithm.py`, test trong `algorithms/tv3_nghia/tests/`; sửa mã C++ Vòng loại của nhóm trong `algorithms/tv3_nghia/engine/` cho luật mới; đo trên Modal | _điền_ |
| 26/12/2026, chiều | Claude Code (Claude Opus 5.6) | Viết tính năng Căn vải: `core/cloth.py`, `web/src/Cloth.tsx`, `mobile/src/app/fit.tsx`, phần khổ vải trên phiếu cắt, `tests/test_cloth.py` | _điền_ |
| 26/12/2026, chiều | Claude Code (Claude Opus 5.6) | Viết cảnh cắt 3D: `web/src/show/`, `mobile/src/app/film.tsx`; sửa lỗi bấm vào vải làm khung nhìn nhảy; rút gọn chữ trên web và app; soát lại theo slide đề | _điền_ |
| 26/12/2026, chiều | Claude Code (Claude Opus 5.6) | Sửa kết quả giữ riêng cho từng chế độ quay, bảng so sánh ba chế độ, gọn khung thiết lập, tách trang xem và trang chỉnh sửa, lời chào và nền (`web/src/look.css`, `web/src/Backdrop.tsx`); xếp lại bằng thuật toán dự phòng khi một sơ đồ không giác được (`core/jobs.py`, `core/plan.py`); bài thử bấm mọi nút trong `tests/browser.py` | _điền_ |
| 26/12/2026, tối | Claude Code (Claude Opus 5.6) | Viết mã Blender dựng xưởng và máy (`web/blender/`, `web/src/show/hall/`); làm lại chất vải, cách ghép quần, áo, túi trong `web/src/show/`; kéo thả và nổi cỡ ngay trên trang Tổng quan; sửa lỗi nhảy khung khi mở Cắt 3D | _điền_ |
| 26/12/2026, tối | Claude Code (Claude Opus 5.6) | Giảm dung lượng và thời gian mở Cắt 3D; lớp vải tách ra là khối 3D có hai mặt, màu đo khớp mẫu vải; thêm "Bung chi tiết" nối từng chi tiết với vị trí trên sơ đồ; sửa nút "Xem cắt 3D" bị kéo cao | _điền_ |
| 26/12/2026, tối | Claude Code (Claude Opus 5.6) | Đưa TV3 vào web: chọn làm thuật toán mặc định, biên dịch khi mở máy chủ, dùng cả máy cho một sơ đồ, giác lại từ sơ đồ đang xem (`core/jobs.py`, `core/nest.py`, `core/api.py`); đo so với TV1 | _điền_ |
| 26/12/2026, tối | Claude Code (Claude Opus 5.6) | Gộp TV3 và web vào `main`; bỏ bộ giải Vòng loại và các thư mục không dùng; `scripts/run.mjs` tự cài lại gói khi danh sách gói đổi; viết lại README và quy ước | _điền_ |
| 26/12/2026, tối | Claude Code (Claude Opus 5.6) | Đưa cách lập kế hoạch "loại dần" của TV2 vào `core/plan.py` và nối với TV3 (`core/jobs.py`, `core/nest.py`), đo trên Modal; ô thử khổ vải khác khi mở web với `/?thu` | _điền_ |
| 26/12/2026, chiều | Claude Code (Claude Opus 5.6) | Gộp nhánh TV1 vào `tv2-hoang`, thử ghép từng phần của TV1 vào TV2, giữ phần tra mảnh gần; tăng tốc `press.cpp`, đo lại | _điền_ |
| 26/12/2026, chiều | Claude Code (Claude Opus 5.6) | TV2 chạy nhiều nhóm và ép tiếp từ sơ đồ có sẵn; viết lại cách chọn kế hoạch cắt trong `core/plan.py`, sửa `core/jobs.py`, `core/nest.py` và test; đo trên Modal | _điền_ |
| 26/12/2026, tối | Claude Code (Claude Opus 5.6) | TV3: viết kế hoạch cắt cho giới hạn chặt (`algorithms/tv3_nghia/plan.py`); ghép kế hoạch cắt của nhánh TV2 vào `core/plan.py`, nối cả hai vào `core/jobs.py`; đo trên Modal | _điền_ |
| 26/12/2026, tối | Claude Code (Claude Opus 5.6) | Đọc và lập kế hoạch cho đơn có cỡ bất kỳ (`core/data.py`, `core/plan.py`), web và app hiện đủ các cỡ, thời gian mặc định 10 phút; bài kiểm tra 5 tới 12 cỡ | _điền_ |
| 27/12/2026, đêm | Claude Code (Claude Opus 5.6) | Ô Khổ vải nhận khổ hẹp hơn tệp; ghép web của nhánh `web` với bộ giải của nhánh `master`; đưa web lên Modal (`tools/modal/web.py`), đo điểm qua chính trang web (`tools/modal/do_web.py`), sửa `do_modal.py` hỏng trên máy Modal; thời gian mặc định 190 giây | _điền_ |
| 27/12/2026, đêm | Claude Code (Claude Opus 5.6) | Viết Cắt bù mảnh lỗi (`core/recut.py`, `web/src/Recut.tsx`, `mobile/src/app/recut.tsx`); chế độ Cả 3 chế độ và bảng so chỉ tiêu; đưa app ngang với web: chỉ tiêu, so ba chế độ, đánh dấu lỗi vải trên ảnh; khóa ô Khổ vải; soát và sửa các nút trên web | _điền_ |
| 27/12/2026, đêm | Claude Code (Claude Opus 5.6) | Dùng kế hoạch nhiều sơ đồ nhỏ của TV3 cho mọi đơn tới 4 cỡ trên máy nhiều nhân, thêm bước ghép đuôi hai sơ đồ rồi ép chỗ nối (`algorithms/tv3_nghia/plan.py`); tính tiếp khi máy Modal bị thu hồi (`tools/modal/web.py`); đo trên Modal | _điền_ |
| 27/12/2026, sáng | Claude Code (Claude Opus 5.6) | Ô trống được đề xuất ngay và tính lại mỗi khi đổi một thông số (`core/plan.py`, `web/src/useAdvice.ts`); nhiều máy Modal cùng tính một chế độ (`tools/modal/web.py`, `algorithms/tv3_nghia/plan.py`) | _điền_ |
| 27/12/2026, sáng | Claude Code (Claude Opus 5.6) | Hàng đợi tính lần lượt tối đa 5 tệp (`web/src/useQueue.ts`, `web/src/Queue.tsx`); bảng điểm cao nhất từng ô (`tools/modal/ket-qua/diem-cao-nhat.csv`) | _điền_ |
