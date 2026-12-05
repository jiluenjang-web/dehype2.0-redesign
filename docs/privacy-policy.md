# Dehype 隱私權政策／Privacy Policy

最後更新：2026-12-05　·　適用版本：Dehype 0.1.0 以後

Dehype 是在本機運作的 Chrome 擴充功能，用來弱化購物頁上的促購訊號，並協助核對優惠、價格與預算。Dehype 沒有帳號系統，也不包含分析、廣告或遙測程式。

## 1. 存在你瀏覽器裡的資料

以下資料只存在目前 Chrome 設定檔的擴充功能儲存空間（`chrome.storage.local`），不會上傳到 Dehype：

| 資料 | 內容 | 保存方式 |
| --- | --- | --- |
| AI 設定 | 供應商、模型、API 金鑰、各項同意選項 | 直到你修改設定或清除資料。**API 金鑰沒有加密**，能使用這個 Chrome 設定檔的人都讀得到。 |
| 購物需求 | 預算、幣別、必要／加分／排除條件 | 直到你重設或清除資料 |
| 需求比對結果 | 最近一次比對的結果 | 修改需求時清除 |
| 決策回放 | 支援商品頁的瀏覽、停留時間、商品連結、規格與標價、購物按鈕點擊 | 最多 500 筆，超過 30 天的事件會自動刪除 |

回放不記錄結帳表單、付款或地址資料、帳號頁面、實際訂單，也會移除商品連結裡的追蹤參數。Temu 站內比價會在分頁的 `sessionStorage` 暫存搜尋狀態，讀取後即刪除。

你可以隨時在 **AI 設定 → 這台裝置上的資料 → 清除所有本機資料** 一次刪除上述所有資料，同時撤銷 AI 供應商的存取權限。移除擴充功能也會刪除這些資料。

## 2. 會離開你裝置的資料

Dehype 只在下列情況連線，且都由你的操作觸發：

1. **你選擇的 AI 供應商（選用）**。只有在你填入自己的 API 金鑰並勾選同意後才會使用，請求直接從你的瀏覽器送到 OpenAI、Google Gemini 或 Anthropic，不經過 Dehype。依功能傳送的內容：
   - 一鍵中性化的 AI 改寫：商品標題與簡短描述。
   - 需求比對：商品標題、簡短描述（蝦皮、momo、PChome、Amazon、eBay 另含目前選項），以及你儲存的必要／加分／排除條件。預算與標價一律在本機判定，不會送出。
   - 優惠檢查：每次另外詢問同意，只傳送擷取或貼上的優惠文字。
   - 決策回放分析（Gemini）：只在你按下分析時，傳送回放摘要。
   這些資料的處理受各供應商條款約束。
2. **公開匯率服務**。在 Amazon、eBay 按 **換算後比對** 時，向 `dehype-exchange-rates.jiluen-jang.chatgpt.site` 查詢 USD／TWD 匯率。請求不包含商品、價格、預算或任何個人資料。
3. **零售商官方網站**。站內比價會在背景分頁或暫時視窗開啟該零售商的官方搜尋頁；Temu 會以你目前的 Temu 登入狀態呼叫 Temu 官方搜尋。這些請求和你自己瀏覽該網站相同，受該網站的隱私權政策約束。

Dehype 不會出售、分享或轉移你的資料，也不會用於與上述功能無關的用途。

## 3. 權限說明

| 權限 | 用途 |
| --- | --- |
| `storage` | 在本機儲存上表的設定與紀錄 |
| `sidePanel` | 顯示 Dehype 側邊欄 |
| `activeTab`、`scripting` | 在你從側邊欄操作時，與目前分頁的商品頁溝通；必要時重新注入 Dehype 的內容腳本 |
| Temu 網站存取權 | 讀取商品頁並提供中性化、需求比對與比價 |
| 內容腳本網址（蝦皮、momo、PChome 24h、Amazon、eBay） | 只在商品頁與官方搜尋頁執行，讀取商品資訊與可見的優惠文字 |
| AI 供應商網址（選用權限） | 只有在你啟用 AI 時才要求；清除資料或停用 AI 時撤銷 |

## 4. 聯絡方式

對本政策有疑問，請在專案的 GitHub repository 開 issue，或聯絡專案維護者。政策變更會更新本頁日期。

---

## English summary

- Dehype has no account, analytics, advertising or telemetry.
- Settings, your API key, User Need, Need Match results and Decision Replay stay in `chrome.storage.local` on this Chrome profile. **The API key is stored without encryption.** Replay keeps at most 500 events and deletes events older than 30 days.
- **Clear all local data** in the side panel settings deletes everything and revokes AI provider access. Uninstalling the extension also deletes it.
- Data leaves the device only when you use a feature that needs it: optional AI requests go directly from your browser to the provider you chose, after you consent; the exchange-rate lookup carries no shopping data; price comparison opens the retailer’s own search page.
- Budget matching always runs on the device. Dehype never sells or shares your data.
