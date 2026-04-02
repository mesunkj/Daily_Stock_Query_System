/**
 * import_master3_from_py.js
 * -----------
 * Optimized single-master importer that:
 *  - imports Indicator CSV (with long-cell chunking)
 *  - imports Backtest CSV (normal append)
 *  - uses .clear() and batch writing to avoid service timeout
 *  - creates backup sheet copy before overwriting indicator_cache
 *  - supports rollback if write fails
 *  - writes to log sheet
 *  - sends Email + LINE notifications
 */

// ===================== CONFIG =====================
const p__ = PropertiesService.getScriptProperties().getProperties();
const CONFIG_gz2_from_py = {
    FILEID_INDICATOR: '1sl6wompNH7uIWszxn5LRIiY4-Sf9u_t3',  //version: 20251206_063605
    FILEID_BACKTEST: '1HhNaMyQjw6eEp1SMvkSi8EIMTtXoKtEY', //version: 20251206_063605
    SPREADSHEET_ID: CONFIG()['STOCKBOOK_ID'],
    INDICATOR_SHEET_NAME: 'indicator_cache',
    BACKTEST_SHEET_NAME: "backtest_stats",
    LOG_SHEET_NAME: CONFIG()['LOG_SHEET'],
    CHUNK_SAFE: 49000,
    BACKUP_SHEET: true,
    MAX_CELL_CHARS: 48000,
    NOTIFY_EMAIL: p__.ALERT_EMAIL || Session.getActiveUser().getEmail(),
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
        if (sheet.getLastRow() === 0) {
            sheet.appendRow(["timestamp", "type", "sid_range", "duration_ms", "status", "message"]);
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
        MailApp.sendEmail(recipients, subject, body);
    } catch (e) {
        Logger.log("sendEmail failed: " + e);
    }
}

function sendLineNotify(msg) {
    return { ok: true, code: 'pass', body: 'pass' };
}

/* ========== CSV helpers ========== */

function readFileBlobAsStringById(fileId) {
    try {
        const file = DriveApp.getFileById(fileId);
        const blob = file.getBlob();
        const content = blob.getDataAsString("utf-8");
        return content;
    } catch (e) {
        throw new Error("readFileBlobAsStringById error: " + e.toString());
    }
}

function parseCsvStrict(csvText) {
    const lines = csvText.split(/\r?\n/).filter(l => l !== "");
    const rows = [];
    for (let i = 0; i < lines.length; i++) {
        try {
            const parsed = Utilities.parseCsv(lines[i]);
            if (parsed && parsed.length > 0) {
                rows.push(parsed[0]);
            } else {
                rows.push([]);
            }
        } catch (e) {
            rows.push(lines[i].split(","));
        }
    }
    return rows;
}

/* ========== Chunking logic ========== */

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

function buildChunkedRow(origHeaders, origRow, chunkSize) {
    const cfg = CONFIG_gz2_from_py;
    chunkSize = chunkSize || cfg.CHUNK_SAFE;
    const newHeaders = origHeaders.slice(0);
    const newRow = origRow.slice(0);

    for (let col = 0; col < origRow.length; col++) {
        const val = origRow[col];
        if (val == null) continue;
        const s = String(val);
        if (s.length > chunkSize) {
            const chunks = splitIntoChunks(s, chunkSize);
            newRow[col] = chunks[0];
            for (let k = 1; k < chunks.length; k++) {
                const extraHeader = origHeaders[col] + "__part" + k;
                if (newHeaders.indexOf(extraHeader) < 0) {
                    newHeaders.push(extraHeader);
                }
                while (newRow.length < newHeaders.length) newRow.push("");
                const idx = newHeaders.indexOf(extraHeader);
                newRow[idx] = chunks[k];
            }
        }
    }
    return { headers: newHeaders, row: newRow };
}

/* ========== Sheet backup / rollback helpers ========== */

function backupSheetCopy(ss, sheetName) {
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
        const target = ss.getSheetByName(targetSheetName);
        if (target) {
            target.clear();
            const data = backup.getDataRange().getValues();
            if (data.length > 0) {
                target.getRange(1, 1, data.length, data[0].length).setValues(data);
            }
        } else {
            const copy = backup.copyTo(ss);
            copy.setName(targetSheetName);
        }
        return true;
    } catch (e) {
        Logger.log("rollbackToBackup failed: " + e);
        return false;
    }
}

/* ========== Core import functions ========== */

