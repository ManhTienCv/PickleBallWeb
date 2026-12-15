# DemoPick — Nền tảng Đặt sân Pickleball, Thương mại Điện tử & POS Quản lý Vận hành Hướng Dịch vụ (SOA)

**DemoPick** là hệ thống quản lý cụm sân Pickleball kết hợp thương mại điện tử đa kênh và quầy thu ngân POS toàn diện, được xây dựng cho học phần **Phát triển Phần mềm Hướng Dịch vụ (SOA / PTPMHDV)**.

Hệ thống kết hợp **Cổng Khách hàng Đặt sân & Mua sắm (`demopick-client`)**, **Cổng Quản trị & Quầy Lễ tân POS độc lập (`demopick-admin`)** cùng **Backend Hướng Dịch vụ Spring Boot 3 / Java 21 (`PickleBall-SpringBoot`)** phân rã theo 6 miền dịch vụ nghiệp vụ (`booking`, `shop`, `order`, `user`, `report`, `chat`). Nền tảng giải quyết bài toán chống đặt trùng ca sân đồng thời bằng khóa bi quan InnoDB (`@Lock(PESSIMISTIC_WRITE)`), xử lý giao dịch nguyên tử cho **Giỏ hàng Hỗn hợp** (Vé sân + Dụng cụ thể thao) và tích hợp đa dịch vụ ngoài (**MoMo Payment HMAC-SHA256**, **VietQR**, **Giao Hàng Nhanh GHN**, **Brevo/SMTP Email OTP**, **Google OAuth 2.0**).

---

## 1. Kiến trúc Tổng thể (3 Dịch vụ Ứng dụng + MySQL/TiDB & Hệ sinh thái Tích hợp SOA)

| Dịch vụ / Workspace | Công nghệ cốt lõi | Cổng mặc định | Chức năng chính |
|---|---|---:|---|
| **Customer Portal & Booking** (`demopick-client`) | React 18, TypeScript, Vite, Tailwind CSS, Radix/Shadcn UI, Zustand, TanStack Query, Framer Motion | `5173` | Đặt sân trực quan theo khung giờ (`05:00–22:00`, quy tắc cut-off `30 phút`), giữ chỗ tạm thời `10 phút` có đồng hồ đếm ngược, cửa hàng `42` sản phẩm & biến thể, giỏ hàng hỗn hợp (Vé sân + Vợt/Phụ kiện), áp mã Voucher, tính phí giao hàng GHN, thanh toán **MoMo / VietQR / COD**, xuất vé QR/Barcode check-in và quản lý hồ sơ cá nhân độc lập theo từng tài khoản. |
| **Admin & Receptionist POS** (`demopick-admin`) | React 18, TypeScript, Vite, Tailwind CSS, Radix/Shadcn UI, Recharts, TanStack Query, Vitest | `5174` | Cổng điều hành tách riêng bảo vệ bằng RBAC (`ADMIN` / `STAFF`): Sơ đồ `8` sân thời gian thực (`A1–D2`), quầy **POS Lễ tân** (mở sân khách vãng lai, gia hạn `+15p / +30p / +1h`, gọi đồ uống gộp vào bill sân, trả sân chốt bill & in hóa đơn, quét vé QR check-in chống quét trùng), quản lý tồn kho biến thể, đơn hàng, đối soát thanh toán, Voucher, Chat CSKH và báo cáo BI doanh thu. |
| **SOA Backend API** (`PickleBall-SpringBoot`) | Java 21, Spring Boot `3.3.4`, Spring Security + JWT (`jjwt 0.12.6`), Spring Data JPA / Hibernate, ZXing QR, Docker | `8080` | Hệ thống RESTful API tại `/api/v1` thiết kế theo kiến trúc **Modular SOA** gồm 6 phân hệ (`booking`, `shop`, `order`, `user`, `report`, `chat`), khóa bi quan cấp dòng `@Lock(PESSIMISTIC_WRITE)` triệt tiêu Race Condition khi giữ chỗ, đảm bảo tính nguyên tử Transaction Rollback cho đơn hỗn hợp, xác thực Webhook MoMo Idempotent và tự động seed dữ liệu qua `DataInitializer`. |
| **Cơ sở dữ liệu Quan hệ** | MySQL `8.0` (InnoDB) / TiDB Cloud Serverless | `3306` / `4000` | Lưu trữ phân quyền người dùng, `8` sân tiêu chuẩn & VIP (`A1–A2`, `B1–B2`, `C1–C2`, `D1–D2`), lịch `TimeSlot` tự động cho 7 ngày kế tiếp, phiên giữ chỗ `Hold`, danh mục `42` sản phẩm & biến thể `ProductVariant`, đơn hàng, giao dịch thanh toán, đánh giá, Voucher và lịch sử hội thoại CSKH. |
| **Dịch vụ Tích hợp Ngoài (External SOA)** | MoMo Gateway, VietQR, GHN Express API, Brevo REST API / SMTP, Google OAuth 2.0 | `HTTPS (443)` | Cổng thanh toán ví điện tử & IPN Webhook chữ ký `HMAC-SHA256`, tạo mã QR chuyển khoản ngân hàng tự động, tra cứu địa giới hành chính & tính cước vận chuyển thực tế GHN, gửi email OTP xác thực qua HTTPS Port 443 và đăng nhập nhanh bằng tài khoản Google. |

