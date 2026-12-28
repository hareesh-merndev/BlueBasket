import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { auth } from '../services/api.js';
import { setUser } from '../redux/store.js';
import { useAction } from '../hooks/index.js';
import { Button, Field } from '../components/ui.jsx';

export const PASSWORD = { minLength: 8, maxLength: 72, pattern: '(?=.*[A-Za-z])(?=.*[0-9]).*', title: 'At least 8 characters with a letter and a number' };
function Box({ title, children }) {
  const name = useSelector((s) => s.auth.store?.general.name) || 'Store';
  return <main className="login"><section className="panel"><header><img src="/admin/favicon.svg" alt="" width="40" height="40" /><div><small>{name} admin</small><h1>{title}</h1></div></header>{children}</section></main>;
}
const values = (e) => { e.preventDefault(); return Object.fromEntries(new FormData(e.target)); };
export function Login() {
  const [challenge, setChallenge] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { user, ready } = useSelector((s) => s.auth);
  const from = useLocation().state?.from || '/';
  const dispatch = useDispatch();
  if (ready && user) return <Navigate to={from} replace />;
  const send = async (path, body) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await auth.post(path, body);
      if (data.twoFactorRequired) setChallenge(data.challenge); else dispatch(setUser(data));
    } catch (e) { setError(e.message); if (/sign in again|expired/.test(e.message)) setChallenge(null); } finally { setBusy(false); }
  };
  const alert = error && <p className="alert" role="alert">{error}</p>;
  if (challenge) return <Box title="Enter your code"><form key="2fa" onSubmit={(e) => send('/admin/2fa', { challenge, code: values(e).code.trim() })}>{alert}<Field label="Code from your authenticator app" name="code" autoComplete="one-time-code" autoFocus required hint="You can also use one of your backup codes" /><Button type="submit" busy={busy}>Continue</Button><button type="button" className="link" onClick={() => setChallenge(null)}>Start again</button></form></Box>;
  return <Box title="Sign in"><form key="pw" onSubmit={(e) => send('/admin/login', values(e))}>{alert}<Field label="Email" name="email" type="email" autoComplete="username" required /><Field label="Password" name="password" type="password" autoComplete="current-password" required /><Button type="submit" busy={busy}>Sign in</Button><Link to="/forgot-password">Forgot your password?</Link></form></Box>;
}
export function Forgot() {
  const [sent, setSent] = useState(false);
  const [run, busy] = useAction();
  return <Box title="Reset your password">{sent ? <p>If that email has an account, a link is on its way. It works for one hour.</p> : <form onSubmit={async (e) => { if (await run(() => auth.post('/forgot-password', values(e)), { quiet: true })) setSent(true); }}><Field label="Email" name="email" type="email" required /><Button type="submit" busy={busy}>Send link</Button></form>}<Link to="/login">Back to sign in</Link></Box>;
}
export function Reset() {
  const [params] = useSearchParams();
  const [run, busy] = useAction();
  const navigate = useNavigate();
  return <Box title="Choose a new password"><form onSubmit={async (e) => { if (await run(() => auth.post('/reset-password', { token: params.get('token') || '', ...values(e) }))) navigate('/login'); }}><Field label="New password" name="password" type="password" autoComplete="new-password" required {...PASSWORD} hint={PASSWORD.title} /><Button type="submit" busy={busy}>Save password</Button></form></Box>;
}
