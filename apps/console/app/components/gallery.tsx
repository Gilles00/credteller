'use client';

import {
  Banner,
  BeingUpdated,
  Button,
  Card,
  Checkbox,
  CodeField,
  DataTable,
  DateField,
  Dialog,
  DidNotLoad,
  EmptyList,
  Filters,
  FirstDay,
  IconButton,
  Input,
  KpiCard,
  LOAN_STATUS,
  Loading,
  Menu,
  MessageProvider,
  NotSaved,
  NotYourRole,
  Progress,
  RadioGroup,
  SearchField,
  Select,
  SetupSteps,
  SignedOut,
  StatusTag,
  Stepper,
  Switch,
  Tabs,
  Tag,
  useMessage,
  type LoanStatus,
} from '@credteller/ui';
import { ChevronLeft, FileText, HandCoins, Pencil, Trash2, UserCog, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';

// Made-up people only.
interface Loan {
  id: string;
  name: string;
  lent: string;
  due: string;
  status: LoanStatus;
}

const LOANS: readonly Loan[] = [
  { id: 'LN-0142', name: 'Nakato Sarah', lent: '500,000', due: '21 Dec 2026', status: 'current' },
  { id: 'LN-0139', name: 'Okello James', lent: '1,200,000', due: '5 Dec 2026', status: 'overdue_1_29' },
  { id: 'LN-0118', name: 'Mugisha Peter', lent: '750,000', due: '2 Dec 2026', status: 'status_not_updated' },
];

const nothing = (): void => undefined;
const back = <IconButton icon={ChevronLeft} label="Back" size="small" />;
const footer = 'Privacy · Terms · Help';

export function Gallery({ show }: { show: string }): ReactNode {
  if (show === 'signed-out') {
    return (
      <SignedOut
        after="12 hours"
        kept="2 repayments saved on this phone are sent after you sign in."
        back={back}
        footer={footer}
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <Input label="Email" type="email" defaultValue="brian@example.com" />
      </SignedOut>
    );
  }
  if (show === 'being-updated') {
    return (
      <BeingUpdated
        until="2:00"
        takes="30 minutes"
        planned="Sunday 27 December, 1:30 to 2:00"
        canRecord
        back={back}
        footer={footer}
        onRetry={nothing}
      />
    );
  }
  return (
    <MessageProvider>
      <main className="mx-auto flex max-w-300 flex-col gap-10 bg-surface-card px-4 py-6 lg:bg-surface-page lg:px-8 lg:py-8">
        <h1 className="ct-heading-h2">Components</h1>
        <Actions />
        <Forms />
        <Shown />
        <OnTop />
        <Patterns />
      </main>
    </MessageProvider>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }): ReactNode {
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <h2 className="ct-heading-h3">{title}</h2>
      {children}
    </section>
  );
}

function Actions(): ReactNode {
  return (
    <Part title="Actions">
      <div className="flex flex-wrap gap-3">
        <Button>Check borrower</Button>
        <Button variant="secondary">Check borrower</Button>
        <Button variant="ghost">Skip</Button>
        <Button variant="danger">Cancel the loan</Button>
        <Button size="small">Small</Button>
        <Button loading>Saving</Button>
        <Button disabled>Not yet</Button>
        <IconButton icon={X} label="Close" />
        <IconButton icon={X} label="Close, small" size="small" variant="secondary" />
      </div>
    </Part>
  );
}

function Code({ start, error }: { start: string; error?: string }): ReactNode {
  const [code, setCode] = useState(start);
  return <CodeField label="The 6-digit code" value={code} onChange={setCode} error={error} />;
}

function WhichUsers(): ReactNode {
  const [which, setWhich] = useState<'all' | 'active' | 'off'>('all');
  return (
    <Filters
      legend="Which users"
      options={[
        { value: 'all', label: 'All 11' },
        { value: 'active', label: 'Active 10' },
        { value: 'off', label: 'Access off 1' },
      ]}
      value={which}
      onChange={setWhich}
    />
  );
}

