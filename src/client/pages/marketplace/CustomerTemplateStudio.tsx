/**
 * CustomerTemplateStudio.tsx
 * Labels & Tags → Customer Template
 *
 * Customer-facing VDP (Variable Data Printing) studio.
 * Flow:
 *  1. Customer uploads their garment label design (SVG / PDF / AI / EPS)
 *  2. System normalises & shows an interactive preview
 *  3. Customer maps data fields (brand, size, barcode…)
 *  4. Customer uploads their order CSV / enters data manually
 *  5. System generates print-ready PDFs with injected data + EAN-13 barcodes
 *  6. Customer downloads the ZIP / individual PDFs
 */

import React, { useState, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Upload, FileText, Tag, ChevronRight, ChevronDown,
  CheckCircle, AlertCircle, Download, Eye, Loader2,
  Layers, Barcode, Ruler, ArrowLeft, Info, FileImage,
  RefreshCw, PlusCircle, Trash2, Package
} from 'lucide-react';

/* ─── Types ──────────────────────────────────────────────────────────────── */
type Step = 'upload' | 'preview' | 'map-fields' | 'batch-data' | 'generate' | 'download';

interface TemplateField {
  id: string;
  fieldType: 'Static' | 'Dynamic Text' | 'EAN-13 Barcode Slot' | 'Size Code' | 'Size Measurement' | 'Size Highlight Box';
  label: string;
}

interface ManualRow {
  id: string;
  brand: string;
  style_no: string;
  size_code: string;
  ean_code: string;
  color: string;
  fabric: string;
}

const VDP_API = import.meta.env.VITE_VDP_API_URL || 'http://localhost:8001';

const FIELD_TYPES: TemplateField['fieldType'][] = [
  'Static', 'Dynamic Text', 'EAN-13 Barcode Slot',
  'Size Code', 'Size Measurement', 'Size Highlight Box',
];

const FIELD_COLOR: Record<TemplateField['fieldType'], string> = {
  'Static':               'bg-slate-100 text-slate-600',
  'Dynamic Text':         'bg-indigo-100 text-indigo-700',
  'EAN-13 Barcode Slot':  'bg-amber-100 text-amber-700',
  'Size Code':            'bg-emerald-100 text-emerald-700',
  'Size Measurement':     'bg-cyan-100 text-cyan-700',
  'Size Highlight Box':   'bg-violet-100 text-violet-700',
};

/* ─── Step Indicator ─────────────────────────────────────────────────────── */
const STEPS: { key: Step; label: string }[] = [
  { key: 'upload',     label: 'Upload Design'  },
  { key: 'preview',    label: 'Preview'        },
  { key: 'map-fields', label: 'Map Fields'     },
  { key: 'batch-data', label: 'Enter Data'     },
  { key: 'generate',   label: 'Generate'       },
  { key: 'download',   label: 'Download'       },
];

