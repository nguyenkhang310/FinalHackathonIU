# TV3 Nghĩa | Xếp mảnh lớn trước, rồi rút ngắn dần

**Ý tưởng:** thân áo quần chiếm 70 đến 86% diện tích, nên cách đặt mảnh lớn quyết định chiều dài sơ đồ. Bộ giải tìm chỗ cho riêng mảnh lớn trước, nhét mảnh nhỏ vào khe, rồi rút ngắn từng chút cho tới hết giờ. Mọi sơ đồ phải qua `core/check.py` mới được dùng.

## Một sơ đồ được giác thế nào

| Bước | Tệp | Việc |
|---|---|---|
| 1. Bản đầu | `place.cpp`, `place_*.hpp` | Đặt từng mảnh vào chỗ sát đầu cuộn nhất, thử hàng nghìn thứ tự. Song song với đó, chia mảnh lớn thành các cột chắn ngang khổ. Có sơ đồ hợp lệ sau chưa tới một giây |
| 2. Khung mảnh lớn | `engine/apart.hpp`, `engine/nfp.hpp` | Bỏ mảnh nhỏ ra ngoài, cho mảnh lớn chồng nhau trong tấm vải hơi ngắn rồi tách dần. Cặp nào chồng mãi thì bị phạt nặng hơn, nên cuối cùng một mảnh phải đi chỗ khác. Sau đó nhét mảnh nhỏ vào khe. Chạy lâu hơn khoảng nửa phút thì có thêm một vòng nhanh 2 giây trước, để màn hình sớm có sơ đồ tốt hơn |
| 3. Rút ngắn | `engine/nest.cpp`, `race.hpp`, `patch.hpp`, `relocate.hpp`, `polish.hpp`, `compact.hpp` | Đặt đích ngắn hơn một chút, nhấc các mảnh còn chồng và xếp lại, rồi đẩy tách theo hình thật. Đạt thì lấy làm điểm xuất phát mới |
| 4. Điều phối | `algorithm.py` | Chạy nhiều tiến trình C++ cùng lúc, kiểm từng sơ đồ bằng `core/check.py`, báo ngay bản ngắn hơn, dừng đúng giờ |

Để biết hai mảnh chồng nhau sâu bao nhiêu, bước 2 tra bảng tính sẵn cho mỗi cặp hình (no-fit polygon). Mỗi lần hỏi chỉ là một phép tra, nhanh hơn nhiều so với cắt hai đa giác.

Ba chế độ chiều được đổi ra dữ liệu trước khi gửi cho C++: mảnh phải quay 180° thì gửi hình đã quay, mảnh tự do thì đánh dấu được chọn. Phần C++ không cần biết tới ba chế độ.

## Giác lại sau khi chỉnh tay

`nest_marker(..., start=items)` nhận sơ đồ người dùng đang xem và làm tiếp từ đó. Mảnh khóa đứng yên. Mảnh nào thiếu, sai góc hoặc bị mảnh khóa đè lên thì được đưa xuống cuối sơ đồ, phần còn lại giữ chỗ, rồi rút ngắn như bình thường.

Khóa ngẫu nhiên một phần sơ đồ rồi giác lại 8 giây, 1 nhân, 11 tệp × 3 chế độ, hai lượt. Số là điểm hiệu suất so với sơ đồ trước khi khóa:

| Khóa | Không có `start` | Có `start` |
|---|---:|---:|
| 25% số mảnh | −8,88 | +0,02 |
| 50% số mảnh | −8,06 | +0,01 |
| Kéo một mảnh lệch 60 mm rồi khóa | −0,89 | −0,48 |

## Kế hoạch cắt từ nhiều sơ đồ nhỏ

`plan.py` ở thư mục này nhận ba trường hợp mà nó làm tốt hơn `core/plan.py`: giới hạn chỉ cho tối đa 3 bộ trên một sơ đồ, đơn chỉ có một cỡ, và mọi đơn khi máy cho từ 24 tiến trình trở lên (web trên Modal). Các đơn còn lại do `core/plan.py` lập.

