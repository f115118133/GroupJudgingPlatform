import type { AppConfig, DraftEntry } from '../types/review';

export const MAX_COMMENT_LENGTH = 1000;

export interface EntryValidationResult {
  isComplete: boolean;
  isEmpty: boolean;
  parsedScore: number | null;
  trimmedComment: string;
  scoreError: string | null;
  commentError: string | null;
}

/**
 * 驗證單一組別的分數與評語草稿是否符合系統設定
 */
export function validateDraftEntry(
  entry: DraftEntry | undefined,
  config: AppConfig,
  requireComment = true
): EntryValidationResult {
  const rawScore = (entry?.score ?? '').trim();
  const rawComment = entry?.comment ?? '';
  const trimmedComment = requireComment ? rawComment.trim() : '';
  const isEmpty = requireComment
    ? rawScore === '' && trimmedComment === ''
    : rawScore === '';

  let parsedScore: number | null = null;
  let scoreError: string | null = null;

  if (rawScore === '') {
    scoreError = '請輸入分數';
  } else if (!/^-?\d+$/.test(rawScore)) {
    scoreError = `請輸入 ${config.minScore}～${config.maxScore} 之間的整數`;
  } else {
    const num = Number(rawScore);
    if (!Number.isSafeInteger(num) || num < config.minScore || num > config.maxScore) {
      scoreError = `分數須介於 ${config.minScore}～${config.maxScore} 之間`;
    } else {
      parsedScore = num;
    }
  }

  let commentError: string | null = null;
  if (requireComment) {
    const minLen = Math.max(1, config.minCommentLen);
    if (trimmedComment.length === 0) {
      commentError = '請填寫評語';
    } else if (trimmedComment.length < minLen) {
      commentError = `評語至少需填寫 ${minLen} 個字`;
    } else if (trimmedComment.length > MAX_COMMENT_LENGTH) {
      commentError = `評語不可超過 ${MAX_COMMENT_LENGTH} 字`;
    }
  }

  const isComplete = parsedScore !== null && scoreError === null && commentError === null;

  return {
    isComplete,
    isEmpty,
    parsedScore,
    trimmedComment,
    scoreError,
    commentError,
  };
}

/**
 * 格式化組別名稱顯示
 */
export function formatGroupLabel(group: string): string {
  return /^\d+$/.test(group.trim()) ? `第 ${group.trim()} 組` : group.trim();
}

/**
 * 格式化 ISO 時間戳記為本地易讀時間
 */
export function formatDateTime(isoString: string | null | undefined): string {
  if (!isoString) return '剛剛';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}
