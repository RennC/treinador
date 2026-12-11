// Cartão "Training" do TM: botão com barra de progresso, "Advanced" (Epochs, Batch Size, Learning Rate,
// "?" com os textos do TM, "Reset Defaults", "Under the hood") e o aviso "Don't switch tabs!".
import { el } from './cards.js';
import { icon } from './icons.js';
import { BATCH_SIZES } from './project-file.js';
import { epochText } from './engines/common.js';
import { drawLineChart } from './charts.js';

const LABELS = { idle: 'Train Model', training: 'Training...', trained: 'Model Trained' };

const HELP = {
  epochs: ['Epochs', [
    'One epoch means that each and every sample in the training dataset has been fed through the training model at least once. If your epochs are set to 50, for example, it means that the model you are training will work through the entire training dataset 50 times. Generally the larger the number, the better your model will learn to predict the data.',
    'You probably want to tweak (usually increase) this number until you get good predictive results with your model.',
  ]],
  batchSize: ['Batch Size:', [
    'A batch is a set of samples used in one iteration of training. For example, let\'s say that you have 80 images and you choose a batch size of 16. This means the data will be split into 80 / 16 = 5 batches. Once all 5 batches have been fed through the model, exactly one epoch will be complete.',
    'You probably won\'t need to tweak this number to get good training results.',
  ]],
  learningRate: ['Learning Rate', [
    'Be careful tweaking this number! Even small differences can have huge effects on how well your model learns.',
  ]],
  accuracy: ['Accuracy', [
    'Accuracy is the percentage of classifications that a model gets right during training. If your model classifies 70 samples right out of 100, the accuracy is 70 / 100 = 0.7.',
    'If the model\'s prediction is perfect, the accuracy is one; otherwise, the accuracy is lower than one.',
  ]],
  loss: ['Loss', [
    'Loss is a measure for evaluating how well a model has learned to predict the right classifications for a given set of samples. If the model\'s predictions are perfect, the loss is zero; otherwise, the loss is greater than zero.',
    'To get an intuitive sense of what this measures, imagine you have two models: A and B. Model A predicts the right classification for a sample but is only 60% confident of that prediction. Model B also predicts the right classification for the same sample but is 90% confident of that prediction. Both models have the same accuracy, but model B has a lower loss value.',
  ]],
};

// Vocabulário do "Under the hood" (no TM, "Teachable Machine splits…").
const VOCAB = [
  [null, 'Zoom Treinador splits your samples into two buckets. That’s why you’ll see two labels, training and test, in the graphs below.'],
  ['Training samples:', '(85% of the samples) are used to train the model how to correctly classify new samples into the classes you’ve made.'],
  ['Test samples:', '(15% of the samples) are never used to train the model, so after the model has been trained on the training samples, they are used to check how well the model is performing on new, never-before-seen data.'],
  ['Underfit:', 'a model is underfit when it classifies poorly because the model hasn\'t captured the complexity of the training samples.'],
  ['Overfit:', 'a model is overfit when it learns to classify the training samples so closely that it fails to make correct classifications on the test samples.'],
  ['Epochs:', 'One epoch means that every training sample has been fed through the model at least once. If your epochs are set to 50, for example, it means that the model you are training will work through the entire training dataset 50 times.'],
];

const HIDE_TABS_WARNING = 'hideTabsWarning';

let ui = null;           // elementos do cartão
let history = [];        // { epoch, acc, loss, val_acc, val_loss } do último treino
let ticker = 0;          // relógio "MM:SS" durante o treino
let current = 'idle';

// "?" com a explicação do TM: aparece ao passar o mouse ou tocar (foco).
function help(key) {
  const [title, paragraphs] = HELP[key];
  return el('span', { className: 'help', tabIndex: 0, role: 'button', ariaLabel: `About ${title.replace(/:$/, '')}` },
    icon('help'),
    el('span', { className: 'tooltip', role: 'tooltip' },
      el('strong', { className: 'tooltip-title' }, title),
      ...paragraphs.map(text => el('span', { className: 'tooltip-text' }, text))));
}

const field = (label, control, key, stacked = false) =>
  el('div', { className: `param${stacked ? ' stacked' : ''}` },
    el('label', { className: 'param-label' }, `${label} `, control),
    help(key));

