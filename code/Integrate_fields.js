/**
 * =================================================================
 * I. 系統配置 (CONFIG_Integrate_Fields)
 * -----------------------------------------------------------------
 * 在您實際運行前，請修改以下所有配置變數為您的真實值。
 * -----------------------------------------------------------------
 */
function CONFIG_Integrate_Fields() {
    const cfg =  CONFIG();
    return {
      // --- 輸出目標配置 ---
      OUTPUT_BOOK_ID: cfg.STOCKBOOK_ID, // 請替換為您要寫入的目標 Book ID
      OUTPUT_SHEET_NAME: 'StockInfo',
      
      // --- 輸入 Sheet 名稱配置 ---
      INDICATOR_SHEET_NAME: cfg.INDICATOR_CACHE_SHEET || 'Indicator_cache', // Indicator 所在 Sheet 名稱
      FINANCIAL_SHEET_NAME: cfg.FINCIAL_SHEET_NAME ||'Financial_catche', // Financial 所在 Sheet 名稱
      BACKTEST_SHEET_NAME: cfg.BACKTEST_SHEET_NAME ||'backtest_stats',   // Backtest 所在 Sheet 名稱
      
      // --- 外部資料路徑配置 (GAS 中需要自行實作讀取邏輯) ---
      // 這些路徑可能是 Google Drive 檔案 ID 或其他外部存取點
      ICLASS_CSV_PATH: 'YOUR_ICLASS_CSV_FILE_ID_OR_PATH',
      TODAY_MARKET_JSON_PATH: 'YOUR_TODAY_MARKET_JSON_FILE_ID_OR_PATH',
      
      // --- 外部資料欄位名稱配置 ---
      TODAY_MARKET_SID_COL: 'sid', // 今日市場資料中的股票代號欄位名
      TODAY_MARKET_VOLUME_COL: 'Volume', // 今日市場資料中的成交量欄位名
      TODAY_MARKET_OPEN_COL: 'Open',     // 今日市場資料中的開盤價欄位名
      
      // --- 關鍵結構欄位配置 ---
      INDICATOR_CLOSE_HISTORY_KEY: 'closeHistory_60', // 歷史收盤價陣列鍵
      INDICATOR_RSV_HIST_KEY: 'RSV_hist_9',           // RSV 歷史結構鍵
      INDICATOR_M_AGG_KEY: 'M_agg_json',              // 月聚合數據結構鍵
      
      // --- Backtest 策略名稱與指標名稱 (無需修改，已根據您的清單設定) ---
      BACKTEST_METRICS: ['# Trades', 'Win Rate [%]', 'Return [%]'],
    };
}
function CONFIG_Integrate_Fields_fun() {
    const cfg = CONFIG() ;
  return {
    CONFIG : cfg,

    recorded_date: null,
    COL: {
      'date': 1,
    }
  };
}

/**
 * =================================================================
 * II. 輔助函數 (Helper Functions)
 * -----------------------------------------------------------------
 */

/**
 * 抽象化函數：從目標 Booksheet 讀取資料。
 * @param {string} bookId - Book ID.
 * @param {string} sheetName - Sheet 名稱.
 * @returns {Array<Array<any>>} - 包含標頭的二維陣列資料.
 */

function readBooksheetData(bookId, sheetName) {

  try {
    const ss = SpreadsheetApp.openById(bookId);
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      throw new Error(`找不到 Sheet: ${sheetName}`);
    }
    const range = sheet.getDataRange();
    return range.getValues();
  } catch (e) {
    Logger.log(`讀取 Booksheet 錯誤: ${e.message}`);
    // 應返回一個空陣列或包含標頭的結構，以避免後續程式崩潰
    return []; 
  }
}
// row : the current row data array of the first record of the indicator sheet 
function getCurrentDateString() {
  const cfg_IF = CONFIG_Integrate_Fields();
  const cfg_fun = CONFIG_Integrate_Fields_fun() ;
  const cfg =  cfg_fun.CONFIG 
  const values = readBooksheetData(cfg.STOCKBOOK_ID, cfg_IF.INDICATOR_SHEET_NAME);
  const row1 = values[1]; // first data row 
  const dateColIndex = cfg_fun.COL.date ; // Convert to zero-based index
  const dateValue = row1[dateColIndex ]; // Adjust for zero-based index
  if(String(dateValue).trim().length != 8){
    throw new Error("日期格式錯誤，應為 yyyymmdd"+',但得到: '+ dateValue);
  }
  return String(dateValue);
}

