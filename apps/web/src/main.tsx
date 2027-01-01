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

// The server cannot run the interface yet, so its build has the home page only. This import is not in
// it, because Vite knows there that the condition is false.
const backend = import.meta.env.DEV
  ? await import("./backend/dev-backend.ts").then(({ createDevBackend }) => createDevBackend())
  : null;

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <App backend={backend} />
    </I18nextProvider>
  </StrictMode>,
);
