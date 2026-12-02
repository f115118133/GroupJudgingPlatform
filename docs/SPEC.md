# 輕量同儕互評系統 — 開發規格書（定案精簡版）

## 1. 專案概述

### 1.1 系統定位
本系統為架設於 **GitHub Pages** 的輕量級課堂同儕互評網頁應用程式，專為課堂分組報告情境設計（支援手機與桌機瀏覽器）。系統支援**多班級同時管理與資料隔離**，目前已整合甲班 **18 組、共 52 位學生**之分組名單於根目錄 [甲班學生分組.csv](../甲班學生分組.csv)。

### 1.2 設計原則
- **零伺服器維運與零成本**：靜態前端部署於 GitHub Pages，後端與資料儲存使用免費的 Google Apps Script (GAS) 與 Google Sheets。
- **極簡身分比對**：直接使用學校 Google 信箱（`@nkust.edu.tw`）的帳號前綴作為學號比對分組名單，無須額外維護 Email 欄位或複雜帳號系統。
- **每位同學僅限繳交一次**：填寫完成後一次整批送出（`submitAllReviews`），後端強制鎖定不可重複繳交或修改，送出後僅供唯讀檢視。
- **後端強制防呆**：所有身分驗證、「禁止幫自己組別評分」與「每人僅限繳交一次」皆於 GAS 後端強制執行，不依賴前端限制。

---

## 2. 系統架構與技術選型

### 2.1 技術堆疊
| 層級 | 選型 | 說明 |
| :--- | :--- | :--- |
| **前端託管** | GitHub Pages | 透過 GitHub Actions 自動建置並部署靜態頁面 |
| **前端框架** | Vite + React + TypeScript + Tailwind CSS | Mobile-First 響應式介面，方便學生以手機掃碼操作 |
| **身分驗證** | Google Identity Services (`gsi/client`) | 前端引導登入並取得 Google 簽發之 ID Token (JWT) |
| **後端 API** | Google Apps Script (Web App `doPost`) | 驗證 ID Token、比對組別、防自評、防重複繳交與寫入試算表 |
| **資料庫／教師後台** | Google Sheets | 直接匯入 `甲班學生分組.csv`，並即時接收評分紀錄與統計結果 |

### 2.2 身分驗證與評分資料流

```mermaid
sequenceDiagram
    actor Student as "學生 (手機/電腦瀏覽器)"
    participant FE as "前端 SPA (GitHub Pages)"
    participant Google as "Google Identity Services"
    participant GAS as "後端 API (Apps Script)"
    participant Sheet as "資料庫 (Google Sheets)"

    Student->>FE: 開啟評分網頁
    Student->>Google: 點擊「使用 @nkust.edu.tw 登入」
    Google-->>FE: 回傳已簽章之 ID Token (JWT)
    FE->>GAS: POST bootstrap (附帶 idToken)
    GAS->>GAS: 零網路前置檢查 JWT 結構、iss、aud、exp 與 hd
    GAS->>Google: 取得/快取 JWKS 公鑰 (每 6 小時，含 60 秒冷卻保護)
    Google-->>GAS: 回傳 RSA 公開金鑰清單
    GAS->>GAS: 本地 RS256 驗章並擷取學號 (轉大寫)
    GAS->>Sheet: 依學號查詢 Students 取得姓名與組別
    GAS-->>FE: 回傳系統設定、學生資訊、1～18 組清單與是否已繳交
    Student->>FE: 填寫其餘 17 組分數 (0–100) 與評語並確認送出
    FE->>GAS: POST submitAllReviews (附帶 idToken 與整批 reviews)
    GAS->>GAS: 重新驗證身分、防自評與分數範圍檢核
    GAS->>Sheet: 取得 ScriptLock 檢查未繳交後整批寫入 Reviews
    GAS-->>FE: 回傳提交時間與已鎖定之評分紀錄
```

---

## 3. 極簡身分驗證與防自評規則

### 3.1 學校信箱與學號擷取規則
1. 前端於 Google Identity Services 初始化時設定 `hosted_domain: "nkust.edu.tw"`（提示使用者優先選擇學校帳號），登入後取得 `idToken`。
2. 後端先進行零網路 JWT 前置檢核，再以快取的 Google JWKS 公鑰於本地完成 RS256 簽章驗證，取得已驗證的 `email` 與 `hd`：
   - 轉為小寫並檢查 `email_verified` 為 `true`、`iss` 為 Google 官方簽發者，且 `hd`（Hosted Domain）必須與 `@nkust.edu.tw` 完全一致，防止非學校 Workspace 核發之個人帳號冒用。
   - 直接以 `@` 符號分割，擷取前方字串並轉為**大寫**作為**學號**（例如 `c113118108@nkust.edu.tw` → `C113118108`）。
