# 📊 BÁO CÁO TỔNG HỢP KIỂM THỬ TẢI HỆ THỐNG (SYSTEM PERFORMANCE BENCHMARK REPORT)
> **Đề tài:** Mạng xã hội Tích hợp AI Hỗ trợ Chăm sóc Sức khỏe Tinh thần (`SE121-microservices`)  
> **Căn cứ kế hoạch:** Kế hoạch kiểm thử tải toàn diện & Đề cương KLTN (`DeCuong_KLTN_MangXaHoiTichHopAI_PhanTichCamXuc.md`)  
> **Môi trường thực nghiệm:** Docker cgroups cô lập (`docker-compose.test.yml`, `pgvector/pgvector:pg17`, `mongo:6.0`, `redis:7-alpine`, `elasticsearch:9.1.7`, `confluentinc/cp-kafka:7.6.1`, `rabbitmq:3-management`)  
> **Công cụ tạo tải:** Grafana k6 Containerized Runner (`grafana/k6:latest`, 1.5 vCPU, 512 MiB RAM)  
> **Thời điểm cập nhật đối soát JSON gốc:** 22/12/2026  

---

## 1. BẢNG TỔNG HỢP KẾT QUẢ CÁC KỊCH BẢN KIỂM THỬ (BENCHMARK SCORECARD)

Toàn bộ số liệu dưới đây được trích xuất và đối soát trực tiếp từ 6 tệp JSON gốc trong `tests/load/results/`. **Tất cả 6/6 kịch bản đều đạt tỷ lệ lỗi thực tế `0,00%` (không có lỗi HTTP 4xx/5xx).**

| Mã Kịch Bản | Phân Hệ Mục Tiêu | VUs | Tổng Requests | RPS Thực Tế | Cam Kết Đề Cương (RPS) | Avg (ms) | P50 (ms) | **P95 (ms)** | P99 (ms) | Ngưỡng P95 | Tỷ Lệ Lỗi | Đánh Giá |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **LT-01** | Bảng tin Thịnh hành (Trending & Redis Cache) | 200 | **88.320** | **241,99** | 200 – 400 | 18,93 | **5,78** | **72,25** | 287,80 | < 300 ms | **0,00%** | ✅ **ĐẠT** |
| **LT-02** | Viết bài & Kafka Fan-Out (Write Ingestion) | 80 | **21.603** | **59,95** | 50 – 100 | 22,84 | **11,94** | **48,18** | 97,50 | < 300 ms | **0,00%** | ✅ **ĐẠT** |
| **LT-03** | Tương tác Xã hội (Reactions & Comments thuần ghi) | 100 | **16.055** | **99,68** | 50 – 100 | 25,28 | **14,85** | **82,23** | 171,83 | < 250 ms | **0,00%** | ✅ **ĐẠT** |
| **LT-04** | Trợ lý AI RAG & Ngắt Khủng hoảng *(mở rộng)* | 40 | **1.617** | **13,18** | 10 – 20 | 372,18 | **245,23** | **1.182,42** | 1.517,85 | < 2.500 ms | **0,00%** | ✅ **ĐẠT** |
| **LT-05** | Gợi ý Nhạc ISO & Elasticsearch *(mở rộng)* | 80 | **11.123** | **69,24** | — | 14,92 | **7,04** | **48,31** | 230,80 | < 250 ms | **0,00%** | ✅ **ĐẠT** |
| **LT-06 (BLENDED)** | Tải Hỗn Hợp Toàn Diện 70:15:10:5 *(mở rộng, sau tối ưu)* | 200 | **70.516** | **195,31** | Khảo sát stress | 241,04 | **196,09** | **617,86** | 906,47 | < 800 ms | **0,00%** | ✅ **ĐẠT** |

### Ghi chú đối soát tính toàn vẹn dữ liệu
- **LT-03** đã được sửa lỗi payload K6 trước khi đo lại:
  - `ReactionType`: sửa từ enum trộn (`SADNESS`, `ANGER`, `FEAR`, `JOY`, `DISGUST`) về đúng DTO (`LIKE`, `LOVE`, `HAHA`, `WOW`, `SAD`, `ANGRY`).
  - `CreateCommentDTO`: sửa từ `{ postId, content }` về đúng `{ rootId, rootType: 'POST', content }`.
  - Thêm `setup()` nạp pool 100 UUID v4 `POST` thật từ `/api/v1/feeds/trending?limit=100` (loại bỏ `FALLBACK_POST_IDS` không phải UUID v4 và tách khỏi `GET trending` lặp mỗi iteration).
  - Kết quả mới: **9.619/9.619** Reaction pass, **6.435/6.435** Comment pass (`0,00%` lỗi).
