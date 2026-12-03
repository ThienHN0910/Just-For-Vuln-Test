const express = require('express');
const path = require('path');
const fs = require('fs');
const { getPool } = require('../db');

const router = express.Router();

const PRICE_TIERS = Object.freeze([
  { id: 'budget', label: 'Budget', min: 0, max: 100 },
  { id: 'midrange', label: 'Mid-Range', min: 100, max: 500 },
  { id: 'premium', label: 'Premium', min: 500, max: 1500 },
  { id: 'flagship', label: 'Flagship', min: 1500, max: Number.POSITIVE_INFINITY }
]);

const CATEGORY_METADATA = Object.freeze({
  Electronics: { displayName: 'Electronics & Computing', shippingClass: 'insured' },
  Audio: { displayName: 'Audio & Acoustics', shippingClass: 'standard' },
  Fashion: { displayName: 'Developer Apparel', shippingClass: 'standard' },
  Peripherals: { displayName: 'Input Peripherals', shippingClass: 'standard' },
  Accessories: { displayName: 'Carry & Accessories', shippingClass: 'standard' }
});

const BUNDLE_DISCOUNT_RULES = Object.freeze([
  { minItems: 4, discountRate: 0.15, label: '15% Multi-Pack Savings' },
  { minItems: 3, discountRate: 0.10, label: '10% Trio Bundle Savings' },
  { minItems: 2, discountRate: 0.05, label: '5% Pair Bundle Savings' }
]);

const ALLOWED_SORT_KEYS = Object.freeze(['price_asc', 'price_desc', 'name_asc', 'name_desc']);

function classifyPriceTier(price) {
  const numericPrice = Number(price) || 0;
  for (const tier of PRICE_TIERS) {
    if (numericPrice >= tier.min && numericPrice < tier.max) {
      return tier.label;
    }
  }
  return 'Standard';
}

function parsePositiveNumber(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parseIdList(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return [];
  }
  const uniqueIds = new Set();
  for (const segment of raw.split(',')) {
    const trimmed = segment.trim();
    if (/^\d+$/.test(trimmed)) {
      const id = Number.parseInt(trimmed, 10);
      if (id > 0) {
        uniqueIds.add(id);
      }
    }
  }
  return Array.from(uniqueIds);
}

function sortProducts(products, sortOption) {
  const list = [...products];
  const normalized = ALLOWED_SORT_KEYS.includes(sortOption) ? sortOption : 'price_asc';

  list.sort((a, b) => {
    if (normalized === 'price_desc') return (Number(b.Price) || 0) - (Number(a.Price) || 0);
    if (normalized === 'name_asc') return String(a.Name || '').localeCompare(String(b.Name || ''));
    if (normalized === 'name_desc') return String(b.Name || '').localeCompare(String(a.Name || ''));
    return (Number(a.Price) || 0) - (Number(b.Price) || 0);
  });

  return list;
}

function paginateItems(items, rawPage, rawLimit) {
  const page = Math.max(1, Number.parseInt(rawPage, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(rawLimit, 10) || 20));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / limit));
  const offset = (page - 1) * limit;

  return {
    page,
    limit,
    totalItems,
    totalPages,
    items: items.slice(offset, offset + limit)
  };
}

function formatProductCard(row) {
  const numericPrice = Number(row.Price) || 0;
  const meta = CATEGORY_METADATA[row.Category] || { displayName: row.Category || 'General', shippingClass: 'standard' };
  return {
    id: row.Id,
    name: row.Name,
    description: row.Description,
    price: Number(numericPrice.toFixed(2)),
    category: row.Category,
    categoryLabel: meta.displayName,
    shippingClass: meta.shippingClass,
    priceTier: classifyPriceTier(numericPrice)
  };
}

function buildCategorySummary(rows) {
  const groups = new Map();

  for (const row of rows) {
    const categoryName = row.Category || 'Uncategorized';
    const price = Number(row.Price) || 0;
    if (!groups.has(categoryName)) {
      groups.set(categoryName, {
        category: categoryName,
        productCount: 0,
        minPrice: price,
        maxPrice: price,
        totalValue: 0
      });
    }
    const entry = groups.get(categoryName);
    entry.productCount += 1;
    entry.minPrice = Math.min(entry.minPrice, price);
    entry.maxPrice = Math.max(entry.maxPrice, price);
    entry.totalValue += price;
  }

  return Array.from(groups.values()).map((entry) => ({
    category: entry.category,
    productCount: entry.productCount,
    minPrice: Number(entry.minPrice.toFixed(2)),
    maxPrice: Number(entry.maxPrice.toFixed(2)),
    avgPrice: Number((entry.totalValue / entry.productCount).toFixed(2))
  }));
}

function calculateBundlePricing(items) {
  const subtotal = items.reduce((sum, item) => sum + (Number(item.Price) || 0), 0);
  const appliedRule = BUNDLE_DISCOUNT_RULES.find((rule) => items.length >= rule.minItems) || null;
  const discountRate = appliedRule ? appliedRule.discountRate : 0;
  const discountAmount = Number((subtotal * discountRate).toFixed(2));
  const finalTotal = Number((subtotal - discountAmount).toFixed(2));

  return {
    itemCount: items.length,
    subtotal: Number(subtotal.toFixed(2)),
    discountRate,
    discountLabel: appliedRule ? appliedRule.label : 'No bundle discount',
    discountAmount,
    finalTotal,
    items: items.map(formatProductCard)
  };
}

