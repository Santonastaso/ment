import React, { useId, useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { Dropdown } from '../DirectoryFilter.jsx';

// Floating-label field. The label sits inside the control and rises to a small
// caption once the field has a value or focus, so a dense form stays readable
// without a separate row of labels above every input.
//
//   <Field label="Location" value={x} onChange={…} />
//   <Field label="Department" as="select" value={x} onChange={…}>…</Field>
//   <Field label="Program" value={x} readOnly hint="Set by your school" />
//
// A select always reads as filled: it shows a value from the start, so its
// label has nowhere to sit but the caption position.

export function Field({
  label,
  value,
  onChange,
  as = 'input',
  type = 'text',
  readOnly = false,
  autoGrow = false,
  hint,
  className,
  children,
  ...props
}) {
  const id = useId();
  const textareaRef = useRef(null);
  const filled = as === 'select' || String(value ?? '').length > 0;

  useLayoutEffect(() => {
    if (as !== 'textarea' || !autoGrow || !textareaRef.current) return;
    const textarea = textareaRef.current;
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [as, autoGrow, value]);

  const control =
    as === 'select' ? (
      <Dropdown fixedAnchor id={id} value={value} onChange={onChange} disabled={readOnly}>{children}</Dropdown>
    ) : as === 'textarea' ? (
      <textarea ref={textareaRef} id={id} value={value ?? ''} onChange={onChange} readOnly={readOnly} data-auto-grow={autoGrow || undefined} {...props} />
    ) : (
      <input id={id} type={type} value={value ?? ''} onChange={onChange} readOnly={readOnly} {...props} />
    );

  return (
    <div
      className={cn(
        'floating-field',
        as === 'select' && 'is-select',
        as === 'textarea' && 'is-textarea',
        filled && 'is-filled',
        readOnly && 'is-readonly',
        className
      )}
    >
      {control}
      <label htmlFor={id}>{label}</label>
      {hint && <span className="floating-field-hint">{hint}</span>}
    </div>
  );
}
