import { House, Users } from 'lucide-react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Frame, SideCard, type FrameProps } from './index.ts';

const items = [
  { href: '/', label: 'Dashboard', icon: House },
  { href: '/borrowers', label: 'Borrowers', icon: Users },
];
const html = (props: Partial<FrameProps>): string =>
  renderToStaticMarkup(
    <Frame menu={[{ items }]} bar={items} title="Home" section="Dashboard" {...props}>
      Content
    </Frame>,
  );
const count = (text: string, part: string): number => text.split(part).length - 1;

describe('Frame', () => {
  it('marks the page once in each menu, and nothing when the page is in none', () => {
    expect(count(html({ current: '/' }), 'aria-current="page"')).toBe(2);
    expect(count(html({ current: '/more' }), 'aria-current="page"')).toBe(0);
    expect(count(html({}), 'aria-current="page"')).toBe(0);
  });

  it('has a way back in place of the bottom bar', () => {
    const inner = html({ back: { href: '/loans', label: 'Back to Loans' } });
    expect(inner).toContain('aria-label="Back to Loans"');
    expect(count(inner, '<nav')).toBe(1);
    expect(count(html({}), '<nav')).toBe(2);
  });

  it('has the main button beside the title, and in a bar at the bottom of a phone', () => {
    expect(count(html({ action: <button type="button">Add a user</button> }), 'Add a user')).toBe(2);
  });

  it('names the groups of the sidebar only when they have a title', () => {
    expect(html({ menu: [{ title: 'Sales', items }] })).toContain('<ul aria-label="Sales"');
    expect(html({})).not.toContain('<ul aria-label');
  });

  it('gives the card at the bottom of the sidebar its colour', () => {
    const card = <SideCard title="Patience Atuhaire">Cashier · Mbarara</SideCard>;
    expect(html({ card })).toContain('Cashier · Mbarara');
    expect(
      renderToStaticMarkup(<SideCard tone="warning" title="Upload due today" children="Last upload 7 days ago" />),
    ).toContain('bg-status-warning-surface');
  });
});
