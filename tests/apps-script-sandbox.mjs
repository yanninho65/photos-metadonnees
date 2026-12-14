// Runs apps-script/Code.gs (with src/library.js inlined, as the build does) in a Node sandbox
// with small in-memory fakes of SpreadsheetApp, ContentService and LockService.
// Used by tests/library.test.mjs and by the end-to-end mock server tests/e2e/mock_apps_script.mjs.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('..', import.meta.url));

function fakeBook() {
  const sheets = [];
  const mkSheet = (name) => {
    let cells = [], hidden = false;
    const sh = {
      name, getName: () => name, getLastRow: () => cells.length,
      clear() { cells = []; return sh; }, isSheetHidden: () => hidden, hideSheet() { hidden = true; },
      setFrozenRows() {}, cells: () => cells,
      getRange(r, c, nr, nc) {
        const rg = {
          setNumberFormat: () => rg, setFontWeight: () => rg, setBackground: () => rg,
          setValues(v) {
            if (v.length !== nr || v.some(row => row.length !== nc)) throw new Error('setValues: size mismatch');
            v.forEach((row, i) => { cells[r - 1 + i] = row.map(String); }); return rg;
          },
          getValues: () => cells.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc)),
        };
        return rg;
      },
    };
    return sh;
  };
  const book = {
    getSheetByName: (n) => sheets.find(s => s.name === n) || null,
    insertSheet: (n) => { const s = mkSheet(n); sheets.push(s); return s; },
    getSheets: () => sheets, deleteSheet: (s) => sheets.splice(sheets.indexOf(s), 1),
  };
  book.insertSheet('Feuille 1');
  return book;
}

export function loadAppsScript(key) {
  const code = readFileSync(root + 'apps-script/Code.gs', 'utf8')
    .replace('/*LIBRARY*/', () => readFileSync(root + 'src/library.js', 'utf8').replace(/^export /gm, ''))
    .replace('__KEY__', key);
  const book = fakeBook();
  const ctx = vm.createContext({
    SpreadsheetApp: { getActiveSpreadsheet: () => book },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType: () => ({ text: t }) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  });
  vm.runInContext(code, ctx);
  return { ctx, book, code };
}
