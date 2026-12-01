// Копіює спільний веб-інтерфейс (../index.html, css, js, icon.svg) у www/ для Android
// і підключає ядро Capacitor перед рештою скриптів.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const www = join(here, '..', 'www');

rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });
for (const f of ['index.html', 'icon.svg', 'css', 'js']) cpSync(join(root, f), join(www, f), { recursive: true });
cpSync(join(here, '..', 'node_modules/@capacitor/core/dist/capacitor.js'), join(www, 'js/capacitor.js'));

const htmlPath = join(www, 'index.html');
const html = readFileSync(htmlPath, 'utf8');
const marker = '<script src="js/config.js"></script>';
if (!html.includes(marker)) throw new Error('index.html: не знайдено ' + marker);
writeFileSync(htmlPath, html.replace(marker, '<script src="js/capacitor.js"></script>\n  ' + marker));
console.log('web → www: готово');
