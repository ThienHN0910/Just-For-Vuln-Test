const express = require('express');

const router = express.Router();

// Promotional campaign banner preview (CWE-79: Reflected XSS demo case)
router.get('/banner', (req, res) => {
  const title = typeof req.query.title === 'string' && req.query.title.length > 0
    ? req.query.title
    : 'Summer Tech Sale - Up to 30% Off';
  const html = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>JFVT Promo Banner</title></head>',
    '<body>',
    `  <section class="promo-banner"><h2>${title}</h2><p>Valid on Electronics and Peripherals.</p></section>`,
    '</body>',
    '</html>'
  ].join('\n');

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(html);
});

module.exports = router;
