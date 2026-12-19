# دليل النشر والتشغيل — منصة أكاديمية ابن مسعود للعلوم الشرعية (V4)

هذا الدليل يشرح بخطوات مختصرة كيفية نشر المنصة على **GitHub Pages**، وتنزيل تطبيق **Android APK** الجاهز للتثبيت، وإدارة قاعدة بيانات **Supabase**.

---

## 1) إعداد أسرار GitHub (Secrets) — مرة واحدة فقط
1. افتح مستودع المشروع على GitHub ثم اذهب إلى:
   **Settings → Secrets and variables → Actions → New repository secret**
2. أضف السرّين التاليين:
   - `VITE_SUPABASE_URL` ← `https://siloyaaqdoqneaerrhdi.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` ← مفتاح الـ `anon` الخاص بمشروع Supabase (الموجود في `.env.local`، لا ترفعه أبداً في الكود).
3. فعّل **GitHub Pages** من:
   **Settings → Pages → Source: GitHub Actions**.

---

## 2) النشر التلقائي وتنزيل تطبيق Android APK
بمجرد رفع التعديلات (`git push origin main`) تعمل 3 مهام تلقائية في تبويب **Actions**:
1. **`Deploy Academy PWA to GitHub Pages`**: يبني التطبيق وينشره تلقائياً على رابط GitHub Pages (قابل للتثبيت على أندرويد وآيفون كـ PWA ويعمل دون إنترنت).
2. **`Build Android APK (Capacitor)`**: يبني ملف APK تلقائياً مع ترقيم متزايد (`versionCode` و`versionName`) وفحص إضافات Capacitor، ويرفعه كـ Artifact (باسم `ibn-masoud-academy-release-apk` عند إعداد التوقيع، أو `ibn-masoud-academy-android-apk` احتياطياً) وعلى رابط التحميل المباشر في GitHub Releases.
3. **`Supabase Free-Tier Keepalive`**: يرسل إشارة خفيفة مرتين أسبوعياً لضمان عدم توقف مشروع Supabase المجاني.

---

## 2.5) إعداد التوقيع الرسمي للـ Release APK (Keystore — خطوة واحدة لحفظ التحديثات السلسة)
عند تفعيل التوقيع الرسمي، تُبنى النسخة كـ **Signed Release APK** مما يسمح للطلاب بتحديث التطبيق مستقبلاً فوق النسخة القديمة بدون حذفها وبدون فقدان بياناتهم المحلية:

1. **إنشاء ملف المفتاح محلياً (مرة واحدة فقط — احتفظ بنسخة احتياطية آمنة منه ولا ترفعه أبداً على GitHub):**
   ```bash
   keytool -genkeypair -v -storetype PKCS12 -keystore ibn-masoud-release.jks -alias ibnmasoud -keyalg RSA -keysize 2048 -validity 10000
   ```
2. **تحويل ملف المفتاح إلى نص Base64 (على PowerShell في ويندوز):**
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("ibn-masoud-release.jks")) | Set-Clipboard
   ```
3. **أضف الـ 4 أسرار التالية في GitHub (`Settings → Secrets and variables → Actions → New repository secret`):**
   - `ANDROID_KEYSTORE_BASE64` ← النص المنسوخ من الخطوة السابقة.
   - `ANDROID_KEYSTORE_PASSWORD` ← كلمة مرور الـ Keystore التي اخترتها.
   - `ANDROID_KEY_ALIAS` ← الاسم المختصر للمفتاح (مثل `ibnmasoud`).
   - `ANDROID_KEY_PASSWORD` ← كلمة مرور المفتاح (عادةً نفس كلمة مرور الـ Keystore).
4. في أول تشغيل تالٍ لـ **`Build Android APK (Capacitor)`** سيكتشف GitHub Actions الأسرار الأربعة تلقائياً ويُصدر `ibn-masoud-academy-release-apk` موقّعاً وجاهزاً للإطلاق!
> ملفات `*.jks` و`*.keystore` و`keystore.properties` مضافة تلقائياً إلى `.gitignore` لمنع رفعها بالخطأ.

---

## 3) إعادة استيراد ملف الإكسل الموحّد (عند تحديث المنهج مستقبلاً)
ملف البيانات الموحد محفوظ محلياً داخل `private-data/workbook_unified.xlsx` (مُضاف إلى `.gitignore` فلا يُرفع على GitHub).
لتحديث البيانات في Supabase بأمان (Idempotent Upsert — بدون تكرار):
```bash
npm run seed:supabase
```
> ملاحظة: يمكن وضع `SUPABASE_SERVICE_ROLE_KEY` في `.env.local` للاستيراد المباشر، أو استخدام حساب مدير النظام `OWNER`.

---

## 4) حسابات التجربة الأولية (يُوصى بتغيير الأرقام السرية قبل الإطلاق الفعلي)

| الدور | رقم الجلوس / الكود | الرقم السري | النطاق |
|---|---|---|---|
| **مدير النظام** | `OWNER` | `123456` | تحكم كامل في الفرق الـ 4 والمواد الـ 26 والترحيل وسجل النشاطات |
| **مشرف عام** | `SUPG` | `555555` | متابعة الفرق الـ 4 والمواد الـ 26 وقبول التسجيلات والإعلانات |
| **مشرف فرقة** | `SUPC` | `666666` | الفرقة التمهيدية كاملة |
| **معلم (الفقه والقضايا)** | `T01` | `111111` | د. محمد القاضي — التمهيدية |
| **معلم (التلاوة)** | `T04` | `444444` | الشيخ عبيد عبدالمنعم — حلقة التلاوة |
| **طالب تجريبي (تمهيدي)** | `6611` | `4829` | عبدالله أحمد محمود (تجريبي) |
| **طالب تجريبي (سنة أولى)** | `6621` | `7341` | يوسف محمد علي (تجريبي) |

---

## 5) التشغيل المحلي للتطوير
```bash
npm install
npm run dev
```
يفتح التطبيق على `http://localhost:5173`.
