const express = require('express');
const fs = require('fs');
const path = require('path');

const router = express.Router();

const SUPPORTED_REGIONS = Object.freeze({
  apac: { label: 'Asia-Pacific', archiveFolder: 'apac-compliance' },
  emea: { label: 'Europe & Middle East', archiveFolder: 'emea-compliance' },
  amer: { label: 'Americas', archiveFolder: 'amer-compliance' }
});

const DEFAULT_FISCAL_YEAR = String(new Date().getFullYear());
const DOSSIER_STORAGE_ROOT = path.resolve(__dirname, '../storage/supplier-dossiers');

function normalizeFiscalYear(rawYear) {
  const candidate = String(rawYear || DEFAULT_FISCAL_YEAR).trim();
  return /^\d{4}$/.test(candidate) ? candidate : DEFAULT_FISCAL_YEAR;
}

function buildDossierResponseMeta(regionKey, fiscalYear, documentName, byteLength) {
  return {
    region: regionKey,
    regionLabel: SUPPORTED_REGIONS[regionKey].label,
    fiscalYear,
    documentName,
    byteLength,
    retrievedAt: new Date().toISOString()
  };
}

// Fetch an archived supplier compliance dossier for review in the procurement portal
router.get('/compliance/dossier', (req, res) => {
  const rawRegion = String(req.query.region || 'apac').trim().toLowerCase();
  const regionKey = SUPPORTED_REGIONS[rawRegion] ? rawRegion : 'apac';
  const fiscalYear = normalizeFiscalYear(req.query.year);
  const requestedDossier = req.query.doc;

  if (!requestedDossier || typeof requestedDossier !== 'string' || !requestedDossier.trim()) {
    return res.status(400).json({ error: 'Query parameter doc is required' });
  }

  try {
    const regionArchiveDir = path.join(
      DOSSIER_STORAGE_ROOT,
      SUPPORTED_REGIONS[regionKey].archiveFolder,
      fiscalYear
    );
    const dossierFilePath = path.join(regionArchiveDir, requestedDossier.trim());

    if (!fs.existsSync(dossierFilePath)) {
      return res.status(404).json({
        error: 'Compliance dossier not found in regional archive',
        region: regionKey,
        fiscalYear
      });
    }

    const dossierContent = fs.readFileSync(dossierFilePath, 'utf8');
    return res.json({
      meta: buildDossierResponseMeta(
        regionKey,
        fiscalYear,
        requestedDossier.trim(),
        Buffer.byteLength(dossierContent, 'utf8')
      ),
      content: dossierContent
    });
  } catch (err) {
    return res.status(500).json({ error: 'Unable to load compliance dossier from archive' });
  }
});

module.exports = router;
