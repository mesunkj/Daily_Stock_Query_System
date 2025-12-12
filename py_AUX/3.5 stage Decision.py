# import json
# import pandas as pd
# from datetime import datetime, timezone
# from collections import defaultdict
# import numpy as np

# # UTC / datetime / defaultdict / json / pandas 已經在您的環境中
# # 為了程式碼的完整性，這裡定義必要的常數和模擬函數
# UTC = timezone.utc

# ============================================
# 核心決策邏輯與常數 (已在前面步驟確認)
# ============================================

# DECISION_COL: 欄位索引 (用於輸出到陣列時使用)
DECISION_COL = {
    'SID': 0, 'last_date_processed': 1,
    'C>05': 2, 'DIF<-0.1': 3, 'RSV<5.9': 4, 'dn Trend': 5, 'short trend': 6, 'long trend': 7,
    'P0_1st K<20': 8, 'P4_cross up': 9, 'P6_cross down': 10,
    'MBP': 11, 'MSP': 12,
    'StateInfo': 13, 'ProcessState': 14,
    'M_C>05': 15, 'M_DIF<-0.1': 16, 'M_RSV<5.9': 17,
    'M_MBP': 18, 'M_MSP': 19, 'M_P4_cross up': 20, 'M_P6_cross down': 21,
    'Trend': 22, 'Momentum': 23,
    'ProcessState_prev': 24, 
    'OSC_prev': 25,
}

# 註：這裡的 ProcessSingleStockDecisions 函數必須使用中括號 [] 命名法來確保與 DECISION_COL 一致。

