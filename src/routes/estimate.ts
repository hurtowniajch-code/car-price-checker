import { Router, Request, Response } from 'express';
import { scrapeOtomotoFast } from '../scraper/otomoto-fetch-scraper';
import { calculatePriceStats } from '../analysis/price-stats';
import { SearchParams, EstimateResponse } from '../types';
import { loadCatalog } from '../catalog/store';
import { resolveCategory } from '../catalog/resolve-category';
import { resolveModelSlug, buildModelTitlePattern } from '../catalog/resolve-model';
import { isCategoryId } from '../catalog/types';
import { EstimateCache } from '../cache/estimate-cache';
import path from 'path';

const router = Router();

// Kept for a day and written to disk: every miss costs several Otomoto pages through a
// metered proxy, and a bulk valuation asks the same question over and over - twenty Golfs
// of the same year and mileage band are one search, not twenty.
const cache = new EstimateCache<EstimateResponse>(
  path.resolve(__dirname, '..', '..', 'data', 'estimate-cache.json')
);
setInterval(() => cache.save(), 60_000).unref();
process.on('exit', () => cache.save());

function getCacheKey(params: SearchParams): string {
  return JSON.stringify({
    brand: params.brand.toLowerCase(),
    model: params.model.toLowerCase(),
    generation: params.generation,
    year: params.year,
    yearRange: params.yearRange,
    mileage: params.mileage,
    mileageRange: params.mileageRange,
    version: params.version?.toLowerCase(),
    fuelType: params.fuelType?.toLowerCase(),
    engineCapacities: params.engineCapacities,
    powers: params.powers,
    transmission: params.transmission?.toLowerCase(),
    capacityInUrl: params.capacityInUrl,
    engineCapacityTolerance: params.engineCapacityTolerance,
    damaged: params.damaged,
    trimPercent: params.trimPercent,
    category: params.category,
    modelSlug: params.modelSlug,
  });
}

