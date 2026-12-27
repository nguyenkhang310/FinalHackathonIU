# Mô hình của sản phẩm

SAM 2.1 đọc ảnh bàn cắt. Nó chỉ đưa ra gợi ý và người dùng sửa được. Sơ đồ do thuật toán giác và phải qua `core/check.py`. Thiếu mô hình thì phần mềm tìm góc vải bằng màu và cạnh, còn chạm vào vết lỗi chỉ tính đúng điểm chạm.

## `sam2.1-tiny/`

Tách tấm vải khỏi mặt bàn trong ảnh. `core/sam.py` chạy mô hình bằng ONNX Runtime trên CPU, `core/cloth.py` đưa kết quả vào chung với các cách tìm sẵn có rồi chọn đường viền khớp mép vải nhất. Mô hình không giác sơ đồ và không làm tăng hiệu suất vải. Khi camera theo dõi vải liên tục thì không gọi mô hình, để hình không bị chậm.

Đo trên 240 ảnh tự dựng có góc biết trước, phần lớn khó (vải gần trùng màu bàn, có sọc). Ảnh ở đây rộng 1280 điểm ảnh, sai số là góc lệch nhiều nhất:

| | Lệch dưới 3 điểm ảnh | Lệch dưới 10 | Thời gian, 4 nhân |
|---|---:|---:|---:|
| Không có SAM | 28% | 57% | 0,8 giây |
| Có SAM | 64% | 93% | 2,6 giây |

SAM sửa được 90 ảnh và làm hỏng 3 ảnh. **Chưa đo trên ảnh chụp vải thật**, nên web luôn nhắc người dùng nhìn lại bốn góc.

Chạm vào vết rách, ố hoặc thủng thì `sam.spot` khoanh cả vết. Đo trên 80 vết tự dựng (vết ố đậm nhạt khác nhau, vết rách, lỗ thủng, vải trơn và vải sọc): 78 vết được khoanh, 70 vết khớp từ 70% trở lên, không vết nào sai chỗ, khoảng 1,7 giây mỗi lần chạm. Vết rất mờ và vết rách mảnh khớp kém hơn. Chạm vào vải sạch thì 5 trên 80 lần vẫn khoanh nhầm một vùng nhỏ.

| | |
|---|---|
| Tác giả | Meta Platforms, Inc. and affiliates, [facebook/sam2.1-hiera-tiny](https://huggingface.co/facebook/sam2.1-hiera-tiny) |
| Bản ONNX fp16 | [onnx-community/sam2.1-hiera-tiny-ONNX](https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX), bản `b9034919` |
| Giấy phép | Apache-2.0, xem [LICENSE](sam2.1-tiny/LICENSE) |
| Huấn luyện thêm | Không |

Dùng bản fp16 vì bộ mã hóa ảnh bản đầy đủ nặng 134 MB, vượt giới hạn 100 MB mỗi tệp của GitHub.
