// Turns the single-file Vite build into an artifact page body (no doctype/html/head/body wrapper).
const fs = require('fs');
const src = fs.readFileSync('dist/index.html', 'utf8');
const head = (src.match(/<head>([\s\S]*?)<\/head>/) || [])[1] || '';
const body = (src.match(/<body>([\s\S]*?)<\/body>/) || [])[1] || '';
const title = (head.match(/<title>[\s\S]*?<\/title>/) || ['<title>ThemeSim</title>'])[0];
const links = head.match(/<link[^>]*>/g) || [];
const styles = head.match(/<style[\s\S]*?<\/style>/g) || [];
const scripts = head.match(/<script[\s\S]*?<\/script>/g) || [];
const out = [title, ...links, ...styles, body.trim(), ...scripts].join('\n');
fs.writeFileSync('dist/artifact.html', out);
console.log('artifact.html', (out.length / 1024).toFixed(0) + ' KB', 'scripts', scripts.length, 'styles', styles.length);
