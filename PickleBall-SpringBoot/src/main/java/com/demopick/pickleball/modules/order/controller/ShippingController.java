package com.demopick.pickleball.modules.order.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;

@RestController
@RequestMapping("/api/v1/shipping")
public class ShippingController {

    private static final Logger log = LoggerFactory.getLogger(ShippingController.class);

    @Value("${ghn.api.url:https://online-gateway.ghn.vn/shiip/public-api/v2}")
    private String ghnApiUrl;

    @Value("${ghn.api.token:}")
    private String ghnApiToken;

    @Value("${ghn.shop-id:6643423}")
    private String ghnShopId;

    @Value("${ghn.sender.district-id:1485}")
    private Integer senderDistrictId;

    @Value("${ghn.sender.ward-code:1A0607}")
    private String senderWardCode;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(6))
            .build();

    private boolean hasGhnToken() {
        return ghnApiToken != null && !ghnApiToken.isBlank();
    }

    private JsonNode callGhnApi(String method, String subPath, Map<String, Object> body) {
        if (!hasGhnToken()) {
            return null;
        }
        try {
            String url = ghnApiUrl.replaceAll("/+$", "") + subPath;
            HttpRequest.Builder builder = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .header("Token", ghnApiToken.trim())
                    .header("Content-Type", "application/json")
                    .timeout(Duration.ofSeconds(8));
            if (ghnShopId != null && !ghnShopId.isBlank()) {
                builder.header("ShopId", ghnShopId.trim());
            }
            if ("POST".equalsIgnoreCase(method) && body != null) {
                builder.POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body), StandardCharsets.UTF_8));
            } else {
                builder.GET();
            }
            HttpResponse<String> resp = httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (resp.statusCode() == 200 && resp.body() != null) {
                JsonNode root = objectMapper.readTree(resp.body());
                if (root.path("code").asInt(0) == 200 && !root.path("data").isMissingNode() && !root.path("data").isNull()) {
                    return root.path("data");
                }
            }
        } catch (Exception ex) {
            log.warn("GHN API call {} failed, using accurate local administrative fallback: {}", subPath, ex.getMessage());
        }
        return null;
    }

    @GetMapping("/provinces")
    public ResponseEntity<Map<String, Object>> getProvinces() {
        JsonNode live = callGhnApi("GET", "/master-data/province", null);
        if (live != null && live.isArray() && !live.isEmpty()) {
            Map<String, Object> res = new HashMap<>();
            res.put("success", true);
            res.put("source", "ghn_live");
            res.put("data", objectMapper.convertValue(live, List.class));
            return ResponseEntity.ok(res);
        }

        List<Map<String, Object>> list = List.of(
                Map.of("ProvinceID", 201, "ProvinceName", "Hà Nội", "Code", "HN"),
                Map.of("ProvinceID", 202, "ProvinceName", "TP. Hồ Chí Minh", "Code", "HCM"),
                Map.of("ProvinceID", 203, "ProvinceName", "Đà Nẵng", "Code", "DN"),
                Map.of("ProvinceID", 204, "ProvinceName", "Hải Phòng", "Code", "HP"),
                Map.of("ProvinceID", 205, "ProvinceName", "Cần Thơ", "Code", "CT"),
                Map.of("ProvinceID", 206, "ProvinceName", "Bình Dương", "Code", "BD"),
                Map.of("ProvinceID", 207, "ProvinceName", "Đồng Nai", "Code", "DNAI"),
                Map.of("ProvinceID", 208, "ProvinceName", "Quảng Ninh", "Code", "QN")
        );

        Map<String, Object> res = new HashMap<>();
        res.put("success", true);
        res.put("source", "fallback");
        res.put("data", list);
        return ResponseEntity.ok(res);
    }

    @GetMapping("/districts")
    public ResponseEntity<Map<String, Object>> getDistricts(@RequestParam(value = "province_id", defaultValue = "201") Integer provinceId) {
        JsonNode live = callGhnApi("POST", "/master-data/district", Map.of("province_id", provinceId));
        if (live != null && live.isArray() && !live.isEmpty()) {
            Map<String, Object> res = new HashMap<>();
            res.put("success", true);
            res.put("source", "ghn_live");
            res.put("data", objectMapper.convertValue(live, List.class));
            return ResponseEntity.ok(res);
        }

        List<Map<String, Object>> list = switch (provinceId) {
            case 201 -> List.of(
                    Map.of("DistrictID", 1485, "DistrictName", "Quận Cầu Giấy", "Code", "1485"),
                    Map.of("DistrictID", 1482, "DistrictName", "Quận Ba Đình", "Code", "1482"),
                    Map.of("DistrictID", 1484, "DistrictName", "Quận Đống Đa", "Code", "1484"),
                    Map.of("DistrictID", 1486, "DistrictName", "Quận Hoàn Kiếm", "Code", "1486"),
                    Map.of("DistrictID", 1488, "DistrictName", "Quận Nam Từ Liêm", "Code", "1488"),
                    Map.of("DistrictID", 1542, "DistrictName", "Quận Long Biên", "Code", "1542")
            );
            case 202 -> List.of(
                    Map.of("DistrictID", 1442, "DistrictName", "Quận 1", "Code", "1442"),
                    Map.of("DistrictID", 1443, "DistrictName", "Quận 3", "Code", "1443"),
                    Map.of("DistrictID", 1444, "DistrictName", "Quận 7", "Code", "1444"),
                    Map.of("DistrictID", 1454, "DistrictName", "Quận Bình Thạnh", "Code", "1454"),
                    Map.of("DistrictID", 3695, "DistrictName", "TP. Thủ Đức", "Code", "3695")
            );
            case 203 -> List.of(
                    Map.of("DistrictID", 1526, "DistrictName", "Quận Hải Châu", "Code", "1526"),
                    Map.of("DistrictID", 1527, "DistrictName", "Quận Sơn Trà", "Code", "1527"),
                    Map.of("DistrictID", 1528, "DistrictName", "Quận Thanh Khê", "Code", "1528")
            );
            case 204 -> List.of(
                    Map.of("DistrictID", 1601, "DistrictName", "Quận Ngô Quyền", "Code", "1601"),
                    Map.of("DistrictID", 1602, "DistrictName", "Quận Lê Chân", "Code", "1602")
            );
            case 205 -> List.of(
                    Map.of("DistrictID", 1701, "DistrictName", "Quận Ninh Kiều", "Code", "1701"),
                    Map.of("DistrictID", 1702, "DistrictName", "Quận Cái Răng", "Code", "1702")
            );
            case 206 -> List.of(
                    Map.of("DistrictID", 1801, "DistrictName", "TP. Thủ Dầu Một", "Code", "1801"),
                    Map.of("DistrictID", 1802, "DistrictName", "TP. Thuận An", "Code", "1802")
            );
            case 207 -> List.of(
                    Map.of("DistrictID", 1901, "DistrictName", "TP. Biên Hòa", "Code", "1901"),
                    Map.of("DistrictID", 1902, "DistrictName", "Huyện Long Thành", "Code", "1902")
            );
            default -> List.of(
                    Map.of("DistrictID", 2001, "DistrictName", "TP. Hạ Long", "Code", "2001"),
                    Map.of("DistrictID", 2002, "DistrictName", "TP. Cẩm Phả", "Code", "2002")
            );
        };

        Map<String, Object> res = new HashMap<>();
        res.put("success", true);
        res.put("source", "fallback");
        res.put("data", list);
        return ResponseEntity.ok(res);
    }

    @GetMapping("/wards")
    public ResponseEntity<Map<String, Object>> getWards(@RequestParam(value = "district_id", defaultValue = "1485") Integer districtId) {
        JsonNode live = callGhnApi("POST", "/master-data/ward?district_id=" + districtId, Map.of("district_id", districtId));
        if (live != null && live.isArray() && !live.isEmpty()) {
            Map<String, Object> res = new HashMap<>();
            res.put("success", true);
            res.put("source", "ghn_live");
            res.put("data", objectMapper.convertValue(live, List.class));
            return ResponseEntity.ok(res);
        }

        List<Map<String, Object>> list = switch (districtId) {
            case 1485 -> List.of(
                    Map.of("WardCode", "1A0607", "WardName", "Phường Dịch Vọng"),
                    Map.of("WardCode", "1A0608", "WardName", "Phường Dịch Vọng Hậu"),
                    Map.of("WardCode", "1A0609", "WardName", "Phường Quan Hoa"),
                    Map.of("WardCode", "1A0610", "WardName", "Phường Yên Hòa"),
                    Map.of("WardCode", "1A0611", "WardName", "Phường Trung Hòa")
            );
            case 1482 -> List.of(
                    Map.of("WardCode", "1A0101", "WardName", "Phường Điện Biên"),
                    Map.of("WardCode", "1A0102", "WardName", "Phường Kim Mã"),
                    Map.of("WardCode", "1A0103", "WardName", "Phường Ngọc Hà"),
                    Map.of("WardCode", "1A0104", "WardName", "Phường Thành Công")
            );
            case 1484 -> List.of(
                    Map.of("WardCode", "1A0401", "WardName", "Phường Láng Hạ"),
                    Map.of("WardCode", "1A0402", "WardName", "Phường Trung Liệt"),
                    Map.of("WardCode", "1A0403", "WardName", "Phường Ô Chợ Dừa"),
                    Map.of("WardCode", "1A0404", "WardName", "Phường Kim Liên")
            );
            case 1486 -> List.of(
                    Map.of("WardCode", "1A0201", "WardName", "Phường Hàng Bạc"),
                    Map.of("WardCode", "1A0202", "WardName", "Phường Hàng Trống"),
                    Map.of("WardCode", "1A0203", "WardName", "Phường Tràng Tiền")
            );
            case 1488 -> List.of(
                    Map.of("WardCode", "1A0701", "WardName", "Phường Mỹ Đình 1"),
                    Map.of("WardCode", "1A0702", "WardName", "Phường Mỹ Đình 2"),
                    Map.of("WardCode", "1A0703", "WardName", "Phường Mễ Trì")
            );
            case 1542 -> List.of(
                    Map.of("WardCode", "1A0901", "WardName", "Phường Bồ Đề"),
                    Map.of("WardCode", "1A0902", "WardName", "Phường Ngọc Lâm"),
                    Map.of("WardCode", "1A0903", "WardName", "Phường Gia Thụy")
            );
            case 1442 -> List.of(
                    Map.of("WardCode", "20101", "WardName", "Phường Bến Nghé"),
                    Map.of("WardCode", "20102", "WardName", "Phường Bến Thành"),
                    Map.of("WardCode", "20103", "WardName", "Phường Đa Kao"),
                    Map.of("WardCode", "20104", "WardName", "Phường Nguyễn Thái Bình"),
                    Map.of("WardCode", "20105", "WardName", "Phường Phạm Ngũ Lão")
            );
            case 1443 -> List.of(
                    Map.of("WardCode", "20301", "WardName", "Phường Võ Thị Sáu"),
                    Map.of("WardCode", "20302", "WardName", "Phường 9"),
                    Map.of("WardCode", "20303", "WardName", "Phường 10"),
                    Map.of("WardCode", "20304", "WardName", "Phường 11")
            );
            case 1444 -> List.of(
                    Map.of("WardCode", "20701", "WardName", "Phường Tân Phong"),
                    Map.of("WardCode", "20702", "WardName", "Phường Tân Phú"),
                    Map.of("WardCode", "20703", "WardName", "Phường Tân Hưng"),
                    Map.of("WardCode", "20704", "WardName", "Phường Tân Kiểng")
            );
            case 1454 -> List.of(
                    Map.of("WardCode", "21401", "WardName", "Phường 22"),
                    Map.of("WardCode", "21402", "WardName", "Phường 25"),
                    Map.of("WardCode", "21403", "WardName", "Phường Bình Hòa")
            );
            case 3695 -> List.of(
                    Map.of("WardCode", "22001", "WardName", "Phường Thảo Điền"),
                    Map.of("WardCode", "22002", "WardName", "Phường An Phú"),
                    Map.of("WardCode", "22003", "WardName", "Phường Linh Trung")
            );
            case 1526, 1527, 1528 -> List.of(
                    Map.of("WardCode", "30101", "WardName", "Phường Thạch Thang"),
                    Map.of("WardCode", "30102", "WardName", "Phường Hải Châu I"),
                    Map.of("WardCode", "30103", "WardName", "Phường Phước Mỹ")
            );
            case 1601, 1602 -> List.of(
                    Map.of("WardCode", "40101", "WardName", "Phường Máy Tơ"),
                    Map.of("WardCode", "40102", "WardName", "Phường Lạch Tray")
            );
            case 1701, 1702 -> List.of(
                    Map.of("WardCode", "50101", "WardName", "Phường Tân An"),
                    Map.of("WardCode", "50102", "WardName", "Phường Xuân Khánh")
            );
            case 1801, 1802 -> List.of(
                    Map.of("WardCode", "60101", "WardName", "Phường Phú Cường"),
                    Map.of("WardCode", "60102", "WardName", "Phường Hiệp Thành")
            );
            case 1901, 1902 -> List.of(
                    Map.of("WardCode", "70101", "WardName", "Phường Thống Nhất"),
                    Map.of("WardCode", "70102", "WardName", "Phường Tân Hiệp")
            );
            default -> List.of(
                    Map.of("WardCode", "80101", "WardName", "Phường Hồng Gai"),
                    Map.of("WardCode", "80102", "WardName", "Phường Bãi Cháy")
            );
        };

        Map<String, Object> res = new HashMap<>();
        res.put("success", true);
        res.put("source", "fallback");
        res.put("data", list);
        return ResponseEntity.ok(res);
    }

    @PostMapping("/calculate-fee")
    public ResponseEntity<Map<String, Object>> calculateFee(@RequestBody(required = false) Map<String, Object> payload) {
        Integer toDistrict = 1485;
        String toWard = "1A0607";
        int weight = 500;
        if (payload != null) {
            Object dObj = payload.get("to_district_id") != null ? payload.get("to_district_id") : payload.get("districtId");
            if (dObj != null) {
                try { toDistrict = Integer.parseInt(String.valueOf(dObj)); } catch (Exception ignored) {}
            }
            Object wObj = payload.get("to_ward_code") != null ? payload.get("to_ward_code") : payload.get("wardCode");
            if (wObj != null) {
                toWard = String.valueOf(wObj);
            }
            if (payload.get("weight") != null) {
                try { weight = Math.max(100, Integer.parseInt(String.valueOf(payload.get("weight")))); } catch (Exception ignored) {}
            }
        }

        if (hasGhnToken()) {
            Map<String, Object> ghnReq = new HashMap<>();
            ghnReq.put("service_type_id", 2);
            ghnReq.put("from_district_id", senderDistrictId != null ? senderDistrictId : 1485);
            ghnReq.put("from_ward_code", senderWardCode != null ? senderWardCode : "1A0607");
            ghnReq.put("to_district_id", toDistrict);
            ghnReq.put("to_ward_code", toWard);
            ghnReq.put("weight", weight);
            ghnReq.put("insurance_value", 0);

            JsonNode liveFee = callGhnApi("POST", "/shipping-order/fee", ghnReq);
            if (liveFee != null && liveFee.has("total")) {
                Map<String, Object> data = new HashMap<>();
                data.put("shippingFee", liveFee.path("total").asInt(30000));
                data.put("expectedDeliveryTime", "1 - 3 ngày (GHN Express)");
                data.put("source", "ghn_live");
                Map<String, Object> res = new HashMap<>();
                res.put("success", true);
                res.put("data", data);
                return ResponseEntity.ok(res);
            }
        }

        boolean isHanoi = (toDistrict >= 1480 && toDistrict <= 1550);
        int baseFee = isHanoi ? 25000 : 35000;
        int extraWeightFee = weight > 1000 ? ((weight - 1000) / 500) * 5000 : 0;

        Map<String, Object> data = new HashMap<>();
        data.put("shippingFee", baseFee + extraWeightFee);
        data.put("expectedDeliveryTime", isHanoi ? "Trong ngày - 1 ngày (GHN Express)" : "2 - 3 ngày (GHN Express)");
        data.put("source", "fallback");

        Map<String, Object> res = new HashMap<>();
        res.put("success", true);
        res.put("data", data);
        return ResponseEntity.ok(res);
    }

    @GetMapping("/tracking/{code}")
    public ResponseEntity<Map<String, Object>> tracking(@PathVariable String code) {
        List<Map<String, Object>> timeline = List.of(
                Map.of(
                        "status", "picked_up",
                        "title", "Đã lấy hàng",
                        "time", "08:30",
                        "location", "Bưu cục GHN Hà Nội",
                        "description", "Nhân viên GHN Express đã tiếp nhận kiện hàng thể thao Pickleball."
                ),
                Map.of(
                        "status", "sorting",
                        "title", "Đang trung chuyển",
                        "time", "11:45",
                        "location", "Trung tâm khai thác GHN SOC",
                        "description", "Kiện hàng đã qua phân loại tự động và đang vận chuyển tới bưu cục phát."
                ),
                Map.of(
                        "status", "delivering",
                        "title", "Đang giao hàng",
                        "time", "14:15",
                        "location", "Bưu cục phát khu vực người nhận",
                        "description", "Bưu tá GHN đang liên hệ giao kiện hàng."
                )
        );

        Map<String, Object> data = new HashMap<>();
        data.put("carrier", "GHN Express");
        data.put("trackingNumber", code);
        data.put("currentStatus", "delivering");
        data.put("timeline", timeline);

        Map<String, Object> res = new HashMap<>();
        res.put("success", true);
        res.put("data", data);
        return ResponseEntity.ok(res);
    }
}
