import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Download, Plus, Star, Upload } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useSelector } from 'react-redux';
import { api, download } from '../services/api.js';
import { can } from '../redux/store.js';
import { useAction, useAsk, useFetch, useList, useMoney, useUser } from '../hooks/index.js';
import { Badge, Button, Check, date, Empty, Field, Img, Loaded, Modal, Pagination } from '../components/ui.jsx';
import { Filter, Images, localTime, Page, Rows, SearchBar, Table } from '../components/kit.jsx';

/** Categories as a flat list with their full path, for dropdowns. */
function useCategories(on = true) {
  const list = useFetch(on ? '/categories' : null);
  const flat = useMemo(() => {
    const byId = new Map((list.data || []).map((c) => [c._id, c]));
    return (list.data || []).map((c) => ({ ...c, path: [...c.ancestors.map((a) => byId.get(a)?.name), c.name].join(' › ') })).sort((a, b) => a.path.localeCompare(b.path));
  }, [list.data]);
  return { ...list, flat };
}
const need = 'This field is required';
const number = { valueAsNumber: true, required: need, min: { value: 0, message: 'Use zero or more' } };

export function Products() {
  const list = useList('/products');
  const { flat } = useCategories();
  const [run, busy] = useAction();
  const ask = useAsk();
  const money = useMoney();
  const file = useRef(null);
  const [report, setReport] = useState(null);
  const importCsv = (e) => { const f = new FormData(); f.append('file', e.target.files[0]); e.target.value = ''; run(async () => { const r = await api.post('/products/import', f); setReport(r.data); list.reload(); return r; }); };
  const remove = async (p) => { if (await ask({ title: `Delete ${p.name}?`, text: 'Its reviews are deleted too. Past orders keep their details. To hide it for now, turn it off instead.', action: 'Delete', danger: true }) && await run(() => api.delete(`/products/${p._id}`))) list.reload(); };
  return (
    <Page title="Products" actions={<><Button variant="ghost" busy={busy} onClick={() => file.current.click()}><Upload size={16} aria-hidden />Import CSV</Button><input ref={file} type="file" accept=".csv,text/csv" hidden onChange={importCsv} /><Button variant="ghost" onClick={() => run(() => download('/products/export', 'products.csv'), { quiet: true })}><Download size={16} aria-hidden />Export CSV</Button><Button to="/products/new"><Plus size={16} aria-hidden />Add product</Button></>}>
      <SearchBar list={list} placeholder="Search by name, brand or SKU"><Filter list={list} name="category" label="Category" options={flat.map((c) => [c._id, c.path])} /><Filter list={list} name="active" label="Visibility" options={[['true', 'Live'], ['false', 'Hidden']]} /><Filter list={list} name="stock" label="Stock" options={[['low', 'Low'], ['out', 'Out of stock']]} /></SearchBar>
      <Table list={list} columns={['Product', 'Category', 'Price', 'Stock', 'Live', '']} empty="No products found" row={(p) => <tr key={p._id}><td><Link to={`/products/${p._id}`} className="thing"><Img src={p.images[0]?.url} /><span>{p.name}<small className="block">{p.sku}{p.variants.length > 0 && `, ${p.variants.length} variants`}</small></span></Link></td><td>{p.category?.name}</td><td>{money(p.price)}{p.mrp > p.price && <small className="block">MRP {money(p.mrp)}</small>}</td><td className={p.stock === 0 ? 'bad' : p.stock <= p.lowStockThreshold ? 'warn' : ''}>{p.stock}</td>
        <td><input type="checkbox" role="switch" aria-label={`${p.name} is live`} checked={p.active} disabled={busy} onChange={async (e) => { if (await run(() => api.patch(`/products/${p._id}/active`, { active: e.target.checked }))) list.reload(); }} /></td><td><button type="button" className="link bad" disabled={busy} onClick={() => remove(p)}>Delete</button></td></tr>} />
      {report && <Modal title="Import finished" onClose={() => setReport(null)}><p>{report.created} created, {report.updated} updated, {report.failed.length} failed.</p>{report.failed.length > 0 && <div className="table-wrap chart-table"><table><thead><tr><th>Row</th><th>SKU</th><th>Problem</th></tr></thead><tbody>{report.failed.map((f) => <tr key={f.line}><td>{f.line}</td><td>{f.sku}</td><td>{f.message}</td></tr>)}</tbody></table></div>}</Modal>}
    </Page>
  );
}

