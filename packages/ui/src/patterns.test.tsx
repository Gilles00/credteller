import { HandCoins } from 'lucide-react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  BeingUpdated,
  Button,
  DidNotLoad,
  EmptyList,
  FirstDay,
  Input,
  Loading,
  NotSaved,
  NotYourRole,
  SignedOut,
} from './index.ts';

const html = (node: React.ReactNode): string => renderToStaticMarkup(node).replaceAll('&#x27;', "'");
const nothing = (): void => undefined;

describe('the nine patterns', () => {
  it('an empty list: a symbol nobody reads out, a title, one line and a button', () => {
    const out = html(
      <EmptyList icon={HandCoins} title="No loans here" actions={<Button>New loan</Button>}>
        Loans you record show here.
      </EmptyList>,
    );
    expect(out).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(out).toContain('No loans here</h2>');
    expect(out).toContain('New loan</button>');
  });

  it('the first day, on either plan: the same, with links to what comes next', () => {
    const out = html(
      <FirstDay icon={HandCoins} title="No loans yet" steps={[{ key: 'sms', title: 'Top up your SMS', href: '/sms' }]}>
        Bring in the loans you have now.
      </FirstDay>,
    );
    expect(out).toContain('aria-label="What to do next"');
    expect(out).toContain('href="/sms"');
  });

  it('loading: says so to a screen reader, and shows as many rows as asked', () => {
    const out = html(<Loading rows={3} />);
    expect(out).toContain('role="status"');
    expect(out).toContain('Loading</span>');
    expect(out.match(/h-16/g) ?? []).toHaveLength(3);
  });

  it("didn't load: is announced, can be tried again, and names a code only when there is one", () => {
    const out = html(<DidNotLoad onRetry={nothing} help={{ phone: '0800 555 000', code: 'E-503' }} />);
    expect(out).toContain('role="alert"');
    expect(out).toContain('Try again</button>');
    expect(out).toContain('call 0800 555 000 and say E-503.');
    expect(html(<DidNotLoad onRetry={nothing} />)).not.toContain('If it happens again');
  });

  it("wasn't saved: says that nothing typed is lost, and can't be left while it is sent again", () => {
    const out = html(<NotSaved open busy onRetry={nothing} onClose={nothing} code="E-2041" />);
    expect(out).toContain('What you typed is still here.');
    expect(out).toContain('Say E-2041 if you call us.');
    expect(out).toMatch(/aria-disabled="true"[^>]*>.*Try again/);
    expect(out).toMatch(/disabled=""[^>]*>Go back to the form/);
  });

  it('not for your role: names the page, the role and who to ask', () => {
    const out = html(<NotYourRole page="Reports" role="Cashier" ask="Brian Kato" action={<Button>Go</Button>} />);
    expect(out).toContain("You can't open Reports");
    expect(out).toContain('Your role is Cashier. Ask Brian Kato if you need it.');
  });

  it('signed out: is a form, and says what is kept only when something is', () => {
    const page = (kept?: string): string =>
      html(
        <SignedOut after="12 hours" kept={kept} onSubmit={nothing}>
          <Input label="Email" />
        </SignedOut>,
      );
    expect(page()).toContain('<form');
    expect(page()).toContain('type="submit"');
    expect(page()).not.toContain('Nothing is lost');
    expect(page('2 repayments are sent after you sign in.')).toContain('Nothing is lost');
  });

  it('being updated: promises recording only where it works without internet', () => {
    const page = (canRecord: boolean): string =>
      html(<BeingUpdated until="2:00" takes="30 minutes" canRecord={canRecord} onRetry={nothing} />);
    expect(page(false)).toContain('Back at 2:00');
    expect(page(false)).not.toContain('You can go on recording');
    expect(page(true)).toContain('You can go on recording');
  });
});
