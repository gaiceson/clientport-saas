"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { helpContext, type HelpContext } from "@/lib/support";

/** A dashboard menu link that marks itself as the current page. `screens` are the screens it stands for. */
export function NavLink({ href, screens, children }: { href: string; screens: HelpContext[]; children: ReactNode }) {
  const current = screens.includes(helpContext(usePathname()));
  return (
    <Link href={href} className="nav-link" aria-current={current ? "page" : undefined}>
      {children}
    </Link>
  );
}
