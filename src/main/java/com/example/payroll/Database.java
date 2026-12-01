package com.example.payroll;

import java.io.File;
import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.nio.file.Files;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Database access and local schema initialization for Wallet Payroll.
 * Features:
 * - Thread-safe Connection Pool with connection recycling and validation
 * - Auto-schema provisioning for employees, payroll reports, items, and audit logs
 * - ACID compliance and parameterized SQL queries
 * - Server-generated audit event writer (the HTTP API is read-only)
 * - Live Health & Diagnostics probe
 */
public final class Database {
    private static String host;
    private static String port;
    private static String dbName;
    private static String user;
    private static String password;
    private static String jdbcUrl;

    // Connection Pool parameters
    private static final int INITIAL_POOL_SIZE = 5;
    private static final int MAX_POOL_SIZE = 15;
    private static final BlockingQueue<Connection> pool = new LinkedBlockingQueue<>(MAX_POOL_SIZE);
    private static final Semaphore connectionSlots = new Semaphore(MAX_POOL_SIZE, true);
    private static final AtomicInteger totalConnectionsCreated = new AtomicInteger(0);
    private static final AtomicInteger activeBorrowedConnections = new AtomicInteger(0);
    private static final long SERVER_START_TIME = System.currentTimeMillis();

    static {
        loadDotEnv();
        host = getConfig("DB_HOST", "localhost");
        port = getConfig("DB_PORT", "3306");
        dbName = getConfig("DB_NAME", "payroll_system");
        user = getConfig("DB_USER", "root");
        password = getConfig("DB_PASSWORD", "");

        jdbcUrl = String.format(
            "jdbc:mysql://%s:%s/%s?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC&characterEncoding=UTF-8",
            host, port, dbName
        );

        try {
            Class.forName("com.mysql.cj.jdbc.Driver");
            initTables();
            warmConnectionPool();
            System.out.printf("[Java MySQL] Connected to database '%s' at %s:%s (Pool Size: %d/%d)%n",
                dbName, host, port, pool.size(), MAX_POOL_SIZE);
        } catch (Exception ex) {
            System.err.printf("[Java MySQL Warning] Could not initialize database connection: %s%n", ex.getMessage());
        }
    }

    private Database() {}

    private static Connection createRawConnection() throws SQLException {
        Connection connection = DriverManager.getConnection(jdbcUrl, user, password);
        totalConnectionsCreated.incrementAndGet();
        return connection;
    }

    private static void warmConnectionPool() {
        for (int i = 0; i < INITIAL_POOL_SIZE; i++) {
            try {
                Connection conn = createRawConnection();
                pool.offer(conn);
            } catch (SQLException ex) {
                System.err.printf("[Pool Warning] Failed to pre-warm connection %d: %s%n", i, ex.getMessage());
                break;
            }
        }
    }

