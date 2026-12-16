package com.demopick.pickleball;

import com.demopick.pickleball.common.exception.ApiException;
import com.demopick.pickleball.common.util.QrCodeGenerator;
import com.demopick.pickleball.common.util.VoucherValidator;
import com.demopick.pickleball.modules.order.service.MoMoPaymentService;
import com.demopick.pickleball.modules.shop.entity.Voucher;
import com.demopick.pickleball.modules.user.entity.User;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.Map;

public class BackendSecurityAndLogicTest {

    @Test
    public void testZxingQrGeneratorProducesPngDataUri() {
        String qr = QrCodeGenerator.generateBase64QrDataUri("DEMOPICK-ORD-20261215-1234", 220);
        Assertions.assertNotNull(qr);
        Assertions.assertTrue(qr.startsWith("data:image/png;base64,iVBOR"), "ZXing must generate valid PNG Base64 data URI");
    }

    @Test
    public void testUserGetRoleDoesNotEscalateByEmailSubstring() {
        User attacker = new User();
        attacker.setEmail("fake_admin_manhtien@gmail.com");
        Assertions.assertEquals("customer", attacker.getRole(), "Email containing admin/manhtien must NOT escalate to admin");
    }

    @Test
    public void testVoucherValidatorEnforcesExpiryAndUsageLimit() {
        Voucher expired = new Voucher();
        expired.setCode("OLD2025");
        expired.setIsActive(true);
        expired.setDiscountType("fixed");
        expired.setDiscountValue(50000.0);
        expired.setEndDate("2025-01-01");
        Assertions.assertThrows(ApiException.class,
                () -> VoucherValidator.validateAndCalculateDiscount(expired, BigDecimal.valueOf(500000)));

        Voucher exhausted = new Voucher();
        exhausted.setCode("FULL");
        exhausted.setIsActive(true);
        exhausted.setDiscountType("fixed");
        exhausted.setDiscountValue(30000.0);
        exhausted.setEndDate("2027-12-31");
        exhausted.setUsageLimit(10);
        exhausted.setUsedCount(10);
        Assertions.assertThrows(ApiException.class,
                () -> VoucherValidator.validateAndCalculateDiscount(exhausted, BigDecimal.valueOf(500000)));
    }

    @Test
    public void testMomoHmacSignatureVerification() {
        MoMoPaymentService svc = new MoMoPaymentService();
        ReflectionTestUtils.setField(svc, "accessKey", "klm05TvNBzhg7h7j");
        ReflectionTestUtils.setField(svc, "secretKey", "at67qH6mk8w5Y1nAyMoYKMWACiEi2bsa");

        Map<String, Object> payload = new HashMap<>();
        payload.put("partnerCode", "MOMOBKUN20180529");
        payload.put("orderId", "ORD-20261215-9999");
        payload.put("requestId", "REQ_1");
        payload.put("amount", "180000");
        payload.put("orderInfo", "Test");
        payload.put("orderType", "momo_wallet");
        payload.put("transId", "111222");
        payload.put("resultCode", "0");
        payload.put("message", "Successful.");
        payload.put("payType", "qr");
        payload.put("responseTime", "1700000000000");
        payload.put("extraData", "");
        payload.put("signature", "0000000000000000000000000000000000000000000000000000000000000000");

        Assertions.assertFalse(svc.verifyWebhookSignature(payload), "Forged signature must be rejected");
    }
}