/**
 * Monta o cartão em #trainingCard.
 * onTrain(); onParams(valores do formulário) → parâmetros limpos; onReset() → parâmetros padrão.
 */
export function renderTrainingCard({ onTrain, params, onParams, onReset }) {
  const card = document.querySelector('#trainingCard');
  const epochs = el('input', { id: 'epochs', type: 'number', min: 1, max: 1000, step: 1 });
  const batchSize = el('select', { id: 'batchSize' }, ...BATCH_SIZES.map(size => el('option', { value: size }, String(size))));
  const learningRate = el('input', { id: 'learningRate', type: 'number', min: 0.00001, max: 1, step: 0.00001 });
  const fill = el('span', { className: 'fill' });
  const label = el('span', { className: 'label' }, LABELS.idle);
  const button = el('button', { id: 'trainButton', className: 'progress-button', disabled: true }, fill, label);
  const status = el('p', { id: 'trainStatus', className: 'train-status', ariaLive: 'polite' });
  const note = el('p', { id: 'trainNote', className: 'muted' });
  const reset = el('button', { id: 'resetParams', className: 'advanced-row' }, 'Reset Defaults', icon('reset'));
  const hood = el('button', { id: 'underTheHood', className: 'advanced-row' }, 'Under the hood', icon('chart'));
  const advanced = el('details', { id: 'params' },
    el('summary', {}, 'Advanced', icon('chevron-down')),
    field('Epochs:', epochs, 'epochs'),
    field('Batch Size:', batchSize, 'batchSize'),
    field('Learning Rate:', learningRate, 'learningRate', true),
    reset, hood);

  card.replaceChildren(
    el('div', { className: 'card-body' }, el('h2', { id: 'trainTitle' }, 'Training'), button, status, note),
    advanced);
  ui = { epochs, batchSize, learningRate, reset, fill, label, button, status, note };

  button.onclick = () => onTrain();
  const read = () => setTrainingParams(onParams({
    epochs: epochs.valueAsNumber,
    batchSize: batchSize.value,
    learningRate: learningRate.valueAsNumber,
  }));
  for (const control of [epochs, batchSize, learningRate]) control.onchange = read;
  reset.onclick = () => setTrainingParams(onReset());
  hood.onclick = openUnderTheHood;
  setTrainingParams(params);
  buildUnderTheHood();
  buildSnackbar();
}

export function setTrainingParams(params) {
  ui.epochs.value = params.epochs;
  ui.batchSize.value = String(params.batchSize);
  ui.learningRate.value = params.learningRate;
}

/**
 * 'idle' | 'training' | 'trained'.
 * details: { ready (idle: pode treinar), note (texto nosso abaixo do botão), epoch, epochs, started, text }.
 * Em 'training' sem `epoch`, mostra `text` (ex.: "Preparing training data..."); com `epoch`, "MM:SS - época / épocas".
 */
export function setTrainingState(state, details = {}) {
  current = state;
  const { epoch, epochs, started, text = '', ready = false, note = '' } = details;
  clearInterval(ticker);
  ui.label.textContent = LABELS[state];
  ui.button.disabled = state !== 'idle' || !ready;
  ui.button.classList.toggle('busy', state === 'training');
  ui.fill.style.width = state === 'training' && epoch ? `${Math.floor(100 * epoch / epochs)}%` : '0';
  ui.note.textContent = state === 'training' ? '' : note;
  ui.status.textContent = text;
  // O relógio anda a cada segundo, como no TM, mesmo quando uma época demora.
  if (state === 'training' && epoch && started) {
    const tick = () => { ui.status.textContent = epochText(Date.now() - started, epoch, epochs); };
    tick();
    ticker = setInterval(tick, 1000);
  }
  for (const element of [ui.epochs, ui.batchSize, ui.learningRate, ui.reset]) element.disabled = state === 'training';
  // Cada época (e o fim do treino) atualiza os gráficos do "Under the hood", se ele estiver aberto.
  drawCharts();
}

// ---------- Under the hood ----------

let panel = null;

