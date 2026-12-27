# SeamNest | Giác sơ đồ và lập kế hoạch cắt

Bài dự thi Vòng Chung kết IT Hackathon 2026, Trường Đại học Quốc tế. Từ đơn hàng và bộ rập, phần mềm lập kế hoạch cắt đúng số lượng từng cỡ và giác các sơ đồ sao cho tốn ít vải nhất.

> **Trạng thái:** nhánh `master` là bản chính thức. Nhóm viết bốn thuật toán song song, đo rồi chọn [TV3](algorithms/tv3_nghia/README.md). Kết quả so sánh nằm trong [algorithms/README.md](algorithms/README.md). Web và app chạy trọn luồng của đề.

## Điểm hiện tại: 89,50%

| Tất cả 1 chiều | Mỗi bộ 1 chiều | Tự do | **Chung** |
|---:|---:|---:|---:|
| 87,82% | 90,03% | 90,65% | **89,50%** |

Hiệu suất cả đơn hàng, trung bình 11 tệp × 3 chế độ, để trống giới hạn, mỗi tệp trong 10 phút trên Modal, đo ngày 27/12/2026. Bảng từng tệp, điều kiện đo và cách tự kiểm tra ở **[docs/DIEM.md](docs/DIEM.md)**.

## Phần kế thừa và phần làm mới

- **Commit đầu tiên** (`4c4defe`) là mã Vòng loại của nhóm, viết trước ngày 26/12/2026: bộ giải SeamNest, API, web, kiểm thử, mô hình, và hai bộ giải khóa góc trong [baseline/](baseline/README.md). Bộ giải Vòng loại (`engine/`, `models/`) đã bỏ, xem lại ở commit đầu.
- **Từ commit thứ hai trở đi** là phần làm trong Vòng Chung kết.
- **Giao diện:** khung web, màu sắc và app điện thoại kế thừa từ Vòng loại. API `core/api.py`, hai màn hình lập kế hoạch, khung vẽ chỉnh tay, báo cáo và phiếu cắt theo bàn trải được viết trong Vòng Chung kết.
- Việc dùng AI được ghi trong [AI-USAGE.md](AI-USAGE.md).

## Chạy thử

