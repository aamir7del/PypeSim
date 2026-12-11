import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  FileDown,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
} from 'lucide-react';
import { SimulationState } from '../types/fluid';

type ReportFormat = 'pdf' | 'docx' | 'xlsx';

interface ReportExportMenuProps {
  simState: SimulationState;
}

const FORMAT_OPTIONS: Array<{
  id: ReportFormat;
  label: string;
  ext: string;
  desc: string;
  icon: 'pdf' | 'docx' | 'xlsx';
}> = [
  {
    id: 'pdf',
    label: 'PDF Engineering Report',
    ext: '.pdf',
    desc: 'Formatted datasheet & axial pressure chart',
    icon: 'pdf',
  },
  {
    id: 'docx',
    label: 'Word Document',
    ext: '.docx',
    desc: 'Editable tables, fittings share & profile',
    icon: 'docx',
  },
  {
    id: 'xlsx',
    label: 'Excel Workbook',
    ext: '.xlsx',
    desc: '3-sheet KPIs, fittings % & axial data',
    icon: 'xlsx',
  },
];

function parseFilenameFromDisposition(header: string | null, fallbackExt: ReportFormat): string {
  if (header) {
    const match = /filename="([^"]+)"/i.exec(header);
    if (match && match[1]) return match[1];
  }
  const stamp = new Date().toISOString().slice(0, 10);
  return `pypesim-report-${stamp}.${fallbackExt}`;
}

export const ReportExportMenu: React.FC<ReportExportMenuProps> = ({ simState }) => {
  const [open, setOpen] = useState(false);
  const [reportTitle, setReportTitle] = useState('PypeSim Hydraulic Report');
  const [loadingFmt, setLoadingFmt] = useState<ReportFormat | null>(null);
  const [doneFmt, setDoneFmt] = useState<ReportFormat | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleExport = async (fmt: ReportFormat) => {
    if (loadingFmt) return;
    setLoadingFmt(fmt);
    setErrorMsg(null);
    setDoneFmt(null);

    try {
      const res = await fetch('/api/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: simState,
          format: fmt,
          title: reportTitle.trim() || 'PypeSim Hydraulic Report',
        }),
      });
      if (!res.ok) {
        let msg = 'Unable to generate report';
        try {
          const j = (await res.json()) as { error?: string };
          if (j.error) msg = j.error;
        } catch {
          // ignore parse error
        }
        throw new Error(msg);
      }

      const blob = await res.blob();
      const filename = parseFilenameFromDisposition(
        res.headers.get('Content-Disposition'),
        fmt
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDoneFmt(fmt);
      setTimeout(() => setDoneFmt(null), 2200);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setLoadingFmt(null);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Export simulation report as PDF, Word (.docx), or Excel (.xlsx)"
        className={`px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
          open
            ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-400 dark:border-sky-600 text-sky-800 dark:text-sky-300'
            : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
        }`}
      >
        {loadingFmt ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600 dark:text-sky-400" />
        ) : (
          <FileDown className="w-3.5 h-3.5" />
        )}
        <span>Export Report</span>
        <ChevronDown className="w-3 h-3 opacity-75" />
      </button>

      {open && (
        <div
          role="menu"
          className="fixed inset-x-3 top-28 sm:top-auto sm:inset-x-auto sm:absolute sm:right-0 sm:mt-1.5 sm:w-76 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl z-40 p-3 space-y-2.5"
        >
          <div className="space-y-1">
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Report Title
            </label>
            <input
              type="text"
              maxLength={120}
              value={reportTitle}
              onChange={(e) => setReportTitle(e.target.value)}
              placeholder="PypeSim Hydraulic Report"
              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
            />
          </div>

          <div className="space-y-1">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Download Format
            </div>
            <div className="space-y-1.5">
              {FORMAT_OPTIONS.map((opt) => {
                const isBusy = loadingFmt === opt.id;
                const isDone = doneFmt === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="menuitem"
                    disabled={loadingFmt !== null}
                    onClick={() => handleExport(opt.id)}
                    className="w-full text-left px-2.5 py-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 hover:bg-sky-50 dark:hover:bg-sky-950/50 hover:border-sky-300 dark:hover:border-sky-700 transition-colors flex items-center justify-between gap-2.5 disabled:opacity-60 cursor-pointer"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {opt.icon === 'pdf' && (
                        <Printer className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                      )}
                      {opt.icon === 'docx' && (
                        <FileText className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                      )}
                      {opt.icon === 'xlsx' && (
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          <span>{opt.label}</span>
                          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            {opt.ext}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {opt.desc}
                        </div>
                      </div>
                    </div>
                    {isBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600 dark:text-sky-400 shrink-0" />
                    ) : isDone ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {errorMsg && (
            <div className="px-2.5 py-1.5 rounded border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/60 text-[11px] text-red-800 dark:text-red-200">
              {errorMsg}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
