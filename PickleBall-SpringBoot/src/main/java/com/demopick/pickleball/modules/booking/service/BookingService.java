package com.demopick.pickleball.modules.booking.service;

import com.demopick.pickleball.common.exception.ApiException;
import com.demopick.pickleball.modules.booking.dto.CourtAvailabilityResponse;
import com.demopick.pickleball.modules.booking.dto.HoldRequest;
import com.demopick.pickleball.modules.booking.dto.HoldResponse;
import com.demopick.pickleball.modules.booking.dto.SlotDto;
import com.demopick.pickleball.modules.booking.entity.Court;
import com.demopick.pickleball.modules.booking.entity.Hold;
import com.demopick.pickleball.modules.booking.entity.TimeSlot;
import com.demopick.pickleball.modules.booking.repository.CourtRepository;
import com.demopick.pickleball.modules.booking.repository.HoldRepository;
import com.demopick.pickleball.modules.booking.repository.TimeSlotRepository;
import com.demopick.pickleball.modules.order.repository.OrderRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.*;

@Service
public class BookingService {

    private static final Logger log = LoggerFactory.getLogger(BookingService.class);
    public static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final CourtRepository courtRepository;
    private final TimeSlotRepository timeSlotRepository;
    private final HoldRepository holdRepository;
    private final OrderRepository orderRepository;

    public BookingService(
            CourtRepository courtRepository,
            TimeSlotRepository timeSlotRepository,
            HoldRepository holdRepository,
            OrderRepository orderRepository
    ) {
        this.courtRepository = courtRepository;
        this.timeSlotRepository = timeSlotRepository;
        this.holdRepository = holdRepository;
        this.orderRepository = orderRepository;
    }

    public List<Court> getAllCourts() {
        return courtRepository.findByDeletedAtIsNullOrderByCodeAsc();
    }

    public Court getCourtById(Long id) {
        return courtRepository.findById(id)
                .orElseThrow(() -> new ApiException("Không tìm thấy sân.", HttpStatus.NOT_FOUND));
    }

    /**
     * Đảm bảo luôn có đủ TimeSlot (05:00 - 22:00) cho tất cả các sân từ hôm nay tới N ngày kế tiếp (GMT+7).
     */
    @Transactional
    public int ensureUpcomingTimeSlots(int daysAhead) {
        LocalDate today = LocalDate.now(VN_ZONE);
        List<Court> allCourts = getAllCourts();
        if (allCourts.isEmpty()) {
            return 0;
        }
        int created = 0;
        for (int offset = 0; offset <= Math.max(0, daysAhead); offset++) {
            created += ensureTimeSlotsForDate(today.plusDays(offset), allCourts);
        }
        if (created > 0) {
            log.info("Đã tự động sinh bổ sung {} khung giờ (TimeSlots) cho {} ngày tới (múi giờ {}).", created, daysAhead, VN_ZONE);
        }
        return created;
    }

    @Transactional
    public int ensureTimeSlotsForDate(LocalDate date, List<Court> courts) {
        if (date == null || courts == null || courts.isEmpty()) {
            return 0;
        }
        List<TimeSlot> existingForDate = timeSlotRepository.findByDateOrderByStartTimeAsc(date);
        Set<Long> courtsWithSlots = new HashSet<>();
        for (TimeSlot ts : existingForDate) {
            if (ts.getCourtId() != null) {
                courtsWithSlots.add(ts.getCourtId());
            }
        }

        List<TimeSlot> slotsToSave = new ArrayList<>();
        for (Court court : courts) {
            if (courtsWithSlots.contains(court.getId())) {
                continue;
            }
            boolean isVip = (court.getName() != null && court.getName().toUpperCase().contains("VIP"))
                    || (court.getCode() != null && (court.getCode().startsWith("C") || court.getCode().contains("_C")));
            for (int hour = 5; hour <= 21; hour++) {
                TimeSlot slot = new TimeSlot();
                slot.setCourtId(court.getId());
                slot.setDate(date);
                slot.setStartTime(LocalTime.of(hour, 0));
                slot.setEndTime(LocalTime.of(hour + 1, 0));

                boolean isPeak = hour >= 17;
                BigDecimal price;
                if (isVip) {
                    price = isPeak ? BigDecimal.valueOf(220000) : BigDecimal.valueOf(180000);
                } else {
                    price = isPeak ? BigDecimal.valueOf(180000) : BigDecimal.valueOf(140000);
                }
                slot.setPrice(price);
                slot.setStatus("available");
                slotsToSave.add(slot);
            }
        }

        if (!slotsToSave.isEmpty()) {
            timeSlotRepository.saveAll(slotsToSave);
        }
        return slotsToSave.size();
    }

