// Gravação contínua do áudio: segundos pedidos por classe (iguais aos do TM).
export const NOISE_SECONDS = 20;
export const CLASS_SECONDS = 2;

// Corta um espectrograma em blocos consecutivos de `framesPerSample` frames.
// O resto incompleto (menos de 1 s) é descartado: nunca há amostra parcial.
export function splitSpectrogram({ data, frameSize }, framesPerSample) {
  if (!(framesPerSample >= 1) || !(frameSize >= 1)) return [];
  const length = framesPerSample * frameSize;
  const count = Math.floor(data.length / length);
  const parts = [];
  for (let index = 0; index < count; index++) {
    parts.push({ data: data.slice(index * length, (index + 1) * length), frameSize });
  }
  return parts;
}
