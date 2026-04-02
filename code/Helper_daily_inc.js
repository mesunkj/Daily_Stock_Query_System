// HELPER_FUNCTIONS.js
/**
 * 選擇性清除與初始化函式：
 * 1. 清除所有與流程控制相關的 Properties (LAST_SYMBOL_INDEX, MASTER_ATTEMPT_COUNT)。
 * 2. 僅清除針對 'runDailyMaster' 函式設定的時間驅動觸發器。
 * * @param {string} functionToClearName - 要清除觸發器的目標函式名稱 (例如: 'runDailyMaster')。
 */
function selectiveCleanupAndInitialize(functionToClearName = 'runDailyMaster') {
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd');
  writeLog('SELECTIVE_INIT', 'START', today, 'INFO', `Initiating selective cleanup for: ${functionToClearName}`);

  // --- 階段 1: 清除 Properties 變數 ---
  const prop = PropertiesService.getScriptProperties();
  // 3. 可能的當日數據成功標記 (如果有的話)
  const dailySuccessKey = 'DAILY_PROCESS_COMPLETED_' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd');  
  const keysToClear = ['LAST_SYMBOL_INDEX', 'MASTER_ATTEMPT_COUNT', dailySuccessKey];
  
  keysToClear.forEach(key => {
    if (prop.getProperty(key) !== null) {
      prop.deleteProperty(key);
      writeLog('SELECTIVE_INIT', 'CLEAR_PROP', key, 'OK', `${key} cleared.`);
    }
  });



  // --- 階段 2: 僅清除目標函式的時間驅動觸發器 ---
  
  let clearedCount = 0;
  const triggers = ScriptApp.getProjectTriggers();
  
  if (triggers.length > 0) {
    writeLog('SELECTIVE_INIT', 'TRIGGER_SCAN', '', 'INFO', `Found ${triggers.length} triggers. Checking function: ${functionToClearName}`);
    
    triggers.forEach(trigger => {
      // 判斷條件：必須是時間驅動 (CLOCK) 且目標函式名稱相符
      if (
        trigger.getEventType() === ScriptApp.EventType.CLOCK &&
        trigger.getHandlerFunction() === functionToClearName
      ) {
        ScriptApp.deleteTrigger(trigger);
        clearedCount++;
      }
    });


    writeLog('SELECTIVE_INIT', 'TRIGGER_CLEAN', '', 'SUCCESS', `Successfully cleared ${clearedCount} triggers for ${functionToClearName}.`);
  } else {
    writeLog('SELECTIVE_INIT', 'TRIGGER_CLEAN', '', 'INFO', 'No triggers found to clear.');
  }

  // 建立每日在下午 3:00 PM 到 4:00 PM 之間運行的觸發條件
    ScriptApp.newTrigger('runDailyMaster')
        .timeBased()
        .everyDays(1) // 每日運行
        .atHour(15)   // 在 15 點（下午 3 點）開始
        .nearMinute(20) // 在整點附近
        .create();
      

  writeLog('SELECTIVE_INIT', 'COMPLETE', today, 'OK', 'Selective cleanup complete. Other schedules should remain intact.');
}
/**
 * 檢查 Dispatcher 的進度狀態。
 * * @returns {object} status - 包含狀態和進度資訊的物件。
 * @returns {boolean} status.isComplete - 如果 LAST_SYMBOL_INDEX 不存在則為 true。
 * @returns {number} status.lastIndex - 如果進度存在，則為上次儲存的索引 (Number)。
 * @returns {string} status.statusMessage - 描述當前狀態的訊息。
 */
function getDispatchProgressStatus( ) {
  const prop = PropertiesService.getScriptProperties();
  const startIndexKey = 'LAST_SYMBOL_INDEX';
  const lastIndexStr = prop.getProperty(startIndexKey);
  
  if (lastIndexStr === null) {
    return {
      isComplete: true,
      lastIndex: 0,
      statusMessage: '全部股票已處理完成 (進度標記已清除)。'
    };
  } else {
    const lastIndex = Number(lastIndexStr);
    return {
      isComplete: false,
      lastIndex: lastIndex,
      statusMessage: `[增量運算正在接力中，目前進度停在索引 ${lastIndex}。`
    };
  }
}




/**
 * 輔助工具庫：包含日誌、觸發器、檔案處理、指標計算以及 Dirty Tracking 相關的函式。
 * [重要]：所有可執行程式碼邏輯（包括變數名稱、計算公式和流程）均未更動。
 */

// ----------------------------------------------------
// A. 資料處理與檔案 I/O
// ----------------------------------------------------

/**
 * 載入指定檔案名稱的 JSON 資料。
 * 這是主要的資料載入入口點，用於獲取 Clean Data 檔案。
 * * @param {string} dateStr 用於產生檔案名稱的日期字串 (e.g., YYYYMMDD)。
 * @param {string} [folderName_] 檔案所在的 Drive 資料夾名稱。
 * @returns {object|null} 解析後的 JSON 物件 (Key: SID, Value: 日數據)，如果檔案不存在、內容為空或解析失敗則返回 null。
 */
function load_daily_json( dateStr, folderName_  ){
    const cfg = CONFIG();
    const folderName =  folderName_ || cfg.HISTORY_FOLDER_NAME;
    const filename =  dateStr + '_clean.json';
    let fileContent = null;
    let file = null;

    try {
        // 1. 尋找檔案 (使用 checkFile_exist 執行 Drive 搜尋)
        file = checkFile_exist(filename, folderName);

        if (!file) {
            // 檔案不存在：寫入 Log 並返回 null (不視為嚴重錯誤，流程將轉為 Fetch API)
            writeLog('DAILY_LOAD', 'file_check', filename, 'NOT_FOUND', `File not found in folder: ${folderName}`, '');
            return null;
        }


        // 2. 讀取並解析檔案內容
        // 2.1 讀取內容並使用 .trim() 移除可能導致解析失敗的空白/BOM
        fileContent = file.getBlob().getDataAsString().trim();
        
        // 2.2 檢查內容是否為空 
        if (fileContent.length === 0) {
            const errReason = 'File content is empty or only whitespace.';
            writeLog('DAILY_LOAD', 'load_fail', filename, 'EMPTY_CONTENT', errReason, file.getUrl());
            return null; 
        }

        // 2.3 嘗試解析 JSON。如果失敗，將由 catch 區塊處理
        const data = JSON.parse(fileContent);

        // 3. 成功載入 Log
        writeLog('DAILY_LOAD', 'load_success', filename, 'OK', 'JSON data loaded and parsed successfully', file.getUrl());  

        return data;

    } catch (err) {
        // 4. 錯誤處理 (檔案讀取或 JSON 解析失敗)
        const errMsg = err.message || err.toString(); 
        
        // 寫入 Log Sheet
        writeLog('DAILY_LOAD', 'load_error', filename, 'ERROR', `Error during file processing or JSON parsing: ${errMsg}`, file ? file.getUrl() : '');

        // 發送通知 Email
        _notifyByEmail(`[Error] 日 ${dateStr} 資料載入失敗`, `處理檔案 ${filename} 時發生錯誤: ${errMsg}`);
        // _notifyByLine(`❗ 日資料載入發生錯誤：${filename} - ${errMsg}`);
        
        return null;
    }
}