    @Scheduled(cron = "0 1 0 * * *", zone = "Asia/Ho_Chi_Minh")
    @Transactional
    public void scheduledDailyTimeSlotGeneration() {
        ensureUpcomingTimeSlots(7);
    }

    private boolean isCourtLockedOrMaintenance(Court court) {
        if (court == null || court.getStatus() == null) return false;
        String st = court.getStatus().trim().toLowerCase();
        return "maintenance".equals(st) || "locked".equals(st) || "inactive".equals(st);
    }

    private boolean isSameOwner(Hold hold, Long userId, String sessionId) {
        if (hold == null) return false;
        if (hold.getUserId() != null) {
            return userId != null && hold.getUserId().equals(userId);
        }
        if (hold.getSessionId() != null && !hold.getSessionId().isBlank()) {
            return userId == null && sessionId != null && hold.getSessionId().equals(sessionId);
        }
        return false;
    }

    private boolean shouldProtectHeldSlot(Long slotId, LocalDateTime now) {
        Optional<Hold> activeHold = holdRepository.findBySlotIdAndStatusAndExpiresAtAfter(slotId, "active", now);
        if (activeHold.isPresent()) {
            return true;
        }
        return orderRepository.existsPendingUnpaidOrderForSlot(slotId, now.minusMinutes(15));
    }

    @Transactional
    public List<TimeSlot> getSlots(LocalDate date, Long courtId) {
        LocalDate today = LocalDate.now(VN_ZONE);
        if (date == null) date = today;

        if (!date.isBefore(today) && !date.isAfter(today.plusDays(7))) {
            ensureTimeSlotsForDate(date, getAllCourts());
        }

        List<TimeSlot> slots = (courtId != null)
                ? timeSlotRepository.findByCourtIdAndDateOrderByStartTimeAsc(courtId, date)
                : timeSlotRepository.findByDateOrderByStartTimeAsc(date);

        LocalDateTime now = LocalDateTime.now(VN_ZONE);
        for (TimeSlot slot : slots) {
            if ("held".equalsIgnoreCase(slot.getStatus()) && !shouldProtectHeldSlot(slot.getId(), now)) {
                slot.setStatus("available");
                timeSlotRepository.save(slot);
                List<Hold> staleHolds = holdRepository.findBySlotId(slot.getId());
                if (!staleHolds.isEmpty()) {
                    holdRepository.deleteAll(staleHolds);
                }
                log.info("Auto reverted stale held slot {} back to available in getSlots()", slot.getId());
            }
        }
        return slots;
    }

    @Transactional
    public List<CourtAvailabilityResponse> getCourtAvailability(LocalDate date) {
        LocalDate today = LocalDate.now(VN_ZONE);
        if (date == null) date = today;

        List<Court> courts = getAllCourts();
        if (!date.isBefore(today) && !date.isAfter(today.plusDays(7))) {
            ensureTimeSlotsForDate(date, courts);
        }

        List<TimeSlot> slots = timeSlotRepository.findByDateOrderByStartTimeAsc(date);
        LocalDateTime now = LocalDateTime.now(VN_ZONE);
        List<CourtAvailabilityResponse> result = new ArrayList<>();

        for (Court court : courts) {
            boolean courtMaintenance = isCourtLockedOrMaintenance(court);
            List<SlotDto> slotDtos = new ArrayList<>();
            for (TimeSlot slot : slots) {
                if (slot.getCourtId().equals(court.getId())) {
                    LocalDateTime slotStart = LocalDateTime.of(slot.getDate(), slot.getStartTime());
                    boolean isCutoff = false;

                    if (slot.getDate().isBefore(today)) {
                        isCutoff = true;
                    } else if (slot.getDate().equals(today) && slotStart.isBefore(now.plusMinutes(30))) {
                        isCutoff = true;
                    }

                    String status = slot.getStatus();
                    if ("held".equalsIgnoreCase(status) && !shouldProtectHeldSlot(slot.getId(), now)) {
                        status = "available";
                        slot.setStatus("available");
                        timeSlotRepository.save(slot);
                        List<Hold> staleHolds = holdRepository.findBySlotId(slot.getId());
                        if (!staleHolds.isEmpty()) {
                            holdRepository.deleteAll(staleHolds);
                        }
                    }

                    if (courtMaintenance && !"booked".equalsIgnoreCase(status)) {
                        status = "locked";
                        isCutoff = true;
                    } else if ("locked".equalsIgnoreCase(status) || "maintenance".equalsIgnoreCase(status)) {
                        isCutoff = true;
                    }

                    slotDtos.add(new SlotDto(
                            slot.getId(),
                            slot.getCourtId(),
                            slot.getDate().toString(),
                            slot.getStartTime().toString().substring(0, 5),
                            slot.getEndTime().toString().substring(0, 5),
                            slot.getPrice(),
                            status,
                            isCutoff
                    ));
                }
            }

            result.add(new CourtAvailabilityResponse(
                    court.getId(),
                    court.getName(),
                    court.getCode(),
                    court.getSurfaceType(),
                    slotDtos
            ));
        }

        return result;
    }

