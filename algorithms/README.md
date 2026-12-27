# Thuật toán giác sơ đồ

> **Điểm hiện tại của `master` là 89,50%**, xem [docs/DIEM.md](../docs/DIEM.md). Các số dưới đây là những lần đo lúc chọn thuật toán, trên máy ít nhân hơn.

Bốn người viết bốn thuật toán cho **cùng một hàm**, đo bằng cùng một lệnh, rồi chọn một. Bản chính thức là [TV3](tv3_nghia/README.md). Ba bản kia giữ nguyên trên nhánh riêng:

| Nhánh | Người | Hướng |
|---|---|---|
| **`master`**, [tv3_nghia](tv3_nghia/README.md) | TV3 Nghĩa | Xếp mảnh lớn trước, nhét mảnh nhỏ vào khe, rồi rút ngắn dần |
| [`tv1-khang`](https://github.com/nguyenkhang310/FinalHackathonIU/tree/tv1-khang) | TV1 Khang | Ép ngắn, tách chồng, rồi hoàn thiện chính xác |
| [`tv2-hoang`](https://github.com/nguyenkhang310/FinalHackathonIU/tree/tv2-hoang) | TV2 Hoàng | Cho chồng tạm rồi tách, ép ngắn dần |
| [`tv4-trang`](https://github.com/nguyenkhang310/FinalHackathonIU/tree/tv4-trang) | TV4 Trang | Nhận sơ đồ có sẵn, tháo một vùng xếp lại rồi nén |

## Vì sao chọn TV3

Đo ngày 26/12/2026 trên Apple M1, 11 tệp × 3 chế độ, mỗi sơ đồ 8 bộ. Cả 33 sơ đồ đều hợp lệ ở mọi dòng.

| Bản | Điều kiện | `one_way` | `kit_one_way` | `free` | **Chung** |
|---|---|---:|---:|---:|---:|
| TV1 | 20 giây, 4 sơ đồ cùng lúc | 82,10% | 84,25% | 85,14% | 83,81% |
| TV3 | 20 giây, 4 sơ đồ cùng lúc, 2 tiến trình | 83,32% | 85,88% | 86,73% | **85,29%** |
| TV3 | 60 giây, 2 sơ đồ cùng lúc, 4 tiến trình | 85,08% | 86,95% | 88,18% | **86,72%** |

Trên máy chủ có đủ 4 nhân cho mỗi sơ đồ, TV3 đạt 87,04% trong 60 giây, trung bình sáu lượt. TV2 và TV4 ghi số đo trong README của nhánh, đo trên máy khác nên không đặt chung bảng.

### Cả đơn hàng

Một đơn phải giác nhiều sơ đồ trong cùng thời gian, nên số này thấp hơn số của một sơ đồ. Đo trên máy chủ, 4 nhân, cách lập kế hoạch trong `core/plan.py`.

| Kế hoạch | Thời gian | Số trường hợp | Chung |
|---|---|---:|---:|
| Cách cũ | 60 giây | 33, hai lượt | 86,16% |
| Hiện tại: thử ba phương án rồi dồn thời gian cho phương án tốt nhất | 60 giây | 33, hai lượt | **86,63%** |
| Hiện tại | 300 giây | 33, một lượt | **87,33%** |

Chạy lâu hơn thì kín hơn. Mười tệp ở `kit_one_way` và `free`: 87,62% trong 60 giây, 88,36% trong 300 giây (hai lượt), 88,51% trong 600 giây (một lượt).

Đã thử mà không hơn khi chạy lại: bốn phương án thay vì ba, loại dần qua nhiều vòng, giác lại phương án tốt nhất từ đầu, ưu tiên số bộ chẵn cho quần dài, bỏ sơ đồ to với mẫu mảnh ngắn, một nhân cho mỗi sơ đồ nhưng lâu gấp bốn, dùng `algorithms/tv3_nghia/plan.py` cho mọi đơn. Dùng 16 nhân trong 60 giây chỉ hơn 4 nhân 0,17 điểm.

## Hàm phải viết

Mỗi thuật toán là một thư mục có `algorithm.py`. `core/nest.py` tự tìm thấy thư mục mới. Giữ nguyên tên và tham số:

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
| `report(items)` | Gọi mỗi khi có sơ đồ đủ bộ ngắn hơn. Web dùng để vẽ ngay |
| `cancel()` | Trả `True` khi người dùng bấm dừng |
| `start` | Không bắt buộc. Sơ đồ đang xem, để làm tiếp từ đó khi giác lại. Chỉ được gửi nếu hàm có tham số này |

- Đánh số bộ bằng `core.data.sets_of(ratio)`: 1, 2, 3… từ cỡ nhỏ tới cỡ lớn. Tệp có thể có cỡ bất kỳ (XS, 3XL, 38), nên đừng viết sẵn danh sách cỡ.
- Chi tiết 180° là `[-x, -y]` rồi dời. Không lật, không đổi thứ tự đỉnh.
- Không cần tự tính chiều dài hay khoảng cách giữa các mảnh. `core/nest.py` và `core/spacing.py` lo phần đó: khi người dùng nhập khoảng cách, thuật toán nhận mảnh đã nới viền. `core/nest.py` kiểm tra lại từng kết quả và chỉ giữ sơ đồ hợp lệ ngắn nhất.
- Xếp không được thì trả `None`. Đừng trả sơ đồ thiếu mảnh hoặc chồng mảnh.
- Cần C++ thì để tệp `.cpp` và lệnh biên dịch trong thư mục của mình, tệp chạy đặt ở `.cache/`.

## Đo

```sh
npm run bench -- tv3_nghia --cases Z80252,228 --modes one_way --seconds 10    # thử nhanh
npm run bench -- tv3_nghia start --seconds 20                                 # 11 tệp × 3 chế độ, so với điểm khởi đầu
TV3_WORKERS=4 npm run bench -- tv3_nghia --workers 2 --seconds 60             # điều kiện của số 87%, trên máy 8 nhân
npm run bench -- tv3_nghia --plan --workers 1 --seconds 60                    # cả đơn hàng, 3 phương án
```

Hiệu suất chung tính như mục 7 của đề. Kết quả đầy đủ nằm trong `.cache/bench/`. `--workers` nhân `TV3_WORKERS` không nên vượt số nhân của máy.

**Hai lần chạy cùng một mã vẫn lệch nhau**, có tệp tới 1 điểm khi chỉ cho 8 giây. Chỉ coi là tốt hơn khi hơn trên cả 11 tệp và chạy lại vẫn hơn.

## Quy ước

- Không nhận diện tệp theo tên, không lưu sẵn kết quả, không nới sai số trong `core/check.py`.
- Đổi thuật toán hoặc `core/` thì làm trên nhánh riêng, kèm số đo, rồi mới gộp vào `master`.
