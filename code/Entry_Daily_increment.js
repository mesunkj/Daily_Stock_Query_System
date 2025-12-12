// Entry_Daily_increment.js
/**
 * 系統主入口點與核心調度器。
 * 負責總體安全機制 (鎖定、重試、接力) 和驅動股票數據的日增量計算。
 */

// D-3: 統一主控函式 (Master Entry Point)
function runDailyMaster() {
  const cfg = CONFIG_daily_increment();
  const today =  Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd');
  const masterPropKey = 'MASTER_ATTEMPT_COUNT';  
  //check today if it is weekend day or NOT
  if( isWeekendToday() ){ 
    writeLog('MASTER', 'SKIP_TODAY', today, 'SKIP', 'today is weekend day. Skipping run.');
    return 
  }

  
  const lock = LockService.getScriptLock();
  // 新增旗標: 今日流程完成標記
  const completedFlagKey = `DAILY_PROCESS_COMPLETED_${today}`;
  // 0. 流程冪等性檢查 (新增)
  if (PropertiesService.getScriptProperties().getProperty(completedFlagKey) === 'TRUE') {
      writeLog('MASTER', 'SKIP_TODAY', today, 'SKIP', 'Process already successfully completed today. Skipping run.');
      return;
  }

  // 1. 取得鎖定 (Master Lock) - 總體安全機制，防範多實例同時運行
  if (!lock.tryLock(5000)) {
    writeLog('MASTER', 'LOCK_FAIL', today, 'SKIP', 'Failed to acquire Master lock. Another process is running.');
    return;
  }

  try {
    // 2. 檢查 Clean Data 依賴 (Check-First Logic)
    let cleanDataFileId = '';
    let attemptCount = Number(PropertiesService.getScriptProperties().getProperty(masterPropKey) || 1);
    
    // (D-2 Check) 區塊：嘗試載入前一日的 Clean Data 檔案
    try {
      // 假設 D-2 成功，則檔案存在。
      const dateStr =  today ; // 今日日期應使用實際的 D-2 日期
      let cleanData = load_daily_json(dateStr);
      if (! cleanData) {
        const filename = dateStr + '_clean.json'

        // 如果 load 失敗，嘗試使用自動修復函式取得數據
        cleanData =  tryAutoFixForFile(filename, dateStr, return_data=true) ;// getTodayCleanData(); 
        if(!cleanData){ new Error('Ok to tryAutoFixForFile, but no data reurned')} // 故意拋出錯誤以進入 catch 區塊
        else{  cleanData = cleanData.data}
        writeLog('MASTER', 'CLEAN_DATA_CHECK', today, 'FOUND', 'Clean Data file found. Skipping Fetch API.');
      }
      
      // 3. 進入 Stage B (增量運算)
      writeLog('DISPATCHER', 'START', today, 'OK', 'Starting Incremental Dispatcher.');
      runDispatcher(cleanData); // [註：此行被註釋，表示 D-2 成功時只記錄狀態，不執行 Dispatcher]
      
      // 4. 成功完成 (D-2 檢查路徑)，清除重試計數
      PropertiesService.getScriptProperties().deleteProperty(masterPropKey);

      const progressStatus =getDispatchProgressStatus(); //send gmail and report current progress
      let subject = `[成功通知] ${today} 股票數據流程完成`;
      let body = `
            日期: ${today}
            狀態: 成功完成
            訊息: 當日股票數據已成功處理並備妥。
            路徑: 數據透過 ${  'D-2/Fetch API'} 取得。
          `;      
      if(!progressStatus.isComplete){
        subject = `[${today}]`+ progressStatus.statusMessage
        body = `continue ${progressStatus.statusMessage}`
      }
  
      // 成功或接力時發送郵件
      _sendAlertEmail(subject, body);

      if(progressStatus.isComplete){
        writeLog('SUCCESS',  'Process Completed', today, 'Daily', 'Daily stock data successfully processed and email sent.');


        selectiveCleanupAndInitialize(); //clear property and reOpen runDailyMaster 
        
        _setDelayedTrigger('ENTRY_integrateStockData', cfg.RETRY_EXTERNAL_DELAY_MINS);
      }
      return;


    } catch (e) {
      // Clean Data 檔案不存在或載入失敗 (進入 Stage A 外部重試邏輯)

      writeLog('Main Fetal', 'attemptCount', today, 'Error', e);
      if (attemptCount <= cfg.RETRY_EXTERNAL_COUNT) {
        writeLog('FETCH', `EXTERNAL_ATTEMPT_${attemptCount}`, today, 'PENDING', `Clean Data missing. Starting Fetch API attempt ${attemptCount}.`);
        
        try {
          // (D-1 Call): 執行 Stage A 核心邏輯 (內部含多次重試)
          cleanDataFileId = fetchAndCleanRawData(); 
          
          // Stage A 成功，立刻進入 Stage B 
          const cleanData = getTodayCleanData(); // 重新載入剛寫入的檔案
          runDispatcher(cleanData); // 執行核心增量計算
          
          // Stage A/B 成功完成 (Fetch 路徑)，清除重試計數
          PropertiesService.getScriptProperties().deleteProperty(masterPropKey);

        } catch (fetchError) {
          // Stage A (Fetch) 失敗 (內部重試後仍失敗)
          writeLog('FETCH', `EXTERNAL_ATTEMPT_${attemptCount}`, today, 'FAIL', fetchError.message);
          
          // 外部重試接力
          if (attemptCount < cfg.RETRY_EXTERNAL_COUNT) {
            PropertiesService.getScriptProperties().setProperty(masterPropKey, attemptCount + 1);
            _setDelayedTrigger('runDailyMaster', cfg.RETRY_EXTERNAL_DELAY_MINS);
          } else {
            // 外部重試達最大次數，發出最終警報
            _sendAlertEmail(`[CRITICAL FAILURE] Fetch API Failed 3 Times`, `Clean Data for ${today} could not be retrieved after 3 attempts. Manual intervention required. Error: ${fetchError.message}`);
            writeLog('FETCH', 'EXTERNAL_FAIL', today, 'CRITICAL', 'Final API Fetch failed. Alert sent.');
            selectiveCleanupAndInitialize(); //clear property and reOpen runDailyMaster 

          }
        }

      } else {
         // Should not reach here if logic is clean, but for safety
         writeLog('MASTER', 'FLOW_ERROR', today, 'CRITICAL', 'Reached end of attempts without clearing status.');
        selectiveCleanupAndInitialize(); //clear property and reOpen runDailyMaster 

      }
    }
  } catch (globalError) {
    // 捕捉所有未預期錯誤，寫入 Log
    writeLog('MASTER', 'GLOBAL_ERROR', today, 'CRITICAL', 'Master routine terminated unexpectedly: ' + globalError.message);
  } finally {
    // 確保鎖定被釋放
    if (lock.hasLock()) {
      lock.releaseLock();
      writeLog('MASTER', 'LOCK_RELEASE', today, 'OK', 'Master lock released.');
    }
  }
}

