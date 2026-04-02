from collections import deque
# ---- Utility helpers ----
def ensure_dir(p):
    Path(p).mkdir(parents=True, exist_ok=True)

# def save_json(p, obj):
#     ensure_dir(os.path.dirname(p))
#     # 使用 Path.write_text 寫入，更 Colab 友好
#     Path(p).write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding='utf8')

# def load_json(p):
#     # 使用 Path.read_text 讀取，更 Colab 友好
#     return json.loads(Path(p).read_text(encoding='utf8'))
def _convert_for_json(obj):
    # 递归转换：numpy types -> python native，pandas types -> python native
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating,)):
        return float(obj)
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, (np.ndarray,)):
        return obj.tolist()
    if isinstance(obj, (pd.Timestamp,)):
        return obj.isoformat()
    if isinstance(obj, pd.NaT.__class__):
        return None
    if isinstance(obj, (list, tuple)):
        return [_convert_for_json(v) for v in obj]
    if isinstance(obj, dict):
        return {str(k): _convert_for_json(v) for k, v in obj.items()}
    # fallback: if it's pandas scalar
    try:
        if hasattr(obj, "item"):
            return obj.item()
    except Exception:
        pass
    return obj
R_Test = True
def save_json(p, obj):
    ensure_dir(os.path.dirname(p))
    converted = _convert_for_json(obj)
    # use json.dumps normally so numbers remain numbers, lists remain lists
    Path(p).write_text(json.dumps(converted, ensure_ascii=False, indent=2), encoding='utf8')

def load_json(p):
    text = Path(p).read_text(encoding='utf8')
    return json.loads(text)


def md5_of_text(s):
    return hashlib.md5(s.encode('utf-8')).hexdigest()

def safe_float(s):
    try:
        if s is None: return None
        if isinstance(s, (int, float)): return float(s)
        ss = str(s).strip().replace(',', '')
        if ss == '' or ss == '--' or ss.lower() == 'nan' or ss.lower() == 'null':
            return None
        return float(ss)
    except Exception:
        return None

# ---- Parsing of one day clean JSON file ----
def load_day_clean(date_str, clean_folder=CLEAN_FOLDER):
    """
    Load a cleaned per-day JSON: e.g. { "date":"20251114", "fields": "...", "jsonGoogle": { "1101": "...", ... } }
    Returns: dict sid -> dict(record fields)
    """
    filename_candidates = [
        os.path.join(clean_folder, f"{date_str}_clean.json"),
        os.path.join(clean_folder, f"{date_str}.json"),
        os.path.join(clean_folder, f"{date_str}_clean.JSON"),
    ]
    path = None
    for c in filename_candidates:
        if os.path.exists(c):
            path = c
            break
    if not path:
        # try to find any file with date_str in name
        for f in os.listdir(clean_folder):
            if date_str in f and f.endswith('.json'):
                path = os.path.join(clean_folder, f); break
    if not path:
        # print(f"[WARN] load_day_clean: file for {date_str} not found in {clean_folder}")
        return {}
    try:
        raw = load_json(path)
    except Exception as e:
        print(f"[ERROR] load_day_clean: failed to read {path}: {e}")
        return {}

    fields_str = raw.get('fields', '')
    field_list = [x.strip() for x in fields_str.split(',')] if fields_str and isinstance(fields_str, str) else fields_str if isinstance(fields_str, list) else []
    idx = {name: i for i, name in enumerate(field_list)}
    json_google = raw.get('jsonGoogle', {}) or {}
    result = {}
    for sid, line in json_google.items():
        try:
            parts = [p.strip() for p in str(line).split(',')]
            rec = {'date': raw.get('date', date_str)}
            if 'Date' in idx and len(parts) > idx.get('Date', -1): rec['datetime'] = parts[idx['Date']]
            rec['Open'] = safe_float(parts[idx['Open']]) if 'Open' in idx and len(parts) > idx.get('Open', -1) else None
            rec['High'] = safe_float(parts[idx['High']]) if 'High' in idx and len(parts) > idx.get('High', -1) else None
            rec['Low'] = safe_float(parts[idx['Low']]) if 'Low' in idx and len(parts) > idx.get('Low', -1) else None
            rec['Close'] = safe_float(parts[idx['Close']]) if 'Close' in idx and len(parts) > idx.get('Close', -1) else None
            rec['Volume'] = safe_float(parts[idx['Volume']]) if 'Volume' in idx and len(parts) > idx.get('Volume', -1) else None
            result[str(sid)] = rec
        except Exception as e:
            # print(f"[WARN] parse fail for sid={sid} line={line} err={e}") # 避免輸出過多警告
            continue
    return result

