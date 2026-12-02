/**
 * 輕量同儕互評系統 — Google Apps Script Web App 後端
 *
 * 使用方式：
 * 1. 於 Google Sheets 開啟「擴充功能 > Apps Script」，貼上此檔案內容。
 * 2. 在「專案設定 > 指令碼屬性」新增 GOOGLE_CLIENT_ID（或填寫下方 FALLBACK_GOOGLE_CLIENT_ID），並可選擇設定 ADMIN_EMAILS（或於 Config 工作表設定 admin_emails）。
 * 3. 在編輯器上方選擇 `setupSheets` 並執行一次，自動建立所有工作表與統計公式。
 * 4. 將 `甲班學生分組.csv` 匯入 `Students` 工作表。
 * 5. 點選「部署 > 新增部署 > 網頁應用程式」，執行身分選「我」，存取權選「所有人」。
 */

var FALLBACK_GOOGLE_CLIENT_ID = '';
var DEFAULT_ADMIN_EMAILS = [];
var DEFAULT_CLASS_NAME = '甲班';
var ALL_CLASSES_KEY = 'ALL';
var HEAVENLY_STEM_ORDER = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
  
var SHEET_NAMES = {
  CONFIG: 'Config',
  STUDENTS: 'Students',
  REVIEWS: 'Reviews',
  SUMMARY: 'Summary',
  ANONYMOUS_FEEDBACK: 'AnonymousFeedback',
  SUBMISSION_STATUS: 'SubmissionStatus'
};

var MAX_COMMENT_LENGTH = 1000;
var MAX_REQUEST_BODY_LENGTH = 200000;
var GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
var JWKS_CACHE_KEY = 'google_jwks_v1';
var JWKS_CACHE_TTL_SEC = 21600; // 6 小時（Apps Script CacheService 上限）
var JWKS_REFRESH_COOLDOWN_KEY = 'google_jwks_refresh_cooldown_v1';
var JWKS_REFRESH_COOLDOWN_SEC = 60; // 未知 kid 最多每 60 秒允許重拉一次公鑰，防止濫用配額
var TOKEN_CACHE_TTL_SEC = 300; // 5 分鐘快取驗證結果
var VALID_GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
var VALID_ACTIONS = {
  bootstrap: true,
  submitAllReviews: true,
  resetMyTestSubmission: true,
  getAdminDashboard: true,
  setReviewOpen: true,
  setActiveClass: true
};
var RATE_LIMIT_WINDOW_SEC = 10;
var RATE_LIMIT_MAX_REQUESTS = 12;
var SHA256_DER_PREFIX = [
  0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01,
  0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00, 0x04, 0x20
];

/**
 * 客製化錯誤類別，方便回傳一致的錯誤碼與訊息
 */
function ApiAppError(code, message) {
  this.name = 'ApiAppError';
  this.code = code;
  this.message = message;
}
ApiAppError.prototype = Object.create(Error.prototype);
ApiAppError.prototype.constructor = ApiAppError;

/**
 * GET 健康檢查端點（可供老師用瀏覽器測試部署是否成功）
 */
function doGet() {
  return jsonResponse_({
    ok: true,
    service: 'GroupJudgingPlatform',
    status: 'running',
    timestamp: new Date().toISOString()
  });
}

/**
 * POST 主入口（前端統一使用 Content-Type: text/plain;charset=utf-8 避開 GAS CORS Preflight）
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new ApiAppError('INVALID_REQUEST', '缺少請求內容。');
    }
    if (e.postData.contents.length > MAX_REQUEST_BODY_LENGTH) {
      throw new ApiAppError('INVALID_REQUEST', '請求內容過大。');
    }

    var body;
    try {
      body = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      throw new ApiAppError('INVALID_REQUEST', '請求格式必須為有效的 JSON。');
    }

    var action = String(body.action || '').trim();
    var idToken = String(body.idToken || '').trim();
    var payload = body.payload || {};

    if (!action) {
      throw new ApiAppError('INVALID_ACTION', '缺少 action 參數。');
    }
    if (!Object.prototype.hasOwnProperty.call(VALID_ACTIONS, action)) {
      throw new ApiAppError('UNKNOWN_ACTION', '不支援的操作類型：' + action);
    }
    if (!idToken) {
      throw new ApiAppError('INVALID_TOKEN', '請先登入學校 Google 帳號。');
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var config = getConfig_(ss);
    var clientId = getGoogleClientId_();
    var auth = verifyGoogleIdToken_(idToken, clientId, config.allowedDomain, config.adminEmails);
    enforceRateLimit_(auth.email);
    var requestedClass = String(payload && payload.className != null ? payload.className : '').trim();

    var data;
    if (action === 'bootstrap') {
      var bootstrapLookup = findStudentAndGroups_(ss, auth, config, requestedClass);
      data = handleBootstrap_(ss, config, bootstrapLookup);
    } else if (action === 'submitAllReviews') {
      var submitLookup = findStudentAndGroups_(ss, auth, config, requestedClass);
      data = handleSubmitAllReviews_(ss, config, submitLookup, payload);
    } else if (action === 'resetMyTestSubmission') {
      if (!auth.isAdmin) {
        throw new ApiAppError('FORBIDDEN', '僅限系統管理者可清除測試評分紀錄。');
      }
      var resetLookup = findStudentAndGroups_(ss, auth, config, requestedClass);
      data = handleResetMyTestSubmission_(ss, config, resetLookup, auth);
    } else if (action === 'getAdminDashboard') {
      data = handleGetAdminDashboard_(ss, config, auth);
    } else if (action === 'setReviewOpen') {
      data = handleSetReviewOpen_(ss, auth, payload);
    } else if (action === 'setActiveClass') {
      data = handleSetActiveClass_(ss, auth, payload);
    } else {
      throw new ApiAppError('UNKNOWN_ACTION', '不支援的操作類型：' + action);
    }

    return jsonResponse_({ ok: true, data: data });
  } catch (err) {
    if (err instanceof ApiAppError) {
      return jsonResponse_({
        ok: false,
        error: { code: err.code, message: err.message }
      });
    }
    Logger.log('Unexpected error: ' + (err && err.stack ? err.stack : err));
    return jsonResponse_({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: '系統發生未預期錯誤，請稍後再試或聯繫授課教師。'
      }
    });
  }
}

/**
 * 依登入信箱執行固定時間窗速率限制，避免單一帳號大量請求消耗 GAS 配額或鎖死 ScriptLock
 */
function enforceRateLimit_(email) {
  var cache = CacheService.getScriptCache();
  if (!cache || !email) {
    return;
  }
  var bucket = Math.floor(Date.now() / (RATE_LIMIT_WINDOW_SEC * 1000));
  var key = 'rl_' + sha256Hex_(email) + '_' + bucket;
  var raw = cache.get(key);
  var currentCount = raw ? parseInt(raw, 10) : 0;
  if (!isFinite(currentCount) || currentCount < 0) {
    currentCount = 0;
  }
  if (currentCount >= RATE_LIMIT_MAX_REQUESTS) {
    throw new ApiAppError('RATE_LIMITED', '操作過於頻繁，請稍候幾秒後再試。');
  }
  cache.put(key, String(currentCount + 1), RATE_LIMIT_WINDOW_SEC + 5);
}

/**
 * 一鍵初始化所有 Google Sheets 工作表、標題列與統計公式
 * 請於 Apps Script 編輯器手動執行一次即可（不會清除既有 Students 或 Reviews 資料）
 */
function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1. Config 工作表
  var configSheet = ensureSheet_(ss, SHEET_NAMES.CONFIG);
  if (configSheet.getLastRow() === 0) {
    initDefaultConfigSheet_(configSheet);
  }

  // 2. Students 工作表
  var studentsSheet = ensureSheet_(ss, SHEET_NAMES.STUDENTS);
  if (studentsSheet.getLastRow() === 0) {
    studentsSheet.getRange(1, 1, 1, 4).setValues([['班級', '組別', '學號', '姓名']]);
    styleHeaderRow_(studentsSheet, 4);
    studentsSheet.setFrozenRows(1);
    studentsSheet.autoResizeColumns(1, 4);
  }

  // 3. Reviews 工作表
  var reviewsSheet = ensureSheet_(ss, SHEET_NAMES.REVIEWS);
  if (reviewsSheet.getLastRow() === 0) {
    var reviewHeaders = [[
      'review_id',
      '評分者學號',
      '評分者姓名',
      '班級',
      '評分者組別',
      '受評組別',
      '分數',
      '評語',
      '提交時間'
    ]];
    reviewsSheet.getRange(1, 1, 1, 9).setValues(reviewHeaders);
    styleHeaderRow_(reviewsSheet, 9);
    reviewsSheet.setFrozenRows(1);
    reviewsSheet.autoResizeColumns(1, 9);
  }

  // 4. Summary 統計工作表（依班級與組別自動動態統計）
  var summarySheet = ensureSheet_(ss, SHEET_NAMES.SUMMARY);
  if (summarySheet.getLastRow() === 0) {
    applyMultiClassSummaryFormula_(summarySheet);
  }

  // 5. AnonymousFeedback 匿名評語彙整工作表
  var anonSheet = ensureSheet_(ss, SHEET_NAMES.ANONYMOUS_FEEDBACK);
  if (anonSheet.getLastRow() === 0) {
    applyMultiClassAnonFormula_(anonSheet);
  }

  // 6. SubmissionStatus 學生繳交狀態追蹤工作表
  var statusSheet = ensureSheet_(ss, SHEET_NAMES.SUBMISSION_STATUS);
  if (statusSheet.getLastRow() === 0) {
    applyMultiClassSubmissionStatusFormulas_(statusSheet);
  }

  Logger.log('setupSheets() 初始化完成。');
}

