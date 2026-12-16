package com.demopick.pickleball.modules.chat.controller;

import com.demopick.pickleball.common.exception.ApiException;
import com.demopick.pickleball.modules.booking.service.BookingService;
import com.demopick.pickleball.modules.chat.entity.ChatMessage;
import com.demopick.pickleball.modules.chat.repository.ChatMessageRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

@RestController
@RequestMapping("/api/v1")
public class AdminChatController {

    private static final DateTimeFormatter TIME_FMT = DateTimeFormatter.ofPattern("HH:mm dd/MM");

    private final ChatMessageRepository chatMessageRepository;
    private final ObjectMapper objectMapper = new ObjectMapper();

    // Live SSE Emitters (messages themselves are durably persisted in TiDB chat_messages table)
    private final Map<String, List<SseEmitter>> userEmitters = new ConcurrentHashMap<>();
    private final List<SseEmitter> adminEmitters = new CopyOnWriteArrayList<>();

    public AdminChatController(ChatMessageRepository chatMessageRepository) {
        this.chatMessageRepository = chatMessageRepository;
    }

    private boolean isStaffOrAdmin(Authentication authentication) {
        if (authentication == null || authentication.getAuthorities() == null) return false;
        for (GrantedAuthority ga : authentication.getAuthorities()) {
            String role = ga.getAuthority();
            if ("ROLE_ADMIN".equals(role) || "ROLE_SUPER_ADMIN".equals(role) || "ROLE_STAFF".equals(role)) {
                return true;
            }
        }
        return false;
    }

    private Map<String, Object> toMessageDto(ChatMessage entity) {
        Map<String, Object> msg = new HashMap<>();
        msg.put("id", entity.getId());
        msg.put("session_id", entity.getSessionId());
        msg.put("sender_type", entity.getSenderType());
        msg.put("sender_name", entity.getSenderName());
        msg.put("message", entity.getMessage());
        msg.put("created_at", entity.getCreatedAt() != null
                ? entity.getCreatedAt().format(TIME_FMT)
                : LocalDateTime.now(BookingService.VN_ZONE).format(TIME_FMT));
        return msg;
    }

    private List<Map<String, Object>> buildConversationListFromDb() {
        List<ChatMessage> all = chatMessageRepository.findAllByOrderByIdAsc();
        Map<String, Map<String, Object>> summaryMap = new LinkedHashMap<>();

        for (ChatMessage cm : all) {
            String sid = cm.getSessionId();
            if (sid == null || sid.isBlank()) continue;

            Map<String, Object> conv = summaryMap.computeIfAbsent(sid, k -> {
                Map<String, Object> m = new HashMap<>();
                m.put("session_id", k);
                m.put("customer_name", "Khách hàng");
                m.put("unread_count", 0);
                return m;
            });

            if (cm.getCustomerName() != null && !cm.getCustomerName().isBlank()) {
                conv.put("customer_name", cm.getCustomerName());
            } else if (!"admin".equalsIgnoreCase(cm.getSenderType()) && cm.getSenderName() != null && !cm.getSenderName().isBlank()) {
                conv.put("customer_name", cm.getSenderName());
            }

            conv.put("last_message", cm.getMessage() != null ? cm.getMessage() : "");
            conv.put("last_sender", cm.getSenderType() != null ? cm.getSenderType() : "user");
            conv.put("updated_at", cm.getCreatedAt() != null ? cm.getCreatedAt().format(TIME_FMT) : "");
            conv.put("last_id", cm.getId() != null ? cm.getId() : 0L);

            if ("user".equalsIgnoreCase(cm.getSenderType()) && !Boolean.TRUE.equals(cm.getIsRead())) {
                int unread = (int) conv.getOrDefault("unread_count", 0);
                conv.put("unread_count", unread + 1);
            } else if ("admin".equalsIgnoreCase(cm.getSenderType())) {
                conv.put("unread_count", 0);
            }
        }

        List<Map<String, Object>> list = new ArrayList<>(summaryMap.values());
        list.sort((a, b) -> Long.compare(
                ((Number) b.getOrDefault("last_id", 0L)).longValue(),
                ((Number) a.getOrDefault("last_id", 0L)).longValue()
        ));
        return list;
    }

