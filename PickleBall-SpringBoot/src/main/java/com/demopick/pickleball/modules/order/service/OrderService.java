package com.demopick.pickleball.modules.order.service;

import com.demopick.pickleball.common.exception.ApiException;
import com.demopick.pickleball.common.service.EmailService;
import com.demopick.pickleball.common.util.QrCodeGenerator;
import com.demopick.pickleball.common.util.VoucherValidator;
import com.demopick.pickleball.modules.booking.entity.Court;
import com.demopick.pickleball.modules.booking.entity.Hold;
import com.demopick.pickleball.modules.booking.entity.TimeSlot;
import com.demopick.pickleball.modules.booking.repository.CourtRepository;
import com.demopick.pickleball.modules.booking.repository.HoldRepository;
import com.demopick.pickleball.modules.booking.repository.TimeSlotRepository;
import com.demopick.pickleball.modules.order.dto.CheckoutRequest;
import com.demopick.pickleball.modules.order.dto.CheckoutResponse;
import com.demopick.pickleball.modules.order.dto.CreateOrderRequest;
import com.demopick.pickleball.modules.order.dto.CreateOrderResponse;
import com.demopick.pickleball.modules.order.entity.Order;
import com.demopick.pickleball.modules.order.entity.OrderItem;
import com.demopick.pickleball.modules.order.entity.PaymentTransaction;
import com.demopick.pickleball.modules.order.entity.VietQrSetting;
import com.demopick.pickleball.modules.order.repository.OrderItemRepository;
import com.demopick.pickleball.modules.order.repository.OrderRepository;
import com.demopick.pickleball.modules.order.repository.PaymentTransactionRepository;
import com.demopick.pickleball.modules.shop.entity.Product;
import com.demopick.pickleball.modules.shop.entity.ProductVariant;
import com.demopick.pickleball.modules.shop.entity.Voucher;
import com.demopick.pickleball.modules.shop.repository.ProductRepository;
import com.demopick.pickleball.modules.shop.repository.ProductVariantRepository;
import com.demopick.pickleball.modules.shop.repository.VoucherRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;

@Service
public class OrderService {

    private static final Logger log = LoggerFactory.getLogger(OrderService.class);
    public static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    public enum WebhookResult {
        NEWLY_PROCESSED,
        ALREADY_PAID
    }

    private final OrderRepository orderRepository;
    private final OrderItemRepository orderItemRepository;
    private final TimeSlotRepository timeSlotRepository;
    private final CourtRepository courtRepository;
    private final HoldRepository holdRepository;
    private final ProductRepository productRepository;
    private final ProductVariantRepository productVariantRepository;
    private final VoucherRepository voucherRepository;
    private final EmailService emailService;
    private final PaymentTransactionRepository paymentTransactionRepository;
    private final VietQrSettingService vietQrSettingService;
    private final MoMoPaymentService momoPaymentService;

    @Value("${momo.gateway-url:}")
    private String momoGatewayUrl;

    @Value("${momo.redirect-url:https://pickleball-manhtien.vercel.app/payment/momo/callback}")
    private String momoRedirectUrl;

    public OrderService(
            OrderRepository orderRepository,
            OrderItemRepository orderItemRepository,
            TimeSlotRepository timeSlotRepository,
            CourtRepository courtRepository,
            HoldRepository holdRepository,
            ProductRepository productRepository,
            ProductVariantRepository productVariantRepository,
            VoucherRepository voucherRepository,
            EmailService emailService,
            PaymentTransactionRepository paymentTransactionRepository,
            VietQrSettingService vietQrSettingService,
            MoMoPaymentService momoPaymentService
    ) {
        this.orderRepository = orderRepository;
        this.orderItemRepository = orderItemRepository;
        this.timeSlotRepository = timeSlotRepository;
        this.courtRepository = courtRepository;
        this.holdRepository = holdRepository;
        this.productRepository = productRepository;
        this.productVariantRepository = productVariantRepository;
        this.voucherRepository = voucherRepository;
        this.emailService = emailService;
        this.paymentTransactionRepository = paymentTransactionRepository;
        this.vietQrSettingService = vietQrSettingService;
        this.momoPaymentService = momoPaymentService;
    }

    private ProductVariant lockAndResolveVariant(Long variantId, Long productIdOrFallbackId) {
        if (variantId != null) {
            Optional<ProductVariant> byVar = productVariantRepository.findByIdWithLock(variantId);
            if (byVar.isPresent()) {
                return byVar.get();
            }
        }
        if (productIdOrFallbackId != null) {
            List<ProductVariant> byProd = productVariantRepository.findByProductIdWithLock(productIdOrFallbackId);
            if (!byProd.isEmpty()) {
                return byProd.get(0);
            }
            Optional<ProductVariant> byVarId = productVariantRepository.findByIdWithLock(productIdOrFallbackId);
            if (byVarId.isPresent()) {
                return byVarId.get();
            }
        }
        throw new ApiException("Không tìm thấy sản phẩm hoặc biến thể kho ID: " +
                (variantId != null ? variantId : productIdOrFallbackId), HttpStatus.NOT_FOUND);
    }

    private BigDecimal resolveDbVariantPrice(ProductVariant variant, Product product) {
        if (variant.getPriceOverride() != null && variant.getPriceOverride().compareTo(BigDecimal.ZERO) > 0) {
            return variant.getPriceOverride();
        }
        if (product != null && product.getBasePrice() != null && product.getBasePrice().compareTo(BigDecimal.ZERO) > 0) {
            return product.getBasePrice();
        }
        return variant.getPriceOverride() != null ? variant.getPriceOverride() : BigDecimal.ZERO;
    }

