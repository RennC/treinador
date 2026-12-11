// Painéis "Webcam" e "Upload" do cartão de classe (imagem e pose), como no Teachable Machine:
// vídeo ao vivo (com o esqueleto na pose), "Hold to Record" no FPS escolhido ou gravação
// com espera e duração; "Upload" aceita escolher arquivos ou arrastar e soltar.
import { openCamera, closeCamera, switchCamera, grabFrame, fileToCanvas } from './camera.js';
import { el, mediaError } from './cards.js';
import { icon } from './icons.js';

// Mesmos valores iniciais do Teachable Machine.
export const RECORD_DEFAULTS = { fps: 24, hold: true, delay: 2, duration: 6 };

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const within = (value, min, max, fallback) => Number.isFinite(value) ? Math.min(Math.max(value, min), max) : fallback;
const iconButton = (name, label, onclick) => el('button', { className: 'icon-button', type: 'button', ariaLabel: label, title: label, onclick }, icon(name));

/**
 * show(panel | null): o cartão coloca o painel aberto à esquerda (ou o tira).
 * Devolve { buttons: [Webcam, Upload], close() }.
 */
export function captureControls({ context, addSample, show }) {
  const { engine, project, notify } = context;
  const pose = engine.id === 'pose';
  const settings = () => ({ ...RECORD_DEFAULTS, ...project.record });

  // Imagem: guarda a foto. Pose: guarda a foto (treino) e a miniatura com o esqueleto.
  const keep = (canvas, reading) => {
    if (!pose) return addSample(canvas.toDataURL('image/jpeg', 0.92));
    const view = document.createElement('canvas');
    view.width = view.height = canvas.width;
    const drawing = view.getContext('2d');
    drawing.drawImage(canvas, 0, 0);
    if (reading.pose) engine.drawPose(drawing, reading.pose);
    const sample = { image: canvas.toDataURL('image/jpeg', 0.92), view: view.toDataURL('image/jpeg', 0.8) };
    engine.remember(sample, reading);
    return addSample(sample);
  };

  // ---------- Webcam ----------
  const video = el('video', { muted: true, playsInline: true, autoplay: true });
  const overlay = el('canvas', { width: engine.sampleSize, height: engine.sampleSize });
  const countdown = el('p', { className: 'countdown', hidden: true });
  countdown.setAttribute('aria-live', 'assertive');
  const status = el('p', { className: 'camera-status', hidden: true });
  status.setAttribute('aria-live', 'polite');
  const record = el('button', { className: 'record-button', type: 'button' });
  const gear = iconButton('settings', 'Recording settings', () => showSettings(form.hidden));
  const live = el('div', { className: 'live' },
    el('div', { className: 'camera' }, video, overlay, countdown, status),
    el('div', { className: 'record-row' }, record, gear));

  // Ajustes de gravação, iguais aos do TM.
  const number = (min, max) => el('input', { type: 'number', min, max, step: 1, inputMode: 'numeric' });
  const fps = number(1, 60);
  const hold = el('input', { type: 'checkbox', role: 'switch' });
  const holdText = el('span', { className: 'switch-text' });
  const delay = number(0, 30);
  const duration = number(1, 60);
  const timedOnly = () => {
    delay.disabled = duration.disabled = hold.checked;
    holdText.textContent = hold.checked ? 'On' : 'Off';
  };
  hold.onchange = timedOnly;
  const field = (text, input, unit) => el('label', { className: 'setting' }, el('span', {}, text), input, unit ? el('span', { className: 'unit' }, unit) : '');
  const form = el('div', { className: 'record-settings', hidden: true },
    field('FPS:', fps),
    el('label', { className: 'setting' }, el('span', {}, 'Hold to Record:'), el('span', { className: 'switch' }, hold, el('i')), holdText),
    field('Delay:', delay, 'seconds'),
    field('Duration:', duration, 'seconds'),
    el('button', {
      className: 'blue-button wide', type: 'button', textContent: 'Save Settings',
      onclick: () => {
        const current = settings();
        project.record = {
          fps: Math.round(within(fps.valueAsNumber, 1, 60, current.fps)),
          hold: hold.checked,
          delay: Math.round(within(delay.valueAsNumber, 0, 30, current.delay)),
          duration: Math.round(within(duration.valueAsNumber, 1, 60, current.duration)),
        };
        showSettings(false);
      },
    }));

  const webcamPanel = el('div', { className: 'capture-panel', role: 'group', ariaLabel: 'Webcam' },
    el('div', { className: 'panel-head' }, el('span', {}, 'Webcam'),
      iconButton('switch-camera', 'Switch webcam', () => switchCamera().catch(showError)),
      iconButton('close', 'Close webcam', () => close())),
    live, form);

  let session = 0;      // muda quando a câmera fecha, encerrando o laço anterior
  let recording = false;
  let single = false;   // um toque rápido garante pelo menos uma amostra
  let timers = [];
  let ready = false;

  const label = () => {
    const { hold: holding, duration: seconds } = settings();
    record.textContent = holding ? 'Hold to Record' : `Record ${seconds} Seconds`;
    record.disabled = !ready;
  };

  const stopRecording = () => {
    timers.forEach(clearTimeout);
    timers.forEach(clearInterval);
    timers = [];
    // "single" fica: um toque rápido em "Hold to Record" ainda guarda uma amostra no próximo quadro.
    recording = false;
    countdown.hidden = true;
    record.classList.remove('recording');
    label();
  };

  function showSettings(open) {
    stopRecording();
    if (open) {
      single = false;
      const current = settings();
      fps.value = current.fps;
      hold.checked = current.hold;
      delay.value = current.delay;
      duration.value = current.duration;
      timedOnly();
    }
    form.hidden = !open;
    live.hidden = open;
    gear.classList.toggle('active', open);
  }

  function showStatus(text) {
    status.textContent = text;
    status.hidden = !text;
  }

  function showError(error) {
    stopRecording();
    showStatus(mediaError(error));
    webcamPanel.classList.add('failed');
  }

  // Acompanha a câmera e guarda os quadros durante a gravação, no FPS escolhido.
  async function follow(current) {
    let next = 0;
    while (current === session) {
      const started = performance.now();
      const wanted = single || recording;
      // Na imagem só se copia o quadro quando ele vai virar amostra; na pose, sempre (para o esqueleto).
      const frame = (pose || wanted || !ready) ? grabFrame(engine.sampleSize) : null;
      if (!frame && (pose || !ready)) {
        await wait(60);
        continue;
      }
      let reading = null;
      if (pose) {
        reading = await engine.track(frame);
        if (current !== session) return;
        const drawing = overlay.getContext('2d');
        drawing.clearRect(0, 0, overlay.width, overlay.height);
        if (reading.pose) engine.drawPose(drawing, reading.pose);
      }
      if (!ready) {
        ready = true;
        showStatus('');
        label();
      }
      const interval = 1000 / settings().fps;
      if (frame && (single || (recording && started >= next))) {
        single = false;
        next = Math.max(next + interval, started + interval / 2);
        if (!keep(frame, reading)) stopRecording();
      }
      await wait(Math.max(0, interval - (performance.now() - started)));
    }
  }

  function startTimed() {
    const { delay: before, duration: seconds } = settings();
    const start = performance.now();
    record.classList.add('recording');
    const tick = () => {
      const passed = (performance.now() - start) / 1000;
      countdown.hidden = passed >= before;
      countdown.textContent = Math.ceil(before - passed);
      record.textContent = passed < before ? 'Cancel' : `Recording ${Math.max(1, Math.ceil(before + seconds - passed))}s`;
    };
    tick();
    timers = [
      setInterval(tick, 100),
      setTimeout(() => { recording = true; }, before * 1000),
      setTimeout(stopRecording, (before + seconds) * 1000),
    ];
  }

  record.onpointerdown = event => {
    if (event.button !== 0 || !settings().hold || recording || !ready) return;
    record.setPointerCapture(event.pointerId);
    single = recording = true;
    record.classList.add('recording');
    record.textContent = 'Recording';
  };
  record.onpointerup = record.onpointercancel = record.onlostpointercapture = () => {
    if (settings().hold && recording) stopRecording();
  };
  record.onclick = event => {
    if (!settings().hold) {
      if (timers.length) stopRecording();
      else startTimed();
    } else if (event.detail === 0) {
      single = true; // teclado e leitores de tela
    }
  };
  record.oncontextmenu = event => event.preventDefault();

  // A câmera fechou (X, outro cartão ou a prévia abriram a câmera, aba escondida).
  let owning = false; // este cartão é o dono da câmera compartilhada
  const shut = () => {
    owning = false;
    session++;
    ready = single = false;
    showSettings(false);
    if (current === webcamPanel) hide();
  };

  let attempt = 0; // muda quando a pessoa fecha o painel, para ignorar um erro que chegue depois
  async function openWebcam() {
    if (current === webcamPanel) return;
    context.beforeCapture();
    notify('');
    open(webcamPanel);
    webcamPanel.classList.remove('failed');
    const mine = ++attempt;
    const following = ++session;
    ready = false;
    showSettings(false);
    showStatus(pose ? 'Loading the pose model…' : 'Starting your webcam…');
    overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height);
    try {
      owning = true;
      const opening = openCamera(video, shut, engine.facing);
      if (!await opening) return;
      await follow(following);
    } catch (error) {
      // Sem câmera, o painel continua aberto com a explicação; X fecha.
      if (mine !== attempt) return;
      open(webcamPanel);
      showError(error);
    }
  }

  // ---------- Upload ----------
  const file = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const reading = el('p', { className: 'camera-status', hidden: true });
  reading.setAttribute('aria-live', 'polite');
  const drop = el('label', { className: 'dropzone', tabIndex: 0 },
    icon('upload'), el('span', {}, 'Choose images from your files, or drag & drop here'), file);
  const uploadPanel = el('div', { className: 'capture-panel', role: 'group', ariaLabel: 'Upload' },
    el('div', { className: 'panel-head' }, el('span', {}, 'Upload'), iconButton('close', 'Close upload', () => close())),
    drop, reading);

  let importing = false;
  async function addFiles(list) {
    const chosen = [...list].filter(item => !item.type || item.type.startsWith('image/'));
    const skipped = list.length - chosen.length;
    if (importing || !chosen.length) {
      if (skipped) notify('Only image files can be added.');
      return;
    }
    importing = true;
    const mine = attempt; // fechar o painel (X, classe desabilitada ou apagada) interrompe a leitura
    let failed = skipped;
    reading.hidden = false;
    for (const [index, item] of chosen.entries()) {
      if (mine !== attempt) break;
      reading.textContent = `Reading images: ${index + 1} of ${chosen.length}`;
      try {
        const canvas = await fileToCanvas(item, engine.sampleSize);
        const result = pose ? await engine.track(canvas) : null;
        if (mine !== attempt || !keep(canvas, result)) break;
      } catch {
        failed++;
      }
    }
    reading.hidden = true;
    importing = false;
    if (failed) notify(`${failed} file${failed === 1 ? '' : 's'} could not be read as an image.`);
  }
  file.onchange = () => {
    const list = [...file.files];
    file.value = '';
    addFiles(list);
  };
  drop.ondragover = event => {
    event.preventDefault();
    drop.classList.add('dragging');
  };
  drop.ondragleave = () => drop.classList.remove('dragging');
  drop.ondrop = event => {
    event.preventDefault();
    drop.classList.remove('dragging');
    addFiles(event.dataTransfer.files);
  };

  // ---------- Abrir e fechar ----------
  let current = null;
  function open(panel) {
    if (current === panel) return;
    if (current === webcamPanel) {
      if (owning) closeCamera(); // chama shut, que tira o painel
      else hide();
    }
    current = panel;
    show(panel);
  }
  // Só tira o painel da tela (a câmera já está fechada ou nem abriu).
  function hide() {
    stopRecording();
    current = null;
    show(null);
  }
  // Fechado pela pessoa (X) ou pelo cartão (classe desabilitada, apagada).
  function close() {
    attempt++;
    if (owning) closeCamera();
    if (current) hide();
  }

  const square = (name, text, onclick) => el('button', { className: 'square-button', type: 'button', onclick }, icon(name), el('span', {}, text));
  const buttons = [
    square('webcam', 'Webcam', openWebcam),
    square('upload', 'Upload', () => { context.beforeCapture(); open(uploadPanel); }),
  ];
  return { buttons, close };
}
