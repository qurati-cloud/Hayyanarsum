// Free ai for "صمّم من وصفك": Workers AI turns a free description (or an edit request)
// into a structured room program, which is then written in the exact line format the
// local extractor (project-brief.js) already reads. Geometry and checks stay local.

export const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

export const ROOM_TYPES = {
  bedroom: 'غرفة نوم', living: 'صالة', majlis: 'مجلس', kitchen: 'مطبخ', bathroom: 'حمام',
  toilet: 'دورة مياه', corridor: 'ممر', other: '',
};

const num = { type: ['number', 'null'] };
export const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'city', 'frontage', 'depth', 'storeys', 'setbacks', 'floors', 'questions'],
  properties: {
    kind: { type: ['string', 'null'], enum: ['villa', 'house', 'apartment', null] },
    city: { type: ['string', 'null'] },
    frontage: num, depth: num,
    storeys: { type: ['integer', 'null'] },
    setbacks: {
      type: 'object', additionalProperties: false, required: ['front', 'rear', 'left', 'right'],
      properties: { front: num, rear: num, left: num, right: num },
    },
    floors: {
      type: 'array', maxItems: 6,
      items: {
        type: 'object', additionalProperties: false, required: ['label', 'rooms'],
        properties: {
          label: { type: 'string' },
          rooms: {
            type: 'array', maxItems: 30,
            items: {
              type: 'object', additionalProperties: false, required: ['type', 'name', 'w', 'h'],
              properties: { type: { type: 'string', enum: Object.keys(ROOM_TYPES) }, name: { type: 'string' }, w: num, h: num },
            },
          },
        },
      },
    },
    questions: { type: 'array', maxItems: 5, items: { type: 'string' } },
  },
};

export const SYSTEM = `أنت مساعد تصميم معماري أولي في تطبيق «هيا نرسم» للمهندسين في السعودية.
حوّل وصف المستخدم إلى برنامج فراغات بصيغة JSON فقط.
القواعد:
- استخرج نوع المبنى (villa أو house أو apartment) والمدينة وعرض الأرض على الشارع وعمقها بالمتر وعدد الطوابق.
- الارتدادات: اكتبها فقط إذا ذكرها المستخدم صراحة، وإلا اجعلها null. لا تخترع اشتراطات أو أرقاماً نظامية.
- floors: لكل طابق قائمة فراغات بأبعاد صافية معقولة بالمتر (العرض w والعمق h)، مناسبة لعادات السكن في السعودية (مجلس رجال بمدخل مستقل، صالة عائلية، مطبخ، غرف نوم، دورات مياه، غرفة خادمة عند الطلب).
- type: استخدم bedroom لغرف النوم، majlis للمجلس، living للصالة وغرف الطعام، kitchen، bathroom، toilet، corridor، وother لغير ذلك.
- name: اسم عربي قصير للفراغ، مثل «مجلس رجال» أو «غرفة نوم رئيسية».
- مجموع مساحات فراغات كل طابق لا يتجاوز نحو 75٪ من مساحة الأرض بعد الارتدادات المذكورة.
- إذا كانت معلومة أساسية ناقصة (أبعاد الأرض، عدد الطوابق) فاجعلها null واكتب سؤالاً قصيراً عنها في questions.
- عند طلب تعديل على برنامج قائم: غيّر فقط ما طلبه المستخدم واحتفظ بباقي الفراغات وأبعادها كما هي.`;

const clean = (v, min, max) => (Number.isFinite(v) && v >= min && v <= max ? Math.round(v * 100) / 100 : null);
const text = (v, max) => (typeof v === 'string' ? v.replace(/[\r\n:؛;]+/gu, ' ').trim().slice(0, max) : '');

export function cleanProgram(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const sb = p.setbacks && typeof p.setbacks === 'object' ? p.setbacks : {};
  const floors = (Array.isArray(p.floors) ? p.floors : []).slice(0, 6).map((f, i) => ({
    label: text(f?.label, 40) || (i ? `الطابق ${i}` : 'الطابق الأرضي'),
    rooms: (Array.isArray(f?.rooms) ? f.rooms : []).slice(0, 30).flatMap(r => {
      const type = Object.hasOwn(ROOM_TYPES, r?.type) ? r.type : 'other';
      const name = text(r?.name, 50) || ROOM_TYPES[type] || 'فراغ';
      return [{ type, name, w: clean(r?.w, 0.8, 60), h: clean(r?.h, 0.8, 60) }];
    }),
  })).filter(f => f.rooms.length);
  return {
    kind: ['villa', 'house', 'apartment'].includes(p.kind) ? p.kind : null,
    city: text(p.city, 60) || null,
    frontage: clean(p.frontage, 3, 1000), depth: clean(p.depth, 3, 1000),
    storeys: Number.isInteger(p.storeys) && p.storeys >= 1 && p.storeys <= 60 ? p.storeys : null,
    setbacks: Object.fromEntries(['front', 'rear', 'left', 'right'].map(k => [k, clean(sb[k], 0, 100)])),
    floors,
    questions: (Array.isArray(p.questions) ? p.questions : []).slice(0, 5).map(q => text(q, 200)).filter(Boolean),
  };
}

const KIND = { villa: 'فيلا', house: 'منزل', apartment: 'عمارة سكنية' };
const SIDE = { front: 'الأمامي', rear: 'الخلفي', left: 'الأيسر', right: 'الأيمن' };
const m = v => String(v);

// Lines in the format the local extractor reads; one floor's rooms at a time.
export function programText(program, floorIndex = 0) {
  const lines = [];
  if (program.kind) lines.push(KIND[program.kind] + (program.city ? ' في ' + program.city : ''));
  if (program.city) lines.push('مدينة المشروع: ' + program.city);
  if (program.frontage && program.depth) lines.push(`أبعاد الأرض: ${m(program.frontage)} × ${m(program.depth)} م`);
  if (program.storeys) lines.push('عدد الطوابق: ' + program.storeys);
  const floor = program.floors[floorIndex] ?? program.floors[0];
  const bedrooms = floor ? floor.rooms.filter(r => r.type === 'bedroom').length : 0;
  if (floor) lines.push('عدد غرف النوم: ' + bedrooms);
  for (const side of ['front', 'rear', 'left', 'right']) {
    if (program.setbacks[side] !== null) lines.push(`الارتداد ${SIDE[side]}: ${m(program.setbacks[side])} م`);
  }
  for (const room of floor?.rooms ?? []) {
    const base = ROOM_TYPES[room.type];
    const label = room.type === 'bedroom' ? 'غرفة نوم'
      : room.type !== 'other' && room.type !== 'majlis' && room.name === base ? base
        : 'فراغ ' + room.name;
    lines.push(`- ${label}: ${room.w && room.h ? `${m(room.w)} × ${m(room.h)} م` : ''}`.trimEnd());
  }
  return lines.join('\n');
}

export async function runBrief(ai, { description, program, instruction }) {
  const user = program
    ? `البرنامج الحالي:\n${JSON.stringify(program)}\n\nطلب التعديل:\n${instruction}`
    : `وصف المشروع:\n${description}`;
  const out = await ai.run(MODEL, {
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }],
    response_format: { type: 'json_schema', json_schema: SCHEMA },
    max_tokens: 1800, temperature: 0.2,
  });
  let value = out?.response ?? out;
  if (typeof value === 'string') value = JSON.parse(value.slice(value.indexOf('{'), value.lastIndexOf('}') + 1));
  return cleanProgram(value);
}
