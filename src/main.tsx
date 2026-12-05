import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import { installCopyGuard } from "./lib/guard";
import { installAudioUnlock, prewarmAudio } from "./lib/feedback";
import { installPwa } from "./lib/pwa";
import { applyAccent } from "./lib/prefs";

applyAccent();
installCopyGuard();
installAudioUnlock();
prewarmAudio();
installPwa();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
