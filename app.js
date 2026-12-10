import { store } from './store.js';
import { closeCamera } from './camera.js';
import { ENGINES } from './engines/index.js';
import { classCard, stopRecording, el } from './cards.js';
import { createTester } from './tester.js';
import { renderHome } from './home.js';
import { celebrate, setupCalmButton } from './festa.js';
import {
  githubSettings, checkSettings, saveGitHubSettings, forgetGitHub, testGitHub, repoName, siteUrl,
  publishToGitHub, publishToServer, previewPage, waitUntilLive,
} from './publish.js';
import { PLAYGROUND_START, sendToPlayground, hasPlayground } from './playground.js';

const $ = selector => document.querySelector(selector);
// Nome do bloco da extensão TM2Scratch do NOUS para cada tipo de modelo.
const NOUS_BLOCKS = {
  image: 'image classification model URL',
  pose: 'pose classification model URL',
  audio: 'audio classification model URL',
};
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

let projects = [];
let project;
let model = null;      // modelo treinado, em memória
let stale = false;     // amostras/classes mudaram depois do treino
let busy = false;      // treinando ou publicando
let saveTimer = null;
let serverAvailable = false; // há um server.js atendendo este endereço
let publication = 0;
let playgroundAvailable = false; // há uma cópia do playground ao lado do app

const engine = () => ENGINES[project.type];
const labelOf = (cls, index) => cls.name.trim() || `Classe ${index + 1}`;

function notify(message) {
  $('#notice').textContent = message || '';
  $('#notice').hidden = !message;
  if (message) $('#notice').scrollIntoView({ block: 'nearest' });
}

const tester = createTester({
  getTarget: () => model && !stale && !busy ? { engine: engine(), model } : null,
  notify,
  beforeStart: stopRecording,
});

// Libera câmera e microfone.
function releaseMedia() {
  stopRecording();
  tester.stop();
  closeCamera();
}

// ---------- Projetos ----------

function blankProject(type, name) {
  return {
    id: newId(),
    type,
    name,
    updatedAt: Date.now(),
    classes: ENGINES[type].defaultClasses().map(className => ({ id: newId(), name: className, samples: [] })),
    params: { ...ENGINES[type].params },
    published: null,
  };
}

async function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!project) return;
  try {
    await store.put(project);
  } catch (error) {
    notify(`Não foi possível salvar o projeto no tablet: ${error?.message || error}`);
  }
}

function save() {
  project.updatedAt = Date.now();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 400);
}

function showProject(next) {
  releaseMedia();
  discardModel();
  project = next;
  localStorage.setItem('lastProject', project.id);
  $('#projectName').value = project.name;
  $('#epochs').value = project.params.epochs;
  $('#batchSize').value = project.params.batchSize;
  $('#learningRate').value = project.params.learningRate;
  $('#previewPanel').dataset.media = engine().media;
  $('#editor').dataset.type = $('#previewPanel').dataset.type = project.type;
  $('#overlay').getContext('2d').clearRect(0, 0, $('#overlay').width, $('#overlay').height);
  updateStatus();
  notify('');
  renderClasses();
  refresh();
}

// ---------- Telas ----------

// "#projeto" mostra o projeto aberto; sem isso, a tela inicial. Assim o botão voltar do Android funciona.
function showView() {
  const editing = location.hash === '#projeto' && Boolean(project);
  if (!editing) {
    releaseMedia();
    notify('');
    renderHome({ projects, onCreate: createProject, onOpen: openProject });
  }
  $('#home').hidden = editing;
  $('#editor').hidden = $('#projectBar').hidden = !editing;
  $('#params').open = false;
}

function openEditor() {
  location.hash = 'projeto';
  showView();
  window.scrollTo(0, 0);
}

function goHome() {
  if (busy) return;
  location.hash = '';
  showView();
  window.scrollTo(0, 0);
}

async function openProject(next) {
  // Voltar ao mesmo projeto mantém o modelo já treinado.
  if (next !== project) {
    await flush();
    showProject(next);
  }
  openEditor();
}

async function createProject(type) {
  await flush();
  let number = projects.length + 1;
  while (projects.some(p => p.name === `Projeto ${number}`)) number++;
  const next = blankProject(type, `Projeto ${number}`);
  projects.unshift(next);
  showProject(next);
  openEditor();
  await flush();
}

