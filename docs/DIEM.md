# Điểm hiện tại: 89,50%

Hiệu suất cả đơn hàng của bản `master`, đo ngày 27/12/2026. Điểm là trung bình cộng của 33 ô (11 tệp × 3 chế độ quay), cùng cách tính với [tb.py](../tools/modal/tb.py). Cả 33 ô đều hợp lệ và có đủ 3 phương án.

| Tất cả 1 chiều | Mỗi bộ 1 chiều | Tự do | **Chung** |
|---:|---:|---:|---:|
| 87,82% | 90,03% | 90,65% | **89,50%** |

## Từng tệp

| Tệp | Tất cả 1 chiều | Mỗi bộ 1 chiều | Tự do | Trung bình |
|---|---:|---:|---:|---:|
| 228 | 82,16 | 86,16 | 87,96 | **85,43** |
| 232161 | 87,44 ᵃ | 88,97 | 89,98 | **88,80** |
| 282626 | 89,69 ᵃ | 91,20 | 91,71 | **90,87** |
| 44720 | 90,44 ᵃ | 90,55 | 91,73 | **90,91** |
| 54304 | 89,01 | 90,06 | 90,87 | **89,98** |
| 9968 | 78,79 | 86,57 | 86,59 | **83,98** |
| IN51 | 87,84 ᵃ | 91,29 | 91,12 | **90,08** |
| PPJ-QJM-002-100CT | 88,08 ᵃ | 89,98 | 90,57 | **89,54** |
| V3207-BLUE | 85,57 ᵃ | 87,77 | 88,61 | **87,32** |
| Z80252 | 91,85 ᵃ | 92,67 | 92,86 | **92,46** |
| dev3-105-pcs | 95,15 ᵇ | 95,15 ᵇ | 95,15 ᵇ | **95,15** |
| **11 mẫu** | **87,82** | **90,03** | **90,65** | **89,50** |

- Không ghi chú: đo với 96 nhân, 570 giây. Có 23 ô.
- ᵃ Đo với 32 nhân, 570 giây. Có 7 ô. Web đang chạy chế độ Tất cả 1 chiều đúng ở mức này, vì tăng lên 96 nhân chỉ thêm 0,02 điểm.
- ᵇ Lấy từ bản 8 nhân, 190 giây, chưa đo lại. Có 3 ô.

## Cao nhất từng đạt

Lấy lượt tốt nhất của từng ô trong mọi lượt đã chạy trên Modal, trung bình là **89,54%**. Đây là cao nhất của từng ô, không phải điểm của một lần chạy, nên con số để báo cáo vẫn là 89,50%.

| Tệp | Tất cả 1 chiều | Mỗi bộ 1 chiều | Tự do | Trung bình |
|---|---:|---:|---:|---:|
| 228 | 82,19 | 86,16 | 87,96 | **85,44** |
| 232161 | 87,44 | 89,01 | 89,98 | **88,81** |
| 282626 | 89,69 | 91,34 | 91,71 | **90,91** |
| 44720 | 90,44 | 90,82 | 91,80 | **91,02** |
| 54304 | 89,07 | 90,06 | 90,87 | **90,00** |
| 9968 | 78,79 | 86,57 | 86,59 | **83,98** |
| IN51 | 87,84 | 91,29 | 91,29 | **90,14** |
| PPJ-QJM-002-100CT | 88,08 | 90,37 | 90,57 | **89,67** |
| V3207-BLUE | 85,57 | 87,77 | 88,61 | **87,32** |
| Z80252 | 91,85 | 92,67 | 92,90 | **92,48** |
| dev3-105-pcs | 95,15 | 95,15 | 95,15 | **95,15** |
| **11 mẫu** | **87,83** | **90,11** | **90,68** | **89,54** |

[diem-cao-nhat.csv](../tools/modal/ket-qua/diem-cao-nhat.csv) ghi kế hoạch của từng ô: số bộ từng cỡ, chiều dài và số lớp của mỗi sơ đồ, giới hạn, thời gian và lúc chạy. Cả 33 kế hoạch đã qua `core/check.py` với tệp của Ban Tổ chức. Tệp này chỉ để đối chiếu, phần mềm không đọc nó khi tính.

