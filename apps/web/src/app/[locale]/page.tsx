import { getTranslations } from "next-intl/server";
import { ArrowDown, ArrowRight, ArrowUpRight, FileEarmarkText, ChatDots, ShieldLock, Cloud } from "react-bootstrap-icons";
import { Anchor, Badge, Heading, Text } from "@/ui/basic";
import { Link } from "@/i18n/navigation";
import {BrandLogo} from "@/ui/components/brand-logo";

const steps = [
  { key: "input", icon: FileEarmarkText },
  { key: "mask", icon: ShieldLock },
  { key: "api", icon: Cloud },
  { key: "reply", icon: ChatDots },
] as const;

export default async function Home() {
  const t = await getTranslations("home");
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-8 pt-8 sm:px-6 sm:pt-10">
      <header className="grid items-center gap-8 lg:grid-cols-[1.05fr_1fr] lg:gap-12" aria-labelledby="home-title">
        <div className="max-w-2xl space-y-5">
          <Badge tone="accent">{t("eyebrow")}</Badge>
          <Heading level={1} id="home-title" className="max-w-lg text-4xl leading-tight sm:text-5xl">
            <BrandLogo className="h-auto w-64 max-w-full sm:w-80" /><span className="sr-only">{t("title")}</span>
          </Heading>
          <p className="text-2xl font-semibold leading-tight sm:text-3xl">{t("headline")}</p>
          <Text className="max-w-md text-base text-muted-foreground sm:text-lg">{t("description")}</Text>
          <div className="flex flex-wrap items-center gap-5 pt-2 text-sm font-semibold">
            <Link href="/about" className="inline-flex min-h-11 items-center gap-3 rounded-md bg-accent px-5 py-3 text-accent-foreground hover:bg-accent/90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
              {t("about")} <ArrowRight aria-hidden="true" />
            </Link>
            <Link href="/about/team" className="inline-flex min-h-11 items-center gap-2 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
              {t("team")} <ArrowUpRight aria-hidden="true" />
            </Link>
          </div>
        </div>
        <figure className="min-w-0 rounded-xl border border-panel-border bg-panel p-5 text-panel-foreground sm:p-7">
          <figcaption className="mb-5 text-sm font-semibold">{t("example.title")}</figcaption>
          <div className="rounded-lg bg-accent/10 p-4">
            <div className="flex items-center gap-2 font-semibold"><ShieldLock aria-hidden="true" />{t("example.local")}</div>
            <p className="mt-2">{t("example.before")}</p>
          </div>
          <div className="flex items-center gap-2 px-4 py-3 text-sm font-medium text-muted-foreground">
            <ArrowDown aria-hidden="true" />{t("example.action")}
          </div>
          <div className="rounded-lg bg-success/10 p-4">
            <div className="flex items-center gap-2 font-semibold"><Cloud aria-hidden="true" />{t("example.remote")}</div>
            <p className="mt-2">{t("example.after")}</p>
          </div>
        </figure>
      </header>

      <section aria-labelledby="flow-title" className="mt-10">
        <Heading level={2} id="flow-title" className="text-2xl">{t("flow.title")}</Heading>
        <ol className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(({ key, icon: Icon }, index) => (
            <li key={key} className="border-t border-panel-border pt-4">
              <div aria-hidden="true" className="mb-3 flex items-center gap-3 text-accent">
                <Icon className="size-6" /><span className="font-mono text-sm">0{index + 1}</span>
              </div>
              <Heading level={3} className="text-base">{t(`flow.${key}.title`)}</Heading>
              <Text className="mt-2 text-sm text-muted-foreground">{t(`flow.${key}.description`)}</Text>
            </li>
          ))}
        </ol>
        <Text className="mt-6 border-l-2 border-accent pl-4 text-sm">{t("notice")}</Text>
      </section>

      <nav aria-label={t("access.label")} className="mt-8 flex flex-wrap gap-x-5 gap-y-2 border-t border-border pt-5 text-sm">
        <Anchor href="/LICENSE.md">{t("access.license")}</Anchor>
        <Anchor href="mailto:kacper.bos.it@gmail.com">{t("access.contact")}</Anchor>
      </nav>
    </div>
  );
}
