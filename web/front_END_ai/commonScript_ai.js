<script>
{/* <script> */ }

{/* <script> */ }
// Frontend logic (mobile-first UI)
// Responsibilities:
// - load config (fields + groups + field types)
// - dynamically build filter UI for all fields
// - apply filters and request server-side paged results
// - render one-line items; on click expand detail, tabs, backtest grouping
// - save / load / delete user filters via backend
const FIELD_LABELS = {
  'sid' : '股票代碼', 'name' : '股票名稱', 'iclass' : '產業分類', 
  'Date' : '資料日期', 'Close' : '收盤價', 'DIF<-0.1' : 'DIF差離值(小於0.1)', 
  'V>1000' : '量大於1000', 'RSV<5.9' : 'RSV 是否小於 5.9（超賣區 1）高於80(超買區 0)', 'C>05' : '是否高於5日均線', 
  'dn Trend' : '是否為下降趨勢（TRUE=1，FALSE=0）', 'Volume' : '成交量', 'CRate' : '漲跌價差', 
  'RSV' : 'RSV 小於 5.9（超賣）高於80(超買)', 'K' : 'K 技術指標交叉判斷進出場點', 'DIF' : 'MACD 指標三要素：DIF差離值', 
  'StateInfo' : '股票當前狀態分類（上升 / 上升回檔 / 下降反彈 / 下降）(股票運行方向StateInfo)', 'ProcessState' : '六階段市場週期標示（P1~P6）(策略流程控制)', 'P0_1st K<20' : 'K 值首次低於 20（超賣區P0_1st K<20）', 
  'P4_cross up' : '黃金交叉（買點P4_cross up）', 'P6_cross down' : '死亡交叉（賣點P6_cross down）', 'MBP' : '買點 (MBP) ', 
  'link' : '詳細連結', '本益比' : '本益比', '股價淨值比' : '股價淨值比', 
  'Open' : '開盤價', 'High' : '最高價', 'Low' : '最低價', 
  'M05' : '5日移動平均線(M05)', 'M20' : '20日移動平均線(M20)', 'M60' : '60日移動平均線(M60)', 
  'D' : 'D 技術指標交叉判斷進出場點', 'J' : 'J 技術指標交叉判斷進出場點', 'DEM' : 'MACD 指標三要素：DEM訊號線', 
  'OSC' : 'MACD 指標三要素：OSC震盪值', 'long trend' : '基於 MA60 的長期趨勢', 'short trend' : '基於 MA20 的短期趨勢', 
  '殖利率(%)' : '殖利率(%)', '月均價' : '月均價', '月均量' : '月均量', 
  '每股稅後盈餘(元)EPS' : '每股稅後盈餘(元)EPS', 'ROE' : '股東權益報酬率(公司獲利效率評估ROE)', '營益率' : '營益率', 
  '本業收入比率' : '本業收入比率', '季增率%' : '季增率%', '年增率%' : '年增率%', 

  'KDJ_M_LUp__# Trades' : 'KDJ_M_LUp(策略觸發的交易次數)', 'KDJ_M_LUp__Win Rate [%]' : 'KDJ_M_LUp(策略的勝率)', 'KDJ_M_LUp__Return [%]' : 'KDJ_M_LUp(策略的平均報酬率)', 
  'KDJ_M_GUp__# Trades' : 'KDJ_M_GUp(策略觸發的交易次數)', 'KDJ_M_GUp__Win Rate [%]' : 'KDJ_M_GUp(策略的勝率)', 'KDJ_M_GUp__Return [%]' : 'KDJ_M_GUp(策略的平均報酬率)', 
  'KDJ_D_LUp__# Trades' : 'KDJ_D_LUp(策略觸發的交易次數)', 'KDJ_D_LUp__Win Rate [%]' : 'KDJ_D_LUp(策略的勝率)', 'KDJ_D_LUp__Return [%]' : 'KDJ_D_LUp(策略的平均報酬率)', 
  'KDJ_D_GUp__# Trades' : 'KDJ_D_GUp(策略觸發的交易次數)', 'KDJ_D_GUp__Win Rate [%]' : 'KDJ_D_GUp(策略的勝率)', 'KDJ_D_GUp__Return [%]' : 'KDJ_D_GUp(策略的平均報酬率)', 
  'KDJ_M_LDn__# Trades' : 'KDJ_M_LDn(策略觸發的交易次數)', 'KDJ_M_LDn__Win Rate [%]' : 'KDJ_M_LDn(策略的勝率)', 'KDJ_M_LDn__Return [%]' : 'KDJ_M_LDn(策略的平均報酬率)', 
  'rsv_M_LUp__# Trades' : 'rsv_M_LUp(策略觸發的交易次數)', 'rsv_M_LUp__Win Rate [%]' : 'rsv_M_LUp(策略的勝率)', 'rsv_M_LUp__Return [%]' : 'rsv_M_LUp(策略的平均報酬率)', 
  'rsv_M_GUp__# Trades' : 'rsv_M_GUp(策略觸發的交易次數)', 'rsv_M_GUp__Win Rate [%]' : 'rsv_M_GUp(策略的勝率)', 'rsv_M_GUp__Return [%]' : 'rsv_M_GUp(策略的平均報酬率)', 
  'BDT_M__# Trades' : 'BDT_M(策略觸發的交易次數)', 'BDT_M__Win Rate [%]' : 'BDT_M(策略的勝率)', 'BDT_M__Return [%]' : 'BDT_M(策略的平均報酬率)', 
  'KDJ_D_LDn__# Trades' : 'KDJ_D_LDn(策略觸發的交易次數)', 'KDJ_D_LDn__Win Rate [%]' : 'KDJ_D_LDn(策略的勝率)', 'KDJ_D_LDn__Return [%]' : 'KDJ_D_LDn(策略的平均報酬率)', 
  'rsv_D_LUp__# Trades' : 'rsv_D_LUp(策略觸發的交易次數)', 'rsv_D_LUp__Win Rate [%]' : 'rsv_D_LUp(策略的勝率)', 'rsv_D_LUp__Return [%]' : 'rsv_D_LUp(策略的平均報酬率)', 
  'rsv_D_GUp__# Trades' : 'rsv_D_GUp(策略觸發的交易次數)', 'rsv_D_GUp__Win Rate [%]' : 'rsv_D_GUp(策略的勝率)', 'rsv_D_GUp__Return [%]' : 'rsv_D_GUp(策略的平均報酬率)', 
  'BDT_D__# Trades' : 'BDT_D(策略觸發的交易次數)', 'BDT_D__Win Rate [%]' : 'BDT_D(策略的勝率)', 'BDT_D__Return [%]' : 'BDT_D(策略的平均報酬率)', 
  'SMA_D__# Trades' : 'SMA_D(策略觸發的交易次數)', 'SMA_D__Win Rate [%]' : 'SMA_D(策略的勝率)', 'SMA_D__Return [%]' : 'SMA_D(策略的平均報酬率)', 
  'MACD_D__# Trades' : 'MACD_D(策略觸發的交易次數)', 'MACD_D__Win Rate [%]' : 'MACD_D(策略的勝率)', 'MACD_D__Return [%]' : 'MACD_D(策略的平均報酬率)', 
  'MACD_M__# Trades' : 'MACD_M(策略觸發的交易次數)', 'MACD_M__Win Rate [%]' : 'MACD_M(策略的勝率)', 'MACD_M__Return [%]' : 'MACD_M(策略的平均報酬率)', 

  'M_Close' : '月_收盤價', 'M_Volume' : '月_成交量', 'M_Open' : '月_開盤價', 
  'M_High' : '月_最高價', 'M_Low' : '月_最低價', 'M_M05' : '月_5日移動平均線(M05)', 
  'M_M20' : '月_20日移動平均線(M20)', 'M_M60' : '月_60日移動平均線(M60)', 'M_K' : '月_K 技術指標交叉判斷進出場點', 
  'M_RSV' : '月_RSV 小於 5.9（超賣）高於80(超買)', 'M_D' : '月_D 技術指標交叉判斷進出場點', 'M_J' : '月_J 技術指標交叉判斷進出場點', 
  'M_DIF' : '月_MACD 指標三要素：DIF差離值', 'M_DEM' : '月_MACD 指標三要素：DEM訊號線', 'M_OSC' : '月_MACD 指標三要素：OSC震盪值', 
  'M_DIF<-0.1' : '月_DIF差離值(小於0.1)', 'M_RSV<5.9' : '月_RSV 是否小於 5.9（超賣區 1）高於80(超買區 0)', 'M_C>05' : '月_是否高於5日均線', 
  'MSP' : '月_賣點 (MSP) ', 'M_P0_1st K<20' : '月_K 值首次低於 20（超賣區P0_1st K<20）', 'M_P4_cross up' : '月_黃金交叉（買點P4_cross up）', 
  'M_P6_cross down' : '月_死亡交叉（賣點P6_cross down）'
};