function Forms(): ReactNode {
  return (
    <Part title="Forms">
      <div className="grid gap-4 lg:grid-cols-2">
        <Input label="National ID Number (NIN)" placeholder="As shown on the National ID" />
        <Input label="Loan reference" defaultValue="LN-0143" help="Made for you. You can type your own." />
        <Input label="Phone" defaultValue="0772" error="Enter all 10 numbers." />
        <Input label="Branch code" defaultValue="MB-01" disabled />
        <Select
          label="Branch"
          placeholder="Choose a branch"
          options={[
            { value: 'mbarara', label: 'Mbarara' },
            { value: 'kampala', label: 'Kampala' },
          ]}
        />
        <DateField label="Disbursed on" defaultValue="2026-12-14" />
        <SearchField label="Name, phone, NIN or email" />
        <SearchField label="Search borrowers" defaultValue="Nakato" />
        <WhichUsers />
        <Code start="48219" />
        <Code start="482197" error="That code is wrong. Check the email and try again." />
        <div>
          <Checkbox label="I agree" defaultChecked />
          <Checkbox label="She signed the form" help="The paper one, in ink." />
          <Checkbox label="Not on this plan" disabled />
        </div>
        <Switch label="Send SMS reminders" help="Two days before a payment is due." defaultChecked />
        <RadioGroup
          legend="How was it paid?"
          defaultValue="cash"
          options={[
            { value: 'cash', label: 'Cash' },
            { value: 'mobile', label: 'Mobile money' },
          ]}
        />
        <RadioGroup
          legend="No consent on file"
          cards
          defaultValue="now"
          options={[
            { value: 'now', label: 'Record consent now', help: 'The loan goes on the network.', icon: FileText },
            { value: 'private', label: 'Keep this loan private', help: 'Only you see it.', icon: HandCoins },
          ]}
        />
      </div>
    </Part>
  );
}

