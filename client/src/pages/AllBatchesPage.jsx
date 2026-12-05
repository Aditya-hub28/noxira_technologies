import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { ChevronRight } from 'lucide-react';

/**
 * All Batches - one card per batch with live pipeline counts.
 * Cards deep-link into the per-batch sections (each opens batch-first,
 * pre-scoped to the picked batch). Read-only: batches are created by the
 * intake/application flow, not here.
 */
export default function AllBatchesPage({ onOpenSection }) {
  const [batches, setBatches] = useState(null);
  const [error, setError] = useState('');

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
      <h1 className="text-xl font-extrabold tracking-tight text-slate-900">All Batches</h1>
      <p className="text-xs text-slate-500 mt-1 mb-5">Every batch moves together: offers, payments, reviews, certificates.</p>
      {error && <div className="text-xs text-rose-600 font-semibold mb-3">{error}</div>}
      {!batches && !error && <div className="text-xs text-slate-400">Loading batches...</div>}
      {batches && batches.length === 0 && (
        <div className="text-xs text-slate-500">No batches yet. Batches appear once applications or participants exist.</div>
      )}
      <div className="space-y-4">
        {(batches || []).map((b) => (
          <div key={b.batchId} className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="font-extrabold text-sm text-slate-900">{b.batchId}</div>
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
    </div>
  );
}
