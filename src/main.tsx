import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { applyTextSize, readTextSize } from "./lib/textSize";

applyTextSize(readTextSize());

createRoot(document.getElementById("root")!).render(<App />);
