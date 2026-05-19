import React from "react";
import { Link } from "wouter";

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
          backgroundSize: '40px 40px'
        }}
      />
      <div 
        className="absolute inset-0 z-0 pointer-events-none opacity-[0.05]"
        style={{
          backgroundImage: `
            linear-gradient(to right, hsl(var(--primary)) 1px, transparent 1px),
            linear-gradient(to bottom, hsl(var(--primary)) 1px, transparent 1px)
          `,
          backgroundSize: '8px 8px'
        }}
      />
      <div className="relative z-10 w-full h-full">
        {children}
      </div>
    </div>
  );
}

export function Navbar() {
  return (
    <nav className="sticky top-0 z-50 w-full border-b border-border bg-background/80 backdrop-blur-md">
      <div className="flex h-16 items-center px-6 gap-6">
        <Link href="/" className="flex items-center gap-2">
          <div className="w-8 h-8 bg-primary flex items-center justify-center text-primary-foreground font-mono font-bold text-lg">A</div>
          <span className="font-mono font-bold tracking-tight text-lg text-primary">AI ARCHITECT</span>
        </Link>
        <div className="flex-1" />
        <div className="flex items-center gap-4 text-sm font-mono uppercase tracking-widest text-muted-foreground">
          <Link href="/workspace" className="hover:text-primary transition-colors">Workspace</Link>
          <Link href="/projects" className="hover:text-primary transition-colors">Projects</Link>
          <Link href="/seo" className="hover:text-primary transition-colors">Intelligence</Link>
        </div>
      </div>
    </nav>
  );
}

export function Layout({ children, hideNav = false }: { children: React.ReactNode; hideNav?: boolean }) {
  return (
    <BlueprintGrid>
      {!hideNav && <Navbar />}
      <main className="w-full flex-1 flex flex-col h-[calc(100vh-4rem)]">
        {children}
      </main>
    </BlueprintGrid>
  );
}
