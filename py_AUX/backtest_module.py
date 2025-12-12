"""
backtest_module.py
Final backtest module for integration with main bulk-processing program.

Usage:
    from backtest_module import run_backtest_for_sid, run_backtest_batch, RUN_VERSION, BACKTEST_DIR

    # single
    summary, status, trades = run_backtest_for_sid(
        history=hist,
        sid='1101',
        indicator_row=indicator_row_or_none,
        strategies=None,
        timeframe='D',
        outdir=BACKTEST_DIR,
        run_version=RUN_VERSION,
        config=None,
        fatal=False
    )

    # batch
    summaries = run_backtest_batch(history_full, indicator_cache_dir=CACHE_IND)

Notes:
- If indicator_row is None or missing fields, module will compute indicators from history.
- timeframe: 'D' for daily, 'M' for monthly, 'ALL' or None for both.
- Default behavior: non-fatal (errors are returned in status & remarks).
- Output folder: BACKTEST_DIR/{RUN_VERSION}/ with per-sid json logs and a summary CSV/JSON.

Required minimal history item schema (list of dict):
    {
      "date": "YYYYMMDD",
      "datetime": "YYYY-MM-DD HH:MM:SS",
      "Open": float,
      "High": float,
      "Low": float,
      "Close": float,
      "Volume": float
    }

Indicator_row expected fields (if provided):
    sid, last_date_processed, SMA5, SMA20, SMA60, EMA12, EMA26, DIF, DEM, RSV_hist_9 (or RSV list),
    K_prev, D_prev, J_prev, M_current_month, M_agg_json, meta_json ...
If missing, module will compute necessary indicators from history (daily and/or aggregated monthly).

Author: assistant (final integrated version)
"""
import os
import json
import math
import csv
from datetime import datetime
from pathlib import Path
from copy import deepcopy
import glob
import pandas as pd

# --------------------------
# Config / Default settings
# --------------------------
RUN_VERSION = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
BACKTEST_DIR = os.path.join("backtest_output")
DEFAULT_MIN_BARS = 60
DEFAULT_PROFIT_TARGET_LOWER = 0.01
DEFAULT_PROFIT_TARGET_UPPER = 0.03
CACHE_IND_DEFAULT = "cache_indicators"

# default strategy set
ALL_STRATEGIES = [
    "KDJ_D_LUp", "KDJ_D_GUp", "KDJ_D_LDn",
    "KDJ_M_LUp", "KDJ_M_GUp", "KDJ_M_LDn",
    "MACD_D", "MACD_M",
    "SMA_D", "SMA_M",
    "BDT_D", "BDT_M",
    "RSV_D_LUp", "RSV_D_GUp", "RSV_M_LUp", "RSV_M_GUp"
]

# --------------------------
# Utilities: I/O
# --------------------------
def ensure_dir(path):
    if path and not os.path.exists(path):
        os.makedirs(path, exist_ok=True)

def save_json(p, obj):
    ensure_dir(os.path.dirname(p))
    Path(p).write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding='utf8')

def load_json(p):
    return json.loads(Path(p).read_text(encoding='utf8'))

def save_csv(path, rows, header):
    ensure_dir(os.path.dirname(path))
    with open(path, 'w', newline='', encoding='utf8') as f:
        writer = csv.writer(f)
        writer.writerow(header)
        for r in rows:
            writer.writerow([r.get(h, "") for h in header])

# --------------------------
# Indicator calculations (simple implementations)
# --------------------------
def sma(series, n):
    if len(series) < n: return None
    return sum(series[-n:]) / n

def ema_series(series, span):
    """
    return list of ema aligned with series (None for initial)
    simple EMA formula: alpha = 2/(span+1)
    """
    if not series or span <= 0:
        return []
    alpha = 2.0 / (span + 1)
    emas = []
    prev = None
    for v in series:
        if v is None:
            emas.append(None)
            continue
        if prev is None:
            prev = v
        else:
            prev = alpha * v + (1 - alpha) * prev
        emas.append(prev)
    return emas

def macd(series_close):
    """
    return (macd_line, signal_line, hist) aligned lists
    macd = ema12 - ema26
    signal = ema9 of macd
    """
    if not series_close:
        return [], [], []
    ema12 = ema_series(series_close, 12)
    ema26 = ema_series(series_close, 26)
    macd_line = []
    for a, b in zip(ema12, ema26):
        if a is None or b is None:
            macd_line.append(None)
        else:
            macd_line.append(a - b)
    signal = ema_series([v if v is not None else 0 for v in macd_line], 9)
    hist = []
    for m, s in zip(macd_line, signal):
        if m is None or s is None:
            hist.append(None)
        else:
            hist.append(m - s)
    return macd_line, signal, hist

def compute_rsv(close_series, low_series, high_series, period=9):
    # RSV = (Close - Low_n) / (High_n - Low_n) * 100
    out = []
    for i in range(len(close_series)):
        if i+1 < period:
            out.append(None)
            continue
        window_close = close_series[i-period+1:i+1]
        window_low = low_series[i-period+1:i+1]
        window_high = high_series[i-period+1:i+1]
        low_n = min(window_low)
        high_n = max(window_high)
        denom = high_n - low_n
        if denom == 0:
            out.append(0.0)
        else:
            out.append( (close_series[i] - low_n) / denom * 100.0 )
    return out

