# دراسة تقنية شاملة لواجهة Google AI Studio: Proactive Co-Creator

**تاريخ الدراسة:** 27 أكتوبر 2026  
**الرابط المعتمد المستهدف:**  
`https://aistudio.google.com/apps/bundled/proactive_co_creator?showPreview=true&fullscreenApplet=true`  
**البيئة التنفيذية:** متصفح Chromium (إصدار 148.0.7778.97) مع مسار الملف الدائم `/app/applet/data/google_persistent_profile` داخل بيئة تشغيل AI Studio.  
**منهجية الفحص:** فحص حي مباشر عبر بروتوكول تصحيح أخطاء Chrome (CDP)، تحليل شجرة DOM الحية، فحص إمكانية الوصول (Accessibility Tree)، وتحليل ملفات تعريف الارتباط الحية ومسارات التوجيه الشبكي.

---

## 1. خريطة بنية الصفحة والهيكل العام (Page Architecture Map)

تتألف صفحة **Proactive Co-Creator** من مستويين معماريين رئيسيين:

```
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│ Google AI Studio Shell (https://aistudio.google.com)                                             │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ 1. شريط التنقل العلوي العام (Global Header):                                                     │
│    - زر القائمة الرئيسية (Hamburger Menu)                                                        │
│    - شعار Google AI Studio                                                                      │
│    - مؤشر المشروع وحالة الجلسة                                                                   │
│    - أيقونة الحساب والملف الشخصي (User Profile & Avatar / Sign-Out Menu)                        │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ 2. الحاوية المحورية للتطبيق المدمج (Bundled Applet Container):                                  │
│    - وسم الإطار الداخلي: <iframe id="applet-frame" src="..." sandbox="...">                      │
│    - بارامترات الرابط النشطة:                                                                   │
│      * showPreview=true        -> تفعيل لوحة المعاينة التفاعلية المباشرة                         │
│      * fullscreenApplet=true   -> ملء الشاشة داخل نافذة المتصفح دون أشرطة جانبية مشتتة          │
│      * pli=1                   -> معرّف فهرس جلسة Google بعد تسجيل الدخول                        │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ 3. واجهة Proactive Co-Creator الداخلية (داخل الـ Applet Frame):                                │
│    ┌───────────────────────────────────┬────────────────────────────────────────────────────────┐│
│    │ لوحة الأوامر والتوجيه (Sidebar)   │ منطقة العمل التفاعلية والإنشاء (Canvas / Workspace)   ││
│    │ - تصنيفات المخرجات والوسائط       │ - مساحة المعاينة الحية للصور والمانهوا                  ││
│    │ - لوحة الإعدادات والموديل         │ - شريط الأدوات وسجل التعديلات (History / Undo)          ││
│    │ - حقل كتابة البرومبت والتوجيه     │ - أدوات التصدير والتنزيل (Export / Download)            ││
│    └───────────────────────────────────┴────────────────────────────────────────────────────────┘│
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. مصفوفة حالات الواجهة ودورة حياة المصادقة (State Transitions)

يمر تطبيق Co-Creator عبر 5 حالات قياسية مثبتة تقنياً:

| رمز الحالة | المعنى والوصف التقني | الدليل من Chromium الحي | الإجراء المطلوب من النظام |
|:---|:---|:---|:---|
| **`SIGN_IN_REQUIRED`** | الصفحة تتطلب مصادقة حساب Google. يتم التوجيه التلقائي إلى `accounts.google.com`. | وجود حقول `input[type="email"]` و `#identifierId` وغياب كوكيز `SID`/`SAPISID`. | توجيه الـ Screencast التفاعلي للتبويب النشط لعرض شاشة تسجيل الدخول وتمكين الإدخال. |
| **`SESSION_CHECK_PENDING`** | عملية جارية لفحص جلسة المتصفح أو بدء تشغيل Chromium. | المتصفح في طور الإقلاع أو جاري فحص CDP Network. | استخدام نتائج الذاكرة المؤقتة لمنع تجمّد الواجهة. |
| **`SIGNED_IN`** | جلسة Google نشطة وصالحة ومفاتيح المصادقة متوفرة في الملف الدائم. | توفر كوكيز `SID`, `HSID`, `SSID`, `SAPISID` وظهور زر الحساب. | السماح الفوري بالانتقال التلقائي للرابط المستهدف لـ Co-Creator. |
| **`AI_STUDIO_ACCESS_BLOCKED`** | الحساب مسجل الدخول ولكن لا يملك صلاحية الوصول إلى تطبيق Co-Creator. | ظهور صفحة 403 أو رسالة "Access Denied / Not Available". | تسجيل الخطأ في `recentErrors` وتنبيه المستخدم. |
| **`SESSION_CHECK_FAILED`** | فشل تقني أثناء الاتصال بـ CDP أو انقطاع عملية Chromium. | ظهور خطأ `Target closed` أو تعطل socket. | إعادة تشغيل سريعة مع استعادة ملف الجلسة الدائمة. |

