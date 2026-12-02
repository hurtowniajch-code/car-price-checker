// State
let currentListings = [];
let currentSort = { column: 'price', ascending: true };
let allEngineCapacities = [];
let engineCapacitiesByFuel = {};
let allPowers = [];
let powersByFuel = {};
let powersByCapacity = {};

// DOM elements
const form = document.getElementById('search-form');
const submitBtn = document.getElementById('submit-btn');
const loadingEl = document.getElementById('loading');
const errorEl = document.getElementById('error');
const resultsEl = document.getElementById('results');
const brandSelect = document.getElementById('brand');
const modelSelect = document.getElementById('model');
const brandAutocomplete = document.getElementById('brand-autocomplete');
const modelAutocomplete = document.getElementById('model-autocomplete');
const generationSelect = document.getElementById('generation');
const fetchOptionsBtn = document.getElementById('fetch-options-btn');
const fuelTypeSelect = document.getElementById('fuelType');

// ============================================================
// Vehicle category: cars, motorcycles, vans
// ============================================================

// Otomoto lists vans by make only - there is no model list to pick from, the model is typed
// (the same as Otomoto's own "Wpisz model" box). These are the makes that sell them.
const VAN_BRANDS = ['Citroen', 'DAF', 'Dacia', 'Fiat', 'Ford', 'Hyundai', 'Isuzu', 'Iveco', 'MAN',
  'Maxus', 'Mercedes-Benz', 'Mitsubishi', 'Nissan', 'Opel', 'Peugeot', 'Renault', 'Renault Trucks',
  'Toyota', 'Volkswagen'];

let category = 'osobowe';
const CATEGORY_TEXT = {
  osobowe: { brand: 'np. Audi, BMW...', model: 'np. A4, Golf...', capacityTolerance: null },
  'motocykle-i-quady': { brand: 'np. Yamaha, Honda...', model: 'np. MT, CBR, Ninja...', capacityTolerance: 15 },
  dostawcze: { brand: 'np. Fiat, Renault...', model: 'wpisz model, np. Ducato, Master', capacityTolerance: 5 },
};

/** brand -> models for the chosen category. Vans have makes but no model list. */
function brandsMap() {
  if (category === 'motocykle-i-quady') return typeof BRANDS_MODELS_MOTO !== 'undefined' ? BRANDS_MODELS_MOTO : {};
  if (category === 'dostawcze') return Object.fromEntries(VAN_BRANDS.map((b) => [b, []]));
  return BRANDS_MODELS;
}
function categoryBrands() {
  return Object.keys(brandsMap()).sort((a, b) => a.localeCompare(b, 'pl'));
}
function categoryModels() {
  const out = [];
  for (const [brand, models] of Object.entries(brandsMap())) for (const model of models) out.push({ brand, model });
  return out.sort((a, b) => a.model.localeCompare(b.model, 'pl'));
}

// ============================================================
// Multi-select helpers (for engineCapacity and power)
// ============================================================

function msPopulate(menuId, boxId, items, labelFn) {
  const menu = document.getElementById(menuId);
  const currentVals = msGetValues(menuId);
  menu.innerHTML = '';
  items.forEach(val => {
    const label = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = val;
    cb.checked = currentVals.includes(String(val));
    cb.addEventListener('change', () => msUpdateBox(menuId, boxId, labelFn));
    label.appendChild(cb);
    label.appendChild(document.createTextNode(' ' + labelFn(val)));
    menu.appendChild(label);
  });
  msUpdateBox(menuId, boxId, labelFn);
}

function msGetValues(menuId) {
  const menu = document.getElementById(menuId);
  return Array.from(menu.querySelectorAll('input[type=checkbox]:checked')).map(cb => cb.value);
}

function msUpdateBox(menuId, boxId, labelFn) {
  const vals = msGetValues(menuId);
  document.getElementById(boxId).textContent = vals.length === 0
    ? '-- dowolna --'
    : vals.map(v => labelFn(Number(v))).join(', ');
}

function msClear(menuId, boxId) {
  const menu = document.getElementById(menuId);
  if (menu) menu.querySelectorAll('input[type=checkbox]').forEach(cb => cb.checked = false);
  const box = document.getElementById(boxId);
  if (box) box.textContent = '-- dowolna --';
}

