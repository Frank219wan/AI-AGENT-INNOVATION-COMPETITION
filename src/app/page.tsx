import { getServerT } from "@/lib/i18n/server";
import { LanguageToggle } from "@/lib/i18n/language-toggle";

export default async function Home() {
  const t = await getServerT();
  return (
    <main className="mx-auto max-w-2xl p-8">
      <LanguageToggle />
      <h1 className="text-3xl font-bold">ParcelFlow AI</h1>
      <p className="mt-4">
        {t("Project foundation ready. Queue workflows are under development.")}
      </p>
    </main>
  );
}
