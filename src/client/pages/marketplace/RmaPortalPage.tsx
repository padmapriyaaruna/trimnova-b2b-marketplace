/**
 * RmaPortalPage.tsx — TrimNova Returns & RMA Portal
 * Full RMA history replacing 14-line stub.
 * Fetches from GET /api/v1/returns; shows status filter tabs,
 * RMA cards with estimated refund amounts and status badges.
 */

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  RotateCcw, ChevronRight, AlertTriangle, Clock, CheckCircle2,
  XCircle, Truck, Package, ShieldCheck, ShoppingBag,
} from 'lucide-react';

// ─── Types ───────────────────────────────────────────────────────────────────

type RmaStatus =
  | 'INITIATED' | 'PICKUP_SCHEDULED' | 'IN_TRANSIT' | 'RECEIVED_AT_HUB'
  | 'INSPECTION_PENDING' | 'REFUND_APPROVED' | 'REPLACEMENT_APPROVED'
  | 'REJECTED' | 'CLOSED';

interface RmaSummary {
  id: string;
  rmaNumber: string;
  returnQty: number;
  estimatedRefund: string | null;
  resolutionAmt: string | null;
  reason: string;
  status: RmaStatus;
  createdAt: string;
  resolvedAt: string | null;
  resolutionType: string | null;
  razorpayRefundId: string | null;
  lineItem: {
    productName: string;
    sku: string;
    quantity: number;
    unitPrice: string;
  } | null;
  subOrder: {
    subOrderNumber: string;
    deliveredAt: string | null;
    vendor: { companyName: string };
  };
}

// ─── Status config ────────────────────────────────────────────────────────────

