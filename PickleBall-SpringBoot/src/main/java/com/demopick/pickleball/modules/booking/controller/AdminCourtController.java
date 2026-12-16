package com.demopick.pickleball.modules.booking.controller;

import com.demopick.pickleball.common.dto.ApiResponse;
import com.demopick.pickleball.common.exception.ApiException;
import com.demopick.pickleball.modules.booking.entity.Court;
import com.demopick.pickleball.modules.booking.entity.TimeSlot;
import com.demopick.pickleball.modules.booking.repository.CourtRepository;
import com.demopick.pickleball.modules.booking.repository.TimeSlotRepository;
import com.demopick.pickleball.modules.booking.service.BookingService;
import com.demopick.pickleball.modules.order.entity.Order;
import com.demopick.pickleball.modules.order.entity.OrderItem;
import com.demopick.pickleball.modules.order.repository.OrderRepository;
import com.demopick.pickleball.modules.order.service.OrderService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

@RestController
public class AdminCourtController {

    private final BookingService bookingService;
    private final CourtRepository courtRepository;
    private final TimeSlotRepository timeSlotRepository;
    private final OrderRepository orderRepository;
    private final OrderService orderService;
    private final ObjectMapper objectMapper;

    public AdminCourtController(
            BookingService bookingService,
            CourtRepository courtRepository,
            TimeSlotRepository timeSlotRepository,
            OrderRepository orderRepository,
            OrderService orderService,
            ObjectMapper objectMapper
    ) {
        this.bookingService = bookingService;
        this.courtRepository = courtRepository;
        this.timeSlotRepository = timeSlotRepository;
        this.orderRepository = orderRepository;
        this.orderService = orderService;
        this.objectMapper = objectMapper;
    }

    private double defaultRateForCourt(Court c) {
        boolean isVip = (c.getName() != null && c.getName().toUpperCase().contains("VIP"))
                || (c.getCode() != null && (c.getCode().startsWith("C") || c.getCode().contains("_C")));
        int hour = LocalTime.now(BookingService.VN_ZONE).getHour();
        boolean isPeak = hour >= 17;
        if (isVip) {
            return isPeak ? 220000.0 : 180000.0;
        }
        return isPeak ? 180000.0 : 140000.0;
    }

    @GetMapping("/api/v1/admin/courts")
    public ResponseEntity<ApiResponse<List<Court>>> getAdminCourts() {
        List<Court> courts = bookingService.getAllCourts();
        return ResponseEntity.ok(ApiResponse.success(courts, "Lấy danh sách sân quản trị thành công."));
    }

