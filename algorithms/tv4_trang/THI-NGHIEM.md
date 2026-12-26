# Nhật ký thí nghiệm TV4

**Tiến độ chung: 79%** ████████████████░░░░

Cập nhật: 26/12/2026, 16:25. Máy: Windows 10, i5-7200U, 2 nhân, 4 luồng.

|   % | Việc                            | Ghi chú                                                |
| --: | ------------------------------- | ------------------------------------------------------ |
|  95 | 0. Repo chạy thẳng trên Windows | `bench`, build web, kiểm thử chạy được. Còn thử mở web |
| 100 | 1. Lấy mốc `start` trên máy này | 80,3% theo công thức của đề                            |
| 100 | 2. Nén bằng LP                  | Một vòng 0,02–0,4 giây, trước là 4–13 giây             |
| 100 | 3. Đổi chỗ                      | Tráo mảnh cùng cỡ và mảnh lớn                          |
| 100 | 4. Tháo và xếp lại              | Đã thử, thấp hơn nên bỏ (TN8)                          |
| 100 | 5. Đo 11 tệp × 3 chế độ         | 84,4%, hơn `start` 4,1% (TN9)                          |
|  30 | 6. Chạy sau thuật toán khác     | `improve` đã sẵn sàng, chưa chạy                       |
| 100 | D1. API                         | Khang đã làm: `core/api.py`, `core/jobs.py`            |
|  95 | D2. Dữ liệu lạ                  | 11 ca × 3 chế độ và 11 tệp hỏng, đều đạt               |
|   0 | D3. Link công khai              | Cần tài khoản của nhóm                                 |
|   0 | D4. Slide, video, kịch bản      |                                                        |

_Phần trăm là ước lượng. Dòng chung tính theo trọng số: thuật toán (việc 2–4) 40, đo đạc (việc 1, 5, 6) 20, phần D 30, Windows 10._

## Thí nghiệm

### TN1. Nén LP bản thử, viết toàn bằng Python (khoảng 11:15, WSL)

Sơ đồ 8 bộ, `start` 20 giây rồi nén **thêm** 19–24 giây, mỗi tệp một lần.

| Tệp, chế độ        | `start` | Sau nén | Tăng (điểm) | Lỗi |
| ------------------ | ------: | ------: | ----------: | --: |
| 228, `kit_one_way` |  77,25% |  77,82% |       +0,57 |   0 |
| Z80252, `one_way`  |  85,81% |  86,10% |       +0,29 |   0 |
| 9968, `one_way`    |  73,38% |  73,46% |       +0,08 |   0 |

**Kết luận:** nén đúng nhưng 4–13 giây một vòng. LP chỉ mất 0,01–0,24 giây, phần còn lại là vòng lặp Python tìm đường ngăn cách. Quyết định: chuyển phần đó sang C++.

### TN2. Kiểm tra phần C++ (12:33)

- Tách phần lồi: 0 lỗi trên 704 hình của 11 tệp, khoảng 1 giây mỗi tệp (bản thử sáng 2–15 giây).
- Khe giữa hai mảnh: khớp `shapely` ở 164/164 cặp gần nhau. Mất 1 ms cho khoảng 2.000 dòng.
- Độ chồng tính sẵn: khớp cách tính trực tiếp ở 300/300 cặp.

### TN3. Cắt ngắn rồi gỡ chồng (12:38 – 12:42)

Bắt đầu từ cùng một sơ đồ `start` 8 giây, chạy thêm 11 giây. Mỗi cấu hình một lần, một hạt giống. Số trong bảng là hiệu suất (%).

| Phiên bản                           | 9968 `one_way` | 228 `kit_one_way` | 232161 `free` | Z80252 `one_way` | Tăng chung |
| ----------------------------------- | -------------: | ----------------: | ------------: | ---------------: | ---------: |
| Sơ đồ ban đầu                       |          72,50 |             77,25 |         75,20 |            85,81 |            |
| A. Bản đầu                          |          72,94 |             79,59 |         78,29 |            86,35 |      +1,52 |
| B. Bỏ qua chồng dưới 0,5 mm khi tìm |          73,30 |             79,92 |         80,91 |            86,55 |      +2,26 |
| C. Như B, tính sẵn phép thử chồng   |          73,32 |             79,54 |         81,47 |            86,42 |      +2,23 |

