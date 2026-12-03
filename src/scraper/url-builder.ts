import { SearchParams } from '../types';

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\-]/g, '');
}

// Some models have Otomoto slugs that differ from slugify(modelName)
const MODEL_SLUG_OVERRIDES: Record<string, Record<string, string>> = {
  'mercedes-benz': {
    'gla': 'gla-klasa',
    'glb': 'glb-klasa',
    'glc': 'glc-klasa',
    'gle': 'gle-klasa',
    'gls': 'gls-klasa',
    'gl':  'gl-klasa',
    'glk': 'glk-klasa',
  },
};

export function buildOtomotoUrl(params: SearchParams, page: number = 1): string {
  const brandSlug = slugify(params.brand);
  const rawModelSlug = slugify(params.model);
  // The catalog knows the real slug when it can place the vehicle ("YZF-R7" is listed as
  // r7); otherwise fall back to the old behaviour, which is correct for ordinary cars.
  const modelSlug =
    params.modelSlug ?? MODEL_SLUG_OVERRIDES[brandSlug]?.[rawModelSlug] ?? rawModelSlug;

  // Was hardcoded to 'osobowe', which sent every motorcycle looking for itself among
  // passenger cars and finding nothing. Cars remain the default.
  const section = params.category ?? 'osobowe';
  // The vans section has no model filter: a model in the path is ignored (/dostawcze/fiat/ducato
  // lists all 1607 Fiat vans). Its "Wpisz model" box is a text search, /q-ducato, which does
  // narrow it (1118) - checked 2 Dec 2026.
  const base = section === 'dostawcze'
    ? `https://www.otomoto.pl/${section}/${brandSlug}/q-${rawModelSlug}`
    : `https://www.otomoto.pl/${section}/${brandSlug}/${modelSlug}`;

  const query = new URLSearchParams();

  // Year range: ±yearRange from the spec year, clamped to generation range if available
  if (params.year) {
    const range = params.yearRange ?? 1;
    let yearFrom = params.year - range;
    let yearTo = params.year + range;
    if (params.generationYearFrom && yearFrom < params.generationYearFrom) {
      yearFrom = params.generationYearFrom;
    }
    if (params.generationYearTo && yearTo > params.generationYearTo) {
      yearTo = params.generationYearTo;
    }
    // Only apply year filter if the range is valid (generation filter already scopes it)
    if (yearFrom <= yearTo) {
      query.set('search[filter_float_year:from]', String(yearFrom));
      query.set('search[filter_float_year:to]', String(yearTo));
    }
  }

  // Mileage range: ±mileageRange km from input
  if (params.mileage) {
    const mileageRange = (params.mileageRange ?? 25) * 1000;
    const from = Math.max(0, params.mileage - mileageRange);
    const to = params.mileage + mileageRange;
    query.set('search[filter_float_mileage:from]', String(from));
    query.set('search[filter_float_mileage:to]', String(to));
  }

  // Model as a filter as well as in the path. In Dec 2026 Otomoto renamed the Mercedes
  // paths (klasa-e -> e-klasa) and silently ignores the old ones: /mercedes-benz/klasa-e
  // listed all 17,500 Mercedes, so the 64 newest we read were mostly C-class and GLC thrown
  // away by the title filter. search[filter_enum_model] takes the catalog slug (the catalog
  // is read from this very filter) and works whatever the path says. Only with a catalog
  // slug: a guessed one there can empty the search (glc-klasa as a filter = 0 listings).
  if (params.modelSlug && section !== 'dostawcze') {
    query.set('search[filter_enum_model]', params.modelSlug);
  }

  // Generation filter (e.g. gen-e90-2005-2012)
  if (params.generation) {
    query.set('search[filter_enum_generation]', params.generation);
  }

  // Engine capacity is NOT included in the URL by default — in March 2026 Otomoto returned
  // anti-bot pages for capacity-filtered URLs. The post-filter in estimate.ts matches it.
  //
  // Opt-in (the autazbelgii panel asks for it): without it a search reads the 64 newest
  // adverts of every engine and keeps the few with the right one - a 1.0 Touran found none
  // among 64 Tourans 1.4/1.5. Tested again on 2 Dec 2026: the filter is served normally.
  const caps = params.engineCapacities?.length ? params.engineCapacities
    : params.engineCapacity ? [params.engineCapacity] : null;
  if (params.capacityInUrl && caps && caps.length > 0) {
    const tol = params.engineCapacityTolerance ?? 5;
    query.set('search[filter_float_engine_capacity:from]', String(Math.max(0, Math.min(...caps) - tol)));
    query.set('search[filter_float_engine_capacity:to]', String(Math.max(...caps) + tol));
  }

  // Fuel type filter — maps Polish display values to Otomoto enum values
  if (params.fuelType) {
    const fuelMap: Record<string, string> = {
      'benzyna': 'petrol',
      'diesel': 'diesel',
      'hybryda': 'hybrid',
      'elektryczny': 'electric',
      'electric': 'electric',
      'lpg': 'lpg',
      'cng': 'cng',
      'benzyna+lpg': 'lpg',
      'hybryda plug-in': 'plug-in_hybrid',
    };
    const fuelKey = params.fuelType.toLowerCase();
    const fuelEnum = fuelMap[fuelKey];
    if (fuelEnum) {
      query.set('search[filter_enum_fuel_type]', fuelEnum);
    }
  }

  // Power — single or multiple values (±2 KM around min/max)
  const pwrs = params.powers?.length ? params.powers
    : params.power ? [params.power] : null;
  if (pwrs && pwrs.length > 0) {
    query.set('search[filter_float_engine_power:from]', String(Math.min(...pwrs) - 2));
    query.set('search[filter_float_engine_power:to]', String(Math.max(...pwrs) + 2));
  }

  // Damaged filter: "undamaged" or "damaged"
  if (params.damaged === 'undamaged') {
    query.set('search[filter_enum_damaged]', '0');
  } else if (params.damaged === 'damaged') {
    query.set('search[filter_enum_damaged]', '1');
  }

  // Sort order (default: price ascending; options fetch uses created_at:desc for variety)
  query.set('search[order]', params.sort ?? 'filter_float_price:asc');
  query.set('search[advanced_search_expanded]', 'true');

  if (page > 1) {
    query.set('page', String(page));
  }

  return `${base}?${query.toString()}`;
}
