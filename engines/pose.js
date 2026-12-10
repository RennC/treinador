import { loadScript, loadImage, exportFiles, forEachSample, epochCallbacks } from './common.js';

const LIB = 'https://cdn.jsdelivr.net/npm/@teachablemachine/pose@0.8.6/dist/teachablemachine-pose.min.js';
const MIN_SCORE = 0.2; // abaixo disso consideramos que não há pessoa na imagem
// Desenho do esqueleto igual ao do Teachable Machine.
const KEYPOINT_SCORE = 0.5;
const SKELETON_COLOR = '#4285F4';
const load = () => loadScript(LIB);

// Uma só cópia do detector de corpo para a câmera de coleta.
let tracker = null;
function loadTracker() {
  tracker ??= load()
    .then(() => tmPose.createTeachable({ tfjsVersion: tf.version.tfjs }))
    .catch(error => {
      tracker = null;
      throw error;
    });
  return tracker;
}

// Leituras feitas na gravação, para o treino não precisar olhar as mesmas fotos de novo.
const readings = new WeakMap();

async function classify(net, canvas) {
  const { pose, posenetOutput } = await net.estimatePose(canvas);
  return { pose, predictions: await net.predict(posenetOutput) };
}

export default {
  id: 'pose',
  title: 'Pose',
  description: 'O computador aprende a reconhecer posições do corpo.',
  media: 'camera',
  facing: 'user',        // câmera da frente, para a pessoa se ver
  previewDelay: 20,
  autoPreview: true,     // o teste liga sozinho ao fim do treino
  maxSamples: 1000,
  sampleSize: 257,
  params: { epochs: 50, batchSize: 16, learningRate: 0.0001 },
  minimum: () => 5,
  requirement: 'Grave pelo menos 5 amostras em cada classe, mostrando o corpo.',
  defaultClasses: () => ['Classe 1', 'Classe 2'],

  drawPose(context, pose) {
    tmPose.drawKeypoints(pose.keypoints, KEYPOINT_SCORE, context, 4, SKELETON_COLOR, SKELETON_COLOR);
    tmPose.drawSkeleton(pose.keypoints, KEYPOINT_SCORE, context, 4, SKELETON_COLOR);
  },

  async track(canvas) {
    const net = await loadTracker();
    return net.estimatePose(canvas);
  },

  remember(sample, { pose, posenetOutput }) {
    readings.set(sample, { posenetOutput, found: Boolean(pose) && pose.score >= MIN_SCORE });
  },

  async train(classes, params, progress) {
    progress(null, 'Carregando o modelo de pose…');
    await load();
    const net = await tmPose.createTeachable({ tfjsVersion: tf.version.tfjs, modelName: 'my-pose-model' });
    try {
      net.setLabels(classes.map(c => c.name));
      let withoutPose = 0;
      await forEachSample(classes, progress, async (index, sample) => {
        let reading = readings.get(sample);
        if (!reading) {
          // Amostras antigas são só o endereço da imagem; as novas trazem também a miniatura.
          const { pose, posenetOutput } = await net.estimatePose(await loadImage(sample.image ?? sample));
          reading = { posenetOutput, found: Boolean(pose) && pose.score >= MIN_SCORE };
          if (typeof sample === 'object') readings.set(sample, reading);
        }
        if (!reading.found) withoutPose++;
        await net.addExample(index, reading.posenetOutput);
      });
      const last = {};
      await net.train({ ...params, denseUnits: 100 }, epochCallbacks(params.epochs, progress, last));
      return {
        accuracy: last.val_acc ?? last.acc,
        warning: withoutPose
          ? `Em ${withoutPose} amostra(s) nenhuma pessoa foi detectada com clareza. Considere substituí-las.`
          : '',
        setLabel: (index, name) => net.setLabel(index, name),
        predict: canvas => classify(net, canvas),
        export: () => exportFiles(handler => net.save(handler), net.getMetadata()),
        dispose: () => net.dispose(),
      };
    } catch (error) {
      try { net.posenetModel.dispose(); } catch { /* nada a liberar */ }
      throw error;
    }
  },

  async open(base) {
    await load();
    const net = await tmPose.load(`${base}model.json`, `${base}metadata.json`);
    return { labels: net.getClassLabels(), predict: canvas => classify(net, canvas) };
  },

  snippet: url => `<script src="https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@1.3.1/dist/tf.min.js"></script>
<script src="${LIB}"></script>
<script>
  const URL_MODELO = "${url}";
  async function classificar(imagem) {
    const modelo = await tmPose.load(
      URL_MODELO + "model.json", URL_MODELO + "metadata.json");
    const { posenetOutput } = await modelo.estimatePose(imagem);
    return modelo.predict(posenetOutput);
  }
</script>`,
};
