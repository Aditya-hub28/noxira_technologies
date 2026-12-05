import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { Search, Send, Layers } from 'lucide-react';

/**
 * Offer Mail Distribution - real delivery monitor per student.
 * Rows come from the offer-mail monitor endpoint (approved applications in
 * the batch joined with their OfferDeliveryJob: state, attempts, last error).
 * Bulk "Approve & queue" only ever picks students never sent/queued; the
 * server enforces that atomically, so nobody is ever mailed twice. Per-row
 * Resend exists only for FAILED mail (explicit action).
 */
const ST = {
  PROVIDER_ACCEPTED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  SIMULATED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
  DELIVERY_UNKNOWN: 'bg-amber-50 text-amber-700 border-amber-200',
  QUEUED: 'bg-blue-50 text-blue-700 border-blue-200',
  PROCESSING: 'bg-blue-50 text-blue-700 border-blue-200',
  BLOCKED_TEMPLATE: 'bg-slate-100 text-slate-600 border-slate-200',
};

export default function OfferMailDistributionPage({ batchId = '' }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');

  const load = async () => {
    setLoading(true); setError('');
    try {
      const res = await api.adminListOfferMail(batchId);
      setRows(res.rows || []);
    } catch (e) { setError(e.message || 'Failed to load'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [batchId]);

  const q = search.trim().toLowerCase();
  const visible = rows.filter((r) => !q || r.fullName.toLowerCase().includes(q) || r.email.toLowerCase().includes(q) || r.applicationId.toLowerCase().includes(q));
  // Eligible for bulk: letter generated and mail never sent (NONE) or generated-but-not-yet-sent (QUEUED).
  const eligible = rows.filter((r) => r.offerState === 'GENERATED' && ['NONE', 'QUEUED'].includes(r.offerDeliveryState || 'NONE'));

  const bulkQueue = async () => {
    if (!eligible.length) return;
    if (!window.confirm(`Send offer mails to ${eligible.length} student(s) in this batch whose mail has not gone out yet? Students already sent are skipped automatically.`)) return;
    setBusy('bulk'); setNote(''); setError('');
    try {
      const res = await api.adminBulkOfferQueue(batchId);
      setNote(`Queued ${res.queued} offer mail(s). ${res.skipped || 0} skipped (already sent or queued).`);
      await load();
    } catch (e) { setError(e.message || 'Bulk queue failed'); }
    finally { setBusy(''); }
  };

  const resend = async (r) => {
    if (!window.confirm(`Resend the offer email to ${r.email}?`)) return;
    setBusy(r.applicationId); setNote(''); setError('');
    try {
      await api.adminRetryOffer(r.applicationId);
      setNote(`Resend requested for ${r.applicationId}.`);
      await load();
    } catch (e) { setError(e.message || 'Resend failed'); }
    finally { setBusy(''); }
  };

  const fmt = (d) => d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '';

  return (
    <div>
      {eligible.length > 0 && (
        <button
          onClick={bulkQueue}
          disabled={busy === 'bulk'}
          className="mb-4 w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 text-white text-sm font-bold hover:bg-amber-600 disabled:opacity-50"
        >
          <Layers className="w-4 h-4" />
          {busy === 'bulk' ? 'Sending...' : `Approve & send offer mails for ${eligible.length} eligible student(s)`}
        </button>
      )}
      <form onSubmit={(e) => e.preventDefault()} className="relative mb-4">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, student ID..."
          className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/10" />
      </form>
      {error && <div className="text-xs text-rose-600 font-semibold mb-3">{error}</div>}
      {note && <div className="text-xs text-emerald-700 font-semibold mb-3">{note}</div>}
      {loading && <div className="text-xs text-slate-400">Loading...</div>}
      {!loading && visible.length === 0 && <div className="text-xs text-slate-500">No approved applications in this batch.</div>}
      <div className="space-y-2.5">
        {visible.map((r) => {
          const s = r.offerDeliveryState || 'NONE';
          const canResend = r.offerState === 'GENERATED' && s === 'FAILED';
          return (
            <div key={r.applicationId} className="bg-white border border-slate-200 rounded-xl p-3.5 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <div className="font-bold text-sm text-slate-900">{r.fullName}</div>
                <div className="text-[11px] text-slate-500">{r.applicationId} · {r.email}</div>
                <div className="flex gap-1.5 mt-1.5 flex-wrap">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${ST[s] || 'bg-slate-50 text-slate-700 border-slate-200'}`}>Mail: {s}</span>
                  {r.offerState !== 'GENERATED' && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-amber-50 text-amber-700 border-amber-200">Letter not generated</span>
                  )}
                </div>
                {r.job && (
                  <div className="text-[10px] text-slate-400 mt-1">
                    Attempts {r.job.attempts}/{r.job.maxAttempts}
                    {r.job.lastAttemptAt ? ` · last ${fmt(r.job.lastAttemptAt)}` : ''}
                    {r.job.lastError ? ` · ${r.job.lastError}` : ''}
                  </div>
                )}
              </div>
              <button onClick={() => resend(r)} disabled={!canResend || busy === r.applicationId}
                title={s === 'FAILED' ? 'Resend the failed offer email' : 'Resend is only available for failed mail'}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white disabled:opacity-30 disabled:cursor-not-allowed shrink-0">
                <Send className="w-3 h-3" /> {busy === r.applicationId ? 'Sending...' : 'Resend'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