    private void validateAndLockSlotForCheckout(
            Long slotId,
            Long holdIdHint,
            Long userId,
            LocalDate today,
            LocalDateTime now,
            List<Hold> holdsToConvert,
            List<OrderItem> itemsToSave,
            BigDecimal[] runningTotal
    ) {
        TimeSlot slot = timeSlotRepository.findByIdWithLock(slotId)
                .orElseThrow(() -> new ApiException("Không tìm thấy ca sân ID: " + slotId, HttpStatus.NOT_FOUND));

        if (slot.getDate() != null && slot.getDate().isBefore(today)) {
            throw new ApiException("Không thể thanh toán ca sân của ngày đã qua (" + slot.getDate() + ").", HttpStatus.BAD_REQUEST);
        }

        Court court = slot.getCourtId() != null ? courtRepository.findById(slot.getCourtId()).orElse(null) : null;
        if (court != null && ("maintenance".equalsIgnoreCase(court.getStatus()) || "locked".equalsIgnoreCase(court.getStatus()))) {
            throw new ApiException("Sân " + court.getName() + " đang khóa bảo trì.", HttpStatus.CONFLICT);
        }
        if ("locked".equalsIgnoreCase(slot.getStatus()) || "maintenance".equalsIgnoreCase(slot.getStatus())) {
            throw new ApiException("Ca sân này đang tạm khóa bảo trì.", HttpStatus.CONFLICT);
        }

        if ("booked".equalsIgnoreCase(slot.getStatus())) {
            throw new ApiException("Ca sân (" + slot.getStartTime() + " - " + slot.getEndTime() + ") đã được đặt và thanh toán.", HttpStatus.CONFLICT);
        }

        Hold hold = null;
        if (holdIdHint != null) {
            Hold candidate = holdRepository.findById(holdIdHint).orElse(null);
            if (candidate != null && slotId.equals(candidate.getSlotId())) {
                hold = candidate;
            }
        }
        if (hold == null) {
            hold = holdRepository.findFirstBySlotId(slotId).orElse(null);
        }

        if (hold == null || !"active".equalsIgnoreCase(hold.getStatus()) || hold.getExpiresAt() == null || hold.getExpiresAt().isBefore(now)) {
            throw new ApiException("Thời gian giữ chỗ ca sân (10 phút) đã hết hạn hoặc không tồn tại. Vui lòng chọn lại ca sân.", HttpStatus.GONE);
        }

        if (hold.getUserId() != null && (userId == null || !userId.equals(hold.getUserId()))) {
            throw new ApiException("Lượt giữ chỗ ca sân này thuộc về tài khoản khác.", HttpStatus.FORBIDDEN);
        }

        holdsToConvert.add(hold);
        slot.setStatus("held");
        timeSlotRepository.save(slot);

        BigDecimal slotPrice = slot.getPrice() != null ? slot.getPrice() : BigDecimal.valueOf(150000);
        runningTotal[0] = runningTotal[0].add(slotPrice);

        String courtTitle = (court != null && court.getName() != null) ? court.getName() : ("Sân #" + slot.getCourtId());
        OrderItem slotItem = new OrderItem();
        slotItem.setItemType("booking_slot");
        slotItem.setReferenceId(slot.getId());
        slotItem.setItemName("Thuê ca " + courtTitle + " (" + slot.getStartTime() + " - " + slot.getEndTime() + ", " + slot.getDate() + ")");
        slotItem.setQuantity(1);
        slotItem.setUnitPrice(slotPrice);
        slotItem.setTotalPrice(slotPrice);
        itemsToSave.add(slotItem);
    }

    @Transactional(rollbackFor = Exception.class)
    public CheckoutResponse checkout(CheckoutRequest request, Long userId) {
        BigDecimal[] runningTotal = new BigDecimal[]{BigDecimal.ZERO};
        List<OrderItem> itemsToSave = new ArrayList<>();

        List<Long> bookingSlotIds = request.getEffectiveSlotIds().stream()
                .filter(Objects::nonNull)
                .distinct()
                .sorted()
                .toList();

        boolean hasCartItems = request.getCartItems() != null && !request.getCartItems().isEmpty();
        if (bookingSlotIds.isEmpty() && !hasCartItems) {
            throw new ApiException("Giỏ hàng trống, không có sản phẩm hoặc ca sân để thanh toán.", HttpStatus.BAD_REQUEST);
        }

        String orderType = "mixed";
        if (!bookingSlotIds.isEmpty() && !hasCartItems) {
            orderType = "booking";
        } else if (bookingSlotIds.isEmpty()) {
            orderType = "shop";
        }

        LocalDate today = LocalDate.now(VN_ZONE);
        LocalDateTime now = LocalDateTime.now(VN_ZONE);
        List<Hold> holdsToConvert = new ArrayList<>();

        for (Long slotId : bookingSlotIds) {
            validateAndLockSlotForCheckout(slotId, request.getHoldId(), userId, today, now, holdsToConvert, itemsToSave, runningTotal);
        }

        if (hasCartItems) {
            for (CheckoutRequest.CartItemDto item : request.getCartItems()) {
                int qty = (item.getQuantity() != null && item.getQuantity() > 0) ? item.getQuantity() : 1;
                ProductVariant variant = lockAndResolveVariant(item.getVariantId(), item.getVariantId());
                Product product = variant.getProductId() != null ? productRepository.findById(variant.getProductId()).orElse(null) : null;

                int currentStock = variant.getStockQty() != null ? variant.getStockQty() : 0;
                if (currentStock < qty) {
                    String pName = product != null ? product.getName() : variant.getSku();
                    throw new ApiException("Sản phẩm '" + pName + "' không đủ số lượng tồn kho (còn " + currentStock + ").", HttpStatus.UNPROCESSABLE_ENTITY);
                }

                BigDecimal itemPrice = resolveDbVariantPrice(variant, product);
                BigDecimal lineTotal = itemPrice.multiply(BigDecimal.valueOf(qty));
                runningTotal[0] = runningTotal[0].add(lineTotal);

                OrderItem prodItem = new OrderItem();
                prodItem.setItemType("product");
                prodItem.setReferenceId(variant.getId());
                prodItem.setItemName(product != null ? product.getName() : ("Sản phẩm " + variant.getSku()));
                prodItem.setItemSku(variant.getSku());
                prodItem.setQuantity(qty);
                prodItem.setUnitPrice(itemPrice);
                prodItem.setTotalPrice(lineTotal);
                itemsToSave.add(prodItem);

                variant.setStockQty(currentStock - qty);
                productVariantRepository.save(variant);
            }
        }

        BigDecimal subtotal = runningTotal[0];
        BigDecimal discountAmount = BigDecimal.ZERO;

        if (request.getVoucherCode() != null && !request.getVoucherCode().trim().isEmpty()) {
            String vCode = request.getVoucherCode().trim().toUpperCase();
            Voucher voucher = voucherRepository.findByCode(vCode).orElse(null);
            discountAmount = VoucherValidator.validateAndCalculateDiscount(voucher, subtotal);
            voucher.setUsedCount((voucher.getUsedCount() != null ? voucher.getUsedCount() : 0) + 1);
            voucherRepository.save(voucher);
        }

        BigDecimal finalTotal = subtotal.subtract(discountAmount).max(BigDecimal.ZERO);

        String datePrefix = now.format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        String orderCode = "ORD-" + datePrefix + "-" + (int) (1000 + Math.random() * 9000);

        Order order = new Order();
        order.setOrderCode(orderCode);
        order.setUserId(userId);
        order.setOrderType(orderType);
        order.setSubtotal(subtotal);
        order.setDiscount(discountAmount);
        order.setTotalAmount(finalTotal);
        order.setStatus("pending");
        order.setPaymentStatus("unpaid");
        order.setPaymentMethod(request.getPaymentMethod() != null ? request.getPaymentMethod() : "vietqr");
        order.setPickupNotes(request.getPickupNotes());
        order = orderRepository.save(order);

        for (OrderItem item : itemsToSave) {
            item.setOrder(order);
            item.setOrderId(order.getId());
            orderItemRepository.save(item);
        }

        for (Hold h : holdsToConvert) {
            h.setStatus("converted");
            holdRepository.save(h);
        }

        String payUrl;
        if ("momo".equalsIgnoreCase(request.getPaymentMethod())) {
            payUrl = momoPaymentService.createPaymentUrl(orderCode, finalTotal, request.getRedirectUrl());
        } else {
            String baseUrl = (momoGatewayUrl != null && !momoGatewayUrl.isBlank()) ? momoGatewayUrl : "/payment/vietqr";
            payUrl = baseUrl + "?orderId=" + orderCode + "&amount=" + finalTotal;
        }
        String qrCodeUrl = QrCodeGenerator.generateBase64QrDataUri("DEMOPICK-" + orderCode, 250);

        return new CheckoutResponse(
                orderCode,
                finalTotal,
                order.getPaymentMethod(),
                payUrl,
                qrCodeUrl
        );
    }

