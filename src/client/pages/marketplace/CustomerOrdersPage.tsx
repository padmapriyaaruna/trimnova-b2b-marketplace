/**
 * CustomerOrdersPage.tsx — TrimNova My Orders
 * Full order list replacing the 14-line stub.
 * Fetches from GET /api/v1/orders; shows status filter tabs,
 * order cards, return-available chips, and links to order detail.
 */

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ClipboardList, ChevronRight, Package, Truck, CheckCircle2,
  Clock, AlertTriangle, XCircle, RotateCcw, ShoppingBag,
} from 'lucide-react';

// ─── Types ───────────────────────────────────────────────────────────────────

type OrderStatus =
  | 'PENDING' | 'CONFIRMED' | 'PROCESSING' | 'SHIPPED'
  | 'DELIVERED' | 'RETURN_REQUESTED' | 'CANCELLED' | 'PARTIALLY_DELIVERED';

interface SubOrderSummary {
  id: string;
  subOrderNumber: string;
  status: string;
  vendor: { companyName: string };
}

interface OrderSummary {
  id: string;
  orderNumber: string;
  createdAt: string;
  totalAmount: number | string;
  status: OrderStatus;
  subOrders: SubOrderSummary[];
  deliveredAt?: string;
}

// ─── Status config ────────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  PENDING:            { label: 'Pending',          color: 'bg-amber-50 text-amber-700 border border-amber-200',     icon: <Clock className="w-3.5 h-3.5" /> },
  CONFIRMED:          { label: 'Confirmed',         color: 'bg-blue-50 text-blue-700 border border-blue-200',        icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
  PROCESSING:         { label: 'Processing',        color: 'bg-indigo-50 text-indigo-700 border border-indigo-200',  icon: <Package className="w-3.5 h-3.5" /> },
  SHIPPED:            { label: 'Shipped',           color: 'bg-cyan-50 text-cyan-700 border border-cyan-200',        icon: <Truck className="w-3.5 h-3.5" /> },
  DELIVERED:          { label: 'Delivered',         color: 'bg-emerald-50 text-emerald-700 border border-emerald-200', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
  PARTIALLY_DELIVERED:{ label: 'Part. Delivered',  color: 'bg-teal-50 text-teal-700 border border-teal-200',        icon: <Package className="w-3.5 h-3.5" /> },
  RETURN_REQUESTED:   { label: 'Return Requested', color: 'bg-orange-50 text-orange-700 border border-orange-200',  icon: <RotateCcw className="w-3.5 h-3.5" /> },
  CANCELLED:          { label: 'Cancelled',         color: 'bg-red-50 text-red-600 border border-red-200',           icon: <XCircle className="w-3.5 h-3.5" /> },
};

const TABS = [
  { key: 'ALL',              label: 'All Orders' },
  { key: 'ACTIVE',           label: 'Active' },
  { key: 'DELIVERED',        label: 'Delivered' },
  { key: 'RETURN_REQUESTED', label: 'Returns' },
  { key: 'CANCELLED',        label: 'Cancelled' },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatINR(amount: number | string): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 }).format(Number(amount));
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function daysLeft(deliveredAt?: string): number | null {
  if (!deliveredAt) return null;
  const deadline = new Date(deliveredAt).getTime() + 10 * 24 * 60 * 60 * 1000;
  const diff = Math.ceil((deadline - Date.now()) / (24 * 60 * 60 * 1000));
  return diff;
}

// ─── OrderCard ────────────────────────────────────────────────────────────────

