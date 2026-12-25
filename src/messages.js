'use strict';
/**
 * ترجمة رسائل الأخطاء اللي السيرفر بيرجعها.
 * الرسالة الأصلية بالعربي، والعميل بيطلب اللغة بالهيدر X-Lang (ar | en | ur) أو Accept-Language.
 */
const LANGS = ['ar', 'en', 'ur'];

const MESSAGES = {
  'مشاركة الموقع انتهت': { en: 'Location sharing has ended', ur: 'مقام شیئرنگ ختم ہو گئی ہے' },
  'بيانات الموقع غير صالحة': { en: 'Invalid location data', ur: 'مقام کا ڈیٹا درست نہیں' },
  'رقم المكتب غلط': { en: 'Enter a valid office phone number', ur: 'دفتر کا درست فون نمبر درج کریں' },
  'اكتب اسم المخزن': { en: 'Enter a warehouse name', ur: 'گودام کا نام درج کریں' },
  'اسم المخزن مستخدم': { en: 'This warehouse name already exists', ur: 'یہ نام پہلے سے استعمال ہو رہا ہے' },
  'اكتب اسم مستلم العهدة': { en: 'Enter the name of the person receiving the cash', ur: 'رقم وصول کرنے والے کا نام درج کریں' },
  'راجع الرصيد قبل تسجيل استلام العهدة': { en: 'Check the balance before recording the handover', ur: 'نقد رقم جمع کرنے سے پہلے بیلنس دیکھیں' },
  'اختار تاريخ من النهارده أو بعده': { en: 'Choose today or a later date', ur: 'آج کی یا بعد کی تاریخ منتخب کریں' },
  'لا يمكن تأكيد الطلب. مبلغ التحصيل لا يطابق المطلوب. يرجى الاتصال بالمكتب.': {
    en: 'Order blocked. The collected amount does not match the amount due. Contact the office.',
    ur: 'آرڈر کی تصدیق روک دی گئی ہے۔ درج کردہ رقم واجب الادا رقم سے مختلف ہے۔ دفتر سے رابطہ کریں۔',
  },
  'رقم العملية غلط': { en: 'Invalid action identifier', ur: 'غلط کارروائی نمبر' },
  'الطلب اتحدث بالفعل، حدّث القائمة': { en: 'This stop has changed. Refresh the route and review it.', ur: 'آرڈر بدل گیا ہے۔ فہرست تازہ کریں۔' },
  'لازم تكمّل الاستلام المرتبط الأول': { en: 'Complete the linked pickup first', ur: 'پہلے متعلقہ پک اپ مکمل کریں' },
  'اطلب من الإدارة مراجعة الطلب قبل إرجاعه': { en: 'Ask Operations to review this stop before reopening it', ur: 'دوبارہ کھولنے سے پہلے آپریشنز سے رابطہ کریں' },
  'الطلب مرتبط باستلام أو فيه سجل تحصيل ولا يمكن حذفه': { en: 'This stop cannot be deleted because it has linked stops or cash history', ur: 'منسلک آرڈر یا وصولی کی وجہ سے حذف نہیں ہو سکتا' },
  'اكتب رقم الطلب للتأكيد': { en: 'Type the stop number to confirm', ur: 'تصدیق کے لیے آرڈر نمبر لکھیں' },
  'حدّد نقطة البداية ونقطة النهاية للمسار': { en: 'Set the route start and destination in Operations first', ur: 'پہلے آپریشنز میں راستے کا آغاز اور منزل مقرر کریں' },
  'driver_id مطلوب': { en: 'driver_id is required', ur: 'driver_id ضروری ہے' },
  'order مطلوب': { en: 'order is required', ur: 'order ضروری ہے' },
  'أقصى عدد 500 طلب في المرة': { en: 'Maximum 500 stops per request', ur: 'ایک بار میں زیادہ سے زیادہ 500 آرڈر' },
  'ابعت { "stops": [...] }': { en: 'Send { "stops": [...] }', ur: '{ "stops": [...] } بھیجیں' },
  'اختار السبب': { en: 'Choose a reason', ur: 'وجہ منتخب کریں' },
  'اسم العميل مطلوب': { en: 'Customer name is required', ur: 'گاہک کا نام ضروری ہے' },
  'الاسم والرقم مطلوبين': { en: 'Name and phone are required', ur: 'نام اور نمبر ضروری ہیں' },
  'التاريخ لازم يكون YYYY-MM-DD': { en: 'Date must be YYYY-MM-DD', ur: 'تاریخ YYYY-MM-DD ہونی چاہیے' },
  'الحالة غلط': { en: 'Invalid status', ur: 'غلط حالت' },
  'محاولات غلط كتير. استنى ربع ساعة أو كلّم المكتب': { en: 'Too many wrong tries. Wait 15 minutes or call the office', ur: 'بہت زیادہ غلط کوششیں۔ 15 منٹ انتظار کریں یا دفتر کو کال کریں' },
  'الطلب مينفعش يتربط بنفسه': { en: 'An order cannot be linked to itself', ur: 'آرڈر کو خود سے نہیں جوڑا جا سکتا' },
  'الاستلام المرتبط تاريخه بعد الطلب ده، فالسواق مش هيقدر يكمّله': { en: 'The linked pickup is dated after this order, so the driver could never finish it', ur: 'جڑا ہوا پک اپ اس آرڈر کے بعد کی تاریخ کا ہے، ڈرائیور اسے مکمل نہیں کر سکے گا' },
  'الربط ده بيعمل حلقة بين الطلبات': { en: 'This link would make orders wait on each other in a loop', ur: 'یہ ربط آرڈرز کو ایک دوسرے کے انتظار میں پھنسا دے گا' },
  'رجّع الطلب لـ"مستني" الأول قبل ما تغيّر مبلغ التحصيل': { en: 'Set the order back to Waiting before changing the cash amount', ur: 'رقم بدلنے سے پہلے آرڈر کو واپس انتظار میں کریں' },
  'الطلب ده مش لليوم': { en: 'This order is not for today', ur: 'یہ آرڈر آج کا نہیں ہے' },
  'السواق عليه طلبات لسه أو فلوس اتحصّلت. وقّفه بدل ما تمسحه، أو انقل طلباته الأول': { en: 'This driver still has orders or collected cash. Deactivate them instead, or move their orders first', ur: 'اس ڈرائیور کے پاس ابھی آرڈر یا وصول شدہ رقم ہے۔ حذف کرنے کے بجائے غیر فعال کریں، یا پہلے آرڈر منتقل کریں' },
  'رقم الفاتورة ده متسجل على طلب تسليم تاني': { en: 'This invoice number is already on another delivery', ur: 'یہ انوائس نمبر پہلے ہی کسی اور ڈلیوری پر درج ہے' },
  'الرقم أو الكود غلط': { en: 'Wrong phone number or PIN', ur: 'نمبر یا پن کوڈ غلط ہے' },
  'السواق مش موجود': { en: 'Driver not found', ur: 'ڈرائیور نہیں ملا' },
  'الطلب المرتبط (depends_on) مش موجود': { en: 'Linked stop (depends_on) not found', ur: 'منسلک آرڈر (depends_on) نہیں ملا' },
  'الطلب مش موجود': { en: 'Stop not found', ur: 'آرڈر نہیں ملا' },
  'الكود (PIN) لازم 4 أرقام على الأقل': { en: 'PIN must be at least 4 digits', ur: 'پن کوڈ کم از کم 4 ہندسوں کا ہو' },
  'اكتب المبلغ اللي استلمته': { en: 'Enter the amount collected', ur: 'وصول کی گئی رقم درج کریں' },
  'المبلغ غلط': { en: 'Invalid amount', ur: 'غلط رقم' },
  'النوع لازم يكون delivery (تسليم) أو pickup (استلام)': { en: 'type must be delivery or pickup', ur: 'قسم delivery یا pickup ہونی چاہیے' },
  'سجّل دخول تاني': { en: 'Please log in again', ur: 'دوبارہ لاگ ان کریں' },
  'عدد القطع غلط': { en: 'Invalid number of pieces', ur: 'پیس کی غلط تعداد' },
  'فيه سواق بنفس الرقم': { en: 'A driver with this phone already exists', ur: 'اس نمبر کا ڈرائیور پہلے سے موجود ہے' },
  'لازم لينك جوجل ماب أو lat/lng': { en: 'A Google Maps link or lat/lng is required', ur: 'گوگل میپ لنک یا lat/lng ضروری ہے' },
  'لينك الخريطة فاضي': { en: 'Map link is empty', ur: 'نقشے کا لنک خالی ہے' },
  'مبلغ التحصيل غلط': { en: 'Invalid cash amount', ur: 'وصولی کی غلط رقم' },
  'مسموح بالصور بس': { en: 'Only images are allowed', ur: 'صرف تصاویر کی اجازت ہے' },
  'مش قادر أفتح اللينك، اتأكد إنه شغال أو اكتب الإحداثيات': {
    en: 'Could not open the link. Check it works or enter coordinates',
    ur: 'لنک نہیں کھل سکا۔ لنک چیک کریں یا کوآرڈینیٹس لکھیں',
  },
  'مش لاقي الإحداثيات في اللينك. افتح المكان في جوجل ماب واعمل مشاركة (Share) وابعت اللينك، أو اكتب الإحداثيات': {
    en: 'No coordinates found in the link. Open the place in Google Maps, tap Share and send that link, or enter coordinates',
    ur: 'لنک میں مقام نہیں ملا۔ گوگل میپ میں جگہ کھولیں، Share دبائیں اور وہ لنک بھیجیں، یا کوآرڈینیٹس لکھیں',
  },
  'مش موجود': { en: 'Not found', ur: 'نہیں ملا' },
  'مفتاح API غلط': { en: 'Invalid API key', ur: 'غلط API کلید' },
  'مفيش سواق بالرقم ده': { en: 'No driver with this phone', ur: 'اس نمبر کا کوئی ڈرائیور نہیں' },
  'حصل خطأ في السيرفر': { en: 'Server error', ur: 'سرور میں خرابی' },
  'JSON غلط': { en: 'Invalid JSON', ur: 'غلط JSON' },
};

/** header(name) بترجع قيمة الهيدر (من Hono: c.req.header). */
function requestLang(header) {
  const h = String(header('x-lang') || header('accept-language') || '').toLowerCase().slice(0, 2);
  return LANGS.includes(h) ? h : 'ar';
}

function translate(message, lang) {
  if (lang === 'ar') return message;
  if (MESSAGES[message]?.[lang]) return MESSAGES[message][lang];
  const upload = message.match(/^مشكلة في رفع الصور: (.*)$/);
  if (upload) return `${lang === 'ur' ? 'تصویر اپلوڈ میں مسئلہ' : 'Image upload problem'}: ${upload[1]}`;
  return message;
}

module.exports = { LANGS, translate, requestLang };
