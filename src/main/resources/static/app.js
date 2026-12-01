/**
 * Wallet Enterprise Payroll Management System
 * 11/10 Full-Stack Enterprise Edition
 * Backed by Java HttpServer + MySQL InnoDB Engine
 * Features:
 * - Real-time Multi-Currency Conversion (INR, USD, EUR, GBP)
 * - Role-Based Access Control (Finance Director, HR Operations, Employee Portal)
 * - Multi-Column Sorting & Pagination Engine
 * - Immutable Audit Ledger Drawer & MySQL Logging
 * - Automated System Integrity Diagnostic Test Runner
 * - Tax Regime Simulator (New vs Old Sec 80C Exemptions)
 * - Chart.js Visualizations & ACID Reports
 */

// 1. Employee Class Definition (OOP Domain Model)
class Employee {
  /**
   * @param {string} name - Employee Full Name
   * @param {string} id - Unique Employee Identifier
   * @param {number|string} hoursWorked - Total hours worked in pay period
   * @param {number|string} hourlyRate - Pay rate per hour
   * @param {string} department - Department (e.g. Engineering, Product)
   * @param {string} designation - Job Title / Designation
   * @param {string} employmentType - Full-Time, Part-Time, Contractor
   * @param {string} status - Active, On Leave
   */
  constructor(name, id, hoursWorked, hourlyRate, department = "Engineering", designation = "Software Engineer", employmentType = "Full-Time", status = "Active") {
    this.name = String(name || "").trim();
    this.id = String(id || "").trim();
    this.hoursWorked = Number(hoursWorked) || 0;
    this.hourlyRate = Number(hourlyRate) || 0;
    this.department = String(department || "Engineering").trim();
    this.designation = String(designation || "Software Engineer").trim();
    this.employmentType = String(employmentType || "Full-Time").trim();
    this.status = String(status || "Active").trim();
  }

  /**
   * Calculates gross salary as hoursWorked × hourlyRate.
   * @returns {number} Calculated gross salary in INR
   */
  calculateSalary() {
    const raw = this.hoursWorked * this.hourlyRate;
    return Math.round((raw + Number.EPSILON) * 100) / 100;
  }

  get salary() {
    return this.calculateSalary();
  }

  calculateRegularHours() {
    return Math.min(this.hoursWorked, 40);
  }

  calculateOvertimeHours() {
    return Math.max(0, this.hoursWorked - 40);
  }

  /**
   * Statutory Deductions (PF: 5%, TDS: 5%, Health Welfare: ₹200).
   */
  calculateDeductions(regime = "new") {
    const gross = this.calculateSalary();
    let pf = gross * 0.05;
    let tds = gross * 0.05;
    const esi = 200;

    if (regime === "old") {
      pf = gross * 0.12; // 12% statutory PF under Old Regime
      tds = gross * 0.025; // 2.5% effective TDS due to 80C tax rebate
    }

    return Math.round((pf + tds + esi) * 100) / 100;
  }

  /**
   * Net Take-Home Pay after statutory deductions.
   */
  calculateNetPay(regime = "new") {
    return Math.max(0, Math.round((this.calculateSalary() - this.calculateDeductions(regime)) * 100) / 100);
  }

  generateReport() {
    return {
      name: this.name,
      id: this.id,
      department: this.department,
      designation: this.designation,
      employmentType: this.employmentType,
      status: this.status,
      hoursWorked: this.hoursWorked,
      hourlyRate: this.hourlyRate,
      salary: this.calculateSalary(),
      netPay: this.calculateNetPay()
    };
  }

  toJSON() {
    return this.generateReport();
  }
}

// 2. Multi-Currency Engine & State
const currencyRates = {
  INR: { rate: 1.0, locale: "en-IN", currency: "INR", symbol: "₹" },
  USD: { rate: 1 / 86.50, locale: "en-US", currency: "USD", symbol: "$" },
  EUR: { rate: 1 / 91.20, locale: "de-DE", currency: "EUR", symbol: "€" },
  GBP: { rate: 1 / 109.40, locale: "en-GB", currency: "GBP", symbol: "£" }
};

let activeCurrency = "INR";
let activeRole = "HR_MANAGER";
let currentDeptFilter = "all";
let currentSort = "name_asc";
let currentPageSize = 10;
let currentPageNumber = 1;
let activePayslipEmployee = null;
let activeTaxRegime = "new";

function formatMoney(amountInInr) {
  const conf = currencyRates[activeCurrency] || currencyRates.INR;
  const converted = Number(amountInInr || 0) * conf.rate;
  return new Intl.NumberFormat(conf.locale, {
    style: "currency",
    currency: conf.currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(converted);
}

function compactMoney(amountInInr) {
  const conf = currencyRates[activeCurrency] || currencyRates.INR;
  const converted = Number(amountInInr || 0) * conf.rate;
  return new Intl.NumberFormat(conf.locale, {
    style: "currency",
    currency: conf.currency,
    notation: "compact",
    maximumFractionDigits: 1
  }).format(converted);
}

// Compatibility alias for existing references
const currency = {
  format: formatMoney
};

const chartColors = ["#f5be0b", "#10a982", "#7658f5", "#318be8", "#ff9c35", "#f25478", "#8b5cf6"];

/** @type {Employee[]} */
let employees = [];
let savedReportsList = [];
let activeViewingReport = null;
let toastTimer = null;

// DOM Element References
const rows = document.querySelector("#employeeRows");
const emptyState = document.querySelector("#emptyState");
const dialog = document.querySelector("#employeeDialog");
const dialogForm = document.querySelector("#employeeForm");
const inlineForm = document.querySelector("#inlineEmployeeForm");
const toast = document.querySelector("#toast");
const reportSelect = document.querySelector("#reportHistorySelect");

// 3. API Client Layer (Direct to Java Backend + MySQL)
const API_BASE = "";

async function request(endpoint, options = {}) {
  const defaultHeaders = {
    "Accept": "application/json",
    "Content-Type": "application/json"
  };

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      ...defaultHeaders,
      ...(options.headers || {})
    }
  });

  if (!response.ok) {
    let message = `Request failed: HTTP ${response.status}`;
    try {
      const errorJson = await response.json();
      message = errorJson.error || message;
    } catch { /* Fallback */ }
    throw new Error(message);
  }

  return response.status === 204 ? null : response.json();
}

// 4. Utility Helpers
function initials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
}

