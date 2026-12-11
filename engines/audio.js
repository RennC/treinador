// Spike (Tarefa 3), feito pelo código-fonte de speech-commands 0.4.0 (dist/speech-commands.js), sem microfone:
// collectExample(word, { durationSec }) FUNCIONA como gravação contínua.
//  - linhas 1676-1687: durationSec vira numFramesPerSpectrogram = ceil(durationSec / (fftSize / sampleRateHz)),
//    ou seja, 2 s => 87 frames e 20 s => 862 frames (fftSize 1024, 44100 Hz); durationMultiplier também existe.
//  - linhas 1819-1827: esse número entra no BrowserFftFeatureExtractor, que devolve UM espectrograma com todos os frames.
//  - linhas 1757-1762: o resultado (data + frameSize) é guardado no dataset e devolvido; fica normalizado no conjunto todo.
// Conferido só no código: o teste ao vivo com microfone NÃO foi feito (a Tarefa 6 deve confirmar no navegador).
// A biblioteca não tem cancelamento nem progresso; por isso recordFor usa tempo-limite, cancelRecording() e um relógio.
import { loadScript, exportFiles, epochCallbacks, DOWNLOADING, PREPARING, TFJS, P5_SCRIPTS } from './common.js';
import { splitSpectrogram, NOISE_SECONDS, CLASS_SECONDS } from './audio-split.js';

export { splitSpectrogram, NOISE_SECONDS, CLASS_SECONDS };

const LIB = 'https://cdn.jsdelivr.net/npm/@tensorflow-models/speech-commands@0.4.0/dist/speech-commands.min.js';
export const NOISE = 'Background Noise';
const RECORD_TIMEOUT = 6000;
const LISTEN = { probabilityThreshold: 0, invokeCallbackOnNoiseAndUnknown: true, overlapFactor: 0.5 };

let basePromise = null;
let recorder = null;
let queue = Promise.resolve(); // uma gravação por vez
let counter = 0;
let frames = 43; // frames de 1 s do modelo base; atualizado quando o modelo carrega
let abortCurrent = null; // interrompe a gravação em andamento

function loadBase() {
  basePromise ??= (async () => {
    await loadScript(LIB);
    const base = speechCommands.create('BROWSER_FFT');
    await base.ensureModelLoaded();
    frames = base.modelInputShape()[1];
    return base;
  })().catch(error => {
    basePromise = null;
    throw error;
  });
  return basePromise;
}

function assertMicrophone() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Your microphone needs a secure (https://) address. Open Zoom Treinador from an https:// link.');
  }
}

// Pede o microfone e o solta em seguida: a permissão é pedida aqui, fora do relógio da gravação.
export async function checkMicrophone() {
  assertMicrophone();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  stream.getTracks().forEach(track => track.stop());
}

const cancelError = () => Object.assign(new Error('Recording cancelled.'), { name: 'AbortError' });

async function recordOne(seconds, onProgress) {
  // cancelRecording() vale desde já: carregar o modelo e pedir o microfone também são interrompidos.
  let abort;
  const cancelled = new Promise((resolve, reject) => { abort = () => reject(cancelError()); });
  cancelled.catch(() => {});
  abortCurrent = abort;
  let base = null;
  let current = null;
  let timer;
  let ticker;
  try {
    base = await Promise.race([loadBase(), cancelled]);
    await Promise.race([checkMicrophone(), cancelled]);
    recorder ??= base.createTransfer(`recorder${++counter}`);
    current = recorder;
    // O tempo-limite e o progresso começam depois da permissão e do carregamento do modelo.
    const started = Date.now();
    if (onProgress) {
      ticker = setInterval(() => onProgress(Math.min(0.99, (Date.now() - started) / (seconds * 1000))), 100);
    }
    await Promise.race([
      current.collectExample('sample', { durationSec: seconds }),
      new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Your microphone is not sending any sound. Make sure it is on and not used by another app.')),
          RECORD_TIMEOUT + seconds * 1000);
      }),
      cancelled,
    ]);
  } catch (error) {
    // Descarta o gravador travado ou interrompido: nada parcial é entregue e a próxima tentativa começa do zero.
    if (current) {
      current.audioDataExtractor?.stop().catch(() => {});
      current.streaming = false;
      delete base.transferRecognizers[current.name];
      recorder = null;
    }
    throw error;
  } finally {
    clearTimeout(timer);
    clearInterval(ticker);
    if (abortCurrent === abort) abortCurrent = null;
  }
  const { spectrogram } = current.getExamples('sample').at(-1).example;
  current.clearExamples();
  onProgress?.(1);
  return { data: Float32Array.from(spectrogram.data), frameSize: spectrogram.frameSize };
}