const BLANK = { name: '', description: '', brand: '', sku: '', category: '', images: [], mrp: '', price: '', taxClass: '', stock: 0, lowStockThreshold: 5, variants: [], specifications: [], flashDeal: null, featured: false, specialOffer: false, active: true, seo: { title: '', description: '' } };
export function ProductEdit() {
  const { id } = useParams();
  const isNew = id === 'new';
  const state = useFetch(isNew ? null : `/products/${id}`);
  if (isNew) return <ProductForm key="new" p={BLANK} />;
  return <Loaded state={state}>{(p) => <ProductForm key={p._id + p.updatedAt} p={p} reload={state.reload} />}</Loaded>;
}
function ProductForm({ p, reload }) {
  const { flat } = useCategories();
  const navigate = useNavigate();
  const user = useUser();
  const [run, busy] = useAction();
  const classes = useTaxClasses();
  const { register, handleSubmit, reset, getValues, formState: { errors: e } } = useForm({ defaultValues: { ...p, category: p.category, flashPrice: p.flashDeal?.price || '', flashStart: localTime(p.flashDeal?.startsAt), flashEnd: localTime(p.flashDeal?.endsAt) } });
  // The category list arrives after the form, so select the saved value again once its option exists.
  useEffect(() => { if (flat.length) reset(getValues()); }, [flat.length, reset, getValues]);
  const [images, setImages] = useState(p.images);
  const [variants, setVariants] = useState(p.variants);
  const [specs, setSpecs] = useState(p.specifications);
  const saved = new Set(p.variants.map((v) => v._id));
  const save = handleSubmit(async (v) => {
    const body = {
      name: v.name, description: v.description, brand: v.brand, sku: v.sku, category: v.category, mrp: v.mrp, price: v.price, taxClass: v.taxClass, stock: v.stock || 0, lowStockThreshold: v.lowStockThreshold,
      featured: v.featured, specialOffer: v.specialOffer, active: v.active, seo: { title: v.seo?.title || '', description: v.seo?.description || '' },
      flashDeal: v.flashPrice ? { price: Number(v.flashPrice), startsAt: v.flashStart ? new Date(v.flashStart) : new Date(), endsAt: v.flashEnd ? new Date(v.flashEnd) : null } : null,
      images: images.map(({ url, publicId }) => ({ url, publicId })), specifications: specs.filter((s) => s.name && s.value).map(({ name, value }) => ({ name, value })),
      variants: variants.map(({ _id, sku, color, size, price, mrp, stock }) => ({ _id, sku, color, size, price: price === '' ? null : price, mrp: mrp === '' ? null : mrp, stock: stock || 0 })),
    };
    const r = await run(() => (p._id ? api.put(`/products/${p._id}`, body) : api.post('/products', body)));
    if (r && !p._id) navigate(`/products/${r.data._id}`, { replace: true }); else if (r) reload();
  });
  return (
    <Page title={p._id ? p.name : 'Add a product'} actions={<><Button variant="ghost" to="/products">Back to products</Button>{p._id && p.active && <a className="btn btn-ghost" href={`/p/${p.slug}`} target="_blank" rel="noreferrer">View in store</a>}<Button busy={busy} onClick={save}>Save product</Button></>}>
      <form className="edit" onSubmit={save} noValidate><div className="stack">
        <section className="panel"><h2>Details</h2><Field label="Product name" error={e.name} {...register('name', { required: need })} /><Field label="Description" as="textarea" rows={6} {...register('description')} /><div className="form-grid"><Field label="Brand" {...register('brand')} /><Field label="SKU" error={e.sku} {...register('sku', { required: need, pattern: { value: /^[\w.-]{2,40}$/, message: 'Use letters, numbers, dots and dashes' } })} /></div></section>
        <section className="panel"><Images value={images} onChange={setImages} /></section>
        <section className="panel"><h2>Price</h2><div className="form-grid"><Field label="MRP" type="number" step="0.01" error={e.mrp} {...register('mrp', number)} /><Field label="Selling price" type="number" step="0.01" error={e.price} {...register('price', { ...number, validate: (x, all) => x <= all.mrp || 'Selling price cannot be more than MRP' })} />
          <Field label="Flash deal price (optional)" type="number" step="0.01" hint="Applies when lower than the selling price" {...register('flashPrice')} /><span className="hide-narrow" /><Field label="Deal starts" type="datetime-local" {...register('flashStart')} /><Field label="Deal ends" type="datetime-local" error={e.flashEnd} {...register('flashEnd', { validate: (x, all) => !all.flashPrice || Boolean(x) || 'Choose when the deal ends' })} /></div></section>
        <section className="panel"><h2>Variants</h2><p className="hint">Add one for each colour or size. Leave the price empty to use the main price. Stock on saved variants changes in Inventory, so every change is recorded.</p>
          <Rows label="Colours and sizes" value={variants} onChange={setVariants} add="Add variant" max={100} blank={{ sku: '', color: '', size: '', price: '', mrp: '', stock: 0 }} fields={[{ key: 'sku', label: 'SKU' }, { key: 'color', label: 'Colour' }, { key: 'size', label: 'Size' }, { key: 'price', label: 'Price', type: 'number' }, { key: 'mrp', label: 'MRP', type: 'number' }, { key: 'stock', label: 'Opening stock', type: 'number', min: 0 }]} />
          {variants.some((v) => saved.has(v._id)) && <p className="hint">Changes to the stock of saved variants are ignored here. {can(user, 'inventory.manage') && <Link to={`/inventory?search=${encodeURIComponent(p.sku)}`}>Adjust stock in Inventory</Link>}</p>}</section>
        <section className="panel"><h2>Specifications</h2><Rows label="Shown as a table on the product page" value={specs} onChange={setSpecs} add="Add specification" blank={{ name: '', value: '' }} fields={[{ key: 'name', label: 'Name' }, { key: 'value', label: 'Value' }]} /></section>
        <section className="panel"><h2>Search engines</h2><Field label="Page title" maxLength={120} hint="Leave empty to use the product name" {...register('seo.title')} /><Field label="Description" as="textarea" rows={2} maxLength={300} {...register('seo.description')} /></section></div>
        <aside className="stack"><section className="panel"><h2>Visibility</h2><Check label="Live in the store" {...register('active')} /><Check label="Featured on the home page" {...register('featured')} /><Check label="Special offer" {...register('specialOffer')} /></section>
          <section className="panel"><h2>Organisation</h2><Field label="Category" as="select" error={e.category} {...register('category', { required: 'Choose a category' })}><option value="">Choose a category</option>{flat.map((c) => <option key={c._id} value={c._id}>{c.path}</option>)}</Field><Field label="Tax category" as="select" {...register('taxClass')}><option value="">Standard rate</option>{[...new Set([...classes, p.taxClass].filter(Boolean))].map((c) => <option key={c}>{c}</option>)}</Field></section>
          <section className="panel"><h2>Stock</h2>{variants.length ? <p className="hint">Total stock is the sum of the variants.</p> : p._id ? <p><b>{p.stock}</b> in stock. {can(user, 'inventory.manage') && <Link to={`/inventory?search=${encodeURIComponent(p.sku)}`}>Adjust</Link>}</p> : <Field label="Opening stock" type="number" error={e.stock} {...register('stock', number)} />}<Field label="Warn me when stock reaches" type="number" error={e.lowStockThreshold} {...register('lowStockThreshold', number)} /></section></aside></form>
    </Page>
  );
}
const useTaxClasses = () => useSelector((s) => s.auth.store?.tax.classes) || [];

