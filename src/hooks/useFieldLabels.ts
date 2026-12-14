import { useEffect, type RefObject } from 'react';

const CONTROLS = 'input:not([type="hidden"]), select, textarea';
let sequence = 0;

/**
 * Accessibility safety net for older form markup: many modules render
 * `<div><label>Text</label><input/></div>` without linking the two. This links a label to the
 * single control beside it, and otherwise names the control from its placeholder or first option.
 * It only adds naming attributes; values, handlers and layout are untouched.
 */
export function labelFields(root: ParentNode): void {
  root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(CONTROLS).forEach((control) => {
    if (control.hasAttribute('aria-label') || control.hasAttribute('aria-labelledby')) return;
    if (control.labels && control.labels.length > 0) return;
    const group = control.parentElement;
    const label = group?.querySelector<HTMLLabelElement>(':scope > label');
    if (group && label && !label.htmlFor && !label.querySelector(CONTROLS) && group.querySelectorAll(CONTROLS).length === 1) {
      if (!control.id) control.id = `pbos-field-${++sequence}`;
      label.htmlFor = control.id;
      return;
    }
    const fallback =
      control.getAttribute('placeholder') ||
      control.getAttribute('title') ||
      label?.textContent ||
      (control instanceof HTMLSelectElement ? control.options[0]?.textContent : '') ||
      (control.getAttribute('type') || '').replace('datetime-local', 'Date and time');
    if (fallback?.trim()) control.setAttribute('aria-label', fallback.trim());
  });
}

export function useFieldLabels(ref: RefObject<HTMLElement | null>, ready: boolean): void {
  useEffect(() => {
    const root = ref.current;
    if (!ready || !root) return;
    let frame = 0;
    labelFields(root);
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => labelFields(root));
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [ref, ready]);
}