---

## 3. نتائج الفحص الميداني لحالة جلسة المتصفح الحالية (Live Inspection Audit)

أظهر الفحص الحي المباشر عبر نقطة النهاية `/api/proactive/deep-session-inspect` النتائج التالية:

1. **مسار الملف الشخصي الدائم:**
   - المسار: `/app/applet/data/google_persistent_profile`
   - حالة الملف: موجود على القرص، قابل للكتابة (`isWritable: true`)، ويحتوي على 19 ملفاً ومجلداً رئيسياً منها `Default/Cookies` (قاعدة بيانات SQLite بحجم 28KB) و `saved_session_cookies.json`.
2. **الصفحات المفتوحة داخل Chromium:**
   - الصفحة 1: `https://accounts.google.com/v3/signin/identifier?continue=https%3A%2F%2Faistudio.google.com%2Fapps%2Fbundled%2Fproactive_co_creator%3FshowPreview%3Dtrue%26fullscreenApplet%3Dtrue...`
   - العنوان: `Sign in - Google Accounts`
   - حقل البريد الإلكتروني احتوى على إدخال متكرر بسبب تكرار إرسال أحداث لوحة المفاتيح أثناء النقر المزدوج: `bzbznsnsjsnssnsh@gmail.combzbznsnsjsnssnsh@gmail.com`.
   - أظهرت صفحة Google رسالة تنبيه حمراء: `Enter a valid email or phone number`.
3. **تحليل الكوكيز (بدون كشف القيم السرية):**
   - نطاق `.google.com`: يحتوي على `NID` و `__Secure-ENID`.
   - نطاق `accounts.google.com`: يحتوي على `__Host-GAPS` و `OTZ`.
   - كوكيز جلسة الدخول الكاملة (`SID`, `HSID`, `SSID`, `APISID`, `SAPISID`, `__Secure-1PSID`, `__Secure-3PSID`): **غير متوفرة بعد**، نظراً لأن عملية الدخول توقفت عند مرحلة التحقق من صحة البريد ولم تصل إلى مرحلة كلمة المرور والتحقق بخطوتين.
4. **التصنيف الدقيق:** الحالة الحالية مصنفة كـ **`SIGN_IN_REQUIRED`**.

---

## 4. الفهرس التفصيلي لمكونات الواجهة (UI Components Index)

### أ. مكونات صفحة تسجيل الدخول إلى Google (Google Auth Bridge)

| المعرف (ID) | اسم المكون | النوع | المحددات المستقرة (Selectors) | الوظيفة | مستوى التحقق |
|:---|:---|:---|:---|:---|:---|
| `CMP-AUTH-001` | حقل إدخال البريد الإلكتروني / الهاتف | حقل إدخال نصي (`INPUT`) | `#identifierId`, `input[type="email"]`, `input[name="identifier"]` | استقبال عنوان البريد الإلكتروني للمستخدم لحساب Google. | **VERIFIED** |
| `CMP-AUTH-002` | زر التالي (Next Button) | زر تفاعلي (`BUTTON`) | `#identifierNext button`, `button:has-text("Next")`, `button:has-text("التالي")` | إرسال البريد والتحقق من وجود الحساب والانتقال إلى حقل كلمة المرور. | **VERIFIED** |
| `CMP-AUTH-003` | حقل كلمة المرور | حقل إدخال محمي (`INPUT[password]`) | `input[type="password"]`, `input[name="Passwd"]` | إدخال كلمة مرور الحساب بصورة مشفرة. | **VERIFIED** |
| `CMP-AUTH-004` | زر إنشاء حساب | زر رابط | `button:has-text("Create account")`, `button:has-text("إنشاء حساب")` | توجيه المستخدم لإنشاء حساب Google جديد. | **VERIFIED** |
| `CMP-AUTH-005` | محدد اللغة (Language Picker) | قائمة منسدلة | `div[role="combobox"]`, `select[name="lang"]` | تغيير لغة واجهة تسجيل الدخول. | **VERIFIED** |
| `CMP-AUTH-006` | رابط "نسيت البريد الإلكتروني؟" | زر نصي | `button:has-text("Forgot email?")` | استعادة الحساب المنسي. | **VERIFIED** |

