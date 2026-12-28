import { useForm } from 'react-hook-form';
import { api } from '../services/api.js';
import { useAction, useUser } from '../hooks/index.js';
import { Button, Check, Field } from './ui.jsx';

export const STATES = ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'];
const need = 'This field is required';
export default function AddressForm({ address, done, cancel }) {
  const user = useUser();
  const { register, handleSubmit, formState: { errors: e } } = useForm({ defaultValues: address || { fullName: user.name, phone: user.phone, label: 'Home', state: '' } });
  const [run, busy] = useAction();
  const save = handleSubmit(async ({ fullName, phone, line1, line2, landmark, city, state, pincode, label, isDefault }) => {
    const body = { fullName, phone, line1, line2, landmark, city, state, pincode, label, isDefault: Boolean(isDefault) };
    const r = await run(() => (address ? api.put(`/addresses/${address._id}`, body) : api.post('/addresses', body)));
    if (r) done(r.data);
  });
  return (
    <form className="form-grid" onSubmit={save} noValidate>
      <Field label="Full name" autoComplete="name" error={e.fullName} {...register('fullName', { required: need, minLength: { value: 2, message: 'Enter your full name' } })} />
      <Field label="Mobile number" inputMode="tel" autoComplete="tel-national" error={e.phone} {...register('phone', { required: need, pattern: { value: /^[6-9]\d{9}$/, message: 'Enter a 10-digit mobile number' } })} />
      <Field className="wide" label="House, building and street" autoComplete="address-line1" error={e.line1} {...register('line1', { required: need, minLength: { value: 3, message: 'Enter the full street address' } })} />
      <Field label="Area (optional)" autoComplete="address-line2" {...register('line2')} /><Field label="Landmark (optional)" {...register('landmark')} />
      <Field label="PIN code" inputMode="numeric" autoComplete="postal-code" maxLength={6} error={e.pincode} {...register('pincode', { required: need, pattern: { value: /^[1-9]\d{5}$/, message: 'Enter a 6-digit PIN code' } })} />
      <Field label="City" autoComplete="address-level2" error={e.city} {...register('city', { required: need, minLength: { value: 2, message: 'Enter the city' } })} />
      <Field label="State" as="select" error={e.state} {...register('state', { required: 'Choose a state' })}><option value="">Choose a state</option>{STATES.map((s) => <option key={s}>{s}</option>)}</Field>
      <Field label="Address type" as="select" {...register('label')}><option>Home</option><option>Work</option><option>Other</option></Field>
      <div className="wide"><Check label="Use as my default address" {...register('isDefault')} /></div>
      <div className="wide row"><Button type="submit" busy={busy}>Save address</Button>{cancel && <Button variant="ghost" onClick={cancel}>Cancel</Button>}</div>
    </form>
  );
}
