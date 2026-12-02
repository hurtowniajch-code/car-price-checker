export interface SearchParams {
  brand: string;
  model: string;
  /** Otomoto section to search. Defaults to passenger cars when absent. */
  category?: 'osobowe' | 'motocykle-i-quady' | 'dostawcze';
  /** Put the engine capacity into the Otomoto URL instead of only post-filtering 64 adverts. */
  capacityInUrl?: boolean;
  /** ±cc a listing may differ from the asked capacity. Default 5. */
  engineCapacityTolerance?: number;
  /** The model slug Otomoto actually lists, when the catalog could name it. */
  modelSlug?: string;
  generation?: string;
  generationYearFrom?: number;
  generationYearTo?: number;
  year?: number;
  yearRange?: number;
  mileage?: number;
  mileageRange?: number;
  version?: string;
  fuelType?: string;
  engineCapacity?: number;
  engineCapacities?: number[];
  power?: number;
  powers?: number[];
  transmission?: string;
  damaged?: string;
  trimPercent?: number;
  sort?: string;
}

export interface ListingData {
  title: string;
  price: number;
  currency: string;
  year: number | null;
  mileage: number | null;
  fuelType: string | null;
  engineCapacity: number | null;
  power: number | null;
  transmission: string | null;
  location: string | null;
  link: string;
}

export interface PriceStats {
  count: number;
  min: number;
  max: number;
  average: number;
  median: number;
}

export interface EstimateResponse {
  success: boolean;
  searchParams: SearchParams;
  searchUrl: string;
  stats: PriceStats | null;
  listings: ListingData[];
  scrapedAt: string;
  error?: string;
}
