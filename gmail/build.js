#!/usr/bin/env node
/** Packs the add-on into gmail/dist: Code.gs (the shared src/ code + this folder), Lists.gs and appsscript.json. */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'dist');
const lists = path.join(__dirname, 'data.js');
if (!fs.existsSync(lists)) {
  console.error('gmail/data.js is missing: run  node data/update_lists.js  first');
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });

const parts = [...require('../src/files.json').map((f) => path.join(ROOT, 'src', f)), path.join(__dirname, 'art.js'), path.join(ROOT, 'ui', 'faces.js'), path.join(__dirname, 'addon.js')];
const code = parts.map((f) => `// ---- ${path.relative(ROOT, f)} ----\n${fs.readFileSync(f, 'utf8')}`).join('\n');
fs.writeFileSync(path.join(OUT, 'Code.gs'), code);
fs.copyFileSync(lists, path.join(OUT, 'Lists.gs'));
fs.copyFileSync(path.join(__dirname, 'appsscript.json'), path.join(OUT, 'appsscript.json'));
console.log('gmail/dist: Code.gs, Lists.gs, appsscript.json');