def ProcessSingleStockDecisions(todayMetrics, historyDecisions):
    """核心決策函數：接收 T 和 H，輸出 D"""
    
    T = todayMetrics        # 今日指標 (Today)
    H = historyDecisions    # 歷史狀態 (History/Yesterday)
    
    # 初始化今日決策結果，**使用中括號 Key 確保與 DECISION_COL 完全一致**
    decisions = {}
    
    # 由於 Python 中沒有 switch/case，使用 if/elif 實現 FSM 邏輯
    def fsm_transition(H_state, decisions_temp, T_metrics):
        next_state = H_state
        K_gt_50 = (T_metrics['K'] is not None and T_metrics['K'] > 50)

        # W (Wait) 狀態轉移
        if H_state == 'W':
            if decisions_temp['P0_1st K<20'] == 1: next_state = 'P0'
            elif decisions_temp['P4_cross up'] == 1: next_state = 'P4'
            elif decisions_temp['P6_cross down'] == 1: next_state = 'P6'
        
        # P0 (Oversold Accumulation) 狀態轉移
        elif H_state == 'P0':
            if decisions_temp['P4_cross up'] == 1: next_state = 'P4'
            elif K_gt_50: next_state = 'W'
            elif decisions_temp['P6_cross down'] == 1: next_state = 'P6'
            
        # P4 (Buy Cycle/Holding) 狀態轉移
        elif H_state == 'P4':
            if decisions_temp['P6_cross down'] == 1: next_state = 'P6'
            # (月線賣出點 M_MSP 條件被放在外部 MSP 計算)
        
        # P6 (Sell Cycle/Clearance) 狀態轉移
        elif H_state == 'P6':
            if decisions_temp['P0_1st K<20'] == 1: next_state = 'P0'
            elif K_gt_50: next_state = 'W'
        
        return next_state if next_state else 'W'
    
    # --- 1. 計算所有基礎信號 ---
    
    # 1.1 日線原始單一條件基礎指標
    decisions['C>05'] = 1 if T['Close'] and T['M05'] and T['Close'] > T['M05'] else 0
    decisions['DIF<-0.1'] = 1 if T['DIF'] and T['DIF'] < -0.1 else 0
    decisions['RSV<5.9'] = 1 if T['RSV'] and T['RSV'] < 5.9 else 0
    
    # 1.2 月線原始單一條件基礎指標
    decisions['M_C>05'] = 1 if T['M_Close'] and T['M_M05'] and T['M_Close'] > T['M_M05'] else 0
    decisions['M_DIF<-0.1'] = 1 if T['M_DIF'] and T['M_DIF'] < -0.1 else 0
    decisions['M_RSV<5.9'] = 1 if T['M_RSV'] and T['M_RSV'] < 5.9 else 0
    
    # 1.3 日線 KDJ 交叉 (P0, P4, P6)
    isP0Trigger = (H['K_prev'] >= 20) and (T['K'] is not None and T['K'] < 20)
    decisions['P0_1st K<20'] = 1 if isP0Trigger and H['ProcessState_prev'] != 'P0' else 0
    
    decisions['P4_cross up'] = 1 if (H['K_prev'] <= H['D_prev']) and (T['K'] is not None and T['D'] is not None and T['K'] > T['D']) else 0
    decisions['P6_cross down'] = 1 if (H['K_prev'] >= H['D_prev']) and (T['K'] is not None and T['D'] is not None and T['K'] < T['D']) else 0
    
    # 1.4 月線 KDJ 交叉 (M_P4, M_P6)
    decisions['M_P4_cross up'] = 1 if (H['M_K_prev'] <= H['M_D_prev']) and (T['M_K'] is not None and T['M_D'] is not None and T['M_K'] > T['M_D']) else 0
    decisions['M_P6_cross down'] = 1 if (H['M_K_prev'] >= H['M_D_prev']) and (T['M_K'] is not None and T['M_D'] is not None and T['M_K'] < T['M_D']) else 0

    # --- 2. 計算趨勢 (Trend) 與動能 (Momentum) ---
    
    isMAsBullish = (T['M05'] > T['M20']) and (T['M20'] > T['M60'])
    isMAsBearish = (T['M05'] < T['M20']) and (T['M20'] < T['M60'])
    isM_MAsBullish = (T['M_M05'] > T['M_M20']) # 假設月線只看 M05 > M20
    
    if isMAsBullish and isM_MAsBullish: trend = 'U'
    elif isMAsBearish and (not isM_MAsBullish): trend = 'D'
    else: trend = 'C'
    decisions['Trend'] = trend
    
    momentum = 'A' if T['OSC'] is not None and H['OSC_prev'] is not None and T['OSC'] > H['OSC_prev'] else 'E'
    decisions['Momentum'] = momentum
    
    # 2.1 StateInfo 最終複合分類
    if trend == 'U': stateInfo = '強勢上漲' if momentum == 'A' else '上升回檔'
    elif trend == 'C': stateInfo = '盤整向上突破' if momentum == 'A' else '中性盤整'
    else: stateInfo = '弱勢反彈' if momentum == 'A' else '加速下跌'
    decisions['StateInfo'] = stateInfo
    
    # 2.2 dn Trend / short trend / long trend
    dn_trend_cond = (T['DIF'] < 0) or (T['DIF'] < T['DEM']) or (T['M05'] < T['M60']) or (T['M05'] < T['M20']) or ((T['M05'] < T['M20']) and (T['M20'] < T['M60']))
    decisions['dn Trend'] = 1 if dn_trend_cond else 0
    
    trendDec = 'Up trend' if isMAsBullish else ('Down trend' if isMAsBearish else 'pan trend')
    decisions['short trend'] = trendDec
    decisions['long trend'] = trendDec # 假設邏輯與 short trend 相同
    
    # --- 3. FSM 狀態轉移 (ProcessState) ---
    decisions['ProcessState'] = fsm_transition(H['ProcessState_prev'], decisions, T)
    
    # --- 4. 計算最終決策指標 (MBP, MSP, 月線決策) ---
    
    # 4.1 月線決策 (M_MBP, M_MSP)
    decisions['M_MBP'] = 1 if (decisions['M_P4_cross up'] == 1) and (T['M_K'] < 50) else 0
    decisions['M_MSP'] = 1 if (decisions['M_P6_cross down'] == 1) and (T['M_K'] > 50) else 0

    # 4.2 日線買入點 (MBP)
    isGoodTrendForBuy = (decisions['StateInfo'] == '強勢上漲') or (decisions['StateInfo'] == '盤整向上突破')
    isP0ToP4Transition = (H['ProcessState_prev'] == 'P0') and (decisions['ProcessState'] == 'P4')
    
    # 採用優化邏輯：P0->P4轉移 + 有利趨勢 (P4_cross up 條件被包含在 isP0ToP4Transition 轉移條件中)
    decisions['MBP'] = 1 if isP0ToP4Transition and isGoodTrendForBuy else 0
    
    # 4.3 日線賣出點 (MSP)
    isAccelDowntrend = (decisions['StateInfo'] == '加速下跌')
    decisions['MSP'] = 1 if (decisions['P6_cross down'] == 1) or (decisions['M_MSP'] == 1) or isAccelDowntrend else 0
    
    # --- 5. 準備明日所需歷史值 ---
    
    # 這是 D_today 自身的 K/D/M_K/M_D/OSC/ProcessState_prev 欄位，它儲存的是用於下一天的狀態
    decisions['ProcessState_prev'] = decisions['ProcessState']
    decisions['OSC_prev'] = T['OSC']
    
    # 確保儲存今天的日期 (方便檢查)
    decisions['last_date_processed'] = T.get('last_date_processed')
    
    return decisions
