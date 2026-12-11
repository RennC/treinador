// Cartões de classe como no Teachable Machine: nome com lápis, menu ⋮, "Add … Samples:",
// botões "Webcam"/"Upload" (imagem e pose) ou "Mic" (áudio), contagem e grade de miniaturas.
import { thumbnail } from './engines/audio.js';
import { captureControls } from './capture-panel.js';
import { micControls } from './mic-panel.js';
import { icon } from './icons.js';
import { makeZip } from './zip.js';
import { safeFileName, saveBlob, jpegBytes } from './download.js';

const MAX_SAMPLES = 500;
const NOUNS = { image: 'Image', pose: 'Pose', audio: 'Audio' };

export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function mediaError(error, device = 'camera') {
  const mic = device === 'microphone';
  const name = mic ? 'microphone' : 'webcam';
  if (error?.name === 'NotAllowedError') return `Access to your ${name} was blocked. Allow it in your browser’s site settings and try again.`;
  if (error?.name === 'NotFoundError') return `No ${name} was found on this device.`;
  if (error?.name === 'NotReadableError') return `Could not start your ${name}. Another app may be using it.`;
  return error?.message || `Could not open your ${name}.`;
}

// Um menu ⋮ aberto por vez; clicar fora ou Esc fecha.
const closeMenus = except => {
  for (const menu of document.querySelectorAll('.class-menu:not([hidden])')) {
    if (menu !== except) {
      menu.hidden = true;
      menu.previousElementSibling?.setAttribute('aria-expanded', 'false');
    }
  }
};
document.addEventListener('click', event => {
  if (!event.target.closest('.class-menu, .more-button')) closeMenus();
  if (!event.target.closest('.help-button')) closeHelp();
});
// No toque, o botão de apagar de uma miniatura some ao tocar em outro lugar.
document.addEventListener('pointerdown', event => {
  for (const thumb of document.querySelectorAll('.thumb.armed')) {
    if (!thumb.contains(event.target)) thumb.classList.remove('armed');
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    closeMenus();
    closeHelp();
  }
});
const closeHelp = () => {
  for (const tip of document.querySelectorAll('.help-tip:not([hidden])')) tip.hidden = true;
};

// Orientação do "?" ao lado de "Background Noise" (no TM, um balão com a mesma ideia).
const NOISE_HELP = 'Record the background noise of your room here, without the sounds of your other classes. '
  + 'This teaches your model what silence and noise sound like, so it can tell them apart from your classes.';

// ---------- Cartão ----------

/**
 * context: { engine, project, notify, changed(), renamed(cls), remove(cls) → removida?, beforeCapture() }
 */
