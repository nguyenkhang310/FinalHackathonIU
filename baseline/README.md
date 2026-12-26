# Hai bộ giải khóa góc của Vòng loại

| Thư mục | Góc cho phép |
|---|---|
| `one_way/` | 0° |
| `two_way/` | 0° hoặc 180° cho từng mảnh |

Do nhóm viết trước Vòng Chung kết, dùng làm điểm xuất phát cho lõi giác sơ đồ. Mỗi thư mục chạy độc lập và có hai chương trình C++:

```sh
for d in one_way two_way; do
  mkdir -p baseline/$d/.cache
  c++ -std=c++17 -O3 -ffast-math -march=native baseline/$d/engine/nest.cpp -o baseline/$d/.cache/nest
  c++ -std=c++17 -O3 -ffast-math -march=native baseline/$d/engine/lane/nest.cpp -o baseline/$d/.cache/nest-lane
done
.venv/bin/python scripts/try_marker.py Z80252 4,4,3,2 two_way 50
```

Lệnh cuối giác thử một sơ đồ gồm 4 bộ S, 4 M, 3 L, 2 XL trong 50 giây. `try_marker.py` tạm bỏ các giới hạn cũ của bộ giải (tấm 6 m, 30 loại mảnh, 40 mảnh mỗi bộ) và dùng khe 0.
