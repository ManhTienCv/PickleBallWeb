package com.demopick.pickleball.modules.order.controller;

import com.demopick.pickleball.common.dto.ApiResponse;
import com.demopick.pickleball.common.exception.ApiException;
import com.demopick.pickleball.modules.order.dto.CreateOrderRequest;
import com.demopick.pickleball.modules.order.dto.CreateOrderResponse;
import com.demopick.pickleball.modules.order.entity.Order;
import com.demopick.pickleball.modules.order.service.OrderService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping({"/api/v1/orders", "/api/orders"})
public class OrderController {

    private final OrderService orderService;

    public OrderController(OrderService orderService) {
        this.orderService = orderService;
    }

    private Long extractUserId(Authentication authentication) {
        if (authentication != null && authentication.getPrincipal() instanceof Long id) {
            return id;
        }
        return null;
    }

    private boolean isStaffOrAdmin(Authentication authentication) {
        if (authentication == null || authentication.getAuthorities() == null) return false;
        for (GrantedAuthority ga : authentication.getAuthorities()) {
            String auth = ga.getAuthority();
            if ("ROLE_ADMIN".equals(auth) || "ROLE_SUPER_ADMIN".equals(auth) || "ROLE_STAFF".equals(auth)) {
                return true;
            }
        }
        return false;
    }

    @PostMapping
    public ResponseEntity<ApiResponse<CreateOrderResponse>> createOrder(
            @RequestBody CreateOrderRequest request,
            Authentication authentication
    ) {
        Long userId = extractUserId(authentication);
        if (userId == null) {
            throw new ApiException("Vui lòng đăng nhập tài khoản để đặt đơn hàng.", HttpStatus.UNAUTHORIZED);
        }
        CreateOrderResponse response = orderService.createOrder(request, userId);
        return ResponseEntity.ok(ApiResponse.success(response, "Tạo đơn hàng thành công."));
    }

    @GetMapping
    public ResponseEntity<ApiResponse<List<Order>>> getOrders(Authentication authentication) {
        Long userId = extractUserId(authentication);
        if (userId == null) {
            throw new ApiException("Vui lòng đăng nhập để xem lịch sử đơn hàng.", HttpStatus.UNAUTHORIZED);
        }
        List<Order> orders = orderService.getUserOrders(userId);
        return ResponseEntity.ok(ApiResponse.success(orders, "Lấy danh sách đơn hàng thành công."));
    }

    @GetMapping("/{code}")
    public ResponseEntity<ApiResponse<Order>> getOrderByCode(
            @PathVariable String code,
            Authentication authentication
    ) {
        Long userId = extractUserId(authentication);
        Order order = orderService.getOrderByCodeForActor(code, userId, isStaffOrAdmin(authentication));
        return ResponseEntity.ok(ApiResponse.success(order, "Lấy chi tiết đơn hàng thành công."));
    }

    /**
     * Khách hàng báo đã chuyển khoản VietQR (ghi nhận trạng thái chờ đối soát, không tự gạch nợ paid).
     */
    @PostMapping("/{code}/notify-transfer")
    public ResponseEntity<ApiResponse<Order>> notifyTransfer(
            @PathVariable String code,
            Authentication authentication
    ) {
        Long userId = extractUserId(authentication);
        Order order = orderService.notifyCustomerTransfer(code, userId, isStaffOrAdmin(authentication));
        return ResponseEntity.ok(ApiResponse.success(order, "Đã ghi nhận thông báo chuyển khoản. Hệ thống/Lễ tân sẽ đối soát trong giây lát!"));
    }

    /**
     * Xác nhận đối soát thu tiền VietQR thực tế (chỉ ADMIN / STAFF mới được phép duyệt).
     */
    @PostMapping("/{code}/confirm-payment")
    public ResponseEntity<ApiResponse<Order>> confirmPayment(
            @PathVariable String code,
            Authentication authentication
    ) {
        if (!isStaffOrAdmin(authentication)) {
            throw new ApiException("Chỉ Quản trị viên hoặc Lễ tân mới có quyền duyệt đối soát thanh toán.", HttpStatus.FORBIDDEN);
        }
        Order order = orderService.confirmPayment(code);
        return ResponseEntity.ok(ApiResponse.success(order, "Đối soát xác nhận thanh toán VietQR thành công!"));
    }

    @PostMapping("/{code}/cancel")
    public ResponseEntity<ApiResponse<Order>> cancelOrder(
            @PathVariable String code,
            @RequestBody(required = false) Map<String, String> body,
            Authentication authentication
    ) {
        Long userId = extractUserId(authentication);
        String reason = (body != null && body.containsKey("reason")) ? body.get("reason") : "Người dùng hủy đơn hàng";
        Order order = orderService.cancelOrder(code, reason, userId, isStaffOrAdmin(authentication));
        return ResponseEntity.ok(ApiResponse.success(order, "Hủy đơn hàng và giải phóng ca sân thành công."));
    }
}
