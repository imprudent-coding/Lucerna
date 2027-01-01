import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { App } from "./App.tsx";
import { createI18n, syncDocument } from "./i18n/i18n.ts";
import { detectLanguage, readSavedLanguage } from "./i18n/language.ts";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");

const i18n = createI18n(detectLanguage(readSavedLanguage(), navigator.languages));
syncDocument(i18n);

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <App />
    </I18nextProvider>
  </StrictMode>,
);
