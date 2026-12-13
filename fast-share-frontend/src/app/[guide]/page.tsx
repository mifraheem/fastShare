import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LogoMark } from "@/components/HowItWorks";
import { GuideSend } from "@/components/GuideSend";
import { guides, guideBySlug } from "@/content/guides";

export const dynamicParams = false; // anything not in guides.ts is a 404

export function generateStaticParams() {
  return guides.map((g) => ({ guide: g.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ guide: string }> }): Promise<Metadata> {
  const g = guideBySlug((await params).guide);
  if (!g) return {};
  return {
    title: g.title,
    description: g.description,
    alternates: { canonical: `/${g.slug}` },
    openGraph: { title: g.title, description: g.description, type: "article", url: `/${g.slug}`, siteName: "FastShare" },
    twitter: { card: "summary_large_image", title: g.title, description: g.description },
  };
}

export default async function GuidePage({ params }: { params: Promise<{ guide: string }> }) {
  const g = guideBySlug((await params).guide);
  if (!g) notFound();

  const faqLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: g.faqs.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-5xl items-center px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 text-[17px] font-semibold tracking-tight">
          <LogoMark className="size-5" />
          FastShare
        </Link>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-20 sm:px-6">
        <section className="grid grid-cols-1 gap-8 border-b pb-10 pt-6 sm:pt-12 md:grid-cols-[1.15fr_1fr] md:items-start md:gap-16">
          <div>
            <h1 className="text-[2rem] font-semibold leading-[1.1] tracking-[-0.03em] sm:text-[2.75rem]">{g.h1}</h1>
            <p className="mt-4 max-w-[52ch] text-[15px] leading-relaxed text-muted-foreground sm:text-[17px]">{g.intro}</p>
          </div>
          <div className="min-w-0 rounded-xl border bg-card p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-6">
            <GuideSend />
          </div>
        </section>

        <div className="grid grid-cols-1 gap-12 pt-10 md:grid-cols-[1.15fr_1fr] md:gap-16">
          <div className="space-y-12">
            <section>
              <h2 className="text-lg font-semibold tracking-tight">How to do it</h2>
              <ol className="mt-4 space-y-5">
                {g.steps.map(([title, body], i) => (
                  <li key={title} className="flex gap-4">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full border font-mono text-sm">
                      {i + 1}
                    </span>
                    <div>
                      <h3 className="font-medium">{title}</h3>
                      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>

            <section>
              <h2 className="text-lg font-semibold tracking-tight">Good to know</h2>
              <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
                {g.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </section>

            <section>
              <h2 className="text-lg font-semibold tracking-tight">Questions</h2>
              <div className="mt-4 divide-y rounded-xl border bg-card">
                {g.faqs.map(([q, a]) => (
                  <details key={q} className="group px-4 py-3 sm:px-5">
                    <summary className="cursor-pointer list-none font-medium marker:hidden">
                      <span className="flex items-center justify-between gap-4">
                        {q}
                        <span className="text-muted-foreground transition-transform group-open:rotate-45">+</span>
                      </span>
                    </summary>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{a}</p>
                  </details>
                ))}
              </div>
            </section>
          </div>

          <aside>
            <h2 className="text-sm font-medium text-muted-foreground">More guides</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {guides
                .filter((o) => o.slug !== g.slug)
                .map((o) => (
                  <li key={o.slug}>
                    <Link href={`/${o.slug}`} className="underline-offset-2 hover:underline">
                      {o.h1}
                    </Link>
                  </li>
                ))}
            </ul>
          </aside>
        </div>
      </main>

      <footer className="mx-auto max-w-5xl px-4 pb-10 text-xs text-muted-foreground sm:px-6">
        No accounts, no tracking. When a room closes, its messages and files are deleted from our servers.
      </footer>

      <script
        type="application/ld+json"
        // JSON in a script tag: escape "<" so text can never close the tag
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd).replace(/</g, "\\u003c") }}
      />
    </div>
  );
}
