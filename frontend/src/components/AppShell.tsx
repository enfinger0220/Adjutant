import { Link, NavLink, useLocation } from "react-router-dom";
import { useState } from "react";
import { Show, SignInButton, UserButton } from "@clerk/react";
import { Menu } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Toaster } from "@/components/ui/sonner";
import { useAccess } from "@/lib/store";
import { cn } from "@/lib/utils";

export const DISCLAIMER = "The Adjutant is an independent military correspondence, administrative writing and educational assistance platform. It is not an official United States military or Department of Defense system and is not endorsed by those organizations. Generated documents are drafts intended for review and verification. Official publications, applicable policies, command requirements and authorized administrative procedures remain controlling. The Adjutant does not grant official approvals, assign signature authority, issue military orders or replace authorized administrative systems. Do not enter or upload classified information, controlled unclassified information or other restricted government information.";

const NAV = [
  { to: "/", label: "Home", id: "home" },
  { to: "/create", label: "Create Document", id: "create" },
  { to: "/documents", label: "My Documents", id: "documents" },
  { to: "/templates", label: "Templates", id: "templates" },
  { to: "/assistant", label: "AI Assistant", id: "assistant" },
  { to: "/inspector", label: "Formatting Inspector", id: "inspector" },
  { to: "/library", label: "Reference Library", id: "library" },
  { to: "/academy", label: "Academy", id: "academy" },
  { to: "/settings", label: "Settings", id: "settings" },
];

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <path d="M32 3 L56 11 V31 C56 46 45 56 32 61 C19 56 8 46 8 31 V11 Z" fill="#17243A" stroke="#C9A44C" strokeWidth="2.5" />
      <path d="M20 20 h18 l6 6 v22 h-24 z" fill="#F7F8FA" />
      <path d="M38 20 v6 h6" fill="#D9DEE6" />
      <path d="M24 44 L32 24 L40 44 M27.5 37 h9" fill="none" stroke="#101827" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M45 14 L50 9" stroke="#C9A44C" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="32" cy="52" r="1.8" fill="#C9A44C" />
    </svg>
  );
}

function NavItems({ onClick }: { onClick?: () => void }) {
  return (
    <>
      {NAV.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.to === "/"} onClick={onClick} data-testid={`nav-${n.id}`}
          className={({ isActive }) => cn("rounded-md px-2.5 py-1.5 text-sm transition-colors hover:bg-accent hover:text-foreground", isActive ? "text-gold" : "text-muted-foreground")}>
          {n.label}
        </NavLink>
      ))}
    </>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const access = useAccess();
  const { pathname } = useLocation();
  const wide = pathname.startsWith("/editor");
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-15 max-w-[1600px] items-center gap-3 px-4">
          <Link to="/" className="flex items-center gap-2" data-testid="nav-logo">
            <Logo className="size-8" />
            <span className="font-semibold tracking-tight">The Adjutant</span>
          </Link>
          <nav className="ml-4 hidden items-center gap-0.5 xl:flex" aria-label="Main"><NavItems /></nav>
          <div className="ml-auto flex items-center gap-2">
            {access.signedIn && !access.paid && access.loaded && (
              <Link to="/membership" data-testid="nav-membership" className={buttonVariants({ size: "sm", variant: "outline" })}>Become a member</Link>
            )}
            {access.isAdmin && <Link to="/admin" data-testid="nav-admin" className={buttonVariants({ size: "sm", variant: "ghost" })}>Admin</Link>}
            <Show when="signed-out"><SignInButton><Button size="sm" data-testid="nav-sign-in">Sign in</Button></SignInButton></Show>
            <Show when="signed-in"><UserButton /></Show>
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger render={<Button size="icon" variant="ghost" className="xl:hidden" aria-label="Open menu" data-testid="nav-mobile-menu" />}><Menu /></SheetTrigger>
              <SheetContent side="left" className="w-72 p-4">
                <SheetTitle className="mb-4 flex items-center gap-2"><Logo className="size-7" /> The Adjutant</SheetTitle>
                <nav className="flex flex-col gap-1"><NavItems onClick={() => setOpen(false)} /></nav>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>
      <main className={cn("mx-auto w-full flex-1", wide ? "max-w-[1600px]" : "max-w-6xl px-4 py-8 md:py-12")}>{children}</main>
      <footer className="border-t bg-surface">
        <div className="mx-auto max-w-6xl space-y-3 px-4 py-6 text-xs text-muted-foreground">
          <p data-testid="footer-disclaimer">{DISCLAIMER}</p>
          <div className="flex flex-wrap gap-4">
            <Link to="/legal/privacy" className="hover:text-foreground">Privacy</Link>
            <Link to="/legal/terms" className="hover:text-foreground">Terms</Link>
            <Link to="/status" className="hover:text-foreground" data-testid="footer-status">Development status</Link>
            <Link to="/library#correction" className="hover:text-foreground">Submit a correction</Link>
            <Link to="/membership" className="hover:text-foreground">Membership</Link>
          </div>
        </div>
      </footer>
      <Toaster richColors />
    </div>
  );
}

export function MemberGate({ children, feature }: { children: React.ReactNode; feature: string }) {
  const a = useAccess();
  if (!a.loaded) return <div className="h-24 animate-pulse rounded-lg bg-muted" />;
  if (a.paid) return <>{children}</>;
  return (
    <div className="rounded-lg border border-gold/40 bg-card p-6" data-testid="member-gate">
      <p className="text-xs uppercase tracking-widest text-gold">Members only</p>
      <h3 className="mt-1 text-lg font-semibold">{feature} is part of The Adjutant membership</h3>
      <p className="mt-1 text-sm text-muted-foreground">$9.99 one-time sign-up fee, first month free, then $4.99/month. Cancel anytime.</p>
      <div className="mt-4 flex gap-2">
        {a.signedIn
          ? <Link to="/membership" className={buttonVariants()} data-testid="member-gate-join">Become a member</Link>
          : <><Link to="/sign-up" className={buttonVariants()} data-testid="member-gate-signup">Create account</Link><Link to="/sign-in" className={buttonVariants({ variant: "outline" })}>Sign in</Link></>}
      </div>
    </div>
  );
}

export function PageHeader({ eyebrow, title, sub, children }: { eyebrow?: string; title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4 rise-in">
      <div>
        {eyebrow && <p className="text-xs uppercase tracking-[0.2em] text-gold">{eyebrow}</p>}
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">{title}</h1>
        {sub && <p className="mt-2 max-w-2xl text-muted-foreground">{sub}</p>}
      </div>
      {children}
    </div>
  );
}
