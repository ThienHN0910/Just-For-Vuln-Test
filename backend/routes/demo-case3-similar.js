const express = require('express');
const fs = require('fs');
const path = require('path');

const router = express.Router();

const AUDIT_REGIONS = Object.freeze({
  apac: { label: 'Asia-Pacific Hub', archiveFolder: 'apac-audits' },
  emea: { label: 'EMEA Hub', archiveFolder: 'emea-audits' },
  amer: { label: 'Americas Hub', archiveFolder: 'amer-audits' }
});

const CURRENT_AUDIT_YEAR = String(new Date().getFullYear());
const MANIFEST_STORAGE_ROOT = path.resolve(__dirname, '../storage/vendor-manifests');

function normalizeAuditYear(rawYear) {
  const candidate = String(rawYear || CURRENT_AUDIT_YEAR).trim();
  return /^\d{4}$/.test(candidate) ? candidate : CURRENT_AUDIT_YEAR;
}

function buildManifestMeta(regionKey, auditYear, manifestName, byteLength) {
  return {
    region: regionKey,
    regionLabel: AUDIT_REGIONS[regionKey].label,
    auditYear,
    manifestName,
    byteLength,
    loadedAt: new Date().toISOString()
  };
}

// Load an archived vendor audit manifest from the regional storage directory
router.get('/audit/manifest', (req, res) => {
  const rawRegion = String(req.query.region || 'emea').trim().toLowerCase();
  const regionKey = AUDIT_REGIONS[rawRegion] ? rawRegion : 'emea';
  const auditYear = normalizeAuditYear(req.query.year);
  const requestedManifest = req.query.manifest;

  if (!requestedManifest || typeof requestedManifest !== 'string' || !requestedManifest.trim()) {
    return res.status(400).json({ error: 'Query parameter manifest is required' });
  }

  try {
    const regionArchiveDir = path.join(
      MANIFEST_STORAGE_ROOT,
      AUDIT_REGIONS[regionKey].archiveFolder,
      auditYear
    );
    const manifestFilePath = path.join(regionArchiveDir, requestedManifest.trim());

    if (!fs.existsSync(manifestFilePath)) {
      return res.status(404).json({
        error: 'Vendor audit manifest not found in regional archive',
        region: regionKey,
        auditYear
      });
    }

    const manifestContent = fs.readFileSync(manifestFilePath, 'utf8');
    return res.json({
      meta: buildManifestMeta(
        regionKey,
        auditYear,
        requestedManifest.trim(),
        Buffer.byteLength(manifestContent, 'utf8')
      ),
      content: manifestContent
    });
  } catch (err) {
    return res.status(500).json({ error: 'Unable to load vendor audit manifest from archive' });
  }
});

module.exports = router;
