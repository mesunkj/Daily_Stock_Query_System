// D-3: 統一主控函式 (Master Entry Point)
function runDailyMaster() {
  const cfg = CONFIG_daily_increment();
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd');
  const masterPropKey = 'MASTER_ATTEMPT_COUNT';
  const lock = LockService.getScriptLock();
  
  // 1. 取得鎖定 (Master Lock)
  if (!lock.tryLock(5000)) {
    writeLog('MASTER', 'LOCK_FAIL', today, 'SKIP', 'Failed to acquire Master lock. Another process is running.');
    return;
  }

  try {
    // 2. 檢查 Clean Data 依賴 (Check-First Logic)
    let cleanDataFileId = '';
    let attemptCount = Number(PropertiesService.getScriptProperties().getProperty(masterPropKey) || 1);
    
    // (D-2 Check): 嘗試載入 Clean Data 檔案
    try {
      // 假設 D-2 成功，則檔案存在，直接跳過 Fetch API
      const dateStr = '20251118' ; //today ;
      const cleanData = load_daily_json(dateStr);
      if (! cleanData) {
        const filename = dateStr + '_clean.json'

        cleanData =  tryAutoFixForFile(filename, dateStr, return_data=true) ;// getTodayCleanData(); 
        if(!cleanData){ new Error('Ok to tryAutoFixForFile, but no data reurned')}
        writeLog('MASTER', 'CLEAN_DATA_CHECK', today, 'FOUND', 'Clean Data file found. Skipping Fetch API.');
      }
      // 3. 進入 Stage B (增量運算)
      writeLog('DISPATCHER', 'START', today, 'OK', 'Starting Incremental Dispatcher.');
      // runDispatcher(cleanData); 
      
      // 4. 成功完成，清除重試計數
      PropertiesService.getScriptProperties().deleteProperty(masterPropKey);

    } catch (e) {
      // Clean Data 檔案不存在或載入失敗 (進入 Stage A 外部重試邏輯)
      
      if (attemptCount <= cfg.RETRY_EXTERNAL_COUNT) {
        writeLog('FETCH', `EXTERNAL_ATTEMPT_${attemptCount}`, today, 'PENDING', `Clean Data missing. Starting Fetch API attempt ${attemptCount}.`);
        
        try {
          // (D-1 Call): 執行 Stage A 核心邏輯 (內部含 10 次重試)
          cleanDataFileId = fetchAndCleanRawData(); 
          
          // Stage A 成功，立刻進入 Stage B 
          const cleanData = getTodayCleanData(); // 重新載入剛寫入的檔案
          runDispatcher(cleanData); 
          
          // Stage A/B 成功完成，清除重試計數
          PropertiesService.getScriptProperties().deleteProperty(masterPropKey);

        } catch (fetchError) {
          // Stage A (Fetch) 失敗 (內部 10 次重試後仍失敗)
          writeLog('FETCH', `EXTERNAL_ATTEMPT_${attemptCount}`, today, 'FAIL', fetchError.message);
          
          // 外部重試接力
          if (attemptCount < cfg.RETRY_EXTERNAL_COUNT) {
            PropertiesService.getScriptProperties().setProperty(masterPropKey, attemptCount + 1);
            _setDelayedTrigger('runDailyMaster', cfg.RETRY_EXTERNAL_DELAY_MINS);
          } else {
            // 外部重試 3 次失敗，發出最終警報
            _sendAlertEmail(`[CRITICAL FAILURE] Fetch API Failed 3 Times`, `Clean Data for ${today} could not be retrieved after 3 attempts. Manual intervention required. Error: ${fetchError.message}`);
            writeLog('FETCH', 'EXTERNAL_FAIL', today, 'CRITICAL', 'Final API Fetch failed. Alert sent.');
          }
        }

      } else {
         // Should not reach here if logic is clean, but for safety
         writeLog('MASTER', 'FLOW_ERROR', today, 'CRITICAL', 'Reached end of attempts without clearing status.');
      }
    }
  } catch (globalError) {
    writeLog('MASTER', 'GLOBAL_ERROR', today, 'CRITICAL', 'Master routine terminated unexpectedly: ' + globalError.message);
  } finally {
    if (lock.hasLock()) {
      lock.releaseLock();
      writeLog('MASTER', 'LOCK_RELEASE', today, 'OK', 'Master lock released.');
    }
  }
}


