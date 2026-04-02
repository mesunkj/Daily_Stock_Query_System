/**
 * import_master.js
 * -----------
 * Single-master importer that:
 *  - imports Indicator CSV (with long-cell chunking to avoid 50k char limit)
 *  - imports Backtest CSV (normal append)
 *  - creates backup sheet copy before overwriting indicator_cache
 *  - supports rollback if write fails
 *  - writes to log sheet
 *  - sends Email + LINE notifications
 *
 * CONFIG: set these three variables before running import_master()
 */

// const SPREADSHEET_ID    = "PUT_YOUR_SPREADSHEET_ID_HERE";   // <<-- 填入你的 Spreadsheet ID
// const FILEID_INDICATOR  = "PUT_INDICATOR_CSV_FILEID_HERE";  // <<-- 填入 Drive CSV 檔案 id (indicator)
// const FILEID_BACKTEST   = "PUT_BACKTEST_CSV_FILEID_HERE";   // <<-- 填入 Drive CSV 檔案 id (backtest)

// const INDICATOR_SHEET_NAME = "indicator_cache";   // sheet name to write indicator cache
// const BACKTEST_SHEET_NAME  = "backtest_stats";     // sheet name to write backtest stats
// const LOG_SHEET_NAME       = "log";                // sheet name for logs

// const MAX_CELL_CHARS = 50000;   // Drive/Sheets cell limit (safety)
// const CHUNK_SAFE = 49000;       // chunk size we will actually use (slightly less than 50000)


// ===================== CONFIG =====================
const p__ = PropertiesService.getScriptProperties().getProperties();
const CONFIG_gz2_from_py = {
  FILEID_INDICATOR: '1sl6wompNH7uIWszxn5LRIiY4-Sf9u_t3',  //version: 20251206_063605           // <=== set CSV file ID (Drive)
  FILEID_BACKTEST: '1HhNaMyQjw6eEp1SMvkSi8EIMTtXoKtEY', //version: 20251206_063605
  SPREADSHEET_ID: CONFIG()['STOCKBOOK_ID'],// <=== set target Spreadsheet id
  INDICATOR_SHEET_NAME: 'indicator_cache',              // sheet name to write to
  BACKTEST_SHEET_NAME  : "backtest_stats",     // sheet name to write backtest stats
  LOG_SHEET_NAME :  CONFIG()['LOG_SHEET'],            // sheet name for logs
  CHUNK_SAFE : 49000,       // chunk size we will actually use (slightly less than 50000)
  BACKUP_SHEET : true,                     // enable sheet backup
  // BACKUP_SHEET_PREFIX: 'indicator_cache_bak_',       // backup prefix
  // BIG_FIELD_NAMES: ['closeHistory_60','RSV_hist_9','M_agg_json'], // fields to compress if large
  MAX_CELL_CHARS: 48000, // safe threshold below 50000, leave margin
  NOTIFY_EMAIL: p__.ALERT_EMAIL || Session.getActiveUser().getEmail(),     // change if needed
};

/* ========== Utilities ========== */

function _nowISO() {
  return new Date().toISOString();
}

function _timestampReadable() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone ? Session.getScriptTimeZone() : "Asia/Taipei", "yyyy/MM/dd HH:mm:ss");
}

function getSS() {
  const cfg = CONFIG_gz2_from_py;
  const SPREADSHEET_ID = cfg.SPREADSHEET_ID;
  if (!SPREADSHEET_ID) throw new Error("SPREADSHEET_ID not configured");
  return SpreadsheetApp.openById(SPREADSHEET_ID);
}

function writeLog(type, sid_range, duration_ms, status, message) {
  const cfg = CONFIG_gz2_from_py;
  const LOG_SHEET_NAME = cfg.LOG_SHEET_NAME;

  try {
    const ss = getSS();
    let sheet = ss.getSheetByName(LOG_SHEET_NAME);
    if (!sheet) sheet = ss.insertSheet(LOG_SHEET_NAME);
    // ensure header
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(["timestamp","type","sid_range","duration_ms","status","message"]);
    }
    sheet.appendRow([_timestampReadable(), type, sid_range || "ALL", duration_ms || 0, status || "OK", String(message || "")]);
  } catch (e) {
    Logger.log("writeLog failed: " + e);
  }
}

