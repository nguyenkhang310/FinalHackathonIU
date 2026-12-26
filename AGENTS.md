# ShipCODE | Giác sơ đồ và lập kế hoạch cắt

Hướng dẫn cho trợ lý AI và thành viên trong repo Vòng Chung kết IT Hackathon 2026. Trao đổi bằng tiếng Việt. **Đề chính thức ngày 26/12/2026 là căn cứ cao nhất.** Phần lớn `engine/`, `web/`, `tests/` là mã Vòng loại và còn theo luật cũ (khe 1 mm, xoay tự do, tấm 6 m, hạn 120 giây). Đừng lấy luật đó áp cho bài này.

## Luật của bài

- **Đầu vào:** `W` (mm, người dùng không sửa được), `order` (số sản phẩm từng cỡ, cỡ vắng mặt thì không cắt), `pieces` gồm `id`, `size`, `quantity`, `vertices`.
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

## Quy ước làm việc

- Không cài sẵn kết quả, không nhận diện tệp theo tên. Phải chạy được với rập và đơn hàng khác cùng cấu trúc.
- Mọi kết quả qua bộ kiểm tra độc lập trước khi hiển thị hoặc xuất. Không nới sai số để qua.
- Chỉ giữ thay đổi thuật toán khi đo trên cả bộ dữ liệu thấy tốt hơn.
- Chia việc và các hàm chung nằm trong [docs/PHAN-CONG.md](docs/PHAN-CONG.md). Ghi công cụ AI đã dùng vào [AI-USAGE.md](AI-USAGE.md).
- Không đưa số điện thoại, email, mã số sinh viên, khóa dịch vụ vào repo. Repo này công khai.