1. Liệt kê các tỷ lệ cỡ (tới 5 bộ với đơn 4 cỡ, tới 24 bộ với đơn 1 cỡ). Đơn trên 4 cỡ có quá nhiều tỷ lệ, nên lấy từ sáu phương án mà `core/plan.py` liệt kê. Bỏ tỷ lệ vượt số bộ hoặc chiều dài bàn cắt.
2. Đoán tỷ lệ nào giác kín hơn bằng mô hình LightGBM nhóm tự huấn luyện ([models/ratio](../../models/ratio/README.md)). Đơn trên 4 cỡ hoặc thiếu mô hình thì dùng công thức. Rồi giác song song, mỗi sơ đồ vài chục giây. Sau mỗi lượt, cập nhật dự đoán độ dài của mọi tỷ lệ rồi chọn tỷ lệ đáng giác nhất tiếp theo. Hai lần giác cùng một sơ đồ lệch nhau tới 1%, nên bản may nhất được giữ lại.
3. Quy hoạch nguyên (HiGHS trong SciPy) chọn tổ hợp phủ **đúng bằng** đơn hàng mà tốn ít vải nhất.
4. 28% giờ cuối: rút ngắn tiếp các sơ đồ của phương án tốt nhất, rồi **ghép đuôi hai sơ đồ thành một** và ép chỗ nối. Sơ đồ nào cũng mất vải ở hai đầu, ghép lại thì bớt được hai đầu. Thử cả hai thứ tự và quay cả sơ đồ 180° khi chế độ cho phép. Sơ đồ ghép là một cột mới của quy hoạch nguyên, nên chỉ được dùng khi tốn ít vải hơn.

### Khi máy có nhiều nhân

Đủ 33 ô, bản hiện tại đạt **89,50%**, xem [docs/DIEM.md](../../docs/DIEM.md). Bảng dưới là phép so trên chín ô lúc chọn cách làm.

Một sơ đồ gần như không nhanh thêm khi có hơn 8 tiến trình, còn nhiều sơ đồ giác cạnh nhau thì dùng hết 32 nhân. Chín trong 33 ô, đo trên Modal, để trống giới hạn, mọi phương án hợp lệ:

| Cách lập kế hoạch | Máy | Thời gian | Chín ô |
|---|---|---|---:|
| `core/plan.py` | 8 nhân | 190 giây | 87,26% |
| `plan.py` | 8 nhân | 190 giây | 87,07% |
| `plan.py` | 32 nhân | 190 giây | 87,70% |
| `plan.py` | 32 nhân | 570 giây | 88,08% |
| `plan.py`, thêm 80 giây ghép đuôi | 32 nhân | 650 giây | **88,28%**, cả chín ô đều tăng |

Đơn nhiều cỡ, 32 nhân, 190 giây, mỗi ô một lượt. Hai cách ngang nhau:

| Đơn | `core/plan.py` | `plan.py` |
|---|---:|---:|
| 6 cỡ, tự do | 90,31% | 90,19% |
| 10 cỡ, mỗi bộ 1 chiều | 86,15% | 86,56% |
| 20 cỡ, tất cả 1 chiều | 85,79% | 85,89% |

Đã thử mà không hơn: ghép nửa sơ đồ này với nửa sơ đồ kia (lai ghép), rút ngắn ngay trong lúc còn tìm tỷ lệ, nhiều lượt ngắn một nhân thay cho lượt dài bốn nhân, 500 tỷ lệ thay cho 130, đổi số hàng và số vòng của bước khung mảnh lớn.

### Khi giới hạn chặt

Giới hạn chặt có thể chỉ để lại một cách chia. Khi đó phương án 2 và 3 là cách chia lớp khác, hoặc cách xếp khác của cùng tỷ lệ cỡ.

11 tệp × 3 chế độ, 4 nhân, 60 giây cho cả đơn, so với `core/plan.py` cùng lúc đo. Mọi phương án đều hợp lệ:

| Người dùng nhập | `core/plan.py` | `plan.py` | Đủ 3 phương án |
|---|---:|---:|---|
| Tối đa 2 bộ | 83,35% | **84,21%** | 24 → 33 trên 33 ca |
| Bàn cắt vừa 2,2 bộ | 83,78% | **84,80%** | 23 → 30, ba ca còn lại có mảnh dài hơn bàn |
| Bàn cắt vừa 3,3 bộ | 85,43% | **85,89%** | 30 → 33 |
| Tối đa 1 bộ | 72,14% | 72,16% | 0 → 30 |

