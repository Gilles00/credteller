import { readFileSync, readdirSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  Button,
  buttonClasses,
  Checkbox,
  DateField,
  IconButton,
  Input,
  Radio,
  RadioGroup,
  SearchField,
  Select,
  Switch,
} from './index.ts';
import { X } from 'lucide-react';

const html = (node: React.ReactNode): string => renderToStaticMarkup(node);

describe('Button', () => {
  it('is a plain button by default, so it never sends a form by accident', () => {
    const out = html(<Button>Save loan</Button>);
    expect(out).toContain('type="button"');
    expect(out).toContain('>Save loan</button>');
  });

  it('is 48 px tall with the large label, or 44 px with the small one', () => {
    expect(html(<Button>Go</Button>)).toContain('min-h-12');
    expect(html(<Button size="small">Go</Button>)).toContain('min-h-11');
  });

  it('uses amber with dark text for the main action, and tokens for every variant', () => {
    expect(html(<Button>Go</Button>)).toContain('bg-surface-brand');
    expect(html(<Button>Go</Button>)).toContain('text-text-on-brand');
    expect(html(<Button variant="secondary">Go</Button>)).toContain('border-border-strong');
    expect(html(<Button variant="danger">Go</Button>)).toContain('border-status-error-solid');
    expect(html(<Button variant="ghost">Go</Button>)).not.toContain('border-border-strong');
  });

  it('stops a second tap while it is saving, and says so', () => {
    const out = html(<Button loading>Saving</Button>);
    expect(out).toContain('aria-disabled="true"');
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain('animate-spin');
  });

  it('keeps its words when disabled', () => {
    expect(html(<Button disabled>Save</Button>)).toContain('disabled=""');
  });
});

describe('buttonClasses', () => {
  it('gives a link the same look as a button', () => {
    const button = html(<Button variant="secondary">Go</Button>);
    expect(button).toContain(buttonClasses('secondary'));
  });
});

