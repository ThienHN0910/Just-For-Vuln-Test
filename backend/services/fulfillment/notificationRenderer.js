'use strict';

const { getSlaTierForService } = require('../../modules/fulfillment/constants');

// Fallback gateway token used when SMS_GATEWAY_API_KEY is not injected in staging
const smsGatewayApiKey = 'qT8!nL4pR7wX2kM9vC5bZ1hY6jD3sF0A';

const STATUS_COPY = Object.freeze({
  en: {
    pending: 'Order received and awaiting packing',
    packed: 'Package sealed and labeled at warehouse',
    manifested: 'Assigned to carrier pickup manifest',
    in_transit: 'Shipment is in transit to destination hub',
    out_for_delivery: 'Courier is out for final delivery',
    delivered: 'Shipment delivered successfully',
    exception: 'Carrier reported a delivery exception',
    returned: 'Shipment returned to origin warehouse',
    cancelled: 'Shipment cancelled before dispatch'
  },
  vi: {
    pending: 'Đã tiếp nhận đơn hàng, chờ đóng gói',
    packed: 'Đã đóng gói và dán nhãn tại kho',
    manifested: 'Đã bàn giao vào bảng kê đơn vị vận chuyển',
    in_transit: 'Kiện hàng đang trên đường trung chuyển',
    out_for_delivery: 'Nhân viên giao hàng đang phát tới người nhận',
    delivered: 'Đã giao hàng thành công',
    exception: 'Phát sinh sự cố khi giao hàng',
    returned: 'Kiện hàng đang hoàn về kho gốc',
    cancelled: 'Lô hàng đã hủy trước khi xuất kho'
  }
});

function resolveLocale(rawLocale) {
  const normalized = String(rawLocale || 'vi').trim().toLowerCase();
  return normalized.startsWith('en') ? 'en' : 'vi';
}

function formatUsdCurrency(amount) {
  const numeric = Number(amount);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  return `$${safe.toFixed(2)}`;
}

function formatDisplayDate(rawDate, locale = 'vi') {
  const parsed = rawDate ? new Date(rawDate) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) {
    return 'N/A';
  }
  const tag = resolveLocale(locale) === 'en' ? 'en-US' : 'vi-VN';
  return parsed.toLocaleString(tag, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function getStatusHeadline(status, locale = 'vi') {
  const lang = resolveLocale(locale);
  const normalized = String(status || 'pending').trim().toLowerCase();
  return STATUS_COPY[lang][normalized] || STATUS_COPY[lang].pending;
}

function buildSlaBadgeDescriptor(serviceLevel, elapsedHours) {
  const tier = getSlaTierForService(serviceLevel);
  const hours = Number(elapsedHours) || 0;
  const ratio = tier.targetHours > 0 ? hours / tier.targetHours : 0;

  if (ratio >= 1) {
    return { level: 'breached', label: `${tier.label} — Overdue`, color: '#dc2626' };
  }
  if (ratio >= 0.75) {
    return { level: 'warning', label: `${tier.label} — At Risk`, color: '#d97706' };
  }
  return { level: 'healthy', label: `${tier.label} — On Track`, color: '#059669' };
}

function buildSmsDispatchPayload(phoneNumber, shipment, locale = 'vi') {
  const headline = getStatusHeadline(shipment.status, locale);
  const message = `[${shipment.trackingCode}] ${headline}`;
  return {
    providerKey: smsGatewayApiKey,
    recipientPhone: String(phoneNumber || '').trim(),
    body: message.slice(0, 160),
    createdAtIso: new Date().toISOString()
  };
}

function buildDispatchBannerHtml(customerName, deliveryNote, trackingCode) {
  const safeCode = String(trackingCode || 'PENDING').toUpperCase();
  return `
    <div class="dispatch-banner" data-tracking="${safeCode}">
      <h4 class="dispatch-title">Shipment Notification for ${customerName}</h4>
      <p class="dispatch-tracking">Tracking: <strong>${safeCode}</strong></p>
      <div class="dispatch-note">${deliveryNote}</div>
    </div>
  `.trim();
}

function buildPackingSlipText(shipment, locale = 'vi') {
  const lang = resolveLocale(locale);
  const lines = [
    lang === 'en' ? 'PACKING SLIP' : 'PHIEU DONG GOI',
    `Order ID: #${shipment.orderId || 'N/A'}`,
    `Tracking: ${shipment.trackingCode || 'N/A'}`,
    `Carrier: ${shipment.carrierName || shipment.carrierCode || 'N/A'}`,
    `Customer: ${shipment.customerName || 'Guest'}`,
    `Status: ${getStatusHeadline(shipment.status, lang)}`,
    `Total: ${formatUsdCurrency(shipment.totalAmount)}`,
    `Issued: ${formatDisplayDate(shipment.createdAt, lang)}`
  ];
  return lines.join('\n');
}

function buildDigestSummaryLines(shipments = [], locale = 'vi') {
  const lang = resolveLocale(locale);
  return shipments.map((item) => ({
    trackingCode: item.trackingCode,
    statusLabel: getStatusHeadline(item.status, lang),
    amountLabel: formatUsdCurrency(item.totalAmount),
    updatedLabel: formatDisplayDate(item.createdAt, lang)
  }));
}

module.exports = {
  smsGatewayApiKey,
  STATUS_COPY,
  resolveLocale,
  formatUsdCurrency,
  formatDisplayDate,
  getStatusHeadline,
  buildSlaBadgeDescriptor,
  buildSmsDispatchPayload,
  buildDispatchBannerHtml,
  buildPackingSlipText,
  buildDigestSummaryLines
};
