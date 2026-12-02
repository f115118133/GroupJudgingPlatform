import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import { getEnvConfig } from '../services/api';

interface LoginViewProps {
  isAuthenticating: boolean;
  errorMessage: string | null;
  onTokenReceived: (idToken: string) => void;
}

export function LoginView({
  isAuthenticating,
  errorMessage,
  onTokenReceived,
}: LoginViewProps) {
  const buttonContainerRef = useRef<HTMLDivElement | null>(null);
  const callbackRef = useRef(onTokenReceived);
  callbackRef.current = onTokenReceived;

  const [gsiStatus, setGsiStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const env = getEnvConfig();
  const missingConfig = !env.googleClientId || !env.gasWebAppUrl;

  useEffect(() => {
    if (!env.googleClientId) {
      setGsiStatus('unavailable');
      return;
    }

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 80; // 8 秒

    const tryInitGsi = () => {
      if (cancelled) return true;
      const gsi = window.google?.accounts?.id;
      const container = buttonContainerRef.current;
      if (!gsi || !container) return false;

      gsi.initialize({
        client_id: env.googleClientId,
        hosted_domain: 'nkust.edu.tw',
        auto_select: false,
        callback: (res) => {
          if (res.credential) {
            callbackRef.current(res.credential);
          }
        },
      });

      container.innerHTML = '';
      gsi.renderButton(container, {
        theme: 'outline',
        size: 'large',
        type: 'standard',
        text: 'signin_with',
        shape: 'rectangular',
        logo_alignment: 'left',
        width: 300,
        locale: 'zh_TW',
      });

      setGsiStatus('ready');
      return true;
    };

    if (tryInitGsi()) {
      return () => {
        cancelled = true;
      };
    }

    const timer = window.setInterval(() => {
      attempts += 1;
      if (tryInitGsi()) {
        window.clearInterval(timer);
      } else if (attempts >= maxAttempts) {
        window.clearInterval(timer);
        if (!cancelled) {
          setGsiStatus('unavailable');
        }
      }
    }, 100);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [env.googleClientId]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-b from-slate-50 to-indigo-50/40 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-2 text-indigo-600">
          <ShieldCheck className="h-6 w-6" />
          <span className="text-xs font-semibold uppercase tracking-wider">
            NKUST Peer Review
          </span>
        </div>

        <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
          課堂分組同儕互評系統
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
          請使用高科大 Google 學校信箱登入，系統將自動核對您的學號與所屬組別。
        </p>

        <ul className="mt-5 space-y-2.5 rounded-xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-700 ring-1 ring-slate-200/70 sm:text-sm">
          <li className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
            <span>
              限用 <strong className="font-semibold text-slate-900">@nkust.edu.tw</strong>{' '}
              帳號登入驗證
            </span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
            <span>系統自動排除本組，僅開放評分其他組別</span>
          </li>
          <li className="flex items-start gap-2">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <strong className="font-semibold text-amber-900">
                每位同學僅限繳交一次
              </strong>
              ，送出後將永久鎖定無法修改
            </span>
          </li>
        </ul>

        {errorMessage && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <div className="leading-relaxed">{errorMessage}</div>
          </div>
        )}

        {missingConfig ? (
          <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
            <p className="font-semibold">系統尚未完成環境變數設定</p>
            <p className="mt-1">
              請於 GitHub Repository Variables（或本機 <code className="font-mono">.env</code>
              ）設定以下變數後重新建置：
            </p>
            <ul className="mt-2 list-inside list-disc space-y-1 font-mono text-[11px]">
              {!env.googleClientId && <li>VITE_GOOGLE_CLIENT_ID</li>}
              {!env.gasWebAppUrl && <li>VITE_GAS_WEB_APP_URL</li>}
            </ul>
          </div>
        ) : (
          <div className="mt-6 flex flex-col items-center">
            {env.googleClientId && (
              <div className="relative flex min-h-[44px] w-full items-center justify-center">
                <div
                  ref={buttonContainerRef}
                  className={isAuthenticating ? 'pointer-events-none opacity-50' : ''}
                />
                {gsiStatus === 'loading' && (
                  <span className="text-xs text-slate-500">正在載入 Google 登入元件…</span>
                )}
              </div>
            )}

            {gsiStatus === 'unavailable' && env.googleClientId && (
              <p className="mt-2 text-center text-xs text-rose-600">
                無法載入 Google 登入按鈕，請確認瀏覽器未封鎖 accounts.google.com 或重新整理頁面。
              </p>
            )}

            {isAuthenticating && (
              <p className="mt-3 text-xs font-medium text-indigo-600">
                正在驗證帳號與讀取分組名單…
              </p>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
