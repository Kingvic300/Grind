const test = require('node:test');
const assert = require('node:assert/strict');
const { regionOf } = require('../dist/discover/region');

const CASES = [
  // The site's own country field wins.
  ['IN', 'Bengaluru', 'asia'], ['US', 'Boston', 'us'], ['GB', 'London', 'uk'], ['DE', 'Berlin', 'eu'],
  ['CA', 'Toronto', 'ca'], ['Brazil', 'São Paulo', 'latam'], ['Georgia', null, 'asia'], ['Türkiye', null, 'eu'],
  ['Vietnam', 'Hà Đông, Hà Nội, Vietnam', 'asia'],
  // State or country?
  [null, 'Atlanta, Georgia', 'us'], [null, 'Tbilisi, Georgia', 'asia'], [null, 'Georgia', null],
  [null, 'Berlin, DE', 'eu'], [null, 'Newark, DE', 'us'], [null, 'Bengaluru, IN', 'asia'], [null, 'West Lafayette, IN', 'us'],
  [null, 'Isla Vista, CA', 'us'], [null, 'Dublin, CA', 'us'], [null, 'Vancouver, CA', 'ca'], [null, 'CA', null],
  [null, 'Austin, TX 78701', 'us'], [null, 'Washington, D.C.', 'us'],
  // Names inside other names.
  [null, 'Sydney, New South Wales', 'oceania'], [null, 'Santa Fe, New Mexico', 'us'], [null, 'Latin America', 'latam'],
  [null, 'London, Ontario', 'ca'], [null, 'Paris, Texas', 'us'],
  // As sent by the sites.
  [null, 'Montreal, Quebec', 'ca'], [null, 'Pune, maharashtra', 'asia'], [null, 'New York City, United States', 'us'],
  [null, 'Rupa Ki Nangal, Jaipur, Rajasthan, India. PIN-302031', 'asia'],
  // City only, and nothing to go on.
  [null, 'San Francisco', 'us'], [null, 'London SW1A 1AA', 'uk'], [null, 'Mexico City, Mexico', 'latam'],
  [null, 'Join us at the campus', null], [null, 'Online', null], [null, null, null],
];

for (const [country, location, expected] of CASES) {
  test(`${JSON.stringify([country, location])} is ${expected}`, () => assert.equal(regionOf(country, location), expected));
}