// ----------------------------------------------------
// D-4: 核心調度器 (Dispatcher) - 處理增量計算與批次/接力控制
// ----------------------------------------------------

function runDispatcher(dailyRawData_All_) { 

    const cfg = CONFIG_daily_increment();
    const ss = SpreadsheetApp.openById(cfg.STOCKBOOK_ID);
    const sheet = ss.getSheetByName(cfg.INDICATOR_CACHE_SHEET);
    const today =  Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd');
    const startTime = Date.now();
    const TIME_BUFFER_MS = 60 * 1000; // 1 分鐘緩衝，用於在寫回前進行時間檢查
    const dailyRawData_All = dailyRawData_All_['jsonGoogle']

    // 恢復上次進度 (從 Properties Service 取得起始行索引)
    let prop = PropertiesService.getScriptProperties();
    const startIndexKey = 'LAST_SYMBOL_INDEX';
    let startRowIndex = Number(prop.getProperty(startIndexKey) || 1); // 從數據行 1 開始 (A2)

    // 獲取所有數據 (假設 header 在 A1)
    const range = sheet.getDataRange();
    const values = range.getValues();
    const totalRows = values.length;
    let actualRowIndex = 0; // 當前處理到的數據行索引 (從 1 開始)

    const newValues = []; // 儲存準備批次寫回的數據

    // 1. 主處理迴圈
    for (let i = startRowIndex; i < totalRows; i++) {
        const row = values[i];
        const sid = row[cfg.COL.sid];
        actualRowIndex = i;

        // B-6.3: 時間檢查 (中途接力檢查點 - GAS 時限防禦)
        if (Date.now() - startTime > cfg.TIME_LIMIT_MS) {
            // 觸發接力機制 (將進度儲存並設置延遲觸發器)
            writeLog('DISPATCHER', 'TIME_LIMIT', sid, 'RELOAD', `Time limit hit. Saving progress at index ${i}.`);
            prop.setProperty(startIndexKey, String(i));
            _setDelayedTrigger('runDailyMaster', cfg.RETRY_EXTERNAL_DELAY_MINS); // 使用外部重試的延遲時間
            break; // 退出 FOR 迴圈
        }

        // B-6.4: 跳過已處理的日期 (冪等性檢查)
        if (String(row[cfg.COL.last_date_processed]) === today) {
            newValues.push(row);
            continue; 
        }
        let oldRow = []
        // B-6.5: 核心計算區塊
        try {
            // 複製當前行數據，確保原始數據不會在計算中被意外修改 (Dirty Tracking 基準)
            oldRow = [...row]; 
            const dailyData = dailyRawData_All[sid];
            const todayDataStr = dailyRawData_All[sid];
            
            if (!dailyData) {
                // 數據中找不到當前股票，跳過並記錄
                newValues.push(row);
                // writeLog('DISPATCHER', 'DATA_MISSING', sid, 'SKIP', 'Daily data not found in Clean Data file.');
                continue;
            }
            
            // 1. 滾動歷史數據與 Hash 計算
            // C-1: 處理歷史窗口滾動
            // Parse today's data (Close, High, Low, etc.)
            const todayDataArr = todayDataStr.split(',');
            const todayClose = parseFloat(todayDataArr[1]); // Assuming index 1 is Close
            const todayHigh = parseFloat(todayDataArr[2]);
            const todayLow = parseFloat(todayDataArr[3]);

            const oldHistoryJson = oldRow[cfg.COL.closeHistory_60];
            let oldHistoryArr = JSON.parse(oldHistoryJson);
            const oldestClose = oldHistoryArr[0]; // SMA 增量所需
            const closeHistoryStr =  _rollHistoryWindow(oldHistoryArr, todayClose, 60); // 更新 60 天收盤價歷史, 字串格式
            //for sma
            oldHistoryArr = JSON.parse(row[cfg.COL.closeHistory_60]);            
            // [New: 數據指紋 HASH 計算]
            const historyBytes = Utilities.newBlob(closeHistoryStr).getBytes();
            const hashBytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, historyBytes);
            const last_data_hash = hashBytes.map(byte => (byte & 0xFF).toString(16).padStart(2, '0')).join('');
            
            // 寫回計算結果
            oldRow[cfg.COL.last_data_hash] = last_data_hash; 
            oldRow[cfg.COL.closeHistory_60] = closeHistoryStr;
            
            // 2. 更新每日增量指標 (Daily Increments)

            // _updateIndicatorsIncrements(oldRow, oldestClose, todayClose, {high: todayHigh, low: todayLow, close: todayClose}, cfg.COL);     
            _updateIndicatorsIncrements(oldRow, oldHistoryArr, todayClose, {high: todayHigh, low: todayLow, close: todayClose}, cfg.COL);     
            
            // 3. 更新每月指標 (Monthly Indicators)
            const PriceSeries_60_Months_STR = row[cfg.COL.M_agg_json];
            const PriceSeries_60_Months = JSON.parse(PriceSeries_60_Months_STR)
            const I_Prev = {
                'K_Prev': row[cfg.COL.M_K],
                'D_Prev': row[cfg.COL.M_D],
                'EMA12_Prev' :  row[cfg.COL.M_EMA12],
                'EMA26_Prev': row[cfg.COL.M_EMA26],
                'DEM_Prev': row[cfg.COL.M_DEM],
                'Date_Prev': row[cfg.COL.M_current_month]
            };
            CalculateMonthlyIndicators(oldRow, PriceSeries_60_Months, I_Prev, todayDataStr, cfg.COL);
            // const M_Pointers = CalculateMonthlyIndicators(oldRow,PriceSeries_60_Months, I_Prev, todayDataStr, cfg.COL)
            
            let decisionCalcSuccess = true;
            let decisionErrorMessage = '';

            try {
                // ----------------------------------------------------
                // 🚀 5. 決策計算與寫入 - 獨立防護區塊 🚀
                // ----------------------------------------------------
                const { todayMetrics, historyDecisions } = prepareDecisionInputs(row, oldRow, cfg);
                const todayDecisions = ProcessSingleStockDecisions(todayMetrics, historyDecisions);
                
                // **只有在計算成功後，才執行寫回操作**
                applyDecisionOutputs(oldRow, todayDecisions, cfg); 
                // ----------------------------------------------------

            } catch (decisionError) {
                // 捕捉決策計算或寫入錯誤
                decisionCalcSuccess = false;
                decisionErrorMessage = decisionError.message;
                
                // 1. Log 錯誤
                writeLog('DISPATCHER', 'DECISION_FAIL', sid, 'SKIP_WRITE', `Decision calc failed: ${decisionErrorMessage}. Reverting to yesterday's decision data.`);
                
                // 2. 設置重算旗標和錯誤訊息 (在步驟 6 中更新到 oldRow)
                oldRow[cfg.COL.need_recalc_flag] = true;
                oldRow[cfg.COL.last_error_msg] = decisionErrorMessage;

                // 3. **不需要執行回滾/拷貝：** 由於 oldRow 的決策欄位是在 try 塊結束時才被 applyDecisionOutputs 覆蓋，
                // 如果在這裡失敗，決策欄位仍保持 row 的昨日值，成功實現您的需求。
            }

            // 6. 欄位清理與更新
            if (decisionCalcSuccess) {
                // 決策計算成功時，清除重算標記
                oldRow[cfg.COL.need_recalc_flag] = false; 
                oldRow[cfg.COL.last_error_msg] = '';
            }



            // 5. 更新處理日期與 Meta 資訊
            oldRow[cfg.COL.last_date_processed] = today;
            oldRow[cfg.COL.meta_json] = JSON.stringify({  "generated_at": Utilities.formatDate(new Date(), Session.getScriptTimeZone(),'yyyy-MM-dd')});
            
            // 6. 欄位追蹤與驗證 (Dirty Tracking)
            const { changedFields, changes, unchangedFields } = trackUpdates(oldRow, row, cfg.COL);
            performValidationAndLog(sid, changedFields, changes, unchangedFields, today, cfg.COL);

            // 累積新行數據
            newValues.push(oldRow);
            
          } catch (e) {
            // B-6.6: 錯誤捕捉與重算隊列 (單筆計算失敗防禦)
            
            // 1. 設置錯誤標記到當前行 (oldRow)
            oldRow[cfg.COL.last_error_msg] = `Incremental calc failed on ${today}: ${e.message}`; 
            oldRow[cfg.COL.need_recalc_flag] = true; // 設置需要重算的旗標
            
            // 2. 寫入 Log Sheet
            writeLog('DISPATCHER', 'CALC_FAIL', sid, 'ERROR', e.message);
            
            // 3. 通知外部系統 (寫入重算隊列 Sheet)
            _addToRecalcQueue(sid, `Incremental calc failed on ${today}: ${e.message}`);
            
            // 4. 寫回 (帶有標記的) 舊數據，等待 Python 修復
            newValues.push(oldRow);        
          }
        } // End of FOR loop (i)

    // 4. 批次寫回與進度儲存 (Atomic Write)
    if (newValues.length > 0) {
        const targetRange = sheet.getRange(startRowIndex + 1, 1, newValues.length, newValues[0].length);
        targetRange.setValues(newValues);

        // 如果迴圈正常跑完 (i === totalRows)，則清除進度標記
        if (actualRowIndex + 1 === totalRows) {
            
            prop.deleteProperty(startIndexKey);
            // ***** 修正 1.3: 設定今日完成旗標 (Fetch 成功路徑) *****
            const completedFlagKey = `DAILY_PROCESS_COMPLETED_${today}`;
            PropertiesService.getScriptProperties().setProperty(completedFlagKey, 'TRUE');            
            writeLog('DISPATCHER', 'COMPLETE', today, 'SUCCESS', 'All stocks processed successfully.');

        }
    }
}