export function Categories() {
  const list = useCategories();
  const [edit, setEdit] = useState(null);
  const [run, busy] = useAction();
  const ask = useAsk();
  const remove = async (c) => { if (await ask({ title: `Delete ${c.name}?`, text: 'A category can be deleted once it has no products or subcategories.', action: 'Delete', danger: true }) && await run(() => api.delete(`/categories/${c._id}`))) list.reload(); };
  return (
    <Page title="Categories" actions={<Button onClick={() => setEdit({})}><Plus size={16} aria-hidden />Add category</Button>}>
      <section className="panel table-panel"><Loaded state={list}>{() => (list.flat.length ? <div className="table-wrap"><table><thead><tr><th>Category</th><th>Web address</th><th>Products</th><th>Visible</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{list.flat.map((c) => <tr key={c._id}><td style={{ paddingLeft: 10 + c.ancestors.length * 26 }}><span className="thing">{c.image && <Img src={c.image.url} />}<button type="button" className="link" onClick={() => setEdit(c)}>{c.name}</button></span></td><td>/c/{c.slug}</td><td>{c.productCount}</td><td>{c.visible ? 'Yes' : 'Hidden'}</td><td className="row"><button type="button" className="link" onClick={() => setEdit({ parent: c._id })}>Add subcategory</button><button type="button" className="link bad" disabled={busy} onClick={() => remove(c)}>Delete</button></td></tr>)}</tbody></table></div> : <Empty title="No categories yet">Add your first category to start listing products.</Empty>)}</Loaded></section>
      {edit && <CategoryForm c={edit} all={list.flat} close={() => setEdit(null)} done={list.reload} />}
    </Page>
  );
}
function CategoryForm({ c, all, close, done }) {
  const { register, handleSubmit, formState: { errors: e } } = useForm({ defaultValues: { name: '', description: '', sortOrder: 0, visible: true, ...c, parent: c.parent || '' } });
  const [image, setImage] = useState(c.image ? [c.image] : []);
  const [run, busy] = useAction();
  const save = handleSubmit(async (v) => {
    const body = { name: v.name, description: v.description, parent: v.parent || null, visible: v.visible, sortOrder: v.sortOrder || 0, image: image[0] ? { url: image[0].url, publicId: image[0].publicId } : null };
    if (await run(() => (c._id ? api.put(`/categories/${c._id}`, body) : api.post('/categories', body)))) { done(); close(); }
  });
  return <Modal title={c._id ? 'Edit category' : 'Add a category'} onClose={close}><form onSubmit={save} noValidate><Field label="Name" error={e.name} {...register('name', { required: need })} /><Field label="Inside" as="select" {...register('parent')}><option value="">Top level</option>{all.filter((x) => x._id !== c._id && !x.ancestors.includes(c._id)).map((x) => <option key={x._id} value={x._id}>{x.path}</option>)}</Field><Field label="Description" as="textarea" rows={2} {...register('description')} /><Images value={image} onChange={setImage} max={1} label="Image" /><Field label="Position" type="number" hint="Lower numbers come first" {...register('sortOrder', { valueAsNumber: true })} /><Check label="Visible in the store" {...register('visible')} /><div className="row end"><Button type="submit" busy={busy}>Save category</Button></div></form></Modal>;
}

