import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { Search, Send } from 'lucide-react';

/**
 * Offer Mail Distribution - offer email status per approved application.
 * Backend has no bulk offer-mail queue, so resend is per row via the existing
 * retry-offer endpoint.
 */
const ST = {
  PROVIDER_ACCEPTED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  SIMULATED: 'bg-slate-100 text-slate-600 border-slate-200',
  FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
  DELIVERY_UNKNOWN: 'bg-amber-50 text-amber-700 border-amber-200',
  QUEUED: 'bg-blue-50 text-blue-700 border-blue-200',
  PROCESSING: 'bg-blue-50 text-blue-700 border-blue-200',
};

export default function OfferMailDistributionPage({ batchId = '' }) {
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');

  const load = async () => {
    setLoading(true); setError('');
    try {
      const p = new URLSearchParams({ status: 'APPROVED', limit: '200', page: '1' });
      if (batchId) p.set('batchId', batchId);
      if (search.trim()) p.set('search', search.trim());
      const res = await api.adminGetApplications(p.toString());
      setApps(res.applications || []);
    } catch (e) { setError(e.message || 'Failed to load'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [batchId]);

  const resend = async (a) => {
    if (!window.confirm(`Resend the offer email to ${a.participantId?.email}?`)) return;
    setBusy(a.applicationId); setNote(''); setError('');
    try {
      await api.adminRetryOffer(a.applicationId);
      setNote(`Resend requested for ${a.applicationId}.`);
      await load();
    } catch (e) { setError(e.message || 'Resend failed'); }
    finally { setBusy(''); }
  };

  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); load(); }} className="relative mb-4">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, student ID..."
          className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/10" />
      </form>
      {error && <div className="text-xs text-rose-600 font-semibold mb-3">{error}</div>}
      {note && <div className="text-xs text-emerald-700 font-semibold mb-3">{note}</div>}
      {loading && <div className="text-xs text-slate-400">Loading...</div>}
      {!loading && apps.length === 0 && <div className="text-xs text-slate-500">No approved applications in this batch.</div>}
      <div className="space-y-2.5">
        {apps.map((a) => {
          const s = a.offerEmailStatus || 'NONE';
          const canResend = a.offerStatus === 'GENERATED' && s !== 'QUEUED' && s !== 'PROCESSING';
          return (
            <div key={a._id} className="bg-white border border-slate-200 rounded-xl p-3.5 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <div className="font-bold text-sm text-slate-900">{a.participantId?.fullName || 'Applicant'}</div>
                <div className="text-[11px] text-slate-500">{a.applicationId} · {a.participantId?.email}</div>
                <div className="flex gap-1.5 mt-1.5 flex-wrap">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${ST[s] || 'bg-slate-50 text-slate-700 border-slate-200'}`}>Mail: {s}</span>
                  {a.offerStatus !== 'GENERATED' && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-amber-50 text-amber-700 border-amber-200">Letter not generated</span>
                  )}
                </div>
              </div>
              <button onClick={() => resend(a)} disabled={!canResend || busy === a.applicationId}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white disabled:opacity-30 disabled:cursor-not-allowed shrink-0">
                <Send className="w-3 h-3" /> {busy === a.applicationId ? 'Sending...' : 'Resend'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
