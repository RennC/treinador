// Zoom Treinador: estado em memória, navegação (#/ e #/train), menu ☰ e treino.
// Nada é salvo sozinho: o projeto só sai do navegador por "Download project as file".
import { closeCamera } from './camera.js';
import { ENGINES } from './engines/index.js';
import { PREPARING } from './engines/common.js';
import { classCard } from './cards.js';
import { stopRecording } from './mic-panel.js';
import { createTester } from './tester.js';
import { renderHome } from './home.js';
import { openExportDialog, markModelChanged } from './export-dialog.js';
import { safeFileName, saveBlob } from './download.js';
import { toProjectFile, fromProjectFile, cleanParams } from './project-file.js';
import { trainableClasses, nextClassName, classLabel } from './classes.js';
import { fillIcons } from './icons.js';
import { renderTrainingCard, setTrainingParams, setTrainingState, showTrainingHistory, clearTrainingHistory, showTabsWarning } from './training-card.js';
import { watchLinks } from './links.js';

// Soltar um arquivo fora de uma área de envio faria o navegador sair da página.
for (const type of ['dragover', 'drop']) document.addEventListener(type, event => event.preventDefault());

const $ = selector => document.querySelector(selector);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

const ROUTES = { home: '#/', train: '#/train', about: '#/about' };
let currentRoute = null; // rota mostrada agora

let project = null;    // projeto aberto, só em memória
let model = null;      // modelo treinado, em memória
let stale = false;     // amostras/classes mudaram depois do treino
let trainedIds = [];   // ids das classes que entraram no treino, na ordem do modelo
let trainedParams = null; // parâmetros usados no treino do modelo atual
let busy = false;      // treinando ou publicando
let serverAvailable = false; // há um server.js atendendo este endereço

const engine = () => ENGINES[project.type];

// Há algo que se perde ao fechar ou recarregar a página?
export const hasUnsavedWork = () => Boolean(project?.classes.some(cls => cls.samples.length > 0));

function notify(message) {
  $('#notice').textContent = message || '';
  $('#notice').hidden = !message;
}

// Nomes das classes do modelo, na ordem do treino (para as barras do "Output").
const trainedLabels = () => trainedIds.map(id => {
  const index = project.classes.findIndex(cls => cls.id === id);
  return index >= 0 ? classLabel(project.classes[index], index) : '';
});

const tester = createTester({
  root: $('#tester'),
  getTarget: () => model && !stale && !busy ? { engine: engine(), model, labels: trainedLabels() } : null,
  notify,
  beforeStart: stopRecording,
});

// Libera câmera e microfone.
function releaseMedia() {
  stopRecording();
  tester.stop();
  closeCamera();
}

// ---------- Projeto ----------

function blankProject(type) {
  const names = type === 'audio' ? ['Background Noise', 'Class 2'] : ['Class 1', 'Class 2'];
  return {
    id: newId(),
    type,
    name: '',
    classes: names.map(name => ({ id: newId(), name, disabled: false, samples: [] })),
    params: { ...ENGINES[type].params },
  };
}

function showProject(next) {
  releaseMedia();
  discardModel();
  project = next;
  setTrainingParams(project.params);
  $('#editor').dataset.type = project.type;
  notify('');
  renderClasses();
  refresh();
}

const confirmDiscard = () => !hasUnsavedWork()
  || confirm('Your current project will be lost. Use “Download project as file” first if you want to keep it. Continue?');

export function newProject(type) {
  if (busy || !confirmDiscard()) return;
  showProject(blankProject(type));
  go(ROUTES.train);
}

export function loadProject(next) {
  // Mesmos limites do formulário "Advanced" (um batch size fora da lista viraria 0).
  next.params = cleanParams(next.params, ENGINES[next.type].params);
  showProject(next);
  go(ROUTES.train);
}

async function openProjectFile(file) {
  if (busy) return;
  let next;
  try {
    next = fromProjectFile(await file.text());
  } catch (error) {
    // O projeto atual continua intacto.
    notify(error.message || 'This file is not a Zoom Treinador project.');
    return;
  }
  if (!confirmDiscard()) return;
  loadProject(next);
}

function downloadProject() {
  if (!project) return;
  const name = `${safeFileName(project.name) || `zoom-treinador-${project.type}-project`}.json`;
  saveBlob(new Blob([toProjectFile(project)], { type: 'application/json' }), name);
}

// Como no TM, o navegador pergunta antes de sair se houver amostras ("Leave site?").
window.addEventListener('beforeunload', event => {
  if (!hasUnsavedWork()) return;
  event.preventDefault();
  event.returnValue = '';
});

// ---------- Navegação ----------

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

