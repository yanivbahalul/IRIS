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
  // words phishing sites put in their own address; two of them are needed (free + money, secure + login), since one alone
  // is common (newsisfree.com). Only on sites that are not well known
  HOST_BAIT_WORDS: ['login', 'signin', 'sign-in', 'logon', 'verify', 'verification', 'secure', 'account', 'update', 'confirm', 'unlock',
    'recover', 'billing', 'banking', 'wallet', 'password', 'webscr', 'authenticate', 'validation', 'suspended', 'free', 'money', 'prize',
    'winner', 'bonus', 'gift', 'reward', 'claim', 'refund', 'payout', 'giveaway', 'jackpot', 'casino', 'crypto', 'airdrop', 'payroll',
    'invoice'],
  // one is enough: no real site names itself like this
  HOST_BAD_WORDS: ['malicious', 'phish', 'scam', 'fraud', 'malware', 'exploit', 'webscr', 'virus'],
  HOST_BAIT_POINTS: 15,
  HOST_BAD_POINTS: 30,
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
  URGENT_WORDS_EN: ['urgent', 'immediately', 'end of day', 'by the deadline', 'before the deadline', 'pending release', 'not confirmed by', 'will be forfeited', 'within 24 hours', 'suspended', 'blocked', 'verify your account', 'act now',
    'final notice', 'declined', 'payment failed', 'permanently deleted', 'will be deleted', 'read-only',
    'set to expire', 'will be closed', 'unusual activity', 'unauthorized', 'expires today', 'last chance', 'limited time',
    'action required', 'final reminder', 'account update',
    'as soon as possible', 'within 72 hours', 'will expire', 'has expired', 'expiring soon', 'expires soon', 'deactivation', 'temporarily locked', 'been locked', 'suspension', 'final warning', 'last warning', 'last notice', 'second notice', 'important notice', 'security alert', 'security notice', 'unusual sign-in', 'unusual sign in', 'unusual login', 'suspicious activity', 'suspicious login', 'suspicious sign-in', 'new sign-in', 'new login', 'new device', 'logged into your account', 'someone tried', 'tried to log in', 'tried to sign in', "if this wasn't you", 'if this was not you', 'we detected', 'avoid suspension', 'failure to comply', 'will result in', 'immediate action', 'respond immediately', 'do not ignore', 'time-sensitive', 'time sensitive', 'past due', 'payment declined', 'card declined', 'unable to process', 'could not be processed', 'billing problem', 'billing issue', 'storage is full', 'mailbox is full', 'quota exceeded', 'password expires', 'password will expire', 'reactivate', 'restore access', 'verify now', 'confirm now', 'update now'],
  URGENT_WORDS_HE: ['דחוף', 'מיידי', 'עד סוף היום', 'עד המועד', 'בהקדם', 'תוך 24 שעות', 'ייחסם', 'נחסם', 'הושעה', 'יושעה', 'ייסגר', 'יינעל', 'לאמת את החשבון',
    'יימחק', 'פעילות חריגה', 'כניסה חשודה', 'גישה לא מורשית', 'התראה אחרונה', 'הודעה אחרונה', 'נדרשת פעולה', 'התשלום נכשל', 'נדחה',
    'פג תוקף', 'יפוג', 'הזדמנות אחרונה', 'לזמן מוגבל', 'פעולה נדרשת', 'תזכורת אחרונה',
    'באופן מיידי', 'מיידית', 'בהקדם האפשרי', 'תוך 48 שעות', 'החשבון שלך נחסם', 'חשבונך נחסם', 'השעיה', 'יוקפא', 'הוקפא', 'הוגבל', 'פעולה חשודה', 'ניסיון התחברות', 'ניסיון כניסה', 'מכשיר חדש', 'התחברות חדשה', 'זיהינו', 'אם זה לא אתה', 'אם לא אתה', 'התראת אבטחה', 'הודעה חשובה', 'מועד אחרון', 'לתשלום מיידי', 'עיקול', 'הליכים משפטיים', 'תיבת הדואר מלאה', 'האחסון מלא', 'הסיסמה שלך תפוג', 'פג תוקף הסיסמה'],
  SENSITIVE_ASKS_EN: ['password', 'credit card', 'card number', 'verification code', 'login details', 'update payment', 'payment details',
    'confirm your identity', 'security question', 'bank account', 'social security', 'pin code',
    'login credentials', 'confirm your details', 'verify your details', 'update your details', 'confirm your information', 'verify your information', 'update your information', 'banking details', 'direct deposit', 'your credentials', 'username and password', 'user name and password', 'account details', 'account information', 'billing information', 'billing details', 'card details', 'cvv', 'date of birth', "mother's maiden name", 'social security number', 'one-time code', 'one time password', 'security code', 'seed phrase', 'recovery phrase', 'private key', 'bank details', 'routing number', 'account number', 'verify your identity', 'identity verification', 'proof of identity'],
  SENSITIVE_ASKS_HE: ['סיסמה', 'סיסמא', 'אשר את פרטיך', 'אמת את פרטיך', 'עדכן את פרטיך', 'פרטי חשבון הבנק', 'פרטי אשראי', 'מספר כרטיס', 'קוד אימות', 'קוד חד פעמי', 'פרטי תשלום', 'פרטי התחברות',
    'שם משתמש', 'פרטי חשבון', 'מספר חשבון', 'תעודת זהות', 'מספר זהות', 'אמת את זהותך', 'פרטי בנק', 'קוד סודי',
    'פרטי כרטיס', 'תוקף הכרטיס', '3 הספרות', 'פרטים אישיים', 'צילום תעודת זהות', 'פרטי הבנק', 'קוד חד-פעמי', 'סיסמת'],
  REQUEST_WORDS_EN: String.raw`\b(enter|confirm|verify|update|provide|send|submit|type|fill|reply with|log ?in|sign ?in|click|claim|redeem|download|open|log ?on|re-?enter|validate|reactivate|restore|unlock|review|respond|call|contact|tap|visit|scan)\b`,
  REQUEST_WORDS_HE: String.raw`הזן|הזינו|אשר|אשרו|אמת|אמתו|עדכן|עדכנו|שלח|שלחו|מלא|מלאו|הקלד|היכנס|היכנסו|התחבר|התחברו|לחץ|לחצו|הורד|הורידו|פתח|פתחו|ממשו|פדו|הקליקו|שחזרו|הפעילו|השלימו|השיבו|צרו קשר|התקשרו`,
  SENSITIVE_POINTS: 20, // a phrase: 'card number', 'verify your identity'
  SENSITIVE_WORD_POINTS: 10, // one word: 'password' is in plenty of real mail
  PHRASE_POINTS: 15, // pressure: a phrase ('if this wasn't you', 'will be closed')
  WORD_POINTS: 10, // pressure or money: one common word ('immediately', 'blocked')
  MONEY_BAIT_EN: ['unclaimed', 'deceased', 'in your favor', 'in your favour', 'new bank details', 'updated bank details', 'change of bank details', 'bank details have changed', 'overpayment', 'next of kin', 'inheritance', 'beneficiary', 'beneficial to both of us',
    'lottery', 'you have won', 'transfer the funds',
    'million dollars', 'million usd', 'compensation fund', 'unclaimed funds', 'fund transfer', 'wire transfer', 'atm card', 'consignment', 'prize money', 'sweepstakes', 'jackpot', 'tax refund', 'you are entitled', 'business proposal', 'strictly confidential', 'guaranteed return', 'double your'],
  MONEY_BAIT_HE: ['ירושה', 'זכית', 'זכייה', 'הגרלה', 'החזר מס', 'החזר כספי', 'מענק', 'העברת הכספים',
    'מיליון דולר', 'פרס כספי', 'פיצוי כספי', 'רווח מובטח', 'העברה בנקאית'],
  MONEY_BAIT_POINTS: 15,
  // prizes and points: every shop newsletter has them, so alone they weigh little; with pressure words they weigh more
  REWARD_WORDS_EN: ['reward points', 'bonus points', 'double points', 'your points', 'gift card', 'claim your', 'redeem',
    'free gift', 'exclusive offer', "you've been selected", 'you have been selected', 'congratulations',
    'free spins', 'no deposit', 'cash prize', 'claim your reward', 'claim now', 'you are a winner', 'loyalty reward', 'survey reward', 'short survey', 'exclusive deal', '100% free', 'risk-free'],
  REWARD_WORDS_HE: ['נקודות', 'הטבה', 'שובר', 'כרטיס מתנה', 'מתנה', 'נבחרת', 'מימוש', 'ממשו',
    'ספינים', 'בונוס', 'זכאי', 'קופון'],
  REWARD_POINTS: 10,
  REWARD_WITH_PRESSURE_POINTS: 25,
  DELIVERY_WORDS_EN: ['delivery failed', 'failed delivery', 'package on hold', 'parcel is on hold', 'shipment on hold', 'customs fee',
    'delivery fee', 'unpaid invoice', 'overdue invoice', 'invoice attached', 'outstanding balance',
    'delivery attempt', 'unable to deliver', 'could not be delivered', 'undelivered', 'package is waiting', 'your parcel', 'reschedule delivery', 'confirm your address', 'redelivery', 'payment confirmation', 'payment receipt', 'purchase order', 'remittance', 'overdue payment', 'pending payment', 'outstanding payment', 'payment due', 'proforma'],
  DELIVERY_WORDS_HE: ['המשלוח לא נמסר', 'החבילה מעוכבת', 'החבילה ממתינה', 'דמי משלוח', 'דמי מכס', 'תשלום מכס', 'חשבונית לתשלום',
    'חוב פתוח', 'יתרה לתשלום',
    'החבילה שלך', 'המשלוח שלך', 'לא הצלחנו למסור', 'מסירה נכשלה', 'תיאום מסירה', 'עדכון כתובת'],
  DELIVERY_POINTS: 15,
  // a greeting with no name: real services know your name
  GREETINGS_EN: ['dear customer', 'dear user', 'dear client', 'dear member', 'dear valued', 'valued customer', 'dear account holder',
    'dear sir/madam', 'dear sir or madam', 'dear beneficiary', 'dear winner', 'dear email user', 'dear mailbox user',
    'dear webmail', 'email owner', 'hello user', 'dear applicant'],
  GREETINGS_HE: ['לקוח יקר', 'לקוחה יקרה', 'לקוחות יקרים', 'משתמש יקר', 'מנוי יקר', 'בעל החשבון', 'לכבוד הלקוח'],
  GREETING_POINTS: 10,
  // the lures attackers use most: a shared document, a voicemail, HR and IT notices
  LURE_WORDS_EN: ['shared a document', 'secure portal', 'payroll portal', 'employee portal', 'payroll adjustment', 'payroll update', 'next pay cycle', 'are you available', 'quick favor', 'shared a file', 'has shared', 'sent you a document', 'view document', 'view the document',
    'open document', 'review document', 'secure document', 'secure message', 'voicemail', 'voice message', 'new fax',
    'e-signature', 'sign the document', 'salary adjustment', 'salary increase', 'pay raise', 'benefits enrollment',
    'hr department', 'employee handbook', 'performance review', 'password policy', 'it department', 'help desk',
    'mailbox upgrade', 'email upgrade', 'account upgrade', 'server upgrade'],
  LURE_WORDS_HE: ['שיתף איתך', 'פורטל העובדים', 'עדכון משכורת', 'פרטי בנק חדשים', 'שיתפו איתך', 'מסמך מאובטח', 'הודעה מאובטחת', 'הודעה קולית', 'משאבי אנוש', 'תלוש שכר', 'תלוש משכורת',
    'העלאת שכר', 'עדכון שכר', 'שדרוג תיבת', 'מחלקת מחשוב', 'תמיכה טכנית'],
  LURE_POINTS: 10,
  HIDDEN_CHARS_MIN: 3,
  HIDDEN_CHARS_POINTS: 25,
  MIXED_LETTERS_POINTS: 25,

  // --- MEMO: history ---
  HISTORY_POINTS: 30, // caught once: SUSPICIOUS by itself
  HISTORY_REPEAT_POINTS: 50, // caught twice or more: PHISHING by itself
  HISTORY_DAYS: 90,
  // senders MEMO ignores (your own test address): set outside the code, IRIS_MEMO_SKIP on a server, MEMO_SKIP in the add-on
  MEMO_SKIP: [],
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
CONFIG.GREETINGS = [...CONFIG.GREETINGS_EN, ...CONFIG.GREETINGS_HE];
CONFIG.LURE_WORDS = [...CONFIG.LURE_WORDS_EN, ...CONFIG.LURE_WORDS_HE];
