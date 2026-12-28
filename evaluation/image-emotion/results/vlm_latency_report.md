# Báo cáo đối chứng độ trễ VLM (tách riêng khỏi benchmark độ chính xác)

- **Thời gian chạy:** 2026-12-27 07:46:33
- **Model:** `gemini-3.5-flash-lite`
- **Cỡ mẫu:** 100 mẫu ngẫu nhiên (`seed=42`, `delay=15.0s`)
- **Số mẫu có retry (`429/503/...`):** 14 / 100 (14.0%)
- **Số mẫu lỗi:** 0

| Phép đo | n | Min | P50 | Mean | P90 | P95 | Max | ≤ 2,5s |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| HTTP thuần (tất cả mẫu) | 100 | 1.27s | **2.06s** | **2.56s** | 4.30s | 4.42s | 4.95s | 57.0% |
| HTTP thuần (không retry) | 86 | 1.27s | **1.99s** | **2.49s** | 4.23s | 4.47s | 4.95s | 61.6% |
| End-to-end (gồm ảnh + retry) | 100 | 1.27s | **2.40s** | **3.44s** | 5.83s | 7.52s | 22.29s | 53.0% |