/**
 * 檢查指定資料夾中檔案是否存在，並返回 File 物件。
 * 使用 getFilesByName() 優化檔案尋找效能。
 * * @param {string} filename 要尋找的檔案名稱。
 * @param {string} folderName 檔案所在的資料夾名稱。
 * @returns {GoogleAppsScript.Drive.File|null} 找到的 File 物件，否則為 null。
 * @throws {Error} 如果資料夾本身不存在或無法訪問。
 */
function checkFile_exist(filename, folderName){
    const cfg = CONFIG_daily_increment()
    const store_fd = folderName || cfg.HISTORY_FOLDER_NAME; 

    try {
        // 1. 檢查資料夾是否存在 (假設 getHistoryFolder() 返回 Folder 物件)
        const folder = getHistoryFolder(); 
        
        if (!folder) {
            // 資料夾不存在的致命錯誤，拋出給上層 load_daily_json 處理通知
            throw new Error('Storage folder not found: ' + store_fd);
        }

        // 2. 使用原生的 getFilesByName() 進行高效篩選
        const fileIterator = folder.getFilesByName(filename);
        
        // 3. 檢查迭代器中是否有結果，並返回找到的第一個檔案
        if (fileIterator.hasNext()) {
            return fileIterator.next();
        }
        
        // 檔案不存在則返回 null
        return null; 

    } catch (err) {
        // 檔案檢查或資料夾獲取失敗 (Drive 權限/名稱錯誤等)
        writeLog('DAILY_LOAD', 'folder_access_fail', store_fd, 'FATAL', err.toString(), '');
        // 再次拋出錯誤，讓 load_daily_json 統一處理通知
        throw new Error(`Critical folder access error for ${store_fd}: ${err.toString()}`);
    }
}


// ----------------------------------------------------
// B. 日誌、警報與流程控制工具
// ----------------------------------------------------

// B-1: Log 寫入函式
/**
 * 寫入系統日誌到 Log Sheet。
 * @param {string} type 來源類型 (e.g., 'MASTER', 'RECALC')
 * @param {string} action 動作類型 (e.g., 'LOCK_FAIL', 'QUEUE_ADD')
 * @param {string} target 作用目標 (e.g., SID 或日期)
 * @param {string} status 狀態級別 (e.g., 'OK', 'ERROR', 'FATAL')
 * @param {string} message 簡短訊息
 * @param {any} data 額外的詳細資訊
 */
function writeLog(type, action, target, status, message, data) {
  const cfg = CONFIG_daily_increment();
  try {
    const bookID = cfg.STOCKBOOK_ID || cfg.TESBOOK_ID
    const ss = SpreadsheetApp.openById(bookID);
    const sh = ss.getSheetByName(cfg.LOG_SHEET) || ss.insertSheet(cfg.LOG_SHEET);
    sh.appendRow([new Date(), type, action, target || '', status || '', message || '', data ? String(data) : '']);
  } catch (e) {
    // 備用：如果 Log 寫入失敗，發送 Email
    try { MailApp.sendEmail(cfg.ALERT_EMAIL, 'Log write failed', 'Fatal error: ' + e.toString()); } catch (ee) { Logger.log('Cannot notify: ' + ee); }
  }
}

// B-3: Email 發送函式
/**
 * 發送警報 Email 到配置的 Email 地址。
 * @param {string} subject 郵件主旨
 * @param {string} body 郵件內容
 */
function _sendAlertEmail(subject, body) {
  try {
    MailApp.sendEmail(CONFIG_daily_increment().ALERT_EMAIL, subject, body);
    writeLog('ALERT', 'EMAIL_SENT', 'SYSTEM', 'OK', `Email sent: ${subject}`);
  } catch(e) {
    Logger.log('Error sending email: ' + e);
  }
}

// B-4: 設置延遲觸發器
/**
 * 設置延遲執行觸發器 (用於接力或外部重試)。
 * @param {string} functionName 需執行的函式名稱 (e.g., 'runDailyMaster')
 * @param {number} delayMins 延遲分鐘數
 */
function _setDelayedTrigger(functionName, delayMins) {
  const delayMs = delayMins * 60 * 1000;
  ScriptApp.newTrigger(functionName)
    .timeBased()
    .after(delayMs)
    .create();
  writeLog('RETRY', 'EXTERNAL_DELAY', functionName, 'PENDING', `Scheduled next run in ${delayMins} mins.`);
}
// 輔助函數：刪除所有執行特定函數的觸發器
function cleanUpTriggers(functionName) {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    // 檢查觸發器是否是執行我們目標函數的
    if (triggers[i].getHandlerFunction() === functionName) {
      ScriptApp.deleteTrigger(triggers[i]);
      Logger.log('已刪除舊觸發器: ' + functionName);
    }
  }
}



// B-2: 寫入重算隊列並檢查閾值
/**
 * 將失敗的 SID 加入重算隊列 (RECALC_QUEUE_SHEET)，並檢查是否達到警報閾值。
 * @param {string} sid 股票代碼
 * @param {string} message 錯誤訊息
 */
function _addToRecalcQueue(sid, message) {
  const cfg = CONFIG_daily_increment();
  try {
    const ss = SpreadsheetApp.openById(cfg.STOCKBOOK_ID);
    const sh = ss.getSheetByName(cfg.RECALC_QUEUE_SHEET) || ss.insertSheet(cfg.RECALC_QUEUE_SHEET);
    sh.appendRow([new Date(), sid, message, "PENDING"]);
    
    // 檢查閾值 (檢查隊列總行數)
    const currentQueueSize = sh.getLastRow();
    if (currentQueueSize > cfg.RECALC_QUEUE_THRESHOLD) {
      _sendAlertEmail(
        `[CRITICAL ALERT] Python Recalc Threshold Reached (${currentQueueSize}/${cfg.RECALC_QUEUE_THRESHOLD})`,
        `The recalc_queue has exceeded the threshold. Please manually run the Python heavy-lift job to fix corrupted cache rows.`
      );
    }
    writeLog('RECALC', 'QUEUE_ADD', sid, 'OK', message);
  } catch (e) {
    writeLog('RECALC', 'QUEUE_ADD', sid, 'ERROR', 'Failed to add to recalc queue: ' + e.toString());
  }
}

// B-5: Email 通知 (用於 load_daily_json 內部)
/**
 * 透過 Email 發送通知 (內部輔助函式，避免重複 Email 邏輯)。
 * @param {string} subject 郵件主旨。
 * @param {string} body 郵件內容。
 */
function _notifyByEmail(subject, body) {
    // 假設這是一個獨立的函式，用於在 load_daily_json 失敗時觸發，
    // 以避免 load_daily_json 的 catch 區塊過度複雜。
    _sendAlertEmail(subject, body);
}


