# Báo cáo Đánh giá Toàn diện Khóa luận Tốt nghiệp (`Sentimeta`)

- **Tài liệu được đánh giá:** `KLTN_23520616_LeVanHuy_23520189_QuachVinhCo.pdf` (199 trang; quy ước đánh số: `Trang PDF = Trang báo cáo + 16`)
- **Kho mã nguồn đối chiếu:** `SE121-microservices` (working tree hiện tại)
- **Ngày thực hiện:** 26/12/2026
- **Phạm vi:** Đánh giá khách quan theo hai trục độc lập:
  1. **Phần I — Đánh giá theo chuẩn Báo cáo Khóa luận / Kỹ thuật Chuyên nghiệp** (cấu trúc, tính liên kết mục tiêu, phương pháp thực nghiệm, trích dẫn học thuật, rubric chấm điểm và dự đoán câu hỏi phản biện).
  2. **Phần II — Đối chiếu Tính trung thực Kỹ thuật với Codebase** (kiến trúc, thuật toán, dữ liệu, bằng chứng thực nghiệm và chính tả; *đã loại trừ mục sai lệch cấu hình tên Model AI theo yêu cầu*).

---

## Mục lục

- [Phần I — Đánh giá Khách quan theo Chuẩn Báo cáo Chuyên nghiệp](#phần-i--đánh-giá-khách-quan-theo-chuẩn-báo-cáo-chuyên-nghiệp)
  - [1. Tổng quan & Bảng chấm điểm Rubric khách quan](#1-tổng-quan--bảng-chấm-điểm-rubric-khách-quan)
  - [2. Cấu trúc, Tỷ trọng & Tính cân đối](#2-cấu-trúc-tỷ-trọng--tính-cân-đối)
  - [3. Tính liên kết Mục tiêu – Yêu cầu – Kiểm chứng (Traceability)](#3-tính-liên-kết-mục-tiêu--yêu-cầu--kiểm-chứng-traceability)
  - [4. Tính chặt chẽ của Phương pháp Nghiên cứu & Thực nghiệm](#4-tính-chặt-chẽ-của-phương-pháp-nghiên-cứu--thực-nghiệm)
  - [5. Văn phong Học thuật, Trình bày & Tài liệu Tham khảo](#5-văn-phong-học-thuật-trình-bày--tài-liệu-tham-khảo)
  - [6. Dự đoán Câu hỏi Phản biện Hội đồng & Hướng chuẩn bị](#6-dự-đoán-câu-hỏi-phản-biện-hội-đồng--hướng-chuẩn-bị)
- [Phần II — Đối chiếu Chi tiết Báo cáo với Codebase (`SE121-microservices`)](#phần-ii--đối-chiếu-chi-tiết-báo-cáo-với-codebase-se121-microservices)
  - [7. Nhóm 1 — Sai lệch Nghiêm trọng (Cần đồng bộ trước khi nộp/bảo vệ)](#7-nhóm-1--sai-lệch-nghiêm-trọng-cần-đồng-bộ-trước-khi-nộpbảo-vệ)
  - [8. Nhóm 2 — Sai lệch Chi tiết Kỹ thuật, Kiến trúc & Dữ liệu](#8-nhóm-2--sai-lệch-chi-tiết-kỹ-thuật-kiến-trúc--dữ-liệu)
  - [9. Nhóm 3 — Lỗi Chính tả, Định dạng & Liên kết](#9-nhóm-3--lỗi-chính-tả-định-dạng--liên-kết)
  - [10. Các Hạng mục đã Khớp chính xác 100% (Verified Matches)](#10-các-hạng-mục-đã-khớp-chính-xác-100-verified-matches)
  - [11. Checklist Hành động Ưu tiên trước khi Nộp / Bảo vệ](#11-checklist-hành-động-ưu-tiên-trước-khi-nộp--bảo-vệ)

---

# Phần I — Đánh giá Khách quan theo Chuẩn Báo cáo Chuyên nghiệp

## 1. Tổng quan & Bảng chấm điểm Rubric khách quan

Xét trên mặt bằng Khóa luận Tốt nghiệp bậc đại học ngành Kỹ thuật Phần mềm (chuẩn báo cáo kỹ thuật & nghiên cứu ứng dụng), báo cáo đạt **mức Tốt đến Khá–Xuất sắc về mặt ý tưởng, quy mô kỹ thuật và tính minh bạch khoa học**, nhưng **đang bị mất điểm đáng tiếc ở tính nhất quán giữa văn bản báo cáo và kho mã nguồn/bằng chứng thực nghiệm**, cùng một vài lỗ hổng nhỏ về chuẩn trích dẫn bộ dữ liệu và đối chứng thực nghiệm.

| Tiêu chí đánh giá | Trọng số | Điểm hiện tại | Điểm tiềm năng sau khi đồng bộ | Nhận xét tóm tắt |
| :--- | :---: | :---: | :---: | :--- |
| **1. Tính cấp thiết, phạm vi & đạo đức AI** | 10% | **9,0 / 10** | 9,5 / 10 | Đặt vấn đề rõ, phân định rạch ròi phạm vi phi lâm sàng và quyền riêng tư dữ liệu cảm xúc. |
| **2. Cấu trúc, tỷ trọng & tính mạch lạc** | 15% | **8,8 / 10** | 9,2 / 10 | Bố cục 5 chương (96 trang) + 3 phụ lục (82 trang) cân đối, tách tốt chi tiết Use Case/DB/UI ra phụ lục. |
| **3. Cơ sở lý thuyết & tài liệu tham khảo** | 15% | **7,8 / 10** | 8,8 / 10 | 38 tài liệu chuẩn IEEE (28 bài báo/sách uy tín), nhưng **thiếu trích dẫn gốc cho các tập dữ liệu & phương pháp chuẩn** dùng trực tiếp ở Chương 4. |
| **4. Phân tích, thiết kế kiến trúc & thuật toán** | 25% | **7,5 / 10** | 9,2 / 10 | Kiến trúc rất sâu và thực tế, nhưng bị trừ điểm nặng do 4 thuật toán trọng tâm và vài bảng đặc tả **chưa khớp code hiện tại**. |
| **5. Thực nghiệm, kiểm thử & tính tái lập** | 25% | **7,0 / 10** | 9,0 / 10 | Thiết kế thí nghiệm bài bản, phản biện trung thực; nhưng bị trừ điểm mạnh vì **lỗi RAM `~26,57 MB` (Bảng 4.9)**, **JSON K6 trong repo lỗi 41,56%**, và **thiếu file log chứng cứ** cho vài bảng. |
| **6. Văn phong học thuật, trình bày & chính tả** | 10% | **8,0 / 10** | 9,2 / 10 | Văn phong khách quan, dễ đọc; còn vài lỗi chính tả thuật ngữ (`Valance`, `Arousol`), lặp cụm từ và thiếu nhất quán tên tập `UIT-VSMEC`/`UIT-ViSMEC`. |
| **Tổng điểm ước lượng (thang 10)** | **100%** | **7,8 / 10** | **9,1 / 10** | Đạt mức Khá–Giỏi hiện tại; có thể lên mức Xuất sắc nếu hoàn tất đồng bộ code, log thực nghiệm và sửa các lỗi trích dẫn/bảng biểu. |

---

## 2. Cấu trúc, Tỷ trọng & Tính cân đối

- **Phân bổ độ dài nội dung chính (96 trang báo cáo, trang 1–96):**
  - Chương 1 (Tổng quan đề tài): ~9 trang (`9,4%`) — súc tích, xác định rõ 7 mục tiêu và ranh giới trách nhiệm.
  - Chương 2 (Cơ sở lý thuyết): ~15 trang (`15,6%`) — vừa đủ, không sa đà chép lý thuyết dài dòng.
  - Chương 3 (Phân tích & Thiết kế hệ thống): ~42 trang (`43,8%`) — đúng trọng tâm kỹ thuật phần mềm.
  - Chương 4 (Xây dựng & Đánh giá thực nghiệm): ~27 trang (`28,1%`) — hàm lượng thực nghiệm cao.
  - Chương 5 (Kết luận & Hướng phát triển): ~4 trang (`4,2%`) — gọn, rõ ràng.
- **Tổ chức Phụ lục (82 trang: Phụ lục A Use Case 18 trang, Phụ lục B DB Schema 36 trang, Phụ lục C Giao diện 28 trang):**
  - **Điểm cộng lớn:** Đưa đặc tả 18 Use Case, chi tiết từng cột bảng DB và 36 ảnh chụp màn hình Web/Mobile/Admin xuống Phụ lục giúp phần nội dung chính giữ được mật độ thông tin chuyên môn cao, đúng chuẩn báo cáo kỹ thuật chuyên nghiệp.
- **Điểm cần cải thiện về cấu trúc:**
  - Phần **2.1–2.3** (giới thiệu NestJS, Next.js, React Native, PostgreSQL, MongoDB, Redis, Elasticsearch, Kafka, RabbitMQ kèm logo từng công nghệ) hơi mang tính "liệt kê công cụ sách giáo khoa". Ở báo cáo chuyên nghiệp, nên rút gọn phần định nghĩa chung và tập trung giải thích **lý do lựa chọn kỹ thuật (trade-off)** so với phương án thay thế (ví dụ: vì sao dùng cả Kafka lẫn RabbitMQ; vì sao kết hợp PostgreSQL + MongoDB + Elasticsearch thay vì ít công nghệ hơn).

---

## 3. Tính liên kết Mục tiêu – Yêu cầu – Kiểm chứng (Traceability)

Một báo cáo chuyên nghiệp phải đảm bảo mọi con số cam kết ở Chương 1 & Chương 3 đều được đối chiếu sòng phẳng ở Chương 4 & Chương 5. Hiện có **3 điểm đứt gãy nhẹ** cần làm rõ:

1. **Độ trễ VLM (`≤ 2,5s` vs thực nghiệm `3,09s`):**
   - Mục tiêu 3 (tr.5) và NFR-01 (tr.30) đặt kỳ vọng VLM `≤ 2,5 giây/yêu cầu`.
   - Bảng 4.12 (tr.76) đo được trung bình **`3,09 giây`** (chỉ tác vụ VLM kiểm duyệt ở Bảng 4.13 đạt `2,18 giây`).
   - *Đánh giá khách quan:* Báo cáo đã giải thích hợp lý việc chạy bất đồng bộ qua Kafka để không chặn đăng bài, nhưng ở phần kết luận Chương 4/5 nên **nhìn nhận thẳng** mục tiêu đơn lẻ `2,5s` chưa đạt ở tác vụ phân tích cảm xúc (do phụ thuộc độ trễ mạng/API VLM) và cơ chế Kafka là giải pháp giảm thiểu tác động UX.
2. **Ngưỡng `P95 < 300ms` ở NFR-01 vs tải hỗn hợp `617,86ms` (Bảng 4.19):**
   - Mục tiêu 7 (tr.6) và NFR-01 (tr.30) ghi `P95 < 300 ms` cho tải 100–200 người dùng đồng thời.
   - Đến Bảng 4.19 (tr.82), kịch bản BLENDED 200 VUs có `P95 = 617,86 ms` (và bảng tự đổi ngưỡng SLO sang `< 800 ms`, còn LT-04 AI là `< 2.500 ms`).
   - *Đánh giá khách quan:* Tách ngưỡng SLO theo loại tải là **hoàn toàn đúng thực tế vận hành**, nhưng nên định nghĩa rõ 3 mức SLO này ngay tại **NFR-01 (Bảng 3.4, tr.30)** để Chương 1–3–4 đồng nhất hoàn toàn.
3. **Tên gọi tập dữ liệu ở Mục tiêu 2 (tr.5):**
   - Viết *"Tinh chỉnh mô hình PhoBERT trên các tập ngữ liệu UIT-ViSMEC và UIT-ViHSD"*, trong khi thực tế Chương 4 huấn luyện 2 mô hình riêng (Emotion dùng `UIT-VSMEC` + `GoEmotions` dịch; Moderation dùng `UIT-ViHSD` + dữ liệu tổng hợp). Đồng thời nên thống nhất chính tả tên tập chuẩn là **`UIT-VSMEC`** (tránh viết lẫn `UIT-ViSMEC`).

---

## 4. Tính chặt chẽ của Phương pháp Nghiên cứu & Thực nghiệm

### Điểm mạnh về tư duy khoa học
- **Độ tin cậy gán nhãn (Inter-Annotator Agreement):** Có 2 người gán nhãn độc lập cho tập đa phương thức 700 mẫu, lọc 22 mẫu thiếu ngữ cảnh/trùng lặp còn 678 mẫu sạch và đo **Cohen's Kappa = 0,826** — vượt chuẩn thông thường của đồ án đại học.
- **Minh bạch về giới hạn (Threats to Validity):**
  - Tự chỉ rõ rủi ro **thiên kiến neo (anchoring bias)** khi hậu kiểm LLM-as-a-Judge.
  - Tự thừa nhận mô phỏng Iso-principle trên 386 bài hát mới đo mức độ bám quỹ đạo toán học, chưa kiểm chứng trên thay đổi tâm trạng người dùng thực.
  - Tự nêu rõ 26 ca kiểm thử tích hợp/chịu lỗi là **mô phỏng hợp đồng trong bộ nhớ**, chưa chạy kiểm thử đầu–cuối trực tiếp với broker thật.

### Điểm yếu cần gia cố để đạt chuẩn học thuật cao
1. **So sánh Baseline PhoBERT Emotion chưa cùng tập test (Bảng 4.3 vs 4.4):**
   - Báo cáo đối chiếu mô hình fine-tuned trên tập gộp `1.679` mẫu với baseline `visolex/phobert-emotion` trên tập `693` mẫu UIT-VSMEC. Dù có chú thích *"chỉ mang tính tham khảo"*, hội đồng nghiên cứu rất hay chất vấn lỗi so sánh khác tập test (apples-to-oranges). Trong khi đó, repo (`evaluation/emotion/results/baseline_vs_finetuned_report.json`) **đã có sẵn kết quả đối chiếu công bằng trên cùng 1 tập test** — nên bổ sung cột/dòng so sánh trên cùng tập test để lập luận kín kẽ.
2. **Cỡ mẫu nhỏ & thiếu khoảng tin cậy thống kê (Confidence Interval):**
   - VLM Emotion có các lớp thiểu số rất nhỏ (`fear = 16`, `surprise = 11`); VLM Moderation chỉ có `60` mẫu (một số nhãn chỉ vài mẫu). Khi báo cáo độ chính xác tới 2 chữ số thập phân (`93,33%`) trên `n = 60`, một mẫu đoán sai đã làm lệch `1,67%`. Nên ghi nhận rõ giới hạn độ rộng khoảng tin cậy cho cỡ mẫu nhỏ.
3. **Cần tách bạch rõ giữa "Thử nghiệm ngoại tuyến (Offline Benchmark)" và "Kiểm chứng người dùng thực (Online/User Study)":**
   - Hệ thống có nhiều cơ chế hướng tâm lý (Healing Mode, Distress Index, Safe Space Card, Iso-principle), nhưng hiện chưa có khảo sát người dùng thực tế (SUS/UX hoặc pilot study nhỏ). Báo cáo đã ghi nhận ở mục 5.2 — khi bảo vệ cần nhấn mạnh phạm vi đồ án tập trung vào **tính khả thi kỹ thuật và độ an toàn kiến trúc**.

---

## 5. Văn phong Học thuật, Trình bày & Tài liệu Tham khảo

- **Văn phong:** Chặt chẽ, khách quan, tránh được lỗi phô trương quá mức thường gặp ở khóa luận (không tuyên bố "thay thế bác sĩ" hay "triệt tiêu 100% ảo giác").
- **Tài liệu tham khảo (38 tài liệu, tr.97–101):**
  - **Điểm tốt:** Định dạng IEEE khá chuẩn chỉnh, tỷ lệ nguồn học thuật cao (**28/38** là bài báo hội nghị/tạp chí uy tín: NeurIPS, ICLR, ICML, EMNLP, IEEE TPAMI, ICWSM, JMIR, Scientific Reports, Annual Review of Clinical Psychology).
  - **Thiếu sót quan trọng:** Nhiều **tập dữ liệu và phương pháp chuẩn được sử dụng trực tiếp ở Chương 4 nhưng chưa có trong danh mục Tài liệu tham khảo**, bao gồm:
    - `UIT-ViHSD` (Luu et al., 2021)
    - `GoEmotions` (Demszky et al., ACL 2020)
    - `MVSA` (Niu et al., MMM 2016)
    - `Memotion 7k` (Sharma et al., SemEval 2020)
    - `DEAM` (Aljanaki et al., PLoS ONE 2017)
    - `PMEmo` (Zhang et al., ICMR 2018)
    - Tài liệu `WHO Psychological First Aid (PFA)` (WHO, 2011)
    - Phương pháp `LLM-as-a-Judge` (Zheng et al., NeurIPS 2023)
  - **Lỗi nhỏ ở danh mục trích dẫn:**
    - Tài liệu `[9]` (tr.97): URL `https://kafka.apache.org/44/getting-started/introduction/` — kiểm tra lại phiên bản `/44/` có tồn tại không (nhiều khả năng lỗi gõ số phiên bản).
    - Tài liệu `[38]` (tr.101): ghi `no. Art. no. 6282` (lặp `no.` do xuất tự động từ trình quản lý trích dẫn).
- **Tính đồng nhất thuật ngữ:** Nhìn chung tốt, nhưng còn một số chỗ viết lẫn giữa tiếng Anh/tiếng Việt hoặc gõ sai tên biến toán học (liệt kê chi tiết ở Mục 9).

---

## 6. Dự đoán Câu hỏi Phản biện Hội đồng & Hướng chuẩn bị

1. ***"Trong mục 3.3.6.1 nhóm phê bình EMA `α = 0,2` cố định và đề xuất EMA thích ứng theo thời gian, nhưng sao mở code `profile.service.ts` ra vẫn thấy `alpha = 0.2`?"***
   - *Chuẩn bị:* Bắt buộc đồng bộ trước khi nộp (hoặc cài đặt EMA thích ứng vào code, hoặc chỉnh lại báo cáo).
2. ***"Bảng 4.9 ghi PyTorch FP32 tốn ~26,57 MB RAM còn ONNX INT8 tốn 160,02 MB — làm sao model 515 MB lại tốn 26 MB RAM?"***
   - *Chuẩn bị:* Sửa ngay Bảng 4.9 thành `~540 MB` trước khi in/nộp.
3. ***"Tại sao kết quả K6 trong báo cáo ghi 0% lỗi, nhưng mở file `summary-interaction-standard.json` trên GitHub lại thấy 41,56% request lỗi?"***
   - *Chuẩn bị:* Commit đè file JSON kết quả lượt chạy đạt 0% lỗi và cập nhật `tests/load/BENCHMARK_REPORT.md` lên repo.
4. ***"Bảng 4.3 và Bảng 4.4 đánh giá trên hai tập test khác nhau (1.679 mẫu vs 693 mẫu), cơ sở nào khẳng định mô hình nhóm vượt baseline?"***
   - *Chuẩn bị:* Trích bổ sung kết quả so sánh trên cùng tập UIT-VSMEC official test (`693` mẫu) vốn đã có sẵn trong `evaluation/emotion/results/baseline_vs_finetuned_report.json`.
5. ***"Mục tiêu đề ra độ trễ VLM ≤ 2,5s và P95 < 300ms ở 200 VUs, nhưng thực tế đo 3,09s và 617,86ms — vậy có đạt mục tiêu không?"***
   - *Chuẩn bị:* Chuẩn hóa NFR-01 theo 3 tầng SLO ngay từ Chương 3 và giải thích rõ cơ chế bất đồng bộ Kafka tách trải nghiệm người dùng khỏi độ trễ VLM.
6. ***"Hệ thống có 7 microservices + 4 loại DB + 2 message broker — có bị over-engineering so với quy mô đồ án không?"***
   - *Chuẩn bị:* Giải thích rõ vai trò không thể thay thế của từng thành phần (PostgreSQL ACID/pgvector vs MongoDB linh hoạt cho feed/chat/emotion vs Elasticsearch full-text/RAG vs Redis realtime/cache; Kafka event-sourcing/fan-out vs RabbitMQ task/notification routing) và nhấn mạnh nhóm đã tối ưu chạy gọn trong cấu hình demo ~6,5 GB RAM.
7. ***"Với các trọng số heuristic trong `Distress`, bảng tin thích ứng và gợi ý bạn bè (`0.30, 0.35, 0.56...`), nhóm chọn bằng cách nào? Có tối ưu thực nghiệm hay chọn theo chuyên gia?"***
   - *Chuẩn bị:* Trả lời trung thực đó là trọng số thiết kế có kiểm chứng tính chất biên (boundary analysis, monotonic decay, chống toxic positivity) và định hướng tối ưu học tự động (learning-to-rank / A/B testing) ở giai đoạn triển khai thực tế.
8. ***"Nếu chatbot gặp ca khủng hoảng tinh tế/ẩn dụ (2/20 ca bị bỏ sót ở Bảng 4.16), rủi ro thực tế là gì và hướng khắc phục?"***
   - *Chuẩn bị:* Phân tích nguyên nhân (ẩn dụ tiếng Việt ngoài từ khóa tầng 1 và dưới ngưỡng cosine tầng 2), nêu hướng bổ sung tập mẫu ẩn dụ vào centroid E5 + tinh chỉnh ngưỡng recall tầng 2 chấp nhận tăng nhẹ false positive để ưu tiên an toàn.

---

# Phần II — Đối chiếu Chi tiết Báo cáo với Codebase (`SE121-microservices`)

*(Lưu ý: Theo yêu cầu, phần đối chiếu dưới đây loại trừ mục sai lệch cấu hình tên Model AI giữa báo cáo và `.env.example` / `settings.py`.)*

## 7. Nhóm 1 — Sai lệch Nghiêm trọng (Cần đồng bộ trước khi nộp/bảo vệ)

### 7.1. Thuật toán EMA thích ứng (`emotion-intelligence-service`)

- **Vị trí trong báo cáo:** Chương 3, mục `3.3.6.1` (trang báo cáo 45–46 / trang PDF 61–62).
- **Báo cáo viết:**
  - Phân tích 3 hạn chế của EMA cổ điển với $\alpha = 0,2$ cố định (không phụ thuộc $\Delta t$, lỗi cold-start $EMA_0 = 0$ khiến sự kiện đầu chỉ đạt $0,2 \neq 1,0$, đánh đồng nguồn dữ liệu/độ tin cậy).
  - Khẳng định `emotion-intelligence-service` đã khắc phục bằng công thức:
    - Cold-start: $EMA_1(e) = x_1(e)$ khi $\sum_e EMA_{t-1}(e) \le 0$.
    - Hệ số thích ứng: $\alpha_t = \text{clip}_{[0,05; 0,60]}(\alpha_{\text{time}}(\Delta t) \cdot w_{\text{source}} \cdot w_{\text{conf}})$, với $\alpha_{\text{time}}(\Delta t) = 0,08 + 0,32(1 - e^{-\Delta t / 12\text{h}})$, $w_{\text{source}} \in \{1,2; 1,0; 0,7\}$, $w_{\text{conf}} = \text{clip}_{[0,4; 1,0]}(\text{conf}_t)$.
- **Thực tế trong Codebase:**
  - Tệp: [`apps/emotion-intelligence-service/src/modules/profile/profile.service.ts`](file:///Users/coquach/My%20project/SE121-microservices/apps/emotion-intelligence-service/src/modules/profile/profile.service.ts#L18-L70)
  - Code hiện tại **vẫn đang dùng chính công thức cố định $\alpha = 0,2$**:
    ```ts
    private readonly alpha = 0.2; // dòng 18
    ...
    emotionVectorEMA = PROFILE_EMOTIONS.reduce((acc, emotion) => {
      acc[emotion] =
        this.alpha * eventVector[emotion] +
        (1 - this.alpha) * previousEmaState[emotion];
      return acc;
    }, {} as EmotionVector); // dòng 65-70
    ```
  - Khi `previousEma` là `undefined`, `normalizeVector` trả về vector toàn `0` (dòng 38, 144–152) → sự kiện đầu tiên có tổng bằng `0.2`, **chưa có cold-start `EMA_1 = x_1`**.
  - Không có `α_time(Δt)`, `w_source`, `w_conf`, hay `clip[0.05, 0.60]`.
  - *(Phần khớp: `negativityTauMs = 8h`, `streakTauMs = 12h`, `streakSoftResetMs = 24h`, `momentumSmoothPrevWeight = 0.7`, `momentumSmoothDeltaWeight = 0.3` đều khớp chính xác với báo cáo.)*
- **Phương án xử lý:**
  - **Phương án A (Khuyên dùng — Hiện thực vào code):** Cập nhật hàm `applyEventLevelUpdate` trong `profile.service.ts` để cài đặt đúng công thức EMA thích ứng + cold-start như báo cáo kèm unit test.
  - **Phương án B (Sửa báo cáo):** Nếu giữ nguyên code, viết lại mục 3.3.6.1 theo `alpha = 0.2` cố định và chuyển ý tưởng EMA thích ứng sang mục 5.3 (Hướng phát triển).

---

### 7.2. Pipeline PhoBERT phân tích văn bản dài (`ai-chatbot-service`)

- **Vị trí trong báo cáo:** Chương 3, mục `3.3.3.2` và Hình 3.3 (trang báo cáo 37–39 / trang PDF 53–55).
- **Báo cáo viết:**
  1. Định tuyến `P_global`: văn bản `≤ 95 từ` suy luận trực tiếp 128 token; văn bản `> 95 từ` tính `0,5 * P_head + 0,5 * P_tail` trên 90 từ đầu và 90 từ cuối.
  2. Trọng số từng câu: $w_i = \ln(1 + |s_i|) \cdot \max(0,10, (1 - P_i(\text{Other}))^{1,5})$.
  3. Ghi đè cảm xúc chủ đạo (Primary Override): nếu nhãn đứng đầu là `Other` nhưng nhãn non-`Other` cao nhất `≥ 0,22` thì ưu tiên chọn cảm xúc thật đó làm `Primary Emotion`.
- **Thực tế trong Codebase:**
  - Tệp: [`apps/ai-chatbot-service/app/modules/analysis/services/ml_models/text_emotion/text_emotion_classifier.py`](file:///Users/coquach/My%20project/SE121-microservices/apps/ai-chatbot-service/app/modules/analysis/services/ml_models/text_emotion/text_emotion_classifier.py#L98-L187)
  - Cả 3 cơ chế trên **không có trong code**:
    1. Dòng 98: `global_probs = _run_single_inference(text)` — chạy thẳng cắt 128 token, không có nhánh `> 95 từ` hay `head/tail`.
    2. Dòng 129: `w = math.log(1 + len(sent_words))` — chỉ theo độ dài câu, không có hệ số `(1 - P_i(Other))^1.5`.
    3. Dòng 174–177: `primary_idx = sorted_indices[0]` — lấy thẳng argmax, không có cơ chế override `Other ≥ 0.22`.
  - *(Phần khớp: `max_length = 128`, tách câu Underthesea giữ câu `≥ 3 từ`, định tuyến 1 câu vs nhiều câu, Hybrid Pooling `0.35 * global + 0.45 * local_max + 0.20 * weighted_avg`, và ngưỡng động `max(0.18, primary_prob * 0.32)` loại trừ `Other` đều khớp chính xác.)*
- **Phương án xử lý:**
  - **Phương án A (Sửa báo cáo cho khớp code & khớp benchmark 250 bài):** Nếu kết quả Bảng 4.6 (`evaluation/long_text/results/long_text_scientific_benchmark.md`) được đo trên code hiện tại, **nên sửa mục 3.3.3.2 và Hình 3.3 theo đúng code hiện tại** để đảm bảo tính trung thực giữa thuật toán và thực nghiệm.
  - **Phương án B (Cập nhật code):** Nếu Bảng 4.6 thực sự được chạy bằng phiên bản có head/tail + `w_i` mới trên nhánh khác, cần merge code đó vào `text_emotion_classifier.py`.

---

### 7.3. Công thức Xếp hạng Bảng tin thích ứng (`content-feed-service`)

- **Vị trí trong báo cáo:** Chương 3, mục `3.3.6.3`, Pha 3 (trang báo cáo 49 / trang PDF 65).
- **Báo cáo viết:**
  - Điểm tổng: $\text{Score} = \text{clip}_{[0,1]}(w_{\text{rec}}S_{\text{rec}} + w_{\text{emo}}S_{\text{emo}} + w_{\text{eng}}S_{\text{eng}} - \lambda \cdot \text{Toxicity})$ (chỉ có **3 thành phần**).
  - Trọng số: $w_{\text{rec}} = 0,50(1 - 0,80d)$, $w_{\text{eng}} = 0,10(1 - 0,50d)$, $w_{\text{emo}} = 0,40 + 0,45d$, $\lambda = 0,30 + 0,70d$.
  - $S_{\text{emo}}$:
    - $d \le 0,3$: $0,45\,\text{joy} + 0,35\,\text{neutral} + 0,15\,\text{surprise} + 0,05\,\text{sadness}$
    - $d > 0,3$: $0,60\,\text{neutral} + 0,25\,\text{joy} + 0,15\,\text{sadness}$
- **Thực tế trong Codebase:**
  - Trọng số tại [`apps/content-feed-service/src/modules/feed/feed-pipeline/helpers/personal-feed.helper.ts`](file:///Users/coquach/My%20project/SE121-microservices/apps/content-feed-service/src/modules/feed/feed-pipeline/helpers/personal-feed.helper.ts#L87-L121) có **4 thành phần** (thêm **`wAff`** — độ gắn kết xã hội `affinity`):
    ```ts
    const wRec = 0.4 * (1 - 0.75 * d);
    const wAff = 0.2 * (1 - 0.5 * d);
    const wEmo = 0.35 + 0.45 * d;
    const wEng = 0.05 * (1 - 0.6 * d);
    const lambda = 0.3 + 0.7 * d;
    const sum = wRec + wAff + wEmo + wEng;
    ```
  - Công thức $S_{\text{emo}}$ tại [`apps/content-feed-service/src/modules/feed/ranking/services/emotion-feature.service.ts`](file:///Users/coquach/My%20project/SE121-microservices/apps/content-feed-service/src/modules/feed/ranking/services/emotion-feature.service.ts#L60-L137) tinh vi hơn báo cáo rất nhiều:
    - Khi $d \le 0,3$: `0.40 * joy + 0.35 * neutral + 0.25 * novelty` (khuyến khích đa dạng cảm xúc so với lịch sử xem 24h gần nhất).
    - Khi $d > 0,3$ (Iso-principle cho bảng tin):
      - `empatheticSadness = sadness_u * min(sadness_p, 0.7) * 0.45`
      - `calmingBridge = neutral_p`
      - `gentleJoy = max(0, min(joy_p, 0.6) - toxicPositivityPenalty)` (phạt mạnh khi `joy_p > 0.6`, hoặc `> 0.7` lúc `d > 0.6` để tránh *toxic positivity*)
      - `echoPenalty` phạt bài buồn quá mức (`sadness_p > 0.7`), `anger` (`* 0.8`), `fear` (`* 0.7`) để chống *doomscrolling*
      - `isoScore = clamp(0.55 * calmingBridge + 0.35 * empatheticSadness + 0.25 * gentleJoy - echoPenalty)`
    - Cuối cùng: `S_emo = clamp((isoScore - 0.25 * riskPenalty) * (0.7 + 0.3 * confidence))`.
- **Phương án xử lý (Khuyên dùng):** **Cập nhật báo cáo mục 3.3.6.3 theo đúng code thực tế.** Code thực tế giải quyết trực tiếp bài toán *toxic positivity* và *doomscrolling echo chamber* đã nêu ở Chương 2.9 & 3.1.1, nên đưa vào báo cáo sẽ vừa khớp code 100% vừa nâng chất lượng học thuật.

---

### 7.4. Ngưỡng kích hoạt `EMOTIONAL_CRISIS` trong Kiểm duyệt văn bản

- **Vị trí trong báo cáo:** Chương 3, Bảng 3.7 (trang báo cáo 40 / trang PDF 56).
- **Báo cáo viết:** Nhãn `Khủng hoảng cảm xúc` có điều kiện `Tầng 2 (PhoBERT), ≥ 0,75` → hành động `Cho phép kèm hỗ trợ`.
- **Thực tế trong Codebase:**
  - Tệp: [`apps/ai-chatbot-service/app/modules/analysis/services/ml_models/text_moderation/moderation_aggregator.py`](file:///Users/coquach/My%20project/SE121-microservices/apps/ai-chatbot-service/app/modules/analysis/services/ml_models/text_moderation/moderation_aggregator.py#L67-L93)
  - Code chỉ có ngưỡng `hard_block_threshold = 0.50` cho `HATE_SPEECH` (`>` 0.50 → `HARD_BLOCK`, `<=` 0.50 khi `pred_label == "HATE_SPEECH"` → `ALLOW_WITH_WARNING`).
  - Đối với `EMOTIONAL_CRISIS`, dòng 89 chỉ kiểm tra `elif pred_label == "EMOTIONAL_CRISIS":`, **không có ngưỡng `0.75`**.
- **Phương án xử lý:** Thêm `crisis_threshold = 0.75` vào `moderation_aggregator.py`, hoặc sửa Bảng 3.7 thành `Tầng 2 (PhoBERT), nhãn dự đoán cao nhất` (và sửa `< 0,50` thành `≤ 0,50` cho `HATE_SPEECH`).

---

### 7.5. Kiến trúc tách tiến trình API + Worker của `content-feed-service` (Bảng 4.20)

- **Vị trí trong báo cáo:** Chương 4, mục `4.2.2` và Bảng 4.20 (trang báo cáo 83 / trang PDF 99); Chương 5, mục `5.1` (trang báo cáo 94 / trang PDF 110).
- **Báo cáo viết:** Tách cùng mã nguồn `content-feed-service` thành 2 tiến trình độc lập — xử lý API (`1,75 vCPU`) và xử lý nền worker (`0,25 vCPU`) — giúp tăng `+37,5% RPS` và giảm `-61,0% P95`.
- **Thực tế trong Codebase:**
  - [`apps/content-feed-service/src/main.ts`](file:///Users/coquach/My%20project/SE121-microservices/apps/content-feed-service/src/main.ts#L47-L146) không có biến môi trường/flag tách chế độ `API` vs `WORKER`; luôn chạy đồng thời TCP (`4002`), HTTP (`4200`), Redis, RabbitMQ, Kafka consumers và toàn bộ `@Cron` workers trong cùng 1 tiến trình.
  - Cả [`docker-compose.prod.yml`](file:///Users/coquach/My%20project/SE121-microservices/docker-compose.prod.yml#L349-L400), [`docker-compose.demo.yml`](file:///Users/coquach/My%20project/SE121-microservices/docker-compose.demo.yml#L223-L272), và [`docker-compose.test.yml`](file:///Users/coquach/My%20project/SE121-microservices/docker-compose.test.yml) đều chỉ có 1 container `content-feed-service`.
- **Phương án xử lý:** Nếu đã viết code tách `SERVICE_ROLE=api|worker` ở nhánh/máy khác để chạy K6, cần merge vào repo; nếu chưa có, cần bổ sung hoặc điều chỉnh mô tả.

---

### 7.6. Lỗi số liệu RAM runtime PyTorch trong Bảng 4.9 (`~26,57 MB`)

- **Vị trí trong báo cáo:** Chương 4, Bảng 4.9 — *Benchmark ONNX cho PhoBERT Moderation v1.2* (trang báo cáo 73 / trang PDF 89).
- **Báo cáo viết:** `PyTorch FP32` tốn **`~26,57 MB`** RAM (trong khi `ONNX FP32` là `540,16 MB` và `ONNX INT8` là `160,02 MB`).
- **Nguyên nhân đã xác nhận:** Trong [`evaluation/convert_and_benchmark_phobert_onnx.py`](file:///Users/coquach/My%20project/SE121-microservices/evaluation/convert_and_benchmark_phobert_onnx.py#L104-L113) và [`evaluation/moderation/pipeline/convert_and_benchmark_v1.1_onnx.py`](file:///Users/coquach/My%20project/SE121-microservices/evaluation/moderation/pipeline/convert_and_benchmark_v1.1_onnx.py#L101-L110), `export_to_onnx()` nạp model PyTorch vào RAM trước và Python/glibc giữ lại arena trong RSS nên phép trừ `ram_after - ram_before` ở `evaluate_pytorch()` chỉ đo được delta ~24–26 MB. Ở Bảng 4.7 nhóm đã sửa tay thành `~540 MB`, nhưng **quên sửa ở Bảng 4.9**.
- **Phương án xử lý:** Sửa ô `~26,57 MB` trong Bảng 4.9 thành `~540 MB` cho đồng nhất với Bảng 4.7.

---

### 7.7. Mâu thuẫn kết quả Kiểm thử tải K6 trong Repo (`tests/load/`)

- **Vị trí trong báo cáo:** Chương 4, mục `4.2.2`, Bảng 4.19 (trang báo cáo 82 / trang PDF 98).
- **So sánh Báo cáo vs. File lưu trong Repo:**

| Kịch bản | Báo cáo (Bảng 4.19) | `tests/load/BENCHMARK_REPORT.md` | Raw JSON trong `tests/load/results/` |
| :--- | :--- | :--- | :--- |
| **Tổng Requests** | **209.234** | **224.266** | **224.266** |
| **LT-03 (Tương tác)** | 16.055 reqs, 99,68 RPS, P95 82,23 ms, **0,00% lỗi** | 31.004 reqs, 193,54 RPS, P95 109,51 ms, ghi 0,00% lỗi | 31.004 reqs, **`http_req_failed` = 41,56%** (Comment fail 100%; Reaction fail 71,6%) |
| **BLENDED (LT-06)** | 70.516 reqs, 195,31 RPS, P95 617,86 ms, **0,00% lỗi** | 70.599 reqs, 195,68 RPS, P95 603,71 ms, ghi 0,00% lỗi | 70.599 reqs, **`http_req_failed` = 6,75%** (Comment fail 100%; Reaction fail 71,9%) |
| **LT-01, LT-02, LT-04, LT-05** | Khớp 100% | Khớp 100% | Khớp 100% (**0,00% lỗi**) |

- **Tệp tham chiếu:** [`tests/load/BENCHMARK_REPORT.md`](file:///Users/coquach/My%20project/SE121-microservices/tests/load/BENCHMARK_REPORT.md), `tests/load/results/summary-interaction-standard.json`, `tests/load/results/summary-blended-sustained.json`.
- **Phương án xử lý:** Commit đè các file JSON kết quả của lượt chạy đạt 209.234 requests / 0,00% lỗi (và kết quả 3 giai đoạn) vào `tests/load/results/` và cập nhật `tests/load/BENCHMARK_REPORT.md`.

---

### 7.8. Các file bằng chứng thực nghiệm chưa có / chưa đồng bộ trong Repo

1. **Moderation `v1.2` & OOD 1.400 bài (Bảng 4.8, 4.9, tr.72–74):** Repo hiện chỉ có tài liệu/kết quả của `v1.1` (16.275 mẫu, Test 2.441, Acc 81,36%, Macro-F1 78,16%) tại [`docs/evaluation/02_text_moderation.md`](file:///Users/coquach/My%20project/SE121-microservices/docs/evaluation/02_text_moderation.md); chưa có thư mục/báo cáo cho `v1.2` (17.838 mẫu, Test 2.676) và kết quả OOD 1.378/1.400 bài.
2. **VLM Moderation 60 mẫu (Bảng 4.13, tr.76–77):** Chưa có file dữ liệu hoặc báo cáo đánh giá 60 mẫu trong `evaluation/image-experiment/`.
3. **Mô phỏng Iso-principle 386 bài (Bảng 4.15, tr.78):** `evaluation/music/results/` chỉ có `benchmark_results.json` (hồi quy MERT), chưa có script/kết quả mô phỏng Iso-principle trên 386 bài held-out.
4. **PhoBERT Emotion Held-out Test (Bảng 4.3, tr.68–69):** Báo cáo ghi `11.193 mẫu`, Acc `64,32%`, Macro-F1 `63,82%`, Weighted-F1 `64,13%`; trong khi [`docs/evaluation/01_emotion_recognition.md`](file:///Users/coquach/My%20project/SE121-microservices/docs/evaluation/01_emotion_recognition.md) ghi `11.192 mẫu`, Acc `64,03%`, Macro-F1 `63,72%`, Weighted-F1 `64,10%`.
5. **Working tree đang bị lệch ở `evaluation/chatbot/results/`:** Bản commit `HEAD` (`single_turn_responses.json` 100 ca, `single_turn_judgments.json` 100 ca: PASS 97%, avg 4,37/5, 2/20 khủng hoảng bỏ sót) **khớp 100% với Bảng 4.16**, nhưng working tree hiện tại đang có 2 file sửa dở (99 responses / 94 judgments). Cần không commit nhầm 2 file sửa dở này.

---

## 8. Nhóm 2 — Sai lệch Chi tiết Kỹ thuật, Kiến trúc & Dữ liệu

### 8.1. Giao tiếp `api-gateway` → `ai-chatbot-service` (`httpx` vs `@nestjs/axios`)
- **Báo cáo (mục 3.3.1, tr.34):** Ghi giao tiếp HTTP bất đồng bộ qua `httpx/FastAPI`.
- **Thực tế:** NestJS `api-gateway` dùng **`@nestjs/axios` (`HttpModule` / `HttpService`)** ([`apps/api-gateway/src/modules/chatbot/chatbot.service.ts`](file:///Users/coquach/My%20project/SE121-microservices/apps/api-gateway/src/modules/chatbot/chatbot.service.ts#L13-L56)); `httpx` chỉ dùng bên trong Python `ai-chatbot-service`.

### 8.2. Số lượng cổng WebSocket thực tế hoạt động
- **Báo cáo (mục 3.3.2.1, tr.35):** Ghi vận hành 2 cổng WebSocket đồng bộ qua Redis Adapter.
- **Thực tế:** Chỉ có [`ChatGateway`](file:///Users/coquach/My%20project/SE121-microservices/apps/api-gateway/src/modules/chat/chat.gateway.ts#L23) hoạt động nghiệp vụ; [`GeneralGateway`](file:///Users/coquach/My%20project/SE121-microservices/apps/api-gateway/src/general/general.gateway.ts#L3-L9) chỉ là file mẫu mặc định (`return 'Hello world!'`).

### 8.3. Số lượng dịch vụ triển khai Transactional Outbox Pattern
- **Báo cáo (mục 3.3.2.2, tr.36):** Liệt kê 3 dịch vụ (`content-feed-service`, `chat-service`, `ai-chatbot-service`).
- **Thực tế:** Có **4 dịch vụ** — bỏ sót **`user-social-service`** ([`apps/user-social-service/src/modules/event/outbox.processor.ts`](file:///Users/coquach/My%20project/SE121-microservices/apps/user-social-service/src/modules/event/outbox.processor.ts)).

### 8.4. Đặc tả bảng `posts` (Bảng 3.15) và mâu thuẫn ngược với `README.md`
- **Báo cáo (Bảng 3.15, tr.63–64):** Ghi tên cột `main_emotion`, `secondary_emotions`, và chưa liệt kê `feeling`, `warning_reason`.
- **Thực tế ([`post.entity.ts`](file:///Users/coquach/My%20project/SE121-microservices/apps/content-feed-service/src/modules/post/entities/post.entity.ts#L20-L84)):** Tên cột thực tế trong PostgreSQL là camelCase **`mainEmotion`** và **`secondaryEmotions`** (do không khai báo `name` và không dùng `SnakeNamingStrategy` trong [`db.config.ts`](file:///Users/coquach/My%20project/SE121-microservices/apps/content-feed-service/src/config/db.config.ts#L1-L26)), đồng thời bảng có thêm 2 cột **`feeling`** và **`warning_reason`**.
- **Lưu ý ngược cho Repo:** File [`README.md`](file:///Users/coquach/My%20project/SE121-microservices/README.md) gốc lại ghi nhầm `content-feed-service` lưu posts trong MongoDB (trong khi báo cáo ghi đúng là PostgreSQL). Nên sửa lại `README.md` cho nhất quán.

### 8.5. Quy hoạch khóa Redis (Bảng 3.19) và tính năng lọc 500 bài đã xem
- **`trending:seen:*` (ZSet, max 500)** trong Bảng 3.19 và Pha 1 (tr.48) **không tồn tại** trong [`personal-feed.service.ts`](file:///Users/coquach/My%20project/SE121-microservices/apps/content-feed-service/src/modules/feed/feed-pipeline/services/personal-feed.service.ts#L28-L102) hay `trending.service.ts`. Khử trùng lặp hiện chỉ thực hiện trên danh sách ID của phiên hiện tại (`CANDIDATE_POOL_SIZE = 100`).
- **`idempotency:*`:** Kafka consumer idempotency lưu trên **MongoDB/PostgreSQL** (`processed_events`), không dùng Redis; trên Redis chỉ có khóa **`chatbot:action:idem:{userId}:{idempotencyKey}`** ([`executor.py`](file:///Users/coquach/My%20project/SE121-microservices/apps/ai-chatbot-service/app/modules/chatbot/actions/executor.py#L214)).
- **`ratelimit`:** `ThrottlerModule` tại [`apps/api-gateway/src/app.module.ts`](file:///Users/coquach/My%20project/SE121-microservices/apps/api-gateway/src/app.module.ts#L46-L53) dùng **in-memory storage mặc định**, chưa dùng Redis.

### 8.6. Các tham số cấu hình của Trợ lý AI RAG (mục 3.3.7)

| Tham số | Báo cáo ghi (tr.51–52) | Thực tế trong Codebase | Tệp tham chiếu |
| :--- | :--- | :--- | :--- |
| Timeout LLM nhánh khủng hoảng | **2,5 giây** | **6,0 giây** (`HYBRID_CRISIS_TIMEOUT_SECONDS = 6.0`) | [`hybrid_crisis.py`](file:///Users/coquach/My%20project/SE121-microservices/apps/ai-chatbot-service/app/modules/chatbot/services/assistant_support/hybrid_crisis.py#L16) |
| Tổng số công cụ (tools) | **21 công cụ** (5 miền) | **23 công cụ** (22 read tools thuộc 5 miền + 1 write-proposal tool) | [`catalog.py`](file:///Users/coquach/My%20project/SE121-microservices/apps/ai-chatbot-service/app/modules/chatbot/tools/catalog.py) |
| Số tuyến đường điều hướng | **28 tuyến đường** | **20 điểm đến** (`destinations.yaml`) | [`destinations.yaml`](file:///Users/coquach/My%20project/SE121-microservices/apps/ai-chatbot-service/app/modules/chatbot/navigation/destinations.yaml) |
| Hotline phản hồi tĩnh | `111`, `1900 599 830` | `1900 599 830`, `111`, **và `115`** (Cấp cứu Y tế Khẩn cấp) | [`prompt_builder.py`](file:///Users/coquach/My%20project/SE121-microservices/apps/ai-chatbot-service/app/modules/chatbot/services/assistant_support/prompt_builder.py#L19-L23) |
| Truy xuất hỗn hợp `MIXED_SUPPORT_APP` | Cân bằng `2 + 2` | Lấy `3` system_guide + `2` mental_health rồi ghép `sys[:2] + mh[:2] + sys[2:]` | [`context_resolver.py`](file:///Users/coquach/My%20project/SE121-microservices/apps/ai-chatbot-service/app/modules/chatbot/services/assistant_support/context_resolver.py#L88-L107) |

### 8.7. Cache Redis cho Gợi ý nhóm cộng đồng
- **Báo cáo (mục 3.3.9, tr.54):** Ghi lưu cache gợi ý nhóm trên Redis trong 10 phút.
- **Thực tế:** [`group-recommendation.service.ts`](file:///Users/coquach/My%20project/SE121-microservices/apps/search-recommendation-service/src/modules/recommendation/services/group-recommendation.service.ts) không có Redis cache (chỉ gợi ý bạn bè dùng `query-cache.service.ts` với TTL 30s / session 120s).

### 8.8. Giới hạn tài nguyên 8 GB RAM trên Docker Compose
- **Báo cáo (tr.31, tr.33):** Ghi vận hành trong giới hạn `≤ 8 GB RAM`.
- **Thực tế:** Khớp với [`docker-compose.demo.yml`](file:///Users/coquach/My%20project/SE121-microservices/docker-compose.demo.yml) (~6,50 GB, tắt observability và dùng DB ngoài), nhưng [`docker-compose.prod.yml`](file:///Users/coquach/My%20project/SE121-microservices/docker-compose.prod.yml) có tổng giới hạn **~11,13 GB**. Nên chú thích rõ là cấu hình demo/thử nghiệm.

### 8.9. Mô tả vai trò Elasticsearch RAG ở Chương 2
- **Báo cáo (mục 2.2.4, tr.14):** Ghi nhầm *"phục vụ kỹ thuật RAG nhằm truy xuất ngữ cảnh cảm xúc của người dùng"*. Thực tế Elasticsearch (`assistant_rag_documents`) truy xuất **tri thức WHO PFA/CBT và tài liệu hướng dẫn sử dụng**, còn ngữ cảnh cảm xúc được đọc từ Redis/MongoDB.

### 8.10. Prompt VLM và lý thuyết Appraisal Theory
- **Báo cáo (mục 3.3.4.2, tr.41–42):** Trình bày chuyển hóa *Action Tendencies* của Appraisal Theory vào System Prompt.
- **Thực tế:** [`vlm_analyzer.py`](file:///Users/coquach/My%20project/SE121-microservices/apps/ai-chatbot-service/app/modules/analysis/services/ml_models/image_emotion/vlm_analyzer.py#L97-L153) có các quy tắc phân định ranh giới từng cặp (`ANGER vs DISGUST`, `SURPRISE vs JOY`, `JOY vs DISGUST`) nhưng không nhắc trực tiếp thuật ngữ "Appraisal Theory".

---

## 9. Nhóm 3 — Lỗi Chính tả, Định dạng & Liên kết

| Trang báo cáo | Trang PDF | Nội dung hiện tại | Cần sửa thành |
| :---: | :---: | :--- | :--- |
| 5, 9, 68 | 21, 25, 84 | Viết lẫn `UIT-ViSMEC` và `UIT-VSMEC` | Thống nhất `UIT-VSMEC` |
| 15 | 31 | `(Valance, Arousal)` | `(Valence, Arousal)` |
| 21 | 37 | `(V, alenceArousal)` | `(Valence, Arousal)` |
| 22 | 38 | `(Valence, Arousol)` | `(Valence, Arousal)` |
| 26 | 42 | `tâm lý(Daylio` | `tâm lý (Daylio` |
| 63 | 79 | `Phần này trình bày đặc tả chi tiết Đặc tả chi tiết từng cột/trường...` | Xóa cụm lặp `Đặc tả chi tiết` |
| 93 | 109 | Link Frontend: `https://github.com/coquach/SE121-social-network.git` | Đối chiếu lại với [`README.md`](file:///Users/coquach/My%20project/SE121-microservices/README.md#L3) (`social-network-2.0`) |
| 95 | 111 | `kiểm thử đầu–cuốitrực tiếp` | `kiểm thử đầu–cuối trực tiếp` |
| 97 | 113 | Tài liệu `[9]`: `kafka.apache.org/44/...` | Kiểm tra lại số phiên bản URL Kafka |
| 101 | 117 | Tài liệu `[38]`: `no. Art. no. 6282` | `Art. no. 6282` |

---

## 10. Các Hạng mục đã Khớp chính xác 100% (Verified Matches)

- **7 Microservices & Cổng:** `api-gateway` (`4000`/`5000`), `user-social-service` (`4001`/`5001`), `content-feed-service` (`4002`/`5002`, thêm HTTP `4200`), `search-recommendation-service` (`4003`/`5003`), `chat-service` (`4004`/`5004`), `emotion-intelligence-service` (`4005`/`5005`), `ai-chatbot-service` (`4006`/`5006`).
- **Gateway Guards & Middleware:** `ClerkAuthGuard`, `ThrottlerModule` (`200 req/min`), `ValidationPipe`, `RpcTimeoutInterceptor`, `ClerkWebhookController` (Svix), `StreamWebhookController`, `RedisIoAdapter`.
- **RabbitMQ & Kafka Reliability:** Exchange `notification` (topic) & `broadcast` (fanout) + DLX; Kafka Retry (3 lần) + `.DLQ`; Circuit Breaker cả phía NestJS lẫn Python.
- **Tiền xử lý tiếng Việt:** Bộ lọc ngôn ngữ 3 nhánh, làm sạch URL/@mention giữ emoji, chuẩn hóa teencode + tách từ Underthesea.
- **MERT-95M Music Emotion & Iso-principle:** 15s center-clip, mono, 24 kHz, ONNX INT8; tọa độ V–A 7 cảm xúc, 5 trạng thái đích, $\alpha = 0,4$, cửa sổ $\pm 0,15$, trọng số $(w_V, w_A)$; kết quả benchmark (`CCC` Valence `0.7358`, Arousal `0.8204`, `91.13 MB`, `111.21 MB RAM`, `~2.50s`).
- **Đánh giá rủi ro & Can thiệp chủ động:** 5 cấp độ rủi ro + ngưỡng vào/ra hysteresis (`0.30/0.20`, `0.50/0.40`, `0.70/0.60`, `0.85/0.75`), 2 cửa sổ xác nhận, Spike Override (`+0.15`), cooldown 12h, Groq LLM timeout `< 1.2s`, schemas `user_emotion_profiles` & `user_risk_states`.
- **Công thức `Distress` & Can thiệp bảng tin:** `0.30*R + 0.35*N_recent + 0.15*R_7d + 0.20*V_7d - 0.10*M`, `S_rec = exp(-Δt/12h)`, `S_eng = min(1, ln(1 + react + 2*cmt + 3*share)/10)`, `λ = 0.30 + 0.70d`, lọc `anger + fear > 0.5` khi `Distress > 0.5`, Safe Space card vị trí 5 với cooldown 12h trên Redis.
- **Gợi ý bạn bè 3 tầng:** `0.56*S_model + 0.24*S_retrieval + 0.12*S_graph + 0.08*S_emotion`, trần 10 bạn chung, emotion TTL 168h.
- **Trợ lý AI RAG:** 9 TurnModes, Elasticsearch `assistant_rag_documents` (`multilingual-e5-base` 768-dim INT8 + BM25 + RRF), rào chắn khủng hoảng 2 tầng, bộ lọc SĐT, Fail-closed `aiPolicy`, MongoDB max 20 sessions / 2500–3000 tokens / 8 nhóm trí nhớ dài hạn / audit log 90 ngày, tối đa 6 tools/lượt (`2 + 3 + 1`), Mini Cards, ký xác thực hành động mutation với idempotency Redis.
- **Kết quả Thực nghiệm khớp 100% với repo:** Baseline `visolex/phobert-emotion`, Long-text 250 mẫu, ONNX Emotion benchmark, VLM Emotion 678 mẫu + Cohen's Kappa (`0.826`), MERT-95M benchmark, Chatbot LLM-as-a-Judge tại commit `HEAD` (100 đơn lượt 97% PASS + 18 đa lượt 94,44% PASS).
- **Kiểm thử & Giám sát:** Đúng 26/26 ca test E2E + Chaos (`tests/integration/`), Prometheus scrape 7 dịch vụ (`5000–5006`), Grafana 3 datasources + 3 dashboards, Jaeger W3C `traceparent` xuyên HTTP/TCP/Kafka, Loki + Promtail.

---

## 11. Checklist Hành động Ưu tiên trước khi Nộp / Bảo vệ

- [ ] **Sửa gấp Bảng 4.9 (tr.73):** Đổi RAM PyTorch FP32 từ `~26,57 MB` sang `~540 MB`.
- [ ] **Bổ sung trích dẫn gốc vào Tài liệu tham khảo:** UIT-ViHSD, GoEmotions, MVSA, Memotion 7k, DEAM, PMEmo, WHO PFA, LLM-as-a-Judge; sửa lỗi nhỏ ở `[9]` và `[38]`.
- [ ] **Chuẩn hóa Traceability (Chương 1–3–4):** Tách rõ 3 mức SLO trong NFR-01 (`<300ms` / `<800ms` / `<2.500ms`), đối chiếu thẳng độ trễ VLM `3,09s vs 2,5s`, và bổ sung so sánh PhoBERT Emotion trên cùng tập test `693` mẫu.
- [ ] **Đồng bộ 4 thuật toán trọng tâm** (chọn 1 chiều — cập nhật code hoặc cập nhật báo cáo):
  - [ ] Adaptive EMA (`profile.service.ts` vs mục 3.3.6.1)
  - [ ] Long-text PhoBERT (`text_emotion_classifier.py` vs mục 3.3.3.2 & Hình 3.3)
  - [ ] Adaptive Feed Ranking `w_aff` & `S_emo` (`personal-feed.helper.ts`, `emotion-feature.service.ts` vs mục 3.3.6.3)
  - [ ] Ngưỡng `EMOTIONAL_CRISIS ≥ 0.75` (`moderation_aggregator.py` vs Bảng 3.7)
- [ ] **Đồng bộ bằng chứng trong Repo:**
  - [ ] Cập nhật `tests/load/results/*.json` & `tests/load/BENCHMARK_REPORT.md` sang lượt chạy đạt 0,00% lỗi (209.234 requests) và bổ sung cấu hình tách API+Worker `content-feed-service` (Bảng 4.20) nếu có.
  - [ ] Không commit 2 file sửa dở ở `evaluation/chatbot/results/single_turn_*.json` (giữ bản commit `HEAD` khớp Bảng 4.16).
  - [ ] Bổ sung log/báo cáo cho Moderation v1.2 + OOD 1.400 bài, VLM Moderation 60 mẫu, Iso-principle 386 bài (nếu có) và đồng bộ số liệu `docs/evaluation/01_emotion_recognition.md`.
- [ ] **Sửa các chi tiết Chương 2–3 & chính tả (Mục 8 & Mục 9):** `httpx` → `Axios`, Outbox 4 dịch vụ, vai trò ES RAG ở tr.14, Bảng 3.15 (`posts`), Bảng 3.19 (Redis keys), tham số mục 3.3.7 (`6,0s`, `23` tools, `20` routes, hotline `115`), và 10 lỗi chính tả/định dạng.
