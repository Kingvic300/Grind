/**
 * Grant programs run by the organisation itself, mostly chains, that have a page but no feed.
 * Amounts were read from each page in December 2026. The page is checked twice a day:
 * a program leaves the list when its page is gone or says applications are closed.
 */
import { findDay } from './dates';
import { plain } from './enrich';
import { get, type RawListing } from './sources';

type Program = {
  id: string;
  name: string;
  organizer: string;
  url: string;
  about: string;
  /** Left out when the page names no amount. */
  prize?: string;
  tags: string[];
  /** The page prints its next closing date after "Next deadline". */
  dated?: boolean;
};

const PROGRAMS: Program[] = [
  {
    id: 'monad-ai-blueprint', name: 'Monad AI Blueprint', organizer: 'Monad', url: 'https://monad.xyz/blog/introducing-monad-ai-blueprint',
    about: 'A builder program for teams making AI products on Monad, with credits and discounts rather than cash. Applications are reviewed on a rolling basis.',
    tags: ['Web3', 'Monad', 'AI'],
  },
  {
    id: 'starknet-seed', name: 'Starknet Seed Grants', organizer: 'Starknet Foundation', url: 'https://www.starknet.io/grants/seed-grants/',
    about: 'Non-dilutive funding, paid in STRK, for early-stage teams with an MVP or proof of concept on Starknet. Apply at any time.',
    prize: 'Up to $25,000 grant', tags: ['Web3', 'Starknet'],
  },
  {
    id: 'starknet-growth', name: 'Starknet Growth Grants', organizer: 'Starknet Foundation', url: 'https://www.starknet.io/grants/growth-grants/',
    about: 'Funding, paid in STRK, for later-stage teams with a production-grade product and a go-to-market plan on Starknet.',
    prize: '$25,000 to $1,000,000 grant', tags: ['Web3', 'Starknet'],
  },
  {
    id: 'sui-programs', name: 'Sui Programs and Funding', organizer: 'Sui Foundation', url: 'https://www.sui.io/programs-funding',
    about: 'The Sui Foundation\'s funding routes for builders and researchers. They include a $25,000 research award for work on the science or security of blockchains.',
    prize: '$25,000 research award', tags: ['Web3', 'Sui'],
  },
  {
    id: 'stellar-community-fund', name: 'Stellar Community Fund: Build Award', organizer: 'Stellar Development Foundation', url: 'https://communityfund.stellar.org/',
    about: 'Funding, paid in XLM, to take a validated project from concept to launch on Stellar.',
    prize: 'Up to $150,000 grant', tags: ['Web3', 'Stellar', 'Soroban'],
  },
  {
    id: 'stellar-grants', name: 'Stellar Academic and Marketing Grants', organizer: 'Stellar Development Foundation', url: 'https://stellar.org/grants-and-funding',
    about: 'Academic grants of up to $150,000 for students and researchers, and marketing grants of up to $500,000 for projects on Stellar. The page lists every Stellar funding program.',
    prize: 'Up to $500,000 grant', tags: ['Web3', 'Stellar'],
  },
  {
    id: 'ethereum-esp', name: 'Ethereum Ecosystem Support Program', organizer: 'Ethereum Foundation', url: 'https://esp.ethereum.foundation/applicants',
    about: 'Support for builders creating public goods for Ethereum. Most applications are reviewed within 3 to 6 weeks.',
    tags: ['Web3', 'Ethereum'],
  },
  {
    id: 'arbitrum-grants', name: 'Arbitrum Grants', organizer: 'Arbitrum Foundation', url: 'https://arbitrum.foundation/grants',
    about: 'The list of grant programs for Arbitrum builders, marked active or inactive. It covers security, data, gas fees and infrastructure credits.',
    tags: ['Web3', 'Arbitrum'],
  },
  {
    id: 'avalanche-grants', name: 'Avalanche Grants', organizer: 'Avalanche', url: 'https://build.avax.network/grants',
    about: 'Grants and other funding for builders on Avalanche, including research grants of up to $50,000.',
    prize: 'Up to $50,000 research grant', tags: ['Web3', 'Avalanche'],
  },
  {
    id: 'tezos-grants', name: 'Tezos Foundation Grants', organizer: 'Tezos Foundation', url: 'https://tezos.foundation/grants/',
    about: 'Grants for projects that match the Tezos Foundation\'s published priorities.',
    tags: ['Web3', 'Tezos'],
  },
  {
    id: 'zcash-grants', name: 'Zcash Community Grants', organizer: 'Zcash Community Grants', url: 'https://zcashcommunitygrants.org/',
    about: 'Funding for independent teams doing major ongoing work, such as development, for the Zcash ecosystem.',
    tags: ['Web3', 'Zcash', 'Privacy'],
  },
  {
    id: 'hrf-bitcoin', name: 'Bitcoin Development Fund', organizer: 'Human Rights Foundation', url: 'https://hrf.org/program/financial-freedom/bitcoin-development-fund/',
    about: 'Funds developers improving the privacy, security and decentralization of Bitcoin and related freedom technology. Applications are accepted all year.',
    tags: ['Web3', 'Bitcoin', 'Privacy'],
  },
  {
    id: 'nlnet', name: 'NLnet Open Source Grants', organizer: 'NLnet Foundation', url: 'https://nlnet.nl/propose/',
    about: 'Grants for free and open source projects that improve the internet. A first grant is between €5,000 and €50,000.',
    prize: '€5,000 to €50,000 grant', tags: ['Open source'], dated: true,
  },
  {
    id: 'sovereign-tech-fund', name: 'Sovereign Tech Fund', organizer: 'Sovereign Tech Agency', url: 'https://www.sovereign.tech/programs/fund',
    about: 'Funds work on open source software that others depend on. The proposed work must cost more than €50,000.',
    prize: 'From €50,000', tags: ['Open source', 'Infrastructure'],
  },
  {
    id: 'aws-activate', name: 'AWS Activate Credits', organizer: 'Amazon Web Services', url: 'https://aws.amazon.com/startups/credits',
    about: 'Cloud credits, not cash, for startups. Self-funded founders can get up to $5,000; startups with an Activate provider up to $200,000.',
    prize: 'Up to $200,000 in credits', tags: ['Startups', 'AWS'],
  },
];

