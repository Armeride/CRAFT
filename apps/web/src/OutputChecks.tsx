import { useTranslation } from 'react-i18next';
import type { OutputReport, OutputRequest } from '../../../packages/tasks/src/output-contracts.js';
import type { Catalog } from '../../server/contracts.js';
import { titleOf } from './workspace-model.js';

interface Props {
  readonly catalog: Catalog | null;
  readonly items: OutputRequest[];
  readonly change: (items: OutputRequest[]) => void;
}

export function OutputChecks({ catalog, items, change }: Props) {
  const { t } = useTranslation();
  const choices = catalog?.entities.filter(item => item.selectedRevision) ?? [];
  return <details className="output-checks">
    <summary>{t('output.configure')} ({items.length})</summary>
    <p>{t('output.hint')}</p>
    {items.map((item, index) => {
      const update = (value: OutputRequest) => { change(items.map((row, i) => i === index ? value : row)); };
      return <fieldset key={index}>
        <legend>{t('output.item')} {index + 1}</legend>
        <label>{t('output.title')}<input value={item.title} maxLength={160}
          onChange={event => { update({ ...item, title: event.target.value }); }}/></label>
        <label>{t('output.source')}<select value="" disabled={item.sources.length >= 8}
          onChange={event => {
            const chosen = choices.find(entry => entry.entityId === event.target.value);
            if (chosen?.selectedRevision) update({ ...item, sources: [...item.sources,
              { entityId: chosen.entityId, revisionId: chosen.selectedRevision }] });
          }}>
          <option value="">{t('output.select')}</option>
          {choices.map(entry => <option key={entry.entityId} value={entry.entityId}
            disabled={item.sources.some(source => source.entityId === entry.entityId)}>
            {titleOf(entry)} · {entry.entityId}/{entry.selectedRevision}
          </option>)}
        </select></label>
        {item.sources.map(source => <button className="secondary-button" key={source.entityId}
          onClick={() => { update({ ...item, sources: item.sources.filter(row => row !== source) }); }}>
          {t('output.remove')} · {source.entityId}/{source.revisionId}
        </button>)}
        <label>{t('output.rule')}<select value={item.rule ?? ''} onChange={event => {
          const rule = event.target.value;
          update({ title: item.title, sources: item.sources, ...(rule ? { rule } : {}) });
        }}>
          <option value="">{t('output.none')}</option>
          <option value="remaining-points-v1">{t('output.points')}</option>
        </select></label>
        {item.rule && <p>{t('output.formula')}</p>}
        <button className="secondary-button" onClick={() => { change(items.filter(row => row !== item)); }}>{t('output.delete')}</button>
      </fieldset>;
    })}
    <button disabled={items.length >= 12} className="secondary-button"
      onClick={() => { change([...items, { title: '', sources: [] }]); }}>{t('output.add')}</button>
  </details>;
}

export function OutputSummary({ report }: { readonly report: OutputReport }) {
  const { t } = useTranslation();
  return <section className="output-checks" aria-label={t('output.report')}>
    <h4>{t('output.report')} · {t('output.unresolved', { count: report.unresolved })}</h4>
    <p>{t('output.review')}</p>
    {report.rows.map(row => <details key={row.title}>
      <summary>{row.title} · {t('output.' + row.state)}
        {row.sources.some(source => source.state !== 'read') && ' · ' + t('output.unconfirmed')}
        {row.rule && ' · ' + t('output.' + row.calculation.state)}
      </summary>
      {row.candidates.map(item => <p key={item.proposalId}><code>{item.pin} · {item.proposalId}</code></p>)}
      {row.sources.map(source => <p key={source.entityId}>{t('output.' + source.state)} · <code>{source.entityId}/{source.revisionId}</code></p>)}
      {row.rule && <p><code>{row.rule}</code> · {t('output.' + row.calculation.state)}
        {row.calculation.expected !== undefined && ' · ' + t('output.values', row.calculation)}</p>}
    </details>)}
    {report.repair === 'used' && <p>{t('output.used')}</p>}
  </section>;
}
