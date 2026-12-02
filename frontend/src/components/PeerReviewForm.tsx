import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Lock,
  Send,
  Trash2,
} from 'lucide-react';
import type {
  AppConfig,
  DraftMap,
  GroupItem,
  StudentInfo,
  SubmitReviewItem,
} from '../types/review';
import { clearDrafts, loadDrafts, saveDrafts } from '../services/draftStorage';
import {
  MAX_COMMENT_LENGTH,
  formatGroupLabel,
  validateDraftEntry,
} from '../utils/validation';
import { StudentHeaderBar } from './StudentHeaderBar';

interface PeerReviewFormProps {
  config: AppConfig;
  student: StudentInfo;
  groups: GroupItem[];
  classes?: string[];
  selectedClass?: string;
  isSwitchingClass?: boolean;
  onSwitchClass?: (className: string) => void;
  requireComment: boolean;
  adminTab?: 'dashboard' | 'test';
  onChangeAdminTab?: (tab: 'dashboard' | 'test') => void;
  onLogout: () => void;
  onRequestConfirm: (items: SubmitReviewItem[]) => void;
}

export function PeerReviewForm({
  config,
  student,
  groups,
  classes,
  selectedClass,
  isSwitchingClass = false,
  onSwitchClass,
  requireComment,
  adminTab,
  onChangeAdminTab,
  onLogout,
  onRequestConfirm,
}: PeerReviewFormProps) {
  const activeClassKey = selectedClass || student.className || '甲班';
  const currentDraftScope = `${student.studentId}__${activeClassKey}`;

  const [draftState, setDraftState] = useState<{ scope: string; data: DraftMap }>(() => ({
    scope: currentDraftScope,
    data: loadDrafts(student.studentId, activeClassKey),
  }));
  const [touchedGroups, setTouchedGroups] = useState<Record<string, boolean>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [validationBanner, setValidationBanner] = useState<string | null>(null);

  const drafts = useMemo(() => {
    if (draftState.scope === currentDraftScope) {
      return draftState.data;
    }
    return loadDrafts(student.studentId, activeClassKey);
  }, [draftState, currentDraftScope, student.studentId, activeClassKey]);

  useEffect(() => {
    if (draftState.scope !== currentDraftScope) {
      setDraftState({
        scope: currentDraftScope,
        data: loadDrafts(student.studentId, activeClassKey),
      });
      setTouchedGroups({});
      setSubmitAttempted(false);
      setValidationBanner(null);
      return;
    }
    saveDrafts(student.studentId, draftState.data, activeClassKey);
  }, [draftState, currentDraftScope, student.studentId, activeClassKey]);

  const targetGroups = useMemo(
    () => groups.filter((g) => !g.isOwnGroup),
    [groups]
  );

  const validations = useMemo(() => {
    const map: Record<string, ReturnType<typeof validateDraftEntry>> = {};
    for (const g of targetGroups) {
      map[g.group] = validateDraftEntry(drafts[g.group], config, requireComment);
    }
    return map;
  }, [targetGroups, drafts, config, requireComment]);

  const completedCount = useMemo(
    () => targetGroups.filter((g) => validations[g.group]?.isComplete).length,
    [targetGroups, validations]
  );

  const totalTargets = targetGroups.length;
  const progressPct = totalTargets > 0 ? Math.round((completedCount / totalTargets) * 100) : 0;

  const updateField = (group: string, field: 'score' | 'comment', value: string) => {
    setValidationBanner(null);
    setDraftState((prev) => {
      const baseData =
        prev.scope === currentDraftScope
          ? prev.data
          : loadDrafts(student.studentId, activeClassKey);
      const current = baseData[group] ?? { score: '', comment: '' };
      return {
        scope: currentDraftScope,
        data: {
          ...baseData,
          [group]: {
            ...current,
            [field]: value,
          },
        },
      };
    });
  };

  const handleScoreInputChange = (group: string, raw: string) => {
    // 僅允許輸入數字（方便手機輸入與避免小數點/空白誤觸）
    const cleaned = raw.replace(/[^\d]/g, '').slice(0, 4);
    updateField(group, 'score', cleaned);
  };

  const markTouched = (group: string) => {
    setTouchedGroups((prev) => (prev[group] ? prev : { ...prev, [group]: true }));
  };

  const handleResetDrafts = () => {
    if (!window.confirm('確定要清除目前尚未送出的暫存草稿嗎？')) {
      return;
    }
    clearDrafts(student.studentId, activeClassKey);
    setDraftState({ scope: currentDraftScope, data: {} });
    setTouchedGroups({});
    setSubmitAttempted(false);
    setValidationBanner(null);
  };

  const handleReviewSubmitClick = () => {
    setSubmitAttempted(true);

    const itemsToSubmit: SubmitReviewItem[] = [];
    const invalidGroups: string[] = [];

    for (const g of targetGroups) {
      const v = validations[g.group];
      const hasAnyInput = !v.isEmpty;

      if (config.requireAllGroups) {
        if (!v.isComplete || v.parsedScore === null) {
          invalidGroups.push(g.group);
        } else {
          itemsToSubmit.push({
            targetGroup: g.group,
            score: v.parsedScore,
            comment: requireComment ? v.trimmedComment : '',
          });
        }
      } else if (hasAnyInput) {
        if (!v.isComplete || v.parsedScore === null) {
          invalidGroups.push(g.group);
        } else {
          itemsToSubmit.push({
            targetGroup: g.group,
            score: v.parsedScore,
            comment: requireComment ? v.trimmedComment : '',
          });
        }
      }
    }

    if (invalidGroups.length > 0) {
      setValidationBanner(
        `尚有 ${invalidGroups.length} 個組別未完成或${requireComment ? '內容格式不符' : '分數格式不符'}，已為您標記並捲動至第一個待處理組別。`
      );
      const firstEl = document.getElementById(`group-card-${invalidGroups[0]}`);
      firstEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    if (itemsToSubmit.length === 0) {
      setValidationBanner('請至少填寫一個組別的評分後再送出。');
      return;
    }

    setValidationBanner(null);
    onRequestConfirm(itemsToSubmit);
  };

  const hasAnyDraft = Object.values(drafts).some(
    (d) => d.score.trim() !== '' || (requireComment && d.comment.trim() !== '')
  );

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      <StudentHeaderBar
        courseName={config.courseName}
        student={student}
        adminTab={adminTab}
        onChangeAdminTab={onChangeAdminTab}
        onLogout={onLogout}
      >
        <div className="mt-3">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>
              評分進度：
              <strong className="font-semibold tabular-nums text-slate-900">
                {completedCount} / {totalTargets}
              </strong>{' '}
              組
            </span>
            <span className="tabular-nums text-slate-500">
              草稿自動暫存中 · {progressPct}%
            </span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-indigo-600 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </StudentHeaderBar>

      <main className="mx-auto max-w-4xl space-y-4 px-4 pt-5">
        {student.isAdmin && (
          <div className="flex items-start gap-3 rounded-xl border border-purple-200 bg-purple-50 p-3.5 text-xs leading-relaxed text-purple-950 sm:text-sm">
            <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-purple-600" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                管理者評分／測試模式（目前班級：{activeClassKey}
                {!config.isOpen ? ' · 目前尚未對學生開放' : ''}）
              </p>
              <p className="mt-0.5 text-purple-800">
                您可以針對「{activeClassKey}」完整填寫並送出全部 {totalTargets} 組評分；送出後亦可於結果頁清除您的測試紀錄。
              </p>
              {classes && classes.length > 0 && onSwitchClass && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-purple-900">切換評分班級：</span>
                  {classes.map((cls) => (
                    <button
                      key={cls}
                      type="button"
                      disabled={isSwitchingClass}
                      onClick={() => onSwitchClass(cls)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition disabled:opacity-60 ${
                        cls === activeClassKey
                          ? 'bg-purple-600 text-white shadow-sm'
                          : 'border border-purple-200 bg-white text-purple-800 hover:bg-purple-100'
                      }`}
                    >
                      {cls}
                    </button>
                  ))}
                  {isSwitchingClass && (
                    <span className="inline-flex items-center gap-1 text-xs text-purple-700">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      切換中…
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-900 sm:text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">每位同學僅限繳交一次</p>
            <p className="mt-0.5 text-amber-800">
              請填寫{student.isAdmin ? '全部' : '其餘'} {totalTargets} 個組別的分數（
              {config.minScore}–{config.maxScore} 整數）
              {requireComment ? '與評語' : ''}。確認送出後將永久鎖定，無法再修改或重複提交。
            </p>
          </div>
        </div>

        {!student.isAdmin && groups.some((g) => g.isOwnGroup) && (
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-100/80 px-4 py-3 text-sm text-slate-600">
            <div className="flex items-center gap-2 font-medium text-slate-700">
              <Lock className="h-4 w-4 text-slate-500" />
              <span>{formatGroupLabel(student.group)}（本組）</span>
            </div>
            <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-700">
              不開放評分
            </span>
          </div>
        )}

        {validationBanner && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
          >
            {validationBanner}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {targetGroups.map((item) => {
            const entry = drafts[item.group] ?? { score: '', comment: '' };
            const v = validations[item.group];
            const showErrors = submitAttempted || Boolean(touchedGroups[item.group]);
            const hasVisibleError =
              showErrors &&
              (config.requireAllGroups || !v.isEmpty) &&
              (!v.isComplete || v.scoreError !== null || v.commentError !== null);

            const sliderVal =
              v.parsedScore !== null
                ? v.parsedScore
                : Math.round((config.minScore + config.maxScore) / 2);

            return (
              <section
                key={item.group}
                id={`group-card-${item.group}`}
                className={`rounded-2xl border bg-white p-4 shadow-sm transition ${
                  hasVisibleError
                    ? 'border-rose-300 ring-1 ring-rose-200'
                    : v.isComplete
                      ? 'border-emerald-200'
                      : 'border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900">
                    {formatGroupLabel(item.group)}
                  </h2>

                  {v.isComplete ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span className="tabular-nums">{v.parsedScore} 分</span>
                    </span>
                  ) : hasVisibleError ? (
                    <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-200">
                      待完成
                    </span>
                  ) : (
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                      未填寫
                    </span>
                  )}
                </div>

                <div className="mt-3">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`score-${item.group}`}
                      className="text-xs font-semibold text-slate-700"
                    >
                      分數（{config.minScore}～{config.maxScore} 整數）
                      <span className="ml-0.5 text-rose-500">*</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id={`score-${item.group}`}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder={`${config.minScore}-${config.maxScore}`}
                        value={entry.score}
                        onChange={(e) => handleScoreInputChange(item.group, e.target.value)}
                        onBlur={() => markTouched(item.group)}
                        className={`w-20 rounded-lg border px-2.5 py-1.5 text-right text-sm font-semibold tabular-nums outline-none transition focus:ring-2 ${
                          hasVisibleError && v.scoreError
                            ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-200'
                            : 'border-slate-300 focus:border-indigo-500 focus:ring-indigo-200'
                        }`}
                      />
                      <span className="text-xs text-slate-500">分</span>
                    </div>
                  </div>

                  <input
                    type="range"
                    aria-label={`${formatGroupLabel(item.group)} 分數滑桿`}
                    min={config.minScore}
                    max={config.maxScore}
                    step={1}
                    value={sliderVal}
                    onChange={(e) => {
                      markTouched(item.group);
                      updateField(item.group, 'score', e.target.value);
                    }}
                    className="mt-2.5 h-2 w-full cursor-pointer accent-indigo-600"
                  />

                  {hasVisibleError && v.scoreError && (
                    <p className="mt-1 text-xs font-medium text-rose-600">{v.scoreError}</p>
                  )}
                </div>

                {requireComment && (
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor={`comment-${item.group}`}
                        className="font-semibold text-slate-700"
                      >
                        評語
                        <span className="ml-0.5 text-rose-500">*</span>
                        {config.minCommentLen > 1 && (
                          <span className="ml-1 font-normal text-slate-500">
                            （至少 {config.minCommentLen} 字）
                          </span>
                        )}
                      </label>
                      <span className="tabular-nums text-[11px] text-slate-400">
                        {entry.comment.length} / {MAX_COMMENT_LENGTH}
                      </span>
                    </div>

                    <textarea
                      id={`comment-${item.group}`}
                      rows={2}
                      maxLength={MAX_COMMENT_LENGTH}
                      placeholder="寫下對這組的優點、建議或提問…"
                      value={entry.comment}
                      onChange={(e) => updateField(item.group, 'comment', e.target.value)}
                      onBlur={() => markTouched(item.group)}
                      className={`mt-1.5 w-full resize-y rounded-lg border px-3 py-2 text-sm leading-relaxed outline-none transition focus:ring-2 ${
                        hasVisibleError && v.commentError
                          ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-200'
                          : 'border-slate-300 focus:border-indigo-500 focus:ring-indigo-200'
                      }`}
                    />

                    {hasVisibleError && v.commentError && (
                      <p className="mt-1 text-xs font-medium text-rose-600">{v.commentError}</p>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </main>

      <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="text-xs text-slate-600 sm:text-sm">
              {completedCount === totalTargets ? (
                <span className="font-semibold text-emerald-700">
                  全部 {totalTargets} 組已填妥
                </span>
              ) : (
                <span>
                  尚餘{' '}
                  <strong className="font-semibold tabular-nums text-slate-900">
                    {totalTargets - completedCount}
                  </strong>{' '}
                  組未完成
                </span>
              )}
            </div>

            {hasAnyDraft && (
              <button
                type="button"
                onClick={handleResetDrafts}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">清除草稿</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleReviewSubmitClick}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 active:bg-indigo-800"
          >
            <Send className="h-4 w-4" />
            <span>檢視並繳交（僅限一次）</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
