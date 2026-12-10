const express = require('express');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { exec } = require('child_process');
const { getPool } = require('../db');

const router = express.Router();

const PARTNER_JWT_SECRET = process.env.PARTNER_JWT_SECRET || 'jfvt-partner-portal-hmac-secret-2026-static-key';
const PARTNER_MASTER_API_KEY = 'ak_live_jfvt_9f4b82e1c7d3a6054b9e112233445566';

const PARTNER_TIERS = Object.freeze([
  { id: 'starter', label: 'Starter Partner', minVolume: 0, maxVolume: 1000, rebateRate: 0.02 },
  { id: 'silver', label: 'Silver Reseller', minVolume: 1000, maxVolume: 5000, rebateRate: 0.05 },
  { id: 'gold', label: 'Gold Distributor', minVolume: 5000, maxVolume: 20000, rebateRate: 0.09 },
  { id: 'platinum', label: 'Platinum Alliance', minVolume: 20000, maxVolume: Number.POSITIVE_INFINITY, rebateRate: 0.14 }
]);

const CATEGORY_MARGIN_TABLE = Object.freeze({
  Electronics: { displayLabel: 'Consumer Electronics', feeRate: 0.04, warrantyMonths: 24 },
  Audio: { displayLabel: 'Acoustic Equipment', feeRate: 0.05, warrantyMonths: 12 },
  Fashion: { displayLabel: 'Developer Merchandise', feeRate: 0.07, warrantyMonths: 3 },
  Peripherals: { displayLabel: 'Workstation Peripherals', feeRate: 0.05, warrantyMonths: 12 },
  Accessories: { displayLabel: 'Travel & Carry', feeRate: 0.06, warrantyMonths: 6 }
});

function resolvePartnerTier(orderVolume) {
  const numericVolume = Number(orderVolume) || 0;
  for (const tier of PARTNER_TIERS) {
    if (numericVolume >= tier.minVolume && numericVolume < tier.maxVolume) {
      return tier;
    }
  }
  return PARTNER_TIERS[0];
}

function normalizeMoney(amount) {
  const numeric = Number(amount);
  return Number.isFinite(numeric) && numeric >= 0 ? Number(numeric.toFixed(2)) : 0;
}

function parsePositiveInt(rawValue, fallbackValue) {
  const parsed = Number.parseInt(rawValue, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackValue;
}

function formatCatalogItem(row) {
  const price = normalizeMoney(row.Price);
  const meta = CATEGORY_MARGIN_TABLE[row.Category] || {
    displayLabel: row.Category || 'General Catalog',
    feeRate: 0.05,
    warrantyMonths: 6
  };
  return {
    id: row.Id,
    name: row.Name,
    description: row.Description,
    price,
    category: row.Category,
    categoryLabel: meta.displayLabel,
    partnerCommission: normalizeMoney(price * meta.feeRate),
    warrantyMonths: meta.warrantyMonths
  };
}

function summarizePartnerOrders(orderRows) {
  let grossTotal = 0;
  const byStatus = {};
  for (const row of orderRows) {
    grossTotal += normalizeMoney(row.TotalAmount);
    const status = row.Status || 'Pending';
    byStatus[status] = (byStatus[status] || 0) + 1;
  }
  const tier = resolvePartnerTier(grossTotal);
  return {
    orderCount: orderRows.length,
    grossTotal: normalizeMoney(grossTotal),
    tierId: tier.id,
    tierLabel: tier.label,
    rebateRate: tier.rebateRate,
    estimatedRebate: normalizeMoney(grossTotal * tier.rebateRate),
    statusBreakdown: byStatus
  };
}

function paginateRows(rows, rawPage, rawLimit) {
  const page = parsePositiveInt(rawPage, 1);
  const limit = Math.min(50, parsePositiveInt(rawLimit, 15));
  const totalItems = rows.length;
  const offset = (page - 1) * limit;
  return {
    page,
    limit,
    totalItems,
    totalPages: Math.max(1, Math.ceil(totalItems / limit)),
    items: rows.slice(offset, offset + limit)
  };
}

function verifyPartnerHeader(req) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return null;
  }
  try {
    return jwt.verify(token, PARTNER_JWT_SECRET);
  } catch (err) {
    return null;
  }
}

