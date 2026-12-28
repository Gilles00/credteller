import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  Banner,
  Card,
  DataTable,
  KpiCard,
  LOAN_STATUS,
  Progress,
  StatusTag,
  Stepper,
  Tag,
  Tabs,
  type LoanStatus,
} from './index.ts';

const html = (node: React.ReactNode): string => renderToStaticMarkup(node);

describe('Tag', () => {
  it('uses the tinted surface and its text colour for every tone', () => {
    const tones = ['success', 'warning', 'error', 'info', 'neutral', 'dispute', 'closed'] as const;
    for (const tone of tones) {
      const out = html(<Tag tone={tone}>Network only</Tag>);
      expect(out).toContain(`bg-status-${tone}-surface`);
      expect(out).toContain(`text-status-${tone}-text`);
      expect(out).toContain('Network only');
    }
  });
});

describe('StatusTag', () => {
  const expected: ReadonlyArray<readonly [LoanStatus, string, string]> = [
    ['current', 'Current', 'info'],
    ['overdue_1_29', 'Overdue 1–29 days', 'warning'],
    ['overdue_30_plus', 'Overdue 30+ days', 'error'],
    ['status_not_updated', 'Status not updated', 'neutral'],
    ['reported_repaid_unconfirmed', 'Borrower reports repaid', 'neutral'],
    ['under_dispute', 'Under dispute', 'dispute'],
    ['repaid', 'Repaid', 'success'],
    ['written_off', 'Written off', 'closed'],
  ];

  it('knows all eight statuses, each with its own words and colour', () => {
    expect(Object.keys(LOAN_STATUS)).toHaveLength(8);
    for (const [status, label, tone] of expected) {
      const out = html(<StatusTag status={status} />);
      expect(out, status).toContain(label);
      expect(out, status).toContain(`bg-status-${tone}-surface`);
      expect(out, status).toContain(`text-status-${tone}-text`);
    }
  });

  it('is always a dot, the colour and the words — never colour alone', () => {
    const out = html(<StatusTag status="overdue_30_plus" />);
    expect(out).toMatch(/<span aria-hidden="true"[^>]*bg-status-error-solid/);
    expect(out).toContain('Overdue 30+ days');
  });

  it('takes the screen’s own words when it has them', () => {
    expect(html(<StatusTag status="repaid" label="Settled" />)).toContain('Settled');
  });
});

describe('Banner', () => {
  it('shows a symbol and its tinted surface, not only colour', () => {
    for (const tone of ['info', 'success', 'warning', 'error'] as const) {
      const out = html(
        <Banner tone={tone} title="Heads up">
          The network did not answer.
        </Banner>,
      );
      expect(out, tone).toContain(`bg-status-${tone}-surface`);
      expect(out, tone).toContain(`text-status-${tone}-text`);
      expect(out, tone).toMatch(/<svg[^>]*aria-hidden="true"/);
      expect(out, tone).toContain('Heads up');
      expect(out, tone).toContain('The network did not answer.');
    }
  });

  it('is announced when it is an error', () => {
    expect(html(<Banner tone="error">Not saved</Banner>)).toContain('role="alert"');
    expect(html(<Banner tone="info">Saved</Banner>)).not.toContain('role="alert"');
  });

  it('can carry one button', () => {
    const out = html(
      <Banner tone="error" action={<button type="button">Try again</button>}>
        Not saved
      </Banner>,
    );
    expect(out).toContain('Try again');
  });
});

describe('KpiCard', () => {
  it('shows the label, the number in the KPI style and one note', () => {
    const out = html(<KpiCard label="Active loans" value="42" note="6 are late" />);
    expect(out).toContain('Active loans');
    expect(out).toContain('ct-numeric-kpi');
    expect(out).toContain('>42<');
    expect(out).toContain('6 are late');
  });
});

describe('Card', () => {
  it('has its title as a heading and its content inside', () => {
    const out = html(
      <Card title="Recent loans">
        <p>Nothing yet</p>
      </Card>,
    );
    expect(out).toContain('<h3');
    expect(out).toContain('Recent loans');
    expect(out).toContain('<p>Nothing yet</p>');
    expect(out).toContain('bg-surface-subtle');
    expect(out).toContain('md:bg-surface-card');
  });
});