export function classCard(cls, context) {
  const { engine, project, notify } = context;
  const audio = engine.media === 'microphone';
  const noise = audio && project.classes.indexOf(cls) === 0;
  const maximum = engine.maxSamples ?? MAX_SAMPLES;
  const noun = NOUNS[engine.id] ?? 'Image';

  const card = el('article', { className: 'class-card' });
  const body = el('div', { className: 'class-body' });

  // ---------- Amostras ----------
  const count = el('p', { className: 'sample-count' });
  count.setAttribute('aria-live', 'polite');
  const thumbs = el('div', { className: audio ? 'thumbs audio' : 'thumbs' });

  const updateCount = () => {
    const total = cls.samples.length;
    count.textContent = `${total} ${noun} Sample${total === 1 ? '' : 's'}`;
    body.classList.toggle('has-samples', total > 0);
  };

  const removeThumb = thumb => {
    cls.samples.splice([...thumbs.children].indexOf(thumb), 1);
    thumb.remove();
    updateCount();
    context.changed();
  };

  const addThumb = sample => {
    const src = audio ? thumbnail(sample) : sample.view ?? sample;
    const remove = el('button', { className: 'delete-sample', type: 'button', ariaLabel: 'Delete sample', title: 'Delete sample' }, icon('delete'));
    const thumb = el('div', { className: 'thumb' }, el('img', { src, alt: '', draggable: false }), remove);
    remove.onclick = () => removeThumb(thumb);
    // Mouse: o botão de apagar aparece ao passar por cima. Toque: aparece depois de segurar.
    let timer = null;
    thumb.onpointerdown = event => {
      if (event.pointerType === 'mouse' || event.target === remove) return;
      timer = setTimeout(() => {
        for (const other of thumbs.querySelectorAll('.armed')) other.classList.remove('armed');
        thumb.classList.add('armed');
      }, 450);
    };
    thumb.onpointerup = thumb.onpointercancel = thumb.onpointerleave = () => clearTimeout(timer);
    thumb.oncontextmenu = event => event.preventDefault();
    thumbs.append(thumb);
  };

  const addSample = sample => {
    if (cls.samples.length >= maximum) {
      notify(`Each class can have up to ${maximum} samples.`);
      return false;
    }
    cls.samples.push(sample);
    addThumb(sample);
    updateCount();
    context.changed();
    thumbs.scrollLeft = thumbs.scrollWidth;
    thumbs.scrollTop = thumbs.scrollHeight;
    return true;
  };

  // ---------- Coleta ----------
  const slot = el('div', { className: 'panel-slot' });
  const show = panel => {
    slot.replaceChildren(...(panel ? [panel] : []));
    body.classList.toggle('capturing', Boolean(panel));
  };
  // O "Upload" de áudio fica de fora: exigiria recriar os espectrogramas do speech-commands a partir de arquivos.
  const controls = audio
    ? micControls({ context, cls, noise, addSample, show })
    : captureControls({ context, addSample, show });

  // No áudio, como no TM, o mínimo aparece no rótulo: "(20 minimum)" no ruído e "(8 minimum)" nas demais.
  const minimum = audio ? ` (${engine.minimum(project.classes.indexOf(cls))} minimum)` : '';
  const addLabel = el('p', { className: 'add-label', textContent: `Add ${noun} Samples${minimum}:` });
  body.append(slot, addLabel, el('div', { className: 'add-buttons' }, ...controls.buttons),
    ...(controls.panels ?? []), count, thumbs);

  // ---------- Cabeçalho: nome, lápis e menu ⋮ ----------
  const name = el('input', {
    className: 'class-name', value: cls.name, maxLength: 60, readOnly: noise,
    ariaLabel: 'Class name', spellcheck: false,
  });
  const fit = () => { name.size = Math.max(4, name.value.length + 1); };
  let before = cls.name;
  name.onfocus = () => { before = cls.name; };
  name.oninput = () => {
    cls.name = name.value;
    fit();
    context.renamed(cls);
  };
  name.onkeydown = event => {
    if (event.key === 'Enter') name.blur();
    if (event.key === 'Escape') {
      name.value = before;
      name.oninput();
      name.blur();
    }
  };
  name.onblur = () => {
    // Nome vazio volta ao anterior.
    if (!name.value.trim()) {
      name.value = before;
      name.oninput();
    }
  };
  fit();
  const pencil = el('button', {
    className: 'icon-button pencil', type: 'button', ariaLabel: 'Rename class', title: 'Rename class',
    onclick: () => { name.focus(); name.select(); },
  }, icon('pencil'));

  const item = (text, onclick) => el('button', { type: 'button', role: 'menuitem', textContent: text, onclick: () => { closeMenus(); onclick(); } });
  // O painel só fecha se a pessoa confirmar a exclusão.
  const deleteItem = item('Delete Class', () => {
    if (context.remove(cls)) controls.close?.();
  });
  const toggleItem = item('Disable Class', () => {
    cls.disabled = !cls.disabled;
    if (cls.disabled) controls.close?.();
    applyDisabled();
    context.changed();
  });
  const clearItem = item('Remove All Samples', () => {
    const total = cls.samples.length;
    if (!total || !confirm(`Remove all ${total} samples from “${cls.name}”?`)) return;
    cls.samples.length = 0;
    thumbs.replaceChildren();
    updateCount();
    context.changed();
  });
  // ZIP com um JPG por amostra (na pose, a foto sem o esqueleto). Áudio: amostras são espectrogramas,
  // que não viram um arquivo de som; o item fica desabilitado, com o motivo na dica.
  const downloadItem = item('Download Samples', async () => {
    const base = safeFileName(cls.name) || 'class';
    try {
      const files = [];
      for (const [index, sample] of cls.samples.entries()) {
        files.push({ name: `${base}-${index + 1}.jpg`, data: await jpegBytes(sample.image ?? sample) });
      }
      saveBlob(makeZip(files), `${base}-samples.zip`);
    } catch (error) {
      context.notify(`Could not download the samples. (${error.message || error})`);
    }
  });
  if (audio) downloadItem.title = 'Audio samples cannot be downloaded in this version.';
  const menu = el('div', { className: 'class-menu', role: 'menu', hidden: true },
    deleteItem, toggleItem, clearItem, downloadItem);
  const more = el('button', {
    className: 'icon-button more-button', type: 'button', ariaLabel: 'Class options', title: 'Options',
    onclick: () => {
      const opening = menu.hidden;
      closeMenus(menu);
      // "Background Noise" é obrigatória no áudio: não pode ser apagada nem desabilitada
      // (se já veio desabilitada de um arquivo, ainda dá para habilitar).
      deleteItem.disabled = noise;
      toggleItem.disabled = noise && !cls.disabled;
      toggleItem.textContent = cls.disabled ? 'Enable Class' : 'Disable Class';
      clearItem.disabled = !cls.samples.length;
      downloadItem.disabled = audio || !cls.samples.length;
      menu.hidden = !opening;
      more.setAttribute('aria-expanded', String(opening));
    },
  }, icon('more'));
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', 'false');

  const head = el('header', { className: 'class-head' }, name);
  if (noise) {
    // "Background Noise" não se renomeia: no lugar do lápis, o "?" com a orientação do TM.
    const tip = el('p', { className: 'help-tip', role: 'tooltip', hidden: true, textContent: NOISE_HELP });
    const help = el('button', {
      className: 'icon-button help-button', type: 'button', ariaLabel: 'About Background Noise',
      onclick: () => { tip.hidden = !tip.hidden; },
    }, icon('help'));
    head.append(help, tip);
  } else {
    head.append(pencil);
  }
  head.append(el('span', { className: 'spacer' }), more, menu);

  function applyDisabled() {
    card.classList.toggle('disabled', Boolean(cls.disabled));
    body.inert = Boolean(cls.disabled);
  }

  cls.samples.forEach(addThumb);
  updateCount();
  applyDisabled();
  card.append(head, body);
  return card;
}