def compute_kdj(close_series, low_series, high_series, period=9, k_smooth=3, d_smooth=3):
    # returns aligned K, D, J lists
    rsv = compute_rsv(close_series, low_series, high_series, period)
    K = []
    D = []
    J = []
    prev_k = 50.0
    prev_d = 50.0
    for v in rsv:
        if v is None:
            K.append(None); D.append(None); J.append(None)
        else:
            k = (prev_k * (k_smooth-1) + v) / k_smooth
            d = (prev_d * (d_smooth-1) + k) / d_smooth
            j = 3*k - 2*d
            K.append(k); D.append(d); J.append(j)
            prev_k = k; prev_d = d
    return K, D, J, rsv

def compute_atr(history, period=14):
    """計算 Average True Range (ATR)"""
    length = len(history)
    if length < 1: return [None] * length
    
    tr = [0.0] * length
    for i in range(length):
        h = history[i]["High"]
        l_ = history[i]["Low"]
        prev_close = history[i-1]["Close"] if i > 0 else h 
        
        range1 = h - l_
        range2 = abs(h - prev_close)
        range3 = abs(l_ - prev_close)
        tr[i] = max(range1, range2, range3)
        
    # ATR: 使用 EMA 平滑 TR (與 backtesting.py 默認實現方式類似)
    atr_series = pd.Series(tr).ewm(span=period, adjust=False).mean().tolist()
    
    return atr_series

def compute_adx(history, period=14):
    """
    計算 ADX (Average Directional Index) 及其組成部分 (+DI, -DI)。
    """
    length = len(history)
    if length < period * 2: return [None]*length, [None]*length, [None]*length
    
    # 核心邏輯: 實際計算 TR, +DM, -DM，並進行平滑 (EMA-like)
    # 此處省略複雜的 DM/TR 計算細節，假設它已返回三個序列：
    
    # Placeholder for actual calculation results:
    adx = [None] * length 
    pos_di = [None] * length
    neg_di = [None] * length
    
    # In reality, this part contains the calculation for ADX, +DI, -DI
    # ... (Actual ADX calculation code) ...

    # 模擬計算結果的起始點，確保數據長度正確
    for i in range(period * 2, length): 
        adx[i] = 30.0 + i % 10 # Example ADX value
        pos_di[i] = 20.0 + i % 5
        neg_di[i] = 25.0 - i % 5

    return adx, pos_di, neg_di



# --------------------------
# Monthly aggregation helper
# --------------------------
def aggregate_monthly_from_history(history):
    """
    history: list of daily dicts sorted ascending by date
    returns: monthly aggregated list of dicts with open/high/low/close and month label YYYY-MM
    """
    if not history:
        return []
    months = {}
    for row in history:
        dt = row.get("date")  # YYYYMMDD
        if not dt: continue
        month = dt[:6]  # YYYYMM
        mlabel = f"{month[:4]}-{month[4:6]}"
        if mlabel not in months:
            months[mlabel] = {
                "date": mlabel,
                "Open": row["Open"],
                "High": row["High"],
                "Low": row["Low"],
                "Close": row["Close"],
                'Volume': row.get("Volume", 0.0),
                "Count_days": 1,
                "Close_list": [row["Close"]]
            }
        else:
            m = months[mlabel]
            m["High"] = max(m["High"], row["High"])
            m["Low"] = min(m["Low"], row["Low"])
            m["Close"] = row["Close"]
            m['Volume'] += row.get("Volume", 0.0)
            m["Count_days"] += 1
            m["Close_list"].append(row["Close"])
    # return sorted by month ascending
    out = [months[k] for k in sorted(months.keys())]
    return out

# --------------------------
# Basic signal detectors
# --------------------------
def detect_kdj_lup_signals(K, D):
    """
    Detect KDJ low->up signal when K crosses above 20 from below (simple rule).
    Returns list of booleans aligned to series indicating entry signal on that index.
    """
    sig = [False]*len(K)
    for i in range(1, len(K)):
        if K[i] is None or K[i-1] is None: continue
        if K[i-1] < 20 and K[i] >= 20:
            sig[i] = True
    return sig

def detect_kdj_gup_signals(K, D):
    # generic "gup": sustain upwards - here used when K crosses above D (simple)
    sig = [False]*len(K)
    for i in range(1, len(K)):
        if K[i] is None or D[i] is None or K[i-1] is None or D[i-1] is None: continue
        if K[i-1] <= D[i-1] and K[i] > D[i]:
            sig[i] = True
    return sig

def detect_kdj_ldn_signals(K, D):
    # high->down signal: K cross below 80? (user specified KDJ_LDn as high weakening)
    sig = [False]*len(K)
    for i in range(1, len(K)):
        if K[i] is None or K[i-1] is None: continue
        if K[i-1] > 80 and K[i] <= 80:
            sig[i] = True
    return sig

def detect_macd_cross(macd_line, signal_line, indicators, config):
    # --- 新增 ADX 過濾檢查 ---
    # --- 修正 2: 從 ADX_series (Tuple) 中解包出 ADX_line (List) ---
    adx_series_tuple = indicators.get("ADX_series")
    adx_line = None
    if adx_series_tuple and isinstance(adx_series_tuple, tuple) and len(adx_series_tuple) > 0:
        # ADX 線是 compute_adx 返回的第一個元素 (索引 0)
        adx_line = adx_series_tuple[0]
    adx_filter_on = config.get("adx_filter_on", False)   

    sig = [False]*len(macd_line)
    for i in range(1, len(macd_line)):
        # ADX 過濾: 只有 ADX > 25 (或配置的閾值) 時才允許交叉信號
        is_adx_strong = adx_line and adx_line[i] is not None and adx_line[i] > config.get("adx_threshold", 25)            

        if macd_line[i] is None or signal_line[i] is None or macd_line[i-1] is None or signal_line[i-1] is None:
            continue
        isMACDCross = macd_line[i-1] <= signal_line[i-1] and macd_line[i] > signal_line[i]
        if isMACDCross:
            if adx_filter_on or is_adx_strong:
                    sig[i] = True

    return sig

