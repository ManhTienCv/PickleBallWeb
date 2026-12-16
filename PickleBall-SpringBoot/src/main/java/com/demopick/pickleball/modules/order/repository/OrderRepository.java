package com.demopick.pickleball.modules.order.repository;

import com.demopick.pickleball.modules.order.entity.Order;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

@Repository
public interface OrderRepository extends JpaRepository<Order, Long> {

    @Override
    @EntityGraph(attributePaths = {"items"})
    Optional<Order> findById(Long id);

    @EntityGraph(attributePaths = {"items"})
    Optional<Order> findByOrderCode(String orderCode);

    @EntityGraph(attributePaths = {"items"})
    List<Order> findByUserIdOrderByCreatedAtDesc(Long userId);

    @EntityGraph(attributePaths = {"items"})
    List<Order> findAllByOrderByCreatedAtDesc();

    @EntityGraph(attributePaths = {"items"})
    List<Order> findByStatusIgnoreCaseAndPaymentStatusIgnoreCaseAndCreatedAtBefore(
            String status, String paymentStatus, LocalDateTime cutoff
    );

    @Query("SELECT CASE WHEN COUNT(o) > 0 THEN true ELSE false END " +
           "FROM Order o JOIN o.items i " +
           "WHERE i.itemType = 'booking_slot' AND i.referenceId = :slotId " +
           "AND LOWER(o.status) = 'pending' AND LOWER(o.paymentStatus) = 'unpaid' " +
           "AND o.createdAt >= :cutoff")
    boolean existsPendingUnpaidOrderForSlot(@Param("slotId") Long slotId, @Param("cutoff") LocalDateTime cutoff);
}
