# Phân công

**Cách làm:** cả bốn người đã cùng viết thuật toán giác sơ đồ, mỗi người một hướng. Đo trên cùng máy, lấy bản tốt nhất làm lõi, rồi chia nhau hoàn thiện sản phẩm quanh lõi đó.

Căn cứ: đề chính thức ngày 26/12/2026 (gọi là "đề"), slide giải thích đề, và bốn yêu cầu bổ sung ở mục 4. Đề và slide không mâu thuẫn nhau.

## 1. Mốc thời gian

| Khi nào | Việc | Kết quả phải có |
|---|---|---|
| 26/12, trước 11:30 | Mọi người kéo repo, chạy `npm run data` và một lệnh `npm run bench` | Ai cũng thấy bảng điểm trên máy mình |
| 11:30 – 16:30 | **Giai đoạn 1:** bốn thuật toán song song | Bốn nhánh, mỗi nhánh đẩy lên ít nhất 2 giờ một lần |
| 13:30 | Xem giữa chừng 10 phút | Hướng nào chưa thắng điểm khởi đầu thì nói rõ đang kẹt ở đâu |
| 16:30 – 17:15 | **Chọn lõi** theo mục 3 | Một thuật toán vào `main` |
| 17:15 – 23:30 | **Giai đoạn 2:** bốn phần của sản phẩm, mục 5 | Web chạy trọn luồng từ tệp JSON tới tệp kết quả |
| 27/12, 00:00 – 08:00 | Thay ca nghỉ, chạy đo dài, sửa lỗi | Không thêm chức năng mới sau 08:00 |
| 08:00 – 10:00 | Đóng băng mã, kiểm tra mục 6 trên link thật, tập trình bày | Gắn thẻ bản nộp |
| 10:00 – 11:00 | Nộp | Đúng giờ và biểu mẫu Ban Tổ chức công bố |

## 2. Giai đoạn 1: bốn thuật toán

| Người | Nhánh | Hướng | Kết quả |
|---|---|---|---|
| **TV1 Khang** | `tv1-khang` | Ép ngắn, tách chồng, rồi hoàn thiện chính xác | Không chọn, giữ trên nhánh |
| **TV2 Hoàng** | `tv2-hoang` | Cho chồng tạm rồi tách, ép ngắn dần | Không chọn, giữ trên nhánh |
| **TV3 Nghĩa** | `tv3-nghia` | Xếp mảnh lớn trước, rồi rút ngắn dần | **Được chọn**, nằm trong [algorithms/tv3_nghia](../algorithms/tv3_nghia/README.md) của `master` |
| **TV4 Trang** | `tv4-trang` | Tháo một vùng, xếp lại, nén bằng quy hoạch tuyến tính | Không chọn, giữ trên nhánh |

Bảng đo và quy ước hàm ở [algorithms/README.md](../algorithms/README.md).

Phần dùng chung đã có trong `core/`, không ai phải viết lại:

| Tệp | Làm gì |
|---|---|
| `data.py` | Đọc và kiểm tra tệp đề, bỏ cỡ không có trong `order` |
| `check.py` | Kiểm tra độc lập mọi điều kiện ở mục 4, 5, 6 của đề |
| `metrics.py` | 8 chỉ tiêu |
| `nest.py` | Gọi thuật toán, chỉ giữ sơ đồ hợp lệ ngắn nhất |
| `spacing.py` | Khoảng cách giữa các mảnh cho mọi thuật toán: nới viền mảnh, xếp, rồi trả lại viền gốc |
| `plan.py` | Kế hoạch cắt mẫu: 3 phương án, đúng đơn, theo ba giới hạn |
| `bench.py` | Đo và xếp hạng |

## 3. Chọn lõi

**Đã chọn TV3** ngày 26/12/2026: không lỗi ở cả 33 sơ đồ, hiệu suất chung cao nhất trong các lượt nhóm đã đo. Quy tắc đã dùng:

1. Thuật toán có lượt không đạt thì xếp dưới mọi thuật toán không lỗi.
2. So hiệu suất chung. Hơn dưới 0,3 điểm thì coi là bằng nhau, lấy bản nhanh hơn, rồi tới bản dễ giải thích hơn.
3. Bản thắng vào `main`. Phần hay của ba bản kia được ghép thêm nếu đo lại thấy hơn.

