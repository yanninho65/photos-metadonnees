// Raw metadata view: turns ExifTool's long JSON output (`-json -a -G0:1 -l`) into rows grouped like
// ExifTool's own listing, family-0 group (EXIF, IPTC, XMP, …) then family-1 group (IFD0, XMP-dc, …).
// Shared by the ExifTool worker and the Node tests.

// ExifTool arguments of the raw view: every tag (duplicates included), both group families, and for each tag
// its description, its converted value ("val") and, when it differs, its numerical value ("num").
export const RAW_ARGS = ['-json', '-a', '-G0:1', '-l', '-m'];

// Tabs shown first, in this order; other groups follow alphabetically, ExifTool's own last.
export const RAW_FIRST = ['EXIF', 'IPTC', 'XMP', 'MakerNotes', 'QuickTime', 'Composite', 'File'];
// File-system values that mean nothing for a file read into memory.
const DROP = new Set(['System:Directory', 'System:FileAccessDate', 'System:FileInodeChangeDate', 'System:FilePermissions']);

function text(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(text).join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v).replace(/^\(Binary data (\d+) bytes, use -b option to extract\)$/, (m, n) => `(données binaires, ${Number(n).toLocaleString('fr-FR')} octets)`);
}

// o: one object of ExifTool's JSON array. info: { name, modified (ms) } to restore the real file name and date.
// Returns [{ g0, g1, tag, desc, val, num }] in ExifTool's order (num only when it differs from val).
export function rawRows(o, info = {}) {
  const rows = [];
  for (const [key, v] of Object.entries(o || {})) {
    if (key === 'SourceFile') continue;
    const parts = key.split(':');
    const tag = parts.pop().replace(/ \(\d+\)$/, '');
    const g0 = parts[0] || '';
    const g1 = parts[1] || g0;
    if (DROP.has(g1 + ':' + tag)) continue;
    const isLong = v && typeof v === 'object' && !Array.isArray(v) && 'val' in v;
    let val = text(isLong ? v.val : v);
    let num = isLong && 'num' in v ? text(v.num) : '';
    if (g0 === 'File' && tag === 'FileName' && info.name) val = info.name;
    if (g0 === 'File' && tag === 'FileModifyDate') {
      if (!info.modified) continue;
      val = exifDate(info.modified);
    }
    if (num === val) num = '';
    rows.push({ g0, g1, tag, desc: isLong && v.desc || '', val, num });
  }
  return rows;
}

// Groups rows into tabs: [{ g0, rows }] with RAW_FIRST first (EXIF, IPTC, XMP always present, possibly empty).
export function rawTabs(rows) {
  const by = new Map();
  for (const k of ['EXIF', 'IPTC', 'XMP']) by.set(k, []);
  for (const r of rows) { if (!by.has(r.g0)) by.set(r.g0, []); by.get(r.g0).push(r); }
  const rank = (g) => { const i = RAW_FIRST.indexOf(g); return i >= 0 ? i : g === 'ExifTool' ? 999 : 100; };
  return [...by.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    .map(([g0, list]) => ({ g0, rows: list }));
}

// ExifTool's date format, in the computer's time zone.
function exifDate(ms) {
  const d = new Date(ms), p = (n) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset(), a = Math.abs(off);
  return `${d.getFullYear()}:${p(d.getMonth() + 1)}:${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` +
    `${off < 0 ? '-' : '+'}${p(Math.floor(a / 60))}:${p(a % 60)}`;
}
