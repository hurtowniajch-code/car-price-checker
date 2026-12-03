import { describe, it, expect } from 'vitest';
import { buildOtomotoUrl } from './url-builder';

const base = { brand: 'Volkswagen', model: 'Touran', engineCapacities: [999] };
const params = (url: string) => new URL(url).searchParams;

describe('buildOtomotoUrl engine capacity', () => {
  it('leaves capacity out of the URL unless asked (the public ileoto search)', () => {
    const q = params(buildOtomotoUrl(base as any));
    expect(q.get('search[filter_float_engine_capacity:from]')).toBeNull();
  });

  it('puts capacity in the URL with ±5 cc when asked', () => {
    const q = params(buildOtomotoUrl({ ...base, capacityInUrl: true } as any));
    expect(q.get('search[filter_float_engine_capacity:from]')).toBe('994');
    expect(q.get('search[filter_float_engine_capacity:to]')).toBe('1004');
  });

  it('uses the tolerance it is given', () => {
    const q = params(buildOtomotoUrl({ ...base, engineCapacities: [2000], capacityInUrl: true, engineCapacityTolerance: 50 } as any));
    expect(q.get('search[filter_float_engine_capacity:from]')).toBe('1950');
    expect(q.get('search[filter_float_engine_capacity:to]')).toBe('2050');
  });

  it('searches vans in their own section', () => {
    expect(buildOtomotoUrl({ brand: 'Fiat', model: 'Ducato', category: 'dostawcze' } as any))
      .toMatch(/^https:\/\/www\.otomoto\.pl\/dostawcze\/fiat\/q-ducato\?/);
  });
});

describe('buildOtomotoUrl model filter', () => {
  it('also names the catalog model as a filter, which Otomoto honours when it ignores the path', () => {
    const url = buildOtomotoUrl({ brand: 'Mercedes-Benz', model: 'Klasa E', modelSlug: 'klasa-e' } as any);
    expect(params(url).get('search[filter_enum_model]')).toBe('klasa-e');
    expect(url).toMatch(/\/osobowe\/mercedes-benz\/klasa-e\?/);
  });

  it('adds no model filter when the catalog cannot place the model', () => {
    expect(params(buildOtomotoUrl({ brand: 'Mercedes-Benz', model: 'Klasa E' } as any)).get('search[filter_enum_model]')).toBeNull();
  });

  it('adds no model filter for vans, which are searched by text', () => {
    expect(params(buildOtomotoUrl({ brand: 'Fiat', model: 'Ducato', modelSlug: 'ducato', category: 'dostawcze' } as any)).get('search[filter_enum_model]')).toBeNull();
  });
});

import { withFreshSession } from './otomoto-fetch-scraper';
describe('withFreshSession', () => {
  it('swaps the sticky session id and keeps the rest', () => {
    const out = withFreshSession('secret_country-pl_session-abc123_lifetime-30m');
    expect(out).toMatch(/^secret_country-pl_session-[a-z0-9]+_lifetime-30m$/);
    expect(out).not.toContain('abc123');
  });
  it('leaves a password without a session alone', () => {
    expect(withFreshSession('plainpass')).toBe('plainpass');
  });
});

import { extractNextData } from './otomoto-fetch-scraper';
const page = (search: object) =>
  `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { urqlState: { k: { data: JSON.stringify({ advertSearch: search }) } } } } })}</script>`;
describe('extractNextData', () => {
  it('reads an empty search as an empty result, not as a blocked page', () => {
    expect(extractNextData(page({ totalCount: 0, edges: [] }))).toEqual({ listings: [], totalCount: 0 });
  });
  it('still reports a page with no search data as unreadable', () => {
    expect(extractNextData('<html>challenge</html>')).toBeNull();
  });
});
