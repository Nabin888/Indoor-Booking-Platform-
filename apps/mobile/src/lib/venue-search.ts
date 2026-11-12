import type { Sport, Venue } from '@kheldim/domain';

export type VenueSort = 'recommended' | 'nearest' | 'price' | 'rating';
export type PriceBand = 'any' | 'under1000' | '1000to1500' | 'over1500';
export type VenueFilters = {
  sort: VenueSort;
  sportId: string;
  maxDistance: number | null;
  price: PriceBand;
  minRating: number | null;
  amenities: string[];
};

export const defaultFilters: VenueFilters = {
  sort: 'recommended',
  sportId: 'all',
  maxDistance: null,
  price: 'any',
  minRating: null,
  amenities: [],
};

/** Hourly price bands, in paisa. */
const priceBands: Record<Exclude<PriceBand, 'any'>, (price: number) => boolean> = {
  under1000: (price) => price < 100000,
  '1000to1500': (price) => price >= 100000 && price <= 150000,
  over1500: (price) => price > 150000,
};

// Combining accent marks left after NFD decomposition (U+0300–U+036F).
const ACCENTS = new RegExp('[\\u0300-\\u036f]', 'g');
/** Case- and accent-insensitive, so "cafe" matches "Café". */
export const normalize = (value: string) =>
  value.normalize('NFD').replace(ACCENTS, '').toLowerCase().trim();

export function activeFilterCount(filters: VenueFilters) {
  return (
    Number(filters.sort !== defaultFilters.sort) +
    Number(filters.sportId !== 'all') +
    Number(filters.maxDistance != null) +
    Number(filters.price !== 'any') +
    Number(filters.minRating != null) +
    filters.amenities.length
  );
}

/** Distinct amenities across venues, keeping the first spelling seen. */
export function amenityOptions(venues: Venue[]) {
  const seen = new Map<string, string>();
  for (const venue of venues)
    for (const amenity of venue.amenities)
      if (!seen.has(normalize(amenity))) seen.set(normalize(amenity), amenity);
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export function matchingSports(sports: Sport[], query: string) {
  const term = normalize(query);
  return term ? sports.filter((sport) => normalize(sport.name).includes(term)) : [];
}

export function searchVenues(
  venues: Venue[],
  sports: Sport[],
  query: string,
  filters: VenueFilters,
) {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  const sportName = new Map(sports.map((sport) => [sport.id, sport.name]));
  const wanted = filters.amenities.map(normalize);
  const results = venues.filter((venue) => {
    const sportIds = venue.courts.map((court) => court.sportId);
    const haystack = normalize(
      [
        venue.name,
        venue.location,
        venue.city,
        ...sportIds,
        ...sportIds.map((id) => sportName.get(id) ?? ''),
      ].join(' '),
    );
    const amenities = venue.amenities.map(normalize);
    return (
      terms.every((term) => haystack.includes(term)) &&
      (filters.sportId === 'all' || sportIds.includes(filters.sportId)) &&
      (filters.maxDistance == null || venue.distance < filters.maxDistance) &&
      (filters.price === 'any' || priceBands[filters.price](venue.startingPrice)) &&
      (filters.minRating == null || venue.rating >= filters.minRating) &&
      wanted.every((amenity) => amenities.includes(amenity))
    );
  });
  return results.sort((a, b) => {
    switch (filters.sort) {
      case 'nearest':
        return a.distance - b.distance;
      case 'price':
        return a.startingPrice - b.startingPrice;
      case 'rating':
        return b.rating - a.rating || b.reviewCount - a.reviewCount;
      default:
        return Number(b.featured) - Number(a.featured) || b.rating - a.rating;
    }
  });
}
