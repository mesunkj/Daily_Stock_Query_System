/**
 * Log 冷熱管理器 (方案 C)
 * 功能：
 *  - 每日把 sapStockBook 的 log sheet 中 olderThanDays 之前的筆數匯出成 JSON 檔到 Drive -> logs_archive
 *  - 匯出後把那些列從 sheet 中刪掉，保留最近的 hot logs
 *
 * 使用說明：
 * 1) 把此檔案加入你的 GAS 專案 (LogArchiver.gs)
 * 2) 修改 CONFIG() 回傳內容（或在你的 CONFIG 中加入 LOG_ARCHIVE_FOLDER_NAME 與 LOG_SHEET_NAME）
 * 3) 建立 time-based trigger（每天一次），或手動執行 runLogArchiver()
 *
 * 設計細節：
 * - 分批處理 (MAX_ROWS_PER_BATCH) 減少單次執行時間，避免 GAS 超時
 * - 產生 JSON 檔案名稱：logs_archive_YYYYMMDD_HHMMSS.json
 * - 每次執行會在 log sheet 再寫一條 summary（若你不想寫，可註解掉 writeSummaryLog）
 */

// ---------- CONFIG ----------
function LOG_ARCHIVE_CONFIG() {
  const cfg = CONFIG();
  return {
    SPREADSHEET_ID: cfg.STOCKBOOK_ID, // 或指定你 sapStockBook 的 ID
    LOG_SHEET_NAME: cfg.LOG_SHEET,                  // 你的 log sheet 名稱
    ARCHIVE_FOLDER_NAME: 'logs_archive',    // Drive 資料夾名稱（會自動建立）
    olderThanDays: 60,                      // 超過多少天的 log 會被封存
    MAX_ROWS_PER_BATCH: 100,                // 每次處理的最大列數 (可調)
    TIME_LIMIT_MS: 5 * 60 * 1000 - 10 * 1000 // 5 分鐘減 10 秒 safety
  };
}

