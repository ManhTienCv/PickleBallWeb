package com.demopick.pickleball.modules.user.controller;

import com.demopick.pickleball.common.dto.ApiResponse;
import com.demopick.pickleball.common.exception.ApiException;
import com.demopick.pickleball.common.service.EmailService;
import com.demopick.pickleball.modules.user.dto.AuthResponse;
import com.demopick.pickleball.modules.user.entity.User;
import com.demopick.pickleball.modules.user.repository.UserRepository;
import com.demopick.pickleball.modules.user.service.AuthService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@RestController
@RequestMapping("/api/v1/user")
public class UserController {

    private static final long OTP_TTL_MILLIS = 10 * 60 * 1000L;
    private static final Map<String, AuthService.OtpEntry> EMAIL_CHANGE_OTP_CACHE = new ConcurrentHashMap<>();

    private final UserRepository userRepository;
    private final AuthService authService;
    private final EmailService emailService;
    private final PasswordEncoder passwordEncoder;

    public UserController(
            UserRepository userRepository,
            AuthService authService,
            EmailService emailService,
            PasswordEncoder passwordEncoder
    ) {
        this.userRepository = userRepository;
        this.authService = authService;
        this.emailService = emailService;
        this.passwordEncoder = passwordEncoder;
    }

    @GetMapping("/profile")
    public ResponseEntity<ApiResponse<AuthResponse>> getProfile(Authentication authentication) {
        if (authentication == null || !(authentication.getPrincipal() instanceof Long userId)) {
            return ResponseEntity.status(401).body(ApiResponse.error("Chưa xác thực danh tính.", null));
        }
        AuthResponse res = authService.getProfile(userId);
        return ResponseEntity.ok(ApiResponse.success(res, "Lấy thông tin tài khoản thành công."));
    }

    @PutMapping("/profile")
    public ResponseEntity<ApiResponse<AuthResponse>> updateProfile(
            Authentication authentication,
            @RequestBody Map<String, Object> payload
    ) {
        if (authentication == null || !(authentication.getPrincipal() instanceof Long userId)) {
            return ResponseEntity.status(401).body(ApiResponse.error("Chưa xác thực danh tính.", null));
        }
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException("Không tìm thấy người dùng.", HttpStatus.NOT_FOUND));

        if (payload.containsKey("name") && payload.get("name") != null) {
            user.setName(String.valueOf(payload.get("name")).trim());
        }
        if (payload.containsKey("phone") && payload.get("phone") != null) {
            user.setPhone(String.valueOf(payload.get("phone")).trim());
        }
        if (payload.containsKey("avatar_url") && payload.get("avatar_url") != null) {
            user.setAvatarUrl(String.valueOf(payload.get("avatar_url")));
        }

        userRepository.save(user);
        AuthResponse res = authService.getProfile(userId);
        return ResponseEntity.ok(ApiResponse.success(res, "Cập nhật hồ sơ thành công."));
    }

    @PostMapping("/change-password")
    public ResponseEntity<ApiResponse<Void>> changePassword(
            Authentication authentication,
            @RequestBody Map<String, String> payload
    ) {
        if (authentication == null || !(authentication.getPrincipal() instanceof Long userId)) {
            return ResponseEntity.status(401).body(ApiResponse.error("Chưa xác thực danh tính.", null));
        }
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException("Không tìm thấy người dùng.", HttpStatus.NOT_FOUND));

        String currentPwd = payload.get("current_password");
        String newPwd = payload.get("new_password");
        if (currentPwd == null || newPwd == null || newPwd.trim().length() < 6) {
            return ResponseEntity.badRequest().body(ApiResponse.error("Mật khẩu mới phải có tối thiểu 6 ký tự.", null));
        }
        if (!passwordEncoder.matches(currentPwd, user.getPassword())) {
            return ResponseEntity.badRequest().body(ApiResponse.error("Mật khẩu hiện tại không chính xác.", null));
        }

        user.setPassword(passwordEncoder.encode(newPwd.trim()));
        userRepository.save(user);
        return ResponseEntity.ok(ApiResponse.success(null, "Đổi mật khẩu thành công."));
    }

    @PostMapping("/email/send-otp")
    public ResponseEntity<ApiResponse<Map<String, Object>>> sendEmailOtp(
            Authentication authentication,
            @RequestBody Map<String, String> payload
    ) {
        if (authentication == null || !(authentication.getPrincipal() instanceof Long userId)) {
            return ResponseEntity.status(401).body(ApiResponse.error("Vui lòng đăng nhập để đổi địa chỉ email.", null));
        }

        String email = payload.get("email");
        if (email == null || email.isBlank()) {
            return ResponseEntity.badRequest().body(ApiResponse.error("Vui lòng cung cấp địa chỉ email mới.", null));
        }

        String cleanEmail = email.trim().toLowerCase();
        if (userRepository.existsByEmail(cleanEmail)) {
            return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY)
                    .body(ApiResponse.error("Email này đã được sử dụng bởi một tài khoản khác.", null));
        }

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException("Không tìm thấy người dùng.", HttpStatus.NOT_FOUND));

        String otp = String.format("%06d", (int) (Math.random() * 900000) + 100000);
        EMAIL_CHANGE_OTP_CACHE.put(cleanEmail, new AuthService.OtpEntry(otp, OTP_TTL_MILLIS));

        boolean sent = emailService.sendEmailChangeOtpEmail(cleanEmail, otp, user.getName());
        if (!sent) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(ApiResponse.error("Dịch vụ gửi email tạm thời chưa sẵn sàng. Vui lòng kiểm tra cấu hình Brevo/SMTP.", null));
        }

        Map<String, Object> data = new HashMap<>();
        data.put("email", cleanEmail);
        data.put("expires_in", 600);
        data.put("message", "Mã xác thực OTP đã được gửi tới email của bạn.");
        return ResponseEntity.ok(ApiResponse.success(data, "Mã xác thực OTP đã được gửi tới " + cleanEmail));
    }

    @PostMapping("/email/verify-otp")
    public ResponseEntity<ApiResponse<AuthResponse>> verifyEmailOtp(
            Authentication authentication,
            @RequestBody Map<String, String> payload
    ) {
        if (authentication == null || !(authentication.getPrincipal() instanceof Long userId)) {
            return ResponseEntity.status(401).body(ApiResponse.error("Chưa xác thực danh tính.", null));
        }
        String email = payload.get("email");
        String otp = payload.get("otp");

        if (email == null || otp == null) {
            return ResponseEntity.badRequest().body(ApiResponse.error("Thiếu thông tin email hoặc mã OTP.", null));
        }

        String cleanEmail = email.toLowerCase().trim();
        AuthService.OtpEntry cachedOtp = EMAIL_CHANGE_OTP_CACHE.get(cleanEmail);
        if (cachedOtp == null || !cachedOtp.matches(otp.trim())) {
            return ResponseEntity.badRequest().body(ApiResponse.error("Mã OTP không chính xác hoặc đã hết hạn.", null));
        }

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException("Không tìm thấy người dùng.", HttpStatus.NOT_FOUND));
        user.setEmail(cleanEmail);
        userRepository.save(user);

        EMAIL_CHANGE_OTP_CACHE.remove(cleanEmail);
        AuthResponse res = authService.getProfile(userId);
        return ResponseEntity.ok(ApiResponse.success(res, "Xác thực email và cập nhật thành công."));
    }
}
