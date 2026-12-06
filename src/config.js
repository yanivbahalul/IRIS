const CONFIG = {
  // --- JUDGE ---
  SUSPICIOUS_FROM: 30,
  PHISHING_FROM: 50,
  AGREEMENT_BONUS: 10,

  // --- FILO: attachments ---
  EXECUTABLE_EXT: new Set(['exe', 'scr', 'js', 'vbs', 'bat', 'cmd', 'msi', 'jar', 'ps1', 'hta', 'lnk', 'com', 'pif', 'wsf', 'xll', 'one']),
  MACRO_EXT: new Set(['docm', 'xlsm', 'pptm']),
  ARCHIVE_EXT: new Set(['zip', 'rar', '7z', 'iso', 'img', 'vhd']),
  WEB_EXT: new Set(['html', 'htm', 'shtml', 'svg', 'xhtml']),
  MACRO_POINTS: 30,
  ARCHIVE_POINTS: 15,
  PDF_SCRIPT_POINTS: 30,
  WEB_FILE_POINTS: 30,
  LOCKED_FILE_POINTS: 25,
  FILE_WORDS_EN: String.raw`file|attach\w*|document|archive|zip|rar|pdf`,
  FILE_WORDS_HE: String.raw`קובץ|מצורף|מסמך|תלוש`,
  PASS_WORDS_EN: String.raw`password|passcode|pass code`,
  PASS_WORDS_HE: String.raw`סיסמ[הת]|קוד פתיחה`,

  // --- LINKY: links ---
  SHORTENERS: new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'is.gd', 'cutt.ly', 'rb.gy', 'shorturl.at', 'tiny.cc', 'ow.ly']),
  KNOWN_PHISHING_POINTS: 40,
  IP_POINTS: 30,
  MISMATCH_POINTS: 30,
  SHORTENER_POINTS: 10,
  RARE_TLD_POINTS: 15,
  AT_TRICK_POINTS: 20,
  HIDDEN_LINK_POINTS: 15,
  FREE_HOSTING_POINTS: 15,
  FAKE_LETTERS_POINTS: 20,
  BRAND_IN_LINK_POINTS: 25,
  UNRELATED_LINKS_POINTS: 15,
  // server only (AWS): live lookups in node/live.js
  NEW_DOMAIN_DAYS: 30,
  NEW_DOMAIN_POINTS: 25,
  ACTION_WORDS: String.raw`\b(verify|log ?in|sign ?in|confirm|update|unlock|restore|review|view document|secure|validate|claim|activate)\b|אמת|היכנס|התחבר|אשר|עדכן|שחזר|צפה במסמך`,

  // --- POSTY: sender ---
  FREE_MAIL: new Set(['gmail.com', 'outlook.com', 'hotmail.com', 'live.com', 'yahoo.com', 'aol.com', 'icloud.com', 'proton.me',
    'protonmail.com', 'gmx.com', 'mail.ru', 'walla.co.il']),
  LOOKALIKE_POINTS: 30,
  DISPLAY_NAME_POINTS: 35,
  HIDDEN_RECIPIENTS_POINTS: 20,
  BAD_ADDRESS_POINTS: 30,
  FREE_HOSTING_SENDER_POINTS: 15,
  RARE_TLD_SENDER_POINTS: 15,
  REPLY_TO_POINTS: 20,
  AUTH_FAIL_POINTS: 30,

  // --- WORDY: words ---
  URGENT_WORDS_EN: ['urgent', 'immediately', 'within 24 hours', 'suspended', 'blocked', 'verify your account', 'act now',
    'final notice', 'declined', 'payment failed', 'permanently deleted', 'will be deleted', 'read-only',
    'set to expire', 'will be closed', 'unusual activity', 'unauthorized', 'expires today', 'last chance', 'limited time',
    'action required', 'final reminder', 'account update'],
  URGENT_WORDS_HE: ['דחוף', 'מיידי', 'בהקדם', 'תוך 24 שעות', 'ייחסם', 'נחסם', 'הושעה', 'יושעה', 'ייסגר', 'יינעל', 'לאמת את החשבון',
    'יימחק', 'פעילות חריגה', 'כניסה חשודה', 'גישה לא מורשית', 'התראה אחרונה', 'הודעה אחרונה', 'נדרשת פעולה', 'התשלום נכשל', 'נדחה',
    'פג תוקף', 'יפוג', 'הזדמנות אחרונה', 'לזמן מוגבל', 'פעולה נדרשת', 'תזכורת אחרונה'],
  SENSITIVE_ASKS_EN: ['password', 'credit card', 'card number', 'verification code', 'login details', 'update payment', 'payment details',
    'confirm your identity', 'security question', 'bank account', 'social security', 'pin code'],
  SENSITIVE_ASKS_HE: ['סיסמה', 'סיסמא', 'פרטי אשראי', 'מספר כרטיס', 'קוד אימות', 'קוד חד פעמי', 'פרטי תשלום', 'פרטי התחברות',
    'שם משתמש', 'פרטי חשבון', 'מספר חשבון', 'תעודת זהות', 'מספר זהות', 'אמת את זהותך', 'פרטי בנק', 'קוד סודי'],
  REQUEST_WORDS_EN: String.raw`\b(enter|confirm|verify|update|provide|send|submit|type|fill|reply with|log ?in|sign ?in|click|claim|redeem|download|open)\b`,
  REQUEST_WORDS_HE: String.raw`הזן|הזינו|אשר|אשרו|אמת|אמתו|עדכן|עדכנו|שלח|שלחו|מלא|מלאו|הקלד|היכנס|היכנסו|התחבר|התחברו|לחץ|לחצו|הורד|הורידו|פתח|פתחו|ממשו|פדו`,
  SENSITIVE_POINTS: 15,
  MONEY_BAIT_EN: ['unclaimed', 'deceased', 'next of kin', 'inheritance', 'beneficiary', 'beneficial to both of us',
    'lottery', 'you have won', 'transfer the funds'],
  MONEY_BAIT_HE: ['ירושה', 'זכית', 'זכייה', 'הגרלה', 'החזר מס', 'החזר כספי', 'מענק', 'העברת הכספים'],
  MONEY_BAIT_POINTS: 15,
  // prizes and points: every shop newsletter has them, so alone they weigh little; with pressure words they weigh more
  REWARD_WORDS_EN: ['reward points', 'bonus points', 'double points', 'your points', 'gift card', 'claim your', 'redeem',
    'free gift', 'exclusive offer', "you've been selected", 'you have been selected', 'congratulations'],
  REWARD_WORDS_HE: ['נקודות', 'הטבה', 'שובר', 'כרטיס מתנה', 'מתנה', 'נבחרת', 'מימוש', 'ממשו'],
  REWARD_POINTS: 10,
  REWARD_WITH_PRESSURE_POINTS: 25,
  DELIVERY_WORDS_EN: ['delivery failed', 'failed delivery', 'package on hold', 'parcel is on hold', 'shipment on hold', 'customs fee',
    'delivery fee', 'unpaid invoice', 'overdue invoice', 'invoice attached', 'outstanding balance'],
  DELIVERY_WORDS_HE: ['המשלוח לא נמסר', 'החבילה מעוכבת', 'החבילה ממתינה', 'דמי משלוח', 'דמי מכס', 'תשלום מכס', 'חשבונית לתשלום',
    'חוב פתוח', 'יתרה לתשלום'],
  DELIVERY_POINTS: 15,
  HIDDEN_CHARS_MIN: 3,
  HIDDEN_CHARS_POINTS: 25,
  MIXED_LETTERS_POINTS: 25,

  // --- MEMO: history ---
  HISTORY_POINTS: 25,
  HISTORY_DAYS: 90,
};

