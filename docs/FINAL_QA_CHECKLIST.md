# BÁO CÁO KIỂM ĐỊNH TỔNG THỂ & KIỂM TOÁN PRODUCTION (FINAL UAT & PRODUCTION AUDIT)

- **Dự án:** DemoPick — PickleBallWeb (SOA Spring Boot `3.3.4` / Java `21` + `demopick-client` + `demopick-admin` + TiDB Cloud Serverless)
- **Thời điểm kiểm định:** `2026-12-15 23:00 – 23:15` (Múi giờ `Asia/Ho_Chi_Minh`, `UTC+7`)
- **Chế độ thực thi:** `100% READ-ONLY & NON-DESTRUCTIVE AUDIT` (Không sửa mã nguồn, không sửa `.env`, không migrate/seed đè DB, không `git commit/push`; toàn bộ phiên `Hold` thử nghiệm và script tạm đã được dọn sạch).

---

## PHẦN 1. THÔNG TIN MÔI TRƯỜNG, ĐỐI CHIẾU URL & ĐO ĐẠC COLD-START THỰC TẾ

### 1.1. Kết quả Tự động Dò Link & Đối chiếu Source of Truth (Live Vercel Bundle vs Repo)

| Thành phần / Nguồn cấu hình | URL ghi nhận thực tế | Trạng thái HTTP Live | Đánh giá độ khớp với Production |
| :--- | :--- | :---: | :--- |
| **Client Live Bundle** (`https://pickleball-manhtien.vercel.app/assets/index-Dz0p_aTo.js`, `1,420,150 bytes`) | `https://pickleballweb.onrender.com/api/v1` | **`HTTP 200 OK`** | **SOURCE OF TRUTH** (Đang phục vụ khách hàng) |
| **Admin Live Bundle** (`https://pickleball-admin-pi.vercel.app/assets/index-DXTlMIoQ.js`, `1,607,449 bytes`) | `https://pickleballweb.onrender.com/api/v1` | **`HTTP 200 OK`** | **SOURCE OF TRUTH** (Khớp 100% với Client) |
| `PickleBall-SpringBoot/src/main/resources/application.properties:36` (`momo.ipn-url`) | `https://pickleballweb.onrender.com/api/v1/webhooks/payment/momo` | `HTTP 204` (POST) | **Khớp** domain Render thật |
| `PickleBall-SpringBoot/src/main/resources/application.properties:27` (`cors.allowed-origins`) | Thiếu `https://pickleball-admin-pi.vercel.app` (chỉ ghi `demopick-admin.vercel.app`) | Dead Config | **LỆCH** *(biến này không được Java đọc; `SecurityConfig.java:96` hardcode riêng)* |
| `PickleBall-SpringBoot/.../MoMoPaymentService.java:42` (fallback `@Value` của `momo.ipn-url`) | `https://pickleball-spring-boot.onrender.com/api/v1/webhooks/payment/momo` | Không tồn tại | **LỆCH DOMAIN RENDER** |
| `render.yaml:3, 29, 41` (IaC Render) | Service `demopick-api` -> `https://demopick-api.onrender.com/api/v1/webhooks/payment/momo`; thiếu `pickleball-admin-pi.vercel.app` & `BREVO_API_KEY` | **`HTTP 404 Not Found`** | **LỆCH NGHIÊM TRỌNG** (`demopick-api.onrender.com` không tồn tại) |
| `DEPLOYMENT_GUIDE.md:11-16, 78, 83-84, 159-161` | `demopick-api.onrender.com`, `demopick-client.vercel.app`, `demopick-admin.vercel.app` | `404` trên API | **LỆCH TÀI LIỆU** so với 3 domain thật đang chạy |
| `demopick-client/.env.example:1` & `demopick-admin/.env.example:1` | `VITE_API_BASE_URL=http://localhost:8080/api/v1` | Local Dev | Hợp lệ cho local, nhưng `demopick-client/.env.example` thiếu `VITE_GOOGLE_CLIENT_ID` |
| `demopick-client/src/lib/api.ts:4` & `demopick-admin/src/lib/api.ts:3` | `import.meta.env.VITE_API_BASE_URL \|\| '/api/v1'` | Đã inject env lúc build | Hợp lệ khi Vercel có `VITE_API_BASE_URL` |
| `test_qa_suite.py:1-260` | **Không có bất kỳ URL Backend nào** (`0` HTTP client) | Không gọi mạng | **LỆCH** (Script chỉ in console giả lập) |

### 1.2. Đo đạc Thời gian Phản hồi & Cold-Start Thực tế
- **Đánh thức Container Render + kết nối TLS TiDB Cloud (`GET /api/v1/courts` lần đầu):** `5.18 giây` (`HTTP 200 OK`, trả đủ JSON 8 sân).
- **Đăng nhập xác thực BCrypt + truy vấn TiDB lần đầu (`POST /api/v1/auth/login`):** `4.51 giây` (`admin`), `1.88 giây` (`staff`).
- **Tải danh mục đầy đủ 42 sản phẩm + 48 biến thể (`GET /api/v1/products?size=100`):** `3.41 giây`.
- **Độ trễ trung bình khi Container & HikariCP Pool đã ấm:** `211 ms – 1,690 ms` *(lưu ý: nhiều request vượt ngưỡng `1,500 ms` — gây kích hoạt nhầm lỗi timeout `1.5s` ở `booking.service.ts`!)*.
- **Lưu ý Cold-Start ngủ đông sâu (>15 phút không truy cập):** Trên gói Render Free Tier, quá trình khởi chạy JVM + Hibernate `ddl-auto=update` + `DataInitializer` bắn >64 câu truy vấn sang TiDB Cloud mất trung bình **45 – 90 giây**.

---

## PHẦN 2. KẾT QUẢ KIỂM ĐỊNH CHI TIẾT PASS / FAIL THEO 7 NHÓM NGHIỆP VỤ

### Nhóm 1: Hạ tầng Cloud, Dữ liệu theo thời gian, Múi giờ & Biến môi trường

| Hạng mục kiểm tra | Kết quả | Bằng chứng thực tế (Live API / Bundle / Code) |
| :--- | :---: | :--- |
| **1.1. Dữ liệu `TimeSlot` hôm nay & 7 ngày tới (`15/12` – `22/12/2026`)** | **WARN / FAIL (`P0-03`)** | Live API `GET /api/v1/courts/availability?date=...` hiện trả đủ **`136` slot/ngày** (`8 sân × 17 ca 05:00–22:00`) từ `2026-12-15` đến `2026-12-22`, và **`0` slot** cho ngày `2026-12-23`. **Lý do còn lịch:** Container Render Free ngủ đông rồi thức dậy đã kích hoạt lại `CommandLineRunner` (`DataInitializer.java:234-268`) tự bù lịch `today..today+7`. **Lỗ hổng:** Không có `@Scheduled` cron hàng ngày và không có sinh lịch on-demand — nếu giữ server thức 24/7 (như hướng dẫn UptimeRobot tại `DEPLOYMENT_GUIDE.md:170`), sau 8 ngày lịch đặt sân sẽ **trống `0` slot**! |
| **1.2. Múi giờ (`Asia/Ho_Chi_Minh` / `UTC+7`)** | **PASS (kèm lưu ý `P1-04`)** | Đã ép `Asia/Ho_Chi_Minh` đồng bộ tại 3 tầng: `Dockerfile:28-30` (`/etc/localtime`), `PickleBallApplication.java:18-25` (`TimeZone.setDefault` ngay đầu `main()`) và JDBC `serverTimezone=Asia/Ho_Chi_Minh` (`application.properties:6`). Lúc `23:03` ngày `15/12/2026` (tức `16:03 UTC`), API đánh dấu chính xác `136/136` ca ngày `15/12` là `isCutoff = true` (không bị lệch 7 tiếng về `16:03`). Tuy nhiên hạn Voucher `endDate` là kiểu `String` chưa được đối chiếu thời gian thực (`P1-04`). |
| **1.3. Kết nối Spring Boot ↔ TiDB Cloud (SSL & HikariCP)** | **WARN (`P1-12`)** | Kết nối TLS (`sslMode=PREFERRED`) trên cổng `4000` đang hoạt động. Tuy nhiên `application.properties:17-20` thiếu `max-lifetime`, `keepalive-time`, `idle-timeout` (mặc định HikariCP giữ 30 phút > ngưỡng ~5 phút cắt TCP nhàn rỗi của TiDB Serverless -> nguy cơ `Communications link failure` ở kết nối thứ 2..5) và còn lộ mật khẩu plaintext ở dòng `8, 47`. |
| **1.4. Lưu trữ Ảnh / Tệp & Rủi ro Mất dữ liệu trên RAM/Disk tạm** | **FAIL (`P1-09`, `P1-10`)** | • **Ảnh tĩnh (26 ảnh sân & sản phẩm):** Lưu trong Git `public/images/*` và serve trực tiếp từ Vercel CDN -> **PASS (`26/26` ảnh đạt `HTTP 200`, không mất khi Render ngủ)**.<br>• **Upload ảnh Đánh giá (`Orders.tsx:849-856` -> `Review.java:46-47`):** Mã hóa Base64 nhét thẳng vào cột MySQL `TEXT` (tối đa `65,535 bytes` ~ ảnh > 48KB sẽ nổ lỗi `Data too long`).<br>• **Dữ liệu sống lưu trên RAM Render:** Toàn bộ hội thoại **Live Chat** (`AdminChatController.java:22-24`), lịch sử **Quét vé QR Check-in** (`AdminCourtController.java:90`) và **Mã OTP** (`AuthService.java:57-59`) lưu trên `ConcurrentHashMap` trong RAM -> **mất trắng mỗi 15 phút khi Render ngủ đông**! |
| **1.5. Quét Live JS Bundle (`localhost` & biến `VITE_*`)** | **FAIL (`P1-01`)** | • Bundle Client (`index-Dz0p_aTo.js`): **`0`** chuỗi `localhost` / `127.0.0.1`.<br>• Bundle Admin (`index-DXTlMIoQ.js`): Phát hiện **1 chuỗi hardcode `http://localhost:5174/login`** tại `Users.tsx:358` khi copy thông tin đăng nhập nhân viên.<br>• Không có link chéo sai domain giữa Client và Admin. |
| **1.6. CORS, Cross-site Auth & SPA Rewrite (F5)** | **PASS (kèm cảnh báo bảo mật `P1-12`)** | • **CORS Live:** `OPTIONS` & `GET` từ cả `https://pickleball-manhtien.vercel.app` và `https://pickleball-admin-pi.vercel.app` đều trả `HTTP 200` với `Access-Control-Allow-Origin` khớp origin *(nhưng `SecurityConfig.java:101, 106` để wildcard `"*"` kèm `allowCredentials(true)` quá rộng)*.<br>• **Cross-site Auth:** Dùng `Authorization: Bearer <JWT>` lưu `localStorage` (`api.ts`), không phụ thuộc Cookie thứ ba (`SameSite=None`).<br>• **SPA Rewrite (F5):** Đạt `20/20` routes (`8` Client + `12` Admin) trả `HTTP 200` SPA HTML, `0` lỗi `404`. |

