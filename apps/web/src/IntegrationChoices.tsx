import { useTranslation } from 'react-i18next';
import type { Disposition, ManualInspection } from '../../../packages/tasks/src/manual-contracts.js';
import { ApiError } from './api.js';

export function selectedProposals(inspection: ManualInspection) {
  return inspection.proposals.map(item => item.id).filter(id => inspection.dispositions[id] === 'include').sort((left, right) => left.localeCompare(right));
}

export function selectionError(error: unknown) {
  if (!(error instanceof ApiError)) return;
  if (error.code === 'PROPOSAL_SET_CHANGED') return { code: 'changed', target: '' };
  const details = error.details;
  if (!details || typeof details !== 'object' || !('diagnostics' in details) || !Array.isArray(details.diagnostics)) return;
  for (const item of details.diagnostics) {
    const issue: unknown = item;
    if (!issue || typeof issue !== 'object' || !('code' in issue) || !('params' in issue)) continue;
    const { code, params } = issue;
    if (!params || typeof params !== 'object' || !('target' in params)) continue;
    const { target } = params;
    if ((code === 'PROPOSAL_REQUIRED' || code === 'PROPOSAL_ALTERNATIVES') && typeof target === 'string') return { code, target };
    if (code === 'BASELINE_DEPENDENCY_MISMATCH' && target && typeof target === 'object'
      && 'entity_id' in target && 'revision_id' in target && typeof target.entity_id === 'string' && typeof target.revision_id === 'string')
      return { code, target: target.entity_id + '/' + target.revision_id };
  }
}

interface Props {
  inspection: ManualInspection;
  busy: boolean;
  choose: (proposalId: string, value: Disposition) => void;
}

export function IntegrationChoices({ inspection, busy, choose }: Readonly<Props>) {
  const { t } = useTranslation();
  return <fieldset className="manual-fields" disabled={busy}>
    <legend>{t('integration.choices')}</legend>
    <p className="helper-text">{t('integration.hint')}</p>
    {inspection.proposals.map(({ id }) => {
      const rows = inspection.proposalRows.filter(row => row.proposalId === id);
      const value = inspection.dispositions[id];
      return <label key={id}>
        <span>{rows.map(row => row.title).join(', ')} · {id.slice(0, 17)}</span>
        <small>{rows.map(row => row.key).join(', ')}</small>
        <select value={value} disabled={value === 'integrated'} onChange={event => {
          const next = event.target.value;
          if (next === 'include' || next === 'hold' || next === 'rework') choose(id, next);
        }}>
          {value === 'integrated' ? <option value="integrated">{t('integration.integrated')}</option> :
            ['include', 'hold', 'rework'].map(choice => <option value={choice} key={choice}>{t('integration.' + choice)}</option>)}
        </select>
      </label>;
    })}
  </fieldset>;
}
