const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const employeesRouter = require('./routes/employees');
const payrollRouter = require('./routes/payroll');

const app = express();
const PORT = process.env.PORT || 8080;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static frontend hosting
const staticDir = path.join(__dirname, '..', 'src', 'main', 'resources', 'static');
app.use(express.static(staticDir));

// API Routes
app.use('/api/employees', employeesRouter);
app.use('/api/payroll', payrollRouter);

// Fallback to index.html for single-page routing
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/')) {
    return res.sendFile(path.join(staticDir, 'index.html'));
  }
  next();
});

// Centralized error handling
app.use((err, req, res, next) => {
  console.error('[Server Error]:', err);
  const status = err.status || 500;
  const message = err.message || 'Internal server error.';
  res.status(status).json({ error: message });
});

app.listen(PORT, () => {
  console.log(`Payday Payroll Management System listening on http://localhost:${PORT}`);
  console.log(`Connected to MySQL database: ${process.env.DB_NAME || 'payroll_system'}`);
});