// ---------- Classes ----------

function dataChanged() {
  if (model) {
    stale = true;
    tester.stop();
    tester.clear();
  }
  updateStatus();
  save();
  refresh();
}

// Orienta o próximo passo. Mensagens de resultado ou erro ficam até os dados mudarem.
function updateStatus() {
  if ($('#downloadStatus')) $('#downloadStatus').hidden = true;
  hidePlaygroundResult();
  let training = 'Tudo pronto. Toque em Treinar.';
  if (model && stale) training = 'Os exemplos mudaram. Toque em Treinar de novo.';
  else if (project.classes.length < 2) training = 'Crie pelo menos 2 classes.';
  else if (!canTrain()) training = engine().requirement;
  $('#trainStatus').textContent = training;
  $('#trainWarning').hidden = true;
  $('#publishStatus').textContent = model && stale
    ? 'Treine de novo antes de gerar o link.'
    : '';
}

const cardContext = () => ({
  engine: engine(),
  project,
  notify,
  changed: dataChanged,
  save,
  beforeCapture: () => { stopRecording(); tester.stop(); },
  renamed(cls) {
    // Renomear não exige treinar de novo: o nome só vai no metadata.json.
    const index = project.classes.indexOf(cls);
    if (model && !stale) model.setLabel(index, labelOf(cls, index));
    save();
  },
  remove(cls) {
    if (cls.samples.length && !confirm(`Apagar "${cls.name}" e os ${cls.samples.length} exemplos dela?`)) return;
    releaseMedia();
    project.classes.splice(project.classes.indexOf(cls), 1);
    renderClasses();
    dataChanged();
  },
});

function renderClasses() {
  const context = cardContext();
  $('#classList').replaceChildren(...project.classes.map(cls => classCard(cls, context)));
}

// ---------- Treinamento ----------

function discardModel() {
  tester.stop();
  tester.clear();
  const previous = model;
  model = null;
  stale = false;
  // Liberar memória não pode impedir o próximo passo.
  Promise.resolve().then(() => previous?.dispose()).catch(() => {});
}

const canTrain = () => project.classes.length >= 2
  && project.classes.every((cls, index) => cls.samples.length >= engine().minimum(index));

function readParams() {
  const defaults = engine().params;
  const clamp = (value, min, max, fallback) => Number.isFinite(value) && value >= min ? Math.min(value, max) : fallback;
  project.params = {
    epochs: Math.round(clamp($('#epochs').valueAsNumber, 1, 1000, defaults.epochs)),
    batchSize: Number($('#batchSize').value),
    learningRate: clamp($('#learningRate').valueAsNumber, 0.00001, 1, defaults.learningRate),
  };
  $('#epochs').value = project.params.epochs;
  $('#learningRate').value = project.params.learningRate;
  save();
}

async function train() {
  if (busy || !canTrain()) return;
  if (!window.tf) {
    notify('Não consegui carregar. Verifique a internet e abra a página de novo.');
    return;
  }
  readParams();
  releaseMedia();
  discardModel();
  notify('');
  hidePlaygroundResult();
  setBusy(true);
  $('#classesPanel').inert = true;
  const status = $('#trainStatus');
  const bar = $('#trainProgress');
  bar.hidden = false;
  $('#trainWarning').hidden = true;
  const progress = (fraction, text) => {
    if (fraction === null) bar.removeAttribute('value');
    else bar.value = fraction;
    status.textContent = text;
  };
  try {
    const classes = project.classes.map((cls, index) => ({ name: labelOf(cls, index), samples: cls.samples }));
    model = await engine().train(classes, project.params, progress);
    status.textContent = 'Oba! Treino concluído. Agora teste.';
    celebrate();
    $('#trainWarning').textContent = model.warning || '';
    $('#trainWarning').hidden = !model.warning;
    $('#publishStatus').textContent = '';
  } catch (error) {
    console.error(error);
    status.textContent = 'O treino não funcionou.';
    notify(`O treino não funcionou. Tente de novo. (${error.message || error})`);
  } finally {
    bar.hidden = true;
    $('#classesPanel').inert = false;
    setBusy(false);
  }
  // Como no Teachable Machine, o teste começa sozinho quando o treino termina.
  if (model && engine().autoPreview && location.hash === '#projeto') tester.start();
}

