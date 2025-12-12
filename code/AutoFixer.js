// AutoFixer.gs
/**
 * AutoFixer: 嘗試從 SOURCE_A_URL / SOURCE_B_URL 抓取某日期資料 (回傳統一 json-like object)
 * 注意：由於外部 API 格式多變，下面只是基本範例；你可以依你實際格式微調
 */

function autoFetchFromSourceA(dateStr) {
  // dateStr expected YYYYMMDD
  const cfg = CONFIG();
  const url = cfg.SOURCE_A_URL; // if source A doesn't need date param (STOCK_DAY_ALL)
  try {
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return null;
    const js = JSON.parse(res.getContentText());
    // 正確！使用反引號 (`) 和 ${} 語法
    if (js.date != dateStr) {
      throw new Error(`fetch URL_A with different date, given date ${dateStr}, got date ${js.date}`);
    }
    //mapping fields
    if(js){ js.fields = A_Fields_Mapping}
    // convert to your jsonGoogle format
    return convertExternalToJsonGoogle(js, dateStr);
  } catch (e) {
    Logger.log('autoFetchFromSourceA error: ' + e);
    return null;
  }
}

function autoFetchFromSourceB(dateStr) {
  const cfg = CONFIG();
  const url = cfg.SOURCE_B_URL + dateStr; // SOURCE_B_URL expects date param YYYYMMDD

// 設置 UrlFetchApp.fetch 的選項
  const options = {
    muteHttpExceptions: true, // 即使 API 返回 4xx/5xx 狀態碼，也不拋出異常
    timeout: 120, // **應用更長的超時時間** 2min
    // 可以在這裡加入其他必要的 headers 或 payload
  };


  try {
    // const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    const res = UrlFetchApp.fetch(url, options);
    if (res.getResponseCode() !== 200) return null;
    const js = JSON.parse(res.getContentText());
    const js_ = filter_B_find(js)
    if(js_){ js_.fields = B_Fields_Mapping}
    return convertExternalToJsonGoogle(js_, dateStr);
  } catch (e) {
    Logger.log('autoFetchFromSourceB error: ' + e);
    return null;
  }
}
function filter_B_find(js) {
  if (!js || !js.tables) {
    return null; // 處理 js 或 tables 不存在的情況
  }

  // find() 會遍歷陣列，當回呼函式返回 true 時，它會立即返回該 row
  const result = js.tables.find(row => {
    const title = row.title;
    // 檢查 title 存在且包含目標字串
    return title && title.indexOf('每日收盤行情(全部)') >= 0;
  });

  // 如果找到，返回 row；如果沒找到，find() 返回 undefined
  return result || null; // 確保返回 null 而非 undefined
}

/**
 * convertExternalToJsonGoogle(js,dateStr)
 * - 你需要根據 source A/B 实际结构实现解析与 mapping
 * - 這裡給一個範例骨架，實際可能需要你微調
 */
function convertExternalToJsonGoogle(js, dateStr) {
  // if js has data array with fields, map fields to order Date,Close,High,Low,Open,Volume
  try {
    const out = { date: dateStr, jsonGoogle: {} };
    if (js && js.data && js.fields) {
      const fields = Array.isArray(js.fields) ? js.fields : String(js.fields).split(',');
      // find indices
      const idx = {
        dateIndex: fields.indexOf('Date') >= 0 ? fields.indexOf('Date') : 0,
        close: fields.indexOf('Close') >= 0 ? fields.indexOf('Close') : -1,
        high: fields.indexOf('High') >= 0 ? fields.indexOf('High') : -1,
        low: fields.indexOf('Low') >= 0 ? fields.indexOf('Low') : -1,
        open: fields.indexOf('Open') >= 0 ? fields.indexOf('Open') : -1,
        volume: fields.indexOf('Volume') >= 0 ? fields.indexOf('Volume') : -1
      };
      // if data is object map or array...
      if (Array.isArray(js.data)) {
        // js.data.forEach(row => {
        //   // row is array of values in fields order
        //   const sid = String(row[0]).padStart(4,'0');
        //   const dt =  (dateStr + ' 13:00:00');
        //   const close = idx.close>=0 ? row[idx.close] : '';
        //   const high = idx.high>=0 ? row[idx.high] : '';
        //   const low = idx.low>=0 ? row[idx.low] : '';
        //   const open = idx.open>=0 ? row[idx.open] : '';
        //   const vol = idx.volume>=0 ? row[idx.volume] : '';
        //   out.jsonGoogle[sid] = `${dt}, ${close}, ${high}, ${low}, ${open}, ${vol}`;
        // });
        js.data.forEach(row => {
          // row is already a clean JS array from JSON.parse
          const sid = String(row[0]).padStart(4,'0');
          const dt = (dateStr + ' 13:00:00');

          // helper: 移除千分位并转成数字
          const clean = v => {
            if (v === undefined || v === null) return '';
            return String(v).replace(/,/g, '');   // 去掉千分位
          };

          const close = idx.close>=0 ? clean(row[idx.close]) : '';
          const high  = idx.high>=0  ? clean(row[idx.high])  : '';
          const low   = idx.low>=0   ? clean(row[idx.low])   : '';
          const open  = idx.open>=0  ? clean(row[idx.open])  : '';
          const vol   = idx.volume>=0? clean(row[idx.volume]) : '';

          // safe output
          out.jsonGoogle[sid] = `${dt},${close},${high},${low},${open},${vol}`;
        });

      } else if (typeof js.data === 'object') {
        // some APIs return object map; adapt if needed
        Object.keys(js.data).forEach(k => {
          // best-effort: try to construct, may need adjustments
          out.jsonGoogle[k] = js.data[k];
        });
      }
    }
    return out;
  } catch (e) {
    return null;
  }
}

