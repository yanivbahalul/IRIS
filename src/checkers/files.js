const ACTIVE = /<script|<form|<input[^>]+password|http-equiv\s*=\s*.?refresh|window\.location|location\.href|atob\(|\bonload\s*=|<foreignobject|<iframe|createobjecturl|data:[a-z/]+;base64/i;
// a locked file is normal; its key written in the same email is the trick
const KEY_GIVEN = new RegExp(CONFIG.PASS_WORDS + String.raw`[^\n:]{0,40}[:\-]\s*(?:is\s+|היא\s+)?([^\s,.;]{3,})`, 'i');
const HINT = /ת\.?ז|תעודת|זהות|תאריך לידה|מספר עובד|ספרות|\bID\b|identity|birth|digits|employee/i;

/** The password itself, written next to a file: "סיסמת הקובץ: 4471". Hints ("your ID number") don't count. */
function keyInEmail(text) {
  const fileContext = new RegExp(CONFIG.FILE_CONTEXT, 'i');
  return text.split('\n').some((line) => {
    if (!fileContext.test(line) || HINT.test(line)) return false;
    const key = KEY_GIVEN.exec(line);
    return !!key && (/\d/.test(key[1]) || key[1].length >= 6);
  });
}

function pdfHasScript(bytes) {
  // shortcut: a byte search, not a full PDF parse; parse the PDF if attackers start hiding the tags
  return /\/JavaScript|\/JS|\/Launch/.test(latin1(bytes));
}

/** FILO - the file checker. Is an attached file dangerous? */
class FilesChecker extends Checker {
  get name() { return 'FILO'; }

  get compares() {
    return ['the LAST file ending ↔ programs, macros, archives', 'file name ↔ direction tricks (RLO)', 'HTML / SVG / PDF files ↔ code inside them',
      'a locked file ↔ its password written in the email'];
  }

  check(mail) {
    const cfg = this.config;
    const results = [];
    for (const file of mail.attachments) {
      if (new RegExp(BIDI.source).test(file)) {
        // RLO: "invoice_fdp.exe" shows as "invoice_exe.pdf"
        results.push(this.found(`File name flips direction to fake its ending: real name ${clean(file)}`, 0, true));
        continue;
      }
      const ext = clean(file).toLowerCase().split('.').pop(); // the LAST ending decides: invoice.pdf.exe
      if (cfg.EXECUTABLE_EXT.has(ext)) results.push(this.found(`Program file attached: ${file}`, 0, true));
      else if (cfg.MACRO_EXT.has(ext)) results.push(this.found(`Office file with macros: ${file}`, cfg.MACRO_POINTS));
      else if (cfg.ARCHIVE_EXT.has(ext)) results.push(this.found(`Archive can hide files: ${file}`, cfg.ARCHIVE_POINTS));
    }
    for (const f of mail.files) {
      if (cfg.WEB_EXT.has(clean(f.name).toLowerCase().split('.').pop()) && ACTIVE.test(latin1(f.data))) {
        results.push(this.found(`Web page / SVG file runs code or shows a login form: ${f.name}`, cfg.WEB_FILE_POINTS));
      }
      if (f.name.toLowerCase().endsWith('.pdf') && pdfHasScript(f.data)) results.push(this.found(`PDF runs a hidden script: ${f.name}`, cfg.PDF_SCRIPT_POINTS));
    }
    if (keyInEmail(`${mail.subject}\n${mail.body}`)) {
      results.push(this.found("Writes the file's password in the email: a locked file can't be scanned", cfg.LOCKED_FILE_POINTS));
    }
    return results;
  }
}