// ---------- Publicação ----------

// Com servidor próprio ninguém precisa de token; o GitHub é usado só quando não há servidor.
const publishMode = () => serverAvailable ? 'server' : 'github';

// O link só pode ser atualizado no mesmo lugar em que foi criado.
function updatableLink() {
  const published = project.published;
  if (!published || (published.target || 'server') !== publishMode()) return null;
  if (published.target === 'github' && published.repo !== repoName(githubSettings() ?? { owner: '', repo: '' })) return null;
  return published;
}

async function publish(asNew) {
  if (busy || !model || stale) return;
  const mode = publishMode();
  const settings = githubSettings();
  const status = $('#publishStatus');
  if (mode === 'github' && !settings) {
    status.textContent = 'Peça ao professor: falta preencher "Publicação no GitHub Pages" e tocar em Salvar.';
    $('#githubPanel').open = true;
    return;
  }
  const previous = asNew ? null : updatableLink();
  const target = project;
  const current = ++publication;
  tester.stop();
  setBusy(true);
  status.textContent = 'Gerando o link…';
  try {
    const files = await model.export();
    if (mode === 'github') {
      const page = await previewPage(new URL('./', location.href).href);
      target.published = await publishToGitHub(files, previous, settings, page);
    } else {
      target.published = await publishToServer(files, previous, localStorage.getItem('publishKey') || '');
    }
    await flush();
    const done = previous ? 'Link atualizado!' : 'Link pronto!';
    if (mode === 'server') {
      status.textContent = `${done} Copie e cole no NOUS.`;
    } else {
      status.textContent = 'Quase lá! O link leva alguns minutos para funcionar. Espere o aviso.';
      // A espera não trava a tela; a mensagem só vale se nada mais recente aconteceu.
      waitUntilLive(target.published.url, files.metadata.timeStamp).then(live => {
        if (current !== publication || project !== target || stale) return;
        status.textContent = live
          ? `${done} Copie e cole no NOUS.`
          : 'O link ainda não está funcionando. Espere mais um pouco; se continuar, chame o professor.';
      });
    }
  } catch (error) {
    if (mode === 'server' && /chave de publicação/i.test(error.message)) {
      status.textContent = 'Peça ao professor: abra o Treinador de novo pelo link ou QR code mais recente.';
    } else {
      status.textContent = `Falha ao publicar: ${error.message}`;
    }
  } finally {
    setBusy(false);
  }
}

// ---------- Baixar em arquivo ----------

const safeFileName = name => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'projeto';

