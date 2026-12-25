import { useEffect, useState } from 'react'
import { PROVIDER_IDS, PROVIDER_LABELS, type ProviderId } from '@shared/providers'
import { MODEL_ROLES, ROLE_HELP, type ModelRole, type Roles } from '@shared/roles'
import { useProviders } from '../store/providers'

export function ModelRoles(): React.JSX.Element {
  const { models, keys, defaults } = useProviders()
  const [roles, setRoles] = useState<Roles>()
  const usable = PROVIDER_IDS.filter((p) => p === 'ollama' || keys.some((k) => k.provider === p))

  useEffect(() => {
    void window.photon?.provider.roles().then(setRoles)
  }, [])

  if (!roles) return <></>
  const save = (next: Roles): void => {
    setRoles(next)
    void window.photon?.provider.setRoles(next)
  }
  const pick = (role: ModelRole, provider: string): void => {
    const next = { ...roles }
    if (provider) {
      const p = provider as ProviderId
      next[role] = { provider: p, model: defaults[p] ?? models[p]?.models[0]?.id ?? 'model-id' }
    } else delete next[role]
    save(next)
  }

  return (
    <div className="prov-chain">
      <h3 className="prov-h">Model roles</h3>
      <p className="hint">A role left on Default uses your chosen model.</p>
      {MODEL_ROLES.map((role) => (
        <div className="role-row" key={role}>
          <span title={ROLE_HELP[role]}>
            {role}
            <small> {ROLE_HELP[role]}</small>
          </span>
          <select
            aria-label={`${role} provider`}
            value={roles[role]?.provider ?? ''}
            onChange={(e) => pick(role, e.target.value)}
          >
            <option value="">Default</option>
            {usable.map((p) => (
              <option key={p} value={p}>
                {PROVIDER_LABELS[p]}
              </option>
            ))}
          </select>
          {roles[role] && (
            <input
              key={roles[role].provider}
              aria-label={`${role} model`}
              list={`models-${roles[role].provider}`}
              defaultValue={roles[role].model}
              onBlur={(e) => {
                const model = e.target.value.trim()
                const cur = roles[role]!
                if (model && model !== cur.model) save({ ...roles, [role]: { ...cur, model } })
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          )}
        </div>
      ))}
      {usable.map((p) => (
        <datalist id={`models-${p}`} key={p}>
          {models[p]?.models.map((m) => (
            <option key={m.id} value={m.id} />
          ))}
        </datalist>
      ))}
      <label className="role-row">
        <span>Use the strong model after failed checks</span>
        <select
          value={roles.escalateAfter}
          onChange={(e) => save({ ...roles, escalateAfter: Number(e.target.value) })}
        >
          <option value={0}>Never</option>
          <option value={1}>1 failed round</option>
          <option value={2}>2 failed rounds</option>
        </select>
      </label>
    </div>
  )
}
