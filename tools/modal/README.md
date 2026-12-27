# Đo trên Modal để ra cùng số với TV3

> **Điểm hiện tại là 89,50%**, xem [docs/DIEM.md](../../docs/DIEM.md). Trang này ghi cách đo và các lần đo trước.

Thư mục này giúp cả nhóm đo lại các con số trong báo cáo của TV3. Mỗi lượt chạy đúng đường của web (`core/jobs.solve_plan`, thuật toán `tv3_nghia`) cho **cả đơn hàng**. Ban giám khảo chấm đúng theo cách này.

| Tệp | Việc |
|---|---|
| `do_modal.py` | Gửi các lượt đo lên Modal, mỗi máy một (tệp, chế độ, lượt). Ghi CSV vào `.cache/modal/` |
| `web.py` | Đưa web, app và bộ giải lên Modal. Mỗi lượt tính có một máy 32 nhân, ảnh máy và cờ biên dịch lấy từ `do_modal.py` |
| `do_web.py` | Đo 33 ô qua chính trang web đang chạy, tải bản xuất về và kiểm tra lại bằng `core/check.py` |
| `muc.py` | Xem hoặc đổi số nhân phụ của web đang chạy |
| `tb.py` | Tính điểm như Ban giám khảo: lấy trung bình cộng 33 ô (11 tệp × 3 chế độ). Ô hỏng tính 0 |
| `tao_nhieu_size.py` | Sinh 33 tệp thử có 6, 10 và 20 size vào `.cache/nhieu-size/`, nội suy từ rập của đề |

## Chuẩn bị (một lần)

```bash
node scripts/data.mjs        # tải 11 tệp của đề vào data/final (bản 988dae4), cần git và Node
pip install modal            # thêm numpy và shapely nếu muốn chạy tao_nhieu_size.py
modal token new              # đăng nhập Modal bằng tài khoản của bạn
```

Trên Windows, chạy trong PowerShell và đặt `$env:PYTHONUTF8=1` trước, để chữ tiếng Việt không bị lỗi.

## Lệnh cho từng con số

Mọi lệnh chạy từ gốc repo, trên nhánh `master`. Mỗi chế độ được 190 giây: Ban giám khảo cho mỗi tệp tối đa 10 phút cho cả 3 chế độ. Giới hạn `btc 1500` là tối đa 80 lớp, bàn cắt 8.000 mm, khổ theo tệp.

```bash
# 1. Điểm chính: TV3 đo được 88,27 và 88,20 (hai lượt, trung bình 88,24)
modal run tools/modal/do_modal.py --who "web:8" --seconds 190 --limits "btc 1500" --reps 2 --name moc-190

# 2. Gấp ba thời gian, 585 giây: TV3 đo được 88,46 (một lượt)
modal run tools/modal/do_modal.py --who "web:8" --seconds 585 --limits "btc 1500" --name moc-585

# 3. Đơn nhiều size: TV3 đo được 87,50 (6 size 87,88; 10 size 87,68; 20 size 86,94)
python tools/modal/tao_nhieu_size.py
modal run tools/modal/do_modal.py --who "web:8" --seconds 190 --limits "btc 1500" --data .cache/nhieu-size --name nhieu-190

# 4. Giảm khổ còn 1450 mm: thêm --limits "btc"
modal run tools/modal/do_modal.py --who "web:8" --seconds 190 --limits "btc" --name moc-1450

# Tính điểm
python tools/modal/tb.py .cache/modal/*.csv
```

Mỗi lượt đo có thêm bảng tóm tắt ở cuối: điểm từng chế độ, số ô hỏng, số ô chưa đủ 3 phương án, lượt lâu nhất.

## Web trên Modal

```bash
npm ci && npm run data && npm run app && npm run build
modal deploy tools/modal/web.py                          # in ra địa chỉ web
python tools/modal/do_web.py https://<địa chỉ web>       # 80 lớp, bàn 8.000 mm, 190 giây
```

Đo ngày 27/12/2026, 11 tệp × 3 chế độ, 190 giây mỗi ô, 8 nhân, khổ gốc. Mọi ô hợp lệ và đủ 3 phương án:

