# ShipCODE | Giác sơ đồ và lập kế hoạch cắt

Bài dự thi Vòng Chung kết IT Hackathon 2026, Trường Đại học Quốc tế. Từ đơn hàng và bộ rập, phần mềm lập kế hoạch cắt đúng số lượng từng cỡ và giác các sơ đồ sao cho tốn ít vải nhất.

> **Trạng thái:** đang phát triển trong giờ thi. Bốn thuật toán được viết song song trong [algorithms/](algorithms/README.md). Web và app đã chạy trọn luồng của đề, hiện dùng thuật toán khởi đầu `start`.

## Phần kế thừa và phần làm mới

- **Commit đầu tiên** là mã Vòng loại của nhóm, viết trước ngày 26/12/2026: bộ giải SeamNest, API, web, kiểm thử, mô hình, và hai bộ giải khóa góc trong [baseline/](baseline/README.md).
- **Từ commit thứ hai trở đi** là phần làm trong Vòng Chung kết.
- **Giao diện:** khung web, màu sắc và app điện thoại kế thừa từ Vòng loại. API `core/api.py`, hai màn hình lập kế hoạch, khung vẽ chỉnh tay, báo cáo và phiếu cắt theo bàn trải được viết trong Vòng Chung kết.
- Việc dùng AI được ghi trong [AI-USAGE.md](AI-USAGE.md).

## Chạy thử

Cần Node 22 trở lên, [uv](https://docs.astral.sh/uv/) và trình biên dịch C++17.

Trên Windows chạy thẳng trong PowerShell, không cần WSL: cài g++ của MinGW-w64 (lệnh `c++` phải gọi được) và `python -m pip install uv`. Lần chạy đầu biên dịch bốn bộ giải, mất vài phút.

```sh
npm run data                                              # tải dữ liệu chung kết vào data/final
npm run bench -- start --cases Z80252 --seconds 10        # giác thử một tệp ở ba chế độ
npm test                                                  # kiểm tra kiểu, Ruff và pytest
npm run test:ui                                           # thử cả luồng trên Google Chrome
npm start                                                 # mở web ở http://127.0.0.1:8786
```

| Biến môi trường | Tác dụng |
|---|---|
| `ALGORITHM=tv1_khang npm start` | Chọn thuật toán theo tên thư mục trong `algorithms/`, mặc định `start` |
| `PORT=9000 npm start` | Đổi cổng |
| `HOST=0.0.0.0 npm start` | Cho điện thoại cùng Wi-Fi mở web bằng địa chỉ IP của máy |

## Dùng web

1. **Mở tệp:** kéo tệp JSON vào, hoặc chọn một tệp mẫu.
2. **Kế hoạch cắt:** chọn chế độ quay, để trống các giới hạn nếu muốn phần mềm đề xuất, rồi bấm Tính kế hoạch. Màn hình Một sơ đồ giác riêng một sơ đồ với số bộ tự chọn.
3. **Chỉnh tay:** kéo, xoay, khóa hoặc bỏ mảnh. Lỗi hiện ngay dưới sơ đồ. Giác lại phần còn lại giữ nguyên mảnh đã khóa.
4. **Tải JSON** hoặc in **Báo cáo** ra PDF. Nút tải chỉ mở khi kết quả không còn lỗi.

## App cho tổ cắt

`npm run app` cài gói và đóng gói app vào `mobile/dist`. Mở lại `npm start`, web sẽ có nút Giao xuống xưởng: quét mã để xem sơ đồ trên điện thoại, đánh dấu bàn trải đã cắt và báo lỗi. Tiến độ hiện lại trên web.

Chạy bằng Expo Go: mở web với `HOST=0.0.0.0`, rồi `npm --prefix mobile start`. Bản cài riêng cần đặt `EXPO_PUBLIC_API_URL` là địa chỉ máy chủ khi đóng gói.

## Cấu trúc

| Đường dẫn | Nội dung |
|---|---|
| `core/` | Đọc dữ liệu, kiểm tra hợp lệ, 8 chỉ tiêu, kế hoạch cắt, công cụ đo |
| `algorithms/` | Bốn thuật toán giác sơ đồ của bốn thành viên |
| `baseline/` | Hai bộ giải chỉ dùng góc 0° và 0°/180°, điểm khởi đầu chung |
| `core/api.py`, `core/jobs.py` | API của web: tính ngầm, kiểm tra, chỉnh tay, xuất tệp |
| `web/` | Giao diện web (React) |
| `mobile/` | App cho tổ cắt (Expo), chạy trên iOS, Android và trình duyệt |
| `engine/` | Bộ giải Vòng loại, giữ để đối chiếu |
| `docs/PHAN-CONG.md` | Mốc thời gian, chia việc, đối chiếu yêu cầu của đề |
| `AGENTS.md` | Luật của bài và quy ước làm việc |

Giấy phép [MIT](LICENSE). Dữ liệu và đề thi thuộc Ban Tổ chức, không được chép vào repo này.