---

### Nhóm 2: Lõi Đặt sân, Khóa bi quan & Quy tắc nghiệp vụ

| Hạng mục kiểm tra | Kết quả | Bằng chứng thực tế (Live API & Code) |
| :--- | :---: | :--- |
| **2.1. Hiển thị 8 sân (`A1–D2`) & Quy tắc Cut-off 30 phút** | **WARN (`P1-13`)** | Live API `GET /api/v1/courts` và UI `/booking` hiển thị đủ `8` sân (`COURT_A1..D2`, giá `140k–220k`). Cut-off 30 phút hoạt động đúng cho ngày hiện tại (`BookingService.java:94, 155`), **nhưng không chặn `slot.date.isBefore(today)`** (cho phép gọi API giữ sân của ngày hôm qua/tháng trước). |
| **2.2. Giữ chỗ 10 phút (`Hold`) & Tự nhả Slot khi hết hạn** | **FAIL (`P0-02`, `P0-04`)** | 1. **Nổ `HTTP 500` khi giữ lại slot cũ (`P0-02`):** Bảng `holds` trên TiDB có Unique Index `holds.holds_slot_id_unique` trên `slot_id`. Khi hết hạn/hủy, code chỉ đổi `status = "expired"` chứ không xóa bản ghi; lần giữ tiếp theo `INSERT` dòng mới nổ ngay **`HTTP 500 Duplicate entry '?' for key 'holds.holds_slot_id_unique'`** (đã tái hiện trực tiếp trên `slot_id=840001`).<br>2. **Nhả nhầm slot đang thanh toán (`P0-04`):** Khi tạo đơn, `Hold.status` đổi sang `"converted"`; người khác gọi `GET /courts/availability` khiến Lazy Release thấy không có `Hold` `"active"` liền reset `TimeSlot.status` về `"available"` ngay lúc khách đang quét QR! |
| **2.3. Khóa bi quan `@Lock(PESSIMISTIC_WRITE)` & `@Transactional`** | **FAIL (`P0-05`)** | • Bắn 2 luồng đồng thời vào `POST /api/v1/booking/hold` trên ca sân mới (`slot_id=870136`): 1 luồng đạt `HTTP 201` (`327ms`), 1 luồng bị chặn `HTTP 409 Conflict` (`368ms`).<br>• **NHƯNG:** (1) `POST /api/v1/orders` (`OrderService.createOrder:359` — endpoint Client gọi thật!) **không dùng `findByIdWithLock`** và không kiểm tra `slot.status == "booked"`; (2) `/api/v1/booking/hold/**` mở `.permitAll()` và lỗi điều kiện ownership khiến request ẩn danh không token `DELETE /api/v1/booking/hold/120004` xóa mất lượt giữ chỗ của user đã đăng nhập với **`HTTP 200 OK`**! |

---

### Nhóm 3: E-Commerce & Giao dịch nguyên tử Giỏ hàng hỗn hợp

| Hạng mục kiểm tra | Kết quả | Bằng chứng thực tế (Live API & Code) |
| :--- | :---: | :--- |
| **3.1. Danh mục 42 Sản phẩm, 48 Biến thể & Tồn kho** | **FAIL (`P1-02`)** | Live API `GET /api/v1/products?size=100` trả đủ `42` sản phẩm, `48` `ProductVariant`, `0` biến thể hết kho, `26/26` ảnh `HTTP 200`. Tuy nhiên `demopick-client/src/services/shop.service.ts:129-164` **không gọi API này** mà chỉ đọc mảng tĩnh `mockProducts.ts` + `localStorage`! |
| **3.2. Giỏ hàng hỗn hợp & Hạn sử dụng Voucher mẫu** | **WARN (`P1-04`)** | Trên Production DB có 3 mã active (`WELCOME2026`, `PICKLEBALL10`, `FREESHIP`) với `end_date: "2026-12-31"` — **hiện tại (`15/12/2026`) vẫn áp mã `HTTP 200` nhưng chỉ còn 16 ngày nữa là sang năm 2027**. Đặc biệt, `VoucherController.java:30-78` và `OrderService.java:384-406` **hoàn toàn không kiểm tra `startDate`/`endDate` lẫn `usedCount >= usageLimit`**, và `DataInitializer` chưa có hàm seed Voucher. |
| **3.3. `@Transactional` Rollback & Sinh mã QR Check-in (ZXing)** | **FAIL (`P1-02`, `P2-04`)** | • `POST /api/v1/checkout` có `@Transactional` rollback nguyên tử, nhưng Client lại gọi `POST /api/v1/orders` (`OrderService.createOrder:277-495`) vốn **lặng lẽ bỏ qua item lỗi thay vì ném exception rollback**, lấy thẳng giá `item.getPrice()` và `discount` từ JSON Client, và không khóa chống âm kho `ProductVariant`.<br>• Dependency `ZXing` trong `pom.xml:80-89` không được gọi ở bất kỳ file Java nào (QR đơn hàng ghép link ngoài `api.qrserver.com`). |

---

### Nhóm 4: Tích hợp Dịch vụ Ngoài (External SOA)

| Dịch vụ tích hợp | Kết quả | Bằng chứng thực tế (Live API & Cấu hình) |
| :--- | :---: | :--- |
| **4.1. MoMo Sandbox (`HMAC-SHA256`, `ipnUrl`, `redirectUrl`)** | **FAIL (`P0-08`)** | 1. Gọi dry-run `POST https://pickleball-manhtien.vercel.app/api/momo-payment` trả **`HTTP 500`** (`Unexpected token '<', "<html>..."`) do `test-payment.momo.vn` trả HTML chặn IP Cloud. Trên Backend, khi lỗi mạng `MoMoPaymentService.java:138-144` lại trả URL fallback gắn sẵn `?resultCode=0&message=Successful` (thanh toán thành công miễn phí!).<br>2. **Webhook `/api/v1/webhooks/payment/momo` không kiểm tra chữ ký `HMAC-SHA256`:** gửi chữ ký giả `0000...` trên Production trả `HTTP 204` thay vì `400`.<br>3. `ipnUrl` lệch ở 3 nơi (`pickleballweb.onrender.com` ở `application.properties:36`, `pickleball-spring-boot.onrender.com` ở `MoMoPaymentService.java:42`, `demopick-api.onrender.com` ở `render.yaml:41`, và trỏ nhầm vào trang Frontend `/payment/momo/callback` ở `momo-payment.js:83`). |
| **4.2. VietQR** | **PASS (kèm `P1-05`)** | `GET /api/v1/settings/vietqr` trả `HTTP 200` (`ICB` VietinBank — `102888888888` — `NGUYEN MANH TIEN`), sinh URL chuẩn `img.vietqr.io`. Tuy nhiên `POST /api/v1/orders/{code}/confirm-payment` đang mở `.permitAll()` cho khách tự xác nhận đã chuyển tiền không cần đối soát. |
| **4.3. GHN Express** | **FAIL (`P1-07`)** | `ShippingController.java:13-122` là **100% dữ liệu giả hardcode** (bỏ không biến `ghn.api.token`). Gọi live `GET /api/v1/shipping/wards?district_id=1442` (Quận 1, TP.HCM) vẫn trả về 5 phường của **Quận Cầu Giấy, Hà Nội** (`Phường Dịch Vọng...`), phí ship cố định `30.000đ`. |
| **4.4. Brevo / SMTP Email OTP (HTTPS Cổng 443)** | **WARN (`P1-06`)** | `EmailService.java:101-172` đã ưu tiên gọi `https://api.brevo.com/v3/smtp/email` qua cổng `443` (vượt chặn cổng `587` trên Render), UI không còn lộ OTP giả. Tuy nhiên khi cả Brevo & SMTP lỗi hàm vẫn trả `true` (`line 205`), `POST /api/v1/user/email/send-otp` trả lộ `"debug_otp"` trong JSON (`UserController.java:85`), và `POST /api/v1/auth/register` cho phép bỏ trống `otp` (`AuthService.java:142`). |
| **4.5. Google OAuth 2.0** | **FAIL (`P0-07`)** | • **Origin Check trên Google Cloud:** Kiểm tra trực tiếp `accounts.google.com/o/oauth2/auth` với `storagerelay://https/pickleball-manhtien.vercel.app` & Client ID `906368230840-...` trả **`HTTP 302` sang Google Sign-In (`0` lỗi `origin_mismatch`)** — cấu hình Google Console hợp lệ.<br>• **Lỗ hổng Backend Critical:** `POST /api/v1/auth/google` (`AuthService.java:230-278`) **không xác thực token với Google** — gửi `{"email":"admin@demopick.vn"}` chiếm ngay JWT `ADMIN`! |

---

### Nhóm 5: Cổng Quản trị, Quầy POS Lễ tân (`demopick-admin`) & Real-time

