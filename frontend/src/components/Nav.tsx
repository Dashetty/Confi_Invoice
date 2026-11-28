"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, ReceiptText } from "lucide-react";

const links = [
  { href: "/", label: "Dashboard", Icon: LayoutDashboard },
  { href: "/ledger", label: "Ledger", Icon: ReceiptText },
];

export function Nav() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b border-hairline bg-subtle">
      <div className="mx-auto flex h-14 w-full min-w-0 items-center justify-between gap-4 px-4 sm:px-6 lg:max-w-[1240px]">
        <Link href="/" className="btn-quiet brand-link -ml-2 min-w-0" aria-label="Confi_Invoice home">
          <img
            src="/icon.svg"
            alt=""
            width={32}
            height={32}
            aria-hidden="true"
            className="h-8 w-8 shrink-0"
          />
          <span className="truncate text-sm font-semibold text-ink sm:text-base">
            Confi_Invoice
          </span>
        </Link>

        <nav aria-label="Primary" className="flex shrink-0 items-stretch gap-6 self-stretch">
          {links.map(({ href, label, Icon }) => {
            const active =
              href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`nav-link ${active ? "nav-link--active" : ""}`}
              >
                <Icon size={15} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
                <span className="hidden sm:inline">{label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
