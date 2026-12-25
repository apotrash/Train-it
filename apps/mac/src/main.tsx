import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./styles/variables.css";
import "./styles/base.css";

// L'app est en français quelle que soit la langue du système. uPlot lit cette valeur à son
// chargement et s'arrête si elle est invalide, par exemple « C ».
Object.defineProperty(navigator, "language", { value: "fr-FR" });

createRoot(document.getElementById("app")!).render(<App />);
