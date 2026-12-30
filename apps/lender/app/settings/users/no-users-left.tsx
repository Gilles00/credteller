'use client';

import { Building2, UserCog, Wallet } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';

import { Button, Dialog, RadioGroup } from '@credteller/ui';

import { PAGES } from '../../pages.ts';

const WAYS = [
  { value: 'plan', label: 'Change plan', help: 'Some plans have more users for each branch.', icon: Wallet },
  { value: 'user', label: 'Turn off a user', help: 'Frees a place at once. Their work stays.', icon: UserCog },
  // Figma has the price and the number too. The plan of the lender says them, from M7.
  { value: 'branch', label: 'Add a branch', help: 'Each branch comes with more users.', icon: Building2 },
];

/** Figma, Users and roles 2a. */
export function NoUsersLeft({
  most,
  onTurnOff,
  onClose,
}: {
  most: number;
  onTurnOff: () => void;
  onClose: () => void;
}): ReactNode {
  const router = useRouter();
  const [way, setWay] = useState('plan');
  return (
    <Dialog
      open
      onClose={onClose}
      title={`You've used all ${String(most)} users`}
      primary={
        <Button
          onClick={() => {
            if (way === 'user') onTurnOff();
            else router.push(way === 'plan' ? PAGES.plans.href : PAGES.branches.href);
          }}
        >
          Continue
        </Button>
      }
      secondary={
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      }
    >
      <RadioGroup
        legend="Choose how to make room for one more."
        cards
        options={WAYS}
        value={way}
        onChange={(event) => {
          setWay(event.target.value);
        }}
      />
    </Dialog>
  );
}