# ---- Build full history per stock from all per-day files ----
def load_history(clean_folder=CLEAN_FOLDER):
    """
    Aggregate all *_clean.json files into a mapping: sid -> list of records sorted by date
    """
    history = {}
    files = sorted([f for f in os.listdir(clean_folder) if f.endswith('_clean.json') ])
    if not files:
        print("[WARN] load_history: no files found in", clean_folder)
    for idx,fname in enumerate(files):
        print( "\rProgress {}/{}, ".format(idx + 1, len(files)), end="", flush=True, )

        date_str = os.path.splitext(fname)[0].replace('_clean','')
        path = os.path.join(clean_folder, fname)
        try:
            raw = load_json(path)
        except Exception as e:
            print(f"[WARN] load_history: cannot read {path}: {e}"); continue

        fields_str = raw.get('fields', '')
        field_list = [x.strip() for x in fields_str.split(',')] if fields_str and isinstance(fields_str, str) else fields_str if isinstance(fields_str, list) else []
        idx = {name: i for i, name in enumerate(field_list)}
        json_google = raw.get('jsonGoogle', {}) or {}

        current_date_in_file = raw.get('date', date_str) # 優先使用檔案內部的 date

        for sid, line in json_google.items():
            try:
                parts = [p.strip() for p in str(line).split(',')]
                rec = {'date': current_date_in_file}
                if 'Date' in idx and len(parts) > idx.get('Date', -1): rec['datetime'] = parts[idx['Date']]
                rec['Open'] = safe_float(parts[idx['Open']]) if 'Open' in idx and len(parts) > idx.get('Open', -1) else None
                rec['High'] = safe_float(parts[idx['High']]) if 'High' in idx and len(parts) > idx.get('High', -1) else None
                rec['Low'] = safe_float(parts[idx['Low']]) if 'Low' in idx and len(parts) > idx.get('Low', -1) else None
                rec['Close'] = safe_float(parts[idx['Close']]) if 'Close' in idx and len(parts) > idx.get('Close', -1) else None
                rec['Volume'] = safe_float(parts[idx['Volume']]) if 'Volume' in idx and len(parts) > idx.get('Volume', -1) else None
                sid_s = str(sid)
                if sid_s not in history: history[sid_s] = []
                history[sid_s].append(rec)
            except Exception as e:
                # print(f"[WARN] load_history parse fail sid={sid} file={fname} err={e}") # 避免輸出過多警告
                continue

    # sort each history by date
    for sid, lst in history.items():
        try:
            history[sid] = sorted(lst, key=lambda r: r.get('date', ''))
        except Exception:
            pass
    return history

def load_history_incremental(history=None, clean_folder=CLEAN_FOLDER):
    """
    Incrementally load new stock data files into an existing history mapping.
    Only processes files with date_str greater than the latest date in history.
    """
    if history is None:
        return load_history(clean_folder)

    # Find the latest date already in history
    latest_date = ""
    for sid, lst in history.items():
        if lst:
            last_rec = lst[-1]
            d = last_rec.get('date', '').replace('-', '')
            if d > latest_date:
                latest_date = d

    print(f"[INFO] Incremental load: latest date in history is {latest_date}")

    files = sorted([f for f in os.listdir(clean_folder) if f.endswith('_clean.json')])
    new_files = [f for f in files if os.path.splitext(f)[0].replace('_clean','') > latest_date]

    if not new_files:
        print("[INFO] No new files to load.")
        return history

    print(f"[INFO] Found {len(new_files)} new files.")

    for idx, fname in enumerate(new_files):
        print("\rProgress {}/{}, ".format(idx + 1, len(new_files)), end="", flush=True)

        date_str = os.path.splitext(fname)[0].replace('_clean','')
        path = os.path.join(clean_folder, fname)
        try:
            raw = load_json(path)
        except Exception as e:
            print(f"[WARN] load_history_incremental: cannot read {path}: {e}"); continue

        fields_str = raw.get('fields', '')
        field_list = [x.strip() for x in fields_str.split(',')] if fields_str and isinstance(fields_str, str) else fields_str if isinstance(fields_str, list) else []
        idx_map = {name: i for i, name in enumerate(field_list)}
        json_google = raw.get('jsonGoogle', {}) or {}

        current_date_in_file = raw.get('date', date_str)

        for sid, line in json_google.items():
            try:
                parts = [p.strip() for p in str(line).split(',')]
                rec = {'date': current_date_in_file}
                if 'Date' in idx_map and len(parts) > idx_map.get('Date', -1): rec['datetime'] = parts[idx_map['Date']]
                rec['Open'] = safe_float(parts[idx_map['Open']]) if 'Open' in idx_map and len(parts) > idx_map.get('Open', -1) else None
                rec['High'] = safe_float(parts[idx_map['High']]) if 'High' in idx_map and len(parts) > idx_map.get('High', -1) else None
                rec['Low'] = safe_float(parts[idx_map['Low']]) if 'Low' in idx_map and len(parts) > idx_map.get('Low', -1) else None
                rec['Close'] = safe_float(parts[idx_map['Close']]) if 'Close' in idx_map and len(parts) > idx_map.get('Close', -1) else None
                rec['Volume'] = safe_float(parts[idx_map['Volume']]) if 'Volume' in idx_map and len(parts) > idx_map.get('Volume', -1) else None
                
                sid_s = str(sid)
                if sid_s not in history: history[sid_s] = []
                history[sid_s].append(rec)
            except Exception as e:
                continue

    # Re-sort modified histories and potentially remove duplicates if necessary
    # (Though if files are strictly newer, simple append + sort is fine)
    for sid, lst in history.items():
        try:
            # Only sort if we added new data to this SID
            # For performance, we could skip sorting if we know files were strictly ordered
            history[sid] = sorted(lst, key=lambda r: r.get('date', ''))
        except Exception:
            pass

    print("\n[INFO] Incremental load complete.")
    return history

