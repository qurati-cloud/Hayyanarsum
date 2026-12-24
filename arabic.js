// Arabic number–noun agreement: 1 مفرد، 2 مثنى، 3–10 جمع، 11–99 مفرد منصوب، 100 مفرد.
export function count(n, { one, two, few, many, hundred = one }) {
  const v = Math.abs(Math.trunc(Number(n) || 0));
  const num = v.toLocaleString('en-US');
  if (v === 1) return one;
  if (v === 2) return two;
  const r = v % 100;
  if (v === 0) return `${num} ${few}`;
  if (r >= 3 && r <= 10) return `${num} ${few}`;
  if (r >= 11 && r <= 99) return `${num} ${many}`;
  return `${num} ${hundred}`;
}
export const days = n => count(n, { one: 'يوم واحد', two: 'يومان', few: 'أيام', many: 'يوماً', hundred: 'يوم' });
export const devices = n => count(n, { one: 'جهاز واحد', two: 'جهازان', few: 'أجهزة', many: 'جهازاً', hundred: 'جهاز' });
export const spaces = n => count(n, { one: 'فراغ واحد', two: 'فراغان', few: 'فراغات', many: 'فراغاً', hundred: 'فراغ' });
export const projects = n => count(n, { one: 'مشروع واحد', two: 'مشروعان', few: 'مشاريع', many: 'مشروعاً', hundred: 'مشروع' });
export const requests = n => count(n, { one: 'طلب واحد', two: 'طلبان', few: 'طلبات', many: 'طلباً', hundred: 'طلب' });
