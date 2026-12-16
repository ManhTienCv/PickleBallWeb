package com.demopick.pickleball.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

    private final JwtAuthenticationFilter jwtAuthenticationFilter;

    @Value("${cors.allowed-origins:https://pickleball-manhtien.vercel.app,https://pickleball-admin-pi.vercel.app,http://localhost:5173,http://localhost:5174}")
    private String corsAllowedOrigins;

    public SecurityConfig(JwtAuthenticationFilter jwtAuthenticationFilter) {
        this.jwtAuthenticationFilter = jwtAuthenticationFilter;
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint((request, response, authException) -> {
                            response.setStatus(jakarta.servlet.http.HttpServletResponse.SC_UNAUTHORIZED);
                            response.setContentType("application/json;charset=UTF-8");
                            response.getWriter().write("{\"success\":false,\"message\":\"Yêu cầu xác thực. Vui lòng đăng nhập lại (Token không hợp lệ hoặc đã hết hạn).\",\"data\":null}");
                        })
                        .accessDeniedHandler((request, response, accessDeniedException) -> {
                            response.setStatus(jakarta.servlet.http.HttpServletResponse.SC_FORBIDDEN);
                            response.setContentType("application/json;charset=UTF-8");
                            response.getWriter().write("{\"success\":false,\"message\":\"Truy cập bị từ chối: Không có quyền truy cập endpoint này.\",\"data\":null}");
                        })
                )
                .authorizeHttpRequests(auth -> auth
                        // Permit all preflight OPTIONS requests
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()

                        // Public endpoints
                        .requestMatchers("/api/v1/auth", "/api/v1/auth/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/courts", "/api/v1/courts/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/slots", "/api/v1/slots/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/products", "/api/v1/products/**").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/products/*/reviews").authenticated()
                        .requestMatchers(HttpMethod.GET, "/api/v1/categories", "/api/v1/categories/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/brands", "/api/v1/brands/**").permitAll()
                        .requestMatchers("/api/v1/shipping", "/api/v1/shipping/**").permitAll()
                        .requestMatchers("/api/v1/webhooks", "/api/v1/webhooks/**").permitAll()
                        .requestMatchers("/api/v1/payments/webhook/**", "/api/v1/payments/momo/verify", "/api/v1/payment/momo/verify").permitAll()
                        .requestMatchers("/api/v1/vouchers", "/api/v1/vouchers/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/settings/vietqr", "/api/settings/vietqr").permitAll()
                        .requestMatchers("/api/v1/chat/**", "/api/v1/user/chat/**").permitAll()

                        // Admin-only endpoints (Reports, User management, Financial/VietQR config, Voucher mutation, Product deletion)
                        .requestMatchers("/api/v1/admin/reports/**", "/api/v1/admin/users/**").hasAnyRole("ADMIN", "SUPER_ADMIN")
                        .requestMatchers("/api/v1/admin/settings/**", "/api/v1/admin/payments/**").hasAnyRole("ADMIN", "SUPER_ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/admin/vouchers", "/api/v1/admin/vouchers/**").hasAnyRole("ADMIN", "SUPER_ADMIN")
                        .requestMatchers(HttpMethod.PUT, "/api/v1/admin/vouchers/**").hasAnyRole("ADMIN", "SUPER_ADMIN")
                        .requestMatchers(HttpMethod.DELETE, "/api/v1/admin/vouchers/**").hasAnyRole("ADMIN", "SUPER_ADMIN")
                        .requestMatchers(HttpMethod.DELETE, "/api/v1/admin/products/**").hasAnyRole("ADMIN", "SUPER_ADMIN")

                        // Staff & Admin operational endpoints (POS, Court Map, Orders, Check-in, Stock, Reviews, Chat)
                        .requestMatchers("/api/v1/admin/**", "/api/v1/checkin/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "STAFF")
                        .requestMatchers(HttpMethod.POST, "/api/v1/orders/*/confirm-payment", "/api/orders/*/confirm-payment").hasAnyRole("ADMIN", "SUPER_ADMIN", "STAFF")

                        // Authenticated Customer/Staff/Admin endpoints
                        .requestMatchers("/api/v1/booking/hold", "/api/v1/booking/hold/**").authenticated()
                        .requestMatchers("/api/v1/checkout", "/api/v1/checkout/**").authenticated()
                        .requestMatchers("/api/v1/orders", "/api/v1/orders/**", "/api/orders", "/api/orders/**").authenticated()
                        .requestMatchers("/api/v1/wishlist", "/api/v1/wishlist/**").authenticated()
                        .requestMatchers("/api/v1/user/**").authenticated()

                        .anyRequest().authenticated()
                )
                .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        Set<String> patterns = new LinkedHashSet<>();

        if (corsAllowedOrigins != null && !corsAllowedOrigins.isBlank()) {
            for (String raw : corsAllowedOrigins.split(",")) {
                String origin = raw.trim();
                // Never allow bare "*" wildcard together with allowCredentials(true)
                if (!origin.isEmpty() && !"*".equals(origin)) {
                    patterns.add(origin);
                }
            }
        }

        // Always guarantee core production & local development origins are covered
        patterns.add("https://pickleball-manhtien.vercel.app");
        patterns.add("https://pickleball-admin-pi.vercel.app");
        patterns.add("http://localhost:*");
        patterns.add("http://127.0.0.1:*");

        configuration.setAllowedOriginPatterns(new ArrayList<>(patterns));
        configuration.setAllowedMethods(Arrays.asList("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"));
        configuration.setAllowedHeaders(List.of("*"));
        configuration.setExposedHeaders(Arrays.asList("X-Trace-Id", "Authorization", "Content-Disposition"));
        configuration.setAllowCredentials(true);
        configuration.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }
}
