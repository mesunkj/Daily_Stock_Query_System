// AuditEngineV2.gs
/**
 * Audit Engine V2 - 主體
 * 入口： runHistoryAuditV2()
 */

function runHistoryAuditV2() {
  const cfg = CONFIG();
  const start = Date.now();
  const report = { startAt: new Date().toISOString(), scanned:0, ok:[], issues:[] };

  try {
    const rawFolder = getRawFolder();
    if (!rawFolder) throw new Error('RAW folder not found: ' + cfg.RAW_FOLDER_NAME);

    const files = rawFolder.getFiles();
    while (files.hasNext()) {
      const file = files.next();
      const name = file.getName();
      if (!name.toLowerCase().endsWith('.json')) continue;
      // skip audit reports or specially named
      if (name.indexOf('AuditReport_') === 0) continue;

      report.scanned++;
      const res = auditSingleRawFile(file);
      if (res.ok) report.ok.push(res);
      else report.issues.push(res);
    }

    report.endAt = new Date().toISOString();
    report.durationMs = Date.now() - start;
    // save report into historyStore/audit_reports
    const auditFolder = ensureAuditFolder();
    const fname = 'AuditReport_' + Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyyMMdd_HHmmss') + '.json';
    auditFolder.createFile(fname, JSON.stringify(report, null, 2), MimeType.PLAIN_TEXT);

    // write log and notify
    if (report.issues.length > 0) {
      writeLog('HISTORY_AUDIT', 'run', cfg.RAW_FOLDER_NAME, 'ISSUES', `scanned=${report.scanned}, issues=${report.issues.length}`, fname);
      sendEmail(`[Alert] 歷史稽核發現 ${report.issues.length} 個問題`, `詳細報告： ${auditFolder.getUrl()} - ${fname}`);
      sendLine(`🔴 歷史稽核發現 ${report.issues.length} 個問題，報告 ${fname}`);
    } else {
      writeLog('HISTORY_AUDIT', 'run', cfg.RAW_FOLDER_NAME, 'OK', `scanned=${report.scanned}`, fname);
      sendEmail(`[OK] 歷史稽核完成`, `掃描 ${report.scanned} 檔，無異常。報告： ${auditFolder.getUrl()} - ${fname}`);
      sendLine(`🟢 歷史稽核完成：${report.scanned} 檔`);
    }

    return report;
  } catch (e) {
    writeLog('HISTORY_AUDIT', 'run', cfg.RAW_FOLDER_NAME, 'ERROR', e.toString());
    sendEmail('[Error] 歷史稽核失敗', e.toString());
    sendLine(`❗ 歷史稽核錯誤：${e.toString()}`);
    throw e;
  }
}

/**
 * Cleaner vA
 * 清洗 TWSE 來源 B (MI_INDEX) 原始資料
 * 僅保留：
 *   - 上市普通股（4 位數字）
 *   - ETF（5 位數字：00xxx）
 *
 * 其餘：
 *   - 權證（02xxxx-07xxxx）
 *   - 債券 / 可轉債（9xxxx）
 *   - 外國股票、RT、DR、F…
 *   → 全部移除
 *
 * 使用方式：
 *   var cleaned = cleanMiIndex_StockAndETF(rawJson);
 */
/**
 * Cleaner vA (for jsonGoogle only)
 * 專門清理你最終格式化後的 jsonGoogle
 *
 * rawObj.jsonGoogle:
 *   {
 *     "0050": "2025-11-12 13:30:00, 62.9, 63.7, 62.85, 63.65, 79723934.0",
 *     "9103": "...",
 *     ...
 *   }
 *
 * 回傳清理後的新物件：
 *   - rawObj.jsonGoogle_cleaned
 *   - rawObj.cleanSummary
 */

/**
 * Cleaner vB
 * 清理 jsonGoogle：
 * 1. 移除 "--"
 * 2. 移除非股票/ETF
 * 3. 移除格式錯誤
 */