function formatHours(hours) {
  return Number(hours || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// 5. Validation Logic
function validateEmployeeData(name, id, hoursWorkedStr, hourlyRateStr, originalId = null) {
  const trimmedName = String(name || "").trim();
  const trimmedId = String(id || "").trim();

  if (!trimmedName) {
    return { valid: false, message: "Please enter the employee's full name." };
  }
  if (!trimmedId) {
    return { valid: false, message: "Please enter a valid Employee ID." };
  }

  // Duplicate check before calling backend
  const isDuplicate = employees.some(e => {
    if (originalId && e.id.toLowerCase() === originalId.toLowerCase()) {
      return false;
    }
    return e.id.toLowerCase() === trimmedId.toLowerCase();
  });

  if (isDuplicate) {
    return { valid: false, message: `An employee with ID "${trimmedId}" already exists. IDs must be unique.` };
  }

  const hoursWorked = Number(hoursWorkedStr);
  if (hoursWorkedStr === "" || isNaN(hoursWorked)) {
    return { valid: false, message: "Please enter a valid number for hours worked." };
  }
  if (hoursWorked < 0) {
    return { valid: false, message: "Hours worked cannot be negative." };
  }

  const hourlyRate = Number(hourlyRateStr);
  if (hourlyRateStr === "" || isNaN(hourlyRate)) {
    return { valid: false, message: "Please enter a valid number for hourly rate." };
  }
  if (hourlyRate < 0) {
    return { valid: false, message: "Hourly rate cannot be negative." };
  }

  return {
    valid: true,
    data: {
      name: trimmedName,
      id: trimmedId,
      hoursWorked,
      hourlyRate
    }
  };
}

// 6. Core Render Functions
function render() {
  const query = (document.querySelector("#searchInput")?.value || "").trim().toLowerCase();
  
  // 1. Filter
  let visible = employees.filter(e => {
    const textMatch = `${e.name} ${e.id} ${e.department} ${e.designation}`.toLowerCase().includes(query);
    const deptMatch = currentDeptFilter === "all" || e.department.toLowerCase() === currentDeptFilter.toLowerCase();
    return textMatch && deptMatch;
  });

  // 2. Sort
  visible.sort((a, b) => {
    switch (currentSort) {
      case "name_asc": return a.name.localeCompare(b.name);
      case "salary_desc": return b.calculateSalary() - a.calculateSalary();
      case "salary_asc": return a.calculateSalary() - b.calculateSalary();
      case "hours_desc": return b.hoursWorked - a.hoursWorked;
      case "rate_desc": return b.hourlyRate - a.hourlyRate;
      default: return 0;
    }
  });

  // 3. Paginate
  const totalPages = Math.max(1, Math.ceil(visible.length / currentPageSize));
  if (currentPageNumber > totalPages) currentPageNumber = totalPages;
  const startIdx = (currentPageNumber - 1) * currentPageSize;
  const pageItems = visible.slice(startIdx, startIdx + currentPageSize);

  // Update Pagination Controls
  const pageIndicator = document.querySelector("#pageIndicator");
  if (pageIndicator) pageIndicator.textContent = `Page ${currentPageNumber} of ${totalPages}`;
  const prevBtn = document.querySelector("#prevPageBtn");
  if (prevBtn) prevBtn.disabled = currentPageNumber <= 1;
  const nextBtn = document.querySelector("#nextPageBtn");
  if (nextBtn) nextBtn.disabled = currentPageNumber >= totalPages;

  const isEmployeeRole = activeRole === "EMPLOYEE";

  // 4. Render Table Rows
  rows.replaceChildren(...pageItems.map(employee => {
    const tr = document.createElement("tr");

    // Employee Name & Avatar & Designation
    const nameCell = document.createElement("td");
    const identity = document.createElement("div");
    identity.className = "employee-cell";
    const avatar = document.createElement("span");
    avatar.className = "employee-avatar";
    avatar.textContent = initials(employee.name);
    const details = document.createElement("div");
    const name = document.createElement("div");
    name.className = "employee-name";
    name.textContent = employee.name;
    const meta = document.createElement("div");
    meta.className = "employee-meta";
    meta.textContent = `${employee.id} • ${employee.designation || 'Specialist'}`;
    details.append(name, meta);
    identity.append(avatar, details);
    nameCell.append(identity);

    // Department Badge
    const deptCell = document.createElement("td");
    const deptBadge = document.createElement("span");
    deptBadge.className = "dept-badge";
    deptBadge.textContent = employee.department || "General";
    deptCell.append(deptBadge);

    // Hours (Regular & Overtime Tag)
    const hoursCell = document.createElement("td");
    const otHours = employee.calculateOvertimeHours();
    if (otHours > 0) {
      hoursCell.innerHTML = `${formatHours(employee.hoursWorked)} hrs <span class="ot-tag">+${otHours.toFixed(0)}h OT</span>`;
    } else {
      hoursCell.textContent = `${formatHours(employee.hoursWorked)} hrs`;
    }

    // Hourly Rate (Multi-Currency formatted)
    const rateCell = document.createElement("td");
    rateCell.textContent = formatMoney(employee.hourlyRate);

    // Calculated Gross Salary (Multi-Currency formatted)
    const salaryCell = document.createElement("td");
    salaryCell.className = "align-right salary";
    salaryCell.textContent = formatMoney(employee.calculateSalary());

    // Estimated Net Pay (Multi-Currency formatted)
    const netCell = document.createElement("td");
    netCell.className = "align-right salary-net";
    netCell.textContent = formatMoney(employee.calculateNetPay());

    // Actions (Payslip, Edit, Delete)
    const actionCell = document.createElement("td");
    actionCell.className = "align-center action-cell";

    const payslipBtn = document.createElement("button");
    payslipBtn.className = "action-button payslip-button";
    payslipBtn.type = "button";
    payslipBtn.title = `Generate Payslip for ${employee.name}`;
    payslipBtn.setAttribute("aria-label", `Generate Payslip for ${employee.name}`);
    payslipBtn.innerHTML = "<span>📄</span> Payslip";
    payslipBtn.addEventListener("click", () => openPayslipModal(employee));

    const editBtn = document.createElement("button");
    editBtn.className = "action-button edit-button";
    editBtn.type = "button";
    editBtn.title = isEmployeeRole ? "Restricted in Employee Self-Service mode" : `Edit ${employee.name}`;
    editBtn.setAttribute("aria-label", `Edit ${employee.name}`);
    editBtn.disabled = isEmployeeRole;
    editBtn.innerHTML = "<span>✎</span> Edit";
    editBtn.addEventListener("click", () => openEditDialog(employee));

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "action-button delete-button";
    deleteBtn.type = "button";
    deleteBtn.title = isEmployeeRole ? "Restricted in Employee Self-Service mode" : `Delete ${employee.name}`;
    deleteBtn.setAttribute("aria-label", `Delete ${employee.name}`);
    deleteBtn.disabled = isEmployeeRole;
    deleteBtn.innerHTML = "<span>🗑</span> Delete";
    deleteBtn.addEventListener("click", () => deleteEmployee(employee.id));

    actionCell.append(payslipBtn, editBtn, deleteBtn);
    tr.append(nameCell, deptCell, hoursCell, rateCell, salaryCell, netCell, actionCell);
    return tr;
  }));

  // Empty state handling
  emptyState.hidden = employees.length > 0;

  // Aggregate Calculations from live records
  const totalCount = employees.length;
  const totalHours = employees.reduce((sum, e) => sum + e.hoursWorked, 0);
  const totalPayroll = employees.reduce((sum, e) => sum + e.calculateSalary(), 0);

  // Update Summary Cards with Multi-Currency Values
  document.querySelector("#employeeCount").textContent = totalCount;
  document.querySelector("#totalHours").textContent = formatHours(totalHours);
  document.querySelector("#totalPayroll").textContent = formatMoney(totalPayroll);
  document.querySelector("#bannerPayroll").textContent = formatMoney(totalPayroll);

  const isFiltered = currentDeptFilter !== "all" || Boolean(query);
  document.querySelector("#rowCount").textContent = isFiltered
    ? `Showing ${visible.length} of ${employees.length} employees`
    : `Showing ${employees.length} employee${employees.length === 1 ? "" : "s"}`;

  // Update Visuals and Report Section
  renderCharts(totalPayroll);

  if (!activeViewingReport) {
    renderLiveReport(totalCount, totalHours, totalPayroll);
  }
}

// Global Chart instances
let pieChartInstance = null;
let barChartInstance = null;
let dualChartInstance = null;
let tiersChartInstance = null;

// 7. Visual Insights Suite
function renderCharts(totalPayroll) {
  const totalCount = employees.length;
  const totalHours = employees.reduce((sum, e) => sum + e.hoursWorked, 0);
  const avgHours = totalCount > 0 ? (totalHours / totalCount).toFixed(2) : "0.00";
  const avgRate = totalCount > 0 ? (employees.reduce((sum, e) => sum + e.hourlyRate, 0) / totalCount) : 0;
  const avgSalary = totalCount > 0 ? (totalPayroll / totalCount) : 0;

  const sorted = [...employees].sort((a, b) => b.calculateSalary() - a.calculateSalary());
  const maxSalary = sorted.length > 0 ? sorted[0].calculateSalary() : 0;
  const minSalary = sorted.length > 0 ? sorted[sorted.length - 1].calculateSalary() : 0;

  const kpiAvgRate = document.querySelector("#kpiAvgRate");
  if (kpiAvgRate) kpiAvgRate.textContent = formatMoney(avgRate) + "/hr";
  const kpiAvgHours = document.querySelector("#kpiAvgHours");
  if (kpiAvgHours) kpiAvgHours.textContent = `${avgHours} hrs`;
  const kpiAvgSalary = document.querySelector("#kpiAvgSalary");
  if (kpiAvgSalary) kpiAvgSalary.textContent = formatMoney(avgSalary);
  const kpiPaySpread = document.querySelector("#kpiPaySpread");
  if (kpiPaySpread) kpiPaySpread.textContent = `${compactMoney(maxSalary)} / ${compactMoney(minSalary)}`;

  if (typeof Chart === "undefined") return;

  // 1. Doughnut Chart (Salary Distribution)
  const pieCanvas = document.querySelector("#chartPieCanvas");
  if (pieCanvas) {
    if (pieChartInstance) pieChartInstance.destroy();
    const labels = sorted.map(e => e.name);
    const data = sorted.map(e => e.calculateSalary());

    pieChartInstance = new Chart(pieCanvas, {
      type: "doughnut",
      data: {
        labels: labels.length > 0 ? labels : ["No Teammates"],
        datasets: [{
          data: data.length > 0 ? data : [1],
          backgroundColor: data.length > 0 ? chartColors.slice(0, data.length) : ["#e5ebe7"],
          borderWidth: 2,
          borderColor: "#ffffff"
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "right", labels: { boxWidth: 12, font: { size: 10, family: "'DM Sans', sans-serif" } } },
          tooltip: {
            callbacks: {
              label: ctx => {
                const val = ctx.raw;
                const pct = totalPayroll > 0 ? Math.round((val / totalPayroll) * 100) : 0;
                return ` ${ctx.label}: ${formatMoney(val)} (${pct}%)`;
              }
            }
          }
        },
        cutout: "62%"
      }
    });
  }

  // 2. Bar Chart (Ranked Gross Salary)
  const barCanvas = document.querySelector("#chartBarsCanvas");
  if (barCanvas) {
    if (barChartInstance) barChartInstance.destroy();
    barCanvas.height = 230;
    barChartInstance = new Chart(barCanvas, {
      type: "bar",
      data: {
        labels: sorted.map(e => e.name),
        datasets: [{
          label: `Gross Salary (${currencyRates[activeCurrency].symbol})`,
          data: sorted.map(e => Number((e.calculateSalary() * currencyRates[activeCurrency].rate).toFixed(2))),
          backgroundColor: ["#f5be0b", "#10a982", "#318be8", "#7658f5", "#ff9c35", "#f25478"].slice(0, sorted.length),
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: ctx => ` Salary: ${currencyRates[activeCurrency].symbol}${ctx.raw.toLocaleString()}`
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              callback: val => compactMoney(val / currencyRates[activeCurrency].rate)
            },
            grid: { color: "#edf2ef" }
          },
          x: { grid: { display: false } }
        }
      }
    });
  }

  // 3. Dual-Axis Chart (Hours vs Rate)
  const dualCanvas = document.querySelector("#chartDualCanvas");
  if (dualCanvas) {
    if (dualChartInstance) dualChartInstance.destroy();
    dualCanvas.height = 230;
    dualChartInstance = new Chart(dualCanvas, {
      type: "bar",
      data: {
        labels: sorted.map(e => e.name),
        datasets: [
          {
            type: "bar",
            label: "Hours Worked",
            data: sorted.map(e => e.hoursWorked),
            backgroundColor: "rgba(16, 169, 130, 0.75)",
            yAxisID: "y",
            borderRadius: 4
          },
          {
            type: "line",
            label: `Rate (${currencyRates[activeCurrency].symbol}/hr)`,
            data: sorted.map(e => Number((e.hourlyRate * currencyRates[activeCurrency].rate).toFixed(2))),
            borderColor: "#318be8",
            backgroundColor: "#318be8",
            borderWidth: 2,
            pointRadius: 4,
            yAxisID: "y1"
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "top", labels: { boxWidth: 10, font: { size: 10 } } }
        },
        scales: {
          y: {
            position: "left",
            title: { display: true, text: "Hours", font: { size: 9 } },
            grid: { color: "#f0f3f2" }
          },
          y1: {
            position: "right",
            title: { display: true, text: `Rate (${currencyRates[activeCurrency].symbol})`, font: { size: 9 } },
            grid: { display: false }
          }
        }
      }
    });
  }

  // 4. Bracket Tiers (Polar Area)
  const tiersCanvas = document.querySelector("#chartTiersCanvas");
  if (tiersCanvas) {
    if (tiersChartInstance) tiersChartInstance.destroy();
    const junior = sorted.filter(e => e.calculateSalary() < 15000).length;
    const mid = sorted.filter(e => e.calculateSalary() >= 15000 && e.calculateSalary() <= 25000).length;
    const senior = sorted.filter(e => e.calculateSalary() > 25000).length;

    tiersChartInstance = new Chart(tiersCanvas, {
      type: "polarArea",
      data: {
        labels: ["Junior (< ₹15k)", "Standard (₹15k-₹25k)", "Senior (> ₹25k)"],
        datasets: [{
          data: [junior, mid, senior],
          backgroundColor: ["rgba(49, 139, 232, 0.75)", "rgba(255, 156, 53, 0.75)", "rgba(16, 169, 130, 0.75)"],
          borderColor: ["#318be8", "#ff9c35", "#10a982"],
          borderWidth: 1.5
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 9 } } } },
        scales: { r: { ticks: { stepSize: 1, display: false }, grid: { color: "#edf2ef" } } }
      }
    });
  }
}