    @Transactional(rollbackFor = Exception.class)
    public CreateOrderResponse createOrder(CreateOrderRequest request, Long userId) {
        BigDecimal[] runningTotal = new BigDecimal[]{BigDecimal.ZERO};
        List<OrderItem> itemsToSave = new ArrayList<>();

        List<Long> rawSlotIds = new ArrayList<>(request.getEffectiveSlotIds());
        if (rawSlotIds.isEmpty() && request.getHoldId() != null) {
            Hold primaryHold = holdRepository.findById(request.getHoldId()).orElse(null);
            if (primaryHold == null) {
                throw new ApiException("Phiên giữ chỗ không tồn tại hoặc đã hết hạn.", HttpStatus.GONE);
            }
            if (primaryHold.getUserId() != null && (userId == null || !userId.equals(primaryHold.getUserId()))) {
                throw new ApiException("Phiên giữ chỗ này thuộc về tài khoản khác.", HttpStatus.FORBIDDEN);
            }
            if (primaryHold.getUserId() != null) {
                for (Hold uh : holdRepository.findByUserIdAndStatus(primaryHold.getUserId(), "active")) {
                    if (uh.getSlotId() != null) rawSlotIds.add(uh.getSlotId());
                }
            } else if (primaryHold.getSlotId() != null) {
                rawSlotIds.add(primaryHold.getSlotId());
            }
        }

        List<Long> bookingSlotIds = rawSlotIds.stream()
                .filter(Objects::nonNull)
                .distinct()
                .sorted()
                .toList();

        // 1. Process Merchandise Items strictly from DB with PESSIMISTIC_WRITE lock
        if (request.getItems() != null && !request.getItems().isEmpty()) {
            for (CreateOrderRequest.CreateOrderItemDto item : request.getItems()) {
                boolean isBookingItem = "booking".equalsIgnoreCase(item.getItemType())
                        || "booking_slot".equalsIgnoreCase(item.getItemType())
                        || (item.getName() != null && (
                                item.getName().toLowerCase().contains("thuê ca")
                                || item.getName().toLowerCase().contains("ca sân")
                                || item.getName().toLowerCase().contains("suất sân")
                        ))
                        || (item.getProductId() == null && item.getVariantId() == null && bookingSlotIds.contains(item.getId()));

                if (isBookingItem) {
                    continue;
                }

                int qty = (item.getQuantity() != null && item.getQuantity() > 0) ? item.getQuantity() : 1;
                Long lookupProdId = item.getProductId() != null ? item.getProductId() : item.getId();
                ProductVariant variant = lockAndResolveVariant(item.getVariantId(), lookupProdId);
                Product product = variant.getProductId() != null ? productRepository.findById(variant.getProductId()).orElse(null) : null;

                int currentStock = variant.getStockQty() != null ? variant.getStockQty() : 0;
                if (currentStock < qty) {
                    String prodTitle = product != null ? product.getName() : variant.getSku();
                    throw new ApiException("Sản phẩm '" + prodTitle + "' không đủ tồn kho (hiện còn " + currentStock + ").", HttpStatus.UNPROCESSABLE_ENTITY);
                }

                BigDecimal dbUnitPrice = resolveDbVariantPrice(variant, product);
                BigDecimal itemTotal = dbUnitPrice.multiply(BigDecimal.valueOf(qty));
                runningTotal[0] = runningTotal[0].add(itemTotal);

                OrderItem prodItem = new OrderItem();
                prodItem.setItemType("product");
                prodItem.setReferenceId(variant.getId());
                prodItem.setItemName(product != null ? product.getName() : (item.getName() != null ? item.getName() : variant.getSku()));
                prodItem.setItemSku(variant.getSku());
                prodItem.setQuantity(qty);
                prodItem.setUnitPrice(dbUnitPrice);
                prodItem.setTotalPrice(itemTotal);
                itemsToSave.add(prodItem);

                variant.setStockQty(currentStock - qty);
                productVariantRepository.save(variant);
            }
        }

        boolean hasPhysicalProducts = !itemsToSave.isEmpty();

        // 2. Process Booking Slots atomically with PESSIMISTIC_WRITE lock & Hold ownership check
        LocalDate today = LocalDate.now(VN_ZONE);
        LocalDateTime now = LocalDateTime.now(VN_ZONE);
        List<Hold> holdsToConvert = new ArrayList<>();

        if (!bookingSlotIds.isEmpty()) {
            for (Long slotId : bookingSlotIds) {
                validateAndLockSlotForCheckout(slotId, request.getHoldId(), userId, today, now, holdsToConvert, itemsToSave, runningTotal);
            }
        }

        if (itemsToSave.isEmpty()) {
            throw new ApiException("Đơn hàng không có sản phẩm hoặc ca sân hợp lệ.", HttpStatus.BAD_REQUEST);
        }

        String orderType;
        if (!bookingSlotIds.isEmpty() && hasPhysicalProducts) {
            orderType = "mixed";
        } else if (!bookingSlotIds.isEmpty()) {
            orderType = "booking";
        } else {
            orderType = "shop";
        }

        BigDecimal subtotal = runningTotal[0];
        BigDecimal discountAmount = BigDecimal.ZERO;

        // 3. Validate & calculate Voucher strictly from DB (never trust raw client discount field)
        if (request.getVoucherCode() != null && !request.getVoucherCode().trim().isEmpty()) {
            String vCode = request.getVoucherCode().trim().toUpperCase();
            Voucher voucher = voucherRepository.findByCode(vCode).orElse(null);
            discountAmount = VoucherValidator.validateAndCalculateDiscount(voucher, subtotal);
            voucher.setUsedCount((voucher.getUsedCount() != null ? voucher.getUsedCount() : 0) + 1);
            voucherRepository.save(voucher);
        }

        BigDecimal shippingFee = BigDecimal.ZERO;
        if (hasPhysicalProducts) {
            if (request.getShippingFee() != null && request.getShippingFee().compareTo(BigDecimal.valueOf(15000)) >= 0) {
                shippingFee = request.getShippingFee().min(BigDecimal.valueOf(150000));
            } else {
                shippingFee = BigDecimal.valueOf(30000);
            }
        }

        BigDecimal finalTotal = subtotal.subtract(discountAmount).add(shippingFee).max(BigDecimal.ZERO);

        String datePrefix = now.format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        String orderCode = "ORD-" + datePrefix + "-" + (int) (1000 + Math.random() * 9000);

        String paymentMethod = request.getPaymentMethod() != null ? request.getPaymentMethod().trim().toLowerCase() : "vietqr";

        Order order = new Order();
        order.setOrderCode(orderCode);
        order.setUserId(userId);
        order.setCustomerName(request.getShippingName());
        order.setCustomerPhone(request.getShippingPhone());
        order.setCustomerEmail(request.getCustomerEmail());
        order.setShippingAddress(request.getShippingAddress());
        order.setPaymentMethod(paymentMethod);
        order.setOrderType(orderType);
        order.setSubtotal(subtotal);
        order.setDiscount(discountAmount);
        order.setShippingFee(shippingFee);
        order.setTotalAmount(finalTotal);
        order.setStatus("pending");
        order.setPaymentStatus("unpaid");

        order = orderRepository.save(order);

        for (OrderItem item : itemsToSave) {
            item.setOrder(order);
            item.setOrderId(order.getId());
            orderItemRepository.save(item);
        }
        order.setItems(itemsToSave);

        for (Hold h : holdsToConvert) {
            h.setStatus("converted");
            holdRepository.save(h);
        }

        // 5. Generate Payment URL & Internal ZXing QR Code
        String payUrl = null;
        if ("momo".equalsIgnoreCase(paymentMethod)) {
            payUrl = momoPaymentService.createPaymentUrl(orderCode, finalTotal, request.getRedirectUrl());
        } else if ("vietqr".equalsIgnoreCase(paymentMethod)) {
            payUrl = "/payment/vietqr?orderId=" + orderCode + "&amount=" + finalTotal;
        }

        String qrCodeUrl;
        if ("vietqr".equalsIgnoreCase(paymentMethod)) {
            VietQrSetting setting = vietQrSettingService.getSetting();
            String encodedAccountName = "";
            try {
                encodedAccountName = java.net.URLEncoder.encode(setting.getAccountName(), java.nio.charset.StandardCharsets.UTF_8);
            } catch (Exception ignored) {}
            qrCodeUrl = String.format("https://img.vietqr.io/image/%s-%s-compact2.png?amount=%s&addInfo=%s&accountName=%s",
                    setting.getBankId(), setting.getAccountNo(), finalTotal.longValue(), orderCode, encodedAccountName);
        } else {
            qrCodeUrl = QrCodeGenerator.generateBase64QrDataUri("DEMOPICK-" + orderCode, 250);
        }

        if ("cod".equalsIgnoreCase(paymentMethod)) {
            // Mark COD booking slots as booked immediately upon order confirmation
            for (OrderItem item : itemsToSave) {
                if ("booking_slot".equalsIgnoreCase(item.getItemType()) && item.getReferenceId() != null) {
                    timeSlotRepository.findById(item.getReferenceId()).ifPresent(ts -> {
                        ts.setStatus("booked");
                        timeSlotRepository.save(ts);
                    });
                    List<Hold> holds = holdRepository.findBySlotId(item.getReferenceId());
                    if (!holds.isEmpty()) {
                        holdRepository.deleteAll(holds);
                    }
                }
            }
            try {
                emailService.sendPaymentSuccessEmail(order, itemsToSave);
                List<OrderItem> bookingSlots = itemsToSave.stream()
                        .filter(i -> "booking_slot".equalsIgnoreCase(i.getItemType()))
                        .toList();
                if (!bookingSlots.isEmpty()) {
                    emailService.sendCourtBookingSuccessEmail(order, bookingSlots);
                }
            } catch (Exception ex) {
                log.warn("Could not send confirmation email for COD order #{}: {}", order.getOrderCode(), ex.getMessage());
            }
        }

        return new CreateOrderResponse(
                orderCode,
                finalTotal,
                paymentMethod,
                "unpaid",
                payUrl,
                qrCodeUrl
        );
    }