// Open/close on click
document.querySelectorAll('.ms-box').forEach(box => {
  box.addEventListener('click', e => {
    const menu = box.nextElementSibling;
    const isOpen = menu.style.display !== 'none';
    document.querySelectorAll('.ms-menu').forEach(m => m.style.display = 'none');
    document.querySelectorAll('.ms-box').forEach(b => b.classList.remove('ms-open'));
    if (!isOpen) {
      menu.style.display = 'block';
      box.classList.add('ms-open');
    }
    e.stopPropagation();
  });
});

document.addEventListener('click', (e) => {
  if (e.target.closest('.multi-select')) return;
  document.querySelectorAll('.ms-menu').forEach(m => m.style.display = 'none');
  document.querySelectorAll('.ms-box').forEach(b => b.classList.remove('ms-open'));
});

// ============================================================
// Brand & Model autocomplete
// ============================================================

function showAC(list) { list.classList.add('open'); }
function hideAC(list) { list.classList.remove('open'); list.innerHTML = ''; }

function buildBrandList(filter) {
  brandAutocomplete.innerHTML = '';
  const f = filter.toLowerCase();
  const all = categoryBrands();
  const matches = f ? all.filter(b => b.toLowerCase().includes(f)) : all;

  matches.forEach((brand) => {
    const li = document.createElement('li');
    li.textContent = brand;
    li.addEventListener('mousedown', (e) => {
      e.preventDefault();
      brandSelect.value = brand;
      hideAC(brandAutocomplete);
      if (category === 'osobowe') updateGenerationDropdown(brand, modelSelect.value);
    });
    brandAutocomplete.appendChild(li);
  });

  matches.length ? showAC(brandAutocomplete) : hideAC(brandAutocomplete);
}

function buildModelList(filter) {
  modelAutocomplete.innerHTML = '';
  const f = filter.toLowerCase();
  const brand = brandSelect.value;
  const map = brandsMap();
  // Vans: the model is typed, there is nothing to suggest.
  if (category === 'dostawcze') { hideAC(modelAutocomplete); return; }
  const hasBrand = brand && map[brand];

  let items;
  if (hasBrand) {
    items = map[brand]
      .filter(m => !f || m.toLowerCase().includes(f))
      .map(m => ({ model: m, brand }));
  } else {
    const allModels = categoryModels();
    const filtered = f ? allModels.filter(({ model }) => model.toLowerCase().includes(f)) : allModels;
    items = filtered.slice(0, 150);
  }

  items.forEach(({ model, brand: b }) => {
    const li = document.createElement('li');
    if (!hasBrand) {
      li.innerHTML = escapeHtml(model) + ' <span class="brand-hint">(' + escapeHtml(b) + ')</span>';
    } else {
      li.textContent = model;
    }
    li.addEventListener('mousedown', (e) => {
      e.preventDefault();
      modelSelect.value = model;
      hideAC(modelAutocomplete);
      if (!brandSelect.value || !map[brandSelect.value]) {
        brandSelect.value = b || '';
      }
      // Generations and the pre-scraped engine options exist for cars only.
      if (category !== 'osobowe') return;
      updateGenerationDropdown(brandSelect.value, model);
      populateOptionsFromPreScraped(brandSelect.value, model, generationSelect.value);
      autoFetchFromCache(brandSelect.value, model, generationSelect.value);
    });
    modelAutocomplete.appendChild(li);
  });

  items.length ? showAC(modelAutocomplete) : hideAC(modelAutocomplete);
}

function setupKeyboardNav(input, list, onSelect) {
  input.addEventListener('keydown', (e) => {
    const items = list.querySelectorAll('li');
    const active = list.querySelector('li.ac-active');
    let idx = active ? [...items].indexOf(active) : -1;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      active?.classList.remove('ac-active');
      const next = items[Math.min(idx + 1, items.length - 1)];
      next?.classList.add('ac-active');
      next?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      active?.classList.remove('ac-active');
      const prev = items[Math.max(idx - 1, 0)];
      prev?.classList.add('ac-active');
      prev?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && active) {
      e.preventDefault();
      active.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    } else if (e.key === 'Escape') {
      hideAC(list);
    }
  });
}