CONFIG.FILE_WORDS = `(?:${CONFIG.FILE_WORDS_EN}|${CONFIG.FILE_WORDS_HE})`;
CONFIG.PASS_WORDS = `(?:${CONFIG.PASS_WORDS_EN}|${CONFIG.PASS_WORDS_HE})`;
// a line about a file's password: FILO looks there for the key, WORDY skips it
CONFIG.FILE_CONTEXT = `${CONFIG.FILE_WORDS}[^\\n]{0,60}${CONFIG.PASS_WORDS}|${CONFIG.PASS_WORDS}[^\\n]{0,60}${CONFIG.FILE_WORDS}`;
CONFIG.REQUEST_WORDS = `${CONFIG.REQUEST_WORDS_EN}|${CONFIG.REQUEST_WORDS_HE}`;
CONFIG.URGENT_WORDS = [...CONFIG.URGENT_WORDS_EN, ...CONFIG.URGENT_WORDS_HE];
CONFIG.SENSITIVE_ASKS = [...CONFIG.SENSITIVE_ASKS_EN, ...CONFIG.SENSITIVE_ASKS_HE];
CONFIG.MONEY_BAIT = [...CONFIG.MONEY_BAIT_EN, ...CONFIG.MONEY_BAIT_HE];
CONFIG.REWARD_WORDS = [...CONFIG.REWARD_WORDS_EN, ...CONFIG.REWARD_WORDS_HE];
CONFIG.DELIVERY_WORDS = [...CONFIG.DELIVERY_WORDS_EN, ...CONFIG.DELIVERY_WORDS_HE];
