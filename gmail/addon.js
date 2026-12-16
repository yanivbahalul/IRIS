/** IRIS inside Gmail: open an email, get one card. The shared src/ code runs here unchanged; this file connects it to Gmail. */
const COLORS = { SAFE: '#24C791', SUSPICIOUS: '#F59E42', PHISHING: '#EB5757' };
const RGB = { SAFE: [36, 199, 145], SUSPICIOUS: [245, 158, 66], PHISHING: [235, 87, 87] };
const DIM = '#7A869A';

var PLATFORM = {
  decode: (bytes, charset) => Utilities.newBlob(Array.from(bytes, (b) => (b > 127 ? b - 256 : b))).getDataAsString(charset),
  log: (msg) => console.error(msg),
};

let listsReady = false;
function loadLists() {
  if (listsReady) return;
  const pairs = (text) => text.split(/\s+/).filter(Boolean).map((x) => { const i = x.lastIndexOf(','); return [x.slice(0, i), x.slice(i + 1)]; });
  setLists({
    psl: new Map(LISTS_DATA.psl.split(/\s+/).filter(Boolean).map((r) => [r.replace(/^\+/, ''), r.startsWith('+')])),
    top: new Map(pairs(LISTS_DATA.top).map(([d, r]) => [d, +r])),
    impersonated: new Map(pairs(LISTS_DATA.impersonated)),
    risky: new Set(LISTS_DATA.risky.split(/\s+/).filter(Boolean)),
    phishing: new Set(), // shortcut: the 390K known-phishing list is too big for Gmail; the server version has it
  });
  listsReady = true;
}

/** MEMO's history in the user's own Apps Script storage: per sender, [time, verdict, message id]. */
const History = {
  read: (sender) => JSON.parse(PropertiesService.getUserProperties().getProperty('h:' + sender) || '[]'),
  // emails judged PHISHING in the last `days`; the open email is not its own history, and a SAFE one erases nothing
  timesFlagged(sender, days, id) {
    const since = Date.now() - days * 864e5;
    return this.read(sender).filter(([t, v, seen]) => t > since && v === 'PHISHING' && seen !== id).length;
  },
  save(mail, verdict) {
    if (!mail.sender) return;
    const old = this.read(mail.sender);
    const before = old.find(([, , seen]) => seen === mail.id);
    const rank = (v) => ['SAFE', 'SUSPICIOUS', 'PHISHING'].indexOf(v);
    if (before && rank(before[1]) > rank(verdict)) verdict = before[1]; // a re-scan never softens an earlier verdict
    const list = old.filter(([, , seen]) => seen !== mail.id);
    list.push([Date.now(), verdict, mail.id]);
    PropertiesService.getUserProperties().setProperty('h:' + mail.sender, JSON.stringify(list.slice(-20)));
  },
};

/** The open email as raw MIME; if Gmail refuses that, the same Email built from its parts. */
function readMessage(message) {
  try {
    return parseEmail(message.getRawContent());
  } catch (e) {
    const mail = newEmail();
    const [name, address] = parseAddress(message.getFrom());
    Object.assign(mail, {
      sender: clean(address).toLowerCase(), displayName: name, replyTo: parseAddress(message.getReplyTo())[1].toLowerCase(),
      to: message.getTo(), subject: clean(message.getSubject()), authResults: message.getHeader('Authentication-Results'),
    });
    for (const a of message.getAttachments({ includeInlineImages: true })) {
      mail.attachments.push(a.getName());
      mail.files.push({ name: a.getName(), data: Uint8Array.from(a.getBytes(), (b) => b & 0xff), contentType: a.getContentType() });
    }
    return finishEmail(mail, message.getSubject(), [message.getPlainBody()], [message.getBody()]);
  }
}

/** The IRIS server on AWS, when its address is set (Apps Script > Project settings > Script properties > IRIS_URL).
 *  It runs the same checks plus the live ones (domain age, Safe Browsing) and keeps the history in RDS.
 *  When it is not set or does not answer, the scan runs here in Gmail, as before. */