function sendEmail(subject, body, recipients) {
  const cfg = CONFIG_gz2_from_py;
  const NOTIFY_EMAIL = cfg.NOTIFY_EMAIL;
  recipients = recipients || NOTIFY_EMAIL;
  try {
    recipients = recipients || Session.getActiveUser().getEmail();
    MailApp.sendEmail(recipients, subject, body);
  } catch (e) {
    Logger.log("sendEmail failed: " + e);
  }
}

function sendLineNotify(msg) {
  return  { ok: true, code: 'pass', body: 'pass' };
  try {
    const props = PropertiesService.getScriptProperties();
    const token = props.getProperty("LINE_NOTIFY_TOKEN");
    if (!token) {
      Logger.log("LINE token not configured, skipping sendLineNotify");
      return { ok: false, msg: "no_token" };
    }
    const options = {
      method: "post",
      payload: { message: msg },
      headers: { Authorization: "Bearer " + token },
      muteHttpExceptions: true
    };
    const resp = UrlFetchApp.fetch("https://notify-api.line.me/api/notify", options);
    return { ok: true, code: resp.getResponseCode(), body: resp.getContentText() };
  } catch (e) {
    Logger.log("sendLineNotify failed: " + e);
    return { ok: false, error: String(e) };
  }
}

/* ========== CSV helpers ========== */

function readFileBlobAsStringById(fileId) {
  try {
    const file = DriveApp.getFileById(fileId);
    // try UTF-8
    const blob = file.getBlob();
    const content = blob.getDataAsString("utf-8");
    return content;
  } catch (e) {
    throw new Error("readFileBlobAsStringById error: " + e.toString());
  }
}

/**
 * parseCsvStrict: Try to parse CSV text into rows (array of arrays).
 * Uses Utilities.parseCsv on each line; robust enough for typical CSV from exports.
 */
function parseCsvStrict(csvText) {
  // split into lines but preserve potential quoted newlines? Simple heuristic:
  // If CSV is simple (no quoted newlines) this will work fast.
  const lines = csvText.split(/\r?\n/).filter(l => l !== "");
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    try {
      const parsed = Utilities.parseCsv(lines[i]);
      // parseCsv returns array of arrays; for a line it returns a single row array.
      if (parsed && parsed.length > 0) {
        rows.push(parsed[0]);
      } else {
        rows.push([]);
      }
    } catch (e) {
      // fallback: naive split by comma
      rows.push(lines[i].split(","));
    }
  }
  return rows;
}

/* ========== Chunking logic for very long cells (Indicator JSON fields) ========== */

/**
 * splitIntoChunks: split text into array of chunks <= chunkSize
 */
function splitIntoChunks(str, chunkSize) {
  const cfg = CONFIG_gz2_from_py;
  chunkSize = chunkSize || cfg.CHUNK_SAFE;

  if (str == null) return [];
  str = String(str);
  if (str.length <= chunkSize) return [str];
  const out = [];
  for (let i = 0; i < str.length; i += chunkSize) {
    out.push(str.substring(i, i + chunkSize));
  }
  return out;
}

/**
 * buildChunkedRow: given header array and data row array, return object:
 * { headers: newHeadersArray, row: newRowArray }
 * If any cell > CHUNK_SAFE, it will be replaced by first chunk and remaining chunks
 * will be added as new headers named "<orig>__part1", "<orig>__part2", ...
 */
function buildChunkedRow(origHeaders, origRow, chunkSize) {
  const cfg = CONFIG_gz2_from_py;

  chunkSize = chunkSize || cfg.CHUNK_SAFE;
  const newHeaders = origHeaders.slice(0); // base
  const newRow = origRow.slice(0);

  // iterate columns
  for (let col = 0; col < origRow.length; col++) {
    const val = origRow[col];
    if (val == null) continue;
    const s = String(val);
    if (s.length > chunkSize) {
      const chunks = splitIntoChunks(s, chunkSize);
      // replace original value with first chunk
      newRow[col] = chunks[0];
      // for remaining chunks, append new header(s) and values
      for (let k = 1; k < chunks.length; k++) {
        const extraHeader = origHeaders[col] + "__part" + k;
        // add header if not exists
        if (newHeaders.indexOf(extraHeader) < 0) {
          newHeaders.push(extraHeader);
        }
        // push to row value aligned - ensure newRow length expands accordingly
        while (newRow.length < newHeaders.length) newRow.push("");
        // set value in newRow at the index of extraHeader
        const idx = newHeaders.indexOf(extraHeader);
        newRow[idx] = chunks[k];
      }
    }
  }
  return { headers: newHeaders, row: newRow };
}

