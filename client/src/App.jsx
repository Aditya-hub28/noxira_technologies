import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, useNavigate, useLocation, Link, Navigate } from 'react-router-dom';
import { api } from './services/api';
import {
  ShieldCheck,
  FileSpreadsheet,
  Users,
  Sliders,
  Award,
  Send,
  History,
  LogOut,
  ArrowLeft,
  BookOpen,
  UserCheck,
  FileText,
  Settings as SettingsIcon,
  MessageSquareHeart,
  Layers,
  Menu,
  X
} from 'lucide-react';

import PublicLayout from './components/PublicLayout';
import PolicyPage from './pages/PolicyPage';
import ContactSupportPage from './pages/ContactSupportPage';
import ReviewsPage from './pages/ReviewsPage';
import HomePage from './pages/HomePage';
import ServicesPackagesPage from './pages/ServicesPackagesPage';
import ServicesLegalPage from './pages/ServicesLegalPage';
import ApplyPage from './pages/ApplyPage';
import DownloadOfferLetterPage from './pages/DownloadOfferLetterPage';
import VerifyPage from './pages/VerifyPage';
import AdminLoginPage from './pages/AdminLoginPage';
import DashboardOverview from './pages/DashboardOverview';
import AdminProgramsPage from './pages/AdminProgramsPage';
import AdminApplicationsPage from './pages/AdminApplicationsPage';
import AdminOfferTemplatesPage from './pages/AdminOfferTemplatesPage';
import AdminLorTemplatesPage from './pages/AdminLorTemplatesPage';
import ParticipantsPage from './pages/ParticipantsPage';
import CsvImportPage from './pages/CsvImportPage';
import Form1ImportPage from './pages/Form1ImportPage';
import Form2ImportPage from './pages/Form2ImportPage';
import TemplatePreviewPage from './pages/TemplatePreviewPage';
import IssuanceBatchPage from './pages/IssuanceBatchPage';
import CertificatesPage from './pages/CertificatesPage';
import DistributionPage from './pages/DistributionPage';
import AuditLogsPage from './pages/AuditLogsPage';
import AdminSettingsPage from './pages/AdminSettingsPage';
import AdminReviewsPage from './pages/AdminReviewsPage';
import AdminTeamPage from './pages/AdminTeamPage';
import AllBatchesPage from './pages/AllBatchesPage';
import BatchGate from './components/admin/BatchGate';
import PaymentsPage from './pages/PaymentsPage';
import OfferLettersPage from './pages/OfferLettersPage';
import OfferMailDistributionPage from './pages/OfferMailDistributionPage';
import { SiteSettingsProvider } from './context/SiteSettingsContext';

function ProgrammeListingRedirect() {
  const location = useLocation();
  return <Navigate to={{ pathname: '/apply', search: location.search }} replace />;
}