const CLOSED = /applications are (?:currently |now )?(?:closed|paused)|(?:not|no longer) (?:currently )?accepting (?:new )?applications/i;
const CHECK_MS = 12 * 60 * 60 * 1000;
let checked: { at: number; items: RawListing[] } | null = null;

export function programListing(p: Program, endDate: string | null = null): RawListing {
  return {
    id: `programs:${p.id}`,
    source: 'programs',
    kind: 'grant',
    name: p.name,
    organizer: p.organizer,
    url: p.url,
    format: 'ONLINE',
    location: null,
    startDate: null,
    endDate,
    registrationDeadline: null,
    submissionDeadline: null,
    prize: p.prize ?? null,
    tags: [...p.tags, 'Grant'],
    imageUrl: null,
    inlineDescription: p.about,
  };
}

/** What a program's page says: null when it closed, otherwise its listing. */
export function readProgram(p: Program, html: string): RawListing | null {
  const text = plain(html);
  if (CLOSED.test(text)) return null;
  // "January 3 rd 2027" once the tags are gone.
  const next = p.dated ? text.match(/next deadline:?\s+(.{5,40})/i)?.[1].replace(/(\d) (st|nd|rd|th)\b/, '$1$2') : null;
  return programListing(p, next ? findDay(next) : null);
}

export async function fetchPrograms(): Promise<RawListing[]> {
  if (checked && Date.now() - checked.at < CHECK_MS) return checked.items;
  const items = await Promise.all(
    PROGRAMS.map(async (p) => {
      try {
        return readProgram(p, await (await get(p.url, { headers: { Accept: 'text/html' } })).text());
      } catch (error) {
        // Gone for good. A block or a timeout says nothing about the program, so those keep it.
        return /^HTTP (404|410)$/.test((error as Error).message) ? null : programListing(p);
      }
    }),
  );
  checked = { at: Date.now(), items: items.filter((h): h is RawListing => h !== null) };
  return checked.items;
}