// Brand events
brandSelect.addEventListener('focus', () => buildBrandList(brandSelect.value));
brandSelect.addEventListener('click', () => buildBrandList(brandSelect.value));
brandSelect.addEventListener('input', () => {
  buildBrandList(brandSelect.value);
  updateGenerationDropdown(brandSelect.value, modelSelect.value);
});
brandSelect.addEventListener('blur', () => setTimeout(() => hideAC(brandAutocomplete), 150));
setupKeyboardNav(brandSelect, brandAutocomplete);

// Model events
modelSelect.addEventListener('focus', () => buildModelList(modelSelect.value));
modelSelect.addEventListener('click', () => buildModelList(modelSelect.value));
modelSelect.addEventListener('input', () => {
  buildModelList(modelSelect.value);
  const m = modelSelect.value;
  if (!m) { updateGenerationDropdown('', ''); return; }
  updateGenerationDropdown(brandSelect.value, m);
  populateOptionsFromPreScraped(brandSelect.value, m, generationSelect.value);
});
modelSelect.addEventListener('blur', () => setTimeout(() => hideAC(modelAutocomplete), 150));
setupKeyboardNav(modelSelect, modelAutocomplete);

// Close on outside click
document.addEventListener('click', (e) => {
  if (!brandSelect.closest('.autocomplete-wrapper').contains(e.target)) hideAC(brandAutocomplete);
  if (!modelSelect.closest('.autocomplete-wrapper').contains(e.target)) hideAC(modelAutocomplete);
});

// Populate generation dropdown based on brand + model
function updateGenerationDropdown(brand, model) {
  generationSelect.innerHTML = '';
  const gens = (GENERATIONS[brand] && GENERATIONS[brand][model]) || [];

  if (gens.length === 0) {
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = '-- brak danych o generacjach --';
    generationSelect.appendChild(placeholder);
    generationSelect.disabled = true;
    return;
  }

  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = '-- wybierz generację --';
  generationSelect.appendChild(placeholder);

  gens.forEach((gen) => {
    const opt = document.createElement('option');
    opt.value = gen.slug;
    opt.textContent = gen.name;
    generationSelect.appendChild(opt);
  });

  generationSelect.disabled = false;
}

// When generation changes: re-populate options with generation-specific data
generationSelect.addEventListener('change', () => {
  if (brandSelect.value && modelSelect.value) {
    populateOptionsFromPreScraped(brandSelect.value, modelSelect.value, generationSelect.value);
    autoFetchFromCache(brandSelect.value, modelSelect.value, generationSelect.value);
  }
});

// Auto-populate from server cache when model is selected (no button click needed)
async function autoFetchFromCache(brand, model, generation) {
  if (!brand || !model) return;
  try {
    const genParam = generation ? `&generation=${encodeURIComponent(generation)}` : '';
    const res = await fetch(`/api/options?brand=${encodeURIComponent(brand)}&model=${encodeURIComponent(model)}${genParam}`);
    const data = await res.json();
    if (!data.success) return;

    const currentFuel = fuelTypeSelect.value;
    fuelTypeSelect.innerHTML = '<option value="">-- dowolny --</option>';
    data.fuelTypes.forEach((fuel) => {
      const opt = document.createElement('option');
      opt.value = fuel;
      opt.textContent = fuel;
      fuelTypeSelect.appendChild(opt);
    });
    if (currentFuel) fuelTypeSelect.value = currentFuel;

    allEngineCapacities = data.engineCapacities || [];
    engineCapacitiesByFuel = data.engineCapacitiesByFuel || {};
    updateEngineCapacityDropdown();

    allPowers = data.powers || [];
    powersByFuel = data.powersByFuel || {};
    powersByCapacity = data.powersByCapacity || {};
    updatePowerDropdown();

    const date = data.cachedAt ? data.cachedAt.slice(0, 10) : '';
    fetchOptionsBtn.textContent = `Odśwież dane (ostatni update: ${date})`;
  } catch (e) {
    // silent — user can still click the button manually
  }
}

// ============================================================
// Auto-populate options from pre-scraped data
// ============================================================

const transmissionSelect = document.getElementById('transmission');

