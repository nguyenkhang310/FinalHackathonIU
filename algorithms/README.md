# Bốn thuật toán giác sơ đồ

Giai đoạn 1: bốn người viết bốn thuật toán khác nhau cho **cùng một hàm**, đo bằng cùng một lệnh, rồi lấy bản tốt nhất làm lõi sản phẩm. Ai cũng bắt đầu từ kết quả của `core/start.py` và phải vượt nó.

| Thư mục | Người | Hướng |
|---|---|---|
| [tv1_khang](tv1_khang/README.md) | TV1 Khang | Ghép làn: dồn mảnh thành các hàng khít theo khổ vải |
| [tv2_hoang](tv2_hoang/README.md) | TV2 Hoàng | Cho chồng tạm rồi tách, ép ngắn dần |
| [tv3_nghia](tv3_nghia/README.md) | TV3 Nghĩa | Đặt từng mảnh vào chỗ trống tốt nhất, tìm thứ tự đặt |
| [tv4_trang](tv4_trang/README.md) | TV4 Trang | Nhận sơ đồ có sẵn, tháo một vùng xếp lại rồi nén |

## Hàm phải viết

Trong `algorithm.py` của mình, giữ nguyên tên và tham số:

```python
def nest_marker(data, ratio, mode, angles=None, max_length=None, locks=(),
                seconds=30, report=None, cancel=None):
    return [{"set_id": 1, "size": "S", "piece_id": "BK", "vertices": [[x, y], ...]}, ...]
```

| Tham số | Nghĩa |
|---|---|
| `data` | `W`, `order`, `pieces` như tệp đề, đã kiểm tra. `W` ở đây là khổ **đã trừ biên vải** |
| `ratio` | Số bộ từng cỡ, ví dụ `{"S": 2, "M": 1}` |
| `mode` | `"one_way"` tất cả 1 chiều, `"kit_one_way"` mỗi bộ 1 chiều, `"free"` tự do |
| `angles` | Chỉ dùng khi `free`: `{"BK": 180}` là chi tiết người dùng đã đặt góc. Vắng mặt thì tự chọn |
| `max_length` | Chiều dài bàn cắt, mm. `None` là không giới hạn |
| `locks` | Các mảnh đã khóa, cùng dạng với kết quả. Trả lại y nguyên |
| `seconds` | Thời gian được dùng. Dừng trước khi hết |
| `report(items)` | Gọi mỗi khi có sơ đồ đủ bộ ngắn hơn. Web sẽ dùng để vẽ ngay |
| `cancel()` | Trả `True` khi người dùng bấm dừng |

- Đánh số bộ bằng `core.data.sets_of(ratio)`: 1, 2, 3… theo thứ tự S, M, L, XL.
- Chi tiết 180° là `[-x, -y]` rồi dời. Không lật, không đổi thứ tự đỉnh.
- Không cần tự tính chiều dài hay biên vải. `core/nest.py` lo phần đó, kiểm tra lại từng kết quả và chỉ giữ sơ đồ hợp lệ ngắn nhất.
- Xếp không được thì trả `None`. Đừng trả sơ đồ thiếu mảnh hoặc chồng mảnh.
- Cần C++ thì để tệp `.cpp` và lệnh biên dịch trong thư mục của mình, tệp chạy đặt ở `.cache/`.

## Đo

```sh
npm run bench -- tv4_trang --cases Z80252,228 --modes one_way --seconds 10    # thử nhanh
npm run bench -- tv4_trang start --seconds 20                                 # 11 tệp × 3 chế độ, so với điểm khởi đầu
npm run bench -- tv4_trang --plan --seconds 60                                # cả đơn hàng, 3 phương án
npm test -- tests/test_core.py                                                # đúng quy ước chưa
```

Hiệu suất chung tính như mục 7 của đề. Kết quả đầy đủ nằm trong `.cache/bench/`.

**Điểm phải vượt**, đo trên Apple M1, mỗi lượt 20 giây, 4 lượt cùng lúc, sơ đồ khoảng 8 bộ, cả 33 lượt hợp lệ:

| | Chung | `one_way` | `kit_one_way` | `free` |
|---|---:|---:|---:|---:|
| `start` | 80,76% | 79,27% | 81,03% | 82,02% |

Yếu nhất là 9968, 232161 và 228 (72 đến 80%), còn nhiều chỗ để cải thiện. Trên máy khác, chạy lại `start` để có mốc của máy đó.

**Hai lần chạy cùng một mã vẫn lệch nhau**, có tệp tới 1 điểm khi chỉ cho 8 giây. Chỉ coi là tốt hơn khi hơn trên cả 11 tệp và chạy lại vẫn hơn.

## Quy ước

- Chỉ sửa trong thư mục của mình, trên nhánh riêng (`tv4-trang`…). Cần đổi `core/` thì nhắn cả nhóm trước.
- Không nhận diện tệp theo tên, không lưu sẵn kết quả, không nới sai số trong `core/check.py`.
- Đẩy nhánh lên ít nhất 2 giờ một lần, kèm số đo trong phần "Kết quả" của README thư mục mình.