## Kết quả

Hiệu suất chung là tổng diện tích chi tiết chia tổng diện tích vải của cả 33 sơ đồ (11 tệp × 3 chế độ, 8 bộ mỗi sơ đồ). Đo trên máy chủ Modal, mỗi lượt đo có số nhân riêng, mọi sơ đồ đều hợp lệ.

| Bản | Điều kiện | Tất cả 1 chiều | Mỗi bộ 1 chiều | Tự do | **Chung** |
|---|---|---:|---:|---:|---:|
| `start` (mốc của nhóm) | 1 nhân, 20 giây, một lượt | 79,31% | 80,71% | 82,34% | 80,77% |
| TV3 `018cc51` | 1 nhân, 20 giây, ba hạt giống | 84,33% | 86,39% | 87,15% | **85,94%** |
| TV3 `018cc51` | 4 nhân, 60 giây, sáu lượt | 85,47% | 87,32% | 88,37% | **87,04%** |

Tính cả đơn hàng bằng `core/plan.py`, 4 nhân, 300 giây cho cả đơn: **87,14%** (một lượt).

Trên 7 bộ rập ESICUP không thuộc đề (1 nhân, 20 giây, ba hạt giống): 83,90%.

Đã thử mà không giúp: ghép làn của Vòng loại, xếp hàng so le ngay lúc đặt mảnh, đổi lịch khởi động lại, dựng hai khung mảnh lớn rồi chọn một.

## Chạy lại

```sh
# 1 nhân, 20 giây cho mỗi sơ đồ. Máy 16 luồng được 85,7%
npm run bench -- tv3_nghia start --seconds 20
# 4 nhân, 60 giây cho mỗi sơ đồ, điều kiện của số 87%. Máy 16 luồng chạy khoảng 17 phút
TV3_WORKERS=4 npm run bench -- tv3_nghia --workers 2 --seconds 60
npm test -- algorithms/tv3_nghia/tests tests/test_core.py
```

- `TV3_WORKERS` là số tiến trình C++ cho một sơ đồ. Không đặt thì web dùng từ 4 tới 8 (đặt trong `core/jobs.py`), còn `npm run bench` dùng 1 cho mỗi lượt, vì bench chạy nhiều lượt cùng lúc. Trong container nên đặt tay, vì máy báo số luồng của cả máy chủ.
- **Đừng để tổng số tiến trình vượt số nhân thật.** `--workers` (số lượt cùng lúc) × `TV3_WORKERS` phải không quá số nhân thật của máy, thường bằng nửa số luồng. Bench mặc định chạy nửa số luồng lượt cùng lúc. Vì vậy `TV3_WORKERS=4` mà không có `--workers` sẽ chạy gấp bốn số nhân, mỗi sơ đồ chỉ còn khoảng 1/4 thời gian thật, và hiệu suất tụt về khoảng 84%.
- Lần chạy đầu cần `g++` hoặc `clang++` để biên dịch, mất khoảng một phút. Trong lúc đó `core/start.py` giác thay.

## Nguồn mã

- Bước 3 lấy từ bộ giải Vòng loại của chính nhóm, sửa cho luật mới: khóa góc, cho chạm nhau, dừng đúng giờ.
- Bước 1, 2, 4 viết trong giờ thi, có AI hỗ trợ. Xem [AI-USAGE.md](../../AI-USAGE.md).
- Bước 2 dùng ý tưởng đã công bố: guided local search với trọng số từng cặp (Umetani và cộng sự; Sparrow, arXiv 2509.13329). Không chép mã của họ. Sparrow chỉ được chạy riêng để làm mốc so.

## Giới hạn đã biết

- 9968, 228 và V3207 ở chế độ "tất cả 1 chiều" vẫn yếu nhất: thân quần một đầu to một đầu nhỏ, không được quay thì khó khít.
- Hai lần chạy cùng mã lệch nhau khoảng 0,1 đến 0,2 điểm trên cả 33 ca, và tới 3 điểm trên một ca.
- Khóa nhiều mảnh rồi giác lại mà không đưa `start` thì phần còn lại xếp lại từ đầu, sơ đồ dài hơn nhiều.
