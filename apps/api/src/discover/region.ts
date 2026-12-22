/** Where an event takes place, coarse enough to filter by. */
export type Region = 'us' | 'ca' | 'latam' | 'uk' | 'eu' | 'asia' | 'oceania' | 'africa';

/** ISO 3166 country codes by region. Turkey, Russia and Cyprus count as Europe. */
const COUNTRY_CODES: Record<Region, string> = {
  us: 'US',
  ca: 'CA',
  latam: 'MX GT BZ SV HN NI CR PA CO VE EC PE BO PY UY AR CL BR GY SR GF CU DO HT JM PR TT BB BS LC VC GD AG DM KN',
  uk: 'GB GG IM JE',
  eu: 'AD AL AT BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GI GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM TR UA VA XK',
  asia: 'AE AF AM AZ BD BH BN BT CN GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TW UZ VN YE',
  oceania: 'AU NZ FJ PG WS TO VU SB FM PW KI MH NR TV NC PF GU',
  africa: 'DZ AO BJ BW BF BI CM CV CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW',
};

/** Other spellings of countries, and names of whole regions. */
const COUNTRY_ALIASES: Record<Region, string> = {
  us: 'usa, us, united states of america, america',
  ca: '',
  latam: 'latin america, south america, central america, caribbean',
  uk: 'uk, great britain, britain, england, scotland, wales, northern ireland',
  eu: 'europe, european union, eu, czech republic, turkey, turkiye, holland, the netherlands, macedonia, russian federation, bosnia',
  asia: 'asia, middle east, uae, korea, republic of korea, hong kong, macau, macao, burma, myanmar, viet nam, palestine',
  oceania: 'oceania',
  africa: 'africa, ivory coast, cote d ivoire, congo, dr congo, democratic republic of the congo, swaziland, the gambia',
};

/** States and provinces. Sites often send "Toronto, Ontario" with no country. */
const STATES: Partial<Record<Region, string>> = {
  us: 'alabama, alaska, arizona, arkansas, california, colorado, connecticut, delaware, florida, hawaii, idaho, illinois, indiana, iowa, kansas, kentucky, louisiana, maine, maryland, massachusetts, michigan, minnesota, mississippi, missouri, montana, nebraska, nevada, new hampshire, new jersey, new mexico, new york, north carolina, north dakota, ohio, oklahoma, oregon, pennsylvania, rhode island, south carolina, south dakota, tennessee, texas, utah, vermont, virginia, washington, west virginia, wisconsin, wyoming, district of columbia',
  ca: 'alberta, british columbia, manitoba, new brunswick, newfoundland and labrador, nova scotia, ontario, prince edward island, quebec, saskatchewan, yukon, nunavut, northwest territories',
  asia: 'andhra pradesh, arunachal pradesh, assam, bihar, chhattisgarh, goa, gujarat, haryana, himachal pradesh, jharkhand, karnataka, kerala, keralam, madhya pradesh, maharashtra, manipur, meghalaya, mizoram, nagaland, odisha, punjab, rajasthan, sikkim, tamil nadu, telangana, tripura, uttar pradesh, uttarakhand, west bengal, jammu and kashmir, puducherry, chandigarh',
  oceania: 'new south wales, nsw, queensland, tasmania, south australia, western australia, australian capital territory',
};

/** Big event cities, for sites that send only a city. Names shared by several well-known places are left out. */
const CITIES: Record<Region, string> = {
  us: 'san francisco, sf, san francisco bay area, bay area, silicon valley, palo alto, new york city, nyc, brooklyn, los angeles, seattle, austin, boston, chicago, denver, miami, atlanta, houston, dallas, philadelphia, las vegas, san diego, pittsburgh, detroit, washington dc',
  ca: 'toronto, vancouver, montreal, ottawa, calgary, edmonton, winnipeg',
  latam: 'mexico city, sao paulo, rio de janeiro, buenos aires, bogota, medellin, lima, montevideo',
  uk: 'london, manchester, edinburgh, glasgow, cardiff, belfast',
  eu: 'berlin, munich, hamburg, paris, cannes, madrid, barcelona, lisbon, porto, rome, milan, amsterdam, brussels, vienna, zurich, geneva, prague, warsaw, krakow, budapest, bucharest, sofia, athens, dublin, copenhagen, stockholm, oslo, helsinki, tallinn, riga, vilnius, istanbul, kyiv, belgrade',
  asia: 'bengaluru, bangalore, mumbai, delhi, new delhi, hyderabad, chennai, pune, kolkata, ahmedabad, jaipur, gurgaon, gurugram, noida, singapore, tokyo, osaka, seoul, beijing, shanghai, shenzhen, taipei, bangkok, chiang mai, jakarta, bali, kuala lumpur, manila, hanoi, ho chi minh city, karachi, lahore, islamabad, dhaka, kathmandu, colombo, dubai, abu dhabi, riyadh, doha, tel aviv, tbilisi, batumi, yerevan, almaty',
  oceania: 'sydney, melbourne, brisbane, perth, adelaide, canberra, auckland, wellington',
  africa: 'lagos, abuja, ibadan, nairobi, accra, cairo, cape town, johannesburg, pretoria, kigali, kampala, addis ababa, dar es salaam, casablanca, tunis, algiers, dakar',
};

