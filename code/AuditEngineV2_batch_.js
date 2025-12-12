/**
 * Audit Engine V2 (batch-capable)
 * Replace your original runHistoryAuditV2() with this version.
 *
 * Behaviour:
 * - Process raw folder files one-by-one, appending results to a partial report file.
 * - Stop when time budget reached (DEFAULT_TIME_LIMIT_MS).
 * - Save progress index in ScriptProperties (HISTORY_AUDIT_INDEX).
 * - If not finished, schedule self-trigger to continue.
 * - When finished, finalize full AuditReport and notify (same as original).
 *
 * NOTE: This function reuses your existing helpers:
 *  - auditSingleRawFile(file)
 *  - ensureAuditFolder()
 *  - writeLog(), sendEmail(), sendLine()
 *  - getRawFolder()
 *
 * It only adds partial-report persistence and time-based batch control.
 */

function runHistoryAuditV2_batch() {
  const cfg = CONFIG();
  const props = PropertiesService.getScriptProperties();

  // 時間限制（以毫秒為單位），可依需求調整
  const DEFAULT_TIME_LIMIT_MS = Number(props.getProperty('HISTORY_AUDIT_TIME_LIMIT_MS') || 4.5 * 60 * 1000); // 4.5 min
  const SAFETY_MARGIN_MS = 20 * 1000; // 在剩餘 5 秒左右停止以保險（避免觸發併發問題）

  let start = Date.now();

  // load file list (sorted by name for deterministic order)
  const rawFolder = getRawFolder();
  if (!rawFolder) {
    writeLog('HISTORY_AUDIT', 'run', cfg.RAW_FOLDER_NAME, 'ERROR', 'RAW folder not found', '');
    throw new Error('RAW folder not found: ' + cfg.RAW_FOLDER_NAME);
  }


  // ======================

  let fileList = JSON.parse(props.getProperty('HISTORY_AUDIT_FILELIST') || 'null');

  if (!fileList) {
    // 第一次建立 fileList
    const arr = [];
    const files = getRawFolder().getFiles();
    while (files.hasNext()) {
      const f = files.next();
      const n = f.getName().toLowerCase();
      if (n.endsWith('.json') && !n.startsWith('auditreport_')) {
        if(! AU){ arr.push({ id: f.getId(), name: f.getName() });  }
        else{ if( AU.includes(f.getName())) {arr.push({ id: f.getId(), name: f.getName() });} }
      }
    }
    props.setProperty('HISTORY_AUDIT_FILELIST', JSON.stringify(arr));
    fileList = arr;
  }
  const totalFiles = fileList.length;






  // const fileIterator = rawFolder.getFiles();
  // const files = _filesIteratorToArraySorted(fileIterator); // array of File objects

  // const totalFiles = files.length;
  if (totalFiles === 0) {
    writeLog('HISTORY_AUDIT', 'run', cfg.RAW_FOLDER_NAME, 'OK', 'No files found', '');
    return { startAt: new Date().toISOString(), scanned:0, ok:[], issues:[] };
  }

  // load progress
  let idx = Number(props.getProperty('HISTORY_AUDIT_INDEX') || '0');
  let partialId = props.getProperty('HISTORY_AUDIT_PARTIAL_ID') || null;

  // prepare partial report (create if not exist)
  const auditFolder = ensureAuditFolder();
  let partialFile = null;
  if (partialId) {
    try {
      partialFile = DriveApp.getFileById(partialId);
    } catch (e) {
      // missing or trashed; create new partial
      partialFile = null;
      props.deleteProperty('HISTORY_AUDIT_PARTIAL_ID');
      partialId = null;
    }
  }
  if (!partialFile) {
    const initialReport = { startAt: new Date().toISOString(), scanned:0, ok:[], issues:[] };
    const blob = Utilities.newBlob(JSON.stringify(initialReport, null, 2), 'application/json', 'partial_audit_' + Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyyMMdd_HHmmss') + '.json');
    partialFile = auditFolder.createFile(blob);
    partialId = partialFile.getId();
    props.setProperty('HISTORY_AUDIT_PARTIAL_ID', partialId);
  }

  // loop processing single files until time budget exhausted or done
  let partialReport = JSON.parse(partialFile.getBlob().getDataAsString('utf-8'));
  try {
    while (idx < totalFiles) {
      // check time budget
      const elapsed = Date.now() - start;
      if (elapsed + SAFETY_MARGIN_MS >= DEFAULT_TIME_LIMIT_MS) {
        // time to stop and schedule next batch
        props.setProperty('HISTORY_AUDIT_INDEX', String(idx));
        // update partial file with current state
        partialFile.setContent(JSON.stringify(partialReport, null, 2));
        // schedule next run
        ScriptApp.newTrigger('runHistoryAuditV2_batch')
          .timeBased()
          .after(10 * 1000) // 5 seconds later
          .create();
        // writeLog('HISTORY_AUDIT', 'run', cfg.RAW_FOLDER_NAME, 'CONTINUE', `processed_until=${idx}`, '');
        const msg = `⏸ 歷史稽核接力中斷：目前進度 ${idx}/${totalFiles}`;
        writeLog('HISTORY_AUDIT', 'progress', cfg.RAW_FOLDER_NAME, 'CONTINUE', msg, '');
        // sendLine(msg);
        // 可選：是否要發 email，若不想就註解
        // sendEmail('[Batch] 歷史稽核接力 ', msg);

        const subject = `[Batch] 歷史稽核接力 ${idx}/${totalFiles}`;

        // 本段已發現幾個問題（issues 是 partialReport.issues）
        const issueCount = partialReport.issues.length;

        const body = `
          接力批次執行中斷（即將啟動下一段）  
          目前進度：${idx} / ${totalFiles}  
          本段累積異常檔案數：${issueCount}

          如需查看 partialReport：請至 Drive 的 audit_folder 檢查 partial report 檔案。
            `;

        sendEmail(subject, body);






        return { status: 'CONTINUE', processed: idx, total: totalFiles };
      }

      // const file = files[idx];
      const fInfo = fileList[idx];
      const file = DriveApp.getFileById(fInfo.id);

      const name = file.getName();
      if (!name.toLowerCase().endsWith('.json') || name.indexOf('AuditReport_') === 0) {
        idx++;
        continue;
      }

      // Process single raw file (reuse existing logic)
      partialReport.scanned++;
      Logger.log(`目前進度：${idx} / ${totalFiles} `)
      const res = auditSingleRawFile(file);
      if (res.ok) partialReport.ok.push(res);
      else partialReport.issues.push(res);

      // write per-file log (optional but keeps parity with original behavior)
      // don't duplicate final-report-level logs here; final summary will be done at completion
      idx++;
    }

    // finished all files: finalize
    partialReport.endAt = new Date().toISOString();
    partialReport.durationMs = Date.now() - start;

    // create final audit file
    const fname = 'AuditReport_' + Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyyMMdd_HHmmss') + '.json';
    // use blob to avoid MimeType issues
    const finalBlob = Utilities.newBlob(JSON.stringify(partialReport, null, 2), 'application/json', fname);
    auditFolder.createFile(finalBlob);

    // cleanup: delete partial and properties
    try { partialFile.setTrashed(true); } catch (e) { /* ignore */ }
    props.deleteProperty('HISTORY_AUDIT_PARTIAL_ID');
    props.deleteProperty('HISTORY_AUDIT_INDEX');

    // final writeLog & notify (same logic as original)
    if (partialReport.issues && partialReport.issues.length > 0) {
      writeLog('HISTORY_AUDIT', 'run', cfg.RAW_FOLDER_NAME, 'ISSUES', `scanned=${partialReport.scanned}, issues=${partialReport.issues.length}`, fname);
      sendEmail(`[Alert] 歷史稽核發現 ${partialReport.issues.length} 個問題`, `詳細報告： ${auditFolder.getUrl()} - ${fname}`);
      sendLine(`🔴 歷史稽核發現 ${partialReport.issues.length} 個問題，報告 ${fname}`);
    } else {
      writeLog('HISTORY_AUDIT', 'run', cfg.RAW_FOLDER_NAME, 'OK', `scanned=${partialReport.scanned}`, fname);
      sendEmail(`[OK] 歷史稽核完成`, `掃描 ${partialReport.scanned} 檔，無異常。報告： ${auditFolder.getUrl()} - ${fname}`);
      sendLine(`🟢 歷史稽核完成：${partialReport.scanned} 檔`);
    }

    return partialReport;

  } catch (e) {
    // persist partial before throwing to keep state for debugging
    try { partialFile.setContent(JSON.stringify(partialReport, null, 2)); } catch (ee) { /* ignore */ }
    props.setProperty('HISTORY_AUDIT_INDEX', String(idx)); // resume next time
    writeLog('HISTORY_AUDIT', 'run', cfg.RAW_FOLDER_NAME, 'ERROR', e.toString(), '');
    sendEmail('[Error] 歷史稽核失敗', e.toString());
    sendLine(`❗ 歷史稽核錯誤：${e.toString()}`);
    throw e;
  }
}

/* ---------- small helpers used by the batch run ---------- */

/**
 * Convert FileIterator to array of File objects and sort by name asc.
 * Returns array of File.
 */
function _filesIteratorToArraySorted(iterator) {
  var arr = [];
  while (iterator.hasNext()) {
    arr.push(iterator.next());
  }
  arr.sort(function(a,b){ return a.getName() > b.getName() ? 1 : (a.getName() < b.getName() ? -1 : 0); });
  return arr;
}


function runHistoryAuditV2_Reset(){

  PropertiesService.getScriptProperties().deleteProperty('HISTORY_AUDIT_INDEX')
  PropertiesService.getScriptProperties().deleteProperty('HISTORY_AUDIT_PARTIAL_ID')
  PropertiesService.getScriptProperties().deleteProperty('HISTORY_AUDIT_FILELIST')

  

}

function continue_run_batch(){
          // schedule next run
        ScriptApp.newTrigger('runHistoryAuditV2_batch')
          .timeBased()
          .after(10 * 1000) // 5 seconds later
          .create();
}