function scanOnAws(raw) {
  const url = PropertiesService.getScriptProperties().getProperty('IRIS_URL');
  if (!url) return null;
  try {
    const res = UrlFetchApp.fetch(url.replace(/\/+$/, '') + '/scan', {
      method: 'post', contentType: 'text/plain; charset=utf-8', payload: raw, muteHttpExceptions: true,
    });
    if (res.getResponseCode() !== 200) throw new Error(`answered ${res.getResponseCode()}`);
    const { verdict, score, findings } = JSON.parse(res.getContentText());
    return { verdict, score, findings, where: 'AWS' };
  } catch (e) {
    console.error(`IRIS on AWS did not answer, scanning in Gmail: ${e.message}`);
    return null;
  }
}

/** terraform apply calls this (the project is also deployed as a web app) to set IRIS_URL to the new address,
 *  so nobody has to paste it. Only with the secret IRIS_TOKEN, and only a CloudFront address. */
function doPost(e) {
  const props = PropertiesService.getScriptProperties();
  const p = (e && e.parameter) || {};
  const token = props.getProperty('IRIS_TOKEN');
  const ok = !!token && p.token === token && /^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(p.url || '');
  if (ok) props.setProperty('IRIS_URL', p.url);
  return ContentService.createTextOutput(ok ? 'IRIS_URL updated' : 'refused');
}

/** Is the IRIS server on AWS up? A quick GET /health, for the home screen. */
function awsIsUp() {
  const url = PropertiesService.getScriptProperties().getProperty('IRIS_URL');
  if (!url) return false;
  try {
    const res = UrlFetchApp.fetch(url.replace(/\/+$/, '') + '/health', { muteHttpExceptions: true });
    return res.getResponseCode() === 200;
  } catch (e) {
    return false;
  }
}

/** One line that says where IRIS runs right now: Connected to AWS, or Offline mode (the scan runs in Gmail). */
function statusLine(onAws) {
  return CardService.newDecoratedText()
    .setStartIcon(CardService.newIconImage().setIconUrl(ledGif(onAws ? RGB.SAFE : [122, 134, 154], onAws)))
    .setText(`<b>${onAws ? color('Connected to AWS', COLORS.SAFE) : color('Offline mode', DIM)}</b>`)
    .setBottomLabel(onAws ? 'The IRIS server scans, with live checks and history in RDS' : 'Scanning here in Gmail, without the live checks')
    .setWrapText(true);
}

/** "a@x.com, b@y.com" -> ['a@x.com', 'b@y.com'] */
const skipList = (s) => (s || '').toLowerCase().split(/[\s,]+/).filter(Boolean);

/** The only entry point: Gmail calls it when an email is opened. */
function onGmailMessage(e) {
  const id = e.gmail.messageId;
  // Gmail may ask twice for one email (once when it opens, again when the panel opens): the second time reuses the first scan
  const cache = CacheService.getUserCache();
  const seen = cache.get('scan:' + id);
  if (seen) return [resultCard(JSON.parse(seen))];
  GmailApp.setCurrentMessageAccessToken(e.gmail.accessToken);
  const message = GmailApp.getMessageById(id);
  let result = null;
  try { result = scanOnAws(message.getRawContent()); } catch (err) { result = null; }
  if (!result) {
    loadLists();
    CONFIG.MEMO_SKIP = skipList(PropertiesService.getScriptProperties().getProperty('MEMO_SKIP'));
    const mail = readMessage(message);
    mail.id = id;
    const { verdict, score, findings } = buildScanner(History).scanEmail(mail);
    result = { verdict, score, findings, where: 'Gmail' };
  }
  // remember only answers from AWS: an offline scan tries AWS again next time (the servers may have just come up)
  if (result.where === 'AWS') cache.put('scan:' + id, JSON.stringify(result), 600);
  return [resultCard(result)];
}