3. 持該學號比對 Google Sheets `Students` 工作表中的 `學號` 欄位，取得學生 `姓名` 與所屬 `組別`（無須於名單內額外維護 Email 欄位或密碼）。

### 3.2 防自評機制
- **前端導引**：於組別清單中將學生自身所屬組別鎖定標示為「本組（不開放評分）」，只開放對其餘 **17 組**填寫評分。
- **後端強制阻擋**：`submitAllReviews` 皆依 Token 反查學生真實 `組別`，逐筆檢查若任何一筆 `評分者組別 === 受評組別`，立即拒絕整批送出並回傳 `SELF_REVIEW_FORBIDDEN`。

---

## 4. 功能需求規格

### F1. 學校 Google 帳號登入與學號比對
- 首頁提供 Google 登入按鈕，明確標示限用 `@nkust.edu.tw` 帳號登入與「每人僅限繳交一次」。
- 例外狀況明確提示：
  - **非 `@nkust.edu.tw` 帳號**：拒絕進入，提示「請使用學校信箱（@nkust.edu.tw）登入」。
  - **網域正確但名單查無學號**：顯示擷取到的學號並提示「查無您的分組資料，請聯繫授課教師確認名單」。
  - **登入成功**：頂部顯示學生姓名、學號與所屬組別徽章（唯讀）。

### F2. 組別填寫清單與完成進度
- 由 `Students` 工作表動態彙整出第 `1`～`18` 組清單，依組別數字由小到大排序。
- 鎖定學生所屬本組後，顯示可評分的 **17 組**卡片清單與即時完成狀態。
- 頂部顯示填寫進度條（例如：`已完成填寫：5 / 17 組`）。

### F3. 單一總分與質性評語表單（單次整批繳交）
- **單一總分**：整數分數輸入（預設 `0`～`100` 分，上下限可由 `Config` 調整），搭配快捷滑桿與手機數字鍵盤支援。
- **質性評語（支援 GitHub Variables 開關）**：透過 GitHub Repository Variable `VITE_REQUIRE_COMMENT` 控制顯示與必填與否：
  - 未設定或設為 `True`（預設）：顯示多行評語欄位並強制**必填**（至少 1 字；若後台 `Config.min_comment_len` 大於 1 則依其門檻驗證；上限 1,000 字）。
  - 設為 `False`：前端隱藏評語輸入欄位且免填（送出時自動帶入空字串，試算表 `Config.min_comment_len` 需維持為 `0`）。
- **草稿暫存**：
  - 填寫過程中於瀏覽器 `sessionStorage` 自動暫存草稿（依學號與班級區分鍵值），同一分頁內逾時重登或管理者切換班級時可保留草稿且互不覆蓋；關閉分頁或瀏覽器即自動清除，且登入成功時會清除同一分頁中其他學號的殘留草稿，避免共用電腦外洩。
- **二次確認與單次鎖定**：
  - 按下「檢視並繳交評分」後開啟確認視窗，列出所有組別的分數與評語供核對。
  - 點擊「確認永久繳交」一次性送出整批評分；寫入成功後清除草稿並轉為唯讀收據畫面。
  - 後端透過 `LockService` 檢查 `Reviews` 表中是否已有該學號紀錄，若已存在直接回傳 `ALREADY_SUBMITTED`，確保每位同學絕對只能繳交一次。

### F4. 開放開關、班級控制與完整性檢核
- 後台 `Config` 提供 `is_open`（全域開放評分開關）、`active_class`（開放評分班級：`ALL` 代表全部班級依各自所屬班級評分，或指定單一班級如 `甲班`）與 `require_all_groups`（預設 `TRUE`，要求必須評完所有同班他組才可送出）。
- 當 `is_open` 為 `FALSE` 或學生所屬班級不符合 `active_class` 時，未繳交的學生會看到明確提示；已繳交的學生仍可登入檢視個人唯讀提交紀錄。

