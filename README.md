# Frontend

Fred's POS 前端，使用 React、Vite 與 TypeScript。

## 開發環境

```bash
# 複製環境變數範本
cp .env.example .env

# 安裝套件
npm install

# 依環境變數產生 public/config.js
npm run generate:config

# 啟動開發伺服器
npm run dev
```

### 常用指令

```bash
npm run dev              # 開發伺服器（Vite）
npm run test             # 執行測試（vitest run）
npm run lint             # ESLint
npm run build            # 型別檢查並打包（會先跑 generate:config）
npm run preview          # 預覽打包結果
npm run generate:config  # 依環境變數產生 public/config.js
```

`npm run build` 會透過 `prebuild` 自動執行 `generate:config`。

## 環境變數

建置與產生設定時會讀取下列變數。這裡只列名稱，值請依環境填寫；不要把 client secret 或其他密鑰寫進前端。沒有 `VITE_` 前綴的同名變數也可使用。Google 登入設定見 [docs/google-sign-in.md](docs/google-sign-in.md)。

- `VITE_API_BASE_URL`（亦支援 `API_BASE_URL`）：後端 API Base URL
- `VITE_USE_MOCK`（亦支援 `USE_MOCK`）：是否啟用假資料 Mock 模式
- `VITE_API_TIMEOUT_MS`（亦支援 `API_TIMEOUT_MS`）：API 請求逾時時間（毫秒）
- `VITE_GOOGLE_CLIENT_ID`（亦支援 `GOOGLE_CLIENT_ID`）：Google Identity Services 網頁用戶端 ID（公開值，不是 client secret）
- `VITE_APP_TITLE`（亦支援 `APP_TITLE`）：網頁標題

測試站請把 `VITE_API_BASE_URL` 指向後端測試站的 API。

## 分支與部署

- `main`：正式站，對應 Vercel Production，使用正式環境的 Supabase 資料庫（由後端連線）。
- `develop`：測試站（staging），對應 `develop` 分支的 Vercel Preview，使用獨立的測試用 Supabase 資料庫。測試站前端的 `VITE_API_BASE_URL` 請指向後端測試站 API。

| 分支 | 環境 | 前端 | 後端 |
| --- | --- | --- | --- |
| `main` | 正式站 | https://freds-pos.vercel.app | https://freds-pos-be.vercel.app |
| `develop` | 測試站 | https://freds-pos-dev.vercel.app | https://freds-pos-be-dev.vercel.app |

測試站也可以用 Vercel 自動產生的分支網域：前端 `https://freds-pos-fe-git-develop-fred-s-pos.vercel.app`，後端 `https://freds-pos-be-git-develop-fred-s-pos.vercel.app`。`https://freds-pos-fe.vercel.app` 會導向正式站前端。

正式站與測試站可能共用同一個 Supabase pooler 主機，靠 Postgres 帳號 `postgres.<project-ref>` 區分。後端備份、清空、匯入等腳本會顯示確認用的「帳號@host:port/資料庫名稱」，不會顯示密碼。

GitHub 預設分支是 `develop`。一般功能請開 PR 到 `develop`，在測試站驗證後再上線。上線時開一支 `develop` → `main` 的 PR。緊急修正從 `main` 開 `hotfix/*` 分支，PR 合進 `main` 後，務必再把 `main` 合回 `develop`，以免下次上線蓋掉修正。

後端有 schema 變更時，先對測試站資料庫執行 `alembic upgrade head`，確認無誤後再對正式站執行。