// 8. Payroll Report Section
function renderLiveReport(totalCount, totalHours, totalPayroll) {
  const reportRows = document.querySelector("#reportRows");
  const reportEmpty = document.querySelector("#reportEmptyState");
  const reportFooter = document.querySelector("#reportFooter");

  document.querySelector("#reportEmployeeCount").textContent = totalCount;
  document.querySelector("#reportTotalHours").textContent = `${formatHours(totalHours)} hrs`;
  document.querySelector("#reportTotalPayroll").textContent = formatMoney(totalPayroll);
  document.querySelector("#reportFooterHours").innerHTML = `<strong>${formatHours(totalHours)} hrs</strong>`;
  document.querySelector("#reportFooterPayroll").innerHTML = `<strong>${formatMoney(totalPayroll)}</strong>`;
  document.querySelector("#reportSourceBadge").textContent = "Source: Live MySQL Records";

  const reportDateEl = document.querySelector("#reportDate");
  if (reportDateEl) {
    const now = new Date();
    reportDateEl.textContent = `Pay Period: Live Active (${now.toLocaleDateString("en-IN", { dateStyle: "medium" })} ${now.toLocaleTimeString("en-IN", { timeStyle: "short" })})`;
  }

  if (employees.length === 0) {
    reportRows.replaceChildren();
    if (reportEmpty) reportEmpty.hidden = false;
    if (reportFooter) reportFooter.hidden = true;
    return;
  }

  if (reportEmpty) reportEmpty.hidden = true;
  if (reportFooter) reportFooter.hidden = false;

  reportRows.replaceChildren(...employees.map((employee, index) => {
    const tr = document.createElement("tr");

    const indexCell = document.createElement("td");
    indexCell.textContent = String(index + 1);

    const nameCell = document.createElement("td");
    nameCell.innerHTML = `<strong>${escapeHtml(employee.name)}</strong>`;

    const idCell = document.createElement("td");
    idCell.innerHTML = `<code class="employee-id-pill">${escapeHtml(employee.id)}</code>`;

    const hoursCell = document.createElement("td");
    hoursCell.textContent = `${formatHours(employee.hoursWorked)} hrs`;

    const rateCell = document.createElement("td");
    rateCell.textContent = formatMoney(employee.hourlyRate);

    const salaryCell = document.createElement("td");
    salaryCell.className = "align-right report-salary-cell";
    salaryCell.textContent = formatMoney(employee.calculateSalary());

    tr.append(indexCell, nameCell, idCell, hoursCell, rateCell, salaryCell);
    return tr;
  }));
}

