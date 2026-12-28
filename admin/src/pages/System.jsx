import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { Plus } from 'lucide-react';
import { api } from '../services/api.js';
import { setUser } from '../redux/store.js';
import { useAction, useAsk, useFetch, useList, useUser } from '../hooks/index.js';
import { Badge, Button, Check, date, Field, Loaded, Modal } from '../components/ui.jsx';
import { Filter, Page, SearchBar, Table } from '../components/kit.jsx';
import { PASSWORD } from './Auth.jsx';

const form = (e) => { e.preventDefault(); return Object.fromEntries(new FormData(e.target)); };
export function Team() {
  const people = useFetch('/users');
  const roles = useFetch('/roles');
  const [person, setPerson] = useState(null);
  const [role, setRole] = useState(null);
  const [run, busy] = useAction();
  const ask = useAsk();
  const me = useUser();
  const remove = async (path, name, reload) => { if (await ask({ title: `Remove ${name}?`, text: 'This cannot be undone.', action: 'Remove', danger: true }) && await run(() => api.delete(path))) reload(); };
  return (
    <Page title="Team and roles" actions={<><Button variant="ghost" onClick={() => setRole({ permissions: [] })}><Plus size={16} aria-hidden />Add role</Button><Button onClick={() => setPerson({})}><Plus size={16} aria-hidden />Add person</Button></>}>
      <section className="panel"><h2>People</h2><Loaded state={people}>{(items) => <div className="table-wrap"><table><thead><tr><th>Name</th><th>Role</th><th>Two-factor</th><th>Last sign-in</th><th>Account</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{items.map((u) => <tr key={u._id}><td><button type="button" className="link" onClick={() => setPerson(u)}>{u.name}</button><small className="block">{u.email}</small></td><td>{u.role === 'superadmin' ? 'Super Admin' : u.adminRole?.name || 'No role'}</td><td>{u.twoFactor?.enabled ? 'On' : 'Off'}</td><td>{u.lastLoginAt ? date(u.lastLoginAt, true) : 'Never'}</td><td><Badge>{u.status}</Badge></td><td>{u._id !== me.id && <button type="button" className="link bad" disabled={busy} onClick={() => remove(`/users/${u._id}`, u.name, people.reload)}>Remove</button>}</td></tr>)}</tbody></table></div>}</Loaded></section>
      <section className="panel"><h2>Roles</h2><p className="hint">A Super Admin can do everything. Only a Super Admin can change settings and manage this page.</p><Loaded state={roles}>{(d) => <div className="table-wrap"><table><tbody>{d.roles.map((r) => <tr key={r._id}><td><button type="button" className="link" onClick={() => setRole(r)}>{r.name}</button></td><td><small>{r.permissions.map((k) => d.permissions.find((p) => p.key === k)?.label).filter(Boolean).join(', ')}</small></td><td>{!r.system && <button type="button" className="link bad" disabled={busy} onClick={() => remove(`/roles/${r._id}`, r.name, roles.reload)}>Remove</button>}</td></tr>)}</tbody></table></div>}</Loaded></section>
      {person && roles.data && <PersonForm u={person} roles={roles.data.roles} self={person._id === me.id} close={() => setPerson(null)} done={people.reload} />}
      {role && roles.data && <RoleForm r={role} all={roles.data.permissions.filter((p) => !p.superOnly)} close={() => setRole(null)} done={roles.reload} />}
    </Page>
  );
}
function PersonForm({ u, roles, self, close, done }) {
  const [run, busy] = useAction();
  const [pick, setPick] = useState(u.role === 'superadmin' ? 'super' : u.adminRole?._id || roles[0]?._id);
  const save = async (e) => {
    const v = form(e);
    const body = { name: v.name, role: pick === 'super' ? 'superadmin' : 'admin', adminRole: pick === 'super' ? null : pick, ...(v.password && { password: v.password }), ...(u._id ? { status: self ? 'active' : v.status } : { email: v.email }) };
    if (await run(() => (u._id ? api.put(`/users/${u._id}`, body) : api.post('/users', body)))) { done(); close(); }
  };
  return <Modal title={u._id ? 'Edit person' : 'Add a person'} onClose={close}><form onSubmit={save}><Field label="Name" name="name" required minLength={2} defaultValue={u.name} /><Field label="Email" name="email" type="email" required defaultValue={u.email} readOnly={Boolean(u._id)} /><Field label="Role" as="select" value={pick} disabled={self} onChange={(e) => setPick(e.target.value)}>{roles.map((r) => <option key={r._id} value={r._id}>{r.name}</option>)}<option value="super">Super Admin</option></Field>{u._id && !self && <Field label="Account" as="select" name="status" defaultValue={u.status}><option value="active">Active</option><option value="inactive">Inactive</option></Field>}{!self && <Field label={u._id ? 'New password (optional)' : 'First password'} name="password" type="password" autoComplete="new-password" required={!u._id} {...PASSWORD} hint={u._id ? 'Setting one signs them out everywhere' : 'Share it privately and ask them to change it'} />}<div className="row end"><Button type="submit" busy={busy}>Save</Button></div></form></Modal>;
}
function RoleForm({ r, all, close, done }) {
  const [list, setList] = useState(r.permissions);
  const [run, busy] = useAction();
  const save = async (e) => { const body = { name: form(e).name, permissions: list }; if (await run(() => (r._id ? api.put(`/roles/${r._id}`, body) : api.post('/roles', body)))) { done(); close(); } };
  return <Modal title={r._id ? `Edit ${r.name}` : 'Add a role'} onClose={close}><form onSubmit={save}><Field label="Role name" name="name" required minLength={2} defaultValue={r.name} />{[...new Set(all.map((p) => p.group))].map((g) => <fieldset key={g}><legend className="label">{g}</legend>{all.filter((p) => p.group === g).map((p) => <Check key={p.key} label={p.label} checked={list.includes(p.key)} onChange={() => setList(list.includes(p.key) ? list.filter((x) => x !== p.key) : [...list, p.key])} />)}</fieldset>)}<div className="row end"><Button type="submit" busy={busy}>Save role</Button></div></form></Modal>;
}
export function Activity() {
  const list = useList('/audit');
  return <Page title="Activity log"><SearchBar list={list} placeholder="Email, action or IP address"><Filter list={list} name="kind" label="Type" options={[['auth', 'Sign-ins'], ['admin', 'Admin changes']]} /><Check label="Failed only" checked={list.params.get('failed') === 'true'} onChange={(e) => list.set({ failed: e.target.checked ? 'true' : '' })} /></SearchBar><Table list={list} columns={['When', 'Who', 'What', 'Details', 'IP address']} row={(l) => <tr key={l._id}><td>{date(l.createdAt, true)}</td><td>{l.email}<small className="block">{l.audience}</small></td><td>{l.action.replace('/api/admin', '')} {!l.success && <Badge>Failed</Badge>}</td><td><small>{[l.target, l.details].filter(Boolean).join('. ')}</small></td><td>{l.ip}</td></tr>} /></Page>;
}

