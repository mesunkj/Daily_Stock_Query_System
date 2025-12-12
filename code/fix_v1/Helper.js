/**
 * 載入指定檔案名稱的 JSON 資料。
 * 這是主要的資料載入入口。
 * @param {string} dateStr 用於產生檔案名稱的日期字串。
 * @param {string} [folderName_] 檔案所在的資料夾名稱。
 * @returns {object|null} 解析後的 JSON 物件，如果檔案不存在、內容為空或解析失敗則返回 null。
 */
function load_daily_json( dateStr, folderName_  ){
    const cfg = CONFIG();
    const folderName =  folderName_ || cfg.HISTORY_FOLDER_NAME;
    const filename =  dateStr + '_clean.json';
    let fileContent = null;
    let file = null;

    try {
        // 1. 尋找檔案
        file = checkFile_exist(filename, folderName);

        if (!file) {
            // 檔案不存在：寫入 Log 並返回 null (不視為嚴重錯誤)
            writeLog('DAILY_LOAD', 'file_check', filename, 'NOT_FOUND', `File not found in folder: ${folderName}`, '');
            return null;
        }


        // 2. 讀取並解析檔案內容
        // 2.1 讀取內容並使用 .trim() 移除可能導致解析失敗的空白/BOM
        fileContent = file.getBlob().getDataAsString().trim();
        
        // 2.2 檢查內容是否為空 (優化點：處理檔案找到但內容為空的情況)
        if (fileContent.length === 0) {
            const errReason = 'File content is empty or only whitespace.';
            writeLog('DAILY_LOAD', 'load_fail', filename, 'EMPTY_CONTENT', errReason, file.getUrl());
            return null; 
        }

        // 2.3 嘗試解析 JSON。如果失敗，會跳到 catch 區塊
        const data = JSON.parse(fileContent);

        // 3. 成功載入 Log
        writeLog('DAILY_LOAD', 'load_success', filename, 'OK', 'JSON data loaded and parsed successfully', file.getUrl());  

        return data;

    } catch (err) {
        // 4. 錯誤處理 (檔案讀取或 JSON 解析失敗)
        const errMsg = err.message || err.toString(); // 使用 err.message 獲取更精確的錯誤原因
        
        // 寫入 Log Sheet
        writeLog('DAILY_LOAD', 'load_error', filename, 'ERROR', `Error during file processing or JSON parsing: ${errMsg}`, file ? file.getUrl() : '');

        // 發送通知 (已修正 Email 主旨的樣板字面值)
        _notifyByEmail(`[Error] 日 ${dateStr} 資料載入失敗`, `處理檔案 ${filename} 時發生錯誤: ${errMsg}`);
        // _notifyByLine(`❗ 日資料載入發生錯誤：${filename} - ${errMsg}`);
        
        return null;
    }
}

/**
 * 檢查指定資料夾中檔案是否存在，並返回 File 物件。
 * 使用 getFilesByName() 優化了大型資料夾的檔案尋找效能。
 * @param {string} filename 要尋找的檔案名稱。
 * @param {string} folderName 檔案所在的資料夾名稱 (此處已確保有值)。
 * @returns {GoogleAppsScript.Drive.File|null} 找到的 File 物件，否則為 null。
 */
function checkFile_exist(filename, folderName){
    const cfg = CONFIG_daily_increment()
    // 假設 load_daily_json 傳入的 folderName 已經是有效值，因此省略 || cfg.HISTORY_FOLDER_NAME
    const store_fd = folderName || cfg.HISTORY_FOLDER_NAME; // 保持您的原邏輯，確保 store_fd 有值

    try {
        // 1. 檢查資料夾是否存在
        // 註：您的原始碼使用 getHistoryFolder()，這假設該函式返回正確的 Folder 物件。
        const folder = getHistoryFolder(); 
        
        if (!folder) {
            // 資料夾不存在的致命錯誤，拋出給上層 load_daily_json 處理通知
            throw new Error('Storage folder not found: ' + store_fd);
        }

        // 2.【優化點】使用原生的 getFilesByName() 進行高效篩選
        const fileIterator = folder.getFilesByName(filename);
        
        // 3. 檢查迭代器中是否有結果，並返回找到的第一個檔案
        if (fileIterator.hasNext()) {
            return fileIterator.next();
        }
        
        // 檔案不存在則返回 null
        return null; 

    } catch (err) {
        // 檔案檢查或資料夾獲取失敗 (Drive 權限/資料夾名稱錯誤等)
        writeLog('DAILY_LOAD', 'folder_access_fail', store_fd, 'FATAL', err.toString(), '');
        // 再次拋出錯誤，讓 load_daily_json 統一處理通知
        throw new Error(`Critical folder access error for ${store_fd}: ${err.toString()}`);
    }
}