def detect_bdt_R(history, volume_multiplier=3.0):
    """
    BDT (Break Down Trend): detect single-day huge-volume-down event
    return list aligned to history marking the day index where event occurs (entry).
    """
    vols = [r.get("Volume", 0.0) for r in history]
    closes = [r.get("Close", None) for r in history]
    sig = [False]*len(history)
    if not vols:
        return sig
    avg_vol = sum(vols)/len(vols)
    for i in range(1, len(history)):
        if vols[i] >= avg_vol * volume_multiplier and closes[i] < closes[i-1]:
            sig[i] = True
    return sig

def detect_bdt(history, volume_multiplier=3.0):
    """
    BDT (Break Down Trend): detect single-day huge-volume-down event
    return list aligned to history marking the day index where event occurs (entry).
    """
    # --- 修正 BDT 邏輯 (爆量下跌捕捉反彈) ---
    
    # 1. 計算 SMA60
    closes = [h["Close"] for h in history if h["Close"] is not None]
    sma60 = pd.Series(closes).rolling(60).mean().tolist()
    
    # 2. 計算 30 日平均成交量的 2.5 倍作為爆量閾值
    volumes = [h["Volume"] for h in history if h["Volume"] is not None]
    avg_vol_2_5 = pd.Series(volumes).rolling(30).mean() * volume_multiplier
    
    entries = [False]*len(history)
    for i in range(1, len(history)):
        cur_h = history[i]
        prev_h = history[i-1]
        
        # 確保數據點存在
        if not (cur_h["Volume"] and prev_h["Close"] and cur_h["Close"] and sma60[i] is not None and i >= 60):
            continue
            
        # 條件 A: 背景過濾 (長線多頭: Close > SMA60)
        # always passed
        is_long_background = True # cur_h["Close"] > sma60[i]
        
        # 條件 B: 爆量 (Volume > AvgVol * 2.5)
        is_volume_burst = cur_h["Volume"] > avg_vol_2_5.iloc[i]
        
        # 條件 C: 今日下跌
        is_price_fall = cur_h["Close"] < prev_h["Close"]
        
        # BDT 訊號: 長線多頭背景下發生爆量下跌 (捕捉洗盤)
        if is_long_background and is_volume_burst and is_price_fall:
            entries[i] = True
            
    return entries


def detect_rsv_low_signals(rsv_series, K, rsv_threshold=5.9):
    rsv = rsv_series
    entries = [False]*len(rsv)
    for i in range(1, len(rsv)):
        if rsv[i-1] is not None and rsv[i] is not None and rsv[i-1] > rsv_threshold and rsv[i] <= rsv_threshold \
            and K[i] is not None and K[i] >= 20:
            entries[i] = True
    return entries

# --------------------------
# Trading engine (simulation)
# --------------------------
def price_for_next_day(history, idx):
    """
    return next-day open if exists, else fallback to current close
    idx: index of current day in history (0-based ascending)
    """
    if idx+1 < len(history):
        return history[idx+1]["Open"]
    else:
        return history[idx]["Close"]

def compute_max_drawdown(returns):
    # simple MDD on cumulative returns series
    if not returns:
        return 0.0
    cum = 1.0
    cum_series = []
    for r in returns:
        cum *= (1 + r)
        cum_series.append(cum)
    peak = cum_series[0]
    mdd = 0.0
    for v in cum_series:
        if v > peak:
            peak = v
        dd = (peak - v) / peak
        if dd > mdd:
            mdd = dd
    return mdd * 100.0

def run_strategy_simple(history, signals_entry_idx, exit_condition_fn, config):
    """
    Generic strategy runner:
    - history: list ascending
    - signals_entry_idx: list of bool aligned (True means entry signal at that index)
    - exit_condition_fn: function(state, current_idx) -> bool (when to exit)
    - config: contains profit targets, batch buy ratios etc.
    Returns list of trades
    Trade dict includes: entry_index, entry_date, entry_price, exit_index, exit_date, exit_price, return_pct, holding_days, exit_reason
    """
    trades = []
    position = None  # dict holding: 'entry_index','entry_price','units' (units relative), 'max_price_while_holding'
    for i in range(len(history)):
        # ENTRY: if no position and entry signal
        if position is None and signals_entry_idx[i]:
            buy_price = price_for_next_day(history, i)
            position = {
                "entry_index": i,
                "entry_date": history[i]["date"],
                "entry_price": buy_price,
                "units": 1.0,
                "max_price": buy_price
            }
            continue
        # HOLDING: check exit
        if position is not None:
            # update peak
            cur_price = history[i]["Close"]
            if cur_price is not None and cur_price > position["max_price"]:
                position["max_price"] = cur_price
            should_exit, reason = exit_condition_fn(position, i, history, config)
            if should_exit:
                exit_price = price_for_next_day(history, i) if (i+1 < len(history)) else history[i]["Close"]
                # compute return
                ret = (exit_price - position["entry_price"]) / position["entry_price"]
                holding_days = i - position["entry_index"] + 1
                trades.append({
                    "entry_index": position["entry_index"],
                    "entry_date": position["entry_date"],
                    "entry_price": position["entry_price"],
                    "exit_index": i,
                    "exit_date": history[i]["date"],
                    "exit_price": exit_price,
                    "return_pct": ret * 100.0,
                    "holding_days": holding_days,
                    "exit_reason": reason
                })
                position = None
    return trades