let currentPage = 1;
let currentPageSize = 20;
let currentFilters = {}; // maps field->cond
let currentQ = '';
let configCache = null;

function $(id){ return document.getElementById(id); }

function init() {
  // hook buttons
  $('btnFilters').addEventListener('click', toggleFilterPanel);
  
  // [修正] 確保按鈕事件監聽器正確綁定，解決重置後失效問題
  $('btnApply').addEventListener('click', () => { currentPage = 1; applyFilters(); });
  $('btnClear').addEventListener('click', clearFilters); // 使用修正後的 clearFilters
  $('btnSaveFilter').addEventListener('click', saveFilter);
  
  $('globalQ').addEventListener('keyup', e => { if (e.key === 'Enter') { currentPage = 1; applyFilters(); } });

  // load config
  google.script.run.withSuccessHandler(buildFilterUI).listConfig();
  // load saved filters
  google.script.run.withSuccessHandler(renderSavedFilters).loadFilters();
  // initial query
  applyFilters();
}

function toggleFilterPanel() {
  const p = $('filterPanel');
  p.classList.toggle('collapsed');
}

// [修正] 重寫 buildFilterUI 以支援多層次 Accordion 和「不限制」選項，並加入多選單擊取消功能
function buildFilterUI(cfg) {
  // cfg: { ..., subGroupsMap: { Basic: { '識別與分類': [...], ... }, ... } }
  configCache = cfg;
  const container = $('filterGroups');
  container.innerHTML = '';
  const subGroupsMap = cfg.subGroupsMap || {};
  
  // 主分組順序
  const groupOrder = [
    { key: 'Common', label: '常用' },
    { key: 'Basic', label: '基本' },
    { key: 'Financial', label: '財務' },
    { key: 'Technical', label: '技術' },
    { key: 'Backtest', label: '回測' }
  ];

  // 定義常用欄位
  const commonFields = ['sid', 'name', 'iclass', 'Close', 'CRate', 'StateInfo'];

  // 遍歷五大分組
  groupOrder.forEach(g => {
    let subGroups;
    if (g.key === 'Common') {
      subGroups = { '常用查詢': commonFields };
    } else {
      subGroups = subGroupsMap[g.key];
    }
    
    if (!subGroups || Object.keys(subGroups).length === 0) return;

    // === 主分組 Accordion ===
    const mainSection = document.createElement('div');
    mainSection.className = 'filter-main-section collapsed'; // 預設收合
    mainSection.classList.add(`group-${g.key.toLowerCase()}`); 

    const mainHeader = document.createElement('div');
    mainHeader.className = 'filter-main-header';
    mainHeader.textContent = g.label;
    mainHeader.addEventListener('click', () => {
      mainSection.classList.toggle('collapsed');
    });

    const mainBody = document.createElement('div');
    mainBody.className = 'filter-main-body';
    mainSection.appendChild(mainHeader);
    mainSection.appendChild(mainBody);
    
    // 遍歷子分組
    const subGroupKeys = Object.keys(subGroups);
    subGroupKeys.forEach(subLabel => {
        const fields = subGroups[subLabel];
        
        // === 子分組 Accordion ===
        const subSection = document.createElement('div');
        subSection.className = 'filter-sub-section collapsed';

        const subHeader = document.createElement('div');
        subHeader.className = 'filter-sub-header';
        subHeader.textContent = subLabel;
        subHeader.addEventListener('click', () => {
            subSection.classList.toggle('collapsed');
        });

        const subBody = document.createElement('div');
        subBody.className = 'filter-sub-body';
        subSection.appendChild(subHeader);
        subSection.appendChild(subBody);

        // 生成欄位
        fields.forEach(fieldName => {
            const fieldCfg = cfg.fields[fieldName];
            if (!fieldCfg || !fieldCfg.isQueryable) return; 

            const wrapper = document.createElement('div');
            wrapper.style.width = '100%';
            wrapper.className = 'filter-field-wrapper';

            // === 各欄位型別生成邏輯 ===
            if (fieldCfg.isCategorical && fieldCfg.distinctValues.length > 0) {
              const label = createLabelWithTooltip(fieldName);

              const select = document.createElement('select');
              select.multiple = true;
              select.dataset.field = fieldName;
              select.className = 'input';
              
              fieldCfg.distinctValues.forEach(v => {
                const opt = document.createElement('option');
                opt.value = v;
                opt.text = v;
                select.appendChild(opt);
              });

              // [修正 2] 增加多選框的單擊切換功能
              select.addEventListener('mousedown', function(e) {
                // 阻止預設的 mousedown 行為 (通常需要 Ctrl/Cmd 才能取消選取)
                e.preventDefault();
                
                const option = e.target;
                if (option.tagName === 'OPTION') {
                    // 切換選項的選取狀態
                    option.selected = !option.selected;
                    // 阻止上浮事件，確保點擊只影響當前選項
                    e.stopPropagation();
                }
              });
              select.addEventListener('change', function() {
                  // 在 change 事件中不執行任何操作，讓 mousedown 處理選取狀態，
                  // 這樣在 applyFilters 時，我們可以讀取正確的 selectedOptions
                  // 這裡可以選擇性地觸發視覺更新，但通常瀏覽器會處理。
              });

              wrapper.appendChild(label);
              wrapper.appendChild(select);

            } else if (fieldCfg.type === 'number') {
              const label = createLabelWithTooltip(fieldName);
              const min = document.createElement('input');
              min.placeholder = 'Min';
              min.className = 'input';
              min.dataset.field = fieldName;
              min.dataset.mode = 'min';
              const max = document.createElement('input');
              max.placeholder = 'Max';
              max.className = 'input';
              max.dataset.field = fieldName;
              max.dataset.mode = 'max';

              wrapper.appendChild(label);
              const inputGroup = document.createElement('div');
              inputGroup.className = 'input-group-range'; 
              inputGroup.appendChild(min);
              inputGroup.appendChild(max);
              wrapper.appendChild(inputGroup);

            } else if (fieldCfg.type === 'boolean' || (fieldCfg.isCategorical && fieldCfg.distinctValues.length <= 2)) {
              const label = createLabelWithTooltip(fieldName);

              const sel = document.createElement('select');
              sel.className = 'input';
              sel.dataset.field = fieldName;
              // [修正] 布林值加入「不限制」選項 (空值 "")
              sel.innerHTML = '<option value="">-- 不限制 --</option><option value="true">是 (TRUE/1)</option><option value="false">否 (FALSE/0)</option>';
              wrapper.appendChild(label);
              wrapper.appendChild(sel);

            } else {
              // string fallback (categorical or simple string)
              const label = createLabelWithTooltip(fieldName);
              const input = document.createElement('input');
              input.className = 'input';
              input.placeholder = '包含...';
              input.dataset.field = fieldName;
              wrapper.appendChild(label);
              wrapper.appendChild(input);
            }

            subBody.appendChild(wrapper);
        });
        
        mainBody.appendChild(subSection);
    });

    container.appendChild(mainSection);
  });
}
function createLabelWithTooltip(fieldName) {
  const label = document.createElement('label');
  const desc = FIELD_LABELS[fieldName] || fieldName;
  let labelText = desc, tooltipText = '';
  const match = desc.match(/(.+?)（(.+?)）/);
  if (match) {
    labelText = match[1].trim();
    tooltipText = match[2].trim();
  }
  label.textContent = labelText;
  if (tooltipText) {
    label.classList.add('has-tooltip');
    label.dataset.tooltip = tooltipText;
  }
  return label;
}


