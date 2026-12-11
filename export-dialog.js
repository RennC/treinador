// Janela "Export Model", como a do Teachable Machine: abas Tensorflow.js / Tensorflow / Tensorflow Lite,
// "Upload (shareable link)" (servidor próprio) ou "Download" (ZIP) e códigos Javascript / p5.js.
import { publishToServer } from './publish.js';
import { makeZip } from './zip.js';
import { safeFileName, saveBlob, base64Bytes } from './download.js';
import { icon } from './icons.js';

const $ = selector => document.querySelector(selector);
const dialog = $('#exportDialog');

// Endereço do código antes de haver link (o TM usa o mesmo).
const LOCAL_FOLDER = './my_model/';
const STALE = 'Your project changed after training. Click “Train Model” again before exporting your model.';
const NO_SERVER = 'Uploading is not available in this version of Zoom Treinador. Choose “Download” to save your model.';
const INTROS = {
  javascript: ['Learn more about how to use the code snippet in the ', 'library documentation', '.'],
  p5: ['Open up the code snippet below directly in the ', 'p5.js Web Editor', '.'],
};
const INTRO_LINKS = { image: 'https://www.npmjs.com/package/@teachablemachine/image', pose: 'https://www.npmjs.com/package/@teachablemachine/pose', audio: 'https://github.com/tensorflow/tfjs-models/tree/master/speech-commands' };

let current = null;     // { engine, model, project, serverAvailable, stale, publishKey }
let mode = 'upload';    // 'upload' | 'download'
let snippetTab = 'javascript';
let working = false;    // enviando ou montando o ZIP
let status = '';
const uploadedModels = new WeakSet(); // modelos que já estão no link

// Renomear uma classe muda o metadata.json: o link ainda tem os nomes antigos até atualizar.
export function markModelChanged(model) {
  if (model) uploadedModels.delete(model);
}

export function openExportDialog(options) {
  current = options;
  mode = current.serverAvailable ? 'upload' : 'download';
  status = '';
  showPanel('tfjs');
  render();
  dialog.showModal();
}

function showPanel(name) {
  for (const tab of dialog.querySelectorAll('.export-tabs [role=tab]')) tab.setAttribute('aria-selected', String(tab.dataset.panel === name));
  for (const panel of dialog.querySelectorAll('.export-body > section')) panel.hidden = panel.dataset.panel !== name;
}

function render() {
  const { engine, model, project, serverAvailable, stale } = current;
  const published = project.published;
  const upload = mode === 'upload';

  for (const radio of dialog.querySelectorAll('input[name=exportMode]')) {
    radio.checked = radio.value === mode;
    radio.disabled = working;
  }
  const action = $('#exportAction');
  const label = upload ? (published ? 'Update cloud model' : 'Upload my model') : 'Download my model';
  action.replaceChildren(icon(upload ? 'upload' : 'download'), Object.assign(document.createElement('span'), { textContent: label }));
  action.disabled = working || stale || (upload && !serverAvailable);
  $('#exportClose').disabled = working;

  $('#linkBox').hidden = !upload;
  const link = $('#modelLink');
  link.textContent = published ? published.url : `${location.origin}/models/[...]`;
  link.classList.toggle('empty', !published);
  $('#copyLink').disabled = !published;

  let text = status;
  if (!text && stale) text = STALE;
  else if (!text && upload && !serverAvailable) text = NO_SERVER;
  else if (!text && upload && published && !uploadedModels.has(model)) {
    text = 'This link still has your previous model. Click “Update cloud model” to send the new one.';
  }
  $('#exportStatus').textContent = text;

  for (const tab of dialog.querySelectorAll('.snippet-tabs [role=tab]')) tab.setAttribute('aria-selected', String(tab.dataset.snippet === snippetTab));
  const [before, linkText, after] = INTROS[snippetTab];
  const anchor = Object.assign(document.createElement('a'), {
    href: snippetTab === 'p5' ? 'https://editor.p5js.org/' : INTRO_LINKS[project.type],
    target: '_blank', rel: 'noopener', textContent: linkText,
  });
  $('#snippetIntro').replaceChildren(before, anchor, after);
  $('#snippet').textContent = engine.snippets[snippetTab](upload && published ? published.url : LOCAL_FOLDER);
}

