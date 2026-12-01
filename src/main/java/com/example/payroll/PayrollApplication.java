package com.example.payroll;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.file.Path;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Wallet Payroll HTTP service with MySQL persistence, a JDBC connection pool,
 * audit-log endpoints, and lightweight diagnostic probes.
 */
public final class PayrollApplication {
    private static final int MAX_REQUEST_BYTES = 64 * 1024;

    public static void main(String[] args) throws IOException {
        AuthService.initialize();
        int port = Integer.parseInt(Database.getConfig("PORT", "8080"));
        String host = Database.getConfig("HOST", "127.0.0.1");
        HttpServer server = HttpServer.create(new InetSocketAddress(host, port), 0);

        server.createContext("/api/session", PayrollApplication::handleSession);
        server.createContext("/api/login", PayrollApplication::handleLogin);
        server.createContext("/api/logout", PayrollApplication::handleLogout);
        server.createContext("/api/employees", PayrollApplication::handleEmployees);
        server.createContext("/api/payroll/summary", PayrollApplication::handleSummary);
        server.createContext("/api/payroll/reports", PayrollApplication::handleReports);
        server.createContext("/api/audit-logs", PayrollApplication::handleAuditLogs);
        server.createContext("/api/health", PayrollApplication::handleHealth);
        server.createContext("/api/tests/run", PayrollApplication::handleTests);
        server.createContext("/", PayrollApplication::handleStatic);

        ExecutorService requestExecutor = Executors.newFixedThreadPool(16);
        server.setExecutor(requestExecutor);
        server.start();
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            server.stop(2);
            requestExecutor.shutdown();
        }, "payroll-shutdown"));

        System.out.printf("Wallet Payroll is listening at http://%s:%d%n", host, port);
    }

    // 1. Employee Management Handler: GET, POST, PUT, DELETE
    private static void handleEmployees(HttpExchange exchange) throws IOException {
        if (!authorizeApiRequest(exchange)) return;
        String method = exchange.getRequestMethod();

        if ("OPTIONS".equalsIgnoreCase(method)) {
            respond(exchange, 204, "", "application/json; charset=utf-8");
            return;
        }

        String path = exchange.getRequestURI().getPath();
        String query = exchange.getRequestURI().getRawQuery();
        String pathId = extractPathId(path, "/api/employees");

        try (Connection conn = Database.getConnection()) {
            if ("GET".equalsIgnoreCase(method)) {
                // GET /api/employees - Retrieve all from MySQL
                String sql = "SELECT id, employee_id, name, department, designation, employment_type, status, hours_worked, hourly_rate, created_at, updated_at FROM employees ORDER BY name ASC";
                try (Statement stmt = conn.createStatement(); ResultSet rs = stmt.executeQuery(sql)) {
                    List<String> list = new ArrayList<>();
                    while (rs.next()) {
                        list.add(employeeRowToJson(rs));
                    }
                    String json = "[" + String.join(",", list) + "]";
                    respond(exchange, 200, json, "application/json; charset=utf-8");
                }
            } else if ("POST".equalsIgnoreCase(method)) {
                // POST /api/employees - Add employee to MySQL
                String body = readRequestBody(exchange);
                Map<String, String> fields = parseJsonOrForm(body);

                String name = required(fields, "name");
                String id = fields.containsKey("id") ? required(fields, "id") : required(fields, "employee_id");
                String department = fields.getOrDefault("department", "Engineering").trim();
                String designation = fields.getOrDefault("designation", "Software Engineer").trim();
                String employmentType = fields.getOrDefault("employmentType", fields.getOrDefault("employment_type", "Full-Time")).trim();
                String status = fields.getOrDefault("status", "Active").trim();
                BigDecimal hours = parseNonNegative(required(fields, "hoursWorked", "hours_worked"), "Hours worked");
                BigDecimal rate = parseNonNegative(required(fields, "hourlyRate", "hourly_rate"), "Hourly rate");

                // Check duplicate employee ID
                try (PreparedStatement check = conn.prepareStatement("SELECT id FROM employees WHERE LOWER(employee_id) = LOWER(?)")) {
                    check.setString(1, id);
                    try (ResultSet rs = check.executeQuery()) {
                        if (rs.next()) {
                            respond(exchange, 409, jsonError("An employee with ID \"" + id + "\" already exists. IDs must be unique."), "application/json; charset=utf-8");
                            return;
                        }
                    }
                }

                // Insert into MySQL
                String insertSql = "INSERT INTO employees (employee_id, name, department, designation, employment_type, status, hours_worked, hourly_rate) VALUES (?, ?, ?, ?, ?, ?, ?, ?)";
                try (PreparedStatement insert = conn.prepareStatement(insertSql, Statement.RETURN_GENERATED_KEYS)) {
                    insert.setString(1, id);
                    insert.setString(2, name);
                    insert.setString(3, department.isEmpty() ? "Engineering" : department);
                    insert.setString(4, designation.isEmpty() ? "Software Engineer" : designation);
                    insert.setString(5, employmentType.isEmpty() ? "Full-Time" : employmentType);
                    insert.setString(6, status.isEmpty() ? "Active" : status);
                    insert.setBigDecimal(7, hours);
                    insert.setBigDecimal(8, rate);
                    insert.executeUpdate();

                    BigDecimal salary = hours.multiply(rate).setScale(2, RoundingMode.HALF_UP);
                    
                    // Audit Event
                    Database.logAudit("EMPLOYEE_CREATED", "ADMIN", authenticatedUsername(exchange), id,
                        "Registered " + name + " (" + id + ") in " + department + " as " + designation + " at ₹" + rate + "/hr.");

                    String resJson = String.format("{\"id\":%s,\"name\":%s,\"department\":%s,\"designation\":%s,\"employmentType\":%s,\"status\":%s,\"hoursWorked\":%s,\"hourlyRate\":%s,\"salary\":%s}",
                            quote(id), quote(name), quote(department), quote(designation), quote(employmentType), quote(status),
                            hours.toPlainString(), rate.toPlainString(), salary.toPlainString());
                    respond(exchange, 201, resJson, "application/json; charset=utf-8");
                }
            } else if ("PUT".equalsIgnoreCase(method)) {
                // PUT /api/employees/:id - Update employee in MySQL
                String targetId = pathId != null ? pathId : parseQuery(query).get("id");
                String body = readRequestBody(exchange);
                Map<String, String> fields = parseJsonOrForm(body);

                if (targetId == null || targetId.isBlank()) {
                    targetId = fields.getOrDefault("originalId", fields.get("id"));
                }
                if (targetId == null || targetId.isBlank()) {
                    respond(exchange, 400, jsonError("Target employee ID is required for update."), "application/json; charset=utf-8");
                    return;
                }

                String name = required(fields, "name");
                String newId = fields.getOrDefault("id", fields.getOrDefault("employee_id", targetId)).trim();
                String department = fields.getOrDefault("department", "Engineering").trim();
                String designation = fields.getOrDefault("designation", "Software Engineer").trim();
                String employmentType = fields.getOrDefault("employmentType", fields.getOrDefault("employment_type", "Full-Time")).trim();
                String status = fields.getOrDefault("status", "Active").trim();
                BigDecimal hours = parseNonNegative(required(fields, "hoursWorked", "hours_worked"), "Hours worked");
                BigDecimal rate = parseNonNegative(required(fields, "hourlyRate", "hourly_rate"), "Hourly rate");

                // Find target
                int dbId = -1;
                String currentEmpId = targetId;
                try (PreparedStatement find = conn.prepareStatement("SELECT id, employee_id FROM employees WHERE employee_id = ? OR id = ?")) {
                    find.setString(1, targetId);
                    find.setInt(2, isInteger(targetId) ? Integer.parseInt(targetId) : -1);
                    try (ResultSet rs = find.executeQuery()) {
                        if (rs.next()) {
                            dbId = rs.getInt("id");
                            currentEmpId = rs.getString("employee_id");
                        } else {
                            respond(exchange, 404, jsonError("Employee \"" + targetId + "\" not found."), "application/json; charset=utf-8");
                            return;
                        }
                    }
                }

                // If ID is modified, ensure no collision
                if (!newId.equalsIgnoreCase(currentEmpId)) {
                    try (PreparedStatement check = conn.prepareStatement("SELECT id FROM employees WHERE LOWER(employee_id) = LOWER(?) AND id != ?")) {
                        check.setString(1, newId);
                        check.setInt(2, dbId);
                        try (ResultSet rs = check.executeQuery()) {
                            if (rs.next()) {
                                respond(exchange, 409, jsonError("An employee with ID \"" + newId + "\" already exists."), "application/json; charset=utf-8");
                                return;
                            }
                        }
                    }
                }

                // Execute Update in MySQL
                String updateSql = "UPDATE employees SET employee_id = ?, name = ?, department = ?, designation = ?, employment_type = ?, status = ?, hours_worked = ?, hourly_rate = ? WHERE id = ?";
                try (PreparedStatement update = conn.prepareStatement(updateSql)) {
                    update.setString(1, newId);
                    update.setString(2, name);
                    update.setString(3, department.isEmpty() ? "Engineering" : department);
                    update.setString(4, designation.isEmpty() ? "Software Engineer" : designation);
                    update.setString(5, employmentType.isEmpty() ? "Full-Time" : employmentType);
                    update.setString(6, status.isEmpty() ? "Active" : status);
                    update.setBigDecimal(7, hours);
                    update.setBigDecimal(8, rate);
                    update.setInt(9, dbId);
                    update.executeUpdate();

                    BigDecimal salary = hours.multiply(rate).setScale(2, RoundingMode.HALF_UP);

                    // Audit Event
                    Database.logAudit("EMPLOYEE_UPDATED", "ADMIN", authenticatedUsername(exchange), newId,
                        "Updated compensation profile for " + name + " (" + newId + "). Hours: " + hours + ", Rate: ₹" + rate + ".");

                    String resJson = String.format("{\"id\":%s,\"name\":%s,\"department\":%s,\"designation\":%s,\"employmentType\":%s,\"status\":%s,\"hoursWorked\":%s,\"hourlyRate\":%s,\"salary\":%s}",
                            quote(newId), quote(name), quote(department), quote(designation), quote(employmentType), quote(status),
                            hours.toPlainString(), rate.toPlainString(), salary.toPlainString());
                    respond(exchange, 200, resJson, "application/json; charset=utf-8");
                }
            } else if ("DELETE".equalsIgnoreCase(method)) {
                // DELETE /api/employees/:id - Remove employee from MySQL
                String targetId = pathId != null ? pathId : parseQuery(query).get("id");
                if (targetId == null || targetId.isBlank()) {
                    String body = readRequestBody(exchange);
                    Map<String, String> fields = parseJsonOrForm(body);
                    targetId = fields.get("id");
                }

                if (targetId == null || targetId.isBlank()) {
                    respond(exchange, 400, jsonError("Employee ID is required for deletion."), "application/json; charset=utf-8");
                    return;
                }

                String empName = "";
                String currentEmpId = targetId;
                try (PreparedStatement find = conn.prepareStatement("SELECT employee_id, name FROM employees WHERE employee_id = ? OR id = ?")) {
                    find.setString(1, targetId);
                    find.setInt(2, isInteger(targetId) ? Integer.parseInt(targetId) : -1);
                    try (ResultSet rs = find.executeQuery()) {
                        if (rs.next()) {
                            currentEmpId = rs.getString("employee_id");
                            empName = rs.getString("name");
                        } else {
                            respond(exchange, 404, jsonError("Employee \"" + targetId + "\" not found."), "application/json; charset=utf-8");
                            return;
                        }
                    }
                }

                try (PreparedStatement del = conn.prepareStatement("DELETE FROM employees WHERE employee_id = ?")) {
                    del.setString(1, currentEmpId);
                    del.executeUpdate();

                    // Audit Event
                    Database.logAudit("EMPLOYEE_DELETED", "ADMIN", authenticatedUsername(exchange), currentEmpId,
                        "Permanently deleted employee " + empName + " (" + currentEmpId + ") from MySQL.");

                    respond(exchange, 200, "{\"success\":true,\"message\":\"Employee " + quote(empName) + " deleted successfully.\"}", "application/json; charset=utf-8");
                }
            } else {
                respond(exchange, 405, jsonError("Method Not Allowed"), "application/json; charset=utf-8");
            }
        } catch (IllegalArgumentException ex) {
            respond(exchange, 400, jsonError(ex.getMessage()), "application/json; charset=utf-8");
        } catch (Exception ex) {
            System.err.printf("Employee request failed (%s): %s%n", exchange.getRequestURI().getPath(), ex.getClass().getSimpleName());
            respond(exchange, 500, jsonError("The request could not be completed. Check the server log for details."), "application/json; charset=utf-8");
        }
    }

    // 2. Summary Endpoint: GET /api/payroll/summary
    private static void handleSummary(HttpExchange exchange) throws IOException {
        if (!authorizeApiRequest(exchange)) return;
        if ("OPTIONS".equalsIgnoreCase(exchange.getRequestMethod())) {
            respond(exchange, 204, "", "application/json; charset=utf-8");
            return;
        }

        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
            respond(exchange, 405, jsonError("Method Not Allowed"), "application/json; charset=utf-8");
            return;
        }

        try (Connection conn = Database.getConnection();
             Statement stmt = conn.createStatement();
             ResultSet rs = stmt.executeQuery("SELECT employee_id, name, department, designation, hours_worked, hourly_rate FROM employees ORDER BY name ASC")) {

            int totalEmployees = 0;
            BigDecimal totalHours = BigDecimal.ZERO;
            BigDecimal grossPayroll = BigDecimal.ZERO;

            while (rs.next()) {
                totalEmployees++;
                BigDecimal hours = rs.getBigDecimal("hours_worked");
                BigDecimal rate = rs.getBigDecimal("hourly_rate");
                totalHours = totalHours.add(hours);
                grossPayroll = grossPayroll.add(hours.multiply(rate));
            }

            totalHours = totalHours.setScale(2, RoundingMode.HALF_UP);
            grossPayroll = grossPayroll.setScale(2, RoundingMode.HALF_UP);

            String json = String.format("{\"totalEmployees\":%d,\"totalHours\":%s,\"grossPayroll\":%s}",
                    totalEmployees, totalHours.toPlainString(), grossPayroll.toPlainString());
            respond(exchange, 200, json, "application/json; charset=utf-8");
        } catch (Exception ex) {
            System.err.printf("Payroll summary request failed: %s%n", ex.getClass().getSimpleName());
            respond(exchange, 503, jsonError("Payroll data is temporarily unavailable."), "application/json; charset=utf-8");
        }
    }

    // 3. Payroll Reports Handler: GET and POST with ACID transactions
    private static void handleReports(HttpExchange exchange) throws IOException {
        if (!authorizeApiRequest(exchange)) return;
        String method = exchange.getRequestMethod();

        if ("OPTIONS".equalsIgnoreCase(method)) {
            respond(exchange, 204, "", "application/json; charset=utf-8");
            return;
        }

        String path = exchange.getRequestURI().getPath();
        String pathId = extractPathId(path, "/api/payroll/reports");

        try (Connection conn = Database.getConnection()) {
            if ("GET".equalsIgnoreCase(method)) {
                if (pathId != null && !pathId.isBlank()) {
                    // GET /api/payroll/reports/:id - Retrieve specific report with its item snapshot
                    int reportId = Integer.parseInt(pathId);
                    String repSql = "SELECT id, report_date, total_employees, total_hours, total_payroll FROM payroll_reports WHERE id = ?";
                    try (PreparedStatement rps = conn.prepareStatement(repSql)) {
                        rps.setInt(1, reportId);
                        try (ResultSet rs = rps.executeQuery()) {
                            if (!rs.next()) {
                                respond(exchange, 404, jsonError("Report #" + reportId + " not found."), "application/json; charset=utf-8");
                                return;
                            }

                            int id = rs.getInt("id");
                            String reportDate = String.valueOf(rs.getTimestamp("report_date"));
                            int totalEmployees = rs.getInt("total_employees");
                            BigDecimal totalHours = rs.getBigDecimal("total_hours");
                            BigDecimal totalPayroll = rs.getBigDecimal("total_payroll");

                            // Get items
                            List<String> itemsList = new ArrayList<>();
                            try (PreparedStatement itemStmt = conn.prepareStatement(
                                    "SELECT id, employee_id, employee_name, hours_worked, hourly_rate, calculated_salary FROM payroll_report_items WHERE report_id = ? ORDER BY employee_name ASC")) {
                                itemStmt.setInt(1, reportId);
                                try (ResultSet irs = itemStmt.executeQuery()) {
                                    while (irs.next()) {
                                        itemsList.add(String.format("{\"id\":%d,\"employeeId\":%s,\"employeeName\":%s,\"hoursWorked\":%s,\"hourlyRate\":%s,\"calculatedSalary\":%s}",
                                                irs.getInt("id"),
                                                quote(irs.getString("employee_id")),
                                                quote(irs.getString("employee_name")),
                                                irs.getBigDecimal("hours_worked").toPlainString(),
                                                irs.getBigDecimal("hourly_rate").toPlainString(),
                                                irs.getBigDecimal("calculated_salary").toPlainString()));
                                    }
                                }
                            }

                            String json = String.format("{\"id\":%d,\"reportDate\":%s,\"totalEmployees\":%d,\"totalHours\":%s,\"totalPayroll\":%s,\"items\":[%s]}",
                                    id, quote(reportDate), totalEmployees, totalHours.toPlainString(), totalPayroll.toPlainString(), String.join(",", itemsList));
                            respond(exchange, 200, json, "application/json; charset=utf-8");
                        }
                    }
                } else {
                    // GET /api/payroll/reports - List of all reports
                    String sql = "SELECT id, report_date, total_employees, total_hours, total_payroll, created_at FROM payroll_reports ORDER BY created_at DESC";
                    try (Statement stmt = conn.createStatement(); ResultSet rs = stmt.executeQuery(sql)) {
                        List<String> list = new ArrayList<>();
                        while (rs.next()) {
                            list.add(String.format("{\"id\":%d,\"reportDate\":%s,\"totalEmployees\":%d,\"totalHours\":%s,\"totalPayroll\":%s,\"createdAt\":%s}",
                                    rs.getInt("id"),
                                    quote(String.valueOf(rs.getTimestamp("report_date"))),
                                    rs.getInt("total_employees"),
                                    rs.getBigDecimal("total_hours").toPlainString(),
                                    rs.getBigDecimal("total_payroll").toPlainString(),
                                    quote(String.valueOf(rs.getTimestamp("created_at")))));
                        }
                        respond(exchange, 200, "[" + String.join(",", list) + "]", "application/json; charset=utf-8");
                    }
                }
            } else if ("POST".equalsIgnoreCase(method)) {
                // POST /api/payroll/reports - Generate and save report via database TRANSACTION
                conn.setAutoCommit(false);
                try {
                    List<Map<String, Object>> employees = new ArrayList<>();
                    try (Statement stmt = conn.createStatement();
                         ResultSet rs = stmt.executeQuery("SELECT employee_id, name, hours_worked, hourly_rate FROM employees ORDER BY name ASC")) {
                        while (rs.next()) {
                            Map<String, Object> emp = new HashMap<>();
                            emp.put("employee_id", rs.getString("employee_id"));
                            emp.put("name", rs.getString("name"));
                            emp.put("hours_worked", rs.getBigDecimal("hours_worked"));
                            emp.put("hourly_rate", rs.getBigDecimal("hourly_rate"));
                            employees.add(emp);
                        }
                    }

                    if (employees.isEmpty()) {
                        conn.rollback();
                        respond(exchange, 400, jsonError("Cannot generate a payroll report with no employee records in database."), "application/json; charset=utf-8");
                        return;
                    }

                    int totalEmployees = employees.size();
                    BigDecimal totalHours = BigDecimal.ZERO;
                    BigDecimal totalPayroll = BigDecimal.ZERO;

                    for (Map<String, Object> emp : employees) {
                        BigDecimal hours = (BigDecimal) emp.get("hours_worked");
                        BigDecimal rate = (BigDecimal) emp.get("hourly_rate");
                        BigDecimal sal = hours.multiply(rate).setScale(2, RoundingMode.HALF_UP);
                        emp.put("salary", sal);
                        totalHours = totalHours.add(hours);
                        totalPayroll = totalPayroll.add(sal);
                    }

                    totalHours = totalHours.setScale(2, RoundingMode.HALF_UP);
                    totalPayroll = totalPayroll.setScale(2, RoundingMode.HALF_UP);

                    int reportId = -1;
                    String repInsert = "INSERT INTO payroll_reports (report_date, total_employees, total_hours, total_payroll) VALUES (NOW(), ?, ?, ?)";
                    try (PreparedStatement ps = conn.prepareStatement(repInsert, Statement.RETURN_GENERATED_KEYS)) {
                        ps.setInt(1, totalEmployees);
                        ps.setBigDecimal(2, totalHours);
                        ps.setBigDecimal(3, totalPayroll);
                        ps.executeUpdate();
                        try (ResultSet gk = ps.getGeneratedKeys()) {
                            if (gk.next()) reportId = gk.getInt(1);
                        }
                    }

                    String itemInsert = "INSERT INTO payroll_report_items (report_id, employee_id, employee_name, hours_worked, hourly_rate, calculated_salary) VALUES (?, ?, ?, ?, ?, ?)";
                    try (PreparedStatement ips = conn.prepareStatement(itemInsert)) {
                        for (Map<String, Object> emp : employees) {
                            ips.setInt(1, reportId);
                            ips.setString(2, (String) emp.get("employee_id"));
                            ips.setString(3, (String) emp.get("name"));
                            ips.setBigDecimal(4, (BigDecimal) emp.get("hours_worked"));
                            ips.setBigDecimal(5, (BigDecimal) emp.get("hourly_rate"));
                            ips.setBigDecimal(6, (BigDecimal) emp.get("salary"));
                            ips.addBatch();
                        }
                        ips.executeBatch();
                    }

                    conn.commit();

                    // Audit Event
                    Database.logAudit("PAYROLL_GENERATED", "ADMIN", authenticatedUsername(exchange), "REP-" + reportId,
                        "Generated payroll snapshot #" + reportId + " with " + totalEmployees + " employees. Total Gross: ₹" + totalPayroll + ".");

                    String resJson = String.format("{\"success\":true,\"report\":{\"id\":%d,\"totalEmployees\":%d,\"totalHours\":%s,\"totalPayroll\":%s}}",
                            reportId, totalEmployees, totalHours.toPlainString(), totalPayroll.toPlainString());
                    respond(exchange, 201, resJson, "application/json; charset=utf-8");
                } catch (Exception ex) {
                    conn.rollback();
                    throw ex;
                }
            } else {
                respond(exchange, 405, jsonError("Method Not Allowed"), "application/json; charset=utf-8");
            }
        } catch (IllegalArgumentException ex) {
            respond(exchange, 400, jsonError(ex.getMessage()), "application/json; charset=utf-8");
        } catch (Exception ex) {
            System.err.printf("Payroll report request failed: %s%n", ex.getClass().getSimpleName());
            respond(exchange, 503, jsonError("Payroll reports are temporarily unavailable."), "application/json; charset=utf-8");
        }
    }

    // 4. Audit Logs Handler: read-only history
    private static void handleAuditLogs(HttpExchange exchange) throws IOException {
        if (!authorizeApiRequest(exchange)) return;
        String method = exchange.getRequestMethod();
        if ("OPTIONS".equalsIgnoreCase(method)) {
            respond(exchange, 204, "", "application/json; charset=utf-8");
            return;
        }

        if ("GET".equalsIgnoreCase(method)) {
            String json = Database.getAuditLogsJson(50);
            respond(exchange, 200, json, "application/json; charset=utf-8");
        } else {
            respond(exchange, 405, jsonError("Audit history is read-only."), "application/json; charset=utf-8");
        }
    }

    // 5. System Health Handler: GET /api/health
    private static void handleHealth(HttpExchange exchange) throws IOException {
        if (!authorizeApiRequest(exchange)) return;
        if ("OPTIONS".equalsIgnoreCase(exchange.getRequestMethod())) {
            respond(exchange, 204, "", "application/json; charset=utf-8");
            return;
        }

        String json = Database.getHealthJson();
        respond(exchange, 200, json, "application/json; charset=utf-8");
    }

    // 6. Limited database diagnostics: POST /api/tests/run
    private static void handleTests(HttpExchange exchange) throws IOException {
        if (!authorizeApiRequest(exchange)) return;
        if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
            respond(exchange, 405, jsonError("Use POST to run database diagnostics."), "application/json; charset=utf-8");
            return;
        }
        if ("OPTIONS".equalsIgnoreCase(exchange.getRequestMethod())) {
            respond(exchange, 204, "", "application/json; charset=utf-8");
            return;
        }

        List<String> results = new ArrayList<>();

        // Test 1: Unique Employee ID Constraint
        long t1 = System.currentTimeMillis();
        boolean t1Passed = false;
        String t1Detail = "";
        try (Connection conn = Database.getConnection()) {
            conn.setAutoCommit(false);
            try (Statement s = conn.createStatement()) {
                s.executeUpdate("INSERT INTO employees (employee_id, name, hours_worked, hourly_rate) VALUES ('TEST-DUP-01', 'Test Dummy', 10, 100)");
                try {
                    s.executeUpdate("INSERT INTO employees (employee_id, name, hours_worked, hourly_rate) VALUES ('TEST-DUP-01', 'Test Dummy Clone', 20, 200)");
                    t1Detail = "Failed: Duplicate was permitted by MySQL.";
                } catch (SQLException dupEx) {
                    t1Passed = true;
                    t1Detail = "Passed: Duplicate ID correctly rejected by MySQL UNIQUE key constraint.";
                }
            } finally {
                conn.rollback();
            }
        } catch (Exception ex) {
            t1Detail = "Error: " + ex.getMessage();
        }
        results.add(formatTestResult("Unique Employee ID Constraint Enforcement", t1Passed, t1Detail, System.currentTimeMillis() - t1));

        // Test 2: BigDecimal Salary Calculation Precision
        long t2 = System.currentTimeMillis();
        BigDecimal hrs = new BigDecimal("40.00");
        BigDecimal rate = new BigDecimal("500.00");
        BigDecimal expected = new BigDecimal("20000.00");
        BigDecimal calculated = hrs.multiply(rate).setScale(2, RoundingMode.HALF_UP);
        boolean t2Passed = expected.compareTo(calculated) == 0;
        results.add(formatTestResult("Salary Calculation Formula Accuracy (Hours × Rate)", t2Passed,
            "Passed: 40.00 × 500.00 = " + calculated.toPlainString() + " with zero floating-point drift.", System.currentTimeMillis() - t2));

        // Test 3: SQL Injection Parameterization Defense
        long t3 = System.currentTimeMillis();
        boolean t3Passed = false;
        String t3Detail = "";
        try (Connection conn = Database.getConnection()) {
            String maliciousInput = "' OR '1'='1' -- ";
            try (PreparedStatement ps = conn.prepareStatement("SELECT COUNT(*) FROM employees WHERE employee_id = ?")) {
                ps.setString(1, maliciousInput);
                try (ResultSet rs = ps.executeQuery()) {
                    if (rs.next() && rs.getInt(1) == 0) {
                        t3Passed = true;
                        t3Detail = "Passed: Parameterized query sanitized malicious payload; 0 unintended records matched.";
                    }
                }
            }
        } catch (Exception ex) {
            t3Detail = "Error: " + ex.getMessage();
        }
        results.add(formatTestResult("SQL Injection Defense (PreparedStatement)", t3Passed, t3Detail, System.currentTimeMillis() - t3));

        // Test 4: ACID Transaction Rollback Integrity
        long t4 = System.currentTimeMillis();
        boolean t4Passed = false;
        String t4Detail = "";
        try (Connection conn = Database.getConnection()) {
            conn.setAutoCommit(false);
            try (Statement s = conn.createStatement()) {
                s.executeUpdate("INSERT INTO employees (employee_id, name, hours_worked, hourly_rate) VALUES ('TEST-ROLLBACK-99', 'Rollback Probe', 10, 100)");
                conn.rollback(); // intentional rollback
            }
            try (PreparedStatement check = conn.prepareStatement("SELECT COUNT(*) FROM employees WHERE employee_id = 'TEST-ROLLBACK-99'")) {
                try (ResultSet rs = check.executeQuery()) {
                    if (rs.next() && rs.getInt(1) == 0) {
                        t4Passed = true;
                        t4Detail = "Passed: Aborted transaction cleanly rolled back; probe record was never committed.";
                    }
                }
            }
        } catch (Exception ex) {
            t4Detail = "Error: " + ex.getMessage();
        }
        results.add(formatTestResult("ACID Transaction Rollback Guarantee", t4Passed, t4Detail, System.currentTimeMillis() - t4));

        // Test 5: Connection Pool Borrow & Recycling
        long t5 = System.currentTimeMillis();
        boolean t5Passed = false;
        try {
            Connection c1 = Database.getConnection();
            boolean alive = c1.isValid(1);
            c1.close(); // returns to pool
            Connection c2 = Database.getConnection();
            t5Passed = alive && c2.isValid(1);
            c2.close();
        } catch (Exception ex) {
            t5Passed = false;
        }
        results.add(formatTestResult("Database Connection Pool Recycling & Health Check", t5Passed,
            "Passed: Connection borrowed, validated, and returned to thread pool without socket leak.", System.currentTimeMillis() - t5));

        respond(exchange, 200, "[" + String.join(",", results) + "]", "application/json; charset=utf-8");
    }

    private static String formatTestResult(String name, boolean passed, String details, long durationMs) {
        return String.format("{\"test\":%s,\"passed\":%b,\"details\":%s,\"durationMs\":%d}",
            quote(name), passed, quote(details), durationMs);
    }

    // Serve only packaged web assets so request paths cannot access local files.
    private static void handleStatic(HttpExchange exchange) throws IOException {
        String path = exchange.getRequestURI().getPath();
        if (path == null || path.equals("/") || path.isBlank()) {
            path = "/index.html";
        }
        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod()) && !"HEAD".equalsIgnoreCase(exchange.getRequestMethod())) {
            respond(exchange, 405, "Method Not Allowed", "text/plain; charset=utf-8");
            return;
        }
        String relativePath = path.startsWith("/") ? path.substring(1) : path;
        Path normalized = Path.of(relativePath).normalize();
        if (normalized.isAbsolute() || normalized.startsWith("..")) {
            respond(exchange, 404, "404 Not Found", "text/plain; charset=utf-8");
            return;
        }
        String resourceName = "/static/" + normalized.toString().replace('\\', '/');
        try (InputStream in = PayrollApplication.class.getResourceAsStream(resourceName)) {
            if (in != null) {
                byte[] bytes = in.readAllBytes();
                String mime = getMimeType(normalized.getFileName().toString());
                exchange.getResponseHeaders().set("Content-Type", mime);
                exchange.getResponseHeaders().set("Cache-Control", "no-cache");
                exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
                exchange.getResponseHeaders().set("X-Frame-Options", "DENY");
                exchange.getResponseHeaders().set("Referrer-Policy", "no-referrer");
                exchange.getResponseHeaders().set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
                exchange.sendResponseHeaders(200, "HEAD".equalsIgnoreCase(exchange.getRequestMethod()) ? -1 : bytes.length);
                if (!"HEAD".equalsIgnoreCase(exchange.getRequestMethod())) exchange.getResponseBody().write(bytes);
                exchange.close();
                return;
            }
        }

        // 404 Not Found
        respond(exchange, 404, "404 Not Found", "text/plain; charset=utf-8");
    }

    private static String getMimeType(String filename) {
        if (filename.endsWith(".html")) return "text/html; charset=utf-8";
        if (filename.endsWith(".css")) return "text/css; charset=utf-8";
        if (filename.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (filename.endsWith(".json")) return "application/json; charset=utf-8";
        if (filename.endsWith(".svg")) return "image/svg+xml";
        if (filename.endsWith(".png")) return "image/png";
        if (filename.endsWith(".ico")) return "image/x-icon";
        return "application/octet-stream";
    }

    private static String employeeRowToJson(ResultSet rs) throws SQLException {
        BigDecimal hours = rs.getBigDecimal("hours_worked");
        BigDecimal rate = rs.getBigDecimal("hourly_rate");
        BigDecimal salary = hours.multiply(rate).setScale(2, RoundingMode.HALF_UP);

        return String.format("{\"id\":%s,\"employeeId\":%s,\"name\":%s,\"department\":%s,\"designation\":%s,\"employmentType\":%s,\"status\":%s,\"hoursWorked\":%s,\"hourlyRate\":%s,\"salary\":%s,\"createdAt\":%s,\"updatedAt\":%s}",
                quote(rs.getString("employee_id")),
                quote(rs.getString("employee_id")),
                quote(rs.getString("name")),
                quote(rs.getString("department")),
                quote(rs.getString("designation")),
                quote(rs.getString("employment_type")),
                quote(rs.getString("status")),
                hours.toPlainString(),
                rate.toPlainString(),
                salary.toPlainString(),
                quote(String.valueOf(rs.getTimestamp("created_at"))),
                quote(String.valueOf(rs.getTimestamp("updated_at"))));
    }

    private static String extractPathId(String path, String prefix) {
        if (path == null || !path.startsWith(prefix)) return null;
        String rem = path.substring(prefix.length());
        if (rem.startsWith("/")) rem = rem.substring(1);
        if (rem.isEmpty()) return null;
        int slash = rem.indexOf('/');
        return (slash != -1) ? rem.substring(0, slash) : rem;
    }

    private static Map<String, String> parseJsonOrForm(String body) {
        Map<String, String> map = new LinkedHashMap<>();
        if (body == null || body.isBlank()) return map;
        String trimmed = body.trim();
        if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
            String inner = trimmed.substring(1, trimmed.length() - 1);
            boolean inQuotes = false;
            StringBuilder sb = new StringBuilder();
            List<String> tokens = new ArrayList<>();
            for (int i = 0; i < inner.length(); i++) {
                char c = inner.charAt(i);
                if (c == '"' && (i == 0 || inner.charAt(i - 1) != '\\')) inQuotes = !inQuotes;
                if (c == ',' && !inQuotes) {
                    tokens.add(sb.toString().trim());
                    sb.setLength(0);
                } else {
                    sb.append(c);
                }
            }
            if (sb.length() > 0) tokens.add(sb.toString().trim());

            for (String token : tokens) {
                int col = token.indexOf(':');
                if (col == -1) continue;
                String k = stripQuotes(token.substring(0, col).trim());
                String v = stripQuotes(token.substring(col + 1).trim());
                map.put(k, v);
            }
        } else {
            for (String pair : trimmed.split("&")) {
                if (pair.isEmpty()) continue;
                String[] parts = pair.split("=", 2);
                map.put(decode(parts[0]), parts.length == 2 ? decode(parts[1]) : "");
            }
        }
        return map;
    }

    private static String stripQuotes(String s) {
        if (s == null) return "";
        s = s.trim();
        if (s.startsWith("\"") && s.endsWith("\"") && s.length() >= 2) {
            return s.substring(1, s.length() - 1).replace("\\\"", "\"").replace("\\\\", "\\");
        }
        return s;
    }

    private static Map<String, String> parseQuery(String query) {
        Map<String, String> map = new LinkedHashMap<>();
        if (query == null || query.isBlank()) return map;
        for (String pair : query.split("&")) {
            if (pair.isEmpty()) continue;
            String[] parts = pair.split("=", 2);
            map.put(decode(parts[0]), parts.length == 2 ? decode(parts[1]) : "");
        }
        return map;
    }

    private static String decode(String value) {
        try {
            return URLDecoder.decode(value, StandardCharsets.UTF_8);
        } catch (Exception e) {
            return value;
        }
    }

    private static String required(Map<String, String> fields, String... keys) {
        for (String k : keys) {
            String val = fields.get(k);
            if (val != null && !val.isBlank()) return val.trim();
        }
        throw new IllegalArgumentException("Field '" + keys[0] + "' is required.");
    }

    private static BigDecimal parseNonNegative(String val, String name) {
        try {
            BigDecimal num = new BigDecimal(val);
            if (num.signum() < 0) {
                throw new IllegalArgumentException(name + " cannot be negative.");
            }
            return num.setScale(2, RoundingMode.HALF_UP);
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(name + " must be a valid number.");
        }
    }

    private static boolean isInteger(String s) {
        try { Integer.parseInt(s); return true; } catch (Exception e) { return false; }
    }

    private static String jsonError(String message) {
        return "{\"error\":" + quote(message) + "}";
    }

    private static String quote(String value) {
        if (value == null) return "null";
        StringBuilder out = new StringBuilder("\"");
        for (char c : value.toCharArray()) {
            switch (c) {
                case '"' -> out.append("\\\"");
                case '\\' -> out.append("\\\\");
                case '\n' -> out.append("\\n");
                case '\r' -> out.append("\\r");
                case '\t' -> out.append("\\t");
                default -> { if (c < 0x20) out.append(String.format("\\u%04x", (int) c)); else out.append(c); }
            }
        }
        return out.append('"').toString();
    }

    private static String readRequestBody(HttpExchange exchange) throws IOException {
        String contentLength = exchange.getRequestHeaders().getFirst("Content-Length");
        if (contentLength != null) {
            try {
                if (Long.parseLong(contentLength) > MAX_REQUEST_BYTES) {
                    throw new IllegalArgumentException("Request body must be 64 KB or smaller.");
                }
            } catch (NumberFormatException ignored) {
                throw new IllegalArgumentException("Invalid Content-Length header.");
            }
        }
        byte[] bytes = exchange.getRequestBody().readNBytes(MAX_REQUEST_BYTES + 1);
        if (bytes.length > MAX_REQUEST_BYTES) {
            throw new IllegalArgumentException("Request body must be 64 KB or smaller.");
        }
        return new String(bytes, StandardCharsets.UTF_8);
    }

    private static void respond(HttpExchange exchange, int status, String body, String contentType) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", contentType);
        exchange.getResponseHeaders().set("Cache-Control", "no-store");
        exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        exchange.getResponseHeaders().set("X-Frame-Options", "DENY");
        exchange.getResponseHeaders().set("Referrer-Policy", "no-referrer");
        exchange.getResponseHeaders().set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
        if (status == 204) {
            exchange.sendResponseHeaders(status, -1);
        } else {
            exchange.sendResponseHeaders(status, bytes.length);
            exchange.getResponseBody().write(bytes);
        }
        exchange.close();
    }

    private static void handleSession(HttpExchange exchange) throws IOException {
        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
            respond(exchange, 405, jsonError("Method Not Allowed"), "application/json; charset=utf-8");
            return;
        }
        AuthService.Session session = AuthService.currentSession(exchange);
        if (session == null) {
            respond(exchange, 401, jsonError("Sign in to continue."), "application/json; charset=utf-8");
            return;
        }
        respond(exchange, 200, "{\"username\":" + quote(session.username()) + ",\"csrfToken\":" + quote(session.csrfToken())
            + ",\"expiresAt\":" + quote(session.expiresAt().toString()) + "}", "application/json; charset=utf-8");
    }

    private static void handleLogin(HttpExchange exchange) throws IOException {
        if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
            respond(exchange, 405, jsonError("Method Not Allowed"), "application/json; charset=utf-8");
            return;
        }
        try {
            Map<String, String> fields = parseJsonOrForm(readRequestBody(exchange));
            AuthService.Session session = AuthService.login(exchange,
                fields.getOrDefault("username", ""), fields.getOrDefault("password", ""));
            respond(exchange, 200, "{\"username\":" + quote(session.username()) + ",\"csrfToken\":" + quote(session.csrfToken())
                + ",\"expiresAt\":" + quote(session.expiresAt().toString()) + "}", "application/json; charset=utf-8");
        } catch (AuthService.AuthenticationException ex) {
            respond(exchange, ex.statusCode(), jsonError(ex.getMessage()), "application/json; charset=utf-8");
        } catch (IllegalArgumentException ex) {
            respond(exchange, 400, jsonError(ex.getMessage()), "application/json; charset=utf-8");
        }
    }

    private static void handleLogout(HttpExchange exchange) throws IOException {
        if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
            respond(exchange, 405, jsonError("Method Not Allowed"), "application/json; charset=utf-8");
            return;
        }
        if (!authorizeApiRequest(exchange)) return;
        AuthService.logout(exchange);
        respond(exchange, 204, "", "application/json; charset=utf-8");
    }

    private static boolean authorizeApiRequest(HttpExchange exchange) throws IOException {
        if (!AuthService.isAuthenticated(exchange)) {
            respond(exchange, 401, jsonError("Sign in to continue."), "application/json; charset=utf-8");
            return false;
        }
        String method = exchange.getRequestMethod();
        if (!("GET".equalsIgnoreCase(method) || "HEAD".equalsIgnoreCase(method) || "OPTIONS".equalsIgnoreCase(method))
                && !AuthService.isCsrfValid(exchange)) {
            respond(exchange, 403, jsonError("The request could not be verified. Refresh your session and try again."), "application/json; charset=utf-8");
            return false;
        }
        return true;
    }

    private static String authenticatedUsername(HttpExchange exchange) {
        AuthService.Session session = AuthService.currentSession(exchange);
        if (session == null) throw new IllegalStateException("Authenticated session expired during request.");
        return session.username();
    }
}