# ---- Indicator computation core (SMA, EMA, MACD, RSV/KDJ) ----
def compute_sma(arr, n):
    if not arr or len(arr) < 1: return None
    s = pd.Series(arr)
    if len(s) < n: return float(s.mean())
    return float(s.rolling(n).mean().iloc[-1])

def compute_macd_from_closes(closes):
    if not closes or len(closes) < 26:
        return None, None, None, None, None
    s = pd.Series(closes)
    ema12 = s.ewm(span=12, adjust=False).mean()
    ema26 = s.ewm(span=26, adjust=False).mean()
    dif = ema12 - ema26
    dem = dif.ewm(span=9, adjust=False).mean()
    osc = dif - dem
    return float(dif.iloc[-1]), float(dem.iloc[-1]), float(osc.iloc[-1]), float(ema12.iloc[-1]), float(ema26.iloc[-1])



def rolling_min_max(data, period):
    """
    使用單調佇列 (Monotonic Queue) 滾動計算 N 週期內的最小值和最大值。

    :param data: 價格序列 (e.g., highs for max, lows for min)
    :param period: 週期 N (e.g., 9 for KDJ)
    :return: 滾動最大值列表 (rolling_max), 滾動最小值列表 (rolling_min)
    """

    # 存儲索引的單調遞減佇列 (用於計算最大值)
    max_deque = deque()
    # 存儲索引的單調遞增佇列 (用於計算最小值)
    min_deque = deque()

    rolling_max = []
    rolling_min = []

    for i, value in enumerate(data):
        # --- 1. 移除超出窗口的舊索引 ---
        if max_deque and max_deque[0] == i - period:
            max_deque.popleft()
        if min_deque and min_deque[0] == i - period:
            min_deque.popleft()

        # --- 2. 維護單調性 (處理最大值) ---
        # 移除佇列末尾所有比當前值小的元素的索引
        while max_deque and data[max_deque[-1]] <= value:
            max_deque.pop()
        max_deque.append(i) # 加入當前元素的索引

        # --- 3. 維護單調性 (處理最小值) ---
        # 移除佇列末尾所有比當前值大的元素的索引
        while min_deque and data[min_deque[-1]] >= value:
            min_deque.pop()
        min_deque.append(i) # 加入當前元素的索引

        # --- 4. 記錄結果 ---
        if i >= period - 1:
            # 當窗口填滿後，佇列頭部即為窗口內的 (最大值/最小值) 索引
            rolling_max.append(data[max_deque[0]])
            rolling_min.append(data[min_deque[0]])
        else:
            # 在窗口填滿之前，可以填充 None 或第一個元素的最大/最小值
            rolling_max.append(None) # 或 max(data[:i+1])
            rolling_min.append(None) # 或 min(data[:i+1])

    return rolling_max, rolling_min


def compute_rsv_kdj_series(closes, highs, lows, n=9):
    # 確保資料長度足夠
    min_len = min(len(closes), len(highs), len(lows))
    if min_len < 1:
        return None, None, None, None, []

    # 將資料截斷至最小長度
    closes = closes[:min_len]
    highs = highs[:min_len]
    lows = lows[:min_len]

    K_prev = 50.0
    D_prev = 50.0
    rsvs = []; Ks = []; Ds = []; Js = []

    for i in range(min_len):
        si = max(0, i - n + 1)
        window_high = max(highs[si:i+1]) if i >= n-1 else max(highs[:i+1])
        window_low = min(lows[si:i+1]) if i >= n-1 else min(lows[:i+1])
        last_close = closes[i]

        rsv = 0.0
        if window_high - window_low != 0:
            rsv = (last_close - window_low) / (window_high - window_low) * 100.0

        # 若是第一個點 (i=0)，則使用預設值 50
        if i == 0:
            K = (2.0/3.0) * 50.0 + (1.0/3.0) * rsv
            D = (2.0/3.0) * 50.0 + (1.0/3.0) * K
        else:
            K = (2.0/3.0) * K_prev + (1.0/3.0) * rsv
            D = (2.0/3.0) * D_prev + (1.0/3.0) * K

        J = 3.0 * K - 2.0 * D
        rsvs.append(rsv); Ks.append(K); Ds.append(D); Js.append(J)
        K_prev, D_prev = K, D

    if not rsvs:
        return None, None, None, None, []
    # H9,_ = rolling_min_max(highs, n)
    # _,L9 = rolling_min_max(lows, n)

    return rsvs[-1], Ks[-1], Ds[-1], Js[-1], {"rsvs": rsvs[-n:],"highs":highs[-n:],"lows":lows[-n:]} if len(rsvs) >= n else {"rsvs": rsvs,"highs":highs,"lows":lows}
    # return rsvs[-1], Ks[-1], Ds[-1], Js[-1], rsvs[-n:] if len(rsvs) >= n else rsvs