/* ========== Sheet backup / rollback helpers ========== */

function backupSheetCopy(ss, sheetName) {
  // create a copy of sheetName as sheetName_backup_YYYYmmdd_HHMMSS
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return null;
  const ts = Utilities.formatDate(new Date(), Session.getScriptTimeZone ? Session.getScriptTimeZone() : "Asia/Taipei", "yyyyMMdd_HHmmss");
  try {
    const copy = sheet.copyTo(ss);
    const newName = sheetName + "_backup_" + ts;
    copy.setName(newName);
    return newName;
  } catch (e) {
    Logger.log("backupSheetCopy failed: " + e);
    return null;
  }
}

function rollbackToBackup(ss, backupSheetName, targetSheetName) {
  try {
    const backup = ss.getSheetByName(backupSheetName);
    if (!backup) throw new Error("backup sheet not found: " + backupSheetName);
    // delete target if exists
    const target = ss.getSheetByName(targetSheetName);
    if (target) ss.deleteSheet(target);
    // copy backup to new target
    const copy = backup.copyTo(ss);
    copy.setName(targetSheetName);
    // optionally delete backup (keep for audit)
    return true;
  } catch (e) {
    Logger.log("rollbackToBackup failed: " + e);
    return false;
  }
}

/* ========== Core import functions ========== */

/**
 * importIndicatorCSV:
 *  - reads CSV from Drive by fileId
 *  - parse header and rows
 *  - for each row, chunk too-long cells (adds extra columns as needed)
 *  - overwrites indicator sheet (safe write: backup -> write -> if fail rollback)
 */
