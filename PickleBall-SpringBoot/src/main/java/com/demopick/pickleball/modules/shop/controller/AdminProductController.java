package com.demopick.pickleball.modules.shop.controller;

import com.demopick.pickleball.common.dto.ApiResponse;
import com.demopick.pickleball.common.exception.ApiException;
import com.demopick.pickleball.modules.booking.service.BookingService;
import com.demopick.pickleball.modules.shop.entity.Brand;
import com.demopick.pickleball.modules.shop.entity.Category;
import com.demopick.pickleball.modules.shop.entity.Product;
import com.demopick.pickleball.modules.shop.entity.ProductVariant;
import com.demopick.pickleball.modules.shop.repository.BrandRepository;
import com.demopick.pickleball.modules.shop.repository.CategoryRepository;
import com.demopick.pickleball.modules.shop.repository.ProductRepository;
import com.demopick.pickleball.modules.shop.repository.ProductVariantRepository;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.text.Normalizer;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/admin/products")
public class AdminProductController {

    private final ProductRepository productRepository;
    private final ProductVariantRepository productVariantRepository;
    private final CategoryRepository categoryRepository;
    private final BrandRepository brandRepository;

    public AdminProductController(
            ProductRepository productRepository,
            ProductVariantRepository productVariantRepository,
            CategoryRepository categoryRepository,
            BrandRepository brandRepository
    ) {
        this.productRepository = productRepository;
        this.productVariantRepository = productVariantRepository;
        this.categoryRepository = categoryRepository;
        this.brandRepository = brandRepository;
    }

    private String slugify(String input) {
        if (input == null || input.isBlank()) {
            return "san-pham-" + System.currentTimeMillis();
        }
        String normalized = Normalizer.normalize(input.trim(), Normalizer.Form.NFD)
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replace('đ', 'd').replace('Đ', 'D')
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("(^-|-$)", "");
        return normalized.isBlank() ? ("san-pham-" + System.currentTimeMillis()) : normalized;
    }

    private Category resolveCategory(Map<String, Object> payload) {
        if (payload.get("category_id") != null) {
            try {
                Long cid = Long.parseLong(String.valueOf(payload.get("category_id")));
                Category byId = categoryRepository.findById(cid).orElse(null);
                if (byId != null) return byId;
            } catch (Exception ignored) {}
        }
        String catName = null;
        if (payload.get("category_name") != null) {
            catName = String.valueOf(payload.get("category_name")).trim();
        } else if (payload.get("category") instanceof Map<?, ?> catMap && catMap.get("name") != null) {
            catName = String.valueOf(catMap.get("name")).trim();
        } else if (payload.get("category") instanceof String s) {
            catName = s.trim();
        }
        if (catName != null && !catName.isBlank()) {
            final String finalCatName = catName;
            final String catSlug = slugify(catName);
            return categoryRepository.findBySlug(catSlug).orElseGet(() -> {
                Category c = new Category();
                c.setName(finalCatName);
                c.setSlug(catSlug);
                c.setIsActive(true);
                return categoryRepository.save(c);
            });
        }
        return categoryRepository.findBySlug("vot-pickleball").orElseGet(() -> {
            List<Category> all = categoryRepository.findAll();
            return all.isEmpty() ? null : all.get(0);
        });
    }

    private Brand resolveBrand(Map<String, Object> payload) {
        if (payload.get("brand_id") != null) {
            try {
                Long bid = Long.parseLong(String.valueOf(payload.get("brand_id")));
                Brand byId = brandRepository.findById(bid).orElse(null);
                if (byId != null) return byId;
            } catch (Exception ignored) {}
        }
        String brandName = null;
        if (payload.get("brand_name") != null) {
            brandName = String.valueOf(payload.get("brand_name")).trim();
        } else if (payload.get("brand") instanceof Map<?, ?> bMap && bMap.get("name") != null) {
            brandName = String.valueOf(bMap.get("name")).trim();
        } else if (payload.get("brand") instanceof String s) {
            brandName = s.trim();
        }
        if (brandName != null && !brandName.isBlank()) {
            final String finalBrandName = brandName;
            final String bSlug = slugify(brandName);
            return brandRepository.findBySlug(bSlug).orElseGet(() -> {
                Brand b = new Brand();
                b.setName(finalBrandName);
                b.setSlug(bSlug);
                b.setIsActive(true);
                return brandRepository.save(b);
            });
        }
        return brandRepository.findBySlug("demopick").orElseGet(() -> {
            List<Brand> all = brandRepository.findAll();
            return all.isEmpty() ? null : all.get(0);
        });
    }

    @GetMapping
    public ResponseEntity<ApiResponse<List<Product>>> getAllAdminProducts() {
        List<Product> products = productRepository.findByDeletedAtIsNullOrderByIdDesc();
        return ResponseEntity.ok(ApiResponse.success(products, "Lấy danh sách kho sản phẩm thành công."));
    }