// D-4: 增量運算核心函式 (Stage B)
function runDispatcher(dailyRawData_All) {
  const cfg = CONFIG_daily_increment();
  const bookID = cfg.STOCKBOOK_ID || cfg.TESBOOK_ID
  const ss = SpreadsheetApp.openById(bookID);  
  const sh = ss.getSheetByName(cfg.INDICATOR_CACHE_SHEET);
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd');

  // Load progress
  const prop = PropertiesService.getScriptProperties();
  let startIndex = Number(prop.getProperty('LAST_SYMBOL_INDEX') || 1);
  const totalRows = sh.getLastRow();
  const startTime = Date.now();
  const dailyRawData = dailyRawData_All['jsonGoogle']
  const dailyRawFields = dailyRawData_All['Fields']
  const dailyRawDate = dailyRawData_All['Date']
  
  // *** 【新增或調整：內部檢查緩衝時間】 ***
  // 設定一個比 cfg.TIME_LIMIT_MS 短的緩衝時間，用於中途檢查 (例如 5 分鐘的 cfg.TIME_LIMIT_MS，內部檢查 4 分鐘)
  const TIME_BUFFER_MS = cfg.TIME_LIMIT_MS - (60 * 1000); // 留 1 分鐘給系統執行 I/O 和接力設定
  if (TIME_BUFFER_MS <= 0) { 
      // 若 cfg.TIME_LIMIT_MS 太短，則內部檢查應使用一個安全的最小值
      const SAFE_INTERNAL_LIMIT = 240000; // 4 minutes
      TIME_BUFFER_MS = Math.min(cfg.TIME_LIMIT_MS, SAFE_INTERNAL_LIMIT);
  }
  
  let currentBlockStart = startIndex;
  
  while (currentBlockStart < totalRows) {
    // 1. B-5: 總體時間預算檢查 (Safety Check) - 仍然必要
    if (Date.now() - startTime > cfg.TIME_LIMIT_MS) {
      prop.setProperty('LAST_SYMBOL_INDEX', currentBlockStart);
      writeLog('DISPATCHER', 'TIME_OUT', currentBlockStart, 'BREAK', 'Time limit reached (overall limit). Saving index for next trigger.');
      _setDelayedTrigger('runDailyMaster', cfg.RETRY_EXTERNAL_DELAY_MINS);
      return; // 終止當前執行，等待下一次排程接力
    }

    const endIndex = Math.min(currentBlockStart + cfg.MAX_BLOCK_ROWS - 1, totalRows - 1);
    const range = sh.getRange(currentBlockStart + 1, 1, endIndex - currentBlockStart + 1, sh.getLastColumn());
    const values = range.getValues();
    const newValues = [];
    
    // 2. B-6: 單一批次處理 (使用標準 FOR 迴圈替代 forEach)
    for (let i = 0; i < values.length; i++) { // i 是在 values 陣列中的索引 (0 to 99)
      const row = values[i];
      const actualRowIndex = currentBlockStart + i; // 實際在試算表中的行號索引 (從 startIndex 開始計算)
      const oldRow = [...row]; // 複製舊行數據

      // *** 【核心機制 2.1：單筆處理前的高頻時間檢查】 ***
      if (Date.now() - startTime > TIME_BUFFER_MS) {
        
        // 🚨 發生超時：必須在硬性超時前，保存已處理的 i 筆數據
        
        // a) 寫回已處理的數據 (從 i = 0 到 i-1)
        if (newValues.length > 0) {
           // 只寫回 newValues 內已累積的 i 行資料
           const rangeToWrite = sh.getRange(currentBlockStart + 1, 1, newValues.length, sh.getLastColumn());
           rangeToWrite.setValues(newValues);
           writeLog('DISPATCHER', 'MID_BATCH_WRITE', `${currentBlockStart}-${actualRowIndex - 1}`, 'PARTIAL', 'Partial batch written before timeout.');
        }

        // b) 設定進度並接力
        prop.setProperty('LAST_SYMBOL_INDEX', actualRowIndex + 1); // +1 確保從下一筆開始
        writeLog('DISPATCHER', 'MID_BATCH_TIMEOUT', actualRowIndex + 1, 'BREAK', `Mid-batch time limit reached. Saved index ${actualRowIndex + 1} and setting relay.`);
        _setDelayedTrigger('runDailyMaster', cfg.RETRY_EXTERNAL_DELAY_MINS);
        return; // 終止當前執行
      }

      // Check 1: 今日沒有數據 或 已處理
      if (!todayDataStr || row[cfg.COL.last_date_processed] === today) {
        newValues.push(oldRow);
        continue; // 繼續下一筆
      }

      try {
        // ... (原有的計算邏輯 C-1, C-2, C-3, C-4...) ...
        
        // Parse today's data (Close, High, Low, etc.)
        const todayDataArr = todayDataStr.split(',');
        const todayClose = parseFloat(todayDataArr[1]); 
        const todayHigh = parseFloat(todayDataArr[2]);
        const todayLow = parseFloat(todayDataArr[3]);
        
        // C-1: 處理歷史窗口滾動
        const oldHistoryJson = oldRow[cfg.COL.closeHistory_60];
        const oldHistoryArr = JSON.parse(oldHistoryJson);
        
        oldRow[cfg.COL.closeHistory_60] = _rollHistoryWindow(oldHistoryArr, todayClose, 60); 

        // C-2/C-3/C-4: 指標增量計算
        _updateIndicatorsIncrements(oldRow, oldHistoryArr, todayClose, {high: todayHigh, low: todayLow, close: todayClose}, cfg.COL);
        
        // 月線指標更新
        let PriceSeries_60_Months = oldRow[cfg.COL.M_agg_json];
        if(typeof(PriceSeries_60_Months) == 'string'){ PriceSeries_60_Months = JSON.parse(PriceSeries_60_Months)}
        const I_Prev = {
            'K_Prev': oldRow[cfg.COL.M_K] /* 上一期 K 值 */,
            'D_Prev': oldRow[cfg.COL.M_D]/* 上一期 D 值 */,
            'EMA12_Prev': oldRow[cfg.COL.M_EMA12]/* 上一期 12 日 EMA 值 */,
            'EMA26_Prev': oldRow[cfg.COL.M_EMA26]/* 上一期 26 日 EMA 值 */,
            'DEM_Prev': oldRow[cfg.COL.M_DEM]/* 上一期 DEM (MACD線) 值 */,
            'Date_Prev': oldRow[cfg.COL.M_current_month]/* 上一期數據的月份 (YYYY-MM) */
        };
        const M_Pointers = CalculateMonthlyIndicators(oldRow,PriceSeries_60_Months, I_Prev, todayDataStr, cfg.COL)

        
        // 4. 關鍵流程欄位更新與 HASH 計算 (New)

        // [New: 4.1] 計算並更新 last_data_hash (GAS MD5)
        // 使用 Utilities.computeDigest 對 closeHistory_60 的字串內容進行 MD5
        const historyBytes = Utilities.newBlob(closeHistoryStr).getBytes();
        const hashBytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, historyBytes);
        const last_data_hash = hashBytes.map(byte => (byte & 0xFF).toString(16).padStart(2, '0')).join('');

        oldRow[cfg.COL.last_data_hash] = last_data_hash; // <--- 更新 COL 2        
        // 更新處理日期
        oldRow[cfg.COL.last_date_processed] = today;
        oldRow[cfg.COL.meta_json] = JSON.stringify({  "generated_at": Utilities.formatDate(new Date(), Session.getScriptTimeZone(),'yyyy-MM-dd')});
        
        // *** 【應用追蹤機制並報告】 ***
        const { changedFields, changes, unchangedFields } = trackUpdates(oldRow, row, cfg.COL);
        
        // 執行驗證與寫入 Log
        performValidationAndLog(sid, changedFields, changes, unchangedFields, today, cfg.COL);

        // 累積新行數據
        newValues.push(oldRow);
        
      } catch (e) {
        // 3. B-6.6: 錯誤捕捉與重算隊列

        // 1. 設置錯誤標記到當前行 (oldRow)
        oldRow[cfg.COL.last_error_msg] = `Incremental calc failed on ${today}: ${e.message}`; 
        oldRow[cfg.COL.need_recalc_flag] = true; // 設置為 true
        
        // 2. 寫入 Log Sheet
        writeLog('DISPATCHER', 'CALC_FAIL', sid, 'ERROR', e.message);
        
        // 3. 通知外部系統 (寫入重算隊列 Sheet)
        _addToRecalcQueue(sid, `Incremental calc failed on ${today}: ${e.message}`);
        
        // 4. 寫回 (帶有標記的) 舊數據，等待 Python 修復
        newValues.push(oldRow);        
      }
    } // End of FOR loop (i)

    // 4. 批次寫回與進度儲存 (Atomic Write)
    // 如果 FOR 迴圈正常跑完 (沒有觸發內部的 return)
    if (newValues.length > 0) {
        range.setValues(newValues); // 寫回整個 Batch (例如 100 筆)
    }
    
    currentBlockStart = endIndex + 1;
    prop.setProperty('LAST_SYMBOL_INDEX', currentBlockStart);
    writeLog('DISPATCHER', 'BATCH_SUCCESS', `${currentBlockStart}-${endIndex}`, 'OK', 'Batch processed.');
  }
  
  // 5. 成功完成所有行
  prop.deleteProperty('LAST_SYMBOL_INDEX');
  writeLog('DISPATCHER', 'FINISH', 'ALL', 'COMPLETE', 'All rows successfully processed for the day.');
}