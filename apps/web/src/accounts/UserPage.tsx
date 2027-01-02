import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Page } from "../components/page.tsx";
import { hrefOf } from "../routes.ts";
import { AccountMenu } from "./AccountMenu.tsx";
import { useUser } from "./session.tsx";

type Section = "campaigns" | "users" | "settings";

/** A page for who is logged in, with the links to the others. */
export function UserPage({
  title,
  current,
  children,
}: {
  title: string;
  current: Section;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { role } = useUser();
  const sections: { page: Section; name: string }[] = [
    { page: "campaigns", name: t("campaigns.title") },
    ...(role === "administrator" ? [{ page: "users" as const, name: t("users.title") }] : []),
    { page: "settings", name: t("settings.title") },
  ];
  return (
    <Page
      title={title}
      navigation={
        <nav aria-label={t("page.navigation")}>
          {sections.map(({ page, name }) => (
            <a
              key={page}
              href={hrefOf({ page })}
              aria-current={page === current ? "page" : undefined}
            >
              {name}
            </a>
          ))}
        </nav>
      }
      controls={<AccountMenu />}
    >
      {children}
    </Page>
  );
}