## Điều kiện đo

| | |
|---|---|
| Nơi chạy | Trang web trên Modal, gửi lượt tính như người dùng bấm Tối ưu |
| Thời gian | 570 giây mỗi chế độ, ba chế độ chạy cùng lúc. Ô lâu nhất 598 giây kể cả mở máy, nên một tệp xong trong 10 phút |
| Giới hạn | Để trống số lớp, số bộ và chiều dài bàn. Riêng ba ô ᵇ đo với 80 lớp, bàn 8.000 mm |
| Khổ vải, khoảng cách giữa các mảnh | Khổ của tệp, 0 mm (mảnh được chạm nhau) |
| Số lượt | Mỗi ô một lượt |
| Kiểm tra | Tải tệp JSON xuất ra rồi kiểm tra lại bằng `core/check.py` trên máy khác |

## Khi dùng con số này

- **Nói đủ điều kiện:** "89,50% trên 11 tệp × 3 chế độ, để trống giới hạn, chạy trên Modal".
- **Chưa đo với 80 lớp và bàn 8.000 mm ở mức máy này.** Nhiều sơ đồ tốt nhất dài hơn 8 m, nên bàn ngắn sẽ cho điểm thấp hơn.
- **Chạy lại sẽ lệch một chút.** Khi tăng từ 32 lên 96 nhân, 14 ô tăng và 6 ô giảm, từng ô lệch từ −0,40 đến +1,03 điểm.
- **Chạy trên máy cá nhân sẽ thấp hơn**, vì ít nhân hơn.
- **Tệp mới có điểm khác.** Điểm tùy hình dạng rập: thấp nhất là 9968 (83,98%), cao nhất là dev3-105-pcs (95,15%).

## Để web đạt mức này

1. Đưa web lên bằng `MORE=64 modal deploy tools/modal/web.py`. Thiếu `MORE=64` thì chỉ được mức 32 nhân.
2. Trên web, chọn **Cả 3 chế độ** và **10 phút**. Mặc định là 190 giây.
3. Muốn chạy nhiều tệp, thả tối đa 10 tệp cùng lúc. Hàng đợi tính lần lượt, mỗi tệp đủ 10 phút. Giữ thẻ trình duyệt mở tới khi xong.
4. Máy tính hoặc máy chủ tắt giữa chừng thì web giữ kế hoạch trọn đơn tốt nhất tới lúc đó, đã qua `core/check.py`. Đừng tải lại trang, hãy bấm Xuất JSON.

## Tự kiểm tra

Số liệu gốc của 33 ô nằm trong [diem-hien-tai.csv](../tools/modal/ket-qua/diem-hien-tai.csv), cột `nguon` ghi số nhân và thời gian của từng ô.

```sh
python tools/modal/tb.py tools/modal/ket-qua/diem-hien-tai.csv                # cộng lại, ra 89.50
python tools/modal/do_web.py https://<địa chỉ web> --seconds 570 --table 0 --at-once 6    # đo lại từ đầu
```

Đo lại đủ 33 ô ở mức 96 nhân tốn khoảng 20 USD trên Modal, và mất khoảng một giờ.

## Các mốc

Cùng 33 ô, để trống giới hạn:

| Bản | Máy mỗi chế độ | Thời gian | Tất cả 1 chiều | Mỗi bộ 1 chiều | Tự do | Chung |
|---|---|---|---:|---:|---:|---:|
| Kế hoạch của `core/plan.py` | 8 nhân | 190 giây | 86,62% | 88,85% | 89,56% | 88,34% |
| Nhiều sơ đồ nhỏ và ghép đuôi | 32 nhân | 570 giây | 87,81% | 89,81% | 90,33% | 89,32% |
| **Thêm máy phụ (hiện tại)** | **96 nhân** | **570 giây** | **87,82%** | **90,03%** | **90,65%** | **89,50%** |

Phần lớn mức tăng đến từ việc dùng nhiều nhân và nhiều thời gian hơn. Cách lập kế hoạch: [tv3_nghia/README.md](../algorithms/tv3_nghia/README.md). Cách đo và chi phí: [tools/modal/README.md](../tools/modal/README.md).
