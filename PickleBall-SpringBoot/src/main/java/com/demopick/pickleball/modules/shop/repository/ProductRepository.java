package com.demopick.pickleball.modules.shop.repository;

import com.demopick.pickleball.modules.shop.entity.Product;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface ProductRepository extends JpaRepository<Product, Long> {

    @Override
    @EntityGraph(attributePaths = {"variants", "category", "brand"})
    Optional<Product> findById(Long id);

    @EntityGraph(attributePaths = {"variants", "category", "brand"})
    List<Product> findByStatusAndDeletedAtIsNullOrderByIdDesc(String status);

    @EntityGraph(attributePaths = {"variants", "category", "brand"})
    List<Product> findByDeletedAtIsNullOrderByIdDesc();

    @EntityGraph(attributePaths = {"variants", "category", "brand"})
    Optional<Product> findBySlugAndDeletedAtIsNull(String slug);

    @EntityGraph(attributePaths = {"variants", "category", "brand"})
    List<Product> findByCategoryIdAndDeletedAtIsNull(Long categoryId);
}