# ---- compute indicators for a sid (returns dict) ----
def compute_indicators_for_sid(sid, history_list):
    """
    Input: history_list: list of daily dicts sorted by date, each has Close, High, Low, Open, Volume
    Returns: dict containing indicator fields
    """
    row = {'sid': str(sid), 'last_date_processed': history_list[-1]['date'] if history_list else ''}

    # build arrays for calculations (filter out None and convert to float)
    closes = [float(r['Close']) for r in history_list if r.get('Close') is not None]
    highs  = [float(r['High'])  for r in history_list if r.get('High')  is not None]
    lows   = [float(r['Low'])   for r in history_list if r.get('Low')   is not None]
    opens  = [float(r['Open'])  for r in history_list if r.get('Open')  is not None]
    volumes= [float(r['Volume'])for r in history_list if r.get('Volume') is not None]

    # Moving averages
    row['M05'] = row['SMA5'] = compute_sma(closes, 5)
    row['M20'] = row['SMA20'] = compute_sma(closes, 20)
    row['M60'] = row['SMA60'] = compute_sma(closes, 60)

    # MACD (DIF, DEM, OSC)
    dif, dem, osc, ema12, ema26 = compute_macd_from_closes(closes)
    row['DIF'] = dif; row['DEM'] = dem; row['OSC'] = osc
    row['EMA12'] = ema12; row['EMA26'] = ema26

    # RSV / KDJ
    rsv_last, K_last, D_last, J_last, rsv_hist = compute_rsv_kdj_series(closes, highs, lows, n=9)
    row['RSV'] = rsv_last
    row['K'] = K_last; row['D'] = D_last; row['J'] = J_last
    row['RSV_hist_9'] = json.dumps(rsv_hist, ensure_ascii=False)

    # close history (last 60 closes)
    row['closeHistory_60'] = json.dumps(closes[-60:], ensure_ascii=False)

    # decision placeholders
    row['P0_1st_K_lt20'] = None
    row['P4_cross_up'] = False
    row['P6_cross_down'] = False
    row['MBP'] = False
    row['MSP'] = False
    row['StateInfo'] = ''   # '上升','上升回檔','下降反彈','下降' - can be filled by rules
    row['ProcessState'] = '' # P0..P6
    # row['meta_generated_at'] =  datetime.utcnow().isoformat()
    row['meta_generated_at'] = datetime.now(UTC).isoformat()
    return row



# from collections import defaultdict
import json
import pandas as pd # 引入 pandas 以便於執行 EMA 平滑計算

# ============================================
# ⚙️ 指標計算輔助函數
# ============================================

def monthly_calculator(df):
    """
    計算 KDJ (Stochastic Oscillator) 和 MACD 指標。
    輸入: 包含 'month', 'close', 'high', 'low' 的月度數據 DataFrame。
    輸出: 包含所有 M_ KDJ/MACD 值的 DataFrame。
    """
    if df.empty:
        return pd.DataFrame()

    # --- KDJ (Stochastic Oscillator) 指標 ---
    # 週期 N = 9 個月 (行業常用，這裡使用 9 個月作為月線指標的標準週期)
    N = 9

    # 1. 計算 M_RSV (Raw Stochastic Value)
    # C: 當月收盤價, L_N: N個月內最低價, H_N: N個月內最高價
    # M_RSV = (C - L_N) / (H_N - L_N) * 100
    df['L_N'] = df['low'].rolling(window=N).min()
    df['H_N'] = df['high'].rolling(window=N).max()
    df['M_RSV'] = ((df['close'] - df['L_N']) / (df['H_N'] - df['L_N'])) * 100

    # 2. 計算 M_K, M_D, M_J
    # K值 (快速平滑線): RSV的3日(月)加權平均
    # D值 (慢速平滑線): K值的3日(月)加權平均
    # 這裡使用 EMA (指數移動平均) 進行平滑，常用參數為 3。
    # pandas.Series.ewm(span=3).mean() 相當於 alpha=2/(3+1)=0.5 的 EMA
    df['M_K'] = df['M_RSV'].ewm(span=3, adjust=False).mean()
    df['M_D'] = df['M_K'].ewm(span=3, adjust=False).mean()

    # 3. 計算 M_J (方向線)
    # M_J = 3 * M_K - 2 * M_D
    df['M_J'] = 3 * df['M_K'] - 2 * df['M_D']

    # --- MACD (Moving Average Convergence Divergence) 指標 ---
    # 快速線 (Fast EMA) 週期: 12 個月
    # 慢速線 (Slow EMA) 週期: 26 個月
    # 訊號線 (Signal EMA) 週期: 9 個月

    # 1. 計算快速 EMA (12月) 和 慢速 EMA (26月)
    ema_fast = df['close'].ewm(span=12, adjust=False).mean()
    ema_slow = df['close'].ewm(span=26, adjust=False).mean()

    # 2. 計算 M_DIF (差離值)
    df['M_EMA12'] = ema_fast
    df['M_EMA26'] = ema_slow
    # M_DIF = 快速EMA - 慢速EMA
    df['M_DIF'] = ema_fast - ema_slow

    # 3. 計算 M_DEM (MACD 線/訊號線)
    # M_DEM = M_DIF 的 9 月 EMA
    df['M_DEM'] = df['M_DIF'].ewm(span=9, adjust=False).mean()

    # 4. 計算 M_OSC (柱狀圖)
    # M_OSC = M_DIF - M_DEM
    df['M_OSC'] = df['M_DIF'] - df['M_DEM']

    # 僅保留指標列，並返回
    return df[['M_RSV', 'M_K', 'M_D', 'M_J', 'M_DIF', 'M_DEM', 'M_OSC','M_EMA12','M_EMA26']]


