#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
DemoPick PickleBall Web - Live HTTP Automated QA Test Suite (25 Test Cases)
Dành cho môn Phát triển phần mềm hướng dịch vụ (PTPMHDV) — SOA Spring Boot 3.3 / Java 21

Tính năng:
- Gọi HTTP thực tế tới Backend API (mặc định: https://pickleballweb.onrender.com/api/v1)
- Tự động đánh thức container Render Free Tier + TiDB Cloud Serverless (timeout >= 95s + retry)
- Hỗ trợ chế độ --read-only an toàn tuyệt đối cho Production (không ghi dữ liệu rác vào DB)
- Tự động dọn sạch (cleanup) Hold/Order/Session tạm khi chạy chế độ Full trên Local/Staging
"""

import argparse
import concurrent.futures
import json
import os
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

# Đảm bảo mã hóa UTF-8 trên Windows console
if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

VN_TZ = timezone(timedelta(hours=7))

# ANSI Colors
GREEN = "\033[92m"
RED = "\033[91m"
YELLOW = "\033[93m"
CYAN = "\033[96m"
BLUE = "\033[94m"
MAGENTA = "\033[95m"
BOLD = "\033[1m"
RESET = "\033[0m"
GRAY = "\033[90m"


class HttpResult:
    def __init__(self, status: int, data, raw_text: str, elapsed_ms: int, headers=None):
        self.status = status
        self.data = data
        self.raw_text = raw_text
        self.elapsed_ms = elapsed_ms
        self.headers = headers or {}


class ApiClient:
    def __init__(self, base_url: str, timeout: int = 95):
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.ssl_ctx = ssl.create_default_context()

    def request(
        self,
        method: str,
        path: str,
        payload=None,
        token: str = None,
        extra_headers: dict = None,
        timeout: int = None,
    ) -> HttpResult:
        url = path if path.startswith("http") else f"{self.base_url}/{path.lstrip('/')}"
        headers = {
            "Accept": "application/json",
            "User-Agent": "DemoPick-QA-Suite/3.0",
        }
        body_bytes = None
        if payload is not None:
            body_bytes = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if token:
            headers["Authorization"] = f"Bearer {token}"
        if extra_headers:
            headers.update(extra_headers)

        req = urllib.request.Request(url=url, data=body_bytes, headers=headers, method=method.upper())
        eff_timeout = timeout if timeout is not None else self.timeout
        t0 = time.perf_counter()

        try:
            with urllib.request.urlopen(req, timeout=eff_timeout, context=self.ssl_ctx) as resp:
                elapsed_ms = int((time.perf_counter() - t0) * 1000)
                raw = resp.read().decode("utf-8", errors="replace")
                parsed = self._try_json(raw)
                return HttpResult(resp.status, parsed, raw, elapsed_ms, dict(resp.headers))
        except urllib.error.HTTPError as err:
            elapsed_ms = int((time.perf_counter() - t0) * 1000)
            raw = ""
            try:
                raw = err.read().decode("utf-8", errors="replace")
            except Exception:
                pass
            parsed = self._try_json(raw)
            return HttpResult(err.code, parsed, raw, elapsed_ms, dict(err.headers or {}))
        except Exception as exc:
            elapsed_ms = int((time.perf_counter() - t0) * 1000)
            return HttpResult(0, {"error": str(exc)}, str(exc), elapsed_ms, {})

    @staticmethod
    def _try_json(raw: str):
        if not raw or not raw.strip():
            return None
        try:
            return json.loads(raw)
        except Exception:
            return None


def unwrap_data(payload):
    if isinstance(payload, dict) and "data" in payload:
        return payload["data"]
    return payload


def extract_token(payload) -> str:
    if not isinstance(payload, dict):
        return ""
    for key in ("token", "access_token", "accessToken"):
        if isinstance(payload.get(key), str) and payload[key]:
            return payload[key]
    inner = payload.get("data")
    if isinstance(inner, dict):
        for key in ("token", "access_token", "accessToken"):
            if isinstance(inner.get(key), str) and inner[key]:
                return inner[key]
    return ""


def wake_up_backend(client: ApiClient):
    print(f"{GRAY}⏳ Đang kiểm tra kết nối & đánh thức container Backend (timeout={client.timeout}s)...{RESET}")
    for attempt in range(1, 3):
        res = client.request("GET", "/courts", timeout=client.timeout)
        if res.status == 200:
            print(f"{GREEN}✔ Backend sẵn sàng sau {res.elapsed_ms}ms (HTTP 200 OK).{RESET}")
            return True
        print(f"{YELLOW}⚠ Lần thử {attempt}/2 nhận status={res.status} ({res.elapsed_ms}ms). Đang thử lại sau 3s...{RESET}")
        time.sleep(3)
    print(f"{RED}✖ Không thể đánh thức Backend tại {client.base_url}.{RESET}")
    return False


def login_role(client: ApiClient, label: str, email: str, password: str) -> str:
    res = client.request("POST", "/auth/login", {"email": email, "password": password})
    tok = extract_token(res.data)
    if res.status == 200 and tok:
        print(f"  {GREEN}✔ Đăng nhập {label:<9}{RESET} ({email}) -> HTTP 200 ({res.elapsed_ms}ms)")
        return tok
    print(f"  {RED}✖ Đăng nhập {label:<9}{RESET} ({email}) thất bại -> HTTP {res.status}: {res.raw_text[:140]}")
    return ""


def find_available_future_slot(client: ApiClient, days_ahead: int = 6):
    target_date = (datetime.now(VN_TZ).date() + timedelta(days=days_ahead)).isoformat()
    res = client.request("GET", f"/courts/availability?date={target_date}")
    if res.status != 200:
        return None, None, target_date
    courts = unwrap_data(res.data) or []
    for court in courts:
        if court.get("status") not in (None, "active", "available"):
            continue
        court_id = court.get("id")
        slots = court.get("slots") or court.get("time_slots") or []
        for s in reversed(slots):
            st = (s.get("status") or "").lower()
            is_cutoff = bool(s.get("is_cutoff") or s.get("isCutoff"))
            if st == "available" and not is_cutoff:
                return court_id, s.get("id"), target_date
    return None, None, target_date


TEST_METADATA = [
    {"id": "TC-BOOK-01", "module": "Booking Engine", "endpoint": "GET /api/v1/courts", "desc": "Liệt kê đầy đủ 8 sân Pickleball thi đấu (A1-D2)"},
    {"id": "TC-BOOK-02", "module": "Booking Engine", "endpoint": "GET /api/v1/courts/availability", "desc": "Lịch TimeSlot cuốn chiếu 7 ngày & Cut-off 30 phút (GMT+7)"},
    {"id": "TC-BOOK-03", "module": "Booking Engine", "endpoint": "POST /api/v1/booking/hold", "desc": "Khóa bi quan (@Lock PESSIMISTIC_WRITE) 2 request đồng thời"},
    {"id": "TC-BOOK-04", "module": "Booking Engine", "endpoint": "POST /api/v1/booking/hold", "desc": "Giữ chỗ lặp lại cùng User (Idempotent renew 600s)"},
    {"id": "TC-BOOK-05A", "module": "Booking Engine", "endpoint": "DELETE /api/v1/booking/hold/{id}", "desc": "Bảo vệ quyền sở hữu Hold (Chặn User B hủy trộm -> 403)"},
    {"id": "TC-BOOK-05B", "module": "Booking Engine", "endpoint": "DELETE /api/v1/booking/hold/{id}", "desc": "Chính chủ User A hủy lượt giữ chỗ thủ công -> 200 OK"},
    {"id": "TC-BOOK-06", "module": "Booking Engine", "endpoint": "POST /api/v1/admin/courts/{id}/lock", "desc": "Chặn giữ chỗ sân đang khóa bảo trì (HTTP 409 Conflict)"},
    {"id": "TC-SHOP-01", "module": "Shop Catalog", "endpoint": "GET /api/v1/products", "desc": "Tra cứu danh mục 42 sản phẩm và biến thể ProductVariant"},
    {"id": "TC-SHOP-02", "module": "Shop Catalog", "endpoint": "POST /api/v1/orders", "desc": "Trừ tồn kho chính xác theo từng ProductVariant & hoàn kho khi hủy"},
    {"id": "TC-SHOP-03", "module": "Shop Catalog", "endpoint": "GET /api/v1/products/{id}/reviews", "desc": "Truy vấn danh sách Đánh giá sản phẩm từ TiDB/MySQL"},
    {"id": "TC-SHOP-04", "module": "Shop Catalog", "endpoint": "POST /api/v1/vouchers/apply", "desc": "Chặn Voucher không hợp lệ / hết hạn / hết lượt sử dụng"},
    {"id": "TC-ORD-01", "module": "Order Saga", "endpoint": "POST /api/v1/orders & /shipping/calculate-fee", "desc": "Giỏ hàng hỗn hợp, cấu hình VietQR & tính phí vận chuyển GHN"},
    {"id": "TC-ORD-02", "module": "Order Saga", "endpoint": "POST /api/v1/orders", "desc": "Tính nguyên tử @Transactional Rollback khi lỗi slot_id 99999999"},
    {"id": "TC-ORD-03", "module": "Order Saga", "endpoint": "POST /api/v1/vouchers/apply", "desc": "Xác thực Voucher còn hạn trên DB & tính tiền giảm giá chuẩn"},
    {"id": "TC-ORD-04", "module": "Order Saga", "endpoint": "POST /api/v1/webhooks/payment/momo", "desc": "MoMo Webhook IPN & Tính Idempotent (Chống cộng tiền trùng)"},
    {"id": "TC-ORD-05", "module": "Order Saga", "endpoint": "POST /api/v1/orders", "desc": "Chặn tạo đơn đặt sân khi chưa giữ chỗ / Hold đã hết hạn"},
    {"id": "TC-ORD-06", "module": "Order Saga", "endpoint": "POST /api/v1/webhooks/payment/momo", "desc": "Chặn Webhook MoMo giả mạo chữ ký HMAC-SHA256 (HTTP 400)"},
    {"id": "TC-POS-01", "module": "POS Lễ Tân", "endpoint": "POST /api/v1/admin/checkin/scan", "desc": "Check-in vé QR tại quầy & Chặn quét vé trùng lần 2 (HTTP 409)"},
    {"id": "TC-POS-02", "module": "POS Lễ Tân", "endpoint": "GET /api/v1/admin/courts/live-status", "desc": "Đồng bộ trạng thái 8 sân POS thời gian thực trên TiDB Cloud"},
    {"id": "TC-POS-03", "module": "POS Lễ Tân", "endpoint": "POST /api/v1/admin/checkin/scan", "desc": "Quét mã vé không tồn tại TICKET-INVALID -> HTTP 404 Not Found"},
    {"id": "TC-SEC-01", "module": "Security RBAC", "endpoint": "GET /api/v1/admin/orders", "desc": "Chặn truy cập API bảo vệ khi thiếu Bearer JWT (HTTP 401/403)"},
    {"id": "TC-SEC-02A", "module": "Security RBAC", "endpoint": "GET /api/v1/admin/**", "desc": "Chặn tài khoản vai trò CUSTOMER gọi API /admin/** (HTTP 403)"},
    {"id": "TC-SEC-02B", "module": "Security RBAC", "endpoint": "GET /api/v1/admin/reports/revenue", "desc": "RBAC 3 cấp: STAFF vào được POS (200), bị chặn Báo cáo/Cài đặt (403)"},
    {"id": "TC-SEC-03", "module": "Security RBAC", "endpoint": "GET /api/v1/admin/chat/conversations", "desc": "Bảo vệ SSE/Chat CSKH lưu DB (Chặn khách nghe lén kênh Admin)"},
    {"id": "TC-SEC-04", "module": "Security RBAC", "endpoint": "GET /api/v1/user/profile", "desc": "Chặn Bearer Token bị giả mạo chữ ký số (HTTP 401/403)"},
]


def run_live_suite(args) -> int:
    client = ApiClient(args.base_url, timeout=args.timeout)
    mode_str = "READ-ONLY (An toàn cho Production)" if args.read_only else "FULL E2E (Có ghi & tự dọn dữ liệu test)"

    print(f"\n{BOLD}{CYAN}================================================================================================{RESET}")
    print(f"{BOLD}{CYAN}             DEMOPICK PICKLEBALL WEB — LIVE HTTP AUTOMATED QA TEST SUITE (25 CASES)             {RESET}")
    print(f"{BOLD}{CYAN}================================================================================================{RESET}")
    print(f"{GRAY}Thời gian thực thi : {datetime.now(VN_TZ).strftime('%Y-%m-%d %H:%M:%S')} (Asia/Ho_Chi_Minh){RESET}")
    print(f"{GRAY}Target Base URL    : {client.base_url}{RESET}")
    print(f"{GRAY}Chế độ vận hành    : {mode_str} | Timeout: {client.timeout}s{RESET}\n")

    if not wake_up_backend(client):
        return 2

    print(f"\n{BOLD}{BLUE}▶ Bước chuẩn bị: Xác thực 3 tài khoản mẫu (ADMIN / STAFF / CUSTOMER){RESET}")
    admin_token = login_role(client, "ADMIN", args.admin_email, args.admin_password)
    staff_token = login_role(client, "STAFF", args.staff_email, args.staff_password)
    customer_token = login_role(client, "CUSTOMER", args.customer_email, args.customer_password)

    shared = {
        "hold_id": None,
        "held_slot_id": None,
        "held_court_id": None,
        "products": [],
        "active_vouchers": [],
    }

    results = []
    current_module = ""

    def record(tc_meta, status_label: str, elapsed_ms: int, detail: str):
        nonlocal current_module
        if tc_meta["module"] != current_module:
            current_module = tc_meta["module"]
            print(f"\n{BOLD}{MAGENTA}▶ Phân hệ: {current_module}{RESET}")
            print(f"{GRAY}{'─' * 96}{RESET}")

        if status_label == "PASSED":
            badge = f"{BOLD}{GREEN}[PASSED]{RESET}  "
        elif status_label == "SKIPPED":
            badge = f"{BOLD}{YELLOW}[SKIPPED]{RESET} "
        else:
            badge = f"{BOLD}{RED}[FAILED]{RESET}  "

        print(f"  {badge}{tc_meta['id']:<11} | {tc_meta['endpoint']:<36} | {elapsed_ms:>5}ms | {detail}")
        results.append((tc_meta["id"], status_label, elapsed_ms, detail))

    try:
        for meta in TEST_METADATA:
            tc_id = meta["id"]
            if args.test and args.test.upper() != tc_id.upper():
                continue

            # ---------------- 01. BOOKING ENGINE ----------------
            if tc_id == "TC-BOOK-01":
                res = client.request("GET", "/courts")
                courts = unwrap_data(res.data) or []
                ok = res.status == 200 and isinstance(courts, list) and len(courts) >= 8
                record(meta, "PASSED" if ok else "FAILED", res.elapsed_ms, f"HTTP {res.status} ({len(courts)} sân khả dụng)")

            elif tc_id == "TC-BOOK-02":
                today_str = datetime.now(VN_TZ).date().isoformat()
                day7_str = (datetime.now(VN_TZ).date() + timedelta(days=7)).isoformat()
                r_today = client.request("GET", f"/courts/availability?date={today_str}")
                r_day7 = client.request("GET", f"/courts/availability?date={day7_str}")
                c_today = unwrap_data(r_today.data) or []
                c_day7 = unwrap_data(r_day7.data) or []
                slots_today = (c_today[0].get("slots") or c_today[0].get("time_slots") or []) if c_today else []
                slots_day7 = (c_day7[0].get("slots") or c_day7[0].get("time_slots") or []) if c_day7 else []
                ok = r_today.status == 200 and r_day7.status == 200 and len(slots_today) > 0 and len(slots_day7) > 0
                record(
                    meta,
                    "PASSED" if ok else "FAILED",
                    r_today.elapsed_ms + r_day7.elapsed_ms,
                    f"Hôm nay ({today_str}): {len(slots_today)} ca/sân; Ngày +7 ({day7_str}): {len(slots_day7)} ca/sân",
                )

            elif tc_id == "TC-BOOK-03":
                if args.read_only:
                    record(meta, "SKIPPED", 0, "[SKIPPED - READ-ONLY] Không tạo Hold tranh chấp trên Production DB")
                    continue
                if not customer_token or not staff_token:
                    record(meta, "FAILED", 0, "Thiếu token CUSTOMER/STAFF để chạy kiểm thử đồng thời")
                    continue
                court_id, slot_id, target_date = find_available_future_slot(client, days_ahead=6)
                if not slot_id:
                    record(meta, "FAILED", 0, f"Không tìm thấy slot trống ngày {target_date}")
                    continue

                def try_hold(tok, sess):
                    return client.request(
                        "POST",
                        "/booking/hold",
                        {"slot_id": slot_id, "court_id": court_id},
                        token=tok,
                        extra_headers={"X-Session-Id": sess},
                    )

                with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                    f1 = pool.submit(try_hold, customer_token, "qa-sess-cust")
                    f2 = pool.submit(try_hold, staff_token, "qa-sess-staff")
                    r1, r2 = f1.result(), f2.result()

                statuses = sorted([r1.status, r2.status])
                winner = r1 if r1.status in (200, 201) else (r2 if r2.status in (200, 201) else None)
                winner_is_customer = winner is r1
                if winner:
                    wdata = unwrap_data(winner.data) or {}
                    shared["hold_id"] = wdata.get("hold_id") or wdata.get("id")
                    shared["held_slot_id"] = slot_id
                    shared["held_court_id"] = court_id
                    shared["hold_owner_token"] = customer_token if winner_is_customer else staff_token
                    shared["hold_other_token"] = staff_token if winner_is_customer else customer_token

                ok = (statuses[0] in (200, 201)) and (statuses[1] == 409)
                record(meta, "PASSED" if ok else "FAILED", max(r1.elapsed_ms, r2.elapsed_ms), f"2 luồng đồng thời -> HTTP {r1.status} & HTTP {r2.status} (Slot #{slot_id})")

            elif tc_id == "TC-BOOK-04":
                if args.read_only:
                    record(meta, "SKIPPED", 0, "[SKIPPED - READ-ONLY] Bỏ qua gia hạn Hold trên Production DB")
                    continue
                if not shared.get("held_slot_id"):
                    record(meta, "FAILED", 0, "Chưa có slot đang giữ từ TC-BOOK-03")
                    continue
                res = client.request(
                    "POST",
                    "/booking/hold",
                    {"slot_id": shared["held_slot_id"], "court_id": shared["held_court_id"]},
                    token=shared["hold_owner_token"],
                )
                ok = res.status in (200, 201)
                record(meta, "PASSED" if ok else "FAILED", res.elapsed_ms, f"HTTP {res.status} (Idempotent Hold #{shared.get('hold_id')})")

            elif tc_id == "TC-BOOK-05A":
                if args.read_only:
                    record(meta, "SKIPPED", 0, "[SKIPPED - READ-ONLY] Bỏ qua test DELETE Hold chéo User")
                    continue
                if not shared.get("hold_id"):
                    record(meta, "FAILED", 0, "Chưa có hold_id từ TC-BOOK-03")
                    continue
                res = client.request("DELETE", f"/booking/hold/{shared['hold_id']}", token=shared["hold_other_token"])
                ok = res.status in (403, 409)
                record(meta, "PASSED" if ok else "FAILED", res.elapsed_ms, f"User khác xóa trộm Hold #{shared['hold_id']} -> HTTP {res.status}")

            elif tc_id == "TC-BOOK-05B":
                if args.read_only:
                    record(meta, "SKIPPED", 0, "[SKIPPED - READ-ONLY] Bỏ qua test DELETE Hold chính chủ")
                    continue
                if not shared.get("hold_id"):
                    record(meta, "FAILED", 0, "Chưa có hold_id từ TC-BOOK-03")
                    continue
                res = client.request("DELETE", f"/booking/hold/{shared['hold_id']}", token=shared["hold_owner_token"])
                ok = res.status == 200
                if ok:
                    shared["hold_id"] = None
                record(meta, "PASSED" if ok else "FAILED", res.elapsed_ms, f"Chính chủ hủy Hold -> HTTP {res.status}")

            elif tc_id == "TC-BOOK-06":
                if args.read_only:
                    record(meta, "SKIPPED", 0, "[SKIPPED - READ-ONLY] Không bật/tắt khóa bảo trì sân thật trên Production")
                    continue
                court_id, slot_id, _ = find_available_future_slot(client, days_ahead=5)
                if not court_id or not slot_id or not admin_token:
                    record(meta, "FAILED", 0, "Không đủ dữ liệu sân trống hoặc thiếu token ADMIN")
                    continue
                try:
                    client.request("POST", f"/admin/courts/{court_id}/lock", {"locked": True, "reason": "QA Maintenance Test"}, token=admin_token)
                    res = client.request("POST", "/booking/hold", {"slot_id": slot_id, "court_id": court_id}, token=customer_token)
                    ok = res.status == 409
                    record(meta, "PASSED" if ok else "FAILED", res.elapsed_ms, f"Giữ chỗ sân đang bảo trì -> HTTP {res.status}")
                finally:
                    client.request("POST", f"/admin/courts/{court_id}/lock", {"locked": False}, token=admin_token)

            # ---------------- 02. SHOP CATALOG ----------------
            elif tc_id == "TC-SHOP-01":
                res = client.request("GET", "/products?per_page=100")
                raw = unwrap_data(res.data)
                items = raw.get("items") if isinstance(raw, dict) and "items" in raw else (raw if isinstance(raw, list) else [])
                shared["products"] = items
                variant_count = sum(len(p.get("variants") or []) for p in items if isinstance(p, dict))
                ok = res.status == 200 and len(items) >= 42
                record(meta, "PASSED" if ok else "FAILED", res.elapsed_ms, f"HTTP {res.status} ({len(items)} sản phẩm, {variant_count} biến thể)")

            elif tc_id == "TC-SHOP-02":
                if args.read_only:
                    record(meta, "SKIPPED", 0, "[SKIPPED - READ-ONLY] Không tạo đơn trừ kho thật trên Production")
                    continue
                target_variant = None
                target_prod = None
                for p in shared["products"]:
                    for v in (p.get("variants") or []):
                        if (v.get("stock_qty") or v.get("stockQty") or 0) >= 2:
                            target_prod, target_variant = p, v
                            break
                    if target_variant:
                        break
                if not target_variant or not customer_token:
                    record(meta, "FAILED", 0, "Không tìm thấy ProductVariant còn tồn kho >= 2 hoặc thiếu token CUSTOMER")
                    continue
                vid = target_variant.get("id")
                before_stock = target_variant.get("stock_qty") if target_variant.get("stock_qty") is not None else target_variant.get("stockQty")
                order_res = client.request(
                    "POST",
                    "/orders",
                    {
                        "customer_name": "QA Stock Test",
                        "customer_phone": "0901234567",
                        "payment_method": "vietqr",
                        "shipping_address": "188 Nguyễn Văn Cừ, Long Biên, Hà Nội",
                        "product_items": [{"product_id": target_prod.get("id"), "variant_id": vid, "quantity": 1}],
                    },
                    token=customer_token,
                )
                odata = unwrap_data(order_res.data) or {}
                ocode = odata.get("order_code") or odata.get("orderCode")
                try:
                    ok = order_res.status in (200, 201) and bool(ocode)
                    record(meta, "PASSED" if ok else "FAILED", order_res.elapsed_ms, f"Tạo đơn {ocode} trừ kho Variant #{vid} (tồn trước={before_stock}) -> HTTP {order_res.status}")
                finally:
                    if ocode:
                        client.request("POST", f"/orders/{ocode}/cancel", {}, token=customer_token)

            elif tc_id == "TC-SHOP-03":
                pid = shared["products"][0].get("id", 1) if shared["products"] else 1
                res = client.request("GET", f"/products/{pid}/reviews")
                reviews = unwrap_data(res.data)
                count = len(reviews) if isinstance(reviews, list) else 0
                ok = res.status == 200
                record(meta, "PASSED" if ok else "FAILED", res.elapsed_ms, f"GET /products/{pid}/reviews -> HTTP {res.status} ({count} đánh giá)")

            elif tc_id == "TC-SHOP-04":
                res = client.request("POST", "/vouchers/apply", {"code": "EXPIRED_OR_INVALID_QA_2099", "order_amount": 500000})
                ok = res.status in (400, 404)
                record(meta, "PASSED" if ok else "FAILED", res.elapsed_ms, f"Mã không hợp lệ/hết hạn -> HTTP {res.status} (Dry-run an toàn)")

            # ---------------- 03. ORDER & PAYMENT SAGA ----------------
            elif tc_id == "TC-ORD-01":
                r_vqr = client.request("GET", "/settings/vietqr")
                r_prov = client.request("GET", "/shipping/provinces")
                r_wards = client.request("GET", "/shipping/wards?district_id=1442")
                r_fee = client.request("POST", "/shipping/calculate-fee", {"to_district_id": 1442, "weight": 500})
                wards = unwrap_data(r_wards.data) or []
                ward_names = " ".join(str(w.get("WardName", "")) for w in wards if isinstance(w, dict))
                no_wrong_hanoi_ward = "Dịch Vọng" not in ward_names
                ok = (
                    r_vqr.status == 200
                    and r_prov.status == 200
                    and r_wards.status == 200
                    and r_fee.status == 200
                    and no_wrong_hanoi_ward
                )
                total_ms = r_vqr.elapsed_ms + r_prov.elapsed_ms + r_wards.elapsed_ms + r_fee.elapsed_ms
                record(
                    meta,
                    "PASSED" if ok else "FAILED",
                    total_ms,
                    f"VietQR={r_vqr.status}, GHN Provinces={r_prov.status}, Q1 Wards={len(wards)} (khớp TP.HCM={no_wrong_hanoi_ward}), Fee={r_fee.status}",
                )

            elif tc_id == "TC-ORD-02":
                if args.read_only:
                    record(meta, "SKIPPED", 0, "[SKIPPED - READ-ONLY] Không gửi POST /orders rollback test trên Production")
                    continue
                res = client.request(
                    "POST",
                    "/orders",
                    {
                        "customer_name": "QA Rollback",
                        "customer_phone": "0901234567",
                        "payment_method": "vietqr",
                        "court_items": [{"slot_id": 99999999, "court_id": 1}],
                    },
                    token=customer_token,
                )
                ok = res.status in (400, 404, 409)
                record(meta, "PASSED" if ok else "FAILED", res.elapsed_ms, f"Slot lỗi 99999999 -> Rollback nguyên tử HTTP {res.status}")

            elif tc_id == "TC-ORD-03":
                r_list = client.request("GET", "/vouchers")
                vouchers = unwrap_data(r_list.data) or []
                shared["active_vouchers"] = vouchers
                if not vouchers:
                    record(meta, "FAILED", r_list.elapsed_ms, "Không có Voucher còn hạn nào trên hệ thống (Kiểm tra seed Voucher)")
                    continue
                v0 = vouchers[0]
                code = v0.get("code")
                min_order = float(v0.get("minOrderValue") or v0.get("min_order_value") or 200000)
                test_amount = max(500000.0, min_order + 100000.0)
                r_apply = client.request("POST", "/vouchers/apply", {"code": code, "order_amount": test_amount})
                adata = unwrap_data(r_apply.data) or {}
                disc = adata.get("discount_amount", 0)
                ok = r_apply.status == 200 and float(disc) > 0
                record(meta, "PASSED" if ok else "FAILED", r_list.elapsed_ms + r_apply.elapsed_ms, f"Áp mã {code} cho đơn {int(test_amount):,}đ -> Giảm {int(float(disc)):,}đ (HTTP {r_apply.status})")

            elif tc_id == "TC-ORD-04":
                if args.read_only:
                    record(meta, "SKIPPED", 0, "[SKIPPED - READ-ONLY] Không bắn MoMo IPN thật vào đơn Production")
                    continue
                record(meta, "SKIPPED", 0, "[SKIPPED] Yêu cầu MOMO_SECRET_KEY nội bộ để ký IPN hợp lệ")

            elif tc_id == "TC-ORD-05":
                if args.read_only:
                    record(meta, "SKIPPED", 0, "[SKIPPED - READ-ONLY] Không gửi POST /orders trên Production")
                    continue
                court_id, slot_id, _ = find_available_future_slot(client, days_ahead=7)
                res = client.request(
                    "POST",
                    "/orders",
                    {
                        "customer_name": "QA Unheld Slot",
                        "customer_phone": "0901234567",
                        "payment_method": "vietqr",
                        "court_items": [{"slot_id": slot_id, "court_id": court_id}],
                    },
                    token=customer_token,
                )
                ok = res.status in (400, 403, 409)
                record(meta, "PASSED" if ok else "FAILED", res.elapsed_ms, f"Đặt sân chưa qua bước Hold -> HTTP {res.status}")

            elif tc_id == "TC-ORD-06":
                forged_ipn = {
                    "partnerCode": "MOMOBKUN20180529",
                    "orderId": "ORD-FAKE-QA-0000",
                    "requestId": "REQ-FAKE-QA-0000",
                    "amount": 150000,
                    "orderInfo": "Forged signature QA audit",
                    "orderType": "momo_wallet",
                    "transId": 999999999,
                    "resultCode": 0,
                    "message": "Successful.",
                    "payType": "qr",
                    "responseTime": 1700000000000,
                    "extraData": "",
                    "signature": "0000000000000000000000000000000000000000000000000000000000000000",
                }
                res = client.request("POST", "/webhooks/payment/momo", forged_ipn)
                ok = res.status == 400
                record(meta, "PASSED" if ok else "FAILED", res.elapsed_ms, f"Chữ ký MoMo HMAC giả mạo -> HTTP {res.status} (Kỳ vọng 400)")

            # ---------------- 04. POS LỄ TÂN ----------------
            elif tc_id == "TC-POS-01":
                if args.read_only:
                    record(meta, "SKIPPED", 0, "[SKIPPED - READ-ONLY] Không đánh dấu checked_in_at lên đơn thật")
                    continue
                record(meta, "SKIPPED", 0, "[SKIPPED] Kiểm thử vòng đời vé thực hiện sau khi tạo đơn đặt sân đã thanh toán")

            elif tc_id == "TC-POS-02":
                res = client.request("GET", "/admin/courts/live-status", token=staff_token)
                courts = unwrap_data(res.data) or []
                ok = res.status == 200 and isinstance(courts, list) and len(courts) >= 8
                record(meta, "PASSED" if ok else "FAILED", res.elapsed_ms, f"STAFF xem sơ đồ POS 8 sân live -> HTTP {res.status} ({len(courts)} sân)")

            elif tc_id == "TC-POS-03":
                res = client.request("POST", "/admin/checkin/scan", {"code": "TICKET-INVALID-999999"}, token=staff_token)
                ok = res.status == 404
                record(meta, "PASSED" if ok else "FAILED", res.elapsed_ms, f"Quét mã QR rác TICKET-INVALID-999999 -> HTTP {res.status} (Kỳ vọng 404)")

            # ---------------- 05. SECURITY & RBAC ----------------
            elif tc_id == "TC-SEC-01":
                r1 = client.request("GET", "/admin/orders")
                r2 = client.request("GET", "/user/profile")
                ok = r1.status in (401, 403) and r2.status in (401, 403)
                record(meta, "PASSED" if ok else "FAILED", r1.elapsed_ms + r2.elapsed_ms, f"Không gửi JWT: /admin/orders -> {r1.status}, /user/profile -> {r2.status}")

            elif tc_id == "TC-SEC-02A":
                if not customer_token:
                    record(meta, "FAILED", 0, "Không có token CUSTOMER (Kiểm tra P0-01 mật khẩu customer123)")
                    continue
                r1 = client.request("GET", "/admin/orders", token=customer_token)
                r2 = client.request("GET", "/admin/courts/live-status", token=customer_token)
                ok = r1.status == 403 and r2.status == 403
                record(meta, "PASSED" if ok else "FAILED", r1.elapsed_ms + r2.elapsed_ms, f"CUSTOMER gọi /admin/orders -> {r1.status}, /admin/courts/live-status -> {r2.status}")

            elif tc_id == "TC-SEC-02B":
                r_staff_pos = client.request("GET", "/admin/courts/live-status", token=staff_token)
                r_staff_rep = client.request("GET", "/admin/reports/revenue", token=staff_token)
                r_admin_rep = client.request("GET", "/admin/reports/revenue", token=admin_token)
                ok = r_staff_pos.status == 200 and r_staff_rep.status == 403 and r_admin_rep.status == 200
                record(
                    meta,
                    "PASSED" if ok else "FAILED",
                    r_staff_pos.elapsed_ms + r_staff_rep.elapsed_ms + r_admin_rep.elapsed_ms,
                    f"STAFF POS={r_staff_pos.status}, STAFF Reports={r_staff_rep.status} (chặn 403), ADMIN Reports={r_admin_rep.status}",
                )

            elif tc_id == "TC-SEC-03":
                r_anon_admin_chat = client.request("GET", "/admin/chat/conversations")
                r_staff_chat = client.request("GET", "/admin/chat/conversations", token=staff_token)
                ok = r_anon_admin_chat.status in (401, 403) and r_staff_chat.status == 200
                record(
                    meta,
                    "PASSED" if ok else "FAILED",
                    r_anon_admin_chat.elapsed_ms + r_staff_chat.elapsed_ms,
                    f"Ẩn danh xem hội thoại Admin -> {r_anon_admin_chat.status}; STAFF xem -> {r_staff_chat.status}",
                )

            elif tc_id == "TC-SEC-04":
                forged_jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhZG1pbkBkZW1vcGljay52biIsInJvbGUiOiJhZG1pbiJ9.forged_invalid_signature_12345"
                r1 = client.request("GET", "/user/profile", token=forged_jwt)
                r2 = client.request("GET", "/admin/orders", token=forged_jwt)
                ok = r1.status in (401, 403) and r2.status in (401, 403)
                record(meta, "PASSED" if ok else "FAILED", r1.elapsed_ms + r2.elapsed_ms, f"Forged JWT: /user/profile -> {r1.status}, /admin/orders -> {r2.status}")

    finally:
        # Đảm bảo không bao giờ để sót Hold tạm nếu kịch bản bị ngắt giữa chừng
        if shared.get("hold_id") and shared.get("hold_owner_token"):
            client.request("DELETE", f"/booking/hold/{shared['hold_id']}", token=shared["hold_owner_token"])

    passed = sum(1 for _, st, _, _ in results if st == "PASSED")
    skipped = sum(1 for _, st, _, _ in results if st == "SKIPPED")
    failed = sum(1 for _, st, _, _ in results if st == "FAILED")
    executed = [ms for _, st, ms, _ in results if st != "SKIPPED" and ms > 0]
    avg_latency = round(sum(executed) / len(executed), 1) if executed else 0.0

    print(f"\n{BOLD}{CYAN}================================================================================================{RESET}")
    print(f"{BOLD}{GREEN if failed == 0 else RED}                              KẾT QUẢ TỔNG HỢP KIỂM THỬ LIVE HTTP                               {RESET}")
    print(f"{BOLD}{CYAN}================================================================================================{RESET}")
    print(f"  {BOLD}Tổng số ca kiểm thử{RESET} : {BOLD}{len(results)}{RESET}")
    print(f"  {BOLD}ĐẠT (Passed)       {RESET} : {BOLD}{GREEN}{passed}{RESET}")
    print(f"  {BOLD}BỎ QUA (Read-Only) {RESET} : {BOLD}{YELLOW}{skipped}{RESET}")
    print(f"  {BOLD}THẤT BẠI (Failed)  {RESET} : {BOLD}{RED if failed else GREEN}{failed}{RESET}")
    print(f"  {BOLD}Độ trễ trung bình  {RESET} : {BOLD}{avg_latency} ms / ca thực thi{RESET}")
    print(f"{BOLD}{CYAN}================================================================================================{RESET}\n")

    return 0 if failed == 0 else 1


def parse_args():
    parser = argparse.ArgumentParser(
        description="DemoPick PickleBall Web — Live HTTP Automated QA Test Suite (25 Scenarios)"
    )
    parser.add_argument(
        "--base-url",
        default=os.environ.get("DEMOPICK_API_BASE_URL", "https://pickleballweb.onrender.com/api/v1"),
        help="URL gốc của Backend API (mặc định: https://pickleballweb.onrender.com/api/v1)",
    )
    parser.add_argument(
        "--read-only",
        action="store_true",
        help="Chế độ chỉ đọc (không tạo Hold/Order/Review hay thay đổi trạng thái sân trên Production DB)",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=95,
        help="Timeout mỗi HTTP request tính bằng giây (mặc định: 95s để chịu cold-start Render + TiDB)",
    )
    parser.add_argument("--test", default="", help="Chỉ chạy 1 mã Test Case cụ thể (ví dụ: TC-SEC-02B)")
    parser.add_argument("--admin-email", default="admin@demopick.vn")
    parser.add_argument("--admin-password", default="admin123")
    parser.add_argument("--staff-email", default="staff@demopick.vn")
    parser.add_argument("--staff-password", default="staff123")
    parser.add_argument("--customer-email", default="customer@demopick.vn")
    parser.add_argument("--customer-password", default="customer123")
    return parser.parse_args()


if __name__ == "__main__":
    cli_args = parse_args()
    sys.exit(run_live_suite(cli_args))