| Hạng mục kiểm tra | Kết quả | Bằng chứng thực tế (Live UI / API / Code) |
| :--- | :---: | :--- |
| **5.1. Sơ đồ 8 sân, Mở sân, Gia hạn `+15p/+30p/+1h`, Gọi nước, Chốt Bill POS** | **FAIL (`P0-09`)** | Giao diện Desktop render mượt 8 sân (`144` ô lịch/ngày), nhưng các thao tác Ghi **chỉ lưu `localStorage` của trình duyệt**: Chốt hóa đơn POS (`POS.tsx:732-851` tự sinh `HD-...` vào `localStorage`, không gọi API -> doanh thu không vào TiDB), Gia hạn giờ (`POS.tsx:364-386`), Gọi nước gộp bill (`POS.tsx:388-417`), và Khóa sân bảo trì (`HoldSlotDialog.tsx:87-119` & `AdminCourtController.java:55-89` là stub rỗng -> khóa trên Admin nhưng khách trên Client vẫn đặt được!). |
| **5.2. Quét vé QR Check-in chống quét trùng** | **FAIL (`P0-09`)** | `AdminCourtController.scanCheckIn` (`AdminCourtController.java:90-121`) lưu mã đã quét trên RAM (`ConcurrentHashMap`, mất khi Render ngủ) và **không tra cứu bảng `orders` trong DB** (quét mã rác bất kỳ lần 1 đều trả `HTTP 200`). Trên Frontend, `admin.service.ts:330, 584` catch mọi lỗi vẫn báo thành công và `POS.tsx:569` luôn kích hoạt nhầm vào Sân C1 (`id=5`). |
| **5.3. Quản lý Tồn kho, Đối soát Thanh toán & Biểu đồ BI Recharts** | **FAIL (`P0-09`, `P1-13`)** | • `Inventory.tsx` đọc 42 sản phẩm từ API, nhưng Thêm/Sửa/Xóa/Nhập kho chỉ ghi `localStorage` -> **F5 trang là mất sạch thay đổi**.<br>• `Payments.tsx` lưu cấu hình VietQR qua API thật, nhưng nút duyệt thu tiền thủ công chỉ lưu `localStorage`.<br>• Recharts render tốt trên `/` và `/reports`, nhưng `/reports` hiển thị tổng doanh thu KPI `0 đ` mâu thuẫn với bảng danh mục `615.000 đ` + `300.000 đ` bên dưới. |
| **5.4. Kết nối Real-time (SSE / Polling, HTTPS, CORS, Reconnect)** | **WARN (`P1-05`, `P1-09`)** | Hệ thống dùng **Server-Sent Events (`EventSource` qua HTTPS `https://pickleballweb.onrender.com/api/v1/chat/stream`)** — không dùng `ws://` nên **0 lỗi Mixed Content**, kiểm thử live trả `HTTP 200 text/event-stream` (`event:ping / data:connected`) kèm CORS chuẩn và trình duyệt tự reconnect khi backend thức dậy. **Tuy nhiên:** (1) Lưu tin nhắn trên RAM nên mất sạch khi Render ngủ (`P1-09`); (2) Bỏ trống `session_id` không cần token vẫn nối thẳng vào luồng `adminEmitters` nghe lén toàn bộ chat (`P1-05`). |

---

### Nhóm 6: Phân quyền 3 cấp (RBAC) & Kiểm thử tự động (`test_qa_suite.py`)

#### 6.1. Kết quả Kiểm thử Thực tế Ma trận RBAC trên Production API
- **Phát hiện quan trọng về tài khoản mẫu `customer@demopick.vn`:** Đăng nhập bằng mật khẩu tài liệu `customer123` trả **`HTTP 401`** (`P0-01`), do mật khẩu thực tế đang lưu trên Production DB là mật khẩu seed cũ **`12345678`** (`id=3`, *Nguyễn Văn Phục*). Sau khi đối chiếu xác thực read-only bằng mật khẩu cũ này, thu được bảng kết quả RBAC thực tế đủ cả 3 vai trò:

| Endpoint thực tế từ `SecurityConfig` & Controllers | Không Token | Token Giả | `customer` (JWT thật) | `staff` (JWT thật) | `admin` (JWT thật) | Kết luận |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `GET /api/v1/auth/me` & `GET /api/v1/user/profile` | `401` | `401` | `200` | `200` | `200` | **PASS** *(sau khi biết lệch pass `P0-01`)* |
| `GET /api/v1/admin/courts` & `/admin/courts/live-status` | `401` | `401` | **`403`** | `200` | `200` | **PASS** |
| `GET /api/v1/admin/orders` & `/admin/reviews` & `/admin/chat/conversations` | `401` | `401` | **`403`** | `200` | `200` | **WARN** *(UI `ProtectedRoute.tsx:5` lại chặn nhầm `staff` vào `/chat` & `/reviews` — `P1-08`)* |
| `GET /api/v1/admin/reports/revenue` & `/utilization-rate` | `401` | `401` | **`403`** | **`403`** | `200` | **PASS** |
| `GET /api/v1/admin/users` | `401` | `401` | **`403`** | **`403`** | `200` | **PASS** |
| `GET/PUT /api/v1/admin/settings/vietqr` & `/admin/payments/transactions` | `401` | `401` | **`403`** | **`200` (!)** | `200` | **FAIL (`P1-05`)** — `staff` đổi được STK ngân hàng nhận tiền của CLB! |
| `GET/POST/PUT/DELETE /api/v1/admin/vouchers/**` | `401` | `401` | **`403`** | **`200` (!)** | `200` | **FAIL (`P1-05`)** — `staff` thêm/sửa/xóa được Voucher hệ thống! |
| `POST/DELETE /api/v1/booking/hold/**` | **`201 / 200` (!)** | `201 / 200` | `201 / 200` | `201 / 200` | `201 / 200` | **FAIL (`P0-05`)** — Mở `.permitAll()`, ẩn danh xóa trộm được Hold! |
| `GET /api/v1/chat/stream` (không truyền `session_id`) | **`200` (!)** | `200` | `200` | `200` | `200` | **FAIL (`P1-05`)** — Nghe lén luồng SSE của Admin không cần token! |

#### 6.2. Đối chiếu Đầy đủ 25 Kịch bản trong `test_qa_suite.py` với API Production Thực tế
> **Sự thật từ mã nguồn (`test_qa_suite.py:1-260`):** Script hiện tại **không chứa bất kỳ thư viện HTTP nào (`requests`/`urllib`)**, chỉ dùng `time.sleep(0.04)` + `print()` để in kết quả giả lập `25/25 PASSED` và vẽ 2 ảnh PNG bằng `Pillow`. Nếu chuyển sang bắn HTTP thật vào Production, phân loại từng kịch bản như sau:

| Mã TC | Endpoint trong Script | Loại tác động DB | Trạng thái đối chiếu với API Production hiện tại |
| :--- | :--- | :---: | :--- |
| `TC-BOOK-01` | `GET /api/v1/courts` | **Read-only** | **Khớp** (`HTTP 200`, trả 8 sân `A1–D2`). |
| `TC-BOOK-02` | `GET /api/v1/courts/availability` | **Read-only** *(có side-effect lazy release)* | **Khớp một phần** (`HTTP 200`, có `isCutoff = true`, nhưng mang bug `P0-04` nhả nhầm slot `converted`). |
| `TC-BOOK-03` | `POST /api/v1/booking/hold` (2 luồng) | **Ghi DB (`holds`, `time_slots`)** | **Khớp ở lần đầu (`201` + `409`), NỔ `HTTP 500` ở mọi lần giữ lại sau khi hủy/hết hạn (`P0-02`)**. |
| `TC-BOOK-04` | `POST /api/v1/booking/hold` (gia hạn) | **Ghi DB** | **Khớp** khi Hold đang `active`, nổ `500` nếu Hold đã `expired` (`P0-02`). |
| `TC-BOOK-05A` | `DELETE /api/v1/booking/hold/{id}` (User B) | **Ghi DB** | **Khớp một phần:** Có JWT của User B thì trả `403`, nhưng **bỏ trống JWT thì xóa trộm thành công `200` (`P0-05`)**! |
| `TC-BOOK-05B` | `DELETE /api/v1/booking/hold/{id}` (User A) | **Ghi DB** | **Khớp status `200`**, nhưng để lại dòng `expired` gây chết slot vĩnh viễn (`P0-02`). |
| `TC-BOOK-06` | `POST /api/v1/booking/hold` (Sân bảo trì) | **Ghi DB** | **LỆCH HOÀN TOÀN:** Kỳ vọng `409 ('Sân bảo trì')`, thực tế `lockCourt` là stub rỗng và `holdSlot` trả `201 Created`. |
| `TC-SHOP-01` | `GET /api/v1/products` | **Read-only** | **Khớp** (`HTTP 200`, 42 sản phẩm, 48 biến thể). |
| `TC-SHOP-02` | `POST /api/v1/checkout` (Trừ kho) | **Ghi DB (`orders`, `product_variants`)** | **Khớp ở luồng đơn**, nhưng thiếu khóa chống âm kho khi mua đồng thời (`P1-02`). |
| `TC-SHOP-03` | `POST & GET /api/v1/products/{id}/reviews` | **Ghi DB (`reviews`)** | **Khớp với text/ảnh nhỏ**, lỗi `DataTruncation` nếu ảnh Base64 > 48KB (`P1-10`). |
| `TC-SHOP-04` | `POST /api/v1/vouchers/apply` (Hết lượt) | **Read-only** | **LỆCH HOÀN TOÀN:** Kỳ vọng `400 ('Hết lượt')`, thực tế `VoucherController` không check `usageLimit` nên trả `200 OK`. |
| `TC-ORD-01` | `POST /api/v1/checkout` (Đơn hỗn hợp) | **Ghi DB** | **Khớp** trên `/api/v1/checkout` *(lưu ý Frontend thực tế lại gọi `POST /api/v1/orders`)*. |
| `TC-ORD-02` | `POST /api/v1/checkout` (Slot 999999) | **Read-only (Rollback)** | **Khớp** trên `/checkout` (trả `404` & rollback), nhưng **LỆCH** trên `/orders` (bỏ qua slot lỗi, vẫn commit đơn!). |
| `TC-ORD-03` | `POST /api/v1/vouchers/apply` | **Read-only** | **Khớp** (`HTTP 200` khi đủ `minOrderAmount`). |
| `TC-ORD-04` | `POST /webhooks/payment/momo` (Idempotent) | **Ghi DB (`orders`)** | **LỆCH ĐƯỜNG DẪN & STATUS:** Path thật là `/api/v1/webhooks/payment/momo` và **cả lần 1 lẫn lần 2 đều trả `HTTP 204`** (không phải lần 1 `200`, lần 2 `204`). |
| `TC-ORD-05` | `POST /api/v1/checkout` (Hold hết hạn) | **Read-only (Rollback)** | **LỆCH MÃ HTTP:** Kỳ vọng `409 Conflict`, thực tế `OrderService.java:126` trả `HTTP 410 Gone`. |
| `TC-ORD-06` | `POST /webhooks/payment/momo` (Sai chữ ký) | **Ghi DB** | **LỆCH NGHIÊM TRỌNG:** Kỳ vọng `400 ('Invalid signature')`, thực tế Backend không check chữ ký và trả **`HTTP 204`** (`P0-08`)! |
| `TC-POS-01` | `POST /api/v1/admin/checkin/scan` | **Ghi RAM** | **Khớp tạm thời trên RAM** (`200` lần 1, `409` lần 2), nhưng mất sạch khi container restart (`P0-09`). |
| `TC-POS-02` | `POST /api/v1/admin/courts/{id}/start-session` | **Stub (Không ghi DB)** | **LỆCH BẢN CHẤT:** Trả `200` JSON giả lập, không hề đổi trạng thái sân trong DB (`P0-09`). |
| `TC-POS-03` | `POST /api/v1/admin/checkin/scan` (`TICKET-INVALID`) | **Ghi RAM** | **LỆCH HOÀN TOÀN:** Kỳ vọng `404 Not Found`, thực tế không đối chiếu DB nên trả **`HTTP 200 OK`** (`P0-09`)! |
| `TC-SEC-01` | `POST /checkout & /booking/hold` (Không JWT) | **Ghi DB** | **LỆCH HOÀN TOÀN:** Kỳ vọng `401/403`, thực tế `SecurityConfig.java:74-75` mở `.permitAll()` nên trả **`200/201`**! |
| `TC-SEC-02A` | `GET /api/v1/admin/**` (Vai trò `CUSTOMER`) | **Read-only** | **Khớp** (`HTTP 403 Forbidden` khi dùng JWT thật của `customer`, nhưng pass mẫu `customer123` đang hỏng `401` — `P0-01`). |
| `TC-SEC-02B` | `GET /api/v1/admin/reports/**` (`STAFF` vs `ADMIN`) | **Read-only** | **Khớp** (`STAFF` -> `403`, `ADMIN` -> `200`). |
| `TC-SEC-03` | `POST /api/v1/chat/messages` | **Ghi RAM** | **Khớp** (`HTTP 200`, đồng bộ SSE, nhưng lưu RAM mất khi ngủ — `P1-09`). |
| `TC-SEC-04` | `GET /api/v1/user/profile` (JWT giả mạo) | **Read-only** | **Khớp** (`HTTP 401 Unauthorized`). |

