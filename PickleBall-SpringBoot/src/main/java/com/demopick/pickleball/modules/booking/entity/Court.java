package com.demopick.pickleball.modules.booking.entity;

import jakarta.persistence.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "courts")
public class Court {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 50)
    private String name;

    @Column(nullable = false, length = 20)
    private String code;

    @Column(columnDefinition = "TEXT")
    private String description;

    @Column(length = 100)
    private String location;

    @Column(name = "surface_type", length = 50)
    private String surfaceType;

    @Column(length = 20)
    private String status = "active";

    @Column(columnDefinition = "JSON")
    private String amenities;

    @Column(name = "image_url", length = 500)
    private String imageUrl;

    @Column(name = "live_session_customer", length = 120, nullable = true)
    private String liveSessionCustomer;

    @Column(name = "live_session_phone", length = 30, nullable = true)
    private String liveSessionPhone;

    @Column(name = "live_session_started_at", nullable = true)
    private LocalDateTime liveSessionStartedAt;

    @Column(name = "live_session_duration", nullable = true)
    private Integer liveSessionDuration;

    @Column(name = "live_hourly_rate", precision = 15, scale = 2, nullable = true)
    private BigDecimal liveHourlyRate;

    @Column(name = "live_tab_json", columnDefinition = "TEXT", nullable = true)
    private String liveTabJson;

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @Column(name = "deleted_at")
    private LocalDateTime deletedAt;

    public Court() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public String getCode() { return code; }
    public void setCode(String code) { this.code = code; }

    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }

    public String getLocation() { return location; }
    public void setLocation(String location) { this.location = location; }

    public String getSurfaceType() { return surfaceType; }
    public void setSurfaceType(String surfaceType) { this.surfaceType = surfaceType; }

    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }

    public String getAmenities() { return amenities; }
    public void setAmenities(String amenities) { this.amenities = amenities; }

    public String getImageUrl() { return imageUrl; }
    public void setImageUrl(String imageUrl) { this.imageUrl = imageUrl; }

    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }

    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }

    public LocalDateTime getDeletedAt() { return deletedAt; }
    public void setDeletedAt(LocalDateTime deletedAt) { this.deletedAt = deletedAt; }

    public String getLiveSessionCustomer() { return liveSessionCustomer; }
    public void setLiveSessionCustomer(String liveSessionCustomer) { this.liveSessionCustomer = liveSessionCustomer; }

    public String getLiveSessionPhone() { return liveSessionPhone; }
    public void setLiveSessionPhone(String liveSessionPhone) { this.liveSessionPhone = liveSessionPhone; }

    public LocalDateTime getLiveSessionStartedAt() { return liveSessionStartedAt; }
    public void setLiveSessionStartedAt(LocalDateTime liveSessionStartedAt) { this.liveSessionStartedAt = liveSessionStartedAt; }

    public Integer getLiveSessionDuration() { return liveSessionDuration; }
    public void setLiveSessionDuration(Integer liveSessionDuration) { this.liveSessionDuration = liveSessionDuration; }

    public BigDecimal getLiveHourlyRate() { return liveHourlyRate; }
    public void setLiveHourlyRate(BigDecimal liveHourlyRate) { this.liveHourlyRate = liveHourlyRate; }

    public String getLiveTabJson() { return liveTabJson; }
    public void setLiveTabJson(String liveTabJson) { this.liveTabJson = liveTabJson; }
}