/** The home screen, shown when no email is open: what IRIS does and how to read the result. */
function onHomepage() {
  const dot = (verdict) => CardService.newIconImage().setIconUrl(dotGif(RGB[verdict]));
  const range = (verdict, span, hint) => CardService.newDecoratedText().setStartIcon(dot(verdict))
    .setTopLabel(span).setText(`<b>${color(verdict, COLORS[verdict])}</b>`).setBottomLabel(hint);
  const checker = (name, what) => CardService.newDecoratedText().setStartIcon(face(name)).setText(`${badge(name)}<br>${what}`).setWrapText(true);
  return CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader().setTitle('IRIS').setSubtitle('Phishing detector'))
    .addSection(CardService.newCardSection().addWidget(statusLine(awsIsUp())))
    .addSection(CardService.newCardSection().addWidget(CardService.newTextParagraph().setText(
      '<b>Open any email</b> and IRIS scans it right away. The verdict shows up here, with a risk score from 0 to 100.'
      + '<br>When the IRIS server on AWS is up, it does the scan, with live checks; otherwise IRIS scans here in Gmail.')))
    .addSection(CardService.newCardSection().setHeader('Reading the score')
      .addWidget(range('SAFE', '0 - 29', 'Nothing worth worrying about'))
      .addWidget(range('SUSPICIOUS', '30 - 49', 'Check the sender before you click anything'))
      .addWidget(range('PHISHING', '50 - 100', "Don't click, reply or open attachments")))
    .addSection(CardService.newCardSection().setHeader('The five checkers')
      .addWidget(checker('LINKY', 'Where the links really go'))
      .addWidget(checker('POSTY', 'Who really sent it'))
      .addWidget(checker('WORDY', 'Pressure, bait and requests for secrets'))
      .addWidget(checker('FILO', 'Risky or locked attachments'))
      .addWidget(checker('MEMO', "This sender's history with you")))
    .addSection(CardService.newCardSection().addWidget(CardService.newTextParagraph().setText(
      color('Read-only: IRIS never sends, moves or deletes email.', DIM))))
    .build();
}

const color = (text, c) => `<font color="${c}">${text}</font>`;
// a checker's mascot, and its name in bold in its own color
const face = (name) => CardService.newIconImage().setIconUrl(CREW[name].face).setImageCropType(CardService.ImageCropType.CIRCLE);
const badge = (name) => `<b>${color(name, CREW[name].color)}</b>`;
const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The animated gauge, the verdict, and one line per checker that found something. */
function resultCard({ verdict, score, findings, where }) {
  const section = CardService.newCardSection()
    .addWidget(statusLine(where === 'AWS'))
    .addWidget(CardService.newImage().setImageUrl(meterGif(score)).setAltText(`Risk score ${score} of 100`))
    .addWidget(CardService.newDecoratedText()
      .setText(`<b>${color(verdict, COLORS[verdict])}</b>`)
      .setBottomLabel(`risk score ${score} / 100`));
  const hits = [...new Set(findings.map((f) => f.checker))];
  if (!hits.length) section.addWidget(CardService.newTextParagraph().setText(color('All five checkers found nothing suspicious', DIM)));
  for (const name of hits) {
    const own = findings.filter((f) => f.checker === name);
    const crit = own.some((f) => f.critical);
    const points = crit ? color('CRITICAL', COLORS.PHISHING) : color('+' + own.reduce((s, f) => s + f.points, 0), DIM);
    section.addWidget(CardService.newDecoratedText()
      .setStartIcon(face(name))
      .setText(`${badge(name)}  ${points}<br>${own.map((f) => escapeHtml(f.text)).join('<br>')}`)
      .setWrapText(true));
  }
  return CardService.newCardBuilder().addSection(section).setDisplayStyle(CardService.DisplayStyle.REPLACE).build();
}
