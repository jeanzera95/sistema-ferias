// Gera a versão de demonstração (pasta docs/) para o GitHub Pages.
// Rode com:  npm run demo   (sempre que mudar algo em public/)
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..');
const destino = path.join(raiz, 'docs');
fs.rmSync(destino, { recursive: true, force: true });
fs.mkdirSync(destino);

fs.copyFileSync(path.join(raiz, 'public', 'app.js'), path.join(destino, 'app.js'));
fs.copyFileSync(path.join(__dirname, 'api-demo.js'), path.join(destino, 'api-demo.js'));
fs.writeFileSync(
  path.join(destino, 'style.css'),
  fs.readFileSync(path.join(raiz, 'public', 'style.css'), 'utf8') + fs.readFileSync(path.join(__dirname, 'demo.css'), 'utf8')
);

const html = fs.readFileSync(path.join(raiz, 'public', 'index.html'), 'utf8');
const marca = '<script src="app.js"></script>';
if (!html.includes(marca)) throw new Error('Não achei a tag do app.js em public/index.html');
fs.writeFileSync(
  path.join(destino, 'index.html'),
  html.replace('<title>Sistema de Férias</title>', '<title>Sistema de Férias · Demonstração</title>')
      .replace(marca, '<script src="api-demo.js"></script>\n  ' + marca)
);
fs.writeFileSync(path.join(destino, '.nojekyll'), '');
console.log('Demonstração gerada em docs/');
