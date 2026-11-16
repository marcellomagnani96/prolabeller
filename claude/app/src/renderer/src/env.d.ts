/// <reference types="vite/client" />
import type { DialogsApi, EngineApi, LookApi, SettingsApi } from "../../shared/types";

declare global {
  interface Window {
    engine: EngineApi;
    dialogs: DialogsApi;
    settings: SettingsApi;
    look?: LookApi;
  }
}
