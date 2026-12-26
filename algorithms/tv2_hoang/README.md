# TV2 Hoàng | Cho chồng tạm rồi tách

**Ý tưởng:** lấy sơ đồ hợp lệ, cắt bớt 0,5 đến 1% chiều dài nên có mảnh chồng nhau. Lần lượt dời mảnh đang chồng tới chỗ ít chồng nhất, tăng trọng số cho cặp mắc kẹt lâu. Hết chồng thì lưu lại và cắt tiếp. Đây là cách của [Sparrow](https://arxiv.org/abs/2509.13329). Góc chỉ có 0° và 180° nên mỗi lần dời chỉ tìm trên x và y.

**Bắt đầu từ:** kết quả của `core.start.nest_marker` với khoảng 20% thời gian, sau đó tự ép.

| # | Việc | Xong khi |
|---|---|---|
| 1 | Hàm đo độ chồng của hai đa giác, có lưới hoặc cây để tìm nhanh các mảnh gần | Khớp với `core.check.overlaps` trên 100 cặp ngẫu nhiên |
| 2 | Vòng tách một mảnh: lấy mẫu vị trí, chọn chỗ ít chồng, tinh chỉnh | Tách được sơ đồ bị ép 0,5% |
| 3 | Trọng số theo cặp, đổi chỗ hai mảnh lớn khi kẹt | Ngắn hơn `start` ở ít nhất 6 trên 11 tệp |
| 4 | Ba chế độ: `one_way` cấm quay, `kit_one_way` quay cả bộ cùng lúc, `free` quay từng mảnh | Đạt `tests/test_core.py` |
| 5 | Viết phần nặng bằng C++, chạy song song | Dừng đúng giờ, trả bản hợp lệ gần nhất |

**Lưu ý:** tự viết theo bài báo. Muốn dùng mã ngoài thì xem giấy phép và ghi vào `AI-USAGE.md` trước.

**Rủi ro:** gần xong vẫn còn chồng vài phần trăm mm. Phải tách sạch, không làm tròn cho qua.

## Kết quả

_Ghi: giờ, commit, lệnh đã chạy, hiệu suất chung từng chế độ._
