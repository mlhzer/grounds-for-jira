/**
 * Writes the sample PDFs. Every company, person and document here is invented.
 * The app reads these files with the same code it uses for any other PDF.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const OUT = new URL('../static/app/src/samples/', import.meta.url);
mkdirSync(OUT, { recursive: true });

async function make(file, title, issuer, pages) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  const body = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  pages.forEach((blocks, i) => {
    const page = pdf.addPage([595, 842]);
    let y = 780;
    const write = (text, font, size, x = 60, width = 475, lead = 1.45) => {
      let line = '';
      for (const w of text.split(' ')) {
        if (line && font.widthOfTextAtSize(`${line} ${w}`, size) > width) { page.drawText(line, { x, y, size, font, color: rgb(0.13, 0.15, 0.2) }); y -= size * lead; line = w; } else line = line ? `${line} ${w}` : w;
      }
      page.drawText(line, { x, y, size, font, color: rgb(0.13, 0.15, 0.2) });
      y -= size * lead;
    };
    page.drawRectangle({ x: 0, y: 822, width: 595, height: 20, color: rgb(0.16, 0.24, 0.42) });
    if (i === 0) { write(title, bold, 19); y -= 2; write(issuer, body, 10); y -= 16; }
    for (const b of blocks) {
      if (b.h) { y -= 8; write(b.h, bold, 12.5); y -= 4; }
      if (b.row) { page.drawText(b.row[0], { x: 60, y, size: 10.5, font: bold }); write(b.row[1], body, 10.5, 210, 325); y -= 7; }
      if (b.p) { write(b.p, body, 10.5); y -= 10; }
    }
    page.drawText(`Sample document. All names are invented.   Page ${i + 1} of ${pages.length}`, { x: 60, y: 40, size: 8, font: body, color: rgb(0.45, 0.45, 0.5) });
  });
  writeFileSync(new URL(file, OUT), await pdf.save({ useObjectStreams: false }));
  console.log('wrote', file);
}

/* What the supplier sent first: four documents, each with a problem in the small print. */

await make('Larkfield security audit report 2026.pdf', 'Independent Security Audit Report', 'Prepared by Orrin & Vale Assurance', [
  [
    { row: ['Service organization', 'Larkfield Systems Inc.'] },
    { row: ['Audit period', '1 October 2025 to 30 September 2026'] },
    { h: '1. Opinion' },
    { p: 'We examined the description of the system of Larkfield Systems Inc. throughout the period 1 October 2025 to 30 September 2026. In our opinion, the controls were suitably designed and operated effectively.' },
    { h: '2. Scope of the examination' },
    { p: 'The examination covers Larkfield Payroll and Larkfield Insights, operated from data centers in Germany and the United States.' },
  ],
  [
    { h: '3. Limitations' },
    { p: 'The Larkfield Marketplace and services delivered by partner firms were not included in this examination.' },
    { h: '4. Use of this report' },
    { p: 'This report is intended for customers of the service organization and their auditors.' },
  ],
]);

await make('Larkfield security certificate.pdf', 'Certificate of Registration', 'Information security management system', [
  [
    { row: ['Certificate number', 'NB-20418'] },
    { row: ['Issued to', 'Larkfield Systems GmbH'] },
    { row: ['Scope', 'Larkfield Payroll'] },
    { row: ['Locations', 'Germany, United States'] },
    { row: ['Valid from', '1 December 2023'] },
    { row: ['Valid until', '30 November 2026'] },
    { p: 'This certificate confirms that the information security management system of Larkfield Systems GmbH was assessed and found to meet the requirements of the standard.' },
  ],
]);

await make('Larkfield penetration test 2026.pdf', 'Penetration Test Summary', 'Prepared by Bramblegate Security', [
  [
    { row: ['Prepared for', 'Larkfield Systems GmbH'] },
    { row: ['Test window', '5 October 2026 to 16 October 2026'] },
    { h: 'Summary' },
    { p: 'Bramblegate Security performed a penetration test of the web applications of Larkfield Systems GmbH. No critical vulnerabilities remained open at the end of the test.' },
  ],
  [
    { h: 'In scope' },
    { p: 'The test covered Larkfield Insights and the Larkfield Admin Console.' },
    { h: 'Out of scope' },
    { p: 'Larkfield Payroll was not tested because it was being moved to a new environment during the test window.' },
  ],
]);

await make('Larkfield data processing agreement.pdf', 'Data Processing Agreement', 'Between the customer and its processor', [
  [
    { p: 'This agreement is made between the customer ("Controller") and Larkfield Systems GmbH ("Processor").' },
    { row: ['Effective date', '1 January 2026'] },
    { h: '1. Subject' },
    { p: 'This agreement applies to all services provided by the Processor.' },
    { h: '2. Categories of data' },
    { p: 'The Processor processes personal data, namely contact details and employee records of the Controller.' },
  ],
  [
    { h: '3. Place of processing' },
    { p: 'Personal data is stored and processed only in the European Union.' },
    { h: '4. Term' },
    { p: 'This agreement remains in force until it is terminated by either party.' },
  ],
]);

/* What the supplier sends back once it is told exactly what is missing. */

await make('Larkfield security certificate renewed.pdf', 'Certificate of Registration', 'Information security management system', [
  [
    { row: ['Certificate number', 'NB-20418-R1'] },
    { row: ['Issued to', 'Larkfield Systems GmbH'] },
    { row: ['Scope', 'Larkfield Payroll, Larkfield Insights'] },
    { row: ['Locations', 'Germany, United States'] },
    { row: ['Valid from', '1 December 2026'] },
    { row: ['Valid until', '30 November 2027'] },
    { p: 'This certificate confirms that the information security management system of Larkfield Systems GmbH was assessed and found to meet the requirements of the standard.' },
  ],
]);

await make('Larkfield payroll penetration test.pdf', 'Penetration Test Summary', 'Prepared by Bramblegate Security', [
  [
    { row: ['Prepared for', 'Larkfield Systems GmbH'] },
    { row: ['Test window', '2 December 2026 to 9 December 2026'] },
    { h: 'In scope' },
    { p: 'The test covered Larkfield Payroll in its new production environment.' },
    { h: 'Out of scope' },
    { p: 'The Larkfield Marketplace was not tested.' },
  ],
]);

await make('Larkfield agreement amendment 1.pdf', 'Data Processing Agreement', 'Amendment 1, replacing the version of 1 January 2026', [
  [
    { p: 'This amendment is made between the customer ("Controller") and Larkfield Systems GmbH ("Processor").' },
    { row: ['Effective date', '1 January 2027'] },
    { row: ['Service', 'Larkfield Payroll'] },
    { row: ['Data categories', 'Employee records, bank details'] },
    { row: ['Processing locations', 'Germany, United States'] },
    { p: 'The Processor does not process health data under this agreement.' },
    { p: 'This agreement remains in force until it is terminated by either party.' },
  ],
]);
