package com.demopick.pickleball.modules.shop.controller;

import com.demopick.pickleball.common.dto.ApiResponse;
import com.demopick.pickleball.common.util.VoucherValidator;
import com.demopick.pickleball.modules.shop.entity.Voucher;
import com.demopick.pickleball.modules.shop.repository.VoucherRepository;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

@RestController
@RequestMapping("/api/v1/vouchers")
public class VoucherController {

    private final VoucherRepository voucherRepository;

    public VoucherController(VoucherRepository voucherRepository) {
        this.voucherRepository = voucherRepository;
    }

    @GetMapping
    public ResponseEntity<ApiResponse<List<Voucher>>> getPublicVouchers() {
        LocalDate today = LocalDate.now(VoucherValidator.VN_ZONE);
        List<Voucher> active = voucherRepository.findAllByOrderByCreatedAtDesc()
                .stream()
                .filter(v -> Boolean.TRUE.equals(v.getIsActive()))
                .filter(v -> {
                    LocalDate end = VoucherValidator.parseFlexibleDate(v.getEndDate());
                    return end == null || !today.isAfter(end);
                })
                .filter(v -> {
                    if (v.getUsageLimit() == null || v.getUsageLimit() <= 0) return true;
                    int used = v.getUsedCount() != null ? v.getUsedCount() : 0;
                    return used < v.getUsageLimit();
                })
                .toList();
        return ResponseEntity.ok(ApiResponse.success(active, "Lấy danh sách mã ưu đãi khả dụng thành công."));
    }

    @PostMapping("/apply")
    public ResponseEntity<ApiResponse<Map<String, Object>>> applyVoucher(@RequestBody Map<String, Object> payload) {
        String code = payload.get("code") != null ? String.valueOf(payload.get("code")).trim().toUpperCase() : "";
        double orderAmount = 0.0;
        if (payload.get("order_amount") != null) {
            orderAmount = Double.parseDouble(String.valueOf(payload.get("order_amount")));
        }

        if (code.isBlank()) {
            return ResponseEntity.badRequest().body(ApiResponse.error("Vui lòng nhập mã ưu đãi.", null));
        }

        Voucher voucher = voucherRepository.findByCode(code).orElse(null);
        BigDecimal subtotal = BigDecimal.valueOf(Math.max(0.0, orderAmount));
        BigDecimal discountBd = VoucherValidator.validateAndCalculateDiscount(voucher, subtotal);

        double discountAmount = discountBd.doubleValue();
        double finalAmount = Math.max(0.0, orderAmount - discountAmount);

        Map<String, Object> result = new HashMap<>();
        result.put("valid", true);
        result.put("code", voucher.getCode());
        result.put("title", voucher.getTitle());
        result.put("discount_type", voucher.getDiscountType());
        result.put("discount_value", voucher.getDiscountValue());
        result.put("discount_amount", discountAmount);
        result.put("final_amount", finalAmount);
        result.put("message", "Áp dụng mã ưu đãi thành công!");

        return ResponseEntity.ok(ApiResponse.success(result, "Áp dụng mã ưu đãi thành công!"));
    }
}
