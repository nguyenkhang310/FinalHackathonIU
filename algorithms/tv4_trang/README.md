# TV4 Trang | Cắt ngắn, gỡ chồng, rồi nén

**Ý tưởng:** nhận một sơ đồ hợp lệ có sẵn và làm nó ngắn lại, lặp ba bước tới khi hết giờ.

1. **Cắt.** Chọn một đường ngang khổ, ưu tiên chỗ còn nhiều vải trống, dời mọi mảnh phía sau nó về đầu cây vải vài mm tới vài cm. Các mảnh quanh đường đó chồng lên nhau.
2. **Gỡ.** Lần lượt đưa từng mảnh đang chồng tới chỗ ít chồng nhất, hoặc cho hai mảnh có hộp bao gần bằng nhau đổi chỗ. Cặp nào kẹt lâu thì tăng trọng số để buộc phải tách.
3. **Nén.** Góc đã khóa, nên "mảnh này nằm yên một phía của đường ngăn cách với mảnh kia" là điều kiện bậc nhất. Dời mọi mảnh cùng lúc để sơ đồ ngắn nhất là quy hoạch tuyến tính, có lời giải chính xác. Bước này dọn nốt phần chồng dưới 0,5 mm và rút ngắn thêm.

Ngắn hơn và qua `core/check.py` thì giữ. Độ cắt tự tăng khi gỡ nhanh, tự giảm khi gỡ chậm hoặc thất bại.

Bước gỡ dùng trọng số theo cặp như hướng của TV2 ([Sparrow](https://arxiv.org/abs/2509.13329)). Khác ở chỗ chọn đường cắt theo lượng vải trống và kết thúc bằng quy hoạch tuyến tính trên đường viền thật.

| Tệp | Nội dung |
|---|---|
| `algorithm.py` | `nest_marker` (20% thời gian cho sơ đồ đầu), `improve` (nhận sơ đồ của bất kỳ thuật toán nào) |
| `compact.py` | Quy hoạch tuyến tính, giải bằng `scipy` |
| `heal.cpp` | Khe và độ chồng giữa các phần lồi, vòng gỡ chồng. Tự biên dịch vào `.cache/` |
| `shapes.py` | Tách mảnh lõm thành phần lồi, gọi `heal.cpp` |

`TV4_DEBUG=1` in từng lần cắt.

**Ba chế độ:** `one_way` không quay; `kit_one_way` giữ góc của bộ, chỉ dời và đổi chỗ; `free` quay từng mảnh, trừ mảnh khóa và mảnh người dùng đã đặt góc.

## Kết quả

Đo ngày 26/12 trên Windows 10, i5-7200U (2 nhân), 11 tệp × 3 chế độ, 8 bộ mỗi sơ đồ, 20 giây, 2 lượt cùng lúc. Mỗi ca chạy một lần, cả 33 ca đều hợp lệ. Hiệu suất tính theo công thức của đề:

| | Chung | `one_way` | `kit_one_way` | `free` |
|---|---:|---:|---:|---:|
| `start` | 80,3% | 78,8% | 80,8% | 81,5% |
| TV4 | **83,8%** | 82,2% | 84,0% | 85,1% |

**Còn yếu:** 9968, 228 và V3207-BLUE ở `one_way`, 76 đến 79%.

**Đã thử, không giữ:** đi tiếp từ sơ đồ gỡ dở, cho mảnh nhỏ thử nhiều chỗ hơn, bỏ cuộc sớm, lát cắt đầu lớn hơn, tháo một đoạn rồi xếp lại, bớt giờ cho sơ đồ đầu, đường viền gọn hơn khi tìm kiếm.