**Lưu ý:** đây là mức tăng khi có **thêm** 11 giây, chưa phải so với `start` cùng tổng thời gian. B và C chênh nhau ít hơn độ nhiễu.

### TN4. Vì sao nhiều lần thử thất bại (12:41)

Theo dõi phần chồng còn lại theo thời gian, mỗi ca 3 điểm cắt:

| Cắt  | 232161                       | 9968               | Z80252           |
| ---- | ---------------------------- | ------------------ | ---------------- |
| 0,3% | 3/3 hết chồng trong 0,5 giây | 3/3 trong 1,5 giây | 3/3 trong 4 giây |
| 0,6% | 3/3 trong 1 giây             | 1/3 trong 4 giây   | 0/3              |
| 1,0% | 3/3 trong 1 giây             | 2/3 trong 4 giây   | 0/3              |

**Kết luận:** bản A–C bỏ cuộc sau 0,9 giây là quá sớm. Quyết định: theo một lần thử chừng nào còn tiến triển, tự chỉnh độ cắt theo tốc độ gỡ. Đang đo (bản D).

### TN5. Dò tham số (12:44 – 12:48)

Từ sơ đồ `start` 8 giây, thêm 10 giây, 4 ca × 2 hạt giống, 3 lượt cùng lúc.

| Cấu hình                                           | Tăng chung (điểm) |
| -------------------------------------------------- | ----------------: |
| D. Theo đuổi tới 1,2 giây không tiến triển         |             +2,19 |
| D, ít điểm thử hơn (12 xa, 6 gần)                  |             +2,36 |
| **D, tinh chỉnh 2 vị trí tốt nhất, dừng ở 0,2 mm** |         **+2,79** |
| Như trên, chỉ 1 vị trí                             |             +2,73 |
| Như trên, dừng ở 0,5 mm                            |             +2,41 |
| Như dòng đậm, cắt đầu 0,3% thay vì 0,6%            |             +2,29 |
| Như dòng đậm, chờ 2,5 giây                         |             +2,24 |

Chênh dưới khoảng 0,3 là trong độ nhiễu. Kết luận chắc chắn: tìm rẻ và nhiều lần tốt hơn tìm kỹ.

### TN6. So cùng 20 giây, lần đầu (12:50)

| Tệp, chế độ       |    `start` |        TV4 |      Tăng |
| ----------------- | ---------: | ---------: | --------: |
| 9968, `one_way`   |     72,50% |     74,10% |     +1,60 |
| 9968, `free`      |     79,00% |     80,19% |     +1,19 |
| Z80252, `one_way` |     85,81% |     86,88% |     +1,07 |
| Z80252, `free`    |     87,20% |     89,88% |     +2,68 |
| **Chung**         | **80,67%** | **82,28%** | **+1,61** |

### TN7. Chia thời gian giữa `start` và phần cải thiện (12:52)

`kit_one_way`, 20 giây, mỗi ô một lần: dành 20% cho `start` được 80,96% (228) và 83,40% (232161); dành 40% được 80,32% và 82,93%. Chọn 20%.

### TN8. Nền: bản gốc + M2 + M9 + M3 (14:00 – 14:45)

Ba thay đổi trên bản gốc của TV4:

| Mã  | Thay đổi                                                                                                        | Nằm ở          | Tác dụng riêng |
| --- | --------------------------------------------------------------------------------------------------------------- | -------------- | -------------: |
| M2  | Tính độ chồng 8 phép một lúc, dừng sớm khi biết chỗ đó tệ hơn. Lõi nhanh gấp 2–3 lần, kết quả tính ra không đổi | `heal.cpp`     |         +0,54% |
| M9  | Bỏ phép tính với mảnh ở xa sau mỗi lần dời                                                                      | `heal.cpp`     |         +0,22% |
| M3  | Chọn đường cắt ưu tiên chỗ còn nhiều vải trống, thay vì ngẫu nhiên đều                                          | `algorithm.py` |         +0,13% |

Tác dụng riêng đo trên 33 ca, 9 giây từ cùng sơ đồ đầu, sai số khoảng ±0,11%. M2 và M3 đo hai lần, cả hai lần đều hơn.

