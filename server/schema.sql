-- ========================================================
-- Payday Payroll Management System - Database Schema
-- Database: payroll_system
-- ========================================================

CREATE DATABASE IF NOT EXISTS `payroll_system`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `payroll_system`;

-- 1. Employees Table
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

-- 2. Payroll Reports Table
CREATE TABLE IF NOT EXISTS `payroll_reports` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `report_date` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `total_employees` INT NOT NULL DEFAULT 0,
  `total_hours` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  `total_payroll` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Payroll Report Items Table
CREATE TABLE IF NOT EXISTS `payroll_report_items` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `report_id` INT NOT NULL,
  `employee_id` VARCHAR(50) NOT NULL,
  `employee_name` VARCHAR(150) NOT NULL,
  `hours_worked` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  `hourly_rate` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  `calculated_salary` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  INDEX `idx_report_id` (`report_id`),
  CONSTRAINT `fk_report_items_report`
    FOREIGN KEY (`report_id`)
    REFERENCES `payroll_reports` (`id`)
    ON DELETE CASCADE
    ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Audit Logs Table (Compliance & Governance Ledger)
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
