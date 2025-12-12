/**
 * ===========================
 *   Dispatcher（中央調度器）
 * ===========================
 * 所有自動更新入口都從這裡開始
 */

function runDailyUpdate() {
  _exec("daily_update", () => {
    Importer.updateDailyRaw();       // 1. 匯入每日 raw
    Indicator.updateDailyIndicators(); // 2. 增量更新日指標
    StateEngine.updateDailyState();    // 3. 更新 State/ProcessState
    Backtester.updateDailyStats();     // 4. 更新回測統計（必要時）
  });
}

function runMonthlyUpdate() {
  _exec("monthly_update", () => {
    Importer.updateMonthlyRaw();       // 1. 匯入月 raw
    Indicator.updateMonthlyIndicators(); // 2. 增量更新月指標
    Backtester.updateMonthlyStats();     // 3. 月線策略回測
  });
}

/**
 * 全量重建（僅首次或例外情況使用）
 * 會重新計算所有資料，不常用。
 */
function runFullRebuild() {
  _exec("full_rebuild", () => {
    Importer.rebuildAllRaw();
    Indicator.rebuildAllIndicators();
    StateEngine.rebuildAllStates();
    Backtester.rebuildAllStats();
  });
}

/**
 * ===========================
 *   共用執行框架（錯誤保護）
 * ===========================
 */
function _exec(type, fn) {
  const start = Date.now();
  let status = "OK";
  let msg = "";

  try {
    fn();  // 執行主要任務
  } catch (err) {
    status = "ERROR";
    msg = err.toString();
    Logger.log(err);
  }

  _log(type, start, status, msg);
}

/**
 * ===========================
 *   LOG 寫入
 * ===========================
 */
function _log(type, start, status, msg) {
  const ss = SpreadsheetApp.openById(STOCKBOOK_ID);
  const sh = ss.getSheetByName("log");

  sh.appendRow([
    new Date(),
    type,
    "ALL",
    Date.now() - start,
    status,
    msg
  ]);
}