// ----------------------------------------------------
// C. 核心指標計算與數據結構輔助
// ----------------------------------------------------

// C-1: 歷史窗口滾動 (收盤價)
/**
 * 滾動並更新歷史數據窗口 (60 筆收盤價)。
 * * @param {Array<number>} closeArr - 當前收盤價歷史陣列 (in-place 修改)
 * @param {number} todayClose - 今日收盤價
 * @param {number} windowSize - 窗口大小 (e.g., 60)
 * @returns {string} - 更新後的 JSON 字串
 */
function _rollHistoryWindow(closeArr, todayClose, windowSize) {
  // 邏輯：檢查陣列長度，如果 >= windowSize 則 shift() 移除最舊，然後 push(todayClose) 加入最新
  if (closeArr.length >= windowSize) {
    closeArr.shift(); 
  }
  closeArr.push(todayClose); 
  return JSON.stringify(closeArr); 
}

// C-2: 更新 KDJ 所需的 H9/L9 歷史
/** * 更新過去 9 天的每日最高價和最低價歷史數據 (RSV_hist_9)，並可計算 H9 和 L9。
 * 此函式也用於將計算出的 RSV 值存回 RSV 歷史列表。
 *
 * @param {Array<any>} row - 正在處理的數據行 (in-place 修改 RSV_hist_9 欄位)
 * @param {Object} todayData - 今天的 OHLC 數據 {H: high, L: low} 或 null
 * @param {Object} COL - 欄位索引映射
 * @param {number|null} [RSV=null] - 如果提供，則更新 RSV 歷史列表；如果為 null，則更新 H/L 歷史列表並計算 H9/L9。
 * @returns {Object|undefined} - 如果 RSV 為 null，返回 {H9: number, L9: number}；否則返回 undefined。
 */
function updateHighLowHistory(row, todayData, COL, RSV=null) {
    const histData_ =  row[COL.RSV_hist_9]
    const histData = JSON.parse(histData_);
    let newHighestHigh9;
    let newLowestLow9
    
    if(RSV == null){
      // 情況 1: 更新高低價歷史 (用於計算 KDJ 的 H9/L9)
      
      // 1. 滾動更新【每日】高低價數據
      histData.highs.shift();  // 移除第 9 天前的每日最高價
      histData.lows.shift();   // 移除第 9 天前的每日最低價
      
      histData.highs.push(todayData.high); // 加入今天的每日最高價
      histData.lows.push(todayData.low);  // 加入今天的每日最低價

      
      // 2. 計算新的 H9 (9日最高價) 和 L9 (9日最低價)
      newHighestHigh9 = Math.max(...histData.highs);
      newLowestLow9 = Math.min(...histData.lows); 
    }else{
      // 情況 2: 更新 RSV 歷史 (用於 KDJ 平滑)
      histData.rsvs.shift();  // 移除第 9 天前的每日 rsv
      histData.rsvs.push(RSV); // 加入今天的 RSV
    }

    // 3. 更新 RSV_hist_9 欄位 (in-place)
    row[COL.RSV_hist_9] = JSON.stringify( histData )


    
    // 4. 返回結果 (如果計算了 H9/L9)
    if(! RSV)
    return {
        H9: newHighestHigh9,
        L9: newLowestLow9
    };
}


// C-3: 從月數據列表提取收盤價
/**
 * 從每月資料物件的列表中提取收盤價 (close)，並按照順序儲存為一個陣列。
 * * @param {Array<Object>} monthlyData 包含每月股票資料物件的陣列。
 * @returns {Array<number>} 一個包含所有收盤價 (float) 的陣列。
 */
function extractClosingPrices(monthlyData) {
  // 使用 Array.prototype.map() 提取 close 價格
  const closingPrices = monthlyData.map(function(dataObject) {
    if (dataObject && typeof dataObject.close === 'number') {
      return dataObject.close;
    } 
    return undefined; // 資料缺失
  }).filter(function(price) {
    // 過濾掉因為資料缺失而產生的 undefined 值
    return typeof price !== 'undefined';
  });

  return closingPrices;
}

// C-4: 計算簡單移動平均線 (SMA)
/**
 * [輔助函數] 計算簡單移動平均線 (SMA)。
 *
 * @param {Array<Object>} priceSeries 包含 close 價格的數據序列 (至少包含 {close: number} 欄位)。
 * @param {number} period SMA 的週期 (例如: 5, 20, 60)。
 * @returns {number} 計算出的 SMA 值，如果數據不足則為 NaN。
 */
function getSMA(priceSeries, period) {
    const N = priceSeries.length;
    // 檢查是否有足夠的數據
    if (N < period) {
        return NaN; // Not a Number，表示數據不足
    }
    
    // 取得最後 period 個收盤價
    // 注意：priceSeries 必須是包含 {close: number} 的陣列，而非單純的數字陣列
    const pricesForAverage = priceSeries.slice(N - period);
    
    const sum = pricesForAverage.reduce((accumulator, item) => accumulator + item.close, 0);
    
    return sum / period;
}


// C-5: 月度指標計算主函數 (聚合與指標遞歸)
/**
 * [指標計算主函數] 計算並更新最新一期 (當月) 的月線 OHLCV 聚合數據和所有月線指標。
 *
 * @param {Array<any>} row - 正在處理的數據行 (in-place 修改月線指標和 M_agg_json)
 * @param {Array<Object>} PriceSeries_60_Months - 月線 OHLCV 歷史 (in-place 修改，需維持 60 筆)。
 * @param {Object} I_Prev - 上一期 (前一日) 的月線遞歸指標值 (K_Prev, D_Prev, EMA26_Prev, DEM_Prev, Date_Prev)。
 * @param {string} CurrentDailyDataString - 傳入的最新日數據字串，格式為: "日期時間, 收盤價, 最高價, 最低價, 開盤價, 成交量"。
 * @param {Object} COL - 欄位索引映射。
 * @returns {Object} 最新一期計算出的所有指標數值和流程狀態。
 * @throws {Error} 如果數據月份出現倒退 (M_New < M_Last)。
 */
