# Software Requirements Specification

## 1. Purpose

Define the scope and expected behavior of Wallet Payroll, a portfolio application for maintaining employee compensation inputs and preparing gross-pay summaries.

## 2. Scope

The application provides a browser dashboard backed by a Java HTTP service and MySQL. It manages employee records, computes gross pay from hours and hourly rate, and stores payroll report snapshots. It is a demo and does not calculate statutory payroll obligations or move money.

## 3. Users

- Local administrator: signs in to manage employee and payroll data.

## 4. Functional requirements

1. A user can create, list, edit, and delete an employee with a unique employee ID, name, department, designation, employment type, status, hours, and hourly rate.
2. The system rejects missing required fields, negative hours or rates, and duplicate employee IDs.
3. Gross pay is `hoursWorked × hourlyRate`, rounded to two decimal places.
4. The dashboard supports search, department filtering, sorting, pagination, and visual summaries.
5. A user can generate a report snapshot and retrieve a report and its employee rows later.
6. The service exposes health and audit-log endpoints.
7. The app serves its web assets and API from the same origin.

## 5. Non-functional requirements

- Use Java 17 and MySQL 8 for the primary runtime.
- Use decimal-safe arithmetic for server-side salary calculations.
- Bind to loopback by default for local development.
- Reject request bodies larger than 64 KiB.
- Keep local credentials out of the Git working tree through `.gitignore`.
- Support responsive use on desktop and mobile viewports.
- Require a configured administrator session for all payroll and audit API routes.
- Require a CSRF token on state-changing authenticated requests and throttle repeated sign-in failures.
- Keep authenticated session state in memory for at most eight hours and require a minimum 14-character configured admin password.

## 6. Business rules and assumptions

- Payroll values represent gross pay only.
- No overtime multiplier, taxes, statutory contributions, benefits, or deductions are applied.
- Currency display conversion is illustrative and uses fixed demo rates.
- Authentication uses one configured administrator; there are no per-user accounts or role permissions.
- Payroll reports are snapshots of the current employee data at report creation time.

## 7. Out of scope

Per-user identity management, configurable role-based permissions, payroll calendars, jurisdiction-specific tax rules, bank integration, payslip delivery, approval workflows, production deployment, and compliance certification.

## 8. Acceptance criteria

- The dashboard loads from the Java service.
- With MySQL available, employee CRUD and payroll report flows persist data.
- Gross-pay results follow the stated formula and rounding rule.
- Invalid inputs produce useful client errors.
- A database outage is visible through the health endpoint and does not expose credentials in browser responses.