/**
 * 舊版單班試算表一鍵升級為多班級結構（安全且可重複執行）
 * - 為舊版 Students 補上「班級」欄（預設填入 甲班）
 * - 為舊版 Reviews 補上「班級」欄（依 Students 或預設 甲班 補齊）
 * - 更新 Config、Summary、AnonymousFeedback、SubmissionStatus 公式
 */
function migrateSheetsToMultiClass() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1. 升級 Config（補上 active_class）
  var configSheet = ensureSheet_(ss, SHEET_NAMES.CONFIG);
  if (configSheet.getLastRow() === 0) {
    initDefaultConfigSheet_(configSheet);
  } else {
    var cValues = configSheet.getDataRange().getValues();
    var hasActiveClass = false;
    for (var ci = 1; ci < cValues.length; ci++) {
      if (String(cValues[ci][0] || '').trim() === 'active_class') {
        hasActiveClass = true;
        break;
      }
    }
    if (!hasActiveClass) {
      configSheet.appendRow([
        'active_class',
        ALL_CLASSES_KEY,
        '開放評分班級（ALL 代表全部班級，或填指定班級名稱如 甲班）'
      ]);
    }
  }

  // 2. 升級 Students（若缺「班級」欄則插入於第 A 欄並全數填為 甲班）
  var studentsSheet = ensureSheet_(ss, SHEET_NAMES.STUDENTS);
  if (studentsSheet.getLastRow() === 0) {
    studentsSheet.getRange(1, 1, 1, 4).setValues([['班級', '組別', '學號', '姓名']]);
    styleHeaderRow_(studentsSheet, 4);
    studentsSheet.setFrozenRows(1);
  } else {
    var sHeaders = studentsSheet.getRange(1, 1, 1, studentsSheet.getLastColumn()).getValues()[0].map(function (h) {
      return String(h || '').trim();
    });
    if (sHeaders.indexOf('班級') === -1) {
      studentsSheet.insertColumnBefore(1);
      studentsSheet.getRange(1, 1).setValue('班級');
      styleHeaderRow_(studentsSheet, Math.max(4, studentsSheet.getLastColumn()));
      var sLastRow = studentsSheet.getLastRow();
      if (sLastRow >= 2) {
        var classFill = [];
        for (var sr = 2; sr <= sLastRow; sr++) {
          classFill.push([DEFAULT_CLASS_NAME]);
        }
        studentsSheet.getRange(2, 1, classFill.length, 1).setValues(classFill);
      }
    }
  }

  var studentsData = readStudentsData_(ss);

  // 3. 升級 Reviews（若缺「班級」欄則插入於第 D 欄並補齊班級與 review_id）
  var reviewsSheet = ensureSheet_(ss, SHEET_NAMES.REVIEWS);
  if (reviewsSheet.getLastRow() === 0) {
    reviewsSheet.getRange(1, 1, 1, 9).setValues([[
      'review_id',
      '評分者學號',
      '評分者姓名',
      '班級',
      '評分者組別',
      '受評組別',
      '分數',
      '評語',
      '提交時間'
    ]]);
    styleHeaderRow_(reviewsSheet, 9);
    reviewsSheet.setFrozenRows(1);
  } else {
    var rHeaders = reviewsSheet.getRange(1, 1, 1, reviewsSheet.getLastColumn()).getValues()[0].map(function (h) {
      return String(h || '').trim();
    });
    if (rHeaders.indexOf('班級') === -1) {
      reviewsSheet.insertColumnAfter(3);
      reviewsSheet.getRange(1, 4).setValue('班級');
      styleHeaderRow_(reviewsSheet, Math.max(9, reviewsSheet.getLastColumn()));
      var rLastRow = reviewsSheet.getLastRow();
      if (rLastRow >= 2) {
        var rValues = reviewsSheet.getRange(2, 1, rLastRow - 1, 9).getValues();
        var classColValues = [];
        var idColValues = [];
        for (var rr = 0; rr < rValues.length; rr++) {
          var sid = String(rValues[rr][1] == null ? '' : rValues[rr][1]).trim().toUpperCase();
          var targetGrp = String(rValues[rr][5] == null ? '' : rValues[rr][5]).trim();
          var stInfo = studentsData.byStudentId[sid];
          var cls = stInfo ? stInfo.className : DEFAULT_CLASS_NAME;
          classColValues.push([cls]);
          idColValues.push([cls + '__' + sid + '__' + targetGrp]);
        }
        reviewsSheet.getRange(2, 4, classColValues.length, 1).setValues(classColValues);
        reviewsSheet.getRange(2, 1, idColValues.length, 1).setValues(idColValues);
      }
    }
  }

  // 4. 更新 Summary / AnonymousFeedback / SubmissionStatus 公式為多班級格式
  var summarySheet = ensureSheet_(ss, SHEET_NAMES.SUMMARY);
  summarySheet.clearContents();
  applyMultiClassSummaryFormula_(summarySheet);

  var anonSheet = ensureSheet_(ss, SHEET_NAMES.ANONYMOUS_FEEDBACK);
  anonSheet.clearContents();
  applyMultiClassAnonFormula_(anonSheet);

  var statusSheet = ensureSheet_(ss, SHEET_NAMES.SUBMISSION_STATUS);
  statusSheet.clearContents();
  applyMultiClassSubmissionStatusFormulas_(statusSheet);

  SpreadsheetApp.flush();
  Logger.log('migrateSheetsToMultiClass() 升級完成。');
}

function applyMultiClassSummaryFormula_(summarySheet) {
  summarySheet
    .getRange('A1')
    .setFormula(
      '=IF(COUNTA(Reviews!F2:F)=0, {"班級","受評組別","有效評分數","平均分數","最高分","最低分"}, QUERY(Reviews!D:G, "SELECT D, F, COUNT(G), AVG(G), MAX(G), MIN(G) WHERE F IS NOT NULL GROUP BY D, F ORDER BY D ASC, F ASC LABEL D \'班級\', F \'受評組別\', COUNT(G) \'有效評分數\', AVG(G) \'平均分數\', MAX(G) \'最高分\', MIN(G) \'最低分\'", 1))'
    );
  summarySheet.setFrozenRows(1);
}

function applyMultiClassAnonFormula_(anonSheet) {
  anonSheet
    .getRange('A1')
    .setFormula(
      '=IF(COUNTA(Reviews!F2:F)=0, {"班級","受評組別","分數","評語"}, QUERY(Reviews!D:H, "SELECT D, F, G, H WHERE F IS NOT NULL ORDER BY D ASC, F ASC LABEL D \'班級\', F \'受評組別\', G \'分數\', H \'評語\'", 1))'
    );
  anonSheet.setFrozenRows(1);
}

function applyMultiClassSubmissionStatusFormulas_(statusSheet) {
  statusSheet.getRange(1, 1, 1, 5).setValues([['班級', '組別', '學號', '姓名', '繳交狀態']]);
  styleHeaderRow_(statusSheet, 5);
  statusSheet.setFrozenRows(1);
  statusSheet
    .getRange('A2')
    .setFormula('=ARRAYFORMULA(IF(LEN(TRIM(Students!C2:C))=0, "", Students!A2:A))');
  statusSheet
    .getRange('B2')
    .setFormula('=ARRAYFORMULA(IF(LEN(TRIM(Students!C2:C))=0, "", Students!B2:B))');
  statusSheet
    .getRange('C2')
    .setFormula('=ARRAYFORMULA(IF(LEN(TRIM(Students!C2:C))=0, "", Students!C2:C))');
  statusSheet
    .getRange('D2')
    .setFormula('=ARRAYFORMULA(IF(LEN(TRIM(Students!C2:C))=0, "", Students!D2:D))');
  statusSheet
    .getRange('E2')
    .setFormula(
      '=ARRAYFORMULA(IF(LEN(TRIM(C2:C))=0, "", IF(COUNTIF(Reviews!$B$2:$B & "|" & Reviews!$D$2:$D, C2:C & "|" & A2:A)>0, "已繳交", "未繳交")))'
    );
  statusSheet.autoResizeColumns(1, 5);
}

/**
 * 取得 Google OAuth Client ID
 */
