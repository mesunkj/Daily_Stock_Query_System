

function initLog() {
  const ss = SpreadsheetApp.openById(STOCKBOOK_ID);
  const sheet = ss.getSheetByName("log");

  const now = new Date();
  const timestamp = Utilities.formatDate(now, "Asia/Taipei", "yyyy-MM-dd HH:mm:ss");

  // log 欄位順序
  const row = [
    timestamp,
    "INIT",          // type
    "ALL",           // sid_range
    0,               // duration_ms
    "OK",            // status
    "System initialized" // message
  ];

  sheet.appendRow(row);

  SpreadsheetApp.flush();
}
