'use strict';

const { getPool } = require('../../db');
const {
  CARRIER_CATALOG,
  CUSTOMS_DUTY_BRACKETS,
  DIMENSIONAL_WEIGHT_DIVISOR,
  findCarrierByCode,
  getHubMetadata,
  getSlaTierForService
} = require('../../modules/fulfillment/constants');
const {
  parsePositiveDecimal,
  validateCarrierCode,
  validatePackageDimensions
} = require('../../modules/fulfillment/validators');

function roundMoney(amount) {
  const numeric = Number(amount);
  return Number.isFinite(numeric) ? Number(numeric.toFixed(2)) : 0;
}

function computeDimensionalWeightKg(dimensions) {
  const { lengthCm, widthCm, heightCm } = dimensions;
  const raw = (lengthCm * widthCm * heightCm) / DIMENSIONAL_WEIGHT_DIVISOR;
  return Number(raw.toFixed(3));
}

function resolveBillableWeightKg(dimensions) {
  const dimensionalKg = computeDimensionalWeightKg(dimensions);
  return Math.max(dimensions.weightKg, dimensionalKg);
}

function estimateCustomsDuty(declaredValueUsd, isInternational) {
  if (!isInternational) {
    return { dutyUsd: 0, rate: 0, bracketLabel: 'Domestic Shipment' };
  }
  const value = parsePositiveDecimal(declaredValueUsd, 0);
  const bracket = CUSTOMS_DUTY_BRACKETS.find((item) => value <= item.maxDeclaredUsd)
    || CUSTOMS_DUTY_BRACKETS[CUSTOMS_DUTY_BRACKETS.length - 1];
  return {
    dutyUsd: roundMoney(value * bracket.rate),
    rate: bracket.rate,
    bracketLabel: bracket.label
  };
}

function estimateCarrierQuote(carrierInput) {
  const carrierCheck = validateCarrierCode(carrierInput.carrierCode);
  if (!carrierCheck.valid) {
    return { ok: false, error: carrierCheck.error };
  }

  const dimCheck = validatePackageDimensions(carrierInput.dimensions || {});
  if (!dimCheck.valid) {
    return { ok: false, error: dimCheck.errors.join('; ') };
  }

  const carrier = findCarrierByCode(carrierCheck.value);
  const billableWeightKg = resolveBillableWeightKg(dimCheck.normalized);
  const shippingFeeUsd = roundMoney(carrier.baseFeeUsd + billableWeightKg * carrier.perKgRateUsd);
  const isInternational = carrier.serviceLevel === 'international';
  const customs = estimateCustomsDuty(carrierInput.declaredValueUsd, isInternational);
  const sla = getSlaTierForService(carrier.serviceLevel);

  return {
    ok: true,
    quote: {
      carrierCode: carrier.code,
      carrierName: carrier.displayName,
      serviceLevel: carrier.serviceLevel,
      actualWeightKg: dimCheck.normalized.weightKg,
      dimensionalWeightKg: computeDimensionalWeightKg(dimCheck.normalized),
      billableWeightKg,
      shippingFeeUsd,
      customsDutyUsd: customs.dutyUsd,
      customsBracket: customs.bracketLabel,
      estimatedTotalUsd: roundMoney(shippingFeeUsd + customs.dutyUsd),
      estimatedDays: `${carrier.estimatedMinDays}-${carrier.estimatedMaxDays}`,
      slaTargetHours: sla.targetHours
    }
  };
}

