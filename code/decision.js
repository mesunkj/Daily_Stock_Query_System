
// decision.js
//prepare decision fields for a single stock based on today's metrics and historical decisions
//list of decision fields to be calculated:
//P0_1st_K_lt_20, P4_cross_up, P6_cross_down, Trend, Momentum, StateInfo, ProcessState, MBP, MSP, M_P4_cross_up, M_P6_cross_down, M_MBP, M_MSP, dn_Trend, short_trend, long_trend   
function inital_H() {
    ProcessState_prev='W'; //初始狀態為等待    
    OSC_prev= 0.0;          //初始OSC值為0 
    // const row_D = [];    row_D.length = DECISION_COL.length; //決策欄位
    const row_D = Array(DECISION_COL.length).fill("");

    row_D[DECISION_COL.ProcessState_prev] = ProcessState_prev;
    row_D[DECISION_COL.OSC_prev] = OSC_prev;


    return row_D;
}
function combine_required_decision_props(row_T,row_H,row_D) {
    const cfg = CONFIG_daily_increment()
    const INDICATOR_COL = cfg.COL;
    const DECISION_COL = cfg.DECISION_COL;
    // const required_H_props = [
    //     'K_prev', 'D_prev', 'J_prev', 'ProcessState_prev', 'OSC_prev', 'M_K_prev', 'M_D_prev'   
    // ];
    // const required_T_props = [
    //     'Close', 'M05', 'DIF', 'RSV', 'M_Close', 'M_M05', 'M_DIF', 'M_RSV',
    //     'K', 'D', 'J', 'M20', 'M60', 'M_M20', 'OSC', 'M_K', 'M_D', 'DEM'
    // ];
    const required_H_props = {
    K_prev: 'K_prev',
    D_prev: 'D_prev',
    J_prev: 'J_prev',
    ProcessState_prev: 'ProcessState_prev',
    OSC_prev: 'OSC_prev',
    M_K_prev: 'M_K_prev',
    M_D_prev: 'M_D_prev'
    };

    const required_T_props = {
    Close: 'Close',
    M05: 'M05',
    DIF: 'DIF',
    RSV: 'RSV',
    M_Close: 'M_Close',
    M_M05: 'M_M05',
    M_DIF: 'M_DIF',
    M_RSV: 'M_RSV',
    K: 'K',
    D: 'D',
    J: 'J',
    M20: 'M20',
    M60: 'M60',
    M_M20: 'M_M20',
    OSC: 'OSC',
    M_K: 'M_K',
    M_D: 'M_D',
    DEM: 'DEM'
    };

    const D_combined_required_props = {};
    D_combined_required_props[required_H_props.K_prev] = row_H[INDICATOR_COL.K_prev];
    D_combined_required_props[required_H_props.D_prev] = row_H[INDICATOR_COL.D_prev];
    D_combined_required_props[required_H_props.J_prev] = row_H[INDICATOR_COL.J_prev];
    D_combined_required_props[required_H_props.ProcessState_prev] = row_D[DECISION_COL.ProcessState_prev];
    D_combined_required_props[required_H_props.OSC_prev] = row_D[DECISION_COL.OSC_prev];
    D_combined_required_props[required_H_props.M_K_prev] = row_H[INDICATOR_COL.M_K];
    D_combined_required_props[required_H_props.M_D_prev] = row_H[INDICATOR_COL.M_D];




    const T_props_mapping = {};
    const close = JSON.parse(row_T[INDICATOR_COL.closeHistory_60]).at(-1); //假設Close是歷史收盤價的最後一個值
    const m_close = JSON.parse(row_T[INDICATOR_COL.M_agg_json]).at(-1).close; //假設M_Close是歷史月線收盤價的最後一個值
    T_props_mapping[required_T_props.Close] = close;
    T_props_mapping[required_T_props.M05] = row_T[INDICATOR_COL.SMA5];
    T_props_mapping[required_T_props.DIF] = row_T[INDICATOR_COL.DIF];
    T_props_mapping[required_T_props.RSV] = JSON.parse(row_T[INDICATOR_COL.RSV_hist_9])['rsvs'].at(-1); //假設RSV是歷史RSV的最後一個值
    T_props_mapping[required_T_props.M_Close] = m_close;
    T_props_mapping[required_T_props.M_M05] = row_T[INDICATOR_COL.M_M05];
    T_props_mapping[required_T_props.M_DIF] = row_T[INDICATOR_COL.M_DIF];
    T_props_mapping[required_T_props.M_RSV] = row_T[INDICATOR_COL.M_RSV];
    T_props_mapping[required_T_props.K] = row_T[INDICATOR_COL.K_prev];
    T_props_mapping[required_T_props.D] = row_T[INDICATOR_COL.D_prev];
    T_props_mapping[required_T_props.J] = row_T[INDICATOR_COL.J_prev];
    T_props_mapping[required_T_props.M20] = row_T[INDICATOR_COL.SMA20];
    T_props_mapping[required_T_props.M60] = row_T[INDICATOR_COL.SMA60];
    T_props_mapping[required_T_props.M_M20] = row_T[INDICATOR_COL.M_M20];
    T_props_mapping[required_T_props.OSC] = row_T[INDICATOR_COL.OSC];
    T_props_mapping[required_T_props.M_K] = row_T[INDICATOR_COL.M_K];
    T_props_mapping[required_T_props.M_D] = row_T[INDICATOR_COL.M_D];
    T_props_mapping[required_T_props.DEM] = row_T[INDICATOR_COL.DEM];








    return {D_combined_required_props, T_props_mapping};
}
/**
 * 將決策物件 (key-value) 轉換為依據索引排列的陣列。
 *
 * @param {Object} obj_Decision - 包含決策結果的物件 (例如: {C_gt_M05: true, DIF_lt_neg01: false, ...})
 * @param {Object} DECISION_COL_compute - 定義欄位名稱與對應陣列索引的參考物件 (例如: DECISION_COL_PLUS_2)
 * @returns {Array} 依據索引排列的決策值陣列。
 */
