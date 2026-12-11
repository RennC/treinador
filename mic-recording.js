// Regras da gravação do painel "Mic" (módulo puro, sem DOM, testável no Node).
import { splitSpectrogram, NOISE_SECONDS, CLASS_SECONDS } from './engines/audio-split.js';

// Ajustes iniciais da engrenagem: sem espera; 20 s no "Background Noise" e 2 s nas demais classes, como no TM.
export const micDefaults = noise => ({ delay: 0, duration: noise ? NOISE_SECONDS : CLASS_SECONDS });

const within = (value, min, max, fallback) => Number.isFinite(value) ? Math.min(Math.max(Math.round(value), min), max) : fallback;

// Valores digitados na engrenagem, dentro dos limites (Delay 0–30 s, Duration 1–60 s).
export function cleanMicSettings({ delay, duration }, current) {
  return {
    delay: within(delay, 0, 30, current.delay),
    duration: within(duration, 1, 60, current.duration),
  };
}

/**
 * Começa uma gravação com o próprio "cancelado": depois de cancel(), a promessa entrega null,
 * mesmo que o motor ainda devolva um espectrograma (chamada que estava na fila ou carregando o modelo).
 * Erros depois do cancelamento também viram null; antes dele, seguem para quem chamou.
 */
export function startRecording(engine, seconds, onProgress) {
  let cancelled = false;
  const promise = engine.recordFor(seconds, fraction => {
    if (!cancelled) onProgress?.(fraction);
  }).then(
    recording => (cancelled ? null : recording),
    error => {
      if (cancelled) return null;
      throw error;
    },
  );
  return {
    promise,
    get cancelled() { return cancelled; },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      engine.cancelRecording();
    },
  };
}

// Amostras de 1 s de uma gravação; o resto com menos de 1 s é descartado.
export const samplesFromRecording = (recording, framesPerSample) => (recording ? splitSpectrogram(recording, framesPerSample) : []);