# ============================================
# 🔧 monthly initializer（擴充版）
# ============================================
def monthly_initializer(hist):
    if not hist:
        # 新增的指標變數預設值
        return {
            "M_current_month": "",
            "M_agg_json": "{}",
            "M_Open": None,
            "M_High": None,
            "M_Low": None,
            "M_Close": None,
            "M_Volume": None,
            "M_M05": None,
            "M_M20": None,
            "M_M60": None,
            "M_RSV": None,
            "M_K": None,
            "M_D": None,
            "M_J": None,
            "M_DIF": None,
            "M_DEM": None,
            "M_OSC": None,
            "M_EMA12": None,
            "M_EMA26": None,
            # "M_DIF<-0.1": False,
            # "M_RSV<5.9": False,
            # "M_C>05": False,
            "M_P0_1st K<20": False,
            "M_P4_cross up": False,
            "M_P6_cross down": False,
        }

    months = defaultdict(list)

    for d in hist:
        # 確保 'date' 欄位存在且為可用的日期格式
        if 'date' not in d:
            continue

        date_str = str(d["date"]).replace("-", "")
        y = date_str[:4]
        m = date_str[4:6]
        key = f"{y}-{m}"
        months[key].append(d)

    month_keys = sorted(months.keys())

    # 為了計算 M_M60 和 MACD (26月) 需要足夠的歷史數據。
    # 這裡至少保留最新的 60 筆月線資料，以滿足 M_M60 的計算需求。
    if len(month_keys) > 60:
        month_keys = month_keys[-60:]


    month_close_list = []
    month_objs = []
    month_volumes = [] # 儲存月度成交量

    def get_close(d):
        return d.get("close") or d.get("Close")

    def get_volume(d):
        return d.get("volume") or d.get("Volume") or 0

    for mk in month_keys:
        entries = months[mk]

        # 過濾掉沒有收盤價的資料
        closes = [get_close(x) for x in entries if get_close(x) is not None]

        # 計算總成交量
        total_volume = sum([get_volume(x) for x in entries])

        # 聚合月度最高/最低價
        highs = [get_close(x) for x in entries if get_close(x) is not None] + [x.get("high") or x.get("High") for x in entries if x.get("high") or x.get("High")]
        lows = [get_close(x) for x in entries if get_close(x) is not None] + [x.get("low") or x.get("Low") for x in entries if x.get("low") or x.get("Low")]

        # 確保有有效的價格數據
        if not closes:
            continue

        month_close = closes[-1]
        month_close_list.append(month_close)
        month_volumes.append(total_volume) # 總成交量

        obj = {
            "month": mk,
            # 基本價格與成交量指標
            "open": closes[0],                 # M_Open
            "high": max(h for h in highs if h is not None),   # M_High
            "low": min(l for l in lows if l is not None),     # M_Low
            "close": closes[-1],               # M_Close
            "volume": total_volume,            # M_Volume
            "count_days": len(closes),
        }
        month_objs.append(obj)

    # 如果沒有任何有效的月度數據，則返回初始值
    if not month_objs:
        return monthly_initializer(None)

