import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import AppRouter from "./AppRouter";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/animations.css";
import "./styles/components.css";
import "./index.css";

createRoot(document.getElementById("root")!).render(<StrictMode><AppRouter /></StrictMode>);