function StepBar({ current }: { current: Step }) {
  const idx = STEPS.findIndex(s => s.key === current);
  return (
    <div className="flex items-center gap-0 mb-8 overflow-x-auto pb-1">
      {STEPS.map((s, i) => (
        <React.Fragment key={s.key}>
          <div className="flex flex-col items-center min-w-[80px]">
            <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold border-2 transition-all
              ${i < idx  ? 'bg-[#4F46E5] border-[#4F46E5] text-white' : ''}
              ${i === idx ? 'bg-white border-[#4F46E5] text-[#4F46E5]' : ''}
              ${i > idx  ? 'bg-white border-slate-200 text-slate-400' : ''}
            `}>
              {i < idx ? <CheckCircle className="w-4 h-4" /> : i + 1}
            </div>
            <span className={`text-xs mt-1 font-medium text-center leading-tight
              ${i === idx ? 'text-[#4F46E5]' : i < idx ? 'text-slate-600' : 'text-slate-400'}
            `}>{s.label}</span>
          </div>
          {i < STEPS.length - 1 && (
            <div className={`flex-1 h-0.5 mx-1 mt-[-12px] min-w-[16px]
              ${i < idx ? 'bg-[#4F46E5]' : 'bg-slate-200'}
            `} />
          )}
        </React.Fragment>
      ))}
    </div>
  );
}

/* ─── Main Page ──────────────────────────────────────────────────────────── */
export default function CustomerTemplateStudio() {
  const navigate = useNavigate();
  const fileInputRef  = useRef<HTMLInputElement>(null);
  const csvInputRef   = useRef<HTMLInputElement>(null);

  const [step, setStep]           = useState<Step>('upload');
  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError]         = useState<string | null>(null);

  /* template state */
  const [templateId, setTemplateId]   = useState<string | null>(null);
  const [svgPreview, setSvgPreview]   = useState<string | null>(null);
  const [fileName, setFileName]       = useState<string>('');
  const [fields, setFields]           = useState<TemplateField[]>([
    { id: 'brand',    fieldType: 'Dynamic Text',         label: 'Brand Name'    },
    { id: 'style_no', fieldType: 'Dynamic Text',         label: 'Style Number'  },
    { id: 'size_code',fieldType: 'Size Code',            label: 'Size Code'     },
    { id: 'ean_code', fieldType: 'EAN-13 Barcode Slot',  label: 'Barcode (EAN-13)' },
    { id: 'color',    fieldType: 'Dynamic Text',         label: 'Colour'        },
    { id: 'fabric',   fieldType: 'Dynamic Text',         label: 'Fabric / Composition' },
  ]);

  /* batch data */
  const [csvFile, setCsvFile]       = useState<File | null>(null);
  const [useManual, setUseManual]   = useState(false);
  const [rows, setRows]             = useState<ManualRow[]>([
    { id: '1', brand: '', style_no: '', size_code: '', ean_code: '', color: '', fabric: '' }
  ]);

  /* job result */
  const [jobId, setJobId]       = useState<string | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);

  /* ── Upload design ──────────────────────────────────────────────────────── */
  const handleFileSelect = useCallback(async (file: File) => {
    setError(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('name', file.name.replace(/\.[^/.]+$/, '') || 'My Label Template');
      const res = await fetch(`${VDP_API}/api/templates/upload`, {
        method: 'POST',
        body: form,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail ?? `Upload failed (${res.status})`);
      }
      const data = await res.json();
      setTemplateId(data.id);
      setFileName(file.name);

      /* fetch the normalised SVG for preview */
      const svgRes = await fetch(`${VDP_API}/api/templates/${data.id}/svg`);
      if (svgRes.ok) {
        const svgText = await svgRes.text();
        setSvgPreview(svgText);
      }
      setStep('preview');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Upload failed. Is the VDP backend running?');
    } finally {
      setUploading(false);
    }
  }, []);

  /* ── Generate job ───────────────────────────────────────────────────────── */
  const handleGenerate = useCallback(async () => {
    if (!templateId) return;
    setError(null);
    setGenerating(true);
    try {
      let body: FormData | string;
      let headers: HeadersInit = {};

      if (csvFile) {
        const form = new FormData();
        form.append('template_id', templateId);
        form.append('file', csvFile);
        body = form;
      } else {
        /* build a mini CSV from manual rows */
        const header = 'brand,style_no,size_code,ean_code,color,fabric';
        const csvRows = rows.map(r =>
          `${r.brand},${r.style_no},${r.size_code},${r.ean_code},${r.color},${r.fabric}`
        );
        const csvBlob = new Blob([[header, ...csvRows].join('\n')], { type: 'text/csv' });
        const form = new FormData();
        form.append('template_id', templateId);
        form.append('file', csvBlob, 'manual_data.csv');
        body = form;
      }

      const res = await fetch(`${VDP_API}/api/jobs/generate`, {
        method: 'POST',
        body,
        headers,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail ?? `Generation failed (${res.status})`);
      }
      const data = await res.json();
      setJobId(data.id);
      setStep('generate');

      /* poll for completion */
      await pollJob(data.id);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Generation failed');
      setGenerating(false);
    }
  }, [templateId, csvFile, rows]);

  const pollJob = async (id: string) => {
    for (let i = 0; i < 60; i++) {
      await new Promise(r => setTimeout(r, 2000));
      try {
        const res = await fetch(`${VDP_API}/api/jobs/${id}`);
        const data = await res.json();
        if (data.status === 'DONE') {
          setDownloadUrl(`${VDP_API}/api/jobs/${id}/download`);
          setStep('download');
          setGenerating(false);
          return;
        }
        if (data.status === 'FAILED') {
          setError(data.error ?? 'Job failed');
          setGenerating(false);
          return;
        }
      } catch { /* retry */ }
    }
    setError('Generation timed out. Please try again.');
    setGenerating(false);
  };

  /* ── Manual rows helpers ────────────────────────────────────────────────── */
  const addRow = () => setRows(r => [...r, {
    id: String(Date.now()), brand: '', style_no: '', size_code: '', ean_code: '', color: '', fabric: ''
  }]);
  const removeRow = (id: string) => setRows(r => r.filter(x => x.id !== id));
  const updateRow = (id: string, key: keyof ManualRow, value: string) =>
    setRows(r => r.map(x => x.id === id ? { ...x, [key]: value } : x));

  /* ── Render ──────────────────────────────────────────────────────────────── */
  return (
    <div className="min-h-screen bg-[#F4F6FB] p-6">
      <div className="max-w-5xl mx-auto">

        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-sm text-slate-500 mb-4">
          <button onClick={() => navigate('/marketplace')} className="hover:text-[#4F46E5] transition-colors">
            Marketplace
          </button>
          <ChevronRight className="w-4 h-4" />
          <span className="text-slate-400">Labels &amp; Tags</span>
          <ChevronRight className="w-4 h-4" />
          <span className="text-slate-800 font-medium">Customer Template</span>
        </div>

        {/* Header */}
        <div className="flex items-start justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <Tag className="w-6 h-6 text-[#4F46E5]" />
              Custom Label &amp; Tag Studio
            </h1>
            <p className="text-slate-500 text-sm mt-1">
              Upload your garment label design, map fields, enter order data and download print-ready PDFs with injected barcodes.
            </p>
          </div>
          <button
            onClick={() => navigate('/marketplace')}
            className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
        </div>

        {/* VDP backend notice */}
        <div className="mb-5 flex items-start gap-2 bg-indigo-50 border border-indigo-100 rounded-xl px-4 py-3 text-sm text-indigo-700">
          <Info className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            This studio connects to the VDP engine at <code className="font-mono bg-indigo-100 px-1 rounded">{VDP_API}</code>.
            For full functionality (barcode injection &amp; PDF export), ensure the VDP backend is running.
          </span>
        </div>

        {/* Step bar */}
        <StepBar current={step} />

        {/* Error banner */}
        {error && (
          <div className="mb-5 flex items-start gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* ── STEP 1: Upload ──────────────────────────────────────────────── */}
        {step === 'upload' && (
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-8">
            <h2 className="text-lg font-semibold text-slate-800 mb-1">Upload Your Label Design</h2>
            <p className="text-sm text-slate-500 mb-6">
              Supported formats: <strong>SVG</strong> (recommended), <strong>PDF</strong>, <strong>AI</strong>, <strong>EPS</strong>.
              On the cloud deployment only <strong>SVG</strong> is supported — export SVG from Illustrator or any design tool.
              The file will be normalised automatically.
            </p>

            {/* Drop zone */}
            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={e => e.preventDefault()}
              onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFileSelect(f); }}
              className="border-2 border-dashed border-slate-200 rounded-2xl p-14 flex flex-col items-center gap-4
                         cursor-pointer hover:border-[#4F46E5] hover:bg-indigo-50/40 transition-all group"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-12 h-12 text-[#4F46E5] animate-spin" />
                  <p className="text-slate-600 font-medium">Uploading &amp; normalising…</p>
                </>
              ) : (
                <>
                  <div className="w-16 h-16 rounded-2xl bg-indigo-50 flex items-center justify-center group-hover:bg-indigo-100 transition-colors">
                    <Upload className="w-8 h-8 text-[#4F46E5]" />
                  </div>
                  <div className="text-center">
                    <p className="font-semibold text-slate-700">Drop your design file here</p>
                    <p className="text-sm text-slate-400 mt-1">or click to browse — SVG, PDF, AI, EPS accepted</p>
                  </div>
                </>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".svg,.pdf,.ai,.eps"
              className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) handleFileSelect(f); }}
            />

            {/* What you can do */}
            <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                { icon: <FileImage className="w-5 h-5 text-indigo-500" />, title: 'Any Design Format', desc: 'SVG, PDF, Illustrator AI, or EPS — all converted automatically.' },
                { icon: <Barcode   className="w-5 h-5 text-amber-500"  />, title: 'EAN-13 Barcodes',   desc: 'True vector barcodes injected with auto check-digit validation.' },
                { icon: <Package   className="w-5 h-5 text-emerald-500"/>, title: 'Bulk PDF Export',   desc: 'Download one PDF per label or a single merged print-ready file.' },
              ].map(c => (
                <div key={c.title} className="flex items-start gap-3 bg-slate-50 rounded-xl p-4">
                  <div className="mt-0.5">{c.icon}</div>
                  <div>
                    <p className="font-medium text-slate-800 text-sm">{c.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{c.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── STEP 2: Preview ─────────────────────────────────────────────── */}
        {step === 'preview' && (
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-8">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h2 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
                  <FileText className="w-5 h-5 text-[#4F46E5]" />
                  Design Preview
                </h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  File: <span className="font-mono text-slate-700">{fileName}</span>
                  &nbsp;•&nbsp;Template ID: <span className="font-mono text-slate-700">{templateId}</span>
                </p>
              </div>
              <button
                onClick={() => { setStep('upload'); setSvgPreview(null); setTemplateId(null); }}
                className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-red-500 transition-colors"
              >
                <RefreshCw className="w-4 h-4" /> Replace
              </button>
            </div>

            {svgPreview ? (
              <div className="border border-slate-100 rounded-xl bg-slate-50 p-4 overflow-auto max-h-[480px] flex items-center justify-center">
                <div
                  className="max-w-full"
                  dangerouslySetInnerHTML={{ __html: svgPreview }}
                />
              </div>
            ) : (
              <div className="border border-slate-100 rounded-xl bg-slate-50 p-12 flex flex-col items-center gap-3 text-slate-400">
                <Eye className="w-10 h-10" />
                <p className="text-sm">SVG preview not available — the VDP backend may be offline.</p>
                <p className="text-xs">You can still proceed to map fields and generate labels.</p>
              </div>
            )}

            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setStep('map-fields')}
                className="px-6 py-2.5 bg-[#4F46E5] text-white rounded-xl font-semibold text-sm hover:bg-[#4338CA] transition-colors flex items-center gap-2"
              >
                Continue to Field Mapping <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 3: Map Fields ──────────────────────────────────────────── */}
        {step === 'map-fields' && (
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-8">
            <h2 className="text-lg font-semibold text-slate-800 mb-1">Map Label Fields</h2>
            <p className="text-sm text-slate-500 mb-6">
              Tell us what each element in your design represents. Field IDs must match the
              element <code className="bg-slate-100 px-1 rounded font-mono">id</code> attributes in your SVG.
            </p>

            <div className="space-y-3">
              {fields.map((f, i) => (
                <div key={f.id} className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl">
                  <div className="w-36 shrink-0">
                    <label className="text-xs text-slate-500 block mb-1">Element ID</label>
                    <input
                      value={f.id}
                      onChange={e => setFields(prev => prev.map((x, j) => j === i ? { ...x, id: e.target.value } : x))}
                      className="w-full font-mono text-sm bg-white border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-300"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="text-xs text-slate-500 block mb-1">Label / Description</label>
                    <input
                      value={f.label}
                      onChange={e => setFields(prev => prev.map((x, j) => j === i ? { ...x, label: e.target.value } : x))}
                      className="w-full text-sm bg-white border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-300"
                    />
                  </div>
                  <div className="w-48 shrink-0">
                    <label className="text-xs text-slate-500 block mb-1">Field Type</label>
                    <select
                      value={f.fieldType}
                      onChange={e => setFields(prev => prev.map((x, j) => j === i ? { ...x, fieldType: e.target.value as TemplateField['fieldType'] } : x))}
                      className="w-full text-sm bg-white border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-300"
                    >
                      {FIELD_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <span className={`text-xs px-2 py-1 rounded-full font-medium shrink-0 ${FIELD_COLOR[f.fieldType]}`}>
                    {f.fieldType === 'EAN-13 Barcode Slot' ? 'Barcode' : f.fieldType.split(' ')[0]}
                  </span>
                  <button
                    onClick={() => setFields(prev => prev.filter((_, j) => j !== i))}
                    className="text-slate-300 hover:text-red-400 transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <button
              onClick={() => setFields(prev => [...prev, { id: `field_${prev.length + 1}`, fieldType: 'Dynamic Text', label: 'New Field' }])}
              className="mt-3 flex items-center gap-1.5 text-sm text-[#4F46E5] hover:text-[#4338CA] transition-colors"
            >
              <PlusCircle className="w-4 h-4" /> Add Field
            </button>

            <div className="mt-6 flex items-center justify-between">
              <button onClick={() => setStep('preview')} className="text-sm text-slate-500 hover:text-slate-800 flex items-center gap-1.5 transition-colors">
                <ArrowLeft className="w-4 h-4" /> Back
              </button>
              <button
                onClick={() => setStep('batch-data')}
                className="px-6 py-2.5 bg-[#4F46E5] text-white rounded-xl font-semibold text-sm hover:bg-[#4338CA] transition-colors flex items-center gap-2"
              >
                Continue to Data Entry <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 4: Batch Data ──────────────────────────────────────────── */}
        {step === 'batch-data' && (
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-8">
            <h2 className="text-lg font-semibold text-slate-800 mb-1">Enter Order Data</h2>
            <p className="text-sm text-slate-500 mb-6">
              Upload a CSV / Excel file with one row per label, or enter data manually below.
            </p>

            {/* Toggle */}
            <div className="flex gap-3 mb-6">
              <button
                onClick={() => setUseManual(false)}
                className={`px-4 py-2 rounded-xl text-sm font-semibold border transition-all ${!useManual ? 'bg-[#4F46E5] text-white border-[#4F46E5]' : 'bg-white text-slate-600 border-slate-200 hover:border-[#4F46E5]'}`}
              >
                Upload CSV / Excel
              </button>
              <button
                onClick={() => setUseManual(true)}
                className={`px-4 py-2 rounded-xl text-sm font-semibold border transition-all ${useManual ? 'bg-[#4F46E5] text-white border-[#4F46E5]' : 'bg-white text-slate-600 border-slate-200 hover:border-[#4F46E5]'}`}
              >
                Enter Manually
              </button>
            </div>

            {!useManual ? (
              /* CSV upload */
              <div
                onClick={() => csvInputRef.current?.click()}
                onDragOver={e => e.preventDefault()}
                onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) setCsvFile(f); }}
                className="border-2 border-dashed border-slate-200 rounded-2xl p-10 flex flex-col items-center gap-3 cursor-pointer hover:border-[#4F46E5] hover:bg-indigo-50/30 transition-all"
              >
                {csvFile ? (
                  <>
                    <CheckCircle className="w-10 h-10 text-emerald-500" />
                    <p className="font-medium text-slate-700">{csvFile.name}</p>
                    <p className="text-xs text-slate-400">{(csvFile.size / 1024).toFixed(1)} KB — click to replace</p>
                  </>
                ) : (
                  <>
                    <Upload className="w-10 h-10 text-slate-300" />
                    <p className="font-medium text-slate-600">Drop CSV or Excel here</p>
                    <p className="text-xs text-slate-400">Columns: brand, style_no, size_code, ean_code, color, fabric</p>
                  </>
                )}
              </div>
            ) : (
              /* Manual entry table */
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100">
                      {['Brand', 'Style No', 'Size', 'EAN-13 Code', 'Colour', 'Fabric'].map(h => (
                        <th key={h} className="text-left text-xs font-semibold text-slate-500 pb-2 pr-3">{h}</th>
                      ))}
                      <th />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {rows.map(row => (
                      <tr key={row.id}>
                        {(['brand', 'style_no', 'size_code', 'ean_code', 'color', 'fabric'] as (keyof ManualRow)[]).filter(k => k !== 'id').map(key => (
                          <td key={key} className="py-2 pr-3">
                            <input
                              value={row[key]}
                              onChange={e => updateRow(row.id, key, e.target.value)}
                              placeholder={key === 'ean_code' ? '8901234567890' : ''}
                              className="w-full font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-300"
                            />
                          </td>
                        ))}
                        <td className="py-2">
                          <button onClick={() => removeRow(row.id)} className="text-slate-300 hover:text-red-400 transition-colors">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button onClick={addRow} className="mt-3 flex items-center gap-1.5 text-sm text-[#4F46E5] hover:text-[#4338CA] transition-colors">
                  <PlusCircle className="w-4 h-4" /> Add Row
                </button>
              </div>
            )}

            <input ref={csvInputRef} type="file" accept=".csv,.xlsx,.xls" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) setCsvFile(f); }} />

            <div className="mt-6 flex items-center justify-between">
              <button onClick={() => setStep('map-fields')} className="text-sm text-slate-500 hover:text-slate-800 flex items-center gap-1.5 transition-colors">
                <ArrowLeft className="w-4 h-4" /> Back
              </button>
              <button
                onClick={handleGenerate}
                disabled={!useManual && !csvFile}
                className="px-6 py-2.5 bg-[#4F46E5] text-white rounded-xl font-semibold text-sm hover:bg-[#4338CA] disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
              >
                Generate Labels <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 5: Generate ────────────────────────────────────────────── */}
        {step === 'generate' && (
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-8 flex flex-col items-center gap-6 py-16">
            <Loader2 className="w-14 h-14 text-[#4F46E5] animate-spin" />
            <div className="text-center">
              <h2 className="text-lg font-semibold text-slate-800">Generating Your Labels…</h2>
              <p className="text-sm text-slate-500 mt-1">
                Injecting data, generating EAN-13 barcodes and exporting PDFs.
                This usually takes 10–30 seconds.
              </p>
            </div>
            <div className="flex gap-6 text-sm text-slate-500">
              <span className="flex items-center gap-1.5"><Barcode className="w-4 h-4 text-amber-500" /> Vector barcodes</span>
              <span className="flex items-center gap-1.5"><Layers className="w-4 h-4 text-indigo-500" /> Size injection</span>
              <span className="flex items-center gap-1.5"><FileText className="w-4 h-4 text-emerald-500" /> PDF export</span>
            </div>
          </div>
        )}

        {/* ── STEP 6: Download ────────────────────────────────────────────── */}
        {step === 'download' && (
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-8">
            <div className="flex flex-col items-center gap-5 py-8">
              <div className="w-16 h-16 bg-emerald-50 rounded-2xl flex items-center justify-center">
                <CheckCircle className="w-9 h-9 text-emerald-500" />
              </div>
              <div className="text-center">
                <h2 className="text-xl font-bold text-slate-900">Labels Ready!</h2>
                <p className="text-sm text-slate-500 mt-1">
                  Your print-ready PDF labels with injected data and EAN-13 barcodes are ready to download.
                </p>
              </div>

              {downloadUrl && (
                <a
                  href={downloadUrl}
                  download
                  className="flex items-center gap-2 px-8 py-3 bg-[#4F46E5] text-white rounded-xl font-semibold hover:bg-[#4338CA] transition-colors shadow-md shadow-indigo-200"
                >
                  <Download className="w-5 h-5" /> Download ZIP (All PDFs)
                </a>
              )}

              <div className="flex gap-3 mt-2">
                <button
                  onClick={() => { setStep('upload'); setTemplateId(null); setSvgPreview(null); setJobId(null); setDownloadUrl(null); setFileName(''); }}
                  className="px-5 py-2 border border-slate-200 rounded-xl text-sm font-semibold text-slate-600 hover:border-[#4F46E5] hover:text-[#4F46E5] transition-colors"
                >
                  Start New Job
                </button>
                <button
                  onClick={() => setStep('batch-data')}
                  className="px-5 py-2 border border-slate-200 rounded-xl text-sm font-semibold text-slate-600 hover:border-[#4F46E5] hover:text-[#4F46E5] transition-colors"
                >
                  Change Data &amp; Regenerate
                </button>
              </div>
            </div>

            {/* Summary card */}
            <div className="mt-4 bg-slate-50 rounded-xl p-4 text-sm text-slate-600">
              <p className="font-medium text-slate-800 mb-2">Job Summary</p>
              <p>Template: <span className="font-mono">{fileName}</span></p>
              <p>Job ID: <span className="font-mono">{jobId}</span></p>
              <p className="mt-1 text-xs text-slate-400">
                All generated files are stored temporarily. Download before closing this page.
              </p>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
