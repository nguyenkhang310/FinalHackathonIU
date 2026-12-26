# TV1 Khang | Ghép làn

**Ý tưởng:** sơ đồ tốt của bộ giải cũ gồm nhiều hàng ngang chạy dọc cây vải. Chọn mảnh cho từng hàng sao cho các hàng lấp khít khổ vải và dài bằng nhau, rồi ép các hàng vào nhau.

**Bắt đầu từ:** `core/start.py` và `baseline/*/engine/lane/` (chế độ `LANE`). Chép phần cần sửa sang thư mục này, đừng sửa trực tiếp `baseline/`.

| # | Việc | Xong khi |
|---|---|---|
| 1 | Chạy `start` trên 11 tệp, tìm 3 tệp yếu nhất ở từng chế độ | Có bảng ở phần Kết quả |
| 2 | Bỏ các giới hạn viết cho Vòng loại trong C++: khe 1 mm, số loại mảnh, chiều dài tấm | Sơ đồ 12 bộ của tệp nhiều chi tiết nhất chạy được |
| 3 | Chia lại thời gian: dựng ngắn, dành phần lớn cho ép chiều dài, bước ép nhỏ dần | Hơn `start` với cùng số giây |
| 4 | `kit_one_way`: thử số bộ quay đầu khác một nửa, đổi chiều theo từng cỡ | Không thua `one_way` ở tệp nào |
| 5 | Chạy nhiều hạt giống song song, giữ bản ngắn nhất | Dùng hết nhân máy, dừng đúng giờ |

**Rủi ro:** rập có mảnh lớn hoặc hõm sâu thì hàng không khít. Xem riêng tệp 228, 9968 và 232161.

## Kết quả

_Ghi: giờ, commit, lệnh đã chạy, hiệu suất chung từng chế độ._
