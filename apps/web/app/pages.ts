// Every page of the website. Everyone can open all of them. `in` says where a link to it stands.
export interface Page {
  href: string;
  label: string;
  in: readonly ('header' | 'footer')[];
}

export const PAGES: readonly Page[] = [
  { href: '/', label: 'For lenders', in: ['header'] },
  { href: '/borrowers', label: 'For borrowers', in: ['header'] },
  { href: '/privacy', label: 'Privacy notice', in: ['footer'] },
  { href: '/terms', label: 'Terms for lenders', in: ['footer'] },
  { href: '/consent', label: 'Consent for borrowers', in: ['footer'] },
  { href: '/help', label: 'Help', in: ['header', 'footer'] },
  // Leads to the lender app when people can sign in there (M1.3).
  { href: '/sign-in', label: 'Sign in', in: [] },
];