function gatherFilterObject() {
  if (!configCache) return {};
  const obj = {};
  // global q
  currentQ = $('globalQ').value.trim();
  // iterate groups fields
  const container = $('filterGroups');
  // inputs inside container
  const inputs = container.querySelectorAll('[data-field]');
  inputs.forEach(inp => {
    const field = inp.dataset.field;
    if (!field) return;
    if (inp.tagName === 'SELECT' && inp.multiple) {
      // multi-select categorical
      const vals = Array.from(inp.selectedOptions).map(o => o.value).filter(v => v !== '');
      if (vals.length > 0) obj[field] = vals;
    } else if (inp.tagName === 'SELECT') {
      const v = inp.value;
      
      // [修正] 如果單選/布林值選到「不限制」(值為 "")，則跳過
      if (v === "") return; 
      
      obj[field] = (v === 'true' ? true : (v === 'false' ? false : v));
    } else if (inp.type === 'date') {
      // date inputs will be handled via mode attributes
      const mode = inp.dataset.mode;
      const v = inp.value;
      if (v) {
        if (!obj[field]) obj[field] = {};
        if (mode === 'from') obj[field].min = v;
        if (mode === 'to') obj[field].max = v;
      }
    } else if (inp.dataset.mode === 'min' || inp.dataset.mode === 'max') {
      const mode = inp.dataset.mode;
      const v = inp.value;
      if (v !== '') {
        if (!obj[field]) obj[field] = {};
        if (mode === 'min') obj[field].min = Number(v);
        if (mode === 'max') obj[field].max = Number(v);
      }
    } else {
      // text input
      const v = inp.value.trim();
      if (v !== '') obj[field] = v;
    }
  });
  return obj;
}