function getGoogleClientId_() {
  var propId = PropertiesService.getScriptProperties().getProperty('GOOGLE_CLIENT_ID');
  var clientId = String(propId || FALLBACK_GOOGLE_CLIENT_ID || '').trim();
  if (!clientId) {
    throw new ApiAppError(
      'SERVER_CONFIG_ERROR',
      '後端尚未設定 GOOGLE_CLIENT_ID，請於 Apps Script 指令碼屬性中設定。'
    );
  }
  return clientId;
}

function parseEmailList_(raw) {
  return String(raw == null ? '' : raw)
    .split(',')
    .map(function (e) {
      return e.trim().toLowerCase();
    })
    .filter(function (e) {
      return e.length > 0;
    });
}

function mergeEmailLists_(listA, listB) {
  var seen = {};
  var merged = [];
  var combined = (listA || []).concat(listB || []);
  for (var i = 0; i < combined.length; i++) {
    var email = String(combined[i] || '').trim().toLowerCase();
    if (email && !seen[email]) {
      seen[email] = true;
      merged.push(email);
    }
  }
  return merged;
}

function getScriptPropertyAdminEmails_() {
  var propAdmins = PropertiesService.getScriptProperties().getProperty('ADMIN_EMAILS');
  return parseEmailList_(propAdmins);
}

/**
 * 讀取 Config 工作表並補齊預設設定
 */
function getConfig_(ss) {
  var baseAdminEmails = mergeEmailLists_(DEFAULT_ADMIN_EMAILS, getScriptPropertyAdminEmails_());
  var defaults = {
    courseName: '課堂分組同儕互評',
    allowedDomain: 'nkust.edu.tw',
    isOpen: true,
    activeClass: ALL_CLASSES_KEY,
    requireAllGroups: true,
    minScore: 0,
    maxScore: 100,
    minCommentLen: 0,
    adminEmails: baseAdminEmails
  };

  var sheet = ss.getSheetByName(SHEET_NAMES.CONFIG);
  if (!sheet || sheet.getLastRow() < 2) {
    return defaults;
  }

  var values = sheet.getDataRange().getValues();
  var map = {};
  for (var i = 1; i < values.length; i++) {
    var k = String(values[i][0] || '').trim();
    if (k) {
      map[k] = values[i][1];
    }
  }

  var minScore = parseIntOrDefault_(map.min_score, defaults.minScore);
  var maxScore = parseIntOrDefault_(map.max_score, defaults.maxScore);
  if (minScore >= maxScore) {
    minScore = defaults.minScore;
    maxScore = defaults.maxScore;
  }

  var minCommentLen = parseIntOrDefault_(map.min_comment_len, defaults.minCommentLen);
  if (minCommentLen < 0) {
    minCommentLen = 0;
  }

  var rawActiveClass = String(map.active_class == null ? '' : map.active_class).trim();
  var activeClass =
    !rawActiveClass || rawActiveClass.toUpperCase() === ALL_CLASSES_KEY
      ? ALL_CLASSES_KEY
      : rawActiveClass;

  var sheetAdminEmails = Object.prototype.hasOwnProperty.call(map, 'admin_emails')
    ? parseEmailList_(map.admin_emails)
    : [];
  var adminEmails = mergeEmailLists_(baseAdminEmails, sheetAdminEmails);

  return {
    courseName: String(map.course_name || defaults.courseName).trim() || defaults.courseName,
    allowedDomain:
      String(map.allowed_domain || defaults.allowedDomain)
        .trim()
        .toLowerCase() || defaults.allowedDomain,
    isOpen: parseBoolOrDefault_(map.is_open, defaults.isOpen),
    activeClass: activeClass,
    requireAllGroups: parseBoolOrDefault_(map.require_all_groups, defaults.requireAllGroups),
    minScore: minScore,
    maxScore: maxScore,
    minCommentLen: minCommentLen,
    adminEmails: adminEmails
  };
}

/**
 * 透過本地前置檢核 + Google 官方 JWKS 公開金鑰本地 RS256 驗章驗證 ID Token
 * （搭配 CacheService 快取與冷卻保護，避免惡意假 Token 消耗 UrlFetchApp 每日配額）
 */
function verifyGoogleIdToken_(idToken, expectedClientId, allowedDomain, adminEmails) {
  var parsed = parseAndPrecheckJwt_(idToken, expectedClientId, allowedDomain, adminEmails);

  var cache = CacheService.getScriptCache();
  var tokenHash = sha256Hex_(idToken);
  var badKey = 'btok_' + tokenHash;
  var validKey = 'vtok_' + tokenHash;

  if (cache && cache.get(badKey)) {
    throw new ApiAppError('INVALID_TOKEN', '登入憑證無效或已過期，請重新登入。');
  }

  if (cache) {
    var cachedRaw = cache.get(validKey);
    if (cachedRaw) {
      try {
        var cached = JSON.parse(cachedRaw);
        if (
          cached &&
          Number(cached.expMs) > Date.now() &&
          cached.email === parsed.email &&
          cached.studentId === parsed.studentId
        ) {
          return {
            email: cached.email,
            studentId: cached.studentId,
            isAdmin: parsed.isAdmin
          };
        }
      } catch (cacheParseErr) {
        // 忽略異常快取並重新驗章
      }
    }
  }

  var jwk = getGoogleJwkByKid_(parsed.header.kid, cache);
  if (!jwk) {
    if (cache) {
      cache.put(badKey, '1', TOKEN_CACHE_TTL_SEC);
    }
    throw new ApiAppError('INVALID_TOKEN', '登入憑證簽章金鑰無效或已過期，請重新登入。');
  }

  var isValidSig = verifyRsaPkcs1v15Sha256_(parsed.signingInput, parsed.signatureB64, jwk);
  if (!isValidSig) {
    if (cache) {
      cache.put(badKey, '1', TOKEN_CACHE_TTL_SEC);
    }
    throw new ApiAppError('INVALID_TOKEN', '登入憑證簽章驗證失敗，請重新登入。');
  }

  var result = {
    email: parsed.email,
    studentId: parsed.studentId,
    isAdmin: parsed.isAdmin
  };

  if (cache) {
    var remainSec = Math.floor((parsed.expMs - Date.now()) / 1000) - 5;
    if (remainSec > 0) {
      var ttl = Math.min(remainSec, TOKEN_CACHE_TTL_SEC);
      cache.put(
        validKey,
        JSON.stringify({
          email: result.email,
          studentId: result.studentId,
          expMs: parsed.expMs
        }),
        ttl
      );
    }
  }

  return result;
}

/**
 * 零網路前置檢查 JWT 結構與欄位（iss、aud、exp、nbf、email_verified、hd）
 * 注意：此步驟尚未驗證簽章，僅作為低成本快速攔截，後續仍會進行完整 RS256 驗章
 */
