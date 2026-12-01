# Product Requirements Document

## Product

Wallet Payroll is a portfolio dashboard that demonstrates employee record management and gross-pay reporting with a colorful, responsive interface.

## Problem

Small teams need a simple way to organize employee pay inputs and review gross payroll totals. The supplied problem statement requires salary calculation from hours worked and hourly rate, plus a report for all employees.

## Goals

- Make the gross-pay formula easy to understand and inspect.
- Provide a polished dashboard for employee management and payroll summaries.
- Persist employee records and generated report snapshots in MySQL.
- Make local setup clear enough for a reviewer to run the project.

## Primary user journey

1. Start the local MySQL service and Java application.
2. Add employees with hours and hourly rates.
3. Review totals and employee-level gross pay in the dashboard.
4. Generate a report snapshot, then inspect, print, or export it.

## Features

- Employee CRUD with input validation and duplicate-ID handling.
- Search, department filter, sort, and pagination.
- Dashboard metrics and charts.
- Saved payroll snapshots and report history.
- Audit log and service health views.
- CSV export and print-friendly payroll preview.
- Single-admin sign-in, protected API routes, session logout, and CSRF protection.
- Fixed-rate currency display, clearly marked as illustrative.

## Success criteria

- A new developer can follow the README to start the database, build the app, and open the dashboard.
- The gross salary shown in the dashboard matches entered hours multiplied by hourly rate, rounded to cents.
- Report snapshots can be generated and read back from the database.
- The UI does not claim to calculate real take-home pay, enforce per-user roles, approve payroll, or disburse funds.

## Risks and limitations

The app has a single configured administrator and no per-user roles; it is only suitable for local demonstration. It must not be used with real employee compensation data. Tax, benefit, overtime, live exchange-rate, and payment integrations are intentionally out of scope.
