import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Button, Dialog, Menu, MessageProvider, useMessage } from './index.ts';

// What is on the page before anyone touches it. How they behave (focus, keys, taps, time) is tested in a real browser:
// apps/console/e2e/components.spec.ts.
const html = (node: React.ReactNode): string => renderToStaticMarkup(node);
const nothing = (): void => undefined;

describe('Dialog', () => {
  it('has nothing of its content on the page while it is closed', () => {
    const out = html(
      <Dialog open={false} onClose={nothing} title="It wasn't saved" primary={<Button>Try again</Button>} />,
    );
    expect(out).toContain('<dialog');
    expect(out).not.toContain('saved');
    expect(out).not.toContain('Try again');
  });

  it('is named by its title, with the main button first', () => {
    const out = html(
      <Dialog
        open
        onClose={nothing}
        title="Close the loan"
        primary={<Button>Close loan</Button>}
        secondary={<Button variant="secondary">Cancel</Button>}
      />,
    );
    const id = /aria-labelledby="([^"]+)"/.exec(out)?.[1] ?? 'none';
    expect(out).toContain(`<h2 id="${id}"`);
    expect(out.indexOf('Close loan</button>')).toBeLessThan(out.indexOf('Cancel</button>'));
  });
});

describe('Menu', () => {
  it('starts closed, as a named button that says it opens a menu', () => {
    const out = html(<Menu label="More for Kato Samuel" items={[{ label: 'Edit', onSelect: nothing }]} />);
    expect(out).toContain('aria-label="More for Kato Samuel"');
    expect(out).toContain('aria-haspopup="menu"');
    expect(out).toContain('aria-expanded="false"');
    expect(out).not.toContain('role="menu"');
  });
});

describe('MessageProvider', () => {
  it('has its live region on the page before there is a message, so that the first one is read out', () => {
    const out = html(<MessageProvider>The page</MessageProvider>);
    expect(out).toContain('The page');
    expect(out).toMatch(/<div role="status"[^>]*><\/div>/);
  });

  it('is needed by useMessage, and says so', () => {
    const Lost = (): React.ReactNode => {
      useMessage();
      return null;
    };
    expect(() => html(<Lost />)).toThrow('MessageProvider');
  });
});
