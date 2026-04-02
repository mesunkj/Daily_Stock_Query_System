/**
 * GAS Backend for Stock Query App (Full Spec implementation)
 * ... (unchanged header) ...
 */

const SHEET_NAME = 'StockInfo';
const DEFAULT_PAGE_SIZE = 20;

const SHEET_ID = '1Rl1XHaknG5JGE3Y2fq00ESUGN_nYvrmAtr93TsZlBu4';

/**
 * Gemini API 設定
 */
const GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent";

/**
 * 從 PropertiesService 獲取 API Key
 * 使用者需手動執行一次 setGeminiKey("YOUR_KEY")
 */
function getGeminiApiKey() {
  return PropertiesService.getUserProperties().getProperty('GEMINI_API_KEY');
}

function setGeminiKey(key) {
  PropertiesService.getUserProperties().setProperty('GEMINI_API_KEY', key);
  return "API Key 已儲存";
}


/**
 * 這是用於在 GAS HTML Service 中包含其他 HTML 檔案的輔助函式。
 * @param {string} filename 要包含的 HTML 檔案名稱 (不含 .html 副檔名)
 * @returns {HtmlOutput} 包含的 HTML 內容
 */
function include(filename) {
  return HtmlService.createTemplateFromFile(filename).evaluate().getContent();
}
/**
 * 提供網頁前端
 */
function doGet(e) {
  return HtmlService.createTemplateFromFile('index')
    .evaluate() // <-- 執行模板，解析 <?!= ... ?>
    .setTitle('Stock Query App')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
}

// ---------- Utility: load sheet and headers ----------
function _loadSheetData() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) throw new Error('Sheet "' + SHEET_NAME + '" not found. Update SHEET_NAME or check spreadsheet permissions.');
  const start_row = 1;
  const start_col = 1;
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn() - start_col + 1;
  if (lastRow < 1) return { headers: [], rows: [] };
  const values = sheet.getRange(start_row, start_col, lastRow, lastCol).getValues();
  const headers = values[0].map(h => (h === null || h === undefined) ? '' : String(h).trim());
  const rows = values.slice(1);
  //take 10 records with date
  const dates10 = rows
    .slice(0, 10)      // 只取前 10 列（若不足 10 列就全部）
    .map(row => row[3]);  // 每列取 index 2
  const latestDate = getLatestDate(dates10)
  const filteredBy3 = processStockData(rows, latestDate)
  return { headers: headers, rows: filteredBy3 };
}
function getLatestDate(dates) {
  return dates.reduce((max, cur) => cur > max ? cur : max);
}

// 陣列裡找出 最近（最大）的日期
function processStockData(rows, latestDate) {
  // ... (original processStockData function remains unchanged) ...
  Logger.log('原始陣列 (rows):');
  Logger.log(rows.length);


  // 使用 filter() 方法來篩選符合 i % 3 === 2 條件的元素

  const filteredPrices = rows.filter((item, index) => {
    // compare with latestDate
    const isTargetIndex = (item[3]) === latestDate;

    // 如果條件成立，則保留該元素
    return isTargetIndex;
  });

  Logger.log(`\n篩選後的結果 (取出更新日期${latestDate} 的元素):`);
  Logger.log(filteredPrices.length); // 預期輸出：['股票A價格', '股票B價格', '股票C價格', '股票D價格']
  return filteredPrices
}

// ---------- Utility: convert sheet row array -> object (format dates) ----------
function _rowToObj(headers, row) {
  const o = {};
  headers.forEach((h, i) => {
    const raw = row[i];
    if (raw instanceof Date || typeof (raw) == 'object') {
      o[h] = '-'; // Utilities.formatDate(raw, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    } else if (raw === null || raw === undefined) {
      o[h] = '';
    } else {
      o[h] = raw;
    }
  });
  return o;
}

