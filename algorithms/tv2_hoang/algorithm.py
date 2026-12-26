"""Bản khởi đầu: trả nguyên kết quả của bộ giải chung. Thay dần bằng thuật toán của mình.
Cách viết và quy ước tham số: algorithms/README.md. Việc cần làm: README.md cùng thư mục."""

from core import start


def nest_marker(
    data,
    ratio,
    mode,
    angles=None,
    max_length=None,
    locks=(),
    seconds=30,
    report=None,
    cancel=None,
):
    return start.nest_marker(
        data, ratio, mode, angles, max_length, locks, seconds, report, cancel
    )
