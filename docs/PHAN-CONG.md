# Phân công

| | Nhiệm vụ | Đầu ra |
|---|---|---|
| **TV1** | Lõi giác sơ đồ | Từ số bộ từng cỡ, trả về sơ đồ ngắn và hợp lệ. Ba chế độ chiều, góc riêng từng chi tiết, mảnh khóa, chiều dài bàn cắt |
| **TV2** | Lập kế hoạch cắt | Từ đơn hàng, trả về ít nhất 3 phương án đúng đơn: sơ đồ, số lớp, bàn trải, giá trị đề xuất |
| **TV3** | Web app | Nhập dữ liệu, thiết lập, hình vẽ, bảng chỉ tiêu, chỉnh tay, xuất JSON và báo cáo |
| **TV4** | Kiểm định và triển khai | Đọc đầu vào, kiểm tra độc lập, 8 chỉ tiêu, API, triển khai, hồ sơ nộp |

## Hàm chung

Bốn phần ghép với nhau qua các hàm này. Muốn đổi thì báo cả nhóm trước.

```python
# TV1 cung cấp, TV2 gọi
nest_marker(data, ratio, mode, angles, max_length, locks, seconds, cancel)
# ratio  = {"S": 2, "M": 2, "L": 1, "XL": 1}
# mode   = "one_way" | "kit_one_way" | "free"
# angles = {"BK": 0, "DAP": 180}   chỉ dùng khi free, chi tiết vắng mặt là tự động
# trả về {"length": mm, "placements": [{set_id, size, piece_id, vertices}]} hoặc None

# TV2 cung cấp, API của TV4 gọi
make_plans(data, limits, mode, angles, seconds, emit, cancel)
# limits = {"max_layers": 80, "max_sets": None, "max_length": None}
# trả về danh sách phương án, mỗi phương án = {"markers": [...], "placements": [...], "suggested": {...}}

# TV4 cung cấp, mọi người gọi
validate(data, result, mode, angles, limits)   # danh sách lỗi, rỗng là đạt
metrics(data, result, seconds)                 # 8 chỉ tiêu
```

- `markers` và `placements` giữ **đúng định dạng đề**. File xuất cho BGK không thêm trường nào khác.
- Đơn vị bên trong là mm. Chỉ đổi sang mét khi hiển thị.
- Tọa độ xuất ít nhất 4 chữ số thập phân, vì làm tròn 2 chữ số có thể ăn gần hết sai số 0,01 mm.

## Đối chiếu yêu cầu của đề

| Mục đề | Yêu cầu | Người làm | Người kiểm tra |
|---|---|---|---|
| 1.2 | Phối cỡ; tính số sơ đồ, số lớp, số bàn trải | TV2 | TV4 |
| 1.2 | Giác sơ đồ tự động | TV1 | TV4 |
| 1.2 | Đúng đơn hàng, không thừa không thiếu | TV2 | TV4 |
| 1.2 | Tối thiểu 3 phương án, chọn hiệu suất cao nhất | TV2 | TV3 |
| 1.2 | Hình vẽ, bảng chỉ tiêu, xuất sơ đồ và báo cáo | TV3 | TV4 |
| 1.2, 3.1 | Tự nhập số lớp, số bộ, chiều dài bàn; ô trống tự đề xuất | TV2 (tính), TV3 (nhập) | TV4 |
| 1.2, 4 | Ba chế độ chiều | TV1 | TV4 |
| 1.2, 5 | Góc 0°/180° riêng từng chi tiết ở chế độ tự do | TV1, TV3 | TV4 |
| 1.2 | Di chuyển, khóa, giác lại phần còn lại | TV3 (thao tác), TV1 (giác lại) | TV2 |
| 1.2 | Báo ngay khi bộ thiếu chi tiết | TV3 | TV4 |
| 1.3 | Nhập sẵn hoặc gợi ý số bộ; hiện chiều dài, hiệu suất | TV3, TV2, TV1 | TV4 |
| 3.1 | Đọc JSON, `W` không sửa được, cỡ vắng trong `order` thì không cắt | TV4, TV3 | TV1 |
| 3.1 | Chạy với rập và đơn khác, không cài sẵn kết quả | Cả nhóm | TV4 |
| 3.2 | Hiện số lớp, số bộ, chiều dài bàn đã đề xuất | TV2, TV3 | TV4 |
| 3.2 | 8 chỉ tiêu, gồm định mức từng cỡ và thời gian theo phút | TV4 (tính), TV3 (hiện) | TV2 |
| 3.2, 3.3 | File JSON `markers` và `placements` | TV4 | TV1 |
| 6 | Mọi điều kiện hợp lệ | TV4 | TV1 |
| 7 | Hiệu suất chung trên nhiều bộ dữ liệu, thời gian khi bằng nhau | TV1, TV2 | TV4 |
| Lưu ý | Link web chạy được, họ tên và MSSV từng người | TV4 | Nhóm trưởng |
| 8 | Khai báo AI, giấy phép, bảo vệ dữ liệu | TV4 | Cả nhóm |
