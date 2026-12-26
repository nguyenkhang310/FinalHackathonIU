# Mô hình

## `sam2.1-tiny/`

SAM 2.1 Hiera Tiny của Meta, tách một vật khỏi nền ảnh. Dự kiến dùng để tìm tấm vải trong ảnh bàn cắt (`core/cloth.py`). Mô hình chỉ đọc ảnh, không tham gia giác sơ đồ và không làm thay đổi hiệu suất vải.

**Trạng thái:** mới tải về, đang đo so với cách tìm góc hiện tại, chưa nối vào web.

| | |
|---|---|
| Tác giả | Meta Platforms, Inc. and affiliates, [facebook/sam2.1-hiera-tiny](https://huggingface.co/facebook/sam2.1-hiera-tiny) |
| Bản ONNX fp16 | [onnx-community/sam2.1-hiera-tiny-ONNX](https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX), bản `b9034919` |
| Giấy phép | Apache-2.0, xem [LICENSE](sam2.1-tiny/LICENSE) |
| Huấn luyện thêm | Không. Dùng nguyên trọng số của Meta |

Dùng bản fp16 vì bộ mã hóa ảnh bản đầy đủ nặng 134 MB, vượt giới hạn 100 MB mỗi tệp của GitHub.
