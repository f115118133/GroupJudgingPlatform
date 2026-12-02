import { useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Eye,
  EyeOff,
  FlaskConical,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Unlock,
  Users,
} from 'lucide-react';
import type { AdminDashboardData, StudentInfo } from '../types/review';
import { formatDateTime, formatGroupLabel } from '../utils/validation';
import { StudentHeaderBar } from './StudentHeaderBar';

interface AdminDashboardViewProps {
  courseName: string;
  student: StudentInfo;
  dashboard: AdminDashboardData | null;
  isLoading: boolean;
  isTogglingOpen: boolean;
  isUpdatingActiveClass: boolean;
  errorMessage: string | null;
  adminTab: 'dashboard' | 'test';
  onChangeAdminTab: (tab: 'dashboard' | 'test') => void;
  onRefresh: () => void;
  onToggleOpen: (nextIsOpen: boolean) => void;
  onChangeActiveClass: (activeClass: string) => void;
  onLogout: () => void;
}

type SubTab = 'groups' | 'students';
type StudentFilter = 'all' | 'pending' | 'submitted';

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value == null ? '' : String(value);
  const safe = /^[\t\r\n=+\-@]|^\s+[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | null>>) {
  const lines = [
    headers.map((h) => escapeCsvCell(h)).join(','),
    ...rows.map((r) => r.map((cell) => escapeCsvCell(cell)).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function AdminDashboardView({
  courseName,
  student,
  dashboard,
  isLoading,
  isTogglingOpen,
  isUpdatingActiveClass,
  errorMessage,
  adminTab,
  onChangeAdminTab,
  onRefresh,
  onToggleOpen,
  onChangeActiveClass,
  onLogout,
}: AdminDashboardViewProps) {
  const [subTab, setSubTab] = useState<SubTab>('groups');
  const [anonymousMode, setAnonymousMode] = useState(true);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [studentFilter, setStudentFilter] = useState<StudentFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('');

  const availableClasses = useMemo(() => {
    if (dashboard?.classes && dashboard.classes.length > 0) {
      return dashboard.classes;
    }
    return ['甲班'];
  }, [dashboard]);

  const effectiveClassView = useMemo(() => {
    if (selectedClassFilter === 'ALL') return 'ALL';
    if (selectedClassFilter && availableClasses.includes(selectedClassFilter)) {
      return selectedClassFilter;
    }
    const configuredActive = dashboard?.config.activeClass;
    if (
      configuredActive &&
      configuredActive !== 'ALL' &&
      availableClasses.includes(configuredActive)
    ) {
      return configuredActive;
    }
    return availableClasses[0] || '甲班';
  }, [selectedClassFilter, availableClasses, dashboard]);

  const classStudents = useMemo(() => {
    if (!dashboard) return [];
    if (effectiveClassView === 'ALL') return dashboard.students;
    return dashboard.students.filter(
      (st) => (st.className || '甲班') === effectiveClassView
    );
  }, [dashboard, effectiveClassView]);

  const classGroups = useMemo(() => {
    if (!dashboard) return [];
    if (effectiveClassView === 'ALL') return dashboard.groupSummaries;
    return dashboard.groupSummaries.filter(
      (g) => (g.className || '甲班') === effectiveClassView
    );
  }, [dashboard, effectiveClassView]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classStudents.filter((st) => {
      if (studentFilter === 'submitted' && !st.hasSubmitted) return false;
      if (studentFilter === 'pending' && st.hasSubmitted) return false;
      if (!q) return true;
      return (
        (st.className || '甲班').toLowerCase().includes(q) ||
        st.studentId.toLowerCase().includes(q) ||
        st.name.toLowerCase().includes(q) ||
        st.group.toLowerCase().includes(q) ||
        formatGroupLabel(st.group).toLowerCase().includes(q)
      );
    });
  }, [classStudents, studentFilter, searchQuery]);

  const getGroupKey = (className: string | undefined, group: string) =>
    `${className || '甲班'}__${group}`;

  const toggleGroup = (groupKey: string) => {
    setExpandedGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
  };

  const allExpanded = useMemo(() => {
    if (classGroups.length === 0) return false;
    return classGroups.every((g) =>
      Boolean(expandedGroups[getGroupKey(g.className, g.group)])
    );
  }, [classGroups, expandedGroups]);

  const toggleExpandAll = () => {
    const nextState = !allExpanded;
    const nextMap: Record<string, boolean> = { ...expandedGroups };
    for (const g of classGroups) {
      nextMap[getGroupKey(g.className, g.group)] = nextState;
    }
    setExpandedGroups(nextMap);
  };

  const handleExportSummaryCsv = () => {
    if (!dashboard) return;
    const prefix = effectiveClassView === 'ALL' ? '全部班級' : effectiveClassView;
    downloadCsv(
      `${prefix}_各組互評成績統計.csv`,
      ['班級', '組別', '組員', '有效評分數', '平均分數', '最高分', '最低分'],
      classGroups.map((g) => [
        g.className || '甲班',
        g.group,
        g.members.join('、'),
        g.reviewCount,
        g.averageScore ?? '-',
        g.maxScore ?? '-',
        g.minScore ?? '-',
      ])
    );
  };

  const handleExportFeedbackCsv = () => {
    if (!dashboard) return;
    const prefix = effectiveClassView === 'ALL' ? '全部班級' : effectiveClassView;
    const rows: Array<Array<string | number | null>> = [];
    for (const g of classGroups) {
      for (const r of g.reviews) {
        rows.push([g.className || '甲班', g.group, r.score, r.comment]);
      }
    }
    downloadCsv(
      `${prefix}_各組匿名評語明細.csv`,
      ['班級', '受評組別', '分數', '評語'],
      rows
    );
  };

  const totalStudentsCount = classStudents.length;
  const submittedStudentsCount = useMemo(
    () => classStudents.filter((st) => st.hasSubmitted).length,
    [classStudents]
  );
  const pendingCount = Math.max(0, totalStudentsCount - submittedStudentsCount);
  const completionPct =
    totalStudentsCount > 0
      ? Math.round((submittedStudentsCount / totalStudentsCount) * 100)
      : 0;
  const totalGroupsCount = classGroups.length;
  const totalReviewsCount = useMemo(
    () => classGroups.reduce((sum, g) => sum + g.reviewCount, 0),
    [classGroups]
  );
  const adminTestReviewsCount = useMemo(
    () =>
      classGroups.reduce(
        (sum, g) => sum + g.reviews.filter((r) => r.isAdminTest).length,
        0
      ),
    [classGroups]
  );
  const configuredActiveClass = dashboard?.config.activeClass || 'ALL';

  return (
    <div className="min-h-screen bg-slate-50 pb-14">
      <StudentHeaderBar
        courseName={courseName}
        student={student}
        adminTab={adminTab}
        onChangeAdminTab={onChangeAdminTab}
        onLogout={onLogout}
      />

      <main className="mx-auto max-w-4xl space-y-5 px-4 pt-5">
        {isLoading && !dashboard ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center shadow-sm">
            <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
            <p className="mt-3 text-sm font-medium text-slate-600">
              正在從試算表讀取最新繳交狀況與各組評分…
            </p>
          </div>
        ) : errorMessage && !dashboard ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-rose-600" />
            <p className="mt-2 text-sm font-semibold text-rose-900">{errorMessage}</p>
            <button
              type="button"
              onClick={onRefresh}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-700"
            >
              <RefreshCw className="h-4 w-4" />
              重新載入
            </button>
          </div>
        ) : dashboard ? (
          <>
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm">
              <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                    dashboard.config.isOpen
                      ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                      : 'bg-slate-100 text-slate-700 ring-slate-200'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      dashboard.config.isOpen ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  {dashboard.config.isOpen ? '學生評分開放中' : '目前已關閉學生填寫'}
                </span>

                <button
                  type="button"
                  disabled={isTogglingOpen || isLoading || isUpdatingActiveClass}
                  onClick={() => onToggleOpen(!dashboard.config.isOpen)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold shadow-sm transition disabled:opacity-60 ${
                    dashboard.config.isOpen
                      ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                      : 'bg-emerald-600 text-white hover:bg-emerald-700'
                  }`}
                >
                  {isTogglingOpen ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      切換中…
                    </>
                  ) : dashboard.config.isOpen ? (
                    <>
                      <Lock className="h-3.5 w-3.5" />
                      關閉問卷填寫
                    </>
                  ) : (
                    <>
                      <Unlock className="h-3.5 w-3.5" />
                      開啟問卷填寫
                    </>
                  )}
                </button>

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                  <span className="font-medium">開放班級：</span>
                  <select
                    aria-label="開放評分班級"
                    value={configuredActiveClass}
                    disabled={isUpdatingActiveClass || isLoading || isTogglingOpen}
                    onChange={(e) => onChangeActiveClass(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:opacity-60"
                  >
                    <option value="ALL">全部班級</option>
                    {availableClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        僅限 {cls}
                      </option>
                    ))}
                  </select>
                </label>

                <span className="text-xs text-slate-500">
                  更新時間：{formatDateTime(dashboard.generatedAt)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isLoading || isTogglingOpen || isUpdatingActiveClass}
                  onClick={onRefresh}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                  重新整理
                </button>
                <button
                  type="button"
                  onClick={handleExportSummaryCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  匯出統計 CSV
                </button>
                <button
                  type="button"
                  onClick={handleExportFeedbackCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  匯出匿名評語
                </button>
              </div>
            </section>

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{errorMessage}</span>
              </div>
            )}

            {adminTestReviewsCount > 0 && (
              <div className="flex items-start gap-2.5 rounded-xl border border-purple-200 bg-purple-50 p-3.5 text-xs leading-relaxed text-purple-950 sm:text-sm">
                <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-purple-600" />
                <div>
                  目前評分表內含{' '}
                  <strong className="font-semibold">{adminTestReviewsCount}</strong>{' '}
                  筆管理者測試評分（已列於下方各組統計供檢查，未計入學生繳交人數）。若需清除測試資料，請切至上方「
                  <button
                    type="button"
                    onClick={() => onChangeAdminTab('test')}
                    className="font-semibold underline underline-offset-2 hover:text-purple-700"
                  >
                    評分
                  </button>
                  」進行清除。
                </div>
              </div>
            )}

            <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
              <span className="text-xs font-semibold text-slate-600 sm:text-sm">
                檢視班級統計：
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {availableClasses.map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => setSelectedClassFilter(cls)}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold transition sm:text-sm ${
                      effectiveClassView === cls
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {cls}
                  </button>
                ))}
                {availableClasses.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setSelectedClassFilter('ALL')}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold transition sm:text-sm ${
                      effectiveClassView === 'ALL'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    全部班級
                  </button>
                )}
              </div>
            </section>

            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-xs font-medium text-slate-500">已繳交學生</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold tabular-nums text-emerald-700">
                    {submittedStudentsCount}
                  </span>
                  <span className="text-xs font-medium tabular-nums text-slate-500">
                    / {totalStudentsCount} 人（{completionPct}%）
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-xs font-medium text-slate-500">尚未繳交</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold tabular-nums text-amber-600">
                    {pendingCount}
                  </span>
                  <span className="text-xs font-medium text-slate-500">人</span>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-xs font-medium text-slate-500">分組組數</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold tabular-nums text-slate-900">
                    {totalGroupsCount}
                  </span>
                  <span className="text-xs font-medium text-slate-500">組</span>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-xs font-medium text-slate-500">累積評分筆數</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold tabular-nums text-indigo-600">
                    {totalReviewsCount}
                  </span>
                  <span className="text-xs font-medium text-slate-500">筆</span>
                </div>
              </div>
            </section>

            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSubTab('groups')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
                      subTab === 'groups'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-200/70'
                    }`}
                  >
                    <BarChart3 className="h-4 w-4" />
                    各組評分統計（{classGroups.length}）
                  </button>

                  <button
                    type="button"
                    onClick={() => setSubTab('students')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
                      subTab === 'students'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-200/70'
                    }`}
                  >
                    <Users className="h-4 w-4" />
                    學生繳交狀況（{submittedStudentsCount}/{totalStudentsCount}）
                  </button>
                </div>

                {subTab === 'groups' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAnonymousMode((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                        anonymousMode
                          ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {anonymousMode ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          匿名顯示中
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" />
                          實名顯示中
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={toggleExpandAll}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                    >
                      {allExpanded ? '全部收合' : '全部展開'}
                    </button>
                  </div>
                )}
              </div>

              {subTab === 'groups' ? (
                <div className="divide-y divide-slate-100">
                  {classGroups.map((g) => {
                    const groupKey = getGroupKey(g.className, g.group);
                    const isExpanded = Boolean(expandedGroups[groupKey]);
                    return (
                      <div key={groupKey}>
                        <button
                          type="button"
                          onClick={() => toggleGroup(groupKey)}
                          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {effectiveClassView === 'ALL' && availableClasses.length > 1 && (
                                <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-xs font-semibold text-indigo-700">
                                  {g.className || '甲班'}
                                </span>
                              )}
                              <span className="text-sm font-bold text-slate-900 sm:text-base">
                                {formatGroupLabel(g.group)}
                              </span>
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium tabular-nums text-slate-600">
                                {g.reviewCount} 筆評分
                              </span>
                            </div>
                            {g.members.length > 0 && (
                              <p className="mt-0.5 truncate text-xs text-slate-500">
                                組員：{g.members.join('、')}
                              </p>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-3">
                            <div className="text-right">
                              <div className="text-sm font-bold tabular-nums text-indigo-700 sm:text-base">
                                {g.averageScore !== null ? `${g.averageScore} 分` : '尚無評分'}
                              </div>
                              {g.minScore !== null && g.maxScore !== null && (
                                <div className="text-[11px] tabular-nums text-slate-500">
                                  區間 {g.minScore}～{g.maxScore}
                                </div>
                              )}
                            </div>
                            {isExpanded ? (
                              <ChevronUp className="h-4 w-4 text-slate-400" />
                            ) : (
                              <ChevronDown className="h-4 w-4 text-slate-400" />
                            )}
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3">
                            {g.reviews.length === 0 ? (
                              <p className="text-xs text-slate-500">目前尚未收到任何評分。</p>
                            ) : (
                              <div className="space-y-2">
                                {g.reviews.map((r, idx) => (
                                  <div
                                    key={`${r.reviewerId}-${idx}`}
                                    className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                        {anonymousMode ? (
                                          <span>匿名評分 #{idx + 1}</span>
                                        ) : (
                                          <span className="font-medium text-slate-700">
                                            {r.isAdminTest
                                              ? `${r.reviewerName}（${r.reviewerId}）`
                                              : `${formatGroupLabel(r.reviewerGroup)} · ${r.reviewerName}（${r.reviewerId}）`}
                                          </span>
                                        )}
                                        {r.isAdminTest && (
                                          <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-700">
                                            管理者測試
                                          </span>
                                        )}
                                        <span>· {formatDateTime(r.submittedAt)}</span>
                                      </div>
                                      <p className="mt-1 break-words text-sm leading-relaxed text-slate-700">
                                        {r.comment ? r.comment : '（未填寫評語）'}
                                      </p>
                                    </div>
                                    <div className="shrink-0 self-start rounded-lg bg-indigo-50 px-2.5 py-1 text-sm font-bold tabular-nums text-indigo-700">
                                      {r.score} 分
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div>
                  <div className="flex flex-col gap-2.5 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'all', label: `全部 (${totalStudentsCount})` },
                          { id: 'pending', label: `未繳交 (${pendingCount})` },
                          {
                            id: 'submitted',
                            label: `已繳交 (${submittedStudentsCount})`,
                          },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setStudentFilter(opt.id)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                            studentFilter === opt.id
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="搜尋組別、學號或姓名…"
                        className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-xs outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 sm:w-56"
                      />
                    </div>
                  </div>

                  {filteredStudents.length === 0 ? (
                    <div className="px-4 py-10 text-center text-sm text-slate-500">
                      沒有符合條件的學生資料。
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs sm:text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                          <tr>
                            <th className="px-4 py-2.5">班級</th>
                            <th className="px-4 py-2.5">組別</th>
                            <th className="px-4 py-2.5">學號</th>
                            <th className="px-4 py-2.5">姓名</th>
                            <th className="px-4 py-2.5">繳交狀態</th>
                            <th className="px-4 py-2.5">繳交時間</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredStudents.map((st) => (
                            <tr
                              key={`${st.className || '甲班'}-${st.studentId}`}
                              className="hover:bg-slate-50/70"
                            >
                              <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-700">
                                {st.className || '甲班'}
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-700">
                                {formatGroupLabel(st.group)}
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-slate-700 sm:text-sm">
                                {st.studentId}
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-900">
                                {st.name}
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5">
                                {st.hasSubmitted ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    已繳交
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">
                                    <Clock className="h-3.5 w-3.5" />
                                    未繳交
                                  </span>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5 text-xs text-slate-500">
                                {st.hasSubmitted ? formatDateTime(st.submittedAt) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </section>
          </>
        ) : null}
      </main>
    </div>
  );
}
