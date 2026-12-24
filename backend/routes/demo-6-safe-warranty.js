const express = require('express');
const { getPool } = require('../db');

const router = express.Router();

const CATEGORY_WARRANTY_MONTHS = Object.freeze({
  Electronics: 24,
  Audio: 12,
  Peripherals: 12,
  Accessories: 6,
  Fashion: 3
});

// Public product warranty policy lookup (SAFE CASE: parameterized query + strict integer validation + JSON output)
router.get('/check', async (req, res) => {
  const rawProductId = String(req.query.productId ?? '').trim();
  if (!/^\d+$/.test(rawProductId)) {
    return res.status(400).json({ error: 'Valid positive integer productId is required' });
  }
  const productId = parseInt(rawProductId, 10);
  if (!Number.isInteger(productId) || productId <= 0) {
    return res.status(400).json({ error: 'Valid positive integer productId is required' });
  }

  try {
    const pool = await getPool();
    const result = await pool.request()
      .input('productId', productId)
      .query('SELECT Id, Name, Category, Price FROM Products WHERE Id = @productId');

    if (!result.recordset || result.recordset.length === 0) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const product = result.recordset[0];
    const defaultMonths = parseInt(process.env.WARRANTY_DEFAULT_MONTHS || '12', 10) || 12;
    const warrantyMonths = CATEGORY_WARRANTY_MONTHS[product.Category] || defaultMonths;

    return res.json({
      productId: product.Id,
      productName: product.Name,
      category: product.Category,
      warrantyMonths,
      policy: 'Standard Official Manufacturer Warranty'
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to check product warranty' });
  }
});

module.exports = router;