    @GetMapping("/api/v1/admin/courts/live-status")
    public ResponseEntity<ApiResponse<List<Map<String, Object>>>> getLiveStatus() {
        LocalDate today = LocalDate.now(BookingService.VN_ZONE);
        LocalTime nowTime = LocalTime.now(BookingService.VN_ZONE);
        List<Court> courts = bookingService.getAllCourts();
        List<TimeSlot> todaySlots = timeSlotRepository.findByDateOrderByStartTimeAsc(today);

        List<Map<String, Object>> liveList = courts.stream().map(c -> {
            Map<String, Object> map = new HashMap<>();
            map.put("id", c.getId());
            map.put("court_id", c.getId());
            map.put("name", c.getName());
            map.put("court_name", c.getName());
            map.put("code", c.getCode());
            map.put("court_code", c.getCode());
            map.put("surface_type", c.getSurfaceType() != null ? c.getSurfaceType() : "Tiêu Chuẩn Pro");

            double rate = c.getLiveHourlyRate() != null
                    ? c.getLiveHourlyRate().doubleValue()
                    : defaultRateForCourt(c);
            map.put("hourly_rate", rate);

            String dbStatus = c.getStatus() != null ? c.getStatus().trim().toLowerCase() : "active";
            boolean inMaintenance = "maintenance".equals(dbStatus) || "locked".equals(dbStatus);
            boolean hasLiveSession = "in_use".equals(dbStatus) || c.getLiveSessionStartedAt() != null;

            TimeSlot currentBookedSlot = todaySlots.stream()
                    .filter(ts -> c.getId().equals(ts.getCourtId())
                            && "booked".equalsIgnoreCase(ts.getStatus())
                            && ts.getStartTime() != null && ts.getEndTime() != null
                            && !nowTime.isBefore(ts.getStartTime())
                            && nowTime.isBefore(ts.getEndTime()))
                    .findFirst()
                    .orElse(null);

            String liveStatus;
            String statusLabel;
            if (inMaintenance) {
                liveStatus = "maintenance";
                statusLabel = "BẢO TRÌ";
            } else if (hasLiveSession) {
                liveStatus = "in_use";
                statusLabel = "ĐANG CHƠI";
            } else if (currentBookedSlot != null) {
                liveStatus = "booked";
                statusLabel = "ĐÃ ĐẶT ONLINE";
            } else {
                liveStatus = "available";
                statusLabel = "TRỐNG";
            }

            map.put("status", liveStatus);
            map.put("status_label", statusLabel);
            map.put("is_in_use", "in_use".equals(liveStatus));
            map.put("session_id", hasLiveSession ? c.getId() : null);
            map.put("customer_name", c.getLiveSessionCustomer());
            map.put("customer_phone", c.getLiveSessionPhone());
            map.put("started_at", c.getLiveSessionStartedAt() != null ? c.getLiveSessionStartedAt().toString() : null);
            map.put("start_time", c.getLiveSessionStartedAt() != null
                    ? c.getLiveSessionStartedAt().format(DateTimeFormatter.ofPattern("HH:mm"))
                    : null);
            map.put("duration_minutes", c.getLiveSessionDuration() != null ? c.getLiveSessionDuration() : 60);
            map.put("available_minutes_until_next", 180);

            List<Map<String, Object>> tabItems = Collections.emptyList();
            if (c.getLiveTabJson() != null && !c.getLiveTabJson().isBlank()) {
                try {
                    tabItems = objectMapper.readValue(c.getLiveTabJson(), List.class);
                } catch (Exception ignored) {}
            }
            map.put("tab_items", tabItems);
            return map;
        }).toList();

        return ResponseEntity.ok(ApiResponse.success(liveList, "Lấy trạng thái sân trực tiếp thành công."));
    }

    @PostMapping("/api/v1/admin/courts/{courtId}/lock")
    @Transactional
    public ResponseEntity<ApiResponse<Map<String, Object>>> lockCourt(
            @PathVariable Long courtId,
            @RequestBody(required = false) Map<String, Object> payload
    ) {
        Court court = bookingService.getCourtById(courtId);
        String requested = (payload != null && payload.get("status") != null)
                ? String.valueOf(payload.get("status")).trim().toLowerCase()
                : "maintenance";
        String newStatus = ("active".equals(requested) || "available".equals(requested) || "unlock".equals(requested))
                ? "active"
                : "maintenance";

        court.setStatus(newStatus);
        if ("maintenance".equals(newStatus)) {
            court.setLiveSessionCustomer(null);
            court.setLiveSessionPhone(null);
            court.setLiveSessionStartedAt(null);
            court.setLiveSessionDuration(null);
            court.setLiveHourlyRate(null);
            court.setLiveTabJson(null);
        }
        courtRepository.save(court);

        Map<String, Object> result = new HashMap<>();
        result.put("id", court.getId());
        result.put("status", court.getStatus());
        result.put("name", court.getName());
        return ResponseEntity.ok(ApiResponse.success(result,
                "maintenance".equals(newStatus) ? "Đã khóa bảo trì sân trên hệ thống." : "Đã mở khóa sân hoạt động trở lại."));
    }

