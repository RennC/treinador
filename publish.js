// Publicação do modelo no servidor próprio (server.js). Não há outra forma de publicar.

// Cria um link novo (POST) ou atualiza o link anterior (PUT, com o token guardado no projeto).
export async function publishToServer(files, previous, key) {
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers['X-Publish-Key'] = key;
  if (previous) headers['X-Model-Token'] = previous.token;
  const response = await fetch(previous ? `api/models/${previous.id}` : 'api/models', {
    method: previous ? 'PUT' : 'POST',
    headers,
    body: JSON.stringify(files),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(body.error || `The server answered ${response.status}`), { status: response.status });
  return { target: 'server', id: body.id, url: body.url, token: body.token || previous.token };
}