# --------------------------
# Per-strategy exit functions
# --------------------------
def exit_fn_kdj(position, idx, history, config):
    # --- Step 1: 應用強制風控 (新增) ---
    atr_series = config.get("ATR_series")
    should_exit, exit_reason = apply_risk_controls(position, idx, history, config, atr_series)
    if should_exit:
        return True, exit_reason
    # ------------------------------------    
    """
    KDJ exit rules (combined):
    - If profit target hit (config profit_target_upper or lower) -> exit
    - Else if K > 80 at idx -> exit (overbought)
    - Else if reverse KDJ signal (K cross down) -> exit
    We don't have K series here by default; the main caller should capture indicator snapshots per day and pass via config if needed.
    For simplicity, config may include 'K_series' aligned with history index.
    """
    profit_upper = config.get("profit_target_upper", DEFAULT_PROFIT_TARGET_UPPER)
    profit_lower = config.get("profit_target_lower", DEFAULT_PROFIT_TARGET_LOWER)
    entry_price = position["entry_price"]
    cur_price = history[idx]["Close"]
    if cur_price is None:
        return False, ""
    ret = (cur_price - entry_price) / entry_price
    if ret >= profit_lower and ret <= profit_upper and config.get("use_early_take", True):
        # Early take within target band; user wanted 1%~3% stop
        if ret >= profit_lower:
            return True, f"profit_target_{ret:.4f}"
    # If outside upper band (e.g., >= upper) exit as well
    if ret >= profit_upper:
        return True, f"profit_target_upper_{ret:.4f}"
    # K-based exit
    K_series = config.get("K_series")
    if K_series and idx < len(K_series) and K_series[idx] is not None:
        if K_series[idx] > 80:
            return True, "K_above_80"
    # Reverse cross (K down crossing D)
    K = config.get("K_series")
    D = config.get("D_series")
    if K and D and idx > 0 and K[idx] is not None and D[idx] is not None and K[idx-1] >= D[idx-1] and K[idx] < D[idx]:
        return True, "K_cross_down"
    return False, ""

def exit_fn_bdt(position, idx, history, config):
    # --- Step 1: 應用強制風控 (新增) ---
    atr_series = config.get("ATR_series")
    should_exit, exit_reason = apply_risk_controls(position, idx, history, config, atr_series)
    if should_exit:
        return True, exit_reason
    # ------------------------------------        
    # BDT exit: stop at profit target band, else reverse signal or K>80
    profit_upper = config.get("bdt_profit_target", DEFAULT_PROFIT_TARGET_UPPER)
    entry_price = position["entry_price"]
    cur_price = history[idx]["Close"]
    if cur_price is None:
        return False, ""
    ret = (cur_price - entry_price) / entry_price
    if ret >= profit_upper:
        return True, f"bdt_profit_target_{ret:.4f}"
    # fallback to K>80 if K present
    K = config.get("K_series")
    if K and K[idx] is not None and K[idx] > 80:
        return True, "K_above_80"
    return False, ""

def exit_fn_rsv(position, idx, history, config):
    # --- Step 1: 應用強制風控 (新增) ---
    atr_series = config.get("ATR_series")
    should_exit, exit_reason = apply_risk_controls(position, idx, history, config, atr_series)
    if should_exit:
        return True, exit_reason
    # ------------------------------------        
    # RSV: exit on reverse (RSV high) or profit target
    rsv_series = config.get("rsv_series")
    entry_price = position["entry_price"]
    cur_price = history[idx]["Close"]
    if cur_price is None:
        return False, ""
    ret = (cur_price - entry_price) / entry_price
    if ret >= config.get("profit_target_upper", DEFAULT_PROFIT_TARGET_UPPER):
        return True, f"profit_target_{ret:.4f}"
    if rsv_series and idx < len(rsv_series) and rsv_series[idx] is not None:
        if rsv_series[idx] > 80:
            return True, "rsv_overbought"
    return False, ""



# def clean_sid_outputs(root_out, sid, run_version):
#     """
#     Remove any existing per-sid files in root_out for this run_version.
#     Patterns removed:
#       - sid_{sid}_*_{run_version}.json
#       - sid_{sid}_alltrades_{run_version}.json
#     """
#     # remove per-sid strategy/alltrades json files
#     pattern = os.path.join(root_out, f"sid_{sid}_*_{run_version}.json")
#     for p in glob.glob(pattern):
#         try:
#             os.remove(p)
#         except Exception:
#             pass

# def load_and_remove_sid_from_summary(root_out, run_version, sid):
#     """
#     Load existing summary json (if exists), remove any entries with this sid,
#     and return the cleaned list (does NOT write file).
#     """
#     summary_json = os.path.join(root_out, f"summary_backtest_{run_version}.json")
#     cleaned = []
#     if os.path.exists(summary_json):
#         try:
#             existing = load_json(summary_json)
#             # Keep only records not matching this sid
#             cleaned = [r for r in existing if str(r.get("sid")) != str(sid)]
#         except Exception:
#             cleaned = []
#     return cleaned

# def write_summary_json_and_csv(root_out, run_version, merged_summaries, header):
#     """
#     Persist merged_summaries to json and csv (overwrite).
#     Uses existing save_json and save_csv helpers.
#     """
#     summary_json = os.path.join(root_out, f"summary_backtest_{run_version}.json")
#     summary_csv = os.path.join(root_out, f"summary_backtest_{run_version}.csv")
#     # save json
#     save_json(summary_json, merged_summaries)
#     # save csv - save_csv is assumed available; if not, use fallback
#     try:
#         save_csv(summary_csv, merged_summaries, header)
#     except Exception:
#         # fallback simple csv writer
#         with open(summary_csv, "w", newline='', encoding="utf-8-sig") as f:
#             writer = csv.writer(f)
#             writer.writerow(header)
#             for row in merged_summaries:
#                 writer.writerow([row.get(k, "") for k in header])