function parseAndPrecheckJwt_(idToken, expectedClientId, allowedDomain, adminEmails) {
  if (typeof idToken !== 'string' || idToken.length < 100 || idToken.length > 4096) {
    throw new ApiAppError('INVALID_TOKEN', '登入憑證格式無效，請重新登入。');
  }

  var parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new ApiAppError('INVALID_TOKEN', '登入憑證格式無效，請重新登入。');
  }

  var b64UrlRe = /^[A-Za-z0-9_-]+$/;
  if (!b64UrlRe.test(parts[0]) || !b64UrlRe.test(parts[1]) || !b64UrlRe.test(parts[2])) {
    throw new ApiAppError('INVALID_TOKEN', '登入憑證編碼格式無效，請重新登入。');
  }

  var header;
  var payload;
  try {
    header = JSON.parse(decodeBase64UrlToUtf8_(parts[0]));
    payload = JSON.parse(decodeBase64UrlToUtf8_(parts[1]));
  } catch (decodeErr) {
    throw new ApiAppError('INVALID_TOKEN', '無法解析登入憑證內容，請重新登入。');
  }

  if (
    !header ||
    typeof header !== 'object' ||
    header.alg !== 'RS256' ||
    typeof header.kid !== 'string' ||
    !header.kid.trim() ||
    header.kid.length > 128
  ) {
    throw new ApiAppError('INVALID_TOKEN', '登入憑證演算法或金鑰識別碼無效。');
  }

  if (!payload || typeof payload !== 'object') {
    throw new ApiAppError('INVALID_TOKEN', '登入憑證內容無效。');
  }

  var iss = String(payload.iss || '').trim();
  if (VALID_GOOGLE_ISSUERS.indexOf(iss) === -1) {
    throw new ApiAppError('INVALID_TOKEN', '登入憑證簽發來源無效，請重新登入。');
  }

  if (String(payload.aud || '').trim() !== expectedClientId) {
    throw new ApiAppError('INVALID_TOKEN', '登入憑證與本系統應用程式不符，請重新登入。');
  }

  if (payload.email_verified !== true && String(payload.email_verified || '').toLowerCase() !== 'true') {
    throw new ApiAppError('INVALID_TOKEN', '您的 Google 信箱尚未完成驗證。');
  }

  var nowMs = Date.now();
  var expMs = Number(payload.exp) * 1000;
  if (!isFinite(expMs) || expMs <= nowMs) {
    throw new ApiAppError('INVALID_TOKEN', '登入階段已逾時，請重新登入學校 Google 帳號。');
  }

  if (payload.nbf !== undefined && payload.nbf !== null) {
    var nbfMs = Number(payload.nbf) * 1000;
    if (!isFinite(nbfMs) || nbfMs > nowMs + 60000) {
      throw new ApiAppError('INVALID_TOKEN', '登入憑證尚未生效，請稍後再試。');
    }
  }

  var email = String(payload.email || '').trim().toLowerCase();
  var atIdx = email.indexOf('@');
  if (atIdx <= 0) {
    throw new ApiAppError('INVALID_TOKEN', '無法解析登入信箱格式。');
  }

  var isAdmin = Array.isArray(adminEmails) && adminEmails.indexOf(email) !== -1;
  var emailDomain = email.slice(atIdx + 1);
  var hd = String(payload.hd || '').trim().toLowerCase();

  var allowedList = allowedDomain
    .split(',')
    .map(function (d) {
      return d.trim().toLowerCase();
    })
    .filter(function (d) {
      return d.length > 0;
    });

  var domainInAllowed = allowedList.indexOf(emailDomain) !== -1;

  if (!isAdmin && !domainInAllowed) {
    throw new ApiAppError(
      'DOMAIN_NOT_ALLOWED',
      '請使用學校 Google 信箱（@' + allowedList.join(' / @') + '）登入，目前登入為：' + email
    );
  }

  // 只要登入信箱屬於學校網域（含學校網域管理者），一律強制驗證 Workspace hd 欄位，防止個人帳號冒用
  if (!isAdmin || domainInAllowed) {
    if (!hd || hd !== emailDomain || allowedList.indexOf(hd) === -1) {
      throw new ApiAppError(
        'DOMAIN_NOT_ALLOWED',
        '此帳號非學校 Google Workspace 核發帳號（缺少有效的學校網域憑證 hd），請使用學校核發的 @' +
          allowedList.join(' / @') +
          ' 帳號登入。'
      );
    }
  }

  var studentId = email.slice(0, atIdx).trim().toUpperCase();
  if (!studentId) {
    throw new ApiAppError('INVALID_TOKEN', '無法從信箱擷取有效學號。');
  }

  return {
    header: header,
    signingInput: parts[0] + '.' + parts[1],
    signatureB64: parts[2],
    email: email,
    studentId: studentId,
    isAdmin: isAdmin,
    expMs: expMs
  };
}

/**
 * 取得 Google JWKS 公開金鑰（快取 6 小時，且遇未知 kid 時設有 60 秒冷卻期防止配額耗盡）
 */
function getGoogleJwkByKid_(kid, cache) {
  var cachedKeys = readCachedJwks_(cache);
  if (cachedKeys) {
    var hit = findJwkByKid_(cachedKeys, kid);
    if (hit) {
      return hit;
    }
  }

  if (cache && cache.get(JWKS_REFRESH_COOLDOWN_KEY)) {
    if (cachedKeys) {
      return null;
    }
    throw new ApiAppError('TOKEN_VERIFY_FAILED', '系統目前暫時無法取得 Google 驗證金鑰，請稍後再試。');
  }

  if (cache) {
    cache.put(JWKS_REFRESH_COOLDOWN_KEY, '1', JWKS_REFRESH_COOLDOWN_SEC);
  }

  var res;
  try {
    res = UrlFetchApp.fetch(GOOGLE_JWKS_URL, { muteHttpExceptions: true });
  } catch (fetchErr) {
    throw new ApiAppError('TOKEN_VERIFY_FAILED', '無法連線取得 Google 驗證金鑰，請稍後再試。');
  }

  if (res.getResponseCode() !== 200) {
    throw new ApiAppError('TOKEN_VERIFY_FAILED', '取得 Google 驗證金鑰失敗，請稍後再試。');
  }

  var jwks;
  try {
    jwks = JSON.parse(res.getContentText());
  } catch (parseErr) {
    throw new ApiAppError('TOKEN_VERIFY_FAILED', 'Google 驗證金鑰格式異常，請稍後再試。');
  }

  if (!jwks || !Array.isArray(jwks.keys)) {
    throw new ApiAppError('TOKEN_VERIFY_FAILED', 'Google 驗證金鑰清單無效，請稍後再試。');
  }

  var compactKeys = jwks.keys
    .filter(function (k) {
      return k && k.kty === 'RSA' && typeof k.kid === 'string' && typeof k.n === 'string' && typeof k.e === 'string';
    })
    .map(function (k) {
      return { kid: k.kid, kty: k.kty, n: k.n, e: k.e };
    });

  if (cache && compactKeys.length > 0) {
    cache.put(JWKS_CACHE_KEY, JSON.stringify(compactKeys), JWKS_CACHE_TTL_SEC);
  }

  return findJwkByKid_(compactKeys, kid);
}

function readCachedJwks_(cache) {
  if (!cache) return null;
  var raw = cache.get(JWKS_CACHE_KEY);
  if (!raw) return null;
  try {
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch (err) {
    return null;
  }
}

function findJwkByKid_(keys, kid) {
  for (var i = 0; i < keys.length; i++) {
    if (keys[i] && keys[i].kid === kid) {
      return keys[i];
    }
  }
  return null;
}

/**
 * 純 V8 BigInt 實作 RFC 8017 RSASSA-PKCS1-v1_5 SHA-256 本地驗章
 */
function verifyRsaPkcs1v15Sha256_(signingInput, signatureB64, jwk) {
  try {
    var sigBytes = decodeBase64UrlToUnsignedBytes_(signatureB64);
    var nBytes = decodeBase64UrlToUnsignedBytes_(jwk.n);
    var eBytes = decodeBase64UrlToUnsignedBytes_(jwk.e);

    // 至少 2048-bit RSA（256 bytes），且簽章長度須等於模數長度
    var k = nBytes.length;
    if (k < 256 || sigBytes.length !== k || eBytes.length === 0) {
      return false;
    }

    var sigInt = bytesToBigInt_(sigBytes);
    var nInt = bytesToBigInt_(nBytes);
    var eInt = bytesToBigInt_(eBytes);
    if (sigInt >= nInt || eInt < BigInt(3)) {
      return false;
    }

    var mInt = modPowBigInt_(sigInt, eInt, nInt);
    var em = bigIntToFixedBytes_(mInt, k);

    var digestSigned = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      signingInput,
      Utilities.Charset.UTF_8
    );
    var digest = toUnsignedBytes_(digestSigned);
    if (digest.length !== 32) {
      return false;
    }

    var tLen = SHA256_DER_PREFIX.length + digest.length;
    var psLen = k - 3 - tLen;
    if (psLen < 8) {
      return false;
    }

    var expected = new Array(k);
    expected[0] = 0x00;
    expected[1] = 0x01;
    var pos = 2;
    for (var i = 0; i < psLen; i++) {
      expected[pos++] = 0xff;
    }
    expected[pos++] = 0x00;
    for (var p = 0; p < SHA256_DER_PREFIX.length; p++) {
      expected[pos++] = SHA256_DER_PREFIX[p];
    }
    for (var d = 0; d < digest.length; d++) {
      expected[pos++] = digest[d];
    }

    // 定時比對，避免提早跳出
    var diff = 0;
    for (var idx = 0; idx < k; idx++) {
      diff |= em[idx] ^ expected[idx];
    }
    return diff === 0;
  } catch (verifyErr) {
    return false;
  }
}

function padBase64Url_(str) {
  var s = String(str || '');
  while (s.length % 4 !== 0) {
    s += '=';
  }
  return s;
}

function decodeBase64UrlToUtf8_(b64Url) {
  var bytes = Utilities.base64DecodeWebSafe(padBase64Url_(b64Url));
  return Utilities.newBlob(bytes).getDataAsString('UTF-8');
}

function decodeBase64UrlToUnsignedBytes_(b64Url) {
  return toUnsignedBytes_(Utilities.base64DecodeWebSafe(padBase64Url_(b64Url)));
}

function toUnsignedBytes_(signedBytes) {
  var out = new Array(signedBytes.length);
  for (var i = 0; i < signedBytes.length; i++) {
    out[i] = signedBytes[i] & 0xff;
  }
  return out;
}

function bytesToHex_(unsignedBytes) {
  var hex = '';
  for (var i = 0; i < unsignedBytes.length; i++) {
    var b = unsignedBytes[i];
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex;
}

function sha256Hex_(text) {
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    text,
    Utilities.Charset.UTF_8
  );
  return bytesToHex_(toUnsignedBytes_(digest));
}

function bytesToBigInt_(unsignedBytes) {
  var hex = bytesToHex_(unsignedBytes);
  return hex ? BigInt('0x' + hex) : BigInt(0);
}

