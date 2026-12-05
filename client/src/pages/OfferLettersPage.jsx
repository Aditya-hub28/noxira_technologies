import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { Search, RefreshCw } from 'lucide-react';

/**
 * Offer Letters - approved applications in a batch: letter generation state
 * and download-link expiry (OfferLetter.downloadTokenExpiresAt, 72h).
 * Generate/renew only. Nothing is mailed from this screen.
 */
export function expiryLabel(letter) {
  if (!letter || !letter.downloadTokenExpiresAt) return { text: 'No link', tone: 'slate' };
  if (letter.downloadTokenRevokedAt) return { text: 'Link revoked', tone: 'rose' };
  const ms = new Date(letter.downloadTokenExpiresAt).getTime() - Date.now();
  if (ms <= 0) return { text: 'Link expired', tone: 'rose' };
  const days = Math.floor(ms / 86400000);
  if (days >= 1) return { text: `Expires in ${days} day${days > 1 ? 's' : ''}`, tone: 'emerald' };
  return { text: 'Expires today', tone: 'amber' };
}

const TONES = {
  slate: 'bg-slate-100 text-slate-600 border-slate-200',
  rose: 'bg-rose-50 text-rose-700 border-rose-200',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
};

export default function OfferLettersPage({ batchId = '' }) {
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams({ status: 'APPROVED', limit: '200', page: '1' });
      if (batchId) p.set('batchId', batchId);
      if (search.trim()) p.set('search', search.trim());
      const res = await api.adminGetApplications(p.toString());
      setApps(res.applications || []);
    } catch (e) {
      setError(e.message || 'Failed to load');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, [batchId]);

  const renew = async (a) => {
    setBusy(a.applicationId); setNote(''); setError('');
    try {
      await api.adminRenewOfferLink(a.applicationId);
      setNote(`Link renewed for ${a.applicationId}.`);
      await load();
    } catch (e) {
      setError(e.message || 'Renew failed');
    } finally { setBusy(''); }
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
          const ex = expiryLabel(a.offerLetterId);
          return (
            <div key={a._id} className="bg-white border border-slate-200 rounded-xl p-3.5 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <div className="font-bold text-sm text-slate-900">{a.participantId?.fullName || 'Applicant'}</div>
                <div className="text-[11px] text-slate-500">{a.applicationId} · {a.participantId?.email}</div>
                <div className="flex gap-1.5 mt-1.5 flex-wrap">
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-slate-50 text-slate-700 border-slate-200">Letter: {a.offerStatus || 'NONE'}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${TONES[ex.tone]}`}>{ex.text}</span>
                </div>
              </div>
              <button onClick={() => renew(a)} disabled={busy === a.applicationId || a.offerStatus !== 'GENERATED'}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white disabled:opacity-30 disabled:cursor-not-allowed shrink-0">
                <RefreshCw className="w-3 h-3" /> {busy === a.applicationId ? 'Renewing...' : 'Renew'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
