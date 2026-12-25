// Bill of quantities grouped by work item, priced from a rate book the user or office fills in.
// No default prices: a rate without a source and date is flagged, never invented.
import { area, length, elementLevel, groundLevel, slabNetArea, valid, wallQuantities } from './engine.js';
import { wallVolumeSummary, slabVolumeSummary } from './wall-volume.js';
import { storedZip } from './zip.js';

export const VAT_SOURCE = Object.freeze({
  rate: 15,
  title: 'هيئة الزكاة والضريبة والجمارك: نسبة ضريبة القيمة المضافة 15% منذ 1 يوليو 2020',
  url: 'https://zatca.gov.sa/ar/MediaCenter/News/Pages/News-342.aspx',
});

// code → label, unit. Order is the order of the bill.
export const WORK_ITEMS = Object.freeze([
  ['walls.length', 'أطوال الجدران', 'م.ط'],
  ['walls.area', 'مساحة الجدران الصافية بعد خصم الفتحات', 'م²'],
  ['walls.plaster', 'لياسة ودهان الجدران (وجهان)', 'م²'],
  ['walls.volume', 'حجم الجدران الصافي', 'م³'],
  ['slabs.area', 'مساحة البلاطات الصافية', 'م²'],
  ['slabs.volume', 'حجم خرسانة البلاطات الصافي', 'م³'],
  ['rooms.floor', 'أرضيات الفراغات (بلاط أو تشطيب)', 'م²'],
  ['rooms.ceiling', 'أسقف الفراغات (لياسة أو جبس)', 'م²'],
  ['doors.count', 'الأبواب', 'عدد'],
  ['windows.count', 'النوافذ', 'عدد'],
  ['windows.area', 'مساحة زجاج النوافذ', 'م²'],
].map(([code, label, unit]) => Object.freeze({ code, label, unit })));

const round = (value, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;

export function boqQuantities(shapes, levels = [groundLevel]) {
  const q = Object.fromEntries(WORK_ITEMS.map(item => [item.code, 0]));
  const notes = [];
  let wallsWithoutHeight = 0;
  for (const shape of shapes) {
    if (!elementLevel(shape, levels) || !valid(shape)) continue;
    if (shape.type === 'wall') {
      q['walls.length'] += length(shape);
      if (shape.z == null) { wallsWithoutHeight++; continue; }
      const { netArea } = wallQuantities(shape);
      q['walls.area'] += netArea;
      q['walls.plaster'] += 2 * netArea;
      for (const opening of shape.openings) {
        if (opening.kind === 'door') q['doors.count']++;
        else { q['windows.count']++; q['windows.area'] += opening.width * opening.height; }
      }
    } else if (shape.type === 'slab') {
      q['slabs.area'] += slabNetArea(shape);
    } else if (shape.type === 'room') {
      q['rooms.floor'] += area(shape);
      q['rooms.ceiling'] += area(shape);
    }
  }
  const walls = wallVolumeSummary(shapes, levels);
  q['walls.volume'] = walls.netVolume ?? walls.separateVolume;
  if (walls.netVolume === null) notes.push('تعذّر خصم تقاطعات الجدران، فالحجم هو مجموع الأحجام الفردية.');
  const slabs = slabVolumeSummary(shapes, levels);
  q['slabs.volume'] = slabs.netVolume ?? slabs.separateVolume;
  if (slabs.netVolume === null) notes.push('تعذّر خصم تداخل البلاطات، فالحجم هو مجموع الأحجام الفردية.');
  if (wallsWithoutHeight) notes.push(`جدران بلا ارتفاع أو سماكة لم تدخل في المساحات والأحجام والفتحات: ${wallsWithoutHeight}.`);
  for (const key of Object.keys(q)) q[key] = round(q[key]);
  return { quantities: q, notes };
}

export function cleanRate(value) {
  if (!value || typeof value !== 'object') return null;
  const rate = Number(value.rate);
  if (!Number.isFinite(rate) || rate < 0 || rate > 1e9) return null;
  const text = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value.date ?? '') ? value.date : '';
  return { rate, source: text(value.source, 200), date };
}

export function cleanRates(value) {
  const out = {};
  if (value && typeof value === 'object') for (const { code } of WORK_ITEMS) {
    const rate = cleanRate(value[code]);
    if (rate) out[code] = rate;
  }
  return out;
}

export function cleanCostSettings(value = {}) {
  const pct = (v, fallback) => (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100 ? Number(v) : fallback);
  return { contingency: pct(value?.contingency, 0), vat: pct(value?.vat, VAT_SOURCE.rate) };
}

