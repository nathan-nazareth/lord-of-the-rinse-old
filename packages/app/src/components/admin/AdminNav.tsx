import { Link } from '@tanstack/react-router';

const SECTIONS = [
  { to: '/admin/products', label: 'Products' },
  { to: '/admin/orders', label: 'Orders' },
  { to: '/admin/discounts', label: 'Discounts' },
  { to: '/admin/options', label: 'Options' },
] as const;

// The admin panel has no hub page: `/admin` redirects to the product list,
// so sections are only reachable from the command bar. This nav makes them
// reachable from each other.
export function AdminNav() {
  return (
    <nav aria-label="Admin sections" className="flex flex-wrap gap-4 text-sm">
      {SECTIONS.map((section) => (
        <Link
          key={section.to}
          to={section.to}
          className="text-ink-500 hover:text-amber-700 hover:underline"
          activeProps={{ className: 'font-semibold text-amber-700' }}
        >
          {section.label}
        </Link>
      ))}
    </nav>
  );
}
