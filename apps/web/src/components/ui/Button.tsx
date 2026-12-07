'use client';

import React from 'react';
import { cn } from './cn';

export type ButtonVariant = 'wax' | 'royal' | 'pill' | 'parchment' | 'midnight' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  wax: 'wax-seal-btn rounded-full font-bold disabled:opacity-75 disabled:saturate-50',
  royal:
    'royal-play-btn rounded-full font-fantasy font-bold tracking-[0.08em] disabled:opacity-75 disabled:saturate-50',
  pill: 'realm-pill-btn rounded-full font-semibold disabled:opacity-75',
  parchment:
    'rounded-full border border-gold/75 bg-paper font-bold text-ink hover:bg-midnight-blue hover:text-parchment-light transition disabled:opacity-65',
  midnight:
    'rounded-full border border-gold-light/60 bg-midnight-blue font-bold text-parchment-light hover:bg-forest transition disabled:opacity-65',
  ghost:
    'rounded-full font-semibold text-ink-muted hover:bg-aged-paper/45 hover:text-ink transition-colors disabled:opacity-65',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[44px] sm:min-h-[38px] px-4 py-1.5 text-xs',
  md: 'min-h-[44px] px-6 py-2.5 text-sm',
  lg: 'min-h-[46px] px-6 py-3 text-sm',
};

export function buttonClasses({
  variant = 'wax',
  size = 'md',
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}): string {
  return cn(
    'inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed',
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    className,
  );
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'wax', size = 'md', type = 'button', className, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClasses({ variant, size, className })}
      {...props}
    />
  );
});
