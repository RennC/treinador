// Painel "Mic" do cartão de áudio, como no Teachable Machine: "Microphone" com X, "Record 20 Seconds"
// (Background Noise) ou "Record 2 Seconds", engrenagem com "Delay" e "Duration", barra de progresso,
// espectrograma da gravação e "Extract Sample", que corta a gravação em amostras de 1 s.
import { el, mediaError } from './cards.js';
import { icon } from './icons.js';
import { thumbnail, checkMicrophone } from './engines/audio.js';
import { micDefaults, cleanMicSettings, startRecording, samplesFromRecording } from './mic-recording.js';

const saved = new WeakMap(); // ajustes da engrenagem por classe, só enquanto a página está aberta
let openPanel = null;        // um painel Mic aberto por vez: { stop(), close() }

// Interrompe a gravação em andamento (prévia, treino, troca de projeto, aba escondida); nada é adicionado.
export function stopRecording() {
  openPanel?.stop();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopRecording();
});

const iconButton = (name, label, onclick) => el('button', { className: 'icon-button', type: 'button', ariaLabel: label, title: label, onclick }, icon(name));
const seconds = n => `${n} Second${n === 1 ? '' : 's'}`;

/**
 * show(panel | null): o cartão coloca o painel aberto à esquerda (ou o tira).
 * Devolve { buttons: [Mic], close() }.
 */
