// Register of Saudi municipal requirements used by Hayyanarsum's checks.
// Every value names its official source and clause. Status:
//   verified  – read in the official document and confirmed by an independent published report
//   extracted – read in the official document (scanned text); review against the PDF before relying on it
// Local plans of the planning area prevail over these national defaults (source res2024, §5 item 1).

export const CHECKED_ON = '2026-12-25';

export const SOURCES = Object.freeze({
  res2024: {
    title: 'اشتراطات إنشاء المباني السكنية',
    authority: 'وزارة البلديات والإسكان',
    instrument: 'قرار وزاري رقم 4500943139/1',
    issued: '15/10/1445 هـ',
    effective: '8 محرم 1446 هـ (14 يوليو 2024)',
    status: 'ساري',
    scope: 'الرخص الإنشائية الجديدة للمباني السكنية بأنواعها',
    url: 'https://momah.gov.sa/sites/default/files/2024-07/ashtratat%20a%27nsha%20almbany%20alsknyt%20almnshwrt%20%60ly%20mwq%60%20alwzart%20.pdf',
  },
  okaz2024: { title: 'عكاظ: قرار اعتماد الاشتراطات وتاريخ العمل بها', url: 'https://www.okaz.com.sa/ampArticle/2165939' },
  watan2024a: { title: 'الوطن: نسب البناء للفلل والعمائر', url: 'https://www.alwatan.com.sa/article/1150133' },
  watan2024b: { title: 'الوطن: تقليص ارتداد المجاورين ومواقف الفلل', url: 'https://www.alwatan.com.sa/ampArticle/1150097' },
  muraba2024: { title: 'المربع نت: نسب الدور الأرضي والأول ومواقف الفلل', url: 'https://www.almuraba.net/?p=684144' },
  eqtsad2024: { title: 'الاقتصاد: ارتداد الشوارع 30 م فأكثر والساحات', url: 'https://www.aleqtsad.org/?p=248408' },
  sbcLaw: { title: 'نظام تطبيق كود البناء السعودي', url: 'https://laws.boe.gov.sa/BoeLaws/Laws/LawDetails/cfc97985-4a9f-4012-832b-a9a700f21ed2/1' },
  riyadhCode: { title: 'أمانة الرياض: أكواد البناء والمقاطع الحضرية', url: 'https://eservices.alriyadh.gov.sa/Documents/BuildingCodes/T4.1%20v1.0.pdf' },
});

const R = (id, building, topic, title, rule, clause, status, confirm = []) =>
  Object.freeze({ id, building, topic, title, rule, source: 'res2024', clause, status, confirm });