---

## 2. Cấu trúc Thư mục Monorepo

```text
PickleBallWeb/
├── demopick-client/             # Giao diện Khách hàng Đặt sân & E-Commerce (cổng 5173, proxy /api -> 8080)
├── demopick-admin/              # Cổng Quản trị & Quầy Lễ tân POS độc lập (cổng 5174, proxy /api -> 8080)
├── PickleBall-SpringBoot/       # Backend Hướng Dịch vụ Spring Boot 3.3 + Java 21 (cổng 8080, Docker multi-stage)
│   ├── src/main/java/com/demopick/pickleball/
│   │   ├── common/              # Chuẩn hóa ApiResponse, GlobalExceptionHandler, EmailService, DataInitializer
│   │   ├── security/            # Spring Security, JwtTokenProvider, JwtAuthenticationFilter, phân quyền RBAC
│   │   └── modules/             # 6 miền dịch vụ nghiệp vụ: booking, shop, order, user, report, chat
│   ├── src/main/resources/      # Cấu hình application.properties & dữ liệu gốc data/catalog.json
│   └── Dockerfile               # Đóng gói container 2 giai đoạn (Maven JDK 21 Alpine -> Temurin JRE 21 Alpine)
├── render.yaml                  # Cấu hình Infrastructure-as-Code triển khai Backend lên Render
├── DEPLOYMENT_GUIDE.md          # Tài liệu triển khai Cloud thực tế (TiDB Cloud + Render + Vercel)
├── test_qa_suite.py             # Bộ 25 kịch bản kiểm thử tự động (Booking, Shop, Order Saga, POS, Security RBAC)
└── package.json                 # Scripts gốc điều phối chạy đồng thời 3 dịch vụ bằng Concurrently
```

---

## 3. Hướng dẫn Cài đặt Ban đầu (Làm 1 lần)

### Bước 1: Yêu cầu Môi trường
- **Java JDK `21`** và **Apache Maven `3.9+`**
- **Node.js `>= 18`** (khuyến nghị `Node.js 20 LTS`)
- **MySQL `8.0+`** chạy cục bộ tại cổng `3306` (hoặc cụm **TiDB Cloud Serverless** cổng `4000`)

### Bước 2: Khởi tạo Cơ sở dữ liệu & Cấu hình Môi trường
Tạo cơ sở dữ liệu trống trên MySQL:

```sql
CREATE DATABASE IF NOT EXISTS demopick_main
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```

Thiết lập các biến môi trường kết nối CSDL (hoặc kiểm tra giá trị mặc định trong `PickleBall-SpringBoot/src/main/resources/application.properties`):

```powershell
$env:DB_HOST="127.0.0.1"
$env:DB_PORT="3306"
$env:DB_DATABASE="demopick_main"
$env:DB_USERNAME="root"
$env:DB_PASSWORD="<mat-khau-mysql-cua-ban>"
```

### Bước 3: Cài đặt Thư viện Node cho Monorepo & 2 Cổng Giao diện
```powershell
npm install
cd demopick-client; npm install; cd ..
cd demopick-admin; npm install; cd ..
```

> **Tự động khởi tạo dữ liệu mẫu (`DataInitializer`):** Ngay khi Backend Spring Boot kết nối MySQL lần đầu, Hibernate tự động đồng bộ lược đồ bảng (`ddl-auto=update`) và nạp sẵn 3 tài khoản phân quyền mẫu, `8` sân thi đấu (`A1–D2`), toàn bộ khung giờ `TimeSlot` trong 7 ngày tới cùng `42` sản phẩm dụng cụ & đồ uống POS từ `catalog.json`.

---

## 4. Khởi chạy Hệ thống Cục bộ (Khuyên dùng: 1 Lệnh Duy nhất)

Đảm bảo dịch vụ **MySQL 8.0** đã hoạt động trên máy.

### Cách 1 (Khuyên dùng) — Chạy đồng thời cả 3 dịch vụ bằng 1 lệnh duy nhất

Mở **1 cửa sổ PowerShell / Terminal** tại thư mục gốc dự án rồi chạy:

```powershell
npm run dev
```

