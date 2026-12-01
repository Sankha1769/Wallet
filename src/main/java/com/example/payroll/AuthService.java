package com.example.payroll;

import com.sun.net.httpserver.HttpExchange;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.net.HttpCookie;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Local single-admin authentication and same-origin session protection. */
final class AuthService {
    private static final String COOKIE_NAME = "WALLET_SESSION";
    private static final int SESSION_SECONDS = 8 * 60 * 60;
    private static final int PBKDF2_ITERATIONS = 310_000;
    private static final int MAX_LOGIN_FAILURES = 8;
    private static final long LOGIN_WINDOW_MILLIS = 15 * 60 * 1000L;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Map<String, Session> SESSIONS = new ConcurrentHashMap<>();
    private static final Map<String, LoginWindow> LOGIN_WINDOWS = new ConcurrentHashMap<>();

    private static String configuredUsername;
    private static byte[] passwordSalt;
    private static byte[] passwordVerifier;
    private static boolean secureCookie;

    private AuthService() {}

    static void initialize() {
        configuredUsername = Database.getConfig("APP_USERNAME", "payroll-admin").trim();
        String password = Database.getConfig("APP_PASSWORD", "");
        if (password.length() < 14) {
            throw new IllegalStateException("Set APP_PASSWORD to a unique password with at least 14 characters before starting the service.");
        }
        passwordSalt = randomBytes(16);
        passwordVerifier = derive(password.toCharArray(), passwordSalt);
        secureCookie = Boolean.parseBoolean(Database.getConfig("SESSION_COOKIE_SECURE", "false"));
    }

    static Session login(HttpExchange exchange, String username, String password) throws AuthenticationException {
        Instant now = Instant.now();
        SESSIONS.entrySet().removeIf(entry -> entry.getValue().expiresAt().isBefore(now));
        String remoteAddress = exchange.getRemoteAddress().getAddress().getHostAddress();
        LoginWindow window = LOGIN_WINDOWS.computeIfAbsent(remoteAddress, ignored -> new LoginWindow());
        synchronized (window) {
            long currentTimeMillis = System.currentTimeMillis();
            if (currentTimeMillis - window.startedAt > LOGIN_WINDOW_MILLIS) {
                window.startedAt = currentTimeMillis;
                window.failures = 0;
            }
            if (window.failures >= MAX_LOGIN_FAILURES) {
                throw new AuthenticationException(429, "Too many sign-in attempts. Wait 15 minutes and try again.");
            }
            byte[] candidate = derive(password.toCharArray(), passwordSalt);
            boolean userMatches = MessageDigest.isEqual(
                username.getBytes(StandardCharsets.UTF_8), configuredUsername.getBytes(StandardCharsets.UTF_8));
            boolean passwordMatches = MessageDigest.isEqual(candidate, passwordVerifier);
            if (!userMatches || !passwordMatches) {
                window.failures++;
                throw new AuthenticationException(401, "Username or password is incorrect.");
            }
            LOGIN_WINDOWS.remove(remoteAddress);
        }

        String id = randomToken(32);
        Session session = new Session(id, configuredUsername, randomToken(32), Instant.now().plusSeconds(SESSION_SECONDS));
        SESSIONS.put(id, session);
        exchange.getResponseHeaders().add("Set-Cookie", sessionCookie(id, SESSION_SECONDS));
        return session;
    }

    static Session currentSession(HttpExchange exchange) {
        String id = readSessionId(exchange);
        if (id == null) return null;
        Session session = SESSIONS.get(id);
        if (session == null) return null;
        if (session.expiresAt().isBefore(Instant.now())) {
            SESSIONS.remove(id);
            return null;
        }
        return session;
    }

    static boolean isAuthenticated(HttpExchange exchange) {
        return currentSession(exchange) != null;
    }

    static boolean isCsrfValid(HttpExchange exchange) {
        Session session = currentSession(exchange);
        String token = exchange.getRequestHeaders().getFirst("X-CSRF-Token");
        return session != null && token != null && MessageDigest.isEqual(
            token.getBytes(StandardCharsets.UTF_8), session.csrfToken().getBytes(StandardCharsets.UTF_8));
    }

    static void logout(HttpExchange exchange) {
        String id = readSessionId(exchange);
        if (id != null) SESSIONS.remove(id);
        exchange.getResponseHeaders().add("Set-Cookie", sessionCookie("", 0));
    }

    private static String readSessionId(HttpExchange exchange) {
        String cookieHeader = exchange.getRequestHeaders().getFirst("Cookie");
        if (cookieHeader == null) return null;
        try {
            for (HttpCookie cookie : HttpCookie.parse(cookieHeader)) {
                if (COOKIE_NAME.equals(cookie.getName()) && !cookie.getValue().isBlank()) return cookie.getValue();
            }
        } catch (IllegalArgumentException ignored) { /* Ignore malformed browser cookies. */ }
        return null;
    }

    private static String sessionCookie(String id, int maxAge) {
        return COOKIE_NAME + "=" + id + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + maxAge
            + (secureCookie ? "; Secure" : "");
    }

    private static byte[] derive(char[] password, byte[] salt) {
        PBEKeySpec spec = new PBEKeySpec(password, salt, PBKDF2_ITERATIONS, 256);
        try {
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        } catch (Exception ex) {
            throw new IllegalStateException("Password hashing is unavailable.", ex);
        } finally {
            spec.clearPassword();
            java.util.Arrays.fill(password, '\0');
        }
    }

    private static byte[] randomBytes(int size) {
        byte[] bytes = new byte[size];
        RANDOM.nextBytes(bytes);
        return bytes;
    }

    private static String randomToken(int size) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(randomBytes(size));
    }

    record Session(String id, String username, String csrfToken, Instant expiresAt) {}

    static final class AuthenticationException extends Exception {
        private final int statusCode;
        AuthenticationException(int statusCode, String message) {
            super(message);
            this.statusCode = statusCode;
        }
        int statusCode() { return statusCode; }
    }

    private static final class LoginWindow {
        long startedAt = System.currentTimeMillis();
        int failures;
    }
}
