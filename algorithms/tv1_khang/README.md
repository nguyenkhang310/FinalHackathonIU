# TV1 Khang | Ép ngắn, tách chồng, rồi hoàn thiện chính xác

**Ý tưởng:** rút ngắn sơ đồ một chút, để các mảnh tạm chồng lên nhau, rồi tách chúng ra. Tách được thì sơ đồ ngắn hơn và làm tiếp. Cuối cùng, một bài toán quy hoạch tuyến tính trượt mọi mảnh cùng lúc trên rập gốc.

Kế hoạch ban đầu là ghép làn từ bộ giải Vòng loại. Hướng đó bị giới hạn bởi hình của làn, nên đã đổi sang hướng này sau khi đo.

## Các bước

| Bước | Tệp | Làm gì |
|---|---|---|
| 1. Hình học | [geometry.hpp](geometry.hpp) | Với mỗi cặp mảnh, tính trước đường bao các vị trí gây chồng (NFP). Đề chỉ cho 0° và 180° nên tính được **chính xác**. Sau đó, hỏi "chồng bao sâu, đẩy hướng nào" chỉ còn là một phép tra |
| 2. Dựng | [squeeze.cpp](squeeze.cpp) | Mỗi luồng tự xếp một sơ đồ đầu tiên, mảnh lớn trước |
| 3. Giải đấu | [squeeze.cpp](squeeze.cpp) | Các luồng ép riêng. Cứ mỗi chặng, nửa kém hơn bị loại và luồng của nó sang giúp nửa tốt hơn |
| 4. Tách chồng | [squeeze.cpp](squeeze.cpp) | Mảnh đang chồng được dời tới chỗ ít chồng nhất. Cặp nào chồng dai thì bị phạt nặng dần, để cả sơ đồ phải nhường chỗ |
| 5. Xáo | [squeeze.cpp](squeeze.cpp) | Khi kẹt: đổi chỗ mảnh lớn, dời một đoạn vải, quay một đoạn 180°, rải mảnh nhỏ |
| 6. Hoàn thiện | [polish.py](polish.py), [contacts.cpp](contacts.cpp) | Kẻ một đường chia giữa mọi cặp phần lồi gần nhau, rồi giải quy hoạch tuyến tính để sơ đồ ngắn nhất. Giữ khe thật 0,001 mm nên làm tròn số không thể gây chồng |
| 7. Kiểm tra | [algorithm.py](algorithm.py) | Mọi sơ đồ đi qua `core.check` trước khi trả về. Không đạt thì bỏ |

**Ba chế độ xoay:** một chiều thì mọi mảnh giữ 0°. Mỗi bộ một chiều thì một nửa số bộ quay cả bộ 180°. Tự do thì từng mảnh tự chọn, trừ chi tiết người dùng đã đặt góc. Mảnh khóa không di chuyển ở mọi bước.

## Nguồn

Cách tách chồng có trọng số và chia hai giai đoạn theo bài báo Sparrow của Gardeyn và Vanden Berghe ([arXiv 2509.13329](https://arxiv.org/abs/2509.13329), mã giấy phép MIT). Nhóm đọc bài và mã đó, rồi tự viết lại. Phần hình học chính xác, giải đấu giữa các luồng, các phép xáo ngoài đổi chỗ và bước quy hoạch tuyến tính là của nhóm. Bộ giải tuyến tính là HiGHS trong SciPy.

## Kết quả

Đo ngày 26/12 trên Apple M1 (MacBook Air), 11 tệp × 3 chế độ, khoảng 8 bộ mỗi sơ đồ. Cả 33 lượt ở mỗi hàng đều hợp lệ.

| | Chung | `one_way` | `kit_one_way` | `free` |
|---|---:|---:|---:|---:|
| `start`, 20 giây, 4 lượt cùng lúc | 80,76% | 79,27% | 81,03% | 82,02% |
| TV1, 20 giây, 4 lượt cùng lúc | **83,03%** | 81,66% | 83,08% | 84,40% |
| TV1, 30 giây, cả máy cho một sơ đồ | **84,52%** | 83,36% | 84,43% | 85,81% |

```sh
npm run bench -- tv1_khang --seconds 20 --workers 4
npm run bench -- tv1_khang --seconds 30 --workers 1
```

Mỗi hàng là một lần chạy. Hai lần chạy cùng một mã vẫn lệch nhau, có tệp hơn 1 điểm. Máy không có quạt nên chạy lâu sẽ chậm lại.

**Còn yếu:** 9968 và V3207-BLUE ở `one_way`, 78 đến 79% khi chạy cả máy.

## Chạy

```sh
npm run bench -- tv1_khang --seconds 20          # 11 tệp × 3 chế độ
npm test -- tests/test_tv1.py                    # hình ngẫu nhiên, khóa, biên, góc, dừng giữa chừng
```

Chương trình C++ tự biên dịch ở lần gọi đầu. Đặt `NEST_THREADS` để giới hạn số luồng, mặc định dùng mọi nhân.

## Đã thử và không giữ

| Thử | Kết quả |
|---|---|
| Bỏ cuộc sớm, thử nhiều lượt ngắn | Không hơn cách kiên trì hiện tại |
| Bước ép lớn lúc đầu | Nhanh hơn trong vài giây đầu nhưng kẹt sớm hơn |
| Quy hoạch tuyến tính trên sơ đồ tách chưa xong | Vô nghiệm ở cả 48 lần thử |
| Đổi số điểm thử, số ứng viên | Chênh lệch nằm trong nhiễu |