function CalculateMonthlyIndicators(row,PriceSeries_60_Months, I_Prev, CurrentDailyDataString,COL) {
    
    // --------------------------------------------------------
    // 【I. 數據解析與準備】
    // --------------------------------------------------------
    
    // fields 順序: Date, Close, High, Low, Open, Volume
    const fields = ["Date", "Close", "High", "Low", "Open", "Volume"];
    
    // 1. 提取並解析數據字串 (逗號分隔)
    const dataValues = CurrentDailyDataString.split(',').map(s => s.trim());

    // 2. 轉換為結構化物件
    const rawData = {};
    if (dataValues.length !== fields.length) {
        throw new Error(`Invalid CurrentDailyDataString format: Expected ${fields.length} fields, got ${dataValues.length}.`);
    }

    fields.forEach((field, index) => {
        if (field === "Date") {
            rawData[field] = dataValues[index]; 
        } else {
            // 轉換價格/成交量為數字
            rawData[field.toLowerCase()] = parseFloat(dataValues[index]);
        }
    });

    // 3. 提取月份 (YYYY-MM)
    const M_Date_Time = rawData.Date.split(' ')[0]; 
    const M_New = M_Date_Time.substring(0, 7);     
    
    // 構造一個用於新增的月度數據物件
    const NewMonthlyDataTemplate = {
        "month": M_New,
        "open": rawData.open,
        "high": rawData.high,
        "low": rawData.low,
        "close": rawData.close,
        "volume": rawData.volume,
        "count_days": 1 // 假設新增時天數為 1
    };

    // --------------------------------------------------------
    // 【II. 數據管理與 In-Place 修正/新增邏輯】
    // --------------------------------------------------------
    
    const N_Current = PriceSeries_60_Months.length;
    const lastIndex = N_Current - 1;
    const lastExistingData = PriceSeries_60_Months[lastIndex]; 
    
    const M_Last = lastExistingData.month; 
    
    let action = '';

    if (M_New === M_Last) {
        // 情況 A：月中修正 (聚合更新當月數據)
        
        const currentMonthData = PriceSeries_60_Months[lastIndex];
        
        currentMonthData.high = Math.max(currentMonthData.high, rawData.high); // 最高價
        currentMonthData.low = Math.min(currentMonthData.low, rawData.low);   // 最低價
        currentMonthData.volume += rawData.volume;                            // 成交量累加
        currentMonthData.close = rawData.close;                               // 收盤價覆蓋 (使用最新日價)
        currentMonthData.count_days = (currentMonthData.count_days || 0) + 1; // 天數累加
        
        action = 'UPDATE_LAST_RECORD';
        
    } else if (M_New > M_Last) { 
        // 情況 B：跨月 (換月) - 新增一筆
        
        // 1. 移除最舊的一筆，保持 60 筆限制
        if (N_Current >= 60) {
            PriceSeries_60_Months.shift(); 
        }
        
        // 2. 新增最新數據
        PriceSeries_60_Months.push(NewMonthlyDataTemplate);

        // 3. 更新當前月欄位
        row[COL.M_current_month] = M_New
        
        action = 'APPEND_NEW_RECORD';
        
    } else {
        // 情況 C：時間倒退錯誤
        throw new Error(`Error at [CalculateMonthlyIndicators], Unexpected data order: New month (${M_New}) is earlier than last month (${M_Last}). No array modification performed, but indicators will be recalculated based on existing data. `) ;       
       
    }
    
    // 更新月線歷史 JSON 字串
    row[COL.M_agg_json] = JSON.stringify (PriceSeries_60_Months) ;

    // 陣列更新完畢，重新計算 N 和 currentData
    const N = PriceSeries_60_Months.length;
    const currentData = PriceSeries_60_Months[N - 1]; 
    
    // --------------------------------------------------------
    // III. 指標計算 (基於更新後的 PriceSeries_60_Months)
    // --------------------------------------------------------
    
    // A. 初始化與最新價格數據取得
    const C_New = currentData.close;
    const H_New = currentData.high;
    const L_New = currentData.low;
    
    // B. 計算移動平均線 (SMA)
    const PriceSeries__60_Months_ = extractClosingPrices(PriceSeries_60_Months) // 提取收盤價陣列
    let M_M05 = row[COL.M_M05];
    let M_M20 = row[COL.M_M20];
    let M_M60 = row[COL.M_M60];

    if (N >= 5) {
    M_M05 = getSMA(PriceSeries_60_Months, 5);
    }

    if (N >= 20) {
    M_M20 = getSMA(PriceSeries_60_Months, 20);
    }

    if (N >= 60) {
    M_M60 = getSMA(PriceSeries_60_Months, 60);
    }


    // 更新 SMA 欄位
    row[COL.M_M05] = M_M05;
    row[COL.M_M20] = M_M20;
    row[COL.M_M60] = M_M60;
    
    // C. 計算隨機指標 KDJ
    // 必須至少 9 筆資料（9 個月份）才能計算 M-RSV、M-K、M-D、M-J
    let M_RSV = '';
    if (N < 9) {
        row[COL.M_RSV] = '';
        row[COL.M_K]   = '';   // 或 null，看你的需求
        row[COL.M_D]   = '';   // 或 null
        row[COL.M_J]   = '';
    } else {

        // 使用最近 9 個月的數據計算 M-RSV (H9M, L9M)
        const seriesForRSV = PriceSeries_60_Months.slice(N - 9);

        let High_9M = 0;
        let Low_9M = Infinity;

        for (const item of seriesForRSV) {
            High_9M = Math.max(High_9M, item.high);
            Low_9M = Math.min(Low_9M, item.low);
        }

        let M_RSV;
        if (High_9M - Low_9M === 0) {
            M_RSV = 50; // 分母為 0，設定中性值 50
        } else {
            M_RSV = ((C_New - Low_9M) / (High_9M - Low_9M)) * 100;
        }
        row[COL.M_RSV] = M_RSV;

        // 遞歸計算 K 和 D (平滑)
        const Alpha_K = 0.5;
        const Alpha_D = 0.5;

        const M_K = (Alpha_K * M_RSV) + ((1 - Alpha_K) * I_Prev.K_Prev);
        const M_D = (Alpha_D * M_K) + ((1 - Alpha_D) * I_Prev.D_Prev);
        const M_J = (3 * M_K) - (2 * M_D);

        // 更新欄位
        row[COL.M_K] = M_K;
        row[COL.M_D] = M_D;
        row[COL.M_J] = M_J;
    }


    
    // D. 計算 MACD (EMA, DIF, DEM, OSC)
    const Alpha_12 = 2 / (12 + 1); // 12 期 EMA 平滑係數
    const Alpha_26 = 2 / (26 + 1); // 26 期 EMA 平滑係數
    const Alpha_9  = 2 / (9 + 1);  // DEM 平滑係數

    // ====== 檢查前值是否存在 ======
    const hasPrev =
        I_Prev &&
        I_Prev.EMA12_Prev != null &&
        I_Prev.EMA26_Prev != null &&
        I_Prev.DEM_Prev    != null;

    // ====== 初始化 ======
    // 如果沒有前值 → 用當前收盤價 C_New 當作 EMA 起始值（標準做法）
    const EMA12_Prev = hasPrev ? I_Prev.EMA12_Prev : C_New;
    const EMA26_Prev = hasPrev ? I_Prev.EMA26_Prev : C_New;
    const DEM_Prev   = hasPrev ? I_Prev.DEM_Prev   : 0;     // DEM 初始可設為 0 或 DIF

    // ====== 正式計算 ======
    const EMA12_New = (Alpha_12 * C_New) + ((1 - Alpha_12) * EMA12_Prev);
    const EMA26_New = (Alpha_26 * C_New) + ((1 - Alpha_26) * EMA26_Prev);

    const M_DIF = EMA12_New - EMA26_New;
    const M_DEM = (Alpha_9 * M_DIF) + ((1 - Alpha_9) * DEM_Prev);
    const M_OSC = M_DIF - M_DEM;

    // ====== 更新欄位 ======
    row[COL.M_DIF]   = M_DIF;
    row[COL.M_DEM]   = M_DEM;
    row[COL.M_OSC]   = M_OSC;
    row[COL.M_EMA12] = EMA12_New;
    row[COL.M_EMA26] = EMA26_New;

    
	
    // --------------------------------------------------------
    // IV. 返回結果 (聚合所有計算出的指標)
    // --------------------------------------------------------
    
    // return {
    //     "M_M05": M_M05,
    //     "M_M20": M_M20,
    //     "M_M60": M_M60,
    //     "M_RSV": M_RSV,
    //     "M_K": M_K,
    //     "M_D": M_D,
    //     "M_J": M_J,
    //     "M_DIF": M_DIF,
    //     "M_DEM": M_DEM,
    //     "M_OSC": M_OSC,
    //     "M_EMA12": EMA12_New,
    //     "M_EMA26": EMA26_New,
    //     "Action": action, 
    //     "Date": M_New
    // };
}


