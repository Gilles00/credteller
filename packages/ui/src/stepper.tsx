import { Check, Circle, CircleCheck, Clock, Lock, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from './cn.ts';
import { Icon } from './icon.tsx';
import { Tag, type TagTone } from './tag.tsx';

// Figma Stepper Item: the steps beside a long form on a desktop. A step that is done has a tick, the others a number.
export type StepState = 'done' | 'current' | 'upcoming';

const MARKERS: Record<StepState, string> = {
  done: 'bg-status-success-surface text-status-success-text',
  current: 'bg-surface-brand text-text-on-brand',
  upcoming: 'border-mark border-border-strong bg-surface-card text-text-muted',
};

export interface Step {
  label: string;
  state: StepState;
}

export interface StepperProps {
  steps: readonly Step[];
  /** Names the list for a screen reader: "New loan". */
  label?: string;
  className?: string | undefined;
}

export function Stepper({ steps, label = 'Steps', className }: StepperProps): ReactNode {
  return (
    <ol aria-label={label} className={cn('flex flex-col gap-1', className)}>
      {steps.map((step, index) => {
        const current = step.state === 'current';
        return (
          <li
            key={step.label}
            aria-current={current ? 'step' : undefined}
            className={cn('flex items-center gap-3 rounded-sm px-3 py-2', current && 'bg-surface-brand-subtle')}
          >
            <span
              className={cn(
                'ct-label-small flex size-7 shrink-0 items-center justify-center rounded-full',
                MARKERS[step.state],
              )}
            >
              {step.state === 'done' ? <Icon icon={Check} size={16} aria-label="Done" role="img" /> : index + 1}
            </span>
            <span
              className={
                current ? 'ct-body-default-semibold text-text-primary' : 'ct-body-default-medium text-text-secondary'
              }
            >
              {step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// Figma Setup Step: what is left to do after sign-up. The tag says in words what the symbol says in colour.
export type SetupStatus = 'done' | 'review' | 'todo' | 'locked';

const STATUSES: Record<SetupStatus, { icon: LucideIcon; colour: string; tone: TagTone; word: string }> = {
  done: { icon: CircleCheck, colour: 'text-status-success-text', tone: 'success', word: 'Done' },
  review: { icon: Clock, colour: 'text-status-info-text', tone: 'info', word: 'In review' },
  todo: { icon: Circle, colour: 'text-icon-brand', tone: 'warning', word: 'To do' },
  locked: { icon: Lock, colour: 'text-icon-muted', tone: 'neutral', word: 'Locked' },
};

export interface SetupStep {
  title: string;
  detail?: string | undefined;
  status: SetupStatus;
}

export interface SetupStepsProps {
  steps: readonly SetupStep[];
  /** Names the list for a screen reader: "Your setup". */
  label: string;
  className?: string | undefined;
}

export function SetupSteps({ steps, label, className }: SetupStepsProps): ReactNode {
  return (
    <ul aria-label={label} className={cn('flex flex-col', className)}>
      {steps.map(({ title, detail, status }) => {
        const { icon, colour, tone, word } = STATUSES[status];
        return (
          <li key={title} className="flex items-start gap-3 py-3">
            <Icon icon={icon} className={cn('shrink-0', colour)} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span
                className={cn(
                  'ct-body-default-semibold',
                  status === 'locked' ? 'text-text-secondary' : 'text-text-primary',
                )}
              >
                {title}
              </span>
              {detail ? <span className="ct-caption-default text-text-secondary">{detail}</span> : null}
            </span>
            <Tag tone={tone}>{word}</Tag>
          </li>
        );
      })}
    </ul>
  );
}
