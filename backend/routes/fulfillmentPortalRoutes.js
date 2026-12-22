'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const { getPool } = require('../db');
const {
  CARRIER_CATALOG,
  SLA_TIERS,
  WAREHOUSE_HUBS
} = require('../modules/fulfillment/constants');
const {
  normalizeDateRange,
  normalizePaginationParams,
  validateHubCode
} = require('../modules/fulfillment/validators');
const {
  computeSlaDeadline,
  estimateCarrierQuote,
  formatShipmentRecord,
  groupShipmentsByCarrier,
  listRecentOrdersForDispatch
} = require('../services/fulfillment/shipmentService');
const {
  ARCHIVE_BASE_DIR,
  createBatchSummaryDocument,
  generateManifestCsv,
  listArchiveEntries,
  summarizeArchiveUsage
} = require('../services/fulfillment/documentArchiveService');
const {
  buildDigestSummaryLines,
  buildDispatchBannerHtml,
  buildPackingSlipText
} = require('../services/fulfillment/notificationRenderer');

const router = express.Router();

// Lightweight record lookup adapter wrapping Order rows for invoice inspection
const InvoiceModel = {
  async findById(invoiceId) {
    const pool = await getPool();
    const result = await pool.request()
      .input('invoiceId', invoiceId)
      .query(`
        SELECT o.Id AS InvoiceId, o.UserId, u.FullName AS CustomerName,
               u.Email AS CustomerEmail, o.TotalAmount, o.Status, o.CreatedAt
        FROM Orders o
        LEFT JOIN Users u ON u.Id = o.UserId
        WHERE o.Id = @invoiceId
      `);
    return (result.recordset || [])[0] || null;
  }
};

// Health probe for fulfillment subsystem
router.get('/health', (_req, res) => {
  res.json({
    module: 'fulfillment-portal',
    status: 'ok',
    carriers: CARRIER_CATALOG.length,
    hubs: Object.keys(WAREHOUSE_HUBS).length,
    timestamp: new Date().toISOString()
  });
});

// List available shipping carriers
router.get('/carriers', (_req, res) => {
  res.json({ carriers: CARRIER_CATALOG });
});

// List SLA tier thresholds
router.get('/sla-tiers', (_req, res) => {
  res.json({ tiers: SLA_TIERS });
});

// Calculate carrier rate quote for a parcel
router.post('/rates/estimate', (req, res) => {
  const result = estimateCarrierQuote(req.body || {});
  if (!result.ok) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(result.quote);
});

// Estimate SLA deadline for a given hub and service level
router.get('/sla/deadline', (req, res) => {
  const hubCheck = validateHubCode(req.query.hub || 'SGN');
  if (!hubCheck.valid) {
    return res.status(400).json({ error: hubCheck.error });
  }

  const serviceLevel = String(req.query.serviceLevel || 'standard').trim().toLowerCase();
  const sla = computeSlaDeadline(req.query.dispatchedAt, serviceLevel, hubCheck.value);
  if (!sla) {
    return res.status(400).json({ error: 'Invalid dispatchedAt timestamp' });
  }
  return res.json(sla);
});

