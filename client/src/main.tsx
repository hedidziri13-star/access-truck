import { queryClient } from "./query-client";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";

// Hors-ligne : le service worker met en cache l'enveloppe de l'appli et
// les tuiles de carte déjà visitées, pour que le trajet enregistré reste
// consultable sans réseau. Échec silencieux si le navigateur ne le
// supporte pas ou si le fichier n'est pas servi (l'appli marche pareil).
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Pas de hors-ligne, mais l'appli reste utilisable en ligne.
    });
  });
}

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

// Garder `<QueryClientProvider client={queryClient}>` autour de l'appli, et
// garder la classe `hatch-space-root` ET l'attribut `data-hatch-space-root`
// sur le div externe : les styles de theme.css s'appuient dessus pour les
// marges safe-area (encoches, barres de gestes) et le bon dimensionnement.
createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <div className="hatch-space-root" data-hatch-space-root>
        <App />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
