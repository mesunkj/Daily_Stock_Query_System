


/**
 * 財務指標更新主函數。
 * 負責從 TWSE 下載資料、處理並寫入指定的 Google Sheet 工作表。
 */
function updateFinancialData() {
  const cfg = CONFIG();
  // --- 設定區塊 ---
  const TWSE_URL = cfg.FINCIAL_TWSE_URL;
  const WORKSHEET_NAME = cfg.FINCIAL_SHEET_NAME; 
  const today =  Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd');
  
  // 所有需要的財務指標欄位 (包括需要預留空白的)
  const REQUIRED_COLUMNS = [
    '更新日期',
    'sid', 
    'name', 
    '殖利率(%)', 
    '本益比', 
    '股價淨值比', 
    '每股稅後盈餘(元)EPS', 
    'ROE', 
    '營益率', 
    '本業收入比率', 
    '季增率%', 
    '年增率%'
  ];
  
  // TWSE 原始 CSV 欄位名稱映射
  const TWSE_MAPPING = {
    'sid' : '股票代號' ,
    'name' : '股票名稱',
    '殖利率(%)': '殖利率(%)',
    '本益比': '本益比',
    '股價淨值比': '股價淨值比'
  };

  // --- 設定區塊結束 ---

  try {
    const ss = SpreadsheetApp.openById( cfg.STOCKBOOK_ID);
    let sheet = ss.getSheetByName(cfg.FINCIAL_SHEET_NAME);
    
    // 如果工作表不存在，則創建一個新的
    if (!sheet) {
      sheet = ss.insertSheet(cfg.FINCIAL_SHEET_NAME);
      Logger.log(`工作表 '${cfg.FINCIAL_SHEET_NAME}' 已建立。`);
    }

    // 1. 下載 TWSE 資料
    // const response = UrlFetchApp.fetch(TWSE_URL);
    // const csvData = response.getContentText();

    let csvData = null;
    const options = {
            // 確保自動跟隨任何重導向 (如 307)
            'followRedirects': true, 
            // 這樣如果發生錯誤 (如 307)，我們仍然可以讀取回應
            'muteHttpExceptions': true 
          };    
          
    // 【強化機制】: 重試下載三次，每次等待 10 秒
    for (let attempt = 1; attempt <= cfg.FINACIAL_MAX_RETRY; attempt++) {
      Logger.log(`嘗試下載 TWSE 資料 (第 ${attempt} 次)...`);
        // 1. 下載 TWSE 資料
        const response = UrlFetchApp.fetch(cfg.FINCIAL_TWSE_URL,options);
        const statusCode = response.getResponseCode();

        if (statusCode === 200 ) {
          csvData = response.getContentText();
          // 檢查內容是否為空或無效 (例如只有標頭)
          if (csvData && csvData.length > 50) { 
              Logger.log("資料下載成功。");
              break; // 成功，跳出重試迴圈
          } 
        } else{
            if (attempt === cfg.FINACIAL_MAX_RETRY) {
                Logger.log(`下載失敗，HTTP 狀態碼: ${statusCode}。已達最大重試次數 (${cfg.FINACIAL_MAX_RETRY})，停止重試。`);
                throw new Error(`下載失敗，HTTP 狀態碼: ${statusCode}。已達最大重試次數 (${cfg.FINACIAL_MAX_RETRY})，停止重試。`);
            }
            Logger.log(`下載失敗，HTTP 狀態碼: ${statusCode}。等待 ${cfg.FINACIAL_RETRY_DELAY_MS/1000} 秒後重試...`);
            Utilities.sleep(cfg.FINACIAL_RETRY_DELAY_MS) // 10 秒
        }
    }

    // 2. 解析 CSV
    // GAS 的 Utilities.parseCsv 比 pandas 簡單，需要自行處理標頭
    const rawData = Utilities.parseCsv(csvData);

    // 原始 CSV 的第一行是標題，我們取出作為參考
    const csvHeader = rawData[0].map(h => h.trim());
    const csvContent = rawData.slice(1); // 實際資料
    const twseData = [];
    const updateTime = Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'yyyy/MM/dd HH:mm:ss');

    // 3. 資料轉換和清洗
    csvContent.forEach(row => {
      let newRow = {};
      let finalRow = [];
      
      // 讀取 TWSE 提供的欄位
      csvHeader.forEach((header, index) => {
        newRow[header] = row[index] ? row[index].trim().replace('--', '') : ''; // 移除空格並替換 '--' 為空
      });

      // 構建最終的資料行
      REQUIRED_COLUMNS.forEach(col => {
        let value = '';
        if (col === '更新日期') {
          value = updateTime;
        } else if (TWSE_MAPPING.hasOwnProperty(col)) {
          // 從 TWSE 資料中取值
          value = newRow[TWSE_MAPPING[col]] || '';
        } else {
          // 預留欄位 (EPS, ROE 等) 保持空白
          value = ''; 
        }
        finalRow.push(value);
      });
      twseData.push(finalRow);
    });

    // 4. 寫入 Google Sheet
    if (twseData.length > 0) {
      // 準備寫入的數據 (標題 + 內容)
      const dataToWrite = [REQUIRED_COLUMNS].concat(twseData);
      
      // 寫入數據
      sheet.clear(); // 清空舊資料
      sheet.getRange(1, 1, dataToWrite.length, dataToWrite[0].length).setValues(dataToWrite);
      Logger.log(`成功更新 ${twseData.length} 筆資料到工作表 '${WORKSHEET_NAME}'。`);
      writeLog('FINNACIAL', 'UPDATE', today, 'SUCCESS', `成功更新 ${twseData.length} 筆資料到工作表 '${WORKSHEET_NAME}'。`);

    } else {
      Logger.log("下載或處理資料失敗，沒有資料寫入。");
      writeLog('FINNACIAL', 'UPDATE', today, 'FAIL', "下載或處理資料失敗，沒有資料寫入。");
    }

  } catch (e) {
    Logger.log("更新財務指標時發生錯誤: " + e.toString());
    writeLog('FINNACIAL', 'UPDATE', today, 'CRITIAL ERROR', "更新財務指標時發生錯誤: " + e.toString());
  }
}

