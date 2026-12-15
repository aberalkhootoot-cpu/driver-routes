'use strict';
/* الترجمة: English · العربية · اردو */

const LANG_INFO = {
  en: { name: 'English', dir: 'ltr', locale: 'en-GB' },
  ar: { name: 'العربية', dir: 'rtl', locale: 'ar-EG-u-nu-latn' },
  ur: { name: 'اردو', dir: 'rtl', locale: 'ur-PK-u-nu-latn' },
};

const I18N = {
  en: {
    import_excel: "Import Excel",
    excel_drop: "Drop an .xlsx file here",
    excel_pick: "Choose file",
    excel_sheet: "Worksheet",
    excel_template: "Download Excel template",
    excel_clear: "Remove file",
    excel_import_orders: "Import orders",
    excel_reading: "Reading the file…",
    excel_ready: "{sheet} · {n} order rows",
    excel_file_type: "Choose a .xlsx file up to 4 MB.",
    excel_read_error: "Could not read this Excel file. Save it as .xlsx and try again.",
    excel_read_timeout: "Reading this file took too long. Try a smaller workbook.",
    excel_empty_sheet: "There are no order rows in this worksheet.",
    excel_too_many_rows: "Import up to 500 rows at a time. Split this sheet into smaller parts.",
    excel_bad_headers: "Use one column for the customer name and one for the map link. Check for duplicate headers.",
    excel_invalid_type: "Use Delivery or Pickup as the order type.",
    excel_missing_row_fields: "Enter the customer name and map link.",
    excel_invalid_pieces: "Pieces must be a whole number of zero or more.",
    excel_progress: "Importing {done} of {total} processed",
    excel_interrupted: "Import stopped near row {row}. Retry the same file to continue. {message}",
    tab_cash: "Cash",
    dispatch_settings: "Settings",
    stop_search: "Search order, name or phone",
    followup: "Needs follow-up",
    cash_alerts: "Cash alerts",
    cash_alert_count: "Cash alerts ({n})",
    cash_no_alerts: "No open cash alerts",
    cash_shift: "Driver cash reconciliation",
    cash_shift_collected: "Net collected on this date",
    cash_handed: "Handed over on this date",
    cash_balance: "Balance through this date",
    received_by: "Received by",
    received_at: "Received at",
    handover_amount: "Handover amount",
    record_handover: "Record cash handover",
    export_excel: "Download CSV for Excel",
    office_phone: "Office phone",
    warehouses: "Saved warehouses",
    warehouse_name: "Warehouse name",
    choose_warehouse: "Choose a saved warehouse",
    no_warehouses: "No saved warehouses",
    remove_warehouse: "Remove warehouse",
    remove_warehouse_q: "Remove this saved warehouse?",
    order_up: "Move this stop earlier",
    order_down: "Move this stop later",
    no_matching_stops: "No stops match these filters",
    reschedule: "Reschedule",
    order_number: "Order",
    cash_difference: "Difference",
    reviewed: "Mark reviewed",
    report_to_office: "Notify office",
    office_reported: "Office notified",
    office_report_failed: "Could not send the alert. Try again when connected.",
    offline_route: "Offline • Saved route for today.",
    offline_no_route: "Connect to download today’s stops.",
    cash_due: 'Amount due: {amount}',
    cash_short: 'Short by {amount}',
    cash_over: 'Over by {amount}',
    cash_delivery_blocked: 'Delivery blocked',
    cash_pickup_blocked: 'Pickup blocked',
    cash_expected_label: 'Amount due',
    cash_entered_label: 'Amount entered',
    cash_contact_office: 'Contact the office',
    imp_skipped: 'Skipped {n} existing stops',
    overdue: 'Overdue',
    history: 'Status and cash history',
    history_empty: 'No recorded changes',
    cash_reset_q: 'Recorded cash is {amount}. Reopen the stop and keep the previous amount in its history?',
    offline_queued: 'Saved on this device. {n} waiting to sync.',
    sync_attention: 'Review unsent update',
    retry_sync: 'Retry',
    discard_sync: 'Discard',
    discard_sync_q: 'Discard this unsent update?',
    sync_done: 'Driver updates synced',
    sync_storage_error: 'Could not save on this device. Try again when connected.',
    // ---- driver ----
    app_name: 'My Orders', app_tag: 'All your stops in one place',
    phone: 'Mobile number', pin: 'PIN code', start: 'Start',
    hello_m: 'Good morning, {name}', hello_e: 'Good evening, {name}',
    delivery: 'Delivery', pickup: 'Pickup',
    delivery_hint: 'Give to customer', pickup_hint: 'Take from customer',
    collect: 'Collect', with_order: 'Cash with order', no_cash: 'No cash', paid: 'Paid',
    pieces: 'Pieces', call: 'Call', whatsapp: 'WhatsApp', navigate: 'Go',
    slide_delivery: 'Slide to deliver', slide_pickup: 'Slide to pick up', slide_hint: 'Slide →',
    problem: 'Problem', done: 'Done', failed: 'Problem', undo: 'Undo', collected: 'Collected {amount}',
    stop_x_of_y: 'Stop {x} of {y}', how_much: 'How much did you collect?',
    photo: 'Add photo', photo_ready: 'Photo added', confirm: 'Confirm', back: 'Back',
    what_happened: 'What happened?',
    r_no_answer: 'No answer', r_wrong_address: 'Wrong address', r_refused: 'Refused',
    r_postponed: 'Postponed', r_closed: 'Closed', r_other: 'Other', type_reason: 'Write the reason',
    all_done: 'All done!', cash_with_you: 'Cash with you', review: 'Review stops',
    no_orders: 'No stops today', no_orders_sub: 'Tap refresh to check again',
    reorder: 'Reorder from my location', reorder_q: 'Reorder the remaining stops from where you are now?',
    reordered: 'Route updated', gps_wait: 'Turn on GPS and wait a moment', updated: 'Updated',
    logout_q: 'Log out?', logout: 'Log out', saved: 'Saved', language: 'Language',
    cheer: ['Great job! 💪', 'Well done! 👏', 'Awesome! 🔥', 'Keep going! 🚀'],
    noted: 'Saved. Next stop 👍', total: 'Stops', back_to_list: 'Back',
    // ---- admin ----
    ops: 'Operations', enter_key: 'Enter access key', login: 'Log in',
    tab_stops: 'Stops', tab_drivers: 'Drivers',
    route_origin: 'Starting point', route_approximate: 'Approximate route',
    route_start: 'Starting point (Maps link or coordinates)', route_end: 'Destination (Maps link or coordinates)', round_trip: 'Return to the starting point', destination: 'Final destination', leg: 'Route part {n}',
    google_maps: 'Google Maps preview',
    new_stop: 'New stop', paste_excel: 'Paste from Excel', optimize: 'Best route', open_gmaps: 'Open in Google Maps',
    unassigned: 'Unassigned stops', all_stops: 'All stops',
    th_type: 'Type', th_customer: 'Customer', th_cash: 'Cash', th_pieces: 'Pcs', th_status: 'Status', th_driver: 'Driver',
    st_pending: 'Waiting', st_done: 'Done', st_failed: 'Problem',
    s_stops: 'stops', s_finished: '{p}% finished', s_deliveries: 'Deliveries', s_pickups: 'Pickups', s_done: 'Done',
    s_failed: 'Problems', s_pieces: 'Pieces', s_cash: 'collected of expected',
    empty_day: 'No stops on this day', empty_day_sub: 'Click "New stop" or "Paste from Excel"',
    f_new: 'New stop', f_edit: 'Edit: {name}', f_link: 'Google Maps link (or coordinates)', f_check: 'Check',
    f_searching: 'Searching…', f_found: 'Found: {c}', f_view: 'View',
    f_name: 'Customer name *', f_phone: 'Customer phone', f_cod: 'Cash to collect (0 = none)', f_pieces: 'Pieces',
    f_address: 'Address (optional)', f_notes: 'Notes for the driver', f_notes_ph: 'e.g. 3rd floor, door on the left',
    f_driver: 'Driver', f_date: 'Date', f_ref: 'Your order number (optional)', f_dep: 'Linked to pickup (optional)',
    f_photos: 'Photos', no_driver: '— No driver —', cancel: 'Cancel', save: 'Save', close: 'Close', upload: 'Upload',
    imp_title: 'Paste stops from Excel / Google Sheets',
    imp_help: 'Copy rows with these columns in this order (header row optional):',
    imp_cols: 'Type (delivery/pickup) · Name · Phone · Map link · Cash · Pieces · Notes · Order no.',
    imp_note: 'Stops go to the driver and date selected above.',
    imp_uploading: 'Uploading {n}…', imp_ok: 'Uploaded {n}', imp_row: 'Row {n}: {e}',
    d_name: 'Name', d_phone: 'Mobile', d_pin: 'PIN', d_lang: 'App language', d_add: 'Add driver', d_status: 'Status',
    d_active: 'Active', d_inactive: 'Stopped', d_change_pin: 'Change PIN', d_stop: 'Stop', d_start: 'Activate',
    d_delete: 'Delete', d_none: 'No drivers yet. Add the first one above.', d_new_pin: 'New PIN (4+ digits)',
    d_del_q: 'Delete driver? Their stops stay, without a driver.', d_added: 'Driver added', d_changed: 'Changed',
    d_help: 'The driver opens {url} on their phone and logs in with mobile number and PIN. In Chrome: ⋮ → "Add to Home screen".',
    del_stop_q: 'Delete this stop?', moved: 'Moved', opt_osrm: 'Optimized by real roads (~{m} min)',
    opt_straight: 'Optimized (~{km} km straight line)', no_pending: 'No waiting stops', reset: 'Back to waiting',
    edit: 'Edit', delete: 'Delete', proof: 'Proof photo', refresh: 'Refresh',
  },

  ar: {
    import_excel: "استيراد Excel",
    excel_drop: "اسحب ملف ‎.xlsx هنا",
    excel_pick: "اختيار الملف",
    excel_sheet: "ورقة العمل",
    excel_template: "تحميل نموذج Excel",
    excel_clear: "إزالة الملف",
    excel_import_orders: "استيراد الطلبات",
    excel_reading: "جاري قراءة الملف…",
    excel_ready: "{sheet} · {n} صف طلبات",
    excel_file_type: "اختار ملف ‎.xlsx حجمه لحد ٤ ميجابايت.",
    excel_read_error: "الملف ما اتقراش. احفظه بصيغة ‎.xlsx وجرّب تاني.",
    excel_read_timeout: "قراءة الملف طولت. جرّب ملف أصغر.",
    excel_empty_sheet: "مفيش صفوف طلبات في ورقة العمل دي.",
    excel_too_many_rows: "تقدر تستورد لحد ٥٠٠ صف في المرة. قسّم الشيت على دفعات.",
    excel_bad_headers: "راجع العناوين. لازم يكون فيه عمود لاسم العميل وعمود لرابط اللوكيشن، من غير عناوين مكررة.",
    excel_invalid_type: "اكتب تسليم أو استلام في النوع.",
    excel_missing_row_fields: "اكتب اسم العميل ورابط اللوكيشن.",
    excel_invalid_pieces: "عدد القطع لازم يكون رقم صحيح من صفر أو أكتر.",
    excel_progress: "جاري الاستيراد · اتراجع {done} من {total}",
    excel_interrupted: "الاستيراد وقف عند الصف {row}. جرّب نفس الملف تاني عشان تكمّل. {message}",
    tab_cash: "التحصيل",
    dispatch_settings: "الإعدادات",
    stop_search: "بحث برقم الطلب أو الاسم أو الموبايل",
    followup: "تحتاج متابعة",
    cash_alerts: "بلاغات فرق التحصيل",
    cash_alert_count: "بلاغات التحصيل ({n})",
    cash_no_alerts: "مفيش بلاغات تحصيل مفتوحة",
    cash_shift: "تسوية عهدة السواقين",
    cash_shift_collected: "صافي التحصيل في اليوم ده",
    cash_handed: "المسلّم للمكتب في اليوم ده",
    cash_balance: "الرصيد حتى نهاية اليوم",
    received_by: "اسم مستلم العهدة",
    received_at: "وقت استلام العهدة",
    handover_amount: "المبلغ المسلّم للمكتب",
    record_handover: "سجّل استلام العهدة",
    export_excel: "تنزيل تقرير Excel",
    office_phone: "رقم المكتب",
    warehouses: "المخازن المحفوظة",
    warehouse_name: "اسم المخزن",
    choose_warehouse: "اختار مخزن محفوظ",
    no_warehouses: "مفيش مخازن محفوظة",
    remove_warehouse: "حذف المخزن",
    remove_warehouse_q: "تحذف المخزن من الأماكن المحفوظة؟",
    order_up: "قدّم التوقف",
    order_down: "أخّر التوقف",
    no_matching_stops: "مفيش طلبات مطابقة للبحث والفلاتر",
    reschedule: "إعادة الجدولة",
    order_number: "الطلب",
    cash_difference: "الفرق",
    reviewed: "تمت المراجعة",
    report_to_office: "إبلاغ المكتب",
    office_reported: "البلاغ وصل للمكتب",
    office_report_failed: "البلاغ ما اتبعتش. جرّب تاني لما النت يرجع.",
    offline_route: "بدون إنترنت · مشوار اليوم المحفوظ.",
    offline_no_route: "اتصل بالإنترنت عشان تحمّل مشوار اليوم.",
    cash_due: 'المطلوب تحصيله {amount}',
    cash_short: 'عجز التحصيل {amount}',
    cash_over: 'زيادة في التحصيل {amount}',
    cash_delivery_blocked: 'التسليم متوقف',
    cash_pickup_blocked: 'الاستلام متوقف',
    cash_expected_label: 'المبلغ المطلوب',
    cash_entered_label: 'المبلغ المدخل',
    cash_contact_office: 'اتصال بالمكتب',
    imp_skipped: 'تم تخطي {n} طلب موجود',
    overdue: 'متأخر',
    history: 'سجل الحالة والتحصيل',
    history_empty: 'مفيش تغييرات مسجّلة',
    cash_reset_q: 'التحصيل المسجّل {amount}. ترجع الطلب للمعلّق مع حفظ المبلغ السابق في السجل؟',
    offline_queued: 'اتحفظ على الموبايل. {n} في انتظار الإرسال.',
    sync_attention: 'راجع التحديث اللي ما اتبعتش',
    retry_sync: 'إعادة المحاولة',
    discard_sync: 'حذف التحديث',
    discard_sync_q: 'تحذف التحديث اللي ما اتبعتش؟',
    sync_done: 'تم إرسال تحديثات السواق',
    sync_storage_error: 'تعذّر الحفظ على الموبايل. جرّب تاني لما النت يرجع.',
    app_name: 'طلباتي', app_tag: 'كل طلباتك في مكان واحد',
    phone: 'رقم الموبايل', pin: 'الكود السري', start: 'ابدأ',
    hello_m: 'صباح الخير يا {name}', hello_e: 'مساء الخير يا {name}',
    delivery: 'تسليم', pickup: 'استلام',
    delivery_hint: 'سلّم للعميل', pickup_hint: 'استلم من العميل',
    collect: 'حصّل', with_order: 'فلوس مع الطلب', no_cash: 'مفيش فلوس', paid: 'مدفوع',
    pieces: 'قطع', call: 'اتصال', whatsapp: 'واتساب', navigate: 'روح',
    slide_delivery: 'اسحب للتسليم', slide_pickup: 'اسحب للاستلام', slide_hint: '← اسحب',
    problem: 'مشكلة', done: 'تم', failed: 'مشكلة', undo: 'رجوع', collected: 'استلمت {amount}',
    stop_x_of_y: 'طلب {x} من {y}', how_much: 'استلمت كام؟',
    photo: 'صوّر', photo_ready: 'الصورة جاهزة', confirm: 'تأكيد', back: 'رجوع',
    what_happened: 'إيه اللي حصل؟',
    r_no_answer: 'مش بيرد', r_wrong_address: 'العنوان غلط', r_refused: 'رفض',
    r_postponed: 'أجّل', r_closed: 'مقفول', r_other: 'سبب تاني', type_reason: 'اكتب السبب',
    all_done: 'خلصت كله!', cash_with_you: 'الفلوس اللي معاك', review: 'راجع الطلبات',
    no_orders: 'مفيش طلبات النهارده', no_orders_sub: 'اضغط تحديث عشان تشوف تاني',
    reorder: 'رتّب من مكاني', reorder_q: 'أرتّب الطلبات الباقية من مكانك دلوقتي؟',
    reordered: 'اترتبت', gps_wait: 'شغّل الـ GPS واستنى ثانية', updated: 'اتحدثت',
    logout_q: 'تسجيل خروج؟', logout: 'خروج', saved: 'اتسجل', language: 'اللغة',
    cheer: ['عاش يا بطل! 💪', 'تمام كده! 👏', 'جامد! 🔥', 'كمّل كده! 🚀'],
    noted: 'اتسجل. اللي بعده 👍', total: 'الطلبات', back_to_list: 'رجوع',
    ops: 'لوحة الأوبريشن', enter_key: 'ادخل مفتاح الدخول', login: 'دخول',
    tab_stops: 'الطلبات', tab_drivers: 'السواقين',
    route_origin: 'نقطة البداية', route_approximate: 'مسار تقريبي',
    route_start: 'نقطة البداية (لينك خرائط أو إحداثيات)', route_end: 'نقطة النهاية (لينك خرائط أو إحداثيات)', round_trip: 'الرجوع لنقطة البداية', destination: 'الوجهة النهائية', leg: 'جزء المسار {n}',
    google_maps: 'معاينة Google Maps',
    new_stop: 'طلب جديد', paste_excel: 'لصق من Excel', optimize: 'أحسن مسار', open_gmaps: 'افتح في جوجل ماب',
    unassigned: 'طلبات من غير سواق', all_stops: 'كل الطلبات',
    th_type: 'النوع', th_customer: 'العميل', th_cash: 'تحصيل', th_pieces: 'قطع', th_status: 'الحالة', th_driver: 'السواق',
    st_pending: 'مستني', st_done: 'تم', st_failed: 'مشكلة',
    s_stops: 'طلب', s_finished: 'خلص {p}%', s_deliveries: 'تسليم', s_pickups: 'استلام', s_done: 'تم',
    s_failed: 'مشكلة', s_pieces: 'قطعة', s_cash: 'اتحصّل من المطلوب',
    empty_day: 'مفيش طلبات في اليوم ده', empty_day_sub: 'اضغط "طلب جديد" أو "لصق من Excel"',
    f_new: 'طلب جديد', f_edit: 'تعديل: {name}', f_link: 'لينك جوجل ماب (أو الإحداثيات)', f_check: 'تحقق',
    f_searching: 'بدوّر…', f_found: 'لقيت المكان: {c}', f_view: 'شوفه',
    f_name: 'اسم العميل *', f_phone: 'رقم العميل', f_cod: 'مبلغ التحصيل (0 = مفيش)', f_pieces: 'عدد القطع',
    f_address: 'العنوان (اختياري)', f_notes: 'ملاحظات للسواق', f_notes_ph: 'مثال: الدور التالت، الباب اللي على الشمال',
    f_driver: 'السواق', f_date: 'التاريخ', f_ref: 'رقم الطلب عندكم (اختياري)', f_dep: 'مرتبط باستلام (اختياري)',
    f_photos: 'صور', no_driver: '— بدون سواق —', cancel: 'إلغاء', save: 'حفظ', close: 'قفل', upload: 'رفع',
    imp_title: 'لصق طلبات من Excel / Google Sheets',
    imp_help: 'انسخ الصفوف بالأعمدة دي بالترتيب (صف العناوين اختياري):',
    imp_cols: 'النوع (تسليم/استلام) · الاسم · الرقم · لينك الخريطة · التحصيل · القطع · ملاحظات · رقم الطلب',
    imp_note: 'الطلبات هتتحط للسواق والتاريخ المختارين فوق.',
    imp_uploading: 'برفع {n}…', imp_ok: 'اترفع {n}', imp_row: 'صف {n}: {e}',
    d_name: 'الاسم', d_phone: 'الموبايل', d_pin: 'الكود', d_lang: 'لغة التطبيق', d_add: 'إضافة سواق', d_status: 'الحالة',
    d_active: 'شغال', d_inactive: 'موقوف', d_change_pin: 'تغيير الكود', d_stop: 'إيقاف', d_start: 'تشغيل',
    d_delete: 'حذف', d_none: 'لسه مفيش سواقين. ضيف أول سواق فوق.', d_new_pin: 'الكود الجديد (4 أرقام أو أكتر)',
    d_del_q: 'حذف السواق؟ طلباته هتفضل موجودة من غير سواق.', d_added: 'السواق اتضاف', d_changed: 'اتغير',
    d_help: 'السواق يفتح {url} على موبايله ويدخل برقمه والكود. من كروم: ⋮ ← "إضافة إلى الشاشة الرئيسية".',
    del_stop_q: 'حذف الطلب؟', moved: 'اتنقل', opt_osrm: 'اترتب بالطرق الحقيقية (~{m} دقيقة)',
    opt_straight: 'اترتب (~{km} كم خط مستقيم)', no_pending: 'مفيش طلبات مستنية', reset: 'رجّعه مستني',
    edit: 'تعديل', delete: 'حذف', proof: 'صورة الإثبات', refresh: 'تحديث',
  },

  ur: {
    import_excel: "ایکسل درآمد کریں",
    excel_drop: ".xlsx فائل یہاں چھوڑیں",
    excel_pick: "فائل منتخب کریں",
    excel_sheet: "ورک شیٹ",
    excel_template: "ایکسل نمونہ ڈاؤن لوڈ کریں",
    excel_clear: "فائل ہٹائیں",
    excel_import_orders: "آرڈر درآمد کریں",
    excel_reading: "فائل پڑھی جا رہی ہے…",
    excel_ready: "{sheet} · آرڈرز کی {n} قطاریں",
    excel_file_type: "4 ایم بی تک کی .xlsx فائل منتخب کریں۔",
    excel_read_error: "ایکسل فائل نہیں پڑھی جا سکی۔ .xlsx کے طور پر محفوظ کرکے دوبارہ کوشش کریں۔",
    excel_read_timeout: "فائل پڑھنے میں زیادہ وقت لگا۔ چھوٹی فائل سے کوشش کریں۔",
    excel_empty_sheet: "اس ورک شیٹ میں کوئی آرڈر نہیں۔",
    excel_too_many_rows: "ایک بار میں 500 قطاریں درآمد کریں۔ شیٹ کو چھوٹے حصوں میں تقسیم کریں۔",
    excel_bad_headers: "گاہک کے نام اور نقشے کے لنک کے لیے الگ کالم رکھیں۔ دہرائے گئے عنوانات چیک کریں۔",
    excel_invalid_type: "قسم میں ڈلیوری یا پک اپ لکھیں۔",
    excel_missing_row_fields: "گاہک کا نام اور نقشے کا لنک درج کریں۔",
    excel_invalid_pieces: "پیس کی تعداد صفر یا اس سے بڑا صحیح عدد ہونا چاہیے۔",
    excel_progress: "درآمد جاری ہے · {total} میں سے {done} مکمل",
    excel_interrupted: "درآمد قطار {row} کے قریب رک گئی۔ جاری رکھنے کے لیے اسی فائل سے دوبارہ کوشش کریں۔ {message}",
    tab_cash: "نقد وصولی",
    dispatch_settings: "ترتیبات",
    stop_search: "آرڈر، نام یا فون سے تلاش",
    followup: "متابعة درکار",
    cash_alerts: "رقم کے فرق کی اطلاعات",
    cash_alert_count: "رقم کی اطلاعات ({n})",
    cash_no_alerts: "رقم کی کوئی اطلاع زیر التوا نہیں",
    cash_shift: "ڈرائیور کی نقد رقم کا حساب",
    cash_shift_collected: "اس تاریخ کی خالص وصولی",
    cash_handed: "اس تاریخ کو دفتر میں جمع",
    cash_balance: "اس تاریخ تک بقایا",
    received_by: "وصول کنندہ",
    received_at: "وصولی کا وقت",
    handover_amount: "دفتر میں جمع رقم",
    record_handover: "نقد رقم کی وصولی درج کریں",
    export_excel: "ایکسل کے لیے CSV ڈاؤن لوڈ کریں",
    office_phone: "دفتر کا فون",
    warehouses: "محفوظ گودام",
    warehouse_name: "گودام کا نام",
    choose_warehouse: "محفوظ گودام منتخب کریں",
    no_warehouses: "کوئی گودام محفوظ نہیں",
    remove_warehouse: "گودام ہٹائیں",
    remove_warehouse_q: "یہ محفوظ گودام ہٹائیں؟",
    order_up: "یہ اسٹاپ پہلے کریں",
    order_down: "یہ اسٹاپ بعد میں کریں",
    no_matching_stops: "فلٹر کے مطابق کوئی آرڈر نہیں",
    reschedule: "دوبارہ شیڈول کریں",
    order_number: "آرڈر",
    cash_difference: "فرق",
    reviewed: "جائزہ مکمل",
    report_to_office: "دفتر کو اطلاع دیں",
    office_reported: "دفتر کو اطلاع دے دی گئی",
    office_report_failed: "اطلاع نہیں بھیجی گئی۔ انٹرنیٹ آنے پر دوبارہ کوشش کریں۔",
    offline_route: "آف لائن · آج کا محفوظ راستہ۔",
    offline_no_route: "آج کے اسٹاپ ڈاؤن لوڈ کرنے کے لیے انٹرنیٹ سے جڑیں۔",
    cash_due: 'واجب الادا رقم {amount}',
    cash_short: '{amount} کم ہے',
    cash_over: '{amount} زیادہ ہے',
    cash_delivery_blocked: 'ڈیلیوری روک دی گئی ہے',
    cash_pickup_blocked: 'پک اپ روک دیا گیا ہے',
    cash_expected_label: 'واجب الادا رقم',
    cash_entered_label: 'درج کردہ رقم',
    cash_contact_office: 'دفتر سے رابطہ کریں',
    imp_skipped: 'پہلے سے موجود {n} آرڈر چھوڑ دیے',
    overdue: 'تاخیر شدہ',
    history: 'حالت اور وصولی کی تاریخ',
    history_empty: 'کوئی تبدیلی درج نہیں',
    cash_reset_q: 'درج رقم {amount} ہے۔ پچھلی رقم محفوظ رکھ کر آرڈر دوبارہ کھولیں؟',
    offline_queued: 'اس فون پر محفوظ ہے۔ {n} بھیجنے باقی ہیں۔',
    sync_attention: 'غیر ارسال شدہ تبدیلی دیکھیں',
    retry_sync: 'دوبارہ کوشش',
    discard_sync: 'حذف',
    discard_sync_q: 'یہ غیر ارسال شدہ تبدیلی حذف کریں؟',
    sync_done: 'ڈرائیور کی تبدیلیاں بھیج دی گئیں',
    sync_storage_error: 'فون پر محفوظ نہیں ہوا۔ انٹرنیٹ آنے پر دوبارہ کوشش کریں۔',
    app_name: 'میرے آرڈر', app_tag: 'آپ کے سارے آرڈر ایک جگہ',
    phone: 'موبائل نمبر', pin: 'پن کوڈ', start: 'شروع کریں',
    hello_m: 'صبح بخیر، {name}', hello_e: 'شام بخیر، {name}',
    delivery: 'ڈلیوری', pickup: 'پک اپ',
    delivery_hint: 'گاہک کو دیں', pickup_hint: 'گاہک سے لیں',
    collect: 'رقم لیں', with_order: 'آرڈر کے ساتھ رقم', no_cash: 'کوئی رقم نہیں', paid: 'ادا شدہ',
    pieces: 'پیس', call: 'کال', whatsapp: 'واٹس ایپ', navigate: 'چلیں',
    slide_delivery: 'ڈلیوری کیلئے سلائیڈ کریں', slide_pickup: 'پک اپ کیلئے سلائیڈ کریں', slide_hint: '← سلائیڈ',
    problem: 'مسئلہ', done: 'مکمل', failed: 'مسئلہ', undo: 'واپس', collected: 'وصول: {amount}',
    stop_x_of_y: 'آرڈر {x} از {y}', how_much: 'کتنی رقم ملی؟',
    photo: 'تصویر لیں', photo_ready: 'تصویر تیار', confirm: 'تصدیق کریں', back: 'واپس',
    what_happened: 'کیا ہوا؟',
    r_no_answer: 'جواب نہیں', r_wrong_address: 'غلط پتہ', r_refused: 'انکار',
    r_postponed: 'بعد میں', r_closed: 'بند ہے', r_other: 'کچھ اور', type_reason: 'وجہ لکھیں',
    all_done: 'سب مکمل!', cash_with_you: 'آپ کے پاس رقم', review: 'آرڈر دیکھیں',
    no_orders: 'آج کوئی آرڈر نہیں', no_orders_sub: 'دوبارہ دیکھنے کیلئے ریفریش دبائیں',
    reorder: 'میری جگہ سے ترتیب', reorder_q: 'باقی آرڈر آپ کی موجودہ جگہ سے ترتیب دیں؟',
    reordered: 'راستہ اپڈیٹ ہو گیا', gps_wait: 'GPS آن کریں اور تھوڑا انتظار کریں', updated: 'اپڈیٹ ہو گیا',
    logout_q: 'لاگ آؤٹ کریں؟', logout: 'لاگ آؤٹ', saved: 'محفوظ ہو گیا', language: 'زبان',
    cheer: ['شاباش! 💪', 'بہت خوب! 👏', 'زبردست! 🔥', 'جاری رکھیں! 🚀'],
    noted: 'محفوظ ہو گیا۔ اگلا آرڈر 👍', total: 'آرڈر', back_to_list: 'واپس',
    ops: 'آپریشن پینل', enter_key: 'رسائی کلید درج کریں', login: 'لاگ ان',
    tab_stops: 'آرڈر', tab_drivers: 'ڈرائیور',
    route_origin: 'آغاز', route_approximate: 'تخمینی راستہ',
    route_start: 'آغاز (نقشے کا لنک یا کوآرڈینیٹس)', route_end: 'منزل (نقشے کا لنک یا کوآرڈینیٹس)', round_trip: 'واپس آغاز پر جائیں', destination: 'آخری منزل', leg: 'راستے کا حصہ {n}',
    google_maps: 'گوگل میپ کا پیش نظارہ',
    new_stop: 'نیا آرڈر', paste_excel: 'Excel سے پیسٹ', optimize: 'بہترین راستہ', open_gmaps: 'گوگل میپ میں کھولیں',
    unassigned: 'بغیر ڈرائیور کے آرڈر', all_stops: 'تمام آرڈر',
    th_type: 'قسم', th_customer: 'گاہک', th_cash: 'رقم', th_pieces: 'پیس', th_status: 'حالت', th_driver: 'ڈرائیور',
    st_pending: 'باقی', st_done: 'مکمل', st_failed: 'مسئلہ',
    s_stops: 'آرڈر', s_finished: '{p}% مکمل', s_deliveries: 'ڈلیوری', s_pickups: 'پک اپ', s_done: 'مکمل',
    s_failed: 'مسئلے', s_pieces: 'پیس', s_cash: 'مطلوبہ میں سے وصول',
    empty_day: 'اس دن کوئی آرڈر نہیں', empty_day_sub: '"نیا آرڈر" یا "Excel سے پیسٹ" دبائیں',
    f_new: 'نیا آرڈر', f_edit: 'ترمیم: {name}', f_link: 'گوگل میپ لنک (یا کوآرڈینیٹس)', f_check: 'چیک کریں',
    f_searching: 'تلاش…', f_found: 'جگہ مل گئی: {c}', f_view: 'دیکھیں',
    f_name: 'گاہک کا نام *', f_phone: 'گاہک کا نمبر', f_cod: 'وصولی کی رقم (0 = نہیں)', f_pieces: 'پیس کی تعداد',
    f_address: 'پتہ (اختیاری)', f_notes: 'ڈرائیور کیلئے نوٹ', f_notes_ph: 'مثال: تیسری منزل، بائیں دروازہ',
    f_driver: 'ڈرائیور', f_date: 'تاریخ', f_ref: 'آپ کا آرڈر نمبر (اختیاری)', f_dep: 'پک اپ سے منسلک (اختیاری)',
    f_photos: 'تصاویر', no_driver: '— بغیر ڈرائیور —', cancel: 'منسوخ', save: 'محفوظ کریں', close: 'بند کریں', upload: 'اپلوڈ',
    imp_title: 'Excel / Google Sheets سے آرڈر پیسٹ کریں',
    imp_help: 'ان کالموں کے ساتھ قطاریں اسی ترتیب میں کاپی کریں (ہیڈر اختیاری):',
    imp_cols: 'قسم (ڈلیوری/پک اپ) · نام · نمبر · نقشہ لنک · رقم · پیس · نوٹ · آرڈر نمبر',
    imp_note: 'آرڈر اوپر منتخب ڈرائیور اور تاریخ میں جائیں گے۔',
    imp_uploading: '{n} اپلوڈ ہو رہے ہیں…', imp_ok: '{n} اپلوڈ ہو گئے', imp_row: 'قطار {n}: {e}',
    d_name: 'نام', d_phone: 'موبائل', d_pin: 'پن', d_lang: 'ایپ کی زبان', d_add: 'ڈرائیور شامل کریں', d_status: 'حالت',
    d_active: 'فعال', d_inactive: 'بند', d_change_pin: 'پن تبدیل کریں', d_stop: 'بند کریں', d_start: 'فعال کریں',
    d_delete: 'حذف', d_none: 'ابھی کوئی ڈرائیور نہیں۔ اوپر پہلا ڈرائیور شامل کریں۔', d_new_pin: 'نیا پن (کم از کم 4 ہندسے)',
    d_del_q: 'ڈرائیور حذف کریں؟ اس کے آرڈر بغیر ڈرائیور کے رہیں گے۔', d_added: 'ڈرائیور شامل ہو گیا', d_changed: 'تبدیل ہو گیا',
    d_help: 'ڈرائیور اپنے فون پر {url} کھولے اور موبائل نمبر اور پن سے لاگ ان کرے۔ کروم میں: ⋮ ← "ہوم اسکرین پر شامل کریں"۔',
    del_stop_q: 'یہ آرڈر حذف کریں؟', moved: 'منتقل ہو گیا', opt_osrm: 'اصل سڑکوں سے ترتیب (~{m} منٹ)',
    opt_straight: 'ترتیب ہو گئی (~{km} کلومیٹر سیدھا)', no_pending: 'کوئی باقی آرڈر نہیں', reset: 'دوبارہ باقی کریں',
    edit: 'ترمیم', delete: 'حذف', proof: 'ثبوت کی تصویر', refresh: 'ریفریش',
  },
};

