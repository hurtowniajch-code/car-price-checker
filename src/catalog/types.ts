/** Otomoto sections we build a catalog for. */
/** Sections we crawl a brand/model catalog for. */
export const CATALOG_CATEGORY_IDS = ['osobowe', 'motocykle-i-quady'] as const;

/**
 * Sections a search may ask for. 'dostawcze' (vans) on top of the catalog ones: a Ducato
 * searched among passenger cars finds the few camper conversions listed there - one advert
 * where Otomoto has hundreds. It has no catalog because Otomoto's vans section has no model
 * filter at all (checked 2 Dec 2026: makes only); the model is matched on the title.
 */
export const CATEGORY_IDS = [...CATALOG_CATEGORY_IDS, 'dostawcze'] as const;

export type CatalogCategoryId = (typeof CATALOG_CATEGORY_IDS)[number];
export type CategoryId = (typeof CATEGORY_IDS)[number];

export function isCategoryId(value: string): value is CategoryId {
  return (CATEGORY_IDS as readonly string[]).includes(value);
}

export function isCatalogCategoryId(value: string): value is CatalogCategoryId {
  return (CATALOG_CATEGORY_IDS as readonly string[]).includes(value);
}

export interface Generation {
  /** Otomoto filter_enum_generation value, e.g. "gen-v-2009-2017" */
  slug: string;
  name: string;
}

export interface CatalogModel {
  /** Otomoto model slug, e.g. "polo" */
  slug: string;
  name: string;
  /** listings Otomoto reports for this model */
  count: number;
  generations: Generation[];
}

export interface CatalogBrand {
  /** Otomoto make slug, e.g. "volkswagen" */
  slug: string;
  name: string;
  count: number;
  /** ISO timestamp of the page this brand came from */
  crawledAt: string;
  models: CatalogModel[];
}

export interface CatalogCategory {
  crawledAt: string;
  brands: CatalogBrand[];
}

export interface Catalog {
  version: 1;
  categories: Record<CatalogCategoryId, CatalogCategory>;
}

export function emptyCatalog(): Catalog {
  return {
    version: 1,
    categories: {
      osobowe: { crawledAt: '', brands: [] },
      'motocykle-i-quady': { crawledAt: '', brands: [] },
    },
  };
}