# ============================================
# 🎯 最小兩步決策流水線 (解決您的痛點)
# ============================================

def merge_metrics(T_day, T_month):
    """將日線和月線指標合併到一個 TodayMetrics (T) 物件中"""
    T = T_day.copy()
    T.update(T_month)
    # T 必須包含 ProcessSingleStockDecisions 內所有引用的 Key
    T['Close'] = T_day.get('Close')
    return T

def create_initial_history():
    """建立安全初始狀態 H_init (用於歷史缺失時的第一天計算)"""
    return {
        'K_prev': 50.0, 'D_prev': 50.0, 'J_prev': 50.0, 
        'OSC_prev': 0.0, 
        'ProcessState_prev': 'W', # 預設為等待狀態
        'M_K_prev': 50.0, 'M_D_prev': 50.0,
    }

def calculate_two_day_decisions(sid, full_history_list):
    """
    主要流水線：計算倒數兩天的決策結果 (D_prev 和 D_today)
    Input:
        sid (str): 股票代號
        full_history_list (list): 完整的 K 棒歷史數據，包含今天
    Output:
        D_prev (dict): 昨日的決策結果 (或 None)
        D_today (dict): 今天的決策結果
    """
    
    # 1. 檢查數據量
    if len(full_history_list) < 2:
        # 數據量不足，只能從初始狀態開始計算今天的結果
        T_today_day = compute_indicators_for_sid(sid, full_history_list)
        T_today_month = monthly_initializer(full_history_list)
        T_today = merge_metrics(T_today_day, T_today_month)
        D_today = ProcessSingleStockDecisions(T_today, create_initial_history())
        return None, D_today
        
    # --- 2. 第一步: 計算昨日決策 (D_prev) ---
    
    history_minus_one = full_history_list[:-1]
    
    # T_prev: 昨日的指標
    T_prev_day = compute_indicators_for_sid(sid, history_minus_one)
    T_prev_month = monthly_initializer(history_minus_one)
    T_prev = merge_metrics(T_prev_day, T_prev_month)
    
    # D_prev: 昨日的決策結果 (必須使用 H_init，因為前一天的狀態已丟失)
    H_init = create_initial_history()
    D_prev = ProcessSingleStockDecisions(T_prev, H_init)

    # --- 3. 第二步: 計算今日決策 (D_today) ---
    
    # H_today: 今日計算所需的歷史狀態 (從 D_prev 提取)
    H_today = {
        # 提取 T_prev 的 KDJ 值作為 H_today 的 K_prev/D_prev (必須是前一天的指標值)
        'K_prev': T_prev.get('K', 50.0), 
        'D_prev': T_prev.get('D', 50.0), 
        'J_prev': T_prev.get('J', 50.0),
        
        # 提取 D_prev 的記憶欄位
        'OSC_prev': D_prev.get('OSC_prev', 0.0),
        'ProcessState_prev': D_prev.get('ProcessState_prev', 'W'),
        
        # 提取 T_prev 的月線 KDJ 值作為 H_today 的月線 K_prev/D_prev
        'M_K_prev': T_prev.get('M_K', 50.0), 
        'M_D_prev': T_prev.get('M_D', 50.0),
    }

    # T_today: 今天的指標
    T_today_day = compute_indicators_for_sid(sid, full_history_list)
    T_today_month = monthly_initializer(full_history_list)
    T_today = merge_metrics(T_today_day, T_today_month)

    # D_today: 今天的最終決策
    D_today = ProcessSingleStockDecisions(T_today, H_today)
    
    return D_prev, D_today
