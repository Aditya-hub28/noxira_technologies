import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import {
  BookOpen,
  Plus,
  Edit2,
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  AlertCircle,
  RotateCcw,
  X
} from 'lucide-react';

const BASE_CATEGORIES = [
  'Development',
  'Programming',
  'AI & Data Science',
  'Design',
  'Business',
  'Engineering'
];

// Shrink to a 960x640 (3:2) JPEG in the browser so the stored image stays small (about 100-200 KB).
function resizeToCardImage(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      reject(new Error('Choose a JPEG, PNG or WebP image.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const W = 960, H = 640;
      const canvas = document.createElement('canvas');
      canvas.width = W; canvas.height = H;
      const ctx = canvas.getContext('2d');
      const scale = Math.max(W / img.width, H / img.height);
      const w = img.width * scale, h = img.height * scale;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
      URL.revokeObjectURL(url);
      let q = 0.85, out = canvas.toDataURL('image/jpeg', q);
      while (out.length * 0.75 > 380 * 1024 && q > 0.4) { q -= 0.1; out = canvas.toDataURL('image/jpeg', q); }
      resolve(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image.')); };
    img.src = url;
  });
}

export default function AdminProgramsPage({ isSuperAdmin = false }) {
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState('');
  const [programs, setPrograms] = useState([]);
  const CATEGORIES = [...BASE_CATEGORIES, ...[...new Set(programs.map(p => p.category).filter(Boolean))].filter(c => !BASE_CATEGORIES.includes(c)).sort()];
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [otherCategory, setOtherCategory] = useState('');
  const OTHER = '__OTHER__';

  // Modals state
  const [editingProgram, setEditingProgram] = useState(null);
  const [isCreating, setIsCreating] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [newImage, setNewImage] = useState('');       // resized data URL chosen in this form
  const [existingImage, setExistingImage] = useState(''); // URL of the saved image when editing
  const [removeImage, setRemoveImage] = useState(false);

  const handleImageChosen = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setFormError('');
    try {
      setNewImage(await resizeToCardImage(file));
      setRemoveImage(false);
    } catch (err) {
      setFormError(err.message);
    }
  };

  // Form states
  const [formData, setFormData] = useState({
    code: '',
    title: '',
    category: 'Development',
    description: '',
    durationWeeks: '',
    feeInr: '',
    seats: '',
    isActive: true
  });

  const fetchPrograms = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.adminGetPrograms();
      setPrograms(data.programs || []);
    } catch (err) {
      setError(err.message || 'Failed to fetch programmes catalogue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPrograms();
  }, []);

  const handleImportAll = async () => {
    if (!window.confirm('Import all 31 programmes? Programmes that already exist are skipped and not changed.')) return;
    setImporting(true);
    setImportMessage('');
    try {
      const r = await api.adminImportCatalogue();
      setImportMessage(`Done. ${r.created} new programme${r.created === 1 ? '' : 's'} added, ${r.skipped} already existed (not changed).`);
      await fetchPrograms();
    } catch (err) {
      setImportMessage(`Import failed: ${err.message}`);
    } finally {
      setImporting(false);
    }
  };

  const openCreateModal = () => {
    setFormError('');
    setOtherCategory('');
    setNewImage(''); setExistingImage(''); setRemoveImage(false);
    setFormData({
      code: '',
      title: '',
      category: 'Development',
      description: '',
      durationWeeks: '',
      feeInr: '',
      seats: '',
      isActive: true
    });
    setIsCreating(true);
  };

  const openEditModal = (p) => {
    setFormError('');
    setOtherCategory('');
    setNewImage(''); setRemoveImage(false);
    setExistingImage(p.imageUpdatedAt ? `/api/v1/programs/${encodeURIComponent(p.code)}/image?v=${new Date(p.imageUpdatedAt).getTime()}` : '');
    setEditingProgram(p);
    setFormData({
      code: p.code,
      title: p.title || '',
      category: p.category || 'Development',
      description: p.description || '',
      durationWeeks: p.durationWeeks != null ? p.durationWeeks : '',
      feeInr: p.feeInr != null ? p.feeInr : '',
      seats: p.seats != null ? p.seats : '',
      isActive: p.isActive !== false
    });
  };

  const handleToggleActive = async (p) => {
    try {
      const updated = await api.adminUpdateProgram(p.code, { isActive: !p.isActive });
      setPrograms(prev => prev.map(item => item.code === p.code ? updated.program : item));
    } catch (err) {
      alert(`Failed to update status: ${err.message}`);
    }
  };

  const handleNormalizeProgram = async (p) => {
    try {
      const res = await api.adminUpdateProgram(p.code, { durationWeeks: 4, feeInr: 149 });
      setPrograms(prev => prev.map(item => item.code === p.code ? res.program : item));
    } catch (err) {
      alert(`Failed to normalize program: ${err.message}`);
    }
  };

  const handleSaveProgram = async (e) => {
    e.preventDefault();
    setFormError('');
    setFormSubmitting(true);

    if (formData.category === OTHER && otherCategory.trim().length < 2) {
      setFormError('Type a name for the new category (at least 2 characters).');
      setFormSubmitting(false);
      return;
    }

    try {
      const payload = {
        title: formData.title.trim(),
        category: formData.category === OTHER ? otherCategory.trim() : formData.category,
        description: formData.description.trim(),
        durationWeeks: 4,
        feeInr: 149,
        seats: formData.seats !== '' ? Number(formData.seats) : null,
        isActive: formData.isActive
      };

      if (isCreating) {
        const typedCode = formData.code.trim().toUpperCase();
        if (typedCode) payload.code = typedCode;
        const res = await api.adminCreateProgram(payload);
        if (newImage) {
          const img = await api.adminSetProgramImage(res.program.code, newImage);
          res.program.imageUpdatedAt = img.imageUpdatedAt;
        }
        setPrograms(prev => [...prev, res.program]);
        setIsCreating(false);
      } else if (editingProgram) {
        const res = await api.adminUpdateProgram(editingProgram.code, payload);
        if (newImage) {
          const img = await api.adminSetProgramImage(editingProgram.code, newImage);
          res.program.imageUpdatedAt = img.imageUpdatedAt;
        } else if (removeImage && existingImage) {
          await api.adminDeleteProgramImage(editingProgram.code);
          delete res.program.imageUpdatedAt;
        }
        setPrograms(prev => prev.map(item => item.code === editingProgram.code ? res.program : item));
        setEditingProgram(null);
      }
    } catch (err) {
      setFormError(err.message || 'Operation failed');
    } finally {
      setFormSubmitting(false);
    }
  };

  // Filter programmes
  const filteredPrograms = programs.filter(p => {
    const matchesCategory = categoryFilter === 'ALL' || p.category === categoryFilter;
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch = !q ||
      p.code.toLowerCase().includes(q) ||
      p.title.toLowerCase().includes(q);
    return matchesCategory && matchesSearch;
  });

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-amber-600" />
            Programme Catalogue Manager
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Manage the programmes shown on the website: title, category, description and seats.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
        {isSuperAdmin && (
          <button
            type="button"
            onClick={handleImportAll}
            disabled={importing}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-xl text-xs font-semibold shadow-xs transition disabled:opacity-60"
          >
            {importing ? 'Importing...' : 'Import all 31'}
          </button>
        )}
        <button
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold shadow-xs transition"
        >
          <Plus className="w-4 h-4 text-amber-400" />
          Add New Programme
        </button>
        </div>
      </div>
      {importMessage && (
        <div role="status" className="text-xs text-emerald-800 bg-emerald-50 p-3 rounded-xl border border-emerald-200">{importMessage}</div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            placeholder="Search by code or title..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          <Filter className="w-4 h-4 text-slate-400" />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="w-full md:w-auto px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-800 focus:ring-2 focus:ring-amber-500"
          >
            <option value="ALL">All Categories ({programs.length})</option>
            {CATEGORIES.map(cat => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Table / Content */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-xs text-slate-400">
          Loading programmes catalogue...
        </div>
      ) : error ? (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-6 text-center space-y-2">
          <p className="text-xs text-rose-700">{error}</p>
          <button
            onClick={fetchPrograms}
            className="inline-flex items-center gap-1 text-xs text-slate-800 font-semibold underline"
          >
            <RotateCcw className="w-3 h-3" /> Retry
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="px-5 py-3.5">Code</th>
                  <th className="px-5 py-3.5">Title & Category</th>
                  <th className="px-5 py-3.5">Content Status</th>
                  <th className="px-5 py-3.5">Fee / Duration</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {filteredPrograms.map(p => {
                  const hasSyllabus = Array.isArray(p.syllabus) && p.syllabus.length > 0;
                  const hasTasks = Array.isArray(p.tasks) && p.tasks.length > 0;
                  const hasMaterials = Array.isArray(p.learningMaterials) && p.learningMaterials.length > 0;

                  return (
                    <tr key={p.code} className="hover:bg-slate-50/80 transition">
                      <td className="px-5 py-3.5">
                        <span className="font-mono font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                          {p.code}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 space-y-0.5">
                        <div className="font-bold text-slate-900 flex items-center gap-2">
                          <span>{p.title}</span>
                          {p.needsNormalization && (
                            <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-800 border border-amber-300 px-2 py-0.5 rounded text-[10px] font-bold">
                              <AlertCircle className="w-3 h-3 text-amber-600" />
                              Needs normalization
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400">{p.category || 'Unassigned'}</div>
                      </td>
                      <td className="px-5 py-3.5 text-[11px]">
                        {hasSyllabus || hasTasks || hasMaterials ? (
                          <div className="space-y-0.5">
                            {hasSyllabus && (
                              <span className="inline-block bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded text-[10px] mr-1">
                                {p.syllabus.length} Syllabus items
                              </span>
                            )}
                            {hasTasks && (
                              <span className="inline-block bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded text-[10px] mr-1">
                                {p.tasks.length} Tasks
                              </span>
                            )}
                            {hasMaterials && (
                              <span className="inline-block bg-violet-50 text-violet-700 px-1.5 py-0.5 rounded text-[10px]">
                                {p.learningMaterials.length} Learning materials
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 italic text-[11px]">Unpublished</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-[11px] text-slate-600">
                        {p.feeInr != null ? `₹${p.feeInr}` : '—'} / {p.durationWeeks != null ? `${p.durationWeeks}w` : '—'}
                      </td>
                      <td className="px-5 py-3.5">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(p)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wide transition ${
                            p.isActive
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                              : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                          }`}
                        >
                          {p.isActive ? (
                            <>
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              ACTIVE
                            </>
                          ) : (
                            <>
                              <XCircle className="w-3 h-3 text-slate-500" />
                              INACTIVE
                            </>
                          )}
                        </button>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        {p.needsNormalization && (
                          <button
                            type="button"
                            onClick={() => handleNormalizeProgram(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-lg text-xs transition mr-2 shadow-2xs"
                            title="Normalize to 1 Month (4 weeks) / Rs. 149"
                          >
                            Normalize
                          </button>
                        )}
                        <button
                          onClick={() => openEditModal(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold transition"
                        >
                          <Edit2 className="w-3 h-3 text-slate-500" />
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Modal Dialog */}
      {(isCreating || editingProgram) && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-xl max-w-2xl w-full p-6 sm:p-8 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-black text-slate-900 tracking-tight">
                  {isCreating ? 'Create New Programme' : `Edit Programme: ${editingProgram?.code}`}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Title, category, description and seats. Type a programme code, or leave it empty to make one from the title.
                </p>
              </div>
              <button
                onClick={() => { setIsCreating(false); setEditingProgram(null); }}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 flex items-start gap-2.5 text-xs text-rose-800">
                <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveProgram} className="space-y-4 text-xs font-medium text-slate-700">
              <div className="grid grid-cols-1 gap-4">
                <div>
                  <label className="block uppercase font-bold text-[10px] tracking-wider text-slate-500 mb-1">
                    Category *
                  </label>
                  <select
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                  >
                    {CATEGORIES.map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                    <option value={OTHER}>Other (add a new category)</option>
                  </select>
                  {formData.category === OTHER && (
                    <input
                      type="text"
                      maxLength={40}
                      autoFocus
                      placeholder="New category name, e.g. Marketing"
                      value={otherCategory}
                      onChange={(e) => setOtherCategory(e.target.value)}
                      className="w-full mt-2 px-3 py-2 rounded-lg border border-slate-300 text-xs"
                    />
                  )}
                </div>
              </div>

              <div>
                <label className="block uppercase font-bold text-[10px] tracking-wider text-slate-500 mb-1">
                  Programme Code
                </label>
                <input
                  type="text"
                  maxLength={40}
                  disabled={!isCreating}
                  placeholder="e.g. DEV-01 (optional, made from the title if empty)"
                  value={isCreating ? formData.code : (editingProgram ? editingProgram.code : '')}
                  onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-xs uppercase disabled:bg-slate-100 disabled:text-slate-500"
                />
                <span className="text-[10px] text-slate-400">
                  {isCreating
                    ? 'Letters, numbers and hyphens, 2 to 40 characters. Must be new. It cannot be changed later.'
                    : 'Programme codes are permanent and cannot be changed.'}
                </span>
              </div>

              <div>
                <label className="block uppercase font-bold text-[10px] tracking-wider text-slate-500 mb-1">
                  Programme Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Cybersecurity & Network Operations"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block uppercase font-bold text-[10px] tracking-wider text-slate-500 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  placeholder="Detailed track description..."
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block uppercase font-bold text-[10px] tracking-wider text-slate-500 mb-1">
                    Duration
                  </label>
                  <input
                    type="text"
                    disabled
                    readOnly
                    value="1 Month (4 weeks)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-100 text-slate-700 font-semibold text-xs cursor-not-allowed"
                  />
                  <span className="text-[10px] text-slate-400">Fixed 1-month offering.</span>
                </div>

                <div>
                  <label className="block uppercase font-bold text-[10px] tracking-wider text-slate-500 mb-1">
                    Task Review Fee
                  </label>
                  <input
                    type="text"
                    disabled
                    readOnly
                    value="₹149"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-100 text-slate-700 font-semibold text-xs cursor-not-allowed"
                  />
                  <span className="text-[10px] text-slate-400">Fixed Rs. 149 review fee.</span>
                </div>

                <div>
                  <label className="block uppercase font-bold text-[10px] tracking-wider text-slate-500 mb-1">
                    Seats
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="e.g. 50"
                    value={formData.seats}
                    onChange={(e) => setFormData({ ...formData, seats: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block uppercase font-bold text-[10px] tracking-wider text-slate-500 mb-1">
                  Card image
                </label>
                <div className="flex items-center gap-4">
                  <div className="w-36 h-24 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center text-[10px] text-slate-400 text-center px-2">
                    {(newImage || (existingImage && !removeImage)) ? (
                      <img src={newImage || existingImage} alt="Card preview" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                    ) : (
                      'No image. The default photo for this code is used.'
                    )}
                  </div>
                  <div className="space-y-2">
                    <label className="inline-block px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer hover:bg-slate-50">
                      {(newImage || existingImage) && !removeImage ? 'Change image' : 'Upload image'}
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleImageChosen} />
                    </label>
                    {((newImage || existingImage) && !removeImage) && (
                      <button
                        type="button"
                        onClick={() => { setNewImage(''); setRemoveImage(true); }}
                        className="block text-[11px] font-semibold text-rose-600 hover:text-rose-700"
                      >
                        Remove image
                      </button>
                    )}
                    <p className="text-[10px] text-slate-400">JPEG, PNG or WebP. Resized to 3:2 automatically. Shows on this programme's card.</p>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="isActiveToggle"
                  checked={formData.isActive}
                  onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                  className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <label htmlFor="isActiveToggle" className="text-xs text-slate-800 font-semibold cursor-pointer">
                  Track is Active and Accepting Applications
                </label>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => { setIsCreating(false); setEditingProgram(null); }}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition disabled:opacity-50"
                >
                  {formSubmitting ? 'Saving...' : (isCreating ? 'Create Programme' : 'Save Changes')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
