# ShipCODE: bộ đo của TV3

Nhánh `master` chỉ chứa những gì cần để đo lại các con số của TV3 trên Modal. Nhánh này độc lập, không chung lịch sử với `main`. Mã bộ giải chép từ `main` ở bản `aaea262`.

| Thư mục | Nội dung |
|---|---|
| `core/` | Đọc dữ liệu, kế hoạch cắt, kiểm tra, đo. `core/jobs.py` là đường mà web dùng |
| `algorithms/` | Thuật toán của các thành viên. Web dùng `tv3_nghia` |
| `baseline/` | Hai bộ giải khóa góc của Vòng loại, `core/start.py` gọi tới |
| `tools/modal/` | Gửi lượt đo lên Modal, tính điểm như Ban giám khảo, sinh tệp nhiều size |
| `scripts/data.mjs` | Tải 11 tệp của đề vào `data/final` |

Bắt đầu ở [tools/modal/README.md](tools/modal/README.md). Lệnh chính:

```bash
node scripts/data.mjs
pip install modal && modal token new
modal run tools/modal/do_modal.py --who "web:8" --seconds 190 --limits "btc 1500" --reps 2 --name moc-190
python tools/modal/tb.py .cache/modal/*.csv
```

TV3 đo được 88,27 và 88,20, trung bình cộng 33 ô (11 tệp × 3 chế độ). Hai lần chạy cùng mã vẫn lệch nhau khoảng 0,1 đến 0,3 điểm.
