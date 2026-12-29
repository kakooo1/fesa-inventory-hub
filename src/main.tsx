import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { startAutoUpdate } from "./lib/autoUpdate";
import { applyTextSize, readTextSize } from "./lib/textSize";

applyTextSize(readTextSize());

createRoot(document.getElementById("root")!).render(<App />);
startAutoUpdate();
