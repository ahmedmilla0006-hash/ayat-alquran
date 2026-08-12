# آيات القرآن

تطبيق قرآن كريم عربي بالكامل، يساعد على القراءة والاستماع والبحث وحفظ الآيات مع تجربة RTL مريحة على الهاتف والويب.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/ayat-alquran/src/App.tsx` — التنقل وتجربة التطبيق وصفحات القرآن.
- `artifacts/ayat-alquran/src/lib/quran.ts` — تكامل مصدر القرآن والصوت.
- `artifacts/ayat-alquran/src/hooks/use-quran.ts` — جلب البيانات وحالات التحميل.
- `artifacts/ayat-alquran/public/manifest.webmanifest` و`public/sw.js` — دعم PWA والتثبيت.
- `artifacts/ayat-alquran/src/index.css` — الثيم العربي الفاتح والليلي.

## Architecture decisions

- نص القرآن لا يُخزّن داخل الشيفرة؛ يُجلب بالنص العثماني من AlQuran.cloud.
- المفضلة وموضع القراءة والإعدادات تُحفظ محليًا على جهاز المستخدم، دون حساب أو خادم في النسخة الأولى.
- الصوت يستخدم روابط EveryAyah العامة مع اختيار القارئ وتتبع التقدم داخل المتصفح.
- التطبيق frontend-first مع حالات واضحة لانقطاع الشبكة ومصدر بيانات ظاهر في الإعدادات.

## Product

يتيح التطبيق فهرس السور وقراءة الآيات بتنسيقات متعددة، البحث الفعلي في القرآن، التلاوة مع التحكم والتكرار، المفضلة، متابعة القراءة، وإعدادات مريحة تشمل الوضع الليلي وحجم الخط. يدعم التثبيت كتطبيق PWA على Android.

## User preferences

- الواجهة عربية RTL بالكامل.
- الهوية البصرية هادئة: أخضر إسلامي، كريمي، ولمسات ذهبية.
- تجربة الهاتف وسهولة القراءة أولوية.

## Gotchas

- لا تُضاف آيات ثابتة داخل الواجهة؛ أي نص قرآني يجب أن يأتي من مصدر البيانات الموثوق.
- يجب الحفاظ على `BASE_PATH` و`PORT` المُمررين من workflow عند تشغيل Vite.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
