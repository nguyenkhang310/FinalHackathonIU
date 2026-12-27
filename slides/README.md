# Slide giới thiệu SeamNest

12 trang, chạy trên trình duyệt, không cần mạng sau khi đã tải. Làm bằng Vite, TypeScript, three.js và GSAP. Ảnh, phông và video đều nằm trong dự án.

## Chạy

> Ba tệp `src/data/vai.json`, `tach.json` và `vungcam.json` không có trong repo vì chứa tọa độ rập của Ban Tổ chức. Thiếu chúng thì chưa dựng được, hỏi Nghĩa để lấy và chép vào `src/data/`.

```bash
npm ci
npm run dev       # http://localhost:5180
npm run build     # kiểm tra kiểu rồi dựng vào dist/
npm run preview   # http://localhost:4180, mở bản dist/
```

Mở ra là bài tự chạy hết các trang trong khoảng 4 phút 45 giây rồi dừng ở trang cuối, vừa với giới hạn 5 phút thuyết trình. Thêm `?tay` vào địa chỉ để tự bấm: `/?tay#slides/1`. Vào thẳng một trang bằng `#slides/N`. Điện thoại cầm dọc sẽ mở chế độ đọc.

## Phím tắt

| Phím | Việc |
|---|---|
| → ← Space PageDown PageUp, hoặc vuốt | Sang trang, lùi trang |
| Home, End | Trang đầu, trang cuối |
| 1 2 3 | Tới bước đó của trang |
| K | Dừng hoặc chạy video, sơ đồ khối |
| Z | Phóng to máy đang chiếu video |
| P | Chạy lại hình của trang |
| A | Bật hoặc tắt tự chạy |
| O | Tổng quan các trang |
| N | Cửa sổ ghi chú, có đồng hồ |
| F, B, ? | Toàn màn hình, màn đen, bảng phím tắt |

## Số liệu lấy từ đâu

Chữ và số của mọi trang nằm ở `src/content.ts`. Mỗi trang có trường `source` ghi nguồn, hiện trong cửa sổ ghi chú.

| Số trên trang | Nguồn trong repo SeamNest | Điều kiện đo |
|---|---|---|
| 89,50% | `docs/DIEM.md`, `tools/modal/ket-qua/diem-hien-tai.csv` | Trung bình 33 ô: 11 tệp × 3 chế độ, web trên Modal, 570 giây mỗi chế độ, để trống giới hạn |
| 92,46% | như trên | Trung bình 3 chế độ của Z80252, cao nhất trong 10 tệp có bốn cỡ |
| 95,15% | như trên | dev3-105-pcs, đơn chỉ có một cỡ |
| 80,77 tới 87,03% | `docs/DIEM.md`, `algorithms/tv3_nghia/README.md` | Một sơ đồ 8 bộ. Không so thẳng được với các mốc cả đơn hàng |
| 88,34, 89,32, 89,50% | `docs/DIEM.md`, mục Các mốc | Cả đơn hàng, 33 ô, với 8, 32 và 96 nhân |
| 88,08 lên 88,28% | `algorithms/tv3_nghia/README.md` | Ghép đuôi, chín ô đo thử |

Tệp trong `src/data/`:

- `vai.json`, `tach.json`: vết ghi lại từ một lượt chạy thật của bộ giải với tệp Z80252, một nhân. Vị trí mảnh ở từng bản là số thật. Chuyển động giữa hai bản là vẽ minh họa.
- `vungcam.json`: vùng cấm thật của hai mảnh trong tệp đó.
- `tyle.json`: 125 tỷ lệ cỡ của tệp 44720, chế độ tự do, và bốn sơ đồ mà quy hoạch nguyên đã chọn.

## Quay lại demo

Video trong `public/media/` cắt từ các đoạn quay sản phẩm thật bằng Playwright ngày 27/12/2026.

1. Mở web SeamNest, quay các thao tác thành tệp `.webm` cỡ 1440×900. App quay ở cỡ màn hình điện thoại.
2. Đặt tên tệp quay như trong `tools/films.json`, sửa đoạn cắt và mốc nếu thao tác dài ngắn khác đi.
3. Chạy `python tools/cut.py <thư mục chứa .webm> [tên phim]`. Lệnh này cần ffmpeg. Nó ghi video, ảnh chờ và mốc thời gian.

Đoạn máy đang giác được tua nhanh 60 lần. Khi chiếu, mọi video chạy nhanh 1,25 lần (`SPEED` trong `src/slides/film.ts`).

## Kiểm tra

Các lệnh cần Python có `playwright` và `pillow`, cùng trình duyệt Chrome.

```bash
python tools/check.py               # mọi phần
python tools/check.py phim bo-cuc   # vài phần
python tools/walk.py                # đi lần lượt, chụp lúc chuyển trang
python tools/shots.py               # chụp từng trang
python tools/shots.py --thumbs      # làm lại ảnh nhỏ, chạy sau khi sửa hình
```

Đặt biến `SLIDES` để kiểm tra một địa chỉ khác, ví dụ `SLIDES=http://localhost:4180`.