export const RULES = Object.freeze([
  R('general.local-plan', 'all', 'عام', 'أولوية المخطط المعتمد', 'يلتزم المشروع بوثائق وأنظمة البناء والمخطط المعتمد لكل منطقة تخطيطية: الاستعمالات ونسب البناء والارتدادات وعدد الأدوار والارتفاع والأسوار والمواقف.', 'متطلبات التنظيم المكاني، بند 1', 'verified', ['okaz2024']),
  R('general.setback-measure', 'all', 'الارتدادات', 'طريقة قياس الارتداد', 'يُحتسب الارتداد من بداية حد الملكية إلى بداية حد البناء في الدور الأرضي.', '4، بند 11', 'verified', ['okaz2024']),
  R('general.setback-roofs', 'all', 'الارتدادات', 'أسطح البناء في الارتدادات', 'لا تُستخدم أسطح البناء في الارتدادات تراساً أو بلكونة، ولا توضع عليها أجهزة تكييف أو أطباق استقبال.', '4، بند 12', 'verified', ['okaz2024']),
  R('villa.coverage.ground', 'villa', 'نسب البناء', 'نسبة بناء الدور الأرضي للفيلا', 'لا تزيد على 75% من مساحة الأرض، شاملة الملاحق الأرضية.', '4-1، بند 1', 'verified', ['watan2024a', 'muraba2024']),
  R('villa.coverage.first', 'villa', 'نسب البناء', 'نسبة بناء الدور الأول للفيلا', 'لا تزيد على 75% من مساحة الأرض.', '4-1، بند 2', 'verified', ['muraba2024']),
  R('villa.coverage.annex', 'villa', 'نسب البناء', 'نسبة الملحق العلوي للفيلا', 'لا تزيد على 70% من مساحة الدور الذي أسفله، دون السلالم والمصاعد.', '4-1، بند 3', 'verified', ['watan2024a']),
  R('villa.setback.front', 'villa', 'الارتدادات', 'الارتداد الأمامي للفيلا (شارع أقل من 30 م)', 'خُمس عرض الشارع، بحد أدنى 3 م.', '4-1، بند 4', 'extracted'),
  R('villa.setback.front30', 'villa', 'الارتدادات', 'الارتداد الأمامي للفيلا (شارع 30 م فأكثر)', 'لا يقل عن 6 م.', '4-1، بند 5', 'verified', ['eqtsad2024']),
  R('villa.setback.street', 'villa', 'الارتدادات', 'الارتداد على الشوارع الجانبية والخلفية للفيلا', 'خُمس عرض الشارع، بحد أدنى 2 م.', '4-1، بند 4', 'extracted'),
  R('villa.setback.neighbor', 'villa', 'الارتدادات', 'الارتداد جهة المجاورين للفيلا', 'لا يقل عن 1٫5 م (خُفّض من 2 م).', '4-1، بند 4', 'verified', ['watan2024b']),
  R('villa.setback.square', 'villa', 'الارتدادات', 'الارتداد على الساحات والميادين للفيلا', 'لا يقل عن 3 م.', '4-1، بند 4', 'verified', ['eqtsad2024']),
  R('villa.setback.annex', 'villa', 'الارتدادات', 'ارتداد الملحق العلوي للفيلا', 'لا يقل عن 1٫5 م عن الشوارع والساحات المحيطة.', '4-1، بند 6', 'extracted'),
  R('villa.parking', 'villa', 'المواقف', 'مواقف الفيلا داخل الملكية', 'موقف واحد للفيلا التي مساحتها 400 م² فأقل، وموقفان لما يزيد على 400 م².', '4، بند 14', 'verified', ['watan2024b', 'muraba2024', 'eqtsad2024']),
  R('villa.parking.unit', 'villa', 'المواقف', 'موقف لكل وحدة عند فصل الأدوار', 'عند فصل الأدوار أو استخدام الملحق وحدةً مستقلة: موقف لكل وحدة داخل حدود الملكية.', '4-1، بند 3', 'verified', ['muraba2024']),
  R('villa.width.attached', 'villa', 'الأرض', 'عرض قطعة الفيلا المتصلة أو شبه المتصلة عند فصل الأدوار', 'لا يقل عن 10 م.', '4، بند 11', 'verified', ['okaz2024']),
  R('villa.width.detached', 'villa', 'الأرض', 'عرض قطعة الفيلا المنفصلة عند فصل الأدوار', 'لا يقل عن 12 م على الشارع.', '4، بند 11', 'extracted'),
  R('villa.height', 'villa', 'الارتفاعات', 'أقصى ارتفاع للفيلا', '14 م من منتصف الرصيف إلى أعلى الملحق العلوي.', '5-1-5، بند 3', 'extracted'),
  R('villa.parapet', 'villa', 'الارتفاعات', 'سترة سطح الفيلا', 'بين 1٫7 م و2 م.', '5-1-5، بند 5', 'extracted'),
  R('villa.projection', 'villa', 'البروزات', 'البروزات على الشارع للفيلا', 'لا بروز على شارع أقل من 10 م، وحتى 1٫25 م على الشوارع 10 م فأكثر.', '5-1-5، بند 11', 'extracted'),
  R('apartment.coverage.ground', 'apartment', 'نسب البناء', 'نسبة بناء الدور الأرضي للعمارة', 'لا تزيد على 65% من مساحة الأرض.', '4-2، بند 1', 'verified', ['watan2024a']),
  R('apartment.coverage.upper', 'apartment', 'نسب البناء', 'نسبة بناء الدور الأول والمتكرر للعمارة', 'لا تزيد على 75% من مساحة الأرض.', '4-2، بند 2', 'verified', ['watan2024a']),
  R('apartment.coverage.annex', 'apartment', 'نسب البناء', 'نسبة الملحق العلوي للعمارة', 'لا تزيد على 70% من مساحة الدور الذي أسفله.', '4-2، بند 3', 'verified', ['watan2024a']),
  R('apartment.setback.front', 'apartment', 'الارتدادات', 'الارتداد الأمامي للعمارة', 'خُمس عرض الشارع، بحد أدنى 3 م.', '4-2، بند 4', 'extracted'),
  R('apartment.setback.street', 'apartment', 'الارتدادات', 'الارتداد على الشوارع الجانبية والخلفية للعمارة', 'خُمس عرض الشارع، بحد أدنى 2 م.', '4-2، بند 4', 'extracted'),
  R('apartment.setback.lane', 'apartment', 'الارتدادات', 'الارتداد جهة المجاورين والممرات للعمارة', '2 م للمباني حتى 5 أدوار، و3 م لما يزيد على 5 أدوار.', '4-2، بند 4', 'extracted'),
  R('apartment.parking', 'apartment', 'المواقف', 'مواقف الشقق داخل الملكية', '1٫5 موقف لكل وحدة سكنية، ويُقرّب الكسر إلى العدد الأعلى.', '4-2، بند 6', 'extracted'),
  R('apartment.parking.retail', 'apartment', 'المواقف', 'مواقف المحلات التجارية', 'موقف لكل 45 م² من المساحة التجارية، وبما لا يقل عن موقف لكل محل.', '4-2، بند 5', 'extracted'),
  R('apartment.height', 'apartment', 'الارتفاعات', 'أقصى ارتفاع للعمارة السكنية في التعريف', '23 م إجمالي ارتفاع المبنى.', '2، المصطلحات', 'extracted'),
]);

