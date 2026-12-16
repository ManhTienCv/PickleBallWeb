package com.demopick.pickleball.modules.chat.repository;

import com.demopick.pickleball.modules.chat.entity.ChatMessage;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface ChatMessageRepository extends JpaRepository<ChatMessage, Long> {

    List<ChatMessage> findBySessionIdOrderByIdAsc(String sessionId);

    List<ChatMessage> findAllByOrderByIdAsc();

    @Modifying
    @Query("UPDATE ChatMessage cm SET cm.isRead = true WHERE cm.sessionId = :sessionId AND cm.senderType = 'user' AND (cm.isRead IS NULL OR cm.isRead = false)")
    void markSessionMessagesAsRead(@Param("sessionId") String sessionId);
}