// Um único arquivo com a estrutura, as classes e os pesos, para abrir sem publicar o modelo.
async function download() {
  if (busy || !model || stale) return;
  const status = $('#downloadStatus');
  const name = `${safeFileName(project.name)}-modelo.json`;
  tester.stop();
  setBusy(true);
  status.hidden = false;
  status.textContent = 'Preparando o arquivo…';
  try {
    const content = new Blob([JSON.stringify(await model.export())], { type: 'application/json' });
    const link = el('a', { href: URL.createObjectURL(content), download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    status.textContent = `Arquivo "${name}" enviado para a pasta de downloads.`;
  } catch (error) {
    status.textContent = `Não foi possível baixar: ${error.message || error}`;
  } finally {
    setBusy(false);
  }
}

// O botão pode faltar por alguns minutos se o navegador ainda tiver a página antiga guardada.
if ($('#downloadButton')) $('#downloadButton').onclick = download;

// ---------- Enviar para o playground ----------

function hidePlaygroundResult() {
  if (!$('#playgroundStatus')) return;
  $('#playgroundStatus').hidden = $('#playgroundLink').hidden = true;
}

async function toPlayground() {
  if (busy || !model || stale) return;
  const status = $('#playgroundStatus');
  tester.stop();
  setBusy(true);
  hidePlaygroundResult();
  status.hidden = false;
  status.textContent = 'Enviando o modelo…';
  try {
    await sendToPlayground(await model.export(), project.name);
    status.textContent = 'Modelo enviado! Abra o playground e clique na bandeira verde.';
    // Um toque separado para abrir evita o bloqueio de janelas de alguns navegadores.
    $('#playgroundLink').href = PLAYGROUND_START;
    $('#playgroundLink').hidden = false;
  } catch (error) {
    status.textContent = `Não foi possível enviar: ${error.message || error}`;
  } finally {
    setBusy(false);
  }
}

if ($('#playgroundButton')) $('#playgroundButton').onclick = toPlayground;

// ---------- Configuração do GitHub ----------

const GITHUB_FIELDS = { owner: '#ghOwner', repo: '#ghRepo', branch: '#ghBranch', token: '#ghToken', site: '#ghSite' };

function fillGitHubForm() {
  const saved = githubSettings();
  // No próprio GitHub Pages o usuário já aparece no endereço.
  const owner = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '';
  for (const [key, selector] of Object.entries(GITHUB_FIELDS)) {
    $(selector).value = saved?.[key] ?? (key === 'owner' ? owner : '');
  }
}

$('#ghSave').onclick = async () => {
  const status = $('#ghStatus');
  const input = Object.fromEntries(Object.entries(GITHUB_FIELDS).map(([key, selector]) => [key, $(selector).value]));
  $('#ghSave').disabled = true;
  try {
    const settings = checkSettings(input);
    status.textContent = 'Conferindo o repositório…';
    await testGitHub(settings);
    saveGitHubSettings(settings);
    status.textContent = `Repositório encontrado. Os links começarão com ${siteUrl(settings)}models/. A permissão de escrita é confirmada na primeira publicação.`;
  } catch (error) {
    status.textContent = `Não foi salvo: ${error.message}`;
  } finally {
    $('#ghSave').disabled = false;
    if (project) refresh();
  }
};

$('#ghForget').onclick = () => {
  forgetGitHub();
  fillGitHubForm();
  $('#ghStatus').textContent = 'Token apagado deste aparelho.';
  if (project) refresh();
};

$('#publishButton').onclick = () => publish(false);
$('#publishNewButton').onclick = () => publish(true);
$('#copyLink').onclick = async () => {
  const input = $('#modelLink');
  try {
    await navigator.clipboard.writeText(input.value);
  } catch {
    input.select();
    document.execCommand('copy');
  }
  $('#publishStatus').textContent = 'Link copiado.';
};
$('#shareLink').hidden = !navigator.share;
$('#shareLink').onclick = () => navigator.share({ title: project.name, url: $('#modelLink').value }).catch(() => {});

// ---------- Estado da tela ----------

// Explica ao estudante o que falta para usar o modelo.
function updateUseHelp() {
  let text = 'Treine o modelo primeiro.';
  if (model && !stale) {
    text = $('#playgroundBox').hidden
      ? 'Gere o link para usar o seu modelo no NOUS.'
      : 'Escolha onde você vai usar o seu modelo.';
  }
  $('#useHelp').textContent = text;
  $('#nousBlock').textContent = NOUS_BLOCKS[project.type];
}

function setBusy(value) {
  busy = value;
  // Sair do projeto ou excluí-lo no meio de um treino/envio perderia o resultado.
  $('header').inert = value;
  $('#deleteProject').disabled = value;
  refresh();
}

function refresh() {
  const ready = Boolean(model) && !stale && !busy;
  $('#trainButton').disabled = busy || !canTrain();
  tester.update();
  $('#classesPanel .done').hidden = !canTrain();
  $('#trainPanel .done').hidden = !model || stale;
  // O playground recebe só modelos de imagem; o link para o NOUS vale para os três tipos.
  $('#playgroundBox').hidden = !playgroundAvailable || project.type !== 'image';
  updateUseHelp();

  const downloadButton = $('#downloadButton');
  if (downloadButton) {
    // Por enquanto o arquivo só é lido pelo atalho do RAISE, testado com modelos de imagem.
    downloadButton.hidden = project.type !== 'image';
    downloadButton.disabled = !ready;
  }
  const playgroundButton = $('#playgroundButton');
  if (playgroundButton) {
    // Protótipo: só modelos de imagem.
    playgroundButton.hidden = !playgroundAvailable || project.type !== 'image';
    playgroundButton.disabled = !ready;
  }

  const published = project.published;
  const updatable = Boolean(updatableLink());
  $('#publishButton').disabled = !ready;
  $('#publishButton').textContent = updatable ? 'Atualizar o link do NOUS' : 'Gerar link para o NOUS';
  $('#publishNewButton').hidden = !updatable;
  $('#publishNewButton').disabled = !ready;
  $('#linkBox').hidden = !published;
  if (published) {
    $('#modelLink').value = published.url;
    $('#openLink').href = published.url;
    $('#snippet').textContent = engine().snippet(published.url);
  }
}

// ---------- Início ----------

$('#trainButton').onclick = train;
for (const id of ['#epochs', '#batchSize', '#learningRate']) $(id).onchange = readParams;
$('#resetParams').onclick = () => {
  project.params = { ...engine().params };
  $('#epochs').value = project.params.epochs;
  $('#batchSize').value = project.params.batchSize;
  $('#learningRate').value = project.params.learningRate;
  save();
};

$('#addClass').onclick = () => {
  releaseMedia();
  let number = project.classes.length + 1;
  while (project.classes.some(c => c.name === `Classe ${number}`)) number++;
  project.classes.push({ id: newId(), name: `Classe ${number}`, samples: [] });
  $('#classList').append(classCard(project.classes.at(-1), cardContext()));
  dataChanged();
};

$('#projectName').oninput = event => {
  project.name = event.target.value.trim() || 'Sem nome';
  save();
};

$('#homeButton').onclick = goHome;
$('.brand').onclick = event => {
  event.preventDefault();
  goHome();
};
window.addEventListener('hashchange', () => {
  if (location.hash.startsWith('#chave=')) {
    receiveKey();
  }
  // Durante um treino ou envio, o botão voltar não sai do projeto.
  if (busy && location.hash !== '#projeto') location.hash = 'projeto';
  else showView();
});

$('#deleteProject').onclick = async () => {
  if (!confirm(`Excluir o projeto "${project.name}" deste aparelho? Links já publicados continuam no ar.`)) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  releaseMedia();
  discardModel();
  const removed = project;
  await store.remove(removed.id);
  projects = projects.filter(p => p !== removed);
  project = undefined;
  goHome();
};

window.addEventListener('pagehide', () => { if (saveTimer) flush(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) flush(); });

// O link de apresentação traz a chave de publicação depois do "#", que não é enviado ao servidor.
function receiveKey() {
  const shared = location.hash.match(/^#chave=([A-Za-z0-9_-]{16,})$/);
  if (!shared) return;
  localStorage.setItem('publishKey', shared[1]);
  history.replaceState(null, '', location.pathname + location.search);
}

async function start() {
  receiveKey();
  projects = (await store.all()).sort((a, b) => b.updatedAt - a.updatedAt);
  // Projetos criados antes dos tipos são de imagem.
  for (const item of projects) item.type ??= 'image';
  // Ao recarregar dentro de um projeto, volta para ele; senão, abre a tela inicial.
  const last = projects.find(p => p.id === localStorage.getItem('lastProject'));
  if (location.hash === '#projeto' && last) showProject(last);
  showView();

  navigator.storage?.persist?.().catch(() => {});
  if (!window.isSecureContext) {
    notify('Endereço sem HTTPS: câmera ao vivo e microfone ficam bloqueados. Acesse por HTTPS.');
  }
  navigator.serviceWorker?.register('sw.js').catch(error => console.warn('Sem modo offline:', error));

  fillGitHubForm();
  hasPlayground().then(found => {
    playgroundAvailable = found;
    if (project) refresh();
  });
  // A resposta anterior vale enquanto o aparelho estiver sem rede.
  serverAvailable = localStorage.getItem('serverMode') === 'sim';
  try {
    const response = await fetch('api/config');
    const config = response.ok ? await response.json() : null;
    serverAvailable = typeof config?.requiresKey === 'boolean';
    localStorage.setItem('serverMode', serverAvailable ? 'sim' : 'não');
  } catch { /* sem rede */ }
  $('#githubPanel').hidden = serverAvailable;
  $('#githubPanel').open = !serverAvailable && !githubSettings();
  if (project) refresh();
}

setupCalmButton($('#calmButton'));

// Os botões que abrem arquivos também funcionam pelo teclado.
document.addEventListener('keydown', event => {
  if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('label.button')) {
    event.preventDefault();
    event.target.querySelector('input').click();
  }
});

start().catch(error => notify(`Não foi possível iniciar o aplicativo: ${error.message || error}`));
