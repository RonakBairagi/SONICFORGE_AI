'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, Loader2, Music2 } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';

/**
 * Custom Songwriter has been unified into AI Music Studio (/studio).
 * Preserve /custom-song URL as a smooth compatibility handoff for existing links.
 */
export default function CustomSongRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/studio');
  }, [router]);

  return (
    <AppShell>
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-champagne-400/15 border border-champagne-400/30 flex items-center justify-center mx-auto">
          <Music2 className="w-6 h-6 text-champagne-400" />
        </div>
        <h1 className="text-xl font-extrabold text-charcoal-900 dark:text-white">
          Custom Songwriter is now integrated in AI Music Studio
        </h1>
        <p className="text-xs text-muted">
          Redirecting you to the unified AI Music &amp; Song Studio workspace...
        </p>
        <div className="flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-champagne-500" />
          <Link
            href="/studio"
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-plum-600 to-champagne-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <span>Open AI Music Studio</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
