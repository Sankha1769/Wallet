const express = require('express');
const router = express.Router();
const pool = require('../config/db');

// GET /api/payroll/summary - Retrieve payroll statistics calculated from MySQL
router.get('/summary', async (req, res, next) => {
  try {
    const [rows] = await pool.query(`
      SELECT 
        COUNT(*) AS total_employees,
        COALESCE(SUM(hours_worked), 0) AS total_hours,
        COALESCE(SUM(hours_worked * hourly_rate), 0) AS total_payroll
      FROM employees
    `);

    const summary = rows[0] || {};
    res.json({
      totalEmployees: Number(summary.total_employees || 0),
      totalHours: Number(Number(summary.total_hours || 0).toFixed(2)),
      totalPayroll: Number(Number(summary.total_payroll || 0).toFixed(2))
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/payroll/reports - Generate and save a payroll report with database transaction
router.post('/reports', async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // 1. Fetch all current employees
    const [employees] = await connection.query(
      'SELECT employee_id, name, hours_worked, hourly_rate FROM employees ORDER BY name ASC'
    );

    if (employees.length === 0) {
      await connection.rollback();
      return res.status(400).json({ error: 'Cannot generate a payroll report with no employee records.' });
    }

    const totalEmployees = employees.length;
    let totalHours = 0;
    let totalPayroll = 0;

    const itemValues = [];

    // 2. Compute individual salaries using formula: hoursWorked × hourlyRate
    for (const emp of employees) {
      const hours = Number(emp.hours_worked);
      const rate = Number(emp.hourly_rate);
      const salary = Math.round((hours * rate + Number.EPSILON) * 100) / 100;

      totalHours += hours;
      totalPayroll += salary;

      itemValues.push({
        employeeId: emp.employee_id,
        employeeName: emp.name,
        hoursWorked: hours,
        hourlyRate: rate,
        calculatedSalary: salary
      });
    }

    totalHours = Math.round((totalHours + Number.EPSILON) * 100) / 100;
    totalPayroll = Math.round((totalPayroll + Number.EPSILON) * 100) / 100;

    // 3. Insert report header into payroll_reports
    const [reportResult] = await connection.query(
      'INSERT INTO payroll_reports (report_date, total_employees, total_hours, total_payroll) VALUES (NOW(), ?, ?, ?)',
      [totalEmployees, totalHours, totalPayroll]
    );

    const reportId = reportResult.insertId;

    // 4. Insert each employee item into payroll_report_items
    const rowsToInsert = itemValues.map(item => [
      reportId,
      item.employeeId,
      item.employeeName,
      item.hoursWorked,
      item.hourlyRate,
      item.calculatedSalary
    ]);

    await connection.query(
      `INSERT INTO payroll_report_items 
       (report_id, employee_id, employee_name, hours_worked, hourly_rate, calculated_salary) 
       VALUES ?`,
      [rowsToInsert]
    );

    // 5. Commit transaction
    await connection.commit();

    res.status(201).json({
      message: 'Payroll report successfully generated and saved to database.',
      report: {
        id: reportId,
        reportDate: new Date(),
        totalEmployees,
        totalHours,
        totalPayroll,
        itemsCount: itemValues.length
      }
    });
  } catch (err) {
    await connection.rollback();
    next(err);
  } finally {
    connection.release();
  }
});

// GET /api/payroll/reports - Retrieve all saved payroll reports from MySQL
router.get('/reports', async (req, res, next) => {
  try {
    const [reports] = await pool.query(
      `SELECT id, report_date, total_employees, total_hours, total_payroll, created_at 
       FROM payroll_reports 
       ORDER BY created_at DESC`
    );

    res.json(reports.map(r => ({
      id: r.id,
      reportDate: r.report_date,
      totalEmployees: Number(r.total_employees),
      totalHours: Number(r.total_hours),
      totalPayroll: Number(r.total_payroll),
      createdAt: r.created_at
    })));
  } catch (err) {
    next(err);
  }
});

// GET /api/payroll/reports/:id - Retrieve a specific report with all item records
router.get('/reports/:id', async (req, res, next) => {
  try {
    const reportId = Number(req.params.id);
    if (isNaN(reportId)) {
      return res.status(400).json({ error: 'Invalid report ID.' });
    }

    const [reports] = await pool.query(
      'SELECT id, report_date, total_employees, total_hours, total_payroll, created_at FROM payroll_reports WHERE id = ?',
      [reportId]
    );

    if (reports.length === 0) {
      return res.status(404).json({ error: `Payroll report #${reportId} not found.` });
    }

    const report = reports[0];

    const [items] = await pool.query(
      `SELECT id, employee_id, employee_name, hours_worked, hourly_rate, calculated_salary 
       FROM payroll_report_items 
       WHERE report_id = ? 
       ORDER BY employee_name ASC`,
      [reportId]
    );

    res.json({
      id: report.id,
      reportDate: report.report_date,
      totalEmployees: Number(report.total_employees),
      totalHours: Number(report.total_hours),
      totalPayroll: Number(report.total_payroll),
      createdAt: report.created_at,
      items: items.map(it => ({
        id: it.id,
        employeeId: it.employee_id,
        employeeName: it.employee_name,
        hoursWorked: Number(it.hours_worked),
        hourlyRate: Number(it.hourly_rate),
        calculatedSalary: Number(it.calculated_salary)
      }))
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