## 4. Đối chiếu yêu cầu

Cột "Phần" là phần của giai đoạn 2 chịu trách nhiệm: **L** lõi giác, **K** kế hoạch cắt, **W** web, **D** dữ liệu, kiểm định và triển khai. Cột "Nền có sẵn" là thứ đã chạy được ở `core/`.

| Đề | Yêu cầu | Phần | Nền có sẵn |
|---|---|---|---|
| 1.2 | Phối cỡ, tính số sơ đồ, số lớp, số bàn trải | K | `plan.py` |
| 1.2 | Giác từng sơ đồ tốn ít vải nhất | L | `algorithms/` |
| 1.2 **+ bổ sung 4** | Đúng đơn hàng, không thừa không thiếu | K, D | `plan.py`, `check.py` |
| 1.2 | Ít nhất 3 phương án khả thi, chọn hiệu suất cao nhất | K, W | `make_plans`; giới hạn quá chặt còn ra dưới 3 |
| 1.2, 3.2 | Hình vẽ từng sơ đồ, thấy vị trí và chiều mọi chi tiết | W | Khung vẽ của web cũ |
| 1.2 | Xuất sơ đồ và báo cáo Cutting Plan | W | |
| 1.2, 3.1 | Nhập số lớp, số bộ, chiều dài bàn. Ô đã nhập phải tuân theo, ô trống tự đề xuất và hiện ra | K, W | `limits`, `suggested` |
| 1.2, 4 **+ bổ sung 2** | Chọn một trong ba chế độ quay | L, W | `mode` |
| 1.2, 5 | Chế độ tự do: đặt 0° hoặc 180° riêng từng chi tiết | L, W | `angles` |
| 1.2 | Kéo mảnh, khóa vị trí, giác lại phần còn lại | W, L | `locks` |
| 1.2 | Báo ngay khi bộ thiếu chi tiết | W | `check_marker` ghi rõ bộ nào thiếu mảnh nào |
| 1.3 **+ bổ sung 2** | Người dùng nhập số bộ từng cỡ, hoặc phần mềm gợi ý, rồi hiện chiều dài và hiệu suất | W, K | `nest.run`, `ratio_for` |
| 3.1 | Đọc tệp JSON mới, `W` theo tệp, chỉ nhập được khổ hẹp hơn, không cài sẵn kết quả | D, W | `data.py` |
| 3.2 | 8 chỉ tiêu, có định mức từng cỡ và thời gian theo phút | W | `metrics.py` |
| 3.2, 3.3 | Tệp kết quả chỉ có `markers` và `placements` | D | `make_plans` |
| 6 | Hợp lệ với sai số 0,01 mm | D | `check.py` |
| 7 | Hiệu suất chung trên nhiều bộ dữ liệu, bằng nhau thì xét thời gian | L, K | `bench.py --plan` |
| Lưu ý | Link web chạy được, họ tên và mã số từng người | D | |
| **Bổ sung 1** | Tự quét và tự căn lại khi vải trên bàn cắt bị điều chỉnh | W, D | |
| **Bổ sung 3** | Khoảng cách giữa biên các mảnh, điều chỉnh được | W | `margin.gap` trong `spacing.py`, `check.py` |

### Cách hiểu các yêu cầu bổ sung

- **Khoảng cách giữa các mảnh** là khe vải nhỏ nhất giữa biên của hai mảnh. Mục 6 của đề ghi mảnh "được chạm biên nhau", nên mặc định là 0. Người dùng nhập số khác thì mọi sơ đồ, kéo tay, cắt bù và lập lại kế hoạch đều giữ khe đó, và `check.py` tự đo lại. Mảnh vẫn được sát mép vải. Hiệu suất chia cho cả khổ `W`, nên tăng khe thì hiệu suất giảm. Để 0 khi Ban Giám khảo không yêu cầu. Khổ vải đã có ô riêng, nên web không còn ô biên trên và biên dưới; vải đo hẹp hơn thì phần mềm tự bỏ trống dải thiếu.
- **Tự căn lại** làm theo hai mức. Mức 1, bắt buộc: đổi khoảng cách mảnh, giới hạn, chế độ quay, số bộ hoặc kéo một mảnh thì sơ đồ được kiểm tra ngay và giác lại, mảnh khóa đứng yên. Mức 2, làm khi mức 1 đã xong: camera tìm bốn góc tấm vải, tính vải lệch bao nhiêu độ và khổ dùng được, xoay và dời hình sơ đồ theo vải; vải hẹp hơn thì đề nghị tăng biên rồi giác lại. `W` không bao giờ bị sửa.

