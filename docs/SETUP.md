# 系統部署與上線設定教學

本指南說明如何將「輕量同儕互評系統」完整串接 **Google Sheets + Google Apps Script + Google OAuth + GitHub Pages** 並上線供同學使用。

---

## 步驟一：建立 Google 試算表與初始化工作表

1. 登入您的 Google 帳號，在 Google Drive 新增一份空白試算表（例如命名為 `課堂同儕互評資料表`）。
2. 點選上方選單 **擴充功能 > Apps Script**。
3. 將本專案 [backend-gas/Code.gs](../backend-gas/Code.gs) 的所有程式碼完整複製並覆蓋貼入編輯器中，按下 **Ctrl + S** 儲存。
4. 在上方工具列函式下拉選單選擇 `setupSheets`，點擊 **執行**：
   - 首次執行會跳出「需要授權」，請點擊 **審查權限 > 選擇帳號 > 進階 > 前往「未命名專案」（不安全）> 允許**。
5. 回到試算表，確認已自動建立以下 6 個工作表：
   - `Config`：課程設定（可修改 `course_name`、`is_open`、`active_class`、`min_score`、`max_score` 等）。
   - `Students`：學生分組名單（`班級`、`組別`、`學號`、`姓名`）。
   - `Reviews`：學生送出的評分紀錄（系統自動寫入，含 `班級` 欄位）。
   - `Summary`：依「班級 + 組別」自動統計之有效評分數、平均分、最高與最低分。
   - `AnonymousFeedback`：自動去除評分者身分的匿名評語彙整表（依班級與組別排序）。
   - `SubmissionStatus`：即時顯示各班每位同學「已繳交／未繳交」狀態。
6. 點選 `Students` 工作表，透過 **檔案 > 匯入 > 上傳** 選擇專案根目錄的 [甲班學生分組.csv](../甲班學生分組.csv)，匯入位置選擇「**取代目前的工作表**」，確認前四欄為 `班級`、`組別`、`學號`、`姓名`（共 52 筆 `甲班` 學生資料）。
7. **加入其他班級學生（例如 `乙班`）**：直接於 `Students` 工作表下方空白列接著貼上或匯入「附加至目前的工作表」，`班級` 欄填 `乙班`、組別從 `1` 開始編號即可（各班分數與組別完全獨立統計，不會混淆）。
   > **若為舊版 3 欄（無「班級」欄）已初始化過的試算表**：覆蓋貼上最新 [backend-gas/Code.gs](../backend-gas/Code.gs) 後，在 Apps Script 編輯器上方選擇函式 `migrateSheetsToMultiClass` 執行一次，即可自動為舊資料補上 `班級`（預設 `甲班`）並升級統計公式！

---

## 步驟二：申請 Google OAuth 2.0 用戶端 ID

