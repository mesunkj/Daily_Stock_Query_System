/**
 * Unified Stock System v4.9 (Refined Tracking & Filters)
 * Backend logic: Optimized Multi-Sheet Queries & Metadata.
 */

const SHEET_ID = '1Rl1XHaknG5JGE3Y2fq00ESUGN_nYvrmAtr93TsZlBu4';
const SHEET_NAME = 'StockInfo';
const TRACKING_SHEET = 'User_Tracking';
const LOG_SHEET = 'AI_Analysis_Log';
const DEFAULT_PAGE_SIZE = 20;

function doGet() {
    return HtmlService.createTemplateFromFile('index')
        .evaluate()
        .setTitle('AI 股票綜合管理系統 v4.7')
        .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
}

function include(filename) {
    return HtmlService.createTemplateFromFile(filename).evaluate().getContent();
}

// ---------- 1. Optimized Data Loading ----------

function _loadSheetData() {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) throw new Error('Sheet not found');
    const values = sheet.getDataRange().getValues();
    if (values.length <= 1) return { headers: values[0] || [], rows: [] };

    const headers = values[0].map(h => String(h).trim());
    const rows = values.slice(1);

    const sidIdx = headers.findIndex(h => String(h).toUpperCase() === 'SID');
    if (sidIdx === -1) return { headers, rows };

    // Group by SID, getting the latest row if date exists, else just grab the first found
    const dateIdx = headers.indexOf('Date');
    const dict = {};
    rows.forEach(r => {
        const sid = String(r[sidIdx]).trim();
        if (!sid) return;

        let dTime = 0;
        if (dateIdx !== -1 && r[dateIdx]) {
            const dt = new Date(r[dateIdx]);
            if (!isNaN(dt)) dTime = dt.getTime();
        }

        if (!dict[sid] || dTime > dict[sid].time) {
            dict[sid] = { time: dTime, row: r };
        }
    });

    const filtered = Object.values(dict).map(x => x.row);
    return { headers, rows: filtered };
}

function listConfig() {
    const { headers, rows } = _loadSheetData();
    const out = { headers, fields: {}, groups: { Basic: [], Financial: [], Technical: [], Backtest: [] }, subGroupsMap: {} };

    headers.forEach((h, i) => {
        const meta = _getFieldMetaData(h);
        if (meta.group === 'Excluded') return;

        const distinct = new Set();
        let type = 'string';
        for (let r = 0; r < Math.min(rows.length, 500); r++) {
            const v = rows[r][i];
            if (v !== '' && v !== null && v !== undefined) {
                distinct.add(String(v));
                if (typeof v === 'number') type = 'number';
                if (typeof v === 'boolean') type = 'boolean';
            }
        }
        const distinctArr = Array.from(distinct).sort();
        const isCategorical = distinctArr.length > 0 && distinctArr.length <= 40;

        out.fields[h] = {
            name: String(h),
            type: String(type),
            distinctValues: isCategorical ? distinctArr.map(String) : [],
            isCategorical: Boolean(isCategorical),
            group: String(meta.group),
            subGroup: String(meta.subGroup),
            isQueryable: Boolean(meta.isQueryable)
        };

        if (!out.groups[meta.group]) out.groups[meta.group] = [];
        out.groups[meta.group].push(h);

        if (meta.isQueryable) {
            if (!out.subGroupsMap[meta.group]) out.subGroupsMap[meta.group] = {};
            if (!out.subGroupsMap[meta.group][meta.subGroup]) out.subGroupsMap[meta.group][meta.subGroup] = [];
            out.subGroupsMap[meta.group][meta.subGroup].push(h);
        }
    });
    return out;
}

function _getFieldMetaData(h) {
    if (h === 'Date' || h === 'link') return { group: 'Excluded', isQueryable: false };
    if (/(win rate|return|__)/i.test(h)) return { group: 'Backtest', subGroup: h.includes('_M_') ? '月線績效' : '日線績效', isQueryable: !h.includes('# Trades') };
    if (/(eps|roe|殖利|本益|淨值|營益|收入|季增|年增)/i.test(h)) return { group: 'Financial', subGroup: '財務獲利', isQueryable: true };
    if (/(ma|m05|m20|m60|k$|d$|j$|rsv|dif|dem|osc|vol|open|high|low|p4_|p6_)/i.test(h)) return { group: 'Technical', subGroup: h.startsWith('M_') || h.startsWith('月_') ? '月線指標' : '技術指標', isQueryable: true };
    return { group: 'Basic', subGroup: '基礎資訊', isQueryable: true };
}

// ---------- 2. High-Performance Query Engine ----------

