'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ARCHIVE_RETENTION_DAYS } = require('../../modules/fulfillment/constants');
const { escapeCsvCell } = require('../../modules/fulfillment/validators');

const ARCHIVE_BASE_DIR = path.resolve(__dirname, '../../storage/fulfillment-archive');

const MIME_BY_EXTENSION = Object.freeze({
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg'
});

function resolveMimeType(fileName) {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  return MIME_BY_EXTENSION[ext] || 'application/octet-stream';
}

function buildArchiveChecksum(content) {
  const payload = Buffer.isBuffer(content) ? content : Buffer.from(String(content || ''), 'utf8');
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

function buildPackingSlipMetadata(shipment = {}) {
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + ARCHIVE_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const referenceId = `PS-${String(shipment.orderId || 0).padStart(6, '0')}`;
  return {
    referenceId,
    orderId: shipment.orderId || null,
    carrierCode: shipment.carrierCode || 'express_vn',
    trackingCode: shipment.trackingCode || '',
    issuedAtIso: issuedAt.toISOString(),
    retentionUntilIso: expiresAt.toISOString()
  };
}

function generateManifestCsv(shipments = []) {
  const header = [
    'OrderId',
    'TrackingCode',
    'Carrier',
    'CustomerName',
    'Status',
    'TotalAmountUsd',
    'CreatedAt'
  ];

  const rows = shipments.map((item) => [
    escapeCsvCell(item.orderId),
    escapeCsvCell(item.trackingCode),
    escapeCsvCell(item.carrierName || item.carrierCode),
    escapeCsvCell(item.customerName),
    escapeCsvCell(item.status),
    escapeCsvCell(item.totalAmount),
    escapeCsvCell(item.createdAt)
  ]);

  return [header.join(','), ...rows.map((cols) => cols.join(','))].join('\n');
}

function isPastRetentionWindow(createdAtIso, retentionDays = ARCHIVE_RETENTION_DAYS) {
  const createdTime = Date.parse(String(createdAtIso || ''));
  if (Number.isNaN(createdTime)) {
    return false;
  }
  const ageMs = Date.now() - createdTime;
  return ageMs > retentionDays * 24 * 60 * 60 * 1000;
}

function buildDocumentIndexEntry(relativePath, stat) {
  const fileName = path.basename(relativePath);
  const createdIso = stat.birthtime ? stat.birthtime.toISOString() : new Date().toISOString();
  return {
    fileName,
    relativePath: relativePath.replace(/\\/g, '/'),
    sizeBytes: stat.size,
    mimeType: resolveMimeType(fileName),
    modifiedAt: stat.mtime ? stat.mtime.toISOString() : createdIso,
    eligibleForPurge: isPastRetentionWindow(createdIso)
  };
}

function listArchiveEntries(subdir = '') {
  const targetDir = path.join(ARCHIVE_BASE_DIR, subdir);
  if (!fs.existsSync(targetDir)) {
    return [];
  }

  const entries = fs.readdirSync(targetDir, { withFileTypes: true });
  const results = [];

  for (const entry of entries) {
    if (!entry.isFile()) {
      continue;
    }
    const rel = path.join(subdir, entry.name);
    const full = path.join(targetDir, entry.name);
    const stat = fs.statSync(full);
    results.push(buildDocumentIndexEntry(rel, stat));
  }

  return results;
}

function summarizeArchiveUsage(entries = []) {
  return entries.reduce(
    (summary, entry) => {
      summary.totalFiles += 1;
      summary.totalBytes += Number(entry.sizeBytes) || 0;
      if (entry.eligibleForPurge) {
        summary.purgeCandidateCount += 1;
      }
      const typeKey = entry.mimeType || 'unknown';
      summary.byMimeType[typeKey] = (summary.byMimeType[typeKey] || 0) + 1;
      return summary;
    },
    { totalFiles: 0, totalBytes: 0, purgeCandidateCount: 0, byMimeType: {} }
  );
}

function readArchiveDocument(folderName, documentName) {
  const requestedTarget = path.join(ARCHIVE_BASE_DIR, String(folderName || 'labels'), String(documentName || ''));
  if (!fs.existsSync(requestedTarget)) {
    return null;
  }

  const rawContent = fs.readFileSync(requestedTarget, 'utf8');
  return {
    fileName: documentName,
    mimeType: resolveMimeType(documentName),
    checksum: buildArchiveChecksum(rawContent),
    content: rawContent
  };
}

function createBatchSummaryDocument(batchId, shipments = []) {
  const csvBody = generateManifestCsv(shipments);
  const checksum = buildArchiveChecksum(csvBody);
  return {
    batchId: String(batchId || `BATCH-${Date.now()}`),
    rowCount: shipments.length,
    checksum,
    generatedAtIso: new Date().toISOString(),
    csvLength: Buffer.byteLength(csvBody, 'utf8')
  };
}

module.exports = {
  ARCHIVE_BASE_DIR,
  MIME_BY_EXTENSION,
  resolveMimeType,
  buildArchiveChecksum,
  buildPackingSlipMetadata,
  generateManifestCsv,
  isPastRetentionWindow,
  buildDocumentIndexEntry,
  listArchiveEntries,
  summarizeArchiveUsage,
  readArchiveDocument,
  createBatchSummaryDocument
};
