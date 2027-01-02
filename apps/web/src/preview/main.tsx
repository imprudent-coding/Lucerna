import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { createI18n, syncDocument } from "../i18n/i18n.ts";
import { detectLanguage, readSavedLanguage } from "../i18n/language.ts";
import "../styles.css";
import { Preview } from "./Preview.tsx";
import { replaceTexts } from "./texts.ts";

const root = document.getElementById("root");
if (!root) throw new Error("The page has no #root element");

const i18n = createI18n(detectLanguage(readSavedLanguage(), navigator.languages));
replaceTexts(i18n);
syncDocument(i18n);

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <Preview page={root.dataset.page} />
    </I18nextProvider>
  </StrictMode>,
);