// C-6: 日增量指標更新 (SMA, MACD, KDJ)
/**
 * 增量更新每日技術指標 (SMA, MACD, KDJ)。
 * * [重要提示]：此函式依賴於 (1) 遞歸前的舊指標值，和 (2) 正確傳入的歷史數據陣列和今日收盤價。
 *
 * @param {Array<number|string>} row - 包含當前所有指標數據的行 (in-place 修改)
 * @param {Array<number>} oldHistoryArr - 滾動前 60 天收盤價的歷史陣列 (用於計算 oldestClose)
 * @param {number} todayClose - 今天的收盤價
 * @param {Object} todayData - 今天的 OHLC 數據 {H: high, L: low} (用於 KDJ H/L 更新)
 * @param {Object} COL - 欄位索引映射
 */
function _updateIndicatorsIncrements(row, oldHistoryArr, todayClose, todayData, COL) {

    // --- 1. 簡單移動平均線 (SMA) 增量更新 ---
    let oldestClose;
    const N = oldHistoryArr.length // 歷史收盤價陣列長度 (60或更少)
    
    // SMA5 增量更新
    {
        const period = 5; 
        const oldSum5 = row[COL.sum5];
        // 取得移出窗口的舊收盤價 (如果數據充足，否則為 0)
        oldestClose = (N>=period)? oldHistoryArr[N-period] : 0

        const newSum5 = oldSum5 - oldestClose + todayClose;
        row[COL.sum5] = newSum5;
        // row[COL.SMA5] = newSum5 / period;
        row[COL.SMA5] = (N + 1 >= period) ? (newSum5 / period) : '';
    }    
    
    // SMA20 增量更新
    {
        const period = 20; 
        const oldSum20 = row[COL.sum20];
        oldestClose = (N>=period)? oldHistoryArr[N-period] : 0

        const newSum20 = oldSum20 - oldestClose + todayClose;
        row[COL.sum20] = newSum20;
        // row[COL.SMA20] = newSum20 / period;
        row[COL.SMA20] = (N + 1 >= period) ? (newSum20 / period) : '';
    }

    // SMA60 增量更新
    {
        const period = 60; 
        const oldSum60 = row[COL.sum60];
        oldestClose = (N>=period)? oldHistoryArr[N-period] : 0

        const newSum60 = oldSum60 - oldestClose + todayClose;
        row[COL.sum60] = newSum60;
        // row[COL.SMA60] = newSum60 / period;
        row[COL.SMA60] = (N + 1 >= period) ? (newSum60 / period) : '';
        
    }


    // --- 2. MACD (EMA, DIF, DEM, OSC) 增量更新 ---
    // EMA 的增量遞歸公式: New EMA = (Today's Close * α) + (Previous EMA * (1 - α))
    {
        const alpha12 = 2 / (12 + 1); // 12日 EMA 的平滑係數
        const alpha26 = 2 / (26 + 1); // 26日 EMA 的平滑係數

        const prevEMA12 = row[COL.EMA12];
        const prevEMA26 = row[COL.EMA26];

        // 更新 EMA12
        const newEMA12 = (todayClose * alpha12) + (prevEMA12 * (1 - alpha12));
        row[COL.EMA12] = newEMA12;

        // 更新 EMA26
        const newEMA26 = (todayClose * alpha26) + (prevEMA26 * (1 - alpha26));
        row[COL.EMA26] = newEMA26;

        // 更新 DIF (快線)
        const newDIF = newEMA12 - newEMA26;
        row[COL.DIF] = newDIF;
        
        // 更新 DEM (慢線/MACD Line)
        const alphaDEM = 2 / (9 + 1); // DEM (9日) 的平滑係數
        const prevDEM = row[COL.DEM];
        
        const newDEM = (newDIF * alphaDEM) + (prevDEM * (1 - alphaDEM));
        row[COL.DEM] = newDEM;
        
        // 更新 OSC (柱狀圖)
        row[COL.OSC] = newDIF - newDEM;
    }

    // --- 3. KDJ 增量更新 (依賴 H9/L9 歷史更新) ---
    
    // 3.1 滾動更新 H9/L9 歷史並取得當前的 H9 和 L9
    const newHighLow9 = updateHighLowHistory(row , todayData,COL, null)

    // 3.2 計算當日 RSV
    {
        // H9: 9日內最高價, L9: 9日內最低價
        const highestHigh9 = newHighLow9["H9"]; 
        const lowestLow9 =  newHighLow9["L9"];  

        const HL_Range = highestHigh9 - lowestLow9;
        
        let RSV;
        RSV = (HL_Range === 0) 
              ? 50 // 分母為 0，設定中性值 50
              : RSV = ((todayClose - lowestLow9) / HL_Range) * 100;
        
        // 3.3 儲存 RSV 到歷史列表
        updateHighLowHistory(row, null, COL, RSV) 

        // 3.4 遞歸平滑 K 和 D (標準 3 日平滑法: α=1/3, 1-α=2/3)
        const alpha = 1 / 3; // K/D 平滑的 α 係數 (使用 1/3)
        const beta = 2 / 3;  // 1 - alpha

        const prevK = row[COL.K_prev];
        const prevD = row[COL.D_prev];

        // 更新 K
        const newK = (prevK * beta) + (RSV * alpha);
        row[COL.K_prev] = newK;

        // 更新 D
        const newD = (prevD * beta) + (newK * alpha);
        row[COL.D_prev] = newD;

        // 更新 J
        row[COL.J_prev] = (3 * newK) - (2 * newD);
        
    }
}


// ----------------------------------------------------
// D. Dirty Tracking 與驗證
// ----------------------------------------------------

/**
 * 追蹤並記錄在增量計算中哪些欄位被修改 (Dirty Tracking)。
 * * @param {Array<any>} row - 增量計算後的新行數據 (已被修改)
 * @param {Array<any>} oldRow - 增量計算前的舊行數據 (未修改副本)
 * @param {Object} COL - 欄位索引映射
 * @returns {Object} - 包含變動報告的物件 { changedFields: Array<string>, unchangedFields: Array<string> }
 */