function bigIntToFixedBytes_(val, length) {
  var hex = val.toString(16);
  if (hex.length % 2 === 1) {
    hex = '0' + hex;
  }
  var targetHexLen = length * 2;
  if (hex.length > targetHexLen) {
    throw new Error('BigInt exceeds target byte length');
  }
  while (hex.length < targetHexLen) {
    hex = '00' + hex;
  }
  var out = new Array(length);
  for (var i = 0; i < length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function modPowBigInt_(base, exp, mod) {
  var zero = BigInt(0);
  var one = BigInt(1);
  if (mod === one) return zero;
  var result = one;
  var b = base % mod;
  var e = exp;
  while (e > zero) {
    if ((e & one) === one) {
      result = (result * b) % mod;
    }
    e = e >> one;
    b = (b * b) % mod;
  }
  return result;
}

/**
 * 讀取 Students 工作表並依班級彙整名單與組別（相容舊版無「班級」欄之試算表，預設歸類為 甲班）
 */
function readStudentsData_(ss) {
  var sheet = ss.getSheetByName(SHEET_NAMES.STUDENTS);
  var studentsList = [];
  var byStudentId = {};
  var classSet = {};
  var groupMapByClass = {};
  var membersByClassGroup = {};

  if (sheet && sheet.getLastRow() >= 2) {
    var values = sheet.getDataRange().getValues();
    var headers = values[0].map(function (h) {
      return String(h || '').trim();
    });

    var classCol = headers.indexOf('班級');
    var groupCol = headers.indexOf('組別');
    var idCol = headers.indexOf('學號');
    var nameCol = headers.indexOf('姓名');

    if (classCol === -1) {
      if (groupCol === -1) groupCol = 0;
      if (idCol === -1) idCol = 1;
      if (nameCol === -1) nameCol = 2;
    } else {
      if (groupCol === -1) groupCol = 1;
      if (idCol === -1) idCol = 2;
      if (nameCol === -1) nameCol = 3;
    }

    for (var i = 1; i < values.length; i++) {
      var row = values[i];
      var cls =
        classCol === -1
          ? DEFAULT_CLASS_NAME
          : String(row[classCol] == null ? '' : row[classCol]).trim() || DEFAULT_CLASS_NAME;
      var grp = String(row[groupCol] == null ? '' : row[groupCol]).trim();
      var sid = String(row[idCol] == null ? '' : row[idCol]).trim().toUpperCase();
      var name = String(row[nameCol] == null ? '' : row[nameCol]).trim();

      if (!grp && !sid && !name) {
        continue;
      }

      classSet[cls] = true;
      if (!groupMapByClass[cls]) {
        groupMapByClass[cls] = {};
      }
      if (!membersByClassGroup[cls]) {
        membersByClassGroup[cls] = {};
      }

      if (grp) {
        groupMapByClass[cls][grp] = true;
        if (!membersByClassGroup[cls][grp]) {
          membersByClassGroup[cls][grp] = [];
        }
        if (name) {
          membersByClassGroup[cls][grp].push(name);
        }
      }

      if (sid) {
        var studentObj = {
          className: cls,
          group: grp,
          studentId: sid,
          name: name
        };
        studentsList.push(studentObj);
        if (!byStudentId[sid]) {
          byStudentId[sid] = studentObj;
        }
      }
    }
  }

  var classes = Object.keys(classSet).sort(compareClasses_);
  if (classes.length === 0) {
    classes = [DEFAULT_CLASS_NAME];
  }

  var groupsByClass = {};
  for (var c = 0; c < classes.length; c++) {
    var classKey = classes[c];
    var grpMap = groupMapByClass[classKey] || {};
    groupsByClass[classKey] = Object.keys(grpMap).sort(compareGroups_);
  }

  return {
    studentsList: studentsList,
    byStudentId: byStudentId,
    classes: classes,
    groupsByClass: groupsByClass,
    membersByClassGroup: membersByClassGroup
  };
}

/**
 * 查詢登入者身分、所屬班級與該班可用組別（一般學生嚴格依名單班級；管理者可切換測試／評分班級）
 */
function findStudentAndGroups_(ss, auth, config, requestedClassName) {
  var studentsData = readStudentsData_(ss);
  var defaultFallbackGroups = [];
  for (var g = 1; g <= 18; g++) {
    defaultFallbackGroups.push(String(g));
  }

  if (studentsData.studentsList.length === 0) {
    if (auth.isAdmin) {
      return {
        student: {
          studentId: auth.studentId,
          name: '系統管理者',
          className: DEFAULT_CLASS_NAME,
          group: 'ADMIN',
          isAdmin: true
        },
        classes: [DEFAULT_CLASS_NAME],
        selectedClass: DEFAULT_CLASS_NAME,
        groups: defaultFallbackGroups,
        byStudentId: studentsData.byStudentId
      };
    }
    throw new ApiAppError('STUDENTS_NOT_READY', '教師尚未匯入學生分組名單，請聯繫授課教師。');
  }

  var normalizedTargetId = auth.studentId.toUpperCase();
  var foundStudent = studentsData.byStudentId[normalizedTargetId] || null;

  if (auth.isAdmin) {
    var classes = studentsData.classes;
    var selectedClass = classes[0];
    if (requestedClassName && classes.indexOf(requestedClassName) !== -1) {
      selectedClass = requestedClassName;
    } else if (
      config &&
      config.activeClass &&
      config.activeClass !== ALL_CLASSES_KEY &&
      classes.indexOf(config.activeClass) !== -1
    ) {
      selectedClass = config.activeClass;
    } else if (foundStudent && classes.indexOf(foundStudent.className) !== -1) {
      selectedClass = foundStudent.className;
    }

    var adminGroups = (studentsData.groupsByClass[selectedClass] || []).slice();
    if (adminGroups.length === 0) {
      adminGroups = defaultFallbackGroups;
    }

    var adminIsInSelectedClass =
      foundStudent && foundStudent.className === selectedClass && foundStudent.group;

    return {
      student: {
        studentId: normalizedTargetId,
        name: adminIsInSelectedClass ? foundStudent.name : '系統管理者',
        className: selectedClass,
        group: adminIsInSelectedClass ? foundStudent.group : 'ADMIN',
        isAdmin: true
      },
      classes: classes,
      selectedClass: selectedClass,
      groups: adminGroups,
      byStudentId: studentsData.byStudentId
    };
  }

  if (foundStudent && foundStudent.group) {
    var studentClass = foundStudent.className || DEFAULT_CLASS_NAME;
    var studentGroups = (studentsData.groupsByClass[studentClass] || []).slice();
    return {
      student: {
        studentId: foundStudent.studentId,
        name: foundStudent.name,
        className: studentClass,
        group: foundStudent.group,
        isAdmin: false
      },
      classes: [studentClass],
      selectedClass: studentClass,
      groups: studentGroups,
      byStudentId: studentsData.byStudentId
    };
  }

  throw new ApiAppError(
    'STUDENT_NOT_FOUND',
    '查無學號「' + normalizedTargetId + '」的分組資料，請確認是否使用正確的學校帳號或聯繫授課教師。'
  );
}

/**
 * bootstrap 處理：回傳設定、學生身分、班級與組別清單及個人已繳交紀錄
 */
function handleBootstrap_(ss, config, lookup) {
  var student = lookup.student;
  var myReviewsInfo = readStudentReviews_(
    ss,
    student.studentId,
    lookup.selectedClass,
    lookup.byStudentId
  );

  var groupsPayload = lookup.groups.map(function (g) {
    return {
      group: g,
      isOwnGroup: g === student.group
    };
  });

  var isClassOpen =
    config.activeClass === ALL_CLASSES_KEY || lookup.selectedClass === config.activeClass;

  return {
    config: {
      courseName: config.courseName,
      isOpen: config.isOpen,
      activeClass: config.activeClass,
      requireAllGroups: config.requireAllGroups,
      minScore: config.minScore,
      maxScore: config.maxScore,
      minCommentLen: config.minCommentLen
    },
    student: student,
    classes: lookup.classes,
    selectedClass: lookup.selectedClass,
    isClassOpen: isClassOpen,
    groups: groupsPayload,
    hasSubmitted: myReviewsInfo.hasSubmitted,
    submittedAt: myReviewsInfo.submittedAt,
    myReviews: myReviewsInfo.myReviews
  };
}

/**
 * submitAllReviews 處理：單次整批驗證與寫入（依班級隔離，每位同學僅限繳交一次）
 */
function handleSubmitAllReviews_(ss, config, lookup, payload) {
  var student = lookup.student;
  var targetClass = lookup.selectedClass;
  var allGroups = lookup.groups;

  if (!config.isOpen && !student.isAdmin) {
    throw new ApiAppError('REVIEW_CLOSED', '目前尚未開放評分或評分已截止，無法送出。');
  }

  if (
    !student.isAdmin &&
    config.activeClass !== ALL_CLASSES_KEY &&
    student.className !== config.activeClass
  ) {
    throw new ApiAppError(
      'CLASS_NOT_OPEN',
      '目前僅開放「' + config.activeClass + '」評分，您所屬班級為「' + student.className + '」。'
    );
  }

  if (!payload || !Array.isArray(payload.reviews) || payload.reviews.length === 0) {
    throw new ApiAppError('INCOMPLETE_REVIEWS', '請先填寫其他組別的評分後再送出。');
  }

  var validGroupMap = {};
  var expectedTargets = [];
  for (var i = 0; i < allGroups.length; i++) {
    var g = allGroups[i];
    validGroupMap[g] = true;
    if (g !== student.group) {
      expectedTargets.push(g);
    }
  }

  var seenTargets = {};
  var validated = [];

  for (var j = 0; j < payload.reviews.length; j++) {
    var item = payload.reviews[j] || {};
    var targetGroup = String(item.targetGroup == null ? '' : item.targetGroup).trim();

    if (!targetGroup || !validGroupMap[targetGroup]) {
      throw new ApiAppError('INVALID_GROUP', '包含無效的組別編號：' + targetGroup);
    }
    if (targetGroup === student.group) {
      throw new ApiAppError(
        'SELF_REVIEW_FORBIDDEN',
        '不可針對自己所屬的第 ' + student.group + ' 組進行評分。'
      );
    }
    if (seenTargets[targetGroup]) {
      throw new ApiAppError('INVALID_GROUP', '第 ' + targetGroup + ' 組出現重複評分項目。');
    }
    seenTargets[targetGroup] = true;

    var rawScore = item.score;
    var scoreNum = typeof rawScore === 'number' ? rawScore : Number(rawScore);
    if (
      rawScore === '' ||
      rawScore === null ||
      rawScore === undefined ||
      !isFinite(scoreNum) ||
      Math.floor(scoreNum) !== scoreNum ||
      scoreNum < config.minScore ||
      scoreNum > config.maxScore
    ) {
      throw new ApiAppError(
        'INVALID_SCORE',
        '第 ' +
          targetGroup +
          ' 組的分數必須為 ' +
          config.minScore +
          ' 至 ' +
          config.maxScore +
          ' 之間的整數。'
      );
    }

    var comment = String(item.comment == null ? '' : item.comment).trim();
    if (comment.length < config.minCommentLen) {
      throw new ApiAppError(
        'COMMENT_TOO_SHORT',
        '第 ' + targetGroup + ' 組的評語至少需填寫 ' + config.minCommentLen + ' 個字。'
      );
    }
    if (comment.length > MAX_COMMENT_LENGTH) {
      throw new ApiAppError(
        'COMMENT_TOO_LONG',
        '第 ' + targetGroup + ' 組的評語不可超過 ' + MAX_COMMENT_LENGTH + ' 字。'
      );
    }

    validated.push({
      targetGroup: targetGroup,
      score: scoreNum,
      comment: comment
    });
  }

  if (config.requireAllGroups && validated.length !== expectedTargets.length) {
    throw new ApiAppError(
      'INCOMPLETE_REVIEWS',
      '請完成所有 ' + expectedTargets.length + ' 個其他組別的評分後再一起送出。'
    );
  }

  validated.sort(function (a, b) {
    return compareGroups_(a.targetGroup, b.targetGroup);
  });

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (lockErr) {
    throw new ApiAppError('SERVER_BUSY', '目前同時送出人數較多，請稍候幾秒後再重試一次。');
  }

  var submittedAt;
  try {
    var existing = readStudentReviews_(
      ss,
      student.studentId,
      targetClass,
      lookup.byStudentId
    );
    if (existing.hasSubmitted) {
      throw new ApiAppError(
        'ALREADY_SUBMITTED',
        '您已經完成繳交，每位同學僅限繳交一次，不可重複送出。'
      );
    }

    var reviewsSheet = ensureSheet_(ss, SHEET_NAMES.REVIEWS);
    if (reviewsSheet.getLastRow() === 0) {
      reviewsSheet.getRange(1, 1, 1, 9).setValues([[
        'review_id',
        '評分者學號',
        '評分者姓名',
        '班級',
        '評分者組別',
        '受評組別',
        '分數',
        '評語',
        '提交時間'
      ]]);
      styleHeaderRow_(reviewsSheet, 9);
      reviewsSheet.setFrozenRows(1);
    } else if (reviewsSheet.getLastRow() === 1) {
      var existingHeaders = reviewsSheet
        .getRange(1, 1, 1, reviewsSheet.getLastColumn())
        .getValues()[0]
        .map(function (h) {
          return String(h || '').trim();
        });
      if (existingHeaders.indexOf('班級') === -1) {
        reviewsSheet.getRange(1, 1, 1, 9).setValues([[
          'review_id',
          '評分者學號',
          '評分者姓名',
          '班級',
          '評分者組別',
          '受評組別',
          '分數',
          '評語',
          '提交時間'
        ]]);
        styleHeaderRow_(reviewsSheet, 9);
      }
    }

    var layout = getReviewsLayout_(reviewsSheet);
    var tz = Session.getScriptTimeZone() || 'Asia/Taipei';
    submittedAt = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd'T'HH:mm:ssXXX");

    var rowsToAppend = validated.map(function (item) {
      var reviewId = targetClass + '__' + student.studentId + '__' + item.targetGroup;
      if (layout.classCol === -1) {
        return [
          reviewId,
          student.studentId,
          sanitizeCell_(student.name),
          toSheetGroupValue_(student.group),
          toSheetGroupValue_(item.targetGroup),
          item.score,
          sanitizeCell_(item.comment),
          submittedAt
        ];
      }
      var row = new Array(layout.totalCols);
      for (var cIdx = 0; cIdx < layout.totalCols; cIdx++) {
        row[cIdx] = '';
      }
      row[layout.reviewIdCol] = reviewId;
      row[layout.reviewerIdCol] = student.studentId;
      row[layout.reviewerNameCol] = sanitizeCell_(student.name);
      row[layout.classCol] = sanitizeCell_(targetClass);
      row[layout.reviewerGroupCol] = toSheetGroupValue_(student.group);
      row[layout.targetGroupCol] = toSheetGroupValue_(item.targetGroup);
      row[layout.scoreCol] = item.score;
      row[layout.commentCol] = sanitizeCell_(item.comment);
      row[layout.submittedAtCol] = submittedAt;
      return row;
    });

    var startRow = reviewsSheet.getLastRow() + 1;
    reviewsSheet
      .getRange(startRow, 1, rowsToAppend.length, rowsToAppend[0].length)
      .setValues(rowsToAppend);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  var myReviews = {};
  for (var k = 0; k < validated.length; k++) {
    var rec = validated[k];
    myReviews[rec.targetGroup] = {
      score: rec.score,
      comment: rec.comment,
      submittedAt: submittedAt
    };
  }

  return {
    hasSubmitted: true,
    submittedAt: submittedAt,
    myReviews: myReviews
  };
}

/**
 * resetMyTestSubmission 處理：僅限管理者清除自己在目前選定班級於 Reviews 工作表的測試紀錄
 */
function handleResetMyTestSubmission_(ss, config, lookup, auth) {
  if (!auth || !auth.isAdmin) {
    throw new ApiAppError('FORBIDDEN', '僅限系統管理者可清除測試評分紀錄。');
  }

  var student = lookup.student;
  var targetClass = lookup.selectedClass;

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (lockErr) {
    throw new ApiAppError('SERVER_BUSY', '目前系統忙碌中，請稍後再試一次。');
  }

  try {
    var sheet = ss.getSheetByName(SHEET_NAMES.REVIEWS);
    if (sheet && sheet.getLastRow() >= 2) {
      var layout = getReviewsLayout_(sheet);
      var values = sheet.getDataRange().getValues();
      var targetId = student.studentId.toUpperCase();
      var rowsToDelete = [];

      for (var i = 1; i < values.length; i++) {
        var row = values[i];
        var reviewerId = String(
          row[layout.reviewerIdCol] == null ? '' : row[layout.reviewerIdCol]
        )
          .trim()
          .toUpperCase();
        if (reviewerId !== targetId) {
          continue;
        }
        if (layout.classCol !== -1) {
          var rowClass =
            String(row[layout.classCol] == null ? '' : row[layout.classCol]).trim() ||
            DEFAULT_CLASS_NAME;
          if (rowClass !== targetClass) {
            continue;
          }
        }
        rowsToDelete.push(i + 1);
      }

      if (rowsToDelete.length > 0) {
        for (var idx = rowsToDelete.length - 1; idx >= 0; ) {
          var endRow = rowsToDelete[idx];
          var startRow = endRow;
          while (idx > 0 && rowsToDelete[idx - 1] === startRow - 1) {
            idx--;
            startRow = rowsToDelete[idx];
          }
          sheet.deleteRows(startRow, endRow - startRow + 1);
          idx--;
        }
        SpreadsheetApp.flush();
      }
    }
  } finally {
    lock.releaseLock();
  }

  return handleBootstrap_(ss, config, lookup);
}

/**
 * getAdminDashboard 處理：回傳分班學生繳交狀況與各組評分統計及評語明細（僅限管理者）
 */
function handleGetAdminDashboard_(ss, config, auth, prefetchedStudentsData) {
  if (!auth || !auth.isAdmin) {
    throw new ApiAppError('FORBIDDEN', '僅限系統管理者可檢視管理總覽資料。');
  }

  var studentsData = prefetchedStudentsData || readStudentsData_(ss);
  var classSet = {};
  var groupSetByClass = {};

  for (var cIdx = 0; cIdx < studentsData.classes.length; cIdx++) {
    var clsName = studentsData.classes[cIdx];
    classSet[clsName] = true;
    groupSetByClass[clsName] = {};
    var clsGroups = studentsData.groupsByClass[clsName] || [];
    for (var gIdx = 0; gIdx < clsGroups.length; gIdx++) {
      groupSetByClass[clsName][clsGroups[gIdx]] = true;
    }
  }

  var reviewsSheet = ss.getSheetByName(SHEET_NAMES.REVIEWS);
  var submissionByClassAndStudent = {};
  var reviewsByClassAndGroup = {};
  var totalReviews = 0;
  var adminTestReviews = 0;

  if (reviewsSheet && reviewsSheet.getLastRow() >= 2) {
    var layout = getReviewsLayout_(reviewsSheet);
    var rValues = reviewsSheet.getDataRange().getValues();

    for (var j = 1; j < rValues.length; j++) {
      var rRow = rValues[j];
      var reviewerId = String(
        rRow[layout.reviewerIdCol] == null ? '' : rRow[layout.reviewerIdCol]
      )
        .trim()
        .toUpperCase();
      var reviewerName = String(
        rRow[layout.reviewerNameCol] == null ? '' : rRow[layout.reviewerNameCol]
      ).trim();
      var reviewerGroup = String(
        rRow[layout.reviewerGroupCol] == null ? '' : rRow[layout.reviewerGroupCol]
      ).trim();
      var targetGroup = String(
        rRow[layout.targetGroupCol] == null ? '' : rRow[layout.targetGroupCol]
      ).trim();
      var scoreNum = Number(rRow[layout.scoreCol]);
      var comment = String(
        rRow[layout.commentCol] == null ? '' : rRow[layout.commentCol]
      );
      var submittedAt = formatSheetTimestamp_(rRow[layout.submittedAtCol]);

      if (!reviewerId && !targetGroup) {
        continue;
      }

      var rawRowClass =
        layout.classCol !== -1
          ? String(rRow[layout.classCol] == null ? '' : rRow[layout.classCol]).trim()
          : '';
      var studentRecord = studentsData.byStudentId[reviewerId];
      var rowClass =
        rawRowClass || (studentRecord ? studentRecord.className : DEFAULT_CLASS_NAME);

      classSet[rowClass] = true;
      if (!groupSetByClass[rowClass]) {
        groupSetByClass[rowClass] = {};
      }

      totalReviews += 1;
      var isAdminTest = !studentRecord || reviewerGroup === 'ADMIN';
      if (isAdminTest) {
        adminTestReviews += 1;
      }

      if (reviewerId) {
        var subKey = rowClass + '__' + reviewerId;
        if (!submissionByClassAndStudent[subKey]) {
          submissionByClassAndStudent[subKey] = {
            reviewCount: 0,
            submittedAt: submittedAt || null
          };
        }
        submissionByClassAndStudent[subKey].reviewCount += 1;
        if (!submissionByClassAndStudent[subKey].submittedAt && submittedAt) {
          submissionByClassAndStudent[subKey].submittedAt = submittedAt;
        }
      }

      if (targetGroup) {
        groupSetByClass[rowClass][targetGroup] = true;
        if (!reviewsByClassAndGroup[rowClass]) {
          reviewsByClassAndGroup[rowClass] = {};
        }
        if (!reviewsByClassAndGroup[rowClass][targetGroup]) {
          reviewsByClassAndGroup[rowClass][targetGroup] = [];
        }
        reviewsByClassAndGroup[rowClass][targetGroup].push({
          reviewerId: reviewerId,
          reviewerName: reviewerName,
          reviewerGroup: reviewerGroup,
          score: isFinite(scoreNum) ? scoreNum : 0,
          comment: comment,
          submittedAt: submittedAt,
          isAdminTest: isAdminTest
        });
      }
    }
  }

  var sortedStudents = studentsData.studentsList.slice().sort(function (a, b) {
    var clsCmp = compareClasses_(a.className, b.className);
    if (clsCmp !== 0) return clsCmp;
    var grpCmp = compareGroups_(a.group || '9999', b.group || '9999');
    if (grpCmp !== 0) return grpCmp;
    return a.studentId.localeCompare(b.studentId);
  });

  var submittedStudents = 0;
  var studentStatuses = sortedStudents.map(function (st) {
    var info = submissionByClassAndStudent[st.className + '__' + st.studentId];
    var hasSubmitted = Boolean(info && info.reviewCount > 0);
    if (hasSubmitted) {
      submittedStudents += 1;
    }
    return {
      className: st.className,
      group: st.group,
      studentId: st.studentId,
      name: st.name,
      hasSubmitted: hasSubmitted,
      submittedAt: info ? info.submittedAt : null,
      reviewCount: info ? info.reviewCount : 0
    };
  });

  var allClasses = Object.keys(classSet).sort(compareClasses_);
  var groupSummaries = [];
  var totalGroups = 0;

  for (var ci = 0; ci < allClasses.length; ci++) {
    var cls = allClasses[ci];
    var grpNames = Object.keys(groupSetByClass[cls] || {}).sort(compareGroups_);
    if (grpNames.length === 0 && studentsData.studentsList.length === 0) {
      for (var dg = 1; dg <= 18; dg++) {
        grpNames.push(String(dg));
      }
    }

    totalGroups += grpNames.length;
    var classMembersMap = studentsData.membersByClassGroup[cls] || {};
    var classReviewsMap = reviewsByClassAndGroup[cls] || {};

    for (var gi = 0; gi < grpNames.length; gi++) {
      var grp = grpNames[gi];
      var list = (classReviewsMap[grp] || []).slice();
      list.sort(function (a, b) {
        var grpCmp = compareGroups_(a.reviewerGroup || '9999', b.reviewerGroup || '9999');
        if (grpCmp !== 0) return grpCmp;
        return a.reviewerId.localeCompare(b.reviewerId);
      });

      var count = list.length;
      var sum = 0;
      var maxScore = null;
      var minScore = null;

      for (var k = 0; k < count; k++) {
        var sc = list[k].score;
        sum += sc;
        if (maxScore === null || sc > maxScore) maxScore = sc;
        if (minScore === null || sc < minScore) minScore = sc;
      }

      groupSummaries.push({
        className: cls,
        group: grp,
        members: classMembersMap[grp] || [],
        reviewCount: count,
        averageScore: count > 0 ? Math.round((sum / count) * 100) / 100 : null,
        maxScore: maxScore,
        minScore: minScore,
        reviews: list
      });
    }
  }

  var tz = Session.getScriptTimeZone() || 'Asia/Taipei';
  var generatedAt = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd'T'HH:mm:ssXXX");

  return {
    generatedAt: generatedAt,
    config: {
      courseName: config.courseName,
      isOpen: config.isOpen,
      activeClass: config.activeClass,
      requireAllGroups: config.requireAllGroups,
      minScore: config.minScore,
      maxScore: config.maxScore,
      minCommentLen: config.minCommentLen
    },
    classes: allClasses,
    stats: {
      totalStudents: studentStatuses.length,
      submittedStudents: submittedStudents,
      totalGroups: totalGroups,
      totalReviews: totalReviews,
      adminTestReviews: adminTestReviews
    },
    students: studentStatuses,
    groupSummaries: groupSummaries
  };
}

/**
 * setReviewOpen 處理：僅限管理者切換 Config 工作表的 is_open（TRUE / FALSE）並回傳最新總覽
 */
function handleSetReviewOpen_(ss, auth, payload) {
  if (!auth || !auth.isAdmin) {
    throw new ApiAppError('FORBIDDEN', '僅限系統管理者可切換問卷開放狀態。');
  }
  if (!payload || typeof payload.isOpen !== 'boolean') {
    throw new ApiAppError('INVALID_REQUEST', '請提供有效的開放狀態（true / false）。');
  }

  updateConfigValue_(
    ss,
    'is_open',
    payload.isOpen ? 'TRUE' : 'FALSE',
    '是否開放學生繳交評分（TRUE / FALSE）'
  );

  var updatedConfig = getConfig_(ss);
  return handleGetAdminDashboard_(ss, updatedConfig, auth);
}

/**
 * setActiveClass 處理：僅限管理者設定 Config 工作表的 active_class（ALL 或指定班級）並回傳最新總覽
 */
function handleSetActiveClass_(ss, auth, payload) {
  if (!auth || !auth.isAdmin) {
    throw new ApiAppError('FORBIDDEN', '僅限系統管理者可設定開放評分班級。');
  }
  var raw = String(payload && payload.activeClass != null ? payload.activeClass : '').trim();
  if (!raw) {
    throw new ApiAppError('INVALID_REQUEST', '請選擇有效的班級設定。');
  }

  var normalized = raw.toUpperCase() === ALL_CLASSES_KEY ? ALL_CLASSES_KEY : raw;
  var studentsData = readStudentsData_(ss);
  if (normalized !== ALL_CLASSES_KEY && studentsData.classes.indexOf(normalized) === -1) {
    throw new ApiAppError(
      'INVALID_REQUEST',
      '查無指定的班級「' + normalized + '」，請從現有班級名單中選擇。'
    );
  }

  updateConfigValue_(
    ss,
    'active_class',
    sanitizeCell_(normalized),
    '開放評分班級（ALL 代表全部班級，或填指定班級名稱如 甲班）'
  );

  var updatedConfig = getConfig_(ss);
  return handleGetAdminDashboard_(ss, updatedConfig, auth, studentsData);
}

function updateConfigValue_(ss, key, value, description) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (lockErr) {
    throw new ApiAppError('SERVER_BUSY', '目前系統忙碌中，請稍後再試一次。');
  }

  try {
    var configSheet = ensureSheet_(ss, SHEET_NAMES.CONFIG);
    if (configSheet.getLastRow() === 0) {
      initDefaultConfigSheet_(configSheet);
    }

    var values = configSheet.getDataRange().getValues();
    var updatedRow = false;
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][0] || '').trim() === key) {
        configSheet.getRange(i + 1, 2).setValue(value);
        updatedRow = true;
        break;
      }
    }

    if (!updatedRow) {
      configSheet.appendRow([key, value, description || '']);
    }

    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

