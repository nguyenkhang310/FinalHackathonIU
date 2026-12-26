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
3. **Phạt theo cỡ mảnh:** hai mảnh lớn chồng nhau bị phạt nặng hơn. Riêng việc này thêm khoảng 1 điểm.
4. **Ép:** ba phần tư thời gian cắt 0,3 đến 1%, kẹt thì đổi chỗ hai mảnh lớn. Phần còn lại cắt mịn dần từ bản tốt nhất.
5. **Nhiều luồng:** mặc định một phần tư số luồng của máy cho mỗi sơ đồ, đổi bằng biến `PRESS_THREADS`. Các luồng dùng chung bản ngắn nhất.

## Kết quả

Đo từ 11:28 đến 12:21 ngày 26/12 trên Ryzen 5 4600H (6 nhân, 12 luồng), 11 tệp × 3 chế độ, khoảng 8 bộ mỗi sơ đồ:

```sh
npm run bench -- start --seconds 20 --workers 4
npm run bench -- tv2_hoang --seconds 20 --workers 4
```

| | Lỗi | Chung | `one_way` | `kit_one_way` | `free` |
|---|---:|---:|---:|---:|---:|
| `start` | 0 | 80,70% | 79,49% | 80,71% | 81,94% |
| TV2, lần 1 | 0 | **84,54%** | 83,18% | 84,96% | 85,51% |
| TV2, lần 2 | 0 | **84,35%** | 82,68% | 85,02% | 85,42% |
| TV2, 1 luồng | 0 | **84,36%** | 82,92% | 84,49% | 85,70% |

Lần 1 hơn `start` ở cả 33 lượt, từ 0,8 đến 9,2 điểm. TV2 mặc định dùng 3 luồng trên máy này. Chạy 1 luồng (`PRESS_THREADS=1`) vẫn được như vậy, nên phần hơn đến từ thuật toán. Bốn lượt chạy cùng lúc đã dùng hết 6 nhân; chưa đo khi máy chỉ giác một sơ đồ.

**Đã thử, không giữ:** bắt đầu từ sơ đồ của `start`, rải mọi mảnh ngẫu nhiên, đổi chỗ ba cặp mảnh một lúc, để các luồng chạy riêng lâu hơn, làm lại từ đầu khi kẹt.

**Còn yếu:** 9968 `one_way` khoảng 75%, V3207-BLUE và 228 `one_way` khoảng 78 đến 79%. Hai lần chạy cùng một mã có thể lệch hơn 1 điểm.
