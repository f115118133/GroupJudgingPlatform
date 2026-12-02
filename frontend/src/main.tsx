import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

function isEmbeddedInFrame(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

const root = createRoot(document.getElementById('root')!);

if (isEmbeddedInFrame()) {
  try {
    window.top?.location.replace(window.self.location.href);
  } catch {
    // 若遭 sandbox iframe 或跨網域策略阻擋跳轉，直接停用應用程式渲染
  }

  root.render(
    <StrictMode>
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
          <h1 className="text-lg font-bold text-slate-900">基於安全考量，無法於內嵌框架中執行</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            為防止點擊劫持風險，本系統僅限於獨立瀏覽器分頁中開啟與登入。
          </p>
          <a
            href={window.self.location.href}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-5 inline-flex items-center justify-center rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
          >
            在新分頁開啟
          </a>
        </div>
      </main>
    </StrictMode>
  );
} else {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