**So với bản gốc**, 11 tệp × 3 chế độ, 8 bộ mỗi sơ đồ, 20 giây, 2 lượt cùng lúc, mỗi ca một lần:

| Tệp                        | 1 chiều: gốc | 1 chiều: mới | Mỗi bộ: gốc | Mỗi bộ: mới | Tự do: gốc | Tự do: mới | Thay đổi TB |
| -------------------------- | -----------: | -----------: | ----------: | ----------: | ---------: | ---------: | ----------: |
| 9968                       |        75,0% |        75,8% |       79,0% |       79,2% |      80,8% |      81,4% |       +0,5% |
| 228                        |        75,6% |        77,0% |       79,8% |       81,2% |      80,4% |      82,0% |       +1,5% |
| V3207-BLUE                 |        79,0% |        79,4% |       81,7% |       82,3% |      81,4% |      82,3% |       +0,7% |
| 232161                     |        78,9% |        82,2% |       83,1% |       83,8% |      83,1% |      85,1% |       +2,0% |
| PPJ-QJM-002                |        80,0% |        81,3% |       83,6% |       85,1% |      85,9% |      84,9% |       +0,6% |
| 54304                      |        83,4% |        84,3% |       84,5% |       84,0% |      85,1% |      85,6% |       +0,3% |
| 44720                      |        84,0% |        85,8% |       83,9% |       85,3% |      85,1% |      86,5% |       +1,5% |
| IN51                       |        83,4% |        83,2% |       85,1% |       85,2% |      85,9% |      86,2% |       +0,1% |
| 282626                     |        85,8% |        87,1% |       87,0% |       87,0% |      88,0% |      87,8% |       +0,3% |
| Z80252                     |        88,2% |        87,2% |       87,3% |       87,4% |      89,6% |      90,0% |       -0,2% |
| dev3-105-pcs               |        88,5% |        88,4% |       88,5% |       88,4% |      88,5% |      88,4% |       -0,0% |
| **Trung bình 11 tệp**      |        82,0% |        82,9% |       83,9% |       84,5% |      84,9% |      85,5% |       +0,7% |
| **Điểm theo công thức đề** |        81,2% |        82,2% |       83,4% |       84,0% |      84,5% |      85,1% |       +0,8% |

| Bản                        | 1 chiều | Mỗi bộ | Tự do | Điểm theo công thức đề |
| -------------------------- | ------: | -----: | ----: | ---------------------: |
| `start`                    |   78,8% |  80,8% | 81,5% |                  80,3% |
| Bản gốc của TV4            |   81,2% |  83,4% | 84,5% |                  83,0% |
| **Bản gốc + M2 + M9 + M3** |   82,2% |  84,0% | 85,1% |              **83,8%** |

- Hơn bản gốc ở 24/33 ca, thấp hơn ở 5/33 ca. Không ca nào vi phạm luật.
- Mỗi ca chạy một lần nên từng ô có thể lệch khoảng ±1–2%. Z80252 và dev3 coi như ngang bản gốc.

**Đã thử, không giữ** vì thấp hơn hoặc nằm trong độ nhiễu: đi tiếp từ sơ đồ gỡ dở, cho mảnh nhỏ thử nhiều chỗ hơn, giữ nguyên thế đang gỡ giữa hai nhịp, bỏ cuộc sớm, bước nén xa hơn, lát cắt đầu lớn gấp đôi, tháo một đoạn rồi xếp lại, bớt giờ cho sơ đồ đầu, đường viền gọn hơn, thử ít chỗ hơn.

### TN9. Phương án đang dùng: nền + P1 + R2 (15:10 – 16:22)

Nền là bản gốc + M2 + M9 + M3 ở TN8. Hai thay đổi mới, mỗi cái đo hai lần trên 33 ca, 9 giây từ cùng sơ đồ đầu:

| Mã  | Thay đổi                                                             | Nằm ở          |  Lần 1 |  Lần 2 |
| --- | -------------------------------------------------------------------- | -------------- | -----: | -----: |
| P1  | Hai luồng cùng tìm trên một sơ đồ, luôn đi tiếp từ bản ngắn nhất     | `algorithm.py` | +0,19% | +0,18% |
| R2  | Gỡ mảnh lớn trước như thể chưa có mảnh nhỏ, rồi mảnh nhỏ mới tìm khe | `heal.cpp`     | +0,38% | +0,52% |