// --- [新增] 定義欄位的群組、子群組和查詢性 ---
function getFieldMetaData(h) {
  const key = h.toLowerCase();
  let group = 'Basic';
  let subGroup = '基礎數據';
  let isQueryable = true;

  // 排除 Date (依使用者要求)
  if (h === 'Date' || h === '資料日期') {
    return { group: 'Excluded', subGroup: 'Excluded', isQueryable: false };
  }
  // 排除 link (依使用者要求，僅顯示)
  if (h === 'link') {
    return { group: 'PureDisplay', subGroup: 'PureDisplay', isQueryable: false };
  }


  // 1. Backtest (優先級最高，使用雙底線 '__' 和關鍵詞判斷)
  if (/(win rate|return|\breturn \[|__# Trades|__Win Rate|\bReturn \[|bdt|kdj_|rsv_|macd_|sma_)/i.test(h) || /__/.test(h)) {
    group = 'Backtest';
    if (/__# Trades/i.test(h)) {
      isQueryable = false; // 交易次數不納入查詢
      subGroup = h.indexOf('_M_') !== -1 ? '月線策略-次數' : '日線策略-次數';
    } else {
      isQueryable = true; // 勝率和報酬率納入查詢
      subGroup = h.indexOf('_M_') !== -1 ? '月線策略-績效' : '日線策略-績效';
    }
  }
  // 2. Financial (財務關鍵詞)
  else if (/(eps|roe|殖利|本益比|淨值|營益|收入|季增|年增|殖利率|每股)/i.test(h)) {
    group = 'Financial';
    if (/(本益比|淨值|股價淨值比)/i.test(h)) subGroup = '估值指標';
    else if (/(eps|roe|營益|收入|本業)/i.test(h)) subGroup = '獲利能力';
    else if (/(季增|年增|殖利)/i.test(h)) subGroup = '成長與收益';
    else subGroup = '其他財務';
  }
  // 3. Technical (技術關鍵詞)
  else if (/(ma|m05|m20|m60|k$|d$|j$|rsv|dif|dem|osc|volume|open|high|low|trend|p4_|p6_|bdt_|sma_|macd_)/i.test(h) || /bdt/i.test(h)) {
    group = 'Technical';
    const isMonthly = h.startsWith('M_') || h.startsWith('月_');

    if (isMonthly) {
      subGroup = '月線指標與信號';
    } else {
      if (/(volume|open|high|low|close|crate|月均價|月均量)/i.test(h)) subGroup = '基礎量價';
      else if (/(ma|m05|m20|m60)/i.test(h)) subGroup = '均線系統 (MA)';
      else if (/(k$|d$|j$|rsv)/i.test(h)) subGroup = 'KDJ/RSV 指標';
      else if (/(dif|dem|osc)/i.test(h)) subGroup = 'MACD 指標';
      else if (/(bdt)/i.test(h)) subGroup = '爆量跌破 (BDT)';
      else if (/(trend|p4_|p6_|mbp|msp|v>1000|c>05|dn trend)/i.test(h)) subGroup = '關鍵趨勢與信號';
      else subGroup = '其他技術指標';
    }
  }
  // 4. Basic (基礎 & 決策欄位)
  else {
    group = 'Basic';
    if (/(sid|name|iclass)/i.test(h)) subGroup = '識別與分類';
    else if (/(stateinfo|processstate|dn trend)/i.test(h)) subGroup = '核心決策狀態';
    else subGroup = '其他基礎';
  }

  return { group, subGroup, isQueryable };
}
// ---------- Config: detect types and distinct values for each field ----------
function listConfig() {
  const { headers, rows } = _loadSheetData();
  const res = {};
  // initialize
  headers.forEach(h => {
    res[h] = { name: h, sampleType: 'string', distinct: new Set(), sampleValues: [], uniqueCount: 0 };
  });

  // analyze up to first N rows to detect types and collect distinct values
  const N = Math.min(rows.length, 1000); // sample up to 1000 rows
  for (let r = 0; r < N; r++) {
    const row = rows[r];
    headers.forEach((h, i) => {
      const v = row[i];
      const cell = v;
      const info = res[h];
      // detect types
      if (cell instanceof Date) {
        info.sampleType = 'date';
      } else if (typeof cell === 'boolean') {
        info.sampleType = 'boolean';
      } else if (cell !== '' && cell !== null && cell !== undefined && !isNaN(Number(cell)) && String(cell).trim() !== '') {
        // numeric-looking
        if (info.sampleType !== 'date' && info.sampleType !== 'boolean') info.sampleType = 'number';
      } else {
        if (info.sampleType !== 'date' && info.sampleType !== 'boolean' && info.sampleType !== 'number') info.sampleType = 'string';
      }
      // collect distinct values (but limit memory)
      try {
        const key = (cell === null || cell === undefined) ? '' : String(cell);
        if (info.distinct.size <= 500) info.distinct.add(key);
      } catch (e) { }
    });
  }

  // finalize: convert sets to arrays and mark categorical if limited unique
  const out = { headers: headers, fields: {} };
  const groups = { Basic: [], Financial: [], Technical: [], Backtest: [], PureDisplay: [] };
  const subGroupsMap = {}; // New structure for Filter UI

  headers.forEach(h => {
    const info = res[h];
    const meta = getFieldMetaData(h);

    if (meta.group === 'Excluded') return; // 排除 Date

    const arr = Array.from(info.distinct).filter(x => x !== '');
    const isCategorical = (arr.length > 0 && arr.length <= 40); // up to 40 distinct considered categorical

    out.fields[h] = {
      name: h,
      type: info.sampleType,
      distinctValues: isCategorical ? arr.sort() : [],
      isCategorical: isCategorical,
      group: meta.group,           // 大分類
      subGroup: meta.subGroup,     // 子分類
      isQueryable: meta.isQueryable // 是否可查詢
    };

    // Populate the main groups structure (Used for Detail Tabs)
    groups[meta.group].push(h);

    // Populate the SubGroupsMap (Used for Filter UI build)
    if (meta.isQueryable) {
      if (!subGroupsMap[meta.group]) subGroupsMap[meta.group] = {};
      if (!subGroupsMap[meta.group][meta.subGroup]) subGroupsMap[meta.group][meta.subGroup] = [];
      subGroupsMap[meta.group][meta.subGroup].push(h);
    }
  });

  out.groups = groups; // For Detail Tabs (Backward compatibility)
  out.subGroupsMap = subGroupsMap; // New structure for Filter UI

  return out;
}

// ---------- Query list with filters, sort, pagination ----------
function queryStockList(params) {

  Logger.log('queryStockList params: ' + JSON.stringify(params));
  params = params || {};
  const page = Number(params.page) || 1;
  const pageSize = Number(params.pageSize) || DEFAULT_PAGE_SIZE;
  const q = (params.q || '').toString().trim();
  const sortBy = params.sortBy || '';
  const sortDir = (params.sortDir || 'desc').toLowerCase();
  const filters = params.filters || {};

  const { headers, rows } = _loadSheetData();

  // build objects and filter
  const mapped = rows.map(r => {
    const o = _rowToObj(headers, r);
    o.aiScore = getLatestAiScore(o.sid); // [新增] 在篩選前先加入 AI 分數
    return o;
  });

  function matchSingleCondition(val, cond) {
    // ... (original matchSingleCondition remains unchanged) ...
    // val is raw string/number/etc (stringified in _rowToObj maybe), cond may be:
    // - boolean
    // - {min, max}
    // - array (allowed values)
    // - string (contains)
    if (cond === undefined || cond === null || cond === '') return true;
    // boolean check
    if (typeof cond === 'boolean') {
      const v = (val === true || val === 'TRUE' || val === 'true' || Number(val) === 1);
      return v === cond;
    }
    if (typeof cond === 'object' && (cond.min !== undefined || cond.max !== undefined)) {
      const num = Number(val);
      if (isNaN(num)) return false;
      if (cond.min !== undefined && num < Number(cond.min)) return false;
      if (cond.max !== undefined && num > Number(cond.max)) return false;
      return true;
    }
    if (Array.isArray(cond)) {
      // accept if any matches (stringified)
      return cond.some(c => {
        if (c === null || c === undefined) return false;
        return String(val).toLowerCase() === String(c).toLowerCase();
      });
    }
    // scalar - do contains if non-numeric, exact if numeric? We'll do contains for string input
    const sval = String(val || '').toLowerCase();
    const cstr = String(cond).toLowerCase();
    if (cstr === '') return true;
    // if cond looks like exact operator (e.g., '>10' or '<=5') we could parse, but keep simple: contains
    return sval.indexOf(cstr) !== -1;
  }

  // apply filters
  let filtered = mapped.filter(item => {
    // full-text q search against sid or name if provided
    if (q) {
      const ql = q.toLowerCase();
      const sid = String(item['sid'] || item['SID'] || item['Sid'] || '').toLowerCase();
      const name = String(item['name'] || item['Name'] || '').toLowerCase();
      if (!(sid.indexOf(ql) !== -1 || name.indexOf(ql) !== -1)) return false;
    }

    for (const field in filters) {
      try {
        const cond = filters[field];

        // --- [修正] 支援前端「不限制」選項：忽略空值條件 ---
        if (cond === null || cond === undefined || (typeof cond === 'string' && cond.trim() === '')) {
          continue;
        }

        if (typeof cond === 'object' && !Array.isArray(cond)) {
          const min_val = cond.min;
          const max_val = cond.max;
          if ((min_val === undefined || min_val === null || min_val === '') && (max_val === undefined || max_val === null || max_val === '')) {
            continue;
          }
        }

        const val = item[field];

        // [新增] 處理特殊欄位 aiScore 的篩選
        if (field === 'aiScore') {
          if (!val || !val.score) return false;
          const score = parseInt(val.score);
          if (cond.min !== undefined && score < cond.min) return false;
          if (cond.max !== undefined && score > cond.max) return false;
          continue;
        }

        // 確保 val 有值（排除 null, undefined, ""）
        if (val != null && val !== "" && !matchSingleCondition(val, cond)) {
          return false;
        }
      } catch (e) {
        Logger.log(`Error applying filter ${field}: ${e}`);
        return false;
      }
    }
    return true;
  });

  // sort (新增支援 aiScore 排序)
  if (sortBy || filters['aiScore']) {
    const activeSort = sortBy || 'aiScore';
    filtered.sort((a, b) => {
      let va = (activeSort === 'aiScore' && a.aiScore) ? parseInt(a.aiScore.score) : a[activeSort];
      let vb = (activeSort === 'aiScore' && b.aiScore) ? parseInt(b.aiScore.score) : b[activeSort];

      const na = Number(va);
      const nb = Number(vb);
      if (!isNaN(na) && !isNaN(nb)) {
        return sortDir === 'asc' ? na - nb : nb - na;
      } else {
        const sa = (va || '').toString();
        const sb = (vb || '').toString();
        return sortDir === 'asc' ? sa.localeCompare(sb) : sb.localeCompare(sa);
      }
    });
  }

  const total = filtered.length;
  const start = (page - 1) * pageSize;
  const end = start + pageSize;
  const pageItems = filtered.slice(start, end);

  // Build preview items (one-line short data), keep important fields
  const previewItems = pageItems.map(it => {
    const o = {};
    // ensure standard keys exist: SID/Name/iclass/Close/CRate/StateInfo/ProcessState
    o.sid = it['sid'] || it['SID'] || it['Sid'] || '';
    o.name = it['name'] || it['Name'] || '';
    o.iclass = it['iclass'] || '';
    o.Close = it['Close'] || '';
    o.CRate = it['CRate'] || it['CRate(%)'] || '';
    o.StateInfo = it['StateInfo'] || '';
    o.ProcessState = it['ProcessState'] || '';
    o.link = it['link'] || '';
    o['dn Trend'] = (it['dn Trend'] === 1 || it['dn Trend'] === '1' || String(it['dn Trend']).toLowerCase() === 'true') ? 1 : 0;
    // short signals
    const shortSignals = [];
    if (it['MBP']) shortSignals.push('MBP');
    if (it['MSP']) shortSignals.push('MSP');
    if (String(it['P4_cross up'] || '').toString().toLowerCase().indexOf('true') !== -1) shortSignals.push('P4_up');
    if (String(it['P6_cross down'] || '').toString().toLowerCase().indexOf('true') !== -1) shortSignals.push('P6_down');
    o.shortSignals = shortSignals;

    // [新增] 讀取最新的 AI 評分
    o.aiScore = getLatestAiScore(o.sid);

    // attach raw minimal for later detail retrieval
    o._rawIndex = (function () { // store a pointer index by computing original global index via row matching - we'll return entire detail via getStockDetail
      return null;
    })();
    return o;
  });

  return { total: total, page: page, pageSize: pageSize, items: previewItems };
}

/**
 * 從 Log 中取得該股票最新的 AI 評分
 */
function getLatestAiScore(sid) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const logSheet = ss.getSheetByName("AI_Analysis_Log");
    if (!logSheet) return null;

    const data = logSheet.getDataRange().getValues();
    if (data.length <= 1) return null;

    // 從後往前找，因為最新的在下面
    for (let i = data.length - 1; i >= 1; i--) {
      if (String(data[i][1]) === String(sid)) {
        return {
          score: data[i][3],
          date: data[i][0]
        };
      }
    }
  } catch (e) { }
  return null;
}

