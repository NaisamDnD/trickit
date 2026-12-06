import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, Shield } from 'lucide-react';
import {
  ChapterDivider,
  MidnightPanel,
  PageTurnShell,
  ParchmentSheet,
} from '@/components/StorybookOrnaments';
import { RealmBackdrop } from '@/components/FantasyAtmosphere';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description:
    'How Trick It handles optional accounts, match history, payments, ads, browser storage, analytics, and error reporting.',
};

export default function PrivacyPage() {
  return (
    <PageTurnShell
      chapterKey="privacy"
      className="relative min-h-viewport-main overflow-x-hidden"
    >
      <RealmBackdrop environment="library" fixed />

      <div className="relative z-10 mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
        <MidnightPanel ornate className="p-6 sm:p-8">
          <ChapterDivider
            label="The Grand Archive · Privacy"
            tone="dark"
            className="max-w-md mx-auto sm:mx-0"
          />
          <div className="mt-4 flex items-center gap-3">
            <Shield className="h-7 w-7 text-[#EBD191] shrink-0" aria-hidden="true" />
            <h1 className="font-fantasy text-3xl sm:text-4xl font-bold text-[#FFF8E8] text-shadow-realm">
              Privacy Policy
            </h1>
          </div>
          <p className="mt-2 max-w-xl font-display text-base sm:text-lg text-[#E6D6BC]">
            Plain-language summary of what Trick It stores and processes when you gather around a
            table.
          </p>
        </MidnightPanel>

        <ParchmentSheet ornate className="p-6 sm:p-8 space-y-6 font-sans text-sm sm:text-base leading-relaxed text-[#2E221A]">
          <section className="space-y-2">
            <h2 className="font-fantasy text-lg sm:text-xl font-bold text-[#172B27]">
              1. Accounts &amp; Match History (Supabase)
            </h2>
            <p>
              You can play Trick It as a guest without creating an account. If you choose to sign in
              via our Supabase-powered authentication, we store your account email address, chosen
              display name, portrait medallion selection, and completed match history (scores,
              rounds played, and table results) so your Chronicler&apos;s Ledger syncs across
              devices.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-fantasy text-lg sm:text-xl font-bold text-[#172B27]">
              2. Local Browser Storage (localStorage)
            </h2>
            <p>
              Trick It uses your browser&apos;s <code className="font-code text-xs px-1.5 py-0.5 rounded bg-[#F0E5CF] text-[#172B27]">localStorage</code>{' '}
              strictly for gameplay continuity and preferences: your guest nickname and avatar,
              short-lived room reconnect tokens so a page refresh returns you to your seat, audio
              and soundtrack volume settings, reduced motion and high contrast toggles, and whether
              you have already dismissed the first-game guide. Clearing your browser site data
              removes all locally stored values immediately.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-fantasy text-lg sm:text-xl font-bold text-[#172B27]">
              3. Aggregate Traffic Analytics (Vercel Analytics)
            </h2>
            <p>
              Production deployments hosted on Vercel use Vercel Analytics to measure aggregate page
              views and performance vitals (such as page load speed). Vercel Analytics does not set
              cross-site advertising cookies or build personal profiles across websites.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-fantasy text-lg sm:text-xl font-bold text-[#172B27]">
              4. Error Monitoring (Sentry)
            </h2>
            <p>
              When Sentry error reporting is configured, uncaught application errors and technical
              diagnostics (such as error stack traces, route path, and browser version) are sent to
              Sentry so we can diagnose crashes and keep live games stable. Session video replays
              are disabled.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-fantasy text-lg sm:text-xl font-bold text-[#172B27]">
              5. Premium Payments (Bank of Maldives)
            </h2>
            <p>
              Premium passes are paid through BML Connect, the Bank of Maldives payment gateway. You
              enter your payment details on the bank&apos;s page, never on Trick It. We keep the
              transaction id, amount, date and your premium end date with your account.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-fantasy text-lg sm:text-xl font-bold text-[#172B27]">
              6. Advertising (Google AdSense)
            </h2>
            <p>
              Players without premium may see ads served by Google AdSense on the home and public
              rooms pages. Google and its partners may use cookies to show and measure ads; see
              Google&apos;s{' '}
              <a href="https://policies.google.com/technologies/ads" className="underline">
                advertising policy
              </a>
              . Premium players see no ads.
            </p>
          </section>

          <section className="space-y-2 rounded-2xl border border-[#B69A62]/70 bg-[#FFFBF2] p-4 sm:p-5">
            <h2 className="font-fantasy text-lg sm:text-xl font-bold text-[#713D46]">
              7. Data Deletion &amp; Privacy Requests
            </h2>
            <p>
              To request deletion of your Supabase account, profile, or recorded match history — or
              to ask any privacy question — please contact the site operator at:
            </p>
            <p className="font-code text-sm font-semibold text-[#172B27] break-all">
              <a href="mailto:nrgnaisam@gmail.com" className="underline underline-offset-2">
                nrgnaisam@gmail.com
              </a>
            </p>
            <p className="text-xs sm:text-sm text-[#5F4D3E]">
              Include the email address associated with your account so we can locate and remove
              your records. Local guest data can be cleared at any time in your browser settings.
            </p>
          </section>

          <div className="pt-2 border-t border-[#C6A76C]/50">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#B69A62]/75 bg-[#FFFBF2] px-5 py-2 text-sm font-semibold text-[#172B27] hover:border-[#713D46] hover:text-[#713D46] transition-colors"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to the Realm
            </Link>
          </div>
        </ParchmentSheet>
      </div>
    </PageTurnShell>
  );
}
