<p align="center">
  <img src="data/assets/seamnest-banner.gif" alt="SeamNest" width="1240" />
</p>

<h1 align="center">Giác sơ đồ và lập kế hoạch cắt</h1>

SeamNest là sản phẩm dự thi **Vòng Chung kết IT Hackathon 2026** của Trường Đại học Quốc tế. Ứng dụng nhận khổ vải, đơn hàng và bộ rập, sau đó lập kế hoạch cắt, giác các chi tiết đúng số lượng và hỗ trợ tổ cắt theo dõi tiến độ.

<p align="center">
  <img height="20" alt="Python 3.11-3.14" src="https://img.shields.io/badge/Python-3.11--3.14-3776AB?style=flat&amp;labelColor=555555&amp;logo=python&amp;logoColor=white" />
  <img height="20" alt="FastAPI 0.168.1" src="https://img.shields.io/badge/FastAPI-0.168.1-009688?style=flat&amp;labelColor=555555&amp;logo=fastapi&amp;logoColor=white" />
  <img height="20" alt="C++ 17" src="https://img.shields.io/badge/C%2B%2B-17-00599C?style=flat&amp;labelColor=555555&amp;logo=cplusplus&amp;logoColor=white" />
  <img height="20" alt="OpenCV 4.14.0.94" src="https://img.shields.io/badge/OpenCV-4.14.0.94-5C3EE8?style=flat&amp;labelColor=555555&amp;logo=opencv&amp;logoColor=white" />
  <img height="20" alt="Expo 58.1.4" src="https://img.shields.io/badge/Expo-58.1.4-000020?style=flat&amp;labelColor=555555&amp;logo=expo&amp;logoColor=white" />
  <br />
  <img height="20" alt="Node.js 22.13+" src="https://img.shields.io/badge/Node.js-22.13%2B-5FA04E?style=flat&amp;labelColor=555555&amp;logo=nodedotjs&amp;logoColor=white" />
  <img height="20" alt="React 19.3.1" src="https://img.shields.io/badge/React-19.3.1-61DAFB?style=flat&amp;labelColor=555555&amp;logo=react&amp;logoColor=white" />
  <img height="20" alt="TypeScript 7.0.2" src="https://img.shields.io/badge/TypeScript-7.0.2-3178C6?style=flat&amp;labelColor=555555&amp;logo=typescript&amp;logoColor=white" />
  <img height="20" alt="Vite 8.4.4" src="https://img.shields.io/badge/Vite-8.4.4-646CFF?style=flat&amp;labelColor=555555&amp;logo=vite&amp;logoColor=white" />
  <img height="20" alt="Three.js 0.188.0" src="https://img.shields.io/badge/Three.js-0.188.0-000000?style=flat&amp;labelColor=555555&amp;logo=threedotjs&amp;logoColor=white" />
</p>

<p align="center">
  <img src="docs/assets/divider.svg" width="240" height="2" alt="" />
</p>

<p align="center">
  <a href="https://kbui80525--seamnest.ap-south.modal.run/" title="Mở bản web SeamNest"><img height="20" alt="Mở web SeamNest trên Modal" src="https://img.shields.io/badge/M%E1%BB%9F%20web-SeamNest-0f766e?style=flat&amp;labelColor=4b5563&amp;logo=modal&amp;logoColor=white" /></a>
  <a href="https://seamnest-gioi-thieu.vercel.app/" title="Mở slide giới thiệu SeamNest"><img height="20" alt="Mở slide SeamNest trên Vercel" src="https://img.shields.io/badge/M%E1%BB%9F%20slide-SeamNest-111827?style=flat&amp;labelColor=4b5563&amp;logo=vercel&amp;logoColor=white" /></a>
</p>

## Thành viên ShipCODE

| Thành viên | MSSV |
|---|---:|
| **Bùi Nguyễn Nguyên Khang** | `24133902` |
| **Nguyễn Thị Kiều Trang** | `24133064` |
| **Lê Minh Hoàng** | `24133019` |
| **Huỳnh Trung Nghĩa** | `24133903` |

## Giao diện

![Web so sánh ba chế độ quay và điện thoại hiển thị phiếu cắt của cùng đơn Z80252](docs/assets/giao-dien.png)

## Thuật toán

![Sơ đồ khối của TV3: lập kế hoạch theo tỷ lệ cỡ, giác từng sơ đồ bằng khung mảnh lớn có bảng vùng cấm NFP rồi rút ngắn, quy hoạch nguyên, ghép đuôi và xuất JSON](docs/assets/algorithm-flow.gif)

