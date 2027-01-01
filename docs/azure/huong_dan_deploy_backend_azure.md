# Hướng dẫn triển khai backend SE121 lên Azure

Môi trường chạy gồm một VM Ubuntu chạy [Docker Compose production](../../docker-compose.prod.yml). PostgreSQL (`pgvector`), MongoDB (replica set `rs0`), Redis, Kafka, RabbitMQ, Elasticsearch và bộ monitoring (Jaeger, Prometheus, Alertmanager, Grafana, Loki, Promtail) đều chạy ngay trên VM. Caddy nhận HTTPS và chuyển tiếp API cùng WebSocket tới Gateway.

## 1. Tạo máy ảo trên Azure Portal

### 1.1. Mở form và điền tab Basics

1. Đăng nhập [Azure Portal](https://portal.azure.com/) bằng tài khoản có credit. Tìm **Subscriptions** và kiểm tra tên subscription cần dùng.
2. Dùng ô tìm kiếm trên cùng, gõ **Virtual machines**, chọn mục trong nhóm **Services**, rồi bấm **Create → Azure virtual machine**.
3. Tại **Basics → Project details**, chọn đúng **Subscription**. Ở **Resource group**, bấm **Create new**, nhập `rg-se121-demo` rồi bấm **OK**.
4. Tại **Instance details**, điền tên VM và chọn region. Trong **Size**, bấm **See all sizes**, tìm `D4as_v5`, chọn dòng 4 vCPU và 16 GiB rồi bấm **Select**.

| Mục | Giá trị |
| --- | --- |
| Subscription | Subscription có Azure credit |
| Resource group | Tạo mới `rg-se121-demo` |
| Virtual machine name | `vm-se121-demo` |
| Region | `Central India` |
| Availability options | No infrastructure redundancy required, nếu có |
| Image | Canonical Ubuntu Server 24.04 LTS, x64 Gen2 |
| Size | `Standard_D4as_v5`, 4 vCPU và 16 GiB RAM |
| Pricing | On-Demand, bỏ chọn Azure Spot |

5. Trong **Administrator account**, chọn **SSH public key**, nhập username `azureuser`, chọn **Generate new key pair** và đặt tên khóa `vm-se121-demo-key`. Nếu đã có SSH key, chọn **Use existing public key** và dùng nội dung file `.pub`.
6. Trong **Inbound port rules**, chọn **Public inbound ports → None**. Sau khi tạo VM, thêm quy tắc SSH theo IP riêng của bạn và quy tắc web theo bảng ở mục 1.5. [Tạo VM Ubuntu](https://learn.microsoft.com/en-us/azure/virtual-machines/linux/quick-create-portal?tabs=ubuntu)

### 1.2. Chọn đĩa và mạng

1. Mở tab **Disks**. Ở **OS disk type**, chọn **Standard SSD**. Ở **OS disk size**, chọn **64 GiB** nếu Portal cho chọn ngay. Đĩa này dùng chung cho Ubuntu, image Docker, model AI và các volume demo. (Nếu chọn 64 GiB thì nhớ xóa file `se121-images.tar` sau khi nạp image ở mục 4 để giữ đĩa thoáng.)
2. Mở tab **Networking**. Trong **Virtual network**, chọn VNet mới mà Portal đề xuất hoặc bấm **Create new** và đặt tên `vnet-se121-demo`. Dùng subnet mặc định của VNet mới.
3. Tại **Public IP**, chọn IP mới mà Portal đề xuất hoặc bấm **Create new**, đặt tên `pip-se121-demo`, chọn **Standard**, **IPv4** và **Static** nếu các trường được hiển thị. IP này phải gắn với card mạng của VM để SSH từ Windows và mở web qua Caddy.
4. Tại **NIC network security group**, chọn **Advanced**. Trong **Configure network security group**, bấm **Create new**, nhập `nsg-se121-demo` rồi bấm **OK**. Giữ **Public inbound ports** ở **None** nếu trường này xuất hiện. Trong **Load balancing**, chọn **None**. [Tạo VM và NSG trên Portal](https://learn.microsoft.com/en-us/azure/virtual-network/quickstart-create-virtual-network)

### 1.3. Tạo VM và lấy IP

1. Mở **Management** và kiểm tra **Auto-shutdown**. Để tắt nếu link demo cần chạy cả ngày.
2. Chọn **Review + create**. Kiểm tra region, SKU, disk và public IP. Mức tham chiếu Linux On-Demand cho `D4as_v5` tại Central India là khoảng **0,111 USD/giờ** (**~53,28 USD tiền VM trong 20 ngày chạy liên tục**, hoặc **~81,03 USD cho 730 giờ/tháng**), cộng đĩa 64 GiB, IP và các khoản phát sinh. Với ngân sách còn khoảng **86,5 USD**, nên theo dõi sát **Cost Management** nếu chạy 24/7 dài ngày. Nếu Portal báo lỗi quota hoặc availability, đọc lý do trước khi đổi vùng. [Giá máy ảo Azure](https://azure.microsoft.com/en-us/pricing/details/virtual-machines/linux/)
3. Kiểm tra tên `nsg-se121-demo` trong phần tổng kết **Networking** hoặc trong ô cấu hình NSG ở tab **Networking**, rồi bấm **Create**. Nếu Azure tạo khóa cho bạn, bấm **Download private key and create resource**. Ghi lại đường dẫn file `.pem` trên Windows.
4. Chờ **Your deployment is complete**, bấm **Go to resource**. Trong **Overview**, kiểm tra VM ở trạng thái **Running** rồi sao chép **Public IP address**:
5. Nếu **Public IP address** trống, vào **VM → Networking → Network settings**, mở **Network interface → IP configurations → ipconfig1**. Ở phần **Public IP address**, chọn **Associate** và chọn hoặc tạo IP Standard tĩnh rồi lưu. [Gắn public IP vào card mạng VM](https://learn.microsoft.com/en-us/azure/virtual-network/associate-public-ip-address-vm)

### 1.4. Đặt hostname cho HTTPS

1. Tại **VM → Overview**, bấm vào địa chỉ **Public IP** để mở tài nguyên IP.
2. Vào **Settings → Configuration**, điền **DNS name label**, ví dụ `sentimeta-server`, rồi bấm **Save**. Nếu tên đã được dùng, chọn tên khác.
3. Quay lại **Overview** của tài nguyên IP, sao chép **DNS name** đầy đủ Azure hiển thị. Dùng chính chuỗi đó trong Caddyfile ở mục 5.
4. Trong PowerShell, chạy `Resolve-DnsName YOUR_AZURE_HOSTNAME -Type A`. Bản ghi trả về phải trỏ tới IP tĩnh của VM. [DNS cho public IP](https://learn.microsoft.com/en-us/azure/virtual-network/ip-services/virtual-network-public-ip-address)
```
Resolve-DnsName sentimeta-server.centralindia.cloudapp.azure.com -Type A
```

### 1.5. Mở cổng inbound trong NSG

1. Vào **VM → Networking → Network settings**. Bấm tên **Network security group** gắn với NIC. Trong NSG, mở **Settings → Inbound security rules → Add**.
2. Thêm ba quy tắc theo bảng. Với mỗi quy tắc, đặt **Source port ranges** là `*`, **Destination** là **Any**, **Protocol** là **TCP**, **Action** là **Allow**. Chọn **Service → Custom** nếu cần nhập port thủ công.

| Name | Priority | Source | Destination port ranges |
| --- | ---: | --- | ---: |
| `allow-ssh-my-ip` | 1000 | **My IP address**, hoặc **IP Addresses** và nhập IP công khai hiện tại dạng `<IP>/32` | 22 |
| `allow-http` | 1010 | **Any** | 80 |
| `allow-https` | 1020 | **Any** | 443 |

3. Bấm **Add** cho từng quy tắc. Nếu priority bị trùng, chọn số còn trống và kiểm tra thứ tự so với các quy tắc chặn. Nếu đã có quy tắc SSH rộng từ **Any**, chỉnh quy tắc đó về IP của bạn.
4. Giữ cổng Gateway `4000` và các cổng Redis, Kafka, RabbitMQ, Elasticsearch trong Docker hoặc trên loopback theo Compose. Caddy sẽ nhận kết nối công khai ở cổng 80 và 443. Kiểm tra hai cổng web sau khi cài Caddy vì lúc này VM chưa có tiến trình nghe ở đó. [Tạo và sửa quy tắc NSG](https://learn.microsoft.com/en-us/azure/virtual-network/manage-network-security-group)

### 1.6. Kiểm tra inbound và outbound trước khi cài Docker

**Inbound từ Windows.** Trong PowerShell, chạy `Test-NetConnection YOUR_PUBLIC_IP -Port 22`. Kết quả cần là `TcpTestSucceeded : True`. Nếu timeout, kiểm tra VM đang **Running**, IP của VM và IP nguồn trong quy tắc SSH. Nếu SSH trả về `Permission denied (publickey)`, kiểm tra username và khóa riêng theo mục 2.

**Outbound từ Ubuntu.** Sau khi SSH theo mục 2, chạy các lệnh dưới đây trước khi cài Docker. Tên miền phải phân giải và lệnh cập nhật package phải tải được danh sách gói.

```bash
getent ahostsv4 download.docker.com
sudo apt-get update
```

Trong cấu hình một VM với public IP gắn trực tiếp, IP đó cung cấp kết nối Internet outbound. Giữ quy tắc outbound Internet mặc định của NSG. Nếu không ra được Internet, kiểm tra public IP đã gắn vào NIC và có quy tắc outbound hoặc route tùy chỉnh đang chặn hay không. Nếu nhà cung cấp PostgreSQL hoặc MongoDB yêu cầu IP allowlist, thêm public IPv4 tĩnh của VM tại nhà cung cấp. Kết nối đến database là outbound từ VM. [Kết nối Internet của Azure VM](https://learn.microsoft.com/en-us/azure/virtual-network/network-overview)

## 2. Kết nối SSH và cài Docker

Trên **PowerShell Windows**, thay IP và đường dẫn khóa SSH bằng giá trị thật.

```powershell
$vm = "azureuser@104.211.92.90"
$key = "D:\Downloads\vm-se121-demo-key.pem"
ssh -i $key $vm
```

Trong **SSH Ubuntu**, cài Docker Engine bằng mục **Install using the apt repository** của tài liệu Docker. Bước cài đặt có cả Buildx và Compose plugin. Sau đó chạy:

```bash
sudo docker compose version
sudo docker run --rm hello-world
install -d -m 700 ~/se121-demo
```

[Cài Docker Engine và Compose trên Ubuntu](https://docs.docker.com/engine/install/ubuntu/#install-using-the-apt-repository)

## 3. Build image trên Windows và chuyển lên VM

### 3.1. Build và đóng gói image

Mở Docker Desktop ở chế độ **Linux containers**, rồi mở **PowerShell tại root repo**. Docker build lấy code hiện có trong workspace theo Dockerfile và `.dockerignore`. Kiểm tra các thay đổi local trước khi build. Bộ image chạy trên Azure x64 cần platform `linux/amd64`. Nếu đã build sẵn 7 image `se121/<service>:latest` đúng `linux/amd64`, có thể bỏ qua dòng `build` và chỉ chạy bước kiểm tra + `docker image save`.

```powershell
$services = @(
  "api-gateway", "user-social-service", "content-feed-service",
  "search-recommendation-service", "chat-service",
  "emotion-intelligence-service", "ai-chatbot-service"
)

$env:DOCKER_DEFAULT_PLATFORM = "linux/amd64"
docker compose --env-file .env.production.local -f docker-compose.prod.yml build $services
if ($LASTEXITCODE -ne 0) { throw "Image build failed" }

$images = $services | ForEach-Object { "se121/${_}:latest" }
$platforms = docker image inspect --format '{{.Os}}/{{.Architecture}}' $images
if ($LASTEXITCODE -ne 0 -or ($platforms | Where-Object { $_ -ne "linux/amd64" })) {
  throw "Expected all app images to be linux/amd64"
}

$archive = Join-Path $env:TEMP "se121-images.tar"
docker image save -o $archive $images
if ($LASTEXITCODE -ne 0) { throw "Image archive failed" }
```

VM tự tải các image hạ tầng (PostgreSQL, MongoDB, Kafka, Redis, RabbitMQ, Elasticsearch) và monitoring (Jaeger, Prometheus, Alertmanager, Grafana, Loki, Promtail) khi khởi động. Các service `content-feed-worker`, `content-feed-migrate` và `elasticsearch-seed` dùng chung image đã đóng gói.

### 3.2. Gửi image và cấu hình bằng Termius SFTP

Nếu Termius đã SSH được, mở **SFTP** trong Termius và chọn host Azure đã lưu. Cách này dùng cấu hình xác thực của host trong Termius, kể cả khi Windows OpenSSH báo `UNPROTECTED PRIVATE KEY FILE` cho file `.pem`. [Termius cho Windows](https://www.termius.com/free-ssh-client-for-windows)

Kiểm tra archive trên PowerShell. Nếu file chưa có, hoàn tất bước 3.1 trước.

```powershell
Get-Item -LiteralPath (Join-Path $env:TEMP "se121-images.tar")
```

Trong terminal Ubuntu của Termius, chuẩn bị thư mục đích:

```bash
install -d -m 700 ~/se121-demo
cd ~/se121-demo
mkdir -p apps/{api-gateway,user-social-service,content-feed-service,search-recommendation-service,chat-service,emotion-intelligence-service,ai-chatbot-service}
```

Trong tab SFTP, mở thư mục remote `/home/azureuser/se121-demo` và chuyển các file theo bảng. Bật hiển thị file ẩn nếu chưa thấy file bắt đầu bằng dấu chấm.

| File trên Windows | Thư mục đích trong `/home/azureuser/se121-demo` |
| --- | --- |
| `se121-images.tar` từ thư mục tạm của Windows | Root |
| `docker-compose.prod.yml` và `.env.production.local` từ root repo | Root |
| Thư mục `infrastructure/` từ root repo | `infrastructure/` |
| `apps/<service>/.env.production.local` của từng app | `apps/<service>/` tương ứng |
| `apps/content-feed-service/firebase-service-account.json` | `apps/content-feed-service/` |

Chờ upload xong rồi chuyển tới mục 3.4.

### 3.3. Gửi bằng SCP nếu dùng Windows OpenSSH

Trong cùng PowerShell, khai báo `$vm` và `$key` như bước 2. Tạo trước các thư mục mà Compose dùng để đọc cấu hình từng app.

```powershell
$remoteAppDirs = ($services | ForEach-Object { "apps/$_" }) -join " "
ssh -i $key $vm "cd ~/se121-demo && mkdir -p $remoteAppDirs"
if ($LASTEXITCODE -ne 0) { throw "Remote directory setup failed" }

scp -i $key $archive "${vm}:~/se121-demo/"
if ($LASTEXITCODE -ne 0) { throw "Image archive upload failed" }

scp -i $key .\docker-compose.prod.yml "${vm}:~/se121-demo/"
if ($LASTEXITCODE -ne 0) { throw "Compose upload failed" }

scp -r -i $key .\infrastructure "${vm}:~/se121-demo/"
if ($LASTEXITCODE -ne 0) { throw "Infrastructure config upload failed" }
```

Gửi bộ cấu hình production đang chạy qua SCP. Compose đọc file root và file riêng của từng ứng dụng, đồng thời mount cấu hình Firebase của content-feed.

```powershell
scp -i $key .\.env.production.local "${vm}:~/se121-demo/"
if ($LASTEXITCODE -ne 0) { throw "Root environment upload failed" }

foreach ($service in $services) {
  scp -i $key "apps/$service/.env.production.local" "${vm}:~/se121-demo/apps/$service/"
  if ($LASTEXITCODE -ne 0) { throw "Environment upload failed for $service" }
}

scp -i $key .\apps\content-feed-service\firebase-service-account.json "${vm}:~/se121-demo/apps/content-feed-service/"
if ($LASTEXITCODE -ne 0) { throw "Firebase config upload failed" }
```

### 3.4. Đặt quyền cho file cấu hình trên VM

```bash
cd ~/se121-demo
chmod 600 .env.production.local apps/*/.env.production.local
chmod 600 apps/content-feed-service/firebase-service-account.json
```

Nếu frontend demo có domain khác bản test, cập nhật `CORS_ORIGINS` trong file cấu hình của Gateway bằng origin của frontend, ví dụ `https://demo.example.com`. File cấu hình root `.env.production.local` cần có đủ `RABBITMQ_USER`, `RABBITMQ_PASS`, `POSTGRES_PASSWORD` và `GRAFANA_ADMIN_PASSWORD`.

## 4. Nạp image và chạy backend

Trong **Termius hoặc phiên SSH Ubuntu**, nạp bộ image vừa chuyển rồi khởi động Compose.

```bash
cd ~/se121-demo
sudo docker image load -i se121-images.tar
sudo docker compose --env-file .env.production.local -f docker-compose.prod.yml config --services
sudo docker compose --env-file .env.production.local -f docker-compose.prod.yml up -d --no-build --pull missing
sudo docker compose --env-file .env.production.local -f docker-compose.prod.yml ps -a
curl -fsS http://127.0.0.1:4000/api/v1/ready
```

Sau khi stack chạy ổn, xóa file `se121-images.tar` trên VM để lấy lại dung lượng. Khi cập nhật bản mới, build và gửi lại archive, chạy `docker image load` rồi chạy lại lệnh `up`.

Nếu đường upload quá chậm, phương án dự phòng là chuyển cả mã nguồn đúng phiên bản lên VM, giải nén tại `~/se121-demo` để có các build context, rồi chạy `sudo docker compose --parallel 1 --env-file .env.production.local -f docker-compose.prod.yml up -d --build`.

Nếu Gateway chưa sẵn sàng, xem trạng thái và log theo service:

```bash
sudo docker compose --env-file .env.production.local -f docker-compose.prod.yml logs --tail=100 api-gateway
sudo docker stats --no-stream
free -h
df -h /
```

Compose tự khởi tạo database và chạy migration khi khởi động: `postgres-init` tạo các database và bật extension `pgvector`, `mongodb-init` khởi tạo replica set `rs0`, image user-social chạy Drizzle, search/recommendation chạy TypeORM, và job `content-feed-migrate` tạo hoặc nâng cấp schema trước khi `content-feed-service` và `content-feed-worker` khởi động. Job `elasticsearch-seed` đợi schema sẵn sàng rồi đồng bộ user, nhóm và bài viết từ PostgreSQL sang Elasticsearch.

`docker-compose.prod.yml` tự ghi đè các biến kết nối DB (`DATABASE_URL`, `POSTGRES_URL`, `MONGODB_URI`, `MONGO_URL`) trỏ tới container `postgres` và `mongodb` nội bộ trên VM. Chỉ chạy các lệnh seed dữ liệu demo hoặc nạp tài liệu RAG khi môi trường thực sự cần bộ dữ liệu đó.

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

## 6. Seed dữ liệu demo

Dùng `docker-compose.prod.yml` để deploy theo hướng dẫn này. PostgreSQL, MongoDB, Redis và Elasticsearch đều chạy trong Docker trên VM và đã mở sẵn trên `127.0.0.1` (`5432`, `27017`, `6379`, `9200`).

Nếu database trong volume chưa có dữ liệu, thực hiện các bước dưới đây. Khi chạy lại Compose sau đó, job `elasticsearch-seed` sẽ đồng bộ dữ liệu PostgreSQL vào các index trống trên VM.

### 6.1. Cập nhật profile, quan hệ bạn bè và tạo nhóm từ Windows

Sau khi HTTPS và `/api/v1/ready` hoạt động, chạy từ root repo trên Windows. Dùng cấu hình Clerk của cùng instance với Gateway Azure và đúng CSV đã dùng để tạo tài khoản. Ví dụ này dùng 40 tài khoản đã tạo. Script cập nhật profile có thể tạo bản ghi user trong app nếu thiếu.

```powershell
$env:API_BASE_URL = 'https://YOUR_AZURE_HOSTNAME/api/v1'
node seed-data/clerk/update-profiles.js --limit=40 --seed=123
node seed-data/clerk/simulate-social.js --limit=40 --rounds=2 --seed=123
node seed-data/seeds/group/simulate-group.js --limit=40 --rounds=2 --seed=123
```

Chạy các bước còn thiếu của database demo. API phát sự kiện Kafka để search/recommendation cập nhật graph và tạo embedding cho profile và nhóm. Mã nguồn seed, CSV và khóa Clerk dùng bởi các lệnh này có thể để trên Windows.

### 6.2. Nạp bài viết, feed, emotion và nhạc từ Azure VM

Chỉ thực hiện bước này nếu cần tạo bộ dữ liệu feed mẫu. Ngoài bộ file deploy ở mục 3, chuyển mã nguồn đúng phiên bản vào `~/se121-demo`, giữ nguyên cấu hình Azure đang dùng. Kiểm tra các file dưới đây có trong thư mục đó. Dùng bản `generated-users.json` của tài khoản Clerk demo hiện tại và chép JSON đã kiểm duyệt cùng mã nguồn.

| File dữ liệu | Đường dẫn tính từ `~/se121-demo` |
| --- | --- |
| Clerk ID và email | `seed-data/data/generated-users.json` |
| Dataset feed đã kiểm duyệt | `seed-data/data/prod-feed-moderated.json` |
| Catalog nhạc mẫu | `seed-data/data/music-feature.json` |

Trong file env khi chạy script seed trên host (Ubuntu), trỏ `POSTGRES_URL`/`DATABASE_URL` về `127.0.0.1:5432`, `MONGODB_URI` về `127.0.0.1:27017`, `REDIS_HOST=127.0.0.1`, `REDIS_PORT=6379`, và `ES_NODE=http://127.0.0.1:9200`. Compose vẫn tự ghi đè địa chỉ Docker nội bộ cho app trong container.

Trên Ubuntu, dùng Node.js 20 và npm:

```bash
cd ~/se121-demo
sudo docker compose --env-file .env.production.local \
  -f docker-compose.prod.yml \
  up -d --wait postgres mongodb redis elasticsearch
npm ci
npm run seed:prod:feed
```

`seed:prod:feed` tạo thêm quan hệ bạn bè mẫu, lưu kết quả moderation và chỉ đưa bài còn hiển thị vào feed, trending và Elasticsearch. Nếu có `music-feature.json`, lệnh thay toàn bộ catalog hiện tại bằng catalog mẫu. Chỉ chạy trên database dành cho demo.

Khi cần tạo lại dataset, chạy lệnh dưới đây trên Windows với môi trường Python của AI service và model moderation ONNX đã tải. Lệnh chọn 200 mẫu cho mỗi nhãn cảm xúc, kiểm duyệt nội dung bằng PhoBERT và ghi JSON để chuyển lên VM.

```powershell
.\apps\ai-chatbot-service\.venv\Scripts\python.exe seed-data/seeds/prepare-prod-feed-moderation.py --per-label 200
```

## 7. Theo dõi trong thời gian demo

- Kiểm tra trạng thái container, mức RAM và dung lượng đĩa (`df -h /`) khi idle qua đêm và khi chạy các luồng demo. Tổng giới hạn bộ nhớ các container chạy nền của `docker-compose.prod.yml` là khoảng **12,6 GiB** (vừa trên VM **16 GiB RAM**); vì đĩa OS là **64 GiB** và stack prod có thêm volume DB + monitoring, nhớ xóa `se121-images.tar` sau khi `docker image load` và dọn image cũ nếu cập nhật nhiều lần.
- Xem chi phí thực tế sau ngày đầu trong **Cost Management** hoặc **Education Hub**. Nếu cần demo 24/7, giữ VM chạy trong thời gian công bố link. Nếu dùng theo lịch hẹn, có thể dừng tại Portal và xác nhận trạng thái **Stopped (Deallocated)** để dừng phí compute. Đĩa và IP có thể vẫn tính phí. [Theo dõi Azure for Students](https://learn.microsoft.com/en-us/azure/education-hub/navigate-costs) · [Trạng thái VM và tính phí](https://learn.microsoft.com/en-us/azure/virtual-machines/states-billing)

## 8. Seed `seed:prod:feed` từ Windows qua SSH tunnel (khỏi up source lên VM)

Cách này giúp chạy `npm run seed:prod:feed` ngay trên Windows (dùng `node_modules` và `seed-data/` có sẵn trên máy) mà **không cần upload source code hay cài Node.js lên VM**, tiết kiệm dung lượng cho đĩa OS 64 GiB.

### 8.1. Mở SSH tunnel tới 4 cổng nội bộ của VM

Đảm bảo các container `postgres`, `mongodb`, `redis`, `elasticsearch` trên VM đang chạy (và đã lắng nghe trên `127.0.0.1` theo `docker-compose.prod.yml`). Trên **PowerShell Windows #1**, mở tunnel và **giữ cửa sổ này mở** trong lúc seed:

```powershell
$vm = "azureuser@104.211.92.90"
$key = "D:\Downloads\vm-se121-demo-key.pem"

ssh -i $key -N `
  -L 5432:127.0.0.1:5432 `
  -L 27017:127.0.0.1:27017 `
  -L 6379:127.0.0.1:6379 `
  -L 9200:127.0.0.1:9200 `
  $vm
```

*(Nếu Windows báo cổng `5432`/`27017`/`6379`/`9200` đang bận do Docker Desktop local, tắt stack local trước hoặc tạm map sang cổng khác rồi đổi cổng tương ứng trong file env local.)*

### 8.2. Chạy seed từ PowerShell Windows #2

1. Trong các file env local dùng khi chạy script seed, đảm bảo kết nối trỏ về `127.0.0.1`:
   - `POSTGRES_URL` / `DATABASE_URL` → `postgresql://<USER>:<PASS>@127.0.0.1:5432/<DB_NAME>`
   - `MONGODB_URI` → `mongodb://127.0.0.1:27017/<DB_NAME>?directConnection=true`
   - `REDIS_HOST=127.0.0.1` và `REDIS_PORT=6379`
   - `ES_NODE=http://127.0.0.1:9200`
2. Tại **root repo trên Windows**, chạy:

```powershell
npm run seed:prod:feed
```

3. Sau khi seed xong, nhấn `Ctrl + C` ở cửa sổ SSH tunnel (#1) để đóng các cổng forward.
4. *(Lưu ý:)* `seed:prod:feed` chạy trên DB đang forward; chỉ thực hiện trên database dành cho demo/khởi tạo mới vì nếu có `music-feature.json`, lệnh sẽ thay toàn bộ catalog nhạc hiện tại.
