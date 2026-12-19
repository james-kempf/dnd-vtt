import { useId, useState, useSyncExternalStore, type FormEvent, type HTMLAttributes, type ReactNode } from 'react';
import { Dialog } from './Dialog';
import { Button } from './Button';
import { Field } from './Field';
import { Input } from './Input';
import { Column, Row } from './Flex';
import { Text } from './Text';

// In-app replacements for window.confirm and window.prompt. Call confirmDialog or promptDialog from anywhere and
// await the answer; <AskDialogHost /> (mounted once at the root) shows one request at a time, in call order.

export interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  /** A specific verb for the action, such as "Delete campaign"; never "OK". */
  confirmLabel: string;
  cancelLabel?: string;
  /** `danger` for anything destructive. */
  tone?: 'default' | 'danger';
}

export interface PromptOptions {
  title: string;
  message?: ReactNode;
  label: string;
  hint?: string;
  defaultValue?: string;
  confirmLabel: string;
  cancelLabel?: string;
  inputMode?: HTMLAttributes<HTMLInputElement>['inputMode'];
  /** Returns an error to show under the field, or null when the value is acceptable. */
  validate?: (value: string) => string | null;
}

type Request =
  | { id: number; kind: 'confirm'; options: ConfirmOptions; resolve: (ok: boolean) => void }
  | { id: number; kind: 'prompt'; options: PromptOptions; resolve: (value: string | null) => void };

let queue: Request[] = [];
let nextId = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const current = () => queue[0];
const settle = () => { queue = queue.slice(1); emit(); };

/** Resolves true when the action is confirmed, false when cancelled (Cancel, Escape, the backdrop or Close). */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise(resolve => { queue = [...queue, { id: nextId++, kind: 'confirm', options, resolve }]; emit(); });
}

/** Resolves the entered text once it passes `validate`, or null when cancelled. */
export function promptDialog(options: PromptOptions): Promise<string | null> {
  return new Promise(resolve => { queue = [...queue, { id: nextId++, kind: 'prompt', options, resolve }]; emit(); });
}

export function AskDialogHost() {
  const request = useSyncExternalStore(subscribe, current);
  if (!request) return null;
  // Keyed so each request starts with fresh state and its own focus capture.
  return request.kind === 'confirm'
    ? <ConfirmView key={request.id} options={request.options} done={ok => { settle(); request.resolve(ok); }} />
    : <PromptView key={request.id} options={request.options} done={value => { settle(); request.resolve(value); }} />;
}

function ConfirmView({ options, done }: { options: ConfirmOptions; done: (ok: boolean) => void }) {
  const { title, message, confirmLabel, cancelLabel = 'Cancel', tone = 'default' } = options;
  return (
    <Dialog title={title} onClose={() => done(false)}>
      <Column gap="lg">
        {message && <Text tone="soft">{message}</Text>}
        {/* Cancel comes first, so it takes the initial focus: Enter on open never runs a destructive action. */}
        <Row justify="end">
          <Button onClick={() => done(false)}>{cancelLabel}</Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={() => done(true)}>{confirmLabel}</Button>
        </Row>
      </Column>
    </Dialog>
  );
}

function PromptView({ options, done }: { options: PromptOptions; done: (value: string | null) => void }) {
  const { title, message, label, hint, defaultValue = '', confirmLabel, cancelLabel = 'Cancel', inputMode, validate } = options;
  const [value, setValue] = useState(defaultValue);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const problem = validate?.(value) ?? null;
    if (problem) { setError(problem); return; }
    done(value);
  };
  return (
    <Dialog title={title} onClose={() => done(null)}>
      <Column as="form" gap="lg" onSubmit={submit}>
        {message && <Text tone="soft">{message}</Text>}
        <Column gap="xs">
          <Field label={label} hint={hint}>
            <Input value={value} inputMode={inputMode} onChange={e => { setValue(e.target.value); setError(null); }}
              onFocus={e => e.currentTarget.select()} aria-invalid={error ? true : undefined} aria-errormessage={error ? errorId : undefined} />
          </Field>
          {error && <Text id={errorId} role="alert" size="xs" className="text-wax-text">{error}</Text>}
        </Column>
        <Row justify="end">
          <Button type="button" onClick={() => done(null)}>{cancelLabel}</Button>
          <Button type="submit" variant="primary">{confirmLabel}</Button>
        </Row>
      </Column>
    </Dialog>
  );
}