### F5. 教師與管理者功能（網頁總覽與 Google Sheets）
- **多班級名單匯入**：教師可將根目錄的 `甲班學生分組.csv`（4 欄：`班級`、`組別`、`學號`、`姓名`）匯入至 `Students` 工作表，後續若加入其他班級（如 `乙班`），直接往下新增列位並填入對應班級名稱即可；各班分組名單、評分紀錄與統計完全依班級隔離。
- **管理者總覽與測試白名單（`admin_emails`）**：採安全預設（預設為空），可透過 Apps Script 指令碼屬性 `ADMIN_EMAILS` 或 `Config` 工作表 `admin_emails` 欄位設定（例如 `teacher@nkust.edu.tw`，多筆以逗號分隔）。管理者登入後預設進入「**管理總覽**」頁面，可切換檢視各班或全部班級的學生繳交狀態（含篩選與搜尋）、各組統計與匿名／實名評語明細、直接開關問卷填寫與設定開放班級並匯出 CSV；亦可切換至「**評分**」分頁選擇班級進行評分或測試（即使 `is_open` 為 `FALSE` 亦可操作），送出後可於結果頁一鍵清除該班測試紀錄。
- **自動初始化與舊版升級**：透過 `setupSheets()` 一鍵建立多班級結構之 `Config`、`Students`、`Reviews`、`Summary`、`AnonymousFeedback` 與 `SubmissionStatus`；既有單班試算表可執行一次 `migrateSheetsToMultiClass()` 自動補齊「班級」欄位並更新統計公式。

---

## 5. 資料模型設計（Google Sheets Schema）

### 5.1 `Config`（系統設定，Key-Value 結構）
| key | 預設值範例 | 說明 |
| :--- | :--- | :--- |
| `course_name` | `課堂分組同儕互評` | 顯示於網頁標題列 |
| `allowed_domain` | `nkust.edu.tw` | 允許登入的學校信箱網域 |
| `is_open` | `TRUE` | 是否開放學生繳交評分 |
| `active_class` | `ALL` | 開放評分班級（`ALL` 代表全部班級，或填指定班級如 `甲班`） |
| `require_all_groups` | `TRUE` | 是否強制填完所有其他組別才可送出 |
| `min_score` | `0` | 單一總分最低分（整數） |
| `max_score` | `100` | 單一總分最高分（整數） |
| `min_comment_len` | `0` | 評語最少字數門檻（`0` 代表選填） |
| `admin_emails` | （預設空白；例：`teacher@nkust.edu.tw`） | 管理者測試信箱（多筆請以逗號分隔，亦支援指令碼屬性 `ADMIN_EMAILS`） |

### 5.2 `Students`（學生分組名單）
直接對應 `甲班學生分組.csv` 的四欄結構：

| 欄位名稱 | 型別 | 範例 | 說明 |
| :--- | :--- | :--- | :--- |
| `班級` | String | `甲班` | 學生所屬班級名稱（不同班級組別各自獨立） |
| `組別` | String / Number | `1` | 所屬組別（例如 `1`～`18`） |
| `學號` | String (PK) | `C113118108` | 學生學號（比對時統一轉大寫去空白） |
| `姓名` | String | `陳政佑` | 學生姓名 |

### 5.3 `Reviews`（評分紀錄）
| 欄位名稱 | 型別 | 範例 | 說明 |
| :--- | :--- | :--- | :--- |
| `review_id` | String (PK) | `甲班__C113118108__2` | 唯一主鍵，格式為 `` `${班級}__${學號}__${受評組別}` `` |
| `評分者學號` | String | `C113118108` | 後端依驗證後 Token 寫入 |
| `評分者姓名` | String | `陳政佑` | 由 `Students` 帶入 |
| `班級` | String | `甲班` | 所屬評分班級（學生由 `Students` 帶入；管理者依所選班級寫入） |
| `評分者組別` | String | `1` | 由 `Students` 帶入 |
| `受評組別` | String | `2` | 目標組別（後端強制檢核不可等於 `評分者組別`） |
| `分數` | Number | `92` | 整數分數（介於 `min_score`～`max_score`） |
| `評語` | String | `架構清楚，Demo 流暢。` | 質性回饋內容（經防公式注入處理） |
| `提交時間` | String | `2026-11-30T15:10:00+08:00` | ISO 8601 時間戳記 |

---

## 6. API 介面規格

> **GAS CORS 處理規範**：GitHub Pages 跨網域呼叫 Google Apps Script Web App 時，若使用 `Content-Type: application/json` 會觸發瀏覽器 CORS Preflight（`OPTIONS`）請求而失敗（GAS 未實作 `doOptions`）。因此前端所有請求統一使用 `POST`，並設定 `Content-Type: text/plain;charset=utf-8`，將 JSON 字串放於 Request Body，由 GAS 後端以 `JSON.parse(e.postData.contents)` 解析。

