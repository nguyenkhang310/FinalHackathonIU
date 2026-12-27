"""Đổi số nhân phụ của web đang chạy trên Modal, để chủ động số tiền trong buổi chấm.

  modal run tools/modal/muc.py                 # xem mức đang dùng
  modal run tools/modal/muc.py --nhan 64       # kín nhất, khoảng 2 USD một tệp cả 3 chế độ
  modal run tools/modal/muc.py --nhan 0        # tiết kiệm, khoảng 0,8 USD một tệp

Có tác dụng từ lượt tính sau. Không phải đưa web lên lại, lượt đang tính không bị đứt."""

import modal

app = modal.App("seamnest-muc")
dial = modal.Dict.from_name("seamnest-dial", create_if_missing=True)


@app.local_entrypoint()
def main(nhan: int = -1):
    if nhan >= 0:
        if nhan > 128 or nhan % 8:
            raise SystemExit("Số nhân phụ là bội của 8, từ 0 đến 128.")
        dial["more"] = nhan
    now = dial.get("more", None)
    print("Nhân phụ mỗi chế độ:", "như lúc đưa web lên" if now is None else now)
