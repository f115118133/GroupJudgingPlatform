import { useState } from 'react';
import { Clock } from 'lucide-react';
import { AdminDashboardView } from './components/AdminDashboardView';
import { LoginView } from './components/LoginView';
import { PeerReviewForm } from './components/PeerReviewForm';
import { StudentHeaderBar } from './components/StudentHeaderBar';
import { SubmitConfirmModal } from './components/SubmitConfirmModal';
import { SubmittedReceiptView } from './components/SubmittedReceiptView';
import {
  ApiError,
  fetchAdminDashboard,
  fetchBootstrap,
  getEnvConfig,
  resetMyTestSubmission,
  setActiveClass,
  setReviewOpen,
  submitAllReviews,
} from './services/api';
import { clearDrafts, clearOtherStudentDrafts } from './services/draftStorage';
import type {
  AdminDashboardData,
  BootstrapData,
  SubmitReviewItem,
} from './types/review';

export function App() {
  const [idToken, setIdToken] = useState<string | null>(null);
  const [bootstrap, setBootstrap] = useState<BootstrapData | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [pendingSubmitItems, setPendingSubmitItems] = useState<SubmitReviewItem[] | null>(
    null
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const [adminTab, setAdminTab] = useState<'dashboard' | 'test'>('dashboard');
  const [adminDashboard, setAdminDashboard] = useState<AdminDashboardData | null>(null);
  const [isLoadingDashboard, setIsLoadingDashboard] = useState(false);
  const [isTogglingOpen, setIsTogglingOpen] = useState(false);
  const [isUpdatingActiveClass, setIsUpdatingActiveClass] = useState(false);
  const [isSwitchingClass, setIsSwitchingClass] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const { requireComment } = getEnvConfig();

  const loadAdminDashboard = async (token: string) => {
    setIsLoadingDashboard(true);
    setDashboardError(null);
    try {
      const dash = await fetchAdminDashboard(token);
      setAdminDashboard(dash);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_TOKEN') {
        setDashboardError('登入憑證已逾時，請點擊右上角「切換帳號」重新登入。');
      } else {
        setDashboardError(
          err instanceof Error ? err.message : '無法讀取管理總覽資料，請稍後重試。'
        );
      }
    } finally {
      setIsLoadingDashboard(false);
    }
  };

  const handleAuthenticate = async (token: string) => {
    setIsAuthenticating(true);
    setAuthError(null);
    try {
      const data = await fetchBootstrap(token);
      clearOtherStudentDrafts(data.student.studentId);
      setIdToken(token);
      setBootstrap(data);
      document.title = data.config.courseName;
      if (data.student.isAdmin) {
        setAdminTab('dashboard');
        setAdminDashboard(null);
        void loadAdminDashboard(token);
      }
    } catch (err) {
      setIdToken(null);
      setBootstrap(null);
      setAdminDashboard(null);
      setAuthError(
        err instanceof Error ? err.message : '登入驗證失敗，請確認網路連線後重試。'
      );
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleLogout = () => {
    try {
      window.google?.accounts?.id?.disableAutoSelect();
    } catch {
      // ignore GSI cleanup error
    }
    setIdToken(null);
    setBootstrap(null);
    setPendingSubmitItems(null);
    setSubmitError(null);
    setResetError(null);
    setAuthError(null);
    setAdminTab('dashboard');
    setAdminDashboard(null);
    setDashboardError(null);
    setIsSwitchingClass(false);
    setIsUpdatingActiveClass(false);
    document.title = '課堂同儕互評系統';
  };

  const handleConfirmSubmit = async () => {
    if (!idToken || !bootstrap || !pendingSubmitItems) return;

    const activeClassKey = bootstrap.selectedClass || bootstrap.student.className || '甲班';
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const result = await submitAllReviews(
        idToken,
        pendingSubmitItems,
        bootstrap.selectedClass
      );
      clearDrafts(bootstrap.student.studentId, activeClassKey);
      setBootstrap((prev) =>
        prev
          ? {
              ...prev,
              hasSubmitted: true,
              submittedAt: result.submittedAt,
              myReviews: result.myReviews,
            }
          : prev
      );
      setPendingSubmitItems(null);
      if (bootstrap.student.isAdmin) {
        void loadAdminDashboard(idToken);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ALREADY_SUBMITTED') {
        try {
          const refreshed = await fetchBootstrap(idToken, bootstrap.selectedClass);
          clearDrafts(bootstrap.student.studentId, activeClassKey);
          setBootstrap(refreshed);
          setPendingSubmitItems(null);
          return;
        } catch {
          // 若重新載入失敗則退回顯示錯誤訊息
        }
      }

      if (err instanceof ApiError && err.code === 'INVALID_TOKEN') {
        setSubmitError(
          '登入憑證已逾時（您的草稿仍暫存在目前分頁）。請點擊「切換帳號」重新登入後再送出。'
        );
        return;
      }

      setSubmitError(
        err instanceof Error ? err.message : '送出失敗，請稍後重試。'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetTestSubmission = async () => {
    if (!idToken || !bootstrap?.student.isAdmin) return;

    const activeClassKey = bootstrap.selectedClass || bootstrap.student.className || '甲班';
    setIsResetting(true);
    setResetError(null);

    try {
      const refreshed = await resetMyTestSubmission(idToken, bootstrap.selectedClass);
      clearDrafts(bootstrap.student.studentId, activeClassKey);
      setBootstrap(refreshed);
      void loadAdminDashboard(idToken);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_TOKEN') {
        setResetError('登入憑證已逾時，請點擊右上角「切換帳號」重新登入後再清除測試紀錄。');
        return;
      }
      setResetError(
        err instanceof Error ? err.message : '清除測試紀錄失敗，請稍後再試。'
      );
    } finally {
      setIsResetting(false);
    }
  };

  if (!idToken || !bootstrap) {
    return (
      <LoginView
        isAuthenticating={isAuthenticating}
        errorMessage={authError}
        onTokenReceived={handleAuthenticate}
      />
    );
  }

  const handleChangeAdminTab = (tab: 'dashboard' | 'test') => {
    setAdminTab(tab);
    if (tab === 'dashboard' && idToken && bootstrap.student.isAdmin) {
      void loadAdminDashboard(idToken);
    }
  };

  const handleToggleReviewOpen = async (nextIsOpen: boolean) => {
    if (!idToken || !bootstrap.student.isAdmin || isTogglingOpen) return;

    setIsTogglingOpen(true);
    setDashboardError(null);
    try {
      const updated = await setReviewOpen(idToken, nextIsOpen);
      setAdminDashboard(updated);
      setBootstrap((prev) =>
        prev
          ? {
              ...prev,
              config: updated.config,
            }
          : prev
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_TOKEN') {
        setDashboardError('登入憑證已逾時，請點擊右上角「切換帳號」重新登入。');
      } else {
        setDashboardError(
          err instanceof Error ? err.message : '切換問卷開放狀態失敗，請稍後重試。'
        );
      }
    } finally {
      setIsTogglingOpen(false);
    }
  };

  const handleChangeActiveClass = async (nextActiveClass: string) => {
    if (!idToken || !bootstrap.student.isAdmin || isUpdatingActiveClass) return;

    setIsUpdatingActiveClass(true);
    setDashboardError(null);
    try {
      const updated = await setActiveClass(idToken, nextActiveClass);
      setAdminDashboard(updated);
      setBootstrap((prev) =>
        prev
          ? {
              ...prev,
              config: updated.config,
            }
          : prev
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_TOKEN') {
        setDashboardError('登入憑證已逾時，請點擊右上角「切換帳號」重新登入。');
      } else {
        setDashboardError(
          err instanceof Error ? err.message : '設定開放班級失敗，請稍後重試。'
        );
      }
    } finally {
      setIsUpdatingActiveClass(false);
    }
  };

  const handleSwitchTestClass = async (nextClass: string) => {
    if (
      !idToken ||
      !bootstrap.student.isAdmin ||
      isSwitchingClass ||
      nextClass === bootstrap.selectedClass
    ) {
      return;
    }

    setIsSwitchingClass(true);
    setSubmitError(null);
    setResetError(null);
    try {
      const refreshed = await fetchBootstrap(idToken, nextClass);
      setBootstrap(refreshed);
      setPendingSubmitItems(null);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_TOKEN') {
        setIdToken(null);
        setBootstrap(null);
        setAuthError('登入憑證已逾時，請重新登入學校 Google 帳號。');
      } else {
        window.alert(err instanceof Error ? err.message : '切換班級失敗，請稍後重試。');
      }
    } finally {
      setIsSwitchingClass(false);
    }
  };

  if (bootstrap.student.isAdmin && adminTab === 'dashboard') {
    return (
      <AdminDashboardView
        courseName={bootstrap.config.courseName}
        student={bootstrap.student}
        dashboard={adminDashboard}
        isLoading={isLoadingDashboard}
        isTogglingOpen={isTogglingOpen}
        isUpdatingActiveClass={isUpdatingActiveClass}
        errorMessage={dashboardError}
        adminTab={adminTab}
        onChangeAdminTab={handleChangeAdminTab}
        onRefresh={() => void loadAdminDashboard(idToken)}
        onToggleOpen={(next) => void handleToggleReviewOpen(next)}
        onChangeActiveClass={(cls) => void handleChangeActiveClass(cls)}
        onLogout={handleLogout}
      />
    );
  }

  if (bootstrap.hasSubmitted) {
    return (
      <SubmittedReceiptView
        config={bootstrap.config}
        student={bootstrap.student}
        groups={bootstrap.groups}
        classes={bootstrap.classes}
        selectedClass={bootstrap.selectedClass}
        isSwitchingClass={isSwitchingClass}
        onSwitchClass={
          bootstrap.student.isAdmin
            ? (cls) => void handleSwitchTestClass(cls)
            : undefined
        }
        requireComment={requireComment}
        submittedAt={bootstrap.submittedAt}
        myReviews={bootstrap.myReviews}
        adminTab={bootstrap.student.isAdmin ? adminTab : undefined}
        onChangeAdminTab={bootstrap.student.isAdmin ? handleChangeAdminTab : undefined}
        isResetting={isResetting}
        resetError={resetError}
        onResetTestSubmission={
          bootstrap.student.isAdmin ? handleResetTestSubmission : undefined
        }
        onLogout={handleLogout}
      />
    );
  }

  const isClosedForStudent =
    !bootstrap.student.isAdmin &&
    (!bootstrap.config.isOpen || bootstrap.isClassOpen === false);

  if (isClosedForStudent) {
    const classBlocked = bootstrap.config.isOpen && bootstrap.isClassOpen === false;
    return (
      <div className="min-h-screen bg-slate-50">
        <StudentHeaderBar
          courseName={bootstrap.config.courseName}
          student={bootstrap.student}
          onLogout={handleLogout}
        />
        <main className="mx-auto max-w-xl px-4 pt-12">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
              <Clock className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-slate-900">
              {classBlocked ? '目前尚未開放您所屬班級評分' : '目前尚未開放評分'}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {classBlocked
                ? `系統目前僅開放「${bootstrap.config.activeClass}」進行評分，您所屬班級為「${bootstrap.student.className || '甲班'}」。若有疑問，請聯繫授課教師。`
                : '授課教師目前尚未開啟互評表單或評分已截止。若有疑問，請聯繫授課教師確認設定。'}
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <>
      <PeerReviewForm
        config={bootstrap.config}
        student={bootstrap.student}
        groups={bootstrap.groups}
        classes={bootstrap.classes}
        selectedClass={bootstrap.selectedClass}
        isSwitchingClass={isSwitchingClass}
        onSwitchClass={
          bootstrap.student.isAdmin
            ? (cls) => void handleSwitchTestClass(cls)
            : undefined
        }
        requireComment={requireComment}
        adminTab={bootstrap.student.isAdmin ? adminTab : undefined}
        onChangeAdminTab={bootstrap.student.isAdmin ? handleChangeAdminTab : undefined}
        onLogout={handleLogout}
        onRequestConfirm={(items) => {
          setSubmitError(null);
          setPendingSubmitItems(items);
        }}
      />

      {pendingSubmitItems && (
        <SubmitConfirmModal
          items={pendingSubmitItems}
          requireComment={requireComment}
          isSubmitting={isSubmitting}
          submitError={submitError}
          onCancel={() => {
            if (!isSubmitting) {
              setPendingSubmitItems(null);
              setSubmitError(null);
            }
          }}
          onConfirm={handleConfirmSubmit}
        />
      )}
    </>
  );
}

export default App;
