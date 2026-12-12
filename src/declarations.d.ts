/// <reference types="vite/client" />

declare module "*.json" {
  const value: any;
  export default value;
}

declare const __APP_VERSION__: string;

