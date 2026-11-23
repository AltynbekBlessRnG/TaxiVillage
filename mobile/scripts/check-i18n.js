/**
 * Every Russian phrase passed to t() must have a Kazakh line in
 * src/i18n/kk.ts. Run: npm run i18n:check
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const kkSource = fs.readFileSync(path.join(root, 'src/i18n/kk.ts'), 'utf8');
const translated = new Set([...kkSource.matchAll(/^ {2}(".*?"):/gm)].map((m) => JSON.parse(m[1])));
// Names a language uses for itself, shown as is in both.
const sameInBoth = new Set(['Русский', 'Қазақша', 'РУС', 'ҚАЗ', 'Жүк']);

const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.tsx?$/.test(entry.name)) files.push(full);
  }
};
walk(path.join(root, 'src'));
files.push(path.join(root, 'App.tsx'));

const missing = [];
for (const file of files) {
  const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(sf) === 't' && node.arguments[0]) {
      const arg = node.arguments[0];
      if ((ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) && /[А-Яа-яЁё]/.test(arg.text)) {
        if (!translated.has(arg.text) && !sameInBoth.has(arg.text)) {
          missing.push(`${path.relative(root, file)}: ${JSON.stringify(arg.text)}`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

if (missing.length) {
  console.error(`No Kazakh for ${missing.length} phrase(s):\n${missing.join('\n')}`);
  process.exit(1);
}
console.log(`All ${translated.size} phrases have Kazakh.`);
