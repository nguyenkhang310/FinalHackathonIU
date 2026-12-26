# TV3 Nghĩa | Đặt từng mảnh, tìm thứ tự

**Ý tưởng:** với hai mảnh khóa góc, tập vị trí chạm nhau là một đa giác (no-fit polygon, NFP). Tính sẵn cho mọi cặp. Đặt từng mảnh vào đỉnh NFP trống làm sơ đồ ngắn nhất, rồi đổi thứ tự đặt để tìm sơ đồ tốt hơn.

**Bắt đầu từ:** trang giấy trắng với `shapely`. Hướng này cho kết quả đầu tiên rất nhanh, có lợi khi web cần vẽ ngay và khi hai nhóm bằng nhau phải so thời gian.

| # | Việc | Xong khi |
|---|---|---|
| 1 | Tính NFP cho hai đa giác lõm: tách phần lồi rồi hợp tổng Minkowski, lưu lại theo cặp loại mảnh và góc | Mọi đỉnh NFP đều chạm mà không chồng theo `core.check` |
| 2 | Đặt tham lam: mảnh lớn trước, ưu tiên x nhỏ rồi y nhỏ, chấp nhận chui vào khe | Sơ đồ 8 bộ hợp lệ dưới 5 giây |
| 3 | Giữ 5 đến 20 bản dang dở tốt nhất thay vì một (beam search) | Hơn bản tham lam trên 11 tệp |
| 4 | Đổi thứ tự bằng di truyền hoặc luyện kim, đổi chỗ các mảnh gần cùng cỡ | Còn cải thiện khi tăng thời gian từ 20 lên 60 giây |
| 5 | Ba chế độ chiều, mảnh khóa, chiều dài bàn cắt | Đạt `tests/test_core.py` |

**Rủi ro:** Python chậm với 200 đến 400 mảnh. Bước 2 quá 10 giây thì chuyển phần đặt sang C++.

## Kết quả

_Ghi: giờ, commit, lệnh đã chạy, hiệu suất chung từng chế độ._
