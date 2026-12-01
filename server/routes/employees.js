const express = require('express');
const router = express.Router();
const pool = require('../config/db');

// Helper to format employee database row to JSON response
function formatEmployee(row) {
  const hoursWorked = Number(row.hours_worked);
  const hourlyRate = Number(row.hourly_rate);
  const salary = Math.round((hoursWorked * hourlyRate + Number.EPSILON) * 100) / 100;

  return {
    id: row.employee_id, // external business ID
    dbId: row.id,        // auto-increment primary key
    name: row.name,
    hoursWorked,
    hourlyRate,
    salary,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

// GET /api/employees - Retrieve all employees from MySQL
router.get('/', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, employee_id, name, hours_worked, hourly_rate, created_at, updated_at FROM employees ORDER BY name ASC'
    );
    res.json(rows.map(formatEmployee));
  } catch (err) {
    next(err);
  }
});

// POST /api/employees - Add an employee into MySQL
router.post('/', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const employeeId = String(req.body.id || req.body.employee_id || '').trim();
    const hoursWorked = Number(req.body.hoursWorked ?? req.body.hours_worked);
    const hourlyRate = Number(req.body.hourlyRate ?? req.body.hourly_rate);

    // Server-side validation
    if (!name) {
      return res.status(400).json({ error: 'Employee name is required.' });
    }
    if (!employeeId) {
      return res.status(400).json({ error: 'Employee ID is required.' });
    }
    if (isNaN(hoursWorked) || hoursWorked < 0) {
      return res.status(400).json({ error: 'Hours worked must be zero or a positive number.' });
    }
    if (isNaN(hourlyRate) || hourlyRate < 0) {
      return res.status(400).json({ error: 'Hourly rate must be zero or a positive number.' });
    }

    // Check duplicate employee ID
    const [existing] = await pool.query(
      'SELECT id FROM employees WHERE LOWER(employee_id) = LOWER(?)',
      [employeeId]
    );
    if (existing.length > 0) {
      return res.status(409).json({ error: `An employee with ID "${employeeId}" already exists.` });
    }

    // Parameterized INSERT
    const [result] = await pool.query(
      'INSERT INTO employees (employee_id, name, hours_worked, hourly_rate) VALUES (?, ?, ?, ?)',
      [employeeId, name, hoursWorked, hourlyRate]
    );

    const [createdRows] = await pool.query(
      'SELECT id, employee_id, name, hours_worked, hourly_rate, created_at, updated_at FROM employees WHERE id = ?',
      [result.insertId]
    );

    res.status(201).json(formatEmployee(createdRows[0]));
  } catch (err) {
    next(err);
  }
});

// PUT /api/employees/:id - Update an employee in MySQL
router.put('/:id', async (req, res, next) => {
  try {
    const targetId = String(req.params.id || '').trim();
    const name = String(req.body.name || '').trim();
    const newEmployeeId = String(req.body.id || req.body.employee_id || targetId).trim();
    const hoursWorked = Number(req.body.hoursWorked ?? req.body.hours_worked);
    const hourlyRate = Number(req.body.hourlyRate ?? req.body.hourly_rate);

    if (!name) {
      return res.status(400).json({ error: 'Employee name is required.' });
    }
    if (!newEmployeeId) {
      return res.status(400).json({ error: 'Employee ID is required.' });
    }
    if (isNaN(hoursWorked) || hoursWorked < 0) {
      return res.status(400).json({ error: 'Hours worked must be zero or a positive number.' });
    }
    if (isNaN(hourlyRate) || hourlyRate < 0) {
      return res.status(400).json({ error: 'Hourly rate must be zero or a positive number.' });
    }

    // Find existing target record
    const [targets] = await pool.query(
      'SELECT id, employee_id FROM employees WHERE employee_id = ? OR id = ?',
      [targetId, isNaN(Number(targetId)) ? -1 : Number(targetId)]
    );

    if (targets.length === 0) {
      return res.status(404).json({ error: `Employee "${targetId}" not found.` });
    }

    const currentRecord = targets[0];

    // If ID is being changed, ensure new ID doesn't collide with another employee
    if (newEmployeeId.toLowerCase() !== currentRecord.employee_id.toLowerCase()) {
      const [conflicts] = await pool.query(
        'SELECT id FROM employees WHERE LOWER(employee_id) = LOWER(?) AND id != ?',
        [newEmployeeId, currentRecord.id]
      );
      if (conflicts.length > 0) {
        return res.status(409).json({ error: `An employee with ID "${newEmployeeId}" already exists.` });
      }
    }

    // Parameterized UPDATE
    await pool.query(
      'UPDATE employees SET name = ?, employee_id = ?, hours_worked = ?, hourly_rate = ? WHERE id = ?',
      [name, newEmployeeId, hoursWorked, hourlyRate, currentRecord.id]
    );

    const [updatedRows] = await pool.query(
      'SELECT id, employee_id, name, hours_worked, hourly_rate, created_at, updated_at FROM employees WHERE id = ?',
      [currentRecord.id]
    );

    res.json(formatEmployee(updatedRows[0]));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/employees/:id - Delete an employee from MySQL
router.delete('/:id', async (req, res, next) => {
  try {
    const targetId = String(req.params.id || '').trim();

    const [result] = await pool.query(
      'DELETE FROM employees WHERE employee_id = ? OR id = ?',
      [targetId, isNaN(Number(targetId)) ? -1 : Number(targetId)]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: `Employee "${targetId}" not found.` });
    }

    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
