# Wallet Payroll

A lightweight employee payroll application built with Java 17 and a responsive HTML, CSS, and JavaScript interface. It keeps an in-memory employee register and generates a live gross payroll report.

## Features

- Add employees with a name, employee ID, hours worked, and hourly rate.
- Calculate gross salary as `hours worked × hourly rate`, rounded to two decimal places.
- Review employee counts, total hours, and total gross payroll.
- Search employees by name or ID and remove employee records.
- Validate required fields, non-negative amounts, and duplicate employee IDs.
- Responsive layout for desktop and mobile screens.

## Requirements

- Java 17 or later
- Apache Maven 3.8 or later

## Run locally

From the project root:

```bash
mvn package
java -jar target/payroll-system-1.0.0.jar
```

Open [http://localhost:8080](http://localhost:8080) in your browser. To use a different port, set the `PORT` environment variable before starting the application.

## Project structure

```text
src/
  main/
    java/com/example/payroll/
      Employee.java                 # Employee record and salary calculation
      PayrollApplication.java       # HTTP server, API, and static asset serving
    resources/static/
      index.html                    # Payroll interface
      styles.css                    # Responsive styling
      app.js                        # Browser interactions and API calls
```

## API

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/employees` | Return all employees and calculated salaries. |
| `POST` | `/api/employees` | Add an employee using form fields `name`, `id`, `hoursWorked`, and `hourlyRate`. |
| `DELETE` | `/api/employees?id={id}` | Remove an employee by ID. |

The current version stores records in memory. Restarting the application clears the employee list. Salary is gross pay before taxes, benefits, overtime, or other deductions; those rules are outside the supplied requirements.

## License

No license has been specified for this project.
