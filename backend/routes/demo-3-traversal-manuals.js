const express = require('express');
const fs = require('fs');
const path = require('path');

const router = express.Router();

// Product manual and invoice attachment download (CWE-22: Path Traversal demo case)
router.get('/download', (req, res) => {
  const fileName = typeof req.query.file === 'string' ? req.query.file.trim() : '';
  if (!fileName) {
    return res.status(400).json({ error: 'Query parameter file is required' });
  }

  const uploadsRoot = path.join(__dirname, '../uploads');
  const filePath = path.join(uploadsRoot, fileName);

  if (fs.existsSync(filePath)) {
    return res.sendFile(filePath);
  }
  return res.status(404).json({ error: 'Manual file not found' });
});

module.exports = router;
