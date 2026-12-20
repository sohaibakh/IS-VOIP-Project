import { registerRootComponent } from "expo";

// Defines the incoming-call push task before anything else, as expo-notifications requires
import "./src/push";
import App from "./App";

registerRootComponent(App);