## 5. Giai đoạn 2: hoàn thiện quanh lõi

Người có thuật toán được chọn giữ phần **L**. Dự kiến: Khang hoặc Hoàng giữ L, người còn lại giữ **K**; Nghĩa giữ **W**; Trang giữ **D**. Nếu lõi là của Nghĩa hoặc Trang thì đổi phần với Khang.

**L – Lõi giác sơ đồ**
1. Bản thắng đã vào `master`, web và kế hoạch cắt chỉ gọi qua `core/nest.py`.
2. Ghép phần hay của các bản khác, đo lại sau mỗi lần ghép.
3. Giác lại với mảnh khóa trong vài giây. Có sơ đồ đầu tiên thật nhanh rồi cải thiện dần.
4. Xong khi: 11 tệp × 3 chế độ không lỗi, có khóa, có góc riêng, có chiều dài bàn cắt.

**K – Kế hoạch cắt**
1. Thay cách ước lượng trong `core/plan.py` bằng hiệu suất đo thật của từng tỷ lệ cỡ, dành thời gian cho sơ đồ trải nhiều lớp.
2. Thử nhiều tỷ lệ hơn, gồm phương án 3 sơ đồ. Luôn ra ít nhất 3 phương án kể cả khi giới hạn rất chặt.
3. Đề xuất số lớp, số bộ, chiều dài bàn kèm một câu giải thích.
4. Xong khi: `bench --plan` không lỗi với 0, 1, 2 và 3 giới hạn được nhập.

**W – Web**
1. Luồng chính: kéo tệp JSON vào, chọn chế độ, ba giới hạn, khoảng cách mảnh, bấm tính, xem 3 phương án.
2. Màn hình một sơ đồ (mục 1.3): bốn ô số bộ và nút gợi ý. **Làm trước**, vì đề nói làm được tới đây đã có điểm.
3. Kéo, xoay 180°, khóa, bỏ mảnh; lỗi hiện ngay; nút giác lại.
4. Bảng 8 chỉ tiêu, bảng kế hoạch, xuất JSON và báo cáo in được.
5. Tự căn lại mức 1.
6. Xong khi: người chưa biết phần mềm tự làm được từ đầu tới cuối trong 3 phút.

**D – Dữ liệu, kiểm định, triển khai**
1. API nhận tệp, chạy nền, gửi kết quả từng bước, cho dừng.
2. Tạo dữ liệu lạ để thử: thiếu cỡ, đơn lẻ, khổ khác, mảnh lõm, một cỡ, số lượng 1. Mọi kết quả xuất ra được đọc lại và kiểm tra.
3. Đưa lên link công khai, thử từ điện thoại và máy khác. Tự khởi động lại khi lỗi.
4. README, `AI-USAGE.md`, slide tối đa 12 trang, video tối đa 3 phút, kịch bản trình bày có phần của cả bốn người.
5. Tự căn lại mức 2, cùng người giữ W.

## 6. Tám điều phải kiểm tra trước khi nộp

Theo slide cuối của Ban Tổ chức. Người kiểm tra không phải người làm.

- [ ] Web app mở được từ đường dẫn, trên máy và mạng khác
- [ ] Đủ họ tên và mã số sinh viên trong web hoặc phiếu nộp, không để trong repo này
- [ ] Đọc được tệp JSON mới, không phải 11 tệp đã cho
- [ ] Có đủ ô nhập ba giới hạn, đã nhập là tuân theo
- [ ] Đúng số lượng cả bốn cỡ
- [ ] Không chồng, không lật, đủ bộ ở cả ba chế độ
- [ ] Hiện đủ 8 chỉ tiêu và hình vẽ
- [ ] Xuất được tệp JSON kết quả, đọc lại không lỗi

## 7. Quy ước Git

- `master` luôn chạy được. Mỗi người một nhánh, gộp bằng pull request, chạy `npm test` trước khi gộp.
- Mỗi người có commit của chính mình, ít nhất 2 giờ một lần.
- Dùng AI thì ghi một dòng vào [AI-USAGE.md](../AI-USAGE.md) ngay lúc đó.