    @GetMapping("/admin/chat/conversations")
    public ResponseEntity<Map<String, Object>> getConversations() {
        List<Map<String, Object>> list = buildConversationListFromDb();

        Map<String, Object> response = new HashMap<>();
        response.put("success", true);
        response.put("data", list);
        response.put("message", "Lấy danh sách hội thoại thành công.");
        return ResponseEntity.ok(response);
    }

    @GetMapping({
            "/admin/chat/messages/{sessionId}",
            "/chat/messages/{sessionId}",
            "/user/chat/messages",
            "/chat/messages"
    })
    @Transactional
    public ResponseEntity<Map<String, Object>> getMessages(
            HttpServletRequest request,
            @PathVariable(required = false) String sessionId,
            @RequestParam(value = "session_id", required = false) String sessionParam
    ) {
        String effectiveSessionId = (sessionId != null && !sessionId.isBlank()) ? sessionId.trim()
                : (sessionParam != null ? sessionParam.trim() : "");

        String uri = request != null ? request.getRequestURI() : "";
        if (uri.contains("/admin/") && !effectiveSessionId.isEmpty()) {
            chatMessageRepository.markSessionMessagesAsRead(effectiveSessionId);
        }

        List<Map<String, Object>> messages = !effectiveSessionId.isEmpty()
                ? chatMessageRepository.findBySessionIdOrderByIdAsc(effectiveSessionId).stream().map(this::toMessageDto).toList()
                : Collections.emptyList();

        Map<String, Object> response = new HashMap<>();
        response.put("success", true);
        response.put("data", messages);
        response.put("session_token", "CHAT_TOKEN_" + (!effectiveSessionId.isEmpty() ? effectiveSessionId : "GUEST"));
        response.put("message", "Lấy tin nhắn thành công.");
        return ResponseEntity.ok(response);
    }

    @PostMapping({
            "/admin/chat/messages",
            "/chat/messages",
            "/user/chat/send",
            "/admin/chat/send"
    })
    @Transactional
    public ResponseEntity<Map<String, Object>> sendMessage(
            HttpServletRequest request,
            Authentication authentication,
            @RequestBody Map<String, Object> payload
    ) {
        String uri = request != null ? request.getRequestURI() : "";
        boolean isAdminUri = uri.contains("/admin/");
        if (isAdminUri && !isStaffOrAdmin(authentication)) {
            throw new ApiException("Chỉ Quản trị viên hoặc Lễ tân mới được gửi tin nhắn từ kênh quản trị.", HttpStatus.FORBIDDEN);
        }

        String senderType = isAdminUri ? "admin" : "user";
        if (!isAdminUri && payload.get("sender_type") != null && "admin".equalsIgnoreCase(String.valueOf(payload.get("sender_type")))) {
            // Prevent unauthenticated spoofing of admin messages on public /chat/messages
            if (isStaffOrAdmin(authentication)) {
                senderType = "admin";
            }
        }

        String defaultSenderName = "admin".equals(senderType) ? "Lễ tân CLB" : "Khách hàng";
        String senderName = payload.get("sender_name") != null && !String.valueOf(payload.get("sender_name")).isBlank()
                ? String.valueOf(payload.get("sender_name")).trim()
                : defaultSenderName;

        String sessionId = payload.get("session_id") != null && !String.valueOf(payload.get("session_id")).isBlank()
                ? String.valueOf(payload.get("session_id")).trim()
                : ("SESSION-" + UUID.randomUUID().toString().substring(0, 8));
        String messageText = payload.get("message") != null ? String.valueOf(payload.get("message")).trim() : "";
        if (messageText.isEmpty()) {
            throw new ApiException("Nội dung tin nhắn không được để trống.", HttpStatus.BAD_REQUEST);
        }

        ChatMessage entity = new ChatMessage();
        entity.setSessionId(sessionId);
        entity.setSenderType(senderType);
        entity.setSenderName(senderName);
        if ("user".equals(senderType)) {
            entity.setCustomerName(senderName);
            entity.setIsRead(false);
        } else {
            entity.setIsRead(true);
            chatMessageRepository.markSessionMessagesAsRead(sessionId);
        }
        entity.setMessage(messageText);
        entity.setCreatedAt(LocalDateTime.now(BookingService.VN_ZONE));
        entity = chatMessageRepository.save(entity);

        Map<String, Object> msgDto = toMessageDto(entity);
        broadcastMessage(sessionId, msgDto);

        Map<String, Object> response = new HashMap<>();
        response.put("success", true);
        response.put("data", msgDto);
        response.put("session_token", "CHAT_TOKEN_" + sessionId);
        response.put("message", "Gửi tin nhắn thành công.");
        return ResponseEntity.ok(response);
    }