    @PostMapping("/api/v1/admin/courts/{courtId}/start-session")
    @Transactional
    public ResponseEntity<ApiResponse<Map<String, Object>>> startSession(
            @PathVariable Long courtId,
            @RequestBody(required = false) Map<String, Object> payload
    ) {
        Court court = bookingService.getCourtById(courtId);
        if ("maintenance".equalsIgnoreCase(court.getStatus())) {
            throw new ApiException("Sân đang ở chế độ bảo trì, vui lòng mở khóa sân trước.", HttpStatus.CONFLICT);
        }

        LocalDateTime now = LocalDateTime.now(BookingService.VN_ZONE);
        String customerName = (payload != null && payload.get("customer_name") != null && !String.valueOf(payload.get("customer_name")).isBlank())
                ? String.valueOf(payload.get("customer_name")).trim()
                : "Khách vãng lai";
        String customerPhone = (payload != null && payload.get("customer_phone") != null)
                ? String.valueOf(payload.get("customer_phone")).trim()
                : "";
        int duration = 60;
        if (payload != null && payload.get("duration_minutes") != null) {
            try { duration = Math.max(15, Integer.parseInt(String.valueOf(payload.get("duration_minutes")))); } catch (Exception ignored) {}
        }
        double rate = defaultRateForCourt(court);
        if (payload != null && payload.get("hourly_rate") != null) {
            try { rate = Double.parseDouble(String.valueOf(payload.get("hourly_rate"))); } catch (Exception ignored) {}
        }

        court.setStatus("in_use");
        court.setLiveSessionCustomer(customerName);
        court.setLiveSessionPhone(customerPhone);
        court.setLiveSessionStartedAt(now);
        court.setLiveSessionDuration(duration);
        court.setLiveHourlyRate(BigDecimal.valueOf(rate));
        court.setLiveTabJson("[]");
        courtRepository.save(court);

        Map<String, Object> result = new HashMap<>();
        result.put("session_id", court.getId());
        result.put("court_id", court.getId());
        result.put("court_name", court.getName());
        result.put("customer_name", customerName);
        result.put("customer_phone", customerPhone);
        result.put("duration_minutes", duration);
        result.put("hourly_rate", rate);
        result.put("status", "in_use");
        result.put("started_at", now.toString());
        result.put("start_time", now.format(DateTimeFormatter.ofPattern("HH:mm")));
        return ResponseEntity.ok(ApiResponse.success(result, "Bắt đầu phiên sử dụng sân thành công."));
    }

    @PostMapping("/api/v1/admin/courts/{courtId}/extend-session")
    @Transactional
    public ResponseEntity<ApiResponse<Map<String, Object>>> extendSession(
            @PathVariable Long courtId,
            @RequestBody(required = false) Map<String, Object> payload
    ) {
        Court court = bookingService.getCourtById(courtId);
        int addMinutes = 30;
        if (payload != null && payload.get("add_minutes") != null) {
            try { addMinutes = Integer.parseInt(String.valueOf(payload.get("add_minutes"))); } catch (Exception ignored) {}
        }
        if (addMinutes <= 0) addMinutes = 15;

        if (court.getLiveSessionStartedAt() == null) {
            court.setLiveSessionStartedAt(LocalDateTime.now(BookingService.VN_ZONE));
            court.setStatus("in_use");
        }
        int currentDuration = court.getLiveSessionDuration() != null ? court.getLiveSessionDuration() : 60;
        int newDuration = currentDuration + addMinutes;
        court.setLiveSessionDuration(newDuration);
        if (court.getLiveHourlyRate() == null) {
            court.setLiveHourlyRate(BigDecimal.valueOf(defaultRateForCourt(court)));
        }
        courtRepository.save(court);

        Map<String, Object> result = new HashMap<>();
        result.put("court_id", court.getId());
        result.put("added_minutes", addMinutes);
        result.put("duration_minutes", newDuration);
        result.put("status", "in_use");
        return ResponseEntity.ok(ApiResponse.success(result, "Đã gia hạn thêm +" + addMinutes + " phút cho " + court.getName() + "."));
    }

    @PostMapping("/api/v1/admin/courts/{courtId}/tab-items")
    @Transactional
    public ResponseEntity<ApiResponse<Map<String, Object>>> saveCourtTabItems(
            @PathVariable Long courtId,
            @RequestBody Map<String, Object> payload
    ) {
        Court court = bookingService.getCourtById(courtId);
        Object itemsObj = payload != null ? payload.get("items") : Collections.emptyList();
        try {
            String json = objectMapper.writeValueAsString(itemsObj != null ? itemsObj : Collections.emptyList());
            court.setLiveTabJson(json);
            courtRepository.save(court);
        } catch (Exception e) {
            throw new ApiException("Không thể lưu danh sách đồ uống gộp bill sân.", HttpStatus.BAD_REQUEST);
        }

        Map<String, Object> result = new HashMap<>();
        result.put("court_id", court.getId());
        result.put("tab_items", itemsObj);
        return ResponseEntity.ok(ApiResponse.success(result, "Đã cập nhật món gọi thêm vào bill " + court.getName() + "."));
    }