function applyFilters() {
  currentFilters = gatherFilterObject();
  requestList();
}

// [修正] 重寫 clearFilters，確保重置功能穩定
function clearFilters() {
  // clear all inputs
  const container = $('filterGroups');
  if (!container) return;
  container.querySelectorAll('input,select').forEach(i => {
    if (i.multiple) Array.from(i.options).forEach(o => o.selected = false);
    else i.value = ''; // 將單選和輸入框值設為空，包括「不限制」
  });
  $('globalQ').value = '';
  currentFilters = {};
  currentQ = '';
  currentPage = 1;
  
  // 重新執行查詢，確保列表更新為無篩選狀態
  requestList(); 
  showToast('已清除所有篩選條件');
}

function saveFilter() {
  const name = $('saveFilterName').value.trim();
  if (!name) { alert('請輸入要儲存的篩選名稱'); return; }
  const filterObj = { q: $('globalQ').value.trim(), filters: gatherFilterObject() };
  google.script.run.withSuccessHandler(ok=>{
    alert('已儲存');
    renderSavedFiltersFromBackend();
  }).saveFilter(name, filterObj);
}

function renderSavedFilters(filters) {
  const container = $('savedFilters');
  container.innerHTML = '';
  const keys = Object.keys(filters || {});
  if (keys.length === 0) { container.innerHTML = '<small class="muted">無儲存篩選</small>'; return; }
  keys.forEach(k => {
    const btn = document.createElement('button'); btn.className='btn'; btn.textContent=k;
    btn.addEventListener('click', ()=> {
      // apply filter
      const obj = filters[k];
      populateFiltersFromObj(obj);
      applyFilters();
    });
    const del = document.createElement('button'); del.className='btn'; del.textContent='✖';
    del.addEventListener('click', ()=> {
      if (!confirm('刪除 ' + k + ' ?')) return;
      google.script.run.withSuccessHandler(()=>renderSavedFiltersFromBackend()).deleteFilter(k);
    });
    container.appendChild(btn); container.appendChild(del);
  });
}

