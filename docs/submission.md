# Devpost entry

**Name:** Grounds

**Tagline:** Approved. For what? Grounds checks in Jira whether a supplier's documents cover exactly what you are about to approve.

**Category:** Apps for Business Teams

---

## Inspiration

A supplier sends an audit report, a certificate, a penetration test and a data agreement. The checklist is complete, so the supplier is approved.

But approved for what, exactly? Nobody notices that the penetration test left out the product being bought. Or that the audit report belongs to a sister company. Or that the approval was for Germany, and the team now uses it in France.

Even Atlassian works on this question. On 17 December, its procurement team described an agent that makes it "very simple to understand if a previously approved risk profile can be applied to a new request" ([article](https://www.atlassian.com/blog/jira-service-management/how-atlassian-procurement-uses-jira-service-management-and-rovo)). Grounds answers that question with evidence that anyone can check.

## What it does

A checklist asks "do we have a penetration test?". Grounds asks "did it test the service we are buying?".

1. **State the request.** Supplier legal entity, service, countries, data, approval date and contract dates, on a Jira work item.
2. **Add the supplier's PDFs.** Grounds reads them and suggests facts. Each fact shows the exact words and page it comes from.
3. **Confirm.** A person confirms or rejects each fact. Until then, it counts for nothing.
4. **Read the coverage map.** Rows are what must be proven. Columns are what this request needs. Every cell says covered, gap, expired, conflict or unverified, with the reason and the passages behind it.
5. **Ask for the right thing.** Grounds writes the message to the supplier from the open gaps only.
6. **Decide.** Approval is not available while there are gaps. An exception needs a written reason. The decision is added to the work item.
7. **Stay honest later.** Change the request, for example by adding a country, and Grounds says: "Approved, but not for this."

## Why it is more than a checklist

In the sample case, the supplier sent all four documents on the list. Grounds shows why they still do not support this purchase:

- **Wrong company.** The audit report was issued to Larkfield Systems Inc. The contract is with Larkfield Systems GmbH.
- **Product left out.** The penetration test says on page 2 that the payroll service was not tested.
- **Out of date.** The certificate ends on 30 November 2026. The approval is on 8 January 2027.
- **Not named.** The agreement covers "personal data", but does not name bank details or the United States.

The supplier's reply then closes these gaps, and Grounds shows which new document closes which gap.

## Who it is for

Procurement, security, legal and finance teams that approve suppliers in Jira. One missed exclusion in one PDF can mean that a company relies on evidence that was never about its purchase.

## How I built it

Grounds is a Forge app with one Jira global page.

- **Forge Custom UI** (`jira:globalPage`, React) for the interface, styled with Atlassian design tokens for light and dark themes.
- **Forge functions** with `@forge/resolver` on Node.js 24. Facts are found and every verdict is calculated on the server, never taken from the browser.
- **Forge storage** (`@forge/kvs`) for cases, page text and confirmed facts.
- **Jira REST API as the signed-in user**, so a case is visible only to people who can see its work item. PDFs are attached to the work item. Letters and decisions are added as comments.
- **No external domains** are declared in the manifest. The Forge CLI reports the deployed version as eligible for the Runs on Atlassian program.

**Fixed rules decide, not an AI model.** The same request and the same confirmed facts always give the same answer. Nothing counts as covered without a passage that a person has confirmed. The rules cover six dimensions: legal entity, service, countries, data and its sensitivity, dates, and exclusions. An explicit exclusion beats a general inclusion. "Personal data" does not cover bank details. Several documents can cover a request together.

## Challenges

- **Names.** An exclusion for "the payroll module" has to stop an approval of "Larkfield Payroll". My own tests caught an early version that missed it. Partial names are now never treated as coverage.
- **PDFs are not text files.** Tables, lists and headings lose their structure. Grounds rebuilds them from position and font, then checks that every quotation exists word for word on its page.
- **Knowing when to stop.** 03/04/2026 can be March or April. Grounds does not guess. It leaves the date to a person.

## Accomplishments

- The complete workflow runs on a real Jira site: PDFs, facts, coverage, letter, decision and later changes.
- It is not limited to the sample. I also tested the PDF reader on public compliance documents of up to 55 pages, and every quotation was found on its page.
- Scans without readable text are flagged for manual review and never count as evidence.
- 52 automated tests cover the rules, the PDF reading, permissions and decisions. Two of them run a list of 70 tricky sentences: a report issued to a sister company, or "No testing was carried out on this product", must never count as coverage, and real proof must still count.

## What I learned

Many approval mistakes are not about missing documents. They are about documents that describe something slightly different.

## Data and privacy

- **Stored in Forge storage:** the request, the text of each PDF page, the facts with their quotations, and who confirmed or decided what. People are stored as Atlassian account IDs. Their names are looked up in Jira when a case is shown.
- **Stored in Jira:** the PDFs as attachments, and letters and decisions as comments on the work item.
- **Not sent elsewhere:** the app declares no external domains, uses no AI model, and has no advertising, analytics or tracking.
- **Logs:** if something fails, a technical error message goes to the Forge log. Grounds does not write document text to it.
- **Deleting:** "Remove case" deletes everything Grounds stores about a case. The work item and its attachments stay in Jira. "Remove sample" also deletes the sample work item.
- **Questions or problems:** write a comment on this page. Please do not include confidential information.

## Limits

- Grounds reads text-based PDFs in English. It does not read scans.
- It suggests facts and can miss some. A person can add a missed fact, but only with a quotation that is really in the PDF.
- It checks scope. It does not judge the quality of an audit, and it is not legal advice.

## What's next

- A reminder in Jira before evidence runs out.
- Policies that each company can edit.
- A Rovo agent that answers "can we use this supplier for X?" from the same rules.

## Built with

Forge, Custom UI, Forge KVS, Jira Cloud REST API, React, Vite, unpdf (PDF.js), Node.js

---

## Testing instructions for judges

See `docs/INSTALL.md`. Paste it in full, with the installation link and the App ID.
