const els = {
  owner: document.getElementById('gh-owner'),
  repo: document.getElementById('gh-repo'),
  branch: document.getElementById('gh-branch'),
  token: document.getElementById('gh-token'),
  remember: document.getElementById('remember-config'),
  loadExpenses: document.getElementById('load-expenses'),
  saveAll: document.getElementById('save-all'),
  saveDraft: document.getElementById('save-draft'),
  newEntry: document.getElementById('new-entry'),
  form: document.getElementById('expense-form'),
  editingUid: document.getElementById('editing-uid'),
  editingCreatedAt: document.getElementById('editing-created-at'),
  scope: document.getElementById('scope'),
  title: document.getElementById('title'),
  description: document.getElementById('description'),
  purchaseDate: document.getElementById('purchase-date'),
  quantity: document.getElementById('quantity'),
  unitCost: document.getElementById('unit-cost'),
  total: document.getElementById('total'),
  notes: document.getElementById('notes'),
  images: document.getElementById('images'),
  existingPreview: document.getElementById('existing-preview'),
  newPreview: document.getElementById('new-preview'),
  statusBox: document.getElementById('status-box'),
  recordsList: document.getElementById('records-list'),
  recordCount: document.getElementById('record-count'),
  pendingCount: document.getElementById('pending-count'),
  searchRecords: document.getElementById('search-records'),
  editorTitle: document.getElementById('editor-title'),
  sessionLock: document.getElementById('session-lock'),
  unlockToken: document.getElementById('unlock-token'),
  unlockSession: document.getElementById('unlock-session')
};

const STORAGE_KEY = 'control-gastos-admin-config-v1';
const SESSION_TIMEOUT_MS = 10 * 60 * 1000;

const state = {
  workingExpenses: [],
  dirty: false,
  isSaving: false,
  searchTerm: '',
  pendingExistingImages: [],
  pendingNewFiles: [],
  objectUrls: [],
  inactivityTimer: null,
  locked: false
};

function showStatus(message, type = 'info') {
  els.statusBox.textContent = message;
  els.statusBox.className = `status-box ${type === 'success' ? 'success' : ''} ${type === 'error' ? 'error' : ''}`.trim();
  els.statusBox.classList.remove('hidden');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCurrency(value) {
  return new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', maximumFractionDigits: 2 }).format(Number(value || 0)).replace('HNL', 'L');
}

function formatDate(dateString, withTime = false) {
  if (!dateString) return '—';
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return dateString;
  return new Intl.DateTimeFormat('es-HN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: withTime ? '2-digit' : undefined,
    minute: withTime ? '2-digit' : undefined
  }).format(date);
}

