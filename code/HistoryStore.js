// HistoryStore.gs
function getHistoryFileByDate(dateStr) {
  const f = getHistoryFolder();
  if (!f) return null;
  const name = dateStr + '_clean.json';
  const it = f.getFilesByName(name);
  return it.hasNext() ? it.next() : null;
}

/**
 * Save cleaned JSON to history store safely.
 * - backup existing file (if any)
 * - create file with explicit MIME type using a Blob
 */
function saveToHistoryStore(dateStr, jsonObj) {
  const cfg = CONFIG();
  const folder = getHistoryFolder();
  if (!folder) {
    writeLog('HISTORY_STORE', 'save', dateStr, 'ERROR', 'history folder not found', '');
    throw new Error('History folder not found: ' + cfg.HISTORY_FOLDER_NAME);
  }

  const name = dateStr + '_clean.json';
  try {
    // Backup existing (if any)
    const existingFiles = folder.getFilesByName(name);
    if (existingFiles.hasNext()) {
      const existing = existingFiles.next();
      const bakName = dateStr + '_clean_backup_' + Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyyMMdd_HHmmss') + '.json';
      // create backup with same content and explicit mime
      const existingContent = existing.getBlob().getDataAsString('utf-8');
      folder.createFile(bakName, existingContent, 'application/json');
      // Trash the existing file to avoid duplicates
      existing.setTrashed(true);
    }

    // Prepare content and blob with explicit mime-type
    const content = JSON.stringify(jsonObj, null, 2);
    const blob = Utilities.newBlob(content, 'application/json', name);

    // create new file from blob (this avoids relying on MimeType.* constants)
    folder.createFile(blob);

    writeLog('HISTORY_STORE', 'save', name, 'OK', 'saved to history store', '');
    return true;
  } catch (err) {
    writeLog('HISTORY_STORE', 'save', name, 'ERROR', err.toString(), '');
    throw err;
  }
}


function ensureAuditFolder() {
  const f = getHistoryFolder();
  if (!f) throw new Error('history folder not found');
  const subs = f.getFoldersByName('audit_reports');
  return subs.hasNext() ? subs.next() : f.createFolder('audit_reports');
}
