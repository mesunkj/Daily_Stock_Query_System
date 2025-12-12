
// 1. run fetchAndSaveHtmlToDrive
// 2. change file id at processHtmlAndSaveStocksAsCsv
// 3. run processHtmlAndSaveStocksAsCsv

/**
 * 這是用來處理前一步驟儲存的 HTML 檔案。
 * 它會讀取該檔案，擷取 '股票' 區段的表格內容，並將其轉換為 CSV 檔案儲存到 Google Drive。
 * * 步驟：
 * 1. 讀取指定 ID 的檔案內容 (使用 big5 解碼)。
 * 2. 尋找並擷取 <table class="h4"...> 標籤內的內容。
 * 3. 定位到 '股票' 標題行之後的資料。
 * 4. 解析每行的 <td> 欄位，轉換為 CSV 格式。
 * 5. 儲存為 CSV 檔案到 Google Drive。
 */
function processHtmlAndSaveStocksAsCsv() {
  
  // ----------------------------------------------------------------------
  // ** 第一步：請將前一次執行儲存的 HTML 檔案 ID 貼到下方 **
  // （您可以在先前函式 (fetchAndSaveHtmlToDrive) 的執行日誌中找到這個 ID。）
  const fileId = "1l8xb3epZiFrSx60KjdQDfDI2aQu2egeX"; 
  // ----------------------------------------------------------------------

  if (!fileId ) {
    Logger.log("錯誤：請提供前一次儲存的 HTML 檔案 ID。請替換 'YOUR_SAVED_HTML_FILE_ID_HERE'。");
    return;
  }
  
  let htmlContent;
  const fileName = "股票清單_" + new Date().getTime() + ".csv";
  
  try {
    // 1. 讀取 File ID 對應的檔案內容，並以 big5 解碼 (與抓取時保持一致)
    const file = DriveApp.getFileById(fileId);
    // 使用 'big5' 解碼，假設這是原始抓取時使用的編碼
    htmlContent = file.getBlob().getDataAsString('utf8'); 
    
  } catch (e) {
    Logger.log("讀取檔案失敗。請檢查 File ID 是否正確或檔案是否仍存在。錯誤訊息: " + e.toString());
    return;
  }
  
  // 2. 擷取並轉換為 CSV
  const csvData = parseHtmlTableToCsv(htmlContent);
  
  if (csvData) {
    try {
      // 3. 儲存為 CSV 檔案到 Google Drive
      const csvFile = DriveApp.createFile(fileName, csvData, MimeType.CSV);
      Logger.log("CSV 檔案已成功儲存到 Google Drive。檔案名稱: " + csvFile.getName() + " (ID: " + csvFile.getId() + ")");
    } catch (e) {
      Logger.log("儲存 CSV 檔案失敗: " + e.toString());
    }
  } else {
    Logger.log("PASS, 未能從 HTML 內容中提取有效的股票資料。不儲存檔案。");
  }
}

/**
 * Helper 函式：解析 HTML 內容，僅擷取 '股票' 區段的表格資料並轉為 CSV 字串。
 * @param {string} html 要解析的 HTML 內容。
 * @returns {string|null} CSV 格式的字串，或解析失敗返回 null。
 */