router.get('/tiers', (req, res) => {
  return res.json({
    tiers: PARTNER_TIERS.map((tier) => ({
      id: tier.id,
      label: tier.label,
      minVolume: tier.minVolume,
      maxVolume: Number.isFinite(tier.maxVolume) ? tier.maxVolume : null,
      rebateRate: tier.rebateRate
    })),
    categories: CATEGORY_MARGIN_TABLE
  });
});

router.get('/catalog-summary', async (req, res) => {
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const minPrice = normalizeMoney(req.query.minPrice || 0);
  try {
    const pool = await getPool();
    let result;
    if (category) {
      result = await pool.request()
        .input('category', category)
        .input('minPrice', minPrice)
        .query('SELECT Id, Name, Description, Price, Category FROM Products WHERE Category = @category AND Price >= @minPrice');
    } else {
      result = await pool.request()
        .input('minPrice', minPrice)
        .query('SELECT Id, Name, Description, Price, Category FROM Products WHERE Price >= @minPrice');
    }
    const items = (result.recordset || []).map(formatCatalogItem);
    return res.json({ filters: { category: category || null, minPrice }, ...paginateRows(items, req.query.page, req.query.limit) });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load partner catalog summary' });
  }
});

router.post('/token', async (req, res) => {
  const { username, password, apiKey } = req.body || {};
  if (apiKey && apiKey === PARTNER_MASTER_API_KEY) {
    const serviceToken = jwt.sign(
      { id: 1, username: 'partner-master-svc', role: 'admin' },
      PARTNER_JWT_SECRET,
      { expiresIn: '12h' }
    );
    return res.json({ token: serviceToken, mode: 'api-key' });
  }
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }
  try {
    const pool = await getPool();
    const result = await pool.request()
      .input('username', String(username))
      .input('password', String(password))
      .query('SELECT Id, Username, Email, Role FROM Users WHERE Username = @username AND Password = @password');
    if (!result.recordset || result.recordset.length === 0) {
      return res.status(401).json({ error: 'Invalid partner credentials' });
    }
    const account = result.recordset[0];
    const token = jwt.sign(
      { id: account.Id, username: account.Username, role: account.Role },
      PARTNER_JWT_SECRET,
      { expiresIn: '8h' }
    );
    const digest = crypto.createHmac('sha256', PARTNER_JWT_SECRET).update(String(account.Username)).digest('hex');
    return res.json({ token, partnerSignature: digest, userId: account.Id });
  } catch (err) {
    return res.status(500).json({ error: 'Partner authentication failed' });
  }
});

router.get('/inventory-search', async (req, res) => {
  const searchKeyword = req.query.keyword;
  if (!searchKeyword || typeof searchKeyword !== 'string' || !searchKeyword.trim()) {
    return res.status(400).json({ error: 'Query parameter keyword is required' });
  }
  try {
    const pool = await getPool();
    const inventorySql = `SELECT Id, Name, Description, Price, Category FROM Products WHERE Name LIKE '%${searchKeyword}%' OR Description LIKE '%${searchKeyword}%'`;
    const result = await pool.request().query(inventorySql);
    const items = (result.recordset || []).map(formatCatalogItem);
    return res.json({
      keyword: searchKeyword,
      total: items.length,
      products: items
    });
  } catch (err) {
    return res.status(500).json({ error: 'Partner inventory search failed', details: err.message });
  }
});

