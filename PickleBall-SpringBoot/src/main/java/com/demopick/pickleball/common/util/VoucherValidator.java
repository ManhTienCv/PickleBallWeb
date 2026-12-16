package com.demopick.pickleball.common.util;

import com.demopick.pickleball.common.exception.ApiException;
import com.demopick.pickleball.modules.shop.entity.Voucher;
import org.springframework.http.HttpStatus;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.ZoneId;

public final class VoucherValidator {

    public static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private VoucherValidator() {}

    public static LocalDate parseFlexibleDate(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.length() >= 10) {
            trimmed = trimmed.substring(0, 10);
        }
        try {
            return LocalDate.parse(trimmed);
        } catch (Exception ignored) {
            return null;
        }
    }

    public static BigDecimal validateAndCalculateDiscount(Voucher voucher, BigDecimal subtotal) {
        if (voucher == null || !Boolean.TRUE.equals(voucher.getIsActive())) {
            throw new ApiException("Mã ưu đãi không tồn tại hoặc đã bị khóa.", HttpStatus.BAD_REQUEST);
        }

        LocalDate today = LocalDate.now(VN_ZONE);
        LocalDate start = parseFlexibleDate(voucher.getStartDate());
        if (start != null && today.isBefore(start)) {
            throw new ApiException("Mã ưu đãi chưa đến thời gian có hiệu lực (" + start + ").", HttpStatus.BAD_REQUEST);
        }

        LocalDate end = parseFlexibleDate(voucher.getEndDate());
        if (end != null && today.isAfter(end)) {
            throw new ApiException("Mã ưu đãi đã hết hạn sử dụng (" + end + ").", HttpStatus.BAD_REQUEST);
        }

        if (voucher.getUsageLimit() != null && voucher.getUsageLimit() > 0) {
            int used = voucher.getUsedCount() != null ? voucher.getUsedCount() : 0;
            if (used >= voucher.getUsageLimit()) {
                throw new ApiException("Mã ưu đãi đã hết lượt sử dụng.", HttpStatus.BAD_REQUEST);
            }
        }

        BigDecimal safeSubtotal = subtotal != null ? subtotal : BigDecimal.ZERO;
        if (voucher.getMinOrderAmount() != null && voucher.getMinOrderAmount() > 0) {
            BigDecimal minOrder = BigDecimal.valueOf(voucher.getMinOrderAmount());
            if (safeSubtotal.compareTo(minOrder) < 0) {
                String formattedMin = String.format("%,.0f", voucher.getMinOrderAmount());
                throw new ApiException("Đơn hàng chưa đạt giá trị tối thiểu " + formattedMin + "đ để áp dụng mã này.", HttpStatus.BAD_REQUEST);
            }
        }

        BigDecimal discountAmount;
        if ("percentage".equalsIgnoreCase(voucher.getDiscountType())) {
            BigDecimal pct = BigDecimal.valueOf(voucher.getDiscountValue() != null ? voucher.getDiscountValue() : 0.0);
            BigDecimal calc = safeSubtotal.multiply(pct).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
            if (voucher.getMaxDiscount() != null && voucher.getMaxDiscount() > 0) {
                calc = calc.min(BigDecimal.valueOf(voucher.getMaxDiscount()));
            }
            discountAmount = calc;
        } else {
            discountAmount = BigDecimal.valueOf(voucher.getDiscountValue() != null ? voucher.getDiscountValue() : 0.0);
        }

        if (discountAmount.compareTo(safeSubtotal) > 0) {
            discountAmount = safeSubtotal;
        }
        return discountAmount.max(BigDecimal.ZERO);
    }
}
