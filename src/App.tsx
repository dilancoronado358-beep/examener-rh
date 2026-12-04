import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { BRANDING } from './config/branding';
import {
  adminLogout,
  candidateGetSession,
  clearCandidateCode,
  fetchAdminDashboardData,
  getStoredCandidateCode,
  verifyAdminSession,
  type AdminDashboardDataset,
} from './lib/supabase';
import type { AdminSession, Candidate, CandidateSession, Exam } from './types';
import { LoginScreen } from './components/LoginScreen';
import { CandidateDashboard } from './components/candidate/CandidateDashboard';
import { ExamRunner } from './components/candidate/ExamRunner';
import { AdminLayout, type AdminTab } from './components/admin/AdminLayout';
import { DashboardOverview } from './components/admin/DashboardOverview';
import { CandidatesManager } from './components/admin/CandidatesManager';
import { CandidateReportModal } from './components/admin/CandidateReportModal';
import { ExamsManager } from './components/admin/ExamsManager';
import { PositionsManager } from './components/admin/PositionsManager';
import { SettingsPanel } from './components/admin/SettingsPanel';

export function App() {
  const [booting, setBooting] = useState(true);

  // Auth states
  const [adminSession, setAdminSession] = useState<AdminSession | null>(null);
  const [adminData, setAdminData] = useState<AdminDashboardDataset | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);

  const [candidateSession, setCandidateSession] = useState<CandidateSession | null>(null);
  const [activeExam, setActiveExam] = useState<Exam | null>(null);

  // Admin navigation & modal states
  const [adminTab, setAdminTab] = useState<AdminTab>('resumen');
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inspectedCandidateId, setInspectedCandidateId] = useState<string | null>(null);

  const loadAdminDataset = useCallback(async (token: string) => {
    setAdminError(null);
    try {
      const data = await fetchAdminDashboardData(token);
      setAdminData(data);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Error cargando panel administrativo.');
    }
  }, []);

  // Boot restore session
  useEffect(() => {
    let mounted = true;
    const init = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const hasUrlCandidateParam = Boolean(params.get('codigo') || params.get('vacante'));

        if (!hasUrlCandidateParam) {
          const restoredAdmin = await verifyAdminSession();
          if (restoredAdmin && mounted) {
            setAdminSession(restoredAdmin);
            await loadAdminDataset(restoredAdmin.token);
            return;
          }

          const storedCode = getStoredCandidateCode();
          if (storedCode && mounted) {
            try {
              const candSess = await candidateGetSession(storedCode);
              if (mounted) setCandidateSession(candSess);
            } catch {
              clearCandidateCode();
            }
          }
        }
      } finally {
        if (mounted) setBooting(false);
      }
    };
    init();
    return () => {
      mounted = false;
    };
  }, [loadAdminDataset]);

  const handleAdminAuthenticated = async (session: AdminSession) => {
    setAdminSession(session);
    await loadAdminDataset(session.token);
  };

  const handleAdminLogout = async () => {
    await adminLogout();
    setAdminSession(null);
    setAdminData(null);
    setInspectedCandidateId(null);
  };

  const handleCandidateLogout = () => {
    clearCandidateCode();
    setCandidateSession(null);
    setActiveExam(null);
  };

  const handleRefreshCandidateSession = async () => {
    if (!candidateSession) return;
    const fresh = await candidateGetSession(candidateSession.candidate.access_code);
    setCandidateSession(fresh);
  };

  const inspectedCandidate: Candidate | null = useMemo(() => {
    if (!inspectedCandidateId || !adminData) return null;
    return adminData.candidates.find((c) => c.id === inspectedCandidateId) || null;
  }, [inspectedCandidateId, adminData]);

  // ==================== BOOTING SPLASH ====================
  if (booting) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center gap-4 text-zinc-700">
        <img
          src={BRANDING.symbolLogoUrl}
          alt="Cargando"
          className="w-12 h-12 object-contain"
        />
        <div className="flex items-center gap-2 text-xs font-medium tracking-[0.16em] uppercase text-zinc-500">
          <Loader2 className="w-4 h-4 animate-spin text-zinc-950" />
          Cargando Sistema RRHH...
        </div>
      </div>
    );
  }

  // ==================== CANDIDATE PORTAL ====================
  if (candidateSession) {
    if (activeExam) {
      const existingAttempt = candidateSession.attempts.find((a) => a.exam_id === activeExam.id);
      return (
        <ExamRunner
          session={candidateSession}
          exam={activeExam}
          existingAttempt={existingAttempt}
          onExit={() => {
            setActiveExam(null);
            handleRefreshCandidateSession();
          }}
          onSubmitted={(updatedSession) => {
            setCandidateSession(updatedSession);
            setActiveExam(null);
          }}
        />
      );
    }

    return (
      <CandidateDashboard
        session={candidateSession}
        onStartExam={(exam) => setActiveExam(exam)}
        onRefreshSession={handleRefreshCandidateSession}
        onLogout={handleCandidateLogout}
      />
    );
  }

  // ==================== HR ADMIN PANEL ====================
  if (adminSession) {
    const positions = adminData?.positions || [];
    const exams = adminData?.exams || [];
    const candidates = adminData?.candidates || [];
    const attempts = adminData?.attempts || [];
    const admins = adminData?.admins || [];

    const pendingReviewsCount = attempts.filter((a) => a.manual_review_pending).length;
    const totalQuestionsCount = exams.reduce((s, e) => s + (e.questions?.length || 0), 0);

    const inspectedPosition = inspectedCandidate
      ? positions.find((p) => p.id === inspectedCandidate.position_id) || positions[0]
      : null;

    return (
      <>
        <AdminLayout
          admin={adminSession.admin}
          activeTab={adminTab}
          onSelectTab={setAdminTab}
          onRefresh={() => loadAdminDataset(adminSession.token)}
          onLogout={handleAdminLogout}
          pendingReviewsCount={pendingReviewsCount}
        >
          {adminError && (
            <div className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
              {adminError}
            </div>
          )}

          {!adminData ? (
            <div className="py-24 flex flex-col items-center justify-center gap-3 text-zinc-500">
              <Loader2 className="w-6 h-6 animate-spin text-zinc-950" />
              <p className="text-sm">Sincronizando información con Supabase...</p>
            </div>
          ) : (
            <>
              {adminTab === 'resumen' && (
                <DashboardOverview
                  positions={positions}
                  exams={exams}
                  candidates={candidates}
                  attempts={attempts}
                  onOpenInviteModal={() => {
                    setAdminTab('postulantes');
                    setInviteModalOpen(true);
                  }}
                  onInspectCandidate={(c) => setInspectedCandidateId(c.id)}
                  onNavigateToCandidates={() => setAdminTab('postulantes')}
                />
              )}

              {adminTab === 'postulantes' && (
                <CandidatesManager
                  token={adminSession.token}
                  positions={positions}
                  exams={exams}
                  candidates={candidates}
                  attempts={attempts}
                  inviteModalOpen={inviteModalOpen}
                  onSetInviteModalOpen={setInviteModalOpen}
                  onInspectCandidate={(c) => setInspectedCandidateId(c.id)}
                  onDataChanged={() => loadAdminDataset(adminSession.token)}
                />
              )}

              {adminTab === 'examenes' && (
                <ExamsManager
                  token={adminSession.token}
                  exams={exams}
                  onDataChanged={() => loadAdminDataset(adminSession.token)}
                />
              )}

              {adminTab === 'vacantes' && (
                <PositionsManager
                  token={adminSession.token}
                  positions={positions}
                  exams={exams}
                  onDataChanged={() => loadAdminDataset(adminSession.token)}
                />
              )}

              {adminTab === 'configuracion' && (
                <SettingsPanel
                  token={adminSession.token}
                  currentAdmin={adminSession.admin}
                  admins={admins}
                  examsCount={exams.length}
                  questionsCount={totalQuestionsCount}
                  onDataChanged={() => loadAdminDataset(adminSession.token)}
                />
              )}
            </>
          )}
        </AdminLayout>

        {/* Full Psychometric Dossier Modal */}
        {inspectedCandidate && inspectedPosition && (
          <CandidateReportModal
            token={adminSession.token}
            candidate={inspectedCandidate}
            position={inspectedPosition}
            exams={exams}
            attempts={attempts.filter((a) => a.candidate_id === inspectedCandidate.id)}
            onClose={() => setInspectedCandidateId(null)}
            onDataChanged={() => loadAdminDataset(adminSession.token)}
          />
        )}
      </>
    );
  }

  // ==================== LOGIN SCREEN ====================
  return (
    <LoginScreen
      onAdminAuthenticated={handleAdminAuthenticated}
      onCandidateAuthenticated={(sess) => setCandidateSession(sess)}
    />
  );
}

export default App;
