# مسارات العمل الفنية لـ Google AI Studio: Proactive Co-Creator

**تاريخ التوثيق:** 27 أكتوبر 2026  
**النطاق:** توثيق تسلسل الخطوات البرمجية وآليات العمل التفاعلية لنظام Co-Creator داخل Chromium وبيئة Node.js / React.

---

## سير العمل 1: فحص جلسة Google والمصادقة التفاعلية (Authentication & Ingestion Workflow)

### الهدف:
اكتشاف حالة جلسة Google الحقيقية في المتصفح، والتعامل مع التحويلات الطبيعية إلى `accounts.google.com` دون اعتبارها فشلاً، وتوجيه المستخدم لإكمال تسجيل الدخول بأمان عبر شاشة العرض التفاعلية.

### المخطط التدفقي:
```
[طلب فحص الجلسة]
       │
       ▼
[فحص كوكيز CDP عبر Network.getAllCookies]
       │
   ├──> هل تتوفر كوكيز SID و SAPISID و __Secure-1PSID؟
   │         │
   │         ├─ نعم ──> [فحص DOM للصفحة النشطة: هل يوجد زر الحساب/البريد؟]
   │         │               │
   │         │               ├─ نعم ──> [حالة: SIGNED_IN] ──> [تمكين الوصول إلى Co-Creator]
   │         │               └─ لا ───> [حالة: SIGNED_IN (جاهزة للتنقل)]
   │         │
   │         └─ لا ───> [فحص رابط الصفحة النشطة وDOM]
   │                         │
   │                         ├─ الرابط يحتوي accounts.google.com أو شاشة تسجيل دخول؟
   │                         │       │
   │                         │       └─ نعم ──> [حالة: SIGN_IN_REQUIRED]
   │                         │                      │
   │                         │                      ▼
   │                         │               [عرض شاشة Screencast]
   │                         │                      │
   │                         │                      ▼
   │                         │               [المستخدم يدخل البريد وكلمة المرور و2FA]
   │                         │                      │
   │                         │                      ▼
   │                         │               [Google يصدر كوكيز الجلسة ويُرجع المستخدم]
   │                         │                      │
   │                         │                      ▼
   │                         │               [حفظ الكوكيز في saved_session_cookies.json]
   │                         │
   │                         └─ لا ───> [حالة: SESSION_CHECK_PENDING / UNKNOWN]
```

### الخطوات البرمجية:
1. يستدعي النظام `proactiveBrowserManager.verifyGoogleSessionLive(false)`.
2. يتصل النظام بالمتصفح عبر جلسة CDP للحصول على ملفات تعريف الارتباط النشطة دون طباعة أو تسريب قيمها السرية.
3. إذا كانت الصفحة على `accounts.google.com`، فإن بارامتر `continue` يحتوي على:
   `https://aistudio.google.com/apps/bundled/proactive_co_creator?showPreview=true&fullscreenApplet=true`
4. يتم عرض الشاشة التفاعلية للمستخدم، ويقوم المستخدم بإدخال بريده وكلمة مروره ورمز التحقق بخطوتين عبر لوحة المفاتيح والماوس التفاعليين.
5. بمجرد نجاح المصادقة، يقوم Google تلقائياً بإعادة توجيه المتصفح إلى رابط Co-Creator المعتمد مع إضافة `&pli=1`.
6. يرصد مؤقت الحفظ التلقائي `saveSessionCookies()` التغيير ويخزن الكوكيز الجديدة على القرص فوراً.

---

## سير العمل 2: فتح وإدارة التبويب الأساسي لـ Co-Creator (Primary Tab Workflow)

### الهدف:
ضمان فتح الرابط المعتمد الصحيح لـ Co-Creator حصراً في تبويب مثبت لا يمكن إغلاقه أو اختطافه من قبل Duck.ai أو صفحات أخرى.

### الخطوات التنفيذية:
1. **استدعاء الدالة:** `proactiveBrowserManager.ensurePrimaryTabOpen()`.
2. **فحص الصفحات المفتوحة:**
   - استبعاد أي صفحة تابعة لـ Duck.ai (`duck.ai/chat`) عبر الدالة الصارمة `isDuckAiUrl()`.
   - استبعاد أي صفحات إعلانات أو إضافات غير مرغوب فيها.