function populateOptionsFromPreScraped(brand, model, genSlug) {
  if (typeof MODEL_OPTIONS === 'undefined') return;

  const modelOpts = MODEL_OPTIONS[brand] && MODEL_OPTIONS[brand][model];
  if (!modelOpts) {
    // No pre-scraped data — show fetch button as fallback
    fetchOptionsBtn.style.display = '';
    return;
  }

  // Use generation-specific data if available, otherwise fall back to model-level
  const opts = (genSlug && modelOpts.byGeneration && modelOpts.byGeneration[genSlug])
    ? modelOpts.byGeneration[genSlug]
    : modelOpts;

  // Populate fuel type dropdown
  const currentFuel = fuelTypeSelect.value;
  fuelTypeSelect.innerHTML = '<option value="">-- dowolny --</option>';
  (opts.fuelTypes || []).forEach((fuel) => {
    const opt = document.createElement('option');
    opt.value = fuel;
    opt.textContent = fuel;
    fuelTypeSelect.appendChild(opt);
  });
  if (currentFuel) fuelTypeSelect.value = currentFuel;

  // Populate transmission dropdown from pre-scraped gearboxes
  if (opts.gearboxes && opts.gearboxes.length > 0) {
    const gearboxToValue = {
      'Manualna': 'Manual',
      'Automatyczna': 'Automatic',
    };
    const currentTrans = transmissionSelect.value;
    transmissionSelect.innerHTML = '<option value="">-- dowolna --</option>';
    opts.gearboxes.forEach((g) => {
      const opt = document.createElement('option');
      opt.value = gearboxToValue[g] || g;
      opt.textContent = g;
      transmissionSelect.appendChild(opt);
    });
    if (currentTrans) transmissionSelect.value = currentTrans;
  }

  // Store engine capacity data for fuel-type filtering
  allEngineCapacities = opts.engineCapacities || [];
  engineCapacitiesByFuel = opts.engineCapacitiesByFuel || {};
  updateEngineCapacityDropdown();

  // Store power data
  allPowers = opts.powers || [];
  powersByFuel = opts.powersByFuel || {};
  powersByCapacity = opts.powersByCapacity || {};
  updatePowerDropdown();

  // Keep fetch button visible as fallback
  fetchOptionsBtn.style.display = '';
}

// ============================================================
// Fetch options from Otomoto (fallback when no pre-scraped data)
// ============================================================

fetchOptionsBtn.addEventListener('click', async () => {
  if (!brandSelect.value || !modelSelect.value) {
    showError('Wypełnij markę i model przed pobraniem danych.');
    return;
  }
  hideError();

  fetchOptionsBtn.disabled = true;
  fetchOptionsBtn.textContent = 'Pobieram...';

  try {
    const response = await fetch('/api/options', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: brandSelect.value,
        model: modelSelect.value,
        generation: generationSelect.value || undefined,
        year: document.getElementById('year').value || undefined,
        yearRange: document.getElementById('yearRange').value,
        mileage: document.getElementById('mileage').value ? document.getElementById('mileage').value * 1000 : undefined,
        mileageRange: document.getElementById('mileageRange').value,
        damaged: document.getElementById('damaged').value || undefined,
      }),
    });

    const data = await response.json();

    if (!data.success) {
      showError(data.error || 'Nie udało się pobrać danych.');
      return;
    }

    // Populate fuel type dropdown
    const currentFuel = fuelTypeSelect.value;
    fuelTypeSelect.innerHTML = '<option value="">-- dowolny --</option>';
    data.fuelTypes.forEach((fuel) => {
      const opt = document.createElement('option');
      opt.value = fuel;
      opt.textContent = fuel;
      fuelTypeSelect.appendChild(opt);
    });
    if (currentFuel) fuelTypeSelect.value = currentFuel;

    // Store engine capacity data for fuel-type filtering
    allEngineCapacities = data.engineCapacities || [];
    engineCapacitiesByFuel = data.engineCapacitiesByFuel || {};

    // Populate engine capacity dropdown (filtered by current fuel type if selected)
    updateEngineCapacityDropdown();

    // Store power data
    allPowers = data.powers || [];
    powersByFuel = data.powersByFuel || {};
    powersByCapacity = data.powersByCapacity || {};

    // Populate power dropdown (filtered by current fuel type if selected)
    updatePowerDropdown();

    fetchOptionsBtn.textContent = 'Pobrano (' + data.listingsScanned + ' ogłoszeń)';
  } catch (err) {
    showError('Błąd połączenia: ' + err.message);
    fetchOptionsBtn.textContent = 'Pobierz dane z Otomoto';
  } finally {
    fetchOptionsBtn.disabled = false;
  }
});

