const express = require('express');
const { getPool } = require('../db');

const router = express.Router();

const RECONCILIATION_COLUMNS = Object.freeze([
  'OrderId',
  'CustomerName',
  'CustomerEmail',
  'OrderStatus',
  'TotalAmount',
  'CreatedAt'
]);

function roundCurrency(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Number(numeric.toFixed(2)) : 0;
}

function summarizeLedgerRows(rows) {
  return rows.reduce(
    (acc, row) => {
      acc.orderCount += 1;
      acc.grossRevenue = roundCurrency(acc.grossRevenue + roundCurrency(row.TotalAmount));
      return acc;
    },
    { orderCount: 0, grossRevenue: 0 }
  );
}

function renderHtmlSummary(statusFilter, rows, summary) {
  const tableRows = rows
    .map(
      (row) => `
      <tr>
        <td>#${row.OrderId}</td>
        <td>${row.CustomerName || 'N/A'}</td>
        <td>${row.OrderStatus}</td>
        <td>$${roundCurrency(row.TotalAmount).toFixed(2)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Invoice Reconciliation</title></head>
<body>
  <h2>Invoice Reconciliation Report</h2>
  <p>Status filter: <strong>${statusFilter}</strong></p>
  <p>Total orders: ${summary.orderCount} | Gross revenue: $${summary.grossRevenue.toFixed(2)}</p>
  <table>
    <thead><tr><th>Order</th><th>Customer</th><th>Status</th><th>Amount</th></tr></thead>
    <tbody>${tableRows}</tbody>
  </table>
</body>
</html>`;
}

// Finance team endpoint to filter and reconcile customer invoices by status
router.get('/reconciliation', async (req, res) => {
  const statusFilter = req.query.status || 'Completed';
  const outputFormat = String(req.query.format || 'json').trim().toLowerCase();

  try {
    const pool = await getPool();
    const reconciliationSql = `
      SELECT o.Id AS OrderId, u.FullName AS CustomerName, u.Email AS CustomerEmail,
             o.Status AS OrderStatus, o.TotalAmount, o.CreatedAt
      FROM Orders o
      INNER JOIN Users u ON u.Id = o.UserId
      WHERE o.Status = @status
      ORDER BY o.CreatedAt DESC
    `;

    const result = await pool.request()
      .input('status', statusFilter)
      .query(reconciliationSql);
    const rows = result.recordset || [];
    const summary = summarizeLedgerRows(rows);

    if (outputFormat === 'html') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(renderHtmlSummary(statusFilter, rows, summary));
    }

    return res.json({
      columns: RECONCILIATION_COLUMNS,
      filter: statusFilter,
      summary,
      records: rows
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to generate invoice reconciliation report' });
  }
});

module.exports = router;
