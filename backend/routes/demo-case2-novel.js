const express = require('express');
const router = express.Router();

router.get('/badge', (req, res) => {
  const label = req.query.label;

  if (!label) {
    return res.status(400).json({ error: 'Supplier badge label is required' });
  }

  const badgeHtml = `<section class="supplier-badge"><h3>${label}</h3><p>Verified Supplier</p></section>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(badgeHtml);
});

module.exports = router;
