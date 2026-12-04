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
  MessageSquareHeart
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
  const setAdminTab = (id) => {
    setAdminTabState(id);
    try { localStorage.setItem('nx-admin-tab', id); } catch (e) { /* ignore */ }
  };

  const tabs = [
    { id: 'dashboard', label: 'Overview', icon: ShieldCheck },
    { id: 'applications', label: 'Applications & Selection', icon: UserCheck },
    { id: 'offer-templates', label: 'Offer Letter Studio', icon: FileText },
    { id: 'programs', label: 'Programmes', icon: BookOpen },
    { id: 'participants', label: 'Participants & Review', icon: Users },
    { id: 'import', label: 'CSV Import', icon: FileSpreadsheet },
    { id: 'form1-import', label: 'Form 1 Import', icon: FileSpreadsheet },
    { id: 'form2-import', label: 'Form 2 Import', icon: FileSpreadsheet },
    { id: 'templates', label: 'Certificate Studio', icon: Sliders },
    { id: 'lor-templates', label: 'LOR Studio', icon: FileText },
    { id: 'issuance', label: 'Batch Issuance', icon: Award },
    { id: 'certificates', label: 'Certificates Registry', icon: ShieldCheck },
    { id: 'distribution', label: 'Email Distribution', icon: Send },
    { id: 'audit', label: 'Audit Trail', icon: History },
    { id: 'settings', label: 'Settings', icon: SettingsIcon },
    { id: 'reviews', label: 'Reviews', icon: MessageSquareHeart },
    { id: 'team', label: 'Team', icon: Users, superOnly: true }
  ].filter((t) => !t.superOnly || admin.role === 'SUPER_ADMIN');
  useEffect(() => {
    if (!tabs.some((t) => t.id === adminTab)) setAdminTabState('dashboard');
  }, [adminTab, admin.role]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      {/* Admin Top Navigation */}
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-40 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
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

        {/* Secondary Sub-Navigation Tabs */}
        <div className="bg-slate-950/90 border-t border-slate-800 px-4 sm:px-6 lg:px-8 overflow-x-auto">
          <div className="max-w-7xl mx-auto flex items-center gap-1 py-1.5 text-xs">
            {tabs.map(tab => {
              const Icon = tab.icon;
              const isActive = adminTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setAdminTab(tab.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium whitespace-nowrap transition ${
                    isActive
                      ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Admin Tab Body */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8">
        {adminTab === 'dashboard' && (
          <DashboardOverview onNavigate={(view) => setAdminTab(view)} />
        )}
        {adminTab === 'applications' && (
          <AdminApplicationsPage />
        )}
        {adminTab === 'offer-templates' && (
          <AdminOfferTemplatesPage isSuperAdmin={admin.role === 'SUPER_ADMIN'} />
        )}
        {adminTab === 'programs' && (
          <AdminProgramsPage isSuperAdmin={admin.role === 'SUPER_ADMIN'} />
        )}
        {adminTab === 'participants' && (
          <ParticipantsPage onNavigateToIssuance={() => setAdminTab('issuance')} />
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
          <IssuanceBatchPage onBatchSuccess={() => setAdminTab('certificates')} />
        )}
        {adminTab === 'certificates' && (
          <CertificatesPage onNavigateToVerify={(token) => navigate(`/verify/${token}`)} />
        )}
        {adminTab === 'distribution' && (
          <DistributionPage />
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
