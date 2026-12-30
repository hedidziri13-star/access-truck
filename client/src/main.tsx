import { queryClient } from "./query-client";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";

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
