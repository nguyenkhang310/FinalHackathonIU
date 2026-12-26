# TV4 Trang | Tháo một vùng, xếp lại, rồi nén

**Ý tưởng:** nhận một sơ đồ hợp lệ có sẵn và làm nó ngắn lại. Góc đã khóa nên khi giữ nguyên bên nào của mảnh nào chạm nhau, bài toán "dời mọi mảnh để ngắn nhất" là quy hoạch tuyến tính, `scipy` giải được chính xác. Xen kẽ với việc tháo một vùng còn hở và xếp lại.

**Bắt đầu từ:** `core.start.nest_marker` với khoảng một nửa thời gian. Mã trong `algorithm.py` hiện đã trả kết quả đó nên chạy được ngay. Hướng này còn ghép được phía sau thuật toán của ba người kia.

| # | Việc | Xong khi |
|---|---|---|
| 1 | Chạy lệnh thử nhanh ở `algorithms/README.md`, đọc `core/check.py` | Thấy bảng kết quả của `tv4_trang` |
| 2 | **Nén:** với mỗi cặp mảnh gần nhau, chọn một đường thẳng ngăn cách và viết điều kiện hai mảnh nằm hai bên. Tìm dx, dy cho mọi mảnh để `L` nhỏ nhất bằng `scipy.optimize.linprog(method="highs")`, lặp tới khi hết giảm | Sơ đồ không bao giờ dài hơn trước, `core.check` không báo lỗi |
| 3 | **Đổi chỗ:** tráo hai mảnh có hộp bao gần bằng nhau (thường là cùng chi tiết khác cỡ), nén lại, giữ nếu ngắn hơn | Ngắn hơn bước 2 ở ít nhất 4 tệp |
| 4 | **Tháo và xếp lại:** bỏ các mảnh trong một cửa sổ dọc 300 đến 600 mm có nhiều chỗ hở, thử thứ tự đặt khác, nén | Ngắn hơn bước 3 |
| 5 | Thỉnh thoảng nhận bản dài hơn một chút để thoát chỗ kẹt (simulated annealing) | Còn cải thiện khi tăng thời gian từ 20 lên 60 giây |

**Gợi ý:** mảnh lõm không có một đường thẳng ngăn cách cả mảnh. Tách mảnh thành các phần lồi rồi ngăn từng phần. Mảnh trong `locks` có dx = dy = 0. Chế độ `one_way` và `kit_one_way` thì chỉ tráo vị trí, không đổi góc riêng một mảnh.

**Rủi ro:** quy hoạch tuyến tính để sai số nhỏ. Chừa khe 0,002 mm giữa hai mảnh rồi mới ghi tọa độ.

## Kết quả

_Ghi: giờ, commit, lệnh đã chạy, hiệu suất chung từng chế độ._
