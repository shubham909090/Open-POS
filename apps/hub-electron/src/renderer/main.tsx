import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.js";
import { applyAppearance, readCachedAppearance } from "./lib/appearance.js";

// Paint the last known theme before the first render so a dark Hub never flashes light.
applyAppearance(readCachedAppearance());

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>
);
