/**
 * VDP Studio — Dynamic Label Customer Template Studio
 * Full 3-tab workflow: Template Studio | Size Charts | Batch Generate & Export
 *
 * Integrated under: Admin → Labels & Tags → Dynamic Label → Customer Template
 * Route: /admin/labels/vdp-studio
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Upload, Download, FileText, Package, Layers, ChevronRight, ChevronDown,
  CheckCircle2, AlertTriangle, RotateCcw, Play, Trash2, Edit3, Eye,
  BarChart2, PlusCircle, Save, X, Loader2, ExternalLink, Tag,
  Scissors, Grid, Settings,
} from 'lucide-react';

// ─── Types ───────────────────────────────────────────────────────────────────

const VDP_API = import.meta.env.VITE_VDP_API_URL || 'http://localhost:8000';

interface VdpTemplate {
  id: string;
  name: string;
  original_filename?: string;
  canvas_width: string;
  canvas_height: string;
  created_at?: string;
}

interface VdpTemplateDetail extends VdpTemplate {
  svg_content: string;
  field_manifest: Record<string, FieldMeta>;
}

interface FieldMeta {
  type: FieldType;
  bbox?: { x: number; y: number; width: number; height: number };
  label?: string;
}

type FieldType =
  | 'Static'
  | 'Dynamic Text'
  | 'EAN-13 Barcode Slot'
  | 'Size Code (Constant)'
  | 'Size Measurement (cm)'
  | 'Size Highlight Box';

interface SizeChart {
  id: string;
  name: string;
  category: string;
  sizes: Record<string, Record<string, string>>;
}

interface GenerationJob {
  id: string;
  status: 'pending' | 'running' | 'done' | 'error';
  total_rows: number;
  processed_rows: number;
  output_zip_path: string | null;
  output_pdf_path: string | null;
  error_message: string | null;
  created_at: string;
}

// ─── API helpers ─────────────────────────────────────────────────────────────

async function vdpFetch(path: string, opts?: RequestInit) {
  const r = await fetch(`${VDP_API}${path}`, opts);
  if (!r.ok) {
    const err = await r.json().catch(() => ({ detail: r.statusText }));
    throw new Error(err.detail || `HTTP ${r.status}`);
  }
  return r.json();
}

// ─── Shared UI atoms ─────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    pending: 'bg-amber-50 text-amber-700 border border-amber-200',
    running: 'bg-blue-50 text-blue-700 border border-blue-200',
    done:    'bg-emerald-50 text-emerald-700 border border-emerald-200',
    error:   'bg-red-50 text-red-600 border border-red-200',
  };
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${map[status] ?? 'bg-slate-100 text-slate-500'}`}>
      {status}
    </span>
  );
}

function SectionCard({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm">
      <div className="flex items-center gap-2.5 px-5 py-4 border-b border-slate-100">
        <div className="w-8 h-8 bg-[#4F46E5]/10 rounded-lg flex items-center justify-center text-[#4F46E5]">
          {icon}
        </div>
        <h3 className="font-bold text-slate-800">{title}</h3>
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

// ─── Tab 1: Template Studio ──────────────────────────────────────────────────

const FIELD_TYPES: FieldType[] = [
  'Static',
  'Dynamic Text',
  'EAN-13 Barcode Slot',
  'Size Code (Constant)',
  'Size Measurement (cm)',
  'Size Highlight Box',
];

const FIELD_TYPE_COLORS: Record<FieldType, string> = {
  'Static':                'bg-slate-100 text-slate-500',
  'Dynamic Text':           'bg-blue-100 text-blue-700',
  'EAN-13 Barcode Slot':   'bg-amber-100 text-amber-700',
  'Size Code (Constant)':  'bg-purple-100 text-purple-700',
  'Size Measurement (cm)': 'bg-teal-100 text-teal-700',
  'Size Highlight Box':    'bg-orange-100 text-orange-700',
};

function TemplateStudio() {
  const [templates, setTemplates] = useState<VdpTemplate[]>([]);
  const [selected, setSelected] = useState<VdpTemplateDetail | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadName, setUploadName] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [manifest, setManifest] = useState<Record<string, FieldMeta>>({});
  const svgRef = useRef<HTMLDivElement>(null);

  const loadTemplates = useCallback(async () => {
    try {
      const data = await vdpFetch('/api/templates/');
      setTemplates(data);
    } catch (e: any) {
      console.error(e);
    }
  }, []);

  useEffect(() => { loadTemplates(); }, [loadTemplates]);

  async function handleUpload() {
    if (!uploadFile || !uploadName.trim()) return;
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('name', uploadName.trim());
      const result = await fetch(`${VDP_API}/api/templates/upload`, { method: 'POST', body: fd }).then(r => {
        if (!r.ok) throw new Error(`Upload failed: ${r.status}`);
        return r.json();
      });
      await loadTemplates();
      await selectTemplate(result.id);
      setUploadFile(null);
      setUploadName('');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setUploading(false);
    }
  }

  async function selectTemplate(id: string) {
    try {
      const detail: VdpTemplateDetail = await vdpFetch(`/api/templates/${id}`);
      setSelected(detail);
      setManifest(detail.field_manifest || {});
      setSelectedFieldId(null);
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function saveTemplate() {
    if (!selected) return;
    setSaving(true);
    try {
      await vdpFetch(`/api/templates/${selected.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ field_manifest: manifest }),
      });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  // Parse field IDs from SVG
  const fieldIds = React.useMemo(() => {
    if (!selected?.svg_content) return [];
    const matches = Array.from(selected.svg_content.matchAll(/id="([^"]+)"/g));
    return [...new Set(matches.map(m => m[1]).filter(id => !id.startsWith('vdp_') || manifest[id]))];
  }, [selected?.svg_content, manifest]);

  function setFieldType(fieldId: string, type: FieldType) {
    setManifest(prev => ({
      ...prev,
      [fieldId]: { ...(prev[fieldId] || {}), type },
    }));
  }

  async function deleteTemplate(id: string) {
    if (!confirm('Delete this template?')) return;
    await vdpFetch(`/api/templates/${id}`, { method: 'DELETE' });
    if (selected?.id === id) setSelected(null);
    loadTemplates();
  }

  return (
    <div className="grid grid-cols-12 gap-5">
      {/* Left: template list + upload */}
      <div className="col-span-3 space-y-4">
        <SectionCard title="Templates" icon={<Layers className="w-4 h-4" />}>
          {/* Upload form */}
          <div className="space-y-3 pb-4 border-b border-slate-100 mb-4">
            <input
              type="text"
              placeholder="Template name"
              value={uploadName}
              onChange={e => setUploadName(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-[#4F46E5]"
            />
            <label className="flex items-center gap-2 cursor-pointer p-3 border-2 border-dashed border-slate-300 rounded-xl hover:border-[#4F46E5] transition-colors">
              <Upload className="w-4 h-4 text-slate-400" />
              <span className="text-xs text-slate-500 truncate">
                {uploadFile ? uploadFile.name : 'Upload SVG / PDF / AI / EPS'}
              </span>
              <input type="file" className="hidden"
                accept=".svg,.pdf,.ai,.eps"
                onChange={e => setUploadFile(e.target.files?.[0] || null)} />
            </label>
            <button
              onClick={handleUpload}
              disabled={!uploadFile || !uploadName.trim() || uploading}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-[#4F46E5] text-white rounded-xl text-sm font-semibold disabled:opacity-50"
            >
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              {uploading ? 'Uploading…' : 'Upload & Normalize'}
            </button>
          </div>

          {/* Template list */}
          <div className="space-y-2">
            {templates.length === 0 && (
              <p className="text-xs text-slate-400 text-center py-4">No templates yet. Upload one above.</p>
            )}
            {templates.map(t => (
              <div
                key={t.id}
                onClick={() => selectTemplate(t.id)}
                className={`flex items-center gap-2 p-3 rounded-xl border cursor-pointer transition-all ${
                  selected?.id === t.id ? 'border-[#4F46E5] bg-[#4F46E5]/5' : 'border-slate-100 hover:border-slate-200'
                }`}
              >
                <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-700 truncate">{t.name}</p>
                  <p className="text-xs text-slate-400">{t.canvas_width}×{t.canvas_height}px</p>
                </div>
                <button onClick={e => { e.stopPropagation(); deleteTemplate(t.id); }}
                  className="text-slate-300 hover:text-red-500 transition-colors">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </SectionCard>
      </div>

      {/* Center: SVG preview */}
      <div className="col-span-5">
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm h-full">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 bg-[#4F46E5]/10 rounded-lg flex items-center justify-center">
                <Eye className="w-4 h-4 text-[#4F46E5]" />
              </div>
              <h3 className="font-bold text-slate-800">Template Preview</h3>
            </div>
            {selected && (
              <button
                onClick={saveTemplate}
                disabled={saving}
                className="flex items-center gap-1.5 px-4 py-2 bg-[#10B981] text-white rounded-xl text-sm font-semibold disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Save Manifest
              </button>
            )}
          </div>
          <div className="p-5 flex items-start justify-center min-h-[500px]">
            {!selected ? (
              <div className="flex flex-col items-center justify-center h-64 text-slate-300">
                <Layers className="w-16 h-16 mb-3" />
                <p className="text-sm font-medium">Select a template to preview</p>
              </div>
            ) : (
              <div
                ref={svgRef}
                className="border border-slate-200 rounded-xl overflow-hidden shadow-sm"
                style={{ maxWidth: '100%', maxHeight: 560, overflowY: 'auto' }}
                dangerouslySetInnerHTML={{ __html: selected.svg_content }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Right: field binding panel */}
      <div className="col-span-4">
        <SectionCard title="ID & Field Binding" icon={<Settings className="w-4 h-4" />}>
          {!selected ? (
            <p className="text-xs text-slate-400">Select a template to bind fields.</p>
          ) : (
            <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
              {fieldIds.map(fid => {
                const meta = manifest[fid] || { type: 'Dynamic Text' as FieldType };
                return (
                  <div key={fid} className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                    <p className="font-mono text-xs text-slate-700 font-bold mb-2 truncate">{fid}</p>
                    <select
                      value={meta.type || 'Dynamic Text'}
                      onChange={e => setFieldType(fid, e.target.value as FieldType)}
                      className="w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:border-[#4F46E5] bg-white"
                    >
                      {FIELD_TYPES.map(ft => (
                        <option key={ft} value={ft}>{ft}</option>
                      ))}
                    </select>
                    <span className={`inline-block mt-1.5 px-2 py-0.5 rounded-full text-xs font-semibold ${FIELD_TYPE_COLORS[meta.type as FieldType] || ''}`}>
                      {meta.type}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>

        {error && (
          <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Tab 2: Size Charts ──────────────────────────────────────────────────────

const SIZE_KEYS = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

function SizeChartsTab() {
  const [charts, setCharts] = useState<SizeChart[]>([]);
  const [selected, setSelected] = useState<SizeChart | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [creating, setCreating] = useState(false);
  const [editSizes, setEditSizes] = useState<Record<string, Record<string, string>>>({});

  const loadCharts = useCallback(async () => {
    try {
      const data = await vdpFetch('/api/size-charts/');
      setCharts(data);
    } catch (e) { console.error(e); }
  }, []);

  useEffect(() => { loadCharts(); }, [loadCharts]);

  function startEdit(chart: SizeChart) {
    setSelected(chart);
    setEditSizes(JSON.parse(JSON.stringify(chart.sizes)));
    setEditing(true);
  }

  async function saveChart() {
    if (!selected) return;
    setSaving(true);
    try {
      await vdpFetch(`/api/size-charts/${selected.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sizes: editSizes }),
      });
      setEditing(false);
      loadCharts();
    } catch (e: any) { alert(e.message); }
    finally { setSaving(false); }
  }

  async function createChart() {
    if (!newName.trim() || !newCategory.trim()) return;
    const emptySizes: Record<string, Record<string, string>> = {};
    SIZE_KEYS.forEach(sk => { emptySizes[sk] = { chest_cm: '', length_cm: '', waist_cm: '' }; });
    try {
      await vdpFetch('/api/size-charts/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim(), category: newCategory.trim(), sizes: emptySizes }),
      });
      setCreating(false);
      setNewName(''); setNewCategory('');
      loadCharts();
    } catch (e: any) { alert(e.message); }
  }

  async function deleteChart(id: string) {
    if (!confirm('Delete this size chart?')) return;
    await vdpFetch(`/api/size-charts/${id}`, { method: 'DELETE' });
    if (selected?.id === id) { setSelected(null); setEditing(false); }
    loadCharts();
  }

  // Get all measurement keys across all sizes for the selected/editing chart
  const measurementKeys = React.useMemo(() => {
    const src = editing ? editSizes : (selected?.sizes || {});
    const keys = new Set<string>();
    Object.values(src).forEach(s => Object.keys(s).forEach(k => keys.add(k)));
    return Array.from(keys);
  }, [editing, editSizes, selected]);

  return (
    <div className="grid grid-cols-12 gap-5">
      {/* Chart list */}
      <div className="col-span-4">
        <SectionCard title="Garment Size Charts" icon={<BarChart2 className="w-4 h-4" />}>
          <button
            onClick={() => setCreating(true)}
            className="w-full flex items-center gap-2 justify-center py-2 mb-4 border-2 border-dashed border-[#4F46E5]/30 rounded-xl text-[#4F46E5] text-sm font-semibold hover:bg-[#4F46E5]/5"
          >
            <PlusCircle className="w-4 h-4" /> New Size Chart
          </button>

          {creating && (
            <div className="p-3 bg-[#4F46E5]/5 border border-[#4F46E5]/20 rounded-xl mb-3 space-y-2">
              <input placeholder="Name (e.g. Men's T-Shirt)" value={newName}
                onChange={e => setNewName(e.target.value)}
                className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:border-[#4F46E5]" />
              <input placeholder="Category key (e.g. mens_tshirt)" value={newCategory}
                onChange={e => setNewCategory(e.target.value)}
                className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:border-[#4F46E5] font-mono" />
              <div className="flex gap-2">
                <button onClick={createChart}
                  className="flex-1 py-2 bg-[#4F46E5] text-white rounded-lg text-xs font-semibold">
                  Create
                </button>
                <button onClick={() => setCreating(false)}
                  className="px-3 py-2 border border-slate-200 rounded-lg text-xs text-slate-500">
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            {charts.map(c => (
              <div key={c.id}
                onClick={() => startEdit(c)}
                className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                  selected?.id === c.id ? 'border-[#4F46E5] bg-[#4F46E5]/5' : 'border-slate-100 hover:border-slate-200'
                }`}
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-700 truncate">{c.name}</p>
                  <p className="font-mono text-xs text-slate-400">{c.category}</p>
                </div>
                <button onClick={e => { e.stopPropagation(); deleteChart(c.id); }}
                  className="text-slate-300 hover:text-red-500 transition-colors">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </SectionCard>
      </div>

      {/* Size table editor */}
      <div className="col-span-8">
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 bg-[#4F46E5]/10 rounded-lg flex items-center justify-center">
                <Grid className="w-4 h-4 text-[#4F46E5]" />
              </div>
              <h3 className="font-bold text-slate-800">
                {selected ? `${selected.name} — Measurements` : 'Select a size chart to edit'}
              </h3>
            </div>
            {editing && (
              <button onClick={saveChart} disabled={saving}
                className="flex items-center gap-1.5 px-4 py-2 bg-[#10B981] text-white rounded-xl text-sm font-semibold disabled:opacity-50">
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Save
              </button>
            )}
          </div>
          <div className="p-5">
            {!selected ? (
              <div className="text-center py-16 text-slate-300">
                <BarChart2 className="w-12 h-12 mx-auto mb-3" />
                <p className="text-sm">Select or create a size chart</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#0F172A] text-white">
                      <th className="px-4 py-3 text-left font-bold text-xs uppercase tracking-wider rounded-tl-xl">Measurement</th>
                      {SIZE_KEYS.map(sk => (
                        <th key={sk} className="px-3 py-3 text-center font-bold text-sm">{sk}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {measurementKeys.map((mKey, mi) => (
                      <tr key={mKey} className={mi % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                        <td className="px-4 py-2.5 font-mono text-xs text-slate-700 font-semibold">{mKey}</td>
                        {SIZE_KEYS.map(sk => {
                          const val = editing
                            ? (editSizes[sk]?.[mKey] ?? '')
                            : (selected.sizes[sk]?.[mKey] ?? '—');
                          return (
                            <td key={sk} className="px-3 py-2.5 text-center">
                              {editing ? (
                                <input
                                  type="text"
                                  value={val}
                                  onChange={e => setEditSizes(prev => ({
                                    ...prev,
                                    [sk]: { ...prev[sk], [mKey]: e.target.value },
                                  }))}
                                  className="w-full text-center font-mono text-xs border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:border-[#4F46E5]"
                                />
                              ) : (
                                <span className="font-mono text-xs text-slate-600">{val}</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Tab 3: Batch Generate & Export ──────────────────────────────────────────

function BatchGenerateTab() {
  const [templates, setTemplates] = useState<VdpTemplate[]>([]);
  const [sizeCharts, setSizeCharts] = useState<SizeChart[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [selectedChart, setSelectedChart] = useState('');
  const [dataFile, setDataFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [jobs, setJobs] = useState<GenerationJob[]>([]);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewingHeaders, setPreviewingHeaders] = useState(false);
  const pollingRef = useRef<number | null>(null);

  // Key template fields that benefit from column mapping
  const TEMPLATE_FIELD_IDS = [
    'style_no', 'brand', 'season', 'color', 'fabric', 'care_code',
    'country_of_origin', 'ean_code', 'size_code', 'garment_category',
  ];

  useEffect(() => {
    Promise.all([
      vdpFetch('/api/templates/').catch(() => []),
      vdpFetch('/api/size-charts/').catch(() => []),
      vdpFetch('/api/jobs/').catch(() => []),
    ]).then(([t, sc, j]) => {
      setTemplates(t);
      setSizeCharts(sc);
      setJobs(j);
    });
  }, []);

  // Poll active jobs
  useEffect(() => {
    const hasActive = jobs.some(j => j.status === 'pending' || j.status === 'running');
    if (hasActive) {
      pollingRef.current = window.setInterval(async () => {
        const updated: GenerationJob[] = await vdpFetch('/api/jobs/').catch(() => []);
        setJobs(updated);
        if (!updated.some(j => j.status === 'pending' || j.status === 'running')) {
          clearInterval(pollingRef.current!);
        }
      }, 2000);
    }
    return () => { if (pollingRef.current) clearInterval(pollingRef.current); };
  }, [jobs]);

  async function previewHeaders() {
    if (!dataFile) return;
    setPreviewingHeaders(true);
    const fd = new FormData();
    fd.append('file', dataFile);
    try {
      const r = await fetch(`${VDP_API}/api/jobs/preview-headers`, { method: 'POST', body: fd });
      const data = await r.json();
      const cols: string[] = data.headers || [];
      setHeaders(cols);
      // Auto-map matching columns to template field IDs
      const autoMap: Record<string, string> = {};
      TEMPLATE_FIELD_IDS.forEach(fieldId => {
        const match = cols.find(c => c.toLowerCase() === fieldId.toLowerCase() || c.toLowerCase().replace(/[\s-]/g, '_') === fieldId);
        if (match) autoMap[fieldId] = match;
      });
      setColumnMapping(autoMap);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setPreviewingHeaders(false);
    }
  }

  async function startGeneration() {
    if (!selectedTemplate || !dataFile) return;
    setGenerating(true);
    setError(null);
    const fd = new FormData();
    fd.append('file', dataFile);
    fd.append('template_id', selectedTemplate);
    if (selectedChart) fd.append('size_chart_id', selectedChart);
    fd.append('column_mapping', JSON.stringify(columnMapping));
    try {
      const result = await fetch(`${VDP_API}/api/jobs/generate`, { method: 'POST', body: fd }).then(r => {
        if (!r.ok) throw new Error(`Generation failed: ${r.status}`);
        return r.json();
      });
      setJobs(prev => [result, ...prev]);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Configuration */}
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-5">
          <SectionCard title="Job Configuration" icon={<Settings className="w-4 h-4" />}>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1.5">
                  Master Template *
                </label>
                <select value={selectedTemplate} onChange={e => setSelectedTemplate(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#4F46E5]">
                  <option value="">— Select template —</option>
                  {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1.5">
                  Size Chart (optional)
                </label>
                <select value={selectedChart} onChange={e => setSelectedChart(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#4F46E5]">
                  <option value="">— Auto-detect from data —</option>
                  {sizeCharts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1.5">
                  Order Data File (CSV / XLSX) *
                </label>
                <label className="flex items-center gap-2 cursor-pointer p-3 border-2 border-dashed border-slate-300 rounded-xl hover:border-[#4F46E5] transition-colors">
                  <Upload className="w-4 h-4 text-slate-400" />
                  <span className="text-xs text-slate-500 truncate">
                    {dataFile ? dataFile.name : 'Upload CSV or Excel'}
                  </span>
                  <input type="file" className="hidden" accept=".csv,.xlsx,.xls"
                    onChange={e => { setDataFile(e.target.files?.[0] || null); setHeaders([]); }} />
                </label>
                {dataFile && (
                  <button onClick={previewHeaders} disabled={previewingHeaders}
                    className="mt-2 w-full flex items-center justify-center gap-1.5 py-2 border border-[#4F46E5] text-[#4F46E5] rounded-xl text-xs font-semibold hover:bg-[#4F46E5]/5">
                    {previewingHeaders ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
                    Preview Headers & Auto-Map
                  </button>
                )}
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">
                  ⚠ {error}
                </div>
              )}

              <button
                onClick={startGeneration}
                disabled={!selectedTemplate || !dataFile || generating}
                className="w-full flex items-center justify-center gap-2 py-3 bg-[#4F46E5] text-white rounded-xl font-semibold text-sm disabled:opacity-50"
              >
                {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                {generating ? 'Starting…' : 'Generate Labels'}
              </button>
            </div>
          </SectionCard>
        </div>

        {/* Column mapping */}
        <div className="col-span-7">
          <SectionCard title="Column → Field Mapping" icon={<Grid className="w-4 h-4" />}>
            {headers.length === 0 ? (
              <div className="text-center py-10 text-slate-300">
                <Grid className="w-10 h-10 mx-auto mb-3" />
                <p className="text-sm">Upload a data file and click "Preview Headers" to configure column mapping.</p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {TEMPLATE_FIELD_IDS.map(fieldId => (
                  <div key={fieldId} className="flex items-center gap-3">
                    <div className="w-40 shrink-0">
                      <span className="font-mono text-xs text-slate-700 font-bold">{fieldId}</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                    <select
                      value={columnMapping[fieldId] || ''}
                      onChange={e => setColumnMapping(prev => ({ ...prev, [fieldId]: e.target.value }))}
                      className="flex-1 text-xs border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:border-[#4F46E5]"
                    >
                      <option value="">— skip —</option>
                      {headers.map(h => <option key={h} value={h}>{h}</option>)}
                    </select>
                    {columnMapping[fieldId] && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    )}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      </div>

      {/* Jobs list */}
      <SectionCard title="Generation Jobs" icon={<Layers className="w-4 h-4" />}>
        {jobs.length === 0 ? (
          <p className="text-sm text-slate-400 text-center py-6">No jobs yet. Run your first batch above.</p>
        ) : (
          <div className="space-y-3">
            {jobs.map(job => (
              <div key={job.id} className="flex items-center gap-4 p-4 bg-slate-50 rounded-xl border border-slate-100">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-mono text-xs text-slate-500">{job.id.slice(0, 8)}…</span>
                    <StatusBadge status={job.status} />
                    <span className="text-xs text-slate-400">
                      {new Date(job.created_at).toLocaleString('en-IN')}
                    </span>
                  </div>
                  {job.status === 'running' && (
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#4F46E5] rounded-full transition-all"
                          style={{ width: `${job.total_rows ? (job.processed_rows / job.total_rows) * 100 : 0}%` }}
                        />
                      </div>
                      <span className="text-xs text-slate-500 shrink-0">
                        {job.processed_rows}/{job.total_rows}
                      </span>
                    </div>
                  )}
                  {job.status === 'done' && (
                    <p className="text-xs text-emerald-600 font-semibold">
                      ✓ {job.total_rows} labels generated successfully
                    </p>
                  )}
                  {job.error_message && (
                    <p className="text-xs text-red-600">{job.error_message}</p>
                  )}
                </div>
                {job.status === 'done' && (
                  <div className="flex gap-2 shrink-0">
                    {job.output_pdf_path && (
                      <a href={`${VDP_API}${job.output_pdf_path}`} target="_blank" rel="noopener noreferrer"
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-[#4F46E5] text-white rounded-lg text-xs font-semibold hover:bg-indigo-700">
                        <FileText className="w-3.5 h-3.5" /> PDF
                      </a>
                    )}
                    {job.output_zip_path && (
                      <a href={`${VDP_API}${job.output_zip_path}`} target="_blank" rel="noopener noreferrer"
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-700 text-white rounded-lg text-xs font-semibold hover:bg-slate-800">
                        <Download className="w-3.5 h-3.5" /> ZIP
                      </a>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

// ─── Main VDP Studio Page ─────────────────────────────────────────────────────

type TabId = 'studio' | 'size-charts' | 'generate';

const TABS: { id: TabId; label: string; icon: React.ReactNode }[] = [
  { id: 'studio',      label: '1. Template Studio',         icon: <Layers className="w-4 h-4" /> },
  { id: 'size-charts', label: '2. Size Charts',             icon: <BarChart2 className="w-4 h-4" /> },
  { id: 'generate',    label: '3. Batch Generate & Export', icon: <Play className="w-4 h-4" /> },
];

export default function VdpStudioPage() {
  const [activeTab, setActiveTab] = useState<TabId>('studio');

  return (
    <div className="min-h-screen bg-[#F4F6FB]">
      {/* Header */}
      <div className="bg-white border-b border-slate-100 px-6 py-4 mb-6">
        <div className="max-w-screen-2xl mx-auto">
          <div className="flex items-center gap-3 mb-1">
            <div className="w-10 h-10 bg-[#4F46E5]/10 rounded-xl flex items-center justify-center">
              <Tag className="w-5 h-5 text-[#4F46E5]" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-400 mb-0.5">
                <span>Labels & Tags</span>
                <ChevronRight className="w-3 h-3" />
                <span>Dynamic Label</span>
                <ChevronRight className="w-3 h-3" />
                <span className="text-[#4F46E5] font-semibold">Customer Template — VDP Studio</span>
              </div>
              <h1 className="text-xl font-black text-slate-900">Variable Data Printing Studio</h1>
            </div>
          </div>
          <p className="text-sm text-slate-500 ml-13 pl-13">
            Open-source label & tag VDP workflow — Template Studio → Size Charts → Batch Generate print-ready PDFs with vector EAN-13 barcodes.
          </p>
        </div>
      </div>

      <div className="max-w-screen-2xl mx-auto px-6 pb-10">
        {/* Info banner */}
        <div className="flex items-start gap-3 p-4 bg-indigo-50 border border-indigo-200 rounded-xl mb-6 text-sm text-indigo-700">
          <Scissors className="w-5 h-5 mt-0.5 shrink-0" />
          <div>
            <span className="font-bold">100% Open-Source VDP Studio</span> — No Adobe Illustrator required.
            Upload SVG/PDF/AI templates, bind dynamic fields, manage size charts with matrix highlights,
            and batch-generate print-ready PDFs with vector EAN-13 barcodes. Runs on FastAPI + lxml + python-barcode + CairoSVG.
            <span className="ml-2 font-semibold">Backend must be running at <code className="bg-indigo-100 px-1 rounded">{VDP_API}</code></span>
          </div>
        </div>

        {/* Tab nav */}
        <div className="flex gap-1 bg-white rounded-xl border border-slate-100 p-1 mb-6">
          {TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold transition-all ${
                activeTab === tab.id
                  ? 'bg-[#4F46E5] text-white shadow-sm'
                  : 'text-slate-500 hover:bg-slate-50'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab content */}
        {activeTab === 'studio'      && <TemplateStudio />}
        {activeTab === 'size-charts' && <SizeChartsTab />}
        {activeTab === 'generate'    && <BatchGenerateTab />}
      </div>
    </div>
  );
}