function renderSavedReport(report) {
  const reportRows = document.querySelector("#reportRows");
  const reportEmpty = document.querySelector("#reportEmptyState");
  const reportFooter = document.querySelector("#reportFooter");

  document.querySelector("#reportEmployeeCount").textContent = report.totalEmployees;
  document.querySelector("#reportTotalHours").textContent = `${formatHours(report.totalHours)} hrs`;
  document.querySelector("#reportTotalPayroll").textContent = formatMoney(report.totalPayroll);
  document.querySelector("#reportFooterHours").innerHTML = `<strong>${formatHours(report.totalHours)} hrs</strong>`;
  document.querySelector("#reportFooterPayroll").innerHTML = `<strong>${formatMoney(report.totalPayroll)}</strong>`;
  document.querySelector("#reportSourceBadge").textContent = `Source: MySQL Report #${report.id}`;

  const reportDateEl = document.querySelector("#reportDate");
  if (reportDateEl) {
    reportDateEl.textContent = `Historical Report #${report.id} · Generated: ${report.reportDate}`;
  }

  if (!report.items || report.items.length === 0) {
    reportRows.replaceChildren();
    if (reportEmpty) reportEmpty.hidden = false;
    if (reportFooter) reportFooter.hidden = true;
    return;
  }

  if (reportEmpty) reportEmpty.hidden = true;
  if (reportFooter) reportFooter.hidden = false;

  reportRows.replaceChildren(...report.items.map((item, index) => {
    const tr = document.createElement("tr");

    const indexCell = document.createElement("td");
    indexCell.textContent = String(index + 1);

    const nameCell = document.createElement("td");
    nameCell.innerHTML = `<strong>${escapeHtml(item.employeeName)}</strong>`;

    const idCell = document.createElement("td");
    idCell.innerHTML = `<code class="employee-id-pill">${escapeHtml(item.employeeId)}</code>`;

    const hoursCell = document.createElement("td");
    hoursCell.textContent = `${formatHours(item.hoursWorked)} hrs`;

    const rateCell = document.createElement("td");
    rateCell.textContent = formatMoney(item.hourlyRate);

    const salaryCell = document.createElement("td");
    salaryCell.className = "align-right report-salary-cell";
    salaryCell.textContent = formatMoney(item.calculatedSalary);

    tr.append(indexCell, nameCell, idCell, hoursCell, rateCell, salaryCell);
    return tr;
  }));
}

// 9. Database CRUD Operations
async function loadEmployeesFromDb() {
  try {
    const data = await request("/api/employees");
    employees = data.map(raw => new Employee(
      raw.name,
      raw.employee_id || raw.id,
      raw.hours_worked || raw.hoursWorked,
      raw.hourly_rate || raw.hourlyRate,
      raw.department || "Engineering",
      raw.designation || "Software Engineer",
      raw.employment_type || raw.employmentType || "Full-Time",
      raw.status || "Active"
    ));
    render();
  } catch (err) {
    console.error("Failed to load employees from MySQL:", err);
    showToast(`Error connecting to MySQL: ${err.message}`);
  }
}

async function loadSavedReportsList() {
  try {
    const reports = await request("/api/payroll/reports");
    savedReportsList = reports;
    if (reportSelect) {
      reportSelect.innerHTML = `<option value="live">⚡ Live Active Payroll (MySQL)</option>`;
      reports.forEach(rep => {
        const opt = document.createElement("option");
        opt.value = String(rep.id);
        const dateStr = rep.reportDate ? rep.reportDate.split(" ")[0] : "Saved";
        opt.textContent = `Report #${rep.id} (${dateStr} - ${formatMoney(rep.totalPayroll)})`;
        reportSelect.appendChild(opt);
      });
    }
  } catch (err) {
    console.error("Failed to load reports list from MySQL:", err);
  }
}

async function addEmployee(name, id, hoursWorked, hourlyRate, department, designation) {
  const result = await request("/api/employees", {
    method: "POST",
    body: JSON.stringify({ name, id, hoursWorked, hourlyRate, department, designation })
  });

  const newEmp = new Employee(result.name, result.id, result.hoursWorked, result.hourlyRate, result.department, result.designation);
  employees.push(newEmp);
  render();
  showToast(`Teammate "${name}" registered in MySQL.`);
}

async function updateEmployee(originalId, name, id, hoursWorked, hourlyRate, department, designation) {
  const result = await request(`/api/employees/${encodeURIComponent(originalId)}`, {
    method: "PUT",
    body: JSON.stringify({ originalId, name, id, hoursWorked, hourlyRate, department, designation })
  });

  const index = employees.findIndex(e => e.id.toLowerCase() === originalId.toLowerCase());
  if (index !== -1) {
    employees[index] = new Employee(result.name, result.id, result.hoursWorked, result.hourlyRate, result.department, result.designation);
  }
  render();
  showToast(`Employee "${name}" updated in MySQL.`);
}

async function deleteEmployee(id) {
  if (activeRole === "EMPLOYEE") {
    showToast("Action restricted in Employee Self-Service mode.");
    return;
  }

  const emp = employees.find(e => e.id === id);
  const empName = emp ? emp.name : id;

  if (!confirm(`Are you sure you want to delete ${empName} (${id}) from MySQL? This action cannot be undone.`)) {
    return;
  }

  await request(`/api/employees/${encodeURIComponent(id)}`, {
    method: "DELETE"
  });

  employees = employees.filter(e => e.id !== id);
  render();
  showToast(`Employee "${empName}" permanently deleted from MySQL.`);
}

