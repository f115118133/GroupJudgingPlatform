import { useEffect } from 'react';
import { AlertCircle, AlertTriangle, Loader2, Lock, X } from 'lucide-react';
import type { SubmitReviewItem } from '../types/review';
import { formatGroupLabel } from '../utils/validation';

interface SubmitConfirmModalProps {
  items: SubmitReviewItem[];
  requireComment: boolean;
  isSubmitting: boolean;
  submitError: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function SubmitConfirmModal({
  items,
  requireComment,
  isSubmitting,
  submitError,
  onCancel,
  onConfirm,
}: SubmitConfirmModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSubmitting, onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 id="confirm-modal-title" className="text-lg font-bold text-slate-900">
            確認最終評分內容
          </h2>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            aria-label="關閉確認視窗"
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-900 sm:text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <strong>注意：每位同學僅限繳交一次！</strong>
              按下「確認永久繳交」後，您的{requireComment ? '分數與評語' : '分數'}
              將立即寫入試算表並永久鎖定，無法修改或重填。
            </div>
          </div>

          {submitError && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {items.map((item) => (
              <div
                key={item.targetGroup}
                className={`flex flex-col gap-1 px-4 py-3 sm:flex-row sm:justify-between sm:gap-4 ${
                  requireComment ? 'sm:items-start' : 'sm:items-center'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-900">
                    {formatGroupLabel(item.targetGroup)}
                  </div>
                  {requireComment && (
                    <p className="mt-0.5 break-words text-xs leading-relaxed text-slate-600 sm:text-sm">
                      {item.comment}
                    </p>
                  )}
                </div>
                <div className="shrink-0 self-start rounded-lg bg-indigo-50 px-2.5 py-1 text-sm font-bold tabular-nums text-indigo-700">
                  {item.score} 分
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
          >
            返回修改
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirm}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                正在永久寫入…
              </>
            ) : (
              <>
                <Lock className="h-4 w-4" />
                確認永久繳交（共 {items.length} 組）
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