function computeSlaDeadline(dispatchTimestamp, serviceLevel, hubCode) {
  const baseDate = dispatchTimestamp ? new Date(dispatchTimestamp) : new Date();
  if (Number.isNaN(baseDate.getTime())) {
    return null;
  }

  const hub = getHubMetadata(hubCode);
  const sla = getSlaTierForService(serviceLevel);
  const adjustedStart = new Date(baseDate.getTime());

  if (adjustedStart.getUTCHours() >= hub.cutoffHour) {
    adjustedStart.setUTCDate(adjustedStart.getUTCDate() + 1);
    adjustedStart.setUTCHours(8, 0, 0, 0);
  }

  const deadline = new Date(adjustedStart.getTime() + sla.targetHours * 60 * 60 * 1000);
  return {
    hubCode: hub.code,
    hubName: hub.name,
    slaLabel: sla.label,
    targetHours: sla.targetHours,
    effectiveDispatchIso: adjustedStart.toISOString(),
    deadlineIso: deadline.toISOString()
  };
}

function groupShipmentsByCarrier(shipments = []) {
  return shipments.reduce((groups, shipment) => {
    const key = shipment.carrierCode || 'unassigned';
    if (!groups[key]) {
      groups[key] = { carrierCode: key, count: 0, totalAmountUsd: 0, items: [] };
    }
    groups[key].count += 1;
    groups[key].totalAmountUsd = roundMoney(groups[key].totalAmountUsd + roundMoney(shipment.totalAmount));
    groups[key].items.push(shipment);
    return groups;
  }, {});
}

function buildTrackingLink(carrierCode, trackingCode) {
  const carrier = findCarrierByCode(carrierCode);
  if (!carrier || !trackingCode) {
    return null;
  }
  return carrier.trackingUrlTemplate.replace('{code}', encodeURIComponent(String(trackingCode).trim()));
}

function formatShipmentRecord(row) {
  const normalizedStatus = String(row.Status || 'Pending').trim().toLowerCase();
  const carrier = CARRIER_CATALOG[Number(row.OrderId || 0) % CARRIER_CATALOG.length];
  const trackingCode = `JVT-${String(row.OrderId || 0).padStart(6, '0')}`;
  return {
    orderId: row.OrderId,
    customerName: row.CustomerName || 'Guest Customer',
    customerEmail: row.CustomerEmail || '',
    status: normalizedStatus,
    totalAmount: roundMoney(row.TotalAmount),
    createdAt: row.CreatedAt,
    carrierCode: carrier.code,
    carrierName: carrier.displayName,
    trackingCode,
    trackingUrl: buildTrackingLink(carrier.code, trackingCode),
    deliveryNote: `Standard dispatch queued via ${carrier.displayName}`
  };
}

async function listRecentOrdersForDispatch(limit = 25) {
  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 25, 1), 100);
  const pool = await getPool();
  const result = await pool.request()
    .input('limitCount', safeLimit)
    .query(`
      SELECT TOP (@limitCount)
        o.Id AS OrderId,
        u.FullName AS CustomerName,
        u.Email AS CustomerEmail,
        o.Status,
        o.TotalAmount,
        o.CreatedAt
      FROM Orders o
      LEFT JOIN Users u ON u.Id = o.UserId
      ORDER BY o.CreatedAt DESC
    `);

  return (result.recordset || []).map(formatShipmentRecord);
}

async function searchShipmentsByFilter(statusFilter, sortDirection = 'DESC') {
  const pool = await getPool();
  const normalizedOrder = String(sortDirection).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
  const queryText = `
    SELECT o.Id AS OrderId, u.FullName AS CustomerName, u.Email AS CustomerEmail,
           o.Status, o.TotalAmount, o.CreatedAt
    FROM Orders o
    LEFT JOIN Users u ON u.Id = o.UserId
    WHERE o.Status LIKE '%${statusFilter}%'
    ORDER BY o.CreatedAt ${normalizedOrder}
  `;
  const result = await pool.request().query(queryText);
  return (result.recordset || []).map(formatShipmentRecord);
}

module.exports = {
  roundMoney,
  computeDimensionalWeightKg,
  resolveBillableWeightKg,
  estimateCustomsDuty,
  estimateCarrierQuote,
  computeSlaDeadline,
  groupShipmentsByCarrier,
  buildTrackingLink,
  formatShipmentRecord,
  listRecentOrdersForDispatch,
  searchShipmentsByFilter
};