1. 前往 [Google Cloud Console](https://console.cloud.google.com/)，建立新專案或選擇既有專案。
2. 左側選單進入 **API 和服務 > OAuth 同意畫面**：
   - User Type 建議選擇 **外部（External）**（若選內部僅限同機構 Workspace 帳號登入），填寫應用程式名稱與聯絡信箱後儲存。
   - **重要**：在「發布狀態」點擊 **發布應用程式（Publish App）** 改為正式發布狀態（無須提交敏感範圍審核，僅使用基本登入信箱資訊），否則未列入測試人員清單的學生將無法登入。
3. 進入 **API 和服務 > 憑證 > 建立憑證 > OAuth 用戶端 ID**：
   - 應用程式類型選擇 **網頁應用程式（Web application）**。
   - **已授權的 JavaScript 來源（Authorized JavaScript origins）** 請填入您的 GitHub Pages 網址根網域，例如：
     `https://<您的GitHub帳號>.github.io`
     > 注意：此處只需填到 `.github.io`，**不可**加上 Repository 子路徑或結尾斜線 `/`；若需本機開發測試，可另外新增 `http://localhost:5173`。
4. 建立完成後，複製畫面顯示的 **用戶端 ID**（格式為 `xxxxxxxxxxxx.apps.googleusercontent.com`）。

---

## 步驟三：設定 Apps Script 並部署為網頁應用程式

1. 回到 Google Sheets 的 **Apps Script 編輯器**。
2. 點選左側齒輪圖示 **專案設定 > 指令碼屬性 > 新增指令碼屬性**：
   - 屬性：`GOOGLE_CLIENT_ID`
   - 值：貼上步驟二複製的 Google OAuth 用戶端 ID，儲存屬性。
   - **選填屬性**：`ADMIN_EMAILS` — 填入管理者信箱（多筆請以逗號分隔，例如 `teacher@nkust.edu.tw,ta@nkust.edu.tw`），亦可改於試算表 `Config` 工作表設定 `admin_emails`。
3. 點擊右上角 **部署 > 新增部署**：
   - 選取類型：點擊齒輪選擇 **網頁應用程式**。
   - 執行身分：選擇 **我**。
   - 誰可以存取：選擇 **所有人**（前端網頁需跨網域呼叫此 API；學生身分與 `@nkust.edu.tw` 驗證仍由後端程式嚴格檢查，安全性不受影響）。
4. 點擊 **部署**，複製顯示的 **網頁應用程式網址**（結尾為 `/exec`）。
5. **健康檢查**：直接在瀏覽器貼上該 `/exec` 網址開啟，若顯示 `{"ok":true,"service":"GroupJudgingPlatform","status":"running",...}` 即表示後端部署成功。

---

## 步驟四：設定 GitHub Pages 自動部署

1. 在 GitHub 建立一個 Repository（例如 `GroupJudingPlatform`），將本專案程式碼推送至 `main` 或 `master` 分支。
2. 進入 GitHub Repository 的 **Settings > Secrets and variables > Actions**，切換到 **Variables** 分頁，新增以下 **Repository variables**（請勿建在 Secrets，前端建置時需要公開注入）：
   - **必填**：
     - `VITE_GOOGLE_CLIENT_ID`：貼上步驟二的 Google OAuth 用戶端 ID
     - `VITE_GAS_WEB_APP_URL`：貼上步驟三的 GAS Web App 部署網址（`.../exec`）
   - **選填（評語開關）**：
     - `VITE_REQUIRE_COMMENT`：控制是否顯示並強制要求填寫評語。未設定或設為 `True` 時，學生必須填寫每組評語才可送出；設為 `False` 時，前端會隱藏評語欄位且免填（請同時確認試算表 `Config` 分頁中的 `min_comment_len` 為 `0`）。
     > 注意：每次更改 Repository Variables 後，須至 **Actions > Deploy to GitHub Pages > Run workflow** 重新執行部署才會生效。
3. 進入 **Settings > Pages**：
   - **Build and deployment > Source** 選擇 **GitHub Actions**。
4. 進入 GitHub Repository 的 **Actions** 分頁：
   - 點選 **Deploy to GitHub Pages** 工作流程，點擊 **Run workflow** 手動觸發一次（或於 `main` 分支有任何新 commit 時自動觸發）。
5. 部署成功後，頁面即會顯示公開網址：`https://<您的GitHub帳號>.github.io/<Repository名稱>/`。

> **若使用 `<帳號>.github.io` 根網域 Repository**：請將 [.github/workflows/deploy.yml](../.github/workflows/deploy.yml) 中的 `VITE_BASE_PATH` 改為 `/`。

---

## 步驟五：課堂管理與上線前檢查

- **開啟／關閉評分與選擇開放班級**：可直接於管理者登入後的 **「管理總覽」** 頁面點擊 **「開啟問卷填寫 / 關閉問卷填寫」** 按鈕切換開關，或使用 **「開放班級」** 下拉選單指定僅開放特定班級（或 `全部班級`）；亦可直接修改試算表 `Config` 分頁中的 `is_open` 與 `active_class`。
- **管理者總覽與測試帳號（無須列入學生名單）**：
  - 系統採安全預設（Fail-secure）：預設管理員清單為空，必須透過 Apps Script **指令碼屬性 `ADMIN_EMAILS`** 或試算表 `Config` 工作表的 `admin_emails` 欄位設定授課教師／助教信箱（例如 `teacher@nkust.edu.tw`，多筆以逗號分隔），管理功能才會啟用。
  - 管理者登入後預設進入 **「管理總覽」**，可依班級（或全部班級）切換查看學生已繳交／未繳交名單、各組評分統計與匿名／實名評語明細，並匯出統計與匿名評語 CSV。
  - 點擊頂部 **「評分」** 分頁即可選擇欲評分的班級並操作評分或測試提交流程（即使 `is_open` 為 `FALSE` 尚未對學生開放亦可先行測試），送出後於結果頁點擊「**清除測試紀錄並重新測試**」即可刪除該班級的個人測試資料，不會污染正式成績或 `SubmissionStatus`。
  - > 若同時設定了指令碼屬性 `ADMIN_EMAILS` 與 `Config` 工作表中的 `admin_emails`，後端會自動合併去重兩邊的管理者名單；若兩者皆留空，則所有管理端點皆會拒絕存取（`FORBIDDEN`）。
