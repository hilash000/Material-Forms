# Materials Request Form

A mobile-friendly web app for technicians and foremen: material requests, inventory search by item code,
and inventory filed by asset. Data is stored in a Google Sheet through a Google Apps Script web app.

## Files (keep them in one folder)
| File | Purpose |
|---|---|
| `index.html` | The whole app (page, styles, logic). Set `apiUrl` near the top to your Web App URL. |
| `inventory.json` | Item master list (code, description, group, unit) used for the automatic description and the search tab. |
| `manifest.webmanifest`, `sw.js`, `icon-192.png`, `icon-512.png` | Lets the app install on a phone or computer and open quickly. |
| `materials-request.html` | Old link; forwards to `index.html`. |
| `Code.gs` | Google Apps Script backend. **Not uploaded to the website**; paste it into Apps Script. |

## Setup
1. **Backend**: Google Sheet > Extensions > Apps Script. Paste `Code.gs`, Save. Deploy > New deployment > Web app,
   Execute as **Me**, access **Anyone**. Copy the Web app URL (ends in `/exec`).
2. **Front end**: put the URL in `index.html` (`window.MR_CONFIG={apiUrl:"..."}`) and upload all files except
   `Code.gs` to GitHub Pages (or any web host). Open the site's address.
3. After changing `Code.gs`: Deploy > Manage deployments > pencil > New version > Deploy (URL stays the same).

## Updating the inventory list
Send the new inventory export and rebuild `inventory.json`, then upload it to the same folder.
Format: `{"groups":[...],"units":[...],"items":[[code, description, groupIndex, unitIndex], ...]}`.

## How it behaves
- **Offline-safe**: if there is no signal when a request is submitted, it waits in an outbox on the phone and is
  sent automatically when the connection returns. Retries never create duplicates (every item has a unique ID).
- **Fast**: all items of one request go in a single call; the list is only downloaded again when it changed;
  long lists show 200 rows at a time.
- **Validated twice**: the page and the script both check required fields, quantity (1-100000) and text length.
  Text is stored as plain text, so nothing typed can run as a spreadsheet formula, and the page never runs typed HTML.
- **No passcodes**: anyone with the link can add, edit, delete and change status. Share the link with your team only,
  and use the sheet's File > Version history to recover from mistakes.

## Limits
- The Requests tab holds data for the form; do not add or delete its rows by hand.
- Apps Script allows a limited number of runs per day for free accounts; the page polls every 20 seconds only while open and visible.
