import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useForm } from 'react-hook-form';
import { CheckCircle2, MailCheck, XCircle } from 'lucide-react';
import { api } from '../services/api.js';
import { setUser, signedIn } from '../redux/store.js';
import { useAction, useUser } from '../hooks/index.js';
import { write } from '../utils/storage.js';
import { Button, Empty, Field, PageLoader, Seo } from '../components/ui.jsx';

export const passwordRule = { required: 'Enter a password', minLength: { value: 8, message: 'Use at least 8 characters' }, maxLength: { value: 72, message: 'Use at most 72 characters' }, validate: (v) => (/[a-z]/i.test(v) && /\d/.test(v)) || 'Include at least one letter and one number' };
const emailRule = { required: 'Enter your email address', pattern: { value: /^\S+@\S+\.\S+$/, message: 'Enter a valid email address' } };
const Box = ({ title, children }) => <div className="wrap auth"><Seo title={title} /><section className="panel"><h1>{title}</h1>{children}</section></div>;
/** Only paths on this site are followed after sign-in. */
const useFrom = () => { const f = useLocation().state?.from; return typeof f === 'string' && /^\/(?!\/)/.test(f) ? f : '/'; };

function useSignIn(path) {
  const dispatch = useDispatch();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (values) => {
    setBusy(true);
    setError('');
    try {
      const r = await api.post(path, values);
      write('hadSession', true);
      dispatch(signedIn(r.data));
    } catch (e) { setError(e.message); setBusy(false); }
  };
  return { submit, error, busy };
}
export function Login() {
  const { register, handleSubmit, formState: { errors } } = useForm();
  const { submit, error, busy } = useSignIn('/auth/login');
  const from = useFrom();
  const { user, ready } = useSelector((s) => s.auth);
  if (ready && user) return <Navigate to={from} replace />;
  return (
    <Box title="Sign in"><form onSubmit={handleSubmit(submit)} noValidate>
      {error && <p className="alert" role="alert">{error}</p>}
      <Field label="Email" type="email" autoComplete="email" error={errors.email} {...register('email', emailRule)} />
      <Field label="Password" type="password" autoComplete="current-password" error={errors.password} {...register('password', { required: 'Enter your password' })} />
      <Link to="/forgot-password">Forgot your password?</Link><Button type="submit" busy={busy}>Sign in</Button>
      <p>New here? <Link to="/register" state={{ from }}>Create an account</Link></p></form></Box>
  );
}
export function Register() {
  const { register, handleSubmit, formState: { errors } } = useForm();
  const { submit, error, busy } = useSignIn('/auth/register');
  const from = useFrom();
  if (useUser()) return <Navigate to={from} replace />;
  return (
    <Box title="Create your account"><form onSubmit={handleSubmit(submit)} noValidate>
      {error && <p className="alert" role="alert">{error}</p>}
      <Field label="Full name" autoComplete="name" error={errors.name} {...register('name', { required: 'Enter your name', minLength: { value: 2, message: 'Enter your name' } })} />
      <Field label="Email" type="email" autoComplete="email" error={errors.email} {...register('email', emailRule)} />
      <Field label="Mobile number (optional)" inputMode="tel" autoComplete="tel-national" error={errors.phone} {...register('phone', { pattern: { value: /^[6-9]\d{9}$/, message: 'Enter a 10-digit mobile number' } })} />
      <Field label="Password" type="password" autoComplete="new-password" hint="At least 8 characters with a letter and a number" error={errors.password} {...register('password', passwordRule)} />
      <Button type="submit" busy={busy}>Create account</Button><p>Already have an account? <Link to="/login" state={{ from }}>Sign in</Link></p></form></Box>
  );
}
export function VerifyEmail() {
  const [params] = useSearchParams();
  const [state, setState] = useState(null);
  const sent = useRef(false); // the link works once, so ask only once
  const user = useUser();
  const dispatch = useDispatch();
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    api.post('/auth/verify-email', { token: params.get('token') || '' }).then(() => setState({ ok: true })).catch((e) => setState({ ok: false, message: e.message }));
  }, [params]);
  useEffect(() => { if (state?.ok && user && !user.emailVerified) dispatch(setUser({ ...user, emailVerified: true })); }, [state, user, dispatch]);
  if (!state) return <PageLoader />;
  return <div className="wrap"><Empty icon={state.ok ? CheckCircle2 : XCircle} title={state.ok ? 'Your email is confirmed' : 'This link did not work'} action={<Button to={state.ok ? '/' : '/account'}>{state.ok ? 'Start shopping' : 'Go to my account'}</Button>}>{state.ok ? 'You can now place orders.' : state.message}</Empty></div>;
}
export function Forgot() {
  const { register, handleSubmit, formState: { errors } } = useForm();
  const [sent, setSent] = useState(false);
  const [run, busy] = useAction();
  if (sent) return <div className="wrap"><Empty icon={MailCheck} title="Check your email">If that address has an account, we sent a link to choose a new password. It works for one hour.</Empty></div>;
  return <Box title="Reset your password"><form noValidate onSubmit={handleSubmit(async (v) => { if (await run(() => api.post('/auth/forgot-password', v), { quiet: true })) setSent(true); })}><p>Enter your email and we will send you a link.</p><Field label="Email" type="email" autoComplete="email" error={errors.email} {...register('email', emailRule)} /><Button type="submit" busy={busy}>Send link</Button></form></Box>;
}
export function Reset() {
  const [params] = useSearchParams();
  const { register, handleSubmit, formState: { errors } } = useForm();
  const navigate = useNavigate();
  const [run, busy] = useAction();
  return <Box title="Choose a new password"><form noValidate onSubmit={handleSubmit(async (v) => { if (await run(() => api.post('/auth/reset-password', { token: params.get('token') || '', password: v.password }))) navigate('/login'); })}><Field label="New password" type="password" autoComplete="new-password" hint="At least 8 characters with a letter and a number" error={errors.password} {...register('password', passwordRule)} /><Button type="submit" busy={busy}>Save password</Button></form></Box>;
}
