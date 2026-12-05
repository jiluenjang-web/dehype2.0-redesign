# Dehype 2.0 Redesign

Dehype 是一款 Chrome 擴充功能。它弱化商品頁上的倒數、促銷標記和催購文案，讓使用者保留原本的瀏覽與購買流程，同時查清優惠、比較價格、核對預算，並回顧自己的選購過程。

Redesign 延續原團隊為 Temu 建立的四項核心功能，將支援範圍擴大到 **蝦皮購物、momo 購物網、PChome 24h、Amazon.com 和 eBay.com**。Amazon 與 eBay 的美元、台幣預算也可使用公開匯率換算，無須申請金鑰。

## 原版團隊與分工

以下為原始 Dehype 的團隊分工，依[原始專案基線 `10cec2f`](https://github.com/ilsao/Dehype/commit/10cec2fe402eac25027ee9dd1224d6e57294c066)與原版署名整理。

| 成員 | 在原始版本負責的工作 |
| --- | --- |
| 羅晨恩 | 總工程師，負責 CI/CD、產品需求、架構設計、使用者流程及整合規劃。 |
| 鄭宇勛 | 串接 LLM API，開發 User Need 與 Chrome 側邊欄。 |
| 陳姝安 | 參與架構設計，負責網頁資料擷取、網站 adapter 與商品比價。 |
| 何家睿 | 開發頁面中性化、Decision Replay 與展示網站。 |
| 章繼綸 | 負責產品需求、擴充功能 UI、圖示設計、文件與展示素材。 |

原版以 Temu 為起點，已具備 **Neutralize、User Need、Price Comparing 和 Decision Replay**。這四項功能及其 Temu 基礎架構源自團隊共同開發。

## 章繼綸的後續貢獻

章繼綸在原版基礎上延伸產品需求、實作與展示，並使用 Codex 與 Claude 協助開發、測試及整理文件。

| 新增功能 | 完成的工作 |
| --- | --- |
| **優惠證據檢查** | 新增 Temu 的 Promotion Check，支援讀取商品頁、貼上條款和查看內建案例。可針對選定規格核對折扣、運費與賣場門檻，並提供優惠條件的證據檢查、選用的 AI 分類和後續查核建議。 |
| **AI 判定對照與報告匯出** | 同時顯示一筆優惠的本機判定與 AI 輔助判定，並可下載包含原文、證據和建議的文字報告。線上 reviewer 可重播 Qwen2.5-1.5B-Instruct 在本機執行合成優惠券案例的真實回應，另提供離線展示與可重跑的評估案例。 |
| **台灣三站支援** | 為蝦皮、momo、PChome 24h 新增優惠與商品資料擷取，將一鍵中性化、選用 AI 改寫、購物需求比對、站內比價及決策回放接到三站。補強蝦皮逐券低消與資格、momo 標價、PChome 規格、商品描述擷取與比價結果過少時的關鍵字回退。 |
| **Amazon 與 eBay** | 將優惠檢查與四項核心功能擴展到兩站。處理 eBay 官方商品描述框架、列表與表格，並在缺少可讀描述時顯示規格摘要。修正 Amazon 購物區標價讀取，以及切換規格時會更換商品編號、價格稍後才更新的回放問題。以實際選取的色塊辨認規格，避免把滑鼠預覽記成正式選擇。 |
| **跨幣別預算與公開匯率** | 將幣別加入 User Need 與預算判定，保留舊預算金額供使用者補選幣別。加入 Amazon、eBay 的 USD／TWD 雙向換算，部署 Dehype 公開匯率服務。畫面保留原標價和換算金額，並顯示來源、匯率日期及 Dehype 更新時間。商品價格、預算與換算計算留在本機。 |
| **驗收與發布** | 補上各站商品資料、規格切換、預算幣別和匯率查詢的回歸測試。以獨立 Chrome 視窗驗收官網流程，並更新原 redesign 儲存庫與擴充功能建置。 |
| **不需 AI 的需求比對** | 依六站驗收找出的缺口，讓 Temu 和其他五站一樣先在本機判定預算與明確條件，未設定 AI 也能使用。AI 只補本機無法確認的條件，預算與標價不再送給 AI；AI 失敗時保留本機結果並說明原因。 |
| **蝦皮比價與中性化補強** | 蝦皮商品頁的背景搜尋讀不到結果時，比照 PChome 改用短關鍵字開啟暫時搜尋視窗並自動關閉。中性化另以可見文字辨識加購優惠與限時特賣倒數，降低對網站 class 名稱的依賴。 |
| **本機資料與隱私** | 在設定頁說明 API 金鑰的儲存方式，新增需二次確認的「清除所有本機資料」，一併撤銷 AI 供應商權限。決策回放超過 30 天的事件自動刪除。撰寫中英雙語隱私權政策。 |
| **繁體中文介面與上架準備** | 以 `chrome.i18n` 為側邊欄、決策回放頁與商店名稱加入繁體中文，依瀏覽器語言切換。整理 manifest 名稱與版本、補齊 16／32／48／128px 圖示，並整理 Chrome Web Store 的單一用途、權限理由與資料揭露內容。 |
| **可維護性與自動驗收** | 將剩餘 JavaScript 改為 TypeScript，把三個約千行的大檔依功能拆分。建立六站去識別化頁面快照與回歸測試，以及載入建置版擴充功能的 Playwright 驗收腳本，可用快照或真實網站執行，並由 GitHub Actions 每週自動驗收，及早發現網站改版。 |

## 目前功能

### Neutralize｜一鍵中性化

隱藏辨識到的促銷區塊和催購提示，保留標價、規格、配送資訊與購買按鈕。可用 **Restore original page** 還原文字與區塊。選用 AI 改寫時，需先設定供應商並同意傳送可讀取的商品標題及短描述。模型回應無法套用時，仍可執行本機中性化。

eBay 可讀取官方商品描述框架裡可見的公開商品文字，包含段落、清單及表格。缺少可讀描述時，頁面會另顯示一份從商品規格擷取的摘要。

### User Need｜購物需求與跨幣別預算

可儲存預算上下限、幣別、必要條件、偏好與排除項目。六站都會先在本機判定：同幣別價格直接比對預算，商品文案明確標示的條件直接判定，資料不足時顯示待確認，不設定 AI 也能使用。設定 AI 後只會補上本機無法確認的條件，預算與標價不會送給 AI；AI 回應失敗時保留本機結果並標示原因。Amazon 和 eBay 的標價與預算分別使用 USD、TWD 時，可按 **換算後比對** 查詢目前可用匯率。查詢失敗時，維持無法判定的狀態。免金鑰換匯與選用的遠端 AI 設定各自獨立。

[公開 USD／TWD 匯率端點](https://dehype-exchange-rates.jiluen-jang.chatgpt.site/api/usd-twd.json)使用[台灣央行公開資料](https://data.gov.tw/dataset/7232)及官方收盤表，並以 [Frankfurter](https://frankfurter.dev/) 作為有來源標示的備援。每次點擊向 Dehype 查詢，後端暫存成功的查詢 15 分鐘。收盤匯率用於預算估算，實付以付款頁面為準。

### Price Comparing｜站內比價

以商品名稱衍生的關鍵字查詢零售商官方搜尋，整理可讀的單一標價、價格分布、最低價、中位數與最高價。台灣站可回傳最多 50 筆不同商品，從商品頁比價時會排除該商品。結果過少時可嘗試較短的商品類型關鍵字；蝦皮與 PChome 的背景分頁讀不到結果時，會改用短關鍵字開啟暫時搜尋視窗，讀完自動關閉。也能手動開啟官方搜尋頁再比較。各幣別分別呈現，eBay 使用固定價格商品。另行套用的優惠券和運費不納入標價比較。

### Analysis｜Decision Replay

在同一個本機工作階段記錄支援的商品瀏覽、停留時間、商品連結、規格變更及可辨識的購物按鈕點擊，最多保留 500 筆，超過 30 天的事件會自動刪除。時間軸會顯示網站、已辨識的規格與價格，並可附上頁面上的促銷訊號。購物按鈕事件只代表點擊。結帳表單、實際訂單、帳號頁面與背景比價分頁不會被記錄，商品連結中的追蹤參數也會移除。使用者另外設定 Gemini 並同意後，可選擇 **Analyze with Gemini** 分析回放摘要。

### Promotion Check｜優惠證據

在支援的商品頁選擇 **目前的商品頁**，就能查看可見的優惠文字、對應價格、已選規格及可辨識的限制。蝦皮可先展開賣場券清單，讓 Dehype 讀取各張券個別的低消與資格。momo 支援商品券、店券與點數等文字，PChome 支援信用卡登錄與 P 幣等文字。

如果條款在活動頁、登入後才出現，或讀取結果未包含該優惠，可使用對應平台的貼上條款功能，每行貼一筆優惠。報告會標明文字由使用者提供，分別呈現商品折抵、運費優惠和日後回饋。帳號資格、購物車組合或結帳金額無法從頁面確認時，會保留待確認狀態。

選用的 AI 分類會提出優惠類別和條件引文，再由本機程式核對引文是否出現在原文，以及是否能支持該條件。不明確的文案會保留為不確定。可下載含原文、分析結果與後續查核建議的文字報告。

### 介面語言與本機資料

側邊欄、決策回放頁與商店名稱提供英文與繁體中文，依 Chrome 的介面語言自動切換。

設定頁的 **這台裝置上的資料** 說明各項資料的存放位置：AI 設定與 API 金鑰存在 `chrome.storage.local` 且沒有加密，只會傳給你選擇的供應商。**清除所有本機資料** 會刪除金鑰、AI 設定、購物需求、需求比對結果與決策回放，並撤銷 AI 供應商的存取權限。完整說明見[隱私權政策](docs/privacy-policy.md)。

## 架構與技術

![Dehype redesign 架構與技術圖，顯示六站 adapters、Chrome 本機流程、選用 AI 與公開 USD／TWD 匯率服務](./img/architecture-redesign.svg)

商品原價、預算金額和換算運算留在擴充功能內。公開匯率端點只提供 USD／TWD 匯率與時間資訊。回放分析只有在使用者同意並主動執行時，才會把摘要傳給 Gemini。

| 位置 | 用途 |
| --- | --- |
| `extension/src/adapters/`、`extension/src/content/` | 各站 DOM 擷取、可逆的頁面中性化、商品與優惠資料正規化、比價搜尋及回放事件收集。 |
| `extension/src/sidepanel/`、`extension/src/background/` | Chrome 側邊欄、Manifest V3 Service Worker、功能訊息協調、選用的 AI 供應商與回放分析。 |
| `extension/src/shared/` | 需求、價格、幣別、優惠證據與決策回放的共用資料模型及規則。 |
| `backend/exchange-rate.mjs` | 公開匯率 Worker，回傳 USD／TWD 匯率、資料來源、匯率日期及擷取時間。 |
| `scripts/`、`docs/`、`website/` | 擴充功能建置驗證、離線 reviewer、評估案例、提交紀錄及獨立展示網站。 |
| `tests/fixtures/retailers/`、`scripts/acceptance/` | 六站去識別化的商品頁快照、快照回歸測試，以及載入建置版擴充功能的 Playwright 驗收。 |
| `extension/_locales/` | 英文與繁體中文的介面及商店文字。 |

擴充功能使用 TypeScript、HTML/CSS、Chrome Manifest V3 與 Vite，設定、購物需求和回放資料儲存在 `chrome.storage.local`。測試使用 Vitest 和 JSDOM，驗收使用 Playwright。遠端 AI 可選用 OpenAI、Gemini 或 Claude，Gemini 另用於回放分析。OpenBuild 的本機模型展示使用 Qwen 與 llama.cpp。

## 安裝與執行

使用 Node.js 22 系列（至少 22.22.2）、npm 和 Chrome。取得私人 redesign 專案的存取權後執行：

```sh
git clone https://github.com/jiluenjang-web/dehype2.0-redesign.git
cd dehype2.0-redesign
npm ci
npm test
npm run build
```

`npm run build` 會檢查型別、建置擴充功能並驗證 manifest、圖示與語系檔。在 Chrome 開啟 `chrome://extensions`，啟用 **Developer mode**，選擇 **Load unpacked**，指定 `dist/`。再開啟支援的商品頁，從工具列進入 Dehype 側邊欄。已有本機安裝時，可在擴充功能管理頁重新載入。

要使用遠端 AI，可在 **AI settings** 選擇供應商、填入自己的模型及 API 金鑰，閱讀資料傳送說明並儲存。金鑰保存在目前的 Chrome 設定檔。Promotion Check 另有單次的傳送同意選項。

### 驗收

`npm test` 會跑六站快照回歸測試。要在真的 Chrome 裡驗收建置版：

```sh
npm run build
npm install --no-save playwright && npx playwright install chromium
npm run acceptance                   # 以快照頁驗收六站中性化、還原與側邊欄
npm run acceptance -- --lang=zh-TW   # 繁體中文介面
npm run acceptance -- --live         # 開啟真實商品頁；遇到登入或驗證會標示為受阻
```

網站改版時，可用 `npm run capture:snapshot -- <retailer> <商品網址> --headed` 擷取去識別化的頁面片段，檢查並精簡後更新 `tests/fixtures/retailers/`。GitHub Actions 每週一執行一次驗收。

展示網站可在 `website/` 下執行 `npm ci` 與 `npm run dev`。

## 作品展示與驗收

| 展示 | 內容 |
| --- | --- |
| [OpenBuild Reviewer](https://dehype2-openbuild-demo.jiluen-jang.chatgpt.site/) | 重播真實本機 Qwen 對固定合成優惠券案例的已錄製回應，比較判定並下載報告。 |
| [Qwen 本機推論實錄](https://youtu.be/8PoRr2P4Q3k) | 38 秒錄影，展示本機模型推論、判定差異及報告匯出。 |
| [優惠檢查完整展示](https://youtu.be/bW91XzIA8k0) | 展示優惠檢查的操作流程。 |
| [原版 Dehype 展示網站](https://ilsao.github.io/Dehype/) | 原始團隊作品與 Temu 功能介紹。 |

執行 `npm run build:reviewer` 可產生離線 `dist/reviewer.html`。附上 `-- docs/openbuild-qwen-sample.json` 可重播保存的真實 Qwen 回應。若需要重新執行模型，依 [OpenBuild 本機推論說明](docs/ai-openbuild-submission.md)啟動本機 reviewer。執行 `npm run evaluate:promotions` 可重跑內建優惠案例；實際公開商品的評估另見[零售優惠追蹤紀錄](docs/retail-promotion-followup.md)。

Redesign 已在獨立 Chrome 視窗驗證 Amazon 與 eBay 的公開匯率查詢。Amazon 的台幣標價可換成美元，eBay 的美元標價可換成台幣，兩站均顯示來源、匯率日期與更新時間。兩站的加入購物車和立即購買按鈕也曾在離線分頁驗證點擊紀錄，過程沒有送出訂單。

## 限制與後續方向

- 網站 DOM、地區顯示與驗證頁可能影響商品讀取及搜尋結果。促銷資格仍以官網條款和實際結帳畫面為準。
- 選購紀錄是用於回顧的本機資料。促銷訊號和後續行為的先後順序不足以證明因果關係。
- 遠端 AI 受供應商、模型與網路影響。OpenBuild 的真實 Qwen 實錄使用固定的合成案例，涵蓋該次推論、判定與匯出流程。
- 目前以開發者模式載入。上架所需的圖示、語系、隱私權政策與權限說明已整理在 [Chrome Web Store 上架準備](docs/chrome-web-store.md)，螢幕截圖與政策網址仍需補上。跨瀏覽器與輔助操作測試尚未進行。

## 資料來源與授權

- 原始 Dehype 的程式、貢獻者署名與專案圖示沿用原專案授權。
- 央行收盤匯率取自[政府資料開放平臺](https://data.gov.tw/dataset/7232)，備援資料來源顯示為 Frankfurter。
- 選用的遠端 AI 服務依各供應商條款使用。第三方套件採各自授權，詳見套件 metadata；`lucide-react` 使用 ISC License。

本專案採用 [MIT License](LICENSE)。原始貢獻者的署名及授權條款保留於本專案。