function trackUpdates(row, oldRow, COL) {
    const changes = {};
    const changedFields = [];
    const unchangedFields = [];
    
    // 建立一個反向的 COL 映射 (索引 -> 欄位名稱)
    const reverseCOL = Object.keys(COL).reduce((acc, key) => {
        acc[COL[key]] = key;
        return acc;
    }, {});

    // 比較每一列的數據
    for (let i = 0; i < row.length; i++) {
        // 忽略不存在於 COL 映射中的索引
        if (!reverseCOL[i]) continue; 

        const fieldName = reverseCOL[i];
        const oldValue = oldRow[i];
        const newValue = row[i];

        // 比較值是否改變 (針對數字允許浮點數誤差，針對其他類型進行字串比較)
        const isNumeric = typeof oldValue === 'number' && typeof newValue === 'number';
        let valueChanged = true;
        
        if (isNumeric) {
            // 允許微小的浮點數誤差 (1e-6)
            if (Math.abs(oldValue - newValue) < 1e-6) {
                valueChanged = false;
            }
        } else if (String(oldValue) === String(newValue)) {
             // 將所有非數字類型轉換為字串後比較 (處理 JSON 字串)
             valueChanged = false;
        }

        if (valueChanged) {
            changedFields.push(fieldName);
            changes[fieldName] = {
                old: oldValue,
                new: newValue
            };
        } else {
            unchangedFields.push(fieldName);
        }
    }
    
    return { changedFields, changes, unchangedFields };
}


/**
 * 執行欄位更新驗證，並根據結果寫入 Log Sheet (只記錄非 OK 狀態)。
 *
 * @param {string} sid 股票代碼
 * @param {Array<string>} changedFields 實際被修改的欄位名稱列表
 * @param {Object} changes 包含新舊值的變動物件
 * @param {Array<string>} unchangedFields 實際未被修改的欄位名稱列表
 * @param {string} today 今日日期 (YYYYMMDD)
 * @param {Object} COL 欄位索引配置
 */
function performValidationAndLog(sid, changedFields, changes, unchangedFields, today, COL) {
    // 預期每日必須更新的關鍵欄位列表
    const cfg = CONFIG_daily_increment()
    const criticalFields = [
        'last_date_processed',  
        'last_data_hash',       
        'closeHistory_60',      
        'sum5', 'sum20', 'sum60', 'SMA5', 'SMA20', 'SMA60', 
        'EMA12', 'EMA26', 'DEM', 'DIF', 'OSC',              
        'RSV_hist_9', 'K_prev', 'D_prev', 'J_prev',         
        'M_agg_json',                                       
        'M_current_month',                                  
        'M_M05', 'M_M20', 'M_M60',                          
        'M_RSV', 'M_K', 'M_D', 'M_J',                       
        'M_DIF', 'M_DEM', 'M_OSC', 'M_EMA12', 'M_EMA26'     
    ];
    
    let validationStatus = 'OK';
    let validationMessage = 'All critical fields updated.';
    
    // 1. 檢查流程控制關鍵欄位 (CRITICAL 錯誤: 日期未更新)
    if (!changedFields.includes('last_date_processed')) {
        validationStatus = 'CRITICAL_DATE_MISSED';
        validationMessage = 'CRITICAL: last_date_processed was NOT updated.';
    }
    
    // 2. 檢查關鍵指標是否至少有一個變動 (WARN 錯誤: 檢查所有預期每日變動的欄位)
    // 排除 M_current_month，因為月中修正時此欄位不變動是正常的。
    const fieldsToCheck = criticalFields.filter(f => f !== 'M_current_month');
    
    const missingUpdates = fieldsToCheck.filter(f => !changedFields.includes(f));
    
    if (missingUpdates.length > 0 && validationStatus === 'OK' && cfg.WARN_MISSING_KEY_UPDATE) {
        validationStatus = 'WARN_MISSING_KEY_UPDATE';
        validationMessage = `WARN: Missing updates for ${missingUpdates.length} key fields: ${missingUpdates.join(', ')}.`;
    }

    // 只有當狀態不是 'OK' 時才寫入 Log Sheet
    if (validationStatus !== 'OK') {
        writeLog(
            'UPDATE_TRACKING', 
            changedFields.length > 0 ? 'FIELDS_CHANGED' : 'NO_CHANGE', 
            sid, 
            validationStatus, 
            validationMessage, 
            `Updated: ${changedFields.join(', ')} | Unchanged: ${unchangedFields.join(', ')}`
        );
    }
}


// ----------------------------------------------------
// E. 檔案依賴 (待實作介面)
// ----------------------------------------------------

/**
 * [D-1] 取得並清洗 Raw Data (Stage A) - 負責 API 呼叫、內部重試和寫入 Drive 檔案。
 * @returns {string} - Clean Data File ID (如果成功)
 * @throws {Error} - 如果所有內部重試後仍失敗
 */
function fetchAndCleanRawData() {
  // [TODO: IMPLEMENT LOGIC - D-1]
  // ... 實作 API 呼叫、內部重試、數據清洗和寫入 Drive 邏輯 ...
  writeLog('FETCH', 'API_CALL', 'ALL', 'PENDING', 'Starting API fetch and clean...');
  return 'MOCK_FILE_ID_20251125'; 
}

/**
 * [D-2] 載入 Clean Data 檔案 (實際檔案讀取邏輯)
 * @returns {Object} - Clean Data 字典 (sid -> OHLCV string)
 * @throws {Error} - 如果檔案不存在或解析失敗
 */
function getTodayCleanData() {
  // [TODO: IMPLEMENT LOGIC - D-2]
  // ... 實作根據日期和 Drive ID 查找、讀取並解析 JSON 檔案的邏輯 ...
  // 暫時返回模擬值
  return { 
    '1101': '2025-11-25 13:30:00, 21.50, 21.85, 21.45, 26606192', // 模擬 OHLCV 字串
    // ...
  };
}

/**
 * 函數：將長 JSON 陣列截斷為開頭和結尾的 N 個元素
 * @param {string} jsonString - 原始 JSON 字串
 * @param {number} n - 要保留的開頭和結尾元素數量
 * @returns {string} 截斷後的字串
 */