    @GetMapping(value = {"/user/chat/stream", "/chat/stream"}, produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter streamChat(
            HttpServletRequest request,
            Authentication authentication,
            @RequestParam(value = "session_id", required = false) String sessionId
    ) {
        String uri = request != null ? request.getRequestURI() : "";
        boolean hasStaffRole = isStaffOrAdmin(authentication);
        boolean hasSessionId = sessionId != null && !sessionId.isBlank();
        boolean isAdminStream = hasStaffRole && !uri.contains("/user/chat/stream");

        // Only authenticated ADMIN/STAFF may subscribe to the global admin SSE stream!
        if (!isAdminStream && !hasSessionId) {
            throw new ApiException("Yêu cầu xác thực JWT Quản trị/Lễ tân hoặc truyền session_id hợp lệ để kết nối SSE.", HttpStatus.UNAUTHORIZED);
        }

        SseEmitter emitter = new SseEmitter(1800_000L);

        if (isAdminStream) {
            adminEmitters.add(emitter);
            emitter.onCompletion(() -> adminEmitters.remove(emitter));
            emitter.onTimeout(() -> adminEmitters.remove(emitter));
            emitter.onError((e) -> adminEmitters.remove(emitter));
        } else {
            String cleanSid = sessionId.trim();
            userEmitters.computeIfAbsent(cleanSid, k -> new CopyOnWriteArrayList<>()).add(emitter);
            emitter.onCompletion(() -> removeUserEmitter(cleanSid, emitter));
            emitter.onTimeout(() -> removeUserEmitter(cleanSid, emitter));
            emitter.onError((e) -> removeUserEmitter(cleanSid, emitter));
        }

        try {
            emitter.send(SseEmitter.event().name("ping").data("connected"));
        } catch (IOException ignored) {}

        return emitter;
    }

    private void removeUserEmitter(String sessionId, SseEmitter emitter) {
        List<SseEmitter> list = userEmitters.get(sessionId);
        if (list != null) {
            list.remove(emitter);
            if (list.isEmpty()) {
                userEmitters.remove(sessionId);
            }
        }
    }

    private void broadcastMessage(String sessionId, Map<String, Object> msg) {
        try {
            String msgJson = objectMapper.writeValueAsString(msg);

            List<SseEmitter> sessionEmitters = userEmitters.get(sessionId);
            if (sessionEmitters != null) {
                List<SseEmitter> dead = new ArrayList<>();
                for (SseEmitter emitter : sessionEmitters) {
                    try {
                        emitter.send(SseEmitter.event().name("message").data(msgJson));
                    } catch (Exception e) {
                        dead.add(emitter);
                    }
                }
                sessionEmitters.removeAll(dead);
            }

            List<Map<String, Object>> convList = buildConversationListFromDb();
            String convJson = objectMapper.writeValueAsString(convList);

            List<SseEmitter> deadAdmins = new ArrayList<>();
            for (SseEmitter emitter : adminEmitters) {
                try {
                    emitter.send(SseEmitter.event().name("message").data(msgJson));
                    emitter.send(SseEmitter.event().name("conversations_updated").data(convJson));
                } catch (Exception e) {
                    deadAdmins.add(emitter);
                }
            }
            adminEmitters.removeAll(deadAdmins);
        } catch (Exception ignored) {}
    }
}