// "#/train" mostra o projeto aberto; "#/about", a página About; o resto, New Project.
// Assim o botão voltar do Android funciona.
function route() {
  let hash = location.hash;
  if (busy && hash !== ROUTES.train) {
    // Durante um treino ou envio, o botão voltar não sai do projeto.
    history.replaceState(null, '', ROUTES.train);
    hash = ROUTES.train;
  }
  if (hash === ROUTES.train && !project) {
    // Projetos não são guardados: recarregar dentro do editor volta ao início.
    history.replaceState(null, '', ROUTES.home);
    hash = ROUTES.home;
  }
  const view = hash === ROUTES.train ? 'editor' : hash === ROUTES.about ? 'about' : 'home';
  currentRoute = ROUTES[view === 'editor' ? 'train' : view];
  if (view !== 'editor') releaseMedia();
  $('#home').hidden = view !== 'home';
  $('#about').hidden = view !== 'about';
  $('#editor').hidden = view !== 'editor';
  closeDrawer();
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', () => {
  if (location.hash.startsWith('#chave=')) {
    receiveKey();
    return;
  }
  route();
});

// ---------- Menu ☰ ----------

function openDrawer() {
  $('#drawer').hidden = false;
  $('#menuButton').setAttribute('aria-expanded', 'true');
  document.body.classList.add('drawer-open');
  $('#menuDownload').disabled = !project;
}

function closeDrawer() {
  $('#drawer').hidden = true;
  $('#menuButton').setAttribute('aria-expanded', 'false');
  document.body.classList.remove('drawer-open');
}

$('#menuButton').onclick = event => {
  event.stopPropagation();
  if ($('#drawer').hidden) openDrawer();
  else closeDrawer();
};
document.addEventListener('click', event => {
  if (!$('#drawer').hidden && !event.target.closest('#drawer, #menuButton')) closeDrawer();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeDrawer();
});
$('#menuNew').onclick = () => go(ROUTES.home);
$('#menuOpen').onclick = () => { closeDrawer(); $('#projectFile').click(); };
$('#menuDownload').onclick = () => { closeDrawer(); downloadProject(); };
$('#menuAbout').onclick = () => go(ROUTES.about);
$('#brand').onclick = event => {
  event.preventDefault();
  go(ROUTES.home);
};

// Botões X dos diálogos.
for (const button of document.querySelectorAll('dialog [data-close]')) {
  button.onclick = () => button.closest('dialog').close();
}
$('#notice').onclick = () => notify('');

// ---------- Classes ----------

function dataChanged() {
  if (model) {
    stale = true;
    tester.stop();
    tester.clear();
  }
  refresh();
}

// Cartão Training fora do treino: "Train Model" (com o motivo, se ainda não dá para treinar) ou "Model Trained".
// Dados mudaram depois do treino → volta a "Train Model", como no TM.
function updateStatus() {
  const { ready, reason } = trainableClasses(project.classes, engine());
  if (model && !stale) setTrainingState('trained', { note: model.warning || '' });
  else setTrainingState('idle', { ready, note: reason });
}

const cardContext = () => ({
  engine: engine(),
  project,
  notify,
  changed: dataChanged,
  beforeCapture: () => { stopRecording(); tester.stop(); },
  renamed(cls) {
    // Renomear não exige treinar de novo: o nome só vai no metadata.json.
    const trained = trainedIds.indexOf(cls.id);
    if (model && !stale && trained >= 0) {
      model.setLabel(trained, classLabel(cls, project.classes.indexOf(cls)));
      markModelChanged(model);
    }
    tester.update(); // nome novo nas barras do "Output"
  },
  remove(cls) {
    if (cls.samples.length && !confirm(`Delete “${cls.name}” and its ${cls.samples.length} samples?`)) return false;
    releaseMedia();
    project.classes.splice(project.classes.indexOf(cls), 1);
    renderClasses();
    dataChanged();
    return true;
  },
});

function renderClasses() {
  const context = cardContext();
  $('#classList').replaceChildren(...project.classes.map(cls => classCard(cls, context)));
}

$('#addClass').onclick = () => {
  releaseMedia();
  project.classes.push({ id: newId(), name: nextClassName(project.classes), disabled: false, samples: [] });
  $('#classList').append(classCard(project.classes.at(-1), cardContext()));
  dataChanged();
};

// ---------- Treinamento ----------

function discardModel() {
  tester.stop();
  tester.clear();
  const previous = model;
  model = null;
  stale = false;
  clearTrainingHistory();
  // Liberar memória não pode impedir o próximo passo.
  Promise.resolve().then(() => previous?.dispose()).catch(() => {});
}

// Classes desabilitadas ou sem amostras ficam fora; o treino exige 2 classes com o mínimo.
const canTrain = () => trainableClasses(project.classes, engine()).ready;