function buildUnderTheHood() {
  if (panel) return;
  const close = el('button', { className: 'icon-button', ariaLabel: 'Close' }, icon('close'));
  const chart = (id, title, key) => el('section', { className: 'viz-section' },
    el('div', { className: 'viz-title' }, el('h4', {}, title), help(key)),
    el('canvas', { id, className: 'viz-chart' }));
  panel = el('aside', { id: 'underTheHoodPanel', className: 'viz-panel', ariaLabel: 'Under the hood', hidden: true },
    el('div', { className: 'viz-head' }, el('h3', {}, 'Under the hood'), close),
    el('div', { className: 'viz-intro viz-untrained' }, 'Train a model to see more detailed information about it here.'),
    el('div', { className: 'viz-trained' },
      el('div', { className: 'viz-intro' },
        el('p', {}, 'Here are a few graphs that can help you understand how well your model is working.'),
        el('p', {}, 'Don’t worry if this doesn’t make sense at first—you don’t need to use any of this to use Zoom Treinador and, in fact, most people don’t :)')),
      el('details', { className: 'viz-section viz-vocab' },
        el('summary', {}, 'Vocab', icon('chevron-down')),
        ...VOCAB.map(([term, text]) => el('p', {}, ...(term ? [el('strong', {}, term), ' '] : []), text))),
      chart('accuracyChart', 'Accuracy per epoch', 'accuracy'),
      chart('lossChart', 'Loss per epoch', 'loss')));
  close.onclick = () => { panel.hidden = true; };
  document.body.append(panel);
  window.addEventListener('resize', () => drawCharts());
}

function openUnderTheHood() {
  panel.hidden = false;
  drawCharts();
}

function drawCharts() {
  if (!panel) return;
  // Até a 1ª época chegar, o painel continua em "Train a model to see…".
  const trained = history.length > 0;
  panel.classList.toggle('trained', trained);
  if (panel.hidden || !trained) return;
  const pick = key => history.map(entry => entry[key]);
  drawLineChart(panel.querySelector('#accuracyChart'),
    [{ label: 'acc', values: pick('acc') }, { label: 'test acc', values: pick('val_acc') }],
    { yLabel: 'Accuracy', domain: [0, 1] });
  drawLineChart(panel.querySelector('#lossChart'),
    [{ label: 'loss', values: pick('loss') }, { label: 'test loss', values: pick('val_loss') }],
    { yLabel: 'Loss' });
}

// O app passa o histórico do treino atual (o mesmo array que os engines preenchem);
// os gráficos são redesenhados a cada setTrainingState (uma vez por época).
export function showTrainingHistory(entries) {
  history = entries;
  drawCharts();
}

// Projeto novo ou modelo descartado: o painel volta a "Train a model to see…".
export function clearTrainingHistory() {
  history = [];
  drawCharts();
}

// ---------- "Don't switch tabs!" ----------

let snackbar = null;

function buildSnackbar() {
  if (snackbar) return;
  const never = el('button', { className: 'snackbar-button' }, 'Don\'t show again');
  const ok = el('button', { className: 'snackbar-button' }, 'OK');
  snackbar = el('div', { id: 'tabsWarning', className: 'snackbar', role: 'alert', hidden: true },
    el('div', {},
      el('div', { className: 'snackbar-title' }, 'Don\'t switch tabs!'),
      el('div', { className: 'snackbar-text' }, 'You must leave this tab open to train your model.')),
    el('div', { className: 'snackbar-buttons' }, never, ok));
  never.onclick = () => {
    try { localStorage.setItem(HIDE_TABS_WARNING, '1'); } catch { /* sem armazenamento: só fecha */ }
    snackbar.hidden = true;
  };
  ok.onclick = () => { snackbar.hidden = true; };
  document.body.append(snackbar);
  // O navegador pode pausar o treino numa aba em segundo plano: ao voltar, o aviso reaparece.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && current === 'training') showTabsWarning();
  });
}

// Como o TM, avisa ao começar o treino (a menos que a pessoa tenha escolhido "Don't show again").
export function showTabsWarning() {
  let hidden = false;
  try { hidden = localStorage.getItem(HIDE_TABS_WARNING) === '1'; } catch { /* sem armazenamento */ }
  if (!hidden) snackbar.hidden = false;
}
