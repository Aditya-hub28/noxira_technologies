import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { ChevronRight, ArrowLeft, Layers } from 'lucide-react';

/**
 * BatchGate - batch-cards-first wrapper for per-batch admin sections.
 *
 * Shows one card per batch (from GET /api/v1/admin/batches) before the
 * section's own screen; picking a card renders the section scoped to that
 * batch. `meta(batch)` renders the section-specific count line on each card.
 */
export default function BatchGate({ title, subtitle, meta, initialBatchId = '', children }) {
  const [batches, setBatches] = useState(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState(initialBatchId || null);

  useEffect(() => {
    let alive = true;
    api.getAdminBatches()
      .then((d) => { if (alive) setBatches(d.batches || []); })
      .catch((e) => { if (alive) setError(e.message || 'Failed to load batches'); });
    return () => { alive = false; };
  }, []);

  if (picked) {
    return (
      <div>
        <button
          onClick={() => setPicked(null)}
          className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-900 mb-3"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> {title}
        </button>
        <div className="mb-4">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold">
            <Layers className="w-3.5 h-3.5" /> {picked}
          </span>
        </div>
        {children(picked)}
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-xl font-extrabold tracking-tight text-slate-900">{title}</h1>
      <p className="text-xs text-slate-500 mt-1 mb-5">{subtitle}</p>
      {error && <div className="text-xs text-rose-600 font-semibold mb-3">{error}</div>}
      {!batches && !error && <div className="text-xs text-slate-400">Loading batches...</div>}
      {batches && batches.length === 0 && (
        <div className="text-xs text-slate-500">No batches yet. Batches appear once applications or participants exist.</div>
      )}
      <div className="space-y-3">
        {(batches || []).map((b) => (
          <button
            key={b.batchId}
            onClick={() => setPicked(b.batchId)}
            className="w-full text-left bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-400 hover:shadow-sm transition flex items-center gap-3"
          >
            <div className="flex-1 min-w-0">
              <div className="font-bold text-sm text-slate-900">{b.batchId}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{meta(b)}</div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        ))}
      </div>
    </div>
  );
}
