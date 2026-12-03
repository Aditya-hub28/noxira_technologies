import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import { UserPlus, Users, KeyRound, Trash2, Power, X, AlertCircle, CheckCircle2 } from 'lucide-react';

const ROLES = [
  { value: 'ISSUER', label: 'Issuer' },
  { value: 'VIEWER', label: 'Viewer' },
  { value: 'SUPER_ADMIN', label: 'Super Admin' }
];

const roleLabel = (r) => ROLES.find((x) => x.value === r)?.label || r;
const inputCls = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400';
const btnCls = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition disabled:opacity-50';

function Notice({ notice }) {
  if (!notice) return null;
  const ok = notice.type === 'ok';
  return (
    <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
      {ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />}
      <span>{notice.text}</span>
    </div>
  );
}

export default function AdminTeamPage({ currentAdmin, onSelfUpdated, onLogout }) {
  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);

  const [form, setForm] = useState({ name: '', email: '', role: 'ISSUER', password: '' });
  const [adding, setAdding] = useState(false);

  const [editing, setEditing] = useState(null); // admin being edited
  const [editForm, setEditForm] = useState({ password: '' });
  const [saving, setSaving] = useState(false);
  const [removeTarget, setRemoveTarget] = useState(null);

  const [own, setOwn] = useState({ currentPassword: '', newPassword: '' });
  const [ownBusy, setOwnBusy] = useState(false);
  const [ownNotice, setOwnNotice] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await api.adminListTeam();
      setAdmins(res.admins || []);
    } catch (err) {
      setNotice({ type: 'err', text: err.message || 'Could not load the team.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const addMember = async (e) => {
    e.preventDefault();
    setNotice(null);
    setAdding(true);
    try {
      const res = await api.adminCreateTeamMember(form);
      setNotice({ type: 'ok', text: `${res.admin.email} added as ${roleLabel(res.admin.role)}. Share the password with them yourself.` });
      setForm({ name: '', email: '', role: 'ISSUER', password: '' });
      await load();
    } catch (err) {
      setNotice({ type: 'err', text: err.message });
    } finally {
      setAdding(false);
    }
  };

  const startEdit = (a) => {
    setEditing(a);
    setEditForm({ password: '' });
    setNotice(null);
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      await api.adminUpdateTeamMember(editing.id, { password: editForm.password });
      setNotice({ type: 'ok', text: `Password changed for ${editing.email}. Their old sessions were signed out. Share the new password with them yourself.` });
      setEditing(null);
      await load();
    } catch (err) {
      setNotice({ type: 'err', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (a) => {
    setNotice(null);
    try {
      await api.adminUpdateTeamMember(a.id, { isActive: !a.isActive });
      setNotice({ type: 'ok', text: `${a.email} ${a.isActive ? 'deactivated. They are signed out and cannot log in.' : 'activated.'}` });
      await load();
    } catch (err) {
      setNotice({ type: 'err', text: err.message });
    }
  };

  const confirmRemove = async () => {
    const a = removeTarget;
    setRemoveTarget(null);
    setNotice(null);
    try {
      await api.adminRemoveTeamMember(a.id);
      setNotice({ type: 'ok', text: `${a.email} removed.` });
      await load();
    } catch (err) {
      setNotice({ type: 'err', text: err.message });
    }
  };

  const saveOwn = async (e) => {
    e.preventDefault();
    setOwnBusy(true);
    setOwnNotice(null);
    try {
      const res = await api.adminChangeOwnCredentials({ currentPassword: own.currentPassword, newPassword: own.newPassword });
      onSelfUpdated(res.admin ? { ...currentAdmin, ...res.admin } : currentAdmin);
      setOwn({ currentPassword: '', newPassword: '' });
      setOwnNotice({ type: 'ok', text: 'Password changed. Other devices were signed out.' });
      await load();
    } catch (err) {
      setOwnNotice({ type: 'err', text: err.message });
    } finally {
      setOwnBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-lg font-bold flex items-center gap-2"><Users className="w-5 h-5 text-amber-500" /> Team</h2>
        <p className="text-sm text-slate-600 mt-1">
          Only Super Admins can see this page. Issuers and Viewers cannot add people or change anything, including their own password. Email, name and role are fixed when an account is created.
        </p>
      </div>

      <Notice notice={notice} />

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h3 className="font-semibold text-sm flex items-center gap-2 mb-3"><UserPlus className="w-4 h-4" /> Add a team member</h3>
        <form onSubmit={addMember} className="grid gap-3 sm:grid-cols-2" autoComplete="off">
          <input className={inputCls} placeholder="Full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={100} />
          <input className={inputCls} type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required autoComplete="off" />
          <select className={inputCls} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
          <input className={inputCls} type="password" placeholder="Password (10+ chars, letter and number)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={10} autoComplete="new-password" />
          <div className="sm:col-span-2">
            <button type="submit" disabled={adding} className={`${btnCls} bg-amber-500 text-slate-950 hover:bg-amber-400`}>
              {adding ? 'Adding...' : 'Add member'}
            </button>
          </div>
        </form>
        <p className="text-xs text-slate-500 mt-3">Issuer and Viewer accounts can use the console but cannot open Team, Settings, Reviews or the Audit Trail.</p>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h3 className="font-semibold text-sm mb-3">Members ({admins.length})</h3>
        {loading ? <p className="text-sm text-slate-500">Loading...</p> : (
          <ul className="divide-y divide-slate-100">
            {admins.map((a) => {
              const isSelf = a.id === currentAdmin.id;
              return (
                <li key={a.id} className="py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="font-medium text-sm truncate">{a.name} {isSelf && <span className="text-xs text-slate-500">(you)</span>}</div>
                    <div className="text-xs text-slate-600 break-all">{a.email}</div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold">{roleLabel(a.role)}</span>
                      <span className={`rounded-full px-2 py-0.5 font-semibold ${a.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>{a.isActive ? 'Active' : 'Deactivated'}</span>
                      <span className="text-slate-500 py-0.5">{a.lastLoginAt ? `Last login ${new Date(a.lastLoginAt).toLocaleString()}` : 'Never logged in'}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {!isSelf && (
                      <>
                        <button onClick={() => startEdit(a)} className={`${btnCls} border border-slate-300 hover:bg-slate-50`}><KeyRound className="w-3.5 h-3.5" /> Password</button>
                        <button onClick={() => toggleActive(a)} className={`${btnCls} border border-slate-300 hover:bg-slate-50`}><Power className="w-3.5 h-3.5" /> {a.isActive ? 'Deactivate' : 'Activate'}</button>
                        <button onClick={() => setRemoveTarget(a)} className={`${btnCls} border border-rose-300 text-rose-700 hover:bg-rose-50`}><Trash2 className="w-3.5 h-3.5" /> Remove</button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h3 className="font-semibold text-sm flex items-center gap-2 mb-1"><KeyRound className="w-4 h-4" /> My password</h3>
        <p className="text-xs text-slate-500 mb-3">Signed in as {currentAdmin.email}. Change your password. You will stay signed in here.</p>
        <form onSubmit={saveOwn} className="grid gap-3 sm:grid-cols-2" autoComplete="off">
          <input className={`${inputCls} sm:col-span-2`} type="password" placeholder="Current password" value={own.currentPassword} onChange={(e) => setOwn({ ...own, currentPassword: e.target.value })} required autoComplete="current-password" />
          <input className={`${inputCls} sm:col-span-2`} type="password" placeholder="New password (10+ chars, letter and number)" value={own.newPassword} onChange={(e) => setOwn({ ...own, newPassword: e.target.value })} autoComplete="new-password" />
          <div className="sm:col-span-2 space-y-2">
            <Notice notice={ownNotice} />
            <button type="submit" disabled={ownBusy || !own.currentPassword || !own.newPassword} className={`${btnCls} bg-slate-900 text-white hover:bg-slate-700`}>
              {ownBusy ? 'Saving...' : 'Update my account'}
            </button>
          </div>
        </form>
      </section>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-3" role="dialog" aria-modal="true">
          <form onSubmit={saveEdit} className="w-full max-w-md rounded-xl bg-white p-5 space-y-3" autoComplete="off">
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-sm">Set new password for {editing.email}</h4>
              <button type="button" onClick={() => setEditing(null)} aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <input className={inputCls} type="password" value={editForm.password} onChange={(e) => setEditForm({ password: e.target.value })} placeholder="New password (10+ chars, letter and number)" required minLength={10} autoComplete="new-password" />
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setEditing(null)} className={`${btnCls} border border-slate-300`}>Cancel</button>
              <button type="submit" disabled={saving} className={`${btnCls} bg-amber-500 text-slate-950`}>{saving ? 'Saving...' : 'Save'}</button>
            </div>
          </form>
        </div>
      )}

      {removeTarget && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-3" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-xl bg-white p-5 space-y-3">
            <h4 className="font-semibold text-sm">Remove {removeTarget.email}?</h4>
            <p className="text-sm text-slate-600">They lose access immediately and the account is deleted. Certificates and records they created stay. This cannot be undone. To keep the account, deactivate it instead.</p>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setRemoveTarget(null)} className={`${btnCls} border border-slate-300`}>Cancel</button>
              <button onClick={confirmRemove} className={`${btnCls} bg-rose-600 text-white`}>Remove</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
