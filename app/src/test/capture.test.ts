/**
 * The pure parts of capturing a promise from an email or a call note: which customer a name refers
 * to, what counts as the same promise twice, how the words an agent passes map to what we store,
 * and what the agent should ask for when something is missing.
 */
import {
  customerIdFromName,
  findAlreadyRecorded,
  looksLikeWorkItemKey,
  matchCustomerByName,
  missingFields,
  normaliseName,
  promiseFingerprint,
  promisesOnMissingWorkItems,
  readAmount,
  readStrength,
  readValueType,
} from '../core/capture';
import { validatePromise } from '../core/validate';
import type { Customer } from '../core/types';

const CUSTOMERS: Customer[] = [
  { id: 'c-brightline-freight', name: 'Brightline Freight' },
  { id: 'c-orbis-health', name: 'Orbis Health' },
  { id: 'c-kestrel-labs', name: 'Kestrel Labs' },
  { id: 'c-maple-grid-energy', name: 'Maple Grid Energy' },
];

describe('normaliseName', () => {
  it('ignores case, surrounding spaces and doubled spaces', () => {
    expect(normaliseName('  Brightline   Freight ')).toBe('brightline freight');
    expect(normaliseName('BRIGHTLINE FREIGHT')).toBe('brightline freight');
    expect(normaliseName('')).toBe('');
  });
});

describe('matchCustomerByName', () => {
  it('matches the stored name whatever the case and spacing', () => {
    expect(matchCustomerByName(CUSTOMERS, ' brightline  FREIGHT ')).toEqual({
      kind: 'exact',
      customer: CUSTOMERS[0],
    });
  });

  it('matches the short name an email uses, so the money is not split across two customers', () => {
    expect(matchCustomerByName(CUSTOMERS, 'Brightline')).toEqual({ kind: 'partial', customer: CUSTOMERS[0] });
    expect(matchCustomerByName(CUSTOMERS, 'Orbis')).toEqual({ kind: 'partial', customer: CUSTOMERS[1] });
  });

  it('asks rather than choosing when a name fits more than one customer', () => {
    const withTwoMaples: Customer[] = [...CUSTOMERS, { id: 'c-maple-grid-rail', name: 'Maple Grid Rail' }];
    const match = matchCustomerByName(withTwoMaples, 'Maple Grid');
    expect(match.kind).toBe('ambiguous');
    expect(match.kind === 'ambiguous' ? match.candidates.map((c) => c.name) : []).toEqual([
      'Maple Grid Energy',
      'Maple Grid Rail',
    ]);
  });

  it('finds nothing for a customer we have never heard of, and nothing for an empty name', () => {
    expect(matchCustomerByName(CUSTOMERS, 'Northwind Shipping')).toEqual({ kind: 'none' });
    expect(matchCustomerByName(CUSTOMERS, '   ')).toEqual({ kind: 'none' });
    expect(matchCustomerByName([], 'Brightline')).toEqual({ kind: 'none' });
  });
});

describe('customerIdFromName', () => {
  it('gives the agent and the form the same id for the same name', () => {
    expect(customerIdFromName('Brightline Freight')).toBe('c-brightline-freight');
    expect(customerIdFromName('  Northwind & Co.  ')).toBe('c-northwind-co');
  });
});

describe('promiseFingerprint and findAlreadyRecorded', () => {
  const recorded = {
    id: 'p-1',
    customerId: 'c-brightline-freight',
    workItemKey: 'PROM-42',
    promisedDate: '2027-04-30',
    wording: 'Brightline will have audit log export by 30 April 2027.',
  };

  it('treats the same email pasted twice as the same promise', () => {
    expect(
      findAlreadyRecorded([recorded], {
        customerId: 'c-brightline-freight',
        workItemKey: 'PROM-42',
        promisedDate: '2027-04-30',
        wording: '  brightline will have AUDIT   log export by 30 April 2027  ',
      }),
    ).toBe(recorded);
  });

  it('treats a different date, work item, customer or sentence as a different promise', () => {
    const variants = [
      { ...recorded, promisedDate: '2027-05-30' },
      { ...recorded, workItemKey: 'PROM-41' },
      { ...recorded, customerId: 'c-orbis-health' },
      { ...recorded, wording: 'Brightline will have scheduled audit log export by 30 April 2027.' },
    ];
    for (const variant of variants) {
      expect(findAlreadyRecorded([recorded], variant)).toBeUndefined();
    }
  });

  it('keys on the whole set, not on one field', () => {
    expect(promiseFingerprint(recorded)).toBe(
      'c-brightline-freight|PROM-42|2027-04-30|brightline will have audit log export by 30 april 2027',
    );
  });

  it('finds nothing in an empty store', () => {
    expect(findAlreadyRecorded([], recorded)).toBeUndefined();
  });
});

