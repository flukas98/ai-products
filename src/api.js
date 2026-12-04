async function req(method, url, body, isForm) {
  const res = await fetch(url, {
    method,
    headers: body && !isForm ? { 'content-type': 'application/json' } : undefined,
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export const api = {
  providers: () => req('GET', '/api/providers'),
  list: () => req('GET', '/api/projects'),
  create: (body) => req('POST', '/api/projects', body),
  get: (id) => req('GET', `/api/projects/${id}`),
  patch: (id, body) => req('PATCH', `/api/projects/${id}`, body),
  remove: (id) => req('DELETE', `/api/projects/${id}`),
  duplicate: (id, keepPhases) => req('POST', `/api/projects/${id}/duplicate`, { keepPhases }),
  upload: (id, file, role, productId) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('role', role);
    if (productId) fd.append('productId', productId);
    return req('POST', `/api/projects/${id}/assets`, fd, true);
  },
  removeAsset: (id, assetId) => req('DELETE', `/api/projects/${id}/assets/${assetId}`),
  savePhase: (id, phase, body) => req('PUT', `/api/projects/${id}/phases/${phase}`, body),
  run: (id, phase, body) => req('POST', `/api/projects/${id}/phases/${phase}/run`, body || {}),
  importZip: async (file, inputsOnly) => {
    const res = await fetch(`/api/import${inputsOnly ? '?inputsOnly=1' : ''}`, { method: 'POST', body: file });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  },
};

export const fileUrl = (projectId, rel, bust) => `/files/${projectId}/${rel}${bust ? `?v=${encodeURIComponent(bust)}` : ''}`;
