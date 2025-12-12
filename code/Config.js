// Config.gs
function CONFIG() {
  const p = PropertiesService.getScriptProperties().getProperties();
  return {
    RAW_FOLDER_NAME: p.RAW_FOLDER_NAME || '_00SDailyStockPriceTmpUS',
    HISTORY_FOLDER_NAME: p.HISTORY_FOLDER_NAME || 'historyStore_stock',
    STOCKBOOK_ID: p.STOCKBOOK_ID || '',
    SPREADSHEET_ID: p.STOCKBOOK_ID || '',
    FINCIAL_SHEET_NAME :  'Finacial_catche',
    FINCIAL_TWSE_URL : "https://www.twse.com.tw/exchangeReport/BWIBBU_ALL?response=open_data",
    LOG_SHEET: p.LOG_SHEET || 'log',
    LINE_NOTIFY_TOKEN: p.LINE_NOTIFY_TOKEN || '',
    ALERT_EMAIL: p.ALERT_EMAIL || Session.getActiveUser().getEmail(),
    MIN_EXPECTED_STOCKS: Number(p.MIN_EXPECTED_STOCKS || 900),
    // optional source urls (if you want script to try automatic fetch)
    SOURCE_A_URL: p.SOURCE_A_URL || 'http://www.twse.com.tw/exchangeReport/STOCK_DAY_ALL?response=json',
    SOURCE_B_URL: p.SOURCE_B_URL || 'https://www.twse.com.tw/exchangeReport/MI_INDEX?response=json&type=ALL&date=',
    // retry policy
    AUTO_FIX_RETRIES: Number(p.AUTO_FIX_RETRIES || 3),
    AUTO_FIX_WAIT_MIN: Number(p.AUTO_FIX_WAIT_MIN || 30), // minutes
    //finacial
    FINACIAL_RETRY_DELAY_MS :  Number(10000), // 10 s
    FINACIAL_MAX_RETRY : Number(3),
    //comapny
    COMPANY_SHEET_NAME : 'Company_INFO',
    TIMEZONE : 'Asia/Taipei',
  };
}

// helpers to get folders
function getRawFolder() {
  const cfg = CONFIG();
  const it = DriveApp.getFoldersByName(cfg.RAW_FOLDER_NAME);
  return it.hasNext() ? it.next() : null;
}
function getHistoryFolder() {
  const cfg = CONFIG();
  const it = DriveApp.getFoldersByName(cfg.HISTORY_FOLDER_NAME);
  return it.hasNext() ? it.next() : null;
}
