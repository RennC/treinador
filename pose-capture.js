// Coleta de amostras de pose como no Teachable Machine: esqueleto ao vivo na câmera,
// "segure para gravar" (24 quadros por segundo) ou gravação com contagem regressiva.
import { openCamera, closeCamera, switchCamera, grabFrame, fileToCanvas } from './camera.js';
import { el, mediaError } from './cards.js';

// Mesmos valores iniciais do Teachable Machine.
export const RECORD_DEFAULTS = { fps: 24, hold: true, delay: 2, duration: 6 };

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const within = (value, min, max, fallback) => Number.isFinite(value) ? Math.min(Math.max(value, min), max) : fallback;

export function poseControls({ context, addSample }) {
  const { engine, project, notify } = context;
  const settings = () => ({ ...RECORD_DEFAULTS, ...project.record });

  const video = el('video', { muted: true, playsInline: true, autoplay: true });
  const overlay = el('canvas', { width: engine.sampleSize, height: engine.sampleSize });
  const countdown = el('p', { className: 'countdown', hidden: true });
  countdown.setAttribute('aria-live', 'assertive');
  const status = el('p', { className: 'help', hidden: true });
  status.setAttribute('aria-live', 'polite');
  const record = el('button', { className: 'primary record' });
  const gear = el('button', { textContent: '⚙ Ajustes' });
  const flip = el('button', { textContent: 'Trocar câmera' });
  const close = el('button', { textContent: 'Fechar câmera', onclick: closeCamera });
  const live = el('div', {},
    el('div', { className: 'camera' }, video, overlay, countdown), status,
    el('div', { className: 'row' }, record, gear, flip, close));

  // ---------- Ajustes de gravação ----------
  const number = (min, max) => el('input', { type: 'number', min, max, step: 1, inputMode: 'numeric' });
  const fps = number(1, 60);
  const hold = el('input', { type: 'checkbox' });
  const delay = number(0, 30);
  const duration = number(1, 60);
  const timedOnly = () => { delay.disabled = duration.disabled = hold.checked; };
  hold.onchange = timedOnly;
  const form = el('div', { className: 'record-settings', hidden: true },
    el('label', {}, 'Quadros por segundo (FPS)', fps),
    el('label', {}, 'Segurar para gravar', hold),
    el('label', {}, 'Espera antes de gravar (segundos)', delay),
    el('label', {}, 'Duração da gravação (segundos)', duration),
    el('div', { className: 'row' },
      el('button', { textContent: 'Cancelar', onclick: () => showSettings(false) }),
      el('button', {
        className: 'primary',
        textContent: 'Salvar ajustes',
        onclick: () => {
          const current = settings();
          project.record = {
            fps: Math.round(within(fps.valueAsNumber, 1, 60, current.fps)),
            hold: hold.checked,
            delay: Math.round(within(delay.valueAsNumber, 0, 30, current.delay)),
            duration: Math.round(within(duration.valueAsNumber, 1, 60, current.duration)),
          };
          context.save();
          showSettings(false);
        },
      })));

  const panel = el('div', { className: 'capture', hidden: true }, live, form);

  // ---------- Gravação ----------
  let session = 0;      // muda quando a câmera fecha, encerrando o laço anterior
  let recording = false;
  let single = false;   // um toque rápido garante pelo menos uma amostra
  let timers = [];
  let ready = false;

  const label = () => {
    const { hold: holding, duration: seconds } = settings();
    record.textContent = !ready ? 'Preparando…' : holding ? 'Segure para gravar' : `Gravar ${seconds} segundos`;
  };

  const stopRecording = () => {
    timers.forEach(clearTimeout);
    timers.forEach(clearInterval);
    timers = [];
    recording = false;
    countdown.hidden = true;
    record.classList.remove('recording');
    label();
  };

  function showSettings(show) {
    stopRecording();
    if (show) {
      const current = settings();
      fps.value = current.fps;
      hold.checked = current.hold;
      delay.value = current.delay;
      duration.value = current.duration;
      timedOnly();
    }
    form.hidden = !show;
    live.hidden = show;
  }
  gear.onclick = () => showSettings(true);

  const keep = (image, reading) => {
    const view = document.createElement('canvas');
    view.width = view.height = image.width;
    const drawing = view.getContext('2d');
    drawing.drawImage(image, 0, 0);
    if (reading.pose) engine.drawPose(drawing, reading.pose);
    // "image" treina o modelo; "view" é a miniatura com o esqueleto.
    const sample = { image: image.toDataURL('image/jpeg', 0.92), view: view.toDataURL('image/jpeg', 0.8) };
    engine.remember(sample, reading);
    return addSample(sample);
  };

  // Acompanha o corpo enquanto a câmera está aberta e guarda os quadros durante a gravação.
  async function follow(current) {
    let next = 0;
    while (current === session) {
      const started = performance.now();
      const frame = grabFrame(engine.sampleSize);
      if (!frame) {
        await wait(60);
        continue;
      }
      const reading = await engine.track(frame);
      if (current !== session) return;
      const drawing = overlay.getContext('2d');
      drawing.clearRect(0, 0, overlay.width, overlay.height);
      if (reading.pose) engine.drawPose(drawing, reading.pose);
      if (!ready) {
        ready = true;
        record.disabled = false;
        status.hidden = true;
        label();
      }
      const interval = 1000 / settings().fps;
      if (single || (recording && started >= next)) {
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
      if (passed < before) {
        countdown.hidden = false;
        countdown.textContent = `Começa em ${Math.ceil(before - passed)}`;
        record.textContent = 'Cancelar';
      } else {
        countdown.hidden = true;
        record.textContent = `Gravando… ${Math.max(1, Math.ceil(before + seconds - passed))} s (toque para parar)`;
      }
    };
    tick();
    timers = [
      setInterval(tick, 100),
      setTimeout(() => { recording = true; }, before * 1000),
      setTimeout(stopRecording, (before + seconds) * 1000),
    ];
  }

  record.onpointerdown = event => {
    if (event.button !== 0 || !settings().hold || recording) return;
    record.setPointerCapture(event.pointerId);
    single = recording = true;
    record.classList.add('recording');
  };
  record.onpointerup = record.onpointercancel = record.onlostpointercapture = () => {
    if (settings().hold) stopRecording();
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
  flip.onclick = () => switchCamera().catch(error => notify(mediaError(error)));

  const shut = () => {
    session++;
    ready = single = false;
    showSettings(false);
    panel.hidden = true;
  };

  const cameraButton = el('button', { className: 'primary', textContent: 'Webcam' });
  cameraButton.onclick = async () => {
    context.beforeCapture();
    notify('');
    try {
      const opening = openCamera(video, shut, engine.facing);
      const current = ++session;
      ready = false;
      record.disabled = true;
      label();
      panel.hidden = false;
      status.hidden = false;
      status.textContent = 'Carregando o modelo de pose…';
      if (!await opening) return;
      await follow(current);
    } catch (error) {
      closeCamera();
      notify(mediaError(error));
    }
  };

  const file = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const reading = el('p', { className: 'help', hidden: true });
  file.onchange = async () => {
    const chosen = [...file.files];
    file.value = '';
    let failed = 0;
    reading.hidden = false;
    for (const [index, item] of chosen.entries()) {
      reading.textContent = `Lendo as fotos: ${index + 1} de ${chosen.length}`;
      try {
        const canvas = await fileToCanvas(item, engine.sampleSize);
        if (!keep(canvas, await engine.track(canvas))) break;
      } catch {
        failed++;
      }
    }
    reading.hidden = true;
    if (failed) notify(`${failed} arquivo(s) não puderam ser lidos como imagem.`);
  };

  const upload = el('label', { className: 'button', tabIndex: 0 }, 'Enviar fotos', file);
  return { buttons: [cameraButton, upload], panels: [panel, reading] };
}