function Shown(): ReactNode {
  return (
    <Part title="What is shown">
      <div className="flex flex-wrap gap-3">
        {(Object.keys(LOAN_STATUS) as LoanStatus[]).map((status) => (
          <StatusTag key={status} status={status} />
        ))}
        <Tag>Private</Tag>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {(['info', 'success', 'warning', 'error'] as const).map((tone) => (
          <Banner key={tone} tone={tone} title="Title">
            Short explanation of what this means and what to do.
          </Banner>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-6">
        <KpiCard label="Active loans" value="128" note="+6 this week" />
        <KpiCard label="Overdue 30+" value="7" note="5.5% of book" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="New loan">
          <Stepper
            label="New loan"
            steps={[
              { label: 'Borrower', state: 'done' },
              { label: 'Loan details', state: 'current' },
              { label: 'Schedule', state: 'upcoming' },
            ]}
          />
        </Card>
        <Card title="Your setup">
          <SetupSteps
            label="Your setup"
            steps={[
              { title: 'Your business', detail: 'What this step means.', status: 'done' },
              { title: 'Your documents', detail: 'What this step means.', status: 'review' },
              { title: 'Your loans', detail: 'What this step means.', status: 'todo' },
              { title: 'Check a borrower', detail: 'What this step means.', status: 'locked' },
            ]}
          />
        </Card>
      </div>
      <Progress label="Step 2 of 5" value={40} />
      <Tabs
        label="Loans"
        tabs={[
          {
            id: 'all',
            label: 'All 42',
            content: (
              <DataTable
                label="All loans"
                rows={LOANS}
                rowKey={(loan) => loan.id}
                columns={[
                  { key: 'name', header: 'Borrower', cell: (loan) => loan.name },
                  { key: 'id', header: 'Loan ref', cell: (loan) => loan.id },
                  { key: 'lent', header: 'Lent (UGX)', cell: (loan) => loan.lent, numeric: true },
                  { key: 'due', header: 'Next due', cell: (loan) => loan.due },
                  { key: 'status', header: 'Status', cell: (loan) => <StatusTag status={loan.status} /> },
                ]}
                phoneRow={(loan) => ({
                  title: loan.name,
                  detail: `${loan.id} · UGX ${loan.lent}`,
                  end: <StatusTag status={loan.status} />,
                  href: `#${loan.id}`,
                })}
              />
            ),
          },
          { id: 'week', label: 'Due this week 6', content: 'Due this week' },
          { id: 'overdue', label: 'Overdue 3', content: 'Overdue' },
        ]}
      />
    </Part>
  );
}

function OnTop(): ReactNode {
  const say = useMessage();
  const [open, setOpen] = useState<'none' | 'close' | 'busy' | 'not-saved'>('none');
  const [chosen, setChosen] = useState('nothing');
  const [sending, setSending] = useState(false);
  const shut = (): void => {
    setOpen('none');
  };
  return (
    <Part title="On top of the page">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          onClick={() => {
            setOpen('close');
          }}
        >
          Open a pop-up
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setOpen('busy');
          }}
        >
          Open one that is saving
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setOpen('not-saved');
          }}
        >
          Not saved
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            say('Repayment saved');
          }}
        >
          Say something
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            say('Loan closed', {
              label: 'Undo',
              onSelect: () => {
                setChosen('undo');
                say('Loan opened again');
              },
            });
          }}
        >
          Say something with an action
        </Button>
        <Menu
          label="More for Nakato Sarah"
          items={[
            {
              label: 'Edit',
              icon: Pencil,
              onSelect: () => {
                setChosen('edit');
              },
            },
            {
              label: 'Add a user',
              icon: UserCog,
              onSelect: () => {
                setChosen('user');
              },
            },
            {
              label: 'Cancel the loan',
              icon: Trash2,
              danger: true,
              onSelect: () => {
                setChosen('cancel');
              },
            },
          ]}
        />
        <p className="ct-body-default text-text-secondary">Chosen: {chosen}</p>
      </div>
      <Dialog
        open={open === 'close' || open === 'busy'}
        busy={open === 'busy'}
        onClose={shut}
        title="Close the loan"
        primary={<Button onClick={shut}>Close loan</Button>}
        secondary={
          <Button variant="secondary" onClick={shut}>
            Cancel
          </Button>
        }
      >
        <Input label="Reason" />
      </Dialog>
      <NotSaved
        open={open === 'not-saved'}
        busy={sending}
        onRetry={() => {
          // It fails again after a second.
          setSending(true);
          setTimeout(() => {
            setSending(false);
          }, 1000);
        }}
        onClose={shut}
        code="E-2041"
      />
    </Part>
  );
}

function Patterns(): ReactNode {
  return (
    <>
      <Part title="First day">
        <FirstDay
          icon={HandCoins}
          title="No loans yet"
          actions={
            <>
              <Button>Upload my loans</Button>
              <Button variant="secondary">Record a loan</Button>
            </>
          }
          steps={[
            {
              key: 'forms',
              title: 'Get your consent forms',
              detail: '50 forms to print, free',
              icon: FileText,
              href: '#forms',
            },
            {
              key: 'people',
              title: 'Add the people you work with',
              detail: '2 more users are in your plan',
              icon: UserCog,
              href: '#people',
            },
          ]}
        >
          Bring in the loans you have now, or record your first one.
        </FirstDay>
      </Part>
      <Part title="Empty list">
        <EmptyList icon={HandCoins} title="No loans here" actions={<Button>New loan</Button>}>
          Loans you record show here, with what is due next.
        </EmptyList>
      </Part>
      <Part title="Loading">
        <Loading />
      </Part>
      <Part title="Did not load">
        <DidNotLoad
          onRetry={nothing}
          secondary={<Button variant="secondary">Open what is saved</Button>}
          help={{ phone: '0800 555 000', code: 'E-503' }}
        >
          Check your internet. What you recorded today is safe on this phone.
        </DidNotLoad>
      </Part>
      <Part title="Not your role">
        <NotYourRole page="Reports" role="Cashier" ask="Brian Kato" action={<Button>Go to Collections</Button>} />
      </Part>
    </>
  );
}