# 💡 關鍵修正點：
    # 在計算 KDJ/MACD 之前，將基礎月度數據轉換為 JSON 字符串。
    # 這裡的 month_objs 只包含您要求的 Key: month, open, high, low, close, volume, count_days。

    # **假設您的範例 JSON 是優先級最高的格式：**
    # 1. 創建一個僅包含所需欄位的 list of dict
    month_agg_base = [{k: v for k, v in obj.items() if k in ["month", "open", "high", "low", "close", "volume", "count_days"]} for obj in month_objs]


    # 提取最新的月度數據
    latest_month_obj = month_objs[-1]

    # --- 1. 計算移動平均線 (MA) ---
    def ma(lst, n):
        # 確保有足夠的數據量來計算 n 個月的平均
        return sum(lst[-n:]) / n if len(lst) >= n else None

    M_M05 = ma(month_close_list, 5)   # M_M05 [cite: 8]
    M_M20 = ma(month_close_list, 20)  # M_M20 [cite: 8]
    M_M60 = ma(month_close_list, 60)  # M_M60 [cite: 8]


    # --- 2. 計算 KDJ/MACD 指標 ---
    df_months = pd.DataFrame(month_objs)
    df_indicators = monthly_calculator(df_months)

    # 提取最新的指標值
    latest_indicators = df_indicators.iloc[-1].to_dict() if not df_indicators.empty else {}

    M_RSV = latest_indicators.get('M_RSV')    # 月度RSV值
    M_K = latest_indicators.get('M_K')        # 月度K值
    M_D = latest_indicators.get('M_D')        # 月度D值
    M_J = latest_indicators.get('M_J')        # 月度J值
    M_DIF = latest_indicators.get('M_DIF')    # 月度DIF值
    M_DEM = latest_indicators.get('M_DEM')    # 月度DEM值
    M_OSC = latest_indicators.get('M_OSC')    # 月度OSC值
    M_EMA12 = latest_indicators.get('M_EMA12')  # 月度EMA12值
    M_EMA26 = latest_indicators.get('M_EMA26')  # 月度EMA26值

    # # --- 3. 計算特殊條件與信號指標 (基於最新值) ---

    # # M_DIF<-0.1: 月DIF值小於-0.1 (看跌信號)
    # M_DIF_cond = bool(M_DIF is not None and M_DIF < -0.1)

    # # M_RSV<5.9: 月RSV值小於5.9 (超賣信號)
    # M_RSV_cond = bool(M_RSV is not None and M_RSV < 5.9)

    # # M_C>05: 月C值大於0.5 (特定看漲/趨勢信號)
    # # 由於 'C' 變數在提供的文件中未定義具體計算方法，這裡假設它可能是一個布林值或簡單值，
    # # 為了程式碼完整性，我們暫時將其設為 False，直到有具體定義為止。
    # M_C_cond = False # 待定義 M_C 變數後計算


    # # --- 交叉信號 (需要至少前一個月和當月的數據) ---
    # # 提取倒數第二個和最新的指標數據
    # prev_K = df_indicators['M_K'].iloc[-2] if len(df_indicators) >= 2 else None
    # prev_D = df_indicators['M_D'].iloc[-2] if len(df_indicators) >= 2 else None
    # prev_M05 = df_months['close'].iloc[-2] if len(df_months) >= 2 else None # 這裡需要前一個月的收盤價來計算MA交叉
    # prev_M20 = ma(month_close_list[:-1], 20) # 前一個月的 M_M20

    # # M_P0_1st K<20: 月P0指標：第一個K值小於20 (買入信號)
    # # 通常指 K 值首次跌至超賣區 (20 以下) 。
    # # 這裡的邏輯是: 當月 K < 20 且 前一月 K >= 20
    # M_P0_cond = bool(M_K is not None and prev_K is not None and M_K < 20 and prev_K >= 20)


    # # M_P4_cross up: 月P4指標：向上交叉 (買入信號)
    # # 通常指短期月均線向上穿越長期月均線 (黃金交叉)，或 K 值向上穿越 D 值 。
    # # 這裡採用 K 上穿 D 作為範例: (當月 K > D 且 前一月 K <= D)
    # M_P4_cond = bool(M_K is not None and M_D is not None and prev_K is not None and prev_D is not None and M_K > M_D and prev_K <= prev_D)

    # # M_P6_cross down: 月P6指標：向下交叉 (賣出信號)
    # # 通常指短期月均線向下穿越長期月均線 (死亡交叉)，或 K 值向下穿越 D 值 。
    # # 這裡採用 K 下穿 D 作為範例: (當月 K < D 且 前一月 K >= D)
    # M_P6_cond = bool(M_K is not None and M_D is not None and prev_K is not None and prev_D is not None and M_K < M_D and prev_K >= prev_D)


    # --- 最終輸出結果 ---
    return {
        "M_current_month": month_keys[-1],
        "M_agg_json": json.dumps(month_agg_base[-60:], ensure_ascii=False),

        # 基礎價格與成交量指標 (取最新一期)
        "M_Open": latest_month_obj.get("open"),
        "M_High": latest_month_obj.get("high"),
        "M_Low": latest_month_obj.get("low"),
        "M_Close": latest_month_obj.get("close"),
        "M_Volume": latest_month_obj.get("volume"),

        # 移動平均線 (取最新一期) [cite: 8]
        "M_M05": M_M05,
        "M_M20": M_M20,
        "M_M60": M_M60,

        # KDJ 指標 (取最新一期)
        "M_RSV": M_RSV,
        "M_K": M_K,
        "M_D": M_D,
        "M_J": M_J,

        # MACD 指標 (取最新一期)
        "M_DIF": M_DIF,
        "M_DEM": M_DEM,
        "M_OSC": M_OSC,
        "M_EMA12": M_EMA12,
        "M_EMA26": M_EMA26,


        # # 特殊條件與信號指標 (取最新一期判斷)
        # "M_DIF<-0.1": M_DIF_cond,
        # "M_RSV<5.9": M_RSV_cond,
        # "M_C>05": M_C_cond,
        # "M_P0_1st K<20": M_P0_cond,
        # "M_P4_cross up": M_P4_cond,
        # "M_P6_cross down": M_P6_cond,
    }


