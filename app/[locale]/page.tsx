import { setRequestLocale } from "next-intl/server";
import { NerdApp } from "@/components/nerd/NerdApp";
import { link } from "@/components/ui";
import { toLocale } from "@/i18n/routing";

const ORANGECAT_ORIGIN = (process.env.NEXT_PUBLIC_ORANGECAT_URL ?? "https://orangecat.ch").replace(
  /\/+$/,
  "",
);

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-display-2 text-fg-primary">
            Open literature, verifiable experiments, zero gatekeepers.
          </h1>
          <p className="mt-3 max-w-2xl text-lg leading-relaxed text-fg-secondary">
            Query OpenAlex, arXiv, and PubMed live, surface research gaps and daily discovery
            questions, run bounded verifiable auto-research loops, and publish pre-registered
            findings to OrangeCat &amp; Nostr.
          </p>
        </div>
        <a href={ORANGECAT_ORIGIN} target="_blank" rel="noopener noreferrer" className={link}>
          Back to OrangeCat &rarr;
        </a>
      </div>

      <NerdApp />
    </div>
  );
}
