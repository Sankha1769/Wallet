# Wallet Payroll

An employee payroll dashboard built with Java 17, MySQL, and a responsive HTML/CSS/JavaScript frontend. The Java service is the supported application entry point; the older Express service under `server/` is retained for reference and is not used by the dashboard's full feature set.

## What it does

- Manage employee records with validation, department, role, employment type, and status.
- Calculate gross pay with decimal arithmetic: `hours worked × hourly rate`, rounded to two decimal places.
- Browse payroll summaries, generate and review saved payroll snapshots, and print or export reports.
- Explore trends through dashboard charts, filters, search, sorting, and pagination.
- Record employee and payroll activity in an audit log.
- Display amounts in INR, USD, EUR, or GBP using fixed demo rates; these are not live exchange rates.
- Protect API data with a configured local administrator account, an expiring server-side session, CSRF tokens for writes, and login throttling.
- Serve the frontend and JSON API from one Java process.

> This is a portfolio/demo application. It uses a single configured administrator and in-memory sessions; it does not implement per-user roles, tax or statutory deductions, payslip delivery, or production-grade payroll approval controls. Do not use it to process real employee or compensation data.

## Architecture

```text
Browser (HTML / CSS / JavaScript)
                 │ same origin, JSON
                 ▼
Java 17 HTTP service ─── JDBC ─── MySQL 8
                 │
                 └── serves static assets from src/main/resources/static
```

The service creates the required schema at startup. The SQL reference schema is in `server/schema.sql`.

## Requirements

- Java 17+
- Apache Maven 3.8+
- Docker Desktop with Docker Compose (or a local MySQL 8 server)

## Run locally (Windows PowerShell)

1. Copy `.env.example` to `.env` and replace the database and application passwords with private local values. Use a unique application password of at least 14 characters. If `.env` already exists, keep it and add the `APP_USERNAME`, `APP_PASSWORD`, and `SESSION_COOKIE_SECURE` settings. `.env` is ignored by Git.
2. Start the database:

   ```powershell
   docker compose up -d db
   ```

3. Build the executable application jar:

   ```powershell
   mvn clean package
   ```

4. Start the application:

   ```powershell
   java -jar target/payroll-system-1.0.0.jar
   ```

5. Open [http://localhost:8080](http://localhost:8080) and sign in with `APP_USERNAME` and `APP_PASSWORD` from `.env`. The dashboard health panel shows service and database status after sign-in.

Stop the local database with `docker compose down`. This keeps its local volume. To remove that volume and all local database contents, use `docker compose down -v` deliberately.

### Local MySQL instead of Docker

Create the `payroll_system` database and set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` in `.env`. On Windows, use `$env:PORT = "8080"` to override the HTTP port for the current PowerShell session.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8080` | HTTP listener port |
| `HOST` | `127.0.0.1` | Listener address; keep loopback for local use |
| `DB_HOST` | `localhost` | MySQL host |
| `DB_PORT` | `3306` | MySQL port |
| `DB_NAME` | `payroll_system` | Database name |
| `DB_USER` | `root` | MySQL user |
| `DB_PASSWORD` | empty | MySQL password; set this locally |
| `DB_ROOT_PASSWORD` | — | Local Compose MySQL root password |
| `APP_USERNAME` | `payroll-admin` | Local application administrator username |
| `APP_PASSWORD` | required | Local application administrator password (14+ characters) |
| `SESSION_COOKIE_SECURE` | `false` | Set `true` when serving over HTTPS |

## API overview

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET`, `POST`, `PUT`, `DELETE` | `/api/employees` | Manage employees; item IDs may be supplied as a path or query parameter |
| `GET` | `/api/payroll/summary` | Payroll totals and employee breakdown |
| `GET`, `POST` | `/api/payroll/reports` | List snapshots or generate a payroll snapshot |
| `GET` | `/api/payroll/reports/{id}` | Retrieve a saved snapshot |
| `POST` | `/api/login` | Sign in and establish a session |
| `GET` | `/api/session` | Read the current session and CSRF token |
| `POST` | `/api/logout` | End the current session |
| `GET` | `/api/audit-logs` | Read server-generated activity history (authenticated) |
| `GET` | `/api/health` | Service/database diagnostics (authenticated) |
| `POST` | `/api/tests/run` | Run limited database diagnostics (authenticated, CSRF-protected) |

For exact request and response shapes, see the frontend calls in `src/main/resources/static/app.js` and the handlers in `PayrollApplication`.

## Repository layout

```text
src/main/java/com/example/payroll/   Java service, employee model, and database access
src/main/resources/static/           Dashboard HTML, CSS, JavaScript, and chart library
server/schema.sql                    MySQL schema reference
server/                              Legacy Express implementation (not the primary server)
docs/                                Requirements and project documentation
```

## Project documents

The `docs/` folder contains the SRS, PRD, and project report. Keep them aligned with implemented behavior and mark planned features separately.

The older Express service under `server/` is retained for reference only and does not include the Java service's authentication protections. Do not use it with employee data; use the Java app described above.

## Known production gaps

The Java app uses a single administrator account, an HttpOnly/SameSite session cookie, 8-hour in-memory sessions, CSRF tokens on writes, and throttling after repeated failed logins. Use loopback for local work; set `SESSION_COOKIE_SECURE=true` behind HTTPS. It is still a portfolio project. Before handling real payroll or production deployment, add per-user identity, configurable role-based permissions, HTTPS termination, persistent session management, structured logging/monitoring, database migrations, backup/restore procedures, and jurisdiction-specific payroll rules. Validate the full system with automated tests against an isolated database before production use.

## License

No license has been specified for this project.