    /**
     * Chốt hóa đơn trực tiếp tại Quầy Lễ tân POS (lưu trực tiếp TiDB Cloud, trừ kho thật, ghi nhận giao dịch).
     */
    @Transactional(rollbackFor = Exception.class)
    @SuppressWarnings("unchecked")
    public Map<String, Object> createPosOrder(Map<String, Object> payload, Long staffUserId) {
        if (payload == null) {
            throw new ApiException("Dữ liệu hóa đơn POS không hợp lệ.", HttpStatus.BAD_REQUEST);
        }

        String customerName = payload.get("customer_name") != null ? String.valueOf(payload.get("customer_name")).trim() : "Khách lẻ tại quầy";
        if (customerName.isBlank()) customerName = "Khách lẻ tại quầy";
        String customerPhone = payload.get("customer_phone") != null ? String.valueOf(payload.get("customer_phone")).trim() : "";
        String paymentMethod = payload.get("payment_method") != null ? String.valueOf(payload.get("payment_method")).trim().toLowerCase() : "cash";
        String notes = payload.get("notes") != null ? String.valueOf(payload.get("notes")).trim() : "Thanh toán trực tiếp tại quầy POS";

        List<Map<String, Object>> rawItems = (List<Map<String, Object>>) payload.get("items");
        if (rawItems == null || rawItems.isEmpty()) {
            throw new ApiException("Giỏ hàng POS đang trống.", HttpStatus.BAD_REQUEST);
        }

        BigDecimal subtotal = BigDecimal.ZERO;
        List<OrderItem> itemsToSave = new ArrayList<>();
        Set<Long> courtIdsToClearSession = new HashSet<>();

        for (Map<String, Object> raw : rawItems) {
            String type = raw.get("type") != null ? String.valueOf(raw.get("type")).trim().toLowerCase()
                    : (raw.get("item_type") != null ? String.valueOf(raw.get("item_type")).trim().toLowerCase() : "product");
            int qty = raw.get("quantity") != null ? Math.max(1, Integer.parseInt(String.valueOf(raw.get("quantity")))) : 1;
            String rawName = raw.get("name") != null ? String.valueOf(raw.get("name")) : "Dịch vụ POS";

            boolean isCourtFee = "court".equals(type) || "court_fee".equals(type) || "booking".equals(type) || "booking_slot".equals(type)
                    || rawName.toLowerCase().contains("tiền sân") || rawName.toLowerCase().contains("phí sân") || rawName.toLowerCase().contains("thuê sân");

            if (isCourtFee) {
                BigDecimal courtPrice = raw.get("price") != null
                        ? new BigDecimal(String.valueOf(raw.get("price")))
                        : BigDecimal.ZERO;
                if (courtPrice.compareTo(BigDecimal.ZERO) < 0) courtPrice = BigDecimal.ZERO;
                BigDecimal lineTotal = courtPrice.multiply(BigDecimal.valueOf(qty));
                subtotal = subtotal.add(lineTotal);

                Long courtId = null;
                if (raw.get("court_id") != null) {
                    try { courtId = Long.parseLong(String.valueOf(raw.get("court_id"))); } catch (Exception ignored) {}
                }
                if (courtId != null) {
                    courtIdsToClearSession.add(courtId);
                }

                OrderItem ci = new OrderItem();
                ci.setItemType("booking_slot");
                ci.setReferenceId(courtId != null ? courtId : 0L);
                ci.setItemName(rawName);
                ci.setItemSku("POS-COURT");
                ci.setQuantity(qty);
                ci.setUnitPrice(courtPrice);
                ci.setTotalPrice(lineTotal);
                itemsToSave.add(ci);
            } else {
                Long variantId = null;
                Long productId = null;
                if (raw.get("variant_id") != null) {
                    try { variantId = Long.parseLong(String.valueOf(raw.get("variant_id"))); } catch (Exception ignored) {}
                }
                if (raw.get("product_id") != null) {
                    try { productId = Long.parseLong(String.valueOf(raw.get("product_id"))); } catch (Exception ignored) {}
                }
                if (productId == null && raw.get("id") != null) {
                    try { productId = Long.parseLong(String.valueOf(raw.get("id"))); } catch (Exception ignored) {}
                }

                ProductVariant variant = lockAndResolveVariant(variantId, productId);
                Product product = variant.getProductId() != null ? productRepository.findById(variant.getProductId()).orElse(null) : null;

                int currentStock = variant.getStockQty() != null ? variant.getStockQty() : 0;
                if (currentStock < qty) {
                    String title = product != null ? product.getName() : rawName;
                    throw new ApiException("Mặt hàng quầy '" + title + "' không đủ tồn kho (hiện còn " + currentStock + ").", HttpStatus.UNPROCESSABLE_ENTITY);
                }

                BigDecimal unitPrice = resolveDbVariantPrice(variant, product);
                BigDecimal lineTotal = unitPrice.multiply(BigDecimal.valueOf(qty));
                subtotal = subtotal.add(lineTotal);

                variant.setStockQty(currentStock - qty);
                productVariantRepository.save(variant);

                OrderItem pi = new OrderItem();
                pi.setItemType("product");
                pi.setReferenceId(variant.getId());
                pi.setItemName(product != null ? product.getName() : rawName);
                pi.setItemSku(variant.getSku());
                pi.setQuantity(qty);
                pi.setUnitPrice(unitPrice);
                pi.setTotalPrice(lineTotal);
                itemsToSave.add(pi);
            }
        }

        if (payload.get("court_id") != null) {
            try {
                courtIdsToClearSession.add(Long.parseLong(String.valueOf(payload.get("court_id"))));
            } catch (Exception ignored) {}
        }

        BigDecimal discountAmount = BigDecimal.ZERO;
        if (payload.get("voucher_code") != null && !String.valueOf(payload.get("voucher_code")).isBlank()) {
            String vCode = String.valueOf(payload.get("voucher_code")).trim().toUpperCase();
            Voucher voucher = voucherRepository.findByCode(vCode).orElse(null);
            discountAmount = VoucherValidator.validateAndCalculateDiscount(voucher, subtotal);
            voucher.setUsedCount((voucher.getUsedCount() != null ? voucher.getUsedCount() : 0) + 1);
            voucherRepository.save(voucher);
        }

        BigDecimal finalTotal = subtotal.subtract(discountAmount).max(BigDecimal.ZERO);
        LocalDateTime now = LocalDateTime.now(VN_ZONE);
        String datePrefix = now.format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        String orderCode = "POS-" + datePrefix + "-" + (int) (1000 + Math.random() * 9000);

        Order order = new Order();
        order.setOrderCode(orderCode);
        order.setUserId(staffUserId);
        order.setCustomerName(customerName);
        order.setCustomerPhone(customerPhone);
        order.setShippingAddress("Nhận trực tiếp tại Quầy CLB");
        order.setPaymentMethod(paymentMethod);
        order.setOrderType("pos");
        order.setSubtotal(subtotal);
        order.setDiscount(discountAmount);
        order.setShippingFee(BigDecimal.ZERO);
        order.setTotalAmount(finalTotal);
        order.setStatus("completed");
        order.setPaymentStatus("paid");
        order.setPickupNotes(notes);
        order.setCheckedInAt(now);
        order = orderRepository.save(order);

        for (OrderItem item : itemsToSave) {
            item.setOrder(order);
            item.setOrderId(order.getId());
            orderItemRepository.save(item);
        }
        order.setItems(itemsToSave);

        for (Long cid : courtIdsToClearSession) {
            courtRepository.findById(cid).ifPresent(c -> {
                if (!"maintenance".equalsIgnoreCase(c.getStatus())) {
                    c.setStatus("active");
                }
                c.setLiveSessionCustomer(null);
                c.setLiveSessionPhone(null);
                c.setLiveSessionStartedAt(null);
                c.setLiveSessionDuration(null);
                c.setLiveHourlyRate(null);
                c.setLiveTabJson(null);
                courtRepository.save(c);
            });
        }

        VietQrSetting setting = vietQrSettingService.getSetting();
        PaymentTransaction tx = new PaymentTransaction();
        tx.setOrderCode(orderCode);
        tx.setOrderId(order.getId());
        tx.setPaymentMethod(paymentMethod);
        tx.setBankId(setting.getBankId());
        tx.setBankName("cash".equalsIgnoreCase(paymentMethod) ? "Tiền mặt tại quầy POS" : setting.getBankName());
        tx.setAccountNo(setting.getAccountNo());
        tx.setAccountName(setting.getAccountName());
        tx.setAmount(finalTotal);
        tx.setTransferContent(orderCode);
        tx.setStatus("COMPLETED");
        tx.setTransactionId("POS-TX-" + System.currentTimeMillis());
        tx.setCreatedAt(now);
        paymentTransactionRepository.save(tx);

        Map<String, Object> res = new HashMap<>();
        res.put("order", order);
        res.put("order_code", orderCode);
        res.put("total_amount", finalTotal);
        res.put("subtotal", subtotal);
        res.put("discount", discountAmount);
        res.put("payment_method", paymentMethod);
        res.put("qr_code", QrCodeGenerator.generateBase64QrDataUri("DEMOPICK-" + orderCode, 220));
        res.put("created_at", now.toString());
        return res;
    }

