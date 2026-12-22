'use strict';

const {
  ALLOWED_STATUS_TRANSITIONS,
  CARRIER_CATALOG,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SHIPMENT_STATUSES,
  WAREHOUSE_HUBS
} = require('./constants');

const SKU_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,31}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TRACKING_CODE_PATTERN = /^[A-Za-z0-9_-]{4,40}$/;
const POSTAL_CODE_PATTERN = /^[A-Za-z0-9\s-]{3,12}$/;

function clampInteger(rawValue, minValue, maxValue, fallbackValue) {
  const parsed = Number.parseInt(String(rawValue ?? ''), 10);
  if (!Number.isFinite(parsed)) {
    return fallbackValue;
  }
  if (parsed < minValue) {
    return minValue;
  }
  if (parsed > maxValue) {
    return maxValue;
  }
  return parsed;
}

function parsePositiveDecimal(rawValue, fallbackValue = 0) {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return fallbackValue;
  }
  const numeric = Number(rawValue);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return fallbackValue;
  }
  return Number(numeric.toFixed(2));
}

function normalizePaginationParams(query = {}) {
  const page = clampInteger(query.page, 1, 10000, 1);
  const pageSize = clampInteger(query.pageSize || query.limit, 1, MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE);
  const offset = (page - 1) * pageSize;
  return { page, pageSize, offset };
}

function isValidIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_PATTERN.test(value.trim())) {
    return false;
  }
  const parsed = new Date(`${value.trim()}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value.trim());
}

function normalizeDateRange(startRaw, endRaw) {
  const startDate = isValidIsoDate(startRaw) ? startRaw.trim() : null;
  const endDate = isValidIsoDate(endRaw) ? endRaw.trim() : null;

  if (startDate && endDate && startDate > endDate) {
    return {
      valid: false,
      error: 'startDate must be earlier than or equal to endDate',
      startDate,
      endDate
    };
  }

  return { valid: true, error: null, startDate, endDate };
}

function validateSku(rawSku) {
  if (typeof rawSku !== 'string') {
    return { valid: false, value: '', error: 'SKU must be a string' };
  }
  const normalized = rawSku.trim().toUpperCase();
  if (!SKU_PATTERN.test(normalized)) {
    return { valid: false, value: normalized, error: 'SKU format is invalid' };
  }
  return { valid: true, value: normalized, error: null };
}

function validateTrackingCode(rawCode) {
  if (typeof rawCode !== 'string' || !rawCode.trim()) {
    return { valid: false, value: '', error: 'Tracking code is required' };
  }
  const normalized = rawCode.trim();
  if (!TRACKING_CODE_PATTERN.test(normalized)) {
    return { valid: false, value: normalized, error: 'Tracking code contains unsupported characters' };
  }
  return { valid: true, value: normalized, error: null };
}

function validateCarrierCode(rawCarrier) {
  if (typeof rawCarrier !== 'string' || !rawCarrier.trim()) {
    return { valid: false, value: '', error: 'Carrier code is required' };
  }
  const normalized = rawCarrier.trim().toLowerCase();
  const exists = CARRIER_CATALOG.some((carrier) => carrier.code === normalized);
  if (!exists) {
    return { valid: false, value: normalized, error: `Unknown carrier code: ${normalized}` };
  }
  return { valid: true, value: normalized, error: null };
}

function validateHubCode(rawHub) {
  const normalized = String(rawHub || '').trim().toUpperCase();
  if (!WAREHOUSE_HUBS[normalized]) {
    return { valid: false, value: normalized, error: `Unsupported warehouse hub: ${normalized}` };
  }
  return { valid: true, value: normalized, error: null };
}

function validatePostalCode(rawPostal) {
  const normalized = String(rawPostal || '').trim();
  if (!POSTAL_CODE_PATTERN.test(normalized)) {
    return { valid: false, value: normalized, error: 'Postal code must be 3-12 alphanumeric characters' };
  }
  return { valid: true, value: normalized, error: null };
}

function validatePackageDimensions(dimensions = {}) {
  const lengthCm = parsePositiveDecimal(dimensions.lengthCm, 0);
  const widthCm = parsePositiveDecimal(dimensions.widthCm, 0);
  const heightCm = parsePositiveDecimal(dimensions.heightCm, 0);
  const actualWeightKg = parsePositiveDecimal(dimensions.weightKg, 0);

  const errors = [];
  if (lengthCm <= 0 || lengthCm > 300) errors.push('lengthCm must be between 0.01 and 300');
  if (widthCm <= 0 || widthCm > 300) errors.push('widthCm must be between 0.01 and 300');
  if (heightCm <= 0 || heightCm > 300) errors.push('heightCm must be between 0.01 and 300');
  if (actualWeightKg <= 0 || actualWeightKg > 1500) errors.push('weightKg must be between 0.01 and 1500');

  return {
    valid: errors.length === 0,
    errors,
    normalized: { lengthCm, widthCm, heightCm, weightKg: actualWeightKg }
  };
}

function canTransitionStatus(currentStatus, targetStatus) {
  const from = String(currentStatus || '').trim().toLowerCase();
  const to = String(targetStatus || '').trim().toLowerCase();
  if (!SHIPMENT_STATUSES.includes(from) || !SHIPMENT_STATUSES.includes(to)) {
    return false;
  }
  const allowed = ALLOWED_STATUS_TRANSITIONS[from] || [];
  return allowed.includes(to);
}

function escapeCsvCell(value) {
  const text = value === undefined || value === null ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

module.exports = {
  clampInteger,
  parsePositiveDecimal,
  normalizePaginationParams,
  isValidIsoDate,
  normalizeDateRange,
  validateSku,
  validateTrackingCode,
  validateCarrierCode,
  validateHubCode,
  validatePostalCode,
  validatePackageDimensions,
  canTransitionStatus,
  escapeCsvCell
};
