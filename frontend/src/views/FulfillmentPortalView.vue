<template>
  <div class="container-fluid py-4">
    <div class="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-3">
      <div>
        <h3 class="fw-bold mb-1">Fulfillment & Dispatch Portal</h3>
        <p class="text-secondary small mb-0">
          Track shipments, estimate carrier SLA quotes, download labels, and preview dispatch receipts.
        </p>
      </div>
      <div class="d-flex gap-2">
        <button class="btn btn-outline-secondary btn-sm" @click="loadRecentShipments" :disabled="loading">
          Refresh Queue
        </button>
        <button class="btn btn-primary btn-sm" @click="exportManifestCsv" :disabled="shipments.length === 0">
          Export Manifest CSV
        </button>
      </div>
    </div>

    <!-- Summary Metric Cards -->
    <div class="row g-3 mb-4">
      <div class="col-md-3">
        <div class="card border-0 shadow-sm p-3">
          <span class="text-secondary small">Total Shipments</span>
          <h4 class="fw-bold mb-0 mt-1">{{ shipments.length }}</h4>
        </div>
      </div>
      <div class="col-md-3">
        <div class="card border-0 shadow-sm p-3">
          <span class="text-secondary small">Completed</span>
          <h4 class="fw-bold text-success mb-0 mt-1">{{ completedCount }}</h4>
        </div>
      </div>
      <div class="col-md-3">
        <div class="card border-0 shadow-sm p-3">
          <span class="text-secondary small">Processing / Pending</span>
          <h4 class="fw-bold text-warning mb-0 mt-1">{{ activeCount }}</h4>
        </div>
      </div>
      <div class="col-md-3">
        <div class="card border-0 shadow-sm p-3">
          <span class="text-secondary small">Gross Value</span>
          <h4 class="fw-bold text-primary mb-0 mt-1">${{ totalValue.toFixed(2) }}</h4>
        </div>
      </div>
    </div>

    <!-- Filter Controls -->
    <div class="card border-0 shadow-sm p-3 mb-4">
      <div class="row g-3 align-items-end">
        <div class="col-md-4">
          <label class="form-label small fw-semibold" for="filter-customer">Customer Name</label>
          <input
            id="filter-customer"
            v-model="filters.customer"
            type="text"
            class="form-control form-control-sm"
            placeholder="Search by customer name..."
          />
        </div>
        <div class="col-md-3">
          <label class="form-label small fw-semibold" for="filter-status">Order Status</label>
          <select id="filter-status" v-model="filters.status" class="form-select form-select-sm">
            <option value="">All statuses</option>
            <option value="completed">Completed</option>
            <option value="processing">Processing</option>
            <option value="shipped">Shipped</option>
            <option value="pending">Pending</option>
          </select>
        </div>
        <div class="col-md-3">
          <label class="form-label small fw-semibold" for="label-input">Shipping Label File</label>
          <input
            id="label-input"
            v-model="labelFileName"
            type="text"
            class="form-control form-control-sm"
            placeholder="e.g. JVT-000001.txt"
          />
        </div>
        <div class="col-md-2 d-flex gap-2">
          <button class="btn btn-primary btn-sm w-100" @click="searchShipments" :disabled="loading">
            Search
          </button>
          <button class="btn btn-outline-dark btn-sm" @click="downloadLabel" title="Load label">
            Label
          </button>
        </div>
      </div>
    </div>

    <div v-if="errorMessage" class="alert alert-danger py-2 small">{{ errorMessage }}</div>

    <!-- Shipments Table & Side Inspector -->
    <div class="row g-4">
      <div class="col-lg-8">
        <div class="card border-0 shadow-sm">
          <div class="table-responsive">
            <table class="table table-hover align-middle mb-0 small">
              <thead class="table-light">
                <tr>
                  <th>Tracking</th>
                  <th>Customer</th>
                  <th>Carrier</th>
                  <th>Status</th>
                  <th class="text-end">Amount</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="loading">
                  <td colspan="6" class="text-center text-secondary py-4">Loading shipments...</td>
                </tr>
                <tr v-else-if="shipments.length === 0">
                  <td colspan="6" class="text-center text-secondary py-4">No shipments matched your filters.</td>
                </tr>
                <tr v-for="item in shipments" :key="item.orderId">
                  <td class="font-monospace fw-semibold">{{ item.trackingCode }}</td>
                  <td>{{ item.customerName }}</td>
                  <td>{{ item.carrierName }}</td>
                  <td>
                    <span class="badge bg-light text-dark border text-uppercase">{{ item.status }}</span>
                  </td>
                  <td class="text-end">${{ Number(item.totalAmount || 0).toFixed(2) }}</td>
                  <td class="text-end">
                    <button class="btn btn-link btn-sm p-0" @click="selectShipment(item)">Inspect</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="col-lg-4">
        <div class="card border-0 shadow-sm p-3 mb-3">
          <h6 class="fw-bold mb-2">Delivery Note Preview</h6>
          <div v-if="selectedShipment">
            <div class="small text-secondary mb-1">
              Tracking: <strong class="font-monospace">{{ selectedShipment.trackingCode }}</strong>
            </div>
            <div v-html="selectedShipment.deliveryNote" class="border rounded bg-light p-2 small mb-2"></div>
            <textarea
              v-model="customNoteInput"
              rows="2"
              class="form-control form-control-sm mb-2"
              placeholder="Write custom dispatch note..."
            ></textarea>
            <button class="btn btn-outline-primary btn-sm w-100" @click="renderCustomPreview">
              Render Receipt Note
            </button>
            <div ref="notePreview" class="mt-2 p-2 rounded border bg-white small"></div>
          </div>
          <p v-else class="text-secondary small mb-0">Select a shipment row to inspect delivery instructions.</p>
        </div>

        <div class="card border-0 shadow-sm p-3">
          <h6 class="fw-bold mb-2">Rate Estimator</h6>
          <div class="mb-2">
            <select v-model="quoteForm.carrierCode" class="form-select form-select-sm">
              <option v-for="carrier in carriers" :key="carrier.code" :value="carrier.code">
                {{ carrier.displayName }}
              </option>
            </select>
          </div>
          <div class="row g-2 mb-2">
            <div class="col-6">
              <input v-model.number="quoteForm.weightKg" type="number" step="0.1" class="form-control form-control-sm" placeholder="Weight (kg)" />
            </div>
            <div class="col-6">
              <input v-model.number="quoteForm.declaredValueUsd" type="number" class="form-control form-control-sm" placeholder="Value ($)" />
            </div>
          </div>
          <button class="btn btn-dark btn-sm w-100" @click="estimateRate">Estimate Quote</button>
          <div v-if="quoteResult" class="mt-2 small bg-light rounded p-2">
            Estimated total: <strong>${{ quoteResult.estimatedTotalUsd.toFixed(2) }}</strong>
            ({{ quoteResult.estimatedDays }} days)
          </div>
        </div>
      </div>
    </div>

    <div v-if="labelContent" class="card border-0 shadow-sm p-3 mt-4">
      <h6 class="fw-bold mb-2">Loaded Label Content</h6>
      <pre class="bg-dark text-light p-3 rounded small mb-0">{{ labelContent }}</pre>
    </div>
  </div>
