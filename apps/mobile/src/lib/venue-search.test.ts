import { describe, expect, it } from 'vitest';
import type { Sport, Venue } from '@kheldim/domain';
import {
  activeFilterCount,
  amenityOptions,
  defaultFilters,
  matchingSports,
  searchVenues,
} from './venue-search';

const sports: Sport[] = [
  { id: 'futsal', name: 'Futsal', icon: 'football-outline' },
  { id: 'badminton', name: 'Badminton', icon: 'tennisball-outline' },
];
const venue = (id: string, extra: Partial<Venue>): Venue => ({
  id,
  name: id,
  location: 'Thamel',
  city: 'Kathmandu',
  latitude: 0,
  longitude: 0,
  distance: 1,
  rating: 4.5,
  reviewCount: 10,
  image: '',
  amenities: [],
  courts: [{ id: `${id}-1`, name: 'Court 1', sportId: 'futsal', format: '5-a-side' }],
  equipment: [],
  startingPrice: 120000,
  featured: false,
  cancellationHours: 24,
  ...extra,
});
const venues = [
  venue('Royal Futsal Arena', { distance: 1.2, rating: 4.8, amenities: ['Parking', 'Cafe'] }),
  venue('Apex Badminton', {
    location: 'Kupondole',
    city: 'Lalitpur',
    distance: 3.1,
    startingPrice: 90000,
    featured: true,
    amenities: ['Parking', 'Café'],
    courts: [{ id: 'apex-1', name: 'Court 1', sportId: 'badminton', format: 'Wooden' }],
  }),
  venue('Court Hub', { location: 'Teku', distance: 4.8, startingPrice: 160000, rating: 4.7 }),
];
const names = (list: Venue[]) => list.map((v) => v.name);

describe('venue search', () => {
  it('matches venue name, location, city and sport, in any word order', () => {
    expect(names(searchVenues(venues, sports, 'royal', defaultFilters))).toEqual([
      'Royal Futsal Arena',
    ]);
    expect(names(searchVenues(venues, sports, 'lalitpur', defaultFilters))).toEqual([
      'Apex Badminton',
    ]);
    expect(names(searchVenues(venues, sports, 'BADMINTON', defaultFilters))).toEqual([
      'Apex Badminton',
    ]);
    expect(names(searchVenues(venues, sports, 'teku futsal', defaultFilters))).toEqual([
      'Court Hub',
    ]);
    expect(searchVenues(venues, sports, 'pokhara', defaultFilters)).toEqual([]);
  });

  it('applies sport, distance, price, rating and amenity filters together', () => {
    const run = (filters: Partial<typeof defaultFilters>) =>
      names(searchVenues(venues, sports, '', { ...defaultFilters, ...filters }));
    expect(run({ sportId: 'badminton' })).toEqual(['Apex Badminton']);
    expect(run({ maxDistance: 2 })).toEqual(['Royal Futsal Arena']);
    expect(run({ price: 'under1000' })).toEqual(['Apex Badminton']);
    expect(run({ price: 'over1500' })).toEqual(['Court Hub']);
    expect(run({ minRating: 4.7 })).toEqual(['Royal Futsal Arena', 'Court Hub']);
    expect(run({ amenities: ['cafe'] })).toEqual(['Apex Badminton', 'Royal Futsal Arena']);
  });

  it('sorts results', () => {
    const sorted = (sort: (typeof defaultFilters)['sort']) =>
      names(searchVenues(venues, sports, '', { ...defaultFilters, sort }));
    expect(sorted('recommended')[0]).toBe('Apex Badminton');
    expect(sorted('nearest')).toEqual(['Royal Futsal Arena', 'Apex Badminton', 'Court Hub']);
    expect(sorted('price')).toEqual(['Apex Badminton', 'Royal Futsal Arena', 'Court Hub']);
    expect(sorted('rating')[0]).toBe('Royal Futsal Arena');
  });

  it('counts active filters and lists distinct amenities', () => {
    expect(activeFilterCount(defaultFilters)).toBe(0);
    expect(
      activeFilterCount({ ...defaultFilters, sportId: 'futsal', amenities: ['Cafe', 'Parking'] }),
    ).toBe(3);
    expect(amenityOptions(venues)).toEqual(['Cafe', 'Parking']);
    expect(matchingSports(sports, 'bad').map((s) => s.id)).toEqual(['badminton']);
    expect(matchingSports(sports, '  ')).toEqual([]);
  });
});