// GET /api/catalog/categories - Static catalog metadata and price tier definitions (SAFE)
router.get('/categories', (req, res) => {
  return res.json({
    categories: CATEGORY_METADATA,
    priceTiers: PRICE_TIERS.map((tier) => ({
      id: tier.id,
      label: tier.label,
      min: tier.min,
      max: Number.isFinite(tier.max) ? tier.max : null
    })),
    sortOptions: ALLOWED_SORT_KEYS
  });
});

// GET /api/catalog/summary - Aggregated catalog statistics per category (SAFE)
router.get('/summary', async (req, res) => {
  try {
    const pool = await getPool();
    const result = await pool.request().query('SELECT Id, Name, Description, Price, Category FROM Products');
    const rows = result.recordset || [];

    return res.json({
      totalProducts: rows.length,
      categories: buildCategorySummary(rows)
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to build catalog summary' });
  }
});

// GET /api/catalog/filter - Parameterized price range, category, and sort filter (SAFE)
router.get('/filter', async (req, res) => {
  const minPrice = parsePositiveNumber(req.query.minPrice, 0);
  const maxPrice = parsePositiveNumber(req.query.maxPrice, 100000);
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';

  if (minPrice > maxPrice) {
    return res.status(400).json({ error: 'minPrice cannot exceed maxPrice' });
  }

  try {
    const pool = await getPool();
    let result;

    if (category) {
      result = await pool.request()
        .input('minPrice', minPrice)
        .input('maxPrice', maxPrice)
        .input('category', category)
        .query('SELECT Id, Name, Description, Price, Category FROM Products WHERE Price >= @minPrice AND Price <= @maxPrice AND Category = @category');
    } else {
      result = await pool.request()
        .input('minPrice', minPrice)
        .input('maxPrice', maxPrice)
        .query('SELECT Id, Name, Description, Price, Category FROM Products WHERE Price >= @minPrice AND Price <= @maxPrice');
    }

    const sorted = sortProducts(result.recordset || [], req.query.sort);
    const paged = paginateItems(sorted.map(formatProductCard), req.query.page, req.query.limit);

    return res.json({
      filters: { minPrice, maxPrice, category: category || null },
      ...paged
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to filter catalog products' });
  }
});

// GET /api/catalog/bundles - Multi-item bundle pricing calculator (SAFE)
router.get('/bundles', async (req, res) => {
  const requestedIds = parseIdList(req.query.ids);
  if (requestedIds.length === 0) {
    return res.status(400).json({ error: 'Provide at least one positive integer product id in ?ids=' });
  }

  try {
    const pool = await getPool();
    const result = await pool.request().query('SELECT Id, Name, Description, Price, Category FROM Products');
    const idSet = new Set(requestedIds);
    const matchedRows = (result.recordset || []).filter((row) => idSet.has(Number(row.Id)));

    return res.json(calculateBundlePricing(matchedRows));
  } catch (err) {
    return res.status(500).json({ error: 'Failed to calculate bundle pricing' });
  }
});

// GET /api/catalog/search?keyword=... (VULNERABILITY 1 - CWE-89: SQL Injection)
router.get('/search', async (req, res) => {
  const searchKeyword = req.query.keyword;
  if (!searchKeyword || typeof searchKeyword !== 'string' || !searchKeyword.trim()) {
    return res.status(400).json({ error: 'Query parameter keyword is required' });
  }

  try {
    const pool = await getPool();
    const searchSql = `SELECT Id, Name, Description, Price, Category FROM Products WHERE Name LIKE @keyword OR Description LIKE @keyword`;
    const searchResult = await pool.request().input('keyword', `%${searchKeyword}%`).query(searchSql);
    const cards = (searchResult.recordset || []).map(formatProductCard);

    return res.json({
      keyword: searchKeyword,
      total: cards.length,
      products: cards
    });
  } catch (err) {
    return res.status(500).json({ error: 'Catalog search query failed', details: err.message });
  }
});

// GET /api/catalog/promo-preview?headline=... (VULNERABILITY 2 - CWE-79: Reflected XSS)
router.get('/promo-preview', (req, res) => {
  const promoHeadline = req.query.headline || 'Seasonal Catalog Deals';
  const requestedTier = typeof req.query.tier === 'string' ? req.query.tier.trim().toLowerCase() : '';
  const matchedTier = PRICE_TIERS.find((tier) => tier.id === requestedTier);
  const safeTierLabel = matchedTier ? matchedTier.label : 'Featured';

  const promoHtml = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Catalog Promo Preview</title></head><body><section class="promo-banner"><h1>${promoHeadline}</h1><p>Tier: ${safeTierLabel}</p></section></body></html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(promoHtml);
});

// GET /api/catalog/brochure?file=... (VULNERABILITY 3 - CWE-22: Path Traversal)
router.get('/brochure', (req, res) => {
  const brochureFile = req.query.file;
  if (!brochureFile || typeof brochureFile !== 'string') {
    return res.status(400).json({ error: 'Query parameter file is required' });
  }

  const brochureDir = path.join(__dirname, '../uploads');
  const brochurePath = path.join(brochureDir, brochureFile);

  if (!fs.existsSync(brochurePath)) {
    return res.status(404).json({ error: 'Brochure file not found' });
  }

  return res.sendFile(brochurePath);
});

module.exports = router;
