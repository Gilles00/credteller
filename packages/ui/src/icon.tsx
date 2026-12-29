import type { LucideIcon, LucideProps } from 'lucide-react';

// Figma: 24 px by default, 20 px in dense rows, 1.75 px stroke, round caps and joins, coloured with icon/* tokens
// (docs/mvp-spec/12-design-foundations.md §6a). A decorative icon says nothing to a screen reader; one that carries a
// name gets `aria-label` and is not hidden.
export type IconSize = 14 | 16 | 20 | 24 | 32;

export interface IconProps extends Omit<LucideProps, 'ref' | 'size' | 'strokeWidth'> {
  icon: LucideIcon;
  size?: IconSize;
}

export function Icon({ icon: Graphic, size = 24, ...props }: IconProps) {
  const labelled = props['aria-label'] !== undefined;
  return (
    <Graphic aria-hidden={labelled ? undefined : true} focusable="false" size={size} strokeWidth={1.75} {...props} />
  );
}