Sai số mỗi lần khoảng ±0,13%. Đo chốt 11 tệp × 3 chế độ, 20 giây, 2 lượt cùng lúc, mỗi ca một lần:

| Bản               | 1 chiều | Mỗi bộ | Tự do | Trung bình 11 tệp | Điểm theo công thức đề |
| ----------------- | ------: | -----: | ----: | ----------------: | ---------------------: |
| Bản gốc           |   82,0% |  83,9% | 84,9% |            83,61% |                 83,00% |
| Nền               |   82,9% |  84,5% | 85,5% |            84,27% |                 83,76% |
| **Nền + P1 + R2** |   83,6% |  85,1% | 85,9% |        **84,86%** |             **84,42%** |

Từng tệp, nền so với bản mới:

| Tệp                        | 1 chiều: nền | 1 chiều: mới | Mỗi bộ: nền | Mỗi bộ: mới | Tự do: nền | Tự do: mới | Thay đổi TB |
| -------------------------- | -----------: | -----------: | ----------: | ----------: | ---------: | ---------: | ----------: |
| 9968                       |        75,8% |        75,7% |       79,2% |       79,7% |      81,4% |      82,6% |       +0,5% |
| 228                        |        77,0% |        79,4% |       81,2% |       82,3% |      82,0% |      82,1% |       +1,2% |
| V3207-BLUE                 |        79,4% |        82,1% |       82,3% |       83,8% |      82,3% |      84,0% |       +1,9% |
| 232161                     |        82,2% |        82,3% |       83,8% |       86,0% |      85,1% |      84,8% |       +0,7% |
| PPJ-QJM-002                |        81,3% |        82,4% |       85,1% |       84,2% |      84,9% |      86,2% |       +0,5% |
| 54304                      |        84,3% |        85,2% |       84,0% |       85,4% |      85,6% |      85,8% |       +0,9% |
| IN51                       |        83,2% |        83,6% |       85,2% |       85,4% |      86,2% |      86,1% |       +0,1% |
| 44720                      |        85,8% |        86,4% |       85,3% |       85,5% |      86,5% |      86,9% |       +0,4% |
| 282626                     |        87,1% |        87,1% |       87,0% |       87,8% |      87,8% |      88,8% |       +0,6% |
| Z80252                     |        87,2% |        87,0% |       87,4% |       87,3% |      90,0% |      89,1% |       -0,4% |
| dev3-105-pcs               |        88,4% |        88,4% |       88,4% |       88,4% |      88,4% |      88,4% |       +0,0% |
| **Trung bình 11 tệp**      |        82,9% |        83,6% |       84,5% |       85,1% |      85,5% |      85,9% |       +0,6% |
| **Điểm theo công thức đề** |        82,2% |        83,0% |       84,0% |       84,7% |      85,1% |      85,6% |       +0,7% |

- So với bản gốc: hơn ở 27/33 ca, thấp hơn ở 2/33 ca. Không ca nào vi phạm luật, lâu nhất 20,0 giây.
- Z80252 thấp hơn nền 0,4%, ở lần đo lại R2 cũng thấp hơn. Có thể R2 không hợp với tệp này.

**Đã thử thêm, không giữ:** trả lại nửa lát cắt khi kẹt, nén sớm hơn, nhớ chỗ cắt thất bại, chia lát cắt, đổi tốc độ tăng trọng số, dừng tinh chỉnh sớm, thử quanh đoạn vừa cắt, tráo mảnh rộng hơn, nghiêng mạnh hơn về chỗ trống, gỡ cặp nặng nhất trước, dồn mảnh lỏng về một mép, cuối giờ cắt lát mỏng, thử ở cột trống, kiểm tra trước mảnh chặn đường, xê dịch mảnh lỏng.

## Thay đổi trong repo (nhánh `tv4-trang`)

- `algorithms/tv4_trang/`: thuật toán.
- `core/nest.py`: nhận một sơ đồ có sẵn để làm tiếp. `core/start.py`, `scripts/run.mjs`: chạy thẳng trên Windows. Đây là tệp chung, cần báo nhóm trước khi gộp vào `main`.
- `tests/test_tv4.py`, `tests/test_strange.py`: kiểm thử.
