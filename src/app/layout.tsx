import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "ClientPort", template: "%s | ClientPort" },
  description: "Client portals for agencies: onboarding checklists, milestone approvals and invoices behind one private link.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // The visitor's language lives in a cookie, so `lang` is set by each page's content wrapper
  // (see LocaleScope) rather than here, which keeps this shell static.
  return (
    <html lang="en" className="h-full">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