function importIndicatorCSV(fileId) {
  const cfg = CONFIG_gz2_from_py;
  const INDICATOR_SHEET_NAME = cfg.INDICATOR_SHEET_NAME;
  const CHUNK_SAFE = cfg.CHUNK_SAFE;

  const start = Date.now();
  const ss = getSS();

  try {
    const content = readFileBlobAsStringById(fileId);
    const rows = parseCsvStrict(content);
    if (!rows || rows.length === 0) throw new Error("No rows parsed from indicator CSV");

    // header is rows[0]
    let headers = rows[0].map(h => String(h).trim());
    const dataRows = rows.slice(1);

    // prepare newHeaders aggregated across all rows after chunking
    let globalHeaders = headers.slice(0);

    // We'll build chunkedRows array where each entry is object {rowArray, headersForRow}
    const chunkedRowsObjs = [];

    for (let i = 0; i < dataRows.length; i++) {
      const r = dataRows[i];
      const { headers: nh, row: nr } = buildChunkedRow(headers, r, CHUNK_SAFE);
      chunkedRowsObjs.push({ headers: nh, row: nr });
      // merge nh into globalHeaders
      nh.forEach(h => {
        if (globalHeaders.indexOf(h) < 0) globalHeaders.push(h);
      });
    }

    // create 2D array for writing: first row globalHeaders, followed by aligned rows
    const out = [globalHeaders];
    for (let i = 0; i < chunkedRowsObjs.length; i++) {
      const obj = chunkedRowsObjs[i];
      const rowArr = new Array(globalHeaders.length).fill("");
      for (let c = 0; c < obj.headers.length; c++) {
        const h = obj.headers[c];
        const idx = globalHeaders.indexOf(h);
        rowArr[idx] = (obj.row[c] != null) ? obj.row[c] : "";
      }
      out.push(rowArr);
    }

    // safe write: backup existing sheet, then delete and create anew
    const targetSheetName = INDICATOR_SHEET_NAME;
    let backupName = '不存在';
    if (cfg.BACKUP_SHEET){
      backupName = backupSheetCopy(ss, targetSheetName);
    }
    const processedRange = { start: 1, total: out.length };

    // delete target sheet before writing to avoid weird append issues
    const existing = ss.getSheetByName(targetSheetName);
    if (existing) ss.deleteSheet(existing);
    // create new sheet with target name
    const newSheet = ss.insertSheet(targetSheetName, 0);
    // batch set values
    const numRows = out.length, numCols = out[0].length;
    newSheet.getRange(1, 1, numRows, numCols).setValues(out);

    const duration = Date.now() - start;
    writeLog("IMPORT_CSV", "ALL", duration, "OK", `Indicator import success rows=${out.length-1}`);
    sendEmail(`[OK] Indicator import finished`, `Imported ${out.length-1} rows into ${targetSheetName}`, null);
    sendLineNotify(`🟢 Indicator import 完成：${out.length-1} 列，耗時 ${Math.round(duration/1000)}s`);
    return { ok: true, rows: out.length - 1, durationMs: duration, backup: backupName ?? '不存在' };

  } catch (e) {
    const duration = Date.now() - start;
    writeLog("IMPORT_CSV", "ALL", duration, "ERROR", e.toString());
    // attempt rollback if backup exists
    try {
      const ss2 = getSS();
      const backups = ss2.getSheets().filter(s => s.getName().indexOf(INDICATOR_SHEET_NAME + "_backup_") === 0);
      if (backups && backups.length > 0) {
        // take last backup
        const b = backups[backups.length - 1].getName();
        const ok = rollbackToBackup(ss2, b, INDICATOR_SHEET_NAME);
        if (ok) {
          sendEmail(`[ERROR] Indicator import failed, rolled back`, e.toString());
          sendLineNotify(`❗ Indicator import 失敗，已回滾。錯誤: ${e.toString()}`);
        } else {
          sendEmail(`[ERROR] Indicator import failed, rollback failed`, e.toString());
          sendLineNotify(`❗ Indicator import 失敗，回滾也失敗。錯誤: ${e.toString()}`);
        }
      } else {
        sendEmail(`[ERROR] Indicator import failed, no backup found`, e.toString());
        sendLineNotify(`❗ Indicator import 失敗，無備份可回滾。錯誤: ${e.toString()}`);
      }
    } catch (ee) {
      Logger.log("rollback attempt failed: " + ee);
    }
    return { ok: false, error: String(e), durationMs: duration };
  }
}

/**
 * importBacktestCSV:
 *  - reads CSV from Drive by fileId
 *  - append to backtest sheet, creating header if not exists
 *  - optionally overwrite same-date rows? (current impl simply appends)
 */
function importBacktestCSV(fileId) {
  const cfg = CONFIG_gz2_from_py;
  const BACKTEST_SHEET_NAME = cfg.BACKTEST_SHEET_NAME;

  const start = Date.now();
  const ss = getSS();

  try {
    const content = readFileBlobAsStringById(fileId);
    const rows = parseCsvStrict(content);
    if (!rows || rows.length < 1) throw new Error("No rows parsed from backtest CSV");

    const header = rows[0].map(h => String(h).trim());
    const dataRows = rows.slice(1);

    let sheet = ss.getSheetByName(BACKTEST_SHEET_NAME);
    if (!sheet) sheet = ss.insertSheet(BACKTEST_SHEET_NAME);

    // if sheet empty, write header first
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(header);
    } else {
      // if header in sheet differs from CSV header, still append CSV rows
      // (optionally: you may want to align columns — not implemented here to keep simple)
    }

    // Append rows in chunks for performance
    const BATCH = 200;
    let appended = 0;
    for (let i = 0; i < dataRows.length; i += BATCH) {
      const block = dataRows.slice(i, i + BATCH);
      sheet.getRange(sheet.getLastRow() + 1, 1, block.length, block[0].length).setValues(block);
      appended += block.length;
      Utilities.sleep(100); // small sleep to lessen Drive pressure
    }

    const duration = Date.now() - start;
    writeLog("IMPORT_CSV_BACKTEST", "ALL", duration, "OK", `Backtest import appended ${appended} rows`);
    sendEmail(`[OK] Backtest import finished`, `Appended ${appended} rows into ${BACKTEST_SHEET_NAME}`, null);
    sendLineNotify(`🟢 Backtest import 完成：${appended} 列，耗時 ${Math.round(duration/1000)}s`);
    return { ok: true, appended: appended, durationMs: duration };

  } catch (e) {
    const duration = Date.now() - start;
    writeLog("IMPORT_CSV_BACKTEST", "ALL", duration, "ERROR", e.toString());
    sendEmail(`[ERROR] Backtest import failed`, e.toString());
    sendLineNotify(`❗ Backtest import 失敗：${e.toString()}`);
    return { ok: false, error: String(e), durationMs: duration };
  }
}