### 6.1 共用請求與回應格式
- **Request Body**：
  ```json
  {
    "action": "bootstrap | submitAllReviews | resetMyTestSubmission | getAdminDashboard | setReviewOpen | setActiveClass",
    "idToken": "<Google_ID_Token_JWT>",
    "payload": {}
  }
  ```
- **Response Body**：
  - 成功：`{ "ok": true, "data": { ... } }`
  - 失敗：`{ "ok": false, "error": { "code": "ERROR_CODE", "message": "錯誤說明" } }`

### 6.2 端點定義（6 個動作）

#### 1. `bootstrap`（登入驗證與初始資料載入）
- **輸入**：`action: "bootstrap"`、`idToken`、選填 `payload: { "className": "甲班" }`（僅對管理者切換測試班級有效，一般學生一律強制使用 `Students` 所屬班級）
- **成功回傳 `data`**：
  ```json
  {
    "config": {
      "courseName": "課堂分組同儕互評",
      "isOpen": true,
      "activeClass": "ALL",
      "requireAllGroups": true,
      "minScore": 0,
      "maxScore": 100,
      "minCommentLen": 0
    },
    "student": {
      "studentId": "C113118108",
      "name": "陳政佑",
      "className": "甲班",
      "group": "1",
      "isAdmin": false
    },
    "classes": ["甲班"],
    "selectedClass": "甲班",
    "isClassOpen": true,
    "groups": [
      { "group": "1", "isOwnGroup": true },
      { "group": "2", "isOwnGroup": false }
    ],
    "hasSubmitted": false,
    "submittedAt": null,
    "myReviews": {}
  }
  ```

#### 2. `submitAllReviews`（單次整批繳交全部他組評分）
- **輸入**：`action: "submitAllReviews"`、`idToken`、以及 `payload`（管理者可選填 `"className": "甲班"` 指定測試班級，一般學生一律鎖定其 `Students` 所屬班級）：
  ```json
  {
    "className": "甲班",
    "reviews": [
      { "targetGroup": "2", "score": 92, "comment": "架構清楚，Demo 流暢。" }
    ]
  }
  ```
- **後端強制檢核流程**：
  1. 驗證 `idToken` 並依學號查出 `student`（`班級`、`評分者組別`）。
  2. 檢查 `Config.is_open` 是否為 `TRUE`（`REVIEW_CLOSED`）及學生所屬班級是否符合 `active_class`（否則 `CLASS_NOT_OPEN`）。
  3. 檢查 `reviews` 陣列非空、無重複組別、所有 `targetGroup` 皆有效且無任一筆等於 `student.group`（否則 `SELF_REVIEW_FORBIDDEN`）。
  4. 若 `require_all_groups` 為 `TRUE`，檢查必須涵蓋該班所有其他組別（否則 `INCOMPLETE_REVIEWS`）。
  5. 檢查每一筆 `score` 為整數且介於 `min_score`～`max_score`，並檢查 `comment` 字數符合 `min_comment_len` 與上限 `1000` 字。
  6. 取得 `LockService.getScriptLock().waitLock(15000)`：
     - 掃描 `Reviews` 表是否已存在相同 `班級` 且 `評分者學號 === student.studentId`，若有則釋放鎖定並回傳 `ALREADY_SUBMITTED`。
     - 將所有列位依組別排序後一次整批寫入試算表（`setValues` + `flush`），釋放鎖定並回傳提交結果。
- **成功回傳 `data`**：
  ```json
  {
    "hasSubmitted": true,
    "submittedAt": "2026-11-30T15:15:30+08:00",
    "myReviews": {
      "2": {
        "score": 92,
        "comment": "架構清楚，Demo 流暢。",
        "submittedAt": "2026-11-30T15:15:30+08:00"
      }
    }
  }
  ```

#### 3. `resetMyTestSubmission`（管理者清除測試紀錄）
- **輸入**：`action: "resetMyTestSubmission"`、`idToken`、選填 `payload: { "className": "甲班" }`
- **後端檢核**：僅限登入信箱列於 `admin_emails` 的管理者呼叫，一般學生呼叫一律回傳 `FORBIDDEN`。
- **處理流程**：於 `LockService` 鎖定內刪除 `Reviews` 中屬於該管理者學號且符合指定班級的測試列，回傳該班最新 `bootstrap` 資料以便重新測試。