export const STATUS_LABELS = Object.freeze({
  verified: 'متحقق: نص رسمي ومصدر مستقل',
  extracted: 'من النص الرسمي: يُراجع مع الملف',
});

export const BUILDING_LABELS = Object.freeze({ all: 'عام', villa: 'فيلا', apartment: 'عمارة سكنية' });

// Cities with an official local building code found so far. Others: confirm with the Amanah.
export const LOCAL_CODES = Object.freeze({
  'الرياض': { source: 'riyadhCode', note: 'لأمانة الرياض أكواد بناء حسب المقطع الحضري تحدد عرض القطعة ومساحتها وأنماط التطوير؛ يُرجع إلى المقطع الذي تقع فيه القطعة.' },
});

export const ruleById = id => RULES.find(rule => rule.id === id);
export const rulesFor = building => RULES.filter(rule => rule.building === 'all' || rule.building === building || (building === 'mixed-apartment' && rule.building === 'apartment'));

// Pure requirement functions used by the checks (all values from the register above).
export function villaFrontSetback(streetWidth) {
  if (!(streetWidth > 0)) return null;
  return streetWidth >= 30 ? { minimum: 6, rule: 'villa.setback.front30' } : { minimum: Math.max(streetWidth / 5, 3), rule: 'villa.setback.front' };
}
export function villaParking(landArea, separateUnits = 0) {
  if (!(landArea > 0)) return null;
  const base = landArea <= 400 ? 1 : 2;
  return Math.max(base, Number.isSafeInteger(separateUnits) && separateUnits > 0 ? separateUnits : 0);
}
export function edgeSetback(building, kind, { streetWidth, floorCount } = {}) {
  if (kind === 'street') return streetWidth > 0 ? { minimum: Math.max(streetWidth / 5, 2), rule: building === 'villa' ? 'villa.setback.street' : 'apartment.setback.street' } : null;
  if (kind === 'neighbor') {
    if (building === 'villa') return { minimum: 1.5, rule: 'villa.setback.neighbor' };
    return Number.isSafeInteger(floorCount) && floorCount > 0 ? { minimum: floorCount > 5 ? 3 : 2, rule: 'apartment.setback.lane' } : null;
  }
  if (kind === 'square' && building === 'villa') return { minimum: 3, rule: 'villa.setback.square' };
  return null;
}