    @PostMapping("/api/v1/admin/courts/{courtId}/stop-session")
    @Transactional
    public ResponseEntity<ApiResponse<Map<String, Object>>> stopSession(
            @PathVariable Long courtId,
            @RequestBody(required = false) Map<String, Object> payload
    ) {
        Court court = bookingService.getCourtById(courtId);
        LocalDateTime now = LocalDateTime.now(BookingService.VN_ZONE);

        int configuredDuration = court.getLiveSessionDuration() != null ? court.getLiveSessionDuration() : 60;
        if (payload != null && payload.get("duration_minutes") != null) {
            try { configuredDuration = Integer.parseInt(String.valueOf(payload.get("duration_minutes"))); } catch (Exception ignored) {}
        }

        long elapsedMinutes = configuredDuration;
        if (court.getLiveSessionStartedAt() != null) {
            elapsedMinutes = Math.max(1L, Duration.between(court.getLiveSessionStartedAt(), now).toMinutes());
        }

        double rate = court.getLiveHourlyRate() != null ? court.getLiveHourlyRate().doubleValue() : defaultRateForCourt(court);
        long computedFee = Math.round((configuredDuration / 60.0) * rate);
        if (payload != null && payload.get("total_price") != null) {
            try { computedFee = Math.round(Double.parseDouble(String.valueOf(payload.get("total_price")))); } catch (Exception ignored) {}
        }

        List<Map<String, Object>> tabItems = Collections.emptyList();
        if (court.getLiveTabJson() != null && !court.getLiveTabJson().isBlank()) {
            try { tabItems = objectMapper.readValue(court.getLiveTabJson(), List.class); } catch (Exception ignored) {}
        }

        String startStr = court.getLiveSessionStartedAt() != null
                ? court.getLiveSessionStartedAt().format(DateTimeFormatter.ofPattern("HH:mm"))
                : now.minusMinutes(configuredDuration).format(DateTimeFormatter.ofPattern("HH:mm"));
        String endStr = now.format(DateTimeFormatter.ofPattern("HH:mm"));

        court.setStatus("active");
        court.setLiveSessionCustomer(null);
        court.setLiveSessionPhone(null);
        court.setLiveSessionStartedAt(null);
        court.setLiveSessionDuration(null);
        court.setLiveHourlyRate(null);
        court.setLiveTabJson(null);
        courtRepository.save(court);

        Map<String, Object> result = new HashMap<>();
        result.put("session", Map.of("id", System.currentTimeMillis(), "court_id", court.getId()));
        result.put("court_id", court.getId());
        result.put("court_name", court.getName());
        result.put("duration_minutes", configuredDuration);
        result.put("exact_minutes", elapsedMinutes);
        result.put("total_price", computedFee);
        result.put("formatted_price", String.format("%,d đ", computedFee));
        result.put("time_range", startStr + " - " + endStr + " (" + configuredDuration + "p)");
        result.put("tab_items", tabItems);
        result.put("status", "available");
        result.put("stopped_at", now.toString());
        return ResponseEntity.ok(ApiResponse.success(result, "Kết thúc phiên sử dụng sân và chốt phí thành công."));
    }

    @PostMapping("/api/v1/admin/pos/checkout")
    public ResponseEntity<ApiResponse<Map<String, Object>>> posCheckout(
            @RequestBody Map<String, Object> payload,
            Authentication authentication
    ) {
        Long staffUserId = (authentication != null && authentication.getPrincipal() instanceof Long id) ? id : null;
        Map<String, Object> res = orderService.createPosOrder(payload, staffUserId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success(res, "Thanh toán và lưu hóa đơn POS vào cơ sở dữ liệu thành công!"));
    }