function cleanJsonGoogleV2(rawObj) {
  if (!rawObj || !rawObj.jsonGoogle) return rawObj;
  // if(  Object.keys(rawObj.jsonGoogle).length < 2000){ return rawObj}
  var src = rawObj.jsonGoogle;
  var cleaned = {};
  var removed = [];

  var validSid = /^\d{4,6}$/;

  Object.keys(src).forEach(sid => {
    var val = src[sid];

    // 檢查代號
    if (!validSid.test(sid)) {
      removed.push({sid, reason: "invalid_sid"});
      return;
    }

    // 權證：02xxx～07xxx
    var h2 = sid.substring(0, 2);
    if (h2 >= "02" && h2 <= "07") {
      removed.push({sid, reason: "warrant"});
      return;
    }

    // 債券：9xxxx
    if (sid.startsWith("9")) {
      removed.push({sid, reason: "bond"});
      return;
    }

    // 非 ETF 卻是 6 位數 → 外國股票
    if (sid.length === 6 && !sid.startsWith("00")) {
      removed.push({sid, reason: "foreign"});
      return;
    }

    // 檢查 "--"
    if (val.indexOf("--") !== -1) {
      removed.push({sid, reason: "missing_value"});
      return;
    }

    // 檢查欄位格式（逗號數）
    var parts = val.split(",");
    if (parts.length !== 6) {
      removed.push({sid, reason: "invalid_format"});
      return;
    }

    // "stat" in jsonGoogle
    if (sid== 'stat') {
      removed.push({sid, reason: "stat_in_key"});
      return;
    }

    cleaned[sid] = val;
  });

  

  rawObj.cleanSummary = {
    before: Object.keys(src).length,
    after: Object.keys(cleaned).length,
    removedCount: removed.length,
    removed: removed.slice(0, 30)
  };
  rawObj.jsonGoogle = cleaned;
  return rawObj;
}




/**
 * auditSingleRawFile(file)
 * - 讀取 raw 原始檔案 file (來自 RAW_FOLDER_NAME)
 * - 驗證 jsonGoogle
 * - 若通過，normalize 並存到 historyStore
 * - 回傳 object { ok: true/false, file: name, details: ... }
 */
function auditSingleRawFile(file) {
  const cfg = CONFIG();
  const name = file.getName();
  let content;
  try {
    content = file.getBlob().getDataAsString('utf-8');
  } catch (e) {
    return { ok:false, file: name, error: 'read_error', message: e.toString() };
  }

  let js;
  try {
    js = JSON.parse(content);
  } catch (e) {
    return { ok:false, file: name, error: 'parse_error', message: e.toString() };
  }

  // ensure jsonGoogle exists
  if (!js.jsonGoogle || typeof js.jsonGoogle !== 'object') {
    return { ok:false, file: name, error:'missing_jsonGoogle' };
  }
  

  // extract filename date
  const fileDate = extractDateFromFilename(name); // returns YYYYMMDD or null

  //clean stock if stock count more than 30000 and from MITDX
  // if(fileDate == '20251015'){
  //   Logger.log(fileDate +": before key length " + Object.keys(js.jsonGoogle).length )
  // }
  js = cleanJsonGoogleV2(js)
  // if(fileDate == '20251015'){
  //   Logger.log(fileDate +": after key length " + Object.keys(js.jsonGoogle).length )
  // }


  //delete key"stat" if exist "jsonGoogle"
  // const keyToCheck = 'stat';
  // // 檢查鍵是否存在於物件中
  // if (keyToCheck in js['jsonGoogle']) {
  //     // 如果存在，則使用 delete 運算符刪除該屬性
  //     delete js['jsonGoogle'][keyToCheck];
  //     console.log(`✅ 鍵 '${keyToCheck}' 已刪除。`);
  // }
  // } else {
  //     // console.log(`❌ 鍵 '${keyToCheck}' 不存在。`);
    
  // }

  // validate rows
  const keys = Object.keys(js.jsonGoogle);
  const stocksCount = keys.length;
  const MIN = cfg.MIN_EXPECTED_STOCKS;

  const rowErrors = [];
  const dateCounters = {};
  // const key_collect = []
  // const invalidate_key_collect = []
  keys.forEach(sid => {


    // if ( isNumeric(sid)) {
    //     console.log(`'${sid}' 是數字。`);
    //     key_collect.push(key_collect)
    //     // 這是數字，可以繼續處理
    // } else {
    //     // 這不是數字，執行您要求的列印
    //     console.log(`'${sid}' 不是有效的數字，請檢查。****************************`);
    //     invalidate_key_collect.push(invalidate_key_collect);
    //     return
    // }



    const v = js.jsonGoogle[sid];
    if (typeof v !== 'string') {
      rowErrors.push({ sid: sid, reason: 'not_string' });
      return;
    }
    const parts = v.split(',').map(s => s.trim());
    if (parts.length < 6) {
      rowErrors.push({ sid: sid, reason: 'not_enough_fields', got: parts.length });
      return;
    }
    const dt = parts[0];
    const parsed = parseDateString(dt);
    if (!parsed) {
      rowErrors.push({ sid: sid, reason: 'invalid_datetime', value: dt });
    } else {
      dateCounters[parsed.dateKey] = (dateCounters[parsed.dateKey]||0) + 1;
    }
    // numeric checks
    for (let i=1;i<=5;i++){
      if (
        // parts[i]==='' || parts[i]===null || isNaN(Number(parts[i]))
          parts[i] === '' ||
          parts[i] === null ||
          parts[i] === '0' ||
          parts[i] === 0 ||
          isNaN(Number(parts[i]))
        ) {
        rowErrors.push({ sid: sid, reason: 'invalid_number', idx:i, val:parts[i] });
        break;
      }
    }
  });

  // decide dominant date
  const dateEntries = Object.entries(dateCounters).sort((a,b)=>b[1]-a[1]);
  const dominant = dateEntries.length ? dateEntries[0][0] : null;
  let dateMismatch = false;
  if (fileDate && dominant) {
    if (fileDate !== dominant) dateMismatch = true;
  } else if (!dominant) dateMismatch = true;

  if (rowErrors.length === 0 && !dateMismatch && stocksCount >= MIN) {
    // normalize & save
    try {
      const clean = normalizeJson(js, dominant || fileDate);
      saveToHistoryStore(dominant || fileDate, clean);
      return { ok:true, file:name, fileDate: dominant || fileDate, stocksCount: stocksCount };
    } catch (e) {
      return { ok:false, file:name, error:'save_error', message: e.toString() };
    }
  } else {
    const details = { rowErrorsTotal: rowErrors.length, sampleRowErrors: rowErrors.slice(0,20), dominantDate:dominant, fileNameDate:fileDate, stocksCount:stocksCount };
    // attempt auto-fix for some error types
    if ((details.rowErrorsTotal > 0 || dateMismatch || stocksCount < MIN) && canAutoFix(details)) {
      const fixRes = false; // tryAutoFixForFile(name, dominant || fileDate);
      if (fixRes && fixRes.fixed) {
        return { ok:true, file:name, autoFixed:true, details: fixRes };
      }
    }
    return { ok:false, file:name, error:'validation_failed', details: details };
  }
}