describe('DataTable', () => {
  interface Row {
    id: string;
    name: string;
    amount: number;
  }
  const rows: Row[] = [
    { id: '1', name: 'Kato Samuel', amount: 52_000 },
    { id: '2', name: 'Nabirye Grace', amount: 120_000 },
  ];
  const columns = [
    { key: 'name', header: 'Borrower', cell: (row: Row) => row.name },
    { key: 'amount', header: 'Amount left', cell: (row: Row) => row.amount, numeric: true },
    { key: 'open', header: 'Loan', cell: (row: Row) => `Loan ${row.id}`, hideOnPhone: true },
  ];

  it('is a real table on a desktop, with column headers and amounts to the right', () => {
    const out = html(<DataTable columns={columns} rows={rows} rowKey={(row) => row.id} caption="Loans" />);
    expect(out).toContain('<table');
    expect(out).toContain('<caption');
    expect(out).toContain('>Loans</caption>');
    expect(out.match(/<th [^>]*scope="col"/g) ?? []).toHaveLength(3);
    expect(out).toContain('Kato Samuel');
    expect(out).toContain('120000');
    expect(out).toContain('ct-numeric-table text-right');
    expect(out).toContain('border-border-strong');
  });

  it('is a list of labelled rows on a phone, without the column that has its own action', () => {
    const out = html(<DataTable columns={columns} rows={rows} rowKey={(row) => row.id} caption="Loans" />);
    expect(out).toContain('<ul aria-label="Loans"');
    expect(out.match(/<dt /g) ?? []).toHaveLength(4); // two columns, two rows
    expect(out).toContain('Borrower');
    expect(out).toContain('Amount left');
    const phone = out.slice(out.indexOf('<ul'));
    expect(phone).not.toContain('Loan 1');
  });

  it('says something of its own when there are no rows', () => {
    const out = html(<DataTable columns={columns} rows={[]} rowKey={(row) => row.id} empty="No loans yet" />);
    expect(out).toContain('No loans yet');
  });
});

describe('Progress', () => {
  it('is a native progress bar that says what it counts and keeps its value between the ends', () => {
    const out = html(<Progress value={60} label="Records fixed" showValue />);
    expect(out).toContain('<progress');
    expect(out).toContain('aria-label="Records fixed"');
    expect(out).toContain('max="100"');
    expect(out).toContain('value="60"');
    expect(out).toContain('60%');
    expect(html(<Progress value={150} label="Records fixed" />)).toContain('value="100"');
    expect(html(<Progress value={-5} label="Records fixed" />)).toContain('value="0"');
  });

  it('takes the tone of the level it shows', () => {
    expect(html(<Progress value={20} label="Data health" tone="error" />)).toContain('bg-status-error-solid');
  });
});

describe('Stepper', () => {
  it('lists the steps in order and marks the one the user is on', () => {
    const out = html(
      <Stepper
        label="Setting up your business"
        steps={[
          { label: 'Your name', state: 'done' },
          { label: 'Your branches', state: 'current', description: 'Add at least one' },
          { label: 'Network only', state: 'upcoming' },
        ]}
      />,
    );
    expect(out).toContain('<ol');
    expect(out).toContain('aria-label="Setting up your business"');
    expect(out.match(/<li /g) ?? []).toHaveLength(3);
    expect(out.match(/aria-current="step"/g) ?? []).toHaveLength(1);
    expect(out).toContain('Add at least one');
    expect(out.indexOf('Your name')).toBeLessThan(out.indexOf('Your branches'));
    expect(out.indexOf('Your branches')).toBeLessThan(out.indexOf('Network only'));
  });

  it('shows a dictionary for every state, including in review and locked', () => {
    const out = html(
      <Stepper
        steps={[
          { label: 'Sent', state: 'review' },
          { label: 'Approved', state: 'locked' },
          { label: 'Open', state: 'todo' },
        ]}
      />,
    );
    expect(out).toContain('Sent');
    expect(out).toContain('Approved');
    expect(out).toContain('Open');
  });
});

describe('Tabs', () => {
  const tabs = [
    { id: 'loans', label: 'Loans', content: 'The loans list' },
    { id: 'repayments', label: 'Repayments', content: 'The repayments list' },
  ];

  it('names the set, and opens the first tab when nothing else is asked', () => {
    const out = html(<Tabs label="Loan sections" tabs={tabs} />);
    expect(out).toContain('role="tablist"');
    expect(out).toContain('aria-label="Loan sections"');
    expect(out.match(/role="tab"/g) ?? []).toHaveLength(2);
    expect(out.match(/aria-selected="true"/g) ?? []).toHaveLength(1);
    expect(out.match(/aria-selected="false"/g) ?? []).toHaveLength(1);
    expect(out).toContain('The loans list');
    expect(out).not.toContain('The repayments list');
  });

  it('keeps only the open tab in the tab order, and its panel labelled by its tab', () => {
    const out = html(<Tabs label="Loan sections" tabs={tabs} defaultTab="repayments" />);
    expect(out.match(/tabindex="0"/g) ?? []).not.toHaveLength(0);
    expect(out).toContain('The repayments list');
    expect(out).not.toContain('The loans list');
    expect(out).toContain('role="tabpanel"');
    expect(out).toContain('aria-labelledby=');
    expect(out).toContain('aria-controls=');
  });
});