// ============================================================
// Engine capacity filtering by fuel type
// ============================================================

function updateEngineCapacityDropdown() {
  const selectedFuel = fuelTypeSelect.value;
  const capacities = selectedFuel && engineCapacitiesByFuel[selectedFuel]
    ? engineCapacitiesByFuel[selectedFuel]
    : allEngineCapacities;
  msPopulate('engineCapacity-menu', 'engineCapacity-box', capacities,
    cc => new Intl.NumberFormat('pl-PL').format(cc) + ' ccm');
}

// Update power dropdown (filtered by fuel type and/or selected engine capacities)
function updatePowerDropdown() {
  const selectedFuel = fuelTypeSelect.value;
  let powers = selectedFuel && powersByFuel[selectedFuel]
    ? powersByFuel[selectedFuel]
    : allPowers;

  const selectedCaps = msGetValues('engineCapacity-menu').map(Number);
  if (selectedCaps.length > 0 && Object.keys(powersByCapacity).length > 0) {
    const allowed = new Set();
    selectedCaps.forEach(cap => {
      Object.keys(powersByCapacity).forEach(k => {
        if (Math.abs(Number(k) - cap) <= 2) {
          powersByCapacity[Number(k)].forEach(p => allowed.add(p));
        }
      });
    });
    powers = powers.filter(p => allowed.has(p));
  }

  msPopulate('power-menu', 'power-box', powers,
    hp => hp + ' KM (' + Math.round(hp * 0.7355) + ' kW)');
}

// When engine capacity selection changes, re-filter power dropdown
document.getElementById('engineCapacity-menu').addEventListener('change', () => {
  if (allPowers.length > 0) updatePowerDropdown();
});

// When fuel type changes, update engine capacities and powers
fuelTypeSelect.addEventListener('change', () => {
  if (allEngineCapacities.length > 0) {
    updateEngineCapacityDropdown();
  }
  if (allPowers.length > 0) {
    updatePowerDropdown();
  }
});

// ============================================================
// Reset
// ============================================================

document.getElementById('reset-btn').addEventListener('click', () => {
  // Text inputs
  brandSelect.value = '';
  modelSelect.value = '';
  document.getElementById('year').value = '';
  document.getElementById('mileage').value = '';
  document.getElementById('version').value = '';
  document.getElementById('capacityInput').value = '';

  // Generation
  generationSelect.innerHTML = '<option value="">-- wybierz model --</option>';
  generationSelect.disabled = true;

  // Selects with defaults
  document.getElementById('yearRange').value = '1';
  document.getElementById('mileageRange').value = '25';
  document.getElementById('transmission').value = '';
  document.getElementById('damaged').value = 'undamaged';
  document.getElementById('trimPercent').value = '5';

  // Dropdowns populated from scrape
  fuelTypeSelect.innerHTML = '<option value="">-- dowolny --</option>';
  msClear('engineCapacity-menu', 'engineCapacity-box');
  msClear('power-menu', 'power-box');
  allEngineCapacities = [];
  engineCapacitiesByFuel = {};
  allPowers = [];
  powersByFuel = {};

  // Clear results
  hideError();
  hideResults();
  currentListings = [];
});

// ============================================================
// Form submit & search
// ============================================================

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  await performSearch();
});

function setCategory(next) {
  if (next === category) return;
  category = next;
  document.querySelectorAll('.cat-btn').forEach((b) => b.classList.toggle('active', b.dataset.cat === next));
  const isCar = next === 'osobowe';
  document.getElementById('generation-group').hidden = !isCar;
  document.getElementById('capacity-ms-group').hidden = !isCar;
  document.getElementById('power-ms-group').hidden = !isCar;
  document.getElementById('capacity-input-group').hidden = isCar;
  fetchOptionsBtn.hidden = !isCar;
  document.getElementById('refreshBrandModelsBtn').hidden = !isCar;
  brandSelect.placeholder = CATEGORY_TEXT[next].brand;
  modelSelect.placeholder = CATEGORY_TEXT[next].model;
  // A make or model from another category means nothing here.
  document.getElementById('reset-btn').click();
}
document.querySelectorAll('.cat-btn').forEach((b) => b.addEventListener('click', () => setCategory(b.dataset.cat)));

