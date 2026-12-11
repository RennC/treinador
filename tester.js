// Corpo do cartão "Preview", como no Teachable Machine: chave "Input" ON/OFF, lista "Webcam"/"File"
// (no áudio só o microfone, sem lista), a entrada e "Output" com uma barra por classe.
// Usado no editor (modelo em memória) e na página do link publicado: monta o próprio HTML dentro de `root`.
import { openCamera, closeCamera, switchCamera, grabFrame, fileToCanvas } from './camera.js';
import { showPredictions, drawOverlay } from './results.js';
import { el } from './cards.js';
import { icon } from './icons.js';

export const WAITING_MESSAGE = 'You must train a model on the left before you can preview it here.';
const WEBCAM_ERROR = 'There was an error opening your webcam. Make sure permissions are enabled or switch to image uploading.';
const MIC_ERROR = 'There was an error opening your microphone. Make sure permissions are enabled or switch to audio uploading.';
const IMAGE_TYPES = ['image/png', 'image/jpg', 'image/jpeg', 'image/bmp'];

// Pausa entre previsões da câmera, sempre no ritmo da tela (requestAnimationFrame).
const nextFrame = ms => new Promise(resolve => setTimeout(() => requestAnimationFrame(resolve), ms));

// Erros do navegador (permissão, câmera ocupada…) mostram o texto do TM; os nossos (sem https) o próprio texto.
const openError = (error, fallback) => (error instanceof DOMException || !error?.message ? fallback : error.message);

/**
 * getTarget() devolve { engine, model, labels? } quando há um modelo pronto, ou null.
 * beforeStart() é chamado antes de a prévia pegar a câmera ou o microfone.
 */
