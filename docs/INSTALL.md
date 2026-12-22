# Grounds: install and test (about 5 minutes)

You need a Jira Cloud site where you are a site admin, with at least one space where you can create work items. No other account, key or setup is needed.

## Install

1. Open the installation link from the Codegeist submission.
2. Select **Get app**, choose your Jira site and select **Install**.
3. In Jira, open **Apps** in the left sidebar and select **Grounds**. The first time, Jira may ask you to allow access. Select **Allow access**.

## See it work with the sample

1. Choose any space where you can create work items and select **Load sample case**.
   Grounds creates one work item, attaches four supplier PDFs to it and reads them. Every company in them is invented.
2. The verdict is **Not covered**, because nothing counts until a person confirms it. Under **Documents**, open a document to see each fact with its exact sentence and page. Select **Confirm** on all four documents.
3. Look at the **Coverage map**. All four documents exist, but:
   - The penetration test never tested the payroll service. It says so on page 2.
   - The audit report belongs to a different legal entity: Inc., not GmbH.
   - The security certificate expires before the approval date.
   - The agreement does not mention the United States and does not name bank details.

   Select any cell to see the reason and the passage behind it.
4. Select **Ask the supplier**. The letter is written from these gaps. You can add it to the work item as a comment.
5. Select **Record decision**. **Approve** is not available, because the evidence does not cover the request.
6. At the bottom, select **Add the supplier's reply (sample)** and confirm the three new documents. The verdict changes to **Covered**, with the dates when evidence must be renewed.
7. Record the approval. It is added to the work item as a comment.
8. Select **Change request** and add **France**. Grounds now says **Approved, but not for this**.

## Try your own PDF

Select **All requests**, then **New request**. Describe what you want to approve and add any text-based PDF, for example an audit report. A scanned PDF is marked for manual review and never counts as evidence.

## Clean up

**Remove sample** deletes the sample case and its work item. **Remove case** on your own case keeps the work item and its attachments in Jira.