describe('reading the words an agent passes', () => {
  it('maps value type and strength from the words the prompt tells it to use', () => {
    expect(readValueType('expansion')).toBe('EXPANSION');
    expect(readValueType(' New Deal ')).toBe('NEW_DEAL');
    expect(readValueType('RENEWAL')).toBe('RENEWAL');
    expect(readStrength('commitment')).toBe('COMMITMENT');
    expect(readStrength('Roadmap')).toBe('ROADMAP');
    expect(readStrength('intent')).toBe('INTENT');
  });

  it('leaves anything it does not recognise unset, so the validator asks for it', () => {
    expect(readValueType('maybe')).toBeUndefined();
    expect(readValueType('')).toBeUndefined();
    expect(readValueType(undefined)).toBeUndefined();
    expect(readStrength('firm-ish')).toBeUndefined();
  });

  it('reads an amount written the way a person writes it', () => {
    expect(readAmount('$60k')).toBe(60_000);
    expect(readAmount('60,000')).toBe(60_000);
    expect(readAmount('1.2M')).toBe(1_200_000);
    expect(readAmount(240000)).toBe(240_000);
    expect(readAmount('0')).toBe(0);
  });

  it('tells "no amount" apart from "zero"', () => {
    expect(readAmount('')).toBeUndefined();
    expect(readAmount(undefined)).toBeUndefined();
    expect(readAmount(null)).toBeUndefined();
    expect(readAmount('we did not discuss money')).toBeUndefined();
  });
});

describe('missingFields', () => {
  it('names what is missing, in the order the form asks for it', () => {
    const check = validatePromise({ workItemKey: 'PROM-42', wording: 'Audit log export.' }, '2026-12-22');
    expect(check.ok).toBe(false);
    expect(missingFields(check.errors).map((f) => f.title)).toEqual([
      'customer',
      'promised date',
      'value type',
      'strength',
    ]);
    expect(missingFields(check.errors)[0]?.message).toBe('Pick the customer.');
  });

  it('is empty when nothing is missing', () => {
    expect(missingFields({})).toEqual([]);
  });

  it('still reports a field it has no friendly title for', () => {
    expect(missingFields({ somethingNew: 'Fix this.' })).toEqual([
      { field: 'somethingNew', title: 'somethingNew', message: 'Fix this.' },
    ]);
  });
});

describe('promisesOnMissingWorkItems', () => {
  const promises = [
    { id: 'p-1', workItemKey: 'PROM-62' },
    { id: 'p-2', workItemKey: 'PROM-81' },
    { id: 'p-3', workItemKey: 'PROM-62' },
  ];

  it('picks out the promises whose work item Jira would not return', () => {
    expect(promisesOnMissingWorkItems(promises, ['PROM-62']).map((p) => p.id)).toEqual(['p-1', 'p-3']);
  });

  it('returns nothing when every work item was read', () => {
    expect(promisesOnMissingWorkItems(promises, [])).toEqual([]);
    expect(promisesOnMissingWorkItems([], ['PROM-62'])).toEqual([]);
  });

  it('does not match a key that merely looks similar', () => {
    expect(promisesOnMissingWorkItems(promises, ['PROM-6'])).toEqual([]);
  });
});

describe('looksLikeWorkItemKey', () => {
  it('recognises a key', () => {
    expect(looksLikeWorkItemKey('PROM-162')).toBe(true);
    expect(looksLikeWorkItemKey(' prom-162 ')).toBe(true);
    expect(looksLikeWorkItemKey('AB1_C-7')).toBe(true);
  });

  it('treats a title as a title, so it gets searched for instead', () => {
    expect(looksLikeWorkItemKey('Single sign-on (SSO)')).toBe(false);
    expect(looksLikeWorkItemKey('Audit log export')).toBe(false);
    expect(looksLikeWorkItemKey('PROM-162 Single sign-on')).toBe(false);
    expect(looksLikeWorkItemKey('')).toBe(false);
    expect(looksLikeWorkItemKey('SSO')).toBe(false);
  });
});