- Lệnh sử dụng `concurrently` khởi chạy song song cả 3 tiến trình với nhãn màu tách biệt: **`BOOT`** (`:8080`), **`CLIENT`** (`:5173`) và **`ADMIN`** (`:5174`).
- **Tắt toàn bộ hệ thống:** nhấn **`Ctrl + C`** ngay trong cửa sổ Terminal để dừng đồng bộ cả 3 dịch vụ (`-k`).

### Cách 2 — Chạy rời từng Terminal (Khi cần debug riêng từng dịch vụ)

1. **Terminal 1 — SOA Backend Spring Boot 3 (Cổng `8080`):**
   ```powershell
   npm run dev:backend
   # Kiểm tra API danh sách sân:      http://localhost:8080/api/v1/courts
   # Kiểm tra API danh mục sản phẩm:  http://localhost:8080/api/v1/products
   ```
2. **Terminal 2 — Cổng Khách hàng Đặt sân & Mua sắm (Cổng `5173`):**
   ```powershell
   npm run dev:client
   # Trang chủ:             http://localhost:5173
   # Đặt sân trực tuyến:    http://localhost:5173/booking
   # Cửa hàng dụng cụ:      http://localhost:5173/products
   ```
3. **Terminal 3 — Cổng Quản trị & Quầy POS Lễ tân (Cổng `5174`):**
   ```powershell
   npm run dev:admin
   # Cổng Admin & Quầy POS: http://localhost:5174
   ```

---

## 5. Tài khoản Demo Mặc định (Tự động nạp khi khởi chạy Backend)

| Vai trò | Email | Mật khẩu | Phạm vi truy cập |
|---|---|---|---|
| **Quản trị viên (`admin`)** | `admin@demopick.vn` | `admin123` | Toàn quyền quản trị trên `http://localhost:5174` (Dashboard KPI, Báo cáo BI doanh thu, Quản lý người dùng, Tồn kho, Sơ đồ sân, POS, Đơn hàng, Thanh toán, Voucher, Chat CSKH) và toàn bộ tính năng trên `http://localhost:5173`. |
| **Lễ tân / Nhân viên (`staff`)** | `staff@demopick.vn` | `staff123` | Đăng nhập cổng vận hành `http://localhost:5174` phục vụ trực quầy: Sơ đồ sân thời gian thực, mở sân khách vãng lai, gia hạn giờ chơi, gọi nước gộp bill, chốt hóa đơn POS, quét vé QR check-in và hỗ trợ khách hàng (bị chặn `403` ở phân hệ Báo cáo quản trị cấp cao). |
| **Khách hàng (`customer`)** | `customer@demopick.vn` | `customer123` | Đặt sân giữ chỗ `10 phút`, mua sắm vợt/phụ kiện, thanh toán giỏ hàng hỗn hợp, lưu sổ địa chỉ, theo dõi đơn hàng và vé QR trên `http://localhost:5173` (bị chặn `403` trên toàn bộ nhánh API `/api/v1/admin/**`). |

---

## 6. Câu lệnh Kiểm định, Đóng gói & Kiểm thử Tự động

```powershell
# Đóng gói Production trọn bộ 3 dịch vụ (Spring Boot JAR + Vite Bundle cho Client & Admin)
npm run build

# Đóng gói riêng file JAR Backend Spring Boot (bỏ qua test đơn vị khi build nhanh)
npm run build:backend

# Kiểm tra chuẩn mã nguồn ESLint & kiểu TypeScript trên 2 cổng Frontend
cd demopick-client; npm run lint; cd ..
cd demopick-admin; npm run lint; cd ..

# Chạy bộ Unit Tests trên cổng Admin bằng Vitest
cd demopick-admin; npm test; cd ..

# Chạy bộ 25 kịch bản QA tự động (Khóa bi quan chống đặt trùng, Giỏ hàng hỗn hợp, MoMo HMAC-SHA256, POS QR, RBAC)
python test_qa_suite.py
```

---

## 7. Tài liệu Triển khai & Điểm cuối Dịch vụ

- **Cổng Khách hàng (Local):** `http://localhost:5173`
- **Cổng Quản trị & Quầy POS (Local):** `http://localhost:5174`
- **REST API Gốc (`PickleBall-SpringBoot`):** `http://localhost:8080/api/v1`
- **Hướng dẫn Triển khai Cloud (Vercel + Render Docker + TiDB Cloud):** Xem chi tiết tại [`DEPLOYMENT_GUIDE.md`](./DEPLOYMENT_GUIDE.md)
- **Thông tin Ví & Thẻ Kiểm thử MoMo Sandbox:** Xem chi tiết tại [`THONG_TIN_THANH_TOAN_MOMO_TEST.md`](./THONG_TIN_THANH_TOAN_MOMO_TEST.md)
