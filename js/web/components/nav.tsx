"use client";

import { usePathname } from "next/navigation";

import { BASE } from "./base";

const LINKS = [
  { href: "/story/", label: "See an attack fail" },
  { href: "/family/", label: "Families" },
  { href: "/status/", label: "Quantum alarm" },
  { href: "/developers/", label: "Developers" },
  { href: "/tech/", label: "Under the hood" },
];

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" strokeWidth="5" strokeDasharray="9.4 9.4" strokeDashoffset="4.7" />
      <circle cx="16" cy="16" r="14.5" fill="none" stroke="currentColor" strokeWidth="1" />
      <circle cx="16" cy="16" r="9.5" fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

/** Plain <a> links: the demo pages run their own scripts, which want a fresh page load. */
export function Nav() {
  const path = usePathname() ?? "/";
  const here = (href: string) => path === href || path === href.replace(/\/$/, "");
  return (
    <nav className="nav">
      <a className="brand" href={`${BASE}/`} aria-label="Lifeboat home">
        <Logo />
        <span>lifeboat</span>
      </a>
      <div className="links">
        {LINKS.map((l) => (
          <a key={l.href} href={`${BASE}${l.href}`} className={here(l.href) ? "on" : undefined} aria-current={here(l.href) ? "page" : undefined}>
            {l.label}
          </a>
        ))}
      </div>
      <a className={`nav-cta${here("/wallet/") ? " on" : ""}`} href={`${BASE}/wallet/`}>
        Open wallet <i>→</i>
      </a>
    </nav>
  );
}