/* ========== Master Entrypoint ========== */

/**
 * import_master:
 *  - import indicator CSV first (overwrite indicator_cache safely)
 *  - import backtest CSV (append)
 */
function import_master() {
  const cfg = CONFIG_gz2_from_py;
  const SPREADSHEET_ID    = cfg.SPREADSHEET_ID;
  const FILEID_INDICATOR  = cfg.FILEID_INDICATOR;
  const FILEID_BACKTEST   = cfg.FILEID_BACKTEST;
  const start = Date.now();
  try {
    if (!SPREADSHEET_ID) throw new Error("SPREADSHEET_ID not configured in top of script.");
    if (!FILEID_INDICATOR && !FILEID_BACKTEST) throw new Error("At least one of FILEID_INDICATOR or FILEID_BACKTEST must be set.");

    const results = {};
    if (FILEID_INDICATOR) {
      results.indicator = importIndicatorCSV(FILEID_INDICATOR);
    } else {
      results.indicator = { ok: false, msg: "skipped" };
    }

    if (FILEID_BACKTEST) {
      results.backtest = importBacktestCSV(FILEID_BACKTEST);
    } else {
      results.backtest = { ok: false, msg: "skipped" };
    }

    const duration = Date.now() - start;
    // final logging
    writeLog("IMPORT_MASTER", "ALL", duration, "OK", JSON.stringify({indicator: results.indicator.ok, backtest: results.backtest.ok}));
    sendEmail("[OK] import_master finished", `Results:\n${JSON.stringify(results, null, 2)}`);
    // Also push LINE summary
    const summary = `import_master completed. Indicator ok:${Boolean(results.indicator && results.indicator.ok)} Backtest ok:${Boolean(results.backtest && results.backtest.ok)} Duration:${Math.round(duration/1000)}s`;
    sendLineNotify(summary);

    return results;
  } catch (e) {
    const duration = Date.now() - start;
    writeLog("IMPORT_MASTER", "ALL", duration, "ERROR", e.toString());
    sendEmail("[ERROR] import_master failed", e.toString());
    sendLineNotify(`❗ import_master failed: ${e.toString()}`);
    throw e;
  }
}

/* ========== Small helper: manual rollback (callable) ========== */

/**
 * manualRollbackToLatestIndicatorBackup()
 *  - finds latest backup for indicator_cache and rolls it back to indicator_cache
 */
function manualRollbackToLatestIndicatorBackup() {
  const cfg = CONFIG_gz2_from_py;
  const INDICATOR_SHEET_NAME = cfg.INDICATOR_SHEET_NAME;

  const ss = getSS();
  const backups = ss.getSheets().filter(s => s.getName().indexOf(INDICATOR_SHEET_NAME + "_backup_") === 0);
  if (!backups || backups.length === 0) throw new Error("No backups found for " + INDICATOR_SHEET_NAME);
  // pick the last created backup (they are named with timestamp)
  backups.sort(function(a, b) { return a.getName() > b.getName() ? 1 : -1; });
  const latest = backups[backups.length - 1].getName();
  const ok = rollbackToBackup(ss, latest, INDICATOR_SHEET_NAME);
  if (ok) {
    writeLog("ROLLBACK", "ALL", 0, "OK", `Rolled back indicator to ${latest}`);
    sendEmail("[OK] manual rollback success", `Rolled back indicator to ${latest}`);
    return { ok: true, backup: latest };
  } else {
    writeLog("ROLLBACK", "ALL", 0, "ERROR", `Rollback failed to ${latest}`);
    throw new Error("Rollback failed");
  }
}