const FAIL_CODES = ['no_answer', 'wrong_address', 'refused', 'postponed', 'closed'];

const CURRENCIES = {
  EGP: { en: 'EGP', ar: 'ج.م', ur: 'پاؤنڈ' },
  SAR: { en: 'SAR', ar: 'ر.س', ur: 'ریال' },
  AED: { en: 'AED', ar: 'د.إ', ur: 'درہم' },
  KWD: { en: 'KWD', ar: 'د.ك', ur: 'دینار' },
  QAR: { en: 'QAR', ar: 'ر.ق', ur: 'ریال' },
  OMR: { en: 'OMR', ar: 'ر.ع', ur: 'ریال' },
  BHD: { en: 'BHD', ar: 'د.ب', ur: 'دینار' },
  PKR: { en: 'PKR', ar: 'روبية', ur: 'روپے' },
};

function guessLang() {
  const saved = localStorage.getItem('lang');
  if (I18N[saved]) return saved;
  const nav = (navigator.language || 'ar').slice(0, 2);
  return I18N[nav] ? nav : 'ar';
}

let LANG = guessLang();
let CURRENCY = localStorage.getItem('currency') || 'AED';

function t(key, vars = {}) {
  let s = I18N[LANG][key] ?? I18N.ar[key] ?? key;
  if (typeof s === 'string') s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
  return s;
}

