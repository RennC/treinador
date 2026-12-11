// Arquivos que saem do navegador: projeto, modelo (ZIP) e amostras (ZIP).

// Nome de arquivo só com letras ASCII, números, "_" e "-" (sem acentos nem espaços).
export const safeFileName = name => String(name ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');

export function saveBlob(blob, name) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

export const base64Bytes = base64 => Uint8Array.from(atob(base64), char => char.charCodeAt(0));

// Bytes JPG de uma imagem "data:"; outros formatos passam por um canvas.
export async function jpegBytes(dataUrl) {
  if (dataUrl.startsWith('data:image/jpeg;base64,')) return base64Bytes(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const image = new Image();
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error('A sample is damaged.'));
    image.src = dataUrl;
  });
  const canvas = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight });
  canvas.getContext('2d').drawImage(image, 0, 0);
  return jpegBytes(canvas.toDataURL('image/jpeg', 0.92));
}