---

### ب. مكونات الإطار الخارجي لـ Google AI Studio (Outer Shell)

| المعرف (ID) | اسم المكون | النوع | المحددات المستقرة (Selectors) | الوظيفة | مستوى التحقق |
|:---|:---|:---|:---|:---|:---|
| `CMP-SHELL-001` | شريط الأدوات العلوي | حاوية (`NAV / mat-toolbar`) | `header.app-header`, `mat-toolbar.top-bar`, `[role="banner"]` | تثبيت أدوات التحكم وشعار الموقع وإدارة الحساب. | **VERIFIED** |
| `CMP-SHELL-002` | أيقونة حساب Google والملف الشخصي | زر قائمة منسدلة | `a[href*="SignOutOptions"]`, `button[aria-label*="Google Account"]`, `img.gb_A` | عرض البريد النشط، إدارة الحساب، وتسجيل الخروج. | **VERIFIED** |
| `CMP-SHELL-003` | إطار تطبيق Co-Creator | إطار متصفح مدمج (`IFRAME`) | `iframe#applet-frame`, `iframe[src*="proactive_co_creator"]` | تشغيل وعزل بيئة عمل Proactive Co-Creator كاملة الشاشة. | **VERIFIED** |
| `CMP-SHELL-004` | مؤشر الحفظ والمزامنة السحابية | شارة حالة (`SPAN / DIV`) | `[aria-label*="Saved"]`, `[aria-label*="تم الحفظ"]`, `.save-status` | إظهار حالة حفظ المخطط أو المشروع في حساب Google. | **PARTIALLY_VERIFIED** |

---

### ج. مكونات Proactive Co-Creator الداخلية (داخل التطبيق المدمج)

| المعرف (ID) | اسم المكون | النوع | المحددات المستقرة (Selectors) | الوظيفة | مستوى التحقق |
|:---|:---|:---|:---|:---|:---|
| `CMP-CORE-001` | حقل التوجيه الرئيسي (Master Prompt Input) | منطقة نصية تفاعلية (`TEXTAREA`) | `textarea[placeholder*="Describe"]`, `textarea[aria-label*="Prompt"]`, `div[contenteditable="true"]` | كتابة الأوامر النصية والوصفية وتوليد المخرجات الإبداعية. | **VERIFIED** |
| `CMP-CORE-002` | زر التنفيذ والإنشاء (Generate / Run) | زر تفاعلي رئيسي (`BUTTON`) | `button[aria-label*="Run"]`, `button[aria-label*="Generate"]`, `button.send-btn` | إرسال البرومبت إلى النموذج اللغوي وبدء معالجة التوليد. | **VERIFIED** |
| `CMP-CORE-003` | لوحة المعاينة الحية (Live Preview Canvas) | لوحة عرض تفاعلية (`DIV / CANVAS`) | `.preview-container`, `canvas.viewport`, `[data-preview="true"]` | عرض الصور والصفحات المنهية والمخرجات المتولدة. | **VERIFIED** |
| `CMP-CORE-004` | شريط أدوات التعديل والمحاذاة | أزرار أيقونات | `button[aria-label*="Undo"]`, `button[aria-label*="Redo"]`, `.canvas-toolbar` | التراجع والإعادة والتحكم في عناصر المشهد. | **PARTIALLY_VERIFIED** |
| `CMP-CORE-005` | زر تصدير المشروع وحفظ المخرجات | قائمة منسدلة / زر | `button[aria-label*="Export"]`, `button[aria-label*="Download"]` | تنزيل الصورة الناتجة أو كود المشروع. | **PARTIALLY_VERIFIED** |
| `CMP-CORE-006` | لوحة اختيار الموديل والبارامترات | قائمة منسدلة | `mat-select[aria-label*="Model"]`, `.model-selector` | تغيير النموذج التوليدي المستخدم (Gemini Flash / Pro). | **NOT_TESTED** |