/**
 * normalizeJson(js, dateKey)
 * - produce a canonical clean object:
 *   { date: 'YYYYMMDD', fields: 'Date,Close,High,Low,Open,Volume', jsonGoogle: {...} }
 */
// function normalizeJson(js, dateKey) {
//   const clean = { date: dateKey, fields: 'Date,Close,High,Low,Open,Volume', jsonGoogle: {} };
//   Object.keys(js.jsonGoogle).forEach(sid => {
//     const v = js.jsonGoogle[sid];
//     // ensure string and 6 fields
//     const parts = String(v).split(',').map(s=>s.trim());
//     // ensure datetime iso like YYYY-MM-DD HH:MM:SS
//     const parsed = parseDateString(parts[0]);
//     const dtIso = parsed ? (parsed.iso + (parts[0].indexOf(':')>-1 ? ' ' + parts[0].split(' ')[1] : ' 00:00:00')) : parts[0];
//     // reorder to Date,Close,High,Low,Open,Volume
//     const close = parts[1] || '';
//     const high = parts[2] || '';
//     const low = parts[3] || '';
//     const open = parts[4] || '';
//     const vol = parts[5] || '';
//     clean.jsonGoogle[sid] = `${dtIso}, ${close}, ${high}, ${low}, ${open}, ${vol}`;
//   });
//   return clean;
// }
function normalizeJson(js, dateKey) {
  const clean = {
    date: dateKey,
    fields: 'Date,Close,High,Low,Open,Volume',
    jsonGoogle: {}
  };

  Object.keys(js.jsonGoogle).forEach(sid => {
    const v = js.jsonGoogle[sid];
    const parts = String(v).split(',').map(s => s.trim());

    // 6 個欄位：Date, Close, High, Low, Open, Volume
    const dtRaw = parts[0];
    const nums = parts.slice(1); // [Close, High, Low, Open, Volume]

    // ====== 過濾條件 ======
    // 任一欄位 "--" / "" / "0" / 不是數字 → 直接跳過
    const invalid = nums.some(x =>
      x === '--' ||
      x === '' ||
      x === '0' ||
      isNaN(Number(x))
    );
    if (invalid) return;  // 整筆排除

    // ====== 日期處理 ======
    const parsed = parseDateString(dtRaw);
    const dtIso = parsed
      ? (parsed.iso + (dtRaw.includes(':') ? ' ' + dtRaw.split(' ')[1] : ' 00:00:00'))
      : dtRaw;

    const [close, high, low, open, vol] = nums;

    clean.jsonGoogle[sid] = `${dtIso}, ${close}, ${high}, ${low}, ${open}, ${vol}`;
  });

  return clean;
}


/**
 * canAutoFix(details) - simple policy
 */
function canAutoFix(details) {
  // only auto-fix when limited problems (e.g. low stocks or date mismatch or some row errors)
  return true;
}

/**
 * tryAutoFixForFile(filename, dateKey)
 * - attempt to fetch again from SOURCE_B then SOURCE_A (you can change order)
 * - if succeed, save normalized and return { fixed:true, source:'B', info:... }
 */