---

### Nhóm 7: Giao diện Desktop & Mobile (`390×844`) + Cold-start UX

| Hạng mục kiểm tra | Kết quả | Bằng chứng thực tế trên Trình duyệt Live |
| :--- | :---: | :--- |
| **7.1. Desktop (`1440×900`) — Console, Network & Ảnh vỡ** | **PASS (kèm `P2-03`)** | Kiểm tra trực tiếp trên trình duyệt cả 2 site Vercel: **`0` lỗi Console / Unhandled Rejection**, **`0` request lỗi `>=400`**, **`0` ảnh vỡ (`naturalWidth === 0`)** trên toàn bộ trang chủ, đặt sân, 5 trang cửa hàng và 12 trang Admin. *(Có 2 sản phẩm gán nhầm ảnh infographic/quần jean rách — `P2-03`)*. |
| **7.2. Responsive Mobile (`390×844`) trên `demopick-client`** | **WARN (`P1-14`, `P2-02`)** | `document.documentElement.scrollWidth = 390.4px` (không tràn ngang `body`; bảng lịch sân rộng `1825px` cuộn ngang bên trong wrapper). Tuy nhiên **mất hoàn toàn menu điều hướng chính** (*Trang chủ / Sản phẩm / Đặt sân* bị `hidden md:flex` mà không có Hamburger Menu), nút *"Đăng Nhập"* gãy thành 2 dòng, cột tên sân sticky `210px` chiếm 59% màn hình. |
| **7.3. Responsive Mobile (`390×844`) trên `demopick-admin`** | **FAIL (`P1-14`)** | **Vỡ layout nghiêm trọng:** Không có Mobile Drawer; `<aside>` Sidebar chiếm cố định `230.4px` bên trái, bóp nghẹt `<header>` & `<main>` còn **`160px`** (`x: 230.4..390.4`), khiến Header tràn tới `x=535..725`, bảng đơn tràn tới `x=684`, và trang `/pos` (`noScroll` + `overflow-hidden`) cắt cụt mất khung Giỏ hàng & nút Thanh toán không thể cuộn xuống! |
| **7.4. Timeout HTTP Client & Cold-start UX (60–90s)** | **FAIL (`P0-06`, `P2-01`)** | `booking.service.ts` đặt timeout **`1,000ms–1,500ms`** (1.5s đã tự cắt mạng đổ sân giả!), `demopick-client/src/lib/api.ts` đặt **`15,000ms`** (15s báo lỗi đỏ đăng nhập hoặc tự tạo đơn VietQR ảo ở `order.service.ts`), và cả 2 cổng chưa có thông báo chờ thân thiện khi Render đang thức dậy. |

---

## PHẦN 3. BẢNG TỔNG HỢP LỖI PHÂN LOẠI CHẶT (P0 / P1 / P2) KÈM HƯỚNG SỬA ĐỀ XUẤT

### 3.1. Mức P0 (Blocker — Chặn Demo / Hỏng Đặt sân & Thanh toán / Lỗ hổng Bảo mật & RBAC Nghiêm trọng)

