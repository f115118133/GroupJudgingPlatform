import { AlertCircle, CheckCircle2, Loader2, Lock, RotateCcw } from 'lucide-react';
import type {
  AppConfig,
  GroupItem,
  MyReviewsMap,
  StudentInfo,
} from '../types/review';
import { formatDateTime, formatGroupLabel } from '../utils/validation';
import { StudentHeaderBar } from './StudentHeaderBar';

interface SubmittedReceiptViewProps {
  config: AppConfig;
  student: StudentInfo;
  groups: GroupItem[];
  classes?: string[];
  selectedClass?: string;
  isSwitchingClass?: boolean;
  onSwitchClass?: (className: string) => void;
  requireComment: boolean;
  submittedAt: string | null;
  myReviews: MyReviewsMap;
  adminTab?: 'dashboard' | 'test';
  onChangeAdminTab?: (tab: 'dashboard' | 'test') => void;
  isResetting?: boolean;
  resetError?: string | null;
  onResetTestSubmission?: () => void;
  onLogout: () => void;
}

export function SubmittedReceiptView({
  config,
  student,
  groups,
  classes,
  selectedClass,
  isSwitchingClass = false,
  onSwitchClass,
  requireComment,
  submittedAt,
  myReviews,
  adminTab,
  onChangeAdminTab,
  isResetting = false,
  resetError = null,
  onResetTestSubmission,
  onLogout,
}: SubmittedReceiptViewProps) {
  const activeClassLabel = selectedClass || student.className;
  const reviewedEntries = groups
    .filter((g) => !g.isOwnGroup && myReviews[g.group])
    .map((g) => ({
      group: g.group,
      record: myReviews[g.group],
    }));

  const handleResetClick = () => {
    if (!onResetTestSubmission || isResetting) return;
    if (
      !window.confirm(
        `確定要清除您在「${activeClassLabel || '目前班級'}」的管理者測試評分紀錄，並重新進行測試嗎？\n（此動作只會刪除您個人帳號在該班級的測試資料）`
      )
    ) {
      return;
    }
    onResetTestSubmission();
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      <StudentHeaderBar
        courseName={config.courseName}
        student={student}
        adminTab={adminTab}
        onChangeAdminTab={onChangeAdminTab}
        onLogout={onLogout}
      />

      <main className="mx-auto max-w-4xl space-y-5 px-4 pt-6">
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold">
                已完成同儕互評繳交{activeClassLabel ? `（${activeClassLabel}）` : ''}
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-emerald-900">
                系統已收到您的評分資料（共 {reviewedEntries.length}{' '}
                組）。每位同學僅限繳交一次，目前紀錄已鎖定供唯讀檢視。
              </p>
              {student.isAdmin && classes && classes.length > 1 && onSwitchClass && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-emerald-900">切換班級：</span>
                  {classes.map((cls) => (
                    <button
                      key={cls}
                      type="button"
                      disabled={isSwitchingClass}
                      onClick={() => onSwitchClass(cls)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition disabled:opacity-60 ${
                        cls === activeClassLabel
                          ? 'bg-emerald-700 text-white shadow-sm'
                          : 'border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100'
                      }`}
                    >
                      {cls}
                    </button>
                  ))}
                  {isSwitchingClass && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-700" />
                  )}
                </div>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 px-3 py-1 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200">
                  <Lock className="h-3.5 w-3.5" />
                  繳交時間：{formatDateTime(submittedAt)}
                </div>

                {student.isAdmin && onResetTestSubmission && (
                  <button
                    type="button"
                    disabled={isResetting}
                    onClick={handleResetClick}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-purple-700 disabled:opacity-60"
                  >
                    {isResetting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        正在清除測試紀錄…
                      </>
                    ) : (
                      <>
                        <RotateCcw className="h-3.5 w-3.5" />
                        清除測試紀錄並重新測試
                      </>
                    )}
                  </button>
                )}
              </div>

              {resetError && (
                <div
                  role="alert"
                  className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 sm:text-sm"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span>{resetError}</span>
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-bold text-slate-900 sm:text-base">
              您的已繳交評分明細（唯讀）
            </h3>
          </div>

          <div className="divide-y divide-slate-100">
            {reviewedEntries.map(({ group, record }) => {
              const showComment = requireComment || Boolean(record.comment);
              return (
                <div
                  key={group}
                  className={`flex flex-col gap-2 px-5 py-4 sm:flex-row sm:justify-between sm:gap-4 ${
                    showComment ? 'sm:items-start' : 'sm:items-center'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900">
                      {formatGroupLabel(group)}
                    </div>
                    {showComment && (
                      <p className="mt-1 break-words text-sm leading-relaxed text-slate-600">
                        {record.comment ? record.comment : '（未填寫評語）'}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 self-start rounded-xl bg-slate-100 px-3 py-1.5 text-sm font-bold tabular-nums text-slate-800">
                    {record.score} 分
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
