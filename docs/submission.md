# Devpost entry

**Name:** Grounds

**Tagline:** Approved. For what? Grounds checks in Jira whether a supplier's documents cover exactly what you are about to approve.

**Category:** Apps for Business Teams

---

## Inspiration

A supplier sends an audit report, a certificate, a penetration test and a data agreement. The checklist is complete, so the supplier is approved.

Nobody notices that the penetration test left out the product being bought. Or that the audit report belongs to a sister company. Or that the approval was for Germany, and the team now uses it in France.

This is a real question, even at Atlassian. On 17 December, Atlassian's procurement team described an agent that makes it "very simple to understand if a previously approved risk profile can be applied to a new request" ([article](https://www.atlassian.com/blog/jira-service-management/how-atlassian-procurement-uses-jira-service-management-and-rovo)). Grounds answers that question with evidence that anyone can check.

## What it does

A checklist asks "do we have a penetration test?". Grounds asks "did it test the service we are buying?".

1. **State the request.** Supplier legal entity, service, countries, data, approval date and contract dates, on a Jira work item.
2. **Add the supplier's PDFs.** Grounds reads them and suggests facts. Each fact shows the exact sentence and page it comes from.
3. **Confirm.** A person confirms or rejects each fact. Until then, it counts for nothing.
4. **Read the coverage map.** Rows are what must be proven. Columns are what this request needs. Every cell says covered, gap, expired, conflict or unverified, and shows the reason and the passage behind it.
5. **Ask for the right thing.** Grounds writes the message to the supplier from the open gaps only.
6. **Decide.** Approval is not available while there are gaps. An exception needs a written reason. The decision is added to the work item.
7. **Stay honest later.** Change the request, for example by adding a country, and Grounds says: "Approved, but not for this."

## Who it is for

Procurement, security, legal and finance teams that approve suppliers in Jira. One missed exclusion in one PDF can mean that a company relies on evidence that was never about its purchase.

## How we built it

Grounds is a Forge app with one Jira global page.

- **Forge Custom UI** (`jira:globalPage`, React) for the interface, styled with Atlassian design tokens for light and dark themes.
- **Forge functions** with `@forge/resolver` on Node.js 24. Facts are found and every verdict is calculated on the server, never taken from the browser.
- **Forge storage** (`@forge/kvs`) for cases, page text and confirmed facts.
- **Jira REST API as the signed-in user**, so a case is visible only to people who can see its work item. PDFs are attached to the work item, and letters and decisions are added as comments.
- **No external domains** are declared in the manifest.

**Fixed rules decide, not an AI model.** The same documents always give the same answer, and every answer points to a sentence. The rules cover six dimensions: legal entity, service, countries, data and its sensitivity, dates, and exclusions. An explicit exclusion beats a general inclusion. "Personal data" does not cover bank details. Several documents can cover a request together.

## Challenges

- **Names.** An exclusion for "the payroll module" has to stop an approval of "Larkfield Payroll". Our own tests caught an early version that missed it. Partial names are now never treated as coverage.
- **PDFs are not text files.** Tables, lists and headings lose their structure. Grounds rebuilds them from position and font, then checks that every quotation exists word for word on its page.
- **Knowing when to stop.** 03/04/2026 can be March or April. Grounds does not guess. It asks.

## Accomplishments

- It works on PDFs it has never seen, not only on the sample.
- Scans without readable text are flagged for manual review and never count as evidence.
- Automated tests cover the rules, the PDF reading, permissions and decisions.

## What we learned

Most approval mistakes are not missing documents. They are documents about something slightly different.

## What's next

- A reminder in Jira before evidence runs out.
- Policies that each company can edit.
- A Rovo agent that answers "can we use this supplier for X?" from the same rules.

## Built with

Forge, Custom UI, Forge KVS, Jira Cloud REST API, React, Vite, unpdf (PDF.js), Node.js

---

## Testing instructions for judges

See `docs/INSTALL.md`. Paste it in full, with the installation link and the App ID.