#### 4. `getAdminDashboard`（管理者檢視繳交狀況與各組評分）
- **輸入**：`action: "getAdminDashboard"`、`idToken`
- **後端檢核**：僅限登入信箱列於 `admin_emails` 的管理者呼叫，一般學生呼叫一律回傳 `FORBIDDEN`。
- **回傳 `data`**：包含 `generatedAt`、`config`、`classes`（依班級順序排列之所有班級名稱）、`stats`（總人數、已繳交人數、總組數、總評分筆數、管理者測試筆數）、`students`（含所屬 `className` 與每位學生的繳交狀態、時間）與 `groupSummaries`（含所屬 `className` 與各組組員、評分數、平均分、最高／最低分與評語明細）。

#### 5. `setReviewOpen`（管理者切換問卷開放狀態）
- **輸入**：`action: "setReviewOpen"`、`idToken`、`payload: { "isOpen": true | false }`
- **後端檢核**：僅限登入信箱列於 `admin_emails` 的管理者呼叫，一般學生呼叫一律回傳 `FORBIDDEN`。
- **處理流程**：於 `LockService` 鎖定內更新 `Config` 工作表中的 `is_open`（`TRUE` / `FALSE`）並回傳最新 `AdminDashboardData`。

#### 6. `setActiveClass`（管理者設定開放評分班級）
- **輸入**：`action: "setActiveClass"`、`idToken`、`payload: { "activeClass": "ALL" | "甲班" }`
- **後端檢核**：僅限登入信箱列於 `admin_emails` 的管理者呼叫，一般學生呼叫一律回傳 `FORBIDDEN`；且 `activeClass` 必須為 `ALL` 或存在於 `Students` 名單中的班級名稱，寫入前並經 `sanitizeCell_` 處理。
- **處理流程**：於 `LockService` 鎖定內更新 `Config` 工作表中的 `active_class` 並回傳最新 `AdminDashboardData`。

### 6.3 錯誤碼清單
| 錯誤碼 | 觸發情境 |
| :--- | :--- |
| `INVALID_TOKEN` | `idToken` 無效、過期、`aud` 不符或未驗證信箱 |
| `DOMAIN_NOT_ALLOWED` | 登入信箱非 `@nkust.edu.tw` |
| `STUDENT_NOT_FOUND` | 學號不在 `Students` 工作表名單內 |
| `FORBIDDEN` | 非管理者嘗試呼叫管理者專用操作（如 `resetMyTestSubmission`、`getAdminDashboard`、`setReviewOpen`、`setActiveClass`） |
| `REVIEW_CLOSED` | `is_open` 為 `FALSE`，目前未開放評分 |
| `CLASS_NOT_OPEN` | `active_class` 非 `ALL` 且學生所屬班級不符合目前開放班級 |
| `ALREADY_SUBMITTED` | 該學號已完成繳交，不可重複送出 |
| `INCOMPLETE_REVIEWS` | 尚未填滿所有應評組別（`require_all_groups` 為 `TRUE` 時） |
| `INVALID_GROUP` | `targetGroup` 不存在或重複指定組別 |
| `SELF_REVIEW_FORBIDDEN` | 嘗試評分自己所屬組別 |
| `INVALID_SCORE` | 分數非整數或超出 `min_score`～`max_score` 範圍 |
| `COMMENT_TOO_SHORT` | 評語字數低於 `min_comment_len` |
| `COMMENT_TOO_LONG` | 評語超過 1,000 字上限 |
| `RATE_LIMITED` | 同一帳號於短時間內請求次數超過速率上限 |
| `SERVER_BUSY` | 同時送出人數過多導致取得鎖定逾時（可引導學生重試） |

---

## 7. 必要資安與防呆機制

