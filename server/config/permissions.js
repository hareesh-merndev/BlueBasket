export const PERMISSIONS = [
  { key: 'dashboard.view', label: 'View dashboard and sales analytics', group: 'Dashboard' },
  { key: 'products.manage', label: 'Manage products', group: 'Catalogue' },
  { key: 'categories.manage', label: 'Manage categories', group: 'Catalogue' },
  { key: 'reviews.manage', label: 'Moderate reviews', group: 'Catalogue' },
  { key: 'inventory.manage', label: 'Manage inventory and stock', group: 'Inventory' },
  { key: 'orders.manage', label: 'Process and update orders', group: 'Orders' },
  { key: 'returns.manage', label: 'Handle returns and refunds', group: 'Orders' },
  { key: 'coupons.manage', label: 'Manage coupons', group: 'Marketing' },
  { key: 'customers.manage', label: 'Manage customers', group: 'Customers' },
  { key: 'support.manage', label: 'Handle support tickets', group: 'Customers' },
  { key: 'settings.manage', label: 'Configure store and payment settings', group: 'System' },
  { key: 'admins.manage', label: 'Manage administrators and roles', group: 'System' },
  { key: 'audit.view', label: 'View audit logs and login activity', group: 'System' },
];
export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key);

// Only a Super Admin may hold these, whatever a role document says.
export const SUPER_ONLY = ['settings.manage', 'admins.manage'];

export const SYSTEM_ROLES = [
  {
    slug: 'admin',
    name: 'Admin',
    permissions: PERMISSION_KEYS.filter((k) => !SUPER_ONLY.includes(k) && k !== 'audit.view'),
  },
  { slug: 'inventory-manager', name: 'Inventory Manager', permissions: ['inventory.manage'] },
  { slug: 'order-manager', name: 'Order Manager', permissions: ['orders.manage'] },
  { slug: 'support-manager', name: 'Support Manager', permissions: ['support.manage', 'returns.manage'] },
];