    /**
     * Obtains a thread-safe pooled connection.
     * When caller invokes conn.close(), proxy returns the physical connection to the pool.
     */
    public static Connection getConnection() throws SQLException {
        try {
            if (!connectionSlots.tryAcquire(30, TimeUnit.SECONDS)) {
                throw new SQLException("Timed out waiting for a database connection.");
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new SQLException("Interrupted while waiting for a database connection.", ex);
        }

        final Connection raw;
        try {
            Connection available = pool.poll();
            if (available != null && !available.isClosed() && isConnectionAlive(available)) {
                raw = available;
            } else {
                if (available != null) {
                    try { available.close(); } finally { totalConnectionsCreated.decrementAndGet(); }
                }
                raw = createRawConnection();
            }
            activeBorrowedConnections.incrementAndGet();
        } catch (Exception ex) {
            connectionSlots.release();
            if (ex instanceof SQLException sqlException) throw sqlException;
            throw new SQLException("Could not obtain a database connection.", ex);
        }

        return (Connection) Proxy.newProxyInstance(
            Connection.class.getClassLoader(),
            new Class<?>[]{Connection.class},
            new InvocationHandler() {
                private boolean closed = false;

                @Override
                public Object invoke(Object proxy, Method method, Object[] args) throws Throwable {
                    String methodName = method.getName();
                    if ("close".equals(methodName)) {
                        if (!closed) {
                            closed = true;
                            activeBorrowedConnections.decrementAndGet();
                            try {
                                if (raw.isClosed() || !isConnectionAlive(raw)) {
                                    try { raw.close(); } catch (Exception ignored) {}
                                    totalConnectionsCreated.decrementAndGet();
                                } else {
                                    if (!raw.getAutoCommit()) {
                                        raw.rollback();
                                        raw.setAutoCommit(true);
                                    }
                                    if (!pool.offer(raw)) {
                                        raw.close();
                                        totalConnectionsCreated.decrementAndGet();
                                    }
                                }
                            } catch (Exception ex) {
                                try { raw.close(); } catch (Exception ignored) {}
                                totalConnectionsCreated.decrementAndGet();
                            } finally {
                                connectionSlots.release();
                            }
                        }
                        return null;
                    } else if ("isClosed".equals(methodName)) {
                        return closed || raw.isClosed();
                    }
                    return method.invoke(raw, args);
                }
            }
        );
    }

    private static boolean isConnectionAlive(Connection conn) {
        try {
            return conn.isValid(2);
        } catch (Exception ex) {
            return false;
        }
    }

    /**
     * Initializes enterprise schema tables in MySQL.
     */
    private static void initTables() {
        try (Connection conn = DriverManager.getConnection(jdbcUrl, user, password);
             Statement stmt = conn.createStatement()) {
            
            // 1. Employees
            stmt.executeUpdate("""
                CREATE TABLE IF NOT EXISTS `employees` (
                  `id` INT AUTO_INCREMENT PRIMARY KEY,
                  `employee_id` VARCHAR(50) NOT NULL UNIQUE,
                  `name` VARCHAR(150) NOT NULL,
                  `department` VARCHAR(100) NOT NULL DEFAULT 'Engineering',
                  `designation` VARCHAR(100) NOT NULL DEFAULT 'Software Engineer',
                  `employment_type` VARCHAR(50) NOT NULL DEFAULT 'Full-Time',
                  `status` VARCHAR(50) NOT NULL DEFAULT 'Active',
                  `hours_worked` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                  `hourly_rate` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                  INDEX `idx_employee_id` (`employee_id`),
                  INDEX `idx_name` (`name`),
                  INDEX `idx_department` (`department`)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
            """);

            // 2. Payroll Reports
            stmt.executeUpdate("""
                CREATE TABLE IF NOT EXISTS `payroll_reports` (
                  `id` INT AUTO_INCREMENT PRIMARY KEY,
                  `report_date` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                  `total_employees` INT NOT NULL DEFAULT 0,
                  `total_hours` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                  `total_payroll` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
            """);

            // 3. Payroll Report Items
            stmt.executeUpdate("""
                CREATE TABLE IF NOT EXISTS `payroll_report_items` (
                  `id` INT AUTO_INCREMENT PRIMARY KEY,
                  `report_id` INT NOT NULL,
                  `employee_id` VARCHAR(50) NOT NULL,
                  `employee_name` VARCHAR(150) NOT NULL,
                  `hours_worked` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                  `hourly_rate` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                  `calculated_salary` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                  INDEX `idx_report_id` (`report_id`),
                  CONSTRAINT `fk_java_report_items_report`
                    FOREIGN KEY (`report_id`)
                    REFERENCES `payroll_reports` (`id`)
                    ON DELETE CASCADE
                    ON UPDATE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
            """);

            // 4. Audit Logs (Compliance & Governance Ledger)
            stmt.executeUpdate("""
                CREATE TABLE IF NOT EXISTS `audit_logs` (
                  `id` INT AUTO_INCREMENT PRIMARY KEY,
                  `action_type` VARCHAR(50) NOT NULL,
                  `actor_role` VARCHAR(50) NOT NULL DEFAULT 'HR_MANAGER',
                  `actor_name` VARCHAR(100) NOT NULL DEFAULT 'HR Operations Admin',
                  `entity_id` VARCHAR(100) NULL,
                  `description` TEXT NOT NULL,
                  `ip_address` VARCHAR(45) DEFAULT '127.0.0.1',
                  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                  INDEX `idx_action_type` (`action_type`),
                  INDEX `idx_created_at` (`created_at`)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
            """);
        } catch (SQLException ex) {
            System.err.printf("[Java MySQL Warning] Table creation notice: %s%n", ex.getMessage());
        }
    }

    /**
     * Appends a server-generated audit event to MySQL.
     */
    public static void logAudit(String actionType, String actorRole, String actorName, String entityId, String description) {
        String sql = "INSERT INTO audit_logs (action_type, actor_role, actor_name, entity_id, description) VALUES (?, ?, ?, ?, ?)";
        try (Connection conn = getConnection(); PreparedStatement stmt = conn.prepareStatement(sql)) {
            stmt.setString(1, actionType != null ? actionType : "SYSTEM_EVENT");
            stmt.setString(2, actorRole != null ? actorRole : "ADMIN");
            stmt.setString(3, actorName != null ? actorName : "Operations Admin");
            stmt.setString(4, entityId != null ? entityId : "");
            stmt.setString(5, description != null ? description : "");
            stmt.executeUpdate();
        } catch (Exception ex) {
            System.err.printf("[Audit Log Error] Could not write audit trail: %s%n", ex.getMessage());
        }
    }

    /**
     * Returns the latest audit log records from MySQL as a JSON string.
     */
    public static String getAuditLogsJson(int limit) {
        String sql = "SELECT id, action_type, actor_role, actor_name, entity_id, description, ip_address, created_at FROM audit_logs ORDER BY id DESC LIMIT ?";
        List<String> list = new ArrayList<>();
        try (Connection conn = getConnection(); PreparedStatement stmt = conn.prepareStatement(sql)) {
            stmt.setInt(1, Math.min(Math.max(limit, 1), 100));
            try (ResultSet rs = stmt.executeQuery()) {
                while (rs.next()) {
                    list.add(String.format(
                        "{\"id\":%d,\"actionType\":%s,\"actorRole\":%s,\"actorName\":%s,\"entityId\":%s,\"description\":%s,\"ipAddress\":%s,\"createdAt\":%s}",
                        rs.getInt("id"),
                        quote(rs.getString("action_type")),
                        quote(rs.getString("actor_role")),
                        quote(rs.getString("actor_name")),
                        quote(rs.getString("entity_id")),
                        quote(rs.getString("description")),
                        quote(rs.getString("ip_address")),
                        quote(rs.getString("created_at"))
                    ));
                }
            }
        } catch (Exception ex) {
            System.err.printf("[Audit Read Error] %s%n", ex.getMessage());
        }
        return "[" + String.join(",", list) + "]";
    }

    /**
     * Generates a comprehensive system health and diagnostic payload.
     */
    public static String getHealthJson() {
        Runtime rt = Runtime.getRuntime();
        long totalMem = rt.totalMemory() / (1024 * 1024);
        long freeMem = rt.freeMemory() / (1024 * 1024);
        long usedMem = totalMem - freeMem;
        long uptimeSeconds = (System.currentTimeMillis() - SERVER_START_TIME) / 1000;

        int employeeCount = 0;
        int reportCount = 0;
        int auditCount = 0;
        boolean dbHealthy = false;

        try (Connection conn = getConnection(); Statement stmt = conn.createStatement()) {
            try (ResultSet rs = stmt.executeQuery("SELECT COUNT(*) FROM employees")) {
                if (rs.next()) employeeCount = rs.getInt(1);
            }
            try (ResultSet rs = stmt.executeQuery("SELECT COUNT(*) FROM payroll_reports")) {
                if (rs.next()) reportCount = rs.getInt(1);
            }
            try (ResultSet rs = stmt.executeQuery("SELECT COUNT(*) FROM audit_logs")) {
                if (rs.next()) auditCount = rs.getInt(1);
            }
            dbHealthy = true;
        } catch (Exception ex) {
            dbHealthy = false;
        }

        return String.format(
            "{\"status\":\"UP\",\"dbHealthy\":%b,\"database\":{\"host\":%s,\"port\":%s,\"name\":%s,\"user\":%s}," +
            "\"pool\":{\"available\":%d,\"borrowed\":%d,\"max\":%d,\"totalCreated\":%d}," +
            "\"jvm\":{\"usedMemoryMb\":%d,\"totalMemoryMb\":%d,\"availableProcessors\":%d,\"uptimeSeconds\":%d}," +
            "\"counts\":{\"employees\":%d,\"reports\":%d,\"auditLogs\":%d}}",
            dbHealthy,
            quote(host), quote(port), quote(dbName), quote(user),
            pool.size(), activeBorrowedConnections.get(), MAX_POOL_SIZE, totalConnectionsCreated.get(),
            usedMem, totalMem, rt.availableProcessors(), uptimeSeconds,
            employeeCount, reportCount, auditCount
        );
    }

    private static String quote(String val) {
        if (val == null) return "null";
        return "\"" + val.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n").replace("\r", "\\r") + "\"";
    }

    private static void loadDotEnv() {
        File file = new File(".env");
        if (file.exists()) {
            try (var lines = Files.lines(file.toPath())) {
                lines.forEach(line -> {
                    String trimmed = line.trim();
                    if (!trimmed.isEmpty() && !trimmed.startsWith("#") && trimmed.contains("=")) {
                        String[] parts = trimmed.split("=", 2);
                        String k = parts[0].trim();
                        String v = parts[1].trim();
                        if (System.getProperty(k) == null) {
                            System.setProperty(k, v);
                        }
                    }
                });
            } catch (Exception ignored) {}
        }
    }

    public static String getConfig(String key, String def) {
        String val = System.getenv(key);
        if (val == null || val.isBlank()) {
            val = System.getProperty(key);
        }
        return (val != null && !val.isBlank()) ? val : def;
    }
}