function makeUid() {
  return `exp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function nowIso() {
  return new Date().toISOString();
}

function slugify(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'recibo';
}

function setDirty(value) {
  state.dirty = Boolean(value);
  els.pendingCount.textContent = state.dirty ? 'Cambios pendientes' : 'Sin cambios pendientes';
}

function getConfig() {
  return {
    owner: els.owner.value.trim(),
    repo: els.repo.value.trim(),
    branch: els.branch.value.trim() || 'main',
    token: els.token.value.trim()
  };
}

function validateConfig(requireToken = true) {
  const cfg = getConfig();
  if (!cfg.owner || !cfg.repo || !cfg.branch || (requireToken && !cfg.token)) {
    throw new Error('Completa owner, repositorio, rama y token de GitHub.');
  }
  return cfg;
}

function saveConfigIfNeeded() {
  if (!els.remember.checked) {
    localStorage.removeItem(STORAGE_KEY);
    return;
  }
  const cfg = getConfig();
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ owner: cfg.owner, repo: cfg.repo, branch: cfg.branch }));
}

function loadSavedConfig() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return;
  try {
    const cfg = JSON.parse(raw);
    els.owner.value = cfg.owner || '';
    els.repo.value = cfg.repo || '';
    els.branch.value = cfg.branch || 'main';
    els.remember.checked = true;
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }
}

function resetInactivityTimer() {
  if (state.locked) return;
  clearTimeout(state.inactivityTimer);
  state.inactivityTimer = setTimeout(lockSession, SESSION_TIMEOUT_MS);
}

function lockSession() {
  state.locked = true;
  els.token.value = '';
  els.unlockToken.value = '';
  els.sessionLock.classList.remove('hidden');
  els.sessionLock.setAttribute('aria-hidden', 'false');
}

function unlockSession() {
  const token = els.unlockToken.value.trim();
  if (!token) {
    showStatus('Escribe el token para desbloquear.', 'error');
    return;
  }
  els.token.value = token;
  els.unlockToken.value = '';
  state.locked = false;
  els.sessionLock.classList.add('hidden');
  els.sessionLock.setAttribute('aria-hidden', 'true');
  showStatus('Sesión desbloqueada.', 'success');
  resetInactivityTimer();
}

function ensureUnlocked() {
  if (state.locked) {
    throw new Error('La sesión está bloqueada por inactividad.');
  }
}

function revokePreviewUrls() {
  state.objectUrls.forEach(url => URL.revokeObjectURL(url));
  state.objectUrls = [];
}

function renderImageCard(src, caption, index, type) {
  return `
    <div class="preview-card">
      <img src="${escapeHtml(src)}" alt="${escapeHtml(caption)}">
      <button class="remove-image" type="button" data-remove-image="${type}" data-index="${index}">×</button>
      <div class="caption">${escapeHtml(caption)}</div>
    </div>
  `;
}

function renderEditorPreviews() {
  revokePreviewUrls();

  if (!state.pendingExistingImages.length) {
    els.existingPreview.innerHTML = '<div class="muted-empty">Sin imágenes actuales.</div>';
  } else {
    els.existingPreview.innerHTML = state.pendingExistingImages.map((src, index) => renderImageCard(src, `Actual ${index + 1}`, index, 'existing')).join('');
  }

  if (!state.pendingNewFiles.length) {
    els.newPreview.innerHTML = '<div class="muted-empty">No hay imágenes nuevas pendientes.</div>';
  } else {
    els.newPreview.innerHTML = state.pendingNewFiles.map((file, index) => {
      const url = URL.createObjectURL(file);
      state.objectUrls.push(url);
      return renderImageCard(url, file.name, index, 'new');
    }).join('');
  }
}

function clearEditor() {
  els.editingUid.value = '';
  els.editingCreatedAt.value = '';
  els.scope.value = 'personal';
  els.title.value = '';
  els.description.value = '';
  els.purchaseDate.value = '';
  els.quantity.value = '';
  els.unitCost.value = '';
  els.total.value = '';
  els.notes.value = '';
  els.images.value = '';
  state.pendingExistingImages = [];
  state.pendingNewFiles = [];
  els.editorTitle.textContent = 'Nuevo gasto';
  renderEditorPreviews();
}

function normalizeExpense(entry = {}) {
  const quantity = entry.quantity === '' || entry.quantity === null || entry.quantity === undefined ? null : Number(entry.quantity);
  const unitCost = entry.unitCost === '' || entry.unitCost === null || entry.unitCost === undefined ? null : Number(entry.unitCost);
  const total = Number(entry.total || ((quantity || 0) * (unitCost || 0)) || 0);
  return {
    uid: entry.uid || makeUid(),
    scope: entry.scope === 'negocio' ? 'negocio' : 'personal',
    title: String(entry.title || '').trim(),
    description: String(entry.description || '').trim(),
    quantity: Number.isFinite(quantity) ? quantity : null,
    unitCost: Number.isFinite(unitCost) ? unitCost : null,
    total,
    purchaseDate: String(entry.purchaseDate || '').trim(),
    createdAt: String(entry.createdAt || nowIso()).trim(),
    updatedAt: String(entry.updatedAt || String(entry.createdAt || nowIso())).trim(),
    notes: String(entry.notes || '').trim(),
    images: Array.isArray(entry.images) ? entry.images.filter(Boolean) : [],
    quickMode: Boolean(entry.quickMode),
    _newFiles: []
  };
}

function fillEditor(entry) {
  els.editingUid.value = entry.uid;
  els.editingCreatedAt.value = entry.createdAt || '';
  els.scope.value = entry.scope || 'personal';
  els.title.value = entry.title || '';
  els.description.value = entry.description || '';
  els.purchaseDate.value = entry.purchaseDate || '';
  els.quantity.value = entry.quantity ?? '';
  els.unitCost.value = entry.unitCost ?? '';
  els.total.value = entry.total ?? '';
  els.notes.value = entry.notes || '';
  els.images.value = '';
  state.pendingExistingImages = [...(entry.images || [])];
  state.pendingNewFiles = [...(entry._newFiles || [])];
  els.editorTitle.textContent = `Editando: ${entry.title || entry.description.slice(0, 40) || 'gasto'}`;
  renderEditorPreviews();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function autoFillTotalIfNeeded() {
  const qty = Number(els.quantity.value || 0);
  const unit = Number(els.unitCost.value || 0);
  if (qty > 0 && unit >= 0 && !els.total.value) {
    els.total.value = (qty * unit).toFixed(2);
  }
}

function currentEditorExpense() {
  autoFillTotalIfNeeded();

  const description = String(els.description.value || '').trim();
  const purchaseDate = String(els.purchaseDate.value || '').trim();
  const quantityRaw = els.quantity.value;
  const unitCostRaw = els.unitCost.value;
  const totalRaw = els.total.value;

  const quantity = quantityRaw === '' ? null : Number(quantityRaw);
  const unitCost = unitCostRaw === '' ? null : Number(unitCostRaw);
  let total = totalRaw === '' ? null : Number(totalRaw);

  if (total === null && quantity !== null && unitCost !== null) {
    total = quantity * unitCost;
  }

  if (!description) throw new Error('La descripción es obligatoria.');
  if (!purchaseDate) throw new Error('La fecha de compra es obligatoria.');
  if (total === null || !Number.isFinite(total) || total < 0) {
    throw new Error('Debes escribir un total válido o llenar cantidad + costo unitario.');
  }
  if (quantity !== null && (!Number.isFinite(quantity) || quantity < 0)) throw new Error('La cantidad no es válida.');
  if (unitCost !== null && (!Number.isFinite(unitCost) || unitCost < 0)) throw new Error('El costo unitario no es válido.');

  const createdAt = els.editingCreatedAt.value || nowIso();
  return {
    uid: els.editingUid.value || makeUid(),
    scope: els.scope.value,
    title: String(els.title.value || '').trim(),
    description,
    purchaseDate,
    quantity,
    unitCost,
    total,
    notes: String(els.notes.value || '').trim(),
    images: [...state.pendingExistingImages],
    _newFiles: [...state.pendingNewFiles],
    createdAt,
    updatedAt: nowIso(),
    quickMode: !(quantity !== null && unitCost !== null)
  };
}

function renderRecordsList() {
  const search = state.searchTerm;
  const list = state.workingExpenses.filter(item => {
    if (!search) return true;
    const haystack = `${item.title} ${item.description} ${item.notes}`.toLowerCase();
    return haystack.includes(search);
  }).sort((a, b) => {
    const byPurchase = String(b.purchaseDate).localeCompare(String(a.purchaseDate));
    if (byPurchase !== 0) return byPurchase;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });

  els.recordCount.textContent = String(state.workingExpenses.length);

  if (!list.length) {
    els.recordsList.innerHTML = '<div class="muted-empty">No hay registros cargados o el filtro no encontró resultados.</div>';
    return;
  }

  els.recordsList.innerHTML = list.map(item => {
    const pendingImages = (item._newFiles || []).length;
    const edited = item.updatedAt && item.updatedAt !== item.createdAt;
    return `
      <article class="record-card">
        <div>
          <h3>${escapeHtml(item.title || item.description.slice(0, 60) || 'Gasto')}</h3>
          <p>${escapeHtml(item.description)}</p>
          <div class="meta-row">
            <span class="pill ${item.scope}">${item.scope === 'negocio' ? 'Negocios' : 'Personal'}</span>
            <span class="pill neutral">Compra: ${escapeHtml(formatDate(item.purchaseDate))}</span>
            <span class="pill neutral">Agregado: ${escapeHtml(formatDate(item.createdAt, true))}</span>
            ${edited ? `<span class="pill draft">Editado: ${escapeHtml(formatDate(item.updatedAt, true))}</span>` : ''}
          </div>
          <div class="meta-row">
            <span class="pill neutral">${item.quantity !== null && item.unitCost !== null ? `${escapeHtml(String(item.quantity))} × ${escapeHtml(formatCurrency(item.unitCost))}` : 'Registro rápido por total'}</span>
            ${item.notes ? `<span class="pill neutral">${escapeHtml(item.notes)}</span>` : ''}
            <span class="pill draft">${pendingImages} imágenes nuevas</span>
          </div>
          ${(item.images.length || pendingImages) ? `
            <div class="preview-mini">
              ${(item.images || []).slice(0, 4).map(src => `<img src="${escapeHtml(src)}" alt="Factura">`).join('')}
              ${(item._newFiles || []).slice(0, 4).map(file => `<img src="${escapeHtml(URL.createObjectURL(file))}" alt="Nueva">`).join('')}
            </div>
          ` : ''}
          <div class="action-row">
            <button class="btn ghost small" type="button" data-action="edit" data-uid="${item.uid}">Editar</button>
            <button class="btn ghost small" type="button" data-action="duplicate" data-uid="${item.uid}">Duplicar</button>
            <button class="btn danger small" type="button" data-action="delete" data-uid="${item.uid}">Eliminar</button>
          </div>
        </div>
        <div class="record-side">
          <div class="record-total">${escapeHtml(formatCurrency(item.total))}</div>
          <small>${item.quickMode ? 'Total ingresado manualmente' : 'Total calculado / editado'}</small>
        </div>
      </article>
    `;
  }).join('');
}

function upsertExpense(entry) {
  const normalized = normalizeExpense(entry);
  normalized.uid = entry.uid || normalized.uid;
  normalized.images = [...(entry.images || [])];
  normalized._newFiles = [...(entry._newFiles || [])];
  normalized.createdAt = entry.createdAt || normalized.createdAt;
  normalized.updatedAt = entry.updatedAt || normalized.updatedAt;

  const index = state.workingExpenses.findIndex(item => item.uid === normalized.uid);
  if (index >= 0) state.workingExpenses[index] = normalized;
  else state.workingExpenses.unshift(normalized);
  setDirty(true);
  renderRecordsList();
}

function utf8FromBase64(base64) {
  const binary = atob(base64.replace(/\n/g, ''));
  const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function githubRequest(path, method = 'GET', body = null, cfg = null) {
  const config = cfg || validateConfig(true);
  const url = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${path}`;
  const headers = {
    'Accept': 'application/vnd.github+json',
    'Authorization': `Bearer ${config.token}`,
    'X-GitHub-Api-Version': '2022-11-28'
  };

  const res = await fetch(url + (method === 'GET' ? `?ref=${encodeURIComponent(config.branch)}` : ''), {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.message || `GitHub respondió ${res.status}.`);
  return payload;
}

async function fetchPublicExpenses() {
  const cfg = validateConfig(false);
  showStatus('Cargando expenses.json desde GitHub...');
  const url = `https://raw.githubusercontent.com/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/${encodeURIComponent(cfg.branch)}/expenses.json?v=${Date.now()}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`No se pudo leer expenses.json (${res.status}). Revisa owner, repo, rama y que exista el archivo.`);
  const data = await res.json();
  state.workingExpenses = Array.isArray(data) ? data.map(normalizeExpense) : [];
  setDirty(false);
  renderRecordsList();
  clearEditor();
  showStatus('Registros cargados correctamente.', 'success');
}

function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function compressImage(file) {
  const bitmap = await createImageBitmap(file);
  const maxSide = 1800;
  let { width, height } = bitmap;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  width = Math.max(1, Math.round(width * scale));
  height = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, width, height);

  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  if (!blob) throw new Error(`No se pudo comprimir ${file.name}.`);
  const arrayBuffer = await blob.arrayBuffer();
  return { base64: arrayBufferToBase64(arrayBuffer), extension: 'jpg' };
}

async function uploadImage(file, entrySlug, index, cfg) {
  const compressed = await compressImage(file);
  const fileName = `${Date.now()}-${entrySlug}-${index + 1}.${compressed.extension}`;
  const repoPath = `receipts/${fileName}`;

  await githubRequest(repoPath, 'PUT', {
    message: `Agregar recibo ${fileName}`,
    content: compressed.base64,
    branch: cfg.branch
  }, cfg);

  return repoPath;
}

async function getRepoExpenses(cfg) {
  const data = await githubRequest('expenses.json', 'GET', null, cfg);
  return {
    sha: data.sha,
    expenses: JSON.parse(utf8FromBase64(data.content))
  };
}

async function saveRepoExpenses(expenses, sha, cfg) {
  const content = utf8ToBase64(JSON.stringify(expenses, null, 2));
  await githubRequest('expenses.json', 'PUT', {
    message: 'Actualizar gastos desde admin',
    content,
    sha,
    branch: cfg.branch
  }, cfg);
}

function collectImageSet(expenses) {
  const set = new Set();
  expenses.forEach(item => (item.images || []).forEach(path => set.add(path)));
  return set;
}

async function deleteRepoFileIfPossible(path, cfg) {
  try {
    const fileData = await githubRequest(path, 'GET', null, cfg);
    await githubRequest(path, 'DELETE', {
      message: `Eliminar archivo huérfano: ${path}`,
      sha: fileData.sha,
      branch: cfg.branch
    }, cfg);
  } catch (error) {
    console.warn('No se pudo eliminar archivo huérfano:', path, error);
  }
}

function finalizeExpenseForSave(entry) {
  return {
    uid: entry.uid,
    scope: entry.scope === 'negocio' ? 'negocio' : 'personal',
    title: String(entry.title || '').trim(),
    description: String(entry.description || '').trim(),
    quantity: entry.quantity === null ? null : Number(entry.quantity),
    unitCost: entry.unitCost === null ? null : Number(entry.unitCost),
    total: Number(entry.total || 0),
    purchaseDate: entry.purchaseDate,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt || entry.createdAt,
    notes: String(entry.notes || '').trim(),
    images: (entry.images || []).filter(Boolean),
    quickMode: Boolean(entry.quickMode)
  };
}

async function saveAllChanges() {
  ensureUnlocked();
  if (state.isSaving) return;
  const cfg = validateConfig(true);
  saveConfigIfNeeded();

  state.isSaving = true;
  els.saveAll.disabled = true;
  els.saveDraft.disabled = true;

  try {
    showStatus('Preparando cambios y sincronizando con GitHub...');
    const repoData = await getRepoExpenses(cfg);
    const oldImageSet = collectImageSet(Array.isArray(repoData.expenses) ? repoData.expenses.map(normalizeExpense) : []);

    const finalExpenses = [];
    for (const entry of state.workingExpenses) {
      const slug = slugify(entry.title || entry.description || 'recibo');
      const uploadedPaths = [];
      const newFiles = entry._newFiles || [];

      for (let i = 0; i < newFiles.length; i += 1) {
        showStatus(`Subiendo recibos: ${entry.title || entry.description} (${i + 1}/${newFiles.length})...`);
        uploadedPaths.push(await uploadImage(newFiles[i], slug, i, cfg));
      }

      finalExpenses.push(finalizeExpenseForSave({
        ...entry,
        images: [...(entry.images || []), ...uploadedPaths],
        _newFiles: []
      }));
    }

    finalExpenses.sort((a, b) => {
      const byPurchase = String(b.purchaseDate).localeCompare(String(a.purchaseDate));
      if (byPurchase !== 0) return byPurchase;
      return String(b.createdAt).localeCompare(String(a.createdAt));
    });

    showStatus('Guardando expenses.json...');
    await saveRepoExpenses(finalExpenses, repoData.sha, cfg);

    const newImageSet = collectImageSet(finalExpenses);
    const orphaned = [...oldImageSet].filter(path => path.startsWith('receipts/') && !newImageSet.has(path));
    for (const path of orphaned) {
      showStatus(`Eliminando recibo sin uso: ${path}`);
      await deleteRepoFileIfPossible(path, cfg);
    }

    state.workingExpenses = finalExpenses.map(normalizeExpense);
    setDirty(false);
    renderRecordsList();
    clearEditor();
    showStatus('Todos los cambios se guardaron correctamente en GitHub.', 'success');
  } catch (error) {
    console.error(error);
    showStatus(error.message || 'No se pudieron guardar los cambios.', 'error');
  } finally {
    state.isSaving = false;
    els.saveAll.disabled = false;
    els.saveDraft.disabled = false;
  }
}

function saveDraftFromEditor() {
  try {
    const entry = currentEditorExpense();
    upsertExpense(entry);
    showStatus(`Borrador guardado: ${entry.title || entry.description.slice(0, 45)}`, 'success');
    clearEditor();
  } catch (error) {
    showStatus(error.message || 'No se pudo guardar el borrador.', 'error');
  }
}

function handleImageSelection() {
  const files = [...els.images.files].filter(file => file.type.startsWith('image/'));
  if (!files.length) return;
  state.pendingNewFiles.push(...files);
  els.images.value = '';
  renderEditorPreviews();
}

function removeEditorImage(type, index) {
  if (type === 'existing') state.pendingExistingImages.splice(index, 1);
  if (type === 'new') state.pendingNewFiles.splice(index, 1);
  renderEditorPreviews();
}

function onPreviewClick(event) {
  const btn = event.target.closest('button[data-remove-image]');
  if (!btn) return;
  removeEditorImage(btn.dataset.removeImage, Number(btn.dataset.index));
}

function onRecordsListClick(event) {
  const btn = event.target.closest('button[data-action]');
  if (!btn) return;
  const uid = btn.dataset.uid;
  const action = btn.dataset.action;
  const index = state.workingExpenses.findIndex(item => item.uid === uid);
  const entry = state.workingExpenses[index];
  if (!entry) return;

  if (action === 'edit') {
    fillEditor(entry);
    return;
  }

  if (action === 'duplicate') {
    const copy = normalizeExpense({
      ...entry,
      uid: makeUid(),
      title: `${entry.title || 'Gasto'} copia`,
      createdAt: nowIso(),
      updatedAt: nowIso()
    });
    copy.images = [...(entry.images || [])];
    copy._newFiles = [];
    state.workingExpenses.unshift(copy);
    setDirty(true);
    renderRecordsList();
    showStatus('Registro duplicado.', 'success');
    return;
  }

  if (action === 'delete') {
    if (!confirm(`¿Eliminar el registro "${entry.title || entry.description.slice(0, 40)}" del borrador actual?`)) return;
    state.workingExpenses.splice(index, 1);
    if (els.editingUid.value === uid) clearEditor();
    setDirty(true);
    renderRecordsList();
  }
}

function onSearchInput() {
  state.searchTerm = String(els.searchRecords.value || '').trim().toLowerCase();
  renderRecordsList();
}

els.images.addEventListener('change', handleImageSelection);
els.saveDraft.addEventListener('click', saveDraftFromEditor);
els.newEntry.addEventListener('click', clearEditor);
els.loadExpenses.addEventListener('click', () => {
  fetchPublicExpenses().catch(error => {
    console.error(error);
    showStatus(error.message || 'No se pudieron cargar los registros.', 'error');
  });
});
els.saveAll.addEventListener('click', saveAllChanges);
els.recordsList.addEventListener('click', onRecordsListClick);
els.existingPreview.addEventListener('click', onPreviewClick);
els.newPreview.addEventListener('click', onPreviewClick);
els.searchRecords.addEventListener('input', onSearchInput);
els.unlockSession.addEventListener('click', unlockSession);
els.unlockToken.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') unlockSession();
});
els.form.addEventListener('submit', (event) => {
  event.preventDefault();
  saveDraftFromEditor();
});
[els.quantity, els.unitCost].forEach(el => el.addEventListener('input', autoFillTotalIfNeeded));
[els.owner, els.repo, els.branch, els.remember].forEach(el => el.addEventListener('change', saveConfigIfNeeded));
['click', 'keydown', 'mousemove', 'scroll', 'touchstart'].forEach(evt => {
  window.addEventListener(evt, resetInactivityTimer, { passive: true });
});

loadSavedConfig();
clearEditor();
renderRecordsList();
resetInactivityTimer();
