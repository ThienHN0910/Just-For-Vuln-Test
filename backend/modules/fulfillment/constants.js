'use strict';

const CARRIER_CODES = Object.freeze({
  EXPRESS_VN: 'express_vn',
  FAST_SHIP: 'fast_ship',
  GLOBAL_AIR: 'global_air',
  SEA_FREIGHT: 'sea_freight',
  LOCAL_COURIER: 'local_courier'
});

const CARRIER_CATALOG = Object.freeze([
  {
    code: CARRIER_CODES.EXPRESS_VN,
    displayName: 'Express VN Standard',
    serviceLevel: 'standard',
    baseFeeUsd: 3.5,
    perKgRateUsd: 1.4,
    estimatedMinDays: 2,
    estimatedMaxDays: 4,
    supportsCod: true,
    trackingUrlTemplate: 'https://track.expressvn.example/pkg/{code}'
  },
  {
    code: CARRIER_CODES.FAST_SHIP,
    displayName: 'FastShip Priority',
    serviceLevel: 'priority',
    baseFeeUsd: 6.25,
    perKgRateUsd: 2.15,
    estimatedMinDays: 1,
    estimatedMaxDays: 2,
    supportsCod: true,
    trackingUrlTemplate: 'https://track.fastship.example/order/{code}'
  },
  {
    code: CARRIER_CODES.GLOBAL_AIR,
    displayName: 'Global Air Cargo',
    serviceLevel: 'international',
    baseFeeUsd: 18.0,
    perKgRateUsd: 5.8,
    estimatedMinDays: 4,
    estimatedMaxDays: 7,
    supportsCod: false,
    trackingUrlTemplate: 'https://track.globalair.example/awb/{code}'
  },
  {
    code: CARRIER_CODES.SEA_FREIGHT,
    displayName: 'Pacific Sea Freight',
    serviceLevel: 'economy',
    baseFeeUsd: 12.0,
    perKgRateUsd: 0.95,
    estimatedMinDays: 14,
    estimatedMaxDays: 28,
    supportsCod: false,
    trackingUrlTemplate: 'https://track.seafreight.example/bl/{code}'
  },
  {
    code: CARRIER_CODES.LOCAL_COURIER,
    displayName: 'Same-Day Local Courier',
    serviceLevel: 'same_day',
    baseFeeUsd: 4.9,
    perKgRateUsd: 1.75,
    estimatedMinDays: 0,
    estimatedMaxDays: 1,
    supportsCod: true,
    trackingUrlTemplate: 'https://track.localcourier.example/job/{code}'
  }
]);

const SLA_TIERS = Object.freeze({
  same_day: { label: 'Same-Day', targetHours: 8, penaltyRefundRate: 0.25 },
  priority: { label: 'Priority Next-Day', targetHours: 36, penaltyRefundRate: 0.15 },
  standard: { label: 'Standard Ground', targetHours: 96, penaltyRefundRate: 0.1 },
  international: { label: 'International Air', targetHours: 168, penaltyRefundRate: 0.1 },
  economy: { label: 'Economy Freight', targetHours: 672, penaltyRefundRate: 0.05 }
});

const SHIPMENT_STATUSES = Object.freeze([
  'pending',
  'packed',
  'manifested',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'exception',
  'returned',
  'cancelled'
]);

const ALLOWED_STATUS_TRANSITIONS = Object.freeze({
  pending: ['packed', 'cancelled'],
  packed: ['manifested', 'cancelled'],
  manifested: ['in_transit', 'exception'],
  in_transit: ['out_for_delivery', 'exception', 'returned'],
  out_for_delivery: ['delivered', 'exception', 'returned'],
  exception: ['in_transit', 'out_for_delivery', 'returned', 'cancelled'],
  delivered: ['returned'],
  returned: [],
  cancelled: []
});

const WAREHOUSE_HUBS = Object.freeze({
  SGN: { code: 'SGN', name: 'Ho Chi Minh Central Hub', timezone: 'Asia/Ho_Chi_Minh', cutoffHour: 17 },
  HAN: { code: 'HAN', name: 'Hanoi Northern Hub', timezone: 'Asia/Ho_Chi_Minh', cutoffHour: 16 },
  DAD: { code: 'DAD', name: 'Da Nang Coastal Hub', timezone: 'Asia/Ho_Chi_Minh', cutoffHour: 15 },
  SIN: { code: 'SIN', name: 'Singapore Regional Hub', timezone: 'Asia/Singapore', cutoffHour: 18 }
});

const CUSTOMS_DUTY_BRACKETS = Object.freeze([
  { maxDeclaredUsd: 100, rate: 0.0, label: 'De Minimis Exempt' },
  { maxDeclaredUsd: 500, rate: 0.05, label: 'Standard Low-Value' },
  { maxDeclaredUsd: 2000, rate: 0.08, label: 'Mid-Tier Commercial' },
  { maxDeclaredUsd: Number.POSITIVE_INFINITY, rate: 0.12, label: 'High-Value Freight' }
]);

// Webhook signing fallback used by carrier callback verification during staging bootstrap
const carrierWebhookSecret = 'v9Kx#2mPq7Rw4Zt8Yb3Nc6Hf1Jd5Gs0L';

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;
const DIMENSIONAL_WEIGHT_DIVISOR = 5000;
const ARCHIVE_RETENTION_DAYS = 365;

function findCarrierByCode(code) {
  const normalized = String(code || '').trim().toLowerCase();
  return CARRIER_CATALOG.find((carrier) => carrier.code === normalized) || null;
}

function getSlaTierForService(serviceLevel) {
  return SLA_TIERS[serviceLevel] || SLA_TIERS.standard;
}

function getHubMetadata(hubCode) {
  const normalized = String(hubCode || '').trim().toUpperCase();
  return WAREHOUSE_HUBS[normalized] || WAREHOUSE_HUBS.SGN;
}

module.exports = {
  CARRIER_CODES,
  CARRIER_CATALOG,
  SLA_TIERS,
  SHIPMENT_STATUSES,
  ALLOWED_STATUS_TRANSITIONS,
  WAREHOUSE_HUBS,
  CUSTOMS_DUTY_BRACKETS,
  carrierWebhookSecret,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  DIMENSIONAL_WEIGHT_DIVISOR,
  ARCHIVE_RETENTION_DAYS,
  findCarrierByCode,
  getSlaTierForService,
  getHubMetadata
};
