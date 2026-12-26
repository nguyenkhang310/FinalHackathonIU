# TV2 Hoàng | Cho chồng tạm rồi tách

**Ý tưởng:** lấy sơ đồ hợp lệ, cắt bớt 0,5 đến 1% chiều dài nên có mảnh chồng nhau. Lần lượt dời mảnh đang chồng tới chỗ ít chồng nhất, tăng trọng số cho cặp mắc kẹt lâu. Hết chồng thì lưu lại và cắt tiếp. Đây là cách của [Sparrow](https://arxiv.org/abs/2509.13329). Góc chỉ có 0° và 180° nên mỗi lần dời chỉ tìm trên x và y.

**Bắt đầu từ:** không cần sơ đồ có sẵn. Mảnh lớn vào trước, mỗi mảnh ở chỗ ít chồng nhất, rồi tách ra. Cách này cho sơ đồ đầu tiên sau khoảng 0,2 đến 2 giây và không phụ thuộc `core/start.py`.

| # | Việc | Xong khi |
|---|---|---|
| 1 | Hàm đo độ chồng của hai đa giác, có lưới hoặc cây để tìm nhanh các mảnh gần | Khớp với `core.check.overlaps` trên 100 cặp ngẫu nhiên |
| 2 | Vòng tách một mảnh: lấy mẫu vị trí, chọn chỗ ít chồng, tinh chỉnh | Tách được sơ đồ bị ép 0,5% |
| 3 | Trọng số theo cặp, đổi chỗ hai mảnh lớn khi kẹt | Ngắn hơn `start` ở ít nhất 6 trên 11 tệp |
| 4 | Ba chế độ: `one_way` cấm quay, `kit_one_way` quay cả bộ cùng lúc, `free` quay từng mảnh | Đạt `tests/test_core.py` |
| 5 | Viết phần nặng bằng C++, chạy song song | Dừng đúng giờ, trả bản hợp lệ gần nhất |

**Lưu ý:** tự viết theo bài báo. Muốn dùng mã ngoài thì xem giấy phép và ghi vào `AI-USAGE.md` trước.

**Rủi ro:** gần xong vẫn còn chồng vài phần trăm mm. Phải tách sạch, không làm tròn cho qua.

## Cách làm trong mã

| Tệp | Làm gì |
|---|---|
| [press.cpp](press.cpp) | Toàn bộ việc tìm kiếm. Tự viết theo bài báo, không chép mã Sparrow |
| [algorithm.py](algorithm.py) | Biên dịch khi mã đổi, gọi `press`, đọc từng sơ đồ ngắn hơn và báo ngay |
| [test_press.py](test_press.py) | So 3.000 cặp mảnh với `core.check.overlaps`; góc đặt riêng, chiều dài bàn, mảnh khóa, nút dừng |

1. **Vùng cấm (NFP):** góc chỉ có 0° và 180° nên mỗi cặp mảnh chỉ cần tính vùng cấm một lần. Độ chồng là khoảng cách từ một điểm tới viền vùng đó: chính xác, không cần mô phỏng mảnh bằng các hình tròn như Sparrow.
2. **Tách:** mỗi mảnh đang chồng thử 36 vị trí, tinh chỉnh ba chỗ tốt nhất và chỗ đang đứng, rồi bước đúng lên viền để hết chồng. Cặp kẹt lâu bị tăng trọng số.
3. **Phạt theo cỡ mảnh:** hai mảnh lớn chồng nhau bị phạt nặng hơn, theo diện tích mũ 0,6. Riêng việc này thêm khoảng 1 điểm, và mũ 0,6 hơn mũ 0,35 thêm 0,3 điểm.
4. **Ép:** ba phần tư thời gian cắt 0,3 đến 1%, kẹt thì đổi chỗ hai mảnh lớn. Phần còn lại cắt mịn dần từ bản tốt nhất.
5. **Tìm mảnh gần:** tập bit theo cột và hàng, lấy từ hàm `around` của Khang (TV1), nên không phải quét mọi mảnh. Cùng với phép đo độ chồng viết bằng véc-tơ 8 số, số lần dời mảnh trong cùng thời gian tăng 34 đến 44%.
6. **Nhiều luồng:** mặc định một phần tư số luồng của máy cho mỗi sơ đồ, đổi bằng biến `PRESS_THREADS`. Các luồng dùng chung bản ngắn nhất.
7. **Nhiều nhóm:** khi máy chỉ giác một sơ đồ (như trên web), chạy số luồng ÷ `PRESS_THREADS` tiến trình riêng, mỗi tiến trình một hướng tìm, lấy bản ngắn nhất. `npm run bench` dùng một nhóm vì đã chạy nhiều sơ đồ cùng lúc. Đổi bằng biến `PRESS_GROUPS`. Trong container nên đặt cả hai biến, vì máy có thể báo số nhân của máy chủ.
8. **Ép tiếp:** tham số `start` nhận một sơ đồ hợp lệ rồi ép tiếp từ đó.

## Kết quả

Đo ngày 26/12 trên Ryzen 5 4600H (6 nhân, 12 luồng), 11 tệp × 3 chế độ, khoảng 8 bộ mỗi sơ đồ. Mỗi sơ đồ dùng 3 luồng:

```sh
npm run bench -- tv2_hoang --seconds 20 --workers 4
```

| | Lỗi | Chung | `one_way` | `kit_one_way` | `free` |
|---|---:|---:|---:|---:|---:|
| `start` | 0 | 80,70% | 79,49% | 80,71% | 81,94% |
| TV1 Khang | 0 | 83,60% | 82,19% | 83,54% | 85,13% |
| TV2 trước khi ghép, lần 1 | 0 | 84,54% | 83,18% | 84,96% | 85,51% |
| TV2 trước khi ghép, lần 2 | 0 | 84,35% | 82,68% | 85,02% | 85,42% |
| **TV2 sau khi ghép, lần 1** | 0 | **85,07%** | 83,69% | 85,24% | 86,31% |
| **TV2 sau khi ghép, lần 2** | 0 | **85,10%** | 83,75% | 85,49% | 86,11% |

TV1 được đo với `NEST_THREADS=3`, sau khi sửa một dòng để GCC 15 biên dịch được (`geometry.hpp` dòng 262, `{}` thành `Block{}`). Chưa đo khi máy chỉ giác một sơ đồ.

**Các phần khác của TV1 đã thử ghép, không giữ:**

| Phần | Đo được |
|---|---|
| Ép cuối bằng quy hoạch tuyến tính (`polish.py`) | Thêm 0,00 đến 0,04 điểm. TV2 tìm trên hình gốc nên gần như không còn khe để ép |
| Lưới độ sâu tính sẵn để loại sớm chỗ xấu | Không nhanh hơn |
| Dời, quay lát cắt, rải mảnh nhỏ khi kẹt | Không hơn việc đổi chỗ hai mảnh lớn |
| Các luồng chạy riêng lúc đầu | 84,90% và 85,09%, so với 85,18% và 85,39% khi tắt (cùng seed) |

**Đã thử, không giữ:** bắt đầu từ sơ đồ của `start`, rải mọi mảnh ngẫu nhiên, đổi chỗ ba cặp mảnh một lúc, để các luồng chạy riêng lâu hơn, làm lại từ đầu khi kẹt, giác hai nửa sơ đồ rồi nối lại (84,77 đến 84,94% so với 85,18%).

### Cả đơn hàng

11 tệp × 3 chế độ, 40 giây mỗi đơn, không lỗi. `core/plan.py` thử nhanh ba phương án trong 45% thời gian, rồi dồn phần còn lại cho phương án ít vải nhất, ép tiếp từ sơ đồ đã có.

| | Chung | `one_way` | `kit_one_way` | `free` |
|---|---:|---:|---:|---:|
| Kế hoạch cũ, 1 nhóm (Ryzen, 4 đơn cùng lúc) | 84,03% | 82,76% | 84,61% | 84,74% |
| Kế hoạch cũ, 4 nhóm (Modal) | 84,85% | 83,54% | 85,37% | 85,68% |
| **Loại dần, 4 nhóm (Modal)** | **85,90%** | 84,24% | 86,45% | 87,07% |

Modal: 6 nhân cho mỗi đơn, 3 luồng × 4 nhóm. Đơn lâu nhất mất 40,2 giây. Chưa đo cả bộ trên máy Ryzen khi mỗi lúc chỉ chạy một đơn. Dưới 10 giây có thể chưa đủ ba phương án.

**Còn yếu:** 9968 `one_way` khoảng 77%, 228 `one_way` khoảng 79%, V3207-BLUE `one_way` khoảng 81%. Hai lần chạy cùng một mã có thể lệch hơn 1 điểm.