function queryStockList(params) {
    const { q = '', filters = {}, page = 1, view = 'explorer' } = params;
    const { headers, rows } = _loadSheetData();
    if (rows.length === 0) return { total: 0, page, pageSize: DEFAULT_PAGE_SIZE, items: [] };

    // 1. Bulk Load Tracking & AI Logs once to avoid infinite hanging
    const trackingMap = _getTrackingMap();
    const aiLogMap = _getAiLogMap();

    // 2. Prepare Filters
    let finalFilters = { ...filters };
    if (q.startsWith('#')) {
        const aiParams = _translateNLToParams(q);
        finalFilters = { ...finalFilters, ...aiParams.filters };
    }

    // 3. Process & Filter
    const filtered = [];

    // Extract raw text excluding hashtags (e.g. "#黃金交叉 1102 1146" -> "1102 1146")
    const pureText = q.replace(/#[\w\u4e00-\u9fa5]+/g, '').trim().toLowerCase();
    const searchTerms = pureText ? pureText.split(/\s+/) : [];

    rows.forEach(r => {
        const item = {};
        headers.forEach((h, i) => item[h] = r[i] !== undefined && r[i] !== null ? r[i] : '');
        const sid = String(item.sid || item.SID || '').trim();
        const name = String(item.name || item.Name || '').trim().toLowerCase();

        if (!sid) return; // Skip empty rows

        // Tab specific view
        const status = trackingMap[sid];
        if (view === 'manager') {
            if (!status) return;
            const subView = params.subView || 'watchlist'; // 'watchlist' or 'portfolio'
            if (subView === 'watchlist' && status !== 'WATCHING') return;
            if (subView === 'portfolio' && status !== 'HOLDING') return;
        } else if (view === 'history') {
            if (status !== 'HISTORY') return;
        }

        // Search Match (must match ANY search term strictly for SID, or partially for Name)
        if (searchTerms.length > 0) {
            const sidStr = sid.toLowerCase();
            let textMatch = false;
            for (let t of searchTerms) {
                // Exact SID match or partial SID match or partial Name match
                if (sidStr === t || sidStr.includes(t) || name.includes(t)) {
                    textMatch = true; break;
                }
            }
            if (!textMatch) return;
        }

        // Advance Filters Match
        let matchAll = true;
        for (const field in finalFilters) {
            if (!_matchCondition(item[field], finalFilters[field])) {
                matchAll = false; break;
            }
        }
        if (matchAll) filtered.push({ ...item, sid, name });
    });

    const pageSize = (view === 'explorer') ? DEFAULT_PAGE_SIZE : filtered.length || 1;
    const items = filtered.slice((page - 1) * pageSize, page * pageSize).map(it => {
        const log = aiLogMap[it.sid];
        return {
            ...it,
            aiQuickVerdict: log ? log.summary : _localTechnicalEval(it),
            aiScore: log ? log.score : null,
            trackingStatus: trackingMap[it.sid] || ""
        };
    });

    return { total: filtered.length, page, pageSize, items };
}

function _translateNLToParams(query) {
    const f = {};
    if (query.includes('#黃金交叉')) f['P4_cross up'] = true;
    if (query.includes('#量大')) f['Volume'] = { min: 2000 };
    if (query.includes('#強勢')) {
        f['Close'] = { min: 'M05' }; // This is a special condition handled in _matchCondition
        f['CRate'] = { min: 0.1 };
    }
    return { filters: f };
}

function _matchCondition(val, cond) {
    if (cond === undefined || cond === null || cond === '') return true;
    if (typeof cond === 'boolean') {
        const v = String(val).toLowerCase().trim();
        const bVal = (v === 'true' || v === '1' || val === true || val === 1);
        return bVal === cond;
    }
    if (Array.isArray(cond)) return cond.map(String).includes(String(val));
    if (typeof cond === 'object') {
        const num = parseFloat(val);
        if (isNaN(num)) return false;
        if (cond.min !== undefined && num < cond.min) return false;
        if (cond.max !== undefined && num > cond.max) return false;
        return true;
    }
    return String(val).toLowerCase().includes(String(cond).toLowerCase());
}

// ---------- 3. Bulk Data Helpers (CRITICAL Performance Fix) ----------

function _getTrackingMap() {
    const map = {};
    try {
        const ss = SpreadsheetApp.openById(SHEET_ID);
        const s = ss.getSheetByName(TRACKING_SHEET);
        if (!s) return map;
        const d = s.getDataRange().getValues();
        for (let i = 1; i < d.length; i++) {
            const sid = String(d[i][0]).trim();
            if (sid) map[sid] = String(d[i][2]).trim(); // Status column
        }
    } catch (e) { console.error("Tracking map failed:", e); }
    return map;
}

function _getAiLogMap() {
    const map = {};
    try {
        const ss = SpreadsheetApp.openById(SHEET_ID);
        const s = ss.getSheetByName(LOG_SHEET);
        if (!s) return map;
        const d = s.getDataRange().getValues();
        // Since we want the LATEST log, we iterate forward and overwrite, or backward and break
        for (let i = 1; i < d.length; i++) {
            const sid = String(d[i][1]);
            if (sid) map[sid] = { date: d[i][0], score: d[i][3], summary: d[i][4] };
        }
    } catch (e) { }
    return map;
}

// ---------- 4. Persistence & Detail ----------

function saveFilter(name, obj) {
    const p = PropertiesService.getUserProperties();
    const all = JSON.parse(p.getProperty('user_filters') || '{}');
    all[name] = obj;
    p.setProperty('user_filters', JSON.stringify(all));
    return true;
}

function loadFilters() {
    return JSON.parse(PropertiesService.getUserProperties().getProperty('user_filters') || '{}');
}

function deleteFilter(name) {
    const p = PropertiesService.getUserProperties();
    const all = JSON.parse(p.getProperty('user_filters') || '{}');
    delete all[name];
    p.setProperty('user_filters', JSON.stringify(all));
    return true;
}

function saveUserTerms(terms) {
    PropertiesService.getUserProperties().setProperty('user_terms', JSON.stringify(terms));
    return true;
}

function loadUserTerms() {
    const defaultTerms = [
        { label: '#黃金交叉', query: '#黃金交叉' },
        { label: '#量大', query: '#量大' },
        { label: '#強勢', query: '#強勢' }
    ];
    const stored = PropertiesService.getUserProperties().getProperty('user_terms');
    return stored ? JSON.parse(stored) : defaultTerms;
}

function getStockDetail(sid) {
    const { headers, rows } = _loadSheetData();
    const sidIdx = headers.findIndex(h => String(h).toUpperCase() === 'SID');
    if (sidIdx === -1) return null;

    const match = rows.find(r => String(r[sidIdx]).trim() === String(sid).trim());
    if (!match) return null;

    const data = {};
    headers.forEach((h, i) => data[h] = match[i] !== undefined && match[i] !== null ? match[i] : '');
    const aiLog = _getAiLogMap()[sid];
    return { sid, data, log: aiLog || null };
}

function updateUserTracking(sid, status, extra) {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    let sheet = ss.getSheetByName(TRACKING_SHEET);
    if (!sheet) {
        sheet = ss.insertSheet(TRACKING_SHEET);
        sheet.appendRow(['sid', 'name', 'Status', 'entryPrice', 'quantity', 'entryDate', 'motivation']);
    }
    const data = sheet.getDataRange().getValues();
    let rowIndex = -1;
    for (let i = 1; i < data.length; i++) if (String(data[i][0]) === String(sid)) { rowIndex = i + 1; break; }

    const mainRows = _loadSheetData().rows;
    const main = mainRows.find(r => String(r[0]) === String(sid));

    let existingPrice = '';
    let existingDate = '';
    if (rowIndex > 0) {
        existingPrice = data[rowIndex - 1][3];
        existingDate = data[rowIndex - 1][5];
    }
    const finalPrice = existingPrice !== '' ? existingPrice : (extra.price || '');
    const finalDate = existingDate !== '' ? existingDate : new Date();

    const rowData = [sid, main ? main[1] : '', status, finalPrice, extra.qty || '', finalDate, extra.motivation || ''];

    if (status === 'REMOVE') { if (rowIndex > 0) sheet.deleteRow(rowIndex); }
    else if (rowIndex > 0) sheet.getRange(rowIndex, 1, 1, rowData.length).setValues([rowData]);
    else sheet.appendRow(rowData);
    return { success: true, status };
}

function triggerLogAnalysis(sid) {
    // Stub function for AI Update capability
    // Placeholder to prevent failure payload on UI before Phase 3 backend LLM is merged.
    return { success: true, message: "AI Update Requested: Stub" };
}

function _localTechnicalEval(it) {
    const close = parseFloat(it.Close);
    const m05 = parseFloat(it.M05);
    if (!isNaN(close) && !isNaN(m05) && close > m05) return "🟢 強勢 (站上5MA)";
    if (it['P4_cross up'] == 1 || it['P4_cross up'] === true) return "🔥 黃金交叉訊號";
    return "⚪ 中性觀望";
}