    @Transactional(rollbackFor = Exception.class)
    public HoldResponse holdSlot(HoldRequest request, Long userId, String sessionId) {
        if (userId == null && (sessionId == null || sessionId.isBlank())) {
            throw new ApiException("Yêu cầu đăng nhập tài khoản để giữ chỗ đặt sân.", HttpStatus.UNAUTHORIZED);
        }

        List<Long> rawSlotIds = request.getAllSlotIds();
        if (rawSlotIds == null || rawSlotIds.isEmpty()) {
            throw new ApiException("Vui lòng chọn khung giờ ca sân.", HttpStatus.BAD_REQUEST);
        }

        // Sort ascending to prevent deadlock when locking multiple slots simultaneously
        List<Long> sortedSlotIds = rawSlotIds.stream()
                .filter(Objects::nonNull)
                .distinct()
                .sorted()
                .toList();

        LocalDate today = LocalDate.now(VN_ZONE);
        LocalDateTime now = LocalDateTime.now(VN_ZONE);
        LocalDateTime expiresAt = now.plusMinutes(10);
        List<TimeSlot> slotsToHold = new ArrayList<>();
        BigDecimal totalPrice = BigDecimal.ZERO;

        // 1. Acquire PESSIMISTIC_WRITE lock and validate all requested slots atomically
        for (Long slotId : sortedSlotIds) {
            TimeSlot slot = timeSlotRepository.findByIdWithLock(slotId)
                    .orElseThrow(() -> new ApiException("Không tìm thấy ca sân ID: " + slotId, HttpStatus.NOT_FOUND));

            Court court = slot.getCourtId() != null ? courtRepository.findById(slot.getCourtId()).orElse(null) : null;
            if (isCourtLockedOrMaintenance(court) || "locked".equalsIgnoreCase(slot.getStatus()) || "maintenance".equalsIgnoreCase(slot.getStatus())) {
                throw new ApiException("Sân đang khóa bảo trì, không thể giữ chỗ ca sân này.", HttpStatus.CONFLICT);
            }

            if (slot.getDate().isBefore(today)) {
                throw new ApiException("Không thể đặt hoặc giữ chỗ ca sân của ngày trong quá khứ (" + slot.getDate() + ").", HttpStatus.BAD_REQUEST);
            }

            LocalDateTime slotStart = LocalDateTime.of(slot.getDate(), slot.getStartTime());
            if (slot.getDate().equals(today) && slotStart.isBefore(now.plusMinutes(30))) {
                throw new ApiException("Không thể đặt trực tuyến ca sân sắp diễn ra dưới 30 phút (" + slot.getStartTime() + "). Vui lòng liên hệ quầy lễ tân.", HttpStatus.BAD_REQUEST);
            }

            if ("booked".equalsIgnoreCase(slot.getStatus())) {
                throw new ApiException("Ca sân (" + slot.getStartTime() + " - " + slot.getEndTime() + ") đã được đặt và thanh toán.", HttpStatus.CONFLICT);
            }

            if (orderRepository.existsPendingUnpaidOrderForSlot(slotId, now.minusMinutes(15))) {
                Optional<Hold> convHold = holdRepository.findFirstBySlotId(slotId);
                if (convHold.isEmpty() || !isSameOwner(convHold.get(), userId, sessionId)) {
                    throw new ApiException("Ca sân (" + slot.getStartTime() + " - " + slot.getEndTime() + ") đang trong phiên thanh toán của khách khác.", HttpStatus.CONFLICT);
                }
            }

            Optional<Hold> anyExistingHold = holdRepository.findFirstBySlotId(slotId);
            if (anyExistingHold.isPresent()) {
                Hold hold = anyExistingHold.get();
                boolean isStillActive = "active".equalsIgnoreCase(hold.getStatus())
                        && hold.getExpiresAt() != null
                        && hold.getExpiresAt().isAfter(now);
                if (isStillActive && !isSameOwner(hold, userId, sessionId)) {
                    throw new ApiException("Ca sân (" + slot.getStartTime() + " - " + slot.getEndTime() + ") vừa có người giữ chỗ.", HttpStatus.CONFLICT);
                }
            }

            slotsToHold.add(slot);
            BigDecimal slotPrice = slot.getPrice() != null ? slot.getPrice() : BigDecimal.valueOf(150000);
            totalPrice = totalPrice.add(slotPrice);
        }

        // 2. Upsert Hold rows in-place (avoids Hibernate INSERT-before-DELETE collision on holds_slot_id_unique)
        Hold primaryHold = null;
        for (TimeSlot slot : slotsToHold) {
            Long slotId = slot.getId();
            Hold hold = holdRepository.findFirstBySlotId(slotId).orElseGet(Hold::new);
            hold.setSlotId(slotId);
            hold.setUserId(userId);
            hold.setSessionId(userId == null ? sessionId : null);
            hold.setExpiresAt(expiresAt);
            hold.setStatus("active");
            hold = holdRepository.save(hold);

            if (primaryHold == null) {
                primaryHold = hold;
            }

            slot.setStatus("held");
            timeSlotRepository.save(slot);
        }

        TimeSlot firstSlot = slotsToHold.get(0);
        return new HoldResponse(
                primaryHold != null ? primaryHold.getId() : 0L,
                sortedSlotIds,
                firstSlot.getCourtId(),
                expiresAt.toString(),
                600,
                totalPrice
        );
    }

