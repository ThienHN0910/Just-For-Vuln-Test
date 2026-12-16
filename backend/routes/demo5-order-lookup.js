const express = require('express');
const { getPool } = require('../db');

const router = express.Router();

const MERCHANT_TIERS = Object.freeze([
  { id: 'standard', label: 'Standard Merchant', minSpend: 0, maxSpend: 500, feeRate: 0.03 },
  { id: 'verified', label: 'Verified Merchant', minSpend: 500, maxSpend: 2500, feeRate: 0.02 },
  { id: 'enterprise', label: 'Enterprise Partner', minSpend: 2500, maxSpend: Number.POSITIVE_INFINITY, feeRate: 0.01 }
]);

function roundAmount(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? Number(numeric.toFixed(2)) : 0;
}

function resolveMerchantTier(totalSpend) {
  const spend = roundAmount(totalSpend);
  for (const tier of MERCHANT_TIERS) {
    if (spend >= tier.minSpend && spend < tier.maxSpend) {
      return tier;
    }
  }
  return MERCHANT_TIERS[0];
}

function formatMerchantItem(row) {
  const unitPrice = roundAmount(row.Price);
  const tier = resolveMerchantTier(unitPrice);
  return {
    id: row.Id,
    name: row.Name,
    description: row.Description,
    price: unitPrice,
    category: row.Category,
    processingFee: roundAmount(unitPrice * tier.feeRate),
    tierLabel: tier.label
  };
}

function buildTierBreakdown(items) {
  const counts = {};
  for (const item of items) {
    const label = item.tierLabel || 'Standard Merchant';
    counts[label] = (counts[label] || 0) + 1;
  }
  return counts;
}

router.get('/tier-rates', async (req, res) => {
  const requestedMinPrice = req.query.minPrice || 0;
  const minPrice = roundAmount(requestedMinPrice);
  try {
    const pool = await getPool();
    const result = await pool.request()
      .input('minPrice', minPrice)
      .query('SELECT Id, Name, Description, Price, Category FROM Products WHERE Price >= @minPrice');
    const items = (result.recordset || []).map(formatMerchantItem);
    const tierBreakdown = buildTierBreakdown(items);
    return res.json({
      tiers: MERCHANT_TIERS.map((entry) => ({ id: entry.id, label: entry.label, feeRate: entry.feeRate })),
      count: items.length,
      tierBreakdown,
      items
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load merchant tier rates' });
  }
});

router.get('/lookup', async (req, res) => {
  const searchTerm = req.query.keyword;
  if (!searchTerm || typeof searchTerm !== 'string' || !searchTerm.trim()) {
    return res.status(400).json({ error: 'Query parameter keyword is required' });
  }
  try {
    const pool = await getPool();
    const lookupQuery = 'SELECT Id, Name, Description, Price, Category FROM Products WHERE Name LIKE @searchTerm';
    const result = await pool.request().input('searchTerm', `%${searchTerm}%`).query(lookupQuery);
    const items = (result.recordset || []).map(formatMerchantItem);
    return res.json({
      keyword: searchTerm,
      total: items.length,
      items
    });
  } catch (err) {
    return res.status(500).json({ error: 'Merchant catalog lookup failed', details: err.message });
  }
});

router.get('/badge-preview', (req, res) => {
  const escapeHtml = (unsafe) => {
    return String(unsafe).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  };
  const badgeHeadline = escapeHtml(req.query.headline || 'Verified Merchant');
  const requestedTier = typeof req.query.tier === 'string' ? req.query.tier.trim().toLowerCase() : '';
  const tierMatch = MERCHANT_TIERS.find((entry) => entry.id === requestedTier) || MERCHANT_TIERS[0];
  const badgeHtml = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Merchant Badge</title></head><body><section class="merchant-badge"><h1>${badgeHeadline}</h1><p>Tier: ${tierMatch.label}</p><p>Fee: ${(tierMatch.feeRate * 100).toFixed(0)}%</p></section></body></html>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(badgeHtml);
});

module.exports = router;