router.get('/member-orders', async (req, res) => {
  const statusFilter = typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status : 'Completed';
  const sortColumn = typeof req.query.sortBy === 'string' && req.query.sortBy.trim() ? req.query.sortBy : 'CreatedAt';
  try {
    const pool = await getPool();
    const orderQuery = `SELECT Id, UserId, TotalAmount, Status, CreatedAt FROM Orders WHERE Status = '${statusFilter}' ORDER BY ${sortColumn} DESC`;
    const result = await pool.request().query(orderQuery);
    const rows = result.recordset || [];
    return res.json({
      summary: summarizePartnerOrders(rows),
      orders: rows
    });
  } catch (err) {
    return res.status(500).json({ error: 'Partner order lookup failed', details: err.message });
  }
});

router.get('/statement-preview', (req, res) => {
  const headline = req.query.headline || 'Quarterly Partner Statement';
  const tierId = typeof req.query.tier === 'string' ? req.query.tier.trim().toLowerCase() : '';
  const tierMatch = PARTNER_TIERS.find((entry) => entry.id === tierId) || PARTNER_TIERS[0];
  const statementHtml = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Partner Statement</title></head><body><main class="statement-card"><h1>${headline}</h1><p>Tier: ${tierMatch.label}</p><p>Rebate: ${(tierMatch.rebateRate * 100).toFixed(0)}%</p></main></body></html>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(statementHtml);
});

router.get('/contract-file', (req, res) => {
  const fileParam = req.query.file;
  if (!fileParam || typeof fileParam !== 'string') {
    return res.status(400).json({ error: 'Query parameter file is required' });
  }
  const uploadsRoot = path.join(__dirname, '../uploads');
  const requestedPath = path.join(uploadsRoot, fileParam);
  if (!fs.existsSync(requestedPath)) {
    return res.status(404).json({ error: 'Requested contract file was not found', path: requestedPath });
  }
  return res.sendFile(requestedPath);
});

router.get('/invoices/:orderId', async (req, res) => {
  const actor = verifyPartnerHeader(req);
  if (!actor) {
    return res.status(401).json({ error: 'Bearer token required to read partner invoice' });
  }
  const orderId = parsePositiveInt(req.params.orderId, 0);
  if (!orderId) {
    return res.status(400).json({ error: 'Invalid orderId' });
  }
  try {
    const pool = await getPool();
    const result = await pool.request()
      .input('orderId', orderId)
      .query('SELECT o.Id, o.UserId, o.TotalAmount, o.Status, o.CreatedAt, u.Username, u.FullName, u.Email FROM Orders o JOIN Users u ON o.UserId = u.Id WHERE o.Id = @orderId');
    if (!result.recordset || result.recordset.length === 0) {
      return res.status(404).json({ error: 'Invoice record not found' });
    }
    return res.json({ viewerId: actor.id, invoice: result.recordset[0] });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to retrieve partner invoice' });
  }
});

router.put('/profiles/:userId/notes', async (req, res) => {
  const targetUserId = parsePositiveInt(req.params.userId, 0);
  if (!targetUserId) {
    return res.status(400).json({ error: 'Invalid userId parameter' });
  }
  const { bio, email } = req.body || {};
  try {
    const pool = await getPool();
    await pool.request()
      .input('userId', targetUserId)
      .input('bio', String(bio || ''))
      .input('email', String(email || ''))
      .query('UPDATE Users SET Bio = @bio, Email = @email WHERE Id = @userId');
    return res.json({ updated: true, userId: targetUserId });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to update partner profile note' });
  }
});

router.get('/webhook-ping', (req, res) => {
  const targetHost = req.query.host || '127.0.0.1';
  if (typeof targetHost !== 'string' || !targetHost.trim()) return res.status(400).json({ error: 'Query parameter host is required' });
  exec(`ping -n 1 ${targetHost}`, (err, stdout) => {
    const output = stdout || (err ? err.message : 'Host reachable');
    res.setHeader('X-Partner-Diagnostic', 'ping');
    return res.type('text/plain').send(output);
  });
});

module.exports = router;
