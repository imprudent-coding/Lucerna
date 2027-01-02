import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { App } from "./App.tsx";
import { createServerBackend } from "./backend/server-backend.ts";
import { createI18n, syncDocument } from "./i18n/i18n.ts";
import { detectLanguage, readSavedLanguage } from "./i18n/language.ts";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");

const i18n = createI18n(detectLanguage(readSavedLanguage(), navigator.languages));
syncDocument(i18n);

// The simulated backend is not in the build of the application, because Vite knows there that the
// condition is false.
const isSimulated = import.meta.env.DEV && /[?&](sample|empty)\b/.test(window.location.search);
const backend = isSimulated
  ? await import("./backend/dev-backend.ts").then(({ createDevBackend }) => createDevBackend())
  : createServerBackend();

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <App backend={backend} />
    </I18nextProvider>
  </StrictMode>,
);
