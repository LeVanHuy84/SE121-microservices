# Đánh giá & Kiểm định Kiểm duyệt Đa phương thức (Image Moderation)

Thư mục này phục vụ kiểm thử và đánh giá luồng kiểm duyệt nội dung đa phương thức (`VLMAnalyzer.analyze_post` + `map_vlm_moderation`) trong `apps/ai-chatbot-service`.

## Cấu trúc dự kiến
- `probe_vlm_moderation.py`: Script CLI gọi trực tiếp VLM từ `ai-chatbot-service` với `--text` và `--image` (đường dẫn local hoặc URL) để kiểm tra JSON trả về hoặc xem chính xác lỗi HTTP 400 / safety filter của API provider.
- `data/`: Lưu tập mẫu kiểm thử (~60–80 mẫu ảnh + caption tiếng Việt).
- `results/`: Lưu kết quả chạy benchmark và báo cáo chỉ số.

## Cách chạy `probe_vlm_moderation.py`

Chạy từ thư mục gốc repo bằng Python venv của `ai-chatbot-service` (hoặc `evaluation/.venv`):

```powershell
# Truyền ảnh từ URL
apps\ai-chatbot-service\.venv\Scripts\python.exe evaluation\image-moderation\probe_vlm_moderation.py --text "Đẹp quá mọi người ơi" --image "https://example.com/test.jpg"

# Truyền ảnh từ file local + kiểm tra luôn luồng fallback của AnalysisFlowService
apps\ai-chatbot-service\.venv\Scripts\python.exe evaluation\image-moderation\probe_vlm_moderation.py --text "test" --image "evaluation\image-experiment\data\images\image_82.jpg" --full-flow
```
