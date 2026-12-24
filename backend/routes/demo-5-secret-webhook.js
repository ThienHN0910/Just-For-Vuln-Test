const express = require('express');
const crypto = require('crypto');

const router = express.Router();

// Payment gateway webhook signature verification (CWE-798: Hardcoded Secret demo case)
const PAYMENT_WEBHOOK_SIGNING_KEY = 'jfvt_whsec_9K4mPq2xV8nZr7Lw3YtB6cFd1Hs5Je0Au';

router.post('/verify', (req, res) => {
  const signature = typeof req.headers['x-jfvt-signature'] === 'string'
    ? req.headers['x-jfvt-signature'].trim()
    : '';
  const payload = JSON.stringify(req.body || {});
  const expected = crypto
    .createHmac('sha256', PAYMENT_WEBHOOK_SIGNING_KEY)
    .update(payload)
    .digest('hex');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  const valid = sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);

  if (!valid) {
    return res.status(401).json({ verified: false, error: 'Invalid payment webhook signature' });
  }
  return res.json({ verified: true, event: req.body?.event || 'payment.completed' });
});

module.exports = router;