// Escuta o microfone e entrega as probabilidades; devolve uma função que encerra a escuta.
function listener(recognizer, names) {
  let chain = Promise.resolve(); // ligar e desligar acontecem um de cada vez
  let latest = 0;
  const halt = async () => {
    if (recognizer.isListening()) await recognizer.stopListening();
  };
  return async function listen(onPredictions) {
    assertMicrophone();
    const mine = ++latest;
    const started = chain.then(async () => {
      if (mine !== latest) return; // outro pedido chegou antes de este começar
      await halt();
      await recognizer.listen(async ({ scores }) => {
        onPredictions(names().map((className, index) => ({ className, probability: scores[index] })));
      }, LISTEN);
    });
    chain = started.catch(() => {});
    await started;
    // Um pedido antigo não pode desligar a escuta mais nova.
    return () => {
      if (mine === latest) chain = chain.then(halt).catch(() => {});
      return chain;
    };
  };
}

// Desenha o espectrograma de uma amostra para servir de miniatura.
export function thumbnail({ data, frameSize }) {
  const frames = data.length / frameSize;
  const bins = Math.min(frameSize, 160); // as frequências mais altas quase não têm informação
  const canvas = document.createElement('canvas');
  canvas.width = frames;
  canvas.height = bins;
  const context = canvas.getContext('2d');
  const image = context.createImageData(frames, bins);
  let min = Infinity;
  let max = -Infinity;
  for (const value of data) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  for (let x = 0; x < frames; x++) {
    for (let y = 0; y < bins; y++) {
      const level = (data[x * frameSize + y] - min) / (max - min || 1);
      const strong = Math.max(0, level - 0.5) * 2;
      image.data.set([strong * 245, level * 90 + strong * 60, 40 + level * 190 - strong * 90, 255],
        ((bins - 1 - y) * frames + x) * 4);
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}

export default {
  id: 'audio',
  media: 'microphone',
  params: { epochs: 50, batchSize: 16, learningRate: 0.001 },
  minimum: index => index === 0 ? 20 : 8,

  // Grava `seconds` (> 0) seguidos e devolve UM espectrograma; use splitSpectrogram(resultado, framesPerSample) para cortar em 1 s.
  // Rejeita (nunca devolve dado parcial) se o microfone travar, falhar ou cancelRecording() for chamado.
  recordFor(seconds, onProgress) {
    if (!(seconds > 0) || !Number.isFinite(seconds)) {
      return Promise.reject(new RangeError(`recordFor needs a duration in seconds greater than 0 (got ${seconds}).`));
    }
    const result = queue.then(() => recordOne(seconds, onProgress));
    queue = result.catch(() => {});
    return result;
  },

  // Interrompe a gravação em andamento (a promessa de recordFor rejeita com AbortError).
  // Chamadas ainda na fila não são atingidas: quem grava guarda o próprio "cancelado" (mic-recording.js).
  cancelRecording() {
    abortCurrent?.();
  },

  get framesPerSample() { return frames; },

  async train(classes, params, progress, history) {
    progress(null, DOWNLOADING);
    const base = await loadBase();
    const name = `model${++counter}`;
    const net = base.createTransfer(name);
    const release = () => {
      try { net.transferHead?.dispose(); } catch { /* já liberado */ }
      delete base.transferRecognizers[name];
    };
    try {
      progress(null, PREPARING);
      // A biblioteca ordena os rótulos em ordem alfabética; chaves numéricas mantêm a ordem das classes.
      const labels = classes.map(c => c.name);
      classes.forEach((cls, index) => {
        for (const { data, frameSize } of cls.samples) {
          net.dataset.addExample({ label: String(index).padStart(3, '0'), spectrogram: { data, frameSize } });
        }
      });
      net.collateTransferWords();
      const last = {};
      const optimizer = tf.train.adam(params.learningRate);
      try {
        await net.train({
          epochs: params.epochs,
          batchSize: params.batchSize,
          validationSplit: 0.15,
          optimizer,
          callback: epochCallbacks(params.epochs, progress, last, history),
        });
      } finally {
        optimizer.dispose();
      }

      const listen = listener(net, () => labels);
      let stop = null;
      return {
        accuracy: last.val_acc ?? last.acc,
        setLabel: (index, value) => { labels[index] = value; },
        listen: async onPredictions => (stop = await listen(onPredictions)),
        export: () => exportFiles(handler => net.save(handler), { ...net.getMetadata(), wordLabels: [...labels] }),
        dispose: () => Promise.resolve(stop?.()).then(release),
      };
    } catch (error) {
      release();
      throw error;
    }
  },

  async open(base) {
    await loadScript(LIB);
    const net = speechCommands.create('BROWSER_FFT', undefined, `${base}model.json`, `${base}metadata.json`);
    await net.ensureModelLoaded();
    return { labels: net.wordLabels(), listen: listener(net, () => net.wordLabels()) };
  },

  // Códigos da janela "Export Model", no formato dos do TM (versões fixas, sem o nome do TM).
  snippets: {
    javascript: url => `<div>Zoom Treinador Audio Model</div>
<button type="button" onclick="init()">Start</button>
<div id="label-container"></div>
<script src="${TFJS}"></script>
<script src="${LIB}"></script>

<script type="text/javascript">
    // more documentation available at
    // https://github.com/tensorflow/tfjs-models/tree/master/speech-commands

    // the link to your model provided by the Zoom Treinador export panel
    const URL = "${url}";

    async function createModel() {
        const checkpointURL = URL + "model.json"; // model topology
        const metadataURL = URL + "metadata.json"; // model metadata

        const recognizer = speechCommands.create(
            "BROWSER_FFT", // fourier transform type, not useful to change
            undefined, // speech commands vocabulary feature, not useful for your models
            checkpointURL,
            metadataURL);

        // check that model and metadata are loaded via HTTPS requests.
        await recognizer.ensureModelLoaded();

        return recognizer;
    }

    async function init() {
        const recognizer = await createModel();
        const classLabels = recognizer.wordLabels(); // get class labels
        const labelContainer = document.getElementById("label-container");
        for (let i = 0; i < classLabels.length; i++) {
            labelContainer.appendChild(document.createElement("div"));
        }

        // listen() takes two arguments:
        // 1. A callback function that is invoked anytime a word is recognized.
        // 2. A configuration object with adjustable fields
        recognizer.listen(result => {
            const scores = result.scores; // probability of prediction for each class
            // render the probability scores per class
            for (let i = 0; i < classLabels.length; i++) {
                const classPrediction = classLabels[i] + ": " + result.scores[i].toFixed(2);
                labelContainer.childNodes[i].innerHTML = classPrediction;
            }
        }, {
            includeSpectrogram: true, // in case listen should return result.spectrogram
            probabilityThreshold: 0.75,
            invokeCallbackOnNoiseAndUnknown: true,
            overlapFactor: 0.50 // probably want between 0.5 and 0.75
        });

        // Stop the recognition in 5 seconds.
        // setTimeout(() => recognizer.stopListening(), 5000);
    }
</script>
`,
    p5: url => `<div>Zoom Treinador Audio Model - p5.js and ml5.js</div>
${P5_SCRIPTS}
<script type="text/javascript">
  // Global variable to store the classifier
  let classifier;

  // Label
  let label = 'listening...';

  // Model URL
  let soundModel = '${url}';

  function preload() {
    // Load the model
    classifier = ml5.soundClassifier(soundModel + 'model.json');
  }

  function setup() {
    createCanvas(320, 240);
    // Start classifying
    // The sound model will continuously listen to the microphone
    classifier.classify(gotResult);
  }

  function draw() {
    background(0);
    // Draw the label in the canvas
    fill(255);
    textSize(32);
    textAlign(CENTER, CENTER);
    text(label, width / 2, height / 2);
  }

  // The model recognizing a sound will trigger this event
  function gotResult(error, results) {
    if (error) {
      console.error(error);
      return;
    }
    // The results are in an array ordered by confidence.
    label = results[0].label;
  }
</script>
`,
  },
};