const US_STATE_CODES = new Set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(' '));
const CA_PROVINCE_CODES = new Set('AB BC MB NB NL NS NT NU ON PE QC SK YT'.split(' '));

/** Cities in "America/..." time zones. Any other city there stays unknown. */
const AMERICA_ZONES: Partial<Record<Region, RegExp>> = {
  us: /^(New_York|Detroit|Chicago|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Kentucky\/.+|Indiana\/.+|Indianapolis)$/,
  ca: /^(Toronto|Montreal|Vancouver|Edmonton|Winnipeg|Halifax|Regina|St_Johns|Moncton)$/,
  latam: /^(Sao_Paulo|Bahia|Fortaleza|Recife|Manaus|Mexico_City|Monterrey|Tijuana|Cancun|Bogota|Lima|Santiago|Caracas|Guayaquil|La_Paz|Asuncion|Montevideo|Buenos_Aires|Argentina\/.+|Costa_Rica|Panama|Guatemala|El_Salvador|Tegucigalpa|Managua|Havana|Santo_Domingo|Puerto_Rico|Jamaica)$/,
};

function regionOfZone(zone: string): Region | null {
  const [area, ...rest] = zone.split('/');
  const city = rest.join('/');
  if (area === 'Europe') return city === 'London' ? 'uk' : 'eu';
  if (area === 'Asia') return 'asia';
  if (area === 'Africa') return 'africa';
  if (area === 'Australia' || zone === 'Pacific/Auckland') return 'oceania';
  if (area !== 'America') return null;
  return (Object.entries(AMERICA_ZONES) as [Region, RegExp][]).find(([, re]) => re.test(city))?.[0] ?? null;
}

/** Lower case, without accents, punctuation, or words holding digits such as postcodes. */
const normalize = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/\./g, '').replace(/\S*\d\S*/g, ' ').replace(/[^\p{L}]+/gu, ' ').trim();

const lookup = (lists: Partial<Record<Region, string>>) =>
  new Map(
    (Object.entries(lists) as [Region, string][]).flatMap(([region, names]) =>
      names.split(',').map((n) => [normalize(n), region] as const).filter(([n]) => n)),
  );

const CODES = new Map((Object.entries(COUNTRY_CODES) as [Region, string][]).flatMap(([region, codes]) => codes.split(' ').map((c) => [c, region] as const)));
const englishName = new Intl.DisplayNames(['en'], { type: 'region' });
const COUNTRIES = new Map([...[...CODES].map(([code, region]) => [normalize(englishName.of(code) ?? code), region] as const), ...lookup(COUNTRY_ALIASES)]);
const STATE_NAMES = lookup(STATES);
const CITY_NAMES = lookup(CITIES);

/** One comma-separated part of a location. `others` are the parts next to it, which settle names with two meanings. */
function regionOfPart(part: string, others: string[]): Region | null {
  const name = normalize(part);
  if (!name) return null;
  const cities = others.map((o) => CITY_NAMES.get(normalize(o)));

  // The country or the US state. On its own there is no telling.
  if (name === 'georgia') return cities.includes('asia') ? 'asia' : others.length ? 'us' : null;

  // "CA" is California or Canada, "DE" Delaware or Germany. The country wins only when a city next to it agrees.
  const code = part.replace(/\./g, '').replace(/\S*\d\S*/g, ' ').trim();
  if (/^[A-Z]{2}$/.test(code)) {
    const country = CODES.get(code);
    if (country && cities.includes(country)) return country;
    if (others.length && US_STATE_CODES.has(code)) return 'us';
    if (others.length && CA_PROVINCE_CODES.has(code)) return 'ca';
    if (country && !US_STATE_CODES.has(code)) return country;
  }
  return COUNTRIES.get(name) ?? STATE_NAMES.get(name) ?? CITY_NAMES.get(name) ?? null;
}

/**
 * The region of an event, or null when it cannot be told. A country given by the site wins.
 * Otherwise the location is read from its end, where the country or state stands. Whole parts
 * are matched, never words inside them, so "New South Wales" is not Wales. The time zone of
 * the event is the last resort.
 */
export function regionOf(country: string | null | undefined, location: string | null | undefined, timeZone?: string | null): Region | null {
  if (country) {
    const given = CODES.get(country.trim().toUpperCase()) ?? COUNTRIES.get(normalize(country));
    if (given) return given;
  }
  const parts = (location ?? '').split(/[,;|()\n]|\.\s|\s[-–]\s/).map((p) => p.trim()).filter((p) => normalize(p));
  for (let i = parts.length - 1; i >= 0; i--) {
    const region = regionOfPart(parts[i], parts.filter((_, j) => j !== i));
    if (region) return region;
  }
  return timeZone ? regionOfZone(timeZone) : null;
}