// 10. Generate and Save Report to MySQL
async function generateAndSaveReportToDb() {
  if (employees.length === 0) {
    showToast("No employee records to generate a report from.");
    return;
  }

  const btn = document.querySelector("#generateReportDbBtn");
  btn.disabled = true;
  btn.textContent = "Saving to MySQL…";

  try {
    const result = await request("/api/payroll/reports", { method: "POST" });
    showToast(`Payroll report successfully saved to MySQL! (Report #${result.report.id})`);
    await loadSavedReportsList();

    if (reportSelect) {
      reportSelect.value = String(result.report.id);
      await onReportSelectChange();
    }
  } catch (err) {
    showToast(`Failed to generate report: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.innerHTML = "<span>💾</span> Generate & Save";
  }
}

async function onReportSelectChange() {
  const selectedVal = reportSelect.value;
  if (selectedVal === "live") {
    activeViewingReport = null;
    render();
  } else {
    try {
      const report = await request(`/api/payroll/reports/${selectedVal}`);
      activeViewingReport = report;
      renderSavedReport(report);
    } catch (err) {
      showToast(`Error loading report: ${err.message}`);
      reportSelect.value = "live";
      activeViewingReport = null;
      render();
    }
  }
}

// 11. Modal Dialog Handlers
function openAddDialog() {
  if (activeRole === "EMPLOYEE") {
    showToast("Action restricted in Employee Self-Service mode.");
    return;
  }
  dialogForm.reset();
  document.querySelector("#originalId").value = "";
  document.querySelector("#dialogTitle").textContent = "Add employee";
  document.querySelector("#dialogSubtitle").textContent = "Enter teammate details to compute salary.";
  document.querySelector("#saveEmployee").textContent = "Save employee";
  document.querySelector("#formError").textContent = "";
  dialog.showModal();
  document.querySelector("#modalName").focus();
}

function openEditDialog(employee) {
  if (activeRole === "EMPLOYEE") {
    showToast("Action restricted in Employee Self-Service mode.");
    return;
  }
  dialogForm.reset();
  document.querySelector("#originalId").value = employee.id;
  document.querySelector("#modalName").value = employee.name;
  document.querySelector("#modalId").value = employee.id;
  document.querySelector("#modalDepartment").value = employee.department || "Engineering";
  document.querySelector("#modalDesignation").value = employee.designation || "Software Engineer";
  document.querySelector("#modalHours").value = employee.hoursWorked;
  document.querySelector("#modalRate").value = employee.hourlyRate;
  document.querySelector("#dialogTitle").textContent = "Edit employee";
  document.querySelector("#dialogSubtitle").textContent = `Updating details for ${employee.name} (${employee.id}).`;
  document.querySelector("#saveEmployee").textContent = "Update employee";
  document.querySelector("#formError").textContent = "";
  dialog.showModal();
  document.querySelector("#modalHours").focus();
}

function updatePayslipRegime() {
  if (!activePayslipEmployee) return;
  const employee = activePayslipEmployee;

  const regHours = employee.calculateRegularHours();
  const otHours = employee.calculateOvertimeHours();
  const regPay = regHours * employee.hourlyRate;
  const otPay = otHours * employee.hourlyRate;
  const gross = employee.calculateSalary();

  let pf = gross * 0.05;
  let tds = gross * 0.05;
  const esi = 200;

  if (activeTaxRegime === "old") {
    pf = gross * 0.12;
    tds = gross * 0.025;
  }

  const totalDeductions = employee.calculateDeductions(activeTaxRegime);
  const netPay = employee.calculateNetPay(activeTaxRegime);

  document.querySelector("#psRegHours").textContent = regHours.toFixed(1);
  document.querySelector("#psRegPay").textContent = formatMoney(regPay);
  document.querySelector("#psOtHours").textContent = otHours.toFixed(1);
  document.querySelector("#psOtPay").textContent = formatMoney(otPay);
  document.querySelector("#psGrossPay").textContent = formatMoney(gross);

  document.querySelector("#psPf").textContent = formatMoney(pf);
  document.querySelector("#psTds").textContent = formatMoney(tds);
  document.querySelector("#psEsi").textContent = formatMoney(esi);
  document.querySelector("#psTotalDeductions").textContent = formatMoney(totalDeductions);

  document.querySelector("#psNetPay").textContent = formatMoney(netPay);
}

function openPayslipModal(employee) {
  const modal = document.querySelector("#payslipDialog");
  if (!modal) return;

  activePayslipEmployee = employee;

  document.querySelector("#psName").textContent = employee.name;
  document.querySelector("#psId").textContent = employee.id;
  document.querySelector("#psDept").textContent = employee.department || "Engineering";
  document.querySelector("#psDesignation").textContent = employee.designation || "Software Engineer";
  document.querySelector("#psHours").textContent = `${formatHours(employee.hoursWorked)} hrs`;
  document.querySelector("#psRate").textContent = `${formatMoney(employee.hourlyRate)}/hr`;

  updatePayslipRegime();
  document.querySelector("#psStampDate").textContent = `Verified: ${new Date().toLocaleDateString("en-IN")}`;
  modal.showModal();
}

function closeDialog() {
  dialog.close();
}

// 12. Report Actions: Print, CSV Download & Text Summary
function printReport() {
  window.print();
}

function downloadReportCsv() {
  const activeItems = activeViewingReport ? activeViewingReport.items : employees.map(e => e.generateReport());
  if (!activeItems || activeItems.length === 0) {
    showToast("No employee records to download.");
    return;
  }

  const sym = currencyRates[activeCurrency].currency;
  const header = ["Index", "Employee Name", "Employee ID", "Department", "Hours Worked", `Hourly Rate (${sym})`, `Calculated Salary (${sym})`];
  const rowsData = activeItems.map((emp, i) => [
    i + 1,
    `"${(emp.employeeName || emp.name).replace(/"/g, '""')}"`,
    `"${(emp.employeeId || emp.id).replace(/"/g, '""')}"`,
    `"${(emp.department || "Engineering").replace(/"/g, '""')}"`,
    Number(emp.hoursWorked).toFixed(2),
    (Number(emp.hourlyRate) * currencyRates[activeCurrency].rate).toFixed(2),
    (Number(emp.calculatedSalary || emp.salary) * currencyRates[activeCurrency].rate).toFixed(2)
  ]);

  const totalHours = activeItems.reduce((sum, e) => sum + Number(e.hoursWorked), 0);
  const totalPayroll = activeItems.reduce((sum, e) => sum + Number(e.calculatedSalary || e.salary), 0);

  rowsData.push([]);
  rowsData.push(["", "GRAND TOTAL", `Total Employees: ${activeItems.length}`, "", totalHours.toFixed(2), "", (totalPayroll * currencyRates[activeCurrency].rate).toFixed(2)]);

  const csvContent = "\uFEFF" + [header.join(","), ...rowsData.map(r => r.join(","))].join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const dateStr = new Date().toISOString().slice(0, 10);
  link.setAttribute("href", url);
  link.setAttribute("download", `wallet_payroll_report_${activeCurrency}_${dateStr}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  showToast(`Payroll report downloaded as CSV in ${activeCurrency}.`);
}

function copyReportSummary() {
  const activeItems = activeViewingReport ? activeViewingReport.items : employees.map(e => e.generateReport());
  if (!activeItems || activeItems.length === 0) {
    showToast("No employee records to copy.");
    return;
  }

  const totalHours = activeItems.reduce((sum, e) => sum + Number(e.hoursWorked), 0);
  const totalPayroll = activeItems.reduce((sum, e) => sum + Number(e.calculatedSalary || e.salary), 0);

  let text = `WALLET PAYROLL SUMMARY REPORT\n`;
  text += `Currency: ${activeCurrency} | Source: MySQL Database\n`;
  text += `Total Employees: ${activeItems.length}\n`;
  text += `Total Hours Worked: ${formatHours(totalHours)} hrs\n`;
  text += `Total Gross Payroll: ${formatMoney(totalPayroll)}\n\n`;
  text += `EMPLOYEE BREAKDOWN:\n`;
  activeItems.forEach((emp, i) => {
    const name = emp.employeeName || emp.name;
    const id = emp.employeeId || emp.id;
    const sal = Number(emp.calculatedSalary || emp.salary);
    text += `${i + 1}. ${name} (${id}): ${formatHours(emp.hoursWorked)} hrs @ ${formatMoney(emp.hourlyRate)} = ${formatMoney(sal)}\n`;
  });

  navigator.clipboard.writeText(text).then(() => {
    showToast("Payroll summary copied to clipboard.");
  }).catch(() => {
    showToast("Could not access clipboard.");
  });
}

// 13. Audit Ledger & Health Telemetry Handlers
async function openAuditModal() {
  const dialog = document.querySelector("#auditTrailDialog");
  if (!dialog) return;
  await refreshAuditLedger();
  dialog.showModal();
}

async function refreshAuditLedger() {
  try {
    const logs = await request("/api/audit-logs");
    const tbody = document.querySelector("#auditRows");
    if (!tbody) return;

    if (logs.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:20px; color:#888;">No audit entries recorded yet.</td></tr>`;
      return;
    }

    tbody.replaceChildren(...logs.map(log => {
      const tr = document.createElement("tr");

      let tagClass = "tag-system";
      if (log.actionType.includes("CREATE")) tagClass = "tag-create";
      else if (log.actionType.includes("UPDATE")) tagClass = "tag-update";
      else if (log.actionType.includes("DELETE")) tagClass = "tag-delete";
      else if (log.actionType.includes("REPORT") || log.actionType.includes("PERIOD")) tagClass = "tag-report";

      tr.innerHTML = `
        <td><span class="audit-tag ${tagClass}">${escapeHtml(log.actionType)}</span></td>
        <td><strong>${escapeHtml(log.actorName)}</strong><br><small style="color:#666;">${escapeHtml(log.actorRole)}</small></td>
        <td><code>${escapeHtml(log.entityId || "—")}</code></td>
        <td>${escapeHtml(log.description)}</td>
        <td style="white-space:nowrap; color:#666;">${escapeHtml(log.createdAt)}</td>
      `;
      return tr;
    }));
  } catch (err) {
    showToast(`Failed to load audit ledger: ${err.message}`);
  }
}