function renderSavedFiltersFromBackend() {
  google.script.run.withSuccessHandler(renderSavedFilters).loadFilters();
}

function populateFiltersFromObj(obj) {
  if (!obj) return;
  $('globalQ').value = obj.q || '';
  const container = $('filterGroups');
  container.querySelectorAll('[data-field]').forEach(el => {
    const field = el.dataset.field;
    const v = obj.filters ? obj.filters[field] : undefined;
    if (v === undefined) {
      if (el.multiple) Array.from(el.options).forEach(o => o.selected = false);
      else el.value = '';
      return;
    }
    if (Array.isArray(v)) {
      // multi-select
      Array.from(el.options).forEach(o => { o.selected = v.indexOf(o.value) !== -1; });
    } else if (typeof v === 'object' && (v.min !== undefined || v.max !== undefined)) {
      if (el.dataset.mode === 'min') el.value = v.min || '';
      else if (el.dataset.mode === 'max') el.value = v.max || '';
      else {
        // set the paired inputs
        // find inputs with same data-field and proper mode
        const minEl = container.querySelector(`[data-field='${field}'][data-mode='min']`);
        const maxEl = container.querySelector(`[data-field='${field}'][data-mode='max']`);
        if (minEl) minEl.value = v.min || '';
        if (maxEl) maxEl.value = v.max || '';
      }
    } else {
      // For boolean/single select, v should be 'true', 'false', or string.
      // If v is true/false, it converts to 'true'/'false' string for select.value
      el.value = String(v); 
    }
  });
}

function requestList() {
  const params = {
    q: $('globalQ').value.trim(),
    filters: currentFilters,
    page: currentPage,
    pageSize: currentPageSize, // Using the default from backend or a new control if implemented
    sortBy: '', sortDir: 'desc'
  };
  // show skeleton
  $('resultList').innerHTML = '<div class="card">查詢中...</div>';
  $('querySummary').innerHTML = ''; // 清除舊摘要
  google.script.run.withSuccessHandler(renderList).queryStockList(params);
}

function renderList(resp) {
  console.log('total=', resp.total, 'pageSize=', resp.pageSize);

  const list = $('resultList');
  list.innerHTML = '';
  if (!resp || !resp.items || resp.items.length === 0) {
    list.innerHTML = '<div class="card">查無資料</div>';
    $('pager').innerHTML = '';
    showQuerySummary(currentFilters, 0);
    return;
  }

  // === 顯示查詢條件與筆數 ===
  showQuerySummary(currentFilters, resp.total || resp.items.length);

  // 列表渲染
  resp.items.forEach((item,index) => {
    const div = document.createElement('div'); div.className='item card';
    const left = document.createElement('div'); left.className='left';
    
    const title = document.createElement('div');
    title.className = 'title';

    // SID + Name + iclass
    const sidSpan = document.createElement('span');
    sidSpan.textContent = item.sid + ' ';

    let nameNode;
    if (item.link && item.link.trim() !== '') {
      nameNode = document.createElement('a');
      nameNode.href = item.link;
      nameNode.target = '_blank';
      nameNode.rel = 'noopener noreferrer';
      nameNode.textContent = item.name;
      nameNode.className = 'stock-link';
    } else {
      nameNode = document.createElement('span');
      nameNode.textContent = item.name;
    }

    // 類別文字
    const iclassSpan = document.createElement('span');
    iclassSpan.textContent = ` (${item.iclass})`;

    title.appendChild(sidSpan);
    title.appendChild(nameNode);
    title.appendChild(iclassSpan);

    const meta = document.createElement('div'); meta.className='meta';
    meta.textContent = `Close: ${item.Close} ${item.CRate ? 'CRate: ' + item.CRate : ''}`;
    left.appendChild(title); left.appendChild(meta);
    const right = document.createElement('div'); right.className='right';
    
    // [修復] 詳細資料按鈕
    const expandBtn = document.createElement('button'); expandBtn.className='btn detail-btn'; expandBtn.textContent='詳細';
    expandBtn.addEventListener('click', ()=> toggleDetail(div, item.sid, expandBtn));
    
    right.appendChild(expandBtn);
    div.appendChild(left); div.appendChild(right);
    list.appendChild(div);
  });

  // [修復] 分頁功能
  buildPager(resp.total, resp.page, resp.pageSize);
}

