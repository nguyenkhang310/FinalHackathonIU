# ShipCODE | Giác sơ đồ và lập kế hoạch cắt

Bài dự thi Vòng Chung kết IT Hackathon 2026, Trường Đại học Quốc tế. Từ đơn hàng và bộ rập, phần mềm lập kế hoạch cắt đúng số lượng từng cỡ và giác các sơ đồ sao cho tốn ít vải nhất.

> **Trạng thái:** đang phát triển trong giờ thi. Web hiện còn là giao diện Vòng loại, chưa đọc được định dạng dữ liệu chung kết.

## Phần kế thừa và phần làm mới

- **Commit đầu tiên** là mã Vòng loại của nhóm, viết trước ngày 26/12/2026: bộ giải SeamNest, API, web, kiểm thử, mô hình, và hai bộ giải khóa góc trong [baseline/](baseline/README.md).
- **Từ commit thứ hai trở đi** là phần làm trong Vòng Chung kết.
- Việc dùng AI được ghi trong [AI-USAGE.md](AI-USAGE.md).

## Chạy thử

Cần Node 22 trở lên, [uv](https://docs.astral.sh/uv/) và trình biên dịch C++17. Trên Windows dùng WSL.

```sh
npm run data     # tải dữ liệu chung kết vào data/final
npm start        # dựng và mở web
npm test         # kiểm tra kiểu, Ruff và pytest
```

## Cấu trúc

| Đường dẫn | Nội dung |
|---|---|
| `engine/` | Bộ giải C++ và API Python, kế thừa từ Vòng loại |
| `baseline/` | Hai bộ giải chỉ dùng góc 0° và 0°/180° |
| `web/` | Giao diện React |
| `scripts/try_marker.py` | Giác thử một sơ đồ của dữ liệu chung kết |
| `docs/PHAN-CONG.md` | Chia việc, hàm chung, đối chiếu yêu cầu |
| `AGENTS.md` | Luật của bài và quy ước làm việc |

Giấy phép [MIT](LICENSE). Dữ liệu và đề thi thuộc Ban Tổ chức, không được chép vào repo này.