| Cách đo | Tất cả 1 chiều | Mỗi bộ 1 chiều | Tự do | Trung bình |
|---|---|---|---|---|
| `do_web.py`, qua trang web | 86,69 | 88,85 | 89,44 | **88,33** |
| `do_modal.py`, `btc 1500` | 86,54 | 88,60 | 89,42 | 88,19 |
| `do_modal.py`, để trống giới hạn | 86,62 | 88,85 | 89,56 | 88,34 |

Bản hiện tại: 32 nhân mỗi lượt, 570 giây mỗi ô, ba chế độ chạy cùng lúc, để trống giới hạn. Đo qua trang web, mỗi ô một lượt, mọi ô hợp lệ và đủ 3 phương án, lâu nhất 599 giây kể cả mở máy:

| Mẫu | Tất cả 1 chiều | Mỗi bộ 1 chiều | Tự do | Trung bình |
|---|---:|---:|---:|---:|
| 228 | 82,19 | 86,01 | 87,25 | 85,15 |
| 232161 | 87,44 | 89,01 | 88,98 | 88,47 |
| 282626 | 89,69 | 91,34 | 91,42 | 90,81 |
| 44720 | 90,44 | 90,82 | 91,80 | 91,02 |
| 54304 | 89,07 | 89,47 | 90,55 | 89,70 |
| 9968 | 78,65 | 85,54 | 86,39 | 83,53 |
| IN51 | 87,84 | 90,70 | 91,07 | 89,87 |
| PPJ-QJM-002-100CT | 88,08 | 90,37 | 90,09 | 89,52 |
| V3207-BLUE | 85,57 | 87,24 | 87,98 | 86,93 |
| Z80252 | 91,85 | 92,24 | 92,90 | 92,33 |
| **10 mẫu** | **87,08** | **89,27** | **89,84** | **88,73** |

Cả 30 ô đều cao hơn bản trước, trung bình thêm 1,09 điểm. Mẫu `dev3-105-pcs` chưa đo lại. Nếu nó giữ 95,15 như bản trước thì cả 11 mẫu là **89,32**.

- **Máy có thể bị thu hồi:** máy giá thường có thể bị Modal lấy lại giữa chừng. `web.py` cất các sơ đồ tốt nhất mười giây một lần, máy sau lấy lại và chỉ dùng phần thời gian còn lại. Máy không bị thu hồi (`nonpreemptible=True`) đắt gấp ba.
- **Chi phí:** 32 nhân khoảng 0,25 USD mỗi 10 phút, nên một mẫu với cả 3 chế độ khoảng 0,75 USD.
- **64 nhân trên một máy:** `CORES=64 modal deploy tools/modal/web.py`. Đã thử ngày 27/12/2026: chờ hơn hai phút chưa có máy, nên bản chính giữ 32.

### Nhiều máy cùng tính một chế độ

`MORE=64 modal deploy tools/modal/web.py` cho mỗi lượt tính thêm 8 máy phụ 8 nhân, tổng cộng 96 nhân. Máy nhỏ có ngay, khỏi chờ. Mất một máy phụ thì chỉ mất sơ đồ nó đang giác, kết quả vẫn đủ. Chế độ Tất cả 1 chiều không dùng máy phụ, vì gấp ba nhân chỉ thêm 0,02 điểm.

Đo qua trang web ngày 27/12/2026, 570 giây mỗi ô, để trống giới hạn, mỗi ô một lượt. Mọi ô hợp lệ, đủ 3 phương án, lâu nhất 598 giây kể cả mở máy:

