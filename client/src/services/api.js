const BASE_URL = '/api/v1';

export async function request(endpoint, options = {}) {
  const config = {
    headers: {
      'Content-Type': 'application/json',
      ...options.headers
    },
    credentials: 'include',
    ...options
  };

  if (options.body instanceof FormData) {
    delete config.headers['Content-Type']; // Let browser set boundary
  }

  const res = await fetch(`${BASE_URL}${endpoint}`, config);
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const error = new Error(data.message || 'An error occurred during request');
    error.status = res.status;
    error.data = data;
    throw error;
  }

  return data;
}

export const api = {
  // Auth
  login: (credentials) => request('/auth/login', { method: 'POST', body: JSON.stringify(credentials) }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  getMe: () => request('/auth/me'),

  // Public Intake & Programs
  getPrograms: () => request('/programs'),
  lookupOfferLetter: (email, id) => request(`/intake/offer-letter?email=${encodeURIComponent(email)}&id=${encodeURIComponent(id)}`),

  // Admin Programs Management
  adminGetPrograms: () => request('/admin/programs'),
  adminImportCatalogue: () => request('/admin/programs/import-catalogue', { method: 'POST' }),
  adminCreateProgram: (payload) => request('/admin/programs', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateProgram: (code, payload) => request(`/admin/programs/${encodeURIComponent(code)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminSetProgramImage: (code, image) => request(`/admin/programs/${encodeURIComponent(code)}/image`, { method: 'PUT', body: JSON.stringify({ image }) }),
  adminDeleteProgramImage: (code) => request(`/admin/programs/${encodeURIComponent(code)}/image`, { method: 'DELETE' }),
  
  // CSV Import Wizard
  previewCsv: (formData) => request('/intake/csv-preview', { method: 'POST', body: formData }),
  commitCsv: (payload) => request('/intake/csv-commit', { method: 'POST', body: JSON.stringify(payload) }),

  // Form 1 Import Wizard
  previewForm1: (formData) => request('/intake/form1-preview', { method: 'POST', body: formData }),
  commitForm1: (payload) => request('/intake/form1-commit', { method: 'POST', body: JSON.stringify(payload) }),
  previewForm2: (formData) => request('/intake/form2-preview', { method: 'POST', body: formData }),
  commitForm2: (payload) => request('/intake/form2-commit', { method: 'POST', body: JSON.stringify(payload) }),
  adminGetSubmissions: (matchState = '') => request(`/intake/submissions${matchState ? `?matchState=${matchState}` : ''}`),
  adminMarkPayment: (submissionId, payload) => request(`/intake/submissions/${encodeURIComponent(submissionId)}/payment`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminReviewOutcome: (submissionId, payload) => request(`/intake/submissions/${encodeURIComponent(submissionId)}/review`, { method: 'POST', body: JSON.stringify(payload) }),
  adminAcceptCorrection: (submissionId, payload) => request(`/intake/submissions/${encodeURIComponent(submissionId)}/review/correction`, { method: 'POST', body: JSON.stringify(payload) }),

  // Participants & Completion
  getParticipants: (params = '') => request(`/participants?${params}`),
  getAdminBatches: () => request('/admin/batches'),
  adminCreateBatch: (payload) => request('/admin/batches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }),
  adminListOfferMail: (batchId) => request(`/admin/applications/offer-mail${batchId ? `?batchId=${encodeURIComponent(batchId)}` : ''}`),
  getSubmissions: (params = '') => request(`/intake/submissions${params}`),
  markSubmissionPayment: (submissionId, payload) => request(`/intake/submissions/${encodeURIComponent(submissionId)}/payment`, { method: 'PATCH', body: JSON.stringify(payload) }),
  updateCompletion: (id, payload) => request(`/participants/${id}/completion`, { method: 'PATCH', body: JSON.stringify(payload) }),

  // Templates
  getTemplates: () => request('/templates'),
  listCertificateDesigns: () => request('/templates/designs'),
  loadApprovedCertificateDesign: () => request('/templates/designs/load-approved', { method: 'POST' }),
  uploadCertificateDesign: (formData) => request('/templates/designs/upload', { method: 'POST', body: formData }),
  updateCertificateDesign: (id, payload) => request(`/templates/designs/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  getCertificateDesignImage: (id) => fetch(`${BASE_URL}/templates/designs/${encodeURIComponent(id)}/image`, { credentials: 'include' }),
  previewCertificateDesign: (id, payload) => fetch(`${BASE_URL}/templates/designs/${encodeURIComponent(id)}/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
    credentials: 'include'
  }),
  activateCertificateDesign: (id, payload) => request(`/templates/designs/${encodeURIComponent(id)}/activate`, { method: 'POST', body: JSON.stringify(payload) }),
  uploadBackground: (formData) => request('/templates/upload-background', { method: 'POST', body: formData }),
  saveTemplateLayout: (payload) => request('/templates/save-layout', { method: 'POST', body: JSON.stringify(payload) }),
  resetTemplateBorder: () => request('/templates/reset-border', { method: 'POST' }),
  renderPreview: (payload) => fetch(`${BASE_URL}/templates/preview-render`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    credentials: 'include'
  }),

  // Certificates & Issuance
  getCertificates: (params = '') => request(`/certificates?${params}`),
  issueBatch: (payload) => request('/certificates/issue-batch', { method: 'POST', body: JSON.stringify(payload) }),
  getSuggestedCertificateDates: (participantIds) => request(`/certificates/suggested-dates?participantIds=${participantIds.join(',')}`),
  checkReleaseGate: (participantIds) => request('/certificates/release-gate/check', { method: 'POST', body: JSON.stringify({ participantIds }) }),
  revokeCertificate: (id, payload) => request(`/certificates/${id}/revoke`, { method: 'POST', body: JSON.stringify(payload) }),
  replaceCertificate: (id, payload) => request(`/certificates/${id}/replace`, { method: 'POST', body: JSON.stringify(payload) }),

  // Public Verification
  verifyToken: (token) => request(`/public/verify/${token}`),

  // Distribution
  listDeliveryJobs: (params = '') => request(`/distribution/jobs?${params}`),
  queueEmailBatch: (payload) => request('/distribution/queue-batch', { method: 'POST', body: JSON.stringify(payload) }),
  retryDelivery: (id) => request(`/distribution/retry/${id}`, { method: 'POST' }),
  reconcileDelivery: (id, payload) => request(`/distribution/jobs/${id}/reconcile`, { method: 'POST', body: JSON.stringify(payload) }),

  // Admin Team (SUPER_ADMIN only)
  adminListTeam: () => request('/admin/team'),
  adminCreateTeamMember: (payload) => request('/admin/team', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateTeamMember: (id, payload) => request(`/admin/team/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminRemoveTeamMember: (id) => request(`/admin/team/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminChangeOwnCredentials: (payload) => request('/admin/team/me/credentials', { method: 'PATCH', body: JSON.stringify(payload) }),

  // Audit
  getAuditLogs: (params = '') => request(`/audit?${params}`),

  // Admin Applications
  adminGetApplications: (params = '') => request(`/admin/applications?${params}`),
  adminGetApplicationDetail: (id) => request(`/admin/applications/${encodeURIComponent(id)}`),
  adminUpdateApplicationStatus: (id, payload) => request(`/admin/applications/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminBatchReviewApplications: (payload) => request('/admin/applications/batch-review', { method: 'POST', body: JSON.stringify(payload) }),
  adminRenewOfferLink: (id) => request(`/admin/applications/${encodeURIComponent(id)}/renew-offer-link`, { method: 'POST' }),
  adminBulkOfferQueue: (batchId) => request('/admin/applications/bulk-offer-queue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ batchId }) }),
  adminRetryOffer: (id) => request(`/admin/applications/${encodeURIComponent(id)}/retry-offer`, { method: 'POST' }),
  adminCorrectCandidateName: (id, payload) => request(`/admin/applications/${encodeURIComponent(id)}/candidate-name`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminGetBlockedPreview: (params = '') => request(`/admin/applications/blocked-preview?${params}`),
  adminSendBlockedApplications: (payload = {}) => request('/admin/applications/send-blocked', { method: 'POST', body: JSON.stringify(payload) }),

  // Admin Offer Templates
  adminGetOfferTemplates: () => request('/admin/offer-templates'),
  adminGetOfferStartDate: () => request('/admin/offer-templates/start-date'),
  adminUpdateOfferStartDate: (date) => request('/admin/offer-templates/start-date', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date }) }),
  adminGetOfferTemplateDetail: (id) => request(`/admin/offer-templates/${encodeURIComponent(id)}`),
  adminGetOfferTemplatePdf: (id) => fetch(`${BASE_URL}/admin/offer-templates/${encodeURIComponent(id)}/pdf`, { credentials: 'include' }),
  adminLoadApprovedOfferTemplate: () => request('/admin/offer-templates/load-approved', { method: 'POST' }),
  adminUploadOfferTemplate: (formData) => request('/admin/offer-templates/upload', { method: 'POST', body: formData }),
  adminUpdateOfferTemplate: (id, payload) => request(`/admin/offer-templates/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  adminPreviewOfferTemplate: (id, payload) => fetch(`${BASE_URL}/admin/offer-templates/${encodeURIComponent(id)}/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
    credentials: 'include'
  }),
  adminActivateOfferTemplate: (id, payload) => request(`/admin/offer-templates/${encodeURIComponent(id)}/activate`, { method: 'POST', body: JSON.stringify(payload) }),
  // Admin LOR Templates
  adminGetLorTemplates: () => request('/admin/lor-templates'),
  adminGetLorTemplateDetail: (id) => request(`/admin/lor-templates/${encodeURIComponent(id)}`),
  adminGetLorTemplatePdf: (id) => fetch(`${BASE_URL}/admin/lor-templates/${encodeURIComponent(id)}/pdf`, { credentials: 'include' }),
  adminPreviewBuiltinLor: () => fetch(`${BASE_URL}/admin/lor-templates/builtin/preview`, { credentials: 'include' }),
  adminLoadApprovedLorTemplate: () => request('/admin/lor-templates/load-approved', { method: 'POST' }),
  adminUploadLorTemplate: (formData) => request('/admin/lor-templates/upload', { method: 'POST', body: formData }),
  adminUpdateLorTemplate: (id, payload) => request(`/admin/lor-templates/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  adminPreviewLorTemplate: (id, payload) => fetch(`${BASE_URL}/admin/lor-templates/${encodeURIComponent(id)}/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
    credentials: 'include'
  }),
  adminActivateLorTemplate: (id, payload) => request(`/admin/lor-templates/${encodeURIComponent(id)}/activate`, { method: 'POST', body: JSON.stringify(payload) }),

  // Site Settings (Form 1 intake link)
  getPublicSettings: () => request('/settings/public'),

  // Student Reviews
  getApprovedReviews: () => request('/reviews'),
  submitReview: (payload) => request('/reviews', { method: 'POST', body: JSON.stringify(payload) }),
  adminGetReviews: (status = 'PENDING') => request(`/admin/reviews?status=${encodeURIComponent(status)}`),
  adminApproveReview: (id) => request(`/admin/reviews/${encodeURIComponent(id)}/approve`, { method: 'PATCH' }),
  adminRejectReview: (id) => request(`/admin/reviews/${encodeURIComponent(id)}/reject`, { method: 'PATCH' }),
  adminDeleteReview: (id) => request(`/admin/reviews/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminGetGoogleForm1: () => request('/admin/settings/google-form-1'),
  adminUpdateGoogleForm1: (url) => request('/admin/settings/google-form-1', { method: 'PUT', body: JSON.stringify({ url }) }),
  adminGetWhatsappGroup: () => request('/admin/settings/whatsapp-group'),
  adminUpdateWhatsappGroup: (url) => request('/admin/settings/whatsapp-group', { method: 'PUT', body: JSON.stringify({ url }) }),
  adminGetWhatsapp: () => request('/admin/settings/whatsapp'),
  adminGetContactNumbers: () => request('/admin/settings/contact-numbers'),
  adminUpdateContactNumbers: (numbers) => request('/admin/settings/contact-numbers', { method: 'PUT', body: JSON.stringify({ numbers }) }),
  adminUpdateWhatsapp: (number) => request('/admin/settings/whatsapp', { method: 'PUT', body: JSON.stringify({ number }) })
};