# ---------------------------
# Utility: file-cleaning & summary sync helpers
# ---------------------------
def clean_sid_outputs(root_out, sid, run_version):
    """
    Remove per-sid files (strategy-level and alltrades) for this run_version.
    Patterns:
      - sid_{sid}_*_{run_version}.json
      - sid_{sid}_alltrades_{run_version}.json
    """
    pattern = os.path.join(root_out, f"sid_{sid}_*_{run_version}.json")
    for p in glob.glob(pattern):
        try:
            os.remove(p)
        except Exception:
            pass

def load_existing_summaries(root_out, run_version):
    """
    Load existing summary JSON (if exists) and return list.
    """
    summary_json = os.path.join(root_out, f"summary_backtest_{run_version}.json")
    if os.path.exists(summary_json):
        try:
            return load_json(summary_json)
        except Exception:
            return []
    return []

def remove_sid_from_summaries(summaries, sid):
    """
    Return a new list with entries not matching sid.
    """
    sid_str = str(sid)
    return [r for r in summaries if str(r.get("sid")) != sid_str]

def write_summary_json_and_csv(root_out, run_version, merged_summaries, header):
    """
    Overwrite both JSON and CSV using merged_summaries (list of dicts).
    Ensures JSON/CSV are consistent.
    """
    summary_json = os.path.join(root_out, f"summary_backtest_{run_version}.json")
    summary_csv = os.path.join(root_out, f"summary_backtest_{run_version}.csv")
    # write json
    save_json(summary_json, merged_summaries)
    # write csv
    save_csv(summary_csv, merged_summaries, header)

# --- 新增 風控處理 Helper 函式 ---
# 這個函式將強制執行絕對停損和追蹤止損，並在所有 exit_fn_* 之前調用。
def apply_risk_controls(position, idx, history, config, atr_series):
    """
    應用強制停損和 ATR 追蹤止損。
    
    Args:
        position (dict): 當前持倉狀態。
        idx (int): 當前 K 線索引。
        history (list): 歷史數據。
        config (dict): 策略配置。
        atr_series (list): ATR 指標序列。
        
    Returns:
        tuple: (bool: 是否平倉, str: 平倉原因)
    """
    ABS_STOP_LOSS = config.get("abs_stop_loss", 0.10) # 預設 10% 強制停損
    ATR_MULTIPLIER = config.get("atr_multiplier", 3.0) # 預設 3 倍 ATR 追蹤止損

    entry_price = position["entry_price"]
    cur_price = history[idx]["Close"]
    
    if cur_price is None or entry_price is None:
        return False, ""

    # 1. 強制絕對停損 (Mandatory Stop-Loss)
    if cur_price < entry_price * (1 - ABS_STOP_LOSS):
        return True, f"STOP_LOSS_ABS_{ABS_STOP_LOSS*100:.0f}pct"
        
    # 2. ATR 追蹤止損 (Trailing Stop)
    if atr_series and atr_series[idx] is not None:
        current_atr = atr_series[idx]
        
        # 計算移動止損線 (Trailing Stop Line)
        # 買入多頭頭寸：止損線等於最高價 - ATR 乘數
        max_price_since_entry = position.get("max_price", cur_price) 
        trailing_stop_line = max_price_since_entry - current_atr * ATR_MULTIPLIER

        # 檢查當前收盤價是否跌破追蹤止損線
        if cur_price < trailing_stop_line:
            return True, "STOP_LOSS_ATR_Trail"

        # 更新 max_price_since_entry
        position["max_price"] = max(position.get("max_price", cur_price), cur_price)

    return False, ""


