// Log.gs
function writeLog(type, action, target, status, message, data) {
  const cfg = CONFIG();
  try {
    const ss = SpreadsheetApp.openById(cfg.STOCKBOOK_ID);
    const sh = ss.getSheetByName(cfg.LOG_SHEET) || ss.insertSheet(cfg.LOG_SHEET);
    sh.appendRow([new Date(), type, action, target || '', status || '', message || '', data ? String(data) : '']);
  } catch (e) {
    // fallback to email if logging fails
    try { MailApp.sendEmail(cfg.ALERT_EMAIL, 'Log write failed', e.toString()); } catch (ee){ Logger.log('Cannot notify: ' + ee); }
  }
}
function sendEmail(subject, body) {
  MailApp.sendEmail(CONFIG().ALERT_EMAIL, subject, body);
}
// function sendLine_R(message) {
//   const token = CONFIG().LINE_NOTIFY_TOKEN;
//   if (!token) return;
//   const url = 'https://notify-api.line.me/api/notify';
//   const options = { method:'post', payload:{message: message}, headers:{ Authorization: 'Bearer ' + token }, muteHttpExceptions:true };
//   UrlFetchApp.fetch(url, options);
// }
// function sendLine(msg) {
//   const token = PropertiesService.getScriptProperties().getProperty("LINE_TOKEN");
//   const url = "https://notify-api.line.me/api/notify";

//   for (var i = 0; i < 3; i++) {
//     try {
//       var res = UrlFetchApp.fetch(url, {
//         "method": "post",
//         "headers": {"Authorization": "Bearer " + token},
//         "payload": {"message": msg},
//         "muteHttpExceptions": true
//       });
//       if (res.getResponseCode() === 200) return true;
//     } catch (e) {
//       Utilities.sleep(500); // retry
//     }
//   }

//   logError_("LINE_NOTIFY", "DNS 失敗", "");
//   return false;
// }
/**
 * Send LINE Notify message with retry and safe logging.
 */
function sendLine(msg) {
  const cfg = CONFIG();
  const token = cfg.LINE_TOKEN;
  const url = "https://notify-api.line.me/api/notify";

  const payload = {
    message: msg
  };

  const options = {
    method: 'post',
    payload: payload,
    headers: {
      Authorization: 'Bearer ' + token
    },
    muteHttpExceptions: true
  };

  // Retry max 3 times (DNS error 或 504 通常可重試)
  const maxRetry = 3;
  let attempt = 0;

  while (attempt < maxRetry) {
    try {
      attempt++;
      const response = UrlFetchApp.fetch(url, options);
      const code = response.getResponseCode();

      // success
      if (code === 200) {
        writeLog("LINE", "send", "-", "OK", "LINE sent", "attempt=" + attempt);
        return true;
      }

      // LINE 回傳 API error → 不可重試，直接回報
      if (code >= 400 && code < 500) {
        writeLog("LINE", "send", "-", "ERROR",
          "LINE API error code=" + code,
          response.getContentText()
        );
        return false;
      }

      // server / network error → 進入下一輪重試
      Utilities.sleep(1000);

    } catch (err) {
      // DNS error, timeout, connection reset...
      writeLog("LINE", "send", "-", "ERROR",
        "exception attempt=" + attempt,
        err.toString()
      );
      Utilities.sleep(1000);
    }
  }

  // 3 次都失敗 → fallback: send Gmail
  try {
    MailApp.sendEmail({
      to: cfg.ADMIN_EMAIL,
      subject: "⚠️ LINE Notify 無法傳送",
      body: "訊息如下：\n\n" + msg
    });
    writeLog("LINE", "fallback_email", "-", "OK", "sent Gmail fallback", "");
  } catch (err2) {
    writeLog("LINE", "fallback_email", "-", "ERROR", "fallback failed", err2.toString());
  }

  return false;
}