export function micControls({ context, cls, noise, addSample, show }) {
  const { engine, notify } = context;
  const settings = () => saved.get(cls) ?? micDefaults(noise);

  // ---------- Gravação ----------
  const image = el('img', { className: 'mic-spectrogram', alt: 'Spectrogram of the recording', hidden: true, draggable: false });
  const segments = el('div', { className: 'mic-segments', hidden: true });
  const message = el('p', { className: 'camera-status' });
  message.setAttribute('aria-live', 'polite');
  const view = el('div', { className: 'mic-view' }, image, segments, message);
  const progress = el('progress', { className: 'mic-progress', max: 1, value: 0, hidden: true });
  const record = el('button', { className: 'record-button', type: 'button' });
  const gear = iconButton('settings', 'Recording settings', () => showSettings(form.hidden));
  const extract = el('button', { className: 'blue-button wide', type: 'button', textContent: 'Extract Sample', hidden: true });
  const live = el('div', { className: 'live' }, view, progress, el('div', { className: 'record-row' }, record, gear), extract);

  // ---------- Engrenagem ----------
  const number = (min, max) => el('input', { type: 'number', min, max, step: 1, inputMode: 'numeric' });
  const delay = number(0, 30);
  const duration = number(1, 60);
  const field = (text, input) => el('label', { className: 'setting' }, el('span', {}, text), input, el('span', { className: 'unit' }, 'seconds'));
  const form = el('div', { className: 'record-settings', hidden: true },
    field('Delay:', delay),
    field('Duration:', duration),
    el('button', {
      className: 'blue-button wide', type: 'button', textContent: 'Save Settings',
      onclick: () => {
        saved.set(cls, cleanMicSettings({ delay: delay.valueAsNumber, duration: duration.valueAsNumber }, settings()));
        showSettings(false);
      },
    }));

  const panel = el('div', { className: 'capture-panel mic-panel', role: 'group', ariaLabel: 'Microphone' },
    el('div', { className: 'panel-head' }, el('span', {}, 'Microphone'), iconButton('close', 'Close microphone', () => close())),
    live, form);

  let take = null;     // gravação esperando "Extract Sample"
  let session = null;  // gravação em andamento (startRecording)
  let timers = [];     // contagem do "Delay"
  let attempt = 0;     // muda ao fechar o painel, para ignorar respostas que cheguem depois
  const me = { stop, close };

  const label = () => {
    record.textContent = `Record ${seconds(settings().duration)}`;
    record.classList.remove('recording');
  };
  const say = text => {
    message.textContent = text;
    message.hidden = !text;
  };
  const hint = () => say(noise
    ? `Stay quiet and press “Record ${seconds(settings().duration)}” to record the background noise of your room.`
    : `Press “Record ${seconds(settings().duration)}” and make your sound.`);

  function showTake(recording) {
    take = recording;
    const frames = recording ? recording.data.length / recording.frameSize : 0;
    const count = samplesFromRecording(recording, engine.framesPerSample).length;
    image.hidden = segments.hidden = !recording;
    extract.hidden = !count;
    if (!recording) {
      image.removeAttribute('src');
      return;
    }
    image.src = thumbnail(recording);
    // Uma faixa por amostra de 1 s que "Extract Sample" vai criar.
    segments.style.setProperty('--segment', `${(engine.framesPerSample / frames) * 100}%`);
    say(count ? '' : 'The recording was shorter than 1 second. Record again.');
  }

  // Para a espera e a gravação; o que estava sendo gravado é descartado.
  function stop() {
    timers.forEach(clearTimeout);
    timers.forEach(clearInterval);
    const wasBusy = Boolean(session || timers.length);
    timers = [];
    session?.cancel();
    session = null;
    progress.hidden = true;
    label();
    if (wasBusy) say('Recording cancelled. No samples were added.');
  }

  async function begin(length) {
    const current = startRecording(engine, length, fraction => {
      progress.value = fraction;
      say('');
      record.textContent = `Recording ${Math.max(1, Math.ceil(length * (1 - fraction)))}s`;
    });
    session = current;
    progress.value = 0;
    progress.hidden = false;
    say('Starting your microphone…');
    try {
      const recording = await current.promise;
      if (recording && session === current) showTake(recording);
    } catch (error) {
      if (session === current) {
        say(mediaError(error, 'microphone'));
        panel.classList.add('failed');
      }
    } finally {
      if (session === current) {
        session = null;
        progress.hidden = true;
        label();
      }
    }
  }

  record.onclick = () => {
    if (session || timers.length) {
      stop();
      return;
    }
    context.beforeCapture();
    openPanel = me;
    notify('');
    panel.classList.remove('failed');
    showTake(null);
    const { delay: wait, duration: length } = settings();
    if (!wait) {
      begin(length);
      return;
    }
    const start = performance.now();
    record.classList.add('recording');
    record.textContent = 'Cancel';
    const tick = () => say(`Recording starts in ${Math.max(1, Math.ceil(wait - (performance.now() - start) / 1000))}…`);
    tick();
    timers = [setInterval(tick, 200), setTimeout(() => {
      timers.forEach(clearInterval);
      timers = [];
      begin(length);
    }, wait * 1000)];
  };

  extract.onclick = () => {
    const parts = samplesFromRecording(take, engine.framesPerSample);
    showTake(null);
    hint();
    for (const part of parts) {
      if (!addSample(part)) break;
    }
  };

  function showSettings(open) {
    if (open) {
      stop();
      const current = settings();
      delay.value = current.delay;
      duration.value = current.duration;
    }
    form.hidden = !open;
    live.hidden = open;
    gear.classList.toggle('active', open);
    if (!open && !take && !panel.classList.contains('failed')) hint();
  }

  // ---------- Abrir e fechar ----------
  async function openMic() {
    if (openPanel === me) return;
    openPanel?.close();
    context.beforeCapture();
    notify('');
    openPanel = me;
    const mine = ++attempt;
    panel.classList.remove('failed');
    showTake(null);
    showSettings(false);
    label();
    show(panel);
    // Como no TM, a permissão do microfone é pedida ao abrir o painel.
    say('Allow access to your microphone to record.');
    try {
      await checkMicrophone();
      if (mine === attempt && !session && !take) hint();
    } catch (error) {
      if (mine !== attempt) return;
      say(mediaError(error, 'microphone'));
      panel.classList.add('failed');
    }
  }

  // Fechado pela pessoa (X), por outro painel Mic ou pelo cartão (classe desabilitada, apagada).
  function close() {
    attempt++;
    stop();
    showTake(null);
    if (openPanel === me) openPanel = null;
    show(null);
  }

  const mic = el('button', { className: 'square-button', type: 'button', onclick: openMic }, icon('mic'), el('span', {}, 'Mic'));
  return { buttons: [mic], close };
}