function initDefaultConfigSheet_(configSheet) {
  var defaultConfigRows = [
    ['key', 'value', '說明'],
    ['course_name', '課堂分組同儕互評', '顯示於網頁頂部的課程／活動名稱'],
    ['allowed_domain', 'nkust.edu.tw', '允許登入的學校 Google 信箱網域'],
    ['is_open', 'TRUE', '是否開放學生繳交評分（TRUE / FALSE）'],
    ['active_class', ALL_CLASSES_KEY, '開放評分班級（ALL 代表全部班級，或填指定班級名稱如 甲班）'],
    ['require_all_groups', 'TRUE', '是否規定必須評完所有其他組別才可送出（TRUE / FALSE）'],
    ['min_score', 0, '單一總分最低分（整數）'],
    ['max_score', 100, '單一總分最高分（整數）'],
    ['min_comment_len', 0, '評語最少字數門檻（0 代表選填）'],
    ['admin_emails', DEFAULT_ADMIN_EMAILS.join(','), '管理者測試信箱（多筆請以逗號分隔）']
  ];
  configSheet.getRange(1, 1, defaultConfigRows.length, 3).setValues(defaultConfigRows);
  styleHeaderRow_(configSheet, 3);
  configSheet.setFrozenRows(1);
  configSheet.autoResizeColumns(1, 3);
}

