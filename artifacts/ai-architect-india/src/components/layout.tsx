import React from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@workspace/replit-auth-web";
import { LogIn, LogOut, User } from "lucide-react";

export function BlueprintGrid({ children, className = "" }: { children?: React.ReactNode; className?: string }) {
  return (
    <div className={`relative w-full h-full min-h-screen bg-background overflow-hidden ${className}`}>
      <div
        className="absolute inset-0 z-0 pointer-events-none opacity-20"
        style={{
          backgroundImage: `
            linear-gradient(to right, hsl(var(--primary)) 1px, transparent 1px),
            linear-gradient(to bottom, hsl(var(--primary)) 1px, transparent 1px)
          `,
          backgroundSize: "40px 40px",
        }}
      />
      <div
        className="absolute inset-0 z-0 pointer-events-none opacity-[0.05]"
        style={{
          backgroundImage: `
            linear-gradient(to right, hsl(var(--primary)) 1px, transparent 1px),
            linear-gradient(to bottom, hsl(var(--primary)) 1px, transparent 1px)
          `,
          backgroundSize: "8px 8px",
        }}
      />
      <div className="relative z-10 w-full h-full">{children}</div>
    </div>
  );
}

export function Navbar() {
  const { user, isAuthenticated, login, logout } = useAuth();
  const [location] = useLocation();

  const navLinks = [
    { href: "/workspace", label: "Workspace" },
    { href: "/projects", label: "Projects" },
    { href: "/seo", label: "Intelligence" },
  ];

  return (
    <nav className="sticky top-0 z-50 w-full border-b border-border bg-background/80 backdrop-blur-md">
      <div className="flex h-16 items-center px-6 gap-6">
        <Link href="/" className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 bg-primary flex items-center justify-center text-primary-foreground font-mono font-bold text-lg">A</div>
          <span className="font-mono font-bold tracking-tight text-lg text-primary">AI ARCHITECT</span>
        </Link>
        <div className="flex-1" />
        <div className="flex items-center gap-4 text-sm font-mono uppercase tracking-widest text-muted-foreground">
          {navLinks.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className={`hover:text-primary transition-colors ${location === href ? "text-primary" : ""}`}
            >
              {label}
            </Link>
          ))}
        </div>
        <div className="h-6 w-px bg-border mx-2" />
        {isAuthenticated && user ? (
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              {user.profileImageUrl ? (
                <img src={user.profileImageUrl} alt="" className="w-7 h-7 rounded-none object-cover border border-border" />
              ) : (
                <div className="w-7 h-7 border border-border bg-card flex items-center justify-center">
                  <User className="w-3.5 h-3.5 text-muted-foreground" />
                </div>
              )}
              <span className="font-mono text-xs text-muted-foreground hidden md:inline">
                {user.firstName ?? user.email ?? "User"}
              </span>
            </div>
            <button
              onClick={logout}
              className="flex items-center gap-1.5 font-mono text-xs uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors border border-border/50 hover:border-border px-3 py-1.5"
            >
              <LogOut className="w-3 h-3" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        ) : (
          <button
            onClick={login}
            className="flex items-center gap-1.5 font-mono text-xs uppercase tracking-widest text-primary hover:text-primary/80 transition-colors border border-primary/40 hover:border-primary px-3 py-1.5"
          >
            <LogIn className="w-3 h-3" />
            Sign In
          </button>
        )}
      </div>
    </nav>
  );
}

export function Layout({ children, hideNav = false }: { children: React.ReactNode; hideNav?: boolean }) {
  return (
    <BlueprintGrid>
      {!hideNav && <Navbar />}
      <main className="w-full flex-1 flex flex-col h-[calc(100vh-4rem)]">{children}</main>
    </BlueprintGrid>
  );
}
