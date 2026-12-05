import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';
import { Search, Copy, AlertTriangle, X, ExternalLink } from 'lucide-react';

/**
 * Payments - batch-scoped manual payment verification (Module 7 data).
 *
 * Rows come from Form 2 submissions (GET /api/v1/intake/submissions). The UTR
 * is an untrusted student-provided claim; verifying means the admin checked
 * the bank/UPI app themselves. Duplicate-UTR handling mirrors the backend
 * model: Submission.utrSharedFlag marks a UTR claimed by more than one
 * applicant, and a partial unique index lets one UTR be VERIFIED only once.
 * Here the earliest form submit is marked ORIGINAL; later submissions of the
 * same UTR cannot be verified from this screen (never auto-NOT_FOUND, so an
 * enquiring student can be told they used a copied UTR).
 */
export default function PaymentsPage({ batchId = '' }) {
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [dupView, setDupView] = useState(null); // transactionId string
  const [verifying, setVerifying] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = batchId ? `?batchId=${encodeURIComponent(batchId)}` : '';
      const data = await api.getSubmissions(qs);
      setSubmissions(data.submissions || []);
    } catch (e) {
      setError(e.message || 'Failed to load submissions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [batchId]);

  const submitTime = (s) => new Date(s.formSubmittedAt || s.createdAt);

  // Duplicate groups by UTR, earliest submit first
  const groups = useMemo(() => {
    const m = {};
    submissions.forEach((s) => {
      if (!s.transactionId) return;
      (m[s.transactionId] = m[s.transactionId] || []).push(s);
    });
    Object.values(m).forEach((g) => g.sort((a, b) => submitTime(a) - submitTime(b)));
    return m;
  }, [submissions]);

  const isOriginal = (s) => {
    const g = groups[s.transactionId] || [];
    return g.length > 1 && g[0]._id === s._id;
  };
  const isLateShare = (s) => {
    const g = groups[s.transactionId] || [];
    return g.length > 1 && g[0]._id !== s._id;
  };

  const q = search.trim().toLowerCase();
  const rows = submissions.filter((s) => !q ||
    (s.name || '').toLowerCase().includes(q) ||
    (s.email || '').toLowerCase().includes(q) ||
    (s.submissionId || '').toLowerCase().includes(q) ||
    (s.transactionId || '').toLowerCase().includes(q));

  const handleVerify = async (s) => {
    if (isLateShare(s) || s.matchState !== 'MATCHED') return;
    setVerifying(s._id);
    try {
      await api.markSubmissionPayment(s.submissionId, { state: 'VERIFIED' });
      await load();
    } catch (e) {
      setError(e.message || 'Failed to mark payment');
    } finally {
      setVerifying('');
    }
  };

  const stateChip = (s) => {
    if (s.paymentState === 'VERIFIED') return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">VERIFIED</span>;
    if (s.paymentState === 'NOT_FOUND') return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">NOT FOUND</span>;
    return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">UNVERIFIED</span>;
  };

  const fmtDT = (d) => d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

  const dupGroup = dupView ? (groups[dupView] || []) : [];

  return (
    <div>
      <form onSubmit={(e) => e.preventDefault()} className="relative mb-4">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, student ID, UTR..."
          className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/10"
        />
      </form>

      {error && <div className="text-xs text-rose-600 font-semibold mb-3">{error}</div>}
      {loading && <div className="text-xs text-slate-400">Loading submissions...</div>}

      {!loading && rows.length === 0 && (
        <div className="text-xs text-slate-500">No Form 2 submissions in this batch yet.</div>
      )}

      <div className="space-y-2.5">
        {rows.map((s) => {
          const late = isLateShare(s);
          const orig = isOriginal(s);
          const canVerify = s.paymentState !== 'VERIFIED' && s.matchState === 'MATCHED' && !late;
          return (
            <div key={s._id} className="bg-white border border-slate-200 rounded-xl p-3.5 flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-sm text-slate-900">{s.name || s.email}</span>
                  {stateChip(s)}
                  {s.matchState !== 'MATCHED' && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">UNMATCHED</span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {s.submissionId} · {s.email}{s.applicationId ? ` · ${s.applicationId.applicationId}` : ''}
                </div>
                <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                  <span className="font-mono text-[11px] text-slate-800">UTR {s.transactionId}</span>
                  <button
                    onClick={() => { navigator.clipboard && navigator.clipboard.writeText(s.transactionId); }}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-slate-200 text-[9px] font-extrabold text-slate-500 hover:text-slate-900"
                    title="Copy UTR"
                  >
                    <Copy className="w-2.5 h-2.5" /> COPY
                  </button>
                  {(orig || late) && (
                    <button
                      onClick={() => setDupView(s.transactionId)}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-rose-200 bg-rose-50 text-[9px] font-extrabold text-rose-700"
                    >
                      <AlertTriangle className="w-2.5 h-2.5" /> DUPLICATE UTR
                    </button>
                  )}
                  {orig && (
                    <span className="px-1.5 py-0.5 rounded-md border border-emerald-200 bg-emerald-50 text-[9px] font-extrabold text-emerald-700">ORIGINAL</span>
                  )}
                </div>
                {s.paymentScreenshot && (
                  <a href={s.paymentScreenshot.split(',')[0].trim()} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-[10px] font-bold text-blue-600 hover:underline mt-1">
                    Payment screenshot (untrusted) <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                )}
              </div>
              {s.paymentState !== 'VERIFIED' && (
                late ? (
                  <button
                    disabled
                    title="Duplicate UTR - the earliest submission of this UTR is the only one that can be verified"
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white opacity-30 cursor-not-allowed shrink-0"
                  >
                    Verify
                  </button>
                ) : (
                  <button
                    onClick={() => handleVerify(s)}
                    disabled={!canVerify || verifying === s._id}
                    title={s.matchState !== 'MATCHED' ? 'Identity crosscheck unresolved - resolve in Form 2 Import first' : 'Mark payment VERIFIED after checking the bank'}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white hover:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
                  >
                    {verifying === s._id ? 'Verifying...' : 'Verify'}
                  </button>
                )
              )}
            </div>
          );
        })}
      </div>

      {/* Duplicate UTR detail modal */}
      {dupView && (
        <div className="fixed inset-0 bg-slate-950/50 z-50 flex items-end sm:items-center justify-center" onClick={() => setDupView(null)}>
          <div className="bg-white w-full max-w-md rounded-t-2xl sm:rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <h3 className="font-extrabold text-sm text-slate-900">Duplicate UTR {dupView}</h3>
              <button onClick={() => setDupView(null)} className="text-slate-400 hover:text-slate-900"><X className="w-4 h-4" /></button>
            </div>
            <p className="text-[11px] text-slate-500 mt-1.5">
              {dupGroup.length} students submitted the same UTR. The earliest form submit is the Original;
              later submissions cannot be payment-verified. Only the Original can be verified, after checking the bank manually.
            </p>
            <div className="mt-3 space-y-2">
              {dupGroup.map((s, i) => (
                <div key={s._id} className={`border rounded-xl p-3 ${i === 0 ? 'border-emerald-200 bg-emerald-50/40' : 'border-rose-200 bg-rose-50/40'}`}>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs text-slate-900">{s.name || s.email}</span>
                    {i === 0
                      ? <span className="px-1.5 py-0.5 rounded-md border border-emerald-200 bg-emerald-50 text-[9px] font-extrabold text-emerald-700">ORIGINAL</span>
                      : <span className="px-1.5 py-0.5 rounded-md border border-rose-200 bg-rose-50 text-[9px] font-extrabold text-rose-700">COPIED · VERIFY DISABLED</span>}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">{s.submissionId} · {s.email}</div>
                  <div className="text-[10px] text-slate-500">Form submitted {fmtDT(submitTime(s))}</div>
                </div>
              ))}
            </div>
            <button
              onClick={() => setDupView(null)}
              className="mt-4 w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
