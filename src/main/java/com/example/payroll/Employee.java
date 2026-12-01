package com.example.payroll;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Objects;

/** Immutable payroll record for one employee. */
public record Employee(String name, String id, BigDecimal hoursWorked, BigDecimal hourlyRate) {
    public Employee {
        name = Objects.requireNonNull(name, "Name is required").trim();
        id = Objects.requireNonNull(id, "Employee ID is required").trim();
        hoursWorked = Objects.requireNonNull(hoursWorked, "Hours worked are required");
        hourlyRate = Objects.requireNonNull(hourlyRate, "Hourly rate is required");
        if (name.isBlank() || id.isBlank()) throw new IllegalArgumentException("Name and employee ID are required.");
        if (hoursWorked.signum() < 0 || hourlyRate.signum() < 0)
            throw new IllegalArgumentException("Hours worked and hourly rate must be zero or greater.");
        hoursWorked = hoursWorked.setScale(2, RoundingMode.HALF_UP);
        hourlyRate = hourlyRate.setScale(2, RoundingMode.HALF_UP);
    }

    /** Gross salary before deductions, rounded to the nearest cent. */
    public BigDecimal calculateSalary() {
        return hoursWorked.multiply(hourlyRate).setScale(2, RoundingMode.HALF_UP);
    }
}
