'use client';

import React from 'react';
import { cn } from './cn';

export interface FieldLabelProps extends React.LabelHTMLAttributes<HTMLLabelElement> {
  variant?: 'fantasy' | 'compact' | 'sans';
}

const LABEL_CLASSES: Record<NonNullable<FieldLabelProps['variant']>, string> = {
  fantasy: 'block font-fantasy text-xs font-bold uppercase tracking-[0.14em] text-ink-muted',
  compact: 'block font-fantasy text-[11px] font-bold uppercase tracking-[0.14em] text-ink-muted',
  sans: 'block font-sans text-[13px] font-semibold text-ink-muted',
};

export function FieldLabel({ variant = 'fantasy', className, ...props }: FieldLabelProps) {
  return <label className={cn(LABEL_CLASSES[variant], className)} {...props} />;
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  density?: 'default' | 'compact';
}

const INPUT_BASE =
  'w-full rounded-xl border border-gold/75 bg-paper font-semibold text-ink placeholder:text-ink-muted focus:border-burgundy focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-burgundy';

const INPUT_DENSITY: Record<NonNullable<InputProps['density']>, string> = {
  default: 'px-4 py-3 text-base',
  compact: 'border-gold-border/70 px-3 py-2 text-base sm:text-sm',
};

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { density = 'default', className, ...props },
  ref,
) {
  return <input ref={ref} className={cn(INPUT_BASE, INPUT_DENSITY[density], className)} {...props} />;
});

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>;

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, ...props },
  ref,
) {
  return (
    <select
      ref={ref}
      className={cn(
        'w-full rounded-xl border border-gold-border/70 bg-paper px-3 py-2 text-base sm:text-sm font-semibold text-ink focus:border-burgundy focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-burgundy cursor-pointer',
        className,
      )}
      {...props}
    />
  );
});

export interface FieldProps {
  id?: string;
  label: React.ReactNode;
  labelVariant?: FieldLabelProps['variant'];
  labelClassName?: string;
  className?: string;
  children: React.ReactNode;
}

export function Field({
  id,
  label,
  labelVariant = 'fantasy',
  labelClassName,
  className,
  children,
}: FieldProps) {
  return (
    <div className={className}>
      {id ? (
        <FieldLabel htmlFor={id} variant={labelVariant} className={labelClassName}>
          {label}
        </FieldLabel>
      ) : (
        <span className={cn(LABEL_CLASSES[labelVariant], labelClassName)}>{label}</span>
      )}
      {children}
    </div>
  );
}