| Mã lỗi | Nhóm | Mô tả & Bằng chứng Live | Vị trí (`file:dòng`) | Đề xuất hướng sửa (Chưa áp dụng) |
| :--- | :---: | :--- | :--- | :--- |
| **P0-01** | Nhóm 1 & 6 | **Tài khoản mẫu `customer@demopick.vn / customer123` lỗi `HTTP 401` trên Production.** Mật khẩu trên TiDB hiện là `12345678` (seed cũ); `DataInitializer.seedUsers()` đồng bộ lại mật khẩu cho `admin` & `staff` nhưng thiếu nhánh `else` cho `customer`. | `PickleBall-SpringBoot/src/main/java/com/demopick/pickleball/common/config/DataInitializer.java:122-133` | Bổ sung nhánh `else` trong `seedUsers()` đồng bộ `role="customer"`, `status="active"` và mật khẩu `"customer123"` (hoặc chỉ khởi tạo khi chưa có và không ép reset nếu muốn giữ mật khẩu đổi mới, sau khi đồng bộ chuẩn 1 lần). |
| **P0-02** | Nhóm 2 | **Nổ `HTTP 500 Duplicate entry '?' for key 'holds.holds_slot_id_unique'` trên mọi ca sân từng được giữ rồi hủy/hết hạn.** TiDB có Unique Index trên `holds.slot_id`, nhưng `releaseHold()` & cron 60s chỉ đổi `status="expired"`, còn `holdSlot()` lại `INSERT` dòng mới. | `PickleBall-SpringBoot/src/main/java/com/demopick/pickleball/modules/booking/service/BookingService.java:183-199, 254-256, 280-282`<br>`.../booking/repository/HoldRepository.java` | Trong `holdSlot()`, tìm bản ghi `Hold` theo `findBySlotId(slotId)` (bất kể status `expired`/`active`) để **cập nhật lại (upsert)** thay vì `INSERT` mới, đồng thời xóa cứng (`holdRepository.deleteAll`) các `Hold` khi hủy hoặc hết hạn. |
| **P0-03** | Nhóm 1 | **Không có `@Scheduled` cron sinh `TimeSlot` cuốn chiếu hàng ngày.** Hiện ngày `2026-12-23` có `0` slot; hệ thống chỉ bù lịch `today..today+7` nhờ Render ngủ đông rồi restart chạy `CommandLineRunner`. Nếu giữ ấm 24/7, sau 8 ngày sẽ trống sạch lịch. | `PickleBall-SpringBoot/src/main/java/com/demopick/pickleball/common/config/DataInitializer.java:70-75, 234-268`<br>`.../booking/service/BookingService.java:76-135` | Tách hàm `ensureUpcomingTimeSlots(7)` chạy ở cả 3 điểm: (1) `CommandLineRunner` khi khởi động, (2) `@Scheduled(cron = "0 1 0 * * *", zone = "Asia/Ho_Chi_Minh")` mỗi đêm, và (3) tự bù on-demand nếu truy vấn ngày trong phạm vi `[today, today+7]` thấy rỗng. |
| **P0-04** | Nhóm 2 | **Nhả nhầm Slot về `available` ngay khi khách đang ở màn hình quét QR thanh toán.** Khi tạo đơn, `Hold.status` đổi sang `"converted"`, nhưng `getCourtAvailability()` và `getSlots()` chỉ tìm `Hold` `"active"` -> không thấy liền reset `TimeSlot` về `"available"`. | `PickleBall-SpringBoot/src/main/java/com/demopick/pickleball/modules/booking/service/BookingService.java:62-71, 101-110`<br>`.../order/service/OrderService.java:247-256, 440-449` | Chỉ Lazy Release `TimeSlot` từ `"held"` về `"available"` khi không có `Hold` `"active"` còn hạn **VÀ** không thuộc đơn hàng `pending/unpaid` nào đang trong cửa sổ chờ thanh toán 15 phút. |
| **P0-05** | Nhóm 2 & 6 | **Bypass khóa bi quan ở `POST /api/v1/orders` & Xóa trộm `Hold` ẩn danh (`HTTP 200`).** Endpoint Client gọi thật là `/api/v1/orders` dùng `findById` không khóa; còn `/api/v1/booking/hold/**` mở `.permitAll()` cho phép request không token & không `X-Session-Id` xóa thẳng Hold của user khác. | `PickleBall-SpringBoot/src/main/java/com/demopick/pickleball/modules/order/service/OrderService.java:359`<br>`.../booking/service/BookingService.java:166-171, 235-240`<br>`.../security/SecurityConfig.java:74-75` | 1. Dùng `findByIdWithLock(slotId)` + kiểm tra `slot.status != "booked"` & quyền sở hữu `Hold` trong `OrderService.createOrder()`.<br>2. Bắt buộc khớp chặt `(userId != null && userId.equals(hold.getUserId()))` hoặc `(userId == null && hold.getUserId() == null && sessionId != null && sessionId.equals(hold.getSessionId()))`, ngược lại ném `403/409`. |
| **P0-06** | Nhóm 1 & 7 | **Timeout `1.0s–1.5s` ở `booking.service.ts` đổ lịch sân giả & `15s` ở `order.service.ts` sinh đơn VietQR ảo.** Chỉ cần Render cold-start hoặc mạng > 1.5s là khách đặt nhầm sân mock; khi checkout timeout 15s khách bị dẫn sang quét VietQR chuyển tiền thật cho đơn không có trong DB. | `demopick-client/src/features/booking/services/booking.service.ts:6-8, 18, 41, 65, 96`<br>`demopick-client/src/lib/api.ts:8`<br>`demopick-client/src/services/order.service.ts:271, 328-418` | Tăng Axios timeout lên `65000ms` + retry tự động 1 lần cho `GET` khi cold-start; **xóa bỏ hoàn toàn** fallback tạo `Hold` giả và tạo `Order` giả khi gọi API Production thất bại (hiển thị thông báo lỗi rõ ràng thay vì giả lập thành công). |
| **P0-07** | Nhóm 4 & 6 | **Zero-Click Admin Account Takeover tại `POST /api/v1/auth/google` & `User.getRole()`.** Backend không kiểm tra `access_token` với Google (gửi `{"email":"admin@demopick.vn"}` lấy ngay JWT `ADMIN`) và tự cấp quyền `admin` nếu email chứa chữ `"admin"` / `"manhtien"`. | `PickleBall-SpringBoot/src/main/java/com/demopick/pickleball/modules/user/service/AuthService.java:230-278`<br>`.../modules/user/entity/User.java:58-69` | Gọi `https://www.googleapis.com/oauth2/v3/userinfo` bằng `accessToken` ngay trên Backend để lấy email đã xác thực `email_verified=true` (từ chối `401` nếu token sai/thiếu); xóa bỏ hoàn toàn logic đoán quyền `admin`/`staff` qua chuỗi email trong `User.getRole()`. |
| **P0-08** | Nhóm 4 | **MoMo Webhook không xác thực chữ ký `HMAC-SHA256`, Serverless `/api/momo-payment` nổ `500` & Backend fallback `resultCode=0`.** Bắn chữ ký giả `0000...` vào `/api/v1/webhooks/payment/momo` trả `204`; khi MoMo chặn IP Cloud, Backend trả link gắn sẵn `resultCode=0`. | `PickleBall-SpringBoot/src/main/java/com/demopick/pickleball/modules/order/service/OrderService.java:516-612`<br>`.../order/service/MoMoPaymentService.java:42, 133-144`<br>`demopick-client/api/momo-payment.js:83, 115-125` | Bắt buộc đối chiếu chữ ký `HMAC-SHA256` + khớp `amount` trên `/webhooks/payment/momo` (sai trả `400 Bad Request`); bỏ fallback `resultCode=0` khi gọi MoMo lỗi; đồng bộ `ipnUrl` về `https://pickleballweb.onrender.com/api/v1/webhooks/payment/momo`. |
| **P0-09** | Nhóm 5 | **POS Chốt Bill, Gia hạn, Khóa sân, Quản lý Kho & Quét QR Check-in không lưu/đối chiếu DB.** Chốt bill POS & sửa kho chỉ lưu `localStorage` (F5 `Inventory` mất sạch); quét QR lưu RAM không kiểm tra bảng `orders` (mã rác `TICKET-INVALID` vẫn báo `200 OK`). | `demopick-admin/src/pages/POS.tsx:364-417, 552-596, 732-880`<br>`demopick-admin/src/pages/Inventory.tsx:149-151, 386-670`<br>`PickleBall-SpringBoot/.../AdminCourtController.java:55-121` | Nối nút Chốt hóa đơn POS vào API tạo đơn thật (`orderType="pos"`, `paymentStatus="paid"`, trừ kho DB); bổ sung API Admin CRUD sản phẩm/tồn kho & khóa sân lưu DB; sửa `scanCheckIn` đối chiếu mã đơn/vé thật trong bảng `orders` và lưu trạng thái `checked_in_at` vào DB. |

---

### 3.2. Mức P1 (Major — Hardcode Localhost, Lệch URL, Mất dữ liệu RAM, Hạn Voucher/GHN, RBAC & Vỡ UI Mobile)

