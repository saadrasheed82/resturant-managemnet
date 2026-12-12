// Admin: staff accounts (FR-54). Deactivating someone logs them out everywhere.
import { useState } from 'react';
import { api } from '../lib/api';
import { useLoad } from '../lib/live';
import { Button, Card, ErrorText, Field, Modal, inputCls, useAction } from '../ui';
import { ROLES, type Role } from '../../../shared/enums';
import type { AdminMenuView, AdminStaffView } from '../../../shared/views';

const ROLE_LABEL: Record<Role, string> = {
  ADMIN: 'Admin',
  CASHIER: 'Cashier',
  WAITER: 'Waiter',
  STATION: 'Station',
};

export function StaffAdmin() {
  const people = useLoad(() => api<AdminStaffView[]>('/api/admin/staff'));
  const menu = useLoad(() => api<AdminMenuView>('/api/admin/menu'));
  const [editing, setEditing] = useState<AdminStaffView | 'new' | null>(null);
  const [resetting, setResetting] = useState<AdminStaffView | null>(null);
  if (!people.data || !menu.data) return <ErrorText error={people.error ?? menu.error} />;
  const stations = menu.data.stations;
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="board-display text-3xl">Staff</h2>
        <Button onClick={() => setEditing('new')}>+ Add staff</Button>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-black/10 text-left text-muted">
            <th className="py-2 font-normal">Name</th>
            <th className="font-normal">Username</th>
            <th className="font-normal">Role</th>
            <th className="font-normal">Status</th>
            <th />
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {people.data.map((p) => (
            <tr key={p.id} className={p.active ? '' : 'text-muted'}>
              <td className="py-2 font-medium">{p.name}</td>
              <td>{p.username}</td>
              <td>
                {ROLE_LABEL[p.role]}
                {p.stationId && ` · ${stations.find((s) => s.id === p.stationId)?.name ?? ''}`}
              </td>
              <td>{p.active ? 'Active' : 'Deactivated'}</td>
              <td className="space-x-3 text-right">
                <button
                  className="font-medium underline decoration-black/20 underline-offset-4 hover:decoration-black"
                  onClick={() => setEditing(p)}
                >
                  Edit
                </button>
                <button
                  className="font-medium underline decoration-black/20 underline-offset-4 hover:decoration-black"
                  onClick={() => setResetting(p)}
                >
                  Reset password
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {editing && (
        <StaffDialog
          person={editing === 'new' ? null : editing}
          stations={stations}
          onClose={() => setEditing(null)}
          onSaved={() => void people.reload()}
        />
      )}
      {resetting && <PasswordDialog person={resetting} onClose={() => setResetting(null)} />}
    </Card>
  );
}

function StaffDialog({
  person,
  stations,
  onClose,
  onSaved,
}: {
  person: AdminStaffView | null;
  stations: AdminMenuView['stations'];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(person?.name ?? '');
  const [username, setUsername] = useState(person?.username ?? '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>(person?.role ?? 'WAITER');
  const [stationId, setStationId] = useState<number | null>(person?.stationId ?? stations[0]?.id ?? null);
  const [active, setActive] = useState(person?.active ?? true);
  const act = useAction();
  return (
    <Modal title={person ? `Edit ${person.name}` : 'New staff member'} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const sid = role === 'STATION' ? stationId : null;
          const ok = await act.run(() =>
            person
              ? api(`/api/admin/staff/${person.id}`, {
                  method: 'PUT',
                  body: { name, role, stationId: sid, active },
                })
              : api('/api/admin/staff', { body: { name, username, password, role, stationId: sid } }),
          );
          if (ok) {
            onSaved();
            onClose();
          }
        }}
      >
        <Field label="Name">
          <input
            className={inputCls}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={80}
          />
        </Field>
        {!person && (
          <>
            <Field label="Username" hint="3–30 letters, numbers, dot, dash or underscore">
              <input
                className={inputCls}
                value={username}
                autoCapitalize="none"
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </Field>
            <Field label="Password" hint="At least 8 characters">
              <input
                type="password"
                className={inputCls}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
              />
            </Field>
          </>
        )}
        <Field label="Role">
          <select className={inputCls} value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </Field>
        {role === 'STATION' && (
          <Field label="Station">
            <select
              className={inputCls}
              value={stationId ?? ''}
              onChange={(e) => setStationId(Number(e.target.value))}
            >
              {stations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {person && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active
            (untick to deactivate and log out)
          </label>
        )}
        <ErrorText error={act.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={act.busy}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

function PasswordDialog({ person, onClose }: { person: AdminStaffView; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const act = useAction();
  return (
    <Modal title={`New password for ${person.name}`} onClose={onClose}>
      {done ? (
        <div className="space-y-3">
          <p className="text-ink">
            Password changed. They have been logged out and must log in with the new password.
          </p>
          <Button onClick={onClose}>Done</Button>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act.run(() => api(`/api/admin/staff/${person.id}/password`, { body: { password } })))
              setDone(true);
          }}
        >
          <Field label="New password" hint="At least 8 characters">
            <input
              type="password"
              autoComplete="new-password"
              className={inputCls}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
            />
          </Field>
          <ErrorText error={act.error} />
          <Button disabled={act.busy}>Set password</Button>
        </form>
      )}
    </Modal>
  );
}
