  
\# 股票數據處理與分析系統操作手冊

\#\# 專案概述 (Project Overview)  
本專案旨在建立一個集股票數據處理、技術指標增量計算（Google Apps Script）、歷史策略回測（Python），以及數據查詢展示（Google Apps Script Web App）於一體的綜合系統。

\---

\#\# 一、 後端服務 (Backend Service)

\#\#\# 1.1 核心服務流程概覽  
整個後端數據流程分為三個主要階段：**\*\*數據生成 (GAS)\*\***、**\*\*回測與結果生成 (Python)\*\***、**\*\*結果匯入與整合 (GAS)\*\***。

\#\#\#\# 🎯 技術棧  
\* **\*\*增量/匯入/整合/日誌:\*\*** Google Apps Script (GAS)  
\* **\*\*回測:\*\*** Python (Pandas)

\#\#\#\# 1.1.1 每日增量計算流程 (GAS)

| 階段 | 檔案名稱 | 核心函式 | 功能描述 |  
| :--- | :--- | :--- | :--- |  
| **\*\*I. 流程控制\*\*** | \`Entry\_Daily\_increment.js\` | \`runDailyMaster()\` | 總入口。負責 **\*\*鎖定\*\*** (Master Lock)、**\*\*冪等性檢查\*\***（\`DAILY\_PROCESS\_COMPLETED\` 旗標）和週末跳過判斷。 |  
| **\*\*II. 核心計算\*\*** | \`Entry\_Daily\_increment.js\` | \`runDispatcher()\` | **\*\*接力運行\*\***機制：讀取 \`LAST\_SYMBOL\_INDEX\` 實現防超時續跑。對每筆股票執行指標增量計算。 |  
| **\*\*III. 指標更新\*\*** | \`Helper\_daily\_inc.js\` | \`\_updateIndicatorsIncrements()\` | 執行日線指標 (SMA, EMA, MACD, KDJ) 的**\*\*遞歸增量計算\*\***。 |  
| **\*\*IV. 月線處理\*\*** | \`Helper\_daily\_inc.js\` | \`CalculateMonthlyIndicators()\` | 處理月度聚合 (\`M\_agg\_json\`) 和月線指標的**\*\*跨月更新或月中修正\*\***。 |  
| **\*\*V. 數據驗證\*\*** | \`Helper\_daily\_inc.js\` | \`trackUpdates\` / \`performValidationAndLog\` | **\*\*髒資料追蹤 (Dirty Tracking)\*\***：比較新舊數據行，驗證關鍵欄位是否更新。 |  
| **\*\*VI. 錯誤處理\*\*** | \`Entry\_Daily\_increment.js\` | \`\_addToRecalcQueue\` | 單筆股票計算失敗時，設置 \`need\_recalc\_flag \= true\` 並寫入錯誤訊息 (\`last\_error\_msg\`)，通知外部系統修復。 |

\---

\#\#\# 1.2 資料完整性與變動追蹤 (Dirty Tracking)

為確保增量計算的準確性，系統在寫回資料庫前會執行追蹤。在正常運行下，以下關鍵欄位必須更新：

| 欄位名稱 (COL) | 預期更新狀態 | 正常不更新的解釋 (Unchanged) |  
| :--- | :--- | :--- |  
| \`last\_date\_processed\` | **\*\*Y\*\*** | 流程控制旗標，必須更新為當日日期。 |  
| \`closeHistory\_60\` | **\*\*Y\*\*** | 每日收盤價滾動窗口。 |  
| \`SMA5/20/60\`, \`EMA12/26\` | **\*\*Y\*\*** | 每日增量計算的技術指標。 |  
| \`K\_prev/D\_prev/J\_prev\` | **\*\*Y\*\*** | KDJ 的每日遞歸值。 |  
| \`M\_agg\_json\` | **\*\*Y\*\*** | 月度聚合數據，每日修正或跨月新增時更新。 |  
| \`M\_current\_month\` | **\*\*Y/N\*\*** | **\*\*N：\*\*** 月中修正時不變；**\*\*Y：\*\*** 跨月時必須更新。 |

\---

\#\#\# 1.3 結果匯入與整合流程 (GAS)

| 階段 | 檔案名稱 | 核心函式 | 功能描述 |  
| :--- | :--- | :--- | :--- |  
| **\*\*I. 指標/回測匯入\*\*** | \`import\_master2\_from\_py.js\` | \`import\_master()\` | **\*\*安全匯入\*\***: 讀取 Python 生成的 Indicator CSV 和 Backtest Stats CSV。寫入前會先建立 **\*\*\`indicator*\_cache\` 備份\*\*。 |***  
***| \*\*II. 錯誤回滾\*\* | \`import\_master2\_from\_py.js\` | \`manualRollbackToLatestIndicatorBackup()\` | 手動或在匯入失敗時，將 \`indicator\_cache\` 恢復到最新的備份狀態。 |***  
***| \*\*III. 欄位整合\*\* | \`Integrate\_fields.js\` | \`runIntegrateFields()\` | \*\*數據彙總\*\*: 將 \`Indicator\_cache\` (技術指標)、\`Financial\_catche\` (財務數據) 和 \`backtest\_stats\` (回測績效) 整合到單一的輸出 Sheet (\`StockInfo\`)，供前端查詢使用。 |***  
***| \*\*IV. 日誌歸檔\*\* | \`LogArchiver.js\` | \`runLogArchiver()\` | \*\*冷熱管理\*\*: 定期清理 \`log\` Sheet 中超過設定天數 (\`olderThanDays\`) 的記錄，將其匯出成 JSON 檔案歸檔到 Google Drive，維持 Sheet 效能。 |***

***\---***

***\#\#\# 1.4 財務回測服務 (Financial Backtesting Service \- Python)***

***\#\#\#\# 🎯 核心模組***  
***\* \*\*檔案名稱:\*\* \`backtest\_module.py\`***  
***\* \*\*用途:\*\* 針對歷史數據執行一系列內建策略，並輸出詳細的交易日誌與績效摘要。***

***\#\#\#\# 執行回測指令***  
***回測模組主要通過以下函式呼叫：***

***| 執行方式 | 核心函式 | 目的 |***  
***| :--- | :--- | :--- |***  
***| \*\*單一股票\*\* | \`run\_backtest\_for\_sid()\` | 測試單一股票或在批量處理中異步呼叫。 |***  
***| \*\*批量處理\*\* | \`run\_backtest\_batch()\` | 處理整個市場或指定列表的股票。 |***

***\*\*範例 (在 Python 環境中運行):\*\****  
***\`\`\`python***  
***python backtest\_module.py***   
***\# 程式將從 'sample\_data.json' 檔案載入資料進行測試。***

#### **結果輸出結構**

回測結果統一輸出至 **backtest\_output/{RUN\_VERSION}/** 目錄下。

| 檔案名稱 | 內容描述 | 格式 |
| :---- | :---- | :---- |
| summary\_backtest\_{RUN\_VERSION}.json/csv | 所有股票-策略的績效摘要。 | JSON / CSV |
| sid\_{sid}\_{strategy}\_trades\_{RUN\_VERSION}.json | 單一股票-單一策略的詳細交易記錄。 | JSON |

## ---

**三、 前端系統 (Frontend System)**

### **2.1 數據查詢與展示 (Google Apps Script Web App)**

#### **🎯 技術棧**

* **技術:** Google Apps Script Web App / HTML / CSS / JavaScript  
* **核心檔案:** code.js (後端邏輯)、commonScript.js (前端 UI/交互)

#### **2.1.1 部署與啟動指南**

| 步驟 | 檔案名稱 | 操作 | 說明 |
| :---- | :---- | :---- | :---- |
| **1\. 邏輯更新** | code.js / commonScript.js | **直接覆蓋** (Copy & Paste) | 替換掉舊檔案，以確保新的篩選邏輯和 Accordion UI 結構生效。 |
| **2\. 樣式更新** | mainStyle.css (或 .html) | **增貼或替換** | 確保新的 CSS 樣式支持**可展開/收合 (Accordion)** 篩選面板。 |
| **3\. 部署發布** | GAS 編輯器 | **「部署」** $\\rightarrow$ **「新增部署作業」** | 必須發布新的 Web App 版本，才能使前端 (HTML/CSS/JS) 的變更生效。 |

#### **2.1.2 查詢操作說明**

1. **Accordion 篩選：** 篩選面板採用**可展開/收合**的子分類結構，點擊分類標題（如「技術指標」、「回測結果」）來展示或隱藏條件。  
2. **布林值篩選：** 對於布林 (Boolean) 欄位，除了 **是 / 否** 之外，新增了 **\-- 不限制 \--** 選項，允許使用者在查詢時忽略該條件。  
3. **執行查詢：** 設定條件後，點擊\*\*「查詢」\*\*按鈕。  
4. **查詢摘要：** 查詢結果上方會自動顯示本次查詢所使用的所有條件摘要。