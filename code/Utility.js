const B_Fields_Mapping = ['sid' , 'name' , 'Volume' , 'Number of Trades' , 'Turnover (or Trade Value)' , 'Open' , 'High' , 'Low' , 'Close' , 'Change (+/-)' , 'CRate' , 'Last Bid Price' , 'Last Bid Volume' , 'Last Ask Price (or Last Offer Price)' , 'Last Ask Volume (or Last Offer Volume)' , 'P/E Ratio (Price-to-Earnings Ratio)'] 
//B_Fields ["證券代號","證券名稱","成交股數","成交筆數","成交金額","開盤價","最高價","最低價","收盤價","漲跌(+/-)","漲跌價差","最後揭示買價","最後揭示買量","最後揭示賣價","最後揭示賣量","本益比"]

const  A_Fields_Mapping=['sid' , 'name' , 'Volume' , 'Turnover (or Trade Value)' , 'Open' , 'Open' , 'High' , 'Low' , 'Close' , 'Number of Trades']
//A_Fields ["證券代號","證券名稱","成交股數","成交金額","開盤價","最高價","最低價","收盤價","漲跌價差","成交筆數"]

function isNumeric(str) {
    if (typeof str !== 'string') return false; // 確保是字串
    if (str.trim() === '') return false; // 忽略空白字串

    // 使用 Number() 嘗試將字串轉換為數字，然後用 isNaN 檢查結果。
    // 關鍵是：!isNaN(Number(str))
    // Number(str) 會嘗試轉換，若失敗則為 NaN。
    // isNaN(NaN) 為 true，所以我們使用 !isNaN 來取得「是數字」的結果。
    return !isNaN(Number(str));
}