export function createTester({ root, getTarget, notify, beforeStart = () => {}, waitingMessage = WAITING_MESSAGE }) {
  // ---------- HTML ----------
  const waiting = el('p', { className: 'tester-waiting', textContent: waitingMessage });

  const toggle = el('input', { type: 'checkbox', role: 'switch' });
  const toggleStatus = el('span', { className: 'tester-toggle-status', textContent: 'OFF' });
  const select = el('select', { className: 'tester-select', ariaLabel: 'Input' },
    el('option', { value: 'webcam', textContent: 'Webcam' }),
    el('option', { value: 'file', textContent: 'File' }));

  const video = el('video', { muted: true, playsInline: true, autoplay: true, ariaLabel: 'Webcam' });
  const overlay = el('canvas');
  const webcamStatus = el('p', { className: 'tester-message', hidden: true });
  webcamStatus.setAttribute('aria-live', 'polite');
  const flip = el('button', {
    className: 'icon-button tester-flip', type: 'button', ariaLabel: 'Switch webcam', title: 'Switch webcam', hidden: true,
    onclick: () => switchCamera().catch(error => showWebcamError(error)),
  }, icon('switch-camera'));
  const webcamView = el('div', { className: 'tester-webcam camera' }, video, overlay, webcamStatus, flip);

  const fileInput = el('input', { type: 'file', accept: IMAGE_TYPES.join(', '), hidden: true });
  const dropzone = el('label', { className: 'tester-dropzone', tabIndex: 0 },
    icon('folder'), el('span', { textContent: 'Choose images from your files, or drag & drop here' }), fileInput);
  const fileResult = el('div', { className: 'tester-file-result' });
  const fileView = el('div', { className: 'tester-file' }, dropzone, fileResult);

  const micStatus = el('p', { className: 'tester-message' });
  micStatus.setAttribute('aria-live', 'polite');
  const micView = el('div', { className: 'tester-mic' }, micStatus);

  const bars = el('div', { className: 'tester-bars' });
  const output = el('div', { className: 'tester-section tester-output' },
    el('span', { className: 'tester-output-icon', ariaHidden: 'true' }),
    el('h4', { textContent: 'Output' }), bars);

  const ready = el('div', { className: 'tester-ready', hidden: true },
    el('div', { className: 'tester-section' },
      el('div', { className: 'tester-input-row' },
        el('label', { className: 'tester-toggle' },
          el('span', { textContent: 'Input' }), toggle, el('i', { ariaHidden: 'true' }), toggleStatus),
        select),
      webcamView, fileView, micView),
    output);

  root.classList.add('tester');
  root.replaceChildren(el('div', { className: 'tester-section tester-waiting-section' }, waiting), ready);

  // ---------- Estado ----------
  let on = false;         // chave "Input" (start() liga)
  let mode = 'webcam';    // 'webcam' | 'file' | 'mic'
  let active = null;      // { stop() } enquanto a câmera ou o microfone está ligado
  let run = 0;            // muda a cada início/fim, encerrando laços e respostas antigas
  let shownLabels = '';   // nomes das barras na tela

  const labelsOf = target => target?.labels ?? target?.model?.labels ?? [];
  const show = predictions => showPredictions(bars, labelsOf(getTarget()), predictions);
  const zeroBars = () => show([]);

  function endSession() {
    const previous = active;
    active = null;
    run++;
    previous?.stop();
  }

  function showWebcamError(error) {
    webcamStatus.textContent = openError(error, WEBCAM_ERROR);
    webcamStatus.hidden = false;
    endSession();
    update();
  }

  // ---------- Webcam ----------
  async function startWebcam(target) {
    const session = { stop: closeCamera };
    let live = false; // a câmera chegou a abrir
    active = session;
    webcamStatus.hidden = true;
    overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height);
    update();
    const opening = openCamera(video, () => {
      // Outra parte do app pegou a câmera (ou a aba saiu da tela): a prévia desliga.
      // Uma falha ao abrir é tratada em open(), que mostra o erro com a chave em ON, como o TM.
      if (active !== session || !live) return;
      active = null;
      run++;
      on = false;
      zeroBars();
      update();
    }, target.engine.facing);
    live = await opening;
    if (!live) {
      // Outra abertura passou na frente enquanto o navegador pedia permissão.
      if (active === session) {
        active = null;
        update();
      }
      return;
    }
    const current = ++run;
    const size = target.engine.sampleSize;
    while (current === run && active === session) {
      const frame = grabFrame(size);
      if (frame) {
        const result = await target.model.predict(frame);
        if (current !== run) return;
        show(result.predictions);
        // Na pose, o esqueleto é redesenhado a cada quadro (e some quando ninguém é encontrado).
        if (target.engine.drawPose) drawOverlay(overlay, target.engine, result.pose, size);
      }
      await nextFrame(target.engine.previewDelay ?? 120);
    }
  }

  // ---------- Microfone ----------
  async function startMic(target) {
    let cancel = false;
    let stopListening = null;
    const session = { stop: () => { cancel = true; stopListening?.(); } };
    active = session;
    micStatus.textContent = 'Listening…';
    micView.classList.remove('failed');
    update();
    stopListening = await target.model.listen(predictions => {
      if (active === session) show(predictions);
    });
    if (cancel) stopListening();
  }

  // Liga a entrada escolhida (a câmera ou o microfone; "File" espera a pessoa escolher a imagem).
  async function open() {
    const target = getTarget();
    if (!target || active || !on || mode === 'file') return;
    beforeStart();
    notify('');
    try {
      await (mode === 'mic' ? startMic(target) : startWebcam(target));
    } catch (error) {
      if (mode === 'mic') {
        endSession();
        micStatus.textContent = openError(error, MIC_ERROR);
        micView.classList.add('failed');
        update();
      } else {
        showWebcamError(error);
      }
    }
  }

  // ---------- File ----------
  async function testFile(file) {
    const target = getTarget();
    if (!file || !target || !on || mode !== 'file') return;
    if (!IMAGE_TYPES.includes(file.type)) {
      notify('File is of invalid type');
      return;
    }
    const current = ++run;
    try {
      const canvas = await fileToCanvas(file, target.engine.sampleSize);
      const result = await target.model.predict(canvas);
      if (current !== run) return;
      if (result.pose) target.engine.drawPose(canvas.getContext('2d'), result.pose);
      fileResult.replaceChildren(canvas);
      show(result.predictions);
    } catch (error) {
      notify(`Could not test this image. (${error.message || error})`);
    }
  }

  fileInput.onchange = () => {
    const [file] = fileInput.files;
    fileInput.value = '';
    testFile(file);
  };
  dropzone.onkeydown = event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInput.click();
    }
  };
  dropzone.ondragover = event => {
    event.preventDefault();
    dropzone.classList.add('dragging');
  };
  dropzone.ondragleave = () => dropzone.classList.remove('dragging');
  dropzone.ondrop = event => {
    event.preventDefault();
    dropzone.classList.remove('dragging');
    testFile(event.dataTransfer.files[0]);
  };

  // ---------- Chave e lista ----------
  toggle.onchange = () => {
    on = toggle.checked;
    if (on) {
      open();
    } else {
      endSession();
      zeroBars();
    }
    update();
  };

  select.onchange = () => {
    mode = select.value;
    endSession();
    zeroBars();
    fileResult.replaceChildren();
    webcamStatus.hidden = true;
    update();
    open();
  };

  // ---------- API ----------

  // Mostra a espera ou a prévia conforme o modelo, e a entrada escolhida.
  function update() {
    const target = getTarget();
    root.classList.toggle('waiting', !target);
    ready.hidden = !target;
    if (!target) {
      if (active) endSession();
      return;
    }
    const mic = target.engine.media === 'microphone';
    if (mic) mode = 'mic';
    else if (mode === 'mic') mode = 'webcam';
    select.hidden = mic;
    select.value = mic ? 'webcam' : mode;

    toggle.checked = on;
    toggleStatus.textContent = on ? 'ON' : 'OFF';
    webcamView.hidden = mode !== 'webcam';
    fileView.hidden = mode !== 'file';
    micView.hidden = mode !== 'mic';
    flip.hidden = !active || mode !== 'webcam';
    webcamView.classList.toggle('live', Boolean(active) && mode === 'webcam');
    fileInput.disabled = !on;
    fileView.classList.toggle('disabled', !on);
    if (mode === 'mic' && !active && !micView.classList.contains('failed')) micStatus.textContent = '';
    output.classList.toggle('paused', !on);

    const labels = labelsOf(target);
    const key = labels.join('\n');
    if (key !== shownLabels || !bars.children.length) {
      shownLabels = key;
      zeroBars();
    }
  }

  // Liga a prévia (chamado ao fim do treino, como no TM).
  function start() {
    on = true;
    update();
    return open();
  }

  // Desliga a câmera/microfone; a chave fica em OFF.
  function stop() {
    endSession();
    on = false;
    zeroBars();
    update();
  }

  // Esquece as previsões e a imagem testada (modelo descartado ou desatualizado).
  function clear() {
    run++;
    bars.replaceChildren();
    shownLabels = '';
    fileResult.replaceChildren();
    webcamStatus.hidden = true;
    micView.classList.remove('failed');
    micStatus.textContent = '';
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && active) stop();
  });

  update();
  return { start, stop, clear, update };
}