1. **後端本地 JWKS RS256 驗章與配額防濫用機制**：
   - **零網路前置檢核**：先在本地驗證請求大小上限（200 KB）、`action` 合法白名單、JWT 三段 Base64URL 格式、Header（`alg === "RS256"` 與合法 `kid`）、`iss`（僅限 `https://accounts.google.com` 或 `accounts.google.com`）、`aud === CONFIGURED_GOOGLE_CLIENT_ID`、`email_verified`、`exp`/`nbf` 以及 `hd`（Hosted Domain）。未通過前置檢核的假請求直接拒絕，**不消耗任何對外網路配額或試算表讀取配額**。
   - **本地 RSA-SHA256 驗章與公鑰快取**：透過 `https://www.googleapis.com/oauth2/v3/certs` 取得 Google JWKS 公開金鑰後於 `CacheService` 快取 6 小時，並在 GAS V8 以純 `BigInt` 實作 RFC 8017 RSASSA-PKCS1-v1_5 SHA-256 驗章。
   - **冷卻保護、速率限制與即時權限計算**：遇未知 `kid` 最多每 60 秒才允許向 Google 重拉一次公鑰清單（防止假 `kid` 洪泛耗盡 `UrlFetchApp` 配額）；有效與無效 Token 之 SHA-256 雜湊結果亦快取於 `CacheService`（最多 5 分鐘），但快取**僅保存身分資訊（`email`、`studentId`）**，`isAdmin` 權限於每次請求依最新 `Config` 與指令碼屬性即時重算（移除管理者即刻生效）。Token 驗章後立即依 `email` 執行每 10 秒 12 次的固定時間窗速率限制（`RATE_LIMITED`），並延遲讀取 `Students` 工作表。
   - **學校 Workspace `hd` 嚴謹檢核**：所有學校網域帳號（含學校網域管理者）皆強制比對 Token 內的 `hd` 欄位必須符合 `allowed_domain` 且等於信箱網域，防止個人註冊帳號冒用學校學號。
   - **零信任前端**：後端完全忽略任何來自前端的學號或組別參數，身分一律由驗章後的 `email` 反查得出。
2. **學生端資料隔離與安全預設**：
   - 管理者清單採安全預設（預設為空），未設定時管理端點一律拒絕；`bootstrap` 僅回傳學生個人的 `myReviews`；他人評分與全班完整名單絕不透過 API 傳給學生端；`getAdminDashboard` 與 `resetMyTestSubmission` 僅限 `admin_emails` 呼叫。
3. **併發寫入鎖定與防連點**：
   - 寫入 `Reviews` 工作表時強制透過 `LockService.getScriptLock()` 排隊檢查與寫入，防止同一帳號雙開分頁或連點造成重複繳交。
4. **完整公式注入防護（OWASP Formula Injection Guard）**：
   - 寫入 Google Sheets（含 `Reviews` 評分資料與 `Config.active_class`，皆經 `sanitizeCell_`）與前端匯出 CSV（`escapeCsvCell`）前皆檢查字串開頭，凡開頭為 `=`、`+`、`-`、`@`、Tab（`\t`）、換行（`\r`、`\n`）或空白後接 `=+-@` 者，一律補上前導單引號 `'`，避免觸發試算表或 Excel 公式執行；`setActiveClass` 並先以 `Students` 班級清單白名單驗證。
5. **前端內容安全政策（Content Security Policy）與點擊劫持防護**：
   - 正式建置之 [frontend/index.html](../frontend/index.html) 內嵌嚴格 CSP `<meta>` 策略，`script-src` 僅允許 `'self'` 與 `https://accounts.google.com/gsi/client`（停用 `'unsafe-inline'` 與 `'unsafe-eval'`），`connect-src` 限縮於 `'self'`、Google GIS 與 GAS 網域，`object-src` 設為 `'none'`。
   - [frontend/src/main.tsx](../frontend/src/main.tsx) 掛載前先檢查 `window.self !== window.top`，若偵測到被 `<iframe>` 嵌入則嘗試跳脫並拒絕渲染評分介面，防範點擊劫持。

---

## 8. 專案目錄結構

```text
GroupJudingPlatform/
├── frontend/                   # Vite + React + TypeScript + Tailwind CSS 前端
│   ├── src/
│   │   ├── components/         # 登入畫面、評分表單、送出確認視窗、唯讀收據畫面
│   │   ├── services/           # GAS API 呼叫與草稿暫存
│   │   ├── types/              # TypeScript 型別定義
│   │   └── App.tsx
│   ├── vite.config.ts          # 設定 GitHub Pages base 路徑
│   └── package.json
├── backend-gas/
│   └── Code.gs                 # GAS Web App 後端程式與試算表一鍵初始化腳本
├── .github/
│   └── workflows/
│       └── deploy.yml          # GitHub Actions 自動建置並部署至 GitHub Pages
├── docs/
│   ├── SPEC.md                 # 本開發規格書（已定案）
│   └── SETUP.md                # Google Cloud OAuth、試算表、GAS 與 GitHub Pages 設定教學
├── README.md                   # 專案說明與快速啟用總覽
├── .gitignore
└── 甲班學生分組.csv             # 已整理完成的 18 組 52 人分組名單
```
