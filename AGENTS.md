# SeamNest | Giác sơ đồ và lập kế hoạch cắt

Hướng dẫn cho trợ lý AI và thành viên trong repo Vòng Chung kết IT Hackathon 2026. Trao đổi bằng tiếng Việt. **Đề chính thức ngày 26/12/2026 là căn cứ cao nhất.** Bắt đầu từ [docs/PHAN-CONG.md](docs/PHAN-CONG.md) và [algorithms/README.md](algorithms/README.md).

## Luật của bài

- **Đầu vào:** `W` (mm, đề cố định; web chỉ cho nhập khổ hẹp hơn, không cho rộng hơn), `order` (số sản phẩm từng cỡ, cỡ vắng mặt thì không cắt), `pieces` gồm `id`, `size`, `quantity`, `vertices`.
- **Mục tiêu:** hiệu suất toàn đơn = tổng diện tích chi tiết trên mọi lớp ÷ (tổng mét vải × `W`). Bằng nhau trong 1 cm vải thì xét thời gian.
- **Hợp lệ đứng trước hiệu suất.** Một vi phạm làm hỏng cả bộ dữ liệu.
- Góc chỉ 0° hoặc 180°, không lật. Giữ nguyên hình, số đỉnh và thứ tự đỉnh.
- Mảnh được chạm nhau và chạm biên, không chồng. Sai số 0,01 mm. Trục x dọc cây vải, y ngang khổ, gốc ở góc dưới bên trái. Chiều dài sơ đồ đo từ x = 0.
- Ba chế độ chiều: tất cả 1 chiều (0°), mỗi bộ 1 chiều (cả bộ cùng 0° hoặc 180°), tự do (từng chi tiết).
- Mỗi bộ đủ chi tiết. Số sản phẩm từng cỡ **đúng bằng** đơn hàng.
- Số lớp tối đa, số bộ tối đa, chiều dài bàn cắt: ô nào người dùng nhập thì tuân theo, ô trống thì phần mềm đề xuất và hiển thị.
- Tối thiểu 3 phương án khả thi, chọn phương án hiệu suất cao nhất.

## Kết quả xuất

```json
{"markers": [{"marker_id": 1, "spreads": [80, 20]}],
 "placements": [{"marker_id": 1, "set_id": 1, "size": "S", "piece_id": "R1", "vertices": [[0, 0]]}]}
```

Không thêm trường nào khác. Hai bộ khác nhau trong một sơ đồ có `set_id` khác nhau. Ghi tọa độ với ít nhất 4 chữ số thập phân.

## Đọc mã

| Đường dẫn | Nội dung |
|---|---|
| `core/` | Luật chung: đọc dữ liệu, kiểm tra, 8 chỉ tiêu, kế hoạch cắt, đo. Đổi thì báo cả nhóm |
| `algorithms/tv3_nghia/` | Thuật toán được chọn, hàm `nest_marker`. Đổi thì báo Nghĩa. Muốn thử hướng khác thì thêm thư mục mới có `algorithm.py` trên nhánh riêng |
| `baseline/` | Hai bộ giải khóa góc của Vòng loại, `core/start.py` gọi tới khi cần dự phòng. Mã bên trong còn theo luật cũ của Vòng loại, không sửa trực tiếp |
| `core/api.py`, `core/jobs.py`, `core/tickets.py` | API của web và app. Không đặt luật ở đây, mọi kết quả đi qua `core/check.py`. Tên thuật toán nằm ở một chỗ: `ALGORITHM` trong `core/jobs.py` |
| `web/`, `mobile/` | Web và app cho tổ cắt, theo luật chung kết. Thử bằng `npm run test:ui` |
| `slides/` | Bài trình bày chạy trên trình duyệt, gói npm riêng. Đọc `slides/README.md` trước khi sửa |

## Quy ước làm việc

- Không cài sẵn kết quả, không nhận diện tệp theo tên. Phải chạy được với rập và đơn hàng khác cùng cấu trúc.
- Mọi kết quả qua `core/check.py` trước khi hiển thị hoặc xuất. Không nới sai số để qua.
- Chỉ giữ thay đổi thuật toán khi `npm run bench` trên cả 11 tệp thấy tốt hơn và chạy lại vẫn hơn. Kết quả hai lần chạy cùng mã vẫn lệch nhau.
- Khoảng cách giữa các mảnh mặc định 0, vì đề cho mảnh chạm biên nhau. Người dùng nhập được số lớn hơn (`margin.gap`, `core/spacing.py`), khi đó mảnh vẫn được sát mép vải. Hiệu suất luôn chia cho cả khổ `W` đang dùng.
- Chạy `npm test` trước khi gộp vào `master`. Ghi công cụ AI đã dùng vào [AI-USAGE.md](AI-USAGE.md).
- Không đưa số điện thoại, email, mã số sinh viên, khóa dịch vụ vào repo. Repo này công khai.
