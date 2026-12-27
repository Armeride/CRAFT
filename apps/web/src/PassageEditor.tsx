import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Draft } from '../../server/contracts.js';
import { capture, linesOf, normalized, revise, type Passage } from './passage.js';

export function Outline({ lines, jump }: { lines: ReturnType<typeof linesOf>; jump: (index: number) => void }) {
  const { t } = useTranslation();
  const headings = lines.filter(row => row.level);
  return headings.length ? <select aria-label={t('passage.outline')} value=""
    onChange={event => { jump(Number(event.target.value)); }}>
    <option value="" disabled>{t('passage.outline')}</option>
    {headings.map(({ level, title, index }) =>
      <option key={index} value={index}>{index + 1} · {'—'.repeat(level - 1)} {title}</option>)}
  </select> : null;
}

export function PassageEditor({ draft, lang, disabled, ready, edit, pin }: Readonly<{
  draft: Draft; lang: string; disabled: boolean; ready: boolean;
  edit: (value: string) => void; pin: (value: Passage) => void;
}>) {
  const { t } = useTranslation();
  const editor = useRef<HTMLTextAreaElement>(null);
  const [range, setRange] = useState<Passage>();
  const lines = useMemo(() => linesOf(draft.text), [draft.text]);
  function jump(index: number) {
    const field = editor.current;
    if (!field) return;
    const start = lines.slice(0, index).reduce((total, row) => total + row.line.length + 1, 0);
    field.focus();
    field.setSelectionRange(start, start);
    field.scrollTop = index * parseFloat(getComputedStyle(field).lineHeight);
    field.scrollLeft = 0;
    setRange(undefined);
  }
  const selected = ready && range?.text === draft.text && range.selection.draftDigest === draft.digest ? range : undefined;
  return <>
    <label htmlFor="working-editor">{t('draft.editor')}</label>
    <div className="passage-tools"><Outline lines={lines} jump={jump}/>
      <button className="secondary-button" disabled={!selected} onClick={() => { if (selected) pin(selected); }}>{t('passage.pin')}</button>
    </div>
    <small className="helper-text" id="range-hint">{t('passage.hint')}</small>
    <textarea id="working-editor" className="draft-editor" ref={editor} disabled={disabled}
      aria-describedby="range-hint" lang={lang} wrap="off" spellCheck={false} value={normalized(draft.text)}
      onChange={event => { setRange(undefined); edit(revise(draft.text, event.target.value)); }}
      onSelect={event => {
        const field = event.currentTarget;
        setRange(capture(draft, field.selectionStart, field.selectionEnd));
      }}/>
  </>;
}