    public Order getOrderByCode(String orderCode) {
        try {
            Long orderId = Long.parseLong(orderCode);
            Optional<Order> byId = orderRepository.findById(orderId);
            if (byId.isPresent()) return byId.get();
        } catch (NumberFormatException ignored) {}

        return orderRepository.findByOrderCode(orderCode)
                .orElseThrow(() -> new ApiException("Không tìm thấy đơn hàng: " + orderCode, HttpStatus.NOT_FOUND));
    }

    public Order getOrderByCodeForActor(String orderCode, Long actorUserId, boolean isStaffOrAdmin) {
        Order order = getOrderByCode(orderCode);
        if (!isStaffOrAdmin) {
            if (actorUserId == null || order.getUserId() == null || !order.getUserId().equals(actorUserId)) {
                throw new ApiException("Bạn không có quyền xem đơn hàng của tài khoản khác.", HttpStatus.FORBIDDEN);
            }
        }
        return order;
    }

    public List<Order> getUserOrders(Long userId) {
        return orderRepository.findByUserIdOrderByCreatedAtDesc(userId);
    }

    public List<Order> getAllOrders() {
        return orderRepository.findAllByOrderByCreatedAtDesc();
    }

    @Transactional(rollbackFor = Exception.class)
    public WebhookResult handleMoMoWebhook(Map<String, Object> payload) {
        log.info("Received MoMo Webhook payload: {}", payload);
        if (payload == null || !momoPaymentService.verifyWebhookSignature(payload)) {
            throw new ApiException("Chữ ký số HMAC-SHA256 không hợp lệ (Invalid signature).", HttpStatus.BAD_REQUEST);
        }

        Object rawOrderId = payload.get("orderId") != null ? payload.get("orderId") : payload.get("orderCode");
        if (rawOrderId == null || String.valueOf(rawOrderId).isBlank()) {
            throw new ApiException("Thiếu mã đơn hàng orderId trong MoMo Webhook.", HttpStatus.BAD_REQUEST);
        }

        String fullOrderId = String.valueOf(rawOrderId).trim();
        String orderCode = fullOrderId.split("_")[0];

        Order order = orderRepository.findByOrderCode(orderCode)
                .or(() -> orderRepository.findByOrderCode(fullOrderId))
                .orElseThrow(() -> new ApiException("Không tìm thấy đơn hàng: " + orderCode, HttpStatus.NOT_FOUND));

        // Verify payment amount matches order total
        if (payload.get("amount") != null && order.getTotalAmount() != null) {
            long paidAmount;
            try {
                paidAmount = new BigDecimal(String.valueOf(payload.get("amount"))).longValue();
            } catch (Exception e) {
                throw new ApiException("Số tiền thanh toán không hợp lệ.", HttpStatus.BAD_REQUEST);
            }
            if (paidAmount != order.getTotalAmount().longValue()) {
                throw new ApiException("Số tiền thanh toán MoMo không khớp với giá trị đơn hàng.", HttpStatus.BAD_REQUEST);
            }
        }

        // Idempotent: if already paid, do not re-apply
        if ("paid".equalsIgnoreCase(order.getPaymentStatus()) || "completed".equalsIgnoreCase(order.getPaymentStatus())) {
            log.info("MoMo Webhook idempotent hit: Order {} already paid.", orderCode);
            return WebhookResult.ALREADY_PAID;
        }

        String resultCodeStr = payload.get("resultCode") != null ? String.valueOf(payload.get("resultCode")) : "-1";
        boolean isSuccess = "0".equals(resultCodeStr);

        applyPaymentOutcome(order, isSuccess);
        return WebhookResult.NEWLY_PROCESSED;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean verifyMomoPayment(Map<String, Object> payload) {
        WebhookResult res = handleMoMoWebhook(payload);
        return res == WebhookResult.NEWLY_PROCESSED || res == WebhookResult.ALREADY_PAID;
    }

    private void applyPaymentOutcome(Order order, boolean isSuccess) {
        List<OrderItem> items = orderItemRepository.findByOrderId(order.getId());
        if (isSuccess) {
            order.setPaymentStatus("paid");
            order.setStatus("confirmed");
            orderRepository.save(order);

            for (OrderItem item : items) {
                if ("booking_slot".equalsIgnoreCase(item.getItemType()) && item.getReferenceId() != null) {
                    timeSlotRepository.findById(item.getReferenceId()).ifPresent(slot -> {
                        slot.setStatus("booked");
                        timeSlotRepository.save(slot);
                    });
                    List<Hold> holds = holdRepository.findBySlotId(item.getReferenceId());
                    if (!holds.isEmpty()) {
                        holdRepository.deleteAll(holds);
                    }
                }
            }

            try {
                emailService.sendPaymentSuccessEmail(order, items);
                List<OrderItem> bookingSlots = items.stream()
                        .filter(i -> "booking_slot".equalsIgnoreCase(i.getItemType()))
                        .toList();
                if (!bookingSlots.isEmpty()) {
                    emailService.sendCourtBookingSuccessEmail(order, bookingSlots);
                }
            } catch (Exception ex) {
                log.warn("Could not send confirmation email for order #{}: {}", order.getOrderCode(), ex.getMessage());
            }
        } else {
            order.setPaymentStatus("unpaid");
            orderRepository.save(order);
            releaseSlotsAndRestock(order, items, false);
        }
    }

    private void releaseSlotsAndRestock(Order order, List<OrderItem> items, boolean restockProducts) {
        for (OrderItem item : items) {
            if ("booking_slot".equalsIgnoreCase(item.getItemType()) && item.getReferenceId() != null) {
                TimeSlot slot = timeSlotRepository.findById(item.getReferenceId()).orElse(null);
                if (slot != null && !"available".equalsIgnoreCase(slot.getStatus())) {
                    if (!"paid".equalsIgnoreCase(order.getPaymentStatus()) || "cancelled".equalsIgnoreCase(order.getStatus()) || "refunded".equalsIgnoreCase(order.getPaymentStatus())) {
                        slot.setStatus("available");
                        timeSlotRepository.save(slot);
                    }
                }
                List<Hold> holds = holdRepository.findBySlotId(item.getReferenceId());
                if (!holds.isEmpty()) {
                    holdRepository.deleteAll(holds);
                }
            } else if (restockProducts && "product".equalsIgnoreCase(item.getItemType()) && item.getReferenceId() != null) {
                productVariantRepository.findByIdWithLock(item.getReferenceId()).ifPresent(variant -> {
                    int qty = item.getQuantity() != null ? item.getQuantity() : 0;
                    int cur = variant.getStockQty() != null ? variant.getStockQty() : 0;
                    variant.setStockQty(cur + qty);
                    productVariantRepository.save(variant);
                });
            }
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public Order cancelOrder(String orderCode, String reason, Long actorUserId, boolean isStaffOrAdmin) {
        Order order = getOrderByCode(orderCode);

        if (!isStaffOrAdmin) {
            if (actorUserId == null || order.getUserId() == null || !order.getUserId().equals(actorUserId)) {
                throw new ApiException("Bạn không có quyền hủy đơn hàng của tài khoản khác.", HttpStatus.FORBIDDEN);
            }
        }

        if ("cancelled".equalsIgnoreCase(order.getStatus())) {
            return order;
        }

        List<OrderItem> items = orderItemRepository.findByOrderId(order.getId());
        if (!isStaffOrAdmin) {
            LocalDate today = LocalDate.now(VN_ZONE);
            LocalTime nowTime = LocalTime.now(VN_ZONE);
            for (OrderItem item : items) {
                if ("booking_slot".equalsIgnoreCase(item.getItemType()) && item.getReferenceId() != null) {
                    TimeSlot slot = timeSlotRepository.findById(item.getReferenceId()).orElse(null);
                    if (slot != null && slot.getDate() != null) {
                        if (slot.getDate().isBefore(today)) {
                            throw new ApiException("Không thể hủy vé đặt sân: Ca thi đấu đã diễn ra trong quá khứ (" + slot.getDate() + ").", HttpStatus.BAD_REQUEST);
                        }
                        if (slot.getDate().isEqual(today)) {
                            LocalTime startTime = slot.getStartTime() != null ? slot.getStartTime() : LocalTime.of(8, 0);
                            if (nowTime.isAfter(startTime)) {
                                throw new ApiException("Không thể hủy vé đặt sân: Ca thi đấu hôm nay (" + startTime + ") đã bắt đầu hoặc kết thúc.", HttpStatus.BAD_REQUEST);
                            }
                            if (nowTime.plusHours(1).isAfter(startTime)) {
                                throw new ApiException("Không thể hủy vé đặt sân: Ca thi đấu bắt đầu trong vòng dưới 1 giờ.", HttpStatus.BAD_REQUEST);
                            }
                        }
                    }
                }
            }
        }

        order.setStatus("cancelled");
        if (reason != null && !reason.isBlank()) {
            order.setPickupNotes(order.getPickupNotes() != null ? order.getPickupNotes() + " | Lý do: " + reason : "Lý do hủy: " + reason);
        }
        order = orderRepository.save(order);

        releaseSlotsAndRestock(order, items, true);
        return order;
    }

    public Order cancelOrder(String orderCode, String reason, Long userId) {
        return cancelOrder(orderCode, reason, userId, userId == null);
    }

    @Transactional(rollbackFor = Exception.class)
    public Order updateOrderStatus(String idOrCode, String newStatus) {
        if (newStatus == null || newStatus.isBlank()) {
            throw new ApiException("Trạng thái đơn hàng không hợp lệ.", HttpStatus.BAD_REQUEST);
        }

        Order order = getOrderByCode(idOrCode);

        String normalizedStatus = newStatus.trim().toLowerCase();
        if (normalizedStatus.contains("hủy") || normalizedStatus.contains("cancel")) {
            return cancelOrder(order.getOrderCode(), "Quản trị viên cập nhật trạng thái hủy", null, true);
        }

        if (normalizedStatus.contains("hoàn") && normalizedStatus.contains("tiền") || normalizedStatus.contains("refund")) {
            order.setStatus("refunded");
            order.setPaymentStatus("refunded");
        } else if (normalizedStatus.contains("xác nhận") || normalizedStatus.contains("confirm")) {
            order.setStatus("confirmed");
        } else if (normalizedStatus.contains("giao") || normalizedStatus.contains("ship")) {
            order.setStatus("shipping");
        } else if (normalizedStatus.contains("hoàn tất") || normalizedStatus.contains("complete")) {
            order.setStatus("completed");
        } else {
            order.setStatus(normalizedStatus);
        }

        Order savedOrder = orderRepository.save(order);
        try {
            emailService.sendOrderStatusUpdateEmail(savedOrder, savedOrder.getStatus(), savedOrder.getTrackingCode());
        } catch (Exception ex) {
            log.warn("Could not send order status update email for #{}: {}", savedOrder.getOrderCode(), ex.getMessage());
        }

        return savedOrder;
    }

    @Transactional(rollbackFor = Exception.class)
    public Order confirmRefund(String orderCode, String refundTransId, String refundNote) {
        Order order = getOrderByCode(orderCode);

        order.setStatus("refunded");
        order.setPaymentStatus("refunded");
        String note = "Hoàn tiền thành công.";
        if (refundTransId != null && !refundTransId.isBlank()) note += " Mã GD hoàn: " + refundTransId;
        if (refundNote != null && !refundNote.isBlank()) note += " (" + refundNote + ")";
        order.setPickupNotes(order.getPickupNotes() != null ? order.getPickupNotes() + " | " + note : note);

        List<OrderItem> items = orderItemRepository.findByOrderId(order.getId());
        order = orderRepository.save(order);
        releaseSlotsAndRestock(order, items, false);
        return order;
    }

    /**
     * Tự động hủy các đơn chưa thanh toán quá 15 phút bằng truy vấn JPA tối ưu (không dùng findAll).
     */
    @Scheduled(fixedRate = 60000)
    @Transactional
    public void autoReleaseUnpaidOrderSlots() {
        LocalDateTime cutoff = LocalDateTime.now(VN_ZONE).minusMinutes(15);
        List<Order> expiredOrders = orderRepository.findByStatusIgnoreCaseAndPaymentStatusIgnoreCaseAndCreatedAtBefore(
                "pending", "unpaid", cutoff
        );

        for (Order order : expiredOrders) {
            if ("cod".equalsIgnoreCase(order.getPaymentMethod())) {
                continue;
            }
            log.info("Auto cancelling timed-out unpaid order: {}", order.getOrderCode());
            try {
                cancelOrder(order.getOrderCode(), "Hết thời gian chờ thanh toán (15 phút)", null, true);
            } catch (Exception ex) {
                log.error("Failed to auto cancel expired order {}", order.getOrderCode(), ex);
            }
        }
    }

    /**
     * Khách hàng thông báo đã thực hiện chuyển khoản VietQR (chờ Admin/Staff đối soát).
     */
    @Transactional(rollbackFor = Exception.class)
    public Order notifyCustomerTransfer(String orderIdOrCode, Long actorUserId, boolean isStaffOrAdmin) {
        Order order = getOrderByCodeForActor(orderIdOrCode, actorUserId, isStaffOrAdmin);
        if ("cancelled".equalsIgnoreCase(order.getStatus()) || "refunded".equalsIgnoreCase(order.getPaymentStatus())) {
            throw new ApiException("Đơn hàng #" + order.getOrderCode() + " đã bị hủy.", HttpStatus.BAD_REQUEST);
        }
        if ("paid".equalsIgnoreCase(order.getPaymentStatus()) || "completed".equalsIgnoreCase(order.getPaymentStatus())) {
            return order;
        }
        String stamp = LocalDateTime.now(VN_ZONE).format(DateTimeFormatter.ofPattern("HH:mm:ss dd/MM/yyyy"));
        String marker = "Khách báo đã chuyển khoản VietQR lúc " + stamp + " (Chờ đối soát)";
        if (order.getPickupNotes() == null || !order.getPickupNotes().contains("Khách báo đã chuyển khoản")) {
            order.setPickupNotes(order.getPickupNotes() != null ? order.getPickupNotes() + " | " + marker : marker);
        }
        return orderRepository.save(order);
    }

    /**
     * Duyệt xác nhận đã nhận tiền thanh toán VietQR (chỉ dành cho ADMIN / STAFF đối soát).
     */
    @Transactional(rollbackFor = Exception.class)
    public Order confirmPayment(String orderIdOrCode) {
        Order order = getOrderByCode(orderIdOrCode);

        if ("cancelled".equalsIgnoreCase(order.getStatus()) || "refunded".equalsIgnoreCase(order.getPaymentStatus())) {
            throw new ApiException("Đơn hàng #" + order.getOrderCode() + " đã bị hủy hoặc hoàn tiền.", HttpStatus.BAD_REQUEST);
        }

        if ("completed".equalsIgnoreCase(order.getPaymentStatus()) || "paid".equalsIgnoreCase(order.getPaymentStatus())) {
            return order;
        }

        order.setPaymentStatus("paid");
        order.setStatus("confirmed");

        List<OrderItem> items = orderItemRepository.findByOrderId(order.getId());
        boolean hasProducts = items.stream().anyMatch(i -> "product".equalsIgnoreCase(i.getItemType()));
        if (hasProducts) {
            if (order.getTrackingCode() == null || order.getTrackingCode().isBlank()) {
                String digits = order.getOrderCode().replaceAll("[^0-9]", "");
                if (digits.length() < 4) {
                    digits = String.valueOf(System.currentTimeMillis() % 1000000);
                }
                int randomSuffix = (int) (100 + Math.random() * 900);
                order.setTrackingCode("GHN-" + digits + randomSuffix);
            }
            order.setShippingCarrier("GHN Express");
        }

        order = orderRepository.save(order);

        for (OrderItem item : items) {
            if ("booking_slot".equalsIgnoreCase(item.getItemType()) && item.getReferenceId() != null) {
                timeSlotRepository.findById(item.getReferenceId()).ifPresent(slot -> {
                    slot.setStatus("booked");
                    timeSlotRepository.save(slot);
                });
                List<Hold> holds = holdRepository.findBySlotId(item.getReferenceId());
                if (!holds.isEmpty()) {
                    holdRepository.deleteAll(holds);
                }
            }
        }

        VietQrSetting setting = vietQrSettingService.getSetting();
        PaymentTransaction tx = new PaymentTransaction();
        tx.setOrderCode(order.getOrderCode());
        tx.setOrderId(order.getId());
        tx.setPaymentMethod(order.getPaymentMethod() != null ? order.getPaymentMethod() : "vietqr");
        tx.setBankId(setting.getBankId());
        tx.setBankName(setting.getBankName());
        tx.setAccountNo(setting.getAccountNo());
        tx.setAccountName(setting.getAccountName());
        tx.setAmount(order.getTotalAmount());
        tx.setTransferContent(order.getOrderCode());
        tx.setStatus("COMPLETED");
        tx.setTransactionId("TX-" + System.currentTimeMillis());
        tx.setCreatedAt(LocalDateTime.now(VN_ZONE));
        paymentTransactionRepository.save(tx);

        try {
            emailService.sendPaymentSuccessEmail(order, items);
            List<OrderItem> bookingSlots = items.stream()
                    .filter(i -> "booking_slot".equalsIgnoreCase(i.getItemType()))
                    .toList();
            if (!bookingSlots.isEmpty()) {
                emailService.sendCourtBookingSuccessEmail(order, bookingSlots);
            }
        } catch (Exception ex) {
            log.warn("Could not send payment success email for order #{}: {}", order.getOrderCode(), ex.getMessage());
        }

        return order;
    }
}