function parseHtmlTableToCsv(html) {
  
  // 預期的 CSV 標頭 (根據您提供的架構)
  const header_Arr = [
    "有價證券代號及名稱",
    "國際證券辨識號碼(ISIN Code)",
    "上市日",
    "市場別",
    "產業別",
    "CFICode",
    "備註"
  ]
  const header = header_Arr.join(",");
  const today =  Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd');  
  let dataRows = [header];
  
 // 1. 修正：將整個 HTML 轉為小寫，以便進行不區分大小寫的 indexOf 搜尋
    const lowerHtml = html.toLowerCase();
    // const rowMatches_ = lowerHtml.match(/<tr[^>]*>([\s\S]*?)<\/tr>/ig);
  
    // 2. 定位開頭：搜尋目標 class="h4" 所在的 TABLE 標籤開頭。
    //    我們搜尋 '<table' 之後的第一個 'class="h4"' 的位置
    //    由於表格屬性順序可能不同 (e.g., <table width="750" class="h4" ...>)，
    //    我們直接尋找 class="h4"
    // const classIdx = lowerHtml.indexOf("class='h4'"); 
    
  //   if (classIdx === -1) {
  //       Logger.log("找不到 class=\"h4\" 屬性。");
  //       return null;
  //   }
    
  //   // 3. 找到最近的 '<table' 開頭：從 classIdx 往前搜尋，找到最近的 '<table' 標籤開頭
  //   const startIdx = lowerHtml.lastIndexOf('<table', classIdx);
    
  //   if (startIdx === -1) {
  //       Logger.log("找不到 class=\"h4\" 之前的 <table 標籤。");
  //       return null;
  //   }

  //   // 4. 找到開頭標籤的結尾 (>)
  //   const startTagEndIdx = lowerHtml.indexOf('>', startIdx);
    
  //   if (startTagEndIdx === -1) {
  //       Logger.log("找不到表格開頭標籤的結束符號 (>)。");
  //       return null;
  //   }
    
  //   // 5. 定位結尾：從 startTagEndIdx 之後開始搜尋第一個 '</table>' 結束標籤
  //   const endIdx = lowerHtml.indexOf('</table>', startTagEndIdx);

  //   if (endIdx === -1) {
  //       Logger.log("找不到表格的結尾標籤 (</table>)。");
  //       return null;
  //   }

  //   // 6. 擷取內容：使用原始的 html 內容 (因為我們只用 lowerHtml 來定位索引)
  //   const tableContent = html.substring(startTagEndIdx + 1, endIdx);
  
  // // const tableContent = tableMatch[1]; // 擷取 table 內部內容
  
  // // 2. 定位到 '股票' 區段的資料 (在 '股票' 標題行之後的所有 <tr>)
  // // Regex: 找到 '股票' 標題行 (忽略空白和換行)，並擷取之後的所有內容，直到表格結束 (或下一個 colspan="7" 的標題行)
  // const stocksSectionRegex = new RegExp(
  //   // 匹配 '股票' 標題行
  //   '(<td[^>]*colspan="7"[^>]*>\\s*<b>\\s*股票\\s*<b>\\s*<\\/b>\\s*<\\/td>\\s*<\\/tr>)([\\s\\S]*?)(?=(?:<tr[^>]*><td[^>]*colspan="7"|\\s*<\\/tbody>|\\s*<\\/table>))', 'i'
  // );
  
  // const stockSectionMatch = tableContent.match(stocksSectionRegex);
  
  // if (!stockSectionMatch || stockSectionMatch.length < 3) {
  //   Logger.log("找不到 '股票' 區段或之後的資料行。");
  //   return null;
  // }
  
  // const stockRowsHtml = stockSectionMatch[2]; // 這是 '股票' 標題行之後的 <tr> 內容
  
  // 3. 解析所有資料行 (<tr>)
  const rowMatches = lowerHtml.match(/<tr[^>]*>([\s\S]*?)<\/tr>/ig);
  
  if (!rowMatches) {
    Logger.log("找不到股票資料行 (<tr>)。");
    return null;
  }
  let push_vi = true
  let cnt = 1
  
  // 4. 提取每個資料行中的欄位 (<td>) 並格式化
  rowMatches.forEach(rowHtml => {
    // 提取 <td> 內容
    const cellMatches = rowHtml.match(/<td[^>]*>([\s\S]*?)<\/td>/ig);
    
    // 確保是標準的 7 欄位資料行
    if (cellMatches && cellMatches.length === 7) {
      const rowData = cellMatches.map(cellHtml => {
        // 清理內容：移除所有 HTML 標籤、實體 (&nbsp;) 並清理空白
        let content = cellHtml.replace(/<[^>]*>/g, '') // 移除 HTML 標籤
                               .replace(/&nbsp;/g, ' ') // 移除 &nbsp;
                               .trim()
                               .replace(/\s+/g, ' '); // 將多個空格替換為單個空格
        
        // 處理股票代碼與名稱中間的空白，避免多餘空格
        content = content.replace(/(\d+)\s+([^\d]+)/, '$1 $2').trim();
        
        // CSV 處理：如果內容包含逗號或換行，則需要用雙引號括起來
        if (content.includes(',') || content.includes('\n')) {
          content = '"' + content.replace(/"/g, '""') + '"'; // 處理內容中的雙引號
        }
        return content;
      });
      const coSid = rowData[0];
      const is_Stock = isStockCodeValid(coSid);

      if( rowData.length != header_Arr.length || (!isStockCodeValid(coSid)&& cnt>1)){ 
        push_vi = false 
        }
      if(push_vi && rowData[0] != header_Arr[0]){ 
        const [sid, name] = coSid.split(' ');
        //"產業別",4
        const iclass = rowData[4]
        const final_ = [sid, name, iclass]

        dataRows.push(final_);
        
        }
      cnt +=1;
      
    }
  });


  if (dataRows.length > 1) {
    const cfg = CONFIG()
    dataRows[0] = ['sid','name','iclass']
    let spreadsheet = null
    let sheetName = cfg.COMPANY_SHEET_NAME
    try {
          // 3. 建立新的 Google 試算表
          spreadsheet = SpreadsheetApp.openById(cfg.STOCKBOOK_ID);
          let sheet = spreadsheet.getSheetByName(sheetName);

          if (!sheet) {
             sheet = spreadsheet.insertSheet(sheetName);
          } else {
            // 工作表已存在
            sheet.clear(); // 清除舊內容
          }          
          
          // 4. 寫入資料到試算表
          const numRows = dataRows.length;
          const numCols = dataRows[0].length; // 應該是 3 欄
          
          // 寫入資料矩陣
          sheet.getRange(1, 1, numRows, numCols).setValues(dataRows);
          
          Logger.log("資料已成功寫入 Google 試算表。名稱: " + sheetName + "。連結: " + spreadsheet.getUrl());
        writeLog('COMPANY', 'UPDATE', today, 'SUCCESS', "資料已成功寫入 Google 試算表。名稱: " + sheetName + "。連結: " + spreadsheet.getUrl());

    } catch (e) {
      Logger.log("寫入 Google 試算表失敗: " + e.toString());
      writeLog('COMPANY', 'UPDATE', today, 'FAIL', "寫入 Google 試算表失敗: " + e.toString());
    }    
  } else {
    Logger.log("沒有提取到任何股票資料行。");
    writeLog('COMPANY', 'UPDATE', today, 'CRITIAL FAIL',"沒有提取到任何股票資料行。");
    return null;
  }
}
// =================================================================
// 新增的 Helper 函式
// =================================================================

/**
 * 判斷股票代號是否為 4 位數，且介於 1101 到 9999 之間。
 * @param {string} codeAndName - 第一個欄位，格式為 "代號 名稱" (e.g., "1101 台泥")
 * @returns {boolean} - 是否符合股票代號範圍。
 */
function isStockCodeValid(codeAndName) {
    // 1. 使用正規表達式提取開頭的 4 個數字
    // \d{4}: 匹配精確的 4 位數字
    // \s*: 匹配 0 個或多個空白 (因為代號和名稱中間可能有不同數量的空白)
    const match = codeAndName.match(/^(\d{4})\s*/); 
    
    if (match) {
        // 成功提取到 4 位數字，代號在 match[1]
        const code = parseInt(match[1]); 
        
        // 2. 判斷代號是否在範圍內 (1101 <= code <= 9999)
        if (code >= 1101 && code <= 9999) {
            return true;
        }
    }
    
    return false;
}
/**
 * 嘗試從指定 URL 抓取內容並使用 big5 解碼。
 * 如果內容非空，則將其存為 HTML 文件到 Google Drive 雲端硬碟。
 */
function fetchAndSaveHtmlToDrive() {
  
  // *** 請在此替換為您要抓取的網址 ***
  const url = "https://isin.twse.com.tw/isin/C_public.jsp?strMode=2"; 
  // **********************************

  let htmlContent = "";

  try {
    // 1. 抓取網頁內容並指定 big5 編碼
    const response = UrlFetchApp.fetch(url);
    htmlContent = response.getContentText("big5");

  } catch (e) {
    // 處理抓取失敗的情況 (例如網址無效、超時等)
    Logger.log("網頁抓取失敗: " + e.toString());
    
    // 如果抓取失敗，htmlContent 會保持為空字串，將進入 'else' 區塊
  }
  
  // 2. 判別: 檢查 htmlContent 是否有值 (即長度大於 0)
  if (htmlContent.length > 0) {
    
    // 3. 準備檔案名稱和 MIME 類型
    const timestamp = new Date().getTime();
    const fileName = "Fetched_Content_" + timestamp + ".html";
    const mimeType = MimeType.HTML;

    try {
      // 4. 存到雲端 (Google Drive)
      // DriveApp.createFile(名稱, 內容, MIME類型)
      const file = DriveApp.createFile(fileName, htmlContent, mimeType);
      
      // 記錄成功訊息
      Logger.log("內容已成功儲存到 Google Drive。檔案名稱: " + file.getName() + " (ID: " + file.getId() + ")");
      
      // (可選) 如果您想存到特定資料夾，可以使用以下程式碼：
      // const targetFolder = DriveApp.getFolderById("您的目標資料夾ID"); 
      // file.moveTo(targetFolder);
      
    } catch (e) {
      Logger.log("儲存檔案到 Google Drive 失敗: " + e.toString());
    }

  } else {
    // 內容為空或抓取失敗
    Logger.log("HTML 內容為空。不進行儲存。");
  }
}