export function costBill(quantities, rates = {}, settings = {}) {
  const { contingency, vat } = cleanCostSettings(settings);
  const lines = WORK_ITEMS.filter(item => quantities[item.code] > 0).map((item, index) => {
    const quantity = quantities[item.code];
    const priced = rates[item.code];
    const amount = priced ? round(quantity * priced.rate, 2) : null;
    return { no: index + 1, ...item, quantity, rate: priced?.rate ?? null, source: priced?.source ?? '', date: priced?.date ?? '', amount,
      flag: !priced ? 'بلا سعر' : !priced.source || !priced.date ? 'السعر بلا مصدر أو تاريخ' : '' };
  });
  const subtotal = round(lines.reduce((sum, line) => sum + (line.amount ?? 0), 0), 2);
  const contingencyAmount = round(subtotal * contingency / 100, 2);
  const vatAmount = round((subtotal + contingencyAmount) * vat / 100, 2);
  return { lines, subtotal, contingency, contingencyAmount, vat, vatAmount, total: round(subtotal + contingencyAmount + vatAmount, 2),
    unpriced: lines.filter(line => line.rate == null).length, unsourced: lines.filter(line => line.rate != null && line.flag).length };
}

// ---------- Excel (.xlsx) without external libraries ----------
const xml = value => String(value).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const col = n => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };

function cell(ref, value, style = 0) {
  if (value == null || value === '') return `<c r="${ref}" s="${style}"/>`;
  if (typeof value === 'number') return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
  if (typeof value === 'object' && value.f) return `<c r="${ref}" s="${style}"><f>${xml(value.f)}</f>${value.v != null ? `<v>${value.v}</v>` : ''}</c>`;
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
}

export function boqWorkbook(bill, { project = 'مشروع', date = '', notes = [] } = {}) {
  const head = ['رقم', 'البند', 'الوحدة', 'الكمية', 'سعر الوحدة (ر.س)', 'الإجمالي (ر.س)', 'مصدر السعر', 'تاريخ السعر', 'ملاحظة'];
  const rows = [[{ v: 'حصر الكميات والتكلفة التقديرية · ' + project, s: 1 }], [{ v: 'تاريخ الإصدار: ' + date, s: 0 }], [],
    head.map(v => ({ v, s: 2 }))];
  const first = rows.length + 1;
  for (const line of bill.lines) {
    const r = rows.length + 1;
    rows.push([line.no, line.label, line.unit, { v: line.quantity, s: 3 }, { v: line.rate, s: 4 },
      { v: line.rate == null ? null : { f: `D${r}*E${r}`, v: line.amount }, s: 4 }, line.source, line.date, line.flag]);
  }
  const last = rows.length;
  const sum = (label, f, v) => { rows.push([null, { v: label, s: 2 }, null, null, null, { v: { f, v }, s: 5 }]); return rows.length; };
  const sub = sum('المجموع قبل الاحتياطي والضريبة', last >= first ? `SUM(F${first}:F${last})` : '0', bill.subtotal);
  const cont = sum(`احتياطي ${bill.contingency}%`, `F${sub}*${bill.contingency}/100`, bill.contingencyAmount);
  const vat = sum(`ضريبة القيمة المضافة ${bill.vat}%`, `(F${sub}+F${cont})*${bill.vat}/100`, bill.vatAmount);
  sum('الإجمالي التقديري', `F${sub}+F${cont}+F${vat}`, bill.total);
  rows.push([], [{ v: 'تقدير أولي من المخطط. الأسعار يُدخلها المستخدم أو المكتب مع مصدرها وتاريخها، وليست عرض سعر.', s: 0 }]);
  for (const note of notes) rows.push([{ v: note, s: 0 }]);
  rows.push([{ v: VAT_SOURCE.title + ' · ' + VAT_SOURCE.url, s: 0 }]);

  const sheetRows = rows.map((row, i) => `<row r="${i + 1}">${row.map((c, j) => {
    const { v, s } = c && typeof c === 'object' && 's' in c ? c : { v: c, s: 0 };
    return cell(col(j) + (i + 1), v, s);
  }).join('')}</row>`).join('');
  const widths = [5, 42, 8, 12, 16, 18, 30, 13, 26];
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${sheetRows}</sheetData></worksheet>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.000"/><numFmt numFmtId="165" formatCode="#,##0.00"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDFF3E8"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="6"><xf/><xf fontId="2" applyFont="1"/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="165" fontId="1" fillId="2" applyNumberFormat="1" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`;
  return storedZip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="BOQ" sheetId="1" r:id="rId1"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', sheet],
    ['xl/styles.xml', styles],
  ]);
}
