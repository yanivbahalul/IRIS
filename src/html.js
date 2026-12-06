/** Read an HTML email the way a person sees it: the visible text and the links. Text hidden by inline CSS is skipped. */
const HIDDEN_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?:\.0*)?(?:px|pt|em|rem|%)?\s*(?:;|!|$)|opacity\s*:\s*0(?:\.0*)?\s*(?:;|!|$)|max-height\s*:\s*0(?:px)?\s*(?:;|!|$)/i;
const SKIP = new Set(['style', 'script', 'head', 'title', 'template', 'noscript']);
const RAW_TEXT = new Set(['style', 'script']);
const BLOCK = new Set(['p', 'div', 'tr', 'td', 'th', 'li', 'ul', 'ol', 'table', 'section', 'blockquote', 'h1', 'h2', 'h3', 'h4',
  'h5', 'h6', 'article', 'header', 'footer', 'center', 'hr', 'pre']);
const VOID = new Set(['br', 'img', 'input', 'meta', 'link', 'hr', 'area', 'base', 'col', 'embed', 'source', 'track', 'wbr']);

// shortcut: the common named entities only; add the full HTML5 table if real mail needs more
const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™', hellip: '…',
  mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', euro: '€', pound: '£',
  zwnj: '‌', zwj: '‍', shy: '­', lrm: '‎', rlm: '‏', times: '×', laquo: '«', raquo: '»',
};

function unescapeHtml(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);?/gi, (all, code) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    }
    const named = ENTITIES[code.toLowerCase()];
    return named !== undefined ? named : all;
  });
}

function attributesOf(text) {
  const attrs = {};
  const re = /([^\s=\/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  while ((m = re.exec(text))) {
    const value = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4];
    attrs[m[1].toLowerCase()] = value === undefined ? '' : unescapeHtml(value);
  }
  return attrs;
}

/** -> { text: visible text, links: [[href, link text], ...] } */
function readHtml(html) {
  const out = [];
  const links = [];
  const stack = [];
  let openLink = null;
  const hidden = () => stack.some((s) => s[1]);
  const token = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<\?[^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+|<)/g;
  let m;
  html = String(html || '');
  try {
    while ((m = token.exec(html))) {
      if (m[4] !== undefined) {
        if (hidden()) continue;
        const data = unescapeHtml(m[4]);
        out.push(data);
        if (openLink) openLink[1].push(data);
        continue;
      }
      if (!m[2]) continue;
      const tag = m[2].toLowerCase();
      if (m[1]) {
        if (tag === 'a') openLink = null;
        if (BLOCK.has(tag)) out.push('\n');
        for (let i = stack.length - 1; i >= 0; i--) if (stack[i][0] === tag) { stack.length = i; break; }
        continue;
      }
      const attrs = attributesOf(m[3]);
      const selfClosing = /\/\s*$/.test(m[3]);
      if (BLOCK.has(tag) || tag === 'br') out.push('\n');
      if (selfClosing) continue;
      if (tag === 'a' && attrs.href) {
        openLink = [attrs.href, []];
        links.push(openLink);
      }
      if (RAW_TEXT.has(tag)) {
        const end = html.toLowerCase().indexOf('</' + tag, token.lastIndex);
        token.lastIndex = end < 0 ? html.length : end;
        continue;
      }
      if (!VOID.has(tag)) stack.push([tag, SKIP.has(tag) || 'hidden' in attrs || HIDDEN_STYLE.test(attrs.style || '')]);
    }
  } catch (e) {
    // a broken page must not stop the scan: keep what was read so far
  }
  return { text: out.join(''), links: links.map(([href, t]) => [href, t.join('').replace(/\s+/g, ' ').trim()]) };
}