// ---------- 主流程 ----------
function runLogArchiver() {
const cfg = LOG_ARCHIVE_CONFIG();
const startTime = Date.now();

Logger.log('Archiver started.'); 

const ss = SpreadsheetApp.openById(cfg.SPREADSHEET_ID);
const sheet = ss.getSheetByName(cfg.LOG_SHEET_NAME);
if (!sheet) {
 Logger.log('Log sheet not found: ' + cfg.LOG_SHEET_NAME);
 return;
}

const lastRow = sheet.getLastRow();
if (lastRow < 2) {
 Logger.log('No log data found.');
 return;
}
Logger.log('Total rows found (including header): ' + lastRow);

// 1. 讀取所有資料 (不再分 WINDOW)
const headerRange = sheet.getRange(1, 1, 1, sheet.getLastColumn());
const headers = headerRange.getValues()[0];

const dataStartRow = 2;
const totalDataRows = lastRow - 1;

// 讀取所有資料（如果資料量極大，此處可能超時或記憶體溢出，但依您的指示簡化）
const dataRange = sheet.getRange(dataStartRow, 1, totalDataRows, sheet.getLastColumn());
const values = dataRange.getValues();

// 檢查讀取耗時
if (Date.now() - startTime > cfg.TIME_LIMIT_MS) {
 const totalElapsed = ((Date.now() - startTime) / 1000).toFixed(2);
 Logger.log('Time limit reached immediately after reading all data. Total Elapsed: ' + totalElapsed + 's');
 return;
}

// 2. 篩選要封存的行
const archiveCutoff = new Date(Date.now() - cfg.olderThanDays * 24 * 3600 * 1000);
const status_ok_archiveCutoff = new Date(Date.now() - 3 * 24 * 3600 * 1000);
const status_fixed_archiveCutoff = status_ok_archiveCutoff;
const status_Dispatch_cutoff = status_ok_archiveCutoff;
const status_Dispatch_skip = new Date(Date.now() - 1 * 24 * 3600 * 1000);

const rowsToArchive = []; // 保存要匯出的 row 索引 (1-based)
const rowsToArchiveData = []; // 保存要匯出的 row 內容 (物件格式)

for (let i = 0; i < values.length; i++) {
 const rowIndex = dataStartRow + i; // 1-based 行號
 const row = values[i];
 const tsRaw = row[0];
 const ts = parseTimestampToDate(tsRaw);
 if (!ts) continue;

 let shouldArchive = false;
 
 if (ts < archiveCutoff) {
  shouldArchive = true;
 } else {
  const status_idx = 4;
  if (ts < status_ok_archiveCutoff && row[status_idx] == 'OK') shouldArchive = true;
  if (ts < status_fixed_archiveCutoff && row[status_idx] == 'FIXED') shouldArchive = true;
  if (ts < status_Dispatch_skip && row[status_idx] == 'SKIP') shouldArchive = true;

  
 }

 if (shouldArchive) {
  rowsToArchive.push(rowIndex);
  // 將列資料轉換為物件，準備封存 (假設您的 fetchRowsAsObjects 內部邏輯)
  const rowObject = {};
  headers.forEach((h, index) => { rowObject[h] = row[index]; });
  rowsToArchiveData.push(rowObject);
 }

 // 檢查篩選階段是否超時
 if (i % 1000 === 0 && (Date.now() - startTime) > cfg.TIME_LIMIT_MS) {
  const totalElapsed = ((Date.now() - startTime) / 1000).toFixed(2);
  Logger.log('Time limit reached during filtering (Row ' + rowIndex + '). Found so far: ' + rowsToArchive.length + '. Total Elapsed: ' + totalElapsed + 's');
  // 由於我們已讀取所有資料，這裡不再是 break，而是直接返回
  return; 
 }
}

if (rowsToArchive.length === 0) {
 Logger.log('No rows to archive.');
 return;
}

Logger.log('Filtering finished. Total ' + rowsToArchive.length + ' rows marked for archiving.');

// 3. 封存 (一次性寫入 JSON 檔案)
const archiveFolder = ensureDriveFolder(cfg.ARCHIVE_FOLDER_NAME);

const fname = 'logs_archive_' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss') + '.json';
const blob = Utilities.newBlob(JSON.stringify(rowsToArchiveData, null, 2), 'application/json', fname);
archiveFolder.createFile(blob);

const processed = rowsToArchiveData.length;

// 檢查封存寫入是否超時
if (Date.now() - startTime > cfg.TIME_LIMIT_MS) {
 const totalElapsed = ((Date.now() - startTime) / 1000).toFixed(2);
 Logger.log('Time limit reached after writing file. Processed: ' + processed + '. Total Elapsed: ' + totalElapsed + 's');
 // 雖然檔案已寫入，但為了確保不會在刪除時超時，這裡返回
 return; 
}

// 4. 刪除原始列 (一次性批次刪除，從下往上)

// 排序：從下往上刪除是關鍵
rowsToArchive.sort(function(a,b){return b-a;}); 

Logger.log('Starting deletion of ' + rowsToArchive.length + ' rows.');

for (let i = 0; i < rowsToArchive.length; i++) {
 const r = rowsToArchive[i];
 sheet.deleteRow(r); 
 
 // 檢查刪除階段是否超時
 if (i % 200 === 0 && (Date.now() - startTime) > cfg.TIME_LIMIT_MS) {
  const totalElapsed = ((Date.now() - startTime) / 1000).toFixed(2);
  Logger.log('Time limit reached during deletion (Deleted ' + (i + 1) + ' rows). Total Elapsed: ' + totalElapsed + 's');
  // 即使超時，程式也會結束，但工作表只刪除了一部分
  break;
 }
}

// 寫一條 summary 回到 log（或 system log）— 你可選擇註解掉
writeArchiverSummary(ss, processed, archiveCutoff);

// <-- 增加 Log: 結束，報告總運行時間
const finalRuntime = ((Date.now() - startTime) / 1000).toFixed(2);
Logger.log('Archiver finished. Total processed: ' + processed + '. Total runtime: ' + finalRuntime + 's');
}

// // ---------- 主流程 ----------
// function runLogArchiver() {
//  const cfg = LOG_ARCHIVE_CONFIG();
//  const startTime = Date.now();
  
//  // <-- 增加 Log: 開始執行，並記錄啟動時間點
//  Logger.log('Archiver started.'); 

//  const ss = SpreadsheetApp.openById(cfg.SPREADSHEET_ID);
//  const sheet = ss.getSheetByName(cfg.LOG_SHEET_NAME);
//  if (!sheet) {
//   Logger.log('Log sheet not found: ' + cfg.LOG_SHEET_NAME);
//   return;
//  }
//  // <-- 增加 Log: 成功開啟試算表，並報告耗時
//  const time1 = ((Date.now() - startTime) / 1000).toFixed(2);
//  Logger.log('Successfully opened spreadsheet ID: ' + cfg.SPREADSHEET_ID + ' and sheet: ' + cfg.LOG_SHEET_NAME + '. Elapsed: ' + time1 + 's');