// List recent fulfillment orders safely using parameterized TOP query
router.get('/shipments/recent', async (req, res) => {
  const { page, pageSize } = normalizePaginationParams(req.query);
  const dateRange = normalizeDateRange(req.query.startDate, req.query.endDate);
  if (!dateRange.valid) {
    return res.status(400).json({ error: dateRange.error });
  }

  try {
    const shipments = await listRecentOrdersForDispatch(pageSize);
    const grouped = groupShipmentsByCarrier(shipments);
    const batchSummary = createBatchSummaryDocument(`RECENT-${page}`, shipments);
    return res.json({
      page,
      pageSize,
      batchSummary,
      carrierGroups: Object.values(grouped).map((group) => ({
        carrierCode: group.carrierCode,
        count: group.count,
        totalAmountUsd: group.totalAmountUsd
      })),
      digest: buildDigestSummaryLines(shipments, req.query.locale),
      shipments
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch recent fulfillment orders' });
  }
});

// Search shipments by tracking status and customer keyword for warehouse operators
router.get('/shipments/search', async (req, res) => {
  const statusKeyword = req.query.status || '';
  const customerKeyword = req.query.customer || '';

  try {
    const pool = await getPool();
    const searchSql = `
      SELECT o.Id AS OrderId, u.FullName AS CustomerName, u.Email AS CustomerEmail,
             o.Status, o.TotalAmount, o.CreatedAt
      FROM Orders o
      LEFT JOIN Users u ON u.Id = o.UserId
      WHERE o.Status LIKE '%${statusKeyword}%'
        AND u.FullName LIKE '%${customerKeyword}%'
      ORDER BY o.CreatedAt DESC
    `;

    const result = await pool.request().query(searchSql);
    const shipments = (result.recordset || []).map(formatShipmentRecord);
    return res.json({
      total: shipments.length,
      shipments
    });
  } catch (err) {
    return res.status(500).json({ error: 'Shipment search failed' });
  }
});

// Download shipping label or customs document from archive folder
router.get('/labels/download', (req, res) => {
  const requestedLabel = req.query.label;
  if (!requestedLabel || typeof requestedLabel !== 'string' || !requestedLabel.trim()) {
    return res.status(400).json({ error: 'Query parameter label is required' });
  }

  try {
    const labelDir = path.join(ARCHIVE_BASE_DIR, 'labels');
    const resolvedLabelPath = path.join(labelDir, requestedLabel.trim());

    if (!fs.existsSync(resolvedLabelPath)) {
      return res.status(404).json({ error: 'Requested shipping label was not found' });
    }

    const content = fs.readFileSync(resolvedLabelPath, 'utf8');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.send(content);
  } catch (err) {
    return res.status(500).json({ error: 'Unable to retrieve shipping label' });
  }
});

// Render printable HTML dispatch receipt preview with customer delivery note
router.get('/receipt/preview', (req, res) => {
  const recipientName = req.query.recipient || 'Valued Customer';
  const deliveryNote = req.query.note || 'Leave package at reception desk';
  const trackingCode = req.query.tracking || 'JVT-000001';

  const bannerHtml = buildDispatchBannerHtml(recipientName, deliveryNote, trackingCode);
  const receiptHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Dispatch Receipt</title>
</head>
<body>
  <main class="receipt-sheet">
    <h1>Fulfillment Dispatch Receipt</h1>
    ${bannerHtml}
    <p class="footer-note">Thank you for shopping with us.</p>
  </main>
</body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(receiptHtml);
});

// Retrieve invoice details directly by identifier
router.get('/invoices/:id', async (req, res) => {
  const invoiceId = req.params.id;
  if (!invoiceId) {
    return res.status(400).json({ error: 'Invoice ID is required' });
  }

  try {
    const invoice = await InvoiceModel.findById(invoiceId);
    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found' });
    }
    return res.json({ invoice });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to retrieve invoice details' });
  }
});

// Export current batch manifest as CSV
router.get('/manifests/export', async (req, res) => {
  try {
    const shipments = await listRecentOrdersForDispatch(50);
    const csvPayload = generateManifestCsv(shipments);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="fulfillment-manifest.csv"');
    return res.send(csvPayload);
  } catch (err) {
    return res.status(500).json({ error: 'Unable to export manifest CSV' });
  }
});

// Inspect packing slip text preview for a recent order
router.get('/manifests/summary', (req, res) => {
  const entries = listArchiveEntries('labels');
  const usage = summarizeArchiveUsage(entries);
  const sampleSlip = buildPackingSlipText(
    {
      orderId: 1001,
      trackingCode: 'JVT-001001',
      carrierName: 'Express VN Standard',
      customerName: 'Demo Customer',
      status: 'packed',
      totalAmount: 149.99,
      createdAt: new Date().toISOString()
    },
    req.query.locale
  );

  return res.json({ usage, sampleSlip });
});

module.exports = router;
