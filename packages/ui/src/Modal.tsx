"use client";

import * as Dialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import { cn } from "./cn";

export interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  trigger?: ReactNode;
}

export function Modal({ open, onOpenChange, title, description, children, footer, wide, trigger }: ModalProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <Dialog.Trigger asChild>{trigger}</Dialog.Trigger> : null}
      <Dialog.Portal>
        <Dialog.Overlay className="ssa-overlay" />
        <Dialog.Content className={cn("ssa-modal", wide && "ssa-modal--wide")}>
          <div className="ssa-modal__head">
            <div>
              <Dialog.Title className="ssa-modal__title">{title}</Dialog.Title>
              {description ? (
                <Dialog.Description className="ssa-modal__desc">{description}</Dialog.Description>
              ) : (
                <Dialog.Description className="ssa-sr-only">{title} dialog</Dialog.Description>
              )}
            </div>
            <Dialog.Close className="ssa-modal__close" aria-label="Close dialog">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </Dialog.Close>
          </div>
          <div className="ssa-modal__body">{children}</div>
          {footer ? <div className="ssa-modal__foot">{footer}</div> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
