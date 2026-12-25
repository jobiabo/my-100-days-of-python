import { useEffect, useId, useRef, type ReactNode } from 'react';
import { IconButton } from './Buttons';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** 'drawer' slides in from the side (tablet) or bottom (mobile). */
  variant?: 'center' | 'drawer';
}

/**
 * Built on the native <dialog> element: the browser provides the modal focus trap, Escape to close,
 * inert background content and correct screen-reader semantics. Content is unmounted while closed,
 * so forms always start fresh.
 */
export function Dialog({ open, onClose, title, children, variant = 'center' }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`dialog dialog--${variant}`}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // A click on the dialog element itself (not its content) is a backdrop click.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && (
        <div className="dialog__body">
          <div className="dialog__header">
            <h2 id={titleId}>{title}</h2>
            <IconButton icon="x" label="Close" onClick={onClose} />
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

export const Drawer = (props: Omit<DialogProps, 'variant'>) => <Dialog variant="drawer" {...props} />;
