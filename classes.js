// Regras das classes (módulo puro, sem DOM, testável no Node).

// Nome mostrado de uma classe; nome vazio vira "Class N", como no TM.
export const classLabel = (cls, index) => cls.name.trim() || `Class ${index + 1}`;

/**
 * Quais classes entram no treino e se ele pode começar.
 * Ficam fora as classes desabilitadas e as habilitadas sem nenhuma amostra.
 * O mínimo de cada classe usa a posição dela no projeto (no áudio, a 1ª é "Background Noise").
 * No áudio, a 1ª classe ("Background Noise") é obrigatória, habilitada e com o mínimo (20).
 */
export function trainableClasses(classes, engine) {
  const used = [];
  let reason = '';
  const noise = engine.id === 'audio' ? classes[0] : null;
  if (noise?.disabled) reason = `Enable “${classLabel(noise, 0)}” to train your model.`;
  else if (noise && noise.samples.length < engine.minimum(0)) {
    reason = `Add at least ${engine.minimum(0)} samples to “${classLabel(noise, 0)}” to train your model.`;
  }
  classes.forEach((cls, index) => {
    if (cls.disabled || !cls.samples.length) return;
    used.push(cls);
    const minimum = engine.minimum(index);
    if (!reason && cls.samples.length < minimum) {
      reason = `Add at least ${minimum} samples to “${classLabel(cls, index)}” to train your model.`;
    }
  });
  if (!reason && used.length < 2) reason = 'You need at least 2 classes with samples to train your model.';
  return { classes: used, ready: !reason, reason };
}

// Próximo nome livre: começa no número de classes + 1 e pula nomes já usados.
export function nextClassName(classes) {
  let number = classes.length + 1;
  while (classes.some(cls => cls.name === `Class ${number}`)) number++;
  return `Class ${number}`;
}