//  // 預期 log sheet 第一列是 header
//  const lastRow = sheet.getLastRow();
//  if (lastRow < 2) {
//   Logger.log('No log data found.');
//   return;
//  }
//  Logger.log('Total rows found (including header): ' + lastRow);

//  // 讀整表（小心，不要在生產環境讀超大表，使用 batch 分段）
//  // 先把 header 與 data 讀出
//  const headerRange = sheet.getRange(1, 1, 1, sheet.getLastColumn());
//  const headers = headerRange.getValues()[0];

//  // 為避免一次讀太多行超時，建議把需要處理的行 index 先抓出來（只抓日期早於門檻的）
//  // 為此，我們分批掃描，避免 memory 問題

//  const archiveCutoff = new Date(Date.now() - cfg.olderThanDays * 24 * 3600 * 1000);
//  const status_ok_archiveCutoff = new Date(Date.now() - 3 * 24 * 3600 * 1000);
//  const status_fixed_archiveCutoff = status_ok_archiveCutoff;

//  Logger.log('Archive cutoff date: ' + archiveCutoff.toISOString());

//  const rowsToArchive = []; // 保存要匯出的 row 索引 (1-based)
//  const dataStartRow = 2;
//  const totalRows = lastRow - 1; // 不含 header

//  // We will fetch in windows to avoid reading too big ranges
//  const WINDOW = 2000; // 每次 window 行數 scanning，可調
//  Logger.log('Starting scan of ' + totalRows + ' data rows with a window size of ' + WINDOW);
 
//  for (let offset = 0; offset < totalRows; offset += WINDOW) {
//   const num = Math.min(WINDOW, totalRows - offset);
//   const range = sheet.getRange(dataStartRow + offset, 1, num, sheet.getLastColumn());
//   const values = range.getValues();

//   for (let i = 0; i < values.length; i++) {
//    const rowIndex = dataStartRow + offset + i;
//    const row = values[i];
//    // 假設 timestamp 在第 1 欄 (如果你的 log sheet header 不一樣，請調整 index)
//    const tsRaw = row[0];
//    const ts = parseTimestampToDate(tsRaw);
//    if (!ts) continue; // 無法解析就不封存（或視情況封存）
//    if (ts < archiveCutoff) rowsToArchive.push(rowIndex);
//    else{
//     // check for status ok && fixed
//     const status_idx = 4
//     if (ts < status_ok_archiveCutoff && row[status_idx]=='OK') rowsToArchive.push(rowIndex);
//     if (ts < status_fixed_archiveCutoff && row[status_idx]=='FIXED') rowsToArchive.push(rowIndex);
//    }

//   }

//   // <-- 增加 Log: 掃描進度和耗時
//   const timeScan = ((Date.now() - startTime) / 1000).toFixed(2);
//   Logger.log('Scan progress: Scanned up to row ' + (dataStartRow + offset + values.length - 1) + '. Found ' + rowsToArchive.length + ' rows to archive so far. Elapsed: ' + timeScan + 's');

//   // 時間檢查
//   if (Date.now() - startTime > cfg.TIME_LIMIT_MS) {
//    // <-- 增加 Log: 超時報告總耗時
//    Logger.log('Time limit reached during scanning. Found so far: ' + rowsToArchive.length + '. Total Elapsed: ' + ((Date.now() - startTime) / 1000).toFixed(2) + 's');
//    break;
//   }
//  }

//  if (rowsToArchive.length === 0) {
//   Logger.log('No rows to archive.');
//   return;
//  }
//  // <-- 增加 Log: 掃描完成，報告總耗時
//  const timeEndScan = ((Date.now() - startTime) / 1000).toFixed(2);
//  Logger.log('Scanning finished. Total ' + rowsToArchive.length + ' rows marked for archiving. Total time spent scanning: ' + timeEndScan + 's');

//  // 分批從 sheet 讀出並打包成 JSON 檔，然後刪除原始列
//  const archiveFolder = ensureDriveFolder(cfg.ARCHIVE_FOLDER_NAME);
//  Logger.log('Archive folder ensured: ' + cfg.ARCHIVE_FOLDER_NAME);

//  let processed = 0;
//  const totalToProcess = rowsToArchive.length;
//  let batchCount = 0;