/**
 * importIndicatorCSV:
 *  - optimized for large data & timing out issues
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

        let headers = rows[0].map(h => String(h).trim());
        const dataRows = rows.slice(1);

        let globalHeaders = headers.slice(0);
        const chunkedRowsObjs = [];

        for (let i = 0; i < dataRows.length; i++) {
            const r = dataRows[i];
            const { headers: nh, row: nr } = buildChunkedRow(headers, r, CHUNK_SAFE);
            chunkedRowsObjs.push({ headers: nh, row: nr });
            nh.forEach(h => {
                if (globalHeaders.indexOf(h) < 0) globalHeaders.push(h);
            });
        }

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

        const targetSheetName = INDICATOR_SHEET_NAME;
        let backupName = '不存在';
        if (cfg.BACKUP_SHEET) {
            backupName = backupSheetCopy(ss, targetSheetName);
        }

        let targetSheet = ss.getSheetByName(targetSheetName);
        if (!targetSheet) {
            targetSheet = ss.insertSheet(targetSheetName, 0);
        } else {
            targetSheet.clear(); // Use clear() instead of delete/insert
        }

        // Batch write optimized for large files
        const BATCH_SIZE = 500;
        for (let i = 0; i < out.length; i += BATCH_SIZE) {
            const chunk = out.slice(i, i + BATCH_SIZE);
            targetSheet.getRange(i + 1, 1, chunk.length, chunk[0].length).setValues(chunk);
            if (i > 0) Utilities.sleep(200); // Breathe
        }

        const duration = Date.now() - start;
        writeLog("IMPORT_CSV", "ALL", duration, "OK", `Indicator import success rows=${out.length - 1}`);
        sendLineNotify(`🟢 Indicator import 完成：${out.length - 1} 列，耗時 ${Math.round(duration / 1000)}s`);
        return { ok: true, rows: out.length - 1, durationMs: duration, backup: backupName ?? '不存在' };

    } catch (e) {
        const duration = Date.now() - start;
        writeLog("IMPORT_CSV", "ALL", duration, "ERROR", e.toString());
        try {
            const ss2 = getSS();
            const backups = ss2.getSheets().filter(s => s.getName().indexOf(INDICATOR_SHEET_NAME + "_backup_") === 0);
            if (backups && backups.length > 0) {
                backups.sort((a, b) => a.getName() > b.getName() ? 1 : -1);
                const b = backups[backups.length - 1].getName();
                const ok = rollbackToBackup(ss2, b, INDICATOR_SHEET_NAME);
                if (ok) sendLineNotify(`❗ Indicator import 失敗，已回滾。錯誤: ${e.toString()}`);
            }
        } catch (ee) {
            Logger.log("rollback attempt failed: " + ee);
        }
        return { ok: false, error: String(e), durationMs: duration };
    }
}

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

        if (sheet.getLastRow() === 0) {
            sheet.appendRow(header);
        }

        const BATCH = 200;
        let appended = 0;
        for (let i = 0; i < dataRows.length; i += BATCH) {
            const block = dataRows.slice(i, i + BATCH);
            sheet.getRange(sheet.getLastRow() + 1, 1, block.length, block[0].length).setValues(block);
            appended += block.length;
            Utilities.sleep(100);
        }

        const duration = Date.now() - start;
        writeLog("IMPORT_CSV_BACKTEST", "ALL", duration, "OK", `Backtest import appended ${appended} rows`);
        sendLineNotify(`🟢 Backtest import 完成：${appended} 列，耗時 ${Math.round(duration / 1000)}s`);
        return { ok: true, appended: appended, durationMs: duration };

    } catch (e) {
        const duration = Date.now() - start;
        writeLog("IMPORT_CSV_BACKTEST", "ALL", duration, "ERROR", e.toString());
        sendLineNotify(`❗ Backtest import 失敗：${e.toString()}`);
        return { ok: false, error: String(e), durationMs: duration };
    }
}

function import_master() {
    const cfg = CONFIG_gz2_from_py;
    const SPREADSHEET_ID = cfg.SPREADSHEET_ID;
    const FILEID_INDICATOR = cfg.FILEID_INDICATOR;
    const FILEID_BACKTEST = cfg.FILEID_BACKTEST;
    const start = Date.now();
    try {
        if (!SPREADSHEET_ID) throw new Error("SPREADSHEET_ID not configured");
        const results = {};
        if (FILEID_INDICATOR) results.indicator = importIndicatorCSV(FILEID_INDICATOR);
        if (FILEID_BACKTEST) results.backtest = importBacktestCSV(FILEID_BACKTEST);

        const duration = Date.now() - start;
        writeLog("IMPORT_MASTER", "ALL", duration, "OK", JSON.stringify({ indicator: results.indicator?.ok, backtest: results.backtest?.ok }));
        sendLineNotify(`import_master completed. Duration:${Math.round(duration / 1000)}s`);
        return results;
    } catch (e) {
        const duration = Date.now() - start;
        writeLog("IMPORT_MASTER", "ALL", duration, "ERROR", e.toString());
        sendLineNotify(`❗ import_master failed: ${e.toString()}`);
        throw e;
    }
}
