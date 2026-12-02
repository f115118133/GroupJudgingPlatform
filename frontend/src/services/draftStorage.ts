import type { DraftMap } from '../types/review';

const LEGACY_PREFIX = 'peer_review_draft_v1_';
const STORAGE_PREFIX = 'peer_review_draft_v2_';

function getStorageKey(studentId: string, className = 'default'): string {
  const safeId = studentId.trim().toUpperCase();
  const safeClass = encodeURIComponent(className.trim() || 'default');
  return `${STORAGE_PREFIX}${safeId}__${safeClass}`;
}

function getLegacyKey(studentId: string): string {
  return `${LEGACY_PREFIX}${studentId.trim().toUpperCase()}`;
}

export function loadDrafts(studentId: string, className = 'default'): DraftMap {
  try {
    let raw = window.sessionStorage.getItem(getStorageKey(studentId, className));
    if (!raw && (className === '甲班' || className === 'default')) {
      raw = window.sessionStorage.getItem(getLegacyKey(studentId));
    }
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const sanitized: DraftMap = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (val && typeof val === 'object') {
        const entry = val as Record<string, unknown>;
        sanitized[key] = {
          score: typeof entry.score === 'string' ? entry.score : '',
          comment: typeof entry.comment === 'string' ? entry.comment : '',
        };
      }
    }
    return sanitized;
  } catch {
    return {};
  }
}

export function saveDrafts(
  studentId: string,
  drafts: DraftMap,
  className = 'default'
): void {
  try {
    window.sessionStorage.setItem(
      getStorageKey(studentId, className),
      JSON.stringify(drafts)
    );
  } catch {
    // 忽略 private mode 或空間不足例外
  }
}

export function clearDrafts(studentId: string, className = 'default'): void {
  try {
    window.sessionStorage.removeItem(getStorageKey(studentId, className));
    if (className === '甲班' || className === 'default') {
      window.sessionStorage.removeItem(getLegacyKey(studentId));
    }
  } catch {
    // 忽略儲存空間例外
  }
}

export function clearOtherStudentDrafts(currentStudentId: string): void {
  const normalizedId = currentStudentId.trim().toUpperCase();
  const currentScopedPrefix = `${STORAGE_PREFIX}${normalizedId}__`;
  const currentLegacyKey = `${LEGACY_PREFIX}${normalizedId}`;

  try {
    const sessionKeysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (!key) continue;
      const isCurrentScoped =
        normalizedId.length > 0 && key.startsWith(currentScopedPrefix);
      const isCurrentLegacy = normalizedId.length > 0 && key === currentLegacyKey;
      if (
        (key.startsWith(STORAGE_PREFIX) && !isCurrentScoped) ||
        (key.startsWith(LEGACY_PREFIX) && !isCurrentLegacy)
      ) {
        sessionKeysToRemove.push(key);
      }
    }
    for (const key of sessionKeysToRemove) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // 忽略儲存空間例外
  }

  try {
    const localKeysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      if (key.startsWith(STORAGE_PREFIX) || key.startsWith(LEGACY_PREFIX)) {
        localKeysToRemove.push(key);
      }
    }
    for (const key of localKeysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // 忽略儲存空間例外
  }
}
