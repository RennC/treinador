// Gráficos de linha do "Under the hood" (acurácia e perda por época), no desenho do TM:
// série de treino azul #1967D2 e de teste laranja #E67701, eixo x "Epochs".
export const SERIES_COLORS = ['#1967D2', '#E67701'];

// Faixa do eixo y e marcas (parte pura, testável no Node).
// `domain` fixa a faixa (acurácia: [0, 1]); sem ele, vai de 0 até o maior valor arredondado para cima.
export function chartScale(series, domain) {
  const values = series.flatMap(s => s.values).filter(Number.isFinite);
  let [min, max] = domain ?? [0, Math.max(0, ...values)];
  if (!(max > min)) max = min + 1;
  const step = niceStep((max - min) / 4);
  if (!domain) max = Math.ceil(max / step - 1e-9) * step;
  const ticks = [];
  for (let value = min; value <= max + step / 1e6; value += step) ticks.push(Number(value.toFixed(6)));
  const length = Math.max(0, ...series.map(s => s.values.length));
  return { min, max, ticks, length };
}

function niceStep(raw) {
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10) * power;
}

/**
 * Desenha as séries no canvas, ocupando a largura do próprio canvas na tela.
 * series: [{ label, values: number[] }]; options: { xLabel, yLabel, domain: [min, max], height }.
 */
export function drawLineChart(canvas, series, options = {}) {
  const { xLabel = 'Epochs', yLabel = '', domain, height = 240 } = options;
  const width = canvas.clientWidth || canvas.width;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  canvas.style.height = `${height}px`;
  const context = canvas.getContext('2d');
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  const scale = chartScale(series, domain);
  const box = { left: 48, right: width - 8, top: 30, bottom: height - 40 };
  const x = index => box.left + (scale.length > 1 ? index / (scale.length - 1) : 0) * (box.right - box.left);
  const y = value => box.bottom - (value - scale.min) / (scale.max - scale.min) * (box.bottom - box.top);

  context.font = '400 11px Roboto, "Segoe UI", Arial, sans-serif';
  context.textBaseline = 'middle';

  // Grade e eixo y.
  context.strokeStyle = '#e8eaed';
  context.fillStyle = '#5f6368';
  context.lineWidth = 1;
  context.textAlign = 'right';
  for (const tick of scale.ticks) {
    const top = Math.round(y(tick)) + .5;
    context.beginPath();
    context.moveTo(box.left, top);
    context.lineTo(box.right, top);
    context.stroke();
    context.fillText(String(Number(tick.toFixed(3))), box.left - 6, top);
  }

  // Marcas do eixo x (épocas a partir de 0, como no TM).
  context.textAlign = 'center';
  context.textBaseline = 'top';
  const last = Math.max(0, scale.length - 1);
  const every = Math.max(1, Math.ceil(last / 5));
  for (let index = 0; index <= last; index += every) context.fillText(String(index), x(index), box.bottom + 6);

  // Nomes dos eixos.
  context.fillStyle = '#3c4043';
  context.fillText(xLabel, (box.left + box.right) / 2, height - 16);
  if (yLabel) {
    context.save();
    context.translate(10, (box.top + box.bottom) / 2);
    context.rotate(-Math.PI / 2);
    context.textBaseline = 'middle';
    context.fillText(yLabel, 0, 0);
    context.restore();
  }

  // Linhas.
  series.forEach((line, index) => {
    const color = SERIES_COLORS[index % SERIES_COLORS.length];
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.beginPath();
    let drawing = false;
    line.values.forEach((value, point) => {
      if (!Number.isFinite(value)) {
        drawing = false;
        return;
      }
      if (drawing) context.lineTo(x(point), y(value));
      else context.moveTo(x(point), y(value));
      drawing = true;
    });
    context.stroke();
  });

  // Legenda no alto, à direita.
  context.textBaseline = 'middle';
  context.textAlign = 'left';
  let left = box.right;
  const labels = series.map((line, index) => ({ text: line.label, color: SERIES_COLORS[index % SERIES_COLORS.length] }));
  for (const { text } of labels) left -= context.measureText(text).width + 30;
  for (const { text, color } of labels) {
    context.fillStyle = color;
    context.fillRect(left, 10, 12, 3);
    context.fillStyle = '#3c4043';
    context.fillText(text, left + 16, 12);
    left += context.measureText(text).width + 30;
  }
}
