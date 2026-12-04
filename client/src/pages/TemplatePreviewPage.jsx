import React, { useState, useEffect, useRef } from 'react';
import { api } from '../services/api';
import approvedDesign from '../assets/certificate-approved-design.jpg';
import { Eye, Sliders, Upload, QrCode, Save, FileText, CheckCircle, X } from 'lucide-react';

const DEFAULT_LAYOUT = {
  name: { y: 395, fontSize: 34, color: '#0F172A' },
  program: { y: 320, fontSize: 20, color: '#D97706' },
  date: { y: 287, fontSize: 11, color: '#334155' },
  qr: { x: 382, y: 55, size: 78 },
  certId: { x: 60, y: 110, fontSize: 10, color: '#0F172A' },
  signatory: { x: 600, y: 90, color: '#0F172A' }
};

export default function TemplatePreviewPage() {
  const [designs, setDesigns] = useState([]);
  const [selected, setSelected] = useState(null);
  const [layout, setLayout] = useState(DEFAULT_LAYOUT);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [loadingApproved, setLoadingApproved] = useState(false);
  const [bgFile, setBgFile] = useState(null);
  const [bgName, setBgName] = useState('');
  const [uploadingBg, setUploadingBg] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [showActivateModal, setShowActivateModal] = useState(false);
  const [activating, setActivating] = useState(false);
  const [customImgUrl, setCustomImgUrl] = useState(null);
  const imgUrlRef = useRef(null);

  const [sampleName, setSampleName] = useState('Dr. Christopher Bartholomew Montgomery-Fitzgerald');
  const [sampleProgram, setSampleProgram] = useState('Advanced Distributed Systems & Cloud Architecture');
  const [startDate] = useState('2026-10-01');
  const [endDate] = useState('2026-10-01');
  const [signatoryName] = useState('Aditya Jha');
  const [signatoryTitle] = useState('Managing Director & Lead Architect');

  const isCustom = Boolean(selected && selected.kind === 'custom');

  const selectDesign = (d) => {
    setSelected(d);
    setLayout({ ...DEFAULT_LAYOUT, ...(d && d.layout ? d.layout : {}) });
    setMessage('');
    setError('');
  };

  const fetchDesigns = async (preferId) => {
    setLoading(true);
    try {
      const res = await api.listCertificateDesigns();
      const list = res.designs || [];
      setDesigns(list);
      if (list.length > 0) {
        const pick = (preferId && list.find((d) => d._id === preferId)) || list.find((d) => d.isActive) || list[0];
        selectDesign(pick);
      } else {
        setSelected(null);
      }
    } catch (err) {
      setError(err.message || 'Could not load certificate templates.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchDesigns(); }, []);

  // Load the stored background image for a custom template
  useEffect(() => {
    let cancelled = false;
    if (imgUrlRef.current) { URL.revokeObjectURL(imgUrlRef.current); imgUrlRef.current = null; }
    setCustomImgUrl(null);
    if (!selected || selected.kind !== 'custom') return undefined;
    (async () => {
      try {
        const res = await api.getCertificateDesignImage(selected._id);
        if (!res.ok) return;
        const blob = await res.blob();
        if (cancelled) return;
        const url = URL.createObjectURL(blob);
        imgUrlRef.current = url;
        setCustomImgUrl(url);
      } catch (e) { /* preview image is optional */ }
    })();
    return () => { cancelled = true; };
  }, [selected && selected._id]);

  const handleLoadApproved = async () => {
    setLoadingApproved(true);
    setMessage('');
    setError('');
    try {
      const res = await api.loadApprovedCertificateDesign();
      await fetchDesigns(res.design && res.design._id);
      setMessage(res.message || 'Done.');
    } catch (err) {
      setError(err.message || 'Could not load the approved certificate.');
    } finally {
      setLoadingApproved(false);
    }
  };

  const handleUploadBg = async (e) => {
    e.preventDefault();
    if (!bgFile) return;
    setUploadingBg(true);
    setMessage('');
    setError('');
    try {
      const formData = new FormData();
      formData.append('bgImage', bgFile);
      if (bgName.trim()) formData.append('name', bgName.trim());
      const res = await api.uploadCertificateDesign(formData);
      setBgFile(null);
      setBgName('');
      await fetchDesigns(res.design && res.design._id);
      setMessage(res.message || 'Uploaded.');
    } catch (err) {
      setError(err.message || 'Upload failed.');
    } finally {
      setUploadingBg(false);
    }
  };

  const handleSaveLayout = async () => {
    if (!selected) return;
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const res = await api.updateCertificateDesign(selected._id, { layout });
      setSelected(res.design);
      setDesigns((prev) => prev.map((d) => (d._id === res.design._id ? res.design : d)));
      setMessage('Layout saved.');
    } catch (err) {
      setError(err.message || 'Failed to save layout.');
    } finally {
      setSaving(false);
    }
  };

  const handlePreview = async () => {
    if (!selected) return;
    setPreviewing(true);
    setError('');
    try {
      const res = await api.previewCertificateDesign(selected._id, {
        recipientName: sampleName,
        programTitle: sampleProgram,
        startDate: new Date(startDate),
        endDate: new Date(endDate),
        signatoryName,
        signatoryTitle,
        customLayout: isCustom ? layout : undefined
      });
      if (!res.ok) throw new Error('Could not render the preview');
      const blob = await res.blob();
      window.open(window.URL.createObjectURL(blob), '_blank');
    } catch (err) {
      setError(err.message || 'Failed to render PDF.');
    } finally {
      setPreviewing(false);
    }
  };

  const handleActivate = async () => {
    if (!selected) return;
    setActivating(true);
    setError('');
    try {
      const res = await api.activateCertificateDesign(selected._id, { confirmation: true });
      setShowActivateModal(false);
      await fetchDesigns(selected._id);
      setMessage(res.message || 'Activated.');
    } catch (err) {
      setError(err.message || 'Activation failed.');
    } finally {
      setActivating(false);
    }
  };

  const pdfYToCssTopPercent = (pdfY) => `${((595.28 - pdfY) / 595.28) * 100}%`;
  const pdfXToCssLeftPercent = (pdfX) => `${(pdfX / 841.89) * 100}%`;

  const card = 'bg-white p-5 rounded-xl border border-slate-200 shadow-xs';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-6 h-6 text-amber-500" />
            Certificate Template Studio
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Load the approved NOXIRA certificate or upload your own background, place the fields, preview a filled sample, then activate it yourself.
          </p>
        </div>
      </div>

      {message && <div role="status" className="text-xs text-emerald-800 bg-emerald-50 p-3 rounded-xl border border-emerald-200">{message}</div>}
      {error && <div role="alert" className="text-xs text-rose-800 bg-rose-50 p-3 rounded-xl border border-rose-200">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left column */}
        <div className="space-y-6 lg:col-span-1">
          <div className={`${card} space-y-3`}>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-amber-500" />
              Approved NOXIRA certificate
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Your final certificate design. Adds it to the list below. Students already receive this design unless a custom background is active.
            </p>
            <button
              type="button"
              onClick={handleLoadApproved}
              disabled={loadingApproved}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-60"
            >
              {loadingApproved ? 'Loading...' : 'Load approved certificate'}
            </button>
          </div>

          <div className={`${card} space-y-4`}>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Upload className="w-4 h-4 text-amber-500" />
              Upload Custom Background
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Export a blank A4 landscape (842 x 595 px) PNG or JPG without text. Name, course, dates, QR and ID are placed on top of it. It is saved as an inactive draft. Nothing changes for students until you activate it.
            </p>
            <form onSubmit={handleUploadBg} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Template Name (Optional)</label>
                <input
                  type="text"
                  value={bgName}
                  onChange={(e) => setBgName(e.target.value)}
                  placeholder="e.g. Gold border 2026"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Image File <span className="text-rose-500">*</span></label>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => setBgFile(e.target.files && e.target.files[0] ? e.target.files[0] : null)}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-slate-900 file:text-white file:text-xs file:font-semibold"
                />
              </div>
              <button
                type="submit"
                disabled={!bgFile || uploadingBg}
                className="w-full px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-50"
              >
                {uploadingBg ? 'Uploading...' : 'Upload as New Draft'}
              </button>
            </form>
          </div>

          <div className={card}>
            <h2 className="text-sm font-bold text-slate-900 mb-2">Available Templates</h2>
            {loading ? (
              <p className="text-xs text-slate-400 py-2">Loading...</p>
            ) : designs.length === 0 ? (
              <p className="text-xs text-slate-400 py-2">No templates found.</p>
            ) : (
              <div className="space-y-1">
                {designs.map((d) => (
                  <button
                    key={d._id}
                    type="button"
                    onClick={() => selectDesign(d)}
                    className={`w-full text-left p-3 rounded-lg transition flex items-start justify-between ${
                      selected && selected._id === d._id ? 'bg-amber-50/70 border border-amber-200' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-xs text-slate-900">{d.name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-bold bg-slate-100 text-slate-600">v{d.version}</span>
                      </div>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${d.kind === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'}`}>
                        {d.kind === 'approved' ? 'Approved NOXIRA design' : 'Custom background'}
                      </span>
                    </div>
                    {d.isActive && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                        <CheckCircle className="w-3 h-3" /> Active
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className={`${card} space-y-3`}>
            <h2 className="text-sm font-bold text-slate-900">Sample Test Values</h2>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Sample Name</label>
              <input type="text" value={sampleName} onChange={(e) => setSampleName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Sample Programme</label>
              <input type="text" value={sampleProgram} onChange={(e) => setSampleProgram(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900" />
            </div>
          </div>
        </div>

        {/* Right column */}
        <div className="lg:col-span-2 space-y-6">
          {!selected ? (
            <div className="bg-white p-12 rounded-xl border border-slate-200 text-center text-slate-400 text-xs">
              Load the approved certificate or upload a background to begin.
            </div>
          ) : (
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    {selected.name}
                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">v{selected.version}</span>
                    {selected.isActive ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Active for Issuance</span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">Draft</span>
                    )}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isCustom
                      ? 'Adjust the field positions, preview a filled PDF, save, then activate.'
                      : 'Name, course, dates, QR and ID are filled in automatically. Use Preview PDF to see a filled sample.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={handlePreview} disabled={previewing} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold disabled:opacity-50">
                    <Eye className="w-4 h-4" />
                    {previewing ? 'Rendering...' : 'Preview PDF'}
                  </button>
                  {!selected.isActive && (
                    <button type="button" onClick={() => setShowActivateModal(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 text-xs font-semibold">
                      <CheckCircle className="w-4 h-4" />
                      Activate for Issuance
                    </button>
                  )}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">Page canvas</h3>
                <div className="bg-slate-100 rounded-xl p-4 flex justify-center">
                  <div className="w-full max-w-2xl aspect-[1.414/1] bg-white rounded-lg shadow-xl relative overflow-hidden border border-slate-300 select-none">
                    {!isCustom && (
                      <img src={approvedDesign} alt="Approved NOXIRA certificate design" className="absolute inset-0 w-full h-full object-cover pointer-events-none" />
                    )}
                    {isCustom && customImgUrl && (
                      <img src={customImgUrl} alt="Custom certificate background" className="absolute inset-0 w-full h-full object-cover pointer-events-none" />
                    )}
                  {/* Placement preview only applies to a custom background */}
                  {isCustom && (
                    <>
                  {/* Dynamic Recipient Name (Positioned via Slider Y) */}
                  <div
                    style={{
                      top: pdfYToCssTopPercent(layout.name.y),
                      color: layout.name.color
                    }}
                    className="absolute left-0 right-0 text-center px-6 transition-all"
                  >
                    <h3 className="text-lg font-serif font-black underline decoration-amber-500 decoration-1 underline-offset-4 truncate">
                      {sampleName || 'Recipient Name'}
                    </h3>
                  </div>

                  {/* Dynamic Program Title (Positioned via Slider Y) */}
                  <div
                    style={{
                      top: pdfYToCssTopPercent(layout.program.y),
                      color: layout.program.color
                    }}
                    className="absolute left-0 right-0 text-center px-8 transition-all"
                  >
                    <h4 className="text-xs font-bold uppercase tracking-wider truncate">
                      {sampleProgram || 'Program Title'}
                    </h4>
                    <p className="text-[9px] text-slate-500 mt-0.5">
                      Program Duration: {startDate} to {endDate}
                    </p>
                  </div>

                  {/* Dynamic Verification QR Code (Positioned via Sliders X & Y) */}
                  <div
                    style={{
                      left: pdfXToCssLeftPercent(layout.qr.x),
                      bottom: `${(layout.qr.y / 595.28) * 100}%`,
                      width: `${(layout.qr.size / 841.89) * 100}%`
                    }}
                    className="absolute text-center transition-all"
                  >
                    <div className="bg-white p-1 rounded border border-amber-500 shadow-xs">
                      <QrCode className="w-full h-auto text-slate-900" />
                    </div>
                    <span className="text-[7px] font-bold text-slate-700 block mt-0.5">VERIFY QR</span>
                  </div>

                  {/* Certificate ID */}
                  <div
                    style={{
                      left: pdfXToCssLeftPercent(layout.certId.x),
                      bottom: `${(layout.certId.y / 595.28) * 100}%`
                    }}
                    className="absolute text-[8px] font-mono font-bold text-slate-800"
                  >
                    <div>ID: NOX-2026-LIVE-0001</div>
                    <div className="text-slate-400 text-[7px]">Issued: {new Date().toLocaleDateString()}</div>
                  </div>

                  {/* Signatory */}
                  <div
                    style={{
                      right: '4%',
                      bottom: `${(layout.signatory.y / 595.28) * 100}%`
                    }}
                    className="absolute text-right text-[8px]"
                  >
                    <div className="w-20 border-b border-slate-700 pb-0.5 mb-0.5 font-serif italic text-slate-700">
                      Aditya Jha
                    </div>
                    <div className="font-bold text-slate-900">{signatoryName}</div>
                    <div className="text-[7px] text-slate-500">{signatoryTitle}</div>
                  </div>
                    </>
                  )}
                  </div>
                </div>
              </div>

              {isCustom && (
                <div className="space-y-4 pt-2 border-t border-slate-100">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-amber-500" />
                  Field positions
                </h3>
            {/* Recipient Name Y Slider */}
            <div>
              <div className="flex justify-between text-xs text-slate-700 font-semibold mb-1">
                <span>Student Name Vertical Position (Y)</span>
                <span className="font-mono text-amber-600">{layout.name.y} pt</span>
              </div>
              <input
                type="range"
                min="200"
                max="500"
                value={layout.name.y}
                onChange={(e) => setLayout({ ...layout, name: { ...layout.name, y: parseInt(e.target.value) } })}
                className="w-full accent-amber-600 cursor-pointer"
              />
            </div>

            {/* Program Title Y Slider */}
            <div>
              <div className="flex justify-between text-xs text-slate-700 font-semibold mb-1">
                <span>Program Title Vertical Position (Y)</span>
                <span className="font-mono text-amber-600">{layout.program.y} pt</span>
              </div>
              <input
                type="range"
                min="150"
                max="450"
                value={layout.program.y}
                onChange={(e) => setLayout({ ...layout, program: { ...layout.program, y: parseInt(e.target.value) } })}
                className="w-full accent-amber-600 cursor-pointer"
              />
            </div>

            {/* QR Code Position & Size */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex justify-between text-xs text-slate-700 font-semibold mb-1">
                  <span>QR Code X (Left)</span>
                  <span className="font-mono text-amber-600">{layout.qr.x} pt</span>
                </div>
                <input
                  type="range"
                  min="50"
                  max="700"
                  value={layout.qr.x}
                  onChange={(e) => setLayout({ ...layout, qr: { ...layout.qr, x: parseInt(e.target.value) } })}
                  className="w-full accent-amber-600 cursor-pointer"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs text-slate-700 font-semibold mb-1">
                  <span>QR Code Y (Bottom)</span>
                  <span className="font-mono text-amber-600">{layout.qr.y} pt</span>
                </div>
                <input
                  type="range"
                  min="20"
                  max="300"
                  value={layout.qr.y}
                  onChange={(e) => setLayout({ ...layout, qr: { ...layout.qr, y: parseInt(e.target.value) } })}
                  className="w-full accent-amber-600 cursor-pointer"
                />
              </div>
            </div>

            {/* Colors */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Student Name Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={layout.name.color || '#0F172A'}
                    onChange={(e) => setLayout({ ...layout, name: { ...layout.name, color: e.target.value } })}
                    className="w-8 h-8 rounded border border-slate-300 cursor-pointer"
                  />
                  <span className="font-mono text-xs text-slate-600">{layout.name.color}</span>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Program Title Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={layout.program.color || '#D97706'}
                    onChange={(e) => setLayout({ ...layout, program: { ...layout.program, color: e.target.value } })}
                    className="w-8 h-8 rounded border border-slate-300 cursor-pointer"
                  />
                  <span className="font-mono text-xs text-slate-600">{layout.program.color}</span>
                </div>
              </div>
            </div>
                  <button type="button" onClick={handleSaveLayout} disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-50">
                    <Save className="w-4 h-4" />
                    {saving ? 'Saving...' : 'Save Layout'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {showActivateModal && selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between">
              <h3 className="text-base font-bold text-slate-900">Activate this template?</h3>
              <button type="button" onClick={() => setShowActivateModal(false)} className="text-slate-400 hover:text-slate-600"><X className="w-4 h-4" /></button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              "{selected.name}" v{selected.version} will be used for every new certificate. The currently active template stops being used. Certificates already issued are not changed.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowActivateModal(false)} className="px-3 py-2 rounded-lg bg-slate-100 text-slate-800 text-xs font-semibold">Cancel</button>
              <button type="button" onClick={handleActivate} disabled={activating} className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50">
                {activating ? 'Activating...' : 'Activate'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
