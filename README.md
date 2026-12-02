# 課堂分組同儕互評系統（GitHub Pages + Google Apps Script）

專為課堂分組報告設計的輕量級同儕互評系統，學生使用 **高科大 `@nkust.edu.tw` Google 帳號** 登入後，系統自動比對學號與分組名單，僅開放評分其他組別的分數（`0`–`100` 整數）與評語，且**每位同學僅限繳交一次**。

## 核心特色
- **零伺服器維運與零成本**：靜態前端部署於 GitHub Pages，後端 API 與資料庫採用 Google Apps Script + Google Sheets。
- **極簡學號比對**：直接擷取 `@nkust.edu.tw` 信箱前綴（轉大寫）比對 `Students` 工作表中的學號，免維護額外 Email 欄位。
- **嚴格防自評與單次繳交鎖定**：
  - 前端排除本組並自動暫存未送出草稿至 `sessionStorage`（關閉分頁即自動清除，避免共用電腦殘留）。
  - 送出前提供全組分數與評語二次確認視窗。
  - GAS 後端驗證 Google ID Token，強制阻擋評分本組（`SELF_REVIEW_FORBIDDEN`），並使用 `LockService` 確保每人僅限繳交一次（`ALREADY_SUBMITTED`）。
- **試算表自動統計**：內建 `setupSheets()` 自動建立成績統計（`Summary`）、匿名回饋（`AnonymousFeedback`）與全班繳交進度追蹤（`SubmissionStatus`）。

## 專案結構
```text
GroupJudingPlatform/
├── frontend/                   # Vite + React + TypeScript + Tailwind CSS 前端
├── backend-gas/Code.gs         # Google Apps Script 後端與一鍵初始化腳本
├── .github/workflows/deploy.yml# GitHub Pages 自動建置與部署設定
├── docs/
│   ├── SPEC.md                 # 開發規格書
│   └── SETUP.md                # 完整部署與上線設定教學
└── 甲班學生分組.csv             # 18 組共 52 位學生分組名單
```

## 快速開始
- 完整規格請參閱 [開發規格書](docs/SPEC.md)。
- 上線設定步驟請參閱 [部署與上線設定教學](docs/SETUP.md)。