function convert_OBJ_toArray(obj_Decision) {
    // 1. 獲取 DECISION_COL_compute 的屬性數量作為目標陣列的長度
    const arrayLength = Object.keys(DECISION_COL_compute).length;

    // 2. 初始化陣列
    const D_Arr = new Array(arrayLength);

    // 3. 遍歷 DECISION_COL_compute 的 entries
    //    const [key, index]：key 是欄位名稱，index 是該欄位在目標陣列中的位置。
    for (const [key, index] of Object.entries(DECISION_COL_compute)) {
        // 4. 將 obj_Decision 中對應 key 的值，填入 D_Arr 中對應的 index 位置
        //    使用 index < arrayLength 進行檢查，確保索引在陣列範圍內（可選，但推薦）
        if (index < arrayLength) {
            D_Arr[index] = obj_Decision[key];
        } else {
             // 可以選擇性地輸出錯誤或警告，如果索引超出預期長度
             console.warn(`索引 ${index} 超出預期陣列長度 ${arrayLength}。`);
        }
    }

    return D_Arr;
}

//read today's metrics and historical decisions from input objects
function readMetricsAndDecisions() {
    const bookID = '19YvOKaC7oDsChS3xfHglNFi1DZRXUm0zbNqXUVXqNrA'; // replace with your actual book ID
    const indicatorSheetName_T = 'Indicator_Cache_T';
    const indicatorSheetName_H = 'Indicator_Cache_H';
    const decisionSheetName = 'Decision_Cache';
    const indicatorSheet_T = SpreadsheetApp.openById(bookID).getSheetByName(indicatorSheetName_T);
    const indicatorSheet_H = SpreadsheetApp.openById(bookID).getSheetByName(indicatorSheetName_H);
    const decisionSheet = SpreadsheetApp.openById(bookID).getSheetByName(decisionSheetName);
    const indicatorData_T = indicatorSheet_T.getDataRange().getValues();
    const indicatorData_H = indicatorSheet_H.getDataRange().getValues();
    const decisionData = decisionSheet.getDataRange().getValues();  
    const i = 1; //假設只處理第一行數據（不包括標題行）
    const row_T = indicatorData_T[i];
    const row_H = indicatorData_H[i] ;
    const row_D_init = inital_H()
    const row_D = decisionData[i]==undefined ? inital_H() : decisionData[i]; //如果Decision Cache沒有資料，則初始化
    return {row_T, row_H, row_D, row_D_init};
}
function test_data() {
    const today = '20251202';
    const sid = '1101';
    const row_D_new = Entry_update_Decision(today);
    //write back to Decision Cache sheet for testing
    const bookID = '19YvOKaC7oDsChS3xfHglNFi1DZRXUm0zbNqXUVXqNrA'; // replace with your actual book ID
    const decisionSheetName = 'Decision_Cache';
    const decisionSheet = SpreadsheetApp.openById(bookID).getSheetByName(decisionSheetName);
    decisionSheet.getRange(2, 1, 1, row_D_new.length).setValues([row_D_new]);
    Logger.log('Updated Decision Cache Row: ' + sid);
}
function Entry_update_Decision(today, row_T=undefined, row_H=undefined, row_D=undefined) {
    const cfg = CONFIG_daily_increment();

    // 步驟 1: 宣告所有需要的變數，並使用傳入的參數值進行初始化。
    let data_T = row_T;
    let data_H = row_H;
    let data_D = row_D;
    let data_D_init = undefined;

    if(data_T === undefined || data_H === undefined || data_D === undefined){
        //for testing only
        
        // 步驟 2: 讀取數據到一個新的 const 變數。
        const readData = readMetricsAndDecisions();
        
        // 步驟 3 (關鍵修正): 使用傳統的點操作符，將 readData 的屬性值
        //           賦值給函數頂層宣告的 let 變數。
        data_T      = readData.row_T; // 這裡將是新的第 181 行（或附近）
        data_H      = readData.row_H;
        data_D      = readData.row_D;
        data_D_init = readData.row_D_init;
    };
    row_T = data_T;
    row_H = data_H;
    row_D = data_D;
    const row_D_init = data_D_init;
    Logger.log('Today Metrics Row: ' + row_T.length);
    Logger.log('History Decisions Row: ' + row_H.length);
    Logger.log('Decision Cache Row: ' + row_D.length + "  : "+ row_D);

    const reCheckP = validate_all_used_cols_in_decision(row_T, row_H, row_D)
    const sid = row_T[cfg.COL.sid]
    let row_D_new = [...row_D]
    if(!reCheckP.ok){
      //write log
      writeLog('Decision update', 'INITIAL_FAIL', today+"_"+sid, 'SKIP', reCheckP.msg);
      //write old decision into 

      Logger.log(`fail to update ${sid}in decision daily`)

      
    }else{
      const { T: todayMetrics, H_D: historyDecisions } = reCheckP;
      const obj_Decision = ProcessSingleStockDecisions(todayMetrics, historyDecisions)
      row_D_new = convert_OBJ_toArray(obj_Decision)
    }
    return row_D_new;    
}

