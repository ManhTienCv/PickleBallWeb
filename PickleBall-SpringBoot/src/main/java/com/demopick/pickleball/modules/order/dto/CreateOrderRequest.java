package com.demopick.pickleball.modules.order.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.math.BigDecimal;
import java.util.List;

public class CreateOrderRequest {

    @JsonProperty("shippingName")
    private String shippingName;

    @JsonProperty("shippingPhone")
    private String shippingPhone;

    @JsonProperty("shippingAddress")
    private String shippingAddress;

    @JsonProperty("customerEmail")
    private String customerEmail;

    @JsonProperty("ghnProvinceId")
    private Integer ghnProvinceId;

    @JsonProperty("ghnDistrictId")
    private Integer ghnDistrictId;

    @JsonProperty("ghnWardCode")
    private String ghnWardCode;

    @JsonProperty("paymentMethod")
    private String paymentMethod; // "momo" | "cod"

    @JsonProperty("voucherCode")
    private String voucherCode;

    @JsonProperty("discount")
    private BigDecimal discount;

    @JsonProperty("holdId")
    private Long holdId;

    @JsonProperty("slotId")
    private Long slotId;

    @JsonProperty("slotIds")
    private List<Long> slotIds;

    @JsonProperty("slot_ids")
    private List<Long> slotIdsSnake;

    @JsonProperty("shippingFee")
    private BigDecimal shippingFee;

    @JsonProperty("redirectUrl")
    private String redirectUrl;

    @JsonProperty("items")
    private List<CreateOrderItemDto> items;

    public CreateOrderRequest() {}

    public String getRedirectUrl() { return redirectUrl; }
    public void setRedirectUrl(String redirectUrl) { this.redirectUrl = redirectUrl; }

    public String getShippingName() { return shippingName; }
    public void setShippingName(String shippingName) { this.shippingName = shippingName; }

    public String getShippingPhone() { return shippingPhone; }
    public void setShippingPhone(String shippingPhone) { this.shippingPhone = shippingPhone; }

    public String getShippingAddress() { return shippingAddress; }
    public void setShippingAddress(String shippingAddress) { this.shippingAddress = shippingAddress; }

    public String getCustomerEmail() { return customerEmail; }
    public void setCustomerEmail(String customerEmail) { this.customerEmail = customerEmail; }

    public Integer getGhnProvinceId() { return ghnProvinceId; }
    public void setGhnProvinceId(Integer ghnProvinceId) { this.ghnProvinceId = ghnProvinceId; }

    public Integer getGhnDistrictId() { return ghnDistrictId; }
    public void setGhnDistrictId(Integer ghnDistrictId) { this.ghnDistrictId = ghnDistrictId; }

    public String getGhnWardCode() { return ghnWardCode; }
    public void setGhnWardCode(String ghnWardCode) { this.ghnWardCode = ghnWardCode; }

    public String getPaymentMethod() { return paymentMethod; }
    public void setPaymentMethod(String paymentMethod) { this.paymentMethod = paymentMethod; }

    public String getVoucherCode() { return voucherCode; }
    public void setVoucherCode(String voucherCode) { this.voucherCode = voucherCode; }

    public BigDecimal getDiscount() { return discount; }
    public void setDiscount(BigDecimal discount) { this.discount = discount; }

    public Long getHoldId() { return holdId; }
    public void setHoldId(Long holdId) { this.holdId = holdId; }

    public Long getSlotId() { return slotId; }
    public void setSlotId(Long slotId) { this.slotId = slotId; }

    public List<Long> getSlotIds() { return slotIds; }
    public void setSlotIds(List<Long> slotIds) { this.slotIds = slotIds; }

    public List<Long> getSlotIdsSnake() { return slotIdsSnake; }
    public void setSlotIdsSnake(List<Long> slotIdsSnake) { this.slotIdsSnake = slotIdsSnake; }

    public List<Long> getEffectiveSlotIds() {
        if (slotIds != null && !slotIds.isEmpty()) return slotIds;
        if (slotIdsSnake != null && !slotIdsSnake.isEmpty()) return slotIdsSnake;
        if (slotId != null) return List.of(slotId);
        return java.util.Collections.emptyList();
    }

    public BigDecimal getShippingFee() { return shippingFee; }
    public void setShippingFee(BigDecimal shippingFee) { this.shippingFee = shippingFee; }

    public List<CreateOrderItemDto> getItems() { return items; }
    public void setItems(List<CreateOrderItemDto> items) { this.items = items; }

    public static class CreateOrderItemDto {
        private Long id;

        @JsonProperty("product_id")
        @JsonAlias({"productId", "product_id"})
        private Long productId;

        @JsonProperty("variant_id")
        @JsonAlias({"variantId", "variant_id"})
        private Long variantId;

        @JsonProperty("item_type")
        @JsonAlias({"itemType", "item_type"})
        private String itemType;

        private String name;
        private Integer quantity;
        private BigDecimal price;

        public CreateOrderItemDto() {}

        public Long getId() { return id; }
        public void setId(Long id) { this.id = id; }

        public Long getProductId() { return productId; }
        public void setProductId(Long productId) { this.productId = productId; }

        public Long getVariantId() { return variantId; }
        public void setVariantId(Long variantId) { this.variantId = variantId; }

        public String getItemType() { return itemType; }
        public void setItemType(String itemType) { this.itemType = itemType; }

        public String getName() { return name; }
        public void setName(String name) { this.name = name; }

        public Integer getQuantity() { return quantity; }
        public void setQuantity(Integer quantity) { this.quantity = quantity; }

        public BigDecimal getPrice() { return price; }
        public void setPrice(BigDecimal price) { this.price = price; }
    }
}