/**
 * 解析 Reviews 工作表欄位索引（相容舊版 8 欄與新版 9 欄含「班級」）
 */
function getReviewsLayout_(sheet) {
  if (!sheet || sheet.getLastRow() === 0 || sheet.getLastColumn() === 0) {
    return {
      totalCols: 9,
      reviewIdCol: 0,
      reviewerIdCol: 1,
      reviewerNameCol: 2,
      classCol: 3,
      reviewerGroupCol: 4,
      targetGroupCol: 5,
      scoreCol: 6,
      commentCol: 7,
      submittedAtCol: 8
    };
  }

  var lastCol = sheet.getLastColumn();
  var headers = sheet
    .getRange(1, 1, 1, lastCol)
    .getValues()[0]
    .map(function (h) {
      return String(h || '').trim();
    });

  var classCol = headers.indexOf('班級');
  var hasClass = classCol !== -1;

  function findCol(name, legacyIdx, newIdx) {
    var idx = headers.indexOf(name);
    if (idx !== -1) return idx;
    return hasClass ? newIdx : legacyIdx;
  }

  return {
    totalCols: Math.max(lastCol, hasClass ? 9 : 8),
    reviewIdCol: findCol('review_id', 0, 0),
    reviewerIdCol: findCol('評分者學號', 1, 1),
    reviewerNameCol: findCol('評分者姓名', 2, 2),
    classCol: classCol,
    reviewerGroupCol: findCol('評分者組別', 3, 4),
    targetGroupCol: findCol('受評組別', 4, 5),
    scoreCol: findCol('分數', 5, 6),
    commentCol: findCol('評語', 6, 7),
    submittedAtCol: findCol('提交時間', 7, 8)
  };
}

