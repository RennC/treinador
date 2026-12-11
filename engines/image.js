import { loadScript, loadImage, exportFiles, forEachSample, epochCallbacks, DOWNLOADING, TFJS, P5_SCRIPTS } from './common.js';

const LIB = 'https://cdn.jsdelivr.net/npm/@teachablemachine/image@0.8.5/dist/teachablemachine-image.min.js';
const BASE_MODEL = { version: 2, alpha: 0.35 }; // mesma base do Teachable Machine
const load = () => loadScript(LIB);

function wrap(net, accuracy) {
  return {
    accuracy,
    setLabel: (index, name) => net.setLabel(index, name),
    predict: async canvas => ({ predictions: await net.predict(canvas) }),
    export: () => exportFiles(handler => net.save(handler), net.getMetadata()),
    dispose: () => net.model?.dispose(),
  };
}

export default {
  id: 'image',
  media: 'camera',
  sampleSize: 224,
  params: { epochs: 50, batchSize: 16, learningRate: 0.001 },
  minimum: () => 5,

  async train(classes, params, progress, history) {
    progress(null, DOWNLOADING);
    await load();
    const net = await tmImage.createTeachable(
      { tfjsVersion: tf.version.tfjs, modelName: 'tm-my-image-model' }, { ...BASE_MODEL });
    try {
      net.setLabels(classes.map(c => c.name));
      await forEachSample(classes, progress, async (index, sample) => net.addExample(index, await loadImage(sample)));
      const last = {};
      await net.train({ ...params, denseUnits: 100 }, epochCallbacks(params.epochs, progress, last, history));
      return wrap(net, last.val_acc ?? last.acc);
    } catch (error) {
      try { net.model?.dispose(); } catch { /* nada a liberar */ }
      throw error;
    }
  },

  // Carrega um link publicado, do mesmo jeito que um aplicativo externo.
  async open(base) {
    await load();
    const net = await tmImage.load(`${base}model.json`, `${base}metadata.json`);
    return { labels: net.getClassLabels(), predict: async canvas => ({ predictions: await net.predict(canvas) }) };
  },

  // Códigos da janela "Export Model", no formato dos do TM (versões fixas, sem o nome do TM).
  snippets: {
    javascript: url => `<div>Zoom Treinador Image Model</div>
<button type="button" onclick="init()">Start</button>
<div id="webcam-container"></div>
<div id="label-container"></div>
<script src="${TFJS}"></script>
<script src="${LIB}"></script>
<script type="text/javascript">
    // More API functions here:
    // https://www.npmjs.com/package/@teachablemachine/image

    // the link to your model provided by the Zoom Treinador export panel
    const URL = "${url}";

    let model, webcam, labelContainer, maxPredictions;

    // Load the image model and setup the webcam
    async function init() {
        const modelURL = URL + "model.json";
        const metadataURL = URL + "metadata.json";

        // load the model and metadata
        model = await tmImage.load(modelURL, metadataURL);
        maxPredictions = model.getTotalClasses();

        // Convenience function to setup a webcam
        const flip = true; // whether to flip the webcam
        webcam = new tmImage.Webcam(200, 200, flip); // width, height, flip
        await webcam.setup(); // request access to the webcam
        await webcam.play();
        window.requestAnimationFrame(loop);

        // append elements to the DOM
        document.getElementById("webcam-container").appendChild(webcam.canvas);
        labelContainer = document.getElementById("label-container");
        for (let i = 0; i < maxPredictions; i++) { // and class labels
            labelContainer.appendChild(document.createElement("div"));
        }
    }

    async function loop() {
        webcam.update(); // update the webcam frame
        await predict();
        window.requestAnimationFrame(loop);
    }

    // run the webcam image through the image model
    async function predict() {
        // predict can take in an image, video or canvas html element
        const prediction = await model.predict(webcam.canvas);
        for (let i = 0; i < maxPredictions; i++) {
            const classPrediction =
                prediction[i].className + ": " + prediction[i].probability.toFixed(2);
            labelContainer.childNodes[i].innerHTML = classPrediction;
        }
    }
</script>
`,
    p5: url => `<div>Zoom Treinador Image Model - p5.js and ml5.js</div>
${P5_SCRIPTS}
<script type="text/javascript">
  // Classifier Variable
  let classifier;
  // Model URL
  let imageModelURL = '${url}';

  // Video
  let video;
  let flippedVideo;
  // To store the classification
  let label = "";

  // Load the model first
  function preload() {
    classifier = ml5.imageClassifier(imageModelURL + 'model.json');
  }

  function setup() {
    createCanvas(320, 260);
    // Create the video
    video = createCapture(VIDEO);
    video.size(320, 240);
    video.hide();

    flippedVideo = ml5.flipImage(video);
    // Start classifying
    classifyVideo();
  }

  function draw() {
    background(0);
    // Draw the video
    image(flippedVideo, 0, 0);

    // Draw the label
    fill(255);
    textSize(16);
    textAlign(CENTER);
    text(label, width / 2, height - 4);
  }

  // Get a prediction for the current video frame
  function classifyVideo() {
    flippedVideo = ml5.flipImage(video);
    classifier.classify(flippedVideo, gotResult);
    flippedVideo.remove();
  }

  // When we get a result
  function gotResult(error, results) {
    // If there is an error
    if (error) {
      console.error(error);
      return;
    }
    // The results are in an array ordered by confidence.
    label = results[0].label;
    // Classify again!
    classifyVideo();
  }
</script>
`,
  },
};