function fmtNum(n) { return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
function fmtMoney(n) {
  const c = CURRENCIES[CURRENCY]?.[LANG] || CURRENCY;
  return `${fmtNum(Math.round((Number(n) || 0) * 100) / 100)} ${c}`;
}
function cashGapText(expected, collected) {
  const gap = Math.round(collected * 100) - Math.round(expected * 100);
  return gap ? t(gap < 0 ? 'cash_short' : 'cash_over', { amount: fmtMoney(Math.abs(gap) / 100) }) : '';
}
function setCurrency(c) { if (c) { CURRENCY = c; localStorage.setItem('currency', c); } }

/** سبب الفشل: لو كود معروف نترجمه، غير كده نعرضه زي ما هو */
function reasonLabel(r) { return FAIL_CODES.includes(r) ? t(`r_${r}`) : r; }

function loadUrduFont() {
  if (document.getElementById('urdu-font')) return;
  for (const w of ['400', '700']) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = `/vendor/urdu/${w}.css`;
    if (w === '400') l.id = 'urdu-font';
    document.head.appendChild(l);
  }
}

function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); el.setAttribute('aria-label', el.title); });
}

function setLang(l, { silent = false } = {}) {
  if (!I18N[l]) return;
  LANG = l;
  localStorage.setItem('lang', l);
  document.documentElement.lang = l;
  document.documentElement.dir = LANG_INFO[l].dir;
  if (l === 'ur') loadUrduFont();
  applyI18n();
  if (!silent) document.dispatchEvent(new CustomEvent('langchange', { detail: l }));
}

/** fetch بيبعت اللغة للسيرفر عشان رسايل الأخطاء تيجي بنفس اللغة */
function langHeaders() { return { 'X-Lang': LANG }; }

/** تصغير الصورة قبل الرفع (أسرع على النت الضعيف وبيوفّر المساحة). لو فشل بيرجع الصورة زي ما هي. */
async function shrinkImage(file, max = 1600, quality = 0.8) {
  try {
    if (!file || !/^image\/(jpeg|png|webp)$/i.test(file.type)) return file;
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 600 * 1024) { bmp.close?.(); return file; }
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], `${(file.name || 'photo').replace(/\.\w+$/, '')}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}
