/**
 * 核心功能入口：根據輸入的開始日期，處理從該日期到今天的所有數據。
 * @param {Date} startDate - 處理區間的起始日期 (Date 物件)。
 */

function Entry_Proccess_DailyRaw(){
  const Proccess_DailyRaw_startDate = '20251101'; //YYYYmmdd : 處理區間的起始日期
  processDataRange( Proccess_DailyRaw_startDate )
}
function processDataRange(startDateStr) {

// 1. 取得今日日期 (用於比較)
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // 2. 將 YYYYmmdd 字串轉換為 Date 物件，確保時區正確解析。
  // 建議使用 YYYY/MM/DD 格式或手動解析，以避免解析錯誤。
  const year = parseInt(startDateStr.substring(0, 4));
  const month = parseInt(startDateStr.substring(4, 6)) - 1; // 月份從 0 開始
  const day = parseInt(startDateStr.substring(6, 8));

  // 使用 (年, 月, 日) 構造 Date 物件，這通常比直接傳字串更穩定。
  let currentDate = new Date(year, month, day); 
  currentDate.setHours(0, 0, 0, 0);

  // 3. 建立 YYYYmmdd 格式的日期序列
  const dateSequence = [];

  // 輔助函式 (同前): 將 Date 物件轉換為 YYYYmmdd 格式字串
  function formatDateToYYYYmmdd(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}${m}${d}`;
  }

  // 迭代日期，直到達到今日日期
  while (currentDate.getTime() <= today.getTime()) {
    const dayOfWeek = currentDate.getDay(); // 取得星期數 (0=日, 6=六)
    
    // 檢查：如果不是星期六 (6) 且不是星期日 (0)，則視為工作日
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      // 將當前日期轉換為 YYYYmmdd 格式字串並加入序列
      const dateStrYYYYmmdd = formatDateToYYYYmmdd(currentDate);
      dateSequence.push(dateStrYYYYmmdd); 
    }
    // 日期加一天
    currentDate.setDate(currentDate.getDate() + 1);
  }

  // 3. 遍歷日期序列並執行核心處理邏輯
  for (const dateObj of dateSequence) {
    // 程式可以將這些日期轉換成檔名 (格式化日期為字串)
    const dateStr = dateObj // dateObj.toISOString().split('T')[0]; // 例如: '2025-11-27'
    const filename = dateStr + '_clean.json';

    // =================================================================
    // 【核心邏輯入口】
    // 針對單一日期執行：(D-2 Check) 區塊邏輯
    // 包含：
    // 4. 先到 Driver 去看有沒有資料 (try...catch)
    // 5. 再到網路上去擷取 (fetchAndCleanRawData)
    // =================================================================
    
    // 假設我們有一個函式來封裝您提供的複雜邏輯
    // 該函式會處理檢查、自動修復、Fetch、Dispatcher和重試機制
    try {
        // 呼叫單日處理函式，傳入當前日期字串
        processSingleDayData(dateStr);

    } catch (error) {
        // 處理單日處理邏輯中可能拋出的最終/致命錯誤
        console.error(`處理日期 ${dateStr} 時發生嚴重錯誤:`, error.message);
        // 可選：在此處加入日誌記錄或發送警報的程式碼
    }

  }

  console.log('所有日期範圍的資料處理完成。');
}

/**
 * 佔位函式：代表您提供的程式碼片段中，針對單一日期執行檢查和擷取的複雜邏輯。
 * (不需要實作內容)
 * @param {string} dateStr - 待處理的日期字串。
 * @param {string} filename - 預期的檔案名稱。
 */
function processSingleDayData(dateStr) {
    // 這裡代表您貼上的程式碼片段邏輯
    // 程式會嘗試載入檔案 (Driver)，失敗則嘗試自動修復，
    // 修復失敗則進入 Catch 區塊執行 Fetch API (網路擷取) 與重試。
    console.log(`正在處理日期${ dateStr }`)
    let cleanData = load_daily_json(dateStr);    
    // let cleanData = null;
    if (! cleanData) {
      const filename = dateStr + '_clean.json'

      // 如果 load 失敗，嘗試使用自動修復函式取得數據
      cleanData =  tryAutoFixForFile(filename, dateStr, return_data=false) ; 
      if(!cleanData || !cleanData.fixed){ new Error('Ok to tryAutoFixForFile, but no data reurned')} // 故意拋出錯誤以
    }


}