/**
 * 抽象化函數：讀取外部 CSV 檔案並轉換為 sid 映射 Map
 * @param {string} path - 檔案路徑/ID
 * @returns {Map<string, string>} - {sid: {name: , iclass: } } 映射
 */
function getIClassMap() {
  const cfg_IF = CONFIG_Integrate_Fields();
  const cfg_fun = CONFIG_Integrate_Fields_fun() ;
  const cfg =  cfg_fun.CONFIG 
  const sheetName = cfg.COMPANY_SHEET_NAME;
  const ss = SpreadsheetApp.openById(cfg.STOCKBOOK_ID);
  const sh = ss.getSheetByName(sheetName);

  if (!sh) throw new Error("Sheet 不存在：" + sheetName);

  const range = sh.getDataRange().getValues();
  if (range.length < 2) return {};  // 沒資料

  const headers = range[0];   // 第一列標題
  const result = {};

  for (let i = 1; i < range.length; i++) {
    const row = range[i];
    const key = row[0];       // 第 0 欄 = sid

    if (key === "" || key === null) continue; // 忽略空白 Key

    const obj = {};

    for (let c = 1; c < headers.length; c++) {
      const fieldName = headers[c];
      if (fieldName === "" || fieldName == null) continue;

      obj[fieldName] = row[c];
    }

    result[key] = obj;
  }

  return result;

}

//csv to json
function transformStockObject(rawObj, fieldsStr) {
  const fields = fieldsStr.split(",");   // ["Date","Close","High","Low","Open","Volume"]
  const result = {};

  for (const sid in rawObj) {
    if (!rawObj[sid]) continue;

    const parts = rawObj[sid].split(",");   // 拆成陣列
    const obj = {};

    for (let i = 0; i < fields.length; i++) {
      obj[fields[i]] = parts[i];
    }

    result[sid] = obj;
  }

  return result;
}


/**
 * 抽象化函數：讀取今日市場 JSON 檔案並轉換為 sid 映射 Map
 * @param {string} path - 檔案路徑/ID
 * @returns {Map<string, Object>} - {sid: {Volume: x, Open: y, ...}} 映射
 */
function getTodayMarketMap() {
  // get recorded_date from sheet of indicator_cache ;

  const recorded_date = getCurrentDateString();
  // const path = 'recorded_date_clean.json'.replace('recorded_date', recorded_date);
  let cleanData = load_daily_json(recorded_date);
  if (! cleanData) {
    throw new Error(`無法讀取今日市場資料檔案: ${recorded_date}`);
  }
  const marketMap = transformStockObject(cleanData['jsonGoogle'], cleanData['fields']);


  return marketMap;
}


/**
 * 將 Backtest 資料從「長」格式轉換為「寬」格式的 Map (已改為 Object)。
 * @param {Array<Array<any>>} backtestData - 包含標頭的 Backtest Sheet 資料.
 * @returns {Object} - {sid: {KDJ_M_LUp__# Trades: x, ...}} 映射
 */