| Mã lỗi | Nhóm | Mô tả & Bằng chứng Live | Vị trí (`file:dòng`) | Đề xuất hướng sửa (Chưa áp dụng) |
| :--- | :---: | :--- | :--- | :--- |
| **P1-01** | Nhóm 1 | **Hardcode `http://localhost:5174/login` trong Bundle JS Live của Admin** (`index-DXTlMIoQ.js`) ở tính năng sao chép thông tin tài khoản gửi cho nhân viên lễ tân. | `demopick-admin/src/pages/Users.tsx:358` | Thay bằng `${window.location.origin}/login` để tự động lấy `https://pickleball-admin-pi.vercel.app/login`. |
| **P1-02** | Nhóm 3 | **Client Shop đọc `mockProducts.ts` thay vì API & `OrderService.createOrder` tin tưởng giá/discount từ JSON Client, không rollback toàn phần, không khóa tồn kho.** | `demopick-client/src/services/shop.service.ts:129-164`<br>`PickleBall-SpringBoot/.../OrderService.java:153-176, 323, 340-365, 404-406` | Sửa `shopService` gọi thật `GET /api/v1/products`; trong `createOrder()` luôn tra cứu đơn giá từ DB, tính giảm giá từ bảng `vouchers`, thêm `@Lock(PESSIMISTIC_WRITE)` khi trừ `ProductVariant.stockQty` và ném `ApiException` để rollback toàn bộ nếu bất kỳ ca sân/sản phẩm nào lỗi. |
| **P1-03** | Nhóm 1 | **Lệch URL Backend/Frontend giữa `render.yaml`, `DEPLOYMENT_GUIDE.md`, `MoMoPaymentService.java` và Vercel Live.** `demopick-api.onrender.com` trả `404`, trong khi Production thật là `pickleballweb.onrender.com` & `pickleball-admin-pi.vercel.app`. | `render.yaml:3, 29, 41`<br>`DEPLOYMENT_GUIDE.md:11-16, 78, 84, 159-161`<br>`MoMoPaymentService.java:42` | Đồng bộ toàn bộ URL trong `render.yaml`, `DEPLOYMENT_GUIDE.md` và default `@Value` về `https://pickleballweb.onrender.com`, `https://pickleball-manhtien.vercel.app`, `https://pickleball-admin-pi.vercel.app`, bổ sung khai báo `BREVO_API_KEY` (`sync: false`). |
| **P1-04** | Nhóm 1 & 3 | **Backend không kiểm tra `startDate`/`endDate` & `usageLimit` của Voucher; 3 mã trên DB sắp hết hạn (`2026-12-31`) và chưa có seed Voucher.** | `PickleBall-SpringBoot/src/main/java/com/demopick/pickleball/modules/shop/controller/VoucherController.java:30-78`<br>`.../order/service/OrderService.java:384-406`<br>`.../common/config/DataInitializer.java` | Parse `startDate`/`endDate` theo `LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh"))` và kiểm tra `usedCount < usageLimit` trong cả `VoucherController.applyVoucher` lẫn `OrderService`; seed mặc định 3 mã ưu đãi hạn `2027-12-31` trong `DataInitializer`. |
| **P1-05** | Nhóm 5 & 6 | **RBAC Backend cho phép `STAFF` sửa STK VietQR & CRUD Voucher; mở `.permitAll()` trên `/orders/**` & `/chat/stream` (nghe lén SSE Admin).** | `PickleBall-SpringBoot/src/main/java/com/demopick/pickleball/security/SecurityConfig.java:70-81`<br>`.../chat/controller/AdminChatController.java:120-141`<br>`.../order/controller/OrderController.java:48-65` | Đưa `/api/v1/admin/settings/**`, `/api/v1/admin/payments/**` và `POST/PUT/DELETE /api/v1/admin/vouchers/**` vào nhóm chỉ `ADMIN`; yêu cầu JWT `ADMIN`/`STAFF` khi mở `/chat/stream` chế độ Admin và kiểm tra chủ sở hữu đơn hàng trên `/api/v1/orders/**`. |
| **P1-06** | Nhóm 4 | **Lộ `"debug_otp"` trong JSON response tại `/api/v1/user/email/send-otp` & cho phép bỏ trống `otp` khi gọi `/api/v1/auth/register`.** | `PickleBall-SpringBoot/src/main/java/com/demopick/pickleball/modules/user/controller/UserController.java:66-88`<br>`.../user/service/AuthService.java:142` | Xóa trường `debug_otp` khỏi response và gọi `emailService` gửi mail thật khi đổi email; bắt buộc xác thực mã OTP hợp lệ (không được rỗng) trong `AuthService.register()`. |
| **P1-07** | Nhóm 4 | **GHN Express 100% Mock cứng sai địa giới hành chính:** Chọn Quận 1 TP.HCM (`district_id=1442`) vẫn trả 5 phường của Quận Cầu Giấy Hà Nội và phí cố định `30.000đ`. | `PickleBall-SpringBoot/src/main/java/com/demopick/pickleball/modules/order/controller/ShippingController.java:13-122` | Gọi thật REST API GHN (`master-data/province`, `district`, `ward`, `v2/shipping-order/fee`) khi `ghnApiToken` có giá trị, và chỉ fallback sang bộ dữ liệu tỉnh/quận/phường khớp đúng `districtId` khi thiếu token/lỗi mạng. |
| **P1-08** | Nhóm 5 & 6 | **Xung đột RBAC Frontend cho `staff` & Lệch `test_qa_suite.py`:** Sidebar hiện `/chat` & `/reviews` cho `staff` nhưng `ProtectedRoute` đá về `/pos`; `test_qa_suite.py` là script in giả lập không gọi HTTP và lệch 7/25 ca. | `demopick-admin/src/components/ProtectedRoute.tsx:5`<br>`demopick-admin/src/components/AppLayout.tsx:74, 84`<br>`test_qa_suite.py:1-260` | Bổ sung `'/chat'`, `'/reviews'` vào `staffAllowedPaths` trong `ProtectedRoute.tsx`; viết lại `test_qa_suite.py` gọi HTTP thật bằng `urllib`/`requests` hỗ trợ cờ `--read-only` kiểm thử Production. |
| **P1-09** | Nhóm 1 & 5 | **Hội thoại Live Chat & OTP lưu thuần trên RAM (`ConcurrentHashMap`) của Render** — bị xóa trắng toàn bộ mỗi khi container Render Free ngủ đông sau 15 phút. | `PickleBall-SpringBoot/src/main/java/com/demopick/pickleball/modules/chat/controller/AdminChatController.java:22-24`<br>`.../user/service/AuthService.java:57-59` | Tạo bảng JPA `chat_messages` (hoặc lưu lịch sử hội thoại vào TiDB) để khi container thức dậy vẫn nạp lại được danh sách hội thoại của khách hàng. |
| **P1-10** | Nhóm 1 & 3 | **Upload ảnh Đánh giá dùng Base64 nhét vào cột MySQL `TEXT` (`65KB`) & `User.avatarUrl` giới hạn `VARCHAR(255)`.** Ảnh chụp điện thoại > 48KB sẽ tràn cột `TEXT`. | `demopick-client/src/pages/Orders.tsx:849-856`<br>`PickleBall-SpringBoot/.../shop/entity/Review.java:46-47`<br>`.../user/entity/User.java:31-32` | Nén ảnh bằng `<canvas>` xuống WebP/JPEG kích thước `<= 800px` (~30–50KB) trên Frontend trước khi gửi VÀ đổi cột `Review.images` sang `LONGTEXT`, `User.avatarUrl` sang `TEXT`. |
| **P1-11** | Nhóm 2 & 3 | **Lệch đồng hồ giữ sân `10 phút` (`/booking`) vs `20 phút` (`/checkout`), sai tên key xóa timer & nút Đăng nhập ở `/profile` dẫn tới `404`.** | `demopick-client/src/contexts/CheckoutTimerContext.tsx:13-14`<br>`demopick-client/src/pages/Checkout.tsx:382`<br>`demopick-client/src/pages/Profile.tsx:122` | Đồng bộ `CheckoutTimerContext` đọc trực tiếp `hold.expires_at` (10 phút) và thống nhất key `'pickleball_checkout_expires_at'`; sửa nút ở `Profile.tsx:122` gọi `openLogin()` của `AuthModal` thay vì `navigate('/login')`. |
| **P1-12** | Nhóm 1 | **HikariCP thiếu `max-lifetime` cho TiDB Serverless, lộ mật khẩu mặc định trong `application.properties` & CORS wildcard `"*"` + `allowCredentials(true)`.** | `PickleBall-SpringBoot/src/main/resources/application.properties:8, 15, 17-20, 47`<br>`.../security/SecurityConfig.java:90-112` | Cấu hình `max-lifetime=240000`, `keepalive-time=60000`, `open-in-view=false`; gỡ bỏ mật khẩu thật khỏi default fallback trong `application.properties`; đọc `cors.allowed-origins` và bỏ `"*"` khỏi `allowedOriginPatterns`. |
| **P1-13** | Nhóm 2 & 5 | **Cho phép giữ sân ngày trong quá khứ & Mâu thuẫn số liệu KPI doanh thu `0 đ` trên trang `/reports` của Admin.** | `PickleBall-SpringBoot/src/main/java/com/demopick/pickleball/modules/booking/service/BookingService.java:94, 155`<br>`.../report/controller/ReportController.java:19-43`<br>`demopick-admin/src/pages/Reports.tsx` | Bổ sung chặn `slot.getDate().isBefore(LocalDate.now(VN_ZONE))` trong `BookingService`; đồng bộ công thức cộng doanh thu đơn `paid`/`completed` trên `Reports.tsx` và truy vấn dữ liệu thật từ `OrderRepository` trong `ReportController`. |
| **P1-14** | Nhóm 7 | **Vỡ Layout Mobile (`390×844`) trên Admin & Mất Menu điều hướng trên Client Mobile.** Sidebar Admin chiếm cứng `230px` ép vùng chính còn `160px` và khóa cuộn dọc trang POS; Client thiếu Hamburger Menu. | `demopick-admin/src/components/AppLayout.tsx:208-213, 433-448`<br>`demopick-admin/src/pages/POS.tsx:886, 921`<br>`demopick-client/src/components/CustomerLayout.tsx:116` | Trên Admin `< 768px`: chuyển Sidebar sang Drawer đóng/mở bằng nút Hamburger và tắt `noScroll`/`overflow-hidden` khi xếp 1 cột trên `POS.tsx`; trên Client `< 768px`: thêm Mobile Menu Drawer cho *Trang chủ / Sản phẩm / Đặt sân*. |

---

### 3.3. Mức P2 (Minor / UX — Tối ưu Trải nghiệm Cold-start, Responsive chi tiết & Đồng bộ Nội dung)

| Mã lỗi | Nhóm | Mô tả & Bằng chứng Live | Vị trí (`file:dòng`) | Đề xuất hướng sửa (Chưa áp dụng) |
| :--- | :---: | :--- | :--- | :--- |
| **P2-01** | Nhóm 7 | **Chưa có thông báo chờ thân thiện khi Backend Render Cold-start (60–90s).** Khi người dùng mở trang lúc container ngủ, màn hình chỉ quay spinner im lặng khiến dễ lầm tưởng treo web. | `demopick-client/src/lib/api.ts`<br>`demopick-admin/src/lib/api.ts` | Thêm bộ đếm trong Axios request interceptor: nếu request đầu tiên chờ quá `4 giây`, hiển thị banner/toast nhẹ *"Máy chủ Cloud đang khởi động sau thời gian nghỉ (khoảng 30–60 giây), vui lòng đợi trong giây lát..."* và tự tắt khi có phản hồi. |
| **P2-02** | Nhóm 5 & 7 | **Ẩn mất 3 nút chức năng trên Header POS, 2 Tab lịch Tuần/Tháng rỗng & Cột tên sân Mobile hơi rộng (`210px`).** `POS.tsx:888` truyền sai prop `actions` thay vì `headerRight`. | `demopick-admin/src/pages/POS.tsx:888`<br>`demopick-admin/src/pages/CourtMap.tsx:472-488, 587`<br>`demopick-client/.../BookingGrid.tsx:144, 174` | Đổi prop `actions` thành `headerRight` ở `POS.tsx:888`; bổ sung chế độ hiển thị hoặc ẩn tạm 2 nút tab *Theo Tuần / Theo Tháng* chưa cài đặt; thu gọn cột sticky tên sân xuống `w-[130px] sm:w-[210px]` trên Mobile. |
| **P2-03** | Nhóm 3 & 7 | **Nhãn nút Đặt hàng VietQR ghi nhầm `"Xác Nhận Đặt Hàng COD"` & 2 sản phẩm mẫu gắn nhầm ảnh/mô tả.** Product #3 dùng ảnh infographic có chữ; quần short Selkirk hiển thị ảnh quần jean rách kèm mô tả lõi vợt Honeycomb. | `demopick-client/src/pages/Checkout.tsx:79, 1148-1151`<br>`demopick-client/src/data/mockProducts.ts`<br>`PickleBall-SpringBoot/src/main/resources/data/catalog.json` | Cập nhật nhãn nút theo đúng 3 trường hợp `momo` / `vietqr` / `cod`; đồng bộ lại ảnh `/images/pickleball_shorts.jpg` và mô tả đúng cho sản phẩm quần short thể thao. |
| **P2-04** | Nhóm 1 & 3 | **Cron hủy đơn gọi `orderRepository.findAll()` mỗi 60s, thư viện `ZXing` thừa & lệch địa chỉ CLB ở 3 trang.** | `PickleBall-SpringBoot/.../OrderService.java:266, 469, 792`<br>`PickleBall-SpringBoot/pom.xml:80-89`<br>`demopick-client/src/components/Footer.tsx:44` | Thay `findAll()` bằng query JPA `findByStatusAndPaymentStatusAndCreatedAtBefore(...)`; dùng `ZXing` sinh QR Base64 nội bộ (không phụ thuộc `api.qrserver.com`) và thống nhất 1 địa chỉ/hotline CLB trên toàn giao diện. |

---

## PHẦN 4. TRẠNG THÁI NGHIỆM THU KHẮC PHỤC TOÀN BỘ 27 MÃ LỖI (WORKING TREE — SẴN SÀNG DEPLOY)

> **Cập nhật nghiệm thu:** Đã hoàn tất sửa gom toàn bộ **27/27 mã lỗi** (`9 P0` + `14 P1` + `4 P2`) trên working tree theo đúng 4 pha và vượt qua toàn bộ bước biên dịch / kiểm thử cục bộ (`0` lỗi biên dịch trên cả 3 dự án). Chưa thực hiện `git commit` / `git push` để chờ review `git diff`.

### 4.1. Bảng Trạng thái Khắc phục Chi tiết (27/27 Mã lỗi)