const REASONS = { order: 'Order placed', cancellation: 'Order cancelled', 'payment-expired': 'Unpaid order closed', return: 'Return received', replacement: 'Replacement sent', adjustment: 'Adjustment', initial: 'Opening stock', import: 'CSV import' };
export function Inventory() {
  const list = useList('/inventory');
  const [adjust, setAdjust] = useState(null);
  const [run] = useAction();
  const [version, setVersion] = useState(0);
  const money = useMoney();
  const s = list.meta?.summary;
  return (
    <Page title="Inventory" actions={<Button variant="ghost" onClick={() => run(() => download('/inventory/report', 'inventory-report.csv'), { quiet: true })}><Download size={16} aria-hidden />Download report</Button>}>
      {s && <div className="stats">{[['Units in stock', s.units], ['Stock value', money(s.value)], ['Low on stock', s.low], ['Out of stock', s.out]].map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>}
      <SearchBar list={list} placeholder="Search by name or SKU"><Filter list={list} name="stock" label="Stock" options={[['low', 'Low'], ['out', 'Out of stock'], ['in', 'In stock']]} /></SearchBar>
      <Table list={list} columns={['Product', 'SKU', 'Stock', 'Warning level', '']} empty="No products found" row={(p) => <tr key={p._id}><td><span className="thing"><Img src={p.images[0]?.url} /><span>{p.name}{p.variants.length > 0 && <small className="block">{p.variants.map((v) => `${[v.color, v.size].filter(Boolean).join(' ')}: ${v.stock}`).join(' · ')}</small>}</span></span></td><td>{p.sku}</td><td className={p.stock === 0 ? 'bad' : p.stock <= p.lowStockThreshold ? 'warn' : ''}><b>{p.stock}</b></td><td>{p.lowStockThreshold}</td><td><button type="button" className="link" onClick={() => setAdjust(p)}>Adjust stock</button></td></tr>} />
      <Movements key={version} />
      {adjust && <Adjust p={adjust} close={() => setAdjust(null)} done={() => { list.reload(); setVersion(version + 1); }} />}
    </Page>
  );
}
function Movements() {
  const [page, setPage] = useState(1);
  const [reason, setReason] = useState('');
  const list = useFetch(`/inventory/logs?page=${page}&limit=15${reason && `&reason=${reason}`}`);
  return <section className="panel"><header className="row between"><h2>Stock movements</h2><select aria-label="Reason" value={reason} onChange={(e) => { setReason(e.target.value); setPage(1); }}><option value="">Reason: all</option>{Object.entries(REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></header>
    <Loaded state={list}>{(items) => (items.length ? <><div className="table-wrap"><table><thead><tr><th>When</th><th>Product</th><th>Change</th><th>Stock after</th><th>Reason</th></tr></thead><tbody>{items.map((l) => <tr key={l._id}><td>{date(l.createdAt, true)}</td><td>{l.product?.name || 'Deleted product'}<small className="block">{l.sku}</small></td><td className={l.change > 0 ? 'good' : 'bad'}>{l.change > 0 ? `+${l.change}` : l.change}</td><td>{l.stockAfter}</td><td>{REASONS[l.reason]}<small className="block">{l.order ? l.order.orderNumber : [l.by?.name, l.note].filter(Boolean).join(': ')}</small></td></tr>)}</tbody></table></div><Pagination meta={list.meta} onPage={setPage} /></> : <Empty title="No movements" />)}</Loaded></section>;
}
function Adjust({ p, close, done }) {
  const { register, handleSubmit, watch, formState: { errors: e } } = useForm({ defaultValues: { mode: 'add', quantity: '', note: '', variantId: p.variants[0]?._id || '' } });
  const [run, busy] = useAction();
  const v = p.variants.find((x) => x._id === watch('variantId'));
  const save = handleSubmit(async (x) => { if (await run(() => api.post('/inventory/adjust', { product: p._id, variantId: x.variantId || null, mode: x.mode, quantity: x.quantity, note: x.note }))) { done(); close(); } });
  return <Modal title={`Adjust stock: ${p.name}`} onClose={close}><form onSubmit={save} noValidate>{p.variants.length > 0 && <Field label="Variant" as="select" {...register('variantId')}>{p.variants.map((x) => <option key={x._id} value={x._id}>{[x.color, x.size].filter(Boolean).join(' ')} ({x.sku})</option>)}</Field>}<p>Current stock: <b>{v ? v.stock : p.stock}</b></p><div className="form-grid"><Field label="Change" as="select" {...register('mode')}><option value="add">Add</option><option value="remove">Remove</option><option value="set">Set to</option></Field><Field label="Quantity" type="number" min="0" error={e.quantity} {...register('quantity', number)} /></div><Field label="Reason" placeholder="Delivery received, damaged, stock count" error={e.note} {...register('note', { required: need, minLength: { value: 3, message: 'Add a short reason' } })} /><div className="row end"><Button type="submit" busy={busy}>Save</Button></div></form></Modal>;
}

export function Coupons() {
  const list = useList('/coupons');
  const [edit, setEdit] = useState(null);
  const [run, busy] = useAction();
  const ask = useAsk();
  const money = useMoney();
  const state = (c) => (!c.active ? 'Off' : new Date(c.expiresAt) < new Date() ? 'Expired' : new Date(c.startsAt) > new Date() ? 'Scheduled' : c.usageLimit && c.usedCount >= c.usageLimit ? 'Used up' : 'Active');
  const remove = async (c) => { if (await ask({ title: `Delete ${c.code}?`, text: 'Orders that used it are not changed.', action: 'Delete', danger: true }) && await run(() => api.delete(`/coupons/${c._id}`))) list.reload(); };
  return (
    <Page title="Coupons" actions={<Button onClick={() => setEdit({})}><Plus size={16} aria-hidden />Add coupon</Button>}><SearchBar list={list} placeholder="Search by code or description" />
      <Table list={list} columns={['Code', 'Discount', 'Rules', 'Used', 'Expires', 'State', '']} empty="No coupons yet" row={(c) => <tr key={c._id}><td><button type="button" className="link" onClick={() => setEdit(c)}>{c.code}</button><small className="block">{c.description}</small></td><td>{c.type === 'percent' ? `${c.value}%` : money(c.value)}{c.maxDiscount > 0 && <small className="block">up to {money(c.maxDiscount)}</small>}</td><td><small>{[c.minOrder > 0 && `Minimum ${money(c.minOrder)}`, c.perUserLimit > 0 && `${c.perUserLimit} per customer`, c.users.length > 0 && `${c.users.length} chosen customers`, c.categories.length > 0 && c.categories.map((x) => x.name).join(', ')].filter(Boolean).join('. ') || 'None'}</small></td><td>{c.usedCount}{c.usageLimit > 0 && ` of ${c.usageLimit}`}</td><td>{date(c.expiresAt)}</td><td><Badge>{state(c)}</Badge></td><td><button type="button" className="link bad" disabled={busy} onClick={() => remove(c)}>Delete</button></td></tr>} />
      {edit && <CouponForm c={edit} close={() => setEdit(null)} done={list.reload} />}</Page>
  );
}
function CouponForm({ c, close, done }) {
  const { flat } = useCategories();
  const [cats, setCats] = useState((c.categories || []).map((x) => x._id));
  const { register, handleSubmit, watch, formState: { errors: e } } = useForm({ defaultValues: { type: 'percent', value: '', minOrder: 0, maxDiscount: 0, usageLimit: 0, perUserLimit: 1, description: '', active: true, showInStore: true, ...c, startsAt: localTime(c.startsAt || Date.now()), expiresAt: localTime(c.expiresAt || Date.now() + 30 * 864e5), userEmails: (c.users || []).map((u) => u.email).join('\n') } });
  const [run, busy] = useAction();
  const save = handleSubmit(async (v) => {
    const body = { code: v.code, description: v.description, type: v.type, value: v.value, minOrder: v.minOrder, maxDiscount: v.type === 'fixed' ? 0 : v.maxDiscount, usageLimit: v.usageLimit, perUserLimit: v.perUserLimit, startsAt: new Date(v.startsAt), expiresAt: new Date(v.expiresAt), active: v.active, showInStore: v.showInStore, userEmails: v.userEmails.split(/[\s,]+/).filter(Boolean), categories: cats };
    if (await run(() => (c._id ? api.put(`/coupons/${c._id}`, body) : api.post('/coupons', body)))) { done(); close(); }
  });
  const n = (label, name, hint) => <Field label={label} type="number" step={/Limit/.test(name) ? 1 : 0.01} hint={hint} error={e[name]} {...register(name, number)} />;
  return <Modal title={c._id ? `Edit ${c.code}` : 'Add a coupon'} onClose={close}><form className="form-grid" onSubmit={save} noValidate><Field label="Code" error={e.code} {...register('code', { required: need, pattern: { value: /^[A-Za-z0-9]{3,20}$/, message: 'Use 3 to 20 letters and numbers' } })} /><Field label="Description" {...register('description')} /><Field label="Type" as="select" {...register('type')}><option value="percent">Percentage</option><option value="fixed">Fixed amount</option></Field>{n(watch('type') === 'percent' ? 'Percent off' : 'Amount off', 'value')}{n('Minimum order value', 'minOrder')}{watch('type') === 'percent' && n('Largest discount', 'maxDiscount', '0 means no limit')}{n('Total uses', 'usageLimit', '0 means no limit')}{n('Uses per customer', 'perUserLimit', '0 means no limit')}<Field label="Starts" type="datetime-local" error={e.startsAt} {...register('startsAt', { required: need })} /><Field label="Expires" type="datetime-local" error={e.expiresAt} {...register('expiresAt', { required: need })} />
    <Field className="wide" label="Only for these customers (optional)" as="textarea" rows={2} hint="One email per line" {...register('userEmails')} /><fieldset className="wide"><legend className="label">Only for these categories (optional)</legend><div className="pick-list">{flat.map((x) => <Check key={x._id} label={x.path} checked={cats.includes(x._id)} onChange={() => setCats(cats.includes(x._id) ? cats.filter((y) => y !== x._id) : [...cats, x._id])} />)}</div></fieldset><div className="wide"><Check label="Active" {...register('active')} /><Check label="Suggest it to shoppers in the cart" {...register('showInStore')} /></div><div className="wide row end"><Button type="submit" busy={busy}>Save coupon</Button></div></form></Modal>;
}
export function Reviews() {
  const list = useList('/reviews');
  const [run, busy] = useAction();
  const ask = useAsk();
  const act = async (fn) => { if (await run(fn)) list.reload(); };
  return (
    <Page title="Reviews"><div className="bar"><Filter list={list} name="status" label="Status" options={[['pending', 'Waiting'], ['approved', 'Published'], ['rejected', 'Rejected']]} /><Check label="Reported only" checked={list.params.get('reported') === 'true'} onChange={(e) => list.set({ reported: e.target.checked ? 'true' : '' })} /></div>
      <Table list={list} columns={['Review', 'Product', 'Customer', 'Status', '']} empty="No reviews here" row={(r) => <tr key={r._id}><td className="review-cell"><span className="stars"><b>{r.rating}</b><Star size={14} fill="currentColor" aria-label="stars" /></span> <b>{r.title}</b><p className="prose">{r.body}</p>{r.images.length > 0 && <div className="row">{r.images.map((x) => <a key={x.url} href={x.url} target="_blank" rel="noreferrer" aria-label="Open photo"><Img src={x.url} className="tiny" /></a>)}</div>}{r.reports.map((x, i) => <p key={i} className="bad">Reported: {x.reason}</p>)}</td><td>{r.product?.name}</td><td>{r.user?.name}<small className="block">{date(r.createdAt)}</small>{r.verifiedPurchase && <small className="good">Verified purchase</small>}</td><td><Badge>{r.status}</Badge></td><td><div className="row">{(r.status !== 'approved' || r.reports.length > 0) && <button type="button" className="link" disabled={busy} onClick={() => act(() => api.patch(`/reviews/${r._id}`, { status: 'approved' }))}>{r.status === 'approved' ? 'Keep' : 'Approve'}</button>}{r.status !== 'rejected' && <button type="button" className="link" disabled={busy} onClick={() => act(() => api.patch(`/reviews/${r._id}`, { status: 'rejected' }))}>Reject</button>}<button type="button" className="link bad" disabled={busy} onClick={async () => { if (await ask({ title: 'Delete this review?', text: 'This cannot be undone.', action: 'Delete', danger: true })) act(() => api.delete(`/reviews/${r._id}`)); }}>Delete</button></div></td></tr>} /></Page>
  );
}
