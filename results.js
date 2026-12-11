// "Output" do cartão Preview, como no Teachable Machine: uma barra por classe, nas cores do TM
// (cor forte na barra e no nome, cor clara no fundo) com o percentual dentro da barra.
// Usado no editor e na página do link publicado.

// Ordem do TM (tm-run): a classe 1 é laranja, a 2 rosa, a 3 roxa, a 4 azul e depois repete.
export const CLASS_COLORS = ['#E67701', '#D84C6F', '#794AEF', '#1967D2'];
export const CLASS_BACKGROUNDS = ['#FFECE2', '#FFE9EC', '#F1F0FF', '#D2E3FC'];

export function classColors(index) {
  const slot = ((index % CLASS_COLORS.length) + CLASS_COLORS.length) % CLASS_COLORS.length;
  return { color: CLASS_COLORS[slot], background: CLASS_BACKGROUNDS[slot] };
}

// Probabilidade (0–1) → percentual inteiro, como o TM (Math.round(100 * valor)).
export function toPercent(probability) {
  if (!Number.isFinite(probability)) return 0;
  return Math.round(100 * Math.min(Math.max(probability, 0), 1));
}

// Uma linha por nome; as probabilidades que faltam valem 0 (o TM mostra as barras zeradas).
export function barValues(labels, predictions = []) {
  const names = labels?.length ? labels : predictions.map(prediction => prediction.className);
  return names.map((name, index) => {
    const found = predictions.find(prediction => prediction.className === name) ?? predictions[index];
    return { name, percent: toPercent(found?.probability) };
  });
}

// Atualiza as barras existentes, para não recriar a lista várias vezes por segundo.
export function showPredictions(container, labels, predictions) {
  const values = barValues(labels, predictions);
  while (container.children.length > values.length) container.lastChild.remove();
  values.forEach(({ name, percent }, index) => {
    let row = container.children[index];
    if (!row) {
      row = document.createElement('div');
      row.className = 'bar-row';
      row.innerHTML = '<span class="bar-label"></span><div class="bar"><div class="bar-fill"><span></span></div></div>';
      const { color, background } = classColors(index);
      row.style.setProperty('--bar-color', color);
      row.style.setProperty('--bar-background', background);
      container.append(row);
    }
    const label = row.firstChild;
    const fill = row.querySelector('.bar-fill');
    if (label.textContent !== name) label.textContent = label.title = name;
    const text = `${percent}%`;
    if (fill.firstChild.textContent !== text) {
      fill.style.width = text;
      fill.firstChild.textContent = text;
    }
  });
}

export function drawOverlay(canvas, engine, pose, size) {
  canvas.width = canvas.height = size;
  if (pose) engine.drawPose(canvas.getContext('2d'), pose);
}