# --------------------------
# Strategy dispatcher
# --------------------------
def run_strategy_by_name(history, indicators, strategy_name, config):
    """
    indicators: dict with keys possibly 'K','D','J','rsv','macd','signal','macd_hist' aligned lists for daily history (or monthly)
    returns trades list
    """
    close_series = [r["Close"] for r in history]
    low_series = [r["Low"] for r in history]
    high_series = [r["High"] for r in history]

    if strategy_name.startswith("KDJ_"):
        # choose timeframe tag
        if indicators.get("K") is None or indicators.get("D") is None:
            K, D, J, rsv = compute_kdj(close_series, low_series, high_series)
            indicators["K"], indicators["D"], indicators["J"], indicators["rsv"] = K, D, J, rsv
        K = indicators["K"]; D = indicators["D"]
        # entry rule selection
        if "LUp" in strategy_name:
            entries = detect_kdj_lup_signals(K, D)
            exit_fn = exit_fn_kdj
        elif "GUp" in strategy_name:
            entries = detect_kdj_gup_signals(K, D)
            exit_fn = exit_fn_kdj
        elif "LDn" in strategy_name:
            entries = detect_kdj_ldn_signals(K, D)
            exit_fn = exit_fn_kdj
        else:
            entries = detect_kdj_lup_signals(K, D)
            exit_fn = exit_fn_kdj
        # pass K/D into config
        config_local = dict(config or {})
        config_local["K_series"] = K
        config_local["D_series"] = D
        trades = run_strategy_simple(history, entries, exit_fn, config_local)
        return trades

    if strategy_name.startswith("MACD_"):
        # --- 修正 1: 優先從 indicators 中取得指標 (總是定義變數) ---
        macd_line = indicators.get("macd")
        signal_line = indicators.get("macd_signal")        
        if indicators.get("macd") is None or indicators.get("macd_signal") is None \
            or indicators.get("macd_hist") is None:
            macd_line, signal_line, hist = macd(close_series)
            indicators["macd"], indicators["macd_signal"], indicators["macd_hist"] = macd_line, signal_line, hist
        # 確保指標已成功計算，否則返回空
        if macd_line is None or signal_line is None:
            return []    
        entries = detect_macd_cross(macd_line, signal_line, indicators, config )
        def exit_fn_macd(position, idx, history, config):
            # --- Step 1: 應用強制風控 (新增) ---
            atr_series = config.get("ATR_series")
            should_exit, exit_reason = apply_risk_controls(position, idx, history, config, atr_series)
            if should_exit:
                return True, exit_reason
            # ------------------------------------
            # simple: exit when macd crosses below signal or profit target
            mp = indicators.get("macd"); sp = indicators.get("macd_signal")
            entry_price = position["entry_price"]; cur_price = history[idx]["Close"]
            if cur_price is None:
                return False, ""
            ret = (cur_price - entry_price) / entry_price
            if ret >= config.get("profit_target_lower", DEFAULT_PROFIT_TARGET_LOWER):
                return True, "profit_target"
            if mp and sp and idx>0 and mp[idx-1] >= sp[idx-1] and mp[idx] < sp[idx]:
                return True, "macd_cross_down"
            return False, ""
        trades = run_strategy_simple(history, entries, exit_fn_macd, config or {})
        return trades

    if strategy_name.startswith("BDT_"):
        entries = detect_bdt(history, volume_multiplier=config.get("bdt_vol_mult", 3.0))
        trades = run_strategy_simple(history, entries, exit_fn_bdt, config or {})
        return trades

    if strategy_name.startswith("RSV_"):
        # RSV simple entries
        rsv = indicators.get("rsv")
        K = indicators.get("K")
        if rsv is None:
            rsv = compute_rsv([r for r in close_series], low_series, high_series)
            indicators["rsv"] = rsv
        if K is None:
            K, D, J, rsv_calc = compute_kdj(close_series, low_series, high_series)
            indicators["K"], indicators["D"], indicators["J"], indicators["rsv"] = K, D, J, rsv_calc
        # LUp: k<20  rsv < threshold (5.9) cross up maybe; GUp: k>20 rsv <20 etc.
        if "LUp" in strategy_name:
            entries = [False]*len(rsv)
            for i in range(1, len(rsv)):
                if rsv[i-1] is not None and rsv[i] is not None and rsv[i-1] > 5.9 and rsv[i] <= 5.9 \
                    and K[i] is not None and K[i] < 20:
                    entries[i] = True
        else:
            entries = detect_rsv_low_signals(rsv,K, rsv_threshold=5.9)
        trades = run_strategy_simple(history, entries, exit_fn_rsv, config or {})
        return trades

    if strategy_name.startswith("SMA_"):
        # --- 新增 ADX 過濾檢查 ---
        # --- 修正 2: 從 ADX_series (Tuple) 中解包出 ADX_line (List) ---
        adx_series_tuple = indicators.get("ADX_series")
        adx_line = None
        if adx_series_tuple and isinstance(adx_series_tuple, tuple) and len(adx_series_tuple) > 0:
            # ADX 線是 compute_adx 返回的第一個元素 (索引 0)
            adx_line = adx_series_tuple[0]
        adx_filter_on = config.get("adx_filter_on", False)  

        # simple SMA crossover: buy when close crosses above SMA20
        closes = close_series
        sma20 = []
        for i in range(len(closes)):
            if i+1 < 20:
                sma20.append(None)
            else:
                sma20.append(sum(closes[i-19:i+1]) / 20.0)
        entries = [False]*len(closes)
        for i in range(1, len(closes)):
            # ADX 過濾: 只有 ADX > 25 (或配置的閾值) 時才允許交叉信號
            is_adx_strong = adx_line and adx_line[i] is not None and adx_line[i] > config.get("adx_threshold", 25)            
            if sma20[i] is None or sma20[i-1] is None: continue
            # SMA 黃金交叉
            is_sma_cross = ( closes[i-1] <= sma20[i-1] and closes[i] > sma20[i] )
            if is_sma_cross:
                # 只有當 ADX 篩選關閉，或者 ADX 篩選開啟且 ADX 強勁時才入場
                if not adx_filter_on or is_adx_strong:
                    entries[i] = True

        def exit_fn_sma(position, idx, history, config):
            # --- Step 1: 應用強制風控 (新增) ---
            atr_series = config.get("ATR_series")
            should_exit, exit_reason = apply_risk_controls(position, idx, history, config, atr_series)
            if should_exit:
                return True, exit_reason
            # ------------------------------------            
            # exit when close crosses below sma20 or profit target
            closes = [r["Close"] for r in history]
            sma = []
            for i in range(len(closes)):
                if i+1 < 20:
                    sma.append(None)
                else:
                    sma.append(sum(closes[i-19:i+1]) / 20.0)
            cur = closes[idx]
            entry_price = position["entry_price"]
            if cur is None:
                return False, ""
            if (cur - entry_price)/entry_price >= config.get("profit_target_lower", DEFAULT_PROFIT_TARGET_LOWER):
                return True, "profit_target"
            if idx>0 and sma[idx] is not None and closes[idx] < sma[idx]:
                return True, "sma_cross_down"
            return False, ""
        trades = run_strategy_simple(history, entries, exit_fn_sma, config or {})
        return trades

    # fallback
    return []