//  while (rowsToArchive.length > 0) {
//   batchCount++;
//   // 每批最多處理 MAX_ROWS_PER_BATCH 行
//   const slice = rowsToArchive.splice(0, cfg.MAX_ROWS_PER_BATCH);
//   const batchRows = fetchRowsAsObjects(sheet, headers, slice);
//   // 產生 JSON 並寫入 Drive
//   const fname = 'logs_archive_' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss') + '.json';
//   const blob = Utilities.newBlob(JSON.stringify(batchRows, null, 2), 'application/json', fname);
//   archiveFolder.createFile(blob);
//   processed += batchRows.length;

// // 刪除 sheet 上對應列：從下往上刪除（避免 index 變動）
//   slice.sort(function(a,b){return b-a;});
//   const currentLastRow = sheet.getLastRow(); // 取得當前工作表的總行數
  
//   for (let r of slice) {
//         if (r < 2 || r > currentLastRow) {
//             // Log 潛在的錯誤行號，幫助調試
//             Logger.log('FATAL: Attempting to delete row ' + r + ' which is out of bounds (current last row: ' + currentLastRow + ')');
//             continue; // 跳過無效行
//         }
//    sheet.deleteRow(r); // <--- 這應該是您的第 143 行
//   }
//   // <-- 增加 Log: 封存進度和耗時
//   const timeArchive = ((Date.now() - startTime) / 1000).toFixed(2);
//   Logger.log('Archiving progress: Batch ' + batchCount + ' processed (' + batchRows.length + ' rows). Total processed: ' + processed + ' / ' + totalToProcess + '. Elapsed: ' + timeArchive + 's');

//   // 時間檢查
//   if (Date.now() - startTime > cfg.TIME_LIMIT_MS) {
//    // <-- 增加 Log: 超時報告總耗時
//    Logger.log('Time limit reached during archiving. Processed so far: ' + processed + '. Total Elapsed: ' + ((Date.now() - startTime) / 1000).toFixed(2) + 's');
//    break;
//   }
//  }

//  // 寫一條 summary 回到 log（或 system log）— 你可選擇註解掉
//  writeArchiverSummary(ss, processed, archiveCutoff);

//  // <-- 增加 Log: 結束，報告總運行時間
//  Logger.log('Archiver finished. Total processed: ' + processed + '. Total runtime: ' + ((Date.now() - startTime) / 1000).toFixed(2) + 's');
// }

/* ---------- helper functions ---------- */

function parseTimestampToDate(tsRaw) {
  // 支援多種 timestamp 形式：ISO string, sheet 表示的 Date 物件, 中/英格式
  if (!tsRaw) return null;
  if (tsRaw instanceof Date) return tsRaw;
  try {
    // 嘗試 parse ISO 或 yyyy/MM/dd 之類
    const d = new Date(tsRaw);
    if (!isNaN(d.getTime())) return d;
  } catch (e) {}
  return null;
}

function ensureDriveFolder(folderName) {
  const f = DriveApp.getFoldersByName(folderName);
  if (f.hasNext()) return f.next();
  return DriveApp.createFolder(folderName);
}

function fetchRowsAsObjects(sheet, headers, rowIndexes) {
  // rowIndexes 是一個數字陣列（1-based sheet row index）
  // 我們一次性抓一個最小矩形區塊，再挑出對應列以減少 API 次數
  if (!rowIndexes || rowIndexes.length === 0) return [];

  rowIndexes.sort(function(a,b){return a-b;});
  const first = rowIndexes[0];
  const last = rowIndexes[rowIndexes.length - 1];
  const num = last - first + 1;
  const range = sheet.getRange(first, 1, num, sheet.getLastColumn());
  const vals = range.getValues();
  const results = [];

  for (let i = 0; i < rowIndexes.length; i++) {
    const r = rowIndexes[i];
    const localIndex = r - first; // 0-based in vals
    const rowVals = vals[localIndex];
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c] || ('col' + (c+1));
      obj[key] = rowVals[c];
    }
    results.push(obj);
  }
  return results;
}

function writeArchiverSummary(ss, processed, cutoffDays) {
  const cfg = LOG_ARCHIVE_CONFIG();
  const SHEET_NAME = cfg.LOG_SHEET_NAME;
  try {
    ; const sheetName = 'log_system';
    let sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
      sheet.appendRow(['timestamp','type','sid_range','duration_ms','status','message']);
    }
    const ts = new Date();
    const msg = `Archiver processed ${processed} rows older than ${cutoffDays} days`;
    sheet.appendRow([ts, 'ARCHIVER', 'ALL', 0, 'OK', msg]);
  } catch (e) {
    Logger.log('Failed to write archiver summary: ' + e.toString());
  }
}