# ============================================
# 🚀 FINAL — Python row → GAS row
# ============================================
def convert_python_row_to_gas_row(row):
    """
    將 compute_indicators_for_sid() 的 row（Python 格式）
    轉換成 GAS indicator_cache row（完全符合 GAS 欄位順序）
    """

    # -----------------------------------------
    # 1. 取 closeHistory_60 運算 sum5 / sum20 / sum60
    # -----------------------------------------
    try:
        closes_60 = json.loads(row.get("closeHistory_60", "[]"))
    except:
        closes_60 = []

    sum5 = sum(closes_60[-5:]) if closes_60 else None
    sum20 = sum(closes_60[-20:]) if closes_60 else None
    sum60 = sum(closes_60[-60:]) if closes_60 else None

    # -----------------------------------------
    # 2. 計算月線（月資料必須來自 history）
    # -----------------------------------------
    hist = row.get("hist", None)
    if hist:
        # print("Info: Calculating monthly_initializer for sid:", row.get("sid", ""))
        mres = monthly_initializer(hist)
    else:
        # print("Warning: No history data for monthly_initializer for sid:", row.get("sid", ""))
        mres = {
            "M_current_month": "",
            "M_agg_json": "{}",
            "M_M05": None,
            "M_M20": None,
            "M_M60": None,
            "M_RSV": None,
            "M_K": None,
            "M_D": None,
            "M_J": None,
            "M_DIF": None,
            "M_DEM": None,
            "M_OSC": None,
            "M_EMA12": None,
            "M_EMA26": None,
        }

    # -----------------------------------------
    # 3. meta_json（僅日期）
    # -----------------------------------------
    meta_json = json.dumps({
        # "generated_at": datetime.utcnow().strftime("%Y-%m-%d")
        "generated_at": datetime.now(UTC).strftime("%Y-%m-%d")
    }, ensure_ascii=False)

    # -----------------------------------------
    # 4. last_data_hash
    # -----------------------------------------
    last_data_hash = hashlib.md5(
        row.get("closeHistory_60", "").encode("utf-8")
    ).hexdigest()

    # -----------------------------------------
    # 5. 生成 GAS row（全部欄位）
    #    ✔ 完全依照你給的欄位順序
    # -----------------------------------------
    gas_row = {
        "sid": row.get("sid", ""),

        "last_date_processed": row.get("last_date_processed", ""),
        "last_data_hash": last_data_hash,

        "closeHistory_60": row.get("closeHistory_60", "[]"),

        "sum5": sum5,
        "sum20": sum20,
        "sum60": sum60,

        "SMA5": row.get("SMA5"),
        "SMA20": row.get("SMA20"),
        "SMA60": row.get("SMA60"),

        "EMA12": row.get("EMA12"),
        "EMA26": row.get("EMA26"),
        "DEM": row.get("DEM"),
        "DIF": row.get("DIF"),
        "OSC": row.get("OSC"),

        "RSV_hist_9": row.get("RSV_hist_9", "[]"),

        "K_prev": row.get("K"),
        "D_prev": row.get("D"),
        "J_prev": row.get("J"),

        # ---- 月線（月資料 from monthly_initializer）----
        "M_current_month": mres["M_current_month"],
        "M_agg_json": mres["M_agg_json"],

        # 一、 基本價格與成交量指標
        # "M_Open": mres["M_Open"],
        # "M_High": mres["M_High"],
        # "M_Low": mres["M_Low"],
        # "M_Close": mres["M_Close"],
        # "M_Volume": mres["M_Volume"],

        # 二、 移動平均線 (MA) 指標
        "M_M05": mres["M_M05"],
        "M_M20": mres["M_M20"],
        "M_M60": mres["M_M60"],

        # 三、 動量與趨勢指標 (KDJ)
        "M_RSV": mres["M_RSV"],
        "M_K": mres["M_K"],
        "M_D": mres["M_D"],
        "M_J": mres["M_J"],

        # 三、 動量與趨勢指標 (MACD)
        "M_DIF": mres["M_DIF"],
        "M_DEM": mres["M_DEM"],
        "M_OSC": mres["M_OSC"],

        "M_EMA12": mres.get("M_EMA12"),
        "M_EMA26": mres.get("M_EMA26"),



        # ---- 策略事件類欄位（初始空值）----

        'C>05': None,
        'DIF<-0.1': None,
        'RSV<5.9': None,
        'M_C>05': None,
        'M_DIF<-0.1': None,
        'M_RSV<5.9': None,
        'P0_1st K<20': None,
        'P4_cross up': None,
        'P6_cross down': None,
        'M_P4_cross up': None,
        'M_P6_cross down': None,
        'Trend': None,
        'Momentum': None,
        'StateInfo': None,
        'dn Trend': None,
        'short trend': None,
        'long trend': None,
        'ProcessState': None,
        'M_MBP': None,
        'M_MSP': None,
        'MBP': None,
        'MSP': None,
        'ProcessState_prev': None,
        'OSC_prev': None,



        "meta_json": meta_json
    }

    return gas_row




# ---- Save indicator JSON per sid ----
def save_indicator_row_to_cache(sid, row, cache_folder=CACHE_IND):
    ensure_dir(cache_folder)
    p = os.path.join(cache_folder, f"{sid}.json")
    save_json(p, row)

