import test from 'node:test';
import assert from 'node:assert/strict';
import { extractFacts } from '../src/engine/extract.js';
import { assess } from '../src/engine/coverage.js';

const scope = { supplier: 'Larkfield Systems GmbH', service: 'Larkfield Payroll', countries: ['Germany', 'United States'], dataTypes: ['Employee records', 'Bank details'], approval: '2027-01-08', start: '2027-01-15', end: '2028-01-14' };
const cert = (body) => `Certificate of registration\nThis is to certify that Larkfield Systems GmbH operates an information security management system.\n${body}\nValid from 1 December 2026\nValid until 30 November 2029`;
const pen = (body) => `Penetration test report\nPrepared for Larkfield Systems GmbH\n${body}\nTest window 1 December 2026 to 10 December 2026`;
const dpa = (body) => `Data processing agreement\nbetween the customer ("Controller") and Larkfield Systems GmbH ("Processor").\n${body}\nThis agreement is effective from 1 January 2027 and remains in force until 31 December 2028.`;

const report = (who, when = 'Test window 1 December 2026 to 10 December 2026') => `Penetration test report\n${who}\nThe test covered Larkfield Payroll in its production environment.\n${when}`;
const dated = (when) => report('Prepared for Larkfield Systems GmbH.', when);

/** The status of one cell when a person confirms every suggested fact without looking. */
function status(kind, want, text) {
  const [name, id] = { pen: ['Penetration test', 'pentest'], cert: ['Security certificate', 'security'], dpa: ['Data processing agreement', 'dpa'] }[kind];
  const found = extractFacts([{ page: 1, text }], { name, scope });
  const doc = { id: 'd1', name, type: found.type, readable: true, facts: found.facts.map((f, i) => ({ ...f, id: `f${i}`, value: f.value || f.options?.[0], status: 'confirmed' })) };
  const row = assess(scope, [doc]).requirements.find((r) => r.id === id);
  return row.cells.find((c) => (['entity', 'service', 'dates'].includes(want) ? c.dim === want : c.need === want)).status;
}

const NOT_COVERED = [
  ['pen', 'service', pen('The test covered all Larkfield products with the exception of Larkfield Payroll.')],
  ['pen', 'service', pen('The test covered Larkfield Insights. Larkfield Payroll was out of scope.')],
  ['pen', 'service', pen('In scope: Larkfield Insights, Larkfield Admin Console\nOut of scope: Larkfield Payroll')],
  ['pen', 'service', pen('The test covered every product other than Larkfield Payroll.')],
  ['pen', 'service', pen('Larkfield Payroll could not be assessed during this engagement.')],
  ['pen', 'service', pen('Testing of Larkfield Payroll has been postponed to 2027.')],
  ['pen', 'service', pen('The test covered Larkfield Payroll Lite.')],
  ['pen', 'service', pen('A test of Larkfield Payroll is planned for March 2027.')],
  ['pen', 'service', pen('The scope did not extend to Larkfield Payroll.')],
  ['pen', 'service', pen('This test neither covered Larkfield Payroll nor its interfaces.')],
  ['pen', 'service', pen('No testing was carried out on Larkfield Payroll.')],
  ['pen', 'service', pen('The test covered Larkfield Insights only. Larkfield Payroll will be tested separately.')],
  ['cert', 'United States', cert('Scope: Larkfield Payroll, operated in Germany. Operations in the United States are not included.')],
  ['cert', 'United States', cert('Scope: Larkfield Payroll in all locations except the United States.')],
  ['cert', 'United States', cert('Scope: Larkfield Payroll, operated from sites in Germany and France.')],
  ['cert', 'United States', cert('Scope: Larkfield Payroll in Germany. The certificate does not apply to sites in the United States.')],
  ['cert', 'United States', cert('Scope: Larkfield Payroll in Germany. Expansion to the United States is planned.')],
  ['dpa', 'Bank details', dpa('The processor processes employee records for Larkfield Payroll in Germany and the United States. Bank details must not be uploaded.')],
  ['dpa', 'Bank details', dpa('The processor processes employee records, but no bank details, for Larkfield Payroll in Germany and the United States.')],
  ['dpa', 'Bank details', dpa('The processor processes personal data for Larkfield Payroll in Germany and the United States.')],
  ['dpa', 'Bank details', dpa('For Larkfield Payroll in Germany and the United States, the processor handles all employee records excluding bank details.')],
  ['dpa', 'Bank details', dpa('For Larkfield Payroll in Germany and the United States, the processor handles employee records. The customer shall not submit bank details.')],
  ['pen', 'service', pen('Larkfield Payroll is not yet certified and was left aside.')],
  ['pen', 'service', pen('Larkfield Payroll has yet to be assessed.')],
  ['pen', 'service', pen('The assessment did not consider Larkfield Payroll.')],
  ['pen', 'service', pen('We did not test Larkfield Payroll.')],
  ['pen', 'service', pen('Larkfield Payroll fell outside the scope of this test.')],
  ['pen', 'service', pen('Applications in scope were Larkfield Insights and Larkfield Payroll (not tested).')],
  ['pen', 'service', pen('Larkfield Payroll will be added to the scope in 2027.')],
  ['pen', 'service', pen('The test covered all systems apart from Larkfield Payroll.')],
  ['pen', 'service', pen('We were unable to test Larkfield Payroll.')],
  ['pen', 'service', pen('Planned tests: Larkfield Payroll')],
  ['pen', 'service', pen('The test covered Larkfield Payroll Forecasting.')],
  ['cert', 'United States', cert('Scope: Larkfield Payroll in Germany, which is not available in the United States.')],
  ['cert', 'United States', cert('Scope: Larkfield Payroll in Germany. Hosting in the United States is under evaluation.')],
  ['cert', 'United States', cert('Scope: Larkfield Payroll in Germany. Sites in the United States are outside the scope.')],
  ['dpa', 'Bank details', dpa('For Larkfield Payroll in Germany and the United States, the processor handles employee records. Bank details may be added later.')],
  ['dpa', 'Bank details', dpa('For Larkfield Payroll in Germany and the United States, the processor handles employee records. Processing of bank details would be covered by a separate agreement.')],
  ['pen', 'service', pen('Larkfield Systems GmbH provides Larkfield Payroll. The test covered Larkfield Insights.')],
  ['pen', 'service', pen('The test covered Larkfield Insights. No assessment of Larkfield Payroll took place.')],
  ['cert', 'United States', cert('Scope: Larkfield Payroll, hosted in Germany. Data is never stored outside Germany. A site in the United States is planned.')],
  // A report for a parent, sister or former company is not a report for the supplier.
  ['pen', 'entity', report('Prepared for Larkfield Holding AG, the parent company of Larkfield Systems GmbH.')],
  ['pen', 'entity', report('Prepared for Larkfield Systems Inc., a subsidiary of Larkfield Systems GmbH.')],
  ['pen', 'entity', report('Prepared for: Larkfield Systems Inc. (affiliate of Larkfield Systems GmbH)')],
  ['pen', 'entity', report('Prepared for Larkfield Systems Ltd. This report does not apply to Larkfield Systems GmbH.')],
  ['pen', 'entity', report('Prepared for Larkfield Systems GmbH & Co. KG.')],
  ['pen', 'entity', report('Prepared for Larkfield Systems.')],
  ['pen', 'entity', report('Prepared for Larkfield Systems Inc. Larkfield Systems GmbH was not part of this engagement.')],
  ['pen', 'entity', report('Prepared for Larkfield Systems Inc. with the exception of Larkfield Systems GmbH.')],
  ['pen', 'entity', report('Prepared for Larkfield Systems Inc., formerly a division of Larkfield Systems GmbH.')],
  ['pen', 'entity', report('Client: Larkfield Systems Inc.\nTested by: Larkfield Systems GmbH')],
  // Planned, outdated and publication dates are not test dates.
  ['pen', 'dates', dated('Testing is planned for 1 March 2027 to 5 March 2027')],
  ['pen', 'dates', dated('Test window 1 December 2024 to 10 December 2024')],
  ['pen', 'dates', dated('Report issued on 12 December 2026.')],
  ['pen', 'dates', dated('Next test: 10 December 2026')],
];

