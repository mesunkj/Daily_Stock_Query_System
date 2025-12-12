// --- 假設這是 CONFIG_daily_increment() 函數的部分內容 ---
function CONFIG_daily_increment() {
    const g_cfg = CONFIG();
    const COL = { 
        // 核心指標 (舊 COL)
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
        // 決策欄位 (新增 COL)
        "C>05" : 33, "DIF<-0.1" : 34, "RSV<5.9" : 35, "dn Trend" : 36, "short trend" : 37, "long trend" : 38,
        "P0_1st K<20" : 39, "P4_cross up" : 40, "P6_cross down" : 41, 
        "MBP" : 42, "MSP" : 43, "StateInfo" : 44, "ProcessState" : 45, 
        "M_C>05" : 46, "M_DIF<-0.1" : 47, "M_RSV<5.9" : 48, "M_MBP" : 49, "M_MSP" : 50,
        "M_P4_cross up" : 51, "M_P6_cross down" : 52, 
        "Trend" : 53, "Momentum" : 54, 
        "ProcessState_prev" : 55, "OSC_prev" : 56 , "open_trades_json": 57,
        "need_recalc_flag": 58,
        "last_error_msg": 59,
        "meta_json": 60
        // ... 其他欄位
    };

    const cfg = {
        // === A. 專案與環境配置 ===
        TESBOOK_ID : "1HqpXIozzri4EeN7aEGUDwElmiy63nV9jeH1SePKSMdI",
        STOCKBOOK_ID: g_cfg.STOCKBOOK_ID,                           // Google Sheet ID
        LOG_SHEET: g_cfg.LOG_SHEET,                                 // 系統日誌 (Log) Sheet 名稱
        INDICATOR_CACHE_SHEET: "indicator_cache",         // 指標快取 (主數據) Sheet 名稱
        RECALC_QUEUE_SHEET: "recalc_queue",              // 重算隊列 (待外部修復) Sheet 名稱
        DRIVE_CLEAN_DIR_ID: "1D0pTmpRWKIo1HcpM0sq2Cp17VdLC_zfE",                    // 存放 Clean Data 檔案的 Drive Folder ID
        HISTORY_FOLDER_NAME: g_cfg.HISTORY_FOLDER_NAME,               // 存放 Clean Data 檔案的 Drive Folder 名稱


        // === B. 流程控制與防禦配置 ===
        MAX_BLOCK_ROWS: 100,                              // GAS 一次處理的最大行數（批次寫入單位）
        TIME_LIMIT_MS: 60 * 1000,                         // GAS 執行時間安全邊際 (20 秒)，用於觸發中途接力
        RETRY_EXTERNAL_COUNT: 3,                          // 外部重試 (Fetch API 失敗) 最大次數
        RETRY_EXTERNAL_DELAY_MINS: 4,                    // 外部重試等待時間 (分鐘)
        ALERT_EMAIL:g_cfg.ALERT_EMAIL,                      // 接收所有警報的 Email
        RECALC_QUEUE_THRESHOLD: 50,                       // 重算隊列數量警報閾值 (超過此數需人工/Python介入)


        COL: COL,
        // ... 其他配置

        DECISION_MAPPER: {
            // A. 今日指標 (T): 來自計算後的 oldRow (最新值)
            TODAY_METRICS: {
                // KDJ & MACD (K/D/J 用 K_prev/D_prev/J_prev 的索引，因為它被最新的值覆蓋了)
                K: { index: COL.K_prev, isJson: false }, 
                D: { index: COL.D_prev, isJson: false }, 
                J: { index: COL.J_prev, isJson: false }, 
                OSC: { index: COL.OSC, isJson: false },
                DIF: { index: COL.DIF, isJson: false },
                DEM: { index: COL.DEM, isJson: false },
                // MA (M05=SMA5)
                M05: { index: COL.SMA5, isJson: false }, 
                M20: { index: COL.SMA20, isJson: false },
                M60: { index: COL.SMA60, isJson: false },
                // 月線
                M_K: { index: COL.M_K, isJson: false },
                M_D: { index: COL.M_D, isJson: false },
                M_DIF: { index: COL.M_DIF, isJson: false },
                M_M05: { index: COL.M_M05, isJson: false },
                M_M20: { index: COL.M_M20, isJson: false },
                M_RSV: { index: COL.M_RSV, isJson: false },
                // 特殊值: 需解析 JSON
                Close: { index: COL.closeHistory_60, isJson: true, path: 'array.at(-1)' }, 
                RSV: { index: COL.RSV_hist_9, isJson: true, path: "json.rsvs.at(-1)" }, 
                M_Close: { index: COL.M_agg_json, isJson: true, path: "array.at(-1).close" }
            },
            // B. 歷史狀態 (H): 來自原始 row (昨日值)
            HISTORY_DECISIONS: {
                K_prev: { index: COL.K_prev }, // 昨日 K
                D_prev: { index: COL.D_prev }, // 昨日 D
                J_prev: { index: COL.J_prev }, // 昨日 J
                OSC_prev: { index: COL.OSC_prev },
                ProcessState_prev: { index: COL.ProcessState_prev },
                M_K_prev: { index: COL.M_K },  // 昨日月線 K
                M_D_prev: { index: COL.M_D }   // 昨日月線 D
            },
            // C. 輸出映射 (OUTPUT): 決策結果寫回 oldRow 的位置
            OUTPUT_FIELDS: {
                // 基本信號
                C_gt_M05: { colIndex: COL["C>05"] }, DIF_lt_neg01: { colIndex: COL["DIF<-0.1"] }, RSV_lt_59: { colIndex: COL["RSV<5.9"] }, 
                dn_Trend: { colIndex: COL["dn Trend"] }, short_trend: { colIndex: COL["short trend"] }, long_trend: { colIndex: COL["long trend"] },
                P0_1st_K_lt_20: { colIndex: COL["P0_1st K<20"] }, P4_cross_up: { colIndex: COL["P4_cross up"] }, P6_cross_down: { colIndex: COL["P6_cross down"] },
                // 決策與狀態
                MBP: { colIndex: COL.MBP }, MSP: { colIndex: COL.MSP }, StateInfo: { colIndex: COL.StateInfo }, ProcessState: { colIndex: COL.ProcessState },
                Trend: { colIndex: COL.Trend }, Momentum: { colIndex: COL.Momentum }, 
                // 月線決策
                M_C_gt_M05: { colIndex: COL["M_C>05"] }, M_DIF_lt_neg01: { colIndex: COL["M_DIF<-0.1"] }, M_RSV_lt_59: { colIndex: COL["M_RSV<5.9"] },
                M_MBP: { colIndex: COL.M_MBP }, M_MSP: { colIndex: COL.M_MSP },
                M_P4_cross_up: { colIndex: COL["M_P4_cross up"] }, M_P6_cross_down: { colIndex: COL["M_P6_cross down"] },
                // 供下一週期使用的歷史值 (寫回 oldRow，在下一週期成為 row)
                ProcessState_prev: { colIndex: COL.ProcessState_prev },
                OSC_prev: { colIndex: COL.OSC_prev }
            }
        }
    };
    return cfg;
}