| Mã lỗi | Trạng thái | Tóm tắt Giải pháp Đã Áp dụng & File Cập nhật |
| :--- | :---: | :--- |
| **P0-01** | **ĐÃ KHẮC PHỤC** | Bổ sung nhánh đồng bộ tài khoản `customer@demopick.vn` (`role="customer"`, `status="active"`, mật khẩu `"customer123"`) trong `DataInitializer.seedUsers()`. |
| **P0-02** | **ĐÃ KHẮC PHỤC** | Chuyển `BookingService.holdSlot()` sang cơ chế **upsert** theo `holdRepository.findFirstBySlotId(slotId)` (tái sử dụng dòng `Hold` cũ thay vì `INSERT` mới đụng `holds_slot_id_unique`), đồng thời xóa cứng bản ghi `Hold` khi hủy hoặc hết hạn. |
| **P0-03** | **ĐÃ KHẮC PHỤC** | Tách hàm `BookingService.ensureUpcomingTimeSlots(7)` theo múi giờ `Asia/Ho_Chi_Minh` chạy tại 3 điểm: (1) `DataInitializer` khi khởi động, (2) `@Scheduled(cron = "0 1 0 * * *", zone = "Asia/Ho_Chi_Minh")` mỗi đêm, và (3) tự bù on-demand khi truy vấn ngày trong `[today, today+7]` bị trống. |
| **P0-04** | **ĐÃ KHẮC PHỤC** | Bổ sung `orderRepository.existsPendingUnpaidOrderForSlot(...)` để không Lazy Release `TimeSlot` từ `"held"` về `"available"` khi ca sân đang gắn với đơn hàng `pending/unpaid` trong cửa sổ chờ thanh toán 15 phút. |
| **P0-05** | **ĐÃ KHẮC PHỤC** | Dùng `timeSlotRepository.findByIdWithLock(slotId)` (`@Lock(PESSIMISTIC_WRITE)`), kiểm tra `slot.status != "booked"` và đối chiếu chặt chủ sở hữu `Hold` (`userId` hoặc `sessionId`) trong cả `OrderService.createOrder()` lẫn `BookingService.holdSlot()/releaseHold()`. |
| **P0-06** | **ĐÃ KHẮC PHỤC** | Nâng Axios timeout lên `65000ms` kèm retry tự động 1 lần cho request `GET`; gỡ bỏ hoàn toàn fallback tạo `Hold` giả (`booking.service.ts`) và đơn VietQR ảo trên `localStorage` (`order.service.ts`). |
| **P0-07** | **ĐÃ KHẮC PHỤC** | Xác thực trực tiếp `access_token` / `id_token` với Google OAuth endpoint (`oauth2/v3/userinfo` và `tokeninfo`) ngay trên `AuthService.googleLogin()` (bắt buộc `email_verified=true`, khớp `GOOGLE_CLIENT_ID`), và xóa hoàn toàn logic đoán quyền `admin`/`staff` theo chuỗi email trong `User.getRole()`. |
| **P0-08** | **ĐÃ KHẮC PHỤC** | Bắt buộc kiểm tra chữ ký `HMAC-SHA256` + khớp `amount` tại `POST /api/v1/webhooks/payment/momo` (sai trả `400`, trùng trả `204` idempotent); gỡ bỏ fallback `resultCode=0` khi MoMo lỗi (trả `502` để Client hiển thị nút chuyển sang VietQR); sửa `ipnUrl` trong `MoMoPaymentService.java` và `demopick-client/api/momo-payment.js` về `https://pickleballweb.onrender.com/api/v1/webhooks/payment/momo`. |
| **P0-09** | **ĐÃ KHẮC PHỤC** | Lưu toàn bộ nghiệp vụ POS vào TiDB Cloud: chốt bill POS (`POST /api/v1/admin/pos/checkout`, trừ kho thật), phiên chơi & gọi nước gộp bill trên `Court`, khóa bảo trì sân (`POST /api/v1/admin/courts/{id}/lock` -> chặn `holdSlot` `409`), CRUD & nhập kho sản phẩm (`AdminProductController` + `Inventory.tsx`), đối chiếu `scanCheckIn` với bảng `orders` (`checked_in_at nullable=true`, trả `404`/`409` thật và mở đúng `court_id`), và sửa lỗi thiếu import `calculateLiveCourtDetails` trong `POS.tsx`. |
| **P1-01** | **ĐÃ KHẮC PHỤC** | Thay `http://localhost:5174/login` tại `demopick-admin/src/pages/Users.tsx` bằng `${window.location.origin}/login`. |
| **P1-02** | **ĐÃ KHẮC PHỤC** | Nối `demopick-client/src/services/shop.service.ts` gọi trực tiếp `GET /api/v1/products`; trong `OrderService.createOrder()` tính 100% giá sân, giá sản phẩm và giảm giá Voucher từ DB, khóa bi quan `ProductVariantRepository.findByIdWithLock`, và ném `ApiException` để `@Transactional` rollback nguyên tử toàn bộ đơn hỗn hợp nếu lỗi. |
| **P1-03** | **ĐÃ KHẮC PHỤC** | Đồng bộ URL Production (`https://pickleballweb.onrender.com`, `https://pickleball-manhtien.vercel.app`, `https://pickleball-admin-pi.vercel.app`) và bổ sung `BREVO_API_KEY`, `VITE_GOOGLE_CLIENT_ID` trong `render.yaml`, `DEPLOYMENT_GUIDE.md` và 2 file `.env.example`. |
| **P1-04** | **ĐÃ KHẮC PHỤC** | Tạo `VoucherValidator` kiểm tra chặt `startDate`/`endDate` theo `Asia/Ho_Chi_Minh` và `usedCount < usageLimit` ở cả `VoucherController` lẫn `OrderService`; seed/gia hạn 3 mã Voucher mặc định tới `2027-12-31` trong `DataInitializer`. |
| **P1-05** | **ĐÃ KHẮC PHỤC** | Siết RBAC trong `SecurityConfig`, `OrderController`, `JwtAuthenticationFilter` và `AdminChatController`: chỉ `ADMIN` được truy cập `/admin/settings/**`, `/admin/payments/**` và `POST/PUT/DELETE /admin/vouchers/**`; xác thực JWT cho SSE `/chat/stream` chế độ Admin; kiểm tra chủ sở hữu đơn hàng trên `/orders/**` và tách `notify-transfer` (khách báo đã chuyển) khỏi `confirm-payment` (chỉ `ADMIN`/`STAFF` duyệt). |
| **P1-06** | **ĐÃ KHẮC PHỤC** | Xóa trường `debug_otp` khỏi `UserController`, gửi OTP qua `EmailService` thật (trả `false` trung thực nếu cả Brevo lẫn SMTP lỗi), và bắt buộc mã OTP hợp lệ khi gọi `/api/v1/auth/register`. |
| **P1-07** | **ĐÃ KHẮC PHỤC** | Nâng cấp `ShippingController` ưu tiên gọi REST API GHN thật khi có `ghn.api.token` và sửa bộ dữ liệu fallback khớp chính xác tỉnh/quận/phường theo `district_id` (Quận 1 TP.HCM trả đúng phường Bến Nghé, Bến Thành...). |
| **P1-08** | **ĐÃ KHẮC PHỤC** | Mở quyền `/chat` và `/reviews` cho `staff` trong `demopick-admin/src/components/ProtectedRoute.tsx`; viết lại `test_qa_suite.py` gọi HTTP thật hỗ trợ `--base-url` và `--read-only`. |
| **P1-09** | **ĐÃ KHẮC PHỤC** | Tạo entity `ChatMessage` (`chat_messages`, các cột mở rộng `nullable = true`) và `ChatMessageRepository` lưu bền vững lịch sử Live Chat trên TiDB Cloud. |
| **P1-10** | **ĐÃ KHẮC PHỤC** | Nén ảnh đánh giá bằng HTML5 `<canvas>` (`<= 800px`, JPEG `<= 40KB`) trên `demopick-client/src/pages/Orders.tsx`; nâng `Review.images` lên `LONGTEXT` và `User.avatarUrl` lên `TEXT` (kèm SQL `ALTER TABLE` cho TiDB bên dưới). |
| **P1-11** | **ĐÃ KHẮC PHỤC** | Đồng bộ `CheckoutTimerContext` (10 phút theo `hold.expires_at`), thống nhất key `pickleball_checkout_expires_at`, và sửa nút Đăng nhập tại `Profile.tsx` mở `AuthModal` thay vì điều hướng `/login` (`404`). |
| **P1-12** | **ĐÃ KHẮC PHỤC** | Cấu hình HikariCP (`max-lifetime=240000`, `keepalive-time=60000`, `idle-timeout=180000`), `spring.jpa.open-in-view=false`, xóa mật khẩu plaintext mặc định trong `application.properties`, và bỏ wildcard `"*"` khỏi CORS `allowedOriginPatterns`. |
| **P1-13** | **ĐÃ KHẮC PHỤC** | Chặn giữ/đặt ca sân có ngày trước `LocalDate.now(VN_ZONE)`; đồng bộ dữ liệu doanh thu thật từ `OrderRepository` trong `ReportController` và khớp 100% KPI Tổng doanh thu với bảng doanh thu danh mục trên `Reports.tsx`. |
| **P1-14** | **ĐÃ KHẮC PHỤC** | Bổ sung Hamburger Mobile Drawer (`< 768px`) trên cả `CustomerLayout.tsx` và `AppLayout.tsx` (Admin); mở khóa cuộn dọc trên Mobile (`< lg`) cho trang `POS.tsx` và bố cục 1 cột linh hoạt cho `AdminChat.tsx`. |
| **P2-01** | **ĐÃ KHẮC PHỤC** | Thêm bộ đếm `> 4000ms` trong Axios interceptor của cả `demopick-client` và `demopick-admin` hiển thị toast thông báo thân thiện khi Render đang khởi động sau thời gian nghỉ và tự ẩn khi có phản hồi. |
| **P2-02** | **ĐÃ KHẮC PHỤC** | Đổi prop `actions` thành `headerRight` trên `POS.tsx` để hiển thị đủ 3 nút chức năng; hoàn thiện chế độ xem *Theo Tuần (7 Ngày)* và *Theo Tháng* trên `CourtMap.tsx`; thu gọn cột tên sân Mobile (`w-[130px] sm:w-[210px]`). |
| **P2-03** | **ĐÃ KHẮC PHỤC** | Sửa nhãn nút đặt hàng theo đúng 3 phương thức (`momo` / `vietqr` / `cod`); thay ảnh studio quần short thể thao mới cho `/images/pickleball_shorts.jpg`, sửa ảnh Product #3 & #7 và tách mô tả/thumbnail sản phẩm phụ kiện trên `ProductDetail.tsx`. |
| **P2-04** | **ĐÃ KHẮC PHỤC** | Thay `orderRepository.findAll()` trong cron hủy đơn bằng query JPA có điều kiện lọc; dùng `ZXing` (`QrCodeGenerator`) sinh mã QR Base64 nội bộ; thống nhất địa chỉ (`Số 188 Nguyễn Văn Cừ, Q. Long Biên, Hà Nội`) & hotline (`1900 8888`). |