router.post('/', async (req: Request, res: Response) => {
  const { brand, model, generation, generationYearFrom, generationYearTo, year, yearRange, mileage, mileageRange, version, fuelType, engineCapacity, power, transmission, damaged, trimPercent } = req.body;
  const engineCapacities: number[] = Array.isArray(req.body.engineCapacities) && req.body.engineCapacities.length > 0
    ? req.body.engineCapacities.map(Number)
    : engineCapacity ? [parseInt(engineCapacity, 10)] : [];
  const powers: number[] = Array.isArray(req.body.powers) && req.body.powers.length > 0
    ? req.body.powers.map(Number)
    : power ? [parseInt(power, 10)] : [];

  // Validate required fields
  if (!brand || !model) {
    res.status(400).json({
      success: false,
      error: 'Wymagane pola: marka, model.',
      searchParams: { brand, model },
      searchUrl: '',
      stats: null,
      listings: [],
      scrapedAt: new Date().toISOString(),
    } as EstimateResponse);
    return;
  }

  // Which Otomoto section, and which model slug within it. Both come from the catalog, so
  // a motorcycle is no longer searched for among passenger cars under a slug nobody lists.
  const catalog = loadCatalog();
  const resolvedCategory = isCategoryId(req.body.category)
    ? req.body.category
    : resolveCategory(brand, model, catalog);

  const searchParams: SearchParams = {
    brand: brand.trim(),
    model: model.trim(),
    generation: generation || undefined,
    generationYearFrom: generationYearFrom ? parseInt(generationYearFrom, 10) : undefined,
    generationYearTo: generationYearTo ? parseInt(generationYearTo, 10) : undefined,
    year: year ? parseInt(year, 10) : undefined,
    yearRange: yearRange !== undefined && yearRange !== '' ? parseInt(yearRange, 10) : undefined,
    mileage: mileage ? parseInt(mileage, 10) : undefined,
    mileageRange: mileageRange !== undefined && mileageRange !== '' ? parseInt(mileageRange, 10) : undefined,
    version: version?.trim() || undefined,
    fuelType: fuelType || undefined,
    engineCapacities: engineCapacities.length > 0 ? engineCapacities : undefined,
    powers: powers.length > 0 ? powers : undefined,
    transmission: transmission || undefined,
    damaged: damaged || undefined,
    trimPercent: trimPercent !== undefined && trimPercent !== '' ? parseInt(trimPercent, 10) : 5,
    // Which Otomoto section to search. The caller may say; otherwise the catalog decides,
    // which is what stops motorcycles being looked for among passenger cars.
    category: resolvedCategory,
    capacityInUrl: req.body.capacityInUrl === true || undefined,
    engineCapacityTolerance: Number(req.body.engineCapacityTolerance) > 0 ? Math.min(100, Number(req.body.engineCapacityTolerance)) : undefined,
    // undefined when the catalog cannot place it, which leaves the old slugify behaviour.
    modelSlug: resolveModelSlug(brand, model, resolvedCategory, catalog) ?? undefined,
  };

  // Check cache
  const cacheKey = getCacheKey(searchParams);
  const cached = cache.get(cacheKey);
  if (cached) {
    console.log('[API] Returning cached result');
    res.json(cached);
    return;
  }

  try {
    console.log('[API] Starting scrape for:', searchParams);
    const { listings: rawListings, searchUrl, method } = await scrapeOtomotoFast({ ...searchParams, sort: 'created_at:desc' });
    console.log(`[API] Scrape method used: ${method}`);

    // Post-filter results by optional criteria
    let listings = rawListings;

    // Model filter. Otomoto ignores the model in the URL path, and its model enum is
    // body-specific (a4-avant / a4-limousine / a4-allroad, no umbrella "a4"), so a
    // server-side model filter isn't reliable. Match the model token in the listing
    // title instead: keeps all A4 bodies, excludes A6 / S4 / RS4 / Q5 / etc.
    if (searchParams.model) {
      // Built from the catalog's slug when we have one: no Otomoto title says "YZF-R7",
      // they say "Yamaha R7" or "Yamaha YZF R7", and matching the raw Informex name threw
      // away every bike the scraper had just found.
      const modelRe = buildModelTitlePattern(searchParams.model, searchParams.modelSlug);
      listings = listings.filter((l) => modelRe.test(l.title));
    }

    if (searchParams.version) {
      // Normalize: remove spaces, hyphens, dots → "s line" / "s-line" / "sline" all become "sline"
      const normalize = (s: string) => s.toLowerCase().replace(/[\s\-\.]/g, '');
      const versionNorm = normalize(searchParams.version);
      listings = listings.filter((l) =>
        normalize(l.title).includes(versionNorm)
      );
    }

    if (searchParams.fuelType) {
      const fuelLower = searchParams.fuelType.toLowerCase();
      const fuelValues = [...new Set(listings.map((l) => l.fuelType))];
      console.log(`[API] Filtering by fuel: "${searchParams.fuelType}" | Listings fuel types:`, fuelValues);
      listings = listings.filter((l) =>
        l.fuelType && l.fuelType.toLowerCase().includes(fuelLower)
      );
      console.log(`[API] After fuel filter: ${listings.length} listings remain`);
    }

    if (searchParams.transmission) {
      const transValues = [...new Set(listings.map((l) => l.transmission))];
      console.log(`[API] Filtering by transmission: "${searchParams.transmission}" | Listings transmissions:`, transValues);
      // Map form values to Polish otomoto values
      const transMap: Record<string, string[]> = {
        'manual': ['manualna', 'manual'],
        'automatic': ['automatyczna', 'automatic', 'automat'],
      };
      const transLower = searchParams.transmission.toLowerCase();
      const matchTerms = transMap[transLower] || [transLower];
      listings = listings.filter((l) => {
        if (!l.transmission) return false;
        const lt = l.transmission.toLowerCase();
        return matchTerms.some((term) => lt.includes(term));
      });
      console.log(`[API] After transmission filter: ${listings.length} listings remain`);
    }

    if (searchParams.engineCapacities && searchParams.engineCapacities.length > 0) {
      listings = listings.filter(l => l.engineCapacity !== null && searchParams.engineCapacities!.some(c => Math.abs(l.engineCapacity! - c) <= (searchParams.engineCapacityTolerance ?? 5)));
    }

    if (searchParams.powers && searchParams.powers.length > 0) {
      listings = listings.filter(l => l.power !== null && searchParams.powers!.some(p => Math.abs(l.power! - p) <= 2));
    }

    const stats = calculatePriceStats(listings, searchParams.trimPercent ?? 5);

    const response: EstimateResponse = {
      success: true,
      searchParams,
      searchUrl,
      stats,
      listings: listings.sort((a, b) => a.price - b.price),
      scrapedAt: new Date().toISOString(),
    };

    // Expiry and the size cap are the cache's own business now.
    //
    // An empty answer is not kept. Otomoto serves a 200 with no listings when the proxy IP
    // is being challenged, and storing that for a day turns a blip into "brak ofert" until
    // tomorrow: a Ford Kuga valued fine in the browser and came back empty from the panel,
    // because a failed search earlier that hour had been cached as a result.
    if ((stats?.count ?? 0) > 0) {
      cache.set(cacheKey, response);
    } else {
      console.log('[API] Empty result — not cached (a blocked page looks the same as no offers)');
    }

    res.json(response);
  } catch (error: any) {
    console.error('[API] Scraping failed:', error);
    res.status(500).json({
      success: false,
      searchParams,
      searchUrl: '',
      stats: null,
      listings: [],
      scrapedAt: new Date().toISOString(),
      error: `Błąd scrapowania: ${error.message}`,
    } as EstimateResponse);
  }
});

export default router;