    @PostMapping
    @Transactional(rollbackFor = Exception.class)
    public ResponseEntity<ApiResponse<Product>> createProduct(@RequestBody Map<String, Object> payload) {
        String name = payload.get("name") != null ? String.valueOf(payload.get("name")).trim() : "";
        if (name.isBlank()) {
            throw new ApiException("Tên sản phẩm không được để trống.", HttpStatus.BAD_REQUEST);
        }

        String baseSlug = payload.get("slug") != null && !String.valueOf(payload.get("slug")).isBlank()
                ? slugify(String.valueOf(payload.get("slug")))
                : slugify(name);
        String uniqueSlug = productRepository.findBySlugAndDeletedAtIsNull(baseSlug).isPresent()
                ? baseSlug + "-" + (System.currentTimeMillis() % 10000)
                : baseSlug;

        BigDecimal price = BigDecimal.ZERO;
        Object rawPrice = payload.get("price") != null ? payload.get("price") : payload.get("base_price");
        if (rawPrice != null) {
            try { price = new BigDecimal(String.valueOf(rawPrice)).max(BigDecimal.ZERO); } catch (Exception ignored) {}
        }

        int stockQty = 20;
        if (payload.get("stock_quantity") != null) {
            try { stockQty = Math.max(0, Integer.parseInt(String.valueOf(payload.get("stock_quantity")))); } catch (Exception ignored) {}
        }

        Category category = resolveCategory(payload);
        Brand brand = resolveBrand(payload);

        Product product = new Product();
        product.setName(name);
        product.setSlug(uniqueSlug);
        product.setBasePrice(price);
        product.setShortDescription(payload.get("short_description") != null ? String.valueOf(payload.get("short_description")) : name);
        product.setDescription(payload.get("description") != null ? String.valueOf(payload.get("description")) : name);
        if (category != null) product.setCategoryId(category.getId());
        if (brand != null) product.setBrandId(brand.getId());
        product.setItemType(payload.get("item_type") != null ? String.valueOf(payload.get("item_type")) : "product");
        product.setStatus(payload.get("status") != null ? String.valueOf(payload.get("status")) : "active");
        product.setIsFeatured(Boolean.TRUE.equals(payload.get("is_featured")));

        String imageUrl = payload.get("image_url") != null && !String.valueOf(payload.get("image_url")).isBlank()
                ? String.valueOf(payload.get("image_url")).trim()
                : "/images/pickleball_paddle_joola.jpg";
        product.setImages("[\"" + imageUrl.replace("\"", "") + "\"]");
        product = productRepository.save(product);

        String sku = payload.get("sku") != null && !String.valueOf(payload.get("sku")).isBlank()
                ? String.valueOf(payload.get("sku")).trim()
                : ("SKU-" + product.getId());

        ProductVariant variant = new ProductVariant();
        variant.setProduct(product);
        variant.setSku(sku);
        variant.setColor(payload.get("color") != null ? String.valueOf(payload.get("color")) : "Tiêu chuẩn");
        variant.setWeight(payload.get("weight") != null ? String.valueOf(payload.get("weight")) : "Tiêu chuẩn");
        variant.setPriceOverride(price);
        variant.setStockQty(stockQty);
        variant.setStatus("active");
        productVariantRepository.save(variant);

        product.getVariants().add(variant);
        if (category != null) product.setCategory(category);
        if (brand != null) product.setBrand(brand);

        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success(product, "Thêm sản phẩm mới vào kho thành công."));
    }

    @PutMapping("/{id}")
    @Transactional(rollbackFor = Exception.class)
    public ResponseEntity<ApiResponse<Product>> updateProduct(
            @PathVariable Long id,
            @RequestBody Map<String, Object> payload
    ) {
        Product product = productRepository.findById(id)
                .orElseThrow(() -> new ApiException("Không tìm thấy sản phẩm ID: " + id, HttpStatus.NOT_FOUND));

        if (payload.get("name") != null && !String.valueOf(payload.get("name")).isBlank()) {
            product.setName(String.valueOf(payload.get("name")).trim());
        }
        Object rawPrice = payload.get("price") != null ? payload.get("price") : payload.get("base_price");
        BigDecimal newPrice = null;
        if (rawPrice != null) {
            try {
                newPrice = new BigDecimal(String.valueOf(rawPrice)).max(BigDecimal.ZERO);
                product.setBasePrice(newPrice);
            } catch (Exception ignored) {}
        }
        if (payload.get("short_description") != null) {
            product.setShortDescription(String.valueOf(payload.get("short_description")));
        }
        if (payload.get("description") != null) {
            product.setDescription(String.valueOf(payload.get("description")));
        }
        if (payload.get("item_type") != null) {
            product.setItemType(String.valueOf(payload.get("item_type")));
        }
        if (payload.get("status") != null) {
            product.setStatus(String.valueOf(payload.get("status")));
        }
        if (payload.get("in_stock") != null) {
            boolean inStock = Boolean.parseBoolean(String.valueOf(payload.get("in_stock")));
            product.setStatus(inStock ? "active" : "draft");
        }
        if (payload.get("image_url") != null && !String.valueOf(payload.get("image_url")).isBlank()) {
            String img = String.valueOf(payload.get("image_url")).trim();
            product.setImages("[\"" + img.replace("\"", "") + "\"]");
        }
        if (payload.containsKey("category") || payload.containsKey("category_id") || payload.containsKey("category_name")) {
            Category cat = resolveCategory(payload);
            if (cat != null) product.setCategoryId(cat.getId());
        }
        if (payload.containsKey("brand") || payload.containsKey("brand_id") || payload.containsKey("brand_name")) {
            Brand br = resolveBrand(payload);
            if (br != null) product.setBrandId(br.getId());
        }
        productRepository.save(product);

        List<ProductVariant> variants = productVariantRepository.findByProductIdWithLock(product.getId());
        if (!variants.isEmpty()) {
            ProductVariant primary = variants.get(0);
            if (newPrice != null) {
                primary.setPriceOverride(newPrice);
            }
            if (payload.get("sku") != null && !String.valueOf(payload.get("sku")).isBlank()) {
                primary.setSku(String.valueOf(payload.get("sku")).trim());
            }
            if (payload.get("stock_quantity") != null) {
                try {
                    int sq = Math.max(0, Integer.parseInt(String.valueOf(payload.get("stock_quantity"))));
                    primary.setStockQty(sq);
                } catch (Exception ignored) {}
            }
            productVariantRepository.save(primary);
        }

        Product refreshed = productRepository.findById(product.getId()).orElse(product);
        return ResponseEntity.ok(ApiResponse.success(refreshed, "Cập nhật thông tin sản phẩm thành công."));
    }

    @DeleteMapping("/{id}")
    @Transactional(rollbackFor = Exception.class)
    public ResponseEntity<ApiResponse<Void>> deleteProduct(@PathVariable Long id) {
        Product product = productRepository.findById(id)
                .orElseThrow(() -> new ApiException("Không tìm thấy sản phẩm ID: " + id, HttpStatus.NOT_FOUND));
        LocalDateTime now = LocalDateTime.now(BookingService.VN_ZONE);
        product.setDeletedAt(now);
        product.setStatus("archived");
        productRepository.save(product);
        return ResponseEntity.ok(ApiResponse.success(null, "Đã xóa sản phẩm khỏi kho kinh doanh."));
    }

    @PostMapping("/{id}/stock")
    @Transactional(rollbackFor = Exception.class)
    public ResponseEntity<ApiResponse<Product>> adjustStock(
            @PathVariable Long id,
            @RequestBody Map<String, Object> payload
    ) {
        Product product = productRepository.findById(id)
                .orElseThrow(() -> new ApiException("Không tìm thấy sản phẩm ID: " + id, HttpStatus.NOT_FOUND));

        int changeQty = 0;
        if (payload.get("change_qty") != null) {
            changeQty = Integer.parseInt(String.valueOf(payload.get("change_qty")));
        }
        String type = payload.get("type") != null ? String.valueOf(payload.get("type")).trim().toLowerCase() : "in";

        Long variantId = null;
        if (payload.get("variant_id") != null) {
            try { variantId = Long.parseLong(String.valueOf(payload.get("variant_id"))); } catch (Exception ignored) {}
        }

        ProductVariant targetVariant = null;
        if (variantId != null) {
            targetVariant = productVariantRepository.findByIdWithLock(variantId).orElse(null);
        }
        if (targetVariant == null) {
            List<ProductVariant> lockedList = productVariantRepository.findByProductIdWithLock(product.getId());
            if (lockedList.isEmpty()) {
                ProductVariant created = new ProductVariant();
                created.setProduct(product);
                created.setSku("SKU-" + product.getId());
                created.setColor("Tiêu chuẩn");
                created.setWeight("Tiêu chuẩn");
                created.setPriceOverride(product.getBasePrice());
                created.setStockQty(0);
                created.setStatus("active");
                targetVariant = productVariantRepository.save(created);
                product.getVariants().add(targetVariant);
            } else {
                targetVariant = lockedList.get(0);
            }
        }

        int currentStock = targetVariant.getStockQty() != null ? targetVariant.getStockQty() : 0;
        int updatedStock;
        if ("adjust".equals(type)) {
            updatedStock = Math.max(0, changeQty);
        } else if ("out".equals(type)) {
            int deduct = Math.abs(changeQty);
            if (currentStock < deduct) {
                throw new ApiException("Số lượng xuất kho (" + deduct + ") vượt quá tồn kho hiện tại (" + currentStock + ").", HttpStatus.BAD_REQUEST);
            }
            updatedStock = currentStock - deduct;
        } else {
            updatedStock = Math.max(0, currentStock + changeQty);
        }

        targetVariant.setStockQty(updatedStock);
        productVariantRepository.save(targetVariant);

        Product refreshed = productRepository.findById(product.getId()).orElse(product);
        return ResponseEntity.ok(ApiResponse.success(refreshed, "Cập nhật tồn kho thành công (tồn mới: " + updatedStock + ")."));
    }
}
