package com.demopick.pickleball.modules.order.service;

import com.demopick.pickleball.common.exception.ApiException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;

@Service
public class MoMoPaymentService {

    private static final Logger log = LoggerFactory.getLogger(MoMoPaymentService.class);

    @Value("${momo.partner-code:MOMOBKUN20180529}")
    private String partnerCode;

    @Value("${momo.access-key:klm05TvNBzhg7h7j}")
    private String accessKey;

    @Value("${momo.secret-key:}")
    private String secretKey;

    @Value("${momo.endpoint:https://test-payment.momo.vn/v2/gateway/api/create}")
    private String endpoint;

    @Value("${momo.redirect-url:https://pickleball-manhtien.vercel.app/payment/momo/callback}")
    private String defaultRedirectUrl;

    @Value("${momo.ipn-url:https://pickleballweb.onrender.com/api/v1/webhooks/payment/momo}")
    private String ipnUrl;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    private String getEffectiveSecretKey() {
        if (secretKey != null && !secretKey.isBlank()) {
            return secretKey.trim();
        }
        return "at67qH6mk8w5Y1nAyMoYKMWACiEi2bsa";
    }

    private String getEffectiveAccessKey() {
        if (accessKey != null && !accessKey.isBlank()) {
            return accessKey.trim();
        }
        return "klm05TvNBzhg7h7j";
    }

    /**
     * Tạo đường link thanh toán Cổng MoMo Sandbox chính thức (https://test-payment.momo.vn).
     * Không tự động trả URL resultCode=0 giả khi cổng lỗi để bảo toàn tính toàn vẹn thanh toán.
     */
    public String createPaymentUrl(String orderCode, BigDecimal amount, String clientRedirectUrl) {
        long amountLong = amount != null ? amount.longValue() : 50000L;
        if (amountLong <= 0) amountLong = 1000L;

        long timestamp = System.currentTimeMillis();
        String fullOrderId = orderCode + "_" + timestamp;
        String requestId = "REQ_" + timestamp;
        String orderInfo = "Thanh toan don hang #" + orderCode;
        String extraData = "";
        String requestType = "payWithMethod";

        String redirectUrl = (clientRedirectUrl != null && !clientRedirectUrl.isBlank())
                ? clientRedirectUrl
                : defaultRedirectUrl;

        if (redirectUrl != null && redirectUrl.contains("demopick-client.vercel.app")) {
            redirectUrl = redirectUrl.replace("demopick-client.vercel.app", "pickleball-manhtien.vercel.app");
        }

        String effAccess = getEffectiveAccessKey();
        String effSecret = getEffectiveSecretKey();

        String rawSignature = "accessKey=" + effAccess
                + "&amount=" + amountLong
                + "&extraData=" + extraData
                + "&ipnUrl=" + ipnUrl
                + "&orderId=" + fullOrderId
                + "&orderInfo=" + orderInfo
                + "&partnerCode=" + partnerCode
                + "&redirectUrl=" + redirectUrl
                + "&requestId=" + requestId
                + "&requestType=" + requestType;

        String signature = hmacSha256(rawSignature, effSecret);

        Map<String, Object> payload = new HashMap<>();
        payload.put("partnerCode", partnerCode);
        payload.put("partnerName", "DemoPick Sports");
        payload.put("storeId", "DemoPickStore");
        payload.put("requestId", requestId);
        payload.put("amount", amountLong);
        payload.put("orderId", fullOrderId);
        payload.put("orderInfo", orderInfo);
        payload.put("redirectUrl", redirectUrl);
        payload.put("ipnUrl", ipnUrl);
        payload.put("lang", "vi");
        payload.put("extraData", extraData);
        payload.put("requestType", requestType);
        payload.put("signature", signature);

        try {
            String requestBody = objectMapper.writeValueAsString(payload);
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(endpoint))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(requestBody, StandardCharsets.UTF_8))
                    .timeout(Duration.ofSeconds(12))
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            log.info("MoMo createPaymentUrl HTTP status {}: {}", response.statusCode(),
                    response.body() != null && response.body().length() > 200 ? response.body().substring(0, 200) : response.body());

            if (response.statusCode() == 200 && response.body() != null && response.body().trim().startsWith("{")) {
                JsonNode root = objectMapper.readTree(response.body());
                int resultCode = root.path("resultCode").asInt(-1);
                if (resultCode == 0 && root.hasNonNull("payUrl")) {
                    return root.path("payUrl").asText();
                }
                String momoMsg = root.path("message").asText("Cổng MoMo từ chối khởi tạo giao dịch.");
                throw new ApiException("Cổng MoMo Sandbox báo lỗi (" + resultCode + "): " + momoMsg + " Vui lòng chọn thanh toán chuyển khoản VietQR.", HttpStatus.BAD_GATEWAY);
            }
        } catch (ApiException ae) {
            throw ae;
        } catch (Exception ex) {
            log.error("Failed to call MoMo Sandbox API: {}", ex.getMessage());
        }

        throw new ApiException(
                "Cổng MoMo Sandbox hiện đang tạm chặn kết nối từ máy chủ Cloud nước ngoài hoặc bảo trì. Vui lòng chuyển sang phương thức Quét Mã VietQR hoặc COD.",
                HttpStatus.BAD_GATEWAY
        );
    }

    /**
     * Xác thực chữ ký số HMAC-SHA256 chuẩn MoMo Payment v2 IPN / Callback.
     */
    public boolean verifyWebhookSignature(Map<String, Object> payload) {
        if (payload == null) return false;
        String providedSig = strVal(payload.get("signature"));
        if (providedSig.isBlank()) {
            return false;
        }

        String effAccess = getEffectiveAccessKey();
        String effSecret = getEffectiveSecretKey();

        String rawSignature = "accessKey=" + effAccess
                + "&amount=" + strVal(payload.get("amount"))
                + "&extraData=" + strVal(payload.get("extraData"))
                + "&message=" + strVal(payload.get("message"))
                + "&orderId=" + strVal(payload.get("orderId"))
                + "&orderInfo=" + strVal(payload.get("orderInfo"))
                + "&orderType=" + strVal(payload.get("orderType"))
                + "&partnerCode=" + strVal(payload.get("partnerCode"))
                + "&payType=" + strVal(payload.get("payType"))
                + "&requestId=" + strVal(payload.get("requestId"))
                + "&responseTime=" + strVal(payload.get("responseTime"))
                + "&resultCode=" + strVal(payload.get("resultCode"))
                + "&transId=" + strVal(payload.get("transId"));

        String expectedSig = hmacSha256(rawSignature, effSecret);
        return MessageDigest.isEqual(
                expectedSig.toLowerCase().getBytes(StandardCharsets.UTF_8),
                providedSig.trim().toLowerCase().getBytes(StandardCharsets.UTF_8)
        );
    }

    private String strVal(Object val) {
        return val == null ? "" : String.valueOf(val);
    }

    public String hmacSha256(String data, String key) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            SecretKeySpec secretKeySpec = new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
            mac.init(secretKeySpec);
            byte[] rawHmac = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : rawHmac) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            throw new RuntimeException("Failed to calculate HMAC-SHA256", e);
        }
    }
}