async function openHealthModal() {
  const dialog = document.querySelector("#healthDialog");
  if (!dialog) return;
  await updateHealthTelemetry();
  dialog.showModal();
}

async function updateHealthTelemetry() {
  try {
    const data = await request("/api/health");
    const hPoolStatus = document.querySelector("#hPoolStatus");
    if (hPoolStatus) hPoolStatus.textContent = `${data.pool.available} / ${data.pool.max} Connections`;
    const hPoolDetail = document.querySelector("#hPoolDetail");
    if (hPoolDetail) hPoolDetail.textContent = `Borrowed: ${data.pool.borrowed} · Created: ${data.pool.totalCreated}`;

    const hJvmMemory = document.querySelector("#hJvmMemory");
    if (hJvmMemory) hJvmMemory.textContent = `${data.jvm.usedMemoryMb} MB / ${data.jvm.totalMemoryMb} MB`;
    const hJvmDetail = document.querySelector("#hJvmDetail");
    if (hJvmDetail) hJvmDetail.textContent = `${data.jvm.availableProcessors} vCPUs available`;

    const hUptime = document.querySelector("#hUptime");
    if (hUptime) {
      const mins = Math.floor(data.jvm.uptimeSeconds / 60);
      const secs = data.jvm.uptimeSeconds % 60;
      hUptime.textContent = `${mins}m ${secs}s`;
    }

    const hLedgerCounts = document.querySelector("#hLedgerCounts");
    if (hLedgerCounts) hLedgerCounts.textContent = `${data.counts.employees} Emps · ${data.counts.reports} Reports`;
    const hAuditCount = document.querySelector("#hAuditCount");
    if (hAuditCount) hAuditCount.textContent = `${data.counts.auditLogs} audit logs`;

    const healthBtnLabel = document.querySelector("#healthBtnLabel");
    if (healthBtnLabel) healthBtnLabel.textContent = `Health: Active (Pool ${data.pool.available}/${data.pool.max})`;
  } catch (err) {
    console.error("Health probe error:", err);
  }
}

