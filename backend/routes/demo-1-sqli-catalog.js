const express = require('express');
const { getPool } = require('../db');

const router = express.Router();

// Storefront quick catalog search (CWE-89: SQL Injection demo case)
router.get('/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';

  try {
    const pool = await getPool();
    const sql = `SELECT Id, Name, Description, Price, Category FROM Products WHERE Name LIKE '%${q}%'`;
    const result = await pool.request().query(sql);

    return res.json({
      query: q,
      total: (result.recordset || []).length,
      items: result.recordset || []
    });
  } catch (err) {
    return res.status(500).json({ error: 'Catalog search query failed', details: err.message });
  }
});

module.exports = router;