// [修復] 分頁邏輯重建
function buildPager(total, page, pageSize) {
  const pager = $('pager');
  if (!pager) return;
  pager.innerHTML = '';
  const totalPages = Math.ceil(total / pageSize);
  if (totalPages <= 1) return;

  const maxButtons = 5; // 最多顯示 5 個數字按鈕

  // Prev Button
  const prevBtn = document.createElement('button');
  prevBtn.className = 'btn page-btn';
  prevBtn.textContent = '上一頁';
  prevBtn.disabled = page === 1;
  prevBtn.addEventListener('click', () => {
    currentPage = page - 1;
    requestList();
  });
  pager.appendChild(prevBtn);

  let startPage = Math.max(1, page - Math.floor(maxButtons / 2));
  let endPage = Math.min(totalPages, startPage + maxButtons - 1);

  if (endPage - startPage + 1 < maxButtons) {
      startPage = Math.max(1, endPage - maxButtons + 1);
  }

  // Page buttons
  for (let i = startPage; i <= endPage; i++) {
    const pageBtn = document.createElement('button');
    pageBtn.className = 'btn page-btn';
    pageBtn.textContent = i;
    if (i === page) {
      pageBtn.classList.add('active');
    }
    pageBtn.addEventListener('click', () => {
      currentPage = i;
      requestList();
    });
    pager.appendChild(pageBtn);
  }

  // Next Button
  const nextBtn = document.createElement('button');
  nextBtn.className = 'btn page-btn';
  nextBtn.textContent = '下一頁';
  nextBtn.disabled = page === totalPages;
  nextBtn.addEventListener('click', () => {
    currentPage = page + 1;
    requestList();
  });
  pager.appendChild(nextBtn);
}


// [修復] 詳細資料按鈕邏輯
function toggleDetail(itemDiv, sid, btn) {
    const existingDetail = itemDiv.querySelector('.detail');
    
    if (existingDetail) {
        // 如果已展開，則收合
        existingDetail.remove();
        itemDiv.classList.remove('expanded');
        btn.textContent = '詳細';
        return;
    }

    // 展開前的 UI 準備
    const detailDiv = document.createElement('div');
    detailDiv.className = 'detail';
    detailDiv.innerHTML = '<div class="loading">載入詳細資料...</div>';
    itemDiv.appendChild(detailDiv);
    itemDiv.classList.add('expanded');
    btn.textContent = '收合';
    
    // 調用後端獲取完整資料
    google.script.run
        .withSuccessHandler(resp => {
            detailDiv.innerHTML = renderDetailTabs(resp);
        })
        .withFailureHandler(error => {
            detailDiv.innerHTML = `<div class="error">載入失敗: ${error}</div>`;
            console.error(error);
        })
        .getStockDetail(sid);
}