// B-1: Log 寫入函式 (已整合您的程式碼)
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

// B-3: Email 發送函式 (已整合您的程式碼)
function _sendAlertEmail(subject, body) {
  try {
    MailApp.sendEmail(CONFIG_daily_increment().ALERT_EMAIL, subject, body);
    writeLog('ALERT', 'EMAIL_SENT', 'SYSTEM', 'OK', `Email sent: ${subject}`);
  } catch(e) {
    Logger.log('Error sending email: ' + e);
  }
}

// B-4: 設置延遲觸發器 (用於外部重試接力)
function _setDelayedTrigger(functionName, delayMins) {
  // 注意: 您的範例是 after(10 * 1000) (10秒)，此處改為使用分鐘
  const delayMs = delayMins * 60 * 1000;
  ScriptApp.newTrigger(functionName)
    .timeBased()
    .after(delayMs)
    .create();
  writeLog('RETRY', 'EXTERNAL_DELAY', functionName, 'PENDING', `Scheduled next run in ${delayMins} mins.`);
}

// B-2: 寫入重算隊列並檢查閾值
function _addToRecalcQueue(sid, message) {
  const cfg = CONFIG_daily_increment();
  try {
    const ss = SpreadsheetApp.openById(cfg.STOCKBOOK_ID);
    const sh = ss.getSheetByName(cfg.RECALC_QUEUE_SHEET) || ss.insertSheet(cfg.RECALC_QUEUE_SHEET);
    sh.appendRow([new Date(), sid, message, "PENDING"]);
    
    // 檢查閾值 (簡化邏輯：檢查隊列總行數)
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





// ----------------------------------------------------
// C-1 到 C-6 增量計算介面 (待實作邏輯)
// ----------------------------------------------------

// C-1: 歷史窗口滾動 (使用 push/shift)
function _rollHistoryWindow(closeArr, todayClose, windowSize) {
  // [TODO: IMPLEMENT LOGIC - C-1]
  // 邏輯：檢查陣列長度，如果 >= windowSize 則 shift()，然後 push(todayClose)
  if (closeArr.length >= windowSize) {
    closeArr.shift(); 
  }
  closeArr.push(todayClose); 
  return JSON.stringify(closeArr); 
}

// 過去 9 天的【每日】最高/最低價, 更新 H9/L9
/** 
  * 更新過去 9 天的每日最高價和最低價歷史數據，並計算新的 H9 和 L9。
  *
  * @param {Object} histData - 包含過去 9 天每日最高價和最低價的物件
  *                            { highs: Array<number>, lows: Array<number> }
  * @param {Object} todayData - 今天的 OHLC 數據 {H: high, L: low}
  * @returns {Object} - 包含新的 H9 和 L9 值的物件 {H9: number, L9: number}
  */
function updateHighLowHistory(row, todayData, COL, RSV=null) {
    const histData_ =  row[COL.RSV_hist_9]
    const histData = JSON.parse(histData_);
    let newHighestHigh9;
    let newLowestLow9
    if(!RSV){
      // 1. 滾動更新【每日】數據
      histData.highs.shift();  // 移除第 9 天前的每日最高價
      histData.lows.shift();   // 移除第 9 天前的每日最低價
      
      histData.highs.push(todayData.H); // 加入今天的每日最高價
      histData.lows.push(todayData.L);  // 加入今天的每日最低價

      
      // 2. 計算新的 H9 和 L9 (從這 9 筆每日數據中找出極值)
      newHighestHigh9 = Math.max(...histData.highs);
      newLowestLow9 = Math.min(...histData.lows); 
    }else{
      histData.rsvs.shift();  // 移除第 9 天前的每日rsv
      histData.rsvs.push(RSV); // 加入今天的每日最高價

    }

    // 3. update daily hist high and low
    row[COL.RSV_hist_9] = JSON.stringify( histData )



    
    // 4. 返回結果 (可選)
    if(! RSV)
    return {
        H9: newHighestHigh9,
        L9: newLowestLow9
    };
}
// 新增月指標欄位計算
/**
 * [1] 資料轉換函數: 將原始的 JSON 格式歷史數據列表轉換為指標計算所需的格式。
 * * @param {Array<Object>} rawDataList 包含月度價格數據的原始列表（含 count_days）。
 * @returns {Array<Object>} 結構化列表（含 volume），適合作為指標計算的輸入。
 */
function transformRawData(rawDataList) {
    const transformedSeries = [];
    
    for (let i = 0; i < rawDataList.length; i++) {
        const item = rawDataList[i];
        
        const transformedData = {
            month: item.month,
            open: item.open,
            high: item.high,
            low: item.low,
            close: item.close,
            // 將原始數據中的 "count_days" 映射到 "volume" 欄位
            volume: item.count_days 
        };
        transformedSeries.push(transformedData);
    }
    
    Logger.log("資料轉換完成，共 %s 筆資料。", transformedSeries.length);
    return transformedSeries;
}

/**
 * 從每月資料物件的列表中提取收盤價 (close)，並按照順序儲存為一個陣列。
 * @param {Array<Object>} monthlyData 包含每月股票資料物件的陣列 (例如：[{"month": "2020-12", "close": 43.2}, ...])
 * @returns {Array<number>} 一個包含所有收盤價 (float) 的陣列。
 */
function extractClosingPrices(monthlyData) {
  // 使用 Array.prototype.map() 方法是 JavaScript 中處理此類轉換最簡潔且慣用的方式。
  // 它會遍歷陣列中的每一個物件，並將其轉換為新的值（收盤價）。
  const closingPrices = monthlyData.map(function(dataObject) {
    // 檢查物件中是否有 'close' 屬性，並返回其值
    if (dataObject && typeof dataObject.close === 'number') {
      return dataObject.close;
    } 
    // 如果資料缺失或格式不對，可以選擇返回 null 或 0，這裡返回 undefined
    return undefined; 
  }).filter(function(price) {
    // 過濾掉因為資料缺失而產生的 undefined 值
    return typeof price !== 'undefined';
  });

  return closingPrices;
}



/**
 * [2] 輔助函數: 計算簡單移動平均線 (SMA)。
 *
 * @param {Array<Object>} priceSeries 包含 close 價格的數據序列。
 * @param {number} period SMA 的週期 (例如: 5, 20, 60)。
 * @returns {number} 計算出的 SMA 值。
 */
function getSMA(priceSeries, period) {
    const N = priceSeries.length;
    // 檢查是否有足夠的數據
    if (N < period) {
        return NaN; // Not a Number，表示數據不足
    }
    
    // 取得最後 period 個收盤價
    const pricesForAverage = priceSeries.slice(N - period);
    
    const sum = pricesForAverage.reduce((accumulator, item) => accumulator + item.close, 0);
    
    return sum / period;
}


/**
 * [3] 指標計算主函數: 計算最新一期 (2025年11月) 的所有指定指標。
 *
 * @param {Array<Object>} PriceSeries_60_Months 完整的歷史數據序列 (已轉換格式)。
 * @param {Object} I_Prev 上一期 (2025年10月) 的遞歸指標值。K_Prev, D_Prev, EMA12_Prev, EMA26_Prev, DEM_Prev
 * @returns {Object} 2025年11月計算出的所有指標數值。
 */
/**
 * [3] 指標計算主函數: 計算最新一期 (2025年11月) 的所有指定指標。
 * * 修正: 此函數現在使用每日數據字串作為輸入，並解析後執行月度數據的 in-place 修正或新增。
 *
 * @param {Array<Object>} PriceSeries_60_Months 完整的歷史數據序列 (需維持 60 筆)。
 * @param {Object} I_Prev 上一期 (2025年10月) 的遞歸指標值。K_Prev, D_Prev, EMA12_Prev, EMA26_Prev, DEM_Prev
 * @param {string} CurrentDailyDataString 傳入的最新日數據字串，格式為: "日期時間, 收盤價, 最高價, 最低價, 開盤價, 成交量"。"2025-11-18 13:00:00, 20.85, 21.35, 20.85, 21.35, 34"
 * @returns {Object} 最新一期計算出的所有指標數值。
 */
function CalculateMonthlyIndicators(row,PriceSeries_60_Months, I_Prev, CurrentDailyDataString,COL) {
    
    // --------------------------------------------------------
    // 【I. 數據解析與準備】
    // --------------------------------------------------------
    
    // fields 順序: Date, Close, High, Low, Open, Volume
    const fields = ["Date", "Close", "High", "Low", "Open", "Volume"];
    
    // 1. 提取並解析數據字串
    // *** 僅修改此處以適應新的單純逗號分隔字串格式 ***
    const dataValues = CurrentDailyDataString.split(',').map(s => s.trim());
    // *** 修正結束 ***

    // 2. 轉換為結構化物件 (命名與原月數據物件對齊)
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
    const M_Date_Time = rawData.Date.split(' ')[0]; // e.g., "2025-11-18"
    const M_New = M_Date_Time.substring(0, 7);     // e.g., "2025-11"
    
    // 構造一個用於新增的月度數據物件 (在跨月情況下會用到)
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
        // 情況 A：月中修正 (不在換月) - 執行聚合更新
        
        const currentMonthData = PriceSeries_60_Months[lastIndex];
        
        // 1. 最高價: 取最大值
        currentMonthData.high = Math.max(currentMonthData.high, rawData.high);
        
        // 2. 最低價: 取最小值
        currentMonthData.low = Math.min(currentMonthData.low, rawData.low);
        
        // 3. 成交量: 累加
        currentMonthData.volume += rawData.volume;
        
        // 4. 收盤價: 覆蓋 (使用最新的日收盤價作為月收盤價)
        currentMonthData.close = rawData.close;
        
        // 5. 開盤價: 保持不變
        
        // 6. 天數: 累加
        currentMonthData.count_days = (currentMonthData.count_days || 0) + 1;
        
        action = 'UPDATE_LAST_RECORD';
        
    } else if (M_New > M_Last) { 
        // 情況 B：跨月 (換月) - 新增一筆
        
        // 1. 移除最舊的一筆，保持 60 筆限制
        if (N_Current >= 60) {
            PriceSeries_60_Months.shift(); 
        }
        
        // 2. 新增最新數據
        PriceSeries_60_Months.push(NewMonthlyDataTemplate);

        //update current new month
        row[COL.M_current_month] = M_New
        
        action = 'APPEND_NEW_RECORD';
        
    } else {
        // console.warn(`[Indicator Calculation] Unexpected data order: New month (${M_New}) is earlier than last month (${M_Last}). No array modification performed, but indicators will be recalculated based on existing data.`);

        throw new Error(`Error at [CalculateMonthlyIndicators], Unexpected data order: New month (${M_New}) is earlier than last month (${M_Last}). No array modification performed, but indicators will be recalculated based on existing data. `) ;       
       
    }
    //update M_agg_json
    row[COL.M_agg_json] = JSON.stringify (PriceSeries_60_Months) ;

    // 陣列更新完畢，重新計算 N 和 currentData
    const N = PriceSeries_60_Months.length;
    const currentData = PriceSeries_60_Months[N - 1]; 
    
    // --------------------------------------------------------
    // III. 指標計算
    // --------------------------------------------------------
    
    // A. 初始化與最新價格數據取得
    const C_New = currentData.close;
    const H_New = currentData.high;
    const L_New = currentData.low;
    
    const M_Open  = currentData.open;
    const M_Volume = currentData.volume;
    
    // B. 計算移動平均線 (SMA)
    // get all close from PriceSeries_60_Months [{}{},...]
    const PriceSeries__60_Months_ = extractClosingPrices(PriceSeries_60_Months)
    const M_M05 = getSMA(PriceSeries__60_Months_, 5);
    const M_M20 = getSMA(PriceSeries__60_Months_, 20);
    const M_M60 = getSMA(PriceSeries__60_Months_, 60); 

    //update SMA
    row[COL.M_M05] = M_M05;
    row[COL.M_M20] = M_M20;
    row[COL.M_M60] = M_M60;
    
    // C. 計算隨機指標 KDJ
    const seriesForRSV = PriceSeries__60_Months_.slice(N - 9);
    
    let High_9M = 0;
    let Low_9M = Infinity;
    
    for (const item of seriesForRSV) {
        High_9M = Math.max(High_9M, item.high);
        Low_9M = Math.min(Low_9M, item.low);
    }
    
    let M_RSV;
    if (High_9M - Low_9M === 0) {
        M_RSV = 50; 
    } else {
        M_RSV = ((C_New - Low_9M) / (High_9M - Low_9M)) * 100;
    }
    row[COL.M_RSV] = M_RSV;

    const Alpha_K = 0.5;
    const Alpha_D = 0.5;
    
    const M_K = (Alpha_K * M_RSV) + ((1 - Alpha_K) * I_Prev.K_Prev);
    const M_D = (Alpha_D * M_K) + ((1 - Alpha_D) * I_Prev.D_Prev);
    
    const M_J = (3 * M_K) - (2 * M_D);
    row[COL.M_K] = M_K;
    row[COL.M_D] = M_D;
    row[COL.M_J] = M_J;

    
    // D. 計算 MACD
    const Alpha_12 = 2 / (12 + 1); 
    const Alpha_26 = 2 / (26 + 1); 
    const Alpha_9 = 2 / (9 + 1); 
    
    const EMA12_New = (Alpha_12 * C_New) + ((1 - Alpha_12) * I_Prev.EMA12_Prev);
    const EMA26_New = (Alpha_26 * C_New) + ((1 - Alpha_26) * I_Prev.EMA26_Prev);
    
    const M_DIF = EMA12_New - EMA26_New;
    
    const M_DEM = (Alpha_9 * M_DIF) + ((1 - Alpha_9) * I_Prev.DEM_Prev);
    
    const M_OSC = M_DIF - M_DEM;

    row[COL.M_DIF] = M_DIF;
    row[COL.M_DEM] = M_DEM;
    row[COL.M_OSC] = M_OSC;
    row[COL.M_EMA12] = EMA12_New;
    row[COL.M_EMA26] = EMA26_New;
   
	
    // --------------------------------------------------------
    // IV. 返回結果
    // --------------------------------------------------------
    
    return {
        "M_M05": M_M05,
        "M_M20": M_M20,
        "M_M60": M_M60,
        "M_RSV": M_RSV,
        "M_K": M_K,
        "M_D": M_D,
        "M_J": M_J,
        "M_DIF": M_DIF,
        "M_DEM": M_DEM,
        "M_OSC": M_OSC,

        "M_EMA12": EMA12_New,
        "M_EMA26": EMA26_New,
        
        "Action": action, 
        "Date": M_New
    };
}


/**
 * 增量更新技術指標 (SMA, MACD, KDJ)
 *
 * @param {Array<number|string>} row - 包含當前所有指標數據的行 (會被修改)
 * @param {number} oldestClose - 60 週期前 (SMA週期) 的收盤價 (用於移出窗口)
 * @param {number} todayClose - 今天的收盤價
 * @param {Object} todayData - 今天的 OHLC 數據 {H: high, L: low, C: todayClose}
 * @param {Object} COL - 欄位索引映射，例如 {SMA60: 10, SUM_60: 11, EMA12: 12, ...}
 */

function _updateIndicatorsIncrements(row, oldHistoryArr, todayClose, todayData, COL) {

    // --- 1. 簡單移動平均線 (SMA5 20 60) 增量更新 ---
    let oldestClose;
    const N = oldHistoryArr.length
    // SMA5 的計算窗口為 5 天。
    // 新的 SUM5 = 舊的 SUM5 - 移出窗口的 oldestClose + 移入窗口的 todayClose
    {
        const period = 5; // 假設 SMA 週期為 5
        const oldSum5 = row[COL.sum5];
        oldestClose = (N>=period)? oldHistoryArr[N-period] : 0

        // C-2: 更新 SUM_5 (5日收盤價總和)
        const newSum5 = oldSum5 - oldestClose + todayClose;
        row[COL.sum5] = newSum5;

        // C-3: 更新 SMA5
        row[COL.SMA5] = newSum5 / period;
    }    
    // SMA20 的計算窗口為 20 天。
    // 新的 SUM20 = 舊的 SUM20 - 移出窗口的 oldestClose + 移入窗口的 todayClose
    {
        const period = 20; // 假設 SMA 週期為 20
        const oldSum20 = row[COL.sum20];
        oldestClose = (N>=period)? oldHistoryArr[N-period] : 0

        // C-2: 更新 SUM_20 (20日收盤價總和)
        const newSum20 = oldSum20 - oldestClose + todayClose;
        row[COL.sum20] = newSum20;

        // C-3: 更新 SMA20
        row[COL.SMA20] = newSum20 / period;
    }

    // SMA60 的計算窗口為 60 天。
    // 新的 SUM60 = 舊的 SUM60 - 移出窗口的 oldestClose + 移入窗口的 todayClose
    {
        const period = 60; // 假設 SMA 週期為 60
        const oldSum60 = row[COL.sum60];
        oldestClose = (N>=period)? oldHistoryArr[N-period] : 0

        // C-2: 更新 SUM_60 (60日收盤價總和)
        const newSum60 = oldSum60 - oldestClose + todayClose;
        row[COL.sum60] = newSum60;

        // C-3: 更新 SMA60
        row[COL.SMA60] = newSum60 / period;
    }


    // --- 2. 指數移動平均線與平滑異同移動平均線 (MACD) 增量更新 ---
    // EMA 的增量公式: New EMA = (Today's Close * α) + (Previous EMA * (1 - α))
    {
        const alpha12 = 2 / (12 + 1); // 12日 EMA 的平滑係數
        const alpha26 = 2 / (26 + 1); // 26日 EMA 的平滑係數

        // 獲取前一日的 EMA 值
        const prevEMA12 = row[COL.EMA12];
        const prevEMA26 = row[COL.EMA26];

        // C-4a: 更新 EMA12
        const newEMA12 = (todayClose * alpha12) + (prevEMA12 * (1 - alpha12));
        row[COL.EMA12] = newEMA12;

        // C-4b: 更新 EMA26
        const newEMA26 = (todayClose * alpha26) + (prevEMA26 * (1 - alpha26));
        row[COL.EMA26] = newEMA26;

        // C-4c: 更新 DIF (快線)
        const newDIF = newEMA12 - newEMA26;
        row[COL.DIF] = newDIF;
        
        // C-4d: 更新 DEM (慢線/MACD Line)
        // DEM 通常是 DIF 的 9 日 EMA
        const alphaDEM = 2 / (9 + 1); // DEM (9日) 的平滑係數
        const prevDEM = row[COL.DEM];
        
        const newDEM = (newDIF * alphaDEM) + (prevDEM * (1 - alphaDEM));
        row[COL.DEM] = newDEM;
        row[COL.OSC] = newDIF - newDEM;

       
        // C-4e: 更新 MACD 柱狀圖 (Histogram)
        // row[COL.MACD_HIST] = newDIF - newDEM;
    }

    // --- update H9/L9 ---
    const newHighLow9 = updateHighLowHistory(row , todayData,COL, null)

    // --- 3. 隨機指標 (KDJ) 增量更新 ---
    // KDJ 的計算需要當日的 RSV (Raw Stochastic Value)
    // RSV 公式: RSV = (TodayClose - L9) / (H9 - L9) * 100
    {
        // KDJ 通常使用 (9, 3, 3) 參數
        const period = 9; // 週期為 9 天
        
        // 🚨 這裡需要假設您在 row 中存儲了過去 9 天的 H/L/C 數據，
        // 或者至少存儲了計算 RSV 所需的 L9 (9日內最低價) 和 H9 (9日內最高價)。
        // 由於我們只做增量更新，我們假設 row 中已經有 H9 和 L9 的值 (或指向它們的索引)。
        
        // H9: 9日內最高價, L9: 9日內最低價
        // 這些值需要一個獨立的增量邏輯來維護，但在此處我們假設它們已更新完畢或可獲取

        const highestHigh9 = newHighLow9["H9"]; // 假設已維護
        const lowestLow9 =  newHighLow9["L9"];   // 假設已維護

        // 確保分母不為零，否則 RSV 設為 50 或其他合理值
        const HL_Range = highestHigh9 - lowestLow9;
        
        let RSV;
        RSV = (HL_Range === 0) 
              ? 50 // 建議選擇：設定為中性值 50
              : RSV = ((todayClose - lowestLow9) / HL_Range) * 100;
        //update RSV
        updateHighLowHistory(row, null, COL, RSV) 


        // K/D 的平滑公式: New K/D = (Prev K/D * 2/3) + (Current RSV/K * 1/3)
        // 這是 (3日) SMA 平滑 (alpha = 1/3) 的標準用法
        const alpha = 1 / 3; // 1/3
        const beta = 2 / 3;  // 1 - alpha

        const prevK = row[COL.K_prev];
        const prevD = row[COL.D_prev];

        // C-5: 更新 K (快線)
        const newK = (prevK * beta) + (RSV * alpha);
        row[COL.K_prev] = newK;

        // C-6: 更新 D (慢線)
        const newD = (prevD * beta) + (newK * alpha);
        row[COL.D_prev] = newD;

        // C-7: 更新 J (背離率)
        // J = 3 * K - 2 * D
        row[COL.J_prev] = (3 * newK) - (2 * newD);
        
    }
}

// C-5/C-6: 月線聚合檢查與更新
function _updateMonthlyAggregates(row, lastDate, todayDate, todayData, COL) {
  // [TODO: IMPLEMENT LOGIC - C-5/C-6]
  // 1. 檢查是否換月: if (lastDate.substring(0, 6) !== todayDate.substring(0, 6))
  // 2. 如果換月，實作月線 OHLCV 聚合邏輯 (參考 _archiveMaggIfNeeded)
  // 3. 更新 row[COL.M_AGG_JSON]
}

// ----------------------------------------------------
// D-1/D-2 檔案依賴 (待實作邏輯)
// ----------------------------------------------------

/**
 * D-1: 取得並清洗 Raw Data (Stage A)
 * @returns {string} - Clean Data File ID (如果成功)
 * @throws {Error} - 如果 10 次內部重試後仍失敗
 */
function fetchAndCleanRawData() {
  // [TODO: IMPLEMENT LOGIC - D-1]
  // 1. 實作內部 (10 次) 重試邏輯 (Exponential Backoff)
  // 2. 呼叫 API 取得今日 Raw Data
  // 3. 執行嚴格的 Clean Data 邏輯 (排除 Close=0, Volume=0 等)
  // 4. 使用安全寫入機制 (Temp File) 將 YYYYMMDD_clean.json 寫入 Drive
  // 5. 成功返回 File ID，失敗拋出錯誤。
  
  writeLog('FETCH', 'API_CALL', 'ALL', 'PENDING', 'Starting API fetch and clean...');
  // 假設 API 呼叫和清洗成功
  // return 'FILE_ID_OF_CLEAN_DATA'; 
  
  // 模擬內部失敗
  // throw new Error('API server busy after 10 internal retries.');
  
  // 暫時返回模擬值以便主流程測試
  return 'MOCK_FILE_ID_20251125'; 
}

/**
 * D-2: 載入 Clean Data 檔案
 * @returns {Object} - Clean Data 字典 (sid -> OHLCV string)
 * @throws {Error} - 如果檔案不存在或解析失敗
 */
function getTodayCleanData() {
  // [TODO: IMPLEMENT LOGIC - D-2]
  // 1. 根據日期和 CONFIG_daily_increment.DRIVE_CLEAN_DIR_ID 構造檔案路徑
  // 2. 使用 DriveApp 查找檔案
  // 3. 讀取檔案內容並 JSON.parse()
  // 4. 失敗拋出錯誤
  
  // 暫時返回模擬值
  return { 
    '1101': '2025-11-25 13:30:00, 21.50, 21.85, 21.45, 26606192', // 模擬 OHLCV 字串
    // ...
  };
}

// Helper.js 建議新增
/**
 * 追蹤並記錄在增量計算中哪些欄位被修改。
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

        // 比較值是否改變。對於數字，允許浮點數誤差；對於字串和物件，嚴格比較。
        const isNumeric = typeof oldValue === 'number' && typeof newValue === 'number';
        let valueChanged = true;
        
        if (isNumeric) {
            // 允許微小的浮點數誤差 (例如 1e-9)
            if (Math.abs(oldValue - newValue) < 1e-6) {
                valueChanged = false;
            }
        } else if (String(oldValue) === String(newValue)) {
             // 將所有非數字類型轉換為字串後比較，以處理 JSON 字串的比較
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
    
    // 輸出詳細的變動報告到 Logger (僅在測試/除錯時使用)
    // Logger.log(`Updates for SID ${row[COL.sid]}: ${JSON.stringify(changes)}`);

    return { changedFields, changes, unchangedFields };
}
// D-3: 執行更新後的驗證與日誌記錄
// Helper.js - performValidationAndLog 內部更新 criticalFields

function performValidationAndLog(sid, changedFields, changes, unchangedFields, today, COL) {
    // === 採用您提供的完整關鍵欄位列表 (所有應每日更新的欄位) ===
    const criticalFields = [
        'last_date_processed',  // 流程控制
        'last_data_hash',       // 數據指紋 (Y: 必須更新)
        'closeHistory_60',      // 歷史窗口 (Y: 必須更新)
        'sum5', 'sum20', 'sum60', 'SMA5', 'SMA20', 'SMA60', // 日 SMA 相關
        'EMA12', 'EMA26', 'DEM', 'DIF', 'OSC',              // 日 MACD 相關
        'RSV_hist_9', 'K_prev', 'D_prev', 'J_prev',         // 日 KDJ 相關
        'M_agg_json',                                       // 月線 OHLCV (Y: 必須更新，可能修正或新增)
        'M_current_month',                                  // 月線月份 (Y/N: 換月時 Y)
        'M_M05', 'M_M20', 'M_M60',                          // 月 SMA 相關
        'M_RSV', 'M_K', 'M_D', 'M_J',                       // 月 KDJ 相關
        'M_DIF', 'M_DEM', 'M_OSC', 'M_EMA12', 'M_EMA26'     // 月 MACD 相關
    ];
    // =======================================================
    
    let validationStatus = 'OK';
    let validationMessage = 'All critical fields updated.';
    
    // 1. 檢查流程控制關鍵欄位 (Critical 錯誤)
    if (!changedFields.includes('last_date_processed')) {
        // 流程日期未更新：致命錯誤，表示計算函式未正確執行
        validationStatus = 'CRITICAL_DATE_MISSED';
        validationMessage = 'CRITICAL: last_date_processed was NOT updated.';
    }
    
    // 2. 檢查關鍵指標是否至少有一個變動 (Warning 錯誤)
    // 排除 M_current_month：因為月中修正時，月份不會改變，這屬於正常情況。
    const fieldsToCheck = criticalFields.filter(f => f !== 'M_current_month');
    
    const missingUpdates = fieldsToCheck.filter(f => !changedFields.includes(f));
    
    if (missingUpdates.length > 0 && validationStatus === 'OK') {
        // Warning 級別：理論上這些欄位每日都會變動
        validationStatus = 'WARN_MISSING_KEY_UPDATE';
        validationMessage = `WARN: Missing updates for ${missingUpdates.length} key fields: ${missingUpdates.join(', ')}.`;
    }

    // *** 只有當狀態不是 'OK' 時才寫入 Log Sheet ***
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