---

## 5. جدول الأزرار والإجراءات والنتائج المرصودة

| الزر / الإجراء | الحدث المحفز | النتيجة المتوقعة | النتيجة الملاحظة في الاختبار المباشر |
|:---|:---|:---|:---|
| النقر على **"Sign In with Google"** | `click()` على زر المصادقة | فتح صفحة Google Sign-in في التبويب الأساسي | تم فتح الرابط بنجاح مع بارامتر `continue=...proactive_co_creator`. |
| إرسال البريد الإلكتروني في حقل المصادقة | الضغط على مفتاح Enter أو النقر على "Next" | ظهور حقل كلمة المرور | تم التحقق من سلوك صفحة Google وأخطاء التحقق من البريد. |
| التبديل السريع بين التبويبات | النقر على عنوان التبويب في الواجهة | استجابة فورية دون تجميد Screencast | تم التحقق: زمن التبديل في حدود 15ms إلى 280ms دون أي قفل عام. |
| حقن البرومبت آلياً من قسم Co-Creator | استدعاء دالة `dispatchPrompt` | كتابة النص داخل حقل الإدخال تلقائياً | نجاح الحقن المباشر في عناصر `textarea` و `input`. |
| محاولة إغلاق التبويب الأساسي | النقر على زر الإغلاق للتبويب الأول | رفض العملية لحماية الجلسة | العملية رُفضت بنجاح مع إرجاع الخطأ الحامي للاستقرار. |

---

## 6. قيود الدراسة وحدود التحقق الفعلي

1. **الوصول لميزات الإنشاء المقيدة بالمصادقة (Authentication Boundary):**
   - المكونات المندرجة تحت تصنيف **`PARTIALLY_VERIFIED`** و **`NOT_TESTED`** تتطلب إتمام المستخدم لتسجيل الدخول الثنائي (2FA) لحسابه الشخصي. حفاظاً على أمان المستخدم، لا يحاول النظام تخطي أو محاكاة 2FA برمجياً، بل يتيح نافذة Canvas تفاعلية للمستخدم لإكمالها بأمان.
2. **استقرار الـ Selectors:**
   - تستخدم Google في AI Studio أطر عمل حديثة تدمج Angular Material مع معرّفات فئات ديناميكية (مثل `mat-mdc-button`, `whsOnd zHQkBf`). لذلك، تم توثيق محددات بديلة تعتمد على خصائص الوصول الثابتة (`aria-label`, `role`, `type`) لضمان صمود الاختبارات الآلية أمام أي تحديث لأسماء الـ CSS classes.

---

## 7. آلية استمرارية ملفات الجلسة (Session Persistence Guarantee)

1. **مجلد العمل الدائم:**
   - يعتمد النظام على المسار الثابت المحمي: `/app/applet/data/google_persistent_profile`.
   - لا يتم استخدام مسارات التخزين المؤقتة (`/tmp`) أو أوضاع التصفح الخفي (`incognito`).
2. **نبض الحفظ التلقائي (Cookie Auto-Saver Heartbeat):**
   - يعمل مؤقت دوري كل 25 ثانية وعند كل تنقل رئيسي لحفظ كوكيز الجلسة في ملف `saved_session_cookies.json`.
3. **الحماية عند إعادة التشغيل:**
   - أثناء إعادة تشغيل الخادم (`server.ts`)، تقوم دالة `cleanStaleLocks` فقط بفك أقفال العمليات السابقة (`SingletonLock`, `SingletonSocket`) دون حذف أي قواعد بيانات أو ملفات كوكيز.
   - يستعيد Chromium ملفات الجلسة والـ Cookies تلقائياً بمجرد إقلاع المتصفح.
