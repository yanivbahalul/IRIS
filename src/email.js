/** Turns a raw email into an Email object. It finds things, it does not judge them. */

function newEmail() {
  return {
    id: '', sender: '', displayName: '', replyTo: '', to: '(not read)', subject: '', date: '', body: '', html: '', authResults: '',
    links: [], attachments: [], files: [], invisibleSplits: 0, mixedWords: [],
  };
}

// --- bytes and text ---
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64ToBytes(s) {
  const clean64 = String(s).replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean64.length * 3) / 4));
  let n = 0, bits = 0, acc = 0;
  for (const c of clean64) {
    acc = (acc << 6) | B64.indexOf(c);
    bits += 6;
    if (bits >= 8) { bits -= 8; out[n++] = (acc >> bits) & 0xff; }
  }
  return out.subarray(0, n);
}

function qpToBytes(s) {
  const out = [];
  s = String(s).replace(/=\r?\n/g, '');
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(s.substr(i + 1, 2))) { out.push(parseInt(s.substr(i + 1, 2), 16)); i += 2; }
    else pushChar(out, s[i]);
  }
  return Uint8Array.from(out);
}

function pushChar(out, ch) {
  const c = ch.codePointAt(0);
  if (c < 256) out.push(c);
  else for (const b of utf8Bytes(ch)) out.push(b);
}