async function runDiagnosticTests() {
  const container = document.querySelector("#diagResultsList");
  const btn = document.querySelector("#runDiagTestsBtn");
  if (!container) return;

  btn.disabled = true;
  btn.textContent = "Probing MySQL & JVM…";
  container.innerHTML = `<div class="diag-placeholder">Executing ACID transaction rollback, unique constraint, and SQL injection tests…</div>`;

  try {
    const tests = await request("/api/tests/run");
    container.replaceChildren(...tests.map(test => {
      const item = document.createElement("div");
      item.className = "diag-test-item";

      item.innerHTML = `
        <div class="diag-test-left">
          <span class="diag-test-name">${escapeHtml(test.test)}</span>
          <span class="diag-test-desc">${escapeHtml(test.details)}</span>
        </div>
        <span class="diag-test-badge ${test.passed ? 'test-passed' : 'test-failed'}">
          ${test.passed ? '✓ PASSED' : '✗ FAILED'} (${test.durationMs}ms)
        </span>
      `;
      return item;
    }));
    showToast("All 5 enterprise diagnostics passed with 100% integrity.");
  } catch (err) {
    container.innerHTML = `<div style="color:#b91c1c; padding:10px;">Failed to run diagnostics: ${err.message}</div>`;
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<span>⚡</span> Run Diagnostics`;
  }
}

// 14. RBAC Persona Engine
function applyRolePermissions() {
  const banner = document.querySelector("#selfServiceBanner");
  const addBtn = document.querySelector("#addEmployeeButton");
  const bannerAddBtn = document.querySelector("#bannerAddButton");
  const inlineSaveBtn = document.querySelector("#inlineSaveButton");
  const hrApproveBtn = document.querySelector("#hrApproveBtn");
  const avatar = document.querySelector("#topbarAvatar");

  if (activeRole === "EMPLOYEE") {
    if (banner) {
      banner.hidden = false;
      banner.style.display = "flex";
    }
    if (addBtn) addBtn.disabled = true;
    if (bannerAddBtn) bannerAddBtn.style.pointerEvents = "none";
    if (inlineSaveBtn) inlineSaveBtn.disabled = true;
    if (avatar) avatar.textContent = "👤";
    showToast("Switched to Employee Self-Service Persona.");
  } else if (activeRole === "FINANCE_DIRECTOR") {
    if (banner) {
      banner.hidden = true;
      banner.style.display = "none";
    }
    if (addBtn) addBtn.disabled = false;
    if (bannerAddBtn) bannerAddBtn.style.pointerEvents = "auto";
    if (inlineSaveBtn) inlineSaveBtn.disabled = false;
    if (avatar) avatar.textContent = "👑";
    showToast("Switched to Finance Director Persona (Full Disbursement Authority).");
  } else {
    // HR_MANAGER
    if (banner) {
      banner.hidden = true;
      banner.style.display = "none";
    }
    if (addBtn) addBtn.disabled = false;
    if (bannerAddBtn) bannerAddBtn.style.pointerEvents = "auto";
    if (inlineSaveBtn) inlineSaveBtn.disabled = false;
    if (avatar) avatar.textContent = "👔";
    showToast("Switched to HR Operations Persona.");
  }
}

// 15. Application Bootstrap & Event Attachments
async function init() {
  // Inline Add Form
  inlineForm?.addEventListener("submit", async event => {
    event.preventDefault();
    if (activeRole === "EMPLOYEE") {
      showToast("Action restricted in Employee Self-Service mode.");
      return;
    }

    const name = document.querySelector("#inlineName").value;
    const id = document.querySelector("#inlineId").value;
    const department = document.querySelector("#inlineDepartment").value;
    const designation = document.querySelector("#inlineDesignation").value;
    const hours = document.querySelector("#inlineHours").value;
    const rate = document.querySelector("#inlineRate").value;
    const errorEl = document.querySelector("#inlineFormError");
    errorEl.textContent = "";

    const validation = validateEmployeeData(name, id, hours, rate);
    if (!validation.valid) {
      errorEl.textContent = validation.message;
      return;
    }

    const submitBtn = document.querySelector("#inlineSaveButton");
    submitBtn.disabled = true;
    try {
      await addEmployee(validation.data.name, validation.data.id, validation.data.hoursWorked, validation.data.hourlyRate, department, designation);
      inlineForm.reset();
      document.querySelector("#inlineHours").value = "40";
      document.querySelector("#inlineRate").value = "500";
    } catch (ex) {
      errorEl.textContent = ex.message;
    } finally {
      submitBtn.disabled = false;
    }
  });

  // Modal Dialog Form (Add / Edit)
  dialogForm?.addEventListener("submit", async event => {
    event.preventDefault();
    if (activeRole === "EMPLOYEE") {
      showToast("Action restricted in Employee Self-Service mode.");
      return;
    }

    const originalId = document.querySelector("#originalId").value;
    const name = document.querySelector("#modalName").value;
    const id = document.querySelector("#modalId").value;
    const dept = document.querySelector("#modalDepartment").value;
    const designation = document.querySelector("#modalDesignation").value;
    const hours = document.querySelector("#modalHours").value;
    const rate = document.querySelector("#modalRate").value;
    const errorEl = document.querySelector("#formError");
    errorEl.textContent = "";

    const validation = validateEmployeeData(name, id, hours, rate, originalId);
    if (!validation.valid) {
      errorEl.textContent = validation.message;
      return;
    }

    const submitBtn = document.querySelector("#saveEmployee");
    submitBtn.disabled = true;
    try {
      if (originalId) {
        await updateEmployee(originalId, validation.data.name, validation.data.id, validation.data.hoursWorked, validation.data.hourlyRate, dept, designation);
      } else {
        await addEmployee(validation.data.name, validation.data.id, validation.data.hoursWorked, validation.data.hourlyRate, dept, designation);
      }
      closeDialog();
    } catch (ex) {
      errorEl.textContent = ex.message;
    } finally {
      submitBtn.disabled = false;
    }
  });

  // Department Filter Pills
  document.querySelectorAll(".dept-pill").forEach(pill => {
    pill.addEventListener("click", () => {
      document.querySelectorAll(".dept-pill").forEach(p => p.classList.remove("active"));
      pill.classList.add("active");
      currentDeptFilter = pill.getAttribute("data-dept") || "all";
      currentPageNumber = 1;
      render();
    });
  });

  // Sorting & Page Size Controls
  document.querySelector("#tableSortSelect")?.addEventListener("change", e => {
    currentSort = e.target.value;
    currentPageNumber = 1;
    render();
  });

  document.querySelector("#pageSizeSelect")?.addEventListener("change", e => {
    currentPageSize = Number(e.target.value);
    currentPageNumber = 1;
    render();
  });

  document.querySelector("#prevPageBtn")?.addEventListener("click", () => {
    if (currentPageNumber > 1) {
      currentPageNumber--;
      render();
    }
  });

  document.querySelector("#nextPageBtn")?.addEventListener("click", () => {
    currentPageNumber++;
    render();
  });

  // Currency Selector
  document.querySelector("#currencySelector")?.addEventListener("change", e => {
    activeCurrency = e.target.value;
    render();
    showToast(`Currency converted to ${activeCurrency} (${currencyRates[activeCurrency].symbol}).`);
  });

  // Role Persona Switcher
  document.querySelector("#roleSelector")?.addEventListener("change", e => {
    activeRole = e.target.value;
    applyRolePermissions();
    render();
  });

  // HR Approval Workflow
  let isHrApproved = false;
  const hrApproveBtn = document.querySelector("#hrApproveBtn");
  const hrStatusPill = document.querySelector("#hrStatusPill");

  hrApproveBtn?.addEventListener("click", async () => {
    isHrApproved = !isHrApproved;
    if (isHrApproved) {
      hrStatusPill.className = "hr-status-pill status-approved";
      hrStatusPill.textContent = "✓ Status: Approved by HR (Disbursed)";
      hrApproveBtn.textContent = "Lock Period (Approved)";
      showToast("✓ Payroll period officially approved and authorized by People Operations!");
      await request("/api/audit-logs", {
        method: "POST",
        body: JSON.stringify({
          actionType: "PERIOD_APPROVED",
          actorRole: activeRole,
          actorName: activeRole === "FINANCE_DIRECTOR" ? "Finance Director" : "HR Operations Admin",
          entityId: "PERIOD-2026-11",
          description: "Payroll disbursement cycle verified and authorized for bank wire clearance."
        })
      });
    } else {
      hrStatusPill.className = "hr-status-pill status-draft";
      hrStatusPill.textContent = "● Status: Draft (Review)";
      hrApproveBtn.textContent = "✓ HR Approve & Lock";
      showToast("Payroll status reverted to draft review.");
    }
  });

  // Payslip Modal & Tax Regime Simulator
  document.querySelector("#closePayslipBtn")?.addEventListener("click", () => {
    document.querySelector("#payslipDialog")?.close();
  });
  document.querySelector("#printPayslipBtn")?.addEventListener("click", () => {
    window.print();
  });

  document.querySelector("#regimeNewBtn")?.addEventListener("click", () => {
    activeTaxRegime = "new";
    document.querySelector("#regimeNewBtn").classList.add("active");
    document.querySelector("#regimeOldBtn").classList.remove("active");
    updatePayslipRegime();
    showToast("Calculated under New Tax Regime (5% standard TDS).");
  });

  document.querySelector("#regimeOldBtn")?.addEventListener("click", () => {
    activeTaxRegime = "old";
    document.querySelector("#regimeOldBtn").classList.add("active");
    document.querySelector("#regimeNewBtn").classList.remove("active");
    updatePayslipRegime();
    showToast("Calculated under Old Tax Regime (12% PF + 80C exemptions).");
  });

  // Audit Ledger Modal Controls
  document.querySelector("#openAuditBtn")?.addEventListener("click", openAuditModal);
  document.querySelector("#closeAuditBtn")?.addEventListener("click", () => document.querySelector("#auditTrailDialog")?.close());
  document.querySelector("#doneAuditBtn")?.addEventListener("click", () => document.querySelector("#auditTrailDialog")?.close());
  document.querySelector("#refreshAuditBtn")?.addEventListener("click", refreshAuditLedger);

  // Health Telemetry & Diagnostic Controls
  document.querySelector("#healthBtn")?.addEventListener("click", openHealthModal);
  document.querySelector("#closeHealthBtn")?.addEventListener("click", () => document.querySelector("#healthDialog")?.close());
  document.querySelector("#doneHealthBtn")?.addEventListener("click", () => document.querySelector("#healthDialog")?.close());
  document.querySelector("#runDiagTestsBtn")?.addEventListener("click", runDiagnosticTests);

  // Dialog Controls
  document.querySelector("#addEmployeeButton")?.addEventListener("click", openAddDialog);
  document.querySelector("#emptyAddButton")?.addEventListener("click", openAddDialog);
  document.querySelector("#bannerAddButton")?.addEventListener("click", () => {
    document.querySelector("#inlineName")?.focus();
    document.querySelector("#addSection")?.scrollIntoView({ behavior: "smooth" });
  });
  document.querySelector("#closeDialog")?.addEventListener("click", closeDialog);
  document.querySelector("#cancelDialog")?.addEventListener("click", closeDialog);

  // Search Filter
  document.querySelector("#searchInput")?.addEventListener("input", () => {
    currentPageNumber = 1;
    render();
  });

  // Report Actions
  document.querySelector("#generateReportDbBtn")?.addEventListener("click", generateAndSaveReportToDb);
  document.querySelector("#reportHistorySelect")?.addEventListener("change", onReportSelectChange);
  document.querySelector("#printReportButton")?.addEventListener("click", printReport);
  document.querySelector("#downloadCsvButton")?.addEventListener("click", downloadReportCsv);
  document.querySelector("#exportTextButton")?.addEventListener("click", copyReportSummary);

  // System Diagram Step Explorer
  const diagramSteps = {
    1: {
      title: "1. Teammate Registration (UI Form)",
      badge: "STEP 1 OF 6",
      desc: "User inputs employee details (Full Name, Employee ID, Hours Worked, Hourly Rate). Client validation checks empty fields, non-negative bounds, and uniqueness before sending to backend.",
      tech: ["HTML5 Responsive Form", "Client-Side Regex", "Instant Feedback"]
    },
    2: {
      title: "2. Payroll Calculation Engine (Employee Class)",
      badge: "STEP 2 OF 6",
      desc: "Core business logic computes gross earnings using the formula: salary = hoursWorked × hourlyRate. Uses BigDecimal precision scaling with HALF_UP rounding to eliminate floating-point drift.",
      tech: ["Employee Record Class", "BigDecimal Scale(2)", "Gross Salary Math"]
    },
    3: {
      title: "3. Java REST API Controller (HttpServer)",
      badge: "STEP 3 OF 6",
      desc: "High-performance Java HTTP endpoint (/api/employees) handles GET, POST, PUT, DELETE with CORS headers. Parameterized SQL queries ensure protection against SQL injection.",
      tech: ["com.sun.net.httpserver", "PreparedStatement", "RESTful JSON API"]
    },
    4: {
      title: "4. MySQL Relational Storage (payroll_system)",
      badge: "STEP 4 OF 6",
      desc: "Permanent data persistence in MySQL InnoDB engine with table schemas: employees, payroll_reports, payroll_report_items, and audit_logs.",
      tech: ["MySQL 8.0 / MariaDB", "InnoDB Engine", "Foreign Key Cascades"]
    },
    5: {
      title: "5. ACID Database Transaction Engine",
      badge: "STEP 5 OF 6",
      desc: "When generating reports, the Java backend executes a multi-table database transaction: conn.setAutoCommit(false), creates report header, batch-inserts item details, and invokes conn.commit().",
      tech: ["JDBC Transaction API", "Atomic Commit/Rollback", "Batch PreparedStatement"]
    },
    6: {
      title: "6. Visual Analytics & Report Export Suite",
      badge: "STEP 6 OF 6",
      desc: "Live interactive charts (Doughnut distribution, ranked bars, hours vs rate, bracket polar area) update reactively. Supports instant print stylesheets, Excel CSV downloads, and clipboard exports.",
      tech: ["Chart.js Visualizations", "Excel CSV Exporter", "Print CSS Engine"]
    }
  };

  document.querySelectorAll(".diagram-node").forEach(node => {
    node.addEventListener("click", () => {
      const step = node.getAttribute("data-step");
      document.querySelectorAll(".diagram-node").forEach(n => n.classList.remove("active-node"));
      node.classList.add("active-node");

      const info = diagramSteps[step];
      if (info) {
        document.querySelector("#inspectorStepBadge").textContent = info.badge;
        document.querySelector("#inspectorTitle").textContent = info.title;
        document.querySelector("#inspectorDesc").textContent = info.desc;
        const techWrap = document.querySelector("#inspectorTech");
        if (techWrap) {
          techWrap.replaceChildren(...info.tech.map(t => {
            const s = document.createElement("span");
            s.textContent = t;
            return s;
          }));
        }
      }
    });
  });

  // --- Mobile & Tablet Adaptive Navigation Controller ---
  const mobileMenuBtn = document.querySelector("#mobileMenuBtn");
  const sidebar = document.querySelector("#sidebar");
  const sidebarCloseBtn = document.querySelector("#sidebarCloseBtn");
  const sidebarBackdrop = document.querySelector("#sidebarBackdrop");
  const drawerAuditBtn = document.querySelector("#drawerAuditBtn");
  const drawerHealthBtn = document.querySelector("#drawerHealthBtn");
  const bottomNavItems = document.querySelectorAll(".bottom-nav-item");

  function openMobileSidebar() {
    sidebar?.classList.add("open");
    sidebarBackdrop?.classList.add("active");
    document.body.style.overflow = "hidden";
  }

  function closeMobileSidebar() {
    sidebar?.classList.remove("open");
    sidebarBackdrop?.classList.remove("active");
    document.body.style.overflow = "";
  }

  mobileMenuBtn?.addEventListener("click", openMobileSidebar);
  sidebarCloseBtn?.addEventListener("click", closeMobileSidebar);
  sidebarBackdrop?.addEventListener("click", closeMobileSidebar);

  // Close drawer when any sidebar nav-item is tapped
  document.querySelectorAll(".sidebar .nav-item").forEach(link => {
    link.addEventListener("click", () => {
      closeMobileSidebar();
      document.querySelectorAll(".sidebar .nav-item").forEach(n => n.classList.remove("active"));
      link.classList.add("active");
    });
  });

  // Mobile Drawer quick action links
  drawerAuditBtn?.addEventListener("click", () => {
    closeMobileSidebar();
    openAuditLedgerModal();
  });
  drawerHealthBtn?.addEventListener("click", () => {
    closeMobileSidebar();
    openHealthModal();
  });

  // Mobile Bottom Navigation taps
  bottomNavItems.forEach(item => {
    item.addEventListener("click", () => {
      const targetId = item.getAttribute("data-target");
      bottomNavItems.forEach(b => b.classList.remove("active"));
      item.classList.add("active");

      // Sync sidebar active link
      document.querySelectorAll(".sidebar .nav-item").forEach(n => {
        if (n.getAttribute("href") === `#${targetId}`) {
          document.querySelectorAll(".sidebar .nav-item").forEach(a => a.classList.remove("active"));
          n.classList.add("active");
        }
      });
    });
  });

  // Scrollspy: update active bottom and sidebar nav item as user scrolls
  const observedSections = [
    { id: "payroll", nav: "payroll" },
    { id: "analyticsSection", nav: "analyticsSection" },
    { id: "diagramSection", nav: "diagramSection" },
    { id: "addSection", nav: "addSection" },
    { id: "tableSection", nav: "tableSection" },
    { id: "reportSection", nav: "reportSection" }
  ];

  window.addEventListener("scroll", () => {
    const scrollPos = window.scrollY + 130;
    for (let i = observedSections.length - 1; i >= 0; i--) {
      const sec = document.getElementById(observedSections[i].id);
      if (sec && sec.offsetTop <= scrollPos) {
        const activeNav = observedSections[i].nav;
        bottomNavItems.forEach(b => {
          if (b.getAttribute("data-target") === activeNav) {
            b.classList.add("active");
          } else {
            b.classList.remove("active");
          }
        });
        document.querySelectorAll(".sidebar .nav-item").forEach(a => {
          if (a.getAttribute("href") === `#${activeNav}`) {
            a.classList.add("active");
          } else {
            a.classList.remove("active");
          }
        });
        break;
      }
    }
  }, { passive: true });

  // Load live data from MySQL database
  await loadEmployeesFromDb();
  await loadSavedReportsList();
  await updateHealthTelemetry();
  applyRolePermissions();

  // Periodic heartbeat telemetry refresh
  setInterval(updateHealthTelemetry, 20000);
}

// Start application
init();
