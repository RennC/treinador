// Funções compartilhadas pelos três tipos de projeto.
const loaded = new Map();

// Textos do cartão Training, iguais aos do TM.
export const DOWNLOADING = 'The training model is downloading. Please wait...';
export const PREPARING = 'Preparing training data...';

// Bibliotecas dos códigos da janela "Export Model" (versões fixas: as de "latest" podem deixar de funcionar).
export const TFJS = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@1.3.1/dist/tf.min.js';
export const P5_SCRIPTS = `<script src="https://cdnjs.cloudflare.com/ajax/libs/p5.js/0.9.0/p5.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/p5.js/0.9.0/addons/p5.dom.min.js"></script>
<script src="https://unpkg.com/ml5@0.12.2/dist/ml5.min.js"></script>`;

export function loadScript(url) {
  if (!loaded.has(url)) {
    loaded.set(url, new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = url;
      script.crossOrigin = 'anonymous';
      script.onload = resolve;
      script.onerror = () => {
        loaded.delete(url);
        script.remove();
        reject(new Error('Could not load the training library. Check your internet connection and try again.'));
      };
      document.head.append(script);
    }));
  }
  return loaded.get(url);
}

// onload em vez de decode(): decode() pode ficar parado quando a tela não está sendo desenhada.
export const loadImage = src => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('A sample is damaged. Delete it and add it again.'));
  image.src = src;
});

const toBase64 = buffer => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(new Blob([buffer]));
});

// Converte um modelo treinado nos três arquivos que o link publica.
export async function exportFiles(save, metadata) {
  let files;
  await save(tf.io.withSaveHandler(async artifacts => {
    files = {
      model: {
        modelTopology: artifacts.modelTopology,
        format: 'layers-model',
        generatedBy: `TensorFlow.js tfjs-layers v${tf.version['tfjs-layers']}`,
        convertedBy: null,
        weightsManifest: [{ paths: ['./model.weights.bin'], weights: artifacts.weightSpecs }],
      },
      weights: await toBase64(artifacts.weightData),
    };
    return { modelArtifactsInfo: { dateSaved: new Date(), modelTopologyType: 'JSON' } };
  }));
  files.metadata = { ...metadata, timeStamp: new Date().toISOString() };
  return files;
}

// Percorre as amostras informando o andamento, sem travar a tela.
export async function forEachSample(classes, progress, handle) {
  const total = classes.reduce((sum, c) => sum + c.samples.length, 0);
  let done = 0;
  for (const [index, cls] of classes.entries()) {
    for (const sample of cls.samples) {
      await handle(index, sample);
      if (++done % 5 === 0 || done === total) {
        progress(done / total, PREPARING);
        await new Promise(resolve => setTimeout(resolve));
      }
    }
  }
}

// "MM:SS - época / épocas", como o TM mostra abaixo do botão durante o treino.
export const epochText = (milliseconds, epoch, epochs) => {
  const seconds = Math.floor(milliseconds / 1000);
  const two = value => String(value).padStart(2, '0');
  return `${two(Math.floor(seconds / 60))}:${two(seconds % 60)} - ${epoch} / ${epochs}`;
};

// `history` (opcional): recebe { epoch, acc, loss, val_acc, val_loss } a cada época (epoch começa em 0, como no TF.js),
// para os gráficos do "Under the hood".
export const epochCallbacks = (epochs, progress, last, history) => {
  const started = Date.now();
  return {
    onEpochEnd: async (epoch, logs = {}) => {
      Object.assign(last, logs);
      history?.push({ epoch, acc: logs.acc, loss: logs.loss, val_acc: logs.val_acc, val_loss: logs.val_loss });
      progress((epoch + 1) / epochs, epochText(Date.now() - started, epoch + 1, epochs), { epoch: epoch + 1, epochs, started });
      await globalThis.tf?.nextFrame();
    },
  };
};
