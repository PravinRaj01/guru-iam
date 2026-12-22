// 404 inside the app (#131): what happened and the way back to Today.
import { useEffect } from "react";
import { useLocation } from "react-router";
import { Compass } from "lucide-react";
import { EmptyState } from "@/components/blocks/EmptyState";
import { useLanguage } from "@/contexts/LanguageContext";

const NotFound = () => {
  const { pathname } = useLocation();
  const { t } = useLanguage();

  useEffect(() => {
    console.error("404: no page at", pathname);
  }, [pathname]);

  return (
    <div className="mx-auto flex min-h-full max-w-xl items-center px-4 py-10">
      <section className="w-full rounded-xl border bg-card text-card-foreground shadow-soft">
        <EmptyState
          icon={Compass}
          title={<span className="text-title font-semibold">{t("notFound.title")}</span>}
          description={t("notFound.description")}
          action={{ label: t("notFound.back"), to: "/" }}
          className="py-12"
        />
      </section>
    </div>
  );
};

export default NotFound;