3. **تخصيص المعرف الثابت:**
   - ربط صفحة Chromium المخصصة بالمعرف الدائم: `PRIMARY_CO_CREATOR_TAB_ID = "tab_primary_co_creator"`.
   - تعيين الخصائص `isPrimary: true` و `isPinned: true`.
4. **التحقق من الرابط المستهدف:**
   - إذا كانت الصفحة فارغة (`about:blank`) أو تم التوجيه إليها بالخطأ، يتم توجيهها فوراً إلى:
     `https://aistudio.google.com/apps/bundled/proactive_co_creator?showPreview=true&fullscreenApplet=true`
5. **حظر الإغلاق:**
   - أي محاولة لاستدعاء `closeTab("tab_primary_co_creator")` تقابل باعتراض فوري وإرجاع خطأ أمان حاسم:
     `"لا يمكن إغلاق أو حذف التبويب الأساسي لـ Co-Creator للحفاظ على استقرار النظام."`

---

## سير العمل 3: التبديل السريع المستقل بين التبويبات (Zero-Freezing Tab Switch)

### الهدف:
التبديل بين التبويبات بسرعة استجابة فائقة دون تجميد واجهة React أو تعليق خادم Express أو انقطاع بث الـ Screencast.

### الخطوات التنفيذية:
1. **الواجهة الأمامية (Optimistic Switching):**
   - عند نقر المستخدم على أي تبويب، يتم استدعاء `handleSwitchTab(tabId)`.
   - تقوم الواجهة بتحديث الحالة محلياً فوراً عبر `optimisticActiveTabId` في زمن أقل من `1ms`.
   - يتم زيادة العداد التسلسلي `switchSeqRef.current++` لتفادي تداخل نتائج الطلبات غير المتزامنة (Race Conditions).
2. **الخادم (Non-blocking Switch API):**
   - يستقبل الخادم طلب `POST /api/proactive/tabs/switch`.
   - يستخرج صفحة Chromium المقابلة لمعرف التبويب من جدول `tabPages`.
   - يرسل أمر `page.bringToFront()` بشكل غير متزامن.
   - يحدّث الصفحة النشطة لـ Screencast عبر `flowBrowserService.setActivePage(page)`.
   - يرجع استجابة سريعة فورية بحالة التبويب دون إجراء فحص كوكيز شبكي ثقيل (`fast: true`).
3. **عزل الأقفال (Per-Tab Mutex):**
   - عمليات التنقل الثقيلة (`page.goto`) تخضع لقفل خاص بالتبويب نفسه داخل خريطة `tabNavLocks: Map<string, Promise<any>>`.
   - تنقل التبويب (A) لا يمنع التبديل إلى التبويب (B) ولا يؤثر على استجابته إطلاقاً.

---

## سير العمل 4: حقن الأوامر والبرومبت آلياً (Prompt Dispatch & DOM Injection)

### الهدف:
إدخال نصوص التوجيه والوصف الفني للمانهوا والمشاهد مباشرة داخل حقل الإدخال في تطبيق Co-Creator وضغط زر الإنشاء آلياً.

### الخطوات التنفيذية:
1. يستقبل الخادم الطلب عبر `POST /api/proactive/prompt/dispatch`.
2. يتم فحص نص البرومبت وتنظيفه والتأكد من مطابقته للشروط.
3. يتم تنفيذ سكريبت حقن داخل صفحة Co-Creator باستخدام `page.evaluate()`:
   - البحث عن عناصر الإدخال عبر المحددات الموثقة: `textarea[placeholder*="Describe"]`, `div[contenteditable="true"]`.
   - تعيين القيمة باستخدام `nativeInputValueSetter` لضمان استجابة أطر عمل React و Angular الداخلية في صفحة Google.
   - إطلاق أحداث `input` و `change` لتحديث حالة نموذج Google البرمجي.
