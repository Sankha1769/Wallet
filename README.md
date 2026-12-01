# Wallet Payroll

An employee payroll dashboard built with Java 17, MySQL, and a responsive HTML/CSS/JavaScript frontend. The Java service is the supported application entry point; the older Express service under `server/` is retained for reference and is not used by the dashboard's full feature set.

## What it does

- Manage employee records with validation, department, role, employment type, and status.
- Calculate gross pay with decimal arithmetic: `hours worked × hourly rate`, rounded to two decimal places.
- Browse payroll summaries, generate and review saved payroll snapshots, and print or export reports.
- Explore trends through dashboard charts, filters, search, sorting, and pagination.
- Record employee and payroll activity in an audit log.
- Display amounts in INR, USD, EUR, or GBP using fixed demo rates; these are not live exchange rates.
- Preview UI roles and an approval state; neither creates authorization or sends a payment.
- Serve the frontend and JSON API from one Java process.

> This is a portfolio/demo application. It does not implement authentication, authorization, tax or statutory deductions, payslip delivery, or production-grade payroll approval controls. The UI's role selector and approval state are presentation-only. Do not use it to process real employee or compensation data.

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

1. Copy `.env.example` to `.env` and set a private local database password. `.env` is ignored by Git.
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

5. Open [http://localhost:8080](http://localhost:8080). Check [http://localhost:8080/api/health](http://localhost:8080/api/health) for service and database status.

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

## API overview

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET`, `POST`, `PUT`, `DELETE` | `/api/employees` | Manage employees; item IDs may be supplied as a path or query parameter |
| `GET` | `/api/payroll/summary` | Payroll totals and employee breakdown |
| `GET`, `POST` | `/api/payroll/reports` | List snapshots or generate a payroll snapshot |
| `GET` | `/api/payroll/reports/{id}` | Retrieve a saved snapshot |
| `GET`, `POST` | `/api/audit-logs` | Read or append activity entries |
| `GET` | `/api/health` | Service/database diagnostics |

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

The `docs/` folder is reserved for the SRS, PRD, and project report. Keep documents aligned with the implemented behavior and mark planned features separately.

## Known production gaps

Before handling real payroll or deployment outside localhost, add authenticated user sessions, server-enforced roles, CSRF protection, rate limiting, structured logging/monitoring, database migrations, backup/restore procedures, and jurisdiction-specific payroll rules. Validate the full system with automated tests against an isolated database before any production use.

## License

No license has been specified for this project.