/**
 * 判斷指定日期是否為工作日 (非週末)。
 * @param {Date} date 要檢查的日期物件。
 * @return {boolean} 如果是工作日 (週一到週五) 則為 true。
 */
function isWorkday(date) {
  const day = date.getDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  return day !== 0 && day !== 6; // 不是週日 (0) 且不是週六 (6)
}

/**
 * 檢查是否為每月的第一個工作日。
 * @param {Date} date 要檢查的日期物件。
 * @return {boolean} 如果是每月的第一個工作日則為 true。
 */
function isFirstWorkdayOfMonth(date) {
  if (!isWorkday(date)) {
    return false;
  }
  
  const today = date.getDate();
  if (today === 1) {
    return true; // 如果 1 號就是工作日，那它就是第一個工作日
  }

  // 檢查從 1 號到今天之間是否有其他工作日
  for (let i = 1; i < today; i++) {
    const prevDate = new Date(date.getFullYear(), date.getMonth(), i);
    if (isWorkday(prevDate)) {
      return false; // 如果在今天之前找到了另一個工作日，則今天不是第一個工作日
    }
  }

  return true; // 只有今天是一個工作日，且之前所有日期都不是工作日 (即週末)，才是第一個工作日
}

/**
 * GAS 排程入口點：用於判斷是否滿足執行條件。
 */
function FNACIAL_ENTRY() {
  const today = new Date();
  const dayOfWeek = today.getDay(); // 1 = Monday
  
  const shouldRunWeekly = (dayOfWeek === 1); // 週一執行
  const shouldRunMonthly = isFirstWorkdayOfMonth(today); // 每月第一個工作日執行

  if (shouldRunWeekly || shouldRunMonthly) {
    Logger.log("滿足排程條件 (週一或每月第一個工作日)，開始執行數據更新...");
    writeLog('FINNACIAL', 'UPDATE', today, 'START', '');
    updateFinancialData();
  } else {
    Logger.log("不滿足排程條件，跳過執行。");
  }
}