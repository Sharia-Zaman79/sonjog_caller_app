import { describe, expect, test } from '@jest/globals';

import { BORDER_TOLERANCE_M, isInsideBangladesh } from './insideBangladesh';

type Place = [name: string, latitude: number, longitude: number];

// Approximate town or landmark coordinates, each well clear of the border unless noted.
const INSIDE: Place[] = [
  ['Dhaka', 23.8103, 90.4125],
  ['Chattogram', 22.3569, 91.7832],
  ['Sylhet', 24.8949, 91.8687],
  ['Rangpur', 25.7439, 89.2752],
  ['Khulna', 22.8456, 89.5403],
  // Water and islands, which Natural Earth's country polygon leaves out.
  ['Padma Bridge (on the river)', 23.445, 90.262],
  ['Meghna river near Chandpur', 23.22, 90.6],
  ['Bhola', 22.686, 90.648],
  ['Hatiya', 22.29, 91.1],
  ['Nijhum Dwip', 22.03, 90.98],
  ['Sandwip', 22.49, 91.45],
  ['Kuakata beach', 21.817, 90.12],
  ["Cox's Bazar", 21.43, 91.97],
  ['Katka, Sundarbans', 21.86, 89.77],
  ['Teknaf', 20.864, 92.298],
  ["Saint Martin's Island", 20.627, 92.322],
  // Border towns.
  ['Benapole', 23.043, 88.895],
  ['Akhaura', 23.87, 91.21],
  ['Tamabil', 25.18, 92.02],
];

const OUTSIDE: Place[] = [
  ['Kolkata, India', 22.5726, 88.3639],
  ['Bongaon, India (near Benapole)', 23.045, 88.82],
  ['Agartala, India', 23.8315, 91.2868],
  ['Shillong, India', 25.5788, 91.8933],
  ['Siliguri, India', 26.7271, 88.3953],
  ['Sundarbans, India side', 21.65, 88.95],
  ['Maungdaw, Myanmar (across the Naf)', 20.82, 92.367],
  ['Myanmar shore facing Saint Martin\'s', 20.7, 92.372],
  ['Sittwe, Myanmar', 20.1462, 92.8983],
  ['Kathmandu, Nepal', 27.7172, 85.324],
  ['Dubai', 25.2048, 55.2708],
  ['Kuala Lumpur', 3.139, 101.6869],
  ['London', 51.5074, -0.1278],
];

describe('isInsideBangladesh', () => {
  test.each(INSIDE)('%s is inside', (_name, lat, lng) => {
    expect(isInsideBangladesh(lat, lng)).toBe(true);
  });

  test.each(OUTSIDE)('%s is outside', (_name, lat, lng) => {
    expect(isInsideBangladesh(lat, lng)).toBe(false);
  });

  test.each(OUTSIDE)('%s stays outside at the largest allowed tolerance (1500 m)', (_name, lat, lng) => {
    expect(isInsideBangladesh(lat, lng, 1_500)).toBe(false);
  });

  test('the border tolerance lets in a point just across the line', () => {
    // Tetulia, on the border with India: about 150 m outside the line as drawn.
    const [lat, lng] = [26.483, 88.354];
    expect(isInsideBangladesh(lat, lng, 0)).toBe(false);
    expect(isInsideBangladesh(lat, lng, BORDER_TOLERANCE_M)).toBe(true);
  });

  test('a negative tolerance is treated as zero', () => {
    expect(isInsideBangladesh(26.483, 88.354, -500)).toBe(false);
    expect(isInsideBangladesh(23.8103, 90.4125, -500)).toBe(true);
  });

  test.each([
    ['NaN latitude', Number.NaN, 90.4],
    ['NaN longitude', 23.8, Number.NaN],
    ['infinite', Number.POSITIVE_INFINITY, 90.4],
    ['latitude out of range', 123.8, 90.4],
    ['longitude out of range', 23.8, 290.4],
  ])('rejects invalid input: %s', (_name, lat, lng) => {
    expect(isInsideBangladesh(lat, lng)).toBe(false);
  });

  test('swapped latitude and longitude is not mistaken for Bangladesh', () => {
    expect(isInsideBangladesh(90.4125, 23.8103)).toBe(false);
  });
});