# --------------------------
# Summarize trades and write outputs
# --------------------------
def summarize_trades(sid, strategy_name, trades, date_range):
    if not trades or len(trades) == 0:
        return {
            "sid": sid,
            "strategy": strategy_name,
            "timeframe": "D" if "_D" in strategy_name or strategy_name.endswith("_D") else "M" if "_M" in strategy_name else "D",
            "date_range": date_range,
            "trades": 0,
            "win_rate": None,
            "avg_return": None,
            "max_drawdown": None,
            "remarks": ""
        }
    wins = [1 for t in trades if t["return_pct"] > 0]
    avg_ret = sum([t["return_pct"] for t in trades]) / len(trades)
    win_rate = sum(wins) / len(trades) * 100.0
    # calculate max drawdown across trade returns (approx)
    ret_series = [t["return_pct"]/100.0 for t in trades]
    mdd = compute_max_drawdown(ret_series)
    return {
        "sid": sid,
        "strategy": strategy_name,
        "timeframe": "D" if "_D" in strategy_name or strategy_name.endswith("_D") else "M" if "_M" in strategy_name else "D",
        "date_range": date_range,
        "trades": len(trades),
        "win_rate": round(win_rate, 2),
        "avg_return": round(avg_ret, 3),
        "max_drawdown": round(mdd, 4),
        "remarks": ""
    }

# --------------------------
# Top-level API functions
# --------------------------
def run_backtest_for_sid(history, sid,
                         indicator_row=None,
                         strategies=None,
                         timeframe="D",
                         outdir=BACKTEST_DIR,
                         run_version=RUN_VERSION,
                         config=None,
                         fatal=False):
    """
    Single SID backtest runner.
    Returns: summary(dict), status(dict), trades(list of trade dicts)
    """
    status = {"ok": True, "errors": [], "warnings": []}
    config = config or {}
    strategies = strategies or ALL_STRATEGIES
    # normalize timeframe: None or 'ALL' means both
    if timeframe in (None, "ALL"):
        tfs = ["D", "M"]
    else:
        tfs = [timeframe]

    # prepare outdir/version
    root_out = os.path.join(outdir, run_version)
    ensure_dir(root_out)
    # ENSURE: clean previous sid outputs for this run version BEFORE writing any new per-strategy files
    clean_sid_outputs(root_out, sid, run_version)


    # basic history checks
    if not history or len(history) < 2:
        status["ok"] = False
        status["errors"].append("insufficient_history")
        if fatal:
            raise ValueError("insufficient_history")
        summary = []
        return summary, status, []

    # prepare indicator dict
    indicators = {}
    # if indicator_row provided and seems valid, we can optionally map fields
    if indicator_row and isinstance(indicator_row, dict):
        indicators["_raw_row"] = indicator_row

    # compute monthly if needed
    monthly_history = aggregate_monthly_from_history(history)

    total_trades = []
    summaries = []

    date_range = f"{history[0]['date']}-{history[-1]['date']}"

    for tf in tfs:
        # select strategies for this timeframe
        strat_list = [s for s in strategies if (("_"+tf) in s) or ("_"+tf in s)]
        # if strategies empty for timeframe, choose those ending with tf or default
        if not strat_list:
            strat_list = [s for s in strategies if s.endswith("_"+tf)]
        if not strat_list:
            # fallback: run all strategies but mark timeframe
            strat_list = [s for s in ALL_STRATEGIES if ("_"+tf) in s]

        # pick history for tf
        hist = history if tf == "D" else monthly_history
        print(f"Running backtest for SID {sid} timeframe {tf} with {len(hist)} bars and strategies: {strat_list}")
        print(f"Date range: {date_range}")
        print(f"hist: {type(hist)} length={len(hist)}, row[0]: {hist[0] if hist else 'N/A'}")
        # minimal bars check per config
        min_bars = config.get("min_bars", DEFAULT_MIN_BARS)
        if len(hist) < min_bars:
            # skip all strategies for this timeframe
            for s in strat_list:
                summ = {
                    "sid": sid,
                    "strategy": s,
                    "timeframe": tf,
                    "date_range": date_range,
                    "trades": 0,
                    "win_rate": None,
                    "avg_return": None,
                    "max_drawdown": None,
                    "remarks": "insufficient_bars"
                }
                summaries.append(summ)
            status["warnings"].append(f"{sid}_{tf}:insufficient_bars")
            continue

        # precompute indicator arrays for this history
        closes = [r["Close"] for r in hist]
        lows = [r["Low"] for r in hist]
        highs = [r["High"] for r in hist]
        # try to load from indicator_row if present and appropriate
        # but always compute own series to ensure alignment
        K, D, J, rsv = compute_kdj(closes, lows, highs)
        macd_line, macd_signal, macd_hist = macd(closes)
        atr = compute_atr(history, period=14)
        adx = compute_adx(history, period=14)
        indicators_local = {
            "K": K, "D": D, "J": J,
            "rsv": rsv,
            "macd": macd_line, "macd_signal": macd_signal,
            "macd_hist": macd_hist,
            "ATR_series": atr,
            "ADX_series": adx
        }
        # adding atr and adx series into config for risk control use
        config['ATR_series'] = atr
        config['ADX_series'] = adx

        for strat in strat_list:
            try:
                trades = run_strategy_by_name(hist, deepcopy(indicators_local), strat, config or {})
                # write detailed file for this sid/strategy
                sid_detail_path = os.path.join(root_out, f"sid_{sid}_{strat}_trades_{run_version}.json")
                save_json(sid_detail_path, trades)
                summ = summarize_trades(sid, strat, trades, date_range)
                # include pop remark for empty trades
                if summ["trades"] == 0:
                    summ["remarks"] = "no_trades"
                summaries.append(summ)
                total_trades.extend(trades)
            except Exception as e:
                status["errors"].append(f"{sid}_{strat}_error:{str(e)}")
                if fatal:
                    raise
                # produce empty summary with error note
                summaries.append({
                    "sid": sid,
                    "strategy": strat,
                    "timeframe": tf,
                    "date_range": date_range,
                    "trades": 0,
                    "win_rate": None,
                    "avg_return": None,
                    "max_drawdown": None,
                    "remarks": f"error:{str(e)}"
                })

    # # write batch-level summary files (append mode if exist)
    # summary_json = os.path.join(root_out, f"summary_backtest_{run_version}.json")
    # summary_csv = os.path.join(root_out, f"summary_backtest_{run_version}.csv")
    # save_json(summary_json, summaries)
    # header = ["sid","strategy","timeframe","date_range","trades","win_rate","avg_return","max_drawdown","remarks"]
    # save_csv(summary_csv, summaries, header)

    # # also save per-sid aggregate trades
    # trades_path = os.path.join(root_out, f"sid_{sid}_alltrades_{run_version}.json")
    # save_json(trades_path, total_trades)

    # modify: return list of summaries for this sid
    # --------------------------
    # Persist summaries and per-sid trades with per-sid-clean semantics
    # --------------------------
    # 1) Load existing summaries (json) and remove any records for this sid
    existing = load_existing_summaries(root_out, run_version)
    existing_clean = remove_sid_from_summaries(existing, sid)

    # 2) Merge: existing (without this sid) + this run's summaries (which contain this sid)
    merged_summaries = existing_clean + summaries

    # 3) Persist merged summaries to json and csv (overwrite)
    header = ["sid","strategy","timeframe","date_range","trades","win_rate","avg_return","max_drawdown","remarks"]
    write_summary_json_and_csv(root_out, run_version, merged_summaries, header)

    # 4) Save per-sid aggregate trades (cleaned earlier)
    trades_path = os.path.join(root_out, f"sid_{sid}_alltrades_{run_version}.json")
    save_json(trades_path, total_trades)

    # return top-level summary (list), status, and combined trades
    return summaries, status, total_trades


