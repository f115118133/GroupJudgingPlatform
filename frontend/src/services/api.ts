import type {
  AdminDashboardData,
  ApiResponse,
  BootstrapData,
  SubmitAllReviewsData,
  SubmitReviewItem,
} from '../types/review';

export interface EnvConfig {
  googleClientId: string;
  gasWebAppUrl: string;
  requireComment: boolean;
}

function parseEnvBoolean(raw: string | undefined, defaultValue: boolean): boolean {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (!normalized) return defaultValue;
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
  return defaultValue;
}

export function getEnvConfig(): EnvConfig {
  return {
    googleClientId: (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim(),
    gasWebAppUrl: (import.meta.env.VITE_GAS_WEB_APP_URL || '').trim(),
    requireComment: parseEnvBoolean(import.meta.env.VITE_REQUIRE_COMMENT, true),
  };
}

export class ApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

async function postToGas<T>(
  action:
    | 'bootstrap'
    | 'submitAllReviews'
    | 'resetMyTestSubmission'
    | 'getAdminDashboard'
    | 'setReviewOpen'
    | 'setActiveClass',
  idToken: string,
  payload?: unknown
): Promise<T> {
  const { gasWebAppUrl } = getEnvConfig();
  if (!gasWebAppUrl) {
    throw new ApiError(
      'CONFIG_MISSING',
      '尚未設定後端服務網址（VITE_GAS_WEB_APP_URL），請先完成系統部署設定。'
    );
  }

  let response: Response;
  try {
    response = await fetch(gasWebAppUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        action,
        idToken,
        payload: payload ?? {},
      }),
    });
  } catch {
    throw new ApiError(
      'NETWORK_ERROR',
      '無法連線至評分伺服器，請確認網路連線或稍後重試。'
    );
  }

  if (!response.ok) {
    throw new ApiError(
      'HTTP_ERROR',
      `伺服器回應異常（HTTP ${response.status}），請稍後再試。`
    );
  }

  let json: ApiResponse<T>;
  try {
    json = (await response.json()) as ApiResponse<T>;
  } catch {
    throw new ApiError(
      'INVALID_RESPONSE',
      '伺服器回傳格式異常，請確認 GAS 網頁應用程式部署權限是否設為「所有人」。'
    );
  }

  if (!json.ok) {
    throw new ApiError(
      json.error?.code || 'UNKNOWN_ERROR',
      json.error?.message || '操作失敗，請稍後再試。'
    );
  }

  return json.data;
}

export async function fetchBootstrap(
  idToken: string,
  className?: string
): Promise<BootstrapData> {
  return postToGas<BootstrapData>(
    'bootstrap',
    idToken,
    className ? { className } : {}
  );
}

export async function submitAllReviews(
  idToken: string,
  reviews: SubmitReviewItem[],
  className?: string
): Promise<SubmitAllReviewsData> {
  return postToGas<SubmitAllReviewsData>('submitAllReviews', idToken, {
    reviews,
    ...(className ? { className } : {}),
  });
}

export async function resetMyTestSubmission(
  idToken: string,
  className?: string
): Promise<BootstrapData> {
  return postToGas<BootstrapData>(
    'resetMyTestSubmission',
    idToken,
    className ? { className } : {}
  );
}

export async function fetchAdminDashboard(idToken: string): Promise<AdminDashboardData> {
  return postToGas<AdminDashboardData>('getAdminDashboard', idToken);
}

export async function setReviewOpen(
  idToken: string,
  isOpen: boolean
): Promise<AdminDashboardData> {
  return postToGas<AdminDashboardData>('setReviewOpen', idToken, { isOpen });
}

export async function setActiveClass(
  idToken: string,
  activeClass: string
): Promise<AdminDashboardData> {
  return postToGas<AdminDashboardData>('setActiveClass', idToken, { activeClass });
}