const STATUS_CFG: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  INITIATED:            { label: 'Initiated',           color: 'bg-blue-50 text-blue-700 border border-blue-200',       icon: <Clock className="w-3.5 h-3.5" /> },
  PICKUP_SCHEDULED:     { label: 'Pickup Scheduled',    color: 'bg-cyan-50 text-cyan-700 border border-cyan-200',       icon: <Truck className="w-3.5 h-3.5" /> },
  IN_TRANSIT:           { label: 'In Transit',          color: 'bg-indigo-50 text-indigo-700 border border-indigo-200', icon: <Truck className="w-3.5 h-3.5" /> },
  RECEIVED_AT_HUB:      { label: 'Received at Hub',     color: 'bg-teal-50 text-teal-700 border border-teal-200',       icon: <Package className="w-3.5 h-3.5" /> },
  INSPECTION_PENDING:   { label: 'Inspection Pending',  color: 'bg-amber-50 text-amber-700 border border-amber-200',    icon: <ShieldCheck className="w-3.5 h-3.5" /> },
  REFUND_APPROVED:      { label: 'Refund Approved',     color: 'bg-emerald-50 text-emerald-700 border border-emerald-200', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
  REPLACEMENT_APPROVED: { label: 'Replacement Approved',color: 'bg-green-50 text-green-700 border border-green-200',    icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
  REJECTED:             { label: 'Rejected',            color: 'bg-red-50 text-red-600 border border-red-200',          icon: <XCircle className="w-3.5 h-3.5" /> },
  CLOSED:               { label: 'Closed',              color: 'bg-slate-100 text-slate-500 border border-slate-200',   icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
};

const REASON_LABELS: Record<string, string> = {
  QUALITY_DEFECT:       'Quality Defect',
  WRONG_ITEM_SHIPPED:   'Wrong Item Shipped',
  QUANTITY_MISMATCH:    'Quantity Mismatch',
  DAMAGED_IN_TRANSIT:   'Damaged in Transit',
  NOT_AS_DESCRIBED:     'Not as Described',
  BUYER_CHANGED_MIND:   'Buyer Changed Mind',
  OTHER:                'Other',
};

const TABS = [
  { key: 'ALL',              label: 'All Returns' },
  { key: 'PENDING',          label: 'Pending' },
  { key: 'REFUND_APPROVED',  label: 'Approved' },
  { key: 'REJECTED',         label: 'Rejected' },
  { key: 'CLOSED',           label: 'Closed' },
];

const PENDING_STATUSES = new Set(['INITIATED', 'PICKUP_SCHEDULED', 'IN_TRANSIT', 'RECEIVED_AT_HUB', 'INSPECTION_PENDING']);

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatINR(val: string | number | null): string {
  if (val === null || val === undefined) return '—';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 }).format(Number(val));
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

// ─── RMA Card ─────────────────────────────────────────────────────────────────

function RmaCard({ rma }: { rma: RmaSummary }) {
  const cfg = STATUS_CFG[rma.status] ?? STATUS_CFG['INITIATED'];
  const displayRefund = rma.resolutionAmt ?? rma.estimatedRefund;
  const isResolved = rma.status === 'REFUND_APPROVED' || rma.status === 'REPLACEMENT_APPROVED' || rma.status === 'CLOSED';

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 hover:shadow-md transition-shadow">
      {/* Top row */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono font-black text-slate-900 text-sm">{rma.rmaNumber}</span>
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${cfg.color}`}>
              {cfg.icon} {cfg.label}
            </span>
            {rma.razorpayRefundId && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-teal-50 text-teal-700 border border-teal-200">
                Refund Initiated
              </span>
            )}
          </div>

          {/* Product info */}
          <div className="mt-2.5">
            {rma.lineItem ? (
              <>
                <p className="font-semibold text-slate-800 text-sm">{rma.lineItem.productName}</p>
                <p className="text-xs text-slate-400 font-mono mt-0.5">
                  SKU: {rma.lineItem.sku} · Return qty: <span className="font-bold text-slate-600">{rma.returnQty}</span> of {rma.lineItem.quantity}
                </p>
              </>
            ) : (
              <p className="font-semibold text-slate-700 text-sm">Sub-order return</p>
            )}
            <p className="text-xs text-slate-400 mt-1">
              {rma.subOrder.vendor.companyName} · {rma.subOrder.subOrderNumber}
            </p>
          </div>
        </div>

        {/* Right side — refund amount */}
        <div className="shrink-0 text-right">
          <p className="text-xs text-slate-400 uppercase tracking-wide mb-0.5">
            {isResolved ? 'Refund Amt' : 'Est. Refund'}
          </p>
          <p className={`font-mono font-black text-base ${isResolved ? 'text-emerald-600' : 'text-slate-700'}`}>
            {formatINR(displayRefund)}
          </p>
          {!isResolved && displayRefund && (
            <p className="text-xs text-slate-400 mt-0.5">subject to inspection</p>
          )}
        </div>
      </div>

      {/* Bottom row */}
      <div className="flex items-center justify-between mt-4 pt-4 border-t border-slate-50">
        <div className="flex gap-4">
          <div>
            <p className="text-xs text-slate-400">Reason</p>
            <p className="text-xs font-semibold text-slate-600 mt-0.5">{REASON_LABELS[rma.reason] ?? rma.reason}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Submitted</p>
            <p className="text-xs font-semibold text-slate-600 mt-0.5">{formatDate(rma.createdAt)}</p>
          </div>
          {rma.resolvedAt && (
            <div>
              <p className="text-xs text-slate-400">Resolved</p>
              <p className="text-xs font-semibold text-slate-600 mt-0.5">{formatDate(rma.resolvedAt)}</p>
            </div>
          )}
        </div>
      </div>

      {/* Replacement note */}
      {rma.status === 'REPLACEMENT_APPROVED' && (
        <div className="mt-3 p-3 bg-green-50 border border-green-200 rounded-xl text-xs text-green-700 font-medium">
          ✅ Replacement approved — the vendor will ship a replacement order. You'll be notified with tracking details.
        </div>
      )}

      {/* Refund note */}
      {rma.status === 'REFUND_APPROVED' && (
        <div className="mt-3 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-700 font-medium">
          ✅ Refund of {formatINR(displayRefund)} has been initiated. Expect credit in 5–7 business days.
          {rma.razorpayRefundId && (
            <span className="block font-mono text-emerald-500 mt-0.5">Ref: {rma.razorpayRefundId}</span>
          )}
        </div>
      )}

      {/* Rejected note */}
      {rma.status === 'REJECTED' && (
        <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-medium">
          ❌ Return request was rejected after inspection. Contact support if you believe this is an error.
        </div>
      )}
    </div>
  );
}

// ─── Skeleton ─────────────────────────────────────────────────────────────────

function RmaSkeleton() {
  return (
    <div className="bg-white rounded-2xl border border-slate-100 p-5 animate-pulse">
      <div className="flex justify-between gap-4">
        <div className="flex-1 space-y-2">
          <div className="h-4 bg-slate-200 rounded w-36" />
          <div className="h-3 bg-slate-100 rounded w-48 mt-2" />
          <div className="h-3 bg-slate-100 rounded w-32" />
        </div>
        <div className="space-y-2">
          <div className="h-3 bg-slate-100 rounded w-16" />
          <div className="h-5 bg-slate-200 rounded w-24" />
        </div>
      </div>
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function RmaPortalPage() {
  const navigate = useNavigate();
  const [rmas, setRmas] = useState<RmaSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('ALL');

  useEffect(() => {
    setLoading(true);
    setError(null);
    fetch('/api/v1/returns', { credentials: 'include' })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const json = await r.json();
        setRmas(json.data ?? []);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  // Client-side tab filtering
  const filtered = rmas.filter((r) => {
    if (activeTab === 'ALL') return true;
    if (activeTab === 'PENDING') return PENDING_STATUSES.has(r.status);
    return r.status === activeTab;
  });

  return (
    <div className="min-h-screen bg-[#F4F6FB]">
      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 bg-orange-50 rounded-xl flex items-center justify-center">
            <RotateCcw className="w-5 h-5 text-orange-500" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-slate-900">Returns & Refunds</h1>
            <p className="text-slate-500 text-sm">{rmas.length} return request{rmas.length !== 1 ? 's' : ''}</p>
          </div>
        </div>

        {/* Info banner */}
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-5 text-sm text-blue-700 flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            Returns are accepted within <strong>10 days</strong> of delivery. Refunds are calculated based on
            the exact quantity returned and processed automatically upon admin approval.
          </span>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 bg-white rounded-xl border border-slate-100 p-1 mb-5 overflow-x-auto">
          {TABS.map(t => (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-all ${
                activeTab === t.key
                  ? 'bg-[#4F46E5] text-white shadow-sm'
                  : 'text-slate-500 hover:bg-slate-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Content */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map(i => <RmaSkeleton key={i} />)}
          </div>
        ) : error ? (
          <div className="bg-white rounded-2xl border border-red-100 p-8 text-center">
            <AlertTriangle className="w-10 h-10 text-red-400 mx-auto mb-3" />
            <p className="font-semibold text-slate-700">Could not load returns</p>
            <p className="text-slate-400 text-sm mt-1">{error}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-4 px-4 py-2 bg-[#4F46E5] text-white rounded-lg text-sm font-semibold"
            >
              Retry
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-100 p-12 text-center">
            <ShoppingBag className="w-12 h-12 text-slate-200 mx-auto mb-4" />
            <p className="font-semibold text-slate-600">
              {activeTab === 'ALL' ? 'No return requests yet' : `No ${activeTab.toLowerCase()} returns`}
            </p>
            {activeTab === 'ALL' && (
              <p className="text-slate-400 text-sm mt-2">
                You can initiate returns from your{' '}
                <button
                  onClick={() => navigate('/marketplace/orders')}
                  className="text-[#4F46E5] font-semibold hover:underline"
                >
                  Order History
                </button>
                {' '}within 10 days of delivery.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map(rma => <RmaCard key={rma.id} rma={rma} />)}
          </div>
        )}
      </div>
    </div>
  );
}