function OrderCard({ order, onClick }: { order: OrderSummary; onClick: () => void }) {
  const cfg = STATUS_CONFIG[order.status] ?? STATUS_CONFIG['PENDING'];
  const days = daysLeft(order.deliveredAt);
  const returnAvailable = order.status === 'DELIVERED' && days !== null && days > 0;

  return (
    <button
      onClick={onClick}
      className="w-full text-left bg-white rounded-2xl border border-slate-100 shadow-sm hover:shadow-md hover:border-[#4F46E5]/30 transition-all duration-150 p-5"
    >
      <div className="flex items-start justify-between gap-4">
        {/* Left */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono font-black text-slate-900 text-sm">{order.orderNumber}</span>
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${cfg.color}`}>
              {cfg.icon} {cfg.label}
            </span>
            {returnAvailable && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-700 border border-amber-300">
                <RotateCcw className="w-3 h-3" /> Return available · {days}d left
              </span>
            )}
          </div>

          <p className="text-slate-400 text-xs mt-1.5">{formatDate(order.createdAt)}</p>

          {/* Vendor chips */}
          <div className="flex flex-wrap gap-1.5 mt-2.5">
            {order.subOrders.slice(0, 3).map(so => (
              <span key={so.id} className="text-xs bg-slate-50 text-slate-600 border border-slate-200 px-2 py-0.5 rounded-lg">
                {so.vendor.companyName}
              </span>
            ))}
            {order.subOrders.length > 3 && (
              <span className="text-xs text-slate-400">+{order.subOrders.length - 3} more</span>
            )}
          </div>
        </div>

        {/* Right */}
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span className="font-mono font-black text-slate-900 text-base">{formatINR(order.totalAmount)}</span>
          <span className="text-xs text-slate-400">{order.subOrders.length} vendor{order.subOrders.length !== 1 ? 's' : ''}</span>
          <ChevronRight className="w-4 h-4 text-slate-300 mt-1" />
        </div>
      </div>
    </button>
  );
}

// ─── Skeleton ─────────────────────────────────────────────────────────────────

function OrderSkeleton() {
  return (
    <div className="bg-white rounded-2xl border border-slate-100 p-5 animate-pulse">
      <div className="flex justify-between gap-4">
        <div className="flex-1 space-y-2">
          <div className="h-4 bg-slate-200 rounded w-40" />
          <div className="h-3 bg-slate-100 rounded w-24" />
          <div className="flex gap-2 mt-2">
            <div className="h-5 bg-slate-100 rounded-lg w-28" />
            <div className="h-5 bg-slate-100 rounded-lg w-24" />
          </div>
        </div>
        <div className="space-y-2">
          <div className="h-5 bg-slate-200 rounded w-20" />
          <div className="h-3 bg-slate-100 rounded w-12" />
        </div>
      </div>
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function CustomerOrdersPage() {
  const navigate = useNavigate();
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('ALL');

  useEffect(() => {
    setLoading(true);
    setError(null);
    fetch('/api/v1/orders', { credentials: 'include' })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const json = await r.json();
        setOrders(json.data ?? []);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  // Client-side tab filtering
  const ACTIVE_STATUSES = new Set(['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'PARTIALLY_DELIVERED']);
  const filtered = orders.filter((o) => {
    if (activeTab === 'ALL') return true;
    if (activeTab === 'ACTIVE') return ACTIVE_STATUSES.has(o.status);
    return o.status === activeTab;
  });

  return (
    <div className="min-h-screen bg-[#F4F6FB]">
      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 bg-[#4F46E5]/10 rounded-xl flex items-center justify-center">
            <ClipboardList className="w-5 h-5 text-[#4F46E5]" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-slate-900">My Orders</h1>
            <p className="text-slate-500 text-sm">{orders.length} order{orders.length !== 1 ? 's' : ''} total</p>
          </div>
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
            {[1,2,3].map(i => <OrderSkeleton key={i} />)}
          </div>
        ) : error ? (
          <div className="bg-white rounded-2xl border border-red-100 p-8 text-center">
            <AlertTriangle className="w-10 h-10 text-red-400 mx-auto mb-3" />
            <p className="font-semibold text-slate-700">Could not load orders</p>
            <p className="text-slate-400 text-sm mt-1">{error}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-4 px-4 py-2 bg-[#4F46E5] text-white rounded-lg text-sm font-semibold hover:bg-indigo-700"
            >
              Retry
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-100 p-12 text-center">
            <ShoppingBag className="w-12 h-12 text-slate-200 mx-auto mb-4" />
            <p className="font-semibold text-slate-600">
              {activeTab === 'ALL' ? 'No orders yet' : `No ${activeTab.toLowerCase().replace('_', ' ')} orders`}
            </p>
            {activeTab === 'ALL' && (
              <button
                onClick={() => navigate('/marketplace')}
                className="mt-4 px-5 py-2 bg-[#4F46E5] text-white rounded-xl text-sm font-semibold hover:bg-indigo-700"
              >
                Start Shopping →
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map(order => (
              <OrderCard
                key={order.id}
                order={order}
                onClick={() => navigate(`/marketplace/orders/${order.id}`)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
