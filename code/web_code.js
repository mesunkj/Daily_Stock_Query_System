/**
 * GAS Backend for Stock Query App (Full Spec implementation)
 * ... (unchanged header) ...
 */

const SHEET_NAME = 'StockInfo';
const DEFAULT_PAGE_SIZE = 20;

const SHEET_ID = '1Rl1XHaknG5JGE3Y2fq00ESUGN_nYvrmAtr93TsZlBu4';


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
  const lastCol = sheet.getLastColumn() - start_col +1 ;
  if (lastRow < 1) return { headers: [], rows: [] };
  const values = sheet.getRange(start_row, start_col, lastRow, lastCol).getValues();
  const headers = values[0].map(h => (h === null || h === undefined) ? '' : String(h).trim());
  const rows = values.slice(1);
  //take 10 records with date
  const dates10 = rows
                  .slice(0, 10)      // 只取前 10 列（若不足 10 列就全部）
                  .map(row => row[3]);  // 每列取 index 2
  const latestDate = getLatestDate(dates10)
  const filteredBy3 =  processStockData(rows,latestDate)
  return { headers: headers, rows: filteredBy3 };
}
function getLatestDate(dates) {
  return dates.reduce((max, cur) => cur > max ? cur : max);
}

// 陣列裡找出 最近（最大）的日期
function processStockData(rows,latestDate) {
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
    if (raw instanceof Date   || typeof(raw) == 'object') {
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
    else if (/(ma|m05|m20|m60|k$|d$|j$|rsv|dif|dem|osc|volume|open|high|low|trend|p4_|p6_|bdt_|sma_|macd_)/i.test(h)) {
        group = 'Technical';
        const isMonthly = h.startsWith('M_') || h.startsWith('月_');

        if (isMonthly) {
            subGroup = '月線指標與信號';
        } else {
            if (/(volume|open|high|low|close|crate|月均價|月均量)/i.test(h)) subGroup = '基礎量價';
            else if (/(ma|m05|m20|m60)/i.test(h)) subGroup = '均線系統 (MA)';
            else if (/(k$|d$|j$|rsv)/i.test(h)) subGroup = 'KDJ/RSV 指標';
            else if (/(dif|dem|osc)/i.test(h)) subGroup = 'MACD 指標';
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
      } catch(e){}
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
  const mapped = rows.map(r => _rowToObj(headers, r));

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
        // 如果篩選條件為空 (來自前端的「不限制」選項或未填寫的 min/max)，則跳過此條件檢查
        if (cond === null || cond === undefined || (typeof cond === 'string' && cond.trim() === '')) {
            continue;
        }
        
        // 如果是數值範圍篩選 {min, max} 且兩者都為空，也跳過
        if (typeof cond === 'object' && !Array.isArray(cond)) {
            const min_val = cond.min;
            const max_val = cond.max;
            if ((min_val === undefined || min_val === null || min_val === '') && (max_val === undefined || max_val === null || max_val === '')) {
                continue;
            }
        }
        // -----------------------------------------------------------------

        // const val = item[field];
        // if (!matchSingleCondition(val, cond)) return false;        
        const val = item[field];

        // 只有當 val 不是 null、undefined 且不是空字串時，才進行匹配
        if (val !== null && val !== undefined && val !== "") {
            if (!matchSingleCondition(val, cond)) return false;
        }



      } catch(e) {
        // Log the error but don't fail the entire query
        Logger.log(`Error applying filter ${field} with condition ${JSON.stringify(cond)}: ${e}`);
        return false;
      }
    }
    return true;
  });

  // ... (rest of queryStockList function remains unchanged) ...

  // sort
  if (sortBy) {
    filtered.sort((a, b) => {
      const va = a[sortBy];
      const vb = b[sortBy];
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
    o.link = it['link']  || '';
    o['dn Trend'] = (it['dn Trend'] === 1 || it['dn Trend'] === '1' || String(it['dn Trend']).toLowerCase() === 'true') ? 1 : 0;
    // short signals
    const shortSignals = [];
    if (it['MBP']) shortSignals.push('MBP');
    if (it['MSP']) shortSignals.push('MSP');
    if (String(it['P4_cross up'] || '').toString().toLowerCase().indexOf('true') !== -1) shortSignals.push('P4_up');
    if (String(it['P6_cross down'] || '').toString().toLowerCase().indexOf('true') !== -1) shortSignals.push('P6_down');
    o.shortSignals = shortSignals;
    // attach raw minimal for later detail retrieval
    o._rawIndex = (function(){ // store a pointer index by computing original global index via row matching - we'll return entire detail via getStockDetail
      return null;
    })();
    return o;
  });

  return { total: total, page: page, pageSize: pageSize, items: previewItems };
}

// ---------- Get full details for a given sid ----------
function getStockDetail(sid) {
  if (!sid) return { error: 'sid required' };
  const { headers, rows } = _loadSheetData();
  const mapped = rows.map(r => _rowToObj(headers, r));
  const matches = mapped.filter(r => ('' + (r['sid'] || r['SID'] || '')).toString() === ('' + sid).toString());
  // sort by Date if available
  matches.sort((a,b) => {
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
      trades: sampleRow[tradesKey] || sampleRow[tradesKey.replace(/\\s+/g,' ')] || '',
      winRate: sampleRow[winKey] || '',
      ret: sampleRow[retKey] || ''
    };
    // only push if any exist
    if (item.trades || item.winRate || item.ret) backtestArray.push(item);
  });

  return { sid: sid, headers: headers, rows: matches, backtests: backtestArray, groups: listConfig().groups };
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
  try { return JSON.parse(raw); } catch(e) { return {}; }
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