const COVERED = [
  ['pen', 'entity', report('Prepared for Larkfield Systems GmbH, a subsidiary of Larkfield Holding AG.')],
  ['pen', 'entity', report('Prepared for Larkfield Systems GmbH and Larkfield Systems Inc.')],
  ['pen', 'entity', report('Client: Larkfield Systems GmbH')],
  ['pen', 'dates', dated('Testing was carried out from 1 to 10 December 2026.')],
  ['pen', 'service', pen('The test covered Larkfield Payroll and Larkfield Insights.')],
  ['pen', 'service', pen('Larkfield Payroll was tested, although the companion phone app could not be tested.')],
  ['pen', 'service', pen('In scope: Larkfield Payroll')],
  ['pen', 'service', pen('As planned, the test covered Larkfield Payroll Service in its production environment.')],
  ['pen', 'service', pen('Testing was limited to Larkfield Payroll. No critical findings remained open.')],
  ['pen', 'service', pen('The test covered Larkfield Payroll, which could not be reached from the internet.')],
  ['cert', 'United States', cert('Scope: Larkfield Payroll, operated from Germany and the United States.')],
  ['cert', 'United States', cert('Scope: Larkfield Payroll in Germany and the United States, but not in France.')],
  ['cert', 'United States', cert('Scope: Larkfield Payroll, hosted in Germany and the United States. Customer data is not hosted outside Germany and the United States.')],
  ['dpa', 'Bank details', dpa('The processor will process employee records and bank details for Larkfield Payroll in Germany and the United States.')],
  ['dpa', 'Bank details', dpa('For Larkfield Payroll in Germany and the United States, the processor handles employee records and bank details. It shall not process them other than on documented instructions.')],
];

test('wording that leaves something out, postpones it or only plans it never leads to coverage', () => {
  for (const [kind, want, text] of NOT_COVERED) assert.notEqual(status(kind, want, text), 'covered', text);
});

test('wording that does prove coverage is still recognised', () => {
  for (const [kind, want, text] of COVERED) assert.equal(status(kind, want, text), 'covered', text);
});
