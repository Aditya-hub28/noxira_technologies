import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import approvedDesign from '../assets/certificate-approved-design.jpg';
import { Eye, Sliders, Upload, QrCode, Save, FileText, CheckCircle } from 'lucide-react';

export default function TemplatePreviewPage() {
  const [template, setTemplate] = useState(null);
  const [useCustomBg, setUseCustomBg] = useState(false);
  const [bgPreviewUrl, setBgPreviewUrl] = useState(null);
  const [uploadingBg, setUploadingBg] = useState(false);

  // Editable sample data
  const [sampleName, setSampleName] = useState('Dr. Christopher Bartholomew Montgomery-Fitzgerald');
  const [sampleProgram, setSampleProgram] = useState('Advanced Distributed Systems & Cloud Architecture');
  const [startDate, setStartDate] = useState('2026-10-01');
  const [endDate, setEndDate] = useState('2026-10-01'); // same day test
  const [signatoryName, setSignatoryName] = useState('Aditya Jha');
  const [signatoryTitle, setSignatoryTitle] = useState('Managing Director & Lead Architect');

  // Sliders for dynamic positioning (in PDF points, height = 595, width = 842)
  const [layout, setLayout] = useState({
    name: { y: 395, fontSize: 34, color: '#0F172A' },
    program: { y: 320, fontSize: 20, color: '#D97706' },
    date: { y: 287, fontSize: 11, color: '#334155' },
    qr: { x: 382, y: 55, size: 78 },
    certId: { x: 60, y: 110, fontSize: 10, color: '#0F172A' },
    signatory: { x: 600, y: 90, color: '#0F172A' }
  });

  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [message, setMessage] = useState('');

  // Fetch initial template settings
  useEffect(() => {
    api.getTemplates()
      .then(res => {
        if (res.template) {
          setTemplate(res.template);
          if (res.template.layout) {
            setLayout(prev => ({ ...prev, ...res.template.layout }));
          }
          if (res.template.useCustomBackground) {
            setUseCustomBg(true);
          }
          if (res.template.signatory) {
            setSignatoryName(res.template.signatory.name || 'Aditya Jha');
            setSignatoryTitle(res.template.signatory.title || 'Managing Director & Lead Architect');
          }
        }
      })
      .catch(err => console.error('Failed to load template:', err));
  }, []);

  const [bgFile, setBgFile] = useState(null);
  const handleUploadBg = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const file = bgFile;
    if (!file) return;

    // Local thumbnail preview
    const objectUrl = URL.createObjectURL(file);
    setBgPreviewUrl(objectUrl);
    setUseCustomBg(true);

    setUploadingBg(true);
    setMessage('');
    try {
      const formData = new FormData();
      formData.append('bgImage', file);
      const res = await api.uploadBackground(formData);
      setTemplate(res.template);
      setMessage('Custom background design uploaded & activated!');
      setBgFile(null);
    } catch (err) {
      alert('Upload failed: ' + err.message);
    } finally {
      setUploadingBg(false);
    }
  };

  const handleSaveLayout = async () => {
    setSaving(true);
    setMessage('');
    try {
      await api.saveTemplateLayout({
        layout,
        signatory: { name: signatoryName, title: signatoryTitle },
        useCustomBackground: useCustomBg
      });
      setMessage('Template design & layout coordinates saved for all future certificates!');
    } catch (err) {
      alert('Failed to save layout: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleResetToVector = async () => {
    try {
      await api.resetTemplateBorder();
      setUseCustomBg(false);
      setBgPreviewUrl(null);
      setMessage('Back to the approved NOXIRA certificate design.');
    } catch (err) {
      alert('Reset failed: ' + err.message);
    }
  };

  const handleDownloadTestPdf = async () => {
    setDownloading(true);
    try {
      const res = await api.renderPreview({
        recipientName: sampleName,
        programTitle: sampleProgram,
        startDate: new Date(startDate),
        endDate: new Date(endDate),
        signatoryName,
        signatoryTitle,
        customLayout: layout,
        useCustomBackground: useCustomBg
      });

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      window.open(url, '_blank');
    } catch (err) {
      alert('Failed to render PDF: ' + err.message);
    } finally {
      setDownloading(false);
    }
  };

  // Convert PDF coordinate Y (0 at bottom) to CSS Top % for live canvas preview
  const pdfYToCssTopPercent = (pdfY) => {
    const totalHeight = 595.28;
    return `${((totalHeight - pdfY) / totalHeight) * 100}%`;
  };

  const pdfXToCssLeftPercent = (pdfX) => {
    const totalWidth = 841.89;
    return `${(pdfX / totalWidth) * 100}%`;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-6 h-6 text-amber-500" />
            Certificate Template Studio
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Students get the approved NOXIRA certificate design. Preview a filled sample, or upload a custom background and place the fields.
          </p>
        </div>
      </div>

      {message && (
        <div role="status" className="text-xs text-emerald-800 bg-emerald-50 p-3 rounded-xl border border-emerald-200">{message}</div>
      )}

      {/* Main Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column */}
        <div className="space-y-6 lg:col-span-1">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-amber-500" />
              Certificate Design
            </h2>
            <div className="space-y-2">
              <button
                type="button"
                onClick={handleResetToVector}
                className={`w-full text-left p-3 rounded-lg border text-xs transition ${!useCustomBg ? 'border-amber-500 bg-amber-50 text-amber-900' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
              >
                <span className="font-bold block">NOXIRA Certificate (approved)</span>
                <span className="text-[11px] opacity-80">The design every student receives. Click to switch back to it.</span>
              </button>
              <div className={`p-3 rounded-lg border text-xs ${useCustomBg ? 'border-amber-500 bg-amber-50 text-amber-900' : 'border-slate-200 text-slate-600'}`}>
                <span className="font-bold block">Custom background</span>
                <span className="text-[11px] opacity-80">{useCustomBg ? 'In use. It replaces the approved design until you switch back.' : 'Not in use. Upload one below to try it.'}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleResetToVector}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"
            >
              Load approved certificate
            </button>
          </div>

          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Upload className="w-4 h-4 text-amber-500" />
              Upload Custom Background
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Export a blank A4 landscape (842 x 595 px) PNG or JPG without text. Name, course, dates, QR and ID are placed on top of it. Check Preview PDF before saving.
            </p>
            <form onSubmit={handleUploadBg} className="space-y-3">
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
                {uploadingBg ? 'Uploading...' : 'Upload as Background'}
              </button>
            </form>
          </div>

          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Sample Test Values</h2>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Sample Name</label>
              <input
                type="text"
                value={sampleName}
                onChange={(e) => setSampleName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Sample Programme</label>
              <input
                type="text"
                value={sampleProgram}
                onChange={(e) => setSampleProgram(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900"
              />
            </div>
          </div>
        </div>

        {/* Right Column */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  {useCustomBg ? 'Custom background' : 'NOXIRA Certificate (approved)'}
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    {useCustomBg ? 'Custom in use' : 'Active for Issuance'}
                  </span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {useCustomBg
                    ? 'Adjust the field positions below, preview a filled PDF, then save.'
                    : 'Name, course, dates, QR and ID are filled in automatically. Use Preview PDF to see a filled sample.'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadTestPdf}
                disabled={downloading}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold disabled:opacity-50"
              >
                <Eye className="w-4 h-4" />
                {downloading ? 'Rendering...' : 'Preview PDF'}
              </button>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">Page canvas</h3>
              <div className="bg-slate-100 rounded-xl p-4 flex justify-center">
                <div className="w-full max-w-2xl aspect-[1.414/1] bg-white rounded-lg shadow-xl relative overflow-hidden border border-slate-300 select-none">
            {/* Approved NOXIRA certificate design (what students receive when no custom background is on) */}
                  {!useCustomBg && (
                    <img
                      src={approvedDesign}
                      alt="Approved NOXIRA certificate design"
                      className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                    />
                  )}

                  {/* Placement preview only applies to a custom background */}
                  {useCustomBg && (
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

            {useCustomBg && (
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
                <button
                  type="button"
                  onClick={handleSaveLayout}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Saving...' : 'Save as Active Template'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
