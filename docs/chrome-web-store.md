# Chrome Web Store 上架準備

這份文件整理上架表單需要的內容。程式端已完成的項目以 ✅ 標示，仍需人工處理的以 ⬜ 標示。

## 套件

- ✅ manifest 名稱與描述改由 `_locales` 提供（英文預設，另有 `zh_TW`），版本 `0.1.0`。
- ✅ 圖示：`img/icon-16.png`、`icon-32.png`、`icon-48.png`、`icon-128.png`（128px 版本保留 Web Store 建議的透明邊）。
- ✅ `npm run build` 會檢查四種圖示、`default_locale` 與兩份語系檔的鍵是否一致。
- ⬜ 打包：執行 `npm run build`，把 `dist/` 內的檔案（不是 `dist` 資料夾本身）壓成 zip 上傳。

## 商店資訊

| 欄位 | 內容 |
| --- | --- |
| 名稱 | 由 `_locales/*/messages.json` 的 `appName` 提供 |
| 簡短描述 | 由 `appDescription` 提供（132 字元內） |
| 類別 | Shopping |
| 語言 | English、中文（繁體） |
| 隱私權政策網址 | ⬜ 將 [privacy-policy.md](privacy-policy.md) 發布到公開網址（例如 GitHub Pages 或展示網站）後填入 |
| 螢幕截圖 | ⬜ 1280×800 或 640×400，建議 3–5 張：中性化前後、需求比對、站內比價、決策回放 |
| 宣傳圖 | ⬜ 小型宣傳圖 440×280（選填） |

## 單一用途說明

> Dehype helps shoppers make calmer decisions on supported shopping sites: it softens urgency and promotional cues on product pages and shows the user's own budget, requirements, same-site prices and browsing history next to the product.

## 權限理由

| 權限 | 填寫內容 |
| --- | --- |
| `storage` | Saves the user's settings, purchase intent and local decision replay on the device. |
| `sidePanel` | The extension's interface is a side panel opened from the toolbar button. |
| `activeTab` | Talks to the product page in the current tab when the user presses a button in the side panel. |
| `scripting` | Re-injects Dehype's own content script into the active tab if the page was open before the extension was installed or updated. |
| Host permission `temu.com` | Reads Temu product pages to neutralize promotional elements, check the user's budget and compare same-site prices. |
| Content script matches | Runs only on product and official search pages of the supported retailers to read product facts and visible offer wording. |
| Optional hosts (OpenAI, Gemini, Anthropic) | Requested only when the user enables an AI provider with their own API key; revoked when AI is disabled or local data is cleared. |
| Remote code | None. All code is bundled in the package. |

## 資料使用揭露（Privacy practices 分頁）

- 收集的資料類型：**網站內容**（商品標題、標價、規格、可見的優惠文字）、**使用者活動**（在支援商品頁的瀏覽與點擊，只存在本機）。
- 不收集：個人識別資訊、健康、財務與付款資訊、驗證資訊、個人通訊、位置、網頁瀏覽紀錄（僅支援商品頁的回放，且只存在本機）。
- 勾選三項聲明：不出售給第三方；不用於與單一用途無關的目的；不用於判斷信用或放貸。
- 說明：資料預設只存在本機。使用者自行提供 API 金鑰並同意後，所選功能需要的文字才會直接送到該 AI 供應商。

## 上架前仍建議完成

1. ⬜ 在乾淨的 Chrome 設定檔，以英文與繁體中文介面各載入一次 `dist/`，確認側邊欄與商店名稱都正確切換。
2. ⬜ 跑 [docs/six-retailer-acceptance.md](six-retailer-acceptance.md) 的待驗項目（蝦皮中性化、AI 改寫、Gemini 回放分析、「立即購買」回放）。
3. ⬜ 用 `scripts/acceptance` 的快照驗收確認六站沒有改版造成的失敗。