async function performSearch() {
  showLoading();
  hideError();
  hideResults();

  // Parse generation year range from selected option text (e.g. "B8 (2007-2015)")
  let generationYearFrom = undefined;
  let generationYearTo = undefined;
  if (generationSelect.value) {
    const genText = generationSelect.options[generationSelect.selectedIndex].textContent || '';
    const yearMatch = genText.match(/\((\d{4})-(\d{4})?\)/);
    if (yearMatch) {
      generationYearFrom = yearMatch[1];
      generationYearTo = yearMatch[2] || undefined;
    }
  }

  const formData = {
    brand: brandSelect.value,
    model: modelSelect.value,
    generation: generationSelect.value || undefined,
    generationYearFrom,
    generationYearTo,
    year: document.getElementById('year').value || undefined,
    yearRange: document.getElementById('yearRange').value,
    mileage: document.getElementById('mileage').value ? document.getElementById('mileage').value * 1000 : undefined,
    mileageRange: document.getElementById('mileageRange').value,
    version: document.getElementById('version').value.trim() || undefined,
    fuelType: document.getElementById('fuelType').value || undefined,
    engineCapacities: msGetValues('engineCapacity-menu').map(Number),
    powers: msGetValues('power-menu').map(Number),
    transmission: document.getElementById('transmission').value || undefined,
    damaged: document.getElementById('damaged').value || undefined,
    trimPercent: document.getElementById('trimPercent').value,
    category,
  };
  if (category !== 'osobowe') {
    // No generations or scraped engine lists here: one typed capacity, asked of Otomoto itself.
    const cc = Number(document.getElementById('capacityInput').value);
    formData.generation = undefined;
    formData.generationYearFrom = undefined;
    formData.generationYearTo = undefined;
    formData.engineCapacities = cc > 0 ? [cc] : [];
    formData.powers = [];
    if (cc > 0) {
      formData.capacityInUrl = true;
      formData.engineCapacityTolerance = CATEGORY_TEXT[category].capacityTolerance;
    }
  }

  try {
    const response = await fetch('/api/estimate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formData),
    });

    const data = await response.json();

    if (!data.success) {
      showError(data.error || 'Wystąpił nieznany błąd.');
      return;
    }

    if (data.listings.length === 0) {
      showError('Nie znaleziono ogłoszeń dla tych kryteriów. Spróbuj poszerzyć wyszukiwanie (np. usuń wersję lub zwiększ zakres roku).');
      return;
    }

    currentListings = data.listings;
    renderStats(data.stats);
    renderListings(data.listings);
    setOtomotoLink(data.searchUrl);
    showResults();
  } catch (err) {
    showError('Błąd połączenia: ' + err.message);
  } finally {
    hideLoading();
  }
}

// Render price stats
function renderStats(stats) {
  if (!stats) return;
  document.getElementById('stat-count').textContent = stats.count;
  document.getElementById('stat-min').textContent = formatPrice(stats.min);
  document.getElementById('stat-max').textContent = formatPrice(stats.max);
  document.getElementById('stat-avg').textContent = formatPrice(stats.average);
  document.getElementById('stat-median').textContent = formatPrice(stats.median);
}

// Render listings table
function renderListings(listings) {
  const tbody = document.getElementById('listings-body');
  tbody.innerHTML = '';

  listings.forEach((listing) => {
    const row = document.createElement('tr');
    row.innerHTML =
      '<td>' + escapeHtml(listing.title) + '</td>' +
      '<td class="price-cell">' + formatPrice(listing.price) + '</td>' +
      '<td>' + (listing.year || '-') + '</td>' +
      '<td>' + (listing.mileage ? formatMileage(listing.mileage) : '-') + '</td>' +
      '<td>' + (listing.fuelType || '-') + '</td>' +
      '<td>' + (listing.engineCapacity ? new Intl.NumberFormat('pl-PL').format(listing.engineCapacity) + ' ccm' : '-') + '</td>' +
      '<td>' + (listing.power ? listing.power + ' KM' : '-') + '</td>' +
      '<td>' + (listing.link ? '<a href="' + escapeHtml(listing.link) + '" target="_blank" rel="noopener">Zobacz</a>' : '-') + '</td>';
    tbody.appendChild(row);
  });
}

