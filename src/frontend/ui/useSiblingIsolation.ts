import type React from 'react';
import { useEffect } from 'react';

/** Isolates modal siblings from both keyboard and assistive technology focus. */
export function useSiblingIsolation(
  isOpen: boolean,
  overlayRef: React.RefObject<HTMLElement | null>
): void {
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const overlay = overlayRef.current;
    const parent = overlay?.parentElement;
    if (!overlay || !parent) {
      return;
    }

    const siblings = Array.from(parent.children).filter(
      (child): child is HTMLElement => child !== overlay
    );
    const previous = siblings.map((sibling) => ({
      sibling,
      inert: sibling.inert,
      ariaHidden: sibling.getAttribute('aria-hidden'),
    }));

    siblings.forEach((sibling) => {
      sibling.inert = true;
      sibling.setAttribute('aria-hidden', 'true');
    });

    return () => {
      previous.forEach(({ sibling, inert, ariaHidden }) => {
        sibling.inert = inert;
        if (ariaHidden === null) {
          sibling.removeAttribute('aria-hidden');
        } else {
          sibling.setAttribute('aria-hidden', ariaHidden);
        }
      });
    };
  }, [isOpen, overlayRef]);
}
