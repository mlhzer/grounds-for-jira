# Grounds

**Approved. For what?** Grounds is a Forge app for Jira. It checks whether a supplier's documents cover exactly what is about to be approved: the right legal entity, service, countries, data and dates.

A checklist asks "do we have a penetration test?". Grounds asks "did it test the service we are buying?".

[<img src="docs/images/demo-video.png" alt="Watch the demo video of Grounds for Jira" width="560">](https://youtu.be/HNRM5tgd0s4)

[Watch the demo (3:14)](https://youtu.be/HNRM5tgd0s4) · [Project page on Devpost](https://devpost.com/software/grounds-x182cs) · Built for Codegeist 2026

## Four of four documents, but no coverage

![The coverage map in Jira. The penetration test is there, but the cell for Larkfield Payroll says Gap, and the passage below explains why.](docs/images/coverage-map.png)

All documents are in the folder, so a checklist would pass them. Grounds shows that the penetration test left out the payroll service, with the exact sentence and page number. Every company in the sample is invented.

## How it works

1. A request states the supplier's legal entity, the service, countries, data categories, and the approval and contract dates. It is linked to a Jira work item.
2. Supplier PDFs are read in the browser and attached to that work item. Grounds suggests facts. Each one carries the exact sentence and page it comes from.
3. A person confirms or rejects each fact. Unconfirmed facts never count.
4. Fixed rules compare the confirmed facts with the request and fill the coverage map. No AI model decides anything.
5. Grounds writes the message to the supplier from the open gaps, records the decision on the work item, and notices when the request later grows beyond what was approved.

## Rules

- A document counts only if it names the right legal entity, covers the service and is in force.
- An explicit exclusion beats a general inclusion, even one made in another document.
- Several documents can cover a request together.
- Sensitive data, such as bank details, must be named. "Personal data" is not enough.
- Missing, ambiguous and unconfirmed facts are never coverage.
- A document that does not count is listed with the reason. Nothing is ignored silently.

## Project layout

| Path | Contents |
|---|---|
| `manifest.yml` | Forge manifest: one Jira global page, one function |
| `src/engine/` | Coverage rules, fact extraction and PDF text (no Forge dependency) |
| `src/service.js` | Application logic: permissions, review, decisions |
| `src/index.js` | Forge adapter: storage and Jira calls as the signed-in user |
| `static/app/` | Interface (React) and invented sample PDFs |
| `test/` | Tests for the rules, the extraction and the application logic |

## Data

Grounds declares no external domains. PDFs are attached to the Jira work item. Their text and the confirmed facts are stored in Forge storage. Jira calls run as the signed-in user, so a case is visible only to people who can see its work item.

## Development

Needs Node 24.22.1 or later in the 24.x line and the Forge CLI.

```
npm install
npm --prefix static/app install
npm test
npm --prefix static/app run dev     # local interface with an in-memory Jira
npm run build && forge deploy
```

See [docs/INSTALL.md](docs/INSTALL.md) for the installation and test steps. The installation link is shared with the Codegeist judges.

## Author

Mohamed El Houazer ([@mlhzer](https://github.com/mlhzer))

## Copyright

© 2026 Mohamed El Houazer. All rights reserved.

The code is published so that people can read it and learn from it. Using, copying, changing or distributing it needs my written permission. The packages it installs from npm keep their own licences.
