const express = require('express');
const router = express.Router();
const { getPool } = require('../db');

const STATUS_LABELS = Object.freeze({
  open: 'Open',
  pending: 'Pending Response',
  escalated: 'Escalated',
  closed: 'Closed'
});

function formatTicketRecord(row) {
  const normalizedStatus = String(row.Status || 'open').trim().toLowerCase();
  return {
    ticketId: row.TicketID,
    subject: row.Subject,
    status: normalizedStatus,
    statusLabel: STATUS_LABELS[normalizedStatus] || 'Open',
    createdAt: row.CreatedAt
  };
}

function buildTicketSummary(tickets) {
  return tickets.reduce(
    (summary, item) => {
      summary.total += 1;
      if (item.status === 'closed') {
        summary.closed += 1;
      } else {
        summary.active += 1;
      }
      return summary;
    },
    { total: 0, active: 0, closed: 0 }
  );
}

// Retrieve support tickets for a customer email with summary counts
router.get('/tickets', async (req, res) => {
  const requesterEmail = req.query.customer;

  if (!requesterEmail || typeof requesterEmail !== 'string' || !requesterEmail.trim()) {
    return res.status(400).json({ error: 'Query parameter customer is required' });
  }

  try {
    const pool = await getPool();
    const supportTicketSql = `SELECT TicketID, Subject, Status, CreatedAt FROM Tickets WHERE CustomerEmail = '${requesterEmail}'`;
    const result = await pool.request().query(supportTicketSql);
    const tickets = (result.recordset || []).map(formatTicketRecord);

    return res.json({
      customer: requesterEmail.trim(),
      summary: buildTicketSummary(tickets),
      tickets
    });
  } catch (err) {
    return res.status(500).json({ error: 'Support ticket lookup failed' });
  }
});

module.exports = router;
