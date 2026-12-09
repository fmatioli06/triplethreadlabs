// Shelf manifest: the single source of truth for what is on the member shelf.
// Items live here (versioned in git), NOT in the database, per spec section 6.
// To add a resource: upload the file to the private R2 bucket, add one entry
// here, deploy. The shelf page and the download endpoints both read this list.
//
// Fields:
//   slug        URL-safe id, used in /insiders/api/download/<slug>
//   title       Shown on the shelf card
//   category    Topic group on the shelf (keep the set small and consistent)
//   type        template | policy | playbook | worksheet | breakdown | tool
//   description One plain line, what it is and what it does for the member
//   fileKey     R2 object key in the MEMBER_FILES bucket. null = not loaded yet
//   fileName    Download filename the member sees
//   contentType MIME type served by download-verify
//   status      'live' | 'hidden'  (hidden items 404 everywhere)

export const ITEMS = [
  {
    slug: 'approval-templates',
    title: 'Customer approval message templates',
    category: 'Customers & Payments',
    type: 'template',
    description: 'Six copy-and-send messages that get a clear yes before you stitch.',
    fileKey: 'approval-templates/Customer-Approval-Message-Templates.pdf',
    fileName: 'Customer-Approval-Message-Templates.pdf',
    contentType: 'application/pdf',
    status: 'live',
  },
  {
    slug: 'garment-policy',
    title: 'Customer-supplied garment policy template',
    category: 'Customers & Payments',
    type: 'policy',
    description: 'A copy-ready policy for stitching on garments the customer brings in.',
    fileKey: 'garment-policy/Customer-Supplied-Garment-Policy.pdf',
    fileName: 'Customer-Supplied-Garment-Policy.pdf',
    contentType: 'application/pdf',
    status: 'live',
  },
  {
    slug: 'rush-playbook',
    title: 'The rush request playbook',
    category: 'Running Your Shop',
    type: 'playbook',
    description: 'A three-question test, the fee math, and the reply scripts for rush jobs.',
    fileKey: 'rush-playbook/Rush-Request-Playbook.pdf',
    fileName: 'Rush-Request-Playbook.pdf',
    contentType: 'application/pdf',
    status: 'live',
  },
  {
    slug: 'rush-tool',
    title: 'Rush request tool (interactive)',
    category: 'Running Your Shop',
    type: 'tool',
    description: 'The playbook as a guided tool: the test, the fee math, and the scripts, filled in as you go.',
    fileKey: 'rush-playbook/Rush-Request-Playbook.html',
    fileName: 'Rush-Request-Playbook.html',
    contentType: 'text/html; charset=utf-8',
    status: 'live',
  },
  {
    slug: 'profit-check',
    title: 'Small Order Profit Check',
    category: 'Pricing & Profit',
    type: 'worksheet',
    description: 'A one-page worksheet that walks the real cost of a small order against what you charged.',
    fileKey: 'profit-check/Small-Order-Profit-Check.pdf',
    fileName: 'Small-Order-Profit-Check.pdf',
    contentType: 'application/pdf',
    status: 'live',
  },
  {
    slug: 'job-breakdown',
    title: 'A worked 12-piece job breakdown',
    category: 'Pricing & Profit',
    type: 'breakdown',
    description: 'One real order with every number shown, plus a blank worksheet to run your own.',
    fileKey: 'job-breakdown/Worked-12-Piece-Job-Breakdown.pdf',
    fileName: 'Worked-12-Piece-Job-Breakdown.pdf',
    contentType: 'application/pdf',
    status: 'live',
  },
  {
    // PLACEHOLDER, decided as an idea on 2026-12-08, not yet approved to load.
    // The DTF Gang Sheet Builder is a paid standalone product ($34.99). Putting
    // it inside Insiders is a deliberate exception that needs Felipe's explicit
    // go, and the deliverable file/key is not chosen yet. Keep status 'hidden'
    // until both are true; a hidden entry 404s in the download endpoints.
    slug: 'gang-sheet-builder',
    title: 'DTF Gang Sheet Builder',
    category: 'Production & Troubleshooting',
    type: 'tool',
    description: 'Lay out a gang sheet without wasting transfers. (Not loaded yet.)',
    fileKey: null, // TBD on hookup day, once the in-membership deliverable is chosen
    fileName: 'DTF-Gang-Sheet-Builder.html',
    contentType: 'text/html; charset=utf-8',
    status: 'hidden',
  },
];

export function findItem(slug) {
  return ITEMS.find((item) => item.slug === slug && item.status === 'live') || null;
}

export function liveItems() {
  return ITEMS.filter((item) => item.status === 'live');
}
