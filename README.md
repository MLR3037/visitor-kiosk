# Evoke visitor kiosk

A React website for iPad visitor and provider sign-in. Approved staff sign in
with Microsoft Entra, Power Automate flows write to SharePoint, and staff use
SharePoint for attendance reports. Jamf manages the device.

**Test only: not ready for real visitor or client data.** Basic website and
flow tests have passed with fictional data, but retry handling, PIN attempt
limits, concurrent check-ins, list-scale behavior, licensing, iPad and printer
acceptance all require work or verification before production.

## What it does

- Visitors check in with name and reason; providers register with name, email,
  company, and a four-digit convenience PIN, then check in with client initials.
- Visitors and providers take a required photo for their badge. The website keeps
  the photo only in page memory, doesn't send it to the flows, and clears it on
  completion, cancellation or inactivity. The OS or printer may retain print jobs.
- The black-and-white badge is printed through the iPad print dialog, with the
  supplied Evoke logo, check-in date, and a grayscale photo. Printing failure
  does not undo check-in.
- Checkout uses a visitor name or provider PIN. Zero or multiple matching visits
  require front-desk assistance rather than choosing an ambiguous record.
- Attendance is maintained in the SharePoint **Visitor Visits** list; provider
  profiles are in **Visitor Providers**. The PIN is plaintext in SharePoint, is
  not identity verification, and may be visible to those with list access.

The previously drafted Azure Functions implementation remains in `api/` for
reference; the website now targets Power Automate instead. Its Azure-specific
settings, PIN hashing and rate limiter do **not** apply to the flows.

## Power Automate and SharePoint

The flows are currently configured manually in Power Automate, not provisioned
from this repository. Maintain five HTTP-triggered flows: provider registration,
provider check-in, visitor check-in, provider checkout and visitor checkout.

For **every** flow:

- Set **Who can trigger the flow?** to **Specific users in my tenant**, with
  all approved staff explicitly listed. A blank allowed-users field can permit
  everyone in the tenant. Never choose **Anyone**.
- Restrict the flow owners and its SharePoint connection to appropriate staff.
  Restrict the provider and visits list permissions; client initials are sensitive.
- Enable secure trigger outputs and secure inputs/outputs on actions handling
  personal data or PINs where available. Review flow run-history and audit settings.
- Configure response CORS for the website's exact origin. The local test flows
  currently use `http://localhost:5187`; production GitHub Pages requires its
  own origin. Configure success and failure responses, and retest after changes.
- Confirm each caller is licensed for the flow or that the flow has an appropriate
  Process license. A single person's Premium license doesn't establish that all
  six staff callers are licensed.

The website's Entra SPA registration requires delegated **Microsoft Flow
Service: User** permission and admin consent. It requests
`https://service.flow.microsoft.com//.default`; the double slash is intentional.
This permission can allow the website to act on other Flow resources accessible
to the signed-in user, not just these five flows. Review the permission and avoid
privileged accounts on a visitor-accessible device where possible.

**Visitor Providers** uses `Title`, `Email`, `Company`, and `PIN` (single-line
text, unique values enforced). **Visitor Visits** uses `Title`, `VisitorType`,
`Company`, `Reason`, `ClientInitials`, `VisitStatus`, `ProviderId`, and `RequestId`
(single-line text), plus `CheckInTime` and `CheckOutTime` (date and time).
Enforce unique values on `RequestId`. Create indexes for filters and verify
SharePoint threshold and pagination behavior with a representative list size.

Both checkout flows use conditional ETag updates to avoid overwriting changes
made after lookup. Their Get items pagination threshold is 5,000; this does not
guarantee complete matching at larger list sizes. Provider check-in checks for
an existing open visit, but simultaneous requests can still create duplicates.

The registration and checkout flows return `{"ok":true}` on success. Each
check-in flow must return JSON with nonempty `name` and `type` strings and a
local `date` string formatted `YYYY-MM-DD`. Failure responses should return a
JSON `error` string. Every response also needs the correct CORS header.

### Required before production

1. Implement and test server-side validation on all flows, PIN attempt limiting,
   duplicate-PIN race handling, and safe handling of repeated check-in requests.
   SharePoint's unique `RequestId` prevents duplicate rows but does **not** by
   itself return the original success result after a lost response.
2. Verify checkout matches the complete set of open visits, not just the current
   pagination limit. Test zero, one and multiple matches at realistic list sizes.
   Verify concurrent edits and establish a safe correction process.
3. Test failure and timeout paths, secure run history, all six authorized users,
   an unauthorized user, and all badge-response fields. Only use fictional data.
4. Verify privacy/retention policies, staff correction procedures, attendance
   reports, and the actual iPad, Jamf, camera and Brother AirPrint workflow.

## Local development

Requires Node 20 or later.

```powershell
npm ci
Copy-Item .env.example .env.local
npm test
npm run build
npm run dev -- --host localhost --port 5187
```

In the ignored `.env.local`, set `VITE_TENANT_ID`, `VITE_CLIENT_ID` (the Website
app's client ID), and the five `VITE_FLOW_*` values from the corresponding flow
HTTP triggers. Register `http://localhost:5187/` as an SPA redirect URI. Never
paste URLs or tokens into chat or commit `.env.local`.

**All `VITE_` values are public in the built website**, including URLs, even if
provided through CI secrets. Only use authenticated, unsigned flow URLs with the
specific-user restriction above. The app and build reject URLs with common
signature/access-key query parameters, but that check does not verify how a
flow is configured and cannot detect every possible credential. Never put a
shared-access signature, password, token, or API key in the website.

## GitHub Pages and iPad

Create a separate GitHub repository and configure Pages for GitHub Actions.
Set the same seven `VITE_` values as repository variables; the included workflow
tests, builds, and publishes the frontend. Add the exact website URL, including
trailing slash, as an SPA redirect URI, and change the flows' CORS headers to
the website **origin**. For a custom domain, verify the domain and configure it
in GitHub Pages before adding the DNS record. These variables are visible in
built assets.

Use Jamf to manage the iPad and keep the website accessible. Single App Mode
requires a supervised iPad; configure access to Microsoft sign-in, the website,
camera and AirPrint, then test on the device. Staff Microsoft sessions remain
on the shared device; Jamf is not a substitute for account permissions.

Camera access requires HTTPS (or localhost during development). Verify permission,
capture, retake, camera-denied behavior, badge photo layout and clearing. Confirm
the Brother QL-820NWBc AirPrint queue, actual badge stock and dimensions, and
printing retry. The badge layout targets the 62 mm DK-2251 continuous roll.
The badge prints on a portrait 62 × 100 mm page; the layout rotates the badge
90° so it reads along the label's length, and staff should not need to change
orientation. Check that the entire badge fits on one page in the iPad preview
before printing, and that it isn't upside down. If the preview adds browser
headers and footers, turn them off if available. Verify
the layout, scaling and black-and-white output on the actual iPad and printer.
Review your organization's notice and consent requirements.

## Attendance and corrections

In **Visitor Visits**, a staff view filtered to `VisitStatus` = `Checked in`
shows open records, not confirmed physical presence: flag missed checkouts as
unconfirmed. Enable list version history and establish a staff correction process.

For a selected local date, include visits checked in before the next local
midnight and checked out after the selected midnight, plus open visits flagged
unconfirmed. A check-in-date-only filter misses overnight visits. Check site
and export time zones, including daylight-saving changes, before printing or
exporting reports. Restrict exports because client initials are sensitive.
