# Mô hình chọn tỷ lệ cỡ

**Câu hỏi mô hình trả lời:** trước khi giác, tỷ lệ cỡ nào (ví dụ S:1 M:2 L:1) sẽ giác kín hơn? Mô hình là LightGBM, tức nhiều cây quyết định cộng lại, học có giám sát.

## Trong sản phẩm

Khi máy có từ 24 tiến trình (web trên Modal) hoặc giới hạn chỉ cho ít bộ, `algorithms/tv3_nghia/plan.py` lập kế hoạch như sau:

1. Mô hình đoán điểm của mọi tỷ lệ, 125 tỷ lệ mất dưới 0,1 giây (`core/ratio_model.py`).
2. Thuật toán giác thật các tỷ lệ hứa hẹn nhất trước.
3. Mỗi sơ đồ giác xong, thuật toán sửa lại dự đoán cho mọi tỷ lệ còn lại rồi chọn tiếp.

Đơn trên 4 cỡ không dùng mô hình: ở đó tỷ lệ được liệt kê sẵn theo từng kế hoạch, và khi thử với 10 giây thì bản dùng mô hình hay thiếu phương án thứ ba (đạt 2 trên 16 lần, không dùng thì 15 trên 16).

Đơn thường trên máy ít nhân đi qua `core/plan.py`, nơi mô hình chọn ngang công thức (xem dưới) nên không dùng. Thiếu tệp mô hình hoặc thiếu LightGBM thì dùng công thức cũ.

## Dữ liệu và huấn luyện

| Bước | Dữ liệu | Input | Target |
|---|---|---|---|
| 1. Học trước, `lectra.txt` | 65.744 lần giác thật của Lectra | 39 số tính từ rập: số mảnh, khổ vải, độ to và độ vuông của các mảnh lớn, số góc được quay | Hiệu suất (%) |
| 2. Fine-tune, `ratio.txt` | 6.468 sơ đồ bộ giải của nhóm tự giác, 270 mẫu áo quần (`markers.csv`) | 39 số trên, thêm số bộ, số cỡ, chế độ quay, thời gian giác | Hơn hay kém trung bình các tỷ lệ khác của cùng mẫu bao nhiêu điểm |

Target ở bước 2 là kết quả **bộ giải của nhóm** đạt được, không cần là sơ đồ tối ưu: mô hình chỉ học tỷ lệ nào hợp với bộ giải này. LightGBM không có lớp mạng, nên fine-tune nghĩa là thêm cây mới sửa phần bước 1 đoán sai. Giữ 25% của bước 1 cho sai số nhỏ nhất. **Không tệp nào của đề được dùng để huấn luyện.**

```bash
python models/ratio/pretrain.py data/train                                              # cần polars
modal run models/ratio/data.py --folder .cache/ratio/orders --out models/ratio/markers.csv   # khoảng 2 USD
python models/ratio/train.py .cache/ratio/orders models/ratio/markers.csv
```

## Kết quả đo

**Đoán tỷ lệ trên mẫu áo quần chưa từng học** (chia 5 phần theo mẫu):

| | Khớp thứ tự (1 là hoàn hảo) | Sai số (điểm) |
|---|---:|---:|
| Công thức cũ | 0,58 | 2,84 |
| Mô hình | **0,61** | **2,12** |

**Kế hoạch cắt tốt hơn bao nhiêu?** Cho chính thuật toán trong `plan.py` chạy lại trên độ dài sơ đồ đã đo của 6 tệp đề (8 ô, 12 lượt mỗi ô). Đo với bản giữ 100% và 50% bước 1, số trong bảng là bản 100%, bản 50% cũng vậy trong sai số:

| Số sơ đồ đã giác | 8 | 16 | 30 | 50 | 85 |
|---|---:|---:|---:|---:|---:|
| Mô hình so với công thức | +0,07 ± 0,09 | +0,11 ± 0,06 | 0,00 ± 0,05 | −0,01 ± 0,03 | +0,02 ± 0,02 |
| Nếu biết trước chính xác | +1,17 | +0,88 | +0,52 | +0,40 | +0,29 |

**Kết luận:** mô hình chỉ có thể giúp chút ít khi thời gian ngắn. Máy 32 nhân giác được khoảng 30 đến 50 sơ đồ trong 190 giây, lúc đó thuật toán đã tự học đủ từ chính đơn hàng, nên mô hình **không làm hiệu suất tăng thêm**.

Với `core/plan.py`, thử trên 320 kế hoạch đã đo của 10 tệp đề: ba kế hoạch do mô hình chọn so với ba kế hoạch của công thức là +0,01 ± 0,10 điểm.

## Nguồn

- Nesting Tasks Dataset for 2D-Nesting Efficiency Estimation, Lallier, Blin, Pinaud, Vézard, [zenodo.org/records/7030786](https://zenodo.org/records/7030786), CC BY 4.0.
- GarmentCodeData v2, lấy qua [obol-studio/garment-patterns](https://huggingface.co/datasets/obol-studio/garment-patterns), CC BY 4.0. Chỉ đọc 1,5 MB đầu của 30 phần. Cỡ S, M, L, XL do nhóm phóng to từ mẫu gốc.
- [LightGBM](https://github.com/microsoft/LightGBM), giấy phép MIT.
