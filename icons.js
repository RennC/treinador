// Ícones da tela, desenhados para o Zoom Treinador (traço simples, 24x24, cor herdada do texto).
const line = body => `<svg class="icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

export const ICONS = {
  menu: line('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  webcam: line('<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10.5 5-3v9l-5-3"/>'),
  mic: line('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>'),
  upload: line('<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 15v4h14v-4"/>'),
  pencil: line('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>'),
  more: '<svg class="icon" viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false"><circle cx="12" cy="5.5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="18.5" r="1.8"/></svg>',
  close: line('<path d="M6 6l12 12M18 6 6 18"/>'),
  delete: line('<path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13M10.5 11v6M13.5 11v6"/>'),
  settings: line('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>'),
  'switch-camera': line('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><path d="M9.5 12.5a2.5 2.5 0 0 1 4.6-1.4M14.5 13.5a2.5 2.5 0 0 1-4.6 1.4"/><path d="M14.5 9.5v2h-2M9.5 17.5v-2h2"/>'),
  export: line('<path d="M12 20V9M7.5 13.5 12 9l4.5 4.5M5 5h14"/>'),
  plus: line('<path d="M12 5v14M5 12h14"/>'),
  'plus-box': line('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 8v8M8 12h8"/>'),
  help: line('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.5a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2-2.4 3.5"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>'),
  reset: line('<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/><path d="M12 8v4l3 2"/>'),
  chart: line('<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M8 16v-4M12 16V8M16 16v-6"/>'),
  folder: line('<path d="M3 6.5V18a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V8.5a1 1 0 0 0-1-1h-8l-2-2.5H4a1 1 0 0 0-1 1z"/>'),
  download: line('<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/>'),
  info: line('<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/>'),
  play: line('<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5 3.5-5 3.5z"/>'),
  globe: line('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z"/>'),
  'chevron-down': line('<path d="m6 9 6 6 6-6"/>'),
};

// Devolve um elemento <svg> pronto para inserir.
export function icon(name) {
  const template = document.createElement('template');
  template.innerHTML = ICONS[name];
  return template.content.firstElementChild;
}

// Troca cada <i data-icon="nome"></i> do HTML pelo ícone correspondente.
export function fillIcons(root = document) {
  for (const slot of root.querySelectorAll('i[data-icon]')) slot.replaceWith(icon(slot.dataset.icon));
}