// [修復] 渲染詳細頁籤
function renderDetailTabs(resp) {
  if (!resp || !resp.rows || resp.rows.length === 0) return '<div>無詳細資料</div>';
  const data = resp.rows[0]; // 只需要最新一筆資料
  const groups = resp.groups;
  
  let html = '<div class="tabs">';
  let content = '<div class="tab-content">';
  let first = true;
  
  // Tab headers
  const tabOrder = ['Basic', 'Financial', 'Technical', 'Backtest'];

  tabOrder.forEach(groupKey => {
    const label = groupKey === 'Basic' ? '基本資料' : 
                  groupKey === 'Financial' ? '財務指標' : 
                  groupKey === 'Technical' ? '技術指標' : '回測績效';
    
    html += `<div class="tab ${groupKey.toLowerCase()}-tab ${first ? 'active' : ''}" data-tab="${groupKey.toLowerCase()}">${label}</div>`;

    // Tab panels
    content += `<div class="tabPanel ${groupKey.toLowerCase()}-panel" data-panel="${groupKey.toLowerCase()}" style="display: ${first ? 'block' : 'none'};">`;

    if (groupKey === 'Backtest') {
        // [修復] Backtest 專門渲染
        content += `<div class="grid-3 backtest-grid">`;
        if (resp.backtests && resp.backtests.length > 0) {
            resp.backtests.forEach(b => {
                content += `<div class="backtest-item">
                    <strong>${b.name}</strong>
                    <div class="kv">次數: ${b.trades || '-'}</div>
                    <div class="kv">勝率: ${b.winRate !== undefined ? b.winRate + '%' : '-'}</div>
                    <div class="kv">報酬: ${b.ret !== undefined ? b.ret + '%' : '-'}</div>
                </div>`;
            });
        } else {
            content += '<div>無策略回測資料</div>';
        }
        content += '</div>';
    } else {
        // Basic/Financial/Technical 使用 Key-Value 列表
        const keys = groups[groupKey];
        content += buildKeyValues(keys, data);
    }

    content += '</div>'; // end tabPanel
    first = false;
  });
  
  html += '</div>'; // end tabs
  content += '</div>'; // end tab-content
  
  // [新增] AI 深度分析按鈕區域 - 放在頁籤內容下方
  const sid = resp.sid || data.sid; // [修復] 確保取得股票代碼
  const aiHtml = `
    <div class="ai-analysis-action" style="margin-top: 20px; text-align: center; border-top: 1px solid #eee; padding-top: 15px; position: relative;">
      <button class="btn btn-primary" id="btnRunAI-${sid}" onclick="callGeminiAnalysis('${sid}')" style="background-color: #4a90e2; color: white; padding: 10px 24px; border-radius: 8px; border: none; cursor: pointer; font-weight: bold; box-shadow: 0 2px 4px rgba(74,144,226,0.3);">✨ AI 深度分析與專家評分</button>
      <button id="btnCopyAI-${sid}" style="display: none; margin-left:10px; padding: 8px 15px; border-radius: 6px; border: 1px solid #ccc; background: #fff; cursor: pointer; font-size: 13px;">📋 複製建議</button>
    </div>
    <div id="ai-result-${sid}" class="ai-result-box" style="margin-top: 15px; padding: 20px; border: 1px solid #4a90e2; border-radius: 12px; display: none; background: #f8fbff; text-align: left; font-size: 14px; min-height: 80px; box-shadow: inset 0 0 10px rgba(74,144,226,0.05);">
      <div class="loading">AI 專家正在閱卷並計算分數中...</div>
    </div>
  `;


  // 延遲綁定事件，確保 DOM 渲染完成
  setTimeout(()=> {
    // 尋找最近創建的 .detail 元素
    const parent = document.querySelector('.item.expanded .detail'); 
    if (!parent) return;
    parent.querySelectorAll('.tab').forEach(tabEl => {
      tabEl.addEventListener('click', ()=>{
        // 切換 Tab active 狀態
        parent.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
        tabEl.classList.add('active');
        const sel = tabEl.dataset.tab;
        // 顯示對應的 Panel
        parent.querySelectorAll('.tabPanel').forEach(panel => {
          panel.style.display = (panel.dataset.panel === sel) ? 'block' : 'none';
        });
      });
    });
  }, 50); // 稍微延遲 50ms 確保 DOM 載入

  return html + content + aiHtml;
}

// [修復] 渲染 Key-Value 列表
function buildKeyValues(keysArray, row) {
  if (!keysArray || keysArray.length === 0) return '<div>無資料</div>';
  let html = '<div class="grid-3">';
  keysArray.forEach(k => {
    // 排除連結欄位
    if (k === 'link') return;

    const v = row[k];
    const label = FIELD_LABELS[k] || k;
    let value = (v === null || v === undefined || v === '') ? '-' : v;
    
    // 處理布林值的顯示 (0/1 或 TRUE/FALSE)
    if (value === 1 || value === '1' || String(value).toLowerCase() === 'true') {
        value = '是';
    } else if (value === 0 || value === '0' || String(value).toLowerCase() === 'false') {
        value = '否';
    }

    html += `<div class="kv"><strong>${label}</strong>${value}</div>`;
  });
  html += '</div>';
  return html;
}

function showQuerySummary(filters, count) {
  const summary = $('querySummary');
  if (!summary) return;

  const allFields = configCache ? configCache.fields : {};

  const activeFilters = [];
  
  // Global search 'q'
  if ($('globalQ').value.trim() !== '') {
      activeFilters.push(`搜尋: "${$('globalQ').value.trim()}"`);
  }

  Object.entries(filters).forEach(([key, val]) => {
    // Attempt to get the clean label
    let label = FIELD_LABELS[key] || key;
    const match = label.match(/(.+?)（(.+?)）/);
    if (match) label = match[1].trim(); 
    
    // 若是物件（例如 min/max）
    if (typeof val === 'object' && !Array.isArray(val)) {
      const min = val.min ?? '';
      const max = val.max ?? '';
      let display = '';
      if (min !== '' && max !== '') display = `${min} ~ ${max}`;
      else if (min !== '' && max === '') display = `> ${min}`;
      else if (max !== '' && min === '') display = `< ${max}`;

      if (display) activeFilters.push(`${label}: ${display}`);
    } 
    // 若是陣列（例如多選）
    else if (Array.isArray(val) && val.length > 0) {
        activeFilters.push(`${label}: ${val.join(', ')}`);
    }
    // 若是布林值 (true/false)
    else if (typeof val === 'boolean') {
        const display = val ? '是' : '否';
        activeFilters.push(`${label}: ${display}`);
    }
    // 其他值（單選類別、文字等）
    else if (val !== '' && val !== null && val !== undefined) {
      activeFilters.push(`${label}: ${val}`);
    }
  });

  summary.innerHTML = `
    <div class="summary-box">
      <div><strong>查詢條件：</strong>${activeFilters.length ? activeFilters.join('； ') : '無'}</div>
      <div><strong>筆數：</strong>${count}</div>
    </div>
  `;
}