    @Transactional(rollbackFor = Exception.class)
    public void releaseHold(Long id, Long userId, String sessionId) {
        if (userId == null && (sessionId == null || sessionId.isBlank())) {
            throw new ApiException("Yêu cầu xác thực để hủy lượt giữ chỗ.", HttpStatus.UNAUTHORIZED);
        }

        LocalDateTime now = LocalDateTime.now(VN_ZONE);
        Hold hold = holdRepository.findById(id)
                .or(() -> holdRepository.findFirstBySlotId(id))
                .orElse(null);

        if (hold == null) {
            return;
        }

        if (!isSameOwner(hold, userId, sessionId)) {
            throw new ApiException("Bạn không có quyền hủy giữ chỗ của người khác.", HttpStatus.FORBIDDEN);
        }

        Set<Long> holdIds = new LinkedHashSet<>();
        List<Hold> holdsToRelease = new ArrayList<>();
        holdsToRelease.add(hold);
        holdIds.add(hold.getId());

        if (userId != null) {
            for (Hold uh : holdRepository.findByUserIdAndStatus(userId, "active")) {
                if (holdIds.add(uh.getId())) {
                    holdsToRelease.add(uh);
                }
            }
        } else if (sessionId != null && !sessionId.isBlank()) {
            for (Hold sh : holdRepository.findBySessionIdAndStatus(sessionId, "active")) {
                if (holdIds.add(sh.getId())) {
                    holdsToRelease.add(sh);
                }
            }
        }

        List<Long> affectedSlotIds = new ArrayList<>();
        for (Hold h : holdsToRelease) {
            if (h.getSlotId() != null) {
                affectedSlotIds.add(h.getSlotId());
            }
        }

        // Hard-delete released Hold rows so holds_slot_id_unique stays completely free
        holdRepository.deleteAll(holdsToRelease);
        holdRepository.flush();

        for (Long slotId : affectedSlotIds) {
            if (!orderRepository.existsPendingUnpaidOrderForSlot(slotId, now.minusMinutes(15))) {
                TimeSlot slot = timeSlotRepository.findById(slotId).orElse(null);
                if (slot != null && "held".equalsIgnoreCase(slot.getStatus())) {
                    slot.setStatus("available");
                    timeSlotRepository.save(slot);
                }
            }
        }
    }

    @Scheduled(fixedRate = 60000)
    @Transactional
    public void autoReleaseExpiredHolds() {
        LocalDateTime now = LocalDateTime.now(VN_ZONE);
        List<Hold> staleOrExpired = holdRepository.findByStatusIgnoreCaseOrExpiresAtBefore("expired", now);
        if (staleOrExpired.isEmpty()) {
            return;
        }

        List<Hold> toDelete = new ArrayList<>();
        Set<Long> candidateSlots = new LinkedHashSet<>();
        for (Hold hold : staleOrExpired) {
            boolean isConvertedProtected = "converted".equalsIgnoreCase(hold.getStatus())
                    && hold.getSlotId() != null
                    && orderRepository.existsPendingUnpaidOrderForSlot(hold.getSlotId(), now.minusMinutes(15));
            if (isConvertedProtected) {
                continue;
            }
            toDelete.add(hold);
            if (hold.getSlotId() != null) {
                candidateSlots.add(hold.getSlotId());
            }
        }

        if (!toDelete.isEmpty()) {
            holdRepository.deleteAll(toDelete);
            holdRepository.flush();
        }

        for (Long slotId : candidateSlots) {
            if (!shouldProtectHeldSlot(slotId, now)) {
                TimeSlot slot = timeSlotRepository.findById(slotId).orElse(null);
                if (slot != null && "held".equalsIgnoreCase(slot.getStatus())) {
                    slot.setStatus("available");
                    timeSlotRepository.save(slot);
                    log.info("Auto released expired hold for slot id: {}", slot.getId());
                }
            }
        }
    }
}
