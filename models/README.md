# Hai mô hình của sản phẩm

| Mô hình | Loại | Chạy lúc nào | Thiếu mô hình thì sao |
|---|---|---|---|
| [`ratio/`](ratio/README.md) | LightGBM, nhóm tự huấn luyện | Đầu mỗi lượt lập kế hoạch cắt, dưới một giây | Dùng công thức cũ |
| `sam2.1-tiny/` | SAM 2.1 của Meta, dùng nguyên trọng số | Khi chụp hoặc chọn ảnh bàn cắt | Dùng cách tìm góc bằng màu và cạnh |

Cả hai chỉ đưa ra gợi ý. Sơ đồ nào cũng do thuật toán giác và phải qua `core/check.py`.

## `sam2.1-tiny/`

Tách tấm vải khỏi mặt bàn trong ảnh. `core/sam.py` chạy mô hình bằng ONNX Runtime trên CPU, `core/cloth.py` đưa kết quả vào chung với các cách tìm sẵn có rồi chọn đường viền khớp mép vải nhất. Mô hình không giác sơ đồ và không làm tăng hiệu suất vải. Khi camera theo dõi vải liên tục thì không gọi mô hình, để hình không bị chậm.

Đo trên 120 ảnh tự dựng có góc biết trước, phần lớn khó (vải gần trùng màu bàn, có sọc). Ảnh ở đây rộng 1280 điểm ảnh, sai số là góc lệch nhiều nhất:

| | Lệch dưới 3 điểm ảnh | Lệch dưới 10 | Thời gian, 4 nhân |
|---|---:|---:|---:|
| Không có SAM | 27% | 55% | 0,8 giây |
| Có SAM | 65% | 94% | 2,5 giây |

SAM sửa được 48 ảnh và làm hỏng 1 ảnh. **Chưa đo trên ảnh chụp vải thật**, nên web luôn nhắc người dùng nhìn lại bốn góc.

| | |
|---|---|
| Tác giả | Meta Platforms, Inc. and affiliates, [facebook/sam2.1-hiera-tiny](https://huggingface.co/facebook/sam2.1-hiera-tiny) |
| Bản ONNX fp16 | [onnx-community/sam2.1-hiera-tiny-ONNX](https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX), bản `b9034919` |
| Giấy phép | Apache-2.0, xem [LICENSE](sam2.1-tiny/LICENSE) |
| Huấn luyện thêm | Không |

Dùng bản fp16 vì bộ mã hóa ảnh bản đầy đủ nặng 134 MB, vượt giới hạn 100 MB mỗi tệp của GitHub.