function truncateJsonArray(jsonString, n = 2) {
    try {
        // 1. 解析 JSON 字串為陣列
        // 需處理 CSV 導出時可能出現的額外逸出字符 (例如：\\")
        const cleanedString = jsonString.replace(/\\"/g, '"');
        const array = JSON.parse(cleanedString);
        
        const totalLength = array.length;
        
        if (totalLength <= 2 * n) {
            // 陣列夠短，無需截斷
            return JSON.stringify(array, null, 2);
        }

        // 2. 執行截斷：保留開頭 n 個，結尾 n 個
        const head = array.slice(0, n);
        const tail = array.slice(totalLength - n);
        
        // 3. 重新構建字串，中間插入省略號
        const headStr = JSON.stringify(head).slice(0, -1); // 移除結尾的 ]
        const tailStr = JSON.stringify(tail).slice(1);    // 移除開頭的 [
        
        return `${headStr}, \n... (共 ${totalLength - 2 * n} 筆被省略) ...\n ,${tailStr}`;
        
    } catch (error) {
        return `[JSON 解析錯誤或格式不正確: ${error.message}]`;
    }
}
function isWeekendToday() {
  const today = new Date();
  const day = today.getDay(); // 星期天=0, 星期一=1, ... 星期六=6
  return day === 0 || day === 6;
}

/**
 * 將決策計算結果 (todayDecisions) 寫回到數據行陣列 (oldRow) 的對應欄位索引中。
 * @param {Array} oldRow - 經計算更新的數據行
 * @param {Object} todayDecisions - ProcessSingleStockDecisions 函數的輸出結果
 * @param {Object} cfg - 配置物件，包含 DECISION_MAPPER
 */
function applyDecisionOutputs(oldRow, todayDecisions, cfg) {
    const mapper = cfg.DECISION_MAPPER;

    for (const key in mapper.OUTPUT_FIELDS) {
        const item = mapper.OUTPUT_FIELDS[key];
        const value = todayDecisions[key];

        // 確保鍵值存在於決策結果中
        if (value !== undefined) {
            oldRow[item.colIndex] = value;
        }
    }
}


/**
 * 將主程式的陣列數據轉換為 ProcessSingleStockDecisions 函數所需的 T (今日指標) 和 H (歷史狀態) 物件。
 * @param {Array} row - 原始數據行 (包含昨日的歷史狀態 H)
 * @param {Array} oldRow - 經增量計算更新後的數據行 (包含今日的最新指標 T)
 * @param {Object} cfg - 配置物件，包含 DECISION_MAPPER
 * @returns {Object} { todayMetrics, historyDecisions }
 */
function prepareDecisionInputs(row, oldRow, cfg) {
    const todayMetrics = {};
    const historyDecisions = {};
    const mapper = cfg.DECISION_MAPPER;
    const sid = row[cfg.COL.sid]; // 獲取 sid 用於 Log    

    // 處理今日指標 (T) - 來自 oldRow
    for (const key in mapper.TODAY_METRICS) {
        const item = mapper.TODAY_METRICS[key];
        const value = oldRow[item.index];

        if (item.isJson) {
            // 處理需要解析 JSON 的欄位
            try {
                const parsedJson = JSON.parse(value);
                // 簡化處理：假設 'array.at(-1)' 就是取最後一個元素，'json.rsvs.at(-1)' 是取特定路徑
                if (item.path === 'array.at(-1)') {
                    todayMetrics[key] = parsedJson.at(-1);
                } else if (item.path === 'array.at(-1).close') {
                    todayMetrics[key] = parsedJson.at(-1).close;
                } else if (item.path === 'json.rsvs.at(-1)') {
                    todayMetrics[key] = parsedJson.rsvs.at(-1);
                }
            } catch (e) {
                // JSON 解析失敗的防禦處理 (可自行擴充日誌)
                todayMetrics[key] = null; 
            }
        } else {
            // 處理普通欄位
            todayMetrics[key] = value;
        }
    }

    // 處理歷史狀態 (H) - 來自原始 row
    // 處理歷史狀態 (H) - 來自原始 row (昨日值)
    for (const key in mapper.HISTORY_DECISIONS) {
        const item = mapper.HISTORY_DECISIONS[key];
        let value = row[item.index]; 

        // === 關鍵安全初始化邏輯 ===
        if (key === 'ProcessState_prev' && (!value || String(value).trim() === '')) {
            // 處理 ProcessState_prev 缺失
            historyDecisions[key] = 'P0'; 
            writeLog('DECISION_MAPPER', 'INIT_H_STATE', sid, 'INFO', 'ProcessState_prev initialized to P0 due to missing history.');
        } else if ((key === 'OSC_prev' || key.endsWith('_prev')) && (value === null || value === undefined || value === '')) {
            // 處理數值型歷史狀態 (OSC_prev, K_prev, M_K_prev 等) 缺失
            historyDecisions[key] = 0; 
            if (key === 'OSC_prev') {
                 writeLog('DECISION_MAPPER', 'INIT_H_VAL', sid, 'INFO', 'OSC_prev initialized to 0 due to missing history.');
            }
        } else {
            // 處理正常值
            historyDecisions[key] = value; 
        }
    }

    return { todayMetrics, historyDecisions };
}


/**
 * [專家建議：核心計算副程式]
 * 專注於單一股票代號 (SID) 的所有決策欄位計算與驗證。
 * * @param {object} todayMetrics - 包含今日所有最新技術指標值的物件。
 * 例如: {K: 30.5, D: 25.1, J: 40.0, M05: 25.5, M20: 25.0, M60: 24.5, DIF: 0.1, DEM: 0.05, OSC: 0.05, Close: 26.0, ...}
 * @param {object} historyDecisions - 包含計算所需的昨日歷史指標值和決策狀態。
 * 例如: {K_prev: 18.0, D_prev: 20.0, J_prev: 15.0, OSC_prev: 0.04, ProcessState_prev: 'P0', ...}
 * @returns {object} todayDecisions - 包含所有計算完成的決策欄位值的物件。
 */
function ProcessSingleStockDecisions(todayMetrics, historyDecisions) {
    
    // --- 1. 數據解構與準備 (為方便閱讀和計算) ---
    const T = todayMetrics;        // 今日指標 (Today)
    const H = historyDecisions;    // 歷史狀態 (History/Yesterday)
    
    // 初始化今日決策結果
    const decisions = {};
    
    // --- 2. Step 1: 計算所有基礎信號 (P0, P4, P6 及原始單一條件指標) ---
    
    // 2.1 原始單一條件基礎指標
    decisions.C_gt_M05  = (T.Close > T.M05) ? 1 : 0; // C>05
    decisions.DIF_lt_neg01 = (T.DIF < -0.1) ? 1 : 0; // DIF<-0.1
    decisions.RSV_lt_59 = (T.RSV < 5.9) ? 1 : 0;    // RSV<5.9
    
    decisions.M_C_gt_M05 = (T.M_Close > T.M_M05) ? 1 : 0; // 月線 C>05
    decisions.M_DIF_lt_neg01 = (T.M_DIF < -0.1) ? 1 : 0;
    // decisions.M_RSV_lt_59 = (T.M_RSV < 5.9) ? 1 : 0;
    // 只有當 T.M_RSV 有內容且小於 5.9 時才為 1
    decisions.M_RSV_lt_59 = (T.M_RSV && T.M_RSV < 5.9) ? 1 : 0;
    
    // 2.2 優化後的 P0, P4, P6 (引入昨日值 K_prev, D_prev, J_prev)
    
    // P0_1st K<20 (流程啟動：昨日非P0 且 今日K<20)
    const isP0Trigger = (H.K_prev >= 20) && (T.K < 20); 
    decisions.P0_1st_K_lt_20 = (isP0Trigger && H.ProcessState_prev !== 'P0') ? 1 : 0;

    // P4_cross_up (黃金交叉：K上穿D 且 J線確認向上)
    decisions.P4_cross_up = (H.K_prev <= H.D_prev) && (T.K > T.D) && (T.J > H.J_prev) ? 1 : 0;

    // P6_cross_down (死亡交叉：K下穿D 且 J線確認向下)
    decisions.P6_cross_down = (H.K_prev >= H.D_prev) && (T.K < T.D) && (T.J < H.J_prev) ? 1 : 0;

    // --- 3. Step 2: 計算市場狀態 StateInfo (趨勢 x 動能) ---
    let trend = '';
    
    // 3.1 趨勢 (Trend) 判斷
    const isMAsBullish = (T.M05 > T.M20) && (T.M20 > T.M60); // 日線多頭排列
    const isMAsBearish = (T.M05 < T.M20) && (T.M20 < T.M60); // 日線空頭排列
    const isM_MAsBullish = (T.M_M05 > T.M_M20);             // 月線多頭排列

    if (isMAsBullish && isM_MAsBullish) {
        trend = 'U'; // Up Trend
    } else if (isMAsBearish && !isM_MAsBullish) { 
        // 只有在日線空頭 AND 月線也非多頭(空頭或盤整)時才視為 Down Trend
        trend = 'D'; // Down Trend
    } else {
        trend = 'C'; // Consolidation (其他情況皆視為盤整)
    }
    decisions.Trend = trend; // 儲存基礎趨勢

    // 3.2 動能 (Momentum) 判斷
    const momentum = (T.OSC > H.OSC_prev) ? 'A' : 'E'; // Accelerating (加速) / Decelerating (減速)
    decisions.Momentum = momentum; // 儲存基礎動能

    // 3.3 StateInfo 最終複合分類
    let stateInfo = '';
    if (trend === 'U') {
        stateInfo = (momentum === 'A') ? '強勢上漲' : '上升回檔';
    } else if (trend === 'C') {
        stateInfo = (momentum === 'A') ? '盤整向上突破' : '中性盤整';
    } else { // trend === 'D'
        stateInfo = (momentum === 'A') ? '弱勢反彈' : '加速下跌';
    }
    decisions.StateInfo = stateInfo;
    
    // --- 4. Step 3: 計算 ProcessState (FSM 狀態轉移邏輯) ---
    let nextProcessState = H.ProcessState_prev; // 預設保持不變
    const K_gt_50 = (T.K > 50); // 冷卻/重置條件

    switch (H.ProcessState_prev) {
        case 'W': // Wait
            if (decisions.P0_1st_K_lt_20) { nextProcessState = 'P0'; } 
            else if (decisions.P4_cross_up) { nextProcessState = 'P4'; }
            else if (decisions.P6_cross_down) { nextProcessState = 'P6'; }
            break;
        case 'P0': // 超賣累積期
            if (decisions.P4_cross_up) { nextProcessState = 'P4'; }
            else if (K_gt_50) { nextProcessState = 'W'; } // 超賣失敗，反彈至中性區
            else if (decisions.P6_cross_down) { nextProcessState = 'P6'; }
            break;
        case 'P4': // 買入週期/持倉
            // P6信號優先於一切
            if (decisions.P6_cross_down) { nextProcessState = 'P6'; }
            // 這裡可以加入 M_MSP = 1 的條件
            // else if (decisions.M_MSP === 1) { nextProcessState = 'P6'; }
            break;
        case 'P6': // 賣出週期/清倉
            if (decisions.P0_1st_K_lt_20) { nextProcessState = 'P0'; } // 重新進入超賣區
            else if (K_gt_50) { nextProcessState = 'W'; } // 冷卻完畢，回歸中性
            break;
        default:
            nextProcessState = 'W'; // 異常狀態重置
            break;
    }
    decisions.ProcessState = nextProcessState;

    // --- 5. Step 4: 計算最終決策指標 (MBP, MSP, 月線決策) ---
    
    // 5.1 月線決策 (M_MBP, M_MSP) - 月線 KDJ 交叉 (需依賴月線KDJ值)
    decisions.M_P4_cross_up = (H.M_K_prev <= H.M_D_prev) && (T.M_K > T.M_D) ? 1 : 0;
    decisions.M_P6_cross_down = (H.M_K_prev >= H.M_D_prev) && (T.M_K < T.M_D) ? 1 : 0;
    
    decisions.M_MBP = (decisions.M_P4_cross_up === 1) && (T.M_K < 50) ? 1 : 0;
    decisions.M_MSP = (decisions.M_P6_cross_down === 1) && (T.M_K > 50) ? 1 : 0;
    
    // 5.2 日線買入點 (MBP)
    // const isGoodTrendForBuy = (decisions.StateInfo === '上升回檔' || decisions.StateInfo === '盤整向上突破');
    const isGoodTrendForBuy = (decisions.StateInfo === '強勢上漲' || decisions.StateInfo === '盤整向上突破');
    

    const isP0ToP4Transition = (H.ProcessState_prev === 'P0') && (decisions.ProcessState === 'P4');
    
    decisions.MBP = (decisions.P4_cross_up === 1) && isP0ToP4Transition && isGoodTrendForBuy ? 1 : 0;

    // 5.3 日線賣出點 (MSP)
    const isAccelDowntrend = (decisions.StateInfo === '加速下跌');
    
    decisions.MSP = (decisions.P6_cross_down === 1) || (decisions.M_MSP === 1) || isAccelDowntrend ? 1 : 0;
    
    // --- 6. Step 5: 準備明日所需歷史值 (寫回 decision_Cache) ---
    // 這兩個欄位將被儲存，並在下次運行時作為 H.ProcessState_prev 和 H.OSC_prev 傳入
    decisions.ProcessState_prev = decisions.ProcessState;
    decisions.OSC_prev = T.OSC;
    
    // --- 7. 處理原始趨勢判斷 (為滿足查詢需求) ---
    // 雖然 StateInfo 更優，但仍計算原有的 dn Trend, short trend, long trend 以保留原始邏輯
    decisions.dn_Trend = (T.DIF < 0) || (T.DIF < T.DEM) || (T.M05 < T.M60) || (T.M05 < T.M20) || ((T.M05 < T.M20) && (T.M20 < T.M60)) ? 1 : 0;
    
    // short trend 和 long trend 判斷 (使用 MA 排列)
    const trendDec = ((T.M05 > T.M20) && (T.M20 > T.M60)) ? 'Up trend' : (((T.M05 < T.M20) && (T.M20 < T.M60)) ? 'Down trend' : 'pan trend');
    decisions.short_trend = trendDec;
    decisions.long_trend = trendDec; // 假設日線短/長期趨勢的判斷邏輯相同
    
    return decisions;
}
