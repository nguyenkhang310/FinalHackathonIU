# Hai bộ giải khóa góc của Vòng loại

| Thư mục | Góc cho phép |
|---|---|
| `one_way/` | 0° |
| `two_way/` | 0° hoặc 180° cho từng mảnh |

Do nhóm viết trước Vòng Chung kết. [core/start.py](../core/start.py) dùng chúng làm mốc so sánh và phương án dự phòng khi thuật toán chính chưa có sơ đồ hợp lệ: bỏ các giới hạn cũ (tấm 6 m, 30 loại mảnh, 40 mảnh mỗi bộ), dùng khe 0 và xoay sẵn những mảnh đã biết góc để có đủ ba chế độ của đề.

Bốn chương trình C++ tự biên dịch ở lần chạy `npm start` hoặc `npm run bench` đầu tiên. Muốn sửa bộ giải thì chép sang thư mục trong `algorithms/`.