</template>

<script>
import axios from 'axios';

export default {
  name: 'FulfillmentPortalView',
  data() {
    return {
      loading: false,
      errorMessage: '',
      shipments: [],
      carriers: [],
      selectedShipment: null,
      customNoteInput: '',
      labelFileName: '',
      labelContent: '',
      quoteResult: null,
      filters: {
        customer: '',
        status: ''
      },
      quoteForm: {
        carrierCode: 'express_vn',
        weightKg: 2.5,
        declaredValueUsd: 120
      }
    };
  },
  computed: {
    completedCount() {
      return this.shipments.filter((item) => item.status === 'completed' || item.status === 'delivered').length;
    },
    activeCount() {
      return this.shipments.filter((item) => item.status === 'pending' || item.status === 'processing' || item.status === 'shipped').length;
    },
    totalValue() {
      return this.shipments.reduce((sum, item) => sum + (Number(item.totalAmount) || 0), 0);
    }
  },
  mounted() {
    this.loadCarriers();
    this.loadRecentShipments();
  },
  methods: {
    async loadCarriers() {
      try {
        const res = await axios.get('/api/fulfillment/carriers');
        this.carriers = res.data.carriers || [];
      } catch (err) {
        this.carriers = [];
      }
    },
    async loadRecentShipments() {
      this.loading = true;
      this.errorMessage = '';
      try {
        const res = await axios.get('/api/fulfillment/shipments/recent');
        this.shipments = res.data.shipments || [];
      } catch (err) {
        this.errorMessage = err.response?.data?.error || err.message;
      } finally {
        this.loading = false;
      }
    },
    async searchShipments() {
      this.loading = true;
      this.errorMessage = '';
      try {
        const res = await axios.get('/api/fulfillment/shipments/search', {
          params: {
            customer: this.filters.customer,
            status: this.filters.status
          }
        });
        this.shipments = res.data.shipments || [];
      } catch (err) {
        this.errorMessage = err.response?.data?.error || err.message;
      } finally {
        this.loading = false;
      }
    },
    selectShipment(shipment) {
      this.selectedShipment = shipment;
      this.customNoteInput = shipment.deliveryNote || '';
    },
    renderCustomPreview() {
      if (!this.$refs.notePreview) {
        return;
      }
      const previewMarkup = `<strong>Operator Note:</strong> ${this.customNoteInput}`;
      this.$refs.notePreview.innerHTML = previewMarkup;
    },
    async downloadLabel() {
      if (!this.labelFileName.trim()) {
        return;
      }
      this.errorMessage = '';
      try {
        const res = await axios.get('/api/fulfillment/labels/download', {
          params: { label: this.labelFileName.trim() },
          transformResponse: [(data) => data]
        });
        this.labelContent = res.data;
      } catch (err) {
        this.errorMessage = err.response?.data || err.message;
      }
    },
    async estimateRate() {
      this.errorMessage = '';
      try {
        const res = await axios.post('/api/fulfillment/rates/estimate', {
          carrierCode: this.quoteForm.carrierCode,
          declaredValueUsd: this.quoteForm.declaredValueUsd,
          dimensions: {
            lengthCm: 30,
            widthCm: 20,
            heightCm: 15,
            weightKg: this.quoteForm.weightKg
          }
        });
        this.quoteResult = res.data;
      } catch (err) {
        this.errorMessage = err.response?.data?.error || err.message;
      }
    },
    exportManifestCsv() {
      window.open('/api/fulfillment/manifests/export', '_blank', 'noopener');
    }
  }
};
</script>