// Table sorting
document.querySelectorAll('th[data-sort]').forEach((th) => {
  th.addEventListener('click', () => {
    const column = th.getAttribute('data-sort');

    if (currentSort.column === column) {
      currentSort.ascending = !currentSort.ascending;
    } else {
      currentSort.column = column;
      currentSort.ascending = true;
    }

    // Update header indicators
    document.querySelectorAll('th[data-sort]').forEach((h) => {
      h.classList.remove('active');
      h.textContent = h.textContent.replace(/ [▲▼]$/, '');
    });
    th.classList.add('active');
    th.textContent += currentSort.ascending ? ' ▲' : ' ▼';

    // Sort listings
    const sorted = [...currentListings].sort((a, b) => {
      let valA = a[column];
      let valB = b[column];

      if (valA === null || valA === undefined) valA = '';
      if (valB === null || valB === undefined) valB = '';

      if (typeof valA === 'number' && typeof valB === 'number') {
        return currentSort.ascending ? valA - valB : valB - valA;
      }

      const strA = String(valA).toLowerCase();
      const strB = String(valB).toLowerCase();
      const cmp = strA.localeCompare(strB, 'pl');
      return currentSort.ascending ? cmp : -cmp;
    });

    renderListings(sorted);
  });
});

// Set otomoto search link
function setOtomotoLink(url) {
  const link = document.getElementById('otomoto-link');
  link.href = url;
}

// Formatting helpers
function formatPrice(n) {
  return new Intl.NumberFormat('pl-PL', {
    style: 'currency',
    currency: 'PLN',
    maximumFractionDigits: 0,
  }).format(n);
}

function formatMileage(n) {
  return new Intl.NumberFormat('pl-PL').format(n) + ' km';
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.appendChild(document.createTextNode(str));
  return div.innerHTML;
}

// UI toggles
function showLoading() {
  loadingEl.classList.remove('hidden');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Szukam...';
}

function hideLoading() {
  loadingEl.classList.add('hidden');
  submitBtn.disabled = false;
  submitBtn.textContent = 'Sprawdź cenę na Otomoto';
}

function showError(msg) {
  errorEl.textContent = msg;
  errorEl.classList.remove('hidden');
}

function hideError() {
  errorEl.classList.add('hidden');
}

function showResults() {
  resultsEl.classList.remove('hidden');
}

function hideResults() {
  resultsEl.classList.add('hidden');
}

// ============================================================
// Refresh the model list of one brand from Otomoto
// ============================================================

const refreshBrandModelsBtn = document.getElementById('refreshBrandModelsBtn');
const brandModelsInfo = document.getElementById('brandModelsInfo');

refreshBrandModelsBtn.addEventListener('click', async () => {
  const brand = brandSelect.value;
  if (!brand) {
    showError('Wybierz markę, aby odświeżyć listę modeli.');
    return;
  }
  hideError();

  const label = refreshBrandModelsBtn.textContent;
  refreshBrandModelsBtn.disabled = true;
  refreshBrandModelsBtn.textContent = 'Pobieram modele...';

  try {
    const response = await fetch('/api/catalog/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'osobowe', brand }),
    });
    const data = await response.json();

    if (!data.success) {
      showError(data.error || 'Nie udało się odświeżyć modeli.');
      refreshBrandModelsBtn.textContent = label;
      return;
    }

    const brandData = await (await fetch(`/api/catalog?category=osobowe&brand=${encodeURIComponent(brand)}`)).json();
    if (brandData.success) {
      BRANDS_MODELS[brand] = brandData.brand.models.map((m) => m.name).sort((a, b) => a.localeCompare(b, 'pl'));
      buildModelList(modelSelect.value);
    }

    const date = (data.crawledAt || '').slice(0, 10);
    refreshBrandModelsBtn.textContent = `Odśwież modele marki (${date})`;
    const parts = [`${data.brand}: ${data.models} modeli`];
    if (data.added.length) parts.push(`+${data.added.length} nowe`);
    if (data.removed.length) parts.push(`-${data.removed.length}`);
    brandModelsInfo.textContent = parts.join(', ');
  } catch (err) {
    showError('Nie udało się odświeżyć modeli: ' + err.message);
    refreshBrandModelsBtn.textContent = label;
  } finally {
    refreshBrandModelsBtn.disabled = false;
  }
});
