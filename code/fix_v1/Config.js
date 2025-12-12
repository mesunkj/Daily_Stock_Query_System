// CONFIGURATION_daily_increment.js
/**
 * 系統配置檔案：定義環境變量、流程控制參數及資料表欄位索引。
 * [重要]：所有 COL 欄位索引必須與 Google Sheet 'indicator_cache' 的欄位順序完全一致！
 */
function CONFIG_daily_increment() {
  const cfg = CONFIG();
  return {
    // === A. 專案與環境配置 ===
    STOCKBOOK_ID: cfg.STOCKBOOK_ID,                           // Google Sheet ID
    LOG_SHEET: cfg.LOG_SHEET,                                 // 系統日誌 (Log) Sheet 名稱
    INDICATOR_CACHE_SHEET: "indicator_cache",         // 指標快取 (主數據) Sheet 名稱
    RECALC_QUEUE_SHEET: "recalc_queue",              // 重算隊列 (待外部修復) Sheet 名稱
    DRIVE_CLEAN_DIR_ID: "1D0pTmpRWKIo1HcpM0sq2Cp17VdLC_zfE",                    // 存放 Clean Data 檔案的 Drive Folder ID
    HISTORY_FOLDER_NAME: cfg.HISTORY_FOLDER_NAME,               // 存放 Clean Data 檔案的 Drive Folder 名稱


    // === B. 流程控制與防禦配置 ===
    MAX_BLOCK_ROWS: 100,                              // GAS 一次處理的最大行數（批次寫入單位）
    TIME_LIMIT_MS: 60 * 1000,                         // GAS 執行時間安全邊際 (20 秒)，用於觸發中途接力
    RETRY_EXTERNAL_COUNT: 3,                          // 外部重試 (Fetch API 失敗) 最大次數
    RETRY_EXTERNAL_DELAY_MINS: 10,                    // 外部重試等待時間 (分鐘)
    ALERT_EMAIL:cfg.ALERT_EMAIL,                      // 接收所有警報的 Email
    RECALC_QUEUE_THRESHOLD: 50,                       // 重算隊列數量警報閾值 (超過此數需人工/Python介入)

    // === C. 欄位索引配置 (COL: Column Index) ===
    COL: {
        "sid" : 0 ,                               // 股票代碼 (唯一識別碼)
        "last_date_processed" : 1 ,               // 最近一次成功處理的日期 (YYYYMMDD) - 流程控制點
        "last_data_hash" : 2 ,                    // closeHistory_60 的 MD5 Hash - 資料指紋/完整性檢查
        "closeHistory_60" : 3 ,                   // 最近 60 日收盤價歷史 (JSON 陣列)
        // [日線指標 - 簡單移動平均 SMA 相關]
        "sum5" : 4 , 
        "sum20" : 5 , 
        "sum60" : 6 , 
        "SMA5" : 7 , 
        "SMA20" : 8 , 
        "SMA60" : 9 , 
        // [日線指標 - 指數移動平均 MACD 相關]
        "EMA12" : 10 , 
        "EMA26" : 11 , 
        "DEM" : 12 , 
        "DIF" : 13 , 
        "OSC" : 14 , 
        // [日線指標 - 隨機指標 KDJ 相關]
        "RSV_hist_9" : 15 ,                       // 9日高低價歷史與 RSV (JSON 陣列)
        "K_prev" : 16 ,                           // 前一日 K 值
        "D_prev" : 17 ,                           // 前一日 D 值
        "J_prev" : 18 ,                           // 前一日 J 值
        // [月線指標 - 月度聚合與指標]
        "M_current_month" : 19 ,                  // 當前聚合月份 (YYYY-MM)
        "M_agg_json" : 20 ,                       // 月線 OHLCV 歷史 (JSON 陣列)
        "M_M05" : 21 ,                            // 月線 5 日 SMA
        "M_M20" : 22 , 
        "M_M60" : 23 , 
        "M_RSV" : 24 , 
        "M_K" : 25 , 
        "M_D" : 26 , 
        "M_J" : 27 , 
        "M_DIF" : 28 , 
        "M_DEM" : 29 , 
        "M_OSC" : 30 , 
        "M_EMA12" : 31 , 
        "M_EMA26" : 32 , 
        // [Metadata / 外部系統欄位]
        "P0_first_date" : 33 ,
        "P4_last_date" : 34 ,
        "P6_last_date" : 35 ,
        "last_StateInfo" : 36 ,
        "last_ProcessState" : 37 ,
        "MBP_flag" : 38 ,
        "MSP_flag" : 39 ,
        "open_trades_json" : 40 ,
        "need_recalc_flag" : 41 ,                 // 增量計算失敗標記 (TRUE: 需 Python 重算)
        "last_error_msg" : 42 ,                   // 最近一次的錯誤訊息
        "meta_json" : 43                          // 系統中繼資料 (例如：生成時間戳)
    }
  };
}