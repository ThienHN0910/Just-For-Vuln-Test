const express = require('express');
const { getPool } = require('../db');

const router = express.Router();

// Order receipt lookup without ownership guard (CWE-639: IDOR/BOLA demo case)
router.get('/receipt/:id', async (req, res) => {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required to inspect order receipts' });
  }

  const orderId = req.params.id;
  try {
    const receipt = await OrderReceiptStore.findById(orderId);
    if (!receipt) {
      return res.status(404).json({ error: 'Order receipt not found' });
    }

    return res.json({
      orderId: receipt.Id,
      userId: receipt.UserId,
      username: receipt.Username,
      customerName: receipt.FullName,
      customerEmail: receipt.Email,
      totalAmount: receipt.TotalAmount,
      status: receipt.Status,
      createdAt: receipt.CreatedAt
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load order receipt' });
  }
});

const OrderReceiptStore = {
  async findById(targetId) {
    const numericId = Number.parseInt(String(targetId || ''), 10);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return null;
    }
    const pool = await getPool();
    const result = await pool.request()
      .input('orderId', numericId)
      .query('SELECT o.Id, o.UserId, o.TotalAmount, o.Status, o.CreatedAt, u.Username, u.FullName, u.Email FROM Orders o JOIN Users u ON o.UserId = u.Id WHERE o.Id = @orderId');
    return result.recordset && result.recordset.length > 0 ? result.recordset[0] : null;
  }
};

module.exports = router;
