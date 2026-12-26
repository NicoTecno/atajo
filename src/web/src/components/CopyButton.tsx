import { useEffect, useState } from 'react';

export function CopyButton({ text, label, className = 'button' }: { text: string; label: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');

  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('done');
    } catch {
      setState('failed');
    }
  };

  return (
    <button type="button" className={className} onClick={copy}>
      <span aria-live="polite">
        {state === 'done' ? 'Copiado' : state === 'failed' ? 'No se pudo copiar' : label}
      </span>
    </button>
  );
}
