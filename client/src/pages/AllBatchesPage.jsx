import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { ChevronRight, Plus, X } from 'lucide-react';

/**
 * All Batches - one card per batch with live pipeline counts.
 * Cards deep-link into the per-batch sections (each opens batch-first,
 * pre-scoped to the picked batch). Read-only: batches are created by the
 * intake/application flow, not here.
 */
export default function AllBatchesPage({ onOpenSection }) {
  const [batches, setBatches] = useState(null);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [newId, setNewId] = useState('');
  const [newStart, setNewStart] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  const endPreview = (() => {
    const d = new Date(newStart);
    if (!newStart || Number.isNaN(d.getTime())) return '';
    const e = new Date(d);
    e.setMonth(e.getMonth() + 1);
    return e.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  })();

  const createBatch = async () => {
    setCreating(true); setCreateError('');
    try {
      await api.adminCreateBatch({ batchId: newId, startDate: newStart });
      setShowCreate(false); setNewId(''); setNewStart('');
      api.getAdminBatches().then((d) => setBatches(d.batches || [])).catch(() => {});
    } catch (e) {
      setCreateError(e.message || 'Could not create batch');
    } finally {
      setCreating(false);
    }
  };

  useEffect(() => {
    let alive = true;
    api.getAdminBatches()
      .then((d) => { if (alive) setBatches(d.batches || []); })
      .catch((e) => { if (alive) setError(e.message || 'Failed to load batches'); });
    return () => { alive = false; };
  }, []);

  const sections = [
    { id: 'applications', label: 'Applications & Selection', count: (b) => `${b.awaitingDecision} waiting for decision` },
    { id: 'offer-letters', label: 'Offer Letters', count: (b) => `${b.offersGenerated} generated` },
    { id: 'offer-mail', label: 'Offer Mail Distribution', count: (b) => `${b.approved} approved` },
    { id: 'payments', label: 'Payments', count: (b) => `${b.paymentsAwaitingVerification} awaiting verification` },
    { id: 'participants', label: 'Reviews', count: (b) => `${b.reviewsAwaiting} awaiting review` },
    { id: 'issuance', label: 'Batch Issuance', count: (b) => `${b.reviewsPassed} eligible` },
    { id: 'certificates', label: 'Certificates Registry', count: (b) => `${b.certificatesIssued} issued` },
    { id: 'distribution', label: 'Certificate & LOR Distribution', count: (b) => `${b.certificatesAwaitingEmail} waiting to be emailed` }
  ];

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">All Batches</h1>
          <p className="text-xs text-slate-500 mt-1 mb-5">Every batch moves together: offers, payments, reviews, certificates.</p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold shrink-0"
        >
          <Plus className="w-3.5 h-3.5" /> Create Batch
        </button>
      </div>
      {error && <div className="text-xs text-rose-600 font-semibold mb-3">{error}</div>}
      {!batches && !error && <div className="text-xs text-slate-400">Loading batches...</div>}
      {batches && batches.length === 0 && (
        <div className="text-xs text-slate-500">No batches yet. Batches appear once applications or participants exist.</div>
      )}
      <div className="space-y-4">
        {(batches || []).map((b) => (
          <div key={b.batchId} className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="font-extrabold text-sm text-slate-900">{b.batchId}</div>
            {b.startDate && (
              <div className="text-[10px] text-slate-400 mt-1">
                {new Date(b.startDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} - {new Date(b.endDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5 mt-2">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">{b.applications} applications</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700">{b.offersGenerated} offers</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700">{b.paymentsAwaitingVerification} payments to verify</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700">{b.certificatesIssued} certificates</span>
            </div>
            <div className="mt-3 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Open this batch in...</div>
            <div className="mt-1.5 divide-y divide-slate-100">
              {sections.map((s) => (
                <button
                  key={s.id}
                  onClick={() => onOpenSection(s.id, b.batchId)}
                  className="w-full flex items-center gap-2 py-2 text-left hover:bg-slate-50 -mx-2 px-2 rounded-lg transition"
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-bold text-slate-800">{s.label}</div>
                    <div className="text-[10px] text-slate-500">{s.count(b)}</div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {showCreate && (
        <div className="fixed inset-0 bg-slate-950/50 z-50 flex items-end sm:items-center justify-center" onClick={() => setShowCreate(false)}>
          <div className="bg-white w-full max-w-md rounded-t-2xl sm:rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <h3 className="font-extrabold text-sm text-slate-900">Create Batch</h3>
              <button onClick={() => setShowCreate(false)} className="text-slate-400 hover:text-slate-900"><X className="w-4 h-4" /></button>
            </div>
            <p className="text-[11px] text-slate-500 mt-1.5">
              Batches are created manually only. Students enter this batch when you import them into it (Form 1, Form 2 or CSV). End date is the same day next month.
            </p>
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mt-4 mb-1">Batch id</label>
            <input
              value={newId}
              onChange={(e) => setNewId(e.target.value.toUpperCase())}
              placeholder="e.g. BATCH-2026-Q4"
              className="w-full text-sm p-2.5 border border-slate-300 rounded-lg font-mono uppercase focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            />
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mt-3 mb-1">Start date</label>
            <input
              type="date"
              value={newStart}
              onChange={(e) => setNewStart(e.target.value)}
              className="w-full text-sm p-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            />
            {endPreview && <div className="text-[11px] text-slate-500 mt-1.5">Ends {endPreview}</div>}
            {createError && <div className="text-xs text-rose-600 font-semibold mt-2">{createError}</div>}
            <button
              onClick={createBatch}
              disabled={creating || !newId.trim() || !newStart}
              className="mt-4 w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-40"
            >
              {creating ? 'Creating...' : 'Create Batch'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
