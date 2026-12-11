// Tela "New Project": abrir arquivo de projeto e escolher o tipo (Image, Audio, Pose).
const $ = selector => document.querySelector(selector);

const TYPES = [
  { id: 'image', title: 'Image Project', text: 'Teach based on images, from files or your webcam.' },
  { id: 'audio', title: 'Audio Project', text: 'Teach based on one-second-long sounds, from files or your microphone.' },
  { id: 'pose', title: 'Pose Project', text: 'Teach based on images, from files or your webcam.' },
];

// Ilustrações próprias (conteúdo fixo): três quadros por tipo, como a faixa de exemplos do TM.
const tile = (background, content) =>
  `<svg viewBox="0 0 110 110" aria-hidden="true"><rect width="110" height="110" fill="${background}"/>${content}</svg>`;

const object = (shape, color) => ({
  mug: `<rect x="34" y="42" width="34" height="40" rx="5" fill="${color}"/><path d="M68 52h6a8 8 0 0 1 0 16h-6" stroke="${color}" stroke-width="5" fill="none"/>`,
  ball: `<circle cx="55" cy="60" r="24" fill="${color}"/><path d="M33 52q22 12 44 0M40 78q15-20 30 0" stroke="#fff" stroke-width="3" fill="none"/>`,
  plant: `<path d="M42 70h26l-4 20H46z" fill="#a0522d"/><path d="M55 70V44M55 54q-14-2-16-16 14 0 16 16M55 48q12-4 16-16-14 0-16 16" stroke="${color}" stroke-width="4" fill="${color}"/>`,
})[shape];

const spectrogram = seed => {
  let bars = '';
  for (let x = 0; x < 110; x += 5) {
    const h = 20 + ((x * seed) % 60);
    bars += `<rect x="${x}" y="${110 - h}" width="4" height="${h}" fill="#4f79c9" opacity=".75"/>`
      + `<rect x="${x}" y="${110 - h / 2}" width="4" height="${h / 4}" fill="#f2a679"/>`;
  }
  return bars;
};

const skeleton = (leftArm, rightArm) => `<g stroke="#1967d2" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none">
<path d="M55 40v28M55 68 45 94M55 68l10 26"/><path d="${leftArm}"/><path d="${rightArm}"/></g>
<circle cx="55" cy="28" r="9" fill="#fbbc04"/>`;

const ART = {
  image: [tile('#fde7c8', object('mug', '#1967d2')), tile('#d7ecd9', object('ball', '#ea4335')), tile('#e3dcf3', object('plant', '#34a853'))],
  audio: [tile('#1b2440', spectrogram(7)), tile('#1b2440', spectrogram(13)), tile('#1b2440', spectrogram(3))],
  pose: [tile('#dfe9f5', skeleton('M55 46 40 58 36 72', 'M55 46 70 58 74 72')),
    tile('#dfe9f5', skeleton('M55 46 38 40 30 26', 'M55 46 72 40 80 26')),
    tile('#dfe9f5', skeleton('M55 46 36 46 20 46', 'M55 46 70 58 74 72'))],
};

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

let rendered = false;

export function renderHome({ onCreate, onOpenFile }) {
  if (rendered) return;
  rendered = true;

  const dialog = $('#imageModelDialog');
  $('#typeList').replaceChildren(...TYPES.map(type => {
    const art = el('span', { className: 'art' });
    art.innerHTML = ART[type.id].join('');
    const card = el('button', { className: 'type-card' }, art,
      el('h3', { textContent: type.title }), el('p', { textContent: type.text }));
    card.onclick = () => type.id === 'image' ? dialog.showModal() : onCreate(type.id);
    return card;
  }));

  $('#standardImageModel').onclick = () => {
    dialog.close();
    onCreate('image');
  };

  const input = $('#projectFile');
  $('#openFileButton').onclick = () => input.click();
  input.onchange = () => {
    const [file] = input.files;
    input.value = '';
    if (file) onOpenFile(file);
  };
}
