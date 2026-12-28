import { Circle, CircleCheck, Clock, Lock, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from './cn.ts';
import { Icon } from './icon.tsx';

// Figma's two steppers are one list: Stepper Item (done, current, upcoming) for desktop setup, and Setup Step
// (done, in review, to do, locked) on sign-up. Each state has its own symbol as well as its colour.
export type StepState = 'done' | 'current' | 'upcoming' | 'review' | 'todo' | 'locked';

const STATES: Record<StepState, { icon: LucideIcon; colour: string }> = {
  done: { icon: CircleCheck, colour: 'text-status-success-text' },
  current: { icon: Circle, colour: 'text-text-brand' },
  upcoming: { icon: Circle, colour: 'text-text-muted' },
  review: { icon: Clock, colour: 'text-status-warning-text' },
  todo: { icon: Circle, colour: 'text-text-muted' },
  locked: { icon: Lock, colour: 'text-text-muted' },
};

export interface Step {
  label: string;
  description?: string | undefined;
  state: StepState;
}

export interface StepperProps {
  steps: readonly Step[];
  /** Names the list for a screen reader: "Setting up your business". */
  label?: string;
  className?: string | undefined;
}

export function Stepper({ steps, label = 'Steps', className }: StepperProps): ReactNode {
  return (
    <ol aria-label={label} className={cn('flex flex-col', className)}>
      {steps.map((step, index) => {
        const { icon, colour } = STATES[step.state];
        const last = index === steps.length - 1;
        const quiet = step.state === 'upcoming' || step.state === 'locked';
        return (
          <li
            key={`${String(index)}-${step.label}`}
            aria-current={step.state === 'current' ? 'step' : undefined}
            className="flex gap-3"
          >
            <span className="flex flex-col items-center">
              <Icon icon={icon} size={20} className={cn('shrink-0', colour)} />
              {last ? null : <span className="my-1 w-px flex-1 bg-border-default" />}
            </span>
            <span className={cn('flex flex-col gap-1', last ? null : 'pb-4')}>
              <span
                className={cn(
                  step.state === 'current' ? 'ct-body-default-semibold' : 'ct-body-default',
                  quiet ? 'text-text-muted' : 'text-text-primary',
                )}
              >
                {step.label}
              </span>
              {step.description ? <span className="ct-caption-default text-text-muted">{step.description}</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