function getBacktestWideMap(backtestData) {
  if (backtestData.length < 2) return {}; // <--- 修正：返回 Object

  const headers = backtestData[0];
  const data = backtestData.slice(1);
  const sidIndex = headers.indexOf('sid');
  const strategyIndex = headers.indexOf('strategy'); 
  // 假設指標欄位為 'trades', 'win_rate', 'avg_return' (需在實際 Backtest Sheet 中確認)
  const tradesIndex = headers.indexOf('trades'); 
  const winRateIndex = headers.indexOf('win_rate');
  const returnIndex = headers.indexOf('avg_return');
  
  if (sidIndex === -1 || strategyIndex === -1) {
    throw new Error('Backtest Sheet 缺少 sid 或 strategy 欄位。');
  }

  const wideMap = {}; // <--- 修正：初始化為 Object

  data.forEach(row => {
    const sid = String(row[sidIndex]);
    const strategy = String(row[strategyIndex]);
    
    // 初始化或獲取該 sid 的寬表物件
    const metrics = wideMap[sid] || {}; // <--- 修正：使用 [sid] 查找

    // 依據您的欄位名稱格式，創建並賦值
    metrics[`${strategy}__# Trades`] = row[tradesIndex] || '';
    metrics[`${strategy}__Win Rate [%]`] = row[winRateIndex] || '';
    metrics[`${strategy}__Return [%]`] = row[returnIndex] || '';

    wideMap[sid] = metrics; // <--- 修正：使用 [sid] 賦值
  });
  
  Logger.log(`Backtest 扁平化完成，共 ${Object.keys(wideMap).length} 筆股票資料。`);
  return wideMap; // <--- 修正：返回 Object
}
/**
 * 將 Financial 資料轉換為 sid 映射 Object (原為 Map)。
 * @param {Array<Array<any>>} financialData - 包含標頭的 Financial Sheet 資料.
 * @returns {Object} - {sid: {本益比: x, ...}} 映射
 */
function getFinancialMap(financialData) {
  if (financialData.length < 2) return {}; // <--- 修正：返回 Object

  const headers = financialData[0];
  const data = financialData.slice(1);
  const sidIndex = headers.indexOf('sid');
  
  if (sidIndex === -1) {
    throw new Error('Financial Sheet 缺少 sid 欄位。');
  }

  const financialMap = {}; // <--- 修正：初始化為 Object

  data.forEach(row => {
    const sid = String(row[sidIndex]);
    
    const financialObj = {};
    headers.forEach((header, index) => {
      // 排除 sid 欄位，將其他欄位資料存入物件
      if (header !== 'sid') {
        financialObj[header] = row[index];
      }
    });
    
    // 假設 Financial 資料已去重，或只取最新一筆 (此處直接覆寫)
    financialMap[sid] = financialObj; // <--- 修正：使用 [sid] 賦值
  });
  
  Logger.log(`Financial 資料轉換為 Object，共 ${Object.keys(financialMap).length} 筆股票資料。`);
  return financialMap; // <--- 修正：返回 Object
}


/**
 * =================================================================
 * III. 主要整合函數 (Main Integration Function)
 * -----------------------------------------------------------------
 */