/**
 * 讀取指定學號與班級於 Reviews 工作表的已繳交紀錄
 */
function readStudentReviews_(ss, studentId, className, studentById) {
  var sheet = ss.getSheetByName(SHEET_NAMES.REVIEWS);
  var result = {
    hasSubmitted: false,
    submittedAt: null,
    myReviews: {}
  };

  if (!sheet || sheet.getLastRow() < 2) {
    return result;
  }

  var layout = getReviewsLayout_(sheet);
  var values = sheet.getDataRange().getValues();
  var targetId = studentId.toUpperCase();
  var targetClass = className || DEFAULT_CLASS_NAME;

  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    var reviewerId = String(
      row[layout.reviewerIdCol] == null ? '' : row[layout.reviewerIdCol]
    )
      .trim()
      .toUpperCase();
    if (reviewerId !== targetId) {
      continue;
    }

    var rawRowClass =
      layout.classCol !== -1
        ? String(row[layout.classCol] == null ? '' : row[layout.classCol]).trim()
        : '';
    var stRec = studentById ? studentById[reviewerId] : null;
    var rowClass = rawRowClass || (stRec ? stRec.className : DEFAULT_CLASS_NAME);
    if (rowClass !== targetClass) {
      continue;
    }

    var targetGroup = String(
      row[layout.targetGroupCol] == null ? '' : row[layout.targetGroupCol]
    ).trim();
    var score = Number(row[layout.scoreCol]);
    var comment = String(row[layout.commentCol] == null ? '' : row[layout.commentCol]);
    var ts = formatSheetTimestamp_(row[layout.submittedAtCol]);

    result.hasSubmitted = true;
    if (!result.submittedAt && ts) {
      result.submittedAt = ts;
    }
    if (targetGroup) {
      result.myReviews[targetGroup] = {
        score: score,
        comment: comment,
        submittedAt: ts
      };
    }
  }

  return result;
}

/**
 * 輔助函式
 */
function ensureSheet_(ss, name) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  return sheet;
}

function styleHeaderRow_(sheet, colCount) {
  var range = sheet.getRange(1, 1, 1, colCount);
  range.setFontWeight('bold');
  range.setBackground('#EEF2FF');
  range.setFontColor('#1E293B');
}

function compareClasses_(a, b) {
  var strA = String(a || '').trim();
  var strB = String(b || '').trim();
  if (strA === strB) return 0;

  var stemA = strA ? HEAVENLY_STEM_ORDER.indexOf(strA.charAt(0)) : -1;
  var stemB = strB ? HEAVENLY_STEM_ORDER.indexOf(strB.charAt(0)) : -1;
  if (stemA !== -1 && stemB !== -1) {
    if (stemA !== stemB) return stemA - stemB;
    return strA.localeCompare(strB);
  }
  if (stemA !== -1) return -1;
  if (stemB !== -1) return 1;
  return compareGroups_(strA, strB);
}

function compareGroups_(a, b) {
  var numA = Number(a);
  var numB = Number(b);
  var aIsNum = /^\d+$/.test(a) && isFinite(numA);
  var bIsNum = /^\d+$/.test(b) && isFinite(numB);

  if (aIsNum && bIsNum) {
    return numA - numB;
  }
  if (aIsNum) return -1;
  if (bIsNum) return 1;
  return a.localeCompare(b);
}

function toSheetGroupValue_(groupStr) {
  if (/^\d+$/.test(groupStr)) {
    return Number(groupStr);
  }
  return sanitizeCell_(groupStr);
}

function sanitizeCell_(value) {
  var str = String(value == null ? '' : value);
  if (!str) return '';
  if (/^[\t\r\n=+\-@]|^\s+[=+\-@]/.test(str)) {
    return "'" + str;
  }
  return str;
}

function formatSheetTimestamp_(val) {
  if (val instanceof Date) {
    var tz = Session.getScriptTimeZone() || 'Asia/Taipei';
    return Utilities.formatDate(val, tz, "yyyy-MM-dd'T'HH:mm:ssXXX");
  }
  return String(val == null ? '' : val).trim();
}

function parseBoolOrDefault_(val, defaultVal) {
  if (val === true || val === false) return val;
  var s = String(val == null ? '' : val).trim().toLowerCase();
  if (s === 'true' || s === '1' || s === 'yes') return true;
  if (s === 'false' || s === '0' || s === 'no') return false;
  return defaultVal;
}

function parseIntOrDefault_(val, defaultVal) {
  if (val === '' || val === null || val === undefined) return defaultVal;
  var n = Number(val);
  if (!isFinite(n)) return defaultVal;
  return Math.floor(n);
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
