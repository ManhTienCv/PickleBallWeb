package com.demopick.pickleball.modules.user.service;

import com.demopick.pickleball.common.exception.ApiException;
import com.demopick.pickleball.common.service.EmailService;
import com.demopick.pickleball.modules.user.dto.AuthResponse;
import com.demopick.pickleball.modules.user.dto.GoogleAuthRequest;
import com.demopick.pickleball.modules.user.dto.LoginRequest;
import com.demopick.pickleball.modules.user.dto.RegisterRequest;
import com.demopick.pickleball.modules.user.entity.User;
import com.demopick.pickleball.modules.user.repository.UserRepository;
import com.demopick.pickleball.security.JwtTokenProvider;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    public static class OtpEntry {
        private final String code;
        private final long expiresAt;

        public OtpEntry(String code, long ttlMillis) {
            this.code = code;
            this.expiresAt = System.currentTimeMillis() + ttlMillis;
        }

        public String getCode() {
            return code;
        }

        public boolean isExpired() {
            return System.currentTimeMillis() > expiresAt;
        }

        public boolean matches(String inputCode) {
            return !isExpired() && this.code.equals(inputCode);
        }
    }

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenProvider tokenProvider;
    private final EmailService emailService;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    @Value("${google.client-id:}")
    private String googleClientId;

    private static final long OTP_TTL_MILLIS = 10 * 60 * 1000L;
    private static final Map<String, OtpEntry> RESET_OTP_CACHE = new ConcurrentHashMap<>();
    private static final Map<String, OtpEntry> REGISTER_OTP_CACHE = new ConcurrentHashMap<>();
    private static final Map<String, OtpEntry> LOGIN_OTP_CACHE = new ConcurrentHashMap<>();

    @Scheduled(fixedRate = 60000)
    public void cleanupExpiredOtps() {
        RESET_OTP_CACHE.entrySet().removeIf(entry -> entry.getValue().isExpired());
        REGISTER_OTP_CACHE.entrySet().removeIf(entry -> entry.getValue().isExpired());
        LOGIN_OTP_CACHE.entrySet().removeIf(entry -> entry.getValue().isExpired());
    }

    public AuthService(UserRepository userRepository,
                       PasswordEncoder passwordEncoder,
                       JwtTokenProvider tokenProvider,
                       EmailService emailService) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.tokenProvider = tokenProvider;
        this.emailService = emailService;
    }

    public Map<String, Object> login(LoginRequest request) {
        return login(request, null, null);
    }

    public Map<String, Object> login(LoginRequest request, String ipAddress, String userAgent) {
        String email = request.getEmail() != null ? request.getEmail().trim() : "";
        User user = userRepository.findByEmail(email.toLowerCase())
                .or(() -> userRepository.findByEmail(email))
                .orElseThrow(() -> new ApiException("Email hoặc mật khẩu không chính xác.", HttpStatus.UNAUTHORIZED));

        if ("locked".equalsIgnoreCase(user.getStatus()) || "banned".equalsIgnoreCase(user.getStatus())) {
            throw new ApiException("Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.", HttpStatus.FORBIDDEN);
        }

        if (!passwordEncoder.matches(request.getPassword(), user.getPassword())) {
            throw new ApiException("Email hoặc mật khẩu không chính xác.", HttpStatus.UNAUTHORIZED);
        }

        String role = user.getRole();
        String token = tokenProvider.generateToken(user.getId(), user.getEmail(), role);

        try {
            emailService.sendLoginAlertEmail(user, ipAddress, userAgent);
        } catch (Exception ex) {
            log.warn("Could not send login alert email to {}: {}", user.getEmail(), ex.getMessage());
        }

        Map<String, Object> result = new HashMap<>();
        result.put("token", token);
        result.put("user", AuthResponse.fromUser(user));
        return result;
    }

    public Map<String, Object> sendRegisterOtp(String email, String name) {
        if (email == null || email.isBlank()) {
            throw new ApiException("Vui lòng cung cấp địa chỉ email.", HttpStatus.BAD_REQUEST);
        }
        String cleanEmail = email.trim().toLowerCase();
        if (userRepository.existsByEmail(cleanEmail) || userRepository.existsByEmail(email.trim())) {
            throw new ApiException("Email này đã được đăng ký tài khoản trên hệ thống.", HttpStatus.UNPROCESSABLE_ENTITY);
        }

        String otp = String.format("%06d", (int) (Math.random() * 900000) + 100000);
        REGISTER_OTP_CACHE.put(cleanEmail, new OtpEntry(otp, OTP_TTL_MILLIS));

        try {
            emailService.sendRegisterOtpEmail(cleanEmail, otp, name);
        } catch (Exception ex) {
            log.warn("Could not send Register OTP email to {}: {}", cleanEmail, ex.getMessage());
        }

        Map<String, Object> res = new HashMap<>();
        res.put("message", "Mã xác thực OTP đã được gửi tới " + cleanEmail);
        res.put("email", cleanEmail);
        return res;
    }

    public Map<String, Object> register(RegisterRequest request) {
        String email = request.getEmail() != null ? request.getEmail().trim().toLowerCase() : "";
        if (email.isBlank()) {
            throw new ApiException("Email không hợp lệ.", HttpStatus.BAD_REQUEST);
        }
        if (userRepository.existsByEmail(email) || userRepository.existsByEmail(request.getEmail())) {
            throw new ApiException("Email đã tồn tại trên hệ thống.", HttpStatus.UNPROCESSABLE_ENTITY);
        }

        // Bắt buộc xác thực mã OTP hợp lệ từ bộ nhớ đệm (không cho phép bỏ trống OTP)
        if (request.getOtp() == null || request.getOtp().isBlank()) {
            throw new ApiException("Vui lòng nhập mã xác thực OTP được gửi tới email của bạn.", HttpStatus.BAD_REQUEST);
        }
        OtpEntry cachedOtp = REGISTER_OTP_CACHE.get(email);
        if (cachedOtp == null || !cachedOtp.matches(request.getOtp().trim())) {
            throw new ApiException("Mã OTP không chính xác hoặc đã hết hạn (thời gian hiệu lực 10 phút).", HttpStatus.BAD_REQUEST);
        }
        REGISTER_OTP_CACHE.remove(email);

        User user = new User();
        user.setName(request.getName());
        user.setEmail(email);
        user.setPhone(request.getPhone());
        user.setPassword(passwordEncoder.encode(request.getPassword()));
        user.setStatus("active");
        user.setRole("customer");

        user = userRepository.save(user);

        try {
            emailService.sendWelcomeEmail(user);
        } catch (Exception ex) {
            log.warn("Could not send welcome email to {}: {}", user.getEmail(), ex.getMessage());
        }

        String token = tokenProvider.generateToken(user.getId(), user.getEmail(), user.getRole());

        Map<String, Object> result = new HashMap<>();
        result.put("token", token);
        result.put("user", AuthResponse.fromUser(user));
        return result;
    }

    public Map<String, Object> sendLoginOtp(String email) {
        if (email == null || email.isBlank()) {
            throw new ApiException("Vui lòng cung cấp địa chỉ email.", HttpStatus.BAD_REQUEST);
        }
        String cleanEmail = email.trim().toLowerCase();
        User user = userRepository.findByEmail(cleanEmail)
                .or(() -> userRepository.findByEmail(email.trim()))
                .orElseThrow(() -> new ApiException("Email này chưa được đăng ký trong hệ thống.", HttpStatus.NOT_FOUND));

        String otp = String.format("%06d", (int) (Math.random() * 900000) + 100000);
        LOGIN_OTP_CACHE.put(cleanEmail, new OtpEntry(otp, OTP_TTL_MILLIS));

        try {
            emailService.sendLoginOtpEmail(cleanEmail, otp, user.getName());
        } catch (Exception ex) {
            log.warn("Could not send Login OTP email to {}: {}", cleanEmail, ex.getMessage());
        }

        Map<String, Object> res = new HashMap<>();
        res.put("message", "Mã xác thực OTP đăng nhập đã được gửi tới " + cleanEmail);
        res.put("email", cleanEmail);
        return res;
    }

    public Map<String, Object> loginWithOtp(String email, String otp, String ipAddress, String userAgent) {
        if (email == null || otp == null) {
            throw new ApiException("Thiếu thông tin email hoặc mã OTP.", HttpStatus.BAD_REQUEST);
        }
        String cleanEmail = email.trim().toLowerCase();
        OtpEntry cachedOtp = LOGIN_OTP_CACHE.get(cleanEmail);
        if (cachedOtp == null || !cachedOtp.matches(otp.trim())) {
            throw new ApiException("Mã OTP không chính xác hoặc đã hết hạn (thời gian hiệu lực 10 phút).", HttpStatus.BAD_REQUEST);
        }

        LOGIN_OTP_CACHE.remove(cleanEmail);

        User user = userRepository.findByEmail(cleanEmail)
                .or(() -> userRepository.findByEmail(email.trim()))
                .orElseThrow(() -> new ApiException("Không tìm thấy tài khoản người dùng.", HttpStatus.NOT_FOUND));

        String role = user.getRole();
        String token = tokenProvider.generateToken(user.getId(), user.getEmail(), role);

        try {
            emailService.sendLoginAlertEmail(user, ipAddress, userAgent);
        } catch (Exception ex) {
            log.warn("Could not send login alert email to {}: {}", user.getEmail(), ex.getMessage());
        }

        Map<String, Object> result = new HashMap<>();
        result.put("token", token);
        result.put("user", AuthResponse.fromUser(user));
        return result;
    }

    /**
     * Xác thực trực tiếp access_token (Google UserInfo API) hoặc id_token (Google TokenInfo API) với máy chủ Google.
     * Tuyệt đối không tin tưởng email thô gửi từ Client khi chưa xác minh token hợp lệ.
     */
    private JsonNode verifyGoogleTokenWithGoogleServers(GoogleAuthRequest request) {
        String accessToken = request.getAccessToken() != null ? request.getAccessToken().trim() : "";
        String idToken = request.getIdToken() != null ? request.getIdToken().trim() : "";

        if (accessToken.isEmpty() && idToken.isEmpty()) {
            throw new ApiException("Thiếu mã xác thực Google OAuth token.", HttpStatus.UNAUTHORIZED);
        }

        try {
            HttpRequest httpRequest;
            if (!accessToken.isEmpty()) {
                httpRequest = HttpRequest.newBuilder()
                        .uri(URI.create("https://www.googleapis.com/oauth2/v3/userinfo"))
                        .header("Authorization", "Bearer " + accessToken)
                        .header("Accept", "application/json")
                        .timeout(Duration.ofSeconds(10))
                        .GET()
                        .build();
            } else {
                String encoded = URLEncoder.encode(idToken, StandardCharsets.UTF_8);
                httpRequest = HttpRequest.newBuilder()
                        .uri(URI.create("https://oauth2.googleapis.com/tokeninfo?id_token=" + encoded))
                        .header("Accept", "application/json")
                        .timeout(Duration.ofSeconds(10))
                        .GET()
                        .build();
            }

            HttpResponse<String> response = httpClient.send(httpRequest, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() != 200 || response.body() == null) {
                throw new ApiException("Token Google OAuth không hợp lệ hoặc đã hết hạn.", HttpStatus.UNAUTHORIZED);
            }

            JsonNode profile = objectMapper.readTree(response.body());
            String verifiedEmail = profile.path("email").asText("").trim().toLowerCase();
            boolean emailVerified = profile.path("email_verified").asBoolean(false)
                    || "true".equalsIgnoreCase(profile.path("email_verified").asText(""));

            if (verifiedEmail.isBlank() || !emailVerified) {
                throw new ApiException("Tài khoản Google chưa xác thực email (email_verified=false).", HttpStatus.UNAUTHORIZED);
            }
            if (accessToken.isEmpty() && googleClientId != null && !googleClientId.isBlank()) {
                String aud = profile.path("aud").asText("").trim();
                if (!aud.isBlank() && !googleClientId.trim().equals(aud)) {
                    throw new ApiException("Google ID Token không thuộc ứng dụng DemoPick.", HttpStatus.UNAUTHORIZED);
                }
            }
            return profile;
        } catch (ApiException ae) {
            throw ae;
        } catch (Exception ex) {
            log.error("Google OAuth verification failed: {}", ex.getMessage());
            throw new ApiException("Không thể xác minh danh tính với máy chủ Google OAuth.", HttpStatus.UNAUTHORIZED);
        }
    }

    public Map<String, Object> googleLogin(GoogleAuthRequest request) {
        if (request == null) {
            throw new ApiException("Yêu cầu đăng nhập Google không hợp lệ.", HttpStatus.BAD_REQUEST);
        }

        JsonNode googleProfile = verifyGoogleTokenWithGoogleServers(request);
        String verifiedEmail = googleProfile.path("email").asText().trim().toLowerCase();
        String verifiedSub = googleProfile.path("sub").asText("").trim();
        String verifiedPicture = googleProfile.path("picture").asText("").trim();
        String googleName = googleProfile.path("name").asText("").trim();

        String preferredName = (request.getName() != null && !request.getName().isBlank())
                ? request.getName().trim()
                : (!googleName.isBlank() ? googleName : "Người dùng Google");
        String effectivePicture = !verifiedPicture.isBlank() ? verifiedPicture : request.getPicture();

        User user = userRepository.findByEmail(verifiedEmail)
                .orElseGet(() -> {
                    User newUser = new User();
                    newUser.setEmail(verifiedEmail);
                    newUser.setName(preferredName);
                    newUser.setPhone(request.getPhone());
                    newUser.setAvatarUrl(effectivePicture);
                    newUser.setGoogleId(!verifiedSub.isBlank() ? verifiedSub : request.getGoogleId());
                    newUser.setPassword(passwordEncoder.encode(UUID.randomUUID().toString()));
                    newUser.setStatus("active");
                    newUser.setRole("customer");
                    return userRepository.save(newUser);
                });

        boolean updated = false;
        if (request.getName() != null && !request.getName().isBlank() && !request.getName().trim().equals(user.getName())) {
            user.setName(request.getName().trim());
            updated = true;
        }
        if (request.getPhone() != null && !request.getPhone().isBlank() && (user.getPhone() == null || user.getPhone().isBlank())) {
            user.setPhone(request.getPhone().trim());
            updated = true;
        }
        if ((user.getGoogleId() == null || user.getGoogleId().isBlank()) && !verifiedSub.isBlank()) {
            user.setGoogleId(verifiedSub);
            updated = true;
        }
        if ((user.getAvatarUrl() == null || user.getAvatarUrl().isBlank()) && effectivePicture != null && !effectivePicture.isBlank()) {
            user.setAvatarUrl(effectivePicture);
            updated = true;
        }
        if (updated) {
            user = userRepository.save(user);
        }

        String role = user.getRole();
        String token = tokenProvider.generateToken(user.getId(), user.getEmail(), role);

        Map<String, Object> result = new HashMap<>();
        result.put("token", token);
        result.put("user", AuthResponse.fromUser(user));
        return result;
    }

    public Map<String, Object> checkEmail(String email) {
        Map<String, Object> result = new HashMap<>();
        if (email == null || email.isBlank()) {
            result.put("exists", false);
            return result;
        }
        String cleanEmail = email.trim().toLowerCase();
        Optional<User> userOpt = userRepository.findByEmail(cleanEmail)
                .or(() -> userRepository.findByEmail(email.trim()));
        if (userOpt.isPresent()) {
            result.put("exists", true);
            result.put("name", userOpt.get().getName());
        } else {
            result.put("exists", false);
        }
        return result;
    }

    public Map<String, Object> forgotPassword(String email) {
        if (email == null || email.isBlank()) {
            throw new ApiException("Vui lòng cung cấp địa chỉ email.", HttpStatus.BAD_REQUEST);
        }
        String cleanEmail = email.trim().toLowerCase();
        String otp = String.format("%06d", (int) (Math.random() * 900000) + 100000);
        RESET_OTP_CACHE.put(cleanEmail, new OtpEntry(otp, OTP_TTL_MILLIS));

        try {
            emailService.sendOtpResetPasswordEmail(cleanEmail, otp);
        } catch (Exception ex) {
            log.warn("Could not send OTP email to {}: {}", cleanEmail, ex.getMessage());
        }

        Map<String, Object> res = new HashMap<>();
        res.put("message", "Mã xác thực OTP đã được gửi tới " + cleanEmail);
        return res;
    }

    public void resetPassword(String email, String otp, String newPassword) {
        if (email == null || otp == null || newPassword == null || newPassword.isBlank()) {
            throw new ApiException("Thông tin đặt lại mật khẩu không hợp lệ.", HttpStatus.BAD_REQUEST);
        }
        String cleanEmail = email.trim().toLowerCase();
        OtpEntry cachedOtp = RESET_OTP_CACHE.get(cleanEmail);
        if (cachedOtp == null || !cachedOtp.matches(otp.trim())) {
            throw new ApiException("Mã OTP không chính xác hoặc đã hết hạn (thời gian hiệu lực 10 phút).", HttpStatus.BAD_REQUEST);
        }

        User user = userRepository.findByEmail(cleanEmail)
                .or(() -> userRepository.findByEmail(email.trim()))
                .orElseThrow(() -> new ApiException("Không tìm thấy người dùng.", HttpStatus.NOT_FOUND));

        user.setPassword(passwordEncoder.encode(newPassword));
        userRepository.save(user);
        RESET_OTP_CACHE.remove(cleanEmail);
    }

    public AuthResponse getProfile(Long userId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException("Không tìm thấy người dùng.", HttpStatus.NOT_FOUND));
        return AuthResponse.fromUser(user);
    }
}