/**
 * 帶有重試邏輯的安全呼叫函式。
 * @param {string} nameDate 傳遞給 autoFetchFromSourceB 的參數。
 * @returns {any | null} 成功呼叫的結果，如果 3 次都失敗則返回 null。
 */
function safeFetchWithRetry(nameDate, source='B') { //A: SOURCE_A_URL, B: SOURCE_B_URL
  const MAX_RETRIES = 3;
  const DELAY_MS = 8000; // 5 秒延遲 (您可以調整此值)
  let result = null;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    Logger.log(`嘗試呼叫 autoFetchFromSourceB(${nameDate})，第 ${attempt} 次`);
    
    try {
      // 執行核心函式
      let b;
      if(source == 'A'){b = autoFetchFromSourceA(nameDate);}
      else {b = autoFetchFromSourceB(nameDate);}
       
      if(b){
        // 如果執行成功，設定結果並跳出迴圈
        result = b;
        Logger.log(`✅ 第 ${attempt} 次嘗試成功！`);
        break; 
      }else{throw new Error('got null, may be network busy'); }
      

      
    } catch (e) {
      // 捕獲錯誤，如果不是最後一次嘗試，則延遲並繼續
      Logger.log(`❌ 第 ${attempt} 次嘗試失敗。錯誤: ${e.message}`);
      
      if (attempt < MAX_RETRIES) {
        // 延遲執行，避免立即重試造成伺服器壓力
        Logger.log(`等待 ${DELAY_MS / 1000} 秒後再次重試...`);
        Utilities.sleep(DELAY_MS); 
      } else {
        Logger.log(`💥 重試次數已達上限 (${MAX_RETRIES})。任務失敗。`);
      }
    }
  }

  return result;
}


// 假設這些變數在全域或其他地方已定義/可用
// const AU = ['20060925'...]; 
// const AU_dates = ['STOCK_DAY_ALL20060925.json',...];
// function tryAutoFixForFile(filename, dateStr) { ... }
// function checkCleanFileExistenceByDate(dateString) { ... }

function processFilesWithProgress() {
  const props = PropertiesService.getScriptProperties();

  const totalFiles = AU.length;
  const errorItems = []; // 用於記錄所有失敗的項目

  // 時間限制（以毫秒為單位），可依需求調整
  // 使用 || 確保如果屬性不存在或為空，則使用預設值
  const DEFAULT_TIME_LIMIT_MS = Number(props.getProperty('HISTORY_AUDIT_TIME_LIMIT_MS') || 5.5 * 60 * 1000); 
  const SAFETY_MARGIN_MS = 20 * 1000; // 在剩餘 20 秒左右停止
  let start = Date.now();
  
  Logger.log(`======== 開始批次處理：共 ${totalFiles} 個檔案 ========`);

  // --- 核心修正：改用 for...of 迴圈 ---
  
  for (let idx = 0; idx < totalFiles; idx++) {
    const item = AU[idx];
    
    // 1. 時間檢查 (放在迴圈開頭以儘早退出)
    const elapsed = Date.now() - start;
    if (elapsed + SAFETY_MARGIN_MS >= DEFAULT_TIME_LIMIT_MS) {
      Logger.log('🚨 時間限制到達！剩餘安全裕度不足。');
      
      // time to stop and schedule next batch
      // 2. 觸發下一次執行
      try {
          ScriptApp.newTrigger('processFilesWithProgress') // 確保您的觸發函式名稱正確
            .timeBased()
            .after(10 * 1000) // 10 秒後重新執行
            .create();
          Logger.log('✅ 成功排程下一次執行。');
      } catch (triggerError) {
          Logger.log('❌ 排程下次執行失敗：' + triggerError.message);
      }
      
      break; // 立即跳出 for 迴圈
    }
    
    // --- 核心業務邏輯 ---
    const filename = item;
    const dateStr = AU_dates[idx];

    const fileFound = checkCleanFileExistenceByDate(dateStr);

    if (fileFound) {
      Logger.log("檔案存在, "+ dateStr+'_clean.json');
      continue; // 跳過剩餘邏輯，處理下一個檔案
    } 
    
    // 顯示進度
    Logger.log(`目前進度：${idx + 1} / ${totalFiles} - 處理: ${filename}`);
    
    try {
      const b = tryAutoFixForFile(filename, dateStr);
      
      if (!b.fixed) {
        throw new Error('修復失敗: ' + b.message);
      }
      
    } catch (e) {
      // 記錄錯誤
      const errorEntry = {
        filename: filename,
        error: e.message
      };
      errorItems.push(errorEntry);
      
      Logger.log(`🚨 錯誤發生於 ${filename}: ${e.message}`);
    }
  } // 迴圈結束
  
  // --- 顯示執行摘要 ---
  Logger.log('================================================');
  Logger.log('📊 批次處理摘要');
  Logger.log(`總處理檔案數: ${totalFiles}`);
  
  const successfulCount = totalFiles - errorItems.length;
  Logger.log(`✅ 成功修復數: ${successfulCount}`);
  Logger.log(`❌ 失敗/錯誤數: ${errorItems.length}`);
  
  if (errorItems.length > 0) {
    Logger.log('\n--- 失敗詳情 ---');
    errorItems.forEach(err => {
      Logger.log(`[${err.filename}] 錯誤訊息: ${err.error}`);
    });
  }
  Logger.log('================================================');
}