function utf8Bytes(s) {
  const out = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

/** Raw text keeps one byte per character (latin1); text that is already Unicode is turned back into UTF-8 bytes. */
function bytesOf(s) {
  const out = [];
  for (const ch of String(s)) pushChar(out, ch);
  return Uint8Array.from(out);
}

/** Bytes -> text in the given charset. A broken or made-up charset must not stop the scan. */
function decodeBytes(bytes, charset) {
  try {
    return PLATFORM.decode(bytes, (charset || 'utf-8').toLowerCase().replace(/^["']|["']$/g, ''));
  } catch (e) {
    return PLATFORM.decode(bytes, 'utf-8');
  }
}

function latin1(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return s;
}

// --- headers ---
/** =?UTF-8?B?...?= and =?utf-8?Q?...?= -> text. */
function decodeWords(value) {
  value = String(value || '');
  if (/[\u0080-ÿ]/.test(value) && !/[^\u0000-ÿ]/.test(value)) {
    const raw = bytesOf(value);
    const utf = decodeBytes(raw, 'utf-8');
    value = utf.includes('�') ? value : utf;
  }
  return value.replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, '$1').replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (all, charset, enc, text) => {
    try {
      const bytes = enc.toLowerCase() === 'b' ? base64ToBytes(text) : qpToBytes(text.replace(/_/g, ' '));
      return decodeBytes(bytes, charset.split('*')[0]);
    } catch (e) {
      return all;
    }
  });
}

function parseHeaders(text) {
  const headers = [];
  for (const line of text.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) headers.push([line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim()]);
  }
  return headers;
}

function headerOf(headers, name) {
  const h = headers.find(([k]) => k === name);
  return h ? h[1] : '';
}

function paramsOf(value) {
  const params = {};
  const re = /;\s*([^=;\s]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]*))/g;
  let m;
  while ((m = re.exec(value))) {
    let key = m[1].toLowerCase();
    let v = (m[2] !== undefined ? m[2] : m[3] || '').trim();
    const star = key.endsWith('*');
    key = key.replace(/\*(\d+)?\*?$/, '').replace(/\*$/, '');
    if (star) {
      const parts = /^([^']*)'[^']*'(.*)$/.exec(v);
      try { v = parts ? decodeBytes(qpToBytes(parts[2].replace(/%([0-9a-f]{2})/gi, '=$1')), parts[1] || 'utf-8') : decodeURIComponent(v); } catch (e) { /* keep v */ }
    }
    params[key] = params[key] && /\*\d/.test(m[1]) ? params[key] + v : v;
  }
  return params;
}

/** "Name" <x@y.com> -> ['Name', 'x@y.com'] */
function parseAddress(line) {
  line = String(line || '').trim();
  const angled = /^(.*?)<([^<>]*)>\s*$/.exec(line);
  if (angled) return [angled[1].replace(/\\?"/g, '').replace(/^[\s,_;:]+|[\s,_;:]+$/g, ''), angled[2].trim()];
  const bare = /^([^\s<>(),;"]+@[^\s<>(),;"]+)\s*(?:\((.*)\))?$/.exec(line);
  if (bare) return [bare[2] || '', bare[1]];
  return [line.replace(/^"|"$/g, ''), ''];
}

// --- MIME ---
/** -> { headers, parts: [{ type, charset, name, bytes, text }] } with every leaf part, also inside attached emails. */
function parseMime(raw) {
  const split = /\r?\n\r?\n/.exec(raw);
  const head = split ? raw.slice(0, split.index) : raw;
  const body = split ? raw.slice(split.index + split[0].length) : '';
  const headers = parseHeaders(head);
  const parts = [];
  walkPart(headers, body, parts, 0);
  return { headers, parts };
}

function walkPart(headers, body, parts, depth) {
  const ctypeLine = headerOf(headers, 'content-type') || 'text/plain';
  const type = ctypeLine.split(';')[0].trim().toLowerCase() || 'text/plain';
  const params = paramsOf(ctypeLine);
  if (depth < 20 && type.startsWith('multipart/') && params.boundary) {
    const sep = '--' + params.boundary;
    const chunks = body.split(sep).slice(1);
    for (const chunk of chunks) {
      if (chunk.startsWith('--')) break;
      const piece = chunk.replace(/^[ \t]*\r?\n/, '');
      const at = /\r?\n\r?\n/.exec(piece);
      const sub = at ? piece.slice(0, at.index) : piece;
      walkPart(parseHeaders(at ? sub : ''), at ? piece.slice(at.index + at[0].length) : piece, parts, depth + 1);
    }
    return;
  }
  if (depth < 20 && type === 'message/rfc822') {
    const inner = parseMime(body);
    parts.push(...inner.parts);
    return;
  }
  const encoding = (headerOf(headers, 'content-transfer-encoding') || '').toLowerCase().trim();
  const bytes = encoding === 'base64' ? base64ToBytes(body) : encoding === 'quoted-printable' ? qpToBytes(body) : bytesOf(body);
  const disposition = headerOf(headers, 'content-disposition');
  const name = decodeWords(paramsOf(disposition).filename || params.name || '');
  parts.push({ type, charset: params.charset || '', name, bytes });
}

// --- forwards, quotes, links ---
const BARE_URL = /https?:\/\/[^\s"'<>]+/g;
const FORWARD = /-{5,}\s*(?:Forwarded message|Original Message|הודעה שהועברה|הודעה מקורית)\s*-{5,}|Begin forwarded message:/i;
const FWD_FROM = /^\s*(?:From|מאת|De|Von)\s*:\s*(.+)$/m;
const FWD_SUBJECT = /^\s*(?:Subject|נושא)\s*:\s*(.*)$/m;

/** Judge the original email, not the friend who forwarded it. */
function unwrapForward(mail) {
  if (/^\s*(?:re|השב|תשובה)\s*:/i.test(mail.subject)) return;
  const blocks = mail.body.split(new RegExp(FORWARD.source, 'gi'));
  if (blocks.length < 2) return;
  const inner = blocks[blocks.length - 1];
  const sender = FWD_FROM.exec(inner);
  if (!sender) return;
  const senderEnd = sender.index + sender[0].length;
  const headEnd = inner.indexOf('\n\n', senderEnd);
  const head = inner.slice(0, headEnd > 0 ? headEnd : senderEnd);
  let [name, address] = parseAddress(sender[1].trim());
  // 'From: Facebook <>' is a sender with an empty address: judge that, not the person who forwarded it.
  // A name with no brackets at all (Outlook inside a company) is left alone.
  if (!address.includes('@')) {
    if (!/<\s*>/.test(sender[1])) return;
    name = sender[1].replace(/<\s*>/, '').replace(/^[\s"']+|[\s"',]+$/g, '');
    address = '';
  }
  mail.sender = address.toLowerCase();
  mail.displayName = name;
  const subject = FWD_SUBJECT.exec(head);
  if (subject) mail.subject = subject[1].trim();
  mail.body = inner.slice(head.length).trim();
  mail.replyTo = '';
  const to = /^\s*(?:To|אל)\s*:\s*(.*)$/m.exec(head);
  mail.to = to ? to[1].trim() : '(not shown)';
  mail.authResults = '';
}

/** google.com/url?q=https://evil.top -> https://evil.top (a trusted site used as a bounce). */
function innerUrl(url) {
  for (const pair of parseUrl(url).query.split('&')) {
    const raw = pair.slice(pair.indexOf('=') + 1);
    let value;
    try { value = decodeURIComponent(raw.replace(/\+/g, ' ')); } catch (e) { value = raw; }
    if (pair.includes('=') && /^https?:\/\//.test(value)) return value;
  }
  return '';
}

/** shortcut: links in a PDF are read from its raw bytes, so links inside compressed parts are missed; parse the PDF if that matters. */
function linksFromPdf(bytes) {
  return [...new Set((latin1(bytes).match(/\/URI\s*\((https?:[^)\s]+)\)/g) || []).map((s) => s.replace(/^\/URI\s*\(|\)$/g, '')))];
}

/** Build the Email from a raw message (Node: the .eml file; Gmail: the open message). */
function parseEmail(raw) {
  const { headers, parts } = parseMime(String(raw || ''));
  const fromLine = decodeWords(headerOf(headers, 'from'));
  let [displayName, sender] = parseAddress(fromLine);
  if (!sender.includes('@')) {
    const inside = /<([^<>@\s]+@[^<>\s]+)>\s*$/.exec(fromLine) || /([^\s<>,"]+@[^\s<>,"]+)/.exec(fromLine);
    if (inside) {
      sender = inside[1];
      displayName = fromLine.slice(0, fromLine.indexOf(inside[0])).replace(/^[\s,_<"]+|[\s,_<"]+$/g, '');
    } else sender = '';
  }
  const rawSubject = decodeWords(headerOf(headers, 'subject'));
  const mail = newEmail();
  Object.assign(mail, {
    id: (headerOf(headers, 'message-id') || '').trim(),
    sender: clean(sender).toLowerCase(),
    displayName,
    replyTo: parseAddress(decodeWords(headerOf(headers, 'reply-to')))[1].toLowerCase(),
    to: decodeWords(headerOf(headers, 'to')),
    subject: clean(rawSubject),
    date: headerOf(headers, 'date'),
    authResults: decodeWords(headerOf(headers, 'authentication-results')),
  });

  const htmlParts = [];
  const textParts = [];
  for (const p of parts) {
    if (p.name || p.type.startsWith('image/')) {
      const name = p.name || 'inline-image';
      mail.attachments.push(name);
      mail.files.push({ name, data: p.bytes, contentType: p.type });
    } else if (p.type === 'text/html') htmlParts.push(decodeBytes(p.bytes, p.charset));
    else if (p.type === 'text/plain') textParts.push(decodeBytes(p.bytes, p.charset));
  }
  return finishEmail(mail, rawSubject, textParts, htmlParts);
}

/** Shared last step: read the HTML like a person, undo tricks, unwrap a forward, collect every link. */
function finishEmail(mail, rawSubject, textParts, htmlParts) {
  mail.html = htmlParts.join('\n');
  const shown = readHtml(mail.html);
  // both parts: attackers hide the scam in one of them
  const rawBody = [...textParts, shown.text].join('\n');
  // the sender's name too: 'Ꮇicrosoft' with a Cherokee Ꮇ and hidden characters inside
  const visible = `${mail.displayName} ${rawSubject} ${rawBody}`;
  mail.invisibleSplits = hiddenSplits(visible);
  mail.mixedWords = mixedWords(visible);
  mail.body = clean(rawBody);
  unwrapForward(mail);

  const seen = new Set();
  const add = (url, text = '', source = 'body') => {
    url = clean(unescapeHtml(url));
    if (seen.has(url) || !/^https?:\/\//i.test(url)) return;
    seen.add(url);
    mail.links.push({ url, text, source });
    const inside = innerUrl(url);
    if (inside) add(inside, '', `redirect via ${hostOf(url)}`);
  };
  for (const [url, text] of shown.links) add(url, clean(text));
  for (const url of mail.body.match(BARE_URL) || []) add(url);
  for (const f of mail.files) {
    if (f.name.toLowerCase().endsWith('.pdf') || f.contentType === 'application/pdf') {
      for (const url of linksFromPdf(f.data)) add(url, '', `PDF ${f.name}`);
    }
  }
  return mail;
}