    @PostMapping({"/api/v1/admin/checkin/scan", "/api/v1/checkin/scan"})
    @Transactional
    public ResponseEntity<ApiResponse<Map<String, Object>>> scanCheckIn(@RequestBody Map<String, String> payload) {
        String rawCode = payload.get("code");
        if (rawCode == null || rawCode.isBlank()) rawCode = payload.get("qr_token");
        if (rawCode == null || rawCode.isBlank()) rawCode = payload.get("booking_code");

        if (rawCode == null || rawCode.isBlank()) {
            return ResponseEntity.badRequest().body(ApiResponse.error("Vui lòng cung cấp mã vé hoặc quét mã QR.", null));
        }

        String normalized = rawCode.trim().toUpperCase();
        if (normalized.startsWith("DEMOPICK-")) {
            normalized = normalized.substring("DEMOPICK-".length()).trim();
        }
        if (normalized.startsWith("#")) {
            normalized = normalized.substring(1).trim();
        }

        final String lookupCode = normalized;
        Order order = orderRepository.findByOrderCode(lookupCode).orElse(null);
        if (order == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(ApiResponse.error("Không tìm thấy mã vé hoặc đơn đặt sân #" + lookupCode + " trên hệ thống.", null));
        }

        if ("cancelled".equalsIgnoreCase(order.getStatus()) || "refunded".equalsIgnoreCase(order.getPaymentStatus())) {
            return ResponseEntity.badRequest()
                    .body(ApiResponse.error("Mã vé #" + order.getOrderCode() + " đã bị hủy hoặc hoàn tiền, không thể check-in.", null));
        }

        DateTimeFormatter fmt = DateTimeFormatter.ofPattern("HH:mm:ss dd/MM/yyyy");
        if (order.getCheckedInAt() != null) {
            String prevTime = order.getCheckedInAt().format(fmt);
            return ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(ApiResponse.error("Vé #" + order.getOrderCode() + " đã được check-in trước đó vào lúc " + prevTime + "! Không thể quét lại.", null));
        }

        LocalDateTime now = LocalDateTime.now(BookingService.VN_ZONE);
        order.setCheckedInAt(now);
        orderRepository.save(order);

        Long matchedCourtId = null;
        String matchedCourtName = null;
        List<String> slotTimes = new ArrayList<>();

        if (order.getItems() != null) {
            for (OrderItem item : order.getItems()) {
                if ("booking_slot".equalsIgnoreCase(item.getItemType()) && item.getReferenceId() != null) {
                    TimeSlot ts = timeSlotRepository.findById(item.getReferenceId()).orElse(null);
                    if (ts != null) {
                        slotTimes.add(ts.getStartTime() + " - " + ts.getEndTime() + " (" + ts.getDate() + ")");
                        if (matchedCourtId == null && ts.getCourtId() != null) {
                            matchedCourtId = ts.getCourtId();
                            Court c = courtRepository.findById(ts.getCourtId()).orElse(null);
                            if (c != null) {
                                matchedCourtName = c.getName();
                            }
                        }
                    }
                }
            }
        }

        if (matchedCourtId != null) {
            final String guestName = order.getCustomerName() != null ? order.getCustomerName() : "Khách đặt sân Online";
            final String guestPhone = order.getCustomerPhone() != null ? order.getCustomerPhone() : "";
            courtRepository.findById(matchedCourtId).ifPresent(court -> {
                if (!"maintenance".equalsIgnoreCase(court.getStatus())) {
                    court.setStatus("in_use");
                    court.setLiveSessionCustomer(guestName);
                    court.setLiveSessionPhone(guestPhone);
                    court.setLiveSessionStartedAt(now);
                    court.setLiveSessionDuration(Math.max(60, slotTimes.size() * 60));
                    if (court.getLiveHourlyRate() == null) {
                        court.setLiveHourlyRate(BigDecimal.valueOf(defaultRateForCourt(court)));
                    }
                    courtRepository.save(court);
                }
            });
        }

        Map<String, Object> result = new HashMap<>();
        result.put("success", true);
        result.put("scanned_code", order.getOrderCode());
        result.put("booking_code", order.getOrderCode());
        result.put("status", "checked_in");
        result.put("checkin_time", now.format(fmt));
        result.put("customer_name", order.getCustomerName() != null ? order.getCustomerName() : "Khách đặt sân");
        result.put("customer_phone", order.getCustomerPhone() != null ? order.getCustomerPhone() : "");
        result.put("court_id", matchedCourtId);
        result.put("court_name", matchedCourtName != null ? matchedCourtName : "Quầy Dịch Vụ CLB");
        result.put("time", !slotTimes.isEmpty() ? String.join(", ", slotTimes) : "Theo lịch đơn #" + order.getOrderCode());
        result.put("message", "Check-in mã vé #" + order.getOrderCode() + " thành công!");
        return ResponseEntity.ok(ApiResponse.success(result, "Check-in mã vé #" + order.getOrderCode() + " vào sân thành công."));
    }
}
