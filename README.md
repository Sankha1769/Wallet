# Wallet Payroll

**A Java 17 + MySQL payroll dashboard for employee records and gross-pay reporting.** The interface uses HTML, CSS, and vanilla JavaScript, with Chart.js for visual summaries.

This repository implements the employee salary problem: store an employee's name, ID, hours worked, and hourly rate; calculate gross salary; and prepare a report for employees. It is a portfolio project, not a production payroll or payment system.

## What the user sees

The previews below show the dashboard and payroll report from an administrator's perspective. They are illustrative UI previews built from the current interface design; employee names and figures shown are fictional sample data, not captures of live payroll records.

![Illustrative Wallet Payroll dashboard preview with summary cards, charts, and employee list](docs/images/dashboard-preview.svg)

![Illustrative Wallet Payroll report preview with a gross-pay total and employee breakdown](docs/images/payroll-report-preview.svg)

## System at a glance

![Wallet Payroll system architecture](docs/images/architecture.svg)

The browser and API share one Java origin. The Java service owns validation, session checks, SQL access, salary calculations, and report snapshots. MySQL stores employees, reports, report rows, and audit events.

## How payroll is calculated

![Wallet Payroll request and calculation flow](docs/images/payroll-flow.svg)

For each employee:

```text
gross salary = hours worked × hourly rate
```

The Java backend uses `BigDecimal` and rounds the result to two decimal places using `HALF_UP`. A saved payroll report stores a snapshot of the employees and totals at the time it is generated.

The system reports **gross pay only**. It does not calculate taxes, statutory deductions, benefits, or an overtime premium. The currency selector uses fixed illustrative conversion rates, not live market rates.

## Features

- Create, edit, search, filter, sort, and delete employee records.
- Validate required fields, non-negative hours and rates, and duplicate employee IDs.
- Review payroll totals, charts, and employee-level gross pay.
- Generate and retrieve saved payroll report snapshots.
- Print a payroll preview or export report data as CSV.
- Inspect service health and read server-generated audit history.
- Sign in through a single configured administrator account.

## Security model

- All employee, payroll, audit, health, and diagnostic API routes require a valid session.
- The configured password is hashed with PBKDF2 before comparison; the app requires at least 14 characters.
- Sessions use a random HttpOnly, SameSite=Strict cookie and expire after eight hours.
- State-changing requests require a session CSRF token. Repeated failed sign-ins are throttled.
- The HTTP service binds to `127.0.0.1` by default. The local development cookie is not marked Secure; enable `SESSION_COOKIE_SECURE=true` when serving through HTTPS.
- The audit API is read-only. The server records the authenticated administrator as the actor for application-generated events.

This is a single-admin portfolio app. It does not provide multiple user accounts, role-based permissions, SSO, MFA, or production session storage. Do not use real employee compensation data.

## Run locally

### Requirements

- Java 17 or later
- Apache Maven 3.8 or later
- Docker Desktop with Docker Compose, or a local MySQL 8 server

### Windows PowerShell

1. Copy `.env.example` to `.env`. Replace the database and application passwords with private local values. Use an application password of at least 14 characters. If `.env` already exists, preserve it and add `APP_USERNAME`, `APP_PASSWORD`, and `SESSION_COOKIE_SECURE`. The `.env` file is ignored by Git.

2. Start the local database:

   ```powershell
   docker compose up -d db
   ```

3. Build the executable jar:

   ```powershell
   mvn clean package
   ```

4. Start the application:

   ```powershell
   java -jar target/payroll-system-1.0.0.jar
   ```

5. Open [http://localhost:8080](http://localhost:8080) and sign in with the `APP_USERNAME` and `APP_PASSWORD` values from `.env`.

The Java service creates its application tables at startup. The SQL reference is [server/schema.sql](server/schema.sql). Stop MySQL with `docker compose down`; this keeps the local database volume. `docker compose down -v` removes that volume and its data.

### Use an existing MySQL server

Create the `payroll_system` database, then configure `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` in `.env`. Set `PORT` to change the HTTP port.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8080` | HTTP listener port |
| `HOST` | `127.0.0.1` | Listener address; keep loopback for local use |
| `DB_HOST` | `localhost` | MySQL hostname |
| `DB_PORT` | `3306` | MySQL port |
| `DB_NAME` | `payroll_system` | Database name |
| `DB_USER` | `root` | MySQL username; Compose uses `payroll_app` |
| `DB_PASSWORD` | empty | MySQL password; set this locally |
| `DB_ROOT_PASSWORD` | required by Compose | Local MySQL root password |
| `APP_USERNAME` | `payroll-admin` | Application administrator username |
| `APP_PASSWORD` | required | Application password, at least 14 characters |
| `SESSION_COOKIE_SECURE` | `false` | Set to `true` behind HTTPS |

## API overview

All routes below except login and session discovery require authentication. Authenticated `POST`, `PUT`, and `DELETE` requests require the `X-CSRF-Token` returned by `GET /api/session`.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/login` | Sign in and create a session |
| `GET` | `/api/session` | Return the current session and CSRF token |
| `POST` | `/api/logout` | End the current session |
| `GET`, `POST`, `PUT`, `DELETE` | `/api/employees` | Manage employee records |
| `GET` | `/api/payroll/summary` | Return payroll totals and employee breakdown |
| `GET`, `POST` | `/api/payroll/reports` | List or generate report snapshots |
| `GET` | `/api/payroll/reports/{id}` | Retrieve a saved report and its rows |
| `GET` | `/api/audit-logs` | Read server-generated activity history |
| `GET` | `/api/health` | Read service and database health |
| `POST` | `/api/tests/run` | Run limited database diagnostics |

## Data model

| Table | Stores |
| --- | --- |
| `employees` | Current employee details and pay inputs |
| `payroll_reports` | Snapshot date and payroll totals |
| `payroll_report_items` | Employee-level values captured in each report |
| `audit_logs` | Server-generated employee and report activity |

## Repository guide

```text
src/main/java/com/example/payroll/   Java HTTP service, authentication, employee model, JDBC access
src/main/resources/static/           Dashboard HTML, CSS, JavaScript, and Chart.js
server/schema.sql                    SQL reference and Docker initialization schema
docs/images/                         README architecture and calculation diagrams
docs/SRS.md                          Software requirements
docs/PRD.md                          Product requirements
docs/PROJECT_REPORT.md               Project report and known limitations
compose.yaml                         Local MySQL service
```

The Express service under `server/` is retained for reference. It is not the supported application entry point and does not include the Java service's authentication protections. Use the Java service above; do not use the legacy Express server with employee data.

## Validation and limitations

There is no automated test suite yet. The in-app diagnostic endpoint performs a limited set of database probes; it is not a substitute for automated tests. Verify the build and database-backed flows in an environment with Java, Maven, Docker, and MySQL installed.

Before production use, this project needs per-user identity and permissions, HTTPS deployment, persistent session management, database migrations, backup/restore procedures, monitoring, and jurisdiction-specific payroll rules. It does not initiate payroll payments or produce statutory payslips.

## License

No license has been specified for this project.