function tryAutoFixForFile(filename, dateKey, return_data=false) {
  const cfg = CONFIG();
  const nameDate = extractDateFromFilename(filename) || dateKey;
  if (!nameDate) return null;
  // try sourceB (date param)
  // const b = autoFetchFromSourceB(nameDate);
  const b = safeFetchWithRetry(nameDate, source='B');
  if (b && b.jsonGoogle && Object.keys(b.jsonGoogle).length >= cfg.MIN_EXPECTED_STOCKS) {
    const clean = normalizeJson(b, nameDate);
    saveToHistoryStore(nameDate, clean);
    writeLog('AUTO_FIX', 'reFetch', filename, 'FIXED', 'fixed by SOURCE_B', nameDate);
    // sendLine(`AutoFix: ${filename} fixed by SOURCE_B (${nameDate})`);
    let clean_ = clean
    if(! return_data){ clean_ = null }
    return { fixed:true, source:'B', 'data': clean_ };
  }
  // try sourceA
  
  // const a = autoFetchFromSourceA(nameDate);
  const a = safeFetchWithRetry(nameDate, source='A');

  if (a && a.jsonGoogle && Object.keys(a.jsonGoogle).length >= cfg.MIN_EXPECTED_STOCKS) {
    const clean = normalizeJson(a, nameDate);
    saveToHistoryStore(nameDate, clean);
    writeLog('AUTO_FIX', 'reFetch', filename, 'FIXED', 'fixed by SOURCE_A', nameDate);
    // sendLine(`AutoFix: ${filename} fixed by SOURCE_A (${nameDate})`);
    let clean_ = clean
    if(! return_data){ clean_ = null }
    return { fixed:true, source:'A', 'data': clean_ };
  }
  // failed
  writeLog('AUTO_FIX', 'reFetch', filename, 'FAILED', 'auto-fix failed', nameDate);
  // sendLine(`AutoFix FAILED: ${filename}`);
  // `Fail to fetch from source ${idx + 1} / ${totalFiles} - 處理: ${filename}`
  return { fixed:false , message: ' Fail to fetch from source A & B '};
}

/* utility parsing helpers (reused from earlier code) */
function extractDateFromFilename(name) {
  const m = name.match(/(20\d{6}|2\d{7}|\d{7,8})/);
  if (m) {
    const s = m[0];
    if (s.length === 8 && s.startsWith('20')) return s;
    if (s.length === 7) {
      const roc = parseInt(s.slice(0,3),10);
      const mmdd = s.slice(3).padStart(4,'0');
      const year = 1911 + roc;
      return '' + year + mmdd;
    }
  }
  return null;
}
function parseDateString(dtStr) {
  if (!dtStr) return null;
  let s = String(dtStr).trim();
  s = s.replace(/\//g,'-');
  const m = s.match(/(20\d{2})[-\/]?(\d{1,2})[-\/]?(\d{1,2})/);
  if (m) {
    const y = m[1], mm = m[2].padStart(2,'0'), dd = m[3].padStart(2,'0');
    return { dateKey: y + mm + dd, iso: `${y}-${mm}-${dd}` };
  }
  // ROC
  const m2 = s.match(/(\d{3})[-\/]?(\d{1,2})[-\/]?(\d{1,2})/);
  if (m2) {
    const roc = parseInt(m2[1],10); const year = 1911 + roc;
    const mm = m2[2].padStart(2,'0'), dd = m2[3].padStart(2,'0');
    return { dateKey: '' + year + mm + dd, iso: `${year}-${mm}-${dd}` };
  }
  return null;
}



/**
 * 檢查 Google Drive 根目錄或可見範圍內是否存在指定日期格式的檔案。
 * * @param {string} dateString 格式為 "YYYYMMDD" 的日期字串 (例如: "20251114")。
 * @returns {boolean} 如果找到檔案則返回 true，否則返回 false。
 */
function checkCleanFileExistenceByDate(dateString) {
  // 1. 格式轉換：將 "YYYYMMDD" 轉換為 "YYYYMMDD_clean.json"
  const targetFileName = `${dateString}_clean.json`;
  
  Logger.log(`目標檔案名稱為: ${targetFileName}`);

  try {
    // 2. 使用 DriveApp.getFilesByName 檢查檔案是否存在
    // DriveApp.getFilesByName 返回一個 FileIterator 疊代器
    const files = DriveApp.getFilesByName(targetFileName);
    
    // 3. 檢查疊代器中是否有下一個檔案 (即是否找到至少一個同名檔案)
    if (files.hasNext()) {
      const foundFile = files.next();
      Logger.log(`✅ 檔案存在！ID: ${foundFile.getId()}`);
      return true;
    } else {
      Logger.log(`❌ 檔案不存在: ${targetFileName}`);
      return false;
    }
  } catch (e) {
    Logger.log(`❌ 執行 DriveApp 查詢時發生錯誤: ${e.message}`);
    return false;
  }
}