function AdminConsole({ admin, onLogout, onSelfUpdated }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [adminTab, setAdminTabState] = useState(() => {
    try { return localStorage.getItem('nx-admin-tab') || 'dashboard'; } catch (e) { return 'dashboard'; }
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [batchPreset, setBatchPreset] = useState(null);
  const setAdminTab = (id) => {
    setBatchPreset(null);
    setAdminTabState(id);
    setDrawerOpen(false);
    try { localStorage.setItem('nx-admin-tab', id); } catch (e) { /* ignore */ }
  };
  // Deep link from a batch card: open the section pre-scoped to that batch.
  const openSection = (id, batchId) => {
    setBatchPreset({ tab: id, batchId });
    setAdminTabState(id);
    setDrawerOpen(false);
    try { localStorage.setItem('nx-admin-tab', id); } catch (e) { /* ignore */ }
  };
  const presetFor = (id) => (batchPreset && batchPreset.tab === id ? batchPreset.batchId : '');

  const allTabs = [
    { id: 'dashboard', label: 'Dashboard', icon: ShieldCheck, group: 'OVERVIEW' },
    { id: 'batches', label: 'All Batches', icon: Layers, group: 'BATCHES' },
    { id: 'form1-import', label: 'Form 1 Import', icon: FileSpreadsheet, group: 'INTAKE' },
    { id: 'form2-import', label: 'Form 2 Import', icon: FileSpreadsheet, group: 'INTAKE' },
    { id: 'import', label: 'CSV Import', icon: FileSpreadsheet, group: 'INTAKE' },
    { id: 'offer-templates', label: 'Offer Letter Studio', icon: FileText, group: 'STUDIOS' },
    { id: 'templates', label: 'Certificate Studio', icon: Sliders, group: 'STUDIOS' },
    { id: 'lor-templates', label: 'LOR Studio', icon: FileText, group: 'STUDIOS' },
    { id: 'applications', label: 'Applications & Selection', icon: UserCheck, group: 'PIPELINE' },
    { id: 'offer-letters', label: 'Offer Letters', icon: FileText, group: 'PIPELINE' },
    { id: 'offer-mail', label: 'Offer Mail Distribution', icon: Send, group: 'PIPELINE' },
    { id: 'payments', label: 'Payments', icon: ShieldCheck, group: 'PIPELINE' },
    { id: 'participants', label: 'Reviews', icon: Users, group: 'PIPELINE' },
    { id: 'issuance', label: 'Batch Issuance', icon: Award, group: 'PIPELINE' },
    { id: 'distribution', label: 'Certificate & LOR Distribution', icon: Send, group: 'PIPELINE' },
    { id: 'certificates', label: 'Certificates Registry', icon: ShieldCheck, group: 'MANAGE' },
    { id: 'programs', label: 'Programmes', icon: BookOpen, group: 'MANAGE' },
    { id: 'reviews', label: 'Student Feedback', icon: MessageSquareHeart, group: 'MANAGE' },
    { id: 'team', label: 'Team', icon: Users, group: 'MANAGE', superOnly: true },
    { id: 'audit', label: 'Audit Trail', icon: History, group: 'SYSTEM' },
    { id: 'settings', label: 'Settings', icon: SettingsIcon, group: 'SYSTEM' }
  ];
  const tabs = allTabs.filter((t) => !t.superOnly || admin.role === 'SUPER_ADMIN');
  const GROUP_ORDER = ['OVERVIEW', 'BATCHES', 'INTAKE', 'STUDIOS', 'PIPELINE', 'MANAGE', 'SYSTEM'];
  useEffect(() => {
    if (!tabs.some((t) => t.id === adminTab)) setAdminTabState('dashboard');
  }, [adminTab, admin.role]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      {/* Admin Top Navigation */}
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-40 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden flex items-center justify-center w-9 h-9 text-slate-300 hover:text-white bg-slate-800/80 rounded-lg border border-slate-700 transition"
              title="Open sections menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <Link
              to="/"
              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white bg-slate-800/80 px-2.5 py-1.5 rounded-lg border border-slate-700 transition"
              title="Return to Public Website"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Public Site
            </Link>
            <div className="h-5 w-px bg-slate-700 hidden sm:block"></div>
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-amber-500 flex items-center justify-center font-black text-slate-950 text-xs shadow-xs">
                N
              </div>
              <div className="hidden sm:block">
                <span className="font-extrabold tracking-tight text-white text-sm">NOXIRA</span>
                <span className="text-[10px] text-amber-400 font-semibold uppercase tracking-wider block -mt-1">
                  Admin Authority Console
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-400 hidden md:inline font-mono">
              {admin.email} ({admin.role})
            </span>
            <button
              onClick={onLogout}
              className="flex items-center gap-1 px-3 py-1.5 text-slate-300 hover:text-rose-400 hover:bg-slate-800/80 rounded-lg text-xs font-semibold border border-slate-700 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>

      </header>

      {/* Mobile drawer veil */}
      {drawerOpen && (
        <div
          className="fixed inset-0 bg-slate-950/50 z-40 lg:hidden"
          onClick={() => setDrawerOpen(false)}
        />
      )}

      {/* Side drawer navigation: static on desktop, overlay on mobile */}
      <aside
        className={`fixed top-16 bottom-0 left-0 w-64 bg-slate-900 text-white border-r border-slate-800 z-40 overflow-y-auto transform transition-transform duration-200 ${
          drawerOpen ? 'translate-x-0' : '-translate-x-full'
        } lg:translate-x-0`}
      >
        <div className="flex items-center justify-between px-4 py-3 lg:hidden border-b border-slate-800">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Sections</span>
          <button onClick={() => setDrawerOpen(false)} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
        <nav className="px-3 py-4">
          {GROUP_ORDER.map((group) => {
            const groupTabs = tabs.filter((t) => t.group === group);
            if (!groupTabs.length) return null;
            return (
              <div key={group} className="mb-5">
                <div className="px-2 mb-1.5 text-[10px] font-extrabold uppercase tracking-widest text-slate-500">{group}</div>
                {groupTabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = adminTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setAdminTab(tab.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-[13px] font-semibold transition ${
                        isActive
                          ? 'bg-amber-500/15 text-amber-400'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>
      </aside>

      {/* Main Admin Tab Body (shifted right of the drawer on desktop) */}
      <div className="flex-1 flex flex-col lg:pl-64">
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8">
        {adminTab === 'dashboard' && (
          <DashboardOverview onNavigate={(view) => setAdminTab(view)} />
        )}
        {adminTab === 'batches' && (
          <AllBatchesPage onOpenSection={openSection} />
        )}
        {adminTab === 'applications' && (
          <BatchGate
            title="Applications & Selection"
            subtitle="Pick a batch to verify and select its candidates."
            meta={(b) => `${b.applications} applications · ${b.awaitingDecision} waiting for decision`}
            initialBatchId={presetFor('applications')}
          >
            {(batchId) => <AdminApplicationsPage initialBatchId={batchId} />}
          </BatchGate>
        )}
        {adminTab === 'offer-templates' && (
          <AdminOfferTemplatesPage isSuperAdmin={admin.role === 'SUPER_ADMIN'} />
        )}
        {adminTab === 'programs' && (
          <AdminProgramsPage isSuperAdmin={admin.role === 'SUPER_ADMIN'} />
        )}
        {adminTab === 'offer-letters' && (
          <BatchGate
            title="Offer Letters"
            subtitle="Pick a batch to see letters and download-link expiry."
            meta={(b) => `${b.approved} approved · ${b.offersGenerated} letters generated`}
            initialBatchId={presetFor('offer-letters')}
          >
            {(batchId) => <OfferLettersPage batchId={batchId} />}
          </BatchGate>
        )}
        {adminTab === 'offer-mail' && (
          <BatchGate
            title="Offer Mail Distribution"
            subtitle="Pick a batch to see offer email status."
            meta={(b) => `${b.offersGenerated} letters generated`}
            initialBatchId={presetFor('offer-mail')}
          >
            {(batchId) => <OfferMailDistributionPage batchId={batchId} />}
          </BatchGate>
        )}
        {adminTab === 'payments' && (
          <BatchGate
            title="Payments"
            subtitle="Pick a batch to verify student payments."
            meta={(b) => `${b.paymentsAwaitingVerification} awaiting verification`}
            initialBatchId={presetFor('payments')}
          >
            {(batchId) => <PaymentsPage batchId={batchId} />}
          </BatchGate>
        )}
        {adminTab === 'participants' && (
          <BatchGate
            title="Reviews"
            subtitle="Pick a batch to record completion reviews."
            meta={(b) => `${b.reviewsPassed} reviewed · ${b.reviewsAwaiting} awaiting review`}
            initialBatchId={presetFor('participants')}
          >
            {(batchId) => <ParticipantsPage batchId={batchId} onNavigateToIssuance={() => setAdminTab('issuance')} />}
          </BatchGate>
        )}
        {adminTab === 'import' && (
          <CsvImportPage onImportSuccess={() => setAdminTab('participants')} />
        )}
        {adminTab === 'form1-import' && (
          <Form1ImportPage onNavigateToApplications={() => setAdminTab('applications')} />
        )}
        {adminTab === 'form2-import' && (
          <Form2ImportPage />
        )}
        {adminTab === 'lor-templates' && (
          <AdminLorTemplatesPage />
        )}
        {adminTab === 'templates' && (
          <TemplatePreviewPage />
        )}
        {adminTab === 'issuance' && (
          <BatchGate
            title="Batch Issuance"
            subtitle="Pick a batch to issue its certificates and LORs."
            meta={(b) => `${b.reviewsPassed} eligible · ${b.certificatesIssued} issued`}
            initialBatchId={presetFor('issuance')}
          >
            {(batchId) => <IssuanceBatchPage batchId={batchId} onBatchSuccess={() => setAdminTab('certificates')} />}
          </BatchGate>
        )}
        {adminTab === 'certificates' && (
          <BatchGate
            title="Certificates Registry"
            subtitle="Admin ledger of issued certificates - revoke or replace here; the public verify page reads this."
            meta={(b) => `${b.certificatesIssued} issued`}
            initialBatchId={presetFor('certificates')}
          >
            {(batchId) => <CertificatesPage batchId={batchId} onNavigateToVerify={(token) => navigate(`/verify/${token}`)} />}
          </BatchGate>
        )}
        {adminTab === 'distribution' && (
          <BatchGate
            title="Certificate & LOR Distribution"
            subtitle="Pick a batch to approve and monitor its certificate emails."
            meta={(b) => `${b.certificatesAwaitingEmail} waiting to be emailed`}
            initialBatchId={presetFor('distribution')}
          >
            {(batchId) => <DistributionPage batchId={batchId} />}
          </BatchGate>
        )}
        {adminTab === 'audit' && (
          <AuditLogsPage />
        )}
        {adminTab === 'settings' && (
          <AdminSettingsPage />
        )}
        {adminTab === 'reviews' && (
          <AdminReviewsPage />
        )}
        {adminTab === 'team' && admin.role === 'SUPER_ADMIN' && (
          <AdminTeamPage currentAdmin={admin} onSelfUpdated={onSelfUpdated} onLogout={onLogout} />
        )}
      </main>

      <footer className="bg-white border-t border-slate-200 py-4 text-center text-xs text-slate-500">
        <p>NOXIRA Technologies · Administrative Console</p>
      </footer>
      </div>
    </div>
  );
}

function AppContent() {
  const [admin, setAdmin] = useState(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const navigate = useNavigate();

  // Bootstrap logged-in admin session
  useEffect(() => {
    api.getMe()
      .then(res => {
        if (res && res.admin) setAdmin(res.admin);
      })
      .catch(() => setAdmin(null))
      .finally(() => setLoadingUser(false));
  }, []);

  const handleLogout = async () => {
    await api.logout().catch(() => {});
    setAdmin(null);
    navigate('/');
  };

  const handleLoginSuccess = (adminUser) => {
    setAdmin(adminUser);
    navigate('/admin');
  };

  return (
    <Routes>
      {/* Public Pages wrapped in PublicLayout */}
      <Route
        element={
          <PublicLayout
            admin={admin}
            onLogout={handleLogout}
            onOpenAdminLogin={() => navigate('/admin/login')}
          />
        }
      >
        <Route path="/" element={<HomePage />} />
        <Route path="/programs" element={<ProgrammeListingRedirect />} />
        <Route path="/programs/:code" element={<ProgrammeListingRedirect />} />
        <Route path="/apply" element={<ApplyPage />} />
        <Route path="/offer-letter" element={<DownloadOfferLetterPage />} />
        <Route path="/verify" element={<VerifyPage />} />
        <Route path="/verify/:token" element={<VerifyPage />} />
        <Route path="/terms" element={<PolicyPage slug="terms" />} />
        <Route path="/privacy" element={<PolicyPage slug="privacy" />} />
        <Route path="/cookies" element={<PolicyPage slug="cookies" />} />
        <Route path="/contact" element={<ContactSupportPage />} />
        <Route path="/services" element={<ServicesPackagesPage />} />
        <Route path="/services-terms" element={<ServicesLegalPage slug="terms" />} />
        <Route path="/services-privacy" element={<ServicesLegalPage slug="privacy" />} />
        <Route path="/reviews" element={<ReviewsPage />} />
        <Route path="/payment-refund" element={<PolicyPage slug="refund" />} />
        <Route path="/review-rules" element={<PolicyPage slug="review" />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="/signup" element={<Navigate to="/" replace />} />
        <Route path="/forgot-password" element={<Navigate to="/" replace />} />
        <Route path="/account" element={<Navigate to="/" replace />} />
      </Route>

      {/* Admin Login Route */}
      <Route
        path="/admin/login"
        element={
          admin ? (
            <Navigate to="/admin" replace />
          ) : (
            <div className="min-h-screen bg-slate-50 flex flex-col justify-center">
              <div className="p-4 text-center">
                <Link to="/" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 mb-4">
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to NOXIRA Public Site
                </Link>
              </div>
              <AdminLoginPage onLoginSuccess={handleLoginSuccess} />
            </div>
          )
        }
      />

      {/* Admin Console Route */}
      <Route
        path="/admin"
        element={
          loadingUser ? (
            <div className="min-h-screen flex items-center justify-center text-xs text-slate-400">
              Loading administration portal...
            </div>
          ) : admin ? (
            <AdminConsole admin={admin} onLogout={handleLogout} onSelfUpdated={setAdmin} />
          ) : (
            <Navigate to="/admin/login" replace />
          )
        }
      />

      {/* Catch-all fallback: redirect to Home */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <SiteSettingsProvider>
        <AppContent />
      </SiteSettingsProvider>
    </BrowserRouter>
  );
}
