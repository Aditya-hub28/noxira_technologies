import React, { useState, useEffect, useRef } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { api } from '../services/api';
import { pixelToPoint } from '../utils/pdfCoordinates';
import {
  FileText,
  Upload,
  CheckCircle,
  Sliders,
  Eye,
  Save,
  ShieldAlert
} from 'lucide-react';

if (pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;
}

export default function AdminLorTemplatesPage() {
  const [templates, setTemplates] = useState([]);
  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Upload state
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadName, setUploadName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadMessage, setUploadMessage] = useState('');

  // Editor state
  const [fields, setFields] = useState([]);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');

  // Canvas visual editor state
  const [selectedFieldIndex, setSelectedFieldIndex] = useState(0);
  const [activePage, setActivePage] = useState(1);
  const [draggingIndex, setDraggingIndex] = useState(null);
  const canvasRef = useRef(null);
  const pdfCanvasRef = useRef(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const pdfDocRef = useRef(null);
  const loadedTemplateIdRef = useRef(null);
  const renderTaskRef = useRef(null);

  // Activation modal
  const [showActivateModal, setShowActivateModal] = useState(false);
  const [activating, setActivating] = useState(false);

  // Preview state
  const [previewing, setPreviewing] = useState(false);

  // Resolved dimensions for the currently viewed page
  const currentPageDimensions =
    (selectedTemplate?.pageDimensions &&
      selectedTemplate.pageDimensions.find((p) => p.pageNumber === activePage)) ||
    { width: 595.28, height: 841.89 };
  const pageWidth = currentPageDimensions.width || 595.28;
  const pageHeight = currentPageDimensions.height || 841.89;

  const fetchTemplates = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.adminGetLorTemplates();
      if (res.success) {
        setTemplates(res.templates || []);
        if (res.templates && res.templates.length > 0) {
          // Select active template or latest
          const active = res.templates.find((t) => t.isActive) || res.templates[0];
          selectTemplate(active);
        }
      }
    } catch (err) {
      setError(err.message || 'Failed to fetch offer templates');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTemplates();
  }, []);

  const selectTemplate = (template) => {
    setSelectedTemplate(template);
    setFields(template.fields ? JSON.parse(JSON.stringify(template.fields)) : []);
    setSelectedFieldIndex(0);
    setActivePage(1);
    setSaveMessage('');
  };

  useEffect(() => {
    let isCancelled = false;
    if (!selectedTemplate?._id || selectedTemplate.isBuiltin) {
      pdfDocRef.current = null;
      loadedTemplateIdRef.current = null;
      return;
    }

    const loadAndRender = async () => {
      setPdfLoading(true);
      setPdfError('');

      try {
        if (loadedTemplateIdRef.current !== selectedTemplate._id || !pdfDocRef.current) {
          const res = await api.adminGetLorTemplatePdf(selectedTemplate._id);
          if (!res.ok) {
            throw new Error(`Failed to load template PDF (HTTP ${res.status})`);
          }
          const buf = await res.arrayBuffer();
          if (isCancelled) return;
          const loadingTask = pdfjsLib.getDocument({ data: buf });
          const doc = await loadingTask.promise;
          if (isCancelled) return;
          pdfDocRef.current = doc;
          loadedTemplateIdRef.current = selectedTemplate._id;
        }

        if (pdfDocRef.current && pdfCanvasRef.current) {
          const page = await pdfDocRef.current.getPage(activePage);
          if (isCancelled) return;

          if (renderTaskRef.current) {
            try {
              renderTaskRef.current.cancel();
            } catch (_) {}
          }

          const canvas = pdfCanvasRef.current;
          const viewport = page.getViewport({ scale: 2 });
          canvas.width = viewport.width;
          canvas.height = viewport.height;

          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, canvas.width, canvas.height);

          const renderContext = {
            canvasContext: ctx,
            viewport: viewport
          };
          const task = page.render(renderContext);
          renderTaskRef.current = task;
          await task.promise;
        }
      } catch (err) {
        if (err?.name !== 'RenderingCancelledException' && !isCancelled) {
          console.error('PDF rendering failed:', err);
          setPdfError(err.message || 'Failed to render PDF page on canvas.');
        }
      } finally {
        if (!isCancelled) setPdfLoading(false);
      }
    };

    loadAndRender();

    return () => {
      isCancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch (_) {}
      }
    };
  }, [selectedTemplate?._id, activePage]);

  const handleFieldChange = (index, key, val) => {
    const updated = [...fields];
    updated[index][key] = val;
    setFields(updated);
  };

  const LOR_CATALOG = [
    ['studentName', 'Student Name'],
    ['programTitle', 'Programme Title'],
    ['certificateNumber', 'Certificate ID'],
    ['issueDate', 'Issue Date'],
    ['startDate', 'Start Date'],
    ['endDate', 'End Date'],
    ['durationWeeks', 'Duration (Weeks)'],
    ['studentEmail', 'Student Email'],
    ['batchId', 'Batch']
  ];

  const handleAddField = (id) => {
    if (!id || fields.some((f) => f.id === id)) return;
    const entry = LOR_CATALOG.find(([cid]) => cid === id);
    setFields([
      ...fields,
      {
        id,
        label: entry ? entry[1] : id,
        page: activePage || 1,
        x: 100,
        y: 100,
        fontSize: 14,
        fontColor: '#0f172a',
        alignment: 'left',
        maxWidth: 300,
        isRequired: ['studentName', 'programTitle', 'issueDate'].includes(id)
      }
    ]);
    setSelectedFieldIndex(fields.length);
  };

  const handleRemoveField = (index) => {
    setFields(fields.filter((_, i) => i !== index));
    setSelectedFieldIndex(null);
  };

  const handleCanvasPointerMove = (e) => {
    if (draggingIndex === null || !canvasRef.current || selectedTemplate?.isSample) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const clientX = e.clientX ?? (e.touches && e.touches[0]?.clientX);
    const clientY = e.clientY ?? (e.touches && e.touches[0]?.clientY);
    if (clientX === undefined || clientY === undefined) return;

    const pixelX = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const pixelY = Math.max(0, Math.min(rect.height, clientY - rect.top));

    const { x, y } = pixelToPoint(
      { pixelX, pixelY },
      { width: pageWidth, height: pageHeight },
      { width: rect.width, height: rect.height }
    );

    const clampedX = Math.max(10, Math.min(Math.round(pageWidth - 20), x));
    const clampedY = Math.max(10, Math.min(Math.round(pageHeight - 20), y));

    handleFieldChange(draggingIndex, 'x', clampedX);
    handleFieldChange(draggingIndex, 'y', clampedY);
  };

  const handleCanvasPointerUp = () => {
    setDraggingIndex(null);
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!uploadFile) {
      setUploadError('Please select a PDF, PNG or JPG file to upload.');
      return;
    }

    setUploading(true);
    setUploadError('');
    setUploadMessage('');

    try {
      const formData = new FormData();
      formData.append('templatePdf', uploadFile);
      if (uploadName.trim()) {
        formData.append('name', uploadName.trim());
      }

      const res = await api.adminUploadLorTemplate(formData);
      if (res.success) {
        setUploadMessage(res.message || 'PDF uploaded as an inactive draft.');
        setUploadFile(null);
        setUploadName('');
        await fetchTemplates();
        if (res.template) {
          selectTemplate(res.template);
        }
      }
    } catch (err) {
      setUploadError(err.message || 'Failed to upload template PDF.');
    } finally {
      setUploading(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!selectedTemplate) return;
    if (selectedTemplate.isSample) {
      alert('The sample template is built-in and read-only.');
      return;
    }

    setSaving(true);
    setSaveMessage('');
    try {
      const res = await api.adminUpdateLorTemplate(selectedTemplate._id, {
        fields
      });
      if (res.success) {
        if (res.isNewVersion) {
          setSaveMessage(`Active template branched into new draft version v${res.template.version}.`);
          await fetchTemplates();
          selectTemplate(res.template);
        } else {
          setSaveMessage('Field coordinates saved successfully.');
          setSelectedTemplate(res.template);
        }
      }
    } catch (err) {
      alert(err.message || 'Error saving template draft');
    } finally {
      setSaving(false);
    }
  };

  const [loadingApproved, setLoadingApproved] = useState(false);
  const handleLoadApproved = async () => {
    setLoadingApproved(true);
    setUploadError('');
    setUploadMessage('');
    try {
      const res = await api.adminLoadApprovedLorTemplate();
      setUploadMessage(res.message || 'Done.');
      await fetchTemplates();
      if (res.template) selectTemplate(res.template);
    } catch (err) {
      setUploadError(err.message || 'Could not load the approved LOR.');
    } finally {
      setLoadingApproved(false);
    }
  };

  const builtinCanvasRef = useRef(null);
  const [builtinState, setBuiltinState] = useState('idle');
  const [builtinBlobUrl, setBuiltinBlobUrl] = useState(null);
  const showBuiltin = !selectedTemplate || Boolean(selectedTemplate.isBuiltin);
  useEffect(() => {
    if (!showBuiltin) return undefined;
    let cancelled = false;
    setBuiltinState('loading');
    (async () => {
      try {
        const res = await api.adminPreviewBuiltinLor();
        if (!res.ok) throw new Error('preview failed');
        const buf = await res.arrayBuffer();
        if (cancelled) return;
        setBuiltinBlobUrl(URL.createObjectURL(new Blob([buf], { type: 'application/pdf' })));
        const pdf = await pdfjsLib.getDocument({ data: buf.slice(0) }).promise;
        const page = await pdf.getPage(1);
        const viewport = page.getViewport({ scale: 1.5 });
        const canvas = builtinCanvasRef.current;
        if (cancelled || !canvas) return;
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        if (!cancelled) setBuiltinState('ready');
      } catch (e) {
        if (!cancelled) setBuiltinState('error');
      }
    })();
    return () => { cancelled = true; };
  }, [showBuiltin]);

  const handlePreviewBuiltin = async () => {
    try {
      const res = await api.adminPreviewBuiltinLor();
      if (!res.ok) throw new Error('Could not build the preview');
      const blob = await res.blob();
      window.open(URL.createObjectURL(blob), '_blank');
    } catch (err) {
      alert(err.message || 'Failed to preview the built-in letter');
    }
  };

  const handlePreview = async () => {
    if (!selectedTemplate) return;
    setPreviewing(true);
    try {
      const res = await api.adminPreviewLorTemplate(selectedTemplate._id, { fields });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.message || 'Preview generation failed');
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank');
    } catch (err) {
      alert(err.message || 'Failed to preview template PDF');
    } finally {
      setPreviewing(false);
    }
  };

  const handleActivate = async () => {
    if (!selectedTemplate) return;
    setActivating(true);
    try {
      const res = await api.adminActivateLorTemplate(selectedTemplate._id, {
        confirmation: true
      });
      if (res.success) {
        setShowActivateModal(false);
        alert(`Template "${res.template.name}" v${res.template.version} is now ACTIVE for all new LORs.`);
        await fetchTemplates();
      }
    } catch (err) {
      alert(err.message || 'Failed to activate template');
    } finally {
      setActivating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-6 h-6 text-amber-500" />
            LOR Studio (Letter of Recommendation)
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Design your Letter of Recommendation in Canva or any tool, export it as PDF, PNG or JPG, upload it here, place the student fields on it, preview, then activate. Every certificate email will carry this LOR.
          </p>
        </div>
      </div>

      {/* Main Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Template List & Upload */}
        <div className="space-y-6 lg:col-span-1">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Built-in NOXIRA letter</h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              {templates.some((t) => t.isActive && !t.isSample)
                ? 'A custom template below is active, so it is used for letters. The built-in letter is the fallback.'
                : 'No custom template is active, so every letter of recommendation uses the built-in NOXIRA letter. It has the full letter text and fills the name, programme, dates, pronouns and IDs automatically.'}
            </p>
            <button
              type="button"
              onClick={handleLoadApproved}
              disabled={loadingApproved}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-60"
            >
              {loadingApproved ? 'Loading...' : 'Load approved LOR'}
            </button>
          </div>

          {/* Upload New Template Card */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Upload className="w-4 h-4 text-amber-500" />
              Upload Custom PDF
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Upload your LOR design as PDF, PNG or JPG (up to 10 MB). Images become a one-page template. Uploads stay in private server storage.
            </p>
            <p className="text-xs text-slate-500 leading-relaxed">
              After uploading, add the fields you need, check Preview, then activate the draft explicitly. Nothing is emailed by uploading or previewing.
            </p>

            <form onSubmit={handleUpload} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Template Name (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Official 2026 Cohort Offer"
                  value={uploadName}
                  onChange={(e) => setUploadName(e.target.value)}
                  className="w-full text-xs p-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  PDF File <span className="text-rose-500">*</span>
                </label>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                  onChange={(e) => setUploadFile(e.target.files[0])}
                  className="w-full text-xs text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-900 file:text-white hover:file:bg-slate-800"
                />
              </div>

              {uploadMessage && (
                <div role="status" className="text-xs text-emerald-800 bg-emerald-50 p-2 rounded border border-emerald-200">{uploadMessage}</div>
              )}

              {uploadError && (
                <div className="text-[11px] text-rose-600 bg-rose-50 p-2 rounded border border-rose-100">
                  {uploadError}
                </div>
              )}

              <button
                type="submit"
                disabled={uploading || !uploadFile}
                className="w-full py-2 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800 transition disabled:opacity-50"
              >
                {uploading ? 'Validating & Uploading...' : 'Upload as New Draft'}
              </button>
            </form>
          </div>

          {/* Template List */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Available Templates</h2>
            {loading ? (
              <p className="text-xs text-slate-400">Loading templates...</p>
            ) : templates.length === 0 ? (
              <p className="text-xs text-slate-400">No templates found.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {templates.map((tpl) => {
                  const isSelected = selectedTemplate?._id === tpl._id;
                  return (
                    <button
                      key={tpl._id}
                      onClick={() => selectTemplate(tpl)}
                      className={`w-full text-left p-3 rounded-lg transition my-1 flex items-start justify-between ${
                        isSelected ? 'bg-amber-50/70 border border-amber-200' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-slate-900">{tpl.name}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-bold bg-slate-100 text-slate-600">
                            v{tpl.version}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-slate-500">
                          {tpl.isBuiltin ? (
                            <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-semibold">
                              Approved NOXIRA letter
                            </span>
                          ) : tpl.isSample ? (
                            <span className="px-1.5 py-0.2 rounded bg-purple-100 text-purple-800 font-semibold">
                              Built-in Sample
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.2 rounded bg-blue-100 text-blue-800 font-semibold">
                              Custom PDF
                            </span>
                          )}
                          <span>{tpl.pageCount || 1} page(s)</span>
                        </div>
                      </div>

                      <div>
                        {tpl.isActive && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            <CheckCircle className="w-3 h-3" /> Active
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Coordinate Editor & Controls */}
        <div className="space-y-6 lg:col-span-2">
          {selectedTemplate && !selectedTemplate.isBuiltin ? (
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-6">
              {/* Template Status Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-900">{selectedTemplate.name}</h2>
                    <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      v{selectedTemplate.version}
                    </span>
                    {selectedTemplate.isActive && (
                      <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                        Active for Issuance
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {selectedTemplate.isSample
                      ? 'This is the built-in development sample template. It cannot be edited or activated for live student emails.'
                      : 'Configure the exact point coordinates for candidate text on your uploaded PDF.'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={handlePreview}
                    disabled={previewing}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 text-slate-800 hover:bg-slate-200 rounded-lg text-xs font-semibold transition"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {previewing ? 'Rendering...' : 'Preview PDF'}
                  </button>

                  {!selectedTemplate.isActive && !selectedTemplate.isSample && (
                    <button
                      onClick={() => setShowActivateModal(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white hover:bg-emerald-700 rounded-lg text-xs font-semibold transition"
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                      Activate for Issuance
                    </button>
                  )}
                </div>
              </div>

              {saveMessage && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                  {saveMessage}
                </div>
              )}

              {selectedTemplate.isActive && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Active Template Versioning:</span> This template is currently active for issuing LORs. Modifying and saving will automatically branch a new draft version (v{selectedTemplate.version + 1}), ensuring that previously issued LORs and their digital signatures remain immutable.
                  </div>
                </div>
              )}

              {/* Visual A4 Canvas & Drag Placement */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-700">
                    <Sliders className="w-3.5 h-3.5 text-amber-500" />
                    <span>Visual Page Canvas &amp; Drag Placement</span>
                  </div>
                  {selectedTemplate.pageCount > 1 && (
                    <div className="flex items-center gap-1 text-[11px]">
                      <span className="text-slate-500">Page:</span>
                      {Array.from({ length: selectedTemplate.pageCount }).map((_, i) => (
                        <button
                          key={i + 1}
                          type="button"
                          onClick={() => setActivePage(i + 1)}
                          className={`px-2 py-0.5 rounded text-xs font-semibold ${
                            activePage === i + 1 ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {i + 1}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-4 bg-slate-100/80 rounded-xl border border-slate-200 flex flex-col items-center">
                  <div className="text-[11px] text-slate-500 mb-2">
                    Click a marker to select it, or drag across the sheet to adjust position live. Coordinates synchronize with the controls below.
                  </div>

                  <div
                    ref={canvasRef}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={handleCanvasPointerUp}
                    onPointerLeave={handleCanvasPointerUp}
                    className="relative w-full max-w-[360px] bg-white border-2 border-slate-300 rounded shadow-md overflow-hidden select-none cursor-crosshair"
                    style={{
                      aspectRatio: `${pageWidth} / ${pageHeight}`
                    }}
                  >
                    {/* Underlying PDF page rendering */}
                    <canvas
                      ref={pdfCanvasRef}
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    />

                    {pdfLoading && (
                      <div className="absolute inset-0 flex items-center justify-center bg-white/70 z-20 text-xs text-slate-600 font-medium">
                        Loading PDF page {activePage}...
                      </div>
                    )}

                    {pdfError && (
                      <div className="absolute inset-x-2 top-2 z-20 p-2 bg-rose-50 border border-rose-200 rounded text-[11px] text-rose-700">
                        {pdfError}
                      </div>
                    )}

                    <div className="absolute top-2 left-2 text-[9px] font-mono text-slate-600 bg-white/80 px-1.5 py-0.5 rounded shadow-xs pointer-events-none z-10">
                      {Math.round(pageWidth)} &times; {Math.round(pageHeight)} pt · Page {activePage}
                    </div>

                    {fields
                      .map((f, idx) => ({ ...f, origIdx: idx }))
                      .filter((f) => (f.page || 1) === activePage)
                      .map((f) => {
                        const isSelected = selectedFieldIndex === f.origIdx;
                        const leftPercent = (f.x / pageWidth) * 100;
                        const topPercent = (f.y / pageHeight) * 100;
                        const widthPercent = Math.min(100 - leftPercent, ((f.maxWidth || 400) / pageWidth) * 100);

                        return (
                          <div
                            key={f.id || f.origIdx}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              e.currentTarget.setPointerCapture(e.pointerId);
                              setSelectedFieldIndex(f.origIdx);
                              if (!selectedTemplate.isSample) setDraggingIndex(f.origIdx);
                            }}
                            style={{
                              left: `${leftPercent}%`,
                              top: `${topPercent}%`,
                              width: `${widthPercent}%`,
                              touchAction: selectedTemplate.isSample ? 'auto' : 'none'
                            }}
                            className={`absolute p-1 rounded border text-[10px] font-mono select-none transition-shadow ${
                              isSelected
                                ? 'bg-amber-500 text-white border-amber-600 shadow-md ring-2 ring-amber-300 z-30'
                                : 'bg-white/95 text-slate-800 border-slate-300 shadow-xs hover:border-amber-400 z-10'
                            } ${selectedTemplate.isSample ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'}`}
                          >
                            <div className="flex items-center justify-between gap-1 overflow-hidden">
                              <span className="font-bold truncate text-[9px] leading-tight">{f.label}</span>
                              <span className="text-[8px] opacity-80 shrink-0">
                                {f.x},{f.y}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>

              {/* Dynamic Coordinate Mappings */}
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs leading-relaxed text-blue-900">
                To change text placement later, drag a field on the PDF or edit X / Y, font size, width and alignment below. Save Draft, inspect Preview, then activate the new draft. Editing an active layout creates a new version; already sent LORs stay unchanged. Preview uses clearly marked dummy data, not a real student.
                <br />
                The signature, logo, border and fixed wording are part of your uploaded design, not draggable fields. To change those, upload a revised design as a new draft. Required fields to activate: Student Name, Programme Title and Issue Date.
              </div>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Numeric Field Coordinate Mappings ({Math.round(pageWidth)} &times; {Math.round(pageHeight)} pt)
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    Page size: {Math.round(pageWidth)} &times; {Math.round(pageHeight)} pt
                  </span>
                </div>

                {!selectedTemplate.isSample && (
                  <div className="flex items-center gap-2">
                    <select
                      value=""
                      onChange={(e) => handleAddField(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    >
                      <option value="">+ Add field to template...</option>
                      {LOR_CATALOG.filter(([cid]) => !fields.some((f) => f.id === cid)).map(([cid, label]) => (
                        <option key={cid} value={cid}>{label}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-3">
                  {fields.map((f, idx) => {
                    const isSelected = selectedFieldIndex === idx;
                    return (
                      <div
                        key={f.id || idx}
                        onClick={() => setSelectedFieldIndex(idx)}
                        className={`p-3.5 rounded-lg border transition space-y-3 cursor-pointer ${
                          isSelected
                            ? 'border-amber-400 bg-amber-50/40 ring-1 ring-amber-200'
                            : 'border-slate-200 bg-slate-50/60'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-xs text-slate-900">
                            {f.label} <span className="font-mono text-slate-400 text-[10px]">({f.id})</span>
                            {f.isRequired && <span className="text-rose-500 ml-1">*</span>}
                          </span>
                          <span className="flex items-center gap-3 text-[10px] text-slate-400">
                            Page {f.page || 1}
                            {!selectedTemplate.isSample && (
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); handleRemoveField(idx); }}
                                className="text-rose-600 hover:underline"
                              >
                                Remove
                              </button>
                            )}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs" onClick={(e) => e.stopPropagation()}>
                          <div>
                            <label className="text-[10px] text-slate-500 block mb-0.5">X (pt)</label>
                            <input
                              type="number"
                              disabled={selectedTemplate.isSample}
                              value={f.x}
                              onChange={(e) => handleFieldChange(idx, 'x', Number(e.target.value))}
                              className="w-full p-1.5 border border-slate-300 rounded bg-white text-xs disabled:bg-slate-100"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] text-slate-500 block mb-0.5">Y (from top pt)</label>
                            <input
                              type="number"
                              disabled={selectedTemplate.isSample}
                              value={f.y}
                              onChange={(e) => handleFieldChange(idx, 'y', Number(e.target.value))}
                              className="w-full p-1.5 border border-slate-300 rounded bg-white text-xs disabled:bg-slate-100"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] text-slate-500 block mb-0.5">Font Size</label>
                            <input
                              type="number"
                              disabled={selectedTemplate.isSample}
                              value={f.fontSize || 12}
                              onChange={(e) => handleFieldChange(idx, 'fontSize', Number(e.target.value))}
                              className="w-full p-1.5 border border-slate-300 rounded bg-white text-xs disabled:bg-slate-100"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] text-slate-500 block mb-0.5">Max Width (pt)</label>
                            <input
                              type="number"
                              disabled={selectedTemplate.isSample}
                              value={f.maxWidth || 450}
                              onChange={(e) => handleFieldChange(idx, 'maxWidth', Number(e.target.value))}
                              className="w-full p-1.5 border border-slate-300 rounded bg-white text-xs disabled:bg-slate-100"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] text-slate-500 block mb-0.5">Align</label>
                            <select
                              disabled={selectedTemplate.isSample}
                              value={f.alignment || 'left'}
                              onChange={(e) => handleFieldChange(idx, 'alignment', e.target.value)}
                              className="w-full p-1.5 border border-slate-300 rounded bg-white text-xs disabled:bg-slate-100"
                            >
                              <option value="left">Left</option>
                              <option value="center">Center</option>
                              <option value="right">Right</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {!selectedTemplate.isSample && (
                  <div className="pt-2 flex justify-end">
                    <button
                      onClick={handleSaveDraft}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800 transition disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saving ? 'Saving...' : 'Save Draft Layout'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    {selectedTemplate ? selectedTemplate.name : 'Built-in NOXIRA letter'}
                    {(!selectedTemplate || selectedTemplate.isActive || !templates.some((t) => t.isActive && !t.isBuiltin)) && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                        {selectedTemplate && !selectedTemplate.isActive && !templates.some((t) => t.isActive) ? 'Used by default' : 'Active for Issuance'}
                      </span>
                    )}
                    {selectedTemplate && !selectedTemplate.isActive && templates.some((t) => t.isActive && !t.isBuiltin) && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">Draft</span>
                    )}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Sample with placeholder values. Every LOR uses this letter until you activate a custom template.
                  </p>
                </div>
                {selectedTemplate && selectedTemplate.isBuiltin && !selectedTemplate.isActive && (
                  <button
                    type="button"
                    onClick={() => setShowActivateModal(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 text-xs font-semibold"
                  >
                    <CheckCircle className="w-3.5 h-3.5" />
                    Activate for Issuance
                  </button>
                )}
                {builtinBlobUrl && (
                  <a
                    href={builtinBlobUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold"
                  >
                    Open PDF
                  </a>
                )}
              </div>
              <div className="bg-slate-100 rounded-xl p-4 flex justify-center">
                {builtinState === 'error' ? (
                  <p className="text-xs text-rose-600 py-10">Could not load the letter preview.</p>
                ) : (
                  <div className="w-full max-w-xl bg-white rounded-lg shadow-xl border border-slate-300 overflow-hidden">
                    {builtinState !== 'ready' && <p className="text-xs text-slate-400 p-10 text-center">Loading preview...</p>}
                    <canvas ref={builtinCanvasRef} className="w-full h-auto block" style={{ display: builtinState === 'ready' ? 'block' : 'none' }} />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Activation Modal */}
      {showActivateModal && selectedTemplate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
                <CheckCircle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Activate Template for Issuance</h3>
                <p className="text-xs text-slate-500">
                  {selectedTemplate.name} (v{selectedTemplate.version})
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Activating this template makes it the LOR for every certificate email from now on.
              Every certificate email sent after activation will include an LOR generated from this template.
            </p>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
              <strong>Checklist:</strong> Please ensure you have tested the "Preview PDF" and verified that candidate legal names, programme titles, and fees render neatly without clipping.
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowActivateModal(false)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={activating}
                onClick={handleActivate}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition disabled:opacity-50"
              >
                {activating ? 'Activating...' : 'Confirm & Set Active'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
