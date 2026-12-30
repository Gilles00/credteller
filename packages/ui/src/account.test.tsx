import { Clock } from 'lucide-react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { AccountPage, Button, CodeField, Note } from './index.ts';

const html = (node: React.ReactNode): string => renderToStaticMarkup(node).replaceAll('&#x27;', "'");
const nothing = (): void => undefined;

describe('the field for a code', () => {
  it('is one field for a screen reader and a phone that fills it in, and six boxes for the eye', () => {
    const out = html(<CodeField label="The 6-digit code" value="482" onChange={nothing} />);
    expect(out.match(/<input/g)).toHaveLength(1);
    expect(out).toContain('The 6-digit code</label>');
    expect(out).toContain('autoComplete="one-time-code"');
    expect(out).toContain('inputMode="numeric"');
    expect(out).toMatch(/<div aria-hidden="true"/);
    expect(out.match(/<span/g)).toHaveLength(6);
    expect(out).toMatch(/>4<.*>8<.*>2</);
  });

  it('marks the box that comes next, and after a wrong code all of them, with the words', () => {
    expect(html(<CodeField label="Code" value="48" onChange={nothing} />).match(/border-border-focus/g)).toHaveLength(
      1,
    );
    const wrong = html(<CodeField label="Code" value="482197" onChange={nothing} error="That code is wrong." />);
    expect(wrong.match(/border-status-error-solid/g)).toHaveLength(6);
    expect(wrong.match(/--ct-focus-brand/g)).toHaveLength(1);
    expect(wrong).toContain('aria-invalid="true"');
    expect(wrong).toMatch(/role="alert"[^>]*>That code is wrong\./);
  });
});

describe('a page to sign up or in', () => {
  const page = (back?: { label: string; onBack: () => void }): string =>
    html(
      <AccountPage
        title="Sign in to CredTeller"
        back={back}
        action={<Button type="submit">Continue</Button>}
        onSubmit={nothing}
      >
        <Note icon={Clock}>Works once.</Note>
      </AccountPage>,
    );

  it('is a form with one title, and the brand on top', () => {
    expect(page()).toContain('<form');
    expect(page().match(/<h1/g)).toHaveLength(1);
    expect(page().match(/>CredTeller</g)).toHaveLength(2); // The phone's and the desktop's.
  });

  it('names the step before, on a phone too, where only an arrow shows', () => {
    const out = page({ label: 'Change email', onBack: nothing });
    expect(out).toContain('aria-label="Change email"');
    expect(out).toMatch(/<\/svg>Change email<\/button>/);
    // Neither of the two sends the form.
    expect(out.match(/type="button"/g)).toHaveLength(2);
  });
});
