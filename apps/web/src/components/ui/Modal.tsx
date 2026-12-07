'use client';

import React, { useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from '@/lib/use-dialog-focus';
import { cn } from './cn';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  placement?: 'center' | 'bottom';
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  backdropClassName?: string;
  backdropStyle?: React.CSSProperties;
  panelClassName?: string;
  children: React.ReactNode;
}

export function Modal({
  open,
  onClose,
  placement = 'center',
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  initialFocusRef,
  backdropClassName,
  backdropStyle,
  panelClassName,
  children,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogFocus({
    open,
    onClose,
    containerRef: dialogRef,
    initialFocusRef,
  });

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-[60] flex bg-night-scrim/82 backdrop-blur-xs',
        placement === 'bottom' ? 'items-end' : 'items-center justify-center p-4',
        backdropClassName,
      )}
      style={backdropStyle}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={cn('focus:outline-none', panelClassName)}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