Sau khi [so sánh bốn thuật toán](algorithms/README.md), nhóm chọn [TV3](algorithms/tv3_nghia/README.md). [Trang nghiên cứu thuật toán tương tác](https://shipcode-giac-so-do.vercel.app/#top) mô tả 13 giai đoạn của cùng bộ giải:

- đọc đơn hàng, tính vùng cấm bằng no-fit polygon và thử nhiều thứ tự đặt;
- giữ sáu bản dở bằng beam search, xáo thứ tự bằng simulated annealing, rồi ép ngắn và gỡ chồng bằng guided local search;
- ưu tiên mảnh lớn, lấp khe bằng mảnh nhỏ và chạy nhiều tiến trình C++ với hạt giống khác nhau trên CPU;
- tạo tối thiểu ba phương án, cho phép chỉnh tay/khóa mảnh, kiểm tra độc lập và chỉ xuất JSON hợp lệ.

TV3 giữ nguyên góc 0° hoặc 180° theo chế độ, không lật rập. Mỗi phương án phải qua [bộ kiểm tra](core/check.py).

| Tất cả 1 chiều | Mỗi bộ 1 chiều | Tự do | Trung bình 33 lượt |
|---:|---:|---:|---:|
| 87,82% | 90,03% | 90,65% | **89,50%** |

Theo [bảng đo của nhóm ngày 27/12/2026](docs/DIEM.md), cả 11 tệp × 3 chế độ đều hợp lệ và đủ ba phương án. Đây là trung bình cộng trên Modal với ngân sách 10 phút mỗi tệp. Kết quả chạy nhanh trên máy cá nhân có thể khác.

## Chức năng chính

- Nhập `W`, `order`, `pieces`; đề xuất hoặc tuân theo giới hạn số lớp, số bộ và chiều dài bàn cắt.
- Tạo kế hoạch đúng đơn hàng, tối thiểu ba phương án và hỗ trợ ba chế độ chiều của đề.
- Chỉ dùng góc 0°/180°, giữ nguyên rập; kiểm tra đủ bộ, không chồng và nằm trong khổ trước khi xuất.
- So sánh hiệu suất cùng tám chỉ tiêu; cho phép kéo, khóa, xoay, bỏ mảnh và giác lại phần còn thiếu.
- Tạo phiếu cắt, QR và theo dõi bàn trải trên web/app; đặt sơ đồ lên ảnh bàn cắt để căn vải.
- Tìm tấm vải và khoanh vết lỗi trong ảnh bàn cắt bằng [SAM 2.1 Hiera Tiny](models/README.md). Mô hình chỉ gợi ý, người dùng sửa được; nó không giác sơ đồ và không làm tăng hiệu suất. Mới đo trên ảnh dựng, chưa đo trên vải thật.
- Xuất JSON đúng hợp đồng, chỉ gồm `markers` và `placements`, cùng báo cáo phục vụ vận hành.

## Yêu cầu môi trường

Dùng Linux hoặc Ubuntu trong [WSL2](https://learn.microsoft.com/windows/wsl/install). Trên Windows, gõ `wsl` trong PowerShell trước khi chạy các lệnh Bash. Script dùng đường dẫn Linux `.venv/bin/python`.

Cần Git, C++17, npm, [uv](https://docs.astral.sh/uv/) và Python 3.11–3.14. Dùng Node.js 22.13+ (hoặc Node.js 24.3+) để chạy web và Expo. Kiểm thử giao diện cần Google Chrome.

Nếu chưa có các công cụ này, ví dụ sau cài đặt trên Ubuntu bằng uv và [nvm](https://github.com/nvm-sh/nvm).

```bash
sudo apt update
sudo apt install -y build-essential git curl ca-certificates libgomp1
curl -fsSL https://astral.sh/uv/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"
uv python install 3.12
curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source "$HOME/.nvm/nvm.sh"
nvm install 22
```

## Cài đặt

```bash
git clone https://github.com/nguyenkhang310/FinalHackathonIU.git
cd FinalHackathonIU

# Đồng bộ Python và nhóm công cụ kiểm thử
uv sync --frozen --group qa

# Cài các gói web
npm ci
```

Lệnh `npm start` cũng tự đồng bộ Python, cài lại gói web khi cần, tải dữ liệu chung kết nếu thư mục `data/final` chưa có và biên dịch bộ giải trước khi mở web.

## Chạy thử nhanh

Khởi động bản web dùng cho trình diễn:

```bash
npm start
```

Mở [http://127.0.0.1:8786](http://127.0.0.1:8786). Nếu cổng bận, dùng URL in trên terminal. Nhấn `Ctrl+C` để dừng.

**Thử đơn đầu tiên** — Chọn mẫu **Z80252**, giữ nguyên khổ vải trong tệp, chọn **Cả đơn hàng**, **Tự do** và **10 giây**. Để trống ba giới hạn rồi bấm **Tối ưu**. Khi có kết quả hợp lệ, xem sơ đồ trong **Tổng quan** và thử **Xuất JSON**.

Tải dữ liệu mẫu nếu thiếu hoặc kiểm tra phiên bản `988dae4` đã tải.

```bash
npm run data
```

Chế độ phát triển frontend, có Vite hot reload:

```bash
npm run dev
```

Chọn cổng hoặc cho điện thoại trong cùng mạng Wi-Fi truy cập:

```bash
PORT=9000 npm start
npm run app
HOST=0.0.0.0 npm start
```

Chạy từng lệnh riêng, dừng máy chủ cũ trước khi chạy lệnh tiếp theo. `npm run app` đóng gói ứng dụng Expo cho trình duyệt. Trên Wi-Fi tin cậy, mở web bằng địa chỉ LAN của máy chủ, chọn **Giao việc → Tạo mã QR** rồi quét bằng điện thoại. Đánh dấu một bàn đã cắt và xem tiến độ trên web. Có thể chọn **Mở phiếu** để thử trên máy tính. Với WSL2, có thể cần [cấu hình chuyển tiếp cổng](https://learn.microsoft.com/windows/wsl/networking). Camera trên trình duyệt cần HTTPS hoặc localhost. Nếu không dùng được camera, có thể chọn ảnh bàn cắt từ tệp.

## Kiểm thử

Chạy kiểm tra Python, Ruff và các bài kiểm thử tự động:

```bash
npm test
```

Chạy kiểm thử giao diện bằng Chrome:

```bash
npm run test:ui
```

Chạy riêng một nhóm kiểm thử Playwright:

```bash
npm run test:ui -- single one_way kit_one_way free width
```

Biên dịch frontend mà không khởi động server:

```bash
npm run build
```

Chạy benchmark cho một thuật toán và một tệp:

```bash
npm run bench -- tv3_nghia --cases Z80252 --seconds 10
```

`npm test` và `npm run test:ui` cần môi trường WSL đã cài đủ gói. Kiểm thử giao diện phụ thuộc Chrome và thư viện đồ họa của hệ điều hành.

## Quy trình sử dụng web

1. Mở **Nhập dữ liệu**, kéo tệp JSON vào hoặc chọn mẫu cắt. Thả 2 tới 10 tệp cùng lúc thì chúng vào **Hàng đợi** và được tính lần lượt theo chế độ, thời gian và giới hạn đang chọn.
2. Chọn chế độ chiều. Để trống `max_layers`, `max_sets` hoặc `max_length` nếu muốn phần mềm đề xuất và hiển thị giới hạn.
3. Nhấn **Tối ưu**. Có thể chọn một chế độ hoặc chạy cả ba chế độ để so sánh.
4. Mở **Tổng quan** để xem hiệu suất, số bộ, chiều dài sơ đồ và tám chỉ tiêu.
5. Chọn **Chỉnh sửa** để kéo, xoay 180°, khóa hoặc bỏ mảnh. Mọi thay đổi đều được kiểm tra trước khi lưu.
6. Dùng **Giác lại** để giữ các mảnh đã khóa và xử lý phần còn thiếu.
7. Dùng **Giao việc** để tạo phiếu cắt, quét mã QR trên điện thoại và cập nhật trạng thái bàn trải.
8. Dùng **Căn lên vải**, **Cắt 3D** hoặc **Tối ưu đường cắt** khi cần hỗ trợ vận hành.
9. Chỉ xuất JSON hoặc báo cáo PDF sau khi phương án đã qua kiểm tra hợp lệ.

## Hợp đồng dữ liệu xuất

Kết quả xuất giữ đúng hai trường của đề thi:

```json
{
  "markers": [
    {"marker_id": 1, "spreads": [1]}
  ],
  "placements": [
    {
      "marker_id": 1,
      "set_id": 1,
      "size": "S",
      "piece_id": "R1",
      "vertices": [[0.0000, 0.0000], [80.0000, 0.0000], [80.0000, 40.0000], [0.0000, 40.0000]]
    }
  ]
}
```

Mỗi bộ trong cùng một sơ đồ có `set_id` riêng. Tọa độ được ghi với ít nhất bốn chữ số thập phân. Mọi kết quả đi qua `core/check.py` trước khi hiển thị hoặc xuất.

## Cấu trúc thư mục

| Đường dẫn | Nội dung |
|---|---|
| [`core/`](core/) | Đọc dữ liệu, kiểm tra hợp lệ, chỉ tiêu, lập kế hoạch, API và các tiện ích vận hành |
| [`algorithms/tv3_nghia/`](algorithms/tv3_nghia/) | Bộ giải giác sơ đồ chính, gồm C++ xếp mảnh và Python điều phối |
| [`baseline/`](baseline/) | Hai bộ giải khóa góc của vòng loại, dùng làm phương án dự phòng |
| [`web/`](web/) | Giao diện React và mô phỏng 3D |
| [`mobile/`](mobile/) | Ứng dụng Expo cho tổ cắt |
| [`models/`](models/) | Trọng số, giấy phép và số đo của SAM 2.1 |
| Nhánh [`slide`](https://github.com/nguyenkhang310/FinalHackathonIU/tree/slide/slides) | Mã nguồn bài trình bày 12 trang, xem `slides/README.md` trên nhánh đó |
| [`tests/`](tests/) | Kiểm thử Python, API và luồng giao diện |
| [`tools/modal/`](tools/modal/) | Công cụ benchmark và triển khai web lên Modal |
| [`docs/DIEM.md`](docs/DIEM.md) | Điều kiện đo và bảng điểm hiện tại |
| [`docs/PHAN-CONG.md`](docs/PHAN-CONG.md) | Đối chiếu yêu cầu đề và phân công |
| [`AGENTS.md`](AGENTS.md) | Luật kỹ thuật và quy ước làm việc của repo |

## Benchmark và triển khai Modal

Đo benchmark cục bộ trước khi thay đổi thuật toán. Khi có quyền truy cập Modal và đã cấu hình CLI:

```bash
npm ci
npm run data
npm run app
npm run build
MORE=64 modal deploy tools/modal/web.py
read -rp "URL Modal vừa triển khai: " WEB_URL
python tools/modal/do_web.py "$WEB_URL"
```

Mục Đội ShipCODE trên thanh bên của web lấy mã số sinh viên từ `web/.env.local` lúc dựng (`VITE_TEAM_IDS=mã1,mã2,…`, theo thứ tự trong `web/src/Team.tsx`), thiếu tệp này thì mục chỉ hiện tên. Không đưa khóa dịch vụ vào repo. Đọc [`tools/modal/README.md`](tools/modal/README.md) trước khi triển khai. Điểm benchmark phụ thuộc dữ liệu, số nhân, thời gian và cấu hình máy, nên cần ghi lại điều kiện đo cùng kết quả.

## Slide

Mở [slide thuyết trình SeamNest](https://seamnest-gioi-thieu.vercel.app/). Theo thể lệ, slide tối đa 12 trang; video demo tối đa 3 phút và phần thuyết trình tối đa 5 phút. Việc dùng AI, mô hình, thư viện và tài nguyên bên thứ ba được khai báo trong [`AI-USAGE.md`](AI-USAGE.md) và [`models/README.md`](models/README.md).

## Tài liệu và giấy phép

Nhóm kế thừa khung giao diện và bộ giải dự phòng từ [vòng loại](https://github.com/nguyenkhang310/FinalHackathonIU/commit/4c4defe). TV3, API lập kế hoạch, chỉnh sửa sơ đồ, báo cáo và phiếu cắt được phát triển trong vòng chung kết.

- Luật và phạm vi kỹ thuật của bài được ghi trong [`AGENTS.md`](AGENTS.md).
- Khai báo công cụ AI và tài nguyên bên thứ ba nằm trong [`AI-USAGE.md`](AI-USAGE.md).
- Mã nguồn phát hành theo [MIT License](LICENSE). Dữ liệu và đề thi của Ban Tổ chức thuộc phạm vi sử dụng của cuộc thi, không sao chép thêm vào repo công khai.