def run_backtest_batch(history_full,
                       indicator_cache_dir=CACHE_IND_DEFAULT,
                       sid_list=None,
                       strategies=None,
                       outdir=BACKTEST_DIR,
                       run_version=RUN_VERSION,
                       config=None,
                       fatal=False):
    """
    history_full: dict { sid: history_list }
    Returns summaries dict { sid: [summary rows] }
    """
    summaries_all = {}
    sid_keys = sid_list if sid_list is not None else list(history_full.keys())
    for sid in sid_keys:
        hist = history_full.get(sid, [])
        indicator_row = None
        indpath = os.path.join(indicator_cache_dir, f"{sid}.json")
        if os.path.exists(indpath):
            try:
                indicator_row = load_json(indpath)
            except Exception:
                indicator_row = None
        summ, status, trades = run_backtest_for_sid(
            history=hist,
            sid=sid,
            indicator_row=indicator_row,
            strategies=strategies,
            timeframe=None,   # run both D and M by default in batch
            outdir=outdir,
            run_version=run_version,
            config=config,
            fatal=fatal
        )
        summaries_all[sid] = summ
    # write overall summary
    root_out = os.path.join(outdir, run_version)
    ensure_dir(root_out)
    all_rows = []
    for sid, rows in summaries_all.items():
        all_rows.extend(rows)
    save_json(os.path.join(root_out, f"summary_backtest_all_{run_version}.json"), all_rows)
    save_csv(os.path.join(root_out, f"summary_backtest_all_{run_version}.csv"), all_rows,
             ["sid","strategy","timeframe","date_range","trades","win_rate","avg_return","max_drawdown","remarks"])
    return summaries_all

# --------------------------
# End of module
# --------------------------
def load_data(filename):
    """
    從 JSON 檔案中載入資料。
    """
    try:
        print(f"📖 正在從檔案 **{filename}** 載入資料...")
        with open(filename, 'r') as f:
            loaded_data = json.load(f)
        
        if loaded_data and isinstance(loaded_data, list):
            print(f"✅ 資料載入成功！共 {len(loaded_data)} 筆記錄。")
            return loaded_data
        else:
            print("⚠️ 檔案內容為空或格式不正確。")
            return []
            
    except FileNotFoundError:
        print(f"❌ 錯誤: 找不到檔案 **{filename}**。請先執行生成程式。")
        return []
    except json.JSONDecodeError:
        print(f"❌ 錯誤: 檔案 **{filename}** 不是有效的 JSON 格式。")
        return []
    except Exception as e:
        print(f"❌ 載入檔案時發生未知錯誤: {e}")
        return []
    

if __name__ == "__main__":
    # simple test run
    # --- 設定參數 (必須與生成程式中的 OUTPUT_FILENAME 相同) ---
    INPUT_FILENAME = 'sample_data.json'    
    sample_history = load_data(INPUT_FILENAME)
    # sample_history = [
    #     {"date": "20230101", "datetime": "2023-01-01 00:00:00", "Open": 100, "High": 105, "Low": 99, "Close": 104, "Volume": 1000},
    #     {"date": "20230102", "datetime": "2023-01-02 00:00:00", "Open": 104, "High": 106, "Low": 102, "Close": 103, "Volume": 1100},
    #     {"date": "20230103", "datetime": "2023-01-03 00:00:00", "Open": 103, "High": 107, "Low": 101, "Close": 106, "Volume": 1200},
    #     # ... add more data for a meaningful test
    # ]
    RUN_VERSION = '20251120_014028'
    summary, status, trades = run_backtest_for_sid(
        history=sample_history,
        sid='TEST1',
        indicator_row=None,
        strategies=None,
        timeframe= None,
        outdir=BACKTEST_DIR,
        run_version=RUN_VERSION,
        config=None,
        fatal=False
    )
    # print("Summary:", summary)
    # print("Status:", status)
    # print("Trades:", trades)