Cần Node 22 trở lên, [uv](https://docs.astral.sh/uv/) và trình biên dịch C++17. Trên Windows dùng WSL.

```sh
npm start                                                 # tự cài gói, biên dịch, rồi mở web ở http://127.0.0.1:8786
npm run data                                              # tải lại dữ liệu chung kết vào data/final
npm run bench -- tv3_nghia --cases Z80252 --seconds 10    # giác thử một tệp ở ba chế độ
npm test                                                  # kiểm tra kiểu, Ruff và pytest
npm run test:ui                                           # thử cả luồng trên Google Chrome
```

| Biến môi trường | Tác dụng |
|---|---|
| `ALGORITHM=start npm start` | Chọn thuật toán theo tên thư mục trong `algorithms/`, mặc định `tv3_nghia`. `start` là bộ giải khởi điểm |
| `TV3_WORKERS=4 npm start` | Số tiến trình TV3 chạy cho một sơ đồ. Web mặc định dùng cả máy, từ 4 tới 8, vì mỗi lúc chỉ giác một sơ đồ |
| `PORT=9000 npm start` | Đổi cổng |
| `HOST=0.0.0.0 npm start` | Cho điện thoại cùng Wi-Fi mở web bằng địa chỉ IP của máy |

## Dùng web

1. **Nhập JSON:** kéo tệp vào trang, hoặc chọn một tệp ở ô Mẫu cắt.
2. **Tối ưu:** chọn chế độ quay, để trống các giới hạn nếu muốn phần mềm đề xuất, rồi bấm Tối ưu. Ở ô Cần tính, chọn Một sơ đồ để giác riêng một sơ đồ với số bộ tự nhập hoặc được gợi ý.
   Mỗi chế độ quay giữ kết quả riêng. Chọn **Cả 3 chế độ** để tính ba cách quay trên cùng đơn hàng rồi so đủ các chỉ tiêu ở trang So sánh, kèm số mét vải mà mỗi luật quay làm tốn thêm so với cách ít vải nhất. Trên Modal ba chế độ chạy cùng lúc, trên một máy thì chạy lần lượt.
3. **Chỉnh tay:** bấm Chỉnh sửa trên một sơ đồ ở Tổng quan để mở trang Sơ đồ cắt, rồi kéo, xoay, khóa hoặc bỏ mảnh. Lỗi hiện ngay dưới sơ đồ. Giác lại phần còn lại giữ nguyên mảnh đã khóa và làm tiếp từ sơ đồ đang xem. Nút Tên mảnh hiện tên và chiều đặt trên hình.
4. **Căn vải:** mở camera hoặc chọn ảnh bàn cắt thấy đủ bốn góc vải. Phần mềm tìm góc vải và đặt sơ đồ lên ảnh. Ảnh đầu tiên làm mốc. Khi vải dời, xoay hoặc hẹp đi, ảnh chụp từ cùng vị trí cho biết lệch bao nhiêu, và một nút giác lại theo khổ còn dùng được. `W` trong đề không đổi, phần hẹp đi được cộng vào biên trên.
5. **Cắt 3D:** xem đơn hàng từ lúc trải vải đến thành phẩm: từng lớp vải, đường dao, chồng vải tách lớp, một bộ được lấy ra và ghép thành quần hoặc áo. Phương án và sơ đồ chọn ở đây trùng với trang Sơ đồ cắt. Cảnh là một xưởng cắt đã làm mờ phía sau, nên mắt dồn vào vải. Kéo thanh thời gian để dừng ở bất kỳ lúc nào, kéo Tách lớp để mở chồng vải. Từ cảnh Ghép trở đi, kéo Bung chi tiết để tháo sản phẩm ra: mỗi chi tiết có một sợi nối về đúng chỗ nó được cắt, rê chuột vào để xem tên, cỡ và bộ.
6. **Tối ưu đường cắt:** so quãng đường dao chạy không cắt trước và sau khi sắp lại thứ tự mảnh, bằng số và bằng hai mô phỏng chạy chung một đồng hồ. Cắt 3D và Báo cáo dùng cùng kết quả này.
7. **Điều chỉnh kế hoạch:** khi đơn đổi lúc đang cắt, sửa số lượng từng cỡ. Bàn đã cắt và đang cắt được giữ nguyên, phần còn thiếu được lập lại theo tối đa ba phương án để so. Áp dụng xong, phiếu cắt sang bản mới và mã QR giữ nguyên.
8. **Cắt bù mảnh lỗi:** chạm vào mảnh bị lỗi vải trên sơ đồ, hoặc chạm vào vết lỗi trên ảnh bàn cắt để AI khoanh cả vết và chọn mọi mảnh bị dính, rồi chọn lớp bị lỗi. Phần mềm gom các mảnh hỏng thành một sơ đồ nhỏ, giữ đúng chiều sợi, và cho biết cần thêm bao nhiêu vải. Đơn vẫn đủ số lượng mà không phải cắt lại cả bộ. Web và app dùng chung danh sách này.
9. **Xuất JSON** hoặc in **Báo cáo** ra PDF. Nút xuất chỉ mở khi kết quả không còn lỗi.

**Cỡ và thời gian:** tệp có thể có bao nhiêu cỡ cũng được, tên bất kỳ (XS, 3XL, 38). Ô Thời gian mặc định 190 giây cho cả đơn hàng ở một chế độ, để một tệp chạy lần lượt đủ ba chế độ trong 10 phút. Trên Modal ba chế độ chạy cùng lúc, nên chọn **Cả 3 chế độ** và **10 phút** để được sơ đồ kín nhất. Sơ đồ tốt nhất hiện dần trong lúc tính, bấm dừng lúc nào cũng giữ được kết quả đó.

**Vải hẹp hơn đề:** ô Khổ vải nhận số nhỏ hơn hoặc bằng `W` trong tệp, ví dụ 1450 cho khổ 1500. Nhấn Enter hoặc bấm Tối ưu để giác theo khổ mới, để trống thì về khổ trong tệp. Hiệu suất chia cho khổ đang nhập. Tên mẫu và tệp xuất ra ghi thêm "khổ 1450". Đề ghi `W` cố định, nên khi nộp bài hãy để khổ trong tệp, trừ khi Ban Giám khảo yêu cầu khổ khác.

## Đưa lên Modal

```sh
npm ci && npm run data && npm run app && npm run build    # cần có trước khi đưa lên
MORE=64 modal deploy tools/modal/web.py                   # in ra địa chỉ web, mức 89,50%
python tools/modal/do_web.py https://<địa chỉ web>        # đo 33 ô ngay trên trang đó
```

Web và app nằm trên một máy nhỏ luôn mở. Mỗi lượt tính chạy trên một máy riêng 32 nhân. `MORE=64` thêm máy phụ 64 nhân cho hai chế độ Mỗi bộ 1 chiều và Tự do. Mọi máy dùng cùng ảnh máy, cờ biên dịch và hàm `solve_plan` như phép đo của TV3, nên điểm trên web khớp điểm đo. Tắt web: `modal app stop seamnest`. Chi tiết và số đo ở [tools/modal/README.md](tools/modal/README.md).

## App cho tổ cắt

`npm run app` cài gói và đóng gói app vào `mobile/dist`. Mở lại `npm start`, web sẽ có nút Giao việc dưới sơ đồ: quét mã để xem sơ đồ trên điện thoại, đánh dấu bàn trải đang cắt, đã cắt và báo lỗi. Tiến độ hiện lại trên web. App có đủ các chỉ tiêu, bảng so ba chế độ quay, cảnh báo khi kế hoạch đổi và trang Cắt bù như web.

Tab Sơ đồ có nút Căn lên vải: chụp bàn cắt, xem sơ đồ nằm trên vải thật rồi gửi khổ vải đo được về web để giác lại. Trên trình duyệt, camera chỉ mở được qua HTTPS hoặc localhost, nếu không thì chọn ảnh. Ảnh chỉ được xử lý trên máy chủ của nhóm và không được lưu.

Nút 3D trên sơ đồ mở cảnh cắt của đúng bàn trải đó.

**Độ chính xác:** đo trên ảnh dựng sẵn có góc biết trước, vải khác màu bàn lệch dưới 3 điểm ảnh. Vải gần trùng màu bàn hoặc có sọc khó hơn: trên 240 ảnh dựng phần lớn khó, có mô hình SAM 2.1 giúp thì 93% số ảnh lệch dưới 10 điểm ảnh, không có thì 57%. Chạm vào một vết rách, ố hoặc thủng thì SAM khoanh cả vết: trên 80 vết dựng, 78 vết được khoanh, không vết nào sai chỗ. Chưa đo trên vải thật, nên hãy nhìn lại bốn góc và kéo tay khi cần.

Chạy bằng Expo Go: mở web với `HOST=0.0.0.0`, rồi `npm --prefix mobile start`. Bản cài riêng cần đặt `EXPO_PUBLIC_API_URL` là địa chỉ máy chủ khi đóng gói.

## Cấu trúc

| Đường dẫn | Nội dung |
|---|---|
| `core/` | Đọc dữ liệu, kiểm tra hợp lệ, 8 chỉ tiêu, kế hoạch cắt, công cụ đo |
| `algorithms/tv3_nghia/` | Thuật toán giác sơ đồ của sản phẩm: C++ xếp mảnh, Python điều phối và kiểm tra |
| `baseline/` | Hai bộ giải chỉ dùng góc 0° và 0°/180°. `core/start.py` gọi khi TV3 chưa có sơ đồ hợp lệ |
| `core/api.py`, `core/jobs.py` | API của web: tính ngầm, kiểm tra, chỉnh tay, xuất tệp |
| `core/solve.py` | Ba phép tính dài của web. Chạy tại chỗ, hoặc trên máy riêng khi web ở Modal |
| `tools/modal/` | Đo điểm trên Modal và đưa web lên Modal |
| `core/replanning.py`, `core/tickets.py` | Lập lại kế hoạch khi đơn đổi, phiếu cắt và các phiên bản của phiếu |
| `core/recut.py` | Sơ đồ cắt bù cho các mảnh bị lỗi vải |
| `core/cutting_path.py` | Thứ tự cắt và quãng đường dao chạy không cắt |
| `core/cloth.py` | Tìm bốn góc vải trong ảnh, đổi sang mm, tính độ lệch và khổ còn dùng được |
| `core/sam.py` | Gọi mô hình AI SAM 2.1 trong `models/`: tìm vải trong ảnh và khoanh vết lỗi vải từ một lần chạm |
| `models/` | Trọng số, giấy phép, cách huấn luyện và số đo của hai mô hình |
| `web/` | Giao diện web (React) |
| `web/blender/` | Mã Blender dựng xưởng và máy cho cảnh 3D, xuất ra `web/src/show/hall/`. Tự dựng toàn bộ, không dùng mô hình của người khác. Cách chạy ghi ở đầu `hall.py`, `paint.py`, `machines.py` |
| `web/src/show/` | Cảnh 3D (three.js), dùng chung cho web và app. Hình quần áo dựng từ đường bao chi tiết trong tệp, không theo tên tệp. Tệp không nhận ra dáng thì ghép thành bảng rập phẳng |
| `mobile/` | App cho tổ cắt (Expo), chạy trên iOS, Android và trình duyệt |
| `tests/` | Kiểm thử `core/` và API bằng pytest, cả luồng web bằng Playwright (`browser.py`) |
| `docs/DIEM.md` | Điểm hiện tại, từng tệp, điều kiện đo |
| `docs/PHAN-CONG.md` | Mốc thời gian, chia việc, đối chiếu yêu cầu của đề |
| `AGENTS.md` | Luật của bài và quy ước làm việc |

Giấy phép [MIT](LICENSE). Dữ liệu và đề thi thuộc Ban Tổ chức, không được chép vào repo này.