describe('IconButton', () => {
  it('carries a name for a screen reader and hides the symbol', () => {
    const out = html(<IconButton icon={X} label="Close" />);
    expect(out).toContain('aria-label="Close"');
    expect(out).toContain('type="button"');
    expect(out).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it('is at least 44 px square', () => {
    expect(html(<IconButton icon={X} label="Close" />)).toContain('size-12');
    expect(html(<IconButton icon={X} label="Close" size="small" />)).toContain('size-11');
  });
});

describe('Input', () => {
  it('links the label to the field, and the help to the field', () => {
    const out = html(<Input id="phone" label="Phone" help="We only send a code." />);
    expect(out).toContain('for="phone"');
    expect(out).toContain('id="phone"');
    expect(out).toContain('aria-describedby="phone-help"');
    expect(out).toContain('id="phone-help"');
    expect(out).not.toContain('aria-invalid');
  });

  it('shows a mistake under the field, in place of the help, and says it is invalid', () => {
    const out = html(<Input id="phone" label="Phone" help="Help" error="Enter a phone number." />);
    expect(out).toContain('aria-invalid="true"');
    expect(out).toContain('aria-describedby="phone-error"');
    expect(out).toContain('Enter a phone number.');
    expect(out).toContain('border-status-error-solid');
    expect(out).not.toContain('id="phone-help"');
  });
});

describe('Select', () => {
  it('is a native select with a label, its options and a decorative chevron', () => {
    const out = html(
      <Select
        id="branch"
        label="Branch"
        placeholder="Choose a branch"
        options={[
          { value: 'mbarara', label: 'Mbarara' },
          { value: 'kampala', label: 'Kampala' },
        ]}
      />,
    );
    expect(out).toContain('<select');
    expect(out).toContain('for="branch"');
    expect(out).toContain('<option value="" disabled="" selected="">Choose a branch</option>');
    expect(out).toContain('<option value="mbarara">Mbarara</option>');
    expect(out).toMatch(/<svg[^>]*aria-hidden="true"/);
  });
});

describe('Select with a placeholder', () => {
  it('chooses nothing by itself', () => {
    const out = html(<Select label="Branch" placeholder="Choose" options={[{ value: 'm', label: 'Mbarara' }]} />);
    expect(out).toContain('<option value="" disabled="" selected="">Choose</option>');
  });
});

describe('DateField', () => {
  it('is a date field with its label and a mistake', () => {
    const out = html(<DateField id="due" label="Due date" error="Choose a date" />);
    expect(out).toContain('type="date"');
    expect(out).toContain('for="due"');
    expect(out).toContain('aria-invalid="true"');
    expect(out).toContain('Choose a date');
  });
});

describe('Checkbox', () => {
  it('is a 44 px target, labelled, with its help linked', () => {
    const out = html(<Checkbox id="agree" label="I took the consent" help="The paper one." />);
    expect(out).toContain('type="checkbox"');
    expect(out).toContain('for="agree"');
    expect(out).toContain('min-h-11');
    expect(out).toMatch(/<input[^>]*class="absolute inset-0 size-full/);
    expect(out).toContain('aria-describedby="agree-help"');
    expect(out).toContain('The paper one.');
  });
});

describe('Radio', () => {
  it('is one named question with a legend', () => {
    const out = html(
      <RadioGroup
        legend="Plan"
        name="plan"
        defaultValue="checks"
        options={[
          { value: 'loan', label: 'Loan management' },
          { value: 'checks', label: 'Network only' },
        ]}
      />,
    );
    expect(out).toContain('<fieldset');
    expect(out).toContain('<legend');
    expect(out).toContain('Plan');
    const radios = out.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];
    expect(radios).toHaveLength(2);
    for (const radio of radios) expect(radio).toContain('name="plan"');
    const checks = radios.find((radio) => radio.includes('value="checks"')) ?? '';
    expect(checks).toContain('checked');
    expect(radios.find((radio) => radio.includes('value="loan"')) ?? '').not.toContain('checked');
  });

  it('reads out a mistake about the whole question', () => {
    const out = html(
      <RadioGroup
        legend="Plan"
        name="plan"
        error="Choose a plan"
        options={[{ value: 'loan', label: 'Loan management' }]}
      />,
    );
    expect(out).toContain('aria-describedby="plan-error"');
    expect(out).toContain('id="plan-error"');
  });

  it('can show each option as a card, as Figma does', () => {
    const out = html(
      <RadioGroup cards legend="Plan" options={[{ value: 'loan', label: 'Loan management', icon: X }]} />,
    );
    expect(out).toContain('has-checked:bg-surface-brand-subtle');
    expect(out).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it('a single radio also has its label and help linked', () => {
    const out = html(<Radio id="one" name="one" value="a" label="Yes" help="Tap to choose" />);
    expect(out).toContain('for="one"');
    expect(out).toContain('aria-describedby="one-help"');
  });
});

describe('Switch', () => {
  it('says whether it is on, and its label names it', () => {
    const out = html(<Switch id="sms" label="Send SMS reminders" />);
    expect(out).toContain('role="switch"');
    expect(out).toContain('aria-checked="false"');
    expect(out).toContain('for="sms"');
    expect(out).toContain('id="sms"');
  });

  it('starts on when asked, and a hidden field carries its value', () => {
    const out = html(<Switch id="sms" label="Send SMS reminders" name="sms" defaultChecked />);
    expect(out).toContain('aria-checked="true"');
    expect(out).toContain('type="hidden"');
    expect(out).toContain('value="true"');
  });

  it('can be disabled while the role may see but not change it', () => {
    const out = html(<Switch id="sms" label="Send" name="sms" disabled />);
    expect(out.match(/disabled=""/g) ?? []).toHaveLength(2); // the button, and the field that a form would send
  });
});

describe('SearchField', () => {
  it('has a name for a screen reader and a search icon that is hidden', () => {
    const out = html(<SearchField />);
    expect(out).toContain('type="search"');
    expect(out).toContain('role="searchbox"');
    expect(out).toContain('aria-label="Search"');
    expect(out).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it('offers to clear only when there is something to clear', () => {
    expect(html(<SearchField />)).not.toContain('Clear search');
    expect(html(<SearchField defaultValue="Kato" disabled />)).not.toContain('Clear search');
    const typed = html(<SearchField defaultValue="Kato" />);
    expect(typed).toContain('aria-label="Clear search"');
    expect(typed).toContain('value="Kato"');
  });
});

describe('the components themselves', () => {
  it('never type a colour, a size or a space by hand', () => {
    const files = readdirSync(new URL('.', import.meta.url)).filter(
      (file) => /\.(ts|tsx)$/.test(file) && !/\.test\.(ts|tsx)$/.test(file),
    );
    for (const file of files) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(source, file).not.toMatch(/#[0-9a-f]{3,8}\b/i);
      expect(source, file).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\(/);
      expect(source, file).not.toMatch(/\[[0-9.]+(?:px|rem|em)\]/);
    }
  });
});