// ---------- Upload ----------

function uploadError(error, target) {
  if (error.status === 401) return 'Uploading needs your teacher’s link. Open Zoom Treinador again from your teacher’s latest link.';
  if (error.status === 403 || error.status === 404) {
    target.published = null; // o próximo envio gera um link novo
    return 'This link can no longer be updated. Click “Upload my model” to get a new link.';
  }
  if (error.status === 413) return 'Your model is too big to upload.';
  if (!error.status) return 'Could not reach the server. Check your connection and try again.';
  return `Upload failed. Please try again. (${error.status})`;
}

async function upload() {
  const { model, project, publishKey, serverAvailable } = current;
  if (!serverAvailable) return;
  const previous = project.published ?? null;
  let files;
  setWorking(previous ? 'Updating your cloud model…' : 'Uploading your model…');
  try {
    files = await model.export();
  } catch (error) {
    return setWorking(false, `Could not export your model. (${error.message || error})`);
  }
  try {
    project.published = await publishToServer(files, previous, publishKey || '');
    uploadedModels.add(model);
    setWorking(false, previous ? 'Your cloud model was updated. The link stays the same.' : 'Your model was uploaded.');
  } catch (error) {
    setWorking(false, uploadError(error, project));
  }
}

// ---------- Download ----------

async function download() {
  const { model, project } = current;
  setWorking('Preparing your download…');
  try {
    const files = await model.export();
    const zip = makeZip([
      { name: 'model.json', data: JSON.stringify(files.model) },
      { name: 'metadata.json', data: JSON.stringify(files.metadata) },
      { name: 'model.weights.bin', data: base64Bytes(files.weights) },
    ]);
    saveBlob(zip, `${safeFileName(project.name) || `zoom-treinador-${project.type}`}-model.zip`);
    setWorking(false, '');
  } catch (error) {
    setWorking(false, `Could not export your model. (${error.message || error})`);
  }
}

function setWorking(value, message) {
  working = Boolean(value);
  status = typeof value === 'string' ? value : message;
  render();
}

// ---------- Copiar ----------

async function copyText(text, fallbackNode) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const range = document.createRange();
    range.selectNodeContents(fallbackNode);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    document.execCommand('copy');
  }
}

function flash(button) {
  button.textContent = 'Copied';
  setTimeout(() => { button.textContent = 'Copy'; }, 1500);
}

// ---------- Eventos ----------

$('#exportClose').onclick = () => dialog.close();
// Fechar no meio de um envio deixaria o link sem resposta.
dialog.addEventListener('cancel', event => { if (working) event.preventDefault(); });
for (const tab of dialog.querySelectorAll('.export-tabs [role=tab]')) tab.onclick = () => showPanel(tab.dataset.panel);
for (const tab of dialog.querySelectorAll('.snippet-tabs [role=tab]')) {
  tab.onclick = () => { snippetTab = tab.dataset.snippet; render(); };
}
for (const radio of dialog.querySelectorAll('input[name=exportMode]')) {
  radio.onchange = () => { mode = radio.value; status = ''; render(); };
}
$('#exportAction').onclick = () => {
  if (working || current.stale) return;
  if (mode === 'upload') upload();
  else download();
};
$('#copyLink').onclick = async () => {
  if (!current?.project.published) return;
  await copyText(current.project.published.url, $('#modelLink'));
  flash($('#copyLink'));
};
$('#copySnippet').onclick = async () => {
  await copyText($('#snippet').textContent, $('#snippet'));
  flash($('#copySnippet'));
};
