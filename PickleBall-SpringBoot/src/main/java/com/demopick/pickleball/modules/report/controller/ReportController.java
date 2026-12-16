package com.demopick.pickleball.modules.report.controller;

import com.demopick.pickleball.common.dto.ApiResponse;
import com.demopick.pickleball.modules.booking.entity.TimeSlot;
import com.demopick.pickleball.modules.booking.repository.TimeSlotRepository;
import com.demopick.pickleball.modules.booking.service.BookingService;
import com.demopick.pickleball.modules.order.entity.Order;
import com.demopick.pickleball.modules.order.entity.OrderItem;
import com.demopick.pickleball.modules.order.repository.OrderRepository;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

@RestController
@RequestMapping("/api/v1/admin/reports")
public class ReportController {

    private final OrderRepository orderRepository;
    private final TimeSlotRepository timeSlotRepository;

    public ReportController(OrderRepository orderRepository, TimeSlotRepository timeSlotRepository) {
        this.orderRepository = orderRepository;
        this.timeSlotRepository = timeSlotRepository;
    }

    private boolean isRevenueOrder(Order o) {
        if (o == null) return false;
        String st = o.getStatus() != null ? o.getStatus().trim().toLowerCase() : "";
        String pst = o.getPaymentStatus() != null ? o.getPaymentStatus().trim().toLowerCase() : "";
        if ("cancelled".equals(st) || "refunded".equals(st) || "refunded".equals(pst)) {
            return false;
        }
        return "paid".equals(pst) || "completed".equals(pst) || "completed".equals(st) || "confirmed".equals(st) || "shipping".equals(st);
    }

    @GetMapping("/revenue")
    public ResponseEntity<ApiResponse<Map<String, Object>>> getRevenueReport() {
        List<Order> allOrders = orderRepository.findAllByOrderByCreatedAtDesc();

        BigDecimal totalRevenue = BigDecimal.ZERO;
        BigDecimal bookingRevenue = BigDecimal.ZERO;
        BigDecimal shopRevenue = BigDecimal.ZERO;
        BigDecimal posRevenue = BigDecimal.ZERO;
        int paidOrdersCount = 0;

        Map<String, BigDecimal> dailyMap = new TreeMap<>();
        LocalDate today = LocalDate.now(BookingService.VN_ZONE);
        for (int i = 6; i >= 0; i--) {
            dailyMap.put(today.minusDays(i).toString(), BigDecimal.ZERO);
        }

        for (Order o : allOrders) {
            if (!isRevenueOrder(o)) {
                continue;
            }
            paidOrdersCount++;
            BigDecimal orderTotal = o.getTotalAmount() != null ? o.getTotalAmount() : BigDecimal.ZERO;
            totalRevenue = totalRevenue.add(orderTotal);

            if ("pos".equalsIgnoreCase(o.getOrderType())) {
                posRevenue = posRevenue.add(orderTotal);
            }

            BigDecimal orderBookingPart = BigDecimal.ZERO;
            BigDecimal orderShopPart = BigDecimal.ZERO;
            if (o.getItems() != null && !o.getItems().isEmpty()) {
                for (OrderItem item : o.getItems()) {
                    BigDecimal line = item.getTotalPrice() != null ? item.getTotalPrice() : BigDecimal.ZERO;
                    if ("booking_slot".equalsIgnoreCase(item.getItemType())) {
                        orderBookingPart = orderBookingPart.add(line);
                    } else {
                        orderShopPart = orderShopPart.add(line);
                    }
                }
            } else if ("booking".equalsIgnoreCase(o.getOrderType())) {
                orderBookingPart = orderTotal;
            } else {
                orderShopPart = orderTotal;
            }

            bookingRevenue = bookingRevenue.add(orderBookingPart);
            shopRevenue = shopRevenue.add(orderShopPart);

            String dateKey = o.getCreatedAt() != null ? o.getCreatedAt().toLocalDate().toString() : today.toString();
            dailyMap.put(dateKey, dailyMap.getOrDefault(dateKey, BigDecimal.ZERO).add(orderTotal));
        }

        List<Map<String, Object>> chartData = new ArrayList<>();
        for (Map.Entry<String, BigDecimal> entry : dailyMap.entrySet()) {
            Map<String, Object> point = new HashMap<>();
            point.put("date", entry.getKey());
            point.put("amount", entry.getValue().longValue());
            chartData.add(point);
        }

        Map<String, Object> data = new HashMap<>();
        data.put("total_revenue", totalRevenue.longValue());
        data.put("booking_revenue", bookingRevenue.longValue());
        data.put("court_revenue", bookingRevenue.longValue());
        data.put("shop_revenue", shopRevenue.longValue());
        data.put("pos_revenue", posRevenue.longValue());
        data.put("total_orders", allOrders.size());
        data.put("paid_orders", paidOrdersCount);
        data.put("chart_data", chartData);
        return ResponseEntity.ok(ApiResponse.success(data, "Lấy thống kê doanh thu thực tế từ cơ sở dữ liệu thành công."));
    }

    @GetMapping("/utilization-rate")
    public ResponseEntity<ApiResponse<Map<String, Object>>> getUtilizationRate() {
        LocalDate today = LocalDate.now(BookingService.VN_ZONE);
        List<TimeSlot> todaySlots = timeSlotRepository.findByDateOrderByStartTimeAsc(today);

        int total = todaySlots.size();
        int occupied = 0;
        int peakTotal = 0;
        int peakOccupied = 0;
        int offPeakTotal = 0;
        int offPeakOccupied = 0;

        for (TimeSlot ts : todaySlots) {
            boolean isUsed = "booked".equalsIgnoreCase(ts.getStatus()) || "held".equalsIgnoreCase(ts.getStatus());
            boolean isPeak = ts.getStartTime() != null && ts.getStartTime().getHour() >= 17;
            if (isUsed) occupied++;
            if (isPeak) {
                peakTotal++;
                if (isUsed) peakOccupied++;
            } else {
                offPeakTotal++;
                if (isUsed) offPeakOccupied++;
            }
        }

        double overallRate = total > 0 ? Math.round((occupied * 1000.0) / total) / 10.0 : 0.0;
        double peakRate = peakTotal > 0 ? Math.round((peakOccupied * 1000.0) / peakTotal) / 10.0 : 0.0;
        double offPeakRate = offPeakTotal > 0 ? Math.round((offPeakOccupied * 1000.0) / offPeakTotal) / 10.0 : 0.0;

        Map<String, Object> data = new HashMap<>();
        data.put("overall_rate", overallRate);
        data.put("peak_hours_rate", peakRate);
        data.put("off_peak_rate", offPeakRate);
        data.put("total_slots_today", total);
        data.put("occupied_slots_today", occupied);
        return ResponseEntity.ok(ApiResponse.success(data, "Lấy tỷ lệ lấp đầy sân thực tế thành công."));
    }
}
