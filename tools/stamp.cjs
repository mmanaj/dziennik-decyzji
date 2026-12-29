// Nadaje wersję: node tools/stamp.cjs. Z --check tylko sprawdza, czy numer jest aktualny.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..');
const files = ['index.html', 'app.css', ...fs.readdirSync(root).filter(f => f.endsWith('.js')).sort()];
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const stamp = (text, v) => text
  .replace(/((?:from ')\.\/[\w-]+\.js|(?:src|href)="[\w-]+\.(?:js|css))(?:\?v=\w+)?(['"])/g, `$1${v ? '?v=' + v : ''}$2`)
  .replace(/const VERSION = '\w+';/, `const VERSION = '${v || 'dev'}';`);
const hash = crypto.createHash('sha256');
for (const f of files) hash.update(f).update(stamp(read(f), ''));
const version = hash.digest('hex').slice(0, 10);
const current = files.every(f => stamp(read(f), version) === read(f)) &&
  fs.existsSync(path.join(root, 'version.txt')) && read('version.txt').trim() === version;
if (process.argv.includes('--check')) {
  console.log(current ? `Wersja ${version} jest aktualna.` : 'Uruchom: node tools/stamp.cjs');
  process.exit(current ? 0 : 1);
}
for (const f of files) fs.writeFileSync(path.join(root, f), stamp(read(f), version));
fs.writeFileSync(path.join(root, 'version.txt'), version + '\n');
console.log('Wersja ' + version);