4. إذا كان خيار `submit: true` مفعلاً:
   - يبحث السكريبت عن أزرار الإنشاء: `button[aria-label*="Run"]`, `button[aria-label*="Generate"]`.
   - ينفذ `click()` على الزر في حال كان مفعلًا وغير معطل (`!button.disabled`).
5. يرجع الخادم النتيجة إلى واجهة المستخدم: `"✓ تم إدخال الطلب والضغط على زر الإنشاء مباشرة داخل Proactive Co-Creator!"`.

---

## سير العمل 5: بث الشاشة التفاعلي والتفاعل الحي (Screencast & Input Dispatch)

### الهدف:
نقل بث حي مباشر لشاشة متصفح Chromium التفاعلي بدقة عالية ومعدل 25-30 إطار/ثانية مع دعم كامل للنقر وحركة الماوس وإدخال النصوص العربية والإنجليزية.

### الخطوات التنفيذية:
1. **بدء البث عبر CDP:**
   - يستدعي الخادم `Page.startScreencast` مع بارامترات: `format: "jpeg"`, `quality: 60`, `everyNthFrame: 1`.
2. **نقل الإطارات عبر WebSocket:**
   - يرسل الخادم الإطارات الثنائية مشفرة كـ Base64 عبر قناة WebSocket `/api/flow-browser/ws`.
   - في حال تعذر WebSocket، يتوفر مسار احتياطي عبر الاستطلاع الدوري السريع HTTP Polling `/api/flow-browser/screenshot`.
3. **رسم الإطارات على Canvas:**
   - يستقبل مكون `InteractiveBrowserTab` الإطار ويرسمه على عنصر `<canvas>` بأبعاد متجاوبة.
4. **إرسال تفاعلات الماوس:**
   - يرصد الـ Canvas أحداث `mousedown`, `mouseup`, `mousemove`.
   - يقوم المكون بحساب الإحداثيات النسبية بدقة بناءً على نسبة أبعاد الشاشة الحقيقية (1280x800).
   - يتم إرسال الإحداثيات إلى الخادم الذي يستدعي `Input.dispatchMouseEvent` في Chromium.
5. **إرسال نصوص لوحة المفاتيح:**
   - يكتب المستخدم النص في حقل الإدخال المخصص أسفل الشاشة، وعند الضغط على زر الإرسال، يرسل الخادم كل محرف عبر `Input.dispatchKeyEvent` مع دعم كامل للغة العربية.

---

## سير العمل 6: الاستمرارية وحفظ الجلسة عبر عمليات إعادة التشغيل (Persistence & Crash Recovery)

### الهدف:
الحفاظ على بيانات تسجيل الدخول والكوكيز وتبويبات العمل عند إيقاف أو إعادة تشغيل الخادم، دون فقدان الجلسة الصالحة.

### الخطوات التنفيذية:
1. **التخزين على القرص الصلب:**
   - يحتفظ النظام ببيانات الجلسة داخل المسار الدائم `/app/applet/data/google_persistent_profile`.
   - قاعدة بيانات الكوكيز لـ Chromium محفوظة في `Default/Cookies` (SQLite DB).
2. **النسخ الاحتياطي اللحظي:**
   - يتم كتابة لقطة كوكيز رقمية في `saved_session_cookies.json` تحتوي على نطاقات وأسماء الكوكيز المشفرة.
   - يتم حفظ قائمة التبويبات المفتوحة في `persistent_tabs.json`.
3. **إعادة التشغيل الآمنة (Clean Stale Locks):**
   - عند إقلاع الخادم من جديد، تستدعي خدمة المتصفح دالة `cleanStaleLocks` التي تقوم **فقط** بحذف ملفات أقفال العمليات السابقة (`SingletonLock`, `SingletonSocket`).
   - لا يتم حذف أي كوكيز أو ملفات بيانات مستخدم إطلاقاً.
4. **استعادة الجلسة:**
   - يقلع متصفح Chromium مع تمرير وسيط `--user-data-dir=/app/applet/data/google_persistent_profile`.
   - يتم استدعاء `restoreSessionCookies()` لضمان مزامنة كوكيز الجلسة عبر CDP Network domain.
   - تستعاد التبويبات الموثوقة المحفوظة في `persistent_tabs.json` تلقائياً.