function validate_all_used_cols_in_decision(row_T, row_H, row_D) {
    const cfg = CONFIG_daily_increment()
    const INDICATOR_COL = cfg.COL;


    const T = row_T; // todayMetrics object
    const H = row_H; // historyDecisions object
    const D = row_D; // todayDecisions object
    //combined history properties used in decision calculation    
    const {D_combined_required_props, T_props_mapping} = combine_required_decision_props(row_T,row_H,row_D);


    const missing_T_cols = [];
    const missing_H_D_combined_cols = [];

    // Validate T.* properties
    const required_T_props = [
        'Close', 'M05', 'DIF', 'RSV', 'M_Close', 'M_M05', 'M_DIF', 'M_RSV',
        'K', 'D', 'J', 'M20', 'M60', 'M_M20', 'OSC', 'M_K', 'M_D', 'DEM'
    ];
    required_T_props.forEach(prop => {
        if (T_props_mapping[prop] === undefined) {
            missing_T_cols.push(prop);
        }
    });

    // Validate H_D_combined* properties
    const required_H_D_combined_props = [
        'K_prev', 'D_prev', 'J_prev', 'ProcessState_prev', 'OSC_prev', 'M_K_prev', 'M_D_prev'
    ];
    required_H_D_combined_props.forEach(prop => {
        if (D_combined_required_props[prop] === undefined) {
            missing_H_D_combined_cols.push(prop);
        }
    });
    let msgErr = ''
    if (missing_T_cols.length > 0) {
      msgErr = 'Missing Today Metrics (T.*) columns: ' + missing_T_cols.join(', ')

        
    } else {    
        Logger.log('All required Today Metrics (T.*) columns are present.');
    }
    if (missing_H_D_combined_cols.length > 0) {
      msgErr = msgErr + 'Missing History Decisions (H.*) combined columns: ' + missing_H_D_combined_cols.join(', ')

    } else {    
        Logger.log('All required History Decisions (H.*) combined columns are present.');
    }
    if(missing_H_D_combined_cols.length > 0 || missing_T_cols.length > 0 ){
        Logger.log(msgErr);
        return { ok: false, msg: msgErr };
    }else{
      return { ok: true, msg: msgErr , H_D: required_H_D_combined_props, T: T_props_mapping};
    }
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
    decisions.M_RSV_lt_59 = (T.M_RSV < 5.9) ? 1 : 0;
    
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

// --- 1. 用戶提供的 CONFIG 欄位對應 ---



const DECISION_COL = {
    SID: 0, last_date_processed: 1, 
    'C>05': 2, 'DIF<-0.1': 3, 'RSV<5.9': 4, 'dn Trend': 5, 'short trend': 6, 'long trend': 7, 
    'P0_1st K<20': 8, 'P4_cross up': 9, 'P6_cross down': 10, 
    MBP: 11, MSP: 12, 
    StateInfo: 13, ProcessState: 14, 
    'M_C>05': 15, 'M_DIF<-0.1': 16, 'M_RSV<5.9': 17, 
    M_MBP: 18, M_MSP: 19, 'M_P4_cross up': 20, 'M_P6_cross down': 21, 
    Trend: 22, Momentum: 23, 
    // 關鍵狀態記憶輸出位置
    ProcessState_prev: 24, // 這是 ProcessState_prev 在 Decision Cache 的位置
    OSC_prev: 25,          // 這是 OSC_prev 在 Decision Cache 的位置
};

const DECISION_COL_compute = {
    SID: 0, 
    last_date_processed: 1, 
    C_gt_M05: 2, 
    DIF_lt_neg01: 3, 
    RSV_lt_59: 4, 
    dn_Trend: 5, 
    short_trend: 6, 
    long_trend: 7, 
    P0_1st_K_lt_20: 8, 
    P4_cross_up: 9, 
    P6_cross_down: 10, 
    MBP: 11, 
    MSP: 12, 
    StateInfo: 13, 
    ProcessState: 14, 
    M_C_gt_M05: 15, 
    M_DIF_lt_neg01: 16, 
    M_RSV_lt_59: 17, 
    M_MBP: 18, 
    M_MSP: 19, 
    M_P4_cross_up: 20, 
    M_P6_cross_down: 21, 
    Trend: 22, 
    Momentum: 23, 
    // 關鍵狀態記憶輸出位置
    ProcessState_prev: 24, // 這是 ProcessState_prev 在 Decision Cache 的位置
    OSC_prev: 25,          // 這是 OSC_prev 在 Decision Cache 的位置
};



// --- 2. 模擬 Indicator Cache 數據 ---

// T0: 假設 KDJ 跌入超賣區，但無交叉
const T0_K_Val = 18.0; 
const T0_D_Val = 22.0;
const T0_J_Val = 12.0;
const T0_K_PREV_Val = 25.0; // K從25跌到18
const T0_D_PREV_Val = 22.0; 

// T1: 假設 KDJ 在超賣區黃金交叉
const T1_K_Val = 28.0; 
const T1_D_Val = 25.0;
const T1_J_Val = 34.0;
const T1_K_PREV_Val = T0_K_Val; // 昨日的 K = 18.0
const T1_D_PREV_Val = T0_D_Val; // 昨日的 D = 22.0

// const T0_DATE = '20251201';
// const T1_DATE = '20251202';

// const INDICATOR_CACHE_DATA = {
//     [T0_DATE]: ['1101', T0_DATE, '', '', 0, 0, 0, 22.0, 22.5, 23.0, 0, 0, 0, 0.1, 0.04, 0, T0_K_PREV_Val, T0_D_PREV_Val, 0, 0, 0, 0, 0, 0, 10.0, T0_K_Val, T0_D_Val, T0_J_Val, 0, 0, 0, 0, 0,JSON.parse (MOCK_CLOSE_60_STR),JSON.parse( MOCK_RSV_9_STR),JSON.parse( MOCK_M_AGG_JSON_STR)],

//     [T1_DATE]: ['1101', T1_DATE, '', '', 0, 0, 0, 22.8, 22.5, 23.0, 0, 0, 0, 0.2, 0.06, 0, T1_K_PREV_Val, T1_D_PREV_Val, 0, 0, 0, 0, 0, 0, 15.0, T1_K_Val, T1_D_Val, T1_J_Val, 0, 0, 0, 0, 0,JSON.parse (MOCK_CLOSE_60_STR),JSON.parse( MOCK_RSV_9_STR),JSON.parse( MOCK_M_AGG_JSON_STR)],
// };

// --- 模擬兩日 Indicator Cache 數據 (SID=1101) ---

const T0_DATE = '20251201';
const T1_DATE = '20251202';
const T2_DATE = '20251203';

const INDICATOR_CACHE_DATA = {
    // ----------------------------------------------------------------------------------------------------------------------------------------------------------
    // Day 1 (T0, 20251201): KDJ 跌破 20 (P0 啟動)。
    // ----------------------------------------------------------------------------------------------------------------------------------------------------------
    [T0_DATE]: [
        '1101', T0_DATE, '', '', 0, 0, 0, 
        // 索引 7-9: SMA5, SMA20, SMA60 (同時 SMA5 也是 Close 的近似值)
        22.5, 22.0, 21.5, // 7-9: SMA5/Close=22.5, SMA20=22.0, SMA60=21.5 (上升趨勢, U)
        0, 0, 0, 0.1, 0.04, 0, // 10-15 (DIF=0.1, OSC=0.04)
        // KDJ 歷史 (T-1) -> K_PREV: 25.0, D_PREV: 22.0
        25.0, 22.0, 26.0, 
        // 月線 KDJ (T) -> M_K=18.0, M_D=20.0 (今日 K/D)
        0, 0, 0, 0,0,0, 18.0, 19.9, 12.0, // 19-27 (M_K=18.0, M_D=20.0, M_J=12.0)
        // 月線其他
        0.05, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, // 28-43
    ],
    // ----------------------------------------------------------------------------------------------------------------------------------------------------------
    // Day 2 (T1, 20251202): KDJ 黃金交叉 (P4 觸發)。
    // ----------------------------------------------------------------------------------------------------------------------------------------------------------
    [T1_DATE]: [
        '1101', T1_DATE, '', '', 0, 0, 0, 
        // 索引 7-9: SMA5, SMA20, SMA60
        22.8, 22.5, 22.0, // 7-9: SMA5/Close=22.8, SMA20=22.5, SMA60=22.0 (上升趨勢, U)
        0, 0, 0, 0.2, 0.06, 0, // 10-15 (DIF=0.2, OSC=0.06)
        // KDJ 歷史 (T-1) -> K_PREV: 18.0, D_PREV: 20.0 (使用 T0 的今日值)
        18.0, 20.0, 12.0, 
        // 月線 KDJ (T) -> M_K=28.0, M_D=25.0 (今日 K/D)
        0, 0, 50, 48, 0, 0, 28.0, 25.0, 34.0, // 19-27 (M_K=28.0, M_D=25.0, M_J=34.0)
        // 月線其他
        0.08,0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, // 28-43
    ],
    [T2_DATE]: [
        '1101', T2_DATE, '', '', 0, 0, 0, 
        // 索引 7-9: SMA5, SMA20, SMA60
        22.8, 22.5, 22.0, // 7-9: SMA5/Close=22.8, SMA20=22.5, SMA60=22.0 (上升趨勢, U)
        0, 0, 0, 0.2, 0.06, 0, // 10-15 (DIF=0.2, OSC=0.06)
        // KDJ 歷史 (T-1) -> K_PREV: 18.0, D_PREV: 20.0 (使用 T0 的今日值)
        85.0, 75.0, 60.0, 
        // 月線 KDJ (T) -> M_K=28.0, M_D=25.0 (今日 K/D)
        0, 0, 50, 48, 0, 0, 65.0, 81.0, 55.0, // 19-27 (M_K=28.0, M_D=25.0, M_J=34.0)
        // 月線其他
        0.08,0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, // 28-43
    ],    
};

// --- 3. 調整 INDICATOR_COL 配置 (新增 Close) ---

// const INDICATOR_COL = {
//     // ... (其他欄位保持不變)
//     SMA5: 7, SMA20: 8, SMA60: 9,
//     CLOSE: 7, // <--- 新增 Close，索引與 SMA5 相同 (或其他您指定的位置)
//     // ... (其他欄位保持不變)
//     K_PREV: 16, D_PREV: 17, J_PREV: 18, 
//     M_K: 25, M_D: 26, 
// };
const INDICATOR_COL = {
    // [日線指標 - SMA 相關]
    SMA5: 7, SMA20: 8, SMA60: 9,
    CLOSE: 7, // 假設 Close 索引與 SMA5 相同

    // [日線指標 - MACD 相關]
    DIF: 13, 
    OSC: 14, // <--- 修正：在此處明確宣告 OSC 的索引位置為 14

    // [日線指標 - KDJ 相關]
    K_PREV: 16, D_PREV: 17, J_PREV: 18, 

    // [月線指標]
    M_K: 25, M_D: 26, M_J:27,
    M_M05: 21, M_M20: 22, // 確保月線均線也被宣告
};

// --- 3. Run Test Simulation 執行 (代碼與邏輯保持不變) ---

/*
 * RunTestSimulation 函數將會使用上面的 INDICATOR_CACHE_DATA 進行計算。
 * * 預期結果確認：
 * T0 (20251201):
 * - K: 18.0, D: 20.0 (K < 20, K < D)
 * - 流程狀態: P0_1st_K_lt_20 = 1, ProcessState -> 'P0'
 * * T1 (20251202):
 * - H.ProcessState_prev: 'P0'
 * - K: 28.0, D: 25.0 (K > D, 黃金交叉)
 * - P4_cross_up: 1
 * - StateInfo: '上升回檔' (因為 SMA5 > SMA20 > SMA60)
 * - 流程狀態: P4_cross_up=1 且 ProcessState_prev='P0' -> ProcessState -> 'P4'
 * - 決策: MBP = 1 (P4 且來自 P0 且趨勢良好)
 * */
// [RunTestSimulation 函數主體與輔助函數已在前面提供，此處不再重複]


// --- 3. 核心輔助函數 (根據新的 COL 結構調整) ---

// --- 4. 調整輔助函數 ---

/**
 * 輔助函數：將 Array 數據映射到 Object，供 ProcessSingleStockDecisions 使用。
 */
function mapIndicatorArrayToMetricsObject(row, cols) {
    const metrics = {};
    
    // Day Metrics
    metrics.K = row[cols.M_K];      // KDJ 值
    metrics.D = row[cols.M_D];
    metrics.J = row[cols.M_J];
    
    metrics.OSC = row[cols.OSC];
    metrics.DIF = row[cols.DIF];
    
    metrics.M05 = row[cols.SMA5];
    metrics.M20 = row[cols.SMA20];
    metrics.M60 = row[cols.SMA60];
    
    // metrics.Close 的賦值
    metrics.Close = row[cols.CLOSE]; // <--- 確保 Close 被正確賦值
    
    // Month Metrics (以及其他指標...)
    metrics.M_K = row[cols.M_K];
    metrics.M_D = row[cols.M_D];
    // ... (省略其他月線和歷史指標的賦值，邏輯與前一版本相同)

    // 歷史值 (K_prev, D_prev)
    metrics.K_PREV = row[cols.K_PREV];
    metrics.D_PREV = row[cols.D_PREV];
    metrics.J_PREV = row[cols.J_PREV];
    
    // Dummy values for required inputs (if missing in cache)
    metrics.RSV = metrics.K; metrics.M_Close = metrics.M_K;
    metrics.M_M05 = metrics.M_K; metrics.M_M20 = metrics.M_D; // 趨勢判斷需要
    metrics.M_K_prev = metrics.M_K; metrics.M_D_prev = metrics.M_D; // 歷史需要

    return metrics;
}


/**
 * 輔助函數：將決策結果 Object 寫回到 Array 中對應的位置。
 */
function updateArrayWithDecisions(row, decisions, cols, date) {
    row[cols.last_date_processed] = date; // 更新處理日期

    // 寫入所有決策欄位 (使用字串鍵名進行 Array 索引更新)
    for (const key in cols) {
        if (decisions[key] !== undefined) {
             row[cols[key]] = decisions[key];
        }
    }
    return row;
}

// --- 4. 運行模擬主程式 ---

function RunTestSimulation() {
    Logger.log("--- 決策系統 Run Test 開始 (基於用戶 COL 結構) ---");
    
    // 模擬 Decision Cache 的儲存空間 (Array of Arrays)
    let decisionCacheArray = []; 
    
    // ----------------------------------------------------
    // Day 1 執行 (初始化/ Decision Cache 為空)
    // ----------------------------------------------------
    const T0_Array = INDICATOR_CACHE_DATA[T0_DATE];
    let oldRow_T0 = []; oldRow_T0.length = 30; // 模擬 Decision Cache 行 (初始化為空)
    
    const T0_Metrics = mapIndicatorArrayToMetricsObject(T0_Array,  INDICATOR_COL);
    
    // 初始化 H0 (使用 T0 的值作為 _prev)
    const H0_Decisions = {
        ProcessState_prev: 'W', 
        OSC_prev: T0_Metrics.OSC, 
        K_prev: T0_Metrics.K_PREV, D_prev: T0_Metrics.D_PREV, J_prev: T0_Metrics.J_PREV,
        M_K_prev: T0_Metrics.M_K, M_D_prev: T0_Metrics.M_D,
    };
    
    const decisions_T0 = ProcessSingleStockDecisions(T0_Metrics, H0_Decisions);
    const oldRow_T0_updated = updateArrayWithDecisions(oldRow_T0, decisions_T0, DECISION_COL, T0_DATE);
    
    // 寫入 Decision Cache
    decisionCacheArray.push(oldRow_T0_updated);
    Logger.log( "decisionCacheArray: "+decisionCacheArray )
    
    Logger.log(`T0 (${T0_DATE}): K/D=${T0_Metrics.K}/${T0_Metrics.D}. P0信號: ${decisions_T0['P0_1st_K_lt_20']}`);
    Logger.log(`T0 結論: PState=${decisions_T0.ProcessState}, MBP=${decisions_T0.MBP}, PState_next=${decisions_T0.ProcessState_prev}`);
    
    
    // ----------------------------------------------------
    // Day 2 執行 (增量計算/ Decision Cache 讀取 T0 狀態)
    // ----------------------------------------------------
    const T1_Array = INDICATOR_CACHE_DATA[T1_DATE];
    let oldRow_T1 = ['1101', T1_DATE]; oldRow_T1.length = 30;

    const T1_Metrics = mapIndicatorArrayToMetricsObject(T1_Array, INDICATOR_COL);
    
    // 從昨天的結果 Array 中讀取歷史狀態 (ProcessState_prev 和 OSC_prev)
    const H1_Decisions = {
        ProcessState_prev: oldRow_T0_updated[DECISION_COL.ProcessState_prev], // 'P0'
        OSC_prev: oldRow_T0_updated[DECISION_COL.OSC_prev], // 0.04
        
        // KDJ 歷史值從 T1 Array 中讀取 (T1 Array 包含了 T0 的 K/D/J)
        K_prev: T1_Metrics.K_PREV, D_prev: T1_Metrics.D_PREV, J_prev: T1_Metrics.J_PREV,
        M_K_prev: T1_Metrics.M_K_prev, M_D_prev: T1_Metrics.M_D_prev,
    };

    const decisions_T1 = ProcessSingleStockDecisions(T1_Metrics, H1_Decisions);
    const oldRow_T1_updated = updateArrayWithDecisions(oldRow_T1, decisions_T1, DECISION_COL, T1_DATE);

    // 更新 Decision Cache
    decisionCacheArray[0] = oldRow_T1_updated; // 模擬覆蓋寫回
    
    Logger.log(`\nT1 (${T1_DATE}): K/D=${T1_Metrics.K}/${T1_Metrics.D}. P4信號: ${decisions_T1['P4_cross_up']}`);
    Logger.log(`T1 結論: PState=${decisions_T1.ProcessState}, MBP=${decisions_T1.MBP}, PState_next=${decisions_T1.ProcessState_prev}`);



    // ----------------------------------------------------
    // Day 3 執行 (增量計算/ Decision Cache 讀取 T2 狀態)
    // ----------------------------------------------------
    const T2_Array = INDICATOR_CACHE_DATA[T2_DATE];
    let oldRow_T2 = ['1101', T2_DATE]; oldRow_T2.length = 30;

    const T2_Metrics = mapIndicatorArrayToMetricsObject(T2_Array, INDICATOR_COL);
    
    // 從昨天的結果 Array 中讀取歷史狀態 (ProcessState_prev 和 OSC_prev)
    const H2_Decisions = {
        ProcessState_prev: oldRow_T1_updated[DECISION_COL.ProcessState_prev], // 'P0'
        OSC_prev: oldRow_T1_updated[DECISION_COL.OSC_prev], // 0.04
        
        // KDJ 歷史值從 T1 Array 中讀取 (T1 Array 包含了 T0 的 K/D/J)
        K_prev: T2_Metrics.K_PREV, D_prev: T2_Metrics.D_PREV, J_prev: T2_Metrics.J_PREV,
        M_K_prev:T2_Metrics.M_K, M_D_prev:T2_Metrics.M_D,
    };

    const decisions_T2 = ProcessSingleStockDecisions(T2_Metrics, H2_Decisions);
    const oldRow_T2_updated = updateArrayWithDecisions(oldRow_T2, decisions_T2, DECISION_COL, T2_DATE);

    // 更新 Decision Cache
    decisionCacheArray[0] = oldRow_T2_updated; // 模擬覆蓋寫回
    
    Logger.log(`\nT2 (${T2_DATE}): K/D=${T2_Metrics.K}/${T2_Metrics.D}. P6信號: ${decisions_T2['P6_cross_down']}`);
    Logger.log(`T2 結論: PState=${decisions_T2.ProcessState}, MSP=${decisions_T2.MSP}, PState_next=${decisions_T2.ProcessState_prev}`);
    
    Logger.log("--- 決策系統 Run Test 完成 ---");
    // (主程式：最後執行 setValues(decisionCacheArray))
}