| Mẫu | Tất cả 1 chiều | Mỗi bộ 1 chiều | Tự do | Trung bình |
|---|---:|---:|---:|---:|
| 228 | 82,16 | 86,16 | 87,96 | 85,43 |
| 232161 | 87,44* | 88,97 | 89,98 | 88,80 |
| 282626 | 89,69* | 91,20 | 91,71 | 90,87 |
| 44720 | 90,44* | 90,55 | 91,73 | 90,91 |
| 54304 | 89,01 | 90,06 | 90,87 | 89,98 |
| 9968 | 78,79 | 86,57 | 86,59 | 83,98 |
| IN51 | 87,84* | 91,29 | 91,12 | 90,08 |
| PPJ-QJM-002-100CT | 88,08* | 89,98 | 90,57 | 89,54 |
| V3207-BLUE | 85,57* | 87,77 | 88,61 | 87,32 |
| Z80252 | 91,85* | 92,67 | 92,86 | 92,46 |
| dev3-105-pcs | 95,15** | 95,15** | 95,15** | 95,15 |
| **11 mẫu** | **87,82** | **90,03** | **90,65** | **89,50** |

\* lấy từ bảng 32 nhân ở trên, vì chế độ này không có máy phụ. \*\* lấy từ bản 8 nhân, chưa đo lại.

So với 32 nhân, hai chế độ có máy phụ thêm trung bình 0,30 điểm: 14 ô tăng, 6 ô giảm, vì mỗi lượt có may rủi riêng. Cả 11 mẫu lên từ 89,32 thành 89,50. Chi phí khoảng 2 USD cho một mẫu với cả 3 chế độ. Chưa đo với giới hạn 80 lớp và bàn 8.000 mm.

**Hạ mức giữa buổi để tiết kiệm tiền:** `modal run tools/modal/muc.py --nhan 0` cho mọi lượt sau chỉ dùng 32 nhân, `--nhan 64` để về mức cao. Không phải đưa web lên lại, lượt đang tính không bị đứt.
- **Đừng đưa bản mới lên khi có người đang tính:** lượt đang chạy sẽ hỏng.

## So hai bản mã

Muốn biết một thay đổi có tốt hơn không thì đo cả hai bản **trong cùng một lệnh**. Hai lần chạy cùng một mã vẫn lệch nhau khoảng 0,1 đến 0,3 điểm. Mỗi máy chạy lần lượt cả hai bản trên cùng một ô, nên máy nhanh hay chậm không làm lệch phép so.

```bash
git worktree add ../thu nhanh-cua-ban
modal run tools/modal/do_modal.py --who "web:8;B=main,web:8;B=thu@../thu" --seconds 190 --limits "btc 1500" --reps 2 --name so-sanh
```

`B=...` chỉ là nhãn, giúp phân biệt hai dòng trong CSV. Thêm biến môi trường thì dùng cùng cách, ví dụ `;TV3_FIRST=0.6`. Còn `@đường-dẫn` lấy `core/`, `algorithms/` và `baseline/` từ một cây mã khác.

## Chạy trên Windows

Lệnh `modal run` chạy được ngay từ PowerShell trên Windows, không cần WSL. Bước đo thật diễn ra trên máy Linux của Modal.

Muốn chạy bộ giải ngay trên máy Windows thì cần g++ của MSYS2 (gói `mingw-w64-ucrt-x86_64-gcc`) và thư mục `C:\msys64\ucrt64\bin` trong PATH. Lần chạy đầu tiên tự biên dịch 4 chương trình C++, tệp ra có đuôi `.exe`. Nếu bản `nest` của TV3 đã từng biên dịch hỏng, xóa `.cache/tv3/nest.log` rồi chạy lại.

## Lưu ý

- **Số máy:** `web:8` xin 8 nhân cho mỗi máy, một lượt 33 ô mở 33 máy. Lệnh 1 tốn khoảng 33 × 2 × 190 giây × 8 nhân, hãy xem hạn mức tài khoản Modal trước.
- **Biên dịch:** mã C++ được biên dịch một lần cho mỗi bản mã, rồi lưu trong volume `shipcode-do`.
- **Mạng rớt giữa chừng:** kết quả từng máy vẫn nằm trong volume, lệnh tự đọc lại.
- **Máy khác cho số khác:** số tuyệt đối trên Modal khác máy nhà, nên chỉ so hai bản trong cùng một lệnh. Chạy ở nhà cũng vậy: số tiến trình không được vượt số nhân thật (xem `algorithms/tv3_nghia/README.md`).
