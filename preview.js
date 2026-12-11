// Página do link publicado: carrega o modelo exatamente como um app externo faria.
import { engineFor } from './engines/index.js';
import { createTester } from './tester.js';
import { classColors } from './results.js';
import { el } from './cards.js';

const $ = selector => document.querySelector(selector);
const base = new URL('./', location.href).href;
$('#url').textContent = base;

const status = $('#status');
const report = message => {
  status.textContent = message || '';
  status.hidden = !message;
};

try {
  const response = await fetch(`${base}metadata.json`, { cache: 'no-store' });
  if (!response.ok) throw new Error('Model not found.');
  const engine = engineFor(await response.json());
  let target = null;
  const tester = createTester({ root: $('#tester'), getTarget: () => target, notify: report, waitingMessage: 'Loading the model…' });
  const model = await engine.open(base);
  target = { engine, model };
  tester.update();

  const names = $('#classNames');
  names.replaceChildren(...model.labels.map((label, index) => {
    const { color, background } = classColors(index);
    return el('span', { className: 'published-class', textContent: label, style: `color: ${color}; background: ${background}` });
  }));
  names.hidden = false;
} catch (error) {
  console.error(error);
  $('#tester').hidden = true; // sem modelo, some também o "Loading the model…"
  report(`The model could not be loaded: ${error.message || error}`);
}
