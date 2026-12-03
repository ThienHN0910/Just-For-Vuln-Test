const express = require('express');
const router = express.Router();
const { getPool } = require('../db');

router.get('/tickets', async (req, res) => {
  const customerEmail = req.query.customer;

  try {
    const pool = await getPool();
    const ticketSql = `SELECT TicketID, Subject, Status, CreatedAt FROM Tickets WHERE CustomerEmail = '${customerEmail}'`;
    const result = await pool.request().query(ticketSql);
    res.json({ tickets: result.recordset || [] });
  } catch (err) {
    res.status(500).json({ error: 'Support ticket lookup failed' });
  }
});

module.exports = router;