export function Me() {
  const user = useUser();
  const dispatch = useDispatch();
  const sessions = useFetch('/me/sessions');
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState(null);
  const [off, setOff] = useState(false);
  const [run, busy] = useAction();
  return (
    <Page title="My account"><div className="cols"><section className="panel"><h2>Change password</h2><form onSubmit={async (e) => { const el = e.target; const v = form(e); if (await run(() => api.post('/me/password', v))) { el.reset(); sessions.reload(); } }}><Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" required /><Field label="New password" name="newPassword" type="password" autoComplete="new-password" required {...PASSWORD} hint={PASSWORD.title} /><div><Button type="submit" busy={busy}>Change password</Button></div></form></section>
      <section className="panel"><h2>Two-factor authentication</h2>{user.twoFactorEnabled ? <><p className="good">On. You need a code from your phone to sign in.</p><div><Button variant="ghost" onClick={() => setOff(true)}>Turn off</Button></div></> : <><p>Ask for a code from your phone as well as your password. Recommended for everyone with admin access.</p><div><Button busy={busy} onClick={async () => { const r = await run(() => api.post('/me/2fa/start')); if (r) setSetup(r.data); }}>Set up</Button></div></>}</section></div>
      <section className="panel"><header className="row between"><h2>Signed-in devices</h2><Button variant="ghost" onClick={async () => { if (await run(() => api.delete('/me/sessions'))) sessions.reload(); }}>Sign out other devices</Button></header><Loaded state={sessions}>{(items) => <div className="table-wrap"><table><tbody>{items.map((s) => <tr key={s.id}><td><small>{s.userAgent}</small></td><td>{s.ip}</td><td>{s.current ? 'This device' : date(s.lastUsed, true)}</td><td>{!s.current && <button type="button" className="link" onClick={async () => { if (await run(() => api.delete(`/me/sessions/${s.id}`))) sessions.reload(); }}>Sign out</button>}</td></tr>)}</tbody></table></div>}</Loaded></section>
      {setup && <Modal title="Set up two-factor authentication" onClose={() => setSetup(null)}><form onSubmit={async (e) => { const v = form(e); const r = await run(() => api.post('/me/2fa/enable', v)); if (r) { setSetup(null); setCodes(r.data.backupCodes); dispatch(setUser({ ...user, twoFactorEnabled: true })); } }}><p>Scan this with an authenticator app, then enter the 6-digit code it shows.</p><img src={setup.qr} alt="QR code for your authenticator app" width="220" height="220" /><p>Or enter this key by hand: <code>{setup.secret}</code></p><Field label="6-digit code" name="code" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" required /><div className="row end"><Button type="submit" busy={busy}>Turn on</Button></div></form></Modal>}
      {codes && <Modal title="Save your backup codes" onClose={() => setCodes(null)}><p>Each code works once if you lose your phone. They are not shown again.</p><pre className="codes">{codes.join('\n')}</pre><div className="row end"><Button onClick={() => setCodes(null)}>I have saved them</Button></div></Modal>}
      {off && <Modal title="Turn off two-factor authentication?" onClose={() => setOff(false)}><form onSubmit={async (e) => { const r = await run(() => api.post('/me/2fa/disable', form(e))); if (r) { dispatch(setUser(r.data)); setOff(false); } }}><Field label="Enter your password" name="password" type="password" required /><div className="row end"><Button type="submit" variant="danger" busy={busy}>Turn off</Button></div></form></Modal>}
    </Page>
  );
}
