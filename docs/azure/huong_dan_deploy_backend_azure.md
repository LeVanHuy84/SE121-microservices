# Hướng dẫn triển khai backend SE121 lên Azure

Môi trường demo gồm một VM Ubuntu chạy [Docker Compose demo](../../docker-compose.demo.yml). PostgreSQL và MongoDB dùng lại các kết nối online của bản production đã kiểm thử. Redis, Kafka, RabbitMQ và Elasticsearch chạy trên VM. Caddy nhận HTTPS và chuyển tiếp API cùng WebSocket tới Gateway.

## 1. Tạo máy ảo trên Azure Portal

Mở [Azure Portal](https://portal.azure.com/), tìm **Virtual machines** và chọn **Create → Azure virtual machine**.

| Mục | Giá trị |
| --- | --- |
| Subscription | Subscription có Azure credit |
| Resource group | Tạo mới `rg-se121-demo` |
| Virtual machine name | `vm-se121-demo` |
| Region | `Central India` |
| Image | Ubuntu Server 24.04 LTS, x64 |
| Size | `Standard_D2as_v5`, 2 vCPU và 8 GiB RAM |
| Pricing | On-Demand, bỏ chọn Azure Spot |
| Authentication | SSH public key, username `azureuser` |
| OS disk | Standard SSD, 128 GiB |
| Public IP | Standard, static IPv4 |

Kiểm tra giá tại **Review + create**. Mức tham chiếu cho D2as v5 tại Central India là khoảng **26,69 USD tiền VM trong 20 ngày chạy liên tục**, cộng phí đĩa, IP và các khoản phát sinh. Nếu SKU bị ẩn hoặc không tạo được, kiểm tra quota và tình trạng cấp phát của subscription trước khi đổi vùng. Lưu khóa SSH riêng `.pem` trên máy Windows. [Tạo VM Ubuntu](https://learn.microsoft.com/en-us/azure/virtual-machines/linux/quick-create-portal?tabs=ubuntu) · [Giá theo vùng](https://whichvm.com/azure/d2as-v5)

Trong **VM → Networking**, cấu hình quy tắc inbound TCP **22** từ IP công khai của máy quản trị và **80, 443** từ Internet. Nếu đã có quy tắc SSH mở từ mọi nguồn, sửa quy tắc đó để giới hạn theo IP của bạn. Dùng cổng 80 và 443 cho Caddy. Gateway chỉ bind vào loopback của VM.

Trong **VM → Overview**, mở tài nguyên **Public IP → Configuration** và điền **DNS name label**. Lưu lại IP và hostname đầy đủ Azure hiển thị. Nếu PostgreSQL hoặc MongoDB có IP allowlist, cho phép IP công khai của VM tại nhà cung cấp. [Quy tắc mạng Azure](https://learn.microsoft.com/en-us/azure/virtual-network/manage-network-security-group) · [DNS cho public IP](https://learn.microsoft.com/en-us/azure/virtual-network/ip-services/virtual-network-public-ip-address)

## 2. Kết nối SSH và cài Docker

Trên **PowerShell Windows**, thay IP và đường dẫn khóa SSH bằng giá trị thật.

```powershell
$vm = "azureuser@YOUR_PUBLIC_IP"
$key = "$HOME\Downloads\vm-se121-demo.pem"
ssh -i $key $vm
```

Trong **SSH Ubuntu**, cài Docker Engine bằng mục **Install using the apt repository** của tài liệu Docker. Bước cài đặt có cả Buildx và Compose plugin. Sau đó chạy:

```bash
sudo docker compose version
sudo docker run --rm hello-world
install -d -m 700 ~/se121-demo
```

[Cài Docker Engine và Compose trên Ubuntu](https://docs.docker.com/engine/install/ubuntu/#install-using-the-apt-repository)

## 3. Chuyển code và cấu hình từ Windows lên VM

Mở một cửa sổ **PowerShell tại root repo** và khai báo lại `$vm`, `$key` như bước 2. Lệnh `git archive HEAD` lấy bản đã commit. Nếu sửa đổi local thuộc bản demo, commit các thay đổi dự định triển khai trước khi tạo archive. File Compose demo được gửi riêng từ workspace.

```powershell
$archive = Join-Path $env:TEMP "se121-source.tar.gz"
git archive --format=tar.gz --output="$archive" HEAD
if ($LASTEXITCODE -ne 0) { throw "git archive failed" }

scp -i $key $archive "${vm}:~/se121-demo/"
if ($LASTEXITCODE -ne 0) { throw "Source upload failed" }

ssh -i $key $vm "cd ~/se121-demo && tar -xzf se121-source.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "Source extraction failed" }

scp -i $key .\docker-compose.demo.yml "${vm}:~/se121-demo/"
if ($LASTEXITCODE -ne 0) { throw "Compose upload failed" }
```

Gửi bộ cấu hình production đang chạy qua SCP. Compose đọc file root và file riêng của từng ứng dụng, đồng thời mount cấu hình Firebase của content-feed.

```powershell
scp -i $key .\.env.production.local "${vm}:~/se121-demo/"
if ($LASTEXITCODE -ne 0) { throw "Root environment upload failed" }

$services = @(
  "api-gateway", "user-social-service", "content-feed-service",
  "search-recommendation-service", "chat-service",
  "emotion-intelligence-service", "ai-chatbot-service"
)

foreach ($service in $services) {
  scp -i $key "apps/$service/.env.production.local" "${vm}:~/se121-demo/apps/$service/"
  if ($LASTEXITCODE -ne 0) { throw "Environment upload failed for $service" }
}

scp -i $key .\apps\content-feed-service\firebase-service-account.json "${vm}:~/se121-demo/apps/content-feed-service/"
if ($LASTEXITCODE -ne 0) { throw "Firebase config upload failed" }
```

Trên VM, đặt quyền truy cập cho file cấu hình trước khi chạy:

```bash
cd ~/se121-demo
chmod 600 .env.production.local apps/*/.env.production.local
chmod 600 apps/content-feed-service/firebase-service-account.json
```

Nếu frontend demo có domain khác bản test, cập nhật `CORS_ORIGINS` trong file cấu hình của Gateway bằng origin của frontend, ví dụ `https://demo.example.com`. File cấu hình root cần có `RABBITMQ_USER` và `RABBITMQ_PASS` như bản production.

## 4. Build và chạy backend

Trong **SSH Ubuntu**:

```bash
cd ~/se121-demo
sudo docker compose --env-file .env.production.local -f docker-compose.demo.yml config --services
sudo docker compose --env-file .env.production.local -f docker-compose.demo.yml up -d --build
sudo docker compose --env-file .env.production.local -f docker-compose.demo.yml ps
curl -fsS http://127.0.0.1:4000/api/v1/ready
```

Danh sách Compose có 11 service. Nếu build thiếu RAM, thử build lần lượt:

```bash
sudo docker compose --parallel 1 --env-file .env.production.local -f docker-compose.demo.yml build
sudo docker compose --env-file .env.production.local -f docker-compose.demo.yml up -d
```

Nếu Gateway chưa sẵn sàng, xem trạng thái và log theo service:

```bash
sudo docker compose --env-file .env.production.local -f docker-compose.demo.yml logs --tail=100 api-gateway
sudo docker stats --no-stream
free -h
df -h /
```

Kiểm tra URI, TLS và IP allowlist nếu container báo lỗi kết nối DB. Nếu đổi sang database rỗng, chuẩn bị schema PostgreSQL và xác nhận DB của search/recommendation hỗ trợ pgvector. Elasticsearch trên VM khởi tạo volume riêng. Kiểm tra và nạp lại index tìm kiếm cùng tài liệu RAG theo quy trình của nhóm nếu các luồng demo cần chúng.

## 5. Mở HTTPS và nối frontend

Cài Caddy trên Ubuntu theo hướng dẫn chính thức. Dùng `sudoedit /etc/caddy/Caddyfile` và điền hostname đầy đủ Azure cấp, không kèm `https://`.

```caddyfile
YOUR_AZURE_HOSTNAME {
    reverse_proxy 127.0.0.1:4000
}
```

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
curl -fsS https://YOUR_AZURE_HOSTNAME/api/v1/ready
```

Caddy cấp chứng chỉ khi DNS và cổng công khai đã thiết lập đúng. Cùng reverse proxy xử lý cả HTTP API và kết nối WebSocket. [Cài Caddy trên Ubuntu](https://caddyserver.com/docs/install#debian-ubuntu-raspbian) · [HTTPS tự động](https://caddyserver.com/docs/automatic-https) · [Reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

Đặt base URL của API và Socket.IO trên frontend trỏ tới hostname HTTPS mới. Giữ tiền tố `/api/v1` ở vị trí frontend hiện dùng. Nếu cần đồng bộ tài khoản mới qua Clerk, cập nhật địa chỉ webhook sang backend Azure. Mở frontend từ mạng ở Việt Nam và thử đăng nhập, đọc feed, đăng bài, tìm kiếm, chat và chatbot.

## 6. Theo dõi trong thời gian demo

- Kiểm tra trạng thái container và mức RAM khi idle qua đêm và khi chạy các luồng demo. Tổng giới hạn container là **6,5 GiB**. Nếu VM thiếu RAM hoặc thường xuyên nghẽn CPU, cân nhắc nâng lên `Standard_D4as_v5` trước khi chia sẻ link.
- Xem chi phí thực tế sau ngày đầu trong **Cost Management** hoặc **Education Hub**. Nếu cần demo 24/7, giữ VM chạy trong thời gian công bố link. Nếu dùng theo lịch hẹn, có thể dừng tại Portal và xác nhận trạng thái **Stopped (Deallocated)** để dừng phí compute. Đĩa và IP có thể vẫn tính phí. [Theo dõi Azure for Students](https://learn.microsoft.com/en-us/azure/education-hub/navigate-costs) · [Trạng thái VM và tính phí](https://learn.microsoft.com/en-us/azure/virtual-machines/states-billing)