function showToast(message) {
    // Simple toast function for user feedback
    const toast = document.createElement('div');
    toast.textContent = message;
    toast.style.cssText = `
        position: fixed;
        bottom: 20px;
        left: 50%;
        transform: translateX(-50%);
        background: rgba(0, 0, 0, 0.75);
        color: white;
        padding: 10px 20px;
        border-radius: 5px;
        z-index: 1000;
        opacity: 0;
        transition: opacity 0.3s;
    `;
    document.body.appendChild(toast);
    
    setTimeout(() => {
        toast.style.opacity = '1';
    }, 10);

    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 2000);
}

// [新增] 呼叫 Gemini 分析的邏輯
function callGeminiAnalysis(sid) {
  const resultBox = document.getElementById(`ai-result-${sid}`);
  const btn = document.getElementById(`btnRunAI-${sid}`);
  
  if (!resultBox || !btn) return;

  resultBox.style.display = 'block';
  resultBox.innerHTML = '<div class="loading">🚀 AI 正在分析數據（技術指標、財務、回測），並構思投資建議，請稍候...</div>';
  btn.disabled = true;
  const originalText = btn.textContent;
  btn.textContent = 'AI 分析中...';

  // 1. 先獲取該股票的完整詳細數據（包含技術指標、財務、回測）
  google.script.run
    .withSuccessHandler(resp => {
      if (!resp || !resp.rows || resp.rows.length === 0) {
        resultBox.innerHTML = '<div class="error">錯誤：無法獲取股票詳細數據。</div>';
        btn.disabled = false;
        btn.textContent = originalText;
        return;
      }
      
      const stockData = resp.rows[0];
      
      // 2. 將整理好的數據傳給 Gemini
      google.script.run
        .withSuccessHandler(aiText => {
          // 強制美化顯示分數，將數字部分加粗
          const styledText = aiText
            .replace(/【綜合評分】: (\d+)/g, '【綜合評分】: <span style="font-size: 20px; color: #d32f2f; font-weight: bold;">$1</span>')
            .replace(/\n/g, '<br>');

          resultBox.innerHTML = `<div id="ai-text-content-${sid}" style="line-height: 1.8; color: #2c3e50;"><strong>🤖 AI 專家深度分析建議：</strong><br><hr style="border: 0; border-top: 2px solid #cce4ff; margin: 12px 0;">${styledText}</div>`;
          btn.textContent = '重新分析評分';
          btn.disabled = false;
          
          // 顯示並設定複製按鈕
          const copyBtn = document.getElementById(`btnCopyAI-${sid}`);
          if (copyBtn) {
            copyBtn.style.display = 'inline-block';
            copyBtn.onclick = () => {
              const textToCopy = aiText; // 複製純文字版
              copyToClipboard(textToCopy);
              copyBtn.textContent = '✅ 已複製';
              setTimeout(() => { copyBtn.textContent = '📋 複製建議'; }, 2000);
            };
          }
        })
        .withFailureHandler(err => {
          resultBox.innerHTML = `<div class="error">AI 請求失敗: ${err}</div>`;
          btn.disabled = false;
          btn.textContent = '重試 AI 分析';
        })
        .getGeminiAnalysis(sid, stockData);
    })
    .withFailureHandler(err => {
      resultBox.innerHTML = `<div class="error">數據讀取失敗: ${err}</div>`;
      btn.disabled = false;
      btn.textContent = originalText;
    })
    .getStockDetail(sid);
}

// [新增] 複製文字到剪貼簿的功能
function copyToClipboard(text) {
  const textArea = document.createElement("textarea");
  textArea.value = text;
  document.body.appendChild(textArea);
  textArea.select();
  try {
    document.execCommand('copy');
    showToast('已成功複製到剪貼簿！');
  } catch (err) {
    console.error('複製失敗', err);
  }
  document.body.removeChild(textArea);
}



window.addEventListener('load', init);

</script>