### 4.2. Kết quả Biên dịch & Kiểm thử Cục bộ (Build Verification)

- **Backend (`PickleBall-SpringBoot`)**: `mvn test -B` ➔ **BUILD SUCCESS** (`83` source files compiled, `Tests run: 8, Failures: 0, Errors: 0`).
- **Frontend Client (`demopick-client`)**: `npm run build` (`tsc -b && vite build`) ➔ **BUILD SUCCESS** (`0` lỗi TypeScript/Vite).
- **Frontend Admin & POS (`demopick-admin`)**: `npx tsc --noEmit` & `npm run build` (`vite build`) ➔ **BUILD SUCCESS** (`0` lỗi TypeScript/Vite).
- **QA Script (`test_qa_suite.py`)**: Kiểm tra cú pháp Python & CLI `--help` ➔ **OK** (`--base-url`, `--read-only`, `--timeout`).

### 4.3. SQL DDL Khuyến nghị Chạy Tay trên TiDB Cloud (1 lần trước hoặc ngay sau Deploy)

Do Hibernate `ddl-auto=update` chỉ tự thêm bảng/cột mới (`chat_messages`, `orders.checked_in_at`, `courts.live_session_*`) nhưng có thể không tự nới rộng kiểu dữ liệu cột đã tồn tại trên TiDB Cloud:

```sql
USE demopick;

-- 1. Nới rộng cột lưu mảng ảnh đánh giá Base64 đã nén (P1-10)
ALTER TABLE reviews MODIFY COLUMN images LONGTEXT NULL;

-- 2. Nới rộng cột URL / Data URI ảnh đại diện người dùng (P1-10)
ALTER TABLE users MODIFY COLUMN avatar_url TEXT NULL;
```

---

## PHẦN 5. KẾT QUẢ NGHIỆM THU SAU DEPLOY (POST-DEPLOY VERIFICATION — ĐỢT 1: `2026-12-16 16:43 GMT+7`)

> **Kết luận chính (BLOCKER — CHƯA LÊN SÓNG BẢN MỚI):**
> Toàn bộ 27 bản sửa lỗi đã được đóng gói trong commit cục bộ `cd00044` (`main...origin/main [ahead 1]`), **chưa được `git push origin main` lên GitHub**, nên cả **Vercel Client**, **Vercel Admin** và **Render Backend** hiện **vẫn đang phục vụ nguyên bản build cũ (`dc56926`)**!
> *(Toàn bộ kiểm định bên dưới chạy 100% Read-Only; mọi script tạm đã được xóa; không chỉnh sửa mã nguồn.)*

### 5.1. Bảng Tổng kết PASS / FAIL Từng Hạng mục Live

| Hạng mục kiểm chứng Live | Kết quả | HTTP Status & Bằng chứng Thực tế trên Production | Nguyên nhân |
| :--- | :---: | :--- | :--- |
| **1.1. Bundle JS Live Client (`pickleball-manhtien.vercel.app`)** | **FAIL (Chưa cập nhật)** | `GET /` `HTTP 200` (`977ms`) → `/assets/index-Dz0p_aTo.js` (`1,420,150 bytes`) — **trùng 100% hash cũ** (`0` chuỗi `localhost`, gọi `pickleballweb.onrender.com/api/v1`). | Commit `cd00044` chưa `git push` lên GitHub để kích hoạt Vercel build mới. |
| **1.2. Bundle JS Live Admin (`pickleball-admin-pi.vercel.app`)** | **FAIL (Chưa cập nhật)** | `GET /` `HTTP 200` (`147ms`) → `/assets/index-DXTlMIoQ.js` (`1,607,449 bytes`) — **trùng 100% hash cũ**, vẫn còn chuỗi hardcode `localhost:5174`. | Commit `cd00044` chưa `git push` lên GitHub để kích hoạt Vercel build mới. |
| **1.3. Đánh thức & Phản hồi Backend (`pickleballweb.onrender.com`)** | **PASS** | `GET /api/v1/courts` lần 1: `HTTP 200` (`248ms`, container đang ấm); lần 2: `HTTP 200` (`345ms`). | Render container hoạt động ổn định. |
| **2. Chạy `test_qa_suite.py --read-only`** | **FAIL (`11 PASS / 10 SKIP / 4 FAIL`)** | `PASSED`: `TC-BOOK-01/02`, `TC-SHOP-01/03/04`, `TC-ORD-03`, `TC-POS-02`, `TC-SEC-01/02B/03/04`.<br>`FAILED (4)`: `TC-ORD-01` (Q1 Wards vẫn trả phường Cầu Giấy & `POST /shipping/fee` → `404`), `TC-ORD-06` (`204` thay vì `400`), `TC-POS-03` (`400` thay vì `404`), `TC-SEC-02A` (thiếu token `customer`). | Backend Render đang chạy commit cũ `dc56926` *(lưu ý thêm: `test_qa_suite.py` gọi `/shipping/fee` thay vì `/shipping/calculate-fee` của `ShippingController.java:280`)*. |
| **3.1. `P0-01` Login 3 tài khoản mẫu** | **FAIL (`customer`)** | `admin@demopick.vn`: `HTTP 200` (`3,355ms`); `staff@demopick.vn`: `HTTP 200` (`903ms`); **`customer@demopick.vn / customer123`: `HTTP 401`** (`1,722ms`). | Render chưa chạy `DataInitializer` mới của `cd00044`. |
| **3.2. `P0-03` Lịch `TimeSlot` hôm nay + 7 ngày (`16/12` – `23/12/2026`)** | **PASS (hiện tại)** | Cả 8 ngày `2026-12-16` → `2026-12-23` đều trả `HTTP 200`, `8` sân, **`136` slot/ngày** (`285ms – 3,500ms`). | Container Render khởi động lại hôm nay đã bù lịch; vẫn cần push `cd00044` để có `@Scheduled` + on-demand tự bù lâu dài. |
| **3.3. `P0-07` Chặn Google OAuth Takeover** | **FAIL (Chưa vá trên Live)** | `POST /api/v1/auth/google` với `{"email":"admin@demopick.vn"}` (không có token) vẫn trả **`HTTP 200` + phát JWT `role: "admin"`** (`209ms`). | Render vẫn đang chạy `AuthService` cũ trước `cd00044`. |
| **3.4. `P0-08` Chặn chữ ký MoMo HMAC giả `0000...`** | **FAIL (Chưa vá trên Live)** | `POST /api/v1/webhooks/payment/momo` với chữ ký `0000...` vẫn trả **`HTTP 204 No Content`** (`1,605ms`, kỳ vọng `HTTP 400`). | Render vẫn đang chạy `MoMoWebhookController` / `OrderService` cũ trước `cd00044`. |
| **3.5. `P1-05` RBAC 3 cấp, SSE `/chat/stream` & `/orders/{code}`** | **FAIL (Một phần)** | `STAFF GET /admin/courts/live-status`: `200`; `STAFF GET /admin/reports/revenue` & `/admin/users`: `403` (PASS).<br>**NHƯNG:** `STAFF PUT /admin/settings/vietqr` (payload giữ nguyên hiện trạng): **`HTTP 200`** (kỳ vọng `403`); `ANON GET /orders/ORD-NONEXISTENT-999`: **`HTTP 404`** (kỳ vọng `401`); `ANON GET /chat/stream`: `HTTP 500` (`HttpMediaTypeNotAcceptableException` do `Accept: application/json`); `CUSTOMER` chưa kiểm tra được do `P0-01` `401`. | Render vẫn đang chạy `SecurityConfig` & `OrderController` cũ trước `cd00044`. |
| **3.6. `P1-04` Voucher còn hạn `2027-12-31`** | **FAIL (Hạn cũ)** | `GET /api/v1/vouchers` trả `3` mã (`PICKLEBALL10`, `FREESHIP`, `WELCOME2026`), áp mã `HTTP 200` (`-50,000đ`), nhưng **`endDate` vẫn là `2026-12-31`** (chưa gia hạn sang `2027-12-31`). | Render chưa chạy `DataInitializer` mới của `cd00044`. |
| **3.7. `P1-07` GHN `district_id=1442` (Quận 1 TP.HCM)** | **FAIL (Mock cũ)** | `GET /api/v1/shipping/wards?district_id=1442` (`HTTP 200`, `1,203ms`) vẫn trả 5 phường Hà Nội: `['Phường Dịch Vọng', 'Phường Dịch Vọng Hậu', 'Phường Quan Hoa', 'Phường Yên Hòa', 'Phường Trung Hòa']`. | Render vẫn đang chạy `ShippingController` cũ trước `cd00044`. |
| **3.8. `P1-14` Mobile UI `390×844` (Client & Admin trên Trình duyệt Live)** | **FAIL (Bản build cũ)** | • **Client:** `0` lỗi Console/ảnh vỡ, nhưng **không có Mobile Hamburger Menu**, cột tên sân `/booking` vẫn `210px` (`53.8%` màn hình).<br>• **Admin:** `0` lỗi Console, nhưng `<aside>` Sidebar vẫn cố định **`230.4px`** bên trái, ép `<main>` còn **`160px`**, `/pos` bị khóa cuộn dọc ở `844px` không cuộn được xuống Giỏ hàng/Hóa đơn và chỉ hiện `1` nút Header. | Vercel Client & Admin vẫn đang serve bundle cũ (`index-Dz0p_aTo.js` & `index-DXTlMIoQ.js`) trước `cd00044`. |