function ENTRY_integrateStockData() {
  const cfg = CONFIG_Integrate_Fields();
  const { OUTPUT_BOOK_ID, INDICATOR_SHEET_NAME, FINANCIAL_SHEET_NAME, BACKTEST_SHEET_NAME, TODAY_MARKET_JSON_PATH, ICLASS_CSV_PATH, OUTPUT_SHEET_NAME } = cfg;

  // 1. 定義最終欄位名稱 (必須嚴格匹配使用者提供的清單)
  // 將所有欄位名稱定義為一個陣列，方便順序化輸出
  const FINAL_HEADERS = [
    'sid', 'name', 'iclass', 'Date', 'Close', 'DIF<-0.1', 'V>1000', 'RSV<5.9', 'C>05', 'dn Trend', 'Volume', 'CRate', 'RSV', 'K', 'DIF', 'StateInfo', 'ProcessState', 'P0_1st K<20', 'P4_cross up', 'P6_cross down', 'MBP', 'link', '本益比', '股價淨值比', 'Open', 'High', 'Low', 'M05', 'M20', 'M60', 'D', 'J', 'DEM', 'OSC', 'long trend', 'short trend', '殖利率(%)', '月均價', '月均量', '每股稅後盈餘(元)EPS', 'ROE', '營益率', '本業收入比率', '季增率%', '年增率%',
    // Backtest 策略回測結果 (共 21 個策略 * 3 個指標 = 63 個欄位)
    'KDJ_M_LUp__# Trades', 'KDJ_M_LUp__Win Rate [%]', 'KDJ_M_LUp__Return [%]', 'KDJ_M_GUp__# Trades', 'KDJ_M_GUp__Win Rate [%]', 'KDJ_M_GUp__Return [%]', 'KDJ_D_LUp__# Trades', 'KDJ_D_LUp__Win Rate [%]', 'KDJ_D_LUp__Return [%]', 'KDJ_D_GUp__# Trades', 'KDJ_D_GUp__Win Rate [%]', 'KDJ_D_GUp__Return [%]', 'KDJ_M_LDn__# Trades', 'KDJ_M_LDn__Win Rate [%]', 'KDJ_M_LDn__Return [%]', 'rsv_M_LUp__# Trades', 'rsv_M_LUp__Win Rate [%]', 'rsv_M_LUp__Return [%]', 'rsv_M_GUp__# Trades', 'rsv_M_GUp__Win Rate [%]', 'rsv_M_GUp__Return [%]', 'BDT_M__# Trades', 'BDT_M__Win Rate [%]', 'BDT_M__Return [%]', 'KDJ_D_LDn__# Trades', 'KDJ_D_LDn__Win Rate [%]', 'KDJ_D_LDn__Return [%]', 'rsv_D_LUp__# Trades', 'rsv_D_LUp__Win Rate [%]', 'rsv_D_LUp__Return [%]', 'rsv_D_GUp__# Trades', 'rsv_D_GUp__Win Rate [%]', 'rsv_D_GUp__Return [%]', 'BDT_D__# Trades', 'BDT_D__Win Rate [%]', 'BDT_D__Return [%]', 'SMA_D__# Trades', 'SMA_D__Win Rate [%]', 'SMA_D__Return [%]', 'MACD_D__# Trades', 'MACD_D__Win Rate [%]', 'MACD_D__Return [%]', 'MACD_M__# Trades', 'MACD_M__Win Rate [%]', 'MACD_M__Return [%]',
    // 月指標 (共 22 個欄位)
    'M_Close', 'M_Volume', 'M_Open', 'M_High', 'M_Low', 'M_M05', 'M_M20', 'M_M60', 'M_K', 'M_RSV', 'M_D', 'M_J', 'M_DIF', 'M_DEM', 'M_OSC', 'M_DIF<-0.1', 'M_RSV<5.9', 'M_C>05', 'MSP', 'M_P0_1st K<20', 'M_P4_cross up', 'M_P6_cross down'
  ];
  
  let outputData = [FINAL_HEADERS]; // 輸出結果，第一列為標頭

  try {
    // 2. 讀取並處理輔助資料 (Map 結構)
    const iclassMap = getIClassMap();
    const todayMarketMap = getTodayMarketMap();
    
    const indicatorData = readBooksheetData(OUTPUT_BOOK_ID, INDICATOR_SHEET_NAME); // 假設所有 Sheet 都在同一個 Book ID
    const financialData = readBooksheetData(OUTPUT_BOOK_ID, FINANCIAL_SHEET_NAME);
    const backtestData = readBooksheetData(OUTPUT_BOOK_ID, BACKTEST_SHEET_NAME);
    
    // 建立 Financial Map (sid: {財報資料})
    const financialMap = getFinancialMap(financialData);
    
    // 建立 Backtest 寬表 Map (sid: {回測指標})
    const backtestWideMap = getBacktestWideMap(backtestData);

    // 3. 處理 Indicator 主表
    if (indicatorData.length < 2) {
      Logger.log("Indicator Sheet 為空或無資料。");
      return;
    }
    
    const indicatorHeaders = indicatorData[0];
    const indicatorBody = indicatorData.slice(1);
    
    // 建立一個 {欄位名: 索引} 的映射，方便查找
    const indicatorHeaderMap = new Map();
    indicatorHeaders.forEach((h, i) => indicatorHeaderMap.set(h, i));

    // 遍歷 Indicator 主表
    indicatorBody.forEach(row => {
      const rowObj = {};
      indicatorHeaders.forEach((h, i) => {
        rowObj[h] = row[i];
      });


      const sid = String(rowObj.sid);
      const outputRow = new Array(FINAL_HEADERS.length).fill(''); // 初始化輸出列

      // --- 核心資料處理與提取 ---
      
      // I. 今日價格與成交量提取 (複雜邏輯)
      const todayData = todayMarketMap[sid];
      
      // 1. Close, High, Low 提取 (從歷史陣列的最後一筆)
      let closeHistory, rsvHist,rsvs, mAggJson;
      try {
        // GAS 中需要將字串化的 JSON/陣列欄位轉換為 JS 物件
        closeHistory = JSON.parse(rowObj[cfg.INDICATOR_CLOSE_HISTORY_KEY] || '[]');
        rsvHist = JSON.parse(rowObj[cfg.INDICATOR_RSV_HIST_KEY] || '{}');
        if(rsvHist && Array.isArray(rsvHist.rsvs)){
          rsvs = rsvHist.rsvs;
        }
        mAggJson = JSON.parse(rowObj[cfg.INDICATOR_M_AGG_KEY] || '[]');
      } catch (e) {
        Logger.log(`SID ${sid} 資料解析錯誤: ${e.message}`);
        return; // 跳過此行
      }
      



      // 2. Volume & Open 條件式提取 (同邏輯: 優先今日總表，否則沿用前日整合/空白)
      let todayClose = rowObj.Close || '';
      let todayHigh = rowObj.High || '';
      let todayLow = rowObj.Low || '';
      let todayOpen = rowObj.Open || '';
      let todayVolume = rowObj.Volume || '';

      
      if (todayData) {
        // todayVolume = todayData[CONFIG_Integrate_Fields.TODAY_MARKET_VOLUME_COL] || '';
        // todayOpen = todayData[CONFIG_Integrate_Fields.TODAY_MARKET_OPEN_COL] || '';
        todayClose = todayData.Close ? todayData.Close : '';
        todayHigh = todayData.High ? todayData.High : '';
        todayLow = todayData.Low ? todayData.Low : '';      
        todayOpen = todayData.Open ? todayData.Open : '';
        todayVolume = todayData.Volume ? todayData.Volume : '';
   
      } 

      const dateStr = String(rowObj['last_date_processed']);
      const K_val = rowObj['K_prev'] || '';
      const D_val = rowObj['D_prev'] || '';
      const J_val = rowObj['J_prev'] || '';
      // 從 RSV_hist 結構中提取最新 RSV 值
      let latestRSV = '';
      if (rsvs && rsvs.length > 0) {
        latestRSV = rsvs[rsvs.length - 1] || '';
      }
      // get CRate from Close history
      let CRate = ''; 
      if (closeHistory.length >= 3 ) {
        const close_today = parseFloat(closeHistory[closeHistory.length -1]);
        const close_yesterday = parseFloat(closeHistory[closeHistory.length -2]);
        CRate = (((close_today - close_yesterday)/close_yesterday)*100).toFixed(2);
      }
      // get V>1000 from Volume
      let V_1000 = '';  
      if (todayVolume !== '' && !isNaN(todayVolume)) {
        V_1000 = (parseFloat(todayVolume)*1000 > 1000) ? 1 : 0;
      }
      // get M05	M20	M60 from rowObj , SMA5	SMA20	SMA60
      let M05 = rowObj['SMA5'] || '';
      let M20 = rowObj['SMA20'] || '';
      let M60 = rowObj['SMA60'] || '';


      // 3. get M_Close	M_Volume	M_Open	M_High	M_Low from mAggJson
      let M_Close = '';
      let M_High = '';
      let M_Low = '';
      let M_Open = '';
      let mVolume = '';
      if (mAggJson.length > 0) {
        const latestMAgg = mAggJson[mAggJson.length - 1];
        M_Close = latestMAgg.close || '';
        M_High = latestMAgg.high || '';
        M_Low = latestMAgg.low || '';
        M_Open = latestMAgg.open || '';
        mVolume = latestMAgg.volume || '';
      }
      // get 月均價	月均量
      let monthlyAvgPrice = '';
      let monthlyAvgVolume = '';    
      if (mAggJson.length >= 5) {
        let sumPrice = 0;
        let sumVolume = 0;  
        for (let i = mAggJson.length - 5; i < mAggJson.length; i++) {
          sumPrice += parseFloat(mAggJson[i].close) || 0;
          sumVolume += parseFloat(mAggJson[i].volume) || 0;
        } 
        monthlyAvgPrice = (sumPrice / 5).toFixed(2);
        monthlyAvgVolume = (sumVolume / 5).toFixed(0);
      }
      //get link
      const link = `https://tw.stock.yahoo.com/q/ta?s=${sid}`;

      
      // II. 資料查找與合併

      const financialMetrics = financialMap[sid] || {};     // <--- 修正：使用 [sid] 查找 Object
      const backtestMetrics = backtestWideMap[sid] || {};   // <--- 修正：使用 [sid] 查找 Object
      
      // 提取 iclassMap 返回物件中的 name 和 iclass
      const iclassData = iclassMap[sid] || {};             // <--- 修正：使用 [sid] 查找 Object
      const stockName = iclassData.name || rowObj.name || ''; // 優先使用 iclassMap 的 name，否則使用 Indicator 的 name
      const stockIclass = iclassData.iclass || '';         // 提取 iclass      


      // III. 構建最終輸出列 (按 FINAL_HEADERS 順序)
      FINAL_HEADERS.forEach((header, index) => {
        let value = '';
        
        // 1. 基本/技術/月指標 (直接從 rowObj 中取值，或使用提取的值)
        if (indicatorHeaderMap.has(header)) {
          value = rowObj[header];
        }else if (header === 'name') {      // <--- 修正：插入 name 欄位的取值
          value = stockName;
        } else if (header === 'iclass') {
          value = stockIclass;
        } else if (header === 'Close') {
          value = todayClose;
        } else if (header === 'High') {
          value = todayHigh;
        } else if (header === 'Low') {
          value = todayLow;
        } else if (header === 'Volume') {
          value = todayVolume;
        } else if (header === 'Open') {
          value = todayOpen;
        } else if (header === 'M_Volume') {
          value = mVolume;
        } else if (header === 'CRate') {
          value = CRate;
        } else if (header === 'RSV') {
          value = latestRSV;
        } else if (header === 'K') {
          value = K_val;
        } else if (header === 'D') {
          value = D_val;
        } else if (header === 'J') {
          value = J_val;
        } else if (header === 'M05') {
          value = M05;
        } else if (header === 'M20') {
          value = M20;
        } else if (header === 'M60') {
          value = M60;
        } else if (header === 'M_Close') {
          value = M_Close;
        } else if (header === 'M_High') {
          value = M_High;
        } else if (header === 'M_Low') {
          value = M_Low;
        } else if (header === 'M_Open') {
          value = M_Open;
        } else if (header === '月均價') {
          value = monthlyAvgPrice;
        } else if (header === '月均量') {
          value = monthlyAvgVolume;
        } else if (header === 'link') {
          value = link;
        }else if (header === 'Date') {
          value = dateStr;
        }else if (header === 'V>1000') {
          value = V_1000;
        }
        
        // 2. 財務類欄位
        else if (financialMetrics.hasOwnProperty(header)) {
          value = financialMetrics[header];
        }
        
        // 3. 回測類欄位 (以 "__# Trades" 等結尾)
        else if (header.includes('__')) {

          let normalizedHeader = header;

          // 只有 rsv 開頭的小寫才需要轉成大寫 RSV
          if (/^rsv_/i.test(header)) {
            normalizedHeader = header.replace(/^rsv_/, 'RSV_');
          }

          value = backtestMetrics[normalizedHeader] ?? '';
        }

        outputRow[index] = value;
      });

      outputData.push(outputRow);
    });
    
    // 4. 寫入結果
    const ss = SpreadsheetApp.openById(OUTPUT_BOOK_ID);
    let sheet = ss.getSheetByName(OUTPUT_SHEET_NAME);
    
    // 如果 Sheet 不存在，則創建它
    if (!sheet) {
      sheet = ss.insertSheet(OUTPUT_SHEET_NAME);
    }
    
    // 清空舊資料
    sheet.clearContents();
    
    // 寫入新資料
    const range = sheet.getRange(1, 1, outputData.length, outputData[0].length);
    range.setValues(outputData);
    
    Logger.log(`整合完成！共寫入 ${outputData.length - 1} 筆資料到 Sheet: ${OUTPUT_SHEET_NAME}`);

  } catch (e) {
    Logger.log(`主要整合函數執行失敗: ${e.message}`);
    SpreadsheetApp.getUi().alert(`資料整合失敗: ${e.message}`);
  }
  // release trigger by self
  cleanUpTriggers('ENTRY_integrateStockData')
}