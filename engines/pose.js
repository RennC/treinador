import { loadScript, loadImage, exportFiles, forEachSample, epochCallbacks, DOWNLOADING, TFJS } from './common.js';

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
  media: 'camera',
  facing: 'user',        // câmera da frente, para a pessoa se ver
  previewDelay: 20,
  maxSamples: 1000,
  sampleSize: 257,
  params: { epochs: 50, batchSize: 16, learningRate: 0.0001 },
  minimum: () => 5,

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

  async train(classes, params, progress, history) {
    progress(null, DOWNLOADING);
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
      await net.train({ ...params, denseUnits: 100 }, epochCallbacks(params.epochs, progress, last, history));
      return {
        accuracy: last.val_acc ?? last.acc,
        warning: withoutPose
          ? `No person was clearly detected in ${withoutPose} sample${withoutPose > 1 ? 's' : ''}. Consider replacing ${withoutPose > 1 ? 'them' : 'it'}.`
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

  // Códigos da janela "Export Model". O de JavaScript segue o do TM; o TM não tem p5.js para pose
  // (o ml5 não lê modelos de pose), então o nosso usa o p5.js com a mesma biblioteca de pose.
  snippets: {
    javascript: url => `<div>Zoom Treinador Pose Model</div>
<button type="button" onclick="init()">Start</button>
<div><canvas id="canvas"></canvas></div>
<div id="label-container"></div>
<script src="${TFJS}"></script>
<script src="${LIB}"></script>
<script type="text/javascript">
    // More API functions here:
    // https://www.npmjs.com/package/@teachablemachine/pose

    // the link to your model provided by the Zoom Treinador export panel
    const URL = "${url}";
    let model, webcam, ctx, labelContainer, maxPredictions;

    async function init() {
        const modelURL = URL + "model.json";
        const metadataURL = URL + "metadata.json";

        // load the model and metadata
        // Note: the pose library adds a tmPose object to your window (window.tmPose)
        model = await tmPose.load(modelURL, metadataURL);
        maxPredictions = model.getTotalClasses();

        // Convenience function to setup a webcam
        const size = 200;
        const flip = true; // whether to flip the webcam
        webcam = new tmPose.Webcam(size, size, flip); // width, height, flip
        await webcam.setup(); // request access to the webcam
        await webcam.play();
        window.requestAnimationFrame(loop);

        // append/get elements to the DOM
        const canvas = document.getElementById("canvas");
        canvas.width = size; canvas.height = size;
        ctx = canvas.getContext("2d");
        labelContainer = document.getElementById("label-container");
        for (let i = 0; i < maxPredictions; i++) { // and class labels
            labelContainer.appendChild(document.createElement("div"));
        }
    }

    async function loop(timestamp) {
        webcam.update(); // update the webcam frame
        await predict();
        window.requestAnimationFrame(loop);
    }

    async function predict() {
        // Prediction #1: run input through posenet
        // estimatePose can take in an image, video or canvas html element
        const { pose, posenetOutput } = await model.estimatePose(webcam.canvas);
        // Prediction 2: run input through the pose classification model
        const prediction = await model.predict(posenetOutput);

        for (let i = 0; i < maxPredictions; i++) {
            const classPrediction =
                prediction[i].className + ": " + prediction[i].probability.toFixed(2);
            labelContainer.childNodes[i].innerHTML = classPrediction;
        }

        // finally draw the poses
        drawPose(pose);
    }

    function drawPose(pose) {
        if (webcam.canvas) {
            ctx.drawImage(webcam.canvas, 0, 0);
            // draw the keypoints and skeleton
            if (pose) {
                const minPartConfidence = 0.5;
                tmPose.drawKeypoints(pose.keypoints, minPartConfidence, ctx);
                tmPose.drawSkeleton(pose.keypoints, minPartConfidence, ctx);
            }
        }
    }
</script>
`,
    p5: url => `<div>Zoom Treinador Pose Model - p5.js</div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/p5.js/0.9.0/p5.min.js"></script>
<script src="${TFJS}"></script>
<script src="${LIB}"></script>
<script type="text/javascript">
  // Model URL
  let poseModelURL = '${url}';

  let model, webcam, pose;
  // To store the classification
  let label = "loading...";

  async function setup() {
    createCanvas(240, 260);
    // Square, mirrored webcam, like the samples used for training
    const flip = true; // whether to flip the webcam
    webcam = new tmPose.Webcam(240, 240, flip); // width, height, flip
    await webcam.setup(); // request access to the webcam
    await webcam.play();

    // Load the model and start classifying
    model = await tmPose.load(poseModelURL + 'model.json', poseModelURL + 'metadata.json');
    classifyPose();
  }

  function draw() {
    background(0);
    // Draw the webcam frame
    if (webcam && webcam.canvas) drawingContext.drawImage(webcam.canvas, 0, 0);
    // Draw the keypoints
    if (pose) {
      fill(0, 255, 0);
      noStroke();
      for (const keypoint of pose.keypoints) {
        if (keypoint.score > 0.5) ellipse(keypoint.position.x, keypoint.position.y, 8, 8);
      }
    }

    // Draw the label
    fill(255);
    textSize(16);
    textAlign(CENTER);
    text(label, width / 2, height - 4);
  }

  // Get a prediction for the current webcam frame
  async function classifyPose() {
    webcam.update(); // update the webcam frame
    const estimate = await model.estimatePose(webcam.canvas);
    pose = estimate.pose;
    const prediction = await model.predict(estimate.posenetOutput);
    // Show the class with the highest probability
    let best = prediction[0];
    for (const result of prediction) {
      if (result.probability > best.probability) best = result;
    }
    label = best.className;
    // Classify again!
    window.requestAnimationFrame(classifyPose);
  }
</script>
`,
  },
};