// Valores do formulário "Advanced" → parâmetros dentro dos limites (os mesmos de um arquivo de projeto).
function changeParams(values) {
  return setParams(cleanParams(values, engine().params));
}

function resetParams() {
  return setParams({ ...engine().params });
}

// Mudar Epochs, Batch Size ou Learning Rate depois do treino volta o botão a "Train Model".
function setParams(params) {
  project.params = params;
  const same = trainedParams && Object.keys(params).every(key => params[key] === trainedParams[key]);
  if (model && !stale && !same) dataChanged();
  return params;
}

async function train() {
  if (busy || !canTrain()) return;
  if (!window.tf) {
    notify('Could not load the training library. Check your internet connection and reload the page.');
    return;
  }
  releaseMedia();
  discardModel();
  notify('');
  setBusy(true);
  $('#classColumn').inert = true;
  const history = [];
  showTrainingHistory(history);
  setTrainingState('training', { text: PREPARING });
  showTabsWarning();
  const progress = (fraction, text, info) => setTrainingState('training', { text, ...info });
  try {
    const used = trainableClasses(project.classes, engine()).classes;
    const classes = used.map(cls => ({ name: classLabel(cls, project.classes.indexOf(cls)), samples: cls.samples }));
    trainedIds = used.map(cls => cls.id);
    const params = { ...project.params };
    model = await engine().train(classes, params, progress, history);
    trainedParams = params;
  } catch (error) {
    console.error(error);
    clearTrainingHistory();
    notify(`Training failed. Please try again. (${error.message || error})`);
  } finally {
    $('#classColumn').inert = false;
    setBusy(false);
  }
  // Como no Teachable Machine, a prévia começa sozinha quando o treino termina (os três tipos).
  if (model && location.hash === ROUTES.train) tester.start();
}

// ---------- Export Model ----------

// Como no TM, "Export Model" continua habilitado depois de mudar as amostras; a janela abre,
// mas não envia nem baixa um modelo que não corresponde mais às amostras (stale).
$('#exportButton').onclick = () => {
  if (busy || !model) return;
  openExportDialog({
    engine: engine(), model, project, serverAvailable, stale, publishKey: localStorage.getItem('publishKey') || '',
  });
};

// ---------- Estado da tela ----------

function setBusy(value) {
  busy = value;
  // Sair do projeto no meio de um treino/envio perderia o resultado.
  $('.tm-header').inert = value;
  if (value) closeDrawer();
  refresh();
}

function refresh() {
  if (!project) return;
  if (!busy) updateStatus();
  tester.update();
  $('#exportButton').disabled = !model || busy;
}

// ---------- Início ----------

// O link de apresentação traz a chave de publicação depois do "#", que não é enviado ao servidor.
function receiveKey() {
  const shared = location.hash.match(/^#chave=([A-Za-z0-9_-]{16,})$/);
  if (shared) localStorage.setItem('publishKey', shared[1]);
  // Um link com chave aberto com o editor na tela não tira a pessoa do projeto.
  history.replaceState(null, '', location.pathname + location.search + (currentRoute ?? ROUTES.home));
  route();
}

// Os botões que abrem arquivos também funcionam pelo teclado.
document.addEventListener('keydown', event => {
  if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('label.button, label.gray-button, label.dropzone')) {
    event.preventDefault();
    event.target.querySelector('input').click();
  }
});

async function start() {
  renderTrainingCard({ onTrain: train, params: ENGINES.image.params, onParams: changeParams, onReset: resetParams });
  watchLinks($('#links'), $('#classList'), $('#trainingCard'), $('#previewCard'));
  fillIcons();
  renderHome({ onCreate: newProject, onOpenFile: openProjectFile });
  if (location.hash.startsWith('#chave=')) receiveKey();
  else route();

  if (!window.isSecureContext) {
    notify('Webcam and microphone need a secure (https://) address. Open Zoom Treinador from an https:// link.');
  }
  navigator.serviceWorker?.register('sw.js').catch(error => console.warn('No offline mode:', error));

  // Versões antigas guardavam um token do GitHub neste aparelho; a publicação agora é só pelo servidor.
  localStorage.removeItem('treinador-github');
  // A resposta anterior vale enquanto o aparelho estiver sem rede.
  serverAvailable = localStorage.getItem('serverMode') === 'sim';
  try {
    const response = await fetch('api/config');
    const config = response.ok ? await response.json() : null;
    serverAvailable = typeof config?.requiresKey === 'boolean';
    localStorage.setItem('serverMode', serverAvailable ? 'sim' : 'não');
  } catch { /* sem rede */ }
}

start().catch(error => notify(`Could not start the app: ${error.message || error}`));
