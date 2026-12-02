import { BarChart3, FlaskConical, LogOut, UserCheck } from 'lucide-react';
import type { StudentInfo } from '../types/review';
import { formatGroupLabel } from '../utils/validation';

interface StudentHeaderBarProps {
  courseName: string;
  student: StudentInfo;
  adminTab?: 'dashboard' | 'test';
  onChangeAdminTab?: (tab: 'dashboard' | 'test') => void;
  onLogout: () => void;
  children?: React.ReactNode;
}

export function StudentHeaderBar({
  courseName,
  student,
  adminTab,
  onChangeAdminTab,
  onLogout,
  children,
}: StudentHeaderBarProps) {
  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto max-w-4xl px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold text-slate-900 sm:text-lg">
              {courseName}
            </h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 sm:text-sm">
              <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                <UserCheck className="h-3.5 w-3.5 text-indigo-600" />
                {student.name}（{student.studentId}）
              </span>
              {student.isAdmin ? (
                <span className="inline-flex items-center rounded-full bg-purple-50 px-2 py-0.5 text-xs font-semibold text-purple-700 ring-1 ring-inset ring-purple-200">
                  管理者{adminTab === 'test' && student.className ? ` · ${student.className}` : ''}
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">
                  所屬：{student.className ? `${student.className} · ` : ''}
                  {formatGroupLabel(student.group)}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {student.isAdmin && onChangeAdminTab && adminTab && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => onChangeAdminTab('dashboard')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    adminTab === 'dashboard'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  管理總覽
                </button>
                <button
                  type="button"
                  onClick={() => onChangeAdminTab('test')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    adminTab === 'test'
                      ? 'bg-white text-purple-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FlaskConical className="h-3.5 w-3.5" />
                  評分
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 active:bg-slate-100 sm:text-sm"
            >
              <LogOut className="h-3.5 w-3.5" />
              切換帳號
            </button>
          </div>
        </div>

        {children}
      </div>
    </header>
  );
}