// ---------- Get full details for a given sid ----------
function getStockDetail(sid) {
  if (!sid) return { error: 'sid required' };
  const { headers, rows } = _loadSheetData();
  const mapped = rows.map(r => _rowToObj(headers, r));
  const matches = mapped.filter(r => ('' + (r['sid'] || r['SID'] || '')).toString() === ('' + sid).toString());
  // sort by Date if available
  matches.sort((a, b) => {
    const ad = a['Date'] ? new Date(a['Date']) : null;
    const bd = b['Date'] ? new Date(b['Date']) : null;
    if (ad && bd) return bd - ad;
    if (ad) return -1;
    if (bd) return 1;
    return 0;
  });

  // Group backtest strategies: find prefixes like PREFIX__# Trades, PREFIX__Win Rate [%], PREFIX__Return [%]
  const backtestGroups = {};
  headers.forEach(h => {
    const m = h.match(/^(.*)(__# Trades|__Win Rate \\[%\\]|__Return \\[%\\])$/i);
    // also match patterns like KDJ_M_LUp__# Trades etc.
    const m2 = h.match(/^(.*)__(# Trades|Win Rate \\[%\\]|Return \\[%\\])$/i);
    if (m2) {
      const prefix = m2[1];
      if (!backtestGroups[prefix]) backtestGroups[prefix] = { name: prefix, fields: {} };
      backtestGroups[prefix].fields[h] = true;
    }
  });

  // Build backtest data for front-end: array of { prefix, trades, winRate, return }
  const sampleRow = matches[0] || {};
  const backtestArray = [];
  Object.keys(backtestGroups).forEach(prefix => {
    const tradesKey = prefix + '__# Trades';
    const winKey = prefix + '__Win Rate [%]';
    const retKey = prefix + '__Return [%]';
    const item = {
      name: prefix,
      trades: sampleRow[tradesKey] || sampleRow[tradesKey.replace(/\\s+/g, ' ')] || '',
      winRate: sampleRow[winKey] || '',
      ret: sampleRow[retKey] || ''
    };
    // only push if any exist
    if (item.trades || item.winRate || item.ret) backtestArray.push(item);
  });

  return {
    sid: sid,
    headers: headers,
    rows: matches,
    backtests: backtestArray,
    groups: listConfig().groups,
    latestAiRecord: getLatestAiScore(sid) // [新增] 回傳最後一次 AI 紀錄
  };
}

// ---------- Save/load/delete filters using PropertiesService (per-user) ----------
function saveFilter(name, filterObj) {
  if (!name) throw new Error('Filter name required');
  const props = PropertiesService.getUserProperties();
  const raw = props.getProperty('user_filters') || '{}';
  const all = JSON.parse(raw);
  all[name] = filterObj;
  props.setProperty('user_filters', JSON.stringify(all));
  return true;
}

function loadFilters() {
  const props = PropertiesService.getUserProperties();
  const raw = props.getProperty('user_filters') || '{}';
  try { return JSON.parse(raw); } catch (e) { return {}; }
}

function deleteFilter(name) {
  if (!name) throw new Error('Filter name required');
  const props = PropertiesService.getUserProperties();
  const raw = props.getProperty('user_filters') || '{}';
  const all = JSON.parse(raw);
  delete all[name];
  props.setProperty('user_filters', JSON.stringify(all));
  return true;
}

/**
 * 調用 Gemini API 進行股票分析
 */
function getGeminiAnalysis(sid, stockData) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return "錯誤：找不到 API Key。請先在 GAS 編輯器執行 setGeminiKey('您的金鑰')。";
  }

  const prompt = `
你是一位頂尖的台股投資策略專家。請根據以下股票數據提供深度分析與評分。

請嚴格遵守以下輸出格式（繁體中文）：

1. 【綜合評分】: [0-100 總分]
2. 【分項評級】:
   - 技術面 (0-25分): [得分] - [簡短理由，關注趨勢/指標]
   - 財務面 (0-25分): [得分] - [簡短理由，關注獲利/成長]
   - 策略回測 (0-25分): [得分] - [簡短理由，關注勝率/報酬]
   - 價值與風險 (0-25分): [得分] - [簡短理由，關注位階/變數]
3. 【深度分析建議】:
   [約 200 字內的專業分析敘述，整合大數據特徵]
4. 【關鍵行動建議】:
   [例如：分批進場、持股觀望、破線停損等]

股票數據 (${sid}):
${JSON.stringify(stockData, null, 2)}

請以專業、客觀且精準的語調回答，評分需具備參考價值。
`.trim();

  const payload = {
    contents: [{
      parts: [{ text: prompt }]
    }]
  };

  const options = {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  try {
    const response = UrlFetchApp.fetch(`${GEMINI_API_URL}?key=${apiKey}`, options);
    const json = JSON.parse(response.getContentText());

    if (json.candidates && json.candidates[0] && json.candidates[0].content) {
      return json.candidates[0].content.parts[0].text;
    } else {
      return "AI 分析暫時無法使用：" + response.getContentText();
    }
  } catch (e) {
    return "連線至 Gemini 時發生錯誤：" + e.toString();
  }
}

/**
 * 【偵錯用】查看您的 API Key 目前支援哪些模型
 */
function listAvailableModels() {
  const apiKey = getGeminiApiKey();
  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`;

  console.log("🚀 正在從 Google 伺服器抓取模型清單...");
  try {
    const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    const json = JSON.parse(response.getContentText());

    if (json.models) {
      console.log("✅ 您的專案可用的模型清單：");
      json.models.forEach(m => {
        // 簡化顯示名稱和功能
        console.log(`- ${m.name.replace('models/', '')}`);
      });
    } else {
      console.log("❌ 無法獲取清單，原始錯誤：" + response.getContentText());
    }
  } catch (e) {
    console.log("❌ 發生連線錯誤：" + e.toString());
  }
}

/**
 * 終極連線測試工具
 */
function testAiConnection() {
  const testSid = "TEST-99";
  const minimalData = { "status": "ping" };

  console.log("🚀 正嘗試呼叫 Gemini API (v1beta/2.0-flash)...");
  const result = getGeminiAnalysis(testSid, minimalData);

  console.log("--------------------------");
  console.log("🤖 AI 回傳結果：\n" + result);
  console.log("--------------------------");

  const isError = result.indexOf("錯誤") !== -1 || result.indexOf("失敗") !== -1 || result.indexOf("無法使用") !== -1 || result.indexOf("error") !== -1;

  if (!isError) {
    console.log("✅ 【大功告成】您的連線已打通！可以使用 AI 選股按鈕了。");
  } else {
    console.log("❌ 【連線仍然失敗】請接下來執行 listAvailableModels 函式來查看您的專案支援哪些模型名稱。");
  }
}
/**
 * 第二階段：每日自動掃描與評分 (定時執行)
 * 策略：先過濾出有買入訊號的潛力股 (約 30-50 檔)，再呼叫 AI 評分以節省 Token。
 */
function dailyAutoScanAndScore() {
  const { headers, rows } = _loadSheetData();
  const allStocks = rows.map(r => _rowToObj(headers, r));

  // 1. 篩選潛力股 (例如：MBP=1 或 P4_up=true 或 漲幅 > 3%)
  const potentials = allStocks.filter(s => {
    const isMbp = (s['MBP'] === 1 || s['MBP'] === '1');
    const isP4 = (String(s['P4_cross up'] || '').toLowerCase().indexOf('true') !== -1);
    const cRate = parseFloat(s['CRate'] || 0);
    return isMbp || isP4 || cRate > 3.0;
  });

  const targetIndustries = ["半導體業", "電子零組件業", "通信網路業", "光電業", "生技醫療業", "資訊服務業"];

  potentials.sort((a, b) => {
    const priceA = parseFloat(a['Close'] || 0);
    const priceB = parseFloat(b['Close'] || 0);
    const volA = parseFloat(a['Volume'] || 0);
    const volB = parseFloat(b['Volume'] || 0);
    const indA = a['iclass'] || "";
    const indB = b['iclass'] || "";

    // 取得在重點產業清單中的索引 (-1 表示其餘產業)
    const idxA = targetIndustries.indexOf(indA);
    const idxB = targetIndustries.indexOf(indB);

    // 1. 嚴格按照重點產業順序 (1 -> 2 -> 3 -> 4 -> 5 -> 6)
    if (idxA !== -1 && idxB !== -1) {
      if (idxA !== idxB) return idxA - idxB;
    } else if (idxA !== -1) {
      return -1; // A 是重點產業，優先
    } else if (idxB !== -1) {
      return 1;  // B 是重點產業，優先
    }

    // 2. 對於其餘產業，優先滿足 價格 < 100 元
    const isLowPriceA = priceA < 100;
    const isLowPriceB = priceB < 100;
    if (isLowPriceA && !isLowPriceB) return -1;
    if (!isLowPriceA && isLowPriceB) return 1;

    // 3. 相同層級內，類別分組 (Group by iclass)
    if (indA !== indB) {
      return indA.localeCompare(indB);
    }

    // 4. 價格由低到高
    if (priceA !== priceB) return priceA - priceB;

    // 5. 成交量由大到小
    return volB - volA;
  });

  // 列出全數排序後的清單供 Log 查閱
  potentials.forEach((s, i) => {
    const isPriority = targetIndustries.indexOf(s['iclass']) !== -1;
    Logger.log(`${i + 1}. [${isPriority ? '級別A-重點' : '級別B-一般'}] 類別: ${s['iclass']}, 代號: ${s.sid}, 收盤: ${s['Close']}, 成交量: ${s['Volume']}`);
  });

  // 限制數量避免消耗過多 Token 或觸發 API 限制 (取前 40 檔)
  const topPotentials = potentials.slice(0, 40);

  const results = [];
  topPotentials.forEach((s, index) => {
    Logger.log(`處理第 ${index + 1}/${topPotentials.length} 檔: ${s.sid} ${s.name}`);
    try {
      const analysis = getGeminiAnalysis(s.sid, s);
      // 從分析中提取分數 【綜合評分】: 85
      const scoreMatch = analysis.match(/【綜合評分】:\s*(\d+)/);
      const score = scoreMatch ? scoreMatch[1] : "-";

      const record = {
        date: s['Date'] || new Date(),
        sid: s.sid,
        name: s.name,
        score: score,
        analysis: analysis
      };

      saveAiAnalysisToSheet(record);
      results.push(record);

      // 稍微停頓避免 API 頻率過高
      Utilities.sleep(2000);
    } catch (e) {
      Logger.log(`處理 ${s.sid} 時發生錯誤: ${e}`);
    }
  });

  return `自動掃描完成，共評分 ${results.length} 檔股票。`;
}

/**
 * 將 AI 分析結果存入新的工作表 "AI_Analysis_Log"
 */
function saveAiAnalysisToSheet(record) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let logSheet = ss.getSheetByName("AI_Analysis_Log");

  if (!logSheet) {
    logSheet = ss.insertSheet("AI_Analysis_Log");
    logSheet.appendRow(["日期", "股票代碼", "股票名稱", "綜合評分", "完整分析內容"]);
    logSheet.getRange("1:1").setFontWeight("bold").setBackground("#f3f3f3");
  }

  logSheet.appendRow([
    record.date,
    record.sid,
    record.name,
    record.score,
    record.analysis
  ]);
}