- **LT-06 (BLENDED)** đã seed đầy đủ `policy_acceptances` (`ai_chat_disclaimer` v1.0) cho `load_user_1..350` và chạy lại từ trạng thái sạch (`down -v`) → **70.516/70.516** request pass (`0,00%` lỗi), bao gồm:
  - Feed: 27.536 pass | Scroll: 20.364+ pass | Write Post: 4.008 pass | Reaction & Comment: 5.950 pass | AI & Music: 1.861 pass.

---

## 2. THỰC NGHIỆM TỐI ƯU HÓA 4 GIAI ĐOẠN CHO TẢI HỖN HỢP (`BLENDED`, 200 VUs, 6 PHÚT)

**Nguyên tắc kiểm soát công bằng:** Tổng trần CPU của cụm `api-gateway + content-feed` được giữ **nguyên tuyệt đối ở mức `3,0 vCPU`** trong cả 4 giai đoạn — không tăng tài nguyên tổng thể.

| Giai đoạn | Cấu hình CPU (`api-gateway` / `content-feed`) | Tổng Requests | RPS | Avg (ms) | P50 (ms) | **P95 (ms)** | **P99 (ms)** | Max (ms) | AI/Search P95 | Fail % |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **1. Baseline** | `1,5` / `1,5` (API + Worker chung process) | 51.276 | 142,02 | 594,86 | 466,83 | 1.586,25 | 2.423,87 | 4.315,06 | 687,75 | **0,00%** |
| **2. Đổi ngang CPU** | `1,0` / `2,0` (API + Worker chung process) | 56.619 | 156,83 | 471,33 | 364,72 | 1.311,28 | 2.055,19 | 3.667,93 | 707,40 | **0,00%** |
| **3. Tách `api` + `worker`** | `1,0` / `1,5 api + 0,5 worker` (`SERVICE_ROLE`) | 65.625 | 181,59 | 309,45 | 250,26 | 804,48 | 1.393,07 | 3.247,63 | 167,65 | **0,00%** |
| **4. Cân bằng `api` / `worker`** | **`1,0` / `1,75 api + 0,25 worker`** | **70.516** | **195,31** | **241,04** | **196,09** | **617,86** | **906,47** | **2.157,74** | **153,00** | **0,00%** |
| **Tổng cải thiện (1 → 4)** | **Giữ nguyên tổng `3,0 vCPU`** | **+37,5%** | **+37,5%** | **-59,5%** | **-58,0%** | **-61,0%** | **-62,6%** | **-50,0%** | **-77,8%** | **0,00%** |

Chi tiết phân rã độ trễ theo nhóm hành vi ở **Giai đoạn 4**:
- **Feed P95 (70%):** `598,00 ms`
- **Interaction P95 (15%):** `654,55 ms`
- **Post Write P95 (10%):** `711,65 ms`
- **AI / Search P95 (5%):** `153,00 ms`

---

## 3. TIÊU THỤ TÀI NGUYÊN PHẦN CỨNG — GIAI ĐOẠN 4 (`BLENDED` 200 VUs, 6 PHÚT)

Trích trực tiếp từ `tests/load/results/docker-resource-usage-blended-realistic-workload-sustained.json`:

| Tên Container | Vai Trò / Service | Peak CPU (%) | Avg CPU (%) | Peak RAM (%) | RAM Cuối / Hạn Mức |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **content-feed-test** | `SERVICE_ROLE=api` (TCP/HTTP, `1,75 vCPU`) | 158,63% | 63,71% | 30,21% | 115,3 MiB / 512 MiB |
| **content-feed-worker-test** | `SERVICE_ROLE=worker` (Kafka/RMQ/Cron, `0,25 vCPU`) | 9,33% | 4,21% | 28,10% | 107,7 MiB / 384 MiB |
| **api-gateway-test** | BFF Proxy, Auth, Rate Limit (`1,0 vCPU`) | 63,20% | 19,86% | 45,77% | 203,1 MiB / 512 MiB |
| **ai-chatbot-test** | Python FastAPI (PhoBERT/RAG, `1,0 vCPU`) | 89,51% | 9,87% | 82,69% | 1,239 GiB / 1,5 GiB |
| **search-recommendation-test** | Elasticsearch & pgvector Recommendation | 9,60% | 4,87% | 23,51% | 119,5 MiB / 512 MiB |
| **user-social-test** | Profiles, Graph, Groups, Policy | 11,70% | 4,70% | 42,53% | 107,2 MiB / 256 MiB |
| **emotion-intelligence-test** | Emotion Profiles (EMA) & Snapshots | 15,44% | 4,13% | 39,57% | 99,73 MiB / 256 MiB |
| **chat-test** | 1-1 & Group Chat, Outbox, Presence | 10,19% | 2,16% | 37,25% | 95,32 MiB / 256 MiB |
| **postgres-test** | PostgreSQL 17 + pgvector (`0,6 vCPU`) | 23,02% | 6,07% | 58,58% | 123 MiB / 512 MiB |
| **mongodb-test** | MongoDB 6.0 (Snapshots & Feeds, `0,6 vCPU`) | 65,20% | 15,88% | 59,17% | 287 MiB / 768 MiB |
| **redis-test** | Redis 7 (Cache, ZSET, Buffers, `0,2 vCPU`) | 21,04% | 5,62% | 51,91% | 127 MiB / 256 MiB |
| **kafka-test** | Confluent Kafka 7.6.1 (`0,3 vCPU`) | 26,97% | 2,64% | 84,66% | 423,2 MiB / 512 MiB |
| **elasticsearch-test** | Elasticsearch 9.1.7 (`0,5 vCPU`) | 11,56% | 0,85% | 93,42% | 717,4 MiB / 768 MiB |
| **rabbitmq-test** | RabbitMQ 3 (`0,15 vCPU`) | 2,71% | 0,25% | 62,34% | 159,2 MiB / 256 MiB |
| **jaeger-test** | OpenTelemetry Tracing (`0,3 vCPU`) | 0,70% | 0,02% | 3,19% | 12,26 MiB / 384 MiB |

---

## 4. PHÂN TÍCH CHUYÊN SÂU DÀNH CHO BẢO VỆ KHÓA LUẬN

1. **Đáp ứng đầy đủ cam kết hiệu năng trong Đề cương KLTN:**
   - **Tác vụ đọc/cache (`200–400 RPS`, `P95 < 300 ms`, lỗi `< 1%`):** LT-01 đạt **241,99 RPS**, **P95 = 72,25 ms**, **0,00% lỗi**.
   - **Tác vụ ghi (`50–100 RPS`, `P95 < 300 ms`, lỗi `< 1%`):** LT-02 đạt **59,95 RPS**, **P95 = 48,18 ms**, **0,00% lỗi**; LT-03 đạt **99,68 RPS**, **P95 = 82,23 ms**, **0,00% lỗi**.
2. **Tách theo vai trò tải (*workload role*) thay vì xé nhỏ domain:**
   - Ở Giai đoạn 1 (`1,5 / 1,5 vCPU`), `content-feed-test` bão hòa cứng (`avg 123,89%`, `peak 149,09%`) do chạy chung TCP/HTTP API đồng bộ với Kafka consumers và 9 tác vụ `@Cron` nền (`OutboxProcessor`, `StatsBatchScheduler`, `RecentActivityBatch`, `TrendingScoreWorker`, `MediaCleanupService`) trên 1 event loop Node.js đơn luồng.
   - Triển khai cờ `SERVICE_ROLE=api | worker | all` (giữ **1 codebase theo domain**, không phát sinh network hop nội bộ thừa; `StatsBufferService` và `RecentActivityBufferService` đều lưu qua Redis nên stateless) giúp tách sạch 2 loại tải.
   - Sau khi cân bằng `1,75 api + 0,25 worker` (Giai đoạn 4), **không cần tăng tổng CPU**, `P95` giảm **61,0%** (`1.586,25 → 617,86 ms`), `P99` giảm **62,6%** (`2.423,87 → 906,47 ms`), `RPS` tăng **+37,5%** (`142,02 → 195,31 req/s`).
3. **Hướng tối ưu tiếp theo (nếu tiếp tục mở rộng):**
   - Thay `this.redis.keys(...)` trong `RecentActivityBufferService` bằng `SCAN` để tránh block Redis khi số lượng key lớn.
   - Scale ngang `content-feed-api` thành 2+ replicas (tận dụng nhiều CPU core cho Node.js event loop) và cấu hình `TYPEORM_MIGRATIONS_RUN=false` trên các replica sau khi init migration.
