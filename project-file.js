// Arquivo de projeto: o único jeito de um projeto sair do navegador.
// Módulo puro (sem DOM), testável no Node.

const FORMAT = 'zoom-treinador-project';
const TYPES = ['image', 'pose', 'audio'];
const INVALID = 'This file is not a Zoom Treinador project.';

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Imagem: data URL (string). Pose: { image, view }. Áudio: { data: Float32Array, frameSize }.
const packSample = sample => {
  if (!ArrayBuffer.isView(sample?.data)) return sample;
  return { ...sample, data: Array.from(sample.data) };
};

const isImage = value => typeof value === 'string' && value.startsWith('data:image/');

// Confere o formato de cada amostra: uma amostra estragada derrubaria o cartão depois de o projeto atual já ter sido trocado.
const unpackSample = (sample, type) => {
  if (type === 'image') {
    if (!isImage(sample)) throw new Error(INVALID);
    return sample;
  }
  if (type === 'pose') {
    if (!isImage(sample?.image) || !isImage(sample.view)) throw new Error(INVALID);
    return { image: sample.image, view: sample.view };
  }
  if (!Array.isArray(sample?.data) || !sample.data.every(Number.isFinite)
    || !Number.isInteger(sample.frameSize) || sample.frameSize <= 0) throw new Error(INVALID);
  return { ...sample, data: Float32Array.from(sample.data) };
};

// Parâmetros de treino: mesmos limites do formulário "Advanced"; batch size só da lista.
export const BATCH_SIZES = [16, 32, 64, 128, 256, 512];
const within = (value, min, max, fallback) => Number.isFinite(value) && value >= min ? Math.min(value, max) : fallback;

export function cleanParams(params, defaults) {
  const given = params && typeof params === 'object' ? params : {};
  const batchSize = Number(given.batchSize);
  return {
    epochs: Math.round(within(Number(given.epochs ?? NaN), 1, 1000, defaults.epochs)),
    batchSize: BATCH_SIZES.includes(batchSize) ? batchSize : defaults.batchSize,
    learningRate: within(Number(given.learningRate ?? NaN), 0.00001, 1, defaults.learningRate),
  };
}

export function toProjectFile(project) {
  return JSON.stringify({
    format: FORMAT,
    version: 1,
    type: project.type,
    name: project.name,
    params: project.params,
    classes: project.classes.map(cls => ({
      name: cls.name,
      disabled: Boolean(cls.disabled),
      samples: cls.samples.map(packSample),
    })),
  });
}

export function fromProjectFile(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error(INVALID);
  }
  if (file?.format !== FORMAT || !TYPES.includes(file.type) || !Array.isArray(file.classes)
    || !file.params || typeof file.params !== 'object') throw new Error(INVALID);
  return {
    id: newId(),
    type: file.type,
    name: typeof file.name === 'string' ? file.name : '',
    params: { ...file.params },
    classes: file.classes.map(cls => {
      if (!cls || typeof cls.name !== 'string' || !Array.isArray(cls.samples)) throw new Error(INVALID);
      return {
        id: newId(),
        name: cls.name,
        disabled: Boolean(cls.disabled),
        samples: cls.samples.map(sample => unpackSample(sample, file.type)),
      };
    }),
  };
}