# ---- Export aggregated cache to CSV and JSON ----
def export_all_cache_to_csv_json(output_folder=EXPORT_FOLDER, cache_folder=CACHE_IND):
    ensure_dir(output_folder)

    # 1. 收集所有 JSON row
    json_files = sorted([
        os.path.join(cache_folder, f)
        for f in os.listdir(cache_folder)
        if f.endswith('.json')
    ])

    rows = []
    for jf in json_files:
        try:
            rows.append(load_json(jf))
        except Exception as e:
            print("[WARN] export skip file:", jf, e)

    if not rows:
        print("[WARN] export_all: no rows found")
        return None, None

    # 2. GAS 固定欄位順序
    FIELD_ORDER = [
        "sid","last_date_processed","last_data_hash","closeHistory_60",
        "sum5","sum20","sum60",
        "SMA5","SMA20","SMA60",
        "EMA12","EMA26","DEM","DIF","OSC",
        "RSV_hist_9","K_prev","D_prev","J_prev",
        "M_current_month","M_agg_json","M_M05","M_M20","M_M60",
        # 三、 動量與趨勢指標 (KDJ)
        "M_RSV","M_K","M_D","M_J",
        "M_DIF","M_DEM","M_OSC",
        "M_EMA12", "M_EMA26",
        #decision fields
        'C>05', 'DIF<-0.1', 'RSV<5.9', 'dn Trend', 'short trend',
        'long trend', 'P0_1st K<20', 'P4_cross up', 'P6_cross down', 
        'MBP', 'MSP', 'StateInfo', 'ProcessState', 'M_C>05', 'M_DIF<-0.1', 
        'M_RSV<5.9', 'M_MBP', 'M_MSP', 'M_P4_cross up', 'M_P6_cross down', 
        'Trend', 'Momentum', 'ProcessState_prev', 'OSC_prev',
        "open_trades_json","need_recalc_flag","last_error_msg","meta_json"
    ]

    # 3. 強制依照欄位順序組成 DataFrame
    df_rows = []
    for r in rows:
        df_rows.append({col: r.get(col, "") for col in FIELD_ORDER})

    df = pd.DataFrame(df_rows, columns=FIELD_ORDER)

    # 4. 輸出 CSV + JSON
    ts = RUN_VERSION # datetime.utcnow().strftime('%Y%m%d_%H%M%S')
    csv_path = os.path.join(output_folder, f"indicator_cache_export_{ts}.csv")
    json_path = os.path.join(output_folder, f"indicator_cache_export_{ts}.json")

    df.to_csv(csv_path, index=False, encoding='utf-8-sig')
    save_json(json_path, df_rows)

    return csv_path, json_path



# ---- Version helpers (detect finished and save per-sid snapshot) ----
def get_finished_sids(version_dir=VERSION_DIR):
    if not os.path.exists(version_dir):
        return set()
    files = [f for f in os.listdir(version_dir) if f.startswith("cache_")]
    # 支援 .pkl 和 .json 結尾
    done = [f.replace("cache_","").replace(".pkl","").replace(".json","") for f in files]
    return set(done)

def save_sid_cache_versioned(sid, cache_dict, version_dir=VERSION_DIR):
    ensure_dir(version_dir)
    path_pkl = os.path.join(version_dir, f"cache_{sid}.pkl")
    try:
        with open(path_pkl, "wb") as fh:
            pickle.dump(cache_dict, fh)
        return path_pkl
    except Exception as e:
        # fallback to json (text)
        path_json = os.path.join(version_dir, f"cache_{sid}.json")
        try:
            save_json(path_json, cache_dict)
            return path_json
        except Exception as ee:
            raise
def filter_listed_common_stocks(sids_list):
    """
    根據台灣證券市場編碼慣例，篩選出疑似上市公司普通股的代號。

    上市普通股代號：通常為 4 位數字。
    排除項目：
    - 權證 (通常是 6 位，有英文字母或特定結尾，如 P, F, G)
    - ETF/ETN (通常是 5 或 6 位，或有 T, L, R, B 等字母)
    - 特別股/公司債 (通常是 4 位數字後接 A, B, C, D, E, G, Z 等字母)
    - 創櫃板/興櫃股票 (部分可能為 4 位數字，但此方法傾向保留，需要進一步市場別資料才能精確排除)

    Args:
        sids_list (list): 包含所有股票代號（字串格式）的列表。

    Returns:
        list: 僅包含疑似上市公司普通股代號的列表。
    """

    listed_sids = []

    for sid in sids_list:
        # 確保代號是字串且清理前後空白
        sid_str = str(sid).strip()

        # 1. 檢查長度：必須是 4 位
        if len(sid_str) != 4:
            continue

        # 2. 檢查組成：必須全部是數字
        # 這是最關鍵的一步，排除大部分帶有字母的權證、特別股等
        if not sid_str.isdigit():
            continue
        #pass "0" in start
        if( len(str(int(sid)))!= 4):continue

        # 3. (可選的加強過濾) 排除已知不是普通股的特定數字範圍或開頭
        # 由於 4 碼數字範圍現在幾乎都給普通股、ETF/ETN (新的)
        # 甚至新的上市普通股可能使用 69XX 開頭，因此只用 isdigit() 4位元已經是很好的篩選標準。

        listed_sids.append(sid_str)

    return listed_sids


print("Helper functions defined. Ready for execution.")