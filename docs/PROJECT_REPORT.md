# Wallet Payroll — Project Report

## Abstract

Wallet Payroll is a Java and MySQL-backed employee payroll dashboard with an HTML, CSS, and JavaScript frontend. It stores employee compensation inputs, calculates gross salary from hours worked and hourly rate, and produces persistent payroll snapshots.

## Technology

- Java 17 `HttpServer` for the primary HTTP API and static asset delivery.
- MySQL with JDBC for employee records, payroll reports, report rows, and audit events.
- HTML, CSS, and vanilla JavaScript for the responsive dashboard.
- Chart.js for interactive visual summaries.
- Maven for building an executable jar.
- Docker Compose for a local MySQL development service.

## Design

The browser calls the same-origin Java API. The Java service validates employee inputs, uses prepared SQL statements, and calculates salary using `BigDecimal`. Report generation persists a report header and item rows. The browser handles presentation, filtering, charts, printing, and CSV export.

## Implemented capabilities

- Employee create, read, update, and delete operations.
- Gross-pay calculation and payroll summary.
- Saved payroll report generation and history.
- Audit and health views.
- Responsive dashboard with search, sorting, department filters, pagination, charts, and export controls.
- Local setup configuration and packaged database driver.
- Single-admin authentication with password hashing, expiring HttpOnly sessions, CSRF protection, and login throttling.

## Validation status

The repository contains no automated test suite at this time. The diagnostic endpoint currently performs a limited set of database probes and is not a substitute for automated tests or a security review. A full build and database-backed end-to-end verification should be completed in an environment with Java 17, Maven, Docker, and MySQL available.

## Limitations and future work

The application has one configured administrator rather than per-user accounts or configurable server-side roles. Sessions are in-memory and end on process restart. It has no database migration framework, deployment pipeline, or production observability. It does not implement jurisdiction-specific payroll rules, taxes, benefits, statutory deductions, overtime multipliers, approval controls, or bank disbursement. Currency choices use fixed demonstration rates. The Express server in `server/` is a legacy parallel implementation; the Java service is the supported runtime.

## Conclusion

The project demonstrates the core employee and gross payroll reporting workflow with a polished dashboard and persistent storage. It is suitable as a local portfolio project, not as a production payroll platform.
